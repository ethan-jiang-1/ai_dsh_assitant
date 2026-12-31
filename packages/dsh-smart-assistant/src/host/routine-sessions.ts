/**
 * Per-seat background routine session ledger.
 *
 * Routine runs are background execution records; they must not occupy a seat's 1v1 conversation
 * (that conversation is what the sidebar role row opens, and its blank state drives the empty-seat
 * onboarding). This sidecar maps seatId → the dedicated「例行」session used for routine deliveries.
 */
import { join } from 'node:path'
import { asRelativePath, atomicWriteFileSync, openExistingBoundaryOrAbsent } from '../core/safety/index.ts'

export const ROUTINE_SESSIONS_RELATIVE_PATH = 'shared/routine-sessions.json'

export type RoutineSessionMap = Readonly<Record<string, string>>

export function routineSessionsPath(dataDir: string): string {
  return join(dataDir, ROUTINE_SESSIONS_RELATIVE_PATH)
}

export function loadRoutineSessions(dataDir: string): RoutineSessionMap {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // fail-open-ok: hint only; missing ledger starts a fresh routine session | owner: host | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return {}
  const rel = asRelativePath(ROUTINE_SESSIONS_RELATIVE_PATH)
  // fail-open-ok: hint only; invalid path starts a fresh routine session | owner: host | approver: arch | expires: 2027-06-30
  if (rel.kind !== 'ok') return {}
  const read = opened.value.readText(rel.value)
  // fail-open-ok: hint only; corrupt ledger starts a fresh routine session | owner: host | approver: arch | expires: 2027-06-30
  if (read.kind !== 'ok') return {}
  try {
    const raw: unknown = JSON.parse(read.value)
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, string> = {}
    for (const [seatId, sessionId] of Object.entries(raw)) {
      if (seatId !== '' && typeof sessionId === 'string' && sessionId !== '') out[seatId] = sessionId
    }
    return out
  } catch {
    return {}
  }
}

export function saveRoutineSessions(dataDir: string, map: RoutineSessionMap): void {
  atomicWriteFileSync(routineSessionsPath(dataDir), `${JSON.stringify(map, null, 2)}\n`)
}
