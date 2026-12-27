#!/usr/bin/env node
/**
 * The single repository test entry (`checks/test/run.ts`).
 * Discovers `tests/**`, enforces lane grammar, pins a sealed
 * temporary `DSH_HOME` under `runtime/tmp/vitest/`, enforces real executed
 * test counts > 0 and anti-skip/suppression discipline, and runs Vitest on the
 * requested lane(s) or path filters.
 *
 * Usage:
 *   pnpm exec tsx checks/test/run.ts --all
 *   pnpm exec tsx checks/test/run.ts --lane spec
 *   pnpm exec tsx checks/test/run.ts --lane checks
 *   pnpm exec tsx checks/test/run.ts --quiet
 *   pnpm exec tsx checks/test/run.ts --list
 *   pnpm exec tsx checks/test/run.ts --repeat 3 tests/checks/test-runner.test.ts
 *   pnpm exec tsx checks/test/run.ts --coverage
 *   pnpm exec tsx checks/test/run.ts tests/core
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  buildBudgetedToolEnv,
  lowerProcessPriority,
  toolThreadBudget,
  vitestWorkerBudget,
} from './cpu-budget.ts'
import {
  LANES,
  discover,
  assetDisciplineProblems,
  laneViolations,
  isDefaultRepoRoot,
  missingAssetDisciplineBaselineProblems,
  testDirectiveProblems,
  type AssetDisciplineBaseline,
  type TestLane,
} from './lanes.ts'
import { ratchetBaselineGrowthProblems } from '../gates/ratchet-growth.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TMP_ROOT = path.join(ROOT, 'runtime', 'tmp', 'vitest')
const VITEST_BIN = path.join(ROOT, 'node_modules', '.bin', 'vitest')

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

interface ParsedTestArgs {
  all: boolean
  lanes: string[]
  coverage: boolean
  list: boolean
  repeat: number
  shuffle: boolean
  allowEmpty: boolean
  quiet: boolean
  allowSkipOnly: boolean
  allowSnapshotRefresh: boolean
  root: string | undefined
  filters: string[]
  help: boolean
}

function parse(argv: readonly string[]): ParsedTestArgs {
  const out: ParsedTestArgs = {
    all: false,
    lanes: [],
    coverage: false,
    list: false,
    repeat: 1,
    shuffle: false,
    allowEmpty: false,
    quiet: false,
    allowSkipOnly: false,
    allowSnapshotRefresh: false,
    root: undefined,
    filters: [],
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg === '--all') out.all = true
    else if (arg === '--coverage') out.coverage = true
    else if (arg === '--list') out.list = true
    else if (arg === '--repeat') {
      const raw = argv[i + 1]
      const count = raw === undefined ? Number.NaN : Number(raw)
      if (!Number.isInteger(count) || count < 1 || count > 20) throw new Error('--repeat needs an integer from 1 to 20')
      out.repeat = count
      i += 1
    }
    else if (arg === '--shuffle') out.shuffle = true
    else if (arg === '--allow-empty') out.allowEmpty = true
    else if (arg === '--quiet' || arg === '-q') out.quiet = true
    else if (arg === '--forbid-skip-only') out.allowSkipOnly = false
    else if (arg === '--allow-skip-only') out.allowSkipOnly = true
    else if (arg === '--allow-snapshot-refresh') out.allowSnapshotRefresh = true
    else if (arg === '--root') {
      const rootDir = argv[i + 1]
      if (!rootDir || rootDir.startsWith('--')) throw new Error('--root needs a directory')
      out.root = path.resolve(rootDir)
      i += 1
    } else if (arg === '--lane') {
      const lane = argv[i + 1]
      if (!lane || lane.startsWith('--')) throw new Error('--lane needs an id')
      out.lanes.push(lane)
      i += 1
    } else if (arg === '--help' || arg === '-h') out.help = true
    else if (arg === '--') {
      out.filters.push(...argv.slice(i + 1))
      break
    } else if (arg.startsWith('-')) {
      throw new Error(`unknown argument: ${arg}`)
    } else {
      out.filters.push(arg)
    }
  }
  return out
}

function fail(message: string): void {
  process.stderr.write(`test: ${message}\n`)
  process.exitCode = 2
}

function usage(): void {
  process.stdout.write([
    'usage: pnpm exec tsx checks/test/run.ts [--all | --lane <id>]... [--quiet] [--coverage] [--list] [--repeat <n>] [--shuffle] [--allow-empty] [--forbid-skip-only | --allow-skip-only] [--allow-snapshot-refresh] [--root <dir>] [filters...]',
    `lanes: ${LANES.map(lane => `${lane.id} (${lane.owner ?? lane.suffixes.join('|')})`).join(', ')}`,
    '',
  ].join('\n'))
}

function isTruthyFlag(value: string | undefined): boolean {
  if (value === undefined) return false
  const normalized = value.trim().toLowerCase()
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on'
}

/**
 * Refuse accidental snapshot-refresh env vars (`DSH_SNAPSHOT=refresh|update`, `CABINET_UPDATE_SNAPSHOTS`,
 * `UPDATE_SNAPSHOTS`, `VITEST_UPDATE_SNAPSHOT`) unless `--allow-snapshot-refresh` is explicitly passed
 * in a non-CI local invocation (S3).
 */
