/**
 * Idempotent cabinet home & clean desk bootstrapper.
 *
 * Compiles explicit blueprint packs (`pack.yaml` + `advisors/<id>/seat.yaml`) or copies legacy
 * starter seeds ONLY when the destination does not exist and is not recorded as user-removed in
 * `.pack-lock.json`. Package upgrades NEVER overwrite user edits or resurrect deleted seats.
 *
 * @module src/core/brain/seed
 */
import { join, relative, resolve } from 'node:path'
import { stringify as stringifyYaml } from 'yaml'
import {
  classifyBlueprintPackPath,
  compilePackDirectory,
  PACK_LOCK_FILE,
  PACK_MANIFEST_FILE,
  sha256Hex,
  type PackLockFile,
} from '../roster/pack.ts'
import { ROUTINES_RELATIVE_PATH } from '../roster/routines.ts'
import { CABINET_MANIFEST_FILE, loadCabinetManifest } from '../roster/store.ts'
import {
  SafeBoundaryFs,
  ensureWorkspaceDirectory,
  openExistingBoundaryOrAbsent,
  openRealDirectoryBoundary,
} from '../safety/fs.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { describeFailure, readValueOrUndefined } from '../safety/result.ts'

/** Boundary marker placed in `<deskDir>` so `dsh-agent-instructions` stops here instead of climbing into an ancestor git repo. */
export const DESK_BOUNDARY_MARKER = '.cabinet-desk'

const DESK_MARKER_CONTENT = '# Cabinet clean desk boundary marker (stops ancestor repo AGENTS.md inheritance).\n'

/** Ensure `<deskDir>/.cabinet-desk` exists idempotently without overwriting user edits. */
export function ensureDeskBoundaryMarker(deskDir: string): boolean {
  const canonical = resolve(deskDir)
  const ensured = ensureWorkspaceDirectory(canonical)
  if (ensured.kind !== 'ok') throw new Error(describeFailure(ensured) ?? `cannot prepare desk directory ${canonical}`)
  const opened = SafeBoundaryFs.open({ root: ensured.value, label: 'desk directory' })
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `cannot open desk directory ${canonical}`)
  const markerPath = join(canonical, DESK_BOUNDARY_MARKER)
  const markerRel = asRelativePath(DESK_BOUNDARY_MARKER)
  if (markerRel.kind !== 'ok') throw new Error(markerRel.reason)
  const stat = opened.value.statEntry(markerRel.value)
  if (stat.kind === 'ok') return false
  if (stat.kind !== 'absent') throw new Error(describeFailure(stat) ?? `cannot inspect ${markerPath}`)
  const written = opened.value.writeTextSync(markerRel.value, DESK_MARKER_CONTENT)
  if (written.kind !== 'ok') throw new Error(describeFailure(written) ?? `cannot write ${markerPath}`)
  return true
}

export interface BootstrapCabinetOptions {
  /** `<cabinetHome>` root (e.g. `<dshHome>/cabinet`). */
  readonly dataDir: string
  /** Clean desk directory (defaults to `<dataDir>/desk`). */
  readonly deskDir: string
  /** Optional blueprint pack directory (`packs/executive-cabinet`) or legacy starter dir. */
  readonly showcaseSeedDir?: string
}

export interface BootstrapCabinetResult {
  readonly createdFiles: readonly string[]
  readonly skippedExisting: readonly string[]
  readonly warning?: string
}

function loadPackLock(dataDir: string, defaultPackId: string): { lock: PackLockFile; existed: boolean; corrupt?: boolean } {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') {
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: false }
  }
  if (opened.kind !== 'ok') {
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: true, corrupt: true }
  }
  const lockRel = asRelativePath(PACK_LOCK_FILE)
  if (lockRel.kind !== 'ok') {
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: true, corrupt: true }
  }
  const read = opened.value.readText(lockRel.value)
  if (read.kind === 'absent') {
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: false }
  }
  if (read.kind !== 'ok') {
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: true, corrupt: true }
  }
  try {
    const raw = JSON.parse(read.value) as Partial<PackLockFile> | null | undefined
    if (raw != null && raw.schemaVersion === 1 && typeof raw.packId === 'string' && raw.entries != null && typeof raw.entries === 'object') {
      return {
        lock: {
          schemaVersion: 1,
          packId: raw.packId,
          entries: { ...raw.entries },
        },
        existed: true,
      }
    }
  } catch {
    // BUG-706: do NOT quarantine the corrupt lock before refusing — removing it would make the
    // next boot treat the home as fresh and resurrect user-deleted files. Keep the file as evidence.
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: true, corrupt: true }
  }
  return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: true, corrupt: true }
}

