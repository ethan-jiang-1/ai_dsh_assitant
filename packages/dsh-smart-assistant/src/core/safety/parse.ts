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
import { collectFencedBlocks, maskMarkdownCodeBlocks } from '../../shared/markdown-scan.ts'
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

function isJsonOrPlainInfoString(info: string): boolean {
  const token = info.trim().split(/\s+/u)[0]?.toLowerCase() ?? ''
  return token === '' || token === 'json' || token === 'jsonc'
}

/**
 * Extract fenced Markdown JSON blocks via the shared CommonMark §4.5 scanner, falling back to
 * inline-closed fences (` ```json {...} ``` `) in prose when no multi-line block matched (BUG-1060).
 */
function collectFencedJsonBlocks(raw: string): readonly { readonly body: string; readonly coversWhole: boolean }[] {
  const blocks = collectFencedBlocks(raw)
    .filter(block => isJsonOrPlainInfoString(block.info))
    .map(block => ({ body: block.body, coversWhole: block.coversWhole }))
  if (blocks.length > 0 || raw.trim() === '') return blocks

  // BUG-1060: scan non-anchored inline fences after masking indented/fenced code regions.
  const masked = maskMarkdownCodeBlocks(raw)
  const trimStart = raw.length - raw.trimStart().length
  const trimEnd = raw.trimEnd().length
  const inlineBlocks: Array<{ readonly body: string; readonly coversWhole: boolean }> = []
  for (const match of raw.matchAll(INLINE_FENCED_JSON_SCAN_RE)) {
    const body = match[2]
    const bodySpan = match.indices?.[2]
    if (body === undefined || bodySpan === undefined) continue
    const matchStart = match.index
    const marker = match[1] ?? ''
    if (masked.slice(matchStart, matchStart + marker.length) !== marker) continue
    const matchedText = match[0]
    inlineBlocks.push({
      body: raw.slice(bodySpan[0], bodySpan[1]).trim(),
      coversWhole: matchStart === trimStart && matchStart + matchedText.length === trimEnd,
    })
  }
  return inlineBlocks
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
