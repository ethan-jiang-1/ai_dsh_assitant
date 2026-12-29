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
import { describeFailure, readJsonArrayWithHash, writeJsonCas } from '../core/safety/index.ts'
import { CABINET_DISPATCHES_FILE, appendDispatchStep, DISPATCH_RESULT_SOURCE_KIND, markInterruptedDispatchesOnBoot, parseDispatchRecordsArray, effectiveCapabilityRotationSignature, resolveEffectiveCapabilities, trimDispatchRecords } from '../core/roster/index.ts'
import { EXTERNAL_SEND_UNKNOWN_GUIDANCE, wrapUntrustedExternalContent } from '../core/ifc/index.ts'
import type { CabinetPresetId, DispatchRecord, MatterRecord, MatterStatus, SeatSpec } from '../core/types.ts'
import { composeSettlementWakeupBatch, type PendingSettlement } from './dispatch-settlement.ts'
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
  readonly bindMatterSpecialistChild: (matterId: string, seatId: string, childSessionId: string) => void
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

  private readonly dispatches = new Map<string, DispatchRecord>()
  private readonly asyncDispatchIds = new Set<string>()
  private readonly specialistChildSignatures = new Map<string, string>()
  private readonly subagentActivationDispatchIds = new Set<string>()
  private readonly activeDispatchBySession = new Map<string, string>()
  private readonly latestReplyByDispatch = new Map<string, string>()
  private readonly pendingSettlements = new Map<string, PendingSettlement[]>()
  private readonly coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly consecutiveWakes = new Map<string, number>()
  private readonly waitingNoticeSent = new Set<string>()
  private readonly activeWaitCleanups = new Set<() => void>()
  private readonly activationAbortControllers = new Map<string, AbortController>()
  private lastDiskSha256: string | null = null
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
        if (parsedDispatches.value.length > 0) {
          const recovered = markInterruptedDispatchesOnBoot(parsedDispatches.value)
          for (const rec of recovered.records) {
            this.dispatches.set(rec.dispatchId, rec)
          }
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
    this.dispatches.clear()
    for (const rec of parsed.value) this.dispatches.set(rec.dispatchId, rec)
    this.lastDiskSha256 = raw.value.sha256
    this.lastLoadError = undefined
    this.lastPersistError = undefined
    return { ok: true, count: parsed.value.length }
  }

  /** Release ephemeral per-session tracking when an agent disposes (`BUG-889`). */
  onSessionDisposed(sessionId: string): void {
    this.specialistChildSignatures.delete(sessionId)
  }

  dispose(): void {
    this.disposed = true
    this.specialistChildSignatures.clear()
    for (const [dispatchId, record] of this.dispatches) {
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
    this.pendingSettlements.clear()
  }

  private interruptLiveDispatchChild(dispatchId: string, childSessionId?: string): void {
    const controller = this.activationAbortControllers.get(dispatchId)
    if (controller !== undefined) {
      this.activationAbortControllers.delete(dispatchId)
      controller.abort()
    }
    const targetChild = childSessionId ?? this.dispatches.get(dispatchId)?.childSessionId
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
    return [...this.dispatches.values()]
  }

  getActiveDispatches(): readonly DispatchRecord[] {
    return [...this.dispatches.values()].filter(
      d => d.status === 'queued' || d.status === 'running' || d.status === 'waiting_approval' || d.status === 'interrupted',
    )
  }

  computeMatterStatus(matterId: string, fallback: MatterStatus): MatterStatus {
    const linked = [...this.dispatches.values()].filter(d => d.matterId === matterId)
    if (linked.some(d => d.status === 'waiting_approval')) return 'waiting_approval'
    if (linked.some(d => d.status === 'queued' || d.status === 'running')) return 'active'
    return fallback
  }

  onHumanMessage(sessionId: string): void {
    this.consecutiveWakes.set(sessionId, 0)
    // BUG-906: flush any circuit-breaker-parked settlements as soon as the principal starts a new turn.
    void this.flushSettlements(sessionId).catch((err: unknown) => {
      this.dispatchLog.warn(`flushSettlements failed on human message for ${sessionId}: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  onConsultMessage(sessionId: string, dispatchId: string): void {
    // BUG-990: only transition queued dispatches to running; never resurrect terminal states
    // or clobber running / waiting_approval (startedAt / duplicate steps).
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined || existing.status !== 'queued') {
      return
    }
    this.activeDispatchBySession.set(sessionId, dispatchId)
    const now = nowIso()
    this.dispatches.set(dispatchId, {
      ...existing,
      status: 'running',
      startedAt: now,
      steps: appendDispatchStep(existing, `${existing.toDisplayName} 执行中`, 'running', now),
    })
    this.persistDispatches()
  }

  onAssistantMessage(sessionId: string, text: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId !== undefined) this.latestReplyByDispatch.set(dispatchId, text)
  }

  /**
   * BUG-428: the dispatch whose own session produced the tool event owns the stamp. A stale
   * `activeDispatchBySession` pointing at a sibling is ignored, and a directory already stamped
   * on another dispatch is never duplicated onto this one.
   */
  private resolveDispatchForSession(sessionId: string): DispatchRecord | undefined {
    const activeId = this.activeDispatchBySession.get(sessionId)
    const active = activeId !== undefined ? this.dispatches.get(activeId) : undefined
    if (active !== undefined && (active.toSessionId === sessionId || active.childSessionId === sessionId)) return active
    const direct = [...this.dispatches.values()].filter(r => r.toSessionId === sessionId || r.childSessionId === sessionId)
    return direct.filter(r => r.status !== 'done' && r.status !== 'error').at(-1) ?? direct.at(-1)
  }

  stampDeliverableDir(sessionId: string, dirs: readonly string[]): void {
    const existing = this.resolveDispatchForSession(sessionId)
    if (existing === undefined) return
    const taken = new Set(
      [...this.dispatches.values()].flatMap(record => (
        record.dispatchId !== existing.dispatchId && record.deliverableDir !== undefined ? [record.deliverableDir] : []
      )),
    )
    const first = dirs.find(dir => !taken.has(dir)) ?? dirs[0]
    if (first === undefined) return
    if (existing.deliverableDir !== undefined && (dirs.includes(existing.deliverableDir) || taken.has(existing.deliverableDir))) return
    if (existing.deliverableDir === first) return
    this.dispatches.set(existing.dispatchId, { ...existing, deliverableDir: first })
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
    const kept = trimDispatchRecords([...this.dispatches.values()])
    const written = writeJsonCas(host.dataDir, CABINET_DISPATCHES_FILE, kept, {
      expectedSha256: this.lastDiskSha256,
      label: CABINET_DISPATCHES_FILE,
    })
    if (written.kind === 'ok') {
      this.lastDiskSha256 = written.sha256
      this.lastPersistError = undefined
      if (kept.length !== this.dispatches.size) {
        this.dispatches.clear()
        for (const record of kept) this.dispatches.set(record.dispatchId, record)
      }
      return { ok: true }
    }
    const error = written.kind === 'conflict'
      ? `${CABINET_DISPATCHES_FILE} CAS conflict (expected=${this.lastDiskSha256 ?? 'absent'}, actual=${written.actualSha256 ?? 'absent'})`
      : `${CABINET_DISPATCHES_FILE} write refused (${written.kind}): ${describeFailure(written) ?? written.kind}`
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
    const settledRecord = this.dispatches.get(dispatchId)
    this.activationAbortControllers.delete(dispatchId)
    this.asyncDispatchIds.delete(dispatchId)
    this.subagentActivationDispatchIds.delete(dispatchId)
    this.latestReplyByDispatch.delete(dispatchId)
    this.waitingNoticeSent.delete(dispatchId)
    let clearedSid = sessionId
    if (sessionId !== undefined && this.activeDispatchBySession.get(sessionId) === dispatchId) {
      this.activeDispatchBySession.delete(sessionId)
    } else {
      for (const [sid, activeId] of this.activeDispatchBySession) {
        if (activeId === dispatchId) {
          this.activeDispatchBySession.delete(sid)
          clearedSid = sid
        }
      }
    }
    // BUG-1031: never pre-promote the next queued dispatch here. The DSH inbox may claim an
    // earlier human / routine message for the next turn, so the only legitimate queued → running
    // transition is the dispatch's own `cabinet-consult` user/message (`onConsultMessage`).
    // A dispatch that is really next stays `queued` until that claim arrives.
    // A dispatch-scoped write claim ends with the dispatch, not with the child session's later
    // disposal: a reusable specialist must not keep blocking other writers after it has settled.
    this.releaseDispatchWriteOwnership(sessionId)
    this.releaseDispatchWriteOwnership(clearedSid)
    this.releaseDispatchWriteOwnership(settledRecord?.childSessionId)
    this.releaseDispatchWriteOwnership(settledRecord?.toSessionId)
  }

  dismissDispatch(dispatchId: string): boolean {
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined) return false
    const prevDispatches = [...this.dispatches.entries()]
    const prevAsync = this.asyncDispatchIds.has(dispatchId)
    const prevSubagentAct = this.subagentActivationDispatchIds.has(dispatchId)
    const prevLatestReply = this.latestReplyByDispatch.get(dispatchId)
    const prevWaitingNotice = this.waitingNoticeSent.has(dispatchId)
    const prevAbort = this.activationAbortControllers.get(dispatchId)
    const prevActiveBySid = [...this.activeDispatchBySession.entries()].filter(([, id]) => id === dispatchId)
    const prevSettlements = new Map<string, PendingSettlement[]>()
    for (const [fromSid, queue] of this.pendingSettlements) {
      const filtered = queue.filter(e => e.record.dispatchId !== dispatchId)
      if (filtered.length !== queue.length) {
        prevSettlements.set(fromSid, queue)
        if (filtered.length === 0) this.pendingSettlements.delete(fromSid)
        else this.pendingSettlements.set(fromSid, filtered)
      }
    }

    this.dispatches.delete(dispatchId)
    this.activationAbortControllers.delete(dispatchId)
    this.asyncDispatchIds.delete(dispatchId)
    this.subagentActivationDispatchIds.delete(dispatchId)
    this.latestReplyByDispatch.delete(dispatchId)
    this.waitingNoticeSent.delete(dispatchId)
    for (const [sid] of prevActiveBySid) this.activeDispatchBySession.delete(sid)

    const saved = this.persistDispatches()
    if (!saved.ok) {
      this.dispatches.clear()
      for (const [k, v] of prevDispatches) this.dispatches.set(k, v)
      if (prevAsync) this.asyncDispatchIds.add(dispatchId)
      if (prevSubagentAct) this.subagentActivationDispatchIds.add(dispatchId)
      if (prevLatestReply !== undefined) this.latestReplyByDispatch.set(dispatchId, prevLatestReply)
      if (prevWaitingNotice) this.waitingNoticeSent.add(dispatchId)
      if (prevAbort !== undefined) this.activationAbortControllers.set(dispatchId, prevAbort)
      for (const [sid, id] of prevActiveBySid) this.activeDispatchBySession.set(sid, id)
      for (const [fromSid, queue] of prevSettlements) this.pendingSettlements.set(fromSid, queue)
      throw new CabinetDomainError('CONFLICT', 409, saved.error, 'dispatches_persist_failed')
    }
    this.releaseDispatchWriteOwnership(existing.childSessionId)
    this.releaseDispatchWriteOwnership(existing.toSessionId)
    for (const [sid] of prevActiveBySid) this.releaseDispatchWriteOwnership(sid)
    return true
  }

  noteDispatchMilestone(sessionId: string, toolName: string, touchedDeliverable: boolean): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const record = this.dispatches.get(dispatchId)
    if (record === undefined || record.status === 'done' || record.status === 'error') return
    const label = toolName === 'write' || toolName === 'edit'
      ? (touchedDeliverable ? '成文落盘中' : undefined)
      : DISPATCH_MILESTONE_LABELS[toolName]
    if (label === undefined) return
    const last = (record.steps ?? []).at(-1)
    if (last !== undefined && last.label === label && last.status === 'running') return
    this.dispatches.set(dispatchId, { ...record, steps: appendDispatchStep(record, label, 'running', nowIso()) })
    this.persistDispatches()
  }

  noteVerificationOutcome(event: VerificationOutcomeEvent): void {
    if (this.disposed || event.aborted === true) return
    const dispatchId = this.activeDispatchBySession.get(event.sessionId)
    if (dispatchId === undefined) return
    const record = this.dispatches.get(dispatchId)
    if (record === undefined || (record.status !== 'running' && record.status !== 'waiting_approval')) return
    let label = '交付核验通过'
    if (!event.ok) {
      label = '交付核验未通过'
    } else {
      const detail = [
        event.figuresCount > 0 ? `${String(event.figuresCount)} 项金额` : undefined,
        event.citationsCount > 0 ? `${String(event.citationsCount)} 处引用` : undefined,
      ].filter((part): part is string => part !== undefined).join(' · ')
      if (detail !== '') label = `交付核验通过（${detail}）`
    }
    const { verificationReceiptSha256: _prevReceiptSha, ...recordBase } = record
    const nextReceiptSha = event.ok ? event.receiptSha256 : undefined
    this.dispatches.set(dispatchId, {
      ...recordBase,
      ...(nextReceiptSha !== undefined ? { verificationReceiptSha256: nextReceiptSha } : {}),
      steps: appendDispatchStep(record, label, event.ok ? 'done' : 'warn', nowIso()),
    })
    this.persistDispatches()
  }

  private isNeverApprovalDispatch(record: DispatchRecord): boolean {
    return record.executionMode === 'subagent'
  }

  handleAsyncWaitingApproval(sessionId: string, reason: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const isTracked = this.asyncDispatchIds.has(dispatchId) || this.subagentActivationDispatchIds.has(dispatchId)
    if (!isTracked) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined || existing.status === 'waiting_approval') return
    if (this.isNeverApprovalDispatch(existing) && reason.startsWith('approval_asked:')) {
      recordCabinetTrace(this.liveSessionOf(sessionId), 'plugin:cabinet/dispatch', {
        phase: 'approval_auto_rejection_expected',
        dispatchId,
        fromSeatId: existing.fromSeatId,
        toSeatId: existing.toSeatId,
        toSessionId: sessionId,
        mode: 'async',
        reason,
      }, { defer: true, logger: this.dispatchLog })
      this.dispatchLog.info(
        `dispatch ${dispatchId} (${existing.toSeatId}) approval ask will auto-reject (subagent approvalPolicy=never): ${reason}`,
      )
      return
    }
    const updated: DispatchRecord = {
      ...existing,
      status: 'waiting_approval',
      reason,
      steps: appendDispatchStep(existing, '等待人工审批确认', 'warn', nowIso()),
    }
    this.dispatches.set(dispatchId, updated)
    this.persistDispatches()
    this.syncMatterFromDispatch(updated)
    recordCabinetTrace(this.liveSessionOf(sessionId), 'plugin:cabinet/dispatch', {
      phase: 'waiting_approval',
      dispatchId,
      fromSeatId: existing.fromSeatId,
      toSeatId: existing.toSeatId,
      toSessionId: sessionId,
      mode: 'async',
      reason,
    }, { defer: true, logger: this.dispatchLog })
    this.dispatchLog.warn(`dispatch ${dispatchId} (${existing.toSeatId}) waiting_approval: ${reason}`)
    if (!this.waitingNoticeSent.has(dispatchId)) {
      this.enqueueSettlement(updated, '', true)
    }
  }

  handleApprovalDecided(sessionId: string, outcome: 'approved' | 'rejected'): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined) return
    if (existing.status === 'waiting_approval') {
      this.maybeResumeRunningAfterInteraction(sessionId, outcome)
      return
    }
    if (outcome === 'rejected' && this.isNeverApprovalDispatch(existing)) {
      const last = existing.steps?.[existing.steps.length - 1]
      if (last?.label === NEVER_APPROVAL_REJECTED_STEP) return
      const updated: DispatchRecord = {
        ...existing,
        steps: appendDispatchStep(existing, NEVER_APPROVAL_REJECTED_STEP, 'warn', nowIso()),
      }
      this.dispatches.set(dispatchId, updated)
      this.persistDispatches()
      this.syncMatterFromDispatch(updated)
    }
  }

  maybeResumeRunningAfterInteraction(
    sessionId: string,
    resolution: 'approved' | 'rejected' | 'answered',
  ): void {
    if (this.getPendingInteractionsCount(sessionId) > 0) return
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined || existing.status !== 'waiting_approval') return
    const stepLabel = resolution === 'approved'
      ? '审批通过，继续执行'
      : resolution === 'rejected' ? APPROVAL_REJECTED_STEP : '问题已答复，继续执行'
    const { reason: _cleared, ...rest } = existing
    const resumed: DispatchRecord = {
      ...rest,
      status: 'running',
      steps: appendDispatchStep(existing, stepLabel, 'running', nowIso()),
    }
    this.dispatches.set(dispatchId, resumed)
    this.persistDispatches()
    this.syncMatterFromDispatch(resumed)
    // BUG-1045: this waiting_approval round has been answered. Clear the notice marker so a
    // later waiting_approval (after running again) wakes the caller once more. The early return
    // on `existing.status === 'waiting_approval'` still dedupes repeated asks in one round.
    this.waitingNoticeSent.delete(dispatchId)
    this.retargetQueuedSettlement(resumed, resolution === 'answered' ? 'answered' : resolution)
  }

  private retargetQueuedSettlement(record: DispatchRecord, decisionOutcome: 'approved' | 'rejected' | 'answered'): void {
    for (const [fromSid, queue] of this.pendingSettlements) {
      const idx = queue.findIndex(e => e.record.dispatchId === record.dispatchId)
      if (idx === -1) continue
      const entry = queue[idx]
      if (entry === undefined) continue
      this.pendingSettlements.set(fromSid, queue.map((e, i) => (
        i === idx
          ? { record, reply: entry.reply, ...(entry.preset !== undefined ? { preset: entry.preset } : {}), decisionOutcome }
          : e
      )))
      return
    }
  }

  private settleAsyncDispatch(dispatchId: string, sessionId: string, rawReply: string, errorReason?: string): void {
    if (this.disposed) return
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return
    const existing = this.dispatches.get(dispatchId)
    if (
      existing === undefined
      || existing.status === 'done'
      || existing.status === 'error'
      || existing.status === 'interrupted'
    ) {
      return
    }
    this.cleanupDispatchTracking(dispatchId, sessionId)

    const targetSeat = host.getSeatById(existing.toSeatId)
    const now = nowIso()
    const isErr = errorReason !== undefined
    const reply = rawReply.trim() || (isErr ? `(执行未完成：${errorReason})` : '(completed with no text output)')
    const deliverableDir = this.observedDeliverableDirs(existing.childSessionId)[0]
      ?? this.observedDeliverableDirs(existing.toSessionId)[0]
    const tainted = targetSeat?.preset === 'cabinet-external' || host.taint.effective(sessionId).untrustedInput
    const updated: DispatchRecord = {
      ...existing,
      status: isErr ? 'error' : 'done',
      finishedAt: now,
      replyPreview: reply.slice(0, 240),
      ...(isErr ? { reason: errorReason } : {}),
      ...(targetSeat !== undefined ? { toPreset: targetSeat.preset } : {}),
      taintProvenance: tainted ? 'web-tainted' : 'local-trusted',
      ...(deliverableDir !== undefined ? { deliverableDir } : {}),
      steps: appendDispatchStep(
        existing,
        isErr ? `执行中断（${errorReason}）` : (existing.matterId ? '复核完成并回流专事会话' : '复核完成并回流主对话'),
        isErr ? 'warn' : 'done',
        now,
      ),
    }
    this.dispatches.set(dispatchId, updated)
    this.persistDispatches()
    this.syncMatterFromDispatch(updated, isErr ? undefined : reply)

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

    this.propagateDispatchResultTaint(updated.fromSessionId, targetSeat, updated.dispatchId, sessionId)
    this.enqueueSettlement(updated, reply, false, targetSeat?.preset)
  }

  handleAsyncTurnEnd(sessionId: string, endReason?: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    if (this.subagentActivationDispatchIds.has(dispatchId)) return
    if (!this.asyncDispatchIds.has(dispatchId)) return
    this.activeDispatchBySession.delete(sessionId)
    const isErr = endReason !== undefined && endReason !== 'completed'
    const reply = this.latestReplyByDispatch.get(dispatchId) ?? (isErr ? `(执行未完成：${endReason})` : '(completed with no text output)')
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

  private enqueueSettlement(
    record: DispatchRecord,
    reply: string,
    immediate: boolean,
    preset?: CabinetPresetId,
  ): void {
    const fromSid = record.fromSessionId
    const queue = (this.pendingSettlements.get(fromSid) ?? []).filter(e => e.record.dispatchId !== record.dispatchId)
    queue.push({ record, reply, ...(preset !== undefined ? { preset } : {}) })
    this.pendingSettlements.set(fromSid, queue)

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
    const matterBefore = this.ctx.cabinetHost.getMatterBySessionId(fromSessionId)
    if (matterBefore?.status === 'archived' || this.isSessionArchived(fromSessionId)) {
      this.pendingSettlements.delete(fromSessionId)
      return
    }
    const rawQueue = this.pendingSettlements.get(fromSessionId)
    if (rawQueue === undefined || rawQueue.length === 0) return

    const batchIds = new Set(rawQueue.map(e => e.record.dispatchId))
    const activeBatch = rawQueue.filter((item) => {
      const live = this.dispatches.get(item.record.dispatchId)
      return (live?.status ?? item.record.status) !== 'interrupted'
    })
    if (activeBatch.length === 0) {
      const remaining = rawQueue.filter(e => !batchIds.has(e.record.dispatchId))
      if (remaining.length === 0) this.pendingSettlements.delete(fromSessionId)
      else this.pendingSettlements.set(fromSessionId, remaining)
      return
    }

    const wakes = this.consecutiveWakes.get(fromSessionId) ?? 0
    if (wakes >= this.maxConsecutiveWakes) {
      const ids = activeBatch.map(b => b.record.dispatchId).join(', ')
      this.dispatchLog.warn(
        `maxConsecutiveWakes (${this.maxConsecutiveWakes}) reached for ${fromSessionId}; suppressing auto-wakeup for ${ids}`,
      )
      const firstEntry = activeBatch[0]
      if (firstEntry === undefined) return
      const first = firstEntry.record
      recordCabinetTrace(this.liveSessionOf(fromSessionId), 'plugin:cabinet/dispatch', {
        phase: 'circuit_break',
        dispatchId: first.dispatchId,
        fromSeatId: first.fromSeatId,
        toSeatId: first.toSeatId,
        batchSize: activeBatch.length,
        reason: `maxConsecutiveWakes=${this.maxConsecutiveWakes}`,
      }, { logger: this.dispatchLog })
      // Keep the batch deferred rather than dropping it. onHumanMessage resets the wake
      // counter; the next human turn flushes these completed results with a visible receipt.
      this.pendingSettlements.set(fromSessionId, rawQueue)
      return
    }

    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(fromSessionId))
    if (this.isDisposed()) return
    const matterAfter = this.ctx.cabinetHost.getMatterBySessionId(fromSessionId)
    if (matterAfter?.status === 'archived' || this.isSessionArchived(fromSessionId)) {
      this.pendingSettlements.delete(fromSessionId)
      return
    }

    if ('error' in resolved) {
      const errCode = (resolved.error as { readonly code?: unknown }).code
      const errMessage = resolved.error.message
      const isPermanent = errCode === 'session/not-found'
        || (errCode === 'session/agent-busy' && errMessage.includes('owned by subagent routing'))
      if (isPermanent) {
        const latestQueue = this.pendingSettlements.get(fromSessionId) ?? []
        const remaining = latestQueue.filter(e => !batchIds.has(e.record.dispatchId))
        if (remaining.length === 0) this.pendingSettlements.delete(fromSessionId)
        else this.pendingSettlements.set(fromSessionId, remaining)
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

    const latestQueue = this.pendingSettlements.get(fromSessionId) ?? []
    const batch = latestQueue.filter(e => batchIds.has(e.record.dispatchId))
    const remaining = latestQueue.filter(e => !batchIds.has(e.record.dispatchId))

    const { deliveredBatch, sections, summary, envelope } = composeSettlementWakeupBatch({
      batch,
      liveRecordOf: (dispatchId, fallback) => this.dispatches.get(dispatchId) ?? fallback,
      deskDir: this.ctx.cabinetHost.deskDir,
      warn: (msg) => { this.dispatchLog.warn(msg) },
    })
    if (sections.length === 0) {
      if (remaining.length === 0) this.pendingSettlements.delete(fromSessionId)
      else this.pendingSettlements.set(fromSessionId, remaining)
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

    if (remaining.length === 0) this.pendingSettlements.delete(fromSessionId)
    else this.pendingSettlements.set(fromSessionId, remaining)
    // BUG-1049: `onHumanMessage` may reset the counter while `resolveAgent` was awaited. Advance
    // whatever value is current now instead of writing the stale pre-await reading + 1.
    const currentWakes = this.consecutiveWakes.get(fromSessionId) ?? 0
    this.consecutiveWakes.set(fromSessionId, currentWakes + 1)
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
    for (const { record } of deliveredBatch) {
      if ((this.dispatches.get(record.dispatchId) ?? record).status === 'waiting_approval') {
        this.waitingNoticeSent.add(record.dispatchId)
      }
    }
  }

  interruptOpenDispatchesForMatter(matterId: string): number {
    let interrupted = 0
    const interruptedIds = new Set<string>()
    for (const [dispatchId, record] of this.dispatches) {
      if (record.matterId !== matterId) continue
      if (record.status !== 'queued' && record.status !== 'running' && record.status !== 'waiting_approval') continue
      this.dispatches.set(dispatchId, { ...record, status: 'interrupted', finishedAt: nowIso() })
      this.interruptLiveDispatchChild(dispatchId, record.childSessionId)
      this.asyncDispatchIds.delete(dispatchId)
      this.subagentActivationDispatchIds.delete(dispatchId)
      this.latestReplyByDispatch.delete(dispatchId)
      this.waitingNoticeSent.delete(dispatchId)
      interruptedIds.add(dispatchId)
      interrupted += 1
    }
    if (interrupted > 0) {
      for (const [sid, activeId] of this.activeDispatchBySession) {
        if (interruptedIds.has(activeId)) this.activeDispatchBySession.delete(sid)
      }
      for (const [fromSid, queue] of this.pendingSettlements) {
        const remaining = queue.filter(entry => !interruptedIds.has(entry.record.dispatchId))
        if (remaining.length === 0) {
          this.pendingSettlements.delete(fromSid)
          const timer = this.coalesceTimers.get(fromSid)
          if (timer !== undefined) {
            clearTimeout(timer)
            this.coalesceTimers.delete(fromSid)
          }
        } else if (remaining.length !== queue.length) {
          this.pendingSettlements.set(fromSid, remaining)
        }
      }
      this.persistDispatches()
    }
    return interrupted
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

        const subagents = this.ctx.get('subagents')
        if (subagents !== undefined && typeof subagents.startActivation === 'function') {
          const existingChildId = matter?.specialistChildren?.[to]
          const existingChildAgent = existingChildId !== undefined
            ? this.ctx.agents.list().find(a => String(a.id) === existingChildId)
            : undefined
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
          // BUG-889 (RES-REM): only reuse a live specialist child when its spawned preset AND
          // full clearance/capability signature still match the live SeatSpec. Any downgrade,
          // capability revocation, or cold-restart signature absence forces a fresh child spawn.
          const existingChildLive = existingChildId !== undefined
            && existingChildAgent !== undefined
            && !this.activeDispatchBySession.has(existingChildId)
            && existingChildAgent.session.header.agentPreset === targetSeat.preset
            && this.specialistChildSignatures.get(existingChildId) === targetChildSig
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
                ...(matter !== undefined ? { matterId: matter.matterId } : {}),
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
              this.dispatches.set(dispatchId, record)
              this.activeDispatchBySession.set(existingChildId, dispatchId)
              if (!shouldWait) this.asyncDispatchIds.add(dispatchId)
              this.persistDispatches()

              if (!shouldWait) {
                try {
                  await subagents.sendMessage(agent, SessionId(existingChildId), [{ type: 'text', text: envelope }], { signal: exec.signal })
                } catch (sendErr) {
                  this.cleanupDispatchTracking(dispatchId, existingChildId)
                  this.dispatches.delete(dispatchId)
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
                this.asyncDispatchIds.add(dispatchId)
                if (syncOutcome.reason === 'ask_user_question') {
                  this.recordWaitingQuestionDispatch(dispatchId, record, syncOutcome.reason)
                }
              } else if (syncOutcome.status === 'error') {
                this.cleanupDispatchTracking(dispatchId, existingChildId)
                this.recordErroredDispatch(dispatchId, record, syncOutcome.reason ?? 'error')
              }
              return syncOutcome
            } catch (err) {
              this.interruptLiveDispatchChild(dispatchId, existingChildId)
              this.cleanupDispatchTracking(dispatchId, existingChildId)
              this.dispatches.delete(dispatchId)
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
          if (prevBoundChild !== undefined && prevBoundChild !== childSid) {
            this.specialistChildSignatures.delete(prevBoundChild)
          }
          this.specialistChildSignatures.set(childSid, targetChildSig)
          host.bindSubagentSeat(childSid, targetSeat.id, matter?.matterId)
          if (matter !== undefined) {
            this.bindMatterSpecialistChild(matter.matterId, to, childSid)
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
          this.dispatches.set(dispatchId, record)
          this.activeDispatchBySession.set(childSid, dispatchId)
          if (!shouldWait) this.subagentActivationDispatchIds.add(dispatchId)
          this.persistDispatches()

          const activationAbort = new AbortController()
          this.activationAbortControllers.set(dispatchId, activationAbort)
          const onExecAbortForStart = (): void => { activationAbort.abort() }
          if (shouldWait) {
            const isExecAborted = (): boolean => exec.signal.aborted
            if (isExecAborted()) activationAbort.abort()
            else exec.signal.addEventListener('abort', onExecAbortForStart, { once: true })
          }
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
                  if (outcome.status === 'awaiting_principal_in_advisor_session') {
                    unwoundToAsync = true
                    this.subagentActivationDispatchIds.add(dispatchId)
                    if (outcome.reason === 'ask_user_question') {
                      const cur = this.dispatches.get(dispatchId)
                      if (cur !== undefined && cur.status !== 'waiting_approval') {
                        const waitingRec: DispatchRecord = {
                          ...cur,
                          status: 'waiting_approval',
                          reason: outcome.reason,
                          steps: appendDispatchStep(cur, '等待人工审批确认', 'warn', nowIso()),
                        }
                        this.dispatches.set(dispatchId, waitingRec)
                        this.persistDispatches()
                        this.syncMatterFromDispatch(waitingRec)
                      }
                    }
                  } else if (outcome.status === 'error') {
                    this.cleanupDispatchTracking(dispatchId, childSid)
                    const cur = this.dispatches.get(dispatchId)
                    if (cur !== undefined && cur.status !== 'error' && cur.status !== 'done') {
                      const errRec: DispatchRecord = {
                        ...cur,
                        status: 'error',
                        reason: outcome.reason ?? 'error',
                        finishedAt: nowIso(),
                      }
                      this.dispatches.set(dispatchId, errRec)
                      this.persistDispatches()
                      this.syncMatterFromDispatch(errRec)
                    }
                  }
                },
              })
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
            this.specialistChildSignatures.delete(childSid)
            this.dispatches.delete(dispatchId)
            this.persistDispatches()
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

        if (!shouldWait) {
          const isFifoQueued = this.activeDispatchBySession.has(targetSid) || targetAgent.status === 'running'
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
          this.dispatches.set(dispatchId, record)
          this.asyncDispatchIds.add(dispatchId)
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
            this.asyncDispatchIds.delete(dispatchId)
            const failedRec: DispatchRecord = {
              ...record,
              status: 'error',
              reason: err instanceof Error ? err.message : String(err),
              finishedAt: nowIso(),
              steps: appendDispatchStep(record, '派单投递失败', 'warn', nowIso()),
            }
            this.dispatches.set(dispatchId, failedRec)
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

        const syncFifoQueued = this.activeDispatchBySession.has(targetSid) || targetAgent.status === 'running'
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
        this.dispatches.set(dispatchId, rootRecord)
        if (!syncFifoQueued) {
          this.activeDispatchBySession.set(targetSid, dispatchId)
        }
        this.persistDispatches()
        this.syncMatterFromDispatch(rootRecord)

        const syncOutcome = await this.waitForSessionTurn(targetSid, dispatchId, targetSeat, taskTitle, sid, exec.signal, () => {
          if (!syncFifoQueued && !this.activeDispatchBySession.has(targetSid)) {
            this.activeDispatchBySession.set(targetSid, dispatchId)
          }
          if (!syncFifoQueued) this.setActiveTurnSource(targetSid, 'cabinet-consult')
          targetAgent.followup(msg)
        })
        if (syncOutcome.status === 'completed') {
          this.cleanupDispatchTracking(dispatchId, targetSid)
          this.settleSyncDispatchRecord(rootRecord, syncOutcome.reply ?? '', targetSid)
        } else if (syncOutcome.status === 'awaiting_principal_in_advisor_session') {
          this.asyncDispatchIds.add(dispatchId)
          if (syncOutcome.reason?.startsWith('approval_asked:')) {
            this.handleAsyncWaitingApproval(targetSid, syncOutcome.reason)
          } else if (syncOutcome.reason === 'ask_user_question') {
            this.recordWaitingQuestionDispatch(dispatchId, rootRecord, syncOutcome.reason)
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
      },
    }))
  }

  private recordWaitingQuestionDispatch(dispatchId: string, fallback: DispatchRecord, reason: string): void {
    const liveRec = this.dispatches.get(dispatchId) ?? fallback
    const waitingRec: DispatchRecord = {
      ...liveRec,
      status: 'waiting_approval',
      reason,
      steps: appendDispatchStep(liveRec, '等待人工审批确认', 'warn', nowIso()),
    }
    this.dispatches.set(dispatchId, waitingRec)
    this.persistDispatches()
    this.syncMatterFromDispatch(waitingRec)
  }

  private recordErroredDispatch(dispatchId: string, fallback: DispatchRecord, reason: string): void {
    const liveRec = this.dispatches.get(dispatchId) ?? fallback
    const errRec: DispatchRecord = { ...liveRec, status: 'error', reason, finishedAt: nowIso() }
    this.dispatches.set(dispatchId, errRec)
    this.persistDispatches()
    this.syncMatterFromDispatch(errRec)
  }

  private settleSyncDispatchRecord(record: DispatchRecord, rawReply: string, sessionId: string): void {
    // BUG-992: mirror settleAsyncDispatch taintProvenance / toPreset projection monotonically,
    // and read the latest in-map record so mid-turn tool/verification milestones are preserved.
    const host = this.ctx.get('cabinetHost')
    if (host === undefined) return
    const current = this.dispatches.get(record.dispatchId) ?? record
    const targetSeat = host.getSeatById(current.toSeatId)
    const tainted = current.taintProvenance === 'web-tainted'
      || targetSeat?.preset === 'cabinet-external'
      || host.taint.effective(sessionId).untrustedInput
    const now = nowIso()
    const deliverableDir = this.observedDeliverableDirs(sessionId)[0]
      ?? this.observedDeliverableDirs(current.childSessionId)[0]
    const updated: DispatchRecord = {
      ...current,
      status: 'done',
      finishedAt: now,
      replyPreview: rawReply.slice(0, 240),
      ...(targetSeat !== undefined ? { toPreset: targetSeat.preset } : {}),
      taintProvenance: tainted ? 'web-tainted' : 'local-trusted',
      ...(deliverableDir !== undefined ? { deliverableDir } : {}),
      steps: appendDispatchStep(current, '复核完成', 'done', now),
    }
    this.dispatches.set(current.dispatchId, updated)
    if (this.activeDispatchBySession.get(sessionId) === current.dispatchId) {
      this.activeDispatchBySession.delete(sessionId)
    }
    this.waitingNoticeSent.delete(current.dispatchId)
    this.persistDispatches()
    this.syncMatterFromDispatch(updated, rawReply)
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
    params.signal.addEventListener('abort', onAbort, { once: true })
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

      const hasOtherOpenDispatch = (): boolean => {
        const active = this.activeDispatchBySession.get(targetSid)
        if (active !== undefined && active !== dispatchId) return true
        for (const rec of this.dispatches.values()) {
          if (
            rec.toSessionId === targetSid
            && rec.dispatchId !== dispatchId
            && (rec.status === 'queued' || rec.status === 'running' || rec.status === 'waiting_approval')
          ) {
            return true
          }
        }
        return false
      }

      offEvent = this.ctx.on('session/event', (session, event) => {
        if (String(session.id) !== targetSid) return
        if (event.type === 'turn/start') {
          if (!hasOtherOpenDispatch()) sawTurnStart = true
          return
        }
        if (hasOtherOpenDispatch()) return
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
