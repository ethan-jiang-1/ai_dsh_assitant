import { describe, expect, it } from 'vitest'
import { findZhLeakTokens } from '../../probes/cdp/geometry-invariants.ts'

describe('Round-3 R6: zh-CN CDP leak token check (BUG-762)', () => {
  it('flags banned mixed tokens and lets clean Chinese pass', () => {
    expect(findZhLeakTokens('1v1 直连，Lite-IFC 审批')).toEqual(['1v1', 'Lite-IFC'])
    expect(findZhLeakTokens('手头的事 · 已归档 1')).toEqual([])
    expect(findZhLeakTokens('编辑 Markdown 原文')).toEqual(['Markdown'])
    expect(findZhLeakTokens('编辑 markdown 原文')).toEqual(['Markdown'])
    expect(findZhLeakTokens('markdown文件')).toEqual(['Markdown'])
    // Upstream CodeToolbar renders the lowercase syntax badge alone on its own line for .md DiffBlocks.
    expect(findZhLeakTokens('冲突\nmarkdown\nUSER.md')).toEqual([])
  })
})
