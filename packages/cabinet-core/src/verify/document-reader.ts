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
 * @module cabinet-core/verify/document-reader
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { inflateRawSync } from 'node:zlib'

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

interface ZipEntry {
  readonly name: string
  readonly data: Buffer
}

/**
 * Decompression allowance shared by every ZIP member and PDF stream of one document, so a
 * compressed payload cannot inflate past {@link MAX_INFLATED_DOCUMENT_BYTES}. `exceeded` records
 * that a payload was dropped for hitting the budget; callers surface it as `truncated`.
 */
interface InflateBudget {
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
function inflateWithinBudget(payload: Buffer, budget: InflateBudget): Buffer | undefined {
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
    if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') budget.exceeded = true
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
): ZipEntry[] {
  // Locate End-of-Central-Directory signature (0x06054b50) scanning backwards
  const minOffset = Math.max(0, buf.length - 65557)
  let eocd = -1
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return []

  const cdEntries = buf.readUInt16LE(eocd + 10)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  const entries: ZipEntry[] = []
  let pos = cdOffset

  for (let i = 0; i < cdEntries && pos + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break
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
      } else {
        data = slice
        budget.remaining -= slice.length
      }
    } else if (method === 8) {
      // Trust the central directory only as a cheap pre-check; `maxOutputLength` is the real guard.
      if (declaredSize > MAX_INFLATED_ENTRY_BYTES || declaredSize > budget.remaining) {
        budget.exceeded = true
        continue
      }
      data = inflateWithinBudget(slice, budget)
    } else {
      continue
    }
    if (data !== undefined && (data.length > 0 || compSize === 0)) entries.push({ name, data })
  }
  return entries
}

