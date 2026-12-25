/**
 * The parsing owner: JSON and YAML text becomes a value or a `corrupt` result, never a throw and
 * never a `null` that a caller might pass on.
 *
 * Two failure classes are kept apart on purpose: *syntax* (not valid JSON/YAML) and *shape*
 * (valid syntax that does not match the caller's contract). Both surface as `corrupt` with a
 * reason naming which one it was.
 *
 * @module src/core/safety/parse
 */

import { parse as parseYaml } from 'yaml'
import { corrupt, ok, type ReadResult } from './result.ts'

/** A guard that narrows an unknown parsed value to the caller's shape. */
export type ShapeGuard<T> = (value: unknown) => value is T

/** Parse JSON text into a caller-validated shape. */
export function parseJson<T>(text: string, guard: ShapeGuard<T>): ReadResult<T> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    return corrupt(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  return shape(value, guard)
}

/** Parse one YAML document into a caller-validated shape (multi-document streams are refused). */
export function parseYamlDocument<T>(text: string, guard: ShapeGuard<T>): ReadResult<T> {
  let value: unknown
  try {
    value = parseYaml(text)
  } catch (error) {
    return corrupt(`invalid YAML: ${error instanceof Error ? error.message : String(error)}`)
  }
  return shape(value, guard)
}

function shape<T>(value: unknown, guard: ShapeGuard<T>): ReadResult<T> {
  if (value === null || value === undefined) return corrupt('the document is empty (null); an empty file is not a valid document')
  if (typeof value !== 'object') return corrupt(`the document is a ${typeof value}, not a mapping or sequence`)
  return guard(value) ? ok(value) : corrupt('the document does not match the expected shape')
}

/** Whether a parsed value is a plain record (not an array, not null). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a parsed value is an array of unknown items. */
export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

