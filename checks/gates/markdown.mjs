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
      const open = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (open !== null) {
        const marker = open[1] ?? ''
        const info = open[2] ?? ''
        // CommonMark: backtick fence info strings cannot contain backticks (prevents prose
        // lines starting with inline triple-backtick code like ```` ```code``` ```` from opening a fence).
        if (marker[0] === '~' || !info.includes('`')) {
          fenceChar = marker[0] ?? ''
          fenceLen = marker.length
          out.push('')
          continue
        }
      }
      out.push(line)
    } else {
      const close = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
      if (close !== null) {
        const marker = close[1] ?? ''
        if (marker[0] === fenceChar && marker.length >= fenceLen) {
          fenceChar = ''
          fenceLen = 0
        }
      }
      out.push('')
    }
  }
  return out.join('\n')
}

/**
 * Strip HTML comments (`<!-- ... -->`). Call after `stripFencedCodeBlocks`.
 * @param {string} text
 * @returns {string}
 */
export function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '')
}

/**
 * Find the closing index of a CommonMark backtick run starting at `start` (where `text[start] === '`'`).
 * Returns `{ end, inner }` where `end` is the index immediately after the closing backticks,
 * or `undefined` if unclosed (within the same paragraph — never crosses a blank line).
 * @param {string} text
 * @param {number} start
 * @returns {{ end: number, inner: string } | undefined}
 */
function matchCodeSpan(text, start) {
  let len = 0
  while (start + len < text.length && text[start + len] === '`') len += 1
  let i = start + len
  while (i < text.length) {
    if (text[i] === '\n' && text[i + 1] === '\n') return undefined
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
 * Strip all CommonMark inline code spans (single and multi-backtick) from `text`.
 * @param {string} text
 * @returns {string}
 */
export function stripInlineCodeSpans(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text[i] === '`') {
      const span = matchCodeSpan(text, i)
      if (span !== undefined) {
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
 * Extract the decoded inner text of every CommonMark inline code span in `text` (outside fences).
 * @param {string} text
 * @returns {string[]}
 */
export function extractInlineCodeSpans(text) {
  const prose = stripFencedCodeBlocks(text)
  /** @type {string[]} */
  const spans = []
  let i = 0
  while (i < prose.length) {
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

/**
 * Extract Markdown links from `text` (outside fenced code blocks and inline code spans).
 * Handles inline links with titles, `<angle-bracket>` destinations, nested brackets & backticked
 * labels, and full/collapsed/shortcut reference-style links.
 * @param {string} text
 * @param {{ stripComments?: boolean }} [options]
 * @returns {Array<{ target: string, raw: string, kind: 'inline' | 'reference' }>}
 */
export function extractMarkdownLinks(text, { stripComments = false } = {}) {
  let body = stripFencedCodeBlocks(text)
  if (stripComments) body = stripHtmlComments(body)

  // First pass: collect CommonMark link reference definitions (`[ref]: dest "opt"`).
  /** @type {Map<string, string>} */
  const refDefs = new Map()
  const refDefLineRanges = /** @type {Array<[number, number]>} */ ([])
  let offset = 0
  for (const line of body.split('\n')) {
    const defMatch = /^[ ]{0,3}\[([^\]\n]+)\]:[ \t]*(?:<([^>\n]+)>|([^\s<>]+))(?=[ \t]*(?:$|["'(]))/.exec(line)
    if (defMatch !== null) {
      const key = normalizeRefLabel(defMatch[1] ?? '')
      const dest = (defMatch[2] ?? defMatch[3] ?? '').trim()
      if (key !== '' && dest !== '' && !refDefs.has(key)) refDefs.set(key, dest)
      refDefLineRanges.push([offset, offset + line.length])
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

  let i = 0
  while (i < body.length) {
    if (body[i] === '\\' && i + 1 < body.length) { i += 2; continue }
    if (body[i] === '`') {
      const span = matchCodeSpan(body, i)
      if (span !== undefined) { i = span.end; continue }
      while (i < body.length && body[i] === '`') i += 1
      continue
    }
    if (body[i] === '[' && !inRefDefLine(i)) {
      const close = findClosingBracket(body, i)
      if (close > i) {
        const label = body.slice(i + 1, close)
        const next = body[close + 1]
        if (next === '(') {
          const parsed = parseInlineDestination(body, close + 1)
          if (parsed !== undefined) {
            pushLink(parsed.dest, 'inline')
            i = parsed.end
            continue
          }
        } else if (next === '[') {
          const refClose = findClosingBracket(body, close + 1)
          if (refClose > close + 1) {
            const rawRef = body.slice(close + 2, refClose)
            const key = normalizeRefLabel(rawRef === '' ? label : rawRef)
            const dest = refDefs.get(key)
            if (dest !== undefined) {
              pushLink(dest, 'reference')
              i = refClose + 1
              continue
            }
          }
        } else if (next !== ':') {
          const key = normalizeRefLabel(label)
          const dest = refDefs.get(key)
          if (dest !== undefined) {
            pushLink(dest, 'reference')
            i = close + 1
            continue
          }
        }
      }
    }
    i += 1
  }
  return links
}

/**
 * Split one Markdown table row into trimmed cell strings, honoring escaped pipes (`\|`).
 * @param {string} row
 * @returns {string[]}
 */
export function splitMarkdownTableRow(row) {
  let trimmed = row.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1)
  /** @type {string[]} */
  const cells = []
  let current = ''
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i += 1
      continue
    }
    if (trimmed[i] === '|') {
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
 * @param {string} section
 * @returns {Array<{ headers: string[], rows: string[][] }>}
 */
export function parseMarkdownTables(section) {
  const lines = normalizeNewlines(section).split('\n')
  /** @type {Array<{ headers: string[], rows: string[][] }>} */
  const tables = []
  const isSep = (/** @type {string} */ line) => /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim())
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
