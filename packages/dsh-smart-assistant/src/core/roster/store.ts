/**
 * Strict declarative manifest store (`cabinet.yaml`), optimistic concurrency lock, safe seat
 * cloning, and clean desk path validation.
 *
 * Fail-loud discipline: a corrupt or schema-invalid `cabinet.yaml` ALWAYS returns `corrupt` and
 * is NEVER silently overwritten with an empty table.
 *
 * @module src/core/roster/store
 */
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { stringify as stringifyYaml } from 'yaml'
import {
  credentialSegmentOf,
  isForbiddenAuthorizedDir,
  resolveCanonicalSync,
  SENSITIVE_USER_ENTRIES,
  type ExternalRootBoundaries,
} from '../ifc/paths.ts'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { SafeBoundaryFs, statBoundaryPath } from '../safety/fs.ts'
import { asRelativePath, expandTildePath } from '../safety/paths.ts'
import { corrupt, ok, readValueOrUndefined, type ReadResult } from '../safety/result.ts'
import { resolvePrimarySeatFromList } from '../../shared/cabinet-api.ts'
import { restrictableNativeToolsForPreset, validateSeatCapabilities } from './capabilities.ts'
import { sanitizeRecommendedIntegrations, validateRecommendedIntegrations } from './integrations.ts'
import { validateSeatKnowledge } from '../knowledge/catalog.ts'
import {
  CABINET_PRESET_IDS,
  CLEARANCE_LEVELS,
  KNOWLEDGE_CLASSIFICATIONS,
  KNOWLEDGE_TRUST_LEVELS,
  type AuthorizedDir,
  type CabinetManifest,
  type CabinetPresetId,
  type ClearanceLevel,
  type CloneSeatOverrides,
  type DeskPathValidation,
  type KnowledgeClassification,
  type KnowledgeTrust,
  type SeatRoutingContract,
  type SeatSpec,
  type SeatStarterSpec,
} from './types.ts'

export const CABINET_MANIFEST_FILE = 'cabinet.yaml'

export const SEAT_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/u
const PACKAGE_PACK_SPEC_RE = /^(@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*|[a-z0-9][a-z0-9._-]*)(?::([a-z0-9][a-z0-9-]{0,47}))?$/u

/** Parsed `<pkgName>` or `<pkgName>:<pack-id>` companion blueprint pack spec (shared by store & pack). */
export interface ParsedPackagePackSpec {
  readonly packageName: string
  readonly packId?: string
}

/**
 * Parse a companion npm package blueprint pack specification (`@scope/pkg`, `@scope/pkg:pack-id`,
 * or `pkg:pack-id`; unscoped bare `pkg` is permitted only when `allowUnscoped` is true).
 */
export function parsePackagePackSpec(raw: string, allowUnscoped = false): ParsedPackagePackSpec | undefined {
  if (!allowUnscoped && !raw.startsWith('@') && !raw.includes(':')) return undefined
  if (raw.includes('..') || raw.includes('\\')) return undefined
  const m = PACKAGE_PACK_SPEC_RE.exec(raw)
  if (m?.[1] === undefined) return undefined
  return {
    packageName: m[1],
    ...(m[2] !== undefined ? { packId: m[2] } : {}),
  }
}
const MANIFEST_KEYS = new Set(['schemaVersion', 'revision', 'activePack', 'deskDir', 'seats', '$schema'])
const SEAT_KEYS = new Set([
  '$schema',
  'id',
  'displayName',
  'roleSummary',
  'preset',
  'clearance',
  'canDispatch',
  'canConsult',
  'authorizedDirs',
  'skills',
  'badge',
  'color',
  'routing',
  'capabilities',
  'knowledge',
  'starters',
  'suggestedRhythm',
  'recommendedIntegrations',
  'currentSessionId',
  'retiredSessionIds',
  'primary',
  'disabled',
])
const ROUTING_KEYS = new Set(['whenToConsult', 'cannotHandle', 'typicalOutputs'])
const STARTER_KEYS = new Set(['kicker', 'title', 'detail', 'prompt', 'autoSend', 'deep'])
const AUTH_DIR_KEYS = new Set(['path', 'mode', 'classification', 'trust'])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function unknownKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>): string[] {
  return Object.keys(record).filter(key => !allowed.has(key))
}

function canonicalizeExistingPath(value: string): string {
  try {
    const boundary = SafeBoundaryFs.open({ root: dirname(value), label: 'authorized directory parent' })
    if (boundary.kind !== 'ok') return value
    const rel = asRelativePath(basename(value))
    if (rel.kind !== 'ok' || boundary.value.statEntry(rel.value).kind !== 'ok') return value
    return resolveCanonicalSync(value, value)
  } catch {
    return value
  }
}

