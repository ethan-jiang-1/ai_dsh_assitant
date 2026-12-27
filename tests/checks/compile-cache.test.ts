/**
 * Tests for project-level `NODE_COMPILE_CACHE` resolution (`tools/dev/compile-cache.ts`),
 * `.envrc` behavior, wiring across local Node entrypoints, and real Node 24 cache writes/opt-outs.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import {
  NODE_COMPILE_CACHE_DIRNAME,
  applyNodeCompileCacheEnv,
  buildNodeCompileCacheEnv,
  defaultNodeCompileCacheDir,
  resolveInheritedCompileCache,
} from '../../tools/dev/compile-cache.ts'
import { mkTmpDir, repoRoot } from '../../tools/dev/tmp.ts'

/** True only for a real CallExpression invoking `name`; comments and strings do not count. */
function callsFunction(source: string, name: string): boolean {
  const sf = ts.createSourceFile('wiring.ts', source, ts.ScriptTarget.Latest, true)
  let found = false
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) {
      found = true
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

function listFilesRecursive(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFilesRecursive(full))
    else out.push(full)
  }
  return out
}

describe('project-level NODE_COMPILE_CACHE helper', () => {
  it('resolves XDG_CACHE_HOME first, then HOME/USERPROFILE, and stays undefined on empty or disabled envs', () => {
    expect(defaultNodeCompileCacheDir({ XDG_CACHE_HOME: '/xdg', HOME: '/home/u' }))
      .toBe(join('/xdg', NODE_COMPILE_CACHE_DIRNAME))
    expect(defaultNodeCompileCacheDir({ XDG_CACHE_HOME: '   ', HOME: '/home/u' }))
      .toBe(join('/home/u', '.cache', NODE_COMPILE_CACHE_DIRNAME))
    expect(defaultNodeCompileCacheDir({ USERPROFILE: '/profile' }))
      .toBe(join('/profile', '.cache', NODE_COMPILE_CACHE_DIRNAME))
    expect(defaultNodeCompileCacheDir({ PATH: '/bin' })).toBeUndefined()
    expect(defaultNodeCompileCacheDir({ HOME: '/home/u', NODE_DISABLE_COMPILE_CACHE: '1' })).toBeUndefined()
    expect(defaultNodeCompileCacheDir({ HOME: '/home/u', NODE_DISABLE_COMPILE_CACHE: '0' }))
      .toBe(join('/home/u', '.cache', NODE_COMPILE_CACHE_DIRNAME))
  })

  it('preserves explicit NODE_COMPILE_CACHE overrides including empty-string opt-out without touching disk', () => {
    const sandbox = mkTmpDir('vitest', 'compile-cache-unit-')
    const target = join(sandbox, 'not-created', 'node-compile-cache')

    expect(resolveInheritedCompileCache({ HOME: sandbox, NODE_COMPILE_CACHE: '/ci/cache' })).toBe('/ci/cache')
    expect(resolveInheritedCompileCache({ HOME: sandbox, NODE_COMPILE_CACHE: '' })).toBe('')
    expect(resolveInheritedCompileCache({ HOME: sandbox, NODE_COMPILE_CACHE: '/ci/cache', NODE_DISABLE_COMPILE_CACHE: '1' }))
      .toBeUndefined()

    const mutated: NodeJS.ProcessEnv = { XDG_CACHE_HOME: join(sandbox, 'not-created') }
    expect(applyNodeCompileCacheEnv(mutated)).toBe(target)
    expect(mutated.NODE_COMPILE_CACHE).toBe(target)
    expect(existsSync(target)).toBe(false)

    const optedOut: NodeJS.ProcessEnv = { HOME: sandbox, NODE_COMPILE_CACHE: '' }
    expect(applyNodeCompileCacheEnv(optedOut)).toBeUndefined()
    expect(optedOut.NODE_COMPILE_CACHE).toBe('')

    const sourceEnv: NodeJS.ProcessEnv = { HOME: sandbox }
    const cloned = buildNodeCompileCacheEnv(sourceEnv)
    expect(sourceEnv.NODE_COMPILE_CACHE).toBeUndefined()
    expect(cloned.NODE_COMPILE_CACHE).toBe(join(sandbox, '.cache', NODE_COMPILE_CACHE_DIRNAME))
  })
})

