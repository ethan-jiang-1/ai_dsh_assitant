// @vitest-environment happy-dom
/**
 * Wave 4 T12 client invariants: lazy `useBusyLock` thunks (double-click single submit),
 * stable MatterCard keys, batched pending answers, host-owned archiveSession + undo navigation,
 * API error diagnostics, single `memoryItem` refresh, reader meta refresh, and unavailable
 * routine seats.
 */
import * as React from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CabinetApiError,
  CabinetClientStore,
} from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { archiveReadyMattersBatch } from '../../packages/dsh-smart-assistant/src/client/contract/cards'
import type { ClientContext, SidebarRightTabInfo } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { clearCabinetToast, registerToastOverlay, useBusyLock } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { createAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import { createMatterTurnTail, type ChatTurnSnapshot } from '../../packages/dsh-smart-assistant/src/client/conversation/matter-cards'
import { createProgressView } from '../../packages/dsh-smart-assistant/src/client/conversation/session-views'
import { createRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'
import { SeatsGallery } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seats-tab'
import { createReaderTabBody } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function state(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    dataDir: '/tmp/cab',
    deskDir: '/tmp/cab/desk',
    manifest: {
      schemaVersion: 1,
      revision: 1,
      deskDir: '/tmp/cab/desk',
      seats: [
        {
          id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general',
          clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [],
          skills: [], authorizedDirs: [], currentSessionId: 's-1',
        },
        {
          id: 'fin', displayName: 'Finance', roleSummary: 'Numbers', preset: 'cabinet-sealed',
          clearance: 'confidential', badge: 'F', color: '#0f766e', canDispatch: false, canConsult: [],
          skills: [], authorizedDirs: [], currentSessionId: 's-fin',
        },
      ],
    },
    conflicts: [],
    auditTail: [],
    deliverables: [],
    schedulesBySeat: {},
    seatBlankById: {},
    memoryProposals: [],
    memoryProposalHistory: [],
    growthProposals: [],
    routines: [],
    inboxArrivals: [],
    matters: [],
    activeDispatches: [],
    recentDispatches: [],
    primaryTopicSessionIds: [],
    ...overrides,
  }
}

function baseCtx(overrides: Partial<ClientContext> = {}): ClientContext {
  return {
    root: {},
    effect: fn => fn(),
    layout: {
      panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
      selectPanel: () => {},
    },
    uiWorkspace: { openSession: () => {} },
    ...overrides,
  }
}

function matter(id: string, sessionId: string, overrides: Record<string, unknown> = {}) {
  return {
    matterId: id,
    title: id,
    originSessionId: 's-1',
    sessionId,
    status: 'pending_confirm',
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
    linkedDispatchIds: [],
    deliverableDirs: [],
    ...overrides,
  }
}

function mountToastOverlay(): () => void {
  let Comp: React.ComponentType | undefined
  registerToastOverlay({
    root: {},
    effect: (fn) => { const out = fn(); return typeof out === 'function' ? out : () => {} },
    slots: {
      inject: (_name, factory) => { factory(); return () => {} },
      register: (_meta, component) => { Comp = component as React.ComponentType; return () => {} },
    },
  })
  if (Comp === undefined) throw new Error('toast overlay was not registered')
  const view = render(React.createElement(Comp))
  return () => { view.unmount() }
}

function buttonsWithText(label: string): HTMLButtonElement[] {
  return [...document.querySelectorAll('button')].filter(b => b.textContent === label)
}

let unbindLocale: (() => void) | undefined

beforeEach(() => {
  unbindLocale = bindLocaleSource({ getSnapshot: () => ({ active: 'zh' }), subscribe: () => () => {}, register: () => () => {} })
})

afterEach(() => {
  unbindLocale?.()
  unbindLocale = undefined
  clearCabinetToast()
  cleanup()
  document.body.innerHTML = ''
  delete document.documentElement.dataset.dshaSurface
})

describe('Wave 4 T12 · useBusyLock thunk & stable MatterCard keys', () => {
  it('holds the synchronous guard before invoking the thunk and recovers after rejection or sync throw', async () => {
    let lockFn: ((work: () => Promise<unknown>) => void) | undefined
    function Harness(): React.ReactElement {
      const [busy, lock] = useBusyLock()
      lockFn = lock
      return React.createElement('span', { 'data-testid': 'busy-flag' }, busy ? 'busy' : 'idle')
    }
    const view = render(React.createElement(Harness))
    let calls = 0
    let rejectFirst: ((e: unknown) => void) | undefined
    const work = (): Promise<void> => {
      calls += 1
      return new Promise<void>((_, reject) => { rejectFirst = reject })
    }
    act(() => { lockFn!(work); lockFn!(work); lockFn!(work) })
    expect(calls).toBe(1)
    expect(view.getByTestId('busy-flag').textContent).toBe('busy')
    await act(async () => { rejectFirst!(new Error('boom')); await Promise.resolve(); await Promise.resolve() })
    await waitFor(() => { expect(view.getByTestId('busy-flag').textContent).toBe('idle') })
    act(() => { lockFn!(() => { throw new Error('sync boom') }) })
    expect(view.getByTestId('busy-flag').textContent).toBe('busy')
    await waitFor(() => { expect(view.getByTestId('busy-flag').textContent).toBe('idle') })
    let released = 0
    act(() => { lockFn!(async () => { released += 1 }) })
    await waitFor(() => { expect(released).toBe(1) })
    view.unmount()
  })

  it('ProgressView pending send double-click issues exactly one answer-pending request', async () => {
    const posts: Array<Record<string, unknown>> = []
    let resolvePost: ((res: Response) => void) | undefined
    const m = matter('m-1', 's-m1', { pendingItems: [{ id: 'p1', label: 'Range', source: 'deliverable' }] })
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state({ matters: [m] }))
      if (url === 'api/cabinet.matter' && init?.method === 'POST') {
        posts.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
        return new Promise<Response>((resolve) => { resolvePost = resolve })
      }
      if (url.startsWith('api/cabinet.file')) return jsonRes({ ok: true, key: 'shared/commitments.md', content: '', sha256: 's' })
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const Progress = createProgressView(baseCtx(), store)
    const view = render(React.createElement(Progress, { sessionId: 's-m1' }))
    const input = view.getByTestId('dsha-view-pending-input-p1') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'B' } })
    const send = view.getByTestId('dsha-view-pending-send-p1') as HTMLButtonElement
    fireEvent.click(send)
    fireEvent.click(send)
    await waitFor(() => { expect(posts).toHaveLength(1) })
    expect(posts[0]).toEqual({ action: 'answer-pending', matterId: 'm-1', itemId: 'p1', answer: 'B' })
    expect(send.disabled).toBe(true)
    await act(async () => {
      resolvePost!(jsonRes({ ok: true, matter: { ...m, pendingItems: [] }, matters: [{ ...m, pendingItems: [], updatedAt: '2026-12-27T00:01:00Z' }] }))
      await Promise.resolve(); await Promise.resolve()
    })
    view.unmount()
  })

  it('AmbientDock conflict accept double-click issues exactly one resolveConflict request', async () => {
    const posts: Array<Record<string, unknown>> = []
    let resolvePost: ((res: Response) => void) | undefined
    const conflict = {
      id: 'c1', targetFile: 'USER.md', existingClaim: '旧偏好', proposedClaim: '新偏好',
      sourceSessionId: 's-1', untrusted: false, detectedAt: '2026-12-27T00:00:00Z', status: 'pending',
    }
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state({ conflicts: [conflict] }))
      if (url === 'api/cabinet.conflict' && init?.method === 'POST') {
        posts.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
        return new Promise<Response>((resolve) => { resolvePost = resolve })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const Dock = createAmbientDock(baseCtx(), store)
    const view = render(React.createElement(Dock, { sessionId: 's-1' }))
    const accept = view.getByTestId('dsha-dock-conflict-accept') as HTMLButtonElement
    fireEvent.click(accept)
    fireEvent.click(accept)
    await waitFor(() => { expect(posts).toHaveLength(1) })
    expect(posts[0]).toMatchObject({ id: 'c1', resolution: 'accept_proposed' })
    await act(async () => {
      resolvePost!(jsonRes({ ok: true, status: 'accepted' }))
      await Promise.resolve(); await Promise.resolve()
    })
    view.unmount()
  })

  it('MatterCard native-question confirm double-click calls remote answer once (runPending lazy thunk)', async () => {
    let resolveAnswer: ((res: { ok: boolean; value?: boolean }) => void) | undefined
    const answer = vi.fn(() => new Promise<{ ok: boolean; value?: boolean }>((resolve) => { resolveAnswer = resolve }))
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.state')) {
        return jsonRes(state({ matters: [matter('mq', 'sess-q', { pendingQuestion: true, pendingItems: [] })] }))
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const ctx = baseCtx({
      sessions: {
        list: {
          getSnapshot: () => ({
            projectionsBySession: {
              'sess-q': {
                values: {
                  userQuestions: {
                    active: [{
                      callId: 'uq-1', state: 'continued',
                      questions: [{ id: 'q1', question: 'Pick one', options: [{ label: 'A (推荐)' }, { label: 'B' }] }],
                    }],
                  },
                },
              },
            },
          }),
          subscribe: () => () => {},
        },
      },
      remote: { userQuestions: { answer } },
    })
    const Tail = createMatterTurnTail(ctx, store)
    const chatSnap: ChatTurnSnapshot = {
      locations: { getTurn: () => ['k1'] },
      nodes: {
        get: () => ({
          kind: 'tool-call',
          data: {
            root: {
              callId: 'call-q',
              kind: 'tool-result',
              name: 'cabinet_open_matter',
              call: { name: 'cabinet_open_matter', argsRaw: '{}' },
              content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mq | sessionId=sess-q | title=Question]' }],
            },
          },
        }),
      },
    }
    const view = render(React.createElement(Tail, {
      turn: 1,
      seq: 1,
      useChat: <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel(chatSnap),
    }))
    const confirm = view.getByTestId('dsha-turn-matter-uq-confirm-uq-1') as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => { expect(answer).toHaveBeenCalledTimes(1) })
    expect(answer).toHaveBeenCalledWith('sess-q', 'uq-1', { answers: [{ id: 'q1', selected: ['A (推荐)'] }] })
    await act(async () => {
      resolveAnswer!({ ok: true, value: true })
      await Promise.resolve(); await Promise.resolve()
    })
    view.unmount()
  })

  it('MatterCard keeps per-card state keyed by call identity when an earlier needs_choice block filters out', async () => {
    const m1 = matter('m1', 'sess-1', { pendingItems: [{ id: 'i1', label: 'One', source: 'deliverable' }] })
    const m2 = matter('m2', 'sess-2', { pendingItems: [{ id: 'i2', label: 'Two', source: 'deliverable' }] })
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state({ matters: [m1, m2] }))
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const ctx = baseCtx()
    const Tail = createMatterTurnTail(ctx, store)
    const resultOf = (matterId: string, sessionId: string, title: string): string =>
      `[cabinet_open_matter ok | matterId=${matterId} | sessionId=${sessionId} | title=${title}]`
    const buildSnap = (first: string): ChatTurnSnapshot => ({
      locations: { getTurn: () => ['k1', 'k2'] },
      nodes: {
        get: k => (k === 'k1'
          ? {
            kind: 'tool-call',
            data: {
              root: {
                callId: 'call-1', kind: 'tool-result', name: 'cabinet_open_matter',
                call: { name: 'cabinet_open_matter', argsRaw: '{}' },
                content: [{ type: 'text', text: first }],
              },
            },
          }
          : {
            kind: 'tool-call',
            data: {
              root: {
                callId: 'call-2', kind: 'tool-result', name: 'cabinet_open_matter',
                call: { name: 'cabinet_open_matter', argsRaw: '{}' },
                content: [{ type: 'text', text: resultOf('m2', 'sess-2', 'Two') }],
              },
            },
          }),
      },
    })
    let snap = buildSnap(resultOf('m1', 'sess-1', 'One'))
    const renderTail = (): React.ReactElement => React.createElement(Tail, {
      turn: 1,
      seq: 1,
      useChat: <T>(sel: (s: ChatTurnSnapshot) => T): T => sel(snap),
    })
    const view = render(renderTail())
    expect(view.getByTestId('dsha-turn-matter-pending-input-i2')).toBeTruthy()
    const m2Input = view.getByTestId('dsha-turn-matter-pending-input-i2') as HTMLInputElement
    fireEvent.change(m2Input, { target: { value: 'B' } })
    expect(m2Input.value).toBe('B')

    // Filtering the first card out must not remount the second card with the old index-keyed state.
    snap = buildSnap('[cabinet_open_matter needs_choice candidates=2]')
    view.rerender(renderTail())
    expect(view.queryByTestId('dsha-turn-matter-m1')).toBeNull()
    const stillM2 = view.getByTestId('dsha-turn-matter-pending-input-i2') as HTMLInputElement
    expect(stillM2.value).toBe('B')
    view.unmount()
  })
})