export function snapshotRefreshEnvProblems(
  env: NodeJS.ProcessEnv = process.env,
  options: { readonly allowSnapshotRefresh?: boolean } = {},
): string[] {
  const triggered: string[] = []
  const dshSnap = env.DSH_SNAPSHOT?.trim().toLowerCase()
  if (dshSnap === 'refresh' || dshSnap === 'update') {
    triggered.push(`DSH_SNAPSHOT=${env.DSH_SNAPSHOT}`)
  }
  for (const key of ['CABINET_UPDATE_SNAPSHOTS', 'UPDATE_SNAPSHOTS', 'VITEST_UPDATE_SNAPSHOT'] as const) {
    if (isTruthyFlag(env[key])) {
      triggered.push(`${key}=${env[key]}`)
    }
  }
  if (triggered.length === 0) return []
  const ciRaw = env.CI?.trim().toLowerCase()
  const isCi = ciRaw !== undefined && ciRaw !== '' && ciRaw !== '0' && ciRaw !== 'false'
  if (isCi) {
    return [`snapshot refresh env (${triggered.join(', ')}) is strictly forbidden under CI`]
  }
  if (options.allowSnapshotRefresh !== true) {
    return [`snapshot refresh env (${triggered.join(', ')}) is blocked by default; pass --allow-snapshot-refresh locally and review every golden diff`]
  }
  return []
}

function printList(byLane: ReadonlyMap<string, readonly string[]>): void {
  for (const lane of LANES) {
    const files = byLane.get(lane.id) ?? []
    process.stdout.write(`${lane.id}: ${files.length} file(s) — ${lane.describe}\n`)
    for (const file of files) process.stdout.write(`  ${file}\n`)
  }
}

function resolveTargets(
  allFiles: ReadonlyArray<{ rel: string; lane: string }>,
  byLane: ReadonlyMap<string, readonly string[]>,
  selectedLanes: readonly string[],
  filters: readonly string[],
): string[] {
  const laneFiles = selectedLanes.length === LANES.length
    ? allFiles.map(entry => entry.rel)
    : selectedLanes.flatMap(id => byLane.get(id) ?? [])
  if (filters.length === 0) return [...laneFiles]
  const normalized = filters.map(item => item.replaceAll('\\', '/').replace(/\/+$/, ''))
  return laneFiles.filter(rel => normalized.some(f => rel === f || rel.startsWith(`${f}/`) || rel.includes(f)))
}

export interface FailedTestRecord {
  readonly file: string
  readonly fullName: string
  readonly messages: readonly string[]
}

export interface VitestReportEvaluation {
  readonly ok: boolean
  readonly executed: number
  readonly passed: number
  readonly failed: number
  readonly skipped: number
  readonly todo: number
  readonly problems: readonly string[]
  readonly failedTests: readonly FailedTestRecord[]
}

/**
 * Verify a Vitest JSON report against expected target files to defeat zero-test silent passes.
 * Per-file lane allowSkip (e.g. `live` without a key) never leaks to `checks` / `spec` / `e2e`.
 */
