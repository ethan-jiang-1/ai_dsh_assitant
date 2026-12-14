/**
 * Pure Ring-2 runtime safety guards for tool execution and settlement boundaries (S2):
 *
 * 1. {@link TurnCircuitBreaker}: two-stage zero-LLM-call circuit breaker guarding DSH's unbounded
 *    `while (true)` turn loop (`agent.ts`) and varied-arg retry loops missed by `repeat-tool-reminder`:
 *    - Stage 1 (`tools/post-execute` block + `additionalContexts`): instructs the model to stop calling
 *      tools and emit a graceful summary on its final grace step (never swallows the reply).
 *    - Stage 2 (`agent/pre-step` `{ kind: 'reject' }`): hard stops the turn if the model ignores Stage 1
 *      or exceeds `maxTurnSteps`.
 * 2. {@link SubagentWriteOwnership}: per-session canonical `deskDir` path ownership mutex for concurrent
 *    subagent writers, preventing silent overwrites without altering `BUG-095/096` single-subagent
 *    multi-file `'overflow-allow'`.
 * 3. {@link detectSilentMcpFailure}: detects HTTP-200 silent failure envelopes (`ok: false`,
 *    `partial_success`, `truncated: true`, non-empty `error`) from untrusted external `mcp__*` tools.
 * 4. {@link formatBoundedDispatchReply}: caps oversized settlement replies at
 *    {@link DISPATCH_SPILLOVER_INLINE_CHARS} (4,000 chars) and pairs a bounded excerpt with a pointer.
 *
 * Zero `@deepseek-ai/*` dependencies; zero hardcoded showcase seat IDs.
 *
 * @module src/core/ifc/circuit-breaker
 */

export const DEFAULT_MAX_TURN_STEPS = 24
export const DEFAULT_REPEAT_TARGET_LIMIT = 4
export const DEFAULT_CONSECUTIVE_FAILURE_LIMIT = 4
export const DEFAULT_CIRCUIT_WINDOW_SIZE = 12

export const DISPATCH_SPILLOVER_INLINE_CHARS = 4_000
export const DISPATCH_SPILLOVER_EXCERPT_CHARS = 1_200

const CASE_FOLD_PLATFORMS = new Set<NodeJS.Platform>(['darwin', 'win32'])
const WRITE_TOOL_NAMES = new Set(['write', 'edit', 'notebook_edit', 'multi_edit'])

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback
  }
  const floored = Math.floor(value)
  return floored >= 1 ? floored : fallback
}

function foldCasePath(canonicalPath: string): string {
  return CASE_FOLD_PLATFORMS.has(process.platform) ? canonicalPath.toLowerCase() : canonicalPath
}

export interface TurnCircuitBreakerConfig {
  readonly maxTurnSteps?: number
  readonly repeatTargetLimit?: number
  readonly consecutiveFailureLimit?: number
  readonly windowSize?: number
}

export type CircuitBreakerTripCode =
  | 'max-turn-steps'
  | 'repeat-tool-target'
  | 'consecutive-failures'
  | 'stage1-ignored'

export interface CircuitBreakerToolEvent {
  readonly toolName: string
  readonly target?: string
  readonly argsKey?: string
  readonly isError: boolean
}

export type CircuitBreakerToolDecision =
  | { readonly action: 'allow' }
  | {
    readonly action: 'stage1-block'
    readonly code: CircuitBreakerTripCode
    readonly reason: string
    readonly guidance: string
    readonly step: number
  }

export type CircuitBreakerPreStepDecision =
  | { readonly action: 'allow'; readonly step: number; readonly graceStepUsed: boolean }
  | {
    readonly action: 'stage2-reject'
    readonly code: CircuitBreakerTripCode
    readonly reason: string
    readonly step: number
  }

interface ToolCallWindowEntry {
  readonly toolName: string
  readonly target: string
  readonly argsKey: string
  readonly isError: boolean
}

interface SessionBreakerState {
  turnNumber: number | undefined
  stepCount: number
  consecutiveFailures: number
  recentCalls: ToolCallWindowEntry[]
  stage: 'active' | 'stage1-graceful-stop' | 'stage2-pending' | 'stage2-tripped'
  graceStepsRemaining: number
  tripCode?: CircuitBreakerTripCode
  tripReason?: string
}

function createFreshState(turnNumber?: number): SessionBreakerState {
  return {
    turnNumber,
    stepCount: 0,
    consecutiveFailures: 0,
    recentCalls: [],
    stage: 'active',
    graceStepsRemaining: 0,
  }
}

