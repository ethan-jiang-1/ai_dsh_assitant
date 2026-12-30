/**
 * Narrow deterministic lossless auto-clean, exact LCS line-patch computation, 30-day inverse
 * patch application, and pure DREAM memory operation application (`append | rewrite | merge | delete`).
 * Zero `@deepseek-ai/*` imports.
 *
 * @module src/core/dream/clean-and-patch
 */
import { closesMarkdownFence, openMarkdownFence, type MarkdownFence } from '../../shared/markdown-scan.ts'
import { isSeedMemoryPlaceholder, KNOWN_FACTORY_SEED_PLACEHOLDERS } from '../../shared/memory-markdown.ts'
import { checkMemoryCap } from '../brain/memory-guard.ts'
import { applyMemoryBullet, normalizeMemoryBullet } from '../brain/proposals.ts'
import type { MemoryLinePatch, MemoryProposalOperation } from '../types.ts'

const BULLET_RE = /^\s*[-*•]\s+/u
const EMPTY_PLACEHOLDER_BODY = '（当前无记录）'

export { KNOWN_FACTORY_SEED_PLACEHOLDERS }

/** Strip leading bullet marker and collapse whitespace for exact duplicate / placeholder comparison. */
export function normalizeBulletForComparison(line: string): string {
  return line.trim().replace(BULLET_RE, '').replace(/\s+/gu, ' ').trim()
}

/** True when a line is a known factory starter placeholder (not real principal memory). */
export function isKnownSeedPlaceholderLine(line: string): boolean {
  const trimmed = line.trim()
  return BULLET_RE.test(trimmed) && isSeedMemoryPlaceholder(trimmed)
}

/** Positional diff hunk preserving exact edit locations for lossless inverse Undo (`BUG-972`). */
export interface MemoryLinePatchHunk {
  readonly afterStart: number
  readonly insertedLines: readonly string[]
  readonly removedLines: readonly string[]
  readonly prevLine?: string
  readonly nextLine?: string
}

/** Backwards-compatible `MemoryLinePatch` carrying optional positional `hunks`. */
export interface MemoryLinePatchWithHunks extends MemoryLinePatch {
  readonly hunks?: readonly MemoryLinePatchHunk[]
}

/** Result of deterministic narrow lossless cleanup on one Markdown memory file. */
export interface DeterministicCleanResult {
  readonly changed: boolean
  readonly nextText: string
  readonly removedLines: readonly string[]
  readonly linePatch: MemoryLinePatchWithHunks
  readonly summary: string
}

function hasIndentedChildLine(rawLines: readonly string[], parentIndex: number, parentIndent: number): boolean {
  for (let j = parentIndex + 1; j < rawLines.length; j += 1) {
    const next = rawLines[j] ?? ''
    if (next.trim() === '') continue
    return (next.length - next.trimStart().length) > parentIndent
  }
  return false
}

type DeterministicCleanPass =
  | { readonly kind: 'noop' }
  | { readonly kind: 'placeholder-only' }
  | {
    readonly kind: 'cleaned'
    readonly nextText: string
    readonly removedLines: readonly string[]
    readonly duplicateCount: number
    readonly placeholderCount: number
  }

