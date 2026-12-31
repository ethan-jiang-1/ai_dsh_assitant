/**
 * Single-responsibility coordinator for declarative Cabinet Routines:
 * - Reads/commits `<cabinetHome>/shared/routines.json`
 * - Projects enabled `schedule` routines onto native DSH `ctx.schedule` (single-flight + rollback)
 * - Runs routines immediately (`▶ 立即试跑` / `/routine`) and tracks per-session active runs
 *
 * @module dsh-smart-assistant/host/routine-coordinator
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { canonicalizeCronExpression } from '@deepseek-ai/dsh-schedule'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import { asRelativePath, openExistingBoundaryOrAbsent, readValueOrAbsent, readValueOrUndefined } from '../core/safety/index.ts'
import { findRoutineByQuery, loadRoutines, parseRoutineSpec, resolvePrimarySeat, routineScheduleMatchesSpec, saveRoutines, toRoutineSchedulePayload } from '../core/roster/index.ts'
import type { RoutineSpec, RoutineTriggerKind } from '../core/types.ts'
import { inspectValidInboxFile } from './inbox-watcher.ts'
import { loadRoutineSessions } from './routine-sessions.ts'
import type { SubsystemLogger } from './observability.ts'
import { CabinetDomainError, nowIso, type RunRoutineResult } from './roster-shared.ts'
import {
  createScheduleForSession,
  deleteScheduleById,
  listLiveSchedules,
  scheduleTargetSessionId,
  setScheduleActive,
} from './schedule-helpers.ts'

/**
 * BUG-858: DSH canonicalizes cron expressions on create (`0 9 * * 1,3,5` → `0 9 * * 1-5/2`).
 * Normalize a declarative routine through the same canonicalizer before matching/saving so a
 * just-created schedule is not considered stale on every sync (delete+create churn).
 */
function normalizeRoutineSchedule(routine: RoutineSpec): RoutineSpec {
  if (routine.trigger !== 'schedule' || routine.schedule?.kind !== 'cron') return routine
  const expression = routine.schedule.expression
  if (expression === '') return routine
  try {
    const canonical = canonicalizeCronExpression(expression)
    return canonical === expression
      ? routine
      : { ...routine, schedule: { ...routine.schedule, expression: canonical } }
  } catch {
    return routine
  }
}

export interface RoutineCoordinatorDeps {
  readonly ctx: Context
  readonly log: SubsystemLogger
  readonly ensureRoutineSession: (seatId: string) => Promise<string>
}

/**
 * BUG-835: read the routine schedule identity out of a vendor schedule reminder message
 * (`[SCHEDULE REMINDER]` / `[SCHEDULE REMINDER BATCH]`). Other schedule notices
 * (`[SCHEDULE CHANGE]`) carry no delivery and must not be attributed to a routine run.
 */
function parseScheduleReminder(text: string): { readonly scheduleIds: readonly string[]; readonly prompts: readonly string[] } {
  const scheduleIds: string[] = []
  const prompts: string[] = []
  if (text.startsWith('[SCHEDULE REMINDER BATCH]')) {
    const line = text.split('\n').find(item => item.startsWith('reminders_json: '))
    if (line !== undefined) {
      try {
        const parsed: unknown = JSON.parse(line.slice('reminders_json: '.length))
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const record = item as { readonly schedule_id?: unknown; readonly reminder_prompt?: unknown }
            if (typeof record.schedule_id === 'string' && record.schedule_id !== '') scheduleIds.push(record.schedule_id)
            if (typeof record.reminder_prompt === 'string' && record.reminder_prompt !== '') prompts.push(record.reminder_prompt)
          }
        }
      } catch {
        // Malformed reminder text: no attribution.
      }
    }
    return { scheduleIds, prompts }
  }
  if (!text.startsWith('[SCHEDULE REMINDER]')) return { scheduleIds, prompts }
  for (const line of text.split('\n')) {
    try {
      if (line.startsWith('schedule_id_json: ')) {
        const id: unknown = JSON.parse(line.slice('schedule_id_json: '.length))
        if (typeof id === 'string' && id !== '') scheduleIds.push(id)
      } else if (line.startsWith('reminder_prompt_json: ')) {
        const prompt: unknown = JSON.parse(line.slice('reminder_prompt_json: '.length))
        if (typeof prompt === 'string' && prompt !== '') prompts.push(prompt)
      }
    } catch {
      // Malformed field: ignore this line.
    }
  }
  return { scheduleIds, prompts }
}

export class RoutineCoordinator {
  private readonly ctx: Context
  private readonly log: SubsystemLogger
  private readonly ensureRoutineSession: (seatId: string) => Promise<string>

  private queuedRoutineSync: Promise<ReadonlyMap<string, string>> | undefined
  private readonly startingRoutineIds = new Set<string>()
  private readonly pendingRoutineRunsBySession = new Map<
    string,
    Array<{ readonly runId: string; readonly routineId: string; readonly matchPrefix: string; readonly legacyMatchPrefix?: string }>
  >()
  private readonly currentRoutineRunsBySession = new Map<
    string,
    Array<{ readonly runId: string; readonly routineId: string }>
  >()

  constructor(deps: RoutineCoordinatorDeps) {
    this.ctx = deps.ctx
    this.log = deps.log
    this.ensureRoutineSession = deps.ensureRoutineSession
  }

  dispose(): void {
    this.queuedRoutineSync = undefined
    this.startingRoutineIds.clear()
    this.pendingRoutineRunsBySession.clear()
    this.currentRoutineRunsBySession.clear()
  }

  private addCurrentRoutineRun(sessionId: string, runId: string, routineId: string): void {
    const current = this.currentRoutineRunsBySession.get(sessionId) ?? []
    if (!current.some(item => item.routineId === routineId)) current.push({ runId, routineId })
    this.currentRoutineRunsBySession.set(sessionId, current)
  }

  /** Attribute an incoming `user/message` to an exact queued routine run (BUG-382), or to a schedule delivery (BUG-835). */
  onUserMessage(sessionId: string, msgText: string, sourceKind?: string): void {
    const pendingRuns = this.pendingRoutineRunsBySession.get(sessionId)
    if (pendingRuns !== undefined && pendingRuns.length > 0) {
      const matchIdx = pendingRuns.findIndex(r =>
        msgText.startsWith(r.matchPrefix) || (r.legacyMatchPrefix !== undefined && msgText.startsWith(r.legacyMatchPrefix)))
      if (matchIdx !== -1) {
        const [matchedRun] = pendingRuns.splice(matchIdx, 1)
        if (pendingRuns.length === 0) this.pendingRoutineRunsBySession.delete(sessionId)
        if (matchedRun !== undefined) {
          this.addCurrentRoutineRun(sessionId, matchedRun.runId, matchedRun.routineId)
        }
        return
      }
    }
    if (sourceKind === 'schedule') this.attributeScheduleDelivery(sessionId, msgText)
  }

