/**
 * Wave 4 T10/T11 core regressions:
 * - F4=A single trust source: only an intact host receipt grants `host-recomputed`; a seat-written
 *   verification.json is always `seat-declared`, and a stale receipt fails closed with a reason.
 * - Financial units/ratio tolerance: `%`/`‰`/`bp`/`bps`, non-multiplier Chinese unit whitelist,
 *   bounded month/day date tokens, and one shared zero/sign-safe tolerance.
 * - Multi-file receipts (`relDir::fileName`, legacy `relDir` read) and referenced-source drift.
 * - Document reader: unreadable text returns an error (no throw), embedded newlines fold, and an
 *   over-budget sharedStrings table fails closed instead of leaking string indices.
 */
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkArithmetic,
  extractDocumentNumbers,
  extractDocumentText,
  numbersMatchWithinTolerance,
  readCitedSource,
} from 'cabinet-core'
import { recordHostVerificationReceipt } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { parseDeliverableVerification } from '../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts'

const roots: string[] = []
afterEach(() => {
  for (const dir of roots.splice(0)) {
    try { chmodSync(join(dir, 'unreadable.csv'), 0o600) } catch { /* best effort */ }
    rmSync(dir, { recursive: true, force: true })
  }
})

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wave4-core-'))
  roots.push(dir)
  return dir
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

