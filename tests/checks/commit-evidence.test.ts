/**
 * Negative controls for the pre-push commit-evidence rules.
 *
 * The rules exist because `.agents/skills/commit-adversarial-review` and `docs/testing.md` §五.3
 * were prose with zero references in `checks/`, `tests/`, `tools/` or `.github/`, and because
 * `033b4ae` / `69fc494` each re-aligned old assertions in the same commit as the behaviour change
 * with no stated contract basis.
 */
import { describe, expect, it } from 'vitest'
import {
  CLASS_PREMISE_WATERMARK_DATE,
  EVIDENCE_WATERMARK_DATE,
  commitEvidenceProblems,
  requiresClassPremise,
  requiresEvidence,
  type CommitEvidence,
} from '../../tools/maintenance/commit-evidence.ts'

const AFTER = '2026-12-25'
const BEFORE = '2026-12-20'

function commit(overrides: Partial<CommitEvidence> = {}): CommitEvidence {
  return {
    sha: 'abcdef1234567890',
    subject: 'fix(core): something',
    date: AFTER,
    files: [],
    body: '',
    ...overrides,
  }
}

describe('commit evidence watermark', () => {
  it('grandfathers history before the watermark and requires evidence after it', () => {
    expect(EVIDENCE_WATERMARK_DATE).toBe('2026-12-24')
    expect(requiresEvidence(BEFORE)).toBe(false)
    expect(requiresEvidence(AFTER)).toBe(true)
    expect(requiresEvidence('not-a-date')).toBe(false)
  })

  it('reports nothing for a grandfathered commit that touches a high-risk surface', () => {
    expect(commitEvidenceProblems(commit({
      date: BEFORE,
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
    }))).toEqual([])
  })
})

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
    expect(problems).toHaveLength(1)
    expect(problems[0]?.message).toContain(id)
    expect(problems[0]?.message).toContain('Adversarial-Review:')
  })

  it('accepts a commit that carries the trailer', () => {
    expect(commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
      body: 'Adversarial-Review: fresh-context 4-shot over the diff, 2 findings fixed in-slice\n',
    }))).toEqual([])
  })

  it('rejects an empty trailer value', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts'],
      body: 'Adversarial-Review:\n',
    }))
    expect(problems).toHaveLength(1)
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

  it('reports both problems when a high-risk src+tests commit has neither trailer', () => {
    const problems = commitEvidenceProblems(commit({
      files: ['packages/dsh-smart-assistant/src/core/ifc/guard.ts', 'tests/core/ifc-and-calc.spec.ts'],
    }))
    expect(problems).toHaveLength(2)
  })
})

describe('Hard Rule 6: multi-file code commits (>= 3 code files) require a backlog card or Card trailer', () => {
  const threeCodeFiles = [
    'checks/gates/a.ts',
    'tools/maintenance/b.ts',
    'probes/cdp/c.ts',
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
  it('starts after the existing evidence watermark', () => {
    expect(CLASS_PREMISE_WATERMARK_DATE).toBe('2026-12-28')
    expect(requiresClassPremise('2026-12-27')).toBe(false)
    expect(requiresClassPremise('2026-12-28')).toBe(true)
  })

  it('flags a gate self-scanner commit after the watermark without Class-Premise', () => {
    const problems = commitEvidenceProblems(commit({
      date: '2026-12-28',
      files: ['checks/gates/architecture-boundary.ts'],
    }))
    expect(problems.some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
  })

  it('accepts a Class-Premise trailer with a concrete premise and L1 change', () => {
    expect(commitEvidenceProblems(commit({
      date: '2026-12-28',
      files: ['checks/gates/architecture-boundary.ts'],
      body: 'Class-Premise: M1 — regex completeness falsified by dynamic-import probe; L1 uses a real module boundary\n',
    }))).toEqual([])
  })

  it('rejects a bare/empty Class-Premise line and ignores unrelated docs', () => {
    expect(commitEvidenceProblems(commit({
      date: '2026-12-28',
      files: ['checks/gates/architecture-boundary.ts'],
      body: 'Class-Premise: M1\n',
    })).some(p => p.message.includes('Class-Premise: M<n>'))).toBe(true)
    expect(commitEvidenceProblems(commit({
      date: '2026-12-28',
      files: ['docs/policy.md'],
      body: 'mentions checks/gates/architecture-boundary.ts in prose\n',
    }))).toEqual([])
  })
})