function seatIdForRelPath(relKey: string): string | undefined {
  const match = /^advisors\/([^/]+)\//u.exec(relKey)
  return match?.[1]
}

function assertSeedPathAllowed(relKey: string, isPack: boolean, declaredSeatIds?: ReadonlySet<string>): void {
  const normalized = relKey.replaceAll('\\', '/')
  if (isPack) {
    const verdict = classifyBlueprintPackPath(normalized, declaredSeatIds)
    if (!verdict.allowed) {
      throw new Error(`bootstrapCabinetHome: refused disallowed blueprint pack file "${normalized}": ${verdict.reason}`)
    }
    return
  }
  const lower = normalized.toLowerCase()
  if (
    lower === CABINET_MANIFEST_FILE.toLowerCase()
    || lower === PACK_MANIFEST_FILE.toLowerCase()
    || lower === 'tool-policies.yaml'
    || lower === PACK_LOCK_FILE.toLowerCase()
    || lower === 'dispatches.json'
    || lower === 'audit'
    || lower.startsWith('audit/')
    || lower.startsWith('shared/dream/')
    || lower.startsWith('shared/confidential/')
    || /^shared\/[^/]+\.json$/u.test(lower)
    || /^advisors\/[^/]+\/seat\.yaml$/u.test(lower)
  ) {
    throw new Error(`bootstrapCabinetHome: refused control-plane file "${normalized}" in seed directory`)
  }
}

interface SeedState {
  readonly created: string[]
  readonly skipped: string[]
  readonly lock: PackLockFile
  readonly homeAlreadyInitialized: boolean
  readonly existingSeatIds?: ReadonlySet<string>
  /** BUG-813: seats the lock has previously seeded (snapshot before this pass mutates the lock). */
  readonly lockedSeatIds: ReadonlySet<string>
  readonly isPack: boolean
  readonly declaredSeatIds: ReadonlySet<string> | undefined
  lockDirty: boolean
}

function writeSeedPayload(
  boundary: SafeBoundaryFs,
  rel: RelativePath,
  content: Uint8Array,
  mode: number | undefined,
  dstPath: string,
): void {
  const written = boundary.writeBytesSync(rel, content, mode !== undefined ? { mode } : undefined)
  if (written.kind !== 'ok') throw new Error(describeFailure(written) ?? `cannot write seed file ${dstPath}`)
}

function seedPayloadIfEligible(
  state: SeedState,
  relKey: string,
  boundary: SafeBoundaryFs,
  rel: RelativePath,
  dstPath: string,
  content: Buffer,
  mode?: number,
): void {
  const seatId = seatIdForRelPath(relKey)
  const dstExists = boundary.statEntry(rel).kind === 'ok'
  const srcSha = sha256Hex(content)

  if (dstExists) {
    state.skipped.push(dstPath)
    if (state.lock.entries[relKey] === undefined) {
      state.lock.entries[relKey] = { sha256: srcSha, ...(seatId !== undefined ? { seatId } : {}) }
      state.lockDirty = true
    }
    return
  }

  // Anti-resurrection: previously locked files or seats absent from an initialized v2 cabinet.yaml stay deleted.
  if (state.lock.entries[relKey] !== undefined) {
    state.skipped.push(dstPath)
    return
  }
  if (
    state.homeAlreadyInitialized
    && seatId !== undefined
    && state.existingSeatIds !== undefined
    && !state.existingSeatIds.has(seatId)
    && state.lockedSeatIds.has(seatId)
  ) {
    state.lock.entries[relKey] = { sha256: srcSha, seatId }
    state.lockDirty = true
    state.skipped.push(dstPath)
    return
  }

  writeSeedPayload(boundary, rel, content, mode, dstPath)
  state.lock.entries[relKey] = { sha256: srcSha, ...(seatId !== undefined ? { seatId } : {}) }
  state.lockDirty = true
  state.created.push(dstPath)
}