describe('.envrc and entrypoint wiring', () => {
  it('sources .envrc with XDG precedence, HOME fallback, override preservation, and empty-string opt-out', () => {
    const root = mkTmpDir('vitest', 'compile-cache-envrc-')
    const runEnvrc = (extraEnv: Record<string, string>): string => {
      const res = spawnSync(
        '/bin/bash',
        ['-c', 'set -e; source .envrc; printf "CACHE=<%s>" "${NODE_COMPILE_CACHE-<unset>}"'],
        {
          cwd: repoRoot,
          encoding: 'utf8',
          env: { HOME: root, PATH: '/usr/bin:/bin', ...extraEnv },
        },
      )
      expect(res.status, res.stderr).toBe(0)
      return res.stdout
    }

    expect(runEnvrc({})).toBe(`CACHE=<${join(root, '.cache', NODE_COMPILE_CACHE_DIRNAME)}>`)
    expect(existsSync(join(root, '.cache', NODE_COMPILE_CACHE_DIRNAME))).toBe(false)
    expect(runEnvrc({ XDG_CACHE_HOME: join(root, 'xdg') })).toBe(`CACHE=<${join(root, 'xdg', NODE_COMPILE_CACHE_DIRNAME)}>`)
    expect(runEnvrc({ NODE_COMPILE_CACHE: join(root, 'override') })).toBe(`CACHE=<${join(root, 'override')}>`)
    expect(runEnvrc({ NODE_COMPILE_CACHE: '' })).toBe('CACHE=<>')
  })

  it('wires every local launcher, runner, sandbox, and probe helper through compile-cache.ts', () => {
    const expectations: ReadonlyArray<readonly [string, string]> = [
      ['tools/dev/dsh.ts', 'applyNodeCompileCacheEnv'],
      ['checks/test/cpu-budget.ts', 'applyNodeCompileCacheEnv'],
      ['checks/verify/typecheck.ts', 'applyNodeCompileCacheEnv'],
      ['checks/release/smoke-helpers.ts', 'resolveInheritedCompileCache'],
      ['probes/cdp/probe-service.ts', 'buildNodeCompileCacheEnv'],
      ['checks/eval/lib/harness-adapter.ts', 'resolveInheritedCompileCache'],
    ]
    for (const [rel, helper] of expectations) {
      const source = readFileSync(join(repoRoot, rel), 'utf8')
      expect(callsFunction(source, helper), `${rel} must call ${helper}()`).toBe(true)
    }
  })

  it('writes V8 compile cache files on exit when enabled and skips when disabled or emptied', () => {
    const root = mkTmpDir('vitest', 'compile-cache-node-')
    const entry = join(root, 'entry.mjs')
    writeFileSync(
      entry,
      'export function sum(a, b) { return a + b }\nconsole.log(sum(20, 22))\n',
      'utf8',
    )

    const enabledDir = join(root, 'enabled')
    const enabledEnv: NodeJS.ProcessEnv = { ...process.env, NODE_COMPILE_CACHE: enabledDir }
    Reflect.deleteProperty(enabledEnv, 'NODE_DISABLE_COMPILE_CACHE')
    const enabled = spawnSync(process.execPath, [entry], { cwd: root, encoding: 'utf8', env: enabledEnv })
    expect(enabled.status, enabled.stderr).toBe(0)
    expect(enabled.stdout.trim()).toBe('42')
    expect(listFilesRecursive(enabledDir).length).toBeGreaterThan(0)

    const emptiedDir = join(root, 'emptied')
    const emptiedEnv: NodeJS.ProcessEnv = { ...process.env, NODE_COMPILE_CACHE: '' }
    Reflect.deleteProperty(emptiedEnv, 'NODE_DISABLE_COMPILE_CACHE')
    const emptied = spawnSync(process.execPath, [entry], { cwd: root, encoding: 'utf8', env: emptiedEnv })
    expect(emptied.status, emptied.stderr).toBe(0)
    expect(emptied.stdout.trim()).toBe('42')
    expect(listFilesRecursive(emptiedDir)).toEqual([])

    const disabledDir = join(root, 'disabled')
    const disabled = spawnSync(process.execPath, [entry], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_COMPILE_CACHE: disabledDir, NODE_DISABLE_COMPILE_CACHE: '1' },
    })
    expect(disabled.status, disabled.stderr).toBe(0)
    expect(disabled.stdout.trim()).toBe('42')
    expect(listFilesRecursive(disabledDir)).toEqual([])
  })
})
