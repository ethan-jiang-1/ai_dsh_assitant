/**
 * The protection floor: the gate registry and the negative-control probe table may not shrink
 * (or grow) silently.
 *
 * Why this file exists: the probe table is the strongest verdict asset in this repo — it is the
 * only thing that proves a gate can still go RED, and DSH has no equivalent. But nothing guarded
 * its own existence. Deleting one probe, or retiring a gate by removing its core + its
 * `verify-checks.ts` export + its `run.ts` check + its `docs/policy.md` row in one commit, left the
 * whole repo green: `wiring` only proves "every exported core is invoked", never "every gate that
 * used to exist still exists".
 *
 * That is the same defect class as BUG-120 (`git ls-files` skipped untracked files) and BUG-121
 * (a sampler that only looked at `.mjs`): a check whose corpus narrowed without anyone noticing.
 * `nonEmptyCorpusProblems` guards a gate's *samples*; this file guards the gates' and probes'
 * *existence*.
 *
 * Judgement: comparing sets, not counts, and reading the two registries as source text on purpose.
 * Both files are directly-executed entry points (top-level `process.exit`), so importing them would
 * run them; and refactoring the probe table into a data module would touch the very asset this test
 * is meant to protect. A format drift therefore turns the extractor empty, which fails CLOSED with
 * an explicit "unreadable" message instead of passing over zero targets — the same rule §七 of the
 * testing charter states for every other corpus.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import { stripNonCode } from '../../checks/test/lanes.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

function read(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), 'utf8')
}

interface GuardBaseline {
  readonly gates: readonly number[]
  readonly meta: readonly string[]
  readonly total: number
  readonly frozenGateCores?: Readonly<Record<string, readonly string[]>>
  readonly frozenFileLineCeilings?: Readonly<Record<string, number>>
}

interface ProbeBaseline {
  readonly probes: readonly string[]
}

const GATE_NAME_RE = /^check\('gate (\d{2}):/gmu
const META_NAME_RE = /^check\('(wiring):/gmu
const PROBE_ID_RE = /^\s{2,6}id: '([^']+)',$/gmu
const PROBE_GATE_PREFIX_RE = /^gate-(\d{2})-/u
const GATE_CORE_CALL_RE = /\b([A-Za-z0-9_]+Problems)\s*\(/gu

/** Map each gate number in `checks/verify/run.ts` to the `*Problems()` cores invoked in its body. */
function extractGateCoreCalls(source: string): Map<number, string[]> {
  const matches = [...source.matchAll(GATE_NAME_RE)]
  const byGate = new Map<number, string[]>()
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]!
    const gateNo = Number(match[1])
    const start = match.index ?? 0
    const end = i + 1 < matches.length ? (matches[i + 1]!.index ?? source.length) : source.length
    const block = source.slice(start, end)
    const cores = [...new Set([...block.matchAll(GATE_CORE_CALL_RE)].map(m => m[1]!).filter(c => c !== 'nonEmptyCorpusProblems'))]
    byGate.set(gateNo, cores)
  }
  return byGate
}

/**
 * A negative assertion is an assertion that the core's result is NON-empty / red. Positive
 * assertions (`expect(fooProblems(good)).toEqual([])`) prove the gate is quiet, not that it can
 * fire; comments and string literals prove nothing at all (BUG-1037).
 */
const NEGATIVE_ASSERTION_RE = new RegExp([
  String.raw`\.toContain\(`,
  String.raw`\.toHaveLength\(\s*[1-9]`,
  String.raw`\.not\.toEqual\(\s*\[\s*\]`,
  String.raw`\.toBeGreaterThan\(\s*0`,
  String.raw`\.toThrow\(`,
  String.raw`\.toBe\(true\)`,
].join('|'), 'u')

