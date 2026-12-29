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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CabinetClientStore, type CabinetStateSnapshot, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { CommitmentLedgerSection } from '../../packages/dsh-smart-assistant/src/client/contract/cards'
import type { SlotComponent } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { createSafeBrandName, registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/board/brand-and-home'
import { createCabinetPanel, resetCabinetPanelDrafts } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import {
  clearCabinetToast, NMenu, NModal, registerToastOverlay, showCabinetToast,
} from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { applyTurnIntentWithSync, registerCabinetCommands } from '../../packages/dsh-smart-assistant/src/client/conversation/composer-controls'
import { createAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import { THEME_SURFACE_CSS } from '../../packages/dsh-smart-assistant/src/client/contract/theme'
import { fmtVerifyMeta } from '../../packages/dsh-smart-assistant/src/client/reader/reader-model'
import { CABINET_MEMORY_PANEL_ID, createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { createRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(Object.keys(actual).map(k => [k, undefined]))
})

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

function setTextControl(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
  events: ReadonlyArray<'input' | 'change'> = ['input', 'change'],
): void {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype
  const desc = Object.getOwnPropertyDescriptor(proto, 'value')
  desc?.set?.call(el, value)
  for (const type of events) el.dispatchEvent(new Event(type, { bubbles: true }))
}

function parseBodyJson(init?: RequestInit): Record<string, unknown> {
  const raw = typeof init?.body === 'string' ? init.body : '{}'
  return JSON.parse(raw) as Record<string, unknown>
}

beforeEach(() => {
  resetCabinetPanelDrafts()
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

      // Recover load on second seat SOUL.md, make draft dirty, attempt switch -> modal blocks silent drop
      failRead = false
      const selInit = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
      expect([...selInit.options].map(o => o.value)).toEqual(['advisors/chief/SOUL.md', 'advisors/finance/SOUL.md'])
      await act(async () => {
        const sel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
        sel.value = 'advisors/finance/SOUL.md'
        sel.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await settle()
      const ta = m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
      expect(ta.disabled).toBe(false)
      await act(async () => { setTextControl(ta, '- unsaved change\n') })
      await act(async () => {
        const sel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
        sel.value = 'advisors/chief/SOUL.md'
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
    const writeGate = new Promise<void>((r) => { releaseWrite = r })
    let releaseCreate!: () => void
    const createGate = new Promise<void>((r) => { releaseCreate = r })

    const fetchFn: FetchLike = async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return Response.json(makeBaseState())
      if (url.startsWith('api/cabinet.file') && (init?.method ?? 'GET') === 'GET') {
        const key = new URL(url, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        const content = key === 'USER.md' ? '- First rule\n- Second rule\n' : ''
        return Response.json({ ok: true, key, content, sha256: `sha-${key}` })
      }
      if ((url.startsWith('api/cabinet.file') || url.startsWith('api/cabinet.memory-item')) && init?.method === 'POST') {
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
    const slowRefreshGate = new Promise<void>((r) => { releaseSlowRefresh = r })
    let releaseMutation!: () => void
    const mutationGate = new Promise<void>((r) => { releaseMutation = r })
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
      uiWorkspace: { openSession: (sid) => { opened.push(sid) }, archiveSession: async (sid) => { archived.push(sid) } },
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
        posted = parseBodyJson(init)
        const intent = { depthMode: posted.depthMode, explicitDepth: true }
        return Response.json({ ok: true, sessionId: 'sess-chief', intent, turnIntentBySession: { 'sess-chief': intent } })
      }
      return Response.json({ ok: true })
    })
    await store.refresh()
    await applyTurnIntentWithSync(store, 'sess-chief', { depthMode: target }, 'en', hasExplicit)
    expect(posted?.depthMode).toBe(target)
    expect(store.getSnapshot().turnIntentBySession?.['sess-chief']?.depthMode).toBe(expectedDepth)
  })
})

describe('UX Contract 5: Round-3 DSH 0.2.2 UI/UX hardening (BUG-478..488)', () => {
  it('/481/482/488: Memory Hub renders pending growthProposals with untrusted RiskConfirmation, overdue restate Save/Cancel, skills empty/dirty guards, and Per-Seat error retry', async () => {
    let failSeatMem = true
    let saveSkillCalls = 0
    let approveGrowthCalls = 0
    const approvedIds: string[] = []
    const demoSkills = [
      { scope: 'shared', slug: 'demo-skill', title: 'Demo Skill', description: 'desc', body: '# Demo\nBody', seats: [] },
    ]
    const baseState = makeBaseState({
      growthProposals: [
        {
          id: 'gp-trusted', kind: 'skill', origin: 'deliverable-distill', status: 'pending', targetScope: 'shared', title: '周报模板打法',
          allowedActions: ['confirm', 'dismiss'],
          summary: '固化周报结构', draftBody: '# Weekly\n- Step 1', skillSlug: 'weekly-tmpl',
          untrustedContext: false, createdAt: '2026-12-06T00:00:00Z',
        },
        {
          id: 'gp-untrusted', kind: 'rule', origin: 'agent-tool', status: 'pending', targetScope: 'shared', title: '外部来源规则',
          allowedActions: ['confirm', 'dismiss'],
          summary: '需二次确认', lineText: 'Check FX rate',
          untrustedContext: true, createdAt: '2026-12-06T01:00:00Z',
        },
      ],
      overdueCommitments: [
        { id: 'oc-1', text: '12 月 5 日前复盘 Q4 预算', dueDate: '2026-12-05', overdueDays: 2 },
      ],
    })
    const fetchMock: FetchLike = async (url, init) => {
      if (url === 'api/cabinet.state') return Response.json(baseState)
      if (url.startsWith('api/cabinet.file?')) {
        if ((url.includes('advisors/chief/MEMORY.md') || url.includes('advisors%2Fchief%2FMEMORY.md')) && failSeatMem) {
          return new Response('disk read failed', { status: 500 })
        }
        if (url.includes('shared%2Fcommitments.md') || url.includes('shared/commitments.md')) {
          return Response.json({
            ok: true,
            content: '# Commitments\n- [ ] `oc-1` 复盘 Q4 预算 <!-- due=2020-01-01 | quote=董事会原话 | session=sess-chief -->\n',
            mtimeMs: 100,
          })
        }
        return Response.json({ ok: true, content: '# Chief Memory\n- Keeps Q4 notes', mtimeMs: 100 })
      }
      if (url === 'api/cabinet.growth') {
        const body = parseBodyJson(init) as { action?: string; id?: string; decision?: string }
        if (body.action === 'resolve') {
          approveGrowthCalls++
          approvedIds.push(`${body.id ?? ''}:${body.decision ?? ''}`)
          return Response.json({ ok: true })
        }
        if (body.action === 'list-skills') return Response.json({ ok: true, skills: demoSkills })
        if (body.action === 'save-skill') { saveSkillCalls++; return Response.json({ ok: true, skills: demoSkills }) }
        return Response.json({ ok: true })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const selectedPanels: Array<string | null> = []
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id) => { selectedPanels.push(id) },
      },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-chief', subscribe: () => () => {} }, openTab: () => {}, openResource: () => {} },
    }

    // 1. AmbientDock routes untrusted growth proposal to Memory Hub instead of dead-end direct approve
    const Dock = createAmbientDock(ctx, store)
    const mDock = mount(React.createElement(Dock))
    const untrustedBtn = mDock.el.querySelector('[data-testid="dsha-dock-growth-confirm"]') as HTMLButtonElement | null
    expect(untrustedBtn).not.toBeNull()
    expect(untrustedBtn?.textContent).toMatch(/前往核对|Review/)
    await act(async () => { untrustedBtn!.click(); await Promise.resolve() })
    expect(selectedPanels.at(-1)).toBe(CABINET_MEMORY_PANEL_ID)
    expect(approveGrowthCalls).toBe(0)
    mDock.unmount()

    // 2. Memory Hub renders pending growth proposals & gates untrusted approval behind NRiskConfirm
    const Hub = createMemoryHubPanel(ctx, store)
    const mHub = mount(React.createElement(Hub))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-growth"]')).not.toBeNull()
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-growth-gp-trusted"]')).not.toBeNull()
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-growth-gp-untrusted"]')).not.toBeNull()

    // Clicking untrusted approve opens RiskConfirmation modal instead of firing API immediately
    const untrustedApprove = mHub.el.querySelector('[data-testid="dsha-memhub-growth-approve-gp-untrusted"]') as HTMLButtonElement
    await act(async () => { untrustedApprove.click(); await Promise.resolve() })
    expect(approveGrowthCalls).toBe(0)
    const dialog = mHub.el.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    const checkbox = dialog!.querySelector('input[type="checkbox"]') as HTMLInputElement
    const confirmBtn = [...dialog!.querySelectorAll('button')].at(-1) as HTMLButtonElement
    expect(confirmBtn.disabled).toBe(true)
    await act(async () => { checkbox.click(); await Promise.resolve() })
    expect(confirmBtn.disabled).toBe(false)
    await act(async () => { confirmBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(approvedIds).toContain('gp-untrusted:confirm')

    // 3. BUG-481 & M1: Overdue commitments live in Routines / Progress (NOT Memory Hub) with Save/Cancel restate buttons
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-overdue"]')).toBeNull()
    const Rout = createRoutinesPanel(ctx, store)
    const mRout = mount(React.createElement(Rout))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const restateBtn = mRout.el.querySelector('[data-testid^="dsha-overdue-restate-"]') as HTMLButtonElement | null
    expect(restateBtn).not.toBeNull()
    await act(async () => { restateBtn!.click(); await Promise.resolve() })
    expect(mRout.el.querySelector('[data-testid="dsha-overdue-restate-save"]')).not.toBeNull()
    expect(mRout.el.querySelector('[data-testid="dsha-overdue-restate-cancel"]')).not.toBeNull()
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-overdue-restate-cancel"]') as HTMLButtonElement).click() })
    expect(mRout.el.querySelector('[data-testid="dsha-overdue-restate-save"]')).toBeNull()
    mRout.unmount()

    // 4. BUG-488: Per-Seat Memory (under Remembered lens) shows explicit error + Retry instead of empty state, and recovers on Retry
    const memTab = mHub.el.querySelector('[data-testid="dsha-memhub-tab-remembered"]') as HTMLButtonElement
    await act(async () => { memTab.click(); await Promise.resolve(); await Promise.resolve() })
    const seatSel = mHub.el.querySelector('[data-testid="dsha-memhub-seat-select"]') as HTMLSelectElement
    await act(async () => {
      setTextControl(seatSel, 'chief', ['change'])
      await Promise.resolve()
      await Promise.resolve()
    })
    const errBox = mHub.el.querySelector('[data-testid="dsha-memhub-seat-mem-error"]')
    expect(errBox).not.toBeNull()
    failSeatMem = false
    const retryBtn = errBox!.querySelector('button') as HTMLButtonElement
    await act(async () => { retryBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-seat-mem-error"]')).toBeNull()
    expect(mHub.el.textContent).toContain('Keeps Q4 notes')

    // 5. BUG-482: Skills editor blocks empty body & confirms before discarding dirty draft on lens switch
    const playbooksTab = mHub.el.querySelector('[data-testid="dsha-memhub-tab-playbooks"]') as HTMLButtonElement
    await act(async () => { playbooksTab.click(); await Promise.resolve(); await Promise.resolve() })
    const editBtn = [...mHub.el.querySelectorAll('button')].find(b => /微调|编辑|Edit/.test(b.textContent ?? '')) as HTMLButtonElement
    expect(editBtn).toBeDefined()
    await act(async () => { editBtn.click(); await Promise.resolve() })
    const ta = mHub.el.querySelector('[data-testid="dsha-memhub-skill-body"]') as HTMLTextAreaElement
    await act(async () => { setTextControl(ta, '   ', ['input']) })
    const saveSkillBtn = mHub.el.querySelector('[data-testid="dsha-memhub-skill-save"]') as HTMLButtonElement
    await act(async () => { saveSkillBtn.click(); await Promise.resolve() })
    expect(saveSkillCalls).toBe(0)
    // Switching back to Remembered lens while dirty keeps editor open and asks confirmation
    await act(async () => { memTab.click(); await Promise.resolve() })
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-skill-editor"]')).not.toBeNull()
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-skill-discard"]')).not.toBeNull()
    mHub.unmount()
  })

  it('/480: Raw Files double-click save is single-flight and seat form validates authorizedDirs & expands collapsed advanced details', async () => {
    let fileSaveCalls = 0
    let releaseSave!: () => void
    const saveGate = new Promise<void>((r) => { releaseSave = r })
    const store = new CabinetClientStore(async (url, init) => {
      if (url === 'api/cabinet.state') return Response.json(makeBaseState())
      if (url.startsWith('api/cabinet.file?')) return Response.json({ ok: true, content: '# Charter\nOriginal', mtimeMs: 42 })
      if (url === 'api/cabinet.file' && init?.method === 'POST') {
        fileSaveCalls++
        await saveGate
        return Response.json({ ok: true, key: 'advisors/chief/SOUL.md', sha256: 'sha-43', mtimeMs: 43 })
      }
      return Response.json({ ok: true })
    })
    await store.refresh()
    const Panel = createCabinetPanel({ root: {}, effect: fn => fn() }, store)
    const m = mount(React.createElement(Panel))

    // 1. BUG-479: Raw Files save double-click fires strictly 1 POST while in-flight
    const filesTab = m.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement
    await act(async () => { filesTab.click(); await Promise.resolve(); await Promise.resolve() })
    const ta = m.el.querySelector('textarea') as HTMLTextAreaElement
    await act(async () => { setTextControl(ta, '# Charter\nEdited', ['input']) })
    const saveBtn = m.el.querySelector('[data-testid="dsha-file-save"]') as HTMLButtonElement
    await act(async () => { saveBtn.click(); saveBtn.click() })
    expect(fileSaveCalls).toBe(1)
    releaseSave()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    // 2. BUG-480: Seat form rejects relative authorizedDir and auto-expands collapsed advanced section on invalid ID
    const rosterTab = m.el.querySelector('[data-testid="dsha-cab-tab-seats"]') as HTMLButtonElement
    await act(async () => { rosterTab.click(); await Promise.resolve() })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const advDetails = m.el.querySelector('[data-testid="dsha-seat-form-advanced"]') as HTMLDetailsElement
    expect(advDetails.open).toBe(false)
    const dirIn = m.el.querySelector('[data-testid="dsha-seat-dir-path"]') as HTMLInputElement
    await act(async () => { setTextControl(dirIn, 'relative/path', ['input']) })
    const addDirBtn = [...m.el.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(b => b.textContent === '添加') as HTMLButtonElement
    await act(async () => { addDirBtn.click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('绝对路径')
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent).not.toContain('relative/path [')
    // Fill display name & bad seat ID while advanced details is collapsed -> save auto-expands advDetails
    const nameIn = m.el.querySelector('[data-testid="dsha-seat-display-name"]') as HTMLInputElement
    const idIn = m.el.querySelector('[data-testid="dsha-seat-id"]') as HTMLInputElement
    await act(async () => {
      setTextControl(nameIn, '测试席位', ['input'])
      setTextControl(idIn, 'BAD ID!!', ['input'])
    })
    const saveSeatBtn = [...m.el.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(b => b.textContent === '保存') as HTMLButtonElement
    await act(async () => { saveSeatBtn.click(); await Promise.resolve() })
    expect(advDetails.open).toBe(true)
    m.unmount()
  })

  it('/485/487: /routine decoration obeys primary isolation, fmtVerifyMeta eliminates English CJK leaks, and fallback overlays declare data-window-drag-exclude with valid tokens', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeBaseState()))
    await store.refresh()
    const decorated: Array<{ name: string; available: (s: { sessionId?: string }) => boolean }> = []
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      commandUi: {
        register: () => () => {},
        decorate: (d) => { decorated.push(d); return () => {} },
        dismiss: () => {},
      },
    }
    registerCabinetCommands(ctx, store)
    const routineDec = decorated.find(d => d.name === 'routine')
    expect(routineDec).toBeDefined()
    expect(routineDec!.available({ sessionId: 'sess-chief' })).toBe(true)
    expect(routineDec!.available({ sessionId: 'sess-mtr-1' })).toBe(true)
    expect(routineDec!.available({ sessionId: 'sess-fin' })).toBe(false)
    expect(routineDec!.available({ sessionId: 'sess-ephemeral' })).toBe(false)

    // BUG-485: every malformed host verification downgrade reason renders pure English in en locale
    const reasons = [
      'verification.json 的 totals 字段格式无效，已降级为席位自报',
      'verification.json 的 figures 字段格式无效，已降级为席位自报',
      'verification.json 的 checks 字段格式无效，已降级为席位自报',
      'verification.json 的 claims 字段格式无效，已降级为席位自报',
      'verification.json 解析失败（非合法 JSON），已降级为席位自报',
      'verification.json 为符号链接或非常规文件，已拒绝读取并降级为席位自报',
      '该交付物未通过宿主核验工具（verify_deliverable），verification.json 仅作为席位自报参考。',
      '算术复算不一致：期望 100，声明 99',
    ]
    for (const reason of reasons) {
      const rendered = fmtVerifyMeta(reason, 'en')
      expect(rendered).toBeDefined()
      expect(/[\u4e00-\u9fff]/.test(rendered ?? ''), `CJK leaked for "${reason}" -> "${String(rendered)}"`).toBe(false)
    }

    // BUG-487: fallback NMenu, NModal, and Toast overlays carry data-window-drag-exclude & no dead --dsw-bg-elevated token
    expect(THEME_SURFACE_CSS).not.toContain('--dsw-bg-elevated')
    const mFallback = mount(React.createElement('div', undefined,
      NMenu({ open: true, anchor: React.createElement('button', undefined, 'Open'), items: [{ id: 'a', label: 'A' }], onSelect: () => {}, onClose: () => {} }),
      NModal({ open: true, title: 'Confirm', closeLabel: 'Close', onClose: () => {} }),
    ))
    expect(mFallback.el.querySelector('[data-dsha-card-menu]')?.hasAttribute('data-window-drag-exclude')).toBe(true)
    expect(mFallback.el.querySelector('[data-dsha-modal-fb]')?.hasAttribute('data-window-drag-exclude')).toBe(true)
    mFallback.unmount()

    let overlayComp: SlotComponent | undefined
    registerToastOverlay({
      root: {},
      effect: fn => fn(),
      slots: { inject: (_n, c) => c(), register: (_meta, comp) => { overlayComp = comp; return () => {} } },
    })
    showCabinetToast('First notice', { tone: 'warning' })
    showCabinetToast('Second notice', { tone: 'success' })
    const mToast = mount(React.createElement(overlayComp! as React.ComponentType))
    expect(mToast.el.querySelector('[data-testid="dsha-toast-stack"]')?.hasAttribute('data-window-drag-exclude')).toBe(true)
    expect(mToast.el.querySelector('[data-testid="dsha-toast-fallback"]')?.hasAttribute('data-window-drag-exclude')).toBe(true)
    mToast.unmount()
    clearCabinetToast()
  })
})

describe('UX Contract 6: destructive confirmation parity', () => {
  it('overdue commitment cancel arms on the first click and cancels only on the second', async () => {
    const posts: Array<Record<string, unknown>> = []
    const store = new CabinetClientStore(async (url, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url === 'api/cabinet.commitments') { posts.push(body); return Response.json({ ok: true }) }
      return Response.json({ ok: true })
    })
    const md = [
      '- [ ] `od1` Overdue rent <!-- due=2020-01-01T00:00:00.000Z|quote=pay|session=s1 -->',
      '- [ ] `n1` Future task <!-- due=2099-01-01T00:00:00.000Z|quote=later|session=s2 -->',
    ].join('\n')
    const emptyState: CabinetStateSnapshot = {
      ready: true, loading: false, dataDir: '/tmp', deskDir: '/tmp/desk',
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
    }
    const m = mount(React.createElement(CommitmentLedgerSection, {
      markdown: md,
      ctx: { root: {}, effect: () => () => {} },
      store,
      state: emptyState,
      lang: 'zh',
      overdueTestId: 'dsha-overdue',
      emptyHint: 'empty',
    }))
    try {
      await act(async () => { await Promise.resolve() })
      const first = m.el.querySelector('[data-testid="dsha-overdue-cancel-od1"]') as HTMLButtonElement | null
      expect(first).not.toBeNull()
      expect(first?.textContent).toBe('作废')
      await act(async () => { first!.click(); await Promise.resolve() })
      expect(posts).toHaveLength(0)
      const armed = m.el.querySelector('[data-testid="dsha-overdue-cancel-od1"]') as HTMLButtonElement
      expect(armed.textContent).toContain('再次点击作废')
      await act(async () => { armed.click(); await Promise.resolve(); await Promise.resolve() })
      expect(posts).toEqual([{ action: 'cancel', id: 'od1' }])
    } finally {
      m.unmount()
    }
  })
})
