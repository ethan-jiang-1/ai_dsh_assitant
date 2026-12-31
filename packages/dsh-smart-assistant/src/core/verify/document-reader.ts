/**
 * Zero-dependency read-only document extractor (`read_document` pure core).
 *
 * Extracts line-numbered / page-numbered text for Shell-free advisors (`cabinet-external`,
 * `cabinet-sealed`, `cabinet-general`):
 * - Plain text / Markdown / CSV / JSON / YAML / TSV: direct UTF-8 with `L<n>:` numbering.
 * - Office OpenXML (`.docx`, `.xlsx`, `.pptx`): pure-JS ZIP central-directory reader using
 *   Node's built-in `node:zlib` (`inflateRawSync`) + XML text extraction (zero external packages!).
 * - `.pdf`: lightweight text-object extractor (`BT ... ET` / literal string tokens) with page
 *   markers (`[Page N]`), degrading cleanly with metadata if encrypted/scanned.
 *
 * Untrusted input is bounded twice: decompression is charged to a per-document budget so a ZIP or
 * FlateDecode bomb cannot balloon memory, and the numbered output never exceeds `maxChars`
 * (over-long lines are clipped and reported through `truncated`).
 *
 * @module src/core/verify/document-reader
 */
import { extname } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { openFileParentBoundary } from '../safety/fs.ts'
import { describeFailure } from '../safety/result.ts'

export interface DocumentExtractOptions {
  readonly startLine?: number
  readonly maxLines?: number
  readonly maxChars?: number
}

export interface DocumentExtractResult {
  readonly ok: boolean
  readonly path: string
  readonly format: 'text' | 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'unsupported'
  readonly totalLines: number
  readonly truncated: boolean
  /** Non-empty cells dropped by the per-row ceiling; surfaced to the caller, never swallowed (BUG-656). */
  readonly omittedCells?: number
  readonly content: string
  readonly error?: string
}

const MAX_FILE_BYTES = 15 * 1024 * 1024
/** Per-member ceiling for a single decompressed ZIP entry or PDF FlateDecode stream. */
const MAX_INFLATED_ENTRY_BYTES = 20 * 1024 * 1024
/** Ceiling for the sum of every decompressed payload charged while reading one document. */
const MAX_INFLATED_DOCUMENT_BYTES = 20 * 1024 * 1024
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.yml', '.yaml', '.xml', '.html', '.htm', '.log',
])

const BINARY_DOCUMENT_EXTENSIONS = new Set(['.docx', '.xlsx', '.pptx', '.pdf'])

/** Whether an extension corresponds to a structured binary document parsed by `extractDocumentText`. */
export function isBinaryDocumentExtension(ext: string): boolean {
  return BINARY_DOCUMENT_EXTENSIONS.has(ext.toLowerCase())
}

interface ZipEntry {
  readonly name: string
  readonly data: Buffer
}

/**
 * Decompression allowance shared by every ZIP member and PDF stream of one document, so a
 * compressed payload cannot inflate past {@link MAX_INFLATED_DOCUMENT_BYTES}. `exceeded` records
 * that a payload was dropped for hitting the budget; callers surface it as `truncated`.
 */
export interface InflateBudget {
  remaining: number
  exceeded: boolean
}

function createInflateBudget(): InflateBudget {
  return { remaining: MAX_INFLATED_DOCUMENT_BYTES, exceeded: false }
}

/**
 * Inflate one raw-deflate payload and charge it to `budget`. Returns `undefined` when the payload
 * is not valid deflate (silently skipped, as before) or would cross the member/document cap
 * (flagged on the budget). The zip central directory may lie about sizes, so `maxOutputLength`
 * is the authoritative backstop.
 */
export function inflateWithinBudget(
  payload: Buffer,
  budget: InflateBudget,
  options: { readonly chargeOnDecodeError?: boolean } = {},
): Buffer | undefined {
  if (budget.remaining <= 0) {
    budget.exceeded = true
    return undefined
  }
  const limit = Math.min(budget.remaining, MAX_INFLATED_ENTRY_BYTES)
  try {
    const data = inflateRawSync(payload, { maxOutputLength: limit })
    budget.remaining -= data.length
    return data
  } catch (error) {
    if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
      budget.exceeded = true
      budget.remaining = 0
      return undefined
    }
    // BUG-683: zip-entry decode failures still charge the remaining budget to prevent N× retry loops.
    // BUG-919: PDF speculative zlib probes pass `chargeOnDecodeError: false` so one stray `0x78` byte
    // in an uncompressed stream never poisons the entire document's budget.
    if (options.chargeOnDecodeError !== false) budget.remaining = 0
    return undefined
  }
}