/** One narrow clean pass over an LF-normalized document. */
function runDeterministicCleanPass(normalizedInput: string): DeterministicCleanPass {
  const trailingNewline = normalizedInput.endsWith('\n')
  const rawLines = (trailingNewline ? normalizedInput.slice(0, -1) : normalizedInput).split('\n')

  // BUG-931 + BUG-972: track fenced code blocks verbatim, scope duplicate detection to
  // (sectionHeading, parentBulletPath, exact-case normalized text), and refuse to remove any
  // bullet that has indented children underneath (would silently reparent children).
  const seenBullets = new Set<string>()
  const kept: string[] = []
  const removed: string[] = []
  let duplicateCount = 0
  let placeholderCount = 0
  let currentSection = ''
  let fence: MarkdownFence | undefined
  const indentStack: Array<{ readonly indent: number; readonly text: string }> = []

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx += 1) {
    const line = rawLines[lineIdx] ?? ''
    const trimmed = line.trim()
    if (fence !== undefined) {
      kept.push(line)
      if (closesMarkdownFence(line, fence)) fence = undefined
      continue
    }
    const opened = openMarkdownFence(line)
    if (opened !== undefined) {
      fence = opened
      kept.push(line)
      continue
    }
    if (/^#{1,6}\s+/u.test(trimmed)) {
      currentSection = trimmed
      indentStack.length = 0
      kept.push(line)
      continue
    }
    if (!BULLET_RE.test(trimmed)) {
      if (trimmed !== '') {
        const proseIndent = line.length - line.trimStart().length
        while (indentStack.length > 0 && (indentStack[indentStack.length - 1]?.indent ?? -1) >= proseIndent) {
          indentStack.pop()
        }
      }
      kept.push(line)
      continue
    }
    const indent = line.length - line.trimStart().length
    while (indentStack.length > 0 && (indentStack[indentStack.length - 1]?.indent ?? -1) >= indent) {
      indentStack.pop()
    }
    const parentPath = indentStack.map(item => item.text).join('\u0001')
    const normalizedText = normalizeBulletForComparison(trimmed)
    indentStack.push({ indent, text: normalizedText })
    const ownsChildren = hasIndentedChildLine(rawLines, lineIdx, indent)
    if (isKnownSeedPlaceholderLine(trimmed) && !ownsChildren) {
      removed.push(line)
      placeholderCount += 1
      continue
    }
    const key = `${currentSection}\u0000${parentPath}\u0000${normalizedText}`
    if (seenBullets.has(key)) {
      if (ownsChildren) {
        kept.push(line)
        continue
      }
      removed.push(line)
      duplicateCount += 1
      continue
    }
    seenBullets.add(key)
    kept.push(line)
  }

  if (removed.length === 0) {
    return { kind: 'noop' }
  }

  // Never empty out a file if stripping placeholders left nothing at all.
  const joined = kept.join('\n').replace(/\n{3,}/gu, '\n\n').trimEnd()
  if (joined.trim() === '') {
    return { kind: 'placeholder-only' }
  }

  return {
    kind: 'cleaned',
    nextText: `${joined}\n`,
    removedLines: removed,
    duplicateCount,
    placeholderCount,
  }
}

/**
 * Strictly narrow deterministic lossless clean:
 * 1. Deduplicates identical / whitespace-normalized bullet lines within the same file (keeps first).
 * 2. Strips known factory seed placeholder lines when real content/headers remain.
 * NEVER reformats colons, headings, or semantic text (`BULLET_HEADING_RE` invariant),
 * NEVER modifies fenced code blocks, and NEVER removes a bullet that owns indented child lines (`BUG-972`).
 *
 * The same pass is re-run until it reaches a fixed point (`BUG-1041`): deduplicating a child can
 * make its duplicated parent look childless on the next round, so returning after only one pass
 * let a second DREAM run remove another layer. The final line patch is computed once against the
 * original text, so Undo restores every pass at once.
 */
export function computeDeterministicLosslessClean(
  targetFile: string,
  currentText: string,
): DeterministicCleanResult {
  if (currentText.trim() === '') {
    return {
      changed: false,
      nextText: currentText,
      removedLines: [],
      linePatch: { insertedLines: [], removedLines: [] },
      summary: 'No changes needed.',
    }
  }

  const normalizedInput = currentText.replace(/\r\n/gu, '\n')
  let workingText = normalizedInput
  let removed: string[] = []
  let duplicateCount = 0
  let placeholderCount = 0
  let changed = false
  let retainedPlaceholder = false

  for (;;) {
    const pass = runDeterministicCleanPass(workingText)
    if (pass.kind === 'noop') break
    if (pass.kind === 'placeholder-only') {
      retainedPlaceholder = !changed
      break
    }
    if (pass.nextText === workingText) break
    workingText = pass.nextText
    removed = [...removed, ...pass.removedLines]
    duplicateCount += pass.duplicateCount
    placeholderCount += pass.placeholderCount
    changed = true
  }

  if (!changed) {
    return {
      changed: false,
      nextText: currentText,
      removedLines: [],
      linePatch: { insertedLines: [], removedLines: [] },
      summary: retainedPlaceholder
        ? 'Retained placeholder because file has no other content.'
        : 'No duplicates or starter placeholders found.',
    }
  }

  const nextText = workingText
  const parts: string[] = []
  if (duplicateCount > 0) parts.push(`removed ${duplicateCount} duplicate line(s)`)
  if (placeholderCount > 0) parts.push(`removed ${placeholderCount} starter placeholder(s)`)
  return {
    changed: nextText !== normalizedInput,
    nextText,
    removedLines: removed,
    linePatch: computeLinePatch(normalizedInput, nextText),
    summary: `${targetFile}: ${parts.join(', ')}`,
  }
}

