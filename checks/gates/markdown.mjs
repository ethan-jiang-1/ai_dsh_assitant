/**
 * Shared CommonMark-aware Markdown utilities for Group D gates (Gates 13–16).
 *
 * Single source of truth for newline normalization, stateful fenced-code stripping
 * (backtick/tilde + length pairing), multi-backtick inline-code span parsing, HTML comment
 * stripping, CommonMark link extraction (inline titles, angle-bracket URLs, nested brackets,
 * backticked labels, and reference-style links), and pipe-table parsing (header-indexed,
 * escaped-pipe safe).
 *
 * Not re-exported by `checks/verify/verify-checks.mjs`.
 */
import { guardDirectExecution } from './shared.mjs'

/**
 * Normalize CRLF/CR line endings to LF.
 * @param {string} text
 * @returns {string}
 */
export function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n')
}

/**
 * Check whether a link destination starts with a URI scheme (case-insensitive, RFC 3986).
 * @param {string} target
 * @returns {boolean}
 */
export function hasUriScheme(target) {
  return /^[a-z][a-z0-9+.-]*:/i.test(target)
}

/**
 * Check whether a single line opens a CommonMark fenced code block.
 * @param {string} line
 * @returns {{ char: string, len: number } | undefined}
 */
function matchFenceOpen(line) {
  const open = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
  if (open === null) return undefined
  const marker = open[1] ?? ''
  const info = open[2] ?? ''
  // CommonMark: backtick fence info strings cannot contain backticks (prevents prose
  // lines starting with inline triple-backtick code like ```` ```code``` ```` from opening a fence).
  if (marker[0] === '`' && info.includes('`')) return undefined
  return { char: marker[0] ?? '', len: marker.length }
}

/**
 * Check whether a single line closes an active CommonMark fenced code block.
 * @param {string} line
 * @param {string} fenceChar
 * @param {number} fenceLen
 * @returns {boolean}
 */
function isFenceClose(line, fenceChar, fenceLen) {
  const close = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
  if (close === null) return false
  const marker = close[1] ?? ''
  return marker[0] === fenceChar && marker.length >= fenceLen
}

/**
 * Strip CommonMark fenced code blocks (backtick or tilde, length >= 3, indented up to 3 spaces,
 * closing fence of same character and length >= opening fence). Replaces stripped lines with
 * empty lines so line boundaries and line counts remain intact.
 * @param {string} text
 * @returns {string}
 */
export function stripFencedCodeBlocks(text) {
  const lines = normalizeNewlines(text).split('\n')
  /** @type {string[]} */
  const out = []
  let fenceChar = ''
  let fenceLen = 0
  for (const line of lines) {
    if (fenceChar === '') {
      const open = matchFenceOpen(line)
      if (open !== undefined) {
        fenceChar = open.char
        fenceLen = open.len
        out.push('')
        continue
      }
      out.push(line)
    } else {
      if (isFenceClose(line, fenceChar, fenceLen)) {
        fenceChar = ''
        fenceLen = 0
      }
      out.push('')
    }
  }
  return out.join('\n')
}

/**
 * Strip HTML comments (`<!-- ... -->`, and unclosed `<!-- ... EOF` per CommonMark §4.6)
 * outside fenced code blocks and inline code spans, preserving line breaks so line positions
 * remain stable and a ` ``` ` line inside an HTML comment cannot open a bogus code fence.
 * @param {string} text
 * @returns {string}
 */
