/**
 * 6-step idempotent session rotation & deskDir migration protocol + camelCase→snake_case schedule
 * conversion (with near-past `+5s` clamping to prevent `not_future` rejections).
 *
 * Pure port-based state machine so the entire 6-step protocol is unit-tested in `src/core`
 * without any `@deepseek-ai/*` import and invoked directly by `host/roster-bridge.ts`.
 *
 * @module src/core/roster/rotation
 */
import { RevisionConflictError, resolvePrimarySeat } from './store.ts'
import type { CabinetManifest, SeatSpec } from './types.ts'

/** Minimal DSH schedule record union mirrored without importing `@deepseek-ai/dsh-schedule`. */
export type ScheduleRecordInput =
  | { readonly id: string; readonly kind: 'after'; readonly title?: string; readonly prompt: string; readonly afterSeconds: number; readonly scheduledAt: string }
  | { readonly id: string; readonly kind: 'at'; readonly title?: string; readonly prompt: string; readonly scheduledAt: string }
  | { readonly id: string; readonly kind: 'every'; readonly title?: string; readonly prompt: string; readonly everySeconds: number; readonly scheduledAt: string }
  | { readonly id: string; readonly kind: 'daily'; readonly title?: string; readonly prompt: string; readonly time: string; readonly timeZone: string; readonly scheduledAt: string }
  | { readonly id: string; readonly kind: 'weekly'; readonly title?: string; readonly prompt: string; readonly time: string; readonly timeZone: string; readonly weekdays: readonly number[]; readonly scheduledAt: string }
  | { readonly id: string; readonly kind: 'cron'; readonly title?: string; readonly prompt: string; readonly expression: string; readonly timeZone: string; readonly scheduledAt: string }
  | { readonly id: string; readonly kind: 'rrule'; readonly title?: string; readonly prompt: string; readonly rrule: string; readonly scheduledAt: string }

/** Typed timing selector accepted by DSH 0.2.2 `ctx.schedule.create({ title, prompt, timing, target })`. */
export type ScheduleTimingPayload =
  | { readonly kind: 'at'; readonly at: string }
  | { readonly kind: 'every'; readonly every_seconds: number }
  | { readonly kind: 'daily'; readonly daily: { readonly time: string; readonly time_zone: string } }
  | { readonly kind: 'weekly'; readonly weekly: { readonly time: string; readonly time_zone: string; readonly weekdays: number[] } }
  | { readonly kind: 'cron'; readonly cron: { readonly expression: string; readonly time_zone: string } }
  | { readonly kind: 'rrule'; readonly rrule: string }

/** Create payload accepted by DSH 0.2.2 `ctx.schedule.create({ ...payload, target })`. */
export interface ScheduleCreatePayload {
  readonly title: string
  readonly prompt: string
  readonly timing: ScheduleTimingPayload
}

/** One-shot reminders within <= 2s of `now` are clamped forward by 5s so `schedule.create` never throws `not_future`. */
export const NEAR_PAST_WINDOW_MS = 2_000
export const NEAR_PAST_CLAMP_OFFSET_MS = 5_000

function normalizeTitle(title: string | undefined, prompt: string): string {
  const trimmed = (title ?? '').trim()
  if (trimmed.length > 0) return trimmed.slice(0, 120)
  const fallback = prompt.trim().replace(/\s+/g, ' ').slice(0, 80)
  return fallback.length > 0 ? fallback : 'Migrated reminder'
}

function clampOneShotIso(scheduledAt: string, nowMs: number): string | undefined {
  const parsed = Date.parse(scheduledAt)
  // BUG-359: expired (`parsed <= nowMs`) or unparseable timestamps must NEVER be revived 5s into the future.
  // Only imminent-future schedules within (nowMs, nowMs + NEAR_PAST_WINDOW_MS] are clamped to +5s.
  if (!Number.isFinite(parsed) || parsed <= nowMs) return undefined
  if (parsed <= nowMs + NEAR_PAST_WINDOW_MS) {
    return new Date(nowMs + NEAR_PAST_CLAMP_OFFSET_MS).toISOString()
  }
  return new Date(parsed).toISOString()
}

