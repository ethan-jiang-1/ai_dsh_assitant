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
})
