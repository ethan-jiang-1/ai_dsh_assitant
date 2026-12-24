#!/usr/bin/env node
/**
 * First-run clone readiness (`pnpm ready`).
 *
 * Why this exists: a fresh checkout fails later as `TS2307` or a crashing suite when
 * `vendor/dsh` artifacts or `packages/dsh-smart-assistant/lib/` are missing. `pnpm diagnose`
 * inspects a running session, not the clone. `pnpm doctor` is a pnpm built-in verb and
 * cannot be a script name.
 *
 * Read-only. Never writes `vendor/dsh`, never touches `~/.dsh`.
 *
 * Usage: node tools/dev/ready.ts
 * Exit 0 = vendor artifacts and built lib outputs are present; 1 = at least one gap.
 */
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ENVIRONMENT_GAP_NOTICE,
  hostLibc,
  scanVendorArtifacts,
} from '../../checks/release/vendor-artifacts.ts'

export const BUILT_LIB_REL_PATHS = [
  'packages/dsh-smart-assistant/lib/index.js',
  'packages/dsh-smart-assistant/lib/index.d.ts',
  'packages/dsh-smart-assistant/lib/roster.js',
  'packages/dsh-smart-assistant/lib/roster.d.ts',
  'packages/dsh-smart-assistant/lib/client/index.js',
] as const

const DEFAULT_REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))

const currentHost = (): { readonly platform: string; readonly arch: string; readonly libc: string | undefined } => ({
  platform: process.platform,
  arch: process.arch,
  libc: hostLibc(process.platform),
})

/** Missing built outputs of this package; empty means `pnpm build` has produced the consumed artifacts. */
export function builtLibProblems(
  repoRoot: string,
  pathExists: (path: string) => boolean = existsSync,
): string[] {
  return BUILT_LIB_REL_PATHS
    .filter(rel => !pathExists(join(repoRoot, rel)))
    .map(rel => `missing built artifact ${rel} — run \`pnpm build\``)
}

/** Vendor scan problems and missing built-lib problems, kept separate so the CLI can name the next command. */
export interface CloneReadyReport {
  readonly vendor: readonly string[]
  readonly lib: readonly string[]
}

/** Vendor + built-lib gaps for one repo root. Empty arrays mean the clone is ready to typecheck. */
export function cloneReadyReport(
  repoRoot: string,
  host: { readonly platform: string; readonly arch: string; readonly libc: string | undefined } = currentHost(),
  pathExists: (path: string) => boolean = existsSync,
): CloneReadyReport {
  const vendor = scanVendorArtifacts(join(repoRoot, 'vendor', 'dsh'), host)
  return { vendor: vendor.problems, lib: builtLibProblems(repoRoot, pathExists) }
}

/** Flattened vendor + built-lib gaps for one repo root. */
export function cloneReadyProblems(
  repoRoot: string,
  host: { readonly platform: string; readonly arch: string; readonly libc: string | undefined } = currentHost(),
  pathExists: (path: string) => boolean = existsSync,
): string[] {
  const report = cloneReadyReport(repoRoot, host, pathExists)
  return [...report.vendor, ...report.lib]
}

function main(): void {
  const report = cloneReadyReport(DEFAULT_REPO_ROOT)
  const problems = [...report.vendor, ...report.lib]
  if (problems.length === 0) {
    console.log('ready: vendor artifacts and packages/dsh-smart-assistant/lib/ are present')
    return
  }
  const previewLimit = 10
  for (const problem of problems.slice(0, previewLimit)) {
    console.error(`FAIL ${problem}`)
  }
  if (problems.length > previewLimit) {
    console.error(`... and ${problems.length - previewLimit} more`)
  }
  if (report.vendor.length > 0) {
    console.error(`\n${ENVIRONMENT_GAP_NOTICE}`)
    console.error('ready: run `bash tools/dev/prepare.sh` once after `pnpm install`, then retry.')
  }
  if (report.lib.length > 0) {
    console.error('ready: run `pnpm build` once on a clean clone, then retry.')
  }
  process.exit(1)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