/**
 * Minimal pure-JS ZIP reader using `node:zlib` (handles stored & deflate entries). Only members
 * accepted by `accepts` are materialised, so unused media parts are never inflated.
 */
function readZipEntries(
  buf: Buffer,
  accepts: (name: string) => boolean,
  budget: InflateBudget,
): { readonly entries: ZipEntry[]; readonly corrupt: boolean; readonly budgetSkipped: readonly string[] } {
  // Locate End-of-Central-Directory signature (0x06054b50) scanning backwards
  const minOffset = Math.max(0, buf.length - 65557)
  let eocd = -1
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return { entries: [], corrupt: true, budgetSkipped: [] }

  const cdEntries = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (cdEntries > 0 && (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== 0x02014b50)) {
    return { entries: [], corrupt: true, budgetSkipped: [] }
  }
  const entries: ZipEntry[] = []
  const budgetSkipped: string[] = []
  let pos = cdOffset

  for (let i = 0; i < cdEntries && pos + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) return { entries, corrupt: true, budgetSkipped }
    const method = buf.readUInt16LE(pos + 10)
    const compSize = buf.readUInt32LE(pos + 20)
    const declaredSize = buf.readUInt32LE(pos + 24)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    if (!accepts(name)) continue
    if (localHeaderOffset + 30 > buf.length) continue
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const slice = buf.subarray(dataStart, dataStart + compSize)
    let data: Buffer | undefined
    if (method === 0) {
      if (slice.length > budget.remaining) {
        budget.exceeded = true
        budgetSkipped.push(name)
      } else {
        data = slice
        budget.remaining -= slice.length
      }
    } else if (method === 8) {
      // Trust the central directory only as a cheap pre-check; `maxOutputLength` is the real guard.
      if (declaredSize > MAX_INFLATED_ENTRY_BYTES || declaredSize > budget.remaining) {
        budget.exceeded = true
        budgetSkipped.push(name)
        continue
      }
      data = inflateWithinBudget(slice, budget)
      if (data === undefined) budgetSkipped.push(name)
    } else {
      continue
    }
    if (data !== undefined && (data.length > 0 || compSize === 0)) entries.push({ name, data })
  }
  return { entries, corrupt: false, budgetSkipped }
}

const NAMED_XML_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const XML_ENTITY_RE = /&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi

/**
 * True for code points the XML 1.0 `Char` production accepts. Keeps `&#...;` from injecting
 * control characters or lone surrogates, and from throwing `RangeError` on out-of-range values.
 */
function isXmlCharCodePoint(cp: number): boolean {
  if (!Number.isInteger(cp)) return false
  return cp === 0x9 || cp === 0xa || cp === 0xd
    || (cp >= 0x20 && cp <= 0xd7ff)
    || (cp >= 0xe000 && cp <= 0xfffd)
    || (cp >= 0x10000 && cp <= 0x10ffff)
}

/**
 * Decode XML character references in a single pass. One pass is what keeps `&amp;lt;` a literal
 * `&lt;` instead of double-unescaping it to `<`; invalid references are preserved verbatim rather
 * than throwing or emitting non-XML characters.
 */
function decodeXmlEntities(text: string): string {
  return text.replace(XML_ENTITY_RE, (match: string, named: string | undefined, dec: string | undefined, hex: string | undefined) => {
    if (named !== undefined) return NAMED_XML_ENTITIES[named.toLowerCase()] ?? match
    const cp = dec !== undefined ? Number(dec) : Number.parseInt(hex ?? '', 16)
    return isXmlCharCodePoint(cp) ? String.fromCodePoint(cp) : match
  })
}

/**
 * Extract non-self-closing `<tag ...>body</tag>` XML elements linearly (BUG-190).
 * Respects quoted attribute values (including `>` inside quotes) and skips self-closing `<tag .../>`
 * elements so empty cells (`<c r="A1" t="s"/>`) or empty text runs (`<w:t/>`) never swallow
 * sibling nodes.
 */