function matchingParen(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1
    else if (text[i] === ')') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/** The `expect(...).matcher(...)` window starting at a match, so unrelated assertions don't count. */
function expectWindows(block: string, start: number): readonly string[] {
  const open = block.indexOf('(', start)
  if (open < 0) return []
  const close = matchingParen(block, open)
  if (close < 0) return []
  // Only the matcher chain of this `expect(...)` counts (up to the statement boundary); a later,
  // unrelated assertion in the same test block must not satisfy the negative floor.
  const rest = block.slice(close + 1)
  const stop = rest.search(/[;\n]/u)
  return [block.slice(start, close + 1 + (stop === -1 ? rest.length : stop))]
}

function hasNegativeAssertion(core: string, code: string): boolean {
  const blocks = code.split(/\n\s*(?:it|test)\s*\(/u)
  for (const block of blocks) {
    if (!new RegExp(`\\b${core}\\s*\\(`, 'u').test(block)) continue
    // Variables assigned from the core call, so `const problems = core(); expect(problems).toContain(...)`
    // is tied to the core's result. An unrelated `expect([1]).toContain(1)` in the same block must not count.
    const variables = new Set<string>()
    const assignRe = new RegExp(
      `(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=\\n]+)?=\\s*(?:await\\s+)?${core}\\s*\\(`,
      'gu',
    )
    for (const match of block.matchAll(assignRe)) variables.add(match[1] ?? '')
    for (const match of block.matchAll(new RegExp(`expect\\s*\\(\\s*${core}\\s*\\(`, 'gu'))) {
      for (const window of expectWindows(block, match.index ?? 0)) {
        if (NEGATIVE_ASSERTION_RE.test(window)) return true
      }
    }
    for (const variable of variables) {
      for (const match of block.matchAll(new RegExp(`expect\\s*\\([^\\n]*\\b${variable}\\b`, 'gu'))) {
        for (const window of expectWindows(block, match.index ?? 0)) {
          if (NEGATIVE_ASSERTION_RE.test(window)) return true
        }
      }
    }
  }
  return false
}

/** Verify every gate number has at least one of its core functions exercised in `tests/checks/*.test.ts`. */
function gateNegativeCoverageProblems(
  gateCores: ReadonlyMap<number, readonly string[]>,
  testCorpus: string,
): string[] {
  const problems: string[] = []
  // Blank comments and string literals before searching: a `// fooProblems()` or a fixture
  // string must never count as coverage (BUG-1037).
  const code = stripNonCode(testCorpus)
  for (const [gateNo, cores] of gateCores) {
    if (cores.length === 0) {
      problems.push(`gate ${String(gateNo).padStart(2, '0')}: extracted 0 *Problems() core calls in checks/verify/run.ts`)
      continue
    }
    for (const core of cores) {
      if (hasNegativeAssertion(core, code)) continue
      problems.push(
        `gate ${String(gateNo).padStart(2, '0')}: core ${core} has no negative-control assertion in `
        + 'tests/checks/*.test.ts — add a test that asserts this core returns a non-empty problem list '
        + 'before registering the gate (docs/testing.md §七)',
      )
    }
  }
  return problems
}

/** Pull the declared gate numbers and meta-gate names out of the runner's `check(...)` calls. */
function extractRegistry(source: string): GuardBaseline {
  const gates = [...source.matchAll(GATE_NAME_RE)].map(match => Number(match[1])).sort((a, b) => a - b)
  const meta = [...source.matchAll(META_NAME_RE)].map(match => match[1] ?? '').filter(Boolean).sort()
  return { gates, meta, total: gates.length + meta.length }
}

/** Pull the probe table's declared ids out of `tools/maintenance/probe-gates.ts`. */
function extractProbeIds(source: string): string[] {
  return [...source.matchAll(PROBE_ID_RE)].map(match => match[1] ?? '').filter(Boolean)
}

/**
 * Set comparison in both directions. A missing entry means something was deleted without its
 * baseline; an extra entry means something was added without registering it. Either way the diff
 * has to touch the baseline file, which is the whole point.
 */
function setProblems(label: string, actual: readonly string[], expected: readonly string[]): string[] {
  if (actual.length === 0) {
    return [
      `${label}: extracted 0 target(s) — the extractor or the source layout drifted and the floor cannot be proven; `
        + 'fix the extractor or restore the registry before trusting a green run',
    ]
  }
  const problems: string[] = []
  const missing = expected.filter(entry => !actual.includes(entry))
  const added = actual.filter(entry => !expected.includes(entry))
  const duplicated = actual.filter((entry, index) => actual.indexOf(entry) !== index)
  if (missing.length > 0) problems.push(`${label}: baseline entries missing from the source (deleted?): ${missing.join(', ')}`)
  if (added.length > 0) problems.push(`${label}: entries not registered in the baseline (added?): ${added.join(', ')}`)
  if (duplicated.length > 0) problems.push(`${label}: duplicated entries: ${[...new Set(duplicated)].join(', ')}`)
  return problems
}

function lineCount(text: string): number {
  if (text === '') return 0
  return text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length
}

/**
 * Bidirectional core-set lock for frozen gates (`docs/policy.md` §二.5).
 * Adding a new `*Problems()` core or silently dropping an existing one both fail until the
 * baseline is updated deliberately in the same change.
 */
function frozenGateCoreProblems(
  gateCores: ReadonlyMap<number, readonly string[]>,
  frozen: Readonly<Record<string, readonly string[]>> | undefined,
): string[] {
  if (frozen === undefined || Object.keys(frozen).length === 0) {
    return ['frozenGateCores: missing or empty baseline table — freeze cannot be verified']
  }
  const problems: string[] = []
  for (const [gateKey, expected] of Object.entries(frozen)) {
    const gateNo = Number(gateKey)
    const actual = gateCores.get(gateNo) ?? []
    problems.push(...setProblems(`frozen gate ${gateKey.padStart(2, '0')} cores`, actual, expected))
  }
  return problems
}

/**
 * Non-growing line ceiling lock for frozen gate implementation files (`docs/policy.md` §二.5).
 * Counts lines identically to `wc -l` so shrinking stays green while any +1 growth turns red.
 */
function frozenFileLineCeilingProblems(
  ceilings: Readonly<Record<string, number>> | undefined,
  readFile: (relativePath: string) => string,
): string[] {
  if (ceilings === undefined || Object.keys(ceilings).length === 0) {
    return ['frozenFileLineCeilings: missing or empty baseline table — ceilings cannot be verified']
  }
  const problems: string[] = []
  for (const [relativePath, ceiling] of Object.entries(ceilings)) {
    const actual = lineCount(readFile(relativePath))
    if (actual === 0) {
      problems.push(`frozen file ${relativePath}: read 0 lines — file missing or empty`)
      continue
    }
    if (actual > ceiling) {
      problems.push(
        `frozen file ${relativePath}: ${String(actual)} lines exceeds frozen ceiling ${String(ceiling)} `
        + '(docs/policy.md §二.5 freezes Gate 1–4 and Gate 13–16 growth)',
      )
    }
  }
  return problems
}

/** Parse a baseline as opaque data; each call site asserts the shape it needs. */
function readBaseline(relativePath: string): unknown {
  return JSON.parse(read(relativePath))
}

describe('protection floor: gate registry', () => {
  it('keeps every gate and the wiring meta-gate accounted for in gates.baseline.json', () => {
    const baseline = readBaseline('checks/verify/gates.baseline.json') as GuardBaseline
    const registry = extractRegistry(read('checks/verify/run.ts'))

    expect(setProblems('gates', registry.gates.map(String), baseline.gates.map(String))).toEqual([])
    expect(setProblems('meta gates', registry.meta, baseline.meta)).toEqual([])
    expect(registry.total).toBe(baseline.total)
    // The floor is a closed set of numbers: gate 16 is the last one. A new gate is a deliberate
    // decision (docs/policy.md §二.5 asks for a reproducible defect class first), so it must show up
    // here as a baseline edit rather than slip in.
    expect(registry.gates).toEqual(Array.from({ length: baseline.gates.length }, (_, index) => index + 1))
  })

  it('fails closed when the runner registry becomes unreadable instead of proving nothing', () => {
    const drifted = extractRegistry('check("gate 01: single quotes changed")\n')
    expect(drifted.total).toBe(0)
    const problems = setProblems('gates', drifted.gates.map(String), ['1'])
    expect(problems[0]).toContain('extracted 0 target(s)')
  })

  it('catches a retired gate and an unregistered gate in both directions', () => {
    expect(setProblems('gates', ['1', '2'], ['1', '2', '3'])).toEqual([
      'gates: baseline entries missing from the source (deleted?): 3',
    ])
    expect(setProblems('gates', ['1', '2', '3'], ['1', '2'])).toEqual([
      'gates: entries not registered in the baseline (added?): 3',
    ])
  })
})

describe('protection floor: negative-control probes', () => {
  it('keeps every probe accounted for in gate-probes.baseline.json', () => {
    const baseline = readBaseline('tools/maintenance/gate-probes.baseline.json') as ProbeBaseline
    const ids = extractProbeIds(read('tools/maintenance/probe-gates.ts'))

    expect(ids.length).toBeGreaterThan(0)
    expect(setProblems('probes', ids, baseline.probes)).toEqual([])
    expect(ids.length).toBe(baseline.probes.length)
  })

  it('names every probe after the gate it targets and never targets a retired gate', () => {
    const ids = extractProbeIds(read('tools/maintenance/probe-gates.ts'))
    // Gate numbers are unpadded in `run.ts` (`gate 1`) and zero-padded in probe ids (`gate-08-…`);
    // compare numbers so the convention is about the target, not the spelling.
    const gates = new Set(extractRegistry(read('checks/verify/run.ts')).gates)

    const offenders = ids.filter((id) => {
      const match = PROBE_GATE_PREFIX_RE.exec(id)
      return match?.[1] === undefined || !gates.has(Number(match[1]))
    })
    expect(offenders).toEqual([])
  })

  it('catches a deleted probe and an unregistered probe in both directions', () => {
    expect(setProblems('probes', ['a', 'b'], ['a', 'b', 'c'])).toEqual([
      'probes: baseline entries missing from the source (deleted?): c',
    ])
    expect(setProblems('probes', ['a', 'b', 'c'], ['a', 'b'])).toEqual([
      'probes: entries not registered in the baseline (added?): c',
    ])
  })
})

describe('protection floor: every gate has negative-control test coverage (docs/testing.md §七)', () => {
  it('verifies every registered gate (1..16) has at least one core function exercised in tests/checks/*.test.ts', () => {
    const gateCores = extractGateCoreCalls(read('checks/verify/run.ts'))
    expect(gateCores.size).toBeGreaterThanOrEqual(16)
    const checksDir = join(repoRoot, 'tests', 'checks')
    const corpus = readdirSync(checksDir)
      .filter(name => name.endsWith('.test.ts') && name !== 'protection-floor.test.ts')
      .map(name => readFileSync(join(checksDir, name), 'utf8'))
      .join('\n')
    expect(gateNegativeCoverageProblems(gateCores, corpus)).toEqual([])
  })

  it('rejects a newly added gate whose core function has no negative-control test in tests/checks/', () => {
    const fakeGate = new Map<number, readonly string[]>([[17, ['imaginaryGate17Problems']]])
    const problems = gateNegativeCoverageProblems(fakeGate, "it('unrelated', () => { expect(1).toBe(1) })")
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('gate 17')
    expect(problems[0]).toContain('imaginaryGate17Problems')

    // A comment, a string literal, or a positive-only call must not satisfy the negative floor.
    for (const corpus of [
      '// imaginaryGate17Problems()\n',
      'const s = \'imaginaryGate17Problems()\'\n',
      'it(\'quiet\', () => { expect(imaginaryGate17Problems({})).toEqual([]) })\n',
      'it(\'unrelated\', () => { expect(imaginaryGate17Problems({})).toEqual([]); expect([1]).toContain(1) })\n',
    ]) {
      expect(gateNegativeCoverageProblems(fakeGate, corpus), corpus).toHaveLength(1)
    }
    expect(gateNegativeCoverageProblems(fakeGate, "it('red', () => { expect(imaginaryGate17Problems({})).toContain('boom') })\n")).toEqual([])
  })

  it('requires every core in a gate, not just one covered sibling', () => {
    const fakeGate = new Map<number, readonly string[]>([
      [2, ['coveredProblems', 'uncoveredProblems']],
    ])
    const corpus = "it('red', () => { expect(coveredProblems({})).toContain('boom') })\n"
    const problems = gateNegativeCoverageProblems(fakeGate, corpus)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('gate 02')
    expect(problems[0]).toContain('uncoveredProblems')
  })
})

describe('protection floor: frozen gate surfaces & line ceilings (docs/policy.md §二.5)', () => {
  it('locks Gate 1–4 and Gate 13–16 core sets and line ceilings in gates.baseline.json', () => {
    const baseline = readBaseline('checks/verify/gates.baseline.json') as GuardBaseline
    const gateCores = extractGateCoreCalls(read('checks/verify/run.ts'))

    expect(frozenGateCoreProblems(gateCores, baseline.frozenGateCores)).toEqual([])
    expect(frozenFileLineCeilingProblems(baseline.frozenFileLineCeilings, read)).toEqual([])
  })

  it('catches adding an unregistered core to Gate 2 or Gate 16 and removing one from Gate 13', () => {
    const frozen = {
      '2': ['clientAntiPatternProblems'],
      '13': ['docsLinksAndPathsProblems'],
      '16': ['noteTreeProblems'],
    }
    const addedGate2 = new Map<number, readonly string[]>([
      [2, ['clientAntiPatternProblems', 'newUnfrozenGate2Problems']],
      [13, ['docsLinksAndPathsProblems']],
      [16, ['noteTreeProblems']],
    ])
    const addedGate16 = new Map<number, readonly string[]>([
      [2, ['clientAntiPatternProblems']],
      [13, ['docsLinksAndPathsProblems']],
      [16, ['noteTreeProblems', 'newLexicalProseProblems']],
    ])
    const removedGate13 = new Map<number, readonly string[]>([
      [2, ['clientAntiPatternProblems']],
      [13, []],
      [16, ['noteTreeProblems']],
    ])

    expect(frozenGateCoreProblems(addedGate2, frozen)[0]).toContain('newUnfrozenGate2Problems')
    expect(frozenGateCoreProblems(addedGate16, frozen)[0]).toContain('newLexicalProseProblems')
    expect(frozenGateCoreProblems(removedGate13, frozen)[0]).toContain('extracted 0 target(s)')
  })

  it('catches a frozen file growing by +1 line above its ceiling', () => {
    const ceilings = { 'checks/gates/docs-collab.ts': 3 }
    expect(frozenFileLineCeilingProblems(ceilings, () => 'a\nb\nc\n')).toEqual([])
    expect(frozenFileLineCeilingProblems(ceilings, () => 'a\nb\nc\nd\n')[0]).toContain('4 lines exceeds frozen ceiling 3')
    expect(frozenFileLineCeilingProblems(ceilings, () => '')[0]).toContain('read 0 lines')
  })
})
