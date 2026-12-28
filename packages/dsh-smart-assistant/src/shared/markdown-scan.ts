/**
 * Shared variable-length CommonMark code-fence line scanner and inline-link/comment/reference
 * helpers for verification & extraction gates.
 *
 * Handles CRLF line endings, blockquote/list containers, 0-3 leading space fence indentation,
 * four-space indented code, backtick/tilde fences of length >= 3 (e.g., 4-backtick outer fences
 * containing 3-backtick inner examples never close prematurely), HTML comments, single- and
 * multi-line inline code spans, and (multi-line) reference link definitions.
 *
 * @module src/shared/markdown-scan
 */

export interface ScannedMarkdownLine {
  readonly lineNumber: number
  readonly raw: string
  readonly trimmed: string
  /** Container-stripped content: blockquote markers and list continuation indentation removed. */
  readonly content: string
  readonly inFence: boolean
}

export interface ParsedMarkdownLink {
  readonly label: string
  readonly target: string
  readonly rawStart: number
  readonly rawEnd: number
  readonly kind: 'inline' | 'reference'
}

/** Result of scanning a document for CommonMark link reference definitions. */
export interface MarkdownLinkDefinitionScan {
  readonly definitions: ReadonlyMap<string, string>
  /** Zero-based indices of every line consumed by a definition (label, destination, title). */
  readonly consumedLineIndices: ReadonlySet<number>
}