const NAMED_XML_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const XML_ENTITY_RE = /&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/gi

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
function extractXmlElements(xml: string, tagName: string): Array<{ readonly attrs: string; readonly body: string }> {
  const out: Array<{ readonly attrs: string; readonly body: string }> = []
  const openPrefix = `<${tagName}`
  const closeTag = `</${tagName}>`
  const lowerXml = xml.toLowerCase()
  const lowerOpen = openPrefix.toLowerCase()
  const lowerClose = closeTag.toLowerCase()
  let cursor = 0

  while (cursor < xml.length) {
    const start = lowerXml.indexOf(lowerOpen, cursor)
    if (start === -1) break
    const afterNameIdx = start + openPrefix.length
    const boundary = xml[afterNameIdx]
    if (boundary !== '>' && boundary !== '/' && boundary !== undefined && !/\s/.test(boundary)) {
      cursor = afterNameIdx
      continue
    }

    let pos = afterNameIdx
    let quote: string | undefined
    let openEnd = -1
    while (pos < xml.length) {
      const ch = xml[pos]!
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
    while (lastBeforeGt >= afterNameIdx && /\s/.test(xml[lastBeforeGt]!)) {
      lastBeforeGt -= 1
    }
    if (xml[lastBeforeGt] === '/') {
      cursor = openEnd + 1
      continue
    }

    const attrs = xml.slice(afterNameIdx, openEnd)
    const closeStart = lowerXml.indexOf(lowerClose, openEnd + 1)
    if (closeStart === -1) {
      cursor = openEnd + 1
      continue
    }
    out.push({ attrs, body: xml.slice(openEnd + 1, closeStart) })
    cursor = closeStart + closeTag.length
  }

  return out
}

function extractDocxLines(buf: Buffer, budget: InflateBudget): string[] {
  const doc = readZipEntries(buf, name => name === 'word/document.xml', budget)
    .find(e => e.name === 'word/document.xml')
  if (doc === undefined) return []
  const xml = doc.data.toString('utf8')
  const paragraphs = xml.split(/<\/w:p>/i)
  const lines: string[] = []
  for (const para of paragraphs) {
    const runs = extractXmlElements(para, 'w:t').map(el => decodeXmlEntities(el.body))
    const line = runs.join('').trim()
    if (line !== '') lines.push(line)
  }
  return lines
}

function extractPptxLines(buf: Buffer, budget: InflateBudget): string[] {
  const entries = readZipEntries(buf, name => /^ppt\/slides\/slide\d+\.xml$/i.test(name), budget)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const lines: string[] = []
  entries.forEach((slide, idx) => {
    lines.push(`[Page ${idx + 1}]`)
    const xml = slide.data.toString('utf8')
    const paras = xml.split(/<\/a:p>/i)
    for (const p of paras) {
      const text = extractXmlElements(p, 'a:t')
        .map(el => decodeXmlEntities(el.body))
        .join('')
        .trim()
      if (text !== '') lines.push(text)
    }
  })
  return lines
}

function extractXlsxLines(buf: Buffer, budget: InflateBudget): string[] {
  const entries = readZipEntries(
    buf,
    name => name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(name),
    budget,
  )
  const sharedStringsXml = entries.find(e => e.name === 'xl/sharedStrings.xml')?.data.toString('utf8') ?? ''
  const sharedStrings = extractXmlElements(sharedStringsXml, 'si').map(si =>
    extractXmlElements(si.body, 't').map(t => decodeXmlEntities(t.body)).join(''),
  )
  const sheets = entries
    .filter(e => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const lines: string[] = []
  sheets.forEach((sheet, idx) => {
    lines.push(`[Sheet ${idx + 1}]`)
    const xml = sheet.data.toString('utf8')
    for (const row of extractXmlElements(xml, 'row')) {
      const cells: string[] = []
      for (const cell of extractXmlElements(row.body, 'c')) {
        const attrs = cell.attrs
        const body = cell.body
        const isShared = /\bt=(?:"s"|'s')/.test(attrs)
        const vMatch = extractXmlElements(body, 'v')[0]
        const inlineMatch = extractXmlElements(body, 't')[0]
        if (vMatch !== undefined) {
          const raw = vMatch.body.trim()
          cells.push(isShared ? (sharedStrings[Number(raw)] ?? raw) : raw)
        } else if (inlineMatch !== undefined) {
          cells.push(decodeXmlEntities(inlineMatch.body))
        }
      }
      if (cells.length > 0) lines.push(cells.join('\t'))
    }
  })
  return lines
}

function extractPdfLines(buf: Buffer, budget: InflateBudget): string[] {
  const latin = buf.toString('latin1')
  const chunks: string[] = []
  // Decompress FlateDecode streams when present, and also scan raw uncompressed BT..ET blocks
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  const textBlobs: string[] = [latin]
  for (const m of latin.matchAll(streamRe)) {
    const start = (m.index ?? 0) + m[0].indexOf('\n') + 1
    const rawStr = m[1] ?? ''
    const rawBuf = buf.subarray(start, start + rawStr.length)
    // Standard zlib stream starts with 0x78
    if (rawBuf.length > 2 && rawBuf[0] === 0x78) {
      const inflated = inflateWithinBudget(rawBuf.subarray(2), budget)
      if (inflated !== undefined) textBlobs.push(inflated.toString('latin1'))
    }
  }
  let page = 1
  for (const blob of textBlobs) {
    for (const block of blob.matchAll(/BT([\s\S]*?)ET/g)) {
      const body = block[1] ?? ''
      const literals = [...body.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g)]
        .map(m => (m[1] ?? '').replace(/\\([()\\])/g, '$1').replace(/\\n/g, ' ').trim())
        .filter(Boolean)
      if (literals.length > 0) {
        if (chunks.length === 0) chunks.push(`[Page ${page}]`)
        chunks.push(literals.join(' '))
      }
    }
    page += 1
  }
  return chunks
}

/**
 * Pure read-only document extractor returning `L<n>:` numbered lines bounded by `startLine`,
 * `maxLines`, and `maxChars`. Caller MUST have already passed `checkHardGuardSync`!
 */
export function extractDocumentText(canonicalPath: string, options: DocumentExtractOptions = {}): DocumentExtractResult {
  if (!existsSync(canonicalPath)) {
    return { ok: false, path: canonicalPath, format: 'unsupported', totalLines: 0, truncated: false, content: '', error: `File not found: ${canonicalPath}` }
  }
  const st = statSync(canonicalPath)
  if (!st.isFile()) {
    return { ok: false, path: canonicalPath, format: 'unsupported', totalLines: 0, truncated: false, content: '', error: `Not a regular file: ${canonicalPath}` }
  }
  if (st.size > MAX_FILE_BYTES) {
    return { ok: false, path: canonicalPath, format: 'unsupported', totalLines: 0, truncated: false, content: '', error: `File exceeds ${MAX_FILE_BYTES} byte read_document limit` }
  }

  const ext = extname(canonicalPath).toLowerCase()
  let format: DocumentExtractResult['format'] = 'unsupported'
  let rawLines: string[] = []
  const budget = createInflateBudget()

  if (TEXT_EXTENSIONS.has(ext) || ext === '') {
    format = 'text'
    rawLines = readFileSync(canonicalPath, 'utf8').split(/\r?\n/)
  } else if (ext === '.docx') {
    format = 'docx'
    rawLines = extractDocxLines(readFileSync(canonicalPath), budget)
  } else if (ext === '.xlsx') {
    format = 'xlsx'
    rawLines = extractXlsxLines(readFileSync(canonicalPath), budget)
  } else if (ext === '.pptx') {
    format = 'pptx'
    rawLines = extractPptxLines(readFileSync(canonicalPath), budget)
  } else if (ext === '.pdf') {
    format = 'pdf'
    rawLines = extractPdfLines(readFileSync(canonicalPath), budget)
    if (rawLines.length === 0 && !budget.exceeded) {
      rawLines = ['[PDF contains no extractable plain text streams — may be scanned image or encrypted; ask principal to open in right-sidebar preview.]']
    }
  } else {
    return { ok: false, path: canonicalPath, format: 'unsupported', totalLines: 0, truncated: false, content: '', error: `Unsupported document extension "${ext}"` }
  }

  const startLine = Math.max(1, options.startLine ?? 1)
  const maxLines = Math.min(Math.max(options.maxLines ?? 200, 1), 1000)
  const maxChars = Math.min(Math.max(options.maxChars ?? 24_000, 500), 64_000)

  const slice = rawLines.slice(startLine - 1, startLine - 1 + maxLines)
  const numbered: string[] = []
  let chars = 0
  let truncated = budget.exceeded || startLine - 1 + slice.length < rawLines.length

  for (let i = 0; i < slice.length; i += 1) {
    const prefix = `L${startLine + i}: `
    const text = slice[i] ?? ''
    // One reserved char per line keeps the joined content within `maxChars` including newlines.
    const room = maxChars - chars - 1 - prefix.length
    if (text.length <= room) {
      numbered.push(prefix + text)
      chars += prefix.length + text.length + 1
      continue
    }
    // A line that overflows the remaining budget is clipped where it stops fitting, then we stop;
    // this is what stops one minified line from returning megabytes of text.
    if (room > 0) numbered.push(prefix + text.slice(0, room))
    truncated = true
    break
  }

  return {
    ok: true,
    path: canonicalPath,
    format,
    totalLines: rawLines.length,
    truncated,
    content: numbered.join('\n'),
  }
}
