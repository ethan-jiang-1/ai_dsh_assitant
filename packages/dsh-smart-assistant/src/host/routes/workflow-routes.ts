/**
 * Inbox arrival, dispatch control, turn-intent, routine, and matter lifecycle routes
 * (`/api/cabinet.inbox`, `/api/cabinet.dispatch`, `/api/cabinet.turn-intent`,
 * `/api/cabinet.routine`, `/api/cabinet.matter`).
 *
 * @module dsh-smart-assistant/host/routes/workflow-routes
 */
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { asRelativePath, openExistingBoundaryOrAbsent } from '../../core/safety/index.ts'
import { resolvePrimarySeat } from '../../core/roster/index.ts'
import { isInsideDir, resolveCanonicalSync } from '../../core/ifc/index.ts'
import type {
  DispatchRouteSuccessResponse,
  InboxRouteSuccessByAction,
  MatterRouteSuccessByAction,
  RoutineRouteSuccessByAction,
  TurnIntentRouteSuccessResponse,
} from '../../shared/cabinet-routes-contract.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import type { CabinetHostService } from '../service.ts'
import { readIdAndActionBody, readJsonBody, routeErr, routeErrorResponse, routeErrorResponseWithExtra, typedJsonRes } from './shared.ts'
import { checkOptionalFields, optPlainObject, optStringRecord } from './request-schema.ts'

export function isInboxDirectory(deskDir: string): boolean {
  const opened = openExistingBoundaryOrAbsent(deskDir, 'desk directory')
  if (opened.kind !== 'ok') return false
  const inboxRel = asRelativePath('inbox')
  if (inboxRel.kind !== 'ok') return false
  return opened.value.listEntries(inboxRel.value).kind === 'ok'
}

/**
 * Resolve and verify an inbox arrival path strictly inside the real `<deskDir>/inbox/` directory,
 * rejecting symlinked `inbox/` directories as well as traversal/escaped targets (`BUG-905` SSOT).
 */
export function resolveSafeInboxFile(deskDir: string, relativePath: string): string | undefined {
  const inboxDirPath = join(deskDir, 'inbox')
  if (!isInboxDirectory(deskDir)) return undefined
  const deskCanonical = resolveCanonicalSync(deskDir, deskDir)
  const inboxRoot = resolveCanonicalSync(inboxDirPath, deskDir)
  if (!isInsideDir(inboxRoot, deskCanonical)) return undefined
  const fileCanonical = resolveCanonicalSync(join(deskDir, relativePath), deskDir)
  if (!isInsideDir(fileCanonical, inboxRoot)) return undefined
  return fileCanonical
}

