/**
 * Regenerate `checks/gates/raw-fs-imports.baseline.json` from the working tree.
 *
 * The baseline is derived by the *same* collector the gate uses (`collectRawFsImports`), so the
 * two can never disagree about what a fingerprint means. Run it after migrating a module onto
 * `SafeBoundaryFs` / `host-fs-gateway.ts` to prune the retired entry; a stale entry makes the gate
 * fail just as loudly as a new offender does.
 *
 * Usage: `node --import tsx/esm tools/maintenance/gen-raw-fs-baseline.ts [--check]`
 * `--check` reports drift and exits 1 without writing.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { collectRawFsImports } from '../../checks/gates/architecture-boundary.ts'
import type { SourceFileInput } from '../../checks/gates/shared.ts'

const repoRoot = resolve(import.meta.dirname, '..', '..')
const baselinePath = join(repoRoot, 'checks', 'gates', 'raw-fs-imports.baseline.json')
const srcRoot = join(repoRoot, 'packages', 'dsh-smart-assistant', 'src')

function walk(directory: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(directory)) {
    const full = join(directory, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(full)
  }
  return out.sort()
}

const sources: SourceFileInput[] = walk(srcRoot).map(full => ({
  path: relative(repoRoot, full).split('\\').join('/'),
  text: readFileSync(full, 'utf8'),
}))

const baseline: Record<string, Record<string, number>> = {}
for (const hit of collectRawFsImports(sources)) {
  baseline[hit.file] = { [hit.fingerprint]: 1 }
}
const ordered = Object.fromEntries(Object.entries(baseline).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
const next = `${JSON.stringify(ordered, null, 2)}\n`

if (process.argv.includes('--check')) {
  const current = readFileSync(baselinePath, 'utf8')
  if (current === next) {
    console.log(`raw-fs-imports.baseline.json is current (${Object.keys(ordered).length} entries)`)
  } else {
    console.error('raw-fs-imports.baseline.json is stale — regenerate it with tools/maintenance/gen-raw-fs-baseline.ts')
    process.exit(1)
  }
} else {
  writeFileSync(baselinePath, next)
  console.log(`wrote raw-fs-imports.baseline.json (${Object.keys(ordered).length} entries)`)
}
