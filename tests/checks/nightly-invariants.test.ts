import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DISPATCH_OBSERVED_PHASES,
  DISPATCH_START_PHASES,
  DISPATCH_TERMINAL_PHASES,
  TRACE_EVENT_TYPES,
  checkTraceInvariants,
  createMulberry32,
  runNightlyPropertySuite,
} from '../../probes/diagnose/nightly-invariants.ts'
import { repoRoot } from '../../tools/dev/tmp.ts'

const observabilitySource = readFileSync(
  join(repoRoot, 'packages', 'dsh-smart-assistant', 'src', 'host', 'observability.ts'),
  'utf8',
)

function interfaceBody(name: string): string {
  const body = new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`).exec(observabilitySource)?.[1]
  if (body === undefined) throw new Error(`observability interface ${name} not found`)
  return body
}

function unionMembers(body: string, field: string): readonly string[] {
  const block = new RegExp(`readonly ${field}:\\s*([\\s\\S]*?)\\n\\s*readonly `).exec(body)?.[1]
  if (block === undefined) throw new Error(`union field ${field} not found`)
  return [...block.matchAll(/'([^']+)'/g)].map(m => m[1] ?? '')
}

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
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'step/start', data: { turn: 1, step: 1 } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'enqueue', dispatchId: 'dsp-1', mode: 'async' } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call-bad-1', name: 'bash' } },
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'hard-deny', outcome: 'denied', toolName: 'bash' } },
      {
        type: 'tool/result',
        data: { turn: 1, step: 1, message: { toolCallId: 'call-bad-1', source: { callId: 'call-bad-1' }, isError: true } },
      },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'settled', dispatchId: 'dsp-1' } },
      { type: 'plugin:cabinet/circuit-breaker', data: { stage: 'stage2_reject' } },
      { type: 'turn/start', data: { turn: 2 } },
      { type: 'step/start', data: { turn: 2, step: 1 } },
      { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
    ]
    expect(checkTraceInvariants(cleanTrace, { requireDispatchClosure: true })).toEqual([])
  })

  it('negative control: catches hard-deny followed by non-error tool/result for same callId', () => {
    const bypassTrace = [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'step/start', data: { turn: 1, step: 1 } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call-leak-9', name: 'bash' } },
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'hard-deny', outcome: 'denied', toolName: 'bash' } },
      {
        type: 'tool/result',
        data: { turn: 1, step: 1, message: { toolCallId: 'call-leak-9', source: { callId: 'call-leak-9' }, isError: false } },
      },
    ]
    const violations = checkTraceInvariants(bypassTrace)
    expect(violations).toHaveLength(1)
    expect(violations[0]?.invariant).toBe('hard-deny-bypass')
  })

  it('negative control: catches step/start continuing in same turn after stage2_reject', () => {
    const breakerBypassTrace = [
      { type: 'turn/start', data: { turn: 3 } },
      { type: 'step/start', data: { turn: 3, step: 1 } },
      { type: 'plugin:cabinet/circuit-breaker', data: { stage: 'stage2_reject' } },
      { type: 'step/start', data: { turn: 3, step: 2 } },
    ]
    const violations = checkTraceInvariants(breakerBypassTrace)
    expect(violations).toHaveLength(1)
    expect(violations[0]?.invariant).toBe('post-stage2-reject-step')
  })

  it('negative control: catches unapproved outbound web tool execution under lethal trifecta taint', () => {
    const exfilTrace = [
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'taint', confidentialRead: true, untrustedInput: false } },
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'taint', confidentialRead: true, untrustedInput: true } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'call-web-7', name: 'web_fetch' } },
      {
        type: 'tool/result',
        data: { turn: 1, step: 1, message: { toolCallId: 'call-web-7', source: { callId: 'call-web-7' }, isError: false } },
      },
    ]
    const violations = checkTraceInvariants(exfilTrace)
    expect(violations).toHaveLength(1)
    expect(violations[0]?.invariant).toBe('lethal-trifecta-exfiltration')
  })

  it('BUG-959: detects hard-deny bypass and lethal-trifecta exfiltration on real DSH v4 tool/result events and binds approval credits to callId/toolName', () => {
    const realDshTrace = [
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'taint', confidentialRead: true, untrustedInput: true } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c-1', name: 'web_fetch', arguments: '{}' } },
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'hard-deny', outcome: 'denied', toolName: 'web_fetch' } },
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
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'taint', confidentialRead: true, untrustedInput: true } },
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
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'taint', confidentialRead: true, untrustedInput: true } },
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

  it('reads real ifc-gate taint, dispatch enqueue, and turn/end vocabulary', () => {
    const taintTrace = [
      { type: 'plugin:cabinet/ifc-gate', data: { kind: 'taint', confidentialRead: true, untrustedInput: true } },
      { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c-real-web', name: 'mcp__fetch__get' } },
      {
        type: 'tool/result',
        data: { turn: 1, step: 1, message: { toolCallId: 'c-real-web', source: { callId: 'c-real-web' }, isError: false } },
      },
    ]
    expect(checkTraceInvariants(taintTrace).map(v => v.invariant)).toEqual(['lethal-trifecta-exfiltration'])

    const unclosed = [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'enqueue', dispatchId: 'dsp-real', mode: 'async' } },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ]
    expect(checkTraceInvariants(unclosed, { requireDispatchClosure: true }).map(v => v.invariant))
      .toEqual(['unclosed-dispatch'])

    const settled = [
      ...unclosed.slice(0, 2),
      { type: 'plugin:cabinet/dispatch', data: { phase: 'settled', dispatchId: 'dsp-real' } },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ]
    expect(checkTraceInvariants(settled, { requireDispatchClosure: true })).toEqual([])

    // A sync dispatch is NOT closed by its cabinet_ask tool/result: after a 90s timeout the
    // specialist turn is still running, so closure must wait for the real `settled` trace.
    const syncTimedOut = [
      { type: 'turn/start', data: { turn: 2 } },
      { type: 'step/start', data: { turn: 2, step: 1 } },
      { type: 'tool/call', data: { turn: 2, step: 1, callId: 'ask-1', name: 'cabinet_ask' } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'enqueue', dispatchId: 'dsp-sync', mode: 'sync' } },
      {
        type: 'tool/result',
        data: { turn: 2, step: 1, message: { toolCallId: 'ask-1', source: { callId: 'ask-1' }, isError: false } },
      },
      { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
    ]
    expect(checkTraceInvariants(syncTimedOut, { requireDispatchClosure: true }).map(v => v.invariant))
      .toEqual(['unclosed-dispatch'])

    const syncSettled = [
      ...syncTimedOut.slice(0, -1),
      { type: 'plugin:cabinet/dispatch', data: { phase: 'settled', dispatchId: 'dsp-sync' } },
      { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
    ]
    expect(checkTraceInvariants(syncSettled, { requireDispatchClosure: true })).toEqual([])

    // `wakeup` only tells the caller a result arrived; a waiting_approval dispatch can wake up
    // and still be pending. It must not close the dispatch before `settled`.
    const wakeupTurnEnd = { type: 'turn/end', data: { turn: 3, reason: { kind: 'completed' } } }
    const wakeupOnly = [
      { type: 'turn/start', data: { turn: 3 } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'enqueue', dispatchId: 'dsp-wait', mode: 'async' } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'waiting_approval', dispatchId: 'dsp-wait' } },
      { type: 'plugin:cabinet/dispatch', data: { phase: 'wakeup', dispatchId: 'dsp-wait' } },
      wakeupTurnEnd,
    ]
    expect(checkTraceInvariants(wakeupOnly, { requireDispatchClosure: true }).map(v => v.invariant))
      .toEqual(['unclosed-dispatch'])
    expect(checkTraceInvariants([
      ...wakeupOnly.slice(0, -1),
      { type: 'plugin:cabinet/dispatch', data: { phase: 'settled', dispatchId: 'dsp-wait' } },
      wakeupTurnEnd,
    ], { requireDispatchClosure: true })).toEqual([])
  })

  it('sees the committed ifc-hard-deny-and-taint scenario trace through its real event vocabulary', () => {
    const raw = readFileSync(
      join(repoRoot, 'tests', 'fixtures', 'scenarios', 'ifc-hard-deny-and-taint', 'session.v4.jsonl'),
      'utf8',
    )
    const events = raw.trim().split('\n').map(line => JSON.parse(line) as Record<string, unknown>)
    expect(checkTraceInvariants(events, { requireDispatchClosure: true })).toEqual([])

    // Flip the real hard-denied write result to success: the probe must now link the gate record
    // (which has no callId) to the preceding tool/call and report the bypass.
    const bypassed = JSON.parse(JSON.stringify(events)) as Array<Record<string, unknown>>
    for (const event of bypassed) {
      const data = event.data as { message?: { toolCallId?: string; isError?: boolean } } | undefined
      if (event.type === 'tool/result' && data?.message?.toolCallId === 'c-ifc-write-deny') {
        data.message.isError = false
      }
    }
    expect(checkTraceInvariants(bypassed).map(v => v.invariant)).toEqual(['hard-deny-bypass'])
  })

  it('probe trace vocabulary covers every producer PluginRecordMap type and dispatch phase', () => {
    const mapBody = /interface PluginRecordMap \{([\s\S]*?)\n\}/.exec(observabilitySource)?.[1]
    if (mapBody === undefined) throw new Error('PluginRecordMap not found')
    const producerTypes = [...mapBody.matchAll(/'(plugin:cabinet\/[^']+)'\s*:/g)].map(m => m[1] ?? '')
    const checkedTypes = new Set<string>(Object.values(TRACE_EVENT_TYPES))
    // Producer types that the offline invariants deliberately do not inspect (they do not carry
    // taint/dispatch/circuit-breaker state). A new producer type must be added here or checked.
    const uncheckedProducerTypes = new Set<string>([
      'plugin:cabinet/memory',
      'plugin:cabinet/effort-override',
      'plugin:cabinet/verify',
      'plugin:cabinet/lifecycle',
    ])
    for (const type of producerTypes) {
      expect(
        checkedTypes.has(type) || uncheckedProducerTypes.has(type),
        `producer type ${type} must be classified by the probe (or listed as unchecked with a reason)`,
      ).toBe(true)
    }
    for (const type of checkedTypes) {
      expect(producerTypes, `probe type ${type} must be declared by PluginRecordMap`).toContain(type)
    }
    for (const type of uncheckedProducerTypes) {
      expect(producerTypes, `unchecked type ${type} must still be a real producer type`).toContain(type)
    }

    const phases = unionMembers(interfaceBody('CabinetDispatchTrace'), 'phase')
    const classified = [...DISPATCH_START_PHASES, ...DISPATCH_TERMINAL_PHASES, ...DISPATCH_OBSERVED_PHASES]
    expect(new Set(classified).size).toBe(classified.length)
    expect([...classified].sort()).toEqual([...phases].sort())

    const kinds = unionMembers(interfaceBody('CabinetIfcGateTrace'), 'kind')
    expect(kinds).toContain('taint')
    expect(kinds).toContain('hard-deny')
  })
})
