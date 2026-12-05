/**
 * Optional repository-specific semantic adapter for `tools/dev/dev-probe-core.mjs`.
 *
 * `dev-probe-core.mjs` stays 100% generic across all DSH plugin repositories; when present in
 * this repo, this adapter enriches `sessionId` rows with `cabinet.yaml` seat names and
 * `shared/matters.json` titles by reusing `probes/diagnose/diagnose-core.mjs`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readManifestLite, sanitizeMatters } from '../../probes/diagnose/diagnose-core.mjs'

/**
 * Enrich a generic live-probe report with cabinet seat & matter labels.
 * @param {Record<string, any>} report
 */
export async function enrichLiveProbe(report) {
  const cabinetDir = join(report.home, 'cabinet')
  if (!existsSync(cabinetDir)) return

  const manifest = readManifestLite(cabinetDir)
  /** @type {Map<string, string>} */
  const labelBySession = new Map()
  for (const seat of manifest.seats) {
    if (seat.currentSessionId) {
      labelBySession.set(seat.currentSessionId, `seat:${seat.id} (${seat.displayName})`)
    }
  }

  const mattersPath = join(cabinetDir, 'shared', 'matters.json')
  if (existsSync(mattersPath)) {
    try {
      const matters = sanitizeMatters(JSON.parse(readFileSync(mattersPath, 'utf8')))
      for (const m of matters) {
        if (typeof m.sessionId === 'string' && typeof m.title === 'string') {
          const status = typeof m.status === 'string' ? m.status : 'unknown'
          labelBySession.set(m.sessionId, `matter:${m.title} [${status}]`)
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

  report.pluginContext = {
    adapter: 'dsh-smart-assistant',
    deskDir: manifest.deskDir,
    seatCount: manifest.seats.length,
  }
}
