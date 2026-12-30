/**
 * Pure state-transition and rollback-plan kernel for `DispatchCoordinator`.
 *
 * Holds zero Cordis, DSH, timer, AbortController, or disk I/O dependencies so every concurrency,
 * unwind, rollback, circuit-breaker, and boot-recovery invariant runs in milliseconds under
 * `core-fast` tests.
 *
 * @module src/core/roster/dispatch-state-kernel
 */
import type { CabinetPresetId, DispatchRecord, DispatchStatus, MatterStatus } from '../types.ts'
import { appendDispatchStep } from './dispatches.ts'

export const TERMINAL_DISPATCH_STATUSES: ReadonlySet<DispatchStatus> = new Set(['done', 'error', 'interrupted'])

export interface PendingSettlementEntry {
  readonly record: DispatchRecord
  readonly reply: string
  readonly preset?: CabinetPresetId
  readonly decisionOutcome?: 'approved' | 'rejected' | 'answered'
}

export interface DispatchKernelState {
  readonly dispatches: ReadonlyMap<string, DispatchRecord>
  readonly asyncDispatchIds: ReadonlySet<string>
  readonly subagentActivationDispatchIds: ReadonlySet<string>
  readonly activeDispatchBySession: ReadonlyMap<string, string>
  readonly latestReplyByDispatch: ReadonlyMap<string, string>
  readonly waitingNoticeSent: ReadonlySet<string>
  readonly pendingSettlements: ReadonlyMap<string, readonly PendingSettlementEntry[]>
  readonly consecutiveWakes: ReadonlyMap<string, number>
}

export function createDispatchKernelState(initialRecords: readonly DispatchRecord[] = []): DispatchKernelState {
  const dispatches = new Map<string, DispatchRecord>()
  for (const record of initialRecords) dispatches.set(record.dispatchId, record)
  return {
    dispatches,
    asyncDispatchIds: new Set(),
    subagentActivationDispatchIds: new Set(),
    activeDispatchBySession: new Map(),
    latestReplyByDispatch: new Map(),
    waitingNoticeSent: new Set(),
    pendingSettlements: new Map(),
    consecutiveWakes: new Map(),
  }
}

export function rehydrateDispatchKernelState(
  state: DispatchKernelState,
  records: readonly DispatchRecord[],
): DispatchKernelState {
  const dispatches = new Map<string, DispatchRecord>()
  for (const record of records) dispatches.set(record.dispatchId, record)
  return { ...state, dispatches }
}

export function computeMatterStatusFromDispatches(
  dispatches: ReadonlyMap<string, DispatchRecord>,
  matterId: string,
  fallback: MatterStatus,
): MatterStatus {
  let hasActive = false
  for (const record of dispatches.values()) {
    if (record.matterId !== matterId) continue
    if (record.status === 'waiting_approval') return 'waiting_approval'
    if (record.status === 'queued' || record.status === 'running') hasActive = true
  }
  return hasActive ? 'active' : fallback
}

export interface DispatchTrackingCleanupResult {
  readonly nextState: DispatchKernelState
  readonly releaseWriteOwnershipSessionIds: readonly string[]
}

function deleteDispatchFromTrackingSets(state: DispatchKernelState, dispatchId: string): {
  readonly asyncDispatchIds: Set<string>
  readonly subagentActivationDispatchIds: Set<string>
  readonly latestReplyByDispatch: Map<string, string>
  readonly waitingNoticeSent: Set<string>
} {
  const asyncDispatchIds = new Set(state.asyncDispatchIds)
  asyncDispatchIds.delete(dispatchId)
  const subagentActivationDispatchIds = new Set(state.subagentActivationDispatchIds)
  subagentActivationDispatchIds.delete(dispatchId)
  const latestReplyByDispatch = new Map(state.latestReplyByDispatch)
  latestReplyByDispatch.delete(dispatchId)
  const waitingNoticeSent = new Set(state.waitingNoticeSent)
  waitingNoticeSent.delete(dispatchId)
  return { asyncDispatchIds, subagentActivationDispatchIds, latestReplyByDispatch, waitingNoticeSent }
}

function resolveActiveDispatch(
  state: DispatchKernelState,
  sessionId: string,
): { readonly dispatchId: string; readonly record: DispatchRecord } | undefined {
  const dispatchId = state.activeDispatchBySession.get(sessionId)
  if (dispatchId === undefined) return undefined
  const record = state.dispatches.get(dispatchId)
  return record === undefined ? undefined : { dispatchId, record }
}

