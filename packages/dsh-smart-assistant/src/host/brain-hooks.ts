/**
 * Host-level file-brain hooks (`installBrainHooks`):
 * - Declares v4 `MessageSourceMap` entries intersecting `& ContextFormed` (Gate 2).
 * - Registers `ctx.systemPrompt.section` with per-session frozen Hot Memory snapshot (B8 Prompt
 *   Cache preservation) and skips subagents (`origin === 'subagent'`, B6).
 * - Schedules anti-poisoning tool-less background memory consolidation ONLY during active lifecycle
 *   hooks (P2-1 / B7):
 *     1. Explicit call before 6-step rotation archives an old session (`consolidateSessionNow`);
 *     2. Idle debounce timer after `agent/status` → `'idle'` (guarded by active fiber check);
 *     3. Evening schedule wrap-up hook.
 *   On `agent/disposed`, cancels pending timers and ONLY lets `ctx.effect` drain already in-flight
 *   disk writes — NEVER starts new LLM network requests during teardown.
 *
 * @module dsh-smart-assistant/host/brain-hooks
 */
import { existsSync, mkdirSync, readFileSync, appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createSystemMessage, createUserMessage, type ContextFormed } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-system-prompt'
import {
  appendIfcAuditEntry,
  atomicWriteFile,
  buildFrozenPromptSnapshot,
  buildReflectionPrompt,
  enqueueConflict,
  loadConflicts,
  parseAndApplyConsolidation,
  saveConflicts,
  type SeatSpec,
} from 'cabinet-core'
import type { CabinetHostService } from './service.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** Budget or memory consolidation notice attached to a turn. */
    'cabinet-memory-notice': { readonly kind: 'cabinet-memory-notice' } & ContextFormed
    /** Single-hop cross-seat consultation envelope delivered via `cabinet_ask`. */
    'cabinet-consult': {
      readonly kind: 'cabinet-consult'
      readonly dispatchId: string
      readonly fromSeatId: string
    } & ContextFormed
    /** Coalesced async dispatch completion or approval notice delivered back to the primary seat. */
    'cabinet-dispatch-result': {
      readonly kind: 'cabinet-dispatch-result'
      readonly dispatchIds: readonly string[]
    } & ContextFormed
  }
}

export interface BrainHooksHandle {
  /** Explicitly consolidate a session's recent transcript before 6-step rotation archives it. */
  consolidateSessionNow: (agent: Agent, seat?: SeatSpec, timeoutMs?: number) => Promise<void>
}

const IDLE_DEBOUNCE_MS = 45_000
const MIN_EVENTS_FOR_REFLECTION = 4

function extractTranscriptExcerpt(agent: Agent): string {
  const session = agent.session
  if (session === undefined) return ''
  // Read surface events via official public `ownEvents()` (never raw disk JSONL)
  const own = typeof session.ownEvents === 'function' ? session.ownEvents() : []
  const lines: string[] = []
  for (const ev of own.slice(-40)) {
    if (ev.type === 'user/message') {
      const text = ev.data.content
        .map(b => (b.type === 'text' ? b.text : `[${b.type}]`))
        .join(' ')
        .trim()
      if (text !== '') lines.push(`USER: ${text.slice(0, 600)}`)
    } else if (ev.type === 'assistant/message') {
      const text = ev.data.message.content
        .map(b => (b.type === 'text' ? b.text : `[${b.type}]`))
        .join(' ')
        .trim()
      if (text !== '') lines.push(`ADVISOR: ${text.slice(0, 600)}`)
    }
  }
  return lines.join('\n')
}

