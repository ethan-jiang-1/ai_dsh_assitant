import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { validateRatchetBaselineMeta, type RatchetBaselineMeta } from '../gates/shared.ts'
import { regexDirectiveProblems, stripComments, stripNonCode } from './scan-code.ts'
export { assetDisciplineGrowthProblems } from '../gates/ratchet-growth.ts'
export { stripComments, stripNonCode }

export interface TestLane {
  readonly id: string
  readonly describe: string
  readonly owner?: string
  readonly suffix?: string
  readonly suffixes: readonly string[]
  readonly required: boolean
  readonly defaultRun?: boolean
  readonly allowSkip?: boolean
  readonly emptyOk?: boolean
  readonly emptyOwner?: string
}

/**
 * The test lane grammar: one file belongs to exactly one lane, and the suffix
 * names the evidence.
 *
 * - `checks`: repository policy tests under `tests/checks/<family>/*.test.ts`
 * - `spec`: in-process product/contract specs (`*.spec.{ts,tsx}`, no `child_process`)
 * - `e2e`: suites that spawn a child process (`*.e2e.ts`)
 * - `live`: with-key real-model smoke under `tests/live/*.live.e2e.ts`
 *   (uses DSH native `.credentials.yaml` or `DEEPSEEK_API_KEY`; self-skips when unconfigured)
 */
export const LANES: readonly TestLane[] = [
  {
    id: 'checks',
    describe: 'the repository policy tests (gates, tools, probes)',
    owner: 'tests/checks/',
    suffix: '.test.ts',
    suffixes: ['.test.ts'],
    required: true,
  },
  {
    id: 'gate-sampling',
    describe: 'end-to-end sampling-layer gate probes (runs in pnpm check:ci and pnpm test:gate-sampling)',
    owner: 'tests/checks/gate-sampling.test.ts',
    suffix: '.test.ts',
    suffixes: ['.test.ts'],
    required: true,
    defaultRun: false,
  },
  {
    id: 'spec',
    describe: 'in-process; no child process',
    suffixes: ['.spec.ts', '.spec.tsx'],
    required: true,
  },
  {
    id: 'e2e',
    describe: 'spawns a child process',
    suffixes: ['.e2e.ts'],
    required: true,
  },
  {
    id: 'live',
    describe: 'real-model smoke via DSH native credentials (.credentials.yaml) or DEEPSEEK_API_KEY; self-skips when unconfigured',
    owner: 'tests/live/',
    suffix: '.live.e2e.ts',
    suffixes: ['.live.e2e.ts'],
    required: false,
    // Skipping is the documented keyless behaviour here, so the runner must not fail the lane on it —
    // but it must still print the skip so the empty evidence is visible (docs/testing.md §七).
    allowSkip: true,
  },
]

export const PRELOAD = 'checks/test/preload.ts'

/** Every suffix the walker collects; sorted longest-first. */
export const SUFFIXES = LANES.flatMap(lane => lane.suffixes).sort((a, b) => b.length - a.length)

const CHILD_PROCESS = /from\s+['"](?:node:)?child_process['"]|import\(\s*['"](?:node:)?child_process['"]\s*\)/

export function isSuiteFile(name: string): boolean {
  return SUFFIXES.some(suffix => name.endsWith(suffix))
}

export function spawnsProcess(text: string): boolean {
  return CHILD_PROCESS.test(text)
}

export type LaneAssignment =
  | { readonly lane: TestLane; readonly orphan?: undefined; readonly ambiguous?: undefined }
  | { readonly lane: null; readonly orphan: true; readonly ambiguous?: undefined }
  | { readonly lane: null; readonly orphan?: undefined; readonly ambiguous: readonly string[] }

/**
 * Assign one repo-relative POSIX path (`tests/...`) to a lane.
 */
export function assignLane(rel: string): LaneAssignment {
  const file = rel.split(path.sep).join('/')
  const owned = LANES
    .filter(lane => lane.owner && (lane.owner.endsWith('/') ? file.startsWith(lane.owner) : file === lane.owner))
    .sort((a, b) => (b.owner?.length ?? 0) - (a.owner?.length ?? 0))
  const longest = owned[0]?.owner?.length ?? 0
  const topOwned = owned.filter(lane => (lane.owner?.length ?? 0) === longest)
  if (topOwned.length === 1 && topOwned[0] !== undefined) return { lane: topOwned[0] }
  if (topOwned.length > 1) return { lane: null, ambiguous: topOwned.map(lane => lane.id) }

  const matching = LANES
    .filter(lane => !lane.owner && lane.suffixes.some(suffix => file.endsWith(suffix)))
    .sort((a, b) => Math.max(...b.suffixes.map(s => s.length)) - Math.max(...a.suffixes.map(s => s.length)))
  const first = matching[0]
  if (first === undefined) return { lane: null, orphan: true }
  return { lane: first }
}

function walkTestsTree(
  root: string,
  options: { readonly includeHelpers: boolean; readonly includeFile: (name: string) => boolean },
): string[] {
  const out: string[] = []
  const testsRoot = path.join(root, 'tests')
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        const skipTop = dir === testsRoot && (entry.name === 'fixtures' || (!options.includeHelpers && entry.name === 'helpers'))
        if (skipTop) continue
        walk(full)
      } else if (options.includeFile(entry.name)) {
        out.push(path.relative(root, full).split(path.sep).join('/'))
      }
    }
  }
  if (fs.existsSync(testsRoot)) walk(testsRoot)
  return out.sort()
}