/** Normalize a tool target identifier for sliding-window retry-loop detection across varied args. */
export function normalizeCircuitBreakerTarget(
  toolName: string,
  args: Record<string, unknown>,
): string {
  for (const key of ['file_path', 'path', 'filePath', 'target_file', 'dir', 'directory'] as const) {
    const val = args[key]
    if (typeof val === 'string' && val.trim() !== '') {
      return foldCasePath(val.trim())
    }
  }
  for (const key of ['url', 'uri', 'href'] as const) {
    const val = args[key]
    if (typeof val === 'string' && val.trim() !== '') {
      try {
        const u = new URL(val.trim())
        return `${u.origin}${u.pathname}`
      } catch {
        return val.trim().slice(0, 160)
      }
    }
  }
  if (typeof args.command === 'string' && args.command.trim() !== '') {
    return args.command.trim().split(/\s+/u).slice(0, 2).join(' ')
  }
  if (typeof args.query === 'string' && args.query.trim() !== '') {
    return args.query.trim().toLowerCase().slice(0, 120)
  }
  if (typeof args.to === 'string' && args.to.trim() !== '') {
    return args.to.trim()
  }
  return toolName
}

/** Deterministic string fingerprint for comparing whether repeated target calls varied arguments. */
export function serializeCircuitArgsKey(args: Record<string, unknown>): string {
  try {
    const keys = Object.keys(args).sort()
    const normalized: Record<string, unknown> = {}
    for (const k of keys) normalized[k] = args[k]
    return JSON.stringify(normalized)
  } catch {
    return String(Object.keys(args).length)
  }
}

/** Two-stage per-session circuit breaker preventing unbounded step & varied-arg tool loops. */
export class TurnCircuitBreaker {
  readonly maxTurnSteps: number
  readonly repeatTargetLimit: number
  readonly consecutiveFailureLimit: number
  readonly windowSize: number
  private readonly sessions = new Map<string, SessionBreakerState>()

  constructor(config: TurnCircuitBreakerConfig = {}) {
    this.maxTurnSteps = normalizePositiveInt(config.maxTurnSteps, DEFAULT_MAX_TURN_STEPS)
    this.repeatTargetLimit = normalizePositiveInt(config.repeatTargetLimit, DEFAULT_REPEAT_TARGET_LIMIT)
    this.consecutiveFailureLimit = normalizePositiveInt(
      config.consecutiveFailureLimit,
      DEFAULT_CONSECUTIVE_FAILURE_LIMIT,
    )
    this.windowSize = normalizePositiveInt(config.windowSize, DEFAULT_CIRCUIT_WINDOW_SIZE)
  }

  /** Reset per-turn counters and breaker latch when a new turn begins on `sessionId`. */
  resetTurn(sessionId: string): void {
    this.sessions.set(sessionId, createFreshState())
  }

  /** Dispose all state when a session/agent tears down. */
  clearSession(sessionId: string): void {
    this.sessions.delete(sessionId)
  }

  /** Read-only diagnostic view of current step and stage for `sessionId`. */
  getSnapshot(sessionId: string): {
    readonly stepCount: number
    readonly consecutiveFailures: number
    readonly stage: SessionBreakerState['stage']
    readonly graceStepsRemaining: number
  } {
    const s = this.sessions.get(sessionId)
    if (s === undefined) {
      return { stepCount: 0, consecutiveFailures: 0, stage: 'active', graceStepsRemaining: 0 }
    }
    return {
      stepCount: s.stepCount,
      consecutiveFailures: s.consecutiveFailures,
      stage: s.stage,
      graceStepsRemaining: s.graceStepsRemaining,
    }
  }

  /**
   * Evaluate Stage 2 before entering step `step` of `turn`.
   * Automatically resets turn state if a new DSH `turn` number starts before `session/event` arrives.
   */
  evaluatePreStep(sessionId: string, step?: number, turn?: number): CircuitBreakerPreStepDecision {
    let state = this.sessions.get(sessionId)
    const validTurn = typeof turn === 'number' && Number.isFinite(turn) && turn >= 1 ? Math.floor(turn) : undefined
    if (state === undefined || (validTurn !== undefined && state.turnNumber !== undefined && validTurn !== state.turnNumber)) {
      state = createFreshState(validTurn)
      this.sessions.set(sessionId, state)
    } else if (validTurn !== undefined && state.turnNumber === undefined) {
      state.turnNumber = validTurn
    }

    const validStep = typeof step === 'number' && Number.isFinite(step) && step >= 1 ? Math.floor(step) : undefined
    const nextStep = validStep !== undefined ? Math.max(state.stepCount, validStep) : state.stepCount + 1
    state.stepCount = nextStep

    if (state.stage === 'stage1-graceful-stop') {
      if (state.graceStepsRemaining > 0) {
        state.graceStepsRemaining -= 1
        return { action: 'allow', step: nextStep, graceStepUsed: true }
      }
      state.stage = 'stage2-tripped'
      return {
        action: 'stage2-reject',
        code: 'stage1-ignored',
        reason: state.tripReason ?? 'Circuit breaker Stage 1 stop notice was ignored; aborting turn.',
        step: nextStep,
      }
    }

    if (state.stage === 'stage2-pending' || state.stage === 'stage2-tripped') {
      state.stage = 'stage2-tripped'
      return {
        action: 'stage2-reject',
        code: state.tripCode ?? 'stage1-ignored',
        reason: state.tripReason ?? 'Circuit breaker Stage 2 hard stop triggered.',
        step: nextStep,
      }
    }

    if (nextStep > this.maxTurnSteps) {
      state.stage = 'stage2-tripped'
      state.tripCode = 'max-turn-steps'
      state.tripReason = `Turn step budget exceeded hard ceiling (${nextStep} > ${this.maxTurnSteps}).`
      return {
        action: 'stage2-reject',
        code: 'max-turn-steps',
        reason: state.tripReason,
        step: nextStep,
      }
    }

    return { action: 'allow', step: nextStep, graceStepUsed: false }
  }

