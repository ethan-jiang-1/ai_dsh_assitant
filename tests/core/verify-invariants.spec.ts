/**
 * Permanent domain invariant suite for `core/verify/`:
 * 1. Deterministic Mulberry32 property tests (200 trials) on single-pass parse-and-compare
 *    (`extractDocumentNumbers`, `numbersMatchWithinTolerance`, `documentPrintsNumber`,
 *    `crossCheckDeclaredNumbers`, `assessSeatVerification`).
 * 2. Differential parity between `checkCitations` and `readCitedSource` across literal `%`,
 *    URL-encoded paths, anchors, directories, symlink escapes, traversal, and missing files.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assessSeatVerification,
  checkCitations,
  crossCheckDeclaredNumbers,
  documentPrintsNumber,
  extractDocumentNumbers,
  numbersMatchWithinTolerance,
  readCitedSource,
} from 'cabinet-core'
import { createMulberry32, pickOne, randInt } from './helpers/seeded-prng.ts'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function formatGrouped(digits: string): string {
  const [integer = '', fraction] = digits.split('.')
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/gu, ',')
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

const GAPS = ['', ' ', '\t', '\u00a0', '\u3000'] as const
const MINUSES = ['-', '\u2212', '\u2013', '\uFF0D'] as const
const CURRENCIES = ['', '¥', '$', '￥', '€', '£'] as const

describe('verify number trust invariants (parse-and-compare)', () => {
  it('satisfies representation invariance and magnitude/sign separation across 200 seeded trials', () => {
    const rng = createMulberry32(20261221)
    for (let trial = 0; trial < 200; trial += 1) {
      const integer = randInt(rng, 1, 9_999)
      const fracDigits = randInt(rng, 0, 4)
      const frac = fracDigits === 0 ? '' : `.${String(randInt(rng, 1, 10 ** fracDigits - 1)).padStart(fracDigits, '0')}`
      const rawMantissa = `${integer}${frac}`
      const mantissa = Number(rawMantissa)
      const groupedMantissa = formatGrouped(rawMantissa)
      const unitChoice = pickOne(rng, ['plain', '万', '亿'] as const)
      const scale = unitChoice === '万' ? 10_000 : unitChoice === '亿' ? 100_000_000 : 1
      const unitText = unitChoice === 'plain' ? '' : unitChoice
      const gap = unitChoice === 'plain' ? '' : pickOne(rng, GAPS)
      const trailingZeros = frac === '' ? pickOne(rng, ['', '.0', '.00'] as const) : pickOne(rng, ['', '0', '00'] as const)
      const spellingBase = `${pickOne(rng, [rawMantissa, groupedMantissa] as const)}${trailingZeros}`
      const magnitude = mantissa * scale

      // Positive spelling (with optional currency & trailing unit word)
      const currency = pickOne(rng, CURRENCIES)
      const posDoc = `指标：${currency}${spellingBase}${gap}${unitText}元。`
      expect(documentPrintsNumber(posDoc, magnitude), `trial=${trial} pos=${posDoc}`).toBe(true)
      expect(documentPrintsNumber(posDoc, -magnitude), `trial=${trial} pos-vs-neg=${posDoc}`).toBe(false)
      if (unitChoice !== 'plain') {
        expect(documentPrintsNumber(posDoc, mantissa), `trial=${trial} unscaled=${posDoc}`).toBe(false)
      }

      // Negative spelling: Unicode minus / currency-adjacent sign / accounting parens
      const minus = pickOne(rng, MINUSES)
      const negKind = pickOne(rng, ['prefix', 'after-currency', 'paren-ascii', 'paren-full', 'paren-unit-out'] as const)
      const negDoc = negKind === 'prefix'
        ? `变动 ${minus}${currency}${spellingBase}${gap}${unitText}`
        : negKind === 'after-currency'
          ? `变动 ${currency || '¥'}${minus}${spellingBase}${gap}${unitText}`
          : negKind === 'paren-ascii'
            ? `亏损 (${currency}${spellingBase}${gap}${unitText})`
            : negKind === 'paren-full'
              ? `亏损（${currency}${spellingBase}${gap}${unitText}）`
              : `亏损 (${currency}${spellingBase})${gap}${unitText}`
      expect(documentPrintsNumber(negDoc, -magnitude), `trial=${trial} neg=${negDoc}`).toBe(true)
      expect(documentPrintsNumber(negDoc, magnitude), `trial=${trial} neg-vs-pos=${negDoc}`).toBe(false)
      if (unitChoice !== 'plain') {
        expect(documentPrintsNumber(negDoc, -mantissa), `trial=${trial} neg-unscaled=${negDoc}`).toBe(false)
      }

      // Poisoned suffixes / malformed syntax never prove the bare mantissa
      const si = pickOne(rng, ['K', 'M', 'B'] as const)
      expect(documentPrintsNumber(`估值 ${rawMantissa}${pickOne(rng, GAPS)}${si}`, mantissa), `trial=${trial} si`).toBe(false)
      expect(documentPrintsNumber(`测算 ${rawMantissa} e3`, mantissa), `trial=${trial} spaced-exp`).toBe(false)
      expect(documentPrintsNumber(`版本 ${rawMantissa}.1.2`, mantissa), `trial=${trial} version`).toBe(false)
      expect(documentPrintsNumber(`复合 ${integer}万${randInt(rng, 1, 9)}千`, integer * 10_000), `trial=${trial} compound-wan`).toBe(false)
      expect(documentPrintsNumber(`复合 ${integer}亿${randInt(rng, 1, 9)}千`, integer * 100_000_000), `trial=${trial} compound-yi`).toBe(false)
    }
  })

  it('enforces single-pass edge cases: prose commas, malformed commas, dates, scientific, non-SI units, and strict zero', () => {
    expect(extractDocumentNumbers('revenue 500, profit 600')).toEqual([500, 600])
    expect(extractDocumentNumbers('bad 1,2345 and 1,234,56.78 and 1,234.56.78')).toEqual([])
    expect(extractDocumentNumbers('sentence final 12.5.')).toEqual([12.5])
    expect(extractDocumentNumbers('date 2026-12-03T01:00:00Z')).toEqual([])
    expect(extractDocumentNumbers('As of 2026-12-03.')).toEqual([])
    expect(extractDocumentNumbers('date 2026-12-03 01:00:00+08:00, total 500')).toEqual([500])
    expect(documentPrintsNumber('As of 2026-12-03.', 2026)).toBe(false)
    expect(documentPrintsNumber('date 2026-12-03', 2026)).toBe(false)
    expect(documentPrintsNumber('date 2026-12-03', 12)).toBe(false)
    expect(documentPrintsNumber('date 2026-12-03', -12)).toBe(false)
    expect(documentPrintsNumber('$100-$500', -500)).toBe(false)
    expect(documentPrintsNumber('100-¥500', -500)).toBe(false)
    expect(documentPrintsNumber('亏损 (500e3)', -500_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500e3)', 500_000)).toBe(false)
    expect(documentPrintsNumber('version 12.500.1', 12.5)).toBe(false)
    expect(documentPrintsNumber('version 12.0.1', 12)).toBe(false)
    expect(extractDocumentNumbers('weight 100kg, tiny 1e-21, sci 12.5e3')).toEqual([100, 1e-21, 12_500])
    expect(documentPrintsNumber('测算值 12.5e3 元', 12.5)).toBe(false)
    expect(documentPrintsNumber('测算值 12.5 e3 元', 12.5)).toBe(false)
    expect(documentPrintsNumber('营收 1,500 万', 15_000_000)).toBe(true)
    expect(documentPrintsNumber('营收 1,500 万', 1500)).toBe(false)
    expect(documentPrintsNumber('亏损 (500) 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500) 万元', 500)).toBe(false)
    expect(documentPrintsNumber('增长率为 0', 1e-21)).toBe(false)
    expect(numbersMatchWithinTolerance(0, 0)).toBe(true)
    expect(numbersMatchWithinTolerance(0, 1e-21)).toBe(false)
    expect(numbersMatchWithinTolerance(-0, 0)).toBe(true)
    expect(numbersMatchWithinTolerance(100, -100)).toBe(false)
    expect(numbersMatchWithinTolerance(Number.NaN, 0)).toBe(false)

    // crossCheckDeclaredNumbers extracts once and downgrades non-finite/missing figures.
    const cross = crossCheckDeclaredNumbers('净额 1,234.5678 万元', [
      { label: 'ok', value: 12_345_678, kind: 'figure' },
      { label: 'bad-mag', value: 1234.5678, kind: 'figure' },
      { label: 'inf', value: Number.POSITIVE_INFINITY, kind: 'total' },
    ])
    expect(cross.verified).toEqual(['ok'])
    expect(cross.mismatches.map(m => [m.label, m.reason])).toEqual([
      ['bad-mag', 'not-in-document'],
      ['inf', 'not-finite'],
    ])
    expect(assessSeatVerification({
      documentText: '净额 1,234.5678 万元',
      declared: [{ label: 'bad-mag', value: 1234.5678, kind: 'figure' }],
    }).trust).toBe('seat-declared')
  })

  it('maintains exact accept/refuse differential parity between checkCitations and readCitedSource', () => {
    const base = mkdtempSync(join(tmpdir(), 'verify-inv-'))
    tempDirs.push(base)
    const ws = join(base, 'ws')
    const outside = join(base, 'outside')
    mkdirSync(join(ws, 'sources'), { recursive: true })
    mkdirSync(join(ws, 'subdir'), { recursive: true })
    mkdirSync(outside, { recursive: true })

    writeFileSync(join(ws, 'plain.md'), 'line 1\nline 2\nline 3\n', 'utf8')
    writeFileSync(join(ws, '100% 进展.md'), 'percent file line 1\npercent file line 2\n', 'utf8')
    writeFileSync(join(ws, 'sources', 'Q3 Budget.md'), 'q3 line 1\nq3 line 2\n', 'utf8')
    writeFileSync(join(ws, '方案.md'), 'plan line 1\nplan line 2\n', 'utf8')
    writeFileSync(join(outside, 'secret.md'), 'outside secret\n', 'utf8')
    symlinkSync(join(outside, 'secret.md'), join(ws, 'escape.md'))

    const cases = [
      { target: 'plain.md', expectedOk: true },
      { target: 'plain.md:L1-L2', expectedOk: true },
      { target: '100% 进展.md', expectedOk: true },
      { target: 'sources/Q3%20Budget.md', expectedOk: true },
      { target: '%E6%96%B9%E6%A1%88.md', expectedOk: true },
      { target: 'subdir', expectedOk: false },
      { target: 'escape.md', expectedOk: false },
      { target: '../outside/secret.md', expectedOk: false },
      { target: 'missing.md', expectedOk: false },
    ] as const

    for (const c of cases) {
      const checked = checkCitations(ws, [{ target: c.target, claim: 'parity' }])
      expect(checked.kind, c.target).toBe('ok')
      const citeOk = checked.kind === 'ok' && checked.value.problems.length === 0
      const readRes = readCitedSource(ws, c.target)
      expect(citeOk, `checkCitations(${c.target})`).toBe(c.expectedOk)
      expect(readRes.ok, `readCitedSource(${c.target})`).toBe(c.expectedOk)
      expect(citeOk, `parity(${c.target})`).toBe(readRes.ok)
    }
  })
})
