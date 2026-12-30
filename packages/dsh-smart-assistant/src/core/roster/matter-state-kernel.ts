/**
 * Pure state-transition and rollback-plan kernel for `MatterCoordinator`.
 *
 * Keeps continuation gating, workspace archive sync, pending-item answer/rollback patches,
 * specialist-child rollback, deliverable reconciliation, and archive/reopen transitions pure
 * and testable without Cordis, DSH, or disk I/O.
 *
 * @module src/core/roster/matter-state-kernel
 */
import type { DeliverableContractState, DispatchRecord, MatterPendingItem, MatterRecord, MatterStatus } from '../types.ts'
import {
  extractPendingItems,
  isActionablePendingLine,
  isActiveMatter,
  isMatterWithinContinuationWindow,
  isSubstantiveSummary,
  mergePendingItems,
  resolveDeliveredStatus,
  summarizeDeliverableConclusion,
  summarizeMatterReply,
} from './matters.ts'

export interface InspectedDeliverablesInput {
  readonly state?: DeliverableContractState | undefined
  readonly primary?: string | undefined
  readonly texts: readonly string[]
}

export function normalizeMatterTitleKey(value: string): string {
  return value.trim().replace(/\s+/gu, ' ').toLowerCase()
}

export interface MatterGateCandidate {
  readonly matterId: string
  readonly title: string
  readonly status: MatterStatus
  readonly updatedAt: string
  readonly archived: boolean
}

export function planOpenMatterGate(
  matters: readonly MatterRecord[],
  input: {
    readonly title: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly turnSiblingIds?: ReadonlySet<string>
    readonly nowMs: number
    readonly candidateLimit?: number
  },
): { readonly needsChoice: boolean; readonly candidates: readonly MatterGateCandidate[] } {
  if (input.matterId !== undefined && input.matterId.trim() !== '') return { needsChoice: false, candidates: [] }
  if (input.asNew === true) return { needsChoice: false, candidates: [] }
  const normalizedTitle = normalizeMatterTitleKey(input.title)
  if (matters.some(m => isActiveMatter(m) && normalizeMatterTitleKey(m.title) === normalizedTitle)) {
    return { needsChoice: false, candidates: [] }
  }
  const limit = input.candidateLimit ?? 15
  const candidates = matters
    .filter(matter => isMatterWithinContinuationWindow(matter, input.nowMs))
    .filter(matter => input.turnSiblingIds === undefined || !input.turnSiblingIds.has(matter.matterId))
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit)
    .map(matter => ({
      matterId: matter.matterId,
      title: matter.title,
      status: matter.status,
      updatedAt: matter.updatedAt,
      archived: !isActiveMatter(matter),
    }))
  return { needsChoice: candidates.length > 0, candidates }
}

/**
 * Compute bidirectional archive/reopen actions between `matters.json` and workspace archive state (BUG-224).
 */
export function planWorkspaceArchiveSync(
  matters: readonly MatterRecord[],
  prevArchivedSids: ReadonlySet<string>,
  nextArchivedSids: ReadonlySet<string>,
): {
  readonly toArchiveMatterIds: readonly string[]
  readonly toReopenMatterIds: readonly string[]
  readonly nextPrevArchivedSids: ReadonlySet<string>
} {
  const toArchiveMatterIds: string[] = []
  const toReopenMatterIds: string[] = []
  for (const matter of matters) {
    if (isActiveMatter(matter) && nextArchivedSids.has(matter.sessionId)) {
      toArchiveMatterIds.push(matter.matterId)
    } else if (!isActiveMatter(matter) && prevArchivedSids.has(matter.sessionId) && !nextArchivedSids.has(matter.sessionId)) {
      toReopenMatterIds.push(matter.matterId)
    }
  }
  return { toArchiveMatterIds, toReopenMatterIds, nextPrevArchivedSids: new Set(nextArchivedSids) }
}

