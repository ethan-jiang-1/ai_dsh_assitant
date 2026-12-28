/**
 * Cabinet state snapshot, seat CRUD/rotation/direct-open, and desk relocation routes
 * (`/api/cabinet.state`, `/api/cabinet.seat`, `/api/cabinet.seat-direct`, `/api/cabinet.desk`).
 *
 * @module dsh-smart-assistant/host/routes/state-and-seat
 */
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import { listAllSchedules, scheduleTargetSessionId } from '../schedule-helpers.ts'
import {
  HOST_OWN_TOOLS,
  KNOWLEDGE_CLASSIFICATIONS,
  KNOWLEDGE_TRUST_LEVELS,
  RevisionConflictError,
  SEAT_ID_RE,
  SEAT_MANIFEST_FILE,
  asRelativePath,
  cloneSeatSafe,
  computeMemoryPromptBudget,
  describeFailure,
  effectiveCapabilityRotationSignature,
  expandHomePrefix,
  isForbiddenAuthorizedDir,
  loadConflicts,
  loadMatters,
  openExistingBoundaryOrAbsent,
  readIfcAuditEntries,
  resolveCanonicalSync,
  resolveEffectiveCapabilities,
  resolvePrimarySeat,
  restrictableNativeToolsForPreset,
  serializeSeatYaml,
  toGrowthProposalViews,
  validateCabinetManifest,
  validateDeskDir,
  validateSeatCapabilities,
  validateSeatKnowledge,
  writeSeatYaml,
  type AuthorizedDir,
  type CabinetManifest,
  type CabinetPresetId,
  type ClearanceLevel,
  type KnowledgeClassification,
  type KnowledgeCollectionSpec,
  type KnowledgeTrust,
  type MemoryConflict,
  type SeatCapabilitiesSpec,
  type SeatRoutingContract,
  type SeatSpec,
} from '../../core/index.ts'
import type { CabinetStateWireShape } from '../../shared/cabinet-api.ts'
import {
  checkOptionalFields,
  invalidRequest,
  optString,
  optStringArray,
  type ValidationResult,
} from './request-schema.ts'
import {
  rollbackSeatArtifactsOnDisk,
  stageSeatArtifacts,
  type SeatArtifactSnapshot,
} from '../host-fs-gateway.ts'
import { cabinetLogger } from '../observability.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import type { CabinetHostService } from '../service.ts'
import { listDeliverableBundles } from './deliverable-routes.ts'
import {
  errorMessage,
  jsonRes,
  openBrainBoundary,
  readBrainFile,
  readJsonBody,
  routeErrorResponse,
  selectMemoryProposalView,
} from './shared.ts'

const PRESETS = new Set<CabinetPresetId>(['cabinet-general', 'cabinet-external', 'cabinet-sealed'])
const CLEARANCES = new Set<ClearanceLevel>(['internal', 'confidential'])

/**
 * Validate and canonicalize the API-supplied `authorizedDirs` with the same boundaries the loader
 * applies (symlinks are judged by their real target; BUG-686).
 *
 * @param raw - Request body `authorizedDirs` value.
 * @param boundaries - Host identity boundaries.
 * @returns Parsed entries, or undefined when any entry is invalid or forbidden.
 */
export function parseAuthorizedDirs(
  raw: unknown,
  boundaries: { readonly userHome: string; readonly dshHome: string; readonly dataDir: string },
): readonly AuthorizedDir[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: AuthorizedDir[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
    const rec = item as Record<string, unknown>
    if (typeof rec.path !== 'string' || rec.path.trim() === '') return undefined
    if (rec.mode !== 'read' && rec.mode !== 'read-write') return undefined
    const expanded = expandHomePrefix(rec.path.trim(), boundaries.userHome)
    // BUG-163 & BUG-360: reject relative paths and sensitive/cabinet-root directories.
    if (!isAbsolute(expanded)) return undefined
    // BUG-686: canonicalize like the loader does — lexical `resolve()` missed symlinks that
    // realpath into $HOME/<dshHome>, which then auto-approved writes and bricked the next boot.
    const resolvedPath = resolveCanonicalSync(expanded, boundaries.userHome)
    if (isForbiddenAuthorizedDir(resolvedPath, boundaries) !== undefined) return undefined
    let classification: KnowledgeClassification | undefined
    if (rec.classification !== undefined) {
      if (!KNOWLEDGE_CLASSIFICATIONS.includes(rec.classification as KnowledgeClassification)) return undefined
      classification = rec.classification as KnowledgeClassification
    }
    let trust: KnowledgeTrust | undefined
    if (rec.trust !== undefined) {
      if (!KNOWLEDGE_TRUST_LEVELS.includes(rec.trust as KnowledgeTrust)) return undefined
      trust = rec.trust as KnowledgeTrust
    }
    out.push({
      path: resolvedPath,
      mode: rec.mode,
      ...(classification !== undefined ? { classification } : {}),
      ...(trust !== undefined ? { trust } : {}),
    })
  }
  return out
}

function parseRoutingContract(raw: unknown): ValidationResult<SeatRoutingContract | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, response: invalidRequest('routing must be an object or null.') }
  }
  const rec = raw as Record<string, unknown>
  const whenRes = optString(rec, 'whenToConsult')
  if (!whenRes.ok) return whenRes
  const cannotRes = optString(rec, 'cannotHandle')
  if (!cannotRes.ok) return cannotRes
  const outputsRes = optStringArray(rec, 'typicalOutputs')
  if (!outputsRes.ok) return outputsRes
  const whenToConsult = whenRes.value !== undefined && whenRes.value.trim() !== '' ? whenRes.value.trim() : undefined
  const cannotHandle = cannotRes.value !== undefined && cannotRes.value.trim() !== '' ? cannotRes.value.trim() : undefined
  const typicalOutputs = outputsRes.value
    ?.map(v => v.trim())
    .filter(v => v !== '')
  if (whenToConsult === undefined && cannotHandle === undefined && (typicalOutputs === undefined || typicalOutputs.length === 0)) {
    return { ok: true, value: undefined }
  }
  return {
    ok: true,
    value: {
      ...(whenToConsult !== undefined ? { whenToConsult } : {}),
      ...(cannotHandle !== undefined ? { cannotHandle } : {}),
      ...(typicalOutputs !== undefined && typicalOutputs.length > 0 ? { typicalOutputs } : {}),
    },
  }
}

/**
 * Shared busy-seat gate for every seat mutation that would disrupt active work.
 * One owner for the 409 contract keeps toggle-disabled / update / rotate consistent.
 */
function seatBusyConflict(
  roster: CabinetRosterService,
  seatId: string,
  displayName: string,
  action: string,
): Response | undefined {
  const busy = roster.isSeatBusy(seatId)
  if (!busy.busy) return undefined
  return jsonRes({
    ok: false,
    errorCode: 'seat_busy',
    error: `席位「${displayName}」正在执行任务或等待审批，请完成后再${action}。`,
  }, 409)
}

