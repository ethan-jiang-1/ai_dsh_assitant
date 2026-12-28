/**
 * Single-responsibility coordinator for Seat lifecycle, lazy materialization,
 * seat mutation policy validation, transactional CRUD/rollback serialized on `'manifest:all'`,
 * 6-step lossless session rotation, desk directory relocation, and stale workspace pruning.
 *
 * @module dsh-smart-assistant/host/seat-lifecycle
 */
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { asRelativePath, describeFailure, ensureWorkspaceDirectory, isUnknownArray, openExistingBoundaryOrAbsent } from '../core/safety/index.ts'
import { KNOWLEDGE_CLASSIFICATIONS, KNOWLEDGE_TRUST_LEVELS, RevisionConflictError, SEAT_ID_RE, SEAT_MANIFEST_FILE, cloneSeatSafe, effectiveCapabilityRotationSignature, executeDeskRelocation, executeSeatRotation, expandHomePrefix, isActiveMatter, resolveEffectiveCapabilities, resolvePrimarySeat, restrictableNativeToolsForPreset, serializeSeatYaml, validateCabinetManifest, validateDeskDir, validateSeatCapabilities, writeSeatYaml } from '../core/roster/index.ts'
import { validateSeatKnowledge } from '../core/knowledge/index.ts'
import { ensureDeskBoundaryMarker } from '../core/brain/index.ts'
import { HOST_OWN_TOOLS, isForbiddenAuthorizedDir, resolveCanonicalSync } from '../core/ifc/index.ts'
import type { SeatRotationOutcome } from '../core/roster/index.ts'
import type { AuthorizedDir, CabinetManifest, CabinetPresetId, ClearanceLevel, KnowledgeClassification, KnowledgeCollectionSpec, KnowledgeTrust, SeatCapabilitiesSpec, SeatRoutingContract, SeatSpec } from '../core/types.ts'
import type { BrainHooksHandle } from './brain-hooks.ts'
import {
  migrateDeskContents,
  rollbackSeatArtifactsOnDisk,
  stageSeatArtifacts,
  type SeatArtifactSnapshot,
} from './host-fs-gateway.ts'
export { migrateDeskContents } from './host-fs-gateway.ts'
import { getOptionalCtxService, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import { CabinetDomainError, RELOCATE_CONSOLIDATE_TIMEOUT_MS } from './roster-shared.ts'
import {
  createScheduleForSession,
  deleteScheduleById,
  listLiveSchedulesForSession,
  retargetScheduleToSession,
} from './schedule-helpers.ts'
import type { CabinetHostService } from './service.ts'

const PRESETS: ReadonlySet<CabinetPresetId> = new Set<CabinetPresetId>([
  'cabinet-general',
  'cabinet-external',
  'cabinet-sealed',
])

const CLEARANCES: ReadonlySet<ClearanceLevel> = new Set<ClearanceLevel>([
  'internal',
  'confidential',
])

/**
 * Validate and canonicalize API-supplied `authorizedDirs` with the same boundaries the loader
 * applies (symlinks are judged by their real target; BUG-686).
 *
 * @param raw - Request body `authorizedDirs` value.
 * @param boundaries - Host identity boundaries.
 * @returns Parsed entries, or `undefined` when any entry is invalid or forbidden.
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

type RoutingParseResult =
  | { readonly ok: true; readonly value: SeatRoutingContract | undefined }
  | { readonly ok: false; readonly error: string }

function parseRoutingContract(raw: unknown): RoutingParseResult {
  if (raw === undefined || raw === null) return { ok: true, value: undefined }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'routing must be an object or null.' }
  }
  const rec = raw as Record<string, unknown>
  const rawWhen = Object.hasOwn(rec, 'whenToConsult') ? rec.whenToConsult : undefined
  if (rawWhen !== undefined && typeof rawWhen !== 'string') {
    return { ok: false, error: 'whenToConsult must be a string.' }
  }
  const rawCannot = Object.hasOwn(rec, 'cannotHandle') ? rec.cannotHandle : undefined
  if (rawCannot !== undefined && typeof rawCannot !== 'string') {
    return { ok: false, error: 'cannotHandle must be a string.' }
  }
  const rawOutputs = Object.hasOwn(rec, 'typicalOutputs') ? rec.typicalOutputs : undefined
  if (rawOutputs !== undefined) {
    if (!Array.isArray(rawOutputs)) {
      return { ok: false, error: 'typicalOutputs must be an array of strings.' }
    }
    for (let i = 0; i < rawOutputs.length; i += 1) {
      if (typeof rawOutputs[i] !== 'string') {
        return { ok: false, error: 'typicalOutputs must be an array of strings.' }
      }
    }
  }
  const whenToConsult = rawWhen !== undefined && rawWhen.trim() !== '' ? rawWhen.trim() : undefined
  const cannotHandle = rawCannot !== undefined && rawCannot.trim() !== '' ? rawCannot.trim() : undefined
  const typicalOutputs = (rawOutputs as string[] | undefined)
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
 * BUG-148: clamp tier-specific capability flags during a preset switch before writing disk.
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

function formatErr(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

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

function syncSeatYamlIfTracked(dataDir: string, seat: SeatSpec): void {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? 'cabinet data directory unavailable')
  const rel = asRelativePath(`advisors/${seat.id}/${SEAT_MANIFEST_FILE}`)
  if (rel.kind !== 'ok') throw new Error(rel.reason)
  const tracked = opened.value.resolveRegularFile(rel.value)
  if (tracked.kind === 'absent') return
  if (tracked.kind !== 'ok') throw new Error(describeFailure(tracked) ?? `cannot inspect ${rel.value}`)
  writeSeatYaml(dataDir, seat)
}

type CloneBrainRead =
  | { readonly kind: 'ok'; readonly content: string }
  | { readonly kind: 'absent' }

function readBrainFileForClone(dataDir: string, canonicalKey: string): CloneBrainRead {
  const boundary = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  switch (boundary.kind) {
    case 'absent':
      return { kind: 'absent' }
    case 'escaped':
      throw new CabinetDomainError('INVALID', 403, describeFailure(boundary) ?? 'cabinet data directory escapes boundary')
    case 'corrupt':
    case 'unreadable':
      throw new CabinetDomainError('INTERNAL', 500, describeFailure(boundary) ?? 'cabinet data directory unavailable.')
    case 'ok':
      break
  }
  const rel = asRelativePath(canonicalKey)
  if (rel.kind !== 'ok') {
    throw new CabinetDomainError('INVALID', 403, rel.reason)
  }
  const read = boundary.value.readText(rel.value)
  switch (read.kind) {
    case 'ok':
      return { kind: 'ok', content: read.value }
    case 'absent':
      return { kind: 'absent' }
    case 'escaped':
      throw new CabinetDomainError('INVALID', 403, describeFailure(read) ?? 'path escapes the cabinet data directory')
    case 'corrupt':
    case 'unreadable':
      throw new CabinetDomainError('INTERNAL', 500, describeFailure(read) ?? 'cannot read brain file')
  }
}

/**
 * BUG-827: report whether a seat's bound session is still blank (no turn has started).
 * `undefined` keeps the fail-closed `rotation_required` gate.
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

/** Input payload for creating a new advisor seat. */
export interface CreateSeatInput {
  readonly expectedRevision?: number
  readonly id: string
  readonly displayName: string
  readonly roleSummary?: string
  readonly preset: unknown
  readonly clearance: unknown
  readonly canDispatch?: boolean
  readonly canConsult?: readonly string[]
  readonly skills?: readonly string[]
  readonly badge?: string
  readonly color?: string
  readonly autoConnectPrimary?: boolean
  readonly authorizedDirs?: unknown
  readonly capabilities?: unknown
  readonly knowledge?: unknown
  readonly routing?: unknown
}

/** Input payload for cloning an existing advisor seat without copying seat-private knowledge paths. */
export interface CloneSeatInput {
  readonly expectedRevision?: number
  readonly sourceSeatId: string
  readonly id: string
  readonly displayName: string
  readonly roleSummary?: string
  readonly badge?: string
  readonly color?: string
  readonly autoConnectPrimary?: boolean
  readonly routing?: unknown
}

/** Input payload for updating an advisor seat's metadata, tier, capabilities, or knowledge bindings. */
export interface UpdateSeatInput {
  readonly seatId: string
  readonly expectedRevision?: number
  readonly displayName?: string
  readonly roleSummary?: string
  readonly preset?: unknown
  readonly clearance?: unknown
  readonly canDispatch?: boolean
  readonly canConsult?: readonly string[]
  readonly skills?: readonly string[]
  readonly color?: string
  readonly hasBadge?: boolean
  readonly badge?: unknown
  readonly hasRouting?: boolean
  readonly routing?: unknown
  readonly hasCapabilities?: boolean
  readonly capabilities?: unknown
  readonly hasKnowledge?: boolean
  readonly knowledge?: unknown
  readonly authorizedDirs?: unknown
}

/** Input payload for enabling or disabling an advisor seat. */
export interface ToggleSeatDisabledInput {
  readonly seatId: string
  readonly expectedRevision?: number
}

/** Committed result returned after creating or cloning an advisor seat. */
export interface SeatMutationResult {
  readonly seat: SeatSpec | undefined
  readonly manifest: CabinetManifest
}

/** Committed result returned after updating or toggling an advisor seat. */
export interface SeatUpdateResult extends SeatMutationResult {
  readonly convergedDisableNativeTools?: readonly string[]
  readonly rotated?: boolean
  readonly outcome?: SeatRotationOutcome
}

export interface SeatLifecycleDeps {
  readonly ctx: Context
  readonly log: SubsystemLogger
  readonly brainHooks: BrainHooksHandle | undefined
  readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  readonly syncRoutineSchedules: () => Promise<ReadonlyMap<string, string>>
  readonly reconcileActiveMatters: () => number
  readonly rebindInboxWatcher: (deskDir: string) => void
  readonly syncSeatEffort: (seatId: string) => Promise<void>
  readonly syncSeatPresetOrRotate: (seatId: string) => Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }>
}

