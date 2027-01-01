/**
 * Zero-TypeScript ratchet baseline monotonicity checks shared by Gate 2
 * (`checks/gates/architecture-boundary.ts`), the test runner (`checks/test/lanes.ts`),
 * and the pre-push commit checker (`tools/maintenance/commit-evidence.ts`).
 */
import { guardDirectExecution } from './shared.ts'

/** Canonical repo-relative paths of all monotonic ratchet baselines. */
export const RATCHET_BASELINE_PATHS = [
  'checks/gates/unknown-casts.baseline.json',
  'checks/gates/as-never-casts.baseline.json',
  'checks/gates/deprecated-suppressions.baseline.json',
  'checks/gates/raw-fs-imports.baseline.json',
  'checks/gates/fail-open-collapses.baseline.json',
  'checks/test/asset-discipline.baseline.json',
] as const

// `fail-open-ok.allowlist.json` is seeded once from 55 legacy inline exemptions and is enforced
// by Gate 2's own `ratchetHistory`. It is intentionally added to this commit-evidence list only
// after the seed commit is on origin/master: adding it now would make the pre-push checker treat
// the one-time 0→55 legacy migration as forbidden baseline growth.

export type RatchetBaselinePath = (typeof RATCHET_BASELINE_PATHS)[number]

/** Minimal structural shape shared by `AssetDisciplineBaseline` callers. */
export interface AssetDisciplineGrowthShape {
  readonly roundFiles: readonly string[]
  readonly bugTitledTests: Readonly<Record<string, number>>
}

const ASSET_DISCIPLINE_BASELINE_PATH: RatchetBaselinePath = 'checks/test/asset-discipline.baseline.json'

/** True when `value` is a plain object (or null-prototype object), excluding arrays and null. */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Validate and flatten the numeric part of a fingerprint baseline, failing closed on malformed shapes. */
function parseFingerprintCounts(
  label: string,
  baseline: Readonly<Record<string, unknown>>,
  which: 'previous' | 'current',
): { readonly counts?: Map<string, number>; readonly problems: string[] } {
  const counts = new Map<string, number>()
  const problems: string[] = []
  for (const [file, value] of Object.entries(baseline)) {
    if (file === '_meta' || file === '_approvals') continue
    if (!isPlainRecord(value)) {
      problems.push(`${label}: ${which} baseline entry for "${file}" must be an object mapping fingerprint -> integer count`)
      continue
    }
    for (const [fingerprint, count] of Object.entries(value)) {
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
        problems.push(`${label}: ${which} baseline count for ${file}:${fingerprint} must be a non-negative safe integer`)
        continue
      }
      if (count > 0) counts.set(`${file}:${fingerprint}`, count)
    }
  }
  return problems.length > 0 ? { problems } : { counts, problems }
}

/**
 * Compare a current fingerprint ratchet baseline with its predecessor. The ratchet may only fall:
 * a new fingerprint or a larger count is a governance regression, even when the gate itself
 * would otherwise accept the edited JSON.
 */
export function fingerprintRatchetGrowthProblems(
  label: string,
  previous: Readonly<Record<string, unknown>>,
  current: Readonly<Record<string, unknown>>,
): string[] {
  const before = parseFingerprintCounts(label, previous, 'previous')
  const after = parseFingerprintCounts(label, current, 'current')
  if (before.problems.length > 0 || after.problems.length > 0) {
    return [...before.problems, ...after.problems]
  }
  const problems: string[] = []
  for (const [key, count] of after.counts ?? []) {
    const prior = before.counts?.get(key) ?? 0
    if (count > prior) {
      problems.push(
        `${label}: baseline grew for ${key} (${prior} → ${count}) — the ratchet may only fall; `
        + 'migrate the code or record a reviewed per-entry approval instead of regenerating the baseline',
      )
    }
  }
  return problems
}

/**
 * The asset-discipline baseline is a ratchet too: a commit or working-tree edit that adds a round
 * file or increases a BUG-title allowance must fail even if the gate would otherwise accept the
 * edited JSON.
 */
