/**
 * Lightweight persisted state model for V3 asynchronous cross-seat dispatches (`dispatches.json`).
 * Zero external queue or SQLite dependency: survives process restart cleanly by marking any
 * previously in-flight records as `interrupted` so the principal can retry or dismiss them.
 *
 * @module src/core/roster/dispatches
 */
import { join, resolve } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { assertLedgerWritableOrQuarantine, openExistingBoundaryOrAbsent } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { ok, type ReadResult } from '../safety/result.ts'
import type { DispatchStep } from '../internal-types.ts'
import type { DispatchRecord } from '../types.ts'
import { CABINET_PRESET_IDS } from './types.ts'

export type { DispatchStep } from '../internal-types.ts'
export type { DispatchRecord, DispatchStatus } from '../types.ts'

export const CABINET_DISPATCHES_FILE = 'dispatches.json'
const MAX_DISPATCH_RECORDS = 50

/** Immutably append a Handoff Rail step, flipping any prior `running` step to `done`. */
export function appendDispatchStep(
  record: DispatchRecord,
  label: string,
  status: DispatchStep['status'],
  at: string = new Date().toISOString(),
): readonly DispatchStep[] {
  const prev = (record.steps ?? []).map((s): DispatchStep => (s.status === 'running' ? { ...s, status: 'done' } : s))
  return [...prev.slice(-7), { label, status, at }]
}

const VALID_STATUSES = new Set<string>(['queued', 'running', 'waiting_approval', 'done', 'interrupted', 'error'])
const VALID_STEP_STATUSES = new Set<string>(['done', 'running', 'warn'])
const VALID_TAINT_PROVENANCE = new Set<string>(['local-trusted', 'web-tainted'])
const VALID_EXECUTION_MODES = new Set<string>(['subagent', 'root-session'])
const VALID_PRESETS = new Set<string>(CABINET_PRESET_IDS)

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isDispatchStep(value: unknown): value is DispatchStep {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const s = value as Record<string, unknown>
  return typeof s.label === 'string'
    && typeof s.status === 'string' && VALID_STEP_STATUSES.has(s.status)
    && typeof s.at === 'string'
}

function isDispatchRecord(value: unknown): value is DispatchRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  const requiredOk = typeof r.dispatchId === 'string'
    && typeof r.fromSeatId === 'string'
    && typeof r.fromSessionId === 'string'
    && typeof r.toSeatId === 'string'
    && typeof r.toDisplayName === 'string'
    && typeof r.title === 'string'
    && typeof r.status === 'string' && VALID_STATUSES.has(r.status)
    && typeof r.queuedAt === 'string'
  if (!requiredOk) return false
  // BUG-818: optional fields are consumed as arrays / strings / enums by appendDispatchStep,
  // the client and the boot interrupt pass — validate their shape instead of crashing later.
  if (r.steps !== undefined && (!Array.isArray(r.steps) || !r.steps.every(isDispatchStep))) return false
  if (!isOptionalString(r.toSessionId) || !isOptionalString(r.startedAt) || !isOptionalString(r.finishedAt)) return false
  if (!isOptionalString(r.reason) || !isOptionalString(r.replyPreview) || !isOptionalString(r.deliverableDir)) return false
  if (
    r.verificationReceiptSha256 !== undefined
    && (typeof r.verificationReceiptSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(r.verificationReceiptSha256))
  ) {
    return false
  }
  if (!isOptionalString(r.matterId) || !isOptionalString(r.childSessionId)) return false
  if (r.toPreset !== undefined && (typeof r.toPreset !== 'string' || !VALID_PRESETS.has(r.toPreset))) return false
  if (r.taintProvenance !== undefined && (typeof r.taintProvenance !== 'string' || !VALID_TAINT_PROVENANCE.has(r.taintProvenance))) return false
  if (r.executionMode !== undefined && (typeof r.executionMode !== 'string' || !VALID_EXECUTION_MODES.has(r.executionMode))) return false
  return true
}

