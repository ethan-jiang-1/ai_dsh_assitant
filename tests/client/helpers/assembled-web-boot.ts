/**
 * Built classic-script assembled Web boot harness for `tests/client/` (Rung 4 Client).
 *
 * Adapted from `vendor/dsh/apps/web/tests/assembled-boot.ts`:
 * - Composes the REAL bundle patch stack (`dsh-base` -> `dsh-web-app` ->
 *   `dsh-smart-assistant/patches/{cabinet-core,executive-shell}.patch.yml`);
 * - Loads every enabled client plugin's REAL built `lib/client.js` (and our built `packages/dsh-smart-assistant/lib/client/index.js`)
 *   through production `AppWebEntry` + `orderByModuleGraph` + `bootInjections`;
 * - Routes all Typert Remote traffic through `window.__DSH_TRANSPORT__ = { rpc: mock.rpc }` (`@deepseek-ai/dsh-remote-mock`)
 *   with `assertNoUnmatched()` at teardown;
 * - Fails teardown on ANY `web boot: warning` (every enabled client entry in the real graph must activate).
 */
import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { act, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { bundlePatchPaths, composeEntries, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { bootInjections, orderByModuleGraph } from '@deepseek-ai/dsh-client-modules'
import type { ClientModuleLoaderTarget, WebBootEntry, WebBootGraph } from '@deepseek-ai/dsh-client-modules/client'
import { AppWebEntry } from '@deepseek-ai/dsh-client-web'
import { ok, RemoteMock, type RemoteTable } from '@deepseek-ai/dsh-remote-mock'
import { remoteDefaultResponses } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts'

const REPO_ROOT = process.cwd()
const VENDOR_ROOT = join(REPO_ROOT, 'vendor', 'dsh')
const ASSISTANT_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant')

// Mirrored from vendor `packages/client/ui-settings-models/src/onboarding-copy.ts`, as upstream's
// own assembled fixture does: a version bump makes the Preview Notice modal reappear and fails this
// suite loudly (the modal sets `#root` inert, so every page click is swallowed).
const WELCOME_NOTICE_SETTINGS_NAMESPACE = 'ui-settings-general'
const WELCOME_NOTICE_ACK_FIELD = 'welcomeNoticeVersion'
const WELCOME_NOTICE_VERSION = '2026-09-28.1'

interface AssembledPlugin extends WebBootEntry {
  readonly bundlePath: string
}

interface ClientPackageManifest {
  readonly name?: string
  readonly exports?: Record<string, string | { readonly default?: string }>
  readonly dsh?: {
    readonly bundle?: { readonly patch?: string | readonly string[] }
    readonly client?: {
      readonly platform?: string
      readonly inject?: string[]
      readonly external?: string[]
      readonly immediately?: boolean
    }
  }
}

interface FixtureWindow extends Window {
  __DSH_BOOT__?: WebBootGraph
  __ModuleLoader__?: ClientModuleLoaderTarget
  __DSH_TRANSPORT__?: { readonly rpc: RemoteMock['rpc'] }
}

const BUNDLE_DIRS = [
  join(VENDOR_ROOT, 'packages', 'bundle', 'base'),
  join(VENDOR_ROOT, 'packages', 'bundle', 'web-app'),
  ASSISTANT_DIR,
] as const

const workspacePackageManifests = new Map<string, string>([
  ...globSync('packages/*/*/package.json', { cwd: VENDOR_ROOT }).map((rel): [string, string] => {
    const full = join(VENDOR_ROOT, rel)
    const pkg = JSON.parse(readFileSync(full, 'utf8')) as ClientPackageManifest
    if (pkg.name === undefined) throw new Error(`assembled-web-boot: vendor package has no name: ${full}`)
    return [pkg.name, full]
  }),
  ['dsh-smart-assistant', join(ASSISTANT_DIR, 'package.json')],
])

function resolveClientBundlePath(manifestPath: string, pkg: ClientPackageManifest): string {
  const declared = pkg.exports?.['./client']
  const rel = typeof declared === 'string' ? declared : declared?.default
  if (rel === undefined) {
    throw new Error(`assembled-web-boot: ${pkg.name ?? manifestPath} declares dsh.client without ./client export`)
  }
  const resolved = resolve(dirname(manifestPath), rel)
  if (!existsSync(resolved)) {
    throw new Error(`assembled-web-boot: missing built client artifact ${resolved} — run pnpm build & bash tools/dev/prepare.sh`)
  }
  return resolved
}

const comboReference = (ids: readonly string[], rev: string): string =>
  `plugins/??${ids.map(id => `${id}/client.js`).join(',')}&rev=${rev}`

function loadCabinetAssembledPlugins(): readonly AssembledPlugin[] {
  const layers = BUNDLE_DIRS.map((dir) => {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as ClientPackageManifest
    const patchDecl = manifest.dsh?.bundle?.patch
    if (patchDecl === undefined) throw new Error(`assembled-web-boot: bundle has no dsh.bundle.patch: ${dir}`)
    return bundlePatchPaths(dir, { patch: patchDecl as string | string[] })
      .flatMap(file => loadOverlayPatches('assembled-web-boot', file))
  })
  const composed = composeEntries(layers)
  const plugins = new Map<string, AssembledPlugin>()
  for (const entry of composed) {
    if (entry.disabled === true || typeof entry.name !== 'string') continue
    const manifestPath = workspacePackageManifests.get(entry.name)
    if (manifestPath === undefined) continue
    const pkg = JSON.parse(readFileSync(manifestPath, 'utf8')) as ClientPackageManifest
    const decl = pkg.dsh?.client
    if (decl?.platform !== 'web') continue
    plugins.set(entry.name, {
      id: entry.name,
      bundlePath: resolveClientBundlePath(manifestPath, pkg),
      url: comboReference([entry.name], 'fx'),
      rev: 'fx',
      ...(decl.inject === undefined ? {} : { inject: decl.inject }),
      ...(decl.external === undefined ? {} : { external: decl.external }),
      ...(decl.immediately === true ? { immediately: true } : {}),
    })
  }
  return orderByModuleGraph([...plugins.values()]).map(({ id }) => {
    const plugin = plugins.get(id)
    if (plugin === undefined) throw new Error(`assembled-web-boot: unknown ordered plugin ${id}`)
    return plugin
  })
}

const PLUGINS = loadCabinetAssembledPlugins()
const BOOTSTRAP_IDS = new Set(['@deepseek-ai/dsh-client-modules'])

const OBSERVER_PLUGIN_ID = '@test/cabinet-assembled-observer'
const OBSERVER_PLUGIN_URL = `plugins/??${OBSERVER_PLUGIN_ID}/client.js&rev=fx`
const OBSERVER_PLUGIN_CODE = `window.__ModuleLoader__.load({ id: ${JSON.stringify(OBSERVER_PLUGIN_ID)}, factory: function () { return { name: 'cabinet-assembled-observer', inject: [], apply: function (ctx) { globalThis.__CABINET_ASSEMBLED_CTX__ = ctx; } }; } });`

const LOCALE_NAVIGATOR_TAG = {
  zh: 'zh-CN',
  'zh-CN': 'zh-CN',
  en: 'en-US',
  de: 'de-DE',
  ja: 'ja-JP',
  fr: 'fr-FR',
  es: 'es-ES',
  ru: 'ru-RU',
  pt: 'pt-BR',
} as const

export type AssembledLocale = keyof typeof LOCALE_NAVIGATOR_TAG

function buildBootGraph(plugins: readonly AssembledPlugin[]): WebBootGraph {
  const bootstrapEntries = plugins.map(p => p.id).filter(id => BOOTSTRAP_IDS.has(id))
  const applicationEntries = [...plugins.map(p => p.id).filter(id => !BOOTSTRAP_IDS.has(id)), OBSERVER_PLUGIN_ID]
  const allEntries: WebBootEntry[] = [
    ...plugins.map(({ bundlePath: _bundlePath, ...rest }) => rest),
    { id: OBSERVER_PLUGIN_ID, url: OBSERVER_PLUGIN_URL, rev: 'fx' },
  ]
  return {
    rev: 'fx',
    entries: allEntries,
    batches: [
      ...(bootstrapEntries.length === 0 ? [] : [{
        phase: 'bootstrap' as const,
        url: comboReference(bootstrapEntries, 'fx'),
        rev: 'fx',
        entries: bootstrapEntries,
      }]),
      ...(applicationEntries.length === 0 ? [] : [{
        phase: 'application' as const,
        url: comboReference(applicationEntries, 'fx'),
        rev: 'fx',
        entries: applicationEntries,
      }]),
    ],
  }
}

function buildBundleTable(graph: WebBootGraph, plugins: readonly AssembledPlugin[]): Map<string, string> {
  const byUrl = new Map(plugins.map(p => [p.url, readFileSync(p.bundlePath, 'utf8')]))
  // DSH 0.3.0 client bundles may split package-local chunks (`client.<name>.js`); the module system
  // resolves them as `<bundle dir>/<id>/<chunk>?rev=...`. Register every sibling chunk for every plugin.
  for (const plugin of plugins) {
    const dir = dirname(plugin.bundlePath)
    const row = { id: plugin.id, url: plugin.url }
    for (const fileName of readdirSync(dir)) {
      if (!/^client\.[^/]+\.js$/.test(fileName)) continue
      const marker = '/??'
      const resourceStart = plugin.url.indexOf(marker)
      const revisionStart = plugin.url.indexOf('&rev=', resourceStart + marker.length)
      if (resourceStart < 0 || revisionStart < 0) continue
      const chunkUrl = `${plugin.url.slice(0, resourceStart)}/${row.id}/${fileName}?${plugin.url.slice(revisionStart + 1)}`
      byUrl.set(chunkUrl, readFileSync(join(dir, fileName), 'utf8'))
    }
  }
  byUrl.set(OBSERVER_PLUGIN_URL, OBSERVER_PLUGIN_CODE)
  for (const batch of graph.batches) {
    byUrl.set(batch.url, batch.entries.map((id) => {
      if (id === OBSERVER_PLUGIN_ID) return OBSERVER_PLUGIN_CODE
      const plugin = plugins.find(p => p.id === id)
      if (plugin === undefined) throw new Error(`assembled-web-boot: batch names unknown plugin ${id}`)
      const code = byUrl.get(plugin.url)
      if (code === undefined) throw new Error(`assembled-web-boot: missing code for ${id}`)
      return code
    }).join('\n;\n'))
  }
  return byUrl
}

class ResizeObserverStub {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}

class EventSourceStub {
  addEventListener(): void {}
  close(): void {}
}

export interface CabinetFetchResponder {
  (url: string, init?: RequestInit): Response | Promise<Response>
}

export interface MountCabinetAssembledOptions {
  readonly locale?: AssembledLocale
  readonly basePath?: string
  readonly extraRemote?: RemoteTable
  readonly cabinetFetch?: CabinetFetchResponder
}

export interface AssembledClientContextObserver {
  readonly get?: (service: string) => unknown
}

export interface MountedCabinetAssembled {
  readonly mock: RemoteMock
  readonly pluginIds: readonly string[]
  readonly fetchCalls: readonly { readonly url: string; readonly method: string }[]
  readonly root: HTMLElement
  readonly ctx: () => AssembledClientContextObserver | undefined
  readonly dispose: () => Promise<void>
}

export function defaultCabinetStateFixture(lang = 'zh-CN'): Record<string, unknown> {
  const isZh = lang === 'zh' || lang === 'zh-CN'
  return {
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
          displayName: isZh ? '私人主理人' : 'Chief Advisor',
          roleSummary: isZh ? '统筹协调与专事派发' : 'Coordination and specialist routing',
          preset: 'cabinet-general',
          clearance: 'confidential',
          primary: true,
          canDispatch: true,
          canConsult: ['finance'],
          authorizedDirs: [],
          skills: ['decision-routing'],
          currentSessionId: 'sess-chief-assembled',
        },
        {
          id: 'finance',
          displayName: isZh ? '财务与数据官' : 'Finance Officer',
          roleSummary: isZh ? '离线核算与确定性算术校验' : 'Offline deterministic financial calculation',
          preset: 'cabinet-sealed',
          clearance: 'confidential',
          canDispatch: false,
          canConsult: [],
          authorizedDirs: [],
          skills: ['project-economics'],
          currentSessionId: 'sess-finance-assembled',
        },
      ],
    },
    conflicts: [],
    auditTail: [],
    deliverables: [],
    schedulesBySeat: {},
    knowledgeBySeat: {},
    seatBlankById: { chief: true, finance: true },
    primaryTopicSessionIds: [],
    matters: [],
    turnIntentBySession: {},
    activeDispatches: [],
    recentDispatches: [],
    memoryProposals: [],
    memoryProposalHistory: [],
    growthProposals: [],
    inboxArrivals: [],
    routines: [],
  }
}

