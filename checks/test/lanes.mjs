import fs from 'node:fs';
import path from 'node:path';

/**
 * The test lane grammar: one file belongs to exactly one lane, and the suffix
 * names the evidence.
 *
 * - `checks`: repository policy tests under `tests/checks/<family>/*.test.mjs`
 * - `spec`: in-process product/contract specs (`*.spec.{ts,mjs}`, no `child_process`)
 * - `e2e`: suites that spawn a child process (`*.e2e.{ts,mjs}`)
 * - `entry`: real browser/host/tarball entry suites (`*.entry.{ts,mjs}`)
 */
export const LANES = [
  {
    id: 'checks',
    describe: 'the repository policy tests (gates, tools, probes)',
    owner: 'tests/checks/',
    suffix: '.test.mjs',
    suffixes: ['.test.mjs', '.test.ts'],
    required: true,
  },
  {
    id: 'spec',
    describe: 'in-process; no child process',
    suffixes: ['.spec.ts', '.spec.mjs'],
    required: true,
  },
  {
    id: 'e2e',
    describe: 'spawns a child process',
    suffixes: ['.e2e.ts', '.e2e.mjs'],
    required: true,
    emptyOk: true,
    emptyOwner: 'phase-2-e2e',
  },
  {
    id: 'entry',
    describe: 'real browser, host, or tarball',
    suffixes: ['.entry.ts', '.entry.mjs'],
    required: true,
    emptyOk: true,
    emptyOwner: 'client-entry-lane',
  },
];

export const PRELOAD = 'checks/test/preload.mjs';

/** Every suffix the walker collects; sorted longest-first. */
export const SUFFIXES = LANES.flatMap((lane) => lane.suffixes).sort((a, b) => b.length - a.length);

