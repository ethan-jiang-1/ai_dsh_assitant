/**
 * Pure validation, transaction-planning, and rollback-plan kernel for `SeatLifecycleCoordinator`.
 *
 * Isolates every seat CRUD, capability-clamping, preset-switch, primary-protection, and
 * rollback invariant from Cordis, DSH, and disk staging I/O.
 *
 * @module src/core/roster/seat-state-kernel
 */
import { isAbsolute } from 'node:path'
import { isForbiddenAuthorizedDir, resolveCanonicalSync } from '../ifc/paths.ts'
import { HOST_OWN_TOOLS } from '../ifc/tool-catalog.ts'
import { validateSeatKnowledge } from '../knowledge/catalog.ts'
import type {
  AuthorizedDir,
  CabinetManifest,
  CabinetPresetId,
  ClearanceLevel,
  KnowledgeClassification,
  KnowledgeCollectionSpec,
  KnowledgeTrust,
  SeatCapabilitiesSpec,
  SeatRoutingContract,
  SeatSpec,
} from '../types.ts'
import {
  effectiveCapabilityRotationSignature,
  resolveEffectiveCapabilities,
  restrictableNativeToolsForPreset,
  validateSeatCapabilities,
} from './capabilities.ts'
import { SEAT_MANIFEST_FILE, serializeSeatYaml } from './pack.ts'
import {
  SEAT_ID_RE,
  cloneSeatSafe,
  expandHomePrefix,
  resolvePrimarySeat,
  validateCabinetManifest,
} from './store.ts'
import { KNOWLEDGE_CLASSIFICATIONS, KNOWLEDGE_TRUST_LEVELS } from './types.ts'

const PRESETS: ReadonlySet<CabinetPresetId> = new Set<CabinetPresetId>([
  'cabinet-general',
  'cabinet-external',
  'cabinet-sealed',
])

const CLEARANCES: ReadonlySet<ClearanceLevel> = new Set<ClearanceLevel>([
  'internal',
  'confidential',
])

export type SeatKernelErrorCode =
  | 'revision_conflict'
  | 'invalid_seat_id'
  | 'invalid_preset_or_clearance'
  | 'invalid_authorized_dirs'
  | 'invalid_capabilities'
  | 'invalid_knowledge'
  | 'invalid_request'
  | 'missing_required'
  | 'seat_not_found'
  | 'primary_immutable'
  | 'seat_busy'
  | 'rotation_required'

export interface SeatKernelFailure {
  readonly ok: false
  readonly code: 'INVALID' | 'NOT_FOUND' | 'CONFLICT'
  readonly status: 400 | 404 | 409
  readonly message: string
  readonly errorCode?: SeatKernelErrorCode
}

export interface SeatBoundaries {
  readonly userHome: string
  readonly dshHome: string
  readonly dataDir: string
}

function fail(
  code: SeatKernelFailure['code'],
  status: SeatKernelFailure['status'],
  message: string,
  errorCode?: SeatKernelErrorCode,
): SeatKernelFailure {
  return { ok: false, code, status, message, ...(errorCode !== undefined ? { errorCode } : {}) }
}

/**
 * Validate and canonicalize API-supplied `authorizedDirs` with the loader's realpath boundaries
 * (BUG-163, BUG-360, BUG-686).
 */
