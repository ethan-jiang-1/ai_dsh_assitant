/**
 * Round-3 remediation (R1) — seat.yaml overlay must preserve the runtime
 * `retiredSessionIds` binding across a reload/restart (BUG-741).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import { loadEffectiveCabinetManifest } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-3 R1: seat.yaml overlay keeps retiredSessionIds', () => {
  it('seat.yaml overlay preserves retiredSessionIds across restart', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    await h.roster!.ensureSeatSession('secretary')
    const outcome = await h.roster!.rotateSeat('secretary')
    const oldSid = String(outcome.oldSessionId)

    // Same path the next process boot takes: seat.yaml overlays cabinet.yaml.
    const reloaded = loadEffectiveCabinetManifest(h.dataDir, {
      dataDir: h.dataDir,
      dshHome: h.dshHome,
      userHome: '/tmp',
    })
    expect(reloaded.kind).toBe('ok')
    if (reloaded.kind !== 'ok') return
    const seat = reloaded.value.seats.find(s => s.id === 'secretary')
    expect(seat?.retiredSessionIds ?? []).toContain(oldSid)

    // Simulate next boot: adopt the reloaded manifest and classify the retired chapter.
    h.host.commitManifest(reloaded.value, h.host.getManifest().revision)
    const oldAgent = h.ctx.agents.get(SessionId(oldSid))
    expect(oldAgent).toBeDefined()
    expect(h.host.classifySessionRole(oldAgent!)).toBe('bound-seat')
    expect(h.host.resolveEffectiveSeat(oldAgent!).id).toBe('secretary')
  })
})