/**
 * Convert any of the 6 stored camelCase schedule records into the exact snake_case request shape
 * required by `ctx.schedule.create(sessionId, req)`. Returns `undefined` for expired one-shots
 * or invalid `everySeconds` intervals so rotation never revives dead reminders (BUG-359).
 */
export function toScheduleCreatePayload(record: ScheduleRecordInput, nowMs: number = Date.now()): ScheduleCreatePayload | undefined {
  const title = normalizeTitle(record.title, record.prompt)
  switch (record.kind) {
    case 'after':
    case 'at': {
      const at = clampOneShotIso(record.scheduledAt, nowMs)
      if (at === undefined) return undefined
      return {
        title,
        prompt: record.prompt,
        timing: { kind: 'at', at },
      }
    }
    case 'every':
      if (!Number.isInteger(record.everySeconds) || record.everySeconds < 1 || record.everySeconds > 31_536_000) {
        return undefined
      }
      return {
        title,
        prompt: record.prompt,
        timing: { kind: 'every', every_seconds: record.everySeconds },
      }
    case 'daily':
      return {
        title,
        prompt: record.prompt,
        timing: { kind: 'daily', daily: { time: record.time, time_zone: record.timeZone } },
      }
    case 'weekly':
      return {
        title,
        prompt: record.prompt,
        timing: { kind: 'weekly', weekly: { time: record.time, time_zone: record.timeZone, weekdays: [...record.weekdays] } },
      }
    case 'cron':
      return {
        title,
        prompt: record.prompt,
        timing: { kind: 'cron', cron: { expression: record.expression, time_zone: record.timeZone } },
      }
    case 'rrule':
      if (record.rrule.trim() === '') return undefined
      return {
        title,
        prompt: record.prompt,
        timing: { kind: 'rrule', rrule: record.rrule },
      }
  }
}

/** Host adapter ports injected into the 6-step seat rotation state machine. */
export interface RotationPorts {
  readonly ensureWorkspace: (targetDeskDir: string) => Promise<{ readonly id: string }>
  readonly createSession: (req: {
    readonly workspaceId: string
    readonly agentPreset: string
    readonly seatId: string
  }) => Promise<{ readonly sessionId: string }>
  readonly renameSession: (req: { readonly sessionId: string; readonly title: string }) => Promise<void>
  readonly pinSession: (sessionId: string, seat?: SeatSpec) => Promise<void>
  readonly listSchedules: (sessionId: string) => Promise<readonly ScheduleRecordInput[]>
  readonly createSchedule: (sessionId: string, payload: ScheduleCreatePayload) => Promise<{ readonly id: string }>
  readonly deleteSchedule: (req: { readonly sessionId: string; readonly id: string }) => Promise<{ readonly deleted: boolean }>
  /** Optional DSH 0.2.2+ atomic in-place retargeting preserving ScheduleId & deliveryHistory across rotation. */
  readonly retargetSchedule?: (req: {
    readonly id: string
    readonly fromSessionId: string
    readonly toSessionId: string
  }) => Promise<{ readonly retargeted: boolean }>
  readonly archiveSession: (sessionId: string) => Promise<void>
  readonly saveManifest: (manifest: CabinetManifest, expectedRevision: number) => Promise<CabinetManifest> | CabinetManifest
  readonly readManifest?: () => CabinetManifest
  /** Refresh a stale in-memory manifest after a RevisionConflictError before the next retry. */
  readonly reloadManifest?: () => void
  readonly onBeforeRotate?: (seat: SeatSpec, oldSessionId: string) => Promise<void>
  readonly now?: () => number
}

export interface SeatRotationInput {
  readonly manifest: CabinetManifest
  readonly seatId: string
  readonly targetDeskDir: string
}

