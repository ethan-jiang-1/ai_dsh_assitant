/**
 * Pure synchronous `MEMORY.md` 200-line / 25 KB growth guard covering BOTH `write` AND `edit`
 * (B7 + P2-2), plus 75%/90% capacity warnings.
 *
 * Net contraction (reducing both line count and byte length) is ALWAYS allowed so advisors can
 * prune an already-over-limit memory file back under budget.
 *
 * @module src/core/brain/memory-guard
 */
import { basename } from 'node:path'
import { openFileParentBoundary } from '../safety/fs.ts'

export const MEMORY_MAX_LINES = 200
export const MEMORY_MAX_BYTES = 25 * 1024
export const MEMORY_WARN_SOFT_RATIO = 0.75
export const MEMORY_WARN_HARD_RATIO = 0.90

export interface MemoryCapMetrics {
  readonly lines: number
  readonly bytes: number
}

export type MemoryCapacityLevel = 'ok' | 'getting-full' | 'near-cap' | 'over-cap'

export function measureMemory(text: string): MemoryCapMetrics {
  const bytes = Buffer.byteLength(text, 'utf8')
  const trimmedTrailingEol = text.replace(/\r?\n$/u, '')
  const lines = trimmedTrailingEol.length === 0 ? 0 : trimmedTrailingEol.split(/\r?\n/).length
  return { lines, bytes }
}

export function memoryCapacityLevel(text: string): MemoryCapacityLevel {
  const { lines, bytes } = measureMemory(text)
  if (lines > MEMORY_MAX_LINES || bytes > MEMORY_MAX_BYTES) return 'over-cap'
  const ratio = Math.max(lines / MEMORY_MAX_LINES, bytes / MEMORY_MAX_BYTES)
  if (ratio >= MEMORY_WARN_HARD_RATIO) return 'near-cap'
  if (ratio >= MEMORY_WARN_SOFT_RATIO) return 'getting-full'
  return 'ok'
}

export function memoryCapacityWarning(text: string, label: string): string | undefined {
  const level = memoryCapacityLevel(text)
  const { lines, bytes } = measureMemory(text)
  const kb = (bytes / 1024).toFixed(1)
  if (level === 'over-cap') {
    return `${label} exceeds cap (${lines}/${MEMORY_MAX_LINES} lines, ${kb}/25.0 KB) — prune or move details to topics/*.md before adding entries.`
  }
  if (level === 'near-cap') {
    return `${label} is near cap (${lines}/${MEMORY_MAX_LINES} lines, ${kb}/25.0 KB, >=90%) — consolidate soon and offload details to topics/*.md.`
  }
  if (level === 'getting-full') {
    return `${label} is getting full (${lines}/${MEMORY_MAX_LINES} lines, ${kb}/25.0 KB, >=75%) — prefer concise index bullets.`
  }
  return undefined
}

/**
 * Pure check comparing current file text vs proposed next text.
 * Returns a three-part denial string when the mutation violates the 200-line / 25 KB cap
 * without contracting the file, or `undefined` when permitted.
 */
export function checkMemoryCap(currentContent: string, nextContent: string, fileLabel = 'MEMORY.md'): string | undefined {
  const cur = measureMemory(currentContent)
  const next = measureMemory(nextContent)
  // Always permit net contraction so advisors can trim an oversized file.
  if (next.lines <= cur.lines && next.bytes <= cur.bytes) return undefined
  if (next.lines > MEMORY_MAX_LINES || next.bytes > MEMORY_MAX_BYTES) {
    return (
      `[拒绝原因] ${fileLabel} 写入后将达到 ${next.lines} 行 / ${(next.bytes / 1024).toFixed(1)} KB，超过 200 行 / 25 KB 硬上限。`
      + ` / [影响范围] 本次对 ${fileLabel} 的增量写入已被同步拦截。`
      + ' / [怎么改] 先精简旧条目或将长说明拆入 advisors/<seatId>/topics/*.md，仅在 MEMORY.md 保留索引摘要后再写入。'
    )
  }
  return undefined
}

function normalizeNewlines(text: string): string {
  return text.replaceAll('\r\n', '\n')
}