function validateAuthorizedDirs(
  raw: unknown,
  label: string,
  preset: CabinetPresetId | undefined,
  clearance: ClearanceLevel | undefined,
  boundaries: ExternalRootBoundaries | undefined,
): ReadResult<readonly AuthorizedDir[]> {
  if (raw === undefined) return ok([])
  if (!Array.isArray(raw)) return corrupt(`${label}.authorizedDirs must be an array`)
  const out: AuthorizedDir[] = []
  const entries: readonly unknown[] = raw
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (!isPlainRecord(entry)) return corrupt(`${label}.authorizedDirs[${i}] must be a mapping`)
    const extra = unknownKeys(entry, AUTH_DIR_KEYS)
    if (extra.length > 0) return corrupt(`${label}.authorizedDirs[${i}] has unknown field(s): ${extra.join(', ')}`)
    if (typeof entry.path !== 'string' || entry.path.trim() === '' || !isAbsolute(entry.path)) {
      return corrupt(`${label}.authorizedDirs[${i}].path must be a non-empty absolute path`)
    }
    if (entry.mode !== 'read' && entry.mode !== 'read-write') {
      return corrupt(`${label}.authorizedDirs[${i}].mode must be "read" or "read-write"`)
    }
    let classification: KnowledgeClassification | undefined
    if (entry.classification !== undefined) {
      if (!KNOWLEDGE_CLASSIFICATIONS.includes(entry.classification as KnowledgeClassification)) {
        return corrupt(`${label}.authorizedDirs[${i}].classification must be "public", "internal", or "confidential"`)
      }
      classification = entry.classification as KnowledgeClassification
    }
    // BUG-821: an omitted classification means confidential (contract default) — the same
    // ceiling as an explicit confidential entry. External/internal seats must say otherwise.
    const effectiveClassification = classification ?? 'confidential'
    if ((preset === 'cabinet-external' || clearance === 'internal') && effectiveClassification === 'confidential') {
      return corrupt(`${label}.authorizedDirs[${i}]: external/internal seats cannot declare confidential authorizedDirs`)
    }
    let trust: KnowledgeTrust | undefined
    if (entry.trust !== undefined) {
      if (!KNOWLEDGE_TRUST_LEVELS.includes(entry.trust as KnowledgeTrust)) {
        return corrupt(`${label}.authorizedDirs[${i}].trust must be "curated" or "external-untrusted"`)
      }
      trust = entry.trust as KnowledgeTrust
    }
    const resolved = canonicalizeExistingPath(resolve(entry.path))
    // BUG-664: the load seam runs AFTER `canonicalizeExistingPath`, so a symlink that realpaths into
    // `$HOME` is judged by its real target. Without the host boundaries this check only rejected the
    // filesystem root, which is how a symlinked `authorizedDirs` entry re-opened BUG-581's hole.
    const forbidden = isForbiddenAuthorizedDir(resolved, boundaries)
    if (forbidden !== undefined) return corrupt(`${label}.authorizedDirs[${i}].path ${forbidden}`)
    out.push({
      path: resolved,
      mode: entry.mode,
      ...(classification !== undefined ? { classification } : {}),
      ...(trust !== undefined ? { trust } : {}),
    })
  }
  return ok(out)
}

function validateStringList(raw: unknown, field: string): ReadResult<readonly string[]> {
  if (raw === undefined) return ok([])
  if (!Array.isArray(raw)) return corrupt(`${field} must be an array of strings`)
  const out: string[] = []
  const items: readonly unknown[] = raw
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    if (typeof item !== 'string' || item.trim() === '') {
      return corrupt(`${field}[${i}] must be a non-empty string`)
    }
    out.push(item.trim())
  }
  return ok(out)
}

function validateRouting(raw: unknown, label: string): ReadResult<SeatRoutingContract | undefined> {
  if (raw === undefined) return ok(undefined)
  if (!isPlainRecord(raw)) return corrupt(`${label}.routing must be a mapping`)
  const extra = unknownKeys(raw, ROUTING_KEYS)
  if (extra.length > 0) return corrupt(`${label}.routing has unknown field(s): ${extra.join(', ')}`)
  if (raw.whenToConsult !== undefined && typeof raw.whenToConsult !== 'string') {
    return corrupt(`${label}.routing.whenToConsult must be a string`)
  }
  if (raw.cannotHandle !== undefined && typeof raw.cannotHandle !== 'string') {
    return corrupt(`${label}.routing.cannotHandle must be a string`)
  }
  const typicalOutputs = raw.typicalOutputs === undefined
    ? undefined
    : validateStringList(raw.typicalOutputs, `${label}.routing.typicalOutputs`)
  if (typicalOutputs !== undefined && typicalOutputs.kind !== 'ok') return typicalOutputs
  const whenToConsult = typeof raw.whenToConsult === 'string' && raw.whenToConsult.trim() !== '' ? raw.whenToConsult.trim() : undefined
  const cannotHandle = typeof raw.cannotHandle === 'string' && raw.cannotHandle.trim() !== '' ? raw.cannotHandle.trim() : undefined
  let outputs: readonly string[] | undefined
  if (typicalOutputs !== undefined) {
    const value = readValueOrUndefined(typicalOutputs)
    if (value !== undefined && value.length > 0) outputs = value
  }
  if (whenToConsult === undefined && cannotHandle === undefined && outputs === undefined) return ok(undefined)
  return ok({
    ...(whenToConsult !== undefined ? { whenToConsult } : {}),
    ...(cannotHandle !== undefined ? { cannotHandle } : {}),
    ...(outputs !== undefined ? { typicalOutputs: outputs } : {}),
  })
}

