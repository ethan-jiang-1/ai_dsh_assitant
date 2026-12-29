/**
 * Thin HTTP glue for seat CRUD/rotation/direct-open and desk relocation routes
 * (`/api/cabinet.seat`, `/api/cabinet.seat-direct`, `/api/cabinet.desk`).
 *
 * State snapshot projection lives in `./state-route.ts`; transactional seat policy,
 * artifact staging, and rollback live in `../seat-lifecycle.ts`.
 *
 * @module dsh-smart-assistant/host/routes/state-and-seat
 */
import type { Context } from '@deepseek-ai/cordis'
import { RevisionConflictError, validateDeskDir } from '../../core/roster/index.ts'
import type {
  DeskRelocateSuccessResponse,
  DeskValidateResponse,
  SeatDirectSuccessResponse,
  SeatRouteSuccessByAction,
} from '../../shared/cabinet-routes-contract.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import type { CabinetHostService } from '../service.ts'
import { checkOptionalFields } from './request-schema.ts'
import { errorMessage, readJsonBody, routeErr, routeErrorResponse, typedJsonRes } from './shared.ts'

export async function handlePostSeat(
  _ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
  request: Request,
): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('Invalid JSON body.', 400, 'invalid_json')
  const seatShapeErr = checkOptionalFields(body, {
    strings: ['action', 'seatId', 'sourceSeatId', 'id', 'displayName', 'roleSummary', 'badge', 'color', 'preset', 'clearance'],
    booleans: ['canDispatch', 'autoConnectPrimary'],
    stringArrays: ['canConsult', 'skills'],
  })
  if (seatShapeErr !== undefined) return seatShapeErr
  const action = body.action
  let expectedRevision: number | undefined
  if ('expectedRevision' in body && body.expectedRevision !== undefined) {
    if (typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 0) {
      return routeErr('expectedRevision must be a non-negative integer.', 400, 'invalid_expected_revision')
    }
    expectedRevision = body.expectedRevision
  }

  try {
    if (action === 'rotate') {
      const manifest = host.getManifest()
      if (expectedRevision !== undefined && expectedRevision !== manifest.revision) {
        return routeErr(
          `Cabinet manifest revision mismatch: expected ${expectedRevision}, current ${manifest.revision}.`,
          409,
          'revision_conflict',
        )
      }
      const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
      if (seatId === '') return routeErr('seatId is required.', 400, 'missing_required')
      const outcome = await roster.rotateSeat(seatId)
      return typedJsonRes<SeatRouteSuccessByAction['rotate']>({ ok: true, outcome, manifest: host.getManifest() })
    }

    if (action === 'clone') {
      const result = await roster.cloneSeat({
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        sourceSeatId: typeof body.sourceSeatId === 'string' ? body.sourceSeatId : '',
        id: typeof body.id === 'string' ? body.id : '',
        displayName: typeof body.displayName === 'string' ? body.displayName : '',
        ...(typeof body.roleSummary === 'string' ? { roleSummary: body.roleSummary } : {}),
        ...(typeof body.badge === 'string' ? { badge: body.badge } : {}),
        ...(typeof body.color === 'string' ? { color: body.color } : {}),
        ...(typeof body.autoConnectPrimary === 'boolean' ? { autoConnectPrimary: body.autoConnectPrimary } : {}),
        ...('routing' in body ? { routing: body.routing } : {}),
      })
      return typedJsonRes<SeatRouteSuccessByAction['clone']>({ ok: true, ...result })
    }

    if (action === 'create') {
      const result = await roster.createSeat({
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        id: typeof body.id === 'string' ? body.id : '',
        displayName: typeof body.displayName === 'string' ? body.displayName : '',
        ...(typeof body.roleSummary === 'string' ? { roleSummary: body.roleSummary } : {}),
        preset: body.preset,
        clearance: body.clearance,
        ...(typeof body.canDispatch === 'boolean' ? { canDispatch: body.canDispatch } : {}),
        ...(Array.isArray(body.canConsult) ? { canConsult: body.canConsult.filter((v): v is string => typeof v === 'string') } : {}),
        ...(Array.isArray(body.skills) ? { skills: body.skills.filter((v): v is string => typeof v === 'string') } : {}),
        ...(typeof body.badge === 'string' ? { badge: body.badge } : {}),
        ...(typeof body.color === 'string' ? { color: body.color } : {}),
        ...(typeof body.autoConnectPrimary === 'boolean' ? { autoConnectPrimary: body.autoConnectPrimary } : {}),
        ...(body.authorizedDirs !== undefined ? { authorizedDirs: body.authorizedDirs } : {}),
        ...(body.capabilities !== undefined ? { capabilities: body.capabilities } : {}),
        ...(body.knowledge !== undefined ? { knowledge: body.knowledge } : {}),
        ...('routing' in body ? { routing: body.routing } : {}),
      })
      return typedJsonRes<SeatRouteSuccessByAction['create']>({ ok: true, ...result })
    }

    if (action === 'toggle-disabled') {
      const result = await roster.toggleSeatDisabled({
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        seatId: typeof body.seatId === 'string' ? body.seatId : '',
      })
      return typedJsonRes<SeatRouteSuccessByAction['toggle-disabled']>({ ok: true, ...result })
    }

    if (action === 'update') {
      const result = await roster.updateSeat({
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
        seatId: typeof body.seatId === 'string' ? body.seatId : '',
        ...(typeof body.displayName === 'string' ? { displayName: body.displayName } : {}),
        ...(typeof body.roleSummary === 'string' ? { roleSummary: body.roleSummary } : {}),
        ...(body.preset !== undefined ? { preset: body.preset } : {}),
        ...(body.clearance !== undefined ? { clearance: body.clearance } : {}),
        ...(typeof body.canDispatch === 'boolean' ? { canDispatch: body.canDispatch } : {}),
        ...(Array.isArray(body.canConsult) ? { canConsult: body.canConsult.filter((v): v is string => typeof v === 'string') } : {}),
        ...(Array.isArray(body.skills) ? { skills: body.skills.filter((v): v is string => typeof v === 'string') } : {}),
        ...(typeof body.color === 'string' ? { color: body.color } : {}),
        ...('badge' in body ? { hasBadge: true, badge: body.badge } : {}),
        ...('routing' in body ? { hasRouting: true, routing: body.routing } : {}),
        ...('capabilities' in body ? { hasCapabilities: true, capabilities: body.capabilities } : {}),
        ...('knowledge' in body ? { hasKnowledge: true, knowledge: body.knowledge } : {}),
        ...(body.authorizedDirs !== undefined ? { authorizedDirs: body.authorizedDirs } : {}),
      })
      return typedJsonRes<SeatRouteSuccessByAction['update']>({ ok: true, ...result })
    }

    return routeErr(`Unsupported seat action: ${String(action)}`, 400)
  } catch (error) {
    if (error instanceof RevisionConflictError) {
      return routeErr(error.message, 409, 'revision_conflict')
    }
    const msg = errorMessage(error)
    return routeErrorResponse(error, /corrupt cabinet\.yaml|EACCES|EPERM/iu.test(msg) ? 500 : 409)
  }
}

