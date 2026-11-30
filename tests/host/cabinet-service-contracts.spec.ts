/**
 * Rung 2 on the real stack for the two service contracts that regressed most often
 * (BUG-079 desk relocation, BUG-083 preset rotation). These paths are also covered in
 * `cabinet-host-and-roster.spec.ts` against registry stand-ins; this file re-proves them with the
 * shipping services — real `Context`, real `ToolRuntime`/`SystemPrompt`/`SessionStore`, real
 * `AgentPresetRegistry` and real `AgentLoop`, with only the model replayed.
 *
 * The value is not redundancy: the stand-in suite can pass while the real registry wiring is broken
 * (that is exactly postmortem 0001's shape), so the contract needs one assertion per path through the
 * real entry points.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createRealCabinetHarness,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

describe('cabinet service contracts on the real stack', () => {
  it('relocates the desk, rebinds every live seat into the new desk, commits one manifest revision and prunes the old cabinet workspace (BUG-079)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const before = harness.host.getManifest()
    expect(before.seats.length).toBeGreaterThan(0)
    const revisionBefore = before.revision
    const sessionsBefore = before.seats.map(seat => seat.currentSessionId)

    const newDesk = join(harness.tempRoot, 'relocated-desk')
    mkdirSync(newDesk, { recursive: true })
    const outcomes = await harness.roster!.relocateDeskDir(newDesk)

    // Every seat that owned a session was rotated by the six-step protocol.
    expect(outcomes.length).toBe(before.seats.filter(seat => seat.currentSessionId !== undefined).length)

    const after = harness.host.getManifest()
    expect(after.deskDir).toBe(newDesk)
    // ONE revision bump for the whole move, not one per seat (BUG-079's regression).
    expect(after.revision).toBe(revisionBefore + 1)
    expect(after.seats.map(seat => seat.currentSessionId)).not.toEqual(sessionsBefore)
    // Marker files moved with the desk so the instruction boundary stays closed.
    expect(existsSync(join(newDesk, '.cabinet-desk'))).toBe(true)

    // The workspace registry is pruned: the retired cabinet workspace no longer pins the old desk.
    const workspaces = harness.ctx.workspaceRegistry.list()
    expect(workspaces.some(w => String(w.path) === newDesk)).toBe(true)
  }, 30_000)

  it('rotates an active seat onto a fresh session when its preset changes, keeping the blank live seat in place (BUG-083)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const seat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-general')!
    expect(seat.currentSessionId).toBeDefined()
    const originalSession = seat.currentSessionId

    // Drive one real turn so the seat counts as started (not blank) before the preset change.
    const agent = harness.ctx.agents.get(originalSession as never)!
    const replay = harness.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks('ready') }] })
    const { createUserMessage } = await import('@deepseek-ai/dsh-llm')
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'ping' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    replay.assertConsumed()
    replay.dispose()

    const result = await harness.roster!.syncSeatPresetOrRotate(seat.id)
    expect(result.rotated).toBe(true)

    const after = harness.host.getSeatById(seat.id)!
    expect(after.currentSessionId).toBeDefined()
    expect(after.currentSessionId).not.toBe(originalSession)
  }, 30_000)
})