function readSafeUtf8(path: string): string {
  if (!existsSync(path)) return ''
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

export function installBrainHooks(ctx: Context, host: CabinetHostService): BrainHooksHandle {
  const idleTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const lastReflectedCount = new Map<string, number>()
  let active = true
  const isActive = (): boolean => active && ctx.fiber.uid !== null

  const clearIdleTimer = (sessionId: string): void => {
    const timer = idleTimers.get(sessionId)
    if (timer !== undefined) {
      clearTimeout(timer)
      idleTimers.delete(sessionId)
    }
  }

  // 1. Prompt-cache-friendly frozen Hot Memory system prompt section (B6 + B8)
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'cabinet:brain',
    order: 150,
    interpolate: false,
    text: (assembleCtx) => {
      const agent = assembleCtx.agent
      if (agent === undefined) return ''
      // B6: Subagents skip advisor persona & long-term memory injection
      if (agent.session?.header?.origin === 'subagent') return ''
      const sid = String(agent.id)
      const seat = host.resolveEffectiveSeat(agent)
      return host.getOrFreezeSnapshot(sid, () =>
        buildFrozenPromptSnapshot({
          dataDir: host.dataDir,
          deskDir: host.deskDir,
          seat,
        }),
      )
    },
  }), 'cabinet-host.systemPromptSection')

  // 2. Active-state-only tool-less memory consolidation (P2-1 + B6 + B7 + B10)
  const consolidateSessionNow = async (agent: Agent, explicitSeat?: SeatSpec, timeoutMs = 30_000): Promise<void> => {
    // Hard gate: never initiate new LLM calls if fiber is unloading or disposed!
    if (!isActive()) return
    if (agent.session?.header?.origin === 'subagent') return

    const llm = ctx.get('llm')
    const provider = agent.options?.provider
    const model = agent.options?.model
    if (llm === undefined || provider === undefined || model === undefined) return

    const sid = String(agent.id)
    const transcript = extractTranscriptExcerpt(agent)
    if (transcript.trim() === '') return

    const seat = explicitSeat ?? host.resolveEffectiveSeat(agent)
    const memoryRel = `advisors/${seat.id}/MEMORY.md`
    const memoryPath = join(host.dataDir, memoryRel)
    const userPath = join(host.dataDir, 'USER.md')
    const currentMemory = readSafeUtf8(memoryPath)
    const currentUser = readSafeUtf8(userPath)
    const taint = host.taint.effective(sid, host.parentChainOf(sid))

    const prompt = buildReflectionPrompt({
      seatDisplayName: seat.displayName,
      currentMemory,
      currentUser,
      transcriptExcerpt: transcript,
      untrustedInput: taint.untrustedInput,
    })

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let rawOutput = ''
    try {
      const prepared = await llm.prepareCall({ provider, model, maxTokens: 1024 }, controller.signal)
      const stream = prepared.stream({
        ...prepared.config,
        signal: controller.signal,
        messages: [
          createSystemMessage('You are a strict JSON memory consolidator. Never call tools.'),
          createUserMessage({
            content: [{ type: 'text', text: prompt }],
            source: { kind: 'cabinet-memory-notice', form: 'notice', summary: 'Background consolidation input' },
          }),
        ],
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta') rawOutput += chunk.text
      }
    } catch (err) {
      ctx.logger.warn(
        `cabinet-host: background memory consolidation failed (seat=${seat.id}, session=${sid}): ${err instanceof Error ? err.message : String(err)}`,
      )
      return
    } finally {
      clearTimeout(timer)
    }

    if (rawOutput.trim() === '') return

    const applied = parseAndApplyConsolidation({
      rawOutput,
      currentMemory,
      untrustedInput: taint.untrustedInput,
      targetFile: memoryRel,
      sessionId: sid,
    })

    // Persist local disk changes inside tracked write promise (so shutdown drains safely)
    const persistWork = (async () => {
      if (applied.appliedCount > 0 && applied.nextMemory !== currentMemory) {
        mkdirSync(dirname(memoryPath), { recursive: true })
        await atomicWriteFile(memoryPath, applied.nextMemory)
      }
      if (applied.newConflicts.length > 0) {
        const loaded = loadConflicts(host.dataDir)
        let queue = loaded.kind === 'ok' ? loaded.value : []
        for (const c of applied.newConflicts) {
          queue = enqueueConflict(queue, c)
          appendIfcAuditEntry(host.dataDir, {
            timestamp: new Date().toISOString(),
            kind: 'memory-conflict',
            seatId: seat.id,
            sessionId: sid,
            toolName: 'memory_consolidate',
            outcome: 'frozen',
            detail: `Frozen conflict on ${c.targetFile}: "${c.existingClaim.slice(0, 80)}" vs "${c.proposedClaim.slice(0, 80)}"`,
          })
        }
        saveConflicts(host.dataDir, queue)
      }
      if (applied.pendingDrafts.length > 0) {
        const draftPath = join(host.dataDir, 'advisors', seat.id, 'pending-drafts.md')
        mkdirSync(dirname(draftPath), { recursive: true })
        const lines = applied.pendingDrafts.map(d =>
          `- [${new Date().toISOString()}] (${d.op}, importance<=${d.importance}, untrusted-quarantine) ${d.text}`,
        )
        appendFileSync(draftPath, `${lines.join('\n')}\n`, 'utf8')
      }
    })()
    host.trackDiskWrite(persistWork)
    await persistWork
  }

  // Trigger #2: idle debounce timer after a turn settles (ONLY while plugin fiber is active)
  ctx.on('agent/status', ({ agent, status }) => {
    const sid = String(agent.id)
    clearIdleTimer(sid)
    if (status !== 'idle') return
    if (!isActive()) return
    if (agent.session?.header?.origin === 'subagent') return

    const evCount = typeof agent.session?.ownEvents === 'function' ? agent.session.ownEvents().length : 0
    const prevCount = lastReflectedCount.get(sid) ?? 0
    if (evCount - prevCount < MIN_EVENTS_FOR_REFLECTION) return

    const timer = setTimeout(() => {
      idleTimers.delete(sid)
      if (!isActive()) return
      if (agent.status !== 'idle') return
      lastReflectedCount.set(sid, evCount)
      void consolidateSessionNow(agent)
    }, IDLE_DEBOUNCE_MS)
    if (typeof timer.unref === 'function') timer.unref()
    idleTimers.set(sid, timer)
  })

  // On agent disposal: ONLY cancel timers and release snapshot cache — NEVER initiate new LLM calls!
  ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    clearIdleTimer(sid)
    host.clearSessionSnapshot(sid)
  })

  ctx.effect(() => () => {
    active = false
    for (const timer of idleTimers.values()) clearTimeout(timer)
    idleTimers.clear()
  }, 'cabinet-host.brainTimers')

  return { consolidateSessionNow }
}
