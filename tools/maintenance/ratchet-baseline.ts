/**
 * Shared working-tree source loader for the ratchet baseline generators.
 *
 * Both generators must see exactly the corpus their gate sees, so the walk and the path
 * normalisation live here once rather than in each script.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { validateRatchetBaselineMeta, type SourceFileInput } from '../../checks/gates/shared.ts'

/** Absolute path of the repository root, derived from this module's own location. */
export const repoRoot = resolve(import.meta.dirname, '..', '..')

/** The tree every ratchet gate scans: the shipped package's TypeScript sources. */
export const packageSrcRoot = join(repoRoot, 'packages', 'dsh-smart-assistant', 'src')

function walkSources(directory: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(directory)) {
    const full = join(directory, name)
    if (statSync(full).isDirectory()) out.push(...walkSources(full))
    else if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(full)
  }
  return out.sort()
}

/** Every `.ts` / `.tsx` under `packages/dsh-smart-assistant/src`, repo-relative and POSIX-normalised. */
export function readPackageSources(): SourceFileInput[] {
  return walkSources(packageSrcRoot).map(full => ({
    path: relative(repoRoot, full).split('\\').join('/'),
    text: readFileSync(full, 'utf8'),
  }))
}

function readExistingMeta(baselinePath: string): unknown {
  if (!existsSync(baselinePath)) return undefined
  try {
    const parsed = JSON.parse(readFileSync(baselinePath, 'utf8')) as { readonly _meta?: unknown }
    return parsed._meta
  } catch {
    return undefined
  }
}

/** Write a `file → { fingerprint: count }` baseline with stable key order (preserving & validating `_meta`), or verify it is current. */
export function emitRatchetBaseline(
  baselinePath: string,
  baseline: Record<string, Record<string, number>>,
  options: { readonly check: boolean; readonly label: string; readonly summary: string },
): void {
  const orderedEntries = Object.entries(baseline).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const existingMeta = orderedEntries.length > 0 ? readExistingMeta(baselinePath) : undefined
  if (orderedEntries.length > 0) {
    const metaProblems = validateRatchetBaselineMeta(options.label, existingMeta)
    if (metaProblems.length > 0) {
      for (const problem of metaProblems) console.error(problem)
      process.exit(1)
    }
  }
  const ordered: Record<string, unknown> = existingMeta !== undefined
    ? { _meta: existingMeta, ...Object.fromEntries(orderedEntries) }
    : Object.fromEntries(orderedEntries)
  const next = `${JSON.stringify(ordered, null, 2)}\n`
  if (!options.check) {
    writeFileSync(baselinePath, next)
    console.log(`wrote ${options.label} (${options.summary})`)
    return
  }
  if (readFileSync(baselinePath, 'utf8') === next) {
    console.log(`${options.label} is current (${options.summary})`)
    return
  }
  console.error(`${options.label} is stale — regenerate it with the matching tools/maintenance/gen-*-baseline.ts`)
  process.exit(1)
}
