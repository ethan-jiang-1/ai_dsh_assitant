/**
 * Per-seat reasoning effort (`maxTokens` / `reasoningEffort`) synchronization and native
 * `agentPresets.select` locking for bound seat and matter sessions (BUG-446/636/827/829).
 *
 * @module dsh-smart-assistant/host/seat-effort-controller
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { resolveEffectiveCapabilities } from '../core/roster/index.ts'
import type { SeatReasoningEffort } from '../core/types.ts'
import { getOptionalCtxService, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import { resolveSupportedEffortForModel } from './roster-shared.ts'
import type { CabinetHostService } from './service.ts'

/** Dependencies injected into {@link SeatEffortController}. */
export interface SeatEffortControllerDeps {
  readonly ctx: Context
  readonly log: SubsystemLogger
  readonly isPrimarySeatId: (seatId: string) => boolean
  readonly trackSeatAsync: (label: string, work: Promise<void>) => void
}

/**
 * Coordinates per-session `reasoningEffort`, `maxTokens` `agent/request` listeners, and
 * blank-session / native top-bar preset enforcement for `CabinetRosterService`.
 */
export class SeatEffortController {
  private readonly ctx: Context
  private readonly log: SubsystemLogger
  private readonly isPrimarySeatId: (seatId: string) => boolean
  private readonly trackSeatAsync: (label: string, work: Promise<void>) => void
  private readonly effortDisposers = new Map<string, () => void>()
  private readonly effortTraceKey = new Map<string, string>()

  constructor(deps: SeatEffortControllerDeps) {
    this.ctx = deps.ctx
    this.log = deps.log
    this.isPrimarySeatId = deps.isPrimarySeatId
    this.trackSeatAsync = deps.trackSeatAsync
  }

  private resolveEffortProfileTarget(agent: Agent): {
    readonly seat: ReturnType<CabinetHostService['resolveEffectiveSeat']>
    readonly caps: ReturnType<typeof resolveEffectiveCapabilities>
    readonly isPrimary: boolean
  } | undefined {
    const seat = this.ctx.cabinetHost.resolveEffectiveSeat(agent)
    if (seat.disabled === true) return undefined
    const caps = resolveEffectiveCapabilities(seat)
    const isPrimary = this.isPrimarySeatId(seat.id)
    const hasProfileOverride = caps.reasoningEffort !== 'inherit' || caps.maxTokens !== undefined
    if (!isPrimary && !hasProfileOverride) return undefined
    return { seat, caps, isPrimary }
  }

