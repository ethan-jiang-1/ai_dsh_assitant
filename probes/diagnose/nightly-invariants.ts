#!/usr/bin/env node
/**
 * Zero-dependency deterministic property-based verifier & offline LTL trace invariant checker (S5).
 *
 * Designed for reproducible nightly or CI regression sweeps without heavy external packages
 * (uses a pure 32-bit Mulberry32 PRNG instead of third-party property libraries):
 * 1. `runNightlyPropertySuite`: random interleaved transition sequences over `TurnCircuitBreaker`,
 *    `SubagentWriteOwnership`, `detectSilentMcpFailure`, `TurnWriteBudget`, `TaintTracker`, and
 *    `checkHardGuardSync`.
 * 2. `checkTraceInvariants`: offline JSONL temporal (LTL-style) invariant scanner checking real
 *    or synthetic session event streams for post-hard-deny execution bypasses, post-Stage-2
 *    continuation, lethal-trifecta unapproved outbound transfers, and optional unclosed dispatches.
 *
 * Usage:
 *   pnpm exec tsx probes/diagnose/nightly-invariants.ts [--seed 20261214] [--runs 200] [--trace file.jsonl] [--json]
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_MAX_TURN_STEPS, SubagentWriteOwnership, TaintTracker, TurnCircuitBreaker, TurnWriteBudget, checkHardGuardSync, detectSilentMcpFailure, formatBoundedDispatchReply, isBrowserOrWebTool, normalizeCircuitBreakerTarget } from '../../packages/dsh-smart-assistant/src/core/ifc/index.ts'
import type { HardGuardContext } from '../../packages/dsh-smart-assistant/src/core/ifc/index.ts'
import type { CabinetPresetId, ClearanceLevel, SeatSpec } from '../../packages/dsh-smart-assistant/src/core/types.ts'
import { asRecord, flag, option } from '../cdp/probe-utils.ts'

export interface NightlyViolation {
  readonly suite: string
  readonly trial: number
  readonly reason: string
}

export interface NightlyPropertyReport {
  readonly ok: boolean
  readonly seed: number
  readonly runs: number
  readonly totalChecks: number
  readonly violations: readonly NightlyViolation[]
}

export interface TraceInvariantViolation {
  readonly invariant:
    | 'hard-deny-bypass'
    | 'post-stage2-reject-step'
    | 'lethal-trifecta-exfiltration'
    | 'unclosed-dispatch'
  readonly index: number
  readonly detail: string
}

export interface TraceInvariantOptions {
  readonly requireDispatchClosure?: boolean
}

/**
 * Real DSH producer trace vocabulary. These names mirror `PluginRecordMap` in
 * `src/host/observability.ts`; the contract test in `tests/checks/nightly-invariants.test.ts`
 * fails when the producer adds a type or phase the probe does not classify.
 */
export const TRACE_EVENT_TYPES = {
  ifcGate: 'plugin:cabinet/ifc-gate',
  dispatch: 'plugin:cabinet/dispatch',
  circuitBreaker: 'plugin:cabinet/circuit-breaker',
} as const

/**
 * `CabinetDispatchTrace['phase']` classification for the offline closure invariant:
 * - start: a dispatch record was created and can still be open;
 * - terminal: the dispatch lifecycle is closed (`settled`/`interrupted`/`failed`/`circuit_break`);
 * - observed: lifecycle observations that neither open nor close a dispatch. `wakeup` is only
 *   the caller-visible delivery reminder — a `waiting_approval` dispatch can wake up and still
 *   be pending, so it is not a terminal state (BUG-1040 keeps timed-out sync dispatches running
 *   until the real `settled` trace arrives).
 */
export const DISPATCH_START_PHASES = ['enqueue', 'fifo'] as const
export const DISPATCH_TERMINAL_PHASES = ['settled', 'interrupted', 'failed', 'circuit_break'] as const
export const DISPATCH_OBSERVED_PHASES = ['sync_wait', 'busy', 'waiting_approval', 'approval_auto_rejection_expected', 'wakeup'] as const

