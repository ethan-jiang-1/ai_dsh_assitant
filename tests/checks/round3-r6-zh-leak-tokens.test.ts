import { describe, expect, it } from 'vitest'
import { findZhLeakTokens } from '../../probes/cdp/geometry-invariants.ts'

describe('Round-3 R6: zh-CN CDP leak token check (BUG-762)', () => {
  it('flags banned mixed tokens and lets clean Chinese pass', () => {
    expect(findZhLeakTokens('1v1 直连，Lite-IFC 审批')).toEqual(['1v1', 'Lite-IFC'])
    expect(findZhLeakTokens('手头的事 · 已归档 1')).toEqual([])
  })
})
