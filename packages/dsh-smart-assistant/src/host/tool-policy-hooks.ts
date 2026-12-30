/**
 * Sentinel MCP 4-Surface Containment & Native Downward Pruning (`installToolPolicyHooks`):
 *   1. Visible tool surface: `agent.ctx.tools.restrict({ allow })` (fail-closed whitelist over
 *      inherited global ∪ preset tools, preventing newly connected unknown `mcp__*` servers from
 *      leaking even for a single step) + reentrancy-guarded `tools/change` reconciliation.
 *   2. Prompt instruction surface: filters disallowed `tool:<name>` and `mcp:<server>` sections, and
 *      filters/rewrites (or drops when empty) `mcp-resource-servers` on `system-prompt/assemble`.
 *   3. Sync hard guard & pre-execute approval/taint surfaces live in `guard.ts` + `ifc-hooks.ts`.
 *   4. HMR-safe disposal: every `restrict()` disposer, prompt hook, and event listener unwinds inside `ctx.effect`.
 *
 * @module dsh-smart-assistant/host/tool-policy-hooks
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { isCabinetPreset, resolveEffectiveCapabilities, restrictableNativeToolsForPreset } from '../core/roster/index.ts'
import { HOST_OWN_TOOLS, TOOL_CATALOG } from '../core/ifc/index.ts'
import type { CabinetPresetId, SeatSpec } from '../core/types.ts'
import { cabinetLogger, getOptionalCtxService, onAgentPresetSelected } from './observability.ts'
import type { CabinetHostService } from './service.ts'

interface AgentPresetLease extends AsyncDisposable {
  readonly key: Parameters<Context['tools']['getAll']>[0]
}

interface AgentPresetsLike {
  composedPreset?: (c: Context) => string | undefined
  acquireScope?: (id?: string) => Promise<AgentPresetLease>
}

const RESOURCE_SERVER_LIST_TAIL_RE = /(: )(\[[^\]]*\])(\.?\s*)$/u

/**
 * Filter server names inside DSH `@deepseek-ai/dsh-mcp-resources` `mcp-resource-servers` section text.
 * Returns `undefined` when zero servers remain so the caller drops the section cleanly.
 * @param rawText - Original `mcp-resource-servers` section text.
 * @param isAllowed - Predicate deciding whether a server ID is permitted for the active seat.
 * @returns Rewritten section text with only allowed servers, or `undefined` to drop the section.
 */
export function filterMcpResourceServersSectionText(
  rawText: string,
  isAllowed: (server: string) => boolean,
): string | undefined {
  if (rawText.trim() === '') return undefined
  const match = RESOURCE_SERVER_LIST_TAIL_RE.exec(rawText)
  if (match?.[2] === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(match[2])
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed)) return undefined
  const filtered = parsed.filter((item): item is string => typeof item === 'string' && isAllowed(item))
  if (filtered.length === 0) return undefined
  const prefix = rawText.slice(0, match.index)
  const sep = match[1] ?? ': '
  const tail = match[3] ?? ''
  return `${prefix}${sep}${JSON.stringify(filtered)}${tail}`
}

function parseUnknownRestrictedToolNames(error: unknown): Set<string> {
  const msg = error instanceof Error ? error.message : String(error)
  // DSH 0.3.0 renamed the restrictable group from "global" to "inherited" (`tools.restrict() names
  // unknown inherited tool(s) "…"; known inherited tools: …`); keep accepting the 0.2.2 wording too.
  const beforeSemi = msg.split('; known ')[0] ?? msg
  if (!/tools\.restrict\(\) names unknown (?:global|inherited) tools?\b/u.test(beforeSemi)) return new Set()
  const names = new Set<string>()
  for (const m of beforeSemi.matchAll(/"([^"]+)"/gu)) {
    if (m[1] !== undefined && m[1] !== '') names.add(m[1])
  }
  return names
}

/**
 * Install reactive tool-restriction and prompt-section containment across live and future agents.
 * @param ctx - Cordis plugin context owning lifetime disposal.
 * @param host - Initialized {@link CabinetHostService}.
 */
