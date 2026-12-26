/**
 * Safe deliverable bundle reader & `:L14-L16` source citation reader tests in `cabinet-core`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkCitations,
  citationsFromRecord,
  extractLocalCitations,
  inspectDeliverableDrafts,
  readCitedSource,
  readDeliverableBundle,
  readDeliverableFile,
} from 'cabinet-core'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('cabinet-core deliverable reader', () => {
  it('reads bundles and cited source line ranges while rejecting traversal, symlinks, and bad line specs', () => {
    mkdirSync(tmpRoot, { recursive: true })
    const root = mkdtempSync(join(tmpRoot, 'core-reader-'))
    dirs.push(root)
    const ws = join(root, 'ws')
    const outside = join(root, 'outside')
    mkdirSync(join(ws, 'deliverables', '2026-11-28-q3'), { recursive: true })
    mkdirSync(join(ws, 'sources'), { recursive: true })
    mkdirSync(outside, { recursive: true })

    writeFileSync(join(outside, 'secret.txt'), 'SECRET\n', 'utf8')
    const csvLines = Array.from({ length: 20 }, (_, i) => `row-${String(i + 1)},val-${String((i + 1) * 10)}`).join('\n')
    writeFileSync(join(ws, 'sources', 'q3.csv'), `${csvLines}\n`, 'utf8')
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'sources', 'escape.csv'))
    writeFileSync(join(ws, 'deliverables', '2026-11-28-q3', 'README.md'), '## Evidence\n- `sources/q3.csv`\n', 'utf8')
    writeFileSync(join(ws, 'deliverables', '2026-11-28-q3', 'memo.md'), '# Q3 Memo\nSee `sources/q3.csv`.\n', 'utf8')
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'deliverables', '2026-11-28-q3', 'bad-link.md'))

    const bundle = readDeliverableBundle(ws, 'deliverables/2026-11-28-q3')
    expect(bundle.ok).toBe(true)
    if (bundle.ok) {
      expect(bundle.files).toEqual(['README.md', 'memo.md'])
      expect(bundle.primaryFile).toBe('memo.md')
      expect(bundle.citations).toEqual(['sources/q3.csv'])
    }

    expect(readDeliverableBundle(ws, 'sources').ok).toBe(false)
    expect(readDeliverableFile(ws, 'deliverables/2026-11-28-q3', 'bad-link.md').ok).toBe(false)

    const drafts = inspectDeliverableDrafts(ws, 'deliverables/2026-11-28-q3')
    expect(drafts.ok).toBe(true)
    if (drafts.ok) expect(drafts.draftFile).toBe('memo.md')

    const range = readCitedSource(ws, 'sources/q3.csv:L14-L16')
    expect(range.ok).toBe(true)
    if (range.ok) {
      expect(range.path).toBe('sources/q3.csv')
      expect(range.highlightLines).toEqual([14, 16])
      expect(range.content).toContain('row-14,val-140')
    }

    const missing = readCitedSource(ws, 'sources/missing.csv:L1')
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.errorCode).toBe('not_found')
    const escaped = readCitedSource(ws, '../outside/secret.txt:L1-L2')
    expect(escaped.ok).toBe(false)
    if (!escaped.ok) expect(escaped.errorCode).toBe('invalid')
    expect(readCitedSource(ws, '/etc/passwd:L1').ok).toBe(false)
    expect(readCitedSource(ws, 'sources/escape.csv:L1').ok).toBe(false)
    expect(readCitedSource(ws, 'sources/q3.csv:L0').ok).toBe(false)
    expect(readCitedSource(ws, 'sources/q3.csv:L10-L5').ok).toBe(false)
    expect(extractLocalCitations('Check `data/a.csv` and [b](docs/b.md) and `inbox/Q3-AI标的财务明细.csv:L2-L3` and `/etc/passwd`.')).toEqual([
      'data/a.csv',
      'docs/b.md',
      'inbox/Q3-AI标的财务明细.csv:L2-L3',
    ])

    // BUG-255: #L<N> hash line anchors work, and binary .xlsx is extracted instead of dumping raw ZIP bytes
    const hashLine = readCitedSource(ws, 'sources/q3.csv#L2-L3')
    expect(hashLine.ok).toBe(true)
    if (hashLine.ok) expect(hashLine.highlightLines).toEqual([2, 3])

    writeFileSync(join(ws, 'sources', 'broken.xlsx'), Buffer.from('PK\x03\x04not-a-valid-zip', 'latin1'))
    const binSource = readCitedSource(ws, 'sources/broken.xlsx:L1')
    expect(binSource.ok).toBe(false)
    if (!binSource.ok) expect(binSource.errorCode).toBe('unreadable')

    // BUG-301: binary-only deliverable bundle never leaks raw PDF bytes into primaryContent
    mkdirSync(join(ws, 'deliverables', '2026-12-04-pdf-only'), { recursive: true })
    writeFileSync(join(ws, 'deliverables', '2026-12-04-pdf-only', 'report.pdf'), '%PDF-1.4\n%binary-blob\n', 'latin1')
    const pdfBundle = readDeliverableBundle(ws, 'deliverables/2026-12-04-pdf-only')
    expect(pdfBundle.ok).toBe(true)
    if (pdfBundle.ok) {
      expect(pdfBundle.files).toEqual(['report.pdf'])
      expect(pdfBundle.primaryContent).not.toContain('%PDF-1.4')
    }

    // BUG-409 + BUG-412: selectable bundle file & URL-encoded / spaced / parenthesized citation paths (with %2e%2e traversal blocked)
    const readmeBundle = readDeliverableBundle(ws, 'deliverables/2026-11-28-q3', 'README.md')
    expect(readmeBundle.ok && readmeBundle.primaryFile === 'README.md').toBe(true)
    writeFileSync(join(ws, 'sources', 'Q3 Budget (终版).csv'), 'h1,h2\nr1,100\n', 'utf8')
    const spaced = readCitedSource(ws, 'sources/Q3%20Budget%20(%E7%BB%88%E7%89%88).csv:L2')
    expect(spaced.ok).toBe(true)
    if (spaced.ok) expect(spaced.content).toContain('r1,100')
    expect(readCitedSource(ws, '..%2Foutside%2Fsecret.txt:L1').ok).toBe(false)
  })

  it('fails loud on a corrupt bundle README instead of collapsing it into an absent file', () => {
    mkdirSync(tmpRoot, { recursive: true })
    const root = mkdtempSync(join(tmpRoot, 'core-reader-corrupt-readme-'))
    dirs.push(root)
    const ws = join(root, 'ws')
    const bundleDir = join(ws, 'deliverables', '2026-12-27-corrupt-readme')
    mkdirSync(bundleDir, { recursive: true })
    const outside = join(root, 'outside-readme.md')
    writeFileSync(outside, 'outside')
    symlinkSync(outside, join(bundleDir, 'README.md'))
    const result = readDeliverableBundle(ws, 'deliverables/2026-12-27-corrupt-readme')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errorCode).toBe('escaped')
  })
})

describe('cabinet-core citations evidence & Chinese headings', () => {
  function workspace(): string {
    mkdirSync(tmpRoot, { recursive: true })
    const dir = mkdtempSync(join(tmpRoot, 'cite-verify-'))
    dirs.push(dir)
    return dir
  }

  function verdictOf(ws: string, citations: ReturnType<typeof citationsFromRecord>) {
    const verdict = checkCitations(ws, citations)
    if (verdict.kind !== 'ok') throw new Error(`unexpected ${verdict.kind} verdict`)
    return verdict.value
  }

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

    const citations = citationsFromRecord(readFileSync(join(bundle, 'README.md'), 'utf8'))
    expect(citations.map(c => c.target)).toEqual(['evidence', '01-结论.md', 'evidence/'])

    const verdict = verdictOf(bundle, citations)
    expect(verdict.checked).toBe(3)
    expect(verdict.problems.map(p => [p.citation.target, p.reason])).toEqual([
      ['evidence', 'unreadable-local-file'],
      ['evidence/', 'unreadable-local-file'],
    ])
  })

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
    expect(citationsFromRecord('- `a.md` — x')).toEqual([])
  })
})