const CHILD_PROCESS = /from\s+['"](?:node:)?child_process['"]|import\(\s*['"](?:node:)?child_process['"]\s*\)/;

/**
 * Strip JavaScript/TypeScript comments while preserving string, template, and regex literals.
 */
export function stripComments(text) {
  const s = String(text);
  let out = '';
  let state = 'code';
  let regexCharClass = false;
  let prev = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    const next = s[i + 1];
    if (state === 'code') {
      if (c === '/' && next === '/') {
        state = 'line-comment';
        i += 1;
        continue;
      }
      if (c === '/' && next === '*') {
        state = 'block-comment';
        i += 1;
        continue;
      }
      if (c === "'") state = 'single';
      else if (c === '"') state = 'double';
      else if (c === '`') state = 'template';
      else if (c === '/' && (prev === '' || /[=(:,;![?&|{}\n]/.test(prev))) {
        state = 'regex';
        regexCharClass = false;
      }
      out += c;
      if (!/[ \t]/.test(c)) prev = c;
    } else if (state === 'line-comment') {
      if (c === '\n') {
        out += '\n';
        prev = '\n';
        state = 'code';
      }
    } else if (state === 'block-comment') {
      if (c === '*' && next === '/') {
        i += 1;
        state = 'code';
      } else if (c === '\n') {
        out += '\n';
      }
    } else if (state === 'regex') {
      out += c;
      if (c === '\\') {
        out += s[i + 1] ?? '';
        i += 1;
      } else if (c === '[') {
        regexCharClass = true;
      } else if (c === ']' && regexCharClass) {
        regexCharClass = false;
      } else if (c === '/' && !regexCharClass) {
        state = 'code';
        prev = '/';
      }
    } else {
      out += c;
      if (c === '\\') {
        out += s[i + 1] ?? '';
        i += 1;
      } else if (
        (state === 'single' && c === "'")
        || (state === 'double' && c === '"')
        || (state === 'template' && c === '`')
      ) {
        state = 'code';
        prev = c;
      }
    }
  }
  return out;
}

export function isSuiteFile(name) {
  return SUFFIXES.some((suffix) => name.endsWith(suffix));
}

export function spawnsProcess(text) {
  return CHILD_PROCESS.test(text);
}

/**
 * Assign one repo-relative POSIX path (`tests/...`) to a lane.
 */
export function assignLane(rel) {
  const file = String(rel).split(path.sep).join('/');
  const owned = LANES.filter((lane) => lane.owner && file.startsWith(lane.owner));
  if (owned.length === 1) return { lane: owned[0] };
  if (owned.length > 1) return { lane: null, ambiguous: owned.map((lane) => lane.id) };

  const matching = LANES
    .filter((lane) => !lane.owner && lane.suffixes.some((suffix) => file.endsWith(suffix)))
    .sort((a, b) => Math.max(...b.suffixes.map((s) => s.length)) - Math.max(...a.suffixes.map((s) => s.length)));
  if (matching.length === 0) return { lane: null, orphan: true };
  return { lane: matching[0] };
}

function walkTests(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (dir === path.join(root, 'tests') && (entry.name === 'fixtures' || entry.name === 'helpers')) continue;
        walk(full);
      } else if (isSuiteFile(entry.name)) {
        out.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  const tests = path.join(root, 'tests');
  if (fs.existsSync(tests)) walk(tests);
  return out.sort();
}

export function discover(root) {
  const files = [];
  /** @type {Map<string, string[]>} */
  const byLane = new Map(LANES.map((lane) => /** @type {[string, string[]]} */ ([lane.id, []])));
  const orphans = [];
  const ambiguous = [];
  for (const rel of walkTests(root)) {
    const placed = assignLane(rel);
    // `lane === null` is the "no unique lane" state; `orphan` / `ambiguous` say which. Guards on the
    // nullable field (not on the optional flags) are what keep the two branches honest — checking
    // `placed.orphan` alone narrows nothing, and a null lane would reach `.id` as a runtime crash.
    if (placed.lane === null) {
      if (placed.orphan) {
        orphans.push(rel);
        continue;
      }
      if (placed.ambiguous) {
        ambiguous.push({ rel, lanes: placed.ambiguous });
        continue;
      }
      throw new Error(`lanes: ${rel} has no lane and no reason — assignLane returned an impossible state`);
    }
    const bucket = byLane.get(placed.lane.id);
    if (bucket === undefined) throw new Error(`lanes: ${rel} resolves to lane ${placed.lane.id}, which LANES does not declare`);
    files.push({ rel, lane: placed.lane.id });
    bucket.push(rel);
  }
  return { files, byLane, orphans, ambiguous };
}

export function misdeclaration(rel, text) {
  const lane = assignLane(rel).lane;
  if (!lane) return null;
  if (lane.id === 'checks' && !String(rel).endsWith('.test.mjs')) {
    return 'a checks suite must end .test.mjs';
  }
  const body = stripComments(text);
  if (lane.id === 'spec') {
    if (CHILD_PROCESS.test(body)) return 'imports child_process';
    return null;
  }
  if (lane.id === 'e2e' && !spawnsProcess(body)) return 'does not spawn a child process';
  return null;
}

export function laneViolations(root) {
  const out = [];
  for (const rel of walkTests(root)) {
    const reason = misdeclaration(rel, fs.readFileSync(path.join(root, rel), 'utf8'));
    if (reason) out.push({ rel, reason });
  }
  return out;
}

export function laneOf(rel) {
  const normalized = String(rel).split(path.sep).join('/');
  const relFromTests = normalized.startsWith('tests/') ? normalized : `tests/${normalized}`;
  const placed = assignLane(relFromTests);
  return placed.lane ? placed.lane.id : null;
}

/** Count static test cases (`it`, `it.each`, `test`, `test.each`, etc.) with comments stripped. */
export function testCount(text) {
  return (stripComments(text).match(/\b(?:it|test)(?:\.(?:each|for))?\s*\(/g) ?? []).length;
}

export const SUITE_CENSUS = 'checks/test/suite-census.json';

function readCensus(root) {
  const file = path.join(root, SUITE_CENSUS);
  if (!fs.existsSync(file)) return { error: `missing tracked suite census: ${SUITE_CENSUS}` };
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return { error: `invalid tracked suite census: ${error.message}` };
  }
  if (!value || value.schema !== 2 || !value.suites || typeof value.suites !== 'object' || Array.isArray(value.suites)) {
    return { error: 'invalid tracked suite census: expected schema 2 and a suites object; run pnpm test:census' };
  }
  for (const [rel, entry] of Object.entries(value.suites)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
      || typeof entry.lane !== 'string' || entry.lane === ''
      || !Number.isInteger(entry.tests) || entry.tests < 0) {
      return { error: `invalid tracked suite census entry for ${rel}: expected { lane, tests }; run pnpm test:census` };
    }
  }
  return { suites: value.suites };
}

export function censusErrors(root) {
  const loaded = readCensus(root);
  if (loaded.error) return [loaded.error];
  const live = new Map(discover(root).files.map((entry) => [entry.rel, entry.lane]));
  const census = loaded.suites;
  const errors = [];
  for (const [rel, entry] of Object.entries(census)) {
    const liveLane = live.get(rel);
    if (!liveLane) {
      errors.push(`suite missing from the live tree: ${rel} (lane ${entry.lane}); restore it or run pnpm test:census`);
      continue;
    }
    if (liveLane !== entry.lane) {
      errors.push(`suite changed lane: ${rel} (census ${entry.lane}, live ${liveLane}); run pnpm test:census to accept the move`);
    }
    const count = testCount(fs.readFileSync(path.join(root, rel), 'utf8'));
    if (entry.tests !== count) {
      errors.push(`suite test count changed: ${rel} (census ${entry.tests}, live ${count}); run pnpm test:census`);
    }
  }
  for (const [rel, lane] of live) {
    if (!Object.hasOwn(census, rel)) {
      errors.push(`suite is not in the tracked census: ${rel} (lane ${lane}); run pnpm test:census`);
    }
  }
  return errors;
}

export function writeCensus(root) {
  const { files } = discover(root);
  const suites = {};
  let totalStaticTests = 0;
  for (const entry of files) {
    const tests = testCount(fs.readFileSync(path.join(root, entry.rel), 'utf8'));
    totalStaticTests += tests;
    suites[entry.rel] = {
      lane: entry.lane,
      tests,
    };
  }
  const file = path.join(root, SUITE_CENSUS);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ schema: 2, totalSuites: files.length, totalStaticTests, suites }, null, 2)}\n`, 'utf8');
  return { file, count: files.length, totalStaticTests };
}
