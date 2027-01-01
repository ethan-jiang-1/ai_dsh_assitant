/**
 * Rung 4 — REAL composition: the shipped `packages/dsh-smart-assistant/patches/{cabinet-core,executive-shell}.patch.yml` applied by
 * the real Cordis Loader over a test-only `cordis.yml`, with the plugin imported by its **bare package
 * name** so `exports["."]` resolves to the built `lib/index.js` — the plane a real profile uses.
 *
 * Why this file exists (gap closed): `tests/host/helpers/real-cabinet-harness.ts` hand-mounts the
 * plugin by relative source path, so it cannot see (a) the published export map, (b) `Loader`'s
 * `unwrapExports` on the ESM namespace, (c) default config derivation from `DSH_HOME`, or (d) whether
 * the rows of the shipped patch file mount at all. `pnpm release-smoke` proves those against a real
 * installed tarball, but only at the release floor; this spec puts the same plane in the PR lane
 * (vendor/dsh policy: "boot test-only cordis.yml through Loader and app/process").
 *
 * Deliberately out of scope here — recorded in the backlog card, not silently dropped:
 * - Per-tier tool enumeration needs the launcher-supplied `dshHome` / `agentsHome` config that only a
 *   full profile closure provides; tier isolation is currently evidenced at rungs 2/5 through the
 *   harness (`prompt-and-schema-snapshot.spec.ts`) and at the release floor (`release-smoke`).
 * - `cabinet-roster` is a Web-only row and stays pending without `sessionController` — asserting its
 *   absence *is* the headless contract, not a gap.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { bundlePatchPaths, boot, composeEntries, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { installLlmReplay } from '@deepseek-ai/dsh-llm-replay'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '../../packages/dsh-smart-assistant/src/host/service.ts'
import { HEADLESS_CODING_ROWS, headlessOverlayRefusal } from '../../packages/dsh-smart-assistant/src/host/headless-guard.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { buildReplaySessionJsonl, textStreamChunks } from './helpers/real-cabinet-harness.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant')
const BUNDLE_MANIFEST = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8')) as {
  dsh: { bundle: { patch: string | string[] } }
}
const SHIPPED_PATCH_PATHS = bundlePatchPaths(BUNDLE_DIR, BUNDLE_MANIFEST.dsh.bundle)
const POWER_USER_OVERLAY_PATH = join(REPO_ROOT, 'tools', 'dev', 'overlays', 'power-user.overlay.yml')
const loadShippedBundlePatches = (scope: string): ReturnType<typeof loadOverlayPatches> =>
  SHIPPED_PATCH_PATHS.flatMap(file => loadOverlayPatches(scope, file))
const loadVendorBundlePatches = (scope: string, name: 'base' | 'headless'): ReturnType<typeof loadOverlayPatches> => {
  const dir = join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', name)
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    dsh: { bundle: { patch: string | string[] } }
  }
  return bundlePatchPaths(dir, manifest.dsh.bundle).flatMap(file => loadOverlayPatches(scope, file))
}
/** The single-source headless overlay (`packages/dsh-smart-assistant/headless.patch.yml`, BUG-172). */
const HEADLESS_OVERLAY_PATH = join(BUNDLE_DIR, 'headless.patch.yml')
/** The vendor planes the overlay patches, read as the rename/typo guard for every disabled row id. */
const VENDOR_PLANE_PATCHES = [
  join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'base', 'cordis.patch.yml'),
  join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'headless', 'cordis.patch.yml'),
] as const
/** Independent oracle: do not derive this from the production guard or the overlay. */
const EXPECTED_HEADLESS_CODING_ROWS = [
  'tool-bash',
  'tool-pwsh',
  'tool-jobs',
  'tool-web',
  'plan-mode',
  'tool-subagent-fork',
  'tool-subagent-control',
  'tool-goal',
  'command-goal',
  'command-compact',
  'tool-agent-team',
  'tool-plugin-manager',
] as const
const TMP_ROOT = join(REPO_ROOT, 'runtime', 'tmp', 'vitest')

/** One test-only plane row: id, package name, and optional raw YAML `config:` block. */
type PlaneRow = readonly [id: string, name: string, config?: string]

/** Host-plane rows the shipped patch overrides or that the plugin injects; every name resolves locally. */
const HOST_PLANE: ReadonlyArray<PlaneRow> = [
  ['tools', '@deepseek-ai/dsh-tools'],
  ['tool-registry-native', '@deepseek-ai/dsh-tool-registry-native'],
  ['system-prompt', '@deepseek-ai/dsh-system-prompt'],
  ['session', '@deepseek-ai/dsh-session-store'],
  ['session-data-persisted', '@deepseek-ai/dsh-session-data-persisted'],
  ['session-projection', '@deepseek-ai/dsh-session-projection'],
  ['agents', '@deepseek-ai/dsh-agent'],
  ['agent-loop', '@deepseek-ai/dsh-agent-loop'],
  ['llm', '@deepseek-ai/dsh-llm'],
  ['agent-preset-registry', '@deepseek-ai/dsh-agent-preset-registry'],
  ['commands', '@deepseek-ai/dsh-commands'],
  ['fs', '@deepseek-ai/dsh-fs-local'],
  ['working-directory', '@deepseek-ai/dsh-working-directory'],
  ['skill', '@deepseek-ai/dsh-skill'],
  ['tool-skill', '@deepseek-ai/dsh-tool-skill'],
  ['tool-fs', '@deepseek-ai/dsh-tool-fs'],
  ['time-context', '@deepseek-ai/dsh-time-context'],
]

const booted: Array<{ dispose(): Promise<void> }> = []
const tempDirs: string[] = []

