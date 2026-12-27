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
  EVAL_SUITE_PATH,
  commitEvidenceProblems,
  isPureEvalPinRefresh,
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
    ['packages/dsh-smart-assistant/src/core/knowledge/catalog.ts', 'core-knowledge'],
    ['packages/dsh-smart-assistant/src/core/verify/verification-trust.ts', 'core-verify'],
    ['packages/dsh-smart-assistant/src/core/roster/matters.ts', 'core-roster-state'],
    ['packages/dsh-smart-assistant/src/core/roster/portability.ts', 'core-roster-state'],
    ['packages/dsh-smart-assistant/src/core/roster/store.ts', 'core-roster-state'],
    ['packages/dsh-smart-assistant/src/host/routes/brain-routes.ts', 'host-routes'],
    ['packages/dsh-smart-assistant/src/host/growth-coordinator.ts', 'host-coordinators'],
    ['packages/dsh-smart-assistant/src/host/verify-tool.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/service.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/ifc-hooks.ts', 'host-core-surfaces'],
    ['packages/dsh-smart-assistant/src/host/host-fs-gateway.ts', 'host-fs-gateway'],
    ['packages/dsh-smart-assistant/src/client/contract/api.ts', 'client-cross-surface'],
  ]

  it.each(highRisk)('flags %s (%s) without a trailer', (file, id) => {
    const problems = commitEvidenceProblems(commit({ files: [file] }))
    expect(problems.some(p => p.message.includes(id) && p.message.includes('Adversarial-Review:'))).toBe(true)
    expect(problems.some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
  })

  it('accepts a commit that carries both required trailers', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
      body: 'Adversarial-Review: fresh-context 4-shot over the diff, 2 findings fixed in-slice\nClass-Premise: M1 — premise falsified; L1 restructure\n',
    }))).toEqual([])
  })

  it('rejects an empty Adversarial-Review trailer value', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
      body: 'Adversarial-Review:\nClass-Premise: M1 — premise falsified; L1 restructure\n',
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
      files: ['packages/dsh-smart-assistant/src/core/brain/recall.ts', 'tests/core/roster-and-rotation.spec.ts'],
    }))
    expect(problems.some(p => p.message.includes('Contract:'))).toBe(true)
  })

  it('accepts src + tests with a Contract trailer', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/brain/recall.ts', 'tests/core/roster-and-rotation.spec.ts'],
      body: 'Contract: docs/contracts/data-model.md §seat — the new expectation is the contract\n',
    }))).toEqual([])
  })

  it('leaves a src-only or tests-only commit alone', () => {
    expect(commitEvidenceProblems(commit({ files: ['packages/dsh-smart-assistant/src/core/brain/recall.ts'] }))).toEqual([])
    expect(commitEvidenceProblems(commit({ files: ['tests/core/roster-and-rotation.spec.ts'] }))).toEqual([])
  })

  it('reports review, class-premise and contract problems when a high-risk src+tests commit has none', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts', 'tests/core/ifc-and-calc.spec.ts'],
    }))
    expect(problems).toHaveLength(3)
  })
})

