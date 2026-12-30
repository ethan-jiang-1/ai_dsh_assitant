/**
 * DREAM persistence schemas, strict state validators, bounded IO, retention pruning, and
 * index reconstruction (`shared/dream/*`). Zero `@deepseek-ai/*` imports.
 *
 * @module src/core/dream/schema
 */
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { quarantineCorruptFile } from '../safety/atomic-write.ts'
import { ensureWorkspaceDirectory, openExistingBoundaryOrAbsent, SafeBoundaryFs, writeBoundedTextOrThrow } from '../safety/fs.ts'
import { isRecord } from '../safety/parse.ts'
import { asRelativePath } from '../safety/paths.ts'
import { describeFailure, ok, readValueOrAbsent, type ReadResult } from '../safety/result.ts'
import type {
  DreamJournalEntry,
  DreamLease,
  DreamRunStatus,
  MemoryApplyStatus,
} from '../internal-types.ts'
import type {
  DreamErrorCode,
  DreamPendingRequest,
  DreamRunRecord,
  DreamRunResult,
  DreamRunStage,
  DreamStateIndex,
  DreamSuppressionEntry,
  DreamTriggerKind,
  GrowthProposalRecord,
  MemoryApplyRecord,
  MemoryLinePatch,
  MemoryProposalOperation,
  MemoryProposalTarget,
  MemoryWriteSourceKind,
} from '../types.ts'
import type { NewConflictInput } from '../brain/conflicts.ts'
import { isGrowthProposalRecord } from '../growth/proposals.ts'

export const DREAM_ROOT_REL = 'shared/dream'
export const DREAM_STATE_REL = 'shared/dream/state.json'
export const DREAM_RUNS_DIR = 'shared/dream/runs'
export const DREAM_STAGING_DIR = 'shared/dream/staging'
export const DREAM_APPLIES_DIR = 'shared/dream/applies'
export const DREAM_SNAPSHOTS_DIR = 'shared/dream/snapshots'
export const DREAM_SUPPRESSIONS_REL = 'shared/dream/suppressions.json'
export const DREAM_JOURNAL_REL = 'shared/dream/journal.jsonl'

export const DREAM_INTERVAL_DAYS = 7
export const DREAM_AUTO_COOLDOWN_HOURS = 24
export const USER_PROMPT_BUDGET_CHARS = 2_500
export const SHARED_PROMPT_BUDGET_CHARS = 3_000
export const USER_DREAM_PRESSURE_CHARS = 1_875
export const SHARED_DREAM_PRESSURE_CHARS = 2_250
export const DREAM_MAX_OPTIONAL_MEMORY = 6
export const DREAM_MAX_OPTIONAL_GROWTH = 5
export const DREAM_APPLY_RETENTION_DAYS = 30
export const DREAM_TERMINAL_RUNS_LIMIT = 20
export const DREAM_SUPPRESSION_DAYS = 90
export const DREAM_JOURNAL_LIMIT = 500

/** Validated memory proposal operation staged for idempotent DREAM publish. */
export interface StagedDreamMemoryOp {
  readonly opKey: string
  readonly attention: 'optional'
  readonly targetFile: MemoryProposalTarget
  readonly operation: MemoryProposalOperation
  readonly bullet: string
  readonly targetLines?: readonly string[]
  readonly evidence: readonly string[]
  readonly reason: string
}

/** Validated narrow deterministic auto-clean operation staged for post-publish facade execution. */
export interface StagedDreamAutoClean {
  readonly opKey: string
  readonly targetFile: MemoryProposalTarget
  readonly summary: string
  readonly expectedBeforeHash: string
  readonly nextText: string
  readonly linePatch: MemoryLinePatch
}

/** Immutable validated DREAM staging plan persisted at `shared/dream/staging/<runId>.json`. */
export interface DreamStagingPlan {
  readonly version: 1
  readonly runId: string
  readonly sourceFingerprint: string
  readonly createdAt: string
  readonly degraded: boolean
  /**
   * False when the model response could not be parsed as valid JSON (BUG-811). The source
   * watermark (`lastSourceFingerprint`) must not advance for such a run, including after a
   * crash-resume from this persisted staging plan.
   */
  readonly modelOutputValid?: boolean
  readonly memoryOps: readonly StagedDreamMemoryOp[]
  readonly growthProposals: readonly GrowthProposalRecord[]
  readonly conflicts: readonly NewConflictInput[]
  readonly autoCleans: readonly StagedDreamAutoClean[]
}