/** Connect a newly created/cloned specialist seat to the primary coordinator's `canConsult` when pack org policy enables it. */
function connectSeatToPrimaryIfEnabled(
  host: CabinetHostService,
  seats: readonly SeatSpec[],
  newSeatId: string,
  explicitOptOut: boolean,
): { readonly seats: readonly SeatSpec[]; readonly updatedPrimary?: SeatSpec } {
  if (explicitOptOut) return { seats }
  const org = host.getPackOrganization()
  if (!org.autoConnectNewSeatsToPrimary) return { seats }
  const primary = resolvePrimarySeat({ schemaVersion: 1, revision: 0, seats })
  if (
    primary === undefined
    || primary.id === newSeatId
    || primary.disabled === true
    || !primary.canDispatch
    || primary.canConsult.includes(newSeatId)
  ) {
    return { seats }
  }
  const updatedPrimary: SeatSpec = { ...primary, canConsult: [...primary.canConsult, newSeatId] }
  return {
    seats: seats.map(s => (s.id === primary.id ? updatedPrimary : s)),
    updatedPrimary,
  }
}

function syncSeatYamlIfTracked(dataDir: string, seat: SeatSpec, forceCreate = false): void {
  if (!forceCreate) {
    const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
    if (opened.kind === 'absent') return
    if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? 'cabinet data directory unavailable')
    const rel = asRelativePath(`advisors/${seat.id}/${SEAT_MANIFEST_FILE}`)
    if (rel.kind !== 'ok') throw new Error(rel.reason)
    const tracked = opened.value.resolveRegularFile(rel.value)
    if (tracked.kind === 'absent') return
    if (tracked.kind !== 'ok') throw new Error(describeFailure(tracked) ?? `cannot inspect ${rel.value}`)
  }
  writeSeatYaml(dataDir, seat)
}

function sliceBadge(raw: string, maxGraphemes = 4): string {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  if (typeof Intl.Segmenter === 'function') {
    const segs: string[] = []
    for (const s of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)) {
      segs.push(s.segment)
      if (segs.length >= maxGraphemes) break
    }
    return segs.join('')
  }
  return Array.from(trimmed).slice(0, maxGraphemes).join('')
}

/**
 * BUG-148: refuse a seat mutation before it touches disk. `saveCabinetManifest` already validates,
 * but it runs AFTER `advisors/<id>/{SOUL,MEMORY}.md` were written — an invalid color or an
 * `(cabinet-external, confidential)` tier used to leave an orphan advisor directory behind.
 */
