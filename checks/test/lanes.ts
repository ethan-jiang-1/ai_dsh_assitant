import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { validateRatchetBaselineMeta, type RatchetBaselineMeta } from '../gates/shared.ts'

export interface TestLane {
  readonly id: string
  readonly describe: string
  readonly owner?: string
  readonly suffix?: string
  readonly suffixes: readonly string[]
  readonly required: boolean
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

/**
 * Strip JavaScript/TypeScript comments while preserving string, template, and regex literals.
 */
export function stripComments(text: string): string {
  return scanCode(text, false)
}

/**
 * Strip comments AND blank out string, template static text, and regex literal contents
 * (preserving line breaks and `${...}` template expressions) so literal text such as
 * `'RegExp.test('` or `'it.skip('` never triggers static test-counting or directive checks.
 */
export function stripNonCode(text: string): string {
  return scanCode(text, true)
}

type ScanMode = 'code' | 'line-comment' | 'block-comment' | 'single' | 'double' | 'template' | 'regex'

interface ScanFrame {
  readonly mode: ScanMode
  braceDepth: number
  regexCharClass: boolean
}

function scanCode(text: string, blankLiterals: boolean): string {
  const s = text
  let out = ''
  const stack: ScanFrame[] = [{ mode: 'code', braceDepth: 0, regexCharClass: false }]
  let prev = ''
  let recentWord = ''

  const top = (): ScanFrame => stack[stack.length - 1] ?? { mode: 'code', braceDepth: 0, regexCharClass: false }
  const regexAllowed = (): boolean => (
    prev === ''
    || /[=(:,;![?&|{}\n]/.test(prev)
    || /^(?:return|typeof|void|delete|throw|case|in|of|yield|await)$/.test(recentWord)
  )

  for (let i = 0; i < s.length; i += 1) {
    const c = s[i] ?? ''
    const next = s[i + 1] ?? ''
    const cur = top()

    if (cur.mode === 'code') {
      if (c === '/' && next === '/') {
        stack.push({ mode: 'line-comment', braceDepth: 0, regexCharClass: false })
        i += 1
        continue
      }
      if (c === '/' && next === '*') {
        stack.push({ mode: 'block-comment', braceDepth: 0, regexCharClass: false })
        i += 1
        continue
      }
      if (c === "'") {
        stack.push({ mode: 'single', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (c === '"') {
        stack.push({ mode: 'double', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (c === '`') {
        stack.push({ mode: 'template', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (c === '/' && regexAllowed()) {
        stack.push({ mode: 'regex', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (stack.length > 1) {
        if (c === '{') cur.braceDepth += 1
        else if (c === '}') {
          if (cur.braceDepth === 0) {
            stack.pop()
            out += c
            prev = '}'
            recentWord = ''
            continue
          }
          cur.braceDepth -= 1
        }
      }
      out += c
      if (/[A-Za-z0-9_$]/.test(c)) {
        recentWord += c
      } else if (!/[ \t]/.test(c)) {
        recentWord = ''
      }
      if (!/[ \t]/.test(c)) prev = c
    } else if (cur.mode === 'line-comment') {
      if (c === '\n') {
        out += '\n'
        prev = '\n'
        recentWord = ''
        stack.pop()
      }
    } else if (cur.mode === 'block-comment') {
      if (c === '*' && next === '/') {
        i += 1
        stack.pop()
      } else if (c === '\n') {
        out += '\n'
      }
    } else if (cur.mode === 'regex') {
      if (c === '\\') {
        const esc = s[i + 1] ?? ''
        out += blankLiterals ? '  '.slice(0, 1 + esc.length) : `${c}${esc}`
        i += 1
      } else if (c === '[') {
        cur.regexCharClass = true
        out += blankLiterals ? ' ' : c
      } else if (c === ']' && cur.regexCharClass) {
        cur.regexCharClass = false
        out += blankLiterals ? ' ' : c
      } else if (c === '/' && !cur.regexCharClass) {
        out += c
        stack.pop()
        prev = '/'
        recentWord = ''
      } else {
        out += blankLiterals ? (c === '\n' ? '\n' : ' ') : c
      }
    } else if (cur.mode === 'template') {
      if (c === '\\') {
        const esc = s[i + 1] ?? ''
        out += blankLiterals ? (esc === '\n' ? ' \n' : '  '.slice(0, 1 + esc.length)) : `${c}${esc}`
        i += 1
      } else if (c === '$' && next === '{') {
        out += '${'
        i += 1
        stack.push({ mode: 'code', braceDepth: 0, regexCharClass: false })
        prev = '{'
        recentWord = ''
      } else if (c === '`') {
        out += c
        stack.pop()
        prev = c
        recentWord = ''
      } else {
        out += blankLiterals ? (c === '\n' ? '\n' : ' ') : c
      }
    } else {
      if (c === '\\') {
        const esc = s[i + 1] ?? ''
        out += blankLiterals ? '  '.slice(0, 1 + esc.length) : `${c}${esc}`
        i += 1
      } else if ((cur.mode === 'single' && c === "'") || (cur.mode === 'double' && c === '"')) {
        out += c
        stack.pop()
        prev = c
        recentWord = ''
      } else {
        out += blankLiterals ? (c === '\n' ? '\n' : ' ') : c
      }
    }
  }
  return out
}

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
  const owned = LANES.filter(lane => lane.owner && file.startsWith(lane.owner))
  if (owned.length === 1 && owned[0] !== undefined) return { lane: owned[0] }
  if (owned.length > 1) return { lane: null, ambiguous: owned.map(lane => lane.id) }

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
  if (lane.id === 'checks' && !rel.endsWith('.test.ts')) {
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
 * Extract raw comment text (stripped of strings/code) for wide-suppression checking.
 */
function extractCommentsOnly(text: string): string {
  const s = text
  const comments: string[] = []
  let inSingle = false
  let inDouble = false
  let inTemplate = false
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i] ?? ''
    const next = s[i + 1] ?? ''
    if (inSingle) {
      if (c === '\\') i += 1
      else if (c === "'") inSingle = false
      continue
    }
    if (inDouble) {
      if (c === '\\') i += 1
      else if (c === '"') inDouble = false
      continue
    }
    if (inTemplate) {
      if (c === '\\') i += 1
      else if (c === '`') inTemplate = false
      continue
    }
    if (c === '/' && next === '/') {
      const nl = s.indexOf('\n', i + 2)
      const end = nl < 0 ? s.length : nl
      comments.push(s.slice(i, end))
      i = end
      continue
    }
    if (c === '/' && next === '*') {
      const close = s.indexOf('*/', i + 2)
      const end = close < 0 ? s.length : close + 2
      comments.push(s.slice(i, end))
      i = end - 1
      continue
    }
    if (c === "'") inSingle = true
    else if (c === '"') inDouble = true
    else if (c === '`') inTemplate = true
  }
  return comments.join('\n')
}

/**
 * Reject `.skip`, `.only`, `.todo`, focused/excluded test aliases (`fit`/`xit`/etc.),
 * and file-level wide suppressions (`@ts-nocheck`, `eslint-disable`, `oxlint-disable`).
 */
export function testDirectiveProblems(rel: string, text: string): string[] {
  const problems: string[] = []
  const code = stripNonCode(text)
  const skipOnlyRe = /\b(?:describe|suite|it|test)\s*\.\s*(skip|only|todo)\s*\(/g
  for (const match of code.matchAll(skipOnlyRe)) {
    const idx = match.index ?? 0
    const before = code.slice(0, idx).trimEnd()
    if (before.endsWith('.')) continue
    problems.push(`${rel}: forbids .${match[1]}() in test suites`)
  }
  const aliasRe = /\b(fit|fdescribe|xit|xdescribe|xtest)\s*\(/g
  for (const match of code.matchAll(aliasRe)) {
    const idx = match.index ?? 0
    const before = code.slice(0, idx).trimEnd()
    if (before.endsWith('.')) continue
    problems.push(`${rel}: forbids ${match[1]}() in test suites`)
  }
  const comments = extractCommentsOnly(text)
  if (/@ts-nocheck\b/.test(comments)) {
    problems.push(`${rel}: forbids file-level @ts-nocheck suppression`)
  }
  if (/\b(?:eslint|oxlint)-disable\b(?!-(?:next-line|line)\b)/.test(comments)) {
    problems.push(`${rel}: forbids file-level eslint/oxlint-disable suppression`)
  }
  // docs/testing.md §八: forbid test retries across all lanes (masking flakes violates anti-false-green).
  if (/\bvi\s*\.\s*retryTimes\s*\(/.test(code)) {
    problems.push(`${rel}: forbids vi.retryTimes() — fix the flake or diagnose with --repeat instead (docs/testing.md §八)`)
  }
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
 * The asset-discipline baseline is a ratchet too: a working-tree edit that adds a round file
 * or increases a BUG-title allowance must fail even if the gate would otherwise accept the
 * edited JSON. Comparing against the parent is what keeps "only down" mechanical.
 */
export function assetDisciplineGrowthProblems(
  previous: AssetDisciplineBaseline,
  current: AssetDisciplineBaseline,
): string[] {
  const problems: string[] = []
  const previousRound = new Set(previous.roundFiles)
  for (const file of current.roundFiles) {
    if (!previousRound.has(file)) {
      problems.push(
        `asset-discipline baseline grew by adding round file "${file}" — rename it to the domain it guards; `
        + 'do not regenerate the baseline for a new legacy exception',
      )
    }
  }
  for (const [file, count] of Object.entries(current.bugTitledTests)) {
    const prior = previous.bugTitledTests[file] ?? 0
    if (count > prior) {
      problems.push(
        `asset-discipline baseline grew for "${file}" BUG-titled tests (${prior} → ${count}) — `
        + 'name the invariant the test guards and keep the defect id in a comment',
      )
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