function copyTreeWithLock(
  state: SeedState,
  srcDir: string,
  dstBoundary: SafeBoundaryFs,
  dstRel: RelativePath | undefined,
  dstDir: string,
  keyRootDir: string,
): void {
  const opened = openRealDirectoryBoundary(srcDir, 'seed source directory')
  if (opened.kind === 'absent' || opened.kind === 'escaped') return
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `cannot open seed source directory ${srcDir}`)
  const listed = opened.value.listEntries()
  if (listed.kind !== 'ok') throw new Error(describeFailure(listed) ?? `cannot list seed source directory ${srcDir}`)
  for (const entry of [...listed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const srcPath = join(srcDir, entry.name)
    const dstPath = join(dstDir, entry.name)
    const childRel = asRelativePath(dstRel === undefined ? entry.name : `${dstRel}/${entry.name}`)
    if (entry.kind === 'symlink') {
      if (state.isPack) {
        const relKey = relative(keyRootDir, srcPath).replaceAll('\\', '/')
        throw new Error(`bootstrapCabinetHome: refused symlink "${relKey}" in blueprint pack`)
      }
      state.skipped.push(dstPath)
      continue
    }
    if (entry.kind === 'other') continue
    if (childRel.kind !== 'ok') throw new Error(childRel.reason)
    if (entry.kind === 'directory') {
      copyTreeWithLock(state, srcPath, dstBoundary, childRel.value, dstPath, keyRootDir)
    } else {
      const relKey = relative(keyRootDir, srcPath).replaceAll('\\', '/')
      assertSeedPathAllowed(relKey, state.isPack, state.declaredSeatIds)
      const srcRel = asRelativePath(entry.name)
      if (srcRel.kind !== 'ok') throw new Error(srcRel.reason)
      const buf = opened.value.readBytes(srcRel.value)
      if (buf.kind !== 'ok') throw new Error(describeFailure(buf) ?? `cannot read seed source ${srcPath}`)
      seedPayloadIfEligible(state, relKey, dstBoundary, childRel.value, dstPath, buf.value, entry.mode)
    }
  }
}

/**
 * Ensure the required cabinet directory layout exists and seed any missing starter files from
 * `showcaseSeedDir` without ever clobbering existing user files or resurrecting deleted seats.
 */
