/**
 * Round-4 R4b / BUG-847 & BUG-1121 regression: unified heading ownership across memo-gate and
 * citations-gate, compound spelling fidelity, and disjoint canonical alias advertising.
 */
import { describe, expect, it } from 'vitest'
import {
  MEMO_SECTION_ALIASES,
  checkDecisionMemo,
  citationsFromRecord,
  classifyVerifyHeading,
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
  it('keeps every advertised MEMO_SECTION_ALIASES entry disjoint from evidence headings', () => {
    for (const [section, aliases] of Object.entries(MEMO_SECTION_ALIASES)) {
      for (const alias of aliases) {
        expect(classifyVerifyHeading(`## ${alias}`).isEvidence, `${section}:${alias}`).toBe(false)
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

    expect(classifyVerifyHeading('## 不涉及证据').isEvidence).toBe(false)
    expect(classifyVerifyHeading('## 未涉及证据').isEvidence).toBe(false)
    expect(classifyVerifyHeading('## 证据及来源').isEvidence).toBe(true)
    for (const heading of ['## 涉及证据', '## 涉及证据清单', '## 涉及证据与来源']) {
      expect(classifyVerifyHeading(heading).isEvidence, heading).toBe(true)
      expect(citationsFromRecord(`${heading}\n- data/missing.csv\n`).map(c => c.target), heading).toEqual([
        'data/missing.csv',
      ])
    }
    expect(classifyVerifyHeading('  ## 证据')).toEqual({
      title: '证据',
      memoSections: [],
      isEvidence: true,
    })
    for (const heading of [
      '## **证据：**',
      '## 一、证据：',
      '## **1. 证据**：',
      '## 1. **一、证据**：',
      '### 2. **证据**：',
    ]) {
      expect(classifyVerifyHeading(heading), heading).toEqual({
        title: '证据',
        memoSections: [],
        isEvidence: true,
      })
    }
    expect(classifyVerifyHeading('## ')).toEqual({
      title: '',
      memoSections: [],
      isEvidence: false,
    })
    expect(classifyVerifyHeading('## 证据不可用').isEvidence).toBe(true)
    expect(classifyVerifyHeading('## 事实与依据不可用')).toEqual({
      title: '事实与依据不可用',
      memoSections: [],
      isEvidence: true,
    })
  })
})
