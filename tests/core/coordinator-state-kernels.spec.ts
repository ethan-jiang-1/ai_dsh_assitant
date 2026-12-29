/**
 * Exhaustive pure state-machine test matrix for the 3 extracted coordinator kernels (`S-C1`):
 * - `dispatch-state-kernel.ts`
 * - `matter-state-kernel.ts`
 * - `seat-state-kernel.ts`
 */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  applyAnswerPendingRollback,
  applyDispatchMilestone,
  applyRollbackSpecialistChild,
  applyVerificationOutcomeToDispatch,
  cleanupDispatchTrackingInKernel,
  commitSettlementFlushOutcome,
  computeArchiveMatterTransition,
  computeMatterReconcileTransition,
  computeMatterStatusFromDispatches,
  computeMatterSyncFromDispatch,
  computeMatterTurnEnd,
  computeReopenMatterTransition,
  createDispatchKernelState,
  doesSeatUpdateRequireBlankSession,
  parseAuthorizedDirsInput,
  planAnswerMatterPendingItems,
  planCloneSeatTransaction,
  planCreateSeatTransaction,
  planDismissDispatch,
  planInterruptOpenDispatchesForMatter,
  planNewSeatManifestRollback,
  planOpenMatterGate,
  planRestoreSeatSpec,
  planSettlementFlushPreCheck,
  planToggleSeatDisabledTransaction,
  planUpdateSeatTransaction,
  planWorkspaceArchiveSync,
  rehydrateDispatchKernelState,
  settleDispatchInKernel,
  transitionDispatchApprovalDecided,
  transitionDispatchResumeAfterInteraction,
  transitionDispatchWaitingApproval,
  validateCloneSeatInput,
  type CabinetManifest,
  type DispatchKernelState,
  type DispatchRecord,
  type MatterRecord,
  type SeatSpec,
} from 'cabinet-core'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeDispatch(overrides: Partial<DispatchRecord> = {}): DispatchRecord {
  return {
    dispatchId: 'dsp-1',
    fromSeatId: 'seat-lead',
    fromSessionId: 'sess-lead',
    toSeatId: 'seat-analyst',
    toDisplayName: 'Analyst',
    toSessionId: 'sess-child-1',
    executionMode: 'subagent',
    childSessionId: 'sess-child-1',
    title: 'Q3 review',
    status: 'running',
    queuedAt: '2026-12-01T00:00:00.000Z',
    startedAt: '2026-12-01T00:00:01.000Z',
    ...overrides,
  }
}

function makeMatter(overrides: Partial<MatterRecord> = {}): MatterRecord {
  return {
    matterId: 'mtr-1',
    title: 'Q3 Margin Audit',
    originSessionId: 'sess-lead',
    sessionId: 'sess-mtr-1',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    linkedDispatchIds: [],
    deliverableDirs: [],
    ...overrides,
  }
}

function makeSeat(overrides: Partial<SeatSpec> = {}): SeatSpec {
  return {
    id: 'seat-lead',
    displayName: 'Lead',
    roleSummary: 'Coordinator',
    preset: 'cabinet-general',
    clearance: 'confidential',
    canDispatch: true,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'L',
    color: '#0f766e',
    primary: true,
    ...overrides,
  }
}

function makeBoundaries() {
  const root = mkdtempSync(join(tmpdir(), 'kernel-test-'))
  tempDirs.push(root)
  const userHome = join(root, 'home')
  const dshHome = join(root, 'dsh')
  const dataDir = join(dshHome, 'cabinet')
  const allowedDir = join(root, 'biz')
  mkdirSync(userHome, { recursive: true })
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(allowedDir, { recursive: true })
  return { boundaries: { userHome, dshHome, dataDir }, allowedDir }
}