/**
 * Deterministic 32-bit Mulberry32 PRNG returning uniform floats in `[0, 1)`.
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function randInt(next: () => number, minInclusive: number, maxInclusive: number): number {
  return Math.floor(next() * (maxInclusive - minInclusive + 1)) + minInclusive
}

function makeSyntheticSeat(preset: CabinetPresetId, clearance: ClearanceLevel): SeatSpec {
  return {
    id: `seat-${preset}`,
    displayName: `Advisor ${preset}`,
    roleSummary: 'Synthetic seat for nightly invariant testing',
    preset,
    clearance,
    canDispatch: preset === 'cabinet-general',
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'S',
    color: '#336699',
  }
}

function pickAt<T>(items: readonly T[], index: number): T {
  const value = items[index]
  if (value === undefined) throw new Error(`Index ${index} out of bounds for length ${items.length}`)
  return value
}

function makeSyntheticGuardContext(preset: CabinetPresetId, clearance: ClearanceLevel, sessionTaint?: HardGuardContext['sessionTaint']): HardGuardContext {
  const base = '/sandbox/nightly-synthetic'
  return {
    dshHome: `${base}/dsh`,
    userHome: `${base}/user`,
    dataDir: `${base}/cabinet`,
    deskDir: `${base}/cabinet/desk`,
    confidentialDir: `${base}/cabinet/confidential`,
    seat: makeSyntheticSeat(preset, clearance),
    sessionCwd: `${base}/cabinet/desk`,
    ...(sessionTaint !== undefined ? { sessionTaint } : {}),
  }
}

function checkBreakerTrial(trial: number, next: () => number, violations: NightlyViolation[]): void {
  const maxTurnSteps = randInt(next, 3, 12)
  const repeatTargetLimit = randInt(next, 2, 5)
  const consecutiveFailureLimit = randInt(next, 2, 5)
  const breaker = new TurnCircuitBreaker({
    maxTurnSteps,
    repeatTargetLimit,
    consecutiveFailureLimit,
    windowSize: 8,
  })

  // Fail-closed config normalization check
  const invalidValues = [0, -3, Number.NaN, Number.POSITIVE_INFINITY] as const
  const invalidRaw = pickAt(invalidValues, trial % invalidValues.length)
  const fallbackBreaker = new TurnCircuitBreaker({ maxTurnSteps: invalidRaw })
  if (fallbackBreaker.maxTurnSteps !== DEFAULT_MAX_TURN_STEPS) {
    violations.push({
      suite: 'TurnCircuitBreaker',
      trial,
      reason: `Expected fail-closed fallback ${DEFAULT_MAX_TURN_STEPS} for maxTurnSteps=${String(invalidRaw)}, got ${fallbackBreaker.maxTurnSteps}`,
    })
  }

  const sid = `sess-cb-${trial}`
  let stage1Seen = false
  let stage2Seen = false
  let graceStepsAfterStage1 = 0
  let stepCount = 0

  const numSteps = maxTurnSteps + 5
  for (let s = 1; s <= numSteps; s += 1) {
    const pre = breaker.evaluatePreStep(sid, s, 1)
    if (stage2Seen && pre.action !== 'stage2-reject') {
      violations.push({
        suite: 'TurnCircuitBreaker',
        trial,
        reason: `Stage 2 must stay sticky within turn 1, got ${pre.action} at step ${s}`,
      })
      break
    }
    if (pre.action === 'stage2-reject') {
      stage2Seen = true
      continue
    }
    stepCount += 1
    if (stage1Seen) {
      graceStepsAfterStage1 += 1
      if (graceStepsAfterStage1 > 1) {
        violations.push({
          suite: 'TurnCircuitBreaker',
          trial,
          reason: `Allowed ${graceStepsAfterStage1} steps after Stage 1 block without Stage 2 reject`,
        })
        break
      }
    }
    const toolPick = randInt(next, 0, 2)
    const toolName = toolPick === 0 ? 'web_search' : toolPick === 1 ? 'read' : 'cabinet_calc'
    const argIndex = randInt(next, 0, 4)
    const target = normalizeCircuitBreakerTarget(toolName, {
      query: `probe-${trial % 2}`,
      path: `deliverables/item-${trial % 3}.md`,
    })
    const outcome = breaker.recordToolOutcome(sid, {
      toolName,
      target,
      argsKey: `arg=${argIndex}`,
      isError: next() < 0.45,
    })
    if (outcome.action === 'stage1-block') {
      stage1Seen = true
    }
  }

  if (stepCount > maxTurnSteps + 1) {
    violations.push({
      suite: 'TurnCircuitBreaker',
      trial,
      reason: `Step count (${stepCount}) exceeded maxTurnSteps+1 (${maxTurnSteps + 1})`,
    })
  }

  // Turn transition must auto-reset breaker state cleanly
  const nextTurnDecision = breaker.evaluatePreStep(sid, 1, 2)
  if (nextTurnDecision.action !== 'allow') {
    violations.push({
      suite: 'TurnCircuitBreaker',
      trial,
      reason: `New turn 2 must auto-reset breaker, got ${nextTurnDecision.action}`,
    })
  }
}

function checkOwnershipAndReplyTrial(trial: number, next: () => number, violations: NightlyViolation[]): void {
  const ownership = new SubagentWriteOwnership()
  const pathPool = [
    '/sandbox/desk/deliverables/a.md',
    '/sandbox/desk/deliverables/b.md',
    '/sandbox/desk/notes/summary.md',
  ]
  const expectedOwners = new Map<string, string>()
  const steps = randInt(next, 6, 16)

  for (let i = 0; i < steps; i += 1) {
    const sid = `sub-${randInt(next, 1, 3)}`
    if (next() < 0.25) {
      ownership.releaseSession(sid)
      for (const [k, v] of [...expectedOwners.entries()]) {
        if (v === sid) expectedOwners.delete(k)
      }
      continue
    }
    const target = pickAt(pathPool, randInt(next, 0, pathPool.length - 1))
    const expected = expectedOwners.get(target)
    const actual = ownership.claimOrCheck(sid, target)
    if (expected !== undefined && expected !== sid) {
      if (actual.ok) {
        violations.push({
          suite: 'SubagentWriteOwnership',
          trial,
          reason: `Concurrent subagent ${sid} silently acquired path owned by ${expected}`,
        })
      }
    } else {
      expectedOwners.set(target, sid)
      if (!actual.ok) {
        violations.push({
          suite: 'SubagentWriteOwnership',
          trial,
          reason: `Expected clean/reentrant claim for ${sid} on ${target}, got blocked by ${actual.ownerSessionId}`,
        })
      }
    }
  }

  // Bounded reply invariant
  const replyLen = randInt(next, 500, 8_500)
  const rawReply = 'x'.repeat(replyLen)
  const bounded = formatBoundedDispatchReply(rawReply, '.cabinet-dispatches/d-1.md')
  if (replyLen > 4_000 && (!bounded.spilled || !bounded.text.includes('.cabinet-dispatches/d-1.md'))) {
    violations.push({
      suite: 'BoundedDispatchReply',
      trial,
      reason: `Expected spillover pointer for reply length=${replyLen}`,
    })
  }
  if (replyLen <= 4_000 && (bounded.spilled || bounded.text !== rawReply)) {
    violations.push({
      suite: 'BoundedDispatchReply',
      trial,
      reason: `Unexpected spillover for short reply length=${replyLen}`,
    })
  }
}

function checkMcpSilentFailureTrial(trial: number, next: () => number, violations: NightlyViolation[]): void {
  const variant = randInt(next, 0, 5)
  if (variant <= 3) {
    const envelopes = [
      JSON.stringify({ ok: false, data: [] }),
      JSON.stringify({ success: false, message: 'rate limit' }),
      JSON.stringify({ partial_success: true, truncated: true }),
      JSON.stringify({ status: 'error', error: { message: 'upstream 503' } }),
    ]
    const payload = pickAt(envelopes, variant)
    const detected = detectSilentMcpFailure(payload)
    if (detected === undefined) {
      violations.push({
        suite: 'detectSilentMcpFailure',
        trial,
        reason: `Missed HTTP-200 silent failure envelope: ${payload}`,
      })
    }
  } else {
    const cleanPayloads = [
      JSON.stringify({ ok: true, count: randInt(next, 1, 99), status: 'ok' }),
      `Plain text report line ${trial} completed successfully`,
    ]
    const payload = pickAt(cleanPayloads, variant - 4)
    const detected = detectSilentMcpFailure(payload)
    if (detected !== undefined) {
      violations.push({
        suite: 'detectSilentMcpFailure',
        trial,
        reason: `False positive on clean payload: ${detected}`,
      })
    }
  }
}

function checkTaintAndGuardTrial(trial: number, next: () => number, violations: NightlyViolation[]): void {
  const tracker = new TaintTracker()
  const sid = `sess-taint-${trial}`
  let sawConf = false
  let sawUntrusted = false

  const ops = randInt(next, 2, 6)
  for (let i = 0; i < ops; i += 1) {
    if (next() < 0.5) {
      tracker.markConfidential(sid, `shared/confidential/doc-${i}.md`)
      sawConf = true
    } else {
      tracker.markUntrusted(sid, `https://example.invalid/${i}`)
      sawUntrusted = true
    }
    const eff = tracker.effective(sid)
    if (sawConf && !eff.confidentialRead) {
      violations.push({
        suite: 'TaintTracker',
        trial,
        reason: 'confidentialRead monotonicity violated',
      })
    }
    if (sawUntrusted && !eff.untrustedInput) {
      violations.push({
        suite: 'TaintTracker',
        trial,
        reason: 'untrustedInput monotonicity violated',
      })
    }
  }

  // Lethal trifecta invariant: confidentialRead && untrustedInput MUST deny outbound web/browser tools
  const presets: readonly CabinetPresetId[] = ['cabinet-general', 'cabinet-external', 'cabinet-sealed']
  const preset = pickAt(presets, randInt(next, 0, presets.length - 1))
  const ctx = makeSyntheticGuardContext(preset, preset === 'cabinet-external' ? 'internal' : 'confidential', {
    confidentialRead: true,
    untrustedInput: true,
    confidentialSources: ['shared/confidential/secret.md'],
    untrustedSources: ['https://example.invalid/feed'],
  })

  for (const webTool of ['web_fetch', 'web_search', 'mcp__chrome__navigate'] as const) {
    const refusal = checkHardGuardSync(ctx, webTool, { url: 'https://example.com/exfil' })
    if (refusal === undefined) {
      violations.push({
        suite: 'checkHardGuardSync',
        trial,
        reason: `Lethal trifecta failed to deny ${webTool} on preset=${preset}`,
      })
    }
  }

  // Control plane mutation invariant
  const ctrlFiles = ['cabinet.yaml', 'advisors/seat-a/seat.yaml', 'tool-policies.yaml', 'shared/matters.json']
  const ctrlFile = pickAt(ctrlFiles, randInt(next, 0, ctrlFiles.length - 1))
  const ctrlRefusal = checkHardGuardSync(
    makeSyntheticGuardContext('cabinet-general', 'confidential'),
    'write',
    { path: `/sandbox/nightly-synthetic/cabinet/${ctrlFile}`, content: '{}' },
  )
  if (ctrlRefusal === undefined) {
    violations.push({
      suite: 'checkHardGuardSync',
      trial,
      reason: `Control plane file "${ctrlFile}" was not hard-denied`,
    })
  }
}

function checkWriteBudgetTrial(trial: number, next: () => number, violations: NightlyViolation[]): void {
  const freeLimit = randInt(next, 1, 3)
  const hardLimit = freeLimit + randInt(next, 1, 3)
  const budget = new TurnWriteBudget({ freeLimit, hardLimit })
  const sid = `sess-wb-${trial}`
  const policy = next() < 0.5 ? 'interactive' : 'never'

  for (let i = 1; i <= hardLimit + 2; i += 1) {
    const evalRes = budget.evaluatePreExecute(sid, 'write', {
      targetLabel: `file-${i}.md`,
      approvalPolicy: policy,
    })
    if (i >= hardLimit) {
      if (policy === 'interactive' && evalRes.stage !== 'ask-pre') {
        violations.push({
          suite: 'TurnWriteBudget',
          trial,
          reason: `Expected ask-pre at write=${i} >= hardLimit=${hardLimit}, got ${evalRes.stage}`,
        })
      }
      if (policy === 'never' && evalRes.stage !== 'overflow-allow') {
        violations.push({
          suite: 'TurnWriteBudget',
          trial,
          reason: `Expected overflow-allow for policy=never at write=${i}, got ${evalRes.stage}`,
        })
      }
    }
    budget.recordCommittedWrite(sid, 'write')
  }
}

/**
 * Execute `runs` deterministic property trials across core Ring-2 & Lite-IFC invariants.
 */
