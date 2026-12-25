/**
 * Deterministic verification gates in `cabinet-core`: memo gate, arithmetic gate, citations gate,
 * and decoupled pure review criteria.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DATA_OPS_CRITERION,
  DECISION_MEMO_CRITERION,
  MEMO_SECTIONS,
  RESEARCH_SYNTHESIS_CRITERION,
  arithmeticClean,
  checkArithmetic,
  classifyScript,
  checkCitations,
  checkDecisionMemo,
  missingMemoSectionMessage,
  checkRelativeLinks,
  assessSeatVerification,
  checkSequenceContinuity,
  checkSourceFreshness,
  crossCheckDeclaredNumbers,
  documentPrintsNumber,
  citationsFromRecord,
  snapshotSourceFiles,
} from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('cabinet-core pure review criteria', () => {
  it('exposes decoupled criteria without V1 WorkerPack tool/admission shells', () => {
    expect(DECISION_MEMO_CRITERION.gate).toBe('facts-and-placeholders')
    expect(RESEARCH_SYNTHESIS_CRITERION.gate).toBe('citations-resolvable')
    expect(DATA_OPS_CRITERION.gate).toBe('arithmetic-verified')
    expect('tools' in DECISION_MEMO_CRITERION).toBe(false)
  })
})

describe('cabinet-core checkDecisionMemo', () => {
  it('accepts complete memos and rejects placeholders or empty headings', () => {
    const clean = MEMO_SECTIONS.map(s => `## ${s}\n\nVerified detail`).join('\n\n')
    const okVerdict = checkDecisionMemo(clean)
    if (okVerdict.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(okVerdict.value.sectionsFound).toEqual([...MEMO_SECTIONS])
    expect(okVerdict.value.placeholders).toEqual([])

    const bad = '## Facts\n\nrevenue TBD and X%\n\n## Assumptions\n\n[fill this]\n'
    const badVerdict = checkDecisionMemo(bad)
    if (badVerdict.kind !== 'ok') throw new Error('unexpected corrupt')
    // BUG-923: line 3 carries two distinct placeholders (`TBD` and `X%`); both must be reported.
    expect(badVerdict.value.placeholders.map(p => p.line)).toEqual([3, 3, 7])
    expect(checkDecisionMemo('   ').kind).toBe('corrupt')
  })

  it('BUG-117: judges structure not language — bilingual/numbered/compound headings pass, bare placeholders fail, explained backfills pass', () => {
    const zh = [
      '# 销售团队 Party 三档预算方案',
      '',
      '## 一、事实',
      '',
      '- 去年同类活动人均 380 元',
      '',
      '## 2. 假设',
      '',
      '- 参加人数 40 人',
      '',
      '## 备选方案：',
      '',
      '- A 档 8,000 / B 档 15,000',
      '',
      '## 建议',
      '',
      '- 推荐 B 档 15,000 元',
      '',
      '## 未决问题',
      '',
      '- 待补：缺 2025 年工资薪金总额，需财务补，影响 A 档测算',
    ].join('\n')
    const verdict = checkDecisionMemo(zh)
    if (verdict.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(verdict.value.sectionsFound).toEqual([...MEMO_SECTIONS])
    // Numbering and a trailing colon are stripped, so the message can echo a recognizable heading.
    for (const heading of ['事实', '假设', '备选方案', '建议', '未决问题']) expect(verdict.value.headings).toContain(heading)
    expect(verdict.value.placeholders).toEqual([])
    expect(verdict.value.backfills).toHaveLength(1)
    expect(verdict.value.backfills[0]?.detail).toContain('须财务补'.slice(1))

    const compound = checkDecisionMemo('## Facts & Assumptions\n\n- 40 人\n')
    if (compound.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(compound.value.sectionsFound).toEqual(['Facts', 'Assumptions'])

    const bare = checkDecisionMemo('## 事实\n\n- 时间待定\n')
    if (bare.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(bare.value.placeholders).toHaveLength(1)
    expect(bare.value.backfills).toEqual([])

    const explained = checkDecisionMemo('## 事实\n\n- 待补：缺 2025 年工资薪金总额，需财务补\n')
    if (explained.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(explained.value.placeholders).toEqual([])
    expect(explained.value.backfills).toHaveLength(1)

    // The failure message teaches the door: accepted bilingual headings + what was actually seen.
    const message = missingMemoSectionMessage('Facts', ['假设', '建议'])
    expect(message).toContain('事实')
    expect(message).toContain('本次识别到的标题：假设 | 建议')
  })
})

describe('cabinet-core checkArithmetic', () => {
  const figures = [
    { label: 'q1', value: 100, script: 'calc.py' },
    { label: 'q2', value: 150.5, script: 'calc.py' },
  ]

  it('passes reconciled sums and refuses missing scripts, wrong totals, NaN, and duplicates', () => {
    const clean = checkArithmetic(figures, [{ label: 'h1', over: ['q1', 'q2'], value: 250.5, script: 'calc.py' }])
    if (clean.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(arithmeticClean(clean.value)).toBe(true)

    const mismatch = checkArithmetic(figures, [{ label: 'h1', over: ['q1', 'q2'], value: 300, script: 'calc.py' }])
    if (mismatch.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(mismatch.value.problems[0]?.reason).toBe('total-mismatch')

    const noScript = checkArithmetic([{ label: 'q1', value: 100, script: ' ' }])
    if (noScript.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(noScript.value.problems[0]?.reason).toBe('no-script')

    expect(checkArithmetic([]).kind).toBe('corrupt')
  })
})

describe('cabinet-core checkCitations & citationsFromRecord', () => {
  it('validates local files and HTTP(S) URLs while refusing missing paths, symlinks, and file:// schemes', () => {
    const root = mkdtempSync(join(tmpdir(), 'core-cite-'))
    dirs.push(root)
    const ws = join(root, 'ws')
    const outside = join(root, 'outside')
    mkdirSync(join(ws, 'data'), { recursive: true })
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(ws, 'data', 'q3.csv'), 'a,b\n1,2\n', 'utf8')
    writeFileSync(join(outside, 'secret.txt'), 'nope', 'utf8')
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'data', 'link.txt'))

    const parsed = citationsFromRecord([
      '# Delivery',
      '## Evidence',
      '- `data/q3.csv` — Q3 revenue table',
      '- https://example.com/report — Industry benchmark',
      '- file:///etc/passwd — Forbidden scheme',
      '- data/link.txt — Symlink escape',
      '- data/missing.csv — Hallucinated path',
    ].join('\n'))
    expect(parsed).toHaveLength(5)

    const verdict = checkCitations(ws, parsed)
    if (verdict.kind !== 'ok') throw new Error(`unexpected ${verdict.kind}`)
    expect(verdict.value.problems.map(p => p.reason)).toEqual([
      'unsupported-scheme',
      'outside-workspace',
      'missing-local-file',
    ])
  })
})

describe('cabinet-core checkRelativeLinks & checkSequenceContinuity (BUG-100/102)', () => {
  it('flags broken relative links with file name and line, label/target number mismatches, and sequence gaps', () => {
    const dir = mkdtempSync(join(tmpdir(), 'verify-links-'))
    dirs.push(dir)
    writeFileSync(join(dir, '04-交易结构建议与尽调清单.md'), '# 04', 'utf8')
    writeFileSync(join(dir, '06-首30-60-90天行动表.md'), '# 06', 'utf8')
    writeFileSync(join(dir, '07-待补输入与谈判问答.md'), '# 07', 'utf8')

    // Broken link → missing (with line number); http/# targets are exempt.
    const broken = checkRelativeLinks('[详情](04-交易结构建议与尽调清单.md)\n[x](missing-file.md)\n[web](https://example.com/a.md)\n[jump](#section)', dir)
    expect(broken.problems).toEqual([{ line: 2, label: 'x', target: 'missing-file.md', reason: 'missing' }])

    // Table-style label mismatch (05- label → 06- target) → mismatch; agreeing numbers pass.
    const mismatch = checkRelativeLinks(
      '| [05-首 30/60/90 天行动表](06-首30-60-90天行动表.md) |\n| [07-待补输入与谈判问答](07-待补输入与谈判问答.md) |',
      dir,
    )
    expect(mismatch.problems).toEqual([
      { line: 1, label: '05-首 30/60/90 天行动表', target: '06-首30-60-90天行动表.md', reason: 'mismatch' },
    ])

    // Sequence continuity: 04 → 06/07 gap warns as `05`; no NN- prefix files → no gap.
    expect(checkSequenceContinuity(['00-结论摘要.md', '01-流程.md', '02-红旗.md']).missing).toEqual([])
    expect(checkSequenceContinuity(['04-交易结构建议与尽调清单.md', '06-首30-60-90天行动表.md', '07-待补输入与谈判问答.md']).missing).toEqual(['05'])
    expect(checkSequenceContinuity(['README.md', 'notes.txt']).missing).toEqual([])
  })

  it('BUG-115: `script` is really checked — expressions are evaluated, shipped files must exist, prose is refused', () => {
    // A computable expression that agrees with the declared value passes and is counted as recomputed.
    const exact = checkArithmetic(
      [{ label: 'party', value: 450, script: '360+90' }],
      [{ label: 'total', over: ['party'], value: 450, script: '360+90' }],
    )
    if (exact.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(exact.value.problems).toEqual([])
    expect(exact.value.recomputed).toBe(2)

    // A wrong expression now fails instead of being taken on faith.
    const wrong = checkArithmetic([{ label: 'party', value: 999, script: '360+90' }])
    if (wrong.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(wrong.value.problems.map(p => p.reason)).toEqual(['expression-mismatch'])

    // Prose (`3.5kg x 168`) is not a script and is refused with actionable wording.
    const prose = checkArithmetic([{ label: 'party', value: 588, script: '3.5kg x 168' }])
    if (prose.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(prose.value.problems.map(p => p.reason)).toEqual(['not-computable'])
    expect(prose.value.problems[0]?.detail).toContain('可求值算式')

    // A shipped file path must really exist — `missing-script` is reachable in production.
    const missing = checkArithmetic([{ label: 'party', value: 450, script: 'calc.py' }], [], { scriptExists: () => false })
    if (missing.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(missing.value.problems.map(p => p.reason)).toEqual(['missing-script'])

    // Unparsable expressions are named as such, not silently accepted.
    const invalid = checkArithmetic([{ label: 'party', value: 4, script: '2+' }])
    if (invalid.kind !== 'ok') throw new Error('unexpected corrupt')
    expect(invalid.value.problems.map(p => p.reason)).toEqual(['expression-invalid'])
  })
})

describe('cabinet-core verification trust (BUG-116)', () => {
  const memo = '# Q3 简报\n\n- Q3 营收 1,300 万\n- 成本 800 万\n'

  it('ties declared numbers back to the document body', () => {
    // BUG-795: `1,300 万` is 13,000,000 — the old expectation (1300) was the spaced-万 bypass.
    expect(documentPrintsNumber(memo, 13_000_000)).toBe(true)
    expect(documentPrintsNumber(memo, 1300)).toBe(false)
    expect(documentPrintsNumber(memo, 8_000_000)).toBe(true)
    expect(documentPrintsNumber(memo, 800)).toBe(false)
    expect(documentPrintsNumber(memo, 1234)).toBe(false)
    // Substring matches inside a longer number must not count.
    expect(documentPrintsNumber('营收 17,500 元', 7500)).toBe(false)
    const cross = crossCheckDeclaredNumbers(memo, [
      { label: '营收合计', value: 13_000_000, kind: 'figure' },
      { label: '伪造数字', value: 9999, kind: 'figure' },
    ])
    expect(cross.verified).toEqual(['营收合计'])
    expect(cross.mismatches).toEqual([{ label: '伪造数字', value: 9999, kind: 'figure', reason: 'not-in-document' }])
  })

  it('downgrades a seat-written record to 席位自报 whenever the host cannot re-derive it', () => {
    const honest = assessSeatVerification({ documentText: memo, declared: [{ label: '营收合计', value: 13_000_000, kind: 'figure' }] })
    expect(honest.trust).toBe('host-recomputed')
    expect(honest.downgradeReason).toBeUndefined()

    const forged = assessSeatVerification({ documentText: memo, declared: [{ label: '营收合计', value: 9999, kind: 'figure' }] })
    expect(forged.trust).toBe('seat-declared')
    expect(forged.downgradeReason).toContain('找不到')

    const empty = assessSeatVerification({ documentText: memo, declared: [] })
    expect(empty.trust).toBe('seat-declared')
    expect(empty.downgradeReason).toContain('没有声明')
  })
})

describe('BUG-134/136/140/141: arithmetic, numbers, memo and links admit legal input and block the bypass', () => {
  it('classifies a pure division as an expression, never as a script path', () => {
    expect(classifyScript('120 / 3')).toBe('expression')
    expect(classifyScript('(360+120+90)/100')).toBe('expression')
    expect(classifyScript('calc.mjs')).toBe('path')
    expect(classifyScript('scripts/calc.mjs')).toBe('path')
    expect(classifyScript('按 120 / 3 测算')).toBe('prose')
    const verdict = checkArithmetic([{ label: '人均', value: 40, script: '120 / 3' }])
    expect(verdict.kind).toBe('ok')
    if (verdict.kind === 'ok') {
      expect(verdict.value.recomputed).toBe(1)
      expect(verdict.value.problems).toEqual([])
    }
  })

  it('matches Chinese 万/亿 without a space, precise finance decimals and `.00` trailing zeros', () => {
    expect(documentPrintsNumber('预算约 7.5万 元', 75_000)).toBe(true)
    expect(documentPrintsNumber('预算约 7.5 万 元', 75_000)).toBe(true)
    expect(documentPrintsNumber('营收 1.2亿', 120_000_000)).toBe(true)
    expect(documentPrintsNumber('金额 1,234.567 元', 1234.567)).toBe(true)
    expect(documentPrintsNumber('金额 1,234.00 元', 1234)).toBe(true)
    expect(documentPrintsNumber('金额 1,234.5 元', 1234)).toBe(false)
    expect(documentPrintsNumber('金额 1,2345 元', 1234)).toBe(false)
  })

  it('BUG-189: rejects 0亿/0万 rounding bypasses, negative/date false positives, and matches grouped 万/亿', () => {
    // 1. Non-zero values < 50 must NEVER round to `0 亿` or `0 万` and pass against `0 亿` text
    const zeroYiMemo = '# Q3 财务简报\n\n- 外部新增融资：0 亿\n- 本期费用：0 万\n'
    const forged = assessSeatVerification({
      documentText: zeroYiMemo,
      declared: [
        { label: '虚构营收', value: 42, kind: 'figure' },
        { label: '虚构毛利率', value: 37.5, kind: 'figure' },
        { label: '虚构单价', value: 0.001, kind: 'figure' },
      ],
    })
    expect(forged.trust).toBe('seat-declared')
    expect(forged.mismatches.map(m => m.label)).toEqual(['虚构营收', '虚构毛利率', '虚构单价'])
    // Actual zero legitimately matches `0 亿` / `0 万`
    expect(documentPrintsNumber(zeroYiMemo, 0)).toBe(true)

    // 2. Positive numbers must not match negative numbers, dates, or multi-dot version strings
    expect(documentPrintsNumber('- 净利润：-500 万元\n- 日期：2026-12-03', 500)).toBe(false)
    expect(documentPrintsNumber('- 日期：2026-12-03', 12)).toBe(false)
    expect(documentPrintsNumber('version 12.500.1', 12.5)).toBe(false)
    expect(documentPrintsNumber('version 12.0.1', 12)).toBe(false)
    // Complementary positive cases: negative declared matches `-500`, sentence-final `12.5.` still matches
    expect(documentPrintsNumber('- 净利润：-500 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('- 净利润：-500 万元', -500)).toBe(false)
    expect(documentPrintsNumber('Revenue is 12.5.', 12.5)).toBe(true)

    // 3. Thousands-grouped 万/亿 variants match cleanly
    expect(documentPrintsNumber('总营收 1,500 万，资产 1,200 亿', 15_000_000)).toBe(true)
    expect(documentPrintsNumber('总营收 1,500 万，资产 1,200 亿', 120_000_000_000)).toBe(true)
  })

  it('reads a section whose body starts with a deeper subheading, ignores the H1 alias and fenced examples', () => {
    const memo = [
      '# 决策备忘：备选方案',
      '',
      '## 事实与依据',
      '',
      '净营收 1,300 万（来源：Q3 报表）。',
      '',
      '## 备选方案',
      '',
      '### 方案 A：先试点',
      '',
      '试点三个月再铺开，成本最低。',
      '',
      '## 建议与取舍',
      '',
      '建议选方案 A。',
      '',
      '```md',
      '## 待补充',
      '（模板示例，不是正文占位）',
      '```',
    ].join('\n')
    const verdict = checkDecisionMemo(memo)
    expect(verdict.kind).toBe('ok')
    if (verdict.kind === 'ok') {
      expect(verdict.value.sectionsFound).toContain('Options')
      expect(verdict.value.placeholders).toEqual([])
    }
  })

  it('survives literal % names, decodes Chinese targets, skips code blocks and refuses escapes', () => {
    const root = mkdtempSync(join(tmpdir(), 'links-'))
    dirs.push(root)
    writeFileSync(join(root, '100% 进展.md'), '# done\n')
    writeFileSync(join(root, '方案.md'), '# plan\n')
    const markdown = [
      '- [百分百](100% 进展.md)',
      '- [编码中文](%E6%96%B9%E6%A1%88.md)',
      '- [越界](../../etc/passwd)',
      '',
      '```md',
      '- [示例](missing-example.md)',
      '```',
      '',
      '行内 `[示例](missing-inline.md)` 不算链接。',
    ].join('\n')
    const result = checkRelativeLinks(markdown, root)
    expect(result.problems).toEqual([{ line: 3, label: '越界', target: '../../etc/passwd', reason: 'missing' }])
  })

  it('BUG-192: checkRelativeLinks, snapshotSourceFiles, and checkSourceFreshness block symlink escapes and directories', () => {
    const base = mkdtempSync(join(tmpdir(), 'bug192-'))
    dirs.push(base)
    const ws = join(base, 'ws')
    const outside = join(base, 'outside')
    mkdirSync(ws, { recursive: true })
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, 'secret.md'), 'SECRET_V1', 'utf8')
    mkdirSync(join(ws, '02-subdir'), { recursive: true })
    symlinkSync(join(outside, 'secret.md'), join(ws, '01-escape.md'))
    symlinkSync(outside, join(ws, '03-symdir'))

    const linkResult = checkRelativeLinks(
      '- [01-外泄](01-escape.md)\n- [02-目录](02-subdir)\n- [03-目录穿透](03-symdir/../outside/secret.md)\n',
      ws,
    )
    expect(linkResult.problems).toEqual([
      { line: 1, label: '01-外泄', target: '01-escape.md', reason: 'missing' },
      { line: 2, label: '02-目录', target: '02-subdir', reason: 'missing' },
      { line: 3, label: '03-目录穿透', target: '03-symdir/../outside/secret.md', reason: 'missing' },
    ])

    expect(snapshotSourceFiles(ws, ['01-escape.md', '03-symdir/../outside/secret.md'])).toEqual([])

    const freshness = checkSourceFreshness(ws, [
      { path: '01-escape.md', mtimeMs: 1, sha256: 'deadbeef' },
    ])
    expect(freshness.staleCount).toBe(1)
    expect(freshness.entries[0]?.status).toBe('missing')
  })

  it('BUG-242/252/254/293/294/298/344/345/346: closes verification, citation, arithmetic, link and memo-gate bypasses', () => {
    // BUG-242 & BUG-293 & BUG-370: unit magnitude quantifiers, Unicode/accounting negatives, compound/SI/scientific spoof blocking
    expect(documentPrintsNumber('利润 1234万元', 1234)).toBe(false)
    expect(documentPrintsNumber('总量 5万亿元', 50_000)).toBe(false)
    expect(documentPrintsNumber('金额：12,345 元', 12)).toBe(false)
    expect(documentPrintsNumber('营收 1,234,567.89 元', 1)).toBe(false)
    expect(documentPrintsNumber('净利润：\u2212500 万元', 500)).toBe(false)
    expect(documentPrintsNumber('净利润：\u2013500 万元', 500)).toBe(false)
    expect(documentPrintsNumber('本期亏损 (500) 万元', 500)).toBe(false)
    expect(documentPrintsNumber('本期亏损（500）万元', 500)).toBe(false)
    expect(documentPrintsNumber('实际营收 5万3千元', 50_000)).toBe(false)
    expect(documentPrintsNumber('总资产 1亿2千万元', 100_000_000)).toBe(false)
    expect(documentPrintsNumber('项目支出 100千元', 100)).toBe(false)
    expect(documentPrintsNumber('项目支出 100.0万元', 100)).toBe(false)
    expect(documentPrintsNumber('估值 50M 元', 50)).toBe(false)
    expect(documentPrintsNumber('测算值 12.5e3 元', 12.5)).toBe(false)
    // Complementary positive cases for BUG-370
    expect(documentPrintsNumber('净利润：\u2212500 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('净利润：\u2013500 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('重量 100kg，净利润 500 元', 100)).toBe(true)
    expect(documentPrintsNumber('重量 100kg，净利润 500 元', 500)).toBe(true)

    // BUG-254 & BUG-294: comma validation, postfix percentage, no binary %, and no non-script path bypass
    const arithBad = checkArithmetic([
      { label: 'badComma', value: 15, script: '1,2 + 3' },
      { label: 'badMod', value: 0, script: '100 % 5' },
      { label: 'badPath', value: 1, script: './README.md' },
      { label: 'goodPct', value: 5, script: '100 * 5%' },
    ])
    expect(arithBad.kind).toBe('ok')
    if (arithBad.kind === 'ok') {
      expect(arithBad.value.problems.map(p => [p.label, p.reason])).toEqual([
        ['badComma', 'expression-invalid'],
        ['badMod', 'expression-invalid'],
        ['badPath', 'not-computable'],
      ])
    }

    // BUG-298 & BUG-346: Chinese colon, ordered lists, link titles, code fences, inline links/backticks
    const rec = [
      '## 证据',
      '- data/q3.csv：Q3 营收',
      '1. [Q3](data/q3.csv "optional title")',
      '- 收入 100 万（见 `inbox/q4.csv:L2-L5`）',
      '- **成本**：见 [成本表](inbox/cost.csv:L3)',
      '```md',
      '- `fake/in-fence.csv` — ignored',
      '# fake heading inside fence',
      '```',
      '- data/after-fence.csv：fence 之后依然在证据节',
    ].join('\n')
    expect(citationsFromRecord(rec).map(c => c.target)).toEqual([
      'data/q3.csv',
      'data/q3.csv',
      'inbox/q4.csv:L2-L5',
      'inbox/cost.csv:L3',
      'data/after-fence.csv',
    ])

    // BUG-252: #p<N> and #section=<name> existence checks
    const base = mkdtempSync(join(tmpdir(), 'core-cite-loc-'))
    dirs.push(base)
    writeFileSync(join(base, 'doc.md'), '# Title\n\n## Real Section\nOK\n', 'utf8')
    const citeVerdict = checkCitations(base, [
      { target: 'doc.md#section=Real Section', claim: 'exists' },
      { target: 'doc.md#section=DoesNotExist', claim: 'missing section' },
      { target: 'doc.md#p99', claim: 'missing page' },
    ])
    expect(citeVerdict.kind).toBe('ok')
    if (citeVerdict.kind === 'ok') {
      expect(citeVerdict.value.problems.map(p => p.reason)).toEqual(['section-not-found', 'page-out-of-range'])
    }

    // BUG-344: :L<n> suffixes, link titles, and 4-backtick fences in checkRelativeLinks
    writeFileSync(join(base, '01-data.csv'), 'a,b\n1,2\n', 'utf8')
    const relRes = checkRelativeLinks([
      '- [数据](01-data.csv:L2)',
      '- [缺失](02-missing.md "title")',
      '````md',
      '```md',
      '- [示例](not-real.md)',
      '```',
      '- [同在4反引号内](still-fenced.md)',
      '````',
    ].join('\n'), base)
    expect(relRes.problems).toEqual([{ line: 2, label: '缺失', target: '02-missing.md', reason: 'missing' }])

    // BUG-345: negated headings must not pass memo-gate, and 4-backtick fences must not close at 3 backticks
    const badMemo = [
      '# 备忘录',
      '## 事实核查完全失败',
      'x',
      '## 假设不可用',
      'x',
      '## 选项已过期',
      'x',
      '## 建议不要采纳任何方案',
      'x',
      '## 未决为零',
      'x',
      '````md',
      '```md',
      '- [TODO] fence example',
      '```',
      'still fenced TODO',
      '````',
    ].join('\r\n')
    const memoVerdict = checkDecisionMemo(badMemo)
    expect(memoVerdict.kind).toBe('ok')
    if (memoVerdict.kind === 'ok') {
      expect(memoVerdict.value.sectionsFound).toEqual([])
      expect(memoVerdict.value.placeholders).toEqual([])
    }
  })

  it('BUG-980 & BUG-987: rejects 4-space indented backtick fences, flags / and file: links, resolves ref links, and strips inline code & HTML comments', () => {
    // BUG-980: 4-space indented backticks are indented code lines per CommonMark, never fences
    const indentedFenceMemo = [
      '## 事实',
      'ok',
      '    ```',
      '## 假设',
      'x',
      '## 备选方案',
      'x',
      '## 建议',
      'x',
      '## 未决问题',
      'TBD',
    ].join('\n')
    const memoVerdict = checkDecisionMemo(indentedFenceMemo)
    expect(memoVerdict.kind).toBe('ok')
    if (memoVerdict.kind === 'ok') {
      expect(memoVerdict.value.headings).toEqual(['事实', '假设', '备选方案', '建议', '未决问题'])
      expect(memoVerdict.value.placeholders.map(p => p.match)).toEqual(['TBD'])
    }

    const base = mkdtempSync(join(tmpdir(), 'bug980-987-'))
    dirs.push(base)
    writeFileSync(join(base, 'ok.md'), '# ok\n', 'utf8')
    const linkRes = checkRelativeLinks([
      '    ```',
      '[broken](missing.md)',
      '[abs1](/etc/passwd)',
      '[abs2](file:///etc/passwd)',
      '[abs3](/no/such/file.md)',
      '[ref-bad][missing-ref]',
      '[ref-ok][good-ref]',
      '[mail](mailto:ops@example.com)',
      '[web](https://example.com)',
      'Inline `[ignored](code-missing.md)` and <!-- [commented](comment-missing.md) -->',
      '',
      '[missing-ref]: ref-target-missing.md',
      '[good-ref]: ok.md',
    ].join('\n'), base)
    expect(linkRes.problems).toEqual([
      { line: 2, label: 'broken', target: 'missing.md', reason: 'missing' },
      { line: 3, label: 'abs1', target: '/etc/passwd', reason: 'missing' },
      { line: 4, label: 'abs2', target: 'file:///etc/passwd', reason: 'missing' },
      { line: 5, label: 'abs3', target: '/no/such/file.md', reason: 'missing' },
      { line: 6, label: 'ref-bad', target: 'ref-target-missing.md', reason: 'missing' },
    ])

    // BUG-987: citationsFromRecord handles prose links, reference links, inline code, and multi-line HTML comments
    const parsedCitations = citationsFromRecord([
      '## 证据',
      '详见 [报告](missing.md) 了解详情。',
      '- [Claim][ref]',
      '- Example: `[fake](missing-code.md)`',
      '<!-- [fake2](missing2.md) -->',
      '<!--',
      '- [fake3](missing3.md)',
      '-->',
      '',
      '[ref]: ref-missing.md',
    ].join('\n'))
    expect(parsedCitations).toEqual([
      { target: 'missing.md', claim: '报告' },
      { target: 'ref-missing.md', claim: 'Claim' },
    ])

    // Review fixes (1, 2, 6, 7):
    // - Backticked evidence paths in bullets-with-links and table cells stay extracted while
    //   backticked markdown links stay ignored; dangling unmatched backtick is never emitted raw.
    // - `<!--` inside inline code and unclosed `<!--` do NOT swallow subsequent links.
    // - Angle-bracket destinations with `)` (`<a(b).md>`) are parsed cleanly.
    // - `javascript:`, `data:`, `<missing.md>`, 3-space fences, and tab fences are handled accurately.
    const richCitations = citationsFromRecord([
      '## 证据',
      '- [ok](a.md) and `inbox/q4.csv:L2-L5` plus `[fake](code-link.md)`',
      '- Example: `unclosed prose with dangling backtick',
      '- Real link after stray backtick: `[real-after-dangling](after-dangling.md)',
      '- Inline `<!--` must not swallow [after-code-comment](after.md)',
      '<!-- unclosed comment starts here',
      '- [after-unclosed](unclosed-visible.md)',
      '| Claim | Source |',
      '|---|---|',
      '| Rev | `sources/rev.csv:L1` `[fake](tbl-fake.md)` |',
    ].join('\n'))
    expect(richCitations.map(c => c.target)).toEqual([
      'a.md',
      'inbox/q4.csv:L2-L5',
      'after-dangling.md',
      'after.md',
      'unclosed-visible.md',
      'sources/rev.csv:L1',
    ])

    writeFileSync(join(base, 'a(b).md'), '# paren file\n', 'utf8')
    const extraLinks = checkRelativeLinks([
      '[angle-paren](<a(b).md>)',
      '[angle-missing](<missing.md>)',
      '[js](javascript:alert(1))',
      '[data](data:text/plain;base64,YQ==)',
      '   ```',
      '[inside-3space-fence](ignored-3space.md)',
      '   ```',
      '\t```',
      '[after-tab-fence](after-tab-missing.md)',
      'Inline `<!--` then [after-code](after-code-missing.md)',
      '<!-- unclosed',
      '[after-unclosed](after-unclosed-missing.md)',
    ].join('\n'), base)
    expect(extraLinks.problems).toEqual([
      { line: 2, label: 'angle-missing', target: 'missing.md', reason: 'missing' },
      // BUG-1028: balanced parentheses are part of the destination, so the full scheme is reported.
      { line: 3, label: 'js', target: 'javascript:alert(1)', reason: 'missing' },
      { line: 4, label: 'data', target: 'data:text/plain;base64,YQ==', reason: 'missing' },
      { line: 9, label: 'after-tab-fence', target: 'after-tab-missing.md', reason: 'missing' },
      { line: 10, label: 'after-code', target: 'after-code-missing.md', reason: 'missing' },
      { line: 12, label: 'after-unclosed', target: 'after-unclosed-missing.md', reason: 'missing' },
    ])
  })
})
