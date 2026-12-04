/**
 * Idempotent cabinet home & clean desk bootstrapper.
 *
 * Copies starter templates from `showcaseSeedDir` ONLY when the destination file does not exist.
 * Package upgrades NEVER overwrite user-edited manifests, personas, memories, or desk files.
 *
 * @module cabinet-core/brain/seed
 */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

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
  /** Optional directory containing default showcase seed files (`seeds/default-showcase`). */
  readonly showcaseSeedDir?: string
}

export interface BootstrapCabinetResult {
  readonly createdFiles: readonly string[]
  readonly skippedExisting: readonly string[]
}

function copyMissingFile(srcPath: string, dstPath: string, created: string[], skipped: string[]): void {
  const dstStat = lstatSync(dstPath, { throwIfNoEntry: false })
  if (dstStat !== undefined) {
    skipped.push(dstPath)
  } else {
    copyFileSync(srcPath, dstPath)
    created.push(dstPath)
  }
}

function copyMissingTree(srcDir: string, dstDir: string, created: string[], skipped: string[]): void {
  const srcRootStat = lstatSync(srcDir, { throwIfNoEntry: false })
  if (srcRootStat === undefined || srcRootStat.isSymbolicLink() || !srcRootStat.isDirectory()) return
  mkdirSync(dstDir, { recursive: true })
  for (const name of readdirSync(srcDir).sort()) {
    const srcPath = join(srcDir, name)
    const dstPath = join(dstDir, name)
    const st = lstatSync(srcPath, { throwIfNoEntry: false })
    if (st === undefined || st.isSymbolicLink()) {
      skipped.push(dstPath)
      continue
    }
    if (st.isDirectory()) {
      copyMissingTree(srcPath, dstPath, created, skipped)
    } else if (st.isFile()) {
      copyMissingFile(srcPath, dstPath, created, skipped)
    }
  }
}

/**
 * Ensure the required cabinet directory layout exists and seed any missing starter files from
 * `showcaseSeedDir` without ever clobbering existing user files.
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
    // Copy non-desk seed entries directly into dataDir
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
        copyMissingTree(srcPath, dstPath, created, skipped)
      } else if (st.isFile()) {
        copyMissingFile(srcPath, dstPath, created, skipped)
      }
    }
    // Copy desk seed entries into the configured deskDir (may differ from dataDir/desk!)
    const seedDesk = join(seedRoot, 'desk')
    if (existsSync(seedDesk)) {
      copyMissingTree(seedDesk, deskDir, created, skipped)
    }
  }

  return { createdFiles: created, skippedExisting: skipped }
}
