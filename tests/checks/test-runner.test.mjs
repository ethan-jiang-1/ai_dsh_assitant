/**
 * Negative-control & subprocess proof tests for `checks/test/lanes.mjs` & `checks/test/run.mjs` (AC-01).
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { testCount, testDirectiveProblems } from '../../checks/test/lanes.mjs'
import { evaluateVitestReport } from '../../checks/test/run.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const tmpBase = join(repoRoot, 'runtime', 'tmp', 'vitest')
const runnerScript = join(repoRoot, 'checks', 'test', 'run.mjs')

const temps = []
function makeWorkspace() {
  mkdirSync(tmpBase, { recursive: true })
  const dir = mkdtempSync(join(tmpBase, 'runner-ac01-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop(), { recursive: true, force: true })
})

describe('Test runner anti-false-green & testCount accuracy (AC-01)', () => {
  it('excludes RegExp.test(, member .test(, comments, and literals from static testCount while counting real tests', () => {
    const fakeOnly = `
      const re = /^hello/;
      if (re.test('hello')) console.log('matched');
      const ok = /world/?.test('world');
      const multiline = /x/
        .test('x');
      const s = "it('fake in string', () => {}) test('also fake')";
      // it('commented out', () => {})
      /* test('block commented', () => {}) */
      function test(x) { return x }
    `
    expect(testCount(fakeOnly)).toBe(0)

    const realSuite = `
      it('first case', () => { expect(/a/.test('a')).toBe(true) })
      test.each([1, 2])('parameterized %s', () => {})
      test.for([3])('for %s', () => {})
      it.skip('skipped does not count as runnable', () => {})
    `
    expect(testCount(realSuite)).toBe(3)
  })

  it('flags .skip/.only/.todo/fit/xit and file-level wide suppressions while ignoring string literals', () => {
    const cleanWithStrings = `
      const msg = "it.skip('inside string', () => {})";
      // @ts-expect-error intentional narrow check
      it('ok', () => { expect(msg).toContain('skip') })
    `
    expect(testDirectiveProblems('tests/checks/ok.test.mjs', cleanWithStrings)).toEqual([])

    const dirty = [
      '// @ts-nocheck',
      '/* eslint-disable */',
      "it.skip('bad skip', () => {})",
      "describe.only('bad only', () => {})",
    ].join('\n')
    const problems = testDirectiveProblems('tests/checks/bad.test.mjs', dirty)
    expect(problems.length).toBe(4)
    expect(problems.some(p => p.includes('.skip()'))).toBe(true)
    expect(problems.some(p => p.includes('.only()'))).toBe(true)
    expect(problems.some(p => p.includes('@ts-nocheck'))).toBe(true)
    expect(problems.some(p => p.includes('eslint/oxlint-disable'))).toBe(true)
  })

  it('rejects 0-executed-test Vitest reports and per-file 0-test suites', () => {
    const emptyEval = evaluateVitestReport(
      { success: true, numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, testResults: [] },
      ['tests/checks/empty.test.mjs'],
      repoRoot,
    )
    expect(emptyEval.ok).toBe(false)
    expect(emptyEval.problems.some(p => p.includes('0 test cases executed'))).toBe(true)

    const skippedOnlyEval = evaluateVitestReport(
      {
        success: true,
        numTotalTests: 1,
        numPassedTests: 0,
        numFailedTests: 0,
        numPendingTests: 1,
        numTodoTests: 0,
        testResults: [{ name: join(repoRoot, 'tests/checks/skip.test.mjs'), assertionResults: [{ status: 'pending', fullName: 's' }] }],
      },
      ['tests/checks/skip.test.mjs'],
      repoRoot,
    )
    expect(skippedOnlyEval.ok).toBe(false)
    expect(skippedOnlyEval.problems.some(p => p.includes('0 test cases executed'))).toBe(true)

    const partialZeroEval = evaluateVitestReport(
      {
        success: true,
        numTotalTests: 1,
        numPassedTests: 1,
        numFailedTests: 0,
        numPendingTests: 0,
        numTodoTests: 0,
        testResults: [
          { name: join(repoRoot, 'tests/checks/a.test.mjs'), assertionResults: [{ status: 'passed', fullName: 'a' }] },
          { name: join(repoRoot, 'tests/checks/b.test.mjs'), assertionResults: [] },
        ],
      },
      ['tests/checks/a.test.mjs', 'tests/checks/b.test.mjs'],
      repoRoot,
    )
    expect(partialZeroEval.ok).toBe(false)
    expect(partialZeroEval.problems.some(p => p.includes('tests/checks/b.test.mjs: 0 test cases executed'))).toBe(true)

    // BUG-264: live lane's allowSkip must NEVER leak to spec/checks/e2e suites in mixed runs.
    const mixedLeakEval = evaluateVitestReport(
      {
        success: true,
        numTotalTests: 1,
        numPassedTests: 0,
        numFailedTests: 0,
        numPendingTests: 1,
        numTodoTests: 0,
        testResults: [
          { name: join(repoRoot, 'tests/live/advisor-smoke.live.e2e.ts'), assertionResults: [{ status: 'pending', fullName: 'live' }] },
          { name: join(repoRoot, 'tests/core/empty.spec.ts'), assertionResults: [] },
        ],
      },
      ['tests/live/advisor-smoke.live.e2e.ts', 'tests/core/empty.spec.ts'],
      repoRoot,
      { allowSkipOnly: false, skipAllowedFiles: new Set(['tests/live/advisor-smoke.live.e2e.ts']) },
    )
    expect(mixedLeakEval.ok).toBe(false)
    expect(mixedLeakEval.problems.some(p => p.includes('tests/core/empty.spec.ts: 0 test cases executed'))).toBe(true)

    const mixedSkipSpecEval = evaluateVitestReport(
      {
        success: true,
        numTotalTests: 2,
        numPassedTests: 1,
        numFailedTests: 0,
        numPendingTests: 2,
        numTodoTests: 0,
        testResults: [
          { name: join(repoRoot, 'tests/live/advisor-smoke.live.e2e.ts'), assertionResults: [{ status: 'pending', fullName: 'live' }] },
          { name: join(repoRoot, 'tests/core/bad.spec.ts'), assertionResults: [{ status: 'passed', fullName: 'ok' }, { status: 'pending', fullName: 'skipped' }] },
        ],
      },
      ['tests/live/advisor-smoke.live.e2e.ts', 'tests/core/bad.spec.ts'],
      repoRoot,
      { allowSkipOnly: false, skipAllowedFiles: new Set(['tests/live/advisor-smoke.live.e2e.ts']) },
    )
    expect(mixedSkipSpecEval.ok).toBe(false)
    expect(mixedSkipSpecEval.problems.some(p => p.includes('tests/core/bad.spec.ts: skipped/todo tests are forbidden'))).toBe(true)
  })

  it('pins explicit process isolation in vitest.config.ts (forks + isolate) instead of a movable default', async () => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const config = readFileSync(fileURLToPath(new URL('../../vitest.config.ts', import.meta.url)), 'utf8')
    // `tests/host/**` rewrites process.env.DSH_HOME and binds ports; a worker-thread default would put
    // suites from different files in the same process and let one leak into another.
    expect(config).toMatch(/\n\s*pool:\s*'forks',/)
    expect(config).toMatch(/\n\s*isolate:\s*true,/)
  })

  it('blocks empty/RegExp.test-only and .skip suites in real subprocess runs, and supports --quiet backpressure', () => {
    // 1. Negative: empty / RegExp.test(-only suite MUST exit non-zero
    const wsEmpty = makeWorkspace()
    mkdirSync(join(wsEmpty, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsEmpty, 'tests', 'checks', 'empty.test.mjs'), "const r = /abc/; if (!r.test('abc')) throw new Error('nope');\n", 'utf8')
    const emptyRes = spawnSync(process.execPath, [runnerScript, '--root', wsEmpty, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(emptyRes.status).not.toBe(0)

    // 2. Negative: .skip suite MUST exit non-zero
    const wsSkip = makeWorkspace()
    mkdirSync(join(wsSkip, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsSkip, 'tests', 'checks', 'skip.test.mjs'), "import { it, expect } from 'vitest'\nit.skip('bypassed', () => { expect(1).toBe(2) })\n", 'utf8')
    const skipRes = spawnSync(process.execPath, [runnerScript, '--root', wsSkip, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(skipRes.status).not.toBe(0)
    expect(`${skipRes.stdout}${skipRes.stderr}`).toContain('.skip()')

    // 3. Positive with --quiet: concise 1-line summary
    const wsOk = makeWorkspace()
    mkdirSync(join(wsOk, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsOk, 'tests', 'checks', 'ok.test.mjs'), "import { it, expect } from 'vitest'\nit('real assertion', () => { expect(2 + 2).toBe(4) })\n", 'utf8')
    const okRes = spawnSync(process.execPath, [runnerScript, '--root', wsOk, '--lane', 'checks', '--quiet'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(okRes.status).toBe(0)
    expect(okRes.stdout.trim()).toMatch(/^✓ test: 1 passed across 1 file\(s\)/)

    // 4. Failure with --quiet: dumps assertion failure details
    const wsFail = makeWorkspace()
    mkdirSync(join(wsFail, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsFail, 'tests', 'checks', 'fail.test.mjs'), "import { it, expect } from 'vitest'\nit('intentional failure', () => { expect(1).toBe(99) })\n", 'utf8')
    const failRes = spawnSync(process.execPath, [runnerScript, '--root', wsFail, '--lane', 'checks', '--quiet'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(failRes.status).not.toBe(0)
    const combinedFail = `${failRes.stdout}${failRes.stderr}`
    expect(combinedFail).toContain('intentional failure')
    expect(combinedFail).toContain('99')
  }, 30_000)
})
