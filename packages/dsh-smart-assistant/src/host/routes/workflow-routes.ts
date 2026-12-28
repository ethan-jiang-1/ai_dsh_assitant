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
import { asRelativePath, isInsideDir, openExistingBoundaryOrAbsent, resolveCanonicalSync, resolvePrimarySeat } from '../../core/index.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import type { CabinetHostService } from '../service.ts'
import { errorMessage, jsonRes, readIdAndActionBody, readJsonBody, routeErrorResponse } from './shared.ts'
import { checkOptionalFields, optPlainObject } from './request-schema.ts'

/**
 * Per-roster in-flight inbox dispatch ids. BUG-830: the `status === 'new'` check happens before the
 * first await, so two concurrent dispatch requests both passed it and ran the same arrival twice.
 * The synchronous placeholder closes that window; the `finally` releases it on failure so a retry
 * still works.
 */
const inboxDispatchesInFlight = new WeakMap<object, Set<string>>()

export function inboxDispatchInFlight(roster: CabinetRosterService): Set<string> {
  let set = inboxDispatchesInFlight.get(roster)
  if (set === undefined) {
    set = new Set<string>()
    inboxDispatchesInFlight.set(roster, set)
  }
  return set
}

function isInboxDirectory(deskDir: string): boolean {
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
    // Reject obvious path traversal attempts with 403
    if (arrivalId.includes('..') || arrivalId.startsWith('/')) {
      return jsonRes({ ok: false, errorCode: 'inbox_escaped', error: 'Inbox path outside workspace boundary.' }, 403)
    }
    return jsonRes({ ok: false, errorCode: 'inbox_not_found', error: `Inbox file not found: ${arrivalId}` }, 404)
  }

  const fileCanonical = resolveSafeInboxFile(host.deskDir, arrival.relativePath)
  if (fileCanonical === undefined) {
    return jsonRes({ ok: false, errorCode: 'inbox_escaped', error: 'Inbox file escapes <deskDir>/inbox boundary.' }, 403)
  }

  if (action === 'dismiss') {
    roster.dismissInboxArrival(arrival.id)
    return jsonRes({ ok: true, inboxArrivals: roster.getInboxArrivals() })
  }
  if (arrival.status !== 'new') {
    return jsonRes({ ok: false, errorCode: 'inbox_already_handled', error: `Inbox file was already ${arrival.status}; refusing to dispatch twice.` }, 409)
  }

  const inFlight = inboxDispatchInFlight(roster)
  if (inFlight.has(arrival.id)) {
    return jsonRes({ ok: false, errorCode: 'inbox_already_handled', error: 'Inbox file is already being dispatched.' }, 409)
  }
  inFlight.add(arrival.id)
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
        return jsonRes({
          ok: true,
          sessionId: ran.sessionId,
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
      return jsonRes({ ok: false, errorCode: 'no_primary_seat', error: 'No enabled primary seat available to handle inbox arrival.' }, 409)
    }
    try {
      const primarySid = await roster.ensureSeatSession(primary.id)
      const sc = ctx.get('sessionController')
      if (sc === undefined) {
        return jsonRes({ ok: false, errorCode: 'session_unavailable', error: 'sessionController unavailable.' }, 503)
      }
      const resolved = await sc.resolveAgent(SessionId(primarySid))
      if ('error' in resolved) {
        return jsonRes({ ok: false, errorCode: 'session_unavailable', error: `Could not wake primary session: ${String((resolved.error as { message?: string }).message ?? resolved.error)}` }, 500)
      }

      const promptText = customPrompt
        ?? `收件箱刚刚落入新文件 \`${arrival.relativePath}\`，请立即查看并根据文件内容安排最合适的处理（如需离线敏感核算或专席协作，请按当前幕僚分工建专事并委派对应专席核验与交付）。`

      resolved.agent.followup(createUserMessage({
        content: [{ type: 'text', text: promptText }],
        source: { kind: 'user' },
      }))
      roster.markInboxArrivalDispatched(arrival.id)
      return jsonRes({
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
    inFlight.delete(arrival.id)
  }
}

export async function handleDispatch(roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) {
    return jsonRes({ ok: false, errorCode: 'missing_required', error: 'dispatchId and action="dismiss" are required.' }, 400)
  }
  const shapeErr = checkOptionalFields(body, { strings: ['dispatchId', 'action'] })
  if (shapeErr !== undefined) return shapeErr
  const dispatchId = typeof body.dispatchId === 'string' ? body.dispatchId.trim() : ''
  if (dispatchId === '' || body.action !== 'dismiss') {
    return jsonRes({ ok: false, errorCode: 'missing_required', error: 'dispatchId and action="dismiss" are required.' }, 400)
  }
  const dismissed = roster.dismissDispatch(dispatchId)
  if (!dismissed) return jsonRes({ ok: false, errorCode: 'dispatch_not_found', error: `Dispatch not found: ${dispatchId}` }, 404)
  return jsonRes({ ok: true, activeDispatches: roster.getActiveDispatches() })
}

export async function handleTurnIntent(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, errorCode: 'invalid_json', error: 'Invalid JSON body.' }, 400)
  const shapeErr = checkOptionalFields(body, {
    strings: ['sessionId', 'depthMode'],
    nullableStrings: ['delegateSeatId'],
  })
  if (shapeErr !== undefined) return shapeErr
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (sessionId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'sessionId is required.' }, 400)
  let depthMode: 'quick' | 'deep' | undefined
  if (body.depthMode !== undefined) {
    if (body.depthMode !== 'quick' && body.depthMode !== 'deep') {
      return jsonRes({ ok: false, errorCode: 'invalid_depth_mode', error: 'depthMode must be "quick" or "deep".' }, 400)
    }
    depthMode = body.depthMode
  }
  let delegateSeatId: string | null | undefined
  if (body.delegateSeatId === null || body.delegateSeatId === '') {
    delegateSeatId = null
  } else if (typeof body.delegateSeatId === 'string') {
    const target = host.getSeatById(body.delegateSeatId.trim())
    if (target === undefined || target.disabled === true) {
      return jsonRes({ ok: false, errorCode: 'seat_not_found', error: `Unknown or disabled seat: ${body.delegateSeatId}` }, 404)
    }
    // BUG-353: forbid specialist 1v1 / non-dispatching sessions, self-delegation, and out-of-scope targets.
    const manifest = host.getManifest()
    const sessionSeat = manifest.seats.find(s => s.currentSessionId === sessionId || (s.retiredSessionIds ?? []).includes(sessionId))
    const primary = resolvePrimarySeat(manifest)
    const authoritySeat = sessionSeat ?? primary
    if (sessionSeat !== undefined && !sessionSeat.canDispatch) {
      return jsonRes({ ok: false, error: `当前席位「${sessionSeat.displayName}」无跨席派单权限。` }, 403)
    }
    if (authoritySeat !== undefined) {
      if (!authoritySeat.canDispatch) {
        return jsonRes({ ok: false, error: `当前席位「${authoritySeat.displayName}」无跨席派单权限。` }, 403)
      }
      if (target.id === authoritySeat.id) {
        return jsonRes({ ok: false, error: `不可将「${target.displayName}」指派给自己。` }, 400)
      }
      if (!authoritySeat.canConsult.includes(target.id)) {
        return jsonRes({ ok: false, error: `目标席位「${target.displayName}」不在「${authoritySeat.displayName}」的可咨询名单内。` }, 403)
      }
    }
    delegateSeatId = target.id
  }
  const intent = host.setTurnIntent(sessionId, {
    ...(depthMode !== undefined ? { depthMode } : {}),
    ...(delegateSeatId !== undefined ? { delegateSeatId } : {}),
  })
  return jsonRes({ ok: true, sessionId, intent, turnIntentBySession: host.getAllTurnIntents() })
}