// CommonMark §4.5: fenced code blocks allow only 0-3 leading ASCII spaces (4+ spaces is an
// indented code block, NOT a fence delimiter — BUG-980).
const FENCE_RE = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/u
const BLOCKQUOTE_PREFIX_RE = /^ {0,3}> ?/u
const LIST_ITEM_RE = /^( {0,3})([-+*]|\d{1,9}[.)])(?=[ \t]|$)/u
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/u
const THEMATIC_BREAK_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u
const SETEXT_UNDERLINE_RE = /^ {0,3}(?:=+|-+)[ \t]*$/u
const LINK_DEF_START_LINE_RE = /^ {0,3}\[[^\]]+\]:/u
const HTML_BLOCK_TAG_RE = new RegExp([
  String.raw`^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|`,
  String.raw`fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|`,
  String.raw`ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t]|\/?>|$)`,
].join(''), 'iu')
const HTML_RAW_BLOCK_START_RE = /^ {0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/iu

/** True when a line opens a CommonMark HTML block (a block-level paragraph boundary). */
function isHtmlBlockStart(text: string): boolean {
  return /^ {0,3}(?:<!--|<\?|<!\[CDATA\[|<![A-Za-z])/u.test(text)
    || HTML_RAW_BLOCK_START_RE.test(text)
    || HTML_BLOCK_TAG_RE.test(text)
}

function leadingSpaces(text: string): number {
  let count = 0
  while (count < text.length && text[count] === ' ') count += 1
  return count
}

function stripBlockquotePrefix(raw: string): { readonly text: string; readonly depth: number } {
  let text = raw
  let depth = 0
  while (true) {
    const match = BLOCKQUOTE_PREFIX_RE.exec(text)
    if (match === null) break
    text = text.slice(match[0].length)
    depth += 1
  }
  return { text, depth }
}

/**
 * Content indent (relative to blockquote content) and content start of a list item marker at
 * `text`, or undefined.
 */
function listItemMarkerInfo(
  text: string,
  absoluteIndent: number,
): { readonly contentIndent: number; readonly contentStart: number } | undefined {
  const match = LIST_ITEM_RE.exec(text)
  if (match === null) return undefined
  const markerLen = (match[1]?.length ?? 0) + (match[2]?.length ?? 0)
  let cursor = markerLen
  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t')) cursor += 1
  const spaces = cursor - markerLen
  // CommonMark: 1-4 spaces after the marker set the content indent; 5+ leaves one space.
  const consumed = spaces > 4 ? 1 : spaces
  // `markerLen` includes the marker's own leading spaces, which `absoluteIndent` already counts.
  const contentIndent = absoluteIndent + markerLen - (match[1]?.length ?? 0) + consumed
  return { contentIndent, contentStart: markerLen + consumed }
}

/**
 * True when `text` leaves an HTML comment open after this line. An unclosed `<!--` is only
 * honoured when a later line actually carries `-->`; otherwise it stays literal text (BUG-987).
 */
function commentStateAfterLine(
  text: string,
  hasClosingCommentLater: boolean,
  startsInComment: boolean,
): boolean {
  let inComment = startsInComment
  let i = 0
  while (i < text.length) {
    if (inComment) {
      const end = text.indexOf('-->', i)
      if (end < 0) return true
      inComment = false
      i = end + 3
      continue
    }
    if (text[i] === '`') {
      const spanEnd = findInlineCodeSpanEnd(text, i)
      if (spanEnd >= 0) {
        i = spanEnd
        continue
      }
      let tickEnd = i
      while (tickEnd < text.length && text[tickEnd] === '`') tickEnd += 1
      i = tickEnd
      continue
    }
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4)
      if (end >= 0) {
        i = end + 3
        continue
      }
      if (hasClosingCommentLater) return true
      i += 4
      continue
    }
    i += 1
  }
  return inComment
}

/**
 * Scan markdown lines with accurate variable-length fence tracking, plus the block containers
 * that change what counts as a fence: blockquotes, list items, four-space indented code and
 * HTML comments (BUG-1019, BUG-1082).
 */
export function scanMarkdownLines(markdown: string): readonly ScannedMarkdownLine[] {
  const lines = markdown.split(/\r?\n/u)
  const out: ScannedMarkdownLine[] = []
  const listIndents: number[] = []
  // Suffix table: hasClosingCommentAhead[i] is true when any line at index >= i contains `-->`.
  // Precomputed once so an unclosed `<!--` never rescans the remaining document per line.
  const hasClosingCommentAhead: boolean[] = new Array<boolean>(lines.length + 1).fill(false)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    hasClosingCommentAhead[i] = (hasClosingCommentAhead[i + 1] ?? false) || (lines[i] ?? '').includes('-->')
  }
  let fence: { readonly char: string; readonly len: number; readonly blockquoteDepth: number; readonly listDepth: number } | undefined
  let inComment = false
  let inParagraph = false

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? ''
    const trimmed = raw.trim()
    const bq = stripBlockquotePrefix(raw)
    const blank = bq.text.trim() === ''
    const absoluteIndent = leadingSpaces(bq.text)

    if (!blank) {
      while (listIndents.length > 0 && absoluteIndent < (listIndents[listIndents.length - 1] ?? 0)) {
        listIndents.pop()
      }
    }
    let strip = 0
    for (const indent of listIndents) {
      if (absoluteIndent >= indent) strip = indent
    }
    const text = bq.text.slice(strip)
    const indent = absoluteIndent - strip

    if (fence !== undefined) {
      const containerOk = bq.depth >= fence.blockquoteDepth && listIndents.length >= fence.listDepth
      if (containerOk) {
        out.push({ lineNumber: i + 1, raw, trimmed, content: text, inFence: true })
        const closing = FENCE_RE.exec(text)
        const marker = closing?.[1]
        if (
          marker !== undefined
          && marker[0] === fence.char
          && marker.length >= fence.len
          && (closing?.[2] ?? '').trim() === ''
        ) {
          fence = undefined
        }
        continue
      }
      fence = undefined
    }

    if (inComment) {
      out.push({ lineNumber: i + 1, raw, trimmed, content: text, inFence: false })
      inComment = commentStateAfterLine(text, hasClosingCommentAhead[i + 1] ?? false, true)
      inParagraph = false
      continue
    }

    if (indent >= 4 && !inParagraph) {
      out.push({ lineNumber: i + 1, raw, trimmed, content: text, inFence: true })
      continue
    }

    const itemInfo = listItemMarkerInfo(text, absoluteIndent)
    let fenceSource = text
    if (itemInfo !== undefined) {
      listIndents.push(itemInfo.contentIndent)
      inParagraph = false
      // A list item may start with a fenced code block on the marker line (`- ``` `).
      fenceSource = text.slice(itemInfo.contentStart)
    }

    const opening = FENCE_RE.exec(fenceSource)
    if (opening !== null) {
      const marker = opening[1] ?? ''
      const markerChar = marker[0]
      const info = opening[2] ?? ''
      // CommonMark: backtick fence info strings cannot contain backticks.
      if (markerChar !== undefined && (markerChar !== '`' || !info.includes('`'))) {
        fence = {
          char: markerChar,
          len: marker.length,
          blockquoteDepth: bq.depth,
          listDepth: listIndents.length,
        }
        out.push({ lineNumber: i + 1, raw, trimmed, content: text, inFence: true })
        inParagraph = false
        continue
      }
    }

    out.push({ lineNumber: i + 1, raw, trimmed, content: text, inFence: false })
    if (blank) {
      inParagraph = false
      continue
    }
    inComment = commentStateAfterLine(text, hasClosingCommentAhead[i + 1] ?? false, false)
    if (
      ATX_HEADING_RE.test(text)
      || THEMATIC_BREAK_RE.test(text)
      || (inParagraph && SETEXT_UNDERLINE_RE.test(text))
      || LINK_DEF_START_LINE_RE.test(text)
      || isHtmlBlockStart(text)
    ) {
      inParagraph = false
      continue
    }
    inParagraph = true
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
function replaceInlineCodeSpans(line: string, replaceSpan: (span: string) => string): string {
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] !== '`') {
      out += line[i] ?? ''
      i += 1
      continue
    }
    const spanEnd = findInlineCodeSpanEnd(line, i)
    if (spanEnd >= 0) {
      out += replaceSpan(line.slice(i, spanEnd))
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

export function stripInlineCode(line: string): string {
  if (!line.includes('`')) return line
  return replaceInlineCodeSpans(line, span => ' '.repeat(span.length))
}

const CODE_MARKDOWN_LINK_RE = /\[[^\]]*\](?:\([^)\n]+\)|\[[^\]]*\])/u

