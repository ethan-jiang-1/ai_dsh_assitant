/**
 * Shared Host helpers over DSH 0.2.2 `ScheduleService` (`list` pagination, target-session filtering,
 * single-arg `create`, atomic `edit` delete & in-place session retargeting).
 *
 * @module dsh-smart-assistant/host/schedule-helpers
 */
import {
  MAX_LIST_LIMIT,
  ScheduleId,
  type ScheduleCatalogEntry,
  type ScheduleCreateRequest,
  type ScheduleService,
  type ScheduleTiming,
} from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'

/**
 * Extract the bound target Session ID from a Host schedule entry.
 * Only `kind: 'session'` targets are bound to an existing seat/matter session; `new` and
 * `new_once` targets return `undefined` (BUG-842: a `new_once` target reserves a sessionId no
 * seat owns yet, so it must be bucketed as an unbound reminder instead of disappearing).
 */
export function scheduleTargetSessionId(entry: Pick<ScheduleCatalogEntry, 'target'>): string | undefined {
  if (entry.target.kind !== 'session') return undefined
  return String(entry.target.sessionId)
}

function readSchedulePage(
  page: { readonly items?: readonly ScheduleCatalogEntry[]; readonly total?: number } | undefined,
): { readonly items: readonly ScheduleCatalogEntry[]; readonly total: number } {
  const items = page?.items ?? []
  return { items, total: typeof page?.total === 'number' ? page.total : items.length }
}

/** Page through the complete Host-wide schedule list without silent 100-item truncation. */
export async function listAllSchedules(
  schedSvc: Pick<ScheduleService, 'list'>,
  active?: boolean,
): Promise<ScheduleCatalogEntry[]> {
  const out: ScheduleCatalogEntry[] = []
  let offset = 0
  while (true) {
    const page = await schedSvc.list({
      ...(active === undefined ? {} : { active }),
      limit: MAX_LIST_LIMIT,
      offset,
    })
    const { items, total } = readSchedulePage(page)
    out.push(...items)
    if (items.length === 0 || out.length >= total) break
    offset += items.length
  }
  return out
}

/** List all Host schedules whose target is `sessionId` (with full pagination). */
export async function listSchedulesForSession(
  schedSvc: Pick<ScheduleService, 'list'>,
  sessionId: string,
  active?: boolean,
): Promise<ScheduleCatalogEntry[]> {
  const all = await listAllSchedules(schedSvc, active)
  return all.filter(entry => scheduleTargetSessionId(entry) === sessionId)
}

/**
 * List all non-ended Host schedules (`active` + `paused`, excluding historical `ended` rows).
 * Required on DSH 0.2.2 so routines paused in native UI are reconciled/cleaned instead of duplicated (BUG-445).
 */
export async function listLiveSchedules(
  schedSvc: Pick<ScheduleService, 'list'>,
): Promise<ScheduleCatalogEntry[]> {
  const all = await listAllSchedules(schedSvc)
  return all.filter(entry => entry.status !== 'ended')
}

/** List all non-ended Host schedules (`active` + `paused`) targeting `sessionId` (BUG-445). */
export async function listLiveSchedulesForSession(
  schedSvc: Pick<ScheduleService, 'list'>,
  sessionId: string,
): Promise<ScheduleCatalogEntry[]> {
  const all = await listLiveSchedules(schedSvc)
  return all.filter(entry => scheduleTargetSessionId(entry) === sessionId)
}

/** Toggle a Host schedule's active/paused state in place while preserving ScheduleId & history (BUG-445). */
export async function setScheduleActive(
  schedSvc: Pick<ScheduleService, 'edit'>,
  id: string,
  active: boolean,
): Promise<{ readonly updated: boolean }> {
  const res = await schedSvc.edit({
    id: ScheduleId(id),
    action: 'update',
    patch: { active },
  })
  if ('code' in res) {
    throw new Error(`schedule ${active ? 'activate' : 'pause'} failed for ${id}: ${res.code}`)
  }
  return { updated: true }
}

/** Create a Host schedule targeting an existing seat Session. */
export async function createScheduleForSession(
  schedSvc: Pick<ScheduleService, 'create'>,
  sessionId: string,
  payload: { readonly title: string; readonly prompt: string; readonly timing: ScheduleTiming },
): Promise<ScheduleCatalogEntry> {
  const req: ScheduleCreateRequest = {
    title: payload.title,
    prompt: payload.prompt,
    timing: payload.timing,
    target: { kind: 'session', sessionId: SessionId(sessionId) },
  }
  return schedSvc.create(req)
}

/** Delete one Host schedule by canonical ID via `edit({ action: 'delete' })`. */
export async function deleteScheduleById(
  schedSvc: Pick<ScheduleService, 'edit'>,
  id: string,
): Promise<{ readonly deleted: boolean; readonly notFound: boolean }> {
  const res = await schedSvc.edit({ id: ScheduleId(id), action: 'delete' })
  return {
    deleted: 'deleted' in res && res.deleted,
    notFound: 'code' in res && res.code === 'schedule_not_found',
  }
}

/** Atomically retarget an existing Host schedule to `toSessionId` while preserving ScheduleId & history. */
export async function retargetScheduleToSession(
  schedSvc: Pick<ScheduleService, 'edit'>,
  id: string,
  toSessionId: string,
): Promise<{ readonly retargeted: boolean }> {
  const res = await schedSvc.edit({
    id: ScheduleId(id),
    action: 'update',
    patch: { target: { kind: 'session', sessionId: SessionId(toSessionId) } },
  })
  return { retargeted: !('code' in res) }
}