export function stripHtmlComments(text) {
  const src = normalizeNewlines(text)
  let out = ''
  let i = 0
  let fenceChar = ''
  let fenceLen = 0
  while (i < src.length) {
    const atLineStart = i === 0 || src[i - 1] === '\n'
    if (atLineStart) {
      const nl = src.indexOf('\n', i)
      const lineEnd = nl === -1 ? src.length : nl
      const line = src.slice(i, lineEnd)
      if (fenceChar === '') {
        const open = matchFenceOpen(line)
        if (open !== undefined) {
          fenceChar = open.char
          fenceLen = open.len
          out += src.slice(i, nl === -1 ? src.length : nl + 1)
          i = nl === -1 ? src.length : nl + 1
          continue
        }
      } else {
        if (isFenceClose(line, fenceChar, fenceLen)) {
          fenceChar = ''
          fenceLen = 0
        }
        out += src.slice(i, nl === -1 ? src.length : nl + 1)
        i = nl === -1 ? src.length : nl + 1
        continue
      }
    }
    if (src[i] === '\\' && i + 1 < src.length) {
      out += src[i] + src[i + 1]
      i += 2
      continue
    }
    if (src[i] === '`') {
      const span = matchCodeSpan(src, i)
      if (span !== undefined) {
        out += src.slice(i, span.end)
        i = span.end
        continue
      }
      while (i < src.length && src[i] === '`') {
        out += src[i]
        i += 1
      }
      continue
    }
    if (src.startsWith('<!--', i)) {
      const closeIdx = src.indexOf('-->', i + 4)
      const end = closeIdx === -1 ? src.length : closeIdx + 3
      out += src.slice(i, end).replace(/[^\n]/g, '')
      i = end
      continue
    }
    out += src[i]
    i += 1
  }
  return out
}

/**
 * Strip non-prose CommonMark blocks in canonical order: HTML comments first (so a ` ``` `
 * line inside a comment cannot open a bogus fence), then fenced code blocks.
 * @param {string} text
 * @returns {string}
 */
export function stripMarkdownNonProse(text) {
  return stripFencedCodeBlocks(stripHtmlComments(text))
}

/**
 * Find the closing index of a CommonMark backtick run starting at `start` (where `text[start] === '`'`).
 * Returns `{ end, inner }` where `end` is the index immediately after the closing backticks,
 * or `undefined` if unclosed (within the same paragraph — never crosses a blank line or a fenced
 * code block opener).
 * @param {string} text
 * @param {number} start
 * @returns {{ end: number, inner: string } | undefined}
 */
function matchCodeSpan(text, start) {
  let len = 0
  while (start + len < text.length && text[start + len] === '`') len += 1
  let i = start + len
  while (i < text.length) {
    if (text[i] === '\n') {
      if (text[i + 1] === '\n') return undefined
      const nextLineStart = i + 1
      const nextNl = text.indexOf('\n', nextLineStart)
      const nextLine = text.slice(nextLineStart, nextNl === -1 ? text.length : nextNl)
      if (matchFenceOpen(nextLine) !== undefined) return undefined
    }
    if (text[i] === '`') {
      let run = 0
      while (i + run < text.length && text[i + run] === '`') run += 1
      if (run === len) {
        const rawInner = text.slice(start + len, i)
        // CommonMark: strip one single leading+trailing space when non-empty and not all spaces.
        const inner = rawInner.length >= 2 && rawInner.startsWith(' ') && rawInner.endsWith(' ') && /[^ ]/.test(rawInner)
          ? rawInner.slice(1, -1)
          : rawInner
        return { end: i + run, inner }
      }
      i += run
      continue
    }
    i += 1
  }
  return undefined
}

/**
 * Strip all CommonMark inline code spans (single and multi-backtick) from `text`,
 * honoring backslash-escaped backticks (`\``) outside code spans and preserving newlines
 * inside stripped multi-line spans so line structure stays intact.
 * @param {string} text
 * @returns {string}
 */
