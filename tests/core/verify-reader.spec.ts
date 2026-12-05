/**
 * Safe deliverable bundle reader & `:L14-L16` source citation reader tests in `cabinet-core`.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  extractLocalCitations,
  inspectDeliverableDrafts,
  readCitedSource,
  readDeliverableBundle,
  readDeliverableFile,
} from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('cabinet-core deliverable reader', () => {
  it('reads bundles and cited source line ranges while rejecting traversal, symlinks, and bad line specs', () => {
    const root = mkdtempSync(join(tmpdir(), 'core-reader-'))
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
})
