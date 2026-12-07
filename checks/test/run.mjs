#!/usr/bin/env node
/**
 * The single repository test entry (`checks/test/run.mjs`).
 * Discovers `tests/**`, enforces lane grammar, pins a sealed
 * temporary `DSH_HOME` under `runtime/tmp/vitest/`, enforces real executed
 * test counts > 0 and anti-skip/suppression discipline, and runs Vitest on the
 * requested lane(s) or path filters.
 *
 * Usage:
 *   node checks/test/run.mjs --all
 *   node checks/test/run.mjs --lane spec
 *   node checks/test/run.mjs --lane checks
 *   node checks/test/run.mjs --quiet
 *   node checks/test/run.mjs --list
 *   node checks/test/run.mjs --coverage
 *   node checks/test/run.mjs tests/core
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LANES,
  discover,
  laneViolations,
  testDirectiveProblems,
} from './lanes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TMP_ROOT = path.join(ROOT, 'runtime', 'tmp', 'vitest');
const VITEST_BIN = path.join(ROOT, 'node_modules', '.bin', 'vitest');

function parse(argv) {
  /** @type {{ all: boolean, lanes: string[], coverage: boolean, list: boolean, allowEmpty: boolean, quiet: boolean, allowSkipOnly: boolean, root: string | undefined, filters: string[], help: boolean }} */
  const out = {
    all: false,
    lanes: [],
    coverage: false,
    list: false,
    allowEmpty: false,
    quiet: false,
    allowSkipOnly: false,
    root: undefined,
    filters: [],
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') out.all = true;
    else if (arg === '--coverage') out.coverage = true;
    else if (arg === '--list') out.list = true;
    else if (arg === '--allow-empty') out.allowEmpty = true;
    else if (arg === '--quiet' || arg === '-q') out.quiet = true;
    else if (arg === '--forbid-skip-only') out.allowSkipOnly = false;
    else if (arg === '--allow-skip-only') out.allowSkipOnly = true;
    else if (arg === '--root') {
      const rootDir = argv[i + 1];
      if (!rootDir || rootDir.startsWith('--')) throw new Error('--root needs a directory');
      out.root = path.resolve(rootDir);
      i += 1;
    } else if (arg === '--lane') {
      const lane = argv[i + 1];
      if (!lane || lane.startsWith('--')) throw new Error('--lane needs an id');
      out.lanes.push(lane);
      i += 1;
    } else if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--') {
      out.filters.push(...argv.slice(i + 1));
      break;
    } else if (arg.startsWith('-')) {
      throw new Error(`unknown argument: ${arg}`);
    } else {
      out.filters.push(arg);
    }
  }
  return out;
}

function fail(message) {
  process.stderr.write(`test: ${message}\n`);
  process.exitCode = 2;
}

function usage() {
  process.stdout.write([
    'usage: node checks/test/run.mjs [--all | --lane <id>]... [--quiet] [--coverage] [--list] [--allow-empty] [--forbid-skip-only | --allow-skip-only] [--root <dir>] [filters...]',
    `lanes: ${LANES.map((lane) => `${lane.id} (${lane.owner ?? lane.suffixes.join('|')})`).join(', ')}`,
    '',
  ].join('\n'));
}

function printList(byLane) {
  for (const lane of LANES) {
    const files = byLane.get(lane.id) ?? [];
    process.stdout.write(`${lane.id}: ${files.length} file(s) — ${lane.describe}\n`);
    for (const file of files) process.stdout.write(`  ${file}\n`);
  }
}

function resolveTargets(allFiles, byLane, selectedLanes, filters) {
  const laneFiles = selectedLanes.length === LANES.length
    ? allFiles.map((entry) => entry.rel)
    : selectedLanes.flatMap((id) => byLane.get(id) ?? []);
  if (filters.length === 0) return laneFiles;
  const normalized = filters.map((item) => item.replaceAll('\\', '/').replace(/\/+$/, ''));
  return laneFiles.filter((rel) => normalized.some((f) => rel === f || rel.startsWith(`${f}/`) || rel.includes(f)));
}