  /**
   * Record one completed tool execution (`tools/post-execute`) and decide whether to trip Stage 1.
   */
  recordToolOutcome(sessionId: string, event: CircuitBreakerToolEvent): CircuitBreakerToolDecision {
    let state = this.sessions.get(sessionId)
    if (state === undefined) {
      state = createFreshState()
      this.sessions.set(sessionId, state)
    }

    if (state.stage === 'stage2-tripped') {
      return {
        action: 'stage1-block',
        code: state.tripCode ?? 'stage1-ignored',
        reason: state.tripReason ?? 'Circuit breaker already tripped for this turn.',
        guidance: 'Stop invoking tools immediately and present a final summary.',
        step: state.stepCount,
      }
    }

    if (state.stage === 'stage1-graceful-stop' || state.stage === 'stage2-pending') {
      // Model called yet another tool during or after Stage 1 notice: arm immediate Stage 2 hard reject.
      if (state.graceStepsRemaining === 0) {
        state.stage = 'stage2-pending'
        state.tripCode = 'stage1-ignored'
      }
      return {
        action: 'stage1-block',
        code: 'stage1-ignored',
        reason: state.tripReason ?? 'Circuit breaker Stage 1 is active; no further tool calls allowed in this turn.',
        guidance: 'Do not invoke any further tools; reply directly with what succeeded and what blocked.',
        step: state.stepCount,
      }
    }

    state.consecutiveFailures = event.isError ? state.consecutiveFailures + 1 : 0
    const normalizedTarget = event.target !== undefined && event.target !== '' ? event.target : event.toolName
    state.recentCalls.push({
      toolName: event.toolName,
      target: normalizedTarget,
      argsKey: event.argsKey ?? '',
      isError: event.isError,
    })
    if (state.recentCalls.length > this.windowSize) {
      state.recentCalls.splice(0, state.recentCalls.length - this.windowSize)
    }

    const softWall = Math.max(1, this.maxTurnSteps - 1)
    let tripCode: CircuitBreakerTripCode | undefined
    let reason = ''

    if (state.stepCount > 0 && state.stepCount >= softWall) {
      tripCode = 'max-turn-steps'
      reason = `Turn reached soft step wall (${state.stepCount}/${this.maxTurnSteps} steps).`
    } else if (state.consecutiveFailures >= this.consecutiveFailureLimit) {
      tripCode = 'consecutive-failures'
      reason = `Reached ${state.consecutiveFailures} consecutive failing tool calls (last: ${event.toolName}).`
    } else {
      const sameTargetCalls = state.recentCalls.filter(
        c => c.toolName === event.toolName && c.target === normalizedTarget,
      )
      if (sameTargetCalls.length >= this.repeatTargetLimit) {
        const distinctArgs = new Set(sameTargetCalls.map(c => c.argsKey)).size
        const targetErrors = sameTargetCalls.filter(c => c.isError).length
        const isWriteTool = WRITE_TOOL_NAMES.has(event.toolName)
        if (distinctArgs >= 2 || targetErrors >= 1 || !isWriteTool) {
          tripCode = 'repeat-tool-target'
          reason = `Repeated ${sameTargetCalls.length} calls to ${event.toolName} on target "${normalizedTarget}" within the last ${this.windowSize} calls.`
        }
      }
    }

    if (tripCode === undefined) {
      return { action: 'allow' }
    }

    state.stage = 'stage1-graceful-stop'
    state.graceStepsRemaining = 1
    state.tripCode = tripCode
    state.tripReason = reason

    return {
      action: 'stage1-block',
      code: tripCode,
      reason,
      guidance: 'Stop calling tools now and provide a clear summary of verified results and blockers.',
      step: state.stepCount,
    }
  }
}