afterEach(async () => {
  for (const ctx of booted.splice(0)) await ctx.dispose().catch(() => {})
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeHome(label: string): string {
  const home = join(TMP_ROOT, `boot-${label}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(home, { recursive: true })
  tempDirs.push(home)
  return home
}

function writeHostPlaneConfig(home: string, plane: ReadonlyArray<PlaneRow> = HOST_PLANE): string {
  const configPath = join(home, 'cordis.yml')
  const rows = plane.map(([id, name, config]) => {
    const block = config ?? (id === 'fs' ? `  config:\n    cwd: '${join(home, 'desk')}'` : '')
    return `- id: ${id}\n  name: '${name}'${block === '' ? '' : `\n${block}`}`
  })
  writeFileSync(configPath, `${rows.join('\n')}\n`, 'utf8')
  return configPath
}

async function bootPlaneAt(
  home: string,
  patches: ReturnType<typeof loadOverlayPatches>,
  plane: ReadonlyArray<PlaneRow> = HOST_PLANE,
) {
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const configPath = writeHostPlaneConfig(home, plane)
    const ctx = await boot('cabinet-composition', configPath, patches, () => {}, pathToFileURL(join(BUNDLE_DIR, 'package.json')).href)
    booted.push({ dispose: () => ctx.fiber.dispose() })
    return { ctx, home }
  } finally {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = savedHome
  }
}

async function bootPlane(
  label: string,
  patches: ReturnType<typeof loadOverlayPatches>,
  plane: ReadonlyArray<PlaneRow> = HOST_PLANE,
) {
  return bootPlaneAt(makeHome(label), patches, plane)
}

async function bootHostPlane(label: string, withPatch: boolean) {
  return bootPlane(label, withPatch ? loadShippedBundlePatches('cabinet-composition') : [])
}

/** Simulate `dsh plugin add` into a profile: the overlay's `!!js` roots resolve from here. */
function linkProfilePackage(home: string, name: string, target: string): void {
  const link = join(home, 'node_modules', ...name.split('/'))
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(target, link, 'dir')
}

/** The assembled model-facing system prompt for one ephemeral agent in a booted plane. */
async function assembledPrompt(ctx: Context, options: { readonly sessionId: string; readonly cwd: string }): Promise<string> {
  const handle = await ctx.agents.create({
    sessionId: SessionId(options.sessionId),
    meta: { cwd: options.cwd },
    agentOptions: { provider: 'mock', model: 'mock' },
  })
  try {
    const assembled = await ctx.systemPrompt.assemble(assembleContextFor(handle.agent))
    return assembled.sections
      .map(section => typeof section.text === 'string' ? section.text : '')
      .join('\n\n')
  } finally {
    await handle.dispose()
  }
}

describe('shipped composition boots through the real Loader (REAL composition)', () => {
  it('resolves the bare package name through its export map to the built lib entry', () => {
    const resolveFromBundle = createRequire(pathToFileURL(join(BUNDLE_DIR, 'package.json')))
    const resolved = resolveFromBundle.resolve('dsh-smart-assistant')
    expect(resolved.replaceAll('\\', '/')).toMatch(/packages\/dsh-smart-assistant\/lib\/index\.js$/)
  })

  it('mounts cabinet-host from the shipped patch with default config derived from DSH_HOME, and registers the three tiers with cabinet-general as default', async () => {
    const { ctx, home } = await bootHostPlane('patched', true)

    expect(ctx.get('cabinetHost'), 'cabinet-host must be ACTIVE after the real patch applies').toBeDefined()
    expect(ctx.get('cabinetBrain'), 'brain hooks are provided by the same entry').toBeDefined()
    expect(ctx.get('cabinetGrowth'), 'growth coordinator is provided by cabinet-host in both Web and headless').toBeDefined()

    // Default config derivation: no `dataDir` in the patch, so the service must land inside the
    // sealed DSH home of this test rather than the developer's `~/.dsh`.
    const host = ctx.get('cabinetHost') as { dataDir: string; deskDir: string }
    expect(host.dataDir.startsWith(home)).toBe(true)
    expect(host.deskDir.startsWith(home)).toBe(true)

    // The patch's `agent-preset-registry` config override supplies the default tier.
    const presets = await ctx.agentPresets.list()
    expect(presets.map(p => p.id).sort()).toEqual(['cabinet-external', 'cabinet-general', 'cabinet-sealed'])
    expect(ctx.agentPresets.defaultId).toBe('cabinet-general')

    // `cabinet-roster` is Web-only: without `sessionController` it can never activate. The headless
    // overlay disables the same row, so asserting the absence pins that contract.
    expect(ctx.get('cabinetRoster')).toBeUndefined()
  })

  it('S2 Rung 4: disableNativeTools prunes preset-ancestor tools (tool-schedule) via DSH tools.restrict(), hides prompt section, keeps peer intact, and unwinds on dispose', async () => {
    const home = makeHome('preset-restrict')
    const savedAgentsHome = process.env.DSH_AGENTS_HOME
    process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
    mkdirSync(join(home, 'agents-home'), { recursive: true })
    installProfileClosure(home)
    try {
      const schedulePlane: ReadonlyArray<PlaneRow> = [
        ...HOST_PLANE,
        ['session-persistence-jsonl', '@deepseek-ai/dsh-session-persistence-jsonl', `  config:\n    root: '${join(home, 'sessions')}'`],
        ['storage', '@deepseek-ai/dsh-storage'],
        ['storage-json', '@deepseek-ai/dsh-storage-json', `  config:\n    root: '${join(home, 'storages')}'`],
        ['storage-domain', '@deepseek-ai/dsh-storage-domain', '  config:\n    backend: json'],
        ['subprocess', '@deepseek-ai/dsh-subprocess-local'],
        ['user-questions', '@deepseek-ai/dsh-user-questions'],
        ['subagent', '@deepseek-ai/dsh-subagent'],
        ['subagent-spawn-in-process', '@deepseek-ai/dsh-subagent-spawn-in-process'],
        ['token-meter', '@deepseek-ai/dsh-token-meter'],
        ['schedule', '@deepseek-ai/dsh-schedule'],
      ]
      const { ctx } = await bootPlaneAt(home, loadShippedBundlePatches('cabinet-composition'), schedulePlane)
      const presets = await ctx.agentPresets.list()
      const generalMeta = presets.find(p => p.id === 'cabinet-general')
      expect(generalMeta).toBeDefined()
      expect(generalMeta?.broken).toBeUndefined()

      const host = ctx.get('cabinetHost')!
      const manifest = host.getManifest()
      const baseSeat = manifest.seats.find(s => s.preset === 'cabinet-general' && s.primary !== true)!
      const restrictedSid = 'r4-restricted-1'
      const peerSid = 'r4-peer-1'
      const restrictedSeat = {
        ...baseSeat,
        id: 'restricted-planner',
        displayName: '受限日程幕僚',
        primary: false,
        canDispatch: false,
        canConsult: [],
        currentSessionId: restrictedSid,
        capabilities: {
          tools: { fsMode: 'read-write' as const, disableNativeTools: ['schedule_create', 'schedule_edit'] },
        },
      }
      const peerSeat = {
        ...baseSeat,
        id: 'unrestricted-peer',
        displayName: '完整日程幕僚',
        primary: false,
        canDispatch: false,
        canConsult: [],
        currentSessionId: peerSid,
        capabilities: { tools: { fsMode: 'read-write' as const } },
      }
      host.commitManifest({ ...manifest, seats: [...manifest.seats, restrictedSeat, peerSeat] }, manifest.revision)

      const restricted = await ctx.agents.create({
        sessionId: SessionId(restrictedSid),
        meta: { cwd: host.deskDir },
        setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'cabinet-general') },
        agentOptions: { provider: 'mock', model: 'mock' },
      })
      const peer = await ctx.agents.create({
        sessionId: SessionId(peerSid),
        meta: { cwd: host.deskDir },
        setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'cabinet-general') },
        agentOptions: { provider: 'mock', model: 'mock' },
      })
      try {
        // 1. Restricted seat drops schedule_create & schedule_edit at wire schema level while keeping schedule_list
        const restrictedSchemas = ctx.tools.getAll(restricted.agent).map(s => s.name)
        expect(restrictedSchemas).not.toContain('schedule_create')
        expect(restrictedSchemas).not.toContain('schedule_edit')
        expect(restrictedSchemas).toContain('schedule_list')
        expect(restrictedSchemas).toContain('read')

        // 2. Native tool:schedule prompt section auto-hides when schedule_create & schedule_edit are restricted
        const restrictedPrompt = await ctx.systemPrompt.assemble(assembleContextFor(restricted.agent))
        const nonEmptyRestrictedSchedule = restrictedPrompt.sections.filter(
          s => s.name === 'tool:schedule' && typeof s.text === 'string' && s.text.trim() !== '',
        )
        expect(nonEmptyRestrictedSchedule).toHaveLength(0)

        // 3. Direct tool execution on restricted seat fails
        const denied = await executeSingleTool(ctx, {
          callId: ToolCallId('r4-deny-schedule-create'),
          name: 'schedule_create',
          arguments: { title: 'x', prompt: 'y', rrule: 'FREQ=DAILY', target: 'session' },
          agent: restricted.agent,
          signal: new AbortController().signal,
        })
        expect(denied.isError).toBe(true)

        // 4. Peer seat on the same cabinet-general tier keeps schedule_create, schedule_edit, and tool:schedule
        const peerSchemas = ctx.tools.getAll(peer.agent).map(s => s.name)
        expect(peerSchemas).toEqual(expect.arrayContaining(['schedule_create', 'schedule_edit', 'schedule_list']))
        const peerPrompt = await ctx.systemPrompt.assemble(assembleContextFor(peer.agent))
        const nonEmptyPeerSchedule = peerPrompt.sections.filter(
          s => s.name === 'tool:schedule' && typeof s.text === 'string' && s.text.trim() !== '',
        )
        expect(nonEmptyPeerSchedule.length).toBeGreaterThan(0)

        // 5. HMR safety: disposing cabinet-host restores the preset-ancestor tools cleanly
        const hostEntry = [...ctx.loader.entries()].find(entry => entry.options.id === 'cabinet-host')
        expect(hostEntry?.fiber).toBeDefined()
        await hostEntry?.fiber?.dispose()
        const unwoundSchemas = ctx.tools.getAll(restricted.agent).map(s => s.name)
        expect(unwoundSchemas).toEqual(expect.arrayContaining(['schedule_create', 'schedule_edit']))
      } finally {
        await restricted.dispose()
        await peer.dispose()
      }
    } finally {
      if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
      else process.env.DSH_AGENTS_HOME = savedAgentsHome
    }
  })

  it('attaches the cabinet tools to a live agent through the registered entry points', async () => {
    const { ctx } = await bootHostPlane('tools', true)
    const handle = await ctx.agents.create({
      sessionId: SessionId('composition-agent-1'),
      meta: { cwd: process.env.DSH_HOME ?? '' },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const names = ctx.tools.getAll(handle.agent).map(schema => schema.name).sort()
      // Always bound by `installVerifyTools` for every cabinet tier.
      expect(names).toEqual(expect.arrayContaining(['read_document', 'verify_deliverable']))
      // `HOST_PLANE` omits `session-query-sqlite`, yet `verify-tool.ts` still registers `session_recall`
      // for `cabinet-general` seats regardless of whether `sessionQuery` is present (returning
      // unavailable at execution time when absent). Positive SQLite coverage lives in
      // `cabinet-real-controller-seams.spec.ts`.
      expect(ctx.get('sessionQuery')).toBeUndefined()
      expect(names).toContain('session_recall')
    } finally {
      await handle.dispose()
    }
  })

  it('negative control: without the patch the same composition has no cabinet service and no cabinet tools', async () => {
    const { ctx } = await bootHostPlane('unpatched', false)
    expect(ctx.get('cabinetHost')).toBeUndefined()
    expect(ctx.get('cabinetBrain')).toBeUndefined()
    expect(ctx.get('cabinetGrowth')).toBeUndefined()
    const handle = await ctx.agents.create({
      sessionId: SessionId('composition-agent-2'),
      meta: { cwd: process.env.DSH_HOME ?? '' },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const names = ctx.tools.getAll(handle.agent).map(schema => schema.name).sort()
      expect(names).not.toContain('read_document')
      expect(names).not.toContain('verify_deliverable')
      expect(names).not.toContain('session_recall')
    } finally {
      await handle.dispose()
    }
  })
})

/**
 * BUG-172: `headless-runner` never consumes `agent-preset-registry`, so the `dev-task` profile only
 * honours the cabinet surface when `packages/dsh-smart-assistant/headless.patch.yml` states it for the
 * root plane. These specs pin that overlay two ways: the patch list itself (ids + exact parity with
 * the `cabinet-general` preset) and a REAL boot of the headless-shaped plane, where the leaked
 * `AGENTS.md`, the leaked developer skills and the coding persona must all be gone.
 */

/**
 * A reduced headless-shaped fixture: `HOST_PLANE` with the `dsh-headless` bundle patch's coding
 * persona plus the three model-facing rows the overlay rewrites. It is intentionally not the
 * complete base+headless composition (it omits e.g. base `tool-subagent`); the real composition
 * is covered by the `real base+headless` boot below.
 */
const HEADLESS_PLANE: ReadonlyArray<PlaneRow> = [
  ...HOST_PLANE.map((row): PlaneRow => row[0] === 'system-prompt'
    ? ['system-prompt', row[1], "  config:\n    personaPrefix: 'You are a coding agent powered by the {{model}} model.'"]
    : row),
  ['working-directory', '@deepseek-ai/dsh-working-directory'],
  ['agent-instructions', '@deepseek-ai/dsh-agent-instructions', '  config:\n    maxBytes: 65536'],
  ['skill-filesystem', '@deepseek-ai/dsh-skill-filesystem'],
]

const overlayPatch = (): ReturnType<typeof loadOverlayPatches> =>
  loadOverlayPatches('dev-task', HEADLESS_OVERLAY_PATH)

/** The `cabinet-general` preset rows from the shipped bundle patch. */
function cabinetGeneralPlugins(): Array<{ id?: string; config?: unknown }> {
  const presets = loadShippedBundlePatches('shipped')
    .flatMap(patch => patch.insert ?? [])
    .filter(row => row.id === 'preset-cabinet-general')
  expect(presets).toHaveLength(1)
  return ((presets[0]?.config as { plugins?: Array<{ id?: string; config?: unknown }> }).plugins ?? [])
}

/**
 * A repository ancestor of a `.cabinet-desk` desk: `AGENTS.md` plus a developer skill reachable
 * through the project root — exactly the shape the card measured
 * (`AGENT_INSTRUCTIONS leaked AGENTS.md?: true`, `dev-startup?: true`).
 */
function makeRepoWithDesk(home: string): { readonly repo: string; readonly desk: string } {
  const repo = join(home, 'repo')
  const desk = join(repo, 'desk')
  mkdirSync(join(repo, '.git'), { recursive: true })
  mkdirSync(join(repo, '.agents', 'skills', 'dev-startup'), { recursive: true })
  mkdirSync(desk, { recursive: true })
  writeFileSync(join(repo, '.agents', 'skills', 'dev-startup', 'SKILL.md'), '---\nname: dev-startup\ndescription: leaked developer skill\n---\nbody\n', 'utf8')
  writeFileSync(join(repo, 'AGENTS.md'), 'BUG172_REPO_AGENTS_MARKER maintainer rules\n', 'utf8')
  writeFileSync(join(desk, '.cabinet-desk'), '', 'utf8')
  return { repo, desk }
}

/** Simulate `dsh plugin add` into a profile: the overlay's `!!js` roots resolve from here. */
function installProfileClosure(home: string): void {
  const resolveFromBundle = createRequire(pathToFileURL(join(BUNDLE_DIR, 'package.json')))
  linkProfilePackage(home, 'dsh-smart-assistant', BUNDLE_DIR)
  linkProfilePackage(home, '@deepseek-ai/dsh-home-paths', dirname(resolveFromBundle.resolve('@deepseek-ai/dsh-home-paths/package.json')))
  linkProfilePackage(home, '@deepseek-ai/dsh-skill-filesystem', dirname(resolveFromBundle.resolve('@deepseek-ai/dsh-skill-filesystem/package.json')))
}

/**
 * Full installed-profile closure for booting the real `dsh-base` + `dsh-headless` bundle plane.
 * The reduced `HOST_PLANE` fixture only links the few rows it mounts; the real base plane needs
 * the complete base dependency closure plus the three packages it leaves to the profile.
 */
function installBaseHeadlessClosure(home: string): void {
  linkProfilePackage(home, 'dsh-smart-assistant', BUNDLE_DIR)
  const baseScope = join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'base', 'node_modules', '@deepseek-ai')
  const linked = new Set(readdirSync(baseScope))
  for (const name of linked) linkProfilePackage(home, `@deepseek-ai/${name}`, join(baseScope, name))
  const extra: ReadonlyArray<readonly [string, string]> = [
    ['dsh-home-paths', join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'util', 'home-paths')],
    ['dsh-headless', join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'headless')],
    ['dsh-agent-preset', join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'preset', 'agent-preset')],
  ]
  for (const [name, dir] of extra) {
    if (!linked.has(name)) linkProfilePackage(home, `@deepseek-ai/${name}`, dir)
  }
  writeFileSync(join(home, 'package.json'), `${JSON.stringify({ name: 'headless-real-composition-test', private: true })}\n`, 'utf8')
  writeFileSync(join(home, 'cordis.yml'), '[]\n', 'utf8')
}

async function bootRealBaseHeadless(home: string, withOverlay: boolean) {
  installBaseHeadlessClosure(home)
  return boot(
    'real-headless-composition',
    join(home, 'cordis.yml'),
    [
      ...loadVendorBundlePatches('real-headless', 'base'),
      ...loadVendorBundlePatches('real-headless', 'headless'),
      ...loadShippedBundlePatches('cabinet-composition'),
      ...(withOverlay ? overlayPatch() : []),
      { id: 'headless-runner', disabled: true },
    ],
    (owner) => {
      const provideSvc = (key: string, value: unknown): void => { owner.provide(key, value) }
      provideSvc('cmdlineArgs', { get: () => ['probe'] })
      provideSvc('appExit', (code: number) => {
        throw new Error(`unexpected headless appExit(${String(code)})`)
      })
    },
    pathToFileURL(join(home, 'package.json')).href,
  )
}

describe('dev-task headless overlay honours the cabinet-general tier (BUG-172)', () => {
  it('disables exactly the coding rows, and every id still exists in the vendor plane', () => {
    const disabled = overlayPatch()
      .filter(patch => patch.disabled === true)
      .map(patch => String(patch.id))
      .sort()
    // `cabinet-roster` is Web-only; everything else is a coding-agent tool row.
    expect([...HEADLESS_CODING_ROWS].sort()).toEqual([...EXPECTED_HEADLESS_CODING_ROWS].sort())
    expect(disabled).toEqual([...EXPECTED_HEADLESS_CODING_ROWS, 'cabinet-roster'].sort())

    const vendorIds = new Set<string>()
    for (const file of VENDOR_PLANE_PATCHES) {
      for (const patch of loadOverlayPatches('vendor', file)) {
        if (typeof patch.id === 'string') vendorIds.add(patch.id)
        for (const row of patch.insert ?? []) if (typeof row.id === 'string') vendorIds.add(row.id)
      }
    }
    for (const id of EXPECTED_HEADLESS_CODING_ROWS) {
      // A patch that targets a renamed row only WARNS and is skipped, so pin the id itself.
      expect(vendorIds.has(id), `${id} is not a vendor row — a rename would silently leave it live`).toBe(true)
    }
    // DSH 0.3.0's base row exists (disabled; enabled by dsh-headless), so the overlay overrides its
    // config instead of inserting a duplicate row.
    expect(overlayPatch().flatMap(patch => patch.insert ?? [])).toEqual([])
    expect(overlayPatch().find(patch => patch.id === 'agent-preset-registry')?.config).toEqual({ default: 'cabinet-general' })
  })

  it('states the cabinet-general persona, instruction boundary and skill roots verbatim', () => {
    const plugins = cabinetGeneralPlugins()
    const row = (id: string): { id?: string; config?: unknown } | undefined => plugins.find(plugin => plugin.id === id)
    const overlayRow = (id: string): { id?: string; config?: unknown } | undefined => overlayPatch().find(patch => patch.id === id)

    // Persona: the headless template's "coding agent" text is replaced by the preset's prefix.
    const persona = row('persona')?.config as { prefix?: string } | undefined
    expect(typeof persona?.prefix).toBe('string')
    expect((overlayRow('system-prompt')?.config as { personaPrefix?: string }).personaPrefix).toBe(persona?.prefix)

    // Instruction boundary: `.cabinet-desk` stops the project-root walk before a repo ancestor.
    const instructions = row('agent-instructions')?.config as { maxBytes?: number; projectRootMarkers?: string[] }
    expect(instructions.projectRootMarkers).toContain('.cabinet-desk')
    expect(overlayRow('agent-instructions')?.config).toEqual(instructions)

    // Skill roots: default roots off (no repo skills, no `~/.agents/skills`), cabinet skills + the
    // bundled advisor skills on. Deep equality also pins the `!!js` expressions.
    const skills = row('skill-filesystem')?.config as { includeDefaultRoots?: boolean }
    expect(skills.includeDefaultRoots).toBe(false)
    expect(overlayRow('skill-filesystem')?.config).toEqual(skills)

    // BUG-393: ask_user_question in cabinet-general runs in timed mode so foreground waits continue instead of wedging.
    expect((row('tool-ask-user')?.config as { mode?: string } | undefined)?.mode).toBe('timed')

    // BUG-390: shipped ./headless.patch.yml is packed, exported, non-empty, and documented for headless installs.
    const pkgManifest = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8')) as {
      readonly files?: readonly string[]
      readonly exports?: Readonly<Record<string, unknown>>
    }
    const shippedHeadless = loadOverlayPatches('shipped-headless', join(BUNDLE_DIR, 'headless.patch.yml'))
    expect(shippedHeadless.length).toBeGreaterThan(0)
    expect(pkgManifest.files).toContain('headless.patch.yml')
    expect(pkgManifest.exports?.['./headless.patch.yml']).toBe('./headless.patch.yml')
    expect(readFileSync(join(BUNDLE_DIR, 'README.md'), 'utf8')).toContain('./headless.patch.yml')

    // Slice 4 (BUG-393): every optional service consumed via `readOptionalService(ctx, '<name>')` across
    // `src/client/` must be explicitly wired in `src/client/index.ts` (either `inject` or `ctx.inject`).
    const clientDir = join(BUNDLE_DIR, 'src', 'client')
    const clientEntry = readFileSync(join(clientDir, 'index.ts'), 'utf8')
    const consumedOptional = new Set<string>()
    const scanClient = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name)
        if (statSync(full).isDirectory()) scanClient(full)
        else if (name.endsWith('.ts') || name.endsWith('.tsx')) {
          const text = readFileSync(full, 'utf8')
          for (const m of text.matchAll(/\breadOptionalService\b/g)) {
            let pos = (m.index ?? 0) + m[0].length
            while (pos < text.length && /\s/.test(text[pos] ?? '')) pos += 1
            if (text[pos] === '<') {
              let depth = 0
              while (pos < text.length) {
                const ch = text[pos]
                if (ch === '<') depth += 1
                else if (ch === '>') { depth -= 1; if (depth === 0) { pos += 1; break } }
                pos += 1
              }
            }
            const callMatch = /^\s*\(\s*[^,()]+,\s*['"]([a-zA-Z0-9_.:]+)['"]\s*\)/.exec(text.slice(pos, pos + 160))
            if (callMatch?.[1]) consumedOptional.add(callMatch[1])
          }
        }
      }
    }
    scanClient(clientDir)
    expect(consumedOptional.size).toBeGreaterThan(0)
    expect(consumedOptional.has('remote:userQuestions'), 'scanner must capture colon-qualified Cordis services').toBe(true)
    for (const svcName of consumedOptional) {
      expect(
        clientEntry.includes(`'${svcName}'`) || clientEntry.includes(`"${svcName}"`),
        `src/client/index.ts must wire optional service "${svcName}" consumed by readOptionalService()`,
      ).toBe(true)
    }
  })

  it('a reduced headless-shaped plane keeps repo AGENTS.md, developer skills and the coding persona out', async () => {
    const home = makeHome('bug172')
    const savedAgentsHome = process.env.DSH_AGENTS_HOME
    process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
    mkdirSync(join(home, 'agents-home'), { recursive: true })
    installProfileClosure(home)
    try {
      // The leaked plane first: the same rows a `dev-task` run composes without the overlay.
      const { ctx } = await bootPlaneAt(home, [], HEADLESS_PLANE)
      const leaked = makeRepoWithDesk(home)
      expect((await ctx.skills.list({ cwd: leaked.desk })).map(skill => skill.name)).toContain('dev-startup')
      expect(await assembledPrompt(ctx, { sessionId: 'bug172-leak', cwd: leaked.desk })).toContain('coding agent')

      // Same reduced fixture + the overlay: prompt/instruction boundary checks only; the real
      // base+headless composition is covered by the boot test below.
      const patchedHome = makeHome('bug172-overlay')
      process.env.DSH_AGENTS_HOME = join(patchedHome, 'agents-home')
      mkdirSync(join(patchedHome, 'agents-home'), { recursive: true })
      installProfileClosure(patchedHome)
      const { ctx: patchedCtx } = await bootPlaneAt(patchedHome, [...loadShippedBundlePatches('cabinet-composition'), ...overlayPatch()], HEADLESS_PLANE)
      const desk = makeRepoWithDesk(patchedHome).desk

      const globalSkillNames = (await patchedCtx.skills.list({ cwd: desk })).map(skill => skill.name)
      expect(globalSkillNames, 'developer skills must not leak through project/user roots').not.toContain('dev-startup')

      const prompt = await assembledPrompt(patchedCtx, { sessionId: 'bug172-patched', cwd: desk })
      expect(prompt).toContain('long-lived personal advisor')
      expect(prompt).not.toContain('coding agent')

      // A real turn: the repo `AGENTS.md` above the desk must never reach the model-facing context.
      const replayDir = join(patchedHome, 'replay')
      mkdirSync(replayDir, { recursive: true })
      const replayFile = join(replayDir, 'session.v4.jsonl')
      writeFileSync(replayFile, buildReplaySessionJsonl([textStreamChunks('ok')], { id: 'bug172-fixture' }), 'utf8')
      const replay = installLlmReplay(patchedCtx, {
        file: replayFile,
        providers: [{
          id: 'mock',
          name: 'Mock',
          models: [{ id: 'mock', name: 'Mock Model', contextWindow: 128_000 }],
        }],
      })
      try {
        const handle = await patchedCtx.agents.create({
          sessionId: SessionId('bug172-turn'),
          meta: { cwd: desk },
          agentOptions: { provider: 'mock', model: 'mock' },
        })
        try {
          const agentSkillNames = (await patchedCtx.skills.list({ cwd: desk, scope: handle.agent })).map(skill => skill.name)
          expect(agentSkillNames, 'developer skills must not leak to the live agent').not.toContain('dev-startup')
          expect(agentSkillNames, 'cabinet-host scoped skill provider must expose cabinet advisor skills to the agent').toContain('decision-routing')
          handle.agent.followup(createUserMessage({
            content: [{ type: 'text', text: 'ping' }],
            source: { kind: 'user' },
          }))
          await handle.agent.whenIdle()
          const instructions = handle.agent.session.snapshotEvents()
            .filter(event => event.type === 'user/message' && (event.data.source as { kind?: string }).kind === 'agent-instructions')
            .map(event => JSON.stringify(event.data))
            .join('\n')
          expect(instructions).not.toContain('BUG172_REPO_AGENTS_MARKER')
        } finally {
          await handle.dispose()
        }
      } finally {
        replay.dispose()
      }
    } finally {
      if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
      else process.env.DSH_AGENTS_HOME = savedAgentsHome
    }
  })

  it('fails closed when a headless composition mounts cabinet-host without the shipped overlay', async () => {
    const home = makeHome('headless-no-overlay')
    const savedAgentsHome = process.env.DSH_AGENTS_HOME
    process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
    mkdirSync(join(home, 'agents-home'), { recursive: true })
    installProfileClosure(home)
    try {
      // DSH 0.3.0's headless plane already carries the base `agent-preset-registry` row; the shipped
      // overlay is what supplies the cabinet person/instruction/skill/tool configuration.
      const { ctx } = await bootPlaneAt(home, loadShippedBundlePatches('cabinet-composition'), HOST_PLANE)
      const hsKey: string = 'headlessStartup'
      ctx.provide(hsKey, { task: 'probe', sessionId: undefined, json: false })
      mkdirSync(join(home, 'desk'), { recursive: true })
      writeFileSync(join(home, 'desk', 'note.md'), 'ok', 'utf8')
      const handle = await ctx.agents.create({
        sessionId: SessionId('headless-guard-missing-overlay'),
        meta: { cwd: join(home, 'desk') },
        agentOptions: { provider: 'mock', model: 'mock' },
      })
      try {
        const result = await executeSingleTool(ctx, {
          callId: ToolCallId('headless-guard-missing-overlay'),
          name: 'read',
          arguments: { file_path: join(home, 'desk', 'note.md') },
          agent: handle.agent,
          signal: new AbortController().signal,
        })
        expect(result.isError).toBe(true)
        expect(JSON.stringify(result.content)).toContain('headless.patch.yml')
      } finally {
        await handle.dispose()
      }
    } finally {
      if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
      else process.env.DSH_AGENTS_HOME = savedAgentsHome
    }
  })

  it('allows headless tools on the reduced plane when the shipped overlay is applied', async () => {
    const home = makeHome('headless-with-overlay')
    const savedAgentsHome = process.env.DSH_AGENTS_HOME
    process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
    mkdirSync(join(home, 'agents-home'), { recursive: true })
    installProfileClosure(home)
    try {
      const plane = HEADLESS_PLANE
      const { ctx } = await bootPlaneAt(
        home,
        [...loadShippedBundlePatches('cabinet-composition'), ...overlayPatch()],
        plane,
      )
      const hsKey: string = 'headlessStartup'
      ctx.provide(hsKey, { task: 'probe', sessionId: undefined, json: false })
      mkdirSync(join(home, 'desk'), { recursive: true })
      writeFileSync(join(home, 'desk', 'note.md'), 'ok', 'utf8')
      const handle = await ctx.agents.create({
        sessionId: SessionId('headless-guard-with-overlay'),
        meta: { cwd: join(home, 'desk') },
        agentOptions: { provider: 'mock', model: 'mock' },
      })
      try {
        const result = await executeSingleTool(ctx, {
          callId: ToolCallId('headless-guard-with-overlay'),
          name: 'read',
          arguments: { file_path: join(home, 'desk', 'note.md') },
          agent: handle.agent,
          signal: new AbortController().signal,
        })
        expect(result.isError).toBe(false)
      } finally {
        await handle.dispose()
      }
    } finally {
      if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
      else process.env.DSH_AGENTS_HOME = savedAgentsHome
    }
  })

  it('a REAL base+headless composition with the shipped overlay passes the guard and can execute read', async () => {
    const home = makeHome('real-headless-base')
    const savedHome = process.env.DSH_HOME
    const savedAgentsHome = process.env.DSH_AGENTS_HOME
    process.env.DSH_HOME = home
    process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
    mkdirSync(join(home, 'agents-home'), { recursive: true })
    try {
      const ctx = await bootRealBaseHeadless(home, true)
      booted.push({ dispose: () => ctx.fiber.dispose() })
      expect(ctx.get('headlessStartup')).toBeDefined()
      expect(ctx.get('cabinetHost')).toBeDefined()
      expect(headlessOverlayRefusal(ctx)).toBeUndefined()

      const rows = [...ctx.loader.entries()].map(entry => entry.options)
      const spawnRow = rows.find(row => row.id === 'tool-subagent')
      expect(spawnRow).toBeDefined()
      expect(spawnRow?.disabled).not.toBe(true)
      expect(rows.find(row => row.id === 'tool-subagent-fork')?.disabled).toBe(true)

      const desk = join(home, 'desk')
      mkdirSync(desk, { recursive: true })
      writeFileSync(join(desk, 'note.md'), 'ok', 'utf8')
      const handle = await ctx.agents.create({
        sessionId: SessionId('real-headless-read'),
        meta: { cwd: desk },
        agentOptions: { provider: 'mock', model: 'mock' },
      })
      try {
        expect(ctx.tools.getAll(handle.agent).map(schema => schema.name)).toContain('subagent')
        const result = await executeSingleTool(ctx, {
          callId: ToolCallId('real-headless-read'),
          name: 'read',
          arguments: { file_path: join(desk, 'note.md') },
          agent: handle.agent,
          signal: new AbortController().signal,
        })
        expect(result.isError).toBe(false)
        expect(JSON.stringify(result.content)).toContain('ok')
      } finally {
        await handle.dispose()
      }
    } finally {
      if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = savedHome
      if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
      else process.env.DSH_AGENTS_HOME = savedAgentsHome
    }
  })

  it('a REAL base+headless composition without the shipped overlay is refused', async () => {
    const home = makeHome('real-headless-no-overlay')
    const savedHome = process.env.DSH_HOME
    const savedAgentsHome = process.env.DSH_AGENTS_HOME
    process.env.DSH_HOME = home
    process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
    mkdirSync(join(home, 'agents-home'), { recursive: true })
    try {
      const ctx = await bootRealBaseHeadless(home, false)
      booted.push({ dispose: () => ctx.fiber.dispose() })
      expect(ctx.get('headlessStartup')).toBeDefined()
      expect(ctx.get('cabinetHost')).toBeDefined()
      expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')

      const desk = join(home, 'desk')
      mkdirSync(desk, { recursive: true })
      writeFileSync(join(desk, 'note.md'), 'ok', 'utf8')
      const handle = await ctx.agents.create({
        sessionId: SessionId('real-headless-no-overlay'),
        meta: { cwd: desk },
        agentOptions: { provider: 'mock', model: 'mock' },
      })
      try {
        const result = await executeSingleTool(ctx, {
          callId: ToolCallId('real-headless-no-overlay'),
          name: 'read',
          arguments: { file_path: join(desk, 'note.md') },
          agent: handle.agent,
          signal: new AbortController().signal,
        })
        expect(result.isError).toBe(true)
        expect(JSON.stringify(result.content)).toContain('headless.patch.yml')
      } finally {
        await handle.dispose()
      }
    } finally {
      if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = savedHome
      if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
      else process.env.DSH_AGENTS_HOME = savedAgentsHome
    }
  })

  it('hoists tool-fs globally with applyPatch=false and explicitly disables ui-agent-team, skill-office, and headless tool-agent-team', async () => {
    const { ctx } = await bootHostPlane('tool-fs-and-022-overrides', true)
    const toolNames = new Set(ctx.tools.getAll().map(s => s.name))
    expect(toolNames.has('read')).toBe(true)
    expect(toolNames.has('write')).toBe(true)
    expect(toolNames.has('edit')).toBe(true)
    expect(toolNames.has('apply_patch')).toBe(false)

    const patchRows = loadShippedBundlePatches('cabinet-composition')
    const disabledIds = new Set(
      patchRows.filter(r => r && typeof r === 'object' && 'disabled' in r && r.disabled === true && 'id' in r).map(r => String(r.id)),
    )
    expect(disabledIds.has('ui-agent-team')).toBe(true)
    expect(disabledIds.has('skill-office')).toBe(true)
    expect(disabledIds.has('permission')).toBe(true)

    const headlessRows = loadOverlayPatches('cabinet-composition', HEADLESS_OVERLAY_PATH)
    const headlessDisabled = new Set(
      headlessRows.filter(r => r && typeof r === 'object' && 'disabled' in r && r.disabled === true && 'id' in r).map(r => String(r.id)),
    )
    expect(headlessDisabled.has('tool-agent-team')).toBe(true)
  })

  it('audits real 3-layer Web bundlePatchPaths composition as a closed-set radar against untriaged upstream host/isolation surfaces', () => {
    const bundleDirs = [
      join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'base'),
      join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'web-app'),
      BUNDLE_DIR,
    ]
    const layers = bundleDirs.map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        dsh?: { bundle?: { patch: string | string[] } }
      }
      return bundlePatchPaths(dir, pkg.dsh!.bundle!).flatMap(file => loadOverlayPatches('closed-set-radar', file))
    })
    const composed = composeEntries(layers)
    const activeIds = new Set(
      composed
        .filter((e): e is typeof e & { readonly id: string } => e.disabled !== true && typeof e.id === 'string' && !e.id.startsWith('preset-'))
        .map(e => e.id),
    )
    const disabledIds = new Set(
      composed.filter((e): e is typeof e & { readonly id: string } => e.disabled === true && typeof e.id === 'string').map(e => e.id),
    )

    // Isolation-critical surfaces that MUST remain disabled in the desktop cabinet Web composition.
    for (const mustDisable of [
      'permission',
      'ui-permission',
      'message-feedback',
      'command-feedback',
      'ui-message-feedback',
      'ui-agent-team',
      'skill-office',
      'cua-runtime',
      'ui-cua',
      'desktop-product-telemetry',
      'product-analytics',
      'session-log-deepseek',
      'session-search-sqlite',
      'session-environment',
      'session-log-download',
      'ui-settings-session-log',
      'ui-plugin-manager',
      'entry-customization',
      'ui-trajectory',
    ]) {
      expect(disabledIds.has(mustDisable), `${mustDisable} must stay disabled in Web composition`).toBe(true)
    }

    // Reviewed closed set of active 0.4.0 host/client entries in the composed 3-layer Web tree
    // (`session-reference` is present and actively fenced by host `ifc-hooks.ts` per BUG-477).
    const reviewedActiveIds = new Set([
      'action-cards', 'agent', 'agent-default-model', 'agent-loop', 'agent-preset-registry',
      'agent-team', 'api-remotes', 'approval', 'attachment-local', 'authentication-token',
      'authorization', 'bash-sandbox', 'cabinet-host', 'cabinet-roster', 'cli-account',
      'client-hmr', 'client-ui-action-cards', 'client-ui-creation-recommendations',
      'client-ui-plugin-recommendations', 'commands', 'config-editor', 'connection',
      'cordis-client-runner', 'cordis-host-runner', 'cordis-inspect-providers',
      'creation-recommendations', 'credentials', 'deepseek-account', 'deepseek-auth',
      'deepseek-chat-import', 'deepseek-llm-api-extensions', 'deliverable-file-references',
      'device-hub', 'directory-picker', 'file-reference-local',
      'file-upload', 'fs-sandbox', 'goal', 'goal-round-driver', 'harness-dev-context', 'hmr',
      'image-offload', 'job-controller', 'jobs', 'llm', 'llm-deepseek',
      'llm-deepseek-account', 'llm-pi-ai', 'llm-retry', 'locale', 'mcp-account', 'mcp-manager',
      'mcp-resources', 'message-quotes', 'modules', 'office-kit', 'open-in-app', 'otel',
      'plugin-inventory', 'plugin-manager', 'plugin-package-inventory-deepseek',
      'plugin-recommendations', 'ptc-runtime', 'pwsh-sandbox',
      'remote-access', 'remote-connection', 'repeat-tool-reminder', 'resources', 'sandbox',
      'sandbox-policy', 'schedule', 'script-realm', 'script-realm-iframe', 'session',
      'session-checkpoint-policy', 'session-controller', 'session-data-persisted',
      'session-persistence-jsonl', 'session-projection',
      'session-projection-cache', 'session-query-sqlite', 'session-reference', 'session-stats',
      'session-telemetry-otel', 'session-title', 'session-title-llm', 'session-turn-outline',
      'settings', 'settings-controller', 'shared-texture', 'shell-env', 'shortcuts', 'skill',
      'spill-local', 'spill-policy', 'storage', 'storage-domain', 'storage-json', 'subagent',
      'subagent-fork-in-process', 'subagent-model-selection-settings',
      'subagent-spawn-in-process', 'subprocess', 'system-prompt', 'terminal-controller',
      'time-context', 'timeout-policy', 'timer', 'token-meter', 'tool-agent-team', 'tool-fs',
      'tool-registry-native', 'tool-skill', 'tools', 'typert', 'typert-gateway', 'typert-loader',
      'ui-account-notifications', 'ui-approval', 'ui-attachment', 'ui-chat', 'ui-commands',
      'ui-connector-account', 'ui-context-menu', 'ui-conversation', 'ui-cordis', 'ui-deliverables',
      'ui-device-info', 'ui-directory-picker-browse', 'ui-directory-picker-native', 'ui-dockkit',
      'ui-file-actions', 'ui-file-drag', 'ui-input-trigger', 'ui-jobs', 'ui-layout',
      'ui-model-selection', 'ui-primitives', 'ui-react', 'ui-reference', 'ui-renderer',
      'ui-responsive', 'ui-schedule', 'ui-secret-mask', 'ui-session', 'ui-session-panel',
      'ui-session-status', 'ui-settings', 'ui-settings-account', 'ui-settings-general',
      'ui-settings-models', 'ui-sidebar', 'ui-sidebar-browser',
      'ui-sidebar-documentpreview', 'ui-sidebar-files', 'ui-sidebar-right', 'ui-slots',
      'ui-subagent', 'ui-theme', 'ui-tool', 'ui-user-questions', 'ui-workflow-run',
      'ui-workspace', 'upstream-skills', 'user-questions', 'web', 'web-deepseek-api',
      'web-fetch-http', 'web-runtime', 'web-search-deepseek', 'web-startup', 'webserver',
      'working-directory', 'working-directory-context', 'workspace', 'workspace-changes',
      'workspace-controller', 'workspace-dependencies', 'workspace-files',
    ])
    reviewedActiveIds.delete('ui-workflow-run')
    for (const newActiveId of [
      'auxiliary-model',
      'auxiliary-model-auto-review',
      'auxiliary-model-session-title',
      'auxiliary-model-timeline-report',
      'auxiliary-model-translation',
      'input-trigger',
      'client-commands',
      'ui-code-viewer',
    ]) reviewedActiveIds.add(newActiveId)
    expect(composed.find(row => row.id === 'auxiliary-model-session-title')?.config).toEqual({ model: 'primary' })
    const untriagedActive = [...activeIds].filter(id => !reviewedActiveIds.has(id)).sort()
    expect(untriagedActive, `untriaged upstream active rows (audit for isolation leaks!): ${untriagedActive.join(', ')}`).toEqual([])
  })

  it('keeps 0.4 privacy/write defaults off and automatic titles on the primary route in the shipped core patch', () => {
    const rows = loadShippedBundlePatches('core-policy')
    const disabled = new Set(rows.filter(row => row.disabled === true).map(row => String(row.id)))
    for (const id of ['desktop-product-telemetry', 'product-analytics', 'session-log-deepseek', 'session-search-sqlite', 'session-environment']) {
      expect(disabled.has(id), `${id} must be disabled by the shipped core patch`).toBe(true)
    }
    const titleOverrides = rows.filter(row => row.id === 'auxiliary-model-session-title')
    expect(titleOverrides.at(-1)?.config).toEqual({ model: 'primary' })
  })

  it('layers power-user.overlay.yml over split bundle patches to restore developer UI while keeping core security red-lines disabled', () => {
    const bundleDirs = [
      join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'base'),
      join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'web-app'),
      BUNDLE_DIR,
    ]
    const baseLayers = bundleDirs.map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        dsh?: { bundle?: { patch: string | string[] } }
      }
      return bundlePatchPaths(dir, pkg.dsh!.bundle!).flatMap(file => loadOverlayPatches('power-user-radar', file))
    })
    const powerUserLayer = loadOverlayPatches('power-user-radar', POWER_USER_OVERLAY_PATH)
    const composed = composeEntries([...baseLayers, powerUserLayer])

    const disabledById = new Map<string, boolean>()
    for (const entry of composed) {
      if (typeof entry.id === 'string') {
        disabledById.set(entry.id, entry.disabled === true)
      }
    }

    // Restored safe zero-config developer UI entries:
    for (const restoredId of [
      'ui-plugin-manager',
      'entry-customization',
      'ui-trajectory',
      'ui-agent-team',
      'ui-agent-preset',
      'ui-skill',
      'ui-sidebar-terminal',
      'ui-open-in-app',
    ]) {
      expect(disabledById.get(restoredId), `${restoredId} should be active after power-user overlay`).toBe(false)
    }

    // Session Log stays off; the overlay must not resurrect a dead switch or download command.
    for (const blockedId of ['ui-settings-session-log', 'session-log-download']) {
      expect(disabledById.get(blockedId), `${blockedId} must remain disabled after power-user overlay`).toBe(true)
    }

    // Core security/config red-lines and sidebar guard MUST hold:
    for (const redlineId of ['permission', 'message-feedback', 'skill-office', 'session-log-deepseek']) {
      expect(disabledById.get(redlineId), `${redlineId} must remain disabled after power-user overlay`).toBe(true)
    }
    expect(disabledById.get('ui-sidebar')).toBe(false)
  })
})
