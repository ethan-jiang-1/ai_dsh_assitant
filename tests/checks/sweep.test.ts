/**
 * Policy tests for `tools/dev/tmp.ts` and `tools/maintenance/sweep.ts`.
 *
 * Verifies purpose validation, nested container bucket expansion, scratch-only scoping,
 * open-handle / min-age / keep-list protection, empty parent pruning, reports pruning,
 * and fail-closed lsof refusal on `--apply`.
 */
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { mkTmpDir, normalizePurpose, scratchDir, tmpDir } from '../../tools/dev/tmp.ts'
import { applySweep, collectOpenPaths, planSweep, runReportsSweep, runSweep } from '../../tools/maintenance/sweep.ts'

const createdRoots: string[] = []

function makeTestRoot(): string {
  const root = mkTmpDir('vitest/sweep-test', 'root-')
  createdRoots.push(root)
  return root
}

function setOldMtime(targetPath: string, minutesAgo = 180): void {
  const past = new Date(Date.now() - minutesAgo * 60_000)
  utimesSync(targetPath, past, past)
}

afterEach(() => {
  while (createdRoots.length > 0) {
    const root = createdRoots.pop()
    if (root !== undefined) rmSync(root, { recursive: true, force: true })
  }
})

describe('tools/dev/tmp.ts purpose discipline', () => {
  it('accepts 1-2 kebab-case segments and rejects traversal or malformed names', () => {
    expect(normalizePurpose('verify-bundle')).toBe('verify-bundle')
    expect(normalizePurpose('cdp/chrome-profile')).toBe('cdp/chrome-profile')
    expect(normalizePurpose('scratch/bug-137')).toBe('scratch/bug-137')

    for (const bad of ['', '../etc', 'a/b/c', 'UpperCase', 'with space', '/leading', 'trailing/']) {
      expect(() => normalizePurpose(bad)).toThrow(/invalid purpose/)
    }
    expect(() => normalizePurpose('unregistered-bucket')).toThrow(/unregistered top bucket/)
    expect(() => scratchDir('a/b')).toThrow(/invalid topic/)
    const s = scratchDir('sweep-smoke-check')
    createdRoots.push(s)
    expect(s.replaceAll('\\', '/')).toMatch(/\/runtime\/tmp\/scratch\/sweep-smoke-check$/)
    const t = tmpDir('vitest/sweep-smoke-bucket')
    createdRoots.push(t)
    expect(existsSync(t)).toBe(true)
  })
})

