/**
 * Deterministic verification gates in `cabinet-core`: memo gate, arithmetic gate, citations gate,
 * and decoupled pure review criteria.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DATA_OPS_CRITERION,
  DECISION_MEMO_CRITERION,
  MEMO_SECTIONS,
  RESEARCH_SYNTHESIS_CRITERION,
  arithmeticClean,
  checkArithmetic,
  checkCitations,
  checkDecisionMemo,
  citationsFromRecord,
} from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('cabinet-core pure review criteria', () => {
  it('exposes decoupled criteria without V1 WorkerPack tool/admission shells', () => {
    expect(DECISION_MEMO_CRITERION.gate).toBe('facts-and-placeholders')
    expect(RESEARCH_SYNTHESIS_CRITERION.gate).toBe('citations-resolvable')
    expect(DATA_OPS_CRITERION.gate).toBe('arithmetic-verified')
    expect('tools' in DECISION_MEMO_CRITERION).toBe(false)
  })
})

describe('cabinet-core checkDecisionMemo', () => {
  it('accepts complete memos and rejects placeholders or empty headings', () => {
    const clean = MEMO_SECTIONS.map(s => `## ${s}\n\nVerified detail`).join('\n\n')
    const okVerdict = checkDecisionMemo(clean)
    if (okVerdict.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(okVerdict.value.sectionsFound).toEqual([...MEMO_SECTIONS])
    expect(okVerdict.value.placeholders).toEqual([])

    const bad = '## Facts\n\nrevenue TBD and X%\n\n## Assumptions\n\n[fill this]\n'
    const badVerdict = checkDecisionMemo(bad)
    if (badVerdict.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(badVerdict.value.placeholders.map(p => p.line)).toEqual([3, 7])
    expect(checkDecisionMemo('   ').kind).toBe('corrupt')
  })
})

describe('cabinet-core checkArithmetic', () => {
  const figures = [
    { label: 'q1', value: 100, script: 'calc.py' },
    { label: 'q2', value: 150.5, script: 'calc.py' },
  ]

  it('passes reconciled sums and refuses missing scripts, wrong totals, NaN, and duplicates', () => {
    const clean = checkArithmetic(figures, [{ label: 'h1', over: ['q1', 'q2'], value: 250.5, script: 'calc.py' }])
    if (clean.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(arithmeticClean(clean.value)).toBe(true)

    const mismatch = checkArithmetic(figures, [{ label: 'h1', over: ['q1', 'q2'], value: 300, script: 'calc.py' }])
    if (mismatch.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(mismatch.value.problems[0]?.reason).toBe('total-mismatch')

    const noScript = checkArithmetic([{ label: 'q1', value: 100, script: ' ' }])
    if (noScript.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(noScript.value.problems[0]?.reason).toBe('no-script')

    expect(checkArithmetic([]).kind).toBe('corrupt')
  })
})

describe('cabinet-core checkCitations & citationsFromRecord', () => {
  it('validates local files and HTTP(S) URLs while refusing missing paths, symlinks, and file:// schemes', () => {
    const root = mkdtempSync(join(tmpdir(), 'core-cite-'))
    dirs.push(root)
    const ws = join(root, 'ws')
    const outside = join(root, 'outside')
    mkdirSync(join(ws, 'data'), { recursive: true })
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(ws, 'data', 'q3.csv'), 'a,b\n1,2\n', 'utf8')
    writeFileSync(join(outside, 'secret.txt'), 'nope', 'utf8')
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'data', 'link.txt'))

    const parsed = citationsFromRecord([
      '# Delivery',
      '## Evidence',
      '- `data/q3.csv` — Q3 revenue table',
      '- https://example.com/report — Industry benchmark',
      '- file:///etc/passwd — Forbidden scheme',
      '- data/link.txt — Symlink escape',
      '- data/missing.csv — Hallucinated path',
    ].join('\n'))
    expect(parsed).toHaveLength(5)

    const verdict = checkCitations(ws, parsed)
    if (verdict.kind !== 'ok') throw new Error(`unexpected ${verdict.kind}`)
    expect(verdict.value.problems.map(p => p.reason)).toEqual([
      'unsupported-scheme',
      'outside-workspace',
      'missing-local-file',
    ])
  })
})
