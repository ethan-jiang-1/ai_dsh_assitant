/**
 * Portable seat package export/import & 3-way blueprint pack upgrade diff (P4).
 *
 * Security invariants:
 * - `exportSeatPackage` ALWAYS passes the seat through `cloneSeatSafe` sanitization rules:
 *   NEVER exports `MEMORY.md`, `topics/`, `currentSessionId`, `authorizedDirs`, local `mount`
 *   knowledge paths, or `confidential` knowledge bodies.
 * - `importSeatPackage` rejects symlinks, path traversal, leaked `MEMORY.md`/volatile fields,
 *   and cross-tier security escalations before writing any file.
 * - `planPackUpgrade` performs a 3-way diff (`lockBase` vs `local` vs `upstream`) so package
 *   upgrades never overwrite user edits or resurrect user-deleted seats.
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/roster/portability
 */
import { join, relative, resolve } from 'node:path'
import { stringify as stringifyYaml } from 'yaml'
import { resolveCanonicalSync, type ExternalRootBoundaries } from '../ifc/paths.ts'
import { discoverKnowledgeDirectory, hasUnknownKnowledgeEnum } from '../knowledge/catalog.ts'
import {
  SafeBoundaryFs,
  ensureWorkspaceDirectory,
  openExistingBoundaryOrAbsent,
  openFileParentBoundary,
  openRealDirectoryBoundary,
  statBoundaryPath,
  writeBoundedTextOrThrow,
} from '../safety/fs.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { corrupt, describeFailure, ok, readValueOrAbsent, readValueOrUndefined, type ReadResult } from '../safety/result.ts'
import {
  classifyBlueprintPackPath,
  compilePackDirectory,
  loadEffectiveCabinetManifest,
  loadHomePackManifest,
  PACK_LOCK_FILE,
  parseAndValidateSeatYaml,
  SEAT_MANIFEST_FILE,
  serializeSeatYaml,
  sha256Hex,
  writeSeatYaml,
  type PackLockFile,
} from './pack.ts'
import { loadRoutines, saveRoutines, type RoutineSpec } from './routines.ts'
import {
  cloneSeatSafe,
  resolvePrimarySeat,
  saveCabinetManifest,
  SEAT_ID_RE,
  validateCabinetManifest,
} from './store.ts'
import type { SeatSpec } from './types.ts'

export const SEAT_PACKAGE_MANIFEST_FILE = 'seat-package.yaml'

export interface SeatPackageManifest {
  readonly schemaVersion: 1
  readonly kind: 'cabinet-seat-package'
  readonly seatId: string
  readonly exportedAt: string
  readonly includesSkills: boolean
  readonly includesKnowledge: boolean
  readonly strippedFields: readonly string[]
}

export interface ExportSeatPackageResult {
  readonly outDir: string
  readonly manifest: SeatPackageManifest
  readonly files: readonly string[]
}

export interface ImportSeatPackageResult {
  readonly seat: SeatSpec
  readonly importedRoutines: readonly string[]
  readonly connectedToPrimary: boolean
  readonly files: readonly string[]
}

export type PackUpgradeAction =
  | 'add'
  | 'fast-forward'
  | 'keep-local'
  | 'conflict'
  | 'deleted-by-user'
  | 'unchanged'

export interface PackUpgradeEntry {
  readonly path: string
  readonly action: PackUpgradeAction
  readonly seatId?: string
  readonly reason: string
}

export interface PackUpgradePlan {
  readonly packId: string
  readonly dataDir: string
  readonly packDir: string
  readonly entries: readonly PackUpgradeEntry[]
  readonly summary: Readonly<Record<PackUpgradeAction, number>>
}

const normExcludedKey = (p: string): string => {
  const abs = resolve(p)
  return process.platform === 'darwin' || process.platform === 'win32' ? abs.toLowerCase() : abs
}

function copySafeTree(
  srcDir: string,
  dstDir: string,
  relPrefix: string,
  written: string[],
  excludedDirs: ReadonlySet<string> = new Set(),
): void {
  const opened = openRealDirectoryBoundary(srcDir, 'seat package source directory')
  if (opened.kind === 'absent' || opened.kind === 'escaped') return
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `cannot open seat package source directory ${srcDir}`)
  const listed = opened.value.listEntries()
  if (listed.kind !== 'ok') throw new Error(describeFailure(listed) ?? `cannot list seat package source directory ${srcDir}`)
  for (const entry of [...listed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (entry.name.startsWith('.')) continue
    const src = join(srcDir, entry.name)
    if (excludedDirs.has(normExcludedKey(src))) continue
    const dst = join(dstDir, entry.name)
    const rel = `${relPrefix}/${entry.name}`
    if (entry.kind === 'symlink' || entry.kind === 'other') continue
    if (entry.kind === 'directory') {
      copySafeTree(src, dst, rel, written, excludedDirs)
    } else {
      if (written.includes(rel)) continue
      const relName = asRelativePath(entry.name)
      if (relName.kind !== 'ok') throw new Error(relName.reason)
      const bytes = opened.value.readBytes(relName.value)
      if (bytes.kind !== 'ok') throw new Error(describeFailure(bytes) ?? `cannot read ${src}`)
      const dest = openFileParentBoundary(dst, 'seat package destination', { createParent: true })
      if (dest.kind !== 'ok') throw new Error(describeFailure(dest) ?? `cannot prepare ${dst}`)
      const wrote = dest.value.boundary.writeBytesSync(dest.value.rel, bytes.value, { mode: entry.mode })
      if (wrote.kind !== 'ok') throw new Error(describeFailure(wrote) ?? `cannot write ${dst}`)
      written.push(rel)
    }
  }
}

