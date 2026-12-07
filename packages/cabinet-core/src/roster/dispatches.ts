/**
 * Lightweight persisted state model for V3 asynchronous cross-seat dispatches (`dispatches.json`).
 * Zero external queue or SQLite dependency: survives process restart cleanly by marking any
 * previously in-flight records as `interrupted` so the principal can retry or dismiss them.
 *
 * @module cabinet-core/roster/dispatches
 */
import { join, resolve } from 'node:path'
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { ok, type ReadResult } from '../safety/result.ts'
import type { CabinetPresetId } from './types.ts'

export const CABINET_DISPATCHES_FILE = 'dispatches.json'
const MAX_DISPATCH_RECORDS = 50

export type DispatchStatus = 'queued' | 'running' | 'waiting_approval' | 'done' | 'interrupted' | 'error'

export interface DispatchStep {
  readonly label: string
  readonly status: 'done' | 'running' | 'warn'
  readonly at: string
}

export interface DispatchRecord {
  readonly dispatchId: string
  readonly fromSeatId: string
  readonly fromSessionId: string
  readonly toSeatId: string
  readonly toDisplayName: string
  readonly toSessionId?: string
  readonly toPreset?: CabinetPresetId
  readonly title: string
  readonly status: DispatchStatus
  readonly queuedAt: string
  readonly startedAt?: string
  readonly finishedAt?: string
  readonly reason?: string
  readonly replyPreview?: string
  readonly taintProvenance?: 'local-trusted' | 'web-tainted'
  readonly deliverableDir?: string
  readonly steps?: readonly DispatchStep[]
  readonly matterId?: string
  readonly executionMode?: 'subagent' | 'root-session'
  readonly childSessionId?: string
}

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

function isDispatchRecord(value: unknown): value is DispatchRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.dispatchId === 'string'
    && typeof r.fromSeatId === 'string'
    && typeof r.fromSessionId === 'string'
    && typeof r.toSeatId === 'string'
    && typeof r.toDisplayName === 'string'
    && typeof r.title === 'string'
    && typeof r.status === 'string' && VALID_STATUSES.has(r.status)
    && typeof r.queuedAt === 'string'
}

export function loadDispatchRecords(dataDir: string): ReadResult<readonly DispatchRecord[]> {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(CABINET_DISPATCHES_FILE)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<readonly DispatchRecord[]>(
    rel.value,
    (v): v is readonly DispatchRecord[] => Array.isArray(v) && v.every(isDispatchRecord),
  )
  if (parsed.kind === 'absent') return ok([])
  return parsed
}

export function trimDispatchRecords(records: readonly DispatchRecord[], maxRecords = MAX_DISPATCH_RECORDS): readonly DispatchRecord[] {
  if (records.length <= maxRecords) return records
  const isOpen = (r: DispatchRecord): boolean =>
    r.status === 'queued' || r.status === 'running' || r.status === 'waiting_approval' || r.status === 'interrupted'
  const openCount = records.filter(isOpen).length
  let terminalKeepBudget = Math.max(0, maxRecords - openCount)
  const kept: DispatchRecord[] = []
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const r = records[i]
    if (r === undefined) continue
    if (isOpen(r)) {
      kept.push(r)
    } else if (terminalKeepBudget > 0) {
      kept.push(r)
      terminalKeepBudget -= 1
    }
  }
  kept.reverse()
  return kept
}

export function saveDispatchRecords(dataDir: string, records: readonly DispatchRecord[]): void {
  const trimmed = trimDispatchRecords(records)
  const loaded = loadDispatchRecords(dataDir)
  if (loaded.kind !== 'ok' && loaded.kind !== 'absent') quarantineCorruptFile(join(resolve(dataDir), CABINET_DISPATCHES_FILE))
  atomicWriteFileSync(join(resolve(dataDir), CABINET_DISPATCHES_FILE), `${JSON.stringify(trimmed, null, 2)}\n`)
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