describe('dispatch-state-kernel', () => {
  it('rehydrates records, computes matter status, and never pre-promotes queued siblings on cleanup (BUG-1031)', () => {
    const running = makeDispatch({ dispatchId: 'd1', matterId: 'm1', toSessionId: 's1', childSessionId: 's1', status: 'running' })
    const { childSessionId: _drop, ...queuedBase } = makeDispatch({ dispatchId: 'd2', matterId: 'm1', toSessionId: 's1', status: 'queued' })
    const queued: DispatchRecord = queuedBase
    const base = createDispatchKernelState([running, queued])
    const state: DispatchKernelState = {
      ...base,
      asyncDispatchIds: new Set(['d1', 'd2']),
      activeDispatchBySession: new Map([['s1', 'd1']]),
      latestReplyByDispatch: new Map([['d1', 'draft']]),
      waitingNoticeSent: new Set(['d1']),
    }
    expect(computeMatterStatusFromDispatches(state.dispatches, 'm1', 'turned')).toBe('active')

    const cleaned = cleanupDispatchTrackingInKernel(state, 'd1', 's1')
    expect(cleaned.nextState.activeDispatchBySession.get('s1')).toBeUndefined()
    expect(cleaned.nextState.dispatches.get('d2')?.status).toBe('queued')
    expect(cleaned.nextState.asyncDispatchIds.has('d1')).toBe(false)
    expect(cleaned.nextState.asyncDispatchIds.has('d2')).toBe(true)
    expect(cleaned.releaseWriteOwnershipSessionIds).toContain('s1')

    const rehydrated = rehydrateDispatchKernelState(cleaned.nextState, [queued])
    expect([...rehydrated.dispatches.keys()]).toEqual(['d2'])
  })

  it('produces an exact rollback snapshot for dismissDispatch covering all ledgers', () => {
    const d1 = makeDispatch({ dispatchId: 'd1', toSessionId: 's1', childSessionId: 'c1' })
    const d2 = makeDispatch({ dispatchId: 'd2', toSessionId: 's2', childSessionId: 'c2' })
    const state: DispatchKernelState = {
      ...createDispatchKernelState([d1, d2]),
      asyncDispatchIds: new Set(['d1']),
      subagentActivationDispatchIds: new Set(['d1']),
      activeDispatchBySession: new Map([['c1', 'd1'], ['c2', 'd2']]),
      latestReplyByDispatch: new Map([['d1', 'hi']]),
      waitingNoticeSent: new Set(['d1']),
      pendingSettlements: new Map([['sess-lead', [{ record: d1, reply: 'hi' }, { record: d2, reply: 'ok' }]]]),
      consecutiveWakes: new Map([['sess-lead', 1]]),
    }
    expect(planDismissDispatch(state, 'missing')).toEqual({ found: false })
    const plan = planDismissDispatch(state, 'd1')
    expect(plan.found).toBe(true)
    if (!plan.found) return
    expect(plan.nextState.dispatches.has('d1')).toBe(false)
    expect(plan.nextState.activeDispatchBySession.has('c1')).toBe(false)
    expect(plan.nextState.pendingSettlements.get('sess-lead')?.map(e => e.record.dispatchId)).toEqual(['d2'])
    expect(plan.rollbackState).toBe(state)
    expect(plan.rollbackState.dispatches.has('d1')).toBe(true)
    expect(plan.rollbackState.pendingSettlements.get('sess-lead')).toHaveLength(2)
    expect(plan.releaseWriteOwnershipSessionIds).toEqual(expect.arrayContaining(['c1', 's1']))
  })

  it('dedupes milestones and clears stale verification receipt SHA on failure', () => {
    const d1 = makeDispatch({ dispatchId: 'd1', childSessionId: 'c1', verificationReceiptSha256: 'a'.repeat(64) })
    const state: DispatchKernelState = {
      ...createDispatchKernelState([d1]),
      activeDispatchBySession: new Map([['c1', 'd1']]),
    }
    const m1 = applyDispatchMilestone(state, {
      sessionId: 'c1', toolName: 'write', touchedDeliverable: true, milestoneLabels: {}, now: 't1',
    })
    expect(m1.changed).toBe(true)
    const m2 = applyDispatchMilestone(m1.nextState, {
      sessionId: 'c1', toolName: 'write', touchedDeliverable: true, milestoneLabels: {}, now: 't2',
    })
    expect(m2.changed).toBe(false)

    const vFail = applyVerificationOutcomeToDispatch(m1.nextState, {
      sessionId: 'c1', ok: false, figuresCount: 0, citationsCount: 0, now: 't3',
    })
    expect(vFail.changed).toBe(true)
    expect(vFail.nextState.dispatches.get('d1')?.verificationReceiptSha256).toBeUndefined()

    const vOk = applyVerificationOutcomeToDispatch(vFail.nextState, {
      sessionId: 'c1', ok: true, figuresCount: 2, citationsCount: 3, receiptSha256: 'b'.repeat(64), now: 't4',
    })
    expect(vOk.nextState.dispatches.get('d1')?.verificationReceiptSha256).toBe('b'.repeat(64))
    expect(vOk.nextState.dispatches.get('d1')?.steps?.at(-1)?.label).toBe('交付核验通过（2 项金额 · 3 处引用）')
  })

  it('handles subagent auto-reject, waiting_approval round clearing (BUG-1045), and settlement retargeting', () => {
    const sub = makeDispatch({ dispatchId: 'd-sub', executionMode: 'subagent', childSessionId: 'c1' })
    const subState: DispatchKernelState = {
      ...createDispatchKernelState([sub]),
      asyncDispatchIds: new Set(['d-sub']),
      activeDispatchBySession: new Map([['c1', 'd-sub']]),
    }
    expect(transitionDispatchWaitingApproval(subState, {
      sessionId: 'c1', reason: 'approval_asked:write', now: 't1',
    }).kind).toBe('subagent_auto_reject')

    const rej = transitionDispatchApprovalDecided(subState, {
      sessionId: 'c1',
      outcome: 'rejected',
      pendingInteractionsCount: 0,
      neverApprovalRejectedStep: 'auto-rejected',
      approvalRejectedStep: 'rejected',
      now: 't2',
    })
    expect(rej.changed).toBe(true)
    expect(rej.nextState.dispatches.get('d-sub')?.steps?.at(-1)?.label).toBe('auto-rejected')

    const wait1 = transitionDispatchWaitingApproval(rej.nextState, {
      sessionId: 'c1', reason: 'ask_user_question', now: 't3',
    })
    expect(wait1.kind).toBe('transitioned')
    if (wait1.kind !== 'transitioned') return
    expect(wait1.enqueueWaitingNotice).toBe(true)
    const withNotice: DispatchKernelState = {
      ...wait1.nextState,
      waitingNoticeSent: new Set(['d-sub']),
      pendingSettlements: new Map([['sess-lead', [{ record: wait1.updated, reply: '' }]]]),
    }
    // Blocked while other interactions are pending.
    expect(transitionDispatchResumeAfterInteraction(withNotice, {
      sessionId: 'c1', resolution: 'answered', pendingInteractionsCount: 1, approvalRejectedStep: 'rejected', now: 't4',
    }).changed).toBe(false)

    const resumed = transitionDispatchResumeAfterInteraction(withNotice, {
      sessionId: 'c1', resolution: 'answered', pendingInteractionsCount: 0, approvalRejectedStep: 'rejected', now: 't4',
    })
    expect(resumed.changed).toBe(true)
    expect(resumed.nextState.waitingNoticeSent.has('d-sub')).toBe(false)
    expect(resumed.nextState.pendingSettlements.get('sess-lead')?.[0]?.decisionOutcome).toBe('answered')
    const wait2 = transitionDispatchWaitingApproval(resumed.nextState, {
      sessionId: 'c1', reason: 'ask_user_question', now: 't5',
    })
    expect(wait2.kind === 'transitioned' && wait2.enqueueWaitingNotice).toBe(true)
  })

  it('settles monotonically, interrupts matter dispatches, breaks wake loops, and commits live counter (BUG-991/992/1049)', () => {
    const d1 = makeDispatch({ dispatchId: 'd1', matterId: 'm1', childSessionId: 'c1', taintProvenance: 'web-tainted' })
    const d2 = makeDispatch({ dispatchId: 'd2', matterId: 'm1', childSessionId: 'c2', status: 'queued' })
    const base: DispatchKernelState = {
      ...createDispatchKernelState([d1, d2]),
      activeDispatchBySession: new Map([['c1', 'd1']]),
      pendingSettlements: new Map([['sess-lead', [{ record: d1, reply: 'r1' }]]]),
      consecutiveWakes: new Map([['sess-lead', 2]]),
    }
    const settled = settleDispatchInKernel(base, {
      dispatchId: 'd1', sessionId: 'c1', rawReply: 'done', untrustedSession: false, mode: 'sync', now: 't1',
    })
    expect(settled.settled).toBe(true)
    if (!settled.settled) return
    expect(settled.updated.taintProvenance).toBe('web-tainted')

    // Async settle must also remain monotonically tainted and strip any stale error reason.
    const asyncTainted = makeDispatch({
      dispatchId: 'd-async',
      childSessionId: 'c-async',
      taintProvenance: 'web-tainted',
      reason: 'prior transient failure',
    })
    const asyncSettled = settleDispatchInKernel({
      ...createDispatchKernelState([asyncTainted]),
      activeDispatchBySession: new Map([['c-async', 'd-async']]),
    }, {
      dispatchId: 'd-async',
      sessionId: 'c-async',
      rawReply: 'clean text',
      targetPreset: 'cabinet-general',
      untrustedSession: false,
      mode: 'async',
      now: 't1b',
    })
    expect(asyncSettled.settled).toBe(true)
    if (asyncSettled.settled) {
      expect(asyncSettled.updated.taintProvenance).toBe('web-tainted')
      expect(asyncSettled.updated.reason).toBeUndefined()
    }

    // Terminal and queued dispatches reject milestones; terminal dispatches ignore waiting/approval transitions.
    for (const status of ['done', 'error', 'interrupted'] as const) {
      const term = makeDispatch({ dispatchId: `d-term-${status}`, executionMode: 'subagent', childSessionId: 'c-term', status })
      const termState: DispatchKernelState = {
        ...createDispatchKernelState([term]),
        asyncDispatchIds: new Set([term.dispatchId]),
        activeDispatchBySession: new Map([['c-term', term.dispatchId]]),
      }
      expect(applyDispatchMilestone(termState, {
        sessionId: 'c-term', toolName: 'write', touchedDeliverable: true, milestoneLabels: {}, now: 't',
      }).changed, status).toBe(false)
      expect(transitionDispatchWaitingApproval(termState, {
        sessionId: 'c-term', reason: 'ask_user_question', now: 't',
      }).kind, status).toBe('noop')
      expect(transitionDispatchApprovalDecided(termState, {
        sessionId: 'c-term',
        outcome: 'rejected',
        pendingInteractionsCount: 0,
        neverApprovalRejectedStep: 'auto-rejected',
        approvalRejectedStep: 'rejected',
        now: 't',
      }).changed, status).toBe(false)
    }
    const queuedState: DispatchKernelState = {
      ...createDispatchKernelState([d2]),
      activeDispatchBySession: new Map([['c2', 'd2']]),
    }
    expect(applyDispatchMilestone(queuedState, {
      sessionId: 'c2', toolName: 'write', touchedDeliverable: true, milestoneLabels: {}, now: 't',
    }).changed).toBe(false)

    const breaker = planSettlementFlushPreCheck(settled.nextState, 'sess-lead', {
      isArchived: false, maxConsecutiveWakes: 2,
    })
    expect(breaker.kind).toBe('circuit_break')

    // Simulate human turn resetting counter while resolveAgent was in flight (BUG-1049).
    const resetDuringAwait: DispatchKernelState = {
      ...settled.nextState,
      consecutiveWakes: new Map([['sess-lead', 0]]),
    }
    const committed = commitSettlementFlushOutcome(resetDuringAwait, 'sess-lead', {
      batchIds: new Set(['d1']), outcome: 'delivered', deliveredRecords: [settled.updated],
    })
    expect(committed.consecutiveWakes.get('sess-lead')).toBe(1)
    expect(committed.pendingSettlements.size).toBe(0)

    const interrupted = planInterruptOpenDispatchesForMatter(committed, 'm1', 't2')
    expect(interrupted.interruptedCount).toBe(1)
    expect(interrupted.nextState.dispatches.get('d2')?.status).toBe('interrupted')
  })
})

