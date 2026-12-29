/**
 * Adversarial limits for `extractDocumentText` (`read_document`):
 * - BUG-149: ZIP / PDF decompression bombs must never inflate past the per-document budget, and one
 *   over-long line must not bypass `maxChars`.
 * - BUG-150: XML character references decode in a single pass (hex included) and out-of-range
 *   references stay literal instead of throwing `RangeError`.
 *
 * Fixtures are hand-built ZIP/PDF byte layouts so the amplification ratios are real, not mocked.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkCitations,
  extractDocumentLines,
  extractDocumentText,
  formatDocumentLineWindow,
  readCitedSource,
} from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Spreadsheet-style column letters for a 0-based index (0 -> A, 16383 -> XFD). */
function columnName(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'core-doc-limits-'))
  dirs.push(dir)
  return dir
}

interface ZipMember {
  readonly name: string
  /** Stored bytes — already deflated when `method` is 8. */
  readonly bytes: Buffer
  readonly method?: number
  /** Central-directory declared uncompressed size; defaults to the stored byte length. */
  readonly declaredSize?: number
}

/** Minimal ZIP (local headers + central directory + EOCD) in the shape the reader understands. */
function buildZip(members: readonly ZipMember[]): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const member of members) {
    const name = Buffer.from(member.name, 'utf8')
    const method = member.method ?? 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(member.bytes.length, 18)
    local.writeUInt32LE(member.declaredSize ?? member.bytes.length, 22)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, member.bytes)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(member.bytes.length, 20)
    central.writeUInt32LE(member.declaredSize ?? member.bytes.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    directory.push(central, name)
    offset += 30 + name.length + member.bytes.length
  }
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(members.length, 8)
  eocd.writeUInt16LE(members.length, 10)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...directory, eocd])
}

const DOCX_HEAD = '<w:document><w:body>'
const DOCX_TAIL = '</w:body></w:document>'

function docxXml(paragraphs: readonly string[]): Buffer {
  const body = paragraphs.map(text => `<w:p><w:t>${text}</w:t></w:p>`).join('')
  return Buffer.from(`${DOCX_HEAD}${body}${DOCX_TAIL}`, 'utf8')
}

const BOMB_BYTES = 21 * 1024 * 1024

/** Raw `BT ... ET` block large enough that honest extraction would surface its literal. */
function pdfStream(inflated: string): Buffer {
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length 999 /Filter /FlateDecode >>\nstream\n'),
    Buffer.from([0x78, 0x9c]),
    deflateRawSync(Buffer.from(inflated, 'latin1')),
    Buffer.from('\nendstream\nendobj\n%%EOF\n'),
  ])
}

