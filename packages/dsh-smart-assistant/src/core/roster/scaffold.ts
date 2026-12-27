/**
 * Declarative blueprint pack and advisor seat scaffolder (`init-pack` / `init-seat`).
 *
 * Generates schema-valid, zero-warning skeleton files so humans and Coding Agents can
 * bootstrap custom packs or seats and iterate immediately with `cabinet:validate` and
 * `cabinet:preview-prompt`. Zero `@deepseek-ai/*` dependencies; zero showcase seat IDs.
 *
 * @module src/core/roster/scaffold
 */
import { dirname, join, relative, resolve } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  SafeBoundaryFs,
  ensureWorkspaceDirectory,
  openExistingBoundaryOrAbsent,
  statBoundaryPath,
  writeBoundedTextOrThrow,
} from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { corrupt, describeFailure, ok, type ReadResult } from '../safety/result.ts'
import { PACK_MANIFEST_FILE, SEAT_MANIFEST_FILE, serializeSeatYaml } from './pack.ts'
import { SEAT_ID_RE } from './store.ts'
import {
  CABINET_PRESET_IDS,
  CLEARANCE_LEVELS,
  type CabinetPresetId,
  type ClearanceLevel,
  type SeatSpec,
} from './types.ts'

/** Default primary seat identifier used when scaffolding a brand-new blueprint pack. */
export const DEFAULT_SCAFFOLD_PRIMARY_SEAT_ID = 'lead'

/** Options for scaffolding an advisor seat directory (`advisors/<id>/`). */
export interface ScaffoldSeatOptions {
  /** Target pack or `<cabinetHome>` directory containing `advisors/`. */
  readonly packDir: string
  /** New seat kebab-case identifier (`^[a-z0-9][a-z0-9-]{0,47}$`). */
  readonly id: string
  /** Human-readable seat display title (defaults to `id`). */
  readonly displayName?: string
  /** Physical isolation tier preset (defaults to `cabinet-general`). */
  readonly preset?: CabinetPresetId
  /** Lite-IFC clearance ceiling (defaults to `confidential` for sealed, `internal` otherwise). */
  readonly clearance?: ClearanceLevel
  /** Concise one-line duty summary shown in cards and frozen snapshots. */
  readonly roleSummary?: string
  /** Single-character badge for the native sidebar leading slot. */
  readonly badge?: string
  /** Hex accent color (`#RRGGBB`, defaults to `#0f766e`). */
  readonly color?: string
  /** Marks this seat as the pack's primary hub seat (only valid for `cabinet-general`). */
  readonly primary?: boolean
  /** Allow overwriting existing `seat.yaml` / `SOUL.md` / `MEMORY.md` files. */
  readonly force?: boolean
}

/** Result returned by {@link scaffoldSeatFiles}. */
export interface ScaffoldSeatResult {
  readonly packDir: string
  readonly seat: SeatSpec
  readonly createdFiles: readonly string[]
  readonly updatedFiles: readonly string[]
}

/** Options for scaffolding a self-contained blueprint pack directory (`pack.yaml` + primary seat). */
export interface ScaffoldPackOptions {
  /** Target directory where the pack will be created. */
  readonly targetDir: string
  /** Pack kebab-case identifier (`^[a-z0-9][a-z0-9-]{0,47}$`). */
  readonly id: string
  /** Human-readable pack display name (defaults to `id`). */
  readonly name?: string
  /** Optional concise pack description. */
  readonly description?: string
  /** Initial primary seat kebab-case identifier (defaults to `lead`). */
  readonly primarySeatId?: string
  /** Optional display title for the initial primary seat. */
  readonly primaryDisplayName?: string
  /** Allow overwriting existing scaffold files in `targetDir`. */
  readonly force?: boolean
}