/**
 * Verify a Vitest JSON report against expected target files to defeat zero-test silent passes.
 * Per-file lane allowSkip (e.g. `live` without a key) never leaks to `checks` / `spec` / `e2e`.
 * @param {any} report
 * @param {readonly string[]} targets
 * @param {string} [workspaceRoot]
 * @param {{ allowSkipOnly?: boolean, skipAllowedFiles?: ReadonlySet<string> }} [options]
 */
export function evaluateVitestReport(report, targets, workspaceRoot = ROOT, options = {}) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Array<{ file: string, fullName: string, messages: string[] }>} */
  const failedTests = [];

  if (!report || typeof report !== 'object') {
    return {
      ok: false,
      executed: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      todo: 0,
      problems: ['Vitest JSON execution report is missing or invalid'],
      failedTests,
    };
  }

  const passed = typeof report.numPassedTests === 'number' ? report.numPassedTests : 0;
  const failed = typeof report.numFailedTests === 'number' ? report.numFailedTests : 0;
  const skipped = typeof report.numPendingTests === 'number' ? report.numPendingTests : 0;
  const todo = typeof report.numTodoTests === 'number' ? report.numTodoTests : 0;
  const executed = passed + failed;

  const allowGlobalSkip = options.allowSkipOnly === true;
  const skipAllowedFiles = options.skipAllowedFiles instanceof Set ? options.skipAllowedFiles : new Set();
  const isFileSkipAllowed = (rel) => allowGlobalSkip || skipAllowedFiles.has(rel);

  const results = Array.isArray(report.testResults) ? report.testResults : [];
  /** @type {Map<string, any>} */
  const byRel = new Map();
  let disallowedSkipped = 0;
  let disallowedTodo = 0;
  /** @type {string[]} */
  const disallowedSkipFiles = [];
  for (const suite of results) {
    const rawName = typeof suite?.name === 'string' ? suite.name : '';
    const rel = rawName ? path.relative(workspaceRoot, rawName).split(path.sep).join('/') : '';
    if (rel) byRel.set(rel, suite);
    const assertions = Array.isArray(suite?.assertionResults) ? suite.assertionResults : [];
    const suiteSkipAllowed = rel !== '' && isFileSkipAllowed(rel);
    let suiteHasDisallowedSkip = false;
    for (const item of assertions) {
      if (item?.status === 'failed') {
        failedTests.push({
          file: rel || rawName,
          fullName: String(item.fullName ?? item.title ?? '(unnamed test)'),
          messages: Array.isArray(item.failureMessages) ? item.failureMessages.map(String) : [],
        });
      } else if (!suiteSkipAllowed && (item?.status === 'pending' || item?.status === 'skipped')) {
        disallowedSkipped += 1;
        suiteHasDisallowedSkip = true;
      } else if (!suiteSkipAllowed && item?.status === 'todo') {
        disallowedTodo += 1;
        suiteHasDisallowedSkip = true;
      }
    }
    if (suiteHasDisallowedSkip && rel !== '') disallowedSkipFiles.push(rel);
  }

  const allTargetsSkipAllowed = targets.length > 0 && targets.every(isFileSkipAllowed);
  const skippedOnlyAllowed = (allowGlobalSkip || allTargetsSkipAllowed) && skipped > 0 && failed === 0;
  if (executed <= 0 && !skippedOnlyAllowed) {
    problems.push(`0 test cases executed (total=${String(report.numTotalTests ?? 0)}, skipped=${skipped}, todo=${todo}) — empty test run cannot pass`);
  }
  if (!allowGlobalSkip && (disallowedSkipped > 0 || disallowedTodo > 0 || (skipAllowedFiles.size === 0 && (skipped > 0 || todo > 0)))) {
    const reportedSkipped = disallowedSkipped > 0 ? disallowedSkipped : skipped;
    const reportedTodo = disallowedTodo > 0 ? disallowedTodo : todo;
    problems.push(`skipped/todo tests are forbidden without --allow-skip-only (skipped=${reportedSkipped}, todo=${reportedTodo})`);
    for (const file of disallowedSkipFiles) {
      problems.push(`${file}: skipped/todo tests are forbidden without --allow-skip-only`);
    }
  }

  for (const rel of targets) {
    const suite = byRel.get(rel);
    const assertions = Array.isArray(suite?.assertionResults) ? suite.assertionResults : [];
    const fileExecuted = assertions.filter((a) => a?.status === 'passed' || a?.status === 'failed').length;
    const fileSkipped = assertions.filter((a) => a?.status === 'pending' || a?.status === 'skipped').length;
    const fileAllowsSkip = isFileSkipAllowed(rel);
    if (fileExecuted <= 0 && !(fileAllowsSkip && fileSkipped > 0 && failed === 0)) {
      problems.push(`${rel}: 0 test cases executed in suite`);
    }
  }

  if (report.success !== true && failedTests.length === 0 && problems.length === 0) {
    problems.push('Vitest exited without success=true');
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
  };
}

