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
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import { createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { ScheduleId, type ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-subagent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-workspace'
import {
  EXTERNAL_SEND_UNKNOWN_GUIDANCE,
  RevisionConflictError,
  appendDispatchStep,
  classifyDeliverableTexts,
  collectDeliverableDirs,
  DISPATCH_RESULT_SOURCE_KIND,
  ensureDeskBoundaryMarker,
  executeDeskRelocation,
  executeSeatRotation,
  extractPendingItems,
  findRoutineByQuery,
  isSubstantiveSummary,
  loadDispatchRecords,
  loadRoutines,
  markInterruptedDispatchesOnBoot,
  mergePendingItems,
  readDeliverableBundle,
  resolveCanonicalSync,
  resolveDeliveredStatus,
  resolvePrimarySeat,
  saveDispatchRecords,
  saveRoutines,
  summarizeDeliverableConclusion,
  summarizeMatterReply,
  toRoutineSchedulePayload,
  TURN_INITIATING_SOURCE_KINDS,
  validateDeskDir,
  wrapUntrustedExternalContent,
  type CabinetPresetId,
  type DeliverableContractState,
  type DispatchRecord,
  type MatterPendingItem,
  type MatterRecord,
  type MatterStatus,
  type RoutineSpec,
  type RoutineTriggerKind,
  type ScheduleRecordInput,
  type SeatRotationOutcome,
  type SeatSpec,
} from 'cabinet-core'
import type { BrainHooksHandle } from './brain-hooks.ts'
import { DeskInboxWatcher, inspectValidInboxFile, type InboxArrival } from './inbox-watcher.ts'
import { cabinetLogger, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import type { CabinetHostService } from './service.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    cabinetRoster: CabinetRosterService
  }
}

export class CabinetDomainError extends Error {
  readonly code: 'NOT_FOUND' | 'CONFLICT' | 'INVALID'
  readonly status: number

  constructor(code: 'NOT_FOUND' | 'CONFLICT' | 'INVALID', status: number, message: string) {
    super(message)
    this.name = 'CabinetDomainError'
    this.code = code
    this.status = status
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
  /** Settled approval verdict for a queued waiting notice that resumed before flushing (BUG-099/106). */
  readonly decisionOutcome?: 'approved' | 'rejected' | 'answered'
}

const DEFAULT_WAIT_TIMEOUT_MS = 90_000
const RELOCATE_CONSOLIDATE_TIMEOUT_MS = 8_000
const DEFAULT_COALESCE_WINDOW_MS = 1_500
const DEFAULT_MAX_CONSECUTIVE_WAKES = 3
const TURN_INITIATING_SOURCES = new Set(TURN_INITIATING_SOURCE_KINDS)
/** Timeline step for an interactive approval verdict that landed on a waiting dispatch (BUG-099). */
const APPROVAL_REJECTED_STEP = '审批被拒，按拒绝继续'
/** Timeline step for an auto-rejected ask on a no-approval (delegated subagent) dispatch (BUG-095). */
const NEVER_APPROVAL_REJECTED_STEP = '审批被拒，按拒绝继续（该席位无审批通道）'

function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Field-level equality for {@link CabinetRosterService.reconcileActiveMatters}: `updatedAt` is the
 * write itself, so it never counts as a change — otherwise every read would rewrite the file.
 */
function sameMatterState(a: MatterRecord, b: MatterRecord): boolean {
  return a.status === b.status
    && a.summary === b.summary
    && (a.pendingQuestion === true) === (b.pendingQuestion === true)
    && a.deliverableState === b.deliverableState
    && JSON.stringify(a.deliverableDirs) === JSON.stringify(b.deliverableDirs)
    && JSON.stringify(a.pendingItems ?? []) === JSON.stringify(b.pendingItems ?? [])
}

/** Milestone labels written onto a live dispatch's timeline (BUG-113), keyed by tool name. */
const DISPATCH_MILESTONE_LABELS: Readonly<Record<string, string>> = {
  web_search: '联网检索资料中',
  read_document: '读取外部资料中',
  cabinet_calc: '离线测算中',
  verify_deliverable: '交付核验中',
  present: '交付文件已声明',
}

function isPendingQuestionCall(event: { readonly type: string; readonly data?: unknown }): boolean {  if (event.type !== 'tool/call') return false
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
  private readonly openMatterDisposers = new Map<string, () => void>()
  private readonly effortDisposers = new Map<string, () => void>()
  private readonly rotatingSeats = new Set<string>()
  private readonly ensuringSeats = new Map<string, Promise<string>>()
  private routineSyncInFlight: Promise<ReadonlyMap<string, string>> | undefined
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly inboxWatcher: DeskInboxWatcher
  private readonly coalesceWindowMs: number
  private readonly maxConsecutiveWakes: number
  private readonly log: SubsystemLogger
  private readonly dispatchLog: SubsystemLogger
  private readonly inboxLog: SubsystemLogger
  private readonly effortTraceKey = new Map<string, string>()

  // V3 Async Dispatch Coordinator + V5 Matter/Subagent state
  private readonly dispatches = new Map<string, DispatchRecord>()
  private readonly asyncDispatchIds = new Set<string>()
  private readonly subagentActivationDispatchIds = new Set<string>()
  private readonly activeDispatchBySession = new Map<string, string>()
  private readonly latestReplyByDispatch = new Map<string, string>()
  private readonly latestMatterReply = new Map<string, string>()
  private readonly pendingSettlements = new Map<string, PendingSettlement[]>()
  private readonly coalesceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly consecutiveWakes = new Map<string, number>()
  /** Dispatches whose waiting notice already woke the caller once (per dispatch lifetime, BUG-106). */
  private readonly waitingNoticeSent = new Set<string>()
  /** BUG-109: desk-relative deliverable dirs observed from tool events, per seat/matter session. */
  private readonly sessionDeliverableDirs = new Map<string, string[]>()

  private reconcileInFlight: Promise<void> | undefined
  private relocateInFlight: Promise<readonly SeatRotationOutcome[]> | undefined
  private lastReconcileError: string | undefined
  private prevArchivedSids: Set<string>
  private disposed = false
  private readonly settlementFlushQueues = new Map<string, Promise<void>>()
  private readonly openingMatterLocks = new Map<string, Promise<unknown>>()
  private readonly activeWaitCleanups = new Set<() => void>()
  private readonly pendingMatterTurnSids = new Set<string>()
  private readonly pendingRoutineRunsBySession = new Map<string, Array<{ readonly runId: string; readonly routineId: string; readonly matchPrefix: string }>>()
  private readonly currentRoutineRunBySession = new Map<string, { readonly runId: string; readonly routineId: string }>()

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
    this.prevArchivedSids = new Set((ctx.workspaceRegistry?.archivedSessionIds ?? []).map(String))
    // BUG-224: keep matters.json synchronized when native workspace shortcuts/menus archive or unarchive a matter session.
    if (typeof ctx.on === 'function') {
      ctx.on('domain/changed', (change) => {
        if (change.domain !== 'workspace' || change.table !== '' || change.operation !== 'put') return
        const nextArchived = new Set((this.ctx.workspaceRegistry?.archivedSessionIds ?? []).map(String))
        for (const matter of this.ctx.cabinetHost.getMatters()) {
          if (matter.status !== 'archived' && nextArchived.has(matter.sessionId)) {
            void this.closeAndArchiveMatter(matter.matterId, { skipWorkspaceArchive: true }).catch((err: unknown) => {
              this.log.warn(`sync archive failed for matter=${matter.matterId}: ${err instanceof Error ? err.message : String(err)}`)
            })
          } else if (matter.status === 'archived' && this.prevArchivedSids.has(matter.sessionId) && !nextArchived.has(matter.sessionId)) {
            void this.reopenMatter(matter.matterId, { skipWorkspaceUnarchive: true }).catch((err: unknown) => {
              this.log.warn(`sync reopen failed for matter=${matter.matterId}: ${err instanceof Error ? err.message : String(err)}`)
            })
          }
        }
        this.prevArchivedSids = nextArchived
      })
    }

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
        // (`runtime-context`, `skill-catalog`, `time-context`, `agent-instructions`, `系统通知`).
        if (TURN_INITIATING_SOURCES.has(sourceKind)) {
          this.activeTurnSource.set(sid, sourceKind)
          this.latestMatterReply.delete(sid)
        }
        if (sourceKind === 'user') {
          // Human spoke directly -> reset auto-wake circuit breaker for this session
          this.consecutiveWakes.set(sid, 0)
          // BUG-382: attribute the turn to the exact queued routine run (never clobber concurrent runs
          // or settle a queued routine when an unrelated normal user turn ends).
          const pendingRuns = this.pendingRoutineRunsBySession.get(sid)
          if (pendingRuns !== undefined && pendingRuns.length > 0) {
            const msgText = extractAssistantText(event.data.content as never)
            const matchIdx = pendingRuns.findIndex(r => msgText.startsWith(r.matchPrefix))
            if (matchIdx !== -1) {
              const [matchedRun] = pendingRuns.splice(matchIdx, 1)
              if (pendingRuns.length === 0) this.pendingRoutineRunsBySession.delete(sid)
              if (matchedRun !== undefined) {
                this.currentRoutineRunBySession.set(sid, { runId: matchedRun.runId, routineId: matchedRun.routineId })
              }
            }
          }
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
        const text = extractAssistantText(event.data.message.content as never)
        if (text !== '') {
          const dispatchId = this.activeDispatchBySession.get(sid)
          if (dispatchId !== undefined) this.latestReplyByDispatch.set(dispatchId, text)
          if (ctx.cabinetHost.getMatterBySessionId(sid) !== undefined) {
            this.latestMatterReply.set(sid, text)
            this.touchMatterLastReply(sid)
          }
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
        const rawOutcome = String(event.data.outcome)
        const outcome: 'approved' | 'rejected' = rawOutcome === 'allowed-once' ? 'approved' : 'rejected'
        this.pendingInteractions.get(sid)?.delete(`approval:${String(event.data.id)}`)
        this.handleApprovalDecided(sid, outcome)
        return
      }

      if (isPendingQuestionCall(event)) {
        const callId = String((event.data as { callId?: unknown; id?: unknown }).callId ?? (event.data as { id?: unknown }).id ?? 'q')
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`question:${callId}`)
        this.pendingInteractions.set(sid, set)
        this.handleAsyncWaitingApproval(sid, 'ask_user_question')
        // BUG-097: a matter thread awaiting the principal's answer must read as
        //「待你回答」, never「已交付」.
        this.markMatterPendingQuestion(sid)
        return
      }

      if ((event as { type: string }).type === 'deliverables/presented') {
        // Appended by the native `present` tool; not part of the core union this build types against.
        this.noteDeliverableArgs(sid, (event.data as { files?: unknown }).files)
        return
      }

      if (event.type === 'tool/call') {
        // BUG-109: the real deliverable path lives in tool arguments, never in reply prose.
        const observed = this.noteDeliverableArgs(sid, (event.data as { arguments?: unknown }).arguments)
        // BUG-113: surface the running seat's milestones on the dispatch timeline.
        this.noteDispatchMilestone(sid, String((event.data as { name?: unknown }).name ?? ''), observed.length > 0)
        return
      }

      if (event.type === 'tool/result') {
        const callId = String(event.data.message.toolCallId)
        const pendingSet = this.pendingInteractions.get(sid)
        pendingSet?.delete(`question:${callId}`)
        // BUG-113: record the verification verdict with its real figure/citation counts.
        this.noteDispatchToolResult(sid, event.data.message)
        // BUG-275: only clear pendingQuestion once NO question:* interactions remain open.
        const hasRemainingQuestion = pendingSet !== undefined && [...pendingSet].some(k => k.startsWith('question:'))
        if (!hasRemainingQuestion) {
          this.clearMatterPendingQuestion(sid)
        }
        this.maybeResumeRunningAfterInteraction(sid, 'answered')
        return
      }

      if (event.type === 'turn/start') {
        this.latestMatterReply.delete(sid)
        return
      }

      if (event.type === 'turn/end') {
        this.activeTurnSource.delete(sid)
        this.pendingMatterTurnSids.delete(sid)
        const runningRoutine = this.currentRoutineRunBySession.get(sid)
        if (runningRoutine !== undefined) {
          this.currentRoutineRunBySession.delete(sid)
          const endReason = (event.data as { reason?: { kind?: string } } | undefined)?.reason?.kind
          const routineNow = this.getRoutines().find(r => r.id === runningRoutine.routineId)
          const nextStatus = endReason === 'error' || endReason === 'aborted' ? 'error' : 'ok'
          const baseSummary = routineNow?.lastSummary?.replace(/（执行中）$/u, '') ?? '例行任务执行'
          this.commitRoutineFields(runningRoutine.routineId, {
            lastStatus: nextStatus,
            lastSummary: nextStatus === 'ok' ? `${baseSummary}（已完成）` : `${baseSummary}（执行异常：${endReason}）`,
          })
        }
        this.handleAsyncTurnEnd(sid)
        this.handleMatterTurnEnd(sid)
        this.latestMatterReply.delete(sid)
        return
      }

      if ((event as { type: string }).type === 'agent-preset/selected') {
        const selected = (event as { data?: { agentPreset?: unknown } }).data?.agentPreset
        const live = ctx.agents.list().find(a => String(a.id) === sid)
        if (live !== undefined && typeof selected === 'string') this.enforceSeatPreset(live, selected)
      }
    })

    // Dynamically register `cabinet_ask` ONLY on seats declaring `canDispatch: true` (strict hop = 1),
    // `cabinet_open_matter` ONLY on primary / primary-topic (NEVER on matter sessions),
    // and bind default `reasoningEffort: 'low'` on the declarative primary seat.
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
      this.latestMatterReply.delete(sid)
    })
    ctx.effect(() => () => {
      this.disposed = true
      this.inboxWatcher.dispose()
      for (const dispose of this.dispatchDisposers.values()) dispose()
      this.dispatchDisposers.clear()
      for (const dispose of this.openMatterDisposers.values()) dispose()
      this.openMatterDisposers.clear()
      for (const dispose of this.effortDisposers.values()) dispose()
      this.effortDisposers.clear()
      for (const timer of this.coalesceTimers.values()) clearTimeout(timer)
      this.coalesceTimers.clear()
      for (const cleanup of [...this.activeWaitCleanups]) cleanup()
      this.activeWaitCleanups.clear()
      this.pendingSettlements.clear()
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

  private cleanupDispatchTracking(dispatchId: string, sessionId?: string): void {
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
    if (clearedSid !== undefined && !this.activeDispatchBySession.has(clearedSid)) {
      for (const rec of this.dispatches.values()) {
        if (rec.toSessionId === clearedSid && rec.dispatchId !== dispatchId && rec.status === 'queued') {
          const startedAt = nowIso()
          this.activeDispatchBySession.set(clearedSid, rec.dispatchId)
          this.activeTurnSource.set(clearedSid, 'cabinet-consult')
          this.dispatches.set(rec.dispatchId, { ...rec, status: 'running', startedAt })
          break
        }
      }
    }
  }

  /** Dismiss a settled or interrupted dispatch record from active display (BUG-274). */
  dismissDispatch(dispatchId: string): boolean {
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined) return false
    this.dispatches.delete(dispatchId)
    this.cleanupDispatchTracking(dispatchId, existing.toSessionId)
    for (const [fromSid, queue] of this.pendingSettlements) {
      const filtered = queue.filter(e => e.record.dispatchId !== dispatchId)
      if (filtered.length === 0) this.pendingSettlements.delete(fromSid)
      else if (filtered.length !== queue.length) this.pendingSettlements.set(fromSid, filtered)
    }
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

  private computeMatterStatus(matterId: string, fallback: MatterStatus): MatterStatus {
    const linked = [...this.dispatches.values()].filter(d => d.matterId === matterId)
    if (linked.some(d => d.status === 'waiting_approval')) return 'waiting_approval'
    if (linked.some(d => d.status === 'queued' || d.status === 'running')) return 'active'
    return fallback
  }

  /** Light "real deliverables" check: at least one non-dot file inside a declared desk-relative dir. */
  private dirHasFiles(dir: string): boolean {
    try {
      return readdirSync(dir).some(f => !f.startsWith('.'))
    } catch {
      return false
    }
  }

  private hasLiveDeliverables(matter: MatterRecord, extraDirs: readonly string[]): boolean {
    const dirs = extraDirs.length > 0 ? extraDirs : matter.deliverableDirs
    return dirs.some(d => this.dirHasFiles(join(this.ctx.cabinetHost.deskDir, d)))
  }

  /**
   * BUG-109: record deliverable directories observed from a tool event (`tool/call` arguments or
   * `deliverables/presented` files) and stamp the live dispatch / matter immediately, so the board
   * shows the bundle while the seat is still running instead of waiting for prose that names it.
   */
  private noteDeliverableArgs(sessionId: string, raw: unknown): readonly string[] {
    if (raw === undefined) return []
    let payload: unknown = raw
    if (typeof raw === 'string') {
      if (raw.trim() === '') return []
      try { payload = JSON.parse(raw) } catch { return [] }
    }
    const dirs = collectDeliverableDirs(payload, this.ctx.cabinetHost.deskDir)
    if (dirs.length === 0) return []
    const known = this.sessionDeliverableDirs.get(sessionId) ?? []
    const next = [...known]
    for (const dir of dirs) if (!next.includes(dir)) next.push(dir)
    if (next.length !== known.length) {
      this.sessionDeliverableDirs.set(sessionId, next.slice(-8))
      this.stampDeliverableDirs(sessionId, next)
    }
    return dirs
  }

  private stampDeliverableDirs(sessionId: string, dirs: readonly string[]): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    const existing = dispatchId !== undefined ? this.dispatches.get(dispatchId) : undefined
    const first = dirs[0]
    if (existing !== undefined && first !== undefined && (existing.deliverableDir === undefined || !dirs.includes(existing.deliverableDir))) {
      this.dispatches.set(existing.dispatchId, { ...existing, deliverableDir: first })
      this.persistDispatches()
    }
    const matter = this.ctx.cabinetHost.getMatterBySessionId(sessionId)
    if (matter === undefined || matter.status === 'archived') return
    const merged = [...matter.deliverableDirs]
    let changed = false
    for (const dir of dirs) if (!merged.includes(dir)) { merged.push(dir); changed = true }
    if (!changed) return
    this.ctx.cabinetHost.commitMatter({ ...matter, deliverableDirs: merged, updatedAt: nowIso() })
  }

  private observedDeliverableDirs(sessionId: string | undefined): readonly string[] {
    return sessionId === undefined ? [] : (this.sessionDeliverableDirs.get(sessionId) ?? [])
  }

  /**
   * Inspect the deliverable bundles on disk: self-declared contract state (BUG-109), README texts
   * for pending-item extraction (BUG-110), and the primary document for the conclusion summary (BUG-111).
   */
  /** Newest mtime among the deliverable files, used as the「answered after delivery」watermark. */
  private newestDeliverableMtime(dirs: readonly string[]): number | undefined {
    let newest: number | undefined
    for (const dir of dirs) {
      try {
        for (const name of readdirSync(join(this.ctx.cabinetHost.deskDir, dir))) {
          if (name.startsWith('.')) continue
          try {
            const stat = statSync(join(this.ctx.cabinetHost.deskDir, dir, name))
            if (!stat.isFile()) continue
            if (newest === undefined || stat.mtimeMs > newest) newest = stat.mtimeMs
          } catch { continue }
        }
      } catch { continue }
    }
    return newest
  }

  private inspectDeliverables(dirs: readonly string[]): {
    readonly state: DeliverableContractState | undefined
    readonly texts: readonly string[]
    readonly primary?: string
  } {
    const deskDir = this.ctx.cabinetHost.deskDir
    const texts: string[] = []
    let primary: string | undefined
    for (const dir of dirs) {
      const bundle = readDeliverableBundle(deskDir, dir)
      if (!bundle.ok) continue
      if (bundle.readmeContent !== undefined) texts.push(bundle.readmeContent)
      if (bundle.primaryContent !== bundle.readmeContent) {
        texts.push(bundle.primaryContent)
        if (primary === undefined) primary = bundle.primaryContent
      }
    }
    return {
      state: texts.length === 0 ? undefined : classifyDeliverableTexts(texts),
      texts,
      ...(primary !== undefined ? { primary } : {}),
    }
  }

  /**
   * BUG-113: write the running seat's real milestones onto the dispatch timeline so the Lobby and
   * the Handoff Rail show「检索中 / 测算中 / 成文落盘 / 核验通过」instead of one frozen line.
   */
  private noteDispatchMilestone(sessionId: string, toolName: string, touchedDeliverable: boolean): void {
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

  /** BUG-113: close the milestone with its real verdict (e.g. `verify_deliverable` figure count). */
  private noteDispatchToolResult(sessionId: string, message: unknown): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const record = this.dispatches.get(dispatchId)
    if (record === undefined || record.status === 'done' || record.status === 'error') return
    const payload = message as {
      readonly name?: unknown
      readonly isError?: unknown
      readonly content?: readonly { readonly type?: string; readonly text?: string }[]
    }
    if (payload.name !== 'verify_deliverable') return
    const text = Array.isArray(payload.content)
      ? payload.content.map(c => (c.type === 'text' && typeof c.text === 'string' ? c.text : '')).join('\n')
      : ''
    const failed = payload.isError === true
    let label = '交付核验通过'
    if (failed) {
      label = '交付核验未通过'
    } else {
      const figures = /figures=(\d+)/u.exec(text)?.[1]
      const citations = /citations=(\d+)/u.exec(text)?.[1]
      const detail = [
        figures !== undefined ? `${figures} 项金额` : undefined,
        citations !== undefined ? `${citations} 处引用` : undefined,
      ].filter((part): part is string => part !== undefined).join(' · ')
      if (detail !== '') label = `交付核验通过（${detail}）`
    }
    this.dispatches.set(dispatchId, { ...record, steps: appendDispatchStep(record, label, failed ? 'warn' : 'done', nowIso()) })
    this.persistDispatches()
  }

  /**
   * BUG-110: answer a matter's pending decisions from the Lobby without opening the thread.
   * With an `itemId` only that row resolves; without one, the whole list is acknowledged and the
   * seat is told to proceed on its recommended defaults. The reply lands as a normal user turn
   * in the matter session, so the specialist continues in-thread and the badge clears instantly.
   */
  async answerMatterPendingItems(input: {
    readonly matterId: string
    readonly itemId?: string
    readonly answer?: string
  }): Promise<MatterRecord> {
    const host = this.ctx.cabinetHost
    const matter = host.getMatterById(input.matterId)
    if (matter === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${input.matterId}`)
    if (matter.status === 'archived') {
      throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} is archived and cannot answer pending items.`)
    }
    const items = matter.pendingItems ?? []
    const target = input.itemId !== undefined ? items.find(item => item.id === input.itemId) : undefined
    if (input.itemId !== undefined && target === undefined) {
      throw new CabinetDomainError('NOT_FOUND', 404, `Pending item not found: ${input.itemId}`)
    }
    if (items.length === 0) {
      throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} has no pending items to answer.`)
    }
    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(matter.sessionId))
    if ('error' in resolved) {
      throw new CabinetDomainError('NOT_FOUND', 404, `Matter session unavailable: ${matter.sessionId}`)
    }
    const answer = input.answer?.trim() ?? ''
    const heading = target !== undefined
      ? `[专事待决项回复] ${target.label}`
      : '[专事待决项回复] 我确认下列待决项按你的建议默认方案全部推进，不需要再逐项等我拍板：'
    const lines = target !== undefined
      ? [heading, answer !== '' ? answer : '按你的建议默认方案处理，继续推进。']
      : [heading, ...items.map((item, index) => `${String(index + 1)}. ${item.label}`)]
    resolved.agent.followup(createUserMessage({
      content: [{ type: 'text', text: lines.join('\n') }],
      source: { kind: 'user' },
    }))
    // BUG-160: the agent lookup awaited — commit onto the CURRENT record, not the pre-await copy,
    // or a concurrent turn-end silently loses both answers.
    const latest = host.getMatterById(input.matterId) ?? matter
    const itemsNow = latest.pendingItems ?? []
    const remaining = target !== undefined ? itemsNow.filter(item => item.id !== input.itemId) : []
    const now = nowIso()
    const next: MatterRecord = {
      ...latest,
      updatedAt: now,
      pendingAnsweredAt: now,
      pendingItems: remaining,
      pendingQuestion: remaining.length > 0,
      status: remaining.length === 0 && latest.status === 'pending_confirm' ? 'turned' : latest.status,
    }
    return host.commitMatter(next)
  }

  /**
   * Summary overwrite gate (BUG-103 + BUG-111): for matters with deliverables the candidate
   * prefers the sentence naming the deliverable, and a deliverable README conclusion always
   * outranks thread chatter. A substantive existing summary is never replaced by a
   * non-substantive reply (the「分两处看，我说明白：」class of fragment).
   */
  private matterSummaryCandidate(
    current: MatterRecord,
    reply: string | undefined,
    hasDeliverables: boolean,
    conclusion?: string,
  ): string | undefined {
    const existing = current.summary
    // BUG-111: the deliverable's own conclusion IS the matter's answer — thread chatter, meta
    // Q&A and half-sentence fragments never replace it once the bundle states one.
    if (conclusion !== undefined) return conclusion
    if (reply === undefined) return existing
    let candidate: string | undefined
    if (hasDeliverables) {
      const line = reply.split(/\r?\n/u).find(l => /deliverables\//u.test(l))
      if (line !== undefined) candidate = summarizeMatterReply(line)
    }
    if (candidate === undefined) candidate = summarizeMatterReply(reply)
    if (candidate === undefined) return existing
    if (existing !== undefined && !isSubstantiveSummary(candidate)) return existing
    return candidate
  }

  /** Union desk-relative deliverable dirs, bounded and de-duplicated (BUG-109). */
  private mergeDeliverableDirs(base: readonly string[], extra: readonly string[]): readonly string[] {
    const out = [...base]
    for (const dir of extra) if (dir !== '' && !out.includes(dir)) out.push(dir)
    return out
  }

  /** Last-resort prose fallback for a reply that names `deliverables/<slug>` literally (BUG-109). */
  private proseDeliverableDirs(reply: string): readonly string[] {
    return [...reply.matchAll(/(deliverables\/[a-zA-Z0-9._-]+)/gu)].map(match => match[1]!).slice(0, 4)
  }

  /** BUG-378: shared pendingItems extraction honoring `pendingAnsweredAt >= newestDeliverableAt`. */
  private resolveMatterPendingItems(
    current: MatterRecord,
    deliverableDirs: readonly string[],
    inspected: { readonly texts: readonly string[] } | undefined,
    reply: string | undefined,
    clearAll: boolean,
  ): readonly MatterPendingItem[] {
    if (clearAll) return []
    const newestDeliverableAt = this.newestDeliverableMtime(deliverableDirs)
    const answeredStamp = current.pendingAnsweredAt
    const answeredSinceDelivery = answeredStamp !== undefined
      && newestDeliverableAt !== undefined
      && Date.parse(answeredStamp) >= newestDeliverableAt
    const deliverableTexts = answeredSinceDelivery ? [] : (inspected?.texts ?? [])
    return mergePendingItems(current.pendingItems, extractPendingItems([...deliverableTexts, reply]), false)
  }

  private syncMatterFromDispatch(record: DispatchRecord, reply?: string): void {
    if (record.matterId === undefined) return
    const host = this.ctx.cabinetHost
    const current = host.getMatterById(record.matterId)
    if (current === undefined || current.status === 'archived') return
    const linkedDispatchIds = current.linkedDispatchIds.includes(record.dispatchId)
      ? current.linkedDispatchIds
      : [...current.linkedDispatchIds, record.dispatchId]
    const deliverableDirs = this.mergeDeliverableDirs(current.deliverableDirs, [
      ...(record.deliverableDir !== undefined ? [record.deliverableDir] : []),
      ...this.observedDeliverableDirs(record.childSessionId),
      ...this.observedDeliverableDirs(record.toSessionId),
    ])
    const hasDeliverables = this.hasLiveDeliverables(current, deliverableDirs)
    const inspected = hasDeliverables ? this.inspectDeliverables(deliverableDirs) : undefined
    // BUG-098 + BUG-109 + BUG-377: finished/error dispatch never leaves a deliverable-free matter stuck `active`.
    const effectiveState = inspected?.state ?? (!hasDeliverables ? current.deliverableState : undefined)
    const fallback: MatterStatus = record.status === 'done'
      ? resolveDeliveredStatus(hasDeliverables, effectiveState, current.status)
      : record.status === 'waiting_approval'
        ? 'waiting_approval'
        : record.status === 'error'
          ? resolveDeliveredStatus(hasDeliverables, effectiveState, current.status === 'active' ? 'turned' : current.status)
          : 'active'
    const status = this.computeMatterStatus(current.matterId, fallback)
    const conclusion = inspected?.primary !== undefined ? summarizeDeliverableConclusion(inspected.primary) : undefined
    const summary = this.matterSummaryCandidate(current, reply, hasDeliverables, conclusion)
    const pendingItems = this.resolveMatterPendingItems(
      current,
      deliverableDirs,
      inspected,
      reply,
      inspected?.state === 'confirmed' || status === 'delivered',
    )
    host.commitMatter({
      ...current,
      status,
      updatedAt: nowIso(),
      linkedDispatchIds,
      deliverableDirs,
      ...(inspected?.state !== undefined ? { deliverableState: inspected.state } : {}),
      pendingItems,
      ...(pendingItems.length > 0 ? { pendingQuestion: true } : {}),
      ...(summary !== undefined ? { summary } : {}),
    })
  }

  private handleMatterTurnEnd(sessionId: string): void {
    const host = this.ctx.cabinetHost
    const current = host.getMatterBySessionId(sessionId)
    if (current === undefined || current.status === 'archived') return
    const reply = this.latestMatterReply.get(sessionId)
    const deliverableDirs = this.mergeDeliverableDirs(current.deliverableDirs, [
      ...this.observedDeliverableDirs(sessionId),
      ...(reply !== undefined ? this.proseDeliverableDirs(reply) : []),
    ])
    const hasDeliverables = this.hasLiveDeliverables(current, deliverableDirs)
    const inspected = hasDeliverables ? this.inspectDeliverables(deliverableDirs) : undefined
    // BUG-098 + BUG-109: a plain conversational turn never means delivered.
    const status = this.computeMatterStatus(current.matterId, resolveDeliveredStatus(hasDeliverables, inspected?.state ?? (!hasDeliverables ? current.deliverableState : undefined), current.status))
    const conclusion = inspected?.primary !== undefined ? summarizeDeliverableConclusion(inspected.primary) : undefined
    const summary = this.matterSummaryCandidate(current, reply, hasDeliverables, conclusion)
    const pendingItems = this.resolveMatterPendingItems(
      current,
      deliverableDirs,
      inspected,
      reply,
      status === 'delivered',
    )
    host.commitMatter({
      ...current,
      status,
      updatedAt: nowIso(),
      deliverableDirs,
      ...(inspected?.state !== undefined ? { deliverableState: inspected.state } : {}),
      pendingItems,
      // BUG-110: a turn end never erases items the principal still has to decide.
      pendingQuestion: pendingItems.length > 0 ? true : false,
      ...(summary !== undefined ? { summary } : {}),
    })
  }

  /**
   * BUG-125: a persisted matter keeps whatever its last live turn wrote. After an upgrade — or a
   * hand edit of a deliverable README — the record can still say `delivered` while the bundle's own
   * contract says draft / for review, and a directory reported by a dispatch never reaches the
   * matter. Re-derive status, deliverable dirs, contract state and pending decisions for every
   * unarchived matter from what is actually on disk.
   *
   * Idempotent by construction: only real field changes are committed, archived matters are never
   * inspected, and the dir set is the union of declared dirs + dispatch-reported dirs — never a
   * guess from a similar-looking directory name.
   * @returns the number of matters whose record changed (0 = nothing to do).
   */
  reconcileActiveMatters(): number {
    const host = this.ctx.cabinetHost
    const archivedSessionIds = new Set((this.ctx.workspaceRegistry?.archivedSessionIds ?? []).map(String))
    let changed = 0
    for (const current of host.getMatters()) {
      if (current.status === 'archived') continue
      if (archivedSessionIds.has(current.sessionId)) {
        this.interruptOpenDispatchesForMatter(current.matterId)
        host.commitMatter({ ...current, archivedFromStatus: current.status, status: 'archived', updatedAt: nowIso() })
        changed += 1
        continue
      }
      try {
        const dispatchDirs = [...this.dispatches.values()]
          .filter(rec => rec.matterId === current.matterId && rec.deliverableDir !== undefined)
          .map(rec => rec.deliverableDir)
          .filter((dir): dir is string => typeof dir === 'string' && dir !== '')
        const deliverableDirs = this.mergeDeliverableDirs(current.deliverableDirs, [
          ...dispatchDirs,
          ...this.observedDeliverableDirs(current.sessionId),
        ])
        const hasDeliverables = this.hasLiveDeliverables(current, deliverableDirs)
        const inspected = hasDeliverables ? this.inspectDeliverables(deliverableDirs) : undefined
        // BUG-159: a freshly opened/reused active matter or a reply-only `pending_confirm` matter keeps
        // its live status; never flip `'active'` to `'delivered'` while an agent turn or followup is in flight (BUG-245).
        const turnInFlight = current.status === 'active'
          && (this.pendingMatterTurnSids.has(current.sessionId) || this.isAgentBusy(current.sessionId).busy)
        const effectiveState = inspected?.state ?? (!hasDeliverables ? current.deliverableState : undefined)
        const derived = resolveDeliveredStatus(hasDeliverables, effectiveState, current.status)
        const status = this.computeMatterStatus(
          current.matterId,
          (turnInFlight && derived !== 'pending_confirm')
            || (!hasDeliverables && (current.status === 'active' || current.status === 'pending_confirm'))
            ? current.status
            : derived,
        )
        const conclusion = inspected?.primary !== undefined ? summarizeDeliverableConclusion(inspected.primary) : undefined
        const summary = this.matterSummaryCandidate(current, undefined, hasDeliverables, conclusion)
        // BUG-159 + BUG-185 + BUG-280 + BUG-378: reuse shared pendingItems resolver honoring `pendingAnsweredAt`.
        const contractConfirmed = inspected?.state === 'confirmed' || status === 'delivered'
        const pendingItems = !hasDeliverables && !contractConfirmed
          ? (current.pendingItems ?? [])
          : this.resolveMatterPendingItems(current, deliverableDirs, inspected, undefined, contractConfirmed)
        const { deliverableState: _previousState, summary: _previousSummary, ...base } = current
        // A bundle header (`> 版本 v1.0 · 状态：draft`) is not a summary; when the record only ever
        // captured one, drop it rather than keep a metadata fragment on the board.
        const repairedSummary = conclusion === undefined && /^>\s*/u.test(current.summary ?? '') ? undefined : summary
        const next: MatterRecord = {
          ...base,
          status,
          deliverableDirs,
          ...(inspected?.state !== undefined ? { deliverableState: inspected.state } : {}),
          pendingItems,
          // A pending `ask_user_question` is not cleared by a re-read while unconfirmed; confirmed
          // delivery with zero remaining pendingItems clears stale pendingQuestion.
          pendingQuestion: (contractConfirmed ? false : current.pendingQuestion === true) || pendingItems.length > 0,
          ...(repairedSummary !== undefined ? { summary: repairedSummary } : {}),
        }
        if (sameMatterState(current, next)) continue
        host.commitMatter({ ...next, updatedAt: nowIso() })
        changed += 1
      } catch (err) {
        this.log.warn(`matter rehydrate failed id=${current.matterId}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    return changed
  }

  /** BUG-097: stamp `lastReplyAt` so the Lobby can badge unread matter replies. */
  private touchMatterLastReply(sessionId: string): void {
    const host = this.ctx.cabinetHost
    const current = host.getMatterBySessionId(sessionId)
    if (current === undefined || current.status === 'archived') return
    const now = nowIso()
    if (current.lastReplyAt === now) return
    host.commitMatter({ ...current, lastReplyAt: now, updatedAt: now })
  }

  /** BUG-097: a pending `ask_user_question` in a matter thread reads as「待你回答」. */
  private markMatterPendingQuestion(sessionId: string): void {
    const host = this.ctx.cabinetHost
    const current = host.getMatterBySessionId(sessionId)
    if (current === undefined || current.status === 'archived') return
    if (current.pendingQuestion === true) return
    host.commitMatter({ ...current, status: 'turned', updatedAt: nowIso(), pendingQuestion: true })
  }

  /** BUG-097: the pending question was answered (its tool result landed). */
  private clearMatterPendingQuestion(sessionId: string): void {
    const host = this.ctx.cabinetHost
    const current = host.getMatterBySessionId(sessionId)
    if (current === undefined || current.pendingQuestion !== true) return
    host.commitMatter({ ...current, updatedAt: nowIso(), pendingQuestion: false })
  }

  /** Delegated subagent dispatches can never receive a human approval (upstream pins `approvalPolicy: 'never'`). */
  private isNeverApprovalDispatch(record: DispatchRecord): boolean {
    return record.executionMode === 'subagent'
  }

  private handleAsyncWaitingApproval(sessionId: string, reason: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const isTracked = this.asyncDispatchIds.has(dispatchId) || this.subagentActivationDispatchIds.has(dispatchId)
    if (!isTracked) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined || existing.status === 'waiting_approval') return
    // BUG-095: delegated subagents are hard-pinned `approvalPolicy: 'never'` upstream, so an
    // `approval/asked` auto-rejects within milliseconds and NO human can ever approve it.
    // Escalating to `waiting_approval` would broadcast a fake "go click approve" errand to the
    // principal. Genuine human interactions (`ask_user_question`) still escalate — the
    // principal CAN answer those in the split pane.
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
    // Notify caller immediately (bypass coalesce delay) so user sees the pending specialist approval
    // right away — but at most ONCE per dispatch lifetime: a second `approval/asked` on the same
    // dispatch (e.g. write then edit) must not stack duplicate "go approve" errands (BUG-106).
    if (!this.waitingNoticeSent.has(dispatchId)) {
      this.enqueueSettlement(updated, '', true)
    }
  }

  /** Consume the `approval/decided` outcome: never-approval dispatches record the verdict silently (BUG-095/099). */
  private handleApprovalDecided(sessionId: string, outcome: 'approved' | 'rejected'): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined) return
    if (existing.status === 'waiting_approval') {
      this.maybeResumeRunningAfterInteraction(sessionId, outcome)
      return
    }
    if (outcome === 'rejected' && this.isNeverApprovalDispatch(existing)) {
      // The ask auto-rejected upstream; coalesce identical consecutive verdicts onto ONE
      // timeline step so a burst of denied writes does not spam the Handoff Rail (BUG-106).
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

  private maybeResumeRunningAfterInteraction(
    sessionId: string,
    resolution: 'approved' | 'rejected' | 'answered',
  ): void {
    const remaining = this.pendingInteractions.get(sessionId)
    if (remaining !== undefined && remaining.size > 0) return
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    const existing = this.dispatches.get(dispatchId)
    if (existing === undefined || existing.status !== 'waiting_approval') return
    // BUG-099: the resume step must tell the truth about the verdict — the old copy was
    // hardcoded to「审批通过，继续执行」even when the audit trail said `denied`.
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
    // A queued waiting notice may still be inside the coalesce window: retarget it so the
    // flushed text reflects the verdict instead of the stale "waiting" copy (BUG-106).
    this.retargetQueuedSettlement(resumed, resolution === 'answered' ? 'answered' : resolution)
  }

  /** Retarget (at most) one queued settlement for `record.dispatchId` to the post-decision state. */
  private retargetQueuedSettlement(record: DispatchRecord, decisionOutcome: 'approved' | 'rejected' | 'answered'): void {
    for (const [fromSid, queue] of this.pendingSettlements) {
      const idx = queue.findIndex(e => e.record.dispatchId === record.dispatchId)
      if (idx === -1) continue
      const entry = queue[idx]!
      this.pendingSettlements.set(fromSid, queue.map((e, i) => (
        i === idx
          ? { record, reply: entry.reply, ...(entry.preset !== undefined ? { preset: entry.preset } : {}), decisionOutcome }
          : e
      )))
      return
    }
  }

  private settleAsyncDispatch(dispatchId: string, sessionId: string, rawReply: string, errorReason?: string): void {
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

    const targetSeat = this.ctx.cabinetHost.getSeatById(existing.toSeatId)
    const now = nowIso()
    const reply = rawReply.trim() || '(completed with no text output)'
    // BUG-109: the directory comes from observed tool events first; prose is the last resort.
    const deliverableDir = this.observedDeliverableDirs(existing.childSessionId)[0]
      ?? this.observedDeliverableDirs(existing.toSessionId)[0]
      ?? /(deliverables\/[a-zA-Z0-9._-]+)/u.exec(reply)?.[1]
    const tainted = targetSeat?.preset === 'cabinet-external' || this.ctx.cabinetHost.taint.effective(sessionId).untrustedInput
    const isErr = errorReason !== undefined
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

    // Propagate Lite-IFC taint onto caller session ONLY BEFORE notifying caller (NEVER contaminates other matters or Lobby!)
    this.propagateDispatchResultTaint(updated.fromSessionId, targetSeat, updated.dispatchId, sessionId)
    this.enqueueSettlement(updated, reply, false, targetSeat?.preset)
  }

  private handleAsyncTurnEnd(sessionId: string): void {
    const dispatchId = this.activeDispatchBySession.get(sessionId)
    if (dispatchId === undefined) return
    // Spawned startActivation runs settle through `activation.result.then(...)` so we don't double-settle here.
    if (this.subagentActivationDispatchIds.has(dispatchId)) return
    if (!this.asyncDispatchIds.has(dispatchId)) return
    this.activeDispatchBySession.delete(sessionId)
    const reply = this.latestReplyByDispatch.get(dispatchId) ?? '(completed with no text output)'
    this.settleAsyncDispatch(dispatchId, sessionId, reply)
  }

  private propagateDispatchResultTaint(
    callerSessionId: string,
    targetSeat: SeatSpec | undefined,
    dispatchId: string,
    targetSessionId?: string,
  ): void {
    if (targetSeat === undefined) return
    // BUG-180: check runtime taint on the target session (a `cabinet-general` specialist such as
    // `secretary` may read confidential data or call external MCP tools during its turn).
    // Do NOT pass parentChainOf(targetSessionId) here to avoid echoing caller's own taint back.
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
    // BUG-106: at most ONE queued notice per dispatch — a fresh entry for the same
    // dispatchId replaces the stale one instead of stacking duplicate wakeups.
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
    const prev = this.settlementFlushQueues.get(fromSessionId) ?? Promise.resolve()
    const run = prev.catch(() => undefined).then(() => this.runFlushSettlements(fromSessionId))
    const tracked = run.then(() => undefined, () => undefined)
    this.settlementFlushQueues.set(fromSessionId, tracked)
    void tracked.finally(() => {
      if (this.settlementFlushQueues.get(fromSessionId) === tracked) {
        this.settlementFlushQueues.delete(fromSessionId)
      }
    })
    return run
  }

  private isSessionArchived(sessionId: string): boolean {
    const archivedIds = this.ctx.workspaceRegistry?.archivedSessionIds ?? []
    return archivedIds.some(id => String(id) === sessionId)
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
      const first = activeBatch[0]!.record
      recordCabinetTrace(this.liveSessionOf(fromSessionId), 'plugin:cabinet/dispatch', {
        phase: 'circuit_break',
        dispatchId: first.dispatchId,
        fromSeatId: first.fromSeatId,
        toSeatId: first.toSeatId,
        batchSize: activeBatch.length,
        reason: `maxConsecutiveWakes=${this.maxConsecutiveWakes}`,
      }, { logger: this.dispatchLog })
      const remaining = rawQueue.filter(e => !batchIds.has(e.record.dispatchId))
      if (remaining.length === 0) this.pendingSettlements.delete(fromSessionId)
      else this.pendingSettlements.set(fromSessionId, remaining)
      return
    }

    // Safe cold wake via sessionController.resolveAgent (B1/B2 — NEVER ctx.agents.resume())
    // Do NOT splice pendingSettlements until resolveAgent returns so concurrent retargetQueuedSettlement
    // updates are preserved cleanly (BUG-268).
    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(fromSessionId))
    if (this.disposed) return
    const matterAfter = this.ctx.cabinetHost.getMatterBySessionId(fromSessionId)
    if (matterAfter?.status === 'archived' || this.isSessionArchived(fromSessionId)) {
      this.pendingSettlements.delete(fromSessionId)
      return
    }

    const latestQueue = this.pendingSettlements.get(fromSessionId) ?? []
    const batch = latestQueue.filter(e => batchIds.has(e.record.dispatchId))
    const remaining = latestQueue.filter(e => !batchIds.has(e.record.dispatchId))
    if (remaining.length === 0) this.pendingSettlements.delete(fromSessionId)
    else this.pendingSettlements.set(fromSessionId, remaining)

    if ('error' in resolved) {
      this.dispatchLog.warn(
        `could not wake caller session ${fromSessionId} for dispatch callback: ${resolved.error.message}`,
      )
      return
    }

    const sections: string[] = []
    const deliveredBatch: PendingSettlement[] = []
    for (const item of batch) {
      const { record, reply, preset, decisionOutcome } = item
      const live = this.dispatches.get(record.dispatchId) ?? record
      if (live.status === 'interrupted') continue
      if (live.status === 'waiting_approval') {
        deliveredBatch.push(item)
        sections.push(
          `[${live.dispatchId}] ${live.toDisplayName} 在处理「${live.title}」时暂停，正在等待主人审批/确认（${live.reason ?? 'approval'}）。请简短提醒主人前往「${live.toDisplayName}」会话（侧栏橙点或幕僚室）确认，切勿重新派单。`,
        )
        continue
      }
      if (live.status === 'error') {
        deliveredBatch.push(item)
        sections.push(
          `[${live.dispatchId}] ${live.toDisplayName} 在处理「${live.title}」时执行失败（${live.reason ?? 'error'}）：\n${reply}`,
        )
        continue
      }
      if (live.status === 'running') {
        if (decisionOutcome === undefined) continue
        deliveredBatch.push(item)
        const verdict = decisionOutcome === 'approved'
          ? '审批通过'
          : decisionOutcome === 'rejected' ? '审批被拒，专席按拒绝继续' : '问题已答复'
        sections.push(
          `[${live.dispatchId}] ${live.toDisplayName} 的${decisionOutcome === 'answered' ? '提问' : '审批'}已有结果（${verdict}），继续执行中，完成后自动回传，请勿重新派单。`,
        )
        continue
      }
      deliveredBatch.push(item)
      const body = preset === 'cabinet-external' || live.taintProvenance === 'web-tainted'
        ? wrapUntrustedExternalContent(`${live.toSeatId}:${live.dispatchId}`, reply)
        : reply
      sections.push(`[${live.dispatchId}] ${live.toDisplayName}（${preset ?? 'specialist'}）已完成「${live.title}」:\n${body}`)
    }
    if (sections.length === 0) return

    this.consecutiveWakes.set(fromSessionId, wakes + 1)
    const hasWaiting = deliveredBatch.some(b => (this.dispatches.get(b.record.dispatchId) ?? b.record).status === 'waiting_approval')
    const hasError = deliveredBatch.some(b => (this.dispatches.get(b.record.dispatchId) ?? b.record).status === 'error')
    const summaryTitles = deliveredBatch.map(b => b.record.title).join(' / ')
    const summary = hasWaiting
      ? `后台幕僚需要主人确认: ${summaryTitles}`
      : hasError
        ? `后台幕僚执行失败: ${summaryTitles}`
        : `后台幕僚完成 ${deliveredBatch.length} 项任务: ${summaryTitles}`

    const envelope = [
      '[CABINET_DISPATCH_RESULT]',
      sections.join('\n\n'),
      '（请用中文向主人清晰转述以上幕僚结果与待办；除非主人明确要求，请勿再次派单。）',
    ].join('\n\n')

    resolved.agent.followup(createUserMessage({
      content: [{ type: 'text', text: envelope }],
      source: {
        kind: DISPATCH_RESULT_SOURCE_KIND,
        form: 'notice',
        summary: summary.slice(0, 120),
        dispatchIds: deliveredBatch.map(b => b.record.dispatchId),
      },
    }))
    const first = deliveredBatch[0]!.record
    recordCabinetTrace(resolved.agent.session, 'plugin:cabinet/dispatch', {
      phase: 'wakeup',
      dispatchId: first.dispatchId,
      fromSeatId: first.fromSeatId,
      toSeatId: first.toSeatId,
      batchSize: deliveredBatch.length,
      mode: 'async',
    }, { logger: this.dispatchLog })
    for (const { record } of deliveredBatch) {
      if ((this.dispatches.get(record.dispatchId) ?? record).status === 'waiting_approval') {
        this.waitingNoticeSent.add(record.dispatchId)
      }
    }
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
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')

    const primarySeat = resolvePrimarySeat(manifest)
    let changed = false
    const updatedSeats: SeatSpec[] = []
    const createdBindings = new Map<string, string>()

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
      createdBindings.set(seat.id, sid)
      changed = true
    }

    // BUG-160: commit onto the latest manifest and retry on a concurrent edit instead of writing a
    // stale snapshot over a seat the API just changed.
    if (changed) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        manifest = host.getManifest()
        const seats = manifest.seats.map(seat => {
          const sid = createdBindings.get(seat.id)
          return sid !== undefined && seat.currentSessionId === undefined ? { ...seat, currentSessionId: sid } : seat
        })
        try {
          manifest = host.commitManifest({ ...manifest, deskDir: host.deskDir, seats }, manifest.revision)
          break
        } catch (err) {
          if (err instanceof RevisionConflictError && attempt < 3) continue
          throw err
        }
      }
    }
    await this.pruneStaleCabinetWorkspaces(String(ws.id))
    this.syncDispatchTools()
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed: ${err instanceof Error ? err.message : String(err)}`)
    })
    try {
      this.reconcileActiveMatters()
    } catch (err) {
      this.log.warn(`reconcileActiveMatters failed: ${err instanceof Error ? err.message : String(err)}`)
    }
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

  /**
   * V4-S3: Project enabled `schedule` routines onto native DSH `ctx.schedule` on the primary seat.
   * Single-flight with one queued rerun (BUG-160): two concurrent callers used to read the same
   * empty schedule list, create duplicates, then overwrite each other's `routines.json`.
   */
  async syncRoutineSchedules(): Promise<ReadonlyMap<string, string>> {
    if (this.routineSyncInFlight !== undefined) {
      await this.routineSyncInFlight.catch(() => {})
      if (this.routineSyncInFlight !== undefined) return this.routineSyncInFlight
    }
    const run = this.runSyncRoutineSchedules().finally(() => {
      if (this.routineSyncInFlight === run) this.routineSyncInFlight = undefined
    })
    this.routineSyncInFlight = run
    return run
  }

  private async runSyncRoutineSchedules(): Promise<ReadonlyMap<string, string>> {
    const syncErrors = new Map<string, string>()
    const host = this.ctx.cabinetHost
    const manifest = host.getManifest()
    const primary = resolvePrimarySeat(manifest)
    if (primary?.currentSessionId === undefined) return syncErrors
    const schedSvc = this.ctx.get('schedule') as unknown as {
      list?: (req: { sessionId: ReturnType<typeof SessionId> }) => Promise<readonly {
        id: unknown
        title?: string
        prompt?: string
        kind?: string
        time?: string
        weekdays?: readonly number[]
        expression?: string
        timeZone?: string
      }[]>
      create?: (sid: ReturnType<typeof SessionId>, payload: ScheduleCreateRequest) => Promise<{ id: unknown }>
      delete?: (req: { sessionId: ReturnType<typeof SessionId>; id: ReturnType<typeof ScheduleId> }) => Promise<unknown>
    } | undefined
    if (typeof schedSvc?.list !== 'function' || typeof schedSvc?.create !== 'function') return syncErrors

    const routines = this.getRoutines()
    const seatSessions = new Set<string>()
    // BUG-380: also scan disabled seats' currentSessionId so toggling a seat off cleans its native schedules.
    for (const s of manifest.seats) {
      if (s.currentSessionId !== undefined) seatSessions.add(s.currentSessionId)
    }
    // BUG-247: even when routines.length === 0, clean up any orphaned `[Routine] ` schedules on seat sessions.
    const existingBySession = new Map<string, readonly {
      id: unknown; title?: string; prompt?: string; kind?: string; time?: string; weekdays?: readonly number[]; expression?: string; timeZone?: string
    }[]>()
    for (const sid of seatSessions) {
      existingBySession.set(sid, await schedSvc.list({ sessionId: SessionId(sid) }).catch(() => []))
    }

    const scheduleMatchesSpec = (
      row: { title?: string; prompt?: string; kind?: string; time?: string; weekdays?: readonly number[]; expression?: string; timeZone?: string },
      r: RoutineSpec,
    ): boolean => {
      const sched = r.schedule
      if (sched === undefined) return false
      if (row.prompt !== undefined && row.prompt !== r.prompt) return false
      if (row.kind !== undefined && row.kind !== sched.kind) return false
      if (sched.kind === 'daily' || sched.kind === 'weekly') {
        const expectedTime = sched.time ?? ''
        const norm = (t: string): string => t.replace(/\.000$/u, '').replace(/^([01]\d|2[0-3]):([0-5]\d)$/u, '$1:$2:00')
        const normRowTime = row.time !== undefined && row.time !== '' ? norm(row.time) : ''
        const normExpTime = expectedTime !== '' ? norm(expectedTime) : ''
        if (normRowTime !== '' && normRowTime !== normExpTime) return false
      }
      if (sched.kind === 'weekly') {
        const a = [...(row.weekdays ?? [])].sort((x, y) => x - y).join(',')
        const b = [...(sched.weekdays ?? [])].sort((x, y) => x - y).join(',')
        if (row.weekdays !== undefined && a !== b) return false
      }
      if (sched.kind === 'cron' && row.expression !== undefined && row.expression !== sched.expression) return false
      return true
    }

    let dirty = false
    const next: RoutineSpec[] = []
    const claimedRowIdsBySession = new Map<string, Set<string>>()

    for (const r of routines) {
      if (r.trigger !== 'schedule') {
        next.push(r)
        continue
      }
      const assignedSeat = r.seatId !== undefined ? manifest.seats.find(s => s.id === r.seatId) : undefined
      // BUG-380: if a routine explicitly targets a disabled seat, pause its native schedule instead of falling back to primary.
      const targetSeat = assignedSeat !== undefined
        ? (assignedSeat.disabled === true ? undefined : assignedSeat)
        : primary
      let targetSid = targetSeat?.currentSessionId
      if (r.enabled && targetSeat !== undefined && targetSid === undefined) {
        try {
          targetSid = await this.ensureSeatSession(targetSeat.id)
          if (!existingBySession.has(targetSid)) {
            existingBySession.set(targetSid, await schedSvc.list({ sessionId: SessionId(targetSid) }).catch(() => []))
          }
        } catch {
          targetSid = primary.currentSessionId
        }
      }
      const expectedTitle = `[Routine] ${r.title}`
      const targetRows = targetSid !== undefined ? (existingBySession.get(targetSid) ?? []) : []
      const matched = targetRows.find(row => (r.scheduleId && String(row.id) === r.scheduleId) || row.title === expectedTitle)

      if (r.enabled && targetSid !== undefined) {
        // Delete mismatched seat rows or stale spec rows
        for (const [otherSid, otherRows] of existingBySession) {
          for (const row of otherRows) {
            if (otherSid !== targetSid && (String(row.id) === r.scheduleId || row.title === expectedTitle)) {
              if (typeof schedSvc.delete === 'function') {
                await schedSvc.delete({ sessionId: SessionId(otherSid), id: ScheduleId(String(row.id)) }).catch(() => {})
              }
            }
          }
        }
        if (matched !== undefined && scheduleMatchesSpec(matched, r)) {
          const mid = String(matched.id)
          const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
          claimed.add(mid)
          claimedRowIdsBySession.set(targetSid, claimed)
          if (r.scheduleId !== mid) {
            next.push({ ...r, scheduleId: mid })
            dirty = true
          } else {
            next.push(r)
          }
        } else {
          if (matched !== undefined && typeof schedSvc.delete === 'function') {
            await schedSvc.delete({ sessionId: SessionId(targetSid), id: ScheduleId(String(matched.id)) }).catch(() => {})
          }
          const payload = toRoutineSchedulePayload(r)
          if (payload !== undefined) {
            try {
              const created = await schedSvc.create(SessionId(targetSid), payload as unknown as ScheduleCreateRequest)
              const cid = String(created.id)
              const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
              claimed.add(cid)
              claimedRowIdsBySession.set(targetSid, claimed)
              next.push({ ...r, scheduleId: cid })
              dirty = true
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              syncErrors.set(r.id, msg)
              this.log.warn(`routine schedule create failed id=${r.id}: ${msg}`)
              next.push(r)
            }
          } else {
            syncErrors.set(r.id, 'Invalid routine schedule configuration.')
            next.push(r)
          }
        }
      } else {
        for (const [sid, rows] of existingBySession) {
          for (const row of rows) {
            if ((r.scheduleId !== undefined && String(row.id) === r.scheduleId) || row.title === expectedTitle) {
              if (typeof schedSvc.delete === 'function') {
                await schedSvc.delete({ sessionId: SessionId(sid), id: ScheduleId(String(row.id)) }).catch(() => {})
              }
            }
          }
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

    // Prune any orphaned [Routine] schedule rows whose routine was deleted or changed trigger (BUG-247)
    if (typeof schedSvc.delete === 'function') {
      for (const [sid, rows] of existingBySession) {
        const claimed = claimedRowIdsBySession.get(sid) ?? new Set<string>()
        for (const row of rows) {
          const rid = String(row.id)
          if (typeof row.title === 'string' && row.title.startsWith('[Routine] ') && !claimed.has(rid)) {
            await schedSvc.delete({ sessionId: SessionId(sid), id: ScheduleId(rid) }).catch(() => {})
          }
        }
      }
    }

    if (!dirty || routines.length === 0) return syncErrors
    const latest = this.getRoutines()
    const merged = latest.map(routine => {
      const projected = next.find(entry => entry.id === routine.id)
      if (projected === undefined) return routine
      if (projected.scheduleId === undefined) {
        const { scheduleId: _dropped, ...rest } = routine
        return rest
      }
      return routine.scheduleId === projected.scheduleId ? routine : { ...routine, scheduleId: projected.scheduleId }
    })
    saveRoutines(host.dataDir, merged)
    return syncErrors
  }

  /** Apply one routine's field patch onto the latest `routines.json` (BUG-160 lost-update fix). */
  private commitRoutineFields(id: string, patch: Partial<RoutineSpec>): RoutineSpec | undefined {
    const latest = this.getRoutines()
    if (!latest.some(routine => routine.id === id)) return undefined
    const next = latest.map(routine => (routine.id === id ? { ...routine, ...patch } : routine))
    saveRoutines(this.ctx.cabinetHost.dataDir, next)
    return next.find(routine => routine.id === id)
  }

  /** V4-S3: Toggle a routine on/off and sync with native DSH `ctx.schedule` (rolling back on failure, BUG-379). */
  async toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec | undefined> {
    const host = this.ctx.cabinetHost
    const list = this.getRoutines()
    const prev = list.find(r => r.id === id)
    if (prev === undefined) return undefined
    const updated = list.map(r => (r.id === id ? { ...r, enabled } : r))
    saveRoutines(host.dataDir, updated)
    let errors: ReadonlyMap<string, string>
    try {
      errors = await this.syncRoutineSchedules()
    } catch (err) {
      this.commitRoutineFields(id, { enabled: prev.enabled, ...(prev.scheduleId !== undefined ? { scheduleId: prev.scheduleId } : {}) })
      throw new CabinetDomainError('INVALID', 422, err instanceof Error ? err.message : String(err))
    }
    const latest = this.getRoutines().find(r => r.id === id)
    const assignedDisabled = latest?.seatId !== undefined && host.getSeatById(latest.seatId)?.disabled === true
    if (enabled && (errors.has(id) || (latest?.trigger === 'schedule' && !assignedDisabled && latest.scheduleId === undefined))) {
      const reason = errors.get(id) ?? 'Failed to register routine in native ScheduleService.'
      this.commitRoutineFields(id, { enabled: false })
      const rolled = this.getRoutines().map((r) => {
        if (r.id !== id) return r
        const { scheduleId: _drop, ...rest } = r
        return { ...rest, enabled: prev.enabled, ...(prev.scheduleId !== undefined ? { scheduleId: prev.scheduleId } : {}) }
      })
      saveRoutines(host.dataDir, rolled)
      throw new CabinetDomainError('INVALID', 422, `无法同步例程「${prev.title}」到底层定时服务：${reason}`)
    }
    return latest
  }

  /** Files currently sitting in `<deskDir>/inbox/` (BUG-114: never wake a seat for an empty inbox). */
  private deskInboxFiles(): readonly string[] {
    try {
      const root = join(this.ctx.cabinetHost.deskDir, 'inbox')
      return readdirSync(root).filter(name => inspectValidInboxFile(root, name).ok).slice(0, 8)
    } catch {
      return []
    }
  }

  /** V4-S3: Immediately execute a routine (UI `▶ 立即试跑` or `/routine <id>`). */
  async runRoutineNow(
    queryOrId: string,
    triggerContext?: string,
    trigger?: { readonly kind: RoutineTriggerKind; readonly files?: readonly string[] },
  ): Promise<{
    readonly routine: RoutineSpec
    readonly sessionId?: string
    readonly seatId: string
    /** True when nothing was dispatched because there was nothing to do (BUG-114). */
    readonly skipped?: boolean
    readonly notice?: string
  }> {
    const host = this.ctx.cabinetHost
    const list = this.getRoutines()
    const routine = findRoutineByQuery(list, queryOrId)
    if (routine === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Routine not found: ${queryOrId}`)

    const manifest = host.getManifest()
    const primary = resolvePrimarySeat(manifest)
    const explicitSeat = routine.seatId !== undefined ? manifest.seats.find(s => s.id === routine.seatId && s.disabled !== true) : undefined
    const targetSeat = explicitSeat ?? primary
    if (targetSeat === undefined) throw new Error('No enabled seat available to run routine.')
    const now = nowIso()
    const triggerKind: RoutineTriggerKind = trigger?.kind ?? 'manual'

    // BUG-114: an inbox-driven routine with an empty inbox explains itself instead of spinning up
    // a seat that can only answer「就绪，无待核数据」.
    if (routine.trigger === 'desk-inbox') {
      const files = trigger?.files ?? this.deskInboxFiles()
      if (files.length === 0) {
        const reason = '手动试跑（收件箱当前为空）'
        const committed = this.commitRoutineFields(routine.id, { lastRunAt: now, lastStatus: 'ok', lastSummary: reason, lastTrigger: { kind: triggerKind, reason, at: now } }) ?? routine
        return {
          routine: committed,
          seatId: targetSeat.id,
          skipped: true,
          notice: `收件箱当前为空，未唤醒${targetSeat.displayName}。`,
        }
      }
    }

    const targetSid = await this.ensureSeatSession(targetSeat.id)
    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(targetSid))
    if ('error' in resolved) {
      throw new Error(`Could not resolve target seat session (${targetSeat.id}): ${String((resolved.error as { message?: string }).message ?? resolved.error)}`)
    }

    const matchPrefix = `[Routine: ${routine.title}]`
    const promptLines = [
      matchPrefix,
      routine.prompt,
      ...(triggerContext ? [`补充触发上下文：${triggerContext}`] : []),
    ]
    const pendingRuns = this.pendingRoutineRunsBySession.get(targetSid) ?? []
    pendingRuns.push({ runId: randomUUID().slice(0, 8), routineId: routine.id, matchPrefix })
    this.pendingRoutineRunsBySession.set(targetSid, pendingRuns)
    resolved.agent.followup(createUserMessage({
      content: [{ type: 'text', text: promptLines.join('\n') }],
      source: { kind: 'user' },
    }))

    // BUG-114 & BUG-257: persist real execution state ('running' until turn/end lands) rather than fake synchronous 'ok'.
    const inboxFiles = routine.trigger === 'desk-inbox' ? (trigger?.files ?? this.deskInboxFiles()) : []
    const reason = triggerKind === 'schedule'
      ? `定时命中（${routine.triggerLabel}）`
      : routine.trigger === 'desk-inbox'
        ? `收到 inbox/${(inboxFiles.length > 0 ? inboxFiles : ['新文件']).slice(0, 3).join('、')}`
        : `手动试跑（本来触发方式：${routine.triggerLabel}）`
    const summary = `${reason} · 已派发至 ${targetSeat.displayName}（执行中）`
    const committed = this.commitRoutineFields(routine.id, {
      lastRunAt: now,
      lastStatus: 'running',
      lastSummary: summary,
      lastTrigger: { kind: triggerKind, reason, at: now, ...(inboxFiles.length > 0 ? { files: inboxFiles } : {}) },
    }) ?? routine
    return {
      routine: committed,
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
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')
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
    const cabinetWorkspaces = wsReg.list().filter(w => w.title === '私人幕僚台' || w.title === '高管幕僚台')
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
    // BUG-138: a desk relocation rewrites every seat binding; rotating one seat underneath it
    // either loses the rotation or overwrites the relocation.
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成后再轮转席位。')
    }
    // BUG-277: refuse rotating an active/busy seat before tearing down its session
    const busy = this.isSeatBusy(seatId)
    if (busy.busy) {
      throw new Error(`席位 "${seatId}" 当前正在执行任务或等待审批（${busy.reason ?? 'busy'}），请完成后再轮转。`)
    }
    this.rotatingSeats.add(seatId)
    try {
      const host = this.ctx.cabinetHost
      const destDir = targetDeskDir ?? host.deskDir
      const check = validateDeskDir(destDir, {
        dshHome: host.dshHome,
        userHome: host.userHome,
        packageDir: host.packageDir,
        dataDir: host.dataDir,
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
            const ws = await this.ctx.workspaceRegistry.create(dir, '私人幕僚台')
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
            try {
              await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId))
            } catch (err) {
              if (err instanceof Error && err.name === 'WorkspaceActiveSessionError') {
                // BUG-381: Step 4 manifest commit already bound `newSessionId` with the new preset;
                // failing here would roll old preset/clearance metadata back onto the new session.
                this.log.warn(`archiveSession skipped on old session ${sessionId} after rotation commit: ${err.message}`)
                return
              }
            }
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
      await this.syncRoutineSchedules().catch((err: unknown) => {
        this.log.warn(`syncRoutineSchedules failed after rotateSeat(${seatId}): ${err instanceof Error ? err.message : String(err)}`)
      })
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
    if (this.rotatingSeats.size > 0) {
      throw new Error('有席位正在开启新篇章，请等待轮转完成后再搬家。')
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
      dataDir: host.dataDir,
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
          const ws = await this.ctx.workspaceRegistry.create(dir, '私人幕僚台')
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

    const keepWsId = targetWorkspaceId ?? String((await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')).id)
    await this.pruneStaleCabinetWorkspaces(keepWsId)
    this.inboxWatcher.rebind(host.deskDir)
    this.syncDispatchTools()
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed after relocateDeskDir: ${err instanceof Error ? err.message : String(err)}`)
    })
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

  /** V5-S2: Create a clean, isolated Matter root session in `<deskDir>` (Clean Handoff, never forks Lobby history). */
  private applyMatterContextAndOriginTaint(
    targetSid: string,
    originSessionId: string,
    contextFiles: readonly string[] | undefined,
    prefix: string,
  ): void {
    const host = this.ctx.cabinetHost
    const originTaint = host.taint.effective(originSessionId, host.parentChainOf(originSessionId))
    if (originTaint.confidentialRead) {
      host.taint.markConfidential(targetSid, `${prefix}-origin:${originSessionId}`)
    }
    if (originTaint.untrustedInput) {
      host.taint.markUntrusted(targetSid, `${prefix}-origin:${originSessionId}`)
    }
    if (contextFiles && contextFiles.length > 0) {
      const originSeat = (() => {
        const live = this.ctx.agents.list().find(a => String(a.id) === originSessionId)
        return live !== undefined ? host.resolveEffectiveSeat(live) : resolvePrimarySeat(host.getManifest())
      })()
      for (const relOrAbs of contextFiles) {
        const canonical = resolveCanonicalSync(relOrAbs, host.deskDir)
        if (host.isConfidentialReadTarget(canonical, host.deskDir, originSeat?.id)) {
          host.taint.markConfidential(targetSid, `${prefix}-context:${relOrAbs}`)
        }
      }
    }
  }

  async openMatter(input: {
    readonly title: string
    readonly brief: string
    readonly originSessionId: string
    readonly initialSeat?: string
    readonly initialTaskTitle?: string
    readonly contextFiles?: readonly string[]
  }): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    const cleanTitle = input.title.trim().slice(0, 60)
    const cleanBrief = input.brief.trim()
    if (cleanTitle === '') throw new Error('Matter title is required.')
    if (cleanBrief === '') throw new Error('Matter brief is required.')

    const lockKey = cleanTitle.replace(/\s+/gu, ' ').toLowerCase()
    const prev = this.openingMatterLocks.get(lockKey) ?? Promise.resolve()
    const run = prev.catch(() => undefined).then(() => this.runOpenMatter(input, cleanTitle, cleanBrief, lockKey))
    const tracked = run.then(() => undefined, () => undefined)
    this.openingMatterLocks.set(lockKey, tracked)
    void tracked.finally(() => {
      if (this.openingMatterLocks.get(lockKey) === tracked) {
        this.openingMatterLocks.delete(lockKey)
      }
    })
    return run
  }

  private async runOpenMatter(
    input: {
      readonly title: string
      readonly brief: string
      readonly originSessionId: string
      readonly initialSeat?: string
      readonly initialTaskTitle?: string
      readonly contextFiles?: readonly string[]
    },
    cleanTitle: string,
    cleanBrief: string,
    normKey: string,
  ): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    const host = this.ctx.cabinetHost
    const normTitle = (s: string): string => s.trim().replace(/\s+/gu, ' ').toLowerCase()
    const existing = host.getMatters().find(m => m.status !== 'archived' && normTitle(m.title) === normKey)
    if (existing !== undefined) {
      const resolved = await this.ctx.sessionController.resolveAgent(SessionId(existing.sessionId))
      if ('error' in resolved) {
        throw new CabinetDomainError('CONFLICT', 409, `Existing matter session unavailable (${existing.sessionId}): ${resolved.error.message}`)
      }
      this.applyMatterContextAndOriginTaint(existing.sessionId, input.originSessionId, input.contextFiles, 'matter-followup')
      const filesBlock = input.contextFiles && input.contextFiles.length > 0
        ? `\n相关文件：\n${input.contextFiles.map(f => `- ${f}`).join('\n')}`
        : ''
      this.pendingMatterTurnSids.add(existing.sessionId)
      this.latestMatterReply.delete(existing.sessionId)
      resolved.agent.followup(createUserMessage({
        content: [{ type: 'text', text: `【从私人主理人转来的补充要求】\n${cleanBrief}${filesBlock}` }],
        source: { kind: 'user' },
      }))
      const latestExisting = host.getMatterById(existing.matterId) ?? existing
      const nextSummary = summarizeMatterReply(cleanBrief) ?? latestExisting.summary
      const updated: MatterRecord = {
        ...latestExisting,
        status: latestExisting.status === 'delivered' ? 'active' : latestExisting.status,
        ...(nextSummary !== undefined ? { summary: nextSummary } : {}),
        updatedAt: nowIso(),
      }
      host.commitMatter(updated)
      this.log.info(`forwarded lobby follow-up to existing matter=${updated.matterId} session=${updated.sessionId} title="${updated.title}"`)
      return { matter: updated, reused: true }
    }

    const primary = resolvePrimarySeat(host.getManifest())
    let initialSeatSpec: SeatSpec | undefined
    if (input.initialSeat !== undefined && input.initialSeat.trim() !== '') {
      const targetId = input.initialSeat.trim()
      const candidate = host.getSeatById(targetId)
      if (candidate !== undefined && candidate.disabled !== true && primary?.canConsult.includes(candidate.id)) {
        initialSeatSpec = candidate
      }
    }

    mkdirSync(host.deskDir, { recursive: true })
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')
    const created = await this.ctx.sessionController.create({
      workspaceId: ws.id,
      agentPreset: 'cabinet-general',
    })
    const matterSid = String(created.sessionId)
    let record: MatterRecord
    try {
      await this.ctx.sessionController.rename({
        sessionId: created.sessionId,
        title: cleanTitle,
      })
      const now = nowIso()
      const matterId = `mtr-${randomUUID().slice(0, 10)}`
      const initialSummary = summarizeMatterReply(cleanBrief)
      record = {
        matterId,
        title: cleanTitle,
        ...(initialSummary !== undefined ? { summary: initialSummary } : {}),
        originSessionId: input.originSessionId,
        sessionId: matterSid,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        linkedDispatchIds: [],
        deliverableDirs: [],
      }
      // Commit BEFORE resolveAgent so agent/created classifies this session as `'matter'` immediately
      host.commitMatter(record)
      this.syncDispatchTools()
    } catch (err) {
      await this.ctx.workspaceRegistry.archiveSession(created.sessionId, { stopActivity: true }).catch(() => {})
      throw err
    }

    // BUG-179 & BUG-286: inherit taint from `originSessionId` and confidential/authorized `contextFiles`.
    this.applyMatterContextAndOriginTaint(matterSid, input.originSessionId, input.contextFiles, 'matter')

    const resolved = await this.ctx.sessionController.resolveAgent(created.sessionId)
    if (!('error' in resolved)) {
      const filesBlock = input.contextFiles && input.contextFiles.length > 0
        ? `\n相关文件：\n${input.contextFiles.map(f => `- ${f}`).join('\n')}`
        : ''
      const delegateLine = initialSeatSpec !== undefined
        ? `\n\n请立即调用 \`cabinet_ask\`（保持默认异步 \`wait: false\`，切勿设 \`wait: true\`）将「${(input.initialTaskTitle ?? '').trim() || cleanTitle}」委派给 ${initialSeatSpec.displayName}（seat id: \`${initialSeatSpec.id}\`）在隔离后台执行；派单后只需简短确认已启动，专席完成后系统会自动唤醒本专事窗口并回传结果，届时再给出清晰汇总。不要反问主人，直接启动。`
        : '\n\n请围绕以上独立事项直接推进，需要公网调研或离线财务算账时调用 `cabinet_ask`（默认异步）派发对应专席。'
      const handoffText = `【独立专事 · ${cleanTitle}】\n\n事项简报：\n${cleanBrief}${filesBlock}${delegateLine}`
      this.pendingMatterTurnSids.add(matterSid)
      resolved.agent.followup(createUserMessage({
        content: [{ type: 'text', text: handoffText }],
        source: { kind: 'user' },
      }))
    } else {
      this.log.warn(`openMatter created session ${matterSid} but resolveAgent failed: ${resolved.error.message}`)
    }

    this.log.info(`opened matter=${record.matterId} session=${matterSid} title="${cleanTitle}" initialSeat=${initialSeatSpec?.id ?? 'none'}`)
    return { matter: record }
  }

  /** V5-S2: Consolidate key takeaways, mark Matter archived, and archive its native root session (auto-stopping child subagents). */
  async closeAndArchiveMatter(matterId: string, opts?: { readonly skipWorkspaceArchive?: boolean }): Promise<MatterRecord> {
    const host = this.ctx.cabinetHost
    const current = host.getMatterById(matterId)
    if (current === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${matterId}`)

    if (this.brainHooks !== undefined) {
      const live = this.ctx.agents.list().find(a => String(a.id) === current.sessionId)
      const primary = resolvePrimarySeat(host.getManifest())
      if (live !== undefined && primary !== undefined) {
        await this.brainHooks.consolidateSessionNow(live, primary, RELOCATE_CONSOLIDATE_TIMEOUT_MS).catch((err: unknown) => {
          this.log.warn(`consolidateSessionNow failed while archiving matter=${matterId}: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    }

    // BUG-279: re-read latest record after async consolidation so concurrent updates are never lost.
    const latest = host.getMatterById(matterId) ?? current
    const archived: MatterRecord = {
      ...latest,
      ...(latest.status !== 'archived' ? { archivedFromStatus: latest.status } : {}),
      status: 'archived',
      updatedAt: nowIso(),
    }
    host.commitMatter(archived)
    this.interruptOpenDispatchesForMatter(matterId)
    if (opts?.skipWorkspaceArchive !== true) {
      await this.ctx.workspaceRegistry.archiveSession(SessionId(latest.sessionId), { stopActivity: true }).catch((err: unknown) => {
        this.log.warn(`archiveSession failed for matter ${matterId}: ${err instanceof Error ? err.message : String(err)}`)
      })
    }
    return archived
  }

  /** Reopen an archived Matter and synchronize its active status with current deliverables and pending items. */
  async reopenMatter(matterId: string, opts?: { readonly skipWorkspaceUnarchive?: boolean }): Promise<MatterRecord> {
    const host = this.ctx.cabinetHost
    const current = host.getMatterById(matterId)
    if (current === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${matterId}`)
    if (current.status !== 'archived') return current
    // BUG-279: unarchive native session BEFORE committing unarchived matter record so domain/changed
    // reconcile never sees an active matter whose sessionId is still in archivedSessionIds.
    if (opts?.skipWorkspaceUnarchive !== true && typeof this.ctx.workspaceRegistry?.unarchiveSession === 'function') {
      await this.ctx.workspaceRegistry.unarchiveSession(SessionId(current.sessionId)).catch((err: unknown) => {
        this.log.warn(`unarchiveSession failed for matter ${matterId}: ${err instanceof Error ? err.message : String(err)}`)
      })
    }
    const { archivedFromStatus, ...rest } = current
    const hasDeliverables = this.hasLiveDeliverables(current, current.deliverableDirs)
    const inspected = hasDeliverables ? this.inspectDeliverables(current.deliverableDirs) : undefined
    const baseStatus: MatterStatus = (current.pendingItems?.length ?? 0) > 0 || current.pendingQuestion === true
      ? 'pending_confirm'
      : hasDeliverables
        ? resolveDeliveredStatus(hasDeliverables, inspected?.state, 'turned')
        : (archivedFromStatus === 'delivered' || current.deliverableState === 'confirmed')
          ? 'delivered'
          : 'turned'
    const reopened: MatterRecord = {
      ...rest,
      status: this.computeMatterStatus(current.matterId, baseStatus),
      updatedAt: nowIso(),
    }
    const committed = host.commitMatter(reopened)
    this.prevArchivedSids.delete(current.sessionId)
    return committed
  }

  /**
   * BUG-163: archiving a matter must terminate the dispatches it owns — a queued/running/awaiting
   * row would otherwise spin forever with no thread left to settle it.
   * @returns how many rows were interrupted.
   */
  interruptOpenDispatchesForMatter(matterId: string): number {
    let interrupted = 0
    const interruptedIds = new Set<string>()
    for (const [dispatchId, record] of this.dispatches) {
      if (record.matterId !== matterId) continue
      if (record.status !== 'queued' && record.status !== 'running' && record.status !== 'waiting_approval') continue
      this.dispatches.set(dispatchId, { ...record, status: 'interrupted', finishedAt: nowIso() })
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

  /** Reconcile `cabinet_ask`, `cabinet_open_matter`, primary low-effort hook, & blank-session presets across live agents. */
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
      const shouldHaveOpenMatter = shouldHave && this.isPrimarySeatId(seat.id) && role !== 'matter'
      if (!shouldHaveOpenMatter) {
        this.openMatterDisposers.get(sid)?.()
        this.openMatterDisposers.delete(sid)
      } else if (!this.openMatterDisposers.has(sid)) {
        this.bindOpenMatterTool(agent)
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

  /** V5-S2: Register `cabinet_open_matter` ONLY on primary Lobby & primary-topic sessions (NEVER on Matter threads to prevent nesting). */
  private bindOpenMatterTool(agent: Agent): void {
    const host: CabinetHostService = this.ctx.cabinetHost
    const sid = String(agent.id)
    if (this.openMatterDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return
    if (host.classifySessionRole(agent) === 'matter') return
    const seat = host.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true || !this.isPrimarySeatId(seat.id)) return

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
      description: 'Dispatch a task to a specialist advisor seat via a single-hop native session message. Defaults to non-blocking background execution (wait=false): returns immediately so you can confirm receipt in 1-2 short sentences while the specialist works in parallel and reports back automatically. Target seats do not have cabinet_ask (no loops). Never breaks into a human 1v1 conversation. When in the Lobby and a dedicated Matter already exists or should be opened, use cabinet_open_matter instead of dispatching heavy deliverables into the Lobby.',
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

        // V5-S2: Prefer DSH native `ctx.subagents` (`spawn(agentPreset)` + same-matter `sendMessage` continuation).
        // Cross-matter dispatches to the same specialist seat spawn independent children in true parallel with
        // native sidebar hiding, header `ui-subagent` split-pane inspection, and isolated Lite-IFC taint domains!
        const subagents = this.ctx.get('subagents')
        if (subagents !== undefined && typeof subagents.startActivation === 'function') {
          const existingChildId = matter?.specialistChildren?.[to]
          // BUG-271: only continue when child is LIVE (avoid coldResume delivery:'parent' double wake)
          // and has NO active dispatch in flight (avoid overwriting activeDispatchBySession).
          const existingChildLive = existingChildId !== undefined
            && !this.activeDispatchBySession.has(existingChildId)
            && this.ctx.agents.list().some(a => String(a.id) === existingChildId)
          if (existingChildLive && existingChildId !== undefined && typeof subagents.sendMessage === 'function') {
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

              // Sync `wait: true` on continuable child (unwinds to async callback if it times out or needs question)
              const syncOutcome = await this.waitForSessionTurn(existingChildId, dispatchId, targetSeat, taskTitle, sid, exec.signal, async () => {
                await subagents.sendMessage(agent, SessionId(existingChildId), [{ type: 'text', text: envelope }], { signal: exec.signal })
                this.syncMatterFromDispatch(record)
              }, true)
              if (syncOutcome.status === 'completed') {
                this.cleanupDispatchTracking(dispatchId, existingChildId)
                this.settleSyncDispatchRecord(record, syncOutcome.reply ?? '', existingChildId)
              } else if (syncOutcome.status === 'awaiting_principal_in_advisor_session') {
                this.asyncDispatchIds.add(dispatchId)
                if (syncOutcome.reason === 'ask_user_question') {
                  const waitingRec: DispatchRecord = {
                    ...record,
                    status: 'waiting_approval',
                    reason: syncOutcome.reason,
                    steps: appendDispatchStep(record, '等待人工审批确认', 'warn', nowIso()),
                  }
                  this.dispatches.set(dispatchId, waitingRec)
                  this.persistDispatches()
                  this.syncMatterFromDispatch(waitingRec)
                }
              } else if (syncOutcome.status === 'error') {
                this.cleanupDispatchTracking(dispatchId, existingChildId)
                const errRec: DispatchRecord = { ...record, status: 'error', reason: syncOutcome.reason ?? 'error', finishedAt: nowIso() }
                this.dispatches.set(dispatchId, errRec)
                this.persistDispatches()
                this.syncMatterFromDispatch(errRec)
              }
              return syncOutcome
            } catch (err) {
              this.cleanupDispatchTracking(dispatchId, existingChildId)
              this.dispatches.delete(dispatchId)
              this.dispatchLog.warn(`sendMessage continuation failed for ${existingChildId}, spawning fresh specialist subagent: ${err instanceof Error ? err.message : String(err)}`)
            }
          }

          // Fresh isolated specialist subagent via native `spawn(agentPreset)` with pre-reserved `childId`
          const childSid = randomUUID()
          const childId = SessionId(childSid)
          const prevBoundChild = matter?.specialistChildren?.[to]
          // CRITICAL: pre-bind seatId BEFORE startActivation so `agent/created` mounts SOUL.md, MEMORY.md, cabinet_calc, & IFC fence!
          host.bindSubagentSeat(childSid, targetSeat.id, matter?.matterId)
          if (matter !== undefined) {
            const latestMatter = host.getMatterById(matter.matterId) ?? matter
            host.commitMatter({
              ...latestMatter,
              updatedAt: nowIso(),
              specialistChildren: { ...(latestMatter.specialistChildren ?? {}), [to]: childSid },
            })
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

          const supportsThinking = agent.options?.reasoningEffort !== ReasoningEffortId('off')
          try {
            const activation = await subagents.startActivation({
              provider: 'spawn',
              label: `${targetSeat.displayName} · ${taskTitle}`.slice(0, 64),
              childId,
              request: {
                parent: agent,
                prompt: [{ type: 'text', text: envelope }],
                agentPreset: targetSeat.preset,
                cwd: host.deskDir,
                maxDepth: 1,
                ...(supportsThinking ? { agentOptions: { reasoningEffort: ReasoningEffortId('high') } } : {}),
              },
              signal: shouldWait ? exec.signal : new AbortController().signal,
              delivery: 'caller',
            })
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
                  const text = extractAssistantText(subRes.output as never) || subRes.diagnostic || '(completed with no text output)'
                  const errReason = subRes.stopReason !== 'completed' ? String(subRes.stopReason) : undefined
                  this.settleAsyncDispatch(dispatchId, childSid, text, errReason)
                },
                (err: unknown) => {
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

            // Sync `wait: true`: await activation.result with anti-deadlock unwind; if unwound (90s/approval),
            // promote to tracked async settlement so finishing later still wakes the caller thread!
            return await new Promise((resolveOutcome) => {
              let settled = false
              let unwoundToAsync = false
              let finishRef: ((outcome: {
                status: string
                to: string
                dispatchId: string
                title?: string
                sessionId?: string
                reply?: string
                reason?: string
                guidance?: string
              }) => void) | undefined
              const onDisposeCleanup = (): void => {
                finishRef?.({
                  status: 'error',
                  to,
                  dispatchId,
                  title: taskTitle,
                  sessionId: childSid,
                  reason: 'service_disposed',
                })
              }
              this.activeWaitCleanups.add(onDisposeCleanup)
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
                this.activeWaitCleanups.delete(onDisposeCleanup)
                if (outcome.status === 'awaiting_principal_in_advisor_session') {
                  unwoundToAsync = true
                  this.subagentActivationDispatchIds.add(dispatchId)
                  if (outcome.reason === 'ask_user_question') {
                    // BUG-272: record waiting_approval on disk WITHOUT double-waking caller synchronously.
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
                resolveOutcome(outcome)
              }
              finishRef = finish
              const onAbort = (): void => {
                finish({
                  status: 'awaiting_principal_in_advisor_session',
                  to,
                  dispatchId,
                  title: taskTitle,
                  sessionId: childSid,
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
                  sessionId: childSid,
                  reason: 'wait_timeout_90s',
                  guidance: 'Wait exceeded 90s; the specialist is STILL running in background and will automatically wake this thread when finished. Do NOT retry or re-send.',
                })
              }, DEFAULT_WAIT_TIMEOUT_MS)
              if (typeof timer.unref === 'function') timer.unref()
              const offEvent = this.ctx.on('session/event', (session, event) => {
                if (String(session.id) !== childSid) return
                // BUG-272: subagents are pinned approvalPolicy:'never' upstream; never unwind wait:true on approval/asked.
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
              exec.signal.addEventListener('abort', onAbort, { once: true })
              void activation.result.then(
                (subRes) => {
                  const rawReply = extractAssistantText(subRes.output as never) || subRes.diagnostic || '(completed with no text output)'
                  const errReason = subRes.stopReason !== 'completed' ? String(subRes.stopReason) : undefined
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
                  this.propagateDispatchResultTaint(sid, targetSeat, dispatchId, childSid)
                  this.cleanupDispatchTracking(dispatchId, childSid)
                  this.settleSyncDispatchRecord(record, rawReply, childSid)
                  const childUntrusted = targetSeat.preset === 'cabinet-external'
                    || this.ctx.cabinetHost.taint.effective(childSid).untrustedInput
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
            })
          } catch (err) {
            this.cleanupDispatchTracking(dispatchId, childSid)
            this.dispatches.delete(dispatchId)
            this.persistDispatches()
            // BUG-273 + BUG-377: roll back tentative subagent binding, specialistChildren & phantom dispatch link when spawn fails.
            host.unbindSubagentSeat(childSid)
            if (matter !== undefined) {
              const latestMatter = host.getMatterById(matter.matterId)
              if (latestMatter !== undefined) {
                const { specialistChildren: oldChildren, ...matterRest } = latestMatter
                const restChildren = oldChildren !== undefined && oldChildren[to] === childSid
                  ? (() => {
                      const { [to]: _removed, ...rest } = oldChildren
                      return prevBoundChild !== undefined ? { ...rest, [to]: prevBoundChild } : rest
                    })()
                  : oldChildren
                const nextLinks = latestMatter.linkedDispatchIds.filter(id => id !== dispatchId)
                const fallbackStatus = latestMatter.status === 'active'
                  ? resolveDeliveredStatus(
                      this.hasLiveDeliverables(latestMatter, latestMatter.deliverableDirs),
                      latestMatter.deliverableState,
                      'turned',
                    )
                  : latestMatter.status
                host.commitMatter({
                  ...matterRest,
                  status: this.computeMatterStatus(latestMatter.matterId, fallbackStatus),
                  linkedDispatchIds: nextLinks,
                  updatedAt: nowIso(),
                  ...(restChildren !== undefined && Object.keys(restChildren).length > 0 ? { specialistChildren: restChildren } : {}),
                })
              }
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

        // Legacy root-session fallback when `ctx.subagents` is not composed (e.g., minimal unit harness)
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
          const now = nowIso()
          const record: DispatchRecord = {
            dispatchId,
            fromSeatId: seat.id,
            fromSessionId: sid,
            toSeatId: to,
            toDisplayName: targetSeat.displayName,
            toSessionId: targetSid,
            toPreset: targetSeat.preset,
            ...(matter !== undefined ? { matterId: matter.matterId } : {}),
            executionMode: 'root-session',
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
          this.syncMatterFromDispatch(record)
          recordCabinetTrace(agent.session, 'plugin:cabinet/dispatch', {
            phase: isFifoQueued ? 'fifo' : 'enqueue',
            dispatchId,
            fromSeatId: seat.id,
            toSeatId: to,
            toSessionId: targetSid,
            mode: 'async',
          }, { logger: this.dispatchLog })
          if (!isFifoQueued) this.activeTurnSource.set(targetSid, 'cabinet-consult')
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

        // BUG-272: register root-session wait:true in dispatches/activeDispatchBySession without
        // clobbering any FIFO dispatch ahead of it (BUG-208).
        const syncFifoQueued = this.activeDispatchBySession.has(targetSid) || targetAgent.status === 'running'
        const rootNow = nowIso()
        const rootRecord: DispatchRecord = {
          dispatchId,
          fromSeatId: seat.id,
          fromSessionId: sid,
          toSeatId: to,
          toDisplayName: targetSeat.displayName,
          toSessionId: targetSid,
          toPreset: targetSeat.preset,
          ...(matter !== undefined ? { matterId: matter.matterId } : {}),
          executionMode: 'root-session',
          title: taskTitle,
          status: syncFifoQueued ? 'queued' : 'running',
          queuedAt: rootNow,
          ...(syncFifoQueued ? {} : { startedAt: rootNow }),
          taintProvenance: targetSeat.preset === 'cabinet-external' ? 'web-tainted' : 'local-trusted',
          steps: [
            { label: '幕僚长派发任务', status: 'done', at: rootNow },
            { label: syncFifoQueued ? `进入 ${targetSeat.displayName} 队列` : `${targetSeat.displayName} 执行中`, status: 'running', at: rootNow },
          ],
        }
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
          if (!syncFifoQueued) this.activeTurnSource.set(targetSid, 'cabinet-consult')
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
            const waitingRec: DispatchRecord = {
              ...rootRecord,
              status: 'waiting_approval',
              reason: syncOutcome.reason,
              steps: appendDispatchStep(rootRecord, '等待人工审批确认', 'warn', nowIso()),
            }
            this.dispatches.set(dispatchId, waitingRec)
            this.persistDispatches()
            this.syncMatterFromDispatch(waitingRec)
          }
        } else if (syncOutcome.status === 'error') {
          this.cleanupDispatchTracking(dispatchId, targetSid)
          const errRec: DispatchRecord = { ...rootRecord, status: 'error', reason: syncOutcome.reason ?? 'error', finishedAt: nowIso() }
          this.dispatches.set(dispatchId, errRec)
          this.persistDispatches()
          this.syncMatterFromDispatch(errRec)
        }
        return syncOutcome
      },
    }))
    this.dispatchDisposers.set(sid, dispose)
  }

  private settleSyncDispatchRecord(record: DispatchRecord, rawReply: string, sessionId: string): void {
    const now = nowIso()
    const deliverableDir = this.observedDeliverableDirs(sessionId)[0]
      ?? this.observedDeliverableDirs(record.childSessionId)[0]
      ?? /(deliverables\/[a-zA-Z0-9._-]+)/u.exec(rawReply)?.[1]
    const updated: DispatchRecord = {
      ...record,
      status: 'done',
      finishedAt: now,
      replyPreview: rawReply.slice(0, 240),
      ...(deliverableDir !== undefined ? { deliverableDir } : {}),
      steps: appendDispatchStep(record, '复核完成', 'done', now),
    }
    this.dispatches.set(record.dispatchId, updated)
    if (this.activeDispatchBySession.get(sessionId) === record.dispatchId) {
      this.activeDispatchBySession.delete(sessionId)
    }
    this.waitingNoticeSent.delete(record.dispatchId)
    this.persistDispatches()
    this.syncMatterFromDispatch(updated, rawReply)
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
  ): Promise<{
    status: string
    to: string
    dispatchId: string
    title?: string
    sessionId?: string
    reply?: string
    reason?: string
    guidance?: string
  }> {
    return new Promise((resolveOutcome) => {
      let settled = false
      let latestReply = ''
      let sawTurnStart = false
      let finishRef: ((outcome: {
        status: string
        to: string
        dispatchId: string
        title?: string
        sessionId?: string
        reply?: string
        reason?: string
        guidance?: string
      }) => void) | undefined
      const onDisposeCleanup = (): void => {
        finishRef?.({
          status: 'error',
          to: targetSeat.id,
          dispatchId,
          title: taskTitle,
          sessionId: targetSid,
          reason: 'service_disposed',
        })
      }
      this.activeWaitCleanups.add(onDisposeCleanup)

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
        signal.removeEventListener('abort', onAbort)
        this.activeWaitCleanups.delete(onDisposeCleanup)
        resolveOutcome(outcome)
      }
      finishRef = finish

      const onAbort = (): void => {
        finish({
          status: 'awaiting_principal_in_advisor_session',
          to: targetSeat.id,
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
          to: targetSeat.id,
          dispatchId,
          title: taskTitle,
          sessionId: targetSid,
          reason: 'wait_timeout_90s',
          guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
        })
      }, DEFAULT_WAIT_TIMEOUT_MS)
      if (typeof timer.unref === 'function') timer.unref()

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

      const offEvent = this.ctx.on('session/event', (session, event) => {
        if (String(session.id) !== targetSid) return
        if (event.type === 'turn/start') {
          if (!hasOtherOpenDispatch()) sawTurnStart = true
          return
        }
        // BUG-208: while an earlier FIFO dispatch is running ahead of us (or before our turn starts),
        // ignore earlier turn's approval/asked, ask_user_question, assistant/message, and turn/end.
        // Note: immediate single-turn mock callers with no prior dispatch still unwind on first
        // approval/asked or ask_user_question when `!hasOtherOpenDispatch()`.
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
            guidance: isSubagentChild
              // Delegated subagent approvals auto-reject (approvalPolicy=never): never point the
              // principal at an approval button that cannot exist (BUG-095).
              ? `Advisor "${targetSeat.displayName}" has no principal approval channel (delegated approvalPolicy=never); its request will be auto-rejected and it continues per rejection. ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`
              : `Advisor "${targetSeat.displayName}" requires principal approval in its sidebar session (orange dot). ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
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
          const text = extractAssistantText(event.data.message.content as never)
          if (text !== '') latestReply = text
          return
        }
        if (event.type === 'turn/end' && sawTurnStart) {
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

      signal.addEventListener('abort', onAbort, { once: true })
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