export function evaluateVitestReport(
  report: unknown,
  targets: readonly string[],
  workspaceRoot = ROOT,
  options: { readonly allowSkipOnly?: boolean; readonly skipAllowedFiles?: ReadonlySet<string> } = {},
): VitestReportEvaluation {
  const problems: string[] = []
  const failedTests: FailedTestRecord[] = []

  if (!isRecord(report)) {
    return {
      ok: false,
      executed: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      todo: 0,
      problems: ['Vitest JSON execution report is missing or invalid'],
      failedTests,
    }
  }

  const passed = typeof report.numPassedTests === 'number' ? report.numPassedTests : 0
  const failed = typeof report.numFailedTests === 'number' ? report.numFailedTests : 0
  const skipped = typeof report.numPendingTests === 'number' ? report.numPendingTests : 0
  const todo = typeof report.numTodoTests === 'number' ? report.numTodoTests : 0
  const executed = passed + failed

  const allowGlobalSkip = options.allowSkipOnly === true
  const skipAllowedFiles = options.skipAllowedFiles instanceof Set ? options.skipAllowedFiles : new Set<string>()
  const isFileSkipAllowed = (rel: string): boolean => allowGlobalSkip || skipAllowedFiles.has(rel)

  const results = Array.isArray(report.testResults) ? report.testResults : []
  const byRel = new Map<string, Record<string, unknown>>()
  let disallowedSkipped = 0
  let disallowedTodo = 0
  const disallowedSkipFiles: string[] = []
  for (const suite of results) {
    if (!isRecord(suite)) continue
    const rawName = typeof suite.name === 'string' ? suite.name : ''
    const rel = rawName ? path.relative(workspaceRoot, rawName).split(path.sep).join('/') : ''
    if (rel) byRel.set(rel, suite)
    const assertions = Array.isArray(suite.assertionResults) ? suite.assertionResults : []
    const suiteSkipAllowed = rel !== '' && isFileSkipAllowed(rel)
    let suiteHasDisallowedSkip = false
    for (const item of assertions) {
      if (!isRecord(item)) continue
      if (item.status === 'failed') {
        failedTests.push({
          file: rel || rawName,
          fullName: typeof item.fullName === 'string'
            ? item.fullName
            : typeof item.title === 'string' ? item.title : '(unnamed test)',
          messages: Array.isArray(item.failureMessages) ? item.failureMessages.map(String) : [],
        })
      } else if (!suiteSkipAllowed && (item.status === 'pending' || item.status === 'skipped')) {
        disallowedSkipped += 1
        suiteHasDisallowedSkip = true
      } else if (!suiteSkipAllowed && item.status === 'todo') {
        disallowedTodo += 1
        suiteHasDisallowedSkip = true
      }
    }
    if (suiteHasDisallowedSkip && rel !== '') disallowedSkipFiles.push(rel)
  }

  const allTargetsSkipAllowed = targets.length > 0 && targets.every(isFileSkipAllowed)
  const skippedOnlyAllowed = (allowGlobalSkip || allTargetsSkipAllowed) && skipped > 0 && failed === 0
  if (executed <= 0 && !skippedOnlyAllowed) {
    const total = typeof report.numTotalTests === 'number' ? String(report.numTotalTests) : '0'
    problems.push(`0 test cases executed (total=${total}, skipped=${skipped}, todo=${todo}) — empty test run cannot pass`)
  }
  if (!allowGlobalSkip && (disallowedSkipped > 0 || disallowedTodo > 0 || (skipAllowedFiles.size === 0 && (skipped > 0 || todo > 0)))) {
    const reportedSkipped = disallowedSkipped > 0 ? disallowedSkipped : skipped
    const reportedTodo = disallowedTodo > 0 ? disallowedTodo : todo
    problems.push(`skipped/todo tests are forbidden without --allow-skip-only (skipped=${reportedSkipped}, todo=${reportedTodo})`)
    for (const file of disallowedSkipFiles) {
      problems.push(`${file}: skipped/todo tests are forbidden without --allow-skip-only`)
    }
  }

  for (const rel of targets) {
    const suite = byRel.get(rel)
    const assertions = suite && Array.isArray(suite.assertionResults) ? suite.assertionResults : []
    const fileExecuted = assertions.filter(a => isRecord(a) && (a.status === 'passed' || a.status === 'failed')).length
    const fileSkipped = assertions.filter(a => isRecord(a) && (a.status === 'pending' || a.status === 'skipped')).length
    const fileAllowsSkip = isFileSkipAllowed(rel)
    if (fileExecuted <= 0 && !(fileAllowsSkip && fileSkipped > 0 && failed === 0)) {
      problems.push(`${rel}: 0 test cases executed in suite`)
    }
  }

  if (report.success !== true && failedTests.length === 0 && problems.length === 0) {
    problems.push('Vitest exited without success=true')
  }

  return {
    ok: problems.length === 0 && report.success === true && (executed > 0 || skippedOnlyAllowed),
    executed,
    passed,
    failed,
    skipped,
    todo,
    problems,
    failedTests,
  }
}

export interface SlowVitestFile {
  readonly file: string
  readonly durationMs: number
}

/**
 * The top-N slowest files in a Vitest JSON report, by the suite's own start/end timestamps.
 * This is diagnostic output only — it never decides pass/fail or gets persisted into a database.
 */
export function slowestVitestFiles(report: unknown, workspaceRoot = ROOT, limit = 5): SlowVitestFile[] {
  if (!isRecord(report) || !Array.isArray(report.testResults) || limit <= 0) return []
  const files: SlowVitestFile[] = []
  for (const suite of report.testResults) {
    if (!isRecord(suite)) continue
    const rawName = typeof suite.name === 'string' ? suite.name : ''
    const start = typeof suite.startTime === 'number' ? suite.startTime : Number.NaN
    const end = typeof suite.endTime === 'number' ? suite.endTime : Number.NaN
    if (rawName === '' || !Number.isFinite(start) || !Number.isFinite(end)) continue
    files.push({
      file: path.relative(workspaceRoot, rawName).split(path.sep).join('/') || rawName,
      durationMs: Math.round(Math.max(0, end - start)),
    })
  }
  return files.sort((left, right) => right.durationMs - left.durationMs).slice(0, limit)
}

