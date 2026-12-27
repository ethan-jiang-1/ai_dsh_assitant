/**
 * Client compatibility exports for the shared CommonMark fence scanner.
 *
 * The fence/comment/paragraph state machine now has one owner:
 * `src/shared/markdown-scan.ts`. This module keeps the client-facing helper surface.
 */
import { scanMarkdownLines, type ScannedMarkdownLine } from '../../shared/markdown-scan.ts'

export type MarkdownFenceLineState = ScannedMarkdownLine
export const scanMarkdownFenceLines = scanMarkdownLines
export { maskMultilineInlineCodeSpans } from '../../shared/markdown-scan.ts'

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
  if (marker[0] === '`' && info.includes('`')) return undefined
  return { char: marker[0] as '`' | '~', len: marker.length }
}

/** True when `line` closes `fence` (same character, at least as many markers, nothing else). */
export function closesMarkdownFence(line: string, fence: MarkdownFence): boolean {
  const m = FENCE_CLOSE_RE.exec(line)
  const marker = m?.[1]
  return marker != null && marker[0] === fence.char && marker.length >= fence.len
}
