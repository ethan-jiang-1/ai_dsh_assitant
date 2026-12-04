/**
 * Adversarial limits for `extractDocumentText` (`read_document`):
 * - BUG-149: ZIP / PDF decompression bombs must never inflate past the per-document budget, and one
 *   over-long line must not bypass `maxChars`.
 * - BUG-150: XML character references decode in a single pass (hex included) and out-of-range
 *   references stay literal instead of throwing `RangeError`.
 *
 * Fixtures are hand-built ZIP/PDF byte layouts so the amplification ratios are real, not mocked.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { extractDocumentText } from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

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

  it('BUG-190: ignores self-closing XML tags (<c .../>, <w:t/>, <a:t/>) without swallowing sibling nodes', () => {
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
    expect(xlsxRes.content).toContain('L2: 1')
    expect(xlsxRes.content).toContain('L3: Q3_REVENUE')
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

  it('BUG-253/299/357: extracts PDF TJ & multi-page markers, strips XLSX rPh, decodes inlineStr/t=str, keeps formula columns, and rejects corrupt ZIP', () => {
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
})
