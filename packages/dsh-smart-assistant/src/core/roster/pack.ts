/**
 * Explicit cabinet blueprint pack compiler, per-seat `seat.yaml` store, `.pack-lock.json` schema,
 * and read-only validation/inspection kernel (zero `@deepseek-ai/*` deps, zero hardcoded seat IDs).
 *
 * @module src/core/roster/pack
 */
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { buildFrozenPromptSnapshot, PEER_ROUTING_CUE_MAX_CHARS, type CabinetSessionRole } from '../brain/snapshot.ts'
import { loadHomeToolPolicies } from '../ifc/tool-policy-store.ts'
import { BOUND_ONLY_HOST_TOOLS } from '../ifc/tool-catalog.ts'
import type { ExternalRootBoundaries } from '../ifc/paths.ts'
import { SafeBoundaryFs, ensureWorkspaceDirectory, statAbsolutePathNoFollow } from '../safety/fs.ts'
import { parseYamlDocument } from '../safety/parse.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { corrupt, describeFailure, ok, readValueOrAbsent, readValueOrUndefined, type ReadResult } from '../safety/result.ts'
import {
  effectiveToolSetForSeat,
  resolveEffectiveCapabilities,
  resolveVisibleSkillsForSeat,
  validateSeatSkillsAgainstCatalog,
  type EffectiveSeatCapabilities,
  type FilteredSkillEntry,
  type SkillPreviewEntry,
} from './capabilities.ts'
import { validateRecommendedIntegrations } from './integrations.ts'
import {
  resolveSeatKnowledgeCollections,
  validateSeatKnowledge,
  type ResolvedKnowledgeCollection,
} from '../knowledge/catalog.ts'
import { loadRoutines, parseRoutineSpec, type RoutineSpec } from './routines.ts'
import {
  CABINET_MANIFEST_FILE,
  loadCabinetManifest,
  parsePackagePackSpec,
  resolvePrimarySeat,
  SEAT_ID_RE,
  validateCabinetManifest,
  validateSeatEntry,
  type ParsedPackagePackSpec,
} from './store.ts'
import type {
  CabinetManifest,
  CabinetPresetId,
  KnowledgeCollectionSpec,
  RecommendedIntegrationSpec,
  SeatRoutingContract,
  SeatSpec,
} from './types.ts'

export const PACK_MANIFEST_FILE = 'pack.yaml'
export const SEAT_MANIFEST_FILE = 'seat.yaml'
export const PACK_LOCK_FILE = '.pack-lock.json'
/** Default bundled blueprint pack identifier when no custom `activePack` is configured. */
export const DEFAULT_BLUEPRINT_PACK_ID = 'executive-cabinet'

/** Result of resolving which blueprint pack directory to seed or inspect. */
export interface ResolvedBlueprintPackLocation {
  readonly requestedId: string
  readonly resolvedId?: string
  readonly packDir?: string
  readonly source?: 'user-home' | 'bundled' | 'package' | 'fallback-default'
  readonly packageName?: string
  readonly warning?: string
}

function resolvePackageRootDir(packageName: string, searchBases: readonly string[]): string | undefined {
  const pkgSegments = packageName.split('/')
  for (const base of searchBases) {
    try {
      const req = createRequire(join(base, 'package.json'))
      const pkgJsonPath = req.resolve(`${packageName}/package.json`)
      const opened = SafeBoundaryFs.open({ root: dirname(pkgJsonPath), label: 'companion package root' })
      if (opened.kind === 'ok') return opened.value.root
    } catch {
      // fall through to the direct node_modules candidate below
    }
    const directCandidate = join(base, 'node_modules', ...pkgSegments, 'package.json')
    if (statAbsolutePathNoFollow(directCandidate, 'companion package manifest').kind === 'ok') {
      const opened = SafeBoundaryFs.open({ root: dirname(directCandidate), label: 'companion package root' })
      if (opened.kind === 'ok') return opened.value.root
    }
  }
  return undefined
}

function resolvePackInsidePackage(
  spec: ParsedPackagePackSpec,
  searchBases: readonly string[],
): { readonly resolvedId: string; readonly packDir: string } | { readonly error: string } {
  const pkgRoot = resolvePackageRootDir(spec.packageName, searchBases)
  if (pkgRoot === undefined) {
    return { error: `companion package "${spec.packageName}" could not be resolved from active search bases` }
  }
  const opened = SafeBoundaryFs.open({ root: pkgRoot, label: `companion package "${spec.packageName}"` })
  if (opened.kind !== 'ok') {
    return { error: 'reason' in opened ? opened.reason : opened.kind }
  }
  let targetPackId = spec.packId
  if (targetPackId === undefined) {
    const packsRel = asRelativePath('packs')
    if (packsRel.kind !== 'ok') return { error: packsRel.kind }
    const listing = opened.value.list(packsRel.value)
    if (listing.kind !== 'ok' || listing.value.length === 0) {
      return { error: `companion package "${spec.packageName}" has no packs/ directory` }
    }
    const candidates = listing.value.filter(entry => SEAT_ID_RE.test(entry))
    if (candidates.includes(DEFAULT_BLUEPRINT_PACK_ID)) {
      targetPackId = DEFAULT_BLUEPRINT_PACK_ID
    } else if (candidates.length === 1 && candidates[0] !== undefined) {
      targetPackId = candidates[0]
    } else {
      return { error: `companion package "${spec.packageName}" contains packs [${candidates.join(', ')}]; specify "${spec.packageName}:<pack-id>"` }
    }
  }
  const packDirRel = asRelativePath(`packs/${targetPackId}`)
  if (packDirRel.kind === 'ok') {
    const packDirCheck = opened.value.statEntry(packDirRel.value)
    if (packDirCheck.kind === 'ok' && packDirCheck.value.kind === 'symlink') {
      return { error: `companion pack "${spec.packageName}:${targetPackId}" refused symlinked pack directory` }
    }
  }
  const manifestRel = asRelativePath(`packs/${targetPackId}/${PACK_MANIFEST_FILE}`)
  if (manifestRel.kind !== 'ok') return { error: manifestRel.kind }
  const manifestFile = opened.value.resolveRegularFile(manifestRel.value)
  if (manifestFile.kind !== 'ok') {
    const detail = manifestFile.kind === 'absent'
      ? `missing packs/${targetPackId}/${PACK_MANIFEST_FILE}`
      : ('reason' in manifestFile ? manifestFile.reason : manifestFile.kind)
    return { error: `companion package "${spec.packageName}" (${detail})` }
  }
  return {
    resolvedId: targetPackId,
    packDir: dirname(manifestFile.value),
  }
}

/**
 * Resolve `activePack` across `<dshHome>/packs/<id>` (user-installed packs first),
 * `<packageDir>/packs/<id>` (shipped packs), and Day-0 installed npm companion packages
 * (`<pkgName>` or `<pkgName>:<pack-id>` fenced by `SafeBoundaryFs`), falling back cleanly
 * to the default pack with an explicit warning when resolution fails.
 */
