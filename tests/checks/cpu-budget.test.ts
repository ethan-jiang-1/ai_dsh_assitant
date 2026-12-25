/**
 * Tests for shared-host CPU budgets (`checks/test/cpu-budget.ts`), budgeted analyzer wrapper
 * (`checks/verify/run-budgeted.ts`), wiring contracts across heavy runners, and real subprocess
 * priority inheritance / invalid `VITEST_MAX_WORKERS` sanitization.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import ts from 'typescript'
import {
  DEFAULT_PRIORITY_TARGET,
  buildBudgetedToolEnv,
  lowerProcessPriority,
  resolvePriorityTarget,
  toolThreadBudget,
  typecheckWorkerBudget,
  vitestWorkerBudget,
} from '../../checks/test/cpu-budget.ts'
import { buildBudgetedToolInvocation } from '../../checks/verify/run-budgeted.ts'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const tmpBase = join(repoRoot, 'runtime', 'tmp', 'vitest')
const runnerScript = join(repoRoot, 'checks', 'test', 'run.ts')

/** True only for a real CallExpression named `name`; comments and strings do not count (BUG-1072). */
function callsFunction(source: string, name: string): boolean {
  const sf = ts.createSourceFile('wiring.ts', source, ts.ScriptTarget.Latest, true)
  let found = false
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) found = true
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}
const budgetedScript = join(repoRoot, 'checks', 'verify', 'run-budgeted.ts')

