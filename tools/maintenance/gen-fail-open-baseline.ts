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

const baseline: Record<string, Record<string, number>> = {}
let sites = 0
for (const hit of collectFailOpenCollapses(readPackageSources(), new Date().toISOString().slice(0, 10))) {
  if (hit.exemption !== undefined) continue
  const bucket = baseline[hit.file] ?? {}
  bucket[hit.fingerprint] = (bucket[hit.fingerprint] ?? 0) + 1
  baseline[hit.file] = bucket
  sites += 1
}

emitRatchetBaseline(join(repoRoot, 'checks', 'gates', 'fail-open-collapses.baseline.json'), baseline, {
  check: process.argv.includes('--check'),
  label: 'fail-open-collapses.baseline.json',
  summary: `${Object.keys(baseline).length} files, ${sites} sites`,
})
