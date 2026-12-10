/**
 * Shared variable-length CommonMark code-fence line scanner for verification & extraction gates.
 *
 * Handles CRLF line endings and backtick/tilde fences of length >= 3 (e.g., 4-backtick outer
 * fences containing 3-backtick inner examples never close prematurely).
 *
 * @module cabinet-core/verify/markdown-scan
 */

export interface ScannedMarkdownLine {
  readonly lineNumber: number
  readonly raw: string
  readonly trimmed: string
  readonly inFence: boolean
}

const FENCE_RE = /^(`{3,}|~{3,})(.*)$/u

/** Scan markdown lines with accurate variable-length fence tracking. */
export function scanMarkdownLines(markdown: string): readonly ScannedMarkdownLine[] {
  const lines = markdown.split(/\r?\n/u)
  const out: ScannedMarkdownLine[] = []
  let fence: { readonly char: string; readonly len: number } | undefined

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? ''
    const trimmed = raw.trim()
    const m = FENCE_RE.exec(trimmed)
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
