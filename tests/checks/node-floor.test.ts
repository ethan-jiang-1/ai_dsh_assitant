/**
 * "No Node 22 anywhere" as a mechanical fact.
 *
 * The repo dropped Node 22 on 2026-12-12. Four places can declare a Node version — `.nvmrc`, the
 * root `engines.node`, the package `engines.node`, and every workflow's `node-version` — and a
 * stale one is invisible until Gate 6 reports a confusing red on the *running* runtime (or, worse,
 * a green run on an unsupported one). This test reads the declarations themselves.
 *
 * Negative control: the same checker fed `22` in each slot must flag every slot, not just one.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/** The floor the whole repo is built against (`engines.node` in both manifests). */
const FLOOR = { major: 24, minor: 9 } as const

interface Declarations {
  readonly nvmrc: string
  readonly rootEngines: string
  readonly packageEngines: string
  readonly workflows: ReadonlyArray<{ readonly file: string; readonly version: string }>
}

function majorOf(value: string): number {
  return Number(/^\s*v?(\d+)/.exec(value.trim())?.[1])
}

function minOf(range: string): readonly [number, number, number] | undefined {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(range)
  return match === null ? undefined : [Number(match[1]), Number(match[2]), Number(match[3])]
}

function floorProblems(declared: Declarations): string[] {
  const problems: string[] = []

  const nvmMajor = majorOf(declared.nvmrc)
  if (!Number.isFinite(nvmMajor) || nvmMajor !== FLOOR.major) {
    problems.push(`.nvmrc pins Node ${declared.nvmrc.trim() || '(empty)'} — must pin the Node ${FLOOR.major} toolchain`)
  }

  for (const [label, range] of [['root package.json', declared.rootEngines], ['package package.json', declared.packageEngines]] as const) {
    const min = minOf(range)
    if (min === undefined || min[0] < FLOOR.major || (min[0] === FLOOR.major && min[1] < FLOOR.minor)) {
      problems.push(`${label} engines.node "${range}" is below Node >=${FLOOR.major}.${FLOOR.minor}.0`)
    }
  }

  for (const workflow of declared.workflows) {
    const version = Number(/^[^0-9]*(\d+)/.exec(workflow.version.trim())?.[1])
    if (!Number.isFinite(version) || version < FLOOR.major) {
      problems.push(`.github/workflows/${workflow.file}: node-version "${workflow.version}" is below Node ${FLOOR.major}`)
    }
  }

  return problems
}

function readDeclarations(): Declarations {
  const readJson = (path: string): { readonly engines?: { readonly node?: string } } =>
    JSON.parse(readFileSync(join(repoRoot, path), 'utf8')) as { readonly engines?: { readonly node?: string } }
  const workflows = readdirSync(join(repoRoot, '.github/workflows'))
    .filter(name => name.endsWith('.yml') || name.endsWith('.yaml'))
    .flatMap((file) => {
      const text = readFileSync(join(repoRoot, '.github/workflows', file), 'utf8')
      return [...text.matchAll(/node-version:\s*['"]?([^'"\n]+)['"]?/g)].map(match => ({ file, version: match[1] ?? '' }))
    })
  return {
    nvmrc: readFileSync(join(repoRoot, '.nvmrc'), 'utf8'),
    rootEngines: readJson('package.json').engines?.node ?? '',
    packageEngines: readJson('packages/dsh-smart-assistant/package.json').engines?.node ?? '',
    workflows,
  }
}

describe('Node floor declarations', () => {
  it('every declaration pins the Node 24 floor and none falls back to Node 22', () => {
    const declared = readDeclarations()
    expect(declared.workflows.length).toBeGreaterThan(0)
    expect(floorProblems(declared)).toEqual([])
  })

  it('negative control: a Node 22 declaration in any slot is flagged', () => {
    const problems = floorProblems({
      nvmrc: '22',
      rootEngines: '>=22.0.0',
      packageEngines: '>=24.9.0',
      workflows: [{ file: 'ci.yml', version: '22' }],
    })
    expect(problems).toHaveLength(3)
    expect(problems.join('\n')).toContain('.nvmrc')
    expect(problems.join('\n')).toContain('root package.json')
    expect(problems.join('\n')).toContain('ci.yml')
  })
})