const VALID_TRIGGERS = new Set<DreamTriggerKind>(['startup', 'idle', 'manual', 'external'])
const VALID_RUN_STATUS = new Set<DreamRunStatus>(['running', 'interrupted', 'completed', 'empty', 'failed'])
const VALID_RUN_STAGE = new Set<DreamRunStage>(['gather', 'model', 'validate', 'publish', 'done'])
const VALID_ERROR_CODES = new Set<DreamErrorCode>([
  'MODEL_UNAVAILABLE',
  'MODEL_FAILED',
  'INVALID_OUTPUT',
  'LEASE_LOST',
  'ABORTED',
  'INDEX_CORRUPT',
  'DUPLICATE_ACTIVE_RUN',
  'INTERNAL_ERROR',
])
const VALID_WRITE_SOURCES = new Set<MemoryWriteSourceKind>(['dream_apply', 'auto_clean', 'manual_edit', 'conflict_resolve'])
const VALID_APPLY_STATUS = new Set<MemoryApplyStatus>([
  'intent',
  'committed',
  'reverted',
  'needs_attention',
  'resolved_keep_current',
  'resolved_reapplied',
  'resolved_force_reverted',
])

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,120}$/u

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function isPendingRequest(value: unknown): value is DreamPendingRequest {
  if (!isRecord(value)) return false
  return typeof value.requestId === 'string'
    && typeof value.requestedAt === 'string'
    && typeof value.trigger === 'string'
    && VALID_TRIGGERS.has(value.trigger as DreamTriggerKind)
    && (value.reason === undefined || typeof value.reason === 'string')
    && (value.force === undefined || typeof value.force === 'boolean')
    && (value.lastAttemptAt === undefined || typeof value.lastAttemptAt === 'string')
    && (value.attempts === undefined || (typeof value.attempts === 'number' && Number.isFinite(value.attempts)))
}

function isDreamLease(value: unknown): value is DreamLease {
  if (!isRecord(value)) return false
  return typeof value.owner === 'string'
    && typeof value.generation === 'number'
    && Number.isFinite(value.generation)
    && typeof value.expiresAt === 'string'
    && Number.isFinite(Date.parse(value.expiresAt))
}

function isDreamRunResult(value: unknown): value is DreamRunResult {
  if (!isRecord(value)) return false
  return typeof value.degraded === 'boolean'
    && typeof value.autoCleanedCount === 'number'
    && Number.isFinite(value.autoCleanedCount)
    && isStringArray(value.memoryProposalIds)
    && isStringArray(value.growthProposalIds)
    && isStringArray(value.conflictIds)
    && (value.reason === undefined || typeof value.reason === 'string')
}

/** Validate a persisted `DreamStateIndex` payload strictly. */
export function isDreamStateIndex(value: unknown): value is DreamStateIndex {
  if (!isRecord(value)) return false
  if (value.version !== 1) return false
  if (value.pendingRequest !== undefined && !isPendingRequest(value.pendingRequest)) return false
  if (value.activeRunId !== undefined && typeof value.activeRunId !== 'string') return false
  if (value.lastDeepRunAt !== undefined && typeof value.lastDeepRunAt !== 'string') return false
  if (value.lastSourceFingerprint !== undefined && typeof value.lastSourceFingerprint !== 'string') return false
  if (typeof value.generation !== 'number' || !Number.isFinite(value.generation) || value.generation < 0) return false
  return typeof value.updatedAt === 'string'
}

/** Validate a persisted `DreamRunRecord` payload strictly. */
export function isDreamRunRecord(value: unknown): value is DreamRunRecord {
  if (!isRecord(value)) return false
  if (value.version !== 1 || typeof value.runId !== 'string' || !SAFE_ID_RE.test(value.runId)) return false
  if (value.requestId !== undefined && typeof value.requestId !== 'string') return false
  if (typeof value.trigger !== 'string' || !VALID_TRIGGERS.has(value.trigger as DreamTriggerKind)) return false
  if (typeof value.status !== 'string' || !VALID_RUN_STATUS.has(value.status as DreamRunStatus)) return false
  if (typeof value.stage !== 'string' || !VALID_RUN_STAGE.has(value.stage as DreamRunStage)) return false
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') return false
  if (value.completedAt !== undefined && typeof value.completedAt !== 'string') return false
  if (!isRecord(value.attempts) || typeof value.attempts.model !== 'number' || typeof value.attempts.restart !== 'number') {
    return false
  }
  if (!isDreamLease(value.lease) || typeof value.sourceFingerprint !== 'string') return false
  if (value.checkpoint !== undefined && typeof value.checkpoint !== 'string') return false
  if (value.result !== undefined && !isDreamRunResult(value.result)) return false
  if (value.error !== undefined) {
    if (!isRecord(value.error) || typeof value.error.code !== 'string' || !VALID_ERROR_CODES.has(value.error.code as DreamErrorCode)) {
      return false
    }
    if (typeof value.error.message !== 'string') return false
  }
  return true
}

