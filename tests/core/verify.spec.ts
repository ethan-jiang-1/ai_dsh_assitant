/**
 * Round-1 S4 regressions: arithmetic-evidence receipt gating (host), DOCX/XLSX parser offset and
 * namespace handling, startLine truncation reporting, inflate budget charging, and signed-number /
 * Chinese-unit number matching (BUG-682, 683, 704, 705).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  documentPrintsNumber,
  extractDocumentText,
} from 'cabinet-core'

const TMP_BASE = join(process.cwd(), 'runtime', 'tmp', 'vitest', 'round1-s4')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})
function tempDir(): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const dir = mkdtempSync(join(TMP_BASE, 's4-'))
  dirs.push(dir)
  return dir
}

interface ZipMember {
  readonly name: string
  readonly bytes: Buffer
  readonly method?: number
}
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
    local.writeUInt32LE(member.bytes.length, 22)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, member.bytes)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(member.bytes.length, 20)
    central.writeUInt32LE(member.bytes.length, 24)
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

function writeDocx(dir: string, xml: string): string {
  const path = join(dir, 'doc-705.docx')
  writeFileSync(path, buildZip([{ name: 'word/document.xml', bytes: Buffer.from(xml, 'utf8') }]))
  return path
}

describe('Round-1 S4 verify and document-reader regressions', () => {
  it('negative money forms no longer match positive values, and loose 亿 rounding is refused', () => {
    expect(documentPrintsNumber('净亏损 -¥500', 500)).toBe(false)
    expect(documentPrintsNumber('Net loss -$500', 500)).toBe(false)
    expect(documentPrintsNumber('净亏损 －500', 500)).toBe(false)
    expect(documentPrintsNumber('净亏损 -¥500', -500)).toBe(true)
    expect(documentPrintsNumber('营收 1 亿', 100_000_049)).toBe(false)
    expect(documentPrintsNumber('营收 1 亿', 100_000_000)).toBe(true)
    expect(documentPrintsNumber('营收 1.2 亿', 120_000_000)).toBe(true)
  })

  it('DOCX tag offsets survive a Turkish İ prefix and namespaced XLSX rows are read', () => {
    const dir = tempDir()
    const docx = writeDocx(dir,
      '<w:document><w:body><w:p><w:t>İstanbul</w:t><w:t>SECOND_TOKEN_705</w:t></w:p></w:body></w:document>')
    const docText = extractDocumentText(docx)
    expect(docText.ok).toBe(true)
    if (docText.ok) expect(docText.content).toContain('İstanbulSECOND_TOKEN_705')

    const xlsx = join(dir, 'ns-705.xlsx')
    writeFileSync(xlsx, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from(
        '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>'
        + '<x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>NAMESPACED_CELL_705</x:t></x:is></x:c></x:row>'
        + '</x:sheetData></x:worksheet>',
        'utf8',
      ),
    }]))
    const xlsxText = extractDocumentText(xlsx)
    expect(xlsxText.ok).toBe(true)
    if (xlsxText.ok) expect(xlsxText.content).toContain('NAMESPACED_CELL_705')
  })

  it('extractDocumentText reports maxChars clipping when startLine > 1', () => {
    const dir = tempDir()
    const path = join(dir, 'long.txt')
    writeFileSync(path, ['short first', 'x'.repeat(2000), 'short third'].join('\n'), 'utf8')
    const clipped = extractDocumentText(path, { startLine: 2, maxChars: 500 })
    expect(clipped.ok).toBe(true)
    if (clipped.ok) expect(clipped.truncated).toBe(true)
    const fits = extractDocumentText(path, { startLine: 2, maxChars: 64_000 })
    expect(fits.ok).toBe(true)
    if (fits.ok) expect(fits.truncated).toBe(false)
  })

  it('a failed inflate charges the whole remaining budget instead of leaving later members reusable', () => {
    const dir = tempDir()
    const bombSheet = Buffer.concat([
      Buffer.from('<worksheet><sheetData><row><c t="inlineStr"><is><t>', 'utf8'),
      Buffer.alloc(21 * 1024 * 1024, 0x41),
      Buffer.from('</t></is></c></row></sheetData></worksheet>', 'utf8'),
    ])
    const sentinelSheet = Buffer.from(
      '<worksheet><sheetData><row><c t="inlineStr"><is><t>SECOND_SHEET_MUST_NOT_INFLATE</t></is></c></row></sheetData></worksheet>',
      'utf8',
    )
    const path = join(dir, 'budget-exhausted.xlsx')
    writeFileSync(path, buildZip([
      { name: 'xl/worksheets/sheet1.xml', bytes: deflateRawSync(bombSheet), method: 8 },
      { name: 'xl/worksheets/sheet2.xml', bytes: deflateRawSync(sentinelSheet), method: 8 },
    ]))
    const result = extractDocumentText(path)
    expect(result.ok).toBe(true)
    expect(result.truncated).toBe(true)
    expect(result.content).not.toContain('SECOND_SHEET_MUST_NOT_INFLATE')
  })
})
