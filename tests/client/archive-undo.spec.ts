// @vitest-environment happy-dom
/**
 * Round-2 R5 (BUG-715, BUG-723): reversible archive and toast queue isolation.
 * Wave 4 T12: the host close route is the single `archiveSession` owner (client keeps only
 * closeMatter + Undo), and batch Undo warns on any failed restore.
 */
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

function setup(initial: readonly TestMatter[], opts: { readonly archiveWarning?: string } = {}) {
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
        const closedMatter = current.find(m => m.matterId === matterId)
        return Response.json({
          ok: true,
          matter: closedMatter !== undefined && opts.archiveWarning !== undefined
            ? { ...closedMatter, archiveWarning: opts.archiveWarning }
            : closedMatter,
          matters: current,
        })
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
  it('undoing one archive keeps another queued Undo toast', async () => {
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

  it('batch archive delegates workspace archiving to the host and restores only closed matters on Undo all', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const s = setup([M1, M2])
      const originalClose = s.store.closeMatter.bind(s.store)
      const closeSpy = vi.spyOn(s.store, 'closeMatter').mockImplementation(async (matterId: string) => {
        if (matterId === 'm2') throw new Error('close boom')
        return originalClose(matterId)
      })
      await s.store.refresh()
      const n = await archiveReadyMattersBatch(s.ctx, s.store, [M1, M2], 'en')
      expect(n).toBe(1)
      expect(s.closed).toEqual(['m1'])
      // The host's closeAndArchiveMatter owns the workspace archive call; the client must not double it.
      expect(s.archived).toEqual([])
      await act(async () => { await Promise.resolve() })
      const undoAll = undoButtons('Undo all')
      expect(undoAll.length).toBeGreaterThan(0)
      await act(async () => {
        undoAll[0]!.click()
        await Promise.resolve(); await Promise.resolve()
      })
      expect(s.reopened).toEqual(['m1'])
      expect(s.reopened).not.toContain('m2')
      closeSpy.mockRestore()
    } finally {
      unbindEn()
    }
  })

  it('single archive leaves workspace archiving to the host, keeps Undo, and reports a failed close', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const s = setup([M1], { archiveWarning: 'archiveSession boom' })
      let archiveSessionCalls = 0
      s.ctx.uiWorkspace!.archiveSession = async () => { archiveSessionCalls += 1; throw new Error('archive boom') }
      await s.store.refresh()
      // The client no longer calls uiWorkspace.archiveSession; the host is the sole archive owner
      // and surfaces failure via archiveWarning. That warning must produce a wan (not green) toast
      // while keeping the Undo affordance.
      expect(await archiveMatterWithToast(s.ctx, s.store, M1, 'en', false)).toBe(false)
      expect(archiveSessionCalls).toBe(0)
      expect(s.archived).toEqual([])
      await act(async () => { await Promise.resolve() })
      expect(document.body.textContent).toContain('archiveSession boom')
      expect(undoButtons('Undo').length).toBe(1)
      // A failed close (the one client-visible failure) is reported as false with no new Undo toast.
      clearCabinetToast()
      const closeSpy = vi.spyOn(s.store, 'closeMatter').mockRejectedValueOnce(new Error('close boom'))
      expect(await archiveMatterWithToast(s.ctx, s.store, M2, 'en', false)).toBe(false)
      await act(async () => { await Promise.resolve() })
      expect(undoButtons('Undo').length).toBe(0)
      closeSpy.mockRestore()
    } finally {
      unbindEn()
    }
  })
})
