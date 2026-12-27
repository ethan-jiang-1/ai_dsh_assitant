/**
 * Round-1 S8 regressions: Headless guard ordering/fail-closed composition evidence (BUG-695) and
 * DSH 0.3.0 preset-chat disablement + unknown-preset fallback (BUG-708).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'
import { makeToolExecution } from './helpers/execute-tool.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-1 S8 headless and preset regressions', () => {
  it('the Headless refusal runs before the agent-less shortcut', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const hsKey: string = 'headlessStartup'
    h.ctx.provide(hsKey, { task: 'probe', sessionId: undefined, json: false })
    const denial = h.ctx.tools.checkGuards(makeToolExecution({
      callId: ToolCallId('headless-guard-probe'),
      name: 'read',
      arguments: { file_path: join(h.deskDir, 'note.md') },
    }))
    expect(denial?.reason).toContain('headless.patch.yml')
  })

  it('preset-chat is disabled in cabinet-core, and a non-cabinet preset is ephemeral rather than primary-topic', async () => {
    const patchText = readFileSync(
      join(process.cwd(), 'packages', 'dsh-smart-assistant', 'patches', 'cabinet-core.patch.yml'), 'utf8',
    )
    expect(/- id: preset-chat\s*\n\s*disabled: true/u.test(patchText)).toBe(true)

    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const fakeAgent = {
      id: 'bug708-chat-session',
      ctx: {},
      session: { header: { agentPreset: 'chat', cwd: h.deskDir } },
    } as Parameters<typeof h.host.classifySessionRole>[0]
    expect(h.host.classifySessionRole(fakeAgent)).toBe('ephemeral')
    const seat = h.host.resolveEffectiveSeat(fakeAgent)
    expect(seat.id.startsWith('session-')).toBe(true)
    expect(seat.id).not.toBe(h.host.getManifest().seats.find(s => s.primary)?.id)
  })
})
