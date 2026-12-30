/**
 * Growth & capability lifecycle HTTP routes (`/api/cabinet.growth`, V6 Slice 2 & 3a).
 *
 * Delegates all state mutations and disk IO to `ctx.cabinetGrowth` (`CabinetGrowthCoordinator`),
 * `src/core`, and `host-fs-gateway.ts` (zero raw fs writes here, Gate 2 compliant).
 *
 * @module dsh-smart-assistant/host/routes/growth-routes
 */
import type { Context } from '@deepseek-ai/cordis'
import { resolvePrimarySeat, SKILL_NAME_RE } from '../../core/roster/index.ts'
import { applySkillProposalOnDisk, createGrowthProposalId, isSafeSkillTargetScope, toGrowthProposalViews } from '../../core/growth/index.ts'
import type { CabinetPresetId, SeatSpec } from '../../core/types.ts'
import type { GrowthRouteSuccessByAction } from '../../shared/cabinet-routes-contract.ts'
import type { CabinetGrowthCoordinator } from '../growth-coordinator.ts'
import type { CabinetHostService } from '../service.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import { readJsonBody, routeErr, typedJsonRes } from './shared.ts'
import { checkOptionalFields } from './request-schema.ts'
import { isInboxDirectory, resolveSafeInboxFile } from './workflow-routes.ts'

/**
 * Strictly parse optional target scope / collection / classification overrides from an HTTP ingest body.
 * Invalid enum spellings return a 400 error instead of silently falling back to defaults.
 */
function parseIngestParams(
  body: Record<string, unknown>,
  defaultScope: 'shared' | 'seat',
):
  | {
    readonly ok: true
    readonly scope: 'shared' | 'seat'
    readonly collectionId?: string
    readonly classification?: 'public' | 'internal' | 'confidential'
  }
  | { readonly ok: false; readonly error: string } {
  let scope: 'shared' | 'seat' = defaultScope
  if (body.scope !== undefined) {
    if (body.scope !== 'shared' && body.scope !== 'seat') {
      return { ok: false, error: 'scope must be "shared" or "seat".' }
    }
    scope = body.scope
  }
  let classification: 'public' | 'internal' | 'confidential' | undefined
  if (body.classification !== undefined) {
    if (body.classification !== 'public' && body.classification !== 'internal' && body.classification !== 'confidential') {
      return { ok: false, error: 'classification must be "public", "internal", or "confidential".' }
    }
    classification = body.classification
  }
  return {
    ok: true,
    scope,
    ...(typeof body.collectionId === 'string' && body.collectionId.trim() !== ''
      ? { collectionId: body.collectionId.trim() }
      : {}),
    ...(classification !== undefined ? { classification } : {}),
  }
}

async function resolveDeliverableSeat(
  host: CabinetHostService,
  growth: CabinetGrowthCoordinator,
  body: Record<string, unknown>,
): Promise<
  | {
    readonly ok: true
    readonly actionUrl: string
    readonly resolved: Extract<Awaited<ReturnType<CabinetGrowthCoordinator['resolveDeliverableCoordinate']>>, { readonly ok: true }>
    readonly seat: SeatSpec
  }
  | { readonly ok: false; readonly response: Response }
> {
  const actionUrl = typeof body.actionUrl === 'string' ? body.actionUrl.trim() : ''
  if (actionUrl === '') return { ok: false, response: routeErr('actionUrl is required.', 400) }
  const resolved = await growth.resolveDeliverableCoordinate(actionUrl)
  if (!resolved.ok) return { ok: false, response: routeErr(resolved.error, 400) }
  const seat = host.getSeatById(resolved.seatId) ?? resolvePrimarySeat(host.getManifest())
  if (seat === undefined) return { ok: false, response: routeErr('No active seat found.', 400) }
  return { ok: true, actionUrl, resolved, seat }
}

/**
 * Runtime-validate optional user `edits` on a growth resolve request (BUG-710). The HTTP body is
 * untrusted input: unknown keys / wrong primitive types must be a 400, not cast through silently.
 */
