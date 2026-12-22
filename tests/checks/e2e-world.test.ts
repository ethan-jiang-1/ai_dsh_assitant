/**
 * Unit + negative-control checks for the isolated E2E / probe test world (`tools/dev/e2e-world.ts`).
 *
 * The contract under test: test data lives only under `runtime/e2e/`, the persistent dev home is
 * never accepted as a target, per-run homes are unique and marked, and cleanup accepts only a
 * marked test zone while leaving the dev home untouched.
 */
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  assertIsolatedE2ePath,
  cleanE2eWorld,
  createE2eRunHome,
  E2E_RUN_MARKER,
  E2E_ZONE_MARKER,
  e2ePaths,
  ensureE2eZone,
  prepareE2eHome,
} from '../../tools/dev/e2e-world.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

describe('e2e-world isolated test home', () => {
  it('derives paths under runtime/e2e and rejects the dev home or outside paths', () => {
    const runtimeBase = mkTmpDir('vitest/e2e-world-test', 'paths-')
    try {
      const paths = e2ePaths(runtimeBase)
      expect(paths.root).toBe(join(runtimeBase, 'e2e'))
      expect(paths.home).toBe(join(runtimeBase, 'e2e', 'home'))
      expect(paths.runs).toBe(join(runtimeBase, 'e2e', 'runs'))

      expect(() => { assertIsolatedE2ePath(paths.root, runtimeBase) }).not.toThrow()
      expect(() => { assertIsolatedE2ePath(paths.home, runtimeBase) }).not.toThrow()
      expect(() => { assertIsolatedE2ePath(join(runtimeBase, 'harness-home'), runtimeBase) }).toThrow(/dev home/u)
      expect(() => { assertIsolatedE2ePath(join(runtimeBase, 'harness-home', 'sessions'), runtimeBase) }).toThrow(/dev home|outside runtime\/e2e/u)
      expect(() => { assertIsolatedE2ePath(join(runtimeBase, 'tmp', 'rogue'), runtimeBase) }).toThrow(/outside runtime\/e2e/u)
    } finally {
      rmSync(runtimeBase, { recursive: true, force: true })
    }
  })

  it('creates unique marked per-run homes inside runtime/e2e/runs', () => {
    const runtimeBase = mkTmpDir('vitest/e2e-world-test', 'runs-')
    try {
      const paths = ensureE2eZone(runtimeBase)
      expect(existsSync(join(paths.root, E2E_ZONE_MARKER))).toBe(true)
      const first = createE2eRunHome('cdp-journeys', runtimeBase)
      const second = createE2eRunHome('cdp-journeys', runtimeBase)
      expect(first).not.toBe(second)
      expect(first.startsWith(join(paths.runs, 'cdp-journeys-'))).toBe(true)
      expect(second.startsWith(join(paths.runs, 'cdp-journeys-'))).toBe(true)
      expect(existsSync(join(first, E2E_RUN_MARKER))).toBe(true)
      expect(existsSync(join(second, E2E_RUN_MARKER))).toBe(true)
      expect(first).not.toContain('harness-home')
    } finally {
      rmSync(runtimeBase, { recursive: true, force: true })
    }
  })

  it('prepares the persistent test home inside runtime/e2e and leaves the dev home alone', () => {
    const runtimeBase = mkTmpDir('vitest/e2e-world-test', 'prepare-')
    try {
      mkdirSync(join(runtimeBase, 'harness-home'), { recursive: true })
      const prepared = prepareE2eHome({ runtimeBase, stageCredentials: false })
      expect(prepared.home).toBe(join(runtimeBase, 'e2e', 'home'))
      expect(prepared.credentialState).toBe('absent')
      expect(existsSync(join(runtimeBase, 'harness-home', '.credentials.yaml'))).toBe(false)
    } finally {
      rmSync(runtimeBase, { recursive: true, force: true })
    }
  })

  it('cleans only the test zone and supports runs-only and dry-run', () => {
    const runtimeBase = mkTmpDir('vitest/e2e-world-test', 'clean-')
    try {
      const devSentinel = join(runtimeBase, 'harness-home', 'sessions', 'real-session')
      mkdirSync(devSentinel, { recursive: true })
      writeFileSync(join(devSentinel, 'session.v4.jsonl'), '{}\n', 'utf8')
      ensureE2eZone(runtimeBase)
      const runHome = createE2eRunHome('cdp-journeys', runtimeBase)
      const homeSession = join(runtimeBase, 'e2e', 'home', 'sessions', 'test-session')
      mkdirSync(homeSession, { recursive: true })

      const dryRun = cleanE2eWorld({ runtimeBase, dryRun: true, stopInstances: false })
      expect(dryRun.removed).toEqual([join(runtimeBase, 'e2e')])
      expect(existsSync(runHome)).toBe(true)

      const runsOnly = cleanE2eWorld({ runtimeBase, runsOnly: true, stopInstances: false })
      expect(runsOnly.removed).toEqual([runHome])
      expect(existsSync(runHome)).toBe(false)
      expect(existsSync(homeSession)).toBe(true)

      const full = cleanE2eWorld({ runtimeBase, stopInstances: false })
      expect(full.removed).toEqual([join(runtimeBase, 'e2e')])
      expect(existsSync(join(runtimeBase, 'e2e'))).toBe(false)
      expect(existsSync(join(devSentinel, 'session.v4.jsonl'))).toBe(true)
    } finally {
      rmSync(runtimeBase, { recursive: true, force: true })
    }
  })

  it('refuses to clean an unmarked directory that only happens to sit at runtime/e2e', () => {
    const runtimeBase = mkTmpDir('vitest/e2e-world-test', 'unmarked-')
    try {
      const fakeHome = join(runtimeBase, 'e2e', 'home')
      mkdirSync(fakeHome, { recursive: true })
      writeFileSync(join(fakeHome, 'not-ours.txt'), 'keep\n', 'utf8')
      expect(() => cleanE2eWorld({ runtimeBase, stopInstances: false })).toThrow(/missing \.e2e-zone marker/u)
      expect(existsSync(join(fakeHome, 'not-ours.txt'))).toBe(true)
    } finally {
      rmSync(runtimeBase, { recursive: true, force: true })
    }
  })

  it('BUG-948: refuses a symlinked runtime/e2e root (both live and dangling targets)', () => {
    const base = mkTmpDir('vitest/e2e-world-test', 'symlink-')
    try {
      const rt = join(base, 'runtime')
      const ext = join(base, 'outside')
      mkdirSync(rt, { recursive: true })
      mkdirSync(ext, { recursive: true })
      symlinkSync(ext, join(rt, 'e2e'))
      expect(() => { assertIsolatedE2ePath(e2ePaths(rt).home, rt) }).toThrow(/symlinked runtime\/e2e root/u)

      rmSync(join(rt, 'e2e'), { force: true })
      symlinkSync(join(base, 'does-not-exist'), join(rt, 'e2e'))
      expect(() => { assertIsolatedE2ePath(e2ePaths(rt).home, rt) }).toThrow(/symlinked runtime\/e2e root/u)

      // Dangling child symlink pointing into harness-home must also be rejected.
      rmSync(join(rt, 'e2e'), { force: true })
      mkdirSync(join(rt, 'e2e'), { recursive: true })
      symlinkSync(join(rt, 'harness-home', 'future-session'), join(rt, 'e2e', 'home'))
      expect(() => { assertIsolatedE2ePath(e2ePaths(rt).home, rt) }).toThrow(/dev home/u)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