function splitDocumentLines(text: string): string[] {
  const norm = text.replace(/\r\n/gu, '\n').replace(/\n$/u, '')
  return norm === '' ? [] : norm.split('\n')
}

/**
 * Compute an exact minimal LCS line diff (`removedLines` / `insertedLines`) between two
 * document snapshots for 30-day multi-step user Undo without whole-file hash lock-in.
 */
export function computeLinePatch(beforeText: string, afterText: string): MemoryLinePatchWithHunks {
  const a = splitDocumentLines(beforeText)
  const b = splitDocumentLines(afterText)
  const m = a.length
  const n = b.length
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]
    const nextRow = dp[i + 1]
    if (row === undefined || nextRow === undefined) continue
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0)
      }
    }
  }

  const removedLines: string[] = []
  const insertedLines: string[] = []
  const hunks: MemoryLinePatchHunk[] = []
  let activeHunk: { afterStart: number; inserted: string[]; removed: string[] } | undefined
  const flushHunk = (endAfterIdx: number): void => {
    if (activeHunk === undefined) return
    const prevLine = activeHunk.afterStart > 0 ? b[activeHunk.afterStart - 1] : undefined
    const nextLine = endAfterIdx < b.length ? b[endAfterIdx] : undefined
    hunks.push({
      afterStart: activeHunk.afterStart,
      insertedLines: activeHunk.inserted,
      removedLines: activeHunk.removed,
      ...(prevLine !== undefined ? { prevLine } : {}),
      ...(nextLine !== undefined ? { nextLine } : {}),
    })
    activeHunk = undefined
  }

  let i = 0
  let j = 0
  while (i < m && j < n) {
    const ai = a[i]
    const bj = b[j]
    if (ai === bj) {
      flushHunk(j)
      i += 1
      j += 1
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      if (ai !== undefined) {
        removedLines.push(ai)
        if (activeHunk === undefined) activeHunk = { afterStart: j, inserted: [], removed: [] }
        activeHunk.removed.push(ai)
      }
      i += 1
    } else {
      if (bj !== undefined) {
        insertedLines.push(bj)
        if (activeHunk === undefined) activeHunk = { afterStart: j, inserted: [], removed: [] }
        activeHunk.inserted.push(bj)
      }
      j += 1
    }
  }
  while (i < m) {
    const ai = a[i]
    if (ai !== undefined) {
      removedLines.push(ai)
      if (activeHunk === undefined) activeHunk = { afterStart: j, inserted: [], removed: [] }
      activeHunk.removed.push(ai)
    }
    i += 1
  }
  while (j < n) {
    const bj = b[j]
    if (bj !== undefined) {
      insertedLines.push(bj)
      if (activeHunk === undefined) activeHunk = { afterStart: j, inserted: [], removed: [] }
      activeHunk.inserted.push(bj)
    }
    j += 1
  }
  flushHunk(j)

  return hunks.length > 0 ? { insertedLines, removedLines, hunks } : { insertedLines, removedLines }
}

function linesMatchSlice(
  lines: readonly string[],
  start: number,
  expected: readonly string[],
  exact: boolean,
): boolean {
  if (start < 0 || start + expected.length > lines.length) return false
  for (let k = 0; k < expected.length; k += 1) {
    const actual = lines[start + k]
    const target = expected[k]
    if (actual === undefined || target === undefined) return false
    if (exact ? actual !== target : actual.trim() !== target.trim()) return false
  }
  return true
}

