/**
 * The npm pack guard protects the distribution boundary without breaking pnpm's canonical pack
 * path or the pack-parity npm inventory probe. Pure policy tests plus a real guard CLI invocation
 * prove both the rejection and the two intentional pass-throughs.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { npmPackGuardProblems, workspaceProtocolRanges } from '../../checks/release/npm-pack-guard.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const guardPath = join(repoRoot, 'checks', 'release', 'npm-pack-guard.ts')
const npmAgent = 'npm/10.9.0 node/v24.23.0 darwin arm64'
const pnpmAgent = 'pnpm/11.28.5 npm/? node/v24.23.0 darwin arm64'
const manifest = {
  dependencies: { yaml: '^2.8.1' },
  peerDependencies: { '@deepseek-ai/cordis': 'workspace:^' },
}

function runGuard(userAgent: string, allowNpmPack: string) {
  return spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', guardPath], {
    cwd: packageDir,
    encoding: 'utf8',
    env: { ...process.env, npm_config_user_agent: userAgent, DSH_ALLOW_NPM_PACK: allowNpmPack },
  })
}

describe('npm pack guard', () => {
  it('rejects an npm pack that would ship workspace ranges and points to the canonical exporter', () => {
    const problems = npmPackGuardProblems({ manifest, userAgent: npmAgent })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('peerDependencies.@deepseek-ai/cordis')
    expect(problems[0]).toContain('pnpm export-dist')
  })

  it('allows pnpm, explicit parity bypass, and a manifest with no workspace ranges', () => {
    expect(npmPackGuardProblems({ manifest, userAgent: pnpmAgent })).toEqual([])
    expect(npmPackGuardProblems({ manifest, userAgent: npmAgent, allowNpmPack: '1' })).toEqual([])
    expect(npmPackGuardProblems({
      manifest: { dependencies: { yaml: '^2.8.1' } },
      userAgent: npmAgent,
    })).toEqual([])
  })

  it('lists workspace ranges across every dependency section npm would ship', () => {
    expect(workspaceProtocolRanges({
      dependencies: { a: 'workspace:*' },
      peerDependencies: { b: '^1.0.0' },
      optionalDependencies: { c: 'workspace:~' },
      devDependencies: { d: 'workspace:^' },
    })).toEqual(['dependencies.a', 'devDependencies.d', 'optionalDependencies.c'])
  })

  it('is wired into prepack and behaves red/green from the real package cwd', () => {
    const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
      readonly scripts?: { readonly prepack?: string }
    }
    expect(pkg.scripts?.prepack).toContain('checks/release/npm-pack-guard.ts')

    const blocked = runGuard(npmAgent, '0')
    expect(blocked.status).toBe(1)
    expect(blocked.stderr).toContain('pnpm export-dist')

    expect(runGuard(pnpmAgent, '0').status).toBe(0)
    expect(runGuard(npmAgent, '1').status).toBe(0)
  })
})
