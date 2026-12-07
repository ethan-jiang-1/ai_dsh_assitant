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
  type SeatRotationOutcome,
} from 'cabinet-core'
import type { BrainHooksHandle } from './brain-hooks.ts'
import { DispatchCoordinator } from './dispatch-coordinator.ts'
import { DeskInboxWatcher, type InboxArrival } from './inbox-watcher.ts'
import { MatterCoordinator } from './matter-coordinator.ts'
import { cabinetLogger, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import {
  CabinetDomainError,
  DEFAULT_COALESCE_WINDOW_MS,
  DEFAULT_MAX_CONSECUTIVE_WAKES,
  TURN_INITIATING_SOURCES,
  extractAssistantText,
  isPendingQuestionCall,
} from './roster-shared.ts'
import { RoutineCoordinator } from './routine-coordinator.ts'
import { SeatLifecycleCoordinator } from './seat-lifecycle.ts'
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
      hasLiveDeliverables: (matter, extraDirs) => this.matters.hasLiveDeliverables(matter, extraDirs),
      syncMatterFromDispatch: (record, reply) =>{  this.matters.syncMatterFromDispatch(record, reply) },
    })

    if (typeof ctx.on === 'function') {
      ctx.on('domain/changed', (change) => {
        if (change.domain !== 'workspace' || change.table !== '' || change.operation !== 'put') return
        this.matters.onWorkspaceArchiveDomainChanged()
        void this.seats.healProtectedArchivedSeats()
      })
    }

    ctx.effect(() => this.ctx.cabinetHost.onTurnIntentChange((sid) => {
      const live = this.ctx.agents.get(SessionId(sid))
      if (live !== undefined) this.syncAgentEffort(live)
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
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`approval:${String(event.data.id)}`)
        this.pendingInteractions.set(sid, set)
        this.dispatches.handleAsyncWaitingApproval(sid, `approval_asked:${String(event.data.toolName)}`)
        return
      }

      if (event.type === 'approval/decided') {
        const rawOutcome = String(event.data.outcome)
        const outcome: 'approved' | 'rejected' = rawOutcome === 'allowed-once' ? 'approved' : 'rejected'
        this.pendingInteractions.get(sid)?.delete(`approval:${String(event.data.id)}`)
        this.dispatches.handleApprovalDecided(sid, outcome)
        return
      }

      if (isPendingQuestionCall(event)) {
        const callId = String((event.data as { callId?: unknown; id?: unknown }).callId ?? (event.data as { id?: unknown }).id ?? 'q')
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`question:${callId}`)
        this.pendingInteractions.set(sid, set)
        this.dispatches.handleAsyncWaitingApproval(sid, 'ask_user_question')
        this.matters.markMatterPendingQuestion(sid)
        return
      }

      if ((event as { type: string }).type === 'deliverables/presented') {
        this.matters.noteDeliverableArgs(sid, (event.data as { files?: unknown }).files)
        return
      }

      if (event.type === 'tool/call') {
        const observed = this.matters.noteDeliverableArgs(sid, (event.data as { arguments?: unknown }).arguments)
        this.dispatches.noteDispatchMilestone(sid, String((event.data as { name?: unknown }).name ?? ''), observed.length > 0)
        return
      }

      if (event.type === 'tool/result') {
        const callId = String(event.data.message.toolCallId)
        const pendingSet = this.pendingInteractions.get(sid)
        const errCode = (event.data as { readonly error?: { readonly code?: unknown } }).error?.code
        const isPendingTimed = pendingSet?.has(`question:${callId}`) === true
          && (isPendingQuestionResult(event.data.message.content) || errCode === 'TOOL_OUTCOME_UNKNOWN')
        this.dispatches.noteDispatchToolResult(sid, event.data.message)
        if (isPendingTimed) return
        pendingSet?.delete(`question:${callId}`)
        const hasRemainingQuestion = pendingSet !== undefined && [...pendingSet].some(k => k.startsWith('question:'))
        if (!hasRemainingQuestion) this.matters.clearMatterPendingQuestion(sid)
        this.dispatches.maybeResumeRunningAfterInteraction(sid, 'answered')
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
          const subId = String(ptc.subCallId ?? 'q')
          const set = this.pendingInteractions.get(sid) ?? new Set<string>()
          set.add(`question:${subId}`)
          this.pendingInteractions.set(sid, set)
          this.dispatches.handleAsyncWaitingApproval(sid, 'ask_user_question')
          this.matters.markMatterPendingQuestion(sid)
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
        this.dispatches.handleAsyncTurnEnd(sid)
        this.matters.handleMatterTurnEnd(sid)
        this.matters.clearLatestMatterReply(sid)
        return
      }

      if ((event as { type: string }).type === 'agent-preset/selected') {
        const selected = (event as { data?: { agentPreset?: unknown } }).data?.agentPreset
        const live = ctx.agents.list().find(a => String(a.id) === sid)
        if (live !== undefined && typeof selected === 'string') this.enforceSeatPreset(live, selected)
      }
    })

    this.syncDispatchTools()
    ctx.on('agent/created', ({ agent }) => {
      this.bindDispatchTool(agent)
      this.bindOpenMatterTool(agent)
      this.bindPrimaryEffort(agent)
      queueMicrotask(() => { this.enforceSeatPreset(agent) })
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
    })
    ctx.effect(() => () => {
      this.inboxWatcher.dispose()
      for (const dispose of this.dispatchDisposers.values()) dispose()
      this.dispatchDisposers.clear()
      for (const dispose of this.openMatterDisposers.values()) dispose()
      this.openMatterDisposers.clear()
      for (const dispose of this.effortDisposers.values()) dispose()
      this.effortDisposers.clear()
      this.dispatches.dispose()
      this.matters.dispose()
      this.routines.dispose()
      this.seats.dispose()
    }, 'cabinet-roster.dispatchTools')

    ctx.effect(() => {
      void this.reconcileSeats().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err)
        this.seats.setReconcileError(message)
        this.log.warn(`initial seat reconciliation failed: ${message}`)
      })
      return () => {}
    }, 'cabinet-roster.reconcile')
  }

  // --- Public facade delegations (100% API-compatible) ---

  getReconcileError(): string | undefined {
    return this.seats.getReconcileError()
  }

  getDispatches(): readonly DispatchRecord[] {
    return this.dispatches.getDispatches()
  }

  getActiveDispatches(): readonly DispatchRecord[] {
    return this.dispatches.getActiveDispatches()
  }

  dismissDispatch(dispatchId: string): boolean {
    return this.dispatches.dismissDispatch(dispatchId)
  }

  getInboxArrivals(): readonly InboxArrival[] {
    return this.inboxWatcher.getNewArrivals()
  }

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

  answerMatterPendingItems(input: {
    readonly matterId: string
    readonly itemId?: string
    readonly answer?: string
  }): Promise<MatterRecord> {
    return this.matters.answerMatterPendingItems(input)
  }

  reconcileActiveMatters(): number {
    return this.matters.reconcileActiveMatters()
  }

  reconcileSeats(): Promise<void> {
    return this.seats.reconcileSeats()
  }

  getRoutines(): readonly RoutineSpec[] {
    return this.routines.getRoutines()
  }

  findEnabledInboxRoutine(): RoutineSpec | undefined {
    return this.routines.findEnabledInboxRoutine()
  }

  syncRoutineSchedules(): Promise<ReadonlyMap<string, string>> {
    return this.routines.syncRoutineSchedules()
  }

  toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec | undefined> {
    return this.routines.toggleRoutine(id, enabled)
  }

  createRoutine(raw: unknown): Promise<RoutineSpec> {
    return this.routines.createRoutine(raw)
  }

  deleteRoutine(id: string): Promise<boolean> {
    return this.routines.deleteRoutine(id)
  }

  runRoutineNow(
    queryOrId: string,
    triggerContext?: string,
    trigger?: { readonly kind: RoutineTriggerKind; readonly files?: readonly string[] },
  ): Promise<{
    readonly routine: RoutineSpec
    readonly sessionId?: string
    readonly seatId: string
    readonly skipped?: boolean
    readonly notice?: string
  }> {
    return this.routines.runRoutineNow(queryOrId, triggerContext, trigger)
  }

  ensureSeatSession(seatId: string): Promise<string> {
    return this.seats.ensureSeatSession(seatId)
  }

  isSeatBusy(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    return this.seats.isSeatBusy(seatId)
  }

  syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    return this.seats.syncSeatPresetOrRotate(seatId)
  }

  /** Re-sync a bound seat's live session reasoningEffort with its latest seat capabilities (BUG-446). */
  syncSeatEffort(seatId: string): void {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId === undefined || seat.disabled === true) return
    const live = this.ctx.agents.list().find(a => String(a.id) === seat.currentSessionId)
    if (live !== undefined) this.syncAgentEffort(live)
  }

  rotateSeat(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    return this.seats.rotateSeat(seatId, targetDeskDir)
  }

  relocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    return this.seats.relocateDeskDir(newDeskDir)
  }

  /** BUG-437: file-migration counts for the most recent `relocateDeskDir`. */
  getLastDeskMigration(): { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined {
    return this.seats.getLastDeskMigration()
  }

  openMatter(input: {
    readonly title: string
    readonly brief: string
    readonly originSessionId: string
    readonly initialSeat?: string
    readonly initialTaskTitle?: string
    readonly contextFiles?: readonly string[]
  }): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    return this.matters.openMatter(input)
  }

  closeAndArchiveMatter(matterId: string, opts?: { readonly skipWorkspaceArchive?: boolean }): Promise<MatterRecord> {
    return this.matters.closeAndArchiveMatter(matterId, opts)
  }

  reopenMatter(matterId: string, opts?: { readonly skipWorkspaceUnarchive?: boolean }): Promise<MatterRecord> {
    return this.matters.reopenMatter(matterId, opts)
  }

  interruptOpenDispatchesForMatter(matterId: string): number {
    return this.dispatches.interruptOpenDispatchesForMatter(matterId)
  }

  // --- Agent busy checks, tool binding & preset enforcement ---

  private static isPassiveScheduleNotice(item: unknown): boolean {
    const msg = item as {
      readonly source?: { readonly kind?: unknown }
      readonly content?: readonly { readonly type?: unknown; readonly text?: unknown }[]
    }
    if (msg?.source?.kind !== 'schedule') return false
    const first = msg.content?.[0]
    return first?.type === 'text' && typeof first.text === 'string' && first.text.startsWith('[SCHEDULE CHANGE]')
  }

  private isAgentBusy(sessionId: string): { readonly busy: boolean; readonly reason?: string } {
    const pending = this.pendingInteractions.get(sessionId)
    if (pending !== undefined && pending.size > 0) {
      return { busy: true, reason: 'pending_user_interaction' }
    }
    const live = this.ctx.agents.list().find(a => String(a.id) === sessionId)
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
    if (live.inbox.nextStep.some(item => !CabinetRosterService.isPassiveScheduleNotice(item))) {
      return { busy: true, reason: 'non_empty_step_inbox' }
    }
    if (live.inbox.nextTurn.length > 0) {
      const hasNonConsult = live.inbox.nextTurn.some((item) => {
        if (CabinetRosterService.isPassiveScheduleNotice(item)) return false
        const rec = item as { readonly source?: { readonly kind?: unknown } }
        return rec?.source?.kind !== 'cabinet-consult'
      })
      if (hasNonConsult) return { busy: true, reason: 'non_empty_user_inbox' }
    }
    return { busy: false }
  }

  syncDispatchTools(skipPresetSessionId?: string): void {
    const host = this.ctx.cabinetHost
    for (const agent of this.ctx.agents.list()) {
      const sid = String(agent.id)
      if (agent.session?.header?.origin === 'subagent') continue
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
      if (this.seats.isPrimarySeatId(seat.id) && seat.disabled !== true) {
        this.bindPrimaryEffort(agent)
      } else {
        this.effortDisposers.get(sid)?.()
        this.effortDisposers.delete(sid)
      }
      if (sid !== skipPresetSessionId) this.enforceSeatPreset(agent)
    }
    this.brainHooks?.syncBrainTools?.()
  }

  private bindDispatchTool(agent: Agent): void {
    const sid = String(agent.id)
    if (this.dispatchDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return
    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true) return
    this.dispatchDisposers.set(sid, this.dispatches.createDispatchTool(agent, seat))
  }

  private bindOpenMatterTool(agent: Agent): void {
    const host: CabinetHostService = this.ctx.cabinetHost
    const sid = String(agent.id)
    if (this.openMatterDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return
    if (host.classifySessionRole(agent) === 'matter') return
    const seat = host.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true || !this.seats.isPrimarySeatId(seat.id)) return

    const dispose = agent.ctx.tools.register(defineTool({
      name: 'cabinet_open_matter',
      description: 'Open a clean, dedicated native Matter root session (一事一专会话) for one substantive or independent matter. Use whenever the principal gives 2+ unrelated matters in one turn or starts a multi-step/delegated matter so each matter has 100% isolated context, its own taint boundary, and independent specialist subagents. Pass ONLY facts for this single matter in `brief` (Clean Handoff — never mix unrelated matters). After calling this tool, keep your Lobby reply concise (1-2 lines per matter pointing to the clickable Matter Card).',
      parameters: {
        title: { type: 'string', required: true, description: 'Short human-readable Chinese or English title for the Matter session (e.g. "家庭 Party 方案", "收购决策框架", "技术团队培训").' },
        brief: { type: 'string', required: true, description: 'Clean, self-contained brief containing ONLY the principal\'s goal and constraints for THIS single matter.' },
        initialSeat: { type: 'string', description: 'Optional specialist seat id from your canConsult list to immediately dispatch inside the new Matter session.' },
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
        render: (_args, value) => [{
          type: 'text',
          text: value.ok
            ? value.reused === true
              ? `[cabinet_open_matter ok | reused=true | matterId=${value.matterId ?? ''} | sessionId=${value.sessionId ?? ''} | title=${value.title ?? ''}]\n(Forwarded the principal's follow-up directly into the existing active Matter thread. Write 1 quiet human line confirming the update was routed to this matter without opening a duplicate; NEVER expose internal IDs.)`
              : `[cabinet_open_matter ok | matterId=${value.matterId ?? ''} | sessionId=${value.sessionId ?? ''} | title=${value.title ?? ''}${value.initialSeat ? ` | initialSeat=${value.initialSeat}` : ''}]\n(Dedicated Matter thread created & running in isolation. In your Lobby reply, write 1 concise line per matter and direct the principal to the clickable Matter Cards directly below your reply; state that full deliverables will stay inside each Matter thread and refresh the cards automatically—NEVER dump long reports back into the Lobby, and NEVER expose internal IDs like mtr-.../dsp-.../session-... to the principal; refer to matters by their human title only.)`
            : `[cabinet_open_matter error] ${value.error ?? 'failed'}`,
        }],
      },
      execute: async ({ title, brief, initialSeat, initialTaskTitle, contextFiles }) => {
        try {
          const { matter, reused } = await this.openMatter({
            title,
            brief,
            originSessionId: sid,
            ...(initialSeat !== undefined ? { initialSeat } : {}),
            ...(initialTaskTitle !== undefined ? { initialTaskTitle } : {}),
            ...(contextFiles !== undefined ? { contextFiles } : {}),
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

  private syncAgentEffort(agent: Agent): void {
    const sid = String(agent.id)
    if (agent.session?.header?.origin === 'subagent') return
    if (typeof agent.model?.current !== 'function' || typeof agent.model?.select !== 'function') return

    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (seat.disabled === true) return
    const caps = resolveEffectiveCapabilities(seat)
    const isPrimary = this.seats.isPrimarySeatId(seat.id)
    const hasProfileOverride = caps.reasoningEffort !== 'inherit' || caps.maxTokens !== undefined
    if (!isPrimary && !hasProfileOverride) return

    const current = agent.model.current()
    if (current === undefined) return
    const fromEffort = current.reasoningEffort !== undefined ? String(current.reasoningEffort) : undefined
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
    if (current.reasoningEffort === ReasoningEffortId('off')) {
      recordOnce(false, fromEffort, 'model_off')
      return
    }
    const turnIntent = this.ctx.cabinetHost.getTurnIntent(sid)
    if (turnIntent.depthMode === 'deep') {
      const isAlreadyDeep = current.reasoningEffort === ReasoningEffortId('high') || current.reasoningEffort === ReasoningEffortId('max')
      recordOnce(!isAlreadyDeep, isAlreadyDeep ? (fromEffort ?? 'high') : 'high', 'user_deep_mode')
      if (!isAlreadyDeep) agent.model.select({ ...current, reasoningEffort: ReasoningEffortId('high') })
      return
    }
    if (turnIntent.explicitDepth === true) {
      const needsLower = current.reasoningEffort !== ReasoningEffortId('low')
      recordOnce(needsLower, 'low', 'user_quick_mode')
      if (needsLower) agent.model.select({ ...current, reasoningEffort: ReasoningEffortId('low') })
      return
    }
    const own = typeof agent.session?.ownEvents === 'function' ? agent.session.ownEvents() : []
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
        if (rec.data?.applied === true && typeof rec.data?.to === 'string') {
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
    const reason = isPrimary && targetEffort === 'low' ? 'primary_default_low' : `seat_profile_${targetEffort}`
    const needsApply = current.reasoningEffort !== ReasoningEffortId(targetEffort)
    recordOnce(needsApply, targetEffort, reason)
    if (needsApply) agent.model.select({ ...current, reasoningEffort: ReasoningEffortId(targetEffort) })
  }

  private bindPrimaryEffort(agent: Agent): void {
    const sid = String(agent.id)
    if (this.effortDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return

    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (seat.disabled === true) return
    const caps = resolveEffectiveCapabilities(seat)
    const isPrimary = this.seats.isPrimarySeatId(seat.id)
    const hasProfileOverride = caps.reasoningEffort !== 'inherit' || caps.maxTokens !== undefined
    if (!isPrimary && !hasProfileOverride) return

    this.syncAgentEffort(agent)

    const maxTokens = caps.maxTokens
    if (maxTokens === undefined || typeof agent.ctx?.on !== 'function') return
    const dispose = agent.ctx.on('agent/request', async (_payload, next) => {
      const cfg = await next()
      return cfg.maxTokens === undefined ? { ...cfg, maxTokens } : cfg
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
    const ap = this.ctx.get('agentPresets' as never) as {
      presetForSession?: (s: unknown) => string | null
      select?: (a: Agent, p: string) => Promise<string>
    } | undefined
    const projPreset = typeof ap?.presetForSession === 'function' ? ap.presetForSession(agent.session) : null
    const current = observedPreset ?? loggedPreset ?? (typeof projPreset === 'string' ? projPreset : undefined) ?? agent.session?.header?.agentPreset
    if (typeof current !== 'string' || current === seat.preset) return
    if (typeof ap?.select === 'function') {
      void ap.select(agent, seat.preset).catch((err: unknown) => {
        this.log.warn(`failed to restore seat preset (${seat.id} -> ${seat.preset}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  }
}