/** Same leading-sample majority rule as DSH `file-operations` `crlfOf`. */
function usesCrlfLineEndings(raw: string): boolean {
  const sample = raw.slice(0, 4096)
  const crlf = sample.split('\r\n').length - 1
  const lf = sample.split('\n').length - 1
  return crlf > lf - crlf
}

function simulateEditReplacement(current: string, args: Record<string, unknown>): string | undefined {
  const oldStr = typeof args.old_string === 'string'
    ? args.old_string
    : (typeof args.oldText === 'string' ? args.oldText : undefined)
  const newStr = typeof args.new_string === 'string'
    ? args.new_string
    : (typeof args.newText === 'string' ? args.newText : undefined)
  if (oldStr === undefined || newStr === undefined) return undefined
  const replaceAll = args.replace_all === true || args.replaceAll === true
  // DSH `edit` normalizes content and edit strings to LF before matching, then restores CRLF on
  // write. Mirror that: otherwise an LF old_string against a CRLF file is "not found" here while
  // the real edit succeeds, and the guard treats an oversized write as a no-op (BUG-1042).
  const normalizedCurrent = normalizeNewlines(current)
  const normalizedOld = normalizeNewlines(oldStr)
  const normalizedNew = normalizeNewlines(newStr)
  let next: string
  if (normalizedOld === '') {
    next = `${normalizedCurrent}${normalizedNew}`
  } else if (replaceAll) {
    next = normalizedCurrent.split(normalizedOld).join(normalizedNew)
  } else {
    const idx = normalizedCurrent.indexOf(normalizedOld)
    if (idx < 0) return current
    next = `${normalizedCurrent.slice(0, idx)}${normalizedNew}${normalizedCurrent.slice(idx + normalizedOld.length)}`
  }
  return usesCrlfLineEndings(current) ? next.split('\n').join('\r\n') : next
}

function readExistingMemoryForCapCheck(
  canonicalTargetPath: string,
): { readonly status: 'ok'; readonly text: string } | { readonly status: 'skip' } {
  const opened = openFileParentBoundary(canonicalTargetPath, 'memory target')
  if (opened.kind === 'absent') return { status: 'ok', text: '' }
  // fail-open-ok: preserve mutation-guard read-failure behaviour | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return { status: 'skip' }
  const info = opened.value.boundary.statEntry(opened.value.rel)
  if (info.kind === 'absent') return { status: 'ok', text: '' }
  // fail-open-ok: preserve mutation-guard read-failure behaviour | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (info.kind !== 'ok' || info.value.kind !== 'file') return { status: 'skip' }
  const read = opened.value.boundary.readText(opened.value.rel)
  // fail-open-ok: preserve mutation-guard read-failure behaviour | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (read.kind !== 'ok') return { status: 'skip' }
  return { status: 'ok', text: read.value }
}

/**
 * Pure synchronous tool-mutation guard for `MEMORY.md` covering BOTH `write` AND `edit` (P2-2).
 * Reads existing file content synchronously from disk and simulates `edit` replacement before
 * enforcing the 200-line / 25 KB growth ceiling.
 */
export function checkMemoryToolMutationSync(
  canonicalTargetPath: string,
  toolName: string,
  args: Record<string, unknown>,
): string | undefined {
  if (basename(canonicalTargetPath).toUpperCase() !== 'MEMORY.MD') return undefined
  if (toolName !== 'write' && toolName !== 'edit') return undefined

  const existing = readExistingMemoryForCapCheck(canonicalTargetPath)
  if (toolName === 'write') {
    const content = typeof args.content === 'string' ? args.content : undefined
    if (content === undefined) return undefined
    // Full-file `write` does not depend on the previous file, so keep the cap check active even if
    // reading the prior copy failed (using '' as baseline).
    return checkMemoryCap(existing.status === 'ok' ? existing.text : '', content, canonicalTargetPath)
  }

  if (existing.status === 'skip') return undefined
  // `edit`: simulate replacement synchronously on disk content
  const simulated = simulateEditReplacement(existing.text, args)
  if (simulated === undefined) return undefined
  return checkMemoryCap(existing.text, simulated, canonicalTargetPath)
}
