/**
 * Domain invariant: `/api/cabinet.state` never hides a corrupt growth-proposal ledger behind an
 * unflagged empty list. Mirrors the existing memory-proposal error projection.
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

describe('growth proposal state projection invariants', () => {
  it('flags growthProposalsError when the growth proposal ledger is corrupt and stays quiet when absent', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)

    const cleanRes = await handleGetState(h.ctx, h.host, h.roster!)
    const clean = await cleanRes.json() as { growthProposals?: unknown[]; growthProposalsError?: boolean }
    expect(clean.growthProposals).toEqual([])
    expect(clean.growthProposalsError).toBeUndefined()

    mkdirSync(join(h.dataDir, 'shared'), { recursive: true })
    writeFileSync(join(h.dataDir, 'shared', 'growth-proposals.json'), '{ not json', 'utf8')

    const corruptRes = await handleGetState(h.ctx, h.host, h.roster!)
    const corrupt = await corruptRes.json() as { growthProposals?: unknown[]; growthProposalsError?: boolean }
    expect(corrupt.growthProposals).toEqual([])
    expect(corrupt.growthProposalsError).toBe(true)
  }, 30_000)
})