/**
 * Release per-dispatch tracking without pre-promoting the next queued dispatch (BUG-1031).
 */
export function cleanupDispatchTrackingInKernel(
  state: DispatchKernelState,
  dispatchId: string,
  sessionId?: string,
): DispatchTrackingCleanupResult {
  const settledRecord = state.dispatches.get(dispatchId)
  const sets = deleteDispatchFromTrackingSets(state, dispatchId)
  const activeDispatchBySession = new Map(state.activeDispatchBySession)
  let clearedSid = sessionId
  for (const [sid, activeId] of activeDispatchBySession) {
    if (activeId === dispatchId) {
      activeDispatchBySession.delete(sid)
      if (clearedSid === undefined) clearedSid = sid
    }
  }
  const releaseIds = new Set<string>()
  for (const candidate of [sessionId, clearedSid, settledRecord?.childSessionId, settledRecord?.toSessionId]) {
    if (candidate !== undefined) releaseIds.add(candidate)
  }
  return {
    nextState: {
      ...state,
      ...sets,
      activeDispatchBySession,
    },
    releaseWriteOwnershipSessionIds: [...releaseIds],
  }
}

export type DismissDispatchPlan =
  | { readonly found: false }
  | {
    readonly found: true
    readonly nextState: DispatchKernelState
    readonly rollbackState: DispatchKernelState
    readonly releaseWriteOwnershipSessionIds: readonly string[]
  }

/**
 * Compute next and exact rollback kernel snapshots for `dismissDispatch`.
 */
export function planDismissDispatch(state: DispatchKernelState, dispatchId: string): DismissDispatchPlan {
  const existing = state.dispatches.get(dispatchId)
  if (existing === undefined) return { found: false }
  const dispatches = new Map(state.dispatches)
  dispatches.delete(dispatchId)
  const sets = deleteDispatchFromTrackingSets(state, dispatchId)
  const activeDispatchBySession = new Map(state.activeDispatchBySession)
  const releaseIds = new Set<string>()
  if (existing.childSessionId !== undefined) releaseIds.add(existing.childSessionId)
  if (existing.toSessionId !== undefined) releaseIds.add(existing.toSessionId)
  for (const [sid, id] of [...activeDispatchBySession.entries()]) {
    if (id === dispatchId) {
      activeDispatchBySession.delete(sid)
      releaseIds.add(sid)
    }
  }
  const pendingSettlements = new Map(state.pendingSettlements)
  for (const [fromSid, queue] of [...pendingSettlements.entries()]) {
    const filtered = queue.filter(e => e.record.dispatchId !== dispatchId)
    if (filtered.length !== queue.length) {
      if (filtered.length === 0) pendingSettlements.delete(fromSid)
      else pendingSettlements.set(fromSid, filtered)
    }
  }
  return {
    found: true,
    nextState: {
      ...state,
      dispatches,
      ...sets,
      activeDispatchBySession,
      pendingSettlements,
    },
    rollbackState: state,
    releaseWriteOwnershipSessionIds: [...releaseIds],
  }
}

function resolveActiveOpenDispatch(
  state: DispatchKernelState,
  sessionId: string,
): { readonly dispatchId: string; readonly record: DispatchRecord } | undefined {
  const active = resolveActiveDispatch(state, sessionId)
  if (active === undefined || (active.record.status !== 'running' && active.record.status !== 'waiting_approval')) {
    return undefined
  }
  return active
}

export function applyDispatchMilestone(
  state: DispatchKernelState,
  input: {
    readonly sessionId: string
    readonly toolName: string
    readonly touchedDeliverable: boolean
    readonly milestoneLabels: Readonly<Record<string, string>>
    readonly now: string
  },
): { readonly changed: boolean; readonly nextState: DispatchKernelState } {
  const active = resolveActiveOpenDispatch(state, input.sessionId)
  if (active === undefined) return { changed: false, nextState: state }
  const { dispatchId, record } = active
  const label = input.toolName === 'write' || input.toolName === 'edit'
    ? (input.touchedDeliverable ? '成文落盘中' : undefined)
    : input.milestoneLabels[input.toolName]
  if (label === undefined) return { changed: false, nextState: state }
  const last = (record.steps ?? []).at(-1)
  if (last !== undefined && last.label === label && last.status === 'running') {
    return { changed: false, nextState: state }
  }
  const dispatches = new Map(state.dispatches)
  dispatches.set(dispatchId, { ...record, steps: appendDispatchStep(record, label, 'running', input.now) })
  return { changed: true, nextState: { ...state, dispatches } }
}

