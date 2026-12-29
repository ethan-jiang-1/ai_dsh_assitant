/**
 * Negative-control & subprocess proof tests for `checks/test/lanes.ts` & `checks/test/run.ts` (AC-01).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { installDefectConsoleGuard, takeDefectConsoleHits } from '../../checks/test/preload.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assignLane,
  assetDisciplineGrowthProblems,
  assetDisciplineProblems,
  isDefaultRepoRoot,
  missingAssetDisciplineBaselineProblems,
  misdeclaration,
  testCount,
  testDirectiveProblems,
} from '../../checks/test/lanes.ts'
import {
  builtPackageStalenessProblems,
  evaluateVitestReport,
  formatWorkerCrashDiagnostic,
  persistFailureReport,
  slowestVitestFiles,
  snapshotRefreshEnvProblems,
  summarizeRepeatOutcomes,
} from '../../checks/test/run.ts'
import { clearAmbientProxyEnv, installOfficialListingGuard, OFFICIAL_MODEL_LISTING_URL } from '../../checks/test/preload.ts'
import { currentVendorIdentity, writeVendorStamp } from '../../tools/dev/vendor-stamp.ts'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const tmpBase = join(repoRoot, 'runtime', 'tmp', 'vitest')
const runnerScript = join(repoRoot, 'checks', 'test', 'run.ts')

const temps: string[] = []
function makeWorkspace(): string {
  mkdirSync(tmpBase, { recursive: true })
  const dir = mkdtempSync(join(tmpBase, 'runner-ac01-'))
  temps.push(dir)
  return dir
}

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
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

  it('rejects transitional .test.mjs / .spec.mjs / .e2e.mjs suffixes in lane grammar (negative control)', () => {
    expect(misdeclaration('tests/checks/legacy.test.mjs', "it('x', () => {})")).toContain('.test.ts')
    const wsLegacy = makeWorkspace()
    mkdirSync(join(wsLegacy, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsLegacy, 'tests', 'checks', 'legacy.test.mjs'), "import { it, expect } from 'vitest'\nit('x', () => { expect(1).toBe(1) })\n", 'utf8')
    const res = spawnSync(process.execPath, [runnerScript, '--root', wsLegacy, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(res.status).not.toBe(0)
  })

  it('flags .skip/.only/.todo/fit/xit and file-level wide suppressions while ignoring string literals', () => {
    const cleanWithStrings = `
      const msg = "it.skip('inside string', () => {})";
      // @ts-expect-error intentional narrow check
      it('ok', () => { expect(msg).toContain('skip') })
    `
    expect(testDirectiveProblems('tests/checks/ok.test.ts', cleanWithStrings)).toEqual([])

    const dirty = [
      '// @ts-nocheck',
      '/* eslint-disable */',
      "it.skip('bad skip', () => {})",
      "describe.only('bad only', () => {})",
    ].join('\n')
    const problems = testDirectiveProblems('tests/checks/bad.test.ts', dirty)
    expect(problems.length).toBe(4)
    expect(problems.some(p => p.includes('.skip()'))).toBe(true)
    expect(problems.some(p => p.includes('.only()'))).toBe(true)
    expect(problems.some(p => p.includes('@ts-nocheck'))).toBe(true)
    expect(problems.some(p => p.includes('eslint/oxlint-disable'))).toBe(true)

    // Forbids test-level retry / vi.retryTimes() while allowing retry: 0 and string literals
    const retryClean = "it('ok', { retry: 0 }, () => { const s = 'vi.retryTimes(2)' })"
    expect(testDirectiveProblems('tests/checks/retry-ok.test.ts', retryClean)).toEqual([])
    const retryDirty = [
      'vi.retryTimes(2)',
      "it('flaky', { retry: 2 }, () => {})",
    ].join('\n')
    const retryProblems = testDirectiveProblems('tests/checks/retry-bad.test.ts', retryDirty)
    expect(retryProblems).toHaveLength(2)
    expect(retryProblems.some(p => p.includes('vi.retryTimes'))).toBe(true)
    expect(retryProblems.some(p => p.includes('test-level retry (2)'))).toBe(true)

    // Chainable TestAPI forms put the options object after the title; they must still be caught.
    const chainedRetry = "it.each([1])('flaky %i', { retry: 2 }, () => {})"
    expect(testDirectiveProblems('tests/checks/retry-each.test.ts', chainedRetry)).toHaveLength(1)
    const concurrentRetry = "test.concurrent('flaky', { retries: 3 }, async () => {})"
    expect(testDirectiveProblems('tests/checks/retry-concurrent.test.ts', concurrentRetry)).toHaveLength(1)
    const typedRetry = "it('flaky', { retry: 1 as number }, () => {})"
    expect(testDirectiveProblems('tests/checks/retry-typed.test.ts', typedRetry)).toHaveLength(1)
    const zeroEach = "it.each([1])('fine %i', { retry: 0 }, () => {})"
    expect(testDirectiveProblems('tests/checks/retry-each-zero.test.ts', zeroEach)).toEqual([])
    // Wrapped options and a const-bound options object must still be caught (review F3).
    expect(testDirectiveProblems('tests/checks/retry-as-const.test.ts', "it('flaky', { retry: 2 } as const, () => {})")).toHaveLength(1)
    expect(testDirectiveProblems('tests/checks/retry-const-obj.test.ts', "const opts = { retry: 2 }; it('flaky', opts, () => {})")).toHaveLength(1)
  })

  it('rejects 0-executed-test Vitest reports and per-file 0-test suites', () => {
    const emptyEval = evaluateVitestReport(
      { success: true, numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0, testResults: [] },
      ['tests/checks/empty.test.ts'],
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
        testResults: [{ name: join(repoRoot, 'tests/checks/skip.test.ts'), assertionResults: [{ status: 'pending', fullName: 's' }] }],
      },
      ['tests/checks/skip.test.ts'],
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
          { name: join(repoRoot, 'tests/checks/a.test.ts'), assertionResults: [{ status: 'passed', fullName: 'a' }] },
          { name: join(repoRoot, 'tests/checks/b.test.ts'), assertionResults: [] },
        ],
      },
      ['tests/checks/a.test.ts', 'tests/checks/b.test.ts'],
      repoRoot,
    )
    expect(partialZeroEval.ok).toBe(false)
    expect(partialZeroEval.problems.some(p => p.includes('tests/checks/b.test.ts: 0 test cases executed'))).toBe(true)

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
    expect(config).toMatch(/\n\s*fileParallelism:\s*true,/)
    expect(config).toMatch(/\n\s*restoreMocks:\s*true,/)
    expect(config).toMatch(/\n\s*unstubGlobals:\s*true,/)
    expect(config).toMatch(/\n\s*unstubEnvs:\s*true,/)
    expect(config).toMatch(/\n\s*maxWorkers:\s*vitestWorkerBudget\(\),/)
    // docs/testing.md §八: vitest.config.ts must never introduce a positive global retry/retries count.
    const configNoComments = config.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gmu, '')
    expect(configNoComments).not.toMatch(/['"]?retr(?:y|ies)['"]?\s*:\s*(?:[1-9]\d*|\{[^}]*\bcount\s*:\s*[1-9]\d*)/u)
  })

  it('blocks empty/RegExp.test-only and .skip suites in real subprocess runs, and supports --quiet backpressure', () => {
    // 1. Negative: empty / RegExp.test(-only suite MUST exit non-zero
    const wsEmpty = makeWorkspace()
    mkdirSync(join(wsEmpty, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsEmpty, 'tests', 'checks', 'empty.test.ts'), "const r = /abc/; if (!r.test('abc')) throw new Error('nope');\n", 'utf8')
    const emptyRes = spawnSync(process.execPath, [runnerScript, '--root', wsEmpty, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(emptyRes.status).not.toBe(0)

    // 2. Negative: .skip suite MUST exit non-zero
    const wsSkip = makeWorkspace()
    mkdirSync(join(wsSkip, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsSkip, 'tests', 'checks', 'skip.test.ts'), "import { it, expect } from 'vitest'\nit.skip('bypassed', () => { expect(1).toBe(2) })\n", 'utf8')
    const skipRes = spawnSync(process.execPath, [runnerScript, '--root', wsSkip, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(skipRes.status).not.toBe(0)
    expect(`${skipRes.stdout}${skipRes.stderr}`).toContain('.skip()')

    // 3. Positive with --quiet: concise 1-line summary
    const wsOk = makeWorkspace()
    mkdirSync(join(wsOk, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsOk, 'tests', 'checks', 'ok.test.ts'), "import { it, expect } from 'vitest'\nit('real assertion', () => { expect(2 + 2).toBe(4) })\n", 'utf8')
    const okRes = spawnSync(process.execPath, [runnerScript, '--root', wsOk, '--lane', 'checks', '--quiet'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(okRes.status).toBe(0)
    expect(okRes.stdout.trim()).toMatch(/^✓ test: 1 passed across 1 file\(s\)/)

    // 5. S3: Snapshot refresh guard blocks silent overwrite by default and in CI, even in real subprocesses
    expect(snapshotRefreshEnvProblems({})).toEqual([])
    expect(snapshotRefreshEnvProblems({ DSH_SNAPSHOT: 'replay' })).toEqual([])
    expect(snapshotRefreshEnvProblems({ DSH_SNAPSHOT: 'refresh' })).toHaveLength(1)
    expect(snapshotRefreshEnvProblems({ DSH_SNAPSHOT: 'UPDATE' })).toHaveLength(1)
    expect(snapshotRefreshEnvProblems({ CABINET_UPDATE_SNAPSHOTS: '1' })).toHaveLength(1)
    expect(snapshotRefreshEnvProblems({ UPDATE_SNAPSHOTS: 'true' })).toHaveLength(1)
    expect(snapshotRefreshEnvProblems({ VITEST_UPDATE_SNAPSHOT: '1' })).toHaveLength(1)
    expect(snapshotRefreshEnvProblems({ DSH_SNAPSHOT: 'refresh' }, { allowSnapshotRefresh: true })).toEqual([])
    expect(snapshotRefreshEnvProblems({ DSH_SNAPSHOT: 'refresh', CI: 'true' }, { allowSnapshotRefresh: true })).toHaveLength(1)

    const refreshBlockedRes = spawnSync(process.execPath, [runnerScript, '--root', wsOk, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, CI: '', DSH_SNAPSHOT: 'refresh' },
    })
    expect(refreshBlockedRes.status).toBe(2)
    expect(`${refreshBlockedRes.stdout}${refreshBlockedRes.stderr}`).toContain('--allow-snapshot-refresh')

    const ciBlockedRes = spawnSync(process.execPath, [runnerScript, '--root', wsOk, '--lane', 'checks', '--allow-snapshot-refresh'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, CI: 'true', DSH_SNAPSHOT: 'refresh' },
    })
    expect(ciBlockedRes.status).toBe(2)
    expect(`${ciBlockedRes.stdout}${ciBlockedRes.stderr}`).toContain('strictly forbidden under CI')

    // 4. Failure with --quiet: dumps assertion failure details
    const wsFail = makeWorkspace()
    mkdirSync(join(wsFail, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsFail, 'tests', 'checks', 'fail.test.ts'), "import { it, expect } from 'vitest'\nit('intentional failure', () => { expect(1).toBe(99) })\n", 'utf8')
    const failRes = spawnSync(process.execPath, [runnerScript, '--root', wsFail, '--lane', 'checks', '--quiet'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(failRes.status).not.toBe(0)
    const combinedFail = `${failRes.stdout}${failRes.stderr}`
    expect(combinedFail).toContain('intentional failure')
    expect(combinedFail).toContain('99')
  }, 120_000)

  it('keeps a failed Vitest report, prints the slowest files, and reports repeat outcomes without masking a red', () => {
    // Pure report helpers: file durations come from the suite timestamps; repeat status is per test.
    const slow = slowestVitestFiles({
      testResults: [
        { name: '/w/tests/a.spec.ts', startTime: 1_000, endTime: 3_500, assertionResults: [] },
        { name: '/w/tests/b.spec.ts', startTime: 1_000, endTime: 1_500, assertionResults: [] },
      ],
    }, '/w', 1)
    expect(slow).toEqual([{ file: 'tests/a.spec.ts', durationMs: 2_500 }])
    const repeatSummary = summarizeRepeatOutcomes([
      { testResults: [{ name: '/w/tests/a.spec.ts', assertionResults: [{ fullName: 'flakes', status: 'failed' }] }] },
      { testResults: [{ name: '/w/tests/a.spec.ts', assertionResults: [{ fullName: 'flakes', status: 'passed' }] }] },
      { testResults: [{ name: '/w/tests/a.spec.ts', assertionResults: [{ fullName: 'flakes', status: 'passed' }] }] },
    ], '/w')
    expect(repeatSummary).toMatchObject({
      attempts: 3,
      missingAttempts: 0,
      testCount: 1,
      firstAttemptPassed: 0,
      passAll: 0,
      flaky: ['tests/a.spec.ts > flakes'],
      alwaysFailed: [],
    })

    // Missing report attempts (e.g. worker OOM/crash) stay visible in flaky / alwaysFailed instead of vanishing.
    const crashThenPass = summarizeRepeatOutcomes([
      null,
      { testResults: [{ name: '/w/tests/a.spec.ts', assertionResults: [{ fullName: 'crashes', status: 'passed' }] }] },
      { testResults: [{ name: '/w/tests/a.spec.ts', assertionResults: [{ fullName: 'crashes', status: 'passed' }] }] },
    ], '/w')
    expect(crashThenPass).toMatchObject({
      attempts: 3,
      missingAttempts: 1,
      testCount: 1,
      firstAttemptPassed: 0,
      passAll: 0,
      flaky: ['tests/a.spec.ts > crashes'],
      alwaysFailed: [],
    })
    const crashAndFail = summarizeRepeatOutcomes([
      null,
      { testResults: [{ name: '/w/tests/a.spec.ts', assertionResults: [{ fullName: 'broken', status: 'failed' }] }] },
    ], '/w')
    expect(crashAndFail).toMatchObject({
      attempts: 2,
      missingAttempts: 1,
      testCount: 1,
      firstAttemptPassed: 0,
      passAll: 0,
      flaky: [],
      alwaysFailed: ['tests/a.spec.ts > broken'],
    })

    // persistFailureReport handles both structured Vitest JSON reports and crash fallbacks.
    const wsPersist = makeWorkspace()
    const persistDir = join(wsPersist, 'runtime', 'reports', 'test')
    const savedReport = persistFailureReport({
      workspaceRoot: wsPersist,
      reportDir: persistDir,
      attempt: 1,
      report: { numFailedTests: 1 },
      status: 1,
      signal: null,
      reportExists: true,
      targets: ['tests/checks/a.test.ts'],
      problems: ['failed'],
    })
    expect(savedReport).toEqual({ kind: 'report', relPath: 'runtime/reports/test/vitest-report-attempt-1.json' })
    expect(JSON.parse(readFileSync(join(wsPersist, savedReport.relPath), 'utf8'))).toMatchObject({ numFailedTests: 1 })
    const savedCrash = persistFailureReport({
      workspaceRoot: wsPersist,
      reportDir: persistDir,
      attempt: 2,
      report: null,
      status: null,
      signal: 'SIGKILL',
      reportExists: false,
      targets: ['tests/checks/a.test.ts'],
      problems: ['Vitest JSON execution report is missing or invalid'],
    })
    expect(savedCrash).toEqual({ kind: 'crash', relPath: 'runtime/reports/test/worker-crash-attempt-2.json' })
    expect(JSON.parse(readFileSync(join(wsPersist, savedCrash.relPath), 'utf8'))).toMatchObject({
      event: 'vitest_worker_abnormal_exit',
      attempt: 2,
      signal: 'SIGKILL',
      reportExists: false,
    })

    // A real failing run leaves its JSON report behind for artifact upload.
    const wsFail = makeWorkspace()
    mkdirSync(join(wsFail, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsFail, 'tests', 'checks', 'fail.test.ts'), "import { it, expect } from 'vitest'\nit('intentional failure', () => { expect(1).toBe(99) })\n", 'utf8')
    const failRes = spawnSync(process.execPath, [runnerScript, '--root', wsFail, '--lane', 'checks', '--quiet'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(failRes.status).not.toBe(0)
    const failedReportPath = join(wsFail, 'runtime', 'reports', 'test', 'vitest-report-attempt-1.json')
    expect(existsSync(failedReportPath)).toBe(true)
    expect(JSON.parse(readFileSync(failedReportPath, 'utf8'))).toMatchObject({ numFailedTests: 1 })
    expect(failRes.stdout).toContain('test: failure report saved: runtime/reports/test/vitest-report-attempt-1.json')

    // A clean run prints top-N file timings and does not keep a stale prior report.
    const wsOk = makeWorkspace()
    mkdirSync(join(wsOk, 'tests', 'checks'), { recursive: true })
    mkdirSync(join(wsOk, 'runtime', 'reports', 'test'), { recursive: true })
    writeFileSync(join(wsOk, 'runtime', 'reports', 'test', 'stale-from-last-failure.json'), '{}', 'utf8')
    writeFileSync(join(wsOk, 'tests', 'checks', 'ok.test.ts'), "import { it, expect } from 'vitest'\nit('real assertion', () => { expect(2 + 2).toBe(4) })\n", 'utf8')
    const okRes = spawnSync(process.execPath, [runnerScript, '--root', wsOk, '--lane', 'checks'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(okRes.status).toBe(0)
    expect(okRes.stdout).toContain('test: slowest files:')
    expect(okRes.stdout).toContain('tests/checks/ok.test.ts')
    expect(existsSync(join(wsOk, 'runtime', 'reports', 'test'))).toBe(false)

    // --repeat is opt-in: a first-attempt failure stays a non-zero exit even when later attempts pass.
    const wsRepeat = makeWorkspace()
    mkdirSync(join(wsRepeat, 'tests', 'checks'), { recursive: true })
    const flag = join(wsRepeat, '.failed-once')
    writeFileSync(join(wsRepeat, 'tests', 'checks', 'flake.test.ts'), [
      "import { existsSync, writeFileSync } from 'node:fs'",
      "import { it, expect } from 'vitest'",
      "it('fails once then passes', () => {",
      `  if (!existsSync(${JSON.stringify(flag)})) { writeFileSync(${JSON.stringify(flag)}, '1', 'utf8'); expect(1).toBe(2) }`,
      '  expect(2).toBe(2)',
      '})',
      '',
    ].join('\n'), 'utf8')
    const repeatRes = spawnSync(
      process.execPath,
      [runnerScript, '--root', wsRepeat, '--lane', 'checks', '--quiet', '--repeat', '3'],
      { cwd: repoRoot, encoding: 'utf8' },
    )
    expect(repeatRes.status).not.toBe(0)
    expect(repeatRes.stdout).toContain('test: repeat 3 attempt(s): first-attempt 0/1 passed;')
    expect(repeatRes.stdout).toContain('last-attempt 1/1 passed; pass^3 0/1; flaky 1; always-failed 0')
    expect(repeatRes.stdout).toContain('  flaky: tests/checks/flake.test.ts > fails once then passes')
    expect(existsSync(join(wsRepeat, 'runtime', 'reports', 'test', 'vitest-report-attempt-1.json'))).toBe(true)

    const badRepeat = spawnSync(process.execPath, [runnerScript, '--repeat', '0', '--list'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    expect(badRepeat.status).toBe(2)
    expect(`${badRepeat.stdout}${badRepeat.stderr}`).toContain('--repeat needs an integer from 1 to 20')

    // --shuffle passes Vitest --sequence.shuffle and still executes every test in the suite.
    const wsShuffle = makeWorkspace()
    mkdirSync(join(wsShuffle, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsShuffle, 'tests', 'checks', 'shuffle.test.ts'), [
      "import { it, expect } from 'vitest'",
      "it('alpha', () => { expect(1).toBe(1) })",
      "it('beta', () => { expect(2).toBe(2) })",
      '',
    ].join('\n'), 'utf8')
    const shuffleRes = spawnSync(
      process.execPath,
      [runnerScript, '--root', wsShuffle, '--lane', 'checks', '--shuffle'],
      { cwd: repoRoot, encoding: 'utf8' },
    )
    expect(shuffleRes.status).toBe(0)
    expect(shuffleRes.stdout).toContain('2 executed (2 passed, 0 failed)')
    expect(shuffleRes.stdout).toContain('(shuffled)')

    // Intra-file isolation: leaked spy, global stub, env stub, and fake timers are reset before the next test.
    const wsHygiene = makeWorkspace()
    mkdirSync(join(wsHygiene, 'tests', 'checks'), { recursive: true })
    writeFileSync(join(wsHygiene, 'tests', 'checks', 'hygiene.test.ts'), [
      "import { it, expect, vi } from 'vitest'",
      'const target = { greet: () => "real" }',
      "it('leaks mocks globals env and fake timers without cleanup', () => {",
      "  vi.spyOn(target, 'greet').mockReturnValue('mocked')",
      "  expect(target.greet()).toBe('mocked')",
      "  vi.stubGlobal('__CABINET_LEAK_PROBE__', 'leaked')",
      "  vi.stubEnv('__CABINET_ENV_PROBE__', 'leaked')",
      '  vi.useFakeTimers()',
      '  expect(vi.isFakeTimers()).toBe(true)',
      '})',
      "it('sees clean spy global env and real timers', () => {",
      "  expect(target.greet()).toBe('real')",
      "  expect(Reflect.get(globalThis, '__CABINET_LEAK_PROBE__')).toBeUndefined()",
      '  expect(process.env.__CABINET_ENV_PROBE__).toBeUndefined()',
      '  expect(vi.isFakeTimers()).toBe(false)',
      '})',
      '',
    ].join('\n'), 'utf8')
    const hygieneRes = spawnSync(
      process.execPath,
      [runnerScript, '--root', wsHygiene, '--lane', 'checks', '--quiet'],
      { cwd: repoRoot, encoding: 'utf8' },
    )
    expect(hygieneRes.status).toBe(0)
    expect(hygieneRes.stdout).toContain('2 passed across 1 file(s)')
  }, 180_000)

  it('rejects missing or stale lib/client/index.js & lib/roster.js when running built-dependent suites', () => {
    const ws = makeWorkspace()
    const pkgDir = join(ws, 'packages', 'dsh-smart-assistant')
    const coreSrc = join(pkgDir, 'src', 'core')
    const clientSrc = join(pkgDir, 'src', 'client')
    const libDir = join(pkgDir, 'lib')
    mkdirSync(join(libDir, 'client'), { recursive: true })
    mkdirSync(coreSrc, { recursive: true })
    mkdirSync(clientSrc, { recursive: true })
    writeFileSync(join(pkgDir, 'package.json'), '{}', 'utf8')
    writeFileSync(join(pkgDir, 'tsdown.config.ts'), 'export default {}', 'utf8')
    writeFileSync(join(pkgDir, 'tsdown.node.config.ts'), 'export default {}', 'utf8')
    writeFileSync(join(coreSrc, 'index.ts'), 'export const x = 1\n', 'utf8')
    writeFileSync(join(clientSrc, 'index.ts'), 'export {}\n', 'utf8')

    // Missing lib/client/index.js & lib/roster.js must be caught for slot-runtime-integration too.
    writeFileSync(join(libDir, 'index.js'), '// built', 'utf8')
    writeFileSync(join(libDir, 'index.d.ts'), 'export {}', 'utf8')
    const missing = builtPackageStalenessProblems(ws, ['tests/client/slot-runtime-integration.spec.ts'])
    expect(missing.some(p => p.includes('lib/roster.js'))).toBe(true)
    expect(missing.some(p => p.includes('lib/client/index.js'))).toBe(true)

    // Make all 5 built outputs older than tsdown.config.ts -> stale must fail.
    writeFileSync(join(libDir, 'roster.js'), '// built', 'utf8')
    writeFileSync(join(libDir, 'roster.d.ts'), 'export {}', 'utf8')
    writeFileSync(join(libDir, 'client', 'index.js'), '// built', 'utf8')
    const oldTime = new Date(Date.now() - 10_000)
    for (const rel of ['index.js', 'index.d.ts', 'roster.js', 'roster.d.ts', 'client/index.js']) {
      utimesSync(join(libDir, rel), oldTime, oldTime)
    }
    const stale = builtPackageStalenessProblems(ws, ['tests/composition/v2-bundle.spec.ts'])
    expect(stale.some(p => p.includes('stale artifacts'))).toBe(true)

    // Touch built outputs newer than inputs -> passes clean.
    const freshTime = new Date(Date.now() + 10_000)
    for (const rel of ['index.js', 'index.d.ts', 'roster.js', 'roster.d.ts', 'client/index.js']) {
      utimesSync(join(libDir, rel), freshTime, freshTime)
    }
    expect(builtPackageStalenessProblems(ws, ['tests/client/slot-runtime-integration.spec.ts'])).toEqual([])
    expect(builtPackageStalenessProblems(ws, ['tests/client/assembled-web-boot.spec.ts'])).toEqual([])
  })

  it('strips ambient proxy env vars, blocks official DeepSeek /models in non-live runs, and formats worker crash diagnostics', async () => {
    // 1. Proxy clearing
    const env: NodeJS.ProcessEnv = { HTTP_PROXY: 'http://127.0.0.1:7890', https_proxy: 'http://127.0.0.1:7890', KEEP_ME: 'yes' }
    const cleared = clearAmbientProxyEnv(env)
    expect(cleared).toContain('HTTP_PROXY')
    expect(cleared).toContain('https_proxy')
    expect(env.HTTP_PROXY).toBeUndefined()
    expect(env.KEEP_ME).toBe('yes')

    // 2. Official listing guard
    let forwarded = 0
    const fakeGlobal: { fetch: typeof fetch } = {
      fetch: async () => {
        forwarded += 1
        return new Response('ok', { status: 200 })
      },
    }
    const restore = installOfficialListingGuard(fakeGlobal, { isLiveRun: () => false })
    try {
      await expect(fakeGlobal.fetch(OFFICIAL_MODEL_LISTING_URL)).rejects.toThrow('unit suites must not reach')
      expect(forwarded).toBe(0)
      await expect(fakeGlobal.fetch('http://127.0.0.1:1234/v1/messages')).resolves.toBeInstanceOf(Response)
      expect(forwarded).toBe(1)
    } finally {
      restore()
    }

    // 3. Worker crash diagnostic
    expect(formatWorkerCrashDiagnostic({ status: 0, signal: null, targets: ['a.spec.ts'], reportExists: true })).toBeUndefined()
    const diag = formatWorkerCrashDiagnostic({ status: null, signal: 'SIGKILL', targets: ['a.spec.ts', 'b.spec.ts'], reportExists: false })
    expect(diag).toContain('vitest_worker_abnormal_exit')
    expect(diag).toContain('SIGKILL')
  })
})

describe('defect-shaped console guard', () => {
  // The guard exists because React reports list-key and prop-shape defects through console.error and
  // then renders anyway: 25 key warnings survived a whole campaign behind 589 passing tests. Its
  // value depends entirely on staying quiet for the benign neighbours, so both directions are pinned.
  it('fails on defect-shaped output and stays quiet on benign noise', () => {
    const fake = { error: (..._args: unknown[]): void => {} }
    const uninstall = installDefectConsoleGuard(fake)
    expect(takeDefectConsoleHits()).toEqual([])

    fake.error('Warning: Each child in a list should have a unique "key" prop.')
    fake.error('Warning: KaTeX doesn\'t work in quirks mode')
    fake.error('Warning: An update to X inside a test was not wrapped in act(...)')
    expect(takeDefectConsoleHits()).toHaveLength(1)

    fake.error('Warning: Encountered two children with the same key, `a`.')
    fake.error('Warning: React does not recognize the `slotKey` prop on a DOM element.')
    expect(takeDefectConsoleHits()).toHaveLength(2)

    uninstall()
    expect(takeDefectConsoleHits()).toEqual([])
  })
})

describe('asset discipline ratchet (test assets name invariants, not rounds or defect ids)', () => {
  const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/asset-discipline', import.meta.url))
  let root = ''
  beforeEach(() => {
    mkdirSync(TMP_BASE, { recursive: true })
    root = mkdtempSync(join(TMP_BASE, 'discipline-'))
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  const write = (rel: string, text: string): void => {
    const full = join(root, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, text, 'utf8')
    return undefined
  }
  const empty = { roundFiles: [] as string[], bugTitledTests: {} as Record<string, number> }

  it('flags a new round-named suite and an instance-anchored title', () => {
    write('tests/core/round9-thing.spec.ts', "it('works', () => {})\n")
    write('tests/core/domain.spec.ts', "it('BUG-123: repro', () => {})\n")
    const problems = assetDisciplineProblems(root, empty)
    expect(problems.some(p => p.includes('round9-thing.spec.ts') && p.includes('not an audit round'))).toBe(true)
    expect(problems.some(p => p.includes('domain.spec.ts') && p.includes('1 test title(s) start with a BUG id'))).toBe(true)
  })

  it('accepts a domain-named suite whose defect id lives in a comment', () => {
    write('tests/core/domain.spec.ts', "// guards BUG-123\nit('rejects an unknown enum', () => {})\n")
    expect(assetDisciplineProblems(root, empty)).toEqual([])
  })

  it('lets a grandfathered entry through, then demands it be pruned once the title is gone', () => {
    write('tests/core/round1-legacy.spec.ts', "it('BUG-1: x', () => {})\n")
    const live = { roundFiles: ['tests/core/round1-legacy.spec.ts'], bugTitledTests: { 'tests/core/round1-legacy.spec.ts': 1 } }
    expect(assetDisciplineProblems(root, live)).toEqual([])

    write('tests/core/round1-legacy.spec.ts', "it('rejects an unknown enum', () => {})\n")
    const pruned = assetDisciplineProblems(root, live)
    expect(pruned.some(p => p.includes('baseline still allows 1 BUG-titled test(s)'))).toBe(true)
  })

  it('flags a baseline entry whose suite no longer exists', () => {
    write('tests/core/keep.spec.ts', "it('works', () => {})\n")
    const stale = { roundFiles: ['tests/core/gone.spec.ts'], bugTitledTests: {} }
    expect(assetDisciplineProblems(root, stale).some(p => p.includes('no longer exists'))).toBe(true)
  })

  it('ignores an id in the middle of a title and a commented-out one, and counts only the leading anchor', () => {
    write('tests/core/domain.spec.ts', [
      "// it('BUG-1: commented out', () => {})",
      "it('rejects BUG-1 shaped input', () => {})",
      "it('guards the fence', () => {})",
      '',
    ].join('\n'))
    expect(assetDisciplineProblems(root, empty)).toEqual([])

    // One anchored title is still one problem; the middle-of-title id above is not an anchor.
    write('tests/core/domain.spec.ts', "it('BUG-7: anchored', () => {})\nit('mentions BUG-7 mid title', () => {})\n")
    const anchored = assetDisciplineProblems(root, empty)
    expect(anchored).toHaveLength(1)
    expect(anchored[0]).toContain('1 test title(s) start with a BUG id')
  })

  it('counts an anchor inside a template or double-quoted title, not just single quotes', () => {
    write('tests/core/domain.spec.ts', 'it("BUG-3: double", () => {})\nit(`BUG-4: template`, () => {})\n')
    expect(assetDisciplineProblems(root, empty)).toHaveLength(1)
  })

  it('does not mistake an anchored title written as fixture data for a real test title', () => {
    // This file itself contains these strings; a regex over the source counts them, an AST does not.
    write('tests/core/domain.spec.ts', [
      "const fixture = \"it('BUG-9: written to disk', () => {})\"",
      "it('guards the fence', () => {})",
      '',
    ].join('\n'))
    expect(assetDisciplineProblems(root, empty)).toEqual([])
  })

  it('counts a real anchor that sits next to fixture data in the same file', () => {
    write('tests/core/domain.spec.ts', [
      "const fixture = \"it('BUG-9: written to disk', () => {})\"",
      "it('BUG-8: a real anchored title', () => {})",
      '',
    ].join('\n'))
    const problems = assetDisciplineProblems(root, empty)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('1 test title(s) start with a BUG id')
  })

  it('counts it.each / test.for anchors and describe() BUG-prefixed titles too', () => {
    write('tests/core/domain.spec.ts', [
      "describe('BUG-77: group anchor', () => {",
      "  it.each([1, 2])('BUG-5: %i', () => {})",
      "  test.for([1])('BUG-6: %i', () => {})",
      '})',
      '',
    ].join('\n'))
    const problems = assetDisciplineProblems(root, empty)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('3 test title(s) start with a BUG id')
  })

  it('catches mid-name round/slice test files and round-named helpers while allowing v2-bundle domain names', () => {
    write('tests/core/ifc-round9-patch.spec.ts', "it('checks invariant', () => {})\n")
    write('tests/core/v6-slice2-temp.spec.ts', "it('checks invariant', () => {})\n")
    write('tests/core/ifc-s2-temp.spec.ts', "it('checks invariant', () => {})\n")
    write('tests/host/helpers/round4-calls.ts', 'export const ok = true\n')
    write('tests/composition/v2-bundle.spec.ts', "it('checks v2 bundle', () => {})\n")
    const problems = assetDisciplineProblems(root, empty)
    expect(problems.some(p => p.startsWith('tests/core/ifc-round9-patch.spec.ts:'))).toBe(true)
    expect(problems.some(p => p.startsWith('tests/core/v6-slice2-temp.spec.ts:'))).toBe(true)
    expect(problems.some(p => p.startsWith('tests/core/ifc-s2-temp.spec.ts:'))).toBe(true)
    expect(problems.some(p => p.startsWith('tests/host/helpers/round4-calls.ts:'))).toBe(true)
    expect(problems.some(p => p.startsWith('tests/composition/v2-bundle.spec.ts:'))).toBe(false)
  })

  it('requires the asset-discipline baseline on the default repo root but allows a --root fixture to omit it', () => {
    expect(missingAssetDisciplineBaselineProblems({ baselineExists: false, usingDefaultRoot: true })).toHaveLength(1)
    expect(missingAssetDisciplineBaselineProblems({ baselineExists: true, usingDefaultRoot: true })).toEqual([])
    expect(missingAssetDisciplineBaselineProblems({ baselineExists: false, usingDefaultRoot: false })).toEqual([])
    expect(isDefaultRepoRoot('/repo', '/repo')).toBe(true)
    expect(isDefaultRepoRoot('/repo/', '/repo')).toBe(true)
    expect(isDefaultRepoRoot('/repo/sub', '/repo')).toBe(false)
  })

  it('enforces _meta TTL metadata on non-empty asset-discipline baselines when requireMeta is true', () => {
    write('tests/core/round9-temp.spec.ts', "it('checks invariant', () => {})\n")
    write('tests/core/domain-titled.spec.ts', "it('BUG-1: legacy title', () => {})\n")
    const roundBase = { roundFiles: ['tests/core/round9-temp.spec.ts'], bugTitledTests: {} }
    const bugOnlyBase = { roundFiles: [], bugTitledTests: { 'tests/core/domain-titled.spec.ts': 1 } }
    expect(assetDisciplineProblems(root, roundBase, { requireMeta: true, today: '2026-12-24' })[0]).toContain('missing or invalid _meta')
    expect(assetDisciplineProblems(root, bugOnlyBase, { requireMeta: true, today: '2026-12-24' })[0]).toContain('missing or invalid _meta')
    expect(assetDisciplineProblems(root, {
      ...roundBase,
      _meta: { reason: 'Legacy debt', owner: 'team', approver: 'arch', expires: '2026-12-23' },
    }, { requireMeta: true, today: '2026-12-24' })[0]).toContain('expired before 2026-12-24')
    expect(assetDisciplineProblems(root, {
      ...roundBase,
      bugTitledTests: { 'tests/core/domain-titled.spec.ts': 1 },
      _meta: { reason: 'Legacy debt', owner: 'team', approver: 'arch', expires: '2026-12-24' },
    }, { requireMeta: true, today: '2026-12-24' })).toEqual([])
    expect(assetDisciplineProblems(root, empty, { requireMeta: true, today: '2026-12-24' }).every(p => !p.includes('_meta'))).toBe(true)
  })

  it('rejects asset-discipline baseline growth but allows reductions', () => {
    const empty = { roundFiles: [], bugTitledTests: {} }
    const grown = { roundFiles: ['tests/core/round9-new.spec.ts'], bugTitledTests: {} }
    expect(assetDisciplineGrowthProblems(empty, empty)).toEqual([])
    expect(assetDisciplineGrowthProblems(empty, grown)[0]).toContain('baseline grew')
    expect(assetDisciplineGrowthProblems(grown, empty)).toEqual([])
    expect(assetDisciplineGrowthProblems(
      { roundFiles: [], bugTitledTests: { 'tests/core/x.spec.ts': 1 } },
      { roundFiles: [], bugTitledTests: { 'tests/core/x.spec.ts': 2 } },
    )[0]).toContain('BUG-titled tests')
  })
})

describe('gate-sampling lane separation and fast pnpm tdd entry (S-B1)', () => {
  const tddScript = join(repoRoot, 'checks', 'test', 'tdd.ts')

  it('assigns tests/checks/gate-sampling.test.ts to gate-sampling via longest-owner match while leaving sibling checks intact', () => {
    expect(assignLane('tests/checks/gate-sampling.test.ts').lane?.id).toBe('gate-sampling')
    expect(assignLane('tests/checks/gate-sampling.test.ts').lane?.defaultRun).toBe(false)
    expect(assignLane('tests/checks/v2-gates.test.ts').lane?.id).toBe('checks')
  })

  it('excludes defaultRun=false lanes on unfiltered runs while allowing explicit --lane, --all, or path filter', () => {
    const ws = makeWorkspace()
    mkdirSync(join(ws, 'tests', 'checks'), { recursive: true })
    mkdirSync(join(ws, 'tests', 'core'), { recursive: true })
    mkdirSync(join(ws, 'tests', 'e2e'), { recursive: true })
    mkdirSync(join(ws, 'tests', 'live'), { recursive: true })
    writeFileSync(join(ws, 'tests', 'checks', 'alpha.test.ts'), "import { it, expect } from 'vitest'\nit('a', () => { expect(1).toBe(1) })\n", 'utf8')
    writeFileSync(join(ws, 'tests', 'checks', 'gate-sampling.test.ts'), "import { it, expect } from 'vitest'\nit('gs', () => { expect(2).toBe(2) })\n", 'utf8')
    writeFileSync(join(ws, 'tests', 'core', 's.spec.ts'), "import { it, expect } from 'vitest'\nit('s', () => { expect(3).toBe(3) })\n", 'utf8')
    writeFileSync(join(ws, 'tests', 'e2e', 'e.e2e.ts'), "import { execFileSync } from 'node:child_process'\nimport { it, expect } from 'vitest'\nit('e', () => { expect(typeof execFileSync).toBe('function') })\n", 'utf8')
    writeFileSync(join(ws, 'tests', 'live', 'l.live.e2e.ts'), "import { it, expect } from 'vitest'\nit('l', () => { expect(4).toBe(4) })\n", 'utf8')

    const defaultRes = spawnSync(process.execPath, [runnerScript, '--root', ws, '--quiet'], { cwd: repoRoot, encoding: 'utf8' })
    expect(defaultRes.status, defaultRes.stderr).toBe(0)
    expect(defaultRes.stdout).toContain('4 passed across 4 file(s)')
    expect(defaultRes.stdout).not.toContain('gate-sampling=')

    const laneRes = spawnSync(process.execPath, [runnerScript, '--root', ws, '--lane', 'gate-sampling', '--quiet'], { cwd: repoRoot, encoding: 'utf8' })
    expect(laneRes.status, laneRes.stderr).toBe(0)
    expect(laneRes.stdout).toContain('gate-sampling=1')

    const allRes = spawnSync(process.execPath, [runnerScript, '--root', ws, '--all', '--quiet'], { cwd: repoRoot, encoding: 'utf8' })
    expect(allRes.status, allRes.stderr).toBe(0)
    expect(allRes.stdout).toContain('5 passed across 5 file(s)')

    const filterRes = spawnSync(process.execPath, [runnerScript, '--root', ws, 'tests/checks/gate-sampling.test.ts', '--quiet'], { cwd: repoRoot, encoding: 'utf8' })
    expect(filterRes.status, filterRes.stderr).toBe(0)
    expect(filterRes.stdout).toContain('1 passed across 1 file(s)')
    expect(filterRes.stdout).toContain('gate-sampling=1')
  }, 120_000)

  it('tdd.ts enforces staleness, retry-options, filter normalization, zero-test, skip, and core-fast routing', () => {
    const emptyArgs = spawnSync(process.execPath, [tddScript], { cwd: repoRoot, encoding: 'utf8' })
    expect(emptyArgs.status).toBe(2)

    const wsSkip = makeWorkspace()
    mkdirSync(join(wsSkip, 'tests', 'core'), { recursive: true })
    writeFileSync(join(wsSkip, 'tests', 'core', 'skip.spec.ts'), "import { it, expect } from 'vitest'\nit.skip('no', () => { expect(1).toBe(2) })\n", 'utf8')
    const skipRes = spawnSync(process.execPath, [tddScript, '--root', wsSkip, 'tests/core/skip.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(skipRes.status).toBe(2)
    expect(`${skipRes.stdout}${skipRes.stderr}`).toContain('.skip()')

    const wsRetry = makeWorkspace()
    mkdirSync(join(wsRetry, 'tests', 'core'), { recursive: true })
    writeFileSync(join(wsRetry, 'tests', 'core', 'retry.spec.ts'), "import { it, expect } from 'vitest'\nit('flaky', { retry: 2 }, () => { expect(1).toBe(1) })\n", 'utf8')
    const retryRes = spawnSync(process.execPath, [tddScript, '--root', wsRetry, 'tests/core/retry.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(retryRes.status).toBe(2)
    expect(`${retryRes.stdout}${retryRes.stderr}`).toContain('test-level retry (2)')

    const wsStale = makeWorkspace()
    const pkgDir = join(wsStale, 'packages', 'dsh-smart-assistant')
    mkdirSync(join(pkgDir, 'lib', 'client'), { recursive: true })
    mkdirSync(join(pkgDir, 'src', 'core'), { recursive: true })
    mkdirSync(join(wsStale, 'tests', 'composition'), { recursive: true })
    writeFileSync(join(pkgDir, 'package.json'), '{}', 'utf8')
    writeFileSync(join(pkgDir, 'tsdown.config.ts'), 'export default {}', 'utf8')
    writeFileSync(join(pkgDir, 'tsdown.node.config.ts'), 'export default {}', 'utf8')
    for (const rel of ['index.js', 'index.d.ts', 'roster.js', 'roster.d.ts', 'client/index.js']) {
      writeFileSync(join(pkgDir, 'lib', rel), '// old', 'utf8')
      const oldTime = new Date(Date.now() - 10_000)
      utimesSync(join(pkgDir, 'lib', rel), oldTime, oldTime)
    }
    writeFileSync(join(pkgDir, 'src', 'core', 'index.ts'), 'export const x = 1\n', 'utf8')
    writeFileSync(join(wsStale, 'tests', 'composition', 'comp.spec.ts'), "import { it, expect } from 'vitest'\nit('c', () => { expect(1).toBe(1) })\n", 'utf8')
    const staleRes = spawnSync(process.execPath, [tddScript, '--root', wsStale, 'tests/composition/comp.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(staleRes.status).toBe(2)
    expect(`${staleRes.stdout}${staleRes.stderr}`).toContain('stale artifacts')

    const wsZero = makeWorkspace()
    mkdirSync(join(wsZero, 'tests', 'core'), { recursive: true })
    writeFileSync(join(wsZero, 'tests', 'core', 'zero.spec.ts'), 'export const x = 1\n', 'utf8')
    const zeroRes = spawnSync(process.execPath, [tddScript, '--root', wsZero, 'tests/core/zero.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(zeroRes.status).not.toBe(0)
    expect(`${zeroRes.stdout}${zeroRes.stderr}`).toContain('0 test cases executed')

    const wsCore = makeWorkspace()
    mkdirSync(join(wsCore, 'tests', 'core'), { recursive: true })
    writeFileSync(join(wsCore, 'tests', 'core', 'fast.spec.ts'), "import { it, expect } from 'vitest'\nit('ok', () => { expect(1 + 1).toBe(2) })\n", 'utf8')
    const okRes = spawnSync(process.execPath, [tddScript, '--root', wsCore, '--quiet', './tests/core/fast.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(okRes.status, okRes.stderr).toBe(0)
    expect(okRes.stdout).toContain('core-fast')
    expect(okRes.stdout).toContain('1 passed across 1 file(s)')

    const wsHostRef = makeWorkspace()
    mkdirSync(join(wsHostRef, 'tests', 'core'), { recursive: true })
    writeFileSync(join(wsHostRef, 'tests', 'core', 'host-touch.spec.ts'), "import { it, expect } from 'vitest'\n// touches ../host/foo\nit('ok', () => { expect(2).toBe(2) })\n", 'utf8')
    const fullFallbackRes = spawnSync(process.execPath, [tddScript, '--root', wsHostRef, '--quiet', 'tests/core/host-touch.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(fullFallbackRes.status, fullFallbackRes.stderr).toBe(0)
    expect(fullFallbackRes.stdout).toContain('(full): 1 passed')

    const wsClient = makeWorkspace()
    mkdirSync(join(wsClient, 'tests', 'client'), { recursive: true })
    writeFileSync(
      join(wsClient, 'tests', 'client', 'pure-ui.spec.ts'),
      "import { it, expect } from 'vitest'\nit('dom', () => { expect(typeof document).toBe('object') })\n",
      'utf8',
    )
    const clientFastRes = spawnSync(process.execPath, [tddScript, '--root', wsClient, '--quiet', 'tests/client/pure-ui.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(clientFastRes.status, clientFastRes.stderr).toBe(0)
    expect(clientFastRes.stdout).toContain('(client-fast): 1 passed')

    const wsVendorStale = makeWorkspace()
    mkdirSync(join(wsVendorStale, 'vendor', 'dsh'), { recursive: true })
    mkdirSync(join(wsVendorStale, 'tests', 'host'), { recursive: true })
    writeFileSync(
      join(wsVendorStale, 'tests', 'host', 'stale-host.spec.ts'),
      "import { it, expect } from 'vitest'\nit('ok', () => { expect(3).toBe(3) })\n",
      'utf8',
    )
    const staleHostRes = spawnSync(process.execPath, [tddScript, '--root', wsVendorStale, '--quiet', 'tests/host/stale-host.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(staleHostRes.status, staleHostRes.stderr).toBe(0)
    expect(staleHostRes.stderr).toContain('falling back to full')
    expect(staleHostRes.stdout).toContain('(full): 1 passed')

    const fromSourceRes = spawnSync(process.execPath, [tddScript, '--root', wsVendorStale, '--from-source', '--quiet', 'tests/host/stale-host.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(fromSourceRes.status, fromSourceRes.stderr).toBe(0)
    expect(fromSourceRes.stderr).not.toContain('falling back to full')
    expect(fromSourceRes.stdout).toContain('(full): 1 passed')

    // F1/F5: positive host-fast route requires all 5 stamp fields + required libs; wrong lock/platform falls back.
    const wsVendorOk = makeWorkspace()
    const vendorDir = join(wsVendorOk, 'vendor', 'dsh')
    for (const relLib of [
      ['packages', 'core', 'agent', 'lib', 'index.js'],
      ['packages', 'core', 'session', 'lib', 'index.js'],
      ['packages', 'core', 'tools', 'lib', 'index.js'],
      ['packages', 'client', 'ui-primitives', 'lib', 'client.js'],
    ]) {
      const fullLib = join(vendorDir, ...relLib)
      mkdirSync(dirname(fullLib), { recursive: true })
      writeFileSync(fullLib, 'export {}\n', 'utf8')
    }
    writeFileSync(join(vendorDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n', 'utf8')
    expect(spawnSync('git', ['-C', vendorDir, 'init', '-q']).status).toBe(0)
    expect(spawnSync('git', ['-C', vendorDir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'init']).status).toBe(0)
    const id = currentVendorIdentity(wsVendorOk)
    expect(id).toBeDefined()
    writeVendorStamp(wsVendorOk, id!)
    mkdirSync(join(wsVendorOk, 'tests', 'host'), { recursive: true })
    writeFileSync(join(wsVendorOk, 'tests', 'host', 'ok-host.spec.ts'), "import { it, expect } from 'vitest'\nit('ok', () => { expect(4).toBe(4) })\n", 'utf8')
    const hostFastRes = spawnSync(process.execPath, [tddScript, '--root', wsVendorOk, '--quiet', 'tests/host/ok-host.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(hostFastRes.status, hostFastRes.stderr).toBe(0)
    expect(hostFastRes.stdout).toContain('(host-fast): 1 passed')

    writeVendorStamp(wsVendorOk, { ...id!, vendorLockSha256: '0'.repeat(64) })
    const badLockRes = spawnSync(process.execPath, [tddScript, '--root', wsVendorOk, '--quiet', 'tests/host/ok-host.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(badLockRes.status, badLockRes.stderr).toBe(0)
    expect(badLockRes.stderr).toContain('falling back to full')
    expect(badLockRes.stdout).toContain('(full): 1 passed')

    writeVendorStamp(wsVendorOk, { ...id!, platform: 'freebsd' })
    const badPlatRes = spawnSync(process.execPath, [tddScript, '--root', wsVendorOk, '--quiet', 'tests/host/ok-host.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(badPlatRes.status, badPlatRes.stderr).toBe(0)
    expect(badPlatRes.stderr).toContain('falling back to full')
    expect(badPlatRes.stdout).toContain('(full): 1 passed')

    const wsClientDsh = makeWorkspace()
    mkdirSync(join(wsClientDsh, 'tests', 'client'), { recursive: true })
    writeFileSync(
      join(wsClientDsh, 'tests', 'client', 'dsh-ui.spec.ts'),
      "import { it, expect } from 'vitest'\n// touches @deepseek-ai/dsh-client-store\nit('ok', () => { expect(1).toBe(1) })\n",
      'utf8',
    )
    const clientFullRes = spawnSync(process.execPath, [tddScript, '--root', wsClientDsh, '--quiet', 'tests/client/dsh-ui.spec.ts'], { cwd: repoRoot, encoding: 'utf8' })
    expect(clientFullRes.status, clientFullRes.stderr).toBe(0)
    expect(clientFullRes.stdout).toContain('(full): 1 passed')
  }, 60_000)
})