const MAX_SEAT_STARTERS = 6

function validateStarters(raw: unknown, label: string): ReadResult<readonly SeatStarterSpec[] | undefined> {
  if (raw === undefined) return ok(undefined)
  if (!Array.isArray(raw)) return corrupt(`${label}.starters must be an array`)
  if (raw.length > MAX_SEAT_STARTERS) {
    return corrupt(`${label}.starters cannot contain more than ${String(MAX_SEAT_STARTERS)} items`)
  }
  const items: SeatStarterSpec[] = []
  const entries: readonly unknown[] = raw
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    const itemLabel = `${label}.starters[${i}]`
    if (!isPlainRecord(entry)) return corrupt(`${itemLabel} must be a mapping`)
    const extra = unknownKeys(entry, STARTER_KEYS)
    if (extra.length > 0) return corrupt(`${itemLabel} has unknown key(s): ${extra.join(', ')}`)
    if (typeof entry.kicker !== 'string' || entry.kicker.trim() === '') {
      return corrupt(`${itemLabel}.kicker must be a non-empty string`)
    }
    if (typeof entry.title !== 'string' || entry.title.trim() === '') {
      return corrupt(`${itemLabel}.title must be a non-empty string`)
    }
    if (typeof entry.detail !== 'string' || entry.detail.trim() === '') {
      return corrupt(`${itemLabel}.detail must be a non-empty string`)
    }
    if (typeof entry.prompt !== 'string' || entry.prompt.trim() === '') {
      return corrupt(`${itemLabel}.prompt must be a non-empty string`)
    }
    if (entry.autoSend !== undefined && typeof entry.autoSend !== 'boolean') {
      return corrupt(`${itemLabel}.autoSend must be a boolean when present`)
    }
    if (entry.deep !== undefined && typeof entry.deep !== 'boolean') {
      return corrupt(`${itemLabel}.deep must be a boolean when present`)
    }
    items.push({
      kicker: entry.kicker.trim(),
      title: entry.title.trim(),
      detail: entry.detail.trim(),
      prompt: entry.prompt,
      ...(entry.autoSend !== undefined ? { autoSend: entry.autoSend } : {}),
      ...(entry.deep !== undefined ? { deep: entry.deep } : {}),
    })
  }
  return ok(items.length > 0 ? items : undefined)
}