export function stripInlineCodeSpans(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text[i] === '\\' && i + 1 < text.length) {
      out += text[i] + text[i + 1]
      i += 2
      continue
    }
    if (text[i] === '`') {
      const span = matchCodeSpan(text, i)
      if (span !== undefined) {
        out += text.slice(i, span.end).replace(/[^\n]/g, '')
        i = span.end
        continue
      }
      // Unclosed backtick run: emit the full run literally so a shorter sub-run isn't misparsed.
      while (i < text.length && text[i] === '`') {
        out += text[i]
        i += 1
      }
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

/**
 * Extract the decoded inner text of every CommonMark inline code span in `text` (outside fences),
 * honoring backslash-escaped backticks (`\``) outside code spans.
 * @param {string} text
 * @returns {string[]}
 */
export function extractInlineCodeSpans(text) {
  const prose = stripMarkdownNonProse(text)
  /** @type {string[]} */
  const spans = []
  let i = 0
  while (i < prose.length) {
    if (prose[i] === '\\' && i + 1 < prose.length) {
      i += 2
      continue
    }
    if (prose[i] === '`') {
      const span = matchCodeSpan(prose, i)
      if (span !== undefined) {
        spans.push(span.inner)
        i = span.end
        continue
      }
      while (i < prose.length && prose[i] === '`') i += 1
      continue
    }
    i += 1
  }
  return spans
}

/** @param {string} label */
function normalizeRefLabel(label) {
  return label.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Parse an inline link destination starting immediately after `(`.
 * Supports `<angle-bracket destinations>`, balanced parentheses in bare URLs,
 * and optional CommonMark titles (`"..."`, `'...'`, `(...)`).
 * @param {string} text
 * @param {number} openParenIndex
 * @returns {{ dest: string, end: number } | undefined}
 */
function parseInlineDestination(text, openParenIndex) {
  let i = openParenIndex + 1
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1
  if (text[i] === '\n') {
    i += 1
    while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1
  }
  if (i >= text.length) return undefined

  let dest = ''
  if (text[i] === '<') {
    i += 1
    const start = i
    while (i < text.length && text[i] !== '>' && text[i] !== '\n' && text[i] !== '<') {
      if (text[i] === '\\' && i + 1 < text.length) i += 2
      else i += 1
    }
    if (text[i] !== '>') return undefined
    dest = text.slice(start, i)
    i += 1
  } else {
    const start = i
    let parenDepth = 0
    while (i < text.length) {
      const c = text[i]
      if (c === '\\' && i + 1 < text.length) { i += 2; continue }
      if (c === ' ' || c === '\t' || c === '\n') break
      if (c === '(') { parenDepth += 1; i += 1; continue }
      if (c === ')') {
        if (parenDepth === 0) break
        parenDepth -= 1
        i += 1
        continue
      }
      i += 1
    }
    dest = text.slice(start, i)
  }

  // Skip optional whitespace and optional title ("...", '...', (...)) before closing `)`.
  while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n')) i += 1
  if (text[i] === '"' || text[i] === "'" || text[i] === '(') {
    const closeChar = text[i] === '(' ? ')' : text[i]
    i += 1
    while (i < text.length && text[i] !== closeChar) {
      if (text[i] === '\\' && i + 1 < text.length) i += 2
      else i += 1
    }
    if (text[i] !== closeChar) return undefined
    i += 1
    while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n')) i += 1
  }
  if (text[i] !== ')') return undefined
  return { dest, end: i + 1 }
}

/**
 * Find the closing `]` matching `[` at `openBracket`, handling nested `[...]` and inline code spans.
 * Never crosses a blank line.
 * @param {string} text
 * @param {number} openBracket
 * @returns {number}
 */
function findClosingBracket(text, openBracket) {
  let depth = 0
  let i = openBracket
  while (i < text.length) {
    const c = text[i]
    if (c === '\\' && i + 1 < text.length) { i += 2; continue }
    if (c === '\n' && text[i + 1] === '\n') return -1
    if (c === '`') {
      const span = matchCodeSpan(text, i)
      if (span !== undefined) { i = span.end; continue }
      while (i < text.length && text[i] === '`') i += 1
      continue
    }
    if (c === '[') depth += 1
    else if (c === ']') {
      depth -= 1
      if (depth === 0) return i
    }
    i += 1
  }
  return -1
}

const REF_DEF_TITLE_OPT = '(?:[ \\t]+(?:"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|\\((?:\\\\.|[^()\\\\\\n])*\\)))?'
const REF_DEF_SINGLE = new RegExp(`^[ ]{0,3}\\[([^\\]\\n]+)\\]:[ \\t]*(?:<([^>\\n]+)>|([^\\s<>]+))${REF_DEF_TITLE_OPT}[ \\t]*$`)
const REF_DEF_LABEL_ONLY = /^[ ]{0,3}\[([^\]\n]+)\]:[ \t]*$/
const REF_DEF_CONT_DEST = new RegExp(`^[ \\t]*(?:<([^>\\n]+)>|([^\\s<>]+))${REF_DEF_TITLE_OPT}[ \\t]*$`)

/**
 * Check whether index `idx` sits at column 0..3 (preceded only by 0..3 spaces on its line).
 * @param {string} str
 * @param {number} idx
 * @returns {boolean}
 */
function isAtLineStartCol0To3(str, idx) {
  const prevNl = str.lastIndexOf('\n', idx - 1)
  const lineStart = prevNl === -1 ? 0 : prevNl + 1
  if (idx - lineStart > 3) return false
  for (let p = lineStart; p < idx; p += 1) {
    if (str[p] !== ' ') return false
  }
  return true
}

/**
 * Extract Markdown links from `text` (outside HTML comments, fenced code blocks, and inline code spans).
 * Handles inline links with titles, `<angle-bracket>` destinations, nested brackets & backticked
 * labels, nested images inside link labels (`[![alt](img)](url)`), and full/collapsed/shortcut
 * reference-style links (including CommonMark §4.7 two-line definitions and mid-line `[ref]:`).
 * @param {string} text
 * @param {{ stripComments?: boolean }} [options]
 * @returns {Array<{ target: string, raw: string, kind: 'inline' | 'reference' }>}
 */
export function extractMarkdownLinks(text, { stripComments = true } = {}) {
  const body = stripComments ? stripMarkdownNonProse(text) : stripFencedCodeBlocks(text)

  // First pass: collect CommonMark §4.7 link reference definitions (`[ref]: dest "opt"` or two-line `[ref]:\n  dest`).
  /** @type {Map<string, string>} */
  const refDefs = new Map()
  const refDefLineRanges = /** @type {Array<[number, number]>} */ ([])
  const lines = body.split('\n')
  let offset = 0
  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li] ?? ''
    const defMatch = REF_DEF_SINGLE.exec(line)
    if (defMatch !== null) {
      const key = normalizeRefLabel(defMatch[1] ?? '')
      const dest = (defMatch[2] ?? defMatch[3] ?? '').trim()
      if (key !== '' && dest !== '' && !refDefs.has(key)) refDefs.set(key, dest)
      refDefLineRanges.push([offset, offset + line.length])
      offset += line.length + 1
      continue
    }
    const labelOnly = REF_DEF_LABEL_ONLY.exec(line)
    if (labelOnly !== null && li + 1 < lines.length) {
      const nextLine = lines[li + 1] ?? ''
      const contMatch = REF_DEF_CONT_DEST.exec(nextLine)
      if (contMatch !== null) {
        const key = normalizeRefLabel(labelOnly[1] ?? '')
        const dest = (contMatch[1] ?? contMatch[2] ?? '').trim()
        if (key !== '' && dest !== '' && !refDefs.has(key)) refDefs.set(key, dest)
        const nextOffset = offset + line.length + 1
        refDefLineRanges.push([offset, offset + line.length], [nextOffset, nextOffset + nextLine.length])
        offset = nextOffset + nextLine.length + 1
        li += 1
        continue
      }
    }
    offset += line.length + 1
  }

  /** @param {number} idx */
  const inRefDefLine = (idx) => refDefLineRanges.some(([s, e]) => idx >= s && idx < e)

  /** @type {Array<{ target: string, raw: string, kind: 'inline' | 'reference' }>} */
  const links = []
  /** @param {string} raw @param {'inline' | 'reference'} kind */
  const pushLink = (raw, kind) => {
    const trimmed = raw.trim()
    if (trimmed === '') return
    const target = trimmed.split('#')[0] ?? ''
    links.push({ target, raw: trimmed, kind })
  }

  /**
   * Scan `[start, end)` for Markdown links (or nested image links only when `imagesOnly` is true).
   * @param {number} start
   * @param {number} end
   * @param {boolean} imagesOnly
   */
  const scanRange = (start, end, imagesOnly) => {
    let i = start
    while (i < end) {
      if (body[i] === '\\' && i + 1 < end) { i += 2; continue }
      if (body[i] === '`') {
        const span = matchCodeSpan(body, i)
        if (span !== undefined && span.end <= end) { i = span.end; continue }
        while (i < end && body[i] === '`') i += 1
        continue
      }
      const isImageTrigger = body[i] === '!' && i + 1 < end && body[i + 1] === '['
      const bracketIdx = imagesOnly ? (isImageTrigger ? i + 1 : -1) : (body[i] === '[' ? i : -1)
      if (bracketIdx !== -1 && !inRefDefLine(bracketIdx)) {
        const close = findClosingBracket(body, bracketIdx)
        if (close > bracketIdx && close < end) {
          const label = body.slice(bracketIdx + 1, close)
          const next = close + 1 < end ? body[close + 1] : undefined
          if (next === '(') {
            const parsed = parseInlineDestination(body, close + 1)
            if (parsed !== undefined && parsed.end <= end) {
              pushLink(parsed.dest, 'inline')
              if (!imagesOnly && label.includes('![')) scanRange(bracketIdx + 1, close, true)
              i = parsed.end
              continue
            }
          } else if (next === '[') {
            const refClose = findClosingBracket(body, close + 1)
            if (refClose > close + 1 && refClose < end) {
              const rawRef = body.slice(close + 2, refClose)
              const key = normalizeRefLabel(rawRef === '' ? label : rawRef)
              const dest = refDefs.get(key)
              if (dest !== undefined) {
                pushLink(dest, 'reference')
                if (!imagesOnly && label.includes('![')) scanRange(bracketIdx + 1, close, true)
                i = refClose + 1
                continue
              }
            }
          } else if (next !== ':' || !isAtLineStartCol0To3(body, bracketIdx)) {
            const key = normalizeRefLabel(label)
            const dest = refDefs.get(key)
            if (dest !== undefined) {
              pushLink(dest, 'reference')
              if (!imagesOnly && label.includes('![')) scanRange(bracketIdx + 1, close, true)
              i = close + 1
              continue
            }
          }
        }
      }
      i += 1
    }
  }

  scanRange(0, body.length, false)
  return links
}