export interface SeatRotationOutcome {
  readonly seatId: string
  readonly oldSessionId: string | undefined
  readonly newSessionId: string
  readonly workspaceId: string
  readonly migratedScheduleCount: number
  readonly deletedOldScheduleCount: number
  readonly manifest: CabinetManifest
}

async function migrateSessionSchedules(
  ports: RotationPorts,
  params: {
    readonly oldSessionId: string
    readonly newSessionId: string
    readonly nowMs: number
    readonly createdNewScheduleIds: string[]
    readonly retargetedScheduleIds: string[]
  },
): Promise<{ readonly oldSchedules: readonly ScheduleRecordInput[]; readonly migratedScheduleCount: number }> {
  const { oldSessionId, newSessionId, nowMs, createdNewScheduleIds, retargetedScheduleIds } = params
  const oldSchedules = await ports.listSchedules(oldSessionId)
  let migratedScheduleCount = 0
  for (const rec of oldSchedules) {
    if (ports.retargetSchedule !== undefined) {
      // Skip expired one-shots (BUG-359) before retargeting
      if ((rec.kind === 'after' || rec.kind === 'at') && clampOneShotIso(rec.scheduledAt, nowMs) === undefined) continue
      const res = await ports.retargetSchedule({ id: rec.id, fromSessionId: oldSessionId, toSessionId: newSessionId })
      if (res.retargeted) {
        retargetedScheduleIds.push(rec.id)
        migratedScheduleCount += 1
        continue
      }
      // BUG-819: a failed retarget (e.g. edit returned an error code) must not silently lose
      // the schedule — fall through to recreating it on the new session, exactly like the
      // non-retarget path. A failing create throws and rolls the whole rotation back.
    }
    const payload = toScheduleCreatePayload(rec, nowMs)
    if (payload === undefined) continue
    const createdSched = await ports.createSchedule(newSessionId, payload)
    createdNewScheduleIds.push(createdSched.id)
    migratedScheduleCount += 1
  }
  return { oldSchedules, migratedScheduleCount }
}

async function rollbackSessionSchedulesAndSession(
  ports: RotationPorts,
  item: {
    readonly oldSessionId: string | undefined
    readonly newSessionId: string
    readonly createdNewScheduleIds: readonly string[]
    readonly retargetedScheduleIds: readonly string[]
  },
): Promise<void> {
  if (item.oldSessionId !== undefined && ports.retargetSchedule !== undefined) {
    for (const retargetedId of item.retargetedScheduleIds) {
      await ports.retargetSchedule({
        id: retargetedId,
        fromSessionId: item.newSessionId,
        toSessionId: item.oldSessionId,
      }).catch(() => {})
    }
  }
  for (const newSchedId of item.createdNewScheduleIds) {
    await ports.deleteSchedule({ sessionId: item.newSessionId, id: newSchedId }).catch(() => {})
  }
  if (item.newSessionId !== item.oldSessionId) {
    await ports.archiveSession(item.newSessionId).catch(() => {})
  }
}

/**
 * Execute the 6-step idempotent session rotation & deskDir relocation protocol:
 * 0. Consolidate old session (optional, before any mutation);
 * 1. Ensure workspace + create session + lock title via rename;
 * 2. Pin new session in native workspace sidebar;
 * 3. List active schedules on old session, convert camelCase→snake_case (+5s clamp), recreate on new session
 *    (keeping old schedules intact until manifest commit succeeds);
 * 4. Optimistically save updated `cabinet.yaml` on the latest manifest (retrying RevisionConflictError
 *    when `readManifest` is supplied; rolling back newly created schedules & orphan session on failure);
 * 5. Delete migrated schedules from old session ONLY after manifest commit succeeds;
 * 6. Archive old session cleanly (0 active schedules remain).
 */