export interface VitestRepeatSummary {
  readonly attempts: number
  readonly missingAttempts: number
  readonly testCount: number
  readonly firstAttemptPassed: number
  readonly passAll: number
  readonly flaky: readonly string[]
  readonly alwaysFailed: readonly string[]
}

interface RepeatTestOutcome {
  readonly label: string
  readonly status: string
}

function collectRepeatTestOutcomes(report: unknown, workspaceRoot: string): Map<string, RepeatTestOutcome> {
  const outcomes = new Map<string, RepeatTestOutcome>()
  if (!isRecord(report) || !Array.isArray(report.testResults)) return outcomes
  const occurrences = new Map<string, number>()
  for (const suite of report.testResults) {
    if (!isRecord(suite)) continue
    const rawName = typeof suite.name === 'string' ? suite.name : ''
    const rel = rawName === '' ? '' : path.relative(workspaceRoot, rawName).split(path.sep).join('/')
    const assertions = Array.isArray(suite.assertionResults) ? suite.assertionResults : []
    for (const item of assertions) {
      if (!isRecord(item)) continue
      const status = typeof item.status === 'string' ? item.status : ''
      if (status !== 'passed' && status !== 'failed') continue
      const name = typeof item.fullName === 'string'
        ? item.fullName
        : typeof item.title === 'string' ? item.title : '(unnamed test)'
      const label = rel === '' ? name : `${rel} > ${name}`
      const seen = occurrences.get(label) ?? 0
      occurrences.set(label, seen + 1)
      outcomes.set(seen === 0 ? label : `${label} #${seen + 1}`, { label, status })
    }
  }
  return outcomes
}

/**
 * Aggregate per-test outcomes across repeated Vitest attempts so a caller can report
 * first-attempt pass rate and `pass^k` (tests that passed every attempt) without retrying.
 */
export function summarizeRepeatOutcomes(
  reports: readonly unknown[],
  workspaceRoot = ROOT,
): VitestRepeatSummary {
  const missingAttempts = reports.filter(report => !isRecord(report)).length
  const attempts = reports.map(report => collectRepeatTestOutcomes(report, workspaceRoot))
  const keys = new Set<string>()
  const labels = new Map<string, string>()
  for (const attempt of attempts) {
    for (const [key, outcome] of attempt) {
      keys.add(key)
      labels.set(key, outcome.label)
    }
  }
  let firstAttemptPassed = 0
  let passAll = 0
  const flaky: string[] = []
  const alwaysFailed: string[] = []
  for (const key of keys) {
    const statuses = attempts.map(attempt => attempt.get(key)?.status ?? 'missing')
    const hasPassed = statuses.includes('passed')
    const hasFailedOrMissing = statuses.some(status => status === 'failed' || status === 'missing')
    if (statuses[0] === 'passed') firstAttemptPassed += 1
    if (statuses.length > 0 && statuses.every(status => status === 'passed')) passAll += 1
    else if (!hasPassed && hasFailedOrMissing) alwaysFailed.push(labels.get(key) ?? key)
    else if (hasPassed && hasFailedOrMissing) flaky.push(labels.get(key) ?? key)
  }
  return {
    attempts: reports.length,
    missingAttempts,
    testCount: keys.size,
    firstAttemptPassed,
    passAll,
    flaky,
    alwaysFailed,
  }
}

export interface PersistFailureReportInput {
  readonly workspaceRoot: string
  readonly reportDir: string
  readonly attempt: number
  readonly report: unknown
  readonly status: number | null
  readonly signal: NodeJS.Signals | null
  readonly reportExists: boolean
  readonly targets: readonly string[]
  readonly problems: readonly string[]
}

/**
 * Write a failing attempt's Vitest JSON report — or a crash fallback JSON when the worker exited
 * before producing a report — so CI failure artifacts always contain actionable evidence.
 */
export function persistFailureReport(input: PersistFailureReportInput): {
  readonly kind: 'report' | 'crash'
  readonly relPath: string
} {
  fs.mkdirSync(input.reportDir, { recursive: true })
  if (isRecord(input.report)) {
    const saved = path.join(input.reportDir, `vitest-report-attempt-${input.attempt}.json`)
    fs.writeFileSync(saved, `${JSON.stringify(input.report, null, 2)}\n`, 'utf8')
    return {
      kind: 'report',
      relPath: path.relative(input.workspaceRoot, saved).split(path.sep).join('/'),
    }
  }
  const saved = path.join(input.reportDir, `worker-crash-attempt-${input.attempt}.json`)
  const crashPayload = {
    event: 'vitest_worker_abnormal_exit',
    attempt: input.attempt,
    status: input.status,
    signal: input.signal,
    reportExists: input.reportExists,
    targetCount: input.targets.length,
    sampleTargets: input.targets.slice(0, 8),
    problems: input.problems,
  }
  fs.writeFileSync(saved, `${JSON.stringify(crashPayload, null, 2)}\n`, 'utf8')
  return {
    kind: 'crash',
    relPath: path.relative(input.workspaceRoot, saved).split(path.sep).join('/'),
  }
}