export function parseAuthorizedDirsInput(
  raw: unknown,
  boundaries: SeatBoundaries,
): readonly AuthorizedDir[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: AuthorizedDir[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
    const rec = item as Record<string, unknown>
    if (typeof rec.path !== 'string' || rec.path.trim() === '') return undefined
    if (rec.mode !== 'read' && rec.mode !== 'read-write') return undefined
    const expanded = expandHomePrefix(rec.path.trim(), boundaries.userHome)
    if (!isAbsolute(expanded)) return undefined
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

export type RoutingContractParseResult =
  | { readonly ok: true; readonly value: SeatRoutingContract | undefined }
  | { readonly ok: false; readonly error: string }

export function parseRoutingContractInput(raw: unknown): RoutingContractParseResult {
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
  const typicalOutputs = (rawOutputs as string[] | undefined)?.map(v => v.trim()).filter(v => v !== '')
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

export function sliceSeatBadge(raw: string, maxGraphemes = 4): string {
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

/** BUG-148: clamp tier-specific capability flags during a preset switch. */
export function clampCapabilitiesForPreset(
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

export function findUnsupportedNativeTools(
  preset: CabinetPresetId,
  caps: SeatCapabilitiesSpec | undefined,
  liveToolNames: readonly string[],
): readonly string[] {
  const names = caps?.tools?.disableNativeTools ?? []
  if (names.length === 0) return []
  const allowed = new Set<string>(restrictableNativeToolsForPreset(preset))
  for (const name of liveToolNames) allowed.add(name)
  for (const ownTool of HOST_OWN_TOOLS) allowed.delete(ownTool)
  allowed.delete('run_code')
  return names.filter(name => !allowed.has(name))
}

function candidateRejection(candidate: unknown): string | undefined {
  const validated = validateCabinetManifest(candidate)
  if (validated.kind === 'ok') return undefined
  return `refusing to write invalid cabinet.yaml: ${validated.kind === 'corrupt' ? validated.reason : validated.kind}`
}

function assertRevision(manifest: CabinetManifest, expectedRevision: number | undefined): SeatKernelFailure | undefined {
  if (expectedRevision !== undefined && expectedRevision !== manifest.revision) {
    return fail(
      'CONFLICT',
      409,
      `Cabinet manifest revision mismatch: expected ${expectedRevision}, current ${manifest.revision}.`,
      'revision_conflict',
    )
  }
  return undefined
}

export function planConnectSeatToPrimary(
  seats: readonly SeatSpec[],
  newSeatId: string,
  autoConnectEnabled: boolean,
): { readonly seats: readonly SeatSpec[]; readonly updatedPrimary?: SeatSpec } {
  if (!autoConnectEnabled) return { seats }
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

export interface CreateSeatPlanInput {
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

export interface PlannedNewSeatTransaction {
  readonly ok: true
  readonly nextSeat: SeatSpec
  readonly candidateManifest: CabinetManifest
  readonly updatedPrimary?: SeatSpec
  readonly stagedFiles: Readonly<Record<string, string>>
}

export function planCreateSeatTransaction(
  manifest: CabinetManifest,
  input: CreateSeatPlanInput,
  ctx: {
    readonly boundaries: SeatBoundaries
    readonly autoConnectEnabled: boolean
    readonly liveToolNames: readonly string[]
  },
): SeatKernelFailure | PlannedNewSeatTransaction {
  const revErr = assertRevision(manifest, input.expectedRevision)
  if (revErr !== undefined) return revErr
  const id = input.id.trim()
  const displayName = input.displayName.trim()
  const roleSummary = input.roleSummary?.trim() ?? ''
  const preset = input.preset as CabinetPresetId
  const clearance = input.clearance as ClearanceLevel
  if (!SEAT_ID_RE.test(id) || manifest.seats.some(s => s.id === id)) {
    return fail('INVALID', 400, `Invalid or duplicate seat id: ${id}`, 'invalid_seat_id')
  }
  if (displayName === '' || !PRESETS.has(preset) || !CLEARANCES.has(clearance)) {
    return fail('INVALID', 400, 'displayName, valid preset, and valid clearance are required.', 'invalid_preset_or_clearance')
  }
  const authorizedDirs = input.authorizedDirs === undefined
    ? []
    : parseAuthorizedDirsInput(input.authorizedDirs, ctx.boundaries)
  if (authorizedDirs === undefined) {
    return fail('INVALID', 400, 'Invalid authorizedDirs.', 'invalid_authorized_dirs')
  }
  let nextCaps: SeatCapabilitiesSpec | undefined
  if (input.capabilities !== undefined) {
    const capRes = validateSeatCapabilities(input.capabilities, preset, id)
    if (capRes.kind !== 'ok') {
      return fail('INVALID', 400, capRes.kind === 'corrupt' ? capRes.reason : 'Invalid capabilities.', 'invalid_capabilities')
    }
    nextCaps = capRes.value
  }
  const unsupported = findUnsupportedNativeTools(preset, nextCaps, ctx.liveToolNames)
  if (unsupported.length > 0) {
    return fail(
      'INVALID',
      400,
      `disableNativeTools cannot restrict non-inherited or unavailable tool(s) on ${preset}: ${unsupported.join(', ')}; `
        + 'use dedicated capability switches for host tools or select tools inherited by this tier.',
      'invalid_capabilities',
    )
  }
  let nextKnowledge: readonly KnowledgeCollectionSpec[] | undefined
  if (input.knowledge !== undefined) {
    const kbRes = validateSeatKnowledge(input.knowledge, preset, clearance, id, ctx.boundaries)
    if (kbRes.kind !== 'ok') {
      return fail('INVALID', 400, kbRes.kind === 'corrupt' ? kbRes.reason : 'Invalid knowledge collections.', 'invalid_knowledge')
    }
    nextKnowledge = kbRes.value
  }
  const routingRes = parseRoutingContractInput(input.routing)
  if (!routingRes.ok) return fail('INVALID', 400, routingRes.error, 'invalid_request')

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
    badge: input.badge !== undefined && input.badge.trim() !== '' ? sliceSeatBadge(input.badge) : sliceSeatBadge(displayName, 1),
    color: input.color !== undefined && input.color.trim() !== '' ? input.color.trim() : '#0f766e',
    ...(routingRes.value !== undefined ? { routing: routingRes.value } : {}),
    ...(nextCaps !== undefined ? { capabilities: nextCaps } : {}),
    ...(nextKnowledge !== undefined && nextKnowledge.length > 0 ? { knowledge: nextKnowledge } : {}),
  }
  const connected = planConnectSeatToPrimary(
    [...manifest.seats, nextSeat],
    nextSeat.id,
    ctx.autoConnectEnabled && input.autoConnectPrimary !== false,
  )
  const candidateManifest: CabinetManifest = { ...manifest, seats: connected.seats }
  const rejection = candidateRejection(candidateManifest)
  if (rejection !== undefined) return fail('INVALID', 400, rejection)
  return {
    ok: true,
    nextSeat,
    candidateManifest,
    ...(connected.updatedPrimary !== undefined ? { updatedPrimary: connected.updatedPrimary } : {}),
    stagedFiles: {
      [SEAT_MANIFEST_FILE]: serializeSeatYaml(nextSeat),
      'SOUL.md': `# ${displayName}\n\n${nextSeat.roleSummary}\n`,
      'MEMORY.md': `# ${displayName} — Memory\n`,
    },
  }
}

export interface CloneSeatPlanInput {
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

export function validateCloneSeatInput(
  manifest: CabinetManifest,
  input: CloneSeatPlanInput,
): SeatKernelFailure | {
  readonly ok: true
  readonly source: SeatSpec
  readonly newId: string
  readonly displayName: string
  readonly routing: SeatRoutingContract | undefined
} {
  const revErr = assertRevision(manifest, input.expectedRevision)
  if (revErr !== undefined) return revErr
  const sourceId = input.sourceSeatId.trim()
  const newId = input.id.trim()
  const displayName = input.displayName.trim()
  const source = manifest.seats.find(s => s.id === sourceId)
  if (source === undefined) return fail('NOT_FOUND', 404, `Unknown source seat: ${sourceId}`, 'seat_not_found')
  if (!SEAT_ID_RE.test(newId) || manifest.seats.some(s => s.id === newId)) {
    return fail('INVALID', 400, `Invalid or duplicate seat id: ${newId}`, 'invalid_seat_id')
  }
  if (displayName === '') return fail('INVALID', 400, 'displayName is required.', 'missing_required')
  const routingRes = parseRoutingContractInput(input.routing)
  if (!routingRes.ok) return fail('INVALID', 400, routingRes.error, 'invalid_request')
  return { ok: true, source, newId, displayName, routing: routingRes.value }
}

export function planCloneSeatTransaction(
  manifest: CabinetManifest,
  input: CloneSeatPlanInput,
  ctx: {
    readonly autoConnectEnabled: boolean
    readonly sourceSoulContent?: string
    readonly targetSoulExists: boolean
    readonly targetMemoryExists: boolean
  },
): SeatKernelFailure | PlannedNewSeatTransaction {
  const validated = validateCloneSeatInput(manifest, input)
  if (!validated.ok) return validated
  const { source, newId, displayName, routing } = validated

  const cloned = cloneSeatSafe(source, {
    id: newId,
    displayName,
    // Clone copies no seat-private knowledge files, so `scope:'seat'` paths would be dead (BUG-860 sibling).
    dropSeatKnowledge: true,
    ...(input.roleSummary !== undefined && input.roleSummary.trim() !== '' ? { roleSummary: input.roleSummary.trim() } : {}),
    ...(input.badge !== undefined && input.badge.trim() !== '' ? { badge: sliceSeatBadge(input.badge) } : {}),
    ...(input.color !== undefined && input.color.trim() !== '' ? { color: input.color.trim() } : {}),
    ...(routing !== undefined ? { routing } : {}),
  })
  const stagedFiles: Record<string, string> = { [SEAT_MANIFEST_FILE]: serializeSeatYaml(cloned) }
  if (!ctx.targetSoulExists && ctx.sourceSoulContent !== undefined) stagedFiles['SOUL.md'] = ctx.sourceSoulContent
  if (!ctx.targetMemoryExists) stagedFiles['MEMORY.md'] = `# ${cloned.displayName} — Memory\n`

  const connected = planConnectSeatToPrimary(
    [...manifest.seats, cloned],
    cloned.id,
    ctx.autoConnectEnabled && input.autoConnectPrimary !== false,
  )
  const candidateManifest: CabinetManifest = { ...manifest, seats: connected.seats }
  const rejection = candidateRejection(candidateManifest)
  if (rejection !== undefined) return fail('INVALID', 400, rejection)
  return {
    ok: true,
    nextSeat: cloned,
    candidateManifest,
    ...(connected.updatedPrimary !== undefined ? { updatedPrimary: connected.updatedPrimary } : {}),
    stagedFiles,
  }
}

export interface UpdateSeatPlanInput {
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

export interface PlannedSeatUpdateTransaction {
  readonly ok: true
  readonly seatId: string
  readonly existing: SeatSpec
  readonly updated: SeatSpec
  readonly candidateManifest: CabinetManifest
  readonly convergedAway: readonly string[]
  readonly archivedDisabledSid?: string
  readonly needsPresetSync: boolean
  readonly needsRename: boolean
  readonly needsReconcile: boolean
  readonly needsScheduleSyncAfterArchive: boolean
  readonly needsScheduleSyncAfterToggle: boolean
}

function capabilitySurfaceSignature(existing: SeatSpec, caps: SeatCapabilitiesSpec | undefined): string {
  const { capabilities: _existingCaps, ...rest } = existing
  const eff = resolveEffectiveCapabilities(caps === undefined ? rest : { ...rest, capabilities: caps })
  return effectiveCapabilityRotationSignature(eff)
}

function requireSeatAtRevision(
  manifest: CabinetManifest,
  rawSeatId: string,
  expectedRevision: number | undefined,
): SeatKernelFailure | { readonly ok: true; readonly seatId: string; readonly existing: SeatSpec } {
  const revErr = assertRevision(manifest, expectedRevision)
  if (revErr !== undefined) return revErr
  const seatId = rawSeatId.trim()
  const existing = manifest.seats.find(s => s.id === seatId)
  if (existing === undefined) return fail('NOT_FOUND', 404, `Unknown seat: ${seatId}`, 'seat_not_found')
  return { ok: true, seatId, existing }
}

function buildUpdatedSeatFields(
  manifest: CabinetManifest,
  input: UpdateSeatPlanInput,
  ctx: { readonly boundaries: SeatBoundaries; readonly liveToolNames: readonly string[] },
): SeatKernelFailure | {
  readonly ok: true
  readonly existing: SeatSpec
  readonly updated: SeatSpec
  readonly convergedAway: readonly string[]
  readonly requiresBlankSessionCheck: boolean
} {
  const found = requireSeatAtRevision(manifest, input.seatId, input.expectedRevision)
  if (!found.ok) return found
  const { seatId, existing } = found
  let convergedAway: readonly string[] = []
  const nextPreset = input.preset === undefined ? existing.preset : (input.preset as CabinetPresetId)
  const nextClearance = input.clearance === undefined ? existing.clearance : (input.clearance as ClearanceLevel)
  if (!PRESETS.has(nextPreset) || !CLEARANCES.has(nextClearance)) {
    return fail('INVALID', 400, 'Invalid preset or clearance.', 'invalid_preset_or_clearance')
  }
  const nextCanDispatch = input.canDispatch !== undefined ? input.canDispatch : existing.canDispatch
  if (existing.primary === true && (nextPreset !== 'cabinet-general' || !nextCanDispatch)) {
    return fail('CONFLICT', 409, '主入口席位须保持综合协调档并保留跨席调度权限。', 'primary_immutable')
  }
  const nextDirs = input.authorizedDirs === undefined
    ? existing.authorizedDirs
    : parseAuthorizedDirsInput(input.authorizedDirs, ctx.boundaries)
  if (nextDirs === undefined) return fail('INVALID', 400, 'Invalid authorizedDirs.', 'invalid_authorized_dirs')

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
      return fail('INVALID', 400, 'badge must be a non-empty string.')
    }
    nextBadge = sliceSeatBadge(input.badge)
  }
  let nextRouting = existingRouting
  if (input.hasRouting === true) {
    const parsedRouting = parseRoutingContractInput(input.routing)
    if (!parsedRouting.ok) return fail('INVALID', 400, parsedRouting.error, 'invalid_request')
    nextRouting = parsedRouting.value
  }
  let nextCaps: SeatCapabilitiesSpec | undefined
  if (input.hasCapabilities === true) {
    const capRes = validateSeatCapabilities(input.capabilities, nextPreset, seatId)
    if (capRes.kind !== 'ok') {
      return fail('INVALID', 400, capRes.kind === 'corrupt' ? capRes.reason : 'Invalid capabilities.', 'invalid_capabilities')
    }
    nextCaps = capRes.value
  } else {
    nextCaps = nextPreset !== existing.preset ? clampCapabilitiesForPreset(existingCaps, nextPreset) : existingCaps
  }
  // BUG-659: tier switch converges deny list instead of failing; same-tier edits stay strict.
  if (nextPreset !== existing.preset && nextCaps?.tools?.disableNativeTools !== undefined) {
    const stale = findUnsupportedNativeTools(nextPreset, nextCaps, ctx.liveToolNames)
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
  const unsupported = findUnsupportedNativeTools(nextPreset, nextCaps, ctx.liveToolNames)
  if (unsupported.length > 0) {
    return fail(
      'INVALID',
      400,
      `disableNativeTools cannot restrict non-inherited or unavailable tool(s) on ${nextPreset}: ${unsupported.join(', ')}; `
        + 'use dedicated capability switches for host tools or select tools inherited by this tier.',
      'invalid_capabilities',
    )
  }
  // BUG-827 / BUG-828: compare effective capability surface instead of raw partial fields.
  const capsChanged = capabilitySurfaceSignature(existing, nextCaps) !== capabilitySurfaceSignature(existing, existingCaps)
  const liveSession = existing.currentSessionId !== undefined && existing.disabled !== true
  const requiresBlankSessionCheck = nextPreset === existing.preset
    && (capsChanged || nextClearance !== existing.clearance)
    && liveSession

  let nextKnowledge: readonly KnowledgeCollectionSpec[] | undefined
  if (input.hasKnowledge === true) {
    const kbRes = validateSeatKnowledge(input.knowledge, nextPreset, nextClearance, seatId, ctx.boundaries)
    if (kbRes.kind !== 'ok') {
      return fail('INVALID', 400, kbRes.kind === 'corrupt' ? kbRes.reason : 'Invalid knowledge collections.', 'invalid_knowledge')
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
  return { ok: true, existing, updated, convergedAway, requiresBlankSessionCheck }
}

/**
 * Check whether an update changes same-tier capabilities or clearance on a live session
 * so the host adapter only awaits `blankSeatSession` when needed (BUG-827/828).
 */
export function doesSeatUpdateRequireBlankSession(
  manifest: CabinetManifest,
  input: UpdateSeatPlanInput,
  ctx: { readonly boundaries: SeatBoundaries; readonly liveToolNames: readonly string[] },
): boolean {
  const prep = buildUpdatedSeatFields(manifest, input, ctx)
  return prep.ok && prep.requiresBlankSessionCheck
}

function finalizeSeatUpdate(
  manifest: CabinetManifest,
  existing: SeatSpec,
  initialUpdated: SeatSpec,
  convergedAway: readonly string[],
  isSeatBusy: boolean,
): SeatKernelFailure | PlannedSeatUpdateTransaction {
  let updated = initialUpdated
  const presetChanged = updated.preset !== existing.preset
  const securityChanged = updated.clearance !== existing.clearance
    || JSON.stringify(updated.authorizedDirs) !== JSON.stringify(existing.authorizedDirs)
    || JSON.stringify(updated.capabilities) !== JSON.stringify(existing.capabilities)
    || JSON.stringify(updated.knowledge) !== JSON.stringify(existing.knowledge)
  if ((presetChanged || securityChanged) && updated.disabled !== true && existing.currentSessionId !== undefined && isSeatBusy) {
    return fail('CONFLICT', 409, `席位「${existing.displayName}」正在执行任务或等待审批，请完成后再修改能力档位或安全边界。`, 'seat_busy')
  }
  let archivedDisabledSid: string | undefined
  if (presetChanged && updated.disabled === true && updated.currentSessionId !== undefined) {
    archivedDisabledSid = updated.currentSessionId
    const { currentSessionId: _dropped, ...withoutSid } = updated
    updated = withoutSid
  }
  const candidateManifest: CabinetManifest = {
    ...manifest,
    seats: manifest.seats.map(s => (s.id === existing.id ? updated : s)),
  }
  const rejection = candidateRejection(candidateManifest)
  if (rejection !== undefined) return fail('INVALID', 400, rejection)
  return {
    ok: true,
    seatId: existing.id,
    existing,
    updated,
    candidateManifest,
    convergedAway,
    ...(archivedDisabledSid !== undefined ? { archivedDisabledSid } : {}),
    needsPresetSync: presetChanged && updated.disabled !== true && updated.currentSessionId !== undefined,
    needsRename: updated.displayName !== existing.displayName && updated.currentSessionId !== undefined,
    needsReconcile: updated.disabled !== true && updated.currentSessionId === undefined,
    needsScheduleSyncAfterArchive: archivedDisabledSid !== undefined,
    needsScheduleSyncAfterToggle: updated.disabled !== existing.disabled,
  }
}

export function planToggleSeatDisabledTransaction(
  manifest: CabinetManifest,
  input: { readonly seatId: string; readonly expectedRevision?: number; readonly isSeatBusy: boolean },
): SeatKernelFailure | PlannedSeatUpdateTransaction {
  const found = requireSeatAtRevision(manifest, input.seatId, input.expectedRevision)
  if (!found.ok) return found
  const { existing } = found
  if (existing.primary === true && existing.disabled !== true) {
    return fail('CONFLICT', 409, '主入口席位不可停用。', 'primary_immutable')
  }
  if (existing.disabled !== true && input.isSeatBusy) {
    return fail('CONFLICT', 409, `席位「${existing.displayName}」正在执行任务或等待审批，请完成后再停用。`, 'seat_busy')
  }
  const updated: SeatSpec = { ...existing, disabled: existing.disabled !== true }
  return finalizeSeatUpdate(manifest, existing, updated, [], input.isSeatBusy)
}

export function planUpdateSeatTransaction(
  manifest: CabinetManifest,
  input: UpdateSeatPlanInput,
  ctx: {
    readonly boundaries: SeatBoundaries
    readonly liveToolNames: readonly string[]
    readonly isBlankSession?: boolean
    readonly isSeatBusy: boolean
  },
): SeatKernelFailure | PlannedSeatUpdateTransaction {
  const prep = buildUpdatedSeatFields(manifest, input, ctx)
  if (!prep.ok) return prep
  if (prep.requiresBlankSessionCheck && ctx.isBlankSession !== true) {
    return fail('CONFLICT', 409, '能力/密级变更需要先为该席位开启新篇章；当前活会话仍在使用旧能力。', 'rotation_required')
  }
  return finalizeSeatUpdate(manifest, prep.existing, prep.updated, prep.convergedAway, ctx.isSeatBusy)
}

export function planNewSeatManifestRollback(
  currentManifest: CabinetManifest,
  newSeatId: string,
  previousPrimaryId: string,
): CabinetManifest {
  const nextSeats = currentManifest.seats
    .filter(seat => seat.id !== newSeatId)
    .map(seat => (seat.id === previousPrimaryId
      ? { ...seat, canConsult: seat.canConsult.filter(id => id !== newSeatId) }
      : seat))
  return { ...currentManifest, seats: nextSeats }
}

export type RestoreSeatSpecPlan =
  | { readonly kind: 'missing' }
  | { readonly kind: 'session_rebound'; readonly currentSessionId: string }
  | { readonly kind: 'restore'; readonly restored: SeatSpec; readonly nextManifest: CabinetManifest }

/**
 * BUG-142 + BUG-381: restore a previous full seat spec while refusing rollback if a rotation
 * already committed a new `currentSessionId`, and demoting duplicate `primary` flags.
 */
export function planRestoreSeatSpec(
  currentManifest: CabinetManifest,
  seatId: string,
  existing: SeatSpec,
): RestoreSeatSpecPlan {
  const index = currentManifest.seats.findIndex(seat => seat.id === seatId)
  const latest = index !== -1 ? currentManifest.seats[index] : undefined
  if (latest === undefined) return { kind: 'missing' }
  const latestSessionId = latest.currentSessionId
  if (latestSessionId !== undefined && latestSessionId !== existing.currentSessionId) {
    return { kind: 'session_rebound', currentSessionId: latestSessionId }
  }
  const { primary: existingPrimary, ...existingRest } = existing
  const otherPrimary = currentManifest.seats.some(seat => seat.id !== seatId && seat.disabled !== true && seat.primary === true)
  const restored: SeatSpec = otherPrimary && existingPrimary === true ? { ...existingRest } : { ...existing }
  const nextSeats = currentManifest.seats.map((seat, i) => (i === index ? restored : seat))
  return { kind: 'restore', restored, nextManifest: { ...currentManifest, seats: nextSeats } }
}