export async function handleInbox(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
  request: Request,
): Promise<Response> {
  const parsed = await readIdAndActionBody(request, ['dismiss', 'dispatch'] as const, 'action must be dismiss or dispatch.')
  if (!parsed.ok) return parsed.response
  const { body, id: arrivalId, action } = parsed
  const inboxShapeErr = checkOptionalFields(body, { strings: ['prompt'] })
  if (inboxShapeErr !== undefined) return inboxShapeErr
  roster.scanInboxNow()
  const arrival = roster.findInboxArrival(arrivalId)
  if (arrival === undefined) {
    // Reject obvious path traversal attempts (and a symlinked inbox directory that the stability-
    // gated scan intentionally does not register as an arrival) with 403.
    if (arrivalId.includes('..') || arrivalId.startsWith('/') || !isInboxDirectory(host.deskDir)) {
      return routeErr('Inbox path outside workspace boundary.', 403, 'inbox_escaped')
    }
    return routeErr(`Inbox file not found: ${arrivalId}`, 404, 'inbox_not_found')
  }

  const fileCanonical = resolveSafeInboxFile(host.deskDir, arrival.relativePath)
  if (fileCanonical === undefined) {
    return routeErr('Inbox file escapes <deskDir>/inbox boundary.', 403, 'inbox_escaped')
  }

  if (action === 'dismiss') {
    roster.dismissInboxArrival(arrival.id)
    return typedJsonRes<InboxRouteSuccessByAction['dismiss']>({ ok: true, inboxArrivals: roster.getInboxArrivals() })
  }
  if (arrival.status !== 'new') {
    return routeErr(`Inbox file was already ${arrival.status}; refusing to dispatch twice.`, 409, 'inbox_already_handled')
  }

  if (!roster.tryClaimInboxArrival(arrival.relativePath)) {
    return routeErr('Inbox file is already being dispatched.', 409, 'inbox_already_handled')
  }
  try {
    const customPrompt = typeof body.prompt === 'string' && body.prompt.trim() !== '' ? body.prompt.trim() : undefined
    const inboxRoutine = roster.findEnabledInboxRoutine()
    if (inboxRoutine !== undefined) {
      const triggerCtx = [
        `收件箱刚刚落入新文件 \`${arrival.relativePath}\`。`,
        ...(customPrompt !== undefined ? [`附带说明：${customPrompt}`] : []),
      ].join('\n')
      try {
        const ran = await roster.runRoutineNow(inboxRoutine.id, triggerCtx, {
          kind: 'desk-inbox',
          files: [arrival.relativePath],
        })
        roster.markInboxArrivalDispatched(arrival.id)
        return typedJsonRes<InboxRouteSuccessByAction['dispatch']>({
          ok: true,
          ...(ran.sessionId !== undefined ? { sessionId: ran.sessionId } : {}),
          seatId: ran.seatId,
          routine: ran.routine,
          relativePath: arrival.relativePath,
          inboxArrivals: roster.getInboxArrivals(),
        })
      } catch (err) {
        return routeErrorResponse(err, 500)
      }
    }

    const primary = resolvePrimarySeat(host.getManifest())
    if (primary === undefined) {
      return routeErr('No enabled primary seat available to handle inbox arrival.', 409, 'no_primary_seat')
    }
    try {
      const primarySid = await roster.ensureSeatSession(primary.id)
      const sc = ctx.get('sessionController')
      if (sc === undefined) {
        return routeErr('sessionController unavailable.', 503, 'session_unavailable')
      }
      const resolved = await sc.resolveAgent(SessionId(primarySid))
      if ('error' in resolved) {
        return routeErr(`Could not wake primary session: ${String((resolved.error as { message?: string }).message ?? resolved.error)}`, 500, 'session_unavailable')
      }

      const promptText = customPrompt
        ?? `收件箱刚刚落入新文件 \`${arrival.relativePath}\`，请立即查看并根据文件内容安排最合适的处理（如需离线敏感核算或专席协作，请按当前幕僚分工建专事并委派对应专席核验与交付）。`

      resolved.agent.followup(createUserMessage({
        content: [{ type: 'text', text: promptText }],
        source: { kind: 'user' },
      }))
      roster.markInboxArrivalDispatched(arrival.id)
      return typedJsonRes<InboxRouteSuccessByAction['dispatch']>({
        ok: true,
        sessionId: primarySid,
        seatId: primary.id,
        relativePath: arrival.relativePath,
        inboxArrivals: roster.getInboxArrivals(),
      })
    } catch (err) {
      return routeErrorResponse(err, 500)
    }
  } finally {
    roster.releaseInboxArrival(arrival.relativePath)
  }
}

export async function handleDispatch(roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) {
    return routeErr('dispatchId and action="dismiss" are required.', 400, 'missing_required')
  }
  const shapeErr = checkOptionalFields(body, { strings: ['dispatchId', 'action'] })
  if (shapeErr !== undefined) return shapeErr
  if (body.action === 'rehydrate') {
    const res = roster.rehydrateDispatches()
    if (!res.ok) return routeErr(res.error, 409, 'dispatches_persist_failed')
    return typedJsonRes<DispatchRouteSuccessResponse>({ ok: true, activeDispatches: roster.getActiveDispatches() })
  }
  const dispatchId = typeof body.dispatchId === 'string' ? body.dispatchId.trim() : ''
  if (dispatchId === '' || body.action !== 'dismiss') {
    return routeErr('dispatchId and action="dismiss" are required.', 400, 'missing_required')
  }
  try {
    const dismissed = roster.dismissDispatch(dispatchId)
    if (!dismissed) return routeErr(`Dispatch not found: ${dispatchId}`, 404, 'dispatch_not_found')
    return typedJsonRes<DispatchRouteSuccessResponse>({ ok: true, activeDispatches: roster.getActiveDispatches() })
  } catch (err) {
    return routeErrorResponse(err, 500)
  }
}

