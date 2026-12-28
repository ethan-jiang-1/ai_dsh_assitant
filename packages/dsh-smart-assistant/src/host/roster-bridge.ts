/**
 * Web-only Roster Bridge (`cabinet-roster` — disabled in Headless `dev-task` overlay):
 * Thin Cordis Service facade & event router delegating stateful orchestration to four
 * single-responsibility coordinators:
 * - {@link RoutineCoordinator} (`routine-coordinator.ts`)
 * - {@link SeatLifecycleCoordinator} (`seat-lifecycle.ts`)
 * - {@link MatterCoordinator} (`matter-coordinator.ts`)
 * - {@link DispatchCoordinator} (`dispatch-coordinator.ts`)
 *
 * @module dsh-smart-assistant/host/roster-bridge
 */
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-subagent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-workspace'
import {
  resolveEffectiveCapabilities,
  type DispatchRecord,
  type MatterRecord,
  type RoutineSpec,
  type RoutineTriggerKind,
  type SeatReasoningEffort,
  type SeatRotationOutcome,
} from '../core/index.ts'
import type { BrainHooksHandle } from './brain-hooks.ts'
import { DispatchCoordinator } from './dispatch-coordinator.ts'
import { DeskInboxWatcher, type InboxArrival } from './inbox-watcher.ts'
import { MatterCoordinator, type OpenMatterGateDecision } from './matter-coordinator.ts'
import { cabinetLogger, getOptionalCtxService, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import {
  CabinetDomainError,
  DEFAULT_COALESCE_WINDOW_MS,
  DEFAULT_MAX_CONSECUTIVE_WAKES,
  TURN_INITIATING_SOURCES,
  extractAssistantText,
  isPendingQuestionCall,
  resolveSupportedEffortForModel,
  type RunRoutineResult,
} from './roster-shared.ts'
import { RoutineCoordinator } from './routine-coordinator.ts'
import {
  SeatLifecycleCoordinator,
  type CloneSeatInput,
  type CreateSeatInput,
  type SeatMutationResult,
  type SeatUpdateResult,
  type ToggleSeatDisabledInput,
  type UpdateSeatInput,
} from './seat-lifecycle.ts'
import type { CabinetHostService } from './service.ts'

export { CabinetDomainError }

declare module '@deepseek-ai/cordis' {
  interface Context {
    cabinetRoster: CabinetRosterService
  }
}

function isPendingQuestionResult(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  const text = (content as readonly { readonly type?: unknown; readonly text?: unknown }[]).find(b => b.type === 'text')
  if (typeof text?.text !== 'string') return false
  try {
    const parsed = JSON.parse(text.text) as { readonly pending?: unknown } | null
    return typeof parsed === 'object' && parsed !== null && parsed.pending === true
  } catch {
    return false
  }
}

export interface CabinetRosterOptions {
  readonly coalesceWindowMs?: number
  readonly maxConsecutiveWakes?: number
  readonly inboxDebounceMs?: number
}

/** Extract the archived-session snapshot from a workspace `domain/changed` payload. */
function archivedSessionIdsFromDomainValue(value: unknown): readonly string[] | undefined {
  if (value === null || typeof value !== 'object' || !('archivedSessionIds' in value)) return undefined
  const raw = value.archivedSessionIds
  return Array.isArray(raw) ? raw.map(String) : undefined
}

/**
 * Web-only Cordis facade (`ctx.cabinetRoster`) coordinating routines, seat lifecycle,
 * dedicated matters, and cross-seat specialist dispatches.
 */
export class CabinetRosterService extends Service {
  static inject = ['cabinetHost', 'sessionController', 'workspaceRegistry', 'schedule', 'agents', 'tools']

  private readonly pendingInteractions = new Map<string, Set<string>>()
  private readonly activeTurnSource = new Map<string, string>()
  private readonly dispatchDisposers = new Map<string, () => void>()
  private readonly openMatterDisposers = new Map<string, () => void>()
  private readonly effortDisposers = new Map<string, () => void>()
  private readonly effortTraceKey = new Map<string, string>()
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly inboxWatcher: DeskInboxWatcher
  private readonly log: SubsystemLogger
  private readonly inboxLog: SubsystemLogger

  private readonly routines: RoutineCoordinator
  private readonly seats: SeatLifecycleCoordinator
  private readonly matters: MatterCoordinator
  private readonly dispatches: DispatchCoordinator

  constructor(ctx: Context, brainHooks?: BrainHooksHandle, options: CabinetRosterOptions = {}) {
    super(ctx, 'cabinetRoster')
    this.brainHooks = brainHooks
    this.log = cabinetLogger(ctx, 'roster')
    const dispatchLog = cabinetLogger(ctx, 'dispatch')
    this.inboxLog = cabinetLogger(ctx, 'inbox')
    this.inboxWatcher = new DeskInboxWatcher(ctx.cabinetHost.deskDir, {
      ...(options.inboxDebounceMs !== undefined ? { debounceMs: options.inboxDebounceMs } : {}),
      onWarn: (msg) =>{  this.inboxLog.warn(msg) },
    })

    this.routines = new RoutineCoordinator({
      ctx,
      log: this.log,
      ensureSeatSession: seatId => this.ensureSeatSession(seatId),
    })

    this.seats = new SeatLifecycleCoordinator({
      ctx,
      log: this.log,
      brainHooks: this.brainHooks,
      isAgentBusy: sid => this.isAgentBusy(sid),
      syncDispatchTools: (skipSid) =>{  this.syncDispatchTools(skipSid) },
      syncRoutineSchedules: () => this.routines.syncRoutineSchedules(),
      reconcileActiveMatters: () => this.matters.reconcileActiveMatters(),
      rebindInboxWatcher: (deskDir) =>{  this.inboxWatcher.rebind(deskDir) },
      syncSeatEffort: seatId => this.syncSeatEffort(seatId),
      syncSeatPresetOrRotate: seatId => this.syncSeatPresetOrRotate(seatId),
    })

    this.matters = new MatterCoordinator({
      ctx,
      log: this.log,
      brainHooks: this.brainHooks,
      isAgentBusy: sid => this.isAgentBusy(sid),
      syncDispatchTools: (skipSid) =>{  this.syncDispatchTools(skipSid) },
      getDispatches: () => this.dispatches.getDispatches(),
      computeMatterStatus: (matterId, fallback) => this.dispatches.computeMatterStatus(matterId, fallback),
      stampDispatchDeliverableDir: (sid, dirs) =>{  this.dispatches.stampDeliverableDir(sid, dirs) },
      interruptOpenDispatchesForMatter: matterId => this.dispatches.interruptOpenDispatchesForMatter(matterId),
      hasPendingQuestionInteraction: (sid) => {
        const set = this.pendingInteractions.get(sid)
        return set !== undefined && [...set].some(k => k.startsWith('question:'))
      },
    })

    this.dispatches = new DispatchCoordinator({
      ctx,
      dispatchLog,
      coalesceWindowMs: options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS,
      maxConsecutiveWakes: options.maxConsecutiveWakes ?? DEFAULT_MAX_CONSECUTIVE_WAKES,
      isSeatBusyWithUser: sid => this.isSeatBusyWithUser(sid),
      setActiveTurnSource: (sid, source) => { this.activeTurnSource.set(sid, source) },
      getPendingInteractionsCount: sid => this.pendingInteractions.get(sid)?.size ?? 0,
      ensureSeatSession: seatId => this.seats.ensureSeatSession(seatId),
      observedDeliverableDirs: sid => this.matters.observedDeliverableDirs(sid),
      syncMatterFromDispatch: (record, reply) =>{  this.matters.syncMatterFromDispatch(record, reply) },
      bindMatterSpecialistChild: (matterId, seatId, childSessionId) => {
        this.matters.bindSpecialistChild(matterId, seatId, childSessionId)
      },
      rollbackMatterSpecialistChild: (matterId, seatId, childSessionId, prevChildSessionId, dispatchId) => {
        this.matters.rollbackSpecialistChild(matterId, seatId, childSessionId, prevChildSessionId, dispatchId)
      },
    })

    if (typeof ctx.on === 'function') {
      ctx.on('domain/changed', (change) => {
        if (change.domain !== 'workspace' || change.table !== '' || change.operation !== 'put') return
        const archivedSessionIds = archivedSessionIdsFromDomainValue(change.value)
        void this.matters.onWorkspaceArchiveDomainChanged(archivedSessionIds)
        void this.seats.healProtectedArchivedSeats(archivedSessionIds)
      })
      ctx.on('workspace/session-archived', ({ sessionId }) => {
        void this.matters.consolidateArchivedTopic(String(sessionId))
      })
    }

    ctx.effect(() => this.ctx.cabinetHost.onTurnIntentChange((sid) => {
      const live = this.ctx.agents.get(SessionId(sid))
      if (live !== undefined) this.trackSeatAsync('syncAgentEffort', this.syncAgentEffort(live))
    }))
    ctx.effect(() => this.ctx.cabinetHost.onVerificationOutcome((outcome) => {
      this.dispatches.noteVerificationOutcome(outcome)
    }))

    ctx.on('session/event', (session, event) => {
      const sid = String(session.id)
      if (event.type === 'user/message') {
        const sourceKind = event.data.source.kind
        if (TURN_INITIATING_SOURCES.has(sourceKind)) {
          this.activeTurnSource.set(sid, sourceKind)
          this.matters.onTurnInitiated(sid)
        }
        if (sourceKind === 'user') {
          this.dispatches.onHumanMessage(sid)
          this.routines.onUserMessage(sid, extractAssistantText(event.data.content))
        } else if ((sourceKind as string) === 'schedule') {
          // BUG-835: native schedule deliveries are the routine's main trigger; attribute the run.
          this.routines.onUserMessage(sid, extractAssistantText(event.data.content), 'schedule')
        } else if ((sourceKind as string) === 'user-question-reply') {
          const replyCallId = (event.data.source as { readonly callId?: unknown }).callId
          const pendingSet = this.pendingInteractions.get(sid)
          if (typeof replyCallId === 'string') {
            pendingSet?.delete(`question:${replyCallId}`)
          }
          const hasRemainingQuestion = pendingSet !== undefined && [...pendingSet].some(k => k.startsWith('question:'))
          if (!hasRemainingQuestion) this.matters.clearMatterPendingQuestion(sid)
          this.dispatches.maybeResumeRunningAfterInteraction(sid, 'answered')
        } else if (sourceKind === 'cabinet-consult') {
          const dispatchId = (event.data.source as { readonly dispatchId?: unknown }).dispatchId
          if (typeof dispatchId === 'string') this.dispatches.onConsultMessage(sid, dispatchId)
        }
        return
      }

      if (event.type === 'assistant/message') {
        const text = extractAssistantText(event.data.message.content)
        if (text !== '') {
          this.dispatches.onAssistantMessage(sid, text)
          this.matters.onAssistantMessage(sid, text)
        }
        return
      }

      if (event.type === 'approval/asked') {
        this.recordPendingInteraction(sid, `approval:${String(event.data.id)}`, `approval_asked:${event.data.toolName}`, false)
        return
      }

      if (event.type === 'approval/decided') {
        const rawOutcome = event.data.outcome
        const outcome: 'approved' | 'rejected' = rawOutcome === 'allowed-once' ? 'approved' : 'rejected'
        this.pendingInteractions.get(sid)?.delete(`approval:${String(event.data.id)}`)
        this.dispatches.handleApprovalDecided(sid, outcome)
        return
      }

      if (isPendingQuestionCall(event)) {
        const qData = event.data as { readonly callId?: unknown; readonly id?: unknown }
        const callId = typeof qData.callId === 'string' ? qData.callId : (typeof qData.id === 'string' ? qData.id : 'q')
        this.recordPendingInteraction(sid, `question:${callId}`, 'ask_user_question', true)
        return
      }

      if ((event as { type: string }).type === 'deliverables/presented') {
        // BUG-1021: the presented payload is `present`'s files array; attribute only those paths.
        this.matters.noteDeliverableArgs(sid, { files: (event.data as { files?: unknown }).files }, 'present')
        return
      }

      if (event.type === 'tool/call') {
        const callData = event.data as { readonly name?: unknown; readonly callId?: unknown; readonly arguments?: unknown }
        const toolName = typeof callData.name === 'string' ? callData.name : ''
        const callId = typeof callData.callId === 'string' ? callData.callId : undefined
        // BUG-1021: attribute only the producing tool's path fields, never a read/glob argument.
        const observed = this.matters.noteDeliverableArgs(sid, callData.arguments, toolName, callId)
        this.dispatches.noteDispatchMilestone(sid, toolName, observed.length > 0)
        return
      }

      if (event.type === 'tool/result') {
        const callId = String(event.data.message.toolCallId)
        const pendingSet = this.pendingInteractions.get(sid)
        const errCode = (event.data as { readonly error?: { readonly code?: unknown } }).error?.code
        const msgIsError = (event.data.message as { readonly isError?: unknown }).isError === true
        const hasEventError = (event.data as { readonly error?: unknown }).error !== undefined
        const confirmed = this.matters.confirmPendingDeliverableCall(sid, callId, !msgIsError && !hasEventError)
        if (confirmed.dirs.length > 0 && confirmed.toolName !== undefined) {
          this.dispatches.noteDispatchMilestone(sid, confirmed.toolName, true)
        }
        const isPendingTimed = pendingSet?.has(`question:${callId}`) === true
          && (isPendingQuestionResult(event.data.message.content) || errCode === 'TOOL_OUTCOME_UNKNOWN')
        if (isPendingTimed) return
        // BUG-995: only clear pendingQuestion / resume when this tool/result closed a tracked question call.
        const wasQuestion = pendingSet?.delete(`question:${callId}`) === true
        if (wasQuestion) {
          const hasRemainingQuestion = [...pendingSet].some(k => k.startsWith('question:'))
          if (!hasRemainingQuestion) this.matters.clearMatterPendingQuestion(sid)
          this.dispatches.maybeResumeRunningAfterInteraction(sid, 'answered')
        }
        return
      }

      if ((event as { type: string }).type === 'tool/ptc-dispatch') {
        const ptc = event.data as {
          readonly name?: unknown
          readonly subCallId?: unknown
          readonly isError?: unknown
          readonly content?: unknown
        }
        if (ptc.name === 'ask_user_question' && ptc.isError !== true && isPendingQuestionResult(ptc.content)) {
          const subId = typeof ptc.subCallId === 'string' ? ptc.subCallId : 'q'
          this.recordPendingInteraction(sid, `question:${subId}`, 'ask_user_question', true)
        }
        return
      }

      if (event.type === 'turn/start') {
        this.matters.onTurnStart(sid)
        return
      }

      if (event.type === 'turn/end') {
        this.activeTurnSource.delete(sid)
        this.matters.onTurnEndCleanup(sid)
        const endReason = (event.data as { reason?: { kind?: string } } | undefined)?.reason?.kind
        this.routines.onTurnEnd(sid, endReason)
        this.dispatches.handleAsyncTurnEnd(sid, endReason)
        this.matters.handleMatterTurnEnd(sid)
        this.matters.clearLatestMatterReply(sid)
        return
      }

      if ((event as { type: string }).type === 'agent-preset/selected') {
        const selected = (event as { data?: { agentPreset?: unknown } }).data?.agentPreset
        const live = ctx.agents.list().find(a => String(a.id) === sid)
        if (live !== undefined && typeof selected === 'string') {
          this.trackSeatAsync('enforceSeatPreset', this.enforceSeatPreset(live, selected))
        }
      }
    })

    this.syncDispatchTools()
    ctx.on('agent/created', ({ agent }) => {
      this.bindDispatchTool(agent)
      this.bindOpenMatterTool(agent)
      this.bindPrimaryEffort(agent)
      queueMicrotask(() => { this.trackSeatAsync('enforceSeatPreset', this.enforceSeatPreset(agent)) })
    })
    ctx.on('agent/disposed', ({ agent }) => {
      const sid = String(agent.id)
      this.dispatchDisposers.delete(sid)
      this.openMatterDisposers.delete(sid)
      this.effortDisposers.delete(sid)
      this.effortTraceKey.delete(sid)
      this.pendingInteractions.delete(sid)
      this.activeTurnSource.delete(sid)
      this.matters.onSessionDisposed(sid)
      this.dispatches.onSessionDisposed(sid)
    })
    ctx.effect(() => async () => {
      this.inboxWatcher.dispose()
      for (const dispose of this.dispatchDisposers.values()) dispose()
      this.dispatchDisposers.clear()
      for (const dispose of this.openMatterDisposers.values()) dispose()
      this.openMatterDisposers.clear()
      for (const dispose of this.effortDisposers.values()) dispose()
      this.effortDisposers.clear()
      this.dispatches.dispose()
      await this.ctx.cabinetHost.drainWrites()
      this.matters.dispose()
      this.routines.dispose()
      this.seats.dispose()
    }, 'cabinet-roster.dispatchTools')

    ctx.effect(() => {
      void this.reconcileSeats()
        .then(() => {
          ctx.get('cabinetDream')?.maybeScheduleDream('startup')
        })
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err)
          this.seats.setReconcileError(message)
          this.log.warn(`initial seat reconciliation failed: ${message}`)
        })
      const offIdle = ctx.on('agent/status', ({ agent, status }) => {
        if (status !== 'idle') return
        if (agent.session.header.origin === 'subagent') return
        if (ctx.cabinetHost.classifySessionRole(agent) === 'ephemeral') return
        ctx.get('cabinetDream')?.maybeScheduleDream('idle')
      })
      return () => { offIdle() }
    }, 'cabinet-roster.reconcile')

    // BUG-636: Block direct native top-bar preset switches on active bound seat / matter sessions
    // while keeping AgentPresetRegistry.prototype.select intact for Typert Gateway SRC reflection.
    ctx.inject(['agentPresets'], (apCtx) => {
      apCtx.effect(() => {
        interface AgentPresetSelectLike {
          select?: (agent: Agent, agentPreset: string) => Promise<string>
        }
        interface CordisProxyLike extends AgentPresetSelectLike {
          readonly [key: symbol]: AgentPresetSelectLike | undefined
        }
        const cordisOrigSym = Symbol.for('cordis.original')
        const ap = getOptionalCtxService(apCtx, 'agentPresets') as CordisProxyLike | undefined
        if (ap === undefined || typeof ap.select !== 'function') return () => {}
        const target = ap[cordisOrigSym] ?? ap
        const prevOwnDesc = Object.getOwnPropertyDescriptor(target, 'select')
        const origSelect = target.select
        if (typeof origSelect !== 'function') return () => {}
        const baseSelect = origSelect
        const host = this.ctx.cabinetHost
        const log = this.log
        async function guardedSelect(this: unknown, agent: Agent, agentPreset: string): Promise<string> {
          const role = host.classifySessionRole(agent)
          if (role !== 'ephemeral') {
            const effectiveSeat = host.resolveEffectiveSeat(agent)
            if (agentPreset !== effectiveSeat.preset) {
              log.warn(`blocked native preset switch on ${role} seat=${effectiveSeat.id} (${effectiveSeat.preset} -> ${agentPreset})`)
              throw new Error(
                `席位「${effectiveSeat.displayName}」已锁定为 ${effectiveSeat.preset}，不能通过顶栏原生选择器切换为 ${agentPreset}；如需调整能力档位，请前往「幕僚管理」编辑该席位。`,
              )
            }
          }
          const receiver = this !== undefined && this !== globalThis ? this : target
          return baseSelect.call(receiver, agent, agentPreset)
        }
        Object.defineProperty(target, 'select', {
          value: guardedSelect,
          configurable: true,
          writable: true,
        })
        return () => {
          if (target.select !== guardedSelect) return
          if (prevOwnDesc !== undefined) {
            Object.defineProperty(target, 'select', prevOwnDesc)
          } else {
            Reflect.deleteProperty(target, 'select')
          }
        }
      }, 'cabinet-roster.agentPresetSelectGuard')
    })
  }

  // --- Public facade delegations (100% API-compatible) ---

  /**
   * Return the most recent seat reconciliation error message, if any.
   * @returns Error message string or `undefined`.
   */
  getReconcileError(): string | undefined {
    return this.seats.getReconcileError()
  }

  /**
   * List all persisted and active dispatch records.
   * @returns Read-only snapshot of dispatch records.
   */
  getDispatches(): readonly DispatchRecord[] {
    return this.dispatches.getDispatches()
  }

  /**
   * List dispatches currently queued, running, or waiting on human approval.
   * @returns Read-only snapshot of active dispatch records.
   */
  getActiveDispatches(): readonly DispatchRecord[] {
    return this.dispatches.getActiveDispatches()
  }

  /**
   * Return boot-load or last-write persistence error for `dispatches.json`, if any.
   * @returns Error message string or `undefined`.
   */
  getDispatchesError(): string | undefined {
    return this.dispatches.getDispatchesError()
  }

  /**
   * Advance only `lastSeenAt` on a Matter record without bumping `updatedAt` (BUG-185).
   * @param matterId - Matter identifier.
   * @returns Updated record, or `undefined` if not found.
   */
  markMatterSeen(matterId: string): MatterRecord | undefined {
    return this.matters.markMatterSeen(matterId)
  }

  /**
   * Reload `shared/matters.json` into the host read projection after out-of-band repair.
   * @returns Reload count on success, or failure kind when corrupt/escaped/unreadable.
   */
  rehydrateMatters(): { readonly ok: true; readonly count: number } | { readonly ok: false; readonly kind: string } {
    return this.matters.rehydrateMatters()
  }

  /**
   * Dismiss a historical or completed dispatch record by ID.
   * @param dispatchId - Dispatch record identifier.
   * @returns `true` if a record was found and dismissed.
   */
  dismissDispatch(dispatchId: string): boolean {
    return this.dispatches.dismissDispatch(dispatchId)
  }

  /**
   * Return newly arrived files detected in `<deskDir>/inbox/`.
   * @returns Snapshot of pending `InboxArrival` items.
   */
  getInboxArrivals(): readonly InboxArrival[] {
    return this.inboxWatcher.getNewArrivals()
  }

  /**
   * Return inbox files whose extension is not supported by the watcher.
   * @returns Up to 20 ignored file names for an explicit UI notice.
   */
  getIgnoredInboxFiles(): readonly string[] {
    return this.inboxWatcher.getIgnoredInboxFiles()
  }

  /** Immediately scan `<deskDir>/inbox/` for unprocessed file arrivals. */
  scanInboxNow(): void {
    this.inboxWatcher.scanNow(false)
  }

  /**
   * Find an inbox arrival entry by its ID or relative path.
   * @param idOrPath - Arrival ID or relative path under `inbox/`.
   * @returns Matching `InboxArrival` or `undefined`.
   */
  findInboxArrival(idOrPath: string): InboxArrival | undefined {
    return this.inboxWatcher.findArrival(idOrPath)
  }

  /**
   * Mark an inbox arrival as dismissed so it is no longer surfaced for dispatch.
   * @param idOrPath - Arrival ID or relative path under `inbox/`.
   * @returns `true` if the entry existed and was dismissed.
   */
  dismissInboxArrival(idOrPath: string): boolean {
    return this.inboxWatcher.dismiss(idOrPath)
  }

  /**
   * Mark an inbox arrival as dispatched into a workflow or matter.
   * @param idOrPath - Arrival ID or relative path under `inbox/`.
   * @returns `true` if the entry existed and was marked dispatched.
   */
  markInboxArrivalDispatched(idOrPath: string): boolean {
    return this.inboxWatcher.markDispatched(idOrPath)
  }

  /**
   * Synchronously claim an inbox arrival ID for exclusive dispatch/ingest handling (BUG-830).
   * @param id - Arrival identifier.
   * @returns `true` when claimed, or `false` if already in flight.
   */
  tryClaimInboxArrival(id: string): boolean {
    return this.inboxWatcher.tryClaimArrival(id)
  }

  /**
   * Release a previously claimed inbox arrival ID after handling finishes.
   * @param id - Arrival identifier.
   */
  releaseInboxArrival(id: string): void {
    this.inboxWatcher.releaseArrival(id)
  }

  /**
   * Return whether the active desk inbox watcher is running.
   * @returns `true` when inbox watching is active.
   */
  isInboxWatching(): boolean {
    return this.inboxWatcher.isWatching
  }

  /**
   * Record a user's answer to pending checklist items on a dedicated Matter.
   * @param input - Matter identifier plus optional item identifier and answer text.
   * @returns Updated `MatterRecord`.
   */
  answerMatterPendingItems(input: {
    readonly matterId: string
    readonly itemId?: string
    readonly answer?: string
  }): Promise<MatterRecord> {
    return this.matters.answerMatterPendingItems(input)
  }

  /**
   * Re-validate active Matters against deliverables and archive states on disk.
   * @returns Number of Matters updated during reconciliation.
   */
  /**
   * Reconcile active Matters against on-disk deliverable contracts and archive state.
   * @param options - Pass `{ strict: true }` to reload repaired disk state and throw 409 on corrupt ledgers.
   * @returns Number of Matter records updated.
   */
  reconcileActiveMatters(options?: { readonly strict?: boolean }): number {
    return this.matters.reconcileActiveMatters(options)
  }

  /**
   * Reconcile manifest seats against live DSH sessions and bind primary/seat roots.
   * @returns Promise settled once reconciliation finishes.
   */
  reconcileSeats(): Promise<void> {
    return this.seats.reconcileSeats()
  }

  /**
   * List all declarative Cabinet Routines stored in `<cabinetHome>/shared/routines.json`.
   * @returns Read-only snapshot of `RoutineSpec` items.
   */
  getRoutines(): readonly RoutineSpec[] {
    return this.routines.getRoutines()
  }

  /**
   * Return the first enabled `desk-inbox` routine, if configured.
   * @returns Matching `RoutineSpec` or `undefined`.
   */
  findEnabledInboxRoutine(): RoutineSpec | undefined {
    return this.routines.findEnabledInboxRoutine()
  }

  /**
   * Synchronize enabled schedule routines onto native DSH `ctx.schedule`.
   * @returns Map of per-routine sync errors keyed by routine ID.
   */
  syncRoutineSchedules(): Promise<ReadonlyMap<string, string>> {
    return this.routines.syncRoutineSchedules()
  }

  /**
   * Enable or pause a declarative Cabinet Routine by ID.
   * @param id - Routine identifier.
   * @param enabled - Desired enabled state.
   * @returns Updated `RoutineSpec`, or `undefined` if not found.
   */
  toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec | undefined> {
    return this.routines.toggleRoutine(id, enabled)
  }

  /**
   * Validate, save, and schedule a new declarative Cabinet Routine.
   * @param raw - Untrusted routine creation payload.
   * @returns Newly persisted `RoutineSpec`.
   */
  createRoutine(raw: unknown): Promise<RoutineSpec> {
    return this.routines.createRoutine(raw)
  }

  /**
   * Delete a declarative Cabinet Routine and remove its native DSH schedules.
   * @param id - Routine identifier.
   * @returns `true` if a routine was removed.
   */
  deleteRoutine(id: string): Promise<boolean> {
    return this.routines.deleteRoutine(id)
  }

  /**
   * Execute a declarative Cabinet Routine immediately (`runRoutineNow`).
   * @param queryOrId - Routine ID or search query.
   * @param triggerContext - Optional contextual prompt snippet passed to the routine run.
   * @param trigger - Optional trigger metadata (`kind` and `files`).
   * @returns Structured `RunRoutineResult`.
   */
  runRoutineNow(
    queryOrId: string,
    triggerContext?: string,
    trigger?: { readonly kind: RoutineTriggerKind; readonly files?: readonly string[] },
  ): Promise<RunRoutineResult> {
    return this.routines.runRoutineNow(queryOrId, triggerContext, trigger)
  }

  /**
   * Lazy-materialize (or reuse existing unarchived) native root session for an enabled seat.
   * @param seatId - Seat identifier.
   * @returns Bound root session ID.
   */
  ensureSeatSession(seatId: string): Promise<string> {
    return this.seats.ensureSeatSession(seatId)
  }

  /**
   * Create a new advisor seat under `'manifest:all'` with staged artifacts and rollback safety.
   * @param input - Seat creation parameters.
   * @returns Committed seat and updated manifest.
   */
  createSeat(input: CreateSeatInput): Promise<SeatMutationResult> {
    return this.seats.createSeat(input)
  }

  /**
   * Clone an existing advisor seat under `'manifest:all'`, dropping seat-private knowledge paths.
   * @param input - Seat clone parameters.
   * @returns Committed seat and updated manifest.
   */
  cloneSeat(input: CloneSeatInput): Promise<SeatMutationResult> {
    return this.seats.cloneSeat(input)
  }

  /**
   * Update an advisor seat under `'manifest:all'`, preserving tier/capability/rollback invariants.
   * @param input - Seat update parameters.
   * @returns Updated seat, manifest, and optional convergence/rotation metadata.
   */
  updateSeat(input: UpdateSeatInput): Promise<SeatUpdateResult> {
    return this.seats.updateSeat(input)
  }

  /**
   * Toggle an advisor seat's `disabled` flag under `'manifest:all'`.
   * @param input - Toggle parameters.
   * @returns Updated seat and manifest.
   */
  toggleSeatDisabled(input: ToggleSeatDisabledInput): Promise<SeatUpdateResult> {
    return this.seats.toggleSeatDisabled(input)
  }

  /**
   * Check whether a bound seat session currently has active turns or pending interactions.
   * @param seatId - Seat identifier.
   * @returns Busy status and optional machine-readable reason.
   */
  isSeatBusy(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    return this.seats.isSeatBusy(seatId)
  }

  /**
   * Align a bound seat's native session with its configured preset, rotating when non-blank.
   * @param seatId - Seat identifier.
   * @returns Rotation flag and optional `SeatRotationOutcome`.
   */
  syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    return this.seats.syncSeatPresetOrRotate(seatId)
  }

  /**
   * Re-sync a bound seat's live session reasoningEffort with its latest seat capabilities (BUG-446).
   * @param seatId - Seat identifier.
   */
  async syncSeatEffort(seatId: string): Promise<void> {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId === undefined || seat.disabled === true) return
    const live = this.ctx.agents.list().find(a => String(a.id) === seat.currentSessionId)
    if (live === undefined) return
    // BUG-827: a capability change that lands on a blank session must reach the already-bound
    // `agent/request` listener too — re-bind it so its closure observes the new `maxTokens`.
    const sid = String(live.id)
    this.effortDisposers.get(sid)?.()
    this.effortDisposers.delete(sid)
    this.bindPrimaryEffort(live, false)
    await this.syncAgentEffort(live)
  }

  private trackSeatAsync(label: string, work: Promise<void>): void {
    void work.catch((err: unknown) => {
      this.log.warn(`${label} failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  /**
   * Execute 6-step lossless session rotation onto a fresh native root session for `seatId`.
   * @param seatId - Seat identifier.
   * @param targetDeskDir - Optional replacement clean desk directory.
   * @returns Completed `SeatRotationOutcome`.
   */
  rotateSeat(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    return this.seats.rotateSeat(seatId, targetDeskDir)
  }

  /**
   * Relocate the cabinet clean desk directory and rotate active seats onto the new workspace.
   * @param newDeskDir - Destination directory path.
   * @returns List of `SeatRotationOutcome` results from relocated seats.
   */
  relocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    return this.seats.relocateDeskDir(newDeskDir)
  }

  /**
   * BUG-437: Return file-migration counts for the most recent `relocateDeskDir`.
   * @returns Counts of migrated and skipped files, or `undefined` if none occurred.
   */
  getLastDeskMigration(): { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined {
    return this.seats.getLastDeskMigration()
  }

  /**
   * Open or reuse a clean, isolated dedicated Matter root session (`一事一专会话`).
   * @param input - Matter creation parameters (`title`, `brief`, `originSessionId`, and optional dispatch hint).
   * @returns Opened or reused `MatterRecord` and `reused` indicator.
   */
  openMatter(input: {
    readonly title: string
    readonly brief: string
    readonly originSessionId: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly fromTool?: boolean
    readonly initialSeat?: string
    readonly initialTaskTitle?: string
    readonly contextFiles?: readonly string[]
    readonly signal?: AbortSignal
  }): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    return this.matters.openMatter(input)
  }

  /**
   * Pure gate for the model-facing `cabinet_open_matter` path (never used by the manual-create route).
   * @param input - Proposed title, optional continuation markers, and the calling session.
   * @returns `needsChoice` plus the comparable Matters when the caller must compare first.
   */
  wouldGateOpenMatter(input: {
    readonly title: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly originSessionId: string
  }): OpenMatterGateDecision {
    return this.matters.wouldGateOpenMatter(input)
  }

  /**
   * Archive a dedicated Matter, interrupting open dispatches and optionally archiving its native session.
   * @param matterId - Matter identifier.
   * @param opts - Optional flags controlling native workspace archive sync.
   * @returns Archived `MatterRecord`.
   */
  closeAndArchiveMatter(
    matterId: string,
    opts?: { readonly skipWorkspaceArchive?: boolean; readonly requireWorkspaceArchived?: boolean },
  ): Promise<MatterRecord> {
    return this.matters.closeAndArchiveMatter(matterId, opts)
  }

  /**
   * Reopen an archived Matter back into its active lifecycle state.
   * @param matterId - Matter identifier.
   * @param opts - Optional flags controlling native workspace unarchive sync.
   * @returns Reopened `MatterRecord`.
   */
  reopenMatter(matterId: string, opts?: { readonly skipWorkspaceUnarchive?: boolean }): Promise<MatterRecord> {
    return this.matters.reopenMatter(matterId, opts)
  }

  /**
   * Interrupt any active or waiting dispatches belonging to `matterId`.
   * @param matterId - Matter identifier.
   * @returns Number of open dispatches marked interrupted.
   */
  interruptOpenDispatchesForMatter(matterId: string): number {
    return this.dispatches.interruptOpenDispatchesForMatter(matterId)
  }

  // --- Agent busy checks, tool binding & preset enforcement ---

  private static isPassiveScheduleNotice(item: unknown): boolean {
    const msg = item as {
      readonly source?: { readonly kind?: unknown }
      readonly content?: readonly { readonly type?: unknown; readonly text?: unknown }[]
    }
    if (msg.source?.kind !== 'schedule') return false
    const first = msg.content?.[0]
    return first?.type === 'text' && typeof first.text === 'string' && first.text.startsWith('[SCHEDULE CHANGE]')
  }

  private recordPendingInteraction(sid: string, key: string, reason: string, pendingQuestion: boolean): void {
    const set = this.pendingInteractions.get(sid) ?? new Set<string>()
    set.add(key)
    this.pendingInteractions.set(sid, set)
    this.dispatches.handleAsyncWaitingApproval(sid, reason)
    if (pendingQuestion) this.matters.markMatterPendingQuestion(sid)
  }

  private resolveLiveBusyCandidate(sessionId: string):
    | { readonly kind: 'busy'; readonly result: { readonly busy: boolean; readonly reason?: string } }
    | { readonly kind: 'agent'; readonly agent: Agent | undefined } {
    const pending = this.pendingInteractions.get(sessionId)
    if (pending !== undefined && pending.size > 0) {
      return { kind: 'busy', result: { busy: true, reason: 'pending_user_interaction' } }
    }
    return { kind: 'agent', agent: this.ctx.agents.list().find(a => String(a.id) === sessionId) }
  }

  private isAgentBusy(sessionId: string): { readonly busy: boolean; readonly reason?: string } {
    const target = this.resolveLiveBusyCandidate(sessionId)
    if (target.kind === 'busy') return target.result
    const live = target.agent
    if (live === undefined) return { busy: false }
    if (live.status === 'running') return { busy: true, reason: 'running' }
    const hasActionableTurn = live.inbox.nextTurn.some(item => !CabinetRosterService.isPassiveScheduleNotice(item))
    const hasActionableStep = live.inbox.nextStep.some(item => !CabinetRosterService.isPassiveScheduleNotice(item))
    if (hasActionableTurn || hasActionableStep) {
      return { busy: true, reason: 'non_empty_inbox' }
    }
    return { busy: false }
  }

  private isSeatBusyWithUser(sessionId: string): { readonly busy: boolean; readonly reason?: string } {
    const target = this.resolveLiveBusyCandidate(sessionId)
    if (target.kind === 'busy') return target.result
    const live = target.agent
    if (live === undefined) return { busy: false }
    const turnSource = this.activeTurnSource.get(sessionId)
    if (live.status === 'running' && turnSource !== 'cabinet-consult') {
      return { busy: true, reason: turnSource === 'user' ? 'human_1v1_turn' : 'running' }
    }
    if (live.inbox.nextStep.some(item => !CabinetRosterService.isPassiveScheduleNotice(item))) {
      return { busy: true, reason: 'non_empty_step_inbox' }
    }
    if (live.inbox.nextTurn.length > 0) {
      const hasNonConsult = live.inbox.nextTurn.some((item) => {
        if (CabinetRosterService.isPassiveScheduleNotice(item)) return false
        const rec = item as { readonly source?: { readonly kind?: unknown } }
        return rec.source?.kind !== 'cabinet-consult'
      })
      if (hasNonConsult) return { busy: true, reason: 'non_empty_user_inbox' }
    }
    return { busy: false }
  }

  /**
   * Synchronize dispatch, open-matter, effort, and preset bindings across all live root sessions.
   * @param skipPresetSessionId - Optional session ID exempted from preset enforcement during live rotation.
   */
  syncDispatchTools(skipPresetSessionId?: string): void {
    const host = this.ctx.cabinetHost
    for (const agent of this.ctx.agents.list()) {
      const sid = String(agent.id)
      if (agent.session.header.origin === 'subagent') continue
      const seat = host.resolveEffectiveSeat(agent)
      const role = host.classifySessionRole(agent)
      const shouldHave = seat.canDispatch && seat.disabled !== true
      if (!shouldHave) {
        this.dispatchDisposers.get(sid)?.()
        this.dispatchDisposers.delete(sid)
      } else if (!this.dispatchDisposers.has(sid)) {
        this.bindDispatchTool(agent)
      }
      const shouldHaveOpenMatter = shouldHave && this.seats.isPrimarySeatId(seat.id) && role !== 'matter'
      if (!shouldHaveOpenMatter) {
        this.openMatterDisposers.get(sid)?.()
        this.openMatterDisposers.delete(sid)
      } else if (!this.openMatterDisposers.has(sid)) {
        this.bindOpenMatterTool(agent)
      }
      // BUG-829: the maxTokens listener belongs to any seat with a modelProfile override, not
      // only to the primary seat; `syncDispatchTools` runs on every seat update/rotate and used to
      // dispose the non-primary listener without ever re-binding it.
      if (this.resolveEffortProfileTarget(agent) !== undefined) {
        this.bindPrimaryEffort(agent)
      } else {
        this.effortDisposers.get(sid)?.()
        this.effortDisposers.delete(sid)
      }
      if (sid !== skipPresetSessionId) this.trackSeatAsync('enforceSeatPreset', this.enforceSeatPreset(agent))
    }
    this.brainHooks?.syncBrainTools?.()
  }

  private bindDispatchTool(agent: Agent): void {
    const sid = String(agent.id)
    if (this.dispatchDisposers.has(sid)) return
    if (agent.session.header.origin === 'subagent') return
    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true) return
    this.dispatchDisposers.set(sid, this.dispatches.createDispatchTool(agent, seat))
  }

  private bindOpenMatterTool(agent: Agent): void {
    const host: CabinetHostService = this.ctx.cabinetHost
    const sid = String(agent.id)
    if (this.openMatterDisposers.has(sid)) return
    if (agent.session.header.origin === 'subagent') return
    if (host.classifySessionRole(agent) === 'matter') return
    const seat = host.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true || !this.seats.isPrimarySeatId(seat.id)) return

    const dispose = agent.ctx.tools.register(defineTool({
      name: 'cabinet_open_matter',
      description: 'Open a clean, dedicated native Matter root session (一事一专会话) for one substantive or independent matter. Use whenever the principal gives 2+ unrelated matters in one turn or starts a multi-step/delegated matter so each matter has 100% isolated context, its own taint boundary, and independent specialist subagents. Before opening, compare with the existing Matters: pass `matterId` to continue the same Matter when the principal revises or adds to an existing plan, and `asNew: true` only after confirming this is a genuinely new Matter. When the call returns `needs_choice`, compare the candidate list, then continue with `matterId`, confirm `asNew: true`, or ask the principal exactly once with `ask_user_question`. Pass ONLY facts for this single matter in `brief` (Clean Handoff — never mix unrelated matters). After calling this tool, keep your Lobby reply concise (1-2 lines per matter pointing to the clickable Matter Card).',
      parameters: {
        title: { type: 'string', required: true, description: 'Short human-readable Chinese or English title for the Matter session (e.g. "家庭 Party 方案", "收购决策框架", "技术团队培训"). When continuing an existing Matter whose plan changed, pass the revised title.' },
        brief: { type: 'string', required: true, description: 'Clean, self-contained brief containing ONLY the principal\'s goal and constraints for THIS single matter.' },
        matterId: { type: 'string', description: 'Existing Matter id to continue (revision, addition, or renamed plan). An archived Matter within the last 30 days is reopened automatically. Never expose this id to the principal.' },
        asNew: { type: 'boolean', description: 'Set true only after comparing against the candidate list and confirming this is a genuinely new Matter (never a revision of an existing one).' },
        initialSeat: { type: 'string', description: 'Optional specialist seat id from your canConsult list to immediately dispatch inside the new Matter session (ignored when continuing an existing matter).' },
        initialTaskTitle: { type: 'string', description: 'Optional short task title for the initial specialist dispatch.' },
        contextFiles: {
          type: 'array',
          description: 'Optional workspace-relative file paths relevant ONLY to this matter.',
          items: { type: 'string' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            needsChoice: { type: 'boolean' },
            candidates: {
              type: 'array',
              description: 'Comparable existing Matters (id/title/status/updatedAt) when needsChoice is true.',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  matterId: { type: 'string', required: true },
                  title: { type: 'string', required: true },
                  status: { type: 'string', required: true },
                  updatedAt: { type: 'string', required: true },
                  archived: { type: 'boolean' },
                },
              },
            },
            matterId: { type: 'string' },
            title: { type: 'string' },
            sessionId: { type: 'string' },
            status: { type: 'string' },
            initialSeat: { type: 'string' },
            reused: { type: 'boolean' },
            summary: { type: 'string' },
            error: { type: 'string' },
          },
        },
        render: (_args, value) => {
          if (value.needsChoice === true) {
            const candidates = value.candidates ?? []
            const lines = candidates
              .map(c => `- ${c.matterId} | ${c.title} | ${c.status}${c.archived === true ? ' (archived ≤30d — will reopen)' : ''} | ${c.updatedAt}`)
              .join('\n')
            return [{
              type: 'text',
              text: `[cabinet_open_matter needs_choice | candidates=${candidates.length}]\n(Before opening a new Matter, compare the principal's request with the existing Matters below. If one is clearly the SAME Matter's revision or follow-up, call \`cabinet_open_matter\` again with that \`matterId\` (add the revised \`title\` when the current plan changed). If this is clearly a DIFFERENT new Matter, call again with \`asNew: true\`. If unsure, call native \`ask_user_question\` exactly once — recommended option first, wording like "改『<title>』现行方案 / 在原方案上补充 / 这是另一件新事" — then act on the answer. Never open a duplicate, and NEVER show these internal IDs to the principal.)\n${lines}`,
            }]
          }
          return [{
            type: 'text',
            text: value.ok
              ? value.reused === true
                ? `[cabinet_open_matter ok | reused=true | matterId=${value.matterId ?? ''} | sessionId=${value.sessionId ?? ''} | title=${value.title ?? ''}]\n(Forwarded the principal's follow-up directly into the existing Matter thread${_args.asNew === true ? ' because an existing Matter already uses this title — do not create a duplicate' : ''}. Write 1 quiet human line confirming the update was routed to this matter; if the title changed in the result, the Matter Card now shows the revised name. NEVER expose internal IDs.)`
                : `[cabinet_open_matter ok | matterId=${value.matterId ?? ''} | sessionId=${value.sessionId ?? ''} | title=${value.title ?? ''}${value.initialSeat ? ` | initialSeat=${value.initialSeat}` : ''}]\n(Dedicated Matter thread created & running in isolation. In your Lobby reply, write 1 concise line per matter and direct the principal to the clickable Matter Cards directly below your reply; state that full deliverables will stay inside each Matter thread and refresh the cards automatically—NEVER dump long reports back into the Lobby, and NEVER expose internal IDs like mtr-.../dsp-.../session-... to the principal; refer to matters by their human title only.)`
              : `[cabinet_open_matter error] ${value.error ?? 'failed'}`,
          }]
        },
      },
      timeoutMs: this.ctx.cabinetHost.resolveToolTimeoutMs('cabinet_open_matter', 60_000),
      execute: async ({ title, brief, matterId, asNew, initialSeat, initialTaskTitle, contextFiles }, exec) => {
        try {
          if (exec.signal.aborted) {
            return { ok: false, error: 'cabinet_open_matter aborted.' }
          }
          const gate = this.wouldGateOpenMatter({
            title,
            originSessionId: sid,
            ...(matterId !== undefined ? { matterId } : {}),
            ...(asNew !== undefined ? { asNew } : {}),
          })
          if (gate.needsChoice) {
            return {
              ok: true,
              needsChoice: true,
              candidates: [...gate.candidates],
            }
          }
          const { matter, reused } = await this.openMatter({
            title,
            brief,
            originSessionId: sid,
            fromTool: true,
            ...(matterId !== undefined ? { matterId } : {}),
            ...(asNew !== undefined ? { asNew } : {}),
            ...(initialSeat !== undefined ? { initialSeat } : {}),
            ...(initialTaskTitle !== undefined ? { initialTaskTitle } : {}),
            ...(contextFiles !== undefined ? { contextFiles } : {}),
            signal: exec.signal,
          })
          return {
            ok: true,
            matterId: matter.matterId,
            title: matter.title,
            sessionId: matter.sessionId,
            status: matter.status,
            ...(reused === true ? { reused: true } : {}),
            ...(initialSeat !== undefined && initialSeat.trim() !== '' ? { initialSeat: initialSeat.trim() } : {}),
            ...(matter.summary !== undefined ? { summary: matter.summary } : {}),
          }
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }
        }
      },
    }))
    this.openMatterDisposers.set(sid, dispose)
  }

  private resolveEffortProfileTarget(agent: Agent): {
    readonly seat: ReturnType<CabinetHostService['resolveEffectiveSeat']>
    readonly caps: ReturnType<typeof resolveEffectiveCapabilities>
    readonly isPrimary: boolean
  } | undefined {
    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (seat.disabled === true) return undefined
    const caps = resolveEffectiveCapabilities(seat)
    const isPrimary = this.seats.isPrimarySeatId(seat.id)
    const hasProfileOverride = caps.reasoningEffort !== 'inherit' || caps.maxTokens !== undefined
    if (!isPrimary && !hasProfileOverride) return undefined
    return { seat, caps, isPrimary }
  }

  private async syncAgentEffort(agent: Agent): Promise<void> {
    const sid = String(agent.id)
    if (agent.session.header.origin === 'subagent') return
    if (typeof agent.model.current !== 'function' || typeof agent.model.select !== 'function') return

    const target = this.resolveEffortProfileTarget(agent)
    if (target === undefined) return
    const { seat, caps, isPrimary } = target

    const current = agent.model.current()
    if (current === undefined) return
    const initialEffort = current.reasoningEffort
    const fromEffort = initialEffort !== undefined ? String(initialEffort) : undefined
    const recordOnce = (applied: boolean, toEffort: string | undefined, reason: string, fromOverride?: string): void => {
      const effectiveFrom = fromOverride ?? fromEffort
      const key = `${String(applied)}:${toEffort ?? ''}:${reason}`
      if (this.effortTraceKey.get(sid) === key) return
      this.effortTraceKey.set(sid, key)
      recordCabinetTrace(agent.session, 'plugin:cabinet/effort-override', {
        applied,
        seatId: seat.id,
        ...(effectiveFrom !== undefined ? { from: effectiveFrom } : {}),
        ...(toEffort !== undefined ? { to: toEffort } : {}),
        reason,
      }, { logger: this.log })
    }
    const applyDesiredEffort = async (
      desired: Exclude<SeatReasoningEffort, 'inherit'>,
      baseReason: string,
      isStillValid: () => boolean,
    ): Promise<void> => {
      const resolvedEffort = await resolveSupportedEffortForModel(
        this.ctx,
        current.provider,
        current.model,
        desired,
        this.log,
      )
      const latest = agent.model.current()
      // Abort if the model route, effort (e.g. manual max/off), or driving intent changed mid-await.
      if (
        latest === undefined
        || latest.provider !== current.provider
        || latest.model !== current.model
        || latest.reasoningEffort !== initialEffort
        || !isStillValid()
      ) {
        return
      }
      const latestFrom = latest.reasoningEffort !== undefined ? String(latest.reasoningEffort) : undefined
      if (resolvedEffort === undefined) {
        recordOnce(false, latestFrom, 'model_effort_unsupported', latestFrom)
        return
      }
      const reason = resolvedEffort === desired ? baseReason : `${baseReason}_fallback_${resolvedEffort}`
      const needsApply = latest.reasoningEffort !== ReasoningEffortId(resolvedEffort)
      recordOnce(needsApply, resolvedEffort, reason, latestFrom)
      if (needsApply) agent.model.select({ ...latest, reasoningEffort: ReasoningEffortId(resolvedEffort) })
    }
    if (current.reasoningEffort === ReasoningEffortId('off')) {
      recordOnce(false, fromEffort, 'model_off')
      return
    }
    const turnIntent = this.ctx.cabinetHost.getTurnIntent(sid)
    if (turnIntent.depthMode === 'deep') {
      const isAlreadyDeep = current.reasoningEffort === ReasoningEffortId('high') || current.reasoningEffort === ReasoningEffortId('max')
      if (isAlreadyDeep) {
        recordOnce(false, fromEffort ?? 'high', 'user_deep_mode')
        return
      }
      await applyDesiredEffort(
        'high',
        'user_deep_mode',
        () => this.ctx.cabinetHost.getTurnIntent(sid).depthMode === 'deep',
      )
      return
    }
    if (turnIntent.explicitDepth === true) {
      await applyDesiredEffort(
        'low',
        'user_quick_mode',
        () => {
          const ti = this.ctx.cabinetHost.getTurnIntent(sid)
          return ti.depthMode !== 'deep' && ti.explicitDepth === true
        },
      )
      return
    }
    const own = await agent.session.readEvents(agent.session.inheritedEventCount)
    // BUG-446: distinguish our own host-applied `model/selection` (immediately preceded by a matching
    // `plugin:cabinet/effort-override(applied: true, to)` trace) from genuine explicit user selection.
    let hasExplicitUserChoice = false
    let pendingHostAppliedTo: string | undefined
    for (const ev of own) {
      const rec = ev as {
        readonly type?: string
        readonly data?: {
          readonly reasoningEffort?: unknown
          readonly applied?: unknown
          readonly to?: unknown
        }
      }
      if (rec.type === 'plugin:cabinet/effort-override') {
        if (rec.data?.applied === true && typeof rec.data.to === 'string') {
          pendingHostAppliedTo = rec.data.to
        }
        continue
      }
      if (rec.type === 'model/selection' && typeof rec.data?.reasoningEffort === 'string' && rec.data.reasoningEffort.length > 0) {
        if (pendingHostAppliedTo !== undefined && rec.data.reasoningEffort === pendingHostAppliedTo) {
          pendingHostAppliedTo = undefined
        } else {
          hasExplicitUserChoice = true
        }
      }
    }
    if (hasExplicitUserChoice) {
      recordOnce(false, fromEffort, 'explicit_user_choice')
      return
    }
    if (caps.reasoningEffort === 'inherit') return
    const targetEffort = caps.reasoningEffort
    const baseReason = isPrimary && targetEffort === 'low' ? 'primary_default_low' : `seat_profile_${targetEffort}`
    await applyDesiredEffort(
      targetEffort,
      baseReason,
      () => {
        const ti = this.ctx.cabinetHost.getTurnIntent(sid)
        if (ti.depthMode === 'deep' || ti.explicitDepth === true) return false
        const curTarget = this.resolveEffortProfileTarget(agent)
        return curTarget !== undefined && curTarget.caps.reasoningEffort === targetEffort
      },
    )
  }

  private bindPrimaryEffort(agent: Agent, syncNow = true): void {
    const sid = String(agent.id)
    if (this.effortDisposers.has(sid)) return
    if (agent.session.header.origin === 'subagent') return

    const target = this.resolveEffortProfileTarget(agent)
    if (target === undefined) return
    const { caps } = target

    if (syncNow) this.trackSeatAsync('syncAgentEffort', this.syncAgentEffort(agent))

    const maxTokens = caps.maxTokens
    if (maxTokens === undefined || typeof agent.ctx.on !== 'function') return
    const dispose = agent.ctx.on('agent/request', async (_payload, next) => {
      const cfg = await next()
      return cfg.maxTokens === undefined ? { ...cfg, maxTokens } : cfg
    }, { prepend: true })
    this.effortDisposers.set(sid, dispose)
  }

  private async enforceSeatPreset(agent: Agent, observedPreset?: string): Promise<void> {
    if (agent.session.header.origin === 'subagent') return
    const sid = String(agent.id)
    const seat = this.ctx.cabinetHost.getManifest().seats.find(s => s.currentSessionId === sid)
    if (seat === undefined || seat.disabled === true) return
    const own = await agent.session.readEvents(agent.session.inheritedEventCount)
    if (own.some(e => (e as { type?: string }).type === 'turn/start')) return
    let loggedPreset: string | undefined
    for (const ev of own) {
      const rec = ev as { type?: string; data?: { agentPreset?: unknown } }
      if (rec.type === 'agent-preset/selected' && typeof rec.data?.agentPreset === 'string') loggedPreset = rec.data.agentPreset
    }
    const ap = getOptionalCtxService(this.ctx, 'agentPresets') as {
      presetForSession?: (s: unknown) => string | null
      select?: (a: Agent, p: string) => Promise<string>
    } | undefined
    const projPreset = typeof ap?.presetForSession === 'function' ? ap.presetForSession(agent.session) : null
    const current = observedPreset ?? loggedPreset ?? (typeof projPreset === 'string' ? projPreset : undefined) ?? agent.session.header.agentPreset
    if (typeof current !== 'string' || current === seat.preset) return
    if (typeof ap?.select === 'function') {
      void ap.select(agent, seat.preset).catch((err: unknown) => {
        this.log.warn(`failed to restore seat preset (${seat.id} -> ${seat.preset}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  }
}
