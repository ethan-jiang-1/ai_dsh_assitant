/**
 * Negative-control tests for `checks/release/dist-freshness.ts` (release-gated, not a V2 gate):
 * a local tarball is trustworthy only while its build record still matches the shipped inputs and
 * the tarball bytes. Commit identity is informational, so a commit alone must not turn this red.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  distFreshnessProblems,
  recordedReleaseCommit,
  releaseManualProvenanceProblems,
  shippedInputFiles,
  sourceTreeSha256,
} from '../../checks/release/dist-freshness.ts'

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

describe('release manual provenance (moved from Gate 11d)', () => {
  const BUILT = 'a'.repeat(40)
  const manual = (sha: string, tree: string): string =>
    `# 手册\n\n| | |\n|---|---|\n| 源码 commit | \`${sha}\` |\n| 构建工作树 | ${tree} |\n| 安装包 sha256 | \`${'f'.repeat(64)}\` |\n`
  const base = {
    headSha: 'c'.repeat(40),
    isAncestor: (): boolean => true,
    changedSince: (): readonly string[] => [],
  }

  it('accepts a clean build from an ancestor commit with no package drift', () => {
    expect(recordedReleaseCommit(manual(BUILT, 'clean'))).toBe(BUILT)
    expect(releaseManualProvenanceProblems({ ...base, manualText: manual(BUILT, 'clean') })).toEqual([])
  })

  it('accepts a repo that carries no exported manual at all', () => {
    expect(releaseManualProvenanceProblems({ ...base, manualText: undefined })).toEqual([])
  })

  it('reds when the recorded build tree was dirty', () => {
    const problems = releaseManualProvenanceProblems({
      ...base,
      manualText: manual(BUILT, 'dirty（构建时含未提交改动）'),
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('_dist/安装手册.md')
    expect(problems[0]).toContain('dirty')
  })

  it('reds when the recorded commit is not an ancestor of HEAD', () => {
    const problems = releaseManualProvenanceProblems({
      ...base,
      manualText: manual(BUILT, 'clean'),
      isAncestor: () => false,
    })
    expect(problems.some(p => p.includes('not an ancestor of HEAD'))).toBe(true)
  })

  it('reds when the package changed after the recorded build, and names what moved', () => {
    const problems = releaseManualProvenanceProblems({
      ...base,
      manualText: manual(BUILT, 'clean'),
      changedSince: () => [
        'packages/dsh-smart-assistant/src/host/verify-tool.ts',
        'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml',
        'packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml',
        'packages/dsh-smart-assistant/schema/seat.schema.json',
      ],
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('4 file(s)')
    expect(problems[0]).toContain('+1 more')
    expect(problems[0]).toContain('pnpm export-dist')
  })

  it('reds when the manual lost its 源码 commit row', () => {
    const problems = releaseManualProvenanceProblems({ ...base, manualText: '# 手册\n' })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('源码 commit')
  })

  it('wires --check-manual through the dist-freshness CLI hermetically (missing and dirty manual fail loudly)', () => {
    const cli = fileURLToPath(new URL('../../checks/release/dist-freshness.ts', import.meta.url))
    const tempRoot = mkTmpDir('scratch/dist-freshness-cli')
    const runCli = (): { readonly status: number; readonly stderr: string } => {
      try {
        execFileSync(process.execPath, [cli, '--root', tempRoot, '--check-manual'], {
          cwd: tempRoot,
          encoding: 'utf8',
          stdio: 'pipe',
        })
        return { status: 0, stderr: '' }
      } catch (error) {
        const status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
        const rawStderr = (error as { stderr?: unknown }).stderr
        const stderr = typeof rawStderr === 'string' ? rawStderr : Buffer.isBuffer(rawStderr) ? rawStderr.toString('utf8') : ''
        return { status, stderr }
      }
    }
    try {
      const pkgDir = join(tempRoot, 'packages', 'dsh-smart-assistant')
      mkdirSync(pkgDir, { recursive: true })
      writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'dsh-smart-assistant', version: '0.5.0' }), 'utf8')

      const missing = runCli()
      expect(missing.status).toBe(1)
      expect(missing.stderr).toContain('_dist/安装手册.md: missing')

      execFileSync('git', ['init', '-q'], { cwd: tempRoot })
      execFileSync('git', ['add', '.'], { cwd: tempRoot })
      execFileSync('git', ['commit', '-q', '-m', 'chore: seed'], {
        cwd: tempRoot,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      })
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: tempRoot, encoding: 'utf8' }).trim()
      mkdirSync(join(tempRoot, '_dist'), { recursive: true })
      writeFileSync(
        join(tempRoot, '_dist', '安装手册.md'),
        `# 手册\n\n| | |\n|---|---|\n| 源码 commit | \`${sha}\` |\n| 构建工作树 | dirty |\n`,
        'utf8',
      )

      const dirty = runCli()
      expect(dirty.status).toBe(1)
      expect(dirty.stderr).toContain('dirty')
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })
})