function isMemoryLinePatchHunk(value: unknown): boolean {
  if (!isRecord(value)) return false
  return typeof value.afterStart === 'number'
    && Number.isInteger(value.afterStart)
    && value.afterStart >= 0
    && isStringArray(value.insertedLines)
    && isStringArray(value.removedLines)
    && (value.prevLine === undefined || typeof value.prevLine === 'string')
    && (value.nextLine === undefined || typeof value.nextLine === 'string')
}

function isMemoryLinePatch(value: unknown): boolean {
  if (!isRecord(value)) return false
  return isStringArray(value.insertedLines)
    && isStringArray(value.removedLines)
    && (value.hunks === undefined || (Array.isArray(value.hunks) && value.hunks.every(isMemoryLinePatchHunk)))
}

function isNewConflictInput(value: unknown): value is NewConflictInput {
  if (!isRecord(value)) return false
  return (value.targetFile === 'USER.md' || value.targetFile === 'shared/MEMORY.md')
    && typeof value.existingClaim === 'string'
    && typeof value.proposedClaim === 'string'
    && typeof value.sourceSessionId === 'string'
    && typeof value.untrusted === 'boolean'
    && (value.confidential === undefined || typeof value.confidential === 'boolean')
    && (value.nowIso === undefined || typeof value.nowIso === 'string')
}

/** Validate a `MemoryApplyRecord` payload strictly. */
export function isMemoryApplyRecord(value: unknown): value is MemoryApplyRecord {
  if (!isRecord(value)) return false
  if (value.version !== 1 || typeof value.opId !== 'string' || !SAFE_ID_RE.test(value.opId)) return false
  if (value.proposalId !== undefined && typeof value.proposalId !== 'string') return false
  if (value.conflictId !== undefined && typeof value.conflictId !== 'string') return false
  if (value.dreamRunId !== undefined && typeof value.dreamRunId !== 'string') return false
  if (value.opKey !== undefined && typeof value.opKey !== 'string') return false
  if (typeof value.sourceKind !== 'string' || !VALID_WRITE_SOURCES.has(value.sourceKind as MemoryWriteSourceKind)) return false
  if (typeof value.targetFile !== 'string') return false
  if (typeof value.status !== 'string' || !VALID_APPLY_STATUS.has(value.status as MemoryApplyStatus)) return false
  if (typeof value.beforeHash !== 'string' || typeof value.afterHash !== 'string' || typeof value.beforeSnapshot !== 'string') {
    return false
  }
  if (!isMemoryLinePatch(value.linePatch)) {
    return false
  }
  if (value.summary !== undefined && typeof value.summary !== 'string') return false
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string') return false
  return value.lastError === undefined || typeof value.lastError === 'string'
}

function isStagingMemoryOp(value: unknown): value is StagedDreamMemoryOp {
  if (!isRecord(value)) return false
  const validOp = value.operation === 'append' || value.operation === 'rewrite' || value.operation === 'merge' || value.operation === 'delete'
  return typeof value.opKey === 'string'
    && (value.attention === undefined || value.attention === 'optional')
    && (value.targetFile === 'USER.md' || value.targetFile === 'shared/MEMORY.md')
    && validOp
    && typeof value.bullet === 'string'
    && (value.targetLines === undefined || isStringArray(value.targetLines))
    && isStringArray(value.evidence)
    && typeof value.reason === 'string'
}

function isStagingAutoClean(value: unknown): value is StagedDreamAutoClean {
  if (!isRecord(value)) return false
  return typeof value.opKey === 'string'
    && (value.targetFile === 'USER.md' || value.targetFile === 'shared/MEMORY.md')
    && typeof value.summary === 'string'
    && typeof value.expectedBeforeHash === 'string'
    && typeof value.nextText === 'string'
    && isMemoryLinePatch(value.linePatch)
}