export async function handleTurnIntent(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('Invalid JSON body.', 400, 'invalid_json')
  const shapeErr = checkOptionalFields(body, {
    strings: ['sessionId', 'depthMode'],
    nullableStrings: ['delegateSeatId'],
  })
  if (shapeErr !== undefined) return shapeErr
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (sessionId === '') return routeErr('sessionId is required.', 400, 'missing_required')
  let depthMode: 'quick' | 'deep' | undefined
  if (body.depthMode !== undefined) {
    if (body.depthMode !== 'quick' && body.depthMode !== 'deep') {
      return routeErr('depthMode must be "quick" or "deep".', 400, 'invalid_depth_mode')
    }
    depthMode = body.depthMode
  }
  let delegateSeatId: string | null | undefined
  if (body.delegateSeatId === null || body.delegateSeatId === '') {
    delegateSeatId = null
  } else if (typeof body.delegateSeatId === 'string') {
    const target = host.getSeatById(body.delegateSeatId.trim())
    if (target === undefined || target.disabled === true) {
      return routeErr(`Unknown or disabled seat: ${body.delegateSeatId}`, 404, 'seat_not_found')
    }
    // BUG-353: forbid specialist 1v1 / non-dispatching sessions, self-delegation, and out-of-scope targets.
    const manifest = host.getManifest()
    const sessionSeat = manifest.seats.find(s => s.currentSessionId === sessionId || (s.retiredSessionIds ?? []).includes(sessionId))
    const primary = resolvePrimarySeat(manifest)
    const authoritySeat = sessionSeat ?? primary
    if (sessionSeat !== undefined && !sessionSeat.canDispatch) {
      return routeErr(`当前席位「${sessionSeat.displayName}」无跨席派单权限。`, 403)
    }
    if (authoritySeat !== undefined) {
      if (!authoritySeat.canDispatch) {
        return routeErr(`当前席位「${authoritySeat.displayName}」无跨席派单权限。`, 403)
      }
      if (target.id === authoritySeat.id) {
        return routeErr(`不可将「${target.displayName}」指派给自己。`, 400)
      }
      if (!authoritySeat.canConsult.includes(target.id)) {
        return routeErr(`目标席位「${target.displayName}」不在「${authoritySeat.displayName}」的可咨询名单内。`, 403)
      }
    }
    delegateSeatId = target.id
  }
  const intent = host.setTurnIntent(sessionId, {
    ...(depthMode !== undefined ? { depthMode } : {}),
    ...(delegateSeatId !== undefined ? { delegateSeatId } : {}),
  })
  return typedJsonRes<TurnIntentRouteSuccessResponse>({
    ok: true,
    sessionId,
    intent,
    turnIntentBySession: host.getAllTurnIntents(),
  })
}

