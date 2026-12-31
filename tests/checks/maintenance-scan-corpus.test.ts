/**
 * Gates 9/10 must scan TSX maintenance helpers as well as their TS/JS siblings: the shared corpus
 * is the boundary, so a new .tsx file cannot become an unscanned DSH_HOME or scratch-path bypass.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MAINTENANCE_SOURCE_EXTENSIONS,
  maintenanceSourceFiles,
  read,
} from '../../checks/gates/shared.ts'
import {
  dshHomeInheritanceProblems,
  scratchPathProblems,
} from '../../checks/gates/safety-isolation.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('maintenance source corpus', () => {
  it('includes every JS/TS-family maintenance helper and keeps Gates 9/10 wired to the corpus', () => {
    const root = mkdtempSync(join(tmpdir(), 'maintenance-source-corpus-'))
    roots.push(root)
    mkdirSync(join(root, 'checks'), { recursive: true })
    const helpers = ['helper.tsx', 'helper.mts', 'helper.cts', 'helper.jsx']
    for (const helper of helpers) {
      writeFileSync(
        join(root, 'checks', helper),
        "const home = process.env.DSH_HOME || join(homedir(), '.dsh')\nconst scratch = '/tmp/leak'\n",
        'utf8',
      )
    }

    const files = maintenanceSourceFiles(root)
    for (const extension of ['.tsx', '.mts', '.cts', '.jsx']) {
      expect(MAINTENANCE_SOURCE_EXTENSIONS).toContain(extension)
    }
    expect(files).toEqual(helpers.map(helper => join(root, 'checks', helper)).sort())

    const sources = files.map(file => ({ path: file.slice(root.length + 1), text: read(file) }))
    const homeProblems = dshHomeInheritanceProblems(sources)
    const scratchProblems = scratchPathProblems(sources)
    for (const helper of helpers) {
      expect(homeProblems.some(problem => problem.includes(helper))).toBe(true)
      expect(scratchProblems.some(problem => problem.includes(helper))).toBe(true)
    }

    // The direct predicate tests above would stay green if run.ts reverted to its old inline
    // extension whitelist. Pin the two gate call sites to the shared corpus function.
    const runText = readFileSync(new URL('../../checks/verify/run.ts', import.meta.url), 'utf8')
    expect(runText).toMatch(/dshHomeInheritanceProblems\(\s*readFileObjs\(\s*maintenanceSourceFiles\(repoRoot\)\s*\)\s*\)/)
    expect(runText).toMatch(/scratchPathProblems\(\s*readFileObjs\(\s*maintenanceSourceFiles\(repoRoot\)\s*\)\s*\)/)
  })

  it('typechecks the same maintenance TSX/MTS/CTS files', () => {
    const tsconfig = JSON.parse(
      readFileSync(new URL('../../tsconfig.scripts.json', import.meta.url), 'utf8'),
    ) as { readonly include?: readonly string[] }
    for (const pattern of ['checks/**/*.tsx', 'checks/**/*.mts', 'checks/**/*.cts', 'checks/**/*.jsx']) {
      expect(tsconfig.include).toContain(pattern)
    }
  })
})