describe('tools/maintenance/sweep.ts nested buckets & protection', () => {
  it('expands vitest/cdp/scratch buckets individually so a fresh run never shields stale siblings', () => {
    const root = makeTestRoot()
    const staleTestHome = join(root, 'vitest', 'assistant-test-home-old')
    const freshTestHome = join(root, 'vitest', 'assistant-test-home-fresh')
    const staleChrome = join(root, 'cdp', 'chrome-profile', 'cdp-driver-old')
    const staleScratch = join(root, 'scratch', 'bug-999')
    const staleRootLog = join(root, 'stray.log')

    mkdirSync(staleTestHome, { recursive: true })
    mkdirSync(freshTestHome, { recursive: true })
    mkdirSync(staleChrome, { recursive: true })
    mkdirSync(staleScratch, { recursive: true })
    writeFileSync(staleRootLog, 'old log\n', 'utf8')

    // Even if vitest/ parent mtime is brand new, staleTestHome inside it must still be reaped.
    setOldMtime(staleTestHome, 120)
    setOldMtime(staleChrome, 120)
    setOldMtime(staleScratch, 120)
    setOldMtime(staleRootLog, 120)

    const plan = planSweep({ root, minAgeMinutes: 60, openPaths: [] })
    const byName = new Map<string, { readonly action: string; readonly reason?: string }>(
      (plan.entries as ReadonlyArray<{ readonly name: string; readonly action: string; readonly reason?: string }>)
        .map(e => [e.name, e]),
    )
    expect(byName.get('vitest/assistant-test-home-old')?.action).toBe('delete')
    expect(byName.get('vitest/assistant-test-home-fresh')?.action).toBe('keep')
    expect(byName.get('vitest/assistant-test-home-fresh')?.reason).toBe('min-age')
    expect(byName.get('cdp/chrome-profile/cdp-driver-old')?.action).toBe('delete')
    expect(byName.get('scratch/bug-999')?.action).toBe('delete')
    expect(byName.get('stray.log')?.action).toBe('delete')

    const deleted = applySweep(plan)
    expect(deleted).toContain('cdp/chrome-profile/cdp-driver-old')
    expect(existsSync(staleTestHome)).toBe(false)
    expect(existsSync(freshTestHome)).toBe(true)
    // Empty intermediate parent `cdp/chrome-profile` and `cdp` are pruned automatically.
    expect(existsSync(join(root, 'cdp', 'chrome-profile'))).toBe(false)
    expect(existsSync(join(root, 'cdp'))).toBe(false)
    // `scratch` is pruned once empty; `root` itself stays.
    expect(existsSync(join(root, 'scratch'))).toBe(false)
    expect(existsSync(root)).toBe(true)
  })

  it('respects --keep, open-handle protection, and --scratch scope', () => {
    const root = makeTestRoot()
    const toolDir = join(root, 'build-check')
    const scratchKeep = join(root, 'scratch', 'keep-this')
    const scratchOpen = join(root, 'scratch', 'live-dir')
    const openFile = join(scratchOpen, 'in-use.txt')
    const strayFile = join(root, 'ad-hoc.txt')

    mkdirSync(toolDir, { recursive: true })
    mkdirSync(scratchKeep, { recursive: true })
    mkdirSync(scratchOpen, { recursive: true })
    writeFileSync(openFile, 'held', 'utf8')
    writeFileSync(strayFile, 'stray', 'utf8')

    for (const p of [toolDir, scratchKeep, openFile, scratchOpen, strayFile]) setOldMtime(p, 240)

    const result = runSweep({
      root,
      apply: true,
      minAgeMinutes: 60,
      keep: ['scratch/keep-this'],
      openPaths: [openFile],
      scratchOnly: true,
    })
    expect('refused' in result).toBe(false)
    if (!('refused' in result)) {
      expect(result.deleted).toEqual(['ad-hoc.txt'])
      const kept = new Map<string, { readonly reason?: string }>(
        (result.plan.entries as ReadonlyArray<{ readonly name: string; readonly reason?: string }>)
          .map(e => [e.name, e]),
      )
      expect(kept.has('build-check')).toBe(false)
      expect(kept.get('scratch/keep-this')?.reason).toBe('keep')
      expect(kept.get('scratch/live-dir')?.reason).toBe('open-handle')
      expect(existsSync(toolDir)).toBe(true)
      expect(existsSync(scratchKeep)).toBe(true)
      expect(existsSync(scratchOpen)).toBe(true)
      expect(existsSync(strayFile)).toBe(false)
    }
  })

  it('refuses --apply fail-closed when lsof cannot scan a missing root error path', () => {
    const missing = join(makeTestRoot(), 'does-not-exist')
    // Non-existent root is a clean empty no-op on runSweep; pass a file as --root to trigger lsof error.
    const fileRoot = join(makeTestRoot(), 'not-a-dir')
    writeFileSync(fileRoot, 'x', 'utf8')
    const res = runSweep({ root: fileRoot, apply: true })
    expect('refused' in res && res.refused).toBe('lsof-unavailable')
    expect(existsSync(missing)).toBe(false)
  })

  it('prunes older reports while retaining the newest N files', () => {
    const reportsRoot = makeTestRoot()
    const files = ['r1.json', 'r2.json', 'r3.json', 'r4.json']
    files.forEach((name, idx) => {
      const p = join(reportsRoot, name)
      writeFileSync(p, '{}', 'utf8')
      setOldMtime(p, (files.length - idx) * 60)
    })

    const res = runReportsSweep({ reportsRoot, keepLatest: 2, apply: true })
    expect(res.deleted).toEqual(['r2.json', 'r1.json'])
    expect(existsSync(join(reportsRoot, 'r4.json'))).toBe(true)
    expect(existsSync(join(reportsRoot, 'r3.json'))).toBe(true)
    expect(existsSync(join(reportsRoot, 'r2.json'))).toBe(false)
    expect(existsSync(join(reportsRoot, 'r1.json'))).toBe(false)
  })

  it('BUG-312: keeps an old parent bucket when a nested file inside it is newer than minAgeMinutes', () => {
    const root = makeTestRoot()
    const bucket = join(root, 'host')
    const nestedDir = join(bucket, 'nested')
    const liveFile = join(nestedDir, 'live.log')
    mkdirSync(nestedDir, { recursive: true })
    writeFileSync(liveFile, 'active log\n', 'utf8')
    // Backdate outer bucket (POSIX preserves child mtime on nestedDir/live.log)
    setOldMtime(bucket, 180)
    const plan = planSweep({ root, minAgeMinutes: 60, openPaths: [] })
    const hostEntry = (plan.entries as ReadonlyArray<{ readonly name: string; readonly action: string; readonly reason?: string }>)
      .find(e => e.name === 'host')
    expect(hostEntry?.action).toBe('keep')
    expect(hostEntry?.reason).toBe('min-age')
  })

  it('BUG-952: collectOpenPaths fails closed on maxBuffer, signal termination, status>1 with empty stderr, and ENOENT', () => {
    const root = makeTestRoot()
    expect(collectOpenPaths(root, () => {
      throw Object.assign(new Error('no matches'), { status: 1, stderr: '', stdout: '' })
    })).toEqual([])
    expect(() => collectOpenPaths(root, () => {
      throw Object.assign(new Error('maxBuffer exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', status: null, stderr: '' })
    })).toThrow(/lsof 扫描失败/u)
    expect(() => collectOpenPaths(root, () => {
      throw Object.assign(new Error('killed'), { status: null, signal: 'SIGTERM', stderr: '' })
    })).toThrow(/lsof 扫描失败/u)
    expect(() => collectOpenPaths(root, () => {
      throw Object.assign(new Error('bad exit'), { status: 2, stderr: '' })
    })).toThrow(/lsof 扫描失败/u)
    expect(() => collectOpenPaths(root, () => {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' })
    })).toThrow(/lsof 不可用/u)
    expect(() => collectOpenPaths(root, () => {
      throw Object.assign(new Error('warning'), { status: 1, stderr: 'lsof: permission denied', stdout: '' })
    })).toThrow(/lsof 扫描失败/u)
    expect(collectOpenPaths(root, () => 'n/a\nn/b\nn/a\n')).toEqual(['/a', '/b'])
  })
})
