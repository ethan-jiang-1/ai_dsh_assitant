/**
 * Round-4 R4 verify reader regressions (BUG-797, 800, 804).
 *
 * `checkCitations`, `readCitedSource` and the XLSX preview must agree on the same cited source:
 * percent-encoded paths, literal-percent filenames, and the omitted-cells sentinel.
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
  readCitedSource,
} from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'round4-r4-reader-'))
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

describe('Round-4 R4 verify reader', () => {
  it('BUG-797: checkCitations decodes percent-encoded paths exactly like readCitedSource', () => {
    const ws = tempDir()
    mkdirSync(join(ws, 'sources'), { recursive: true })
    writeFileSync(join(ws, 'sources', 'Q3 Budget.csv'), 'a,b\n1,2\n', 'utf8')

    for (const target of ['sources/Q3 Budget.csv', 'sources/Q3%20Budget.csv', 'sources/Q3%20Budget.csv:L2']) {
      const verdict = checkCitations(ws, [{ target, claim: 'x' }])
      expect(verdict.kind, target).toBe('ok')
      if (verdict.kind === 'ok') expect(verdict.value.problems, target).toEqual([])
      expect(readCitedSource(ws, target).ok, target).toBe(true)
    }

    const missing = checkCitations(ws, [{ target: 'sources/Q3%20Missing.csv', claim: 'x' }])
    expect(missing.kind).toBe('ok')
    if (missing.kind === 'ok') expect(missing.value.problems.map(p => p.reason)).toEqual(['missing-local-file'])
  })

  it('BUG-797 matrix: literal, encoded and encoded-traversal citation spellings get one gate verdict', () => {
    const ws = tempDir()
    mkdirSync(join(ws, 'sources'), { recursive: true })
    writeFileSync(join(ws, 'sources', 'Q3 Budget.csv'), 'a,b\n1,2\n', 'utf8')
    writeFileSync(join(ws, '方案.md'), '# 方案\n\n第一行\n', 'utf8')
    writeFileSync(join(ws, '100% 进展.md'), 'line1\nline2\n', 'utf8')

    const accepted = [
      'sources/Q3%20Budget.csv:L2',
      'sources/Q3 Budget.csv:L2',
      'sources/Q3%20Budget.csv#L2',
      '%E6%96%B9%E6%A1%88.md:L2',
      '方案.md:L2',
      '100% 进展.md:L1',
    ]
    for (const target of accepted) {
      const verdict = checkCitations(ws, [{ target, claim: 'x' }])
      expect(verdict.kind, target).toBe('ok')
      if (verdict.kind === 'ok') expect(verdict.value.problems, target).toEqual([])
      expect(readCitedSource(ws, target).ok, target).toBe(true)
    }

    // Encoded traversal stays refused by both gates (decoding must not widen the fence).
    const traversal = checkCitations(ws, [{ target: '..%2Foutside%2Fsecret.txt:L1', claim: 'x' }])
    expect(traversal.kind).toBe('ok')
    if (traversal.kind === 'ok') expect(traversal.value.problems).toHaveLength(1)
    expect(readCitedSource(ws, '..%2Foutside%2Fsecret.txt:L1').ok).toBe(false)
  })

  it('BUG-804: a literal percent filename is readable and checkable while encoded traversal stays refused', () => {
    const ws = tempDir()
    writeFileSync(join(ws, '100% 进展.md'), 'line1\nline2\n', 'utf8')

    const cited = readCitedSource(ws, '100% 进展.md:L1')
    expect(cited.ok).toBe(true)
    if (cited.ok) expect(cited.content).toContain('line1')

    const verdict = checkCitations(ws, [{ target: '100% 进展.md:L1', claim: 'x' }])
    expect(verdict.kind).toBe('ok')
    if (verdict.kind === 'ok') expect(verdict.value.problems).toEqual([])

    // A file whose real name contains an encoded-looking token stays addressable by its literal name.
    writeFileSync(join(ws, 'report%20final.md'), 'literal-name\n', 'utf8')
    expect(readCitedSource(ws, 'report%20final.md:L1').ok).toBe(true)
    const literal = checkCitations(ws, [{ target: 'report%20final.md:L1', claim: 'x' }])
    expect(literal.kind).toBe('ok')
    if (literal.kind === 'ok') expect(literal.value.problems).toEqual([])

    // An invalid escape is a literal filename, not a crash / invalid refusal.
    writeFileSync(join(ws, '50%zz.md'), 'weird\n', 'utf8')
    expect(readCitedSource(ws, '50%zz.md:L1').ok).toBe(true)

    expect(readCitedSource(ws, '..%2Foutside%2Fsecret.txt:L1').ok).toBe(false)
  })

  it('BUG-800: readCitedSource surfaces the xlsx omittedCells sentinel and sets truncated', () => {
    const ws = tempDir()
    mkdirSync(join(ws, 'sources'), { recursive: true })

    // Under budget: nothing omitted, no sentinel.
    const small = join(ws, 'sources', 'small.xlsx')
    writeFileSync(small, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: Buffer.from('<?xml version="1.0"?><worksheet><sheetData><row><c><v>1</v></c></row></sheetData></worksheet>', 'utf8'),
    }]))
    const smallText = extractDocumentText(small)
    expect(smallText.ok).toBe(true)
    if (smallText.ok) {
      expect(smallText.omittedCells).toBeUndefined()
      expect(smallText.content).not.toContain('cells omitted by the document cell budget')
    }
    const smallCited = readCitedSource(ws, 'sources/small.xlsx:L1')
    expect(smallCited.ok).toBe(true)
    if (smallCited.ok) {
      expect(smallCited.truncated).toBe(false)
      expect(smallCited.content).not.toContain('cells omitted by the document cell budget')
    }

    // 26 rows x 16,384 columns = 425,984 cells, past MAX_XLSX_CELLS_PER_DOCUMENT (400,000).
    const row = Array.from({ length: 16_384 }, () => '<c><v>1</v></c>').join('')
    const rows = Array.from({ length: 26 }, () => `<row>${row}</row>`).join('')
    const big = join(ws, 'sources', 'big.xlsx')
    writeFileSync(big, buildZip([{
      name: 'xl/worksheets/sheet1.xml',
      bytes: deflateRawSync(Buffer.from(`<worksheet><sheetData>${rows}</sheetData></worksheet>`, 'utf8')),
      method: 8,
    }]))

    const lines = extractDocumentLines(big)
    expect(lines.ok).toBe(true)
    if (!lines.ok) throw new Error('xlsx extraction failed')
    expect(lines.omittedCells ?? 0).toBeGreaterThan(0)

    const text = extractDocumentText(big)
    expect(text.ok).toBe(true)
    if (text.ok) {
      expect(text.omittedCells).toBe(lines.omittedCells)
      expect(text.truncated).toBe(true)
      expect(text.content.includes('cells omitted by the document cell budget')).toBe(true)
    }

    const cited = readCitedSource(ws, 'sources/big.xlsx:L1')
    expect(cited.ok).toBe(true)
    if (cited.ok) {
      expect(cited.truncated).toBe(true)
      expect(cited.content.includes(`…[+${String(lines.omittedCells)} cells omitted by the document cell budget]`)).toBe(true)
    }
  })
})
