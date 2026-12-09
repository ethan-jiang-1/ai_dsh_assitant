/**
 * Optional repository-specific semantic adapter for `tools/dev/dev-probe-core.ts`.
 *
 * `dev-probe-core.ts` stays 100% generic across all DSH plugin repositories; when present in
 * this repo, this adapter enriches `sessionId` rows with `cabinet.yaml` seat names and
 * `shared/matters.json` titles, and adds lightweight cross-source reconciliation comparing
 * native schedules/sessions against Cabinet's visible state (`BUG-466` class drift detector).
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readManifestLite, sanitizeMatters } from '../../probes/diagnose/diagnose-core.ts'
import { asFieldText } from './dev-probe-core.ts'

export interface DiskScheduleEntry {
  readonly id: string
  readonly sessionId?: string
  readonly targetKind: 'session' | 'new'
}

export interface CabinetMatterEntry {
  readonly matterId?: string
  readonly sessionId: string
  readonly title?: string
  readonly status?: string
}

export interface CabinetReconciliationReport {
  readonly drift: boolean
  readonly schedules: {
    readonly source: 'live-rpc' | 'disk-json' | 'unavailable'
    readonly nativeActiveTotal: number | null
    readonly nativeInScope: number | null
    readonly cabinetVisible: number | null
    readonly delta: number | null
  }
  readonly matters: {
    readonly active: number
    readonly withSession: number
    readonly orphan: number
    readonly orphanSessionIds: readonly string[]
  }
  readonly lines: readonly string[]
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Collect all session directory IDs present on disk under `<home>/sessions/<bucket>/<sessionId>`.
 */
function collectDiskSessionIds(home: string): Set<string> {
  const out = new Set<string>()
  const sessionsRoot = join(home, 'sessions')
  if (!existsSync(sessionsRoot)) return out
  try {
    for (const bucket of readdirSync(sessionsRoot, { withFileTypes: true })) {
      if (!bucket.isDirectory()) continue
      for (const sess of readdirSync(join(sessionsRoot, bucket.name), { withFileTypes: true })) {
        if (sess.isDirectory()) out.add(sess.name)
      }
    }
  } catch { /* ignore unreadable sessions tree */ }
  return out
}

/**
 * Read active schedule entries from DSH JSON storage (`<home>/storages/schedule.json`, v1 & v2).
 * Returns `null` when no JSON storage file exists (e.g. SQLite backend or fresh home).
 */
export function readDiskActiveSchedules(home: string): DiskScheduleEntry[] | null {
  const schedPath = join(home, 'storages', 'schedule.json')
  if (!existsSync(schedPath)) return null
  try {
    const parsed: unknown = JSON.parse(readFileSync(schedPath, 'utf8'))
    const tables = isRecord(parsed) && isRecord(parsed.tables) ? parsed.tables : undefined
    const tasks = tables && isRecord(tables.tasks) ? tables.tasks : undefined
    if (!tasks) return []
    const active: DiskScheduleEntry[] = []
    for (const [id, row] of Object.entries(tasks)) {
      if (!isRecord(row)) continue
      if (row.status !== 'active') continue
      const target = isRecord(row.target) ? row.target : undefined
      if (target?.kind === 'new') {
        active.push({ id, targetKind: 'new' })
      } else {
        const sid = typeof target?.sessionId === 'string'
          ? target.sessionId
          : (typeof row.sessionId === 'string' ? row.sessionId : undefined)
        active.push({
          id,
          targetKind: sid !== undefined ? 'session' : 'new',
          ...(sid !== undefined ? { sessionId: sid } : {}),
        })
      }
    }
    return active
  } catch {
    return null
  }
}

/**
 * Pure reconciliation evaluator shared by live and offline modes (exported for deterministic tests).
 */
