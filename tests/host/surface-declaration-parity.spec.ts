/**
 * Rung 2 — BUG-669: the seat's DECLARED tool set must contain everything the model can actually see.
 *
 * `effectiveToolSetForSeat` is not the surface restriction (that is Sentinel ToolPolicy), but it is the
 * answer three consumers trust: the prompt-preview report the operator reads, the skill gate that
 * decides whether a curated skill is available, and the skill-mismatch warnings. `subagent` and
 * `list_subagent_models` are mounted by `tool-subagent` in every preset, while `tool-subagent-control`
 * (`send_message`, `list_agents`, `wait_agent`, `interrupt_agent`) is physically removed and hard-denied
 * across all tiers to close cross-tier messaging bypasses.
 *
 * The invariant is deliberately one-directional: a tool may be in the declared set without being
 * mounted (an optional helper, a provider-dependent tool), but anything the model is actually offered
 * must be declared.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { normalizedToolSchemas } from '@deepseek-ai/dsh-session-snapshot'
import { TOOL_CATALOG, effectiveToolSetForSeat } from 'cabinet-core'
import {
  createRealCabinetHarness,
  serializeRawSessionLog,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
})

const AGENT_TEAM_TOOLS = [
  'subagent',
  'list_subagent_models',
] as const

const REMOVED_SUBAGENT_CONTROL_TOOLS = [
  'send_message',
  'interrupt_agent',
  'list_agents',
  'wait_agent',
] as const

describe('declared seat tools cover the observed surface (BUG-669)', () => {
  it('declares mounted subagent tools as baseline-effective and keeps removed control tools excluded', () => {
    const baseline = TOOL_CATALOG.filter(t => t.baselineEffective).map(t => t.name)
    for (const name of AGENT_TEAM_TOOLS) {
      expect(baseline, name).toContain(name)
    }
    for (const name of REMOVED_SUBAGENT_CONTROL_TOOLS) {
      expect(baseline, name).not.toContain(name)
    }
  })

  it('every native tool the model is offered is present in the seat’s declared set', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true, baseGuards: false })
    harnesses.push(harness)

    for (const preset of ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const) {
      const replay = harness.installReplay({ entries: [{ kind: 'chunks' as const, chunks: textStreamChunks('surface') }] })
      const seat = harness.host.getManifest().seats.find(s => s.preset === preset)
      expect(seat, `no seat for ${preset}`).toBeDefined()
      if (seat === undefined) continue
      try {
        const agent = await harness.createAgent({
          sessionId: `declared-${preset}`,
          cwd: harness.deskDir,
          presetId: preset,
          seatId: seat.id,
        })
        agent.followup(createUserMessage({ content: [{ type: 'text', text: 'surface' }], source: { kind: 'user' } }))
        await agent.whenIdle()
        replay.assertConsumed()

        const exposed = new Set<string>()
        for (const batch of normalizedToolSchemas(serializeRawSessionLog(agent.session), {
          sessionIds: [String(agent.id)],
          cwd: harness.deskDir,
        })) {
          for (const tool of batch as Array<{ name?: unknown }>) {
            if (typeof tool.name === 'string' && !tool.name.startsWith('mcp__')) exposed.add(tool.name)
          }
        }
        // Fail loud if the capture broke: a seat always has the file tools.
        expect(exposed.has('read'), `${preset}: schema capture must observe real tools`).toBe(true)
        for (const forbidden of REMOVED_SUBAGENT_CONTROL_TOOLS) {
          expect(exposed.has(forbidden), `${preset}: removed control tool ${forbidden} must not be exposed`).toBe(false)
        }

        const declared = new Set(effectiveToolSetForSeat(seat))
        const undeclared = [...exposed].filter(name => !declared.has(name)).sort()
        expect(undeclared, `${preset}: visible tools missing from effectiveToolSetForSeat`).toEqual([])
      } finally {
        replay.dispose()
      }
    }
  }, 120_000)

})