export function applyVerificationOutcomeToDispatch(
  state: DispatchKernelState,
  input: {
    readonly sessionId: string
    readonly ok: boolean
    readonly figuresCount: number
    readonly citationsCount: number
    readonly receiptSha256?: string
    readonly now: string
  },
): { readonly changed: boolean; readonly nextState: DispatchKernelState } {
  const active = resolveActiveOpenDispatch(state, input.sessionId)
  if (active === undefined) return { changed: false, nextState: state }
  const { dispatchId, record } = active
  let label = '交付核验通过'
  if (!input.ok) {
    label = '交付核验未通过'
  } else {
    const detail = [
      input.figuresCount > 0 ? `${String(input.figuresCount)} 项金额` : undefined,
      input.citationsCount > 0 ? `${String(input.citationsCount)} 处引用` : undefined,
    ].filter((part): part is string => part !== undefined).join(' · ')
    if (detail !== '') label = `交付核验通过（${detail}）`
  }
  const { verificationReceiptSha256: _prevReceiptSha, ...recordBase } = record
  const nextReceiptSha = input.ok ? input.receiptSha256 : undefined
  const dispatches = new Map(state.dispatches)
  dispatches.set(dispatchId, {
    ...recordBase,
    ...(nextReceiptSha !== undefined ? { verificationReceiptSha256: nextReceiptSha } : {}),
    steps: appendDispatchStep(record, label, input.ok ? 'done' : 'warn', input.now),
  })
  return { changed: true, nextState: { ...state, dispatches } }
}

export type WaitingApprovalTransition =
  | { readonly kind: 'noop'; readonly nextState: DispatchKernelState }
  | { readonly kind: 'subagent_auto_reject'; readonly existing: DispatchRecord; readonly nextState: DispatchKernelState }
  | {
    readonly kind: 'transitioned'
    readonly existing: DispatchRecord
    readonly updated: DispatchRecord
    readonly enqueueWaitingNotice: boolean
    readonly nextState: DispatchKernelState
  }

export function transitionDispatchWaitingApproval(
  state: DispatchKernelState,
  input: { readonly sessionId: string; readonly reason: string; readonly now: string },
): WaitingApprovalTransition {
  const dispatchId = state.activeDispatchBySession.get(input.sessionId)
  if (dispatchId === undefined) return { kind: 'noop', nextState: state }
  const isTracked = state.asyncDispatchIds.has(dispatchId) || state.subagentActivationDispatchIds.has(dispatchId)
  if (!isTracked) return { kind: 'noop', nextState: state }
  const existing = state.dispatches.get(dispatchId)
  if (
    existing === undefined
    || existing.status === 'waiting_approval'
    || existing.status === 'done'
    || existing.status === 'error'
    || existing.status === 'interrupted'
  ) {
    return { kind: 'noop', nextState: state }
  }
  if (existing.executionMode === 'subagent' && input.reason.startsWith('approval_asked:')) {
    return { kind: 'subagent_auto_reject', existing, nextState: state }
  }
  const updated: DispatchRecord = {
    ...existing,
    status: 'waiting_approval',
    reason: input.reason,
    steps: appendDispatchStep(existing, '等待人工审批确认', 'warn', input.now),
  }
  const dispatches = new Map(state.dispatches)
  dispatches.set(dispatchId, updated)
  return {
    kind: 'transitioned',
    existing,
    updated,
    enqueueWaitingNotice: !state.waitingNoticeSent.has(dispatchId),
    nextState: { ...state, dispatches },
  }
}

function retargetQueuedSettlementInMap(
  pendingSettlements: ReadonlyMap<string, readonly PendingSettlementEntry[]>,
  record: DispatchRecord,
  decisionOutcome: 'approved' | 'rejected' | 'answered',
): ReadonlyMap<string, readonly PendingSettlementEntry[]> {
  for (const [fromSid, queue] of pendingSettlements) {
    const idx = queue.findIndex(e => e.record.dispatchId === record.dispatchId)
    if (idx === -1) continue
    const next = new Map(pendingSettlements)
    next.set(fromSid, queue.map((e, i) => (
      i === idx
        ? { record, reply: e.reply, ...(e.preset !== undefined ? { preset: e.preset } : {}), decisionOutcome }
        : e
    )))
    return next
  }
  return pendingSettlements
}

