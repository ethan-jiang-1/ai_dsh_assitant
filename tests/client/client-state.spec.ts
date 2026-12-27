// @vitest-environment happy-dom
/**
 * Round-4 remediation (R9) — client state freshness and board projection:
 * seen-merge (BUG-774), sidebar signal derivation (BUG-777) and the interrupted-dispatch
 * board bucket (BUG-778).
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { CabinetClientStore, isMatterUnread, type CabinetStateSnapshot } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { createSeatLeading, createSeatHover } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import { classifyMatterForBoard } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import type { DispatchRecord, MatterRecord, SeatSpec } from '../../packages/dsh-smart-assistant/src/core/types.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const MATTER: MatterRecord = {
  matterId: 'm1', title: 'One', originSessionId: 'chief', sessionId: 'sess-m1', status: 'active',
  createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z',
  linkedDispatchIds: [], deliverableDirs: [],
}

const dispatch = (status: DispatchRecord['status'], over: Partial<DispatchRecord> = {}): DispatchRecord => {
  const base: DispatchRecord = {
    dispatchId: 'd1', fromSeatId: 'chief', fromSessionId: 'sess-chief', toSeatId: 'finance', toDisplayName: '财务',
    title: 'Task', status, queuedAt: '2026-12-03T02:00:00Z', matterId: 'm1',
    executionMode: 'subagent', childSessionId: 'child-1', ...over,
  }
  return base
}

function state(over: Partial<CabinetStateSnapshot> & Record<string, unknown> = {}): CabinetStateSnapshot {
  return {
    ready: true, loading: false, dataDir: '/tmp', deskDir: '/tmp',
    manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [] },
    matters: [MATTER], deliverables: [], conflicts: [], auditTail: [], schedulesBySeat: {}, primaryTopicSessionIds: [],
    activeDispatches: [], recentDispatches: [], memoryProposals: [], growthProposals: [], routines: [], inboxArrivals: [],
    ...over,
  }
}

const mount = async (element: React.ReactElement) => {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => { root.render(element) })
  return { el, root, unmount: () => { act(() => { root.unmount() }); el.remove() } }
}

describe('Round-4 R9: client state freshness', () => {
  it('a normal seen response (same updatedAt, newer lastSeenAt) clears unread immediately', async () => {
    const base = { ...MATTER, lastReplyAt: '2026-12-03T02:00:00Z' }
    const seen = { ...base, lastSeenAt: '2026-12-03T04:00:00Z' }
    const store = new CabinetClientStore(async (input, init) => {
      if (typeof input === 'string' && input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        return Response.json({ ok: true, matter: seen, matters: [seen] })
      }
      return Response.json(state({ matters: [base] }))
    })
    await store.refresh()
    expect(isMatterUnread(store.getSnapshot().matters![0]!)).toBe(true)
    await store.markMatterSeen('m1')
    const after = store.getSnapshot().matters![0]!
    expect(after.lastSeenAt).toBe('2026-12-03T04:00:00Z')
    expect(isMatterUnread(after)).toBe(false)
  })

  it('an equal-updatedAt stale lastSeenAt never rolls the seen clock backwards', async () => {
    const base = { ...MATTER, lastReplyAt: '2026-12-03T02:00:00Z', lastSeenAt: '2026-12-03T04:00:00Z' }
    const stale = { ...base, lastSeenAt: '2026-12-03T03:00:00Z' }
    const withoutSeen = { ...base, lastSeenAt: undefined }
    let next: unknown = stale
    const store = new CabinetClientStore(async (input, init) => {
      if (typeof input === 'string' && input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        return Response.json({ ok: true, matter: next, matters: [next] })
      }
      return Response.json(state({ matters: [base] }))
    })
    await store.refresh()
    await store.markMatterSeen('m1')
    expect(store.getSnapshot().matters![0]!.lastSeenAt).toBe('2026-12-03T04:00:00Z')
    next = withoutSeen
    await store.markMatterSeen('m1')
    expect(store.getSnapshot().matters![0]!.lastSeenAt).toBe('2026-12-03T04:00:00Z')
  })

  it('a running → interrupted dispatch re-renders the sidebar leading dot to waiting', async () => {
    let status: DispatchRecord['status'] = 'running'
    const store = new CabinetClientStore(async () => Response.json({ ok: true, ...state({ activeDispatches: [dispatch(status)] }) }))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const { el, unmount } = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    const before = el.querySelector('[data-testid="dsha-matter-leading-m1"]')
    expect(before?.className).toContain('running')
    status = 'interrupted'
    await act(async () => { await store.refresh(true) })
    const after = el.querySelector('[data-testid="dsha-matter-leading-m1"]')
    expect(after?.getAttribute('title') ?? '').toContain('等待你确认')
    expect(after?.className ?? '').not.toContain('running')
    unmount()
  })

  it('createSeatHover re-renders when the seat dispatch state changes', async () => {
    const seats: SeatSpec[] = [{
      id: 'finance', displayName: '财务', roleSummary: '看账', preset: 'cabinet-general', clearance: 'confidential',
      canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#2563eb',
      currentSessionId: 'sess-seat-finance',
    }]
    let dispatches: DispatchRecord[] = []
    const store = new CabinetClientStore(async () => Response.json({
      ok: true,
      ...state({
        manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats },
        activeDispatches: dispatches,
      }),
    }))
    await store.refresh()
    const Hover = createSeatHover(store)
    const { el, unmount } = await mount(React.createElement(Hover, { sessionId: 'sess-seat-finance' }))
    expect(el.textContent).not.toContain('执行中')
    dispatches = [dispatch('running', { toSeatId: 'finance', toDisplayName: '财务' })]
    await act(async () => { await store.refresh(true) })
    expect(el.textContent).toContain('执行中')
    unmount()
  })

  it('an interrupted dispatch puts an active matter into the waiting board bucket', () => {
    const e = classifyMatterForBoard(MATTER, state({ activeDispatches: [dispatch('interrupted')] }), undefined, undefined, false, 'zh')
    expect(e.bucket).toBe('waiting')
    expect(e.dot).toBe('warning')
    expect(e.subText).toBe('待你确认')
  })

  it('waiting_approval / fromSessionId alerts are waiting, a running dispatch stays active', () => {
    const waiting = classifyMatterForBoard(MATTER, state({ activeDispatches: [dispatch('waiting_approval')] }), undefined, undefined, false, 'zh')
    expect(waiting.bucket).toBe('waiting')
    const { matterId: _dropMatter, ...viaSessionDispatch } = dispatch('interrupted', { fromSessionId: 'sess-m1' })
    expect(_dropMatter).toBe('m1')
    const viaSession = classifyMatterForBoard(
      MATTER,
      state({ activeDispatches: [viaSessionDispatch] }),
      undefined, undefined, false, 'zh',
    )
    expect(viaSession.bucket).toBe('waiting')
    const running = classifyMatterForBoard(MATTER, state({ activeDispatches: [dispatch('running')] }), undefined, undefined, false, 'zh')
    expect(running.bucket).toBe('active')
  })
})