const temps: string[] = []
function makeWorkspace(): string {
  mkdirSync(tmpBase, { recursive: true })
  const dir = mkdtempSync(join(tmpBase, 'cpu-budget-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('shared-host CPU budget formulas and overrides', () => {
  it('caps Vitest workers at half the cores with ceiling 2 and validates overrides', () => {
    expect(vitestWorkerBudget({}, 1)).toBe(1)
    expect(vitestWorkerBudget({}, 2)).toBe(1)
    expect(vitestWorkerBudget({}, 4)).toBe(2)
    expect(vitestWorkerBudget({}, 10)).toBe(2)
    expect(vitestWorkerBudget({}, 64)).toBe(2)
    expect(vitestWorkerBudget({}, Number.NaN)).toBe(1)
    expect(vitestWorkerBudget({}, 0)).toBe(1)
    expect(vitestWorkerBudget({}, -4)).toBe(1)

    expect(vitestWorkerBudget({ ASSISTANT_TEST_WORKERS: '5', VITEST_MAX_WORKERS: '3' }, 10)).toBe(5)
    expect(vitestWorkerBudget({ VITEST_MAX_WORKERS: ' 3 ' }, 10)).toBe(3)
    expect(vitestWorkerBudget({ ASSISTANT_TEST_WORKERS: 'lots', VITEST_MAX_WORKERS: '4' }, 10)).toBe(4)

    for (const raw of ['', '0', '-1', '1.5', 'lots', '1e2', '0x2']) {
      expect(vitestWorkerBudget({ ASSISTANT_TEST_WORKERS: raw, VITEST_MAX_WORKERS: raw }, 10)).toBe(2)
    }
  })

  it('caps typecheck concurrency at 2 and tool threads at 4 with precedence and invalid fallback', () => {
    expect(typecheckWorkerBudget({}, 1)).toBe(1)
    expect(typecheckWorkerBudget({}, 2)).toBe(1)
    expect(typecheckWorkerBudget({}, 4)).toBe(2)
    expect(typecheckWorkerBudget({}, 10)).toBe(2)
    expect(typecheckWorkerBudget({}, 64)).toBe(2)
    expect(typecheckWorkerBudget({ ASSISTANT_TYPECHECK_WORKERS: '3', ASSISTANT_TOOL_WORKERS: '4' }, 10)).toBe(3)
    expect(typecheckWorkerBudget({ ASSISTANT_TOOL_WORKERS: '4' }, 10)).toBe(4)
    expect(typecheckWorkerBudget({ ASSISTANT_TYPECHECK_WORKERS: '0', ASSISTANT_TOOL_WORKERS: 'bad' }, 10)).toBe(2)

    expect(toolThreadBudget({}, 1)).toBe(1)
    expect(toolThreadBudget({}, 2)).toBe(1)
    expect(toolThreadBudget({}, 4)).toBe(2)
    expect(toolThreadBudget({}, 6)).toBe(3)
    expect(toolThreadBudget({}, 8)).toBe(4)
    expect(toolThreadBudget({}, 10)).toBe(4)
    expect(toolThreadBudget({}, 64)).toBe(4)
    expect(toolThreadBudget({ ASSISTANT_TOOL_WORKERS: '2' }, 10)).toBe(2)
    for (const raw of ['', '0', '-2', '2.5', 'auto', '1e1', '0x4']) {
      expect(toolThreadBudget({ ASSISTANT_TOOL_WORKERS: raw }, 10)).toBe(4)
    }
  })

  it('defaults GOMAXPROCS and RAYON_NUM_THREADS without overwriting explicit caller values', () => {
    const defaulted = buildBudgetedToolEnv({ PATH: '/bin' }, 3)
    expect(defaulted.GOMAXPROCS).toBe('3')
    expect(defaulted.RAYON_NUM_THREADS).toBe('3')

    const blanked = buildBudgetedToolEnv({ GOMAXPROCS: '  ', RAYON_NUM_THREADS: '' }, 2)
    expect(blanked.GOMAXPROCS).toBe('2')
    expect(blanked.RAYON_NUM_THREADS).toBe('2')

    const preserved = buildBudgetedToolEnv({ GOMAXPROCS: '6', RAYON_NUM_THREADS: '1' }, 4)
    expect(preserved.GOMAXPROCS).toBe('6')
    expect(preserved.RAYON_NUM_THREADS).toBe('1')
  })
})

describe('idempotent process priority yielding', () => {
  it('resolves ASSISTANT_TEST_NICE opt-out, valid integers, and junk fallbacks', () => {
    expect(resolvePriorityTarget({})).toBe(DEFAULT_PRIORITY_TARGET)
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: '0' })).toBeUndefined()
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: 'FALSE' })).toBeUndefined()
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: 'off' })).toBeUndefined()
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: 'no' })).toBeUndefined()
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: '15' })).toBe(15)
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: '1' })).toBe(1)
    expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: '19' })).toBe(19)
    for (const raw of ['20', '-1', 'abc', '10.5']) {
      expect(resolvePriorityTarget({ ASSISTANT_TEST_NICE: raw })).toBe(DEFAULT_PRIORITY_TARGET)
    }
  })

  it('lowers normal priority once, skips already-yielded processes, and fails safe on unsupported errors', () => {
    const applied: number[] = []
    const lowered = lowerProcessPriority({}, {
      getPriority: () => 0,
      setPriority: (priority) => { applied.push(priority) },
    })
    expect(lowered).toEqual({
      applied: true,
      effective: DEFAULT_PRIORITY_TARGET,
      target: DEFAULT_PRIORITY_TARGET,
      reason: 'lowered',
    })
    expect(applied).toEqual([DEFAULT_PRIORITY_TARGET])

    const nestedCalls: number[] = []
    for (const current of [10, 15]) {
      const result = lowerProcessPriority({}, {
        getPriority: () => current,
        setPriority: (priority) => { nestedCalls.push(priority) },
      })
      expect(result).toEqual({
        applied: false,
        effective: current,
        target: DEFAULT_PRIORITY_TARGET,
        reason: 'already-yielded',
      })
    }
    expect(nestedCalls).toEqual([])

    const disabledCalls: number[] = []
    expect(lowerProcessPriority({ ASSISTANT_TEST_NICE: 'off' }, {
      getPriority: () => 0,
      setPriority: (priority) => { disabledCalls.push(priority) },
    })).toEqual({ applied: false, effective: undefined, target: undefined, reason: 'disabled' })
    expect(disabledCalls).toEqual([])

    expect(lowerProcessPriority({}, {
      getPriority: () => 0,
      setPriority: () => { throw new Error('EACCES') },
    })).toEqual({
      applied: false,
      effective: undefined,
      target: DEFAULT_PRIORITY_TARGET,
      reason: 'unsupported',
    })
  })
})