export async function executeSeatRotation(
  ports: RotationPorts,
  input: SeatRotationInput,
): Promise<SeatRotationOutcome> {
  const initialSeat = input.manifest.seats.find(s => s.id === input.seatId)
  if (initialSeat === undefined) {
    throw new Error(`executeSeatRotation: unknown seat "${input.seatId}"`)
  }
  if (initialSeat.disabled === true) {
    throw new Error(`executeSeatRotation: seat "${input.seatId}" is disabled and cannot be rotated`)
  }
  const oldSessionId = initialSeat.currentSessionId

  // Phase 0: pre-rotation memory consolidation while old session is still alive and unarchived
  if (oldSessionId !== undefined && ports.onBeforeRotate !== undefined) {
    await ports.onBeforeRotate(initialSeat, oldSessionId)
  }

  // Re-read latest seat metadata after async consolidation so concurrent seat edits aren't lost
  const preCommitManifest = ports.readManifest ? ports.readManifest() : input.manifest
  const seat = preCommitManifest.seats.find(s => s.id === input.seatId)
  if (seat === undefined) {
    throw new Error(`executeSeatRotation: seat "${input.seatId}" was removed during rotation`)
  }
  if (seat.currentSessionId !== oldSessionId) {
    throw new Error(`executeSeatRotation: seat "${input.seatId}" was concurrently rotated`)
  }

  // Steps 1-3 are staged mutations: any failure must leave no orphan session or duplicate schedule
  // behind (BUG-138: step 4 was the only guarded step).
  const ws = await ports.ensureWorkspace(input.targetDeskDir)
  let newSessionId: string | undefined
  let oldSchedules: readonly ScheduleRecordInput[] = []
  const createdNewScheduleIds: string[] = []
  const retargetedScheduleIds: string[] = []
  let migratedScheduleCount = 0
  try {
    const created = await ports.createSession({ workspaceId: ws.id, agentPreset: seat.preset, seatId: seat.id })
    newSessionId = created.sessionId
    await ports.renameSession({ sessionId: newSessionId, title: seat.displayName })
    await ports.pinSession(newSessionId, seat)
    if (oldSessionId !== undefined && oldSessionId !== newSessionId) {
      const migrated = await migrateSessionSchedules(ports, {
        oldSessionId,
        newSessionId,
        nowMs: ports.now ? ports.now() : Date.now(),
        createdNewScheduleIds,
        retargetedScheduleIds,
      })
      oldSchedules = migrated.oldSchedules
      migratedScheduleCount = migrated.migratedScheduleCount
    }
  } catch (err) {
    if (newSessionId !== undefined) {
      await rollbackSessionSchedulesAndSession(ports, {
        oldSessionId,
        newSessionId,
        createdNewScheduleIds,
        retargetedScheduleIds,
      })
    }
    throw err
  }

  // Step 4: optimistic atomic update of cabinet.yaml (retry on concurrent unrelated revision bumps)
  const maxAttempts = ports.readManifest !== undefined ? 4 : 1
  let committed: CabinetManifest | undefined
  let commitError: unknown
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const base = ports.readManifest !== undefined ? ports.readManifest() : input.manifest
    const seatIndex = base.seats.findIndex(s => s.id === input.seatId)
    const currentSeat = seatIndex >= 0 ? base.seats[seatIndex] : undefined
    if (currentSeat === undefined) {
      commitError = new Error(`executeSeatRotation: seat "${input.seatId}" was removed before commit`)
      break
    }
    if (currentSeat.currentSessionId !== oldSessionId) {
      commitError = new Error(`executeSeatRotation: seat "${input.seatId}" was concurrently rotated`)
      break
    }
    // B1-P1-2: a concurrent disable or preset/clearance change must abort the split-brain commit.
    if (currentSeat.disabled === true || currentSeat.preset !== seat.preset) {
      commitError = new Error(`executeSeatRotation: seat "${input.seatId}" was disabled or retiered during rotation`)
      break
    }
    // Round-2 BUG-726: keep every retired chapter id. A 20-entry cap let the 21st-old chapter
    // fall back to `primary-topic` (desk + cabinet-general) and leak into the Topics list.
    const retiredIds = oldSessionId !== undefined
      ? [...(base.seats[seatIndex]?.retiredSessionIds ?? []), oldSessionId]
      : undefined
    const nextSeats = base.seats.map((entry, idx) =>
      idx === seatIndex
        ? { ...entry, currentSessionId: newSessionId, ...(retiredIds !== undefined ? { retiredSessionIds: retiredIds } : {}) }
        : entry,
    )
    const nextManifest: CabinetManifest = {
      ...base,
      deskDir: input.targetDeskDir,
      seats: nextSeats,
    }
    try {
      committed = await ports.saveManifest(nextManifest, base.revision)
      commitError = undefined
      break
    } catch (err) {
      commitError = err
      if (err instanceof RevisionConflictError && attempt + 1 < maxAttempts) {
        ports.reloadManifest?.()
        continue
      }
      break
    }
  }

  if (committed === undefined) {
    // Rollback retargeted / newly created schedules & orphan session; old session schedules remain 100% intact
    await rollbackSessionSchedulesAndSession(ports, {
      oldSessionId,
      newSessionId,
      createdNewScheduleIds,
      retargetedScheduleIds,
    })
    throw commitError instanceof Error
      ? commitError
      : new Error(`executeSeatRotation: failed to commit manifest for seat "${input.seatId}"`)
  }

  // Step 5: ONLY AFTER manifest commit succeeds, delete non-retargeted old schedules from old session
  let deletedOldScheduleCount = 0
  const retargetedSet = new Set(retargetedScheduleIds)
  if (oldSessionId !== undefined && oldSessionId !== newSessionId) {
    for (const rec of oldSchedules) {
      if (retargetedSet.has(rec.id)) continue
      // One stale row must not abort the rest of the cleanup and the archive (BUG-138).
      try {
        const res = await ports.deleteSchedule({ sessionId: oldSessionId, id: rec.id })
        if (res.deleted) deletedOldScheduleCount += 1
      } catch { continue }
    }
  }

  // Step 6: archive old session cleanly (do not swallow WorkspaceActiveSessionError)
  if (oldSessionId !== undefined && oldSessionId !== newSessionId) {
    await ports.archiveSession(oldSessionId)
  }

  return {
    seatId: seat.id,
    oldSessionId,
    newSessionId,
    workspaceId: ws.id,
    migratedScheduleCount,
    deletedOldScheduleCount,
    manifest: committed,
  }
}