function walkTestCodeFiles(root: string): string[] {
  return walkTestsTree(root, { includeHelpers: true, includeFile: name => /\.tsx?$/u.test(name) })
}

function walkTests(root: string): string[] {
  return walkTestsTree(root, { includeHelpers: false, includeFile: isSuiteFile })
}

export function discover(root: string): {
  files: Array<{ rel: string; lane: string }>
  byLane: Map<string, string[]>
  orphans: string[]
  ambiguous: Array<{ rel: string; lanes: readonly string[] }>
} {
  const files: Array<{ rel: string; lane: string }> = []
  const byLane = new Map<string, string[]>(LANES.map(lane => [lane.id, []]))
  const orphans: string[] = []
  const ambiguous: Array<{ rel: string; lanes: readonly string[] }> = []
  for (const rel of walkTests(root)) {
    const placed = assignLane(rel)
    // `lane === null` is the "no unique lane" state; `orphan` / `ambiguous` say which. Guards on the
    // nullable field (not on the optional flags) are what keep the two branches honest — checking
    // `placed.orphan` alone narrows nothing, and a null lane would reach `.id` as a runtime crash.
    if (placed.lane === null) {
      if (placed.orphan) {
        orphans.push(rel)
        continue
      }
      if (placed.ambiguous) {
        ambiguous.push({ rel, lanes: placed.ambiguous })
        continue
      }
      throw new Error(`lanes: ${rel} has no lane and no reason — assignLane returned an impossible state`)
    }
    const bucket = byLane.get(placed.lane.id)
    if (bucket === undefined) throw new Error(`lanes: ${rel} resolves to lane ${placed.lane.id}, which LANES does not declare`)
    files.push({ rel, lane: placed.lane.id })
    bucket.push(rel)
  }
  return { files, byLane, orphans, ambiguous }
}

export function misdeclaration(rel: string, text: string): string | null {
  const lane = assignLane(rel).lane
  if (!lane) return null
  if ((lane.id === 'checks' || lane.id === 'gate-sampling') && !rel.endsWith('.test.ts')) {
    return 'a checks suite must end .test.ts'
  }
  const body = stripComments(text)
  if (lane.id === 'spec') {
    if (CHILD_PROCESS.test(body)) return 'imports child_process'
    return null
  }
  if (lane.id === 'e2e' && !spawnsProcess(body)) return 'does not spawn a child process'
  return null
}

export function laneViolations(root: string): Array<{ rel: string; reason: string }> {
  const out: Array<{ rel: string; reason: string }> = []
  for (const rel of walkTests(root)) {
    const reason = misdeclaration(rel, fs.readFileSync(path.join(root, rel), 'utf8'))
    if (reason) out.push({ rel, reason })
  }
  return out
}

export function laneOf(rel: string): string | null {
  const normalized = rel.split(path.sep).join('/')
  const relFromTests = normalized.startsWith('tests/') ? normalized : `tests/${normalized}`
  const placed = assignLane(relFromTests)
  return placed.lane ? placed.lane.id : null
}

/**
 * Count static runnable test cases (`it`, `it.each`, `test`, `test.for`, etc.) with comments and
 * literals stripped, excluding member-call `.test(` (e.g. `RegExp.prototype.test(`) and declarations.
 */
