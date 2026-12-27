/**
 * Deliverable cross-consistency gates (BUG-100/102): relative-link reachability,
 * table-label ↔ target-filename numbering agreement, and numbered-sequence
 * continuity across a deliverable directory.
 *
 * Failure semantics (owner decision 2026-11-30): a broken relative link or a
 * label whose `NN-` prefix disagrees with the target file's `NN-` prefix FAILS
 * verification — both actively mislead a reader. A numbering gap (e.g. `04` then
 * `06`) only WARNS: merging two planned files is legitimate as long as the merge
 * is recorded in the directory README, and the warning keeps the gap visible.
 *
 * @module src/core/verify/links
 */
import { isInsideDir, resolveCanonicalSync } from '../ifc/paths.ts'
import { statBoundaryPath } from '../safety/fs.ts'
import {
  collectMarkdownLinkDefinitions,
  extractMarkdownLinks,
  isLinkDefinitionLine,
  maskMultilineInlineCodeSpans,
  scanMarkdownLines,
  stripHtmlCommentsFromLines,
} from './markdown-scan.ts'

export interface LinkProblem {
  /** 1-based line number inside the checked markdown file. */
  readonly line: number
  readonly label: string
  readonly target: string
  readonly reason: 'missing' | 'mismatch'
}

// BUG-987: only http(s):, mailto:, and same-document #anchors are external/exempt.
// `file:`, other schemes, and absolute `/...` paths must never be silently skipped.
const EXTERNAL_TARGET_RE = /^(?:https?:|mailto:|#)/iu
const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/iu
const LABEL_NUMBER_RE = /^(\d{2})\s*[-—–_]\s*/
const FILE_NUMBER_RE = /^(\d{2})[-—–_]/

function basename(p: string): string {
  const parts = p.split('/')
  return parts[parts.length - 1] ?? p
}

/**
 * Check one markdown document's relative links against the directory that holds it.
 * @param markdown - The deliverable markdown text.
 * @param baseDir - Absolute directory the markdown file lives in (relative links resolve here).
 * @returns Problems in document order; `missing` targets and `NN-` label/target mismatches.
 */
/** Decode a URL fragment without ever throwing: a literal `%` is a legal filename (BUG-141). */
function safeDecode(value: string): string {
  try { return decodeURIComponent(value) } catch { return value }
}

export function checkRelativeLinks(markdown: string, baseDir: string): { readonly problems: readonly LinkProblem[] } {
  const problems: LinkProblem[] = []
  const scanned = scanMarkdownLines(markdown)
  const uncommented = stripHtmlCommentsFromLines(scanned)
  const { definitions: linkDefs, consumedLineIndices } = collectMarkdownLinkDefinitions(scanned, uncommented)
  const visibleLines = maskMultilineInlineCodeSpans(uncommented)
  const root = resolveCanonicalSync(baseDir, '/')
  for (let i = 0; i < scanned.length; i += 1) {
    const entry = scanned[i]
    if (entry === undefined || entry.inFence) continue
    if (consumedLineIndices.has(i)) continue
    const scanLine = visibleLines[i] ?? ''
    if (isLinkDefinitionLine(scanLine)) continue
    for (const link of extractMarkdownLinks(scanLine, linkDefs)) {
      const label = link.label
      const raw = (link.target.split('#')[0]?.split('?')[0] ?? '').replace(/:L\d+(?:-L?\d+)?$/iu, '')
      if (raw === '' || EXTERNAL_TARGET_RE.test(raw)) continue
      if (URI_SCHEME_RE.test(raw)) {
        problems.push({ line: entry.lineNumber, label, target: raw, reason: 'missing' })
        continue
      }
      const target = safeDecode(raw)
      const resolved = resolveCanonicalSync(target, root)
      // A link that leaves the bundle via `..` or symlink (or points to a directory) is not a shipped file (BUG-141, BUG-192).
      let isFile = false
      if (isInsideDir(resolved, root)) {
        const targetStat = statBoundaryPath(resolved, 'relative link target')
        isFile = targetStat.kind === 'ok' && targetStat.value.kind === 'file'
      }
      if (!isFile) {
        problems.push({ line: entry.lineNumber, label, target: raw, reason: 'missing' })
        continue
      }
      const labelNum = LABEL_NUMBER_RE.exec(label)?.[1]
      const fileNum = FILE_NUMBER_RE.exec(basename(target))?.[1]
      if (labelNum !== undefined && fileNum !== undefined && labelNum !== fileNum) {
        problems.push({ line: entry.lineNumber, label, target: raw, reason: 'mismatch' })
      }
    }
  }
  return { problems }
}

/**
 * Check a deliverable directory's `NN-…` files for numbering gaps.
 * @param fileNames - Directory entries (names only, any mix).
 * @returns `missing` holds each absent two-digit slot between the first and last
 *          present number (e.g. `['05']` for `00 01 02 03 04 06 07`). Documented
 *          merges are legitimate — the caller reports these as warnings, not failures.
 */
export function checkSequenceContinuity(fileNames: readonly string[]): { readonly missing: readonly string[] } {
  const numbers = new Set<number>()
  let max = -1
  let min = Number.MAX_SAFE_INTEGER
  for (const name of fileNames) {
    const m = FILE_NUMBER_RE.exec(name)
    if (m === null) continue
    const n = Number(m[1])
    if (n < 0 || n > 98) continue
    numbers.add(n)
    if (n > max) max = n
    if (n < min) min = n
  }
  if (max < 0 || min === Number.MAX_SAFE_INTEGER) return { missing: [] }
  const missing: string[] = []
  for (let n = min; n <= max; n += 1) {
    if (!numbers.has(n)) missing.push(String(n).padStart(2, '0'))
  }
  return { missing }
}