export type AnswerMatterPendingPlan =
  | { readonly ok: false; readonly status: 404 | 409; readonly message: string }
  | {
    readonly ok: true
    readonly nextMatter: MatterRecord
    readonly rollbackSnapshot: MatterRecord
    readonly didClearAll: boolean
    readonly followupLines: readonly string[]
  }

export function planAnswerMatterPendingItems(
  current: MatterRecord,
  input: {
    readonly itemId?: string
    readonly answer?: string
    /** Batch form: typed answers keyed by pending-item id; clears ALL pending items in one plan. */
    readonly answers?: Readonly<Record<string, string>>
    readonly hasActiveQuestion: boolean
    readonly now: string
  },
): AnswerMatterPendingPlan {
  if (!isActiveMatter(current)) {
    return {
      ok: false,
      status: 409,
      message: `Matter ${current.matterId} was archived while resolving its session.`,
    }
  }
  const curItems = current.pendingItems ?? []
  const curTarget = input.itemId !== undefined ? curItems.find(item => item.id === input.itemId) : undefined
  if (input.itemId !== undefined && curTarget === undefined) {
    return { ok: false, status: 404, message: `Pending item not found: ${input.itemId}` }
  }
  if (curItems.length === 0) {
    return {
      ok: false,
      status: 409,
      message: `Matter ${current.matterId} has no pending items to answer.`,
    }
  }
  const batchAnswers = input.itemId === undefined ? input.answers : undefined
  if (batchAnswers !== undefined) {
    for (const key of Object.keys(batchAnswers)) {
      if (!curItems.some(item => item.id === key)) {
        return { ok: false, status: 404, message: `Pending item not found: ${key}` }
      }
    }
  }
  const curRemaining = batchAnswers !== undefined
    ? []
    : (curTarget !== undefined ? curItems.filter(item => item.id !== input.itemId) : [])
  const didClearAll = curRemaining.length === 0
  const answer = input.answer?.trim() ?? ''
  const heading = curTarget !== undefined
    ? `[专事待决项回复] ${curTarget.label}`
    : '[专事待决项回复] 我确认下列待决项按你的建议默认方案全部推进，不需要再逐项等我拍板：'
  const followupLines = curTarget !== undefined
    ? [heading, answer !== '' ? answer : '按你的建议默认方案处理，继续推进。']
    : batchAnswers !== undefined
      ? [
        heading,
        ...curItems.map((item, index) => {
          const typed = batchAnswers[item.id]?.trim() ?? ''
          return `${String(index + 1)}. ${item.label}：${typed !== '' ? typed : '按你的建议默认方案处理，继续推进。'}`
        }),
      ]
      : [heading, ...curItems.map((item, index) => `${String(index + 1)}. ${item.label}`)]
  return {
    ok: true,
    nextMatter: {
      ...current,
      updatedAt: input.now,
      pendingAnsweredAt: input.now,
      pendingItems: curRemaining,
      pendingQuestion: curRemaining.length > 0 || input.hasActiveQuestion,
      status: curRemaining.length === 0 && (current.status === 'pending_confirm' || current.status === 'turned')
        ? 'active'
        : current.status,
    },
    rollbackSnapshot: current,
    didClearAll,
    followupLines,
  }
}

export function applyAnswerPendingRollback(
  current: MatterRecord,
  rollbackSnapshot: MatterRecord,
): MatterRecord | undefined {
  if (!isActiveMatter(current)) return undefined
  const { pendingAnsweredAt: _pa, pendingItems: _pi, pendingQuestion: _pq, ...curBase } = current
  return {
    ...curBase,
    updatedAt: rollbackSnapshot.updatedAt,
    status: rollbackSnapshot.status,
    ...(rollbackSnapshot.pendingAnsweredAt !== undefined ? { pendingAnsweredAt: rollbackSnapshot.pendingAnsweredAt } : {}),
    ...(rollbackSnapshot.pendingItems !== undefined ? { pendingItems: rollbackSnapshot.pendingItems } : {}),
    ...(rollbackSnapshot.pendingQuestion !== undefined ? { pendingQuestion: rollbackSnapshot.pendingQuestion } : {}),
  }
}

