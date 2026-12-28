/** Round-2 R2 (BUG-740): MAX_MATTERS is a real ceiling for active matters. */
import { afterEach, describe, expect, it } from 'vitest'
import { MAX_MATTERS } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-2 R2: active matter cap', () => {
  it('openMatter refuses a new active matter beyond MAX_MATTERS', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const now = new Date().toISOString()
    for (let i = 0; i < MAX_MATTERS; i += 1) {
      seedTestMatter(h.host, {
        matterId: `mtr-cap-${String(i)}`, title: `Cap ${String(i)}`, originSessionId: 'chief',
        sessionId: `sess-cap-${String(i)}`, status: 'active', createdAt: now, updatedAt: now,
        linkedDispatchIds: [], deliverableDirs: [],
      })
    }
    expect(h.host.getMatters()).toHaveLength(MAX_MATTERS)
    await expect(h.roster!.openMatter({ title: 'Overflow', brief: '超出上限', originSessionId: 'chief' }))
      .rejects.toThrow(/上限/u)
    expect(h.host.getMatters()).toHaveLength(MAX_MATTERS)

    // Archiving one frees a slot again.
    const first = h.host.getMatters()[0]!
    seedTestMatter(h.host, { ...first, status: 'archived', updatedAt: new Date().toISOString() })
    await expect(h.roster!.openMatter({ title: 'After archive', brief: '腾出名额', originSessionId: 'chief' }))
      .resolves.toBeTruthy()
  })
})
