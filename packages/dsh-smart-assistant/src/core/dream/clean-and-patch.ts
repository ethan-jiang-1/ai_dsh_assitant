/**
 * Narrow deterministic lossless auto-clean, exact LCS line-patch computation, 30-day inverse
 * patch application, and pure DREAM memory operation application (`append | rewrite | merge | delete`).
 * Zero `@deepseek-ai/*` imports.
 *
 * @module src/core/dream/clean-and-patch
 */
import { checkMemoryCap } from '../brain/memory-guard.ts'
import { applyMemoryBullet, normalizeMemoryBullet } from '../brain/proposals.ts'
import type { MemoryLinePatch, MemoryProposalOperation } from '../types.ts'

const BULLET_RE = /^\s*[-*•]\s+/u
const EMPTY_PLACEHOLDER_BODY = '（当前无记录）'

/** Known factory starter placeholder fragments shipped in `packs/executive-cabinet/USER.md`. */
export const KNOWN_FACTORY_SEED_PLACEHOLDERS: readonly string[] = [
  '（首次对话或随时手动补充你当前最关心的 1–3 件大事）',
  '首次对话或随时手动补充你当前最关心的 1–3 件大事',
  '（当前无记录）',
  '(当前无记录)',
]

/** Strip leading bullet marker and collapse whitespace for exact duplicate / placeholder comparison. */
export function normalizeBulletForComparison(line: string): string {
  return line.trim().replace(BULLET_RE, '').replace(/\s+/gu, ' ').trim()
}

/** True when a line is a known factory starter placeholder (not real principal memory). */
export function isKnownSeedPlaceholderLine(line: string): boolean {
  const trimmed = line.trim()
  if (!BULLET_RE.test(trimmed)) return false
  const body = normalizeBulletForComparison(trimmed)
  if (body === EMPTY_PLACEHOLDER_BODY || body === '(当前无记录)') return true
  if (KNOWN_FACTORY_SEED_PLACEHOLDERS.includes(body)) return true
  return /^\*\*当前阶段重点\*\*\s*[:：]\s*（?首次对话或随时手动补充/u.test(body)
}

/** Result of deterministic narrow lossless cleanup on one Markdown memory file. */
export interface DeterministicCleanResult {
  readonly changed: boolean
  readonly nextText: string
  readonly removedLines: readonly string[]
  readonly linePatch: MemoryLinePatch
  readonly summary: string
}

/**
 * Strictly narrow deterministic lossless clean:
 * 1. Deduplicates identical / whitespace-normalized bullet lines within the same file (keeps first).
 * 2. Strips known factory seed placeholder lines when real content/headers remain.
 * NEVER reformats colons, headings, or semantic text (`BULLET_HEADING_RE` invariant).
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
  const trailingNewline = normalizedInput.endsWith('\n')
  const rawLines = (trailingNewline ? normalizedInput.slice(0, -1) : normalizedInput).split('\n')

  // BUG-931: scope duplicate detection to (sectionHeading, parentBulletPath, exact-case normalized text)
  // so identical child bullets under different parents or sections (e.g. Project A vs Project B) or
  // distinct case are never silently deleted.
  const seenBullets = new Set<string>()
  const kept: string[] = []
  const removed: string[] = []
  let duplicateCount = 0
  let placeholderCount = 0
  let currentSection = ''
  const indentStack: Array<{ readonly indent: number; readonly text: string }> = []

  for (const line of rawLines) {
    const trimmed = line.trim()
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
    if (isKnownSeedPlaceholderLine(trimmed)) {
      removed.push(line)
      placeholderCount += 1
      continue
    }
    const key = `${currentSection}\u0000${parentPath}\u0000${normalizedText}`
    if (seenBullets.has(key)) {
      removed.push(line)
      duplicateCount += 1
      continue
    }
    seenBullets.add(key)
    kept.push(line)
  }

  if (removed.length === 0) {
    return {
      changed: false,
      nextText: currentText,
      removedLines: [],
      linePatch: { insertedLines: [], removedLines: [] },
      summary: 'No duplicates or starter placeholders found.',
    }
  }

  // Never empty out a file if stripping placeholders left nothing at all.
  const joined = kept.join('\n').replace(/\n{3,}/gu, '\n\n').trimEnd()
  if (joined.trim() === '') {
    return {
      changed: false,
      nextText: currentText,
      removedLines: [],
      linePatch: { insertedLines: [], removedLines: [] },
      summary: 'Retained placeholder because file has no other content.',
    }
  }

  const nextText = `${joined}\n`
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
export function computeLinePatch(beforeText: string, afterText: string): MemoryLinePatch {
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
  let i = 0
  let j = 0
  while (i < m && j < n) {
    const ai = a[i]
    const bj = b[j]
    if (ai === bj) {
      i += 1
      j += 1
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      if (ai !== undefined) removedLines.push(ai)
      i += 1
    } else {
      if (bj !== undefined) insertedLines.push(bj)
      j += 1
    }
  }
  while (i < m) {
    const ai = a[i]
    if (ai !== undefined) removedLines.push(ai)
    i += 1
  }
  while (j < n) {
    const bj = b[j]
    if (bj !== undefined) insertedLines.push(bj)
    j += 1
  }

  return { insertedLines, removedLines }
}

/** Inverse line-patch application outcome. */
export type InverseLinePatchResult =
  | { readonly ok: true; readonly nextText: string }
  | { readonly ok: false; readonly reason: 'target_line_modified' | 'cap_exceeded' | 'noop'; readonly error: string }

/**
 * Invert a `MemoryLinePatch` against current disk text without relying on whole-file `afterHash`:
 * - When `insertedLines` exist, every inserted line must still match on disk; otherwise returns
 *   `target_line_modified` so caller escalates to `needs_attention` instead of overwriting edits.
 * - Unrelated lines appended or edited elsewhere in the file are preserved untouched.
 */
export function applyInverseLinePatch(
  currentText: string,
  linePatch: MemoryLinePatch,
  fileLabel: string,
  opts: { readonly emptyMarker?: string } = {},
): InverseLinePatchResult {
  if (linePatch.insertedLines.length === 0 && linePatch.removedLines.length === 0) {
    return { ok: false, reason: 'noop', error: 'Empty line patch has nothing to revert.' }
  }

  const lines = splitDocumentLines(currentText)
  let nextLines: string[]

  if (linePatch.insertedLines.length > 0) {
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
    // BUG-698 + BUG-931: re-insert each removed duplicate directly beside its matching surviving line
    // (using lastIndexOf so grouped duplicates in later sections stay near their parent) rather than
    // dumping every line at EOF.
    const toRestore = linePatch.removedLines
    const filteredBase = lines.filter(l => l.trim() !== `- ${EMPTY_PLACEHOLDER_BODY}` && l.trim() !== EMPTY_PLACEHOLDER_BODY)
    nextLines = [...filteredBase]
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
