/**
 * Memory conflict freeze queue (`shared/conflicts.json`, B10).
 *
 * When a new observation contradicts an existing memory claim, we NEVER silently overwrite the old
 * fact — instead we freeze the pair into `shared/conflicts.json` so the principal chooses explicitly.
 *
 * @module cabinet-core/brain/conflicts
 */
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'

export const CONFLICTS_REL_PATH = 'shared/conflicts.json'

export type ConflictResolution = 'pending' | 'keep_existing' | 'accept_proposed'

export interface MemoryConflict {
  readonly id: string
  readonly targetFile: string
  readonly existingClaim: string
  readonly proposedClaim: string
  readonly sourceSessionId: string
  readonly untrusted: boolean
  readonly detectedAt: string
  readonly status: ConflictResolution
  readonly resolvedAt?: string
}

function validateConflictList(raw: unknown): ReadResult<readonly MemoryConflict[]> {
  if (!Array.isArray(raw)) return corrupt('conflicts.json must be a JSON array')
  const out: MemoryConflict[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]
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
      detectedAt: r.detectedAt,
      status: r.status,
      ...(typeof r.resolvedAt === 'string' ? { resolvedAt: r.resolvedAt } : {}),
    })
  }
  return ok(out)
}

export function loadConflicts(dataDir: string): ReadResult<readonly MemoryConflict[]> {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(CONFLICTS_REL_PATH)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<unknown>(rel.value, (v): v is unknown => v !== undefined)
  if (parsed.kind === 'absent') return ok([])
  if (parsed.kind !== 'ok') return parsed
  return validateConflictList(parsed.value)
}

export function saveConflicts(dataDir: string, conflicts: readonly MemoryConflict[]): void {
  const loaded = loadConflicts(dataDir)
  if (loaded.kind !== 'ok' && loaded.kind !== 'absent') quarantineCorruptFile(join(resolve(dataDir), CONFLICTS_REL_PATH))
  atomicWriteFileSync(join(resolve(dataDir), CONFLICTS_REL_PATH), `${JSON.stringify(conflicts, null, 2)}\n`)
}

export interface NewConflictInput {
  readonly targetFile: string
  readonly existingClaim: string
  readonly proposedClaim: string
  readonly sourceSessionId: string
  readonly untrusted: boolean
  readonly nowIso?: string
}

/** Freeze a contradicting claim pair into the conflict queue (idempotent on identical claim pair). */
export function enqueueConflict(
  conflicts: readonly MemoryConflict[],
  input: NewConflictInput,
): readonly MemoryConflict[] {
  const existingNorm = input.existingClaim.trim()
  const proposedNorm = input.proposedClaim.trim()
  const id = `cfl-${createHash('sha256').update(`${input.targetFile}|${existingNorm}|${proposedNorm}`).digest('hex').slice(0, 10)}`
  if (conflicts.some(c => c.id === id && c.status === 'pending')) return conflicts
  const entry: MemoryConflict = {
    id,
    targetFile: input.targetFile,
    existingClaim: existingNorm,
    proposedClaim: proposedNorm,
    sourceSessionId: input.sourceSessionId,
    untrusted: input.untrusted,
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