function isDreamStagingPlan(value: unknown): value is DreamStagingPlan {
  if (!isRecord(value)) return false
  return value.version === 1
    && typeof value.runId === 'string'
    && typeof value.sourceFingerprint === 'string'
    && typeof value.createdAt === 'string'
    && typeof value.degraded === 'boolean'
    && (value.modelOutputValid === undefined || typeof value.modelOutputValid === 'boolean')
    && Array.isArray(value.memoryOps)
    && value.memoryOps.every(isStagingMemoryOp)
    && Array.isArray(value.growthProposals)
    && value.growthProposals.every(isGrowthProposalRecord)
    && Array.isArray(value.conflicts)
    && value.conflicts.every(isNewConflictInput)
    && Array.isArray(value.autoCleans)
    && value.autoCleans.every(isStagingAutoClean)
}

function isSuppressionEntry(value: unknown): value is DreamSuppressionEntry {
  if (!isRecord(value)) return false
  return typeof value.opKey === 'string'
    && (value.reason === 'dismissed' || value.reason === 'reverted')
    && typeof value.createdAt === 'string'
    && typeof value.expiresAt === 'string'
    && Number.isFinite(Date.parse(value.expiresAt))
}

function safeIdOrThrow(id: string, kind: string): string {
  const trimmed = id.trim()
  if (!SAFE_ID_RE.test(trimmed)) throw new Error(`Invalid DREAM ${kind} id: "${id}"`)
  return trimmed
}

function openDataDirIfPresent(dataDir: string): SafeBoundaryFs | undefined {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // fail-open-ok: read-only listing/cleanup helper | owner: cabinet-core | approver: arch | expires: 2027-06-30
  return opened.kind === 'ok' ? opened.value : undefined
}

/** Load `shared/dream/state.json` via `SafeBoundaryFs` so corrupt state is surfaced explicitly. */
export function loadDreamState(dataDir: string): ReadResult<DreamStateIndex> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(DREAM_STATE_REL)
  if (rel.kind !== 'ok') return rel
  return opened.value.readJson(rel.value, isDreamStateIndex)
}

/** Persist `shared/dream/state.json` atomically inside `SafeBoundaryFs`. */
export function saveDreamState(dataDir: string, state: DreamStateIndex): void {
  writeBoundedTextOrThrow(dataDir, DREAM_STATE_REL, `${JSON.stringify(state, null, 2)}\n`)
}

/** Quarantine a corrupt `shared/dream/state.json` without overwriting memory files. */
export function quarantineCorruptDreamState(dataDir: string): string | undefined {
  return quarantineCorruptFile(join(resolve(dataDir), DREAM_STATE_REL))
}

/** Load a single DREAM run record from `shared/dream/runs/<runId>.json`. */
export function loadDreamRun(dataDir: string, runId: string): ReadResult<DreamRunRecord> {
  const cleanId = safeIdOrThrow(runId, 'run')
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(`${DREAM_RUNS_DIR}/${cleanId}.json`)
  if (rel.kind !== 'ok') return rel
  return opened.value.readJson(rel.value, isDreamRunRecord)
}

/** Persist a DREAM run record atomically under `shared/dream/runs/<runId>.json`. */
export function saveDreamRun(dataDir: string, run: DreamRunRecord): void {
  const cleanId = safeIdOrThrow(run.runId, 'run')
  writeBoundedTextOrThrow(dataDir, `${DREAM_RUNS_DIR}/${cleanId}.json`, `${JSON.stringify(run, null, 2)}\n`)
}

/** Scan `shared/dream/runs/*.json` directly from disk, ordered newest first by `createdAt`. */
export function listDreamRuns(dataDir: string): readonly DreamRunRecord[] {
  const boundary = openDataDirIfPresent(dataDir)
  const dirRel = asRelativePath(DREAM_RUNS_DIR)
  // fail-open-ok: read-only dream-run listing | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (boundary === undefined || dirRel.kind !== 'ok') return []
  const listed = boundary.list(dirRel.value)
  // fail-open-ok: read-only dream-run listing; absent reads as empty | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (listed.kind !== 'ok') return []
  const out: DreamRunRecord[] = []
  for (const name of listed.value) {
    if (!name.endsWith('.json')) continue
    const fileRel = asRelativePath(`${DREAM_RUNS_DIR}/${name}`)
    if (fileRel.kind !== 'ok') continue
    const parsed = boundary.readJson(fileRel.value, isDreamRunRecord)
    if (parsed.kind === 'ok') out.push(parsed.value)
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.lease.generation - a.lease.generation)
}

