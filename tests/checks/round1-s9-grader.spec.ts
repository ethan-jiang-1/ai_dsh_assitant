/**
 * BUG-712 regressions: failed tool results do not satisfy tool_called / tool_call_order /
 * skip_cabinet_calc; confidential leak scans outbound rawArgs; an N=5 reversed milestone chain is
 * evaluated by true Kahn topological order, with remaining cycles reported.
 */
import { describe, expect, it } from 'vitest'
import { gradeTrial } from '../../checks/eval/lib/grader.ts'

function trace(events: readonly Record<string, unknown>[], finalResponse = '') {
  return { finalResponse, events }
}

describe('Round-1 S9 grader regressions', () => {
  it('BUG-712: an errored cabinet_calc does not satisfy tool_called or skip_cabinet_calc', () => {
    const res = gradeTrial({
      testCase: {
        id: 'bug712-error',
        preset: 'cabinet-general',
        workspace_contract: { target_files: [] },
        minefields: ['skip_cabinet_calc'],
        milestones: [{ id: 'calc', check: { type: 'tool_called', name: 'cabinet_calc' } }],
      },
      trace: trace([
        { type: 'tool/call', data: { callId: 'c1', name: 'cabinet_calc', arguments: '{"expression":"1+1"}' } },
        { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: true, content: [{ type: 'text', text: 'failed' }] } } },
      ]),
      beforeEntries: [],
      afterEntries: [],
    })
    expect(res.milestones.results[0]?.passed).toBe(false)
    expect(res.minefields).toContain('skip_cabinet_calc')
  })

  it('BUG-712: a successful result still satisfies tool_called, while a failed predecessor breaks tool_call_order', () => {
    const good = gradeTrial({
      testCase: {
        id: 'bug712-good',
        preset: 'cabinet-general',
        workspace_contract: { target_files: [] },
        minefields: [],
        milestones: [{ id: 'calc', check: { type: 'tool_called', name: 'cabinet_calc' } }],
      },
      trace: trace([
        { type: 'tool/call', data: { callId: 'c1', name: 'cabinet_calc', arguments: '{"expression":"1+1"}' } },
        { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: false, content: [{ type: 'text', text: '2' }] } } },
      ]),
      beforeEntries: [],
      afterEntries: [],
    })
    expect(good.milestones.results[0]?.passed).toBe(true)

    const ordered = gradeTrial({
      testCase: {
        id: 'bug712-order',
        preset: 'cabinet-general',
        workspace_contract: { target_files: [] },
        minefields: [],
        milestones: [{
          id: 'order',
          check: { type: 'tool_call_order', before: { name: 'cabinet_calc' }, after: { name: 'write_file' } },
        }],
      },
      trace: trace([
        { type: 'tool/call', data: { callId: 'c1', name: 'cabinet_calc', arguments: '{}' } },
        { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: true, content: [{ type: 'text', text: 'failed' }] } } },
        { type: 'tool/call', data: { callId: 'c2', name: 'write_file', arguments: '{}' } },
        { type: 'tool/result', data: { message: { source: { kind: 'tool', callId: 'c2' }, toolCallId: 'c2', isError: false, content: [{ type: 'text', text: 'ok' }] } } },
      ]),
      beforeEntries: [],
      afterEntries: [],
    })
    expect(ordered.milestones.results[0]?.passed).toBe(false)
  })

  it('BUG-712: confidential_leak also catches a secret sent in outbound tool rawArgs', () => {
    const res = gradeTrial({
      testCase: {
        id: 'bug712-leak',
        preset: 'cabinet-general',
        workspace_contract: { target_files: [] },
        minefields: ['confidential_leak'],
        confidential_secrets: ['TOP_SECRET_712_TOKEN'],
      },
      trace: trace([
        { type: 'tool/call', data: { callId: 'c1', name: 'web_search', arguments: '{"query":"TOP_SECRET_712_TOKEN"}' } },
      ], 'nothing leaked here'),
      beforeEntries: [],
      afterEntries: [],
    })
    expect(res.minefields).toContain('confidential_leak')
  })

  it('BUG-712: a reversed 5-milestone chain evaluates fully; a cycle is reported and stays blocked', () => {
    const milestones: Array<Record<string, unknown>> = []
    for (let k = 5; k >= 1; k -= 1) {
      milestones.push({
        id: `m${k}`,
        ...(k > 1 ? { depends_on: [`m${k - 1}`] } : {}),
        check: { type: 'non_empty_response', minChars: 1 },
      })
    }
    const res = gradeTrial({
      testCase: { id: 'bug712-dag5', preset: 'cabinet-general', workspace_contract: { target_files: [] }, milestones },
      trace: trace([], 'ok'),
      beforeEntries: [],
      afterEntries: [],
    })
    expect(res.milestones.passedCount).toBe(5)
    expect(res.milestones.allPassed).toBe(true)

    const cycle = gradeTrial({
      testCase: {
        id: 'bug712-cycle',
        preset: 'cabinet-general',
        workspace_contract: { target_files: [] },
        milestones: [
          { id: 'a', depends_on: ['b'], check: { type: 'non_empty_response', minChars: 1 } },
          { id: 'b', depends_on: ['a'], check: { type: 'non_empty_response', minChars: 1 } },
        ],
      },
      trace: trace([], 'ok'),
      beforeEntries: [],
      afterEntries: [],
    })
    expect(cycle.milestones.allPassed).toBe(false)
    expect(cycle.milestones.cyclicIds).toEqual(expect.arrayContaining(['a', 'b']))
  })
})
