/**
 * Gate 11d proves `_dist/安装手册.md` names a build commit that is an ancestor of HEAD.
 * `actions/checkout` defaults to `fetch-depth: 1`, which makes that history query fail even when
 * the recorded commit really is an ancestor. CI run 49617015968 hit exactly that: every local
 * full-history check was green, while the shallow CI clone reported `6646703afb8c is not an
 * ancestor of HEAD`. Keep the blocking CI floor's checkout full-history, with a negative control
 * so removing the setting is visible.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

interface WorkflowStep {
  readonly name?: string
  readonly uses?: string
  readonly with?: Record<string, unknown>
}

interface WorkflowDoc {
  readonly jobs?: Record<string, { readonly steps?: readonly WorkflowStep[] }>
}

function readCiSteps(): readonly WorkflowStep[] {
  const text = readFileSync(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8')
  const doc = parse(text) as WorkflowDoc
  return Object.values(doc.jobs ?? {}).flatMap(job => job.steps ?? [])
}

function checkoutHistoryProblems(steps: readonly WorkflowStep[]): string[] {
  const checkouts = steps.filter(step => typeof step.uses === 'string' && step.uses.startsWith('actions/checkout@'))
  if (checkouts.length === 0) return ['ci.yml: missing actions/checkout step']
  const problems: string[] = []
  for (const step of checkouts) {
    const depth = step.with?.['fetch-depth']
    if (depth !== 0) {
      problems.push(
        `ci.yml: actions/checkout must set with.fetch-depth: 0 (found ${String(depth)}) — `
        + 'Gate 11d needs full history to prove the install manual records an ancestor commit',
      )
    }
  }
  return problems
}

describe('CI checkout history contract', () => {
  it('fetches full history for the blocking CI floor', () => {
    expect(checkoutHistoryProblems(readCiSteps())).toEqual([])
  })

  it('negative control: a shallow or unspecified checkout is reported', () => {
    expect(checkoutHistoryProblems([{ uses: 'actions/checkout@v4', with: { submodules: true } }])).toHaveLength(1)
    expect(checkoutHistoryProblems([{ uses: 'actions/checkout@v4', with: { 'fetch-depth': 1 } }])).toHaveLength(1)
    expect(checkoutHistoryProblems([{ uses: 'actions/checkout@v4', with: { 'fetch-depth': 0 } }])).toEqual([])
  })
})