/** Result returned by {@link scaffoldPackDirectory}. */
export interface ScaffoldPackResult {
  readonly packDir: string
  readonly id: string
  readonly primarySeatId: string
  readonly createdFiles: readonly string[]
  readonly updatedFiles: readonly string[]
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readPackPrimaryMetadata(
  fs: SafeBoundaryFs,
  exceptSeatId: string,
): ReadResult<{ readonly primarySeatId?: string; readonly listedSeats?: ReadonlySet<string> }> {
  const packRel = asRelativePath(PACK_MANIFEST_FILE)
  if (packRel.kind !== 'ok') return packRel
  const packRead = fs.readText(packRel.value)
  if (packRead.kind === 'absent') return ok({})
  if (packRead.kind !== 'ok') return packRead
  try {
    const parsed: unknown = parseYaml(packRead.value)
    if (!isRecord(parsed)) return ok({})
    const id = isRecord(parsed.organization) ? parsed.organization.primarySeatId : undefined
    const primarySeatId = typeof id === 'string' && id !== '' && id !== exceptSeatId ? id : undefined
    const listedSeats = Array.isArray(parsed.seats)
      ? new Set(parsed.seats.filter((s): s is string => typeof s === 'string'))
      : undefined
    return ok({
      ...(primarySeatId !== undefined ? { primarySeatId } : {}),
      ...(listedSeats !== undefined ? { listedSeats } : {}),
    })
  } catch {
    // malformed pack.yaml is reported elsewhere
    return ok({})
  }
}

/**
 * Find an existing primary seat in a pack (organization.primarySeatId or a seat.yaml `primary: true`),
 * ignoring `exceptSeatId`. Used by BUG-871 to refuse creating a second primary.
 */
function findExistingPrimarySeat(packDir: string, exceptSeatId: string): ReadResult<string | undefined> {
  const opened = openExistingBoundaryOrAbsent(packDir, 'pack directory')
  if (opened.kind === 'absent') return ok(undefined)
  if (opened.kind !== 'ok') return opened
  const fs = opened.value
  const meta = readPackPrimaryMetadata(fs, exceptSeatId)
  if (meta.kind !== 'ok') return meta
  const { primarySeatId, listedSeats } = meta.value
  if (primarySeatId !== undefined) return ok(primarySeatId)
  const advisorsRel = asRelativePath('advisors')
  if (advisorsRel.kind !== 'ok') return advisorsRel
  const advisorsListed = fs.listEntries(advisorsRel.value)
  if (advisorsListed.kind === 'ok') {
    for (const entry of advisorsListed.value) {
      const name = entry.name
      if (name === exceptSeatId) continue
      // scaffoldPackDirectory(force) rewrites pack.seats before scaffolding; ignore seats the
      // just-written pack no longer lists (otherwise a forced re-scaffold rejects its own draft).
      if (listedSeats !== undefined && !listedSeats.has(name)) continue
      const seatRel = asRelativePath(`advisors/${name}/${SEAT_MANIFEST_FILE}`)
      if (seatRel.kind !== 'ok') continue
      const seatRead = fs.readText(seatRel.value)
      if (seatRead.kind !== 'ok') continue
      try {
        const record: unknown = parseYaml(seatRead.value)
        if (isRecord(record) && record.primary === true) return ok(name)
      } catch { /* ignore unreadable seat yaml */ }
    }
  }
  return ok(undefined)
}

function defaultSoulTemplate(displayName: string, preset: CabinetPresetId, primary: boolean): string {
  const roleNote = primary
    ? 'Coordinate incoming tasks, delegate specialized work via `cabinet_ask`, and open dedicated Matters via `cabinet_open_matter` when multi-step follow-up helps.'
    : `Serve as the dedicated specialist advisor (${preset}) focused on your declared domain boundaries.`
  return `# ${displayName}\n\n${roleNote}\n\n## Operating Discipline\n- State assumptions and verification scope explicitly.\n- Never fabricate figures, files, or tool results.\n- Respect tier clearance and approved directory limits.\n`
}

function preparePackSeatAppend(
  packDir: string,
  seatId: string,
): ReadResult<{ readonly packYamlPath: string; readonly serialized: string } | undefined> {
  const packYamlPath = join(packDir, PACK_MANIFEST_FILE)
  const opened = openExistingBoundaryOrAbsent(packDir, 'pack directory')
  if (opened.kind === 'absent') return ok(undefined)
  if (opened.kind !== 'ok') return opened
  const packRel = asRelativePath(PACK_MANIFEST_FILE)
  if (packRel.kind !== 'ok') return packRel
  const read = opened.value.readText(packRel.value)
  if (read.kind === 'absent') return ok(undefined)
  if (read.kind !== 'ok') return read
  const parsed: unknown = parseYaml(read.value)
  if (!isRecord(parsed) || !Array.isArray(parsed.seats)) return ok(undefined)
  const existing = parsed.seats.filter((item): item is string => typeof item === 'string')
  if (existing.includes(seatId)) return ok(undefined)
  const nextPack: Record<string, unknown> = {
    ...parsed,
    seats: [...existing, seatId],
  }
  return ok({ packYamlPath, serialized: stringifyYaml(nextPack) })
}

/**
 * Scaffold one declarative advisor seat (`advisors/<id>/{seat.yaml,SOUL.md,MEMORY.md}`)
 * inside `packDir` and register its ID in `pack.yaml` when present.
 */
export function scaffoldSeatFiles(options: ScaffoldSeatOptions): ReadResult<ScaffoldSeatResult> {
  const packDir = resolve(options.packDir)
  const seatId = options.id.trim()
  if (!SEAT_ID_RE.test(seatId)) {
    return corrupt(`scaffoldSeatFiles: invalid seat id "${seatId}" (must match ${String(SEAT_ID_RE)})`)
  }
  const preset: CabinetPresetId = options.preset ?? 'cabinet-general'
  if (!CABINET_PRESET_IDS.includes(preset)) {
    return corrupt(`scaffoldSeatFiles: invalid preset "${preset}"`)
  }
  const primary = options.primary === true
  if (primary && preset !== 'cabinet-general') {
    return corrupt(`scaffoldSeatFiles: primary seat must use preset "cabinet-general" (got "${preset}")`)
  }
  if (primary) {
    // BUG-871: a pack may declare at most one primary seat; refuse to write a second one.
    const existingPrimary = findExistingPrimarySeat(packDir, seatId)
    if (existingPrimary.kind !== 'ok') {
      return corrupt(`scaffoldSeatFiles: cannot inspect pack directory "${packDir}" (${describeFailure(existingPrimary) ?? existingPrimary.kind})`)
    }
    if (existingPrimary.value !== undefined) {
      return corrupt(`scaffoldSeatFiles: pack already has a primary seat "${existingPrimary.value}" — clear it before adding another`)
    }
  }
  const clearance: ClearanceLevel = options.clearance
    ?? (preset === 'cabinet-sealed' ? 'confidential' : 'internal')
  if (!CLEARANCE_LEVELS.includes(clearance)) {
    return corrupt(`scaffoldSeatFiles: invalid clearance "${clearance}"`)
  }
  if (preset === 'cabinet-external' && clearance === 'confidential') {
    return corrupt('scaffoldSeatFiles: cabinet-external preset cannot hold confidential clearance')
  }

  const displayName = (options.displayName ?? seatId).trim() || seatId
  const roleSummary = (options.roleSummary ?? (primary
    ? '统筹全局任务分派、专事立项与跨席协调'
    : '负责本专席授权范围内的专业分析与交付')).trim()
  const firstGrapheme = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(displayName)][0]?.segment
  const badge = (options.badge ?? (firstGrapheme ?? '席')).trim() || '席'
  const color = (options.color ?? '#0f766e').trim()
  if (!HEX_COLOR_RE.test(color)) {
    return corrupt(`scaffoldSeatFiles: invalid hex color "${color}"`)
  }

