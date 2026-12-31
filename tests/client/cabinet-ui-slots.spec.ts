// @vitest-environment happy-dom
/**
 * Phase 3 native client UI slot tests:
 * - `sidebar.session.row.leading`, `sidebar.session.row.hover`, `sidebar.workspaces.session.menu.item`
 * - `sidebar.panellist` + `main[key='cabinet']` (seats, pickDirectory + listDirectory fallback, conflicts, audit)
 * - Two-phase `sidebarRightTabs` + `sidebar.right.pane.tab` (`SourceLinkedReader` narrow dual-tab + P1-2 handoff)
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'lightningcss'
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clipText, registerAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { registerAssistantActions } from '../../packages/dsh-smart-assistant/src/client/conversation/assistant-actions'
import { CABINET_HOME_PANEL_ID, registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/board/brand-and-home'
import { CABINET_PANEL_ID, createCabinetPanel, maybeFocusPrimaryOnDay0, registerCabinetPanel, resetCabinetPanelDrafts } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import { registerCabinetCommands, registerComposerControls } from '../../packages/dsh-smart-assistant/src/client/conversation/composer-controls'
import { registerMatterCards } from '../../packages/dsh-smart-assistant/src/client/conversation/matter-cards'
import { CABINET_MEMORY_PANEL_ID, registerMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import type { ClientContext, SidebarRightTabDefinition, SlotComponent } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { provideOptionalService, readOptionalService, subscribeOptionalServices } from '../../packages/dsh-smart-assistant/src/client/contract/runtime'
import { GROK_BOT_DSW_TOKENS, installThemeVars } from '../../packages/dsh-smart-assistant/src/client/contract/theme'
import { SourceLinkedReader } from '../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader'
import { CABINET_GUIDE_ID, CABINET_READER_ID, CABINET_READER_KIND, openDeliverableInReader, registerRightSidebarReader } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'
import { CABINET_ROUTINES_PANEL_ID, registerRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'
import { CABINET_PROGRESS_VIEW_ID, registerSessionViews } from '../../packages/dsh-smart-assistant/src/client/conversation/session-views'
import { registerSidebarSlots, seatBadge } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import sharedStyles from '../../packages/dsh-smart-assistant/src/client/contract/shared.module.css'
import convStyles from '../../packages/dsh-smart-assistant/src/client/conversation/conversation.module.css'
import readerStyles from '../../packages/dsh-smart-assistant/src/client/reader/reader.module.css'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return Object.fromEntries(Object.keys(actual).map(k => [k, undefined]))
})

function compileClientModuleCss(relPath: string): { readonly css: string; readonly exports: Readonly<Record<string, string>> } {
  const code = readFileSync(join(process.cwd(), 'packages', 'dsh-smart-assistant', 'src', 'client', relPath))
  const res = transform({
    filename: `src/client/${relPath}`,
    code,
    ...(relPath.endsWith('.module.css') ? { cssModules: { pattern: 'dsha-[hash]_[local]' } } : {}),
    minify: true,
  })
  const exports: Record<string, string> = {}
  for (const [k, v] of Object.entries(res.exports ?? {})) exports[k] = v.name
  return { css: res.code.toString(), exports }
}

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

function slotKey(decl: { readonly name: string; readonly id?: unknown; readonly key?: unknown }, fallback = ''): string {
  const raw = decl.id ?? decl.key
  const suffix = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : fallback
  return `${decl.name}:${suffix}`
}

function parseBodyJson(init?: RequestInit): Record<string, unknown> {
  const raw = typeof init?.body === 'string' ? init.body : '{}'
  return JSON.parse(raw) as Record<string, unknown>
}

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
}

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
    }, {
      timestamp: '2026-11-28T09:16:00.000Z',
      kind: 'ifc-transfer' as const,
      seatId: 'advisor-alpha',
      sessionId: 'sess-alpha',
      toolName: 'cabinet_ask',
      outcome: 'asked' as const,
      detail: 'confirm external send',
    }, {
      timestamp: '2026-11-28T09:16:05.000Z',
      kind: 'ifc-transfer' as const,
      seatId: 'advisor-alpha',
      sessionId: 'sess-alpha',
      toolName: 'cabinet_ask',
      outcome: 'allowed-once' as const,
      detail: '高管裁决：允许一次 — confirm external send',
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
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined
    calls.push({ url: input, method, body })
    if (input.startsWith('api/cabinet.state')) return Response.json(statePayload)
    if (input.startsWith('api/cabinet.seat-direct')) {
      return Response.json({ ok: true, seatId: (body as { seatId?: string })?.seatId, sessionId: 'sess-direct-lazy' })
    }
    if (input.startsWith('api/cabinet.memory-proposal')) return Response.json({ ok: true, memoryProposals: [] })
    if (input.startsWith('api/cabinet.inbox')) return Response.json({ ok: true, sessionId: 'sess-alpha', inboxArrivals: [] })
    if (input.startsWith('api/cabinet.dispatch')) return Response.json({ ok: true, activeDispatches: [] })
    if (input.startsWith('api/cabinet.seat')) {
      return Response.json({ ok: true, outcome: { newSessionId: 'sess-alpha-v2', migratedScheduleCount: 1 } })
    }
    if (input.startsWith('api/cabinet.desk')) {
      const target = (body as { deskDir?: string } | undefined)?.deskDir
      if (target === '~/.ssh') {
        return Response.json({ ok: false, errorCode: 'forbidden_root', forbiddenReason: 'credentials', error: 'forbidden ssh', warnings: [] })
      }
      if (target === '/tmp/plugin-pkg') {
        return Response.json({ ok: false, errorCode: 'forbidden_root', forbiddenReason: 'plugin_package', error: 'Desk directory conflicts with forbidden plugin package directory.', warnings: [] })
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
    if (input.startsWith('api/cabinet.file') && method === 'POST') return Response.json({ ok: true, key: 'USER.md', sha256: 'sha-saved' })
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
          trust: 'host-recomputed',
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

    const registered = new Map<string, { decl: Record<string, unknown>; comp: SlotComponent }>()
    const openedSessions: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(slotKey(decl), { decl, comp }); return () => {} },
      },
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
    }

    registerSidebarSlots(ctx, store)

    // 1. Leading avatar renders for bound seat (including muted disabled state) and returns null for non-seat session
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

    // 3. Row menu item renders alignment SVG icon, dismisses menu, calls rotate API, and opens new session
    const menuComp = registered.get('sidebar.workspaces.session.menu.item:dsh-smart-assistant.rotate-seat')!.comp as (p: {
      sessionId: string
      useMenuOpenState: () => readonly [boolean, (open: boolean) => void]
    }) => React.ReactElement | null
    const setMenuOpen = vi.fn()
    const m3 = mount(React.createElement(menuComp, { sessionId: 'sess-alpha', useMenuOpenState: () => [true, setMenuOpen] as const }))
    const btn = m3.el.querySelector('[data-testid="dsha-menu-rotate-advisor-alpha"]') as HTMLButtonElement
    expect(btn.getAttribute('role')).toBe('menuitem')
    expect(btn.querySelector('svg')).not.toBeNull()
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
      const registered = new Map<string, { comp: SlotComponent }>()
      let currentSid: string | undefined = 'sess-beta'
      const ctx: ClientContext = {
        root: {},
        effect: install => install(),
        slots: {
          inject: (_name, contribute) => contribute(),
          register: (decl, comp) => { registered.set(slotKey(decl), { comp }); return () => {} },
        },
        sidebarRight: { mounted: { getSnapshot: () => currentSid }, openTab: () => {} },
      }
      registerSidebarSlots(ctx, store)
      const heroComp = registered.get('conversation.hero.options:dsh-smart-assistant.hero-seat')!.comp as () => React.ReactElement | null
      const mSeat = mount(React.createElement(heroComp))
      expect(mSeat.el.querySelector('[data-testid="dsha-hero-seat"]')?.textContent).toContain('数据幕僚')
      expect(mSeat.el.querySelector('[data-testid="dsha-hero-seat"]')?.textContent).toContain('机密级')
      expect(mSeat.el.querySelector(`[data-testid="dsha-hero-seat"] .${convStyles.heroRole}`)?.textContent).toContain('离线财务核算与报表核验')
      mSeat.unmount()

      currentSid = 'sess-unbound'
      const mOther = mount(React.createElement(heroComp))
      expect(mOther.el.querySelector('[data-testid="dsha-hero-unbound"]')?.textContent).toContain('临时对话')
      expect(mOther.el.querySelector('[data-testid="dsha-hero-back-primary"]')?.textContent).toContain('战略幕僚')
      mOther.unmount()
    })
  })

  it('mounts Cabinet panel with pickDirectory null/reject -> listDirectory fallback, notice tiers, clone diff, line counter, conflicts UI, audit trail, and P1-2 author handoff', async () => {
    const { fetchFn, calls } = makeMockFetch()
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()

    const registered = new Map<string, SlotComponent>()
    const tabDefs: SidebarRightTabDefinition[] = []
    let mountedSession: string | undefined
    const openedRightTabs: Array<{ kind: string; params: unknown }> = []

    const pickDirMock = vi.fn<() => Promise<string | null>>().mockRejectedValue(new Error('remote host has no native chooser'))
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(slotKey(decl), comp); return () => {} },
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
        pickDirectory: pickDirMock,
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
    expect(tabDefs[0]?.title('')).toBe('核验阅读')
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

    // BUG-486: native pickDirectory returning null (user canceled) stays silent without opening fallback browser;
    // only a rejected/unavailable pickDirectory degrades to listDirectory browser.
    ;(ctx.uiWorkspace!.pickDirectory as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
    const pickBtn = m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement
    await act(async () => { pickBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-dir-browser"]')).toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    ;(ctx.uiWorkspace!.pickDirectory as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('picker unavailable'))
    await act(async () => { pickBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-dir-browser"]')?.textContent).toContain('DesktopDesk')

    // Left sidebar footer utility badge ownership: Memory owns conflict+proposal count, Team stays quiet unless a dispatch awaits approval
    registerMemoryHubPanel(ctx, store)
    expect(registered.has(`main:${CABINET_MEMORY_PANEL_ID}`)).toBe(true)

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
    expect(warnNotice?.getAttribute('data-dsha-tone')).toBe('warn')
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

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(deskIn, '/tmp/plugin-pkg')
      deskIn.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () => { valBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('不能将包含插件源码的目录设为工作台')

    // Clone form renders source seat displayName + inherit vs strip preview (via native ⋯ Menu)
    const moreAlpha = cardAlpha.querySelector('[data-testid="dsha-seat-more-advisor-alpha"] button') as HTMLButtonElement
    await act(async () => { moreAlpha.click(); await Promise.resolve() })
    const cloneBtn = [...cardAlpha.querySelectorAll('[role="menuitem"]')].find(b => b.textContent?.includes('克隆')) as HTMLButtonElement
    await act(async () => { cloneBtn.click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent).toContain('战略幕僚')
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent).toContain('克隆继承项')
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent).toContain('强制剥离项')

    // Switch to Seat Personas (SOUL.md) tab: stale notice cleared, ONLY SOUL.md files listed, zero conflicts UI
    const brainTab = m.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement
    await act(async () => { brainTab.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    const fileSel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
    expect([...fileSel.options].map(o => o.value)).toEqual(['advisors/advisor-alpha/SOUL.md', 'advisors/advisor-beta/SOUL.md'])
    expect(m.el.querySelector('[data-testid="dsha-mem-line-count"]')).toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-conflict-cfl-1"]')).toBeNull()

    // Switch to Audit tab: includes table headers and tone pills for asked (warn), allowed-once (ok), denied (err)
    const auditTab = m.el.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement
    await act(async () => { auditTab.click(); await Promise.resolve() })
    expect(m.el.querySelector('thead')?.textContent).toContain('详情')
    expect(m.el.textContent).toContain('sealed tier blocks external network')
    expect(m.el.textContent).toContain('读取网页')
    const tags = [...m.el.querySelectorAll(`span.${sharedStyles.cabTag}`)]
    expect(tags.find(el => el.textContent?.includes('待问询'))?.className).toContain(sharedStyles.warn)
    expect(tags.find(el => el.textContent?.includes('单次允许'))?.className).toContain(sharedStyles.ok)
    expect(tags.find(el => el.textContent?.includes('拒绝'))?.className).toContain(sharedStyles.err)

    // Native browse-capability failure gives friendly Chinese warn notice instead of silent failure
    await act(async () => { (m.el.querySelector('[data-testid="dsha-cab-tab-seats"]') as HTMLButtonElement).click(); await Promise.resolve() })
    pickDirMock.mockRejectedValueOnce(new Error('picker unavailable'))
    ;(ctx.uiWorkspace!.listDirectory as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('directoryPicker.list needs the browse capability'))
    await act(async () => { (m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.getAttribute('data-dsha-tone')).toBe('warn')
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('不支持网页目录浏览')

    // Pending pickDirectory disables button with busy copy and re-enables on settle
    let resolvePendingPick!: (val: string | null) => void
    pickDirMock.mockImplementationOnce(() => new Promise<string | null>((r) => { resolvePendingPick = r }))
    await act(async () => { (m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const busyPickBtn = m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement
    expect(busyPickBtn.disabled).toBe(true)
    expect(busyPickBtn.textContent).toBe('选择中…')
    await act(async () => { resolvePendingPick('/tmp/picked-desk'); await Promise.resolve(); await Promise.resolve() })
    expect((m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement).disabled).toBe(false)
    expect((m.el.querySelector('[data-testid="dsha-desk-pick"]') as HTMLButtonElement).textContent).toBe('选择目录')

    // Slice 2 orthogonal cleanup: duplicate Deliverables tab removed from CabinetPanel;
    // P1-2 two-step open moves cleanly via right-sidebar guide
    expect(m.el.querySelector('[data-testid="dsha-cab-tab-deliverables"]')).toBeNull()
    m.unmount()

    const Guide = registered.get(`sidebar.right.tab.guide:${CABINET_GUIDE_ID}`)! as (p: { sessionId?: string }) => React.ReactElement
    expect(Guide).toBeDefined()
    const mGuide = mount(React.createElement(Guide, { sessionId: 'sess-beta' }))
    await act(async () => { await Promise.resolve() })
    expect(mGuide.el.querySelector('[data-testid="dsha-guide-deliv-deliverables/q3-review"]')?.textContent).toContain('已系统复算')
    expect(mGuide.el.querySelector('[data-testid="dsha-guide-deliv-deliverables/q3-review"]')?.textContent).toContain('个文件')
    const inspectBtn = mGuide.el.querySelector('[data-testid="dsha-guide-deliv-deliverables/q3-review"] button') as HTMLButtonElement
    await act(async () => {
      inspectBtn.click()
    })
    await vi.waitFor(() => { expect(openedRightTabs).toHaveLength(1) }, { timeout: 2_000 })
    expect(mountedSession).toBe('sess-beta')
    expect(openedRightTabs).toHaveLength(1)
    expect(openedRightTabs[0]?.kind).toBe(CABINET_READER_KIND)
    expect((openedRightTabs[0]?.params as { dir: string; authorLabel?: string }).dir).toBe('deliverables/q3-review')
    expect((openedRightTabs[0]?.params as { authorLabel?: string }).authorLabel).toBe('数据幕僚')
    mGuide.unmount()

    // Test right-sidebar ReaderTab body directly with narrow dual-tab switch
    const ReaderTab = registered.get(`sidebar.right.pane.tab:${CABINET_READER_ID}`)! as (p: {
      sessionId: string
      useTabInfo: () => {
        sidebar: { expanded: boolean; fullscreen: boolean }
        panel: { id: string }
        tab: {
          id: string
          kind: string
          contentId: string
          visible: boolean
          navigation: { revision: number; params: unknown }
          actions: { close: () => void; openTab: (kind: string) => void }
        }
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
          actions: { close: () => {}, openTab: () => {} },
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

    // V3 Day-0: auto-focuses the declarative primary seat directly (instead of opening the Cabinet admin panel!)
    const openedDay0: string[] = []
    const selectedPanels: Array<string | null> = []
    maybeFocusPrimaryOnDay0({
      root: {},
      effect: install => install(),
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id) => { selectedPanels.push(id) },
      },
      uiWorkspace: { openSession: (sid) => { openedDay0.push(sid) } },
    }, store)
    expect(openedDay0).toEqual(['sess-alpha'])
    expect(selectedPanels).toEqual([])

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
    expect(mWide.el.querySelector('[data-testid="dsha-source-linked-reader"]')?.className).toContain(readerStyles.readerWide)
    expect(mWide.el.querySelectorAll('[data-dsha-reader-col]')).toHaveLength(2)
    expect([...mWide.el.querySelectorAll('button')].some(b => b.textContent === '关闭' || b.textContent === 'Close')).toBe(false)
    expect(mWide.el.querySelector('[data-testid="dsha-reader-tab-summary"]')).toBeNull()
    expect(mWide.el.querySelector('[data-testid="dsha-reader-fact-f0"]')).not.toBeNull()
    expect(mWide.el.querySelector('[data-testid="dsha-reader-src-code"]')).not.toBeNull()
    mWide.unmount()

    // Direct helper check
    expect(typeof openDeliverableInReader).toBe('function')
  })

  it('retains 6-step relocate feedback & busy state across remount/refresh and re-selects cabinet panel if host clears selection (BUG-079)', async () => {
    let resolveDesk!: (res: Response) => void
    let deskDir = '/tmp/cabinet/desk'
    let revision = 7
    const fetchFn: FetchLike = async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string; deskDir?: string } : undefined
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cabinet',
          deskDir,
          manifest: {
            schemaVersion: 1,
            revision,
            deskDir,
            seats: [{
              id: 'advisor-alpha',
              displayName: '战略幕僚',
              roleSummary: '统筹',
              preset: 'cabinet-general',
              clearance: 'confidential',
              canDispatch: true,
              canConsult: [],
              authorizedDirs: [],
              skills: [],
              badge: '策',
              color: '#0f766e',
              currentSessionId: 'sess-alpha',
            }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          seatBlankById: { 'advisor-alpha': false },
        })
      }
      if (input.startsWith('api/cabinet.desk') && body?.action === 'relocate') {
        return new Promise<Response>((resolve) => { resolveDesk = resolve })
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()

    let activePanelId: string | null = CABINET_PANEL_ID
    const panelListeners = new Set<() => void>()
    const setActivePanel = (id: string | null) => {
      activePanelId = id
      for (const fn of [...panelListeners]) fn()
    }
    const registered = new Map<string, SlotComponent>()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(slotKey(decl), comp); return () => {} },
      },
      layout: {
        panelInfo: {
          getSnapshot: () => ({ activePanelId }),
          subscribe: (fn) => { panelListeners.add(fn); return () => { panelListeners.delete(fn) } },
        },
        selectPanel: (id) => { setActivePanel(id) },
      },
    }

    registerCabinetPanel(ctx, store)
    const Panel = registered.get(`main:${CABINET_PANEL_ID}`)! as React.ComponentType
    const m1 = mount(React.createElement(Panel))
    await act(async () => { await Promise.resolve() })

    // Enter new desk path and trigger relocate
    const input = m1.el.querySelector('[data-testid="dsha-desk-input"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '/tmp/cabinet/desk-new')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })

    const relocateBtn = m1.el.querySelector('[data-testid="dsha-desk-relocate"]') as HTMLButtonElement
    await act(async () => { relocateBtn.click(); await Promise.resolve() })
    expect(m1.el.querySelector('[data-testid="dsha-desk-relocate-confirm"]')).not.toBeNull()
    await act(async () => { (m1.el.querySelector('[data-testid="dsha-desk-relocate-confirm"]') as HTMLButtonElement).click(); await Promise.resolve() })

    // In-flight busy state: button disabled, aria-busy, busy tag + warn banner visible
    expect(relocateBtn.disabled).toBe(true)
    expect(relocateBtn.getAttribute('aria-busy')).toBe('true')
    expect(relocateBtn.textContent).toContain('搬家中')
    expect(m1.el.querySelector('[data-testid="dsha-relocate-busy"]')).not.toBeNull()
    expect(m1.el.querySelector('[data-testid="dsha-cab-notice"]')?.getAttribute('data-dsha-tone')).toBe('warn')

    // Simulate ui-workspace.clearArchivedCurrent() kicking activePanelId to null while relocating
    setActivePanel(null)
    expect(activePanelId).toBe(CABINET_PANEL_ID)

    // Complete backend relocate response
    deskDir = '/tmp/cabinet/desk-new'
    revision = 8
    await act(async () => {
      resolveDesk(Response.json({ ok: true, deskDir, warnings: [] }))
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })

    // Simulate full host panel unmount + remount (which triggers mount useEffect -> store.refresh()!)
    m1.unmount()
    const m2 = mount(React.createElement(Panel))
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })

    // Both 6-step pills AND green success notice MUST survive remount + store.refresh()!
    const stepsEl = m2.el.querySelector('[data-testid="dsha-relocate-steps"]')
    expect(stepsEl).not.toBeNull()
    expect(stepsEl?.querySelectorAll(`.${sharedStyles.cabTag}.${sharedStyles.ok}`)).toHaveLength(6)
    const noticeEl = m2.el.querySelector('[data-testid="dsha-cab-notice"]')
    expect(noticeEl?.className).toContain(sharedStyles.ok)
    expect(noticeEl?.textContent).toContain('6 步无损搬家')

    // Clicking close button clears both notice and 6-step pills
    const closeBtn = m2.el.querySelector('[data-testid="dsha-cab-notice-close"]') as HTMLButtonElement
    await act(async () => { closeBtn.click(); await Promise.resolve() })
    expect(m2.el.querySelector('[data-testid="dsha-relocate-steps"]')).toBeNull()
    expect(m2.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    m2.unmount()
  })

  it('post-success relocate guard survives the 600ms window and re-selects the cabinet panel (BUG-1109)', async () => {
    let deskDir = '/tmp/cabinet/desk'
    const fetchFn: FetchLike = async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string; deskDir?: string } : undefined
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir,
          manifest: {
            schemaVersion: 1, revision: 7, deskDir,
            seats: [{
              id: 'advisor-alpha', displayName: '战略幕僚', roleSummary: '统筹', preset: 'cabinet-general',
              clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [],
              badge: '策', color: '#0f766e', currentSessionId: 'sess-alpha',
            }],
          },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
        })
      }
      if (input.startsWith('api/cabinet.desk') && body?.action === 'relocate') {
        deskDir = '/tmp/cabinet/desk-new'
        return Response.json({ ok: true, deskDir, warnings: [] })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    let activePanelId: string | null = CABINET_PANEL_ID
    const panelListeners = new Set<() => void>()
    const setActivePanel = (id: string | null): void => {
      activePanelId = id
      for (const fn of [...panelListeners]) fn()
    }
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: { inject: (_name, contribute) => contribute(), register: () => () => {} },
      layout: {
        panelInfo: {
          getSnapshot: () => ({ activePanelId }),
          subscribe: (fn) => { panelListeners.add(fn); return () => { panelListeners.delete(fn) } },
        },
        selectPanel: (id) => { setActivePanel(id) },
      },
    }
    const Panel = createCabinetPanel(ctx, store)
    const m = mount(React.createElement(Panel))
    await act(async () => { await Promise.resolve() })
    const input = m.el.querySelector('[data-testid="dsha-desk-input"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '/tmp/cabinet/desk-new')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-desk-relocate"]') as HTMLButtonElement).click(); await Promise.resolve() })
    vi.useFakeTimers()
    try {
      await act(async () => {
        (m.el.querySelector('[data-testid="dsha-desk-relocate-confirm"]') as HTMLButtonElement).click()
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(m.el.querySelector('[data-testid="dsha-relocate-steps"]')).not.toBeNull()
      expect(panelListeners.size).toBe(1)

      setActivePanel(null)
      expect(activePanelId).toBe(CABINET_PANEL_ID)
      await act(async () => { await vi.advanceTimersByTimeAsync(599) })
      expect(panelListeners.size).toBe(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(panelListeners.size).toBe(0)
      setActivePanel(null)
      expect(activePanelId).toBeNull()
    } finally {
      vi.useRealTimers()
    }
    m.unmount()
  })

  it('equivalent desk path noop shows an already-there notice instead of six-step success (BUG-1120)', async () => {
    const fetchFn: FetchLike = async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string } : undefined
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
          manifest: {
            schemaVersion: 1, revision: 7, deskDir: '/tmp/cabinet/desk',
            seats: [{
              id: 'advisor-alpha', displayName: '战略幕僚', roleSummary: '统筹', preset: 'cabinet-general',
              clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [],
              badge: '策', color: '#0f766e', currentSessionId: 'sess-alpha',
            }],
          },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
        })
      }
      if (input.startsWith('api/cabinet.desk') && body?.action === 'relocate') {
        return Response.json({
          ok: true, noop: true, deskDir: '/tmp/cabinet/desk',
          message: '工作台已经是该目录，未做任何搬移。', outcomes: [],
        })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const panelListeners = new Set<() => void>()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: { inject: (_name, contribute) => contribute(), register: () => () => {} },
      layout: {
        panelInfo: {
          getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }),
          subscribe: (fn) => { panelListeners.add(fn); return () => { panelListeners.delete(fn) } },
        },
        selectPanel: () => {},
      },
    }
    const Panel = createCabinetPanel(ctx, store)
    const m = mount(React.createElement(Panel))
    await act(async () => { await Promise.resolve() })
    const input = m.el.querySelector('[data-testid="dsha-desk-input"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '/tmp/cabinet/desk/./')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-desk-relocate"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => {
      (m.el.querySelector('[data-testid="dsha-desk-relocate-confirm"]') as HTMLButtonElement).click()
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(m.el.querySelector('[data-testid="dsha-relocate-steps"]')).toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('已经是该目录')
    expect(store.getSnapshot().relocatedAt).toBeUndefined()
    expect(store.getSnapshot().relocate).toBeUndefined()
    expect(panelListeners.size).toBe(0)
    m.unmount()
  })

  it('immediately syncs memory editor content & line count when accepting a proposed conflict (BUG-080)', async () => {
    const files: Record<string, string> = {
      'USER.md': '# Principal\n',
      'shared/MEMORY.md': '# Shared Memory\n- 毛利率目标 35%\n',
    }
    let conflicts = [{
      id: 'cfl-sync-1',
      targetFile: 'shared/MEMORY.md',
      existingClaim: '毛利率目标 35%',
      proposedClaim: '毛利率目标上调至 38%',
      sourceSessionId: 'sess-alpha',
      untrusted: false,
      detectedAt: '2026-11-28T09:00:00.000Z',
      status: 'pending' as const,
    }]
    const savedPayloads: Array<{ key: string; content: string }> = []

    const fetchFn: FetchLike = async (input, init) => {
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, string> : undefined
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cabinet',
          deskDir: '/tmp/cabinet/desk',
          manifest: {
            schemaVersion: 1,
            revision: 2,
            deskDir: '/tmp/cabinet/desk',
            seats: [{
              id: 'advisor-alpha',
              displayName: '战略幕僚',
              roleSummary: '统筹',
              preset: 'cabinet-general',
              clearance: 'confidential',
              canDispatch: true,
              canConsult: [],
              authorizedDirs: [],
              skills: [],
              badge: '策',
              color: '#0f766e',
              currentSessionId: 'sess-alpha',
            }],
          },
          conflicts,
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          seatBlankById: { 'advisor-alpha': false },
        })
      }
      if (input.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: files[key] ?? '' })
      }
      if (input.startsWith('api/cabinet.file') && method === 'POST') {
        const key = body?.key ?? ''
        const content = body?.content ?? ''
        files[key] = content
        savedPayloads.push({ key, content })
        return Response.json({ ok: true, key, sha256: 'sha-saved' })
      }
      if (input.startsWith('api/cabinet.conflict') && method === 'POST') {
        files['shared/MEMORY.md'] = `${files['shared/MEMORY.md']!.trimEnd()}\n- 毛利率目标上调至 38%\n`
        conflicts = []
        return Response.json({ ok: true, conflicts, writtenFileKey: 'shared/MEMORY.md' })
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const registered = new Map<string, SlotComponent>()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(slotKey(decl), comp); return () => {} },
      },
    }
    registerMemoryHubPanel(ctx, store)
    const Panel = registered.get(`main:${CABINET_MEMORY_PANEL_ID}`)! as React.ComponentType
    const m = mount(React.createElement(Panel))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    // Open source editor on shared/MEMORY.md
    await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-shared-edit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const editor = m.el.querySelector('[data-testid="dsha-memhub-shared-ta"]') as HTMLTextAreaElement
    expect(editor.value).not.toContain('毛利率目标上调至 38%')

    // Two-step click "采纳新观察" in Memory Hub — state refreshes immediately and saving persists new content!
    const acceptBtn = m.el.querySelector('[data-testid="dsha-memhub-conflict-accept-cfl-sync-1"]') as HTMLButtonElement
    await act(async () => { acceptBtn.click(); await Promise.resolve() })
    await act(async () => {
      acceptBtn.click()
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(files['shared/MEMORY.md']).toContain('毛利率目标上调至 38%')

    // Closing & re-opening source editor or saving sees latest synced text
    const taSave = m.el.querySelector('[data-testid="dsha-memhub-shared-save"]') as HTMLButtonElement
    await act(async () => { taSave.click(); await Promise.resolve(); await Promise.resolve() })
    expect(savedPayloads.at(-1)?.content).toContain('毛利率目标')
    m.unmount()
  })

  it('scopes audit table wrapping, hero chip elastic shrinking, and catches sidebar rotate errors with progress indicator (BUG-082, BUG-084, BUG-085)', async () => {
    // 1. Verify compiled client stylesheets & theme surface rules for BUG-082 & BUG-085
    let disposeTheme: (() => void) | undefined
    installThemeVars({ effect: (run) => { disposeTheme = run() } })
    const styleText = compileClientModuleCss('contract/theme-surface.css').css
    const readerMod = compileClientModuleCss('reader/reader.module.css')
    const panelsMod = compileClientModuleCss('panels/panels.module.css')
    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    try {
      expect(readerMod.css).toContain(`.${readerMod.exports.reader} .${readerMod.exports.readerTable} th:last-child,.${readerMod.exports.reader} .${readerMod.exports.readerTable} td:last-child`)
      expect(readerMod.css).toContain('text-align:right')
      expect(readerMod.css).toContain('font-variant-numeric:tabular-nums')
      expect(panelsMod.css).toMatch(new RegExp(`\\.${panelsMod.exports.auditTbl} td:last-child\\{white-space:normal;overflow-wrap:anywhere;word-break:break-word;`))
      // Audit table adapts to container width without forced 1000px horizontal scroll; reader tabs scroll.
      expect(panelsMod.css).toMatch(new RegExp(`\\.${panelsMod.exports.auditTbl}\\{table-layout:auto;width:100%\\}`))
      expect(panelsMod.css).not.toContain('min-width:1000px')
      expect(readerMod.css).toMatch(new RegExp(`\\.${readerMod.exports.readerTabs}\\{[^}]*flex-wrap:nowrap`))
      expect(readerMod.css).toMatch(new RegExp(`\\.${readerMod.exports.readerTabs}\\{[^}]*overflow:auto hidden`))
      expect(styleText).toContain('[data-conversation-content] div:has(>[data-slot="conversation.hero.options"] [data-dsha-hero-wrap]),[data-conversation-content] div:has(>[data-dsha-hero-wrap]){flex:1 0 100%;min-width:0;max-width:100%;margin-left:0;overflow:visible}')
      expect(styleText).toContain('[data-conversation-content] div:has(>button):has([data-dsha-hero-wrap]){flex-wrap:wrap;row-gap:6px}')
      expect(convMod.css).toMatch(new RegExp(`\\.${convMod.exports.heroRole}\\{[^}]*text-overflow:ellipsis;white-space:nowrap`))
      expect(convMod.css).toMatch(new RegExp(`\\.${convMod.exports.heroStarter}\\{[^}]*white-space:nowrap;text-overflow:ellipsis;[^}]*max-width:240px`))
    } finally {
      disposeTheme?.()
    }

    // 2. Verify RotateSeatMenuItem catches errors cleanly (no unhandled rejection) and shows leading progress indicator (BUG-084)
    let rejectRotate!: (err: Error) => void
    const fetchFn: FetchLike = async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string } : undefined
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cabinet',
          deskDir: '/tmp/cabinet/desk',
          manifest: {
            schemaVersion: 1,
            revision: 2,
            deskDir: '/tmp/cabinet/desk',
            seats: [{
              id: 'advisor-alpha',
              displayName: '战略幕僚',
              roleSummary: '统筹经营决策与跨席复核的长职责简介',
              preset: 'cabinet-general',
              clearance: 'confidential',
              canDispatch: true,
              canConsult: [],
              authorizedDirs: [],
              skills: [],
              badge: '策',
              color: '#0f766e',
              currentSessionId: 'sess-alpha',
            }],
          },
          conflicts: [],
          auditTail: [{
            timestamp: '2026-11-28T09:16:00.000Z',
            kind: 'ifc-transfer',
            seatId: 'advisor-alpha',
            sessionId: 'sess-alpha',
            toolName: 'cabinet_ask',
            outcome: 'denied',
            detail: '这是一段非常长的审计详情文本用于验证自动折行不溢出卡片右边界'.repeat(4),
          }],
          deliverables: [],
          schedulesBySeat: {},
          seatBlankById: { 'advisor-alpha': false },
        })
      }
      if (input.startsWith('api/cabinet.seat') && body?.action === 'rotate') {
        return new Promise<Response>((_resolve, reject) => { rejectRotate = reject })
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const registered = new Map<string, SlotComponent>()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(slotKey(decl), comp); return () => {} },
      },
      uiWorkspace: { openSession: () => {} },
    }
    registerSidebarSlots(ctx, store)
    registerCabinetPanel(ctx, store)

    // Audit tab uses .dsha-audit-wrap + .dsha-audit-tbl (not .dsha-reader-table)
    const Panel = registered.get(`main:${CABINET_PANEL_ID}`)!
    const mPanel = mount(React.createElement(Panel as () => React.ReactElement))
    await act(async () => { (mPanel.el.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(mPanel.el.querySelector('[data-testid="dsha-audit-wrap"] table[data-dsha-audit-tbl]')).not.toBeNull()
    expect(mPanel.el.querySelector(`[data-testid="dsha-audit-wrap"] table.${readerStyles.readerTable}`)).toBeNull()
    mPanel.unmount()

    // Sidebar rotate shows rotating indicator on leading dot & catches rejection into store.error
    const Leading = registered.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading')! as (p: { sessionId: string }) => React.ReactElement
    const Menu = registered.get('sidebar.workspaces.session.menu.item:dsh-smart-assistant.rotate-seat')! as (p: { sessionId: string; useMenuOpenState: () => readonly [boolean, (open: boolean) => void] }) => React.ReactElement
    const mLead = mount(React.createElement(Leading, { sessionId: 'sess-alpha' }))
    const mMenu = mount(React.createElement(Menu, { sessionId: 'sess-alpha', useMenuOpenState: () => [true, () => {}] as const }))

    await act(async () => { (mMenu.el.querySelector('[data-testid="dsha-menu-rotate-advisor-alpha"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(mLead.el.querySelector('[data-testid="dsha-seat-leading-advisor-alpha"]')?.getAttribute('data-rotating')).toBe('true')
    expect(mLead.el.querySelector('[data-testid="dsha-seat-leading-advisor-alpha"]')?.textContent).toBe('…')

    await act(async () => { rejectRotate(new Error('simulated rotation failure')); await Promise.resolve(); await Promise.resolve() })
    expect(store.getSnapshot().rotatingSeatId).toBeUndefined()
    expect(store.getSnapshot().error).toContain('simulated rotation failure')
    expect(mLead.el.querySelector('[data-testid="dsha-seat-leading-advisor-alpha"]')?.textContent).toBe('策')
    mLead.unmount()
    mMenu.unmount()
  })

  it('handles disabled seat sidebar slots, form draft reset & zh validation, dirty/notice brain switch, and MarkdownSafe citation + friendly 404', async () => {
    const { fetchFn, calls } = makeMockFetch()
    const disabledStateFetch: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.state')) {
        const res = await fetchFn(input, init)
        const json = await res.json() as { manifest: { seats: Array<Record<string, unknown>> } }
        json.manifest.seats[0]!.disabled = true
        return Response.json(json)
      }
      if (input.startsWith('api/cabinet.file') && init?.method === 'POST') {
        const body = parseBodyJson(init) as { key: string; content: string }
        if (body.key === 'advisors/advisor-beta/SOUL.md' && body.content.split('\n').length > 200) {
          return Response.json({ ok: false, error: '超过 200 行上限' }, { status: 422 })
        }
      }
      if (input.startsWith('api/cabinet.source') && input.includes('missing.csv')) {
        return Response.json({ ok: false, error: 'HTTP 404' }, { status: 404 })
      }
      return fetchFn(input, init)
    }
    const store = new CabinetClientStore(disabledStateFetch)
    await store.refresh()

    const registered = new Map<string, SlotComponent>()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => { registered.set(slotKey(decl), comp); return () => {} },
      },
    }
    registerSidebarSlots(ctx, store)
    registerCabinetPanel(ctx, store)
    registerRightSidebarReader(ctx, store)

    const leading = registered.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading')!
    const mLead = mount(React.createElement(leading as (p: { sessionId: string }) => React.ReactElement | null, { sessionId: 'sess-alpha' }))
    const dot = mLead.el.querySelector('[data-testid="dsha-seat-leading-advisor-alpha"]') as HTMLElement
    expect(dot).not.toBeNull()
    expect(dot.style.opacity).toBe('0.4')
    expect(dot.title).toContain('已停用')
    mLead.unmount()

    const hover = registered.get('sidebar.session.row.hover:dsh-smart-assistant.seat-hover')!
    const mHov = mount(React.createElement(hover as (p: { sessionId: string }) => React.ReactElement | null, { sessionId: 'sess-alpha' }))
    expect(mHov.el.textContent).toContain('已停用')
    mHov.unmount()

    const Panel = registered.get(`main:${CABINET_PANEL_ID}`)!
    const m = mount(React.createElement(Panel as () => React.ReactElement))
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    // BUG-469: empty submit validates the visible Display name field first instead of the hidden Seat ID
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('请填写席位显示名称')
    expect(calls.some(c => c.url === 'api/cabinet.seat')).toBe(false)

    // BUG-468: switching preset to cabinet-external downgrades dir classification from confidential to internal in both state & DOM
    const presetSel = m.el.querySelector('[data-testid="dsha-seat-preset"]') as HTMLSelectElement
    const dirInNew = m.el.querySelector('[data-testid="dsha-seat-dir-path"]') as HTMLInputElement
    await act(async () => {
      setNativeControlValue(dirInNew, '/tmp/ext-research')
      dirInNew.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      setNativeControlValue(presetSel, 'cabinet-external')
      presetSel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const addDirBtn = [...m.el.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(b => b.textContent === '添加') as HTMLButtonElement
    await act(async () => { addDirBtn.click() })
    // BUG-486: Chinese seat form localizes dir classification and effort options (zero raw English enums)
    const formText = m.el.querySelector('[data-testid="dsha-seat-form"]')?.textContent ?? ''
    expect(formText).toContain('/tmp/ext-research [只读 · 内部]')
    expect(formText).not.toContain('/tmp/ext-research [只读 · confidential]')
    expect(formText).not.toContain('internal')
    expect(formText).toContain('跟随全局')
    expect(formText).not.toContain('inherit')

    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-more-advisor-alpha"] button') as HTMLButtonElement).click(); await Promise.resolve() })
    const editAlpha = [...m.el.querySelectorAll('[data-testid="dsha-seat-card-advisor-alpha"] [role="menuitem"]')].find(b => b.textContent?.includes('编辑')) as HTMLButtonElement
    await act(async () => { editAlpha.click(); await Promise.resolve() })
    const dirIn = ([...m.el.querySelectorAll('[data-testid="dsha-seat-form"] input')] as HTMLInputElement[]).find(i => i.placeholder.includes('输入目录路径'))!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(dirIn, '/tmp/leaked')
      dirIn.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const cancelBtn = [...m.el.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(b => b.textContent === '取消') as HTMLButtonElement
    await act(async () => { cancelBtn.click(); await Promise.resolve() })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-more-advisor-beta"] button') as HTMLButtonElement).click(); await Promise.resolve() })
    const editBeta = [...m.el.querySelectorAll('[data-testid="dsha-seat-card-advisor-beta"] [role="menuitem"]')].find(b => b.textContent?.includes('编辑')) as HTMLButtonElement
    await act(async () => { editBeta.click(); await Promise.resolve() })
    const dirIn2 = ([...m.el.querySelectorAll('[data-testid="dsha-seat-form"] input')] as HTMLInputElement[]).find(i => i.placeholder.includes('输入目录路径'))!
    expect(dirIn2.value).toBe('')

    await act(async () => { (m.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const sel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
    const ta = m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, '# Edited\n')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(m.el.querySelector('[data-testid="dsha-file-dirty"]')?.textContent).toBe('未保存')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'advisors/advisor-beta/SOUL.md')
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const keepEditBtn = [...m.el.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === '继续编辑') as HTMLButtonElement
    expect(keepEditBtn).toBeDefined()
    await act(async () => { keepEditBtn.click(); await Promise.resolve() })
    expect(sel.value).toBe('advisors/advisor-alpha/SOUL.md')

    await act(async () => { (m.el.querySelector('[data-testid="dsha-file-save"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-file-dirty"]')).toBeNull()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'advisors/advisor-beta/SOUL.md')
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve(); await Promise.resolve()
    })
    const lines205 = Array.from({ length: 205 }, (_, i) => `- l${String(i)}`).join('\n')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, lines205)
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-file-save"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.className).toContain('err')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'advisors/advisor-alpha/SOUL.md')
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    const discardBtn = [...m.el.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === '放弃修改') as HTMLButtonElement
    await act(async () => { discardBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    m.unmount()

    const plainFetch: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        return Response.json({
          ok: true,
          bundle: { ok: true, dir: 'deliverables/plain', files: ['brief.md'], primaryFile: 'brief.md', primaryContent: '# Plain\n\nCheck `sources/q3.csv` and `sources/missing.csv`.\n', citations: [] },
        })
      }
      return disabledStateFetch(input, init)
    }
    const plainStore = new CabinetClientStore(plainFetch)
    const reg2 = new Map<string, SlotComponent>()
    registerRightSidebarReader({
      root: {},
      effect: install => install(),
      slots: { inject: (_n, c) => c(), register: (d, c) => { reg2.set(slotKey(d), c); return () => {} } },
    }, plainStore)
    const ReaderTab2 = reg2.get(`sidebar.right.pane.tab:${CABINET_READER_ID}`)!
    const mPlain = mount(React.createElement(ReaderTab2 as (p: Record<string, unknown>) => React.ReactElement, {
      sessionId: 'sess-alpha',
      useTabInfo: () => ({ sidebar: { expanded: true, fullscreen: false }, panel: { id: 'p1' }, tab: { id: 't2', kind: CABINET_READER_KIND, contentId: 'c', visible: true, navigation: { revision: 1, params: { dir: 'deliverables/plain' } }, actions: { close: () => {}, openTab: () => {} } } }),
    }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const citeBtns = [...mPlain.el.querySelectorAll('button[data-dsha-md-cite]')] as HTMLButtonElement[]
    expect(citeBtns).toHaveLength(2)
    await act(async () => { citeBtns[0]!.click(); await Promise.resolve(); await Promise.resolve() })
    expect(mPlain.el.querySelector('[data-testid="dsha-reader-src-code"]')?.textContent).toContain('L2: net,1300')
    await act(async () => { (mPlain.el.querySelector('[data-testid="dsha-reader-tab-summary"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const citeBtns2 = [...mPlain.el.querySelectorAll('button[data-dsha-md-cite]')] as HTMLButtonElement[]
    await act(async () => { citeBtns2[1]!.click(); await Promise.resolve(); await Promise.resolve() })
    expect(mPlain.el.querySelector('[data-testid="dsha-reader-src-code"]')?.textContent).toContain('未找到引用的原文文件：sources/missing.csv')
    mPlain.unmount()
  })

  it('handles Unicode-safe badge truncation, submit/rotate locks, blank reader openCabinet CTA, table scroll wrap, and en clone suffix', async () => {
    expect(seatBadge('A📊', 'X')).toBe('A📊')
    expect(seatBadge(undefined, '📊财')).toBe('📊')

    const mutateResolvers: Array<(r: Response) => void> = []
    let mutateCalls = 0
    const customFetch: FetchLike = async (input) => {
      if (input === 'api/cabinet.seat') {
        mutateCalls += 1
        return new Promise<Response>((res) => { mutateResolvers.push(res) })
      }
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cabinet',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 3,
            seats: [
              { id: 'chief', displayName: '首席幕僚', roleSummary: '战略统筹', preset: 'cabinet-general', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'A📊', color: '#2563eb', currentSessionId: 'sess-chief' },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
        })
      }
      return Response.json({ ok: true, key: 'USER.md', content: '' })
    }
    const store = new CabinetClientStore(customFetch)
    const registered = new Map<string, SlotComponent>()

    const disposers: Array<() => void> = []
    let panelSelected: string | null = null
    const enCtx: ClientContext = {
      root: {},
      locale: { register: () => () => {}, getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {} },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }), subscribe: () => () => {} },
        selectPanel: (id) => { panelSelected = id },
      },
      effect: (install) => { const d = install(); if (typeof d === 'function') disposers.push(d) },
      slots: { inject: (_n, c) => c(), register: (d, c) => { registered.set(slotKey(d), c); return () => {} } },
      sidebarRightTabs: { register: () => () => {} },
    }
    registerSidebarSlots(enCtx, store)
    registerCabinetPanel(enCtx, store)
    registerRightSidebarReader(enCtx, store)
    const unbindEn = bindLocaleSource(enCtx.locale)

    try {
      const Leading = registered.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading')!
      const mLead = mount(React.createElement(Leading as (p: { sessionId: string }) => React.ReactElement, { sessionId: 'sess-chief' }))
      await act(async () => { await store.refresh() })
      expect(mLead.el.textContent).toBe('A📊')
      mLead.unmount()

      const Panel = registered.get(`main:${CABINET_PANEL_ID}`)!
      const mPanel = mount(React.createElement(Panel as () => React.ReactElement))
      await act(async () => { await Promise.resolve() })
      expect(mPanel.el.querySelector(`[data-testid="dsha-seat-card-chief"] .${sharedStyles.seatDot}`)?.textContent).toBe('A📊')

      // English clone suffix `(Copy)` instead of `(副本)` (via native ⋯ Menu)
      await act(async () => { (mPanel.el.querySelector('[data-testid="dsha-seat-more-chief"] button') as HTMLButtonElement).click(); await Promise.resolve() })
      const cloneBtn = [...mPanel.el.querySelectorAll('[data-testid="dsha-seat-card-chief"] [role="menuitem"]')].find(b => b.textContent?.includes('Clone')) as HTMLButtonElement
      await act(async () => { cloneBtn.click(); await Promise.resolve() })
      const cloneName = mPanel.el.querySelector('[data-testid="dsha-seat-display-name"]') as HTMLInputElement | null
      expect(cloneName?.value).toBe('首席幕僚 (Copy)')

      // Submit concurrency lock prevents duplicate request
      const submitBtn = mPanel.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement
      await act(async () => { submitBtn.click(); submitBtn.click(); await Promise.resolve() })
      expect(mutateCalls).toBe(1)
      expect(submitBtn.disabled).toBe(true)
      expect(submitBtn.textContent).toBe('Saving…')

      await act(async () => {
        mutateResolvers[0]!(Response.json({ ok: true }))
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
      })

      // Card Rotate menu item disables while rotatingSeatId matches seat.id
      let rotateDone!: Promise<unknown>
      await act(async () => {
        rotateDone = store.mutateSeat({ action: 'rotate', seatId: 'chief' })
        await Promise.resolve()
      })
      await act(async () => { (mPanel.el.querySelector('[data-testid="dsha-seat-more-chief"] button') as HTMLButtonElement).click(); await Promise.resolve() })
      const rotBtn = [...mPanel.el.querySelectorAll('[data-testid="dsha-seat-card-chief"] [role="menuitem"]')].find(b => /Rotat/.test(b.textContent ?? '')) as HTMLButtonElement
      expect(rotBtn.disabled).toBe(true)
      expect(rotBtn.textContent).toBe('Rotating…')
      await act(async () => {
        mutateResolvers[1]!(Response.json({ ok: true }))
        await rotateDone
      })
      mPanel.unmount()

      // Blank right-sidebar Reader wraps .dsha-reader + renders Open Cabinet button
      const ReaderTab = registered.get(`sidebar.right.pane.tab:${CABINET_READER_ID}`)!
      const mBlank = mount(React.createElement(ReaderTab as (p: Record<string, unknown>) => React.ReactElement, {
        sessionId: 'sess-blank',
        useTabInfo: () => ({ sidebar: { expanded: true, fullscreen: false }, panel: { id: 'p1' }, tab: { id: 't-empty', kind: CABINET_READER_KIND, contentId: 'c', visible: true, navigation: { revision: 1, params: {} }, actions: { close: () => {}, openTab: () => {} } } }),
      }))
      expect(mBlank.el.querySelector('[data-dsha-reader] [data-testid="dsha-reader-empty"]')).not.toBeNull()
      const openCabBtn = mBlank.el.querySelector('[data-testid="dsha-reader-open-cabinet"]') as HTMLButtonElement
      expect(openCabBtn.textContent).toBe('Open My Team')
      await act(async () => { openCabBtn.click(); await Promise.resolve() })
      expect(panelSelected).toBe(CABINET_PANEL_ID)
      mBlank.unmount()

      // SourceLinkedReader verification table is inside an overflowX: auto container (wide=true renders both columns)
      const mReader = mount(React.createElement(SourceLinkedReader, {
        wide: true,
        reader: {
          title: 'Test',
          facts: [],
          assumptions: [],
          recommendations: [],
          verificationRows: [{ label: 'Total Revenue', value: '12,480', ok: true }],
          scriptLines: [],
          sourceLines: [],
          onSelectFact: () => {},
        },
      }))
      const tblWrap = mReader.el.querySelector(`.${readerStyles.readerTable}`)?.parentElement as HTMLElement | null
      expect(tblWrap?.style.overflowX).toBe('auto')
      mReader.unmount()
    } finally {
      unbindEn()
      for (const d of disposers) d()
    }
  })

  it('scopes reader Escape to container, guards dirty brain edits on tab switch & conflict accept, wraps unbroken text, and surfaces dismissible Chinese store errors (BUG-086 to BUG-089)', async () => {
    // 1. BUG-086: Escape dispatched outside reader or on a textarea MUST NOT close reader; Escape inside reader DOES close it
    const onClose = vi.fn()
    const mReader = mount(React.createElement(SourceLinkedReader, {
      wide: false,
      reader: {
        title: 'Esc Test',
        facts: [{ id: 'f1', text: 'LongFactWithNoSpaces', citation: 'sources/very_long_file.csv:L1', active: false }],
        assumptions: [],
        recommendations: [],
        verificationRows: [],
        scriptLines: [],
        sourceLines: [],
        onSelectFact: () => {},
        onClose,
      },
    }))
    const outsideTextarea = document.createElement('textarea')
    document.body.appendChild(outsideTextarea)
    try {
      await act(async () => {
        outsideTextarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(onClose).not.toHaveBeenCalled()

      const factBtn = mReader.el.querySelector('[data-testid="dsha-reader-fact-f1"]') as HTMLButtonElement
      await act(async () => {
        factBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(onClose).toHaveBeenCalledOnce()
    } finally {
      outsideTextarea.remove()
      mReader.unmount()
    }

    // 2. BUG-088: Theme CSS includes responsive single-column diff fallback + anywhere-wrapping on boxes, reader items, and citations
    const sharedMod = compileClientModuleCss('contract/shared.module.css')
    const readerMod = compileClientModuleCss('reader/reader.module.css')
    expect(sharedMod.css).toMatch(new RegExp(`\\.${sharedMod.exports.cabDiff}\\{[^}]*grid-template-columns:repeat\\(auto-fit,minmax\\(min\\(260px,100%\\),1fr\\)\\);gap:8px`))
    expect(sharedMod.css).toMatch(new RegExp(`\\.${sharedMod.exports.cabBox}\\{[^}]*overflow-wrap:anywhere;word-break:break-word`))
    expect(readerMod.css).toContain(`.${readerMod.exports.readerItem}{`)
    expect(readerMod.css).toContain('overflow-wrap:anywhere;word-break:break-word')
    expect(readerMod.css).toMatch(new RegExp(`\\.${readerMod.exports.readerCite}\\{[^}]*white-space:normal;overflow-wrap:anywhere;word-break:break-word`))

    // 3. BUG-087 & BUG-089: Dirty tab-switch & conflict-accept confirm guards + store.error priority, localization, and dismiss button
    let failState = false
    const files: Record<string, string> = {
      'USER.md': '# User\n',
      'shared/MEMORY.md': '# Mem\n- line 1\n',
    }
    let conflicts = [{
      id: 'cfl-87',
      targetFile: 'shared/MEMORY.md',
      existingClaim: 'old',
      proposedClaim: 'new proposed claim',
      sourceSessionId: 'sess-alpha',
      untrusted: false,
      detectedAt: '2026-11-28T09:00:00.000Z',
      status: 'pending' as const,
    }]
    const fetchFn: FetchLike = async (input, init) => {
      const method = init?.method ?? 'GET'
      if (input.startsWith('api/cabinet.state')) {
        if (failState) throw new TypeError('Failed to fetch')
        return Response.json({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          manifest: {
            schemaVersion: 1,
            revision: 3,
            deskDir: '/tmp/cab/desk',
            seats: [{
              id: 'advisor-alpha',
              displayName: '战略幕僚',
              roleSummary: '统筹',
              preset: 'cabinet-general',
              clearance: 'confidential',
              canDispatch: true,
              canConsult: [],
              authorizedDirs: [],
              skills: [],
              badge: '策',
              color: '#0f766e',
              currentSessionId: 'sess-alpha',
            }],
          },
          conflicts,
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          seatBlankById: { 'advisor-alpha': false },
        })
      }
      if (input.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: files[key] ?? '' })
      }
      if (input.startsWith('api/cabinet.conflict') && method === 'POST') {
        files['shared/MEMORY.md'] = `${files['shared/MEMORY.md']!.trimEnd()}\n- new proposed claim\n`
        conflicts = []
        return Response.json({ ok: true, conflicts, writtenFileKey: 'shared/MEMORY.md' })
      }
      if (input.startsWith('api/cabinet.seat')) return Response.json({ ok: true })
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const reg = new Map<string, SlotComponent>()
    registerCabinetPanel({
      root: {},
      effect: install => install(),
      slots: { inject: (_n, c) => c(), register: (d, c) => { reg.set(slotKey(d), c); return () => {} } },
    }, store)
    const Panel = reg.get(`main:${CABINET_PANEL_ID}`)! as React.ComponentType
    const m = mount(React.createElement(Panel))
    await act(async () => { await Promise.resolve() })

    // BUG-089: Save a seat (produces green ok notice), then go offline and click Refresh ->
    // red localized Chinese error MUST replace green notice and offer dismiss button!
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const seatIdIn = m.el.querySelector('[data-testid="dsha-seat-id"]') as HTMLInputElement
    const seatNameIn = m.el.querySelector('[data-testid="dsha-seat-display-name"]') as HTMLInputElement
    const seatRoleIn = m.el.querySelector('[data-testid="dsha-seat-role-summary"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(seatIdIn, 'legal')
      seatIdIn.dispatchEvent(new Event('input', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(seatNameIn, '法务')
      seatNameIn.dispatchEvent(new Event('input', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(seatRoleIn, '合同与合规把关')
      seatRoleIn.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.className).toContain(sharedStyles.ok)

    failState = true
    const refreshBtn = m.el.querySelector('[data-dsha-page-head] button[aria-label="刷新"]') as HTMLButtonElement
    await act(async () => { refreshBtn.click(); await Promise.resolve(); await Promise.resolve() })
    const errBanner = m.el.querySelector('[data-testid="dsha-cab-notice"]')
    expect(errBanner?.className).toContain(sharedStyles.err)
    expect(errBanner?.textContent).toContain('网络连接失败')
    expect(errBanner?.textContent).not.toContain('Failed to fetch')
    const closeErrBtn = m.el.querySelector('[data-testid="dsha-cab-notice-close"]') as HTMLButtonElement
    expect(closeErrBtn).not.toBeNull()
    await act(async () => { closeErrBtn.click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    expect(store.getSnapshot().error).toBeUndefined()

    // BUG-087: Dirty edits on brain tab MUST prompt native in-page Modal before switching tab or accepting conflict on same file
    failState = false
    await act(async () => { (m.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const ta = m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, '# User\n- unsaved manual line\n')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(m.el.querySelector('[data-testid="dsha-file-dirty"]')).not.toBeNull()

    // Cancel top-level tab switch -> stays on brain tab with unsaved manual line intact!
    await act(async () => { (m.el.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { ([...m.el.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === '继续编辑') as HTMLButtonElement).click(); await Promise.resolve() })
    expect((m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement).value).toContain('unsaved manual line')

    // Conflicts removed from CabinetPanel; switch to advisors/advisor-beta/SOUL.md guards dirty draft cleanly
    expect(m.el.querySelector('[data-testid="dsha-conflict-cfl-87"]')).toBeNull()
    const sel = m.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'advisors/advisor-beta/SOUL.md')
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
    })
    await act(async () => { ([...m.el.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === '放弃修改') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const ta2 = m.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta2, '# Beta Soul\n- unsaved persona line\n')
      ta2.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { ([...m.el.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === '继续编辑') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(ta2.value).toContain('unsaved persona line')
    m.unmount()
  })

  it('S4 V3 UI slots: header utility pill & back-to-primary, ambient composer dock (0px idle -> active queue/inbox/memory confirm & revert), and lazy 1v1 direct wake', async () => {
    const calls: Array<{ url: string; body?: unknown }> = []
    let activeDispatches: Array<Record<string, unknown>> = []
    let inboxArrivals: Array<Record<string, unknown>> = []
    let memoryProposals: Array<Record<string, unknown>> = []

    const fetchFn: FetchLike = async (input, init) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
      calls.push({ url: input, body })
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          primarySeatId: 'advisor-alpha',
          manifest: {
            schemaVersion: 1,
            revision: 4,
            deskDir: '/tmp/cab/desk',
            seats: [
              { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '贴身统筹', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '主', color: '#0f766e', currentSessionId: 'sess-alpha' },
              { id: 'advisor-beta', displayName: '财务与数据官', roleSummary: '断网财务核验', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#1d4ed8' },
            ],
          },
          conflicts: [{ id: 'c1', targetFile: 'shared/MEMORY.md', existingClaim: 'a', proposedClaim: 'b', sourceSessionId: 'sess-alpha', untrusted: false, detectedAt: '2026-11-28T09:00:00Z', status: 'pending' }],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          seatBlankById: { 'advisor-alpha': false, 'advisor-beta': true },
          activeDispatches,
          inboxArrivals,
          memoryProposals,
        })
      }
      if (input.startsWith('api/cabinet.seat-direct')) {
        return Response.json({ ok: true, seatId: body?.seatId, sessionId: 'sess-beta-lazy' })
      }
      if (input.startsWith('api/cabinet.inbox')) {
        inboxArrivals = []
        return Response.json({ ok: true, sessionId: 'sess-alpha', inboxArrivals })
      }
      if (input.startsWith('api/cabinet.memory-proposal')) {
        if (body?.action === 'confirm') {
          memoryProposals = memoryProposals.map(p => (p.id === body.id ? { ...p, status: 'applied' } : p))
        } else {
          memoryProposals = []
        }
        return Response.json({ ok: true, memoryProposals })
      }
      if (input.startsWith('api/cabinet.dispatch')) {
        activeDispatches = []
        return Response.json({ ok: true, activeDispatches })
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const reg = new Map<string, SlotComponent>()
    const openedSessions: string[] = []
    const selectedPanels: Array<string | null> = []
    let mountedSid: string | undefined = 'sess-alpha'

    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: { inject: (_n, c) => c(), register: (d, c) => { reg.set(slotKey(d), c); return () => {} } },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id) => { selectedPanels.push(id) },
      },
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
      sidebarRight: { mounted: { getSnapshot: () => mountedSid }, openTab: () => {} },
    }
    registerSidebarSlots(ctx, store)
    registerAmbientDock(ctx, store)
    registerCabinetPanel(ctx, store)

    // 1. Primary hero chip uses two-row layout + Cabinet shortcut + 3 starter pills
    // (0 auto-submits, 1/2 prefill+focus, custom draft protected)
    const Hero = reg.get('conversation.hero.options:dsh-smart-assistant.hero-seat')! as (p: {
      sessionId?: string
      useInput?: <T>(sel: (s: { readonly draft: string }) => T) => T
      inputActions?: { setDraft?: (text: string) => void; submit?: () => void }
    }) => React.ReactElement
    const drafted: string[] = []
    let submittedCount = 0
    let currentDraft = ''
    const mHero = mount(React.createElement(Hero, {
      sessionId: 'sess-alpha',
      useInput: sel => sel({ draft: currentDraft }),
      inputActions: { setDraft: (t) => { currentDraft = t; drafted.push(t) }, submit: () => { submittedCount += 1 } },
    }))
    expect(mHero.el.textContent).toContain('私人主理人')
    expect(mHero.el.textContent).not.toContain('机密级')
    expect(mHero.el.querySelector('[data-testid="dsha-hero-cabinet-btn"]')?.textContent).toContain('我的幕僚 · 1 专席')
    expect(mHero.el.querySelectorAll('[data-dsha-hero-starter]')).toHaveLength(3)
    // V5 AC-09 Day-0 starters: 0=MODE·DEEP (prefill + deep), 1=MATTER·MULTI (prefill), 2=ROUTINE·RUN (auto-send /routine)
    const starter0 = mHero.el.querySelector('[data-testid="dsha-hero-starter-0"]') as HTMLButtonElement
    await act(async () => { starter0.click(); await Promise.resolve() })
    expect(drafted).toHaveLength(1)
    expect(drafted[0]).toContain('深度拆解')
    expect(submittedCount).toBe(0)

    const starter1 = mHero.el.querySelector('[data-testid="dsha-hero-starter-1"]') as HTMLButtonElement
    await act(async () => { starter1.click(); await Promise.resolve() })
    expect(drafted.at(-1)).toContain('独立事项')
    expect(submittedCount).toBe(0)

    const starter2 = mHero.el.querySelector('[data-testid="dsha-hero-starter-2"]') as HTMLButtonElement
    await act(async () => { starter2.click(); await Promise.resolve() })
    expect(drafted.at(-1)).toBe('/routine')
    expect(submittedCount).toBe(1)

    // Custom user draft is NEVER clobbered silently by clicking a starter pill
    currentDraft = '我自己正在手写的一段重要备忘'
    const mHeroProtected = mount(React.createElement(Hero, {
      sessionId: 'sess-alpha',
      useInput: sel => sel({ draft: currentDraft }),
      inputActions: { setDraft: (t) => { currentDraft = t; drafted.push(t) }, submit: () => { submittedCount += 1 } },
    }))
    const pStarter0 = mHeroProtected.el.querySelector('[data-testid="dsha-hero-starter-0"]') as HTMLButtonElement
    await act(async () => { pStarter0.click(); await Promise.resolve() })
    expect(currentDraft).toBe('我自己正在手写的一段重要备忘')
    expect(submittedCount).toBe(1)
    mHeroProtected.unmount()
    currentDraft = ''
    mHero.unmount()

    // 1b. Ad-hoc unbound session shows gentle guidance + 1-click return to primary + Cabinet shortcut
    const mAdhocHero = mount(React.createElement(Hero, { sessionId: 'sess-adhoc-unbound' }))
    expect(mAdhocHero.el.querySelector('[data-testid="dsha-hero-unbound"]')?.textContent).toContain('临时对话')
    const adhocBack = mAdhocHero.el.querySelector('[data-testid="dsha-hero-back-primary"]') as HTMLButtonElement
    expect(adhocBack.textContent).toContain('私人主理人')
    await act(async () => { adhocBack.click() })
    expect(openedSessions.at(-1)).toBe('sess-alpha')
    mAdhocHero.unmount()

    // 2. Header utility pill on primary shows live status (`1 项待确认` when conflict pending) + alert dot and opens Memory panel
    const Util = reg.get('conversation.session.header.utilities:dsh-smart-assistant.header-cabinet')! as (p: { sessionId?: string }) => React.ReactElement
    const BackAction = reg.get('conversation.session.header.actions:dsh-smart-assistant.matter-back')! as (p: { sessionId?: string }) => React.ReactElement | null
    const mUtilPri = mount(React.createElement(Util, { sessionId: 'sess-alpha' }))
    const cabBtn = mUtilPri.el.querySelector('[data-testid="dsha-header-cabinet-btn"]') as HTMLButtonElement
    expect(cabBtn.textContent).toContain('1 项待确认')
    expect(mUtilPri.el.querySelector('[data-testid="dsha-header-alert-dot"]')).not.toBeNull()
    await act(async () => { cabBtn.click() })
    expect(selectedPanels).toEqual([CABINET_MEMORY_PANEL_ID])
    mUtilPri.unmount()

    // 2b. Unbound ephemeral session renders `← 私人主理人` in header.actions + `临时对话` badge in utilities
    const mUtilEphemeral = mount(React.createElement(Util, { sessionId: 'sess-adhoc-unbound' }))
    expect(mUtilEphemeral.el.querySelector('[data-testid="dsha-header-ephemeral-tag"]')?.textContent).toContain('临时对话')
    mUtilEphemeral.unmount()
    const mBackEphemeral = mount(React.createElement(BackAction, { sessionId: 'sess-adhoc-unbound' }))
    const backBtnEphemeral = mBackEphemeral.el.querySelector('[data-testid="dsha-header-back-primary"]') as HTMLButtonElement
    expect(backBtnEphemeral.textContent).toContain('私人主理人')
    await act(async () => { backBtnEphemeral.click() })
    expect(openedSessions.at(-1)).toBe('sess-alpha')
    mBackEphemeral.unmount()

    // 3. Ambient composer dock surfaces pending conflict immediately (V3.5 S2 AC-06), then also dispatches/inbox/proposals!
    const Dock = reg.get('conversation.input.dock:dsh-smart-assistant.ambient-dock')! as (p: { sessionId?: string }) => React.ReactElement | null
    const mDock = mount(React.createElement(Dock, { sessionId: 'sess-alpha' }))
    expect(mDock.el.querySelector('[data-testid="dsha-dock-conflict"]')).not.toBeNull()

    // Activate queue + inbox arrival + pending memory proposal -> all 3 pills appear cleanly!
    activeDispatches = [{ dispatchId: 'dsp-1', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-alpha', toSeatId: 'advisor-beta', toDisplayName: '财务与数据官', title: '核对Q4毛利', status: 'running', queuedAt: '2026-11-28T10:00:00Z' }]
    inboxArrivals = [{ id: 'inb-1', fileName: 'q4.csv', relativePath: 'inbox/q4.csv', sizeBytes: 120, detectedAt: '2026-11-28T10:01:00Z', status: 'new' }]
    memoryProposals = [{ id: 'mp-1', targetFile: 'USER.md', bullet: '结论先行三行内', origin: 'user-explicit', untrustedContext: false, status: 'pending', createdAt: '2026-11-28T10:01:00Z', sessionId: 'sess-alpha' }]
    await act(async () => { await store.refresh(true) })

    expect(mDock.el.querySelector('[data-testid="dsha-dock-dispatches"]')?.textContent).toContain('幕僚办理中（1）')
    expect(mDock.el.querySelector('[data-testid="dsha-dock-inbox"]')?.textContent).toContain('q4.csv')
    expect(mDock.el.querySelector('[data-testid="dsha-dock-memory"]')?.textContent).toContain('结论先行三行内')

    // Click inbox dispatch & memory confirm -> transitions to applied (with 撤回 button) -> click revert!
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-inbox-dispatch"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(calls.some(c => c.url === 'api/cabinet.inbox' && (c.body as { action?: string })?.action === 'dispatch')).toBe(true)

    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-mem-confirm"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(mDock.el.querySelector('[data-testid="dsha-dock-mem-revert"]')?.textContent).toBe('撤回')
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-mem-revert"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-mem-revert"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(calls.some(c => c.url === 'api/cabinet.memory-proposal' && (c.body as { action?: string })?.action === 'revert')).toBe(true)
    mDock.unmount()

    // 4. Cabinet Room lazy specialist card clicks `1v1 直连` -> POST /api/cabinet.seat-direct -> opens session!
    // Primary seat card hides Disable button to avoid disabling the sole front-door seat.
    const Panel = reg.get(`main:${CABINET_PANEL_ID}`)!
    const mPanel = mount(React.createElement(Panel as () => React.ReactElement))
    const priBtns = [...mPanel.el.querySelectorAll('[data-testid="dsha-seat-card-advisor-alpha"] button')].map(b => b.textContent)
    expect(priBtns).not.toContain('停用')
    const directBtn = mPanel.el.querySelector('[data-testid="dsha-seat-open-advisor-beta"]') as HTMLButtonElement
    expect(directBtn.textContent).toBe('直接对话')
    await act(async () => { directBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(openedSessions).toContain('sess-beta-lazy')
    mPanel.unmount()

    // 5. On 1v1 specialist session, header.actions shows `← 私人主理人` + specialist Hero back pill + Day-0 Hero inbox pill!
    ;(store.getSnapshot().manifest.seats[1] as { currentSessionId?: string }).currentSessionId = 'sess-beta-lazy'
    mountedSid = 'sess-beta-lazy'
    const mBackSpec = mount(React.createElement(BackAction, { sessionId: 'sess-beta-lazy' }))
    const backBtn = mBackSpec.el.querySelector('[data-testid="dsha-header-back-primary"]') as HTMLButtonElement
    expect(backBtn.getAttribute('title')).toBe('← 私人主理人')
    expect(backBtn.textContent).toBe('← 私人主理人')
    await act(async () => { backBtn.click() })
    expect(openedSessions.at(-1)).toBe('sess-alpha')
    mBackSpec.unmount()

    const mSpecHero = mount(React.createElement(Hero, { sessionId: 'sess-beta-lazy' }))
    const heroBackBtn = mSpecHero.el.querySelector('[data-testid="dsha-hero-back-primary"]') as HTMLButtonElement
    expect(heroBackBtn.textContent).toBe('← 私人主理人')
    await act(async () => { heroBackBtn.click() })
    expect(openedSessions.at(-1)).toBe('sess-alpha')
    mSpecHero.unmount()

    inboxArrivals = [{ id: 'inb-2', fileName: 'q4.csv', relativePath: 'inbox/q4.csv', sizeBytes: 120, detectedAt: '2026-11-28T10:02:00Z', status: 'new' }]
    await act(async () => { await store.refresh(true) })
    const mHeroInbox = mount(React.createElement(Hero, { sessionId: 'sess-alpha', inputActions: { setDraft: (t) => { drafted.push(t) } } }))
    const heroInbBtn = mHeroInbox.el.querySelector('[data-testid="dsha-hero-inbox"]') as HTMLButtonElement
    expect(heroInbBtn.textContent).toContain('📥 q4.csv')
    await act(async () => { heroInbBtn.click() })
    expect(drafted.at(-1)).toContain('inbox/q4.csv')
    mHeroInbox.unmount()
  })

  it('fixes BUG-090 to BUG-093: Unicode-safe dock clipping, inline dismissible dock errors, lazy 1v1 double-click lock, and dock single-line truncation with queue counts', async () => {
    const hasLoneSurrogate = (s: string): boolean => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(s)

    // 1. BUG-090: clipText slices by Unicode code points, never splits surrogate pairs, and appends `…` only when truncated
    const emojiBoundary = '二〇二六年度第四季度关键指标汇报要求先结论再细节含毛利率同比与📊以及更多补充说明'
    expect(Array.from(emojiBoundary)[31]).toBe('📊')
    const clipped = clipText(emojiBoundary, 32)
    expect(hasLoneSurrogate(clipped)).toBe(false)
    expect(clipped.endsWith('📊…')).toBe(true)
    expect(clipText('短文本无需截断', 32)).toBe('短文本无需截断')

    // 2. V4 input.dock CSS: full-width slim floating bar above composer with single-line text truncation
    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    expect(convMod.css).toMatch(new RegExp(`\\.${convMod.exports.dockBar}\\{[^}]*max-width:780px;font-family:var\\(--dsha-font\\)`))
    expect(convMod.css).toMatch(new RegExp(`\\.${convMod.exports.dockPill}\\{[^}]*font-size:12\\.5px`))
    expect(convMod.css).toMatch(new RegExp(`\\.${convMod.exports.dockTxt}\\{[^}]*text-overflow:ellipsis;white-space:nowrap`))
    expect(convMod.css).toContain(`.${convMod.exports.dockPill}.${convMod.exports.err}{`)

    // 3. BUG-090 + BUG-091 + BUG-092 + BUG-093 interactive flows
    let failDockOps = true
    let directCalls = 0
    const directResolvers: Array<(r: Response) => void> = []
    let activeDispatches: Array<Record<string, unknown>> = [
      { dispatchId: 'dsp-int', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-alpha', toSeatId: 'advisor-beta', toDisplayName: '财务官', title: 'VeryLongUnbrokenDispatchTitle_2026Q4_Consolidated_Audit_Package_Final_v9', status: 'interrupted', queuedAt: '2026-11-29T01:00:00Z' },
      { dispatchId: 'dsp-run', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-alpha', toSeatId: 'advisor-beta', toDisplayName: '财务官', title: '第二项任务', status: 'running', queuedAt: '2026-11-29T01:01:00Z' },
    ]
    let inboxArrivals: Array<Record<string, unknown>> = [
      { id: 'inb-1', fileName: '2026_Q4_extremely_long_unbroken_financial_statement_and_margin_breakdown.csv', relativePath: 'inbox/a.csv', sizeBytes: 120, detectedAt: '2026-11-29T01:01:00Z', status: 'new' },
      { id: 'inb-2', fileName: 'second_file.pdf', relativePath: 'inbox/b.pdf', sizeBytes: 240, detectedAt: '2026-11-29T01:02:00Z', status: 'new' },
    ]
    let memoryProposals: Array<Record<string, unknown>> = [
      { id: 'mp-1', targetFile: 'USER.md', bullet: '历史提案一', origin: 'assistant-inferred', untrustedContext: false, status: 'pending', createdAt: '2026-11-29T01:00:00Z', sessionId: 'sess-alpha' },
      { id: 'mp-2', targetFile: 'USER.md', bullet: '历史提案二', origin: 'assistant-inferred', untrustedContext: false, status: 'pending', createdAt: '2026-11-29T01:01:00Z', sessionId: 'sess-alpha' },
      { id: 'mp-3', targetFile: 'USER.md', bullet: emojiBoundary, origin: 'user-explicit', untrustedContext: false, status: 'pending', createdAt: '2026-11-29T01:02:00Z', sessionId: 'sess-alpha' },
    ]

    const fetchFn: FetchLike = async (input) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          primarySeatId: 'advisor-alpha',
          manifest: {
            schemaVersion: 1,
            revision: 5,
            deskDir: '/tmp/cab/desk',
            seats: [
              { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '贴身统筹', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '主', color: '#0f766e', currentSessionId: 'sess-alpha' },
              { id: 'advisor-beta', displayName: '财务官', roleSummary: '断网财务核验', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#1d4ed8' },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          seatBlankById: { 'advisor-alpha': false, 'advisor-beta': true },
          activeDispatches,
          inboxArrivals,
          memoryProposals,
        })
      }
      if (input.startsWith('api/cabinet.seat-direct')) {
        directCalls += 1
        return new Promise<Response>((resolve) => { directResolvers.push(resolve) })
      }
      if (failDockOps && (input.startsWith('api/cabinet.inbox') || input.startsWith('api/cabinet.memory-proposal') || input.startsWith('api/cabinet.dispatch'))) {
        throw new TypeError('Failed to fetch')
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const reg = new Map<string, SlotComponent>()
    const openedSessions: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: { inject: (_n, c) => c(), register: (d, c) => { reg.set(slotKey(d), c); return () => {} } },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-alpha' }, openTab: () => {} },
    }
    registerAmbientDock(ctx, store)
    registerCabinetPanel(ctx, store)

    const Dock = reg.get('conversation.input.dock:dsh-smart-assistant.ambient-dock')! as (p: { sessionId?: string }) => React.ReactElement | null
    const mDock = mount(React.createElement(Dock, { sessionId: 'sess-alpha' }))

    // BUG-090: memory pill renders clean emoji + `…` without lone surrogate and preserves full bullet in `title`
    const memPill = mDock.el.querySelector('[data-testid="dsha-dock-memory"]')!
    const memTxt = memPill.querySelector(`.${convStyles.dockTxt}`) as HTMLElement
    expect(hasLoneSurrogate(memTxt.textContent ?? '')).toBe(false)
    expect(memTxt.textContent).toContain('📊…')
    expect(memTxt.getAttribute('title')).toBe(emojiBoundary)

    // BUG-093: queue counts (+1 / 1/3 / +1) rendered outside truncated `.dsha-dock-txt`
    expect(mDock.el.querySelector('[data-testid="dsha-dock-dispatches-count"]')?.textContent).toBe('(+1)')
    expect(mDock.el.querySelector('[data-testid="dsha-dock-inbox-count"]')?.textContent).toBe('(+1)')
    expect(mDock.el.querySelector('[data-testid="dsha-dock-memory-count"]')?.textContent).toBe('1/3')

    // BUG-091: offline inbox dismiss, memory confirm, and dispatch dismiss each surface inline localized Chinese error pill +
    // dismiss button
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-inbox-dismiss"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const errPill1 = mDock.el.querySelector('[data-testid="dsha-dock-error"]')
    expect(errPill1?.getAttribute('role')).toBe('alert')
    expect(errPill1?.textContent).toContain('网络连接失败')
    expect(errPill1?.textContent).not.toContain('Failed to fetch')
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-error-close"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(mDock.el.querySelector('[data-testid="dsha-dock-error"]')).toBeNull()
    expect(store.getSnapshot().error).toBeUndefined()

    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-mem-confirm"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(mDock.el.querySelector('[data-testid="dsha-dock-error"]')?.textContent).toContain('网络连接失败')
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-error-close"]') as HTMLButtonElement).click(); await Promise.resolve() })

    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-dismiss-dispatch"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(mDock.el.querySelector('[data-testid="dsha-dock-error"]')?.textContent).toContain('网络连接失败')
    await act(async () => { (mDock.el.querySelector('[data-testid="dsha-dock-error-close"]') as HTMLButtonElement).click(); await Promise.resolve() })

    // Idle 0px invariant preserved when all queues are empty and error is dismissed
    failDockOps = false
    activeDispatches = []; inboxArrivals = []; memoryProposals = []
    await act(async () => { await store.refresh(true) })
    expect(mDock.el.querySelector('[data-testid="dsha-ambient-dock"]')).toBeNull()
    mDock.unmount()

    // BUG-092: fast double-click on lazy specialist `1v1 直连` emits exactly 1 `api/cabinet.seat-direct` and disables button with `打开中…`
    const Panel = reg.get(`main:${CABINET_PANEL_ID}`)!
    const mPanel = mount(React.createElement(Panel as () => React.ReactElement))
    const directBtn = mPanel.el.querySelector('[data-testid="dsha-seat-open-advisor-beta"]') as HTMLButtonElement
    await act(async () => { directBtn.click(); directBtn.click(); await Promise.resolve() })
    expect(directCalls).toBe(1)
    expect(directBtn.disabled).toBe(true)
    expect(directBtn.textContent).toBe('打开中…')
    await act(async () => {
      directResolvers[0]!(Response.json({ ok: true, seatId: 'advisor-beta', sessionId: 'sess-beta-once' }))
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(openedSessions).toEqual(['sess-beta-once'])
    expect(directBtn.disabled).toBe(false)
    mPanel.unmount()
  })

  it('V3.5 S1: registers Chinese brand, resident Home nav redirect, primary-topic badges, and live header states', async () => {
    const payload = {
      ok: true,
      dataDir: '/tmp/cabinet',
      deskDir: '/tmp/desk',
      primarySeatId: 'advisor-alpha',
      manifest: {
        schemaVersion: 1,
        revision: 1,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台主理人', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '首', color: '#2563eb', primary: true, currentSessionId: 'sess-alpha' },
          { id: 'advisor-beta', displayName: '财务与数据官', roleSummary: '断网核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#d97706' },
        ],
      },
      primaryTopicSessionIds: ['sess-topic-1'],
      conflicts: [],
      auditTail: [],
      deliverables: [],
      schedulesBySeat: {},
      activeDispatches: [],
      memoryProposals: [],
      inboxArrivals: [],
    }
    const store = new CabinetClientStore(async () => Response.json(payload))
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const openedSessions: string[] = []
    let activePanelId: string | null = null
    const panelListeners = new Set<() => void>()
    const ctx: ClientContext = {
      root: {},
      effect: (fn: () => () => void) => fn(),
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (decl: { name: string; [key: string]: unknown }, comp: (props: never) => unknown) => {
          const suffix = typeof decl.id === 'string' ? decl.id : (typeof decl.key === 'string' ? decl.key : 'single')
          reg.set(`${decl.name}:${suffix}`, comp)
          return () => {}
        },
      },
      layout: {
        panelInfo: {
          getSnapshot: () => ({ activePanelId }),
          subscribe: (fn: () => void) => { panelListeners.add(fn); return () => { panelListeners.delete(fn) } },
        },
        selectPanel: (id: string | null) => { activePanelId = id; for (const fn of panelListeners) fn() },
      },
      uiWorkspace: { openSession: (sid: string) => { openedSessions.push(sid); activePanelId = null } },
    }
    registerBrandAndHome(ctx, store)
    registerSidebarSlots(ctx, store)

    const BrandName = reg.get('sidebar.brand.name:single')! as () => React.ReactElement
    const mBrand = mount(React.createElement(BrandName))
    expect(mBrand.el.querySelector('[data-testid="dsha-brand-name"]')?.textContent).toBe('私人幕僚台')
    mBrand.unmount()

    ctx.layout!.selectPanel(CABINET_HOME_PANEL_ID)
    expect(openedSessions.at(-1)).toBe('sess-alpha')
    expect(activePanelId).toBeNull()

    const Leading = reg.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading')! as (p: { sessionId: string }) => React.ReactElement | null
    const mTopicLead = mount(React.createElement(Leading, { sessionId: 'sess-topic-1' }))
    expect(mTopicLead.el.querySelector('[data-testid="dsha-topic-leading"]')?.textContent).toBe('话')
    mTopicLead.unmount()

    const Hero = reg.get('conversation.hero.options:dsh-smart-assistant.hero-seat')! as (p: { sessionId?: string }) => React.ReactElement | null
    const mTopicHero = mount(React.createElement(Hero, { sessionId: 'sess-topic-1' }))
    expect(mTopicHero.el.querySelector('[data-testid="dsha-hero-topic"]')?.textContent).toContain('分话题')
    expect(mTopicHero.el.querySelector('[data-testid="dsha-hero-unbound"]')).toBeNull()
    mTopicHero.unmount()

    const Util = reg.get('conversation.session.header.utilities:dsh-smart-assistant.header-cabinet')! as (p: { sessionId?: string }) => React.ReactElement
    const BackAct = reg.get('conversation.session.header.actions:dsh-smart-assistant.matter-back')! as (p: { sessionId?: string }) => React.ReactElement | null
    const mTopicUtil = mount(React.createElement(Util, { sessionId: 'sess-topic-1' }))
    expect(mTopicUtil.el.querySelector('[data-testid="dsha-header-ephemeral-tag"]')).toBeNull()
    mTopicUtil.unmount()
    const mTopicBack = mount(React.createElement(BackAct, { sessionId: 'sess-topic-1' }))
    expect(mTopicBack.el.querySelector('[data-testid="dsha-header-back-primary"]')?.textContent).toContain('私人主理人')
    mTopicBack.unmount()

    const mPriUtil = mount(React.createElement(Util, { sessionId: 'sess-alpha' }))
    expect(mPriUtil.el.querySelector('[data-testid="dsha-header-cabinet-btn"]')?.textContent).toContain('幕僚 · 1 位待命')
    mPriUtil.unmount()
  })

  it('V3.5 S2: registers companion conversation.view tabs (Progress & Memory) and surfaces 1-click conflict resolution in both Memory view and ambient dock', async () => {
    const conflicts: Array<{ id: string; targetFile: string; existingClaim: string; proposedClaim: string; sourceSessionId: string; untrusted: boolean; detectedAt: string; status: 'pending' | 'accepted' | 'rejected' }> = [
      { id: 'cfl-s2', targetFile: 'advisors/advisor-alpha/MEMORY.md', existingClaim: '先给结论', proposedClaim: '复杂任务先系统琢磨再告知', sourceSessionId: 'sess-alpha', untrusted: false, detectedAt: '2026-11-29T02:16:00Z', status: 'pending' },
    ]
    const conflictResolutions: Array<{ id: string; resolution: string }> = []
    const readerOpens: Array<{ kind: string; params?: unknown }> = []
    const openedSessions: string[] = []
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      if (url.startsWith('api/cabinet.file')) {
        const key = new URL(`http://x/${url}`).searchParams.get('key') ?? ''
        const map: Record<string, string> = {
          'USER.md': '# Principal\n- 偏好：结论先行\n',
          'shared/MEMORY.md': '# Shared\n- 收购评估聚焦盈利质量\n',
          'shared/commitments.md': '# Commitments\n- 周五确认收购方案\n',
          'advisors/advisor-alpha/MEMORY.md': '# Chief\n- 先给结论\n',
          'advisors/advisor-beta/MEMORY.md': '# Finance\n- 正在探索收购 FDE 公司\n',
        }
        return Response.json({ ok: true, key, content: map[key] ?? '' })
      }
      if (url === 'api/cabinet.conflict') {
        const body = parseBodyJson(init) as { id: string; resolution: string }
        conflictResolutions.push(body)
        conflicts[0]!.status = body.resolution === 'accept_proposed' ? 'accepted' : 'rejected'
        return Response.json({ ok: true, writtenFileKey: 'advisors/advisor-alpha/MEMORY.md' })
      }
      return Response.json({
        ok: true,
        dataDir: '/tmp/cabinet',
        deskDir: '/tmp/desk',
        primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1,
          revision: 1,
          deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台主理人', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '首', color: '#2563eb', primary: true, currentSessionId: 'sess-alpha' },
            { id: 'advisor-beta', displayName: '财务与数据官', roleSummary: '断网核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#d97706', currentSessionId: 'sess-beta' },
          ],
        },
        primaryTopicSessionIds: ['sess-topic-1'],
        conflicts: conflicts.map(c => ({ ...c })),
        auditTail: [],
        deliverables: [{ dir: 'deliverables/q4-memo', title: 'Q4 经营核验包', files: ['memo.md'], updatedAt: '2026-11-29T02:00:00Z', verified: true, factCount: 3, authorLabel: '财务与数据官' }],
        schedulesBySeat: { 'advisor-alpha': [{ id: 'sch-1', title: '周五复盘', scheduledAt: '每周五 17:00' }] },
        activeDispatches: [{ dispatchId: 'dsp-s2', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-alpha', toSeatId: 'advisor-beta', toDisplayName: '财务与数据官', title: '测算收购模型', status: 'running', queuedAt: '2026-11-29T02:00:00Z' }],
        memoryProposals: [],
        inboxArrivals: [],
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: (fn: () => () => void) => fn(),
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (decl: { name: string; [key: string]: unknown }, comp: (props: never) => unknown) => {
          reg.set(slotKey(decl, 'single'), comp)
          return () => {}
        },
      },
      uiWorkspace: { openSession: (sid: string) => { openedSessions.push(sid) } },
      sidebarRight: {
        openTab: (kind: string, opts?: { readonly params?: unknown }) => { readerOpens.push({ kind, params: opts?.params }) },
      },
    }
    registerSessionViews(ctx, store)
    registerAmbientDock(ctx, store)

    // 1. Progress view renders dispatches, deliverables with 1-click reader handoff, and commitments
    const ProgressView = reg.get(`conversation.view:${CABINET_PROGRESS_VIEW_ID}`)! as (p: { sessionId?: string }) => React.ReactElement
    const mProg = mount(React.createElement(ProgressView, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mProg.el.querySelector('[data-testid="dsha-view-dispatch-dsp-s2"]')?.textContent).toContain('测算收购模型')
    expect(mProg.el.querySelector('[data-testid="dsha-view-deliv-deliverables/q4-memo"]')?.textContent).toContain('已系统复算')
    const openReaderBtn = mProg.el.querySelector('[data-testid="dsha-view-deliv-deliverables/q4-memo"] button') as HTMLButtonElement
    await act(async () => { openReaderBtn.click() })
    expect(readerOpens).toHaveLength(1)
    mProg.unmount()

    // 2. Redundant `cabinet-memory` view is retired globally; Progress view owns specialist boundary + deep-link to Memory Hub
    expect(reg.has('conversation.view:cabinet-memory')).toBe(false)
    const mSpecProg = mount(React.createElement(ProgressView, { sessionId: 'sess-beta' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mSpecProg.el.querySelector('[data-testid="dsha-view-safety-boundary"]')?.textContent).toContain('物理断网隔离')
    const openSeatMem = mSpecProg.el.querySelector('[data-testid="dsha-progress-open-seat-memory"]') as HTMLButtonElement | null
    expect(openSeatMem).not.toBeNull()
    await act(async () => { openSeatMem!.click() })
    expect(store.getSnapshot().memoryFocus?.seatId).toBe('advisor-beta')
    mSpecProg.unmount()

    // 3. Progress view on ephemeral session clearly states ad-hoc nature
    const mEphProg = mount(React.createElement(ProgressView, { sessionId: 'sess-outside' }))
    expect(mEphProg.el.querySelector('[data-testid="dsha-view-ephemeral"]')?.textContent).toContain('临时对话')
    mEphProg.unmount()

    // 5. BUG-614: the Progress companion lens owns its bottom band (`data-dsha-view`) and Stop action while running.
    const surface = compileClientModuleCss('contract/theme-surface.css').css
    expect(surface).toContain('[data-conversation-scroll]:has([data-dsha-view])>[data-composer-seat]{display:none}')

    type LensProps = { sessionId?: string }
    const ProgressLens = reg.get(`conversation.view:${CABINET_PROGRESS_VIEW_ID}`) as (p: LensProps) => React.ReactElement
    const chatTab = document.createElement('button')
    chatTab.setAttribute('role', 'tab')
    const tabRow = document.createElement('div')
    tabRow.setAttribute('data-conversation-tabs', '')
    tabRow.append(chatTab)
    document.body.append(tabRow)
    const tabClicks: string[] = []
    chatTab.addEventListener('click', () => { tabClicks.push('chat') })
    const cancelled: string[] = []
    let running = false
    const stopSessions = provideOptionalService(ctx, 'sessions', {
      binding: (sid: string) => ({
        session: {
          cancel: async () => { cancelled.push(sid); return { ok: true } },
          projections: { faceOf: () => ({ getSnapshot: () => ({ running }), subscribe: () => () => {} }) },
        },
      }),
      list: { getSnapshot: () => ({ projectionsBySession: {} }), subscribe: () => () => {} },
    })

    const mBand = mount(React.createElement(ProgressLens, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mBand.el.querySelector('[data-dsha-view="1"]')).not.toBeNull()
    const band = mBand.el.querySelector('[data-testid="dsha-view-footer"]')!
    expect(band.textContent).toContain('只读参考页')
    expect(mBand.el.querySelector('[data-testid="dsha-view-footer-stop"]')).toBeNull()
    await act(async () => { (band.querySelector('[data-testid="dsha-view-footer-back"] button') as HTMLButtonElement).click() })
    expect(tabClicks).toEqual(['chat'])
    mBand.unmount()
    tabRow.remove()

    running = true
    const mRunning = mount(React.createElement(ProgressLens, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mRunning.el.querySelector('[data-testid="dsha-view-footer"]')?.textContent).toContain('正在处理')
    await act(async () => {
      (mRunning.el.querySelector('[data-testid="dsha-view-footer-stop"] button') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    expect(cancelled).toEqual(['sess-alpha'])
    mRunning.unmount()
    stopSessions()
  })

  it('V3.5 S3: renders composer depth toggle (快答/深想) & dynamic specialist select on primary/topic only, posting /api/cabinet.turn-intent', async () => {
    const intentCalls: Array<Record<string, unknown>> = []
    let turnIntentBySession: Record<string, { depthMode: 'quick' | 'deep'; delegateSeatId?: string }> = {}
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      if (url === 'api/cabinet.turn-intent') {
        const body = parseBodyJson(init) as { sessionId: string; depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null }
        intentCalls.push(body)
        const prev = turnIntentBySession[body.sessionId] ?? { depthMode: 'quick' as const }
        const delegatePatch = body.delegateSeatId === null
          ? {}
          : body.delegateSeatId !== undefined
            ? { delegateSeatId: body.delegateSeatId }
            : prev.delegateSeatId
              ? { delegateSeatId: prev.delegateSeatId }
              : {}
        const next = {
          depthMode: body.depthMode ?? prev.depthMode,
          ...delegatePatch,
        }
        turnIntentBySession = { ...turnIntentBySession, [body.sessionId]: next }
        return Response.json({ ok: true, sessionId: body.sessionId, intent: next, turnIntentBySession })
      }
      return Response.json({
        ok: true,
        dataDir: '/tmp/cabinet',
        deskDir: '/tmp/desk',
        primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1,
          revision: 1,
          deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '主理人', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '首', color: '#2563eb', primary: true, currentSessionId: 'sess-alpha' },
            { id: 'advisor-beta', displayName: '财务与数据官', roleSummary: '断网核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#d97706', currentSessionId: 'sess-beta' },
          ],
        },
        primaryTopicSessionIds: ['sess-topic-1'],
        turnIntentBySession,
        conflicts: [],
        auditTail: [],
        deliverables: [],
        schedulesBySeat: {},
        activeDispatches: [],
        memoryProposals: [],
        inboxArrivals: [],
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: (fn: () => () => void) => fn(),
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (decl: { name: string; [key: string]: unknown }, comp: (props: never) => unknown) => {
          reg.set(slotKey(decl, 'single'), comp)
          return () => {}
        },
      },
    }
    registerComposerControls(ctx, store)
    const Controls = reg.get('conversation.input.left:dsh-smart-assistant.composer-controls')! as (p: { sessionId?: string }) => React.ReactElement | null

    // Specialist session hides composer controls (isolated seats cannot dispatch)
    const mSpec = mount(React.createElement(Controls, { sessionId: 'sess-beta' }))
    expect(mSpec.el.querySelector('[data-testid="dsha-composer-controls"]')).toBeNull()
    mSpec.unmount()

    // Primary session renders segmented ⚡ 快答 | 🧠 深想 -> click switches depth bidirectionally + select specialist with tier badge
    const mPri = mount(React.createElement(Controls, { sessionId: 'sess-alpha' }))
    const quickBtn = mPri.el.querySelector('[data-testid="dsha-input-depth-quick"]') as HTMLButtonElement
    const deepBtn = mPri.el.querySelector('[data-testid="dsha-input-depth-deep"]') as HTMLButtonElement
    expect(quickBtn.getAttribute('aria-pressed')).toBe('true')
    expect(deepBtn.getAttribute('aria-pressed')).toBe('false')
    await act(async () => { deepBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(deepBtn.getAttribute('aria-pressed')).toBe('true')
    expect(intentCalls[0]).toEqual({ sessionId: 'sess-alpha', depthMode: 'deep' })
    await act(async () => { quickBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(quickBtn.getAttribute('aria-pressed')).toBe('true')
    expect(intentCalls[1]).toEqual({ sessionId: 'sess-alpha', depthMode: 'quick' })

    const selTrigger = mPri.el.querySelector('[data-testid="dsha-input-delegate-select"]') as HTMLButtonElement
    expect(selTrigger.textContent).toContain('幕僚：自动')
    await act(async () => { selTrigger.click(); await Promise.resolve() })
    const items = [...mPri.el.querySelectorAll('[role="menuitem"]')].map(el => el.textContent)
    expect(items).toEqual(['幕僚：自动路由', '财务与数据官 [断网]'])
    const betaOpt = [...mPri.el.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.includes('财务与数据官')) as HTMLButtonElement
    await act(async () => { betaOpt.click(); await Promise.resolve(); await Promise.resolve() })
    expect(intentCalls.at(-1)).toEqual({ sessionId: 'sess-alpha', delegateSeatId: 'advisor-beta' })

    // BUG-1089: two synchronous clicks on the same depth toggle must single-flight (one POST).
    intentCalls.length = 0
    await act(async () => { deepBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(intentCalls).toHaveLength(1)
    intentCalls.length = 0
    await act(async () => { quickBtn.click(); quickBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(intentCalls).toHaveLength(1)
    expect(intentCalls[0]).toMatchObject({ sessionId: 'sess-alpha', depthMode: 'quick' })

    mPri.unmount()
  })

  it('V3.5 S4: registers human-friendly 记忆与日程 hub (cards + inline edit + conflict resolve + back-to-primary) and folds desk relocation into advanced details in 我的幕僚', async () => {
    const savedFiles: Array<{ key: string; content: string }> = []
    const openedSessions: string[] = []
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      if (url.startsWith('api/cabinet.file') && (init?.method ?? 'GET') === 'GET') {
        const key = new URL(`http://x/${url}`).searchParams.get('key') ?? ''
        const map: Record<string, string> = {
          'USER.md': '# Principal\n- 偏好：周五复盘\n',
          'shared/MEMORY.md': '# Shared\n- 收购注重毛利真实性\n',
          'shared/commitments.md': '# Commitments\n- 周二前拿到 P&L\n',
        }
        return Response.json({ ok: true, key, content: map[key] ?? '' })
      }
      if (url === 'api/cabinet.file' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { key: string; content: string }
        savedFiles.push(body)
        return Response.json({ ok: true })
      }
      return Response.json({
        ok: true,
        dataDir: '/tmp/cabinet',
        deskDir: '/tmp/desk',
        primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1,
          revision: 1,
          deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台主理人', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '首', color: '#2563eb', primary: true, currentSessionId: 'sess-alpha' },
          ],
        },
        conflicts: [],
        auditTail: [],
        deliverables: [],
        schedulesBySeat: { 'advisor-alpha': [{ id: 'sch-1', title: '每周复盘', scheduledAt: '周五 17:00' }] },
        activeDispatches: [],
        memoryProposals: [],
        inboxArrivals: [],
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: (fn: () => () => void) => fn(),
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (decl: { name: string; [key: string]: unknown }, comp: (props: never) => unknown) => {
          reg.set(slotKey(decl, 'single'), comp)
          return () => {}
        },
      },
      uiWorkspace: { openSession: (sid: string) => { openedSessions.push(sid) } },
    }
    registerMemoryHubPanel(ctx, store)
    registerCabinetPanel(ctx, store)
    registerRoutinesPanel(ctx, store)

    const Hub = reg.get(`main:${CABINET_MEMORY_PANEL_ID}`)! as () => React.ReactElement
    const mHub = mount(React.createElement(Hub))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-user"]')?.textContent).toContain('偏好：周五复盘')
    expect(mHub.el.querySelector('[data-testid="dsha-memhub-schedules"]')).toBeNull()
    const Rout = reg.get(`main:${CABINET_ROUTINES_PANEL_ID}`)! as () => React.ReactElement
    const mRout = mount(React.createElement(Rout))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mRout.el.querySelector('[data-testid="dsha-routines-schedules-section"]')?.textContent).toContain('每周复盘')
    mRout.unmount()
    await act(async () => { (mHub.el.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement).click() })
    const ta = mHub.el.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement
    expect(ta).not.toBeNull()
    await act(async () => { (mHub.el.querySelector('[data-testid="dsha-memhub-user-save"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(savedFiles).toHaveLength(1)
    expect(savedFiles[0]?.key).toBe('USER.md')
    await act(async () => { (mHub.el.querySelector('[data-testid="dsha-memhub-back-primary"]') as HTMLButtonElement).click() })
    expect(openedSessions.at(-1)).toBe('sess-alpha')
    mHub.unmount()

    const Team = reg.get(`main:${CABINET_PANEL_ID}`)! as () => React.ReactElement
    const mTeam = mount(React.createElement(Team))
    const adv = mTeam.el.querySelector('[data-testid="dsha-desk-advanced"]') as HTMLDetailsElement
    expect(adv).not.toBeNull()
    expect(adv.open).toBe(false)
    mTeam.unmount()
  })

  it('V4-S1: applies Light+Dark dual Grok-Bot tokens via ctx.theme.overrideTokens and registers conversation.hero.brand.mark', () => {
    const disposers: Array<() => void> = []
    const overrides: Array<{ source: string; tokens: Readonly<Record<string, { light: string; dark: string }>> }> = []
    let disposedOverride = false
    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const d = fn(); disposers.push(d); return d },
      theme: {
        overrideTokens: (source, tokens) => {
          overrides.push({ source, tokens })
          return () => { disposedOverride = true }
        },
      },
      slots: {
        inject: (_name, fn) => fn(),
        register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} },
      },
    }
    installThemeVars(ctx)
    expect(overrides).toHaveLength(1)
    expect(overrides[0]?.source).toBe('dsh-smart-assistant')
    for (const [k, pair] of Object.entries(GROK_BOT_DSW_TOKENS)) {
      expect(k.startsWith('--dsw-')).toBe(true)
      expect(pair.light).toBeTruthy()
      expect(pair.dark).toBeTruthy()
    }
    expect(overrides[0]?.tokens['--dsw-alias-bg-base']).toEqual({ light: '#f8f9fb', dark: '#09090b' })

    const styleEl = document.getElementById('dsha-theme-vars')
    const compiledSurface = compileClientModuleCss('contract/theme-surface.css').css
    expect(styleEl?.textContent).toContain('--dsha-')
    expect(compiledSurface).toContain('span:has([data-testid=dsha-hero-brand-mark])+span{display:none}')
    expect(compiledSurface).toContain('div:has(>span [data-testid=dsha-hero-brand-mark])>span:first-child{flex:0 auto;min-width:0;max-width:100%}')

    let activeLocale = 'zh-CN'
    const localeListeners = new Set<() => void>()
    const stopLocale = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: activeLocale }),
      subscribe: (fn) => { localeListeners.add(fn); return () => { localeListeners.delete(fn) } },
    })

    const store = new CabinetClientStore(async () => Response.json({ ok: true, dataDir: '/tmp', deskDir: '/tmp/desk', manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: [] }, conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {} }))
    registerBrandAndHome(ctx, store)
    const HeroMark = reg.get('conversation.hero.brand.mark:single') as ((p: { size?: number }) => React.ReactElement) | undefined
    expect(HeroMark).toBeTypeOf('function')
    const mMark = mount(React.createElement(HeroMark!, { size: 34 }))
    expect(mMark.el.querySelector('[data-testid="dsha-hero-brand-mark"]')).not.toBeNull()
    expect(mMark.el.querySelector('[data-testid="dsha-hero-brand-name"]')?.textContent).toBe('私人幕僚台')
    expect(mMark.el.textContent).not.toContain('探索未至之境')
    expect(mMark.el.textContent).not.toContain('预览版')

    act(() => {
      activeLocale = 'en-US'
      for (const fn of localeListeners) fn()
    })
    expect(mMark.el.querySelector('[data-testid="dsha-hero-brand-name"]')?.textContent).toBe('Executive Cabinet')
    mMark.unmount()
    stopLocale()

    for (const d of disposers) d()
    expect(disposedOverride).toBe(true)
    expect(document.getElementById('dsha-theme-vars')).toBeNull()
  })

  it('V4-S2: renders Handoff Rail steps + SEALED/taint badges + 1-click reader open, and registers ✦ 记住这条 assistant-actions button', async () => {
    const pinCalls: Array<{ sessionId: string; messageId?: string }> = []
    const openedDirs: string[] = []
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      if (url.startsWith('api/cabinet.file')) {
        return Response.json({ ok: true, key: 'shared/commitments.md', content: '- 周五前复核毛利\n' })
      }
      if (url === 'api/cabinet.pin-memory' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { sessionId: string; messageId?: string }
        pinCalls.push(body)
        return Response.json({ ok: true, proposal: { id: 'mp-1', bullet: '记住要点' }, memoryProposals: [] })
      }
      return Response.json({
        ok: true,
        dataDir: '/tmp/cabinet',
        deskDir: '/tmp/desk',
        primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1,
          revision: 1,
          deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '首', color: '#0284c7', primary: true, currentSessionId: 'sess-alpha' },
            { id: 'advisor-beta', displayName: '财务官', roleSummary: '核数', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#059669', currentSessionId: 'sess-beta' },
          ],
        },
        conflicts: [],
        auditTail: [],
        deliverables: [{ dir: 'deliverables/q4-margin', title: 'Q4 毛利核验', files: ['README.md'], updatedAt: '2026-11-29T10:00:00Z', authorSeatId: 'advisor-beta' }],
        schedulesBySeat: {},
        activeDispatches: [],
        recentDispatches: [
          {
            dispatchId: 'dsp-rail-1',
            fromSeatId: 'advisor-alpha',
            fromSessionId: 'sess-alpha',
            toSeatId: 'advisor-beta',
            toDisplayName: '财务官',
            toPreset: 'cabinet-sealed',
            taintProvenance: 'web-tainted',
            deliverableDir: 'deliverables/q4-margin',
            title: '核验 Q4 毛利',
            status: 'done',
            queuedAt: '2026-11-29T10:00:00Z',
            finishedAt: '2026-11-29T10:00:12Z',
            replyPreview: '已通过 calc 核验，净毛利 36.2%。',
            steps: [
              { label: '已派发', status: 'done', at: '2026-11-29T10:00:00Z' },
              { label: '专席核验完成', status: 'done', at: '2026-11-29T10:00:12Z' },
            ],
          },
        ],
        memoryProposals: [],
        inboxArrivals: [],
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: {
        inject: (_name, fn) => fn(),
        register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} },
      },
      sidebarRight: {
        openTab: (_tab, opts) => {
          const d = (opts?.params as { dir?: string } | undefined)?.dir
          if (d) openedDirs.push(d)
        },
      },
    }
    registerAssistantActions(ctx, store)
    registerSessionViews(ctx, store)

    const PinBtn = reg.get('conversation.chat.assistant-actions:dsh-smart-assistant.pin-memory') as ((p: { sessionId?: string; messageId?: string }) => React.ReactElement | null) | undefined
    expect(PinBtn).toBeTypeOf('function')
    // Hidden on specialist session
    const mSpec = mount(React.createElement(PinBtn!, { sessionId: 'sess-beta', messageId: 'msg-1' }))
    expect(mSpec.el.querySelector('[data-testid="dsha-pin-memory-btn"]')).toBeNull()
    mSpec.unmount()
    // Shown on primary session and invokes POST /api/cabinet.pin-memory
    const mPri = mount(React.createElement(PinBtn!, { sessionId: 'sess-alpha', messageId: 'msg-42' }))
    const btn = mPri.el.querySelector('[data-testid="dsha-pin-memory-btn"]') as HTMLButtonElement
    expect(btn.textContent).toContain('记住这条')
    await act(async () => { btn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(pinCalls).toEqual([{ sessionId: 'sess-alpha', messageId: 'msg-42' }])
    mPri.unmount()

    // Progress companion view renders structured Handoff Rail with SEALED badge, taint badge, steps, and 1-click reader link
    const Prog = reg.get(`conversation.view:${CABINET_PROGRESS_VIEW_ID}`) as ((p: { sessionId?: string }) => React.ReactElement) | undefined
    expect(Prog).toBeTypeOf('function')
    const mProg = mount(React.createElement(Prog!, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const rail = mProg.el.querySelector('[data-testid="dsha-handoff-rail"]')!
    expect(rail.textContent).toContain('离线核算')
    expect(rail.textContent).toContain('外部来源')
    expect(rail.textContent).toContain('专席核验完成')
    expect(rail.textContent).toContain('净毛利 36.2%')
    const openBtn = rail.querySelector('[data-testid="dsha-rail-open-deliverable"]') as HTMLButtonElement
    expect(openBtn).not.toBeNull()
    await act(async () => { openBtn.click() })
    expect(openedDirs).toEqual(['deliverables/q4-margin'])
    mProg.unmount()
  })

  it('V4-S3: renders Routines panel with toggle and ▶ 立即试跑 calling POST /api/cabinet.routine and opening target session', async () => {
    const routineCalls: Array<Record<string, unknown>> = []
    const openedSessions: string[] = []
    let panelSelected: string | null | undefined = 'cabinet-routines'
    let routines = [
      { id: 'morning-brief', title: '每日晨间简报', description: '三条优先要点', trigger: 'schedule' as const, triggerLabel: '工作日 08:30', seatId: 'advisor-alpha', prompt: '简报', enabled: true },
      { id: 'inbox-check', title: '桌台财报核验', trigger: 'desk-inbox' as const, triggerLabel: '收件箱新文件', seatId: 'advisor-beta', prompt: '核验', enabled: false },
    ]
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      if (url === 'api/cabinet.routine' && init?.method === 'POST') {
        const body = parseBodyJson(init)
        routineCalls.push(body)
        if (body.action === 'toggle') {
          routines = routines.map(r => (r.id === body.id ? { ...r, enabled: Boolean(body.enabled) } : r))
          return Response.json({ ok: true, routine: routines.find(r => r.id === body.id), routines })
        }
        return Response.json({ ok: true, routine: { ...routines[1], lastStatus: 'ok', lastRunAt: '2026-11-29T10:00:00Z' }, sessionId: 'sess-beta', seatId: 'advisor-beta', routines })
      }
      return Response.json({
        ok: true,
        dataDir: '/tmp/cabinet',
        deskDir: '/tmp/desk',
        primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1,
          revision: 1,
          deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '首', color: '#0284c7', primary: true, currentSessionId: 'sess-alpha' },
            { id: 'advisor-beta', displayName: '财务官', roleSummary: '核数', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#059669', currentSessionId: 'sess-beta' },
          ],
        },
        conflicts: [],
        auditTail: [],
        deliverables: [],
        schedulesBySeat: {},
        activeDispatches: [],
        recentDispatches: [],
        memoryProposals: [],
        inboxArrivals: [],
        routines,
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: {
        inject: (_name, fn) => fn(),
        register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} },
      },
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: panelSelected ?? null }), subscribe: () => () => {} },
        selectPanel: (id) => { panelSelected = id },
      },
    }
    registerRoutinesPanel(ctx, store)

    const Panel = reg.get(`main:${CABINET_ROUTINES_PANEL_ID}`) as (() => React.ReactElement) | undefined
    expect(Panel).toBeTypeOf('function')
    const m = mount(React.createElement(Panel!))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-routine-card-morning-brief"]')?.textContent).toContain('每日晨间简报')
    expect(m.el.querySelector('[data-testid="dsha-routine-card-inbox-check"]')?.textContent).toContain('离线核算')

    await act(async () => {
      (m.el.querySelector('[data-testid="dsha-routine-toggle-inbox-check"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    expect(routineCalls[0]).toEqual({ action: 'toggle', id: 'inbox-check', enabled: true })

    await act(async () => {
      (m.el.querySelector('[data-testid="dsha-routine-run-inbox-check"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    expect(routineCalls[1]).toEqual({ action: 'run', id: 'inbox-check' })
    expect(openedSessions).toEqual(['sess-beta'])
    expect(panelSelected).toBeNull()
    m.unmount()
  })

  it('V4-S4: renders gallery cards (no rev badge, 1 primary CTA + ⋯ overflow menu), live running pulse in sidebar, and 1v1 isolation boundary banner', async () => {
    const store = new CabinetClientStore(async () => Response.json({
      ok: true,
      dataDir: '/tmp/cabinet',
      deskDir: '/tmp/desk',
      primarySeatId: 'advisor-alpha',
      manifest: {
        schemaVersion: 1,
        revision: 7,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台统筹', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], skills: [], badge: '首', color: '#0284c7', primary: true, currentSessionId: 'sess-alpha' },
          { id: 'advisor-beta', displayName: '财务官', roleSummary: '离线核数', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#059669', currentSessionId: 'sess-beta' },
        ],
      },
      conflicts: [],
      auditTail: [],
      deliverables: [],
      schedulesBySeat: {},
      activeDispatches: [{ dispatchId: 'd1', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-alpha', toSeatId: 'advisor-beta', toDisplayName: '财务官', title: '核毛利', status: 'running', queuedAt: '2026-11-29T10:00:00Z' }],
      recentDispatches: [],
      memoryProposals: [],
      inboxArrivals: [],
      routines: [],
    }))
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: {
        inject: (_name, fn) => fn(),
        register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} },
      },
    }
    registerCabinetPanel(ctx, store)
    registerSidebarSlots(ctx, store)

    const Panel = reg.get(`main:${CABINET_PANEL_ID}`) as () => React.ReactElement
    const mPanel = mount(React.createElement(Panel))
    expect(mPanel.el.textContent).not.toContain('rev 7')
    const betaCard = mPanel.el.querySelector('[data-testid="dsha-seat-card-advisor-beta"]')!
    expect(betaCard.textContent).toContain('离线核算 · 断网隔离')
    expect(betaCard.textContent).toContain('执行中')
    const moreBtn = betaCard.querySelector('[data-testid="dsha-seat-more-advisor-beta"] button') as HTMLButtonElement
    expect(moreBtn).not.toBeNull()
    expect(moreBtn.getAttribute('aria-expanded')).toBe('false')
    mPanel.unmount()

    const Leading = reg.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading') as (p: { sessionId: string }) => React.ReactElement
    const mLead = mount(React.createElement(Leading, { sessionId: 'sess-beta' }))
    expect(mLead.el.querySelector('[data-testid="dsha-seat-leading-advisor-beta"]')?.getAttribute('data-status')).toBe('running')
    mLead.unmount()

    const Hero = reg.get('conversation.hero.options:dsh-smart-assistant.hero-seat') as (p: { sessionId: string }) => React.ReactElement
    const mHero = mount(React.createElement(Hero, { sessionId: 'sess-beta' }))
    expect(mHero.el.querySelector('[data-testid="dsha-specialist-boundary"]')?.textContent).toContain('离线核算')
    mHero.unmount()
  })

  it('V5-S3: renders tool.call.toolview Matter & Handoff cards, sidebar Matter grammar/close menu, matter-scoped Progress, Lobby Matters Board & dock pulse', async () => {
    const matterPosts: unknown[] = []
    const openedSessions: string[] = []
    let archived = false
    const makeState = () => ({
      ok: true,
      dataDir: '/tmp/cabinet',
      deskDir: '/tmp/desk',
      primarySeatId: 'advisor-alpha',
      manifest: {
        schemaVersion: 1,
        revision: 9,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '前台统筹', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-ext', 'advisor-sealed'], authorizedDirs: [], skills: [], badge: '首', color: '#0284c7', primary: true, currentSessionId: 'sess-lobby' },
          { id: 'advisor-ext', displayName: '调研官', roleSummary: '外联调研', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#7c3aed' },
          { id: 'advisor-sealed', displayName: '财务官', roleSummary: '离线核数', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#059669' },
        ],
      },
      conflicts: [],
      auditTail: [],
      deliverables: [
        { dir: 'deliverables/2026-11-29-party', title: '家庭 Party 方案', files: ['README.md'], updatedAt: '2026-11-29T10:05:00Z', authorLabel: '调研官' },
        { dir: 'deliverables/2026-11-29-ma', title: '收购估值底线', files: ['README.md'], updatedAt: '2026-11-29T10:06:00Z', authorLabel: '财务官' },
      ],
      schedulesBySeat: {},
      primaryTopicSessionIds: [],
      matters: [
        {
          matterId: 'mtr-party',
          title: '家庭 Party 方案',
          summary: '推荐西班牙 Tapas + 自助鸡尾酒',
          originSessionId: 'sess-lobby',
          sessionId: 'sess-matter-party',
          status: archived ? 'archived' : 'delivered',
          createdAt: '2026-11-29T10:00:00Z',
          updatedAt: '2026-11-29T10:05:00Z',
          linkedDispatchIds: ['dsp-party'],
          deliverableDirs: ['deliverables/2026-11-29-party'],
          specialistChildren: { 'advisor-ext': 'sub-party-1' },
        },
        {
          matterId: 'mtr-ma',
          title: '收购决策框架',
          summary: '正在离线核算 EBITDA 底线',
          originSessionId: 'sess-lobby',
          sessionId: 'sess-matter-ma',
          status: 'active',
          createdAt: '2026-11-29T10:01:00Z',
          updatedAt: '2026-11-29T10:02:00Z',
          linkedDispatchIds: ['dsp-ma'],
          deliverableDirs: ['deliverables/2026-11-29-ma'],
          specialistChildren: { 'advisor-sealed': 'sub-ma-1' },
        },
        {
          matterId: 'mtr-ask',
          title: '待办确认',
          summary: '需要你拍板一下时间',
          originSessionId: 'sess-lobby',
          sessionId: 'sess-matter-ask',
          status: 'turned',
          createdAt: '2026-11-29T10:03:00Z',
          updatedAt: '2026-11-29T10:06:00Z',
          linkedDispatchIds: [],
          deliverableDirs: [],
          lastReplyAt: '2026-11-29T10:06:00Z',
          lastSeenAt: '2026-11-29T10:05:00Z',
          pendingQuestion: true,
        },
      ],
      activeDispatches: [
        { dispatchId: 'dsp-ma', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-matter-ma', toSeatId: 'advisor-sealed', toDisplayName: '财务官', toSessionId: 'sub-ma-1', toPreset: 'cabinet-sealed', matterId: 'mtr-ma', executionMode: 'subagent', childSessionId: 'sub-ma-1', title: '收购估值底线', status: 'running', queuedAt: '2026-11-29T10:01:00Z' },
      ],
      recentDispatches: [
        { dispatchId: 'dsp-party', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-matter-party', toSeatId: 'advisor-ext', toDisplayName: '调研官', toSessionId: 'sub-party-1', toPreset: 'cabinet-external', matterId: 'mtr-party', executionMode: 'subagent', childSessionId: 'sub-party-1', title: 'Party 创意调研', status: 'done', queuedAt: '2026-11-29T10:00:00Z', replyPreview: 'Tapas 方案完成', deliverableDir: 'deliverables/2026-11-29-party' },
        { dispatchId: 'dsp-ma', fromSeatId: 'advisor-alpha', fromSessionId: 'sess-matter-ma', toSeatId: 'advisor-sealed', toDisplayName: '财务官', toSessionId: 'sub-ma-1', toPreset: 'cabinet-sealed', matterId: 'mtr-ma', executionMode: 'subagent', childSessionId: 'sub-ma-1', title: '收购估值底线', status: 'running', queuedAt: '2026-11-29T10:01:00Z' },
      ],
      memoryProposals: [],
      inboxArrivals: [],
      routines: [],
    })

    const store = new CabinetClientStore(async (url, init) => {
      if (url === 'api/cabinet.matter' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { action?: string }
        matterPosts.push(body)
        if (body.action === 'close-and-archive') archived = true
        return Response.json({ ok: true, matter: makeState().matters[0], matters: makeState().matters })
      }
      if (url.startsWith('api/cabinet.file')) return Response.json({ ok: true, key: 'shared/commitments.md', content: '' })
      return Response.json(makeState())
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const openedResources: Array<{ address: string; options?: unknown }> = []
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
      sidebarRight: {
        openTab: () => {},
        openResource: (address, options) => { openedResources.push({ address, options }) },
      },
      slots: {
        inject: (_name, fn) => fn(),
        register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} },
      },
    }
    registerMatterCards(ctx, store)
    registerSidebarSlots(ctx, store)
    registerSessionViews(ctx, store)
    registerAmbientDock(ctx, store)
    registerComposerControls(ctx, store)
    registerAssistantActions(ctx, store)

    // 1. Native `tool.call.toolview` `cabinet_open_matter` renders a compact single-line summary row (no duplicate full card, BUG-229)
    const OpenMatterCard = reg.get('tool.call.toolview:cabinet_open_matter') as (p: Record<string, unknown>) => React.ReactElement
    const mCard = mount(React.createElement(OpenMatterCard, {
      callId: 'c-om-1',
      toolName: 'cabinet_open_matter',
      phase: 'result',
      block: {
        kind: 'tool-result',
        call: { name: 'cabinet_open_matter', argsRaw: JSON.stringify({ title: '家庭 Party 方案', brief: '策划周六聚会', initialSeat: 'advisor-ext' }) },
        content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-party | sessionId=sess-matter-party | title=家庭 Party 方案 | initialSeat=advisor-ext]' }],
      },
    }))
    expect(mCard.el.querySelector('[data-dsha-matter-card]')).toBeNull()
    const cardEl = mCard.el.querySelector('[data-testid="dsha-matter-tool-mtr-party"]')!
    expect(cardEl.textContent).toContain('家庭 Party 方案')
    expect(cardEl.textContent).toContain('✓ 已交付')
    await act(async () => {
      (mCard.el.querySelector('[data-testid="dsha-matter-tool-open-mtr-party"]') as HTMLButtonElement).click()
    })
    expect(openedSessions).toEqual(['sess-matter-party'])
    mCard.unmount()

    // 1b. Native `conversation.chat.turnTail` renders uncollapsed Matter Cards directly below the Lobby reply
    const TurnTail = reg.get('conversation.chat.turnTail:dsh-smart-assistant.matter-turn-cards') as (p: Record<string, unknown>) => React.ReactElement | null
    const mTail = mount(React.createElement(TurnTail, {
      turn: { turn: 1 },
      seq: 12,
      useChat: (sel: (snap: unknown) => unknown) => sel({
        locations: { getTurn: (t: number) => (t === 1 ? ['k-party', 'k-ma'] : []) },
        nodes: new Map([
          ['k-party', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-party | sessionId=sess-matter-party | title=家庭 Party 方案 | initialSeat=advisor-ext]' }] } } }],
          ['k-ma', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-ma | sessionId=sess-matter-ma | title=收购决策框架 | initialSeat=advisor-sealed]' }] } } }],
        ]),
      }),
    }))
    expect(mTail.el.querySelector('[data-testid="dsha-turn-matter-cards"]')).not.toBeNull()
    expect(mTail.el.querySelector('[data-testid="dsha-turn-matter-mtr-party"]')?.textContent).toContain('家庭 Party 方案')
    expect(mTail.el.querySelector('[data-testid="dsha-turn-matter-mtr-ma"]')?.textContent).toContain('收购决策框架')
    await act(async () => {
      (mTail.el.querySelector('[data-testid="dsha-turn-matter-open-mtr-ma"]') as HTMLButtonElement).click()
    })
    expect(openedSessions.at(-1)).toBe('sess-matter-ma')
    mTail.unmount()

    // 2. Native `tool.call.toolview` `cabinet_ask` card renders tier seal, live status & opens right-sidebar split pane for subagent
    const AskCard = reg.get('tool.call.toolview:cabinet_ask') as (p: Record<string, unknown>) => React.ReactElement
    const mAsk = mount(React.createElement(AskCard, {
      callId: 'c-ask-1',
      toolName: 'cabinet_ask',
      phase: 'result',
      block: {
        kind: 'tool-result',
        call: { name: 'cabinet_ask', argsRaw: JSON.stringify({ to: 'advisor-sealed', title: '收购估值底线' }) },
        content: [{ type: 'text', text: '[cabinet_ask dispatched | to=advisor-sealed | dispatchId=dsp-ma | title=收购估值底线]' }],
      },
    }))
    expect(mAsk.el.querySelector('[data-testid="dsha-ask-card-dsp-ma"]')?.textContent).toContain('离线核算')
    expect(mAsk.el.querySelector('[data-testid="dsha-ask-card-dsp-ma"]')?.textContent).toContain('幕僚办理中')
    await act(async () => {
      (mAsk.el.querySelector('button') as HTMLButtonElement).click()
    })
    expect(openedResources[0]?.address).toBe('dsh-resource://subagentchat/session/sub-ma-1?parent=sess-matter-ma&mode=continuable')
    expect(openedResources[0]?.options).toEqual({ kind: 'subagentchat', preferNewPane: false })
    mAsk.unmount()

    // 3. Sidebar Matter leading (`事`), hover card, header `← 回客厅`, and Matter-scoped Progress View (ZERO cross-matter bleed!)
    const Leading = reg.get('sidebar.session.row.leading:dsh-smart-assistant.seat-leading') as (p: { sessionId: string }) => React.ReactElement
    const mLeadMa = mount(React.createElement(Leading, { sessionId: 'sess-matter-ma' }))
    expect(mLeadMa.el.querySelector('[data-testid="dsha-matter-leading-mtr-ma"]')?.textContent).toBe('事')
    expect(mLeadMa.el.querySelector('[data-testid="dsha-matter-leading-mtr-ma"]')?.className).toContain('running')
    mLeadMa.unmount()

    const Hover = reg.get('sidebar.session.row.hover:dsh-smart-assistant.seat-hover') as (p: { sessionId: string }) => React.ReactElement
    const mHover = mount(React.createElement(Hover, { sessionId: 'sess-matter-party' }))
    expect(mHover.el.querySelector('[data-testid="dsha-matter-hover-mtr-party"]')?.textContent).toContain('专项跟进')
    mHover.unmount()

    // BUG-097: an unread matter awaiting the principal's answer badges the leading dot
    // (`data-unread`) and the hover card reads「待你回答」+「有新回复」.
    const mLeadAsk = mount(React.createElement(Leading, { sessionId: 'sess-matter-ask' }))
    expect(mLeadAsk.el.querySelector('[data-testid="dsha-matter-leading-mtr-ask"]')?.getAttribute('data-unread')).toBe('true')
    mLeadAsk.unmount()
    const mHoverAsk = mount(React.createElement(Hover, { sessionId: 'sess-matter-ask' }))
    expect(mHoverAsk.el.querySelector('[data-testid="dsha-matter-hover-mtr-ask"]')?.textContent).toContain('待你回答')
    expect(mHoverAsk.el.querySelector('[data-testid="dsha-matter-hover-mtr-ask"]')?.textContent).toContain('有新回复')
    mHoverAsk.unmount()

    const HeaderUtil = reg.get('conversation.session.header.utilities:dsh-smart-assistant.header-cabinet') as (p: { sessionId: string }) => React.ReactElement
    const HeaderBack = reg.get('conversation.session.header.actions:dsh-smart-assistant.matter-back') as (p: { sessionId: string }) => React.ReactElement | null
    const mHdr = mount(React.createElement(HeaderUtil, { sessionId: 'sess-matter-ma' }))
    expect(mHdr.el.querySelector('[data-testid="dsha-header-matter-tag"]')).not.toBeNull()
    expect(mHdr.el.querySelector('[data-testid="dsha-header-archive-matter"]')?.textContent).toContain('办完归档')
    expect(document.documentElement.dataset.dshaSurface).toBe('matter')
    mHdr.unmount()
    const mBack = mount(React.createElement(HeaderBack, { sessionId: 'sess-matter-ma' }))
    expect(mBack.el.querySelector('[data-testid="dsha-header-back-primary"]')?.textContent).toContain('私人主理人')
    mBack.unmount()

    // Matter-scoped Progress View: Party session sees ONLY Party dispatch & Party deliverable (NEVER M&A!)
    const ProgressView = reg.get('conversation.view:cabinet-progress') as (p: { sessionId: string }) => React.ReactElement
    const mProgParty = mount(React.createElement(ProgressView, { sessionId: 'sess-matter-party' }))
    expect(mProgParty.el.querySelector('[data-testid="dsha-view-dispatch-dsp-party"]')).not.toBeNull()
    expect(mProgParty.el.querySelector('[data-testid="dsha-view-dispatch-dsp-ma"]')).toBeNull()
    expect(mProgParty.el.querySelector('[data-testid="dsha-view-deliv-deliverables/2026-11-29-party"]')).not.toBeNull()
    expect(mProgParty.el.querySelector('[data-testid="dsha-view-deliv-deliverables/2026-11-29-ma"]')).toBeNull()
    mProgParty.unmount()

    // Lobby Progress View shows Active Matters Board
    const mProgLobby = mount(React.createElement(ProgressView, { sessionId: 'sess-lobby' }))
    expect(mProgLobby.el.querySelector('[data-testid="dsha-view-matters-board"]')).not.toBeNull()
    expect(mProgLobby.el.querySelector('[data-testid="dsha-board-matter-mtr-party"]')).not.toBeNull()
    expect(mProgLobby.el.querySelector('[data-testid="dsha-board-matter-mtr-ma"]')).not.toBeNull()
    mProgLobby.unmount()

    // 4. Single-point alerting: Lobby Ambient Dock does NOT repeat waiting matters (`dsha-dock-matter` absent);
    //    the Action Board owns waiting matters while collapsed-sidebar header fallback surfaces them when collapsed.
    const Dock = reg.get('conversation.input.dock:dsh-smart-assistant.ambient-dock') as (p: { sessionId: string }) => React.ReactElement
    const mDock = mount(React.createElement(Dock, { sessionId: 'sess-lobby' }))
    expect(mDock.el.querySelector('[data-testid="dsha-dock-matter"]')).toBeNull()
    mDock.unmount()
    const mLobbyHdr = mount(React.createElement(HeaderUtil, { sessionId: 'sess-lobby' }))
    expect(mLobbyHdr.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')?.textContent).toContain('1 件等你拍板')
    await act(async () => {
      (mLobbyHdr.el.querySelector('[data-testid="dsha-header-collapsed-alert"]') as HTMLButtonElement).click()
    })
    expect(openedSessions.at(-1)).toBe('sess-matter-ask')
    mLobbyHdr.unmount()

    // 5. Matter session gets Composer Controls & `✦ 记住这条`
    const Composer = reg.get('conversation.input.left:dsh-smart-assistant.composer-controls') as (p: { sessionId: string }) => React.ReactElement
    const mComp = mount(React.createElement(Composer, { sessionId: 'sess-matter-ma' }))
    expect(mComp.el.querySelector('[data-testid="dsha-composer-controls"]')).not.toBeNull()
    mComp.unmount()

    const PinBtn = reg.get('conversation.chat.assistant-actions:dsh-smart-assistant.pin-memory') as (p: { sessionId: string; messageId: string }) => React.ReactElement
    const mPin = mount(React.createElement(PinBtn, { sessionId: 'sess-matter-ma', messageId: 'msg-1' }))
    expect(mPin.el.querySelector('[data-testid="dsha-pin-memory-btn"]')).not.toBeNull()
    mPin.unmount()

    // 6. Row menu `✓ 结案沉淀并归档` calls POST api/cabinet.matter and returns to Lobby
    const CloseMenu = reg.get('sidebar.workspaces.session.menu.item:dsh-smart-assistant.close-matter') as (p: { sessionId: string; useMenuOpenState: () => readonly [boolean, (open: boolean) => void] }) => React.ReactElement
    const mClose = mount(React.createElement(CloseMenu, { sessionId: 'sess-matter-party', useMenuOpenState: () => [true, () => {}] as const }))
    await act(async () => {
      (mClose.el.querySelector('[data-testid="dsha-menu-close-matter-mtr-party"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    // Opening a matter from the dock ALSO marks it seen (BUG-097: 点开即清零), then the
    // row menu archives the same matter.
    expect(matterPosts).toEqual([
      { action: 'seen', matterId: 'mtr-ask' },
      { action: 'close-and-archive', matterId: 'mtr-party' },
    ])
    expect(openedSessions.at(-1)).toBe('sess-lobby')
    mClose.unmount()

    // 7. Regression: applied memory proposals stay scoped to their own session and can be dismissed;
    //    markdown links in replyPreview render cleanly without raw URL paths.
    const mDockOtherMatter = mount(React.createElement(Dock, { sessionId: 'sess-matter-ma' }))
    expect(mDockOtherMatter.el.querySelector('[data-testid="dsha-dock-memory"]')).toBeNull()
    mDockOtherMatter.unmount()
  })

  it('AmbientDock hides applied memory toasts in other sessions/topics and cleans markdown links in ProgressView', async () => {
    const reg = new Map<string, (props: never) => unknown>()
    const payload = {
      ok: true,
      manifest: {
        schemaVersion: 1,
        revision: 1,
        deskDir: '/desk',
        seats: [
          { id: 'chief', displayName: '主理人', roleSummary: '协调', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['fin'], authorizedDirs: [], primary: true, currentSessionId: 'sess-lobby' },
          { id: 'fin', displayName: '财务官', roleSummary: '财务', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [] },
        ],
      },
      primaryTopicSessionIds: ['sess-topic-fresh'],
      matters: [
        { matterId: 'mtr-1', title: '估值', originSessionId: 'sess-lobby', sessionId: 'sess-mtr-1', status: 'done', createdAt: '2026-11-29T10:00:00Z', updatedAt: '2026-11-29T10:02:00Z', linkedDispatchIds: ['dsp-1'], deliverableDirs: [] },
      ],
      activeDispatches: [
        { dispatchId: 'dsp-lobby', fromSeatId: 'chief', fromSessionId: 'sess-lobby', toSeatId: 'fin', toDisplayName: '财务官', title: '客厅后台任务', status: 'running', queuedAt: '2026-11-29T10:00:00Z' },
      ],
      recentDispatches: [
        { dispatchId: 'dsp-1', fromSeatId: 'chief', fromSessionId: 'sess-mtr-1', toSeatId: 'fin', toDisplayName: '财务官', matterId: 'mtr-1', title: '估值框架', status: 'done', queuedAt: '2026-11-29T10:00:00Z', replyPreview: '已交付：[valuation.md](deliverables/2026-11-29-val/valuation.md)（主件）' },
      ],
      memoryProposals: [
        { id: 'mp-applied', targetFile: 'shared/MEMORY.md', bullet: '先给框架再问细节', origin: 'user-explicit', untrustedContext: false, status: 'applied', createdAt: '2026-11-29T10:00:00Z', sessionId: 'sess-lobby' },
      ],
      conflicts: [],
      auditTail: [],
      deliverables: [],
      schedulesBySeat: {},
      inboxArrivals: [],
      routines: [],
    }
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.file')) return Response.json({ ok: true, key: 'shared/commitments.md', content: '' })
      return Response.json(payload)
    })
    const ctx: ClientContext = {
      root: {},
      slots: { inject: (_name, fn) => fn(), register: (decl, comp) => { reg.set(slotKey(decl, 'd'), comp); return () => {} } },
      effect: fn => fn(),
      uiWorkspace: { openSession: () => {} },
    }
    registerAmbientDock(ctx, store)
    registerSessionViews(ctx, store)
    await act(async () => { await store.refresh(true) })

    const Dock = reg.get('conversation.input.dock:dsh-smart-assistant.ambient-dock') as (p: { sessionId: string }) => React.ReactElement
    // Lobby sees its applied toast and can dismiss it via ×
    const mLobby = mount(React.createElement(Dock, { sessionId: 'sess-lobby' }))
    expect(mLobby.el.querySelector('[data-testid="dsha-dock-memory"]')?.textContent).toContain('先给框架再问细节')
    await act(async () => {
      (mLobby.el.querySelector('[data-testid="dsha-dock-mem-dismiss-applied"]') as HTMLButtonElement).click()
    })
    expect(mLobby.el.querySelector('[data-testid="dsha-dock-memory"]')).toBeNull()
    mLobby.unmount()

    // Fresh primary-topic sees neither Lobby's applied toast nor Lobby's running dispatch!
    const mTopic = mount(React.createElement(Dock, { sessionId: 'sess-topic-fresh' }))
    expect(mTopic.el.querySelector('[data-testid="dsha-dock-memory"]')).toBeNull()
    expect(mTopic.el.querySelector('[data-testid="dsha-dock-dispatches"]')).toBeNull()
    mTopic.unmount()

    // ProgressView strips raw markdown link URLs from replyPreview
    const ProgressView = reg.get('conversation.view:cabinet-progress') as (p: { sessionId: string }) => React.ReactElement
    const mProg = mount(React.createElement(ProgressView, { sessionId: 'sess-mtr-1' }))
    const previewTxt = mProg.el.querySelector('[data-testid="dsha-view-dispatch-dsp-1"]')?.textContent ?? ''
    expect(previewTxt).toContain('valuation.md')
    expect(previewTxt).not.toContain('deliverables/2026-11-29-val/valuation.md')
    mProg.unmount()
  })

  it('AI-native Memory & Vault (quick remember, inline edit, two-step & untrusted RiskConfirmation conflicts, PresentedFileCard) + ctx.commandUi /ask & /routine popups', async () => {
    const files: Record<string, string> = {
      'USER.md': '# Principal\n> internal comment\n- 偏好：周报先给结论\n',
      'shared/MEMORY.md': '# Shared\n> 硬上限 200 行\n',
      'shared/commitments.md': '- (当前无记录)\n',
    }
    const resolvedConflicts: Array<{ id: string; resolution: string }> = []
    const intentCalls: unknown[] = []
    const routineRuns: string[] = []
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      const method = init?.method ?? 'GET'
      if (url.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(`http://x/${url}`).searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: files[key] ?? '' })
      }
      if (url === 'api/cabinet.file' && method === 'POST') {
        const b = parseBodyJson(init) as { key: string; content: string }
        files[b.key] = b.content
        return Response.json({ ok: true })
      }
      if (url === 'api/cabinet.memory-item' && method === 'POST') {
        const b = parseBodyJson(init) as { action: string; targetFile: string; bullet?: string }
        if (b.action === 'add' && b.bullet != null) {
          files[b.targetFile] = `${(files[b.targetFile] ?? '').trimEnd()}\n- ${b.bullet.replace(/^\s*[-*•]\s+/u, '')}\n`
        }
        return Response.json({ ok: true, key: b.targetFile, content: files[b.targetFile], sha256: 'sha-item-1' })
      }
      if (url === 'api/cabinet.conflict' && method === 'POST') {
        const b = parseBodyJson(init) as { id: string; resolution: string }
        resolvedConflicts.push(b)
        return Response.json({ ok: true })
      }
      if (url === 'api/cabinet.turn-intent' && method === 'POST') {
        const b = parseBodyJson(init) as { sessionId: string; delegateSeatId?: string | null }
        intentCalls.push(b)
        return Response.json({ ok: true, intent: { depthMode: 'quick', ...(b.delegateSeatId ? { delegateSeatId: b.delegateSeatId } : {}) } })
      }
      if (url === 'api/cabinet.routine' && method === 'POST') {
        const b = parseBodyJson(init) as { id: string }
        routineRuns.push(b.id)
        return Response.json({ ok: true, sessionId: 'sess-alpha', seatId: 'advisor-alpha', routine: { id: b.id, title: '每日晨报', trigger: 'schedule', triggerLabel: '08:30', seatId: 'advisor-alpha', prompt: 'p', enabled: true } })
      }
      return Response.json({
        ok: true, dataDir: '/tmp/cab', deskDir: '/tmp/desk', primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1, revision: 1, deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: ['advisor-fin'], authorizedDirs: [], skills: [], badge: '首', color: '#4176e6', primary: true, currentSessionId: 'sess-alpha' },
            { id: 'advisor-fin', displayName: '财务官', roleSummary: '离线核数', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#059669', currentSessionId: 'sess-fin' },
          ],
        },
        conflicts: [
          { id: 'cfl-safe', targetFile: 'USER.md', existingClaim: '旧偏好', proposedClaim: '新偏好', sourceSessionId: 'sess-alpha', untrusted: false, detectedAt: '2026-11-30T00:00:00Z', status: 'pending' },
          { id: 'cfl-web', targetFile: 'shared/MEMORY.md', existingClaim: '毛利 40%', proposedClaim: '毛利 20%', sourceSessionId: 'sess-alpha', untrusted: true, detectedAt: '2026-11-30T00:00:00Z', status: 'pending' },
        ],
        auditTail: [],
        deliverables: [{ dir: '2026-11-30-plan', title: 'Q4 方案', files: ['00-summary.md'], updatedAt: '2026-11-30T01:00:00Z', verified: true, authorLabel: '财务官' }],
        schedulesBySeat: {}, activeDispatches: [], memoryProposals: [], inboxArrivals: [],
        routines: [{ id: 'rt-morning', title: '每日晨报', trigger: 'schedule', triggerLabel: '每天 08:30', seatId: 'advisor-alpha', prompt: 'p', enabled: true }],
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    type RegisteredCmd = {
      name: string
      ui: {
        kind: string
        options?: (s: { sessionId?: string }, sig: AbortSignal) => Promise<readonly { id: string; label: string }[]>
        onSelect?: (opt: { id: string; label: string }, s: { sessionId?: string }) => Promise<void> | void
      }
    }
    const registeredCmds: RegisteredCmd[] = []
    const decoratedCmds: typeof registeredCmds = []
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: { inject: (_n, fn) => fn(), register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} } },
      commandUi: {
        register: (c) => { registeredCmds.push(c); return () => {} },
        decorate: (c) => { decoratedCmds.push(c); return () => {} },
        dismiss: () => {},
      },
      uiWorkspace: { openSession: () => {} },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
    }
    registerMemoryHubPanel(ctx, store)
    registerRoutinesPanel(ctx, store)
    registerSessionViews(ctx, store)
    registerCabinetCommands(ctx, store)

    const Hub = reg.get(`main:${CABINET_MEMORY_PANEL_ID}`) as () => React.ReactElement
    const m = mount(React.createElement(Hub))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    // 1. Overdue/schedules/deliverables removed from Memory Hub; Routines & Progress host them cleanly without placeholders
    expect(m.el.querySelector('[data-testid="dsha-memhub-schedules"]')).toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-memhub-deliverables"]')).toBeNull()
    const RoutP = reg.get(`main:${CABINET_ROUTINES_PANEL_ID}`) as () => React.ReactElement
    const mRoutP = mount(React.createElement(RoutP))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mRoutP.el.querySelector('[data-testid="dsha-routines-commitments-section"]')?.textContent).not.toContain('当前无记录')
    mRoutP.unmount()
    const ProgV = reg.get(`conversation.view:${CABINET_PROGRESS_VIEW_ID}`) as (p: { sessionId?: string }) => React.ReactElement
    const mProgV = mount(React.createElement(ProgV, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mProgV.el.querySelector('[data-testid="dsha-view-deliv-2026-11-30-plan"] [data-dsha-file-hit]')).not.toBeNull()
    mProgV.unmount()

    // 2. Quick remember appends cleanly without clobbering system headers
    const qIn = m.el.querySelector('[data-testid="dsha-memhub-quick-input"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(qIn, '数字必须带单位')
      qIn.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-quick-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(files['USER.md']).toContain('> internal comment')
    expect(files['USER.md']).toContain('- 数字必须带单位')

    // 3. Normal conflict uses two-step overwrite protection; untrusted conflict opens RiskConfirmation modal
    const safeAccept = m.el.querySelector('[data-testid="dsha-memhub-conflict-accept-cfl-safe"]') as HTMLButtonElement
    await act(async () => { safeAccept.click(); await Promise.resolve() })
    expect(resolvedConflicts).toHaveLength(0)
    expect(safeAccept.textContent).toContain('再次点击确认覆盖')
    await act(async () => { safeAccept.click(); await Promise.resolve(); await Promise.resolve() })
    // BUG-169: the acknowledged risk path is the only one that may carry the explicit flag.
    expect(resolvedConflicts).toEqual([{ id: 'cfl-safe', resolution: 'accept_proposed', confirmUntrusted: true }])

    const webAccept = m.el.querySelector('[data-testid="dsha-memhub-conflict-accept-cfl-web"]') as HTMLButtonElement
    await act(async () => { webAccept.click(); await Promise.resolve() })
    const riskDlg = m.el.querySelector('[role="dialog"]')
    expect(riskDlg).not.toBeNull()
    const ackBox = riskDlg!.querySelector('input[type="checkbox"]') as HTMLInputElement
    const confirmBtn = [...riskDlg!.querySelectorAll('button')].find(b => b.textContent === '确认采纳') as HTMLButtonElement
    expect(confirmBtn.disabled).toBe(true)
    await act(async () => { ackBox.click(); await Promise.resolve() })
    expect(confirmBtn.disabled).toBe(false)
    await act(async () => { confirmBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(resolvedConflicts).toHaveLength(2)
    m.unmount()

    // 4. Native ctx.commandUi /ask & /routine popupSelect commands
    const askCmd = registeredCmds.find(c => c.name === 'ask')
    expect(askCmd?.ui.kind).toBe('popupSelect')
    const askOpts = await askCmd!.ui.options!({ sessionId: 'sess-alpha' }, new AbortController().signal)
    expect(askOpts.map(o => o.id)).toEqual(['__auto__', 'advisor-fin'])
    await askCmd!.ui.onSelect!(askOpts[1]!, { sessionId: 'sess-alpha' })
    expect(intentCalls.at(-1)).toEqual({ sessionId: 'sess-alpha', delegateSeatId: 'advisor-fin' })

    const rtCmd = decoratedCmds.find(c => c.name === 'routine')
    const rtOpts = await rtCmd!.ui.options!({ sessionId: 'sess-alpha' }, new AbortController().signal)
    expect(rtOpts[0]?.id).toBe('rt-morning')
    await rtCmd!.ui.onSelect!(rtOpts[0]!, { sessionId: 'sess-alpha' })
    expect(routineRuns).toEqual(['rt-morning'])

    // BUG-462: /routine popupSelect remains available even when routines list is empty and offers a direct jump to Flow rules
    const emptyStore = new CabinetClientStore(async () => Response.json({
      ok: true, dataDir: '/tmp/cab', deskDir: '/tmp/desk', primarySeatId: 'advisor-alpha',
      manifest: { schemaVersion: 1, revision: 1, seats: [{ id: 'advisor-alpha', displayName: '主理人', badge: '主', color: '#2563eb', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], primary: true, currentSessionId: 'sess-alpha' }] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, routines: [],
    }))
    await emptyStore.refresh()
    type DecoratedCmd = {
      name: string
      available?: (s: { sessionId?: string }) => boolean
      ui: {
        options?: (s: { sessionId?: string }, sig: AbortSignal) => Promise<Array<{ id: string; label: string }>>
        onSelect?: (o: { id: string; label: string }, s: { sessionId?: string }) => Promise<void>
      }
    }
    const emptyDecs: DecoratedCmd[] = []
    const emptyPanels: Array<string | null> = []
    registerCabinetCommands({
      root: {},
      effect: fn => fn(),
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id) => { emptyPanels.push(id) },
      },
      commandUi: { register: () => () => {}, decorate: (d) => { emptyDecs.push(d as DecoratedCmd); return () => {} }, dismiss: () => {} },
    }, emptyStore)
    const emptyRt = emptyDecs.find(c => c.name === 'routine')!
    expect(emptyRt.available?.({ sessionId: 'sess-alpha' })).toBe(true)
    const emptyOpts = await emptyRt.ui.options!({ sessionId: 'sess-alpha' }, new AbortController().signal)
    expect(emptyOpts).toHaveLength(1)
    expect(emptyOpts[0]?.id).toBe('__manage__')
    await emptyRt.ui.onSelect!(emptyOpts[0]!, { sessionId: 'sess-alpha' })
    expect(emptyPanels).toEqual(['cabinet-routines'])
  })

  it('/110/111/112/113/114: drafts read「待你拍板」from every Lobby surface, pending decisions resolve in place, deliverables open without a mount gate, memory shows provenance, blank specialists onboard themselves, and overdue commitments enter a review queue', async () => {
    const matters = [{
      matterId: 'mtr-party', title: '户外 Party 采购', summary: '推荐 B 档 15,000 元',
      originSessionId: 'sess-alpha', sessionId: 'sess-mtr-party', status: 'pending_confirm',
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:30:00Z',
      linkedDispatchIds: [], deliverableDirs: ['deliverables/2026-12-01-outdoor-party-procurement'], deliverableState: 'review',
      pendingItems: [{ id: 'pi-1', label: '预算档位：A 档 8,000 / B 档 15,000', source: 'deliverable' }, { id: 'pi-2', label: '采购截止日期', source: 'deliverable' }],
      pendingQuestion: true, lastReplyAt: '2026-12-01T00:30:00Z',
    }]
    const buyerCalls: Array<Record<string, unknown>> = []
    const commitmentCalls: Array<Record<string, unknown>> = []
    const memoryActions: Array<Record<string, unknown>> = []
    const files: Record<string, string> = {
      'USER.md': '- **研发团队定位**：研发是核心生力军 ｜ 原话：「研发是生力军」 ｜ 引申：预算纪律仍要守\n',
      'shared/MEMORY.md': '',
      'shared/commitments.md': '# 承诺与待办账本（Commitments）\n\n- [ ] `cm-1` 给研发加预算 <!-- session=sess-alpha | turn=2 | quote=给他们高兴一下 | due=2026-11-01T00:00:00.000Z | created=2026-10-01T00:00:00.000Z | updated=2026-10-01T00:00:00.000Z -->\n',
    }
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      const method = init?.method ?? 'GET'
      if (url.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(`http://x/${url}`).searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: files[key] ?? '' })
      }
      if (url === 'api/cabinet.matter' && method === 'POST') {
        const body = parseBodyJson(init)
        buyerCalls.push(body)
        return Response.json({ ok: true, matter: matters[0], matters })
      }
      if (url === 'api/cabinet.commitments' && method === 'POST') {
        commitmentCalls.push(parseBodyJson(init))
        return Response.json({ ok: true, commitments: [] })
      }
      if (url === 'api/cabinet.memory-proposal' && method === 'POST') {
        memoryActions.push(parseBodyJson(init))
        return Response.json({ ok: true })
      }
      return Response.json({
        ok: true, dataDir: '/tmp/cab', deskDir: '/tmp/desk', primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1, revision: 1, deskDir: '/tmp/desk',
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '首', color: '#4176e6', primary: true, currentSessionId: 'sess-alpha' },
            { id: 'advisor-ext', displayName: '调研官', roleSummary: '公开情报检索与来源标注', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#0891b2', currentSessionId: 'sess-ext' },
          ],
        },
        conflicts: [], auditTail: [],
        deliverables: [{ dir: 'deliverables/2026-12-01-outdoor-party-procurement', title: '户外 Party 采购', files: ['README.md'], updatedAt: '2026-12-01T00:20:00Z' }],
        schedulesBySeat: {}, activeDispatches: [], memoryProposals: [],
        memoryProposalHistory: [{
          id: 'mp-1', targetFile: 'USER.md', bullet: '**研发团队定位**：研发是核心生力军',
          origin: 'model-synthesis', untrustedContext: false, status: 'applied', createdAt: '2026-12-01T00:00:00Z', sessionId: 'sess-alpha',
          sourceQuote: '研发是生力军', synthesis: '预算纪律仍要守', scope: '研发预算', confidence: 0.7, reviewTrigger: '下季度预算复核时',
        }],
        inboxArrivals: [], matters,
        seatBlankById: { 'advisor-ext': true },
        routines: [{ id: 'inbox-finance-check', title: '桌台表格离线核验', trigger: 'desk-inbox', triggerLabel: '收件箱新文件', seatId: 'advisor-alpha', prompt: 'p', enabled: true, lastRunAt: '2026-12-01T00:35:50.000Z', lastSummary: '手动试跑（收件箱当前为空）', lastTrigger: { kind: 'manual', reason: '手动试跑（收件箱当前为空）', at: '2026-12-01T00:35:50.000Z' }, sourceSessionId: 'sess-alpha', sourceQuote: '桌台表格记得每天核一下' }],
      })
    })
    await store.refresh()

    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: { inject: (_n, fn) => fn(), register: (decl, comp) => { reg.set(slotKey(decl, 'single'), comp); return () => {} } },
      uiWorkspace: { openSession: () => {} },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
    }
    registerSessionViews(ctx, store)
    registerAmbientDock(ctx, store)
    registerSidebarSlots(ctx, store)
    registerMemoryHubPanel(ctx, store)

    // 1. BUG-109/110/111: the Active Matters board carries the derived「待你拍板」state, a clickable
    // deliverable card, and the in-place decision block.
    const Progress = reg.get(`conversation.view:${CABINET_PROGRESS_VIEW_ID}`) as (props: { sessionId?: string }) => React.ReactElement
    const board = mount(React.createElement(Progress, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const row = board.el.querySelector('[data-testid="dsha-board-matter-mtr-party"]')!
    expect(row.textContent).toContain('待你拍板')
    expect(row.querySelector('[data-testid="dsha-board-deliv-mtr-party-deliverables/2026-12-01-outdoor-party-procurement"] [data-dsha-file-hit]')).not.toBeNull()
    expect(row.querySelector('[data-testid="dsha-board-pending-mtr-party"]')).not.toBeNull()
    // BUG-435: the full decision text is present and mirrored into `title`, never silently truncated.
    const pendingLabel = row.querySelector(`.${sharedStyles.pendingLabel}`)!
    expect(pendingLabel.getAttribute('title')).toBe('预算档位：A 档 8,000 / B 档 15,000')
    expect(pendingLabel.textContent).toBe('预算档位：A 档 8,000 / B 档 15,000')
    await act(async () => { (row.querySelector('[data-testid="dsha-board-pending-all-mtr-party"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(buyerCalls.at(-1)).toMatchObject({ action: 'answer-pending', matterId: 'mtr-party' })
    board.unmount()

    // 2. Single-point alerting: Lobby dock stays clean (no duplicate dsha-dock-matter),
    // while collapsed header fallback carries the aggregate.
    const Dock = reg.get('conversation.input.dock:dsh-smart-assistant.ambient-dock') as (props: { sessionId?: string }) => React.ReactElement
    const dock = mount(React.createElement(Dock, { sessionId: 'sess-alpha' }))
    await act(async () => { await Promise.resolve() })
    expect(dock.el.querySelector('[data-testid="dsha-dock-matter"]')).toBeNull()
    dock.unmount()
    const HeaderUtil = reg.get('conversation.session.header.utilities:dsh-smart-assistant.header-cabinet') as (props: { sessionId?: string }) => React.ReactElement
    const lobbyHdr = mount(React.createElement(HeaderUtil, { sessionId: 'sess-alpha' }))
    expect(lobbyHdr.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')?.textContent).toContain('1 件等你拍板')
    lobbyHdr.unmount()

    // 3. BUG-113: a blank specialist explains itself with preset-shaped starters; the primary stays clean.
    const Hero = reg.get('conversation.hero.options:dsh-smart-assistant.hero-seat') as (props: { sessionId?: string }) => React.ReactElement
    const specialist = mount(React.createElement(Hero, { sessionId: 'sess-ext' }))
    expect(specialist.el.querySelector('[data-testid="dsha-specialist-onboarding"]')).not.toBeNull()
    expect(specialist.el.querySelector('[data-testid="dsha-specialist-intro"]')?.textContent).toContain('调研官')
    expect(specialist.el.querySelectorAll('[data-testid^="dsha-specialist-starter-"]').length).toBe(3)
    specialist.unmount()
    const lobbyHero = mount(React.createElement(Hero, { sessionId: 'sess-alpha' }))
    expect(lobbyHero.el.querySelector('[data-testid="dsha-specialist-onboarding"]')).toBeNull()
    lobbyHero.unmount()

    // 4. BUG-112: every memory line carries provenance plus 对/改/别记/为什么记这个.
    const Hub = reg.get(`main:${CABINET_MEMORY_PANEL_ID}`) as () => React.ReactElement
    const hub = mount(React.createElement(Hub))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const prov = hub.el.querySelector('[data-testid="dsha-memhub-user-prov-0"]')!
    expect(prov.textContent).toContain('主理人引申')
    expect(prov.textContent).not.toContain('适用范围：研发预算')
    await act(async () => { (hub.el.querySelector('[data-testid="dsha-memhub-user-why-0"]') as HTMLButtonElement).click() })
    const provDetail = hub.el.querySelector('[data-testid="dsha-memhub-user-prov-detail-0"]')?.textContent ?? ''
    expect(provDetail).toContain('原话：「研发是生力军」')
    expect(provDetail).toContain('适用范围：研发预算')
    expect(provDetail).toContain('置信 70%')
    expect(provDetail).toContain('复审 下季度预算复核时')
    await act(async () => { (hub.el.querySelector('[data-testid="dsha-memhub-user-forget-0"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(memoryActions.at(-1)).toMatchObject({ id: 'mp-1', action: 'revert' })

    // 5. BUG-114 & M1: overdue commitments moved from Memory Hub into Progress & Routines with postpone / restate / cancel.
    expect(hub.el.querySelector('[data-testid="dsha-memhub-overdue"]')).toBeNull()
    hub.unmount()
    registerRoutinesPanel(ctx, store)
    const RoutCm = reg.get(`main:${CABINET_ROUTINES_PANEL_ID}`) as () => React.ReactElement
    const routCm = mount(React.createElement(RoutCm))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(routCm.el.querySelector('[data-testid="dsha-routines-overdue"]')?.textContent).toContain('到期待复审（1）')
    await act(async () => { (routCm.el.querySelector('[data-testid="dsha-overdue-postpone-cm-1"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(commitmentCalls.at(-1)).toMatchObject({ action: 'postpone', id: 'cm-1', days: 1 })
    routCm.unmount()

    // 6. BUG-394: SourceLinkedReader shows seat-declared warning & trustReason even when verificationRows is empty.
    const emptyRowsNarrow = mount(React.createElement(SourceLinkedReader, {
      wide: false,
      reader: {
        title: 'Corrupt Verify',
        facts: [{ id: 'f1', text: '结论 A', active: true }],
        assumptions: [],
        recommendations: [],
        verificationRows: [],
        verificationTrust: 'seat-declared',
        verificationTrustReason: 'verify.json JSON 损坏或被截断，无法机械核验（已降级为席位自报）',
        scriptLines: [],
        sourceLines: [],
        onSelectFact: () => {},
      },
    }))
    expect(emptyRowsNarrow.el.querySelector('[data-testid="dsha-reader-trust-warn"]')?.textContent).toContain('损坏')
    const evTab = emptyRowsNarrow.el.querySelector('[data-testid="dsha-reader-tab-evidence"]') as HTMLButtonElement | null
    expect(evTab).not.toBeNull()
    await act(async () => { evTab!.click() })
    expect(emptyRowsNarrow.el.querySelector('[data-testid="dsha-reader-verification-head"]')?.textContent).toContain('损坏')
    emptyRowsNarrow.unmount()

    const emptyRowsWide = mount(React.createElement(SourceLinkedReader, {
      wide: true,
      reader: {
        title: 'Corrupt Verify Wide',
        facts: [],
        assumptions: [],
        recommendations: [],
        verificationRows: [],
        verificationTrust: 'seat-declared',
        verificationTrustReason: 'verify.json checks 字段格式非法，已降级为席位自报',
        scriptLines: [],
        sourceLines: [],
        onSelectFact: () => {},
      },
    }))
    expect(emptyRowsWide.el.querySelector('[data-testid="dsha-reader-verification-head"]')?.textContent).toContain('非法')
    emptyRowsWide.unmount()
  })

  it('/415: focuses primary over unbound blank restore race and routes openDirect via openSeatDirect for archived seat healing', async () => {
    let directCalls = 0
    const opened: string[] = []
    const store = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.seat-direct')) {
        directCalls += 1
        return Response.json({ ok: true, seatId: 'advisor-alpha', sessionId: 'sess-alpha-healed' })
      }
      return Response.json({
        ok: true,
        dataDir: '/dsh/cabinet',
        deskDir: '/dsh/desk',
        primarySeatId: 'advisor-alpha',
        manifest: {
          schemaVersion: 1,
          revision: 1,
          seats: [
            { id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '总管', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['advisor-beta'], authorizedDirs: [], currentSessionId: 'sess-alpha' },
            { id: 'advisor-beta', displayName: '财务与数据官', roleSummary: '核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], currentSessionId: 'sess-beta' },
          ],
        },
        conflicts: [],
        auditTail: [],
        deliverables: [],
        schedulesBySeat: {},
      })
    })
    await store.refresh()

    // BUG-397: unbound blank: true session from DSH restoreSelection must be overridden to primary; blank: false must NOT
    maybeFocusPrimaryOnDay0({
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-unbound-blank' }, openTab: () => {} },
      sessions: { list: { getSnapshot: () => ({ byId: { 'sess-unbound-blank': { blank: true } } }) } },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }, store)
    expect(opened).toEqual(['sess-alpha'])

    maybeFocusPrimaryOnDay0({
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-real-topic' }, openTab: () => {} },
      sessions: { list: { getSnapshot: () => ({ byId: { 'sess-real-topic': { blank: false } } }) } },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }, store)
    expect(opened).toEqual(['sess-alpha'])

    // The 450ms retry must keep the same known-session guard as the initial check. A bound blank
    // specialist is not a day0 unknown blank: restoring it must win over the primary redirect.
    let retryMounted: string | undefined
    let retryById: Record<string, { blank: boolean }> = {}
    const retryOpened: string[] = []
    let firstAttempt = true
    vi.useFakeTimers()
    try {
      const retryCtx: ClientContext = {
        root: {},
        effect: fn => fn(),
        layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
        sidebarRight: { mounted: { getSnapshot: () => retryMounted }, openTab: () => {} },
        sessions: { list: { getSnapshot: () => ({ byId: retryById }) } },
        uiWorkspace: {
          openSession: (sid) => {
            if (firstAttempt) {
              firstAttempt = false
              throw new Error('startup restore race')
            }
            retryOpened.push(sid)
          },
        },
      }
      maybeFocusPrimaryOnDay0(retryCtx, store)
      retryMounted = 'sess-beta'
      retryById = { 'sess-beta': { blank: true } }
      vi.advanceTimersByTime(450)
      expect(retryOpened).toEqual([])

      retryMounted = 'sess-unbound-blank'
      retryById = { 'sess-unbound-blank': { blank: true } }
      firstAttempt = true
      maybeFocusPrimaryOnDay0(retryCtx, store)
      vi.advanceTimersByTime(450)
      expect(retryOpened).toEqual(['sess-alpha'])
    } finally {
      vi.useRealTimers()
    }

    // BUG-415: clicking openDirect when seat.currentSessionId is set still invokes store.openSeatDirect to self-heal if archived
    const Panel = createCabinetPanel({
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }, store)
    const m = mount(React.createElement(Panel))
    await act(async () => {
      (m.el.querySelector('[data-testid="dsha-seat-open-advisor-alpha"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(directCalls).toBe(1)
    expect(opened.at(-1)).toBe('sess-alpha-healed')
    m.unmount()
  })

  it('inline memory editing has explicit save/cancel and guards a dirty row switch', async () => {
    let user = '# Principal\n- 偏好 A\n- 偏好 B\n'
    const saved: Array<{ readonly key: string; readonly content: string }> = []
    const store = new CabinetClientStore(async (input, init) => {
      const url = input
      const method = init?.method ?? 'GET'
      if (url.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(`http://x/${url}`).searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: key === 'USER.md' ? user : '' })
      }
      if (url === 'api/cabinet.file' && method === 'POST') {
        const body = parseBodyJson(init) as { key: string; content: string }
        saved.push(body)
        if (body.key === 'USER.md') user = body.content
        return Response.json({ ok: true })
      }
      if (url === 'api/cabinet.memory-item' && method === 'POST') {
        const b = parseBodyJson(init) as { action: string; targetFile: string; targetLine?: string; bullet?: string }
        if (b.action === 'edit' && b.targetFile === 'USER.md' && b.targetLine != null && b.bullet != null) {
          const next = `- ${b.bullet.replace(/^\s*[-*•]\s+/u, '')}`
          user = user.replace(b.targetLine, next)
          saved.push({ key: b.targetFile, content: user })
        }
        return Response.json({ ok: true, key: b.targetFile, content: user, sha256: 'sha-u2' })
      }
      return Response.json({
        ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk', primarySeatId: 'advisor-alpha',
        manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: [{ id: 'advisor-alpha', displayName: '私人主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '首', color: '#2563eb', primary: true, currentSessionId: 'sess-alpha' }] },
        conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, activeDispatches: [], memoryProposals: [], inboxArrivals: [],
      })
    })
    await store.refresh()
    const reg = new Map<string, (props: never) => unknown>()
    const ctx: ClientContext = {
      root: {}, effect: (fn: () => () => void) => fn(),
      slots: {
        inject: (_name: string, fn: () => unknown) => fn(),
        register: (decl: { name: string; [key: string]: unknown }, comp: (props: never) => unknown) => {
          reg.set(slotKey(decl, 'single'), comp)
          return () => {}
        },
      },
      uiWorkspace: { openSession: () => {} },
    }
    registerMemoryHubPanel(ctx, store)
    const Hub = reg.get(`main:${CABINET_MEMORY_PANEL_ID}`)! as () => React.ReactElement
    const m = mount(React.createElement(Hub))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(m.el.querySelector('[data-testid="dsha-memhub-user-edit-1"]')).not.toBeNull()

    await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-user-edit-1"]') as HTMLButtonElement).click() })
    const textarea = m.el.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea).not.toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-memhub-user-inline-save"]')).not.toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-memhub-user-inline-cancel"]')).not.toBeNull()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '- 偏好 A（改）')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect((m.el.querySelector('[data-testid="dsha-memhub-user-inline-save"]') as HTMLButtonElement).disabled).toBe(false)

    // Switching to row 2 while dirty must ask before discarding; the draft stays visible meanwhile.
    await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-user-edit-2"]') as HTMLButtonElement).click() })
    const discard = m.el.querySelector('[data-testid="dsha-memhub-user-inline-discard"]') as HTMLButtonElement
    expect(discard).not.toBeNull()
    expect((m.el.querySelector('textarea') as HTMLTextAreaElement).value).toContain('偏好 A（改）')
    await act(async () => { discard.click() })
    expect((m.el.querySelector('textarea') as HTMLTextAreaElement).value).toContain('偏好 B')
    expect(saved).toHaveLength(0)

    // Explicit save still persists the row through the file API.
    await act(async () => {
      const ta = m.el.querySelector('textarea') as HTMLTextAreaElement
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, '- 偏好 B（改）')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-memhub-user-inline-save"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(saved).toHaveLength(1)
    expect(saved[0]?.content).toContain('偏好 B（改）')
    m.unmount()
  })

  it('provideOptionalService keeps an ordered stack so out-of-order disposal restores the prior provider', () => {
    const rootCtx = { root: {} }
    const svcA = { id: 'a' }
    const svcB = { id: 'b' }
    let notifications = 0
    const stopSub = subscribeOptionalServices(rootCtx, () => { notifications += 1 })
    const disposeA = provideOptionalService(rootCtx, 'remote.userQuestions', svcA)
    const disposeB = provideOptionalService(rootCtx, 'remote.userQuestions', svcB)
    expect(readOptionalService(rootCtx, 'remote.userQuestions')).toBe(svcB)

    // Removing the overriding top provider restores svcA and notifies subscribers.
    disposeB()
    expect(readOptionalService(rootCtx, 'remote.userQuestions')).toBe(svcA)
    expect(notifications).toBe(3)

    // Calling an already-disposed handle is a no-op; disposing A clears the slot.
    disposeB()
    expect(readOptionalService(rootCtx, 'remote.userQuestions')).toBe(svcA)
    disposeA()
    expect(readOptionalService(rootCtx, 'remote.userQuestions')).toBeUndefined()
    stopSub()
  })

  it('P4 thin UI: seat drawer submits routing/skills/capabilities/authorizedDir classification, displays knowledge counts, and Routines panel supports inline create & delete', async () => {
    const seatPosts: Array<Record<string, unknown>> = []
    const routinePosts: Array<Record<string, unknown>> = []
    let routines: Array<Record<string, unknown>> = [
      { id: 'morning-brief', title: '每日晨间简报', seatId: 'chief', trigger: 'manual', prompt: '汇总今日待办', enabled: false },
    ]
    const customFetch: FetchLike = async (url, init) => {
      if (url.endsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/desk',
          primarySeatId: 'chief',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [
              {
                id: 'chief',
                displayName: '私人主理人',
                roleSummary: '默认前台',
                preset: 'cabinet-general',
                clearance: 'confidential',
                primary: true,
                canDispatch: true,
                canConsult: ['finance'],
                authorizedDirs: [],
                skills: ['decision-routing'],
                capabilities: { tools: { fsMode: 'read-write' }, skills: { mode: 'all' }, modelProfile: { reasoningEffort: 'low' } },
                routing: { whenToConsult: '日常统筹' },
                badge: '首',
                color: '#2563eb',
                currentSessionId: 'sess-chief',
              },
              {
                id: 'finance',
                displayName: '财务与数据官',
                roleSummary: '财务测算',
                preset: 'cabinet-sealed',
                clearance: 'confidential',
                canDispatch: false,
                canConsult: [],
                authorizedDirs: [],
                skills: ['project-economics'],
                capabilities: { tools: { fsMode: 'read-write', calc: true }, skills: { mode: 'scoped' }, modelProfile: { reasoningEffort: 'high' } },
                routing: { whenToConsult: '利润与现金流核算' },
                badge: '财',
                color: '#d97706',
                currentSessionId: 'sess-fin',
              },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          knowledgeBySeat: {
            chief: [{ id: 'cabinet-handbook', title: '协同规范', description: '', scope: 'shared', path: 'shared/knowledge', rootPath: '/tmp/cab/shared/knowledge', classification: 'internal', trust: 'curated', readOnly: true, docCount: 1, source: 'discovered' }],
            finance: [
              { id: 'cabinet-handbook', title: '协同规范', description: '', scope: 'shared', path: 'shared/knowledge', rootPath: '/tmp/cab/shared/knowledge', classification: 'internal', trust: 'curated', readOnly: true, docCount: 1, source: 'discovered' },
              { id: 'finance-standards', title: '财务核算口径', description: '', scope: 'seat', path: 'advisors/finance/knowledge', rootPath: '/tmp/cab/advisors/finance/knowledge', classification: 'confidential', trust: 'curated', readOnly: true, docCount: 1, source: 'discovered' },
            ],
          },
          routines,
        })
      }
      if (url.endsWith('api/cabinet.seat')) {
        seatPosts.push(parseBodyJson(init))
        return Response.json({ ok: true })
      }
      if (url.endsWith('api/cabinet.routine')) {
        const body = parseBodyJson(init)
        routinePosts.push(body)
        if (body.action === 'create') {
          const r = body.routine as Record<string, unknown>
          routines = [...routines, r]
          return Response.json({ ok: true, routine: r, routines })
        }
        if (body.action === 'delete') {
          routines = routines.filter(r => r.id !== body.id)
          return Response.json({ ok: true, deletedId: body.id, routines })
        }
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(customFetch)
    const registered = new Map<string, SlotComponent>()
    const ctx: ClientContext = {
      root: {},
      locale: { register: () => () => {}, getSnapshot: () => ({ active: 'zh' }), subscribe: () => () => {} },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }), subscribe: () => () => {} }, selectPanel: () => {} },
      effect: (install) => { install() },
      slots: { inject: (_n, c) => c(), register: (d, c) => { registered.set(slotKey(d), c); return () => {} } },
    }
    registerCabinetPanel(ctx, store)
    const { registerRoutinesPanel, CABINET_ROUTINES_PANEL_ID } = await import('../../packages/dsh-smart-assistant/src/client/panels/routines-panel')
    registerRoutinesPanel(ctx, store)

    const CabPanel = registered.get(`main:${CABINET_PANEL_ID}`)! as React.ComponentType
    const mCab = mount(React.createElement(CabPanel))
    await act(async () => { await store.refresh() })

    // Seat cards display resolved knowledge collection counts
    expect(mCab.el.querySelector('[data-testid="dsha-seat-card-finance"]')?.textContent).toContain('2 知识库')
    expect(mCab.el.querySelector('[data-testid="dsha-seat-card-chief"]')?.textContent).toContain('1 知识库')

    // Open finance edit form, verify loaded capabilities/routing/knowledge tags, switch fsMode -> read-only, submit
    await act(async () => { (mCab.el.querySelector('[data-testid="dsha-seat-more-finance"] button') as HTMLButtonElement).click(); await Promise.resolve() })
    const editBtn = [...mCab.el.querySelectorAll('[data-testid="dsha-seat-card-finance"] [role="menuitem"]')].find(b => b.textContent?.includes('编辑席位')) as HTMLButtonElement
    await act(async () => { editBtn.click(); await Promise.resolve() })
    const formEl = mCab.el.querySelector('[data-testid="dsha-seat-form"]')!
    expect(formEl.textContent).toContain('财务核算口径')
    const selects = [...formEl.querySelectorAll('select')] as HTMLSelectElement[]
    const fsSelect = selects.find(s => [...s.options].some(o => o.value === 'read-only'))!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(fsSelect, 'read-only')
      fsSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => { (mCab.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(seatPosts).toHaveLength(1)
    expect((seatPosts[0]!.capabilities as { tools?: { fsMode?: string } })?.tools?.fsMode).toBe('read-only')
    expect((seatPosts[0]!.routing as { whenToConsult?: string })?.whenToConsult).toBe('利润与现金流核算')
    mCab.unmount()

    // Routines panel inline create + delete dual-oracle check
    const RoutPanel = registered.get(`main:${CABINET_ROUTINES_PANEL_ID}`)! as React.ComponentType
    const mRout = mount(React.createElement(RoutPanel))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const rIdIn = mRout.el.querySelector('[data-testid="dsha-routine-id"]') as HTMLInputElement
    const rTitleIn = mRout.el.querySelector('[data-testid="dsha-routine-title"]') as HTMLInputElement
    const rPromptIn = mRout.el.querySelector('[data-testid="dsha-routine-prompt"]') as HTMLInputElement
    await act(async () => {
      const setIn = (el: HTMLInputElement, val: string) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, val)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
      setIn(rIdIn, 'weekly-risk')
      setIn(rTitleIn, '周度风控复盘')
      setIn(rPromptIn, '复盘本周高风险合同条款。')
    })
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(routinePosts.some(p => p.action === 'create' && (p.routine as { id?: string })?.id === 'weekly-risk')).toBe(true)
    expect(mRout.el.querySelector('[data-testid="dsha-routine-card-weekly-risk"]')).not.toBeNull()

    // BUG-474: deleting a routine requires explicit modal confirmation; cancel keeps it intact
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-del-weekly-risk"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(routinePosts.some(p => p.action === 'delete' && p.id === 'weekly-risk')).toBe(false)
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-del-cancel"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(mRout.el.querySelector('[data-testid="dsha-routine-card-weekly-risk"]')).not.toBeNull()

    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-del-weekly-risk"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-del-confirm"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(routinePosts.some(p => p.action === 'delete' && p.id === 'weekly-risk')).toBe(true)
    expect(mRout.el.querySelector('[data-testid="dsha-routine-card-weekly-risk"]')).toBeNull()
    mRout.unmount()
  })

  it('MemoryHubPanel provides a one-click Forget button on manually-added entries without provenance proposals', async () => {
    let userMd = '# 我的画像\n- 手动输入的临时偏好\n- 长期保留偏好\n'
    const saves: Array<{ key: string; content: string }> = []
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.file') && (!init?.method || init.method === 'GET')) {
        const key = new URL(url, 'http://localhost').searchParams.get('key')
        return Response.json({ ok: true, key, content: key === 'USER.md' ? userMd : '', sha256: 'sha-470' })
      }
      if (url === 'api/cabinet.file' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { key: string; content: string }
        saves.push(body)
        if (body.key === 'USER.md') userMd = body.content
        return Response.json({ ok: true })
      }
      if (url === 'api/cabinet.memory-item' && init?.method === 'POST') {
        const b = parseBodyJson(init) as { action: string; targetFile: string; targetLine?: string }
        if (b.action === 'delete' && b.targetFile === 'USER.md' && b.targetLine != null) {
          userMd = userMd.split('\n').filter(l => l.trim() !== b.targetLine).join('\n')
          saves.push({ key: b.targetFile, content: userMd })
        }
        return Response.json({ ok: true, key: b.targetFile, content: userMd, sha256: 'sha-470-2' })
      }
      return Response.json({
        ok: true, dataDir: '/tmp/c', deskDir: '/tmp/d', primarySeatId: 'chief',
        manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/d', seats: [{ id: 'chief', displayName: '主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'internal', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '主', color: '#0f766e', primary: true, currentSessionId: 'sess-1' }] },
        conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, memoryProposals: [], memoryProposalHistory: [], routines: [],
      })
    })
    await store.refresh()
    const { createMemoryHubPanel } = await import('../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel')
    const Hub = createMemoryHubPanel({ root: {}, effect: fn => fn() }, store)
    const m = mount(React.createElement(Hub))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const forgetBtn = m.el.querySelector('[data-testid="dsha-memhub-user-forget-1"]') as HTMLButtonElement | null
    expect(forgetBtn).not.toBeNull()
    expect(forgetBtn?.textContent).toBe('忘掉')
    await act(async () => { forgetBtn!.click(); await Promise.resolve(); await Promise.resolve() })
    expect(saves).toHaveLength(1)
    expect(saves[0]?.key).toBe('USER.md')
    expect(saves[0]?.content).not.toContain('手动输入的临时偏好')
    expect(saves[0]?.content).toContain('长期保留偏好')
    m.unmount()
  })

  it('S4: shows read-only activePack in CabinetPanel and renders optional seat.starters with full built-in fallback', async () => {
    const baseState = {
      ok: true,
      dataDir: '/tmp/cab',
      deskDir: '/tmp/cab/desk',
      primarySeatId: 'lead',
      manifest: {
        schemaVersion: 1,
        revision: 1,
        activePack: 'legal-ops',
        deskDir: '/tmp/cab/desk',
        seats: [
          {
            id: 'lead',
            displayName: '主理协调人',
            roleSummary: '统筹',
            preset: 'cabinet-general',
            clearance: 'confidential',
            primary: true,
            canDispatch: true,
            canConsult: ['specialist-custom', 'specialist-default'],
            authorizedDirs: [],
            skills: [],
            badge: '主',
            color: '#2563eb',
            currentSessionId: 'sess-lead',
            starters: [
              { kicker: '定制首卡', title: '法务审核', detail: '快速发起条款审核', prompt: '请审核采购合同：', autoSend: false, deep: true },
              { kicker: '快送卡片', title: '状态巡检', detail: '立即发送例行巡检', prompt: '/routine', autoSend: true },
            ],
          },
          {
            id: 'specialist-custom',
            displayName: '合规官',
            roleSummary: '合规审查',
            preset: 'cabinet-sealed',
            clearance: 'confidential',
            canDispatch: false,
            canConsult: [],
            authorizedDirs: [],
            skills: [],
            badge: '合',
            color: '#0f766e',
            currentSessionId: 'sess-spec-custom',
            starters: [
              { kicker: '专席首卡', title: '审计清单', detail: '按清单核对证据链', prompt: '请核对这组合规证据：' },
            ],
          },
          {
            id: 'specialist-default',
            displayName: '默认调研员',
            roleSummary: '外部调研',
            preset: 'cabinet-external',
            clearance: 'internal',
            canDispatch: false,
            canConsult: [],
            authorizedDirs: [],
            skills: [],
            badge: '研',
            color: '#0369a1',
            currentSessionId: 'sess-spec-default',
          },
        ],
      },
      conflicts: [],
      auditTail: [],
      deliverables: [],
      schedulesBySeat: {},
      seatBlankById: { lead: true, 'specialist-custom': true, 'specialist-default': true },
      activeDispatches: [],
      inboxArrivals: [],
      memoryProposals: [],
    }
    const store = new CabinetClientStore(async (url) => {
      if (url.startsWith('api/cabinet.state')) return Response.json(baseState)
      return Response.json({ ok: true })
    })
    await store.refresh()

    const reg = new Map<string, SlotComponent>()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      slots: { inject: (_n, c) => c(), register: (d, c) => { reg.set(slotKey(d), c); return () => {} } },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-lead' }, openTab: () => {} },
    }
    registerSidebarSlots(ctx, store)
    registerCabinetPanel(ctx, store)

    const Panel = reg.get(`main:${CABINET_PANEL_ID}`)!
    const mPanel = mount(React.createElement(Panel as () => React.ReactElement))
    expect(mPanel.el.querySelector('[data-testid="dsha-active-pack"]')?.textContent).toContain('已启用蓝图')
    expect(mPanel.el.querySelector('[data-testid="dsha-active-pack"]')?.textContent).not.toContain('legal-ops')
    mPanel.unmount()

    const Hero = reg.get('conversation.hero.options:dsh-smart-assistant.hero-seat')! as (p: {
      sessionId?: string
      useInput?: <T>(sel: (s: { readonly draft: string }) => T) => T
      inputActions?: { setDraft?: (text: string) => void; submit?: () => void }
    }) => React.ReactElement
    const drafted: string[] = []
    let currentDraft = ''
    let submits = 0

    // Primary renders custom starters
    const mPrimary = mount(React.createElement(Hero, {
      sessionId: 'sess-lead',
      useInput: sel => sel({ draft: currentDraft }),
      inputActions: { setDraft: (text) => { currentDraft = text; drafted.push(text) }, submit: () => { submits += 1 } },
    }))
    expect(mPrimary.el.querySelectorAll('[data-dsha-hero-starter]')).toHaveLength(2)
    expect(mPrimary.el.querySelector('[data-testid="dsha-hero-starter-0"]')?.textContent).toContain('法务审核')
    await act(async () => {
      (mPrimary.el.querySelector('[data-testid="dsha-hero-starter-0"]') as HTMLButtonElement).click()
      await Promise.resolve()
    })
    expect(drafted.at(-1)).toBe('请审核采购合同：')
    expect(submits).toBe(0)
    await act(async () => {
      (mPrimary.el.querySelector('[data-testid="dsha-hero-starter-1"]') as HTMLButtonElement).click()
      await Promise.resolve()
    })
    expect(drafted.at(-1)).toBe('/routine')
    expect(submits).toBe(1)
    mPrimary.unmount()

    // Specialist with custom starters renders custom card
    const mSpecCustom = mount(React.createElement(Hero, {
      sessionId: 'sess-spec-custom',
      useInput: sel => sel({ draft: '' }),
      inputActions: { setDraft: (text) => { drafted.push(text) } },
    }))
    expect(mSpecCustom.el.querySelector('[data-testid="dsha-specialist-starter-0"]')?.textContent).toContain('审计清单')
    expect(mSpecCustom.el.querySelector('[data-testid="dsha-specialist-starter-1"]')).toBeNull()
    mSpecCustom.unmount()

    // Specialist without declared starters falls back cleanly to built-in SPECIALIST_STARTERS for cabinet-external
    const mSpecDefault = mount(React.createElement(Hero, { sessionId: 'sess-spec-default' }))
    expect(mSpecDefault.el.querySelector('[data-testid="dsha-specialist-starter-0"]')?.textContent).toContain('公开调研')
    expect(mSpecDefault.el.querySelector('[data-testid="dsha-specialist-starter-2"]')?.textContent).toContain('事实核对')
    mSpecDefault.unmount()
  })

  it('Seat Editor clamps incompatible tier capabilities (`calc`, `sessionRecall`, tier-specific `disableNativeTools`) on preset switch', async () => {
    resetCabinetPanelDrafts()
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> | undefined }> = []
    const fetchFn: FetchLike = async (input, init) => {
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined
      calls.push({ url: input, method, body })
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [
              {
                id: 'chief',
                primary: true,
                displayName: 'Chief',
                roleSummary: 'Primary',
                preset: 'cabinet-general',
                clearance: 'confidential',
                canDispatch: true,
                canConsult: [],
                authorizedDirs: [],
                skills: [],
                badge: 'C',
                color: '#0f766e',
              },
              {
                id: 'finance',
                displayName: 'Finance',
                roleSummary: 'Offline calc',
                preset: 'cabinet-sealed',
                clearance: 'confidential',
                canDispatch: false,
                canConsult: [],
                authorizedDirs: [],
                skills: [],
                badge: 'F',
                color: '#d97706',
                capabilities: { tools: { calc: true, fsMode: 'read-write', disableNativeTools: ['read'] } },
              },
              {
                id: 'secretary',
                displayName: 'Secretary',
                roleSummary: 'Follow-ups',
                preset: 'cabinet-general',
                clearance: 'internal',
                canDispatch: false,
                canConsult: [],
                authorizedDirs: [],
                skills: [],
                badge: 'S',
                color: '#2563eb',
                capabilities: { tools: { sessionRecall: true, fsMode: 'read-write', disableNativeTools: ['ask_user_question', 'read'] } },
              },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
        })
      }
      if (input.startsWith('api/cabinet.seat')) return Response.json({ ok: true, rotated: true })
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const reg = new Map<string, () => React.ReactElement>()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => {
          reg.set(slotKey(decl), comp as () => React.ReactElement)
          return () => {}
        },
      },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }), subscribe: () => () => {} },
        selectPanel: () => {},
      },
    }
    registerCabinetPanel(ctx, store)
    const Panel = reg.get(`main:${CABINET_PANEL_ID}`)!
    const m = mount(React.createElement(Panel))

    // 1. finance (cabinet-sealed with calc: true) switched to cabinet-external drops `calc` while keeping `read` in disableNativeTools
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-more-finance"] button') as HTMLButtonElement).click(); await Promise.resolve() })
    const editFin = [...m.el.querySelectorAll('[data-testid="dsha-seat-card-finance"] [role="menuitem"]')].find(b => b.textContent?.includes('编辑')) as HTMLButtonElement
    await act(async () => { editFin.click(); await Promise.resolve() })
    const presetFin = m.el.querySelector('[data-testid="dsha-seat-preset"]') as HTMLSelectElement
    await act(async () => {
      setNativeControlValue(presetFin, 'cabinet-external')
      presetFin.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const finSave = calls.filter(c => c.url.startsWith('api/cabinet.seat')).at(-1)?.body as {
      preset?: string
      capabilities?: { tools?: { calc?: boolean; disableNativeTools?: string[] } }
    }
    expect(finSave.preset).toBe('cabinet-external')
    expect(finSave.capabilities?.tools?.calc).toBeUndefined()
    expect(finSave.capabilities?.tools?.disableNativeTools).toEqual(['read'])

    // 2. secretary (cabinet-general with sessionRecall: true & ask_user_question disabled) switched to cabinet-sealed drops both
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-more-secretary"] button') as HTMLButtonElement).click(); await Promise.resolve() })
    const editSec = [...m.el.querySelectorAll('[data-testid="dsha-seat-card-secretary"] [role="menuitem"]')].find(b => b.textContent?.includes('编辑')) as HTMLButtonElement
    await act(async () => { editSec.click(); await Promise.resolve() })
    const presetSec = m.el.querySelector('[data-testid="dsha-seat-preset"]') as HTMLSelectElement
    await act(async () => {
      setNativeControlValue(presetSec, 'cabinet-sealed')
      presetSec.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const secSave = calls.filter(c => c.url.startsWith('api/cabinet.seat')).at(-1)?.body as {
      preset?: string
      capabilities?: { tools?: { sessionRecall?: boolean; disableNativeTools?: string[] } }
    }
    expect(secSave.preset).toBe('cabinet-sealed')
    expect(secSave.capabilities?.tools?.sessionRecall).toBeUndefined()
    // BUG-659: which `disableNativeTools` entries a tier inherits is the SERVER's single source of
    // truth (`restrictableNativeToolsForPreset`); the client forwards what the principal declared and
    // the server converges it on the tier switch, so `ask_user_question` is no longer dropped here.
    expect(secSave.capabilities?.tools?.disableNativeTools).toEqual(['ask_user_question', 'read'])
    m.unmount()
  })

  it('clears a seat validation notice on cancel and does not leak it into the next add form', async () => {
    const { fetchFn } = makeMockFetch()
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: install => install(),
      slots: { inject: (_name, contribute) => contribute(), register: () => () => {} },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }), subscribe: () => () => {} },
        selectPanel: () => {},
      },
      uiWorkspace: { openSession: () => {} },
    }
    const Panel = createCabinetPanel(ctx, store)
    const m = mount(React.createElement(Panel))
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })

    const setField = async (testId: string, value: string): Promise<void> => {
      const input = m.el.querySelector(`[data-testid="${testId}"]`) as HTMLInputElement
      await act(async () => {
        setNativeControlValue(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await setField('dsha-seat-display-name', '法务顾问')
    await setField('dsha-seat-role-summary', '合同审查')
    await setField('dsha-seat-dir-path', 'relative/bad/path')
    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('授权目录须为绝对路径')

    const cancel = [...m.el.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(b => b.textContent === '取消') as HTMLButtonElement
    await act(async () => { cancel.click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')).toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()

    await act(async () => { (m.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-seat-form"]')).not.toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-cab-notice"]')).toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-seat-dir-path"]')?.getAttribute('aria-invalid')).not.toBe('true')
    m.unmount()
  })
})
