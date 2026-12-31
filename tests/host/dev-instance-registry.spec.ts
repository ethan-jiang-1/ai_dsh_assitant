/**
 * BUG-156: the dev instance ledger is keyed by (profile, home), and a recycled pid whose command
 * line is not the dsh CLI must never be handed over as the live instance.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { instanceReusable, pidAlive, registryPath } from '../../tools/dev/instance.ts'

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)))
const tempHomes: string[] = []
afterEach(() => {
  while (tempHomes.length > 0) rmSync(tempHomes.pop()!, { recursive: true, force: true })
})

describe('dev instance isolation (BUG-156 & BUG-266)', () => {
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

  it('refuses to reuse a --debug or custom --patch instance for a default launch while staying compatible with legacy entries', () => {
    const debugPatch = join(repoRoot, 'tools', 'dev', 'overlays', 'debug.overlay.yml')
    const debugEntry = {
      profile: 'dev',
      home: '/home/a',
      url: 'http://127.0.0.1:1234/?token=x',
      pid: 1,
      dshArgs: ['--patch', debugPatch],
      debug: true,
      startedAt: Date.now(),
    }
    const defaultCheck = instanceReusable({ repoRoot, profile: 'dev', home: '/home/a', entry: debugEntry })
    expect(defaultCheck.reusable).toBe(false)
    expect(defaultCheck.reasons.join(' ')).toContain('launch args')

    // Complementary case: requesting the exact same args does not fail the launch-args check,
    // and legacy entries without `dshArgs` stay compatible with default (`[]`) checks.
    const sameArgsCheck = instanceReusable({
      repoRoot,
      profile: 'dev',
      home: '/home/a',
      entry: debugEntry,
      expectedArgs: ['--patch', debugPatch],
    })
    expect(sameArgsCheck.reasons.some(r => r.includes('launch args'))).toBe(false)

    const legacyEntry = {
      profile: 'dev',
      home: '/home/a',
      url: 'http://127.0.0.1:1234/?token=x',
      pid: 1,
      startedAt: Date.now(),
    }
    const legacyCheck = instanceReusable({ repoRoot, profile: 'dev', home: '/home/a', entry: legacyEntry })
    expect(legacyCheck.reasons.some(r => r.includes('launch args'))).toBe(false)
  })

  it('treats the dev port as part of the launch args: switching ports invalidates reuse', () => {
    const entry = {
      profile: 'dev',
      home: '/home/a',
      url: 'http://127.0.0.1:3085/?token=x',
      pid: 1,
      dshArgs: ['--port', '3085'],
      startedAt: Date.now(),
    }
    const samePort = instanceReusable({ repoRoot, profile: 'dev', home: '/home/a', entry, expectedArgs: ['--port', '3085'] })
    expect(samePort.reasons.some(r => r.includes('launch args'))).toBe(false)

    const otherPort = instanceReusable({ repoRoot, profile: 'dev', home: '/home/a', entry, expectedArgs: ['--port', '3086'] })
    expect(otherPort.reasons.join(' ')).toContain('launch args')
  })

  it('invalidates reusable dev instance when <home>/cabinet/tool-policies.yaml is newer than startedAt (BUG-630)', () => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'dev-inst-tp-'))
    tempHomes.push(fakeHome)
    mkdirSync(join(fakeHome, 'cabinet'), { recursive: true })
    const pastStartedAt = Date.now() - 60_000
    writeFileSync(join(fakeHome, 'cabinet', 'tool-policies.yaml'), 'schemaVersion: 1\nrules: []\n', 'utf8')
    const res = instanceReusable({
      repoRoot,
      profile: 'dev',
      home: fakeHome,
      entry: {
        profile: 'dev',
        home: fakeHome,
        url: 'http://127.0.0.1:1234/?token=x',
        pid: 1,
        startedAt: pastStartedAt,
      },
    })
    expect(res.reusable).toBe(false)
    expect(res.reasons.some(r => r.includes('artifacts changed after the instance started'))).toBe(true)
  })
})