export type SubagentWriteClaimResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly ownerSessionId: string }

/**
 * Tracks active-subagent canonical `deskDir` file ownership so concurrent subagents cannot silently
 * overwrite each other's outputs while a single subagent retains unrestricted `overflow-allow` (BUG-095/096).
 */
export class SubagentWriteOwnership {
  private readonly owners = new Map<string, string>()

  claimOrCheck(sessionId: string, canonicalPath: string): SubagentWriteClaimResult {
    const key = foldCasePath(canonicalPath)
    const existing = this.owners.get(key)
    if (existing !== undefined && existing !== sessionId) {
      return { ok: false, ownerSessionId: existing }
    }
    this.owners.set(key, sessionId)
    return { ok: true }
  }

  releaseSession(sessionId: string): void {
    for (const [pathKey, owner] of this.owners) {
      if (owner === sessionId) {
        this.owners.delete(pathKey)
      }
    }
  }

  ownerOf(canonicalPath: string): string | undefined {
    return this.owners.get(foldCasePath(canonicalPath))
  }
}

function extractFirstJsonObject(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  const candidates = [trimmed]
  const fencedMatch = /```(?:json)?\s*([\s\S]*?)\s*```/iu.exec(trimmed)
  if (fencedMatch?.[1] !== undefined) {
    candidates.push(fencedMatch[1].trim())
  }
  for (const raw of candidates) {
    if (!raw.startsWith('{')) continue
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      // Ignore prose that happens to begin with `{`
    }
  }
  return undefined
}

/**
 * Detect HTTP-200 silent failure payloads returned inside external `mcp__*` / shared resource tool outputs
 * where transport status succeeded (`isError: false`) but JSON body reports `ok: false`, `partial_success`,
 * `truncated: true`, or a non-empty `error` field.
 */
export function detectSilentMcpFailure(resultText: string): string | undefined {
  const obj = extractFirstJsonObject(resultText)
  if (obj === undefined) return undefined

  if (obj.ok === false) return 'JSON payload reported ok=false despite HTTP-200 transport success'
  if (obj.success === false) return 'JSON payload reported success=false despite HTTP-200 transport success'
  if (obj.partial_success === true || obj.partialSuccess === true) {
    return 'JSON payload reported partial_success=true (incomplete external response)'
  }
  if (typeof obj.status === 'string') {
    const normalizedStatus = obj.status.trim().toLowerCase()
    if (normalizedStatus === 'partial_success' || normalizedStatus === 'error' || normalizedStatus === 'failed') {
      return `JSON payload reported status="${normalizedStatus}" despite HTTP-200 transport success`
    }
  }
  if (obj.truncated === true) {
    return 'JSON payload reported truncated=true (data omitted by external server)'
  }
  if (typeof obj.error === 'string' && obj.error.trim() !== '') {
    return `JSON payload reported error="${obj.error.trim().slice(0, 120)}"`
  }
  if (obj.error !== undefined && obj.error !== null && typeof obj.error === 'object' && !Array.isArray(obj.error)) {
    const errObj = obj.error as Record<string, unknown>
    if (Object.keys(errObj).length > 0) {
      const detail = typeof errObj.message === 'string' ? errObj.message.trim() : JSON.stringify(errObj)
      return `JSON payload reported error=${detail.slice(0, 120)}`
    }
  }
  return undefined
}

/**
 * Format a dispatch reply cleanly: replies <= `inlineLimit` chars remain inline, while oversized
 * replies spill to an explicit file pointer with a bounded excerpt.
 */
export function formatBoundedDispatchReply(
  reply: string,
  spilloverDisplayPath: string,
  options: { readonly inlineLimit?: number; readonly excerptChars?: number } = {},
): { readonly text: string; readonly spilled: boolean } {
  const inlineLimit = normalizePositiveInt(options.inlineLimit, DISPATCH_SPILLOVER_INLINE_CHARS)
  const excerptChars = normalizePositiveInt(options.excerptChars, DISPATCH_SPILLOVER_EXCERPT_CHARS)
  if (reply.length <= inlineLimit) {
    return { text: reply, spilled: false }
  }
  const excerpt = reply.slice(0, excerptChars).trimEnd()
  const omitted = reply.length - excerpt.length
  return {
    spilled: true,
    text: `${excerpt}\n\n[完整回传已超 ${inlineLimit} 字上限（原文 ${reply.length} 字符，省略 ${omitted} 字符），已落盘保存至：${spilloverDisplayPath} —— 请按需用 read 读取完整内容。]`,
  }
}