/** Validate one declarative seat mapping against `SeatSpec` schema rules. */
export function validateSeatEntry(
  row: unknown,
  label: string,
  extraAllowedKeys?: ReadonlySet<string>,
  boundaries?: ExternalRootBoundaries,
): ReadResult<SeatSpec> {
  if (!isPlainRecord(row)) return corrupt(`${label} must be a mapping`)
  const allowed = extraAllowedKeys === undefined ? SEAT_KEYS : new Set([...SEAT_KEYS, ...extraAllowedKeys])
  const extraSeat = unknownKeys(row, allowed)
  if (extraSeat.length > 0) return corrupt(`${label} has unknown key(s): ${extraSeat.join(', ')}`)
  if (typeof row.id !== 'string' || !SEAT_ID_RE.test(row.id)) {
    return corrupt(`${label}.id must match ${String(SEAT_ID_RE)}`)
  }
  if (typeof row.displayName !== 'string' || row.displayName.trim() === '') {
    return corrupt(`${label}.displayName must be a non-empty string`)
  }
  if (typeof row.roleSummary !== 'string' || row.roleSummary.trim() === '') {
    return corrupt(`${label}.roleSummary must be a non-empty string`)
  }
  if (typeof row.preset !== 'string' || !CABINET_PRESET_IDS.includes(row.preset as CabinetPresetId)) {
    return corrupt(`${label}.preset must be one of ${CABINET_PRESET_IDS.join(', ')}`)
  }
  if (typeof row.clearance !== 'string' || !CLEARANCE_LEVELS.includes(row.clearance as ClearanceLevel)) {
    return corrupt(`${label}.clearance must be one of ${CLEARANCE_LEVELS.join(', ')}`)
  }
  if (row.preset === 'cabinet-external' && row.clearance === 'confidential') {
    return corrupt(`${label}: external-tier preset cannot hold confidential clearance`)
  }
  if (typeof row.canDispatch !== 'boolean') {
    return corrupt(`${label}.canDispatch must be a boolean`)
  }
  if (row.canDispatch && row.preset !== 'cabinet-general') {
    return corrupt(`${label}: only cabinet-general seats may enable canDispatch`)
  }

  const canConsult = validateStringList(row.canConsult, `${label}.canConsult`)
  if (canConsult.kind !== 'ok') return canConsult
  const skills = validateStringList(row.skills, `${label}.skills`)
  if (skills.kind !== 'ok') return skills
  const authDirs = validateAuthorizedDirs(
    row.authorizedDirs,
    label,
    row.preset as CabinetPresetId,
    row.clearance as ClearanceLevel,
    boundaries,
  )
  if (authDirs.kind !== 'ok') return authDirs
  const routing = validateRouting(row.routing, label)
  if (routing.kind !== 'ok') return routing

  if (typeof row.badge !== 'string' || row.badge.trim() === '') {
    return corrupt(`${label}.badge must be a non-empty string`)
  }
  if (typeof row.color !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(row.color)) {
    return corrupt(`${label}.color must be a hex color string`)
  }
  if (row.suggestedRhythm !== undefined && typeof row.suggestedRhythm !== 'string') {
    return corrupt(`${label}.suggestedRhythm must be a string when present`)
  }
  if (row.currentSessionId !== undefined && (typeof row.currentSessionId !== 'string' || row.currentSessionId.trim() === '')) {
    return corrupt(`${label}.currentSessionId must be a non-empty string when present`)
  }
  if (row.retiredSessionIds !== undefined && (!Array.isArray(row.retiredSessionIds)
    || row.retiredSessionIds.some(v => typeof v !== 'string' || v.trim() === ''))) {
    return corrupt(`${label}.retiredSessionIds must be a string array when present`)
  }
  if (row.primary !== undefined && typeof row.primary !== 'boolean') {
    return corrupt(`${label}.primary must be a boolean when present`)
  }
  if (row.primary === true && row.preset !== 'cabinet-general') {
    return corrupt(`${label}: only cabinet-general seats may be marked primary`)
  }
  if (row.disabled !== undefined && typeof row.disabled !== 'boolean') {
    return corrupt(`${label}.disabled must be a boolean when present`)
  }
  if (row.primary === true && row.disabled === true) {
    return corrupt(`${label}: disabled seat cannot be marked primary`)
  }
  for (const skillName of skills.value) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/u.test(skillName)) {
      return corrupt(`${label}.skills contains invalid skill name "${skillName}"`)
    }
  }

  const capabilities = validateSeatCapabilities(row.capabilities, row.preset as CabinetPresetId, label)
  if (capabilities.kind !== 'ok') return capabilities

  const starters = validateStarters(row.starters, label)
  if (starters.kind !== 'ok') return starters

  const recommendedIntegrations = validateRecommendedIntegrations(row.recommendedIntegrations, label)
  if (recommendedIntegrations.kind !== 'ok') return recommendedIntegrations

  const knowledge = validateSeatKnowledge(
    row.knowledge,
    row.preset as CabinetPresetId,
    row.clearance as ClearanceLevel,
    label,
    boundaries,
  )
  if (knowledge.kind !== 'ok') return knowledge
  if (knowledge.value !== undefined) {
    for (const col of knowledge.value) {
      if (col.scope === 'mount') {
        const forbidden = isForbiddenAuthorizedDir(canonicalizeExistingPath(resolve(col.path)), boundaries)
        if (forbidden !== undefined) {
          return corrupt(`${label}.knowledge "${col.id}" mount path ${forbidden}`)
        }
      }
    }
  }

  return ok({
    id: row.id,
    displayName: row.displayName.trim(),
    roleSummary: row.roleSummary.trim(),
    preset: row.preset as CabinetPresetId,
    clearance: row.clearance as ClearanceLevel,
    canDispatch: row.canDispatch,
    canConsult: canConsult.value,
    authorizedDirs: authDirs.value,
    skills: skills.value,
    badge: row.badge.trim(),
    color: row.color,
    ...(routing.value !== undefined ? { routing: routing.value } : {}),
    ...(capabilities.value !== undefined ? { capabilities: capabilities.value } : {}),
    ...(knowledge.value !== undefined && knowledge.value.length > 0 ? { knowledge: knowledge.value } : {}),
    ...(starters.value !== undefined && starters.value.length > 0 ? { starters: starters.value } : {}),
    ...(row.suggestedRhythm !== undefined ? { suggestedRhythm: row.suggestedRhythm } : {}),
    ...(recommendedIntegrations.value !== undefined ? { recommendedIntegrations: recommendedIntegrations.value } : {}),
    ...(row.currentSessionId !== undefined ? { currentSessionId: row.currentSessionId.trim() } : {}),
    ...(Array.isArray(row.retiredSessionIds)
      ? { retiredSessionIds: row.retiredSessionIds.filter((v): v is string => typeof v === 'string').map(v => v.trim()) }
      : {}),
    ...(row.primary !== undefined ? { primary: row.primary } : {}),
    ...(row.disabled !== undefined ? { disabled: row.disabled } : {}),
  })
}

