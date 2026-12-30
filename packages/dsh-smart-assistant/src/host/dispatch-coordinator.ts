/**
 * Single-responsibility coordinator for Specialist Dispatches (`cabinet_ask`):
 * - Persists/recovers `<cabinetHome>/dispatches.json`
 * - Manages native subagent `spawn(agentPreset)` + root-session FIFO fallback
 * - Handles approval/question unwind, coalesce wakeups, circuit breaker (`maxConsecutiveWakes`),
 *   Lite-IFC result taint propagation, and matter-archive interruption cleanup
 *
 * @module dsh-smart-assistant/host/dispatch-coordinator
 */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { describeFailure, expandTildePath, readJsonArrayWithHash, writeJsonCas } from '../core/safety/index.ts'
import {
  CABINET_DISPATCHES_FILE,
  DISPATCH_RESULT_SOURCE_KIND,
  appendDispatchStep,
  applyDispatchMilestone,
  applyVerificationOutcomeToDispatch,
  cleanupDispatchTrackingInKernel,
  commitSettlementFlushOutcome,
  computeMatterStatusFromDispatches,
  createDispatchKernelState,
  effectiveCapabilityRotationSignature,
  markInterruptedDispatchesOnBoot,
  parseDispatchRecordsArray,
  planDismissDispatch,
  planInterruptOpenDispatchesForMatter,
  planSettlementFlushPreCheck,
  rehydrateDispatchKernelState,
  resolveEffectiveCapabilities,
  settleDispatchInKernel,
  TERMINAL_DISPATCH_STATUSES,
  transitionDispatchApprovalDecided,
  transitionDispatchResumeAfterInteraction,
  transitionDispatchWaitingApproval,
  trimDispatchRecords,
  type DispatchKernelState,
} from '../core/roster/index.ts'
import { EXTERNAL_SEND_UNKNOWN_GUIDANCE, resolveCanonicalSync, wrapUntrustedExternalContent } from '../core/ifc/index.ts'
import type { CabinetPresetId, DispatchRecord, MatterRecord, MatterStatus, SeatSpec } from '../core/types.ts'
import { composeSettlementWakeupBatch } from './dispatch-settlement.ts'
import { getOptionalCtxService, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import {
  APPROVAL_REJECTED_STEP,
  CabinetDomainError,
  DEFAULT_WAIT_TIMEOUT_MS,
  DISPATCH_MILESTONE_LABELS,
  NEVER_APPROVAL_REJECTED_STEP,
  extractAssistantText,
  isPendingQuestionCall,
  nowIso,
  resolveSupportedEffortForModel,
} from './roster-shared.ts'
import type { CabinetHostService, VerificationOutcomeEvent } from './service.ts'

interface DispatchToolOutcome {
  readonly status: string
  readonly to: string
  readonly dispatchId: string
  readonly title?: string
  readonly sessionId?: string
  readonly reply?: string
  readonly reason?: string
  readonly guidance?: string
}

/** The one `sessionTitle` operation dispatch needs; the service package is not a dependency here. */
interface SessionTitleRenamer {
  rename(session: Session, title: string): unknown
}

function sessionTitleRenamer(service: unknown): SessionTitleRenamer | undefined {
  if (typeof service !== 'object' || service === null || !('rename' in service)) return undefined
  const rename: unknown = service.rename
  if (typeof rename !== 'function') return undefined
  return { rename: (session, title): unknown => rename.call(service, session, title) }
}

function createRootSessionDispatchRecord(params: {
  readonly dispatchId: string
  readonly fromSeatId: string
  readonly fromSessionId: string
  readonly toSeat: SeatSpec
  readonly toSessionId: string
  readonly matter: MatterRecord | undefined
  readonly title: string
  readonly queued: boolean
  readonly sync: boolean
  readonly now: string
}): DispatchRecord {
  const { dispatchId, fromSeatId, fromSessionId, toSeat, toSessionId, matter, title, queued, sync, now } = params
  return {
    dispatchId,
    fromSeatId,
    fromSessionId,
    toSeatId: toSeat.id,
    toDisplayName: toSeat.displayName,
    toSessionId,
    toPreset: toSeat.preset,
    ...(matter !== undefined ? { matterId: matter.matterId } : {}),
    executionMode: 'root-session',
    title,
    status: !sync || queued ? 'queued' : 'running',
    queuedAt: now,
    ...(sync && !queued ? { startedAt: now } : {}),
    taintProvenance: toSeat.preset === 'cabinet-external' ? 'web-tainted' : 'local-trusted',
    steps: [
      { label: '主理人派发任务', status: 'done', at: now },
      { label: !sync || queued ? `进入 ${toSeat.displayName} 队列` : `${toSeat.displayName} 执行中`, status: 'running', at: now },
    ],
  }
}

export interface DispatchCoordinatorDeps {
  readonly ctx: Context
  readonly dispatchLog: SubsystemLogger
  readonly coalesceWindowMs: number
  readonly maxConsecutiveWakes: number
  readonly isSeatBusyWithUser: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  readonly setActiveTurnSource: (sessionId: string, source: string) => void
  readonly getPendingInteractionsCount: (sessionId: string) => number
  readonly ensureSeatSession: (seatId: string) => Promise<string>
  readonly observedDeliverableDirs: (sessionId: string | undefined) => readonly string[]
  readonly syncMatterFromDispatch: (record: DispatchRecord, reply?: string) => void
  readonly bindMatterSpecialistChild: (matterId: string, seatId: string, childSessionId: string, signature?: string) => void
  readonly rollbackMatterSpecialistChild: (
    matterId: string,
    seatId: string,
    childSessionId: string,
    prevChildSessionId: string | undefined,
    dispatchId: string,
  ) => void
}

export class DispatchCoordinator {
  private readonly ctx: Context
  private readonly dispatchLog: SubsystemLogger
  private readonly coalesceWindowMs: number
  private readonly maxConsecutiveWakes: number
  private readonly isSeatBusyWithUser: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  private readonly setActiveTurnSource: (sessionId: string, source: string) => void
  private readonly getPendingInteractionsCount: (sessionId: string) => number
  private readonly ensureSeatSession: (seatId: string) => Promise<string>
  private readonly observedDeliverableDirs: (sessionId: string | undefined) => readonly string[]
  private readonly syncMatterFromDispatch: (record: DispatchRecord, reply?: string) => void
  private readonly bindMatterSpecialistChild: DispatchCoordinatorDeps['bindMatterSpecialistChild']
  private readonly rollbackMatterSpecialistChild: DispatchCoordinatorDeps['rollbackMatterSpecialistChild']

  private kernel: DispatchKernelState = createDispatchKernelState()
  private readonly coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly dispatchSeatLocks = new Map<string, Promise<void>>()
  private readonly activeWaitCleanups = new Set<() => void>()
  private readonly activationAbortControllers = new Map<string, AbortController>()
  private lastDiskSha256: string | null = null
  private lastSyncedRecords: ReadonlyMap<string, DispatchRecord> | null = null
  private lastLoadError: string | undefined
  private lastPersistError: string | undefined
  private disposed = false

  constructor(deps: DispatchCoordinatorDeps) {
    this.ctx = deps.ctx
    this.dispatchLog = deps.dispatchLog
    this.coalesceWindowMs = deps.coalesceWindowMs
    this.maxConsecutiveWakes = deps.maxConsecutiveWakes
    this.isSeatBusyWithUser = deps.isSeatBusyWithUser
    this.setActiveTurnSource = deps.setActiveTurnSource
    this.getPendingInteractionsCount = deps.getPendingInteractionsCount
    this.ensureSeatSession = deps.ensureSeatSession
    this.observedDeliverableDirs = deps.observedDeliverableDirs
    this.syncMatterFromDispatch = deps.syncMatterFromDispatch
    this.bindMatterSpecialistChild = deps.bindMatterSpecialistChild
    this.rollbackMatterSpecialistChild = deps.rollbackMatterSpecialistChild

    const rawDispatches = readJsonArrayWithHash(deps.ctx.cabinetHost.dataDir, CABINET_DISPATCHES_FILE, CABINET_DISPATCHES_FILE)
    if (rawDispatches.kind !== 'ok') {
      this.lastLoadError = `${CABINET_DISPATCHES_FILE} is ${rawDispatches.kind}: ${describeFailure(rawDispatches) ?? rawDispatches.kind}`
      this.dispatchLog.error(`${this.lastLoadError}; refusing to overwrite dispatches.json until repaired`)
    } else {
      const parsedDispatches = parseDispatchRecordsArray(rawDispatches.value.items)
      if (parsedDispatches.kind !== 'ok') {
        this.lastLoadError = `${CABINET_DISPATCHES_FILE} is ${parsedDispatches.kind}: ${describeFailure(parsedDispatches) ?? parsedDispatches.kind}`
        this.dispatchLog.error(`${this.lastLoadError}; refusing to overwrite dispatches.json until repaired`)
      } else {
        this.lastDiskSha256 = rawDispatches.value.sha256
        this.lastSyncedRecords = new Map(parsedDispatches.value.map(r => [r.dispatchId, r]))
        if (parsedDispatches.value.length > 0) {
          const recovered = markInterruptedDispatchesOnBoot(parsedDispatches.value)
          this.kernel = createDispatchKernelState(recovered.records)
          if (recovered.interruptedCount > 0) {
            this.dispatchLog.warn(`recovered ${recovered.interruptedCount} interrupted dispatch(es) on boot`)
            this.persistDispatches()
          }
        }
      }
    }
  }

  /**
   * Return boot-load or last-write persistence error for `dispatches.json`, if any.
   * Call {@link rehydrateDispatches} (or restart) after repairing the ledger on disk.
   * @returns Error message string or `undefined`.
   */
  getDispatchesError(): string | undefined {
    return this.lastLoadError ?? this.lastPersistError
  }

  /**
   * Reload `dispatches.json` from disk after out-of-band repair, refreshing the CAS hash
   * and clearing sticky `lastLoadError` / `lastPersistError` when valid.
   * @returns Loaded count on success, or descriptive error on corrupt/escaped/unreadable ledger.
   */
  rehydrateDispatches(): { readonly ok: true; readonly count: number } | { readonly ok: false; readonly error: string } {
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return { ok: false, error: 'cabinetHost unavailable' }
    const raw = readJsonArrayWithHash(host.dataDir, CABINET_DISPATCHES_FILE, CABINET_DISPATCHES_FILE)
    if (raw.kind !== 'ok') {
      const error = `${CABINET_DISPATCHES_FILE} is ${raw.kind}: ${describeFailure(raw) ?? raw.kind}`
      this.lastLoadError = error
      this.dispatchLog.error(error)
      return { ok: false, error }
    }
    const parsed = parseDispatchRecordsArray(raw.value.items)
    if (parsed.kind !== 'ok') {
      const error = `${CABINET_DISPATCHES_FILE} is ${parsed.kind}: ${describeFailure(parsed) ?? parsed.kind}`
      this.lastLoadError = error
      this.dispatchLog.error(error)
      return { ok: false, error }
    }
    const recovered = markInterruptedDispatchesOnBoot(parsed.value)
    // A rehydrate is a full external-repair reload: rebuild tracking sets too, so stale
    // active/async ids from the replaced snapshot cannot leak or keep a seat busy forever.
    this.kernel = createDispatchKernelState(recovered.records)
    this.lastDiskSha256 = raw.value.sha256
    this.lastSyncedRecords = new Map(recovered.records.map(r => [r.dispatchId, r]))
    this.lastLoadError = undefined
    this.lastPersistError = undefined
    return { ok: true, count: recovered.records.length }
  }

  private putDispatch(record: DispatchRecord): void {
    const dispatches = new Map(this.kernel.dispatches)
    dispatches.set(record.dispatchId, record)
    this.kernel = { ...this.kernel, dispatches }
  }

  private removeDispatch(dispatchId: string): void {
    if (!this.kernel.dispatches.has(dispatchId)) return
    const dispatches = new Map(this.kernel.dispatches)
    dispatches.delete(dispatchId)
    this.kernel = { ...this.kernel, dispatches }
  }

  private setActiveDispatchForSession(sessionId: string, dispatchId: string): void {
    const activeDispatchBySession = new Map(this.kernel.activeDispatchBySession)
    activeDispatchBySession.set(sessionId, dispatchId)
    this.kernel = { ...this.kernel, activeDispatchBySession }
  }

  private setAsyncDispatch(dispatchId: string, tracked: boolean): void {
    const asyncDispatchIds = new Set(this.kernel.asyncDispatchIds)
    if (tracked) asyncDispatchIds.add(dispatchId)
    else asyncDispatchIds.delete(dispatchId)
    this.kernel = { ...this.kernel, asyncDispatchIds }
  }

  private addSubagentActivation(dispatchId: string): void {
    const subagentActivationDispatchIds = new Set(this.kernel.subagentActivationDispatchIds)
    subagentActivationDispatchIds.add(dispatchId)
    this.kernel = { ...this.kernel, subagentActivationDispatchIds }
  }

  private applyOwnershipReleases(sessionIds: readonly string[]): void {
    for (const sid of sessionIds) this.releaseDispatchWriteOwnership(sid)
  }

  dispose(): void {
    this.disposed = true
    for (const [dispatchId, record] of this.kernel.dispatches) {
      if (record.status === 'queued' || record.status === 'running' || record.status === 'waiting_approval') {
        this.interruptLiveDispatchChild(dispatchId, record.childSessionId)
      }
    }
    for (const controller of this.activationAbortControllers.values()) {
      controller.abort()
    }
    this.activationAbortControllers.clear()
    for (const timer of this.coalesceTimers.values()) clearTimeout(timer)
    this.coalesceTimers.clear()
    for (const cleanup of [...this.activeWaitCleanups]) cleanup()
    this.activeWaitCleanups.clear()
    this.kernel = { ...this.kernel, pendingSettlements: new Map() }
  }

  private interruptLiveDispatchChild(dispatchId: string, childSessionId?: string): void {
    const controller = this.activationAbortControllers.get(dispatchId)
    if (controller !== undefined) {
      this.activationAbortControllers.delete(dispatchId)
      controller.abort()
    }
    const targetChild = childSessionId ?? this.kernel.dispatches.get(dispatchId)?.childSessionId
    if (targetChild === undefined) return
    this.releaseDispatchWriteOwnership(targetChild)
    const subagents = this.ctx.get('subagents')
    if (subagents !== undefined && typeof subagents.interrupt === 'function') {
      try {
        subagents.interrupt(SessionId(targetChild), { kind: 'user' })
      } catch (err) {
        this.dispatchLog.warn(`subagents.interrupt failed for ${targetChild}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  getDispatches(): readonly DispatchRecord[] {
    return [...this.kernel.dispatches.values()]
  }

  /**
   * Return whether any queued/running/waiting dispatch is assigned to `seatId`.
   * Covers lazy specialist seats whose work runs in bound child sessions.
   * @param seatId - Advisor seat identifier.
   * @returns Busy indicator plus optional machine-readable reason.
   */
  hasOpenDispatchForSeat(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    for (const rec of this.kernel.dispatches.values()) {
      if (rec.toSeatId !== seatId) continue
      if (rec.status === 'queued' || rec.status === 'running' || rec.status === 'waiting_approval') {
        return { busy: true, reason: `dispatch_${rec.status}` }
      }
    }
    return { busy: false }
  }

  /**
   * Whether any genuinely in-flight dispatch exists (ignores terminal `interrupted` history).
   * @returns True when a queued/running/waiting_approval dispatch is present.
   */
  hasAnyOpenDispatch(): boolean {
    for (const rec of this.kernel.dispatches.values()) {
      if (rec.status === 'queued' || rec.status === 'running' || rec.status === 'waiting_approval') return true
    }
    return false
  }

  getActiveDispatches(): readonly DispatchRecord[] {
    return [...this.kernel.dispatches.values()].filter(
      d => d.status === 'queued' || d.status === 'running' || d.status === 'waiting_approval' || d.status === 'interrupted',
    )
  }

  computeMatterStatus(matterId: string, fallback: MatterStatus): MatterStatus {
    return computeMatterStatusFromDispatches(this.kernel.dispatches, matterId, fallback)
  }

  onHumanMessage(sessionId: string): void {
    const consecutiveWakes = new Map(this.kernel.consecutiveWakes)
    consecutiveWakes.set(sessionId, 0)
    this.kernel = { ...this.kernel, consecutiveWakes }
    // BUG-906: flush any circuit-breaker-parked settlements as soon as the principal starts a new turn.
    void this.flushSettlements(sessionId).catch((err: unknown) => {
      this.dispatchLog.warn(`flushSettlements failed on human message for ${sessionId}: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  onConsultMessage(sessionId: string, dispatchId: string): void {
    // BUG-990: only transition queued dispatches to running; never resurrect terminal states
    // or clobber running / waiting_approval (startedAt / duplicate steps).
    const existing = this.kernel.dispatches.get(dispatchId)
    if (existing === undefined || existing.status !== 'queued') {
      return
    }
    this.setActiveDispatchForSession(sessionId, dispatchId)
    const now = nowIso()
    this.putDispatch({
      ...existing,
      status: 'running',
      startedAt: now,
      steps: appendDispatchStep(existing, `${existing.toDisplayName} 执行中`, 'running', now),
    })
    this.persistDispatches()
  }

  onAssistantMessage(sessionId: string, text: string): void {
    const dispatchId = this.kernel.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const latestReplyByDispatch = new Map(this.kernel.latestReplyByDispatch)
    latestReplyByDispatch.set(dispatchId, text)
    this.kernel = { ...this.kernel, latestReplyByDispatch }
  }

  /**
   * BUG-428: the dispatch whose own session produced the tool event owns the stamp. A stale
   * `activeDispatchBySession` pointing at a sibling is ignored, and a directory already stamped
   * on another dispatch is never duplicated onto this one.
   */
  private resolveDispatchForSession(sessionId: string): DispatchRecord | undefined {
    const activeId = this.kernel.activeDispatchBySession.get(sessionId)
    const active = activeId !== undefined ? this.kernel.dispatches.get(activeId) : undefined
    if (active !== undefined && (active.toSessionId === sessionId || active.childSessionId === sessionId)) return active
    const direct = [...this.kernel.dispatches.values()].filter(r => r.toSessionId === sessionId || r.childSessionId === sessionId)
    return direct.filter(r => !TERMINAL_DISPATCH_STATUSES.has(r.status)).at(-1) ?? direct.at(-1)
  }

  stampDeliverableDir(sessionId: string, dirs: readonly string[]): void {
    const existing = this.resolveDispatchForSession(sessionId)
    if (existing === undefined) return
    const taken = new Set(
      [...this.kernel.dispatches.values()].flatMap(record => (
        record.dispatchId !== existing.dispatchId && record.deliverableDir !== undefined ? [record.deliverableDir] : []
      )),
    )
    const first = dirs.find(dir => !taken.has(dir)) ?? dirs[0]
    if (first === undefined) return
    if (existing.deliverableDir !== undefined && (dirs.includes(existing.deliverableDir) || taken.has(existing.deliverableDir))) return
    if (existing.deliverableDir === first) return
    this.putDispatch({ ...existing, deliverableDir: first })
    this.persistDispatches()
  }

  private persistDispatches(): { readonly ok: true } | { readonly ok: false; readonly error: string } {
    if (this.disposed) return { ok: true }
    if (this.lastLoadError !== undefined) {
      this.dispatchLog.error(`refusing to persist dispatches.json after boot load error: ${this.lastLoadError}`)
      return { ok: false, error: this.lastLoadError }
    }
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return { ok: true }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const kept = trimDispatchRecords([...this.kernel.dispatches.values()])
      const written = writeJsonCas(host.dataDir, CABINET_DISPATCHES_FILE, kept, {
        expectedSha256: this.lastDiskSha256,
        label: CABINET_DISPATCHES_FILE,
      })
      if (written.kind === 'ok') {
        this.lastDiskSha256 = written.sha256
        this.lastSyncedRecords = new Map(kept.map(r => [r.dispatchId, r]))
        this.lastPersistError = undefined
        if (kept.length !== this.kernel.dispatches.size) {
          this.kernel = rehydrateDispatchKernelState(this.kernel, kept)
        }
        return { ok: true }
      }
      if (written.kind !== 'conflict' || attempt === 2) {
        const error = written.kind === 'conflict'
          ? `${CABINET_DISPATCHES_FILE} CAS conflict (expected=${this.lastDiskSha256 ?? 'absent'}, actual=${written.actualSha256 ?? 'absent'})`
          : `${CABINET_DISPATCHES_FILE} write refused (${written.kind}): ${describeFailure(written) ?? written.kind}`
        this.lastPersistError = error
        this.dispatchLog.error(`failed to persist dispatches.json: ${error}`)
        return { ok: false, error }
      }
      // Bounded three-way merge (base = last synced snapshot, disk = external repair, memory = this
      // process): external additions and edits/deletions of unchanged records are adopted; newer
      // in-memory changes win; in-memory deletions of unchanged known records are respected.
      const raw = readJsonArrayWithHash(host.dataDir, CABINET_DISPATCHES_FILE, CABINET_DISPATCHES_FILE)
      if (raw.kind !== 'ok') break
      const parsed = parseDispatchRecordsArray(raw.value.items)
      if (parsed.kind !== 'ok') break
      const base = this.lastSyncedRecords
      const memory = this.kernel.dispatches
      const merged = new Map<string, DispatchRecord>()
      const seen = new Set<string>()
      for (const diskRec of parsed.value) {
        seen.add(diskRec.dispatchId)
        const baseRec = base?.get(diskRec.dispatchId)
        const memRec = memory.get(diskRec.dispatchId)
        if (baseRec !== undefined) {
          if (memRec === undefined) continue // deleted in memory → deletion wins
          if (baseRec === memRec) merged.set(diskRec.dispatchId, diskRec) // unchanged in memory → take external edit
          else merged.set(diskRec.dispatchId, memRec) // newer in-memory change wins
          continue
        }
        merged.set(diskRec.dispatchId, memRec ?? diskRec)
      }
      for (const [dispatchId, memRec] of memory) {
        if (seen.has(dispatchId)) continue
        const baseRec = base?.get(dispatchId)
        if (baseRec === undefined || baseRec !== memRec) merged.set(dispatchId, memRec) // new/changed memory record
        // unchanged record missing from disk → external deletion → do not resurrect
      }
      const mergedTrimmed = trimDispatchRecords([...merged.values()])
      this.kernel = rehydrateDispatchKernelState(this.kernel, mergedTrimmed)
      this.lastSyncedRecords = new Map(mergedTrimmed.map(r => [r.dispatchId, r]))
      this.lastDiskSha256 = raw.value.sha256
    }
    const error = `${CABINET_DISPATCHES_FILE} CAS conflict retries exhausted`
    this.lastPersistError = error
    this.dispatchLog.error(`failed to persist dispatches.json: ${error}`)
    return { ok: false, error }
  }

  private liveSessionOf(sessionId: string): unknown {
    return this.ctx.agents.list().find(a => String(a.id) === sessionId)?.session
  }

  /** Release path claims held by a dispatch child once that dispatch stops being active. */
  private releaseDispatchWriteOwnership(sessionId: string | undefined): void {
    if (sessionId === undefined) return
    const host = this.ctx.get('cabinetHost')
    host?.subagentWriteOwnership.releaseSession(sessionId)
  }

  private cleanupDispatchTracking(dispatchId: string, sessionId?: string): void {
    this.activationAbortControllers.delete(dispatchId)
    const cleaned = cleanupDispatchTrackingInKernel(this.kernel, dispatchId, sessionId)
    this.kernel = cleaned.nextState
    this.applyOwnershipReleases(cleaned.releaseWriteOwnershipSessionIds)
  }

  dismissDispatch(dispatchId: string): boolean {
    const plan = planDismissDispatch(this.kernel, dispatchId)
    if (!plan.found) return false
    const prevAbort = this.activationAbortControllers.get(dispatchId)
    this.activationAbortControllers.delete(dispatchId)
    this.kernel = plan.nextState

    const saved = this.persistDispatches()
    if (!saved.ok) {
      this.kernel = plan.rollbackState
      if (prevAbort !== undefined) this.activationAbortControllers.set(dispatchId, prevAbort)
      throw new CabinetDomainError('CONFLICT', 409, saved.error, 'dispatches_persist_failed')
    }
    this.applyOwnershipReleases(plan.releaseWriteOwnershipSessionIds)
    return true
  }

  noteDispatchMilestone(sessionId: string, toolName: string, touchedDeliverable: boolean): void {
    const res = applyDispatchMilestone(this.kernel, {
      sessionId,
      toolName,
      touchedDeliverable,
      milestoneLabels: DISPATCH_MILESTONE_LABELS,
      now: nowIso(),
    })
    if (!res.changed) return
    this.kernel = res.nextState
    this.persistDispatches()
  }

  noteVerificationOutcome(event: VerificationOutcomeEvent): void {
    if (this.disposed || event.aborted === true) return
    const res = applyVerificationOutcomeToDispatch(this.kernel, {
      sessionId: event.sessionId,
      ok: event.ok,
      figuresCount: event.figuresCount,
      citationsCount: event.citationsCount,
      ...(event.receiptSha256 !== undefined ? { receiptSha256: event.receiptSha256 } : {}),
      now: nowIso(),
    })
    if (!res.changed) return
    this.kernel = res.nextState
    this.persistDispatches()
  }

  handleAsyncWaitingApproval(sessionId: string, reason: string): void {
    const res = transitionDispatchWaitingApproval(this.kernel, { sessionId, reason, now: nowIso() })
    if (res.kind === 'noop') return
    if (res.kind === 'subagent_auto_reject') {
      recordCabinetTrace(this.liveSessionOf(sessionId), 'plugin:cabinet/dispatch', {
        phase: 'approval_auto_rejection_expected',
        dispatchId: res.existing.dispatchId,
        fromSeatId: res.existing.fromSeatId,
        toSeatId: res.existing.toSeatId,
        toSessionId: sessionId,
        mode: 'async',
        reason,
      }, { defer: true, logger: this.dispatchLog })
      this.dispatchLog.info(
        `dispatch ${res.existing.dispatchId} (${res.existing.toSeatId}) approval ask will auto-reject (subagent approvalPolicy=never): ${reason}`,
      )
      return
    }
    this.kernel = res.nextState
    this.persistDispatches()
    this.syncMatterFromDispatch(res.updated)
    recordCabinetTrace(this.liveSessionOf(sessionId), 'plugin:cabinet/dispatch', {
      phase: 'waiting_approval',
      dispatchId: res.existing.dispatchId,
      fromSeatId: res.existing.fromSeatId,
      toSeatId: res.existing.toSeatId,
      toSessionId: sessionId,
      mode: 'async',
      reason,
    }, { defer: true, logger: this.dispatchLog })
    this.dispatchLog.warn(`dispatch ${res.existing.dispatchId} (${res.existing.toSeatId}) waiting_approval: ${reason}`)
    if (res.enqueueWaitingNotice) {
      this.enqueueSettlement(res.updated, '', true)
    }
  }

  handleApprovalDecided(sessionId: string, outcome: 'approved' | 'rejected'): void {
    const res = transitionDispatchApprovalDecided(this.kernel, {
      sessionId,
      outcome,
      pendingInteractionsCount: this.getPendingInteractionsCount(sessionId),
      neverApprovalRejectedStep: NEVER_APPROVAL_REJECTED_STEP,
      approvalRejectedStep: APPROVAL_REJECTED_STEP,
      now: nowIso(),
    })
    if (!res.changed || res.updated === undefined) return
    this.kernel = res.nextState
    this.persistDispatches()
    this.syncMatterFromDispatch(res.updated)
  }

  maybeResumeRunningAfterInteraction(
    sessionId: string,
    resolution: 'approved' | 'rejected' | 'answered',
  ): void {
    const res = transitionDispatchResumeAfterInteraction(this.kernel, {
      sessionId,
      resolution,
      pendingInteractionsCount: this.getPendingInteractionsCount(sessionId),
      approvalRejectedStep: APPROVAL_REJECTED_STEP,
      now: nowIso(),
    })
    if (!res.changed || res.updated === undefined) return
    this.kernel = res.nextState
    this.persistDispatches()
    this.syncMatterFromDispatch(res.updated)
  }

  private settleAsyncDispatch(dispatchId: string, sessionId: string, rawReply: string, errorReason?: string): void {
    if (this.disposed) return
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return
    const existing = this.kernel.dispatches.get(dispatchId)
    if (existing === undefined) return
    const targetSeat = host.getSeatById(existing.toSeatId)
    const deliverableDir = this.observedDeliverableDirs(existing.childSessionId)[0]
      ?? this.observedDeliverableDirs(existing.toSessionId)[0]
    const res = settleDispatchInKernel(this.kernel, {
      dispatchId,
      sessionId,
      rawReply,
      ...(errorReason !== undefined ? { errorReason } : {}),
      ...(targetSeat !== undefined ? { targetPreset: targetSeat.preset } : {}),
      untrustedSession: host.taint.effective(sessionId).untrustedInput,
      ...(deliverableDir !== undefined ? { deliverableDir } : {}),
      mode: 'async',
      now: nowIso(),
    })
    if (!res.settled) return
    this.activationAbortControllers.delete(dispatchId)
    this.kernel = res.nextState
    this.applyOwnershipReleases(res.releaseWriteOwnershipSessionIds)
    this.persistDispatches()
    this.syncMatterFromDispatch(res.updated, errorReason !== undefined ? undefined : res.reply)

    const startedMs = Date.parse(existing.startedAt ?? existing.queuedAt)
    const durationMs = Number.isFinite(startedMs) ? Math.max(0, Date.now() - startedMs) : undefined
    recordCabinetTrace(this.liveSessionOf(sessionId), 'plugin:cabinet/dispatch', {
      phase: 'settled',
      dispatchId,
      fromSeatId: existing.fromSeatId,
      toSeatId: existing.toSeatId,
      toSessionId: sessionId,
      mode: 'async',
      ...(durationMs !== undefined ? { durationMs } : {}),
    }, { defer: true, logger: this.dispatchLog })

    this.propagateDispatchResultTaint(res.updated.fromSessionId, targetSeat, res.updated.dispatchId, sessionId)
    this.enqueueSettlement(res.updated, res.reply, false, targetSeat?.preset)
  }

  handleAsyncTurnEnd(sessionId: string, endReason?: string): void {
    const dispatchId = this.kernel.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    if (this.kernel.subagentActivationDispatchIds.has(dispatchId)) return
    if (!this.kernel.asyncDispatchIds.has(dispatchId)) return
    const activeDispatchBySession = new Map(this.kernel.activeDispatchBySession)
    activeDispatchBySession.delete(sessionId)
    this.kernel = { ...this.kernel, activeDispatchBySession }
    const isErr = endReason !== undefined && endReason !== 'completed'
    const reply = this.kernel.latestReplyByDispatch.get(dispatchId) ?? (isErr ? `(执行未完成：${endReason})` : '(completed with no text output)')
    this.settleAsyncDispatch(dispatchId, sessionId, reply, isErr ? endReason : undefined)
  }

  private propagateDispatchResultTaint(
    callerSessionId: string,
    targetSeat: SeatSpec | undefined,
    dispatchId: string,
    targetSessionId?: string,
  ): void {
    if (targetSeat === undefined) return
    const targetTaint = targetSessionId !== undefined
      ? this.ctx.cabinetHost.taint.effective(targetSessionId)
      : undefined
    if (targetSeat.preset === 'cabinet-sealed' || targetTaint?.confidentialRead === true) {
      this.ctx.cabinetHost.taint.markConfidential(callerSessionId, `dispatch:${targetSeat.id}:${dispatchId}`)
    }
    if (targetSeat.preset === 'cabinet-external' || targetTaint?.untrustedInput === true) {
      this.ctx.cabinetHost.taint.markUntrusted(callerSessionId, `dispatch:${targetSeat.id}:${dispatchId}`)
    }
  }

  private propagateForwardDispatchTaint(
    callerSessionId: string,
    callerSeat: SeatSpec,
    targetSeat: SeatSpec,
    dispatchId: string,
    targetSessionId: string,
    contextFiles?: readonly string[],
  ): void {
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return
    // Only `cabinet-external` targets legitimately drop confidential taint: the cross-seat gate
    // has already approved that transfer. A `cabinet-general` seat with `clearance: internal`
    // can still dispatch onward (e.g. to an external seat), so it must keep the caller's taint.
    if (targetSeat.preset === 'cabinet-external') return
    const callerTaint = host.effectiveSessionTaint(callerSessionId)
    if (callerTaint.untrustedInput) {
      host.taint.markUntrusted(targetSessionId, `dispatch-forward:${dispatchId}:${callerSessionId}`)
    }
    if (callerTaint.confidentialRead) {
      host.taint.markConfidential(targetSessionId, `dispatch-forward:${dispatchId}:${callerSessionId}`)
    }
    if (contextFiles !== undefined && contextFiles.length > 0) {
      for (const relOrAbs of contextFiles) {
        const canonical = resolveCanonicalSync(expandTildePath(relOrAbs, host.userHome), host.deskDir)
        if (host.isConfidentialReadTarget(canonical, host.deskDir, callerSeat.id)) {
          host.taint.markConfidential(targetSessionId, `dispatch-context:${dispatchId}:${relOrAbs}`)
        }
        if (host.isUntrustedReadTarget(canonical, host.deskDir, callerSeat)) {
          host.taint.markUntrusted(targetSessionId, `dispatch-context:${dispatchId}:${relOrAbs}`)
        }
      }
    }
  }

  private enqueueSettlement(
    record: DispatchRecord,
    reply: string,
    immediate: boolean,
    preset?: CabinetPresetId,
  ): void {
    const fromSid = record.fromSessionId
    const queue = [...(this.kernel.pendingSettlements.get(fromSid) ?? []).filter(e => e.record.dispatchId !== record.dispatchId)]
    queue.push({ record, reply, ...(preset !== undefined ? { preset } : {}) })
    const pendingSettlements = new Map(this.kernel.pendingSettlements)
    pendingSettlements.set(fromSid, queue)
    this.kernel = { ...this.kernel, pendingSettlements }

    if (immediate || this.coalesceWindowMs <= 0) {
      const prev = this.coalesceTimers.get(fromSid)
      if (prev !== undefined) {
        clearTimeout(prev)
        this.coalesceTimers.delete(fromSid)
      }
      queueMicrotask(() => {
        if (!this.disposed) void this.flushSettlements(fromSid)
      })
      return
    }

    if (!this.coalesceTimers.has(fromSid)) {
      const timer = setTimeout(() => {
        this.coalesceTimers.delete(fromSid)
        if (!this.disposed) void this.flushSettlements(fromSid)
      }, this.coalesceWindowMs)
      if (typeof timer.unref === 'function') timer.unref()
      this.coalesceTimers.set(fromSid, timer)
    }
  }

  private flushSettlements(fromSessionId: string): Promise<void> {
    if (this.disposed) return Promise.resolve()
    return this.ctx.cabinetHost.writeQueue.run(
      `settlement:${fromSessionId}`,
      () => this.runFlushSettlements(fromSessionId),
    )
  }

  private isSessionArchived(sessionId: string): boolean {
    const archivedIds = this.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []
    return archivedIds.some(id => String(id) === sessionId)
  }

  private isDisposed(): boolean {
    return this.disposed
  }

  /**
   * BUG-613: name a freshly spawned specialist session after its seat and task. Without this DSH's
   * built-in fallback titles it from the first line of the envelope (`[[CABINET_CONSULT:…]] Fro…`).
   * Goes through the `sessionTitle` service on the live child Session: `sessionController.rename`
   * is ordinary-session routing and refuses a subagent-owned identity (`session/agent-busy`).
   * Best-effort: a title is cosmetic, so a failed rename must never fail or roll back the dispatch.
   */
  private titleSpecialistSession(sessionId: SessionId, title: string): void {
    try {
      const session = this.ctx.agents.get(sessionId)?.session
      if (session === undefined) throw new Error('specialist session is not live in the agent store')
      const titles = sessionTitleRenamer(getOptionalCtxService(this.ctx, 'sessionTitle'))
      if (titles === undefined) throw new Error('the session-title service is not provided')
      titles.rename(session, title)
    } catch (err) {
      this.dispatchLog.warn(`could not title specialist session ${String(sessionId)}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private async runFlushSettlements(fromSessionId: string): Promise<void> {
    if (this.disposed) return
    const isArchivedNow = (): boolean => (
      this.ctx.cabinetHost.getMatterBySessionId(fromSessionId)?.status === 'archived'
      || this.isSessionArchived(fromSessionId)
    )
    const preCheck = planSettlementFlushPreCheck(this.kernel, fromSessionId, {
      isArchived: isArchivedNow(),
      maxConsecutiveWakes: this.maxConsecutiveWakes,
    })
    this.kernel = preCheck.nextState
    if (preCheck.kind === 'drop_archived' || preCheck.kind === 'empty' || preCheck.kind === 'prune_interrupted') return
    if (preCheck.kind === 'circuit_break') {
      const ids = preCheck.activeBatch.map(b => b.record.dispatchId).join(', ')
      this.dispatchLog.warn(
        `maxConsecutiveWakes (${this.maxConsecutiveWakes}) reached for ${fromSessionId}; suppressing auto-wakeup for ${ids}`,
      )
      const firstEntry = preCheck.activeBatch[0]
      if (firstEntry === undefined) return
      const first = firstEntry.record
      recordCabinetTrace(this.liveSessionOf(fromSessionId), 'plugin:cabinet/dispatch', {
        phase: 'circuit_break',
        dispatchId: first.dispatchId,
        fromSeatId: first.fromSeatId,
        toSeatId: first.toSeatId,
        batchSize: preCheck.activeBatch.length,
        reason: `maxConsecutiveWakes=${this.maxConsecutiveWakes}`,
      }, { logger: this.dispatchLog })
      return
    }
    const { batchIds } = preCheck

    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(fromSessionId))
    if (this.isDisposed()) return
    if (isArchivedNow()) {
      const pendingSettlements = new Map(this.kernel.pendingSettlements)
      pendingSettlements.delete(fromSessionId)
      this.kernel = { ...this.kernel, pendingSettlements }
      return
    }

    if ('error' in resolved) {
      const errCode = (resolved.error as { readonly code?: unknown }).code
      const errMessage = resolved.error.message
      const isPermanent = errCode === 'session/not-found'
        || (errCode === 'session/agent-busy' && errMessage.includes('owned by subagent routing'))
      if (isPermanent) {
        this.kernel = commitSettlementFlushOutcome(this.kernel, fromSessionId, { batchIds, outcome: 'permanent_error' })
        this.dispatchLog.warn(
          `dropping settlement batch for unreachable caller session ${fromSessionId} (${errCode}): ${errMessage}`,
        )
        return
      }
      // BUG-991: keep queued settlements on transient resolveAgent failure so the next human turn can retry.
      this.dispatchLog.warn(
        `could not wake caller session ${fromSessionId} for dispatch callback: ${errMessage}`,
      )
      return
    }

    const latestQueue = this.kernel.pendingSettlements.get(fromSessionId) ?? []
    const batch = latestQueue.filter(e => batchIds.has(e.record.dispatchId))
    const { deliveredBatch, sections, summary, envelope } = composeSettlementWakeupBatch({
      batch,
      liveRecordOf: (dispatchId, fallback) => this.kernel.dispatches.get(dispatchId) ?? fallback,
      dataDir: this.ctx.cabinetHost.dataDir,
      isConfidentialSeat: seatId => this.ctx.cabinetHost.getSeatById(seatId)?.clearance === 'confidential',
      warn: (msg) => { this.dispatchLog.warn(msg) },
    })
    if (sections.length === 0) {
      this.kernel = commitSettlementFlushOutcome(this.kernel, fromSessionId, { batchIds, outcome: 'empty_sections' })
      return
    }

    try {
      resolved.agent.followup(createUserMessage({
        content: [{ type: 'text', text: envelope }],
        source: {
          kind: DISPATCH_RESULT_SOURCE_KIND,
          form: 'notice',
          summary: summary.slice(0, 120),
          dispatchIds: deliveredBatch.map(b => b.record.dispatchId),
        },
      }))
    } catch (err) {
      // BUG-991: preserve batch and wake counter if followup delivery throws.
      this.dispatchLog.warn(
        `could not deliver followup to caller session ${fromSessionId} for dispatch callback: ${err instanceof Error ? err.message : String(err)}`,
      )
      return
    }

    this.kernel = commitSettlementFlushOutcome(this.kernel, fromSessionId, {
      batchIds,
      outcome: 'delivered',
      deliveredRecords: deliveredBatch.map(b => b.record),
    })
    const firstDelivered = deliveredBatch[0]
    if (firstDelivered !== undefined) {
      const first = firstDelivered.record
      recordCabinetTrace(resolved.agent.session, 'plugin:cabinet/dispatch', {
        phase: 'wakeup',
        dispatchId: first.dispatchId,
        fromSeatId: first.fromSeatId,
        toSeatId: first.toSeatId,
        batchSize: deliveredBatch.length,
        mode: 'async',
      }, { logger: this.dispatchLog })
    }
  }

  interruptOpenDispatchesForMatter(matterId: string): number {
    const plan = planInterruptOpenDispatchesForMatter(this.kernel, matterId, nowIso())
    if (plan.interruptedCount === 0) return 0
    this.kernel = plan.nextState
    for (const child of plan.abortChildren) {
      this.interruptLiveDispatchChild(child.dispatchId, child.childSessionId)
    }
    for (const fromSid of plan.clearTimerSessionIds) {
      const timer = this.coalesceTimers.get(fromSid)
      if (timer !== undefined) {
        clearTimeout(timer)
        this.coalesceTimers.delete(fromSid)
      }
    }
    this.persistDispatches()
    return plan.interruptedCount
  }

  /** Serialize dispatch activation per (matter-or-caller, target seat) (F2=A concurrent spawn guard). */
  private async withDispatchSeatLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.dispatchSeatLocks.get(key) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const tail = prev.then(() => gate)
    this.dispatchSeatLocks.set(key, tail)
    await prev.catch(() => {})
    try {
      return await fn()
    } finally {
      release()
      if (this.dispatchSeatLocks.get(key) === tail) this.dispatchSeatLocks.delete(key)
    }
  }

  /** Register `cabinet_ask` on an eligible dispatch-capable seat agent and return its disposer. */
  createDispatchTool(agent: Agent, _seat: SeatSpec): () => void {
    const host: CabinetHostService = this.ctx.cabinetHost
    const sid = String(agent.id)

    return agent.ctx.tools.register(defineTool({
      name: 'cabinet_ask',
      description: 'Dispatch a task to a specialist advisor seat via a single-hop native session message. Defaults to non-blocking background execution (wait=false): returns immediately so you can confirm receipt in 1-2 short sentences while the specialist works in parallel and reports back automatically. Target seats do not have cabinet_ask (no loops). Never breaks into a human 1v1 conversation. When in the Lobby and a dedicated Matter already exists or should be opened, use cabinet_open_matter instead of dispatching heavy deliverables into the Lobby. When the principal explicitly asks to delegate to a specialist inside an open Matter, dispatch immediately with explicit default assumptions in brief rather than replying with an intake questionnaire first.',
      parameters: {
        to: { type: 'string', required: true, description: 'Target seat id from your canConsult list.' },
        title: { type: 'string', description: 'Short task title shown in background status pill and completion notice.' },
        brief: { type: 'string', required: true, description: 'Clear, self-contained task brief (desensitized if targeting an external-tier seat).' },
        contextFiles: {
          type: 'array',
          description: 'Optional workspace-relative file paths for the target advisor to inspect.',
          items: { type: 'string' },
        },
        wait: { type: 'boolean', description: 'Set true ONLY if you must block up to 90s for the reply inline; default false (non-blocking background dispatch with automatic callback).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', required: true },
            to: { type: 'string', required: true },
            dispatchId: { type: 'string', required: true },
            title: { type: 'string' },
            sessionId: { type: 'string' },
            reply: { type: 'string' },
            reason: { type: 'string' },
            guidance: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.status === 'completed'
            ? `[cabinet_ask completed | to=${value.to}]\n${value.reply ?? ''}`
            : `[cabinet_ask ${value.status} | to=${value.to}${value.title ? ` | title=${value.title}` : ''}] ${value.reason ?? ''}${value.guidance ? `\n${value.guidance}` : ''}`,
        }],
        presentationMeta: (_args, value) => ({ dispatchId: value.dispatchId }),
      },
      timeoutMs: this.ctx.cabinetHost.resolveToolTimeoutMs('cabinet_ask', 300_000),
      execute: async ({ to, title, brief, contextFiles, wait }, exec) => {
        const seat = host.resolveEffectiveSeat(agent)
        const dispatchId = `dsp-${randomUUID().slice(0, 12)}`
        const taskTitle = (title ?? '').trim() || brief.trim().replace(/\s+/g, ' ').slice(0, 28) || '后台任务'
        if (exec.signal.aborted) {
          return { status: 'error', to, dispatchId, title: taskTitle, reason: 'Dispatch aborted before execution.' }
        }
        const targetSeat = host.getSeatById(to)
        if (targetSeat === undefined || targetSeat.disabled === true) {
          return { status: 'error', to, dispatchId, title: taskTitle, reason: `Unknown or disabled target seat "${to}".` }
        }
        if (!seat.canDispatch || !seat.canConsult.includes(to)) {
          return { status: 'error', to, dispatchId, title: taskTitle, reason: `Seat "${seat.id}" is not permitted to consult "${to}".` }
        }

        const filesBlock = contextFiles && contextFiles.length > 0
          ? `\nContext files:\n${contextFiles.map(f => `- ${f}`).join('\n')}`
          : ''
        const envelope = [
          `[[CABINET_CONSULT:${dispatchId}]]`,
          `From seat: ${seat.displayName} (${seat.id})`,
          `Task: ${taskTitle}`,
          `Brief:\n${brief}${filesBlock}`,
        ].join('\n\n')
        const shouldWait = wait === true
        const matter = host.getMatterBySessionId(sid)

        return this.withDispatchSeatLock(`dispatch-seat:${matter?.matterId ?? sid}:${to}`, async () => {
          // Re-read after awaiting the per-seat activation lock: a sibling dispatch may have just
          // bound a child or a concurrent seat edit may have changed the target tier/signature.
          const targetSeat = host.getSeatById(to)
          if (targetSeat === undefined || targetSeat.disabled === true) {
            return { status: 'error', to, dispatchId, title: taskTitle, reason: `Unknown or disabled target seat "${to}".` }
          }
          const matter = host.getMatterBySessionId(sid)
          const subagents = this.ctx.get('subagents')
          if (subagents !== undefined && typeof subagents.startActivation === 'function') {
            const existingChildId = matter?.specialistChildren?.[to]
            const authDirsSig = targetSeat.authorizedDirs
              .map(d => `${d.mode}:${d.trust ?? 'trusted'}:${d.path}`)
              .sort()
              .join(',')
            const knowledgeSig = (targetSeat.knowledge ?? [])
              .map(k => `${k.id}:${k.scope}:${k.classification}:${k.trust}:${k.path}`)
              .sort()
              .join(',')
            const targetChildSig = [
              targetSeat.preset,
              targetSeat.clearance,
              effectiveCapabilityRotationSignature(resolveEffectiveCapabilities(targetSeat)),
              authDirsSig,
              knowledgeSig,
            ].join('|')
            // BUG-889 (RES-REM): reuse the persisted specialist child only when its signed
            // preset/clearance/capability signature still matches. DSH 0.3.0 disposes the child
            // agent after a turn; `subagents.sendMessage` natively cold-resumes it (F2=A).
            const existingChildLive = existingChildId !== undefined
            && !this.kernel.activeDispatchBySession.has(existingChildId)
            && matter?.specialistChildSignatures?.[existingChildId] === targetChildSig
            if (existingChildLive && typeof subagents.sendMessage === 'function') {
              try {
                const now = nowIso()
                const record: DispatchRecord = {
                  dispatchId,
                  fromSeatId: seat.id,
                  fromSessionId: sid,
                  toSeatId: to,
                  toDisplayName: targetSeat.displayName,
                  toSessionId: existingChildId,
                  toPreset: targetSeat.preset,
                  matterId: matter.matterId,
                  executionMode: 'subagent',
                  childSessionId: existingChildId,
                  title: taskTitle,
                  status: 'running',
                  queuedAt: now,
                  startedAt: now,
                  taintProvenance: targetSeat.preset === 'cabinet-external' ? 'web-tainted' : 'local-trusted',
                  steps: [
                    { label: '专事续聊既有隔离子席', status: 'done', at: now },
                    { label: `${targetSeat.displayName} 隔离执行中`, status: 'running', at: now },
                  ],
                }
                this.putDispatch(record)
                this.setActiveDispatchForSession(existingChildId, dispatchId)
                if (!shouldWait) this.setAsyncDispatch(dispatchId, true)
                this.propagateForwardDispatchTaint(sid, seat, targetSeat, dispatchId, existingChildId, contextFiles)
                this.persistDispatches()

                if (!shouldWait) {
                  try {
                    await subagents.sendMessage(agent, SessionId(existingChildId), [{ type: 'text', text: envelope }], { signal: exec.signal })
                  } catch (sendErr) {
                    this.cleanupDispatchTracking(dispatchId, existingChildId)
                    this.removeDispatch(dispatchId)
                    this.persistDispatches()
                    throw sendErr
                  }
                  this.syncMatterFromDispatch(record)
                  recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
                    phase: 'enqueue',
                    dispatchId,
                    fromSeatId: seat.id,
                    toSeatId: to,
                    toSessionId: existingChildId,
                    mode: 'async',
                  }, { logger: this.dispatchLog })
                  return {
                    status: 'dispatched',
                    to,
                    dispatchId,
                    title: taskTitle,
                    sessionId: existingChildId,
                    reason: `Continued "${taskTitle}" on isolated ${targetSeat.displayName} subagent in background. Results will return to this thread automatically.`,
                  }
                }

                const syncOutcome = await this.waitForSessionTurn(
                  existingChildId,
                  dispatchId,
                  targetSeat,
                  taskTitle,
                  sid,
                  exec.signal,
                  async () => {
                    await subagents.sendMessage(agent, SessionId(existingChildId), [{ type: 'text', text: envelope }], { signal: exec.signal })
                    this.syncMatterFromDispatch(record)
                  }, true)
                if (syncOutcome.status === 'completed') {
                  this.cleanupDispatchTracking(dispatchId, existingChildId)
                  this.settleSyncDispatchRecord(record, syncOutcome.reply ?? '', existingChildId)
                } else if (syncOutcome.status === 'awaiting_principal_in_advisor_session') {
                  const liveRec = this.kernel.dispatches.get(dispatchId)
                  if (liveRec !== undefined && !TERMINAL_DISPATCH_STATUSES.has(liveRec.status)) {
                    this.setAsyncDispatch(dispatchId, true)
                    if (syncOutcome.reason === 'ask_user_question') {
                      this.recordWaitingQuestionDispatch(dispatchId, record, syncOutcome.reason)
                    }
                  }
                } else if (syncOutcome.status === 'error') {
                  this.cleanupDispatchTracking(dispatchId, existingChildId)
                  this.recordErroredDispatch(dispatchId, record, syncOutcome.reason ?? 'error')
                }
                return syncOutcome
              } catch (err) {
                this.interruptLiveDispatchChild(dispatchId, existingChildId)
                this.cleanupDispatchTracking(dispatchId, existingChildId)
                this.removeDispatch(dispatchId)
                this.dispatchLog.warn(`sendMessage continuation failed for ${existingChildId}, spawning fresh specialist subagent: ${err instanceof Error ? err.message : String(err)}`)
              }
            }

            // Resolve supported reasoningEffort BEFORE persisting dispatch/matter state or binding the child,
            // so a dispose, abort, or parent model switch during `resolveModelInfo` never leaves orphan state.
            const activeModel = agent.model.current()
            const activeEffort = activeModel?.reasoningEffort ?? agent.options.reasoningEffort
            const supportsThinking = activeEffort !== ReasoningEffortId('off')
            const targetCaps = resolveEffectiveCapabilities(targetSeat)
            const desiredSubagentEffort = supportsThinking
              ? (targetCaps.reasoningEffort === 'inherit' ? 'high' : targetCaps.reasoningEffort)
              : undefined
            let subagentEffort = desiredSubagentEffort !== undefined
              ? await resolveSupportedEffortForModel(
                this.ctx,
                activeModel?.provider,
                activeModel?.model,
                desiredSubagentEffort,
                this.dispatchLog,
              )
              : undefined
            const isAbortedOrDisposed = (): boolean => this.disposed || exec.signal.aborted
            if (isAbortedOrDisposed()) {
              return { status: 'error', to, dispatchId, title: taskTitle, reason: 'Dispatch aborted before execution.' }
            }
            const latestModel = agent.model.current()
            if (latestModel?.provider !== activeModel?.provider || latestModel?.model !== activeModel?.model) {
              const latestEffort = latestModel?.reasoningEffort ?? agent.options.reasoningEffort
              const latestSupportsThinking = latestEffort !== ReasoningEffortId('off')
              const latestDesired = latestSupportsThinking
                ? (targetCaps.reasoningEffort === 'inherit' ? 'high' : targetCaps.reasoningEffort)
                : undefined
              subagentEffort = latestDesired !== undefined
                ? await resolveSupportedEffortForModel(
                  this.ctx,
                  latestModel?.provider,
                  latestModel?.model,
                  latestDesired,
                  this.dispatchLog,
                )
                : undefined
              if (isAbortedOrDisposed()) {
                return { status: 'error', to, dispatchId, title: taskTitle, reason: 'Dispatch aborted before execution.' }
              }
            }
            const subagentOptions = {
              ...(subagentEffort !== undefined ? { reasoningEffort: ReasoningEffortId(subagentEffort) } : {}),
              ...(targetCaps.maxTokens !== undefined ? { maxTokens: targetCaps.maxTokens } : {}),
            }

            const childSid = randomUUID()
            const childId = SessionId(childSid)
            const prevBoundChild = matter?.specialistChildren?.[to]
            host.bindSubagentSeat(childSid, targetSeat.id, matter?.matterId)
            if (matter !== undefined) {
              this.bindMatterSpecialistChild(matter.matterId, to, childSid, targetChildSig)
            }

            const now = nowIso()
            const record: DispatchRecord = {
              dispatchId,
              fromSeatId: seat.id,
              fromSessionId: sid,
              toSeatId: to,
              toDisplayName: targetSeat.displayName,
              toSessionId: childSid,
              toPreset: targetSeat.preset,
              ...(matter !== undefined ? { matterId: matter.matterId } : {}),
              executionMode: 'subagent',
              childSessionId: childSid,
              title: taskTitle,
              status: 'running',
              queuedAt: now,
              startedAt: now,
              taintProvenance: targetSeat.preset === 'cabinet-external' ? 'web-tainted' : 'local-trusted',
              steps: [
                { label: '派生隔离专席子代理', status: 'done', at: now },
                { label: `${targetSeat.displayName} 隔离执行中`, status: 'running', at: now },
              ],
            }
            this.putDispatch(record)
            this.setActiveDispatchForSession(childSid, dispatchId)
            if (!shouldWait) this.addSubagentActivation(dispatchId)
            this.propagateForwardDispatchTaint(sid, seat, targetSeat, dispatchId, childSid, contextFiles)
            this.persistDispatches()

            const activationAbort = new AbortController()
            this.activationAbortControllers.set(dispatchId, activationAbort)
            const onExecAbortForStart = (): void => { activationAbort.abort() }
            if (shouldWait) {
              const isExecAborted = (): boolean => exec.signal.aborted
              if (isExecAborted()) activationAbort.abort()
              else exec.signal.addEventListener('abort', onExecAbortForStart, { once: true })
            }
            let activationStarted = false
            try {
              const activation = await subagents.startActivation({
                provider: 'spawn',
                label: `${targetSeat.displayName} · ${taskTitle}`.slice(0, 64),
                childId,
                parent: agent,
                prompt: [{ type: 'text', text: envelope }],
                agentPreset: targetSeat.preset,
                cwd: host.deskDir,
                maxDepth: 1,
                ...(Object.keys(subagentOptions).length > 0 ? { agentOptions: subagentOptions } : {}),
                signal: activationAbort.signal,
                delivery: 'caller',
              })
              activationStarted = true
              this.titleSpecialistSession(childId, `${targetSeat.displayName} · ${taskTitle}`.slice(0, 64))
              this.syncMatterFromDispatch(record)

              recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
                phase: 'enqueue',
                dispatchId,
                fromSeatId: seat.id,
                toSeatId: to,
                toSessionId: childSid,
                mode: shouldWait ? 'sync' : 'async',
              }, { logger: this.dispatchLog })

              if (!shouldWait) {
                void activation.result.then(
                  (subRes) => {
                    if (this.disposed) return
                    const errReason = subRes.stopReason !== 'completed' ? subRes.stopReason : undefined
                    const rawText = extractAssistantText(subRes.output) || subRes.diagnostic || ''
                    const text = rawText !== ''
                      ? rawText
                      : (errReason !== undefined ? `(执行未完成：${errReason})` : '(completed with no text output)')
                    this.settleAsyncDispatch(dispatchId, childSid, text, errReason)
                  },
                  (err: unknown) => {
                    if (this.disposed) return
                    const msg = err instanceof Error ? err.message : String(err)
                    this.settleAsyncDispatch(dispatchId, childSid, `Subagent execution failed: ${msg}`, 'error')
                  },
                )
                return {
                  status: 'dispatched',
                  to,
                  dispatchId,
                  title: taskTitle,
                  sessionId: childSid,
                  reason: `Dispatched "${taskTitle}" to isolated ${targetSeat.displayName} subagent in parallel background. Confirm receipt briefly (never guess numbers); results will arrive in this thread automatically.`,
                }
              }

              return await new Promise((resolveOutcome) => {
                let unwoundToAsync = false
                let offEvent = (): void => {}
                const { finish, dispose: cleanupWait } = this.createDispatchWaitHandle({
                  to,
                  dispatchId,
                  taskTitle,
                  sessionId: childSid,
                  signal: exec.signal,
                  timeoutGuidance: 'Wait exceeded 90s; the specialist is STILL running in background and will automatically wake this thread when finished. Do NOT retry or re-send.',
                  resolveOutcome,
                  onExtraCleanup: () => {
                    offEvent()
                    exec.signal.removeEventListener('abort', onExecAbortForStart)
                  },
                  onBeforeResolve: (outcome) => {
                  // BUG-748: any terminal outcome (error / timeout / abort) must propagate the
                  // specialist's confidential/untrusted taint back to the caller too.
                    this.propagateDispatchResultTaint(sid, targetSeat, dispatchId, childSid)
                    const prior = this.kernel.dispatches.get(dispatchId)
                    if (prior !== undefined && TERMINAL_DISPATCH_STATUSES.has(prior.status)) return
                    if (outcome.status === 'awaiting_principal_in_advisor_session') {
                      unwoundToAsync = true
                      this.addSubagentActivation(dispatchId)
                      if (outcome.reason === 'ask_user_question') {
                        const cur = this.kernel.dispatches.get(dispatchId)
                        if (cur !== undefined && !TERMINAL_DISPATCH_STATUSES.has(cur.status) && cur.status !== 'waiting_approval') {
                          const waitingRec: DispatchRecord = {
                            ...cur,
                            status: 'waiting_approval',
                            reason: outcome.reason,
                            steps: appendDispatchStep(cur, '等待人工审批确认', 'warn', nowIso()),
                          }
                          this.putDispatch(waitingRec)
                          this.persistDispatches()
                          this.syncMatterFromDispatch(waitingRec)
                        }
                      }
                    } else if (outcome.status === 'error') {
                      this.cleanupDispatchTracking(dispatchId, childSid)
                      const cur = this.kernel.dispatches.get(dispatchId)
                      if (cur !== undefined && !TERMINAL_DISPATCH_STATUSES.has(cur.status)) {
                        const errRec: DispatchRecord = {
                          ...cur,
                          status: 'error',
                          reason: outcome.reason ?? 'error',
                          finishedAt: nowIso(),
                        }
                        this.putDispatch(errRec)
                        this.persistDispatches()
                        this.syncMatterFromDispatch(errRec)
                      }
                    }
                  },
                })
                if (exec.signal.aborted || this.isDisposed()) {
                  cleanupWait()
                  return
                }
                offEvent = this.ctx.on('session/event', (session, event) => {
                  if (String(session.id) !== childSid) return
                  if (isPendingQuestionCall(event)) {
                    finish({
                      status: 'awaiting_principal_in_advisor_session',
                      to,
                      dispatchId,
                      title: taskTitle,
                      sessionId: childSid,
                      reason: 'ask_user_question',
                      guidance: `Advisor "${targetSeat.displayName}" asked the principal a question. ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
                    })
                  }
                })
                void activation.result.then(
                  (subRes) => {
                    if (this.disposed) return
                    const errReason = subRes.stopReason !== 'completed' ? subRes.stopReason : undefined
                    const rawText = extractAssistantText(subRes.output) || subRes.diagnostic || ''
                    const rawReply = rawText !== ''
                      ? rawText
                      : (errReason !== undefined ? `(执行未完成：${errReason})` : '(completed with no text output)')
                    if (unwoundToAsync) {
                      this.settleAsyncDispatch(dispatchId, childSid, rawReply, errReason)
                      return
                    }
                    if (errReason !== undefined) {
                      finish({
                        status: 'error',
                        to,
                        dispatchId,
                        title: taskTitle,
                        sessionId: childSid,
                        reason: errReason,
                      })
                      return
                    }
                    const liveHost = this.ctx.get('cabinetHost')
                    if (liveHost === undefined) return
                    this.propagateDispatchResultTaint(sid, targetSeat, dispatchId, childSid)
                    this.cleanupDispatchTracking(dispatchId, childSid)
                    this.settleSyncDispatchRecord(record, rawReply, childSid)
                    const childUntrusted = targetSeat.preset === 'cabinet-external'
                    || liveHost.taint.effective(childSid).untrustedInput
                    const safeReply = childUntrusted
                      ? wrapUntrustedExternalContent(`${targetSeat.id}:${dispatchId}`, rawReply)
                      : rawReply
                    finish({
                      status: 'completed',
                      to,
                      dispatchId,
                      title: taskTitle,
                      sessionId: childSid,
                      reply: safeReply,
                    })
                  },
                  (err: unknown) => {
                    if (this.disposed) return
                    const msg = err instanceof Error ? err.message : String(err)
                    if (unwoundToAsync) {
                      this.settleAsyncDispatch(dispatchId, childSid, `Subagent execution failed: ${msg}`, 'error')
                      return
                    }
                    finish({
                      status: 'error',
                      to,
                      dispatchId,
                      title: taskTitle,
                      sessionId: childSid,
                      reason: msg,
                    })
                  },
                )
                if (this.disposed) cleanupWait()
              })
            } catch (err) {
              exec.signal.removeEventListener('abort', onExecAbortForStart)
              this.cleanupDispatchTracking(dispatchId, childSid)
              this.removeDispatch(dispatchId)
              this.persistDispatches()
              if (!activationStarted) host.taint.clear(childSid)
              host.unbindSubagentSeat(childSid)
              if (matter !== undefined) {
                this.rollbackMatterSpecialistChild(matter.matterId, to, childSid, prevBoundChild, dispatchId)
              }
              return {
                status: 'error',
                to,
                dispatchId,
                title: taskTitle,
                reason: `Failed to spawn isolated specialist "${to}": ${err instanceof Error ? err.message : String(err)}`,
              }
            }
          }

          // Legacy root-session fallback when `ctx.subagents` is not composed
          let targetSid = targetSeat.currentSessionId
          if (targetSid === undefined) {
            try {
              targetSid = await this.ensureSeatSession(to)
            } catch (err) {
              return {
                status: 'error',
                to,
                dispatchId,
                title: taskTitle,
                reason: `Failed to initialize target seat "${to}": ${err instanceof Error ? err.message : String(err)}`,
              }
            }
          }

          if (this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(targetSid))) {
            return { status: 'error', to, dispatchId, title: taskTitle, sessionId: targetSid, reason: `Target seat session "${targetSid}" is archived; rotate or unarchive it first.` }
          }

          const busyState = this.isSeatBusyWithUser(targetSid)
          if (busyState.busy) {
            recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
              phase: 'busy',
              dispatchId,
              fromSeatId: seat.id,
              toSeatId: to,
              toSessionId: targetSid,
              mode: shouldWait ? 'sync' : 'async',
              reason: busyState.reason ?? 'active',
            }, { logger: this.dispatchLog })
            this.dispatchLog.warn(`cabinet_ask busy_with_user ${seat.id}->${to} (${busyState.reason ?? 'active'})`)
            return {
              status: 'busy_with_user',
              to,
              dispatchId,
              title: taskTitle,
              sessionId: targetSid,
              reason: `Target advisor "${targetSeat.displayName}" is currently busy (${busyState.reason ?? 'active'}). Do not interrupt.`,
            }
          }

          const resolved = await this.ctx.sessionController.resolveAgent(SessionId(targetSid))
          if ('error' in resolved) {
            return {
              status: 'error',
              to,
              dispatchId,
              title: taskTitle,
              sessionId: targetSid,
              reason: `Could not wake target advisor session: ${resolved.error.message}`,
            }
          }
          const targetAgent = resolved.agent
          const msg = createUserMessage({
            content: [{ type: 'text', text: envelope }],
            source: {
              kind: 'cabinet-consult',
              form: 'relay',
              summary: `委派 ${targetSeat.displayName}: ${taskTitle}`.slice(0, 120),
              dispatchId,
              fromSeatId: seat.id,
            },
          })
          this.propagateForwardDispatchTaint(sid, seat, targetSeat, dispatchId, targetSid, contextFiles)

          if (!shouldWait) {
            const isFifoQueued = this.kernel.activeDispatchBySession.has(targetSid) || targetAgent.status === 'running'
            const record = createRootSessionDispatchRecord({
              dispatchId,
              fromSeatId: seat.id,
              fromSessionId: sid,
              toSeat: targetSeat,
              toSessionId: targetSid,
              matter,
              title: taskTitle,
              queued: isFifoQueued,
              sync: false,
              now: nowIso(),
            })
            this.putDispatch(record)
            this.setAsyncDispatch(dispatchId, true)
            this.persistDispatches()
            this.syncMatterFromDispatch(record)
            recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
              phase: isFifoQueued ? 'fifo' : 'enqueue',
              dispatchId,
              fromSeatId: seat.id,
              toSeatId: to,
              toSessionId: targetSid,
              mode: 'async',
            }, { logger: this.dispatchLog })
            if (!isFifoQueued) this.setActiveTurnSource(targetSid, 'cabinet-consult')
            try {
              targetAgent.followup(msg)
            } catch (err) {
            // BUG-911: roll back legacy root-session async dispatch on synchronous followup failure so
            // neither `dispatches.json` nor the parent matter gets stuck in `queued`/`running`/`active`.
              this.setAsyncDispatch(dispatchId, false)
              const failedRec: DispatchRecord = {
                ...record,
                status: 'error',
                reason: err instanceof Error ? err.message : String(err),
                finishedAt: nowIso(),
                steps: appendDispatchStep(record, '派单投递失败', 'warn', nowIso()),
              }
              this.putDispatch(failedRec)
              this.persistDispatches()
              this.syncMatterFromDispatch(failedRec)
              throw err
            }
            return {
              status: 'dispatched',
              to,
              dispatchId,
              title: taskTitle,
              sessionId: targetSid,
              reason: `Dispatched "${taskTitle}" to ${targetSeat.displayName} in background. Confirm receipt briefly to the user (never guess numbers or pre-calculate on behalf of a specialist); results will arrive automatically.`,
            }
          }

          const syncFifoQueued = this.kernel.activeDispatchBySession.has(targetSid) || targetAgent.status === 'running'
          const rootRecord = createRootSessionDispatchRecord({
            dispatchId,
            fromSeatId: seat.id,
            fromSessionId: sid,
            toSeat: targetSeat,
            toSessionId: targetSid,
            matter,
            title: taskTitle,
            queued: syncFifoQueued,
            sync: true,
            now: nowIso(),
          })
          this.putDispatch(rootRecord)
          if (!syncFifoQueued) {
            this.setActiveDispatchForSession(targetSid, dispatchId)
          }
          this.persistDispatches()
          this.syncMatterFromDispatch(rootRecord)

          const syncOutcome = await this.waitForSessionTurn(targetSid, dispatchId, targetSeat, taskTitle, sid, exec.signal, () => {
            if (!syncFifoQueued && !this.kernel.activeDispatchBySession.has(targetSid)) {
              this.setActiveDispatchForSession(targetSid, dispatchId)
            }
            if (!syncFifoQueued) this.setActiveTurnSource(targetSid, 'cabinet-consult')
            targetAgent.followup(msg)
          })
          if (syncOutcome.status === 'completed') {
            this.cleanupDispatchTracking(dispatchId, targetSid)
            this.settleSyncDispatchRecord(rootRecord, syncOutcome.reply ?? '', targetSid)
          } else if (syncOutcome.status === 'awaiting_principal_in_advisor_session') {
            const liveRec = this.kernel.dispatches.get(dispatchId)
            if (liveRec !== undefined && !TERMINAL_DISPATCH_STATUSES.has(liveRec.status)) {
              this.setAsyncDispatch(dispatchId, true)
              if (syncOutcome.reason?.startsWith('approval_asked:')) {
                this.handleAsyncWaitingApproval(targetSid, syncOutcome.reason)
              } else if (syncOutcome.reason === 'ask_user_question') {
                this.recordWaitingQuestionDispatch(dispatchId, rootRecord, syncOutcome.reason)
              }
            }
          // BUG-1040: on `wait_timeout_90s` / `caller_aborted` the advisor's turn is still
          // running. Do NOT write a terminal record or drop the active mapping here — align with
          // the subagent wait path: keep it running (asyncDispatchIds was added above) and let
          // the real turn/end settle it via `handleAsyncTurnEnd`.
          } else if (syncOutcome.status === 'error') {
            this.cleanupDispatchTracking(dispatchId, targetSid)
            this.recordErroredDispatch(dispatchId, rootRecord, syncOutcome.reason ?? 'error')
          }
          return syncOutcome
        })
      },
    }))
  }

  private recordWaitingQuestionDispatch(dispatchId: string, fallback: DispatchRecord, reason: string): void {
    const liveRec = this.kernel.dispatches.get(dispatchId) ?? fallback
    if (TERMINAL_DISPATCH_STATUSES.has(liveRec.status)) return
    const waitingRec: DispatchRecord = {
      ...liveRec,
      status: 'waiting_approval',
      reason,
      steps: appendDispatchStep(liveRec, '等待人工审批确认', 'warn', nowIso()),
    }
    this.putDispatch(waitingRec)
    this.persistDispatches()
    this.syncMatterFromDispatch(waitingRec)
  }

  private recordErroredDispatch(dispatchId: string, fallback: DispatchRecord, reason: string): void {
    const liveRec = this.kernel.dispatches.get(dispatchId) ?? fallback
    if (TERMINAL_DISPATCH_STATUSES.has(liveRec.status)) return
    const errRec: DispatchRecord = { ...liveRec, status: 'error', reason, finishedAt: nowIso() }
    this.putDispatch(errRec)
    this.persistDispatches()
    this.syncMatterFromDispatch(errRec)
  }

  private settleSyncDispatchRecord(record: DispatchRecord, rawReply: string, sessionId: string): void {
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return
    const current = this.kernel.dispatches.get(record.dispatchId) ?? record
    const targetSeat = host.getSeatById(current.toSeatId)
    const deliverableDir = this.observedDeliverableDirs(sessionId)[0]
      ?? this.observedDeliverableDirs(current.childSessionId)[0]
    const res = settleDispatchInKernel(this.kernel, {
      dispatchId: record.dispatchId,
      fallbackRecord: record,
      sessionId,
      rawReply,
      ...(targetSeat !== undefined ? { targetPreset: targetSeat.preset } : {}),
      untrustedSession: host.taint.effective(sessionId).untrustedInput,
      ...(deliverableDir !== undefined ? { deliverableDir } : {}),
      mode: 'sync',
      now: nowIso(),
    })
    if (!res.settled) return
    this.kernel = res.nextState
    this.applyOwnershipReleases(res.releaseWriteOwnershipSessionIds)
    this.persistDispatches()
    this.syncMatterFromDispatch(res.updated, rawReply)
  }

  private createDispatchWaitHandle(params: {
    readonly to: string
    readonly dispatchId: string
    readonly taskTitle: string
    readonly sessionId: string
    readonly signal: AbortSignal
    readonly timeoutGuidance: string
    readonly resolveOutcome: (outcome: DispatchToolOutcome) => void
    readonly onExtraCleanup: () => void
    readonly onBeforeResolve?: (outcome: DispatchToolOutcome) => void
  }): {
    readonly finish: (outcome: DispatchToolOutcome) => void
    readonly dispose: () => void
  } {
    let settled = false
    const onDisposeCleanup = (): void => {
      finish({
        status: 'error',
        to: params.to,
        dispatchId: params.dispatchId,
        title: params.taskTitle,
        sessionId: params.sessionId,
        reason: 'service_disposed',
      })
    }
    const onAbort = (): void => {
      finish({
        status: 'awaiting_principal_in_advisor_session',
        to: params.to,
        dispatchId: params.dispatchId,
        title: params.taskTitle,
        sessionId: params.sessionId,
        reason: 'caller_aborted',
        guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
      })
    }
    const timer = setTimeout(() => {
      finish({
        status: 'awaiting_principal_in_advisor_session',
        to: params.to,
        dispatchId: params.dispatchId,
        title: params.taskTitle,
        sessionId: params.sessionId,
        reason: 'wait_timeout_90s',
        guidance: params.timeoutGuidance,
      })
    }, DEFAULT_WAIT_TIMEOUT_MS)
    if (typeof timer.unref === 'function') timer.unref()
    const finish = (outcome: DispatchToolOutcome): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      params.onExtraCleanup()
      params.signal.removeEventListener('abort', onAbort)
      this.activeWaitCleanups.delete(onDisposeCleanup)
      params.onBeforeResolve?.(outcome)
      params.resolveOutcome(outcome)
    }
    this.activeWaitCleanups.add(onDisposeCleanup)
    if (params.signal.aborted) {
      finish({
        status: 'awaiting_principal_in_advisor_session',
        to: params.to,
        dispatchId: params.dispatchId,
        title: params.taskTitle,
        sessionId: params.sessionId,
        reason: 'caller_aborted',
        guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
      })
    } else {
      params.signal.addEventListener('abort', onAbort, { once: true })
    }
    return { finish, dispose: onDisposeCleanup }
  }

  private waitForSessionTurn(
    targetSid: string,
    dispatchId: string,
    targetSeat: SeatSpec,
    taskTitle: string,
    callerSid: string,
    signal: AbortSignal,
    trigger: () => void | Promise<void>,
    isSubagentChild = false,
  ): Promise<DispatchToolOutcome> {
    return new Promise((resolveOutcome) => {
      let latestReply = ''
      let sawTurnStart = false
      let offEvent = (): void => {}
      const { finish, dispose: cleanupWait } = this.createDispatchWaitHandle({
        to: targetSeat.id,
        dispatchId,
        taskTitle,
        sessionId: targetSid,
        signal,
        timeoutGuidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
        resolveOutcome,
        onExtraCleanup: () => { offEvent() },
        // BUG-748: propagate on every terminal outcome (error / timeout / abort), not only success.
        onBeforeResolve: () => { this.propagateDispatchResultTaint(callerSid, targetSeat, dispatchId, targetSid) },
      })

      if (signal.aborted || this.isDisposed()) {
        cleanupWait()
        return
      }

      // Only the dispatch that actually owns this session's execution slot may consume events.
      // A queued sibling (or its stale record) must never mask the running owner (B1-P0-1).
      // After a matter archive marks this dispatch `interrupted` the active map is cleared; the
      // interrupted owner may still consume its own late turn events while no one else owns the slot.
      const isOwnedByThisWait = (): boolean => {
        const active = this.kernel.activeDispatchBySession.get(targetSid)
        if (active === dispatchId) return true
        if (active !== undefined) return false
        return this.kernel.dispatches.get(dispatchId)?.status === 'interrupted'
      }

      offEvent = this.ctx.on('session/event', (session, event) => {
        if (String(session.id) !== targetSid) return
        if (event.type === 'turn/start') {
          if (isOwnedByThisWait()) sawTurnStart = true
          return
        }
        if (!isOwnedByThisWait()) return
        if (event.type === 'user/message') {
          // DSH appends `turn/start` BEFORE the claiming `user/message`; a queued dispatch only
          // becomes the active owner when its own consult message is delivered (P1-1). Treat that
          // claim as the real start of our turn so the later `turn/end` settles the waiter.
          const source = (event.data as { readonly source?: { readonly kind?: unknown; readonly dispatchId?: unknown } }).source
          if (source?.kind === 'cabinet-consult' && source.dispatchId === dispatchId) sawTurnStart = true
          return
        }
        if (event.type === 'approval/asked') {
          if (isSubagentChild) return
          finish({
            status: 'awaiting_principal_in_advisor_session',
            to: targetSeat.id,
            dispatchId,
            title: taskTitle,
            sessionId: targetSid,
            reason: `approval_asked:${event.data.toolName}`,
            guidance: `Advisor "${targetSeat.displayName}" requires principal approval in its sidebar session (orange dot). ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
          })
          return
        }
        if (isPendingQuestionCall(event)) {
          finish({
            status: 'awaiting_principal_in_advisor_session',
            to: targetSeat.id,
            dispatchId,
            title: taskTitle,
            sessionId: targetSid,
            reason: 'ask_user_question',
            guidance: `Advisor "${targetSeat.displayName}" asked the principal a direct question in its sidebar session. ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
          })
          return
        }
        if (event.type === 'assistant/message') {
          const text = extractAssistantText(event.data.message.content)
          if (text !== '') latestReply = text
          return
        }
        if (event.type === 'turn/end' && sawTurnStart) {
          const rawData: unknown = event.data
          const dataObj: object | null = typeof rawData === 'object' ? rawData : null
          const rawReason: unknown = dataObj !== null ? Reflect.get(dataObj, 'reason') : undefined
          const reasonObj: object | null = typeof rawReason === 'object' ? rawReason : null
          const endReason: unknown = reasonObj !== null ? Reflect.get(reasonObj, 'kind') : undefined
          if (typeof endReason === 'string' && endReason !== 'completed') {
            finish({
              status: 'error',
              to: targetSeat.id,
              dispatchId,
              title: taskTitle,
              sessionId: targetSid,
              reason: endReason,
            })
            return
          }
          const rawReply = latestReply || '(completed with no text output)'
          this.propagateDispatchResultTaint(callerSid, targetSeat, dispatchId, targetSid)
          const targetUntrusted = targetSeat.preset === 'cabinet-external'
            || this.ctx.cabinetHost.taint.effective(targetSid).untrustedInput
          const safeReply = targetUntrusted
            ? wrapUntrustedExternalContent(`${targetSeat.id}:${dispatchId}`, rawReply)
            : rawReply
          finish({
            status: 'completed',
            to: targetSeat.id,
            dispatchId,
            title: taskTitle,
            sessionId: targetSid,
            reply: safeReply,
          })
        }
      })

      if (this.disposed) cleanupWait()
      void Promise.resolve(trigger()).catch((err: unknown) => {
        finish({
          status: 'error',
          to: targetSeat.id,
          dispatchId,
          title: taskTitle,
          sessionId: targetSid,
          reason: err instanceof Error ? err.message : String(err),
        })
      })
    })
  }
}