/**
 * Count consecutive backslashes immediately preceding index `idx` in `str`.
 * @param {string} str
 * @param {number} idx
 * @returns {number}
 */
function countPrecedingBackslashes(str, idx) {
  let count = 0
  for (let i = idx - 1; i >= 0 && str[i] === '\\'; i -= 1) count += 1
  return count
}

/**
 * Split one Markdown table row into trimmed cell strings, honoring escaped pipes (`\|`)
 * while not misclassifying an escaped backslash before a real delimiter (`\\|`).
 * @param {string} row
 * @returns {string[]}
 */
export function splitMarkdownTableRow(row) {
  let trimmed = row.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && countPrecedingBackslashes(trimmed, trimmed.length - 1) % 2 === 0) {
    trimmed = trimmed.slice(0, -1)
  }
  /** @type {string[]} */
  const cells = []
  let current = ''
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '|') {
      if (countPrecedingBackslashes(trimmed, i) % 2 === 1) {
        // Odd number of backslashes: the immediately preceding `\` escapes this pipe.
        current = `${current.slice(0, -1)}|`
        continue
      }
      cells.push(current.trim())
      current = ''
      continue
    }
    current += trimmed[i]
  }
  cells.push(current.trim())
  return cells
}

/**
 * Parse Markdown pipe tables inside a section (already fence-stripped).
 * Accepts GFM §4.10 delimiter cells with 1 or more hyphens (`-+`).
 * @param {string} section
 * @returns {Array<{ headers: string[], rows: string[][] }>}
 */
export function parseMarkdownTables(section) {
  const lines = normalizeNewlines(section).split('\n')
  /** @type {Array<{ headers: string[], rows: string[][] }>} */
  const tables = []
  const isSep = (/** @type {string} */ line) => /^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(line.trim())
  let i = 0
  while (i + 1 < lines.length) {
    const headerLine = lines[i] ?? ''
    const sepLine = lines[i + 1] ?? ''
    if (headerLine.includes('|') && isSep(sepLine)) {
      const headers = splitMarkdownTableRow(headerLine)
      /** @type {string[][]} */
      const rows = []
      i += 2
      while (i < lines.length) {
        const line = lines[i] ?? ''
        if (!line.trim().includes('|') || line.trim() === '') break
        rows.push(splitMarkdownTableRow(line))
        i += 1
      }
      tables.push({ headers, rows })
      continue
    }
    i += 1
  }
  return tables
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
