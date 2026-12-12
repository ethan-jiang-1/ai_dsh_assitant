/**
 * Guard against `package.json` scripts that shadow a pnpm built-in verb.
 *
 * Why this exists (2026-12-12): the CI floor was first wired as a script named `ci`. `pnpm ci` is
 * pnpm's built-in `clean-install` (alias of `install --frozen-lockfile`), so `run: pnpm ci` in a
 * workflow ran a dependency install for ~18s and exited 0 — green, with none of the checks having
 * run. Nothing in the repo could see that, because the workflow "passed".
 *
 * The check is a lane test rather than a 17th gate: it reads one artifact and needs no sampling of
 * the working tree. The second case is the negative control — the same guard, fed a manifest that
 * shadows `ci`, must flag it (a guard that can never go red is decoration).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/**
 * pnpm verbs that consume the command name themselves. Deliberately excludes the npm-style script
 * aliases `test` / `start` / `stop` / `restart`, which pnpm resolves to the matching script first.
 */
const PNPM_BUILTIN_VERBS = [
  'add', 'audit', 'bin', 'ci', 'config', 'create', 'dedupe', 'deploy', 'dlx', 'doctor', 'exec',
  'fetch', 'import', 'init', 'install', 'install-test', 'link', 'list', 'login', 'logout',
  'outdated', 'pack', 'patch', 'patch-commit', 'patch-remove', 'prune', 'publish', 'rebuild',
  'remove', 'root', 'run', 'run-script', 'server', 'setup', 'store', 'uninstall', 'unlink',
  'update', 'upgrade', 'why',
] as const

const BUILTINS = new Set<string>(PNPM_BUILTIN_VERBS)

/** Names in `scripts` that pnpm would never dispatch to the script. */
function shadowedScripts(scripts: Readonly<Record<string, string>>): string[] {
  return Object.keys(scripts).filter(name => BUILTINS.has(name)).sort()
}

describe('package.json scripts', () => {
  it('no script name shadows a pnpm built-in verb', () => {
    const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      readonly scripts?: Record<string, string>
    }
    expect(shadowedScripts(manifest.scripts ?? {})).toEqual([])
  })

  it('negative control: the guard flags a shadowed verb', () => {
    expect(shadowedScripts({ ci: 'pnpm check', pack: 'echo nope', 'check:ci': 'pnpm check' })).toEqual(['ci', 'pack'])
  })
})
