/**
 * CI trigger surfaces are a contract, not a convenience.
 *
 * Why this file exists: `.github/workflows/e2e.yml` needs a credential that the repository does not
 * have. While it was triggered by `push` and `pull_request`, its preflight failed on every commit,
 * so the workflow's red carried no information about any commit (28/28 red runs). The fix was to
 * stop pricing every push with a zero-signal red — but "which events trigger which lane" is exactly
 * the kind of fact that silently drifts back: re-adding `push:` here is one line and turns the lane
 * permanently red again without any gate noticing.
 *
 * What is pinned:
 *  - `e2e.yml` (real-model evidence) runs on `schedule` + `workflow_dispatch` only, and keeps its
 *    fail-loud credential preflight — the honest signal must survive the trigger narrowing.
 *  - `ci.yml` (the blocking floor) still runs on `push` + `pull_request`; narrowing it would move
 *    the floor off pull requests, which is a different decision entirely.
 *
 * Negative control: the same checker fed a `push`-triggered e2e workflow must report the problem,
 * so a green run means the surface was actually read rather than the extractor drifting empty.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

interface WorkflowDoc {
  readonly on?: unknown
  readonly jobs?: Record<string, {
    readonly steps?: ReadonlyArray<{
      readonly name?: string
      readonly run?: string
      readonly uses?: string
      readonly if?: string
      readonly with?: Record<string, unknown>
    }>
  }>
}

function readWorkflow(file: string): WorkflowDoc {
  return parse(readFileSync(join(repoRoot, '.github', 'workflows', file), 'utf8')) as WorkflowDoc
}

/** Event names declared under `on:`, whether it is a mapping or a sequence. */
function declaredEvents(doc: WorkflowDoc): string[] {
  const on = doc.on
  if (on === null || on === undefined) return []
  if (Array.isArray(on)) return on.filter((entry): entry is string => typeof entry === 'string')
  if (typeof on === 'object') return Object.keys(on)
  return []
}

interface Surface {
  readonly file: string
  readonly events: readonly string[]
  readonly stepNames: readonly string[]
}

/** Every problem this contract can see, as sentences — empty means the surface is acceptable. */
function surfaceProblems(label: string, surface: Surface): string[] {
  const problems: string[] = []
  if (surface.events.length === 0) {
    problems.push(`${label}: read 0 declared events — the workflow declares no \`on:\` surface (or the extractor drifted); fix it before trusting a green run`)
  }
  return problems
}

function e2eProblems(surface: Surface): string[] {
  const problems = surfaceProblems('e2e.yml', surface)
  const perCommit = surface.events.filter(event => event === 'push' || event === 'pull_request')
  if (perCommit.length > 0) {
    problems.push(`e2e.yml: real-model evidence must not be triggered per commit (${perCommit.join(', ')}) — without DEEPSEEK_API_KEY its preflight fails on every push, so the red carries no information; use schedule + workflow_dispatch`)
  }
  for (const required of ['schedule', 'workflow_dispatch']) {
    if (!surface.events.includes(required)) {
      problems.push(`e2e.yml: must keep the \`${required}\` trigger — the lane still has to be reachable when a credential exists`)
    }
  }
  const preflight = surface.stepNames.find(name => name.startsWith('Preflight'))
  if (preflight === undefined) {
    problems.push('e2e.yml: the credential preflight step is gone — a run without the key must fail loud, never report a green all-skip run')
  }
  return problems
}

function ciProblems(surface: Surface): string[] {
  const problems = surfaceProblems('ci.yml', surface)
  for (const required of ['push', 'pull_request']) {
    if (!surface.events.includes(required)) {
      problems.push(`ci.yml: the blocking floor must keep the \`${required}\` trigger`)
    }
  }
  return problems
}

function surfaceOf(file: string): Surface {
  const doc = readWorkflow(file)
  const steps = Object.values(doc.jobs ?? {}).flatMap(job => job.steps ?? [])
  return {
    file,
    events: declaredEvents(doc),
    stepNames: steps.map(step => step.name ?? ''),
  }
}

describe('CI trigger surfaces', () => {
  it('keeps real-model evidence off per-commit triggers while preserving its fail-loud preflight', () => {
    expect(e2eProblems(surfaceOf('e2e.yml'))).toEqual([])
  })

  it('keeps the blocking floor on push and pull_request', () => {
    expect(ciProblems(surfaceOf('ci.yml'))).toEqual([])
  })

  it('negative control: a push-triggered e2e workflow is reported, not silently accepted', () => {
    const problems = e2eProblems({
      file: 'e2e.yml',
      events: ['push', 'pull_request', 'schedule', 'workflow_dispatch'],
      stepNames: ['Preflight — a run without the key is a configuration failure, not a skip'],
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('must not be triggered per commit')
  })

  it('negative control: a removed preflight and an emptied trigger surface both fail closed', () => {
    expect(e2eProblems({
      file: 'e2e.yml',
      events: ['schedule', 'workflow_dispatch'],
      stepNames: ['Run the with-key lane'],
    }).join('\n')).toContain('credential preflight step is gone')

    expect(surfaceProblems('e2e.yml', { file: 'e2e.yml', events: [], stepNames: [] }).join('\n'))
      .toContain('read 0 declared events')
  })

  it('negative control: narrowing the blocking floor off pull_request is reported', () => {
    expect(ciProblems({ file: 'ci.yml', events: ['push'], stepNames: [] }).join('\n'))
      .toContain('must keep the `pull_request` trigger')
  })

  it('uploads a failed run Vitest report artifact and ignores passes/absent files', () => {
    const steps = Object.values(readWorkflow('ci.yml').jobs ?? {}).flatMap(job => job.steps ?? [])
    const upload = steps.find(step => step.name === 'Upload failed Vitest report')
    expect(upload).toBeDefined()
    expect(upload?.uses).toBe('actions/upload-artifact@v4')
    expect(upload?.if).toBe('failure()')
    expect(upload?.with?.path).toBe('runtime/reports/test/')
    expect(upload?.with?.['if-no-files-found']).toBe('ignore')
    expect(upload?.with?.name).toBe('vitest-failure-report')
  })

  it('uploads failed browser E2E evidence covering both cdp:journeys runs and walk:dirty output', () => {
    const steps = Object.values(readWorkflow('ci.yml').jobs ?? {}).flatMap(job => job.steps ?? [])
    const upload = steps.find(step => step.name === 'Upload failed browser E2E evidence')
    expect(upload).toBeDefined()
    expect(upload?.uses).toBe('actions/upload-artifact@v4')
    expect(upload?.if).toBe('failure()')
    expect(upload?.with?.name).toBe('cdp-failure-evidence')
    expect(upload?.with?.['if-no-files-found']).toBe('ignore')
    const pathText = typeof upload?.with?.path === 'string' ? upload.with.path : ''
    expect(pathText).toContain('runtime/e2e/runs/')
    expect(pathText).toContain('runtime/tmp/cdp/ux-walk-dirty-out/')
  })
})