describe('budgeted analyzer wrapper and runner wiring contracts', () => {
  it('prepends thread/worker caps for oxlint and jscpd, respects caller flags, and rejects unknown tools', () => {
    const lintDefault = buildBudgetedToolInvocation('oxlint', ['--', '--type-aware', '.'], {
      repoRoot: '/repo',
      env: {},
      parallelism: 10,
    })
    expect(lintDefault.bin).toBe(join('/repo', 'node_modules', '.bin', 'oxlint'))
    expect(lintDefault.args).toEqual(['--threads=4', '--type-aware', '.'])
    expect(lintDefault.env.GOMAXPROCS).toBe('4')
    expect(lintDefault.env.RAYON_NUM_THREADS).toBe('4')

    const lintCustom = buildBudgetedToolInvocation('oxlint', ['--threads=8', '.'], {
      repoRoot: '/repo',
      env: {},
      parallelism: 10,
    })
    expect(lintCustom.args).toEqual(['--threads=8', '.'])

    const dupDefault = buildBudgetedToolInvocation('jscpd', ['--config', '.jscpd.json'], {
      repoRoot: '/repo',
      env: { ASSISTANT_TOOL_WORKERS: '3' },
      parallelism: 10,
    })
    expect(dupDefault.bin).toBe(join('/repo', 'node_modules', '.bin', 'jscpd'))
    expect(dupDefault.args).toEqual(['--workers', '3', '--config', '.jscpd.json'])
    expect(dupDefault.env.GOMAXPROCS).toBe('3')

    const dupCustom = buildBudgetedToolInvocation('jscpd', ['--workers', '2', '.'], {
      repoRoot: '/repo',
      env: {},
      parallelism: 10,
    })
    expect(dupCustom.args).toEqual(['--workers', '2', '.'])

    expect(() => buildBudgetedToolInvocation('rm', [], { repoRoot: '/repo', env: {}, parallelism: 10 })).toThrow('unsupported tool')
  })

  it('wires worker budgets, env sanitization, and priority yielding into every heavy entry point', () => {
    const vitestConfig = readFileSync(join(repoRoot, 'vitest.config.ts'), 'utf8')
    expect(vitestConfig).toMatch(/\n\s*maxWorkers:\s*vitestWorkerBudget\(\),/)

    const runner = readFileSync(join(repoRoot, 'checks/test/run.ts'), 'utf8')
    const capIndex = runner.indexOf('args.push(`--maxWorkers=${maxWorkers}`)')
    const covIndex = runner.indexOf("if (options.coverage) args.push('--coverage')")
    expect(capIndex).toBeGreaterThanOrEqual(0)
    expect(covIndex).toBeGreaterThan(capIndex)
    expect(runner).toContain("Reflect.deleteProperty(childEnv, 'VITEST_MAX_WORKERS')")
    expect(callsFunction(runner, 'lowerProcessPriority')).toBe(true)

    for (const rel of [
      'checks/verify/typecheck.ts',
      'checks/verify/run.ts',
      'tools/maintenance/probe-gates.ts',
      'checks/eval/run.ts',
      'probes/cdp/webui-frozen-journeys.ts',
      'probes/cdp/webui-ux-walk.ts',
    ]) {
      const source = readFileSync(join(repoRoot, rel), 'utf8')
      expect(callsFunction(source, 'lowerProcessPriority'), `${rel} must call lowerProcessPriority()`).toBe(true)
    }

    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      readonly scripts?: Record<string, string>
    }
    expect(pkg.scripts?.lint).toContain('checks/verify/run-budgeted.ts oxlint')
    expect(pkg.scripts?.['lint:fix']).toContain('checks/verify/run-budgeted.ts oxlint')
    expect(pkg.scripts?.dup).toContain('checks/verify/run-budgeted.ts jscpd')
  })

  it('fails loudly for missing or disallowed tools in run-budgeted.ts', () => {
    const missing = spawnSync(process.execPath, [budgetedScript], { cwd: repoRoot, encoding: 'utf8' })
    expect(missing.status).toBe(2)
    const unknown = spawnSync(process.execPath, [budgetedScript, 'rm'], { cwd: repoRoot, encoding: 'utf8' })
    expect(unknown.status).toBe(2)
  })

  it('sanitizes invalid VITEST_MAX_WORKERS, prints resolved budget, and yields priority inside Vitest fork workers', () => {
    const ws = makeWorkspace()
    mkdirSync(join(ws, 'tests', 'checks'), { recursive: true })
    const assertionLine = process.platform === 'win32'
      ? 'expect(os.availableParallelism()).toBeGreaterThan(0)'
      : 'expect(os.getPriority(0)).toBeGreaterThanOrEqual(10)'
    writeFileSync(
      join(ws, 'tests', 'checks', 'priority.test.ts'),
      [
        "import os from 'node:os'",
        "import { expect, it } from 'vitest'",
        "it('inherits lowered scheduling priority', () => {",
        `  ${assertionLine}`,
        '})',
        '',
      ].join('\n'),
      'utf8',
    )
    const childEnv: NodeJS.ProcessEnv = { ...process.env, VITEST_MAX_WORKERS: 'lots' }
    Reflect.deleteProperty(childEnv, 'ASSISTANT_TEST_WORKERS')
    Reflect.deleteProperty(childEnv, 'ASSISTANT_TEST_NICE')

    const res = spawnSync(process.execPath, [runnerScript, '--root', ws, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: childEnv,
    })
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0)
    const expectedWorkers = vitestWorkerBudget({}, os.availableParallelism())
    expect(res.stdout).toContain(`test: vitest maxWorkers=${expectedWorkers}`)
  }, 60_000)
})