/** Load an immutable staging plan for `runId` if present. */
export function loadDreamStaging(dataDir: string, runId: string): ReadResult<DreamStagingPlan> {
  const cleanId = safeIdOrThrow(runId, 'staging')
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(`${DREAM_STAGING_DIR}/${cleanId}.json`)
  if (rel.kind !== 'ok') return rel
  return opened.value.readJson(rel.value, isDreamStagingPlan)
}

/** Persist an immutable staging plan atomically under `shared/dream/staging/<runId>.json`. */
export function saveDreamStaging(dataDir: string, plan: DreamStagingPlan): void {
  const cleanId = safeIdOrThrow(plan.runId, 'staging')
  writeBoundedTextOrThrow(dataDir, `${DREAM_STAGING_DIR}/${cleanId}.json`, `${JSON.stringify(plan, null, 2)}\n`)
}

/** Remove a completed/obsolete staging plan from `shared/dream/staging/<runId>.json`. */
export function deleteDreamStaging(dataDir: string, runId: string): void {
  const cleanId = safeIdOrThrow(runId, 'staging')
  const boundary = openDataDirIfPresent(dataDir)
  const rel = asRelativePath(`${DREAM_STAGING_DIR}/${cleanId}.json`)
  if (boundary !== undefined && rel.kind === 'ok') boundary.remove(rel.value)
}

/** Load a single write-facade apply record from `shared/dream/applies/<opId>.json`. */
export function loadMemoryApply(dataDir: string, opId: string): ReadResult<MemoryApplyRecord> {
  const cleanId = safeIdOrThrow(opId, 'apply')
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(`${DREAM_APPLIES_DIR}/${cleanId}.json`)
  if (rel.kind !== 'ok') return rel
  return opened.value.readJson(rel.value, isMemoryApplyRecord)
}

/** Persist a write-facade apply record atomically under `shared/dream/applies/<opId>.json`. */
export function saveMemoryApply(dataDir: string, record: MemoryApplyRecord): void {
  const cleanId = safeIdOrThrow(record.opId, 'apply')
  writeBoundedTextOrThrow(dataDir, `${DREAM_APPLIES_DIR}/${cleanId}.json`, `${JSON.stringify(record, null, 2)}\n`)
}

/** Scan `shared/dream/applies/*.json` directly from disk, ordered newest first by `updatedAt`/`createdAt`. */
export function listMemoryApplies(dataDir: string): readonly MemoryApplyRecord[] {
  const boundary = openDataDirIfPresent(dataDir)
  const dirRel = asRelativePath(DREAM_APPLIES_DIR)
  // fail-open-ok: read-only memory-apply listing; prune checks count | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (boundary === undefined || dirRel.kind !== 'ok') return []
  const listed = boundary.list(dirRel.value)
  // fail-open-ok: read-only memory-apply listing; prune checks count | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (listed.kind !== 'ok') return []
  const out: MemoryApplyRecord[] = []
  for (const name of listed.value) {
    if (!name.endsWith('.json')) continue
    const fileRel = asRelativePath(`${DREAM_APPLIES_DIR}/${name}`)
    if (fileRel.kind !== 'ok') continue
    const parsed = boundary.readJson(fileRel.value, isMemoryApplyRecord)
    if (parsed.kind === 'ok') out.push(parsed.value)
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.updatedAt.localeCompare(a.updatedAt))
}

/** Compute hex SHA-256 hash for a UTF-8 text payload. */
export function sha256TextHex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Persist a pre-mutation full-text snapshot under `shared/dream/snapshots/<sha256>.txt`. */
export function writeDreamSnapshot(dataDir: string, content: string): { readonly hash: string; readonly relPath: string } {
  const hash = sha256TextHex(content)
  const relPath = `${DREAM_SNAPSHOTS_DIR}/${hash}.txt`
  const existingBoundary = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') throw new Error(`refusing to write ${relPath}: ${describeFailure(rel) ?? rel.kind}`)
  if (existingBoundary.kind === 'ok') {
    const existing = existingBoundary.value.resolveRegularFile(rel.value)
    if (existing.kind === 'ok') return { hash, relPath }
    if (existing.kind !== 'absent') {
      throw new Error(`refusing to write ${relPath}: ${describeFailure(existing) ?? existing.kind}`)
    }
  } else if (existingBoundary.kind !== 'absent') {
    throw new Error(`refusing to write ${relPath}: ${describeFailure(existingBoundary) ?? existingBoundary.kind}`)
  }
  writeBoundedTextOrThrow(dataDir, relPath, content)
  return { hash, relPath }
}