/**
 * Roll back a failed specialist child spawn against the latest active Matter state (BUG-750).
 */
export function applyRollbackSpecialistChild(
  latest: MatterRecord,
  input: {
    readonly seatId: string
    readonly childSessionId: string
    readonly prevChildSessionId: string | undefined
    readonly dispatchId: string
    readonly hasLiveDeliverables: boolean
    readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
    readonly now: string
  },
): MatterRecord | undefined {
  if (!isActiveMatter(latest)) return undefined
  const { specialistChildren: oldChildren, ...matterRest } = latest
  const restChildren = oldChildren !== undefined && oldChildren[input.seatId] === input.childSessionId
    ? (() => {
      const { [input.seatId]: _removed, ...rest } = oldChildren
      return input.prevChildSessionId !== undefined ? { ...rest, [input.seatId]: input.prevChildSessionId } : rest
    })()
    : oldChildren
  const nextLinks = latest.linkedDispatchIds.filter(id => id !== input.dispatchId)
  const fallbackStatus = latest.status === 'active'
    ? resolveDeliveredStatus(input.hasLiveDeliverables, latest.deliverableState, 'turned')
    : latest.status
  return {
    ...matterRest,
    status: input.computeMatterStatus(latest.matterId, fallbackStatus),
    linkedDispatchIds: nextLinks,
    updatedAt: input.now,
    ...(restChildren !== undefined && Object.keys(restChildren).length > 0 ? { specialistChildren: restChildren } : {}),
  }
}

function sameMatterProjection(a: MatterRecord, b: MatterRecord): boolean {
  return a.status === b.status
    && a.summary === b.summary
    && (a.pendingQuestion === true) === (b.pendingQuestion === true)
    && a.deliverableState === b.deliverableState
    && JSON.stringify(a.deliverableDirs) === JSON.stringify(b.deliverableDirs)
    && JSON.stringify(a.pendingItems ?? []) === JSON.stringify(b.pendingItems ?? [])
}