  /** BUG-835: attribute a native schedule delivery (`source.kind === 'schedule'`) to its routine. */
  private attributeScheduleDelivery(sessionId: string, msgText: string): void {
    const { scheduleIds, prompts } = parseScheduleReminder(msgText)
    if (scheduleIds.length === 0 && prompts.length === 0) return
    const routines = this.getRoutines()
    const matched: RoutineSpec[] = []
    for (const id of scheduleIds) {
      const routine = routines.find(r => r.trigger === 'schedule' && r.scheduleId === id)
      if (routine !== undefined && !matched.some(item => item.id === routine.id)) matched.push(routine)
    }
    if (matched.length === 0 && prompts.length > 0) {
      const candidates = routines.filter(r => r.trigger === 'schedule' && prompts.includes(r.prompt))
      if (candidates.length === 1) {
        const candidate = candidates[0]
        if (candidate !== undefined) matched.push(candidate)
      }
    }
    if (matched.length === 0) return
    const now = nowIso()
    const manifest = this.ctx.cabinetHost.getManifest()
    const primary = resolvePrimarySeat(manifest)
    for (const routine of matched) {
      const seat = (routine.seatId !== undefined ? manifest.seats.find(s => s.id === routine.seatId) : undefined) ?? primary
      const reason = `定时命中（${routine.triggerLabel}）`
      const summary = `${reason} · 已派发至 ${seat?.displayName ?? '专席'}（执行中）`
      this.commitRoutineFields(routine.id, {
        lastRunAt: now,
        lastStatus: 'running',
        lastSummary: summary,
        lastTrigger: { kind: 'schedule', reason, at: now },
      })
      this.addCurrentRoutineRun(sessionId, randomUUID().slice(0, 8), routine.id)
    }
  }

