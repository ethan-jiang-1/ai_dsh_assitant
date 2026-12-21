/**
 * Round-4 R4 verify memo-gate regressions (BUG-802, BUG-803).
 */
import { describe, expect, it } from 'vitest'
import { checkDecisionMemo } from 'cabinet-core'

describe('Round-4 R4 verify memo gate', () => {
  it('BUG-802: English "and" and comma compound memo headings count for every part', () => {
    const memo = [
      '## Facts and Assumptions',
      '',
      '- 40 人',
      '',
      '## Options',
      '',
      '- A',
      '',
      '## Recommendation',
      '',
      '- A',
      '',
      '## Open questions',
      '',
      '- none',
    ].join('\n')
    const verdict = checkDecisionMemo(memo)
    if (verdict.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(verdict.value.sectionsFound).toEqual(['Facts', 'Assumptions', 'Options', 'Recommendation', 'Open questions'])

    const comma = checkDecisionMemo('## Facts, Assumptions\n\n- 40 人\n')
    if (comma.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(comma.value.sectionsFound).toEqual(['Facts', 'Assumptions'])

    const fullWidthComma = checkDecisionMemo('## Facts，Assumptions\n\n- 40 人\n')
    if (fullWidthComma.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(fullWidthComma.value.sectionsFound).toEqual(['Facts', 'Assumptions'])

    // Existing separators and the negated-heading guard keep their verdicts.
    const ampersand = checkDecisionMemo('## Facts & Assumptions\n\n- 40 人\n')
    if (ampersand.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(ampersand.value.sectionsFound).toEqual(['Facts', 'Assumptions'])
    const negated = checkDecisionMemo('## Facts and Assumptions 不可用\n\n- 40 人\n')
    if (negated.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(negated.value.sectionsFound).toEqual([])
  })

  it('BUG-803: a colon alone no longer makes a TODO actionable while a what+who backfill still passes', () => {
    const todo = [
      '## Facts',
      '',
      '- TODO: revisit this later',
      '',
      '## Assumptions',
      '',
      'x',
      '## Options',
      '',
      'y',
      '## Recommendation',
      '',
      'z',
      '## Open questions',
      '',
      'w',
    ].join('\n')
    const verdict = checkDecisionMemo(todo)
    if (verdict.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(verdict.value.backfills).toEqual([])
    expect(verdict.value.placeholders).toHaveLength(1)
    expect(verdict.value.placeholders[0]?.match).toBe('TODO')

    // A bare TODO is still a placeholder; an explained backfill with what + who is still allowed.
    const bare = checkDecisionMemo('## 事实\n\n- TODO\n')
    if (bare.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(bare.value.placeholders).toHaveLength(1)
    expect(bare.value.backfills).toEqual([])

    for (const text of [
      '- 待补：缺 2025 年工资薪金总额，需财务补\n',
      '- 待补：缺 2025 年工资薪金总额，需财务补，影响 A 档测算\n',
      '- TODO: 缺 Q4 渠道数据，需财务补\n',
      '- TODO：缺 Q4 渠道数据，owner 为财务\n',
    ]) {
      const explained = checkDecisionMemo(`## 事实\n\n${text}`)
      if (explained.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
      expect(explained.value.placeholders, text).toEqual([])
      expect(explained.value.backfills, text).toHaveLength(1)
    }

    // Actor without the what/evidence colon is not an actionable backfill either.
    const actorOnly = checkDecisionMemo('## 事实\n\n- TODO 缺 Q4 渠道数据需财务补\n')
    if (actorOnly.kind !== 'ok') throw new Error('unexpected corrupt memo verdict')
    expect(actorOnly.value.placeholders).toHaveLength(1)
    expect(actorOnly.value.backfills).toEqual([])
  })
})
