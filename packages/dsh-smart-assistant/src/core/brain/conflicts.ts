/**
 * Memory conflict freeze queue (`shared/conflicts.json`, B10).
 *
 * When a new observation contradicts an existing memory claim, we NEVER silently overwrite the old
 * fact — instead we freeze the pair into `shared/conflicts.json` so the principal chooses explicitly.
 *
 * @module src/core/brain/conflicts
 */
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { assertLedgerWritableOrQuarantine, openExistingBoundaryOrAbsent } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import type { ConflictResolution } from '../internal-types.ts'
import type { MemoryConflict } from '../types.ts'
import { applyMemoryBullet, revertMemoryBullet } from './proposals.ts'

export type { ConflictResolution } from '../internal-types.ts'
export type { MemoryConflict } from '../types.ts'

export const CONFLICTS_REL_PATH = 'shared/conflicts.json'

function validateConflictList(raw: unknown): ReadResult<readonly MemoryConflict[]> {
  if (!Array.isArray(raw)) return corrupt('conflicts.json must be a JSON array')
  const items: readonly unknown[] = raw
  const out: MemoryConflict[] = []
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return corrupt(`conflicts.json[${i}] must be an object`)
    }
    const r = item as Record<string, unknown>
    if (
      typeof r.id !== 'string'
      || typeof r.targetFile !== 'string'
      || typeof r.existingClaim !== 'string'
      || typeof r.proposedClaim !== 'string'
      || typeof r.sourceSessionId !== 'string'
      || typeof r.untrusted !== 'boolean'
      || typeof r.detectedAt !== 'string'
      || (r.status !== 'pending' && r.status !== 'keep_existing' && r.status !== 'accept_proposed')
      || (r.confidential !== undefined && typeof r.confidential !== 'boolean')
    ) {
      return corrupt(`conflicts.json[${i}] has invalid schema`)
    }
    out.push({
      id: r.id,
      targetFile: r.targetFile,
      existingClaim: r.existingClaim,
      proposedClaim: r.proposedClaim,
      sourceSessionId: r.sourceSessionId,
      untrusted: r.untrusted,
      ...(r.confidential === true ? { confidential: true } : {}),
      detectedAt: r.detectedAt,
      status: r.status,
      ...(typeof r.resolvedAt === 'string' ? { resolvedAt: r.resolvedAt } : {}),
    })
  }
  return ok(out)
}

export function loadConflicts(dataDir: string): ReadResult<readonly MemoryConflict[]> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return ok([])
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(CONFLICTS_REL_PATH)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<unknown>(rel.value, (v): v is unknown => v !== undefined)
  if (parsed.kind === 'absent') return ok([])
  if (parsed.kind !== 'ok') return parsed
  return validateConflictList(parsed.value)
}

export function saveConflicts(dataDir: string, conflicts: readonly MemoryConflict[]): void {
  const target = join(resolve(dataDir), CONFLICTS_REL_PATH)
  assertLedgerWritableOrQuarantine(loadConflicts(dataDir), target, CONFLICTS_REL_PATH)
  atomicWriteFileSync(target, `${JSON.stringify(conflicts, null, 2)}\n`)
}

export interface NewConflictInput {
  readonly targetFile: string
  readonly existingClaim: string
  readonly proposedClaim: string
  readonly sourceSessionId: string
  readonly untrusted: boolean
  readonly confidential?: boolean
  readonly nowIso?: string
}

/** Freeze a contradicting claim pair into the conflict queue (idempotent on identical claim pair). */
export function enqueueConflict(
  conflicts: readonly MemoryConflict[],
  input: NewConflictInput,
): readonly MemoryConflict[] {
  const existingNorm = input.existingClaim.trim()
  const proposedNorm = input.proposedClaim.trim()
  if (conflicts.some(c =>
    c.status === 'pending'
    && c.targetFile === input.targetFile
    && c.existingClaim === existingNorm
    && c.proposedClaim === proposedNorm)) {
    return conflicts
  }
  const baseId = `cfl-${createHash('sha256').update(`${input.targetFile}|${existingNorm}|${proposedNorm}`).digest('hex').slice(0, 10)}`
  const usedIds = new Set(conflicts.map(c => c.id))
  let id = baseId
  let suffix = 2
  while (usedIds.has(id)) {
    id = `${baseId}-${suffix}`
    suffix += 1
  }
  const entry: MemoryConflict = {
    id,
    targetFile: input.targetFile,
    existingClaim: existingNorm,
    proposedClaim: proposedNorm,
    sourceSessionId: input.sourceSessionId,
    untrusted: input.untrusted,
    ...(input.confidential === true ? { confidential: true } : {}),
    detectedAt: input.nowIso ?? new Date().toISOString(),
    status: 'pending',
  }
  return [...conflicts, entry]
}