function extractXmlElements(
  xml: string,
  tagName: string,
  options: { readonly includeSelfClosing?: boolean } = {},
): Array<{ readonly attrs: string; readonly body: string }> {
  const out: Array<{ readonly attrs: string; readonly body: string }> = []
  // BUG-705: never lowercase the whole document to find tag offsets — `İ`.toLowerCase() expands to
  // two code units and every index after it shifts. Use a case-insensitive regex over the ORIGINAL
  // string, and accept an arbitrary namespace prefix for unprefixed local names (e.g. `<x:row>`).
  const namePattern = tagName.includes(':')
    ? tagName
    : `(?:[A-Za-z_][\\w.-]*:)?${tagName}`
  const openRe = new RegExp(`<${namePattern}(?=[\\s/>])`, 'ig')
  const closeRe = new RegExp(`</${namePattern}>`, 'ig')
  let cursor = 0

  while (cursor < xml.length) {
    openRe.lastIndex = cursor
    const open = openRe.exec(xml)
    if (open === null) break
    const afterNameIdx = open.index + open[0].length

    let pos = afterNameIdx
    let quote: string | undefined
    let openEnd = -1
    while (pos < xml.length) {
      const ch = xml[pos]
      if (ch === undefined) break
      if (quote !== undefined) {
        if (ch === quote) quote = undefined
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        openEnd = pos
        break
      }
      pos += 1
    }
    if (openEnd === -1) break

    let lastBeforeGt = openEnd - 1
    while (lastBeforeGt >= afterNameIdx && /\s/.test(xml[lastBeforeGt] ?? '')) {
      lastBeforeGt -= 1
    }
    if (xml[lastBeforeGt] === '/') {
      if (options.includeSelfClosing === true) {
        out.push({ attrs: xml.slice(afterNameIdx, lastBeforeGt), body: '' })
      }
      cursor = openEnd + 1
      continue
    }

    const attrs = xml.slice(afterNameIdx, openEnd)
    closeRe.lastIndex = openEnd + 1
    const close = closeRe.exec(xml)
    if (close === null) {
      // BUG-918: no closing tag exists anywhere to EOF — stopping immediately keeps scanning O(N).
      break
    }
    out.push({ attrs, body: xml.slice(openEnd + 1, close.index) })
    cursor = close.index + close[0].length
  }

  return out
}

interface ZipExtractResult {
  readonly lines: string[]
  readonly corrupt: boolean
  /** Non-empty cells dropped by the per-row ceiling (BUG-656: the caller must report this). */
  readonly omittedCells?: number
  /** Set when a cell reference is outside OOXML's XFD ceiling, reported separately from ZIP damage. */
  readonly columnOverflow?: { readonly ref: string; readonly limit: number }
  /** Fail-closed extraction error (e.g. the shared-strings table exceeded the decompression budget). */
  readonly error?: string
}

/**
 * Cell/paragraph text may embed raw CR/LF (Alt+Enter, `&#10;`). Collapse them into single spaces
 * so one logical row stays one `L<n>:` line and line numbering never drifts.
 */
function foldEmbeddedNewlines(text: string): string {
  return text.replace(/[\r\n]+/gu, ' ')
}

function stripPhoneticRuns(xml: string): string {
  return xml.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/gi, '')
}

function extractDocxLines(buf: Buffer, budget: InflateBudget): ZipExtractResult {
  const zip = readZipEntries(buf, name => name === 'word/document.xml', budget)
  if (zip.corrupt) return { lines: [], corrupt: true }
  const doc = zip.entries.find(e => e.name === 'word/document.xml')
  if (doc === undefined) return { lines: [], corrupt: false }
  const xml = doc.data.toString('utf8')
  const paragraphs = xml.split(/<\/w:p>/i)
  const lines: string[] = []
  for (const para of paragraphs) {
    const runs = extractXmlElements(para, 'w:t').map(el => decodeXmlEntities(el.body))
    const line = foldEmbeddedNewlines(runs.join('')).trim()
    if (line !== '') lines.push(line)
  }
  return { lines, corrupt: false }
}

function extractPptxLines(buf: Buffer, budget: InflateBudget): ZipExtractResult {
  const zip = readZipEntries(buf, name => /^ppt\/slides\/slide\d+\.xml$/i.test(name), budget)
  if (zip.corrupt) return { lines: [], corrupt: true }
  const entries = zip.entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const lines: string[] = []
  entries.forEach((slide, idx) => {
    lines.push(`[Page ${idx + 1}]`)
    const xml = slide.data.toString('utf8')
    const paras = xml.split(/<\/a:p>/i)
    for (const p of paras) {
      const text = foldEmbeddedNewlines(extractXmlElements(p, 'a:t')
        .map(el => decodeXmlEntities(el.body))
        .join(''))
        .trim()
      if (text !== '') lines.push(text)
    }
  })
  return { lines, corrupt: false }
}