/**
 * Replace only inline code spans that contain Markdown link syntax (`[label](target)` or
 * `[label][ref]`) with spaces, preserving plain backticked evidence paths (e.g. `` `inbox/q4.csv:L2` ``).
 */
export function stripInlineCodeMarkdownLinks(line: string): string {
  if (!line.includes('`') || !line.includes('[')) return line
  return replaceInlineCodeSpans(line, span => (CODE_MARKDOWN_LINK_RE.test(span) ? ' '.repeat(span.length) : span))
}

/**
 * Mask every CommonMark code span that spans more than one line (BUG-1081). Single-line spans
 * are left alone because callers strip those themselves (and citation extraction deliberately
 * keeps plain backticked evidence paths).
 */
export function maskMultilineInlineCodeSpans(lines: readonly string[]): readonly string[] {
  const out = [...lines]
  let i = 0
  while (i < lines.length) {
    const first = lines[i] ?? ''
    if (first.trim() === '' || ATX_HEADING_RE.test(first)) {
      i += 1
      continue
    }
    // A code span is inline content of one paragraph: a blank line, a heading, or the next
    // list item ends the paragraph. Continuation lines of the same list item stay in the group.
    let j = i + 1
    while (j < lines.length) {
      const line = lines[j] ?? ''
      if (line.trim() === '') break
      if (ATX_HEADING_RE.test(line) || LIST_ITEM_RE.test(line)) break
      j += 1
    }
    if (j - i > 1) {
      const joined = lines.slice(i, j).join('\n')
      const masked = maskCodeSpansAcrossNewlines(joined)
      if (masked !== joined) {
        const parts = masked.split('\n')
        for (let k = 0; k < parts.length; k += 1) out[i + k] = parts[k] ?? ''
      }
    }
    i = j
  }
  return out
}

function maskCodeSpansAcrossNewlines(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text[i] !== '`') {
      out += text[i] ?? ''
      i += 1
      continue
    }
    let tickEnd = i
    while (tickEnd < text.length && text[tickEnd] === '`') tickEnd += 1
    const tickLen = tickEnd - i
    let j = tickEnd
    let closeEnd = -1
    while (j < text.length) {
      if (text[j] !== '`') {
        j += 1
        continue
      }
      let runEnd = j
      while (runEnd < text.length && text[runEnd] === '`') runEnd += 1
      if (runEnd - j === tickLen) {
        closeEnd = runEnd
        break
      }
      j = runEnd
    }
    if (closeEnd < 0) {
      out += text.slice(i, tickEnd)
      i = tickEnd
      continue
    }
    const span = text.slice(i, closeEnd)
    out += span.includes('\n') ? span.replace(/[^\n]/gu, ' ') : span
    i = closeEnd
  }
  return out
}