export function evaluateCabinetReconciliation({
  mode,
  activeMatters,
  diskSessionIds,
  nativeActiveSchedules = null,
  cabinetVisibleScheduleIds = null,
  scopedSessionIds,
}: {
  readonly mode: 'live' | 'offline'
  readonly activeMatters: readonly CabinetMatterEntry[]
  readonly diskSessionIds: ReadonlySet<string>
  readonly nativeActiveSchedules?: readonly DiskScheduleEntry[] | null
  readonly cabinetVisibleScheduleIds?: ReadonlySet<string> | null
  readonly scopedSessionIds: ReadonlySet<string>
}): CabinetReconciliationReport {
  const orphanMatters = activeMatters.filter(m => !diskSessionIds.has(m.sessionId)).map(m => m.sessionId)
  const mattersSummary = {
    active: activeMatters.length,
    withSession: activeMatters.length - orphanMatters.length,
    orphan: orphanMatters.length,
    orphanSessionIds: orphanMatters,
  }

  let scheduleSummary: CabinetReconciliationReport['schedules']
  if (nativeActiveSchedules !== null) {
    const inScopeNative = nativeActiveSchedules.filter(
      s => s.targetKind === 'new' || (s.sessionId !== undefined && scopedSessionIds.has(s.sessionId)),
    )
    const cabinetVisible = cabinetVisibleScheduleIds !== null ? cabinetVisibleScheduleIds.size : null
    const delta = cabinetVisible !== null ? inScopeNative.length - cabinetVisible : null
    scheduleSummary = {
      source: mode === 'live' ? 'live-rpc' : 'disk-json',
      nativeActiveTotal: nativeActiveSchedules.length,
      nativeInScope: inScopeNative.length,
      cabinetVisible,
      delta,
    }
  } else {
    scheduleSummary = {
      source: 'unavailable',
      nativeActiveTotal: null,
      nativeInScope: null,
      cabinetVisible: cabinetVisibleScheduleIds !== null ? cabinetVisibleScheduleIds.size : null,
      delta: null,
    }
  }

  const drift = (scheduleSummary.delta !== null && scheduleSummary.delta !== 0) || mattersSummary.orphan > 0
  const schedPart = scheduleSummary.nativeInScope !== null
    ? (scheduleSummary.cabinetVisible !== null
      ? `schedules(nativeInScope=${scheduleSummary.nativeInScope}, cabinetVisible=${scheduleSummary.cabinetVisible}, delta=${scheduleSummary.delta})`
      : `schedules(diskActive=${scheduleSummary.nativeActiveTotal}, inScope=${scheduleSummary.nativeInScope})`)
    : (scheduleSummary.cabinetVisible !== null
      ? `schedules(cabinetVisible=${scheduleSummary.cabinetVisible})`
      : 'schedules(n/a)')
  const matterPart = `matters(active=${mattersSummary.active}, withSession=${mattersSummary.withSession}, orphan=${mattersSummary.orphan})`
  const line = `Cabinet Reconciliation (${mode}): ${schedPart} · ${matterPart}${drift ? ' [DRIFT]' : ''}`

  return {
    drift,
    schedules: scheduleSummary,
    matters: mattersSummary,
    lines: [line],
  }
}

export interface MutableProbeSessionRow {
  readonly sessionId: string
  pluginLabel?: string
}

export interface MutableProbeReport {
  readonly home: string
  readonly lockedSessions?: readonly MutableProbeSessionRow[]
  readonly recentSessions?: readonly MutableProbeSessionRow[]
  pluginContext: Record<string, unknown> | null
}

export type FetchAuthedJsonFn = (
  url: string,
  apiPath: string,
  options?: { readonly method?: string; readonly body?: unknown; readonly timeoutMs?: number },
) => Promise<
  | { readonly ok: true; readonly status: number; readonly data: unknown }
  | { readonly ok: false; readonly status?: number; readonly reason: string }
>

/**
 * Enrich a generic live-probe report with cabinet seat/matter labels and cross-source reconciliation.
 */
