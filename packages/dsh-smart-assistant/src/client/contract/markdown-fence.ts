/**
 * Shared variable-length CommonMark fenced-code helpers for client readers.
 * One source of truth so `MarkdownSafe`, `stripUnsafeHtml` and the reader's section parser
 * agree on backtick/tilde fences of length >= 3 (BUG-1052).
 */
export interface MarkdownFence {
  readonly char: '`' | '~'
  readonly len: number
}

// CommonMark §4.5: fenced code blocks allow only 0-3 leading ASCII spaces.
const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/u
const FENCE_CLOSE_RE = /^[ ]{0,3}(`{3,}|~{3,})\s*$/u

/** Return the fence opened by `line`, or `undefined` when the line does not open one. */
export function openMarkdownFence(line: string): MarkdownFence | undefined {
  const m = FENCE_OPEN_RE.exec(line)
  const marker = m?.[1]
  if (marker == null) return undefined
  const info = m?.[2] ?? ''
  // CommonMark: backtick fence info strings cannot contain backticks.
  if (marker[0] === '`' && info.includes('`')) return undefined
  return { char: marker[0] as '`' | '~', len: marker.length }
}

/** True when `line` closes `fence` (same character, at least as many markers, nothing else). */
export function closesMarkdownFence(line: string, fence: MarkdownFence): boolean {
  const m = FENCE_CLOSE_RE.exec(line)
  const marker = m?.[1]
  return marker != null && marker[0] === fence.char && marker.length >= fence.len
}

// Container prefixes mirrored from `core/verify/markdown-scan.ts` so the client reader sees
// blockquote/list fences and indented code the same way the host gate does.
const QUOTE_PREFIX_RE = /^(?: {0,3}> ?)+/u
const LIST_MARKER_RE = /^( {0,3})([-+*]|\d{1,9}[.)])(?=[ \t]|$)/u
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/u

export interface MarkdownFenceLineState {
  readonly inFence: boolean
  /** Container-stripped content (blockquote/list prefixes removed). */
  readonly content: string
}

function quoteView(raw: string): { readonly body: string; readonly depth: number } {
  const prefix = QUOTE_PREFIX_RE.exec(raw)?.[0] ?? ''
  return { body: raw.slice(prefix.length), depth: (prefix.match(/>/gu) ?? []).length }
}

/**
 * Track fenced/indented code across markdown lines, including blockquote/list containers.
 * Mirrors the host `scanMarkdownLines()` fence state machine (minus comment/paragraph
 * bookkeeping) so client comment stripping and section parsing agree with the host gate.
 */
export function scanMarkdownFenceLines(markdown: string): readonly MarkdownFenceLineState[] {
  const lines = markdown.split(/\r?\n/u)
  const result: MarkdownFenceLineState[] = []
  const openLists: number[] = []
  let active: { readonly fence: MarkdownFence; readonly quote: number; readonly lists: number } | undefined
  let paragraph = false
  for (const raw of lines) {
    const { body, depth } = quoteView(raw)
    const blank = body.trim() === ''
    const leading = /^ */u.exec(body)?.[0].length ?? 0
    if (!blank) {
      while (openLists.length > 0 && leading < (openLists[openLists.length - 1] ?? 0)) openLists.pop()
    }
    let container = 0
    for (const indent of openLists) if (leading >= indent) container = indent
    const text = body.slice(container)
    const indent = leading - container

    if (active !== undefined) {
      if (depth >= active.quote && openLists.length >= active.lists) {
        result.push({ inFence: true, content: text })
        if (closesMarkdownFence(text, active.fence)) active = undefined
        continue
      }
      active = undefined
    }

    if (indent >= 4 && !paragraph) {
      result.push({ inFence: true, content: text })
      continue
    }

    let fenceText = text
    const marker = LIST_MARKER_RE.exec(text)
    if (marker !== null) {
      const markerLen = (marker[2] ?? '').length
      const gap = (/^[ \t]*/u.exec(text.slice((marker[1] ?? '').length + markerLen))?.[0] ?? '').length
      const consumed = gap > 4 ? 1 : gap
      openLists.push(leading + markerLen + consumed)
      paragraph = false
      fenceText = text.slice((marker[1] ?? '').length + markerLen + consumed)
    }
    const opened = openMarkdownFence(fenceText)
    if (opened !== undefined) {
      active = { fence: opened, quote: depth, lists: openLists.length }
      result.push({ inFence: true, content: text })
      paragraph = false
      continue
    }

    result.push({ inFence: false, content: text })
    paragraph = !blank && !ATX_HEADING_RE.test(text)
  }
  return result
}

function maskCodeSpans(block: string): string {
  const chars = block.split('')
  let i = 0
  while (i < chars.length) {
    if (chars[i] !== '`') { i += 1; continue }
    let openEnd = i
    while (chars[openEnd] === '`') openEnd += 1
    const width = openEnd - i
    let probe = openEnd
    let closing = -1
    while (probe < chars.length) {
      if (chars[probe] !== '`') { probe += 1; continue }
      let run = probe
      while (chars[run] === '`') run += 1
      if (run - probe === width) { closing = run; break }
      probe = run
    }
    if (closing === -1) { i = openEnd; continue }
    const span = chars.slice(i, closing).join('')
    if (span.includes('\n')) {
      for (let k = i; k < closing; k += 1) if (chars[k] !== '\n') chars[k] = ' '
    }
    i = closing
  }
  return chars.join('')
}

/**
 * Mask CommonMark inline code spans that cross a line break, preserving line/column offsets.
 * Mirrors the host `maskMultilineInlineCodeSpans()` helper (BUG-1081).
 */
export function maskMultilineInlineCodeSpans(lines: readonly string[]): readonly string[] {
  const masked = [...lines]
  let start = 0
  while (start < lines.length) {
    const first = lines[start] ?? ''
    if (!first.trim() || ATX_HEADING_RE.test(first)) { start += 1; continue }
    let end = start + 1
    while (end < lines.length) {
      const line = lines[end] ?? ''
      if (!line.trim() || ATX_HEADING_RE.test(line) || LIST_MARKER_RE.test(line)) break
      end += 1
    }
    if (end > start + 1) {
      const block = lines.slice(start, end).join('\n')
      const replaced = maskCodeSpans(block)
      if (replaced !== block) {
        replaced.split('\n').forEach((part, offset) => { masked[start + offset] = part })
      }
    }
    start = end
  }
  return masked
}