function resolveHunkStart(
  lines: readonly string[],
  hunk: MemoryLinePatchHunk,
  cursor: number,
  expectedPos: number,
): number | 'noop' | undefined {
  const matchesPrev = (pos: number): boolean =>
    hunk.prevLine === undefined || (pos > 0 && lines[pos - 1] === hunk.prevLine)
  const matchesNext = (pos: number, insertedLen = 0): boolean =>
    hunk.nextLine === undefined || (pos + insertedLen < lines.length && lines[pos + insertedLen] === hunk.nextLine)

  if (hunk.insertedLines.length > 0) {
    const insertedLen = hunk.insertedLines.length
    if (
      expectedPos >= cursor
      && linesMatchSlice(lines, expectedPos, hunk.insertedLines, true)
      && matchesPrev(expectedPos)
      && matchesNext(expectedPos, insertedLen)
    ) {
      return expectedPos
    }
    const pickBest = (exact: boolean): number | undefined => {
      let bestPos: number | undefined
      let bestCtxScore = -1
      let bestDist = Number.POSITIVE_INFINITY
      for (let pos = cursor; pos <= lines.length - insertedLen; pos += 1) {
        if (!linesMatchSlice(lines, pos, hunk.insertedLines, exact)) continue
        const ctxScore = (hunk.prevLine !== undefined && matchesPrev(pos) ? 1 : 0)
          + (hunk.nextLine !== undefined && matchesNext(pos, insertedLen) ? 1 : 0)
        const dist = Math.abs(pos - expectedPos)
        if (ctxScore > bestCtxScore || (ctxScore === bestCtxScore && dist < bestDist)) {
          bestCtxScore = ctxScore
          bestDist = dist
          bestPos = pos
        }
      }
      return bestPos
    }
    return pickBest(true) ?? pickBest(false)
  }
  const clampedExpected = Math.min(Math.max(expectedPos, cursor), lines.length)
  const removedLen = hunk.removedLines.length
  // Already-restored detection: the deleted lines are back inside matching anchors. Re-applying the
  // inverse patch would duplicate them, so report a clean no-op instead.
  const matchesRestoredAt = (pos: number): boolean =>
    removedLen > 0
    && linesMatchSlice(lines, pos, hunk.removedLines, true)
    && matchesPrev(pos)
    && matchesNext(pos, removedLen)
  if (matchesRestoredAt(clampedExpected)) return 'noop'
  for (let pos = cursor; pos <= lines.length - removedLen; pos += 1) {
    if (matchesRestoredAt(pos)) return 'noop'
  }
  // BUG: for a pure-deletion hunk (no inserted lines) the clamped position can be a duplicate
  // anchor pair created elsewhere; always require the unique-anchor search below before inserting.
  if (hunk.insertedLines.length > 0 && matchesPrev(clampedExpected) && matchesNext(clampedExpected)) return clampedExpected

  // Pure deletions carry only anchor context. Search for a UNIQUE anchor placement; a lost or
  // ambiguous anchor must escalate to needs_attention instead of blindly inserting at the clamped
  // expected index (BUG: BOF/EOF deletions after a top-of-file edit landed inside unrelated prose).
  const prevDefined = hunk.prevLine !== undefined
  const nextDefined = hunk.nextLine !== undefined
  if (!prevDefined && !nextDefined) {
    return lines.length === clampedExpected ? clampedExpected : undefined
  }
  const candidates: number[] = []
  for (let pos = cursor; pos <= lines.length; pos += 1) {
    if (prevDefined && !matchesPrev(pos)) continue
    if (nextDefined && !matchesNext(pos)) continue
    candidates.push(pos)
  }
  if (candidates.length === 1) return candidates[0]
  return undefined
}

/** Inverse line-patch application outcome. */
export type InverseLinePatchResult =
  | { readonly ok: true; readonly nextText: string }
  | { readonly ok: false; readonly reason: 'target_line_modified' | 'cap_exceeded' | 'noop'; readonly error: string }

/**
 * Invert a `MemoryLinePatch` against current disk text without relying on whole-file `afterHash`:
 * - When positional `hunks` are present (`BUG-972`), every hunk is restored at its exact position
 *   so non-adjacent merges and multi-site placeholder removals roundtrip losslessly.
 * - When `insertedLines` exist, every inserted line must still match on disk; otherwise returns
 *   `target_line_modified` so caller escalates to `needs_attention` instead of overwriting edits.
 * - Unrelated lines appended or edited elsewhere in the file are preserved untouched.
 */
