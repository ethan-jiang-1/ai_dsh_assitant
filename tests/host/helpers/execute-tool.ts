/**
 * Shared test helper bridging single-call host specs onto DSH 0.2.2's batch
 * `ctx.tools.execute(ToolBatchInput)` surface without ad-hoc mocks.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'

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
