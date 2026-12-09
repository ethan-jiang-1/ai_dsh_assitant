#!/usr/bin/env node
/**
 * Release artifact freshness (`pnpm dist-freshness`).
 *
 * `pnpm export-dist` records, next to the tarball, the sha256 of every shipped input file
 * (`lib/`, `presets/`, `packs/executive-cabinet/`, `locale/`, patch files, README, package.json)
 * and the tarball digest. A local release tarball is only trustworthy while those inputs still
 * hash to the recorded value and the bytes still match; this check recomputes both and fails
 * loudly. A clean clone / CI has no `_dist` tarball at all, so the check skips with an explicit
 * message instead of pretending green. Commit identity is recorded for humans only — it is not a
 * gate, because committing a file does not change its bytes.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Package-relative inputs that end up inside the tarball (mirrors `package.json.files`). */
const SHIPPED_INPUTS = [
  'lib',
  'presets',
  'packs/executive-cabinet',
  'locale',
  'icon.svg',
  'LICENSE',
  'cordis.patch.yml',
  'headless.patch.yml',
  'README.md',
  'package.json',
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function collectFiles(packageDir: string, rel: string, out: string[]): void {
  const abs = join(packageDir, rel)
  if (!existsSync(abs)) return
  if (statSync(abs).isDirectory()) {
    for (const name of readdirSync(abs).sort()) collectFiles(packageDir, join(rel, name), out)
    return
  }
  if (!rel.endsWith('.map')) out.push(rel)
}

/**
 * Sorted package-relative shipped input paths (sourcemaps excluded, as `package.json.files` does).
 * @param packageDir - absolute path to `packages/dsh-smart-assistant`.
 */
export function shippedInputFiles(packageDir: string): string[] {
  const out: string[] = []
  for (const rel of SHIPPED_INPUTS) collectFiles(packageDir, rel, out)
  return [...new Set(out)].sort()
}

/** Digest of the shipped inputs' paths + bytes; changes whenever the tarball would change. */
export function sourceTreeSha256(packageDir: string): string {
  const hash = createHash('sha256')
  for (const rel of shippedInputFiles(packageDir)) {
    hash.update(rel)
    hash.update('\0')
    hash.update(readFileSync(join(packageDir, rel)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

export interface DistFreshnessInput {
  readonly sourceHash: string
  readonly tarballSha256: string
  readonly sidecarText: string | undefined
}

/**
 * Pure core: compare a tarball build record against the current shipped inputs and bytes.
 * @param input - recomputed source hash, current tarball digest, and the sidecar text if present.
 * @returns Human-readable problems; empty means the artifact is fresh.
 */
export function distFreshnessProblems(input: DistFreshnessInput): string[] {
  const { sourceHash, tarballSha256, sidecarText } = input
  if (sidecarText === undefined) {
    return ['missing build record — this local tarball was not produced by `pnpm export-dist`; re-run `pnpm export-dist`']
  }
  let record: unknown
  try {
    record = JSON.parse(sidecarText)
  } catch {
    return ['build record is not valid JSON — re-run `pnpm export-dist`']
  }
  if (!isRecord(record)) {
    return ['build record is not a JSON object — re-run `pnpm export-dist`']
  }
  const problems: string[] = []
  if (record.sourceHash !== sourceHash) {
    const recorded = typeof record.sourceHash === 'string' ? record.sourceHash.slice(0, 12) : String(record.sourceHash)
    problems.push(`stale build: shipped inputs changed since this tarball was built (record ${recorded} != now ${sourceHash.slice(0, 12)}) — re-run \`pnpm export-dist\``)
  }
  if (record.sha256 !== tarballSha256) {
    problems.push('tarball bytes no longer match the build record (sha256 mismatch) — re-run `pnpm export-dist`')
  }
  return problems
}

function main(): void {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { name: string; version: string }
  const tarballPath = join(repoRoot, '_dist', `${manifest.name}-${manifest.version}.tgz`)

  if (!existsSync(tarballPath)) {
    console.log(`ok   no local ${basename(tarballPath)} — clean clone / CI; run \`pnpm export-dist\` to produce one`)
    return
  }

  const sidecarPath = `${tarballPath}.build.json`
  const problems = distFreshnessProblems({
    sourceHash: sourceTreeSha256(packageDir),
    tarballSha256: createHash('sha256').update(readFileSync(tarballPath)).digest('hex'),
    sidecarText: existsSync(sidecarPath) ? readFileSync(sidecarPath, 'utf8') : undefined,
  })

  if (problems.length > 0) {
    for (const problem of problems) console.error(`FAIL ${problem}`)
    console.error(`\ndist-freshness: ${problems.length} problem(s) for _dist/${basename(tarballPath)}`)
    process.exit(1)
  }
  console.log(`ok   _dist/${basename(tarballPath)} matches the current shipped inputs and its build record`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