  const advisorDir = join(packDir, 'advisors', seatId)
  const seatYamlPath = join(advisorDir, SEAT_MANIFEST_FILE)
  const soulPath = join(advisorDir, 'SOUL.md')
  const memoryPath = join(advisorDir, 'MEMORY.md')
  const seatManifestStat = statBoundaryPath(seatYamlPath, 'seat manifest')
  if (seatManifestStat.kind !== 'absent' && options.force !== true) {
    return corrupt(`scaffoldSeatFiles: "${seatYamlPath}" already exists (pass force=true to overwrite)`)
  }

  // Validate and prepare pack.yaml update BEFORE writing seat files so an unreadable or escaping
  // pack manifest never leaves a half-scaffolded advisor directory behind.
  const preparedPackUpdate = preparePackSeatAppend(packDir, seatId)
  if (preparedPackUpdate.kind !== 'ok') {
    return corrupt(`scaffoldSeatFiles: cannot update ${PACK_MANIFEST_FILE} (${describeFailure(preparedPackUpdate) ?? preparedPackUpdate.kind})`)
  }

  const seat: SeatSpec = {
    id: seatId,
    displayName,
    roleSummary,
    preset,
    clearance,
    canDispatch: primary,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge,
    color,
    ...(primary ? { primary: true } : {}),
    routing: {
      whenToConsult: roleSummary,
      cannotHandle: preset === 'cabinet-sealed'
        ? '公网实时检索、外部网页抓取与 Shell 命令执行'
        : preset === 'cabinet-external'
          ? '机密文件读取、离线确定性复算与 Shell 命令执行'
          : '超出本专席授权目录范围的未核实断言',
      typicalOutputs: ['结构化分析结论与可核验依据'],
    },
    ...(preset === 'cabinet-sealed' ? { capabilities: { tools: { calc: true } } } : {}),
  }

  const ensuredAdvisor = ensureWorkspaceDirectory(advisorDir)
  if (ensuredAdvisor.kind !== 'ok') throw new Error(describeFailure(ensuredAdvisor) ?? `cannot prepare ${advisorDir}`)
  const schemaPath = resolve(packDir, '..', '..', 'schema', 'seat.schema.json')
  const yamlBody = serializeSeatYaml(seat)
  const serializedSeat = statBoundaryPath(schemaPath, 'seat schema').kind === 'ok'
    ? `$schema: ${relative(dirname(seatYamlPath), schemaPath).replaceAll('\\', '/')}\n${yamlBody}`
    : yamlBody