function dumpFailureOutput(
  result: { readonly stdout: string; readonly stderr: string },
  reportEval: VitestReportEvaluation,
): void {
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (reportEval.failedTests.length > 0) {
    process.stderr.write('\ntest: failing assertions:\n')
    for (const item of reportEval.failedTests) {
      process.stderr.write(`  FAIL ${item.file} > ${item.fullName}\n`)
      for (const msg of item.messages) {
        process.stderr.write(`${msg}\n`)
      }
    }
  }
  for (const problem of reportEval.problems) {
    process.stderr.write(`test: ${problem}\n`)
  }
}

const BUILT_ARTIFACT_REL_PATHS = [
  'packages/dsh-smart-assistant/lib/index.js',
  'packages/dsh-smart-assistant/lib/index.d.ts',
  'packages/dsh-smart-assistant/lib/roster.js',
  'packages/dsh-smart-assistant/lib/roster.d.ts',
  'packages/dsh-smart-assistant/lib/client/index.js',
]

const BUILT_INPUT_FILES = [
  'packages/dsh-smart-assistant/package.json',
  'packages/dsh-smart-assistant/tsdown.config.ts',
  'packages/dsh-smart-assistant/tsdown.node.config.ts',
]

const BUILT_INPUT_DIRS = [
  'packages/dsh-smart-assistant/src',
]

function newestInputMtime(rootDir: string): number {
  let max = 0
  const visitDir = (dir: string): void => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visitDir(full)
      else max = Math.max(max, fs.statSync(full).mtimeMs)
    }
  }
  for (const rel of BUILT_INPUT_FILES) {
    const full = path.join(rootDir, rel)
    if (fs.existsSync(full)) max = Math.max(max, fs.statSync(full).mtimeMs)
  }
  for (const rel of BUILT_INPUT_DIRS) visitDir(path.join(rootDir, rel))
  return max
}

/**
 * Detect missing or stale built `lib/` outputs before running tests that load built artifacts
 * (`tests/composition/*` and `tests/client/slot-runtime-integration.spec.ts`).
 */
export function builtPackageStalenessProblems(rootDir: string, targets: readonly string[]): string[] {
  const needsBuiltPackage = targets.some(
    rel => rel.startsWith('tests/composition/')
      || rel === 'tests/client/slot-runtime-integration.spec.ts'
      || rel === 'tests/client/assembled-web-boot.spec.ts',
  )
  if (!needsBuiltPackage) return []

  const problems: string[] = []
  let oldestBuilt = Number.POSITIVE_INFINITY
  for (const rel of BUILT_ARTIFACT_REL_PATHS) {
    const full = path.join(rootDir, rel)
    if (!fs.existsSync(full)) {
      problems.push(`${rel} is missing — run \`pnpm build\` first`)
      continue
    }
    oldestBuilt = Math.min(oldestBuilt, fs.statSync(full).mtimeMs)
  }
  if (problems.length > 0) return problems

  const srcNewest = newestInputMtime(rootDir)
  if (srcNewest > oldestBuilt) {
    problems.push('packages/dsh-smart-assistant/lib/ has stale artifacts older than src/ or build config — run `pnpm build` first')
  }
  return problems
}

/**
 * Summarize abnormal Vitest child/worker exits (signal, OOM, missing JSON report).
 */
export function formatWorkerCrashDiagnostic({
  status,
  signal,
  targets,
  reportExists,
}: {
  readonly status: number | null
  readonly signal: NodeJS.Signals | null
  readonly targets: readonly string[]
  readonly reportExists: boolean
}): string | undefined {
  if (signal === null && reportExists && status === 0) return undefined
  if (signal === null && reportExists) return undefined
  return JSON.stringify({
    event: 'vitest_worker_abnormal_exit',
    status,
    signal,
    reportExists,
    targetCount: targets.length,
    sampleTargets: targets.slice(0, 8),
  })
}

