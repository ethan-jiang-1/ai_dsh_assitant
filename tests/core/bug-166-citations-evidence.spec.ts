/**
 * BUG-166: the citations gate must (a) accept only readable regular FILES as resolvable evidence —
 * a directory is not evidence — and (b) read the evidence list of a Chinese-first deliverable, whose
 * heading is `## 事实与依据` / `## 证据` / `## 引用` rather than `## Evidence`.
 *
 * Rung 2 behaviour spec: real files and real directories on disk, no mocks.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkCitations, citationsFromRecord } from 'cabinet-core'

const dirs: string[] = []
function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cite-bug166-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function verdictOf(ws: string, citations: ReturnType<typeof citationsFromRecord>) {
  const verdict = checkCitations(ws, citations)
  if (verdict.kind !== 'ok') throw new Error(`unexpected ${verdict.kind} verdict`)
  return verdict.value
}

describe('BUG-166: checkCitations only accepts regular files as evidence', () => {
  it('refuses a directory (with or without a trailing slash) and still accepts a file inside it', () => {
    const ws = workspace()
    mkdirSync(join(ws, 'sources'), { recursive: true })
    mkdirSync(join(ws, 'empty'), { recursive: true })
    writeFileSync(join(ws, 'sources', 'q3.csv'), 'a,b\n1,2\n', 'utf8')

    const verdict = verdictOf(ws, [
      { target: 'sources', claim: 'a directory is not evidence' },
      { target: 'empty/', claim: 'an empty directory is not evidence either' },
      { target: 'sources/q3.csv', claim: 'a real file' },
      { target: 'sources/missing.csv', claim: 'a hallucinated path' },
    ])

    expect(verdict.checked).toBe(4)
    // The directory citation is refused with its own status, not silently waved through, and not
    // conflated with "the file does not exist".
    expect(verdict.problems.map(p => [p.citation.target, p.reason])).toEqual([
      ['sources', 'unreadable-local-file'],
      ['empty/', 'unreadable-local-file'],
      ['sources/missing.csv', 'missing-local-file'],
    ])
  })

  it('adversarially gates a Chinese deliverable that cites directories under its evidence headings', () => {
    const ws = workspace()
    const bundle = join(ws, 'deliverables', '2026-12-02-q3')
    mkdirSync(join(bundle, 'evidence'), { recursive: true })
    writeFileSync(join(bundle, '01-结论.md'), '# 结论\n\n毛利 1,234.56。\n', 'utf8')
    const readme = [
      '# Q3 尽调交付',
      '',
      '## 事实与依据',
      '- `evidence` — 证据目录（目录不是证据）',
      '- `01-结论.md` — 结论正文',
      '',
      '## 引用',
      '- `evidence/` — 目录换个写法依然不是证据',
      '',
    ].join('\n')
    writeFileSync(join(bundle, 'README.md'), readme, 'utf8')

    // Before the fix this returned `[]`: the gate reported「citations=0 verified」and never ran.
    const citations = citationsFromRecord(readFileSync(join(bundle, 'README.md'), 'utf8'))
    expect(citations.map(c => c.target)).toEqual(['evidence', '01-结论.md', 'evidence/'])

    const verdict = verdictOf(bundle, citations)
    expect(verdict.checked).toBe(3)
    expect(verdict.problems.map(p => [p.citation.target, p.reason])).toEqual([
      ['evidence', 'unreadable-local-file'],
      ['evidence/', 'unreadable-local-file'],
    ])
  })
})

describe('BUG-166: citationsFromRecord recognises Chinese evidence headings', () => {
  it('reads the bullet list under Chinese and English evidence headings alike', () => {
    const headings = [
      '## Evidence',
      '## 证据',
      '## 依据',
      '## 引用',
      '## 参考来源',
      '## 事实与依据',
      '## 证据清单',
      '### 2. 证据：',
      '## **证据**',
    ]
    for (const heading of headings) {
      expect(citationsFromRecord([heading, '- `a.md` — 甲'].join('\n')), heading)
        .toEqual([{ target: 'a.md', claim: '甲' }])
    }
  })

  it('reads every evidence section, stops at the next heading, and supports link bullets', () => {
    const record = [
      '## 事实与依据',
      '- [市场规模台账](01-market.md) — 一手访谈与海关口径',
      '- `02-finance.csv` — 财务明细',
      '',
      '## 结论',
      '- `not-evidence.md` — 下一节的断言不是引用',
      '',
      '## 证据',
      '- `03-interview.md` — 访谈记录',
    ].join('\n')

    expect(citationsFromRecord(record)).toEqual([
      { target: '01-market.md', claim: '市场规模台账' },
      { target: '02-finance.csv', claim: '财务明细' },
      { target: '03-interview.md', claim: '访谈记录' },
    ])
  })

  it('does not treat an ordinary section as an evidence list', () => {
    for (const heading of ['## 事实', '## 未决问题', '## 结论', '## 风险提示', '## 建议', '## Evidence-based approach']) {
      expect(citationsFromRecord([heading, '- `a.md` — x'].join('\n')), heading).toEqual([])
    }
    // A bullet outside any heading is not an evidence citation either.
    expect(citationsFromRecord('- `a.md` — x')).toEqual([])
  })
})