describe('Wave 4 T12 · host-owned archive batch + undo navigation', () => {
  function archiveStore(failReopenFor?: string) {
    let matters = [
      matter('m1', 'sess-1', { status: 'delivered', title: 'One' }),
      matter('m2', 'sess-2', { status: 'delivered', title: 'Two' }),
    ]
    const reopened: string[] = []
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state({ matters }))
      if (url === 'api/cabinet.matter' && init?.method === 'POST') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { action?: string; matterId?: string }
        if (body.action === 'close-and-archive' && body.matterId != null) {
          matters = matters.map(m => (m.matterId === body.matterId ? { ...m, status: 'archived' } : m))
          return jsonRes({ ok: true, matter: matters.find(m => m.matterId === body.matterId), matters })
        }
        if (body.action === 'reopen' && body.matterId != null) {
          if (body.matterId === failReopenFor) {
            return jsonRes({ ok: false, error: 'reopen boom' }, 500)
          }
          reopened.push(body.matterId)
          matters = matters.map(m => (m.matterId === body.matterId ? { ...m, status: 'delivered' } : m))
          return jsonRes({ ok: true, matter: matters.find(m => m.matterId === body.matterId), matters })
        }
      }
      return jsonRes({ ok: true })
    })
    return { store, reopened }
  }

  it('returns to the original matter on undo only when that matter restored and the user is still on home', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    const unmountToast = mountToastOverlay()
    try {
      const { store, reopened } = archiveStore()
      await store.refresh()
      let mainSid = 's-1'
      const opened: string[] = []
      const archivedCalls: string[] = []
      const ctx = baseCtx({
        sessions: {
          list: { getSnapshot: () => ({ byId: { [mainSid]: { retainedBy: { mainView: 1 } } } }) },
        },
        uiWorkspace: {
          openSession: (sid) => { opened.push(sid) },
          archiveSession: async (sid) => { archivedCalls.push(sid) },
          unarchiveSession: async () => {},
        },
      })
      const batch = [
        { matterId: 'm1', sessionId: 'sess-1', title: 'One' },
        { matterId: 'm2', sessionId: 'sess-2', title: 'Two' },
      ]

      // Round 1: user stays on home while the undo toast is up -> jump back to the restored matter.
      await archiveReadyMattersBatch(ctx, store, batch, 'en', 'sess-1')
      expect(archivedCalls).toEqual([])
      expect(opened).toEqual(['s-1'])
      opened.length = 0
      await waitFor(() => { expect(buttonsWithText('Undo all').length).toBeGreaterThan(0) })
      const undo1 = buttonsWithText('Undo all')
      await act(async () => {
        undo1.at(-1)!.click()
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
      })
      await waitFor(() => { expect(reopened).toEqual(['m1', 'm2']) })
      expect(opened).toEqual(['sess-1'])

      // Round 2: user switched to another matter during the toast -> never yank them back.
      clearCabinetToast()
      opened.length = 0
      await archiveReadyMattersBatch(ctx, store, batch, 'en', 'sess-1')
      opened.length = 0
      mainSid = 'sess-other'
      await waitFor(() => { expect(buttonsWithText('Undo all').length).toBeGreaterThan(0) })
      const undo2 = buttonsWithText('Undo all')
      await act(async () => {
        undo2.at(-1)!.click()
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
      })
      await waitFor(() => { expect(reopened).toEqual(['m1', 'm2', 'm1', 'm2']) })
      expect(opened).not.toContain('sess-1')
    } finally {
      unmountToast()
      unbindEn()
    }
  })

  it('warns and does not jump back when the active matter itself fails to restore', async () => {
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    const unmountToast = mountToastOverlay()
    try {
      const { store, reopened } = archiveStore('m1')
      await store.refresh()
      const opened: string[] = []
      const ctx = baseCtx({
        sessions: { list: { getSnapshot: () => ({ byId: { 's-1': { retainedBy: { mainView: 1 } } } }) } },
        uiWorkspace: {
          openSession: (sid) => { opened.push(sid) },
        },
      })
      const batch = [
        { matterId: 'm1', sessionId: 'sess-1', title: 'One' },
        { matterId: 'm2', sessionId: 'sess-2', title: 'Two' },
      ]
      await archiveReadyMattersBatch(ctx, store, batch, 'en', 'sess-1')
      opened.length = 0
      await waitFor(() => { expect(buttonsWithText('Undo all').length).toBeGreaterThan(0) })
      const undo = buttonsWithText('Undo all')
      await act(async () => {
        undo.at(-1)!.click()
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
      })
      await waitFor(() => { expect(document.body.textContent).toContain('Restored 1, 1 failed') })
      // The active matter failed, so it must not be reopened or jumped back to; m2 alone restored.
      expect(reopened).toEqual(['m2'])
      expect(opened).not.toContain('sess-1')
    } finally {
      unmountToast()
      unbindEn()
    }
  })
})

