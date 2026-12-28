/**
 * Near-side contract tests for SDK-style named memory LLM seams (`consolidateSessionMemory`,
 * `planDreamConsolidation`). Injects a typed `MemoryLlmPort` directly — zero `ctx.provide` fakes.
 */
import { describe, expect, it, vi } from 'vitest'
import { ReasoningEffortId, type GenerateOptions, type LlmCallConfig, type LlmResolvedModelInfo, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { MEMORY_NOTICE_SOURCE_KIND } from 'cabinet-core'
import {
  consolidateSessionMemory,
  DreamModelAbortedError,
  planDreamConsolidation,
  type MemoryLlmPort,
} from '../../packages/dsh-smart-assistant/src/host/memory-llm-seams.ts'

function textChunk(text: string): StreamChunk {
  return { type: 'text-delta', index: 0, text }
}

function modelInfo(efforts: readonly string[]): LlmResolvedModelInfo {
  const base: LlmResolvedModelInfo = {
    provider: 'test-provider',
    id: 'test-model',
    name: 'Test Model',
  }
  if (efforts.length === 0) return base
  const branded = efforts.map(id => ReasoningEffortId(id))
  const last = branded[branded.length - 1]
  return {
    ...base,
    reasoning: {
      efforts: branded.map((id, idx) => ({ id, name: efforts[idx] ?? String(id) })),
      ...(last !== undefined ? { defaultEffort: last } : {}),
    },
  }
}

describe('memory LLM seams (near-side contract)', () => {
  it('consolidateSessionMemory sends route, strict system prompt, notice source, and concatenates text deltas', async () => {
    let seenConfig: LlmCallConfig | undefined
    let seenOptions: GenerateOptions | undefined

    const llm: MemoryLlmPort = {
      async prepareCall(config) {
        seenConfig = config
        return {
          config,
          async *stream(options) {
            seenOptions = options
            yield { type: 'reasoning-delta', index: 0, text: 'internal thought ignored' }
            yield textChunk('{"operations":[')
            yield textChunk(']}')
          },
        }
      },
    }

    const raw = await consolidateSessionMemory({
      llm,
      route: { provider: 'deepseek-official', model: 'deepseek-flash', maxTokens: 1024 },
      prompt: 'Transcript excerpt',
      timeoutMs: 5_000,
    })

    expect(raw).toBe('{"operations":[]}')
    expect(seenConfig).toEqual({
      provider: 'deepseek-official',
      model: 'deepseek-flash',
      maxTokens: 1024,
    })
    expect(seenOptions?.messages).toHaveLength(2)
    expect(seenOptions?.messages[0]?.role).toBe('system')
    expect(seenOptions?.messages[0]?.content).toEqual([
      { type: 'text', text: 'You are a strict JSON memory consolidator. Never call tools.' },
    ])
    const userMsg = seenOptions?.messages[1]
    expect(userMsg?.role).toBe('user')
    expect(userMsg?.source).toEqual({
      kind: MEMORY_NOTICE_SOURCE_KIND,
      form: 'notice',
      summary: '后台记忆巩固输入',
    })
  })

  it('consolidateSessionMemory aborts on timeout and surfaces the rejection', async () => {
    let aborted = false
    const llm: MemoryLlmPort = {
      async prepareCall(config, signal) {
        return {
          config,
          async *stream(options) {
            await new Promise<void>((_, reject) => {
              const s = options.signal ?? signal
              s?.addEventListener('abort', () => {
                aborted = true
                reject(new Error('timed out'))
              }, { once: true })
            })
            yield textChunk('unreachable')
          },
        }
      },
    }

    await expect(consolidateSessionMemory({
      llm,
      route: { provider: 'p', model: 'm', maxTokens: 512 },
      prompt: 'slow',
      timeoutMs: 25,
    })).rejects.toThrow('timed out')
    expect(aborted).toBe(true)
  })

  it('planDreamConsolidation picks lowest reasoning effort when supported and omits it otherwise', async () => {
    const configs: LlmCallConfig[] = []
    const makePort = (efforts: readonly string[]): MemoryLlmPort => ({
      async prepareCall(config, _signal, configure) {
        const baseControls = config.maxTokens !== undefined ? { maxTokens: config.maxTokens } : {}
        const nextConfig = configure !== undefined
          ? { ...configure(baseControls, modelInfo(efforts)), provider: config.provider, model: config.model }
          : config
        configs.push(nextConfig)
        return {
          config: nextConfig,
          async *stream() {
            yield textChunk('{"operations":[]}')
          },
        }
      },
    })

    const withEfforts = await planDreamConsolidation({
      llm: makePort(['low', 'medium', 'high']),
      route: { provider: 'p', model: 'm', maxTokens: 3072 },
      prompt: 'dream input',
      timeoutMs: 5_000,
    })
    const withoutEfforts = await planDreamConsolidation({
      llm: makePort([]),
      route: { provider: 'p', model: 'm', maxTokens: 3072 },
      prompt: 'dream input',
      timeoutMs: 5_000,
    })

    expect(withEfforts).toBe('{"operations":[]}')
    expect(withoutEfforts).toBe('{"operations":[]}')
    expect(configs[0]?.reasoningEffort).toBe('low')
    expect('reasoningEffort' in (configs[1] ?? {})).toBe(false)
  })

  it('planDreamConsolidation throws DreamModelAbortedError on parent abort and cleans up listener', async () => {
    const parent = new AbortController()
    const removeSpy = vi.spyOn(parent.signal, 'removeEventListener')

    const llm: MemoryLlmPort = {
      async prepareCall(config) {
        return {
          config,
          async *stream() {
            yield textChunk('partial')
            parent.abort()
            yield textChunk('should-stop')
          },
        }
      },
    }

    await expect(planDreamConsolidation({
      llm,
      route: { provider: 'p', model: 'm', maxTokens: 2048 },
      prompt: 'dream input',
      timeoutMs: 5_000,
      parentSignal: parent.signal,
    })).rejects.toBeInstanceOf(DreamModelAbortedError)
    expect(removeSpy).toHaveBeenCalledTimes(1)
  })

  it('planDreamConsolidation throws DreamModelAbortedError when isAborted flips true mid-stream', async () => {
    let abortedFlag = false
    const llm: MemoryLlmPort = {
      async prepareCall(config) {
        return {
          config,
          async *stream() {
            yield textChunk('first')
            abortedFlag = true
            yield textChunk('second')
          },
        }
      },
    }

    await expect(planDreamConsolidation({
      llm,
      route: { provider: 'p', model: 'm', maxTokens: 2048 },
      prompt: 'dream input',
      timeoutMs: 5_000,
      isAborted: () => abortedFlag,
    })).rejects.toBeInstanceOf(DreamModelAbortedError)
  })

  it('planDreamConsolidation rejects immediately on pre-aborted parentSignal without calling prepareCall', async () => {
    const parent = new AbortController()
    parent.abort()
    let called = false
    const llm: MemoryLlmPort = {
      async prepareCall(config) {
        called = true
        return { config, async *stream() { yield textChunk('unreachable') } }
      },
    }

    await expect(planDreamConsolidation({
      llm,
      route: { provider: 'p', model: 'm', maxTokens: 2048 },
      prompt: 'dream input',
      timeoutMs: 5_000,
      parentSignal: parent.signal,
    })).rejects.toBeInstanceOf(DreamModelAbortedError)
    expect(called).toBe(false)
  })

  it('planDreamConsolidation aborts on timeout and wraps prepareCall rejections when parent abort fires', async () => {
    let timedOut = false
    const slowLlm: MemoryLlmPort = {
      async prepareCall(config, signal) {
        return {
          config,
          async *stream(options) {
            await new Promise<void>((_, reject) => {
              const s = options.signal ?? signal
              s?.addEventListener('abort', () => {
                timedOut = true
                reject(new Error('dream timed out'))
              }, { once: true })
            })
            yield textChunk('unreachable')
          },
        }
      },
    }

    await expect(planDreamConsolidation({
      llm: slowLlm,
      route: { provider: 'p', model: 'm', maxTokens: 2048 },
      prompt: 'slow dream',
      timeoutMs: 25,
    })).rejects.toThrow('dream timed out')
    expect(timedOut).toBe(true)

    const parent = new AbortController()
    const abortInPrepare: MemoryLlmPort = {
      async prepareCall() {
        parent.abort()
        throw new Error('upstream cancelled')
      },
    }
    await expect(planDreamConsolidation({
      llm: abortInPrepare,
      route: { provider: 'p', model: 'm', maxTokens: 2048 },
      prompt: 'dream abort during prepare',
      timeoutMs: 5_000,
      parentSignal: parent.signal,
    })).rejects.toBeInstanceOf(DreamModelAbortedError)
  })
})