export function resolveBlueprintPackLocation(options: {
  readonly packageDir: string
  readonly dshHome?: string | undefined
  readonly activePack?: string | undefined
  readonly resolveFromDirs?: readonly string[] | undefined
}): ResolvedBlueprintPackLocation {
  const { packageDir, dshHome, activePack, resolveFromDirs } = options
  const trimmed = activePack?.trim() ?? ''
  const requestedId = trimmed !== '' ? trimmed : DEFAULT_BLUEPRINT_PACK_ID
  const bundledDefault = join(packageDir, 'packs', DEFAULT_BLUEPRINT_PACK_ID)
  const bundledDefaultExists = (): boolean => statAbsolutePathNoFollow(bundledDefault, 'bundled default pack').kind === 'ok'

  const resolveViaPackage = (spec: ParsedPackagePackSpec): ResolvedBlueprintPackLocation | undefined => {
    const searchBases = [
      ...(resolveFromDirs ?? []),
      ...(dshHome !== undefined ? [dshHome] : []),
      packageDir,
      process.cwd(),
    ]
    const pkgRes = resolvePackInsidePackage(spec, searchBases)
    if ('packDir' in pkgRes) {
      return {
        requestedId,
        resolvedId: pkgRes.resolvedId,
        packDir: pkgRes.packDir,
        source: 'package',
        packageName: spec.packageName,
      }
    }
    return undefined
  }

  if (!SEAT_ID_RE.test(requestedId)) {
    const packageSpec = parsePackagePackSpec(requestedId, false)
    if (packageSpec !== undefined) {
      const resolvedPkg = resolveViaPackage(packageSpec)
      if (resolvedPkg !== undefined) return resolvedPkg
      const searchBases = [
        ...(resolveFromDirs ?? []),
        ...(dshHome !== undefined ? [dshHome] : []),
        packageDir,
        process.cwd(),
      ]
      const pkgRes = resolvePackInsidePackage(packageSpec, searchBases)
      const hasDefault = bundledDefaultExists()
      return {
        requestedId,
        ...(hasDefault ? { resolvedId: DEFAULT_BLUEPRINT_PACK_ID, packDir: bundledDefault, source: 'fallback-default' as const } : {}),
        warning: `${'error' in pkgRes ? pkgRes.error : 'companion package failed'}; ${hasDefault ? `falling back to "${DEFAULT_BLUEPRINT_PACK_ID}"` : 'no default pack available'}`,
      }
    }

    const hasDefault = bundledDefaultExists()
    return {
      requestedId,
      ...(hasDefault ? { resolvedId: DEFAULT_BLUEPRINT_PACK_ID, packDir: bundledDefault, source: 'fallback-default' as const } : {}),
      warning: `invalid activePack "${requestedId}" (must be kebab-case identifier or <pkg>[:<pack-id>]); ${hasDefault ? `falling back to "${DEFAULT_BLUEPRINT_PACK_ID}"` : 'no default pack available'}`,
    }
  }

  const userPacksRoot = dshHome !== undefined ? join(dshHome, 'packs') : undefined
  const userCandidate = userPacksRoot !== undefined ? join(userPacksRoot, requestedId) : undefined
  if (userCandidate !== undefined && userPacksRoot !== undefined) {
    const candidateStat = statAbsolutePathNoFollow(userCandidate, 'user pack directory')
    if (candidateStat.kind === 'ok') {
      const packsStat = statAbsolutePathNoFollow(userPacksRoot, 'user packs root')
      const isSymlinked = (packsStat.kind === 'ok' && packsStat.value.kind === 'symlink')
        || candidateStat.value.kind === 'symlink'
      let insideRoot = false
      if (!isSymlinked && candidateStat.value.kind === 'directory') {
        const canonicalRoot = SafeBoundaryFs.open({ root: userPacksRoot, label: 'user packs root' })
        const canonicalDir = SafeBoundaryFs.open({ root: userCandidate, label: 'user pack directory' })
        if (canonicalRoot.kind === 'ok' && canonicalDir.kind === 'ok') {
          insideRoot = canonicalDir.value.root === join(canonicalRoot.value.root, requestedId)
        }
      }
      if (!insideRoot) {
        const hasDefault = bundledDefaultExists()
        return {
          requestedId,
          ...(hasDefault ? { resolvedId: DEFAULT_BLUEPRINT_PACK_ID, packDir: bundledDefault, source: 'fallback-default' as const } : {}),
          warning: `refused unsafe user pack directory "${userCandidate}" (symlink or escape outside ${userPacksRoot}); ${hasDefault ? `falling back to "${DEFAULT_BLUEPRINT_PACK_ID}"` : 'no default pack available'}`,
        }
      }
      return { requestedId, resolvedId: requestedId, packDir: userCandidate, source: 'user-home' }
    }
  }

  const bundledCandidate = join(packageDir, 'packs', requestedId)
  const bundledCandidateStat = statAbsolutePathNoFollow(bundledCandidate, 'bundled pack directory')
  if (bundledCandidateStat.kind === 'ok' && bundledCandidateStat.value.kind !== 'symlink') {
    return { requestedId, resolvedId: requestedId, packDir: bundledCandidate, source: 'bundled' }
  }

  const unscopedPkgSpec = parsePackagePackSpec(requestedId, true)
  if (unscopedPkgSpec !== undefined) {
    const resolvedPkg = resolveViaPackage(unscopedPkgSpec)
    if (resolvedPkg !== undefined) return resolvedPkg
  }

  if (requestedId !== DEFAULT_BLUEPRINT_PACK_ID && bundledDefaultExists()) {
    return {
      requestedId,
      resolvedId: DEFAULT_BLUEPRINT_PACK_ID,
      packDir: bundledDefault,
      source: 'fallback-default',
      warning: `activePack "${requestedId}" not found under ${userCandidate !== undefined ? `${userCandidate} or ` : ''}${bundledCandidate}; falling back to default pack "${DEFAULT_BLUEPRINT_PACK_ID}"`,
    }
  }

  return {
    requestedId,
    warning: `activePack "${requestedId}" could not be resolved (checked ${userCandidate !== undefined ? `${userCandidate} and ` : ''}${bundledCandidate})`,
  }
}

export interface PackGroupSpec {
  readonly id: string
  readonly label: string
  readonly seats: readonly string[]
}

export interface PackOrganizationSpec {
  readonly topology: 'hub-and-spoke'
  readonly primarySeatId: string
  readonly autoConnectNewSeatsToPrimary: boolean
  readonly groups?: readonly PackGroupSpec[]
  readonly lobbyTriageGuidance?: string
}

export interface PackManifest {
  readonly schemaVersion: 1
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly organization: PackOrganizationSpec
  readonly seats: readonly string[]
  readonly knowledge?: readonly KnowledgeCollectionSpec[]
  readonly recommendedIntegrations?: readonly RecommendedIntegrationSpec[]
}

export interface CompiledCabinetPack {
  readonly pack: PackManifest
  readonly manifest: CabinetManifest
  readonly routines: readonly RoutineSpec[]
}

export interface PackLockEntry {
  readonly sha256: string
  readonly seatId?: string
}

export interface PackLockFile {
  readonly schemaVersion: 1
  readonly packId: string
  readonly entries: Record<string, PackLockEntry>
}

export interface CabinetSeatInspection {
  readonly id: string
  readonly displayName: string
  readonly preset: CabinetPresetId
  readonly clearance: SeatSpec['clearance']
  readonly primary: boolean
  readonly disabled: boolean
  readonly canDispatch: boolean
  readonly canConsult: readonly string[]
  readonly skills: readonly string[]
  readonly effectiveCapabilities: EffectiveSeatCapabilities
  readonly knowledgeCollections: readonly ResolvedKnowledgeCollection[]
  readonly routing?: SeatRoutingContract
  readonly suggestedRhythm?: string
  readonly authorizedDirsCount: number
  readonly currentSessionId?: string
  readonly routineIds: readonly string[]
  readonly hasSeatYaml: boolean
  readonly hasSoul: boolean
  readonly hasMemory: boolean
}