describe('Wave 4 T12 · API error contract, memoryItem refresh, reader meta refresh, routine seats', () => {
  it('callJson falls back to data.reason and keeps deliverable/source diagnostics', async () => {
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state())
      if (url.startsWith('api/cabinet.deliverable')) {
        return jsonRes({ ok: false, errorCode: 'escaped', reason: '交付路径越界：../secret' }, 403)
      }
      if (url.startsWith('api/cabinet.source')) {
        return jsonRes({ ok: false, reason: '引用原文不存在' }, 404)
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const delivErr = await store.readDeliverable('d-1').catch((e: unknown) => e)
    expect(delivErr).toBeInstanceOf(CabinetApiError)
    expect(delivErr).toMatchObject({ message: '交付路径越界：../secret', status: 403, errorCode: 'escaped' })
    expect((delivErr as CabinetApiError).details).toMatchObject({ reason: '交付路径越界：../secret', errorCode: 'escaped' })

    const sourceErr = await store.readSource('deliverables/x/memo.md:L1').catch((e: unknown) => e)
    expect(sourceErr).toBeInstanceOf(CabinetApiError)
    expect(sourceErr).toMatchObject({ message: '引用原文不存在', status: 404 })
    expect((sourceErr as CabinetApiError).details).toMatchObject({ reason: '引用原文不存在' })
  })

  it('memoryItem performs exactly one state refresh after the mutation (no dropped-epoch double fetch)', async () => {
    let stateCalls = 0
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) {
        stateCalls += 1
        return jsonRes(state())
      }
      if (url === 'api/cabinet.memory-item' && init?.method === 'POST') {
        return jsonRes({
          ok: true,
          key: 'USER.md',
          content: '- 记住这条\n',
          sha256: 'sha-2',
          memoryProposals: [],
          memoryProposalHistory: [],
          memoryProposalsError: false,
          recentMemoryApplies: [],
        })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    expect(stateCalls).toBe(1)
    const res = await store.memoryItem({ action: 'add', targetFile: 'USER.md', bullet: '记住这条' })
    expect(res.key).toBe('USER.md')
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(stateCalls).toBe(2)
  })

  it('an open reader refetches when deliverable verification meta changes and shows the fresh trust state', async () => {
    let delivMeta: Record<string, unknown> = {
      dir: 'd-meta',
      title: 'Meta Memo',
      files: ['memo.md'],
      defaultFile: 'memo.md',
      updatedAt: '2026-12-20T00:00:00Z',
      verified: true,
      verificationTrust: 'host-recomputed',
    }
    let readCount = 0
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state({ deliverables: [delivMeta] }))
      if (url.startsWith('api/cabinet.deliverable')) {
        readCount += 1
        return jsonRes({
          ok: true,
          bundle: { dir: 'd-meta', primaryFile: 'memo.md', primaryContent: '# Memo\n\n## 结论\n- 收入 100\n', files: ['memo.md'] },
          verification: readCount === 1
            ? { trust: 'host-recomputed', header: '1/1 算术核验通过', rows: [{ label: '收入', value: '100', ok: true }] }
            : { trust: 'seat-declared', trustReason: '正文已变动，原宿主核验回执已失效', rows: [{ label: '收入', value: '100' }] },
        })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const Reader = createReaderTabBody(store)
    const tabInfo = (): SidebarRightTabInfo => ({
      sidebar: { expanded: true, fullscreen: true },
      panel: { id: 'p-1' },
      tab: {
        id: 't-1', kind: 'cabinetReader', contentId: '', visible: true,
        navigation: { revision: 1, params: { dir: 'd-meta', title: 'Meta Memo' } },
        actions: { close: () => {}, openTab: () => {} },
      },
    })
    const view = render(React.createElement(Reader, { sessionId: 's-1', useTabInfo: tabInfo }))
    await waitFor(() => { expect(view.getByTestId('dsha-reader-verification-head')).toBeTruthy() })
    expect(readCount).toBe(1)
    expect(view.getByTestId('dsha-reader-verification-head').textContent).toContain('算术复算通过')

    delivMeta = {
      ...delivMeta,
      verified: false,
      receiptStale: true,
      verificationTrust: 'seat-declared',
      updatedAt: '2026-12-21T00:00:00Z',
    }
    await act(async () => { await store.refresh(true); await Promise.resolve() })
    await waitFor(() => { expect(readCount).toBe(2) })
    await waitFor(() => {
      expect(view.getByTestId('dsha-reader-verification-head').textContent).toContain('正文已变动')
    })
    view.unmount()
  })

  it('RoutinesPanel marks missing/disabled seats explicitly and preserves the original seat option in edit', async () => {
    const routines = [
      {
        id: 'r-disabled', title: 'Disabled Seat Rule', trigger: 'manual', triggerLabel: '手动', seatId: 'fin',
        prompt: 'go', enabled: true,
      },
      {
        id: 'r-missing', title: 'Missing Seat Rule', trigger: 'manual', triggerLabel: '手动', seatId: 'ghost',
        prompt: 'go', enabled: true,
      },
      {
        id: 'r-ok', title: 'Healthy Rule', trigger: 'manual', triggerLabel: '手动', seatId: 'chief',
        prompt: 'go', enabled: true,
      },
    ]
    const manifestSeats = state().manifest.seats.map(s => (s.id === 'fin' ? { ...s, disabled: true } : s))
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.state')) {
        return jsonRes(state({ routines, manifest: { ...state().manifest, seats: manifestSeats } }))
      }
      if (url.startsWith('api/cabinet.file')) return jsonRes({ ok: true, key: 'shared/commitments.md', content: '# Commitments\n', sha256: 's' })
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const Panel = createRoutinesPanel(baseCtx(), store)
    const view = render(React.createElement(Panel))
    await waitFor(() => { expect(view.getByTestId('dsha-routine-card-r-disabled')).toBeTruthy() })
    expect(view.getByTestId('dsha-routine-seat-disabled-r-disabled').textContent).toContain('已停用')
    expect(view.getByTestId('dsha-routine-seat-missing-r-missing').textContent).toContain('已缺失')
    expect(view.getByTestId('dsha-routine-seat-missing-r-missing').textContent).toContain('ghost')

    const controlOf = (testId: string): HTMLButtonElement | undefined => {
      const el = view.getByTestId(testId)
      return el instanceof HTMLButtonElement ? el : (el.querySelector('button') ?? undefined)
    }
    expect(controlOf('dsha-routine-toggle-r-disabled')?.disabled).toBe(true)
    expect(controlOf('dsha-routine-toggle-r-missing')?.disabled).toBe(true)
    expect(controlOf('dsha-routine-toggle-r-ok')?.disabled).toBe(false)
    expect((view.getByTestId('dsha-routine-run-r-disabled') as HTMLButtonElement).disabled).toBe(true)
    expect((view.getByTestId('dsha-routine-run-r-missing') as HTMLButtonElement).disabled).toBe(true)
    expect((view.getByTestId('dsha-routine-run-r-ok') as HTMLButtonElement).disabled).toBe(false)

    // Editing a routine whose seat is disabled keeps the original seatId as a disabled option.
    fireEvent.click(view.getByTestId('dsha-routine-edit-r-disabled'))
    await waitFor(() => { expect(view.getByTestId('dsha-routine-form')).toBeTruthy() })
    const select = view.getByTestId('dsha-routine-form').querySelector('select') as HTMLSelectElement
    expect(select.value).toBe('fin')
    const disabledOpt = [...select.options].find(o => o.value === 'fin')
    expect(disabledOpt).toBeDefined()
    expect(disabledOpt!.disabled).toBe(true)
    expect(disabledOpt!.textContent).toContain('已停用')

    // A deleted seat is shown as a disabled missing option rather than silently falling back to primary.
    fireEvent.click(view.getByTestId('dsha-routine-edit-r-missing'))
    await waitFor(() => { expect((view.getByTestId('dsha-routine-form').querySelector('select') as HTMLSelectElement).value).toBe('ghost') })
    const selectMissing = view.getByTestId('dsha-routine-form').querySelector('select') as HTMLSelectElement
    const missingOpt = [...selectMissing.options].find(o => o.value === 'ghost')
    expect(missingOpt).toBeDefined()
    expect(missingOpt!.disabled).toBe(true)
    expect(missingOpt!.textContent).toContain('席位缺失')
    view.unmount()
  })

  it('SeatsGallery catches a rejected openSession and routes it to setErr', async () => {
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(state())
      if (url === 'api/cabinet.seat-direct' && init?.method === 'POST') {
        return jsonRes({ ok: true, seatId: 'chief', sessionId: 'sess-direct' })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const setErr = vi.fn()
    const clearErr = vi.fn()
    const view = render(React.createElement(SeatsGallery, {
      lang: 'zh',
      t: (zh: string) => zh,
      ctx: baseCtx({ uiWorkspace: { openSession: async () => { throw new Error('open boom') } } }),
      state: store.getSnapshot(),
      store,
      primarySeatId: 'chief',
      sessionsById: {},
      statusMap: new Map(),
      archivedSet: new Set<string>(),
      onOpenDraft: () => {},
      setConfirmDlg: () => {},
      runAction: () => {},
      clearErr,
      setErr,
    }))
    const openBtn = view.getByTestId('dsha-seat-open-chief') as HTMLButtonElement
    fireEvent.click(openBtn)
    await waitFor(() => { expect(setErr).toHaveBeenCalledTimes(1) })
    expect(clearErr).toHaveBeenCalled()
    const err: unknown = setErr.mock.calls[0]?.[0]
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe('open boom')
    await waitFor(() => { expect(openBtn.disabled).toBe(false) })
    view.unmount()
  })
})