  const createdFiles: string[] = []
  writeBoundedTextOrThrow(advisorDir, SEAT_MANIFEST_FILE, serializedSeat)
  createdFiles.push(seatYamlPath)
  writeBoundedTextOrThrow(advisorDir, 'SOUL.md', defaultSoulTemplate(displayName, preset, primary))
  createdFiles.push(soulPath)
  writeBoundedTextOrThrow(advisorDir, 'MEMORY.md', `# ${displayName} Memory\n`)
  createdFiles.push(memoryPath)

  const updatedFiles: string[] = []
  if (preparedPackUpdate.value !== undefined) {
    writeBoundedTextOrThrow(packDir, PACK_MANIFEST_FILE, preparedPackUpdate.value.serialized)
    updatedFiles.push(preparedPackUpdate.value.packYamlPath)
  }

  return ok({ packDir, seat, createdFiles, updatedFiles })
}

/**
 * Scaffold a self-contained blueprint pack directory (`pack.yaml`, shared templates, clean desk
 * readme, and an initial primary seat) ready for `cabinet:validate` and `cabinet:preview-prompt`.
 */
export function scaffoldPackDirectory(options: ScaffoldPackOptions): ReadResult<ScaffoldPackResult> {
  const packDir = resolve(options.targetDir)
  const id = options.id.trim()
  if (!SEAT_ID_RE.test(id)) {
    return corrupt(`scaffoldPackDirectory: invalid pack id "${id}" (must match ${String(SEAT_ID_RE)})`)
  }
  const primarySeatId = (options.primarySeatId ?? DEFAULT_SCAFFOLD_PRIMARY_SEAT_ID).trim()
  if (!SEAT_ID_RE.test(primarySeatId)) {
    return corrupt(`scaffoldPackDirectory: invalid primarySeatId "${primarySeatId}" (must match ${String(SEAT_ID_RE)})`)
  }

  const packYamlPath = join(packDir, PACK_MANIFEST_FILE)
  const packManifestStat = statBoundaryPath(packYamlPath, 'pack manifest')
  if (packManifestStat.kind !== 'absent' && options.force !== true) {
    return corrupt(`scaffoldPackDirectory: "${packYamlPath}" already exists (pass force=true to overwrite)`)
  }

  const name = (options.name ?? id).trim() || id
  const description = (options.description ?? `${name} desktop advisor cabinet blueprint pack.`).trim()
  const schemaPath = resolve(packDir, '..', '..', 'schema', 'pack.schema.json')
  const packManifestBody: Record<string, unknown> = {
    schemaVersion: 1,
    id,
    name,
    description,
    organization: {
      topology: 'hub-and-spoke',
      primarySeatId,
      autoConnectNewSeatsToPrimary: true,
      groups: [
        {
          id: 'front-door',
          label: 'Front Door & Coordination',
          seats: [primarySeatId],
        },
      ],
    },
    seats: [primarySeatId],
  }
  const packManifest: Record<string, unknown> = statBoundaryPath(schemaPath, 'pack schema').kind === 'ok'
    ? { $schema: '../../schema/pack.schema.json', ...packManifestBody }
    : packManifestBody

  for (const dir of [join(packDir, 'desk'), join(packDir, 'shared')]) {
    const ensured = ensureWorkspaceDirectory(dir)
    if (ensured.kind !== 'ok') throw new Error(describeFailure(ensured) ?? `cannot prepare ${dir}`)
  }

  const createdFiles: string[] = []
  const write = (rel: string, content: string): void => {
    const abs = join(packDir, rel)
    writeBoundedTextOrThrow(packDir, rel, content)
    createdFiles.push(abs)
  }

  write(PACK_MANIFEST_FILE, stringifyYaml(packManifest))
  write('USER.md', '# Principal Profile\n')
  write('desk/README.md', `# ${name} Desk\n\nWorking deliverables and input files for ${name}.\n`)
  write('shared/MEMORY.md', '# Shared Cabinet Memory\n')
  write('shared/commitments.md', '# Standing Commitments\n')
  write('shared/conflicts.json', '[]\n')

  const primaryRes = scaffoldSeatFiles({
    packDir,
    id: primarySeatId,
    displayName: options.primaryDisplayName ?? '主理人',
    preset: 'cabinet-general',
    clearance: 'confidential',
    roleSummary: '全局总协调与首接主入口，统筹分派专席与独立专事推进',
    badge: '主',
    color: '#2563eb',
    primary: true,
    ...(options.force !== undefined ? { force: options.force } : {}),
  })
  if (primaryRes.kind !== 'ok') return primaryRes

  return ok({
    packDir,
    id,
    primarySeatId,
    createdFiles: [...createdFiles, ...primaryRes.value.createdFiles],
    updatedFiles: primaryRes.value.updatedFiles,
  })
}