/**
 * Strip closed single-line and multi-line HTML comments (`<!-- ... -->`) across unfenced lines,
 * preserving line count and indices. Skips `<!--` inside inline code spans (e.g. `` `<!--` ``)
 * and leaves unclosed `<!--` verbatim so trailing content is never swallowed.
 */
export function stripHtmlCommentsFromLines(
  lines: readonly ScannedMarkdownLine[],
  options: {
    readonly preserveFenced?: boolean
    readonly useRaw?: boolean
    readonly skipMultilineInlineCode?: boolean
  } = {},
): readonly string[] {
  const preserveFenced = options.preserveFenced === true
  const useRaw = options.useRaw === true
  const sourceOf = (entry: ScannedMarkdownLine): string => (useRaw ? entry.raw : entry.content)
  const out: string[] = lines.map(entry => (entry.inFence ? (preserveFenced ? entry.raw : '') : sourceOf(entry)))
  // Read-only scan view so multiline inline code spans cannot open/close comments while blanks
  // are still written straight onto `out` (never post-hoc restored out of stripped comments).
  const scanView: string[] = options.skipMultilineInlineCode === true
    ? [...maskMultilineInlineCodeSpans(out)]
    : out
  const hasClosingCommentAhead: boolean[] = new Array<boolean>(lines.length + 1).fill(false)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const entry = lines[i]
    hasClosingCommentAhead[i] = (hasClosingCommentAhead[i + 1] ?? false)
      || (entry !== undefined && !entry.inFence && (scanView[i] ?? '').includes('-->'))
  }
  let inComment = false
  for (let i = 0; i < lines.length; i += 1) {
    const entry = lines[i]
    if (entry === undefined || entry.inFence) continue
    const rawLine = out[i] ?? ''
    const scanLine = scanView[i] ?? rawLine
    if (!inComment && !scanLine.includes('<!--')) continue
    let result = ''
    let col = 0
    while (col < rawLine.length) {
      if (inComment) {
        const close = scanLine.indexOf('-->', col)
        if (close < 0) {
          result += ' '.repeat(rawLine.length - col)
          col = rawLine.length
          break
        }
        result += ' '.repeat(close + 3 - col)
        col = close + 3
        inComment = false
        continue
      }
      if (scanLine[col] === '`') {
        const spanEnd = findInlineCodeSpanEnd(scanLine, col)
        if (spanEnd >= 0) {
          result += rawLine.slice(col, spanEnd)
          col = spanEnd
          continue
        }
        let tickEnd = col
        while (tickEnd < scanLine.length && scanLine[tickEnd] === '`') tickEnd += 1
        result += rawLine.slice(col, tickEnd)
        col = tickEnd
        continue
      }
      if (scanLine.startsWith('<!--', col)) {
        const close = scanLine.indexOf('-->', col + 4)
        if (close >= 0) {
          result += ' '.repeat(close + 3 - col)
          col = close + 3
          continue
        }
        if (hasClosingCommentAhead[i + 1] === true) {
          result += ' '.repeat(rawLine.length - col)
          col = rawLine.length
          inComment = true
          break
        }
        // Unclosed `<!--`: leave it verbatim rather than swallowing the rest of the document.
        result += '<!--'
        col += 4
        continue
      }
      result += rawLine[col] ?? ''
      col += 1
    }
    out[i] = result
  }
  return out
}

function unescapeMarkdownPunctuation(text: string): string {
  return text.replace(/\\(.)/gu, (whole, char: string) => {
    const code = char.charCodeAt(0)
    const isAsciiPunctuation = (code >= 0x21 && code <= 0x2f)
      || (code >= 0x3a && code <= 0x40)
      || (code >= 0x5b && code <= 0x60)
      || (code >= 0x7b && code <= 0x7e)
    return isAsciiPunctuation ? char : whole
  })
}

