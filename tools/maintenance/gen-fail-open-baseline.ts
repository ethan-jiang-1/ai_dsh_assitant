/**
 * Regenerate `checks/gates/fail-open-collapses.baseline.json` from the working tree.
 *
 * Sites that already carry a valid `fail-open-ok` directive are **not** baselined: they are
 * self-justifying and must stay that way. Only unjustified historical collapses are grandfathered,
 * so the count can only fall.
 *
 * Usage: `node --import tsx/esm tools/maintenance/gen-fail-open-baseline.ts [--check]`
 */
import { join } from 'node:path'
import { collectFailOpenCollapses } from '../../checks/gates/architecture-boundary.ts'
import { emitRatchetBaseline, readPackageSources, repoRoot } from './ratchet-baseline.ts'

const todayFlag = process.argv.indexOf('--today')
const today = todayFlag >= 0 && process.argv[todayFlag + 1] !== undefined
  ? process.argv[todayFlag + 1]!
  : new Date().toISOString().slice(0, 10)

const baseline: Record<string, Record<string, number>> = {}
let sites = 0
let expired = 0
for (const hit of collectFailOpenCollapses(readPackageSources(), today)) {
  if (hit.exemption !== undefined) continue
  // An expired/malformed directive must never be laundered into a permanent baseline allowance
  // (BUG-1064). Refuse to generate until it is renewed or the collapse is removed.
  if (hit.exemptionProblem !== undefined) {
    console.error(`${hit.file}:${hit.line}: ${hit.exemptionProblem}`)
    expired += 1
    continue
  }
  const bucket = baseline[hit.file] ?? {}
  bucket[hit.fingerprint] = (bucket[hit.fingerprint] ?? 0) + 1
  baseline[hit.file] = bucket
  sites += 1
}
if (expired > 0) {
  console.error(`gen-fail-open-baseline: ${expired} expired/malformed fail-open-ok directive(s); renew or remove them before regenerating`)
  process.exit(1)
}

emitRatchetBaseline(join(repoRoot, 'checks', 'gates', 'fail-open-collapses.baseline.json'), baseline, {
  check: process.argv.includes('--check'),
  label: 'fail-open-collapses.baseline.json',
  summary: `${Object.keys(baseline).length} files, ${sites} sites`,
})
