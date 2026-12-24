/**
 * Contract tests for content-addressed vendor stamping (`tools/dev/vendor-stamp.ts`,
 * `tools/dev/launch-mode.ts`), parallel `--noEmit` typecheck (`checks/verify/typecheck.ts`), and
 * `package.json` closing-cost deduplication.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { buildTscArgs, missingBuiltDtsHint, missingBuiltLibHint, runTypecheckProjects, type TypecheckProjectResult } from '../../checks/verify/typecheck.ts'
import { chooseLaunchMode } from '../../tools/dev/launch-mode.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  isStampCurrent,
  parseVendorStamp,
  readVendorStamp,
  stampPath,
  writeVendorStamp,
  type VendorStampIdentity,
} from '../../tools/dev/vendor-stamp.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const tempRoots: string[] = []

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const VALID_SHA = '9c2670d3bce5275e0d1610272958121af87787bb'
const OTHER_SHA = '0000000000000000000000000000000000000001'
const VALID_LOCK = 'c24a38565023f08480f3832a554a676ad7479d36c0868063c85ad66ba6d3e68a'
const OTHER_LOCK = 'f'.repeat(64)

const BASE_IDENTITY: VendorStampIdentity = {
  vendorSha: VALID_SHA,
  vendorLockSha256: VALID_LOCK,
  platform: 'linux',
  arch: 'x64',
  nodeMajor: 24,
}

describe('vendor-stamp: content-addressed freshness', () => {
  it('round-trips a valid stamp under runtime/state/ and validates identity fields strictly', () => {
    const root = mkTmpDir('scratch/vendor-stamp-test', 'repo-')
    tempRoots.push(root)

    expect(readVendorStamp(root)).toBeUndefined()
    writeVendorStamp(root, BASE_IDENTITY)
    const loaded = readVendorStamp(root)
    expect(loaded).toEqual({ schemaVersion: 1, ...BASE_IDENTITY })
    expect(stampPath(root)).toBe(join(root, 'runtime', 'state', 'vendor-artifacts.stamp.json'))

    expect(isStampCurrent(loaded, BASE_IDENTITY)).toBe(true)
    expect(isStampCurrent(loaded, { ...BASE_IDENTITY, vendorSha: OTHER_SHA })).toBe(false)
    expect(isStampCurrent(loaded, { ...BASE_IDENTITY, vendorLockSha256: OTHER_LOCK })).toBe(false)
    expect(isStampCurrent(loaded, { ...BASE_IDENTITY, platform: 'darwin' })).toBe(false)
    expect(isStampCurrent(loaded, { ...BASE_IDENTITY, arch: 'arm64' })).toBe(false)
    expect(isStampCurrent(loaded, { ...BASE_IDENTITY, nodeMajor: 26 })).toBe(false)
    expect(isStampCurrent(undefined, BASE_IDENTITY)).toBe(false)
  })

  it('rejects corrupt, wrong-schema, short-SHA, or invalid-nodeMajor stamps', () => {
    expect(parseVendorStamp('{bad json')).toBeUndefined()
    expect(parseVendorStamp(JSON.stringify({ ...BASE_IDENTITY, schemaVersion: 2 }))).toBeUndefined()
    expect(parseVendorStamp(JSON.stringify({ ...BASE_IDENTITY, schemaVersion: 1, vendorSha: 'short' }))).toBeUndefined()
    expect(parseVendorStamp(JSON.stringify({ ...BASE_IDENTITY, schemaVersion: 1, vendorLockSha256: 'bad' }))).toBeUndefined()
    expect(parseVendorStamp(JSON.stringify({ ...BASE_IDENTITY, schemaVersion: 1, platform: '' }))).toBeUndefined()
    expect(parseVendorStamp(JSON.stringify({ ...BASE_IDENTITY, schemaVersion: 1, nodeMajor: 0 }))).toBeUndefined()
    expect(parseVendorStamp(JSON.stringify({ ...BASE_IDENTITY, schemaVersion: 1, nodeMajor: 24.5 }))).toBeUndefined()
  })

  it('chooseLaunchMode trusts a matching stampSha even when builtMtime < recordMtime, and rejects stale stamps', () => {
    const base = {
      fromSource: false,
      built: true,
      recordedSha: VALID_SHA,
      headSha: VALID_SHA,
    }
    // CI cache hit: actions/checkout gave UPSTREAM.md a newer mtime than restored lib/bin.js,
    // yet the restored stamp matches HEAD → still boots from built lib/.
    expect(chooseLaunchMode({
      ...base,
      builtMtime: 1000,
      recordMtime: 2000,
      stampSha: VALID_SHA,
    })).toEqual({ mode: 'built', reason: '' })

    // Stale stamp after pin move: even if mtime happens to look newer, mismatched stamp falls back to source.
    const stale = chooseLaunchMode({
      ...base,
      builtMtime: 3000,
      recordMtime: 2000,
      stampSha: OTHER_SHA,
    })
    expect(stale.mode).toBe('source')
    expect(stale.reason).toContain('stamp does not match')

    // Absent stamp preserves legacy builtMtime < recordMtime guard.
    const legacyStale = chooseLaunchMode({
      ...base,
      builtMtime: 1000,
      recordMtime: 2000,
    })
    expect(legacyStale.mode).toBe('source')
    expect(legacyStale.reason).toContain('older than the pin record')
  })
})

describe('checks/verify/typecheck.ts: parallel --noEmit runner', () => {
  it('preserves declaration order even when projects settle out of order, and fails closed on empty/error', async () => {
    expect(buildTscArgs('tsconfig.scripts.json', '/tsc')).toEqual([
      '/tsc', '--noEmit', '-p', 'tsconfig.scripts.json', '--pretty', 'false',
    ])

    expect(await runTypecheckProjects([], async () => ({
      project: 'x', ok: true, status: 0, output: '', durationMs: 1,
    }))).toEqual({ ok: false, results: [] })

    const delays: Record<string, number> = { a: 40, b: 5, c: 20 }
    const summary = await runTypecheckProjects(['a', 'b', 'c'], async (project): Promise<TypecheckProjectResult> => {
      await new Promise(resolve => setTimeout(resolve, delays[project] ?? 0))
      return {
        project,
        ok: project !== 'b',
        status: project === 'b' ? 2 : 0,
        output: project === 'b' ? 'error TS2307' : '',
        durationMs: delays[project] ?? 0,
      }
    })
    expect(summary.ok).toBe(false)
    expect(summary.results.map(r => r.project)).toEqual(['a', 'b', 'c'])
    expect(summary.results.map(r => r.ok)).toEqual([true, false, true])

    let inFlight = 0
    let maxInFlight = 0
    const bounded = await runTypecheckProjects(
      ['a', 'b', 'c', 'd', 'e'],
      async (project): Promise<TypecheckProjectResult> => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise(resolve => setTimeout(resolve, project === 'a' ? 35 : 15))
        inFlight -= 1
        return { project, ok: true, status: 0, output: '', durationMs: 1 }
      },
      { concurrency: 2 },
    )
    expect(bounded.ok).toBe(true)
    expect(maxInFlight).toBe(2)
    expect(bounded.results.map(r => r.project)).toEqual(['a', 'b', 'c', 'd', 'e'])

    const scriptsFailure: TypecheckProjectResult[] = [{
      project: 'tsconfig.scripts.json', ok: false, status: 2, output: 'TS2307', durationMs: 1,
    }]
    expect(missingBuiltLibHint(scriptsFailure, '/repo', () => false)).toContain('pnpm build')
    expect(missingBuiltLibHint(scriptsFailure, '/repo', () => true)).toBeUndefined()
    expect(missingBuiltDtsHint('/repo', () => false)).toContain('pnpm build')
    expect(missingBuiltDtsHint('/repo', () => true)).toBeUndefined()
  })

  it('bare Node 24 CLI rejects unknown flags and missing projects loudly', () => {
    let exited = 0
    try {
      execFileSync(process.execPath, [join(repoRoot, 'checks', 'verify', 'typecheck.ts')], { encoding: 'utf8', stdio: 'pipe' })
    } catch (error) {
      exited = (error as { readonly status?: number }).status ?? 1
    }
    expect(exited).toBe(2)
  })
})

describe('package.json closing-cost contract', () => {
  it('avoids duplicate build in check and duplicate probe:gates in check:ci while keeping core typecheck', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      readonly scripts?: Record<string, string>
    }
    const scripts = pkg.scripts ?? {}
    expect(scripts.typecheck).toContain('checks/verify/typecheck.ts')
    expect(scripts.typecheck).toContain('packages/dsh-smart-assistant/tsconfig.core.json')
    expect(scripts.check).toContain('tsx checks/test/run.ts')
    expect(scripts.check).not.toContain('pnpm test')
    expect(scripts['check:ci']).toContain('vendor-artifacts')
    expect(scripts['check:ci']).not.toContain('probe:gates')
  })
})