function clampCapabilitiesForPreset(
  caps: SeatCapabilitiesSpec | undefined,
  preset: CabinetPresetId,
): SeatCapabilitiesSpec | undefined {
  if (caps === undefined) return undefined
  let nextTools = caps.tools
  if (nextTools !== undefined) {
    const allowedNative = restrictableNativeToolsForPreset(preset)
    const filteredDisable = nextTools.disableNativeTools?.filter(name => allowedNative.has(name))
    const cleaned = {
      ...(nextTools.fsMode !== undefined ? { fsMode: nextTools.fsMode } : {}),
      ...(nextTools.calc !== undefined && (preset !== 'cabinet-external' || !nextTools.calc)
        ? { calc: nextTools.calc }
        : {}),
      ...(nextTools.sessionRecall !== undefined && (preset === 'cabinet-general' || !nextTools.sessionRecall)
        ? { sessionRecall: nextTools.sessionRecall }
        : {}),
      ...(filteredDisable !== undefined && filteredDisable.length > 0
        ? { disableNativeTools: [...filteredDisable] }
        : {}),
    }
    nextTools = Object.keys(cleaned).length > 0 ? cleaned : undefined
  }
  const out: SeatCapabilitiesSpec = {
    ...(nextTools !== undefined ? { tools: nextTools } : {}),
    ...(caps.skills !== undefined ? { skills: caps.skills } : {}),
    ...(caps.modelProfile !== undefined ? { modelProfile: caps.modelProfile } : {}),
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function seatCandidateRejection(candidate: unknown): string | undefined {
  const validated = validateCabinetManifest(candidate)
  if (validated.kind === 'ok') return undefined
  return `refusing to write invalid cabinet.yaml: ${validated.kind === 'corrupt' ? validated.reason : validated.kind}`
}

function rollbackSeatArtifacts(ctx: Context, host: CabinetHostService, seatId: string, snapshot: SeatArtifactSnapshot): void {
  try {
    rollbackSeatArtifactsOnDisk(host.dataDir, snapshot)
  } catch (err) {
    cabinetLogger(ctx, 'routes').error(`seat artifact rollback failed for seat=${seatId}: ${errorMessage(err)}`)
  }
}

async function commitNewSeatWithArtifacts(params: {
  readonly ctx: Context
  readonly host: CabinetHostService
  readonly roster: CabinetRosterService
  readonly manifest: CabinetManifest
  readonly newSeat: SeatSpec
  readonly autoConnectPrimary: boolean
  readonly stagedFiles: Readonly<Record<string, string>>
  readonly postSyncEffort: boolean
}): Promise<Response> {
  const { ctx, host, roster, manifest, newSeat, autoConnectPrimary, stagedFiles, postSyncEffort } = params
  const connected = connectSeatToPrimaryIfEnabled(host, [...manifest.seats, newSeat], newSeat.id, !autoConnectPrimary)
  const candidate = { ...manifest, seats: connected.seats }
  const rejection = seatCandidateRejection(candidate)
  if (rejection !== undefined) return jsonRes({ ok: false, error: rejection }, 400)
  let snapshot: SeatArtifactSnapshot
  try {
    snapshot = stageSeatArtifacts(host.dataDir, newSeat.id, stagedFiles)
  } catch (err) {
    return jsonRes({ ok: false, error: errorMessage(err) }, 500)
  }
  try {
    host.commitManifest(candidate, manifest.revision)
  } catch (err) {
    rollbackSeatArtifacts(ctx, host, newSeat.id, snapshot)
    if (err instanceof RevisionConflictError) throw err
    return jsonRes({ ok: false, error: errorMessage(err) }, 500)
  }
  if (connected.updatedPrimary !== undefined) {
    syncSeatYamlIfTracked(host.dataDir, connected.updatedPrimary)
  }
  host.refreshSeatSnapshot(undefined, `Added advisor seat "${newSeat.displayName}" (${newSeat.id})`)
  await roster.reconcileSeats()
  if (postSyncEffort) {
    roster.syncDispatchTools()
    await roster.syncSeatEffort(newSeat.id)
  }
  return jsonRes({ ok: true, seat: host.getSeatById(newSeat.id), manifest: host.getManifest() })
}

/**
 * BUG-142: restore the WHOLE previous seat spec (preset, clearance, canDispatch, primary, persona,
 * authorized dirs) after a failed preset rotation. Restoring `preset` alone could either re-create
 * the forbidden `(cabinet-external, confidential)` pair (rollback throws, escalation becomes
 * permanent) or silently strip the principal's `primary` / dispatch authority.
 *
 * Optimistic-lock retries re-read the latest manifest so a concurrent unrelated commit is never
 * clobbered; a session rebound by another path is kept rather than resurrecting an archived one.
 */
function restoreSeatSpec(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
  seatId: string,
  existing: SeatSpec,
): boolean {
  const { primary: existingPrimary, ...existingRest } = existing
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = host.getManifest()
    const index = current.seats.findIndex(seat => seat.id === seatId)
    const latest = index !== -1 ? current.seats[index] : undefined
    if (latest === undefined) {
      cabinetLogger(ctx, 'routes').error(`preset rollback failed for seat=${seatId}: seat disappeared from cabinet.yaml`)
      return false
    }
    const otherPrimary = current.seats.some(seat => seat.id !== seatId && seat.disabled !== true && seat.primary === true)
    const restored: SeatSpec = otherPrimary && existingPrimary === true ? { ...existingRest } : { ...existing }
    const latestSessionId = latest.currentSessionId
    if (latestSessionId !== undefined && latestSessionId !== existing.currentSessionId) {
      // BUG-381: rotation already committed a new session created under `latest.preset`/`latest.clearance`;
      // rolling metadata back to `existing` would bind old security tier onto the new session.
      cabinetLogger(ctx, 'routes').error(
        `preset rollback refused for seat=${seatId}: currentSessionId changed (${existing.currentSessionId ?? 'none'} -> ${latestSessionId}); keeping preset=${latest.preset}`,
      )
      return false
    }
    const nextSeats = current.seats.map((seat, i) => (i === index ? restored : seat))
    try {
      host.commitManifest({ ...current, seats: nextSeats }, current.revision)
      syncSeatYamlIfTracked(host.dataDir, restored)
      roster.syncDispatchTools()
      return true
    } catch (err) {
      if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
      cabinetLogger(ctx, 'routes').error(
        `preset rollback failed for seat=${seatId} rev=${current.revision}: ${errorMessage(err)}`,
      )
      return false
    }
  }
  cabinetLogger(ctx, 'routes').error(`preset rollback failed for seat=${seatId}: optimistic-lock retries exhausted`)
  return false
}

export async function handleGetState(
  ctx: Context,
  host: CabinetHostService,
  roster: Pick<
    CabinetRosterService,
    'scanInboxNow' | 'reconcileActiveMatters' | 'getActiveDispatches' | 'getDispatches'
    | 'getInboxArrivals' | 'getIgnoredInboxFiles' | 'getReconcileError' | 'getRoutines'
  >,
): Promise<Response> {
  const facade = ctx.get('cabinetMemoryWrites')
  if (facade !== undefined) await facade.whenReady()
  const manifest = host.getManifest()
  const loadedMatters = loadMatters(host.dataDir)
  const mattersError = loadedMatters.kind !== 'ok' && loadedMatters.kind !== 'absent'
  // BUG-1099: a repaired ledger must rehydrate the in-memory projection on the next state read.
  if (loadedMatters.kind === 'ok') host.reloadMattersAndBindings()
  const loadedConflicts = loadConflicts(host.dataDir)
  const conflictsError = loadedConflicts.kind !== 'ok'
  // Read-only state projection: the error bit above is part of the response; write routes
  // re-read and reject corrupt ledgers with 409.
  // fail-open-ok: read-only state; writes return 409 | owner: cabinet-host | approver: arch | expires: 2027-06-30
  const conflicts: readonly MemoryConflict[] = loadedConflicts.kind === 'ok' ? loadedConflicts.value : []
  const auditTail = readIfcAuditEntries(host.dataDir, 40)
  roster.scanInboxNow()
  // BUG-125: reads re-validate active matters against what the deliverables actually declare, so an
  // upgraded home stops showing「✓ 已交付」over a README that still says draft / for review.
  roster.reconcileActiveMatters()
  const primarySeatId = resolvePrimarySeat(manifest)?.id
  const activeDispatches = roster.getActiveDispatches()
  const allDispatches = roster.getDispatches()
  const recentDispatches = allDispatches.slice().reverse()
  // BUG-112: provenance survives the transient receipt — the panel reads the full recent history,
  // so「为什么记这个」still answers hours later instead of expiring after 10 minutes.
  const { memoryProposals, memoryProposalHistory, memoryProposalsError } = selectMemoryProposalView(host.dataDir)
  const inboxArrivals = roster.getInboxArrivals()
  const ignoredInboxFiles = roster.getIgnoredInboxFiles()

  const seatBlankById: Record<string, boolean> = {}
  const primaryTopicSessionIds: string[] = []
  const matters = host.getMatters()
  const deliverables = listDeliverableBundles(host.dataDir, host.deskDir, manifest.seats, ctx, {
    dispatches: allDispatches,
    matters,
  })
  // BUG-1088: a corrupt matters.json must not read as an empty account. `host.getMatters()` is the
  // in-memory projection ([] on a failed reload); the read result is the honest source for the flag.
  const matterSessionIds = new Set(matters.map(m => m.sessionId))
  const boundSessionIds = new Set(
    manifest.seats
      .flatMap(s => [s.currentSessionId, ...(s.retiredSessionIds ?? [])])
      .filter((id): id is string => id !== undefined && id !== ''),
  )
  const canonicalDesk = resolveCanonicalSync(host.deskDir, host.deskDir)
  const blankBySid = new Map<string, boolean>()
  const sc = ctx.get('sessionController')
  if (sc !== undefined && typeof sc.list === 'function') {
    try {
      const res = await sc.list({}, new AbortController().signal)
      const items = res.items
      for (const s of items) blankBySid.set(String(s.sessionId), s.blank)
      for (const item of items) {
        const sid = String(item.sessionId)
        if (boundSessionIds.has(sid) || matterSessionIds.has(sid)) continue
        const rec = item as { readonly cwd?: unknown; readonly agentPreset?: unknown; readonly origin?: unknown; readonly blank?: unknown }
        if (rec.origin === 'subagent' || rec.blank === true) continue
        if (typeof rec.cwd === 'string' && resolveCanonicalSync(rec.cwd, host.deskDir) === canonicalDesk) {
          const p = typeof rec.agentPreset === 'string' ? rec.agentPreset : 'cabinet-general'
          if (p === 'cabinet-general') primaryTopicSessionIds.push(sid)
        }
      }
      for (const seat of manifest.seats) {
        if (seat.currentSessionId === undefined) {
          seatBlankById[seat.id] = true
        } else if (blankBySid.has(seat.currentSessionId)) {
          seatBlankById[seat.id] = blankBySid.get(seat.currentSessionId) === true
        }
      }
    } catch (err) {
      cabinetLogger(ctx, 'routes').warn(`sessionController.list failed: ${errorMessage(err)}`)
    }
  }
  const agentsSvc = ctx.get('agents')
  if (agentsSvc !== undefined && typeof agentsSvc.list === 'function') {
    for (const agent of agentsSvc.list()) {
      const sid = String(agent.id)
      if (boundSessionIds.has(sid) || matterSessionIds.has(sid) || primaryTopicSessionIds.includes(sid)) continue
      if (agent.session.header.origin === 'subagent') continue
      if (blankBySid.get(sid) === true) continue
      const own = await agent.session.readEvents(agent.session.inheritedEventCount)
      if (own.length > 0 && !own.some(e => (e as { type?: string }).type === 'turn/start' || (e as { type?: string }).type === 'user/message')) continue
      if (host.classifySessionRole(agent) === 'primary-topic') primaryTopicSessionIds.push(sid)
    }
  }

  type ScheduleSummaryRow = {
    readonly id: string
    readonly title: string
    readonly scheduledAt?: string
    readonly kind?: string
    readonly sessionId?: string
    readonly scopeTitle?: string
    readonly targetKind?: 'session' | 'new'
    readonly archivedMatter?: boolean
  }
  const schedulesBySeat: Record<string, ScheduleSummaryRow[]> = {}
  let schedulesError = false
  const schedSvc = ctx.get('schedule')
  if (schedSvc !== undefined) {
    const seatBySid = new Map<string, string>()
    for (const seat of manifest.seats) {
      if (seat.currentSessionId !== undefined) {
        seatBySid.set(seat.currentSessionId, seat.id)
        schedulesBySeat[seat.id] = []
      }
    }
    const activeMatterBySid = new Map(matters.filter(m => m.status !== 'archived').map(m => [m.sessionId, m]))
    const topicSet = new Set(primaryTopicSessionIds)
    try {
      const allActive = await listAllSchedules(schedSvc, true)
      for (const r of allActive) {
        // Routine-generated schedules are implementation detail of the rule card; exposing them
        // as principal reminders duplicates the rule and lets the native editor silently disarm it.
        if (typeof r.title === 'string' && /^\[Routine\]\s/u.test(r.title)) continue
        const targetSid = scheduleTargetSessionId(r)
        const directSeatId = targetSid !== undefined ? seatBySid.get(targetSid) : undefined
        const matter = targetSid !== undefined ? activeMatterBySid.get(targetSid) : undefined
        const isPrimaryExtra = directSeatId === undefined && primarySeatId !== undefined
          && (targetSid === undefined || matter !== undefined || topicSet.has(targetSid))
        const bucketSeatId = directSeatId ?? (isPrimaryExtra ? primarySeatId : undefined)
        if (bucketSeatId === undefined) continue
        const bucket = (schedulesBySeat[bucketSeatId] ??= [])
        const id = String(r.id)
        if (bucket.some(entry => entry.id === id)) continue
        bucket.push({
          id,
          title: r.title,
          ...(typeof r.scheduledAt === 'string' ? { scheduledAt: r.scheduledAt } : {}),
          ...(typeof r.kind === 'string' ? { kind: r.kind } : {}),
          ...(targetSid !== undefined ? { sessionId: targetSid, targetKind: 'session' as const } : { targetKind: 'new' as const }),
          ...(matter !== undefined ? { scopeTitle: matter.title } : {}),
          ...(matter?.status === 'archived' ? { archivedMatter: true } : {}),
        })
      }
    } catch (err) {
      schedulesError = true
      cabinetLogger(ctx, 'routes').warn(`schedule.list failed: ${errorMessage(err)}`)
      for (const seat of manifest.seats) {
        if (seat.currentSessionId !== undefined) schedulesBySeat[seat.id] = []
      }
    }
  }

  const wsReg = ctx.get('workspaceRegistry') as { readonly archivedSessionIds?: readonly unknown[] } | undefined
  const archivedSessionSet = new Set((wsReg?.archivedSessionIds ?? []).map(String))
  const clientManifest = archivedSessionSet.size === 0 ? manifest : {
    ...manifest,
    seats: manifest.seats.map((seat) => {
      if (seat.currentSessionId !== undefined && archivedSessionSet.has(seat.currentSessionId)) {
        seatBlankById[seat.id] = true
        const { currentSessionId: _archived, ...rest } = seat
        return rest
      }
      return seat
    }),
  }

  const knowledgeBySeat = Object.fromEntries(
    manifest.seats.map(s => [s.id, host.resolveSeatKnowledge(s, false)]),
  )

  const reconcileError = roster.getReconcileError()
  const growth = ctx.get('cabinetGrowth')
  // BUG-1061: corrupt growth-proposals.json must surface growthProposalsError, not an empty list.
  const growthProposalView = growth?.getActiveProposalsView()
  const growthProposals = toGrowthProposalViews(growthProposalView?.proposals ?? [])
  const growthTelemetry = growth?.getTelemetry()
  const brainBoundary = openBrainBoundary(host, false)
  const userRead = readBrainFile(brainBoundary, 'USER.md')
  const sharedRead = readBrainFile(brainBoundary, 'shared/MEMORY.md')
  const memoryBudget = computeMemoryPromptBudget(
    // fail-open-ok: read-only prompt budget projection | owner: cabinet-host | approver: arch | expires: 2027-06-30
    userRead.kind === 'ok' ? userRead.content : '',
    // fail-open-ok: read-only prompt budget projection | owner: cabinet-host | approver: arch | expires: 2027-06-30
    sharedRead.kind === 'ok' ? sharedRead.content : '',
  )
  const dream = ctx.get('cabinetDream')
  const dreamStatus = dream?.getStatusSummary()
  const recentMemoryApplies = facade?.listRecentApplies(30) ?? []
  const payload: CabinetStateWireShape & { readonly ok: true } = {
    ok: true,
    dataDir: host.dataDir,
    deskDir: host.deskDir,
    ...(host.packageVersion !== '' ? { packageVersion: host.packageVersion } : {}),
    ...(primarySeatId !== undefined ? { primarySeatId } : {}),
    manifest: clientManifest,
    conflicts,
    ...(conflictsError ? { conflictsError: true } : {}),
    auditTail,
    deliverables,
    schedulesBySeat,
    ...(schedulesError ? { schedulesError: true } : {}),
    knowledgeBySeat,
    seatBlankById,
    primaryTopicSessionIds,
    matters,
    ...(mattersError ? { mattersError: true } : {}),
    turnIntentBySession: host.getAllTurnIntents(),
    activeDispatches,
    recentDispatches,
    memoryProposals,
    ...(memoryProposalsError ? { memoryProposalsError: true } : {}),
    memoryProposalHistory,
    memoryBudget,
    ...(dreamStatus !== undefined ? { dreamStatus } : {}),
    recentMemoryApplies,
    growthProposals,
    ...(growthProposalView?.error === true ? { growthProposalsError: true } : {}),
    ...(growthTelemetry !== undefined ? { growthTelemetry } : {}),
    inboxArrivals,
    ...(ignoredInboxFiles.length > 0 ? { ignoredInboxFiles } : {}),
    routines: roster.getRoutines(),
    ...(reconcileError !== undefined ? { reconcileError } : {}),
  }
  return jsonRes(payload)
}

function unsupportedNativeToolNames(
  ctx: Context,
  preset: CabinetPresetId,
  caps: SeatCapabilitiesSpec | undefined,
): readonly string[] {
  const names = caps?.tools?.disableNativeTools ?? []
  if (names.length === 0) return []
  const allowed = new Set<string>(restrictableNativeToolsForPreset(preset))
  const tools = ctx.get('tools') as { getAll?: () => readonly { name: string }[] } | undefined
  if (typeof tools?.getAll === 'function') {
    for (const schema of tools.getAll()) allowed.add(schema.name)
  }
  for (const ownTool of HOST_OWN_TOOLS) allowed.delete(ownTool)
  allowed.delete('run_code')
  return names.filter(name => !allowed.has(name))
}

/**
 * BUG-827: report whether a seat's bound session is still blank (no turn has started). A freshly
 * rotated session has not consumed the old capability surface, so capability/clearance changes may
 * land on it without yet another rotation. `undefined` means blankness could not be established;
 * the caller keeps the fail-closed `rotation_required` gate in that case.
 */
async function blankSeatSession(ctx: Context, sessionId: string): Promise<boolean | undefined> {
  const sc = ctx.get('sessionController')
  if (sc === undefined || typeof sc.list !== 'function') return undefined
  try {
    const res = await sc.list({}, new AbortController().signal)
    const item = res.items.find(s => String(s.sessionId) === sessionId)
    return item?.blank
  } catch {
    return undefined
  }
}

export async function handlePostSeat(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
  request: Request,
): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, errorCode: 'invalid_json', error: 'Invalid JSON body.' }, 400)
  const seatShapeErr = checkOptionalFields(body, {
    strings: ['action', 'seatId', 'sourceSeatId', 'id', 'displayName', 'roleSummary', 'badge', 'color', 'preset', 'clearance'],
    booleans: ['canDispatch', 'autoConnectPrimary'],
    stringArrays: ['canConsult', 'skills'],
  })
  if (seatShapeErr !== undefined) return seatShapeErr
  const action = body.action
  const manifest = host.getManifest()
  let expectedRevision: number | undefined
  if ('expectedRevision' in body && body.expectedRevision !== undefined) {
    if (typeof body.expectedRevision !== 'number' || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 0) {
      return jsonRes({ ok: false, errorCode: 'invalid_expected_revision', error: 'expectedRevision must be a non-negative integer.' }, 400)
    }
    expectedRevision = body.expectedRevision
  }
  if (expectedRevision !== undefined && expectedRevision !== manifest.revision) {
    return jsonRes({
      ok: false,
      errorCode: 'revision_conflict',
      error: `Cabinet manifest revision mismatch: expected ${expectedRevision}, current ${manifest.revision}.`,
    }, 409)
  }
  // BUG-652: every seat-level knowledge declaration clears the host boundaries before it is written.
  const seatBoundaries = { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir }

  try {
    if (action === 'rotate') {
      const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
      if (seatId === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'seatId is required.' }, 400)
      const outcome = await roster.rotateSeat(seatId)
      return jsonRes({ ok: true, outcome, manifest: host.getManifest() })
    }

    if (action === 'clone') {
      const sourceId = typeof body.sourceSeatId === 'string' ? body.sourceSeatId.trim() : ''
      const newId = typeof body.id === 'string' ? body.id.trim() : ''
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
      const source = host.getSeatById(sourceId)
      if (source === undefined) return jsonRes({ ok: false, errorCode: 'seat_not_found', error: `Unknown source seat: ${sourceId}` }, 404)
      if (!SEAT_ID_RE.test(newId) || manifest.seats.some(s => s.id === newId)) {
        return jsonRes({ ok: false, errorCode: 'invalid_seat_id', error: `Invalid or duplicate seat id: ${newId}` }, 400)
      }
      if (displayName === '') return jsonRes({ ok: false, errorCode: 'missing_required', error: 'displayName is required.' }, 400)
      const clonedRoutingRes = parseRoutingContract(body.routing)
      if (!clonedRoutingRes.ok) return clonedRoutingRes.response
      const clonedRouting = clonedRoutingRes.value
      const cloned = cloneSeatSafe(source, {
        id: newId,
        displayName,
        // The clone route copies no seat-private knowledge files, so a `scope:'seat'` declaration
        // pointing at the source seat's knowledge dir would be a dead path (BUG-860 sibling).
        dropSeatKnowledge: true,
        ...(typeof body.roleSummary === 'string' && body.roleSummary.trim() !== '' ? { roleSummary: body.roleSummary.trim() } : {}),
        ...(typeof body.badge === 'string' && body.badge.trim() !== '' ? { badge: sliceBadge(body.badge) } : {}),
        ...(typeof body.color === 'string' && body.color.trim() !== '' ? { color: body.color.trim() } : {}),
        ...(clonedRouting !== undefined ? { routing: clonedRouting } : {}),
      })
      const staged: Record<string, string> = {
        [SEAT_MANIFEST_FILE]: serializeSeatYaml(cloned),
      }
      const brainBoundary = openBrainBoundary(host, false)
      const cloneSoul = readBrainFile(brainBoundary, `advisors/${cloned.id}/SOUL.md`)
      if (cloneSoul.kind === 'refused') return jsonRes({ ok: false, error: cloneSoul.error }, cloneSoul.status)
      if (cloneSoul.kind === 'absent') {
        const srcSoul = readBrainFile(brainBoundary, `advisors/${source.id}/SOUL.md`)
        if (srcSoul.kind === 'refused') return jsonRes({ ok: false, error: srcSoul.error }, srcSoul.status)
        if (srcSoul.kind === 'ok') staged['SOUL.md'] = srcSoul.content
      }
      const cloneMemory = readBrainFile(brainBoundary, `advisors/${cloned.id}/MEMORY.md`)
      if (cloneMemory.kind === 'refused') return jsonRes({ ok: false, error: cloneMemory.error }, cloneMemory.status)
      if (cloneMemory.kind === 'absent') {
        staged['MEMORY.md'] = `# ${cloned.displayName} — Memory\n`
      }
      return await commitNewSeatWithArtifacts({
        ctx,
        host,
        roster,
        manifest,
        newSeat: cloned,
        autoConnectPrimary: body.autoConnectPrimary !== false,
        stagedFiles: staged,
        postSyncEffort: false,
      })
    }

    if (action === 'create') {
      const id = typeof body.id === 'string' ? body.id.trim() : ''
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
      const roleSummary = typeof body.roleSummary === 'string' ? body.roleSummary.trim() : ''
      const preset = body.preset as CabinetPresetId
      const clearance = body.clearance as ClearanceLevel
      if (!SEAT_ID_RE.test(id) || manifest.seats.some(s => s.id === id)) {
        return jsonRes({ ok: false, errorCode: 'invalid_seat_id', error: `Invalid or duplicate seat id: ${id}` }, 400)
      }
      if (displayName === '' || !PRESETS.has(preset) || !CLEARANCES.has(clearance)) {
        return jsonRes({ ok: false, errorCode: 'invalid_preset_or_clearance', error: 'displayName, valid preset, and valid clearance are required.' }, 400)
      }
      const authorizedDirs = body.authorizedDirs === undefined
        ? []
        : parseAuthorizedDirs(body.authorizedDirs, { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir })
      if (authorizedDirs === undefined) return jsonRes({ ok: false, errorCode: 'invalid_authorized_dirs', error: 'Invalid authorizedDirs.' }, 400)
      let nextCaps: SeatCapabilitiesSpec | undefined
      if (body.capabilities !== undefined) {
        const capRes = validateSeatCapabilities(body.capabilities, preset, id)
        if (capRes.kind !== 'ok') {
          return jsonRes({ ok: false, errorCode: 'invalid_capabilities', error: capRes.kind === 'corrupt' ? capRes.reason : 'Invalid capabilities.' }, 400)
        }
        nextCaps = capRes.value
      }
      const unsupportedAdd = unsupportedNativeToolNames(ctx, preset, nextCaps)
      if (unsupportedAdd.length > 0) {
        return jsonRes({ ok: false, errorCode: 'invalid_capabilities', error: `disableNativeTools cannot restrict non-inherited or unavailable tool(s) on ${preset}: ${unsupportedAdd.join(', ')}; use dedicated capability switches for host tools or select tools inherited by this tier.` }, 400)
      }
      let nextKnowledge: readonly KnowledgeCollectionSpec[] | undefined
      if (body.knowledge !== undefined) {
        const kbRes = validateSeatKnowledge(body.knowledge, preset, clearance, id, seatBoundaries)
        if (kbRes.kind !== 'ok') {
          return jsonRes({ ok: false, errorCode: 'invalid_knowledge', error: kbRes.kind === 'corrupt' ? kbRes.reason : 'Invalid knowledge collections.' }, 400)
        }
        nextKnowledge = kbRes.value
      }
      const nextRoutingRes = parseRoutingContract(body.routing)
      if (!nextRoutingRes.ok) return nextRoutingRes.response
      const nextRouting = nextRoutingRes.value
      const nextSeat: SeatSpec = {
        id,
        displayName,
        roleSummary: roleSummary || `${displayName} (${preset})`,
        preset,
        clearance,
        canDispatch: body.canDispatch === true,
        canConsult: Array.isArray(body.canConsult) ? body.canConsult.filter((v): v is string => typeof v === 'string') : [],
        authorizedDirs,
        skills: Array.isArray(body.skills) ? body.skills.filter((v): v is string => typeof v === 'string') : [],
        badge: typeof body.badge === 'string' && body.badge.trim() !== '' ? sliceBadge(body.badge) : sliceBadge(displayName, 1),
        color: typeof body.color === 'string' && body.color.trim() !== '' ? body.color.trim() : '#0f766e',
        ...(nextRouting !== undefined ? { routing: nextRouting } : {}),
        ...(nextCaps !== undefined ? { capabilities: nextCaps } : {}),
        ...(nextKnowledge !== undefined && nextKnowledge.length > 0 ? { knowledge: nextKnowledge } : {}),
      }
      return await commitNewSeatWithArtifacts({
        ctx,
        host,
        roster,
        manifest,
        newSeat: nextSeat,
        autoConnectPrimary: body.autoConnectPrimary !== false,
        stagedFiles: {
          [SEAT_MANIFEST_FILE]: serializeSeatYaml(nextSeat),
          'SOUL.md': `# ${displayName}\n\n${nextSeat.roleSummary}\n`,
          'MEMORY.md': `# ${displayName} — Memory\n`,
        },
        postSyncEffort: true,
      })
    }

    if (action === 'update' || action === 'toggle-disabled') {
      const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
      const existing = host.getSeatById(seatId)
      if (existing === undefined) return jsonRes({ ok: false, errorCode: 'seat_not_found', error: `Unknown seat: ${seatId}` }, 404)
      let updated: SeatSpec = existing
      /** Names dropped by the tier-switch convergence below (BUG-659), echoed to the UI. */
      let convergedAway: readonly string[] = []
      if (action === 'toggle-disabled') {
        if (existing.primary === true && existing.disabled !== true) {
          return jsonRes({ ok: false, errorCode: 'primary_immutable', error: '主入口席位不可停用。' }, 409)
        }
        if (existing.disabled !== true) {
          const busy = seatBusyConflict(roster, seatId, existing.displayName, '停用')
          if (busy !== undefined) return busy
        }
        updated = { ...existing, disabled: existing.disabled !== true }
      } else {
        const nextPreset = body.preset === undefined ? existing.preset : (body.preset as CabinetPresetId)
        const nextClearance = body.clearance === undefined ? existing.clearance : (body.clearance as ClearanceLevel)
        if (!PRESETS.has(nextPreset) || !CLEARANCES.has(nextClearance)) {
          return jsonRes({ ok: false, errorCode: 'invalid_preset_or_clearance', error: 'Invalid preset or clearance.' }, 400)
        }
        const nextCanDispatch = typeof body.canDispatch === 'boolean' ? body.canDispatch : existing.canDispatch
        if (existing.primary === true && (nextPreset !== 'cabinet-general' || ! nextCanDispatch)) {
          return jsonRes({ ok: false, errorCode: 'primary_immutable', error: '主入口席位须保持综合协调档并保留跨席调度权限。' }, 409)
        }
        const nextDirs = body.authorizedDirs === undefined
          ? existing.authorizedDirs
          : parseAuthorizedDirs(body.authorizedDirs, { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir })
        if (nextDirs === undefined) return jsonRes({ ok: false, errorCode: 'invalid_authorized_dirs', error: 'Invalid authorizedDirs.' }, 400)
        const {
          primary: existingPrimary,
          routing: existingRouting,
          capabilities: existingCaps,
          knowledge: existingKnowledge,
          ...existingWithoutPrimary
        } = existing
        let nextBadge = existing.badge
        if ('badge' in body) {
          if (typeof body.badge !== 'string' || body.badge.trim() === '') {
            return jsonRes({ ok: false, error: 'badge must be a non-empty string.' }, 400)
          }
          nextBadge = sliceBadge(body.badge)
        }
        let nextRouting = existingRouting
        if ('routing' in body) {
          const parsedRouting = parseRoutingContract(body.routing)
          if (!parsedRouting.ok) return parsedRouting.response
          nextRouting = parsedRouting.value
        }
        let nextCaps: SeatCapabilitiesSpec | undefined
        if ('capabilities' in body) {
          const capRes = validateSeatCapabilities(body.capabilities, nextPreset, seatId)
          if (capRes.kind !== 'ok') {
            return jsonRes({ ok: false, error: capRes.kind === 'corrupt' ? capRes.reason : 'Invalid capabilities.' }, 400)
          }
          nextCaps = capRes.value
        } else {
          nextCaps = nextPreset !== existing.preset
            ? clampCapabilitiesForPreset(existingCaps, nextPreset)
            : existingCaps
        }
        // BUG-659: a tier switch CONVERGES the deny list instead of failing. A name the source tier
        // accepts but the target tier never inherits is meaningless on the target, so it is dropped
        // (idempotent, removal only). Same-tier edits stay strict: an explicit conflict is still 400.
        if (nextPreset !== existing.preset && nextCaps?.tools?.disableNativeTools !== undefined) {
          const stale = unsupportedNativeToolNames(ctx, nextPreset, nextCaps)
          if (stale.length > 0) {
            const kept = nextCaps.tools.disableNativeTools.filter(name => !stale.includes(name))
            const { disableNativeTools: _dropped, ...restTools } = nextCaps.tools
            nextCaps = {
              ...nextCaps,
              tools: { ...restTools, ...(kept.length > 0 ? { disableNativeTools: kept } : {}) },
            }
            convergedAway = stale
          }
        }
        const unsupported = unsupportedNativeToolNames(ctx, nextPreset, nextCaps)
        if (unsupported.length > 0) {
          return jsonRes({ ok: false, error: `disableNativeTools cannot restrict non-inherited or unavailable tool(s) on ${nextPreset}: ${unsupported.join(', ')}; use dedicated capability switches for host tools or select tools inherited by this tier.` }, 400)
        }
        // BUG-827 / BUG-828: compare the *effective* capability surface (defaults resolved, every
        // modelProfile field including maxTokens) instead of raw, partly-undefined payload fields.
        // A client that re-sends the default `fsMode: read-write` is not a change; a maxTokens-only
        // edit is.
        const capabilitySignature = (caps: SeatCapabilitiesSpec | undefined): string => {
          const { capabilities: _existingCaps, ...existingWithoutCaps } = existing
          const eff = resolveEffectiveCapabilities(
            caps === undefined ? existingWithoutCaps : { ...existingWithoutCaps, capabilities: caps },
          )
          return effectiveCapabilityRotationSignature(eff)
        }
        const capsChanged = capabilitySignature(nextCaps) !== capabilitySignature(existingCaps)
        const currentSessionId = existing.currentSessionId
        const liveSession = currentSessionId !== undefined && existing.disabled !== true
        if (nextPreset === existing.preset && (capsChanged || nextClearance !== existing.clearance) && liveSession) {
          const blank = await blankSeatSession(ctx, currentSessionId)
          if (blank !== true) {
            return jsonRes({ ok: false, errorCode: 'rotation_required', error: '能力/密级变更需要先为该席位开启新篇章；当前活会话仍在使用旧能力。' }, 409)
          }
        }
        let nextKnowledge: readonly KnowledgeCollectionSpec[] | undefined
        if ('knowledge' in body) {
          const kbRes = validateSeatKnowledge(body.knowledge, nextPreset, nextClearance, seatId, seatBoundaries)
          if (kbRes.kind !== 'ok') {
            return jsonRes({ ok: false, errorCode: 'invalid_knowledge', error: kbRes.kind === 'corrupt' ? kbRes.reason : 'Invalid knowledge collections.' }, 400)
          }
          nextKnowledge = kbRes.value
        } else if (existingKnowledge !== undefined) {
          nextKnowledge = nextPreset === 'cabinet-external' || nextClearance === 'internal'
            ? existingKnowledge.filter(k => k.classification !== 'confidential')
            : existingKnowledge
        }
        updated = {
          ...existingWithoutPrimary,
          ...(nextPreset === 'cabinet-general' && existingPrimary === true ? { primary: true } : {}),
          displayName: typeof body.displayName === 'string' && body.displayName.trim() !== '' ? body.displayName.trim() : existing.displayName,
          roleSummary: typeof body.roleSummary === 'string' ? body.roleSummary.trim() : existing.roleSummary,
          preset: nextPreset,
          clearance: nextClearance,
          canDispatch: nextCanDispatch,
          canConsult: Array.isArray(body.canConsult) ? body.canConsult.filter((v): v is string => typeof v === 'string') : existing.canConsult,
          authorizedDirs: nextDirs,
          ...(Array.isArray(body.skills) ? { skills: body.skills.filter((v): v is string => typeof v === 'string') } : {}),
          ...(nextRouting !== undefined ? { routing: nextRouting } : {}),
          ...(nextCaps !== undefined ? { capabilities: nextCaps } : {}),
          ...(nextKnowledge !== undefined && nextKnowledge.length > 0 ? { knowledge: nextKnowledge } : {}),
          badge: nextBadge,
          color: typeof body.color === 'string' && body.color.trim() !== '' ? body.color.trim() : existing.color,
        }
      }
      const presetChanged = updated.preset !== existing.preset
      const securityChanged = updated.clearance !== existing.clearance
        || JSON.stringify(updated.authorizedDirs) !== JSON.stringify(existing.authorizedDirs)
        || JSON.stringify(updated.capabilities) !== JSON.stringify(existing.capabilities)
        || JSON.stringify(updated.knowledge) !== JSON.stringify(existing.knowledge)
      if ((presetChanged || securityChanged) && updated.disabled !== true && existing.currentSessionId !== undefined) {
        const busy = seatBusyConflict(roster, seatId, existing.displayName, '修改能力档位或安全边界')
        if (busy !== undefined) return busy
      }
      let archivedDisabledSid: string | undefined
      if (presetChanged && updated.disabled === true && updated.currentSessionId !== undefined) {
        archivedDisabledSid = updated.currentSessionId
        const { currentSessionId: _dropped, ...withoutSid } = updated
        updated = withoutSid
      }
      const nextSeats = manifest.seats.map(s => (s.id === seatId ? updated : s))
      const rejection = seatCandidateRejection({ ...manifest, seats: nextSeats })
      if (rejection !== undefined) return jsonRes({ ok: false, error: rejection }, 400)
      host.commitManifest({ ...manifest, seats: nextSeats }, expectedRevision ?? manifest.revision)
      try {
        syncSeatYamlIfTracked(host.dataDir, updated)
      } catch (err) {
        restoreSeatSpec(ctx, host, roster, seatId, existing)
        throw err
      }
      host.refreshSeatSnapshot(seatId, `Updated advisor seat "${updated.displayName}" (${updated.id})`)
      if (archivedDisabledSid !== undefined) {
        const registry = ctx.get('workspaceRegistry')
        if (typeof registry?.archiveSession === 'function') {
          await registry.archiveSession(SessionId(archivedDisabledSid), { stopActivity: true }).catch((err: unknown) => {
            cabinetLogger(ctx, 'routes').warn(`archiveSession failed for disabled seat=${seatId} session=${archivedDisabledSid}: ${errorMessage(err)}`)
          })
        }
        await roster.syncRoutineSchedules().catch((err: unknown) => {
          cabinetLogger(ctx, 'routes').warn(`syncRoutineSchedules failed after seat=${seatId} preset change: ${errorMessage(err)}`)
        })
      }
      let presetSync: { readonly rotated: boolean; readonly outcome?: unknown } | undefined
      if (presetChanged && updated.disabled !== true && updated.currentSessionId !== undefined) {
        try {
          presetSync = await roster.syncSeatPresetOrRotate(seatId)
        } catch (err) {
          // BUG-142: a preset-only rollback can re-create the forbidden external+confidential pair
          // (the rollback then throws and the escalation becomes permanent), or silently strip the
          // principal's primary/canDispatch authority. Restore the WHOLE previous seat snapshot.
          const restored = restoreSeatSpec(ctx, host, roster, seatId, existing)
          if (!restored) {
            cabinetLogger(ctx, 'routes').error(
              `seat=${seatId} may still advertise a preset that diverges from its bound session; manual review required`,
            )
          }
          throw err
        }
      }
      if (updated.displayName !== existing.displayName && !presetSync?.rotated && updated.currentSessionId !== undefined) {
        const sc = ctx.get('sessionController')
        if (sc !== undefined) {
          await sc.rename({ sessionId: SessionId(updated.currentSessionId), title: updated.displayName }).catch((err: unknown) => {
            cabinetLogger(ctx, 'routes').warn(`sessionController.rename failed for seat=${seatId} session=${updated.currentSessionId}: ${errorMessage(err)}`)
          })
        }
      }
      if (updated.disabled !== true && updated.currentSessionId === undefined) {
        await roster.reconcileSeats()
      }
      if (updated.disabled !== existing.disabled) {
        await roster.syncRoutineSchedules().catch((err: unknown) => {
          cabinetLogger(ctx, 'routes').warn(`syncRoutineSchedules failed after seat=${seatId} disabled change: ${errorMessage(err)}`)
        })
      }
      roster.syncDispatchTools()
      await roster.syncSeatEffort(seatId)
      return jsonRes({
        ok: true,
        seat: host.getSeatById(seatId),
        manifest: host.getManifest(),
        ...(convergedAway.length > 0 ? { convergedDisableNativeTools: convergedAway } : {}),
        ...(presetSync?.rotated ? { rotated: true, outcome: presetSync.outcome } : {}),
      })
    }

    return jsonRes({ ok: false, error: `Unsupported seat action: ${String(action)}` }, 400)
  } catch (error) {
    if (error instanceof RevisionConflictError) {
      return jsonRes({ ok: false, errorCode: 'revision_conflict', error: error.message }, 409)
    }
    const msg = errorMessage(error)
    return routeErrorResponse(error, /corrupt cabinet\.yaml|EACCES|EPERM/iu.test(msg) ? 500 : 409)
  }
}

