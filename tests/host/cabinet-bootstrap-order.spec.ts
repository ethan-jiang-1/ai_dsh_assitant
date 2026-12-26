/**
 * BUG-155: the host must read `cabinet.yaml` before scaffolding the desk, otherwise a relocated or
 * custom desk is never bootstrapped and every restart re-creates the abandoned default `desk/`.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/index.ts'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'bootstrap-'))
  temps.push(d)
  return d
}
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('desk bootstrap order (BUG-155)', () => {
  it('bootstraps the manifest desk, never the abandoned default desk', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const customDesk = join(root, 'moved-desk')
    const ctx1 = new Context()
    const host1 = new CabinetHostService(ctx1, { dataDir, deskDir: customDesk })
    host1.commitManifest({ ...host1.getManifest(), deskDir: customDesk }, host1.getManifest().revision)
    await ctx1.fiber.dispose()

    // Simulate the abandoned default from a previous life.
    rmSync(join(dataDir, 'desk'), { recursive: true, force: true })

    const ctx2 = new Context()
    const host2 = new CabinetHostService(ctx2, { dataDir })
    expect(host2.deskDir).toBe(customDesk)
    expect(existsSync(join(customDesk, '.cabinet-desk'))).toBe(true)
    expect(existsSync(join(customDesk, 'deliverables'))).toBe(true)
    expect(existsSync(join(dataDir, 'desk'))).toBe(false)
    await ctx2.fiber.dispose()
  })
})