/**
 * BUG-958: `discoverKnowledgeDirectory` only parses the root `index.yaml`, so a nested
 * `<kb>/sub/index.yaml` marked `confidential` (or unreadable/symlinked/invalid enum/malformed
 * `collections[]`) would be blind-copied into the exported seat package.
 */
function findUnsafeNestedKnowledgeDirs(rootDir: string): Set<string> {
  const excluded = new Set<string>()
  const walk = (dir: string, depth: number): void => {
    if (depth > 8) {
      excluded.add(normExcludedKey(dir))
      return
    }
    const opened = openRealDirectoryBoundary(dir, 'knowledge directory')
    if (opened.kind === 'absent' || opened.kind === 'escaped') return
    if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `cannot open knowledge directory ${dir}`)
    const listed = opened.value.listEntries()
    if (listed.kind !== 'ok') throw new Error(describeFailure(listed) ?? `cannot list knowledge directory ${dir}`)
    for (const entry of [...listed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name.startsWith('.') || entry.kind !== 'directory') continue
      const child = join(dir, entry.name)
      const nestedRel = asRelativePath(`${entry.name}/index.yaml`)
      if (nestedRel.kind !== 'ok') continue
      const idxStat = opened.value.statEntry(nestedRel.value)
      if (idxStat.kind !== 'absent') {
        if (idxStat.kind !== 'ok' || idxStat.value.kind !== 'file') {
          excluded.add(normExcludedKey(child))
          continue
        }
        const parsed = opened.value.readYaml<unknown>(nestedRel.value, (v): v is unknown => v !== undefined)
        if (parsed.kind !== 'ok' || parsed.value === null || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
          excluded.add(normExcludedKey(child))
          continue
        }
        const rec = parsed.value as Record<string, unknown>
        const badShape = Object.hasOwn(rec, 'collections') && !Array.isArray(rec.collections)
        const badTopEnum = hasUnknownKnowledgeEnum(rec)
        const topConf = rec.classification === 'confidential'
        const nestedColsUnsafe = Array.isArray(rec.collections) && rec.collections.some((c) => {
          if (c === null || typeof c !== 'object' || Array.isArray(c)) return true
          return hasUnknownKnowledgeEnum(c) || (c as Record<string, unknown>).classification === 'confidential'
        })
        if (badShape || badTopEnum || topConf || nestedColsUnsafe) {
          excluded.add(normExcludedKey(child))
          continue
        }
      }
      walk(child, depth + 1)
    }
  }
  walk(rootDir, 0)
  return excluded
}