describe('document reader decompression budget (BUG-149)', () => {
  it('skips a ZIP member whose declared payload would blow the budget, instead of inflating it', () => {
    const dir = tempDir()
    const bombXml = Buffer.concat([
      Buffer.from(`${DOCX_HEAD}<w:p><w:t>`),
      Buffer.alloc(BOMB_BYTES, 0x41),
      Buffer.from(`</w:t></w:p>${DOCX_TAIL}`),
    ])
    const zip = buildZip([{ name: 'word/document.xml', bytes: deflateRawSync(bombXml), method: 8, declaredSize: bombXml.length }])
    // The fixture is the attack: a few KB on disk that would inflate to 21 MB (the probe measured ~1000x).
    expect(bombXml.length / zip.length).toBeGreaterThan(100)

    const path = join(dir, 'zip-bomb.docx')
    writeFileSync(path, zip)
    const result = extractDocumentText(path, { maxChars: 1000 })

    expect(result.ok).toBe(true)
    expect(result.format).toBe('docx')
    expect(result.truncated).toBe(true)
    expect(result.totalLines).toBe(0)
    expect(result.content).toBe('')
  })

  it('caps inflation with maxOutputLength even when the ZIP directory understates the size', () => {
    const dir = tempDir()
    const bombXml = Buffer.concat([
      Buffer.from(`${DOCX_HEAD}<w:p><w:t>`),
      Buffer.alloc(BOMB_BYTES, 0x42),
      Buffer.from(`</w:t></w:p>${DOCX_TAIL}`),
    ])
    // A lying central directory: the declared size passes the cheap pre-check, so only the
    // inflate-time cap can stop the 21 MB expansion.
    const zip = buildZip([{ name: 'word/document.xml', bytes: deflateRawSync(bombXml), method: 8, declaredSize: 1024 }])
    const path = join(dir, 'lying-bomb.docx')
    writeFileSync(path, zip)

    const result = extractDocumentText(path, { maxChars: 1000 })

    expect(result.ok).toBe(true)
    expect(result.truncated).toBe(true)
    expect(result.totalLines).toBe(0)
    expect(result.content).toBe('')
  })

  it('charges every member to one per-document budget, so later members cannot inflate past it', () => {
    const dir = tempDir()
    const bigSheet = (marker: string, fill: number): Buffer => Buffer.concat([
      Buffer.from(`<worksheet><sheetData><row><c><v>${marker}</v></c></row>`, 'utf8'),
      Buffer.alloc(11 * 1024 * 1024, fill),
      Buffer.from('</sheetData></worksheet>', 'utf8'),
    ])
    const sheet1 = bigSheet('1', 0x41)
    const sheet2 = bigSheet('2', 0x42)
    const zip = buildZip([
      { name: 'xl/worksheets/sheet1.xml', bytes: deflateRawSync(sheet1), method: 8, declaredSize: sheet1.length },
      { name: 'xl/worksheets/sheet2.xml', bytes: deflateRawSync(sheet2), method: 8, declaredSize: sheet2.length },
    ])
    const path = join(dir, 'budget.xlsx')
    writeFileSync(path, zip)

    const result = extractDocumentText(path)

    expect(result.ok).toBe(true)
    expect(result.format).toBe('xlsx')
    expect(result.truncated).toBe(true)
    // Sheet 1 (11 MB) fits under the 20 MB document budget; sheet 2 would cross it and is dropped.
    expect(result.totalLines).toBe(2)
    expect(result.content).toBe('L1: [Sheet 1]\nL2: 1')
  })

  it('refuses text from an oversized PDF FlateDecode stream while a small stream still decodes', () => {
    const dir = tempDir()
    const bombPath = join(dir, 'bomb.pdf')
    writeFileSync(bombPath, pdfStream(`${'A'.repeat(BOMB_BYTES)}BT (BOMB-EVIDENCE) Tj ET`))
    const bomb = extractDocumentText(bombPath, { maxChars: 1000 })
    expect(bomb.ok).toBe(true)
    expect(bomb.format).toBe('pdf')
    expect(bomb.truncated).toBe(true)
    // The literal only exists after inflating 21 MB; its absence proves the stream was never applied.
    expect(bomb.content).not.toContain('BOMB-EVIDENCE')

    // Negative control: the same extractor does decode a stream that fits the budget.
    const controlPath = join(dir, 'control.pdf')
    writeFileSync(controlPath, pdfStream('BT (SMALL-EVIDENCE) Tj ET'))
    const control = extractDocumentText(controlPath)
    expect(control.ok).toBe(true)
    expect(control.content).toContain('SMALL-EVIDENCE')
  })
})