const MAX_XLSX_COL_INDEX = 16_383 // OOXML Excel maximum column XFD (16,384 columns, 0-based)
const MAX_XLSX_COL_GAP = 64 // Bound tab-padding across sparse wide rows to prevent memory/output blowup
/**
 * BUG-656: the per-row ceiling is gone (OOXML's 16,384 columns already bound a legal row), so a wide
 * but legal sheet is never silently cut. What remains is a per-DOCUMENT cell budget — reachable by a
 * real workbook — whose omissions are reported rather than swallowed.
 */
const MAX_XLSX_CELLS_PER_DOCUMENT = 400_000

function columnLettersToIndex(letters: string): number {
  if (letters.length === 0 || letters.length > 3) return -1
  let idx = 0
  for (let i = 0; i < letters.length; i += 1) {
    const code = letters.charCodeAt(i)
    if (code < 65 || code > 90) return -1
    idx = idx * 26 + (code - 64)
  }
  const zeroBased = idx - 1
  return zeroBased >= 0 && zeroBased <= MAX_XLSX_COL_INDEX ? zeroBased : -1
}

function extractXlsxLines(buf: Buffer, budget: InflateBudget): ZipExtractResult {
  const zip = readZipEntries(
    buf,
    name => name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(name),
    budget,
  )
  if (zip.corrupt) return { lines: [], corrupt: true }
  const entries = zip.entries
  // A truncated shared-strings table would make `sharedStrings[index]` undefined and leak raw
  // numeric indices as cell values; fail closed instead of emitting wrong data.
  if (zip.budgetSkipped.includes('xl/sharedStrings.xml')) {
    return {
      lines: [],
      corrupt: false,
      error: 'XLSX sharedStrings.xml exceeded the decompression budget; refusing to emit truncated cell values',
    }
  }
  const sharedStringsXml = entries.find(e => e.name === 'xl/sharedStrings.xml')?.data.toString('utf8') ?? ''
  // BUG-368: keep self-closing `<si/>` so subsequent sharedStrings indices never shift left.
  const sharedStrings = extractXmlElements(sharedStringsXml, 'si', { includeSelfClosing: true }).map(si =>
    extractXmlElements(stripPhoneticRuns(si.body), 't').map(t => decodeXmlEntities(t.body)).join(''),
  )
  const sheets = entries
    .filter(e => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const lines: string[] = []
  let omittedCells = 0
  let cellBudget = MAX_XLSX_CELLS_PER_DOCUMENT
  for (const [idx, sheet] of sheets.entries()) {
    lines.push(`[Sheet ${idx + 1}]`)
    const xml = sheet.data.toString('utf8')
    for (const row of extractXmlElements(xml, 'row')) {
      const rowCells = new Map<number, string>()
      let nextSeqIdx = 0
      // BUG-368 + BUG-643: sparse column map bounded to OOXML XFD (16,383) to prevent RangeError/OOM bombs.
      for (const cell of extractXmlElements(row.body, 'c', { includeSelfClosing: true })) {
        const attrs = cell.attrs
        const body = cell.body
        const refMatch = /\br=(?:"([a-z]+)\d+"|'([a-z]+)\d+')/i.exec(attrs)
        const colLetters = (refMatch?.[1] ?? refMatch?.[2])?.toUpperCase()
        const targetIdx = colLetters !== undefined ? columnLettersToIndex(colLetters) : nextSeqIdx
        if (targetIdx < 0 || targetIdx > MAX_XLSX_COL_INDEX) {
          // BUG-656: an out-of-range column is a malformed CELL, not a damaged archive — reporting it
          // as "Corrupt or invalid XLSX ZIP archive" threw away the whole (otherwise readable) book.
          const refMatchRaw = /\br=(?:"([^"]+)"|'([^']+)')/i.exec(attrs)
          return {
            lines: [],
            corrupt: false,
            columnOverflow: { ref: refMatchRaw?.[1] ?? refMatchRaw?.[2] ?? colLetters ?? '(unlabelled)', limit: MAX_XLSX_COL_INDEX + 1 },
          }
        }
        nextSeqIdx = targetIdx + 1
        const isShared = /\bt=(?:"s"|'s')/.test(attrs)
        const vMatch = body === '' ? undefined : extractXmlElements(body, 'v')[0]
        const inlineRuns = body === '' ? [] : extractXmlElements(stripPhoneticRuns(body), 't')
        let val = ''
        if (vMatch !== undefined) {
          const raw = vMatch.body.trim()
          if (isShared) {
            const shared = sharedStrings[Number(raw)]
            if (shared === undefined) {
              // Never leak the shared-string TABLE INDEX as if it were the cell value.
              return {
                lines: [],
                corrupt: false,
                error: 'XLSX shared strings table is missing or truncated; refusing to emit raw string indices as cell values',
              }
            }
            val = shared
          } else {
            val = decodeXmlEntities(raw)
          }
        } else if (inlineRuns.length > 0) {
          val = inlineRuns.map(t => decodeXmlEntities(t.body)).join('')
        }
        val = foldEmbeddedNewlines(val)
        if (val !== '') {
          if (cellBudget > 0) {
            rowCells.set(targetIdx, val)
            cellBudget -= 1
          } else {
            omittedCells += 1
          }
        }
      }
      if (rowCells.size > 0) {
        const sorted = [...rowCells.entries()].sort((a, b) => a[0] - b[0])
        let rowText = ''
        let prevCol = 0
        for (const [i, entry] of sorted.entries()) {
          const [col, val] = entry
          const desiredPad = i === 0 ? col : Math.max(1, col - prevCol)
          const pad = Math.min(desiredPad, MAX_XLSX_COL_GAP)
          // BUG-656: a clamped gap silently mis-aligned columns; mark the elision instead.
          const gapMarker = desiredPad > pad ? `[+${desiredPad - pad} cols]` : ''
          rowText += `${'\t'.repeat(pad)}${gapMarker}${val}`
          prevCol = col
        }
        lines.push(rowText)
      }
    }
  }
  return { lines, corrupt: false, ...(omittedCells > 0 ? { omittedCells } : {}) }
}

