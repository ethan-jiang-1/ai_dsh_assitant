// @vitest-environment happy-dom
/**
 * Round-3 remediation (R5) — client matter ordering and sidebar/preview neighbours
 * (BUG-751, 766, 767, 768).
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { createSeatLeading } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import { registerSubagentPreviewComposer } from '../../packages/dsh-smart-assistant/src/client/conversation/subagent-preview-composer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ms = [
  { matterId: 'm1', title: 'One', originSessionId: 'chief', sessionId: 'sess-1', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
  { matterId: 'm2', title: 'Two', originSessionId: 'chief', sessionId: 'sess-2', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
]

function payload(overrides: Record<string, unknown> = {}) {
  return {
    ok: true, dataDir: '/tmp', deskDir: '/tmp',
    manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [] },
    matters: ms, deliverables: [], conflicts: [], auditTail: [], schedulesBySeat: {}, primaryTopicSessionIds: [],
    activeDispatches: [], recentDispatches: [], memoryProposals: [], growthProposals: [], routines: [], inboxArrivals: [],
    ...overrides,
  }
}

describe('Round-3 R5: client matter ordering and sidebar/preview neighbours', () => {
  it('BUG-751 a late-arriving fresher matters response is applied (updatedAt merge, not client seq)', async () => {
    let releaseM1!: () => void
    const m1Gate = new Promise<void>((resolve) => { releaseM1 = resolve })
    const store = new CabinetClientStore(async (input, init) => {
      if (typeof input === 'string' && input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { matterId?: string }
        if (body.matterId === 'm1') {
          await m1Gate
          const both = ms.map(m => ({ ...m, status: 'archived', updatedAt: m.matterId === 'm1' ? '2026-12-03T04:00:01Z' : '2026-12-03T04:00:00Z' }))
          return Response.json({ ok: true, matter: both[0], matters: both })
        }
        const onlyM2 = ms.map(m => (m.matterId === 'm2' ? { ...m, status: 'archived', updatedAt: '2026-12-03T04:00:00Z' } : m))
        return Response.json({ ok: true, matter: onlyM2[1], matters: onlyM2 })
      }
      return Response.json(payload())
    })
    await store.refresh()
    const pM1 = store.closeMatter('m1')
    const pM2 = store.closeMatter('m2')
    await pM2
    releaseM1()
    await pM1
    expect(store.getSnapshot().matters?.find(m => m.matterId === 'm1')?.status).toBe('archived')
    expect(store.getSnapshot().matters?.find(m => m.matterId === 'm2')?.status).toBe('archived')
  })

  it('BUG-766 a late markMatterSeen snapshot cannot clobber a newer archive (updatedAt merge)', async () => {
    let releaseSeen!: () => void
    const seenGate = new Promise<void>((resolve) => { releaseSeen = resolve })
    const store = new CabinetClientStore(async (input, init) => {
      if (typeof input === 'string' && input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { action?: string; matterId?: string }
        if (body.action === 'seen') {
          await seenGate
          const stale = ms.map(m => (m.matterId === 'm1' ? { ...m, lastSeenAt: '2026-12-03T05:00:00Z' } : m))
          return Response.json({ ok: true, matter: stale[0], matters: stale })
        }
        const archived = ms.map(m => (m.matterId === 'm1' ? { ...m, status: 'archived', updatedAt: '2026-12-03T04:00:00Z' } : m))
        return Response.json({ ok: true, matter: archived[0], matters: archived })
      }
      return Response.json(payload())
    })
    await store.refresh()
    const pSeen = store.markMatterSeen('m1')
    const pClose = store.closeMatter('m1')
    await pClose
    releaseSeen()
    await pSeen
    expect(store.getSnapshot().matters?.find(m => m.matterId === 'm1')?.status).toBe('archived')
  })

  it('BUG-767 an interrupted dispatch shows the waiting marker on the sidebar matter leading dot', async () => {
    const state = payload({
      manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [
        { id: 'chief', displayName: 'Chief', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: 'C', color: '#2563eb' },
      ] },
      matters: [{ ...ms[0], matterId: 'm1', sessionId: 'sess-m1', status: 'active' }],
      activeDispatches: [{
        dispatchId: 'd1', fromSeatId: 'chief', fromSessionId: 'sess-chief', toSeatId: 'finance', toDisplayName: '财务',
        title: 'Task', status: 'interrupted', queuedAt: '2026-12-03T02:00:00Z', matterId: 'm1',
        executionMode: 'subagent', childSessionId: 'child-1',
      }],
    })
    const store = new CabinetClientStore(async () => Response.json(state))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(React.createElement(Leading, { sessionId: 'sess-m1' })) })
    const dot = el.querySelector('[data-testid="dsha-matter-leading-m1"]')
    expect(dot?.getAttribute('title') ?? '').toContain('等待你确认')
    act(() => { root.unmount() })
    el.remove()
  })

  it('BUG-768 rebinding a specialist child to another seat re-registers the preview selector', async () => {
    let children: Record<string, string> = { finance: 'child-1' }
    const store = new CabinetClientStore(async () => Response.json(payload({
      matters: [{ ...ms[0], matterId: 'm1', specialistChildren: { ...children } }],
      manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [
        { id: 'finance', displayName: '财务', roleSummary: '', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#2563eb' },
        { id: 'research', displayName: '调研', roleSummary: '', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#2563eb' },
      ] },
    })))
    await store.refresh()
    let regCalls = 0
    let disposeCalls = 0
    const cleanups: Array<() => void> = []
    registerSubagentPreviewComposer({
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      slots: { inject: (_slot, fn) => fn(), register: () => { regCalls += 1; return () => { disposeCalls += 1 } } },
    }, store)
    expect(regCalls).toBe(1)
    children = { research: 'child-1' }
    await store.refresh(true)
    expect(regCalls).toBe(2)
    while (cleanups.length > 0) cleanups.pop()!()
  })
})
