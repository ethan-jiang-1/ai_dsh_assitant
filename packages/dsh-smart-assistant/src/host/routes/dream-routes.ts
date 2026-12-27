/**
 * Authenticated Host HTTP route for DREAM background memory & skill consolidation
 * (`/api/cabinet.dream`).
 *
 * @module dsh-smart-assistant/host/routes/dream-routes
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CabinetHostService } from '../service.ts'
import { jsonRes, readJsonBody, selectMemoryProposalView } from './shared.ts'
import { checkOptionalFields } from './request-schema.ts'

export async function handleDream(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const facade = ctx.get('cabinetMemoryWrites')
    const dream = ctx.get('cabinetDream')
    if (facade === undefined || dream === undefined) {
      return jsonRes({ ok: false, errorCode: 'dream_unavailable', error: 'DREAM service is unavailable.' }, 503)
    }
    await facade.whenReady()
    return jsonRes({ ok: true, ...dream.getDetailsView() })
  }

  const body = await readJsonBody(request)
  if (body === undefined) {
    return jsonRes({ ok: false, errorCode: 'missing_required', error: 'action is required.' }, 400)
  }
  const shapeErr = checkOptionalFields(body, {
    strings: ['action', 'reason', 'runId', 'opId', 'resolution'],
    booleans: ['force'],
  })
  if (shapeErr !== undefined) return shapeErr
  if (typeof body.action !== 'string') {
    return jsonRes({ ok: false, errorCode: 'missing_required', error: 'action is required.' }, 400)
  }

  const facade = ctx.get('cabinetMemoryWrites')
  const dream = ctx.get('cabinetDream')
  if (facade === undefined || dream === undefined) {
    return jsonRes({ ok: false, errorCode: 'dream_unavailable', error: 'DREAM service is unavailable.' }, 503)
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
      const { runPromise: _dropPromise, ...rest } = outcome
      const statusCode = outcome.ok ? 200 : (outcome.errorCode === 'INDEX_CORRUPT' ? 409 : 500)
      return jsonRes({ ...rest, status: dream.getStatusSummary() }, statusCode)
    }

    case 'cancel': {
      const res = await dream.cancelQueued()
      return jsonRes({ ...res, status: dream.getStatusSummary(), details: dream.getDetailsView() })
    }

    case 'dismiss-run': {
      const runId = typeof body.runId === 'string' ? body.runId.trim() : ''
      if (runId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'runId is required.' }, 400)
      const res = await dream.dismissRunProposals(runId)
      const propView = selectMemoryProposalView(host.dataDir)
      return jsonRes({
        ...res,
        status: dream.getStatusSummary(),
        details: dream.getDetailsView(),
        memoryProposals: propView.memoryProposals,
        memoryProposalsError: propView.memoryProposalsError,
      })
    }

    case 'revert-run': {
      const runId = typeof body.runId === 'string' ? body.runId.trim() : ''
      if (runId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'runId is required.' }, 400)
      const res = await dream.revertRunApplies(runId)
      const propView = selectMemoryProposalView(host.dataDir)
      return jsonRes(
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
        return jsonRes({
          ok: false,
          errorCode: 'missing_required',
          error: 'opId and resolution (resolved_keep_current | resolved_reapplied | resolved_force_reverted) are required.',
        }, 400)
      }
      const res = await facade.resolveNeedsAttention(opId, resolution)
      if (!res.ok) return jsonRes({ ok: false, error: res.error }, res.status)
      return jsonRes({
        ok: true,
        record: res.record,
        status: dream.getStatusSummary(),
        details: dream.getDetailsView(),
      })
    }

    case 'rebuild-index': {
      const res = await facade.rebuildStateIndex()
      return jsonRes({
        ...res,
        status: dream.getStatusSummary(),
        details: dream.getDetailsView(),
      })
    }

    default:
      return jsonRes({
        ok: false,
        errorCode: 'invalid_action',
        error: `Unsupported DREAM action: ${body.action}`,
      }, 400)
  }
}