function parseGrowthEdits(raw: unknown):
  | {
    readonly ok: true
    readonly edits?: {
      readonly title?: string
      readonly description?: string
      readonly body?: string
      readonly classification?: 'public' | 'internal' | 'confidential'
      readonly supersedeOld?: boolean
    }
  }
  | { readonly ok: false; readonly error: string } {
  if (raw === undefined || raw === null) return { ok: true }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'edits must be an object.' }
  const rec = raw as Record<string, unknown>
  const allowed = new Set(['title', 'description', 'body', 'classification', 'supersedeOld'])
  for (const key of Object.keys(rec)) {
    if (!allowed.has(key)) return { ok: false, error: `edits has unknown field "${key}".` }
  }
  for (const key of ['title', 'description', 'body'] as const) {
    if (rec[key] !== undefined && typeof rec[key] !== 'string') {
      return { ok: false, error: `edits.${key} must be a string.` }
    }
  }
  if (rec.classification !== undefined
    && rec.classification !== 'public' && rec.classification !== 'internal' && rec.classification !== 'confidential') {
    return { ok: false, error: 'edits.classification must be "public", "internal", or "confidential".' }
  }
  if (rec.supersedeOld !== undefined && typeof rec.supersedeOld !== 'boolean') {
    return { ok: false, error: 'edits.supersedeOld must be a boolean.' }
  }
  return {
    ok: true,
    edits: {
      ...(typeof rec.title === 'string' ? { title: rec.title } : {}),
      ...(typeof rec.description === 'string' ? { description: rec.description } : {}),
      ...(typeof rec.body === 'string' ? { body: rec.body } : {}),
      ...(rec.classification === 'public' || rec.classification === 'internal' || rec.classification === 'confidential'
        ? { classification: rec.classification }
        : {}),
      ...(typeof rec.supersedeOld === 'boolean' ? { supersedeOld: rec.supersedeOld } : {}),
    },
  }
}

