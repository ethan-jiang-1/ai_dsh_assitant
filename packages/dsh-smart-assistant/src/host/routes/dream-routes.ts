/**
 * Authenticated Host HTTP route for DREAM background memory & skill consolidation
 * (`/api/cabinet.dream`).
 *
 * @module dsh-smart-assistant/host/routes/dream-routes
 */
import type { Context } from '@deepseek-ai/cordis'
import type {
  DreamGetSuccessResponse,
  DreamPostResponseByAction,
} from '../../shared/cabinet-routes-contract.ts'
import type { CabinetHostService } from '../service.ts'
import { readJsonBody, routeErr, selectMemoryProposalView, typedJsonRes } from './shared.ts'
import { checkOptionalFields } from './request-schema.ts'

export async function handleDream(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const facade = ctx.get('cabinetMemoryWrites')
    const dream = ctx.get('cabinetDream')
    if (facade === undefined || dream === undefined) {
      return routeErr('DREAM service is unavailable.', 503, 'dream_unavailable')
    }
    await facade.whenReady()
    return typedJsonRes<DreamGetSuccessResponse>({ ok: true, ...dream.getDetailsView() })
  }

  const body = await readJsonBody(request)
  if (body === undefined) {
    return routeErr('action is required.', 400, 'missing_required')
  }
  const shapeErr = checkOptionalFields(body, {
    strings: ['action', 'reason', 'runId', 'opId', 'resolution'],
    booleans: ['force'],
  })
  if (shapeErr !== undefined) return shapeErr
  if (typeof body.action !== 'string') {
    return routeErr('action is required.', 400, 'missing_required')
  }

  const facade = ctx.get('cabinetMemoryWrites')
  const dream = ctx.get('cabinetDream')
  if (facade === undefined || dream === undefined) {
    return routeErr('DREAM service is unavailable.', 503, 'dream_unavailable')
  }
  await facade.whenReady()

  switch (body.action) {
    case 'run': {
      const force = body.force === true
      const reason = typeof body.reason === 'string' && body.reason.trim() !== '' ? body.reason.trim() : undefined
      const outcome = await dream.requestDream('manual', {
        force,
        ...(reason !== undefined ? { reason } : {}),
      })
      if (!outcome.ok) {
        const statusCode = outcome.errorCode === 'INDEX_CORRUPT' ? 409 : 500
        return routeErr(outcome.error, statusCode, outcome.errorCode, { status: dream.getStatusSummary() })
      }
      const { runPromise: _dropPromise, ...rest } = outcome
      return typedJsonRes<DreamPostResponseByAction['run']>({ ...rest, status: dream.getStatusSummary() })
    }

    case 'cancel': {
      const res = await dream.cancelQueued()
      return typedJsonRes<DreamPostResponseByAction['cancel']>({ ...res, status: dream.getStatusSummary(), details: dream.getDetailsView() })
    }

    case 'dismiss-run': {
      const runId = typeof body.runId === 'string' ? body.runId.trim() : ''
      if (runId === '') return routeErr('runId is required.', 400, 'missing_required')
      const res = await dream.dismissRunProposals(runId)
      const propView = selectMemoryProposalView(host.dataDir)
      return typedJsonRes<DreamPostResponseByAction['dismiss-run']>({
        ...res,
        status: dream.getStatusSummary(),
        details: dream.getDetailsView(),
        memoryProposals: propView.memoryProposals,
        memoryProposalsError: propView.memoryProposalsError,
      })
    }

    case 'revert-run': {
      const runId = typeof body.runId === 'string' ? body.runId.trim() : ''
      if (runId === '') return routeErr('runId is required.', 400, 'missing_required')
      const res = await dream.revertRunApplies(runId)
      const propView = selectMemoryProposalView(host.dataDir)
      return typedJsonRes<DreamPostResponseByAction['revert-run']>(
        {
          ...res,
          status: dream.getStatusSummary(),
          details: dream.getDetailsView(),
          memoryProposals: propView.memoryProposals,
          memoryProposalsError: propView.memoryProposalsError,
        },
        res.ok ? 200 : 409,
      )
    }

    case 'resolve-attention': {
      const opId = typeof body.opId === 'string' ? body.opId.trim() : ''
      const resolution = body.resolution
      if (opId === '' || (resolution !== 'resolved_keep_current' && resolution !== 'resolved_reapplied'
        && resolution !== 'resolved_force_reverted')) {
        return routeErr(
          'opId and resolution (resolved_keep_current | resolved_reapplied | resolved_force_reverted) are required.',
          400,
          'missing_required',
        )
      }
      const res = await facade.resolveNeedsAttention(opId, resolution)
      if (!res.ok) return routeErr(res.error, res.status)
      return typedJsonRes<DreamPostResponseByAction['resolve-attention']>({
        ok: true,
        record: res.record,
        status: dream.getStatusSummary(),
        details: dream.getDetailsView(),
      })
    }

    case 'rebuild-index': {
      const res = await facade.rebuildStateIndex()
      return typedJsonRes<DreamPostResponseByAction['rebuild-index']>({
        ...res,
        status: dream.getStatusSummary(),
        details: dream.getDetailsView(),
      })
    }

    default:
      return routeErr(`Unsupported DREAM action: ${body.action}`, 400, 'invalid_action')
  }
}
