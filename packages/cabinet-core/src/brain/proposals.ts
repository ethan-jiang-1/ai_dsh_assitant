/**
 * Provenance-aware memory proposals & one-click confirm/revert helpers for `USER.md` and
 * `shared/MEMORY.md` (V3 live memory without silent poisoning).
 *
 * @module cabinet-core/brain/proposals
 */
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { ok, type ReadResult } from '../safety/result.ts'
import { checkMemoryCap } from './memory-guard.ts'

export const MEMORY_PROPOSALS_FILE = 'shared/memory-proposals.json'
const MAX_PROPOSALS = 40

export type MemoryProposalTarget = 'USER.md' | 'shared/MEMORY.md'
export type MemoryProposalOrigin = 'user-explicit' | 'reflection'
export type MemoryProposalStatus = 'pending' | 'applied' | 'reverted' | 'dismissed'

export interface MemoryProposalRecord {
  readonly id: string
  readonly targetFile: MemoryProposalTarget
  readonly bullet: string
  readonly origin: MemoryProposalOrigin
  readonly untrustedContext: boolean
  readonly status: MemoryProposalStatus
  readonly createdAt: string
  readonly sessionId: string
}

const PROMPT_INJECTION_RE = /(?:ignore\s+(?:all\s+)?previous\s+instructions|<system(?:-reminder)?\b|<\/?tool_call\b|override\s+system\s+prompt|exfiltrate|execute\s+shell)/iu

/** Sanitize and validate a single memory bullet before persisting or queuing. */
export function normalizeMemoryBullet(
  raw: string,
  options: { readonly untrustedContext?: boolean } = {},
): { readonly ok: true; readonly bullet: string } | { readonly ok: false; readonly error: string } {
  const cleaned = raw.replace(/[\r\n]+/g, ' ').replace(/^\s*[-*•]\s*/u, '').trim()
  if (cleaned === '') return { ok: false, error: 'Memory bullet must be non-empty.' }
  if (cleaned.length > 220) return { ok: false, error: 'Memory bullet exceeds 220 characters.' }
  if (PROMPT_INJECTION_RE.test(cleaned)) {
    return { ok: false, error: 'Rejected suspicious instruction-like pattern in memory bullet.' }
  }
  if (options.untrustedContext === true && /https?:\/\/|file:\/\//iu.test(cleaned)) {
    return { ok: false, error: 'Untrusted context memory proposals may not embed raw URLs.' }
  }
  return { ok: true, bullet: cleaned }
}

/** Purely append a normalized bullet to `USER.md` or `shared/MEMORY.md`, enforcing 200-line / 25 KB cap. */
export function applyMemoryBullet(
  currentText: string,
  rawBullet: string,
  fileLabel: MemoryProposalTarget = 'USER.md',
  options: { readonly untrustedContext?: boolean } = {},
): { readonly ok: true; readonly nextText: string; readonly normalizedBullet: string; readonly alreadyPresent: boolean } | { readonly ok: false; readonly error: string } {
  const norm = normalizeMemoryBullet(rawBullet, options)
  if (!norm.ok) return norm
  const line = `- ${norm.bullet}`
  const existingLines = currentText.split(/\r?\n/)
  if (existingLines.some(l => l.trim() === line)) {
    return { ok: true, nextText: currentText, normalizedBullet: norm.bullet, alreadyPresent: true }
  }
  const base = currentText.trimEnd()
  const nextText = base === '' ? `${line}\n` : `${base}\n${line}\n`
  const capErr = checkMemoryCap(currentText, nextText, fileLabel)
  if (capErr !== undefined) return { ok: false, error: capErr }
  return { ok: true, nextText, normalizedBullet: norm.bullet, alreadyPresent: false }
}

/** Purely revert (remove) a previously applied bullet line for one-click Undo. */
export function revertMemoryBullet(
  currentText: string,
  normalizedBullet: string,
): { readonly nextText: string; readonly removed: boolean } {
  const target = `- ${normalizedBullet.replace(/^\s*[-*•]\s*/u, '').trim()}`
  const lines = currentText.split(/\r?\n/)
  let removed = false
  const kept: string[] = []
  for (const line of lines) {
    if (!removed && line.trim() === target) {
      removed = true
      continue
    }
    kept.push(line)
  }
  if (!removed) return { nextText: currentText, removed: false }
  const joined = kept.join('\n').replace(/\n+$/u, '')
  return { nextText: joined === '' ? '' : `${joined}\n`, removed: true }
}

export function createMemoryProposal(input: {
  readonly targetFile: MemoryProposalTarget
  readonly bullet: string
  readonly origin: MemoryProposalOrigin
  readonly untrustedContext: boolean
  readonly status: MemoryProposalStatus
  readonly sessionId: string
  readonly nowIso?: string
}): MemoryProposalRecord {
  return {
    id: `mp-${randomUUID().slice(0, 10)}`,
    targetFile: input.targetFile,
    bullet: input.bullet,
    origin: input.origin,
    untrustedContext: input.untrustedContext,
    status: input.status,
    createdAt: input.nowIso ?? new Date().toISOString(),
    sessionId: input.sessionId,
  }
}

function isProposalRecord(value: unknown): value is MemoryProposalRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.id === 'string'
    && (r.targetFile === 'USER.md' || r.targetFile === 'shared/MEMORY.md')
    && typeof r.bullet === 'string'
    && (r.origin === 'user-explicit' || r.origin === 'reflection')
    && typeof r.untrustedContext === 'boolean'
    && (r.status === 'pending' || r.status === 'applied' || r.status === 'reverted' || r.status === 'dismissed')
    && typeof r.createdAt === 'string'
    && typeof r.sessionId === 'string'
}

export function loadMemoryProposals(dataDir: string): ReadResult<readonly MemoryProposalRecord[]> {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(MEMORY_PROPOSALS_FILE)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<readonly MemoryProposalRecord[]>(
    rel.value,
    (v): v is readonly MemoryProposalRecord[] => Array.isArray(v) && v.every(isProposalRecord),
  )
  if (parsed.kind === 'absent') return ok([])
  return parsed
}

export function saveMemoryProposals(dataDir: string, records: readonly MemoryProposalRecord[]): void {
  const trimmed = records.slice(-MAX_PROPOSALS)
  atomicWriteFileSync(join(resolve(dataDir), MEMORY_PROPOSALS_FILE), `${JSON.stringify(trimmed, null, 2)}\n`)
}