/** Parse and validate a raw JSON array loaded from `dispatches.json`. */
export function parseDispatchRecordsArray(items: readonly unknown[]): ReadResult<readonly DispatchRecord[]> {
  const out: DispatchRecord[] = []
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (!isDispatchRecord(item)) {
      return { kind: 'corrupt', reason: `${CABINET_DISPATCHES_FILE}[${String(i)}] does not match DispatchRecord schema` }
    }
    out.push(item)
  }
  return ok(out)
}

export function loadDispatchRecords(dataDir: string): ReadResult<readonly DispatchRecord[]> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return ok([])
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(CABINET_DISPATCHES_FILE)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<readonly unknown[]>(
    rel.value,
    (v): v is readonly unknown[] => Array.isArray(v),
  )
  if (parsed.kind === 'absent') return ok([])
  if (parsed.kind !== 'ok') return parsed
  return parseDispatchRecordsArray(parsed.value)
}

export function trimDispatchRecords(records: readonly DispatchRecord[], maxRecords = MAX_DISPATCH_RECORDS): readonly DispatchRecord[] {
  if (records.length <= maxRecords) return records
  if (maxRecords <= 0) return []
  // BUG-816: the old code pushed every open record unconditionally, so 60 interrupted rows
  // ignored maxRecords entirely and squeezed all terminal rows out. In-flight records keep
  // priority, but the cap is now a hard ceiling for every status.
  const isInFlight = (r: DispatchRecord): boolean =>
    r.status === 'queued' || r.status === 'running' || r.status === 'waiting_approval'
  const inFlightIndexes: number[] = []
  for (let i = 0; i < records.length; i += 1) {
    const r = records[i]
    if (r !== undefined && isInFlight(r)) inFlightIndexes.push(i)
  }
  const keep = new Set<number>()
  if (inFlightIndexes.length > maxRecords) {
    // Even in-flight work has a hard cap: keep the newest `maxRecords` in-flight records.
    for (const index of inFlightIndexes.slice(-maxRecords)) keep.add(index)
  } else {
    for (const index of inFlightIndexes) keep.add(index)
    let budget = maxRecords - inFlightIndexes.length
    // Fill the remaining budget from newest to oldest (interrupted, done, error all compete
    // by recency — interrupted no longer occupies an unbounded "open" reservation).
    for (let i = records.length - 1; i >= 0 && budget > 0; i -= 1) {
      if (keep.has(i)) continue
      keep.add(i)
      budget -= 1
    }
  }
  return records.filter((_, index) => keep.has(index))
}

export function saveDispatchRecords(dataDir: string, records: readonly DispatchRecord[]): void {
  const trimmed = trimDispatchRecords(records)
  const target = join(resolve(dataDir), CABINET_DISPATCHES_FILE)
  assertLedgerWritableOrQuarantine(loadDispatchRecords(dataDir), target, CABINET_DISPATCHES_FILE)
  atomicWriteFileSync(target, `${JSON.stringify(trimmed, null, 2)}\n`)
}

/**
 * Mark any previously in-flight dispatches (`queued` / `running` / `waiting_approval`) as
 * `interrupted` when the host restarts so stale spinners never hang forever.
 */
export function markInterruptedDispatchesOnBoot(
  records: readonly DispatchRecord[],
  nowIso: string = new Date().toISOString(),
): { readonly records: readonly DispatchRecord[]; readonly interruptedCount: number } {
  let interruptedCount = 0
  const next = records.map((rec): DispatchRecord => {
    if (rec.status === 'queued' || rec.status === 'running' || rec.status === 'waiting_approval') {
      interruptedCount += 1
      return {
        ...rec,
        status: 'interrupted',
        finishedAt: nowIso,
        reason: '服务重启中断，可重新派发或忽略。',
      }
    }
    return rec
  })
  return { records: next, interruptedCount }
}