export async function handleGrowth(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
  req: Request,
): Promise<Response> {
  const body = await readJsonBody(req)
  if (body === undefined) return routeErr('Invalid JSON payload.', 400, 'invalid_json')
  const shapeErr = checkOptionalFields(body, {
    strings: [
      'action', 'id', 'decision', 'actionUrl', 'inboxId', 'targetSeatId', 'collectionId',
      'classification', 'scope', 'kind', 'key', 'note', 'query', 'seatId', 'slug', 'title',
      'description', 'body', 'targetScope', 'dir',
    ],
    booleans: ['confirmUntrusted', 'confirmConfidential', 'supersedeOld', 'confirm'],
    objects: ['edits'],
    stringArrays: ['seats', 'tiers'],
  })
  if (shapeErr !== undefined) return shapeErr
  const growth = ctx.get('cabinetGrowth')
  if (growth === undefined) return routeErr('Growth coordinator is not active.', 503, 'session_unavailable')
  const action = typeof body.action === 'string' ? body.action.trim() : ''

  if (action === 'resolve') {
    const id = typeof body.id === 'string' ? body.id.trim() : ''
    const decision = body.decision
    if (id === '' || (decision !== 'confirm' && decision !== 'dismiss' && decision !== 'revert')) {
      return routeErr('Invalid id or decision (expected confirm | dismiss | revert).', 400, 'invalid_action')
    }
    const parsedEdits = parseGrowthEdits(body.edits)
    if (!parsedEdits.ok) return routeErr(parsedEdits.error, 400)
    const edits = parsedEdits.edits
    const confirmFlags = {
      ...(body.confirmUntrusted === true ? { confirmUntrusted: true } : {}),
      ...(body.confirmConfidential === true ? { confirmConfidential: true } : {}),
    }
    const res = await growth.resolveProposal(id, decision, edits, confirmFlags)
    if (!res.ok) return routeErr(res.error, res.statusCode ?? 400, res.errorCode)
    const proposalView = growth.getActiveProposalsView()
    return typedJsonRes<GrowthRouteSuccessByAction['resolve']>({
      ok: true,
      record: toGrowthProposalViews([res.record])[0],
      growthProposals: toGrowthProposalViews(proposalView.proposals),
      growthProposalsError: proposalView.error,
    })
  }

  if (action === 'ingest-deliverable') {
    const parsedParams = parseIngestParams(body, 'seat')
    if (!parsedParams.ok) return routeErr(parsedParams.error, 400, 'invalid_param')
    const picked = await resolveDeliverableSeat(host, growth, body)
    if (!picked.ok) return picked.response
    const { actionUrl, resolved, seat } = picked
    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: resolved.absPath,
      fileName: resolved.fileName,
      sourceKind: 'deliverable',
      sourceRef: actionUrl,
      sourceCoordinate: resolved.absPath,
      callerSeat: seat,
      sessionId: resolved.sessionId,
      scope: parsedParams.scope,
      ...(parsedParams.collectionId !== undefined ? { collectionId: parsedParams.collectionId } : {}),
      ...(parsedParams.classification !== undefined ? { classification: parsedParams.classification } : {}),
      supersedeOld: body.supersedeOld !== false,
      confirm: body.confirm !== false,
      principalInitiated: true,
    })
    if (!res.ok) return routeErr(res.error, res.statusCode ?? 400)
    const proposalView = growth.getActiveProposalsView()
    return typedJsonRes<GrowthRouteSuccessByAction['ingest-deliverable']>({
      ok: true,
      status: res.status,
      proposal: res.proposal,
      growthProposals: toGrowthProposalViews(proposalView.proposals),
      growthProposalsError: proposalView.error,
    })
  }

  if (action === 'distill-deliverable') {
    const picked = await resolveDeliverableSeat(host, growth, body)
    if (!picked.ok) return picked.response
    const { resolved, seat } = picked
    const headings = (resolved.markdown ?? '')
      .split(/\r?\n/u)
      .filter(l => /^#{1,3}\s+/u.test(l.trim()))
      .slice(0, 6)
      .map((h, i) => `${i + 1}. ${h.replace(/^#+\s*/u, '').trim()}`)
    const baseName = resolved.fileName.replace(/\.[^.]+$/u, '')
    const draftBody = headings.length > 0
      ? `# ${baseName}\n\nFollow the verified workflow distilled from "${resolved.fileName}":\n\n${headings.join('\n')}\n\n## Known Failure Modes\n\n- Verify all figures with deterministic tools and mark missing source data explicitly.\n`
      : `# ${baseName}\n\n1. Follow the structure and verification discipline established in "${resolved.fileName}".\n2. Cite exact source lines and mark missing data explicitly.\n`
    const res = await growth.proposeSkill({
      sessionId: resolved.sessionId,
      callerSeat: seat,
      title: /[\u4e00-\u9fff]/u.test(baseName) ? `${baseName} 打法` : `${baseName} Playbook`,
      description: `Apply the reusable workflow distilled from "${resolved.fileName}" when handling similar tasks.`,
      body: draftBody,
      scope: 'seat',
      origin: 'deliverable-distill',
      evidence: [resolved.fileName],
    })
    if (!res.ok) return routeErr(res.error, 400)
    const proposalView = growth.getActiveProposalsView()
    return typedJsonRes<GrowthRouteSuccessByAction['distill-deliverable']>({
      ok: true,
      proposal: toGrowthProposalViews([res.proposal])[0],
      growthProposals: toGrowthProposalViews(proposalView.proposals),
      growthProposalsError: proposalView.error,
    })
  }

  if (action === 'ingest-inbox') {
    const parsedParams = parseIngestParams(body, 'shared')
    if (!parsedParams.ok) return routeErr(parsedParams.error, 400, 'invalid_param')
    const inboxId = typeof body.inboxId === 'string' ? body.inboxId.trim() : ''
    if (inboxId === '' || inboxId.includes('..') || inboxId.startsWith('/')) {
      return routeErr('Inbox path outside workspace boundary.', 403, 'inbox_escaped')
    }
    // BUG-905: reuse `scanInboxNow`, canonical `inboxRoot` containment fence, and the roster-owned
    // `tryClaimInboxArrival` lock.
    roster.scanInboxNow()
    const arrival = roster.findInboxArrival(inboxId)
    if (arrival === undefined) {
      if (!isInboxDirectory(host.deskDir)) {
        return routeErr('Inbox path outside workspace boundary.', 403, 'inbox_escaped')
      }
      return routeErr('Inbox arrival not found.', 404, 'inbox_not_found')
    }
    const fileCanonical = resolveSafeInboxFile(host.deskDir, arrival.relativePath)
    if (fileCanonical === undefined) {
      return routeErr('Inbox file escapes <deskDir>/inbox boundary.', 403, 'inbox_escaped')
    }
    if (arrival.status !== 'new') {
      return routeErr(`Inbox file was already ${arrival.status}; refusing to ingest twice.`, 409, 'inbox_already_handled')
    }
    if (!roster.tryClaimInboxArrival(arrival.relativePath)) {
      return routeErr('Inbox file is already being handled.', 409, 'inbox_already_handled')
    }
    const primary = resolvePrimarySeat(host.getManifest())
    if (primary === undefined) {
      roster.releaseInboxArrival(arrival.relativePath)
      return routeErr('No primary seat found.', 400)
    }
    try {
      const res = await growth.ingestKnowledgeFile({
        sourceAbsPath: fileCanonical,
        fileName: arrival.fileName,
        sourceKind: 'inbox',
        sourceRef: arrival.relativePath,
        sourceCoordinate: arrival.relativePath,
        callerSeat: primary,
        scope: parsedParams.scope,
        ...(typeof body.targetSeatId === 'string' ? { targetSeatId: body.targetSeatId } : {}),
        ...(parsedParams.collectionId !== undefined ? { collectionId: parsedParams.collectionId } : {}),
        ...(parsedParams.classification !== undefined ? { classification: parsedParams.classification } : {}),
        supersedeOld: body.supersedeOld !== false,
        confirm: true,
        principalInitiated: true,
      })
      if (!res.ok) return routeErr(res.error, res.statusCode ?? 400)
      roster.dismissInboxArrival(arrival.id)
      const proposalView = growth.getActiveProposalsView()
      return typedJsonRes<GrowthRouteSuccessByAction['ingest-inbox']>({
        ok: true,
        status: res.status,
        proposal: res.proposal,
        growthProposals: toGrowthProposalViews(proposalView.proposals),
        growthProposalsError: proposalView.error,
        inboxArrivals: roster.getInboxArrivals(),
      })
    } finally {
      roster.releaseInboxArrival(arrival.relativePath)
    }
  }

  if (action === 'feedback') {
    const kind = body.kind === 'skills' || body.kind === 'knowledge' || body.kind === 'memories' ? body.kind : undefined
    const key = typeof body.key === 'string' ? body.key.trim() : ''
    if (kind === undefined || key === '') return routeErr('kind (skills|knowledge|memories) and key are required.', 400)
    const note = typeof body.note === 'string' ? body.note : undefined
    const res = await growth.recordNegativeFeedback(kind, key, note)
    if (res.kind !== 'ok') {
      return routeErr(`growth-telemetry.json is ${res.kind}; refusing to overwrite.`, 409, 'telemetry_corrupt')
    }
    return typedJsonRes<GrowthRouteSuccessByAction['feedback']>({ ok: true, telemetry: res.value })
  }

  if (action === 'kb-search') {
    const query = typeof body.query === 'string' ? body.query.trim() : ''
    const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
    const seat = (seatId !== '' ? host.getSeatById(seatId) : undefined) ?? resolvePrimarySeat(host.getManifest())
    if (seat === undefined) return routeErr('No seat found for knowledge search.', 400)
    const collections = host.resolveSeatKnowledge(seat, true)
    const res = await host.knowledgeIndex.search({
      query,
      collections,
      ...(typeof body.collectionId === 'string' && body.collectionId.trim() !== '' ? { collectionId: body.collectionId.trim() } : {}),
      limit: 20,
    })
    return typedJsonRes<GrowthRouteSuccessByAction['kb-search']>({
      ok: true,
      backend: res.backend,
      indexedFiles: res.indexedFiles,
      hits: res.hits,
      gaps: growth.getKnowledgeGaps(seat),
    })
  }

  if (action === 'list-skills') {
    return typedJsonRes<GrowthRouteSuccessByAction['list-skills']>({
      ok: true,
      skills: growth.listCabinetSkills(),
      telemetry: growth.getTelemetry(),
    })
  }

  if (action === 'save-skill') {
    const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const description = typeof body.description === 'string' ? body.description.trim() : ''
    const skillBody = typeof body.body === 'string' ? body.body.trim() : ''
    const targetScope = typeof body.targetScope === 'string' && body.targetScope.trim() !== '' ? body.targetScope.trim() : 'shared'
    let targetSeats: string[] | undefined
    if (body.seats !== undefined) {
      if (!Array.isArray(body.seats) || !body.seats.every((s): s is string => typeof s === 'string')) {
        return routeErr('seats must be an array of valid seat IDs.', 400)
      }
      const trimmedSeats = body.seats.map(s => s.trim())
      if (!trimmedSeats.every(s => isSafeSkillTargetScope(s) && s !== 'shared')) {
        return routeErr('Invalid seat ID in seats (must match safe lowercase identifier without newlines or metacharacters).', 400)
      }
      targetSeats = trimmedSeats
    }
    const validTiers = new Set<CabinetPresetId>(['cabinet-general', 'cabinet-external', 'cabinet-sealed'])
    let targetTiers: CabinetPresetId[] | undefined
    if (body.tiers !== undefined) {
      if (!Array.isArray(body.tiers) || !body.tiers.every((t): t is CabinetPresetId => typeof t === 'string' && validTiers.has(t as CabinetPresetId))) {
        return routeErr('tiers must be an array of valid cabinet preset IDs.', 400)
      }
      targetTiers = [...body.tiers]
    }
    if (slug === '' || description === '' || skillBody === '') {
      return routeErr('slug, description, and body are required.', 400)
    }
    if (!SKILL_NAME_RE.test(slug)) {
      return routeErr(`Invalid skill slug "${slug}". Expected ASCII kebab-case.`, 400)
    }
    if (!isSafeSkillTargetScope(targetScope) || (targetScope !== 'shared' && host.getSeatById(targetScope) === undefined)) {
      return routeErr(`Invalid skill targetScope "${targetScope}".`, 400)
    }
    const res = await host.writeQueue.run('brain:all', () =>
      applySkillProposalOnDisk(host.dataDir, {
        id: createGrowthProposalId(`edit:${slug}`),
        kind: 'skill',
        origin: 'user-explicit',
        status: 'pending',
        createdAt: new Date().toISOString(),
        targetScope,
        title: title || slug,
        summary: description.slice(0, 120),
        untrustedContext: false,
        skillSlug: slug,
        skillDescription: description,
        skillBody,
        ...(targetTiers !== undefined ? { targetTiers } : {}),
        ...(targetSeats !== undefined ? { targetSeats } : {}),
      }),
    )
    if (!res.ok) return routeErr(res.reason, 400)
    host.invalidateSkillCatalog(targetScope === 'shared' ? undefined : targetScope)
    return typedJsonRes<GrowthRouteSuccessByAction['save-skill']>({ ok: true, skill: res.record, skills: growth.listCabinetSkills() })
  }

  if (action === 'toggle-golden') {
    const dir = typeof body.dir === 'string' ? body.dir.trim() : ''
    const title = typeof body.title === 'string' ? body.title.trim() : dir
    const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : undefined
    if (dir === '') return routeErr('dir is required.', 400)
    const res = await growth.toggleGolden(dir, title, seatId)
    if (res.kind !== 'ok') {
      return routeErr(`growth-telemetry.json is ${res.kind}; refusing to overwrite.`, 409, 'telemetry_corrupt')
    }
    return typedJsonRes<GrowthRouteSuccessByAction['toggle-golden']>({ ok: true, marked: res.value.marked, telemetry: res.value.store })
  }

  if (action === 'export-skills') {
    return typedJsonRes<GrowthRouteSuccessByAction['export-skills']>({ ok: true, markdown: growth.exportDesensitizedSkills() })
  }

  return routeErr(`Unsupported growth action: "${action}".`, 400)
}
