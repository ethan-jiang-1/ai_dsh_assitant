/**
 * Zero-dependency Vitest JSON report evaluator, trailing CLI arg helper, and stale temp-home
 * reaper shared by `checks/test/run.ts` and `checks/test/tdd.ts`.
 */
import fs from 'node:fs'
import path from 'node:path'

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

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
 * Shared handler for `--help`, `--`, unknown flags, and positional filter arguments.
 * Returns the next loop index (caller increments by 1) or `'break'` when `--` consumed the rest.
 */
export function consumeCommonTestArg(
  argv: readonly string[],
  index: number,
  out: { help: boolean; filters: string[] },
): number | 'break' {
  const arg = argv[index] ?? ''
  if (arg === '--help' || arg === '-h') {
    out.help = true
    return index
  }
  if (arg === '--') {
    out.filters.push(...argv.slice(index + 1))
    return 'break'
  }
  if (arg.startsWith('-')) {
    throw new Error(`unknown argument: ${arg}`)
  }
  out.filters.push(arg)
  return index
}

/**
 * Verify a Vitest JSON report against expected target files to defeat zero-test silent passes.
 * Per-file lane allowSkip (e.g. `live` without a key) never leaks to `checks` / `spec` / `e2e`.
 */
export function evaluateVitestReport(
  report: unknown,
  targets: readonly string[],
  workspaceRoot: string,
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

/** Reap stale per-run temporary homes (>10m) left behind by aborted/killed Vitest children. */
export function reapStaleVitestHomes(tmpRoot: string): void {
  const cutoffMs = Date.now() - 10 * 60_000
  try {
    for (const name of fs.readdirSync(tmpRoot)) {
      if (
        !name.startsWith('assistant-test-home-')
        && !name.startsWith('assistant-runner-home-')
        && !name.startsWith('tdd-home-')
      ) continue
      const candidate = path.join(tmpRoot, name)
      try {
        if (fs.lstatSync(candidate).mtimeMs < cutoffMs) fs.rmSync(candidate, { recursive: true, force: true })
      } catch {
        /* ignore race */
      }
    }
  } catch {
    /* ignore */
  }
}