/** Read a snapshot file referenced by `relPath` (`shared/dream/snapshots/<hash>.txt` or `snapshots/<hash>.txt`). */
export function readDreamSnapshot(dataDir: string, beforeSnapshot: string): ReadResult<string> {
  const normalized = beforeSnapshot.startsWith(`${DREAM_ROOT_REL}/`)
    ? beforeSnapshot
    : `${DREAM_ROOT_REL}/${beforeSnapshot.replace(/^\/+/u, '')}`
  const rel = asRelativePath(normalized)
  if (rel.kind !== 'ok') return rel
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  return opened.value.readText(rel.value)
}

/** Load active `opKey` cooldown suppressions from `shared/dream/suppressions.json`. */
export function loadDreamSuppressions(dataDir: string, nowIso?: string): ReadResult<readonly DreamSuppressionEntry[]> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return ok([])
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(DREAM_SUPPRESSIONS_REL)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<readonly DreamSuppressionEntry[]>(
    rel.value,
    (v): v is readonly DreamSuppressionEntry[] => Array.isArray(v) && v.every(isSuppressionEntry),
  )
  if (parsed.kind === 'absent') return ok([])
  if (parsed.kind !== 'ok') return parsed
  if (nowIso === undefined) return parsed
  const nowMs = Date.parse(nowIso)
  if (!Number.isFinite(nowMs)) return parsed
  return ok(parsed.value.filter(entry => Date.parse(entry.expiresAt) > nowMs))
}

/** Persist `opKey` suppressions atomically inside `SafeBoundaryFs`. */
export function saveDreamSuppressions(dataDir: string, entries: readonly DreamSuppressionEntry[]): void {
  writeBoundedTextOrThrow(dataDir, DREAM_SUPPRESSIONS_REL, `${JSON.stringify(entries, null, 2)}\n`)
}

/** Add or refresh a 90-day suppression entry for a dismissed or reverted DREAM `opKey`. */
export function addDreamSuppression(
  dataDir: string,
  opKey: string,
  reason: 'dismissed' | 'reverted',
  nowIso = new Date().toISOString(),
  ttlDays = DREAM_SUPPRESSION_DAYS,
): readonly DreamSuppressionEntry[] {
  const loaded = loadDreamSuppressions(dataDir, nowIso)
  // BUG-929: never collapse a corrupt/unreadable suppressions ledger to `[]` and wipe 90-day suppressions.
  if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
    throw new Error(`refusing to overwrite ${loaded.kind} ${DREAM_SUPPRESSIONS_REL}`)
  }
  const current = readValueOrAbsent(loaded, [])
  const nowMs = Date.parse(nowIso)
  const expiresMs = (Number.isFinite(nowMs) ? nowMs : Date.now()) + ttlDays * 24 * 60 * 60 * 1000
  const expiresAt = new Date(expiresMs).toISOString()
  const filtered = current.filter(e => e.opKey !== opKey)
  const next: readonly DreamSuppressionEntry[] = [...filtered, { opKey, reason, createdAt: nowIso, expiresAt }]
  saveDreamSuppressions(dataDir, next)
  return next
}

/** True when `opKey` currently sits inside an active suppression cooldown window. */
export function isOpKeySuppressed(
  suppressions: readonly DreamSuppressionEntry[],
  opKey: string,
  nowIso = new Date().toISOString(),
): boolean {
  const nowMs = Date.parse(nowIso)
  return suppressions.some((entry) => {
    if (entry.opKey !== opKey) return false
    const exp = Date.parse(entry.expiresAt)
    return !Number.isFinite(nowMs) || !Number.isFinite(exp) || exp > nowMs
  })
}

/** Append one audit line to `shared/dream/journal.jsonl` without rewriting or dropping corrupt lines (`BUG-929`). */
export function appendDreamJournal(dataDir: string, entry: DreamJournalEntry): void {
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') return
  const opened = SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return
  const journalRel = asRelativePath(DREAM_JOURNAL_REL)
  if (journalRel.kind !== 'ok') return
  opened.value.appendTextSync(journalRel.value, `${JSON.stringify(entry)}\n`)
}

