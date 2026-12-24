/**
 * Regenerate `checks/test/asset-discipline.baseline.json` from the working tree.
 *
 * Usage: `node --import tsx/esm tools/maintenance/gen-asset-discipline-baseline.ts [--check]`
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { validateRatchetBaselineMeta } from '../../checks/gates/shared.ts'
import { bugAnchoredTitleCount, isSuiteFile } from '../../checks/test/lanes.ts'

const repoRoot = resolve(import.meta.dirname, '..', '..')
const baselinePath = join(repoRoot, 'checks', 'test', 'asset-discipline.baseline.json')

const ROUND_NAMED = /(?:^|\/)round\d+-[^/]*\.(?:spec|test)\.tsx?$/u

function walkTests(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (dir === join(repoRoot, 'tests') && (entry.name === 'fixtures' || entry.name === 'helpers')) continue
      walkTests(full, out)
    } else if (isSuiteFile(entry.name)) {
      out.push(relative(repoRoot, full).split('\\').join('/'))
    }
  }
}

const files: string[] = []
walkTests(join(repoRoot, 'tests'), files)
files.sort()

const roundFiles: string[] = []
const bugTitledTests: Record<string, number> = {}
for (const rel of files) {
  if (ROUND_NAMED.test(rel)) roundFiles.push(rel)
  const titled = bugAnchoredTitleCount(readFileSync(join(repoRoot, rel), 'utf8'), rel)
  if (titled > 0) bugTitledTests[rel] = titled
}

const hasDebt = roundFiles.length > 0 || Object.keys(bugTitledTests).length > 0
let existingMeta: unknown
if (hasDebt && existsSync(baselinePath)) {
  try {
    existingMeta = (JSON.parse(readFileSync(baselinePath, 'utf8')) as { readonly _meta?: unknown })._meta
  } catch {
    existingMeta = undefined
  }
}
if (hasDebt) {
  const metaProblems = validateRatchetBaselineMeta('asset-discipline.baseline.json', existingMeta)
  if (metaProblems.length > 0) {
    for (const problem of metaProblems) console.error(problem)
    process.exit(1)
  }
}
const payload = existingMeta !== undefined
  ? { _meta: existingMeta, roundFiles, bugTitledTests }
  : { roundFiles, bugTitledTests }
const next = `${JSON.stringify(payload, null, 2)}\n`
const summary = `${roundFiles.length} round-named files, ${Object.keys(bugTitledTests).length} files with ${Object.values(bugTitledTests).reduce((a, b) => a + b, 0)} BUG-titled tests`

if (process.argv.includes('--check')) {
  if (readFileSync(baselinePath, 'utf8') === next) {
    console.log(`asset-discipline.baseline.json is current (${summary})`)
  } else {
    console.error('asset-discipline.baseline.json is stale — regenerate it with tools/maintenance/gen-asset-discipline-baseline.ts')
    process.exit(1)
  }
} else {
  writeFileSync(baselinePath, next)
  console.log(`wrote asset-discipline.baseline.json (${summary})`)
}
