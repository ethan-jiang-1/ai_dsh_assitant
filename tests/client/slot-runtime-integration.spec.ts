// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import * as React from 'react'
import * as ReactDom from 'react-dom'
import * as ReactDomClient from 'react-dom/client'
import * as ReactJsxRuntime from 'react/jsx-runtime'
import { fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Cordis from '@deepseek-ai/cordis'
import type { Plugin } from '@deepseek-ai/cordis'
import * as DshClientStore from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SessionId } from '@deepseek-ai/dsh-session'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import * as DshPrimitives from '@deepseek-ai/dsh-client-ui-primitives/client'
import * as DshSlots from '@deepseek-ai/dsh-client-ui-slots'
import { ok, openStream, RemoteMock } from '@deepseek-ai/dsh-remote-mock'
import * as Zod from 'zod'
import { CABINET_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { CABINET_READER_ID } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'
import { CABINET_ROUTINES_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'
import { createDshClientContractKit } from './helpers/dsh-client-contract-harness'

const CLIENT_BUNDLE_PATH = join(process.cwd(), 'packages', 'dsh-smart-assistant', 'lib', 'client', 'index.js')

const BUILT_PLATFORM_MODULES: Readonly<Record<string, unknown>> = {
  react: React,
  'react/jsx-runtime': ReactJsxRuntime,
  'react-dom': ReactDom,
  'react-dom/client': ReactDomClient,
  '@deepseek-ai/cordis': Cordis,
  zod: Zod,
  '@tanstack/react-virtual': {},
  '@deepseek-ai/dsh-client-store': DshClientStore,
  '@deepseek-ai/dsh-client-ui-slots': DshSlots,
  '@deepseek-ai/dsh-client-ui-primitives/client': DshPrimitives,
  '@deepseek-ai/dsh-client-ui-dockkit': {},
}

interface ClientPluginExport {
  readonly inject: readonly string[]
  readonly apply: (ctx: unknown) => void
}

function loadBuiltClientPlugin(): ClientPluginExport {
  const code = readFileSync(CLIENT_BUNDLE_PATH, 'utf8')
  const g = globalThis as { __ModuleLoader__?: unknown }
  const prevLoader = g.__ModuleLoader__
  let loaded: { readonly id: string; readonly factory: (require: (spec: string) => unknown) => ClientPluginExport } | undefined

  g.__ModuleLoader__ = {
    load(reg: { readonly id: string; readonly factory: (require: (spec: string) => unknown) => ClientPluginExport }) {
      loaded = reg
    },
  }
  try {
    vm.runInThisContext(code)
  } finally {
    if (prevLoader === undefined) Reflect.deleteProperty(g, '__ModuleLoader__')
    else g.__ModuleLoader__ = prevLoader
  }
  if (loaded === undefined || loaded.id !== 'dsh-smart-assistant') {
    throw new Error('failed to load dsh-smart-assistant classic client bundle via __ModuleLoader__')
  }
  return loaded.factory((spec: string) => {
    if (Object.hasOwn(BUILT_PLATFORM_MODULES, spec)) return BUILT_PLATFORM_MODULES[spec]
    throw new Error(`unexpected client bundle require(${spec})`)
  })
}

function makeCabinetStateFixture(enabledRoutine = true) {
  return {
    ok: true,
    dataDir: '/runtime/cabinet',
    deskDir: '/runtime/cabinet/desk',
    manifest: {
      schemaVersion: 1,
      revision: 2,
      deskDir: '/runtime/cabinet/desk',
      seats: [
        {
          id: 'chief',
          displayName: '私人主理人',
          roleSummary: '统筹协调与多事项专事派发',
          preset: 'cabinet-general',
          clearance: 'confidential',
          primary: true,
          canDispatch: true,
          canConsult: ['research', 'finance'],
          authorizedDirs: [],
          skills: ['decision-routing'],
          currentSessionId: 'sess-chief-1',
        },
        {
          id: 'finance',
          displayName: '财务与数据官',
          roleSummary: '离线核算与确定性算术校验',
          preset: 'cabinet-sealed',
          clearance: 'confidential',
          canDispatch: false,
          canConsult: [],
          authorizedDirs: [],
          skills: ['project-economics'],
          currentSessionId: 'sess-finance-1',
        },
      ],
    },
    matters: [
      {
        matterId: 'mtr-slot-01',
        title: 'Q4 经营复核',
        summary: '独立专事线程运行中',
        originSessionId: 'sess-chief-1',
        sessionId: 'sess-matter-01',
        status: 'active',
        createdAt: '2026-11-29T00:00:00.000Z',
        updatedAt: '2026-11-29T00:00:00.000Z',
        linkedDispatchIds: [],
        deliverableDirs: [],
      },
    ],
    routines: [
      {
        id: 'rt-morning',
        title: '每日晨报',
        description: '汇聚待办与提醒',
        trigger: 'schedule',
        triggerLabel: '每天 08:30',
        schedule: { kind: 'daily', time: '08:30:00', timeZone: 'Asia/Shanghai' },
        seatId: 'chief',
        prompt: '生成今日晨报',
        enabled: enabledRoutine,
      },
    ],
    dispatches: [],
    activeDispatches: [],
    deliverables: [],
    proposals: [],
    memoryProposals: [],
    conflicts: [],
    auditTail: [],
    schedulesBySeat: {},
    seatBlankById: { chief: false, finance: true },
  }
}

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  await Promise.all(runtimes.splice(0).map(r => r.dispose()))
  document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"]').forEach((el) => { el.remove() })
})

