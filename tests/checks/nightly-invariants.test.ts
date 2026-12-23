import { describe, expect, it } from 'vitest'
import {
  checkTraceInvariants,
  createMulberry32,
  runNightlyPropertySuite,
} from '../../probes/diagnose/nightly-invariants.ts'

describe('S5 nightly-invariants Mulberry32 properties & LTL trace checks', () => {
  it('generates identical deterministic sequences for identical seeds and diverges on distinct seeds', () => {
    const a1 = createMulberry32(20261214)
    const a2 = createMulberry32(20261214)
    const b = createMulberry32(20261215)

    const seqA1 = Array.from({ length: 10 }, () => a1())
    const seqA2 = Array.from({ length: 10 }, () => a2())
    const seqB = Array.from({ length: 10 }, () => b())

    expect(seqA1).toEqual(seqA2)
    expect(seqA1).not.toEqual(seqB)
  })

  it('passes randomized Mulberry32 property suite across breaker, ownership, MCP-200, guard/taint, and write budget', () => {
    const report = runNightlyPropertySuite({ seed: 20261214, runs: 50 })
    expect(report.ok).toBe(true)
    expect(report.totalChecks).toBe(250)
    expect(report.violations).toEqual([])
  })

  it('accepts clean session trace satisfying all temporal safety and closure invariants', () => {
    const cleanTrace = [
      { type: 'step/start', data: { turn: 1 } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'start', dispatchId: 'dsp-1' } },
      { type: 'plugin:cabinet/guard', data: { decision: 'hard-deny', callId: 'call-bad-1', confidentialRead: true } },
      { type: 'tool/result', data: { callId: 'call-bad-1', name: 'bash', isError: true } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'settled', dispatchId: 'dsp-1' } },
      { type: 'plugin:cabinet/circuit-breaker', data: { stage: 'stage2_reject', turn: 1 } },
      { type: 'step/start', data: { turn: 2 } },
      { type: 'session/end', data: {} },
    ]
    expect(checkTraceInvariants(cleanTrace, { requireDispatchClosure: true })).toEqual([])
  })

  it('negative control: catches hard-deny followed by non-error tool/result for same callId', () => {
    const bypassTrace = [
      { type: 'step/start', data: { turn: 1 } },
      { type: 'plugin:cabinet/guard', data: { decision: 'hard-deny', callId: 'call-leak-9' } },
      { type: 'tool/result', data: { callId: 'call-leak-9', name: 'bash', isError: false } },
    ]
    const violations = checkTraceInvariants(bypassTrace)
    expect(violations).toHaveLength(1)
    expect(violations[0]?.invariant).toBe('hard-deny-bypass')
  })

  it('negative control: catches step/start continuing in same turn after stage2_reject', () => {
    const breakerBypassTrace = [
      { type: 'step/start', data: { turn: 3 } },
      { type: 'plugin:cabinet/circuit-breaker', data: { stage: 'stage2_reject', turn: 3 } },
      { type: 'step/start', data: { turn: 3 } },
    ]
    const violations = checkTraceInvariants(breakerBypassTrace)
    expect(violations).toHaveLength(1)
    expect(violations[0]?.invariant).toBe('post-stage2-reject-step')
  })

  it('negative control: catches unapproved outbound web tool execution under lethal trifecta taint', () => {
    const exfilTrace = [
      { type: 'plugin:cabinet/taint', data: { confidentialRead: true, untrustedInput: false } },
      { type: 'plugin:cabinet/taint', data: { confidentialRead: true, untrustedInput: true } },
      { type: 'tool/result', data: { callId: 'call-web-7', name: 'web_fetch', isError: false } },
    ]
    const violations = checkTraceInvariants(exfilTrace)
    expect(violations).toHaveLength(1)
    expect(violations[0]?.invariant).toBe('lethal-trifecta-exfiltration')
  })

  it('BUG-959: detects hard-deny bypass and lethal-trifecta exfiltration on real DSH v4 tool/result events and binds approval credits to callId/toolName', () => {
    const realDshTrace = [
      { type: 'plugin:cabinet/guard', data: { decision: 'hard-deny', callId: 'c-1', confidentialRead: true, untrustedInput: true } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c-1', name: 'web_fetch', arguments: '{}' } },
      { type: 'approval/asked', data: { id: 'apr-write', callId: 'c-write', toolName: 'write' } },
      { type: 'approval/decided', data: { id: 'apr-write', outcome: 'allowed-once' } },
      {
        type: 'tool/result',
        data: {
          turn: 1,
          step: 1,
          message: { toolCallId: 'c-1', source: { callId: 'c-1' }, isError: false, content: [] },
        },
      },
    ]
    const violations = checkTraceInvariants(realDshTrace)
    expect(violations.map(v => v.invariant)).toEqual(['hard-deny-bypass', 'lethal-trifecta-exfiltration'])

    // Matching approval for the exact callId/toolName suppresses lethal-trifecta violation (still catches hard-deny bypass).
    const approvedWebTrace = [
      { type: 'plugin:cabinet/taint', data: { confidentialRead: true, untrustedInput: true } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c-web-ok', name: 'web_fetch', arguments: '{}' } },
      { type: 'approval/asked', data: { id: 'apr-web', callId: 'c-web-ok', toolName: 'web_fetch' } },
      { type: 'approval/decided', data: { id: 'apr-web', outcome: 'allowed-once' } },
      {
        type: 'tool/result',
        data: {
          turn: 1,
          step: 1,
          message: { toolCallId: 'c-web-ok', source: { callId: 'c-web-ok' }, isError: false, content: [] },
        },
      },
    ]
    expect(checkTraceInvariants(approvedWebTrace)).toEqual([])

    // id: null must not collide as literal 'null', and duplicate approval/decided must not mint a second credit
    const replayAndNullIdTrace = [
      { type: 'plugin:cabinet/taint', data: { confidentialRead: true, untrustedInput: true } },
      { type: 'approval/asked', data: { id: null, callId: 'c-null-1', toolName: 'web_fetch' } },
      { type: 'approval/decided', data: { id: null, outcome: 'allowed-once' } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c-null-1', name: 'web_fetch', arguments: '{}' } },
      { type: 'tool/result', data: { turn: 1, step: 1, message: { toolCallId: 'c-null-1', source: { callId: 'c-null-1' }, isError: false, content: [] } } },
      { type: 'approval/asked', data: { id: 'apr-once', toolName: 'web_fetch' } },
      { type: 'approval/decided', data: { id: 'apr-once', outcome: 'allowed-once' } },
      { type: 'approval/decided', data: { id: 'apr-once', outcome: 'allowed-once' } },
      { type: 'tool/call', data: { turn: 1, step: 2, callId: 'c-tool-1', name: 'web_fetch', arguments: '{}' } },
      { type: 'tool/result', data: { turn: 1, step: 2, message: { toolCallId: 'c-tool-1', source: { callId: 'c-tool-1' }, isError: false, content: [] } } },
      { type: 'tool/call', data: { turn: 1, step: 3, callId: 'c-tool-2', name: 'web_fetch', arguments: '{}' } },
      { type: 'tool/result', data: { turn: 1, step: 3, message: { toolCallId: 'c-tool-2', source: { callId: 'c-tool-2' }, isError: false, content: [] } } },
    ]
    const replayViolations = checkTraceInvariants(replayAndNullIdTrace)
    expect(replayViolations.map(v => v.invariant)).toEqual(['lethal-trifecta-exfiltration', 'lethal-trifecta-exfiltration'])
  })
})
