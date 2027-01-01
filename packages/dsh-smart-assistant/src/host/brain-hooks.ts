/**
 * Host-level file-brain hooks (`installBrainHooks`):
 * - Declares v4 `MessageSourceMap` entries intersecting `& ContextFormed` (Gate 2).
 * - Registers `ctx.systemPrompt.section` with per-session frozen Hot Memory snapshot (B8 Prompt
 *   Cache preservation) and skips unbound subagents (`origin === 'subagent'`, B6).
 * - Injects Stage-2 circuit breaker checks, B8-safe incremental memory deltas, and one-shot turn
 *   guidance in `agent/pre-step`.
 * - Delegates `remember_preference`/`revise_memory` to `tools/memory-tools.ts` and idle/rotation
 *   consolidation to `BrainConsolidator`.
 *
 * @module dsh-smart-assistant/host/brain-hooks
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage, type ContextFormed } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm/types'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { DISPATCH_RESULT_SOURCE_KIND, MEMORY_NOTICE_SOURCE_KIND, resolvePrimarySeat } from '../core/roster/index.ts'
import { buildFrozenPromptSnapshot } from '../core/brain/index.ts'
import type { SeatSpec } from '../core/types.ts'
import { BrainConsolidator, type ConsolidationRunResult } from './brain-consolidation.ts'
import { cabinetLogger, recordCabinetTrace } from './observability.ts'
import type { CabinetHostService } from './service.ts'
import { bindMemoryTools } from './tools/memory-tools.ts'

export type { ConsolidationRunResult }

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    /** Budget or memory consolidation notice attached to a turn. */
    [MEMORY_NOTICE_SOURCE_KIND]: { readonly kind: typeof MEMORY_NOTICE_SOURCE_KIND } & ContextFormed
    /** Single-hop cross-seat consultation envelope delivered via `cabinet_ask`. */
    'cabinet-consult': {
      readonly kind: 'cabinet-consult'
      readonly dispatchId: string
      readonly fromSeatId: string
    } & ContextFormed
    /** Coalesced async dispatch completion or approval notice delivered back to the primary seat. */
    [DISPATCH_RESULT_SOURCE_KIND]: {
      readonly kind: typeof DISPATCH_RESULT_SOURCE_KIND
      readonly dispatchIds: readonly string[]
    } & ContextFormed
  }
}

/** Host-managed handle for long-term memory consolidation and brain-tool synchronization. */
export interface BrainHooksHandle {
  /** Explicitly consolidate a session's recent transcript before 6-step rotation archives it. */
  consolidateSessionNow: (agent: Agent, seat?: SeatSpec, timeoutMs?: number) => Promise<ConsolidationRunResult>
  /** Reconcile `remember_preference` tool and pre-step delta hook across live root agents. */
  syncBrainTools?: () => void
}