export async function enrichLiveProbe(
  report: MutableProbeReport,
  context: {
    readonly liveUrl?: string | null
    readonly fetchLive?: boolean
    readonly fetchAuthedJson?: FetchAuthedJsonFn
  } = {},
): Promise<void> {
  const cabinetDir = join(report.home, 'cabinet')
  if (!existsSync(cabinetDir)) return

  const manifest = readManifestLite(cabinetDir)
  const labelBySession = new Map<string, string>()
  const scopedSessionIds = new Set<string>()
  for (const seat of manifest.seats) {
    if (seat.currentSessionId) {
      labelBySession.set(seat.currentSessionId, `seat:${seat.id} (${seat.displayName})`)
      scopedSessionIds.add(seat.currentSessionId)
    }
  }

  const activeMatters: CabinetMatterEntry[] = []
  const mattersPath = join(cabinetDir, 'shared', 'matters.json')
  if (existsSync(mattersPath)) {
    try {
      const matters = sanitizeMatters(JSON.parse(readFileSync(mattersPath, 'utf8')))
      for (const m of matters) {
        if (typeof m.sessionId === 'string' && typeof m.title === 'string') {
          const status = typeof m.status === 'string' ? m.status : 'unknown'
          labelBySession.set(m.sessionId, `matter:${m.title} [${status}]`)
          if (status !== 'archived') {
            activeMatters.push({
              ...(typeof m.matterId === 'string' ? { matterId: m.matterId } : {}),
              sessionId: m.sessionId,
              title: m.title,
              status,
            })
            scopedSessionIds.add(m.sessionId)
          }
        }
      }
    } catch { /* ignore dirty matters.json */ }
  }

  for (const bucket of [report.lockedSessions, report.recentSessions]) {
    if (bucket === undefined) continue
    for (const s of bucket) {
      const label = labelBySession.get(s.sessionId)
      if (label !== undefined) s.pluginLabel = label
    }
  }

  const diskSessionIds = collectDiskSessionIds(report.home)
  let nativeActiveSchedules = readDiskActiveSchedules(report.home)
  let cabinetVisibleScheduleIds: Set<string> | null = null
  let mode: 'live' | 'offline' = 'offline'

  if (context.fetchLive === true && typeof context.liveUrl === 'string' && typeof context.fetchAuthedJson === 'function') {
    const [cabRes, schedRes] = await Promise.all([
      context.fetchAuthedJson(context.liveUrl, '/api/cabinet.state'),
      context.fetchAuthedJson(context.liveUrl, '/api/schedule/list', {
        method: 'POST',
        body: {
          type: 'client-request',
          rpcId: randomUUID(),
          method: 'schedule/list',
          payload: { args: { active: true, limit: 100, offset: 0 } },
        },
      }),
    ])
    if (cabRes.ok && isRecord(cabRes.data)) {
      mode = 'live'
      cabinetVisibleScheduleIds = new Set()
      const bySeat = cabRes.data.schedulesBySeat
      if (isRecord(bySeat)) {
        for (const list of Object.values(bySeat)) {
          if (!Array.isArray(list)) continue
          for (const item of list) {
            if (isRecord(item) && typeof item.id === 'string') cabinetVisibleScheduleIds.add(item.id)
          }
        }
      }
      if (Array.isArray(cabRes.data.primaryTopicSessionIds)) {
        for (const sid of cabRes.data.primaryTopicSessionIds) {
          if (typeof sid === 'string') scopedSessionIds.add(sid)
        }
      }
    }
    const schedData = schedRes.ok && isRecord(schedRes.data) ? schedRes.data : undefined
    const schedResult = schedData && isRecord(schedData.result) ? schedData.result : undefined
    const schedValue = schedResult?.ok === true && isRecord(schedResult.value) ? schedResult.value : undefined
    const rpcItems = schedValue && Array.isArray(schedValue.items) ? schedValue.items : null
    if (rpcItems !== null) {
      nativeActiveSchedules = rpcItems
        .filter(isRecord)
        .map((item): DiskScheduleEntry => {
          const target = isRecord(item.target) ? item.target : undefined
          if (target?.kind === 'new') {
            return { id: asFieldText(item.id), targetKind: 'new' }
          }
          const sid = typeof target?.sessionId === 'string' ? target.sessionId : undefined
          return {
            id: asFieldText(item.id),
            targetKind: sid !== undefined ? 'session' : 'new',
            ...(sid !== undefined ? { sessionId: sid } : {}),
          }
        })
    }
  }

  const reconciliation = evaluateCabinetReconciliation({
    mode,
    activeMatters,
    diskSessionIds,
    nativeActiveSchedules,
    cabinetVisibleScheduleIds,
    scopedSessionIds,
  })

  report.pluginContext = {
    adapter: 'dsh-smart-assistant',
    deskDir: manifest.deskDir,
    seatCount: manifest.seats.length,
    reconciliation,
    reconciliationLines: reconciliation.lines,
  }
}