function normalizeLinkRefLabel(label: string): string {
  return label.trim().replace(/\s+/gu, ' ').toLowerCase()
}

/** Unwrap optional angle-bracket destination and strip trailing inline link title. */
export function cleanMarkdownLinkDestination(rawSpec: string): string {
  const trimmed = rawSpec.trim().replace(/\s+(?:"[^"]*"|'[^']*'|\([^)]*\))\s*$/u, '').trim()
  return trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1).trim() : trimmed
}

/** True when an unfenced, comment-stripped line is a CommonMark link reference definition. */
export function isLinkDefinitionLine(line: string): boolean {
  return /^[ ]{0,3}\[((?:\\.|[^[\]\\])+)\]:[ \t]*(?:<([^>\n]+)>|(\S+))(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/u.test(line)
}

/** Parse a link destination at the start of `text`; returns the destination and unconsumed tail. */
function parseDefinitionDestination(text: string): { readonly dest: string; readonly rest: string } | undefined {
  if (text.startsWith('<')) {
    let j = 1
    while (j < text.length) {
      if (text[j] === '\\' && j + 1 < text.length) {
        j += 2
        continue
      }
      if (text[j] === '>') break
      if (text[j] === '<') return undefined
      j += 1
    }
    if (j >= text.length) return undefined
    return { dest: unescapeMarkdownPunctuation(text.slice(1, j)), rest: text.slice(j + 1) }
  }
  let j = 0
  let depth = 0
  while (j < text.length) {
    const char = text[j]
    if (char === '\\' && j + 1 < text.length) {
      j += 2
      continue
    }
    if (char === '(') {
      depth += 1
      j += 1
      continue
    }
    if (char === ')') {
      if (depth === 0) break
      depth -= 1
      j += 1
      continue
    }
    if (char === ' ' || char === '\t') break
    j += 1
  }
  if (j === 0 || depth !== 0) return undefined
  return { dest: unescapeMarkdownPunctuation(text.slice(0, j)), rest: text.slice(j) }
}

/** True when the whole of `text` is one complete CommonMark link title (quotes or parens). */
function isCompleteTitleText(text: string): boolean {
  const s = text.trim()
  if (s.length < 2) return false
  const open = s[0]
  if (open === '"' || open === "'") {
    let j = 1
    while (j < s.length) {
      if (s[j] === '\\') {
        j += 2
        continue
      }
      if (s[j] === open) return s.slice(j + 1).trim() === ''
      j += 1
    }
    return false
  }
  if (open === '(') {
    let depth = 0
    for (let j = 0; j < s.length; j += 1) {
      const char = s[j]
      if (char === '\\') {
        j += 1
        continue
      }
      if (char === '(') depth += 1
      else if (char === ')') {
        depth -= 1
        if (depth === 0) return s.slice(j + 1).trim() === ''
      }
    }
  }
  return false
}

const LINK_DEF_START_RE = /^ {0,3}\[((?:\\.|[^[\]\\])+)\]:[ \t]*(.*)$/u

/**
 * Parse one CommonMark link reference definition beginning at `lines[start]`. A destination or
 * title may start on the next line (§4.7, BUG-1020); the returned `consumed` count covers every
 * line of the definition.
 */
function parseLinkDefinitionAt(
  lines: readonly string[],
  start: number,
): { readonly label: string; readonly dest: string; readonly consumed: number } | undefined {
  const first = lines[start] ?? ''
  const match = LINK_DEF_START_RE.exec(first)
  if (match === null) return undefined
  const label = match[1] ?? ''
  if (label.trim() === '') return undefined
  let rest = match[2] ?? ''
  let lastConsumed = start
  let dest: string | undefined

  if (rest.trim() === '') {
    const next = lines[start + 1]
    if (next === undefined || next.trim() === '') return undefined
    const parsed = parseDefinitionDestination(next.replace(/^ {0,3}/u, ''))
    if (parsed === undefined) return undefined
    dest = parsed.dest
    rest = parsed.rest
    lastConsumed = start + 1
  } else {
    const parsed = parseDefinitionDestination(rest)
    if (parsed === undefined) return undefined
    dest = parsed.dest
    rest = parsed.rest
  }
  if (dest === '') return undefined

  if (rest.trim() !== '') {
    if (!isCompleteTitleText(rest)) return undefined
  } else {
    const next = lines[lastConsumed + 1]
    if (next !== undefined && next.trim() !== '') {
      const candidate = next.replace(/^ {0,3}/u, '')
      if (isCompleteTitleText(candidate)) lastConsumed += 1
    }
  }
  return { label, dest, consumed: lastConsumed - start + 1 }
}

/**
 * Collect CommonMark reference link definitions (`[ref]: target "optional title"`) from unfenced,
 * comment-stripped, container-normalized lines. Per CommonMark, the first definition wins for
 * duplicate labels.
 */
export function collectMarkdownLinkDefinitions(
  lines: readonly ScannedMarkdownLine[],
  uncommented: readonly string[],
): MarkdownLinkDefinitionScan {
  const definitions = new Map<string, string>()
  const consumedLineIndices = new Set<number>()
  let i = 0
  while (i < lines.length) {
    if (lines[i]?.inFence) {
      i += 1
      continue
    }
    const parsed = parseLinkDefinitionAt(uncommented, i)
    if (parsed === undefined) {
      i += 1
      continue
    }
    const key = normalizeLinkRefLabel(parsed.label)
    if (key !== '' && parsed.dest !== '' && !definitions.has(key)) definitions.set(key, parsed.dest)
    for (let k = i; k < i + parsed.consumed; k += 1) consumedLineIndices.add(k)
    i += parsed.consumed
  }
  return { definitions, consumedLineIndices }
}

function findMatchingBracket(line: string, open: number): number {
  let depth = 0
  for (let i = open; i < line.length; i += 1) {
    const char = line[i]
    if (char === '\\') {
      i += 1
      continue
    }
    if (char === '[') depth += 1
    else if (char === ']') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function findInlineLinkCloseParen(line: string, openParen: number): number {
  let depth = 1
  let i = openParen + 1
  let probe = i
  while (probe < line.length && (line[probe] === ' ' || line[probe] === '\t')) probe += 1
  if (line[probe] === '<') {
    let j = probe + 1
    while (j < line.length) {
      if (line[j] === '\\' && j + 1 < line.length) {
        j += 2
        continue
      }
      if (line[j] === '>') break
      j += 1
    }
    if (j < line.length) i = j + 1
  }
  while (i < line.length) {
    const char = line[i]
    if (char === '\\') {
      i += 2
      continue
    }
    if ((char === '"' || char === "'") && depth === 1 && i > 0 && /\s/u.test(line[i - 1] ?? '')) {
      // A quoted title may contain unbalanced parentheses; skip it as an opaque region.
      let j = i + 1
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2
          continue
        }
        if (line[j] === char) break
        j += 1
      }
      if (j < line.length) {
        i = j + 1
        continue
      }
    }
    if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }
  return -1
}

/** Find the matching opening quote for a trailing quoted title, or -1. */
function findOpeningQuote(text: string, closeIndex: number, quote: string): number {
  for (let i = closeIndex - 1; i >= 0; i -= 1) {
    if (text[i] !== quote) continue
    let backslashes = 0
    for (let k = i - 1; k >= 0 && text[k] === '\\'; k -= 1) backslashes += 1
    if (backslashes % 2 === 0) return i
  }
  return -1
}

function findOpeningParen(text: string, closeIndex: number): number {
  let depth = 0
  for (let i = closeIndex; i >= 0; i -= 1) {
    const char = text[i]
    if (char === '\\') {
      i -= 1
      continue
    }
    if (char === ')') depth += 1
    else if (char === '(') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * Parse an inline link tail beginning at `openParen` (`[label]( ... )`), tolerating the
 * repository's lenient bare destinations containing spaces while still splitting a trailing
 * quoted/parenthesized title. Returns the unescaped destination and the index after `)`.
 */
function parseInlineLinkTail(line: string, openParen: number): { readonly target: string; readonly end: number } | undefined {
  const closeParen = findInlineLinkCloseParen(line, openParen)
  if (closeParen < 0) return undefined
  const inner = line.slice(openParen + 1, closeParen)
  let destination: string
  const trimmed = inner.trim()

  if (trimmed.startsWith('<')) {
    let j = 1
    while (j < trimmed.length) {
      if (trimmed[j] === '\\' && j + 1 < trimmed.length) {
        j += 2
        continue
      }
      if (trimmed[j] === '>') break
      if (trimmed[j] === '<') return undefined
      j += 1
    }
    if (j >= trimmed.length) return undefined
    destination = unescapeMarkdownPunctuation(trimmed.slice(1, j))
    const rest = trimmed.slice(j + 1).trim()
    if (rest !== '' && !isCompleteTitleText(rest)) return undefined
  } else {
    let body = trimmed
    let titleOpen = -1
    if (body.endsWith('"') || body.endsWith("'")) {
      const quote = body[body.length - 1] ?? ''
      const open = findOpeningQuote(body, body.length - 1, quote)
      if (open > 0 && /\s/u.test(body[open - 1] ?? '')) titleOpen = open
    } else if (body.endsWith(')')) {
      const open = findOpeningParen(body, body.length - 1)
      if (open > 0 && /\s/u.test(body[open - 1] ?? '')) titleOpen = open
    }
    if (titleOpen >= 0) body = body.slice(0, titleOpen).trimEnd()
    destination = unescapeMarkdownPunctuation(body.trim())
    if (destination === '') return undefined
  }

  const target = destination.trim()
  if (target === '') return undefined
  return { target, end: closeParen + 1 }
}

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
  let i = 0
  while (i < scanLine.length) {
    const char = scanLine[i]
    if (char === '\\') {
      i += 2
      continue
    }
    if (char !== '[') {
      i += 1
      continue
    }
    const close = findMatchingBracket(scanLine, i)
    if (close < 0) {
      i += 1
      continue
    }
    const label = scanLine.slice(i + 1, close)
    if (scanLine[close + 1] === '(') {
      const tail = parseInlineLinkTail(scanLine, close + 1)
      if (tail !== undefined) {
        out.push({ label, target: tail.target, rawStart: i, rawEnd: tail.end, kind: 'inline' })
        i = tail.end
        continue
      }
    }
    if (scanLine[close + 1] === '[') {
      const refClose = findMatchingBracket(scanLine, close + 1)
      if (refClose >= 0) {
        const refRaw = scanLine.slice(close + 2, refClose)
        const refKey = normalizeLinkRefLabel(refRaw.trim() !== '' ? refRaw : label)
        const target = refKey === '' ? undefined : linkDefs.get(refKey)
        if (target !== undefined) {
          out.push({ label, target, rawStart: i, rawEnd: refClose + 1, kind: 'reference' })
          i = refClose + 1
          continue
        }
        i = close + 1
        continue
      }
    }
    const shortcutKey = normalizeLinkRefLabel(label)
    const shortcutTarget = shortcutKey === '' ? undefined : linkDefs.get(shortcutKey)
    if (shortcutTarget !== undefined) {
      out.push({ label, target: shortcutTarget, rawStart: i, rawEnd: close + 1, kind: 'reference' })
      i = close + 1
      continue
    }
    // Not a link: keep scanning inside the label for a nested link.
    i += 1
  }
  return out
}

/** Active CommonMark §4.5 fenced code block delimiter. */
export interface MarkdownFence {
  readonly char: '`' | '~'
  readonly len: number
}

const SIMPLE_FENCE_CLOSE_RE = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/u

function parseOpenFence(line: string): { readonly fence: MarkdownFence; readonly info: string } | undefined {
  const m = FENCE_RE.exec(line)
  const marker = m?.[1]
  if (marker === undefined) return undefined
  const info = m?.[2] ?? ''
  if (marker[0] === '`' && info.includes('`')) return undefined
  return { fence: { char: marker[0] as '`' | '~', len: marker.length }, info }
}

/** Return the CommonMark §4.5 fence opened by `line`, or `undefined` when it does not open one. */
export function openMarkdownFence(line: string): MarkdownFence | undefined {
  return parseOpenFence(line)?.fence
}

/** True when `line` closes `fence` (same marker char, length >= opening, optional trailing whitespace). */
export function closesMarkdownFence(line: string, fence: MarkdownFence): boolean {
  const m = SIMPLE_FENCE_CLOSE_RE.exec(line)
  const marker = m?.[1]
  return marker !== undefined && marker[0] === fence.char && marker.length >= fence.len
}

/** One parsed top-level CommonMark fenced code block. */
export interface FencedMarkdownBlock {
  readonly info: string
  readonly body: string
  readonly coversWhole: boolean
}

/** Collect top-level CommonMark §4.5 fenced code blocks (backtick or tilde, length >= 3). */
export function collectFencedBlocks(raw: string): readonly FencedMarkdownBlock[] {
  if (raw.trim() === '') return []
  const lines = raw.split(/\r?\n/u)
  const blocks: FencedMarkdownBlock[] = []
  let open: MarkdownFence | undefined
  let openInfo = ''
  let openLine = -1
  let bodyLines: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (open === undefined) {
      const opened = parseOpenFence(line)
      if (opened === undefined) continue
      open = opened.fence
      openInfo = opened.info
      openLine = i
      bodyLines = []
    } else if (closesMarkdownFence(line, open)) {
      const beforeEmpty = lines.slice(0, openLine).every(l => l.trim() === '')
      const afterEmpty = lines.slice(i + 1).every(l => l.trim() === '')
      blocks.push({ info: openInfo, body: bodyLines.join('\n').trim(), coversWhole: beforeEmpty && afterEmpty })
      open = undefined
      openInfo = ''
      openLine = -1
      bodyLines = []
    } else {
      bodyLines.push(line)
    }
  }
  return blocks
}

/**
 * Blank out characters inside indented code blocks and line-start fences while preserving exact
 * character offsets and line endings (used before inline-fence scanning).
 */
export function maskMarkdownCodeBlocks(raw: string): string {
  const parts = raw.split(/(\r?\n)/u)
  let open: MarkdownFence | undefined
  let inParagraph = false
  for (let li = 0; li < parts.length; li += 2) {
    const line = parts[li] ?? ''
    if (open !== undefined) {
      if (closesMarkdownFence(line, open)) open = undefined
      parts[li] = line.replace(/[^\r\n]/gu, ' ')
      continue
    }
    if (line.trim() === '') {
      inParagraph = false
      continue
    }
    if (leadingSpaces(line) >= 4 && !inParagraph) {
      parts[li] = line.replace(/[^\r\n]/gu, ' ')
      continue
    }
    const opened = openMarkdownFence(line)
    if (opened !== undefined) {
      open = opened
      inParagraph = false
      parts[li] = line.replace(/[^\r\n]/gu, ' ')
      continue
    }
    inParagraph = !ATX_HEADING_RE.test(line)
  }
  return parts.join('')
}

/** Strip fenced code blocks (and 4-space indented code blocks) from `markdown`, mapping fenced lines to `''`. */
export function stripFencedCodeBlocks(markdown: string): string {
  return scanMarkdownLines(markdown)
    .map(entry => (entry.inFence ? '' : entry.raw))
    .join('\n')
}

/** Parsed leading YAML frontmatter block (`--- ... ---`). */
export interface FrontmatterBlock {
  readonly rawBlock: string
  readonly yaml: string
  readonly body: string
}

/** Options controlling leading YAML frontmatter extraction strictness. */
export interface ExtractFrontmatterOptions {
  readonly allowBom?: boolean
  readonly allowEmpty?: boolean
  readonly allowTrailingSpaces?: boolean
}

/** Extract a leading YAML frontmatter block using caller-specified strictness. */
export function extractFrontmatterBlock(
  raw: string,
  options: ExtractFrontmatterOptions = {},
): FrontmatterBlock | undefined {
  const bom = options.allowBom === true ? '\\uFEFF?' : ''
  const trail = options.allowTrailingSpaces === true ? '[ \\t]*' : ''
  const inner = options.allowEmpty === true ? '(?:([\\s\\S]*?)\\r?\\n)?' : '([\\s\\S]*?)\\r?\\n'
  const re = new RegExp(`^${bom}---${trail}\\r?\\n${inner}---${trail}(?:\\r?\\n|$)`, 'u')
  const match = re.exec(raw)
  if (match === null) return undefined
  const rawBlock = match[0]
  return { rawBlock, yaml: match[1] ?? '', body: raw.slice(rawBlock.length) }
}