function validateNoSymlinksOrForbiddenFiles(rootDir: string): string | undefined {
  const walk = (dir: string, depth: number): string | undefined => {
    if (depth > 8) return 'package directory nesting exceeds safety limit (8 levels)'
    const opened = SafeBoundaryFs.open({ root: dir, label: 'seat package directory' })
    if (opened.kind !== 'ok') return `cannot inspect seat package directory "${dir}"`
    const listed = opened.value.listEntries()
    if (listed.kind !== 'ok') return `cannot inspect seat package directory "${dir}"`
    for (const entry of [...listed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = join(dir, entry.name)
      if (entry.kind === 'symlink') return `refusing symlink inside seat package: "${relative(rootDir, full)}"`
      if (entry.name.toLowerCase() === 'memory.md') {
        return `seat package must not carry private MEMORY.md ("${relative(rootDir, full)}")`
      }
      if (entry.kind === 'directory') {
        if (entry.name === 'topics') return 'seat package must not carry private topics/ directory'
        const nested = walk(full, depth + 1)
        if (nested !== undefined) return nested
      }
    }
    return undefined
  }
  return walk(rootDir, 0)
}

/**
 * Export a portable, sanitized seat package from `<dataDir>` into `outDir`.
 * Strictly strips `MEMORY.md`, `topics/`, `currentSessionId`, `authorizedDirs`, local `mount`
 * knowledge paths, and `confidential` knowledge bodies.
 */
export function exportSeatPackage(options: {
  readonly dataDir: string
  readonly seatId: string
  readonly outDir: string
  readonly includePublicKnowledge?: boolean
  readonly boundaries?: ExternalRootBoundaries
}): ReadResult<ExportSeatPackageResult> {
  const dataDir = resolve(options.dataDir)
  const outDir = resolve(options.outDir)
  const loaded = loadEffectiveCabinetManifest(dataDir, options.boundaries)
  if (loaded.kind !== 'ok') return loaded

  const source = loaded.value.seats.find(s => s.id === options.seatId)
  if (source === undefined) return corrupt(`unknown seat "${options.seatId}" in "${dataDir}"`)

  // Pass through cloneSeatSafe to enforce identical stripping invariants
  const sanitized = cloneSeatSafe(source, {
    id: source.id,
    displayName: source.displayName,
    roleSummary: source.roleSummary,
    preset: source.preset,
    clearance: source.clearance,
    badge: source.badge,
    color: source.color,
    ...(source.routing !== undefined ? { routing: source.routing } : {}),
  })
  // Further strip any confidential knowledge entries from portable export
  const portableKnowledge = sanitized.knowledge?.filter(k => k.scope !== 'mount' && k.classification !== 'confidential')
  const { knowledge: _dropKb, ...sanitizedNoKb } = sanitized
  const portableSeat: SeatSpec = {
    ...sanitizedNoKb,
    ...(portableKnowledge !== undefined && portableKnowledge.length > 0 ? { knowledge: portableKnowledge } : {}),
  }

  const loadedRoutines = loadRoutines(dataDir)
  if (loadedRoutines.kind !== 'ok' && loadedRoutines.kind !== 'absent') return loadedRoutines
  const seatRoutines: readonly RoutineSpec[] = readValueOrAbsent(loadedRoutines, [])
    .filter(r => r.seatId === source.id)
    .map(r => ({ ...r, enabled: false }))

  const strippedFields = [
    'currentSessionId',
    'MEMORY.md',
    'topics/',
    'authorizedDirs',
    'knowledge(mount|confidential)',
    'recommendedIntegrations(secrets|localPaths)',
    'primary',
    'canDispatch',
    'canConsult',
    'retiredSessionIds',
  ]
  // BUG-979: refuse symlinked or non-regular knowledge/index.yaml BEFORE creating outDir so a
  // refused export never leaks external file contents or leaves a partial package directory behind.
  const dataOpened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (dataOpened.kind !== 'ok') return dataOpened
  const dataFs = dataOpened.value
  if (options.includePublicKnowledge !== false) {
    const rawKbDir = resolve(join(dataDir, 'advisors', source.id, 'knowledge'))
    const kbBasePre = resolveCanonicalSync(rawKbDir, dataDir)
    const rootIndexPre = join(kbBasePre, 'index.yaml')
    const rootIdxStat = statBoundaryPath(rootIndexPre, 'knowledge index')
    if (rootIdxStat.kind !== 'absent' && (rootIdxStat.kind !== 'ok' || rootIdxStat.value.kind !== 'file')) {
      return corrupt(`refusing to export symlink or non-regular knowledge/index.yaml for seat "${source.id}"`)
    }
  }

  // BUG-868: exporting into a reused directory used to merge stale files (another seat's
  // private skill could remain after `seat-package.yaml` was rewritten for this seat). Require
  // an absent or empty directory instead of silently merging package-owned trees.
  const outPre = openExistingBoundaryOrAbsent(outDir, 'export directory')
  if (outPre.kind === 'ok') {
    const outPreListed = outPre.value.listEntries()
    if (outPreListed.kind !== 'ok' || outPreListed.value.length > 0) {
      return corrupt(`export directory must be empty (got existing files in "${outDir}"); choose a new or empty directory`)
    }
  } else if (outPre.kind !== 'absent') {
    return corrupt(`export directory is not a plain directory: "${outDir}"`)
  }
  const ensuredOut = ensureWorkspaceDirectory(outDir)
  if (ensuredOut.kind !== 'ok') throw new Error(describeFailure(ensuredOut) ?? `cannot prepare export directory ${outDir}`)
  const outOpened = SafeBoundaryFs.open({ root: ensuredOut.value, label: 'export directory' })
  if (outOpened.kind !== 'ok') throw new Error(describeFailure(outOpened) ?? `cannot open export directory ${outDir}`)
  const outFs = outOpened.value
  const written: string[] = []
  const writeOut = (rel: string, content: string): void => {
    const relPath = asRelativePath(rel)
    if (relPath.kind !== 'ok') throw new Error(relPath.reason)
    const wrote = outFs.writeTextSync(relPath.value, content)
    if (wrote.kind !== 'ok') throw new Error(describeFailure(wrote) ?? `cannot write ${rel}`)
  }

  // Write seat.yaml (declarative, sanitized)
  writeOut(SEAT_MANIFEST_FILE, serializeSeatYaml(portableSeat, seatRoutines))
  written.push(SEAT_MANIFEST_FILE)

  // Copy SOUL.md (or generate crisp fallback)
  const soulSrc = join(dataDir, 'advisors', source.id, 'SOUL.md')
  let soulText = `# ${portableSeat.displayName}\n\n${portableSeat.roleSummary}\n`
  const soulRel = asRelativePath(`advisors/${source.id}/SOUL.md`)
  if (soulRel.kind === 'ok') {
    const soulRead = dataFs.readText(soulRel.value)
    if (soulRead.kind === 'ok') soulText = soulRead.value
    else if (soulRead.kind !== 'absent' && soulRead.kind !== 'escaped') {
      throw new Error(describeFailure(soulRead) ?? `cannot read ${soulSrc}`)
    }
  }
  writeOut('SOUL.md', soulText)
  written.push('SOUL.md')

  // Optional seat-private skills/
  const skillsSrc = join(dataDir, 'advisors', source.id, 'skills')
  const beforeSkills = written.length
  copySafeTree(skillsSrc, join(outDir, 'skills'), 'skills', written)
  const includesSkills = written.length > beforeSkills

  // Optional non-confidential seat-local knowledge/
  let includesKnowledge = false
  if (options.includePublicKnowledge !== false) {
    const discovered = discoverKnowledgeDirectory(dataDir, {
      defaultId: `${source.id}-knowledge`,
      defaultTitle: `${source.displayName}知识库`,
      defaultDescription: '',
      scope: 'seat',
      relDir: `advisors/${source.id}/knowledge`,
      defaultClassification: source.clearance === 'confidential' ? 'confidential' : 'internal',
      defaultTrust: 'curated',
    })
    // BUG-924: combine disk `index.yaml` AND declarative `source.knowledge` classifications, and copy
    // ONLY safe discovered collection roots (never blind-copy the whole `knowledge/` tree where an
    // unindexed sibling `priv/secret.md` might sit).
    const declaredConfidential = (source.knowledge ?? []).some(
      k => k.scope === 'seat' && k.classification === 'confidential',
    )
    const kbBase = resolveCanonicalSync(resolve(join(dataDir, 'advisors', source.id, 'knowledge')), dataDir)
    const safeCols = discovered.filter(c => c.classification !== 'confidential')
    if (!declaredConfidential && safeCols.length > 0 && safeCols.length === discovered.length) {
      const excludedDirs = findUnsafeNestedKnowledgeDirs(kbBase)
      const beforeKb = written.length
      // Copy root index.yaml only after at least one non-excluded collection file is exported
      // (avoid dangling knowledge/index.yaml with includesKnowledge: true when all subtrees are excluded).
      const rootIndex = join(kbBase, 'index.yaml')
      const rootIndexStat = statBoundaryPath(rootIndex, 'knowledge index')
      if (rootIndexStat.kind !== 'absent' && (rootIndexStat.kind !== 'ok' || rootIndexStat.value.kind !== 'file')) {
        return corrupt(`refusing to export symlink or non-regular knowledge/index.yaml for seat "${source.id}"`)
      }
      const hasRootIndex = rootIndexStat.kind !== 'absent'
      const copyExcluded = hasRootIndex
        ? new Set([...excludedDirs, normExcludedKey(rootIndex)])
        : excludedDirs
      for (const col of safeCols) {
        if (excludedDirs.has(normExcludedKey(col.rootPath))) continue
        const rel = relative(kbBase, col.rootPath).replaceAll('\\', '/')
        if (rel === '' || rel === '.') {
          copySafeTree(col.rootPath, join(outDir, 'knowledge'), 'knowledge', written, copyExcluded)
        } else if (!rel.startsWith('..')) {
          copySafeTree(col.rootPath, join(outDir, 'knowledge', rel), `knowledge/${rel}`, written, copyExcluded)
        }
      }
      if (written.length > beforeKb) {
        if (hasRootIndex && !written.includes('knowledge/index.yaml')) {
          const indexRel = asRelativePath('knowledge/index.yaml')
          if (indexRel.kind !== 'ok') throw new Error(indexRel.reason)
          const indexOpened = openFileParentBoundary(rootIndex, 'knowledge index')
          if (indexOpened.kind !== 'ok') throw new Error(describeFailure(indexOpened) ?? 'cannot read knowledge/index.yaml')
          const indexBytes = indexOpened.value.boundary.readBytes(indexOpened.value.rel)
          if (indexBytes.kind !== 'ok') throw new Error(describeFailure(indexBytes) ?? 'cannot read knowledge/index.yaml')
          const wroteIndex = outFs.writeBytesSync(indexRel.value, indexBytes.value, { mode: rootIndexStat.value.mode })
          if (wroteIndex.kind !== 'ok') throw new Error(describeFailure(wroteIndex) ?? 'cannot write knowledge/index.yaml')
          written.push('knowledge/index.yaml')
        }
        includesKnowledge = true
      } else {
        includesKnowledge = false
      }
    }
  }

  const pkgManifest: SeatPackageManifest = {
    schemaVersion: 1,
    kind: 'cabinet-seat-package',
    seatId: portableSeat.id,
    exportedAt: new Date().toISOString(),
    includesSkills,
    includesKnowledge,
    strippedFields,
  }
  writeOut(SEAT_PACKAGE_MANIFEST_FILE, stringifyYaml(pkgManifest))
  written.unshift(SEAT_PACKAGE_MANIFEST_FILE)

  return ok({ outDir, manifest: pkgManifest, files: written })
}

/**
 * Import a portable seat package directory into `<dataDir>` cleanly, validating schema, security
 * boundaries, symlinks, and forbidden private files before touching disk.
 */
export function importSeatPackage(options: {
  readonly dataDir: string
  readonly packageDir: string
  readonly newSeatId?: string
  readonly autoConnectPrimary?: boolean
  readonly boundaries?: ExternalRootBoundaries
}): ReadResult<ImportSeatPackageResult> {
  const dataDir = resolve(options.dataDir)
  const packageDir = resolve(options.packageDir)
  const pkgOpened = openExistingBoundaryOrAbsent(packageDir, 'seat package directory')
  if (pkgOpened.kind !== 'ok') return corrupt(`seat package directory does not exist: "${packageDir}"`)
  const pkgFs = pkgOpened.value
  const safetyErr = validateNoSymlinksOrForbiddenFiles(packageDir)
  if (safetyErr !== undefined) return corrupt(safetyErr)

  const seatRel = asRelativePath(SEAT_MANIFEST_FILE)
  if (seatRel.kind !== 'ok') return corrupt(`seat package missing ${SEAT_MANIFEST_FILE}`)
  const seatStat = pkgFs.statEntry(seatRel.value)
  if (seatStat.kind !== 'ok' || seatStat.value.kind !== 'file') return corrupt(`seat package missing ${SEAT_MANIFEST_FILE}`)
  const rawYaml = pkgFs.readYaml<unknown>(seatRel.value, (v): v is unknown => v !== undefined)
  if (rawYaml.kind !== 'ok') return rawYaml
  if (rawYaml.value === null || typeof rawYaml.value !== 'object' || Array.isArray(rawYaml.value)) {
    return corrupt(`${SEAT_MANIFEST_FILE} must be a YAML mapping`)
  }
  const rawRec = rawYaml.value as Record<string, unknown>
  if (rawRec.currentSessionId !== undefined) {
    return corrupt('seat package must not declare volatile currentSessionId')
  }
  if (Array.isArray(rawRec.authorizedDirs) && rawRec.authorizedDirs.length > 0) {
    return corrupt('seat package must not declare local authorizedDirs')
  }
  const targetId = (options.newSeatId ?? (typeof rawRec.id === 'string' ? rawRec.id : '')).trim()
  if (!SEAT_ID_RE.test(targetId)) {
    return corrupt(`invalid target seat id "${targetId}"`)
  }
  const parsed = parseAndValidateSeatYaml({ ...rawRec, id: targetId, primary: false }, targetId)
  if (parsed.kind !== 'ok') return parsed

  // Reject any mount knowledge collections inside an imported portable package
  if ((parsed.value.seat.knowledge ?? []).some(k => k.scope === 'mount')) {
    return corrupt('portable seat package cannot bind local host mount knowledge paths')
  }

  // BUG-869 / BUG-925: ANY non-ok/non-absent shared/routines.json (corrupt, unreadable, escaped)
  // is NOT an empty routine list — refuse the import before touching disk.
  if (parsed.value.routines.length > 0) {
    const existingRoutinesCheck = loadRoutines(dataDir)
    if (existingRoutinesCheck.kind !== 'ok' && existingRoutinesCheck.kind !== 'absent') {
      return corrupt(
        `shared/routines.json is ${existingRoutinesCheck.kind} — repair or quarantine it before importing a seat that carries routines`,
      )
    }
  }

  const loaded = loadEffectiveCabinetManifest(dataDir, options.boundaries)
  if (loaded.kind !== 'ok') return loaded
  if (loaded.value.seats.some(s => s.id === targetId)) {
    return corrupt(`seat "${targetId}" already exists in "${dataDir}" (pass --id <new-id> to rename)`)
  }

  // BUG-860: files are copied to `advisors/<targetId>/knowledge`, so a portable seat's
  // `scope:seat` knowledge path that still names the SOURCE seat id must be rewritten to the
  // target id (otherwise the resolver silently drops the declaration).
  const sourceSeatId = typeof rawRec.id === 'string' ? rawRec.id.trim() : ''
  const rewriteSeatKnowledge = (knowledge: SeatSpec['knowledge']): SeatSpec['knowledge'] => {
    if (knowledge === undefined || sourceSeatId === '' || sourceSeatId === targetId) return knowledge
    const oldPrefix = `advisors/${sourceSeatId}/knowledge`
    const newPrefix = `advisors/${targetId}/knowledge`
    return knowledge.map((entry) => {
      if (entry.scope !== 'seat') return entry
      const normalized = entry.path.replaceAll('\\', '/').replace(/^\.\//u, '')
      if (normalized === oldPrefix) return { ...entry, path: newPrefix }
      if (normalized.startsWith(`${oldPrefix}/`)) {
        return { ...entry, path: `${newPrefix}${normalized.slice(oldPrefix.length)}` }
      }
      return entry
    })
  }
  // BUG-687: imported packages may not carry delegation authority or local runtime identity. These
  // fields belong to the local principal's topology, never to a distributable seat template.
  const { retiredSessionIds: _retiredSessionIds, ...importedWithoutRuntime } = parsed.value.seat
  const importedKnowledge = rewriteSeatKnowledge(importedWithoutRuntime.knowledge)
  const importedSeat: SeatSpec = {
    ...importedWithoutRuntime,
    ...(importedKnowledge !== undefined ? { knowledge: importedKnowledge } : {}),
    canDispatch: false,
    canConsult: [],
  }
  let nextSeats: readonly SeatSpec[] = [...loaded.value.seats, importedSeat]
  let connectedToPrimary = false
  const packLoaded = loadHomePackManifest(dataDir)
  const shouldConnect = options.autoConnectPrimary
    ?? (packLoaded.kind === 'ok' ? packLoaded.value.organization.autoConnectNewSeatsToPrimary : true)
  const primary = resolvePrimarySeat(loaded.value)
  if (
    shouldConnect
    && primary !== undefined
    && primary.canDispatch
    && primary.disabled !== true
    && !primary.canConsult.includes(targetId)
  ) {
    const updatedPrimary: SeatSpec = { ...primary, canConsult: [...primary.canConsult, targetId] }
    nextSeats = nextSeats.map(s => (s.id === primary.id ? updatedPrimary : s))
    connectedToPrimary = true
  }

  const candidate = { ...loaded.value, seats: nextSeats }
  const validated = validateCabinetManifest(candidate, options.boundaries)
  if (validated.kind !== 'ok') return validated

  const dataOpened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (dataOpened.kind !== 'ok') return dataOpened
  const dataFs = dataOpened.value
  const advisorsRoot = join(dataDir, 'advisors')
  const advisorDir = join(advisorsRoot, targetId)
  // BUG-925: refuse symlinked `advisors/`, `advisors/<targetId>/`, or destination `skills/`/`knowledge/`
  // subdirs, and never silently overwrite leftover `SOUL.md`, `MEMORY.md`, or `seat.yaml`.
  for (const checkPath of [
    advisorsRoot,
    advisorDir,
    join(advisorDir, 'skills'),
    join(advisorDir, 'knowledge'),
  ]) {
    const rel = asRelativePath(relative(dataDir, checkPath).replaceAll('\\', '/'))
    if (rel.kind !== 'ok') return corrupt(`cannot inspect target directory "${checkPath}"`)
    const stat = dataFs.statEntry(rel.value)
    if (stat.kind === 'ok') {
      if (stat.value.kind === 'symlink') return corrupt(`refusing to import into symlinked directory "${checkPath}"`)
    } else if (stat.kind !== 'absent') {
      return corrupt(`cannot inspect target directory "${checkPath}": ${describeFailure(stat) ?? stat.kind}`)
    }
  }
  for (const existingName of [SEAT_MANIFEST_FILE, 'SOUL.md', 'MEMORY.md']) {
    const existingPath = join(advisorDir, existingName)
    const rel = asRelativePath(relative(dataDir, existingPath).replaceAll('\\', '/'))
    if (rel.kind !== 'ok') return corrupt(`cannot inspect target file "${existingPath}"`)
    const stat = dataFs.statEntry(rel.value)
    if (stat.kind === 'ok') return corrupt(`refusing to overwrite existing "${existingPath}" during seat import`)
    if (stat.kind !== 'absent') {
      return corrupt(`cannot inspect target file "${existingPath}": ${describeFailure(stat) ?? stat.kind}`)
    }
  }
  const ensuredAdvisor = ensureWorkspaceDirectory(advisorDir)
  if (ensuredAdvisor.kind !== 'ok') throw new Error(describeFailure(ensuredAdvisor) ?? `cannot prepare ${advisorDir}`)
  const written: string[] = []
  const importedRoutines = parsed.value.routines.map(r => ({ ...r, seatId: targetId, enabled: false }))

  writeBoundedTextOrThrow(dataDir, `advisors/${targetId}/${SEAT_MANIFEST_FILE}`, serializeSeatYaml(importedSeat, importedRoutines))
  written.push(`advisors/${targetId}/${SEAT_MANIFEST_FILE}`)

  const soulRel = asRelativePath('SOUL.md')
  let soulText = `# ${importedSeat.displayName}\n\n${importedSeat.roleSummary}\n`
  if (soulRel.kind === 'ok') {
    const soulRead = pkgFs.readText(soulRel.value)
    if (soulRead.kind === 'ok') soulText = soulRead.value
    else if (soulRead.kind !== 'absent') return corrupt(`cannot read seat package SOUL.md: ${describeFailure(soulRead) ?? soulRead.kind}`)
  }
  writeBoundedTextOrThrow(dataDir, `advisors/${targetId}/SOUL.md`, soulText)
  written.push(`advisors/${targetId}/SOUL.md`)

  writeBoundedTextOrThrow(dataDir, `advisors/${targetId}/MEMORY.md`, `# ${importedSeat.displayName} — Memory\n`)
  written.push(`advisors/${targetId}/MEMORY.md`)

  copySafeTree(join(packageDir, 'skills'), join(advisorDir, 'skills'), `advisors/${targetId}/skills`, written)
  copySafeTree(join(packageDir, 'knowledge'), join(advisorDir, 'knowledge'), `advisors/${targetId}/knowledge`, written)

  saveCabinetManifest(dataDir, validated.value, loaded.value.revision, options.boundaries)
  if (connectedToPrimary && primary !== undefined) {
    const updatedPrimary = nextSeats.find(s => s.id === primary.id)
    const primaryManifestRel = asRelativePath(`advisors/${primary.id}/${SEAT_MANIFEST_FILE}`)
    if (
      updatedPrimary !== undefined
      && primaryManifestRel.kind === 'ok'
      && dataFs.statEntry(primaryManifestRel.value).kind === 'ok'
    ) {
      // writeSeatYaml still uses raw lstat and refuses a symlinked root; pass the realpath root.
      writeSeatYaml(dataFs.root, updatedPrimary)
    }
  }

  const addedRoutineIds: string[] = []
  if (importedRoutines.length > 0) {
    const existingRoutinesRes = loadRoutines(dataDir)
    if (existingRoutinesRes.kind !== 'ok' && existingRoutinesRes.kind !== 'absent') {
      return corrupt(`shared/routines.json became ${existingRoutinesRes.kind} before merging imported routines`)
    }
    const existingRoutines = [...readValueOrAbsent(existingRoutinesRes, [])]
    const existingIds = new Set(existingRoutines.map(r => r.id))
    for (const r of importedRoutines) {
      const uniqueId = existingIds.has(r.id) ? `${targetId}-${r.id}` : r.id
      if (existingIds.has(uniqueId)) continue
      existingRoutines.push({ ...r, id: uniqueId })
      existingIds.add(uniqueId)
      addedRoutineIds.push(uniqueId)
    }
    if (addedRoutineIds.length > 0) saveRoutines(dataDir, existingRoutines)
  }

  return ok({
    seat: importedSeat,
    importedRoutines: addedRoutineIds,
    connectedToPrimary,
    files: written,
  })
}

function collectPackFiles(packDir: string, declaredSeatIds?: ReadonlySet<string>): ReadonlyMap<string, Buffer> {
  const files = new Map<string, Buffer>()
  const opened = SafeBoundaryFs.open({ root: packDir, label: 'pack directory' })
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `cannot open pack directory ${packDir}`)
  const fs = opened.value
  const walk = (rel: RelativePath | undefined): void => {
    const listed = rel === undefined ? fs.listEntries() : fs.listEntries(rel)
    if (listed.kind !== 'ok') throw new Error(describeFailure(listed) ?? `cannot list pack directory ${packDir}`)
    for (const entry of [...listed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const relPath = rel === undefined ? entry.name : `${rel}/${entry.name}`
      if (entry.kind === 'symlink') throw new Error(`refused symlink "${relPath}" in blueprint pack "${packDir}"`)
      if (entry.kind === 'other') continue
      if (relPath === 'desk' || relPath.startsWith('desk/')) continue
      const child = asRelativePath(relPath)
      if (child.kind !== 'ok') throw new Error(child.reason)
      if (entry.kind === 'directory') {
        walk(child.value)
      } else {
        const verdict = classifyBlueprintPackPath(relPath, declaredSeatIds)
        if (!verdict.allowed) {
          throw new Error(`refused disallowed blueprint pack file "${relPath}": ${verdict.reason}`)
        }
        const buf = fs.readBytes(child.value)
        if (buf.kind !== 'ok') throw new Error(describeFailure(buf) ?? `cannot read pack file ${relPath}`)
        files.set(relPath, buf.value)
      }
    }
  }
  walk(undefined)
  return files
}

function readPackLockEntries(dataFs: SafeBoundaryFs | undefined, lockPath: string): ReadResult<PackLockFile['entries']> {
  if (dataFs === undefined) return ok({})
  const lockRel = asRelativePath(PACK_LOCK_FILE)
  if (lockRel.kind !== 'ok') return ok({})
  const lockRead = dataFs.readText(lockRel.value)
  if (lockRead.kind === 'absent') return ok({})
  if (lockRead.kind !== 'ok') return corrupt(`invalid ${PACK_LOCK_FILE} at "${lockPath}"`)
  try {
    const parsed = JSON.parse(lockRead.value) as Partial<PackLockFile>
    return ok(parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {})
  } catch {
    return corrupt(`invalid ${PACK_LOCK_FILE} at "${lockPath}"`)
  }
}

/**
 * Compute a non-destructive 3-way blueprint pack upgrade plan (`lockBase` vs `local` vs `upstream`).
 * Never mutates disk; reports safe fast-forwards, preserved user edits, conflicts, and user-deleted seats.
 */
export function planPackUpgrade(options: {
  readonly dataDir: string
  readonly packDir: string
}): ReadResult<PackUpgradePlan> {
  const dataDir = resolve(options.dataDir)
  const packDir = resolve(options.packDir)
  const compiled = compilePackDirectory(packDir)
  if (compiled.kind !== 'ok') return compiled

  const lockPath = join(dataDir, PACK_LOCK_FILE)
  const dataOpened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (dataOpened.kind !== 'ok' && dataOpened.kind !== 'absent') return dataOpened
  const dataFs = readValueOrUndefined(dataOpened)
  const lockEntriesRes = readPackLockEntries(dataFs, lockPath)
  if (lockEntriesRes.kind !== 'ok') return lockEntriesRes
  const lockEntries = lockEntriesRes.value

  const manifestLoaded = loadEffectiveCabinetManifest(dataDir)
  if (manifestLoaded.kind !== 'ok' && manifestLoaded.kind !== 'absent') return manifestLoaded
  let activeSeatIds: Set<string> | undefined
  if (manifestLoaded.kind === 'ok') activeSeatIds = new Set(manifestLoaded.value.seats.map(s => s.id))

  const upstreamFiles = collectPackFiles(packDir, new Set(compiled.value.pack.seats))
  // BUG-813: remember which seats the lock has previously seeded. Only those can be
  // "deleted by user"; a seat absent from the manifest but never locked is a brand-new
  // upstream seat and its files are `add`.
  const lockedSeatIds = new Set<string>()
  for (const lockedPath of Object.keys(lockEntries)) {
    const lockedSeatMatch = /^advisors\/([^/]+)\//u.exec(lockedPath)
    if (lockedSeatMatch?.[1] !== undefined) lockedSeatIds.add(lockedSeatMatch[1])
  }
  const entries: PackUpgradeEntry[] = []
  const summary: Record<PackUpgradeAction, number> = {
    add: 0,
    'fast-forward': 0,
    'keep-local': 0,
    conflict: 0,
    'deleted-by-user': 0,
    unchanged: 0,
  }

  for (const [relPath, upstreamBuf] of upstreamFiles) {
    const upstreamSha = sha256Hex(upstreamBuf)
    const lockEntry = lockEntries[relPath]
    const baseSha = lockEntry?.sha256
    const seatMatch = /^advisors\/([^/]+)\//u.exec(relPath)
    const seatId = seatMatch?.[1]
    const localPath = join(dataDir, relPath)
    const localRel = asRelativePath(relPath)
    let localExists = false
    if (dataFs !== undefined && localRel.kind === 'ok') {
      const localStat = dataFs.statEntry(localRel.value)
      localExists = localStat.kind === 'ok' && localStat.value.kind !== 'symlink'
    }

    let action: PackUpgradeAction
    let reason: string
    if (!localExists) {
      const seatWasSeeded = seatId !== undefined && lockedSeatIds.has(seatId)
      if (
        baseSha !== undefined
        || (seatWasSeeded && activeSeatIds !== undefined && !activeSeatIds.has(seatId))
      ) {
        action = 'deleted-by-user'
        reason = 'Previously seeded file/seat removed locally (anti-resurrection keeps it deleted).'
      } else {
        action = 'add'
        reason = 'New upstream blueprint file ready to add.'
      }
    } else {
      if (dataFs === undefined || localRel.kind !== 'ok') return corrupt(`cannot read local pack file "${localPath}"`)
      const read = dataFs.readBytes(localRel.value)
      if (read.kind !== 'ok') return corrupt(`cannot read local pack file "${localPath}"`)
      const localBytes = read.value
      const localSha = sha256Hex(localBytes)
      if (localSha === upstreamSha) {
        action = 'unchanged'
        reason = 'Local file matches upstream blueprint.'
      } else if (baseSha !== undefined && localSha === baseSha) {
        action = 'fast-forward'
        reason = 'Local file unmodified since seed; safe to fast-forward to upstream.'
      } else if (baseSha !== undefined && upstreamSha === baseSha) {
        action = 'keep-local'
        reason = 'User customized locally; upstream unchanged.'
      } else {
        action = 'conflict'
        reason = 'Both local file and upstream blueprint diverged; manual review required.'
      }
    }
    summary[action] += 1
    entries.push({
      path: relPath,
      action,
      ...(seatId !== undefined ? { seatId } : {}),
      reason,
    })
  }

  return ok({
    packId: compiled.value.pack.id,
    dataDir,
    packDir,
    entries,
    summary,
  })
}

export function formatPackUpgradePlan(plan: PackUpgradePlan): string {
  const s = plan.summary
  const lines: string[] = [
    `Pack Upgrade Preview: ${plan.packId}`,
    `Home: ${plan.dataDir}`,
    `Pack: ${plan.packDir}`,
    `Summary: add=${s.add} fast-forward=${s['fast-forward']} keep-local=${s['keep-local']} conflict=${s.conflict} deleted-by-user=${s['deleted-by-user']} unchanged=${s.unchanged}`,
  ]
  for (const e of plan.entries) {
    if (e.action === 'unchanged') continue
    lines.push(`  [${e.action}] ${e.path} — ${e.reason}`)
  }
  return lines.join('\n')
}