describe('Hard Rule 6: multi-file code commits (>= 3 code files) require a backlog card or Card trailer', () => {
  const threeCodeFiles = [
    'packages/dsh-smart-assistant/src/core/brain/a.ts',
    'packages/dsh-smart-assistant/src/core/growth/b.ts',
    'packages/dsh-smart-assistant/src/client/contract/c.ts',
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

describe('class-breaker premise record for high-risk and gate self-scanner changes', () => {
  it('grandfathers ancestors of the pinned baseline but flags its descendants', () => {
    expect(COMMIT_EVIDENCE_BASELINE_SHA).toMatch(/^[a-f0-9]{40}$/u)
    const base = mkTmpDir('scratch/commit-evidence-baseline')
    const repo = join(base, 'repo')
    const cli = join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-cli.ts')
    try {
      execFileSync('git', ['clone', '--quiet', '--shared', '--no-checkout', process.cwd(), repo], { stdio: 'ignore' })
      execFileSync('git', ['checkout', '--quiet', COMMIT_EVIDENCE_BASELINE_SHA], { cwd: repo })
      mkdirSync(join(repo, 'checks', 'gates'), { recursive: true })
      writeFileSync(join(repo, 'checks', 'gates', 'baseline-descendant.ts'), 'export {}\n', 'utf8')
      execFileSync('git', ['add', '.'], { cwd: repo })
      execFileSync('git', ['commit', '-q', '-m', 'chore: new unreviewed gate change'], {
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
      mkdirSync(join(root, 'checks', 'gates'), { recursive: true })
      writeFileSync(join(root, 'checks', 'gates', 'sample.ts'), 'export {}\n', 'utf8')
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

  it('flags a gate self-scanner commit without Class-Premise', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['checks/gates/architecture-boundary.ts'],
    }))
    expect(problems.some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
  })

  it('accepts a Class-Premise trailer with a concrete premise and L1 change', () => {
    expect(commitEvidenceProblems(commit({
      files: ['checks/gates/architecture-boundary.ts'],
      body: 'Class-Premise: M1 — regex completeness falsified by dynamic-import probe; L1 uses a real module boundary\n',
    }))).toEqual([])
  })

  it('rejects a bare/empty Class-Premise line and ignores unrelated docs', () => {
    expect(commitEvidenceProblems(commit({
      files: ['checks/gates/architecture-boundary.ts'],
      body: 'Class-Premise: M1\n',
    })).some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
    expect(commitEvidenceProblems(commit({
      files: ['docs/policy.md'],
      body: 'mentions checks/gates/architecture-boundary.ts in prose\n',
    }))).toEqual([])
  })

  it('rejects an empty trailer that only borrows the next line text', () => {
    const gate = ['checks/gates/architecture-boundary.ts']
    expect(commitEvidenceProblems(commit({
      files: gate,
      body: 'Adversarial-Review: reviewed\nClass-Premise:\nM1 — premise falsified; L1 restructure\n',
    })).some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/brain/a.ts', 'tests/core/a.spec.ts'],
      body: 'Contract:\nnew clause\n',
    })).some(p => p.message.includes('Contract:'))).toBe(true)
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/brain/a.ts', 'packages/dsh-smart-assistant/src/core/brain/b.ts', 'packages/dsh-smart-assistant/src/core/brain/c.ts'],
      body: 'Card:\n_backlog/issues/261227-health-audit-gap-closure.md\n',
    })).some(p => p.message.includes('Card:'))).toBe(true)
  })
})