function unescapePdfString(raw: string): string {
  return raw.replace(/\\([()\\])/g, '$1').replace(/\\n/g, ' ')
}

function isPdfWhitespace(ch: string | undefined): boolean {
  return ch !== undefined && /\s/u.test(ch)
}

function skipPdfWhitespace(text: string, start: number): number {
  let i = start
  for (;;) {
    while (i < text.length && isPdfWhitespace(text[i])) i += 1
    if (text[i] !== '%') return i
    i = skipPdfComment(text, i)
  }
}

function skipPdfComment(text: string, start: number): number {
  let i = start + 1
  while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i += 1
  if (text[i] === '\r' && text[i + 1] === '\n') return i + 2
  return i < text.length ? i + 1 : i
}

/** Read one balanced PDF literal string without backtracking across the whole block. */
function readPdfLiteral(text: string, start: number): { readonly value: string; readonly end: number } | undefined {
  let depth = 1
  let value = ''
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '\\') {
      value += ch
      const next = text[i + 1]
      if (next !== undefined) {
        value += next
        i += 1
      }
      continue
    }
    if (ch === undefined) break
    if (ch === '(') {
      depth += 1
      value += ch
      continue
    }
    if (ch === ')') {
      depth -= 1
      if (depth === 0) return { value, end: i + 1 }
      value += ch
      continue
    }
    value += ch
  }
  return undefined
}

function readPdfNumber(text: string, start: number): { readonly value: number; readonly end: number } | undefined {
  let i = start
  if (text[i] === '-') i += 1
  const digitsStart = i
  while (i < text.length && text[i] !== undefined && /[0-9]/u.test(text[i] ?? '')) i += 1
  if (i === digitsStart) return undefined
  if (text[i] === '.') {
    const fractionStart = i + 1
    i = fractionStart
    while (i < text.length && text[i] !== undefined && /[0-9]/u.test(text[i] ?? '')) i += 1
    if (i === fractionStart) i = fractionStart - 1
  }
  return { value: Number(text.slice(start, i)), end: i }
}

/** Read a PDF `[...] TJ` text operand in one pass; nested `[` invalidates the operand. */
function readPdfTextArray(text: string, start: number): { readonly value: string; readonly end: number } | undefined {
  let combined = ''
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === undefined) break
    if (ch === '%') {
      i = skipPdfComment(text, i) - 1
      continue
    }
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '[') return undefined
    if (ch === ']') return { value: combined, end: i + 1 }
    if (ch === '(') {
      const literal = readPdfLiteral(text, i)
      if (literal === undefined) return undefined
      combined += unescapePdfString(literal.value)
      i = literal.end - 1
      continue
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const number = readPdfNumber(text, i)
      if (number !== undefined) {
        if (number.value <= -120 && combined !== '' && !combined.endsWith(' ')) combined += ' '
        i = number.end - 1
        continue
      }
    }
  }
  return undefined
}