/** Validate a decoded YAML value against the strict `CabinetManifest` whitelist schema. */
export function validateCabinetManifest(
  raw: unknown,
  boundaries?: ExternalRootBoundaries,
): ReadResult<CabinetManifest> {
  if (!isPlainRecord(raw)) return corrupt('cabinet.yaml root must be a YAML mapping')
  const extraTop = unknownKeys(raw, MANIFEST_KEYS)
  if (extraTop.length > 0) return corrupt(`cabinet.yaml contains unknown root key(s): ${extraTop.join(', ')}`)
  if (raw.schemaVersion !== 1) return corrupt(`cabinet.yaml schemaVersion must be 1 (got ${String(raw.schemaVersion)})`)
  if (typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) || raw.revision < 0) {
    return corrupt('cabinet.yaml revision must be a non-negative safe integer')
  }
  if (raw.activePack !== undefined) {
    const trimmedPack = typeof raw.activePack === 'string' ? raw.activePack.trim() : ''
    if (
      trimmedPack === ''
      || (!SEAT_ID_RE.test(trimmedPack) && parsePackagePackSpec(trimmedPack, false) === undefined)
    ) {
      return corrupt('cabinet.yaml activePack must be a valid kebab-case identifier or <pkg>[:<pack-id>] package spec when specified')
    }
  }
  if (raw.deskDir !== undefined) {
    if (typeof raw.deskDir !== 'string' || raw.deskDir.trim() === '' || !isAbsolute(raw.deskDir)) {
      return corrupt('cabinet.yaml deskDir must be an absolute path when specified')
    }
    if (boundaries?.dshHome !== undefined && boundaries.userHome !== undefined) {
      const deskCheck = validateDeskDir(raw.deskDir, {
        dshHome: boundaries.dshHome,
        userHome: boundaries.userHome,
        ...(boundaries.dataDir !== undefined ? { dataDir: boundaries.dataDir } : {}),
        ...(boundaries.packageDir !== undefined ? { packageDir: boundaries.packageDir } : {}),
      })
      if (!deskCheck.ok) {
        return corrupt(`cabinet.yaml deskDir is forbidden: ${deskCheck.error}`)
      }
    }
  }
  if (!Array.isArray(raw.seats)) return corrupt('cabinet.yaml seats must be a sequence')

  const seats: SeatSpec[] = []
  const seenIds = new Set<string>()
  for (let i = 0; i < raw.seats.length; i += 1) {
    const label = `cabinet.yaml seats[${i}]`
    const parsedSeat = validateSeatEntry(raw.seats[i], label, undefined, boundaries)
    if (parsedSeat.kind !== 'ok') return parsedSeat
    if (seenIds.has(parsedSeat.value.id)) return corrupt(`${label}.id "${parsedSeat.value.id}" is duplicated`)
    seenIds.add(parsedSeat.value.id)
    seats.push(parsedSeat.value)
  }

  const primarySeats = seats.filter(s => s.primary === true)
  if (primarySeats.length > 1) {
    return corrupt(`cabinet.yaml cannot declare more than one primary seat (found: ${primarySeats.map(s => s.id).join(', ')})`)
  }
  for (const s of seats) {
    for (const targetId of s.canConsult) {
      if (targetId === s.id || !seenIds.has(targetId)) {
        return corrupt(`cabinet.yaml seat "${s.id}".canConsult references unknown or self seat "${targetId}"`)
      }
    }
  }

  return ok({
    schemaVersion: 1,
    revision: raw.revision,
    ...(typeof raw.activePack === 'string' ? { activePack: raw.activePack.trim() } : {}),
    ...(raw.deskDir !== undefined ? { deskDir: resolve(raw.deskDir) } : {}),
    seats,
  })
}

/**
 * Resolve the declarative front-door primary seat with zero hardcoded seat IDs (Gate 1):
 * 1. Explicit enabled seat with `primary === true`;
 * 2. V2 backward-compatible fallback: first enabled seat with `canDispatch === true`;
 * 3. Final fallback: first enabled seat.
 */
export function resolvePrimarySeat(manifest: CabinetManifest): SeatSpec | undefined {
  return resolvePrimarySeatFromList(manifest.seats)
}