export interface DeskRelocationInput {
  readonly manifest: CabinetManifest
  readonly targetDeskDir: string
}

/**
 * Retire a disabled seat's stale `currentSessionId` into `retiredSessionIds` (BUG-986),
 * preserving the Round-2 BUG-726 invariant across both relocation branches.
 */
function retireDisabledSeatSession(seat: SeatSpec): SeatSpec {
  if (seat.disabled !== true || seat.currentSessionId === undefined) return seat
  const { currentSessionId: staleSid, ...rest } = seat
  const prevRetired = seat.retiredSessionIds ?? []
  const retiredSessionIds = prevRetired.includes(staleSid) ? prevRetired : [...prevRetired, staleSid]
  return { ...rest, retiredSessionIds }
}

/**
 * Atomically relocate ALL active (non-disabled) seats to a new clean `deskDir`:
 * 0. Run pre-rotation memory consolidation in parallel across active seats BEFORE mutating any
 *    workspace, session, or `cabinet.yaml` (eliminating multi-second dual-workspace split windows);
 * 1-2. Ensure the single target workspace once and create/rename/pin each active seat's new session;
 * 3-4. Migrate active schedules from each old session to its new session and delete old schedules;
 * 5. Commit ONE atomic optimistic `cabinet.yaml` revision updating `deskDir` and all active seats;
 * 6. Archive all old seat sessions so the stale workspace can be pruned immediately.
 */
