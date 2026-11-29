/**
 * Web-only Roster Bridge (`cabinet-roster` — disabled in Headless `dev-task` overlay):
 * - Declaratively binds 1 seat = 1 native DSH root session in `<deskDir>` (zero hardcoded seat names).
 * - V3 D2: pins ONLY the declarative `primary` seat by default; background specialists are
 *   lazy-created on first `cabinet_ask` or 1v1 direct (`ensureSeatSession`).
 * - V3 Async Dispatch Engine: `cabinet_ask` defaults to non-blocking `wait: false` (<50ms return),
 *   supports true cross-seat parallelism, native same-seat `followup()` FIFO queuing (only rejects
 *   `busy_with_user` when target is actively in a human 1v1 turn or awaiting approval), tracks
 *   `dispatchId` on `'session/event'`, propagates Lite-IFC taint (`sealed`→`confidentialRead`,
 *   `external`→`untrustedInput` + untrusted wrapper), coalesces near-simultaneous settlements
 *   (1.5s window), wakes primary safely via `resolveAgent` + `primaryAgent.followup()` (`form:'notice'`,
 *   NEVER `inject()`), enforces `maxConsecutiveWakes = 3` circuit breaker, and persists in-flight
 *   records to `<cabinetHome>/dispatches.json` (marking interrupted items on boot).
 * - Sets primary seat default `reasoningEffort: 'low'` via `agent/request` unless user explicitly
 *   selected an effort or the model is non-thinking (`off`).
 * - Provides 6-step idempotent session rotation & `deskDir` relocation backed by `cabinet-core`.
 *
 * @module dsh-smart-assistant/host/roster-bridge
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import { createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { ScheduleId, type ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-workspace'
import {
  EXTERNAL_SEND_UNKNOWN_GUIDANCE,
  RevisionConflictError,
  appendDispatchStep,
  ensureDeskBoundaryMarker,
  executeDeskRelocation,
  executeSeatRotation,
  findRoutineByQuery,
  loadDispatchRecords,
  loadRoutines,
  markInterruptedDispatchesOnBoot,
  resolvePrimarySeat,
  saveDispatchRecords,
  saveRoutines,
  toRoutineSchedulePayload,
  validateDeskDir,
  wrapUntrustedExternalContent,
  type CabinetPresetId,
  type DispatchRecord,
  type RoutineSpec,
  type ScheduleRecordInput,
  type SeatRotationOutcome,
  type SeatSpec,
} from 'cabinet-core'
import type { BrainHooksHandle } from './brain-hooks.ts'
import { DeskInboxWatcher, type InboxArrival } from './inbox-watcher.ts'
import { cabinetLogger, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import type { CabinetHostService } from './service.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    cabinetRoster: CabinetRosterService
  }
}

export interface CabinetRosterOptions {
  readonly coalesceWindowMs?: number
  readonly maxConsecutiveWakes?: number
  readonly inboxDebounceMs?: number
}

interface PendingSettlement {
  readonly record: DispatchRecord
  readonly reply: string
  readonly preset?: CabinetPresetId
}

const DEFAULT_WAIT_TIMEOUT_MS = 90_000
const RELOCATE_CONSOLIDATE_TIMEOUT_MS = 8_000
const DEFAULT_COALESCE_WINDOW_MS = 1_500
const DEFAULT_MAX_CONSECUTIVE_WAKES = 3
const TURN_INITIATING_SOURCES = new Set(['user', 'cabinet-consult', 'cabinet-dispatch-result', 'schedule'])

function nowIso(): string {
  return new Date().toISOString()
}

function isPendingQuestionCall(event: { readonly type: string; readonly data?: unknown }): boolean {
  if (event.type !== 'tool/call') return false
  const data = event.data as { name?: unknown } | undefined
  return data?.name === 'ask_user_question' || data?.name === 'ask_user'
}

function extractAssistantText(blocks: readonly { readonly type: string; readonly text?: string }[]): string {
  return blocks
    .map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
    .join('\n')
    .trim()
}

export class CabinetRosterService extends Service {
  static inject = ['cabinetHost', 'sessionController', 'workspaceRegistry', 'schedule', 'agents', 'tools']

  private readonly pendingInteractions = new Map<string, Set<string>>()
  private readonly activeTurnSource = new Map<string, string>()
  private readonly dispatchDisposers = new Map<string, () => void>()
  private readonly effortDisposers = new Map<string, () => void>()
  private readonly rotatingSeats = new Set<string>()
  private readonly ensuringSeats = new Map<string, Promise<string>>()
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly inboxWatcher: DeskInboxWatcher
  private readonly coalesceWindowMs: number
  private readonly maxConsecutiveWakes: number
  private readonly log: SubsystemLogger
  private readonly dispatchLog: SubsystemLogger
  private readonly inboxLog: SubsystemLogger
  private readonly effortTraceKey = new Map<string, string>()

  // V3 Async Dispatch Coordinator state
  private readonly dispatches = new Map<string, DispatchRecord>()
  private readonly asyncDispatchIds = new Set<string>()
  private readonly activeDispatchBySession = new Map<string, string>()
  private readonly latestReplyByDispatch = new Map<string, string>()
  private readonly pendingSettlements = new Map<string, PendingSettlement[]>()
  private readonly coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly consecutiveWakes = new Map<string, number>()

  private reconcileInFlight: Promise<void> | undefined
  private relocateInFlight: Promise<readonly SeatRotationOutcome[]> | undefined
  private lastReconcileError: string | undefined

  constructor(ctx: Context, brainHooks?: BrainHooksHandle, options: CabinetRosterOptions = {}) {
    super(ctx, 'cabinetRoster')
    this.brainHooks = brainHooks
    this.coalesceWindowMs = options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS
    this.maxConsecutiveWakes = options.maxConsecutiveWakes ?? DEFAULT_MAX_CONSECUTIVE_WAKES
    this.log = cabinetLogger(ctx, 'roster')
    this.dispatchLog = cabinetLogger(ctx, 'dispatch')
    this.inboxLog = cabinetLogger(ctx, 'inbox')
    this.inboxWatcher = new DeskInboxWatcher(ctx.cabinetHost.deskDir, {
      ...(options.inboxDebounceMs !== undefined ? { debounceMs: options.inboxDebounceMs } : {}),
      onWarn: msg => this.inboxLog.warn(msg),
    })

    // Boot recovery for persisted `dispatches.json` (marks stale queued/running items as `interrupted`)
    const loadedDispatches = loadDispatchRecords(ctx.cabinetHost.dataDir)
    if (loadedDispatches.kind === 'ok' && loadedDispatches.value.length > 0) {
      const recovered = markInterruptedDispatchesOnBoot(loadedDispatches.value)
      for (const rec of recovered.records) {
        this.dispatches.set(rec.dispatchId, rec)
      }
      if (recovered.interruptedCount > 0) {
        this.dispatchLog.warn(`recovered ${recovered.interruptedCount} interrupted dispatch(es) on boot`)
        this.persistDispatches()
      }
    }

    // Track pending approval / ask_user_question, async dispatch lifecycle, and seat preset drift
    ctx.on('session/event', (session, event) => {
      const sid = String(session.id)
      if (event.type === 'user/message') {
        const sourceKind = event.data.source.kind
        // Only track turn-initiating message sources; ignore injected context snapshots
        // (`runtime-context`, `skill-catalog`, `time-context`, `agent-instructions`, `cabinet-memory-notice`).
        if (TURN_INITIATING_SOURCES.has(sourceKind)) {
          this.activeTurnSource.set(sid, sourceKind)
        }
        if (sourceKind === 'user') {
          // Human spoke directly -> reset auto-wake circuit breaker for this session
          this.consecutiveWakes.set(sid, 0)
        } else if (sourceKind === 'cabinet-consult') {
          const dispatchId = (event.data.source as { readonly dispatchId?: unknown }).dispatchId
          if (typeof dispatchId === 'string') {
            this.activeDispatchBySession.set(sid, dispatchId)
            const existing = this.dispatches.get(dispatchId)
            if (existing !== undefined) {
              const now = nowIso()
              this.dispatches.set(dispatchId, {
                ...existing,
                status: 'running',
                startedAt: now,
                steps: appendDispatchStep(existing, `${existing.toDisplayName} 执行中`, 'running', now),
              })
              this.persistDispatches()
            }
          }
        }
        return
      }

      if (event.type === 'assistant/message') {
        const dispatchId = this.activeDispatchBySession.get(sid)
        if (dispatchId !== undefined) {
          const text = extractAssistantText(event.data.message.content as never)
          if (text !== '') this.latestReplyByDispatch.set(dispatchId, text)
        }
        return
      }

      if (event.type === 'approval/asked') {
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`approval:${String(event.data.id)}`)
        this.pendingInteractions.set(sid, set)
        this.handleAsyncWaitingApproval(sid, `approval_asked:${String(event.data.toolName)}`)
        return
      }

      if (event.type === 'approval/decided') {
        this.pendingInteractions.get(sid)?.delete(`approval:${String(event.data.id)}`)
        this.maybeResumeRunningAfterInteraction(sid)
        return
      }

      if (isPendingQuestionCall(event)) {
        const callId = String((event.data as { callId?: unknown; id?: unknown }).callId ?? (event.data as { id?: unknown }).id ?? 'q')
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`question:${callId}`)
        this.pendingInteractions.set(sid, set)
        this.handleAsyncWaitingApproval(sid, 'ask_user_question')
        return
      }

      if (event.type === 'tool/result') {
        const callId = String(event.data.message.toolCallId)
        this.pendingInteractions.get(sid)?.delete(`question:${callId}`)
        this.maybeResumeRunningAfterInteraction(sid)
        return
      }

      if (event.type === 'turn/end') {
        this.activeTurnSource.delete(sid)
        this.handleAsyncTurnEnd(sid)
        return
      }

      if ((event as { type: string }).type === 'agent-preset/selected') {
        const selected = (event as { data?: { agentPreset?: unknown } }).data?.agentPreset
        const live = ctx.agents.list().find(a => String(a.id) === sid)
        if (live !== undefined && typeof selected === 'string') this.enforceSeatPreset(live, selected)
      }
    })

    // Dynamically register `cabinet_ask` ONLY on seats declaring `canDispatch: true` (strict hop = 1)
    // and bind default `reasoningEffort: 'low'` on the declarative primary seat.
    this.syncDispatchTools()
    ctx.on('agent/created', ({ agent }) => {
      this.bindDispatchTool(agent)
      this.bindPrimaryEffort(agent)
      queueMicrotask(() => { this.enforceSeatPreset(agent) })
    })
    ctx.on('agent/disposed', ({ agent }) => {
      const sid = String(agent.id)
      this.dispatchDisposers.delete(sid)
      this.effortDisposers.delete(sid)
      this.effortTraceKey.delete(sid)
      this.pendingInteractions.delete(sid)
      this.activeTurnSource.delete(sid)
    })
    ctx.effect(() => () => {
      this.inboxWatcher.dispose()
      for (const dispose of this.dispatchDisposers.values()) dispose()
      this.dispatchDisposers.clear()
      for (const dispose of this.effortDisposers.values()) dispose()
      this.effortDisposers.clear()
      for (const timer of this.coalesceTimers.values()) clearTimeout(timer)
      this.coalesceTimers.clear()
    }, 'cabinet-roster.dispatchTools')

    // Ensure declarative primary seat has a pinned root session in `<deskDir>` asynchronously on init
    ctx.effect(() => {
      void this.reconcileSeats().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err)
        this.lastReconcileError = message
        this.log.warn(`initial seat reconciliation failed: ${message}`)
      })
      return () => {}
    }, 'cabinet-roster.reconcile')
  }

  /** Last initial or manual seat reconciliation error, if any. */
  getReconcileError(): string | undefined {
    return this.lastReconcileError
  }

  /** Return persisted + live dispatch records (recent 50). */
  getDispatches(): readonly DispatchRecord[] {
    return [...this.dispatches.values()]
  }

  /** Return currently active or interrupted dispatches for ambient UI / API snapshots. */
  getActiveDispatches(): readonly DispatchRecord[] {
    return [...this.dispatches.values()].filter(
      d => d.status === 'queued' || d.status === 'running' || d.status === 'waiting_approval' || d.status === 'interrupted',
    )
  }

  /** Dismiss a settled or interrupted dispatch record from active display. */
  dismissDispatch(dispatchId: string): boolean {
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined) return false
    this.dispatches.delete(dispatchId)
    this.asyncDispatchIds.delete(dispatchId)
    this.latestReplyByDispatch.delete(dispatchId)
    this.persistDispatches()
    return true
  }

  /** Return live newly arrived files detected in `<deskDir>/inbox/`. */
  getInboxArrivals(): readonly InboxArrival[] {
    return this.inboxWatcher.getNewArrivals()
  }

  /** Trigger a synchronous scan of `<deskDir>/inbox/` (useful before serving state or in tests). */
  scanInboxNow(): void {
    this.inboxWatcher.scanNow(false)
  }

  findInboxArrival(idOrPath: string): InboxArrival | undefined {
    return this.inboxWatcher.findArrival(idOrPath)
  }

  dismissInboxArrival(idOrPath: string): boolean {
    return this.inboxWatcher.dismiss(idOrPath)
  }

  markInboxArrivalDispatched(idOrPath: string): boolean {
    return this.inboxWatcher.markDispatched(idOrPath)
  }

  isInboxWatching(): boolean {
    return this.inboxWatcher.isWatching
  }

  private persistDispatches(): void {
    try {
      saveDispatchRecords(this.ctx.cabinetHost.dataDir, [...this.dispatches.values()])
    } catch (err) {
      this.dispatchLog.warn(`failed to persist dispatches.json: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private liveSessionOf(sessionId: string): unknown {
    return this.ctx.agents.list().find(a => String(a.id) === sessionId)?.session
  }

  private handleAsyncWaitingApproval(sessionId: string, reason: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined || !this.asyncDispatchIds.has(dispatchId)) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined || existing.status === 'waiting_approval') return
    const updated: DispatchRecord = {
      ...existing,
      status: 'waiting_approval',
      reason,
      steps: appendDispatchStep(existing, '等待人工审批确认', 'warn', nowIso()),
    }
    this.dispatches.set(dispatchId, updated)
    this.persistDispatches()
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
    // Notify primary immediately (bypass coalesce delay) so user sees the pending specialist approval right away
    this.enqueueSettlement(updated, '', true)
  }

  private maybeResumeRunningAfterInteraction(sessionId: string): void {
    const remaining = this.pendingInteractions.get(sessionId)
    if (remaining !== undefined && remaining.size > 0) return
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const existing = this.dispatches.get(dispatchId)
    if (existing !== undefined && existing.status === 'waiting_approval') {
      const { reason: _cleared, ...rest } = existing
      this.dispatches.set(dispatchId, {
        ...rest,
        status: 'running',
        steps: appendDispatchStep(existing, '审批通过，继续执行', 'running', nowIso()),
      })
      this.persistDispatches()
    }
  }

  private handleAsyncTurnEnd(sessionId: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    this.activeDispatchBySession.delete(sessionId)
    if (!this.asyncDispatchIds.has(dispatchId)) return
    this.asyncDispatchIds.delete(dispatchId)

    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined) return
    const reply = this.latestReplyByDispatch.get(dispatchId) ?? '(completed with no text output)'
    this.latestReplyByDispatch.delete(dispatchId)

    const targetSeat = this.ctx.cabinetHost.getSeatById(existing.toSeatId)
    const now = nowIso()
    const dlvMatch = /(deliverables\/[a-zA-Z0-9._-]+)/u.exec(reply)
    const tainted = targetSeat?.preset === 'cabinet-external' || this.ctx.cabinetHost.taint.effective(sessionId).untrustedInput
    const updated: DispatchRecord = {
      ...existing,
      status: 'done',
      finishedAt: now,
      replyPreview: reply.slice(0, 240),
      ...(targetSeat !== undefined ? { toPreset: targetSeat.preset } : {}),
      taintProvenance: tainted ? 'web-tainted' : 'local-trusted',
      ...(dlvMatch?.[1] ? { deliverableDir: dlvMatch[1] } : {}),
      steps: appendDispatchStep(existing, '复核完成并回流主对话', 'done', now),
    }
    this.dispatches.set(dispatchId, updated)
    this.persistDispatches()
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

    // Propagate Lite-IFC taint onto caller session BEFORE notifying primary!
    this.propagateDispatchResultTaint(updated.fromSessionId, targetSeat, updated.dispatchId)
    this.enqueueSettlement(updated, reply, false, targetSeat?.preset)
  }

  private propagateDispatchResultTaint(
    callerSessionId: string,
    targetSeat: SeatSpec | undefined,
    dispatchId: string,
  ): void {
    if (targetSeat === undefined) return
    if (targetSeat.preset === 'cabinet-sealed') {
      this.ctx.cabinetHost.taint.markConfidential(callerSessionId, `dispatch:${targetSeat.id}:${dispatchId}`)
    } else if (targetSeat.preset === 'cabinet-external') {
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
    const queue = this.pendingSettlements.get(fromSid) ?? []
    queue.push({ record, reply, ...(preset !== undefined ? { preset } : {}) })
    this.pendingSettlements.set(fromSid, queue)

    if (immediate || this.coalesceWindowMs <= 0) {
      const prev = this.coalesceTimers.get(fromSid)
      if (prev !== undefined) {
        clearTimeout(prev)
        this.coalesceTimers.delete(fromSid)
      }
      queueMicrotask(() => { void this.flushSettlements(fromSid) })
      return
    }

    if (!this.coalesceTimers.has(fromSid)) {
      const timer = setTimeout(() => {
        this.coalesceTimers.delete(fromSid)
        void this.flushSettlements(fromSid)
      }, this.coalesceWindowMs)
      if (typeof timer.unref === 'function') timer.unref()
      this.coalesceTimers.set(fromSid, timer)
    }
  }

  private async flushSettlements(fromSessionId: string): Promise<void> {
    const queue = this.pendingSettlements.get(fromSessionId)
    if (queue === undefined || queue.length === 0) return
    const batch = queue.splice(0, queue.length)

    const wakes = this.consecutiveWakes.get(fromSessionId) ?? 0
    if (wakes >= this.maxConsecutiveWakes) {
      const ids = batch.map(b => b.record.dispatchId).join(', ')
      this.dispatchLog.warn(
        `maxConsecutiveWakes (${this.maxConsecutiveWakes}) reached for ${fromSessionId}; suppressing auto-wakeup for ${ids}`,
      )
      const first = batch[0]!.record
      recordCabinetTrace(this.liveSessionOf(fromSessionId), 'plugin:cabinet/dispatch', {
        phase: 'circuit_break',
        dispatchId: first.dispatchId,
        fromSeatId: first.fromSeatId,
        toSeatId: first.toSeatId,
        batchSize: batch.length,
        reason: `maxConsecutiveWakes=${this.maxConsecutiveWakes}`,
      }, { logger: this.dispatchLog })
      return
    }
    this.consecutiveWakes.set(fromSessionId, wakes + 1)

    // Safe cold wake via sessionController.resolveAgent (B1/B2 — NEVER ctx.agents.resume())
    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(fromSessionId))
    if ('error' in resolved) {
      this.dispatchLog.warn(
        `could not wake caller session ${fromSessionId} for dispatch callback: ${resolved.error.message}`,
      )
      return
    }

    const sections = batch.map(({ record, reply, preset }) => {
      if (record.status === 'waiting_approval') {
        return `[${record.dispatchId}] ${record.toDisplayName} 在处理「${record.title}」时暂停，正在等待主人审批/确认（${record.reason ?? 'approval'}）。请简短提醒主人前往「${record.toDisplayName}」会话（侧栏橙点或幕僚室）确认，切勿重新派单。`
      }
      const body = preset === 'cabinet-external'
        ? wrapUntrustedExternalContent(`${record.toSeatId}:${record.dispatchId}`, reply)
        : reply
      return `[${record.dispatchId}] ${record.toDisplayName}（${preset ?? 'specialist'}）已完成「${record.title}」:\n${body}`
    })

    const hasWaiting = batch.some(b => b.record.status === 'waiting_approval')
    const summaryTitles = batch.map(b => b.record.title).join(' / ')
    const summary = hasWaiting
      ? `后台幕僚需要主人确认: ${summaryTitles}`
      : `后台幕僚完成 ${batch.length} 项任务: ${summaryTitles}`

    const envelope = [
      '[CABINET_DISPATCH_RESULT]',
      sections.join('\n\n'),
      '[Instructions: Summarize the completed or pending specialist result(s) clearly and naturally in Chinese for the Principal. Do NOT call cabinet_ask again in response to this notice unless the Principal explicitly asks for another follow-up.]',
    ].join('\n\n')

    // Deliver strictly via primaryAgent.followup() (NEVER inject() — avoids driver retirement race)
    resolved.agent.followup(createUserMessage({
      content: [{ type: 'text', text: envelope }],
      source: {
        kind: 'cabinet-dispatch-result',
        form: 'notice',
        summary: summary.slice(0, 120),
        dispatchIds: batch.map(b => b.record.dispatchId),
      },
    }))
    const first = batch[0]!.record
    recordCabinetTrace(resolved.agent.session, 'plugin:cabinet/dispatch', {
      phase: 'wakeup',
      dispatchId: first.dispatchId,
      fromSeatId: first.fromSeatId,
      toSeatId: first.toSeatId,
      batchSize: batch.length,
      mode: 'async',
    }, { logger: this.dispatchLog })
  }

  private isPrimarySeatId(seatId: string): boolean {
    return resolvePrimarySeat(this.ctx.cabinetHost.getManifest())?.id === seatId
  }

  /**
   * V3 D2 Reconciliation (single-flight):
   * - Binds any already-persisted seat sessions (preserves V2 upgrades seamlessly);
   * - Creates and uniquely pins ONLY the declarative `primary` seat if it has no session yet;
   * - Leaves non-primary specialist seats lazy until first `cabinet_ask` or `ensureSeatSession()`.
   */
  async reconcileSeats(): Promise<void> {
    if (this.reconcileInFlight !== undefined) return this.reconcileInFlight
    const run = this.runReconcileSeats().finally(() => {
      if (this.reconcileInFlight === run) this.reconcileInFlight = undefined
    })
    this.reconcileInFlight = run
    return run
  }

  private async runReconcileSeats(): Promise<void> {
    this.lastReconcileError = undefined
    const host = this.ctx.cabinetHost
    let manifest = host.getManifest()
    if (manifest.seats.length === 0) return

    mkdirSync(host.deskDir, { recursive: true })
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '高管幕僚台')

    const primarySeat = resolvePrimarySeat(manifest)
    let changed = false
    const updatedSeats: SeatSpec[] = []

    for (const seat of manifest.seats) {
      if (seat.disabled === true) {
        updatedSeats.push(seat)
        continue
      }
      if (seat.currentSessionId !== undefined) {
        host.bindSeatSession(seat.id, seat.currentSessionId, host.deskDir)
        updatedSeats.push(seat)
        continue
      }
      // V3 D2: non-primary seats are lazy-created on demand (never materialize all 4 on Day-0!)
      if (primarySeat === undefined || seat.id !== primarySeat.id) {
        updatedSeats.push(seat)
        continue
      }
      // Never fabricate synthetic `assistant/message` events (Phase 0 Contract #2)!
      const created = await this.ctx.sessionController.create({
        workspaceId: ws.id,
        agentPreset: seat.preset,
      })
      await this.ctx.sessionController.rename({
        sessionId: created.sessionId,
        title: seat.displayName,
      })
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
      const sid = String(created.sessionId)
      host.bindSeatSession(seat.id, sid, host.deskDir)
      updatedSeats.push({ ...seat, currentSessionId: sid })
      changed = true
    }

    if (changed) {
      manifest = host.commitManifest(
        { ...manifest, deskDir: host.deskDir, seats: updatedSeats },
        manifest.revision,
      )
    }
    await this.pruneStaleCabinetWorkspaces(String(ws.id))
    this.syncDispatchTools()
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  /** V4-S3: Return declarative Routines from `<cabinetHome>/shared/routines.json`. */
  getRoutines(): readonly RoutineSpec[] {
    const loaded = loadRoutines(this.ctx.cabinetHost.dataDir)
    return loaded.kind === 'ok' ? loaded.value : []
  }

  /** V4-S3: Return the first enabled `desk-inbox` routine, if any. */
  findEnabledInboxRoutine(): RoutineSpec | undefined {
    return this.getRoutines().find(r => r.enabled && r.trigger === 'desk-inbox')
  }

  /** V4-S3: Project enabled `schedule` routines onto native DSH `ctx.schedule` on the primary seat (idempotent). */
  async syncRoutineSchedules(): Promise<void> {
    const host = this.ctx.cabinetHost
    const primary = resolvePrimarySeat(host.getManifest())
    if (primary?.currentSessionId === undefined) return
    const schedSvc = this.ctx.get('schedule') as unknown as {
      list?: (req: { sessionId: ReturnType<typeof SessionId> }) => Promise<readonly { id: unknown; title?: string }[]>
      create?: (sid: ReturnType<typeof SessionId>, payload: ScheduleCreateRequest) => Promise<{ id: unknown }>
      delete?: (req: { sessionId: ReturnType<typeof SessionId>; id: ReturnType<typeof ScheduleId> }) => Promise<unknown>
    } | undefined
    if (typeof schedSvc?.list !== 'function' || typeof schedSvc?.create !== 'function') return

    const routines = this.getRoutines()
    if (routines.length === 0) return
    const primarySid = SessionId(primary.currentSessionId)
    const existingRows = await schedSvc.list({ sessionId: primarySid }).catch(() => [])
    let dirty = false
    const next: RoutineSpec[] = []

    for (const r of routines) {
      if (r.trigger !== 'schedule') {
        next.push(r)
        continue
      }
      const expectedTitle = `[Routine] ${r.title}`
      const matched = existingRows.find(row => (r.scheduleId && String(row.id) === r.scheduleId) || row.title === expectedTitle)
      if (r.enabled) {
        if (matched !== undefined) {
          const mid = String(matched.id)
          if (r.scheduleId !== mid) {
            next.push({ ...r, scheduleId: mid })
            dirty = true
          } else {
            next.push(r)
          }
        } else {
          const payload = toRoutineSchedulePayload(r)
          if (payload !== undefined) {
            try {
              const created = await schedSvc.create(primarySid, payload as unknown as ScheduleCreateRequest)
              next.push({ ...r, scheduleId: String(created.id) })
              dirty = true
            } catch (err) {
              this.log.warn(`routine schedule create failed id=${r.id}: ${err instanceof Error ? err.message : String(err)}`)
              next.push(r)
            }
          } else {
            next.push(r)
          }
        }
      } else {
        if (matched !== undefined && typeof schedSvc.delete === 'function') {
          await schedSvc.delete({ sessionId: primarySid, id: ScheduleId(String(matched.id)) }).catch(() => {})
        }
        if (r.scheduleId !== undefined) {
          const { scheduleId: _drop, ...rest } = r
          next.push(rest)
          dirty = true
        } else {
          next.push(r)
        }
      }
    }

    if (dirty) saveRoutines(host.dataDir, next)
  }

  /** V4-S3: Toggle a routine on/off and sync with native DSH `ctx.schedule`. */
  async toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec | undefined> {
    const host = this.ctx.cabinetHost
    const list = this.getRoutines()
    if (!list.some(r => r.id === id)) return undefined
    const updated = list.map(r => (r.id === id ? { ...r, enabled } : r))
    saveRoutines(host.dataDir, updated)
    await this.syncRoutineSchedules().catch(() => {})
    return this.getRoutines().find(r => r.id === id)
  }

  /** V4-S3: Immediately execute a routine (UI `▶ 立即试跑` or `/routine <id>`). */
  async runRoutineNow(queryOrId: string, triggerContext?: string): Promise<{ readonly routine: RoutineSpec; readonly sessionId: string; readonly seatId: string }> {
    const host = this.ctx.cabinetHost
    const list = this.getRoutines()
    const routine = findRoutineByQuery(list, queryOrId)
    if (routine === undefined) throw new Error(`Routine not found: ${queryOrId}`)

    const manifest = host.getManifest()
    const primary = resolvePrimarySeat(manifest)
    const explicitSeat = routine.seatId !== undefined ? manifest.seats.find(s => s.id === routine.seatId && s.disabled !== true) : undefined
    const targetSeat = explicitSeat ?? primary
    if (targetSeat === undefined) throw new Error('No enabled seat available to run routine.')

    const targetSid = await this.ensureSeatSession(targetSeat.id)
    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(targetSid))
    if ('error' in resolved) {
      throw new Error(`Could not resolve target seat session (${targetSeat.id}): ${String((resolved.error as { message?: string }).message ?? resolved.error)}`)
    }

    const promptLines = [
      `[Routine: ${routine.title}]`,
      routine.prompt,
      ...(triggerContext ? [`补充触发上下文：${triggerContext}`] : []),
    ]
    resolved.agent.followup(createUserMessage({
      content: [{ type: 'text', text: promptLines.join('\n') }],
      source: { kind: 'user' },
    }))

    const now = nowIso()
    const summary = `已派发至 ${targetSeat.displayName}`
    const updated = list.map(r => (r.id === routine.id ? { ...r, lastRunAt: now, lastStatus: 'ok' as const, lastSummary: summary } : r))
    saveRoutines(host.dataDir, updated)
    return {
      routine: updated.find(r => r.id === routine.id)!,
      sessionId: targetSid,
      seatId: targetSeat.id,
    }
  }

  /**
   * Lazy-create (or return existing unarchived) native root session for any enabled seat.
   * Only pins the declarative `primary` seat; background specialists stay unpinned in the workspace.
   * Safe under concurrent calls (single-flight per seatId + optimistic manifest retry).
   */
  async ensureSeatSession(seatId: string): Promise<string> {
    const existingFlight = this.ensuringSeats.get(seatId)
    if (existingFlight !== undefined) return existingFlight
    const run = this.runEnsureSeatSession(seatId).finally(() => {
      if (this.ensuringSeats.get(seatId) === run) this.ensuringSeats.delete(seatId)
    })
    this.ensuringSeats.set(seatId, run)
    return run
  }

  private async runEnsureSeatSession(seatId: string): Promise<string> {
    const host = this.ctx.cabinetHost
    const initial = host.getSeatById(seatId)
    if (initial === undefined || initial.disabled === true) {
      throw new Error(`Unknown or disabled seat "${seatId}".`)
    }
    if (
      initial.currentSessionId !== undefined
      && !this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(initial.currentSessionId))
    ) {
      host.bindSeatSession(initial.id, initial.currentSessionId, host.deskDir)
      return initial.currentSessionId
    }

    mkdirSync(host.deskDir, { recursive: true })
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '高管幕僚台')
    const created = await this.ctx.sessionController.create({
      workspaceId: ws.id,
      agentPreset: initial.preset,
    })
    await this.ctx.sessionController.rename({
      sessionId: created.sessionId,
      title: initial.displayName,
    })
    if (this.isPrimarySeatId(seatId)) {
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
    }
    const sid = String(created.sessionId)

    // Optimistic retry loop so concurrent lazy wakes of different seats never collide
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const latest = host.getManifest()
      const idx = latest.seats.findIndex(s => s.id === seatId)
      if (idx === -1) throw new Error(`Seat "${seatId}" was removed during lazy wake.`)
      const current = latest.seats[idx]!
      if (
        current.currentSessionId !== undefined
        && !this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(current.currentSessionId))
      ) {
        // Another path already bound it; archive our duplicate cleanly
        await this.ctx.workspaceRegistry.archiveSession(created.sessionId).catch(() => {})
        host.bindSeatSession(current.id, current.currentSessionId, host.deskDir)
        return current.currentSessionId
      }
      const nextSeats = latest.seats.map((s, i) => (i === idx ? { ...s, currentSessionId: sid } : s))
      try {
        host.commitManifest({ ...latest, deskDir: host.deskDir, seats: nextSeats }, latest.revision)
        break
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
        await this.ctx.workspaceRegistry.archiveSession(created.sessionId).catch(() => {})
        throw err
      }
    }

    host.bindSeatSession(seatId, sid, host.deskDir)
    this.log.info(`lazy-woke seat=${seatId} session=${sid}`)
    this.syncDispatchTools()
    return sid
  }

  private async pruneStaleCabinetWorkspaces(keepWorkspaceId: string): Promise<void> {
    const wsReg = this.ctx.workspaceRegistry as unknown as {
      list?: () => readonly { readonly id: unknown; readonly title?: string; readonly sessionIds?: readonly unknown[] }[]
      delete?: (id: never) => Promise<boolean>
      unpinSession?: (id: never) => Promise<unknown>
      archivedSessionIds?: readonly unknown[]
      pinnedSessionIds?: readonly unknown[]
    }
    if (typeof wsReg.list !== 'function') return
    const archived = new Set((wsReg.archivedSessionIds ?? []).map(String))
    const pinned = new Set((wsReg.pinnedSessionIds ?? []).map(String))
    const manifest = this.ctx.cabinetHost.getManifest()
    const primarySid = resolvePrimarySeat(manifest)?.currentSessionId
    const activeSeatSids = new Set(
      manifest.seats
        .filter(s => s.disabled !== true && s.currentSessionId !== undefined)
        .map(s => s.currentSessionId!),
    )
    const cabinetWorkspaces = wsReg.list().filter(w => w.title === '高管幕僚台')
    for (const ws of cabinetWorkspaces) {
      const wsId = String(ws.id)
      const sids = (ws.sessionIds ?? []).map(String)
      // Unpin stale or non-primary cabinet pins inside cabinet workspaces so only primary stays pinned.
      if (typeof wsReg.unpinSession === 'function') {
        for (const sid of sids) {
          if (sid !== primarySid && pinned.has(sid)) {
            await wsReg.unpinSession(SessionId(sid) as never).catch(() => false)
          }
        }
      }
      if (wsId === keepWorkspaceId || typeof wsReg.delete !== 'function') continue
      if (!sids.some(sid => activeSeatSids.has(sid)) && sids.every(sid => archived.has(sid))) {
        await wsReg.delete(ws.id as never).catch(() => false)
      }
    }
  }

  /** Check whether a seat's currently bound session is executing any turn or awaiting principal interaction. */
  isSeatBusy(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId === undefined) return { busy: false }
    return this.isAgentBusy(seat.currentSessionId)
  }

  /**
   * Align a bound seat's native session with its updated `preset`:
   * - Provably blank (0-turn) live sessions switch in-place via `agentPresets.select`;
   * - Active (non-blank) or cold sessions automatically undergo lossless 6-step rotation onto a
   *   fresh session created with the new `preset` (DSH locks `agentPreset` after turn 1).
   */
  async syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    const host = this.ctx.cabinetHost
    const seat = host.getSeatById(seatId)
    if (seat === undefined || seat.disabled === true || seat.currentSessionId === undefined) {
      return { rotated: false }
    }
    const sid = seat.currentSessionId
    const live = this.ctx.agents.list().find(a => String(a.id) === sid)
    if (live !== undefined) {
      const own = typeof live.session?.ownEvents === 'function' ? live.session.ownEvents() : []
      const hasStarted = own.some(e => (e as { type?: string }).type === 'turn/start')
      if (!hasStarted) {
        const ap = this.ctx.get('agentPresets' as never) as { select?: (a: Agent, p: string) => Promise<string> } | undefined
        if (typeof ap?.select === 'function') {
          try {
            await ap.select(live, seat.preset)
            this.syncDispatchTools(sid)
            return { rotated: false }
          } catch {
            // Session already locked (`agent-preset/locked`) or preset switch failed — fall through to 6-step rotation
          }
        }
      }
    }
    const outcome = await this.rotateSeat(seatId)
    return { rotated: true, outcome }
  }

  /** Rotate one seat onto a fresh native root session (or relocate it to a new clean deskDir). */
  async rotateSeat(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    if (this.rotatingSeats.has(seatId)) {
      throw new Error('该席位正在开启新篇章，请等待当前轮转完成。')
    }
    this.rotatingSeats.add(seatId)
    try {
      const host = this.ctx.cabinetHost
      const destDir = targetDeskDir ?? host.deskDir
      const check = validateDeskDir(destDir, {
        dshHome: host.dshHome,
        userHome: host.userHome,
        packageDir: host.packageDir,
      })
      if (!check.ok || check.canonicalPath === undefined) {
        throw new Error(check.error ?? `Invalid desk directory: ${destDir}`)
      }
      mkdirSync(check.canonicalPath, { recursive: true })
      ensureDeskBoundaryMarker(check.canonicalPath)

      const outcome = await executeSeatRotation(
        {
          readManifest: () => host.getManifest(),
          ensureWorkspace: async (dir) => {
            const ws = await this.ctx.workspaceRegistry.create(dir, '高管幕僚台')
            return { id: String(ws.id) }
          },
          createSession: async ({ workspaceId, agentPreset }) => {
            const res = await this.ctx.sessionController.create({
              workspaceId: workspaceId as never,
              agentPreset,
            })
            return { sessionId: String(res.sessionId) }
          },
          renameSession: async ({ sessionId, title }) => {
            await this.ctx.sessionController.rename({ sessionId: SessionId(sessionId), title })
          },
          pinSession: async (sessionId, seat) => {
            if (this.isPrimarySeatId(seat?.id ?? seatId)) {
              await this.ctx.workspaceRegistry.pinSession(SessionId(sessionId))
            }
          },
          listSchedules: async (sessionId) => {
            const rows = await this.ctx.schedule.list({ sessionId: SessionId(sessionId) })
            return rows as unknown as readonly ScheduleRecordInput[]
          },
          createSchedule: async (sessionId, payload) => {
            const created = await this.ctx.schedule.create(
              SessionId(sessionId),
              payload as unknown as ScheduleCreateRequest,
            )
            return { id: String(created.id) }
          },
          deleteSchedule: async ({ sessionId, id }) => {
            const res = await this.ctx.schedule.delete({
              sessionId: SessionId(sessionId),
              id: ScheduleId(id),
            })
            return { deleted: res.deleted }
          },
          archiveSession: async (sessionId) => {
            await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId))
          },
          saveManifest: (nextManifest, expectedRevision) => {
            const committed = host.commitManifest(nextManifest, expectedRevision)
            const seat = committed.seats.find(s => s.id === seatId)
            if (seat?.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, check.canonicalPath!)
            }
            return committed
          },
          ...(this.brainHooks !== undefined ? {
            onBeforeRotate: async (seat, oldSessionId) => {
              const live = this.ctx.agents.list().find(a => String(a.id) === oldSessionId)
              if (live !== undefined) {
                await this.brainHooks!.consolidateSessionNow(live, seat, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
              }
            },
          } : {}),
        },
        {
          manifest: host.getManifest(),
          seatId,
          targetDeskDir: check.canonicalPath,
        },
      )
      this.syncDispatchTools()
      return outcome
    } finally {
      this.rotatingSeats.delete(seatId)
    }
  }

  /** Relocate active seats (primary + materialized specialists) to a brand-new clean desk directory atomically. */
  async relocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成。')
    }
    const run = this.runRelocateDeskDir(newDeskDir).finally(() => {
      if (this.relocateInFlight === run) this.relocateInFlight = undefined
    })
    this.relocateInFlight = run
    return run
  }

  private async runRelocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    const host = this.ctx.cabinetHost
    const check = validateDeskDir(newDeskDir, {
      dshHome: host.dshHome,
      userHome: host.userHome,
      packageDir: host.packageDir,
    })
    if (!check.ok || check.canonicalPath === undefined) {
      throw new Error(check.error ?? `Invalid desk directory: ${newDeskDir}`)
    }
    const canonicalPath = check.canonicalPath

    // Reject relocation while any advisor seat is actively executing a turn or waiting on principal interaction
    for (const seat of host.getManifest().seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      const busy = this.isAgentBusy(seat.currentSessionId)
      if (busy.busy) {
        throw new Error(`席位「${seat.displayName}」正在执行任务或等待审批，请完成后再搬家工作台。`)
      }
    }

    mkdirSync(canonicalPath, { recursive: true })
    ensureDeskBoundaryMarker(canonicalPath)
    let targetWorkspaceId: string | undefined

    const outcomes = await executeDeskRelocation(
      {
        readManifest: () => host.getManifest(),
        ensureWorkspace: async (dir) => {
          const ws = await this.ctx.workspaceRegistry.create(dir, '高管幕僚台')
          targetWorkspaceId = String(ws.id)
          return { id: targetWorkspaceId }
        },
        createSession: async ({ workspaceId, agentPreset }) => {
          const res = await this.ctx.sessionController.create({
            workspaceId: workspaceId as never,
            agentPreset,
          })
          return { sessionId: String(res.sessionId) }
        },
        renameSession: async ({ sessionId, title }) => {
          await this.ctx.sessionController.rename({ sessionId: SessionId(sessionId), title })
        },
        pinSession: async (sessionId, seat) => {
          if (seat !== undefined && this.isPrimarySeatId(seat.id)) {
            await this.ctx.workspaceRegistry.pinSession(SessionId(sessionId))
          }
        },
        listSchedules: async (sessionId) => {
          const rows = await this.ctx.schedule.list({ sessionId: SessionId(sessionId) })
          return rows as unknown as readonly ScheduleRecordInput[]
        },
        createSchedule: async (sessionId, payload) => {
          const created = await this.ctx.schedule.create(
            SessionId(sessionId),
            payload as unknown as ScheduleCreateRequest,
          )
          return { id: String(created.id) }
        },
        deleteSchedule: async ({ sessionId, id }) => {
          const res = await this.ctx.schedule.delete({
            sessionId: SessionId(sessionId),
            id: ScheduleId(id),
          })
          return { deleted: res.deleted }
        },
        archiveSession: async (sessionId) => {
          await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId)).catch((err: unknown) => {
            this.log.warn(`archiveSession failed during relocate (${sessionId}): ${err instanceof Error ? err.message : String(err)}`)
          })
        },
        saveManifest: (nextManifest, expectedRevision) => {
          const committed = host.commitManifest(nextManifest, expectedRevision)
          for (const seat of committed.seats) {
            if (seat.disabled !== true && seat.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, canonicalPath)
            }
          }
          return committed
        },
        ...(this.brainHooks !== undefined ? {
          onBeforeRotate: async (seat, oldSessionId) => {
            const live = this.ctx.agents.list().find(a => String(a.id) === oldSessionId)
            if (live !== undefined) {
              await this.brainHooks!.consolidateSessionNow(live, seat, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
            }
          },
        } : {}),
      },
      {
        manifest: host.getManifest(),
        targetDeskDir: canonicalPath,
      },
    )

    const keepWsId = targetWorkspaceId ?? String((await this.ctx.workspaceRegistry.create(host.deskDir, '高管幕僚台')).id)
    await this.pruneStaleCabinetWorkspaces(keepWsId)
    this.inboxWatcher.rebind(host.deskDir)
    this.syncDispatchTools()
    return outcomes
  }

  /** Strict busy check (used by desk relocation): ANY active turn, queued inbox, or pending interaction blocks. */
  private isAgentBusy(sessionId: string): { readonly busy: boolean; readonly reason?: string } {
    const pending = this.pendingInteractions.get(sessionId)
    if (pending !== undefined && pending.size > 0) {
      return { busy: true, reason: 'pending_user_interaction' }
    }
    // Use ctx.agents.list() ONLY (Gate 2: never call ctx.agents.roots()!)
    const live = this.ctx.agents.list().find(a => String(a.id) === sessionId)
    if (live === undefined) return { busy: false }
    if (live.status === 'running') return { busy: true, reason: 'running' }
    if (live.inbox.nextTurn.length > 0 || live.inbox.nextStep.length > 0) {
      return { busy: true, reason: 'non_empty_inbox' }
    }
    return { busy: false }
  }

  /**
   * Precise busy check for `cabinet_ask`:
   * - Blocks (`busy_with_user`) when target is awaiting principal interaction OR actively in a
   *   direct human 1v1 turn (or unknown non-consult running turn).
   * - Allows queuing via native `targetAgent.followup()` FIFO when target is only processing prior
   *   `cabinet-consult` background dispatches!
   */
  private isSeatBusyWithUser(sessionId: string): { readonly busy: boolean; readonly reason?: string } {
    const pending = this.pendingInteractions.get(sessionId)
    if (pending !== undefined && pending.size > 0) {
      return { busy: true, reason: 'pending_user_interaction' }
    }
    const live = this.ctx.agents.list().find(a => String(a.id) === sessionId)
    if (live === undefined) return { busy: false }
    const turnSource = this.activeTurnSource.get(sessionId)
    if (live.status === 'running' && turnSource !== 'cabinet-consult') {
      return { busy: true, reason: turnSource === 'user' ? 'human_1v1_turn' : 'running' }
    }
    if (live.inbox.nextStep.length > 0) {
      return { busy: true, reason: 'non_empty_step_inbox' }
    }
    if (live.inbox.nextTurn.length > 0) {
      const hasNonConsult = live.inbox.nextTurn.some((item) => {
        const rec = item as { readonly source?: { readonly kind?: unknown } }
        return rec?.source?.kind !== 'cabinet-consult'
      })
      if (hasNonConsult) return { busy: true, reason: 'non_empty_user_inbox' }
    }
    return { busy: false }
  }

  /** Reconcile `cabinet_ask` registration, primary low-effort hook, & blank-session presets across live agents. */
  syncDispatchTools(skipPresetSessionId?: string): void {
    const host = this.ctx.cabinetHost
    for (const agent of this.ctx.agents.list()) {
      const sid = String(agent.id)
      if (agent.session?.header?.origin === 'subagent') continue
      const seat = host.resolveEffectiveSeat(agent)
      const shouldHave = seat.canDispatch && seat.disabled !== true
      if (!shouldHave) {
        this.dispatchDisposers.get(sid)?.()
        this.dispatchDisposers.delete(sid)
      } else if (!this.dispatchDisposers.has(sid)) {
        this.bindDispatchTool(agent)
      }
      if (this.isPrimarySeatId(seat.id) && seat.disabled !== true) {
        this.bindPrimaryEffort(agent)
      } else {
        this.effortDisposers.get(sid)?.()
        this.effortDisposers.delete(sid)
      }
      if (sid !== skipPresetSessionId) this.enforceSeatPreset(agent)
    }
    this.brainHooks?.syncBrainTools?.()
  }

  /** Default the primary seat to `reasoningEffort: 'low'` for ~2-4s front-door responsiveness without clobbering explicit user choices. */
  private bindPrimaryEffort(agent: Agent): void {
    const sid = String(agent.id)
    if (this.effortDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return
    if (typeof agent.ctx?.on !== 'function') return

    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (seat.disabled === true || !this.isPrimarySeatId(seat.id)) return

    const dispose = agent.ctx.on('agent/request', async (_payload, next) => {
      const cfg = await next()
      const fromEffort = cfg.reasoningEffort !== undefined ? String(cfg.reasoningEffort) : undefined
      const recordOnce = (applied: boolean, toEffort: string | undefined, reason: string): void => {
        const key = `${String(applied)}:${toEffort ?? ''}:${reason}`
        if (this.effortTraceKey.get(sid) === key) return
        this.effortTraceKey.set(sid, key)
        recordCabinetTrace(agent.session, 'plugin:cabinet/effort-override', {
          applied,
          seatId: seat.id,
          ...(fromEffort !== undefined ? { from: fromEffort } : {}),
          ...(toEffort !== undefined ? { to: toEffort } : {}),
          reason,
        }, { logger: this.log })
      }
      // Respect non-thinking models (`off`) and any explicit user selection in session history
      if (cfg.reasoningEffort === ReasoningEffortId('off')) {
        recordOnce(false, fromEffort, 'model_off')
        return cfg
      }
      const turnIntent = this.ctx.cabinetHost.getTurnIntent(sid)
      if (turnIntent.depthMode === 'deep') {
        const needsRaise = cfg.reasoningEffort !== ReasoningEffortId('high')
        recordOnce(needsRaise, 'high', 'user_deep_mode')
        return needsRaise ? { ...cfg, reasoningEffort: ReasoningEffortId('high') } : cfg
      }
      if (turnIntent.explicitDepth === true) {
        const needsLower = cfg.reasoningEffort !== ReasoningEffortId('low')
        recordOnce(needsLower, 'low', 'user_quick_mode')
        return needsLower ? { ...cfg, reasoningEffort: ReasoningEffortId('low') } : cfg
      }
      const own = typeof agent.session?.ownEvents === 'function' ? agent.session.ownEvents() : []
      const hasExplicitUserChoice = own.some((ev) => {
        const rec = ev as { readonly type?: string; readonly data?: { readonly reasoningEffort?: unknown } }
        return rec.type === 'model/selection'
          && typeof rec.data?.reasoningEffort === 'string'
          && rec.data.reasoningEffort.length > 0
      })
      if (hasExplicitUserChoice) {
        recordOnce(false, fromEffort, 'explicit_user_choice')
        return cfg
      }
      recordOnce(true, 'low', 'primary_default_low')
      return { ...cfg, reasoningEffort: ReasoningEffortId('low') }
    }, { prepend: true })
    this.effortDisposers.set(sid, dispose)
  }

  private enforceSeatPreset(agent: Agent, observedPreset?: string): void {
    if (agent.session?.header?.origin === 'subagent') return
    const sid = String(agent.id)
    const seat = this.ctx.cabinetHost.getManifest().seats.find(s => s.currentSessionId === sid)
    if (seat === undefined || seat.disabled === true) return
    const own = typeof agent.session?.ownEvents === 'function' ? agent.session.ownEvents() : []
    if (own.some(e => (e as { type?: string }).type === 'turn/start')) return
    let loggedPreset: string | undefined
    for (const ev of own) {
      const rec = ev as { type?: string; data?: { agentPreset?: unknown } }
      if (rec.type === 'agent-preset/selected' && typeof rec.data?.agentPreset === 'string') loggedPreset = rec.data.agentPreset
    }
    const proj = this.ctx.get('sessionProjections' as never) as { stateOf?: (s: unknown, k: string) => unknown } | undefined
    const projPreset = proj?.stateOf?.(agent.session, 'agentPreset')
    const current = observedPreset ?? loggedPreset ?? (typeof projPreset === 'string' ? projPreset : undefined) ?? agent.session?.header?.agentPreset
    if (typeof current !== 'string' || current === seat.preset) return
    const ap = this.ctx.get('agentPresets' as never) as { select?: (a: Agent, p: string) => Promise<string> } | undefined
    if (typeof ap?.select === 'function') {
      void ap.select(agent, seat.preset).catch((err: unknown) => {
        this.log.warn(`failed to restore seat preset (${seat.id} -> ${seat.preset}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  }

  private bindDispatchTool(agent: Agent): void {
    const host: CabinetHostService = this.ctx.cabinetHost
    const sid = String(agent.id)
    if (this.dispatchDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return

    const seat = host.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true) return

    const dispose = agent.ctx.tools.register(defineTool({
      name: 'cabinet_ask',
      description: 'Dispatch a task to a specialist advisor seat via a single-hop native session message. Defaults to non-blocking background execution (wait=false): returns immediately so you can confirm receipt in 1-2 short sentences while the specialist works in parallel and reports back automatically. Target seats do not have cabinet_ask (no loops). Never breaks into a human 1v1 conversation.',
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
            ? `[cabinet_ask completed | to=${value.to} | dispatchId=${value.dispatchId}]\n${value.reply ?? ''}`
            : `[cabinet_ask ${value.status} | to=${value.to} | dispatchId=${value.dispatchId}${value.title ? ` | title=${value.title}` : ''}] ${value.reason ?? ''}${value.guidance ? `\n${value.guidance}` : ''}`,
        }],
      },
      execute: async ({ to, title, brief, contextFiles, wait }, exec) => {
        const dispatchId = `dsp-${randomUUID().slice(0, 12)}`
        const taskTitle = (title ?? '').trim() || brief.trim().replace(/\s+/g, ' ').slice(0, 28) || '后台任务'
        const targetSeat = host.getSeatById(to)
        if (targetSeat === undefined || targetSeat.disabled === true) {
          return { status: 'error', to, dispatchId, title: taskTitle, reason: `Unknown or disabled target seat "${to}".` }
        }

        // Lazy-create target specialist session on first dispatch (V3 D2)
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

        // Reject archived targets cleanly
        if (this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(targetSid))) {
          return { status: 'error', to, dispatchId, title: taskTitle, sessionId: targetSid, reason: `Target seat session "${targetSid}" is archived; rotate or unarchive it first.` }
        }

        // Busy check: block ONLY when target is in a human 1v1 turn or awaiting approval/question
        const busyState = this.isSeatBusyWithUser(targetSid)
        if (busyState.busy) {
          recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
            phase: 'busy',
            dispatchId,
            fromSeatId: seat.id,
            toSeatId: to,
            toSessionId: targetSid,
            mode: wait === true ? 'sync' : 'async',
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

        // Safe cold wake through host `sessionController.resolveAgent` (NEVER `ctx.agents.resume()`!)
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
        const filesBlock = contextFiles && contextFiles.length > 0
          ? `\nContext files:\n${contextFiles.map(f => `- ${f}`).join('\n')}`
          : ''
        const envelope = [
          `[[CABINET_CONSULT:${dispatchId}]]`,
          `From seat: ${seat.displayName} (${seat.id})`,
          `Task: ${taskTitle}`,
          `Brief:\n${brief}${filesBlock}`,
        ].join('\n\n')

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

        const shouldWait = wait === true
        if (!shouldWait) {
          const isFifoQueued = this.activeDispatchBySession.has(targetSid) || targetAgent.status === 'running'
          const now = nowIso()
          const record: DispatchRecord = {
            dispatchId,
            fromSeatId: seat.id,
            fromSessionId: sid,
            toSeatId: to,
            toDisplayName: targetSeat.displayName,
            toSessionId: targetSid,
            toPreset: targetSeat.preset,
            title: taskTitle,
            status: 'queued',
            queuedAt: now,
            taintProvenance: targetSeat.preset === 'cabinet-external' ? 'web-tainted' : 'local-trusted',
            steps: [
              { label: '幕僚长派发任务', status: 'done', at: now },
              { label: `进入 ${targetSeat.displayName} 队列`, status: 'running', at: now },
            ],
          }
          this.dispatches.set(dispatchId, record)
          this.asyncDispatchIds.add(dispatchId)
          this.persistDispatches()
          recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
            phase: isFifoQueued ? 'fifo' : 'enqueue',
            dispatchId,
            fromSeatId: seat.id,
            toSeatId: to,
            toSessionId: targetSid,
            mode: 'async',
          }, { logger: this.dispatchLog })
          targetAgent.followup(msg)
          return {
            status: 'dispatched',
            to,
            dispatchId,
            title: taskTitle,
            sessionId: targetSid,
            reason: `Dispatched "${taskTitle}" to ${targetSeat.displayName} in background. Confirm receipt briefly to the user (never guess numbers or pre-calculate on behalf of a specialist); results will arrive automatically.`,
          }
        }

        // Explicit `wait: true` blocking fallback with anti-deadlock listener on `session/event`
        return new Promise((resolveOutcome) => {
          let settled = false
          let latestReply = ''
          let sawTurnStart = false

          const finish = (outcome: {
            status: string
            to: string
            dispatchId: string
            title?: string
            sessionId?: string
            reply?: string
            reason?: string
            guidance?: string
          }): void => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            offEvent()
            exec.signal.removeEventListener('abort', onAbort)
            resolveOutcome(outcome)
          }

          const onAbort = (): void => {
            finish({
              status: 'awaiting_principal_in_advisor_session',
              to,
              dispatchId,
              title: taskTitle,
              sessionId: targetSid,
              reason: 'caller_aborted',
              guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
            })
          }

          const timer = setTimeout(() => {
            finish({
              status: 'awaiting_principal_in_advisor_session',
              to,
              dispatchId,
              title: taskTitle,
              sessionId: targetSid,
              reason: 'wait_timeout_90s',
              guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
            })
          }, DEFAULT_WAIT_TIMEOUT_MS)

          const offEvent = this.ctx.on('session/event', (session, event) => {
            if (String(session.id) !== targetSid) return
            if (event.type === 'turn/start') {
              sawTurnStart = true
              return
            }
            if (event.type === 'approval/asked') {
              finish({
                status: 'awaiting_principal_in_advisor_session',
                to,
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
                to,
                dispatchId,
                title: taskTitle,
                sessionId: targetSid,
                reason: 'ask_user_question',
                guidance: `Advisor "${targetSeat.displayName}" asked the principal a direct question in its sidebar session. ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
              })
              return
            }
            if (event.type === 'assistant/message') {
              const text = extractAssistantText(event.data.message.content as never)
              if (text !== '') latestReply = text
              return
            }
            if (event.type === 'turn/end' && sawTurnStart) {
              const rawReply = latestReply || '(completed with no text output)'
              this.propagateDispatchResultTaint(sid, targetSeat, dispatchId)
              const safeReply = targetSeat.preset === 'cabinet-external'
                ? wrapUntrustedExternalContent(`${targetSeat.id}:${dispatchId}`, rawReply)
                : rawReply
              finish({
                status: 'completed',
                to,
                dispatchId,
                title: taskTitle,
                sessionId: targetSid,
                reply: safeReply,
              })
            }
          })

          exec.signal.addEventListener('abort', onAbort, { once: true })
          targetAgent.followup(msg)
        })
      },
    }))
    this.dispatchDisposers.set(sid, dispose)
  }
}