function extractPdfTextFromBlock(body: string): string[] {
  const out: string[] = []
  let i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === '%') {
      i = skipPdfComment(body, i)
      continue
    }
    if (ch === '[') {
      const array = readPdfTextArray(body, i)
      if (array !== undefined) {
        const after = skipPdfWhitespace(body, array.end)
        if (body.startsWith('TJ', after)) {
          const text = foldEmbeddedNewlines(array.value).trim()
          if (text !== '') out.push(text)
          i = after + 2
          continue
        }
        i = array.end
        continue
      }
      i += 1
      continue
    }
    if (ch === '(') {
      const literal = readPdfLiteral(body, i)
      if (literal === undefined) break
      const after = skipPdfWhitespace(body, literal.end)
      const operatorLength = body.startsWith('Tj', after) ? 2 : body[after] === "'" || body[after] === '"' ? 1 : 0
      if (operatorLength > 0) {
        const text = foldEmbeddedNewlines(unescapePdfString(literal.value)).trim()
        if (text !== '') out.push(text)
        i = after + operatorLength
        continue
      }
      i = literal.end
      continue
    }
    i += 1
  }
  return out
}

function hasValidZlibHeader(rawBuf: Buffer): boolean {
  if (rawBuf.length <= 2) return false
  const b0 = rawBuf[0] ?? 0
  const b1 = rawBuf[1] ?? 0
  return (b0 & 0x0f) === 8 && (b0 >> 4) <= 7 && (b1 & 0x20) === 0 && (b0 * 256 + b1) % 31 === 0
}

function extractPdfLines(buf: Buffer, budget: InflateBudget): string[] {
  const latin = buf.toString('latin1')
  const chunks: string[] = []
  // Relaxed `endstream`: some producers omit the newline before it, so accept both forms.
  const streamRe = /stream\r?\n([\s\S]*?)endstream/g
  const textBlobs: string[] = []
  let sawStreams = false
  for (const m of latin.matchAll(streamRe)) {
    sawStreams = true
    const start = m.index + m[0].indexOf('\n') + 1
    const rawStr = (m[1] ?? '').replace(/\r?\n$/u, '')
    const rawBuf = buf.subarray(start, start + rawStr.length)
    const objMarker = latin.lastIndexOf('obj', m.index)
    const dictStart = objMarker >= 0 && m.index - objMarker <= 1024 ? objMarker : Math.max(0, m.index - 1024)
    const dictSlice = latin.slice(dictStart, m.index)
    const declaresFlate = /\/FlateDecode\b/u.test(dictSlice)
    // BUG-919: only probe zlib when the stream declares /FlateDecode or passes RFC 1950 header check,
    // and never poison the whole document budget on a non-zlib decode error.
    if (hasValidZlibHeader(rawBuf) && (declaresFlate || !/\/Filter\b/u.test(dictSlice))) {
      const inflated = inflateWithinBudget(rawBuf.subarray(2), budget, { chargeOnDecodeError: false })
      if (inflated !== undefined) {
        textBlobs.push(inflated.toString('latin1'))
        continue
      }
    }
    if (rawStr.includes('BT')) {
      textBlobs.push(rawStr)
    }
  }
  if (!sawStreams || textBlobs.length === 0) {
    const outsideStreams = latin.replace(streamRe, '')
    if (outsideStreams.includes('BT')) textBlobs.unshift(outsideStreams)
  }
  let page = 1
  for (const blob of textBlobs) {
    const pageLines: string[] = []
    for (const block of blob.matchAll(/BT([\s\S]*?)ET/g)) {
      const literals = extractPdfTextFromBlock(block[1] ?? '')
      if (literals.length > 0) pageLines.push(literals.join(' '))
    }
    if (pageLines.length > 0) {
      chunks.push(`[Page ${page}]`, ...pageLines)
      page += 1
    }
  }
  return chunks
}

export type DocumentLinesResult =
  | {
    readonly ok: true
    readonly path: string
    readonly format: Exclude<DocumentExtractResult['format'], 'unsupported'>
    readonly lines: readonly string[]
    readonly budgetExceeded: boolean
    /** Non-empty cells dropped by the per-row ceiling; >0 must be surfaced, never silently swallowed. */
    readonly omittedCells?: number
  }
  | {
    readonly ok: false
    readonly path: string
    readonly format: DocumentExtractResult['format']
    readonly error: string
  }

/**
 * Extract all logical lines from a text or supported binary document under `MAX_FILE_BYTES` and
 * the shared 20 MB `InflateBudget`, without truncating at a preview line/char ceiling (BUG-371).
 */
