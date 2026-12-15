// @vitest-environment happy-dom
/**
 * S4 Client runtime integration & optimistic-concurrency (`HTTP 409`) tests.
 *
 * Uses REAL `@deepseek-ai/dsh-client-test-runtime` (`SlotTestRuntime`) and
 * `@deepseek-ai/dsh-remote-mock` (`RemoteMock`), loading the built classic plugin
 * bundle (`packages/dsh-smart-assistant/lib/client/index.js`) with zero hand-rolled
 * `MockCtx` stand-ins.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import * as React from 'react'
import * as ReactDom from 'react-dom'
import * as ReactDomClient from 'react-dom/client'
import * as ReactJsxRuntime from 'react/jsx-runtime'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Cordis from '@deepseek-ai/cordis'
import type { Plugin } from '@deepseek-ai/cordis'
import * as DshClientStore from '@deepseek-ai/dsh-client-store'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import * as DshPrimitives from '@deepseek-ai/dsh-client-ui-primitives/client'
import * as DshSlots from '@deepseek-ai/dsh-client-ui-slots'
import { ok, openStream, RemoteMock } from '@deepseek-ai/dsh-remote-mock'
import * as Zod from 'zod'
import { CABINET_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'

const CLIENT_BUNDLE_PATH = join(process.cwd(), 'packages', 'dsh-smart-assistant', 'lib', 'client', 'index.js')

const PLATFORM_EXTERNALS: Readonly<Record<string, object>> = {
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

interface LoadedPluginShape {
  readonly inject: readonly string[]
  readonly apply: Plugin['apply']
}

interface LoaderGlobal {
  __ModuleLoader__?: {
    load(reg: { readonly id: string; readonly factory: (require: (spec: string) => object) => LoadedPluginShape }): void
  }
}

function loadBuiltClientPluginForPanels(): LoadedPluginShape {
  const code = readFileSync(CLIENT_BUNDLE_PATH, 'utf8')
  const g = globalThis as LoaderGlobal
  const prevLoader = g.__ModuleLoader__
  let loaded: { readonly id: string; readonly factory: (require: (spec: string) => object) => LoadedPluginShape } | undefined

  g.__ModuleLoader__ = {
    load(reg) {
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
    const resolved = Object.hasOwn(PLATFORM_EXTERNALS, spec) ? PLATFORM_EXTERNALS[spec] : undefined
    if (resolved !== undefined) return resolved
    throw new Error(`unexpected client bundle require(${spec})`)
  })
}

function createPanelStateFixture() {
  return {
    ok: true,
    ready: true,
    dataDir: '/runtime/cabinet',
    deskDir: '/runtime/cabinet/desk',
    manifest: {
      schemaVersion: 1,
      revision: 3,
      deskDir: '/runtime/cabinet/desk',
      seats: [
        {
          id: 'chief',
          displayName: '私人主理人',
          roleSummary: '统筹协调',
          preset: 'cabinet-general',
          clearance: 'confidential',
          primary: true,
          canDispatch: true,
          canConsult: ['finance'],
          authorizedDirs: [],
          skills: [],
          currentSessionId: 'sess-chief-panel-1',
        },
        {
          id: 'finance',
          displayName: '财务顾问',
          roleSummary: '预算复核',
          preset: 'cabinet-sealed',
          clearance: 'confidential',
          primary: false,
          canDispatch: false,
          canConsult: [],
          authorizedDirs: [],
          skills: [],
          currentSessionId: 'sess-finance-panel-1',
        },
      ],
    },
    matters: [],
    routines: [],
    dispatches: [],
    activeDispatches: [],
    recentDispatches: [],
    deliverables: [],
    proposals: [],
    memoryProposals: [],
    conflicts: [],
    growthProposals: [],
    inboxArrivals: [],
    auditTail: [],
    schedulesBySeat: {},
    primaryTopicSessionIds: ['sess-chief-panel-1'],
    seatBlankById: { chief: false, finance: true },
  }
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')].find(btn => (btn.textContent ?? '').includes(text))
}

function parseSaveBody(init?: RequestInit): { key?: string; content?: string; expectedSha256?: string } {
  const raw = typeof init?.body === 'string' ? init.body : '{}'
  return JSON.parse(raw) as { key?: string; content?: string; expectedSha256?: string }
}

const activeRuntimes: SlotTestRuntime[] = []

afterEach(async () => {
  cleanup()
  await Promise.all(activeRuntimes.splice(0).map(r => r.dispose()))
  document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"]').forEach((el) => { el.remove() })
})

async function setupRuntimeWithPlugin(
  fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  const mock = RemoteMock.create({ host: { home: '/runtime/mock-home' } })
    .unary('cabinet/getState', ok({ revision: 3, matterCount: 0 }))
    .stream('cabinet/events', openStream())

  const origFetch = globalThis.fetch
  globalThis.fetch = fetchImpl
  vi.spyOn(console, 'warn').mockImplementation(() => {})

  const runtime = await SlotTestRuntime.create()
  activeRuntimes.push(runtime)

  runtime.ctx.provide('sidebarRightTabs' as never, { register: () => () => {} } as never)
  runtime.ctx.provide('sidebarRight' as never, {
    mounted: createSnapshotStore<string | undefined>(undefined),
    openTab: () => {},
    openResource: () => {},
  } as never)
  runtime.ctx.provide('uiWorkspace' as never, { openSession: () => {} } as never)
  runtime.ctx.provide('layout' as never, {
    panelInfo: runtime.panelInfo,
    selectPanel: (id: string | null) => { runtime.panelInfo.set({ activePanelId: id as never }) },
  } as never)
  runtime.ctx.provide('locale' as never, {
    register: () => () => {},
    getSnapshot: () => ({ active: 'zh-CN' }),
    subscribe: () => () => {},
  } as never)
  runtime.ctx.provide('theme' as never, { overrideTokens: () => () => {} } as never)
  Reflect.set(runtime.remote, 'rpc', mock.rpc)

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
    'deliverables.file.actions': { kind: 'list', scope: 'session' },
    'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
  } as never)

  const builtPlugin = loadBuiltClientPluginForPanels()
  const handle = await runtime.mount({ inject: [...builtPlugin.inject], apply: builtPlugin.apply } as Plugin)

  return {
    runtime,
    mock,
    handle,
    restore: () => {
      globalThis.fetch = origFetch
      vi.restoreAllMocks()
    },
  }
}

describe('S4 cabinet panels real SlotTestRuntime + RemoteMock state & 409 conflict coverage', () => {
  it('handles HTTP 409 file_modified conflict in CabinetMemoryHubPanel without silent overwrite and reloads fresh disk sha', async () => {
    const state = createPanelStateFixture()
    let diskContent = '- 首版偏好：摘要控制在五条内\n'
    let diskSha = 'sha-user-v1'
    let nextSaveReturns409 = true
    const saveAttempts: Array<{ key?: string; content?: string; expectedSha256?: string }> = []
    let userReads = 0

    const env = await setupRuntimeWithPlugin(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.endsWith('api/cabinet.state')) return Response.json(state)
      if (url.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(url, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        if (key === 'USER.md') {
          userReads += 1
          return Response.json({ ok: true, key, content: diskContent, sha256: diskSha })
        }
        return Response.json({ ok: true, key, content: '', sha256: `sha-${key}` })
      }
      if (url === 'api/cabinet.file' && method === 'POST') {
        const payload = parseSaveBody(init)
        saveAttempts.push(payload)
        if (nextSaveReturns409) {
          nextSaveReturns409 = false
          diskContent = '- 外部已追加偏好：附带来源行号\n'
          diskSha = 'sha-user-v2'
          return Response.json({ ok: false, errorCode: 'file_modified', error: 'file modified externally' }, { status: 409 })
        }
        diskContent = payload.content ?? diskContent
        diskSha = 'sha-user-v3'
        return Response.json({ ok: true, key: payload.key ?? 'USER.md', sha256: diskSha })
      }
      return Response.json({ ok: true })
    })

    try {
      env.runtime.renderSlot('shell.overlay' as never, {})
      const hub = env.runtime.renderSlot('main' as never, {}, { entryKey: CABINET_MEMORY_PANEL_ID })

      await waitFor(() => {
        expect(hub.container.textContent).toContain('首版偏好：摘要控制在五条内')
      })

      const editBtn = hub.container.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement | null
      expect(editBtn).not.toBeNull()
      fireEvent.click(editBtn!)

      const textarea = hub.container.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement | null
      expect(textarea).not.toBeNull()
      const userDraft = '- 首版偏好：摘要控制在五条内\n- 本地未保存新条款\n'
      fireEvent.change(textarea!, { target: { value: userDraft } })

      const saveBtn = hub.container.querySelector('[data-testid="dsha-memhub-user-save"]') as HTMLButtonElement | null
      expect(saveBtn).not.toBeNull()
      fireEvent.click(saveBtn!)

      await waitFor(() => {
        expect(saveAttempts).toHaveLength(1)
        expect(document.body.textContent).toContain('文件已被外部修改；请先载入最新内容再保存。')
      })

      expect(saveAttempts[0]?.expectedSha256).toBe('sha-user-v1')
      // Editor stays open preserving user's unsaved draft on 409 (no silent discard/overwrite)
      const draftTaAfterConflict = hub.container.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement | null
      expect(draftTaAfterConflict?.value).toBe(userDraft)

      const readsBeforeReload = userReads
      const loadLatestBtn = findButtonByText(document.body, '载入最新')
      expect(loadLatestBtn).toBeDefined()
      fireEvent.click(loadLatestBtn!)

      await waitFor(() => {
        expect(userReads).toBeGreaterThan(readsBeforeReload)
      })

      // Exit source editor (confirm discard) -> fresh external content from sha-user-v2 renders
      const cancelBtn = findButtonByText(hub.container, '取消')
      expect(cancelBtn).toBeDefined()
      fireEvent.click(cancelBtn!)
      const discardBtn = await waitFor(() => {
        const btn = hub.container.querySelector('[data-testid="dsha-memhub-user-discard-confirm"]') as HTMLButtonElement | null
        expect(btn).not.toBeNull()
        return btn!
      })
      fireEvent.click(discardBtn)

      await waitFor(() => {
        expect(hub.container.textContent).toContain('外部已追加偏好：附带来源行号')
      })

      // Now edit again with fresh sha-user-v2 and verify clean 200 save transition
      fireEvent.click(hub.container.querySelector('[data-testid="dsha-memhub-user-edit"]')!)
      const updatedTa = hub.container.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement
      fireEvent.change(updatedTa, { target: { value: '- 合并后定稿规则\n' } })
      fireEvent.click(hub.container.querySelector('[data-testid="dsha-memhub-user-save"]')!)

      await waitFor(() => {
        expect(saveAttempts).toHaveLength(2)
        expect(hub.container.textContent).toContain('合并后定稿规则')
      })
      expect(saveAttempts[1]?.expectedSha256).toBe('sha-user-v2')

      await env.handle.dispose()
      await env.runtime.flush()
    } finally {
      env.restore()
    }
  })

  it('triggers CabinetPanel fileConflict recovery bar on 409 file_modified, supports keep-draft and reload-latest', async () => {
    const state = createPanelStateFixture()
    let rawDisk = '- 原始规则 V1\n'
    let rawSha = 'sha-raw-v1'
    let failSaveWith409 = true
    const rawSaveBodies: Array<{ key?: string; content?: string; expectedSha256?: string }> = []

    const env = await setupRuntimeWithPlugin(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.endsWith('api/cabinet.state')) return Response.json(state)
      if (url.startsWith('api/cabinet.file') && method === 'GET') {
        const key = new URL(url, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        return Response.json({ ok: true, key, content: rawDisk, sha256: rawSha })
      }
      if (url === 'api/cabinet.file' && method === 'POST') {
        const payload = parseSaveBody(init)
        rawSaveBodies.push(payload)
        if (failSaveWith409) {
          failSaveWith409 = false
          rawDisk = '- 外部同事更新的 V2\n'
          rawSha = 'sha-raw-v2'
          return Response.json({ ok: false, errorCode: 'file_modified', error: 'file modified externally' }, { status: 409 })
        }
        return Response.json({ ok: true, key: payload.key ?? 'USER.md', sha256: 'sha-raw-v3' })
      }
      return Response.json({ ok: true })
    })

    try {
      const panel = env.runtime.renderSlot('main' as never, {}, { entryKey: CABINET_PANEL_ID })
      await waitFor(() => {
        expect(panel.container.textContent).toContain('私人主理人')
      })

      const brainTab = panel.container.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement | null
      expect(brainTab).not.toBeNull()
      fireEvent.click(brainTab!)

      const editor = await waitFor(() => {
        const el = panel.container.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement | null
        expect(el).not.toBeNull()
        expect(el!.disabled).toBe(false)
        expect(el!.value).toContain('原始规则 V1')
        return el!
      })

      const localDraft = '- 本地未保存草稿 V1.5\n'
      fireEvent.change(editor, { target: { value: localDraft } })
      await waitFor(() => {
        expect(panel.container.querySelector('[data-testid="dsha-file-dirty"]')).not.toBeNull()
      })

      fireEvent.click(panel.container.querySelector('[data-testid="dsha-file-save"]')!)

      await waitFor(() => {
        expect(rawSaveBodies).toHaveLength(1)
        expect(panel.container.textContent).toContain('磁盘文件已被其他改动更新；当前草稿尚未保存。')
      })
      expect(rawSaveBodies[0]?.expectedSha256).toBe('sha-raw-v1')

      // Action 1: "保留草稿" dismisses the conflict banner while keeping the unsaved draft
      const keepBtn = findButtonByText(panel.container, '保留草稿')
      expect(keepBtn).toBeDefined()
      fireEvent.click(keepBtn!)
      await waitFor(() => {
        expect(panel.container.textContent).not.toContain('磁盘文件已被其他改动更新；当前草稿尚未保存。')
      })
      expect((panel.container.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement).value).toBe(localDraft)

      // Re-trigger 409 to test "载入磁盘最新内容" recovery path
      failSaveWith409 = true
      fireEvent.click(panel.container.querySelector('[data-testid="dsha-file-save"]')!)
      await waitFor(() => {
        expect(panel.container.textContent).toContain('磁盘文件已被其他改动更新；当前草稿尚未保存。')
      })

      const reloadBtn = findButtonByText(panel.container, '载入磁盘最新内容')
      expect(reloadBtn).toBeDefined()
      fireEvent.click(reloadBtn!)

      // Dirty guard modal asks before discarding unsaved edits
      const confirmDiscardBtn = await waitFor(() => {
        const btn = findButtonByText(document.body, '放弃修改')
        expect(btn).toBeDefined()
        return btn!
      })
      fireEvent.click(confirmDiscardBtn)

      await waitFor(() => {
        const reloadedTa = panel.container.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
        expect(reloadedTa.value).toBe('- 外部同事更新的 V2\n')
        expect(panel.container.querySelector('[data-testid="dsha-file-dirty"]')).toBeNull()
      })

      await env.handle.dispose()
      await env.runtime.flush()
    } finally {
      env.restore()
    }
  })
})