export async function executeDeskRelocation(
  ports: RotationPorts,
  input: DeskRelocationInput,
): Promise<readonly SeatRotationOutcome[]> {
  const primarySeat = resolvePrimarySeat(input.manifest)
  const activeSeats = input.manifest.seats.filter(
    s => s.disabled !== true && (s.currentSessionId !== undefined || s.id === primarySeat?.id),
  )
  // BUG-163: a disabled seat keeps pointing at its old session forever otherwise — after the desk
  // moves it is a stale binding to a session in the abandoned workspace.
  const disabledSeatSessions = input.manifest.seats
    .filter(seat => seat.disabled === true)
    .map(seat => seat.currentSessionId)
    .filter((sid): sid is string => sid !== undefined)

  if (activeSeats.length === 0) {
    await ports.ensureWorkspace(input.targetDeskDir)
    const nextSeats = disabledSeatSessions.length > 0
      ? input.manifest.seats.map(retireDisabledSeatSession)
      : input.manifest.seats
    await ports.saveManifest({ ...input.manifest, deskDir: input.targetDeskDir, seats: nextSeats }, input.manifest.revision)
    for (const staleSessionId of disabledSeatSessions) {
      await ports.archiveSession(staleSessionId).catch(() => {})
    }
    return []
  }

  // Phase 0: parallel pre-rotation consolidation BEFORE creating the target workspace or mutating manifest
  const onBeforeRotate = ports.onBeforeRotate
  if (onBeforeRotate !== undefined) {
    const preTasks = activeSeats.flatMap(seat =>
      seat.currentSessionId !== undefined ? [onBeforeRotate(seat, seat.currentSessionId)] : [],
    )
    if (preTasks.length > 0) {
      await Promise.allSettled(preTasks)
    }
  }

  // Phase 1-3: create target workspace ONCE, create/rename/pin all new sessions & copy schedules (without deleting old ones yet)
  const ws = await ports.ensureWorkspace(input.targetDeskDir)
  const staged: Array<{
    readonly seat: SeatSpec
    readonly oldSessionId: string | undefined
    readonly newSessionId: string
    oldSchedules: readonly ScheduleRecordInput[]
    readonly createdNewScheduleIds: string[]
    readonly retargetedScheduleIds: string[]
    migratedScheduleCount: number
  }> = []

  const nowMs = ports.now ? ports.now() : Date.now()
  const rollbackStaged = async (items: typeof staged): Promise<void> => {
    for (const item of items) {
      await rollbackSessionSchedulesAndSession(ports, item)
    }
  }
  try {
    for (const seat of activeSeats) {
      const oldSessionId = seat.currentSessionId
      const created = await ports.createSession({ workspaceId: ws.id, agentPreset: seat.preset, seatId: seat.id })
      const newSessionId = created.sessionId
      // BUG-183: push immediately after createSession so mid-seat failures (rename, pin, list/create schedule)
      // still roll back this seat's newly created session and any schedules created so far.
      const entry = {
        seat,
        oldSessionId,
        newSessionId,
        oldSchedules: [] as readonly ScheduleRecordInput[],
        createdNewScheduleIds: [] as string[],
        retargetedScheduleIds: [] as string[],
        migratedScheduleCount: 0,
      }
      staged.push(entry)
      await ports.renameSession({ sessionId: newSessionId, title: seat.displayName })
      await ports.pinSession(newSessionId, seat)

      if (oldSessionId !== undefined && oldSessionId !== newSessionId) {
        const migrated = await migrateSessionSchedules(ports, {
          oldSessionId,
          newSessionId,
          nowMs,
          createdNewScheduleIds: entry.createdNewScheduleIds,
          retargetedScheduleIds: entry.retargetedScheduleIds,
        })
        entry.oldSchedules = migrated.oldSchedules
        entry.migratedScheduleCount = migrated.migratedScheduleCount
      }
    }
  } catch (err) {
    // A half-relocated desk leaks every previously staged session and schedule (BUG-138).
    await rollbackStaged(staged)
    throw err
  }

  // Phase 4: single atomic optimistic commit of cabinet.yaml across all relocated seats (with fresh-manifest retry & rollback)
  const newSidBySeatId = new Map(staged.map(item => [item.seat.id, item.newSessionId]))
  const maxAttempts = ports.readManifest !== undefined ? 4 : 1
  let committed: CabinetManifest | undefined
  let commitError: unknown
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const base = ports.readManifest !== undefined ? ports.readManifest() : input.manifest
    // A seat rotated by another writer since staging must not be overwritten with our stale target.
    // BUG-183: record `commitError` and break to the cleanup block instead of throwing and leaking staged sessions.
    let concurrentConflict: string | undefined
    for (const item of staged) {
      const current = base.seats.find(seat => seat.id === item.seat.id)
      if (current !== undefined && current.currentSessionId !== item.oldSessionId) {
        concurrentConflict = `executeDeskRelocation: seat "${item.seat.id}" was concurrently rotated`
        break
      }
    }
    if (concurrentConflict !== undefined) {
      commitError = new Error(concurrentConflict)
      break
    }
    const nextSeats = base.seats.map((seat) => {
      const nextSid = newSidBySeatId.get(seat.id)
      if (nextSid !== undefined) {
        const oldSid = seat.currentSessionId
        const prevRetired = seat.retiredSessionIds ?? []
        const retired = oldSid !== undefined
          ? (prevRetired.includes(oldSid) ? prevRetired : [...prevRetired, oldSid])
          : undefined
        return { ...seat, currentSessionId: nextSid, ...(retired !== undefined ? { retiredSessionIds: retired } : {}) }
      }
      if (seat.disabled === true && seat.currentSessionId !== undefined) {
        return retireDisabledSeatSession(seat)
      }
      return seat
    })
    try {
      committed = await ports.saveManifest(
        { ...base, deskDir: input.targetDeskDir, seats: nextSeats },
        base.revision,
      )
      commitError = undefined
      break
    } catch (err) {
      commitError = err
      if (err instanceof RevisionConflictError && attempt + 1 < maxAttempts) {
        ports.reloadManifest?.()
        continue
      }
      break
    }
  }

  if (committed === undefined) {
    await rollbackStaged(staged)
    throw commitError instanceof Error ? commitError : new Error('executeDeskRelocation: failed to commit manifest')
  }

  // BUG-163: the disabled seats' stale sessions belong to the abandoned desk; archive them too.
  for (const staleSessionId of disabledSeatSessions) {
    await ports.archiveSession(staleSessionId).catch(() => {})
  }

  // Phase 5-6: delete non-retargeted old schedules ONLY after manifest commit succeeds, then archive old sessions
  const outcomes: SeatRotationOutcome[] = []
  for (const item of staged) {
    let deletedOldScheduleCount = 0
    const retargetedSet = new Set(item.retargetedScheduleIds)
    if (item.oldSessionId !== undefined && item.oldSessionId !== item.newSessionId) {
      for (const rec of item.oldSchedules) {
        if (retargetedSet.has(rec.id)) continue
        try {
          const res = await ports.deleteSchedule({ sessionId: item.oldSessionId, id: rec.id })
          if (res.deleted) deletedOldScheduleCount += 1
        } catch { continue }
      }
      await ports.archiveSession(item.oldSessionId).catch(() => {})
    }
    outcomes.push({
      seatId: item.seat.id,
      oldSessionId: item.oldSessionId,
      newSessionId: item.newSessionId,
      workspaceId: ws.id,
      migratedScheduleCount: item.migratedScheduleCount,
      deletedOldScheduleCount,
      manifest: committed,
    })
  }

  return outcomes
}
