/**
 * Deliverable-contract state invariants: an explicit `状态:` line in a body `## 状态` section
 * closes a deliverable exactly like the header spelling (BUG-1083), while header draft/review
 * declarations keep their BUG-982 protection from body void banners.
 */
import { describe, expect, it } from 'vitest'
import { classifyDeliverableText, isDeliverableClosedOrVoid } from 'cabinet-core'

describe('deliverable contract: body 状态 section is an explicit state declaration', () => {
  it('closes a deliverable whose body 状态 section says 状态：已作废', () => {
    const body = '# 报告\n\n## 状态\n状态：已作废\n\n## 内容\n正文\n'
    expect(isDeliverableClosedOrVoid(body)).toBe(true)
    expect(classifyDeliverableText(body)).toBe('confirmed')

    // The header spelling keeps producing the same verdict.
    expect(isDeliverableClosedOrVoid('状态：已作废\n# 报告\n\n## 内容\n正文\n')).toBe(true)
    expect(classifyDeliverableText('# 报告\n\n## 状态\n状态：已定稿\n')).toBe('confirmed')
  })

  it('does not promote a body draft, a negated state, or a body void banner into closure', () => {
    expect(isDeliverableClosedOrVoid('# 报告\n\n## 状态\n状态：草稿\n')).toBe(false)
    expect(classifyDeliverableText('# 报告\n\n## 状态\n状态：草稿\n')).toBe('draft')
    expect(isDeliverableClosedOrVoid('# 报告\n\n## 状态\n状态：未作废\n')).toBe(false)
    expect(classifyDeliverableText('# 报告\n\n## 状态\n状态：未作废\n')).toBe('review')
    // BUG-982: a header draft declaration still beats a body void banner.
    expect(isDeliverableClosedOrVoid('状态：草稿\n\n## 历史\n⛔ 本方案已作废\n')).toBe(false)
  })
})