export interface DispatchResumeResult {
  readonly changed: boolean
  readonly updated?: DispatchRecord
  readonly nextState: DispatchKernelState
}

/**
 * Resume a `waiting_approval` dispatch back to `running`, clearing `waitingNoticeSent` so a
 * subsequent approval round notifies again (BUG-1045).
 */
export function transitionDispatchResumeAfterInteraction(
  state: DispatchKernelState,
  input: {
    readonly sessionId: string
    readonly resolution: 'approved' | 'rejected' | 'answered'
    readonly pendingInteractionsCount: number
    readonly approvalRejectedStep: string
    readonly now: string
  },
): DispatchResumeResult {
  if (input.pendingInteractionsCount > 0) return { changed: false, nextState: state }
  const dispatchId = state.activeDispatchBySession.get(input.sessionId)
  if (dispatchId === undefined) return { changed: false, nextState: state }
  const existing = state.dispatches.get(dispatchId)
  if (existing === undefined || existing.status !== 'waiting_approval') {
    return { changed: false, nextState: state }
  }
  const stepLabel = input.resolution === 'approved'
    ? '审批通过，继续执行'
    : input.resolution === 'rejected' ? input.approvalRejectedStep : '问题已答复，继续执行'
  const { reason: _cleared, ...rest } = existing
  const resumed: DispatchRecord = {
    ...rest,
    status: 'running',
    steps: appendDispatchStep(existing, stepLabel, 'running', input.now),
  }
  const dispatches = new Map(state.dispatches)
  dispatches.set(dispatchId, resumed)
  const waitingNoticeSent = new Set(state.waitingNoticeSent)
  waitingNoticeSent.delete(dispatchId)
  const pendingSettlements = retargetQueuedSettlementInMap(state.pendingSettlements, resumed, input.resolution)
  return {
    changed: true,
    updated: resumed,
    nextState: { ...state, dispatches, waitingNoticeSent, pendingSettlements },
  }
}

export function transitionDispatchApprovalDecided(
  state: DispatchKernelState,
  input: {
    readonly sessionId: string
    readonly outcome: 'approved' | 'rejected'
    readonly pendingInteractionsCount: number
    readonly neverApprovalRejectedStep: string
    readonly approvalRejectedStep: string
    readonly now: string
  },
): DispatchResumeResult {
  const dispatchId = state.activeDispatchBySession.get(input.sessionId)
  if (dispatchId === undefined) return { changed: false, nextState: state }
  const existing = state.dispatches.get(dispatchId)
  if (
    existing === undefined
    || existing.status === 'done'
    || existing.status === 'error'
    || existing.status === 'interrupted'
  ) {
    return { changed: false, nextState: state }
  }
  if (existing.status === 'waiting_approval') {
    return transitionDispatchResumeAfterInteraction(state, {
      sessionId: input.sessionId,
      resolution: input.outcome,
      pendingInteractionsCount: input.pendingInteractionsCount,
      approvalRejectedStep: input.approvalRejectedStep,
      now: input.now,
    })
  }
  if (input.outcome === 'rejected' && existing.executionMode === 'subagent') {
    const last = existing.steps?.[existing.steps.length - 1]
    if (last?.label === input.neverApprovalRejectedStep) return { changed: false, nextState: state }
    const updated: DispatchRecord = {
      ...existing,
      steps: appendDispatchStep(existing, input.neverApprovalRejectedStep, 'warn', input.now),
    }
    const dispatches = new Map(state.dispatches)
    dispatches.set(dispatchId, updated)
    return { changed: true, updated, nextState: { ...state, dispatches } }
  }
  return { changed: false, nextState: state }
}

export type SettleDispatchResult =
  | { readonly settled: false; readonly nextState: DispatchKernelState }
  | {
    readonly settled: true
    readonly nextState: DispatchKernelState
    readonly updated: DispatchRecord
    readonly reply: string
    readonly releaseWriteOwnershipSessionIds: readonly string[]
  }

/**
 * Transition an active dispatch to `done` or `error` (monotonic taint, preserving milestones,
 * BUG-992).
 */
