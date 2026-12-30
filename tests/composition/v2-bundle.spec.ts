/**
 * V2 built artifact & composition verification:
 * - Built `lib/index.js`, `lib/roster.js`, `lib/client/index.js` exist and are self-contained.
 * - Built `lib/` JS and `.d.ts` files have ZERO leftover `cabinet-core` specifiers.
 * - `lib/index.js` executes inlined `cabinet-core` functions cleanly at runtime.
 * - `lib/client/index.js` parses as a classic script and registers with `__ModuleLoader__`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { bundlePatchPaths, createConfigProjector, isNativeConfigSchema, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const pkgDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const libDir = join(pkgDir, 'lib')

function walkLib(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walkLib(full))
    else out.push(full)
  }
  return out
}

describe('V2 built bundle self-containment & exports', () => {
  it('inlines cabinet-core JS and .d.ts into lib/ with zero leftover cabinet-core specifiers', async () => {
    expect(existsSync(join(libDir, 'index.js'))).toBe(true)
    expect(existsSync(join(libDir, 'index.d.ts'))).toBe(true)
    expect(existsSync(join(libDir, 'roster.js'))).toBe(true)
    expect(existsSync(join(libDir, 'roster.d.ts'))).toBe(true)
    expect(existsSync(join(libDir, 'client', 'index.js'))).toBe(true)

    for (const file of walkLib(libDir).filter(f => /\.(?:m?js|d\.m?ts)$/.test(f))) {
      const content = readFileSync(file, 'utf8')
      expect(content, file).not.toMatch(/(?:from|import|require)\s*\(?\s*['"]cabinet-core(?:\/[^'"]*)?['"]/)
    }

    interface BuiltPluginMod {
      readonly name?: unknown
      readonly inject?: unknown
      readonly apply?: unknown
      readonly CabinetHostService?: unknown
    }
    const builtMod = await import('../../packages/dsh-smart-assistant/lib/index.js') as BuiltPluginMod
    expect(builtMod.name).toBe('cabinet-host')
    expect(typeof builtMod.apply).toBe('function')
    expect(typeof builtMod.CabinetHostService).toBe('function')
    expect('checkDecisionMemo' in builtMod).toBe(false)
  })

  it('keeps both function-plugin entries namespace-only through Loader.unwrapExports (DSH postmortem 0001 guard)', async () => {
    // A stray `export default` makes Loader.unwrapExports prefer `.default` over the module namespace,
    // so production and tests can run two different plugin definitions. Mirror the upstream guard
    // (vendor/dsh/packages/lsp/tool-lsp/tests/load-path.spec.ts) against the built artifact.
    const loader = Object.create(Loader.prototype) as Loader
    const builtModules = [
      ['index.js', { name: 'cabinet-host', inject: ['tools', 'agents', 'systemPrompt'] }, await import('../../packages/dsh-smart-assistant/lib/index.js') as Record<string, unknown>],
      ['roster.js', { name: 'cabinet-roster', inject: ['cabinetHost', 'cabinetBrain', 'sessionController', 'workspaceRegistry', 'schedule', 'agents', 'tools'] }, await import('../../packages/dsh-smart-assistant/lib/roster.js') as Record<string, unknown>],
    ] as const
    for (const [file, expected, mod] of builtModules) {
      expect('default' in mod, `${file} must not have a default export`).toBe(false)
      const unwrapped = loader.unwrapExports(mod) as Record<string, unknown>
      expect(unwrapped, `${file} namespace must survive unwrapExports`).toBe(mod)
      const injectList: unknown[] = Array.isArray(unwrapped.inject) ? (unwrapped.inject as unknown[]) : []
      expect(injectList.length > 0 ? injectList : unwrapped.inject).toEqual(expected.inject)
      expect(typeof unwrapped.apply).toBe('function')
    }
  })

  it('builds lib/client/index.js as a classic script registering under dsh-smart-assistant', () => {
    const bundle = readFileSync(join(libDir, 'client', 'index.js'), 'utf8')
    expect(() => new vm.Script(bundle)).not.toThrow()
    expect(bundle).toMatch(/id:\s*['"]dsh-smart-assistant['"]/)
  })

  it('isolates all three presets from ancestor repo AGENTS.md and .agents/skills leaks (S0) and splits core/shell bundle patches', () => {
    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
      dsh: { bundle: { patch: string | string[] } }
      exports?: Record<string, unknown>
      files?: string[]
    }
    const patchPaths = bundlePatchPaths(pkgDir, manifest.dsh.bundle)
    expect(patchPaths.map(p => p.replaceAll('\\', '/'))).toEqual([
      join(pkgDir, 'patches', 'cabinet-core.patch.yml').replaceAll('\\', '/'),
      join(pkgDir, 'patches', 'executive-shell.patch.yml').replaceAll('\\', '/'),
    ])
    expect(manifest.files).toContain('patches')
    expect(manifest.exports?.['./patches/cabinet-core.patch.yml']).toBe('./patches/cabinet-core.patch.yml')
    expect(manifest.exports?.['./patches/executive-shell.patch.yml']).toBe('./patches/executive-shell.patch.yml')
    const patch = patchPaths.map(p => readFileSync(p, 'utf8')).join('\n')
    expect((patch.match(/includeDefaultRoots:\s*false/g) ?? []).length).toBe(3)
    expect((patch.match(/-\s*\.cabinet-desk/g) ?? []).length).toBe(3)
    expect(patch).toMatch(/do NOT have `schedule_create`/)
    expect(patch).toMatch(/Use cabinet_ask\/cabinet_calc only when present/)
  })

  it('keeps client TSX & CSS Modules pure within Gate 7b PLATFORM_MODULES and classic-script contracts', async () => {
    const gate7b = await import('../../checks/gates/build-freshness.ts') as {
      CLIENT_PLATFORM_MODULES: ReadonlySet<string>
      coversClientPlatformRequest: (specifier: string) => boolean
      clientScriptSafetyProblems: (args: {
        clientDir: string
        bundlePath: string
      }) => string[]
    }
    const clientDir = join(pkgDir, 'src', 'client')
    const bundlePath = join(libDir, 'client', 'index.js')
    const problems = gate7b.clientScriptSafetyProblems({ clientDir, bundlePath })
    expect(problems).toEqual([])
    const bundle = readFileSync(bundlePath, 'utf8')
    expect(bundle).toContain('data-plugin-css')
    for (const match of bundle.matchAll(/\brequire\((['"])([^'"]+)\1\)/g)) {
      expect(gate7b.coversClientPlatformRequest(match[2] ?? ''), `unexpected require(${match[2]})`).toBe(true)
    }
  })

  it('projects built cabinet-host Config via DSH createConfigProjector without invoking apply() (DSH 0.2.2 --dump-config-schema parity)', async () => {
    const hostMod = await import('../../packages/dsh-smart-assistant/lib/index.js') as Record<string, unknown>
    const rosterMod = await import('../../packages/dsh-smart-assistant/lib/roster.js') as Record<string, unknown>

    expect(isNativeConfigSchema(hostMod.Config)).toBe(true)
    const project = await createConfigProjector()
    const projected = project(hostMod.Config as Parameters<typeof project>[0], 'cabinetHost')

    expect(projected.limitations).toEqual([])
    expect(projected.acceptsMissing).toBe(true)
    const serialized = JSON.stringify(projected.schema)
    for (const key of ['dataDir', 'deskDir', 'activePack', 'diagnosticsCommand']) {
      expect(serialized, `projected schema should describe "${key}"`).toContain(`"${key}"`)
    }
    // cabinet-roster takes no plugin Config (must not export a malformed non-Schema Config object).
    expect(rosterMod.Config).toBeUndefined()
  })

  it('preserves three-tier isolation across headless.patch.yml + cabinet-core.patch.yml for SDK/headless composition', () => {
    const headlessRows = loadOverlayPatches('dsh-smart-assistant', join(pkgDir, 'headless.patch.yml'))
    const disabledInHeadless = new Set(
      headlessRows.filter(row => row.disabled === true && typeof row.id === 'string').map(row => row.id as string),
    )
    for (const id of [
      'cabinet-roster',
      'tool-bash',
      'tool-pwsh',
      'tool-jobs',
      'tool-web',
      'plan-mode',
      'tool-subagent-fork',
      'tool-subagent-control',
      'tool-workflow',
      'tool-goal',
      'command-goal',
      'command-compact',
      'tool-agent-team',
      'tool-plugin-manager',
    ]) {
      expect(disabledInHeadless.has(id), `headless.patch.yml must disable ${id}`).toBe(true)
    }
    const defaultPresetRow = headlessRows.find(row => row.id === 'agent-preset-registry')
    expect((defaultPresetRow?.config as { default?: unknown } | undefined)?.default).toBe('cabinet-general')

    const coreRows = loadOverlayPatches('dsh-smart-assistant', join(pkgDir, 'patches', 'cabinet-core.patch.yml'))
    const disabledInCore = new Set(
      coreRows.filter(row => row.disabled === true && typeof row.id === 'string').map(row => row.id as string),
    )
    expect(disabledInCore.has('skill-office'), 'cabinet-core.patch.yml must disable skill-office').toBe(true)
    const presetConfigs = new Map<string, ReadonlyArray<Record<string, unknown>>>()
    for (const row of coreRows) {
      for (const entry of row.insert ?? []) {
        if (entry.name !== '@deepseek-ai/dsh-agent-preset') continue
        const cfg = entry.config as { id?: string; plugins?: ReadonlyArray<Record<string, unknown>> } | undefined
        if (cfg?.id && Array.isArray(cfg.plugins)) presetConfigs.set(cfg.id, cfg.plugins)
      }
    }
    expect([...presetConfigs.keys()].sort()).toEqual(['cabinet-external', 'cabinet-general', 'cabinet-sealed'])

    const flattenNames = (plugins: ReadonlyArray<Record<string, unknown>>): string[] => {
      const out: string[] = []
      for (const p of plugins) {
        if (typeof p.name === 'string') out.push(p.name)
        if (p.group === true && Array.isArray(p.config)) {
          out.push(...flattenNames(p.config as ReadonlyArray<Record<string, unknown>>))
        }
      }
      return out
    }
    const generalNames = flattenNames(presetConfigs.get('cabinet-general')!)
    const externalNames = flattenNames(presetConfigs.get('cabinet-external')!)
    const sealedNames = flattenNames(presetConfigs.get('cabinet-sealed')!)

    expect(generalNames).toContain('@deepseek-ai/dsh-compaction-basic')
    expect(generalNames).not.toContain('@deepseek-ai/dsh-tool-bash')
    expect(generalNames).not.toContain('@deepseek-ai/dsh-tool-pwsh')
    expect(generalNames).not.toContain('@deepseek-ai/dsh-tool-web')
    expect(externalNames).toContain('@deepseek-ai/dsh-tool-web')
    expect(externalNames).not.toContain('@deepseek-ai/dsh-tool-bash')
    expect(externalNames).not.toContain('@deepseek-ai/dsh-tool-pwsh')
    expect(externalNames).not.toContain('@deepseek-ai/dsh-tool-session-query')
    expect(sealedNames).not.toContain('@deepseek-ai/dsh-tool-bash')
    expect(sealedNames).not.toContain('@deepseek-ai/dsh-tool-pwsh')
    expect(sealedNames).not.toContain('@deepseek-ai/dsh-tool-web')
    expect(sealedNames).not.toContain('@deepseek-ai/dsh-tool-session-query')
  })
})
