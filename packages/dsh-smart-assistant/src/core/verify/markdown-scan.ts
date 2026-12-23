/**
 * Shared variable-length CommonMark code-fence line scanner and inline-link/comment/reference
 * helpers for verification & extraction gates.
 *
 * Handles CRLF line endings, 0-3 leading space fence indentation, backtick/tilde fences of
 * length >= 3 (e.g., 4-backtick outer fences containing 3-backtick inner examples never close
 * prematurely), HTML comments, inline code spans, and reference link definitions.
 *
 * @module src/core/verify/markdown-scan
 */

export interface ScannedMarkdownLine {
  readonly lineNumber: number
  readonly raw: string
  readonly trimmed: string
  readonly inFence: boolean
}

export interface ParsedMarkdownLink {
  readonly label: string
  readonly target: string
  readonly rawStart: number
  readonly rawEnd: number
  readonly kind: 'inline' | 'reference'
}

// CommonMark §4.5: fenced code blocks allow only 0-3 leading ASCII spaces (4+ spaces is an
// indented code block, NOT a fence delimiter — BUG-980).
const FENCE_RE = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/u

/** Scan markdown lines with accurate variable-length fence tracking. */
export function scanMarkdownLines(markdown: string): readonly ScannedMarkdownLine[] {
  const lines = markdown.split(/\r?\n/u)
  const out: ScannedMarkdownLine[] = []
  let fence: { readonly char: string; readonly len: number } | undefined

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? ''
    const trimmed = raw.trim()
    const m = FENCE_RE.exec(raw)
    if (fence === undefined) {
      if (m !== null) {
        const marker = m[1] ?? ''
        const markerChar = marker[0]
        const info = m[2] ?? ''
        // CommonMark: backtick fence info strings cannot contain backticks.
        if (markerChar !== undefined && (markerChar !== '`' || !info.includes('`'))) {
          fence = { char: markerChar, len: marker.length }
          out.push({ lineNumber: i + 1, raw, trimmed, inFence: true })
          continue
        }
      }
      out.push({ lineNumber: i + 1, raw, trimmed, inFence: false })
    } else {
      out.push({ lineNumber: i + 1, raw, trimmed, inFence: true })
      const closer = m?.[1]
      if (closer !== undefined && closer[0] === fence.char && closer.length >= fence.len && (m?.[2] ?? '').trim() === '') {
        fence = undefined
      }
    }
  }
  return out
}

/**
 * Locate the end index (exclusive) of the matching CommonMark inline code span starting at
 * `start` (where `line[start] === '`'`), or `-1` if unmatched.
 */
function findInlineCodeSpanEnd(line: string, start: number): number {
  let tickEnd = start
  while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
  const tickLen = tickEnd - start
  let j = tickEnd
  while (j < line.length) {
    if (line[j] !== '`') {
      j += 1
      continue
    }
    let runEnd = j
    while (runEnd < line.length && line[runEnd] === '`') runEnd += 1
    if (runEnd - j === tickLen) return runEnd
    j = runEnd
  }
  return -1
}

/**
 * Replace CommonMark inline code spans (matching variable backtick run lengths) with spaces,
 * preserving character offsets while preventing code examples from being parsed as links.
 */
export function stripInlineCode(line: string): string {
  if (!line.includes('`')) return line
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] !== '`') {
      out += line[i]
      i += 1
      continue
    }
    const spanEnd = findInlineCodeSpanEnd(line, i)
    if (spanEnd >= 0) {
      out += ' '.repeat(spanEnd - i)
      i = spanEnd
    } else {
      let tickEnd = i
      while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
      out += line.slice(i, tickEnd)
      i = tickEnd
    }
  }
  return out
}

const CODE_MARKDOWN_LINK_RE = /\[[^\]]*\](?:\([^)\n]+\)|\[[^\]]*\])/u

/**
 * Replace only inline code spans that contain Markdown link syntax (`[label](target)` or
 * `[label][ref]`) with spaces, preserving plain backticked evidence paths (e.g. `` `inbox/q4.csv:L2` ``).
 */
export function stripInlineCodeMarkdownLinks(line: string): string {
  if (!line.includes('`') || !line.includes('[')) return line
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] !== '`') {
      out += line[i]
      i += 1
      continue
    }
    const spanEnd = findInlineCodeSpanEnd(line, i)
    if (spanEnd >= 0) {
      const span = line.slice(i, spanEnd)
      out += CODE_MARKDOWN_LINK_RE.test(span) ? ' '.repeat(span.length) : span
      i = spanEnd
    } else {
      let tickEnd = i
      while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
      out += line.slice(i, tickEnd)
      i = tickEnd
    }
  }
  return out
}

/** Find closing `-->` across unfenced lines starting at `(lineIdx, col)`. Returns `undefined` if unclosed. */
function findCommentEnd(
  lines: readonly ScannedMarkdownLine[],
  startLineIdx: number,
  startCol: number,
): { readonly lineIdx: number; readonly endCol: number } | undefined {
  for (let l = startLineIdx; l < lines.length; l += 1) {
    const entry = lines[l]
    if (entry === undefined || entry.inFence) continue
    const from = l === startLineIdx ? startCol : 0
    const end = entry.raw.indexOf('-->', from)
    if (end >= 0) return { lineIdx: l, endCol: end + 3 }
  }
  return undefined
}

/**
 * Strip closed single-line and multi-line HTML comments (`<!-- ... -->`) across unfenced lines,
 * preserving line count and indices. Skips `<!--` inside inline code spans (e.g. `` `<!--` ``)
 * and leaves unclosed `<!--` verbatim so trailing content is never swallowed.
 */
