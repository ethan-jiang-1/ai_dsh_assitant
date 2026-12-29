/**
 * Round-4 R4b / BUG-847 & BUG-1121 regression: unified heading ownership across memo-gate and
 * citations-gate, compound spelling fidelity, and disjoint canonical alias advertising.
 */
import { describe, expect, it } from 'vitest'
import {
  MEMO_SECTIONS,
  checkDecisionMemo,
  citationsFromRecord,
  missingMemoSectionMessage,
} from 'cabinet-core'

describe('Round-4 R4b BUG-847 evidence heading compound spellings', () => {
  it('English "and" and comma compound evidence headings are recognized', () => {
    const body = '- data/q3.csv — Q3\n'
    expect(citationsFromRecord(`## Evidence and Sources\n${body}`)).toHaveLength(1)
    expect(citationsFromRecord(`## Evidence, Sources\n${body}`)).toHaveLength(1)
    expect(citationsFromRecord(`## 证据 and 来源\n${body}`)).toHaveLength(1)
  })

  it('a non-evidence heading is still not read as an evidence section', () => {
    expect(citationsFromRecord('## Options and Sources\n- data/q3.csv — Q3\n')).toHaveLength(0)
    expect(citationsFromRecord('## Evidence & Sources\n- data/q3.csv — Q3\n')).toHaveLength(1)
  })
})

// BUG-1121: memo Facts alias advertising must stay disjoint from strict evidence headings.
describe('Unified heading ownership across memo and citations gates', () => {
  it('keeps every advertised memo section alias disjoint from evidence headings', () => {
    for (const section of MEMO_SECTIONS) {
      const message = missingMemoSectionMessage(section, [])
      const match = /接受这些标题：(.+?)；/u.exec(message)
      expect(match, message).not.toBeNull()
      const aliases = (match?.[1] ?? '').split(' / ').map(item => item.trim()).filter(Boolean)
      expect(aliases.length, section).toBeGreaterThan(0)
      for (const alias of aliases) {
        expect(citationsFromRecord(`## ${alias}\n- data/missing.csv\n`), `${section}:${alias}`).toEqual([])
      }
    }
    const msg = missingMemoSectionMessage('Facts', ['假设'])
    expect(msg).toContain('事实')
    expect(msg).not.toContain('事实与依据')

    const legacy = checkDecisionMemo('## 事实与依据\n\n已核对。\n')
    expect(legacy.kind).toBe('ok')
    if (legacy.kind === 'ok') {
      expect(legacy.value.sectionsFound).toEqual(['Facts'])
    }
  })

  it('keeps Facts + calculation prose free of citation errors while keeping strict evidence checks intact', () => {
    const cleanFacts = [
      '# Q3 预算复核',
      '',
      '## 事实',
      '',
      '### 计算过程',
      '- 总预算 = 1000 + 500 = **1500**',
      '- 分项复核：',
      '- cloud：1180 − 1000 = +180',
      '',
      '## 假设',
      '币种按人民币处理。',
      '',
      '## 备选方案',
      '维持预算或调整额度。',
      '',
      '## 建议',
      '复核超支明细。',
      '',
      '## 未决问题',
      '待确认 cloud 审批单。',
    ].join('\n')

    const memo = checkDecisionMemo(cleanFacts)
    expect(memo.kind).toBe('ok')
    if (memo.kind === 'ok') {
      expect(memo.value.sectionsFound).toEqual(['Facts', 'Assumptions', 'Options', 'Recommendation', 'Open questions'])
    }
    expect(citationsFromRecord(cleanFacts)).toEqual([])

    const strictBody = [
      '- `confidential/secret-deal.md#section=CONFIDENTIAL`',
      '- `inbox/budget.xlsx#page=2`',
      '- `evidence` — 证据目录',
      '- file:///etc/passwd',
      '- /etc/passwd',
      '- ../outside.md',
      '##### 附注',
      '- data/missing.csv',
    ].join('\n')
    const expectedStrict = [
      'confidential/secret-deal.md#section=CONFIDENTIAL',
      'inbox/budget.xlsx#page=2',
      'evidence',
      'file:///etc/passwd',
      '/etc/passwd',
      '../outside.md',
      'data/missing.csv',
    ]
    for (const heading of ['## 证据', '## 事实与依据']) {
      expect(citationsFromRecord(`${heading}\n${strictBody}`).map(c => c.target), heading).toEqual(expectedStrict)
    }
  })

  it('preserves memo/evidence compound splitter fidelity and normalization edge cases', () => {
    for (const heading of ['## 未涉及假设\n\nok\n', '## 涉及事实\n\nok\n']) {
      const verdict = checkDecisionMemo(heading)
      expect(verdict.kind, heading).toBe('ok')
      if (verdict.kind === 'ok') {
        expect(verdict.value.sectionsFound, heading).toEqual([])
      }
    }

    expect(citationsFromRecord('## 不涉及证据\n- data/missing.csv\n')).toEqual([])
    expect(citationsFromRecord('## 未涉及证据\n- data/missing.csv\n')).toEqual([])
    expect(citationsFromRecord('## 证据及来源\n- data/missing.csv\n').map(c => c.target)).toEqual(['data/missing.csv'])
    for (const heading of ['## 涉及证据', '## 涉及证据清单', '## 涉及证据与来源']) {
      expect(citationsFromRecord(`${heading}\n- data/missing.csv\n`).map(c => c.target), heading).toEqual([
        'data/missing.csv',
      ])
    }
    for (const heading of [
      '  ## 证据',
      '## **证据：**',
      '## 一、证据：',
      '## **1. 证据**：',
      '## 1. **一、证据**：',
      '### 2. **证据**：',
    ]) {
      expect(citationsFromRecord(`${heading}\n- data/missing.csv\n`).map(c => c.target), heading).toEqual([
        'data/missing.csv',
      ])
      const memoEmpty = checkDecisionMemo(`${heading}\n\nok\n`)
      expect(memoEmpty.kind, heading).toBe('ok')
      if (memoEmpty.kind === 'ok') expect(memoEmpty.value.headings, heading).toEqual(['证据'])
    }
    const emptyHeading = checkDecisionMemo('## \n\nok\n')
    expect(emptyHeading.kind).toBe('ok')
    if (emptyHeading.kind === 'ok') expect(emptyHeading.value.headings).toEqual([])
    expect(citationsFromRecord('## \n- data/missing.csv\n')).toEqual([])
    expect(citationsFromRecord('## 证据不可用\n- data/missing.csv\n').map(c => c.target)).toEqual(['data/missing.csv'])
    expect(citationsFromRecord('## 事实与依据不可用\n- data/missing.csv\n').map(c => c.target)).toEqual(['data/missing.csv'])
    const negatedFactsEvidence = checkDecisionMemo('## 事实与依据不可用\n\nok\n')
    expect(negatedFactsEvidence.kind).toBe('ok')
    if (negatedFactsEvidence.kind === 'ok') {
      expect(negatedFactsEvidence.value.sectionsFound).toEqual([])
      expect(negatedFactsEvidence.value.headings).toEqual(['事实与依据不可用'])
    }
  })
})
