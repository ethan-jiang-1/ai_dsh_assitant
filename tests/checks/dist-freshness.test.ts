/**
 * Negative-control tests for `checks/release/dist-freshness.ts` (release-gated, not a V2 gate):
 * a local tarball is trustworthy only while its build record still matches the shipped inputs and
 * the tarball bytes. Commit identity is informational, so a commit alone must not turn this red.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { distFreshnessProblems, shippedInputFiles, sourceTreeSha256 } from '../../checks/release/dist-freshness.ts'

const HEAD = 'a'.repeat(40)
const SOURCE = 'b'.repeat(64)
const SHA = 'c'.repeat(64)
const PACKAGE_DIR = fileURLToPath(new URL('../../packages/dsh-smart-assistant', import.meta.url))

const record = (overrides: Record<string, unknown> = {}): string => JSON.stringify({
  name: 'dsh-smart-assistant',
  version: '0.3.0',
  commit: HEAD,
  dirty: false,
  sourceHash: SOURCE,
  sha256: SHA,
  generatedAt: '2026-12-09T00:00:00.000Z',
  ...overrides,
})

describe('dist-freshness', () => {
  it('passes when the record matches the shipped inputs and the tarball digest', () => {
    expect(distFreshnessProblems({ sourceHash: SOURCE, tarballSha256: SHA, sidecarText: record() })).toEqual([])
  })

  it('does not treat a commit-only difference as stale (committing files does not change bytes)', () => {
    expect(distFreshnessProblems({
      sourceHash: SOURCE,
      tarballSha256: SHA,
      sidecarText: record({ commit: 'd'.repeat(40), dirty: true }),
    })).toEqual([])
  })

  it('fails closed when the record is missing, unparseable, or the inputs/bytes changed', () => {
    const missing = distFreshnessProblems({ sourceHash: SOURCE, tarballSha256: SHA, sidecarText: undefined })
    expect(missing).toHaveLength(1)
    expect(missing[0]).toContain('missing build record')
    expect(distFreshnessProblems({ sourceHash: SOURCE, tarballSha256: SHA, sidecarText: 'not json' })[0]).toContain('not valid JSON')
    expect(distFreshnessProblems({ sourceHash: SOURCE, tarballSha256: SHA, sidecarText: '[]' })[0]).toContain('not a JSON object')

    const inputsChanged = distFreshnessProblems({ sourceHash: 'e'.repeat(64), tarballSha256: SHA, sidecarText: record() })
    expect(inputsChanged).toHaveLength(1)
    expect(inputsChanged[0]).toContain('shipped inputs changed')

    const bytesChanged = distFreshnessProblems({ sourceHash: SOURCE, tarballSha256: 'f'.repeat(64), sidecarText: record() })
    expect(bytesChanged).toHaveLength(1)
    expect(bytesChanged[0]).toContain('sha256 mismatch')
  })

  it('hashes the real shipped input set deterministically and includes the patch + README', () => {
    const files = shippedInputFiles(PACKAGE_DIR)
    expect(files).toContain('package.json')
    expect(files).toContain('patches/cabinet-core.patch.yml')
    expect(files).toContain('patches/executive-shell.patch.yml')
    expect(files).toContain('headless.patch.yml')
    expect(files).toContain('README.md')
    // `lib/` is a gitignored build product: a clean clone runs this lane before the build.
    if (existsSync(join(PACKAGE_DIR, 'lib'))) {
      expect(files.some(file => file.startsWith('lib/'))).toBe(true)
    }
    expect(files.some(file => file.endsWith('.map'))).toBe(false)
    expect(sourceTreeSha256(PACKAGE_DIR)).toMatch(/^[0-9a-f]{64}$/)
    expect(sourceTreeSha256(PACKAGE_DIR)).toBe(sourceTreeSha256(PACKAGE_DIR))
  })
})