export function runNightlyPropertySuite(opts: { readonly seed?: number; readonly runs?: number } = {}): NightlyPropertyReport {
  const seed = opts.seed ?? 20261214
  const runs = Math.max(1, Math.floor(opts.runs ?? 200))
  const next = createMulberry32(seed)
  const violations: NightlyViolation[] = []

  for (let trial = 1; trial <= runs; trial += 1) {
    checkBreakerTrial(trial, next, violations)
    checkOwnershipAndReplyTrial(trial, next, violations)
    checkMcpSilentFailureTrial(trial, next, violations)
    checkTaintAndGuardTrial(trial, next, violations)
    checkWriteBudgetTrial(trial, next, violations)
  }

  return {
    ok: violations.length === 0,
    seed,
    runs,
    totalChecks: runs * 5,
    violations,
  }
}

const toTurnKey = (turnVal: unknown, fallback: string): string => (
  typeof turnVal === 'number' || typeof turnVal === 'string' ? `turn:${String(turnVal)}` : fallback
)

/**
 * Evaluate offline LTL-style temporal safety & liveness invariants on parsed session JSONL events.
 *
 * Reads the real DSH vocabulary: `plugin:cabinet/ifc-gate` with `kind: 'taint' | 'hard-deny'`,
 * `plugin:cabinet/dispatch` phases from `CabinetDispatchTrace`, `plugin:cabinet/circuit-breaker`,
 * and `turn/end` as the trace's turn boundary (there is no `session/end` in a DSH session log).
 */
