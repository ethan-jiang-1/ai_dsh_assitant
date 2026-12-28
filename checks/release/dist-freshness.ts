#!/usr/bin/env node
/**
 * Release artifact freshness (`pnpm dist-freshness`).
 *
 * `pnpm export-dist` records, next to the tarball, the sha256 of every shipped input file
 * (`lib/`, `presets/`, `packs/`, `schema/`, `locale/`, patch files, README, package.json)
 * and the tarball digest. A local release tarball is only trustworthy while those inputs still
 * hash to the recorded value and the bytes still match; this check recomputes both and fails
 * loudly. A clean clone / CI has no `_dist` tarball at all, so the check skips with an explicit
 * message instead of pretending green. Commit identity is recorded for humans only — it is not a
 * gate, because committing a file does not change its bytes.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Package-relative inputs that end up inside the tarball (mirrors `package.json.files`). */
const SHIPPED_INPUTS = [
  'lib',
  'presets',
  'packs',
  'schema',
  'locale',
  'icon.svg',
  'LICENSE',
  'patches',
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

/** Generated install manual path inside `_dist/` (gitignored; produced on demand by `pnpm export-dist`). */
export const RELEASE_MANUAL_PATH = '_dist/安装手册.md'

/** The commit a release manual records, or `undefined` when the row is missing or malformed. */
export function recordedReleaseCommit(manualText: string): string | undefined {
  return /^\|\s*源码 commit\s*\|\s*`([0-9a-f]{7,40})`\s*\|/m.exec(manualText)?.[1]
}

/**
 * Release-time provenance check for an exported install manual.
 * Kept out of daily `pnpm verify` so ordinary development commits do not trigger `chore(dist)`
 * churn; callers performing release verification can invoke it alongside `distFreshnessProblems`.
 *
 * @param input.manualText - exported manual contents, or `undefined` when absent
 * @param input.headSha - current HEAD SHA
 * @param input.isAncestor - whether a commit is an ancestor of HEAD
 * @param input.changedSince - tracked paths under `packages/dsh-smart-assistant/` changed since a commit
 */
export function releaseManualProvenanceProblems(input: {
  manualText: string | undefined
  headSha: string
  isAncestor: (sha: string) => boolean
  changedSince: (sha: string) => readonly string[]
}): string[] {
  const { manualText, headSha, isAncestor, changedSince } = input
  if (manualText === undefined) return []
  const where = RELEASE_MANUAL_PATH
  const problems: string[] = []
  const sha = recordedReleaseCommit(manualText)
  if (sha === undefined) {
    problems.push(`${where}: missing the \`源码 commit\` row (a 7–40 char lowercase hex sha) — regenerate with \`pnpm export-dist\` so the manual names the build it describes.`)
    return problems
  }
  if (/^\|\s*构建工作树\s*\|\s*dirty/m.test(manualText)) {
    problems.push(`${where}: records \`构建工作树: dirty\` — a dirty build cannot be reproduced from the recorded commit. Re-run \`pnpm export-dist\` on a clean tree before committing this file.`)
  }
  if (!isAncestor(sha)) {
    problems.push(`${where}: recorded commit ${sha.slice(0, 12)} is not an ancestor of HEAD ${headSha.slice(0, 12)} — the tarball it describes cannot be rebuilt from this history. Regenerate with \`pnpm export-dist\`.`)
    return problems
  }
  const changed = changedSince(sha)
  if (changed.length > 0) {
    const shown = changed.slice(0, 3).join(', ')
    const more = changed.length > 3 ? `, +${changed.length - 3} more` : ''
    problems.push(`${where}: \`packages/dsh-smart-assistant/\` changed since the recorded build (${changed.length} file(s): ${shown}${more}) — run \`pnpm export-dist\` on a clean tree so the manual, the sha256 and the tarball describe HEAD.`)
  }
  return problems
}

function main(): void {
  const checkManual = process.argv.includes('--check-manual')
  const rootFlagIndex = process.argv.indexOf('--root')
  let repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  if (rootFlagIndex >= 0) {
    const customRoot = process.argv[rootFlagIndex + 1]
    if (customRoot === undefined || customRoot.startsWith('--')) {
      console.error('dist-freshness: --root requires a directory path')
      process.exit(2)
    }
    repoRoot = resolve(customRoot)
  }
  const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as { name: string; version: string }
  const tarballPath = join(repoRoot, '_dist', `${manifest.name}-${manifest.version}.tgz`)
  const problems: string[] = []

  if (!existsSync(tarballPath)) {
    if (!checkManual) {
      console.log(`ok   no local ${basename(tarballPath)} — clean clone / CI; run \`pnpm export-dist\` to produce one`)
      return
    }
  } else {
    const sidecarPath = `${tarballPath}.build.json`
    problems.push(...distFreshnessProblems({
      sourceHash: sourceTreeSha256(packageDir),
      tarballSha256: createHash('sha256').update(readFileSync(tarballPath)).digest('hex'),
      sidecarText: existsSync(sidecarPath) ? readFileSync(sidecarPath, 'utf8') : undefined,
    }))
  }

  if (checkManual) {
    const manualPath = join(repoRoot, RELEASE_MANUAL_PATH)
    if (!existsSync(manualPath)) {
      problems.push(`${RELEASE_MANUAL_PATH}: missing — run \`pnpm export-dist\` before running --check-manual`)
    } else {
      problems.push(...releaseManualProvenanceProblems({
        manualText: readFileSync(manualPath, 'utf8'),
        headSha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim(),
        isAncestor: sha => spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: repoRoot }).status === 0,
        changedSince: (sha) => {
          const diff = spawnSync('git', ['diff', '-z', '--name-only', `${sha}..HEAD`, '--', 'packages/dsh-smart-assistant'], { cwd: repoRoot, encoding: 'utf8' })
          if (diff.status !== 0) return ['<git diff failed>']
          return (diff.stdout ?? '').split('\0').filter(Boolean)
        },
      }))
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) console.error(`FAIL ${problem}`)
    console.error(`\ndist-freshness: ${problems.length} problem(s) for _dist/${basename(tarballPath)}`)
    process.exit(1)
  }
  console.log(`ok   _dist/${basename(tarballPath)} matches the current shipped inputs and its build record${checkManual ? ' (+ install manual provenance)' : ''}`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
