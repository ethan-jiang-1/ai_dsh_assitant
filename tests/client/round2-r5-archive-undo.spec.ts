// @vitest-environment happy-dom
/** Round-2 R5 (BUG-715, BUG-723): reversible archive partial-failure and toast queue isolation. */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { archiveMatterWithToast, archiveReadyMattersBatch } from '../../packages/dsh-smart-assistant/src/client/contract/cards'
import { clearCabinetToast, registerToastOverlay } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const stub = Object.fromEntries(Object.keys(actual).map(k => [k, undefined]))
  return { ...stub, get Toast() { return undefined } }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mount(node: React.ReactElement): { readonly el: HTMLDivElement; unmount: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => { root.render(node) })
  return { el, unmount: () => { act(() => { root.unmount() }); el.remove() } }
}

interface TestMatter {
  readonly matterId: string
  readonly title: string
  readonly sessionId: string
  status: string
}

function payload(matters: readonly TestMatter[]) {
  return {
    ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk', primarySeatId: 'chief',
    manifest: {
      schemaVersion: 1, revision: 3, deskDir: '/tmp/desk',
      seats: [{
        id: 'chief', displayName: 'Chief', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential',
        primary: true, canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9',
        currentSessionId: 'sess-chief',
      }],
    },
    matters: matters.map(m => ({
      ...m, originSessionId: 'chief', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z',
      linkedDispatchIds: [], deliverableDirs: [],
    })),
    conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, activeDispatches: [], recentDispatches: [],
    memoryProposals: [], growthProposals: [], inboxArrivals: [], routines: [],
  }
}

function setup(initial: readonly TestMatter[]) {
  let current = initial.map(m => ({ ...m }))
  const closed: string[] = []
  const reopened: string[] = []
  const archived: string[] = []
  const unarchived: string[] = []
  const store = new CabinetClientStore(async (input, init) => {
    if (typeof input === 'string' && input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { action?: string; matterId?: string }
      const matterId = body.matterId ?? ''
      if (body.action === 'close-and-archive') {
        closed.push(matterId)
        current = current.map(m => (m.matterId === matterId ? { ...m, status: 'archived' } : m))
        return Response.json({ ok: true, matter: current.find(m => m.matterId === matterId), matters: current })
      }
      if (body.action === 'reopen') {
        reopened.push(matterId)
        current = current.map(m => (m.matterId === matterId ? { ...m, status: 'delivered' } : m))
        return Response.json({ ok: true, matter: current.find(m => m.matterId === matterId), matters: current })
      }
    }
    return Response.json(payload(current))
  })
  let toastComp: React.FC | undefined
  const cleanups: Array<() => void> = []
  const ctx: ClientContext = {
    root: {},
    effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
    slots: {
      inject: (_slot, fn) => fn(),
      register: (_opts, comp) => { toastComp = comp as React.FC; return () => {} },
    },
    uiWorkspace: {
      openSession: () => {},
      archiveSession: async (sid: string) => { archived.push(sid) },
      unarchiveSession: async (sid: string) => { unarchived.push(sid) },
    },
  }
  registerToastOverlay(ctx)
  const toastMount = toastComp === undefined ? undefined : mount(React.createElement(toastComp))
  return { store, ctx, toastMount, closed, reopened, archived, unarchived, cleanups }
}

function undoButtons(label: string): HTMLButtonElement[] {
  return [...document.querySelectorAll('button')].filter(b => b.textContent === label)
}

const M1: TestMatter = { matterId: 'm1', title: 'One', sessionId: 'sess-1', status: 'delivered' }
const M2: TestMatter = { matterId: 'm2', title: 'Two', sessionId: 'sess-2', status: 'delivered' }

afterEach(() => {
  clearCabinetToast()
  document.body.innerHTML = ''
})

describe('Round-2 R5: archive partial failure and toast queue', () => {
  it('BUG-723 undoing one archive keeps another queued Undo toast', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const s = setup([M1, M2])
      await s.store.refresh()
      expect(await archiveMatterWithToast(s.ctx, s.store, M1, 'en', false)).toBe(true)
      expect(await archiveMatterWithToast(s.ctx, s.store, M2, 'en', false)).toBe(true)
      await act(async () => { await Promise.resolve() })
      expect(document.body.textContent).toContain('Archived "One"')
      const undos = undoButtons('Undo')
      expect(undos.length).toBe(2)
      await act(async () => {
        undos[0]!.click()
        await Promise.resolve(); await Promise.resolve()
      })
      expect(document.body.textContent).toContain('Archived "Two"')
      expect(s.reopened).toEqual(['m1'])
    } finally {
      unbindEn()
    }
  })

  it('BUG-715 close-ok + archive-failed matter stays in the Undo-all set and is restored', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const s = setup([M1, M2])
      s.ctx.uiWorkspace!.archiveSession = async (sid: string) => {
        if (sid === 'sess-2') throw new Error('archive boom')
        s.archived.push(sid)
      }
      await s.store.refresh()
      const n = await archiveReadyMattersBatch(s.ctx, s.store, [M1, M2], 'en')
      expect(n).toBe(2)
      expect(s.closed).toEqual(['m1', 'm2'])
      await act(async () => { await Promise.resolve() })
      const undoAll = undoButtons('Undo all')
      expect(undoAll.length).toBeGreaterThan(0)
      await act(async () => {
        undoAll[0]!.click()
        await Promise.resolve(); await Promise.resolve()
      })
      expect(s.reopened).toContain('m1')
      expect(s.reopened).toContain('m2')
    } finally {
      unbindEn()
    }
  })

  it('BUG-715 single archive keeps an Undo affordance when the session archive call fails', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const s = setup([M1])
      s.ctx.uiWorkspace!.archiveSession = async () => { throw new Error('archive boom') }
      await s.store.refresh()
      // BUG-518: a failed archiveSession still returns false, but keeps the Undo affordance.
      expect(await archiveMatterWithToast(s.ctx, s.store, M1, 'en', false)).toBe(false)
      await act(async () => { await Promise.resolve() })
      expect(undoButtons('Undo').length).toBe(1)
    } finally {
      unbindEn()
    }
  })
})