export function bootstrapCabinetHome(options: BootstrapCabinetOptions): BootstrapCabinetResult {
  const dataDir = resolve(options.dataDir)
  const deskDir = resolve(options.deskDir)
  const created: string[] = []
  const skipped: string[] = []

  // Ensure canonical directory skeleton
  for (const dir of [
    dataDir,
    join(dataDir, 'shared'),
    join(dataDir, 'shared', 'confidential'),
    join(dataDir, 'advisors'),
    join(dataDir, 'skills'),
    join(dataDir, 'audit'),
    deskDir,
    join(deskDir, 'deliverables'),
    join(deskDir, 'inbox'),
  ]) {
    const ensured = ensureWorkspaceDirectory(dir)
    if (ensured.kind !== 'ok') throw new Error(describeFailure(ensured) ?? `cannot prepare directory ${dir}`)
  }

  if (ensureDeskBoundaryMarker(deskDir)) {
    created.push(join(deskDir, DESK_BOUNDARY_MARKER))
  } else {
    skipped.push(join(deskDir, DESK_BOUNDARY_MARKER))
  }

  const dataOpened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (dataOpened.kind !== 'ok') throw new Error(describeFailure(dataOpened) ?? `cannot open cabinet data directory ${dataDir}`)
  const dataBoundary = dataOpened.value
  const deskOpened = SafeBoundaryFs.open({ root: deskDir, label: 'desk directory' })
  if (deskOpened.kind !== 'ok') throw new Error(describeFailure(deskOpened) ?? `cannot open desk directory ${deskDir}`)
  const deskBoundary = deskOpened.value

  const seedOpened = options.showcaseSeedDir === undefined
    ? undefined
    : SafeBoundaryFs.open({ root: resolve(options.showcaseSeedDir), label: 'showcase seed directory' })
  if (seedOpened?.kind === 'ok' && options.showcaseSeedDir !== undefined) {
    const seedRoot = resolve(options.showcaseSeedDir)
    const seedFs = seedOpened.value
    const packManifestRel = asRelativePath(PACK_MANIFEST_FILE)
    const hasPackYaml = packManifestRel.kind === 'ok' && seedFs.statEntry(packManifestRel.value).kind === 'ok'
    const compiled = hasPackYaml ? compilePackDirectory(seedRoot) : undefined
    let declaredSeatIds: ReadonlySet<string> | undefined
    if (compiled !== undefined) {
      if (compiled.kind !== 'ok') {
        const detail = compiled.kind === 'corrupt' ? compiled.reason : compiled.kind
        throw new Error(`bootstrapCabinetHome: invalid pack at "${seedRoot}": ${detail}`)
      }
      declaredSeatIds = new Set(compiled.value.pack.seats)
    }
    const manifestRel = asRelativePath(CABINET_MANIFEST_FILE)
    const hasManifest = manifestRel.kind === 'ok' && dataBoundary.statEntry(manifestRel.value).kind === 'ok'
    const existingManifest = hasManifest ? loadCabinetManifest(dataDir) : undefined
    const existingValue = existingManifest === undefined ? undefined : readValueOrUndefined(existingManifest)
    const existingSeatIds = existingValue === undefined
      ? undefined
      : new Set(existingValue.seats.map(s => s.id))
    const packId = compiled?.kind === 'ok' ? compiled.value.pack.id : 'legacy-showcase'
    const { lock, existed: lockExisted, corrupt: lockCorrupt } = loadPackLock(dataDir, packId)
    if (lockCorrupt === true) {
      throw new Error('bootstrapCabinetHome: .pack-lock.json is corrupt; seeding is refused to avoid resurrecting deleted seats (the file was left in place for repair)')
    }
    if (lockExisted && lock.packId !== packId) {
      return {
        createdFiles: created,
        skippedExisting: skipped,
        warning: `bootstrapCabinetHome: cabinet home "${dataDir}" is already initialized for pack "${lock.packId}"; skipped seeding activePack "${packId}" without modifying .pack-lock.json`,
      }
    }
    const state: SeedState = {
      created,
      skipped,
      lock,
      homeAlreadyInitialized: lockExisted || existingSeatIds !== undefined,
      ...(existingSeatIds !== undefined ? { existingSeatIds } : {}),
      lockedSeatIds: new Set(
        Object.keys(lock.entries)
          .map(key => seatIdForRelPath(key))
          .filter((id): id is string => id !== undefined),
      ),
      isPack: compiled?.kind === 'ok',
      declaredSeatIds,
      lockDirty: !lockExisted,
    }

    const seedListed = seedFs.listEntries()
    if (seedListed.kind !== 'ok') throw new Error(describeFailure(seedListed) ?? `cannot list showcase seed directory ${seedRoot}`)
    for (const entry of [...seedListed.value].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (entry.name === 'desk') continue
      const srcPath = join(seedRoot, entry.name)
      const dstPath = join(dataDir, entry.name)
      const dstRel = asRelativePath(entry.name)
      if (dstRel.kind !== 'ok') throw new Error(dstRel.reason)
      if (entry.kind === 'symlink') {
        if (state.isPack) {
          throw new Error(`bootstrapCabinetHome: refused symlink "${entry.name}" in blueprint pack`)
        }
        skipped.push(dstPath)
        continue
      }
      if (entry.kind === 'other') continue
      if (entry.kind === 'directory') {
        copyTreeWithLock(state, srcPath, dataBoundary, dstRel.value, dstPath, seedRoot)
      } else {
        assertSeedPathAllowed(entry.name, state.isPack, state.declaredSeatIds)
        const srcRel = asRelativePath(entry.name)
        if (srcRel.kind !== 'ok') throw new Error(srcRel.reason)
        const buf = seedFs.readBytes(srcRel.value)
        if (buf.kind !== 'ok') throw new Error(describeFailure(buf) ?? `cannot read seed source ${srcPath}`)
        seedPayloadIfEligible(state, entry.name, dataBoundary, dstRel.value, dstPath, buf.value, entry.mode)
      }
    }

    const seedDesk = join(seedRoot, 'desk')
    const seedDeskRel = asRelativePath('desk')
    if (seedDeskRel.kind === 'ok' && seedFs.statEntry(seedDeskRel.value).kind === 'ok') {
      copyTreeWithLock(state, seedDesk, deskBoundary, undefined, deskDir, seedRoot)
    }

    if (compiled?.kind === 'ok') {
      if (manifestRel.kind !== 'ok') throw new Error(manifestRel.reason)
      const manifestYaml = `# Declarative desktop cabinet roster (V2 — compiled from pack; human-editable).\n${stringifyYaml(compiled.value.manifest)}`
      seedPayloadIfEligible(
        state,
        CABINET_MANIFEST_FILE,
        dataBoundary,
        manifestRel.value,
        join(dataDir, CABINET_MANIFEST_FILE),
        Buffer.from(manifestYaml, 'utf8'),
      )

      const routinesRel = ROUTINES_RELATIVE_PATH.replaceAll('\\', '/')
      const routinesPathRel = asRelativePath(routinesRel)
      if (routinesPathRel.kind !== 'ok') throw new Error(routinesPathRel.reason)
      const routinesJson = `${JSON.stringify(compiled.value.routines, null, 2)}\n`
      seedPayloadIfEligible(
        state,
        routinesRel,
        dataBoundary,
        routinesPathRel.value,
        join(dataDir, ROUTINES_RELATIVE_PATH),
        Buffer.from(routinesJson, 'utf8'),
      )
    }

    if (state.lockDirty) {
      const lockRel = asRelativePath(PACK_LOCK_FILE)
      if (lockRel.kind !== 'ok') throw new Error(lockRel.reason)
      const wroteLock = dataBoundary.writeTextSync(lockRel.value, `${JSON.stringify(state.lock, null, 2)}\n`)
      if (wroteLock.kind !== 'ok') throw new Error(describeFailure(wroteLock) ?? 'cannot write .pack-lock.json')
    }
  }

  return { createdFiles: created, skippedExisting: skipped }
}
