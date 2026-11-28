#!/usr/bin/env node
/**
 * The single repository test entry (`checks/test/run.mjs`).
 * Discovers `tests/**`, enforces lane grammar & suite census, pins a sealed
 * temporary `DSH_HOME` under `runtime/tmp/vitest/`, and runs Vitest on the
 * requested lane(s) or path filters.
 *
 * Usage:
 *   node checks/test/run.mjs --all
 *   node checks/test/run.mjs --lane spec
 *   node checks/test/run.mjs --lane checks
 *   node checks/test/run.mjs --list
 *   node checks/test/run.mjs --coverage
 *   node checks/test/run.mjs tests/domain
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LANES,
  discover,
  laneViolations,
} from './lanes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TMP_ROOT = path.join(ROOT, 'runtime', 'tmp', 'vitest');
const VITEST_BIN = path.join(ROOT, 'node_modules', '.bin', 'vitest');

function parse(argv) {
  /** @type {{ all: boolean, lanes: string[], coverage: boolean, list: boolean, allowEmpty: boolean, filters: string[], help: boolean }} */
  const out = { all: false, lanes: [], coverage: false, list: false, allowEmpty: false, filters: [], help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') out.all = true;
    else if (arg === '--coverage') out.coverage = true;
    else if (arg === '--list') out.list = true;
    else if (arg === '--allow-empty') out.allowEmpty = true;
    else if (arg === '--lane') {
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
    'usage: node checks/test/run.mjs [--all | --lane <id>]... [--coverage] [--list] [--allow-empty] [filters...]',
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

function main() {
  let options;
  try {
    options = parse(process.argv.slice(2));
  } catch (error) {
    fail(error.message);
    usage();
    return;
  }
  if (options.help) {
    usage();
    return;
  }

  const { byLane, orphans, ambiguous, files } = discover(ROOT);
  if (orphans.length > 0) {
    fail(`these suites match no lane: ${orphans.join(', ')}`);
    return;
  }
  if (ambiguous.length > 0) {
    fail(`these suites match more than one lane: ${ambiguous.map((entry) => `${entry.rel} (${entry.lanes.join('|')})`).join(', ')}`);
    return;
  }
  const violations = laneViolations(ROOT);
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

  const targets = resolveTargets(files, byLane, selected, options.filters);
  if (targets.length === 0 && options.filters.length > 0) {
    fail(`filter matched 0 suites: ${options.filters.join(', ')}`);
    return;
  }

  const needsBuiltPackage = targets.some((rel) => rel.startsWith('tests/composition/'));
  const builtEntry = path.join(ROOT, 'packages', 'dsh-smart-assistant', 'lib', 'index.js');
  if (needsBuiltPackage && !fs.existsSync(builtEntry)) {
    fail('packages/dsh-smart-assistant/lib/index.js is missing — run `pnpm build` first');
    return;
  }

  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const parentHome = fs.mkdtempSync(path.join(TMP_ROOT, 'assistant-runner-home-'));
  const args = ['run', '--config', 'vitest.config.ts'];
  if (options.coverage) args.push('--coverage');
  args.push(...targets);

  const started = Date.now();
  let status = 1;
  try {
    const result = spawnSync(VITEST_BIN, args, {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        DSH_HOME: parentHome,
        TMPDIR: TMP_ROOT,
        TMP: TMP_ROOT,
        TEMP: TMP_ROOT,
      },
    });
    status = result.status ?? 1;
  } finally {
    fs.rmSync(parentHome, { recursive: true, force: true });
  }

  const wall = (Date.now() - started) / 1000;
  const laneCounts = selected
    .filter((id) => (byLane.get(id)?.length ?? 0) > 0)
    .map((id) => `${id}=${byLane.get(id)?.length ?? 0}`)
    .join(' ');
  process.stdout.write(`\ntest: ${targets.length} file(s) ${options.coverage ? 'with coverage ' : ''}(${laneCounts}) in ${wall.toFixed(1)}s\n`);
  for (const lane of empty) {
    process.stdout.write(`SKIP lane ${lane.id}: no suites yet (owner: ${lane.emptyOwner}); declared empty, not a pass\n`);
  }
  process.exitCode = status;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