describe('pure checks/eval/suite.yaml pin refreshes', () => {
  const OLD_SHA = '111111111111111111111111111111111111111a'
  const NEW_SHA = '222222222222222222222222222222222222222b'
  const makeSuite = (overrides: {
    readonly codeSha?: string
    readonly promptSha?: string
    readonly datasetSha?: string
    readonly modelId?: string
    readonly cache?: boolean
    readonly judgeEnabled?: boolean
    readonly minPassPowerK?: number
    readonly suiteName?: string
    readonly extraPin?: string
    readonly comment?: string
  } = {}): string => [
    ...(overrides.comment !== undefined ? [`# ${overrides.comment}`] : []),
    'version: 1',
    `cache: ${String(overrides.cache ?? false)}`,
    'pins:',
    `  code_sha: ${overrides.codeSha ?? OLD_SHA}`,
    `  prompt_sha: ${overrides.promptSha ?? OLD_SHA}`,
    `  dataset_sha: ${overrides.datasetSha ?? 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}`,
    `  model_id: ${overrides.modelId ?? 'deepseek-flash'}`,
    ...(overrides.extraPin !== undefined ? [`  ${overrides.extraPin}`] : []),
    'judge:',
    `  enabled: ${String(overrides.judgeEnabled ?? false)}`,
    'acceptance:',
    `  minPassPowerK: ${String(overrides.minPassPowerK ?? 1)}`,
    'suites:',
    '  - id: depth_contract',
    `    name: ${overrides.suiteName ?? 'L0-L2 Depth Stratification'}`,
    '    repeat: 3',
    '    cache: false',
    '',
  ].join('\n')

  it('exempts a verified code_sha/prompt_sha-only refresh from Class-Premise', () => {
    const beforeText = makeSuite()
    const afterText = makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA })
    expect(isPureEvalPinRefresh({ beforeText, afterText })).toBe(true)
    expect(commitEvidenceProblems(commit({
      subject: 'chore(eval): refresh pins',
      files: [EVAL_SUITE_PATH],
      evalSuiteChange: { beforeText, afterText },
    }))).toEqual([])
  })

  it('fails closed when evalSuiteChange is missing, added, invalid, unchanged, malformed, or tampered', () => {
    const base = makeSuite()
    const refreshed = makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA })
    expect(commitEvidenceProblems(commit({ files: [EVAL_SUITE_PATH] }))
      .some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)

    const badChanges = [
      { beforeText: undefined, afterText: refreshed },
      { beforeText: base, afterText: makeSuite({ codeSha: 'not-a-sha', promptSha: NEW_SHA }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA.toUpperCase(), promptSha: NEW_SHA }) },
      { beforeText: base, afterText: makeSuite({ comment: 'comment-only diff' }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, minPassPowerK: 0 }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, cache: true }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, datasetSha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, modelId: 'other-model' }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, judgeEnabled: true }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, suiteName: 'Changed' }) },
      { beforeText: base, afterText: makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA, extraPin: 'extra: true' }) },
      { beforeText: base, afterText: 'pins: [unterminated\n' },
      { beforeText: base, afterText: `${refreshed}acceptance:\n  minPassPowerK: 0\n` },
    ] as const

    for (const evalSuiteChange of badChanges) {
      expect(isPureEvalPinRefresh(evalSuiteChange)).toBe(false)
      expect(commitEvidenceProblems(commit({ files: [EVAL_SUITE_PATH], evalSuiteChange }))
        .some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
    }

    expect(commitEvidenceProblems(commit({
      files: [EVAL_SUITE_PATH, 'checks/gates/architecture-boundary.ts'],
      evalSuiteChange: { beforeText: base, afterText: refreshed },
    })).some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
  })

  it('allows pure pin refresh and blocks tampered suite.yaml via commit-evidence-cli.ts', () => {
    const root = mkTmpDir('scratch/commit-evidence-eval-pin')
    const cli = join(process.cwd(), 'tools', 'maintenance', 'commit-evidence-cli.ts')
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    }
    try {
      execFileSync('git', ['init', '-q'], { cwd: root })
      mkdirSync(join(root, 'checks', 'eval'), { recursive: true })
      const suiteAbs = join(root, EVAL_SUITE_PATH)
      writeFileSync(suiteAbs, makeSuite(), 'utf8')
      execFileSync('git', ['add', '.'], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'chore: seed suite'], { cwd: root, env })

      writeFileSync(suiteAbs, makeSuite({ codeSha: NEW_SHA, promptSha: NEW_SHA }), 'utf8')
      execFileSync('git', ['add', EVAL_SUITE_PATH], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'chore(eval): refresh pins'], { cwd: root, env })
      const pureSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
      expect(execFileSync(process.execPath, [cli, pureSha], { cwd: root, encoding: 'utf8' })).toBe('')

      writeFileSync(suiteAbs, makeSuite({ codeSha: '333333333333333333333333333333333333333c', promptSha: '333333333333333333333333333333333333333c', minPassPowerK: 0 }), 'utf8')
      execFileSync('git', ['add', EVAL_SUITE_PATH], { cwd: root })
      execFileSync('git', ['commit', '-q', '-m', 'chore(eval): refresh pins and lower bar'], { cwd: root, env })
      const tamperedSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
      let status = 0
      try {
        execFileSync(process.execPath, [cli, tamperedSha], { cwd: root, stdio: 'pipe' })
      } catch (error) {
        status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 1
      }
      expect(status).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