/** Load and strictly validate `<dataDir>/cabinet.yaml`. Never silently defaults corrupt data. */
export function loadCabinetManifest(
  dataDir: string,
  boundaries?: ExternalRootBoundaries,
): ReadResult<CabinetManifest> {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(CABINET_MANIFEST_FILE)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readYaml<unknown>(rel.value, (v): v is unknown => v !== undefined)
  if (parsed.kind !== 'ok') return parsed
  return validateCabinetManifest(parsed.value, boundaries)
}

export class RevisionConflictError extends Error {
  readonly expected: number
  readonly actual: number

  constructor(expected: number, actual: number) {
    super(`cabinet.yaml revision conflict: expected ${expected}, found ${actual}`)
    this.name = 'RevisionConflictError'
    this.expected = expected
    this.actual = actual
  }
}

/**
 * Atomically persist `<dataDir>/cabinet.yaml` guarded by optimistic concurrency (`expectedRevision`).
 * Increments `revision` by 1 on commit. Refuses to overwrite a corrupt manifest on disk.
 * Enforces `boundaries` (defaulting to `{ dataDir: resolve(dataDir) }`, matching
 * `loadEffectiveCabinetManifest`) so invalid roots cannot be persisted (BUG-983).
 */
export function saveCabinetManifest(
  dataDir: string,
  nextManifest: CabinetManifest,
  expectedRevision: number,
  boundaries?: ExternalRootBoundaries,
): CabinetManifest {
  const scoped: ExternalRootBoundaries = boundaries ?? { dataDir: resolve(dataDir) }
  const validated = validateCabinetManifest(nextManifest, scoped)
  if (validated.kind !== 'ok') {
    throw new Error(`refusing to write invalid cabinet.yaml: ${validated.kind === 'corrupt' ? validated.reason : validated.kind}`)
  }
  const existing = loadCabinetManifest(dataDir, scoped)
  if (existing.kind === 'corrupt') {
    throw new Error(`refusing to overwrite corrupt cabinet.yaml: ${existing.reason}`)
  }
  if (existing.kind === 'ok' && existing.value.revision !== expectedRevision) {
    throw new RevisionConflictError(expectedRevision, existing.value.revision)
  }
  if (existing.kind === 'absent' && expectedRevision !== 0) {
    throw new RevisionConflictError(expectedRevision, 0)
  }

  const committed: CabinetManifest = {
    ...validated.value,
    revision: expectedRevision + 1,
  }
  const serialized = `# Declarative desktop cabinet roster (V2 — human-editable; upgrades never overwrite).\n${stringifyYaml(committed)}`
  atomicWriteFileSync(join(resolve(dataDir), CABINET_MANIFEST_FILE), serialized)
  return committed
}

/**
 * Safely clone a seat template: copies ONLY declarative persona/template fields (`preset`,
 * `clearance`, `roleSummary`, `skills`, `suggestedRhythm`, `badge`, `color`) and FORCIBLY STRIPS
 * private session bindings, authorized business directories, delegation authority, and runtime state.
 */
export function cloneSeatSafe(source: SeatSpec, overrides: CloneSeatOverrides): SeatSpec {
  const id = overrides.id.trim()
  if (!SEAT_ID_RE.test(id)) {
    throw new Error(`cloneSeatSafe: invalid seat id "${id}" (must match ${String(SEAT_ID_RE)})`)
  }
  const displayName = overrides.displayName.trim()
  if (displayName === '') {
    throw new Error('cloneSeatSafe: displayName must be non-empty')
  }
  const preset = overrides.preset ?? source.preset
  const clearance: ClearanceLevel = preset === 'cabinet-external'
    ? 'internal'
    : (overrides.clearance ?? source.clearance)

  const clonedCaps = (() => {
    const srcCaps = source.capabilities
    if (srcCaps === undefined) return undefined
    const allowedNative = restrictableNativeToolsForPreset(preset)
    const clonedDisableNative = srcCaps.tools?.disableNativeTools?.filter(name => allowedNative.has(name))
    const tools = srcCaps.tools === undefined
      ? undefined
      : {
        ...(srcCaps.tools.fsMode !== undefined ? { fsMode: srcCaps.tools.fsMode } : {}),
        ...(srcCaps.tools.calc !== undefined && preset !== 'cabinet-external' ? { calc: srcCaps.tools.calc } : {}),
        ...(srcCaps.tools.sessionRecall !== undefined && preset === 'cabinet-general' ? { sessionRecall: srcCaps.tools.sessionRecall } : {}),
        ...(clonedDisableNative !== undefined && clonedDisableNative.length > 0
          ? { disableNativeTools: [...clonedDisableNative] }
          : {}),
      }
    const next = {
      ...(tools !== undefined && Object.keys(tools).length > 0 ? { tools } : {}),
      ...(srcCaps.skills !== undefined ? { skills: { ...srcCaps.skills } } : {}),
      ...(srcCaps.modelProfile !== undefined ? { modelProfile: { ...srcCaps.modelProfile } } : {}),
    }
    return Object.keys(next).length > 0 ? next : undefined
  })()

  // Safe clone strips local `mount` paths and any `confidential` collection when cloning to internal/external.
  const clonedKnowledge = source.knowledge
    ?.filter(k => k.scope !== 'mount'
      && !(overrides.dropSeatKnowledge === true && k.scope === 'seat')
      && (clearance === 'confidential' || k.classification !== 'confidential'))
  const clonedIntegrations = sanitizeRecommendedIntegrations(source.recommendedIntegrations)

  return {
    id,
    displayName,
    roleSummary: (overrides.roleSummary ?? source.roleSummary).trim(),
    preset,
    clearance,
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [...source.skills],
    badge: (overrides.badge ?? source.badge).trim(),
    color: overrides.color ?? source.color,
    ...(overrides.routing !== undefined
      ? { routing: overrides.routing }
      : (source.routing !== undefined ? { routing: source.routing } : {})),
    ...(clonedCaps !== undefined ? { capabilities: clonedCaps } : {}),
    ...(clonedKnowledge !== undefined && clonedKnowledge.length > 0 ? { knowledge: clonedKnowledge } : {}),
    ...(source.starters !== undefined && source.starters.length > 0
      ? { starters: source.starters.map(starter => ({ ...starter })) }
      : {}),
    ...(source.suggestedRhythm !== undefined ? { suggestedRhythm: source.suggestedRhythm } : {}),
    ...(clonedIntegrations !== undefined ? { recommendedIntegrations: clonedIntegrations } : {}),
  }
}

