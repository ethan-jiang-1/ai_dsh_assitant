/**
 * Domain invariant: `/api/cabinet.state` never hides a corrupt matters ledger behind an unflagged
 * empty list (BUG-1088). The write side already refuses to overwrite; the read projection must say
 * so.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('matters state projection invariants', () => {
  it('flags mattersError when matters.json is corrupt instead of presenting an empty account', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)

    const cleanRes = await handleGetState(h.ctx, h.host, h.roster!)
    const clean = await cleanRes.json() as { matters?: unknown[]; mattersError?: boolean }
    expect(clean.mattersError).toBeUndefined()

    mkdirSync(join(h.dataDir, 'shared'), { recursive: true })
    writeFileSync(join(h.dataDir, 'shared', 'matters.json'), '{ not json', 'utf8')

    const corruptRes = await handleGetState(h.ctx, h.host, h.roster!)
    const corrupt = await corruptRes.json() as { matters?: unknown[]; mattersError?: boolean }
    expect(corrupt.mattersError).toBe(true)
  }, 30_000)

  it('boots with a corrupt matters ledger, projects mattersError, and recovers after repair (BUG-1099)', async () => {
    const h = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: { 'shared/matters.json': '{"broken": [1,2,' },
    })
    harnesses.push(h)
    expect(h.host).toBeDefined()
    const first = await handleGetState(h.ctx, h.host, h.roster!)
    expect(first.status).toBe(200)
    const firstJson = await first.json() as { matters?: unknown[]; mattersError?: boolean }
    expect(firstJson.mattersError).toBe(true)
    expect(firstJson.matters).toEqual([])

    // Repair the ledger; GET projects repaired disk truth without mutating host state.
    writeFileSync(join(h.dataDir, 'shared', 'matters.json'), JSON.stringify([{
      matterId: 'mtr-recovered-1099', title: '修复后恢复', originSessionId: 'chief', sessionId: 'sess-recovered-1099',
      status: 'turned', createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T00:00:00.000Z',
      linkedDispatchIds: [], deliverableDirs: [],
    }]), 'utf8')
    const second = await handleGetState(h.ctx, h.host, h.roster!)
    expect(second.status).toBe(200)
    const secondJson = await second.json() as { matters?: Array<{ matterId: string }>; mattersError?: boolean }
    expect(secondJson.mattersError).toBeUndefined()
    expect(secondJson.matters?.map(m => m.matterId)).toEqual(['mtr-recovered-1099'])
  }, 60_000)
})
