/**
 * BUG-687 regression: importing a seat package must strip delegation authority (canDispatch,
 * canConsult) and runtime session identity (retiredSessionIds).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { writeFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { importSeatPackage, loadEffectiveCabinetManifest } from 'cabinet-core'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-1 S7 seat package import', () => {
  it('BUG-687: import resets canDispatch/canConsult and drops retiredSessionIds', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true, baseGuards: false })
    harnesses.push(h)
    const manifest = h.host.getManifest()
    const template = manifest.seats.find(s => s.primary)!
    const sealed = manifest.seats.find(s => s.preset === 'cabinet-sealed') ?? manifest.seats.find(s => s.id !== template.id)!
    const packageDir = join(h.tempRoot, 'bug687-pkg')
    mkdirSync(packageDir, { recursive: true })
    const seat = {
      ...template,
      id: 'imported-bug687',
      displayName: 'Imported Seat',
      primary: false,
      canDispatch: true,
      canConsult: [sealed.id],
      retiredSessionIds: ['old-sess-1'],
    } as Record<string, unknown>
    delete seat.currentSessionId
    writeFileSync(join(packageDir, 'seat.yaml'), stringify(seat), 'utf8')

    const res = importSeatPackage({ dataDir: h.dataDir, packageDir })
    expect(res.kind).toBe('ok')
    if (res.kind === 'ok') {
      expect(res.value.seat.canDispatch).toBe(false)
      expect(res.value.seat.canConsult).toEqual([])
      expect(res.value.seat.retiredSessionIds).toBeUndefined()
    }
    const loaded = loadEffectiveCabinetManifest(h.dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') {
      const imported = loaded.value.seats.find(s => s.id === 'imported-bug687')
      expect(imported?.canDispatch).toBe(false)
      expect(imported?.canConsult).toEqual([])
      expect(imported?.retiredSessionIds).toBeUndefined()
    }
  })
})
