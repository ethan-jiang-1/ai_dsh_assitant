/**
 * Rung 4 — REAL composition: the shipped `packages/dsh-smart-assistant/cordis.patch.yml` applied by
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
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { boot, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { SessionId } from '@deepseek-ai/dsh-session'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant')
const PATCH_PATH = join(BUNDLE_DIR, 'cordis.patch.yml')
const TMP_ROOT = join(REPO_ROOT, 'runtime', 'tmp', 'vitest')

/** Host-plane rows the shipped patch overrides or that the plugin injects; every name resolves locally. */
const HOST_PLANE: ReadonlyArray<readonly [string, string]> = [
  ['tools', '@deepseek-ai/dsh-tools'],
  ['system-prompt', '@deepseek-ai/dsh-system-prompt'],
  ['session', '@deepseek-ai/dsh-session'],
  ['session-projection', '@deepseek-ai/dsh-session-projection'],
  ['agents', '@deepseek-ai/dsh-agent'],
  ['agent-loop', '@deepseek-ai/dsh-agent-loop'],
  ['llm', '@deepseek-ai/dsh-llm'],
  ['agent-preset-registry', '@deepseek-ai/dsh-agent-preset-registry'],
  ['commands', '@deepseek-ai/dsh-commands'],
  ['fs', '@deepseek-ai/dsh-fs-local'],
  ['skill', '@deepseek-ai/dsh-skill'],
  ['tool-skill', '@deepseek-ai/dsh-tool-skill'],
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

function writeHostPlaneConfig(home: string): string {
  const configPath = join(home, 'cordis.yml')
  const rows = HOST_PLANE.map(([id, name]) => {
    const config = id === 'fs' ? `\n  config:\n    cwd: '${join(home, 'desk')}'` : ''
    return `- id: ${id}\n  name: '${name}'${config}`
  })
  writeFileSync(configPath, `${rows.join('\n')}\n`, 'utf8')
  return configPath
}

async function bootHostPlane(label: string, withPatch: boolean) {
  const home = makeHome(label)
  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const configPath = writeHostPlaneConfig(home)
    const patches = withPatch ? loadOverlayPatches('cabinet-composition', PATCH_PATH) : []
    const ctx = await boot('cabinet-composition', configPath, patches, () => {}, pathToFileURL(join(BUNDLE_DIR, 'package.json')).href)
    booted.push({ dispose: () => ctx.fiber.dispose() })
    return { ctx, home }
  } finally {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = savedHome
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

  it('attaches the cabinet tools to a live agent through the registered entry points', async () => {
    const { ctx } = await bootHostPlane('tools', true)
    const handle = await ctx.agents.create({
      sessionId: SessionId('composition-agent-1'),
      meta: { cwd: process.env.DSH_HOME ?? '' },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const names = ctx.tools.schemas(handle.agent).map(schema => schema.name).sort()
      // Always bound by `installVerifyTools` for every cabinet tier.
      expect(names).toEqual(expect.arrayContaining(['read_document', 'verify_deliverable']))
      // `session_recall` is registered only where the built-in session-query service exists; the
      // assertion follows the same condition the plugin uses instead of hard-coding one composition.
      if (ctx.get('sessionQuery') !== undefined) expect(names).toContain('session_recall')
    } finally {
      await handle.dispose()
    }
  })

  it('negative control: without the patch the same composition has no cabinet service and no cabinet tools', async () => {
    const { ctx } = await bootHostPlane('unpatched', false)
    expect(ctx.get('cabinetHost')).toBeUndefined()
    expect(ctx.get('cabinetBrain')).toBeUndefined()
    const handle = await ctx.agents.create({
      sessionId: SessionId('composition-agent-2'),
      meta: { cwd: process.env.DSH_HOME ?? '' },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const names = ctx.tools.schemas(handle.agent).map(schema => schema.name).sort()
      expect(names).not.toContain('read_document')
      expect(names).not.toContain('verify_deliverable')
      expect(names).not.toContain('session_recall')
    } finally {
      await handle.dispose()
    }
  })
})