export function installToolPolicyHooks(ctx: Context, host: CabinetHostService): void {
  const log = cabinetLogger(ctx, 'policy')
  const presetToolsByPreset = new Map<CabinetPresetId, Set<string>>()
  const rejectedFallbackByPreset = new Map<CabinetPresetId, Set<string>>()
  const acquiredPresets = new Set<CabinetPresetId>()
  const refreshingPresets = new Set<CabinetPresetId>()
  const lastPresetBySid = new Map<string, CabinetPresetId>()
  const restrictDisposers = new Map<string, () => void>()
  const promptDisposers = new Map<string, () => void>()
  const lastSignatures = new Map<string, string>()
  const reconcilingAgents = new Set<string>()
  let selfEmittingDepth = 0
  let active = true
  const isActive = (): boolean => active && ctx.fiber.uid !== null

  const currentGlobalToolNames = (): Set<string> => {
    const names = new Set<string>()
    if (typeof ctx.tools.getAll === 'function') {
      for (const s of ctx.tools.getAll()) {
        if (s.name !== 'run_code' && !HOST_OWN_TOOLS.has(s.name)) {
          names.add(s.name)
        }
      }
    }
    return names
  }

  const resolveLivePreset = (agent: Agent, seat: SeatSpec): CabinetPresetId => {
    const ap = getOptionalCtxService(ctx, 'agentPresets') as AgentPresetsLike | undefined
    const composed = typeof ap?.composedPreset === 'function' ? ap.composedPreset(agent.ctx) : undefined
    return isCabinetPreset(composed) ? composed : seat.preset
  }

  const refreshPresetTools = (preset: CabinetPresetId): void => {
    const ap = getOptionalCtxService(ctx, 'agentPresets') as AgentPresetsLike | undefined
    const acquireScope = ap?.acquireScope
    if (typeof acquireScope !== 'function' || acquiredPresets.has(preset) || refreshingPresets.has(preset)) {
      return
    }
    refreshingPresets.add(preset)
    void (async () => {
      try {
        const lease = await acquireScope(preset)
        try {
          if (!isActive() || typeof ctx.tools.getAll !== 'function') return
          const globalsNow = currentGlobalToolNames()
          const scoped = new Set<string>()
          for (const s of ctx.tools.getAll(lease.key)) {
            if (s.name !== 'run_code' && !HOST_OWN_TOOLS.has(s.name) && !globalsNow.has(s.name)) {
              scoped.add(s.name)
            }
          }
          presetToolsByPreset.set(preset, scoped)
          rejectedFallbackByPreset.delete(preset)
          acquiredPresets.add(preset)
        } finally {
          await lease[Symbol.asyncDispose]()
        }
        if (isActive()) reconcileAll()
      } catch {
        // Minimal test harnesses without live preset registry scopes use static fallback
      } finally {
        refreshingPresets.delete(preset)
      }
    })()
  }

  const ensurePromptGuard = (agent: Agent, sid: string): void => {
    if (promptDisposers.has(sid) || typeof agent.ctx.on !== 'function') return
    const dispose = agent.ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
      const resolved = await next()
      if (!isActive()) return resolved
      const seat = host.resolveEffectiveSeat(agent)
      const caps = resolveEffectiveCapabilities(seat)
      const deniedNative = new Set(caps.denyNativeTools.filter(n => n !== 'run_code'))
      const nextSections: Array<(typeof resolved.sections)[number]> = []
      for (const sec of resolved.sections) {
        if (sec.name.startsWith('tool:')) {
          const targetTool = sec.name.slice('tool:'.length)
          if (deniedNative.has(targetTool)) continue
          // BUG-745 follow-up: some prompt sections are named by TOOL GROUP (`tool:schedule`),
          // not by a single tool name. Allow the group when any catalog tool in it is allowed.
          const groupAllowed = TOOL_CATALOG.some(e =>
            e.name.startsWith(`${targetTool}_`)
            && !deniedNative.has(e.name)
            && host.isToolAllowedInSeatSurface(seat, e.name))
          if (!HOST_OWN_TOOLS.has(targetTool) && !host.isToolAllowedInSeatSurface(seat, targetTool) && !groupAllowed) {
            continue
          }
          nextSections.push(sec)
          continue
        }
        if (sec.name.startsWith('mcp:')) {
          const server = sec.name.slice('mcp:'.length)
          if (!host.isMcpServerVisibleToSeat(seat, server)) continue
          nextSections.push(sec)
          continue
        }
        if (sec.name === 'mcp-resource-servers') {
          const rewritten = filterMcpResourceServersSectionText(
            sec.text,
            server => host.isMcpResourceServerAllowed(seat, server),
          )
          if (rewritten === undefined) continue
          nextSections.push({ ...sec, text: rewritten })
          continue
        }
        nextSections.push(sec)
      }
      return { ...resolved, sections: nextSections }
    })
    promptDisposers.set(sid, dispose)
  }

  const computeAllowedInherited = (
    seat: SeatSpec,
    livePreset: CabinetPresetId,
    presetTools: ReadonlySet<string>,
    includeTierFallback: boolean,
  ): string[] => {
    const liveGlobals = currentGlobalToolNames()
    const rejected = rejectedFallbackByPreset.get(livePreset)
    const candidates = new Set<string>([...liveGlobals, ...presetTools])
    if (includeTierFallback) {
      for (const tierTool of restrictableNativeToolsForPreset(livePreset)) {
        if (!rejected?.has(tierTool)) candidates.add(tierTool)
      }
    }
    const caps = resolveEffectiveCapabilities(seat)
    const denyNative = new Set(caps.denyNativeTools.filter(n => n !== 'run_code'))

    const allowed: string[] = []
    for (const name of candidates) {
      if (name === 'run_code' || HOST_OWN_TOOLS.has(name)) continue
      if (denyNative.has(name)) continue
      if (host.isToolAllowedInSeatSurface(seat, name)) {
        allowed.push(name)
      }
    }
    allowed.sort()
    return allowed
  }

  const reconcileAgent = (agent: Agent): void => {
    if (!isActive()) return
    const sid = String(agent.id)
    if (reconcilingAgents.has(sid)) return

    const seat = host.resolveEffectiveSeat(agent)
    const livePreset = resolveLivePreset(agent, seat)
    const prevPreset = lastPresetBySid.get(sid)
    let presetTools = presetToolsByPreset.get(livePreset)
    if (presetTools === undefined) {
      presetTools = new Set<string>()
      presetToolsByPreset.set(livePreset, presetTools)
    }

    if (!restrictDisposers.has(sid) && typeof agent.ctx.tools.getAll === 'function') {
      const globalsNow = currentGlobalToolNames()
      for (const s of agent.ctx.tools.getAll(agent)) {
        if (s.name !== 'run_code' && !HOST_OWN_TOOLS.has(s.name) && !globalsNow.has(s.name)) {
          presetTools.add(s.name)
        }
      }
    }

    refreshPresetTools(livePreset)
    ensurePromptGuard(agent, sid)
    if (typeof agent.ctx.tools.restrict !== 'function') return

    reconcilingAgents.add(sid)
    try {
      const includeTierFallback = !acquiredPresets.has(livePreset) || (prevPreset !== undefined && prevPreset !== livePreset)
      let allowed = computeAllowedInherited(seat, livePreset, presetTools, includeTierFallback)
      let sig = `${livePreset}\0${allowed.join('\0')}`
      const prevDispose = restrictDisposers.get(sid)
      if (lastSignatures.get(sid) === sig && prevDispose !== undefined && !host.isSessionRestrictionFailed(sid)) {
        lastPresetBySid.set(sid, livePreset)
        return
      }

      selfEmittingDepth += 1
      try {
        let nextDispose: () => void
        try {
          nextDispose = agent.ctx.tools.restrict({ allow: allowed })
        } catch (err) {
          const unknownNames = parseUnknownRestrictedToolNames(err)
          if (unknownNames.size === 0) throw err
          let rejected = rejectedFallbackByPreset.get(livePreset)
          if (rejected === undefined) {
            rejected = new Set<string>()
            rejectedFallbackByPreset.set(livePreset, rejected)
          }
          for (const bad of unknownNames) {
            presetTools.delete(bad)
            rejected.add(bad)
          }
          allowed = allowed.filter(name => !unknownNames.has(name))
          sig = `${livePreset}\0${allowed.join('\0')}`
          if (lastSignatures.get(sid) === sig && prevDispose !== undefined && !host.isSessionRestrictionFailed(sid)) {
            lastPresetBySid.set(sid, livePreset)
            return
          }
          nextDispose = agent.ctx.tools.restrict({ allow: allowed })
        }
        // Transactional swap: install new intersection layer BEFORE lifting old layer so zero fail-open gap exists.
        restrictDisposers.set(sid, nextDispose)
        prevDispose?.()
        lastSignatures.set(sid, sig)
        lastPresetBySid.set(sid, livePreset)
        host.clearSessionRestrictionFailed(sid)
      } catch (err) {
        log.warn(`tools.restrict({ allow }) failed seat=${seat.id} (enforcing fail-closed lockdown): ${err instanceof Error ? err.message : String(err)}`)
        host.markSessionRestrictionFailed(sid)
        try {
          const lockdownDispose = agent.ctx.tools.restrict({ allow: [] })
          restrictDisposers.set(sid, lockdownDispose)
          prevDispose?.()
          lastSignatures.delete(sid)
        } catch (lockErr) {
          log.warn(`fail-closed tools.restrict({ allow: [] }) skipped sid=${sid}: ${lockErr instanceof Error ? lockErr.message : String(lockErr)}`)
        }
      } finally {
        selfEmittingDepth -= 1
      }
    } finally {
      reconcilingAgents.delete(sid)
    }
  }

  const reconcileAll = (): void => {
    if (!isActive()) return
    for (const agent of ctx.agents.list()) {
      reconcileAgent(agent)
    }
  }

  reconcileAll()

  ctx.effect(() => {
    const offCreated = ctx.on('agent/created', ({ agent }) => {
      reconcileAgent(agent)
    })
    const offDisposed = ctx.on('agent/disposed', ({ agent }) => {
      const sid = String(agent.id)
      reconcilingAgents.delete(sid)
      lastPresetBySid.delete(sid)
      lastSignatures.delete(sid)
      restrictDisposers.delete(sid)
      promptDisposers.delete(sid)
      host.clearSessionRestrictionFailed(sid)
    })
    const offToolsChange = ctx.on('tools/change', () => {
      if (selfEmittingDepth > 0) return
      acquiredPresets.clear()
      rejectedFallbackByPreset.clear()
      reconcileAll()
    })
    const offPolicyChange = host.onToolPolicyChange(() => {
      reconcileAll()
    })
    const offBindingChange = host.onSessionBindingChange(() => {
      reconcileAll()
    })
    const offPresetSelected = onAgentPresetSelected(ctx, host, reconcileAgent)
    return () => {
      active = false
      offCreated()
      offDisposed()
      offToolsChange()
      offPolicyChange()
      offBindingChange()
      offPresetSelected()
      selfEmittingDepth += 1
      try {
        for (const dispose of restrictDisposers.values()) dispose()
        restrictDisposers.clear()
        for (const dispose of promptDisposers.values()) dispose()
        promptDisposers.clear()
      } finally {
        selfEmittingDepth -= 1
      }
      presetToolsByPreset.clear()
      rejectedFallbackByPreset.clear()
      acquiredPresets.clear()
      refreshingPresets.clear()
      lastPresetBySid.clear()
      lastSignatures.clear()
      reconcilingAgents.clear()
    }
  }, 'cabinet-host.toolPolicyHooks')
}
