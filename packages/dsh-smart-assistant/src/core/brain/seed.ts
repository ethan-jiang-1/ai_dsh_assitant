/**
 * Idempotent cabinet home & clean desk bootstrapper.
 *
 * Compiles explicit blueprint packs (`pack.yaml` + `advisors/<id>/seat.yaml`) or copies legacy
 * starter seeds ONLY when the destination does not exist and is not recorded as user-removed in
 * `.pack-lock.json`. Package upgrades NEVER overwrite user edits or resurrect deleted seats.
 *
 * @module src/core/brain/seed
 */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { stringify as stringifyYaml } from 'yaml'
import {
  compilePackDirectory,
  PACK_LOCK_FILE,
  PACK_MANIFEST_FILE,
  sha256Hex,
  type PackLockFile,
} from '../roster/pack.ts'
import { ROUTINES_RELATIVE_PATH } from '../roster/routines.ts'
import { CABINET_MANIFEST_FILE, loadCabinetManifest } from '../roster/store.ts'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { readValueOrUndefined } from '../safety/result.ts'

/** Boundary marker placed in `<deskDir>` so `dsh-agent-instructions` stops here instead of climbing into an ancestor git repo. */
export const DESK_BOUNDARY_MARKER = '.cabinet-desk'

const DESK_MARKER_CONTENT = '# Cabinet clean desk boundary marker (stops ancestor repo AGENTS.md inheritance).\n'

/** Ensure `<deskDir>/.cabinet-desk` exists idempotently without overwriting user edits. */
export function ensureDeskBoundaryMarker(deskDir: string): boolean {
  const canonical = resolve(deskDir)
  mkdirSync(canonical, { recursive: true })
  const markerPath = join(canonical, DESK_BOUNDARY_MARKER)
  if (lstatSync(markerPath, { throwIfNoEntry: false }) !== undefined) return false
  writeFileSync(markerPath, DESK_MARKER_CONTENT, 'utf8')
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
  const lockPath = join(dataDir, PACK_LOCK_FILE)
  if (!existsSync(lockPath)) {
    return { lock: { schemaVersion: 1, packId: defaultPackId, entries: {} }, existed: false }
  }
  try {
    const raw = JSON.parse(readFileSync(lockPath, 'utf8')) as Partial<PackLockFile> | null | undefined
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

interface SeedState {
  readonly created: string[]
  readonly skipped: string[]
  readonly lock: PackLockFile
  readonly homeAlreadyInitialized: boolean
  readonly existingSeatIds?: ReadonlySet<string>
  /** BUG-813: seats the lock has previously seeded (snapshot before this pass mutates the lock). */
  readonly lockedSeatIds: ReadonlySet<string>
  lockDirty: boolean
}

function seedPayloadIfEligible(
  state: SeedState,
  relKey: string,
  dstPath: string,
  content: Buffer,
  writeFn: () => void,
): void {
  const seatId = seatIdForRelPath(relKey)
  const dstExists = lstatSync(dstPath, { throwIfNoEntry: false }) !== undefined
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

  mkdirSync(dirname(dstPath), { recursive: true })
  writeFn()
  state.lock.entries[relKey] = { sha256: srcSha, ...(seatId !== undefined ? { seatId } : {}) }
  state.lockDirty = true
  state.created.push(dstPath)
}

function copyTreeWithLock(state: SeedState, srcDir: string, dstRoot: string, keyRootDir: string): void {
  const srcRootStat = lstatSync(srcDir, { throwIfNoEntry: false })
  if (srcRootStat === undefined || srcRootStat.isSymbolicLink() || !srcRootStat.isDirectory()) return
  for (const name of readdirSync(srcDir).sort()) {
    const srcPath = join(srcDir, name)
    const dstPath = join(dstRoot, name)
    const st = lstatSync(srcPath, { throwIfNoEntry: false })
    if (st === undefined || st.isSymbolicLink()) {
      state.skipped.push(dstPath)
      continue
    }
    if (st.isDirectory()) {
      copyTreeWithLock(state, srcPath, dstPath, keyRootDir)
    } else if (st.isFile()) {
      const relKey = relative(keyRootDir, srcPath).replaceAll('\\', '/')
      const buf = readFileSync(srcPath)
      seedPayloadIfEligible(state, relKey, dstPath, buf, () =>{  copyFileSync(srcPath, dstPath) })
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
    mkdirSync(dir, { recursive: true })
  }

  if (ensureDeskBoundaryMarker(deskDir)) {
    created.push(join(deskDir, DESK_BOUNDARY_MARKER))
  } else {
    skipped.push(join(deskDir, DESK_BOUNDARY_MARKER))
  }

  if (options.showcaseSeedDir !== undefined && existsSync(options.showcaseSeedDir)) {
    const seedRoot = resolve(options.showcaseSeedDir)
    const hasPackYaml = existsSync(join(seedRoot, PACK_MANIFEST_FILE))
    const compiled = hasPackYaml ? compilePackDirectory(seedRoot) : undefined
    if (compiled !== undefined && compiled.kind !== 'ok') {
      const detail = compiled.kind === 'corrupt' ? compiled.reason : compiled.kind
      throw new Error(`bootstrapCabinetHome: invalid pack at "${seedRoot}": ${detail}`)
    }
    const existingManifest = existsSync(join(dataDir, CABINET_MANIFEST_FILE)) ? loadCabinetManifest(dataDir) : undefined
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
      lockDirty: !lockExisted,
    }

    for (const name of readdirSync(seedRoot).sort()) {
      if (name === 'desk') continue
      const srcPath = join(seedRoot, name)
      const dstPath = join(dataDir, name)
      const st = lstatSync(srcPath, { throwIfNoEntry: false })
      if (st === undefined || st.isSymbolicLink()) {
        skipped.push(dstPath)
        continue
      }
      if (st.isDirectory()) {
        copyTreeWithLock(state, srcPath, dstPath, seedRoot)
      } else if (st.isFile()) {
        const relKey = name
        const buf = readFileSync(srcPath)
        seedPayloadIfEligible(state, relKey, dstPath, buf, () =>{  copyFileSync(srcPath, dstPath) })
      }
    }

    const seedDesk = join(seedRoot, 'desk')
    if (existsSync(seedDesk)) {
      copyTreeWithLock(state, seedDesk, deskDir, seedRoot)
    }

    if (compiled?.kind === 'ok') {
      const manifestYaml = `# Declarative desktop cabinet roster (V2 — compiled from pack; human-editable).\n${stringifyYaml(compiled.value.manifest)}`
      seedPayloadIfEligible(
        state,
        CABINET_MANIFEST_FILE,
        join(dataDir, CABINET_MANIFEST_FILE),
        Buffer.from(manifestYaml, 'utf8'),
        () =>{  atomicWriteFileSync(join(dataDir, CABINET_MANIFEST_FILE), manifestYaml) },
      )

      const routinesRel = ROUTINES_RELATIVE_PATH.replaceAll('\\', '/')
      const routinesJson = `${JSON.stringify(compiled.value.routines, null, 2)}\n`
      seedPayloadIfEligible(
        state,
        routinesRel,
        join(dataDir, ROUTINES_RELATIVE_PATH),
        Buffer.from(routinesJson, 'utf8'),
        () =>{  atomicWriteFileSync(join(dataDir, ROUTINES_RELATIVE_PATH), routinesJson) },
      )
    }

    if (state.lockDirty) {
      atomicWriteFileSync(join(dataDir, PACK_LOCK_FILE), `${JSON.stringify(state.lock, null, 2)}\n`)
    }
  }

  return { createdFiles: created, skippedExisting: skipped }
}
