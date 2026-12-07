/**
 * Optional repository-specific semantic adapter for `tools/dev/dev-probe-core.mjs`.
 *
 * `dev-probe-core.mjs` stays 100% generic across all DSH plugin repositories; when present in
 * this repo, this adapter enriches `sessionId` rows with `cabinet.yaml` seat names and
 * `shared/matters.json` titles, and adds lightweight cross-source reconciliation comparing
 * native schedules/sessions against Cabinet's visible state (`BUG-466` class drift detector).
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readManifestLite, sanitizeMatters } from '../../probes/diagnose/diagnose-core.mjs'

/**
 * Collect all session directory IDs present on disk under `<home>/sessions/<bucket>/<sessionId>`.
 * @param {string} home
 * @returns {Set<string>}
 */
function collectDiskSessionIds(home) {
  const out = new Set()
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
 * @param {string} home
 * @returns {Array<{ id: string, sessionId?: string, targetKind: 'session' | 'new' }> | null}
 */
export function readDiskActiveSchedules(home) {
  const schedPath = join(home, 'storages', 'schedule.json')
  if (!existsSync(schedPath)) return null
  try {
    const parsed = JSON.parse(readFileSync(schedPath, 'utf8'))
    const tasks = parsed?.tables?.tasks
    if (!tasks || typeof tasks !== 'object') return []
    /** @type {Array<{ id: string, sessionId?: string, targetKind: 'session' | 'new' }>} */
    const active = []
    for (const [id, row] of Object.entries(tasks)) {
      if (!row || typeof row !== 'object') continue
      if (row.status !== 'active') continue
      const target = row.target
      if (target && typeof target === 'object' && target.kind === 'new') {
        active.push({ id, targetKind: 'new' })
      } else {
        const sid = typeof target?.sessionId === 'string'
          ? target.sessionId
          : (typeof row.sessionId === 'string' ? row.sessionId : undefined)
        active.push({
          id,
          targetKind: sid ? 'session' : 'new',
          ...(sid ? { sessionId: sid } : {}),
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
 * @param {{
 *   mode: 'live' | 'offline',
 *   activeMatters: ReadonlyArray<{ matterId?: string, sessionId: string, title?: string }>,
 *   diskSessionIds: ReadonlySet<string>,
 *   nativeActiveSchedules?: ReadonlyArray<{ id: string, sessionId?: string, targetKind: 'session' | 'new' }> | null,
 *   cabinetVisibleScheduleIds?: ReadonlySet<string> | null,
 *   scopedSessionIds: ReadonlySet<string>,
 * }} input
 */
export function evaluateCabinetReconciliation({
  mode,
  activeMatters,
  diskSessionIds,
  nativeActiveSchedules = null,
  cabinetVisibleScheduleIds = null,
  scopedSessionIds,
}) {
  const orphanMatters = activeMatters.filter(m => !diskSessionIds.has(m.sessionId)).map(m => m.sessionId)
  const mattersSummary = {
    active: activeMatters.length,
    withSession: activeMatters.length - orphanMatters.length,
    orphan: orphanMatters.length,
    orphanSessionIds: orphanMatters,
  }

  let scheduleSummary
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

/**
 * Enrich a generic live-probe report with cabinet seat/matter labels and cross-source reconciliation.
 * @param {Record<string, any>} report
 * @param {{ liveUrl?: string | null, fetchLive?: boolean, fetchAuthedJson?: Function }} [context]
 */
export async function enrichLiveProbe(report, context = {}) {
  const cabinetDir = join(report.home, 'cabinet')
  if (!existsSync(cabinetDir)) return

  const manifest = readManifestLite(cabinetDir)
  /** @type {Map<string, string>} */
  const labelBySession = new Map()
  /** @type {Set<string>} */
  const scopedSessionIds = new Set()
  for (const seat of manifest.seats) {
    if (seat.currentSessionId) {
      labelBySession.set(seat.currentSessionId, `seat:${seat.id} (${seat.displayName})`)
      scopedSessionIds.add(seat.currentSessionId)
    }
  }

  /** @type {Array<{ matterId?: string, sessionId: string, title?: string, status?: string }>} */
  let activeMatters = []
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
    if (!Array.isArray(bucket)) continue
    for (const s of bucket) {
      const label = labelBySession.get(s.sessionId)
      if (label !== undefined) s.pluginLabel = label
    }
  }

  const diskSessionIds = collectDiskSessionIds(report.home)
  /** @type {Array<{ id: string, sessionId?: string, targetKind: 'session' | 'new' }> | null} */
  let nativeActiveSchedules = readDiskActiveSchedules(report.home)
  /** @type {Set<string> | null} */
  let cabinetVisibleScheduleIds = null
  let mode = /** @type {'live' | 'offline'} */ ('offline')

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
    if (cabRes?.ok && cabRes.data && typeof cabRes.data === 'object') {
      mode = 'live'
      cabinetVisibleScheduleIds = new Set()
      const bySeat = cabRes.data.schedulesBySeat
      if (bySeat && typeof bySeat === 'object') {
        for (const list of Object.values(bySeat)) {
          if (!Array.isArray(list)) continue
          for (const item of list) {
            if (typeof item?.id === 'string') cabinetVisibleScheduleIds.add(item.id)
          }
        }
      }
      if (Array.isArray(cabRes.data.primaryTopicSessionIds)) {
        for (const sid of cabRes.data.primaryTopicSessionIds) {
          if (typeof sid === 'string') scopedSessionIds.add(sid)
        }
      }
    }
    const rpcItems = schedRes?.ok && schedRes.data?.result?.ok === true && Array.isArray(schedRes.data?.result?.value?.items)
      ? schedRes.data.result.value.items
      : null
    if (rpcItems !== null) {
      nativeActiveSchedules = rpcItems.map((/** @type {any} */ item) => {
        const target = item?.target
        if (target && typeof target === 'object' && target.kind === 'new') {
          return { id: String(item.id ?? ''), targetKind: /** @type {const} */ ('new') }
        }
        const sid = typeof target?.sessionId === 'string' ? target.sessionId : undefined
        return {
          id: String(item.id ?? ''),
          targetKind: /** @type {'session' | 'new'} */ (sid ? 'session' : 'new'),
          ...(sid ? { sessionId: sid } : {}),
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