export async function handleRoutine(roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, errorCode: 'invalid_json', error: 'Invalid JSON body.' }, 400)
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
      return jsonRes({ ok: true, routine, routines: roster.getRoutines() })
    } catch (err) {
      const resp = routeErrorResponse(err, 400)
      return jsonRes({ ok: false, error: errorMessage(err), routines: roster.getRoutines() }, resp.status)
    }
  }
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  if (id === '' || (action !== 'toggle' && action !== 'run' && action !== 'delete')) {
    return jsonRes({ ok: false, errorCode: 'missing_required', error: 'id and action ("toggle" | "run" | "create" | "delete") are required.' }, 400)
  }
  if (action === 'delete') {
    try {
      const removed = await roster.deleteRoutine(id)
      if (!removed) return jsonRes({ ok: false, errorCode: 'routine_not_found', error: `Routine not found: ${id}` }, 404)
      return jsonRes({ ok: true, deletedId: id, routines: roster.getRoutines() })
    } catch (err) {
      return routeErrorResponse(err, 500)
    }
  }
  if (action === 'toggle') {
    if (typeof body.enabled !== 'boolean') {
      return jsonRes({ ok: false, errorCode: 'missing_required', error: 'enabled (boolean) is required for toggle.' }, 400)
    }
    try {
      const updated = await roster.toggleRoutine(id, body.enabled)
      if (updated === undefined) return jsonRes({ ok: false, errorCode: 'routine_not_found', error: `Routine not found: ${id}` }, 404)
      return jsonRes({ ok: true, routine: updated, routines: roster.getRoutines() })
    } catch (err) {
      const resp = routeErrorResponse(err, 500)
      return jsonRes({ ok: false, error: errorMessage(err), routines: roster.getRoutines() }, resp.status)
    }
  }
  try {
    // BUG-114: an inbox routine with nothing to chew on answers with a reason instead of a fanfare.
    const res = await roster.runRoutineNow(id)
    return jsonRes({
      ok: true,
      routine: res.routine,
      ...(res.sessionId !== undefined ? { sessionId: res.sessionId } : {}),
      seatId: res.seatId,
      ...(res.skipped === true ? { skipped: true } : {}),
      ...(res.notice !== undefined ? { notice: res.notice } : {}),
      routines: roster.getRoutines(),
    })
  } catch (err) {
    return routeErrorResponse(err, 500)
  }
}