  /** Settle an active routine run when its session turn ends. */
  onTurnEnd(sessionId: string, endReason: string | undefined): void {
    const runningRoutines = this.currentRoutineRunsBySession.get(sessionId)
    if (runningRoutines === undefined || runningRoutines.length === 0) return
    this.currentRoutineRunsBySession.delete(sessionId)
    // BUG-836: mirror dispatch-coordinator — only `completed` (or a legacy undefined reason) is success.
    const nextStatus = endReason === undefined || endReason === 'completed' ? 'ok' : 'error'
    for (const runningRoutine of runningRoutines) {
      const routineNow = this.getRoutines().find(r => r.id === runningRoutine.routineId)
      const baseSummary = routineNow?.lastSummary?.replace(/（执行中）$/u, '') ?? '例行任务执行'
      try {
        this.commitRoutineFields(runningRoutine.routineId, {
          lastStatus: nextStatus,
          lastSummary: nextStatus === 'ok' ? `${baseSummary}（已完成）` : `${baseSummary}（执行异常：${endReason}）`,
        })
      } catch (err) {
        // Event boundary: never let an unreadable routines.json abort the remaining turn/end
        // listeners (dispatch settlement runs after this). Surface the failure loudly instead.
        this.log.warn(
          `could not settle routine ${runningRoutine.routineId} at turn/end: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
  }

  /**
   * BUG-1057: a disposed session will never emit `turn/end`, so its pending/current routine runs
   * would stay `running` forever and block same-routine reentry. Settle them as errors and clear.
   */
  onSessionDisposed(sessionId: string): void {
    const pending = this.pendingRoutineRunsBySession.get(sessionId) ?? []
    const current = this.currentRoutineRunsBySession.get(sessionId) ?? []
    this.pendingRoutineRunsBySession.delete(sessionId)
    this.currentRoutineRunsBySession.delete(sessionId)
    const routineIds = new Set<string>([
      ...pending.map(item => item.routineId),
      ...current.map(item => item.routineId),
    ])
    if (routineIds.size === 0) return
    const stillActive = this.activeRoutineIds()
    for (const routineId of routineIds) {
      if (stillActive.has(routineId)) continue
      const routine = this.getRoutines().find(r => r.id === routineId)
      if (routine === undefined || routine.lastStatus !== 'running') continue
      const baseSummary = routine.lastSummary?.replace(/（执行中）$/u, '') ?? '例行任务执行'
      try {
        this.commitRoutineFields(routineId, {
          lastStatus: 'error',
          lastSummary: `${baseSummary}（会话已销毁）`,
        })
      } catch (err) {
        this.log.warn(
          `could not settle disposed-session routine ${routineId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
  }

  private activeRoutineIds(): Set<string> {
    const ids = new Set<string>()
    for (const pending of this.pendingRoutineRunsBySession.values()) {
      for (const item of pending) ids.add(item.routineId)
    }
    for (const current of this.currentRoutineRunsBySession.values()) {
      for (const item of current) ids.add(item.routineId)
    }
    return ids
  }

  private routineIsRunning(routineId: string): boolean {
    // Synchronous reservation closes the window between the check and the first await/pending
    // registration; concurrent runRoutineNow requests must not both launch the same routine.
    return this.startingRoutineIds.has(routineId) || this.activeRoutineIds().has(routineId)
  }

  /** V4-S3: Return declarative Routines from `<cabinetHome>/shared/routines.json`. */
  getRoutines(): readonly RoutineSpec[] {
    const loaded = loadRoutines(this.ctx.cabinetHost.dataDir)
    // fail-open-ok: read-only UI projection; writes re-read and 409 on corrupt | owner: cabinet-host | approver: arch | expires: 2027-06-30
    return loaded.kind === 'ok' ? loaded.value : []
  }

  /**
   * V4-S3: Return the first enabled `desk-inbox` routine whose target seat is actually usable.
   * A routine bound to a deleted/disabled seat is skipped so the inbox route can fall back to the
   * primary seat instead of failing every triage with 409.
   */
  findEnabledInboxRoutine(): RoutineSpec | undefined {
    const manifest = this.ctx.cabinetHost.getManifest()
    const primary = resolvePrimarySeat(manifest)
    return this.getRoutines().find((r) => {
      if (!r.enabled || r.trigger !== 'desk-inbox') return false
      if (r.seatId === undefined) return primary !== undefined && primary.disabled !== true
      const seat = manifest.seats.find(s => s.id === r.seatId)
      return seat !== undefined && seat.disabled !== true
    })
  }

  /**
   * BUG-841: converge `lastStatus: 'running'` rows left behind by a previous process.
   * A run started in this process still has a pending/current entry, so it is never touched.
   */
  private recoverStaleRunningRoutines(routines: readonly RoutineSpec[]): RoutineSpec[] {
    const activeRoutineIds = new Set<string>()
    for (const pending of this.pendingRoutineRunsBySession.values()) {
      for (const item of pending) activeRoutineIds.add(item.routineId)
    }
    for (const current of this.currentRoutineRunsBySession.values()) {
      for (const item of current) activeRoutineIds.add(item.routineId)
    }
    const next = routines.map((routine) => {
      if (routine.lastStatus !== 'running' || activeRoutineIds.has(routine.id)) return routine
      const baseSummary = routine.lastSummary?.replace(/（执行中）$/u, '') ?? '例行任务执行'
      return { ...routine, lastStatus: 'error' as const, lastSummary: `${baseSummary}（服务重启中断）` }
    })
    if (next.some((routine, index) => routine !== routines[index])) {
      saveRoutines(this.ctx.cabinetHost.dataDir, next)
    }
    return next
  }

  /**
   * V4-S3: Project enabled `schedule` routines onto native DSH `ctx.schedule` on the target seat.
   * Serialized on `'routines:sync'` (outer) -> `'routines:all'` (inner disk write) with single-flight
   * coalescing for queued reruns (BUG-160).
   */
  async syncRoutineSchedules(): Promise<ReadonlyMap<string, string>> {
    if (this.queuedRoutineSync !== undefined) return this.queuedRoutineSync
    const run = this.ctx.cabinetHost.writeQueue.run('routines:sync', () => {
      if (this.queuedRoutineSync === run) this.queuedRoutineSync = undefined
      return this.runSyncRoutineSchedulesLocked()
    })
    this.queuedRoutineSync = run
    return run
  }

  private async runSyncRoutineSchedulesLocked(): Promise<ReadonlyMap<string, string>> {
    const syncErrors = new Map<string, string>()
    const host = this.ctx.cabinetHost
    const manifest = host.getManifest()
    const primary = resolvePrimarySeat(manifest)
    const schedSvc = this.ctx.get('schedule')
    if (schedSvc === undefined || typeof schedSvc.list !== 'function' || typeof schedSvc.create !== 'function') return syncErrors

    const loadedRoutines = loadRoutines(host.dataDir)
    if (loadedRoutines.kind !== 'ok') {
      // BUG-837: a corrupt routines.json is NOT an empty routine list — never prune native schedules from it.
      this.log.warn(`routines.json is unreadable (${loadedRoutines.kind}); skipping routine schedule sync`)
      return syncErrors
    }
    const routines = this.recoverStaleRunningRoutines(loadedRoutines.value).map(normalizeRoutineSchedule)
    const seatSessions = new Set<string>()
    // BUG-380: also scan disabled seats' currentSessionId so toggling a seat off cleans its native schedules.
    for (const s of manifest.seats) {
      if (s.currentSessionId !== undefined) seatSessions.add(s.currentSessionId)
    }
    // Routine deliveries live in their own per-seat「例行」session (never the 1v1 root).
    for (const sid of Object.values(loadRoutineSessions(host.dataDir))) seatSessions.add(sid)
    // BUG-247 + BUG-445: scan all non-ended (`active` + `paused`) schedules so paused routines are
    // reactivated in place or cleaned up cleanly instead of duplicating / leaving paused orphans.
    const existingBySession = new Map<string, ScheduleCatalogEntry[]>()
    for (const sid of seatSessions) existingBySession.set(sid, [])
    // Propagate live-schedule listing failures so transient errors never empty existingBySession
    // and wipe/duplicate active schedules (S1).
    const allLive = await listLiveSchedules(schedSvc)
    const UNBOUND_ROUTINE_BUCKET = '\u0000unbound-routine'
    for (const entry of allLive) {
      const targetSid = scheduleTargetSessionId(entry)
      const knownBucket = targetSid !== undefined ? existingBySession.get(targetSid) : undefined
      if (knownBucket !== undefined) {
        knownBucket.push(entry)
        continue
      }
      // BUG-1057: scan ALL live cabinet-marked `[Routine]` schedules, including those targeting a
      // deleted seat, a rotated session or an external archive — otherwise they become invisible
      // orphans that keep firing. Non-routine schedules on unknown sessions remain untouched.
      if (typeof entry.title === 'string' && entry.title.startsWith('[Routine] ')) {
        const orphanKey = targetSid ?? UNBOUND_ROUTINE_BUCKET
        const bucket = existingBySession.get(orphanKey)
        if (bucket !== undefined) bucket.push(entry)
        else existingBySession.set(orphanKey, [entry])
      }
    }

    let dirty = false
    const next: RoutineSpec[] = []
    const claimedRowIdsBySession = new Map<string, Set<string>>()
    // BUG-834: identity is scheduleId. Title matching is only a legacy fallback when the title is unique.
    const titleCounts = new Map<string, number>()
    for (const r of routines) titleCounts.set(r.title, (titleCounts.get(r.title) ?? 0) + 1)
    const hasUniqueTitle = (r: RoutineSpec): boolean => (titleCounts.get(r.title) ?? 0) === 1
    const deletedRowIds = new Set<string>()
    const failedOldDeletes = new Map<string, string>()
    const tryDeleteSchedule = async (id: string): Promise<boolean> => {
      if (deletedRowIds.has(id)) return true
      if (typeof schedSvc.edit !== 'function') return false
      try {
        const res = await deleteScheduleById(schedSvc, id)
        if (res.deleted) {
          deletedRowIds.add(id)
          return true
        }
        this.log.warn(`routine schedule delete returned deleted=false id=${id}`)
        return false
      } catch (err) {
        this.log.warn(`routine schedule delete failed id=${id}: ${err instanceof Error ? err.message : String(err)}`)
        return false
      }
    }

    for (const r of routines) {
      if (r.trigger !== 'schedule') {
        next.push(r)
        continue
      }
      const routineRowMatches = (row: ScheduleCatalogEntry): boolean => {
        if (deletedRowIds.has(String(row.id))) return false
        const sameId = r.scheduleId !== undefined && String(row.id) === r.scheduleId
        const legacyTitle = r.scheduleId === undefined && hasUniqueTitle(r) && row.title === expectedTitle
        return sameId || legacyTitle
      }
      const assignedSeat = r.seatId !== undefined ? manifest.seats.find(s => s.id === r.seatId) : undefined
      const missingSeat = r.seatId !== undefined && assignedSeat === undefined
      // BUG-380 + BUG-844: an explicitly targeted seat that is disabled OR no longer exists must never fall back to primary.
      const targetSeat = r.seatId === undefined
        ? primary
        : (assignedSeat !== undefined && assignedSeat.disabled !== true ? assignedSeat : undefined)
      if (missingSeat) {
        syncErrors.set(r.id, `Unknown seat "${r.seatId}".`)
        this.log.warn(`routine ${r.id} targets unknown seat ${r.seatId}; its schedule will not run`)
      }
      let targetSid: string | undefined
      let seatEnsureFailed = false
      if (r.enabled && targetSeat !== undefined) {
        try {
          targetSid = await this.ensureRoutineSession(targetSeat.id)
          if (!existingBySession.has(targetSid)) {
            existingBySession.set(
              targetSid,
              allLive.filter(entry => scheduleTargetSessionId(entry) === targetSid),
            )
          }
        } catch (err) {
          // Never silently redirect a specialist routine onto the primary seat on session-init failure (S1).
          seatEnsureFailed = true
          const msg = err instanceof Error ? err.message : String(err)
          syncErrors.set(r.id, `Failed to initialize routine session for seat "${targetSeat.id}": ${msg}`)
          this.log.warn(`routine seat session ensure failed id=${r.id} seat=${targetSeat.id}: ${msg}`)
        }
      }
      const expectedTitle = `[Routine] ${r.title}`
      const targetRows = (targetSid !== undefined ? (existingBySession.get(targetSid) ?? []) : [])
        .filter(row => !deletedRowIds.has(String(row.id)))
      const isClaimedOnTarget = (rowId: string): boolean =>
        targetSid !== undefined && (claimedRowIdsBySession.get(targetSid)?.has(rowId) ?? false)
      const idMatch = r.scheduleId !== undefined
        ? targetRows.find(row => String(row.id) === r.scheduleId && !isClaimedOnTarget(String(row.id)))
        : undefined
      const titleMatch = r.scheduleId === undefined && hasUniqueTitle(r)
        ? targetRows.find(row => row.title === expectedTitle && !isClaimedOnTarget(String(row.id)))
        : undefined
      const matched = idMatch ?? titleMatch

      if (seatEnsureFailed) {
        next.push(r)
      } else if (r.enabled && targetSid !== undefined) {
        let crossSeatDeleteFailed = false
        for (const [otherSid, otherRows] of existingBySession) {
          if (otherSid === targetSid) continue
          for (const row of otherRows) {
            if (!routineRowMatches(row)) continue
            const deleted = await tryDeleteSchedule(String(row.id))
            if (!deleted) {
              // BUG-1057: never create a second live schedule while the old-session row survives.
              crossSeatDeleteFailed = true
              syncErrors.set(r.id, `Failed to delete previous-session schedule ${String(row.id)}.`)
              const claimed = claimedRowIdsBySession.get(otherSid) ?? new Set<string>()
              claimed.add(String(row.id))
              claimedRowIdsBySession.set(otherSid, claimed)
            }
          }
        }
        if (crossSeatDeleteFailed && (matched === undefined || !routineScheduleMatchesSpec(matched, r))) {
          // Keep the surviving target row (if any) claimed so the orphan pass cannot delete it,
          // and keep `scheduleId` untouched for the next sync retry.
          if (matched !== undefined) {
            const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
            claimed.add(String(matched.id))
            claimedRowIdsBySession.set(targetSid, claimed)
          }
          next.push(r)
        } else if (matched !== undefined && routineScheduleMatchesSpec(matched, r)) {
          const mid = String(matched.id)
          if (matched.status === 'paused' && typeof schedSvc.edit === 'function') {
            try {
              await setScheduleActive(schedSvc, mid, true)
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              syncErrors.set(r.id, `Failed to reactivate paused schedule ${mid}: ${msg}`)
              this.log.warn(`failed to reactivate paused routine schedule ${mid}: ${msg}`)
            }
          }
          const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
          claimed.add(mid)
          claimedRowIdsBySession.set(targetSid, claimed)
          if (r.scheduleId !== mid) {
            next.push({ ...r, scheduleId: mid })
            dirty = true
          } else {
            next.push(r)
          }
        } else {
          // BUG-994: create replacement schedule before deleting old one so backend failures keep the live schedule intact.
          const payload = toRoutineSchedulePayload(r)
          if (payload !== undefined) {
            try {
              const created = await createScheduleForSession(schedSvc, targetSid, payload)
              const cid = String(created.id)
              const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
              claimed.add(cid)
              claimedRowIdsBySession.set(targetSid, claimed)
              let replacementCommitted = true
              if (matched !== undefined && String(matched.id) !== cid) {
                const oldId = String(matched.id)
                // BUG-1044: pause the replaced row before deleting it so a failed delete can
                // never leave old + new both active (duplicate routine firing).
                let paused = false
                if (typeof schedSvc.edit === 'function') {
                  try {
                    paused = (await setScheduleActive(schedSvc, oldId, false)).updated
                  } catch (err) {
                    this.log.warn(`failed to pause replaced routine schedule ${oldId}: ${err instanceof Error ? err.message : String(err)}`)
                  }
                }
                const deleted = await tryDeleteSchedule(oldId)
                if (!deleted) {
                  if (paused) {
                    failedOldDeletes.set(oldId, r.id)
                  } else {
                    // Neither pause nor delete worked: roll the new row back so the old live
                    // schedule remains the only active one, keeping the old scheduleId.
                    const rolledBack = await tryDeleteSchedule(cid)
                    if (rolledBack) {
                      claimed.delete(cid)
                      claimed.add(oldId)
                      syncErrors.set(r.id, `Failed to replace schedule ${oldId}.`)
                      replacementCommitted = false
                    } else {
                      // Rollback failed too: never persist the new scheduleId as if the
                      // replacement succeeded. Keep the old id so the next sync can retry by
                      // identity, and best-effort pause the replacement row so old + new are
                      // not both active.
                      let replacementPaused = false
                      if (typeof schedSvc.edit === 'function') {
                        try {
                          replacementPaused = (await setScheduleActive(schedSvc, cid, false)).updated
                        } catch (err) {
                          this.log.warn(`failed to pause replacement routine schedule ${cid}: ${err instanceof Error ? err.message : String(err)}`)
                        }
                      }
                      claimed.delete(cid)
                      claimed.add(oldId)
                      failedOldDeletes.set(oldId, r.id)
                      syncErrors.set(
                        r.id,
                        replacementPaused
                          ? `Failed to replace schedule ${oldId}; the replacement was paused.`
                          : `Failed to replace schedule ${oldId}.`,
                      )
                      replacementCommitted = false
                    }
                  }
                }
              }
              if (replacementCommitted) {
                next.push({ ...r, scheduleId: cid })
                dirty = true
              } else {
                next.push(r)
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              syncErrors.set(r.id, msg)
              this.log.warn(`routine schedule create failed id=${r.id}: ${msg}`)
              if (matched !== undefined) {
                const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
                claimed.add(String(matched.id))
                claimedRowIdsBySession.set(targetSid, claimed)
              }
              next.push(r)
            }
          } else {
            syncErrors.set(r.id, 'Invalid routine schedule configuration.')
            if (matched !== undefined) {
              const claimed = claimedRowIdsBySession.get(targetSid) ?? new Set<string>()
              claimed.add(String(matched.id))
              claimedRowIdsBySession.set(targetSid, claimed)
            }
            next.push(r)
          }
        }
      } else {
        let failedDeleteId: string | undefined
        for (const [rowSid, rows] of existingBySession) {
          for (const row of rows) {
            if (!routineRowMatches(row)) continue
            const deleted = await tryDeleteSchedule(String(row.id))
            if (!deleted) {
              failedDeleteId = String(row.id)
              // BUG-1032: claim the row so the orphan pass below does not retry (and silently
              // drop `scheduleId`) in this same sync after a failed delete.
              const claimed = claimedRowIdsBySession.get(rowSid) ?? new Set<string>()
              claimed.add(String(row.id))
              claimedRowIdsBySession.set(rowSid, claimed)
            }
          }
        }
        if (failedDeleteId !== undefined) {
          // BUG-1032: a failed delete must not look like a successful disable. Keep `scheduleId`
          // so the next sync can retry by identity, and surface the error to toggleRoutine.
          syncErrors.set(r.id, `Failed to delete schedule ${failedDeleteId} for disabled routine.`)
          next.push(r)
        } else if (r.scheduleId !== undefined) {
          const { scheduleId: _drop, ...rest } = r
          next.push(rest)
          dirty = true
        } else {
          next.push(r)
        }
      }
    }

    // Prune any orphaned [Routine] schedule rows whose routine was deleted or changed trigger (BUG-247)
    if (typeof schedSvc.edit === 'function') {
      for (const [sid, rows] of existingBySession) {
        const claimed = claimedRowIdsBySession.get(sid) ?? new Set<string>()
        for (const row of rows) {
          const rid = String(row.id)
          if (typeof row.title === 'string' && row.title.startsWith('[Routine] ') && !claimed.has(rid) && !deletedRowIds.has(rid)) {
            const deleted = await tryDeleteSchedule(rid)
            const failedRoutineId = failedOldDeletes.get(rid)
            if (!deleted && failedRoutineId !== undefined && !syncErrors.has(failedRoutineId)) {
              syncErrors.set(failedRoutineId, `Failed to delete replaced schedule ${rid}.`)
            }
          }
        }
      }
    }

    if (!dirty || routines.length === 0) return syncErrors
    await host.writeQueue.run('routines:all', () => {
      const latest = this.loadRoutinesOrThrow()
      const merged = latest.map((routine) => {
        const projected = next.find(entry => entry.id === routine.id)
        if (projected === undefined) return routine
        if (projected.scheduleId === undefined) {
          const { scheduleId: _dropped, ...rest } = routine
          return rest
        }
        return routine.scheduleId === projected.scheduleId ? routine : { ...routine, scheduleId: projected.scheduleId }
      })
      saveRoutines(host.dataDir, merged)
    })
    return syncErrors
  }

  private loadRoutinesOrThrow(): readonly RoutineSpec[] {
    const loaded = loadRoutines(this.ctx.cabinetHost.dataDir)
    // BUG-1067: a corrupt/unreadable routines.json is an explicit conflict, never an empty list.
    if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
      throw new CabinetDomainError('CONFLICT', 409, `routines.json is ${loaded.kind}; refusing to overwrite.`)
    }
    return readValueOrAbsent(loaded, [])
  }

  /** Apply one routine's field patch onto the latest `routines.json` (BUG-160 lost-update fix). */
  private commitRoutineFields(id: string, patch: Partial<RoutineSpec>): RoutineSpec | undefined {
    const latest = this.loadRoutinesOrThrow()
    if (!latest.some(routine => routine.id === id)) return undefined
    const next = latest.map(routine => (routine.id === id ? { ...routine, ...patch } : routine))
    saveRoutines(this.ctx.cabinetHost.dataDir, next)
    return next.find(routine => routine.id === id)
  }

  /** V4-S3: Toggle a routine on/off and sync with native DSH `ctx.schedule` (rolling back on failure, BUG-379). */
  async toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec | undefined> {
    const host = this.ctx.cabinetHost
    return host.writeQueue.run('routines:sync', async () => {
      const prev = await host.writeQueue.run('routines:all', () => {
        const list = this.loadRoutinesOrThrow()
        const found = list.find(r => r.id === id)
        if (found === undefined) return undefined
        const updated = list.map(r => (r.id === id ? { ...r, enabled } : r))
        saveRoutines(host.dataDir, updated)
        return found
      })
      if (prev === undefined) return undefined
      let errors: ReadonlyMap<string, string>
      try {
        errors = await this.runSyncRoutineSchedulesLocked()
      } catch (err) {
        await host.writeQueue.run('routines:all', () => {
          this.commitRoutineFields(id, { enabled: prev.enabled, ...(prev.scheduleId !== undefined ? { scheduleId: prev.scheduleId } : {}) })
        })
        throw new CabinetDomainError('INVALID', 422, err instanceof Error ? err.message : String(err))
      }
      const latest = this.loadRoutinesOrThrow().find(r => r.id === id)
      const assignedSeat = latest?.seatId !== undefined
        ? host.getSeatById(latest.seatId)
        : resolvePrimarySeat(host.getManifest())
      // BUG-414 + BUG-1057: refuse enabling ANY trigger (including desk-inbox) when the bound
      // (or default primary) seat is missing or disabled, instead of claiming success while its
      // work can never run.
      if (enabled && latest !== undefined && (assignedSeat === undefined || assignedSeat.disabled === true)) {
        await host.writeQueue.run('routines:all', () => {
          this.commitRoutineFields(id, { enabled: prev.enabled })
        })
        const seatLabel = assignedSeat?.displayName ?? latest.seatId ?? '主理人'
        throw new CabinetDomainError(
          'INVALID',
          422,
          assignedSeat === undefined
            ? `无法开启「${prev.title}」：负责专席（${seatLabel}）不存在或已被删除。`
            : `无法开启「${prev.title}」：负责专席（${assignedSeat.displayName}）已停用，请先在「我的幕僚」启用该专席。`,
        )
      }
      if (enabled && (errors.has(id) || (latest?.trigger === 'schedule' && latest.scheduleId === undefined))) {
        const reason = errors.get(id) ?? 'Failed to register routine in native ScheduleService.'
        await host.writeQueue.run('routines:all', () => {
          this.commitRoutineFields(id, { enabled: false })
          const rolled = this.loadRoutinesOrThrow().map((r) => {
            if (r.id !== id) return r
            const { scheduleId: _drop, ...rest } = r
            return { ...rest, enabled: prev.enabled, ...(prev.scheduleId !== undefined ? { scheduleId: prev.scheduleId } : {}) }
          })
          saveRoutines(host.dataDir, rolled)
        })
        throw new CabinetDomainError('INVALID', 422, `无法同步例程「${prev.title}」到底层定时服务：${reason}`)
      }
      if (
        !enabled
        && latest?.trigger === 'schedule'
        && (latest.scheduleId !== undefined || (errors.get(id)?.startsWith('Failed to delete schedule ') ?? false))
      ) {
        // BUG-1032: a disable whose native delete failed must not report success. Roll the toggle
        // back (like the enable path) and keep `scheduleId` for the next retry.
        const reason = errors.get(id) ?? `Failed to delete native schedule ${latest.scheduleId}.`
        await host.writeQueue.run('routines:all', () => {
          this.commitRoutineFields(id, { enabled: prev.enabled, ...(prev.scheduleId !== undefined ? { scheduleId: prev.scheduleId } : {}) })
        })
        throw new CabinetDomainError('INVALID', 422, `无法停用例程「${prev.title}」：${reason}`)
      }
      return latest
    })
  }

  private validateRoutineSpec(raw: unknown, invalidMsg: string): RoutineSpec {
    const host = this.ctx.cabinetHost
    const parsed = parseRoutineSpec(raw)
    if (parsed === undefined) throw new CabinetDomainError('INVALID', 400, invalidMsg)
    const spec = normalizeRoutineSchedule(parsed)
    // BUG-861: reject invalid schedules (e.g. DSH-rejected time zone or cron) before saving
    // rather than saving then rolling back with 422.
    if (spec.trigger === 'schedule' && spec.schedule === undefined) {
      throw new CabinetDomainError('INVALID', 400, 'Invalid routine schedule: check time, timeZone, and cron expression.')
    }
    if (spec.trigger === 'schedule' && spec.schedule?.kind === 'cron') {
      try {
        canonicalizeCronExpression(spec.schedule.expression)
      } catch (error) {
        throw new CabinetDomainError('INVALID', 400, `Invalid cron expression: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (spec.seatId !== undefined && host.getSeatById(spec.seatId) === undefined) {
      throw new CabinetDomainError('NOT_FOUND', 404, `Unknown seatId: ${spec.seatId}`)
    }
    return spec
  }

  /** P4: Create a new declarative routine (validated by `parseRoutineSpec`) and sync schedules if enabled. */
  async createRoutine(raw: unknown): Promise<RoutineSpec> {
    const host = this.ctx.cabinetHost
    const spec = this.validateRoutineSpec(
      raw,
      'Invalid routine specification (id, title, trigger, and prompt are required).',
    )
    // BUG-1057: creating an enabled routine on a disabled/missing seat (explicit or primary)
    // can never work for any trigger.
    if (spec.enabled) {
      const seat = spec.seatId !== undefined ? host.getSeatById(spec.seatId) : resolvePrimarySeat(host.getManifest())
      if (seat === undefined || seat.disabled === true) {
        throw new CabinetDomainError('INVALID', 422, `无法为已停用或不存在的席位启用例程「${spec.title}」。`)
      }
    }
    const persistNewRoutine = (): Promise<void> => host.writeQueue.run('routines:all', () => {
      const list = this.loadRoutinesOrThrow()
      if (list.some(r => r.id === spec.id)) {
        throw new CabinetDomainError('CONFLICT', 409, `Routine "${spec.id}" already exists.`)
      }
      saveRoutines(host.dataDir, [...list, spec])
    })
    if (!spec.enabled) {
      await persistNewRoutine()
      return this.loadRoutinesOrThrow().find(r => r.id === spec.id) ?? spec
    }
    return host.writeQueue.run('routines:sync', async () => {
      await persistNewRoutine()
      let errors: ReadonlyMap<string, string>
      try {
        errors = await this.runSyncRoutineSchedulesLocked()
      } catch (err) {
        await host.writeQueue.run('routines:all', () => {
          saveRoutines(host.dataDir, this.loadRoutinesOrThrow().filter(r => r.id !== spec.id))
        })
        throw new CabinetDomainError('INVALID', 422, err instanceof Error ? err.message : String(err))
      }
      const persisted = this.loadRoutinesOrThrow().find(r => r.id === spec.id)
      if (errors.has(spec.id) || (spec.trigger === 'schedule' && persisted?.scheduleId === undefined)) {
        const reason = errors.get(spec.id) ?? 'Failed to register routine in native ScheduleService.'
        await host.writeQueue.run('routines:all', () => {
          saveRoutines(host.dataDir, this.loadRoutinesOrThrow().filter(r => r.id !== spec.id))
        })
        throw new CabinetDomainError('INVALID', 422, `无法同步例程「${spec.title}」到底层定时服务：${reason}`)
      }
      return persisted ?? spec
    })
  }

  /** Update an existing routine's declarative fields while preserving runtime state and syncing native schedules. */
  async updateRoutine(id: string, raw: unknown): Promise<RoutineSpec> {
    const host = this.ctx.cabinetHost
    const patch = (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) ? raw as Record<string, unknown> : {}
    const formatScheduleLabel = (sched: RoutineSpec['schedule']): string | undefined => {
      if (sched === undefined) return undefined
      if (sched.kind === 'cron') return `Cron ${sched.expression}`
      const hhmm = sched.time.slice(0, 5)
      if (sched.kind === 'daily') return `每天 ${hhmm}`
      const dayNames = ['一', '二', '三', '四', '五', '六', '日']
      const days = [...sched.weekdays].sort((a, b) => a - b).map(d => dayNames[d - 1] ?? String(d)).join('、')
      return `每周${days} ${hhmm}`
    }
    return host.writeQueue.run('routines:sync', async () => {
      const { prev, spec } = await host.writeQueue.run('routines:all', () => {
        const list = this.loadRoutinesOrThrow()
        const old = list.find(r => r.id === id)
        if (old === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Routine not found: ${id}`)
        const seatSpecified = Object.hasOwn(patch, 'seatId')
        const nextSeatRaw = seatSpecified ? patch.seatId : old.seatId
        const nextSeatId = typeof nextSeatRaw === 'string' && nextSeatRaw.trim() !== '' ? nextSeatRaw.trim() : undefined
        const nextTrigger = Object.hasOwn(patch, 'trigger') ? patch.trigger : old.trigger
        if (Object.hasOwn(patch, 'schedule') && patch.schedule !== undefined && nextTrigger !== 'schedule') {
          this.validateRoutineSpec(
            { id: old.id, title: old.title, trigger: 'schedule', schedule: patch.schedule, prompt: old.prompt },
            'Invalid routine schedule: check time, timeZone, and cron expression.',
          )
        }
        const scheduleChanged = nextTrigger === 'schedule' && Object.hasOwn(patch, 'schedule')
        const nextScheduleRaw = nextTrigger === 'schedule'
          ? (Object.hasOwn(patch, 'schedule') ? patch.schedule : old.schedule)
          : undefined
        const hasExplicitLabel = Object.hasOwn(patch, 'triggerLabel')
          && typeof patch.triggerLabel === 'string'
          && patch.triggerLabel.trim() !== ''
        const candidate = {
          id: old.id,
          title: Object.hasOwn(patch, 'title') ? patch.title : old.title,
          ...(Object.hasOwn(patch, 'description')
            ? (typeof patch.description === 'string' && patch.description.trim() !== '' ? { description: patch.description } : {})
            : (old.description !== undefined ? { description: old.description } : {})),
          trigger: nextTrigger,
          ...(hasExplicitLabel
            ? { triggerLabel: patch.triggerLabel }
            : (!scheduleChanged && old.triggerLabel !== '' && nextTrigger === old.trigger ? { triggerLabel: old.triggerLabel } : {})),
          ...(nextTrigger === 'schedule' ? { schedule: nextScheduleRaw } : {}),
          ...(nextSeatId !== undefined ? { seatId: nextSeatId } : {}),
          prompt: Object.hasOwn(patch, 'prompt') ? patch.prompt : old.prompt,
          enabled: typeof patch.enabled === 'boolean' ? patch.enabled : old.enabled,
          ...(old.scheduleId !== undefined && nextTrigger === 'schedule' ? { scheduleId: old.scheduleId } : {}),
          ...(old.lastRunAt !== undefined ? { lastRunAt: old.lastRunAt } : {}),
          ...(old.lastStatus !== undefined ? { lastStatus: old.lastStatus } : {}),
          ...(old.lastSummary !== undefined ? { lastSummary: old.lastSummary } : {}),
          ...(old.sourceSessionId !== undefined ? { sourceSessionId: old.sourceSessionId } : {}),
          ...(old.sourceQuote !== undefined ? { sourceQuote: old.sourceQuote } : {}),
          ...(old.lastTrigger !== undefined ? { lastTrigger: old.lastTrigger } : {}),
        }
        const validated = this.validateRoutineSpec(
          candidate,
          'Invalid routine update (title, trigger, schedule, and prompt must be valid).',
        )
        const derivedLabel = !hasExplicitLabel && scheduleChanged && validated.trigger === 'schedule'
          ? formatScheduleLabel(validated.schedule)
          : undefined
        const nextSpec: RoutineSpec = derivedLabel !== undefined ? { ...validated, triggerLabel: derivedLabel } : validated
        if (nextSpec.enabled) {
          const effectiveSeat = nextSpec.seatId !== undefined
            ? host.getSeatById(nextSpec.seatId)
            : resolvePrimarySeat(host.getManifest())
          if (effectiveSeat === undefined || effectiveSeat.disabled === true) {
            throw new CabinetDomainError('INVALID', 422, `无法为已停用或不存在的席位启用例程「${nextSpec.title}」。`)
          }
        }
        saveRoutines(host.dataDir, list.map(r => (r.id === id ? nextSpec : r)))
        return { prev: old, spec: nextSpec }
      })
      const rollback = async (): Promise<void> => {
        await host.writeQueue.run('routines:all', () => {
          saveRoutines(host.dataDir, this.loadRoutinesOrThrow().map(r => (r.id === id ? prev : r)))
        })
        try {
          await this.runSyncRoutineSchedulesLocked()
        } catch {
          // Best-effort re-sync after restoring routines.json
        }
      }
      let errors: ReadonlyMap<string, string>
      try {
        errors = await this.runSyncRoutineSchedulesLocked()
      } catch (err) {
        await rollback()
        throw new CabinetDomainError('INVALID', 422, err instanceof Error ? err.message : String(err))
      }
      const persisted = this.loadRoutinesOrThrow().find(r => r.id === id)
      if (errors.has(id) || (spec.enabled && spec.trigger === 'schedule' && persisted?.scheduleId === undefined)) {
        const reason = errors.get(id) ?? 'Failed to update routine in native ScheduleService.'
        await rollback()
        throw new CabinetDomainError('INVALID', 422, `无法同步例程「${spec.title}」到底层定时服务：${reason}`)
      }
      return persisted ?? spec
    })
  }

  /**
   * P4: Delete a routine and cancel any bound native DSH schedule cleanly (`BUG-910`).
   * Holds `'routines:sync'` across native schedule deletion so a concurrent enabled `createRoutine`
   * or `syncRoutineSchedules` cannot adopt the dying schedule, while releasing `'routines:all'`
   * immediately after the disk write so disabled/non-schedule creates never block on RPC teardown.
   */
  async deleteRoutine(id: string): Promise<boolean> {
    const host = this.ctx.cabinetHost
    return host.writeQueue.run('routines:sync', async () => {
      const target = await host.writeQueue.run('routines:all', () => this.loadRoutinesOrThrow().find(r => r.id === id))
      if (target === undefined) return false
      if (target.scheduleId !== undefined) {
        const schedSvc = this.ctx.get('schedule')
        if (schedSvc !== undefined && typeof schedSvc.edit === 'function') {
          try {
            const res = await deleteScheduleById(schedSvc, target.scheduleId)
            if (!res.deleted && !res.notFound) {
              this.log.warn(`failed to delete native schedule ${target.scheduleId} for routine ${id}: delete was not confirmed`)
              throw new CabinetDomainError('CONFLICT', 409, `无法删除例程「${target.title}」：底层定时服务未确认删除，例程记录已保留，可稍后重试。`)
            }
          } catch (err) {
            if (err instanceof CabinetDomainError) throw err
            this.log.warn(`failed to delete native schedule ${target.scheduleId} for routine ${id}: ${err instanceof Error ? err.message : String(err)}`)
            throw new CabinetDomainError('CONFLICT', 409, `无法删除例程「${target.title}」：底层定时服务删除失败，例程记录已保留，可稍后重试。`)
          }
        }
      }
      let removed = false
      await host.writeQueue.run('routines:all', () => {
        const list = this.loadRoutinesOrThrow()
        if (!list.some(r => r.id === id)) return
        saveRoutines(host.dataDir, list.filter(r => r.id !== id))
        removed = true
      })
      return removed
    })
  }

  /** Files currently sitting in `<deskDir>/inbox/` (BUG-114: never wake a seat for an empty inbox). */
  private deskInboxFiles(): readonly string[] {
    try {
      const opened = readValueOrUndefined(openExistingBoundaryOrAbsent(this.ctx.cabinetHost.deskDir, 'desk directory'))
      if (opened === undefined) return []
      const inboxRel = asRelativePath('inbox')
      if (inboxRel.kind !== 'ok') throw new Error(inboxRel.reason)
      const listed = readValueOrUndefined(opened.listEntries(inboxRel.value))
      if (listed === undefined) return []
      const root = join(this.ctx.cabinetHost.deskDir, 'inbox')
      return listed.map(entry => entry.name).filter(name => inspectValidInboxFile(root, name).ok).slice(0, 8)
    } catch {
      return []
    }
  }

  /** V4-S3: Immediately execute a routine (UI `▶ 立即试跑` or `/routine <id>`). */
  async runRoutineNow(
    queryOrId: string,
    triggerContext?: string,
    trigger?: { readonly kind: RoutineTriggerKind; readonly files?: readonly string[] },
  ): Promise<RunRoutineResult> {
    const host = this.ctx.cabinetHost
    const list = this.getRoutines()
    const routine = findRoutineByQuery(list, queryOrId)
    if (routine === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Routine not found: ${queryOrId}`)
    // BUG-1057: one routine at a time — an overlapping run would settle `ok` on the first finish
    // while the second turn is still active. Reject with 409 until the current run settles.
    if (this.routineIsRunning(routine.id)) {
      throw new CabinetDomainError('CONFLICT', 409, `例程「${routine.title}」正在执行中，请等待本次运行结束后再试。`)
    }
    this.startingRoutineIds.add(routine.id)
    try {
      const manifest = host.getManifest()
      const primary = resolvePrimarySeat(manifest)
      const assignedSeat = routine.seatId !== undefined ? manifest.seats.find(s => s.id === routine.seatId) : undefined
      if (routine.seatId !== undefined && assignedSeat === undefined) {
        throw new CabinetDomainError('INVALID', 409, `无法运行「${routine.title}」：负责专席（${routine.seatId}）不存在或已被删除。`)
      }
      if (assignedSeat?.disabled === true) {
        throw new CabinetDomainError('INVALID', 409, `无法运行「${routine.title}」：负责专席（${assignedSeat.displayName}）已停用，请先在「我的幕僚」启用该专席。`)
      }
      const targetSeat = assignedSeat ?? primary
      if (targetSeat === undefined) throw new Error('No enabled seat available to run routine.')
      if (targetSeat.disabled === true) {
        throw new CabinetDomainError('INVALID', 409, `无法运行「${routine.title}」：负责专席（${targetSeat.displayName}）已停用，请先在「我的幕僚」启用该专席。`)
      }
      const now = nowIso()
      const triggerKind: RoutineTriggerKind = trigger?.kind ?? 'manual'

      if (routine.trigger === 'desk-inbox') {
        const files = trigger?.files ?? this.deskInboxFiles()
        if (files.length === 0) {
          const reason = '手动试跑（收件箱当前为空）'
          const committed = await host.writeQueue.run('routines:all', () => this.commitRoutineFields(routine.id, {
            lastRunAt: now,
            lastStatus: 'ok',
            lastSummary: reason,
            lastTrigger: { kind: triggerKind, reason, at: now },
          })) ?? routine
          return {
            routine: committed,
            seatId: targetSeat.id,
            skipped: true,
            notice: `收件箱当前为空，未唤醒${targetSeat.displayName}。`,
          }
        }
      }

      const targetSid = await this.ensureRoutineSession(targetSeat.id)
      const resolved = await this.ctx.sessionController.resolveAgent(SessionId(targetSid))
      if ('error' in resolved) {
        throw new Error(`Could not resolve target seat session (${targetSeat.id}): ${String((resolved.error as { message?: string }).message ?? resolved.error)}`)
      }

      const matchPrefix = `[例行事务：${routine.title}]`
      const legacyMatchPrefix = `[Routine: ${routine.title}]`
      const promptLines = [
        matchPrefix,
        routine.prompt,
        ...(triggerContext ? [`补充触发上下文：${triggerContext}`] : []),
      ]
      const inboxFiles = routine.trigger === 'desk-inbox' ? (trigger?.files ?? this.deskInboxFiles()) : []
      const reason = triggerKind === 'schedule'
        ? `定时命中（${routine.triggerLabel}）`
        : routine.trigger === 'desk-inbox'
          ? `收到 inbox/${(inboxFiles.length > 0 ? inboxFiles : ['新文件']).slice(0, 3).join('、')}`
          : `手动试跑（本来触发方式：${routine.triggerLabel}）`
      const summary = `${reason} · 已派发至 ${targetSeat.displayName}（执行中）`
      const committed = await host.writeQueue.run('routines:all', () => this.commitRoutineFields(routine.id, {
        lastRunAt: now,
        lastStatus: 'running',
        lastSummary: summary,
        lastTrigger: { kind: triggerKind, reason, at: now, ...(inboxFiles.length > 0 ? { files: inboxFiles } : {}) },
      })) ?? routine

      const runId = randomUUID().slice(0, 8)
      const pendingRuns = this.pendingRoutineRunsBySession.get(targetSid) ?? []
      pendingRuns.push({ runId, routineId: routine.id, matchPrefix, legacyMatchPrefix })
      this.pendingRoutineRunsBySession.set(targetSid, pendingRuns)
      try {
        resolved.agent.followup(createUserMessage({
          content: [{ type: 'text', text: promptLines.join('\n') }],
          source: { kind: 'user' },
        }))
      } catch (err) {
        const listNow = this.pendingRoutineRunsBySession.get(targetSid)
        if (listNow !== undefined) {
          const idx = listNow.findIndex(item => item.runId === runId)
          if (idx !== -1) listNow.splice(idx, 1)
          if (listNow.length === 0) this.pendingRoutineRunsBySession.delete(targetSid)
        }
        const msg = err instanceof Error ? err.message : String(err)
        await host.writeQueue.run('routines:all', () => this.commitRoutineFields(routine.id, {
          lastStatus: 'error',
          lastSummary: `${reason} · 派发失败：${msg.slice(0, 120)}`,
        }))
        throw err
      }
      return {
        routine: committed,
        sessionId: targetSid,
        seatId: targetSeat.id,
      }
    } finally {
      this.startingRoutineIds.delete(routine.id)
    }
  }
}