/** Resolve one frozen conflict by principal selection (`keep_existing` or `accept_proposed`). */
export function resolveConflict(
  conflicts: readonly MemoryConflict[],
  conflictId: string,
  resolution: Exclude<ConflictResolution, 'pending'>,
  nowIso: string = new Date().toISOString(),
): readonly MemoryConflict[] {
  return conflicts.map(entry =>
    entry.id === conflictId ? { ...entry, status: resolution, resolvedAt: nowIso } : entry,
  )
}

/** Consolidation marks a deletion by prefixing the claim; it is an instruction, never memory text. */
const DELETE_CLAIM_PREFIX_RE = /^\[delete\]\s*/iu

export interface ApplyConflictClaimInput {
  readonly currentText: string
  readonly existingClaim: string
  readonly proposedClaim: string
  /** Human-readable target label used by the 200-line / 25 KB cap message. */
  readonly fileLabel: string
  /** Inherit untrusted taint check so external conflicts cannot inject raw URLs (BUG-291). */
  readonly untrustedContext?: boolean
}

export type ApplyConflictClaimResult =
  | {
    readonly ok: true
    readonly nextText: string
    /** The normalized claim actually persisted (never carries a `[delete]` marker). */
    readonly normalizedClaim: string
    readonly changed: boolean
    readonly deleted: boolean
    readonly replacedLine?: string
  }
  | { readonly ok: false; readonly error: string }

function normalizeClaimForMatch(claim: string): string {
  return claim.replace(/\s+/gu, ' ').trim().toLowerCase()
}

/** Remove one bullet line carrying `claim` (exact line first, then a whitespace-tolerant body match). */
function removeClaimLine(currentText: string, claim: string): { readonly nextText: string; readonly removed: boolean } {
  const exact = revertMemoryBullet(currentText, claim)
  if (exact.removed) return exact
  const needle = normalizeClaimForMatch(claim)
  if (needle === '') return { nextText: currentText, removed: false }
  const lines = currentText.split(/\r?\n/)
  const index = lines.findIndex((line) => {
    if (!/^\s*[-*•]\s+/u.test(line)) return false
    const body = normalizeClaimForMatch(line.replace(/^\s*[-*•]\s+/u, ''))
    return body === needle || body.startsWith(`${needle} ｜ `)
  })
  if (index === -1) return { nextText: currentText, removed: false }
  const kept = [...lines.slice(0, index), ...lines.slice(index + 1)]
  const joined = kept.join('\n').replace(/\n+$/u, '')
  return { nextText: joined === '' ? '' : `${joined}\n`, removed: true }
}

/**
 * Purely apply one accepted conflict to the target memory file (BUG-147).
 *
 * - `accept_proposed` SUPERSEDES `existingClaim` in place instead of appending beside it, so a
 *   resolved contradiction never leaves two mutually exclusive bullets in the same file;
 * - a `[delete] <claim>` proposed claim removes the frozen line and never lands as literal text;
 * - the shared bullet normalizer + 200-line / 25 KB cap run first, so a refused write is reported
 *   to the caller instead of being silently dropped.
 */
export function applyConflictClaim(input: ApplyConflictClaimInput): ApplyConflictClaimResult {
  const proposed = input.proposedClaim.trim()
  const deleteMatch = DELETE_CLAIM_PREFIX_RE.exec(proposed)
  if (deleteMatch !== null) {
    // BUG-700: a `[delete]` conflict may only remove the frozen existing claim. The proposal's
    // suffix is model-controlled text and must never pick a different (unrelated) bullet to delete.
    const claim = input.existingClaim.trim()
    if (claim === '') return { ok: false, error: 'Conflict deletion carries no claim to remove.' }
    const removed = removeClaimLine(input.currentText, claim)
    return {
      ok: true,
      nextText: removed.nextText,
      normalizedClaim: claim,
      changed: removed.removed,
      deleted: true,
    }
  }

  const existing = input.existingClaim.trim()
  const applied = applyMemoryBullet(input.currentText, proposed, input.fileLabel, {
    ...(existing !== '' ? { replaces: existing } : {}),
    ...(input.untrustedContext !== undefined ? { untrustedContext: input.untrustedContext } : {}),
  })
  if (!applied.ok) return applied
  return {
    ok: true,
    nextText: applied.nextText,
    normalizedClaim: applied.normalizedBullet,
    changed: !applied.alreadyPresent,
    deleted: false,
    ...(applied.replacedLine !== undefined ? { replacedLine: applied.replacedLine } : {}),
  }
}