function canonicalOrResolved(inputPath: string): string {
  return resolveCanonicalSync(inputPath, process.cwd())
}

function normalizePathForCompare(p: string): string {
  const abs = resolve(p)
  return process.platform === 'darwin' || process.platform === 'win32' ? abs.toLowerCase() : abs
}

function isSameOrInside(target: string, root: string): boolean {
  const t = normalizePathForCompare(target)
  const r = normalizePathForCompare(root)
  const normalizedRoot = r.endsWith(sep) && r.length > 1 ? r.slice(0, -1) : r
  return t === normalizedRoot || t.startsWith(`${normalizedRoot}${sep}`)
}

export interface ValidateDeskDirContext {
  readonly dshHome: string
  readonly userHome: string
  readonly packageDir?: string
  /**
   * `<cabinetHome>` root (`cabinet.yaml`, `shared/`, `shared/confidential/`, `advisors/`, `audit/`,
   * `skills/`). When omitted the documented default `<dshHome>/cabinet` is assumed, so callers that
   * have not been updated still protect a default install (BUG-161).
   */
  readonly dataDir?: string
}

/** Directories under `<cabinetHome>` that must never be adopted as the clean desk workspace. */
const RESERVED_CABINET_SUBDIRS = ['shared', 'advisors', 'audit', 'skills'] as const

export function expandHomePrefix(rawPath: string, userHome: string): string {
  return expandTildePath(rawPath, userHome)
}

/**
 * Validate a user-chosen clean desk directory:
 * - Expands leading `~` against `ctx.userHome`, then hard-refuses relative paths, plugin source dir,
 *   `<dshHome>/sessions`, credential directories, and anything that would turn the cabinet data
 *   directory itself, one of its ancestors, or a reserved subdirectory (`shared/`, `advisors/`,
 *   `audit/`, `skills/`) into the session workspace (BUG-161: the desk must stay disjoint from
 *   `<cabinetHome>`, otherwise `/api/cabinet.source` turns the confidential vault into a readable desk).
 * - Emits gentle non-blocking warnings when the directory contains engineering `AGENTS.md` or `.git`.
 */