function dumpFailureOutput(result, reportEval) {
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (reportEval.failedTests.length > 0) {
    process.stderr.write('\ntest: failing assertions:\n');
    for (const item of reportEval.failedTests) {
      process.stderr.write(`  FAIL ${item.file} > ${item.fullName}\n`);
      for (const msg of item.messages) {
        process.stderr.write(`${msg}\n`);
      }
    }
  }
  for (const problem of reportEval.problems) {
    process.stderr.write(`test: ${problem}\n`);
  }
}

const BUILT_ARTIFACT_REL_PATHS = [
  'packages/dsh-smart-assistant/lib/index.js',
  'packages/dsh-smart-assistant/lib/index.d.ts',
  'packages/dsh-smart-assistant/lib/roster.js',
  'packages/dsh-smart-assistant/lib/roster.d.ts',
  'packages/dsh-smart-assistant/lib/client/index.js',
];

const BUILT_INPUT_FILES = [
  'packages/dsh-smart-assistant/package.json',
  'packages/dsh-smart-assistant/tsdown.config.ts',
  'packages/dsh-smart-assistant/tsdown.node.config.ts',
];

const BUILT_INPUT_DIRS = [
  'packages/cabinet-core/src',
  'packages/dsh-smart-assistant/src',
];

function newestInputMtime(rootDir) {
  let max = 0;
  const visitDir = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visitDir(full);
      else max = Math.max(max, fs.statSync(full).mtimeMs);
    }
  };
  for (const rel of BUILT_INPUT_FILES) {
    const full = path.join(rootDir, rel);
    if (fs.existsSync(full)) max = Math.max(max, fs.statSync(full).mtimeMs);
  }
  for (const rel of BUILT_INPUT_DIRS) visitDir(path.join(rootDir, rel));
  return max;
}

/**
 * Detect missing or stale built `lib/` outputs before running tests that load built artifacts
 * (`tests/composition/*` and `tests/client/slot-runtime-integration.spec.ts`).
 * @param {string} rootDir
 * @param {string[]} targets
 * @returns {string[]}
 */
export function builtPackageStalenessProblems(rootDir, targets) {
  const needsBuiltPackage = targets.some(
    (rel) => rel.startsWith('tests/composition/')
      || rel === 'tests/client/slot-runtime-integration.spec.ts'
      || rel === 'tests/client/assembled-web-boot.spec.ts',
  );
  if (!needsBuiltPackage) return [];

  const problems = [];
  let oldestBuilt = Number.POSITIVE_INFINITY;
  for (const rel of BUILT_ARTIFACT_REL_PATHS) {
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      problems.push(`${rel} is missing — run \`pnpm build\` first`);
      continue;
    }
    oldestBuilt = Math.min(oldestBuilt, fs.statSync(full).mtimeMs);
  }
  if (problems.length > 0) return problems;

  const srcNewest = newestInputMtime(rootDir);
  if (srcNewest > oldestBuilt) {
    problems.push('packages/dsh-smart-assistant/lib/ has stale artifacts older than src/ or build config — run `pnpm build` first');
  }
  return problems;
}

/**
 * Summarize abnormal Vitest child/worker exits (signal, OOM, missing JSON report).
 * @param {{ status: number | null, signal: NodeJS.Signals | null, targets: readonly string[], reportExists: boolean }} info
 * @returns {string | undefined}
 */