export class SeatLifecycleCoordinator {
  private readonly ctx: Context
  private readonly log: SubsystemLogger
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  private readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  private readonly syncRoutineSchedules: () => Promise<ReadonlyMap<string, string>>
  private readonly reconcileActiveMatters: () => number
  private readonly rebindInboxWatcher: (deskDir: string) => void
  private readonly syncSeatEffort: (seatId: string) => Promise<void>
  private readonly syncSeatPresetOrRotateDep: (
    seatId: string,
  ) => Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }>

  private readonly rotatingSeats = new Set<string>()
  private readonly ensuringSeats = new Map<string, Promise<string>>()
  private reconcileInFlight: Promise<void> | undefined
  private relocateInFlight: Promise<readonly SeatRotationOutcome[]> | undefined
  private lastReconcileError: string | undefined
  private lastDeskMigration: { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined

  constructor(deps: SeatLifecycleDeps) {
    this.ctx = deps.ctx
    this.log = deps.log
    this.brainHooks = deps.brainHooks
    this.isAgentBusy = deps.isAgentBusy
    this.syncDispatchTools = deps.syncDispatchTools
    this.syncRoutineSchedules = deps.syncRoutineSchedules
    this.reconcileActiveMatters = deps.reconcileActiveMatters
    this.rebindInboxWatcher = deps.rebindInboxWatcher
    this.syncSeatEffort = deps.syncSeatEffort
    this.syncSeatPresetOrRotateDep = deps.syncSeatPresetOrRotate
  }

  dispose(): void {
    this.rotatingSeats.clear()
    this.ensuringSeats.clear()
  }

  getReconcileError(): string | undefined {
    return this.lastReconcileError
  }

  setReconcileError(message: string | undefined): void {
    this.lastReconcileError = message
  }

  isPrimarySeatId(seatId: string): boolean {
    return resolvePrimarySeat(this.ctx.cabinetHost.getManifest())?.id === seatId
  }

  isSeatBusy(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId === undefined) return { busy: false }
    return this.isAgentBusy(seat.currentSessionId)
  }

  private assertSeatNotBusy(seatId: string, displayName: string, action: string): void {
    const busy = this.isSeatBusy(seatId)
    if (!busy.busy) return
    throw new CabinetDomainError(
      'CONFLICT',
      409,
      `席位「${displayName}」正在执行任务或等待审批，请完成后再${action}。`,
      'seat_busy',
    )
  }

  private assertExpectedRevision(manifest: CabinetManifest, expectedRevision: number | undefined): void {
    if (expectedRevision !== undefined && expectedRevision !== manifest.revision) {
      throw new CabinetDomainError(
        'CONFLICT',
        409,
        `Cabinet manifest revision mismatch: expected ${expectedRevision}, current ${manifest.revision}.`,
        'revision_conflict',
      )
    }
  }

  private rollbackSeatArtifacts(host: CabinetHostService, seatId: string, snapshot: SeatArtifactSnapshot): void {
    try {
      rollbackSeatArtifactsOnDisk(host.dataDir, snapshot)
    } catch (err) {
      this.log.error(`seat artifact rollback failed for seat=${seatId}: ${formatErr(err)}`)
    }
  }

  private rollbackNewSeatManifest(host: CabinetHostService, newSeatId: string, previousPrimaryId: string): void {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = host.getManifest()
      const nextSeats = current.seats
        .filter(seat => seat.id !== newSeatId)
        .map((seat) => {
          if (seat.id !== previousPrimaryId) return seat
          return { ...seat, canConsult: seat.canConsult.filter(id => id !== newSeatId) }
        })
      try {
        host.commitManifest({ ...current, seats: nextSeats }, current.revision)
        return
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
        this.log.error(`new seat manifest rollback failed for seat=${newSeatId} rev=${current.revision}: ${formatErr(err)}`)
        return
      }
    }
    this.log.error(`new seat manifest rollback failed for seat=${newSeatId}: optimistic-lock retries exhausted`)
  }

  private async commitNewSeatWithArtifacts(params: {
    readonly host: CabinetHostService
    readonly manifest: CabinetManifest
    readonly newSeat: SeatSpec
    readonly autoConnectPrimary: boolean
    readonly stagedFiles: Readonly<Record<string, string>>
    readonly postSyncEffort: boolean
  }): Promise<SeatMutationResult> {
    const { host, manifest, newSeat, autoConnectPrimary, stagedFiles, postSyncEffort } = params
    const connected = connectSeatToPrimaryIfEnabled(host, [...manifest.seats, newSeat], newSeat.id, !autoConnectPrimary)
    const candidate = { ...manifest, seats: connected.seats }
    const rejection = seatCandidateRejection(candidate)
    if (rejection !== undefined) throw new CabinetDomainError('INVALID', 400, rejection)
    let snapshot: SeatArtifactSnapshot
    try {
      snapshot = stageSeatArtifacts(host.dataDir, newSeat.id, stagedFiles)
    } catch (err) {
      throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
    }
    try {
      host.commitManifest(candidate, manifest.revision)
    } catch (err) {
      this.rollbackSeatArtifacts(host, newSeat.id, snapshot)
      if (err instanceof RevisionConflictError) throw err
      throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
    }
    if (connected.updatedPrimary !== undefined) {
      try {
        syncSeatYamlIfTracked(host.dataDir, connected.updatedPrimary)
      } catch (err) {
        this.rollbackNewSeatManifest(host, newSeat.id, connected.updatedPrimary.id)
        this.rollbackSeatArtifacts(host, newSeat.id, snapshot)
        throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
      }
    }
    host.refreshSeatSnapshot(undefined, `Added advisor seat "${newSeat.displayName}" (${newSeat.id})`)
    await this.reconcileSeats()
    if (postSyncEffort) {
      this.syncDispatchTools()
      await this.syncSeatEffort(newSeat.id)
    }
    return { seat: host.getSeatById(newSeat.id), manifest: host.getManifest() }
  }

  /**
   * BUG-142: restore the WHOLE previous seat spec after a failed preset or seat.yaml sync.
   * Optimistic-lock retries preserve unrelated concurrent edits and keep rebound sessions (BUG-381).
   */
  private restoreSeatSpec(host: CabinetHostService, seatId: string, existing: SeatSpec): boolean {
    const { primary: existingPrimary, ...existingRest } = existing
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = host.getManifest()
      const index = current.seats.findIndex(seat => seat.id === seatId)
      const latest = index !== -1 ? current.seats[index] : undefined
      if (latest === undefined) {
        this.log.error(`preset rollback failed for seat=${seatId}: seat disappeared from cabinet.yaml`)
        return false
      }
      const otherPrimary = current.seats.some(seat => seat.id !== seatId && seat.disabled !== true && seat.primary === true)
      const restored: SeatSpec = otherPrimary && existingPrimary === true ? { ...existingRest } : { ...existing }
      const latestSessionId = latest.currentSessionId
      if (latestSessionId !== undefined && latestSessionId !== existing.currentSessionId) {
        // BUG-381: rotation already committed a new session under `latest.preset`/`latest.clearance`.
        this.log.error(
          `preset rollback refused for seat=${seatId}: currentSessionId changed `
            + `(${existing.currentSessionId ?? 'none'} -> ${latestSessionId}); keeping preset=${latest.preset}`,
        )
        return false
      }
      const nextSeats = current.seats.map((seat, i) => (i === index ? restored : seat))
      try {
        host.commitManifest({ ...current, seats: nextSeats }, current.revision)
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
        this.log.error(`preset rollback failed for seat=${seatId} rev=${current.revision}: ${formatErr(err)}`)
        return false
      }
      let yamlSynced = true
      try {
        syncSeatYamlIfTracked(host.dataDir, restored)
      } catch (err) {
        yamlSynced = false
        this.log.error(`seat.yaml rollback sync failed for seat=${seatId}: ${formatErr(err)}`)
      }
      this.syncDispatchTools()
      return yamlSynced
    }
    this.log.error(`preset rollback failed for seat=${seatId}: optimistic-lock retries exhausted`)
    return false
  }

  /**
   * Create a new advisor seat with staged artifacts and rollback-safe primary auto-connection,
   * serialized on `'manifest:all'`.
   *
   * @param input - Validated seat creation parameters.
   * @returns Newly committed seat and updated manifest.
   */
  async createSeat(input: CreateSeatInput): Promise<SeatMutationResult> {
    const host = this.ctx.cabinetHost
    return host.writeQueue.run('manifest:all', async () => {
      const manifest = host.getManifest()
      this.assertExpectedRevision(manifest, input.expectedRevision)
      const id = input.id.trim()
      const displayName = input.displayName.trim()
      const roleSummary = input.roleSummary?.trim() ?? ''
      const preset = input.preset as CabinetPresetId
      const clearance = input.clearance as ClearanceLevel
      if (!SEAT_ID_RE.test(id) || manifest.seats.some(s => s.id === id)) {
        throw new CabinetDomainError('INVALID', 400, `Invalid or duplicate seat id: ${id}`, 'invalid_seat_id')
      }
      if (displayName === '' || !PRESETS.has(preset) || !CLEARANCES.has(clearance)) {
        throw new CabinetDomainError(
          'INVALID',
          400,
          'displayName, valid preset, and valid clearance are required.',
          'invalid_preset_or_clearance',
        )
      }
      const seatBoundaries = { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir }
      const authorizedDirs = input.authorizedDirs === undefined
        ? []
        : parseAuthorizedDirs(input.authorizedDirs, seatBoundaries)
      if (authorizedDirs === undefined) {
        throw new CabinetDomainError('INVALID', 400, 'Invalid authorizedDirs.', 'invalid_authorized_dirs')
      }
      let nextCaps: SeatCapabilitiesSpec | undefined
      if (input.capabilities !== undefined) {
        const capRes = validateSeatCapabilities(input.capabilities, preset, id)
        if (capRes.kind !== 'ok') {
          throw new CabinetDomainError(
            'INVALID',
            400,
            capRes.kind === 'corrupt' ? capRes.reason : 'Invalid capabilities.',
            'invalid_capabilities',
          )
        }
        nextCaps = capRes.value
      }
      const unsupportedAdd = unsupportedNativeToolNames(this.ctx, preset, nextCaps)
      if (unsupportedAdd.length > 0) {
        throw new CabinetDomainError(
          'INVALID',
          400,
          `disableNativeTools cannot restrict non-inherited or unavailable tool(s) on ${preset}: ${unsupportedAdd.join(', ')}; `
            + 'use dedicated capability switches for host tools or select tools inherited by this tier.',
          'invalid_capabilities',
        )
      }
      let nextKnowledge: readonly KnowledgeCollectionSpec[] | undefined
      if (input.knowledge !== undefined) {
        const kbRes = validateSeatKnowledge(input.knowledge, preset, clearance, id, seatBoundaries)
        if (kbRes.kind !== 'ok') {
          throw new CabinetDomainError(
            'INVALID',
            400,
            kbRes.kind === 'corrupt' ? kbRes.reason : 'Invalid knowledge collections.',
            'invalid_knowledge',
          )
        }
        nextKnowledge = kbRes.value
      }
      const nextRoutingRes = parseRoutingContract(input.routing)
      if (!nextRoutingRes.ok) {
        throw new CabinetDomainError('INVALID', 400, nextRoutingRes.error, 'invalid_request')
      }
      const nextSeat: SeatSpec = {
        id,
        displayName,
        roleSummary: roleSummary || `${displayName} (${preset})`,
        preset,
        clearance,
        canDispatch: input.canDispatch === true,
        canConsult: input.canConsult !== undefined ? [...input.canConsult] : [],
        authorizedDirs,
        skills: input.skills !== undefined ? [...input.skills] : [],
        badge: input.badge !== undefined && input.badge.trim() !== '' ? sliceBadge(input.badge) : sliceBadge(displayName, 1),
        color: input.color !== undefined && input.color.trim() !== '' ? input.color.trim() : '#0f766e',
        ...(nextRoutingRes.value !== undefined ? { routing: nextRoutingRes.value } : {}),
        ...(nextCaps !== undefined ? { capabilities: nextCaps } : {}),
        ...(nextKnowledge !== undefined && nextKnowledge.length > 0 ? { knowledge: nextKnowledge } : {}),
      }
      return this.commitNewSeatWithArtifacts({
        host,
        manifest,
        newSeat: nextSeat,
        autoConnectPrimary: input.autoConnectPrimary !== false,
        stagedFiles: {
          [SEAT_MANIFEST_FILE]: serializeSeatYaml(nextSeat),
          'SOUL.md': `# ${displayName}\n\n${nextSeat.roleSummary}\n`,
          'MEMORY.md': `# ${displayName} — Memory\n`,
        },
        postSyncEffort: true,
      })
    })
  }

  /**
   * Clone an existing advisor seat (dropping seat-private knowledge declarations) with staged
   * artifacts and rollback-safe primary auto-connection, serialized on `'manifest:all'`.
   *
   * @param input - Clone parameters.
   * @returns Newly committed seat and updated manifest.
   */
  async cloneSeat(input: CloneSeatInput): Promise<SeatMutationResult> {
    const host = this.ctx.cabinetHost
    return host.writeQueue.run('manifest:all', async () => {
      const manifest = host.getManifest()
      this.assertExpectedRevision(manifest, input.expectedRevision)
      const sourceId = input.sourceSeatId.trim()
      const newId = input.id.trim()
      const displayName = input.displayName.trim()
      const source = host.getSeatById(sourceId)
      if (source === undefined) {
        throw new CabinetDomainError('NOT_FOUND', 404, `Unknown source seat: ${sourceId}`, 'seat_not_found')
      }
      if (!SEAT_ID_RE.test(newId) || manifest.seats.some(s => s.id === newId)) {
        throw new CabinetDomainError('INVALID', 400, `Invalid or duplicate seat id: ${newId}`, 'invalid_seat_id')
      }
      if (displayName === '') {
        throw new CabinetDomainError('INVALID', 400, 'displayName is required.', 'missing_required')
      }
      const clonedRoutingRes = parseRoutingContract(input.routing)
      if (!clonedRoutingRes.ok) {
        throw new CabinetDomainError('INVALID', 400, clonedRoutingRes.error, 'invalid_request')
      }
      const cloned = cloneSeatSafe(source, {
        id: newId,
        displayName,
        // Clone copies no seat-private knowledge files, so `scope:'seat'` paths would be dead (BUG-860 sibling).
        dropSeatKnowledge: true,
        ...(input.roleSummary !== undefined && input.roleSummary.trim() !== '' ? { roleSummary: input.roleSummary.trim() } : {}),
        ...(input.badge !== undefined && input.badge.trim() !== '' ? { badge: sliceBadge(input.badge) } : {}),
        ...(input.color !== undefined && input.color.trim() !== '' ? { color: input.color.trim() } : {}),
        ...(clonedRoutingRes.value !== undefined ? { routing: clonedRoutingRes.value } : {}),
      })
      const staged: Record<string, string> = {
        [SEAT_MANIFEST_FILE]: serializeSeatYaml(cloned),
      }
      const cloneSoul = readBrainFileForClone(host.dataDir, `advisors/${cloned.id}/SOUL.md`)
      if (cloneSoul.kind === 'absent') {
        const srcSoul = readBrainFileForClone(host.dataDir, `advisors/${source.id}/SOUL.md`)
        if (srcSoul.kind === 'ok') staged['SOUL.md'] = srcSoul.content
      }
      const cloneMemory = readBrainFileForClone(host.dataDir, `advisors/${cloned.id}/MEMORY.md`)
      if (cloneMemory.kind === 'absent') {
        staged['MEMORY.md'] = `# ${cloned.displayName} — Memory\n`
      }
      return this.commitNewSeatWithArtifacts({
        host,
        manifest,
        newSeat: cloned,
        autoConnectPrimary: input.autoConnectPrimary !== false,
        stagedFiles: staged,
        postSyncEffort: false,
      })
    })
  }

  private requireSeatForMutation(
    host: CabinetHostService,
    rawSeatId: string,
    expectedRevision: number | undefined,
  ): { readonly manifest: CabinetManifest; readonly seatId: string; readonly existing: SeatSpec } {
    const manifest = host.getManifest()
    this.assertExpectedRevision(manifest, expectedRevision)
    const seatId = rawSeatId.trim()
    const existing = host.getSeatById(seatId)
    if (existing === undefined) {
      throw new CabinetDomainError('NOT_FOUND', 404, `Unknown seat: ${seatId}`, 'seat_not_found')
    }
    return { manifest, seatId, existing }
  }

  /**
   * Toggle an advisor seat's `disabled` flag under `'manifest:all'`, protecting the primary seat
   * and refusing to disable a busy seat.
   *
   * @param input - Toggle parameters.
   * @returns Updated seat and manifest.
   */
  async toggleSeatDisabled(input: ToggleSeatDisabledInput): Promise<SeatUpdateResult> {
    const host = this.ctx.cabinetHost
    return host.writeQueue.run('manifest:all', async () => {
      const { manifest, seatId, existing } = this.requireSeatForMutation(host, input.seatId, input.expectedRevision)
      if (existing.primary === true && existing.disabled !== true) {
        throw new CabinetDomainError('CONFLICT', 409, '主入口席位不可停用。', 'primary_immutable')
      }
      if (existing.disabled !== true) {
        this.assertSeatNotBusy(seatId, existing.displayName, '停用')
      }
      const updated: SeatSpec = { ...existing, disabled: existing.disabled !== true }
      return this.commitUpdatedSeat({
        host,
        manifest,
        seatId,
        existing,
        updated,
        expectedRevision: input.expectedRevision,
        convergedAway: [],
      })
    })
  }

  /**
   * Update an advisor seat's configuration, preset, clearance, capabilities, or knowledge bindings
   * under `'manifest:all'`, preserving BUG-659/827/828/142/381 invariants.
   *
   * @param input - Seat update parameters.
   * @returns Updated seat, manifest, and optional convergence/rotation metadata.
   */
  async updateSeat(input: UpdateSeatInput): Promise<SeatUpdateResult> {
    const host = this.ctx.cabinetHost
    return host.writeQueue.run('manifest:all', async () => {
      const { manifest, seatId, existing } = this.requireSeatForMutation(host, input.seatId, input.expectedRevision)
      const seatBoundaries = { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir }
      let convergedAway: readonly string[] = []
      const nextPreset = input.preset === undefined ? existing.preset : (input.preset as CabinetPresetId)
      const nextClearance = input.clearance === undefined ? existing.clearance : (input.clearance as ClearanceLevel)
      if (!PRESETS.has(nextPreset) || !CLEARANCES.has(nextClearance)) {
        throw new CabinetDomainError('INVALID', 400, 'Invalid preset or clearance.', 'invalid_preset_or_clearance')
      }
      const nextCanDispatch = input.canDispatch !== undefined ? input.canDispatch : existing.canDispatch
      if (existing.primary === true && (nextPreset !== 'cabinet-general' || !nextCanDispatch)) {
        throw new CabinetDomainError(
          'CONFLICT',
          409,
          '主入口席位须保持综合协调档并保留跨席调度权限。',
          'primary_immutable',
        )
      }
      const nextDirs = input.authorizedDirs === undefined
        ? existing.authorizedDirs
        : parseAuthorizedDirs(input.authorizedDirs, seatBoundaries)
      if (nextDirs === undefined) {
        throw new CabinetDomainError('INVALID', 400, 'Invalid authorizedDirs.', 'invalid_authorized_dirs')
      }
      const {
        primary: existingPrimary,
        routing: existingRouting,
        capabilities: existingCaps,
        knowledge: existingKnowledge,
        ...existingWithoutPrimary
      } = existing
      let nextBadge = existing.badge
      if (input.hasBadge === true) {
        if (typeof input.badge !== 'string' || input.badge.trim() === '') {
          throw new CabinetDomainError('INVALID', 400, 'badge must be a non-empty string.')
        }
        nextBadge = sliceBadge(input.badge)
      }
      let nextRouting = existingRouting
      if (input.hasRouting === true) {
        const parsedRouting = parseRoutingContract(input.routing)
        if (!parsedRouting.ok) {
          throw new CabinetDomainError('INVALID', 400, parsedRouting.error, 'invalid_request')
        }
        nextRouting = parsedRouting.value
      }
      let nextCaps: SeatCapabilitiesSpec | undefined
      if (input.hasCapabilities === true) {
        const capRes = validateSeatCapabilities(input.capabilities, nextPreset, seatId)
        if (capRes.kind !== 'ok') {
          throw new CabinetDomainError(
            'INVALID',
            400,
            capRes.kind === 'corrupt' ? capRes.reason : 'Invalid capabilities.',
            'invalid_capabilities',
          )
        }
        nextCaps = capRes.value
      } else {
        nextCaps = nextPreset !== existing.preset
          ? clampCapabilitiesForPreset(existingCaps, nextPreset)
          : existingCaps
      }
      // BUG-659: tier switch converges deny list instead of failing; same-tier edits stay strict.
      if (nextPreset !== existing.preset && nextCaps?.tools?.disableNativeTools !== undefined) {
        const stale = unsupportedNativeToolNames(this.ctx, nextPreset, nextCaps)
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
      const unsupported = unsupportedNativeToolNames(this.ctx, nextPreset, nextCaps)
      if (unsupported.length > 0) {
        throw new CabinetDomainError(
          'INVALID',
          400,
          `disableNativeTools cannot restrict non-inherited or unavailable tool(s) on ${nextPreset}: ${unsupported.join(', ')}; `
            + 'use dedicated capability switches for host tools or select tools inherited by this tier.',
          'invalid_capabilities',
        )
      }
      // BUG-827 / BUG-828: compare effective capability surface instead of raw partial fields.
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
        const blank = await blankSeatSession(this.ctx, currentSessionId)
        if (blank !== true) {
          throw new CabinetDomainError(
            'CONFLICT',
            409,
            '能力/密级变更需要先为该席位开启新篇章；当前活会话仍在使用旧能力。',
            'rotation_required',
          )
        }
      }
      let nextKnowledge: readonly KnowledgeCollectionSpec[] | undefined
      if (input.hasKnowledge === true) {
        const kbRes = validateSeatKnowledge(input.knowledge, nextPreset, nextClearance, seatId, seatBoundaries)
        if (kbRes.kind !== 'ok') {
          throw new CabinetDomainError(
            'INVALID',
            400,
            kbRes.kind === 'corrupt' ? kbRes.reason : 'Invalid knowledge collections.',
            'invalid_knowledge',
          )
        }
        nextKnowledge = kbRes.value
      } else if (existingKnowledge !== undefined) {
        nextKnowledge = nextPreset === 'cabinet-external' || nextClearance === 'internal'
          ? existingKnowledge.filter(k => k.classification !== 'confidential')
          : existingKnowledge
      }
      const updated: SeatSpec = {
        ...existingWithoutPrimary,
        ...(nextPreset === 'cabinet-general' && existingPrimary === true ? { primary: true } : {}),
        displayName: input.displayName !== undefined && input.displayName.trim() !== '' ? input.displayName.trim() : existing.displayName,
        roleSummary: input.roleSummary !== undefined ? input.roleSummary.trim() : existing.roleSummary,
        preset: nextPreset,
        clearance: nextClearance,
        canDispatch: nextCanDispatch,
        canConsult: input.canConsult !== undefined ? [...input.canConsult] : existing.canConsult,
        authorizedDirs: nextDirs,
        ...(input.skills !== undefined ? { skills: [...input.skills] } : {}),
        ...(nextRouting !== undefined ? { routing: nextRouting } : {}),
        ...(nextCaps !== undefined ? { capabilities: nextCaps } : {}),
        ...(nextKnowledge !== undefined && nextKnowledge.length > 0 ? { knowledge: nextKnowledge } : {}),
        badge: nextBadge,
        color: input.color !== undefined && input.color.trim() !== '' ? input.color.trim() : existing.color,
      }
      return this.commitUpdatedSeat({
        host,
        manifest,
        seatId,
        existing,
        updated,
        expectedRevision: input.expectedRevision,
        convergedAway,
      })
    })
  }

  private async commitUpdatedSeat(params: {
    readonly host: CabinetHostService
    readonly manifest: CabinetManifest
    readonly seatId: string
    readonly existing: SeatSpec
    readonly updated: SeatSpec
    readonly expectedRevision: number | undefined
    readonly convergedAway: readonly string[]
  }): Promise<SeatUpdateResult> {
    const { host, manifest, seatId, existing, expectedRevision, convergedAway } = params
    let updated = params.updated
    const presetChanged = updated.preset !== existing.preset
    const securityChanged = updated.clearance !== existing.clearance
      || JSON.stringify(updated.authorizedDirs) !== JSON.stringify(existing.authorizedDirs)
      || JSON.stringify(updated.capabilities) !== JSON.stringify(existing.capabilities)
      || JSON.stringify(updated.knowledge) !== JSON.stringify(existing.knowledge)
    if ((presetChanged || securityChanged) && updated.disabled !== true && existing.currentSessionId !== undefined) {
      this.assertSeatNotBusy(seatId, existing.displayName, '修改能力档位或安全边界')
    }
    let archivedDisabledSid: string | undefined
    if (presetChanged && updated.disabled === true && updated.currentSessionId !== undefined) {
      archivedDisabledSid = updated.currentSessionId
      const { currentSessionId: _dropped, ...withoutSid } = updated
      updated = withoutSid
    }
    const nextSeats = manifest.seats.map(s => (s.id === seatId ? updated : s))
    const rejection = seatCandidateRejection({ ...manifest, seats: nextSeats })
    if (rejection !== undefined) {
      throw new CabinetDomainError('INVALID', 400, rejection)
    }
    host.commitManifest({ ...manifest, seats: nextSeats }, expectedRevision ?? manifest.revision)
    try {
      syncSeatYamlIfTracked(host.dataDir, updated)
    } catch (err) {
      this.restoreSeatSpec(host, seatId, existing)
      throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
    }
    host.refreshSeatSnapshot(seatId, `Updated advisor seat "${updated.displayName}" (${updated.id})`)
    if (archivedDisabledSid !== undefined) {
      const registry = this.ctx.get('workspaceRegistry')
      if (typeof registry?.archiveSession === 'function') {
        await registry.archiveSession(SessionId(archivedDisabledSid), { stopActivity: true }).catch((err: unknown) => {
          this.log.warn(`archiveSession failed for disabled seat=${seatId} session=${archivedDisabledSid}: ${formatErr(err)}`)
        })
      }
      await this.syncRoutineSchedules().catch((err: unknown) => {
        this.log.warn(`syncRoutineSchedules failed after seat=${seatId} preset change: ${formatErr(err)}`)
      })
    }
    let presetSync: { readonly rotated: boolean; readonly outcome?: SeatRotationOutcome } | undefined
    if (presetChanged && updated.disabled !== true && updated.currentSessionId !== undefined) {
      try {
        presetSync = await this.syncSeatPresetOrRotateDep(seatId)
      } catch (err) {
        const restored = this.restoreSeatSpec(host, seatId, existing)
        if (!restored) {
          this.log.error(
            `seat=${seatId} may still advertise a preset that diverges from its bound session; manual review required`,
          )
        }
        throw err
      }
    }
    if (updated.displayName !== existing.displayName && !presetSync?.rotated && updated.currentSessionId !== undefined) {
      const sc = this.ctx.get('sessionController')
      if (sc !== undefined) {
        await sc.rename({ sessionId: SessionId(updated.currentSessionId), title: updated.displayName }).catch((err: unknown) => {
          this.log.warn(`sessionController.rename failed for seat=${seatId} session=${updated.currentSessionId}: ${formatErr(err)}`)
        })
      }
    }
    if (updated.disabled !== true && updated.currentSessionId === undefined) {
      await this.reconcileSeats()
    }
    if (updated.disabled !== existing.disabled) {
      await this.syncRoutineSchedules().catch((err: unknown) => {
        this.log.warn(`syncRoutineSchedules failed after seat=${seatId} disabled change: ${formatErr(err)}`)
      })
    }
    this.syncDispatchTools()
    await this.syncSeatEffort(seatId)
    return {
      seat: host.getSeatById(seatId),
      manifest: host.getManifest(),
      ...(convergedAway.length > 0 ? { convergedDisableNativeTools: convergedAway } : {}),
      ...(presetSync?.rotated ? { rotated: true, outcome: presetSync.outcome } : {}),
    }
  }

  /**
   * V3 D2 Reconciliation (single-flight):
   * - Binds any already-persisted seat sessions;
   * - Creates and uniquely pins ONLY the declarative `primary` seat if it has no session yet;
   * - Leaves non-primary specialist seats lazy until first `cabinet_ask` or `ensureSeatSession()`.
   */
  async reconcileSeats(): Promise<void> {
    if (this.reconcileInFlight !== undefined) return this.reconcileInFlight
    const run = this.runReconcileSeats().finally(() => {
      if (this.reconcileInFlight === run) this.reconcileInFlight = undefined
    })
    this.reconcileInFlight = run
    return run
  }

  private async runReconcileSeats(): Promise<void> {
    this.lastReconcileError = undefined
    const host = this.ctx.cabinetHost
    let manifest = host.getManifest()
    if (manifest.seats.length === 0) return

    ensureWorkspaceDirectory(host.deskDir)
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')

    const primarySeat = resolvePrimarySeat(manifest)
    const archivedSet = new Set((this.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
    let changed = false
    const updatedSeats: SeatSpec[] = []
    const createdBindings = new Map<string, string>()
    const clearedArchived = new Set<string>()

    for (const seat of manifest.seats) {
      if (seat.disabled === true) {
        updatedSeats.push(seat)
        continue
      }
      if (seat.currentSessionId !== undefined && !archivedSet.has(seat.currentSessionId)) {
        host.bindSeatSession(seat.id, seat.currentSessionId, host.deskDir)
        updatedSeats.push(seat)
        continue
      }
      if (seat.currentSessionId !== undefined && archivedSet.has(seat.currentSessionId)) {
        this.log.warn(`seat=${seat.id} persisted session=${seat.currentSessionId} was archived; healing binding`)
        clearedArchived.add(seat.id)
        changed = true
      }
      if (primarySeat === undefined || seat.id !== primarySeat.id) {
        if (clearedArchived.has(seat.id)) {
          const { currentSessionId: _dropped, ...rest } = seat
          updatedSeats.push(rest)
        } else {
          updatedSeats.push(seat)
        }
        continue
      }
      const preSid = SessionId(`session-${randomUUID()}`)
      host.bindSeatSession(seat.id, String(preSid), host.deskDir)
      const created = await this.ctx.sessionController.create({
        workspaceId: ws.id,
        agentPreset: seat.preset,
        sessionId: preSid,
      })
      await this.ctx.sessionController.rename({
        sessionId: created.sessionId,
        title: seat.displayName,
      })
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
      const sid = String(created.sessionId)
      host.bindSeatSession(seat.id, sid, host.deskDir)
      updatedSeats.push({ ...seat, currentSessionId: sid })
      createdBindings.set(seat.id, sid)
      changed = true
    }

    if (changed) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        manifest = host.getManifest()
        const seats = manifest.seats.map((seat) => {
          const sid = createdBindings.get(seat.id)
          if (sid !== undefined && (seat.currentSessionId === undefined || clearedArchived.has(seat.id))) {
            return { ...seat, currentSessionId: sid }
          }
          if (clearedArchived.has(seat.id)) {
            const { currentSessionId: _dropped, ...rest } = seat
            return rest
          }
          return seat
        })
        try {
          manifest = host.commitManifest({ ...manifest, deskDir: host.deskDir, seats }, manifest.revision)
          break
        } catch (err) {
          if (err instanceof RevisionConflictError && attempt < 3) continue
          for (const orphanSid of createdBindings.values()) {
            await this.ctx.workspaceRegistry.archiveSession(SessionId(orphanSid), { stopActivity: true }).catch((archErr: unknown) => {
              this.log.warn(`reconcileSeats orphan cleanup failed (${orphanSid}): ${archErr instanceof Error ? archErr.message : String(archErr)}`)
            })
            host.clearSessionSnapshot(orphanSid)
          }
          throw err
        }
      }
    }
    await this.pruneStaleCabinetWorkspaces(String(ws.id))
    this.syncDispatchTools()
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed: ${err instanceof Error ? err.message : String(err)}`)
    })
    try {
      this.reconcileActiveMatters()
    } catch (err) {
      this.log.warn(`reconcileActiveMatters failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /**
   * Unarchive any active enabled seat session that was archived externally at runtime
   * (e.g. via leaked native shortcuts / IPC), preventing permanent primary/seat lockout (BUG-396).
   */
  async healProtectedArchivedSeats(archivedSessionIds?: readonly unknown[]): Promise<void> {
    if (this.relocateInFlight !== undefined) return
    const wsReg = this.ctx.get('workspaceRegistry')
    if (wsReg === undefined) return
    const archived = new Set((archivedSessionIds ?? wsReg.archivedSessionIds).map(String))
    if (archived.size === 0) return
    const manifest = this.ctx.cabinetHost.getManifest()
    const primaryId = resolvePrimarySeat(manifest)?.id
    for (const seat of manifest.seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      if (this.rotatingSeats.has(seat.id)) continue
      if (!archived.has(seat.currentSessionId)) continue
      const sid = SessionId(seat.currentSessionId)
      this.log.warn(`protecting active seat=${seat.id} session=${seat.currentSessionId} from accidental archive`)
      await wsReg.unarchiveSession(sid).catch((err: unknown) => {
        this.log.warn(`failed to unarchive protected seat=${seat.id}: ${err instanceof Error ? err.message : String(err)}`)
      })
      if (seat.id === primaryId && typeof wsReg.pinSession === 'function') {
        await wsReg.pinSession(sid).catch(() => {})
      }
    }
  }

  /** Lazy-create (or return existing unarchived) native root session for any enabled seat (single-flight). */
  async ensureSeatSession(seatId: string): Promise<string> {
    const existingFlight = this.ensuringSeats.get(seatId)
    if (existingFlight !== undefined) return existingFlight
    const run = this.runEnsureSeatSession(seatId).finally(() => {
      if (this.ensuringSeats.get(seatId) === run) this.ensuringSeats.delete(seatId)
    })
    this.ensuringSeats.set(seatId, run)
    return run
  }

  private async runEnsureSeatSession(seatId: string): Promise<string> {
    const host = this.ctx.cabinetHost
    const initial = host.getSeatById(seatId)
    if (initial === undefined || initial.disabled === true) {
      throw new Error(`Unknown or disabled seat "${seatId}".`)
    }
    if (
      initial.currentSessionId !== undefined
      && !this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(initial.currentSessionId))
    ) {
      host.bindSeatSession(initial.id, initial.currentSessionId, host.deskDir)
      return initial.currentSessionId
    }

    ensureWorkspaceDirectory(host.deskDir)
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')
    const preSid = SessionId(`session-${randomUUID()}`)
    host.bindSeatSession(initial.id, String(preSid), host.deskDir)
    const created = await this.ctx.sessionController.create({
      workspaceId: ws.id,
      agentPreset: initial.preset,
      sessionId: preSid,
    })
    await this.ctx.sessionController.rename({
      sessionId: created.sessionId,
      title: initial.displayName,
    })
    if (this.isPrimarySeatId(seatId)) {
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
    }
    const sid = String(created.sessionId)

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const latest = host.getManifest()
      const idx = latest.seats.findIndex(s => s.id === seatId)
      const current = latest.seats[idx]
      if (current === undefined) throw new Error(`Seat "${seatId}" was removed during lazy wake.`)
      if (
        current.currentSessionId !== undefined
        && !this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(current.currentSessionId))
      ) {
        await this.ctx.workspaceRegistry.archiveSession(created.sessionId).catch(() => {})
        host.bindSeatSession(current.id, current.currentSessionId, host.deskDir)
        return current.currentSessionId
      }
      const nextSeats = latest.seats.map((s, i) => (i === idx ? { ...s, currentSessionId: sid } : s))
      try {
        host.commitManifest({ ...latest, deskDir: host.deskDir, seats: nextSeats }, latest.revision)
        break
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
        await this.ctx.workspaceRegistry.archiveSession(created.sessionId).catch(() => {})
        throw err
      }
    }

    host.bindSeatSession(seatId, sid, host.deskDir)
    this.log.info(`lazy-woke seat=${seatId} session=${sid}`)
    this.syncDispatchTools()
    return sid
  }

  private async pruneStaleCabinetWorkspaces(keepWorkspaceId: string): Promise<void> {
    const wsReg = this.ctx.get('workspaceRegistry')
    if (wsReg === undefined) return
    if (typeof wsReg.list !== 'function') return
    const archived = new Set((isUnknownArray(wsReg.archivedSessionIds) ? wsReg.archivedSessionIds : []).map(String))
    const pinned = new Set((isUnknownArray(wsReg.pinnedSessionIds) ? wsReg.pinnedSessionIds : []).map(String))
    const manifest = this.ctx.cabinetHost.getManifest()
    const primarySid = resolvePrimarySeat(manifest)?.currentSessionId
    const activeSeatSids = new Set(
      manifest.seats.flatMap(s => (s.disabled !== true && s.currentSessionId !== undefined ? [s.currentSessionId] : [])),
    )
    const cabinetWorkspaces = wsReg.list().filter(w => w.title === '私人幕僚台' || w.title === '高管幕僚台')
    for (const ws of cabinetWorkspaces) {
      const wsId = String(ws.id)
      const sids = (isUnknownArray(ws.sessionIds) ? ws.sessionIds : []).map(String)
      if (typeof wsReg.unpinSession === 'function') {
        for (const sid of sids) {
          if (sid !== primarySid && pinned.has(sid)) {
            await wsReg.unpinSession(SessionId(sid)).catch((err: unknown) => {
              this.log.warn(`failed to unpin stale session=${sid}: ${err instanceof Error ? err.message : String(err)}`)
              return false
            })
          }
        }
      }
      if (wsId === keepWorkspaceId || typeof wsReg.delete !== 'function') continue
      if (!sids.some(sid => activeSeatSids.has(sid)) && sids.every(sid => archived.has(sid))) {
        await wsReg.delete(ws.id).catch((err: unknown) => {
          this.log.warn(`failed to delete stale workspace=${wsId}: ${err instanceof Error ? err.message : String(err)}`)
          return false
        })
      }
    }
  }

  /** Align a bound seat's native session with its updated `preset` (in-place if blank, else 6-step rotate). */
  async syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    const host = this.ctx.cabinetHost
    const seat = host.getSeatById(seatId)
    if (seat === undefined || seat.disabled === true || seat.currentSessionId === undefined) {
      return { rotated: false }
    }
    const sid = seat.currentSessionId
    const live = this.ctx.agents.list().find(a => String(a.id) === sid)
    if (live !== undefined) {
      const own = await live.session.readEvents(live.session.inheritedEventCount)
      const hasStarted = own.some(e => (e as { type?: string }).type === 'turn/start')
      if (!hasStarted) {
        const ap = getOptionalCtxService(this.ctx, 'agentPresets') as { select?: (a: Agent, p: string) => Promise<string> } | undefined
        if (typeof ap?.select === 'function') {
          try {
            await ap.select(live, seat.preset)
            host.notifySessionPresetChanged(sid, seat.preset)
            this.syncDispatchTools(sid)
            return { rotated: false }
          } catch {
            // Fall through to 6-step rotation
          }
        }
      }
    }
    const outcome = await this.rotateSeat(seatId)
    return { rotated: true, outcome }
  }

  private buildRotationPorts(opts: {
    readonly fallbackSeatId?: string
    readonly archiveErrorMode: 'rotate' | 'relocate'
    readonly onWorkspaceEnsured?: (workspaceId: string) => void
    readonly onManifestCommitted: (committed: ReturnType<SeatLifecycleDeps['ctx']['cabinetHost']['commitManifest']>) => void
  }): Parameters<typeof executeSeatRotation>[0] {
    const host = this.ctx.cabinetHost
    const hooks = this.brainHooks
    return {
      readManifest: () => host.getManifest(),
      ensureWorkspace: async (dir) => {
        const ws = await this.ctx.workspaceRegistry.create(dir, '私人幕僚台')
        const id = String(ws.id)
        opts.onWorkspaceEnsured?.(id)
        return { id }
      },
      createSession: async ({ workspaceId, agentPreset, seatId }) => {
        const preSid = SessionId(`session-${randomUUID()}`)
        host.bindSeatSession(seatId, String(preSid), host.deskDir)
        const res = await this.ctx.sessionController.create({
          workspaceId: WorkspaceId(workspaceId),
          agentPreset,
          sessionId: preSid,
        })
        return { sessionId: String(res.sessionId) }
      },
      renameSession: async ({ sessionId, title }) => {
        await this.ctx.sessionController.rename({ sessionId: SessionId(sessionId), title })
      },
      pinSession: async (sessionId, seat) => {
        const targetId = seat?.id ?? opts.fallbackSeatId
        if (targetId !== undefined && this.isPrimarySeatId(targetId)) {
          await this.ctx.workspaceRegistry.pinSession(SessionId(sessionId))
        }
      },
      listSchedules: async sessionId => listLiveSchedulesForSession(this.ctx.schedule, sessionId),
      createSchedule: async (sessionId, payload) => {
        const created = await createScheduleForSession(this.ctx.schedule, sessionId, {
          title: payload.title,
          prompt: payload.prompt,
          timing: payload.timing,
        })
        return { id: String(created.id) }
      },
      deleteSchedule: async ({ id }) => deleteScheduleById(this.ctx.schedule, id),
      retargetSchedule: async ({ id, toSessionId }) => retargetScheduleToSession(this.ctx.schedule, id, toSessionId),
      archiveSession: async (sessionId) => {
        if (opts.archiveErrorMode === 'relocate') {
          await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId)).catch((err: unknown) => {
            this.log.warn(`archiveSession failed during relocate (${sessionId}): ${err instanceof Error ? err.message : String(err)}`)
          })
          return
        }
        try {
          await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId))
        } catch (err) {
          if (err instanceof Error && err.name === 'WorkspaceActiveSessionError') {
            this.log.warn(`archiveSession skipped on old session ${sessionId} after rotation commit: ${err.message}`)
          } else {
            this.log.warn(`archiveSession failed on old session ${sessionId} after rotation commit: ${err instanceof Error ? err.message : String(err)}`)
          }
        }
      },
      saveManifest: (nextManifest, expectedRevision) => {
        const committed = host.commitManifest(nextManifest, expectedRevision)
        opts.onManifestCommitted(committed)
        return committed
      },
      ...(hooks !== undefined ? {
        onBeforeRotate: async (seat, oldSessionId) => {
          const live = this.ctx.agents.list().find(a => String(a.id) === oldSessionId)
          if (live !== undefined) {
            await hooks.consolidateSessionNow(live, seat, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
          }
        },
      } : {}),
    }
  }

  /** Rotate one seat onto a fresh native root session (or relocate it to a new clean deskDir). */
  async rotateSeat(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    if (this.rotatingSeats.has(seatId)) {
      throw new Error('该席位正在开启新篇章，请等待当前轮转完成。')
    }
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成后再轮转席位。')
    }
    const busy = this.isSeatBusy(seatId)
    if (busy.busy) {
      throw new Error(`席位 "${seatId}" 当前正在执行任务或等待审批（${busy.reason ?? 'busy'}），请完成后再轮转。`)
    }
    this.rotatingSeats.add(seatId)
    try {
      const host = this.ctx.cabinetHost
      const destDir = targetDeskDir ?? host.deskDir
      const check = validateDeskDir(destDir, {
        dshHome: host.dshHome,
        userHome: host.userHome,
        packageDir: host.packageDir,
        dataDir: host.dataDir,
      })
      if (!check.ok) {
        throw new Error(check.error)
      }
      ensureWorkspaceDirectory(check.canonicalPath)
      ensureDeskBoundaryMarker(check.canonicalPath)

      const canonicalTarget = check.canonicalPath
      const outcome = await executeSeatRotation(
        this.buildRotationPorts({
          fallbackSeatId: seatId,
          archiveErrorMode: 'rotate',
          onManifestCommitted: (committed) => {
            const seat = committed.seats.find(s => s.id === seatId)
            if (seat?.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, canonicalTarget)
            }
          },
        }),
        {
          manifest: host.getManifest(),
          seatId,
          targetDeskDir: canonicalTarget,
        },
      )
      this.syncDispatchTools()
      const rotatedSession = this.ctx.agents.get(SessionId(outcome.newSessionId))?.session
        ?? (outcome.oldSessionId !== undefined ? this.ctx.agents.get(SessionId(outcome.oldSessionId))?.session : undefined)
      if (rotatedSession !== undefined) {
        recordCabinetTrace(rotatedSession, 'plugin:cabinet/lifecycle', {
          op: 'seat_rotate',
          seatId,
          sessionId: outcome.newSessionId,
          detail: outcome.oldSessionId !== undefined ? `from=${outcome.oldSessionId}` : 'fresh',
        })
      }
      await this.syncRoutineSchedules().catch((err: unknown) => {
        this.log.warn(`syncRoutineSchedules failed after rotateSeat(${seatId}): ${err instanceof Error ? err.message : String(err)}`)
      })
      return outcome
    } finally {
      this.rotatingSeats.delete(seatId)
    }
  }

  /** BUG-437: files copied by the last `relocateDeskDir` (the old desk is kept as a snapshot). */
  getLastDeskMigration(): { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined {
    return this.lastDeskMigration
  }

  /**
   * BUG-437:「搬家」must actually carry the desk contents. Copy every top-level entry (except the
   * boundary marker) into the new desk without overwriting anything there; the old desk stays
   * untouched as a recoverable snapshot. Symlinks and non-file entries are counted as skipped.
   */
  private migrateDeskContents(
    oldDeskDir: string,
    newDeskDir: string,
  ): { readonly migratedFiles: number; readonly skippedConflicts: number } {
    return migrateDeskContents(oldDeskDir, newDeskDir)
  }

  /** Relocate active seats (primary + materialized specialists) to a brand-new clean desk directory atomically. */
  async relocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成。')
    }
    if (this.rotatingSeats.size > 0) {
      throw new Error('有席位正在开启新篇章，请等待轮转完成后再搬家。')
    }
    const run = this.runRelocateDeskDir(newDeskDir).finally(() => {
      if (this.relocateInFlight === run) this.relocateInFlight = undefined
    })
    this.relocateInFlight = run
    return run
  }

  private async runRelocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    const host = this.ctx.cabinetHost
    const check = validateDeskDir(newDeskDir, {
      dshHome: host.dshHome,
      userHome: host.userHome,
      packageDir: host.packageDir,
      dataDir: host.dataDir,
    })
    if (!check.ok) {
      throw new Error(check.error)
    }
    const canonicalPath = check.canonicalPath
    const currentDesk = validateDeskDir(host.deskDir, {
      dshHome: host.dshHome,
      userHome: host.userHome,
      packageDir: host.packageDir,
      dataDir: host.dataDir,
    })
    if (currentDesk.ok && currentDesk.canonicalPath === canonicalPath) return []
    // BUG-845: matter status is the single source of truth — an active matter whose session was just
    // archived (async closeAndArchiveMatter still in flight) must still block the move. Check before
    // reconcileActiveMatters(), which would otherwise auto-archive archived-session matters mid-call.
    const liveMatters = host.getMatters().filter(isActiveMatter)
    if (liveMatters.length > 0) {
      throw new Error(`还有 ${liveMatters.length} 件在办事项仍绑定当前工作台（${liveMatters.map(m => m.title).slice(0, 3).join('、')}）。请先办完归档或等待完成后再搬家。`)
    }
    try {
      this.reconcileActiveMatters()
    } catch (err) {
      this.log.warn(`reconcileActiveMatters failed before desk relocate: ${err instanceof Error ? err.message : String(err)}`)
    }

    for (const seat of host.getManifest().seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      const busy = this.isAgentBusy(seat.currentSessionId)
      if (busy.busy) {
        throw new Error(`席位「${seat.displayName}」正在执行任务或等待审批，请完成后再搬家工作台。`)
      }
    }

    ensureWorkspaceDirectory(canonicalPath)
    this.lastDeskMigration = this.migrateDeskContents(host.deskDir, canonicalPath)
    ensureDeskBoundaryMarker(canonicalPath)
    let targetWorkspaceId: string | undefined

    const outcomes = await executeDeskRelocation(
      this.buildRotationPorts({
        archiveErrorMode: 'relocate',
        onWorkspaceEnsured: (wsId) => { targetWorkspaceId = wsId },
        onManifestCommitted: (committed) => {
          for (const seat of committed.seats) {
            if (seat.disabled !== true && seat.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, canonicalPath)
            }
          }
        },
      }),
      {
        manifest: host.getManifest(),
        targetDeskDir: canonicalPath,
      },
    )

    const keepWsId = targetWorkspaceId ?? String((await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')).id)
    await this.pruneStaleCabinetWorkspaces(keepWsId)
    this.rebindInboxWatcher(host.deskDir)
    this.syncDispatchTools()
    const relocatedSession = outcomes
      .map(o => this.ctx.agents.get(SessionId(o.newSessionId))?.session)
      .find((s): s is NonNullable<typeof s> => s !== undefined)
      ?? this.ctx.agents.list()[0]?.session
    if (relocatedSession !== undefined) {
      recordCabinetTrace(relocatedSession, 'plugin:cabinet/lifecycle', {
        op: 'desk_relocate',
        sessionId: String(relocatedSession.id),
        detail: `${canonicalPath} (seats=${outcomes.length})`,
      })
    }
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed after relocateDeskDir: ${err instanceof Error ? err.message : String(err)}`)
    })
    return outcomes
  }
}
