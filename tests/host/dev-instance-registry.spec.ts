/**
 * BUG-156: the dev instance ledger is keyed by (profile, home), and a recycled pid whose command
 * line is not the dsh CLI must never be handed over as the live instance.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { instanceReusable, pidAlive, registryPath } = require('../../tools/dev/instance.mjs') as {
  instanceReusable: (input: {
    repoRoot: string
    profile: string
    home?: string
    entry: Record<string, unknown> | null
  }) => { reusable: boolean; reasons: string[] }
  pidAlive: (pid: unknown) => boolean
  registryPath: (repoRoot: string, profile?: string, home?: string) => string
}

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)))

describe('BUG-156 & BUG-266 dev instance isolation', () => {
  it('keeps one ledger entry per profile and home', () => {
    const a = registryPath(repoRoot, 'dev', '/home/a')
    const b = registryPath(repoRoot, 'dev', '/home/b')
    const c = registryPath(repoRoot, 'dev-task', '/home/a')
    expect(a).not.toBe(b)
    expect(a).not.toBe(c)
    expect(a).toContain('instance-dev-')
  })

  it('refuses an entry recorded for another home or profile', () => {
    const entry = { profile: 'dev', home: '/home/a', url: 'http://127.0.0.1:1234/?token=x', pid: 1, startedAt: Date.now() }
    expect(instanceReusable({ repoRoot, profile: 'dev', home: '/home/b', entry }).reasons.join(' ')).toContain('home')
    expect(instanceReusable({ repoRoot, profile: 'dev-task', home: '/home/a', entry }).reasons.join(' ')).toContain('profile')
  })

  it('never treats an unrelated live pid as the instance (BUG-266)', () => {
    const entry = { profile: 'dev', home: join(repoRoot, 'runtime', 'harness-home'), url: 'http://127.0.0.1:1234/?token=x', pid: process.pid, startedAt: Date.now() }
    const verdict = instanceReusable({ repoRoot, profile: 'dev', entry })
    expect(verdict.reusable).toBe(false)
    expect(verdict.reasons.join(' ')).toMatch(/not running|command/)
    expect(pidAlive(process.pid)).toBe(false)
    expect(pidAlive(0)).toBe(false)
    expect(pidAlive(-1)).toBe(false)
  })
})