interface ZipMember {
  readonly name: string
  readonly bytes: Buffer
  readonly method?: number
  readonly declaredSize?: number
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

function deflatedMember(name: string, text: string | Buffer): ZipMember {
  const bytes = typeof text === 'string' ? Buffer.from(text, 'utf8') : text
  return { name, bytes: deflateRawSync(bytes), method: 8, declaredSize: bytes.length }
}

describe('Wave 4 financial units and shared tolerance (B4-P1-1)', () => {
  it('normalizes %, per-mille, and basis points exactly like the arithmetic gate', () => {
    // Declared decimal value matches the ratio printed in the document.
    expect(extractDocumentNumbers('毛利率 12.5%')).toEqual([0.125])
    expect(extractDocumentNumbers('占比 3‰')).toEqual([0.003])
    expect(extractDocumentNumbers('利差 50bps')).toEqual([0.005])
    expect(extractDocumentNumbers('利差 50 bp')).toEqual([0.005])
    // A 100x/10,000x wrong declaration no longer passes.
    expect(extractDocumentNumbers('毛利率 12.5%')).not.toContain(12.5)
    expect(extractDocumentNumbers('利差 50bps')).not.toContain(50)
    const ok = checkArithmetic([{ label: '毛利率', value: 0.125, script: '0.1+0.025' }])
    expect(ok.kind === 'ok' && ok.value.problems).toEqual([])
    expect(checkArithmetic([{ label: '毛利率', value: 12.5, script: '10+2.5' }]).kind).toBe('ok')
    const wrong = checkArithmetic([{ label: '毛利率', value: 12.5, script: '100*0.01' }])
    expect(wrong.kind === 'ok' && wrong.value.problems.map(p => p.reason)).toEqual(['expression-mismatch'])
  })

  it('keeps non-multiplier Chinese compound units instead of dropping the mantissa', () => {
    for (const [text, expected] of [
      ['20 百分点', 20],
      ['3.5 千克', 3.5],
      ['500 千瓦', 500],
      ['2 千伏', 2],
      ['4 千赫', 4],
      ['6 千焦', 6],
      ['7 千卡', 7],
      ['8 千字节', 8],
      ['9 兆瓦', 9],
      ['10 兆赫', 10],
      ['11 兆字节', 11],
      ['3 千米', 3],
    ] as const) {
      expect(extractDocumentNumbers(text), text).toEqual([expected])
    }
    // Actual multipliers still scale.
    expect(extractDocumentNumbers('营收 1.5 万')).toEqual([15_000])
    expect(extractDocumentNumbers('营收 2 亿')).toEqual([200_000_000])
    expect(extractDocumentNumbers('$5k')).toEqual([])
  })

  it('bounds month 1..12 and day 1..31 so terms like 60日 / 18月 stay numeric evidence', () => {
    expect(extractDocumentNumbers('账期：60日')).toEqual([60])
    expect(extractDocumentNumbers('租期：18月')).toEqual([18])
    expect(extractDocumentNumbers('截至 2026年12月3日')).toEqual([])
    expect(extractDocumentNumbers('截至 2026年12月')).toEqual([])
    expect(extractDocumentNumbers('2026/12/03')).toEqual([])
  })

  it('shares one zero/sign-safe tolerance between the arithmetic gate and number cross-check', () => {
    expect(numbersMatchWithinTolerance(0, 1e-21)).toBe(false)
    expect(numbersMatchWithinTolerance(-1e-10, 1e-10)).toBe(false)
    expect(numbersMatchWithinTolerance(1, 1 + 5e-10)).toBe(true)
    // Old floored 1e-9 tolerance let a tiny non-zero expression "verify" a declared 0.
    const zeroMismatch = checkArithmetic([{ label: 'z', value: 0, script: '0.000000001' }])
    expect(zeroMismatch.kind === 'ok' && zeroMismatch.value.problems.map(p => p.reason)).toEqual(['expression-mismatch'])
    // Sign isolation: a negative declaration is not satisfied by the positive expression result.
    const signMismatch = checkArithmetic([{ label: 'neg', value: -0.0000000001, script: '0.0000000001' }])
    expect(signMismatch.kind === 'ok' && signMismatch.value.problems.map(p => p.reason)).toEqual(['expression-mismatch'])
  })
})

describe('Wave 4 F4=A single trust source + stale receipts (B4-P0-1)', () => {
  function bundle(root: string): { dataDir: string; deskDir: string; dirRel: string; dir: string } {
    const dataDir = join(root, 'cabinet')
    const deskDir = join(root, 'desk')
    const dirRel = 'deliverables/trust'
    const dir = join(deskDir, dirRel)
    mkdirSync(dir, { recursive: true })
    return { dataDir, deskDir, dirRel, dir }
  }

  it('never promotes a seat-written verification.json even when its arithmetic recomputes', () => {
    const root = tempRoot()
    const { dataDir, deskDir, dirRel, dir } = bundle(root)
    const markdown = '# 报告\n\n营收 1,300 万。\n'
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')
    writeFileSync(join(dir, 'verification.json'), JSON.stringify({
      summary: '1/1 算术核验通过',
      arithmetic: { figures: [{ label: '营收', value: 13_000_000, script: '10000000+3000000' }] },
    }), 'utf8')
    const parsed = parseDeliverableVerification(
      dataDir, deskDir, dirRel, ['README.md', 'verification.json'], markdown, undefined, 'README.md',
    )
    expect(parsed?.trust).toBe('seat-declared')
    expect(parsed?.rows.every(row => row.ok === undefined)).toBe(true)
    expect(parsed?.trustReason).toContain('verify_deliverable')
    expect(parsed?.receiptStale).toBeUndefined()
  })

  it('invalidates a stale host receipt and never lets verification.json mask the tampering', () => {
    const root = tempRoot()
    const { dataDir, deskDir, dirRel, dir } = bundle(root)
    const original = '# 报告\n\n营收 1,300 万。\n'
    const tampered = '# 报告\n\n营收 9,999 万。\n'
    writeFileSync(join(dir, 'README.md'), original, 'utf8')
    writeFileSync(join(dir, 'verification.json'), JSON.stringify({
      arithmetic: { figures: [{ label: '营收', value: 13_000_000, script: '10000000+3000000' }] },
    }), 'utf8')
    recordHostVerificationReceipt(dataDir, deskDir, join(dir, 'README.md'), {
      documentText: original,
      seatId: 'chief',
      header: '1/1 算术核验通过',
      rows: [{ label: '营收', value: '13,000,000', ok: true }],
    })
    const fresh = parseDeliverableVerification(
      dataDir, deskDir, dirRel, ['README.md', 'verification.json'], original, undefined, 'README.md',
    )
    expect(fresh?.trust).toBe('host-recomputed')

    writeFileSync(join(dir, 'README.md'), tampered, 'utf8')
    const stale = parseDeliverableVerification(
      dataDir, deskDir, dirRel, ['README.md', 'verification.json'], tampered, undefined, 'README.md',
    )
    expect(stale?.trust).toBe('seat-declared')
    expect(stale?.receiptStale).toBe(true)
    expect(stale?.trustReason).toBe('正文已变动，原宿主核验回执已失效')
    expect(stale?.rows.every(row => row.ok === undefined)).toBe(true)
  })

  it('keeps per-file receipts side by side and invalidates only the edited file', () => {
    const root = tempRoot()
    const { dataDir, deskDir, dirRel, dir } = bundle(root)
    const readme = '# README\n\n营收 1,300 万。\n'
    const appendix = '# 附录\n\n成本 800 万。\n'
    writeFileSync(join(dir, 'README.md'), readme, 'utf8')
    writeFileSync(join(dir, 'appendix.md'), appendix, 'utf8')
    recordHostVerificationReceipt(dataDir, deskDir, join(dir, 'README.md'), {
      documentText: readme,
      seatId: 'chief',
      header: '1/1 算术核验通过',
      rows: [{ label: '营收', value: '13,000,000', ok: true }],
    })
    recordHostVerificationReceipt(dataDir, deskDir, join(dir, 'appendix.md'), {
      documentText: appendix,
      seatId: 'chief',
      header: '1/1 算术核验通过',
      rows: [{ label: '成本', value: '8,000,000', ok: true }],
    })
    const ledger = JSON.parse(readFileSync(join(dataDir, 'shared', 'verification-receipts.json'), 'utf8')) as Record<string, unknown>
    expect(Object.keys(ledger).sort()).toEqual([
      'deliverables/trust::README.md',
      'deliverables/trust::appendix.md',
    ])

    const files = ['README.md', 'appendix.md']
    expect(parseDeliverableVerification(dataDir, deskDir, dirRel, files, readme, undefined, 'README.md')?.trust).toBe('host-recomputed')
    expect(parseDeliverableVerification(dataDir, deskDir, dirRel, files, appendix, undefined, 'appendix.md')?.trust).toBe('host-recomputed')

    // Editing README.md invalidates only README's receipt; appendix stays verified.
    const edited = `${readme}\n补记。\n`
    writeFileSync(join(dir, 'README.md'), edited, 'utf8')
    const staleReadme = parseDeliverableVerification(dataDir, deskDir, dirRel, files, edited, undefined, 'README.md')
    expect(staleReadme?.trust).toBe('seat-declared')
    expect(staleReadme?.receiptStale).toBe(true)
    expect(parseDeliverableVerification(dataDir, deskDir, dirRel, files, appendix, undefined, 'appendix.md')?.trust).toBe('host-recomputed')
  })

  it('invalidates a receipt when a referenced source file is modified or removed', () => {
    const root = tempRoot()
    const { dataDir, deskDir, dirRel, dir } = bundle(root)
    const sourceDir = join(deskDir, 'sources')
    mkdirSync(sourceDir, { recursive: true })
    const sourcePath = join(sourceDir, 'q3.csv')
    const sourceText = 'metric,value\nrev,1300\n'
    writeFileSync(sourcePath, sourceText, 'utf8')
    const markdown = '# 报告\n\n营收 1,300 万（见 `sources/q3.csv:L2`）。\n'
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')
    recordHostVerificationReceipt(dataDir, deskDir, join(dir, 'README.md'), {
      documentText: markdown,
      seatId: 'chief',
      header: '1/1 算术核验通过',
      rows: [{ label: '营收', value: '13,000,000', ok: true }],
      sourceFingerprints: [{ path: 'sources/q3.csv', sha256: sha256(sourceText) }],
    })
    const fresh = parseDeliverableVerification(dataDir, deskDir, dirRel, ['README.md'], markdown, undefined, 'README.md')
    expect(fresh?.trust).toBe('host-recomputed')

    writeFileSync(sourcePath, 'metric,value\nrev,9999\n', 'utf8')
    const drifted = parseDeliverableVerification(dataDir, deskDir, dirRel, ['README.md'], markdown, undefined, 'README.md')
    expect(drifted?.trust).toBe('seat-declared')
    expect(drifted?.receiptStale).toBe(true)
    expect(drifted?.trustReason).toBe('底层引用数据源已变动')

    rmSync(sourcePath)
    const missing = parseDeliverableVerification(dataDir, deskDir, dirRel, ['README.md'], markdown, undefined, 'README.md')
    expect(missing?.trust).toBe('seat-declared')
    expect(missing?.receiptStale).toBe(true)
    expect(missing?.trustReason).toBe('底层引用数据源已变动')
  })
})

describe('Wave 4 document reader hardening (B4-P1-3)', () => {
  it('turns an unreadable text file into an error envelope instead of throwing', () => {
    const root = tempRoot()
    const path = join(root, 'unreadable.csv')
    writeFileSync(path, 'a,b\n1,2\n', 'utf8')
    chmodSync(path, 0o000)
    let result: ReturnType<typeof extractDocumentText> | undefined
    expect(() => { result = extractDocumentText(path) }).not.toThrow()
    // Root/ACL environments may still read the file; only assert the fail-closed shape when denied.
    if (result !== undefined && !result.ok) {
      expect(result.error).toBeTruthy()
      expect(result.content).toBe('')
    } else {
      expect(result?.ok).toBe(true)
    }
  })

  it('folds embedded newlines in Excel shared strings so logical rows stay 1:1', () => {
    const root = tempRoot()
    const shared = '<sst><si><t>Line1&#10;Line2</t></si><si><t>B</t></si></sst>'
    const sheet = '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c></row><row><c r="A2" t="s"><v>1</v></c></row></sheetData></worksheet>'
    const zip = buildZip([
      deflatedMember('xl/sharedStrings.xml', shared),
      deflatedMember('xl/worksheets/sheet1.xml', sheet),
    ])
    const path = join(root, 'fold.xlsx')
    writeFileSync(path, zip)
    const result = extractDocumentText(path)
    expect(result.ok).toBe(true)
    expect(result.totalLines).toBe(3)
    expect(result.content).toBe('L1: [Sheet 1]\nL2: Line1 Line2\nL3: B')
  })

  it('folds embedded newlines in DOCX paragraphs, PPTX slides, and PDF literals', () => {
    const root = tempRoot()
    const docx = buildZip([deflatedMember(
      'word/document.xml',
      '<w:document><w:body><w:p><w:r><w:t>First</w:t></w:r><w:r><w:t>A&#10;B</w:t></w:r></w:p><w:p><w:t>Second</w:t></w:p></w:body></w:document>',
    )])
    const docxPath = join(root, 'fold.docx')
    writeFileSync(docxPath, docx)
    expect(extractDocumentText(docxPath).content).toBe('L1: FirstA B\nL2: Second')

    const pptx = buildZip([deflatedMember(
      'ppt/slides/slide1.xml',
      '<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Slide</a:t></a:r><a:r><a:t>X&#10;Y</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    )])
    const pptxPath = join(root, 'fold.pptx')
    writeFileSync(pptxPath, pptx)
    expect(extractDocumentText(pptxPath).content).toBe('L1: [Page 1]\nL2: SlideX Y')

    const pdfPath = join(root, 'fold.pdf')
    writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT (Line1\nLine2) Tj ET\nendstream\nendobj\n%%EOF\n', 'latin1')
    const pdf = extractDocumentText(pdfPath)
    expect(pdf.ok).toBe(true)
    // Raw newline inside a PDF literal collapses to one logical line.
    expect(pdf.content).toBe('L1: [Page 1]\nL2: Line1 Line2')
  })

  it('fails closed when sharedStrings.xml exceeds the decompression budget (never emits indices)', () => {
    const root = tempRoot()
    const hugeStrings = Buffer.concat([
      Buffer.from('<sst><si><t>'),
      Buffer.alloc(21 * 1024 * 1024, 0x41),
      Buffer.from('</t></si></sst>'),
    ])
    const sheet = '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>42</v></c></row></sheetData></worksheet>'
    const zip = buildZip([
      { name: 'xl/sharedStrings.xml', bytes: deflateRawSync(hugeStrings), method: 8, declaredSize: hugeStrings.length },
      deflatedMember('xl/worksheets/sheet1.xml', sheet),
    ])
    const path = join(root, 'bomb.xlsx')
    writeFileSync(path, zip)
    const result = extractDocumentText(path)
    expect(result.ok).toBe(false)
    expect(result.error ?? '').toContain('sharedStrings')
    expect(result.content).toBe('')
  })
})

describe('Wave 4 P2 document reader windows + relaxed PDF endstream', () => {
  it('windows a >262KB text source around the cited line instead of truncating past it', () => {
    const root = tempRoot()
    const lines = Array.from({ length: 5000 }, (_, i) => `line ${String(i + 1)} ${'x'.repeat(60)}`)
    lines[4499] = 'line 4500 NEEDLE_AT_4500'
    writeFileSync(join(root, 'big.txt'), lines.join('\n'), 'utf8')
    const read = readCitedSource(root, 'big.txt:L4500')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.content).toContain('NEEDLE_AT_4500')
    expect(read.content.length).toBeLessThanOrEqual(262_144)
    expect(read.truncated).toBe(true)
    expect(read.startLine).toBeDefined()
    expect(read.startLine).toBeGreaterThan(1)
    expect(read.highlightLines).toEqual([4500, 4500])
    // The window starts near the citation, so the head of the file is not what gets shown.
    expect(read.content).not.toContain('line 1 ')
  })

  it('extracts a PDF literal even when endstream is not preceded by a newline', () => {
    const root = tempRoot()
    const pdfPath = join(root, 'relaxed.pdf')
    writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT (RELAXED-EVIDENCE) Tj ETendstream\nendobj\n%%EOF\n', 'latin1')
    const result = extractDocumentText(pdfPath)
    expect(result.ok).toBe(true)
    expect(result.content).toContain('RELAXED-EVIDENCE')
  })
})