  /**
   * Synchronize a live agent's reasoning effort with turn intent, explicit user choice, or seat profile.
   * @param agent - Target live agent instance.
   */
  async syncAgentEffort(agent: Agent): Promise<void> {
    const sid = String(agent.id)
    if (agent.session.header.origin === 'subagent') return
    if (typeof agent.model.current !== 'function' || typeof agent.model.select !== 'function') return

    const target = this.resolveEffortProfileTarget(agent)
    if (target === undefined) return
    const { seat, caps, isPrimary } = target

    const current = agent.model.current()
    if (current === undefined) return
    const initialEffort = current.reasoningEffort
    const fromEffort = initialEffort !== undefined ? String(initialEffort) : undefined
    const recordOnce = (applied: boolean, toEffort: string | undefined, reason: string, fromOverride?: string): void => {
      const effectiveFrom = fromOverride ?? fromEffort
      const key = `${String(applied)}:${toEffort ?? ''}:${reason}`
      if (this.effortTraceKey.get(sid) === key) return
      this.effortTraceKey.set(sid, key)
      recordCabinetTrace(agent.session, 'plugin:cabinet/effort-override', {
        applied,
        seatId: seat.id,
        ...(effectiveFrom !== undefined ? { from: effectiveFrom } : {}),
        ...(toEffort !== undefined ? { to: toEffort } : {}),
        reason,
      }, { logger: this.log })
    }
    const applyDesiredEffort = async (
      desired: Exclude<SeatReasoningEffort, 'inherit'>,
      baseReason: string,
      isStillValid: () => boolean,
    ): Promise<void> => {
      const resolvedEffort = await resolveSupportedEffortForModel(
        this.ctx,
        current.provider,
        current.model,
        desired,
        this.log,
      )
      const latest = agent.model.current()
      // Abort if the model route, effort (e.g. manual max/off), or driving intent changed mid-await.
      if (
        latest === undefined
        || latest.provider !== current.provider
        || latest.model !== current.model
        || latest.reasoningEffort !== initialEffort
        || !isStillValid()
      ) {
        return
      }
      const latestFrom = latest.reasoningEffort !== undefined ? String(latest.reasoningEffort) : undefined
      if (resolvedEffort === undefined) {
        recordOnce(false, latestFrom, 'model_effort_unsupported', latestFrom)
        return
      }
      const reason = resolvedEffort === desired ? baseReason : `${baseReason}_fallback_${resolvedEffort}`
      const needsApply = latest.reasoningEffort !== ReasoningEffortId(resolvedEffort)
      recordOnce(needsApply, resolvedEffort, reason, latestFrom)
      if (needsApply) agent.model.select({ ...latest, reasoningEffort: ReasoningEffortId(resolvedEffort) })
    }
    if (current.reasoningEffort === ReasoningEffortId('off')) {
      recordOnce(false, fromEffort, 'model_off')
      return
    }
    const turnIntent = this.ctx.cabinetHost.getTurnIntent(sid)
    if (turnIntent.depthMode === 'deep') {
      const isAlreadyDeep = current.reasoningEffort === ReasoningEffortId('high') || current.reasoningEffort === ReasoningEffortId('max')
      if (isAlreadyDeep) {
        recordOnce(false, fromEffort ?? 'high', 'user_deep_mode')
        return
      }
      await applyDesiredEffort(
        'high',
        'user_deep_mode',
        () => this.ctx.cabinetHost.getTurnIntent(sid).depthMode === 'deep',
      )
      return
    }
    if (turnIntent.explicitDepth === true) {
      await applyDesiredEffort(
        'low',
        'user_quick_mode',
        () => {
          const ti = this.ctx.cabinetHost.getTurnIntent(sid)
          return ti.depthMode !== 'deep' && ti.explicitDepth === true
        },
      )
      return
    }
    const own = await agent.session.readEvents(agent.session.inheritedEventCount)
    // BUG-446: distinguish our own host-applied `model/selection` (immediately preceded by a matching
    // `plugin:cabinet/effort-override(applied: true, to)` trace) from genuine explicit user selection.
    let hasExplicitUserChoice = false
    let pendingHostAppliedTo: string | undefined
    for (const ev of own) {
      const rec = ev as {
        readonly type?: string
        readonly data?: {
          readonly reasoningEffort?: unknown
          readonly applied?: unknown
          readonly to?: unknown
        }
      }
      if (rec.type === 'plugin:cabinet/effort-override') {
        if (rec.data?.applied === true && typeof rec.data.to === 'string') {
          pendingHostAppliedTo = rec.data.to
        }
        continue
      }
      if (rec.type === 'model/selection' && typeof rec.data?.reasoningEffort === 'string' && rec.data.reasoningEffort.length > 0) {
        if (pendingHostAppliedTo !== undefined && rec.data.reasoningEffort === pendingHostAppliedTo) {
          pendingHostAppliedTo = undefined
        } else {
          hasExplicitUserChoice = true
        }
      }
    }
    if (hasExplicitUserChoice) {
      recordOnce(false, fromEffort, 'explicit_user_choice')
      return
    }
    if (caps.reasoningEffort === 'inherit') return
    const targetEffort = caps.reasoningEffort
    const baseReason = isPrimary && targetEffort === 'low' ? 'primary_default_low' : `seat_profile_${targetEffort}`
    await applyDesiredEffort(
      targetEffort,
      baseReason,
      () => {
        const ti = this.ctx.cabinetHost.getTurnIntent(sid)
        if (ti.depthMode === 'deep' || ti.explicitDepth === true) return false
        const curTarget = this.resolveEffortProfileTarget(agent)
        return curTarget !== undefined && curTarget.caps.reasoningEffort === targetEffort
      },
    )
  }

  /**
   * Bind the `maxTokens` `agent/request` listener and optionally trigger an immediate effort sync.
   * @param agent - Target live agent instance.
   * @param syncNow - When `true`, schedules `syncAgentEffort(agent)`.
   */
  bindPrimaryEffort(agent: Agent, syncNow = true): void {
    const sid = String(agent.id)
    if (this.effortDisposers.has(sid)) return
    if (agent.session.header.origin === 'subagent') return

    const target = this.resolveEffortProfileTarget(agent)
    if (target === undefined) return
    const { caps } = target

    if (syncNow) this.trackSeatAsync('syncAgentEffort', this.syncAgentEffort(agent))

    const maxTokens = caps.maxTokens
    if (maxTokens === undefined || typeof agent.ctx.on !== 'function') return
    const dispose = agent.ctx.on('agent/request', async (_payload, next) => {
      const cfg = await next()
      return cfg.maxTokens === undefined ? { ...cfg, maxTokens } : cfg
    }, { prepend: true })
    this.effortDisposers.set(sid, dispose)
  }

  /**
   * Reconcile effort/`maxTokens` listener bindings for one live root agent (BUG-829).
   * @param agent - Target live agent instance.
   */
  reconcileAgent(agent: Agent): void {
    const sid = String(agent.id)
    if (this.resolveEffortProfileTarget(agent) !== undefined) {
      this.bindPrimaryEffort(agent)
    } else {
      this.effortDisposers.get(sid)?.()
      this.effortDisposers.delete(sid)
    }
  }

