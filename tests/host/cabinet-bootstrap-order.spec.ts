/**
 * BUG-155: the host must read `cabinet.yaml` before scaffolding the desk, otherwise a relocated or
 * custom desk is never bootstrapped and every restart re-creates the abandoned default `desk/`.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

  it('refuses forbidden deskDir in cabinet.yaml or config.deskDir before scaffolding', async () => {
    const root = makeTemp()
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const badDesk = join(dshHome, 'sessions')
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'cabinet.yaml'), `schemaVersion: 1\nrevision: 1\ndeskDir: ${JSON.stringify(badDesk)}\nseats: []\n`, 'utf8')

    const prevDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = dshHome
    try {
      const ctx1 = new Context()
      expect(() => new CabinetHostService(ctx1, { dataDir })).toThrow(/deskDir|forbidden/i)
      expect(existsSync(join(badDesk, '.cabinet-desk'))).toBe(false)

      const cleanDataDir = join(dshHome, 'cabinet-clean')
      const ctx2 = new Context()
      expect(() => new CabinetHostService(ctx2, { dataDir: cleanDataDir, deskDir: join(cleanDataDir, 'shared') })).toThrow(/deskDir|forbidden/i)
      expect(existsSync(join(cleanDataDir, 'shared', '.cabinet-desk'))).toBe(false)

      // Tilde `~/` in config.deskDir must expand against userHome (never create a literal `./~` directory).
      const fakeUserHome = join(root, 'user-home')
      mkdirSync(fakeUserHome, { recursive: true })
      const tildeSub = `dsh-tilde-test-${Date.now()}`
      const expectedTildeDesk = join(fakeUserHome, tildeSub)
      const tildeDataDir = join(dshHome, 'cabinet-tilde')
      const prevHome = process.env.HOME
      process.env.HOME = fakeUserHome
      const ctx3 = new Context()
      try {
        const host3 = new CabinetHostService(ctx3, { dataDir: tildeDataDir, deskDir: `~/${tildeSub}` })
        expect(host3.deskDir).toBe(expectedTildeDesk)
        expect(existsSync(join(process.cwd(), '~'))).toBe(false)
      } finally {
        await ctx3.fiber.dispose()
        if (prevHome === undefined) delete process.env.HOME
        else process.env.HOME = prevHome
      }
    } finally {
      if (prevDshHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevDshHome
    }
  })
})
