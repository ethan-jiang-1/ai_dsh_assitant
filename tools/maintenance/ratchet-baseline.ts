/**
 * Shared working-tree source loader for the ratchet baseline generators.
 *
 * Both generators must see exactly the corpus their gate sees, so the walk and the path
 * normalisation live here once rather than in each script.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import {
  validateRatchetBaselineMeta,
  validateRatchetEntryApproval,
  type SourceFileInput,
} from '../../checks/gates/shared.ts'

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readExistingBaseline(baselinePath: string): Record<string, unknown> | undefined {
  if (!existsSync(baselinePath)) return undefined
  try {
    const parsed: unknown = JSON.parse(readFileSync(baselinePath, 'utf8'))
    return isRecord(parsed) ? parsed : undefined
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
  const existing = orderedEntries.length > 0 ? readExistingBaseline(baselinePath) : undefined
  const existingMeta = existing?._meta
  if (orderedEntries.length > 0) {
    const metaProblems = validateRatchetBaselineMeta(options.label, existingMeta)
    if (metaProblems.length > 0) {
      for (const problem of metaProblems) console.error(problem)
      process.exit(1)
    }
  }
  const existingApprovals = isRecord(existing?._approvals) ? existing._approvals : undefined
  const approvals: Record<string, Record<string, unknown>> = {}
  for (const [file, counts] of orderedEntries) {
    const fileApprovals = existingApprovals !== undefined && isRecord(existingApprovals[file])
      ? existingApprovals[file]
      : undefined
    for (const fingerprint of Object.keys(counts)) {
      const approval = fileApprovals?.[fingerprint]
      const approvalProblems = validateRatchetEntryApproval(
        `${options.label}: ${file}:${fingerprint.slice(0, 12)}…`,
        approval,
      )
      if (approvalProblems.length > 0) {
        for (const problem of approvalProblems) console.error(problem)
        console.error(
          'ratchet-baseline: new or unapproved entries cannot be generated into the baseline — '
          + 'migrate the code or add an explicit per-entry { reason, approver, expires } review first',
        )
        process.exit(1)
      }
      const bucket = approvals[file] ?? (approvals[file] = {})
      bucket[fingerprint] = approval
    }
  }
  const ordered: Record<string, unknown> = {
    ...(existingMeta !== undefined ? { _meta: existingMeta } : {}),
    ...(Object.keys(approvals).length > 0 ? { _approvals: approvals } : {}),
    ...Object.fromEntries(orderedEntries),
  }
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