describe('matter-state-kernel', () => {
  it('syncs archive/reopen bidirectionally (BUG-224) and gates openMatter continuation', () => {
    const active = makeMatter({ matterId: 'm-a', sessionId: 's-a', status: 'active', updatedAt: '2026-12-20T00:00:00.000Z' })
    const archived = makeMatter({ matterId: 'm-b', sessionId: 's-b', status: 'archived', updatedAt: '2026-12-21T00:00:00.000Z' })
    const sync = planWorkspaceArchiveSync([active, archived], new Set(['s-b']), new Set(['s-a']))
    expect(sync.toArchiveMatterIds).toEqual(['m-a'])
    expect(sync.toReopenMatterIds).toEqual(['m-b'])

    const gate = planOpenMatterGate([active, archived], {
      title: 'Brand New', nowMs: Date.parse('2026-12-22T00:00:00.000Z'),
    })
    expect(gate.needsChoice).toBe(true)
    expect(gate.candidates.map(c => c.matterId)).toEqual(['m-b', 'm-a'])

    const siblingSkipped = planOpenMatterGate([active], {
      title: 'Brand New', turnSiblingIds: new Set(['m-a']), nowMs: Date.parse('2026-12-22T00:00:00.000Z'),
    })
    expect(siblingSkipped.needsChoice).toBe(false)
  })

  it('plans pending-item answer + rollback safely (skipping rollback if archived concurrently)', () => {
    const m = makeMatter({
      status: 'pending_confirm',
      pendingQuestion: true,
      pendingItems: [{ id: 'pi-1', label: 'Confirm scope', source: 'deliverable' }],
    })
    const plan = planAnswerMatterPendingItems(m, { itemId: 'pi-1', answer: 'Go', hasActiveQuestion: false, now: '2026-12-02T00:00:00.000Z' })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.didClearAll).toBe(true)
    expect(plan.nextMatter.status).toBe('active')
    expect(plan.nextMatter.pendingItems).toEqual([])
    expect(applyAnswerPendingRollback(plan.nextMatter, plan.rollbackSnapshot)?.pendingItems).toEqual(m.pendingItems)
    expect(applyAnswerPendingRollback({ ...plan.nextMatter, status: 'archived' }, plan.rollbackSnapshot)).toBeUndefined()
  })

  it('rolls back specialist child (BUG-750), suppresses pre-answer draft on reconcile, and enforces BUG-728/752/1110 archive guards', () => {
    const m = makeMatter({
      linkedDispatchIds: ['d1', 'd2'],
      specialistChildren: { 'seat-a': 'c-new', 'seat-b': 'c-other' },
    })
    const rolled = applyRollbackSpecialistChild(m, {
      seatId: 'seat-a',
      childSessionId: 'c-new',
      prevChildSessionId: 'c-old',
      dispatchId: 'd1',
      hasLiveDeliverables: false,
      computeMatterStatus: (_id, fb) => fb,
      now: '2026-12-03T00:00:00.000Z',
    })
    expect(rolled?.specialistChildren).toEqual({ 'seat-a': 'c-old', 'seat-b': 'c-other' })
    expect(rolled?.linkedDispatchIds).toEqual(['d2'])

    const synced = computeMatterSyncFromDispatch(m, {
      record: makeDispatch({ dispatchId: 'd3', status: 'done' }),
      reply: 'Done summary',
      deliverableDirs: ['deliverables/q3'],
      hasLiveDeliverables: false,
      computeMatterStatus: (_id, fb) => fb,
      now: '2026-12-03T00:00:01.000Z',
    })
    expect(synced?.linkedDispatchIds).toContain('d3')

    const ended = computeMatterTurnEnd(m, {
      reply: 'Waiting',
      deliverableDirs: [],
      hasLiveDeliverables: false,
      hasActiveQuestion: true,
      computeMatterStatus: (_id, fb) => fb,
      now: '2026-12-03T00:00:02.000Z',
    })
    expect(ended?.pendingQuestion).toBe(true)

    const preAnswer = makeMatter({
      status: 'pending_confirm',
      deliverableState: 'draft',
      pendingAnsweredAt: '2026-12-05T00:00:00.000Z',
      pendingItems: [],
      summary: '> quoted line',
    })
    const reconciled = computeMatterReconcileTransition(preAnswer, {
      isWorkspaceArchived: false,
      deliverableDirs: ['deliverables/q3'],
      hasLiveDeliverables: true,
      inspected: { state: 'draft', texts: [] },
      newestDeliverableAt: Date.parse('2026-12-04T00:00:00.000Z'),
      turnInFlight: false,
      hasActiveQuestion: false,
      computeMatterStatus: (_id, fb) => fb,
      now: '2026-12-06T00:00:00.000Z',
    })
    expect(reconciled?.status).toBe('turned')
    expect(reconciled?.summary).toBeUndefined()

    // BUG-728 / BUG-1110 guards
    expect(computeArchiveMatterTransition({ ...m, status: 'archived' }, { isWorkspaceArchivedNow: true, now: 't' })).toBeUndefined()
    expect(computeArchiveMatterTransition(m, {
      requireWorkspaceArchived: true, isWorkspaceArchivedNow: false, now: 't',
    })).toBeUndefined()
    const archived = computeArchiveMatterTransition(m, {
      requireWorkspaceArchived: true, isWorkspaceArchivedNow: true, now: 't',
    })
    expect(archived?.status).toBe('archived')
    expect(archived?.archivedFromStatus).toBe('active')

    const reopened = computeReopenMatterTransition(archived!, {
      hasLiveDeliverables: false, computeMatterStatus: (_id, fb) => fb, now: 't2',
    })
    expect(reopened?.status).toBe('turned')
  })
})