export function extractDocumentLines(canonicalPath: string): DocumentLinesResult {
  const opened = openFileParentBoundary(canonicalPath, 'document path')
  if (opened.kind !== 'ok') {
    return { ok: false, path: canonicalPath, format: 'unsupported', error: `File not found: ${canonicalPath}` }
  }
  const boundary = opened.value.boundary
  const rel = opened.value.rel
  const st = boundary.statEntry(rel)
  if (st.kind !== 'ok') {
    return { ok: false, path: canonicalPath, format: 'unsupported', error: `File not found: ${canonicalPath}` }
  }
  if (st.value.kind !== 'file') {
    return { ok: false, path: canonicalPath, format: 'unsupported', error: `Not a regular file: ${canonicalPath}` }
  }
  if (st.value.size > MAX_FILE_BYTES) {
    return { ok: false, path: canonicalPath, format: 'unsupported', error: `File exceeds ${MAX_FILE_BYTES} byte read_document limit` }
  }

  const ext = extname(canonicalPath).toLowerCase()
  const budget = createInflateBudget()

  if (TEXT_EXTENSIONS.has(ext) || ext === '') {
    try {
      const text = boundary.readText(rel)
      if (text.kind !== 'ok') {
        return {
          ok: false,
          path: canonicalPath,
          format: 'text',
          error: describeFailure(text) ?? `cannot read ${canonicalPath}`,
        }
      }
      return {
        ok: true,
        path: canonicalPath,
        format: 'text',
        lines: text.value.split(/\r?\n/),
        budgetExceeded: false,
      }
    } catch (err) {
      return {
        ok: false,
        path: canonicalPath,
        format: 'text',
        error: `cannot read ${canonicalPath}: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }
  if (ext === '.docx' || ext === '.xlsx' || ext === '.pptx') {
    const format: 'docx' | 'xlsx' | 'pptx' = ext === '.docx' ? 'docx' : ext === '.xlsx' ? 'xlsx' : 'pptx'
    try {
      const bytes = boundary.readBytes(rel)
      if (bytes.kind !== 'ok') throw new Error(describeFailure(bytes) ?? `cannot read ${canonicalPath}`)
      const buf = bytes.value
      const zipRes = ext === '.docx'
        ? extractDocxLines(buf, budget)
        : ext === '.xlsx'
          ? extractXlsxLines(buf, budget)
          : extractPptxLines(buf, budget)
      if (zipRes.corrupt) {
        return { ok: false, path: canonicalPath, format, error: `Corrupt or invalid ${format.toUpperCase()} ZIP archive` }
      }
      if (zipRes.error !== undefined) {
        return { ok: false, path: canonicalPath, format, error: zipRes.error }
      }
      if (zipRes.columnOverflow !== undefined) {
        return {
          ok: false,
          path: canonicalPath,
          format,
          error: `Cell reference "${zipRes.columnOverflow.ref}" is outside the ${format.toUpperCase()} grid `
            + `(maximum ${zipRes.columnOverflow.limit} columns, XFD); the workbook is not corrupt, that cell is.`,
        }
      }
      return {
        ok: true,
        path: canonicalPath,
        format,
        lines: zipRes.lines,
        budgetExceeded: budget.exceeded,
        ...(zipRes.omittedCells !== undefined ? { omittedCells: zipRes.omittedCells } : {}),
      }
    } catch (err) {
      return {
        ok: false,
        path: canonicalPath,
        format,
        error: `Failed to parse ${format.toUpperCase()}: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }
  if (ext === '.pdf') {
    try {
      const bytes = boundary.readBytes(rel)
      if (bytes.kind !== 'ok') throw new Error(describeFailure(bytes) ?? `cannot read ${canonicalPath}`)
      let lines = extractPdfLines(bytes.value, budget)
      if (lines.length === 0 && !budget.exceeded) {
        lines = ['[PDF contains no extractable plain text streams — may be scanned image or encrypted; ask principal to open in right-sidebar preview.]']
      }
      return { ok: true, path: canonicalPath, format: 'pdf', lines, budgetExceeded: budget.exceeded }
    } catch (err) {
      return {
        ok: false,
        path: canonicalPath,
        format: 'pdf',
        error: `Failed to parse PDF: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  }
  return { ok: false, path: canonicalPath, format: 'unsupported', error: `Unsupported document extension "${ext}"` }
}

/** Format a bounded `L<n>:` window from extracted document lines. */
export function formatDocumentLineWindow(
  rawLines: readonly string[],
  options: {
    readonly startLine?: number
    readonly maxLines: number
    readonly maxChars: number
    readonly budgetExceeded?: boolean
    /** Non-empty cells dropped by the extractor ceiling; surfaced as a trailing sentinel (BUG-656). */
    readonly omittedCells?: number
  },
): { readonly content: string; readonly truncated: boolean; readonly clipped: boolean } {
  const startLine = Math.max(1, options.startLine ?? 1)
  const slice = rawLines.slice(startLine - 1, startLine - 1 + options.maxLines)
  const numbered: string[] = []
  let chars = 0
  let truncated = (options.budgetExceeded ?? false) || startLine > 1 || startLine - 1 + slice.length < rawLines.length
  let clipped = false

  const omittedCells = options.omittedCells ?? 0
  const omittedSentinel = omittedCells > 0
    ? `…[+${omittedCells} cells omitted by the document cell budget]`
    : undefined
  // BUG-1084: reserve room for the trailing sentinel before the content loop, so appending it
  // can never push the numbered window past `maxChars`.
  const sentinelLength = omittedSentinel === undefined ? 0 : omittedSentinel.length
  const reserveForSentinel = omittedSentinel !== undefined && options.maxChars - (sentinelLength + 1) >= 0
  const contentBudget = reserveForSentinel ? options.maxChars - sentinelLength - 1 : options.maxChars

  for (let i = 0; i < slice.length; i += 1) {
    const prefix = `L${startLine + i}: `
    const text = slice[i] ?? ''
    // One reserved char per line keeps the joined content within `contentBudget` including newlines.
    const room = contentBudget - chars - 1 - prefix.length
    if (text.length <= room) {
      numbered.push(prefix + text)
      chars += prefix.length + text.length + 1
      continue
    }
    // A line that overflows the remaining budget is clipped where it stops fitting, then we stop;
    // this is what stops one minified line from returning megabytes of text.
    if (room > 0) numbered.push(prefix + text.slice(0, room))
    truncated = true
    clipped = true
    break
  }

  if (omittedSentinel !== undefined) {
    // Honesty marker: the row content is incomplete and the caller must not present it as the whole.
    truncated = true
    clipped = true
    if (reserveForSentinel) {
      numbered.push(omittedSentinel)
    } else {
      // The full sentinel cannot fit inside this tiny budget: use a shorter marker only if it fits.
      const base = numbered.join('\n')
      const separator = base === '' ? 0 : 1
      const room = options.maxChars - base.length - separator
      for (const candidate of [`…[+${omittedCells} cells omitted]`, `…[+${omittedCells} cells]`, '…']) {
        if (candidate.length <= room) {
          numbered.push(candidate)
          break
        }
      }
    }
  }
  return { content: numbered.join('\n'), truncated, clipped }
}

/**
 * Pure read-only document extractor returning `L<n>:` numbered lines bounded by `startLine`,
 * `maxLines`, and `maxChars`. Caller MUST have already passed `checkHardGuardSync`!
 */
export function extractDocumentText(canonicalPath: string, options: DocumentExtractOptions = {}): DocumentExtractResult {
  const extracted = extractDocumentLines(canonicalPath)
  if (!extracted.ok) {
    return { ok: false, path: extracted.path, format: extracted.format, totalLines: 0, truncated: false, content: '', error: extracted.error }
  }
  const startLine = Math.max(1, options.startLine ?? 1)
  const maxLines = Math.min(Math.max(options.maxLines ?? 200, 1), 1000)
  const maxChars = Math.min(Math.max(options.maxChars ?? 24_000, 500), 64_000)
  // For `extractDocumentText`, `startLine > 1` alone doesn't count as trailing truncation unless lines remain or budget exceeded.
  const slice = extracted.lines.slice(startLine - 1, startLine - 1 + maxLines)
  const formatted = formatDocumentLineWindow(extracted.lines, {
    startLine,
    maxLines,
    maxChars,
    budgetExceeded: extracted.budgetExceeded,
    ...(extracted.omittedCells !== undefined ? { omittedCells: extracted.omittedCells } : {}),
  })
  // BUG-705: when `startLine > 1`, `formatted.truncated` is unconditionally true (the window starts
  // mid-document). Do not let that hide real maxChars clipping inside this window.
  const trailingTruncated = extracted.budgetExceeded
    || startLine - 1 + slice.length < extracted.lines.length
    || formatted.clipped
    || formatted.content.split('\n').length < slice.length
  return {
    ok: true,
    path: canonicalPath,
    format: extracted.format,
    totalLines: extracted.lines.length,
    truncated: trailingTruncated || (extracted.omittedCells ?? 0) > 0,
    ...(extracted.omittedCells !== undefined ? { omittedCells: extracted.omittedCells } : {}),
    content: formatted.content,
  }
}