/** Read parsed audit journal entries from `shared/dream/journal.jsonl` (oldest to newest). */
export function readDreamJournal(dataDir: string): readonly DreamJournalEntry[] {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // fail-open-ok: read-only dream journal viewer | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return []
  const journalRel = asRelativePath(DREAM_JOURNAL_REL)
  // fail-open-ok: constant relative path guard | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (journalRel.kind !== 'ok') return []
  const read = opened.value.readText(journalRel.value)
  // fail-open-ok: read-only dream journal viewer | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (read.kind !== 'ok') return []
  const raw = read.value
  const out: DreamJournalEntry[] = []
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!isRecord(parsed)) continue
      if (typeof parsed.timestamp !== 'string' || typeof parsed.kind !== 'string' || typeof parsed.detail !== 'string') continue
      out.push({
        timestamp: parsed.timestamp,
        kind: parsed.kind,
        detail: parsed.detail,
        ...(typeof parsed.runId === 'string' ? { runId: parsed.runId } : {}),
        ...(typeof parsed.opId === 'string' ? { opId: parsed.opId } : {}),
        ...(typeof parsed.targetFile === 'string' ? { targetFile: parsed.targetFile } : {}),
      })
    } catch {
      // Skip partial/corrupt trailing journal lines cleanly
    }
  }
  return out.slice(-DREAM_JOURNAL_LIMIT)
}

/**
 * Reconstruct `shared/dream/state.json` purely from authoritative `runs/` and `applies/` files on disk.
 * Never modifies `USER.md`, `shared/MEMORY.md`, or advisor `MEMORY.md` files.
 */
export function rebuildDreamStateFromDisk(dataDir: string, nowIso = new Date().toISOString()): DreamStateIndex {
  // BUG-973 (parity with BUG-929): fail closed if any runs/*.json file is corrupt or unreadable
  // instead of computing a regressed monotonic `generation` / watermark from a partial view.
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok' && opened.kind !== 'absent') {
    throw new Error(`refusing to rebuild DREAM state: ${describeFailure(opened) ?? opened.kind}`)
  }
  let rawRunFileCount = 0
  if (opened.kind === 'ok') {
    const runsRel = asRelativePath(DREAM_RUNS_DIR)
    if (runsRel.kind !== 'ok') {
      throw new Error(`refusing to rebuild DREAM state: ${describeFailure(runsRel) ?? runsRel.kind}`)
    }
    const listed = opened.value.list(runsRel.value)
    if (listed.kind === 'ok') {
      rawRunFileCount = listed.value.filter(f => f.endsWith('.json')).length
    } else if (listed.kind !== 'absent') {
      throw new Error(`refusing to rebuild DREAM state: cannot read ${DREAM_RUNS_DIR}: ${describeFailure(listed) ?? listed.kind}`)
    }
  }
  const runs = listDreamRuns(dataDir)
  if (runs.length < rawRunFileCount) {
    throw new Error(
      `refusing to rebuild DREAM state: ${rawRunFileCount - runs.length} corrupt or unreadable run file(s) in ${DREAM_RUNS_DIR}`,
    )
  }
  let maxGen = 0
  for (const run of runs) {
    if (run.lease.generation > maxGen) maxGen = run.lease.generation
  }
  // BUG-930: ignore degraded completions (parity with BUG-811) and rank by completedAt/updatedAt, not createdAt.
  const lastTerminal = runs
    .filter(r => (r.status === 'completed' || r.status === 'empty') && r.result?.degraded !== true)
    .sort((a, b) => (Date.parse(b.completedAt ?? b.updatedAt) || 0) - (Date.parse(a.completedAt ?? a.updatedAt) || 0))[0]
  // Only a live `running` run owns `activeRunId`; historical `interrupted` runs are resumable via
  // their staging file and must not be bound back to the active-run fence.
  const activeRun = runs.find(r => r.status === 'running')
  const rebuilt: DreamStateIndex = {
    version: 1,
    generation: maxGen + 1,
    updatedAt: nowIso,
    ...(activeRun !== undefined ? { activeRunId: activeRun.runId } : {}),
    ...(lastTerminal?.completedAt !== undefined || lastTerminal?.updatedAt !== undefined
      ? { lastDeepRunAt: lastTerminal.completedAt ?? lastTerminal.updatedAt }
      : {}),
    ...(lastTerminal !== undefined ? { lastSourceFingerprint: lastTerminal.sourceFingerprint } : {}),
  }
  saveDreamState(dataDir, rebuilt)
  appendDreamJournal(dataDir, {
    timestamp: nowIso,
    kind: 'index_rebuilt',
    detail: `Rebuilt DREAM state index from ${runs.length} run(s) and ${listMemoryApplies(dataDir).length} apply record(s).`,
  })
  return rebuilt
}