export interface CabinetInspectionReport {
  readonly ok: boolean
  readonly mode: 'pack' | 'home'
  readonly rootDir: string
  readonly packId?: string
  readonly topology: 'hub-and-spoke'
  readonly primarySeatId?: string
  readonly autoConnectNewSeatsToPrimary: boolean
  readonly groups: readonly PackGroupSpec[]
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
  readonly seats: readonly CabinetSeatInspection[]
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

const PACK_KEYS = new Set([
  'schemaVersion',
  'id',
  'name',
  'description',
  'organization',
  'seats',
  'knowledge',
  'recommendedIntegrations',
  '$schema',
])
const ORG_KEYS = new Set(['topology', 'primarySeatId', 'autoConnectNewSeatsToPrimary', 'groups', 'lobbyTriageGuidance'])
const GROUP_KEYS = new Set(['id', 'label', 'seats'])

/** Validate decoded `pack.yaml` structure. */
export function parseAndValidatePackManifest(raw: unknown): ReadResult<PackManifest> {
  if (!isPlainRecord(raw)) return corrupt('pack.yaml root must be a YAML mapping')
  for (const key of Object.keys(raw)) {
    if (!PACK_KEYS.has(key)) return corrupt(`pack.yaml has unknown root key "${key}"`)
  }
  if (raw.schemaVersion !== 1) return corrupt(`pack.yaml schemaVersion must be 1 (got ${String(raw.schemaVersion)})`)
  if (typeof raw.id !== 'string' || !SEAT_ID_RE.test(raw.id.trim())) {
    return corrupt(`pack.yaml.id must match ${String(SEAT_ID_RE)}`)
  }
  if (typeof raw.name !== 'string' || raw.name.trim() === '') {
    return corrupt('pack.yaml.name must be a non-empty string')
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    return corrupt('pack.yaml.description must be a string when present')
  }
  if (!isPlainRecord(raw.organization)) {
    return corrupt('pack.yaml.organization must be a mapping')
  }
  for (const key of Object.keys(raw.organization)) {
    if (!ORG_KEYS.has(key)) return corrupt(`pack.yaml.organization has unknown key "${key}"`)
  }
  if (raw.organization.topology !== 'hub-and-spoke') {
    return corrupt('pack.yaml.organization.topology must be "hub-and-spoke"')
  }
  if (typeof raw.organization.primarySeatId !== 'string' || !SEAT_ID_RE.test(raw.organization.primarySeatId.trim())) {
    return corrupt('pack.yaml.organization.primarySeatId must be a valid seat id')
  }
  if (typeof raw.organization.autoConnectNewSeatsToPrimary !== 'boolean') {
    return corrupt('pack.yaml.organization.autoConnectNewSeatsToPrimary must be a boolean')
  }
  if (!Array.isArray(raw.seats) || raw.seats.length === 0) {
    return corrupt('pack.yaml.seats must be a non-empty array of seat ids')
  }

  const seats: string[] = []
  const seen = new Set<string>()
  const rawSeats: readonly unknown[] = raw.seats
  for (let i = 0; i < rawSeats.length; i += 1) {
    const entry = rawSeats[i]
    if (typeof entry !== 'string' || !SEAT_ID_RE.test(entry.trim())) {
      return corrupt(`pack.yaml.seats[${i}] must be a valid seat id`)
    }
    const id = entry.trim()
    if (seen.has(id)) return corrupt(`pack.yaml.seats duplicates seat id "${id}"`)
    seen.add(id)
    seats.push(id)
  }

  const primarySeatId = raw.organization.primarySeatId.trim()
  if (!seen.has(primarySeatId)) {
    return corrupt(`pack.yaml.organization.primarySeatId "${primarySeatId}" is missing from pack.yaml.seats`)
  }

  let groups: PackGroupSpec[] | undefined
  if (raw.organization.groups !== undefined) {
    if (!Array.isArray(raw.organization.groups)) {
      return corrupt('pack.yaml.organization.groups must be an array')
    }
    groups = []
    const seenGroups = new Set<string>()
    const rawGroups: readonly unknown[] = raw.organization.groups
    for (let i = 0; i < rawGroups.length; i += 1) {
      const g = rawGroups[i]
      if (!isPlainRecord(g)) return corrupt(`pack.yaml.organization.groups[${i}] must be a mapping`)
      for (const k of Object.keys(g)) {
        if (!GROUP_KEYS.has(k)) return corrupt(`pack.yaml.organization.groups[${i}] has unknown key "${k}"`)
      }
      if (typeof g.id !== 'string' || !SEAT_ID_RE.test(g.id.trim())) {
        return corrupt(`pack.yaml.organization.groups[${i}].id must be a valid kebab-case id`)
      }
      const gid = g.id.trim()
      if (seenGroups.has(gid)) return corrupt(`pack.yaml.organization.groups duplicates id "${gid}"`)
      seenGroups.add(gid)
      if (typeof g.label !== 'string' || g.label.trim() === '') {
        return corrupt(`pack.yaml.organization.groups[${i}].label must be a non-empty string`)
      }
      if (!Array.isArray(g.seats)) {
        return corrupt(`pack.yaml.organization.groups[${i}].seats must be an array`)
      }
      const gSeats: string[] = []
      for (const gs of g.seats) {
        if (typeof gs !== 'string' || !seen.has(gs.trim())) {
          return corrupt(`pack.yaml.organization.groups[${i}].seats references unknown seat "${String(gs)}"`)
        }
        gSeats.push(gs.trim())
      }
      groups.push({ id: gid, label: g.label.trim(), seats: gSeats })
    }
  }

  let lobbyTriageGuidance: string | undefined
  if (raw.organization.lobbyTriageGuidance !== undefined) {
    if (typeof raw.organization.lobbyTriageGuidance !== 'string' || raw.organization.lobbyTriageGuidance.trim() === '') {
      return corrupt('pack.yaml.organization.lobbyTriageGuidance must be a non-empty string')
    }
    const trimmedTriage = raw.organization.lobbyTriageGuidance.trim()
    if (trimmedTriage.length > 2000) {
      return corrupt('pack.yaml.organization.lobbyTriageGuidance must be at most 2000 characters')
    }
    lobbyTriageGuidance = trimmedTriage
  }

  // BUG-652: a blueprint pack may declare cabinet-relative shared collections, never host mounts.
  const sharedKnowledge = validateSeatKnowledge(
    raw.knowledge,
    'cabinet-general',
    'confidential',
    'pack.yaml',
    undefined,
    { allowMount: false },
  )
  if (sharedKnowledge.kind !== 'ok') return sharedKnowledge

  const recommendedIntegrations = validateRecommendedIntegrations(raw.recommendedIntegrations, 'pack.yaml')
  if (recommendedIntegrations.kind !== 'ok') return recommendedIntegrations

  return ok({
    schemaVersion: 1,
    id: raw.id.trim(),
    name: raw.name.trim(),
    ...(typeof raw.description === 'string' && raw.description.trim() !== '' ? { description: raw.description.trim() } : {}),
    organization: {
      topology: 'hub-and-spoke',
      primarySeatId,
      autoConnectNewSeatsToPrimary: raw.organization.autoConnectNewSeatsToPrimary,
      ...(groups !== undefined ? { groups } : {}),
      ...(lobbyTriageGuidance !== undefined ? { lobbyTriageGuidance } : {}),
    },
    seats,
    ...(sharedKnowledge.value !== undefined && sharedKnowledge.value.length > 0 ? { knowledge: sharedKnowledge.value } : {}),
    ...(recommendedIntegrations.value !== undefined ? { recommendedIntegrations: recommendedIntegrations.value } : {}),
  })
}

const SEAT_YAML_EXTRA_KEYS = new Set(['routines'])

/** Parse and validate one `advisors/<id>/seat.yaml` document (including cohesive `routines`). */
export function parseAndValidateSeatYaml(
  raw: unknown,
  expectedSeatId: string,
  boundaries?: ExternalRootBoundaries,
): ReadResult<{ readonly seat: SeatSpec; readonly routines: readonly RoutineSpec[] }> {
  const label = `advisors/${expectedSeatId}/seat.yaml`
  const validated = validateSeatEntry(raw, label, SEAT_YAML_EXTRA_KEYS, boundaries)
  if (validated.kind !== 'ok') return validated
  if (validated.value.id !== expectedSeatId) {
    return corrupt(`${label}.id "${validated.value.id}" does not match folder name "${expectedSeatId}"`)
  }
  const routines: RoutineSpec[] = []
  if (isPlainRecord(raw) && raw.routines !== undefined) {
    if (!Array.isArray(raw.routines)) return corrupt(`${label}.routines must be an array`)
    const seenRoutineIds = new Set<string>()
    for (let i = 0; i < raw.routines.length; i += 1) {
      const parsed = parseRoutineSpec(raw.routines[i], expectedSeatId)
      if (parsed === undefined) {
        return corrupt(`${label}.routines[${i}] is invalid`)
      }
      if (seenRoutineIds.has(parsed.id)) {
        return corrupt(`${label}.routines duplicates id "${parsed.id}"`)
      }
      seenRoutineIds.add(parsed.id)
      routines.push(parsed)
    }
  }
  return ok({ seat: validated.value, routines })
}

const PACK_ALLOWED_ROOT_FILES = new Set([PACK_MANIFEST_FILE, 'USER.md'])
const PACK_ALLOWED_SHARED_FILES = new Set(['MEMORY.md', 'commitments.md'])

/**
 * Single-source allowlist predicate for distributable blueprint pack files.
 * Shared across `compilePackDirectory`, `bootstrapCabinetHome`, and `planPackUpgrade`.
 */
export function classifyBlueprintPackPath(
  rawRelPath: string,
  declaredSeatIds?: ReadonlySet<string>,
): { readonly allowed: true } | { readonly allowed: false; readonly reason: string } {
  if (rawRelPath === '' || rawRelPath.includes('\0')) {
    return { allowed: false, reason: `invalid pack path "${rawRelPath}"` }
  }
  const normalized = rawRelPath.replaceAll('\\', '/')
  if (normalized.startsWith('/') || normalized.endsWith('/') || /^[A-Za-z]:\//u.test(normalized)) {
    return { allowed: false, reason: `pack path "${rawRelPath}" must be relative without leading/trailing slashes` }
  }
  const segments = normalized.split('/')
  if (segments.some(seg => seg === '' || seg === '.' || seg === '..')) {
    return { allowed: false, reason: `pack path "${rawRelPath}" contains invalid traversal or empty segments` }
  }
  const first = segments[0] ?? ''
  if (segments.length === 1) {
    if (PACK_ALLOWED_ROOT_FILES.has(first)) return { allowed: true }
    return { allowed: false, reason: `file "${normalized}" is outside the blueprint pack allowlist` }
  }
  if (first === 'desk' || first === 'skills') {
    return { allowed: true }
  }
  if (first === 'shared') {
    const second = segments[1] ?? ''
    if (segments.length === 2 && PACK_ALLOWED_SHARED_FILES.has(second)) return { allowed: true }
    if (segments.length >= 3 && second === 'knowledge') return { allowed: true }
    return { allowed: false, reason: `file "${normalized}" is forbidden in blueprint packs (shared/ allows only MEMORY.md, commitments.md, and knowledge/**)` }
  }
  if (first === 'advisors' && segments.length >= 3) {
    const seatId = segments[1] ?? ''
    if (!SEAT_ID_RE.test(seatId)) {
      return { allowed: false, reason: `pack path "${normalized}" references invalid seat id "${seatId}"` }
    }
    if (declaredSeatIds !== undefined && !declaredSeatIds.has(seatId)) {
      return { allowed: false, reason: `pack path "${normalized}" references undeclared seat "${seatId}"` }
    }
    // Any additional non-control-plane file under a declared advisor directory is allowed
    // (upstream packs may ship new notes or assets for a seat).
    return { allowed: true }
  }
  return { allowed: false, reason: `file "${normalized}" is outside the blueprint pack allowlist` }
}

/** Load and compile an explicit blueprint pack directory (`pack.yaml` + `advisors/<id>/seat.yaml`). */
export function compilePackDirectory(packDir: string): ReadResult<CompiledCabinetPack> {
  const opened = SafeBoundaryFs.open({ root: packDir, label: 'cabinet blueprint pack' })
  if (opened.kind !== 'ok') return opened
  const packRel = asRelativePath(PACK_MANIFEST_FILE)
  if (packRel.kind !== 'ok') return packRel
  const packRaw = opened.value.readYaml<unknown>(packRel.value, (v): v is unknown => v !== undefined)
  if (packRaw.kind !== 'ok') return packRaw
  const packRes = parseAndValidatePackManifest(packRaw.value)
  if (packRes.kind !== 'ok') return packRes
  const pack = packRes.value

  const declaredSeatIds = new Set(pack.seats)
  const validatePackTree = (rel: RelativePath | undefined): string | undefined => {
    const listed = rel === undefined ? opened.value.listEntries() : opened.value.listEntries(rel)
    if (listed.kind !== 'ok') return describeFailure(listed) ?? `cannot list pack directory "${packDir}"`
    for (const entry of [...listed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const relPath = rel === undefined ? entry.name : `${rel}/${entry.name}`
      if (entry.kind === 'symlink') return `pack "${pack.id}" contains forbidden symlink "${relPath}"`
      if (entry.kind === 'other') return `pack "${pack.id}" contains unsupported file entry "${relPath}"`
      const childRel = asRelativePath(relPath)
      if (childRel.kind !== 'ok') return `pack "${pack.id}" has invalid path "${relPath}"`
      if (entry.kind === 'directory') {
        const nested = validatePackTree(childRel.value)
        if (nested !== undefined) return nested
        continue
      }
      const verdict = classifyBlueprintPackPath(relPath, declaredSeatIds)
      if (!verdict.allowed) return `pack "${pack.id}" rejected: ${verdict.reason}`
    }
    return undefined
  }
  const treeError = validatePackTree(undefined)
  if (treeError !== undefined) return corrupt(treeError)

  const seats: SeatSpec[] = []
  const routines: RoutineSpec[] = []
  const seenRoutineIds = new Set<string>()

  for (const seatId of pack.seats) {
    const seatRel = asRelativePath(`advisors/${seatId}/${SEAT_MANIFEST_FILE}`)
    if (seatRel.kind !== 'ok') return seatRel
    const seatRaw = opened.value.readYaml<unknown>(seatRel.value, (v): v is unknown => v !== undefined)
    if (seatRaw.kind !== 'ok') return seatRaw
    const parsedSeat = parseAndValidateSeatYaml(seatRaw.value, seatId, { dataDir: resolve(packDir) })
    if (parsedSeat.kind !== 'ok') return parsedSeat
    // BUG-685: a distributable blueprint pack must not bind host-specific authority/paths. The
    // principal adds authorizedDirs / mount collections to the installed <cabinetHome>/cabinet.yaml.
    if (parsedSeat.value.seat.authorizedDirs.length > 0) {
      return corrupt(`pack "${pack.id}" seat "${seatId}" must not declare host authorizedDirs (a blueprint pack cannot ship local absolute paths)`)
    }
    if ((parsedSeat.value.seat.knowledge ?? []).some(col => col.scope === 'mount')) {
      return corrupt(`pack "${pack.id}" seat "${seatId}" must not declare scope: "mount" knowledge (blueprint packs cannot bind host directories)`)
    }
    seats.push(parsedSeat.value.seat)
    for (const r of parsedSeat.value.routines) {
      if (seenRoutineIds.has(r.id)) {
        return corrupt(`pack "${pack.id}" duplicates routine id "${r.id}"`)
      }
      seenRoutineIds.add(r.id)
      routines.push(r)
    }
  }

  const manifestCandidate: CabinetManifest = {
    schemaVersion: 1,
    revision: 1,
    activePack: pack.id,
    seats,
  }
  const validatedManifest = validateCabinetManifest(manifestCandidate, { dataDir: resolve(packDir) })
  if (validatedManifest.kind !== 'ok') return validatedManifest

  const resolvedPrimary = resolvePrimarySeat(validatedManifest.value)
  if (resolvedPrimary === undefined || resolvedPrimary.id !== pack.organization.primarySeatId) {
    return corrupt(`pack "${pack.id}" organization.primarySeatId "${pack.organization.primarySeatId}" must resolve to an enabled primary cabinet-general seat`)
  }

  return ok({
    pack,
    manifest: validatedManifest.value,
    routines,
  })
}

/** Serialize one declarative `SeatSpec` to `seat.yaml` (omits volatile `currentSessionId`). */
export function serializeSeatYaml(seat: SeatSpec, routines?: readonly RoutineSpec[]): string {
  const { currentSessionId: _volatileSid, ...declarative } = seat
  const payload: Record<string, unknown> = { ...declarative }
  if (routines !== undefined && routines.length > 0) {
    payload.routines = routines.map(({
      seatId: _omitSeatId,
      scheduleId: _omitSchedId,
      lastRunAt: _omitLastRun,
      lastStatus: _omitLastStatus,
      lastSummary: _omitLastSum,
      sourceSessionId: _omitSrcSid,
      sourceQuote: _omitSrcQuote,
      lastTrigger: _omitTrig,
      ...clean
    }) => clean)
  }
  return stringifyYaml(payload)
}

/** Persist `<dataDir>/advisors/<seat.id>/seat.yaml` atomically while preserving existing declarative routines if present. */
/**
 * Persist a seat's per-seat declarative `seat.yaml` while preserving any embedded `routines`
 * section on the existing file. Rejects symlinks anywhere along `dataDir/advisors/<seat.id>/seat.yaml`.
 */
export function writeSeatYaml(dataDir: string, seat: SeatSpec): void {
  const resolvedDataDir = resolve(dataDir)
  const ensuredData = ensureWorkspaceDirectory(resolvedDataDir)
  if (ensuredData.kind !== 'ok') throw new Error(describeFailure(ensuredData) ?? `writeSeatYaml cannot prepare ${resolvedDataDir}`)
  const openedData = SafeBoundaryFs.open({ root: ensuredData.value, label: 'cabinet data directory' })
  if (openedData.kind !== 'ok') throw new Error(describeFailure(openedData) ?? `writeSeatYaml cannot open ${resolvedDataDir}`)
  const dataBoundary = openedData.value
  const advisorsRoot = join(resolvedDataDir, 'advisors')
  const advisorDir = join(advisorsRoot, seat.id)
  const target = join(advisorDir, SEAT_MANIFEST_FILE)
  const targetRelStr = `advisors/${seat.id}/${SEAT_MANIFEST_FILE}`

  for (const [label, relStr, expectedType] of [
    ['advisors directory', 'advisors', 'dir'],
    [`advisors/${seat.id}`, `advisors/${seat.id}`, 'dir'],
    [`advisors/${seat.id}/${SEAT_MANIFEST_FILE}`, targetRelStr, 'file'],
  ] as const) {
    const rel = asRelativePath(relStr)
    if (rel.kind !== 'ok') throw new Error(rel.reason)
    const stat = dataBoundary.statEntry(rel.value)
    const checkPath = join(resolvedDataDir, relStr)
    if (stat.kind === 'absent') continue
    if (stat.kind !== 'ok' || stat.value.kind === 'symlink') {
      throw new Error(`writeSeatYaml refused symlink at ${label} (${checkPath})`)
    }
    if (expectedType === 'dir' && stat.value.kind !== 'directory') {
      throw new Error(`writeSeatYaml expected directory at ${label} (${checkPath})`)
    }
    if (expectedType === 'file' && stat.value.kind !== 'file') {
      throw new Error(`writeSeatYaml expected regular file at ${label} (${checkPath})`)
    }
  }

  const ensuredAdvisor = ensureWorkspaceDirectory(advisorDir)
  if (ensuredAdvisor.kind !== 'ok') throw new Error(describeFailure(ensuredAdvisor) ?? `writeSeatYaml cannot prepare ${advisorDir}`)
  if (ensuredAdvisor.value !== join(dataBoundary.root, 'advisors', seat.id)) {
    throw new Error(`writeSeatYaml refused path escape for advisors/${seat.id} (${ensuredAdvisor.value})`)
  }

  const readExistingSeatRoutines = (): readonly RoutineSpec[] | undefined => {
    const boundary = SafeBoundaryFs.open({ root: ensuredAdvisor.value, label: `seat directory (${seat.id})` })
    if (boundary.kind !== 'ok') {
      throw new Error(`writeSeatYaml cannot open seat directory (${seat.id}): ${describeFailure(boundary) ?? boundary.kind}`)
    }
    const rel = asRelativePath(SEAT_MANIFEST_FILE)
    if (rel.kind !== 'ok') throw new Error(rel.reason)
    const readRes = boundary.value.readText(rel.value)
    if (readRes.kind === 'escaped') {
      throw new Error(`writeSeatYaml refused escaping ${SEAT_MANIFEST_FILE}: ${readRes.attempted} (${readRes.boundary})`)
    }
    if (readRes.kind === 'absent') return undefined
    if (readRes.kind !== 'ok') {
      throw new Error(`writeSeatYaml cannot read existing ${SEAT_MANIFEST_FILE}: ${describeFailure(readRes) ?? readRes.kind}`)
    }
    const raw = parseYamlDocument<unknown>(readRes.value, (v): v is unknown => v !== undefined)
    if (raw.kind !== 'ok') {
      throw new Error(`writeSeatYaml cannot parse existing ${SEAT_MANIFEST_FILE}: ${describeFailure(raw) ?? raw.kind}`)
    }
    const parsed = parseAndValidateSeatYaml(raw.value, seat.id)
    if (parsed.kind === 'ok') {
      return parsed.value.routines.length > 0 ? parsed.value.routines : undefined
    }
    // BUG-985: preserve valid embedded routines even when an unrelated seat.yaml field
    // fails validation (e.g. unknown custom field / schema drift) so saving never wipes them.
    if (isPlainRecord(raw.value) && Array.isArray(raw.value.routines)) {
      const recovered: RoutineSpec[] = []
      const seenIds = new Set<string>()
      for (const entry of raw.value.routines) {
        const r = parseRoutineSpec(entry, seat.id)
        if (r !== undefined && !seenIds.has(r.id)) {
          seenIds.add(r.id)
          recovered.push(r)
        }
      }
      return recovered.length > 0 ? recovered : undefined
    }
    throw new Error(`writeSeatYaml refused corrupt existing ${SEAT_MANIFEST_FILE}: ${describeFailure(parsed) ?? parsed.kind}`)
  }
  const existingRoutines = readExistingSeatRoutines()
  const targetRel = asRelativePath(targetRelStr)
  if (targetRel.kind !== 'ok') throw new Error(targetRel.reason)
  const wrote = dataBoundary.writeTextSync(targetRel.value, serializeSeatYaml(seat, existingRoutines))
  if (wrote.kind !== 'ok') throw new Error(describeFailure(wrote) ?? `writeSeatYaml cannot write ${target}`)
}

/** Load optional `<dataDir>/pack.yaml` from an active cabinet home. */
export function loadHomePackManifest(dataDir: string): ReadResult<PackManifest> {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(PACK_MANIFEST_FILE)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readYaml<unknown>(rel.value, (v): v is unknown => v !== undefined)
  if (parsed.kind !== 'ok') return parsed
  return parseAndValidatePackManifest(parsed.value)
}

/**
 * Load `<dataDir>/cabinet.yaml` and overlay any present `<dataDir>/advisors/<id>/seat.yaml`
 * declarative definitions while preserving runtime `currentSessionId`, `revision`, and `deskDir`.
 * Rejects symlinks or escaping targets under `advisors/` fail-closed.
 */
export function loadEffectiveCabinetManifest(
  dataDir: string,
  boundaries?: ExternalRootBoundaries,
): ReadResult<CabinetManifest> {
  const scoped: ExternalRootBoundaries = boundaries ?? { dataDir: resolve(dataDir) }
  const base = loadCabinetManifest(dataDir, scoped)
  if (base.kind !== 'ok') return base

  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened

  const advisorsRel = asRelativePath('advisors')
  if (advisorsRel.kind === 'ok') {
    const advisorsDirSt = opened.value.statEntry(advisorsRel.value)
    if (advisorsDirSt.kind === 'ok' && advisorsDirSt.value.kind === 'symlink') {
      return corrupt('advisors directory must not be a symlink')
    }
  }

  const mergedSeats: SeatSpec[] = []
  let changed = false

  for (const seat of base.value.seats) {
    const advisorRel = asRelativePath(`advisors/${seat.id}`)
    if (advisorRel.kind === 'ok') {
      const advisorDirSt = opened.value.statEntry(advisorRel.value)
      if (advisorDirSt.kind === 'ok' && advisorDirSt.value.kind === 'symlink') {
        return corrupt(`advisors/${seat.id} must not be a symlink`)
      }
    }
    const seatRel = asRelativePath(`advisors/${seat.id}/${SEAT_MANIFEST_FILE}`)
    if (seatRel.kind !== 'ok') return seatRel
    const rawRead = opened.value.readText(seatRel.value)
    if (rawRead.kind === 'absent') {
      mergedSeats.push(seat)
      continue
    }
    if (rawRead.kind !== 'ok') return rawRead
    const parsedRaw = parseYamlDocument<unknown>(rawRead.value, (v): v is unknown => v !== undefined)
    if (parsedRaw.kind !== 'ok') return parsedRaw
    const validatedSeat = parseAndValidateSeatYaml(parsedRaw.value, seat.id, scoped)
    if (validatedSeat.kind !== 'ok') return validatedSeat
    mergedSeats.push({
      ...validatedSeat.value.seat,
      // BUG-741: runtime session ownership (current + retired chapters) always lives in
      // cabinet.yaml, never in the declarative seat.yaml overlay; preserve both.
      ...(seat.currentSessionId !== undefined ? { currentSessionId: seat.currentSessionId } : {}),
      ...(seat.retiredSessionIds !== undefined ? { retiredSessionIds: seat.retiredSessionIds } : {}),
    })
    changed = true
  }

  if (!changed) return base
  return validateCabinetManifest({
    ...base.value,
    seats: mergedSeats,
  }, scoped)
}

/** Inspect and validate either a blueprint pack directory (`packDir`) or an active `<cabinetHome>` (`dataDir`). */
export function inspectCabinetWorkspace(options: {
  readonly dataDir?: string
  readonly packDir?: string
  readonly curatedSkillsDir?: string
  /**
   * Host identities the active cabinet home may never cover (BUG-652/664/666). The host passes all
   * three so this inspector reports what `checkHardGuardSync` will actually enforce; a pure caller
   * that cannot know `dshHome` still gets the `userHome` default from `assertAllowedExternalRoot`.
   */
  readonly boundaries?: ExternalRootBoundaries
}): CabinetInspectionReport {
  const errors: string[] = []
  const warnings: string[] = []

  if (options.packDir !== undefined) {
    const rootDir = resolve(options.packDir)
    const compiled = compilePackDirectory(rootDir)
    if (compiled.kind !== 'ok') {
      return {
        ok: false,
        mode: 'pack',
        rootDir,
        topology: 'hub-and-spoke',
        autoConnectNewSeatsToPrimary: true,
        groups: [],
        errors: [compiled.kind === 'corrupt' ? compiled.reason : `${compiled.kind} (${rootDir})`],
        warnings,
        seats: [],
      }
    }
    const { pack, manifest, routines } = compiled.value
    const primary = resolvePrimarySeat(manifest)
    const advisorsOnDisk: string[] = []
    const workspaceOpened = SafeBoundaryFs.open({ root: rootDir, label: 'cabinet workspace' })
    const advisorsOnDiskRel = asRelativePath('advisors')
    if (workspaceOpened.kind === 'ok' && advisorsOnDiskRel.kind === 'ok') {
      const listed = workspaceOpened.value.listEntries(advisorsOnDiskRel.value)
      if (listed.kind !== 'ok') throw new Error(describeFailure(listed) ?? `cannot list ${join(rootDir, 'advisors')}`)
      for (const entry of listed.value) {
        if (entry.kind === 'directory') advisorsOnDisk.push(entry.name)
      }
    }
    for (const dirName of advisorsOnDisk) {
      if (!pack.seats.includes(dirName)) {
        warnings.push(`advisors/${dirName}/ exists on disk but is not listed in pack.yaml.seats`)
      }
    }
    const seats = inspectManifestSeats({
      rootDir,
      manifest,
      routines,
      sharedKnowledge: pack.knowledge,
      ...(options.curatedSkillsDir !== undefined ? { curatedSkillsDir: options.curatedSkillsDir } : {}),
      ...(options.boundaries !== undefined ? { boundaries: options.boundaries } : {}),
      checkLstatSoul: false,
      includeCurrentSessionId: false,
      errors,
      warnings,
    })
    collectPrimaryConsultWarnings(primary, manifest.seats, warnings)
    return {
      ok: errors.length === 0,
      mode: 'pack',
      rootDir,
      packId: pack.id,
      topology: pack.organization.topology,
      ...(primary !== undefined ? { primarySeatId: primary.id } : {}),
      autoConnectNewSeatsToPrimary: pack.organization.autoConnectNewSeatsToPrimary,
      groups: pack.organization.groups ?? [],
      errors,
      warnings,
      seats,
    }
  }

  const rootDir = resolve(options.dataDir ?? '.')
  const loaded = loadEffectiveCabinetManifest(rootDir, options.boundaries)
  if (loaded.kind !== 'ok') {
    return {
      ok: false,
      mode: 'home',
      rootDir,
      topology: 'hub-and-spoke',
      autoConnectNewSeatsToPrimary: true,
      groups: [],
      errors: [loaded.kind === 'corrupt' ? loaded.reason : `${loaded.kind} (${rootDir})`],
      warnings,
      seats: [],
    }
  }
  const manifest = loaded.value
  const packLoaded = loadHomePackManifest(rootDir)
  if (packLoaded.kind !== 'ok' && packLoaded.kind !== 'absent') {
    errors.push(`pack.yaml invalid: ${'reason' in packLoaded ? packLoaded.reason : packLoaded.kind}`)
  }
  // fail-open-ok: read-only inspect reports pack error in errors[] | owner: cabinet-core | approver: arch | expires: 2027-06-30
  const pack: PackManifest | undefined = packLoaded.kind === 'ok' ? packLoaded.value : undefined
  const routinesLoaded = loadRoutines(rootDir)
  if (routinesLoaded.kind !== 'ok' && routinesLoaded.kind !== 'absent') {
    errors.push(`routines.json invalid: ${'reason' in routinesLoaded ? routinesLoaded.reason : routinesLoaded.kind}`)
  }
  // fail-open-ok: read-only inspect reports routines error in errors[] | owner: cabinet-core | approver: arch | expires: 2027-06-30
  const routines: readonly RoutineSpec[] = routinesLoaded.kind === 'ok' ? routinesLoaded.value : []
  const policiesLoaded = loadHomeToolPolicies(rootDir)
  if (policiesLoaded.kind !== 'ok') {
    const detail = 'reason' in policiesLoaded ? policiesLoaded.reason : policiesLoaded.kind
    errors.push(`tool-policies.yaml invalid: ${detail}`)
  }
  const primary = resolvePrimarySeat(manifest)
  const seats = inspectManifestSeats({
    rootDir,
    manifest,
    routines,
    sharedKnowledge: pack?.knowledge,
    ...(options.curatedSkillsDir !== undefined ? { curatedSkillsDir: options.curatedSkillsDir } : {}),
    ...(options.boundaries !== undefined ? { boundaries: options.boundaries } : {}),
    checkLstatSoul: true,
    includeCurrentSessionId: true,
    errors,
    warnings,
  })
  collectPrimaryConsultWarnings(primary, manifest.seats, warnings, true)

  return {
    ok: errors.length === 0,
    mode: 'home',
    rootDir,
    ...(manifest.activePack !== undefined ? { packId: manifest.activePack } : pack !== undefined ? { packId: pack.id } : {}),
    topology: pack?.organization.topology ?? 'hub-and-spoke',
    ...(primary !== undefined ? { primarySeatId: primary.id } : {}),
    autoConnectNewSeatsToPrimary: pack?.organization.autoConnectNewSeatsToPrimary ?? true,
    groups: pack?.organization.groups ?? [],
    errors,
    warnings,
    seats,
  }
}

function resolveSeatKnowledgeWithSiblings(input: {
  readonly dataDir: string
  readonly manifest: CabinetManifest
  readonly seat: SeatSpec
  readonly boundaries?: ExternalRootBoundaries | undefined
  readonly sharedKnowledge?: readonly KnowledgeCollectionSpec[] | undefined
}): ReturnType<typeof resolveSeatKnowledgeCollections> {
  const otherSeats = input.manifest.seats.filter(s => s.id !== input.seat.id)
  const otherSeatsKnowledge = otherSeats
    .flatMap(s => (s.knowledge ?? []).filter(k => k.scope === 'mount' || k.scope === 'shared'))
  const otherSeatsAuthorizedDirs = otherSeats.flatMap(s => s.authorizedDirs)
  return resolveSeatKnowledgeCollections({
    dataDir: input.dataDir,
    seat: input.seat,
    boundaries: input.boundaries ?? { dataDir: input.dataDir },
    ...(input.sharedKnowledge !== undefined ? { sharedKnowledge: input.sharedKnowledge } : {}),
    ...(otherSeatsKnowledge.length > 0 ? { otherSeatsKnowledge } : {}),
    ...(otherSeatsAuthorizedDirs.length > 0 ? { otherSeatsAuthorizedDirs } : {}),
  })
}

function inspectManifestSeats(params: {
  readonly rootDir: string
  readonly manifest: CabinetManifest
  readonly routines: readonly RoutineSpec[]
  readonly sharedKnowledge: readonly KnowledgeCollectionSpec[] | undefined
  readonly curatedSkillsDir?: string
  readonly boundaries?: ExternalRootBoundaries
  readonly checkLstatSoul: boolean
  readonly includeCurrentSessionId: boolean
  readonly errors: string[]
  readonly warnings: string[]
}): CabinetSeatInspection[] {
  const {
    rootDir, manifest, routines, sharedKnowledge, curatedSkillsDir, boundaries, includeCurrentSessionId,
    errors, warnings,
  } = params
  const workspaceOpened = SafeBoundaryFs.open({ root: rootDir, label: 'cabinet workspace' })
  const hasEntry = (relStr: string): boolean => {
    if (workspaceOpened.kind !== 'ok') return false
    const rel = asRelativePath(relStr)
    if (rel.kind !== 'ok') return false
    return workspaceOpened.value.statEntry(rel.value).kind === 'ok'
  }
  return manifest.seats.map((seat) => {
    const hasSoul = hasEntry(`advisors/${seat.id}/SOUL.md`)
    if (!hasSoul) warnings.push(`advisors/${seat.id}/SOUL.md is missing`)
    const skillDirs = [
      join(rootDir, 'advisors', seat.id, 'skills'),
      join(rootDir, 'skills'),
      ...(curatedSkillsDir !== undefined ? [resolve(curatedSkillsDir)] : []),
    ]
    const skillCheck = validateSeatSkillsAgainstCatalog(seat, skillDirs)
    errors.push(...skillCheck.errors)
    warnings.push(...skillCheck.warnings)
    const knowledgeCollections = resolveSeatKnowledgeWithSiblings({
      dataDir: rootDir,
      manifest,
      seat,
      boundaries,
      sharedKnowledge,
    })
    return {
      id: seat.id,
      displayName: seat.displayName,
      preset: seat.preset,
      clearance: seat.clearance,
      primary: seat.primary === true,
      disabled: seat.disabled === true,
      canDispatch: seat.canDispatch,
      canConsult: seat.canConsult,
      skills: seat.skills,
      effectiveCapabilities: resolveEffectiveCapabilities(seat),
      knowledgeCollections,
      ...(seat.routing !== undefined ? { routing: seat.routing } : {}),
      ...(seat.suggestedRhythm !== undefined ? { suggestedRhythm: seat.suggestedRhythm } : {}),
      authorizedDirsCount: seat.authorizedDirs.length,
      ...(includeCurrentSessionId && seat.currentSessionId !== undefined ? { currentSessionId: seat.currentSessionId } : {}),
      routineIds: routines.filter(r => r.seatId === seat.id).map(r => r.id),
      hasSeatYaml: hasEntry(`advisors/${seat.id}/${SEAT_MANIFEST_FILE}`),
      hasSoul,
      hasMemory: hasEntry(`advisors/${seat.id}/MEMORY.md`),
    }
  })
}

function collectPrimaryConsultWarnings(
  primary: SeatSpec | undefined,
  seats: readonly SeatSpec[],
  warnings: string[],
  requireCanDispatch = false,
): void {
  if (primary === undefined || (requireCanDispatch && !primary.canDispatch)) return
  for (const s of seats) {
    if (s.id !== primary.id && s.disabled !== true && !primary.canConsult.includes(s.id)) {
      warnings.push(`primary seat "${primary.id}".canConsult does not include active seat "${s.id}"`)
    }
  }
}

/** Format a `CabinetInspectionReport` into a concise human-readable summary. */
export function formatCabinetInspection(report: CabinetInspectionReport): string {
  const lines: string[] = [
    `Cabinet (${report.mode}): ${report.rootDir}`,
    `Status: ${report.ok ? 'OK' : 'INVALID'} | Pack: ${report.packId ?? 'legacy'} | Topology: ${report.topology} | Primary: ${report.primarySeatId ?? 'none'} | AutoConnect: ${String(report.autoConnectNewSeatsToPrimary)}`,
  ]
  if (report.groups.length > 0) {
    lines.push(`Groups [metadata-only / not injected]: ${report.groups.map(g => `${g.label} (${g.seats.join(', ')})`).join(' · ')}`)
  }
  lines.push('Seats:')
  for (const s of report.seats) {
    const flags = [
      s.primary ? 'primary' : '',
      s.disabled ? 'disabled' : '',
      s.canDispatch ? `consult=[${s.canConsult.join(',')}]` : '',
    ].filter(Boolean).join(' ')
    lines.push(`  - ${s.id} (${s.displayName}) [${s.preset} | ${s.clearance}]${flags ? ` ${flags}` : ''}`)
    const capBits = [
      `fs=${s.effectiveCapabilities.fsMode}`,
      `calc=${String(s.effectiveCapabilities.calc)}`,
      `recall=${String(s.effectiveCapabilities.sessionRecall)}`,
      `skillMode=${s.effectiveCapabilities.skillMode}`,
      `effort=${s.effectiveCapabilities.reasoningEffort}`,
      ...(s.effectiveCapabilities.denyNativeTools.length > 0 ? [`deny=[${s.effectiveCapabilities.denyNativeTools.join(',')}]`] : []),
    ].join(' ')
    lines.push(`    caps: ${capBits}`)
    lines.push(`    skills=${s.skills.join(',') || 'none'} authDirs=${s.authorizedDirsCount} routines=${s.routineIds.join(',') || 'none'} seat.yaml=${s.hasSeatYaml} soul=${s.hasSoul}`)
    if (s.knowledgeCollections.length > 0) {
      const kbSummary = s.knowledgeCollections
        .map(k => `${k.id}(${k.classification}/${k.trust},${k.docCount} docs)`)
        .join(', ')
      lines.push(`    knowledge: ${kbSummary}`)
    }
    if (s.routing?.whenToConsult) {
      const clamped = Array.from(s.routing.whenToConsult.trim()).length > PEER_ROUTING_CUE_MAX_CHARS
      lines.push(`    whenToConsult: ${s.routing.whenToConsult}${clamped ? ` [clamped to ${String(PEER_ROUTING_CUE_MAX_CHARS)} chars in prompt]` : ''}`)
    }
    const metaOnlyBits: string[] = []
    if (s.routing?.cannotHandle !== undefined) metaOnlyBits.push(`cannotHandle=${s.routing.cannotHandle}`)
    if (s.routing?.typicalOutputs !== undefined) metaOnlyBits.push(`typicalOutputs=[${s.routing.typicalOutputs.join(' · ')}]`)
    if (s.effectiveCapabilities.modelHint !== undefined) metaOnlyBits.push(`modelHint=${s.effectiveCapabilities.modelHint}`)
    if (s.suggestedRhythm !== undefined) metaOnlyBits.push(`suggestedRhythm=${s.suggestedRhythm}`)
    if (metaOnlyBits.length > 0) {
      lines.push(`    [metadata-only / not injected]: ${metaOnlyBits.join(' | ')}`)
    }
  }
  if (report.warnings.length > 0) {
    lines.push('Warnings:')
    for (const w of report.warnings) lines.push(`  ! ${w}`)
  }
  if (report.errors.length > 0) {
    lines.push('Errors:')
    for (const e of report.errors) lines.push(`  x ${e}`)
  }
  return lines.join('\n')
}

const FROZEN_SNAPSHOT_DEFAULT_BUDGET = 18_000
const CORDIS_JS_TAG = {
  tag: 'tag:yaml.org,2002:js',
  identify: (): boolean => false,
  resolve: (value: string): string => value,
}

/** Assembled model-visible & procedural preview report for one advisor seat (`cabinet:preview-prompt`). */
export interface PromptPreviewReport {
  readonly ok: boolean
  readonly mode: 'pack' | 'home'
  readonly rootDir: string
  readonly deskDir: string
  readonly seatId: string
  readonly displayName: string
  readonly preset: CabinetPresetId
  readonly clearance: SeatSpec['clearance']
  readonly sessionRole: CabinetSessionRole
  readonly presetPersonaPrefix?: string
  readonly frozenSnapshot: string
  readonly frozenSnapshotChars: number
  readonly frozenSnapshotBudget: number
  readonly effectiveTools: readonly string[]
  readonly deniedNativeTools: readonly string[]
  readonly visibleSkills: readonly SkillPreviewEntry[]
  readonly filteredSkills: readonly FilteredSkillEntry[]
  readonly knowledgeCollections: readonly ResolvedKnowledgeCollection[]
  readonly routines: readonly RoutineSpec[]
  readonly peerRoutingCueMaxChars: number
  readonly metadataOnlyFields: {
    readonly routingCannotHandle?: string
    readonly routingTypicalOutputs?: readonly string[]
    readonly modelHint?: string
    readonly suggestedRhythm?: string
    readonly organizationGroups?: readonly PackGroupSpec[]
  }
  readonly proceduralHooks: readonly string[]
  readonly errors: readonly string[]
}

/** Extract the DSH preset `persona.config.prefix` for `preset` from one or more bundle patch YAML docs. */
export function extractPresetPersonaPrefix(
  cordisPatchYaml: string | readonly string[],
  preset: CabinetPresetId,
): string | undefined {
  const docs = typeof cordisPatchYaml === 'string' ? [cordisPatchYaml] : cordisPatchYaml
  const rows: Record<string, unknown>[] = []
  for (const rawDoc of docs) {
    let doc: unknown
    try {
      doc = parseYaml(rawDoc, { customTags: [CORDIS_JS_TAG] })
    } catch {
      continue
    }
    if (!Array.isArray(doc)) continue
    for (const item of doc) {
      if (!isPlainRecord(item)) continue
      if (Array.isArray(item.insert)) {
        for (const child of item.insert) {
          if (isPlainRecord(child)) rows.push(child)
        }
      } else {
        rows.push(item)
      }
    }
  }
  const presetRow = rows.find((row) => {
    const cfg = isPlainRecord(row.config) ? row.config : undefined
    return cfg?.id === preset || row.id === `preset-${preset}`
  })
  const presetCfg = isPlainRecord(presetRow?.config) ? presetRow.config : undefined
  const plugins = Array.isArray(presetCfg?.plugins) ? presetCfg.plugins : []
  for (const plugin of plugins) {
    if (!isPlainRecord(plugin) || plugin.id !== 'persona') continue
    const cfg = isPlainRecord(plugin.config) ? plugin.config : undefined
    if (typeof cfg?.prefix === 'string' && cfg.prefix.trim() !== '') {
      return cfg.prefix.trim()
    }
  }
  return undefined
}

/**
 * Assemble a complete, zero-side-effect preview of what a seat's model sees (preset persona,
 * real `buildFrozenPromptSnapshot`, effective tools, scoped skills, knowledge collections) and
 * what procedural hooks/metadata govern it.
 */
export function buildPromptPreviewReport(options: {
  readonly rootDir: string
  readonly seatId: string
  readonly sessionRole?: CabinetSessionRole
  readonly curatedSkillsDir?: string
  readonly cordisPatchText?: string | readonly string[]
  readonly deskDir?: string
  /** Host identities for the mount/knowledge fences; see {@link inspectCabinetWorkspace}. */
  readonly boundaries?: ExternalRootBoundaries
}): PromptPreviewReport {
  const rootDir = resolve(options.rootDir)
  const sessionRole = options.sessionRole ?? 'bound-seat'
  let isPack = false
  const rootOpened = SafeBoundaryFs.open({ root: rootDir, label: 'cabinet workspace' })
  if (rootOpened.kind === 'ok') {
    const packRel = asRelativePath(PACK_MANIFEST_FILE)
    const cabinetRel = asRelativePath(CABINET_MANIFEST_FILE)
    if (packRel.kind === 'ok' && cabinetRel.kind === 'ok') {
      isPack = rootOpened.value.statEntry(packRel.value).kind === 'ok'
        && rootOpened.value.statEntry(cabinetRel.value).kind !== 'ok'
    }
  }
  const mode: 'pack' | 'home' = isPack ? 'pack' : 'home'

  const makeErrorReport = (err: string): PromptPreviewReport => ({
    ok: false,
    mode,
    rootDir,
    deskDir: resolve(options.deskDir ?? join(rootDir, 'desk')),
    seatId: options.seatId,
    displayName: options.seatId,
    preset: 'cabinet-general',
    clearance: 'internal',
    sessionRole,
    frozenSnapshot: '',
    frozenSnapshotChars: 0,
    frozenSnapshotBudget: FROZEN_SNAPSHOT_DEFAULT_BUDGET,
    effectiveTools: [],
    deniedNativeTools: [],
    visibleSkills: [],
    filteredSkills: [],
    knowledgeCollections: [],
    routines: [],
    peerRoutingCueMaxChars: PEER_ROUTING_CUE_MAX_CHARS,
    metadataOnlyFields: {},
    proceduralHooks: [],
    errors: [err],
  })

  let manifest: CabinetManifest
  let routines: readonly RoutineSpec[]
  let sharedKnowledge: readonly KnowledgeCollectionSpec[] | undefined
  let organizationGroups: readonly PackGroupSpec[] | undefined
  let lobbyTriageGuidance: string | undefined

  if (isPack) {
    const compiled = compilePackDirectory(rootDir)
    if (compiled.kind !== 'ok') {
      return makeErrorReport(compiled.kind === 'corrupt' ? compiled.reason : `${compiled.kind} (${rootDir})`)
    }
    manifest = compiled.value.manifest
    routines = compiled.value.routines
    sharedKnowledge = compiled.value.pack.knowledge
    organizationGroups = compiled.value.pack.organization.groups
    lobbyTriageGuidance = compiled.value.pack.organization.lobbyTriageGuidance
  } else {
    const loaded = loadEffectiveCabinetManifest(rootDir, options.boundaries)
    if (loaded.kind !== 'ok') {
      return makeErrorReport(loaded.kind === 'corrupt' ? loaded.reason : `${loaded.kind} (${rootDir})`)
    }
    const homePack = loadHomePackManifest(rootDir)
    if (homePack.kind !== 'ok' && homePack.kind !== 'absent') {
      return makeErrorReport(`pack.yaml invalid: ${describeFailure(homePack) ?? homePack.kind}`)
    }
    const routinesRes = loadRoutines(rootDir)
    if (routinesRes.kind !== 'ok' && routinesRes.kind !== 'absent') {
      return makeErrorReport(`routines.json invalid: ${describeFailure(routinesRes) ?? routinesRes.kind}`)
    }
    manifest = loaded.value
    const homePackVal = readValueOrUndefined(homePack)
    sharedKnowledge = homePackVal?.knowledge
    organizationGroups = homePackVal?.organization.groups
    lobbyTriageGuidance = homePackVal?.organization.lobbyTriageGuidance
    routines = readValueOrAbsent(routinesRes, [])
  }

  const seat = manifest.seats.find(s => s.id === options.seatId)
  if (seat === undefined) {
    const available = manifest.seats.map(s => s.id).join(', ') || 'none'
    return makeErrorReport(`unknown seat "${options.seatId}" in "${rootDir}" (available: ${available})`)
  }

  const deskDir = resolve(options.deskDir ?? manifest.deskDir ?? join(rootDir, 'desk'))
  const knowledgeCollections = resolveSeatKnowledgeWithSiblings({
    dataDir: rootDir,
    manifest,
    seat,
    boundaries: options.boundaries,
    sharedKnowledge,
  })
  const frozenSnapshot = buildFrozenPromptSnapshot({
    dataDir: rootDir,
    deskDir,
    seat,
    sessionRole,
    peers: manifest.seats,
    knowledgeCollections,
    ...(lobbyTriageGuidance !== undefined ? { lobbyTriageGuidance } : {}),
  })

  const caps = resolveEffectiveCapabilities(seat)
  const toolSet = new Set(effectiveToolSetForSeat(seat))
  if (sessionRole === 'matter') {
    toolSet.delete('cabinet_open_matter')
  } else if (sessionRole === 'ephemeral') {
    for (const boundOnly of BOUND_ONLY_HOST_TOOLS) {
      toolSet.delete(boundOnly)
    }
  }
  const effectiveTools = [...toolSet].sort()
  const skillsRes = resolveVisibleSkillsForSeat({
    rootDir,
    seat,
    ...(options.curatedSkillsDir !== undefined ? { curatedSkillsDir: options.curatedSkillsDir } : {}),
  })
  const seatRoutines = routines.filter(r => r.seatId === seat.id)
  const presetPersonaPrefix = options.cordisPatchText !== undefined
    ? extractPresetPersonaPrefix(options.cordisPatchText, seat.preset)
    : undefined

  const proceduralHooks: string[] = [
    'checkHardGuardSync (tools/pre-execute + ctx.tools.guard)',
    'WriteApprover + TurnWriteBudget',
    'TaintTracker (confidentialRead / untrustedInput)',
    ...(caps.denyNativeTools.length > 0
      ? [`agent.ctx.tools.restrict + system-prompt/assemble (deny=${caps.denyNativeTools.join(',')})`]
      : []),
    `agent.ctx.skills.registerProvider (mode=${caps.skillMode})`,
    `agent.model.select (reasoningEffort=${caps.reasoningEffort})`,
    ...(caps.maxTokens !== undefined ? [`agent/request prepend (maxTokens=${String(caps.maxTokens)})`] : []),
    ...(sessionRole !== 'ephemeral' ? ['agent/pre-step (B8 incremental memory delta)'] : []),
    ...(seatRoutines.length > 0 ? [`ctx.schedule / DeskInboxWatcher (${String(seatRoutines.length)} routine(s))`] : []),
  ]

  const metadataOnlyFields = {
    ...(seat.routing?.cannotHandle !== undefined ? { routingCannotHandle: seat.routing.cannotHandle } : {}),
    ...(seat.routing?.typicalOutputs !== undefined ? { routingTypicalOutputs: seat.routing.typicalOutputs } : {}),
    ...(caps.modelHint !== undefined ? { modelHint: caps.modelHint } : {}),
    ...(seat.suggestedRhythm !== undefined ? { suggestedRhythm: seat.suggestedRhythm } : {}),
    ...(organizationGroups !== undefined && organizationGroups.length > 0 ? { organizationGroups } : {}),
  }

  return {
    ok: true,
    mode,
    rootDir,
    deskDir,
    seatId: seat.id,
    displayName: seat.displayName,
    preset: seat.preset,
    clearance: seat.clearance,
    sessionRole,
    ...(presetPersonaPrefix !== undefined ? { presetPersonaPrefix } : {}),
    frozenSnapshot,
    frozenSnapshotChars: frozenSnapshot.length,
    frozenSnapshotBudget: FROZEN_SNAPSHOT_DEFAULT_BUDGET,
    effectiveTools,
    deniedNativeTools: caps.denyNativeTools,
    visibleSkills: skillsRes.active,
    filteredSkills: skillsRes.filteredOut,
    knowledgeCollections,
    routines: seatRoutines,
    peerRoutingCueMaxChars: PEER_ROUTING_CUE_MAX_CHARS,
    metadataOnlyFields,
    proceduralHooks,
    errors: [],
  }
}

/** Format a {@link PromptPreviewReport} into a human/Agent-readable report. */
export function formatPromptPreviewReport(report: PromptPreviewReport): string {
  if (!report.ok) {
    return `Prompt Preview FAILED (${report.rootDir} | seat=${report.seatId}):\n${report.errors.map(e => `  x ${e}`).join('\n')}`
  }
  const lines: string[] = [
    `Prompt Preview (${report.mode}): ${report.rootDir}`,
    `Seat: ${report.seatId} (${report.displayName}) | Preset: ${report.preset} | Clearance: ${report.clearance} | Role: ${report.sessionRole}`,
    `Snapshot Chars: ${String(report.frozenSnapshotChars)} / ${String(report.frozenSnapshotBudget)}`,
    `Effective Tools (${String(report.effectiveTools.length)}): ${report.effectiveTools.join(', ') || 'none'}`,
    `Denied Native Tools (${String(report.deniedNativeTools.length)}): ${report.deniedNativeTools.join(', ') || 'none'}`,
    `Visible Skills (${String(report.visibleSkills.length)}): ${report.visibleSkills.map(s => `${s.name}[${s.rootKind}]`).join(', ') || 'none'}`,
  ]
  if (report.filteredSkills.length > 0) {
    lines.push(`Filtered Skills (${String(report.filteredSkills.length)}):`)
    for (const f of report.filteredSkills) {
      lines.push(`  - ${f.name} (${f.rootKind}): ${f.reason}`)
    }
  }
  lines.push(
    `Knowledge Collections (${String(report.knowledgeCollections.length)}): ${report.knowledgeCollections.map(k => `${k.id}(${k.classification}/${k.trust},${String(k.docCount)} docs)`).join(', ') || 'none'}`,
    `Routines (${String(report.routines.length)}): ${report.routines.map(r => `${r.id}[${r.trigger},enabled=${String(r.enabled)}]`).join(', ') || 'none'}`,
    `Procedural Hooks: ${report.proceduralHooks.join(' | ')}`,
  )
  const metaBits: string[] = []
  if (report.metadataOnlyFields.routingCannotHandle !== undefined) metaBits.push(`routing.cannotHandle=${report.metadataOnlyFields.routingCannotHandle}`)
  if (report.metadataOnlyFields.routingTypicalOutputs !== undefined) metaBits.push(`routing.typicalOutputs=[${report.metadataOnlyFields.routingTypicalOutputs.join(' · ')}]`)
  if (report.metadataOnlyFields.modelHint !== undefined) metaBits.push(`modelHint=${report.metadataOnlyFields.modelHint}`)
  if (report.metadataOnlyFields.suggestedRhythm !== undefined) metaBits.push(`suggestedRhythm=${report.metadataOnlyFields.suggestedRhythm}`)
  if (report.metadataOnlyFields.organizationGroups !== undefined && report.metadataOnlyFields.organizationGroups.length > 0) {
    metaBits.push(`organization.groups=[${report.metadataOnlyFields.organizationGroups.map(g => g.id).join(',')}]`)
  }
  lines.push(`Metadata-Only Fields [metadata-only / not injected]: ${metaBits.join(' | ') || 'none'}`)
  lines.push(`Peer Routing Cue Clamp: ${String(report.peerRoutingCueMaxChars)} chars (routing.whenToConsult)`)
  if (report.presetPersonaPrefix !== undefined) {
    lines.push('', '--- Layer 1: DSH Preset Persona Prefix (bundle patch) ---', report.presetPersonaPrefix)
  }
  lines.push('', '--- Layer 2: Frozen Prompt Snapshot (cabinet:brain) ---', report.frozenSnapshot)
  return lines.join('\n')
}