let unmountCurrent: (() => Promise<void>) | undefined
let currentMock: RemoteMock | undefined
let bootWarnings: string[] = []

export function installCabinetAssembledBootEnv(): void {
  if (typeof Element.prototype.scrollIntoView !== 'function') {
    Element.prototype.scrollIntoView = () => {}
  }
  if (typeof Range !== 'undefined' && typeof Range.prototype.getBoundingClientRect !== 'function') {
    Range.prototype.getBoundingClientRect = () => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}),
    })
  }
  let fontsDescriptor: PropertyDescriptor | undefined
  let restoreWarn: (() => void) | undefined

  beforeEach(() => {
    bootWarnings = []
    const origWarn = console.warn.bind(console)
    const spy = vi.spyOn(console, 'warn').mockImplementation((msg?: unknown, ...rest: unknown[]) => {
      if (typeof msg === 'string' && msg.startsWith('web boot: warning')) bootWarnings.push(msg)
      origWarn(msg, ...rest)
    })
    restoreWarn = () => { spy.mockRestore() }
    fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts')
    Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() })
    localStorage.clear()
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    vi.stubGlobal('EventSource', EventSourceStub)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => { cb(0) }, 0) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { clearTimeout(id) })
  })

  afterEach(async () => {
    const win = window as FixtureWindow
    const failures: unknown[] = []
    try {
      await act(async () => { await unmountCurrent?.() })
    } catch (error) {
      failures.push(error)
    }
    try {
      currentMock?.assertNoUnmatched()
    } catch (error) {
      failures.push(error)
    }
    unmountCurrent = undefined
    currentMock = undefined
    delete (globalThis as { __CABINET_ASSEMBLED_CTX__?: unknown }).__CABINET_ASSEMBLED_CTX__
    cleanup()
    delete win.__DSH_BOOT__
    delete win.__ModuleLoader__
    delete win.__DSH_TRANSPORT__
    document.body.innerHTML = ''
    document.head.querySelectorAll('style[data-plugin], style[data-dsha-theme]').forEach((el) => { el.remove() })
    document.title = ''
    history.replaceState(null, '', '/')
    const ownNavigator = navigator as unknown as Record<string, unknown>
    delete ownNavigator.languages
    delete ownNavigator.language
    vi.unstubAllGlobals()
    if (fontsDescriptor === undefined) Reflect.deleteProperty(document, 'fonts')
    else Object.defineProperty(document, 'fonts', fontsDescriptor)
    restoreWarn?.()
    restoreWarn = undefined
    if (bootWarnings.length > 0) {
      failures.push(new Error(`assembled-web-boot: every enabled entry must activate\n${bootWarnings.join('\n')}`))
    }
    if (failures.length > 0) throw new AggregateError(failures, 'assembled-web-boot teardown failed')
  })
}

