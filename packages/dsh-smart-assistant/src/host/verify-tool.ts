/**
 * Host-level per-agent tool registration (`installVerifyTools`).
 *
 * Individual tool definitions and the built-in deliverable verifier live in cohesive modules under
 * `host/tools/`:
 * - `read_document` (`tools/read-document-tool.ts`, all 3 tiers)
 * - `kb_search` (`tools/kb-search-tool.ts`, all 3 tiers)
 * - `verify_deliverable` (`tools/verify-deliverable-tool.ts`, all 3 tiers)
 * - `cabinet_calc` (`tools/cabinet-calc-tool.ts`, dynamic per seat capability)
 * - `session_recall` (`tools/session-recall-tool.ts`, dynamic per seat capability)
 *
 * @module dsh-smart-assistant/host/verify-tool
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { resolveEffectiveCapabilities } from '../core/roster/index.ts'
import { cabinetLogger, onAgentPresetSelected } from './observability.ts'
import type { CabinetHostService } from './service.ts'
import { registerCabinetCalcTool } from './tools/cabinet-calc-tool.ts'
import { registerKbSearchTool } from './tools/kb-search-tool.ts'
import { registerReadDocumentTool } from './tools/read-document-tool.ts'
import { registerSessionRecallTool } from './tools/session-recall-tool.ts'
import {
  registerBuiltinDeliverableVerifier,
  registerVerifyDeliverableTool,
} from './tools/verify-deliverable-tool.ts'

export function installVerifyTools(ctx: Context, host: CabinetHostService): void {
  const log = cabinetLogger(ctx, 'verify')
  const agentDisposers = new Map<string, Array<() => void>>()
  const calcDisposers = new Map<string, () => void>()
  const recallDisposers = new Map<string, () => void>()

  registerBuiltinDeliverableVerifier(ctx, host)

  const syncConditionalTools = (agent: Agent): void => {
    const sid = String(agent.id)
    if (!agentDisposers.has(sid)) return
    const seat = host.resolveEffectiveSeat(agent)
    const caps = resolveEffectiveCapabilities(seat)

    const hasCalc = calcDisposers.has(sid)
    if (caps.calc && !hasCalc) {
      calcDisposers.set(sid, registerCabinetCalcTool(agent, host, log))
    } else if (!caps.calc && hasCalc) {
      calcDisposers.get(sid)?.()
      calcDisposers.delete(sid)
    }

    const hasRecall = recallDisposers.has(sid)
    if (caps.sessionRecall && !hasRecall) {
      recallDisposers.set(sid, registerSessionRecallTool(ctx, agent, host, log))
    } else if (!caps.sessionRecall && hasRecall) {
      recallDisposers.get(sid)?.()
      recallDisposers.delete(sid)
    }
  }

  const syncAllConditionalTools = (): void => {
    for (const agent of ctx.agents.list()) {
      syncConditionalTools(agent)
    }
  }

  const bindAgent = (agent: Agent): void => {
    const sid = String(agent.id)
    if (agentDisposers.has(sid)) return
    const disposers: Array<() => void> = []
    agentDisposers.set(sid, disposers)

    host.observeAgent(agent)

    // Note: downward native pruning (`disableNativeTools`) & MCP containment are owned centrally
    // by `installToolPolicyHooks` (`tool-policy-hooks.ts`) via fail-closed `tools.restrict({ allow })`.
    disposers.push(registerReadDocumentTool(agent, host))
    disposers.push(registerKbSearchTool(agent, host))
    disposers.push(registerVerifyDeliverableTool(agent, host, log))

    // `cabinet_calc` and `session_recall` are mounted & torn down dynamically as seat bindings/presets evolve.
    syncConditionalTools(agent)
  }

  for (const agent of ctx.agents.list()) bindAgent(agent)
  const offCreated = ctx.on('agent/created', ({ agent }) => { bindAgent(agent) })
  const offDisposed = ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    host.clearSessionFileReads(sid)
    agentDisposers.delete(sid)
    calcDisposers.get(sid)?.()
    calcDisposers.delete(sid)
    recallDisposers.get(sid)?.()
    recallDisposers.delete(sid)
  })
  const offBindingChange = host.onSessionBindingChange(() => { syncAllConditionalTools() })
  const offPresetSelected = onAgentPresetSelected(ctx, host, syncConditionalTools)
  ctx.effect(() => () => {
    offCreated()
    offDisposed()
    offBindingChange()
    offPresetSelected()
    for (const list of agentDisposers.values()) {
      for (const dispose of list) dispose()
    }
    agentDisposers.clear()
    for (const dispose of calcDisposers.values()) dispose()
    calcDisposers.clear()
    for (const dispose of recallDisposers.values()) dispose()
    recallDisposers.clear()
  }, 'cabinet-host.verifyTools')
}
