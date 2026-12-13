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
import {
  HOST_OWN_TOOLS,
  MCP_RESOURCE_TOOLS,
  resolveEffectiveCapabilities,
} from '../core/index.ts'
import { cabinetLogger } from './observability.ts'
import type { CabinetHostService } from './service.ts'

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
  const beforeSemi = msg.split('; known global tools:')[0] ?? msg
  const prefix = 'tools.restrict() names unknown global tool'
  if (!beforeSemi.includes(prefix)) return new Set()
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
  const agentPresetTools = new Map<string, Set<string>>()
  const restrictDisposers = new Map<string, () => void>()
  const promptDisposers = new Map<string, () => void>()
  const lastSignatures = new Map<string, string>()
  const reconcilingAgents = new Set<string>()
  let selfEmittingDepth = 0
  let active = true
  const isActive = (): boolean => active && ctx.fiber.uid !== null

  const currentGlobalToolNames = (): Set<string> => {
    const names = new Set<string>()
    if (typeof ctx.tools.schemas === 'function') {
      for (const s of ctx.tools.schemas()) {
        if (s.name !== 'run_code' && !HOST_OWN_TOOLS.has(s.name)) {
          names.add(s.name)
        }
      }
    }
    return names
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
          if (!HOST_OWN_TOOLS.has(targetTool) && !host.evaluateToolPolicy(seat, targetTool).allowed) {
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

  const computeAllowedInherited = (agent: Agent, sid: string): string[] => {
    const liveGlobals = currentGlobalToolNames()
    const presetTools = agentPresetTools.get(sid) ?? new Set<string>()
    const candidates = new Set<string>([...liveGlobals, ...presetTools])
    const seat = host.resolveEffectiveSeat(agent)
    const caps = resolveEffectiveCapabilities(seat)
    const denyNative = new Set(caps.denyNativeTools.filter(n => n !== 'run_code'))

    const allowed: string[] = []
    for (const name of candidates) {
      if (name === 'run_code' || HOST_OWN_TOOLS.has(name)) continue
      if (denyNative.has(name)) continue
      if (MCP_RESOURCE_TOOLS.has(name)) {
        if (host.hasAnyAllowedMcpResourceServer(seat)) allowed.push(name)
        continue
      }
      if (host.evaluateToolPolicy(seat, name).allowed) {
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

    if (!agentPresetTools.has(sid)) {
      const globalsNow = currentGlobalToolNames()
      const preset = new Set<string>()
      if (typeof agent.ctx.tools.schemas === 'function') {
        for (const s of agent.ctx.tools.schemas(agent)) {
          if (s.name !== 'run_code' && !HOST_OWN_TOOLS.has(s.name) && !globalsNow.has(s.name)) {
            preset.add(s.name)
          }
        }
      }
      agentPresetTools.set(sid, preset)
    }

    ensurePromptGuard(agent, sid)
    if (typeof agent.ctx.tools.restrict !== 'function') return

    reconcilingAgents.add(sid)
    try {
      let allowed = computeAllowedInherited(agent, sid)
      let sig = allowed.join('\0')
      if (lastSignatures.get(sid) === sig) return

      const prevDispose = restrictDisposers.get(sid)
      restrictDisposers.delete(sid)
      selfEmittingDepth += 1
      try {
        prevDispose?.()
        const dispose = agent.ctx.tools.restrict({ allow: allowed })
        restrictDisposers.set(sid, dispose)
        lastSignatures.set(sid, sig)
      } catch (err) {
        const unknownNames = parseUnknownRestrictedToolNames(err)
        if (unknownNames.size === 0) {
          log.warn(`tools.restrict({ allow }) skipped seat=${host.resolveEffectiveSeat(agent).id}: ${err instanceof Error ? err.message : String(err)}`)
          return
        }
        const presetSet = agentPresetTools.get(sid)
        for (const bad of unknownNames) presetSet?.delete(bad)
        allowed = allowed.filter(name => !unknownNames.has(name))
        sig = allowed.join('\0')
        const dispose = agent.ctx.tools.restrict({ allow: allowed })
        restrictDisposers.set(sid, dispose)
        lastSignatures.set(sid, sig)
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
      agentPresetTools.delete(sid)
      lastSignatures.delete(sid)
      restrictDisposers.delete(sid)
      promptDisposers.delete(sid)
    })
    const offToolsChange = ctx.on('tools/change', () => {
      if (selfEmittingDepth > 0) return
      reconcileAll()
    })
    const offPolicyChange = host.onToolPolicyChange(() => {
      reconcileAll()
    })
    const offBindingChange = host.onSessionBindingChange(() => {
      reconcileAll()
    })
    return () => {
      active = false
      offCreated()
      offDisposed()
      offToolsChange()
      offPolicyChange()
      offBindingChange()
      selfEmittingDepth += 1
      try {
        for (const dispose of restrictDisposers.values()) dispose()
        restrictDisposers.clear()
        for (const dispose of promptDisposers.values()) dispose()
        promptDisposers.clear()
      } finally {
        selfEmittingDepth -= 1
      }
      agentPresetTools.clear()
      lastSignatures.clear()
      reconcilingAgents.clear()
    }
  }, 'cabinet-host.toolPolicyHooks')
}