  /**
   * Re-bind and synchronize a bound seat's live session reasoning effort & `maxTokens` (BUG-446/827).
   * @param seatId - Seat identifier.
   */
  async syncSeatEffort(seatId: string): Promise<void> {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId === undefined || seat.disabled === true) return
    const live = this.ctx.agents.list().find(a => String(a.id) === seat.currentSessionId)
    if (live === undefined) return
    // BUG-827: a capability change that lands on a blank session must reach the already-bound
    // `agent/request` listener too — re-bind it so its closure observes the new `maxTokens`.
    const sid = String(live.id)
    this.effortDisposers.get(sid)?.()
    this.effortDisposers.delete(sid)
    this.bindPrimaryEffort(live, false)
    await this.syncAgentEffort(live)
  }

  /**
   * Restore a blank bound seat session back onto its declared preset when drifted.
   * @param agent - Target live agent instance.
   * @param observedPreset - Optional preset name observed directly from `agent-preset/selected`.
   */
  async enforceSeatPreset(agent: Agent, observedPreset?: string): Promise<void> {
    if (agent.session.header.origin === 'subagent') return
    const sid = String(agent.id)
    const seat = this.ctx.cabinetHost.getManifest().seats.find(s => s.currentSessionId === sid)
    if (seat === undefined || seat.disabled === true) return
    const own = await agent.session.readEvents(agent.session.inheritedEventCount)
    if (own.some(e => (e as { type?: string }).type === 'turn/start')) return
    let loggedPreset: string | undefined
    for (const ev of own) {
      const rec = ev as { type?: string; data?: { agentPreset?: unknown } }
      if (rec.type === 'agent-preset/selected' && typeof rec.data?.agentPreset === 'string') loggedPreset = rec.data.agentPreset
    }
    const ap = getOptionalCtxService(this.ctx, 'agentPresets') as {
      presetForSession?: (s: unknown) => string | null
      select?: (a: Agent, p: string) => Promise<string>
    } | undefined
    const projPreset = typeof ap?.presetForSession === 'function' ? ap.presetForSession(agent.session) : null
    const current = observedPreset ?? loggedPreset ?? (typeof projPreset === 'string' ? projPreset : undefined) ?? agent.session.header.agentPreset
    if (typeof current !== 'string' || current === seat.preset) return
    if (typeof ap?.select === 'function') {
      void ap.select(agent, seat.preset).catch((err: unknown) => {
        this.log.warn(`failed to restore seat preset (${seat.id} -> ${seat.preset}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  }

  /**
   * Install the BUG-636 guard blocking direct native top-bar preset switches on bound seat/matter
   * sessions while keeping `AgentPresetRegistry.prototype.select` intact for Typert Gateway reflection.
   */
  installPresetSelectGuard(): void {
    this.ctx.inject(['agentPresets'], (apCtx) => {
      apCtx.effect(() => {
        interface AgentPresetSelectLike {
          select?: (agent: Agent, agentPreset: string) => Promise<string>
        }
        interface CordisProxyLike extends AgentPresetSelectLike {
          readonly [key: symbol]: AgentPresetSelectLike | undefined
        }
        const cordisOrigSym = Symbol.for('cordis.original')
        const ap = getOptionalCtxService(apCtx, 'agentPresets') as CordisProxyLike | undefined
        if (ap === undefined || typeof ap.select !== 'function') return () => {}
        const target = ap[cordisOrigSym] ?? ap
        const prevOwnDesc = Object.getOwnPropertyDescriptor(target, 'select')
        const origSelect = target.select
        if (typeof origSelect !== 'function') return () => {}
        const baseSelect = origSelect
        const host = this.ctx.cabinetHost
        const log = this.log
        async function guardedSelect(this: unknown, agent: Agent, agentPreset: string): Promise<string> {
          const role = host.classifySessionRole(agent)
          if (role !== 'ephemeral') {
            const effectiveSeat = host.resolveEffectiveSeat(agent)
            if (agentPreset !== effectiveSeat.preset) {
              log.warn(`blocked native preset switch on ${role} seat=${effectiveSeat.id} (${effectiveSeat.preset} -> ${agentPreset})`)
              throw new Error(
                `席位「${effectiveSeat.displayName}」已锁定为 ${effectiveSeat.preset}，不能通过顶栏原生选择器切换为 ${agentPreset}；如需调整能力档位，请前往「幕僚管理」编辑该席位。`,
              )
            }
          }
          const receiver = this !== undefined && this !== globalThis ? this : target
          return baseSelect.call(receiver, agent, agentPreset)
        }
        Object.defineProperty(target, 'select', {
          value: guardedSelect,
          configurable: true,
          writable: true,
        })
        return () => {
          if (target.select !== guardedSelect) return
          if (prevOwnDesc !== undefined) {
            Object.defineProperty(target, 'select', prevOwnDesc)
          } else {
            Reflect.deleteProperty(target, 'select')
          }
        }
      }, 'cabinet-roster.agentPresetSelectGuard')
    })
  }

  /**
   * Release tracked disposer and trace state for a disposed agent session.
   * @param sessionId - Disposed session identifier.
   */
  onSessionDisposed(sessionId: string): void {
    this.effortDisposers.delete(sessionId)
    this.effortTraceKey.delete(sessionId)
  }

  /** Dispose all registered `agent/request` listeners and clear trace state. */
  dispose(): void {
    for (const dispose of this.effortDisposers.values()) dispose()
    this.effortDisposers.clear()
    this.effortTraceKey.clear()
  }
}