export function validateDeskDir(candidatePath: string, ctx: ValidateDeskDirContext): DeskPathValidation {
  const expanded = expandHomePrefix(candidatePath, ctx.userHome)
  if (expanded === '' || !isAbsolute(expanded)) {
    return {
      ok: false,
      errorCode: 'empty_or_relative',
      error: 'Desk directory path must be a non-empty absolute path.',
      warnings: [],
    }
  }
  const canonical = canonicalOrResolved(expanded)
  const dshHome = canonicalOrResolved(ctx.dshHome)
  const userHome = canonicalOrResolved(ctx.userHome)

  const canonicalNorm = normalizePathForCompare(canonical)
  if (canonicalNorm === normalizePathForCompare(userHome) || canonicalNorm === normalizePathForCompare(dshHome)) {
    return {
      ok: false,
      errorCode: 'root_home',
      error: `Desk directory cannot be the user/DSH home directory "${canonical}". Choose a dedicated subdirectory.`,
      warnings: [],
    }
  }

  const forbiddenRoots: Array<{
    root: string
    label: string
    reason: 'sessions' | 'credentials' | 'plugin_package' | 'reserved_subdir'
  }> = [
    { root: join(dshHome, 'sessions'), label: 'DSH sessions directory', reason: 'sessions' },
    // BUG-984: DSH runtime subdirectories and `.credentials*` are never valid desk workspaces.
    { root: join(dshHome, 'attachments'), label: 'DSH attachments directory', reason: 'reserved_subdir' },
    { root: join(dshHome, 'agents'), label: 'DSH agents directory', reason: 'reserved_subdir' },
    { root: join(dshHome, '.credentials'), label: 'DSH credentials path (<dshHome>/.credentials*)', reason: 'credentials' },
    ...SENSITIVE_USER_ENTRIES.map(entry => ({
      root: join(userHome, entry.rel),
      label: `credentials path (${entry.label})`,
      reason: 'credentials' as const,
    })),
  ]
  if (ctx.packageDir !== undefined) {
    forbiddenRoots.push({ root: canonicalOrResolved(ctx.packageDir), label: 'plugin package directory', reason: 'plugin_package' })
  }

  for (const { root, label, reason } of forbiddenRoots) {
    if (isSameOrInside(canonical, root) || isSameOrInside(root, canonical)) {
      return {
        ok: false,
        errorCode: 'forbidden_root',
        forbiddenReason: reason,
        error: `Desk directory "${candidatePath}" conflicts with forbidden ${label}. Choose a dedicated clean directory.`,
        warnings: [],
      }
    }
  }

  // BUG-984: reject credential path segments anywhere (`.ssh`, `.aws`, `.gnupg`, `.netrc`, etc.)
  // and `.credentials*` (case-insensitive) such as `<dshHome>/.credentials.json` or `.credentials-bak`.
  const credSeg = credentialSegmentOf(canonical)
  const hasDotCredentials = canonical.split(/[/\\]/u).some(seg => seg.toLowerCase().startsWith('.credentials'))
  if (credSeg !== undefined || hasDotCredentials) {
    const label = credSeg ?? '.credentials*'
    return {
      ok: false,
      errorCode: 'forbidden_root',
      forbiddenReason: 'credentials',
      error: `Desk directory "${candidatePath}" conflicts with forbidden credential path "${label}". Choose a dedicated clean directory.`,
      warnings: [],
    }
  }

  // BUG-161: the desk workspace must be disjoint from the cabinet data directory. Adopting
  // `<cabinetHome>` (or its ancestor) would hand every seat the confidential vault as its cwd.
  const cabinetHome = canonicalOrResolved(ctx.dataDir ?? join(dshHome, 'cabinet'))
  if (canonicalNorm === normalizePathForCompare(cabinetHome) || isSameOrInside(cabinetHome, canonical)) {
    return {
      ok: false,
      errorCode: 'forbidden_root',
      forbiddenReason: 'cabinet_home',
      error: `Desk directory "${candidatePath}" conflicts with the cabinet data directory "${cabinetHome}". Choose a dedicated clean directory outside <cabinetHome>.`,
      warnings: [],
    }
  }
  for (const reserved of RESERVED_CABINET_SUBDIRS) {
    if (isSameOrInside(canonical, join(cabinetHome, reserved))) {
      return {
        ok: false,
        errorCode: 'forbidden_root',
        forbiddenReason: 'reserved_subdir',
        error: `Desk directory "${candidatePath}" falls inside the reserved cabinet data subdirectory "${reserved}/". Choose a dedicated clean directory.`,
        warnings: [],
      }
    }
  }

  // BUG-362: any ancestor of userHome (such as /Users on macOS or /home on Linux) would expose
  // the home directory tree as cwd even when cabinetHome lives outside userHome.
  if (isSameOrInside(userHome, canonical)) {
    return {
      ok: false,
      errorCode: 'root_home',
      error: `Desk directory cannot contain the user home directory "${canonical}". Choose a dedicated subdirectory.`,
      warnings: [],
    }
  }

  const warnings: string[] = []
  const warningCodes: ('agents_md' | 'git_repo')[] = []
  if (statBoundaryPath(join(canonical, 'AGENTS.md'), 'desk directory').kind === 'ok') {
    warningCodes.push('agents_md')
    warnings.push('Selected directory contains AGENTS.md — engineering repository instructions may bleed into executive advisors.')
  }
  if (statBoundaryPath(join(canonical, '.git'), 'desk directory').kind === 'ok') {
    warningCodes.push('git_repo')
    warnings.push('Selected directory is a Git repository (.git detected) — consider using a clean subfolder for executive desk work.')
  }

  return {
    ok: true,
    canonicalPath: canonical,
    warnings,
    ...(warningCodes.length > 0 ? { warningCodes } : {}),
  }
}