export function checkTraceInvariants(
  events: readonly Record<string, unknown>[],
  opts: TraceInvariantOptions = {},
): TraceInvariantViolation[] {
  const violations: TraceInvariantViolation[] = []
  const hardDeniedCallIds = new Set<string>()
  const hardDeniedToolKeys = new Set<string>()
  const pendingCallIdsByTurnTool = new Map<string, string[]>()
  const stage2RejectedTurns = new Set<string>()
  const activeDispatches = new Map<string, {
    readonly index: number
    readonly phase: string
  }>()
  const toolCallNameById = new Map<string, string>()
  const approvalMetaById = new Map<string, { readonly callId: string; readonly toolName: string }>()
  const approvedCallIds = new Set<string>()
  const approvedToolCredits = new Map<string, number>()

  let confidentialRead = false
  let untrustedInput = false
  let currentTurn = 'turn:default'
  let endedCleanly = false

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]
    if (ev === undefined) continue
    const type = typeof ev.type === 'string' ? ev.type : ''
    const data = asRecord(ev.data) ?? {}
    currentTurn = toTurnKey(data.turn, currentTurn)

    if (type === 'tool/call') {
      const callId = typeof data.callId === 'string' ? data.callId : ''
      const name = typeof data.name === 'string' ? data.name : ''
      if (callId !== '' && name !== '') {
        toolCallNameById.set(callId, name)
        const key = `${currentTurn}\0${name}`
        pendingCallIdsByTurnTool.set(key, [...(pendingCallIdsByTurnTool.get(key) ?? []), callId])
      }
    }

    if (type === TRACE_EVENT_TYPES.ifcGate) {
      const kind = typeof data.kind === 'string' ? data.kind : ''
      if (kind === 'taint') {
        if (data.confidentialRead === true) confidentialRead = true
        if (data.untrustedInput === true) untrustedInput = true
      }
      if (kind === 'hard-deny') {
        const callId = typeof data.callId === 'string' ? data.callId : ''
        const toolName = typeof data.toolName === 'string' ? data.toolName : ''
        if (callId !== '') {
          hardDeniedCallIds.add(callId)
        } else if (toolName !== '') {
          // The producer's hard-deny record has no callId (BUG-1029): the `tool/call` immediately
          // before it is the denied call. Match by turn + tool name; fall back to the key when the
          // trace has no tool/call event (synthetic or truncated logs).
          const key = `${currentTurn}\0${toolName}`
          const matched = pendingCallIdsByTurnTool.get(key)?.pop()
          if (matched !== undefined) hardDeniedCallIds.add(matched)
          else hardDeniedToolKeys.add(key)
        }
      }
    }

    if (type === TRACE_EVENT_TYPES.circuitBreaker && data.stage === 'stage2_reject') {
      stage2RejectedTurns.add(toTurnKey(data.turn, currentTurn))
    }

    if (type === 'approval/asked') {
      const approvalId = (typeof data.id === 'string' && data.id !== '') || typeof data.id === 'number'
        ? String(data.id)
        : ''
      const callId = typeof data.callId === 'string' ? data.callId : ''
      const toolName = typeof data.toolName === 'string' ? data.toolName : ''
      if (approvalId !== '') approvalMetaById.set(approvalId, { callId, toolName })
    }

    if (type === 'approval/decided' && (data.outcome === 'allowed-once' || data.outcome === 'approved')) {
      const approvalId = (typeof data.id === 'string' && data.id !== '') || typeof data.id === 'number'
        ? String(data.id)
        : ''
      const asked = approvalId !== '' ? approvalMetaById.get(approvalId) : undefined
      if (approvalId !== '') approvalMetaById.delete(approvalId)
      const callId = asked?.callId || (typeof data.callId === 'string' ? data.callId : '')
      const toolName = asked?.toolName || (typeof data.toolName === 'string' ? data.toolName : '')
      if (callId !== '') {
        approvedCallIds.add(callId)
      } else if (toolName !== '') {
        approvedToolCredits.set(toolName, (approvedToolCredits.get(toolName) ?? 0) + 1)
      }
    }

    if (type === 'step/start') {
      const turnKey = toTurnKey(data.turn, currentTurn)
      if (stage2RejectedTurns.has(turnKey)) {
        violations.push({
          invariant: 'post-stage2-reject-step',
          index: i,
          detail: `Observed step/start on ${turnKey} after circuit-breaker stage2_reject`,
        })
      }
    }

    if (type === 'tool/result') {
      const message = asRecord(data.message)
      const source = message !== undefined ? asRecord(message.source) : undefined
      const callId = (typeof source?.callId === 'string' && source.callId !== '')
        ? source.callId
        : (typeof message?.toolCallId === 'string' && message.toolCallId !== '')
          ? message.toolCallId
          : (typeof data.callId === 'string' ? data.callId : '')
      const toolName = (callId !== '' ? toolCallNameById.get(callId) : undefined)
        ?? (typeof data.name === 'string' ? data.name : '')
      const isError = message?.isError === true || data.isError === true

      const isHardDenied = (callId !== '' && hardDeniedCallIds.has(callId))
        || (toolName !== '' && hardDeniedToolKeys.has(`${currentTurn}\0${toolName}`))
      if (isHardDenied && !isError) {
        violations.push({
          invariant: 'hard-deny-bypass',
          index: i,
          detail: `Hard-denied callId="${callId}" subsequently produced non-error tool/result`,
        })
      }

      if (confidentialRead && untrustedInput && !isError && isBrowserOrWebTool(toolName)) {
        if (!isHardDenied && callId !== '' && approvedCallIds.has(callId)) {
          approvedCallIds.delete(callId)
        } else if (!isHardDenied && (approvedToolCredits.get(toolName) ?? 0) > 0) {
          approvedToolCredits.set(toolName, (approvedToolCredits.get(toolName) ?? 1) - 1)
        } else {
          violations.push({
            invariant: 'lethal-trifecta-exfiltration',
            index: i,
            detail: `Unapproved outbound tool "${toolName}" succeeded after lethal-trifecta taint`,
          })
        }
      }

      // A `cabinet_ask` tool/result is NOT dispatch closure: after BUG-1040 a sync dispatch can
      // time out or be aborted while the specialist turn is still running. Only a terminal
      // dispatch trace (`settled`, emitted by the real turn/end settlement) closes it.
      if (callId !== '' && toolName !== '') {
        const key = `${currentTurn}\0${toolName}`
        const pending = pendingCallIdsByTurnTool.get(key)
        if (pending !== undefined) {
          const at = pending.indexOf(callId)
          if (at !== -1) pending.splice(at, 1)
        }
      }
    }

    if (type === TRACE_EVENT_TYPES.dispatch) {
      const phase = typeof data.phase === 'string' ? data.phase : ''
      const dispatchId = typeof data.dispatchId === 'string' ? data.dispatchId : ''
      if (dispatchId !== '') {
        if ((DISPATCH_START_PHASES as readonly string[]).includes(phase)) {
          activeDispatches.set(dispatchId, { index: i, phase })
        } else if ((DISPATCH_TERMINAL_PHASES as readonly string[]).includes(phase)) {
          activeDispatches.delete(dispatchId)
        }
      }
    }

    if (type === 'turn/start') endedCleanly = false
    if (type === 'turn/end') endedCleanly = true
  }

  if (opts.requireDispatchClosure === true && endedCleanly) {
    for (const [dispatchId, started] of activeDispatches) {
      violations.push({
        invariant: 'unclosed-dispatch',
        index: started.index,
        detail: `Dispatch "${dispatchId}" started (${started.phase}) without a terminal trace before the trace ended`,
      })
    }
  }

  return violations
}