export function applyInverseLinePatch(
  currentText: string,
  linePatch: MemoryLinePatchWithHunks,
  fileLabel: string,
  opts: { readonly emptyMarker?: string } = {},
): InverseLinePatchResult {
  if (linePatch.insertedLines.length === 0 && linePatch.removedLines.length === 0) {
    return { ok: false, reason: 'noop', error: 'Empty line patch has nothing to revert.' }
  }

  let lines = splitDocumentLines(currentText)
  const isOnlyEmptyStub = lines.length === 1
    && (lines[0]?.trim() === `- ${EMPTY_PLACEHOLDER_BODY}` || lines[0]?.trim() === EMPTY_PLACEHOLDER_BODY)
  let nextLines: string[]

  if (linePatch.hunks !== undefined && linePatch.hunks.length > 0) {
    if (isOnlyEmptyStub && linePatch.insertedLines.length === 0 && linePatch.hunks.every(h => h.afterStart === 0)) {
      lines = []
    }
    const sortedHunks = [...linePatch.hunks].sort((a, b) => a.afterStart - b.afterStart)
    nextLines = []
    let cursor = 0
    let delta = 0
    for (const hunk of sortedHunks) {
      const expectedPos = hunk.afterStart + delta
      const resolvedStart = resolveHunkStart(lines, hunk, cursor, expectedPos)
      if (resolvedStart === 'noop') {
        return {
          ok: false,
          reason: 'noop',
          error: 'The deleted memory line(s) are already restored; nothing to undo.',
        }
      }
      if (resolvedStart === undefined) {
        const missing = hunk.insertedLines[0] ?? ''
        return {
          ok: false,
          reason: 'target_line_modified',
          error: `Target memory line was modified or removed externally: "${missing}"`,
        }
      }
      for (let k = cursor; k < resolvedStart; k += 1) {
        const line = lines[k]
        if (line !== undefined) nextLines.push(line)
      }
      nextLines.push(...hunk.removedLines)
      delta = resolvedStart - hunk.afterStart
      cursor = resolvedStart + hunk.insertedLines.length
    }
    for (let k = cursor; k < lines.length; k += 1) {
      const line = lines[k]
      if (line !== undefined) nextLines.push(line)
    }
  } else if (linePatch.insertedLines.length > 0) {
    const matchedIndices: number[] = []
    const used = new Set<number>()
    for (const inserted of linePatch.insertedLines) {
      const idx = lines.findIndex((line, i) => !used.has(i) && (line === inserted || line.trim() === inserted.trim()))
      if (idx === -1) {
        return {
          ok: false,
          reason: 'target_line_modified',
          error: `Target memory line was modified or removed externally: "${inserted}"`,
        }
      }
      used.add(idx)
      matchedIndices.push(idx)
    }
    const anchorIdx = Math.min(...matchedIndices)
    nextLines = []
    for (let i = 0; i < lines.length; i += 1) {
      if (i === anchorIdx) {
        nextLines.push(...linePatch.removedLines)
        continue
      }
      if (used.has(i)) continue
      const line = lines[i]
      if (line !== undefined) nextLines.push(line)
    }
  } else {
    // Legacy patch without hunks (BUG-698 + BUG-931 + BUG-972): only drop the empty-marker stub
    // when it is the sole line in the file; never strip surviving placeholder lines from real docs.
    const toRestore = linePatch.removedLines
    nextLines = isOnlyEmptyStub ? [] : [...lines]
    for (const removedLine of toRestore) {
      let siblingIdx = -1
      for (let i = nextLines.length - 1; i >= 0; i -= 1) {
        const cand = nextLines[i]
        if (cand !== undefined && (cand === removedLine || cand.trim() === removedLine.trim())) {
          siblingIdx = i
          break
        }
      }
      if (siblingIdx >= 0) nextLines.splice(siblingIdx + 1, 0, removedLine)
      else nextLines.push(removedLine)
    }
  }

  let joined = nextLines.join('\n').replace(/\n+$/u, '')
  if (joined.trim() === '' && opts.emptyMarker !== undefined) {
    joined = opts.emptyMarker
  }
  const nextText = joined === '' ? '' : `${joined}\n`
  const capErr = checkMemoryCap(currentText, nextText, fileLabel)
  if (capErr !== undefined) {
    return { ok: false, reason: 'cap_exceeded', error: capErr }
  }
  if (nextText === currentText) {
    return { ok: false, reason: 'noop', error: 'Reverting this line patch would not change the memory file.' }
  }
  return { ok: true, nextText }
}

/** Input to `applyMemoryOperation` covering DREAM & manual line edits. */
export interface MemoryOperationInput {
  readonly operation: MemoryProposalOperation
  readonly bullet?: string
  readonly targetLines?: readonly string[]
  readonly replaces?: string
  readonly untrustedContext?: boolean
  readonly emptyMarker?: string
}