export function settleDispatchInKernel(
  state: DispatchKernelState,
  input: {
    readonly dispatchId: string
    readonly fallbackRecord?: DispatchRecord
    readonly sessionId: string
    readonly rawReply: string
    readonly errorReason?: string
    readonly targetPreset?: CabinetPresetId
    readonly untrustedSession: boolean
    readonly deliverableDir?: string
    readonly mode: 'async' | 'sync'
    readonly now: string
  },
): SettleDispatchResult {
  const existing = state.dispatches.get(input.dispatchId) ?? input.fallbackRecord
  if (
    existing === undefined
    || existing.status === 'done'
    || existing.status === 'error'
    || existing.status === 'interrupted'
  ) {
    return { settled: false, nextState: state }
  }
  const cleaned = cleanupDispatchTrackingInKernel(state, input.dispatchId, input.sessionId)
  const isErr = input.errorReason !== undefined
  const reply = input.mode === 'sync'
    ? input.rawReply
    : (input.rawReply.trim() || (isErr ? `(执行未完成：${input.errorReason})` : '(completed with no text output)'))
  const tainted = existing.taintProvenance === 'web-tainted'
    || input.targetPreset === 'cabinet-external'
    || input.untrustedSession
  const stepLabel = input.mode === 'sync'
    ? '复核完成'
    : isErr
      ? `执行中断（${input.errorReason}）`
      : (existing.matterId ? '复核完成并回流专事会话' : '复核完成并回流主对话')
  const { reason: _staleReason, ...existingBase } = existing
  const updated: DispatchRecord = {
    ...existingBase,
    status: isErr ? 'error' : 'done',
    finishedAt: input.now,
    replyPreview: reply.slice(0, 240),
    ...(isErr ? { reason: input.errorReason } : {}),
    ...(input.targetPreset !== undefined ? { toPreset: input.targetPreset } : {}),
    taintProvenance: tainted ? 'web-tainted' : 'local-trusted',
    ...(input.deliverableDir !== undefined ? { deliverableDir: input.deliverableDir } : {}),
    steps: appendDispatchStep(existing, stepLabel, isErr ? 'warn' : 'done', input.now),
  }
  const dispatches = new Map(cleaned.nextState.dispatches)
  dispatches.set(updated.dispatchId, updated)
  return {
    settled: true,
    nextState: { ...cleaned.nextState, dispatches },
    updated,
    reply,
    releaseWriteOwnershipSessionIds: cleaned.releaseWriteOwnershipSessionIds,
  }
}

export function planInterruptOpenDispatchesForMatter(
  state: DispatchKernelState,
  matterId: string,
  now: string,
): {
  readonly nextState: DispatchKernelState
  readonly interruptedCount: number
  readonly abortChildren: readonly { readonly dispatchId: string; readonly childSessionId?: string }[]
  readonly clearTimerSessionIds: readonly string[]
} {
  const dispatches = new Map(state.dispatches)
  const asyncDispatchIds = new Set(state.asyncDispatchIds)
  const subagentActivationDispatchIds = new Set(state.subagentActivationDispatchIds)
  const latestReplyByDispatch = new Map(state.latestReplyByDispatch)
  const waitingNoticeSent = new Set(state.waitingNoticeSent)
  const interruptedIds = new Set<string>()
  const abortChildren: { readonly dispatchId: string; readonly childSessionId?: string }[] = []

  for (const [dispatchId, record] of dispatches) {
    if (record.matterId !== matterId) continue
    if (record.status !== 'queued' && record.status !== 'running' && record.status !== 'waiting_approval') continue
    dispatches.set(dispatchId, { ...record, status: 'interrupted', finishedAt: now })
    abortChildren.push({
      dispatchId,
      ...(record.childSessionId !== undefined ? { childSessionId: record.childSessionId } : {}),
    })
    asyncDispatchIds.delete(dispatchId)
    subagentActivationDispatchIds.delete(dispatchId)
    latestReplyByDispatch.delete(dispatchId)
    waitingNoticeSent.delete(dispatchId)
    interruptedIds.add(dispatchId)
  }

  if (interruptedIds.size === 0) {
    return { nextState: state, interruptedCount: 0, abortChildren: [], clearTimerSessionIds: [] }
  }

  const activeDispatchBySession = new Map(state.activeDispatchBySession)
  for (const [sid, activeId] of [...activeDispatchBySession.entries()]) {
    if (interruptedIds.has(activeId)) activeDispatchBySession.delete(sid)
  }

  const pendingSettlements = new Map(state.pendingSettlements)
  const clearTimerSessionIds: string[] = []
  for (const [fromSid, queue] of [...pendingSettlements.entries()]) {
    const remaining = queue.filter(entry => !interruptedIds.has(entry.record.dispatchId))
    if (remaining.length === 0) {
      pendingSettlements.delete(fromSid)
      clearTimerSessionIds.push(fromSid)
    } else if (remaining.length !== queue.length) {
      pendingSettlements.set(fromSid, remaining)
    }
  }

  return {
    nextState: {
      ...state,
      dispatches,
      asyncDispatchIds,
      subagentActivationDispatchIds,
      activeDispatchBySession,
      latestReplyByDispatch,
      waitingNoticeSent,
      pendingSettlements,
    },
    interruptedCount: interruptedIds.size,
    abortChildren,
    clearTimerSessionIds,
  }
}

