// @vitest-environment happy-dom
/**
 * Parameterized UX Invariant Contract Suites (Rung 2):
 *   - Editable Surface Dirty-State, Load-Guard & Single-Flight Concurrency Matrix
 *   - `CabinetClientStore` Out-of-Order Refresh & Mutation-Epoch Convergence Matrix
 *   - Host-Seam Shortcut, Brand Home Guard & Depth-Toggle Parity Matrix
 *
 * Strictly obeys Gate 2 (`privateMockRegressionProblems`): never calls `ctx.provide('sessions'|'remote'|'modelDirectories', ...)`.
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/api'
import { createSafeBrandName, registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/brand-and-home'
import { createCabinetPanel, resetCabinetPanelDrafts } from '../../packages/dsh-smart-assistant/src/client/cabinet-panel'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/chrome/contracts'
import { clearCabinetToast, resetPrimitivesCache } from '../../packages/dsh-smart-assistant/src/client/chrome/primitives'
import { bindClientRequire } from '../../packages/dsh-smart-assistant/src/client/chrome/runtime'
import { applyTurnIntentWithSync } from '../../packages/dsh-smart-assistant/src/client/composer-controls'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/memory-hub-panel'
import { createRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/routines-panel'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mount(node: React.ReactElement): { readonly el: HTMLDivElement; unmount: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => { root.render(node) })
  return { el, unmount: () => { act(() => { root.unmount() }); el.remove() } }
}

function makeBaseState(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    dataDir: '/tmp/cabinet',
    deskDir: '/tmp/desk',
    primarySeatId: 'chief',
    manifest: {
      schemaVersion: 1,
      revision: 1,
      deskDir: '/tmp/desk',
      seats: [
        { id: 'chief', displayName: '私人主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
        { id: 'finance', displayName: '财务与数据官', roleSummary: '核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#0F7652', currentSessionId: 'sess-fin' },
      ],
    },
    matters: [
      { matterId: 'mtr-1', title: 'Q4 核算', summary: '进行中', originSessionId: 'sess-chief', sessionId: 'sess-mtr-1', status: 'active', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T01:00:00.000Z', linkedDispatchIds: [], deliverableDirs: [] },
    ],
    conflicts: [],
    auditTail: [],
    deliverables: [],
    schedulesBySeat: {},
    activeDispatches: [],
    recentDispatches: [],
    memoryProposals: [],
    memoryProposalHistory: [],
    inboxArrivals: [],
    routines: [
      { id: 'rt-1', title: '每日晨报', trigger: 'manual', seatId: 'chief', prompt: '汇报', enabled: false },
    ],
    turnIntentBySession: {},
    primaryTopicSessionIds: [],
    ...overrides,
  }
}

const settle = async (ms = 20): Promise<void> => {
  await act(async () => { await new Promise(r => setTimeout(r, ms)) })
}

function setTextControl(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

beforeEach(() => {
  resetCabinetPanelDrafts()
  bindClientRequire((spec: string) => {
    if (spec === 'react') return React
    if (spec === '@deepseek-ai/dsh-client-ui-primitives') return {}
    throw new Error(`unexpected require(${spec})`)
  })
  resetPrimitivesCache()
})

afterEach(() => {
  clearCabinetToast()
  document.body.innerHTML = ''
})

describe('UX Contract 2: Editable surface dirty-state, load-guard & single-flight matrix', () => {
  it.each([
    {
      surface: 'CabinetPanel brain editor',
      kind: 'cabinet-brain' as const,
    },
    {
      surface: 'MemoryHub source editor',
      kind: 'memhub-source' as const,
    },
  ])('$surface disables editing when initial read fails and guards dirty switches', async ({ kind }) => {
    let failRead = true
    const fetchFn: FetchLike = async (url) => {
      if (url.startsWith('api/cabinet.state')) return Response.json(makeBaseState())
      if (url.startsWith('api/cabinet.file')) {
        if (failRead) return Response.json({ ok: false, error: 'disk read failed' }, { status: 500 })
        const key = new URL(url, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        return Response.json({ ok: true, key, content: `- original ${key}\n`, sha256: `sha-${key}` })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const ctx: ClientContext = { root: {}, effect: fn => fn() }

    if (kind === 'cabinet-brain') {
      const Panel = createCabinetPanel(ctx, store)
      const m = mount(React.createElement(Panel))
      await settle()
      const adv = m.el.querySelector('[data-testid="dsha-desk-advanced"]') as HTMLDetailsElement
      adv.open = true
      await act(async () => { (m.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click() })
      await settle()
      expect((m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement).disabled).toBe(true)
      expect((m.el.querySelector('[data-testid="dsha-file-save"]') as HTMLButtonElement).disabled).toBe(true)

      // Recover load, make draft dirty, attempt switch -> modal blocks silent drop
      failRead = false
      await act(async () => {
        const sel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
        sel.value = 'shared/MEMORY.md'
        sel.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await settle()
      const ta = m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
      expect(ta.disabled).toBe(false)
      await act(async () => { setTextControl(ta, '- unsaved change\n') })
      await act(async () => {
        const sel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
        sel.value = 'USER.md'
        sel.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(m.el.querySelector('[role="dialog"]')?.textContent).toContain('放弃未保存的修改')
      expect((m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement).value).toBe('- unsaved change\n')
      m.unmount()
    } else {
      const Panel = createMemoryHubPanel(ctx, store)
      const m = mount(React.createElement(Panel))
      await settle()
      expect(m.el.querySelector('[data-testid="dsha-memhub-user-error"]')).not.toBeNull()
      expect((m.el.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement).disabled).toBe(true)

      failRead = false
      const retry = m.el.querySelector('[data-testid="dsha-memhub-user-error"] button') as HTMLButtonElement
      await act(async () => { retry.click() })
      await settle()
      await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement).click() })
      const ta = m.el.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement
      await act(async () => { setTextControl(ta, '- unsaved memory\n') })
      await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-shared-edit"]') as HTMLButtonElement).click() })
      expect(m.el.querySelector('[data-testid="dsha-memhub-user-discard-confirm"]')).not.toBeNull()
      expect((m.el.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement).value).toBe('- unsaved memory\n')
      m.unmount()
    }
  })

  it('MemoryHub inline row editor & Routines create form reject empty submits, protect dirty drafts, and enforce single-flight RPC', async () => {
    let fileWrites = 0
    let routineCreates = 0
    let releaseWrite!: () => void
    const writeGate = new Promise<void>(r => { releaseWrite = r })
    let releaseCreate!: () => void
    const createGate = new Promise<void>(r => { releaseCreate = r })

    const fetchFn: FetchLike = async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return Response.json(makeBaseState())
      if (url.startsWith('api/cabinet.file') && (init?.method ?? 'GET') === 'GET') {
        const key = new URL(url, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        const content = key === 'USER.md' ? '- First rule\n- Second rule\n' : ''
        return Response.json({ ok: true, key, content, sha256: `sha-${key}` })
      }
      if (url.startsWith('api/cabinet.file') && init?.method === 'POST') {
        fileWrites += 1
        await writeGate
        return Response.json({ ok: true })
      }
      if (url.startsWith('api/cabinet.routine') && init?.method === 'POST') {
        routineCreates += 1
        await createGate
        return Response.json({ ok: true, routine: { id: 'rt-new', title: 'New', trigger: 'manual', seatId: 'chief', prompt: 'Go', enabled: false }, routines: [] })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const ctx: ClientContext = { root: {}, effect: fn => fn() }

    // 1. MemoryHub inline editor
    const Mem = createMemoryHubPanel(ctx, store)
    const mMem = mount(React.createElement(Mem))
    await settle()
    await act(async () => { (mMem.el.querySelector('[data-testid="dsha-memhub-user-edit-0"]') as HTMLButtonElement).click() })
    const inlineTa = mMem.el.querySelector('textarea') as HTMLTextAreaElement
    // Dirty switch guard to row 1 preserves row 0 draft
    await act(async () => { setTextControl(inlineTa, 'Modified first rule') })
    await act(async () => { (mMem.el.querySelector('[data-testid="dsha-memhub-user-edit-1"]') as HTMLButtonElement).click() })
    expect(mMem.el.querySelector('[data-testid="dsha-memhub-user-inline-discard"]')).not.toBeNull()
    expect((mMem.el.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Modified first rule')

    // Keep editing & double-click Save -> single-flight (only 1 POST while in flight)
    const keepBtn = [...mMem.el.querySelectorAll('button')].find(b => b.textContent === '继续编辑') as HTMLButtonElement
    await act(async () => { keepBtn.click() })
    const saveInlineBtn = mMem.el.querySelector('[data-testid="dsha-memhub-user-inline-save"]') as HTMLButtonElement
    await act(async () => { saveInlineBtn.click(); saveInlineBtn.click() })
    expect(fileWrites).toBe(1)
    releaseWrite()
    await settle()
    mMem.unmount()

    // 2. Routines create form: invalid submit blocked, valid double-click single-flight
    const Routines = createRoutinesPanel(ctx, store)
    const mRt = mount(React.createElement(Routines))
    await settle()
    await act(async () => { (mRt.el.querySelector('[data-testid="dsha-routine-add"]') as HTMLButtonElement).click() })
    const submitBtn = mRt.el.querySelector('[data-testid="dsha-routine-submit"]') as HTMLButtonElement
    await act(async () => { submitBtn.click() })
    expect(routineCreates).toBe(0)

    const rId = mRt.el.querySelector('[data-testid="dsha-routine-id"]') as HTMLInputElement
    const rTitle = mRt.el.querySelector('[data-testid="dsha-routine-title"]') as HTMLInputElement
    const rPrompt = mRt.el.querySelector('[data-testid="dsha-routine-prompt"]') as HTMLInputElement
    await act(async () => {
      setTextControl(rId, 'weekly-risk')
      setTextControl(rTitle, 'Weekly Risk')
      setTextControl(rPrompt, 'Review all open risks')
    })
    await act(async () => { submitBtn.click(); submitBtn.click() })
    expect(routineCreates).toBe(1)
    releaseCreate()
    await settle()
    mRt.unmount()
  })
})

describe('UX Contract 3: CabinetClientStore concurrency & out-of-order refresh matrix', () => {
  it('never drops overlapping refresh during mutation (BUG-399) and discards stale out-of-order refresh (BUG-195)', async () => {
    let rev = 1
    let releaseSlowRefresh!: () => void
    const slowRefreshGate = new Promise<void>(r => { releaseSlowRefresh = r })
    let releaseMutation!: () => void
    const mutationGate = new Promise<void>(r => { releaseMutation = r })
    let stateCalls = 0

    const store = new CabinetClientStore(async (url) => {
      if (url === 'api/cabinet.state') {
        stateCalls += 1
        const callId = stateCalls
        if (callId === 1) {
          // Stale slow refresh
          await slowRefreshGate
          return Response.json(makeBaseState({ manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: [] } }))
        }
        return Response.json(makeBaseState({ manifest: { schemaVersion: 1, revision: rev, deskDir: '/tmp/desk', seats: [] } }))
      }
      if (url === 'api/cabinet.matter') {
        await mutationGate
        rev = 5
        return Response.json({ ok: true, matter: { matterId: 'mtr-1', status: 'archived' } })
      }
      return Response.json({ ok: true })
    })

    // Out-of-order refresh: call #1 starts slow, call #2 finishes faster with rev=2 -> #1 must not clobber #2
    rev = 2
    const pSlow = store.refresh(true)
    const pFast = store.refresh(true)
    await pFast
    expect(store.getSnapshot().manifest.revision).toBe(2)
    releaseSlowRefresh()
    await pSlow
    expect(store.getSnapshot().manifest.revision).toBe(2)

    // Overlapping refresh during closeMatter mutation triggers catch-up refresh once mutation settles (BUG-399)
    const callsBeforeMut = stateCalls
    const mutP = store.closeMatter('mtr-1')
    const overlapping = store.refresh(true)
    releaseMutation()
    await Promise.all([mutP, overlapping])
    await new Promise(r => setTimeout(r, 15))
    expect(stateCalls).toBeGreaterThan(callsBeforeMut)
    expect(store.getSnapshot().manifest.revision).toBe(5)
  })
})

describe('UX Contract 4: Host-seam shortcuts, brand home guard & depth-toggle matrix', () => {
  it('enforces brand return-to-primary, protects primary/specialist sessions on Alt+Meta+A, and respects open modals on Alt+Meta+N', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeBaseState()))
    await store.refresh()
    const opened: string[] = []
    const archived: string[] = []
    let mountedSid: string | undefined = 'sess-chief'

    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: { inject: (_n, c) => c(), register: () => () => {} },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => mountedSid, subscribe: () => () => {} }, openTab: () => {}, openResource: () => {} },
      uiWorkspace: { openSession: sid => { opened.push(sid) }, archiveSession: async sid => { archived.push(sid) } },
    }
    registerBrandAndHome(ctx, store)

    // Brand click navigates back to primary seat without spawning any topic
    const Brand = createSafeBrandName(ctx, store)
    const mBrand = mount(React.createElement(Brand))
    await act(async () => { (mBrand.el.querySelector('[data-testid="dsha-brand-name"]') as HTMLElement).click() })
    expect(opened.at(-1)).toBe('sess-chief')
    mBrand.unmount()

    // Alt+Meta+A on primary & specialist sessions is blocked (BUG-396)
    for (const sid of ['sess-chief', 'sess-fin']) {
      mountedSid = sid
      const ev = new KeyboardEvent('keydown', { code: 'KeyA', altKey: true, metaKey: true, bubbles: true, cancelable: true })
      window.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(true)
    }
    expect(archived).toEqual([])

    // Alt+Meta+N is NOT intercepted while a modal dialog is open (BUG-225)
    const modal = document.createElement('div')
    modal.setAttribute('role', 'dialog')
    document.body.appendChild(modal)
    const openedBeforeModal = opened.length
    const evModal = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(evModal)
    expect(evModal.defaultPrevented).toBe(false)
    expect(opened.length).toBe(openedBeforeModal)
  })

  it.each([
    { target: 'deep' as const, hasExplicit: true, expectedDepth: 'deep' },
    { target: 'quick' as const, hasExplicit: false, expectedDepth: 'quick' },
  ])('applyTurnIntentWithSync persists $target cleanly when no native directory blocks it', async ({ target, hasExplicit, expectedDepth }) => {
    let posted: Record<string, unknown> | undefined
    const store = new CabinetClientStore(async (url, init) => {
      if (url === 'api/cabinet.state') return Response.json(makeBaseState())
      if (url === 'api/cabinet.turn-intent') {
        posted = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        return Response.json({ ok: true, turnIntentBySession: { 'sess-chief': { depthMode: posted.depthMode, explicitDepth: true } } })
      }
      return Response.json({ ok: true })
    })
    await store.refresh()
    await applyTurnIntentWithSync(store, 'sess-chief', { depthMode: target }, 'en', hasExplicit)
    expect(posted?.depthMode).toBe(target)
    expect(store.getSnapshot().turnIntentBySession?.['sess-chief']?.depthMode).toBe(expectedDepth)
  })
})