export function testCount(text: string): number {
  const code = stripNonCode(text)
  let count = 0
  const re = /\b(?:it|test)(?:\s*\.\s*(?:each|for|concurrent|sequential|fails))?\s*\(/g
  for (const match of code.matchAll(re)) {
    const idx = match.index ?? 0
    const before = code.slice(0, idx).trimEnd()
    const lastChar = before.at(-1) ?? ''
    if (lastChar === '.') continue
    if (/\bfunction(?:\s*\*)?$/.test(before)) continue
    count += 1
  }
  return count
}

/**
 * Reject `.skip`, `.only`, `.todo`, focused/excluded test aliases (`fit`/`xit`/etc.),
 * and file-level wide suppressions (`@ts-nocheck`, `eslint-disable`, `oxlint-disable`).
 */
export function testDirectiveProblems(rel: string, text: string): string[] {
  const problems = regexDirectiveProblems(rel, text)
  // Chainable TestAPI (`it.each(...)`, `test.for(...)`, `it.concurrent(...)`) puts the options
  // object after the title, so a regex anchored on `it(` misses it (BUG-1014). Walk the AST and
  // look for any call rooted at describe/suite/it/test whose direct arguments include an object
  // literal with a positive integer `retry`/`retries`.
  const retrySource = ts.createSourceFile(
    rel,
    text,
    ts.ScriptTarget.Latest,
    true,
    rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const rootedAtTestCall = (expr: ts.Expression): boolean => {
    let current: ts.Expression = expr
    for (;;) {
      if (ts.isIdentifier(current)) {
        return current.text === 'describe' || current.text === 'suite' || current.text === 'it' || current.text === 'test'
      }
      if (ts.isPropertyAccessExpression(current)) { current = current.expression; continue }
      if (ts.isCallExpression(current)) { current = current.expression; continue }
      return false
    }
  }
  const unwrapRetryValue = (expr: ts.Expression): ts.Expression => {
    let current = expr
    for (;;) {
      if (
        ts.isParenthesizedExpression(current)
        || ts.isAsExpression(current)
        || ts.isSatisfiesExpression(current)
        || ts.isNonNullExpression(current)
      ) {
        current = current.expression
        continue
      }
      return current
    }
  }
  const positiveRetryCount = (expr: ts.Expression): number | undefined => {
    const value = unwrapRetryValue(expr)
    if (!ts.isNumericLiteral(value)) return undefined
    const count = Number(value.text)
    return Number.isInteger(count) && count > 0 ? count : undefined
  }
  const retryOptionObjects = new Map<string, ts.ObjectLiteralExpression>()
  const collectRetryOptionObjects = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const init = unwrapRetryValue(node.initializer)
      if (ts.isObjectLiteralExpression(init)) retryOptionObjects.set(node.name.text, init)
    }
    ts.forEachChild(node, collectRetryOptionObjects)
  }
  collectRetryOptionObjects(retrySource)
  const visitRetry = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && rootedAtTestCall(node.expression)) {
      for (const argument of node.arguments) {
        const unwrapped = unwrapRetryValue(argument)
        const optionObject = ts.isIdentifier(unwrapped) ? retryOptionObjects.get(unwrapped.text) : unwrapped
        if (optionObject === undefined || !ts.isObjectLiteralExpression(optionObject)) continue
        for (const property of optionObject.properties) {
          if (!ts.isPropertyAssignment(property)) continue
          const name = ts.isIdentifier(property.name) ? property.name.text : undefined
          if (name !== 'retry' && name !== 'retries') continue
          const count = positiveRetryCount(property.initializer)
          if (count !== undefined) {
            problems.push(
              `${rel}: forbids test-level retry (${count}) — fix the flake or diagnose with --repeat instead (docs/testing.md §八)`,
            )
          }
        }
      }
    }
    ts.forEachChild(node, visitRetry)
  }
  visitRetry(retrySource)
  return problems
}

/** A test or helper filename that names an audit round or delivery slice instead of the domain it guards. */
const ROUND_NAMED = /(?:^|[/-])(?:round\d+|slice\d+|v\d+-slice\d+|s\d+)(?=[-./]|$)/u

/**
 * Count `describe(...)` / `it(...)` / `test(...)` call expressions whose first argument is a string
 * or template literal starting with a defect id.
 *
 * This is an AST walk on purpose. A regex over the source cannot tell a real `it('BUG-123: …')`
 * call from the same text inside a fixture string that a test writes to disk, so it either
 * false-positives on fixtures or misses real titles once string literals are blanked. The AST
 * sees call expressions, so fixture data is inert and every real anchor counts.
 */
