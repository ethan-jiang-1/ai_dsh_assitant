/**
 * Round-4 R4 verify number-trust regressions (BUG-795, 798, 799, 801, 805).
 *
 * One pure module (`verification-trust.ts`) decides whether a declared number is printed in the
 * delivered text: a false positive promotes a forged figure to `host-recomputed`, a false negative
 * rejects an honestly printed number. Both directions are pinned here.
 */
import { describe, expect, it } from 'vitest'
import {
  assessSeatVerification,
  crossCheckDeclaredNumbers,
  documentPrintsNumber,
} from 'cabinet-core'
import { PRINTED_NUMBER_CASES } from '../fixtures/adversarial-input-corpus.ts'

describe('Round-4 R4 verify number trust', () => {
  it('shared PRINTED_NUMBER_CASES corpus matches expected trust verdict via assessSeatVerification', () => {
    for (const c of PRINTED_NUMBER_CASES) {
      const res = assessSeatVerification({
        documentText: c.text,
        declared: [{ label: c.label, value: c.value, kind: 'figure' }],
      })
      expect(res.trust, c.label).toBe(c.expected ? 'host-recomputed' : 'seat-declared')
    }
  })

  it('a space before a Chinese unit, SI suffix or scientific exponent no longer lets a smaller value match', () => {
    // The wrong-magnitude declarations the audit found: `1,500 万` = 15,000,000 must not prove 1500.
    expect(documentPrintsNumber('总营收 1,500 万', 1500)).toBe(false)
    expect(documentPrintsNumber('总营收 1,500 万', 15_000_000)).toBe(true)
    expect(documentPrintsNumber('净利润 500 万元', 500)).toBe(false)
    expect(documentPrintsNumber('净利润 500 万元', 5_000_000)).toBe(true)
    expect(documentPrintsNumber('预算约 7.5 万元', 7.5)).toBe(false)
    expect(documentPrintsNumber('预算约 7.5 万元', 75_000)).toBe(true)
    expect(documentPrintsNumber('成本 100 千元', 100)).toBe(false)
    expect(documentPrintsNumber('估值 50 M 元', 50)).toBe(false)
    expect(documentPrintsNumber('测算值 12.5 e3', 12.5)).toBe(false)
    expect(documentPrintsNumber('资产 1,200 亿', 1200)).toBe(false)
    expect(documentPrintsNumber('资产 1,200 亿', 120_000_000_000)).toBe(true)
    expect(documentPrintsNumber('营收 1 亿元', 1)).toBe(false)
    expect(documentPrintsNumber('营收 1 亿元', 100_000_000)).toBe(true)
    expect(documentPrintsNumber('利润 1234 万元', 1234)).toBe(false)
    expect(documentPrintsNumber('利润 1234 万元', 12_340_000)).toBe(true)

    // Whitespace is whitespace: full-width space / NBSP / tab must not reopen the hole.
    for (const gap of [' ', '\u3000', '\u00a0', '\t']) {
      expect(documentPrintsNumber(`总营收 1,500${gap}万元`, 1500), JSON.stringify(gap)).toBe(false)
      expect(documentPrintsNumber(`总营收 1,500${gap}万元`, 15_000_000), JSON.stringify(gap)).toBe(true)
    }

    // A spaced compound quantifier is still a compound quantifier, not the first unit alone.
    expect(documentPrintsNumber('预算 5 万 3 千 元', 50_000)).toBe(false)
    expect(documentPrintsNumber('营收 1 亿 2 千 万', 100_000_000)).toBe(false)

    // Unrelated unit-less words are untouched (`个` is not a magnitude).
    expect(documentPrintsNumber('增幅 5 个百分点', 5)).toBe(true)

    // crossCheck / assess must downgrade instead of issuing a host-recomputed verdict.
    const cross = crossCheckDeclaredNumbers('总营收 1,500 万', [{ label: 'x', value: 1500, kind: 'figure' }])
    expect(cross.verified).toEqual([])
    expect(cross.mismatches.map(m => m.reason)).toEqual(['not-in-document'])
    expect(assessSeatVerification({
      documentText: '总营收 1,500 万',
      declared: [{ label: 'x', value: 1500, kind: 'figure' }],
    }).trust).toBe('seat-declared')
  })

  it('matrix: every spacing and grouping spelling of one magnitude gets the same verdict', () => {
    const fifteenMillion = [
      '15000000',
      '15,000,000',
      '1500万',
      '1500 万',
      '1,500万',
      '1,500 万',
      '1,500\u3000万',
      '1500万元',
      '1,500 万元',
    ]
    for (const text of fifteenMillion) {
      expect(documentPrintsNumber(text, 15_000_000), text).toBe(true)
      expect(documentPrintsNumber(text, 1500), text).toBe(false)
    }

    for (const text of ['1亿', '1 亿', '1亿元', '1 亿元', '1.0 亿', '1.00亿']) {
      expect(documentPrintsNumber(text, 100_000_000), text).toBe(true)
      expect(documentPrintsNumber(text, 1), text).toBe(false)
    }

    // SI and scientific notation are rejected with or without a space.
    for (const text of ['50M', '50 M', '50  M', '50\u00a0M']) {
      expect(documentPrintsNumber(text, 50), text).toBe(false)
    }
    for (const text of ['12.5e3', '12.5 e3', '12.5\u3000e3']) {
      expect(documentPrintsNumber(text, 12.5), text).toBe(false)
    }
  })

  it('full-precision Chinese-unit spellings match exactly while out-of-tolerance rounded forms stay rejected', () => {
    expect(documentPrintsNumber('1.23456789亿', 123_456_789)).toBe(true)
    expect(documentPrintsNumber('1.23456789 亿', 123_456_789)).toBe(true)
    expect(documentPrintsNumber('1.234567890亿', 123_456_789)).toBe(true)
    expect(documentPrintsNumber('1.23456789万', 12_345.6789)).toBe(true)
    expect(documentPrintsNumber('1234.56789012万', 12_345_678.9012)).toBe(true)
    // Rounded forms beyond the relative 1e-9 tolerance stay refused (BUG-704 is not relaxed).
    expect(documentPrintsNumber('1.2345678亿', 123_456_789)).toBe(false)
    expect(documentPrintsNumber('1.2345678 亿', 123_456_789)).toBe(false)
    expect(documentPrintsNumber('1 亿', 100_000_049)).toBe(false)
    // Existing legal forms stay green.
    expect(documentPrintsNumber('7.5万', 75_000)).toBe(true)
    expect(documentPrintsNumber('营收 1.2 亿', 120_000_000)).toBe(true)
  })

  it('tiny non-zero values never match a printed zero after toLocaleString rounding', () => {
    expect(documentPrintsNumber('增长率为 0。', 1e-21)).toBe(false)
    expect(documentPrintsNumber('增长率为 0.0。', 1e-21)).toBe(false)
    expect(documentPrintsNumber('增长率为 0。', 1e-22)).toBe(false)
    expect(documentPrintsNumber('0', 1e-21)).toBe(false)
    expect(documentPrintsNumber('0 万', 1e-21)).toBe(false)
    expect(documentPrintsNumber('0.0 万', 1e-21)).toBe(false)
    expect(documentPrintsNumber('增长率为 0。', 1e-7)).toBe(false)
    // Real zero is still zero, and exact tiny spellings still count.
    expect(documentPrintsNumber('增长率为 0。', 0)).toBe(true)
    expect(documentPrintsNumber('概率 1e-21', 1e-21)).toBe(true)
    expect(documentPrintsNumber('概率 0.0000001', 1e-7)).toBe(true)

    const assessment = assessSeatVerification({
      documentText: '增长率为 0。',
      declared: [{ label: '概率', value: 1e-21, kind: 'figure' }],
    })
    expect(assessment.trust).toBe('seat-declared')
    expect(assessment.mismatches.map(m => m.reason)).toEqual(['not-in-document'])
  })

  it('accounting parentheses prove the matching negative declaration and never a positive one', () => {
    expect(documentPrintsNumber('亏损 (500) 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损（500）万元', -5_000_000)).toBe(true)
    // The unit outside the parens still sets the magnitude: `(500) 万元` is not -500.
    expect(documentPrintsNumber('亏损 (500) 万元', -500)).toBe(false)
    expect(documentPrintsNumber('亏损 (1,200) 元', -1200)).toBe(true)
    expect(documentPrintsNumber('现金流净额 (¥1,200) 元', -1200)).toBe(true)
    // Parentheses around a unit magnitude are a negative magnitude too.
    expect(documentPrintsNumber('亏损 (500 万) 元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500 万) 元', -500)).toBe(false)
    // Positive declarations must still never match the parenthesis form.
    expect(documentPrintsNumber('亏损 (500) 万元', 500)).toBe(false)
    expect(documentPrintsNumber('亏损 (500) 万元', 5_000_000)).toBe(false)
    expect(documentPrintsNumber('现金流净额 (¥1,200) 元', 1200)).toBe(false)
    // Existing signed forms keep working.
    expect(documentPrintsNumber('净亏损 -¥500', -500)).toBe(true)
    expect(documentPrintsNumber('净亏损 \u2212500', -500)).toBe(true)
  })

  it('integer 万/亿 values also match trailing-zero decimal spellings', () => {
    expect(documentPrintsNumber('1.0万', 10_000)).toBe(true)
    expect(documentPrintsNumber('1.00 万', 10_000)).toBe(true)
    expect(documentPrintsNumber('1.0 亿', 100_000_000)).toBe(true)
    expect(documentPrintsNumber('1.50 万', 15_000)).toBe(true)
    expect(documentPrintsNumber('1.0 万元', 10_000)).toBe(true)
    expect(documentPrintsNumber('1,500.00 万', 15_000_000)).toBe(true)
    expect(documentPrintsNumber('0.0万', 0)).toBe(true)
    expect(documentPrintsNumber('0.0 亿', 0)).toBe(true)
    // The trailing zero must not make a smaller declaration match the unit magnitude.
    expect(documentPrintsNumber('1.0 万', 1)).toBe(false)
    expect(documentPrintsNumber('项目支出 100.0万元', 100)).toBe(false)
  })
})