export async function handlePostDesk(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, errorCode: 'invalid_json', error: 'Invalid JSON body.' }, 400)
  const deskShapeErr = checkOptionalFields(body, { strings: ['action', 'deskDir'] })
  if (deskShapeErr !== undefined) return deskShapeErr
  const target = typeof body.deskDir === 'string' ? body.deskDir.trim() : ''
  if (target === '') return jsonRes({ ok: false, error: 'deskDir is required.' }, 400)
  const validation = validateDeskDir(target, {
    dshHome: host.dshHome,
    userHome: host.userHome,
    packageDir: host.packageDir,
    // BUG-161: without the live `<cabinetHome>` a custom data root stayed unprotected, so the
    // confidential vault could be adopted as the desk and read through `/api/cabinet.source`.
    dataDir: host.dataDir,
  })
  if (body.action === 'validate') {
    return jsonRes(validation)
  }
  if (body.action === 'relocate') {
    if (!validation.ok) return jsonRes({ ok: false, error: validation.error, errorCode: validation.errorCode, ...(validation.errorCode === 'forbidden_root' ? { forbiddenReason: validation.forbiddenReason } : {}), warnings: validation.warnings }, 422)
    const current = validateDeskDir(host.deskDir, {
      dshHome: host.dshHome, userHome: host.userHome, packageDir: host.packageDir, dataDir: host.dataDir,
    })
    if (current.ok && current.canonicalPath === validation.canonicalPath) {
      return jsonRes({ ok: true, noop: true, deskDir: host.deskDir, message: '工作台已经是该目录，未做任何搬移。', outcomes: [], manifest: host.getManifest() })
    }
    try {
      const outcomes = await roster.relocateDeskDir(validation.canonicalPath)
      const migration = roster.getLastDeskMigration()
      return jsonRes({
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
  return jsonRes({ ok: false, error: `Unsupported desk action: ${String(body.action)}` }, 400)
}

export async function handleSeatDirect(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, error: 'seatId is required.' }, 400)
  const directShapeErr = checkOptionalFields(body, { strings: ['seatId'] })
  if (directShapeErr !== undefined) return directShapeErr
  const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
  if (seatId === '') return jsonRes({ ok: false, error: 'seatId is required.' }, 400)
  const seat = host.getSeatById(seatId)
  if (seat === undefined || seat.disabled === true) {
    return jsonRes({ ok: false, error: `Unknown or disabled seat: ${seatId}` }, 404)
  }
  try {
    const sessionId = await roster.ensureSeatSession(seatId)
    return jsonRes({ ok: true, seatId, sessionId, manifest: host.getManifest() })
  } catch (err) {
    return routeErrorResponse(err, 500)
  }
}
