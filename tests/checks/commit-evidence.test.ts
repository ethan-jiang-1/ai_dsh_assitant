/**
 * Negative controls for the pre-push commit-evidence rules.
 *
 * The rules exist because `.agents/skills/commit-adversarial-review` and `docs/testing.md` §五.3
 * were prose with zero references in `checks/`, `tests/`, `tools/` or `.github/`, and because
 * `033b4ae` / `69fc494` each re-aligned old assertions in the same commit as the behaviour change
 * with no stated contract basis.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  COMMIT_EVIDENCE_BASELINE_SHA,
  commitEvidenceProblems,
  type CommitEvidence,
} from '../../tools/maintenance/commit-evidence.ts'

function commit(overrides: Partial<CommitEvidence> = {}): CommitEvidence {
  return {
    sha: 'abcdef1234567890',
    subject: 'fix(core): something',
    files: [],
    body: '',
    ...overrides,
  }
}

describe('high-risk surfaces demand an adversarial-review record', () => {
  const highRisk: readonly (readonly [string, string])[] = [
    ['packages/dsh-smart-assistant/src/core/ifc/guard.ts', 'core-ifc'],
    ['packages/dsh-smart-assistant/src/core/safety/fs.ts', 'core-safety'],
    ['packages/dsh-smart-assistant/src/core/safety/atomic-write.ts', 'fs-boundary-owners'],
    ['packages/dsh-smart-assistant/src/core/knowledge/catalog.ts', 'core-knowledge'],
    ['packages/dsh-smart-assistant/src/core/verify/verification-trust.ts', 'core-verify'],
    ['packages/dsh-smart-assistant/src/core/brain/recall.ts', 'core-brain-dream-growth'],
    ['packages/dsh-smart-assistant/src/core/dream/schema.ts', 'core-brain-dream-growth'],
    ['packages/dsh-smart-assistant/src/core/growth/proposals.ts', 'core-brain-dream-growth'],
    ['packages/dsh-smart-assistant/src/core/roster/matters.ts', 'core-roster-state'],
    ['packages/dsh-smart-assistant/src/core/roster/portability.ts', 'core-roster-state'],
    ['packages/dsh-smart-assistant/src/core/roster/store.ts', 'core-roster-state'],
    ['packages/dsh-smart-assistant/src/host/routes/brain-routes.ts', 'host-routes'],
    ['packages/dsh-smart-assistant/src/host/growth-coordinator.ts', 'host-coordinators'],
    ['packages/dsh-smart-assistant/src/host/brain-hooks.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/brain-consolidation.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/seat-effort-controller.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/serial-queue.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/memory-llm-seams.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/verify-tool.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/tools/verify-deliverable-tool.ts', 'host-tools'],
    ['packages/dsh-smart-assistant/src/host/service.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/host-extension-registry.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/session-prompt-state.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/ifc-hooks.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/index.ts', 'host-entries-and-guards'],
    ['packages/dsh-smart-assistant/src/roster.ts', 'host-entries-and-guards'],
    ['packages/dsh-smart-assistant/src/host/headless-guard.ts', 'host-entries-and-guards'],
    ['packages/dsh-smart-assistant/src/host/skill-provider.ts', 'host-entries-and-guards'],
    ['packages/dsh-smart-assistant/src/host/inbox-watcher.ts', 'host-entries-and-guards'],
    ['packages/dsh-smart-assistant/src/host/dispatch-settlement.ts', 'host-entries-and-guards'],
    ['packages/dsh-smart-assistant/src/host/observability.ts', 'fs-boundary-owners'],
    ['packages/dsh-smart-assistant/src/host/host-fs-gateway.ts', 'host-fs-gateway'],
    ['packages/dsh-smart-assistant/patches/cabinet-core.patch.yml', 'bundle-security-patches'],
    ['packages/dsh-smart-assistant/headless.patch.yml', 'bundle-security-patches'],
    ['packages/dsh-smart-assistant/src/client/contract/api.ts', 'client-cross-surface'],
  ]

  it.each(highRisk)('flags %s (%s) without a trailer', (file, id) => {
    const problems = commitEvidenceProblems(commit({ files: [file] }))
    expect(problems.some(p => p.message.includes(id) && p.message.includes('Adversarial-Review:'))).toBe(true)
  })

  it('accepts a commit that carries the Adversarial-Review trailer', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
      body: 'Adversarial-Review: fresh-context 4-shot over the diff, 2 findings fixed in-slice\n',
    }))).toEqual([])
  })

  it('rejects an empty Adversarial-Review trailer value', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
      body: 'Adversarial-Review:\n',
    }))
    expect(problems.some(p => p.message.includes('Adversarial-Review:'))).toBe(true)
  })

  it('does not flag a roster file outside the named state surfaces', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/roster/sources.ts'],
    }))).toEqual([])
  })

  it('does not flag a high-risk surface mentioned only in the message, not in the diff', () => {
    expect(commitEvidenceProblems(commit({
      files: ['docs/policy.md'],
      body: 'mentions core/ifc/guard.ts in prose\n',
    }))).toEqual([])
  })
})

describe('a commit that changes behaviour and re-aligns a test must name the contract', () => {
  it('flags src + tests without a Contract trailer', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/roster/sources.ts', 'tests/core/roster-and-rotation.spec.ts'],
    }))
    expect(problems.some(p => p.message.includes('Contract:'))).toBe(true)
  })

  it('accepts src + tests with a Contract trailer', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/roster/sources.ts', 'tests/core/roster-and-rotation.spec.ts'],
      body: 'Contract: docs/contracts/data-model.md §seat — the new expectation is the contract\n',
    }))).toEqual([])
  })

  it('leaves a src-only or tests-only commit alone', () => {
    expect(commitEvidenceProblems(commit({ files: ['packages/dsh-smart-assistant/src/core/roster/sources.ts'] }))).toEqual([])
    expect(commitEvidenceProblems(commit({ files: ['tests/core/roster-and-rotation.spec.ts'] }))).toEqual([])
  })

  it('reports review and contract problems when a high-risk src+tests commit has neither', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts', 'tests/core/ifc-and-calc.spec.ts'],
    }))
    expect(problems).toHaveLength(2)
  })
})

describe('Hard Rule 6: multi-file code commits (>= 3 code files) require a backlog card or Card trailer', () => {
  const threeCodeFiles = [
    'packages/dsh-smart-assistant/src/core/roster/sources.ts',
    'packages/dsh-smart-assistant/src/client/contract/i18n.ts',
    'packages/dsh-smart-assistant/src/client/contract/ids.ts',
  ]

  it('flags >= 3 code files with neither a backlog card edit nor a Card trailer', () => {
    const problems = commitEvidenceProblems(commit({ files: threeCodeFiles }))
    expect(problems).toHaveLength(1)
    expect(problems[0]?.message).toContain('Card:')
  })

  it('passes when the commit updates a card under _backlog/issues/ or provides a Card trailer', () => {
    expect(commitEvidenceProblems(commit({
      files: [...threeCodeFiles, '_backlog/issues/261224-gap-remediation-campaign.md'],
    }))).toEqual([])
    expect(commitEvidenceProblems(commit({
      files: threeCodeFiles,
      body: 'Card: _backlog/issues/261224-gap-remediation-campaign.md\n',
    }))).toEqual([])
  })
})

describe('baseline ancestry and retired Class-Premise boilerplate', () => {
  it('grandfathers ancestors of the pinned baseline but flags its descendants', () => {
    expect(COMMIT_EVIDENCE_BASELINE_SHA).toMatch(/^[a-f0-9]{40}$/u)
    const base = mkTmpDir('scratch/commit-evidence-baseline')
    const repo = join(base, 'repo')
    const cli = join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-cli.ts')
    try {
      execFileSync('git', ['clone', '--quiet', '--shared', '--no-checkout', process.cwd(), repo], { stdio: 'ignore' })
      execFileSync('git', ['checkout', '--quiet', COMMIT_EVIDENCE_BASELINE_SHA], { cwd: repo })
      mkdirSync(join(repo, 'packages', 'dsh-smart-assistant', 'src', 'core', 'ifc'), { recursive: true })
      writeFileSync(join(repo, 'packages', 'dsh-smart-assistant', 'src', 'core', 'ifc', 'baseline-descendant.ts'), 'export {}\n', 'utf8')
      execFileSync('git', ['add', '.'], { cwd: repo })
      execFileSync('git', ['commit', '-q', '-m', 'chore: new unreviewed high-risk change'], {
        cwd: repo,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      })
      const descendant = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
      let status = 0
      try {
        execFileSync(process.execPath, [cli, descendant], { cwd: repo, stdio: 'pipe' })
      } catch (error) {
        status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
      }
      expect(status).toBe(1)
      expect(execFileSync(process.execPath, [cli, COMMIT_EVIDENCE_BASELINE_SHA], { cwd: repo, encoding: 'utf8' })).toBe('')
      const ancestor = execFileSync('git', ['rev-parse', '--verify', `${COMMIT_EVIDENCE_BASELINE_SHA}~1`], {
        cwd: repo,
        encoding: 'utf8',
      }).trim()
      expect(execFileSync(process.execPath, [cli, ancestor], { cwd: repo, encoding: 'utf8' })).toBe('')
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('flags an author-dated legacy-era commit supplied by the range', () => {
    const root = mkTmpDir('scratch/commit-evidence-cli')
    try {
      execFileSync('git', ['init', '-q'], { cwd: root })
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root })
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: root })
      mkdirSync(join(root, 'packages', 'dsh-smart-assistant', 'src', 'core', 'ifc'), { recursive: true })
      writeFileSync(join(root, 'packages', 'dsh-smart-assistant', 'src', 'core', 'ifc', 'baseline-descendant.ts'), 'export {}\n', 'utf8')
      execFileSync('git', ['add', '.'], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'chore: old author date'], {
        cwd: root,
        env: { ...process.env, GIT_AUTHOR_DATE: '2001-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2001-01-01T00:00:00Z' },
      })
      const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
      let status = 0
      try {
        execFileSync(process.execPath, [join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-cli.ts'), sha], {
          cwd: root,
          stdio: 'pipe',
        })
      } catch (error) {
        status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
      }
      expect(status).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('does not require Class-Premise boilerplate for gate-only or eval suite edits', () => {
    expect(commitEvidenceProblems(commit({ files: ['checks/gates/architecture-boundary.ts'] }))).toEqual([])
    expect(commitEvidenceProblems(commit({ files: ['checks/eval/suite.yaml'] }))).toEqual([])
  })

  it('rejects an empty trailer that only borrows the next line text', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/roster/sources.ts', 'tests/core/a.spec.ts'],
      body: 'Contract:\nnew clause\n',
    })).some(p => p.message.includes('Contract:'))).toBe(true)
    expect(commitEvidenceProblems(commit({
      files: [
        'packages/dsh-smart-assistant/src/core/roster/sources.ts',
        'packages/dsh-smart-assistant/src/client/contract/i18n.ts',
        'packages/dsh-smart-assistant/src/client/contract/ids.ts',
      ],
      body: 'Card:\n_backlog/issues/261227-health-audit-gap-closure.md\n',
    })).some(p => p.message.includes('Card:'))).toBe(true)
  })
})

describe('full-range monotonic ratchet baseline enforcement (Probe 2)', () => {
  it('blocks a ratchet baseline bump buried behind a clean later commit, even with trailers', () => {
    const root = mkTmpDir('scratch/commit-evidence-ratchet')
    const cli = join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-cli.ts')
    const baselineRel = 'checks/gates/as-never-casts.baseline.json'
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    }
    try {
      execFileSync('git', ['init', '-q'], { cwd: root })
      mkdirSync(join(root, 'checks', 'gates'), { recursive: true })
      const absBaseline = join(root, baselineRel)
      writeFileSync(absBaseline, JSON.stringify({}), 'utf8')
      execFileSync('git', ['add', baselineRel], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'chore: seed empty baseline'], { cwd: root, env })

      const fp = 'a'.repeat(64)
      writeFileSync(absBaseline, JSON.stringify({ 'tests/sample.ts': { [fp]: 1 } }), 'utf8')
      execFileSync('git', ['add', baselineRel], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', [
        'chore: bump baseline',
        '',
        'Adversarial-Review: reviewed',
      ].join('\n')], { cwd: root, env })
      const bumpSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()

      writeFileSync(join(root, 'README.md'), '# hello\n', 'utf8')
      execFileSync('git', ['add', 'README.md'], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'docs: later clean commit'], { cwd: root, env })
      const laterSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()

      let status = 0
      let stderr = ''
      try {
        execFileSync(process.execPath, [cli, bumpSha, laterSha], { cwd: root, encoding: 'utf8', stdio: 'pipe' })
      } catch (error) {
        status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
        const rawStderr = (error as { stderr?: unknown }).stderr
        stderr = typeof rawStderr === 'string' ? rawStderr : Buffer.isBuffer(rawStderr) ? rawStderr.toString('utf8') : ''
      }
      expect(status).toBe(1)
      expect(stderr).toContain('baseline grew')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('fails closed when a modified ratchet baseline lacks blobs or is deleted', () => {
    const missingBlobs = commitEvidenceProblems(commit({
      files: ['checks/gates/as-never-casts.baseline.json'],
    }))
    expect(missingBlobs.some(p => p.message.includes('without before/after blobs'))).toBe(true)

    const deleted = commitEvidenceProblems(commit({
      files: ['checks/gates/as-never-casts.baseline.json'],
      ratchetChanges: [{
        path: 'checks/gates/as-never-casts.baseline.json',
        beforeText: '{}',
        afterText: undefined,
      }],
    }))
    expect(deleted.some(p => p.message.includes('deleted'))).toBe(true)

    const malformedCount = commitEvidenceProblems(commit({
      files: ['checks/gates/as-never-casts.baseline.json'],
      ratchetChanges: [{
        path: 'checks/gates/as-never-casts.baseline.json',
        beforeText: '{}',
        afterText: JSON.stringify({ 'tests/sample.ts': { ['a'.repeat(64)]: '1' } }),
      }],
    }))
    expect(malformedCount.some(p => p.message.includes('non-negative safe integer'))).toBe(true)
  })

  it('blocks git mv rename of a ratchet baseline and asset-discipline.baseline.json growth via CLI', () => {
    const root = mkTmpDir('scratch/commit-evidence-rename')
    const cli = join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-cli.ts')
    const baselineRel = 'checks/gates/as-never-casts.baseline.json'
    const assetRel = 'checks/test/asset-discipline.baseline.json'
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    }
    try {
      execFileSync('git', ['init', '-q'], { cwd: root })
      mkdirSync(join(root, 'checks', 'gates'), { recursive: true })
      mkdirSync(join(root, 'checks', 'test'), { recursive: true })
      writeFileSync(join(root, baselineRel), '{}', 'utf8')
      writeFileSync(join(root, assetRel), JSON.stringify({ roundFiles: [], bugTitledTests: {} }), 'utf8')
      execFileSync('git', ['add', baselineRel, assetRel], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'chore: seed baselines'], { cwd: root, env })

      execFileSync('git', ['mv', baselineRel, 'checks/gates/moved.json'], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', [
        'chore: rename baseline',
        '',
        'Adversarial-Review: reviewed',
      ].join('\n')], { cwd: root, env })
      const renameSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
      let renameStatus = 0
      let renameStderr = ''
      try {
        execFileSync(process.execPath, [cli, renameSha], { cwd: root, encoding: 'utf8', stdio: 'pipe' })
      } catch (error) {
        renameStatus = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
        const rawStderr = (error as { stderr?: unknown }).stderr
        renameStderr = typeof rawStderr === 'string' ? rawStderr : Buffer.isBuffer(rawStderr) ? rawStderr.toString('utf8') : ''
      }
      expect(renameStatus).toBe(1)
      expect(renameStderr).toContain('deleted')

      writeFileSync(join(root, assetRel), JSON.stringify({ roundFiles: ['tests/core/round9-new.spec.ts'], bugTitledTests: {} }), 'utf8')
      execFileSync('git', ['add', assetRel], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', [
        'chore: grow asset baseline',
        '',
        'Adversarial-Review: reviewed',
      ].join('\n')], { cwd: root, env })
      const assetSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
      let assetStatus = 0
      let assetStderr = ''
      try {
        execFileSync(process.execPath, [cli, assetSha], { cwd: root, encoding: 'utf8', stdio: 'pipe' })
      } catch (error) {
        assetStatus = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
        const rawStderr = (error as { stderr?: unknown }).stderr
        assetStderr = typeof rawStderr === 'string' ? rawStderr : Buffer.isBuffer(rawStderr) ? rawStderr.toString('utf8') : ''
      }
      expect(assetStatus).toBe(1)
      expect(assetStderr).toContain('asset-discipline baseline grew')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('commit-msg hook entry point', () => {
  it('blocks a high-risk staged file without a trailer and passes with one', () => {
    const root = mkTmpDir('scratch/commit-evidence-msg')
    const script = join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-msg.ts')
    const tsx = join(process.cwd(), 'node_modules', '.bin', 'tsx')
    try {
      execFileSync('git', ['init', '-q'], { cwd: root })
      mkdirSync(join(root, 'packages', 'dsh-smart-assistant', 'src', 'host'), { recursive: true })
      writeFileSync(join(root, 'packages', 'dsh-smart-assistant', 'src', 'host', 'host-fs-gateway.ts'), 'export {}\n', 'utf8')
      execFileSync('git', ['add', '.'], { cwd: root })
      const message = join(root, 'COMMIT_EDITMSG')
      writeFileSync(message, 'fix: missing review\n', 'utf8')
      let status = 0
      let stderr = ''
      try {
        execFileSync(tsx, [script, message], { cwd: root, encoding: 'utf8', stdio: 'pipe' })
      } catch (error) {
        status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
        const raw = (error as { stderr?: unknown }).stderr
        stderr = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : ''
      }
      expect(status).toBe(1)
      expect(stderr).toContain('[commit-msg]')
      expect(stderr).toContain('Adversarial-Review:')

      writeFileSync(message, 'fix: reviewed\n\nAdversarial-Review: reviewed the high-risk diff\n', 'utf8')
      expect(() => execFileSync(tsx, [script, message], { cwd: root, encoding: 'utf8', stdio: 'pipe' })).not.toThrow()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