/**
 * Enforce bounded retention on `shared/dream/` without ever dropping active/interrupted runs or
 * unresolved `needs_attention` apply records.
 */
export function pruneDreamRetention(dataDir: string, nowIso = new Date().toISOString()): void {
  const nowMs = Date.parse(nowIso)
  const applyCutoffMs = (Number.isFinite(nowMs) ? nowMs : Date.now()) - DREAM_APPLY_RETENTION_DAYS * 24 * 60 * 60 * 1000

  // 1. Prune terminal applies older than 30 days (NEVER prune `intent` or `needs_attention`),
  // then delete unreferenced snapshots — skipping snapshot deletion whenever any apply file on disk
  // failed to parse (`BUG-929` fail-closed).
  const boundary = openDataDirIfPresent(dataDir)
  let rawApplyFileCount = 0
  if (boundary !== undefined) {
    const appliesRel = asRelativePath(DREAM_APPLIES_DIR)
    if (appliesRel.kind === 'ok') {
      const listed = boundary.list(appliesRel.value)
      if (listed.kind === 'ok') {
        rawApplyFileCount = listed.value.filter(f => f.endsWith('.json')).length
      } else if (listed.kind !== 'absent') {
        rawApplyFileCount = -1
      }
    }
  }
  const applies = listMemoryApplies(dataDir)
  const sawUnparsedApply = rawApplyFileCount < 0 || applies.length < rawApplyFileCount
  const keptSnapshotNames = new Set<string>()
  for (const rec of applies) {
    const isProtectedStatus = rec.status === 'intent' || rec.status === 'needs_attention'
    const ts = Date.parse(rec.updatedAt || rec.createdAt)
    const expired = !isProtectedStatus && Number.isFinite(ts) && ts < applyCutoffMs
    if (expired) {
      const applyRel = asRelativePath(`${DREAM_APPLIES_DIR}/${rec.opId}.json`)
      if (boundary !== undefined && applyRel.kind === 'ok') boundary.remove(applyRel.value)
    } else {
      const snapName = rec.beforeSnapshot.split('/').pop()
      if (snapName !== undefined && snapName !== '') keptSnapshotNames.add(snapName)
    }
  }
  if (!sawUnparsedApply && boundary !== undefined) {
    const snapDirRel = asRelativePath(DREAM_SNAPSHOTS_DIR)
    if (snapDirRel.kind === 'ok') {
      const listedSnaps = boundary.list(snapDirRel.value)
      if (listedSnaps.kind === 'ok') {
        for (const file of listedSnaps.value) {
          if (file.endsWith('.txt') && !keptSnapshotNames.has(file)) {
            const snapRel = asRelativePath(`${DREAM_SNAPSHOTS_DIR}/${file}`)
            if (snapRel.kind === 'ok') boundary.remove(snapRel.value)
          }
        }
      }
    }
  }

  // 2. Keep newest 20 terminal runs; a live run and an interrupted run WITH a staging checkpoint
  // are never pruned. Interrupted runs without staging can never resume, so they join the
  // terminal retention pool instead of accumulating forever.
  const runs = listDreamRuns(dataDir)
  const terminal = runs.filter(r => r.status === 'completed' || r.status === 'empty' || r.status === 'failed'
    || (r.status === 'interrupted' && loadDreamStaging(dataDir, r.runId).kind !== 'ok'))
  for (const staleRun of terminal.slice(DREAM_TERMINAL_RUNS_LIMIT)) {
    const runRel = asRelativePath(`${DREAM_RUNS_DIR}/${staleRun.runId}.json`)
    if (boundary !== undefined && runRel.kind === 'ok') boundary.remove(runRel.value)
    deleteDreamStaging(dataDir, staleRun.runId)
  }

  // 3. Prune expired suppressions
  const suppRes = loadDreamSuppressions(dataDir, nowIso)
  if (suppRes.kind === 'ok') {
    saveDreamSuppressions(dataDir, suppRes.value)
  }
}
