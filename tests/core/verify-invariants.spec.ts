/**
 * Permanent domain invariant suite for `core/verify/`:
 * 1. Deterministic Mulberry32 property tests (200 trials) on single-pass parse-and-compare
 *    (`extractDocumentNumbers`, `numbersMatchWithinTolerance`, `documentPrintsNumber`,
 *    `crossCheckDeclaredNumbers`, `assessSeatVerification`).
 * 2. Differential parity between `checkCitations` and `readCitedSource` across literal `%`,
 *    URL-encoded paths, anchors, directories, symlink escapes, traversal, and missing files.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  assessSeatVerification,
  checkCitations,
  checkDecisionMemo,
  citationsFromRecord,
  crossCheckDeclaredNumbers,
  documentPrintsNumber,
  extractDocumentNumbers,
  extractDocumentText,
  numbersMatchWithinTolerance,
  readCitedSource,
  resolveCitationWorkspacePaths,
} from 'cabinet-core'
import { createMulberry32, pickOne, randInt } from './helpers/seeded-prng.ts'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function formatGrouped(digits: string): string {
  const [integer = '', fraction] = digits.split('.')
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/gu, ',')
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

const GAPS = ['', ' ', '\t', '\u00a0', '\u3000'] as const
const MINUSES = ['-', '\u2212', '\u2013', '\uFF0D'] as const
const CURRENCIES = ['', '¥', '$', '￥', '€', '£'] as const

describe('verify number trust invariants (parse-and-compare)', () => {
  it('satisfies representation invariance and magnitude/sign separation across 200 seeded trials', () => {
    const rng = createMulberry32(20261221)
    for (let trial = 0; trial < 200; trial += 1) {
      const integer = randInt(rng, 1, 9_999)
      const fracDigits = randInt(rng, 0, 4)
      const frac = fracDigits === 0 ? '' : `.${String(randInt(rng, 1, 10 ** fracDigits - 1)).padStart(fracDigits, '0')}`
      const rawMantissa = `${integer}${frac}`
      const mantissa = Number(rawMantissa)
      const groupedMantissa = formatGrouped(rawMantissa)
      const unitChoice = pickOne(rng, ['plain', '万', '亿'] as const)
      const scale = unitChoice === '万' ? 10_000 : unitChoice === '亿' ? 100_000_000 : 1
      const unitText = unitChoice === 'plain' ? '' : unitChoice
      const gap = unitChoice === 'plain' ? '' : pickOne(rng, GAPS)
      const trailingZeros = frac === '' ? pickOne(rng, ['', '.0', '.00'] as const) : pickOne(rng, ['', '0', '00'] as const)
      const spellingBase = `${pickOne(rng, [rawMantissa, groupedMantissa] as const)}${trailingZeros}`
      const magnitude = mantissa * scale

      // Positive spelling (with optional currency & trailing unit word)
      const currency = pickOne(rng, CURRENCIES)
      const posDoc = `指标：${currency}${spellingBase}${gap}${unitText}元。`
      expect(documentPrintsNumber(posDoc, magnitude), `trial=${trial} pos=${posDoc}`).toBe(true)
      expect(documentPrintsNumber(posDoc, -magnitude), `trial=${trial} pos-vs-neg=${posDoc}`).toBe(false)
      if (unitChoice !== 'plain') {
        expect(documentPrintsNumber(posDoc, mantissa), `trial=${trial} unscaled=${posDoc}`).toBe(false)
      }

      // Negative spelling: Unicode minus / currency-adjacent sign / accounting parens
      const minus = pickOne(rng, MINUSES)
      const negKind = pickOne(rng, ['prefix', 'after-currency', 'paren-ascii', 'paren-full', 'paren-unit-out'] as const)
      const negDoc = negKind === 'prefix'
        ? `变动 ${minus}${currency}${spellingBase}${gap}${unitText}`
        : negKind === 'after-currency'
          ? `变动 ${currency || '¥'}${minus}${spellingBase}${gap}${unitText}`
          : negKind === 'paren-ascii'
            ? `亏损 (${currency}${spellingBase}${gap}${unitText})`
            : negKind === 'paren-full'
              ? `亏损（${currency}${spellingBase}${gap}${unitText}）`
              : `亏损 (${currency}${spellingBase})${gap}${unitText}`
      expect(documentPrintsNumber(negDoc, -magnitude), `trial=${trial} neg=${negDoc}`).toBe(true)
      expect(documentPrintsNumber(negDoc, magnitude), `trial=${trial} neg-vs-pos=${negDoc}`).toBe(false)
      if (unitChoice !== 'plain') {
        expect(documentPrintsNumber(negDoc, -mantissa), `trial=${trial} neg-unscaled=${negDoc}`).toBe(false)
      }

      // Poisoned suffixes / malformed syntax never prove the bare mantissa
      const si = pickOne(rng, ['K', 'M', 'B'] as const)
      expect(documentPrintsNumber(`估值 ${rawMantissa}${pickOne(rng, GAPS)}${si}`, mantissa), `trial=${trial} si`).toBe(false)
      expect(documentPrintsNumber(`测算 ${rawMantissa} e3`, mantissa), `trial=${trial} spaced-exp`).toBe(false)
      expect(documentPrintsNumber(`版本 ${rawMantissa}.1.2`, mantissa), `trial=${trial} version`).toBe(false)
      expect(documentPrintsNumber(`复合 ${integer}万${randInt(rng, 1, 9)}千`, integer * 10_000), `trial=${trial} compound-wan`).toBe(false)
      expect(documentPrintsNumber(`复合 ${integer}亿${randInt(rng, 1, 9)}千`, integer * 100_000_000), `trial=${trial} compound-yi`).toBe(false)
    }
  })

  it('enforces single-pass edge cases: prose commas, malformed commas, dates, scientific, non-SI units, and strict zero', () => {
    expect(extractDocumentNumbers('revenue 500, profit 600')).toEqual([500, 600])
    expect(extractDocumentNumbers('bad 1,2345 and 1,234,56.78 and 1,234.56.78')).toEqual([])
    expect(extractDocumentNumbers('sentence final 12.5.')).toEqual([12.5])
    expect(extractDocumentNumbers('date 2026-12-03T01:00:00Z')).toEqual([])
    expect(extractDocumentNumbers('As of 2026-12-03.')).toEqual([])
    expect(extractDocumentNumbers('date 2026-12-03 01:00:00+08:00, total 500')).toEqual([500])
    expect(documentPrintsNumber('As of 2026-12-03.', 2026)).toBe(false)
    expect(documentPrintsNumber('date 2026-12-03', 2026)).toBe(false)
    expect(documentPrintsNumber('date 2026-12-03', 12)).toBe(false)
    expect(documentPrintsNumber('date 2026-12-03', -12)).toBe(false)
    expect(documentPrintsNumber('$100-$500', -500)).toBe(false)
    expect(documentPrintsNumber('100-¥500', -500)).toBe(false)
    expect(documentPrintsNumber('亏损 (500e3)', -500_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500e3)', 500_000)).toBe(false)
    expect(documentPrintsNumber('version 12.500.1', 12.5)).toBe(false)
    expect(documentPrintsNumber('version 12.0.1', 12)).toBe(false)
    expect(extractDocumentNumbers('weight 100kg, tiny 1e-21, sci 12.5e3')).toEqual([100, 1e-21, 12_500])
    expect(documentPrintsNumber('测算值 12.5e3 元', 12.5)).toBe(false)
    expect(documentPrintsNumber('测算值 12.5 e3 元', 12.5)).toBe(false)
    expect(documentPrintsNumber('营收 1,500 万', 15_000_000)).toBe(true)
    expect(documentPrintsNumber('营收 1,500 万', 1500)).toBe(false)
    expect(documentPrintsNumber('亏损 (500) 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500) 万元', 500)).toBe(false)
    expect(documentPrintsNumber('增长率为 0', 1e-21)).toBe(false)
    expect(numbersMatchWithinTolerance(0, 0)).toBe(true)
    expect(numbersMatchWithinTolerance(0, 1e-21)).toBe(false)
    expect(numbersMatchWithinTolerance(-0, 0)).toBe(true)
    expect(numbersMatchWithinTolerance(100, -100)).toBe(false)
    expect(numbersMatchWithinTolerance(Number.NaN, 0)).toBe(false)

    // crossCheckDeclaredNumbers extracts once and downgrades non-finite/missing figures.
    const cross = crossCheckDeclaredNumbers('净额 1,234.5678 万元', [
      { label: 'ok', value: 12_345_678, kind: 'figure' },
      { label: 'bad-mag', value: 1234.5678, kind: 'figure' },
      { label: 'inf', value: Number.POSITIVE_INFINITY, kind: 'total' },
    ])
    expect(cross.verified).toEqual(['ok'])
    expect(cross.mismatches.map(m => [m.label, m.reason])).toEqual([
      ['bad-mag', 'not-in-document'],
      ['inf', 'not-finite'],
    ])
    expect(assessSeatVerification({
      documentText: '净额 1,234.5678 万元',
      declared: [{ label: 'bad-mag', value: 1234.5678, kind: 'figure' }],
    }).trust).toBe('seat-declared')
  })

  it('maintains exact accept/refuse differential parity between checkCitations and readCitedSource', () => {
    const base = mkdtempSync(join(tmpdir(), 'verify-inv-'))
    tempDirs.push(base)
    const ws = join(base, 'ws')
    const outside = join(base, 'outside')
    mkdirSync(join(ws, 'sources'), { recursive: true })
    mkdirSync(join(ws, 'subdir'), { recursive: true })
    mkdirSync(outside, { recursive: true })

    writeFileSync(join(ws, 'plain.md'), 'line 1\nline 2\nline 3\n', 'utf8')
    writeFileSync(join(ws, '100% 进展.md'), 'percent file line 1\npercent file line 2\n', 'utf8')
    writeFileSync(join(ws, 'sources', 'Q3 Budget.md'), 'q3 line 1\nq3 line 2\n', 'utf8')
    writeFileSync(join(ws, '方案.md'), 'plan line 1\nplan line 2\n', 'utf8')
    writeFileSync(join(outside, 'secret.md'), 'outside secret\n', 'utf8')
    symlinkSync(join(outside, 'secret.md'), join(ws, 'escape.md'))

    const cases = [
      { target: 'plain.md', expectedOk: true },
      { target: 'plain.md:L1-L2', expectedOk: true },
      { target: '100% 进展.md', expectedOk: true },
      { target: 'sources/Q3%20Budget.md', expectedOk: true },
      { target: '%E6%96%B9%E6%A1%88.md', expectedOk: true },
      { target: 'subdir', expectedOk: false },
      { target: 'escape.md', expectedOk: false },
      { target: '../outside/secret.md', expectedOk: false },
      { target: 'missing.md', expectedOk: false },
    ] as const

    for (const c of cases) {
      const checked = checkCitations(ws, [{ target: c.target, claim: 'parity' }])
      expect(checked.kind, c.target).toBe('ok')
      const citeOk = checked.kind === 'ok' && checked.value.problems.length === 0
      const readRes = readCitedSource(ws, c.target)
      expect(citeOk, `checkCitations(${c.target})`).toBe(c.expectedOk)
      expect(readRes.ok, `readCitedSource(${c.target})`).toBe(c.expectedOk)
      expect(citeOk, `parity(${c.target})`).toBe(readRes.ok)
    }
  })

  it('BUG-915 / BUG-916 / BUG-917: rejects lowercase/compound SI suffixes, guards paren footnotes & (-500)万元, and bounds slash/YM/US dates', () => {
    // BUG-915: shorthand suffixes never prove the bare mantissa
    for (const text of ['$5k', '$5m', '$5b', '$5T', '$5bn', '$5mn', '$5MM']) {
      expect(extractDocumentNumbers(`营收 ${text}`), text).toEqual([])
      expect(assessSeatVerification({
        documentText: `营收 ${text}`,
        declared: [{ label: 'rev', value: 5, kind: 'figure' }],
      }).trust, text).toBe('seat-declared')
    }

    // BUG-916: (-500)万元 -> -5,000,000; footnote/appendix references ignored (incl. signed/chained)
    expect(extractDocumentNumbers('(-500)万元')).toEqual([-5_000_000])
    expect(extractDocumentNumbers('详见注(1)，参考附录(2)，表(3)，注(-1)，Note (-1)，注(1)至(2)')).toEqual([])

    // BUG-917: YYYY-MM (with optional clock) and MM/DD/YYYY suppressed; 1200/12 ratio preserved
    expect(extractDocumentNumbers('2026-12')).toEqual([])
    expect(extractDocumentNumbers('2026-12 12:00')).toEqual([])
    expect(extractDocumentNumbers('12/31/2026')).toEqual([])
    expect(extractDocumentNumbers('单价 1200/12 = 100')).toEqual([1200, 12, 100])

    // BUG-981: en-dash/double-hyphen ranges stay positive; non-finance parens never forge negatives;
    // compound `100万3` never leaks `3`.
    expect(extractDocumentNumbers('预算 ¥ 100 – ¥ 200')).toEqual([100, 200])
    expect(assessSeatVerification({
      documentText: '预计采购成本区间 ¥ 100 – ¥ 200',
      declared: [{ label: 'deficit', value: -200, kind: 'figure' }],
    }).trust).toBe('seat-declared')
    expect(assessSeatVerification({
      documentText: '预计采购成本区间 ¥ 100 – ¥ 200',
      declared: [{ label: 'upper', value: 200, kind: 'figure' }],
    }).trust).toBe('host-recomputed')
    expect(extractDocumentNumbers('预算 100–200 元')).toEqual([100, 200])
    expect(extractDocumentNumbers('详见编号(100)及例(50)说明')).toEqual([])
    expect(assessSeatVerification({
      documentText: '详见编号(100)及例(50)说明',
      declared: [{ label: 'neg', value: -100, kind: 'figure' }],
    }).trust).toBe('seat-declared')
    expect(extractDocumentNumbers('见(10)')).toEqual([])
    expect(extractDocumentNumbers('100--500')).toEqual([100, 500])
    expect(extractDocumentNumbers('100万3')).toEqual([])
    expect(extractDocumentNumbers('100万 3')).toEqual([])
    expect(extractDocumentNumbers('合同甲(100)')).toEqual([])
    expect(extractDocumentNumbers('预算 $100 - $200')).toEqual([100, 200])
    // Review fixes (4a, 4b, 4c): CJK magnitude ranges keep both positive bounds; broad cues do
    // not negate paren numbers; explicit loss/minus/currency/unit negatives still parse.
    expect(extractDocumentNumbers('100万 - 200万')).toEqual([1_000_000, 2_000_000])
    expect(extractDocumentNumbers('100万–200万')).toEqual([1_000_000, 2_000_000])
    expect(extractDocumentNumbers('100亿 - 200亿')).toEqual([10_000_000_000, 20_000_000_000])
    expect(extractDocumentNumbers('成本 100 元(2)')).toEqual([100])
    expect(extractDocumentNumbers('利润 100（2025）')).toEqual([100])
    expect(extractDocumentNumbers('总计 500 万 (100)')).toEqual([5_000_000])
    expect(extractDocumentNumbers('亏损 (500)')).toEqual([-500])
    expect(extractDocumentNumbers('亏损 (500e3)')).toEqual([-500_000])
    expect(extractDocumentNumbers('(-500)万元')).toEqual([-5_000_000])
    expect(extractDocumentNumbers('($500)')).toEqual([-500])
  })

  it('BUG-914 / BUG-922 / BUG-923: returns all citation candidates, extracts multi-link/table/H4 citations, and inspects every placeholder on a line', () => {
    // BUG-914: resolveCitationWorkspacePaths returns both literal `%20` and decoded space candidates
    const base = mkdtempSync(join(tmpdir(), 'verify-s4-'))
    tempDirs.push(base)
    mkdirSync(join(base, 'dir%20a'), { recursive: true })
    writeFileSync(join(base, 'dir a'), 'line 1\nline 2\n', 'utf8')
    const candidates = resolveCitationWorkspacePaths(base, 'dir%20a')
    expect(candidates).toContain(join(base, 'dir%20a'))
    expect(candidates).toContain(join(base, 'dir a'))

    // BUG-922: multi-link + mixed plain file, Markdown tables (incl. %20, excluding prose tokens), and #### / #####
    const multiCits = citationsFromRecord([
      '## Evidence',
      '- [ok](a.md) and [fake](missing.md) plus trailing.md',
      '#### 证据明细',
      '| Claim | Value | Source |',
      '|---|---|---|',
      '| Growth | Node.js U.S. example.com | dir%20a/.env:L1-L1 |',
      '#### After Evidence',
      '- [ignored](after-h4.md)',
    ].join('\n'))
    expect(multiCits.map(c => c.target)).toEqual(['a.md', 'missing.md', 'trailing.md', 'dir%20a/.env:L1-L1'])

    // BUG-923: independent clause check — leading bare X%, two-clause TBD/待补, and compliant TBD citing TODO
    const memo = checkDecisionMemo([
      '# T',
      '## 事实',
      'fact',
      '## 假设',
      'assumption',
      '## 备选方案',
      'options',
      '## 建议',
      'TBD: 缺 2025 年总额，需财务补；另外利润率 X%，TODO',
      'X% 利润率 TBD: 缺 2025 总额，由财务补',
      'TBD: 缺数据；待补：需财务补齐下周交',
      'TBD: 缺 2025 年总额，由财务补（详见 TODO 清单）',
      '## 未决问题',
      'questions',
    ].join('\n'))
    expect(memo.kind).toBe('ok')
    if (memo.kind === 'ok') {
      expect(memo.value.backfills.map(b => b.line)).toEqual([9, 10, 11, 12])
      expect(memo.value.placeholders.map(p => [p.line, p.match])).toEqual([
        [9, 'X%'],
        [9, 'TODO'],
        [10, 'X%'],
        [11, 'TBD'],
      ])
    }
  })

  it('BUG-918 / BUG-919 / BUG-921: parses unclosed XML in linear time, keeps PDF budget across stray 0x78 stream, and sets SQLite busy_timeout without deleting DB on busy', async () => {
    const base = mkdtempSync(join(tmpdir(), 'verify-s4-io-'))
    tempDirs.push(base)

    // BUG-919: invalid payload with a valid RFC 1950 zlib header (0x78 0x9c) MUST hit inflateWithinBudget
    // and NOT poison the document budget so Page 2 FlateDecode still extracts.
    const page2Compressed = deflateSync(Buffer.from('BT (Secret Page 2) Tj ET', 'latin1'))
    const pdfBuf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length 7 >>\nstream\n', 'latin1'),
      Buffer.from([0x78, 0x9c, 0xff, 0xff, 0x01, 0x02, 0x03]),
      Buffer.from('\nendstream\nendobj\n2 0 obj\n<< /Filter /FlateDecode /Length ', 'latin1'),
      Buffer.from(`${page2Compressed.length} >>\nstream\n`, 'latin1'),
      page2Compressed,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ])
    const pdfPath = join(base, 'stray-x.pdf')
    writeFileSync(pdfPath, pdfBuf)
    const pdfRes = extractDocumentText(pdfPath)
    expect(pdfRes.ok).toBe(true)
    if (pdfRes.ok) expect(pdfRes.content).toContain('Secret Page 2')

    // BUG-921: CabinetKnowledgeIndex sets PRAGMA busy_timeout = 5000 and does NOT unlink DB on SQLITE_BUSY
    const dbPath = join(base, 'kb.db')
    const colDir = join(base, 'col')
    mkdirSync(colDir, { recursive: true })
    writeFileSync(join(colDir, 'doc.md'), '# Note\nBounded streaming hash verification token.\n', 'utf8')
    const index = new CabinetKnowledgeIndex(dbPath)
    try {
      const search = await index.search({
        query: 'Bounded streaming hash',
        collections: [{
          id: 'c1',
          title: 'Col',
          description: '',
          scope: 'mount',
          path: colDir,
          rootPath: colDir,
          classification: 'internal',
          trust: 'curated',
          untrustedFiles: [],
          readOnly: true,
          docCount: 1,
          source: 'seat',
        }],
      })
      expect(search.backend).toBe('sqlite-fts5')
      expect(search.hits.length).toBeGreaterThan(0)
    } finally {
      index.close()
    }
    const { DatabaseSync } = await import('node:sqlite')
    const blocker = new DatabaseSync(dbPath)
    try {
      blocker.exec('BEGIN EXCLUSIVE')
      // A fresh reader must survive lock contention without deleting kb.db.
      const reader = new CabinetKnowledgeIndex(dbPath)
      try {
        const res = await reader.search({
          query: 'Bounded',
          collections: [{
            id: 'c1',
            title: 'Col',
            description: '',
            scope: 'mount',
            path: colDir,
            rootPath: colDir,
            classification: 'internal',
            trust: 'curated',
            untrustedFiles: [],
            readOnly: true,
            docCount: 1,
            source: 'seat',
          }],
        })
        expect(res.hits.length).toBeGreaterThan(0)
      } finally {
        reader.close()
      }
      const row = blocker.prepare('PRAGMA application_id').get() as { application_id?: number }
      expect(row.application_id).toBe(0x4341424B)
    } finally {
      try { blocker.exec('ROLLBACK') } catch { /* ignore */ }
      blocker.close()
    }
    // BUG-918: unclosed `<c>` tags in an OOXML sheet must finish in linear time (not O(N^2))
    const makeStoredZip = (entries: ReadonlyArray<{ readonly name: string; readonly data: Buffer }>): Buffer => {
      const locals: Buffer[] = []
      const central: Buffer[] = []
      let offset = 0
      for (const e of entries) {
        const nameBuf = Buffer.from(e.name, 'utf8')
        const lh = Buffer.alloc(30)
        lh.writeUInt32LE(0x04034b50, 0)
        lh.writeUInt16LE(20, 4)
        lh.writeUInt32LE(e.data.length, 18)
        lh.writeUInt32LE(e.data.length, 22)
        lh.writeUInt16LE(nameBuf.length, 26)
        locals.push(lh, nameBuf, e.data)
        const ch = Buffer.alloc(46)
        ch.writeUInt32LE(0x02014b50, 0)
        ch.writeUInt16LE(20, 4)
        ch.writeUInt16LE(20, 6)
        ch.writeUInt32LE(e.data.length, 20)
        ch.writeUInt32LE(e.data.length, 24)
        ch.writeUInt16LE(nameBuf.length, 28)
        ch.writeUInt32LE(offset, 42)
        central.push(ch, nameBuf)
        offset += 30 + nameBuf.length + e.data.length
      }
      const cdSize = central.reduce((s, b) => s + b.length, 0)
      const eocd = Buffer.alloc(22)
      eocd.writeUInt32LE(0x06054b50, 0)
      eocd.writeUInt16LE(entries.length, 8)
      eocd.writeUInt16LE(entries.length, 10)
      eocd.writeUInt32LE(cdSize, 12)
      eocd.writeUInt32LE(offset, 16)
      return Buffer.concat([...locals, ...central, eocd])
    }
    const xlsxPath = join(base, 'unclosed.xlsx')
    writeFileSync(xlsxPath, makeStoredZip([
      {
        name: 'xl/worksheets/sheet1.xml',
        data: Buffer.from(`<worksheet><sheetData><row r="1">${'<c>'.repeat(30_000)}</row></sheetData></worksheet>`, 'utf8'),
      },
    ]))
    const t0 = performance.now()
    const xlsxRes = extractDocumentText(xlsxPath)
    const elapsedMs = performance.now() - t0
    expect(xlsxRes.ok).toBe(true)
    expect(elapsedMs).toBeLessThan(250)
  })
})