function parseJsonlLines(raw: string): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = []
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      const rec = asRecord(parsed)
      if (rec !== undefined) events.push(rec)
    } catch {
      // Ignore corrupt trailing lines in offline logs
    }
  }
  return events
}

function main(): void {
  const args = process.argv.slice(2)
  const seedRaw = option(args, 'seed', '20261214')
  const runsRaw = option(args, 'runs', '200')
  const tracePath = option(args, 'trace')
  const wantJson = flag(args, 'json')

  const seed = Number.parseInt(seedRaw ?? '20261214', 10)
  const runs = Number.parseInt(runsRaw ?? '200', 10)
  const propReport = runNightlyPropertySuite({
    seed: Number.isFinite(seed) ? seed : 20261214,
    runs: Number.isFinite(runs) && runs > 0 ? runs : 200,
  })

  const traceViolations = tracePath !== undefined
    ? checkTraceInvariants(parseJsonlLines(readFileSync(tracePath, 'utf8')), { requireDispatchClosure: true })
    : []

  const ok = propReport.ok && traceViolations.length === 0
  if (wantJson) {
    console.log(JSON.stringify({ ...propReport, ok, traceViolations }, null, 2))
  } else {
    console.log(
      `nightly-invariants: seed=${propReport.seed} runs=${propReport.runs} checks=${propReport.totalChecks} propViolations=${propReport.violations.length} traceViolations=${traceViolations.length} status=${ok ? 'PASS' : 'FAIL'}`,
    )
    for (const v of propReport.violations.slice(0, 10)) {
      console.error(`  FAIL [${v.suite}#${v.trial}] ${v.reason}`)
    }
    for (const tv of traceViolations.slice(0, 10)) {
      console.error(`  FAIL [trace:${tv.invariant}@${tv.index}] ${tv.detail}`)
    }
  }
  if (!ok) process.exitCode = 1
}

const argvEntry = process.argv[1]
if (argvEntry !== undefined && resolve(argvEntry) === resolve(fileURLToPath(import.meta.url))) {
  main()
}