export function stripHtmlCommentsFromLines(lines: readonly ScannedMarkdownLine[]): readonly string[] {
  const out: string[] = lines.map(entry => (entry.inFence ? '' : entry.raw))
  let i = 0
  while (i < lines.length) {
    const entry = lines[i]
    if (entry === undefined || entry.inFence) {
      i += 1
      continue
    }
    const raw = out[i] ?? ''
    if (!raw.includes('<!--')) {
      i += 1
      continue
    }
    let result = ''
    let col = 0
    let jumpedTo: { lineIdx: number; col: number } | undefined
    while (col < raw.length) {
      if (raw[col] === '`') {
        const spanEnd = findInlineCodeSpanEnd(raw, col)
        if (spanEnd >= 0) {
          result += raw.slice(col, spanEnd)
          col = spanEnd
          continue
        }
        let tickEnd = col
        while (tickEnd < raw.length && raw[tickEnd] === '`') tickEnd += 1
        result += raw.slice(col, tickEnd)
        col = tickEnd
        continue
      }
      if (raw.startsWith('<!--', col)) {
        const closer = findCommentEnd(lines, i, col + 4)
        if (closer === undefined) {
          // Unclosed `<!--`: leave it verbatim rather than swallowing the rest of the document.
          result += '<!--'
          col += 4
          continue
        }
        if (closer.lineIdx === i) {
          result += ' '.repeat(closer.endCol - col)
          col = closer.endCol
          continue
        }
        result += ' '.repeat(raw.length - col)
        for (let mid = i + 1; mid < closer.lineIdx; mid += 1) {
          if (!lines[mid]?.inFence) out[mid] = ' '.repeat((out[mid] ?? '').length)
        }
        const closeLine = out[closer.lineIdx] ?? ''
        out[closer.lineIdx] = ' '.repeat(closer.endCol) + closeLine.slice(closer.endCol)
        jumpedTo = { lineIdx: closer.lineIdx, col: 0 }
        break
      }
      result += raw[col]
      col += 1
    }
    out[i] = result
    i = jumpedTo !== undefined ? jumpedTo.lineIdx : i + 1
  }
  return out
}

const LINK_DEF_RE = /^[ ]{0,3}\[([^\]]+)\]:[ \t]*(?:<([^>\n]+)>|(\S+))(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/u

function normalizeLinkRefLabel(label: string): string {
  return label.trim().replace(/\s+/gu, ' ').toLowerCase()
}

/** Unwrap optional angle-bracket destination and strip trailing inline link title. */
export function cleanMarkdownLinkDestination(rawSpec: string): string {
  const trimmed = rawSpec.trim().replace(/\s+(?:"[^"]*"|'[^']*')\s*$/u, '').trim()
  return trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1).trim() : trimmed
}

/** True when an unfenced, comment-stripped line is a CommonMark link reference definition. */
export function isLinkDefinitionLine(line: string): boolean {
  return LINK_DEF_RE.test(line)
}

/**
 * Collect CommonMark reference link definitions (`[ref]: target "optional title"`) from unfenced,
 * comment-stripped lines. Per CommonMark, the first definition wins for duplicate labels.
 */
export function collectMarkdownLinkDefinitions(
  lines: readonly ScannedMarkdownLine[],
  uncommented: readonly string[],
): ReadonlyMap<string, string> {
  const defs = new Map<string, string>()
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i]?.inFence) continue
    const clean = uncommented[i] ?? ''
    const m = LINK_DEF_RE.exec(clean)
    if (m === null) continue
    const key = normalizeLinkRefLabel(m[1] ?? '')
    const rawDest = (m[2] ?? m[3] ?? '').trim()
    if (key === '' || rawDest === '' || defs.has(key)) continue
    defs.set(key, rawDest)
  }
  return defs
}

// Supports angle-bracket destinations containing parentheses (e.g. `[x](<a(b).md>)`).
const MARKDOWN_LINK_RE = /\[([^\]]*)\](?:\((<[^>\n]+>(?:[ \t]+(?:"[^"]*"|'[^']*'))?|[^)\n]+)\)|\[([^\]]*)\])?/gu

/**
 * Extract inline `[label](target)` and reference-style (`[label][ref]`, `[label][]`, `[ref]`)
 * Markdown links from a single comment-stripped line after ignoring inline code spans.
 */
export function extractMarkdownLinks(
  line: string,
  linkDefs: ReadonlyMap<string, string>,
): readonly ParsedMarkdownLink[] {
  if (!line.includes('[')) return []
  const scanLine = stripInlineCode(line)
  const out: ParsedMarkdownLink[] = []
  MARKDOWN_LINK_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = MARKDOWN_LINK_RE.exec(scanLine)) !== null) {
    const label = m[1] ?? ''
    const inlineRaw = m[2]
    const refRaw = m[3]
    const rawStart = m.index
    const rawEnd = rawStart + m[0].length
    if (inlineRaw !== undefined) {
      const target = cleanMarkdownLinkDestination(inlineRaw)
      if (target !== '') {
        out.push({ label, target, rawStart, rawEnd, kind: 'inline' })
      }
      continue
    }
    if (linkDefs.size === 0) continue
    const refKey = normalizeLinkRefLabel(refRaw !== undefined && refRaw.trim() !== '' ? refRaw : label)
    const target = refKey === '' ? undefined : linkDefs.get(refKey)
    if (target !== undefined) {
      out.push({ label, target, rawStart, rawEnd, kind: 'reference' })
    }
  }
  return out
}