function resolveSummaryCandidate(
  current: MatterRecord,
  reply: string | undefined,
  hasDeliverables: boolean,
  conclusion?: string,
): string | undefined {
  const existing = current.summary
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

function computeNextPendingItems(
  current: MatterRecord,
  newestDeliverableAt: number | undefined,
  inspected: InspectedDeliverablesInput | undefined,
  reply: string | undefined,
  clearAll: boolean,
): readonly MatterPendingItem[] {
  if (clearAll) return []
  const answeredStamp = current.pendingAnsweredAt
  const answeredSinceDelivery = answeredStamp !== undefined
    && newestDeliverableAt !== undefined
    && Date.parse(answeredStamp) >= newestDeliverableAt
  const deliverableTexts = answeredSinceDelivery ? [] : (inspected?.texts ?? [])
  return mergePendingItems(current.pendingItems, extractPendingItems([...deliverableTexts, reply]), false, {
    replaceDeliverables: !answeredSinceDelivery && inspected !== undefined,
  })
}

export function computeMatterSyncFromDispatch(
  current: MatterRecord,
  input: {
    readonly record: DispatchRecord
    readonly reply?: string
    readonly deliverableDirs: readonly string[]
    readonly hasLiveDeliverables: boolean
    readonly inspected?: InspectedDeliverablesInput
    readonly newestDeliverableAt?: number
    readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
    readonly now: string
  },
): MatterRecord | undefined {
  if (!isActiveMatter(current)) return undefined
  const linkedDispatchIds = current.linkedDispatchIds.includes(input.record.dispatchId)
    ? current.linkedDispatchIds
    : [...current.linkedDispatchIds, input.record.dispatchId]
  const effectiveState = input.inspected?.state ?? (!input.hasLiveDeliverables ? current.deliverableState : undefined)
  const fallback: MatterStatus = input.record.status === 'done'
    ? resolveDeliveredStatus(input.hasLiveDeliverables, effectiveState, current.status)
    : input.record.status === 'waiting_approval'
      ? 'waiting_approval'
      : input.record.status === 'error'
        ? resolveDeliveredStatus(input.hasLiveDeliverables, effectiveState, current.status === 'active' ? 'turned' : current.status)
        : 'active'
  const status = input.computeMatterStatus(current.matterId, fallback)
  const conclusion = input.inspected?.primary !== undefined
    ? summarizeDeliverableConclusion(input.inspected.primary)
    : undefined
  const summary = resolveSummaryCandidate(current, input.reply, input.hasLiveDeliverables, conclusion)
  const pendingItems = computeNextPendingItems(
    current,
    input.newestDeliverableAt,
    input.inspected,
    input.reply,
    input.inspected?.state === 'confirmed' || status === 'delivered',
  )
  return {
    ...current,
    status,
    updatedAt: input.now,
    linkedDispatchIds,
    deliverableDirs: input.deliverableDirs,
    ...(input.inspected?.state !== undefined ? { deliverableState: input.inspected.state } : {}),
    pendingItems,
    ...(pendingItems.length > 0 ? { pendingQuestion: true } : {}),
    ...(summary !== undefined ? { summary } : {}),
  }
}

export function computeMatterTurnEnd(
  current: MatterRecord,
  input: {
    readonly reply?: string
    readonly deliverableDirs: readonly string[]
    readonly hasLiveDeliverables: boolean
    readonly inspected?: InspectedDeliverablesInput
    readonly newestDeliverableAt?: number
    readonly hasActiveQuestion: boolean
    readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
    readonly now: string
  },
): MatterRecord | undefined {
  if (!isActiveMatter(current)) return undefined
  const effectiveState = input.inspected?.state ?? (!input.hasLiveDeliverables ? current.deliverableState : undefined)
  const status = input.computeMatterStatus(
    current.matterId,
    resolveDeliveredStatus(input.hasLiveDeliverables, effectiveState, current.status),
  )
  const conclusion = input.inspected?.primary !== undefined
    ? summarizeDeliverableConclusion(input.inspected.primary)
    : undefined
  const summary = resolveSummaryCandidate(current, input.reply, input.hasLiveDeliverables, conclusion)
  const pendingItems = computeNextPendingItems(
    current,
    input.newestDeliverableAt,
    input.inspected,
    input.reply,
    status === 'delivered',
  )
  return {
    ...current,
    status,
    updatedAt: input.now,
    deliverableDirs: input.deliverableDirs,
    ...(input.inspected?.state !== undefined ? { deliverableState: input.inspected.state } : {}),
    pendingItems,
    pendingQuestion: pendingItems.length > 0 || input.hasActiveQuestion,
    ...(summary !== undefined ? { summary } : {}),
  }
}

export function computeMatterReconcileTransition(
  current: MatterRecord,
  input: {
    readonly isWorkspaceArchived: boolean
    readonly deliverableDirs: readonly string[]
    readonly hasLiveDeliverables: boolean
    readonly inspected?: InspectedDeliverablesInput
    readonly newestDeliverableAt?: number
    readonly turnInFlight: boolean
    readonly hasActiveQuestion: boolean
    readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
    readonly now: string
  },
): MatterRecord | undefined {
  if (!isActiveMatter(current)) return undefined
  if (input.isWorkspaceArchived) {
    return { ...current, archivedFromStatus: current.status, status: 'archived', updatedAt: input.now }
  }
  const effectiveState = input.inspected?.state ?? (!input.hasLiveDeliverables ? current.deliverableState : undefined)
  const rawDerived = resolveDeliveredStatus(input.hasLiveDeliverables, effectiveState, current.status)
  const answeredSinceDelivery = current.pendingAnsweredAt !== undefined
    && input.newestDeliverableAt !== undefined
    && Date.parse(current.pendingAnsweredAt) >= input.newestDeliverableAt
  const preAnswerDraftSuppressed = rawDerived === 'pending_confirm'
    && answeredSinceDelivery
    && (current.pendingItems ?? []).length === 0
    && !input.hasActiveQuestion
  const derived = preAnswerDraftSuppressed
    ? (current.status === 'pending_confirm' ? 'turned' : current.status)
    : rawDerived
  const status = input.computeMatterStatus(
    current.matterId,
    (input.turnInFlight && derived !== 'pending_confirm')
      || (!input.hasLiveDeliverables && (current.status === 'active' || current.status === 'pending_confirm'))
      ? current.status
      : derived,
  )
  const conclusion = input.inspected?.primary !== undefined
    ? summarizeDeliverableConclusion(input.inspected.primary)
    : undefined
  const summary = resolveSummaryCandidate(current, undefined, input.hasLiveDeliverables, conclusion)
  const contractConfirmed = input.inspected?.state === 'confirmed' || status === 'delivered'
  const pendingItems = !input.hasLiveDeliverables && !contractConfirmed
    ? (current.pendingItems ?? []).filter(item => item.source !== 'deliverable' && isActionablePendingLine(item.label))
    : computeNextPendingItems(current, input.newestDeliverableAt, input.inspected, undefined, contractConfirmed)
  const { deliverableState: _previousState, summary: _previousSummary, ...base } = current
  const repairedSummary = conclusion === undefined && /^>\s*/u.test(current.summary ?? '') ? undefined : summary
  const next: MatterRecord = {
    ...base,
    status,
    deliverableDirs: input.deliverableDirs,
    ...(input.inspected?.state !== undefined ? { deliverableState: input.inspected.state } : {}),
    pendingItems,
    pendingQuestion: (contractConfirmed ? false : current.pendingQuestion === true) || pendingItems.length > 0 || input.hasActiveQuestion,
    ...(repairedSummary !== undefined ? { summary: repairedSummary } : {}),
  }
  if (sameMatterProjection(current, next)) return undefined
  return { ...next, updatedAt: input.now }
}

/**
 * Pure archive guard enforcing BUG-728 (idempotent), BUG-752 (re-check inside lock),
 * and BUG-1110 (native unarchive arriving during await wins).
 */
export function computeArchiveMatterTransition(
  latest: MatterRecord,
  input: {
    readonly requireWorkspaceArchived?: boolean
    readonly isWorkspaceArchivedNow: boolean
    readonly now: string
  },
): MatterRecord | undefined {
  if (!isActiveMatter(latest)) return undefined
  if (input.requireWorkspaceArchived === true && !input.isWorkspaceArchivedNow) return undefined
  return {
    ...latest,
    archivedFromStatus: latest.status,
    status: 'archived',
    updatedAt: input.now,
  }
}

export function computeReopenMatterTransition(
  latest: MatterRecord,
  input: {
    readonly hasLiveDeliverables: boolean
    readonly inspected?: InspectedDeliverablesInput
    readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
    readonly now: string
  },
): MatterRecord | undefined {
  if (isActiveMatter(latest)) return undefined
  const { archivedFromStatus, ...rest } = latest
  const baseStatus: MatterStatus = (latest.pendingItems?.length ?? 0) > 0 || latest.pendingQuestion === true
    ? 'pending_confirm'
    : input.hasLiveDeliverables
      ? resolveDeliveredStatus(input.hasLiveDeliverables, input.inspected?.state, 'turned')
      : (archivedFromStatus === 'delivered' || latest.deliverableState === 'confirmed')
        ? 'delivered'
        : 'turned'
  return {
    ...rest,
    status: input.computeMatterStatus(latest.matterId, baseStatus),
    updatedAt: input.now,
  }
}