export async function handleRoutine(roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('Invalid JSON body.', 400, 'invalid_json')
  const shapeErr = checkOptionalFields(body, {
    strings: ['action', 'id', 'title', 'description', 'seatId', 'trigger', 'triggerLabel', 'prompt'],
    booleans: ['enabled'],
  })
  if (shapeErr !== undefined) return shapeErr
  const action = body.action
  if (action === 'create') {
    const hasRoutineWrapper = Object.hasOwn(body, 'routine') && body.routine !== undefined
    const routineWrapper = hasRoutineWrapper ? optPlainObject(body, 'routine') : undefined
    if (routineWrapper !== undefined && !routineWrapper.ok) return routineWrapper.response
    const candidate = routineWrapper?.ok === true ? routineWrapper.value : undefined
    if (candidate !== undefined) {
      const innerErr = checkOptionalFields(candidate, {
        strings: ['id', 'title', 'description', 'seatId', 'trigger', 'triggerLabel', 'prompt'],
        booleans: ['enabled'],
        objects: ['schedule'],
      })
      if (innerErr !== undefined) return innerErr
    } else {
      const topSched = optPlainObject(body, 'schedule')
      if (!topSched.ok) return topSched.response
    }
    try {
      const routine = await roster.createRoutine(candidate ?? {
        id: body.id,
        title: body.title,
        description: body.description,
        seatId: body.seatId,
        trigger: body.trigger,
        triggerLabel: body.triggerLabel,
        schedule: body.schedule,
        prompt: body.prompt,
        enabled: body.enabled ?? false,
      })
      return typedJsonRes<RoutineRouteSuccessByAction['create']>({ ok: true, routine, routines: roster.getRoutines() })
    } catch (err) {
      return routeErrorResponseWithExtra(err, 400, { routines: roster.getRoutines() })
    }
  }
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (id === '' || (action !== 'toggle' && action !== 'run' && action !== 'delete' && action !== 'update')) {
    return routeErr('id and action ("toggle" | "run" | "create" | "update" | "delete") are required.', 400, 'missing_required')
  }
  if (action === 'update') {
    const routineWrapper = optPlainObject(body, 'routine')
    if (!routineWrapper.ok) return routineWrapper.response
    const candidate = routineWrapper.value
    if (candidate === undefined) return routeErr('routine object is required for update.', 400, 'missing_required')
    const innerErr = checkOptionalFields(candidate, {
      strings: ['title', 'description', 'seatId', 'trigger', 'triggerLabel', 'prompt'],
      booleans: ['enabled'],
      objects: ['schedule'],
    })
    if (innerErr !== undefined) return innerErr
    try {
      const routine = await roster.updateRoutine(id, candidate)
      return typedJsonRes<RoutineRouteSuccessByAction['update']>({ ok: true, routine, routines: roster.getRoutines() })
    } catch (err) {
      return routeErrorResponseWithExtra(err, 400, { routines: roster.getRoutines() })
    }
  }
  if (action === 'delete') {
    try {
      const removed = await roster.deleteRoutine(id)
      if (!removed) return routeErr(`Routine not found: ${id}`, 404, 'routine_not_found')
      return typedJsonRes<RoutineRouteSuccessByAction['delete']>({ ok: true, deletedId: id, routines: roster.getRoutines() })
    } catch (err) {
      return routeErrorResponseWithExtra(err, 500, { routines: roster.getRoutines() })
    }
  }
  if (action === 'toggle') {
    if (typeof body.enabled !== 'boolean') {
      return routeErr('enabled (boolean) is required for toggle.', 400, 'missing_required')
    }
    try {
      const updated = await roster.toggleRoutine(id, body.enabled)
      if (updated === undefined) return routeErr(`Routine not found: ${id}`, 404, 'routine_not_found')
      return typedJsonRes<RoutineRouteSuccessByAction['toggle']>({ ok: true, routine: updated, routines: roster.getRoutines() })
    } catch (err) {
      return routeErrorResponseWithExtra(err, 500, { routines: roster.getRoutines() })
    }
  }
  try {
    // BUG-114: an inbox routine with nothing to chew on answers with a reason instead of a fanfare.
    const res = await roster.runRoutineNow(id)
    return typedJsonRes<RoutineRouteSuccessByAction['run']>({
      ok: true,
      routine: res.routine,
      ...(res.sessionId !== undefined ? { sessionId: res.sessionId } : {}),
      seatId: res.seatId,
      ...(res.skipped === true ? { skipped: true } : {}),
      ...(res.notice !== undefined ? { notice: res.notice } : {}),
      routines: roster.getRoutines(),
    })
  } catch (err) {
    return routeErrorResponseWithExtra(err, 500, { routines: roster.getRoutines() })
  }
}