describe('document reader maxChars budget (BUG-149)', () => {
  it('clips an oversized single line to maxChars and stops, instead of returning it whole', () => {
    const dir = tempDir()
    const path = join(dir, 'minified.json')
    writeFileSync(path, `{"rows":["${'x'.repeat(2 * 1024 * 1024)}"]}\nsecond line must not be reached\n`, 'utf8')

    const result = extractDocumentText(path, { maxChars: 1000 })

    expect(result.ok).toBe(true)
    // The trailing newline makes the second physical line a real (never reached) line; the empty
    // tail line is counted the same way the extractor always counted it.
    expect(result.totalLines).toBe(3)
    expect(result.truncated).toBe(true)
    expect(result.content.length).toBeLessThanOrEqual(1000)
    expect(result.content).toMatch(/^L1: \{"rows":\["x+/)
    expect(result.content).not.toContain('second line must not be reached')
  })

  it('honours the default maxChars for a huge single line too', () => {
    const dir = tempDir()
    const path = join(dir, 'defaults.txt')
    writeFileSync(path, 'y'.repeat(200_000), 'utf8')

    const result = extractDocumentText(path)

    expect(result.ok).toBe(true)
    expect(result.truncated).toBe(true)
    expect(result.content.length).toBeLessThanOrEqual(24_000)
  })

  it('does not clip or flag lines that already fit the budget', () => {
    const dir = tempDir()
    const path = join(dir, 'short.txt')
    writeFileSync(path, 'alpha\nbeta\ngamma\n', 'utf8')

    const result = extractDocumentText(path, { maxChars: 500 })

    expect(result.truncated).toBe(false)
    expect(result.content).toContain('L1: alpha')
    expect(result.content).toContain('L3: gamma')
    expect(result.content.length).toBeLessThanOrEqual(500)
  })
})

describe('document reader XML entity decoding (BUG-150)', () => {
  it('decodes named, decimal and hex references once and keeps invalid references literal', () => {
    const dir = tempDir()
    const path = join(dir, 'entities.docx')
    writeFileSync(path, buildZip([{
      name: 'word/document.xml',
      bytes: docxXml([
        'Literal &amp;lt;b&amp;gt; and hex &#x4E2D;&#x6587; &#x2014; end',
        'Decimal &#38; hex &#x26; named &amp; all mean ampersand',
        'Out of range &#999999999; and surrogate &#xD800; stay literal',
        'Astral &#x1F600; renders',
      ]),
    }]))

    const result = extractDocumentText(path)

    expect(result.ok).toBe(true)
    expect(result.truncated).toBe(false)
    const lines = result.content.split('\n')
    expect(lines[0]).toBe('L1: Literal &lt;b&gt; and hex 中文 — end')
    expect(lines[1]).toBe('L2: Decimal & hex & named & all mean ampersand')
    expect(lines[2]).toBe('L3: Out of range &#999999999; and surrogate &#xD800; stay literal')
    expect(lines[3]).toBe('L4: Astral 😀 renders')
  })

  it('ignores self-closing XML tags (<c .../>, <w:t/>, <a:t/>) without swallowing sibling nodes', () => {
    const dir = tempDir()
    const xlsxPath = join(dir, 'self-closing.xlsx')
    writeFileSync(xlsxPath, buildZip([
      {
        name: 'xl/sharedStrings.xml',
        bytes: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8"?><sst><si><t/></si><si><t>WRONG_STRING</t></si><si><t>Q3_REVENUE</t></si></sst>',
          'utf8',
        ),
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        bytes: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
          + '<row r="1"><c r="A1" t="s"/><c r="B1"><v>1</v></c></row>'
          + '<row r="2"><c r="A2" s="1"/><c r="B2" t="s"><v>2</v></c></row>'
          + '</sheetData></worksheet>',
          'utf8',
        ),
      },
    ]))

    const xlsxRes = extractDocumentText(xlsxPath)
    expect(xlsxRes.ok).toBe(true)
    expect(xlsxRes.content).toContain('L2: \t1')
    expect(xlsxRes.content).toContain('L3: \tQ3_REVENUE')
    expect(xlsxRes.content).not.toContain('WRONG_STRING')

    const docxPath = join(dir, 'self-closing.docx')
    writeFileSync(docxPath, buildZip([{
      name: 'word/document.xml',
      bytes: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><w:document><w:body>'
        + '<w:p><w:r><w:t/></w:r><w:r><w:t>Real text</w:t></w:r></w:p>'
        + '</w:body></w:document>',
        'utf8',
      ),
    }]))
    const docxRes = extractDocumentText(docxPath)
    expect(docxRes.ok).toBe(true)
    expect(docxRes.content).toBe('L1: Real text')
  })

  it('/299/357: extracts PDF TJ & multi-page markers, strips XLSX rPh, decodes inlineStr/t=str, keeps formula columns, and rejects corrupt ZIP', () => {
    const dir = tempDir()
    // 1. Multi-page PDF with TJ array + Tj across 2 FlateDecode streams
    const p1 = Buffer.concat([
      Buffer.from('1 0 obj\n<< /Filter /FlateDecode >>\nstream\n'),
      Buffer.from([0x78, 0x9c]),
      deflateRawSync(Buffer.from('BT [(TJ-Val) -20 (Part2)] TJ (Page1Plain) Tj ET', 'latin1')),
      Buffer.from('\nendstream\nendobj\n'),
    ])
    const p2 = Buffer.concat([
      Buffer.from('2 0 obj\n<< /Filter /FlateDecode >>\nstream\n'),
      Buffer.from([0x78, 0x9c]),
      deflateRawSync(Buffer.from('BT (Page2Plain) Tj ET', 'latin1')),
      Buffer.from('\nendstream\nendobj\n'),
    ])
    const pdfPath = join(dir, 'multi.pdf')
    writeFileSync(pdfPath, Buffer.concat([Buffer.from('%PDF-1.4\n'), p1, p2, Buffer.from('%%EOF\n')]))
    const pdfRes = extractDocumentText(pdfPath)
    expect(pdfRes.ok).toBe(true)
    expect(pdfRes.content).toContain('L1: [Page 1]')
    expect(pdfRes.content).toContain('TJ-ValPart2')
    expect(pdfRes.content).toContain('Page1Plain')
    expect(pdfRes.content).toContain('[Page 2]')
    expect(pdfRes.content).toContain('Page2Plain')

    // 2. XLSX with <rPh> phonetic runs, multi-run inlineStr, t="str" XML entity, and uncached formula cell
    const xlsxPath = join(dir, 'rich-formula.xlsx')
    writeFileSync(xlsxPath, buildZip([
      {
        name: 'xl/sharedStrings.xml',
        bytes: Buffer.from('<?xml version="1.0"?><sst><si><t>東京</t><rPh><t>とうきょう</t></rPh></si></sst>', 'utf8'),
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        bytes: Buffer.from(
          '<?xml version="1.0"?><worksheet><sheetData>'
          + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><f>10+20</f></c><c r="C1" t="inlineStr"><is><r><t>Q3 </t></r><r><t>Total</t></r></is></c><c r="D1" t="str"><v>A &amp; B</v></c></row>'
          + '</sheetData></worksheet>',
          'utf8',
        ),
      },
    ]))
    const xlsxRes = extractDocumentText(xlsxPath)
    expect(xlsxRes.ok).toBe(true)
    expect(xlsxRes.content).toBe('L1: [Sheet 1]\nL2: 東京\t\tQ3 Total\tA & B')

    // 3. Corrupt / 0-byte Office ZIP must fail cleanly
    const brokenDocx = join(dir, 'broken.docx')
    writeFileSync(brokenDocx, Buffer.alloc(0))
    const brokenRes = extractDocumentText(brokenDocx)
    expect(brokenRes.ok).toBe(false)
  })

  it('aligns sparse/self-closing/styled-empty XLSX cells by column coordinate and preserves self-closing <si/> indices', () => {
    const dir = tempDir()
    const xlsxPath = join(dir, 'sparse-si.xlsx')
    writeFileSync(xlsxPath, buildZip([
      {
        name: 'xl/sharedStrings.xml',
        bytes: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8"?>'
          + '<sst><si><t>Item</t></si><si/><si><t>CONFIDENTIAL_LOSS</t></si><si><t>NET_PROFIT</t></si></sst>',
          'utf8',
        ),
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        bytes: Buffer.from(
          '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
          + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Bonus</t></is></c><c r="C1" t="inlineStr"><is><t>Salary</t></is></c></row>'
          + '<row r="2"><c r="A2" t="inlineStr"><is><t>Sales</t></is></c><c r="C2"><v>50000</v></c></row>'
          + '<row r="3"><c r="A3" t="inlineStr"><is><t>Ops</t></is></c><c r="B3" s="1"/><c r="C3"><v>60000</v></c></row>'
          + '<row r="4"><c r="A4" t="inlineStr"><is><t>Eng</t></is></c><c r="B4" s="1"></c><c r="C4"><v>70000</v></c></row>'
          + '<row r="5"><c r="A5" t="s"><v>2</v></c><c r="B5" t="s"><v>3</v></c></row>'
          + '</sheetData></worksheet>',
          'utf8',
        ),
      },
    ]))

    const res = extractDocumentText(xlsxPath)
    expect(res.ok).toBe(true)
    const lines = res.content.split('\n')
    expect(lines[1]).toBe('L2: Item\tBonus\tSalary')
    expect(lines[2]).toBe('L3: Sales\t\t50000')
    expect(lines[3]).toBe('L4: Ops\t\t60000')
    expect(lines[4]).toBe('L5: Eng\t\t70000')
    expect(lines[5]).toBe('L6: CONFIDENTIAL_LOSS\tNET_PROFIT')
  })

  it('reports omitted cells for a wide legal sheet instead of returning a silent prefix', () => {
    const dir = tempDir()
    const cells = Array.from({ length: 5_000 }, (_, i) => `<c r="${columnName(i)}1"><v>${i}</v></c>`).join('')
    const path = join(dir, 'wide.xlsx')
    writeFileSync(path, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
        + `<row r="1">${cells}</row>`
        + '</sheetData></worksheet>',
        'utf8',
      ),
    }]))

    const res = extractDocumentText(path)
    expect(res.ok).toBe(true)
    // The per-row ceiling is gone: a 5,000-cell legal row is returned whole, nothing is omitted.
    expect(res.omittedCells).toBeUndefined()
    expect(res.truncated).toBe(false)
    expect(res.content).toContain('4999')
  })

  it('reports the document cell budget honestly once it is actually reached', () => {
    const dir = tempDir()
    // 26 rows x 16,384 columns = 425,984 non-empty cells, past the 400,000 per-document budget.
    const row = Array.from({ length: 16_384 }, (_, i) => `<c r="${columnName(i)}1"><v>${i}</v></c>`).join('')
    const rows = Array.from({ length: 26 }, (_, r) => `<row r="${r + 1}">${row}</row>`).join('')
    const path = join(dir, 'clamped.xlsx')
    writeFileSync(path, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: deflateRawSync(Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
        + rows
        + '</sheetData></worksheet>',
        'utf8',
      )),
      method: 8,
    }]))

    const res = extractDocumentText(path)
    expect(res.ok).toBe(true)
    expect(res.omittedCells ?? 0).toBeGreaterThan(0)
    expect(res.truncated).toBe(true)
    expect(res.content).toContain('cells omitted by the document cell budget')

    // BUG-1084: omitted-cells sentinel stays strictly inside maxChars, including tiny budgets.
    const capped500 = extractDocumentText(path, { maxChars: 500 })
    expect(capped500.ok).toBe(true)
    expect(capped500.truncated).toBe(true)
    expect(capped500.content.length).toBeLessThanOrEqual(500)
    expect(capped500.content).toContain('cells omitted by the document cell budget')
    expect(capped500.content.endsWith('cells omitted by the document cell budget]')).toBe(true)

    // Tiny budgets below `extractDocumentText`'s 500-char floor are verified via `formatDocumentLineWindow`.
    const tinyWindow = formatDocumentLineWindow(['x'.repeat(100)], { maxChars: 10, maxLines: 2, omittedCells: 3 })
    expect(tinyWindow.truncated).toBe(true)
    expect(tinyWindow.clipped).toBe(true)
    expect(tinyWindow.content.length).toBeLessThanOrEqual(10)
    const floorClamped = extractDocumentText(path, { maxChars: 10 })
    expect(floorClamped.ok).toBe(true)
    expect(floorClamped.truncated).toBe(true)
    expect(floorClamped.content.length).toBeLessThanOrEqual(500)
    expect(floorClamped.content).toContain('cells omitted by the document cell budget')
  })

  it('a cell outside the XFD grid is a bad CELL, not a corrupt ZIP archive', () => {
    const dir = tempDir()
    const path = join(dir, 'bomb.xlsx')
    writeFileSync(path, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
        + '<row r="1"><c r="A1"><v>1</v></c><c r="ZZZZZZ1"><v>2</v></c></row>'
        + '</sheetData></worksheet>',
        'utf8',
      ),
    }]))

    const res = extractDocumentText(path)
    expect(res.ok).toBe(false)
    expect(res.error).toContain('ZZZZZZ1')
    expect(res.error).toContain('16384')
    expect(res.error).not.toContain('Corrupt or invalid')

    // A genuinely damaged archive keeps the corrupt wording.
    const broken = join(dir, 'broken.xlsx')
    writeFileSync(broken, Buffer.from('not-a-zip', 'utf8'))
    const brokenRes = extractDocumentText(broken)
    expect(brokenRes.ok).toBe(false)
    expect(brokenRes.error).toContain('Corrupt or invalid')
  })

  it('marks a clamped column gap instead of silently shifting columns', () => {
    const dir = tempDir()
    const path = join(dir, 'gap.xlsx')
    // 96 empty columns between two filled ones exceeds MAX_XLSX_COL_GAP (64).
    writeFileSync(path, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
        + '<row r="1"><c r="A1"><v>1</v></c><c r="CU1"><v>2</v></c></row>'
        + '</sheetData></worksheet>',
        'utf8',
      ),
    }]))
    const res = extractDocumentText(path)
    expect(res.ok).toBe(true)
    expect(res.content).toMatch(/\[\+\d+ cols\]/u)
  })

  it('checkCitations & readCitedSource inspect beyond 1000-line/500-line preview caps and report truncated accurately', () => {
    const ws = tempDir()
    mkdirSync(join(ws, 'sources'), { recursive: true })
    const sheet1Rows = Array.from({ length: 1050 }, (_, i) =>
      `<row r="${String(i + 1)}"><c r="A${String(i + 1)}"><v>${String(i + 1)}</v></c></row>`,
    ).join('')
    const sheet2Rows = '<row r="1"><c r="A1" t="inlineStr"><is><t>SheetTwoTarget</t></is></c></row>'
    writeFileSync(join(ws, 'sources', 'multi-large.xlsx'), buildZip([
      { name: 'xl/worksheets/sheet1.xml', bytes: Buffer.from(`<?xml version="1.0"?><worksheet><sheetData>${sheet1Rows}</sheetData></worksheet>`, 'utf8') },
      { name: 'xl/worksheets/sheet2.xml', bytes: Buffer.from(`<?xml version="1.0"?><worksheet><sheetData>${sheet2Rows}</sheetData></worksheet>`, 'utf8') },
    ]))

    const citOk = checkCitations(ws, [{ target: 'sources/multi-large.xlsx#p2', claim: 'Sheet 2 exists' }])
    expect(citOk.kind).toBe('ok')
    if (citOk.kind === 'ok') expect(citOk.value.problems).toEqual([])

    const citBad = checkCitations(ws, [{ target: 'sources/multi-large.xlsx#p9', claim: 'Missing sheet' }])
    expect(citBad.kind).toBe('ok')
    if (citBad.kind === 'ok') expect(citBad.value.problems.map(p => p.reason)).toEqual(['page-out-of-range'])

    const cited = readCitedSource(ws, 'sources/multi-large.xlsx#p2')
    expect(cited.ok).toBe(true)
    if (cited.ok) {
      expect(cited.truncated).toBe(true)
      expect(cited.content).toContain('[Sheet 2]')
      expect(cited.content).toContain('SheetTwoTarget')
      expect(cited.highlightLines).toBeDefined()
      expect(cited.startLine).toBeGreaterThan(1)
    }

    // Even `#p1` on >500 line doc must report `truncated: true` honestly instead of `false`.
    const citedP1 = readCitedSource(ws, 'sources/multi-large.xlsx#p1')
    expect(citedP1.ok).toBe(true)
    if (citedP1.ok) {
      expect(citedP1.truncated).toBe(true)
      expect(citedP1.highlightLines).toEqual([1, 1])
    }
  })

  it('rejects out-of-bounds XLSX column refs (ZZZZZZ1) without RangeError and bounds sparse wide rows (A1..XFD1)', () => {
    const dir = tempDir()
    const oomPath = join(dir, 'oom.xlsx')
    writeFileSync(oomPath, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from('<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="ZZZZZZ1"><v>1</v></c></row></sheetData></worksheet>', 'utf8'),
    }]))

    const linesRes = extractDocumentLines(oomPath)
    expect(linesRes.ok).toBe(false)
    expect(linesRes.format).toBe('xlsx')
    const textRes = extractDocumentText(oomPath)
    expect(textRes.ok).toBe(false)
    expect(textRes.format).toBe('xlsx')

    // Sparse wide valid OOXML row A1 + XFD1 stays bounded while preserving both values
    const widePath = join(dir, 'wide-xfd.xlsx')
    writeFileSync(widePath, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from(
        '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>alpha</t></is></c><c r="XFD1" t="inlineStr"><is><t>omega</t></is></c></row></sheetData></worksheet>',
        'utf8',
      ),
    }]))
    const wideRes = extractDocumentLines(widePath)
    expect(wideRes.ok).toBe(true)
    if (wideRes.ok) {
      const row = wideRes.lines[1] ?? ''
      expect(row).toContain('alpha')
      expect(row).toContain('omega')
      expect(row.length).toBeLessThan(200)
    }

    // Normal gap A1, empty B1, C1 still preserves `\t\t`
    const normalGapPath = join(dir, 'normal-gap.xlsx')
    writeFileSync(normalGapPath, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from(
        '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"/><c r="C1"><v>3</v></c></row></sheetData></worksheet>',
        'utf8',
      ),
    }]))
    const normalRes = extractDocumentLines(normalGapPath)
    expect(normalRes.ok).toBe(true)
    if (normalRes.ok) expect(normalRes.lines[1]).toBe('1\t\t3')
  })
})
