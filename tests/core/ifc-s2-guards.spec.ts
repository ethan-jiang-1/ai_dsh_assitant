import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CONSECUTIVE_FAILURE_LIMIT,
  DEFAULT_MAX_TURN_STEPS,
  DEFAULT_REPEAT_TARGET_LIMIT,
  DISPATCH_SPILLOVER_INLINE_CHARS,
  SubagentWriteOwnership,
  TurnCircuitBreaker,
  detectSilentMcpFailure,
  formatBoundedDispatchReply,
  normalizeCircuitBreakerTarget,
  serializeCircuitArgsKey,
} from 'cabinet-core'

describe('Pure core S2 Ring-2 circuit breaker, subagent ownership, MCP-200 & spillover', () => {
  it('fails closed when TurnCircuitBreaker receives NaN, negative, zero, or Infinity config values', () => {
    const breaker = new TurnCircuitBreaker({
      maxTurnSteps: Number.NaN,
      repeatTargetLimit: -3,
      consecutiveFailureLimit: 0,
      windowSize: Number.POSITIVE_INFINITY,
    })

    expect(breaker.maxTurnSteps).toBe(DEFAULT_MAX_TURN_STEPS)
    expect(breaker.repeatTargetLimit).toBe(DEFAULT_REPEAT_TARGET_LIMIT)
    expect(breaker.consecutiveFailureLimit).toBe(DEFAULT_CONSECUTIVE_FAILURE_LIMIT)

    // Reaching DEFAULT_MAX_TURN_STEPS - 1 triggers Stage 1 rather than remaining open forever
    for (let step = 1; step < DEFAULT_MAX_TURN_STEPS - 1; step += 1) {
      expect(breaker.evaluatePreStep('s-nan', step, 1).action).toBe('allow')
      expect(breaker.recordToolOutcome('s-nan', { toolName: 'read_document', target: `f-${step}.md`, isError: false }).action).toBe('allow')
    }
    expect(breaker.evaluatePreStep('s-nan', DEFAULT_MAX_TURN_STEPS - 1, 1).action).toBe('allow')
    const softTrip = breaker.recordToolOutcome('s-nan', { toolName: 'read_document', target: 'final.md', isError: false })
    expect(softTrip.action).toBe('stage1-block')
    if (softTrip.action === 'stage1-block') expect(softTrip.code).toBe('max-turn-steps')
  })

  it('grants 1 graceful final-reply step after Stage 1, then Stage 2 hard-rejects if ignored, and resets on new turn', () => {
    const breaker = new TurnCircuitBreaker({ maxTurnSteps: 3 })

    // Turn 1 Step 1 -> allow
    expect(breaker.evaluatePreStep('s1', 1, 1).action).toBe('allow')
    expect(breaker.recordToolOutcome('s1', { toolName: 'bash', target: 'ls', isError: false }).action).toBe('allow')

    // Turn 1 Step 2 (= maxTurnSteps - 1) -> Stage 1 block fires in post-execute
    expect(breaker.evaluatePreStep('s1', 2, 1).action).toBe('allow')
    const stage1 = breaker.recordToolOutcome('s1', { toolName: 'bash', target: 'cat a', isError: false })
    expect(stage1.action).toBe('stage1-block')

    // Turn 1 Step 3 -> grants ONE grace step for graceful text reply
    const graceStep = breaker.evaluatePreStep('s1', 3, 1)
    expect(graceStep).toEqual({ action: 'allow', step: 3, graceStepUsed: true })

    // Suppose the model ignored Stage 1 and invoked another tool on Step 3, then tries Step 4:
    const ignored = breaker.recordToolOutcome('s1', { toolName: 'bash', target: 'pwd', isError: false })
    expect(ignored.action).toBe('stage1-block')
    const stage2 = breaker.evaluatePreStep('s1', 4, 1)
    expect(stage2.action).toBe('stage2-reject')

    // Starting Turn 2 resets counters automatically even before explicit resetTurn()
    const turn2 = breaker.evaluatePreStep('s1', 1, 2)
    expect(turn2).toEqual({ action: 'allow', step: 1, graceStepUsed: false })
  })

  it('catches non-identical-arg retries against the same target across interleaved tools and consecutive failures', () => {
    const breaker = new TurnCircuitBreaker({
      maxTurnSteps: 20,
      repeatTargetLimit: 4,
      consecutiveFailureLimit: 3,
    })

    // Non-identical-arg loop on read_document(report.md) with an unrelated grep interleaved
    const target = normalizeCircuitBreakerTarget('read_document', { file_path: 'deliverables/report.md', start_line: 1 })
    for (let i = 1; i <= 3; i += 1) {
      expect(breaker.recordToolOutcome('s-var', {
        toolName: 'read_document',
        target,
        argsKey: serializeCircuitArgsKey({ file_path: 'deliverables/report.md', start_line: i * 10 }),
        isError: false,
      }).action).toBe('allow')
    }
    expect(breaker.recordToolOutcome('s-var', {
      toolName: 'grep',
      target: 'deliverables',
      argsKey: serializeCircuitArgsKey({ pattern: 'foo' }),
      isError: false,
    }).action).toBe('allow')

    const fourthRetry = breaker.recordToolOutcome('s-var', {
      toolName: 'read_document',
      target,
      argsKey: serializeCircuitArgsKey({ file_path: 'deliverables/report.md', start_line: 99 }),
      isError: false,
    })
    expect(fourthRetry.action).toBe('stage1-block')
    if (fourthRetry.action === 'stage1-block') expect(fourthRetry.code).toBe('repeat-tool-target')

    // Consecutive failures across different targets also trip Stage 1
    breaker.resetTurn('s-err')
    expect(breaker.recordToolOutcome('s-err', { toolName: 'web_fetch', target: 'a', isError: true }).action).toBe('allow')
    expect(breaker.recordToolOutcome('s-err', { toolName: 'web_fetch', target: 'b', isError: true }).action).toBe('allow')
    const thirdErr = breaker.recordToolOutcome('s-err', { toolName: 'web_fetch', target: 'c', isError: true })
    expect(thirdErr.action).toBe('stage1-block')
    if (thirdErr.action === 'stage1-block') expect(thirdErr.code).toBe('consecutive-failures')
  })

  it('enforces active-subagent write path ownership without blocking same subagent multi-file writes or post-dispose reuse', () => {
    const ownership = new SubagentWriteOwnership()

    expect(ownership.claimOrCheck('sub-a', '/desk/deliverables/01.md')).toEqual({ ok: true })
    expect(ownership.claimOrCheck('sub-a', '/desk/deliverables/01.md')).toEqual({ ok: true })
    expect(ownership.claimOrCheck('sub-a', '/desk/deliverables/02.md')).toEqual({ ok: true })

    // Different active subagent cannot overwrite sub-a's claimed file
    expect(ownership.claimOrCheck('sub-b', '/desk/deliverables/01.md')).toEqual({
      ok: false,
      ownerSessionId: 'sub-a',
    })
    // Sub-b can write its own distinct file
    expect(ownership.claimOrCheck('sub-b', '/desk/deliverables/03.md')).toEqual({ ok: true })

    // Once sub-a disposes, sub-b (or a follow-up subagent) can claim the file cleanly
    ownership.releaseSession('sub-a')
    expect(ownership.claimOrCheck('sub-b', '/desk/deliverables/01.md')).toEqual({ ok: true })
  })

  it('detects HTTP-200 silent MCP JSON failure envelopes with strict negative controls', () => {
    expect(detectSilentMcpFailure('{"ok":false,"data":[]}')).toContain('ok=false')
    expect(detectSilentMcpFailure('```json\n{"success":false,"items":[]}\n```')).toContain('success=false')
    expect(detectSilentMcpFailure('{"partial_success":true,"items":[1]}')).toContain('partial_success')
    expect(detectSilentMcpFailure('{"status":"partial_success"}')).toContain('partial_success')
    expect(detectSilentMcpFailure('{"truncated":true,"count":50}')).toContain('truncated=true')
    expect(detectSilentMcpFailure('{"ok":true,"error":"upstream rate limit"}')).toContain('rate limit')
    expect(detectSilentMcpFailure('{"error":{"code":503,"message":"unavailable"}}')).toContain('unavailable')

    // Negative controls: clean successes and plain text must never false-positive
    expect(detectSilentMcpFailure('{"ok":true,"items":[1,2]}')).toBeUndefined()
    expect(detectSilentMcpFailure('{"status":"completed","error":null,"truncated":false}')).toBeUndefined()
    expect(detectSilentMcpFailure('{"error":""}')).toBeUndefined()
    expect(detectSilentMcpFailure('Plain markdown report with {unparsed} braces')).toBeUndefined()
  })

  it('spills dispatch replies exceeding 4,000 chars with bounded excerpt and pointer', () => {
    const shortReply = 'A'.repeat(DISPATCH_SPILLOVER_INLINE_CHARS)
    expect(formatBoundedDispatchReply(shortReply, '.cabinet-dispatches/dsp-1.md')).toEqual({
      text: shortReply,
      spilled: false,
    })

    const longReply = 'B'.repeat(DISPATCH_SPILLOVER_INLINE_CHARS + 500)
    const bounded = formatBoundedDispatchReply(longReply, '.cabinet-dispatches/dsp-1.md')
    expect(bounded.spilled).toBe(true)
    expect(bounded.text.length).toBeLessThan(2_000)
    expect(bounded.text).toContain('.cabinet-dispatches/dsp-1.md')
    expect(bounded.text).toContain('原文 4500 字符')
  })
})