const INLINE_FENCED_JSON_SCAN_RE = /(`{3,}|~{3,})(?:json)?(?:[ \t]+|\r?\n)([\s\S]*?)[ \t]*\1/gidu
const OPEN_FENCE_LINE_RE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/u
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/u

function isJsonOrPlainInfoString(info: string): boolean {
  const token = info.trim().split(/\s+/u)[0]?.toLowerCase() ?? ''
  return token === '' || token === 'json' || token === 'jsonc'
}

/**
 * Blank out characters that belong to an indented code block or any line-start fence (regardless
 * of its info string), keeping offsets and line breaks intact. Used so the inline-fence fallback
 * never reads a JSON example from code.
 */
function maskMarkdownCode(raw: string): string {
  const parts = raw.split(/(\r?\n)/u)
  let openChar: '`' | '~' | undefined
  let openLen = 0
  let inParagraph = false
  for (let li = 0; li < parts.length; li += 2) {
    const line = parts[li] ?? ''
    if (openChar !== undefined) {
      const closeRe = openChar === '`' ? /^ {0,3}(`{3,})[ \t]*$/u : /^ {0,3}(~{3,})[ \t]*$/u
      const cm = closeRe.exec(line)
      if (cm !== null && (cm[1]?.length ?? 0) >= openLen) openChar = undefined
      parts[li] = line.replace(/[^\r\n]/gu, ' ')
      continue
    }
    if (line.trim() === '') {
      inParagraph = false
      continue
    }
    const indent = /^ */u.exec(line)?.[0].length ?? 0
    if (indent >= 4 && !inParagraph) {
      parts[li] = line.replace(/[^\r\n]/gu, ' ')
      continue
    }
    const opening = OPEN_FENCE_LINE_RE.exec(line)
    if (opening !== null) {
      const marker = opening[1] ?? ''
      const info = opening[2] ?? ''
      if (!(marker.startsWith('`') && info.includes('`'))) {
        openChar = marker.startsWith('`') ? '`' : '~'
        openLen = marker.length
        inParagraph = false
        parts[li] = line.replace(/[^\r\n]/gu, ' ')
        continue
      }
    }
    inParagraph = !ATX_HEADING_RE.test(line)
  }
  return parts.join('')
}

/**
 * Extract fenced Markdown code blocks using a CommonMark §4.5 stateful line scanner:
 * - Homogeneous fence chars only (all `` ` `` or all `~`, never mixed `` `~` ``).
 * - Closing fence uses the SAME char with length >= opening length and up to 3 leading spaces.
 * - Also falls back to single-line / inline-closed fences (` ```json {...} ``` `) when no
 *   multi-line block matched, preserving backward compatibility with compact LLM output.
 */
function collectFencedJsonBlocks(raw: string): readonly { readonly body: string; readonly coversWhole: boolean }[] {
  const trimmed = raw.trim()
  if (trimmed === '') return []
  const lines = raw.split(/\r?\n/u)
  const blocks: Array<{ readonly body: string; readonly coversWhole: boolean }> = []
  let openChar: '`' | '~' | undefined
  let openLen = 0
  let openIsJson = false
  let openLine = -1
  let bodyLines: string[] = []

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (openChar === undefined) {
      const m = OPEN_FENCE_LINE_RE.exec(line)
      if (m === null) continue
      const marker = m[1] ?? ''
      const info = m[2] ?? ''
      // CommonMark §4.5: backtick info strings cannot contain backticks (prevents inline fences
      // like `` ```json {"a":1} ``` `` from mis-opening a multi-line block).
      if (marker.startsWith('`') && info.includes('`')) continue
      openChar = marker.startsWith('`') ? '`' : '~'
      openLen = marker.length
      openIsJson = isJsonOrPlainInfoString(info)
      openLine = i
      bodyLines = []
    } else {
      const closeRe = openChar === '`' ? /^ {0,3}(`{3,})[ \t]*$/u : /^ {0,3}(~{3,})[ \t]*$/u
      const cm = closeRe.exec(line)
      if (cm !== null && (cm[1]?.length ?? 0) >= openLen) {
        if (openIsJson) {
          const beforeEmpty = lines.slice(0, openLine).every(l => l.trim() === '')
          const afterEmpty = lines.slice(i + 1).every(l => l.trim() === '')
          blocks.push({ body: bodyLines.join('\n').trim(), coversWhole: beforeEmpty && afterEmpty })
        }
        openChar = undefined
        openLen = 0
        openIsJson = false
        openLine = -1
        bodyLines = []
      } else {
        bodyLines.push(line)
      }
    }
  }

  if (blocks.length === 0) {
    // BUG-1060: an inline-closed fence can follow prose (`Result: ```json {...} ``` `) and is
    // still a fence. The anchored regex only saw whole-string inline fences, so this R7 regression
    // silently dropped HTTP-200 `ok:false` envelopes. Scan non-anchored occurrences instead.
    // Code regions (indented blocks, non-JSON fences) are masked before searching so a JSON
    // example inside them is not mistaken for a tool payload. Offsets stay identical to `raw`.
    const masked = maskMarkdownCode(raw)
    const trimStart = raw.length - raw.trimStart().length
    const trimEnd = raw.trimEnd().length
    for (const match of raw.matchAll(INLINE_FENCED_JSON_SCAN_RE)) {
      const body = match[2]
      const bodySpan = match.indices?.[2]
      if (body === undefined || bodySpan === undefined) continue
      // Only the opening marker decides whether this is an inline fence in prose. The closing
      // marker of a multiline inline fence may itself look like a line-start fence in `masked`.
      const matchStart = match.index
      const marker = match[1] ?? ''
      if (masked.slice(matchStart, matchStart + marker.length) !== marker) continue
      const matchedText = match[0]
      blocks.push({
        body: raw.slice(bodySpan[0], bodySpan[1]).trim(),
        coversWhole: matchStart === trimStart && matchStart + matchedText.length === trimEnd,
      })
    }
  }
  return blocks
}

/**
 * Strip a wrapping Markdown code fence (CommonMark §4.5 backtick/tilde fences or inline single-line
 * fence, optional `json` tag) around a JSON payload. Single authoritative fence parser shared by
 * consolidation, DREAM, and silent-MCP-failure detection (M6 SSOT).
 */
export function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim()
  const blocks = collectFencedJsonBlocks(raw)
  const whole = blocks.find(b => b.coversWhole)
  return whole !== undefined ? whole.body : trimmed
}

/** Parse a raw or Markdown-fenced JSON payload into a typed {@link ReadResult}. */
export function parseFencedJson(raw: string): ReadResult<unknown> {
  const candidate = stripJsonCodeFence(raw)
  try {
    return ok(JSON.parse(candidate))
  } catch (error) {
    return corrupt(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Extract the first valid plain JSON object from raw text or any embedded Markdown JSON fence.
 * Used for inspecting tool responses that may wrap JSON inside prose or variable-length fences.
 */
export function extractFirstFencedJsonObject(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  const candidates: string[] = [trimmed]
  for (const block of collectFencedJsonBlocks(raw)) {
    if (block.body !== '' && !candidates.includes(block.body)) {
      candidates.push(block.body)
    }
  }
  for (const candidate of candidates) {
    if (!candidate.startsWith('{')) continue
    try {
      const parsed: unknown = JSON.parse(candidate)
      if (isRecord(parsed)) return parsed
    } catch {
      // Ignore prose that happens to begin with `{`
    }
  }
  return undefined
}
