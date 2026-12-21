/**
 * Round-4 remediation (R9) — i18n free-text fidelity: `reviewTrigger` and DREAM detail
 * must never be collapsed into a generic sentence (BUG-775, BUG-781).
 */
import { describe, expect, it } from 'vitest'
import {
  localizeAuditDetail, localizeDreamDetail, localizeDreamReason, localizeReviewTrigger,
} from '../../packages/dsh-smart-assistant/src/client/contract/i18n-labels.ts'

describe('Round-4 R9: i18n free-text fidelity', () => {
  it('BUG-775 unknown reviewTrigger free text is preserved while known enum values stay localized', () => {
    expect(localizeReviewTrigger('when Q4 budget is reviewed', 'zh')).toBe('when Q4 budget is reviewed')
    expect(localizeReviewTrigger('Q4 planning', 'zh')).toBe('Q4 planning')
    expect(localizeReviewTrigger('quarter', 'zh')).toBe('每季度')
    expect(localizeReviewTrigger('quarterly', 'zh')).toBe('每季度')
    expect(localizeReviewTrigger('Quarter ', 'zh')).toBe('每季度')
    expect(localizeReviewTrigger('下季度预算复核时', 'zh')).toBe('下季度预算复核时')
    expect(localizeReviewTrigger('when Q4 budget is reviewed', 'en')).toBe('when Q4 budget is reviewed')
  })

  it('BUG-781 unknown English dream detail keeps its facts while known patterns still localize', () => {
    const raw = 'mystery host detail 42'
    expect(localizeDreamDetail(raw, 'zh')).toBe(raw)
    expect(localizeDreamDetail('Consolidation skipped because model returned malformed JSON', 'zh'))
      .toBe('Consolidation skipped because model returned malformed JSON')
    expect(localizeDreamDetail('Failed to write shared/MEMORY.md: EACCES', 'zh')).toContain('无权访问')
    expect(localizeDreamDetail('Target file modified externally during crash window.', 'zh')).toContain('外部修改')
    expect(localizeDreamDetail('USER.md: removed 2 duplicate line(s)', 'zh')).toContain('2 条重复行')
    expect(localizeDreamDetail('', 'zh')).toBeUndefined()
    expect(localizeDreamDetail(undefined, 'zh')).toBeUndefined()
    // The DREAM banner keeps its generic sentence; only the detail path preserves unknown facts.
    expect(localizeDreamReason(raw, 'zh')).toBe('后台整理遇到异常，请稍后重试。')
    // Parity with BUG-753: audit detail already keeps unknown English verbatim.
    expect(localizeAuditDetail(raw, 'zh')).toBe(raw)
  })
})