export async function handlePostDesk(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('Invalid JSON body.', 400, 'invalid_json')
  const deskShapeErr = checkOptionalFields(body, { strings: ['action', 'deskDir'] })
  if (deskShapeErr !== undefined) return deskShapeErr
  const target = typeof body.deskDir === 'string' ? body.deskDir.trim() : ''
  if (target === '') return routeErr('deskDir is required.', 400)
  const validation = validateDeskDir(target, {
    dshHome: host.dshHome,
    userHome: host.userHome,
    packageDir: host.packageDir,
    // BUG-161: without the live `<cabinetHome>` a custom data root stayed unprotected, so the
    // confidential vault could be adopted as the desk and read through `/api/cabinet.source`.
    dataDir: host.dataDir,
  })
  if (body.action === 'validate') {
    return typedJsonRes<DeskValidateResponse>(validation)
  }
  if (body.action === 'relocate') {
    if (!validation.ok) {
      return routeErr(
        validation.error,
        422,
        validation.errorCode,
        {
          ...(validation.errorCode === 'forbidden_root' ? { forbiddenReason: validation.forbiddenReason } : {}),
          warnings: validation.warnings,
        },
      )
    }
    const current = validateDeskDir(host.deskDir, {
      dshHome: host.dshHome, userHome: host.userHome, packageDir: host.packageDir, dataDir: host.dataDir,
    })
    if (current.ok && current.canonicalPath === validation.canonicalPath) {
      return typedJsonRes<DeskRelocateSuccessResponse>({
        ok: true,
        noop: true,
        deskDir: host.deskDir,
        message: '工作台已经是该目录，未做任何搬移。',
        outcomes: [],
        manifest: host.getManifest(),
      })
    }
    try {
      const outcomes = await roster.relocateDeskDir(validation.canonicalPath)
      const migration = roster.getLastDeskMigration()
      return typedJsonRes<DeskRelocateSuccessResponse>({
        ok: true,
        deskDir: host.deskDir,
        warnings: validation.warnings,
        warningCodes: validation.warningCodes,
        ...(migration !== undefined ? { migration } : {}),
        outcomes,
        manifest: host.getManifest(),
      })
    } catch (error) {
      return routeErrorResponse(error, 500)
    }
  }
  return routeErr(`Unsupported desk action: ${String(body.action)}`, 400)
}

export async function handleSeatDirect(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('seatId is required.', 400)
  const directShapeErr = checkOptionalFields(body, { strings: ['seatId'] })
  if (directShapeErr !== undefined) return directShapeErr
  const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
  if (seatId === '') return routeErr('seatId is required.', 400)
  const seat = host.getSeatById(seatId)
  if (seat === undefined || seat.disabled === true) {
    return routeErr(`Unknown or disabled seat: ${seatId}`, 404)
  }
  try {
    const sessionId = await roster.ensureSeatSession(seatId)
    return typedJsonRes<SeatDirectSuccessResponse>({ ok: true, seatId, sessionId, manifest: host.getManifest() })
  } catch (err) {
    return routeErrorResponse(err, 500)
  }
}
