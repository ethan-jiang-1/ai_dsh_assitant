/**
 * SDK-style named LLM seams for read-only memory consolidation and DREAM reconciliation.
 *
 * Isolates model calls behind typed, testable boundary functions so near-side parsing,
 * timeout, and abort semantics stay unit-testable without mocking Cordis internals while
 * far-side model behavior stays independently evaluable under `checks/eval/`.
 *
 * @module dsh-smart-assistant/host/memory-llm-seams
 */
import {
  createSystemMessage,
  createUserMessage,
  type ConfigureCall,
  type GenerateOptions,
  type LlmCallConfig,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { MEMORY_NOTICE_SOURCE_KIND } from '../core/roster/index.ts'

/** Resolved provider/model/token budget route for a memory LLM call. */
export interface MemoryLlmRoute {
  readonly provider: string
  readonly model: string
  readonly maxTokens: number
}

/** Minimal prepared-call surface consumed by memory LLM seams (compatible with `Context['llm']`). */
export interface MemoryPreparedCall {
  readonly config: LlmCallConfig
  readonly stream: (options: GenerateOptions) => AsyncIterable<StreamChunk>
}

/** Structural port satisfied by DSH `ctx.llm` and typed in-memory test adapters. */
export interface MemoryLlmPort {
  prepareCall(
    config: LlmCallConfig,
    signal?: AbortSignal,
    configure?: ConfigureCall,
  ): Promise<MemoryPreparedCall>
}

/** Input contract for single-session background memory consolidation. */
export interface ConsolidateSessionMemoryInput {
  readonly llm: MemoryLlmPort
  readonly route: MemoryLlmRoute
  readonly prompt: string
  readonly timeoutMs: number
}

/** Input contract for cross-session read-only DREAM reconciliation. */
export interface PlanDreamConsolidationInput {
  readonly llm: MemoryLlmPort
  readonly route: MemoryLlmRoute
  readonly prompt: string
  readonly timeoutMs: number
  readonly parentSignal?: AbortSignal
  readonly isAborted?: () => boolean
}

/** Raised when a DREAM model call is interrupted by caller disposal or parent abort signal. */
export class DreamModelAbortedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DreamModelAbortedError'
  }
}

async function streamMemoryText(input: {
  readonly llm: MemoryLlmPort
  readonly route: MemoryLlmRoute
  readonly systemPrompt: string
  readonly prompt: string
  readonly noticeSummary: string
  readonly timeoutMs: number
  readonly configure?: ConfigureCall
  readonly parentSignal?: AbortSignal
  readonly checkAborted?: () => void
}): Promise<string> {
  input.checkAborted?.()
  const controller = new AbortController()
  const onParentAbort = (): void => { controller.abort() }
  input.parentSignal?.addEventListener('abort', onParentAbort, { once: true })
  const timer = setTimeout(() => { controller.abort() }, input.timeoutMs)
  let rawOutput = ''
  try {
    const prepared = await input.llm.prepareCall(
      { provider: input.route.provider, model: input.route.model, maxTokens: input.route.maxTokens },
      controller.signal,
      input.configure,
    )
    const stream = prepared.stream({
      ...prepared.config,
      signal: controller.signal,
      messages: [
        createSystemMessage(input.systemPrompt),
        createUserMessage({
          content: [{ type: 'text', text: input.prompt }],
          source: { kind: MEMORY_NOTICE_SOURCE_KIND, form: 'notice', summary: input.noticeSummary },
        }),
      ],
    })
    for await (const chunk of stream) {
      input.checkAborted?.()
      if (chunk.type === 'text-delta') rawOutput += chunk.text
    }
    return rawOutput
  } finally {
    clearTimeout(timer)
    input.parentSignal?.removeEventListener('abort', onParentAbort)
  }
}

/**
 * Run a single tool-less, strict-JSON memory consolidation call for one active session.
 * Returns raw text-delta output without mutating disk state.
 */
export async function consolidateSessionMemory(input: ConsolidateSessionMemoryInput): Promise<string> {
  return await streamMemoryText({
    llm: input.llm,
    route: input.route,
    systemPrompt: 'You are a strict JSON memory consolidator. Never call tools.',
    prompt: input.prompt,
    noticeSummary: '后台记忆巩固输入',
    timeoutMs: input.timeoutMs,
  })
}

/**
 * Run a single tool-less, read-only DREAM cross-session reconciliation call at the lowest
 * reasoning effort exposed by the resolved model. Honors both `timeoutMs` and `parentSignal`.
 */
export async function planDreamConsolidation(input: PlanDreamConsolidationInput): Promise<string> {
  const checkAborted = (): void => {
    if (input.isAborted?.() === true || input.parentSignal?.aborted === true) {
      throw new DreamModelAbortedError('DREAM model call aborted on dispose or cancellation.')
    }
  }
  try {
    return await streamMemoryText({
      llm: input.llm,
      route: input.route,
      systemPrompt: 'You are a strictly read-only JSON memory consolidator. Output ONLY valid JSON. Never call tools.',
      prompt: input.prompt,
      noticeSummary: 'DREAM 跨会话记忆整理输入',
      timeoutMs: input.timeoutMs,
      ...(input.parentSignal !== undefined ? { parentSignal: input.parentSignal } : {}),
      checkAborted,
      configure: (controls, resolvedModel) => {
        const low = resolvedModel.reasoning?.efforts[0]?.id
        return {
          ...controls,
          ...(low !== undefined ? { reasoningEffort: low } : {}),
        }
      },
    })
  } catch (err: unknown) {
    if (err instanceof DreamModelAbortedError) throw err
    checkAborted()
    throw err
  }
}
