/**
 * Regenerate `checks/gates/raw-fs-imports.baseline.json` from the working tree.
 *
 * The baseline is derived by the *same* collector the gate uses (`collectRawFsImports`), so the
 * two can never disagree about what a fingerprint means. Run it after migrating a module onto
 * `SafeBoundaryFs` / `host-fs-gateway.ts` to prune the retired entry; a stale entry makes the gate
 * fail just as loudly as a new offender does.
 *
 * Usage: `node --import tsx/esm tools/maintenance/gen-raw-fs-baseline.ts [--check]`
 */
import { join } from 'node:path'
import { collectRawFsImports } from '../../checks/gates/architecture-boundary.ts'
import { emitRatchetBaseline, readPackageSources, repoRoot } from './ratchet-baseline.ts'

const baseline: Record<string, Record<string, number>> = {}
for (const hit of collectRawFsImports(readPackageSources())) {
  baseline[hit.file] = { [hit.fingerprint]: 1 }
}

emitRatchetBaseline(join(repoRoot, 'checks', 'gates', 'raw-fs-imports.baseline.json'), baseline, {
  check: process.argv.includes('--check'),
  label: 'raw-fs-imports.baseline.json',
  summary: `${Object.keys(baseline).length} entries`,
})