export type SettlementFlushPreCheck =
  | { readonly kind: 'drop_archived'; readonly nextState: DispatchKernelState }
  | { readonly kind: 'empty'; readonly nextState: DispatchKernelState }
  | { readonly kind: 'prune_interrupted'; readonly nextState: DispatchKernelState }
  | {
    readonly kind: 'circuit_break'
    readonly nextState: DispatchKernelState
    readonly activeBatch: readonly PendingSettlementEntry[]
  }
  | {
    readonly kind: 'proceed'
    readonly nextState: DispatchKernelState
    readonly batchIds: ReadonlySet<string>
  }

export function planSettlementFlushPreCheck(
  state: DispatchKernelState,
  fromSessionId: string,
  input: { readonly isArchived: boolean; readonly maxConsecutiveWakes: number },
): SettlementFlushPreCheck {
  if (input.isArchived) {
    const pendingSettlements = new Map(state.pendingSettlements)
    pendingSettlements.delete(fromSessionId)
    return { kind: 'drop_archived', nextState: { ...state, pendingSettlements } }
  }
  const rawQueue = state.pendingSettlements.get(fromSessionId)
  if (rawQueue === undefined || rawQueue.length === 0) {
    return { kind: 'empty', nextState: state }
  }
  const batchIds = new Set(rawQueue.map(e => e.record.dispatchId))
  const activeBatch = rawQueue.filter((item) => {
    const live = state.dispatches.get(item.record.dispatchId)
    return (live?.status ?? item.record.status) !== 'interrupted'
  })
  if (activeBatch.length === 0) {
    const pendingSettlements = new Map(state.pendingSettlements)
    pendingSettlements.delete(fromSessionId)
    return { kind: 'prune_interrupted', nextState: { ...state, pendingSettlements } }
  }
  const wakes = state.consecutiveWakes.get(fromSessionId) ?? 0
  if (wakes >= input.maxConsecutiveWakes) {
    return { kind: 'circuit_break', nextState: state, activeBatch }
  }
  return { kind: 'proceed', nextState: state, batchIds }
}

/**
 * Commit the post-`await` settlement flush outcome against the live kernel state:
 * - transient errors leave queue and wake counter untouched (BUG-991);
 * - delivered flushes increment the live wake counter (BUG-1049) and mark `waitingNoticeSent`.
 */
export function commitSettlementFlushOutcome(
  state: DispatchKernelState,
  fromSessionId: string,
  input: {
    readonly batchIds: ReadonlySet<string>
    readonly outcome: 'delivered' | 'permanent_error' | 'empty_sections'
    readonly deliveredRecords?: readonly DispatchRecord[]
  },
): DispatchKernelState {
  const latestQueue = state.pendingSettlements.get(fromSessionId) ?? []
  const remaining = latestQueue.filter(e => !input.batchIds.has(e.record.dispatchId))
  const pendingSettlements = new Map(state.pendingSettlements)
  if (remaining.length === 0) pendingSettlements.delete(fromSessionId)
  else pendingSettlements.set(fromSessionId, remaining)

  if (input.outcome !== 'delivered') {
    return { ...state, pendingSettlements }
  }

  const consecutiveWakes = new Map(state.consecutiveWakes)
  const currentWakes = consecutiveWakes.get(fromSessionId) ?? 0
  consecutiveWakes.set(fromSessionId, currentWakes + 1)

  const waitingNoticeSent = new Set(state.waitingNoticeSent)
  for (const record of input.deliveredRecords ?? []) {
    if ((state.dispatches.get(record.dispatchId) ?? record).status === 'waiting_approval') {
      waitingNoticeSent.add(record.dispatchId)
    }
  }
  return { ...state, pendingSettlements, consecutiveWakes, waitingNoticeSent }
}