describe('DSH SlotTestRuntime + RemoteMock client integration (AC-05)', () => {
  it('mounts the built client plugin into production SlotRegistry, renders slots, and disposes cleanly for HMR safety', async () => {
    let routineEnabled = true
    const fetchCalls: Array<{ url: string; method: string; body?: string }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : undefined
      fetchCalls.push({ url, method, ...(body === undefined ? {} : { body }) })
      if (url.endsWith('api/cabinet.routine') && method === 'POST') {
        const parsed = JSON.parse(body ?? '{}') as { action?: string; enabled?: boolean; id?: string }
        if (parsed.action === 'toggle') routineEnabled = parsed.enabled === true
        return new Response(JSON.stringify({
          ok: true,
          routine: { ...makeCabinetStateFixture(routineEnabled).routines[0], enabled: routineEnabled },
          routines: makeCabinetStateFixture(routineEnabled).routines,
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify(makeCabinetStateFixture(routineEnabled)), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }))

    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)

    const disposers = { rightTab: 0, locale: 0, theme: 0 }
    const openedSessions: string[] = []
    const selectedPanels: Array<string | null> = []

    runtime.ctx.provide('sidebarRightTabs' as never, {
      register: () => () => { disposers.rightTab += 1 },
    } as never)
    runtime.ctx.provide('sidebarRight' as never, {
      mounted: createSnapshotStore<string | undefined>(undefined),
      openTab: () => {},
      openResource: () => {},
    } as never)
    runtime.ctx.provide('uiWorkspace' as never, {
      openSession: (sid: string) => { openedSessions.push(sid) },
    } as never)
    runtime.ctx.provide('layout' as never, {
      panelInfo: runtime.panelInfo,
      selectPanel: (panelId: string | null) => {
        selectedPanels.push(panelId)
        runtime.panelInfo.set({ activePanelId: panelId as never })
      },
    } as never)
    runtime.ctx.provide('locale' as never, {
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => { disposers.locale += 1 },
    } as never)
    runtime.ctx.provide('theme' as never, {
      overrideTokens: () => () => { disposers.theme += 1 },
    } as never)

    await runtime.declare({
      'sidebar.brand.mark': { kind: 'single', scope: 'root' },
      'sidebar.brand.name': { kind: 'single', scope: 'root' },
      'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
      'sidebar.workspaces': { kind: 'single', scope: 'root' },
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'sidebar.panellist': { kind: 'list', scope: 'root' },
      main: { kind: 'keyed', scope: 'root' },
      'conversation.input.dock': { kind: 'list', scope: 'root' },
      'conversation.chat.turnTail': { kind: 'list', scope: 'session' },
      'conversation.composer': { kind: 'chain', scope: 'session' },
      'deliverables.file.actions': { kind: 'list', scope: 'session' },
      'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' },
    } as never)

    // Register a native WorkspaceBrowser stand-in at priority 0 so we prove our priority -10 Action Board
    // shadows it while mounted and cleanly falls back to it on HMR dispose!
    const disposeNativeWorkspace = runtime.slots.register(
      { name: 'sidebar.workspaces' } as never,
      (() => React.createElement('div', { 'data-testid': 'native-workspace-fallback' }, 'Native WorkspaceBrowser')) as never,
    )

    const builtPlugin = loadBuiltClientPlugin()
    expect(Object.keys(builtPlugin).sort()).toEqual(['apply', 'inject'])
    expect([...builtPlugin.inject]).toEqual(['slots', 'sidebarRightTabs', 'sidebarRight', 'uiWorkspace', 'layout', 'locale', 'theme'])
    const initialCssTags = [...document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"][data-plugin-css]')]
    expect(initialCssTags.length).toBe(7)
    const pluginDef = { inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin

    // Mount generation 1
    const handle1 = await runtime.mount(pluginDef)
    expect(document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')).not.toBeNull()

    // Real SlotRegistry renders brand, hero brand, shadowed Action Board (priority -10), footer utils, main panels,
    // and right-sidebar reader
    const brandSlot = runtime.renderSlot('sidebar.brand.name' as never, {})
    expect(brandSlot.container.textContent?.length).toBeGreaterThan(0)
    const heroSlot = runtime.renderSlot('conversation.hero.brand.mark' as never, { size: 34 })
    expect(heroSlot.container.querySelector('[data-testid="dsha-hero-brand-mark"]')).not.toBeNull()
    expect(heroSlot.container.querySelector('[data-testid="dsha-hero-brand-name"]')?.textContent).toBe('私人幕僚台')

    const boardSlot = runtime.renderSlot('sidebar.workspaces' as never, { wide: true })
    await waitFor(() => {
      expect(boardSlot.container.querySelector('[data-testid="dsha-action-board"]')).not.toBeNull()
      expect(boardSlot.container.querySelector('[data-testid="dsha-home-anchor"]')?.textContent).toContain('私人主理人')
      expect(boardSlot.container.querySelector('[data-testid="dsha-board-item-mtr-slot-01"]')?.textContent).toContain('Q4 经营复核')
    })

    const footerSlot = runtime.renderSlot('sidebar.footer.action' as never, { wide: true })
    expect(footerSlot.container.querySelector('[data-testid="dsha-footer-memory"]')?.getAttribute('aria-label')).toContain('记忆')
    expect(footerSlot.container.querySelector('[data-testid="dsha-footer-routines"]')?.getAttribute('aria-label')).toContain('例行事务')
    expect(footerSlot.container.querySelector('[data-testid="dsha-footer-team"]')?.getAttribute('aria-label')).toContain('我的幕僚')
    expect(runtime.slots.entries('sidebar.panellist' as never)).toHaveLength(0)
    expect(runtime.slots.entries('conversation.chat.turnTail')).toHaveLength(2)
    expect(runtime.slots.entries('conversation.composer')).toHaveLength(1)
    expect(runtime.slots.entries('deliverables.file.actions' as never)).toHaveLength(1)

    // BUG-212 (HMR safety): Alt+Meta+N is intercepted while mounted and released on dispose
    const kBefore = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(kBefore)
    expect(kBefore.defaultPrevented).toBe(true)
    expect(openedSessions).toContain('sess-chief-1')

    const routinesSlot = runtime.renderSlot('main' as never, {}, { entryKey: CABINET_ROUTINES_PANEL_ID })
    await waitFor(() => {
      expect(routinesSlot.container.textContent).toContain('每日晨报')
    })

    const toggleBtn = routinesSlot.container.querySelector(
      '[data-testid="dsha-routine-toggle-rt-morning"] [role="switch"], [role="switch"][data-testid="dsha-routine-toggle-rt-morning"]',
    ) as HTMLButtonElement | null
    expect(toggleBtn).not.toBeNull()
    fireEvent.click(toggleBtn!)
    await waitFor(() => {
      expect(fetchCalls.some(c => c.url.endsWith('api/cabinet.routine') && c.method === 'POST')).toBe(true)
      expect(routineEnabled).toBe(false)
    })

    const cabinetMain = runtime.renderSlot('main' as never, {}, { entryKey: CABINET_PANEL_ID })
    expect(cabinetMain.container.textContent).toContain('私人主理人')
    expect(cabinetMain.container.textContent).toContain('财务与数据官')

    // Every dsha-* CSS Module class rendered by the built bundle resolves in <style data-plugin="dsh-smart-assistant">
    const pluginCssText = [...document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"]')]
      .map(s => s.textContent ?? '')
      .join('\n')
    const definedBuiltClasses = new Set([...pluginCssText.matchAll(/\.(dsha-[\w-]+)/g)].map(m => m[1]))
    const renderedBuiltClasses = new Set<string>()
    for (const rootEl of [boardSlot.container, footerSlot.container, routinesSlot.container, cabinetMain.container]) {
      for (const node of rootEl.querySelectorAll('[class]')) {
        for (const clsName of node.classList) if (clsName.startsWith('dsha-')) renderedBuiltClasses.add(clsName)
      }
    }
    expect(renderedBuiltClasses.size).toBeGreaterThan(0)
    expect([...renderedBuiltClasses].filter(c => !definedBuiltClasses.has(c))).toEqual([])

    const readerWithProps = runtime.renderSlot('sidebar.right.pane.tab' as never, {
      useTabInfo: () => ({
        sidebar: { expanded: true, fullscreen: false },
        panel: { id: 'right' },
        tab: {
          id: 'tab-1',
          kind: 'cabinetReader',
          contentId: 'empty',
          visible: true,
          navigation: { revision: 1 },
          actions: { close: () => {}, openTab: () => {} },
        },
      }),
    }, { entryKey: CABINET_READER_ID })
    const goCabinetBtn = readerWithProps.container.querySelector('[data-testid="dsha-reader-open-cabinet"]') as HTMLButtonElement | null
    expect(goCabinetBtn).not.toBeNull()
    fireEvent.click(goCabinetBtn!)
    expect(selectedPanels).toContain('cabinet')

    // Dispose mounted fiber -> HMR cleanup removes #dsha-theme-vars, every slot & effect listener AND falls back to native WorkspaceBrowser
    await handle1.dispose()
    await runtime.flush()
    expect(document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')).toBeNull()
    expect(runtime.slots.entries('sidebar.footer.action' as never)).toHaveLength(0)
    expect(runtime.slots.entries('conversation.hero.brand.mark')).toHaveLength(0)
    expect(runtime.slots.entries('conversation.chat.turnTail')).toHaveLength(0)
    expect(runtime.slots.entries('conversation.composer')).toHaveLength(0)
    expect(runtime.slots.entries('deliverables.file.actions' as never)).toHaveLength(0)
    expect(runtime.slots.entries('main')).toHaveLength(0)
    expect(runtime.slots.entries('sidebar.right.pane.tab' as never)).toHaveLength(0)
    expect(boardSlot.container.querySelector('[data-testid="native-workspace-fallback"]')).not.toBeNull()
    expect(disposers.rightTab).toBe(1)
    expect(disposers.locale).toBe(1)
    expect(disposers.theme).toBe(1)
    expect(brandSlot.container.textContent).toBe('')
    expect(heroSlot.container.textContent).toBe('')
    const kAfterDispose = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(kAfterDispose)
    expect(kAfterDispose.defaultPrevented).toBe(false)

    // HMR module reload simulation: remove CSS-Module tags, re-evaluate factory, and verify all 7 re-inject with 0 duplicates
    document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"][data-plugin-css]').forEach((el) => { el.remove() })
    const reloadedPlugin = loadBuiltClientPlugin()
    expect(document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"][data-plugin-css]')).toHaveLength(7)
    // Calling factory while tags already exist stays idempotent (still 7 tags, never 14)
    loadBuiltClientPlugin()
    expect(document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"][data-plugin-css]')).toHaveLength(7)

    // HMR reload generation 2: remounts cleanly with zero duplicate registrations
    const handle2 = await runtime.mount({ inject: [...reloadedPlugin.inject], apply: reloadedPlugin.apply } as Plugin)
    expect(document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')).not.toBeNull()
    expect(runtime.slots.entries('sidebar.footer.action' as never).length).toBe(1)
    expect(runtime.slots.entries('conversation.chat.turnTail').length).toBe(2)
    expect(runtime.slots.entries('conversation.composer').length).toBe(1)
    expect(runtime.slots.entries('deliverables.file.actions' as never).length).toBe(1)
    await handle2.dispose()
    await runtime.flush()
    expect(document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')).toBeNull()
    expect(runtime.slots.entries('sidebar.footer.action' as never)).toHaveLength(0)
    expect(runtime.slots.entries('conversation.chat.turnTail')).toHaveLength(0)
    expect(runtime.slots.entries('conversation.composer')).toHaveLength(0)
    expect(runtime.slots.entries('deliverables.file.actions' as never)).toHaveLength(0)
    if (typeof disposeNativeWorkspace === 'function') disposeNativeWorkspace()
  })

  it('mounts built lib/client/index.js alongside RemoteMock unary/stream RPCs, enforces fail-loud on unstubbed calls, and cleanly handles remote/settings disposal', async () => {
    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)

    const mock = RemoteMock.create({ host: { home: '/runtime/mock-home' } })
      .unary('cabinet/getState', ok({ revision: 7, matterCount: 1 }))
      .stream('cabinet/events', openStream())

    const stateFixture = makeCabinetStateFixture(true)
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('api/cabinet.state')) return Response.json(stateFixture)
      return Response.json({ ok: true })
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
      runtime.ctx.provide('sidebarRight' as never, {
        mounted: createSnapshotStore<string | undefined>(undefined),
        openTab: () => {},
        openResource: () => {},
      } as never)
      runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
      runtime.ctx.provide('layout' as never, { panelInfo: runtime.panelInfo, selectPanel: () => {} } as never)
      runtime.ctx.provide('locale' as never, {
        register: () => () => {},
        getSnapshot: () => ({ active: 'zh-CN' }),
        subscribe: () => () => {},
      } as never)
      runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)
      runtime.remote.provideNamespaces({ rpc: mock.rpc })

      await runtime.declare({
        'sidebar.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.brand.name': { kind: 'single', scope: 'root' },
        'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.workspaces': { kind: 'single', scope: 'root' },
        'sidebar.footer.action': { kind: 'list', scope: 'root' },
        'sidebar.panellist': { kind: 'list', scope: 'root' },
        main: { kind: 'keyed', scope: 'root' },
        'conversation.input.dock': { kind: 'list', scope: 'root' },
        'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' },
        'conversation.chat.turnTail': { kind: 'list', scope: 'root' },
      } as never)

      const builtPlugin = loadBuiltClientPlugin()
      const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)

      const brand = runtime.renderSlot('sidebar.brand.name' as never, {})
      await waitFor(() => {
        expect(brand.container.querySelector('[data-testid="dsha-brand-name"]')).toBeTruthy()
      })

      const unaryRes = await mock.rpc.call('main', 'cabinet/getState', { args: [] })
      expect(unaryRes).toEqual({ ok: true, value: { revision: 7, matterCount: 1 } })

      const streamIter = mock.rpc.open!('main', 'cabinet/events', { args: ['mtr-1'] }, new AbortController().signal)
      const iterator = streamIter[Symbol.asyncIterator]()
      await mock.streams.opened('cabinet/events', 1)
      expect(mock.streams.push('cabinet/events', { type: 'matter-updated', matterId: 'mtr-1' })).toBe(1)
      const firstFrame = await iterator.next()
      expect(firstFrame).toEqual({ done: false, value: { type: 'matter-updated', matterId: 'mtr-1' } })
      expect(mock.streams.end('cabinet/events')).toBe(1)
      expect(await iterator.next()).toEqual({ done: true, value: undefined })

      // Negative control: unstubbed RPC fails loud rather than silently returning undefined
      await expect(mock.rpc.call('main', 'cabinet/nonexistent', { args: [] })).rejects.toThrow()
      expect(mock.log.calls('cabinet/getState')).toHaveLength(1)

      // TestRemote event delivery & cleanup after listener removal
      const forwarded: unknown[] = []
      const off = runtime.remote.$on('settings/document-updated', ((ns: string) => {
        forwarded.push(ns)
      }))
      runtime.remote.emit('settings/document-updated', ['cabinet', 1])
      expect(forwarded).toEqual(['cabinet'])
      off()
      runtime.remote.emit('settings/document-updated', ['cabinet', 2])
      expect(forwarded).toEqual(['cabinet'])

      await handle.dispose()
      await runtime.flush()
      expect(brand.container.textContent).toBe('')
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it('proves built lib/client/index.js late-binds sessions & remote after mount and blocks double-submit on timed userQuestions (Slice 4 / BUG-385/386/393)', async () => {
    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)

    const stateFixture = makeCabinetStateFixture(true)
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('api/cabinet.state')) return Response.json(stateFixture)
      return Response.json({ ok: true })
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
      runtime.ctx.provide('sidebarRight' as never, {
        mounted: createSnapshotStore<string | undefined>(undefined),
        openTab: () => {},
        openResource: () => {},
      } as never)
      runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
      runtime.ctx.provide('layout' as never, { panelInfo: runtime.panelInfo, selectPanel: () => {} } as never)
      runtime.ctx.provide('locale' as never, {
        register: () => () => {},
        getSnapshot: () => ({ active: 'zh-CN' }),
        subscribe: () => () => {},
      } as never)
      runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)

      await runtime.declare({
        'sidebar.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.brand.name': { kind: 'single', scope: 'root' },
        'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.workspaces': { kind: 'single', scope: 'root' },
        'sidebar.footer.action': { kind: 'list', scope: 'root' },
        'sidebar.panellist': { kind: 'list', scope: 'root' },
        main: { kind: 'keyed', scope: 'root' },
        'conversation.input.dock': { kind: 'list', scope: 'root' },
        'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' },
        'conversation.chat.turnTail': { kind: 'list', scope: 'root' },
      } as never)

      const builtPlugin = loadBuiltClientPlugin()
      const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)

      // Mount MatterTurnTail against REAL SlotTestRuntime `sessions` & Cordis `remote.userQuestions` provider
      await runtime.sessions.add({ id: 'sess-matter-01' })
      const kit = createDshClientContractKit()
      const makeUqFace = (calls?: string[]): { answer: typeof kit.remote.userQuestions.answer } => ({
        answer: async (sid, callId, answer) => {
          calls?.push(callId)
          const res = await kit.remote.userQuestions.answer(sid, callId, answer)
          if (res.ok) {
            const inboxSnap = { 'next-step': [], 'next-turn': [{ source: { kind: 'user-question-reply', callId } }] }
            await runtime.sessions.setProjection(sid, 'inbox', inboxSnap)
            runtime.sessions.list.update((draft) => {
              const key = sid as SessionId
              const prev = draft.projectionsBySession[key]
              draft.projectionsBySession = {
                ...draft.projectionsBySession,
                [key]: {
                  ...prev,
                  values: { ...prev?.values, inbox: inboxSnap },
                  state: prev?.state ?? 'ready',
                  error: prev?.error ?? null,
                },
              }
            })
          }
          return res
        },
      })
      const uqFiber1 = runtime.ctx.plugin({ apply(c) { c.provide('remote.userQuestions' as never, makeUqFace() as never) } })
      await uqFiber1.await()

      const turnTail = runtime.renderSlot('conversation.chat.turnTail' as never, {
        turn: 1,
        useChat: <T>(sel: (snap: unknown) => T): T => sel({
          locations: { getTurn: () => ['tc-matter-1'] },
          nodes: new Map([['tc-matter-1', {
            kind: 'tool-call',
            data: {
              root: {
                kind: 'tool-result',
                name: 'cabinet_open_matter',
                call: { name: 'cabinet_open_matter', argsRaw: JSON.stringify({ title: 'Q4 经营复核' }) },
                content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-slot-01 | sessionId=sess-matter-01 | title=Q4 经营复核]' }],
              },
            },
          }]]),
        }),
      })

      // Publish timed userQuestions projection onto REAL TestSessions (state: 'continued', active[], list projection — BUG-219/393)
      const timedPayload = {
        active: [{
          callId: 'uq-late-1',
          state: 'continued',
          questions: [{
            id: 'q1',
            question: '请拍板发布窗口？',
            options: [
              { label: '周五晚 (推荐)', description: '低峰窗口' },
              { label: '周一早', description: '全员在岗' },
            ],
          }],
        }],
      }
      await runtime.sessions.setProjection('sess-matter-01', 'userQuestions', timedPayload)
      runtime.sessions.list.update((draft) => {
        const key = 'sess-matter-01' as SessionId
        const prev = draft.projectionsBySession[key]
        draft.projectionsBySession = {
          ...draft.projectionsBySession,
          [key]: {
            ...prev,
            values: { ...prev?.values, userQuestions: timedPayload },
            state: prev?.state ?? 'ready',
            error: prev?.error ?? null,
          },
        }
      })
      await runtime.flush()

      // Real built lib/client/index.js must render the timed question chip with (推荐) pre-highlighted
      await waitFor(() => {
        expect(turnTail.container.textContent).toContain('请拍板发布窗口？')
        expect(turnTail.container.querySelector('[data-testid="dsha-turn-matter-uq-confirm-uq-late-1"]')).not.toBeNull()
      })

      const submitBtn = turnTail.container.querySelector('[data-testid="dsha-turn-matter-uq-confirm-uq-late-1"]') as HTMLButtonElement
      fireEvent.click(submitBtn)
      await waitFor(() => {
        expect(kit.answerCalls).toHaveLength(1)
      })
      // After reply is queued in real inbox projection, double-submit must NOT fire a second RPC (BUG-385)
      fireEvent.click(submitBtn)
      await new Promise(r => setTimeout(r, 30))
      expect(kit.answerCalls).toHaveLength(1)

      await handle.dispose()
      await uqFiber1.dispose()
      await runtime.flush()

      // Remount the REAL built bundle on the same ctx.root WITHOUT `remote.userQuestions`:
      // `handle.dispose()` must have cleared the previous `scope.effect` registration so stale
      // `uqFiber1` cannot fire, and late-binding a fresh provider routes to the new one.
      const handle2 = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)
      const timedPayload2 = {
        active: [{
          callId: 'uq-late-2',
          state: 'continued',
          questions: [{
            id: 'q2',
            question: '请确认第二轮窗口？',
            options: [{ label: '周六上午 (推荐)', description: '空闲窗口' }],
          }],
        }],
      }
      await runtime.sessions.setProjection('sess-matter-01', 'userQuestions', timedPayload2)
      await runtime.sessions.setProjection('sess-matter-01', 'inbox', { 'next-step': [], 'next-turn': [] })
      runtime.sessions.list.update((draft) => {
        const key = 'sess-matter-01' as SessionId
        const prev = draft.projectionsBySession[key]
        draft.projectionsBySession = {
          ...draft.projectionsBySession,
          [key]: {
            ...prev,
            values: {
              ...prev?.values,
              userQuestions: timedPayload2,
              inbox: { 'next-step': [], 'next-turn': [] },
            },
            state: prev?.state ?? 'ready',
            error: prev?.error ?? null,
          },
        }
      })
      await runtime.flush()
      await waitFor(() => {
        expect(turnTail.container.querySelector('[data-testid="dsha-turn-matter-uq-open-uq-late-2"]')).not.toBeNull()
        expect(turnTail.container.querySelector('[data-testid="dsha-turn-matter-uq-confirm-uq-late-2"]')).toBeNull()
      })

      // Dynamically provide uqFiber2 while handle2 is mounted -> late-binds through Cordis inject!
      const uq2Calls: string[] = []
      const uqFiber2 = runtime.ctx.plugin({ apply(c) { c.provide('remote.userQuestions' as never, makeUqFace(uq2Calls) as never) } })
      await uqFiber2.await()
      await runtime.flush()
      await waitFor(() => {
        expect(turnTail.container.querySelector('[data-testid="dsha-turn-matter-uq-confirm-uq-late-2"]')).not.toBeNull()
      })
      const btn2 = turnTail.container.querySelector('[data-testid="dsha-turn-matter-uq-confirm-uq-late-2"]') as HTMLButtonElement
      fireEvent.click(btn2)
      await waitFor(() => {
        expect(uq2Calls).toEqual(['uq-late-2'])
      })
      await handle2.dispose()
      await uqFiber2.dispose()
      await runtime.flush()
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it('root client poller stays active across management panels and 1v1 chats, pausing when document.hidden', async () => {
    vi.useFakeTimers()
    let statePolls = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.startsWith('api/cabinet.state')) {
        statePolls += 1
        return Response.json({
          ok: true,
          dataDir: '/tmp/dsh/cabinet',
          deskDir: '/tmp/dsh/desk',
          primarySeatId: 'chief',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            deskDir: '/tmp/dsh/desk',
            seats: [
              { id: 'chief', displayName: '私人主理人', roleSummary: '总管', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['fin'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief-1' },
              { id: 'fin', displayName: '财务与数据官', roleSummary: '核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#0F7652', currentSessionId: 'sess-fin-1' },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          matters: [],
          activeDispatches: [],
          recentDispatches: [],
          memoryProposals: [],
          inboxArrivals: [],
          routines: [],
        })
      }
      return Response.json({ ok: true })
    }))

    let hiddenFlag = false
    const origHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hiddenFlag })
    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)
    try {
      runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
      runtime.ctx.provide('sidebarRight' as never, { mounted: createSnapshotStore<string | undefined>(undefined), openTab: () => {}, openResource: () => {} } as never)
      runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
      runtime.ctx.provide('layout' as never, { panelInfo: runtime.panelInfo, selectPanel: () => {} } as never)
      runtime.ctx.provide('locale' as never, { register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }), subscribe: () => () => {} } as never)
      runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)
      await runtime.declare({
        'sidebar.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.brand.name': { kind: 'single', scope: 'root' },
        'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.workspaces': { kind: 'single', scope: 'root' },
        'sidebar.footer.action': { kind: 'list', scope: 'root' },
        main: { kind: 'keyed', scope: 'root' },
        'conversation.input.dock': { kind: 'list', scope: 'root' },
        'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' },
        'sidebar.right.tab.guide': { kind: 'chain', scope: 'root' },
      } as never)

      const builtPlugin = loadBuiltClientPlugin()
      const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)
      await vi.advanceTimersByTimeAsync(10)
      const initialPolls = statePolls
      expect(initialPolls).toBeGreaterThanOrEqual(1)

      // Even without AmbientDock mounted (e.g. on management panel or 1v1 specialist chat), root poller keeps polling!
      await vi.advanceTimersByTimeAsync(6_100)
      expect(statePolls).toBeGreaterThan(initialPolls)

      // Pausing when document.hidden === true produces zero background polls
      const beforeHide = statePolls
      hiddenFlag = true
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(12_500)
      expect(statePolls).toBe(beforeHide)

      // Resuming visibility triggers immediate catch-up refresh
      hiddenFlag = false
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(10)
      expect(statePolls).toBeGreaterThan(beforeHide)

      await handle.dispose()
      await runtime.flush()
    } finally {
      vi.useRealTimers()
      if (origHidden) Object.defineProperty(document, 'hidden', origHidden)
      else delete (document as { hidden?: unknown }).hidden
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it('UX Contract 1 (English Locale Purity): all mounted client surfaces emit zero CJK, raw ISO UTC, or internal slugs under en-US', async () => {
    const enState = {
      ok: true,
      dataDir: '/runtime/cabinet',
      deskDir: '/runtime/cabinet/desk',
      primarySeatId: 'chief',
      manifest: {
        schemaVersion: 1,
        revision: 3,
        deskDir: '/runtime/cabinet/desk',
        seats: [
          {
            id: 'chief',
            displayName: 'Personal Chief',
            roleSummary: 'Coordinates tasks and delegates',
            preset: 'cabinet-general',
            clearance: 'confidential',
            primary: true,
            canDispatch: true,
            canConsult: ['finance'],
            authorizedDirs: [],
            skills: ['decision-routing'],
            currentSessionId: 'sess-chief-en',
          },
          {
            id: 'finance',
            displayName: 'Finance Officer',
            roleSummary: 'Offline deterministic accounting',
            preset: 'cabinet-sealed',
            clearance: 'confidential',
            disabled: true,
            canDispatch: false,
            canConsult: [],
            authorizedDirs: [],
            skills: ['project-economics'],
            currentSessionId: 'sess-finance-en',
          },
        ],
      },
      matters: [
        {
          matterId: 'mtr-en-wait',
          title: 'Q4 Budget Audit',
          summary: 'Awaiting scope signoff',
          originSessionId: 'sess-chief-en',
          sessionId: 'sess-matter-en-wait',
          status: 'pending_confirm',
          deliverableState: 'review',
          pendingQuestion: true,
          pendingItems: [{ id: 'pi-1', label: 'Confirm cloud budget scope' }],
          createdAt: '2026-12-01T08:00:00.000Z',
          updatedAt: '2026-12-02T09:15:00.000Z',
          linkedDispatchIds: [],
          deliverableDirs: ['deliverables/q4-budget'],
        },
      ],
      routines: [
        {
          id: 'morning-brief',
          title: 'Daily Finance Brief',
          description: 'Daily budget summary',
          trigger: 'schedule',
          triggerLabel: 'Daily 08:30',
          schedule: { kind: 'daily', time: '08:30:00', timeZone: 'Asia/Shanghai' },
          seatId: 'finance',
          prompt: 'Summarize today budget delta.',
          enabled: false,
          lastRunAt: '2026-12-04T01:30:00.000Z',
          lastTrigger: { kind: 'manual', at: '2026-12-04T01:30:00.000Z', label: 'Manual test run' },
        },
      ],
      deliverables: [
        {
          dir: 'deliverables/q4-budget',
          title: 'Q4 Budget Pack',
          files: ['report.md', 'inbox/ledger.csv'],
          updatedAt: '2026-12-04T02:00:00.000Z',
          verified: true,
          verificationTrust: 'seat-declared',
          factCount: 1,
          authorSeatId: 'finance',
          authorLabel: 'Finance Officer',
        },
      ],
      conflicts: [
        {
          id: 'conf-en-1',
          targetFile: 'USER.md',
          existingClaim: 'Weekly review on Monday',
          proposedClaim: 'Weekly review on Friday',
          sourceSessionId: 'sess-chief-en',
          untrusted: true,
          detectedAt: '2026-12-04T03:00:00.000Z',
          status: 'pending',
        },
      ],
      memoryProposals: [
        {
          id: 'prop-en-1',
          targetFile: 'USER.md',
          bullet: 'Prefer table summary first',
          origin: 'reflection',
          untrustedContext: false,
          status: 'pending',
          createdAt: '2026-12-04T04:00:00.000Z',
          sessionId: 'sess-chief-en',
        },
      ],
      memoryProposalHistory: [
        {
          id: 'prop-en-hist',
          targetFile: 'USER.md',
          bullet: 'Always cite CSV row numbers',
          origin: 'user-explicit',
          status: 'applied',
          createdAt: '2026-12-03T04:00:00.000Z',
          sessionId: 'sess-chief-en',
        },
      ],
      auditTail: [
        {
          timestamp: '2026-12-04T05:00:00.000Z',
          kind: 'tool',
          outcome: 'allowed',
          seatId: 'finance',
          toolName: 'cabinet_calc',
          detail: 'Computed variance ratio cleanly',
        },
      ],
      inboxArrivals: [],
      schedulesBySeat: {},
      activeDispatches: [],
      recentDispatches: [],
      primaryTopicSessionIds: ['sess-topic-en-1'],
      seatBlankById: { chief: false, finance: true },
    }
    const enFiles: Record<string, string> = {
      'USER.md': '- Always cite CSV row numbers\n',
      'shared/MEMORY.md': '- Fiscal year starts January\n',
      'shared/commitments.md': '- [ ] `cm-1` Send Q4 ledger <!-- due=2020-01-01 | quote=By Friday | session=sess-chief-en -->\n',
    }
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('api/cabinet.state')) return Response.json(enState)
      if (url.includes('api/cabinet.file')) {
        const parsed = new URL(url, 'http://localhost')
        const key = parsed.searchParams.get('key') ?? 'USER.md'
        return Response.json({ ok: true, key, content: enFiles[key] ?? '', sha256: `sha-${key}` })
      }
      if (url.includes('api/cabinet.deliverable')) {
        return Response.json({
          ok: true,
          bundle: {
            dir: 'deliverables/q4-budget',
            title: 'Q4 Budget Pack',
            files: ['report.md'],
            selectedFile: 'report.md',
            content: '## Facts\n- Variance is 4.2% (`inbox/ledger.csv:L2`)\n',
          },
          verification: {
            header: 'Self-declared verification',
            rows: [],
            trust: 'seat-declared',
            trustReason: 'No host receipt yet',
          },
        })
      }
      return Response.json({ ok: true })
    })

    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)
    try {
      runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
      runtime.ctx.provide('sidebarRight' as never, { mounted: createSnapshotStore<string | undefined>('sess-chief-en'), openTab: () => {}, openResource: () => {} } as never)
      runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
      runtime.ctx.provide('layout' as never, { panelInfo: runtime.panelInfo, selectPanel: () => {} } as never)
      runtime.ctx.provide('locale' as never, { register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }), subscribe: () => () => {} } as never)
      runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)
      await runtime.declare({
        'sidebar.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.brand.name': { kind: 'single', scope: 'root' },
        'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
        'sidebar.workspaces': { kind: 'single', scope: 'root' },
        'sidebar.footer.action': { kind: 'list', scope: 'root' },
        main: { kind: 'keyed', scope: 'root' },
        'conversation.input.dock': { kind: 'list', scope: 'root' },
        'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' },
        'sidebar.right.tab.guide': { kind: 'chain', scope: 'root' },
      } as never)

      let GuideComp: ((p: unknown) => React.ReactElement) | undefined
      const slotsSvc = runtime.ctx.get('slots') as { register: (d: { name: string }, c: (p: unknown) => React.ReactElement) => () => void }
      const origSlotsReg = slotsSvc.register.bind(slotsSvc)
      vi.spyOn(slotsSvc, 'register').mockImplementation((decl, comp) => {
        if (decl.name === 'sidebar.right.tab.guide') GuideComp = comp
        return origSlotsReg(decl, comp)
      })

      const builtPlugin = loadBuiltClientPlugin()
      const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)

      const brand = runtime.renderSlot('sidebar.brand.name' as never, {})
      const hero = runtime.renderSlot('conversation.hero.brand.mark' as never, { size: 34 })
      const board = runtime.renderSlot('sidebar.workspaces' as never, { wide: true })
      const footer = runtime.renderSlot('sidebar.footer.action' as never, { wide: true })
      const dock = runtime.renderSlot('conversation.input.dock' as never, { sessionId: 'sess-chief-en' })
      const reader = runtime.renderSlot('sidebar.right.pane.tab' as never, {
        sessionId: 'sess-chief-en',
        useTabInfo: () => ({
          sidebar: { expanded: true, fullscreen: false },
          panel: { id: 'right' },
          tab: {
            id: 'tab-en',
            kind: 'cabinetReader',
            contentId: 'dsh-resource://cabinet-deliverable/deliverables%2Fq4-budget?title=Q4%20Budget%20Pack',
            visible: true,
            navigation: { revision: 1 },
            actions: { close: () => {}, openTab: () => {} },
          },
        }),
      }, { entryKey: CABINET_READER_ID })
      expect(GuideComp).toBeDefined()
      const guideView = render(React.createElement(GuideComp as React.ComponentType<Record<string, unknown>>, {
        sessionId: 'sess-chief-en',
        useTabInfo: () => ({
          sidebar: { expanded: true, fullscreen: false },
          panel: { id: 'right' },
          tab: {
            id: 'tab-guide',
            kind: 'guide',
            contentId: '',
            visible: true,
            navigation: { revision: 1 },
            actions: { close: () => {}, openTab: () => {} },
          },
        }),
      }))

      await waitFor(() => {
        expect(board.container.textContent).toContain('Personal Chief')
        expect(reader.container.textContent).toContain('Q4 Budget Pack')
        expect(guideView.container.textContent).toContain('Q4 Budget Pack')
      })

      const surfaces: Array<readonly [string, string]> = [
        ['brand', brand.container.textContent ?? ''],
        ['hero', hero.container.textContent ?? ''],
        ['board', board.container.textContent ?? ''],
        ['footer', footer.container.textContent ?? ''],
        ['dock', dock.container.textContent ?? ''],
        ['reader', reader.container.textContent ?? ''],
        ['right-guide', guideView.container.textContent ?? ''],
      ]

      // Render keyed `'main'` panels sequentially because SlotTestRuntime mounts each `'main'` renderSlot call into the slot surface
      const cab = runtime.renderSlot('main' as never, {}, { entryKey: CABINET_PANEL_ID })
      await waitFor(() =>{  expect(cab.container.textContent).toContain('Personal Chief') })
      surfaces.push(['cabinet-seats', cab.container.textContent ?? ''])
      const adv = cab.container.querySelector('[data-testid="dsha-desk-advanced"]') as HTMLDetailsElement | null
      if (adv) adv.open = true
      expect(cab.container.querySelector('[data-testid="dsha-cab-tab-deliverables"]')).toBeNull()
      const brainTab = cab.container.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement | null
      if (brainTab) {
        fireEvent.click(brainTab)
        await waitFor(() => { expect(cab.container.querySelector('[data-testid="dsha-file-save"]')).not.toBeNull() })
        expect(cab.container.querySelector('[data-testid="dsha-conflict-cfl-en-1"]')).toBeNull()
      }
      const auditTab = cab.container.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement | null
      if (auditTab) {
        fireEvent.click(auditTab)
        await waitFor(() => { expect(cab.container.textContent).toContain('Calculator') })
        surfaces.push(['cabinet-audit', cab.container.textContent ?? ''])
      }

      const mem = runtime.renderSlot('main' as never, {}, { entryKey: CABINET_MEMORY_PANEL_ID })
      await waitFor(() =>{  expect(mem.container.textContent).toContain('Always cite CSV row numbers') })
      surfaces.push(['memory-hub', mem.container.textContent ?? ''])

      const routines = runtime.renderSlot('main' as never, {}, { entryKey: CABINET_ROUTINES_PANEL_ID })
      await waitFor(() =>{  expect(routines.container.textContent).toContain('Daily Finance Brief') })
      surfaces.push(['routines', routines.container.textContent ?? ''])

      for (const [name, txt] of surfaces) {
        expect(txt.trim().length, `${name} rendered empty`).toBeGreaterThan(0)
        expect(txt, `${name} leaked CJK under en-US: ${txt.slice(0, 200)}`).not.toMatch(/[\u4e00-\u9fff]/)
        expect(txt, `${name} leaked raw ISO UTC instant`).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/)
        expect(txt, `${name} leaked internal slug`).not.toMatch(/\b(pending_confirm|waiting_approval|seat-declared|host-recomputed)\b/)
      }

      guideView.unmount()
      await handle.dispose()
      await runtime.flush()
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it('Rung 3/4 (HMR safety): sidebar.right.tab.guide mounts via real renderSlotChain, receives useTabInfo, and restores shipped fallback on dispose', async () => {
    const enState = {
      ok: true,
      dataDir: '/runtime/cabinet',
      deskDir: '/runtime/cabinet/desk',
      primarySeatId: 'chief',
      manifest: {
        schemaVersion: 1,
        revision: 1,
        deskDir: '/runtime/cabinet/desk',
        seats: [
          {
            id: 'chief',
            displayName: 'Personal Chief',
            roleSummary: 'Primary coordinator',
            preset: 'cabinet-general',
            clearance: 'internal',
            canDispatch: true,
            canConsult: [],
            authorizedDirs: [],
            skills: [],
            badge: 'C',
            color: '#0f766e',
            primary: true,
            currentSessionId: 'sess-chief-en',
          },
        ],
      },
      deliverables: [
        {
          dir: 'deliverables/q4-budget',
          title: 'Q4 Budget Pack',
          files: ['report.md'],
          updatedAt: '2026-11-29T08:00:00Z',
          verified: true,
          authorSeatId: 'chief',
          authorLabel: 'Personal Chief',
        },
      ],
      matters: [],
      routines: [],
      conflicts: [],
      auditTail: [],
      schedulesBySeat: {},
      memoryProposals: [],
      memoryProposalHistory: [],
      inboxArrivals: [],
      activeDispatches: [],
      recentDispatches: [],
      turnIntentBySession: {},
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(enState)))
    const openTabSpy = vi.fn()
    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)
    try {
      runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
      runtime.ctx.provide('sidebarRight' as never, { mounted: createSnapshotStore<string | undefined>('sess-chief-en'), openTab: () => {}, openResource: () => {} } as never)
      runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
      runtime.ctx.provide('layout' as never, { panelInfo: runtime.panelInfo, selectPanel: () => {} } as never)
      runtime.ctx.provide('locale' as never, { register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }), subscribe: () => () => {} } as never)
      runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)

      await runtime.root.declare(
        {
          'sidebar.right.tab.guide': {
            kind: 'chain',
            scope: 'root',
            inject: { hooks: { tabInfo: (_standard: unknown, hc: unknown) => hc } },
          },
        } as never,
        ((props: {
          renderSlotChain: (
            key: string,
            owner: object,
            opts: { fallback: React.ReactNode; hookContext: () => unknown },
          ) => React.ReactNode
        }) =>
          props.renderSlotChain('sidebar.right.tab.guide', {}, {
            fallback: React.createElement('div', { 'data-testid': 'shipped-guide-fallback' }, 'Fallback'),
            hookContext: () => ({
              sidebar: { expanded: true, fullscreen: false },
              panel: { id: 'right' },
              tab: {
                id: 't-guide',
                kind: 'guide',
                contentId: '',
                visible: true,
                navigation: { revision: 1 },
                actions: { close: () => {}, openTab: openTabSpy },
              },
            }),
          })) as never,
      )

      const rootView = runtime.renderRoot()
      expect(rootView.container.querySelector('[data-testid="shipped-guide-fallback"]')).not.toBeNull()

      const builtPlugin = loadBuiltClientPlugin()
      const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)

      await waitFor(() => {
        expect(rootView.container.querySelector('[data-testid="dsha-guide-deliv-deliverables/q4-budget"]')).not.toBeNull()
      })
      expect(rootView.container.querySelector('[data-testid="shipped-guide-fallback"]')).toBeNull()
      fireEvent.click(rootView.container.querySelector('[data-testid="dsha-guide-open-files"]') as HTMLButtonElement)
      expect(openTabSpy).toHaveBeenCalledWith('files', { replaceTab: true })

      await handle.dispose()
      await runtime.flush()
      expect(rootView.container.querySelector('[data-testid="dsha-right-guide"]')).toBeNull()
      expect(rootView.container.querySelector('[data-testid="shipped-guide-fallback"]')).not.toBeNull()
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it('built lib/client/index.js natively shadows settings.general.group.display.item developer-tools to null across all locales and restores on dispose', async () => {
    vi.stubGlobal('fetch', async () => Response.json({
      ok: true, dataDir: '/tmp/cab', deskDir: '/tmp/desk', primarySeatId: 'chief',
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
      matters: [], memoryProposals: [], routines: [],
    }))

    const runtime = await SlotTestRuntime.create()
    runtimes.push(runtime)
    try {
      runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
      runtime.ctx.provide('sidebarRight' as never, { mounted: createSnapshotStore<string | undefined>('sess-chief'), openTab: () => {}, openResource: () => {} } as never)
      runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
      runtime.ctx.provide('layout' as never, { panelInfo: runtime.panelInfo, selectPanel: () => {} } as never)
      runtime.ctx.provide('locale' as never, { register: () => () => {}, getSnapshot: () => ({ active: 'de-DE' }), subscribe: () => () => {} } as never)
      runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)

      await runtime.root.declare(
        {
          'sidebar.brand.mark': { kind: 'single', scope: 'root' },
          'sidebar.brand.name': { kind: 'single', scope: 'root' },
          'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
          main: { kind: 'keyed', scope: 'root' },
          'settings.general.group.display.item': { kind: 'list', scope: 'root' },
        } as never,
        ((props: { renderSlot: (name: string, owner: object) => React.ReactNode }) =>
          React.createElement('div', { 'data-testid': 'settings-general-host' }, props.renderSlot('settings.general.group.display.item', {}))) as never,
      )
      runtime.slots.register({ name: 'settings.general.group.display.item', id: 'developer-tools', order: 15 }, () =>
        React.createElement('div', { 'data-testid': 'native-dev-tools-row' }, 'Codieransicht anzeigen'))
      runtime.slots.register({ name: 'settings.general.group.display.item', id: 'current-version', order: 100 }, () =>
        React.createElement('div', { 'data-testid': 'native-version-row' }, 'v0.2.2'))

      const settingsView = runtime.renderRoot()
      expect(settingsView.container.querySelector('[data-testid="native-dev-tools-row"]')).not.toBeNull()
      expect(settingsView.container.querySelector('[data-testid="native-version-row"]')).not.toBeNull()

      const builtPlugin = loadBuiltClientPlugin()
      const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)
      await waitFor(() => {
        expect(settingsView.container.querySelector('[data-testid="native-dev-tools-row"]')).toBeNull()
      })
      expect(settingsView.container.querySelector('[data-testid="native-version-row"]')).not.toBeNull()

      // HMR / dispose restores the native developer-tools row cleanly
      await handle.dispose()
      await runtime.flush()
      expect(settingsView.container.querySelector('[data-testid="native-dev-tools-row"]')).not.toBeNull()
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })
})