export function assetDisciplineGrowthProblems(
  previous: AssetDisciplineGrowthShape,
  current: AssetDisciplineGrowthShape,
): string[] {
  const problems: string[] = []
  const previousRound = new Set(previous.roundFiles)
  for (const file of current.roundFiles) {
    if (!previousRound.has(file)) {
      problems.push(
        `asset-discipline baseline grew by adding round file "${file}" — rename it to the domain it guards; `
        + 'do not regenerate the baseline for a new legacy exception',
      )
    }
  }
  for (const [file, count] of Object.entries(current.bugTitledTests)) {
    const prior = previous.bugTitledTests[file] ?? 0
    if (count > prior) {
      problems.push(
        `asset-discipline baseline grew for "${file}" BUG-titled tests (${prior} → ${count}) — `
        + 'name the invariant the test guards and keep the defect id in a comment',
      )
    }
  }
  return problems
}

function parseAssetDisciplineShape(
  path: string,
  raw: Record<string, unknown>,
  which: 'previous' | 'current',
): { readonly shape?: AssetDisciplineGrowthShape; readonly problem?: string } {
  const roundFiles = raw.roundFiles
  const bugTitledTests = raw.bugTitledTests
  if (!Array.isArray(roundFiles) || !roundFiles.every(item => typeof item === 'string')) {
    return { problem: `${path}: ${which} baseline has invalid roundFiles (expected string[])` }
  }
  if (!isPlainRecord(bugTitledTests)) {
    return { problem: `${path}: ${which} baseline has invalid bugTitledTests (expected object)` }
  }
  const parsedBugCounts: Record<string, number> = {}
  for (const [file, count] of Object.entries(bugTitledTests)) {
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      return { problem: `${path}: ${which} baseline has invalid bugTitledTests count for "${file}"` }
    }
    parsedBugCounts[file] = count
  }
  return { shape: { roundFiles, bugTitledTests: parsedBugCounts } }
}

function parseRatchetJson(
  path: string,
  text: string,
  which: 'previous' | 'current',
): { readonly doc?: Record<string, unknown>; readonly problem?: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { problem: `${path}: ${which} baseline is invalid JSON (${detail})` }
  }
  if (!isPlainRecord(parsed)) {
    return { problem: `${path}: ${which} baseline must be a JSON object` }
  }
  return { doc: parsed }
}

/**
 * Verify one ratchet baseline transition from raw git blob texts.
 * Fails closed on deletions, invalid JSON, malformed shapes, or any added/increased allowance.
 */
export function ratchetBaselineGrowthProblems(
  path: string,
  beforeText: string | undefined,
  afterText: string | undefined,
): string[] {
  if (afterText === undefined) {
    return [`${path}: baseline file was deleted — a ratchet baseline may never be deleted`]
  }
  const afterParsed = parseRatchetJson(path, afterText, 'current')
  if (afterParsed.doc === undefined) return [afterParsed.problem ?? `${path}: current baseline is invalid`]

  if (path === ASSET_DISCIPLINE_BASELINE_PATH) {
    const afterShape = parseAssetDisciplineShape(path, afterParsed.doc, 'current')
    if (afterShape.shape === undefined) return [afterShape.problem ?? `${path}: current baseline shape is invalid`]
    if (beforeText === undefined) {
      return assetDisciplineGrowthProblems({ roundFiles: [], bugTitledTests: {} }, afterShape.shape)
    }
    const beforeParsed = parseRatchetJson(path, beforeText, 'previous')
    if (beforeParsed.doc === undefined) return [beforeParsed.problem ?? `${path}: previous baseline is invalid`]
    const beforeShape = parseAssetDisciplineShape(path, beforeParsed.doc, 'previous')
    if (beforeShape.shape === undefined) return [beforeShape.problem ?? `${path}: previous baseline shape is invalid`]
    return assetDisciplineGrowthProblems(beforeShape.shape, afterShape.shape)
  }

  if (beforeText === undefined) {
    return fingerprintRatchetGrowthProblems(path, {}, afterParsed.doc)
  }
  const beforeParsed = parseRatchetJson(path, beforeText, 'previous')
  if (beforeParsed.doc === undefined) return [beforeParsed.problem ?? `${path}: previous baseline is invalid`]
  return fingerprintRatchetGrowthProblems(path, beforeParsed.doc, afterParsed.doc)
}

guardDirectExecution(import.meta.url)
