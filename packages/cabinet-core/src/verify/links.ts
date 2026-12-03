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
 * @module cabinet-core/verify/links
 */
import { existsSync, statSync } from 'node:fs'
import { isInsideDir, resolveCanonicalSync } from '../ifc/paths.ts'

export interface LinkProblem {
  /** 1-based line number inside the checked markdown file. */
  readonly line: number
  readonly label: string
  readonly target: string
  readonly reason: 'missing' | 'mismatch'
}

const INLINE_LINK_RE = /\[([^\]]*)\]\(([^)\s]+)\)/gu
const EXTERNAL_TARGET_RE = /^(?:[a-z][a-z0-9+.-]*:|#|\/)/iu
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
  const lines = markdown.split(/\r?\n/u)
  const root = resolveCanonicalSync(baseDir, '/')
  let fence: string | undefined
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i]!.trim()
    // Fenced blocks hold examples, not links; inline code holds literals, not targets.
    if (/^(?:```|~~~)/u.test(trimmed)) { fence = fence === undefined ? trimmed.slice(0, 3) : undefined; continue }
    if (fence !== undefined) continue
    INLINE_LINK_RE.lastIndex = 0
    const scanLine = lines[i]!.replace(/`[^`]*`/gu, '')
    for (const m of scanLine.matchAll(INLINE_LINK_RE)) {
      const label = m[1] ?? ''
      const raw = (m[2] ?? '').split('#')[0]?.split('?')[0] ?? ''
      if (raw === '' || EXTERNAL_TARGET_RE.test(raw)) continue
      const target = safeDecode(raw)
      const resolved = resolveCanonicalSync(target, root)
      // A link that leaves the bundle via `..` or symlink (or points to a directory) is not a shipped file (BUG-141, BUG-192).
      let isFile = false
      if (isInsideDir(resolved, root) && existsSync(resolved)) {
        try { isFile = statSync(resolved).isFile() } catch { isFile = false }
      }
      if (!isFile) {
        problems.push({ line: i + 1, label, target: raw, reason: 'missing' })
        continue
      }
      const labelNum = LABEL_NUMBER_RE.exec(label)?.[1]
      const fileNum = FILE_NUMBER_RE.exec(basename(target))?.[1]
      if (labelNum !== undefined && fileNum !== undefined && labelNum !== fileNum) {
        problems.push({ line: i + 1, label, target: raw, reason: 'mismatch' })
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