export async function handleMatter(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('Invalid JSON body.', 400, 'invalid_json')
  const shapeErr = checkOptionalFields(body, {
    strings: ['action', 'title', 'brief', 'originSessionId', 'initialSeat', 'initialTaskTitle', 'matterId', 'itemId', 'answer'],
    stringRecords: ['answers'],
  })
  if (shapeErr !== undefined) return shapeErr
  const action = body.action
  try {
    if (action === 'create') {
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      const brief = typeof body.brief === 'string' ? body.brief.trim() : ''
      const originSessionId = typeof body.originSessionId === 'string' && body.originSessionId.trim() !== ''
        ? body.originSessionId.trim()
        : (resolvePrimarySeat(host.getManifest())?.currentSessionId ?? 'lobby')
      const initialSeat = typeof body.initialSeat === 'string' && body.initialSeat.trim() !== '' ? body.initialSeat.trim() : undefined
      const initialTaskTitle = typeof body.initialTaskTitle === 'string' && body.initialTaskTitle.trim() !== '' ? body.initialTaskTitle.trim() : undefined
      if (title === '' || brief === '') return routeErr('title and brief are required.', 400, 'missing_required')
      const { matter } = await roster.openMatter({
        title,
        brief,
        originSessionId,
        ...(initialSeat !== undefined ? { initialSeat } : {}),
        ...(initialTaskTitle !== undefined ? { initialTaskTitle } : {}),
      })
      return typedJsonRes<MatterRouteSuccessByAction['create']>({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'close-and-archive') {
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return routeErr('matterId is required.', 400, 'missing_required')
      const matter = await roster.closeAndArchiveMatter(matterId)
      return typedJsonRes<MatterRouteSuccessByAction['close-and-archive']>({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'reopen') {
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return routeErr('matterId is required.', 400, 'missing_required')
      const matter = await roster.reopenMatter(matterId)
      return typedJsonRes<MatterRouteSuccessByAction['reopen']>({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'seen') {
      // BUG-097 / BUG-185: viewing a matter thread only advances `lastSeenAt`.
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return routeErr('matterId is required.', 400, 'missing_required')
      const matter = await host.writeQueue.run('matters:all', () => roster.markMatterSeen(matterId))
      if (matter === undefined) return routeErr(`Matter not found: ${matterId}`, 404, 'matter_not_found')
      return typedJsonRes<MatterRouteSuccessByAction['seen']>({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'reconcile') {
      const changed = await host.writeQueue.run('matters:all', () => roster.reconcileActiveMatters({ strict: true }))
      return typedJsonRes<MatterRouteSuccessByAction['reconcile']>({ ok: true, changed, matters: host.getMatters() })
    }
    if (action === 'rehydrate') {
      const res = await host.writeQueue.run('matters:all', () => roster.rehydrateMatters())
      if (!res.ok) {
        return routeErr(`matters.json is ${res.kind}; refusing to rehydrate.`, 409, 'matters_corrupt')
      }
      return typedJsonRes<MatterRouteSuccessByAction['rehydrate']>({ ok: true, count: res.count, matters: host.getMatters() })
    }
    if (action === 'answer-pending') {
      // BUG-110: resolve one pending decision (or acknowledge the whole list on recommended defaults)
      // straight from the Lobby; the answer is delivered as a real user turn in the matter thread.
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return routeErr('matterId is required.', 400, 'missing_required')
      const itemId = typeof body.itemId === 'string' && body.itemId.trim() !== '' ? body.itemId.trim() : undefined
      const answer = typeof body.answer === 'string' && body.answer.trim() !== '' ? body.answer.trim() : undefined
      const answersParsed = optStringRecord(body, 'answers')
      if (!answersParsed.ok) return answersParsed.response
      const answers = answersParsed.value
      const matter = await roster.answerMatterPendingItems({
        matterId,
        ...(itemId !== undefined ? { itemId } : {}),
        ...(answer !== undefined ? { answer } : {}),
        ...(answers !== undefined ? { answers } : {}),
      })
      return typedJsonRes<MatterRouteSuccessByAction['answer-pending']>({ ok: true, matter, matters: host.getMatters() })
    }
    return routeErr(`Unsupported matter action: ${String(action)}`, 400, 'invalid_action')
  } catch (err) {
    return routeErrorResponse(err, 500)
  }
}
