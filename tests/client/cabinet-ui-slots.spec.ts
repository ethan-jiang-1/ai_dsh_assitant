// @vitest-environment happy-dom
/**
 * Phase 3 native client UI slot tests:
 * - `sidebar.session.row.leading`, `sidebar.session.row.hover`, `sidebar.workspaces.session.menu.item`
 * - `sidebar.panellist` + `main[key='cabinet']` (seats, pickDirectory + listDirectory fallback, conflicts, audit)
 * - Two-phase `sidebarRightTabs` + `sidebar.right.pane.tab` (`SourceLinkedReader` narrow dual-tab + P1-2 handoff)
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/api'
import { CABINET_PANEL_ID, maybeOpenCabinetOnDay0, registerCabinetPanel } from '../../packages/dsh-smart-assistant/src/client/cabinet-panel'
import type { ClientContext, SidebarRightTabDefinition } from '../../packages/dsh-smart-assistant/src/client/chrome/contracts'
import { bindClientRequire } from '../../packages/dsh-smart-assistant/src/client/chrome/runtime'
import { SourceLinkedReader } from '../../packages/dsh-smart-assistant/src/client/home/source-linked-reader'
import { CABINET_READER_ID, CABINET_READER_KIND, openDeliverableInReader, registerRightSidebarReader } from '../../packages/dsh-smart-assistant/src/client/reader-tab'
import { registerSidebarSlots } from '../../packages/dsh-smart-assistant/src/client/sidebar-slots'

bindClientRequire((spec: string) => {
  if (spec === 'react') return React
  throw new Error(`unexpected require(${spec})`)
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
function mount(element: React.ReactElement) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  containers.push(el)
  const root = createRoot(el)
  act(() => { root.render(element) })
  return { el, root, unmount: () => { act(() => { root.unmount() }) } }
}

afterEach(() => {
  while (containers.length > 0) containers.pop()!.remove()
})

function makeMockFetch() {
  const calls: Array<{ url: string; method: string; body?: unknown }> = []
  const statePayload = {
    ok: true,
    dataDir: '/tmp/cabinet',
    deskDir: '/tmp/cabinet/desk',
    manifest: {
      schemaVersion: 1 as const,
      revision: 3,
      deskDir: '/tmp/cabinet/desk',
      seats: [
        {
          id: 'advisor-alpha',
          displayName: '战略幕僚',
          roleSummary: '统筹经营决策与跨席复核',
          preset: 'cabinet-general' as const,
          clearance: 'confidential' as const,
          canDispatch: true,
          canConsult: ['advisor-beta'],
          authorizedDirs: [{ path: '/tmp/biz', mode: 'read' as const }],
          skills: [],
          badge: '策',
          color: '#0f766e',
          currentSessionId: 'sess-alpha',
        },
        {
          id: 'advisor-beta',
          displayName: '数据幕僚',
          roleSummary: '离线财务核算与报表核验',
          preset: 'cabinet-sealed' as const,
          clearance: 'confidential' as const,
          canDispatch: false,
          canConsult: [],
          authorizedDirs: [],
          skills: [],
          badge: '数',
          color: '#1d4ed8',
          currentSessionId: 'sess-beta',
        },
      ],
    },
    conflicts: [{
      id: 'cfl-1',
      targetFile: 'shared/MEMORY.md',
      existingClaim: '毛利率目标 35%',
      proposedClaim: '毛利率目标 38%',
      sourceSessionId: 'sess-alpha',
      untrusted: true,
      detectedAt: '2026-11-28T09:00:00.000Z',
      status: 'pending' as const,
    }],
    auditTail: [{
      timestamp: '2026-11-28T09:15:00.000Z',
      kind: 'hard-deny' as const,
      seatId: 'advisor-beta',
      sessionId: 'sess-beta',
      toolName: 'web_fetch',
      outcome: 'denied' as const,
      detail: 'sealed tier blocks external network',
    }],
    deliverables: [{
      dir: 'deliverables/q3-review',
      title: 'Q3 经营复核',
      files: ['memo.md', 'calc.mjs', 'verify.json'],
      updatedAt: '2026-11-28T09:30:00.000Z',
      verified: true,
      factCount: 1,
      authorSeatId: 'advisor-beta',
      authorLabel: '数据幕僚',
    }],
    schedulesBySeat: {
      'advisor-alpha': [{ id: 'sch-1', title: '每日晨报', scheduledAt: '2026-11-29T08:00:00Z', kind: 'cron' }],
    },
    seatBlankById: { 'advisor-alpha': true, 'advisor-beta': true },
  }

  const fetchFn: FetchLike = async (input, init) => {
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ url: input, method, body })
    if (input.startsWith('api/cabinet.state')) return Response.json(statePayload)
    if (input.startsWith('api/cabinet.seat')) {
      return Response.json({ ok: true, outcome: { newSessionId: 'sess-alpha-v2', migratedScheduleCount: 1 } })
    }
    if (input.startsWith('api/cabinet.desk')) {
      const target = (body as { deskDir?: string } | undefined)?.deskDir
      if (target === '~/.ssh') {
        return Response.json({ ok: false, errorCode: 'forbidden_root', error: 'forbidden ssh', warnings: [] })
      }
      if (target === '/tmp/warn-repo') {
        return Response.json({ ok: true, warnings: ['contains AGENTS.md'], warningCodes: ['agents_md'] })
      }
      return Response.json({ ok: true, warnings: [] })
    }
    if (input.startsWith('api/cabinet.file') && method === 'GET') {
      const key = new URL(input, 'http://localhost').searchParams.get('key')
      return Response.json({ ok: true, key, content: key?.endsWith('MEMORY.md') ? '# Mem\n- item 1\n' : '# Principal\n' })
    }
    if (input.startsWith('api/cabinet.file') && method === 'POST') return Response.json({ ok: true, key: 'USER.md' })
    if (input.startsWith('api/cabinet.conflict')) return Response.json({ ok: true, conflicts: [] })
    if (input.startsWith('api/cabinet.deliverable')) {
      return Response.json({
        ok: true,
        bundle: {
          ok: true,
          dir: 'deliverables/q3-review',
          files: ['memo.md', 'calc.mjs', 'verify.json'],
          primaryFile: 'memo.md',
          primaryContent: '## 事实\n- 净营收 1,300 万 (`sources/q3.csv:L2-L2`)\n## 假设\n- 汇率不变\n## 建议\n- 通过预算\n',
          citations: ['sources/q3.csv'],
        },
        scriptFile: 'calc.mjs',
        scriptContent: 'const net = 1300',
        verification: {
          header: '算术复核全项通过 (1/1)',
          rows: [{ label: '净营收合计', value: '¥1,300 万', ok: true }],
        },
      })
    }
    if (input.startsWith('api/cabinet.source')) {
      return Response.json({ ok: true, path: 'sources/q3.csv', content: 'metric,val\nnet,1300\n', truncated: false, highlightLines: [2, 2] })
    }
    return Response.json({ ok: false, error: 'not found' }, { status: 404 })
  }

  return { fetchFn, calls }
}

describe('Phase 3 native desktop UI slots', () => {
  it('registers all 4 native slots and drives leading badge, hover card, and rotate menu item', async () => {
    const { fetchFn, calls } = makeMockFetch()
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()

    const registered = new Map<string, { decl: Record<string, unknown>; comp: (props: never) => React.ReactElement | null }>()
    const openedSessions: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: (install) => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(`${decl.name}:${String(decl.id ?? decl.key ?? '')}`, { decl, comp: comp as never }); return () => {} },
      },
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
    }

    registerSidebarSlots(ctx, store)

    // 1. Leading avatar renders for bound seat and returns null for non-seat session
    const leading = registered.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading')!.comp as (p: { sessionId: string }) => React.ReactElement | null
    const m1 = mount(React.createElement(leading, { sessionId: 'sess-alpha' }))
    expect(m1.el.querySelector('[data-testid="dsha-seat-leading-advisor-alpha"]')?.textContent).toBe('策')
    m1.unmount()

    const mUnbound = mount(React.createElement(leading, { sessionId: 'sess-other' }))
    expect(mUnbound.el.textContent).toBe('')
    mUnbound.unmount()

    // 2. Hover card displays tier, role summary, authorized dir count, and next schedule
    const hover = registered.get('sidebar.session.row.hover:dsh-smart-assistant.seat-hover')!.comp as (p: { sessionId: string }) => React.ReactElement | null
    const m2 = mount(React.createElement(hover, { sessionId: 'sess-alpha' }))
    expect(m2.el.textContent).toContain('综合协调档')
    expect(m2.el.textContent).toContain('统筹经营决策与跨席复核')
    expect(m2.el.textContent).toContain('每日晨报')
    m2.unmount()

    // 3. Row menu item dismisses menu, calls rotate API, and opens new session
    const menuComp = registered.get('sidebar.workspaces.session.menu.item:dsh-smart-assistant.rotate-seat')!.comp as (p: {
      sessionId: string
      useMenuOpenState: () => readonly [boolean, (open: boolean) => void]
    }) => React.ReactElement | null
    const setMenuOpen = vi.fn()
    const m3 = mount(React.createElement(menuComp, { sessionId: 'sess-alpha', useMenuOpenState: () => [true, setMenuOpen] as const }))
    const btn = m3.el.querySelector('[data-testid="dsha-menu-rotate-advisor-alpha"]') as HTMLButtonElement
    expect(btn.getAttribute('role')).toBe('menuitem')
    await act(async () => { btn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(setMenuOpen).toHaveBeenCalledWith(false)
    expect(calls.some(c => c.url === 'api/cabinet.seat' && (c.body as { action?: string }).action === 'rotate')).toBe(true)
    expect(openedSessions).toEqual(['sess-alpha-v2'])
    m3.unmount()
    // 4. Blank session hero seat chip slot is registered
    const heroComp = registered.get('conversation.hero.options:dsh-smart-assistant.hero-seat')!.comp as () => React.ReactElement | null
    expect(heroComp).toBeDefined()
  })

  it('renders hero seat chip for bound session and null for unbound session', () => {
    const store = new CabinetClientStore(makeMockFetch().fetchFn)
    return store.refresh().then(() => {
      const registered = new Map<string, { comp: (props: never) => React.ReactElement | null }>()
      let currentSid: string | undefined = 'sess-beta'
      const ctx: ClientContext = {
        root: {},
        effect: (install) => install(),
        slots: {
          inject: (_name, contribute) => contribute(),
          register: (decl, comp) => { registered.set(`${decl.name}:${String(decl.id ?? decl.key ?? '')}`, { comp: comp as never }); return () => {} },
        },
        sidebarRight: { mounted: { getSnapshot: () => currentSid }, openTab: () => {} },
      }
      registerSidebarSlots(ctx, store)
      const heroComp = registered.get('conversation.hero.options:dsh-smart-assistant.hero-seat')!.comp as () => React.ReactElement | null
      const mSeat = mount(React.createElement(heroComp))
      expect(mSeat.el.querySelector('[data-testid="dsha-hero-seat"]')?.textContent).toContain('数据幕僚')
      expect(mSeat.el.querySelector('[data-testid="dsha-hero-seat"]')?.textContent).toContain('机密级')
      mSeat.unmount()

      currentSid = 'sess-unbound'
      const mOther = mount(React.createElement(heroComp))
      expect(mOther.el.textContent).toBe('')
      mOther.unmount()
    })
  })

  it('mounts Cabinet panel with pickDirectory null/reject -> listDirectory fallback, notice tiers, clone diff, line counter, conflicts UI, audit trail, and P1-2 author handoff', async () => {
    const { fetchFn, calls } = makeMockFetch()
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()

    const registered = new Map<string, (props: never) => React.ReactElement>()
    const tabDefs: SidebarRightTabDefinition[] = []
    let mountedSession: string | undefined
    const openedRightTabs: Array<{ kind: string; params: unknown }> = []

    const ctx: ClientContext = {
      root: {},
      effect: (install) => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(`${decl.name}:${String(decl.id ?? decl.key ?? '')}`, comp as never); return () => {} },
      },
      sidebarRightTabs: { register: (def) => { tabDefs.push(def); return () => {} } },
      sidebarRight: {
        mounted: { getSnapshot: () => mountedSession },
        openTab: (kind, opts) => {
          if (mountedSession === undefined) throw new Error('no Session on screen')
          openedRightTabs.push({ kind, params: opts?.params })
        },
      },
      uiWorkspace: {
        openSession: (sid) => { mountedSession = sid },
        pickDirectory: vi.fn().mockRejectedValue(new Error('remote host has no native chooser')),
        listDirectory: vi.fn().mockResolvedValue({
          path: '/workspace/principal',
          crumbs: [{ name: 'workspace', path: '/workspace' }],
          entries: [{ name: 'DesktopDesk', path: '/workspace/principal/DesktopDesk' }],
        }),
      },
    }

    registerCabinetPanel(ctx, store)
    registerRightSidebarReader(ctx, store)

    expect(tabDefs).toHaveLength(1)
    expect(tabDefs[0]?.id).toBe(CABINET_READER_ID)
    expect(tabDefs[0]?.kind).toBe(CABINET_READER_KIND)
    expect(registered.has(`sidebar.panellist:${CABINET_PANEL_ID}`)).toBe(true)
    expect(registered.has(`main:${CABINET_PANEL_ID}`)).toBe(true)
    expect(registered.has(`sidebar.right.pane.tab:${CABINET_READER_ID}`)).toBe(true)

    const Panel = registered.get(`main:${CABINET_PANEL_ID}`)!
    const m = mount(React.createElement(Panel as () => React.ReactElement))

    // P1-1 & P1-2: Day-0 guide visible, Chinese executive copy (no raw `confidential` / `dirs` / `sched`)
    expect(m.el.querySelector('[data-testid="dsha-day0-guide"]')).not.toBeNull()
    const cardAlpha = m.el.querySelector('[data-testid="dsha-seat-card-advisor-alpha"]')!
    expect(cardAlpha.textContent).toContain('机密级')
    expect(cardAlpha.textContent).toContain('发起首轮对话')
    expect(cardAlpha.textContent).not.toContain('0 sched')

    // Native pickDirectory returning null (canceled) also degrades to listDirectory browser
    ;(ctx.uiWorkspace!.pickDirectory as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
    const pickBtn = m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement
    await act(async () => { pickBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-dir-browser"]')?.textContent).toContain('DesktopDesk')

    // Left sidebar icon shows pending conflict badge
    const IconComp = registered.get(`sidebar.panellist:${CABINET_PANEL_ID}`)! as (p: { size?: number }) => React.ReactElement
    const mIcon = mount(React.createElement(IconComp, { size: 16 }))
    expect(mIcon.el.querySelector('[data-testid="dsha-nav-conflict-badge"]')?.textContent).toBe('1')
    mIcon.unmount()

    // P1-2 & P1-3: Validate desk notice renders localized Chinese text, warns cleanly without "通过", and clears on tab switch
    const deskIn = m.el.querySelector('[data-testid="dsha-desk-input"]') as HTMLInputElement
    const valBtn = [...m.el.querySelectorAll('button')].find(b => b.textContent === '校验') as HTMLButtonElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(deskIn, '/tmp/warn-repo')
      deskIn.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () => { valBtn.click(); await Promise.resolve(); await Promise.resolve() })
    const warnNotice = m.el.querySelector('[data-testid="dsha-cab-notice"]')
    expect(warnNotice?.className).toContain('warn')
    expect(warnNotice?.textContent).toContain('AGENTS.md')
    expect(warnNotice?.textContent).not.toContain('路径校验通过')

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(deskIn, '~/.ssh')
      deskIn.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () => { valBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.className).toContain('err')
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('禁止将系统凭据')
    expect(m.el.querySelector('[data-testid="dsha-cab-notice-close"]')).not.toBeNull()

    // Clone form renders inherit vs strip preview
    const cloneBtn = [...cardAlpha.querySelectorAll('button')].find(b => b.textContent === '克隆') as HTMLButtonElement
    await act(async () => { cloneBtn.click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent).toContain('克隆继承项')
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent).toContain('强制剥离项')

    // Switch to Files & Conflicts tab: stale notice cleared, MEMORY.md shows live line count, conflict shows source seat
    const brainTab = m.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement
    await act(async () => { brainTab.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    const fileSel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(fileSel, 'shared/MEMORY.md')
      fileSel.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve(); await Promise.resolve()
    })
    expect(m.el.querySelector('[data-testid="dsha-mem-line-count"]')?.textContent).toContain('/ 200')
    expect(m.el.querySelector('[data-testid="dsha-conflict-cfl-1"]')?.textContent).toContain('毛利率目标 38%')
    expect(m.el.querySelector('[data-testid="dsha-conflict-cfl-1"]')?.textContent).toContain('战略幕僚')
    expect(m.el.querySelector('[data-testid="dsha-conflict-cfl-1"]')?.textContent).toContain('外部/不可信来源')

    // Switch to Audit tab: includes table headers
    const auditTab = m.el.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement
    await act(async () => { auditTab.click(); await Promise.resolve() })
    expect(m.el.querySelector('thead')?.textContent).toContain('详情')
    expect(m.el.textContent).toContain('sealed tier blocks external network')

    // Switch to Deliverables tab and trigger P1-2 two-step open matching deliverable author seat (advisor-beta -> sess-beta)
    const delivTab = m.el.querySelector('[data-testid="dsha-cab-tab-deliverables"]') as HTMLButtonElement
    await act(async () => { delivTab.click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-deliv-deliverables/q3-review"]')?.textContent).toContain('已机械复核')
    const inspectBtn = m.el.querySelector('[data-testid="dsha-deliv-deliverables/q3-review"] button') as HTMLButtonElement
    await act(async () => {
      inspectBtn.click()
      await new Promise(resolve => setTimeout(resolve, 40))
    })
    expect(mountedSession).toBe('sess-beta')
    expect(openedRightTabs).toHaveLength(1)
    expect(openedRightTabs[0]?.kind).toBe(CABINET_READER_KIND)
    expect((openedRightTabs[0]?.params as { dir: string; authorLabel?: string }).dir).toBe('deliverables/q3-review')
    expect((openedRightTabs[0]?.params as { authorLabel?: string }).authorLabel).toBe('数据幕僚')
    m.unmount()

    // Test right-sidebar ReaderTab body directly with narrow dual-tab switch
    const ReaderTab = registered.get(`sidebar.right.pane.tab:${CABINET_READER_ID}`)! as (p: {
      sessionId: string
      useTabInfo: () => {
        sidebar: { expanded: boolean; fullscreen: boolean }
        panel: { id: string }
        tab: { id: string; kind: string; contentId: string; visible: boolean; navigation: { revision: number; params: unknown }; actions: { close: () => void } }
      }
    }) => React.ReactElement
    const mReader = mount(React.createElement(ReaderTab, {
      sessionId: 'sess-alpha',
      useTabInfo: () => ({
        sidebar: { expanded: true, fullscreen: false },
        panel: { id: 'p1' },
        tab: {
          id: 't1',
          kind: CABINET_READER_KIND,
          contentId: 'sidebar://cabinetReader',
          visible: true,
          navigation: { revision: 1, params: { dir: 'deliverables/q3-review', title: 'Q3 经营复核' } },
          actions: { close: () => {} },
        },
      }),
    }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const factBtn = mReader.el.querySelector('[data-testid="dsha-reader-fact-fact-0"]') as HTMLButtonElement
    expect(factBtn).not.toBeNull()
    // Clicking a cited fact fetches source AND switches narrow right-sidebar to evidence tab (with hydrated verify rows!)
    await act(async () => { factBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(mReader.el.textContent).toContain('算术复核全项通过 (1/1)')
    expect(mReader.el.textContent).toContain('净营收合计')
    expect(mReader.el.querySelector('[data-testid="dsha-reader-src-code"]')?.textContent).toContain('L2: net,1300')
    expect(calls.some(c => c.url.startsWith('api/cabinet.source'))).toBe(true)
    mReader.unmount()

    // P1-1: Day-0 auto-selects Cabinet panel when every enabled seat is blank and no panel is open
    const selectedPanels: Array<string | null> = []
    maybeOpenCabinetOnDay0({
      root: {},
      effect: (install) => install(),
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id) => { selectedPanels.push(id) },
      },
    }, store)
    expect(selectedPanels).toEqual([CABINET_PANEL_ID])

    // Verify wide mode renders two-column layout without redundant Close button
    const mWide = mount(React.createElement(SourceLinkedReader, {
      wide: true,
      reader: {
        title: 'Wide Test',
        facts: [{ id: 'f0', text: 'Revenue 1300', citation: 'q3.csv:L2', active: true }],
        assumptions: [],
        recommendations: [],
        verificationRows: [{ label: 'Total', value: '1,300', ok: true }],
        scriptLines: [],
        sourceLines: [{ lineNo: 2, text: 'net,1300', highlight: true }],
        onSelectFact: () => {},
        onClose: () => {},
      },
    }))
    expect(mWide.el.querySelector('[data-testid="dsha-source-linked-reader"]')?.className).toContain('dsha-reader-wide')
    expect(mWide.el.querySelectorAll('.dsha-reader-col')).toHaveLength(2)
    expect([...mWide.el.querySelectorAll('button')].some(b => b.textContent === '关闭' || b.textContent === 'Close')).toBe(false)
    expect(mWide.el.querySelector('[data-testid="dsha-reader-tab-summary"]')).toBeNull()
    expect(mWide.el.querySelector('[data-testid="dsha-reader-fact-f0"]')).not.toBeNull()
    expect(mWide.el.querySelector('[data-testid="dsha-reader-src-code"]')).not.toBeNull()
    mWide.unmount()

    // Direct helper check
    expect(typeof openDeliverableInReader).toBe('function')
  })
})