function main(): void {
  let options: ParsedTestArgs
  try {
    options = parse(process.argv.slice(2))
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
    usage()
    return
  }
  if (options.help) {
    usage()
    return
  }

  const snapProblems = snapshotRefreshEnvProblems(process.env, {
    allowSnapshotRefresh: options.allowSnapshotRefresh,
  })
  if (snapProblems.length > 0) {
    fail(snapProblems.join('\n'))
    return
  }

  const workspaceRoot = options.root ?? ROOT
  const { byLane, orphans, ambiguous, files } = discover(workspaceRoot)
  if (orphans.length > 0) {
    fail(`these suites match no lane: ${orphans.join(', ')}`)
    return
  }
  if (ambiguous.length > 0) {
    fail(`these suites match more than one lane: ${ambiguous.map(entry => `${entry.rel} (${entry.lanes.join('|')})`).join(', ')}`)
    return
  }
  const violations = laneViolations(workspaceRoot)
  if (violations.length > 0) {
    fail(`the lane grammar is broken:\n${violations.map(v => `  ${v.rel} (${v.reason})`).join('\n')}`)
    return
  }
  // Whole-tree, not per-selection: a new round-named suite in an unselected lane must still fail.
  const baselinePath = path.join(workspaceRoot, 'checks', 'test', 'asset-discipline.baseline.json')
  const baselineExists = fs.existsSync(baselinePath)
  const baselinePresence = missingAssetDisciplineBaselineProblems({
    baselineExists,
    usingDefaultRoot: isDefaultRepoRoot(workspaceRoot, ROOT),
  })
  if (baselinePresence.length > 0) {
    fail(baselinePresence.join('\n'))
    return
  }
  if (baselineExists) {
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as AssetDisciplineBaseline
    const discipline = assetDisciplineProblems(workspaceRoot, baseline, {
      requireMeta: true,
      today: new Date().toISOString().slice(0, 10),
    })
    if (discipline.length > 0) {
      fail(`test assets must name the invariant they guard:\n${discipline.map(p => `  ${p}`).join('\n')}`)
      return
    }
    if (isDefaultRepoRoot(workspaceRoot, ROOT)) {
      const assetRel = 'checks/test/asset-discipline.baseline.json'
      const currentText = fs.readFileSync(baselinePath, 'utf8')
      const baselineAt = (
        ref: string,
      ): { readonly kind: 'absent' } | { readonly kind: 'ok'; readonly text: string } | { readonly kind: 'corrupt'; readonly reason: string } => {
        const shown = spawnSync('git', ['show', `${ref}:${assetRel}`], {
          cwd: ROOT,
          encoding: 'utf8',
          maxBuffer: 8 * 1024 * 1024,
        })
        if (shown.status !== 0 || typeof shown.stdout !== 'string') {
          const exists = spawnSync('git', ['cat-file', '-e', `${ref}:${assetRel}`], {
            cwd: ROOT,
            stdio: 'ignore',
          })
          return exists.status === 0
            ? { kind: 'corrupt', reason: `could not read asset-discipline baseline at ${ref}` }
            : { kind: 'absent' }
        }
        return { kind: 'ok', text: shown.stdout }
      }
      const head = baselineAt('HEAD')
      const parent = baselineAt('HEAD^')
      const growth = [
        ...(head.kind === 'corrupt' ? [head.reason] : []),
        ...(parent.kind === 'corrupt' ? [parent.reason] : []),
        ...(head.kind === 'ok' ? ratchetBaselineGrowthProblems(assetRel, head.text, currentText) : []),
        ...(head.kind === 'ok' && parent.kind === 'ok' ? ratchetBaselineGrowthProblems(assetRel, parent.text, head.text) : []),
        ...(head.kind === 'absent' && parent.kind === 'ok' ? ratchetBaselineGrowthProblems(assetRel, parent.text, currentText) : []),
      ]
      if (growth.length > 0) {
        fail(`test asset baseline grew — only reductions are allowed:\n${growth.map(p => `  ${p}`).join('\n')}`)
        return
      }
    }
  }

  if (options.list) {
    printList(byLane)
    return
  }

  const selected = options.all || options.lanes.length === 0
    ? LANES.map(lane => lane.id)
    : [...new Set(options.lanes)]
  const unknown = selected.filter(id => !LANES.some(lane => lane.id === id))
  if (unknown.length > 0) {
    fail(`unknown lane(s): ${unknown.join(', ')}`)
    return
  }

  if (options.coverage && !options.all && options.lanes.length > 0) {
    fail('--coverage runs the whole corpus; pass --all')
    return
  }
  if (options.coverage && options.repeat > 1) {
    fail('--repeat is a flake diagnostic, not a coverage mode; run them separately')
    return
  }

  const empty: TestLane[] = []
  for (const id of selected) {
    const lane = LANES.find(entry => entry.id === id)
    if (lane === undefined) {
      fail(`lane ${id} is not declared in LANES`)
      return
    }
    const count = byLane.get(id)?.length ?? 0
    if (count > 0) continue
    if (!lane.emptyOk) {
      fail(`lane ${id} has no suites; a lane that runs nothing is a configuration bug`)
      return
    }
    empty.push(lane)
  }
  if (empty.length > 0 && selected.length === 1 && !options.allowEmpty) {
    const lane = empty[0]
    if (lane) fail(`lane ${lane.id} has no suites yet (owner: ${lane.emptyOwner ?? lane.owner ?? ''}); pass --allow-empty to run it anyway`)
    return
  }

  // A lane that documents self-skip (the with-key `live` lane) keeps the run green without a key, but
  // the skip is printed afterwards so missing evidence never reads as passing evidence.
  const skipAllowed = selected.some(id => LANES.find(lane => lane.id === id)?.allowSkip === true)
  const targets = resolveTargets(files, byLane, selected, options.filters)
  if (targets.length === 0) {
    fail(options.filters.length > 0
      ? `filter matched 0 suites: ${options.filters.join(', ')}`
      : '0 suites selected — empty test run cannot pass')
    return
  }

  if (!options.allowSkipOnly) {
    const directiveProblems: string[] = []
    for (const rel of targets) {
      const content = fs.readFileSync(path.join(workspaceRoot, rel), 'utf8')
      directiveProblems.push(...testDirectiveProblems(rel, content))
    }
    if (directiveProblems.length > 0) {
      fail(`forbidden test directives found:\n${directiveProblems.map(p => `  ${p}`).join('\n')}`)
      return
    }
  }

  const builtProblems = builtPackageStalenessProblems(workspaceRoot, targets)
  if (builtProblems.length > 0) {
    fail(builtProblems.join('\n'))
    return
  }

  const skipAllowedFiles = new Set(
    selected
      .filter(id => LANES.find(lane => lane.id === id)?.allowSkip === true)
      .flatMap(id => byLane.get(id) ?? []),
  )
  const laneCounts = selected
    .filter(id => (byLane.get(id)?.length ?? 0) > 0)
    .map(id => `${id}=${byLane.get(id)?.length ?? 0}`)
    .join(' ')
  const reportDir = path.join(workspaceRoot, 'runtime', 'reports', 'test')
  // A pass must never leave an old failure report behind for the next failing run to upload.
  fs.rmSync(reportDir, { recursive: true, force: true })
  const repeat = options.repeat
  const reports: unknown[] = []
  const evaluations: VitestReportEvaluation[] = []
  const attemptExitCodes: number[] = []
  const priority = lowerProcessPriority()
  const maxWorkers = vitestWorkerBudget()
  const toolThreads = toolThreadBudget()
  if (!options.quiet) {
    const niceLabel = priority.effective !== undefined ? `nice=${priority.effective}` : `nice=${priority.reason}`
    process.stdout.write(
      `test: vitest maxWorkers=${maxWorkers} (availableParallelism=${os.availableParallelism()}; ${niceLabel}; `
      + 'ASSISTANT_TEST_WORKERS / VITEST_MAX_WORKERS overrides)\n',
    )
  }

  for (let attempt = 1; attempt <= repeat; attempt += 1) {
    if (repeat > 1) process.stdout.write(`\ntest: attempt ${attempt}/${repeat}\n`)
    fs.mkdirSync(TMP_ROOT, { recursive: true })
    const parentHome = fs.mkdtempSync(path.join(TMP_ROOT, 'assistant-runner-home-'))
    const reportPath = path.join(parentHome, 'vitest-report.json')
    const args = [
      'run',
      '--root',
      workspaceRoot,
      '--config',
      path.join(ROOT, 'vitest.config.ts'),
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${reportPath}`,
    ]
    // Always pass the validated worker budget: Vitest defaults to `availableParallelism() - 1`
    // forks, and child-spawning suites starve the shared host if left uncapped.
    args.push(`--maxWorkers=${maxWorkers}`)
    if (options.coverage) args.push('--coverage')
    if (options.shuffle) args.push('--sequence.shuffle')
    args.push(...targets)

    const started = Date.now()
    let status = 1
    let exitSignal: NodeJS.Signals | null = null
    let reportExists = false
    let report: unknown = null
    let captured = { stdout: '', stderr: '' }
    const childEnv: NodeJS.ProcessEnv = {
      ...buildBudgetedToolEnv(process.env, toolThreads),
      DSH_HOME: parentHome,
      ASSISTANT_VITEST_RUN_DIR: parentHome,
      TMPDIR: TMP_ROOT,
      TMP: TMP_ROOT,
      TEMP: TMP_ROOT,
    }
    // Vitest's internal config resolver overwrites resolved.maxWorkers with parseInt(process.env.VITEST_MAX_WORKERS),
    // turning invalid strings or '0' into NaN/0 and silently falling back to availableParallelism()-1.
    Reflect.deleteProperty(childEnv, 'VITEST_MAX_WORKERS')
    try {
      const result = spawnSync(VITEST_BIN, args, {
        cwd: workspaceRoot,
        encoding: 'utf8',
        stdio: options.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        env: childEnv,
      })
      status = result.status ?? 1
      exitSignal = result.signal
      if (options.quiet) {
        captured = { stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
      }
      reportExists = fs.existsSync(reportPath)
      if (reportExists) {
        try {
          report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
        } catch {
          report = null
        }
      }
    } finally {
      fs.rmSync(parentHome, { recursive: true, force: true })
      // Workers killed by pool shutdown may skip `process.on('exit')`, leaving empty
      // `assistant-test-home-*` dirs behind; reap stale ones (>10m) so parallel runs stay safe.
      const cutoffMs = Date.now() - 10 * 60_000
      try {
        for (const name of fs.readdirSync(TMP_ROOT)) {
          if (!name.startsWith('assistant-test-home-') && !name.startsWith('assistant-runner-home-')) continue
          const candidate = path.join(TMP_ROOT, name)
          try {
            const st = fs.lstatSync(candidate)
            if (st.mtimeMs < cutoffMs) fs.rmSync(candidate, { recursive: true, force: true })
          } catch {
            /* ignore race */
          }
        }
      } catch {
        /* ignore */
      }
    }

    const reportEval = evaluateVitestReport(report, targets, workspaceRoot, {
      allowSkipOnly:  options.allowSkipOnly,
      skipAllowedFiles,
    })
    reports.push(report)
    evaluations.push(reportEval)
    const wall = (Date.now() - started) / 1000

    const crashDiag = formatWorkerCrashDiagnostic({ status, signal: exitSignal, targets, reportExists })
    if (crashDiag !== undefined) {
      process.stderr.write(`test: ${crashDiag}\n`)
    }
    const passedAll = status === 0 && reportEval.ok

    if (options.quiet) {
      if (passedAll) {
        process.stdout.write(`✓ test: ${reportEval.executed} passed across ${targets.length} file(s) (${laneCounts}) in ${wall.toFixed(1)}s\n`)
      } else {
        dumpFailureOutput(captured, reportEval)
      }
    } else {
      if (!reportEval.ok) {
        for (const problem of reportEval.problems) {
          process.stderr.write(`test: ${problem}\n`)
        }
      }
      process.stdout.write(`\ntest: ${reportEval.executed} executed (${reportEval.passed} passed, ${reportEval.failed} failed) across ${targets.length} file(s) ${options.coverage ? 'with coverage ' : ''}${options.shuffle ? '(shuffled) ' : ''}(${laneCounts}) in ${wall.toFixed(1)}s\n`)
      const slowest = slowestVitestFiles(report, workspaceRoot)
      if (slowest.length > 0) {
        process.stdout.write(`test: slowest files: ${slowest.map(entry => `${entry.file} ${(entry.durationMs / 1000).toFixed(1)}s`).join(' · ')}\n`)
      }
    }

    if (!passedAll) {
      const saved = persistFailureReport({
        workspaceRoot,
        reportDir,
        attempt,
        report,
        status,
        signal: exitSignal,
        reportExists,
        targets,
        problems: reportEval.problems,
      })
      process.stdout.write(`test: ${saved.kind === 'crash' ? 'crash report' : 'failure report'} saved: ${saved.relPath}\n`)
    }

    if (skipAllowed && reportEval.skipped > 0) {
      process.stdout.write(`SKIP ${reportEval.skipped} suite(s)/case(s) in a self-skipping lane (no model evidence was collected)\n`)
    }
    attemptExitCodes.push(passedAll ? 0 : (status !== 0 ? status : 1))
  }

  if (repeat > 1) {
    const repeatSummary = summarizeRepeatOutcomes(reports, workspaceRoot)
    const last = evaluations[evaluations.length - 1]
    const missingPart = repeatSummary.missingAttempts > 0 ? `; missing-attempts ${repeatSummary.missingAttempts}` : ''
    process.stdout.write(
      `test: repeat ${repeat} attempt(s): first-attempt ${repeatSummary.firstAttemptPassed}/${repeatSummary.testCount} passed; `
      + `last-attempt ${last?.passed ?? 0}/${last?.executed ?? 0} passed; `
      + `pass^${repeat} ${repeatSummary.passAll}/${repeatSummary.testCount}; `
      + `flaky ${repeatSummary.flaky.length}; always-failed ${repeatSummary.alwaysFailed.length}${missingPart}\n`,
    )
    for (const name of repeatSummary.flaky.slice(0, 5)) process.stdout.write(`  flaky: ${name}\n`)
    for (const name of repeatSummary.alwaysFailed.slice(0, 5)) process.stdout.write(`  always-failed: ${name}\n`)
  }

  for (const lane of empty) {
    process.stdout.write(`SKIP lane ${lane.id}: no suites yet (owner: ${lane.emptyOwner ?? lane.owner ?? ''}); declared empty, not a pass\n`)
  }
  process.exitCode = attemptExitCodes.find(code => code !== 0) ?? 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