export function formatWorkerCrashDiagnostic({ status, signal, targets, reportExists }) {
  if (signal === null && reportExists && status === 0) return undefined;
  if (signal === null && reportExists) return undefined;
  return JSON.stringify({
    event: 'vitest_worker_abnormal_exit',
    status,
    signal,
    reportExists,
    targetCount: targets.length,
    sampleTargets: targets.slice(0, 8),
  });
}

function main() {
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    usage();
    return;
  }
  if (options.help) {
    usage();
    return;
  }

  const workspaceRoot = options.root ?? ROOT;
  const { byLane, orphans, ambiguous, files } = discover(workspaceRoot);
  if (orphans.length > 0) {
    fail(`these suites match no lane: ${orphans.join(', ')}`);
    return;
  }
  if (ambiguous.length > 0) {
    fail(`these suites match more than one lane: ${ambiguous.map((entry) => `${entry.rel} (${entry.lanes.join('|')})`).join(', ')}`);
    return;
  }
  const violations = laneViolations(workspaceRoot);
  if (violations.length > 0) {
    fail(`the lane grammar is broken:\n${violations.map((v) => `  ${v.rel} (${v.reason})`).join('\n')}`);
    return;
  }

  if (options.list) {
    printList(byLane);
    return;
  }

  const selected = options.all || options.lanes.length === 0
    ? LANES.map((lane) => lane.id)
    : [...new Set(options.lanes)];
  const unknown = selected.filter((id) => !LANES.some((lane) => lane.id === id));
  if (unknown.length > 0) {
    fail(`unknown lane(s): ${unknown.join(', ')}`);
    return;
  }

  if (options.coverage && !options.all && options.lanes.length > 0) {
    fail('--coverage runs the whole corpus; pass --all');
    return;
  }

  /** @type {Array<typeof LANES[number]>} */
  const empty = [];
  for (const id of selected) {
    const lane = LANES.find((entry) => entry.id === id);
    if (lane === undefined) {
      fail(`lane ${id} is not declared in LANES`);
      return;
    }
    const count = byLane.get(id)?.length ?? 0;
    if (count > 0) continue;
    if (!lane.emptyOk) {
      fail(`lane ${id} has no suites; a lane that runs nothing is a configuration bug`);
      return;
    }
    empty.push(lane);
  }
  if (empty.length > 0 && selected.length === 1 && !options.allowEmpty) {
    const lane = empty[0];
    fail(`lane ${lane.id} has no suites yet (owner: ${lane.emptyOwner}); pass --allow-empty to run it anyway`);
    return;
  }

  // A lane that documents self-skip (the with-key `live` lane) keeps the run green without a key, but
  // the skip is printed afterwards so missing evidence never reads as passing evidence.
  const skipAllowed = selected.some((id) => LANES.find((lane) => lane.id === id)?.allowSkip === true);
  const targets = resolveTargets(files, byLane, selected, options.filters);
  if (targets.length === 0) {
    fail(options.filters.length > 0
      ? `filter matched 0 suites: ${options.filters.join(', ')}`
      : '0 suites selected — empty test run cannot pass');
    return;
  }

  if (!options.allowSkipOnly) {
    const directiveProblems = [];
    for (const rel of targets) {
      const content = fs.readFileSync(path.join(workspaceRoot, rel), 'utf8');
      directiveProblems.push(...testDirectiveProblems(rel, content));
    }
    if (directiveProblems.length > 0) {
      fail(`forbidden test directives found:\n${directiveProblems.map((p) => `  ${p}`).join('\n')}`);
      return;
    }
  }

  const builtProblems = builtPackageStalenessProblems(workspaceRoot, targets);
  if (builtProblems.length > 0) {
    fail(builtProblems.join('\n'));
    return;
  }

  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const parentHome = fs.mkdtempSync(path.join(TMP_ROOT, 'assistant-runner-home-'));
  const reportPath = path.join(parentHome, 'vitest-report.json');
  const args = [
    'run',
    '--root',
    workspaceRoot,
    '--config',
    path.join(ROOT, 'vitest.config.ts'),
    '--reporter=default',
    '--reporter=json',
    `--outputFile.json=${reportPath}`,
  ];
  if (options.coverage) args.push('--coverage');
  args.push(...targets);

  const started = Date.now();
  let status = 1;
  /** @type {NodeJS.Signals | null} */
  let exitSignal = null;
  let reportExists = false;
  let report = null;
  let captured = { stdout: '', stderr: '' };
  try {
    const result = spawnSync(VITEST_BIN, args, {
      cwd: workspaceRoot,
      encoding: 'utf8',
      stdio: options.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      env: {
        ...process.env,
        DSH_HOME: parentHome,
        ASSISTANT_VITEST_RUN_DIR: parentHome,
        TMPDIR: TMP_ROOT,
        TMP: TMP_ROOT,
        TEMP: TMP_ROOT,
      },
    });
    status = result.status ?? 1;
    exitSignal = result.signal;
    if (options.quiet) {
      captured = { stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
    }
    reportExists = fs.existsSync(reportPath);
    if (reportExists) {
      try {
        report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      } catch {
        report = null;
      }
    }
  } finally {
    fs.rmSync(parentHome, { recursive: true, force: true });
    // Workers killed by pool shutdown may skip `process.on('exit')`, leaving empty
    // `assistant-test-home-*` dirs behind; reap stale ones (>10m) so parallel runs stay safe.
    const cutoffMs = Date.now() - 10 * 60_000;
    try {
      for (const name of fs.readdirSync(TMP_ROOT)) {
        if (!name.startsWith('assistant-test-home-') && !name.startsWith('assistant-runner-home-')) continue;
        const candidate = path.join(TMP_ROOT, name);
        try {
          const st = fs.lstatSync(candidate);
          if (st.mtimeMs < cutoffMs) fs.rmSync(candidate, { recursive: true, force: true });
        } catch {
          /* ignore race */
        }
      }
    } catch {
      /* ignore */
    }
  }

  const skipAllowedFiles = new Set(
    selected
      .filter((id) => LANES.find((lane) => lane.id === id)?.allowSkip === true)
      .flatMap((id) => byLane.get(id) ?? []),
  );
  const reportEval = evaluateVitestReport(report, targets, workspaceRoot, {
    allowSkipOnly: options.allowSkipOnly === true,
    skipAllowedFiles,
  });
  const wall = (Date.now() - started) / 1000;
  const laneCounts = selected
    .filter((id) => (byLane.get(id)?.length ?? 0) > 0)
    .map((id) => `${id}=${byLane.get(id)?.length ?? 0}`)
    .join(' ');

  const crashDiag = formatWorkerCrashDiagnostic({ status, signal: exitSignal, targets, reportExists });
  if (crashDiag !== undefined) {
    process.stderr.write(`test: ${crashDiag}\n`);
  }
  const passedAll = status === 0 && reportEval.ok;

  if (options.quiet) {
    if (passedAll) {
      process.stdout.write(`✓ test: ${reportEval.executed} passed across ${targets.length} file(s) (${laneCounts}) in ${wall.toFixed(1)}s\n`);
    } else {
      dumpFailureOutput(captured, reportEval);
    }
  } else {
    if (!reportEval.ok) {
      for (const problem of reportEval.problems) {
        process.stderr.write(`test: ${problem}\n`);
      }
    }
    process.stdout.write(`\ntest: ${reportEval.executed} executed (${reportEval.passed} passed, ${reportEval.failed} failed) across ${targets.length} file(s) ${options.coverage ? 'with coverage ' : ''}(${laneCounts}) in ${wall.toFixed(1)}s\n`);
  }

  if (skipAllowed && reportEval.skipped > 0) {
    process.stdout.write(`SKIP ${reportEval.skipped} suite(s)/case(s) in a self-skipping lane (no model evidence was collected)\n`);
  }

  for (const lane of empty) {
    process.stdout.write(`SKIP lane ${lane.id}: no suites yet (owner: ${lane.emptyOwner}); declared empty, not a pass\n`);
  }
  process.exitCode = passedAll ? 0 : (status !== 0 ? status : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
