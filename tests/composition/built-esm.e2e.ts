/**
 * Bare Node ESM E2E verification (`e2e` lane):
 * Exercises the built `packages/dsh-smart-assistant/lib/*.js` bundles directly in a clean
 * `node --input-type=module` child process WITHOUT `--import tsx` and WITHOUT Vitest aliases,
 * proving that erased TypeScript `const enum` imports or missing runtime exports fail loudly.
 */
import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const pkgDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const libDir = join(pkgDir, 'lib')

function listNodeBuiltJs(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'client') continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...listNodeBuiltJs(full))
    else if (/\.(?:m?js)$/.test(name)) out.push(full)
  }
  return out
}

function runBareNode(script: string, cwd = pkgDir): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_OPTIONS: '',
    },
  })
}

describe('V2 built Node ESM loader & runtime exports (bare node)', () => {
  it('loads lib/index.js and lib/roster.js in bare Node ESM without tsx or aliases', () => {
    const indexUrl = pathToFileURL(join(libDir, 'index.js')).href
    const rosterUrl = pathToFileURL(join(libDir, 'roster.js')).href
    const res = runBareNode(`
      const host = await import(${JSON.stringify(indexUrl)});
      const roster = await import(${JSON.stringify(rosterUrl)});
      console.log(JSON.stringify({
        hostName: host.name,
        hostApply: typeof host.apply,
        hostHasConfig: Boolean(host.Config),
        hostHasDefault: 'default' in host,
        rosterName: roster.name,
        rosterApply: typeof roster.apply,
        rosterHasDefault: 'default' in roster,
      }));
    `)
    expect(res.status, res.stderr).toBe(0)
    const parsed = JSON.parse(res.stdout.trim()) as Record<string, unknown>
    expect(parsed).toEqual({
      hostName: 'cabinet-host',
      hostApply: 'function',
      hostHasConfig: true,
      hostHasDefault: false,
      rosterName: 'cabinet-roster',
      rosterApply: 'function',
      rosterHasDefault: false,
    })
  })

  it('verifies every named @deepseek-ai/* import in built lib/*.{js,mjs} exists as a real runtime export', () => {
    const files = listNodeBuiltJs(libDir)
    const specifiers = new Set<string>()
    const bindings: Array<{ file: string; spec: string; exportedName: string }> = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/import\s+(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]+)\}\s+from\s+['"](@deepseek-ai\/[^'"]+)['"]/g)) {
        const spec = m[2] ?? ''
        const rawList = m[1] ?? ''
        if (!spec) continue
        specifiers.add(spec)
        for (const raw of rawList.split(',')) {
          const cleaned = raw.trim().replace(/^type\s+/, '')
          if (!cleaned) continue
          const exportedName = cleaned.split(/\s+as\s+/)[0]?.trim()
          if (exportedName) bindings.push({ file, spec, exportedName })
        }
      }
    }
    expect(bindings.length).toBeGreaterThan(0)
    const res = runBareNode(`
      const specs = ${JSON.stringify([...specifiers])};
      const out = {};
      for (const s of specs) {
        const mod = await import(s);
        out[s] = Object.keys(mod);
      }
      console.log(JSON.stringify(out));
    `)
    expect(res.status, res.stderr).toBe(0)
    const exportMap = JSON.parse(res.stdout.trim()) as Record<string, string[]>
    const missing: string[] = []
    for (const { file, spec, exportedName } of bindings) {
      const exportsSet = new Set(exportMap[spec] ?? [])
      if (!exportsSet.has(exportedName)) {
        missing.push(`${file}: ${spec} does not export "${exportedName}" at runtime`)
      }
    }
    expect(missing).toEqual([])
  })

  it('mounts and disposes cabinet-host on a real Cordis Context inside bare Node ESM', () => {
    const indexUrl = pathToFileURL(join(libDir, 'index.js')).href
    const res = runBareNode(`
      import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
      import { join } from 'node:path';
      import { Context } from '@deepseek-ai/cordis';
      import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit';
      const tmpParent = join(${JSON.stringify(join(repoRoot, 'runtime', 'tmp', 'vitest'))});
      mkdirSync(tmpParent, { recursive: true });
      const tmp = mkdtempSync(join(tmpParent, 'bare-esm-'));
      try {
        const ctx = new Context();
        await mountAgentLoopTestDependencies(ctx, { tempDir: tmp });
        const hostPlugin = await import(${JSON.stringify(indexUrl)});
        const fork = ctx.plugin(hostPlugin, { dataDir: join(tmp, 'cabinet'), deskDir: join(tmp, 'desk') });
        await new Promise(resolve => setTimeout(resolve, 20));
        const ready = Boolean(ctx.get('cabinetHost'));
        await fork.dispose();
        await ctx.fiber.dispose();
        console.log(JSON.stringify({ ready }));
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    `, repoRoot)
    expect(res.status, res.stderr).toBe(0)
    expect(JSON.parse(res.stdout.trim())).toEqual({ ready: true })
  })
})
