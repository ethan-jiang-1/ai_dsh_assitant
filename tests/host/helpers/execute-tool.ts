/**
 * Shared test helper bridging single-call host specs onto DSH 0.2.2's batch
 * `ctx.tools.execute(ToolBatchInput)` surface without ad-hoc mocks.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ToolExecution, ToolExecutionResult, ToolExecutionToken } from '@deepseek-ai/dsh-tools'
import type { Session } from '@deepseek-ai/dsh-session'

/** Build a real branded `ToolExecution` mirroring upstream `pipeline.ts:createExecutionToken`. */
export function makeToolExecution(input: {
  readonly callId: ToolCallId
  readonly rootCallId?: ToolCallId
  readonly name: string
  readonly arguments: unknown
  readonly agent?: Agent
  readonly signal?: AbortSignal
  readonly tokenLabel?: string
}): ToolExecution {
  return {
    callId: input.callId,
    rootCallId: input.rootCallId ?? input.callId,
    token: Symbol(input.tokenLabel ?? input.name) as ToolExecutionToken,
    name: input.name,
    arguments: input.arguments,
    ...(input.agent !== undefined ? { agent: input.agent } : {}),
    signal: input.signal ?? new AbortController().signal,
  }
}

/** Emit a synthetic `session/event` via Cordis's variadic `emit` overload (zero `as never`). */
export function emitSyntheticSessionEvent(
  ctx: Context,
  session: Session,
  event: { readonly type: string; readonly seq: number; readonly time: number; readonly data: unknown },
): void {
  ;(ctx as { emit(name: 'session/event', s: Session, ev: typeof event): void }).emit('session/event', session, event)
}

export interface SingleToolCallInput {
  readonly callId: ToolCallId
  readonly name: string
  readonly arguments: unknown
  readonly agent?: Agent
  readonly signal: AbortSignal
}

export async function executeSingleTool(
  ctx: Context,
  input: SingleToolCallInput,
): Promise<ToolExecutionResult> {
  const argsJson = typeof input.arguments === 'string'
    ? input.arguments
    : JSON.stringify(input.arguments ?? {})
  const batch = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: input.callId, name: input.name, arguments: argsJson }],
    ...(input.agent !== undefined ? { agent: input.agent } : {}),
    signal: input.signal,
  })
  const entry = batch.results[0]
  if (entry === undefined) {
    throw new Error(`executeSingleTool(${input.name}): ToolBatchResult returned zero results`)
  }
  return entry.result
}
