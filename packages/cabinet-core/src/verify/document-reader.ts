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
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.yml', '.yaml', '.xml', '.html', '.htm', '.log',
])

interface ZipEntry {
  readonly name: string
  readonly data: Buffer
}

/** Minimal pure-JS ZIP reader using `node:zlib` (handles stored & deflate entries). */
function readZipEntries(buf: Buffer): readonly ZipEntry[] {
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
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    if (localHeaderOffset + 30 > buf.length) continue
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const slice = buf.subarray(dataStart, dataStart + compSize)
    try {
      const data = method === 0 ? slice : (method === 8 ? inflateRawSync(slice) : Buffer.alloc(0))
      if (data.length > 0 || compSize === 0) entries.push({ name, data })
    } catch {
      // Skip unreadable compressed member
    }
  }
  return entries
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
}

function extractDocxLines(buf: Buffer): string[] {
  const doc = readZipEntries(buf).find(e => e.name === 'word/document.xml')
  if (doc === undefined) return []
  const xml = doc.data.toString('utf8')
  const paragraphs = xml.split(/<\/w:p>/i)
  const lines: string[] = []
  for (const para of paragraphs) {
    const runs = [...para.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)].map(m => decodeXmlEntities(m[1] ?? ''))
    const line = runs.join('').trim()
    if (line !== '') lines.push(line)
  }
  return lines
}

function extractPptxLines(buf: Buffer): string[] {
  const entries = readZipEntries(buf)
    .filter(e => /^ppt\/slides\/slide\d+\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const lines: string[] = []
  entries.forEach((slide, idx) => {
    lines.push(`[Page ${idx + 1}]`)
    const xml = slide.data.toString('utf8')
    const paras = xml.split(/<\/a:p>/i)
    for (const p of paras) {
      const text = [...p.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi)]
        .map(m => decodeXmlEntities(m[1] ?? ''))
        .join('')
        .trim()
      if (text !== '') lines.push(text)
    }
  })
  return lines
}

function extractXlsxLines(buf: Buffer): string[] {
  const entries = readZipEntries(buf)
  const sharedStringsXml = entries.find(e => e.name === 'xl/sharedStrings.xml')?.data.toString('utf8') ?? ''
  const sharedStrings = [...sharedStringsXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)].map(m =>
    [...(m[1] ?? '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map(t => decodeXmlEntities(t[1] ?? '')).join(''),
  )
  const sheets = entries
    .filter(e => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const lines: string[] = []
  sheets.forEach((sheet, idx) => {
    lines.push(`[Sheet ${idx + 1}]`)
    const xml = sheet.data.toString('utf8')
    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
      const cells: string[] = []
      for (const cellMatch of (rowMatch[1] ?? '').matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const attrs = cellMatch[1] ?? ''
        const body = cellMatch[2] ?? ''
        const isShared = /\bt="s"/.test(attrs)
        const vMatch = /<v>([\s\S]*?)<\/v>/i.exec(body)
        const inlineMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(body)
        if (vMatch !== null) {
          const raw = (vMatch[1] ?? '').trim()
          cells.push(isShared ? (sharedStrings[Number(raw)] ?? raw) : raw)
        } else if (inlineMatch !== null) {
          cells.push(decodeXmlEntities(inlineMatch[1] ?? ''))
        }
      }
      if (cells.length > 0) lines.push(cells.join('\t'))
    }
  })
  return lines
}

function extractPdfLines(buf: Buffer): string[] {
  const latin = buf.toString('latin1')
  const chunks: string[] = []
  // Decompress FlateDecode streams when present, and also scan raw uncompressed BT..ET blocks
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  const textBlobs: string[] = [latin]
  for (const m of latin.matchAll(streamRe)) {
    const start = (m.index ?? 0) + m[0].indexOf('\n') + 1
    const rawStr = m[1] ?? ''
    const rawBuf = buf.subarray(start, start + rawStr.length)
    try {
      // Standard zlib stream starts with 0x78
      if (rawBuf.length > 2 && rawBuf[0] === 0x78) {
        const inflated = inflateRawSync(rawBuf.subarray(2)).toString('latin1')
        textBlobs.push(inflated)
      }
    } catch {
      // Ignore non-flate or encrypted streams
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

  if (TEXT_EXTENSIONS.has(ext) || ext === '') {
    format = 'text'
    rawLines = readFileSync(canonicalPath, 'utf8').split(/\r?\n/)
  } else if (ext === '.docx') {
    format = 'docx'
    rawLines = extractDocxLines(readFileSync(canonicalPath))
  } else if (ext === '.xlsx') {
    format = 'xlsx'
    rawLines = extractXlsxLines(readFileSync(canonicalPath))
  } else if (ext === '.pptx') {
    format = 'pptx'
    rawLines = extractPptxLines(readFileSync(canonicalPath))
  } else if (ext === '.pdf') {
    format = 'pdf'
    rawLines = extractPdfLines(readFileSync(canonicalPath))
    if (rawLines.length === 0) {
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
  let truncated = startLine - 1 + slice.length < rawLines.length

  for (let i = 0; i < slice.length; i += 1) {
    const formatted = `L${startLine + i}: ${slice[i] ?? ''}`
    if (chars + formatted.length + 1 > maxChars && numbered.length > 0) {
      truncated = true
      break
    }
    numbered.push(formatted)
    chars += formatted.length + 1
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