describe('seat-state-kernel', () => {
  it('validates create, clone (BUG-860), toggle, and primary protection with exact error codes', () => {
    const { boundaries, allowedDir } = makeBoundaries()
    const lead = makeSeat({ id: 'seat-lead', primary: true })
    const manifest: CabinetManifest = { schemaVersion: 1, revision: 3, seats: [lead] }

    expect(parseAuthorizedDirsInput([{ path: allowedDir, mode: 'read' }], boundaries)).toHaveLength(1)
    expect(parseAuthorizedDirsInput([{ path: boundaries.dshHome, mode: 'read' }], boundaries)).toBeUndefined()

    const created = planCreateSeatTransaction(manifest, {
      id: 'seat-ops',
      displayName: 'Ops',
      preset: 'cabinet-external',
      clearance: 'internal',
      expectedRevision: 3,
      badge: 'ABCDEF',
      routing: { whenToConsult: '  pricing  ' },
      authorizedDirs: [{ path: allowedDir, mode: 'read', classification: 'internal' }],
    }, { boundaries, autoConnectEnabled: true, liveToolNames: [] })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.updatedPrimary?.canConsult).toEqual(['seat-ops'])
    expect(created.nextSeat.badge).toBe('ABCD')
    expect(created.nextSeat.routing).toEqual({ whenToConsult: 'pricing' })

    const badRouting = planCreateSeatTransaction(manifest, {
      id: 'seat-rt',
      displayName: 'Rt',
      preset: 'cabinet-general',
      clearance: 'internal',
      routing: { typicalOutputs: [123] },
    }, { boundaries, autoConnectEnabled: true, liveToolNames: [] })
    expect(badRouting.ok).toBe(false)
    if (!badRouting.ok) expect(badRouting.errorCode).toBe('invalid_request')

    const badCap = planCreateSeatTransaction(manifest, {
      id: 'seat-bad',
      displayName: 'Bad',
      preset: 'cabinet-external',
      clearance: 'internal',
      capabilities: { tools: { disableNativeTools: ['cabinet_ask'] } },
    }, { boundaries, autoConnectEnabled: true, liveToolNames: [] })
    expect(badCap.ok).toBe(false)
    if (!badCap.ok) expect(badCap.errorCode).toBe('invalid_capabilities')

    const cloneSrc = makeSeat({
      id: 'seat-src',
      primary: false,
      preset: 'cabinet-general',
      knowledge: [{ id: 'k1', title: 'Private', scope: 'seat', path: 'kb/private', classification: 'internal', trust: 'curated' }],
    })
    const cloned = planCloneSeatTransaction({ schemaVersion: 1, revision: 1, seats: [lead, cloneSrc] }, {
      sourceSeatId: 'seat-src', id: 'seat-copy', displayName: 'Copy',
    }, { autoConnectEnabled: true, sourceSoulContent: '# Soul', targetSoulExists: false, targetMemoryExists: false })
    expect(cloned.ok).toBe(true)
    if (cloned.ok) expect(cloned.nextSeat.knowledge).toBeUndefined()

    const staleClone = validateCloneSeatInput(manifest, {
      expectedRevision: 999, sourceSeatId: 'missing', id: 'seat-new', displayName: '',
    })
    expect(staleClone.ok).toBe(false)
    if (!staleClone.ok) expect(staleClone.errorCode).toBe('revision_conflict')
    const missingSrcClone = validateCloneSeatInput(manifest, {
      expectedRevision: 3, sourceSeatId: 'missing', id: 'seat-new', displayName: '',
    })
    expect(missingSrcClone.ok).toBe(false)
    if (!missingSrcClone.ok) expect(missingSrcClone.errorCode).toBe('seat_not_found')

    const primaryToggle = planToggleSeatDisabledTransaction(manifest, { seatId: 'seat-lead', isSeatBusy: false })
    expect(primaryToggle.ok).toBe(false)
    if (!primaryToggle.ok) expect(primaryToggle.errorCode).toBe('primary_immutable')

    const busyToggle = planToggleSeatDisabledTransaction(
      { schemaVersion: 1, revision: 1, seats: [lead, { ...cloneSrc, currentSessionId: 's-busy' }] },
      { seatId: 'seat-src', isSeatBusy: true },
    )
    expect(busyToggle.ok).toBe(false)
    if (!busyToggle.ok) expect(busyToggle.errorCode).toBe('seat_busy')
  })

  it('enforces BUG-148 clamp, BUG-659 cross-tier deny convergence, BUG-827/828 blank check, disabled strip, and BUG-142/381 rollback', () => {
    const { boundaries } = makeBoundaries()
    const lead = makeSeat({ id: 'seat-lead', primary: true })
    const liveSeat = makeSeat({
      id: 'seat-worker',
      primary: false,
      canDispatch: false,
      preset: 'cabinet-general',
      clearance: 'confidential',
      currentSessionId: 'sess-live',
      capabilities: { tools: { calc: true, sessionRecall: true, disableNativeTools: ['schedule_create'] } },
    })
    const m: CabinetManifest = { schemaVersion: 1, revision: 5, seats: [lead, liveSeat] }

    expect(doesSeatUpdateRequireBlankSession(m, { seatId: 'seat-worker', clearance: 'internal' }, {
      boundaries, liveToolNames: [],
    })).toBe(true)
    const needRotate = planUpdateSeatTransaction(m, { seatId: 'seat-worker', clearance: 'internal' }, {
      boundaries, liveToolNames: [], isBlankSession: false, isSeatBusy: false,
    })
    expect(needRotate.ok).toBe(false)
    if (!needRotate.ok) expect(needRotate.errorCode).toBe('rotation_required')

    // BUG-148 clamp + BUG-659 cross-tier deny-list convergence onto cabinet-external
    const clampedSwitch = planUpdateSeatTransaction(m, {
      seatId: 'seat-worker', preset: 'cabinet-external', clearance: 'internal',
    }, { boundaries, liveToolNames: [], isSeatBusy: false })
    expect(clampedSwitch.ok).toBe(true)
    if (clampedSwitch.ok) {
      expect(clampedSwitch.updated.capabilities?.tools?.calc).toBeUndefined()
      expect(clampedSwitch.updated.capabilities?.tools?.sessionRecall).toBeUndefined()
    }

    const crossTier = planUpdateSeatTransaction(m, {
      seatId: 'seat-worker',
      preset: 'cabinet-external',
      clearance: 'internal',
      hasCapabilities: true,
      capabilities: { tools: { disableNativeTools: ['schedule_create'] } },
    }, {
      boundaries, liveToolNames: [], isSeatBusy: false,
    })
    expect(crossTier.ok).toBe(true)
    if (crossTier.ok) expect(crossTier.convergedAway).toContain('schedule_create')

    const disabledPreset = planUpdateSeatTransaction(
      { schemaVersion: 1, revision: 1, seats: [lead, { ...liveSeat, disabled: true }] },
      { seatId: 'seat-worker', preset: 'cabinet-external', clearance: 'internal' },
      { boundaries, liveToolNames: [], isSeatBusy: false },
    )
    expect(disabledPreset.ok).toBe(true)
    if (disabledPreset.ok) {
      expect(disabledPreset.archivedDisabledSid).toBe('sess-live')
      expect(disabledPreset.updated.currentSessionId).toBeUndefined()
      expect(disabledPreset.needsScheduleSyncAfterArchive).toBe(true)
      expect(disabledPreset.needsScheduleSyncAfterToggle).toBe(false)
    }

    const reEnable = planToggleSeatDisabledTransaction(
      { schemaVersion: 1, revision: 1, seats: [lead, { ...liveSeat, disabled: true }] },
      { seatId: 'seat-worker', isSeatBusy: false },
    )
    expect(reEnable.ok).toBe(true)
    if (reEnable.ok) {
      expect(reEnable.needsScheduleSyncAfterArchive).toBe(false)
      expect(reEnable.needsScheduleSyncAfterToggle).toBe(true)
    }

    const rolledNew = planNewSeatManifestRollback(
      { schemaVersion: 1, revision: 2, seats: [{ ...lead, canConsult: ['seat-x'] }, makeSeat({ id: 'seat-x', primary: false })] },
      'seat-x',
      'seat-lead',
    )
    expect(rolledNew.seats.map(s => s.id)).toEqual(['seat-lead'])
    expect(rolledNew.seats[0]?.canConsult).toEqual([])

    // BUG-381: refuse rollback when session rebound; BUG-142: demote duplicate primary flag.
    expect(planRestoreSeatSpec(
      { schemaVersion: 1, revision: 2, seats: [{ ...liveSeat, currentSessionId: 'sess-rebound' }] },
      'seat-worker',
      liveSeat,
    )).toEqual({ kind: 'session_rebound', currentSessionId: 'sess-rebound' })

    const demoted = planRestoreSeatSpec(
      { schemaVersion: 1, revision: 2, seats: [lead, { ...liveSeat, primary: false }] },
      'seat-worker',
      { ...liveSeat, primary: true },
    )
    expect(demoted.kind).toBe('restore')
    if (demoted.kind === 'restore') expect(demoted.restored.primary).toBeUndefined()
  })
})
