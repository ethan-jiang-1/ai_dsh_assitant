/**
 * Explicit cabinet blueprint pack compiler, per-seat `seat.yaml` store, `.pack-lock.json` schema,
 * and read-only validation/inspection kernel (zero `@deepseek-ai/*` deps, zero hardcoded seat IDs).
 *
 * @module cabinet-core/roster/pack
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { stringify as stringifyYaml } from 'yaml'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { parseYamlDocument } from '../safety/parse.ts'
import { asRelativePath } from '../safety/paths.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import {
  resolveEffectiveCapabilities,
  validateSeatSkillsAgainstCatalog,
  type EffectiveSeatCapabilities,
} from './capabilities.ts'
import {
  resolveSeatKnowledgeCollections,
  validateSeatKnowledge,
  type ResolvedKnowledgeCollection,
} from '../knowledge/catalog.ts'
import { loadRoutines, parseRoutineSpec, type RoutineSpec } from './routines.ts'
import {
  loadCabinetManifest,
  resolvePrimarySeat,
  SEAT_ID_RE,
  validateCabinetManifest,
  validateSeatEntry,
} from './store.ts'
import type {
  CabinetManifest,
  CabinetPresetId,
  KnowledgeCollectionSpec,
  SeatRoutingContract,
  SeatSpec,
} from './types.ts'

export const PACK_MANIFEST_FILE = 'pack.yaml'
export const SEAT_MANIFEST_FILE = 'seat.yaml'
export const PACK_LOCK_FILE = '.pack-lock.json'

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
}

export interface PackManifest {
  readonly schemaVersion: 1
  readonly id: string
  readonly name: string
  readonly description?: string
  readonly organization: PackOrganizationSpec
  readonly seats: readonly string[]
  readonly knowledge?: readonly KnowledgeCollectionSpec[]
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

const PACK_KEYS = new Set(['schemaVersion', 'id', 'name', 'description', 'organization', 'seats', 'knowledge'])
const ORG_KEYS = new Set(['topology', 'primarySeatId', 'autoConnectNewSeatsToPrimary', 'groups'])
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
  for (let i = 0; i < raw.seats.length; i += 1) {
    const entry = raw.seats[i]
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
    for (let i = 0; i < raw.organization.groups.length; i += 1) {
      const g = raw.organization.groups[i]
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

  const sharedKnowledge = validateSeatKnowledge(raw.knowledge, 'cabinet-general', 'confidential', 'pack.yaml')
  if (sharedKnowledge.kind !== 'ok') return sharedKnowledge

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
    },
    seats,
    ...(sharedKnowledge.value !== undefined && sharedKnowledge.value.length > 0 ? { knowledge: sharedKnowledge.value } : {}),
  })
}

const SEAT_YAML_EXTRA_KEYS = new Set(['routines'])

/** Parse and validate one `advisors/<id>/seat.yaml` document (including cohesive `routines`). */
export function parseAndValidateSeatYaml(
  raw: unknown,
  expectedSeatId: string,
): ReadResult<{ readonly seat: SeatSpec; readonly routines: readonly RoutineSpec[] }> {
  const label = `advisors/${expectedSeatId}/seat.yaml`
  const validated = validateSeatEntry(raw, label, SEAT_YAML_EXTRA_KEYS)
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

  const seats: SeatSpec[] = []
  const routines: RoutineSpec[] = []
  const seenRoutineIds = new Set<string>()

  for (const seatId of pack.seats) {
    const seatRel = asRelativePath(`advisors/${seatId}/${SEAT_MANIFEST_FILE}`)
    if (seatRel.kind !== 'ok') return seatRel
    const seatRaw = opened.value.readYaml<unknown>(seatRel.value, (v): v is unknown => v !== undefined)
    if (seatRaw.kind !== 'ok') return seatRaw
    const parsedSeat = parseAndValidateSeatYaml(seatRaw.value, seatId)
    if (parsedSeat.kind !== 'ok') return parsedSeat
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
  const validatedManifest = validateCabinetManifest(manifestCandidate)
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
export function writeSeatYaml(dataDir: string, seat: SeatSpec): void {
  const advisorDir = join(resolve(dataDir), 'advisors', seat.id)
  mkdirSync(advisorDir, { recursive: true })
  const target = join(advisorDir, SEAT_MANIFEST_FILE)
  let existingRoutines: readonly RoutineSpec[] | undefined
  if (existsSync(target)) {
    try {
      const raw = parseYamlDocument<unknown>(readFileSync(target, 'utf8'), (v): v is unknown => v !== undefined)
      if (raw.kind === 'ok') {
        const parsed = parseAndValidateSeatYaml(raw.value, seat.id)
        if (parsed.kind === 'ok' && parsed.value.routines.length > 0) {
          existingRoutines = parsed.value.routines
        }
      }
    } catch {
      // Keep writing declarative seat fields cleanly
    }
  }
  atomicWriteFileSync(target, serializeSeatYaml(seat, existingRoutines))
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
 */
export function loadEffectiveCabinetManifest(dataDir: string): ReadResult<CabinetManifest> {
  const base = loadCabinetManifest(dataDir)
  if (base.kind !== 'ok') return base

  const resolvedDataDir = resolve(dataDir)
  const mergedSeats: SeatSpec[] = []
  let changed = false

  for (const seat of base.value.seats) {
    const seatPath = join(resolvedDataDir, 'advisors', seat.id, SEAT_MANIFEST_FILE)
    if (!existsSync(seatPath)) {
      mergedSeats.push(seat)
      continue
    }
    const rawText = readFileSync(seatPath, 'utf8')
    const parsedRaw = parseYamlDocument<unknown>(rawText, (v): v is unknown => v !== undefined)
    if (parsedRaw.kind !== 'ok') return parsedRaw
    const validatedSeat = parseAndValidateSeatYaml(parsedRaw.value, seat.id)
    if (validatedSeat.kind !== 'ok') return validatedSeat
    mergedSeats.push({
      ...validatedSeat.value.seat,
      ...(seat.currentSessionId !== undefined ? { currentSessionId: seat.currentSessionId } : {}),
    })
    changed = true
  }

  if (!changed) return base
  return validateCabinetManifest({
    ...base.value,
    seats: mergedSeats,
  })
}

/** Inspect and validate either a blueprint pack directory (`packDir`) or an active `<cabinetHome>` (`dataDir`). */
export function inspectCabinetWorkspace(options: {
  readonly dataDir?: string
  readonly packDir?: string
  readonly curatedSkillsDir?: string
}): CabinetInspectionReport {
  const errors: string[] = []
  const warnings: string[] = []
  const buildSkillDirs = (rootDir: string, seatId: string): readonly string[] => {
    const dirs: string[] = [join(rootDir, 'advisors', seatId, 'skills'), join(rootDir, 'skills')]
    if (options.curatedSkillsDir !== undefined) dirs.push(resolve(options.curatedSkillsDir))
    return dirs
  }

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
    const advisorsOnDisk = existsSync(join(rootDir, 'advisors'))
      ? readdirSync(join(rootDir, 'advisors'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
      : []
    for (const dirName of advisorsOnDisk) {
      if (!pack.seats.includes(dirName)) {
        warnings.push(`advisors/${dirName}/ exists on disk but is not listed in pack.yaml.seats`)
      }
    }
    const seats: CabinetSeatInspection[] = manifest.seats.map((seat) => {
      const soulPath = join(rootDir, 'advisors', seat.id, 'SOUL.md')
      const memPath = join(rootDir, 'advisors', seat.id, 'MEMORY.md')
      if (!existsSync(soulPath)) warnings.push(`advisors/${seat.id}/SOUL.md is missing`)
      const skillCheck = validateSeatSkillsAgainstCatalog(seat, buildSkillDirs(rootDir, seat.id))
      errors.push(...skillCheck.errors)
      warnings.push(...skillCheck.warnings)
      const knowledgeCollections = resolveSeatKnowledgeCollections({
        dataDir: rootDir,
        seat,
        ...(pack.knowledge !== undefined ? { sharedKnowledge: pack.knowledge } : {}),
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
        authorizedDirsCount: seat.authorizedDirs.length,
        routineIds: routines.filter(r => r.seatId === seat.id).map(r => r.id),
        hasSeatYaml: existsSync(join(rootDir, 'advisors', seat.id, SEAT_MANIFEST_FILE)),
        hasSoul: existsSync(soulPath),
        hasMemory: existsSync(memPath),
      }
    })
    if (primary !== undefined) {
      for (const s of manifest.seats) {
        if (s.id !== primary.id && s.disabled !== true && !primary.canConsult.includes(s.id)) {
          warnings.push(`primary seat "${primary.id}".canConsult does not include active seat "${s.id}"`)
        }
      }
    }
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
  const loaded = loadEffectiveCabinetManifest(rootDir)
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
  if (packLoaded.kind === 'corrupt') {
    errors.push(`pack.yaml invalid: ${packLoaded.reason}`)
  }
  const routinesLoaded = loadRoutines(rootDir)
  if (routinesLoaded.kind === 'corrupt') {
    errors.push(`routines.json invalid: ${routinesLoaded.reason}`)
  }
  const routines = routinesLoaded.kind === 'ok' ? routinesLoaded.value : []
  const primary = resolvePrimarySeat(manifest)
  const seats: CabinetSeatInspection[] = manifest.seats.map((seat) => {
    const soulPath = join(rootDir, 'advisors', seat.id, 'SOUL.md')
    const memPath = join(rootDir, 'advisors', seat.id, 'MEMORY.md')
    const seatYamlPath = join(rootDir, 'advisors', seat.id, SEAT_MANIFEST_FILE)
    const soulSt = lstatSync(soulPath, { throwIfNoEntry: false })
    if (soulSt === undefined) warnings.push(`advisors/${seat.id}/SOUL.md is missing`)
    const skillCheck = validateSeatSkillsAgainstCatalog(seat, buildSkillDirs(rootDir, seat.id))
    errors.push(...skillCheck.errors)
    warnings.push(...skillCheck.warnings)
    const knowledgeCollections = resolveSeatKnowledgeCollections({
      dataDir: rootDir,
      seat,
      ...(packLoaded.kind === 'ok' && packLoaded.value.knowledge !== undefined ? { sharedKnowledge: packLoaded.value.knowledge } : {}),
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
      authorizedDirsCount: seat.authorizedDirs.length,
      ...(seat.currentSessionId !== undefined ? { currentSessionId: seat.currentSessionId } : {}),
      routineIds: routines.filter(r => r.seatId === seat.id).map(r => r.id),
      hasSeatYaml: existsSync(seatYamlPath),
      hasSoul: soulSt !== undefined,
      hasMemory: existsSync(memPath),
    }
  })

  if (primary !== undefined && primary.canDispatch) {
    for (const s of manifest.seats) {
      if (s.id !== primary.id && s.disabled !== true && !primary.canConsult.includes(s.id)) {
        warnings.push(`primary seat "${primary.id}".canConsult does not include active seat "${s.id}"`)
      }
    }
  }

  return {
    ok: errors.length === 0,
    mode: 'home',
    rootDir,
    ...(manifest.activePack !== undefined ? { packId: manifest.activePack } : (packLoaded.kind === 'ok' ? { packId: packLoaded.value.id } : {})),
    topology: packLoaded.kind === 'ok' ? packLoaded.value.organization.topology : 'hub-and-spoke',
    ...(primary !== undefined ? { primarySeatId: primary.id } : {}),
    autoConnectNewSeatsToPrimary: packLoaded.kind === 'ok' ? packLoaded.value.organization.autoConnectNewSeatsToPrimary : true,
    groups: packLoaded.kind === 'ok' ? (packLoaded.value.organization.groups ?? []) : [],
    errors,
    warnings,
    seats,
  }
}

/** Format a `CabinetInspectionReport` into a concise human-readable summary. */
export function formatCabinetInspection(report: CabinetInspectionReport): string {
  const lines: string[] = [
    `Cabinet (${report.mode}): ${report.rootDir}`,
    `Status: ${report.ok ? 'OK' : 'INVALID'} | Pack: ${report.packId ?? 'legacy'} | Topology: ${report.topology} | Primary: ${report.primarySeatId ?? 'none'} | AutoConnect: ${String(report.autoConnectNewSeatsToPrimary)}`,
  ]
  if (report.groups.length > 0) {
    lines.push(`Groups: ${report.groups.map(g => `${g.label} (${g.seats.join(', ')})`).join(' · ')}`)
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
    if (s.routing?.whenToConsult) lines.push(`    whenToConsult: ${s.routing.whenToConsult}`)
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
