/**
 * Monotonic allowlist for legacy inline `fail-open-ok` exemptions.
 *
 * The AST collector and the main fail-open gate stay in the frozen Gate 2 file. This module only
 * consumes the already-collected exemptions against `checks/gates/fail-open-ok.allowlist.json`,
 * keeping the frozen file's line ceiling intact.
 */
import {
  collectFailOpenCollapses,
  parseFingerprintBaseline,
  type FingerprintRatchetBaseline,
} from './architecture-boundary.ts'
import type { SourceFileInput } from './shared.ts'

export function failOpenExemptionAllowlistProblems(input: {
  readonly sources: readonly SourceFileInput[]
  readonly allowlist: FingerprintRatchetBaseline
  readonly today: string
  readonly requireMeta?: boolean
  readonly requireEntryMeta?: boolean
}): string[] {
  const problems: string[] = []
  const remaining = parseFingerprintBaseline('fail-open-ok.allowlist.json', {
    baseline: input.allowlist,
    ...(input.requireMeta !== undefined ? { requireMeta: input.requireMeta } : {}),
    ...(input.requireEntryMeta !== undefined ? { requireEntryMeta: input.requireEntryMeta } : {}),
    today: input.today,
  }, problems)
  if (remaining === undefined) return problems

  for (const hit of collectFailOpenCollapses(input.sources, input.today)) {
    if (hit.exemption === undefined || hit.inDurableWriteFunction === true) continue
    const counts = remaining[hit.file]
    const allowance = counts?.[hit.fingerprint] ?? 0
    if (counts !== undefined && allowance > 0) {
      counts[hit.fingerprint] = allowance - 1
    } else {
      problems.push(
        `${hit.file}:${hit.line}: inline \`fail-open-ok\` is not in checks/gates/fail-open-ok.allowlist.json `
        + `(${hit.fingerprint}) — new inline exemptions are forbidden; fix the read path or replace the directive with a reviewed allowlist entry`,
      )
    }
  }

  for (const [file, counts] of Object.entries(remaining)) {
    for (const [fingerprint, left] of Object.entries(counts)) {
      if (left > 0) {
        problems.push(
          `${file} (${fingerprint}): retired fail-open-ok exemption still in checks/gates/fail-open-ok.allowlist.json `
          + `(count ${left}) — prune stale entry`,
        )
      }
    }
  }
  return problems
}