export async function handleMatter(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, errorCode: 'invalid_json', error: 'Invalid JSON body.' }, 400)
  const shapeErr = checkOptionalFields(body, {
    strings: ['action', 'title', 'brief', 'originSessionId', 'initialSeat', 'initialTaskTitle', 'matterId', 'itemId', 'answer'],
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
      if (title === '' || brief === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'title and brief are required.' }, 400)
      const { matter } = await roster.openMatter({
        title,
        brief,
        originSessionId,
        ...(initialSeat !== undefined ? { initialSeat } : {}),
        ...(initialTaskTitle !== undefined ? { initialTaskTitle } : {}),
      })
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'close-and-archive') {
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'matterId is required.' }, 400)
      const matter = await roster.closeAndArchiveMatter(matterId)
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'reopen') {
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'matterId is required.' }, 400)
      const matter = await roster.reopenMatter(matterId)
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'seen') {
      // BUG-097: viewing a matter thread clears its unread badge (`lastSeenAt`).
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'matterId is required.' }, 400)
      const matter = await host.withBrainWriteLock('matters:all', () => {
        const current = host.getMatterById(matterId)
        if (current === undefined) return undefined
        const now = new Date().toISOString()
        // BUG-185: viewing a matter thread only advances `lastSeenAt` — never overwrite `updatedAt`,
        // which would masquerade as an answer timestamp in `reconcileActiveMatters`.
        return host.commitMatter({ ...current, lastSeenAt: now })
      })
      if (matter === undefined) return jsonRes({ ok: false, errorCode: 'matter_not_found', error: `Matter not found: ${matterId}` }, 404)
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'answer-pending') {
      // BUG-110: resolve one pending decision (or acknowledge the whole list on recommended defaults)
      // straight from the Lobby; the answer is delivered as a real user turn in the matter thread.
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'matterId is required.' }, 400)
      const itemId = typeof body.itemId === 'string' && body.itemId.trim() !== '' ? body.itemId.trim() : undefined
      const answer = typeof body.answer === 'string' && body.answer.trim() !== '' ? body.answer.trim() : undefined
      const matter = await roster.answerMatterPendingItems({
        matterId,
        ...(itemId !== undefined ? { itemId } : {}),
        ...(answer !== undefined ? { answer } : {}),
      })
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    return jsonRes({ ok: false, errorCode: 'invalid_action', error: `Unsupported matter action: ${String(action)}` }, 400)
  } catch (err) {
    return routeErrorResponse(err, 500)
  }
}