/** Pure outcome of applying a memory operation (`append | rewrite | merge | delete`). */
export type MemoryOperationResult =
  | {
    readonly ok: true
    readonly nextText: string
    readonly changed: boolean
    readonly normalizedBullet?: string
    readonly replacedLine?: string
  }
  | { readonly ok: false; readonly error: string }

function findTargetIndices(lines: readonly string[], targets: readonly string[]): readonly number[] | undefined {
  const indices: number[] = []
  const used = new Set<number>()
  for (const target of targets) {
    const trimmedTarget = target.trim()
    const normTarget = normalizeBulletForComparison(trimmedTarget).toLowerCase()
    const idx = lines.findIndex((line, i) => {
      if (used.has(i)) return false
      // BUG-877: DREAM memory operations only ever touch bullet lines. An exact match on a
      // heading/prose line must not become a delete/rewrite target.
      if (!BULLET_RE.test(line)) return false
      if (line.trim() === trimmedTarget) return true
      return normalizeBulletForComparison(line).toLowerCase() === normTarget
    })
    if (idx === -1) return undefined
    used.add(idx)
    indices.push(idx)
  }
  return indices
}

/**
 * Purely apply an `append | rewrite | merge | delete` memory mutation, enforcing bullet
 * safety normalization, exact target-line verification, and the 200-line / 25 KB cap.
 */
export function applyMemoryOperation(
  currentText: string,
  input: MemoryOperationInput,
  fileLabel: string,
): MemoryOperationResult {
  if (input.operation === 'append') {
    const rawBullet = input.bullet ?? ''
    const applied = applyMemoryBullet(currentText, rawBullet, fileLabel, {
      ...(input.untrustedContext !== undefined ? { untrustedContext: input.untrustedContext } : {}),
      ...(input.replaces !== undefined ? { replaces: input.replaces } : {}),
    })
    if (!applied.ok) return applied
    return {
      ok: true,
      nextText: applied.nextText,
      changed: !applied.alreadyPresent,
      normalizedBullet: applied.normalizedBullet,
      ...(applied.replacedLine !== undefined ? { replacedLine: applied.replacedLine } : {}),
    }
  }

  const lines = splitDocumentLines(currentText)
  const targets = (input.targetLines ?? []).filter(t => t.trim() !== '')
  if (targets.length === 0) {
    return { ok: false, error: `Operation "${input.operation}" requires at least one target line.` }
  }
  const indices = findTargetIndices(lines, targets)
  if (indices === undefined || indices.length === 0) {
    return { ok: false, error: `Target line(s) no longer present in ${fileLabel}.` }
  }

  if (input.operation === 'delete') {
    const dropSet = new Set(indices)
    const remaining = lines.filter((_, i) => !dropSet.has(i))
    let joined = remaining.join('\n').replace(/\n+$/u, '')
    if (joined.trim() === '' && input.emptyMarker !== undefined) joined = input.emptyMarker
    const nextText = joined === '' ? '' : `${joined}\n`
    const capErr = checkMemoryCap(currentText, nextText, fileLabel)
    if (capErr !== undefined) return { ok: false, error: capErr }
    return { ok: true, nextText, changed: nextText !== currentText }
  }

  // `rewrite` or `merge`
  const norm = normalizeMemoryBullet(input.bullet ?? '', {
    ...(input.untrustedContext !== undefined ? { untrustedContext: input.untrustedContext } : {}),
  })
  if (!norm.ok) return norm
  const anchorIdx = Math.min(...indices)
  const dropSet = new Set(indices)
  const nextLines: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    if (i === anchorIdx) {
      nextLines.push(`- ${norm.bullet}`)
      continue
    }
    if (dropSet.has(i)) continue
    const line = lines[i]
    if (line !== undefined) nextLines.push(line)
  }
  const joined = nextLines.join('\n').replace(/\n+$/u, '')
  const nextText = joined === '' ? '' : `${joined}\n`
  const capErr = checkMemoryCap(currentText, nextText, fileLabel)
  if (capErr !== undefined) return { ok: false, error: capErr }
  const firstIdx = indices[0]
  const replacedLine = firstIdx !== undefined ? lines[firstIdx] : undefined
  return {
    ok: true,
    nextText,
    changed: nextText !== currentText,
    normalizedBullet: norm.bullet,
    ...(replacedLine !== undefined ? { replacedLine } : {}),
  }
}