export function bugAnchoredTitleCount(text: string, fileName: string): number {
  const sf = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  let count = 0
  // `it.each([…])('title', fn)` puts the title on the *outer* call, so walk down through chained
  // calls and property accesses to find whether the root callee is `describe`, `it`, or `test`.
  const rootedAtTest = (expr: ts.Expression): boolean => {
    let current: ts.Expression = expr
    for (;;) {
      if (ts.isIdentifier(current)) return current.text === 'it' || current.text === 'test' || current.text === 'describe'
      if (ts.isPropertyAccessExpression(current)) { current = current.expression; continue }
      if (ts.isCallExpression(current)) { current = current.expression; continue }
      return false
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const [first] = node.arguments
      if (rootedAtTest(node.expression) && first !== undefined) {
        const literal = ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)
          ? first.text
          : undefined
        if (literal !== undefined && /^BUG-\d+/u.test(literal)) count += 1
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return count
}

/** The on-disk shape `assetDisciplineProblems` compares against. */
export interface AssetDisciplineBaseline {
  /** TTL & governance metadata required when the baseline retains grandfathered entries. */
  readonly _meta?: RatchetBaselineMeta
  /** Suite paths whose filename names an audit round rather than a domain. */
  readonly roundFiles: readonly string[]
  /** `path → how many it()/test() titles start with a BUG id`. */
  readonly bugTitledTests: Readonly<Record<string, number>>
}

export function assetDisciplineProblems(
  root: string,
  baseline: AssetDisciplineBaseline,
  options: { readonly requireMeta?: boolean; readonly today?: string } = {},
): string[] {
  const problems: string[] = []
  const hasDebt = baseline.roundFiles.length > 0 || Object.keys(baseline.bugTitledTests).length > 0
  if (baseline._meta !== undefined || (options.requireMeta === true && hasDebt)) {
    problems.push(...validateRatchetBaselineMeta('asset-discipline.baseline.json', baseline._meta, options.today))
  }
  const allowedRound = new Set(baseline.roundFiles)
  const remainingBugTitled = new Map(Object.entries(baseline.bugTitledTests))

  for (const rel of walkTestCodeFiles(root)) {
    if (ROUND_NAMED.test(rel) && !allowedRound.has(rel)) {
      problems.push(`${rel}: a test/helper filename must name the domain it guards, not an audit round or slice — rename it and record the round in a comment`)
    }
  }

  for (const rel of walkTests(root)) {
    const titled = bugAnchoredTitleCount(fs.readFileSync(path.join(root, rel), 'utf8'), rel)
    if (titled === 0) continue
    const allowance = remainingBugTitled.get(rel) ?? 0
    if (titled > allowance) {
      problems.push(
        `${rel}: ${titled} test title(s) start with a BUG id (baseline allows ${allowance}) — `
        + 'name the invariant the test guards and keep the defect id in a comment',
      )
    }
    remainingBugTitled.set(rel, Math.max(0, allowance - titled))
  }

  for (const [rel, left] of remainingBugTitled) {
    if (left > 0) {
      problems.push(`${rel}: baseline still allows ${left} BUG-titled test(s) that no longer exist — prune checks/test/asset-discipline.baseline.json`)
    }
  }
  for (const rel of baseline.roundFiles) {
    if (!fs.existsSync(path.join(root, rel))) {
      problems.push(`${rel}: round-named suite in checks/test/asset-discipline.baseline.json no longer exists — prune the entry`)
    }
  }
  return problems
}

/**
 * The asset-discipline baseline is a ratchet; deleting it must not switch the ratchet off.
 * The default repo root must always carry the baseline (BUG-1015). A `--root` test workspace may
 * omit it because those workspaces intentionally build tiny fixtures.
 */
export function missingAssetDisciplineBaselineProblems(input: {
  readonly baselineExists: boolean
  readonly usingDefaultRoot: boolean
}): string[] {
  if (input.baselineExists || !input.usingDefaultRoot) return []
  return [
    'checks/test/asset-discipline.baseline.json is missing — the asset-discipline ratchet must not silently switch off; '
      + 'restore the baseline (docs/testing.md §五.2)',
  ]
}

/** True when the resolved workspace root is the repo root (even when `--root` spelled it out). */
export function isDefaultRepoRoot(workspaceRoot: string, repoRoot: string): boolean {
  return path.resolve(workspaceRoot) === path.resolve(repoRoot)
}