export function mountCabinetAssembledApp(options: MountCabinetAssembledOptions = {}): MountedCabinetAssembled {
  const rawLocale = options.locale ?? 'en'
  const dshLang = rawLocale === 'zh-CN' ? 'zh' : rawLocale
  const navLang = LOCALE_NAVIGATOR_TAG[rawLocale]
  Object.defineProperty(navigator, 'languages', { value: [navLang], configurable: true })
  Object.defineProperty(navigator, 'language', { value: navLang, configurable: true })

  const mock = RemoteMock.create().load(remoteDefaultResponses).load({
    unary: {
      'settings/describe': ok({
        writable: true,
        hasDocument: true,
        namespaces: [
          {
            ns: 'locale',
            schema: { type: 'object', dict: { preference: { type: 'string' } } },
            value: { preference: dshLang },
            autoGenerate: false, applies: 'live', secrets: [], revision: 0,
          },
          {
            ns: WELCOME_NOTICE_SETTINGS_NAMESPACE,
            schema: { type: 'object', dict: { [WELCOME_NOTICE_ACK_FIELD]: { type: 'string' } } },
            value: { [WELCOME_NOTICE_ACK_FIELD]: WELCOME_NOTICE_VERSION },
            autoGenerate: false, applies: 'live', secrets: [], revision: 0,
          },
        ],
      }),
      'commands/list': ok({ commands: [] }),
      'schedule/list': ok({ items: [] }),
      'pluginInventory/list': ok({ entries: [] }),
    },
  })
  if (options.extraRemote !== undefined) mock.load(options.extraRemote)
  currentMock = mock

  const fetchCalls: Array<{ readonly url: string; readonly method: string }> = []
  const cabinetFetch: CabinetFetchResponder = options.cabinetFetch ?? ((url) => {
    if (url.includes('api/cabinet.state')) {
      return new Response(JSON.stringify(defaultCabinetStateFixture(dshLang)), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    fetchCalls.push({ url, method: init?.method ?? 'GET' })
    return Promise.resolve(cabinetFetch(url, init))
  })

  const win = window as FixtureWindow
  win.__DSH_TRANSPORT__ = { rpc: mock.rpc }
  history.replaceState(null, '', options.basePath ?? '/')
  const root = document.createElement('div')
  root.id = 'root'
  document.body.appendChild(root)

  const graph = buildBootGraph(PLUGINS)
  const bundles = buildBundleTable(graph, PLUGINS)
  win.__DSH_BOOT__ = graph
  const [facadeRow] = bootInjections(win.__DSH_BOOT__)
  if (facadeRow?.kind !== 'script') throw new Error('assembled-web-boot: missing ModuleLoader facade row')
  ;(0, eval)(facadeRow.text)
  const bootstrapUrl = graph.batches.find(b => b.phase === 'bootstrap')?.url
  const bootstrapCode = bootstrapUrl === undefined ? undefined : bundles.get(bootstrapUrl)
  if (bootstrapCode === undefined) throw new Error('assembled-web-boot: missing bootstrap batch')
  ;(0, eval)(bootstrapCode)

  let entryInstance: AppWebEntry | undefined
  act(() => {
    const entry = new AppWebEntry(root, {
      loadBundle: async (url) => {
        const code = bundles.get(url)
        if (code === undefined) throw new Error(`assembled-web-boot: missing built bundle ${url}`)
        ;(0, eval)(code)
      },
    })
    entryInstance = entry
    void entry.run()
    unmountCurrent = async () => {
      if (entryInstance === undefined) return
      const target = entryInstance
      entryInstance = undefined
      await target.dispose()
    }
  })

  return {
    mock,
    pluginIds: PLUGINS.map(p => p.id),
    fetchCalls,
    root,
    ctx: () => (globalThis as { __CABINET_ASSEMBLED_CTX__?: AssembledClientContextObserver }).__CABINET_ASSEMBLED_CTX__,
    dispose: async () => {
      await act(async () => { await unmountCurrent?.() })
      unmountCurrent = undefined
    },
  }
}