export function installBrainHooks(ctx: Context, host: CabinetHostService): BrainHooksHandle {
  const log = cabinetLogger(ctx, 'brain')
  const rememberDisposers = new Map<string, () => void>()
  const preStepDisposers = new Map<string, () => void>()
  let active = true
  const isActive = (): boolean => active && ctx.fiber.uid !== null
  const consolidator = new BrainConsolidator({ ctx, host, log, isActive })

  const bindPreStepDelta = (agent: Agent): void => {
    const sid = String(agent.id)
    if (preStepDisposers.has(sid)) return
    // BUG-444: allow V5 pre-bound specialist subagents (`cabinet_ask`) to receive subsequent B8 deltas,
    // while keeping anonymous/plain subagents out of delta injection.
    // Stage 2 Ring-2 circuit breaker still guards ALL live agents including unbound subagents (S2).
    const isSubagent = agent.session.header.origin === 'subagent'
    const allowDeltaInjection = !isSubagent || host.getSubagentSeatBinding(sid) !== undefined
    if (typeof agent.ctx.on !== 'function') return
    if (isSubagent && allowDeltaInjection) {
      // Seed baseline rev on first bind so Turn 1 never duplicates deltas already baked into the fresh frozen snapshot.
      host.initSessionMemoryRev(sid)
    }

    const dispose = agent.ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      if (decision.kind !== 'enter' || payload.signal.aborted) return decision
      // Skip empty step proposals (turn closes without opening a step) so one-shot intent isn't lost.
      if (decision.messages.length === 0 && (payload.step === 1 || payload.messages.length > 0)) return decision

      const breakerPre = host.circuitBreaker.evaluatePreStep(sid, payload.step, payload.turn)
      if (breakerPre.action === 'stage2-reject') {
        recordCabinetTrace(agent.session, 'plugin:cabinet/circuit-breaker', {
          stage: 'stage2_reject',
          code: breakerPre.code,
          step: breakerPre.step,
          reason: breakerPre.reason.slice(0, 200),
        }, { logger: log })
        log.warn(`circuit-breaker stage2_reject session=${sid} step=${breakerPre.step} code=${breakerPre.code}: ${breakerPre.reason}`)
        return { kind: 'reject' }
      }

      if (!allowDeltaInjection) return decision
      const extra: ReturnType<typeof createUserMessage>[] = []
      const seat = host.resolveEffectiveSeat(agent)
      const delta = host.consumeMemoryDeltaForSession(sid, seat.id)
      if (delta !== undefined) {
        recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
          op: 'delta_inject',
          rev: host.getMemoryRevision(),
          chars: delta.length,
        }, { logger: log })
        extra.push(createUserMessage({
          content: [{ type: 'text', text: delta }],
          source: {
            kind: MEMORY_NOTICE_SOURCE_KIND,
            form: 'notice',
            summary: '长期记忆更新同步',
          },
        }))
      }
      // BUG-392 / BUG-418: `agent/pre-step` fires BEFORE the loop commits `payload.messages` to
      // the session event log. Gate turn guidance strictly on `pendingHuman.length > 0` so Step 2+ and
      // background callbacks never steal one-shot `delegateSeatId`, key dedup by pending message id,
      // and roll back if the step aborts before committing `user/message`.
      const pendingHuman = payload.messages.filter(m => m.source.kind === 'user')
      if (pendingHuman.length > 0) {
        const msgIds = pendingHuman
          .map((m) => {
            const id = (m as { readonly id?: unknown }).id
            return typeof id === 'string' ? id : ''
          })
          .filter(Boolean)
        const derived = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
        const ownUserCount = derived.filter(m => m.role === 'user' && m.source.kind === 'user').length
        const turnKey = msgIds.length > 0
          ? `user-msg:${msgIds.join(',')}`
          : `user-turn:${String(ownUserCount + pendingHuman.length)}`
        const guidance = host.consumeTurnGuidance(sid, turnKey, {
          signal: payload.signal,
          isCommitted: () => {
            if (msgIds.length === 0) return false
            const current = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
            return current.some(m => m.role === 'user' && msgIds.includes(String(m.id)))
          },
        })
        if (guidance !== undefined) {
          extra.push(createUserMessage({
            content: [{ type: 'text', text: guidance }],
            source: {
              kind: MEMORY_NOTICE_SOURCE_KIND,
              form: 'notice',
              summary: '本轮思考深度与幕僚协作偏好',
            },
          }))
        }
      }
      if (extra.length === 0) return decision
      return { ...decision, messages: [...decision.messages, ...extra] }
    })
    preStepDisposers.set(sid, dispose)
  }

  const bindRememberTool = (agent: Agent): void => {
    const sid = String(agent.id)
    if (rememberDisposers.has(sid)) return
    if (agent.session.header.origin === 'subagent') return
    if (typeof agent.ctx.tools.register !== 'function') return
    const seat = host.resolveEffectiveSeat(agent)
    const primarySeat = resolvePrimarySeat(host.getManifest())
    if (seat.disabled === true || primarySeat === undefined || seat.id !== primarySeat.id) return
    rememberDisposers.set(sid, bindMemoryTools({ ctx, host, log, agent }))
  }

  const syncBrainTools = (): void => {
    const primaryId = resolvePrimarySeat(host.getManifest())?.id
    for (const agent of ctx.agents.list()) {
      const sid = String(agent.id)
      if (agent.session.header.origin === 'subagent') continue
      bindPreStepDelta(agent)
      const seat = host.resolveEffectiveSeat(agent)
      const shouldHave = primaryId !== undefined && seat.id === primaryId && seat.disabled !== true
      if (!shouldHave) {
        rememberDisposers.get(sid)?.()
        rememberDisposers.delete(sid)
      } else if (!rememberDisposers.has(sid)) {
        bindRememberTool(agent)
      }
    }
  }

  syncBrainTools()
  ctx.on('agent/created', ({ agent }) => {
    if (!isActive()) return
    bindPreStepDelta(agent)
    bindRememberTool(agent)
  })

  // 1. Prompt-cache-friendly frozen Hot Memory system prompt section (B6 + B8)
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'cabinet:brain',
    order: 150,
    interpolate: false,
    text: (assembleCtx) => {
      const agent = assembleCtx.agent
      if (agent === undefined) return ''
      const sid = String(agent.id)
      // B6: Generic model-spawned subagents skip advisor persona & long-term memory injection,
      // while V5 Host-bound specialist subagents (`cabinet_ask`) MUST receive their bound seat's
      // SOUL.md / MEMORY.md / USER.md so they act identically to that specialist seat.
      if (agent.session.header.origin === 'subagent' && host.getSubagentSeatBinding(sid) === undefined) {
        return ''
      }
      const seat = host.resolveEffectiveSeat(agent)
      const sessionRole = host.classifySessionRole(agent)
      const { lobbyTriageGuidance } = host.getPackOrganization()
      return host.getOrFreezeSnapshot(sid, seat.id, () =>
        buildFrozenPromptSnapshot({
          dataDir: host.dataDir,
          deskDir: host.deskDir,
          seat,
          sessionRole,
          peers: host.getManifest().seats,
          knowledgeCollections: host.resolveSeatKnowledge(seat, false),
          ...(lobbyTriageGuidance !== undefined ? { lobbyTriageGuidance } : {}),
        }),
      )
    },
  }), 'cabinet-host.systemPromptSection')

  // 1b. Refresh frozen Hot Memory snapshot cleanly when native compaction summarizes prior context
  const offCompaction = ctx.on('session/event', (session, event) => {
    const eventType: string = event.type
    if (!isActive() || eventType !== 'compaction/summary') return
    const sid = String(session.id)
    host.invalidateSessionPromptSnapshot(sid)
    recordCabinetTrace(session, 'plugin:cabinet/memory', {
      op: 'snapshot_refresh',
      rev: host.getMemoryRevision(),
      reason: 'compaction/summary',
    }, { defer: true, logger: log })
  })

  const consolidateSessionNow = (agent: Agent, explicitSeat?: SeatSpec, timeoutMs = 30_000): Promise<ConsolidationRunResult> =>
    consolidator.consolidateNow(agent, explicitSeat, timeoutMs)

  // Trigger #2: idle debounce timer after a turn settles (ONLY while plugin fiber is active)
  ctx.on('agent/status', ({ agent, status }) => {
    consolidator.scheduleOnStatus(agent, status)
  })

  // On agent disposal: ONLY cancel timers and release snapshot cache — NEVER initiate new LLM calls!
  ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    consolidator.clearSession(sid)
    rememberDisposers.delete(sid)
    preStepDisposers.delete(sid)
    host.clearSessionSnapshot(sid)
  })

  ctx.effect(() => () => {
    active = false
    offCompaction()
    consolidator.dispose()
    for (const dispose of rememberDisposers.values()) dispose()
    rememberDisposers.clear()
    for (const dispose of preStepDisposers.values()) dispose()
    preStepDisposers.clear()
  }, 'cabinet-host.brainTimers')

  return { consolidateSessionNow, syncBrainTools }
}
