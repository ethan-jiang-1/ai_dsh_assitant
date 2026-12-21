/**
 * Round-4 R6 roster regressions — blueprint pack upgrade (BUG-813).
 *
 * A brand-new upstream seat (never seeded locally, no lock entry) must be planned as `add` and
 * seeded by bootstrap; a seat the user deleted (lock has its old files) must stay
 * `deleted-by-user`, including upstream files added for that seat later.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { bootstrapCabinetHome, planPackUpgrade } from 'cabinet-core'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_PACK_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

/** Copy `research` as a brand-new upstream seat and register it in `pack.yaml`. */
function addUpstreamSeat(packDir: string, seatId: string): void {
  const src = join(packDir, 'advisors', 'research')
  const dst = join(packDir, 'advisors', seatId)
  cpSync(src, dst, { recursive: true })
  const seatYamlPath = join(dst, 'seat.yaml')
  const seat = parseYaml(readFileSync(seatYamlPath, 'utf8')) as Record<string, unknown>
  seat.id = seatId
  seat.displayName = seatId
  seat.primary = false
  delete seat.routines
  writeFileSync(seatYamlPath, stringifyYaml(seat), 'utf8')
  const packYamlPath = join(packDir, 'pack.yaml')
  const pack = parseYaml(readFileSync(packYamlPath, 'utf8')) as {
    seats: string[]
    organization: { groups: Array<{ seats: string[] }> }
  }
  pack.seats.push(seatId)
  for (const group of pack.organization.groups) {
    if (group.seats.includes('research')) group.seats.push(seatId)
  }
  writeFileSync(packYamlPath, stringifyYaml(pack), 'utf8')
}

function bootstrap(root: string, packDir = DEFAULT_PACK_DIR): { home: string; desk: string } {
  const home = join(root, 'home')
  const desk = join(root, 'desk')
  bootstrapCabinetHome({ dataDir: home, deskDir: desk, showcaseSeedDir: packDir })
  return { home, desk }
}

describe('Round-4 R6 roster: blueprint pack upgrade (BUG-813)', () => {
  it('BUG-813 值域: a brand-new upstream seat is planned as add, never deleted-by-user', () => {
    const root = mkTemp('r6-upgrade-')
    const { home } = bootstrap(root)
    const packV2 = join(root, 'pack-v2')
    cpSync(DEFAULT_PACK_DIR, packV2, { recursive: true })
    addUpstreamSeat(packV2, 'analyst')

    const plan = planPackUpgrade({ dataDir: home, packDir: packV2 })
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    const analystEntries = plan.value.entries.filter(e => e.seatId === 'analyst')
    expect(analystEntries.length).toBeGreaterThanOrEqual(3)
    expect(analystEntries.every(e => e.action === 'add')).toBe(true)
    expect(plan.value.summary['deleted-by-user']).toBe(0)
    expect(plan.value.summary.add).toBe(analystEntries.length)
  })

  it('BUG-813 时序: bootstrap seeds the new seat files from the upgraded pack and is idempotent', () => {
    const root = mkTemp('r6-upgrade-seed-')
    const { home, desk } = bootstrap(root)
    const packV2 = join(root, 'pack-v2')
    cpSync(DEFAULT_PACK_DIR, packV2, { recursive: true })
    addUpstreamSeat(packV2, 'analyst')

    bootstrapCabinetHome({ dataDir: home, deskDir: desk, showcaseSeedDir: packV2 })
    for (const file of ['seat.yaml', 'SOUL.md', 'MEMORY.md']) {
      expect(existsSync(join(home, 'advisors', 'analyst', file)), file).toBe(true)
    }
    // Re-running bootstrap keeps the seeded files and the lock no longer plans them as add.
    bootstrapCabinetHome({ dataDir: home, deskDir: desk, showcaseSeedDir: packV2 })
    expect(existsSync(join(home, 'advisors', 'analyst', 'seat.yaml'))).toBe(true)
    const plan2 = planPackUpgrade({ dataDir: home, packDir: packV2 })
    expect(plan2.kind).toBe('ok')
    if (plan2.kind !== 'ok') return
    expect(plan2.value.entries.filter(e => e.seatId === 'analyst').every(e => e.action === 'unchanged')).toBe(true)
  })

  it('BUG-813 表示: two brand-new seats whose ids share a prefix are both add (seat-id exact, not prefix)', () => {
    const root = mkTemp('r6-upgrade-prefix-')
    const { home } = bootstrap(root)
    const packV2 = join(root, 'pack-v2')
    cpSync(DEFAULT_PACK_DIR, packV2, { recursive: true })
    addUpstreamSeat(packV2, 'analyst')
    addUpstreamSeat(packV2, 'analyst-2')

    const plan = planPackUpgrade({ dataDir: home, packDir: packV2 })
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    for (const seatId of ['analyst', 'analyst-2']) {
      const entries = plan.value.entries.filter(e => e.seatId === seatId)
      expect(entries.length, seatId).toBeGreaterThanOrEqual(3)
      expect(entries.every(e => e.action === 'add'), seatId).toBe(true)
    }
    expect(plan.value.summary['deleted-by-user']).toBe(0)
  })

  it('BUG-813 相反证据: a seat the user deleted stays deleted-by-user even when upstream adds files to it', () => {
    const root = mkTemp('r6-upgrade-deleted-seat-')
    const { home } = bootstrap(root)
    // Remove a whole seat: delete its directory and drop it from cabinet.yaml.
    rmSync(join(home, 'advisors', 'secretary'), { recursive: true, force: true })
    const manifestPath = join(home, 'cabinet.yaml')
    const manifest = parseYaml(readFileSync(manifestPath, 'utf8')) as {
      seats: Array<{ id: string; canConsult: string[] }>
    }
    manifest.seats = manifest.seats.filter(s => s.id !== 'secretary')
    for (const seat of manifest.seats) {
      seat.canConsult = (seat.canConsult ?? []).filter(id => id !== 'secretary')
    }
    writeFileSync(manifestPath, stringifyYaml(manifest), 'utf8')
    // advisors/<id>/seat.yaml is the single-seat source overlay: drop the stale reference there too.
    for (const seat of manifest.seats) {
      const seatYamlPath = join(home, 'advisors', seat.id, 'seat.yaml')
      if (!existsSync(seatYamlPath)) continue
      const seatYaml = parseYaml(readFileSync(seatYamlPath, 'utf8')) as { canConsult?: string[] }
      seatYaml.canConsult = (seatYaml.canConsult ?? []).filter(id => id !== 'secretary')
      writeFileSync(seatYamlPath, stringifyYaml(seatYaml), 'utf8')
    }

    const packV2 = join(root, 'pack-v2')
    cpSync(DEFAULT_PACK_DIR, packV2, { recursive: true })
    writeFileSync(join(packV2, 'advisors', 'secretary', 'NEW-UPSTREAM.md'), '# New file for a deleted seat\n', 'utf8')

    const plan = planPackUpgrade({ dataDir: home, packDir: packV2 })
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    const secretaryEntries = plan.value.entries.filter(e => e.seatId === 'secretary')
    expect(secretaryEntries.length).toBeGreaterThan(0)
    expect(secretaryEntries.every(e => e.action === 'deleted-by-user')).toBe(true)
    expect(plan.value.summary.add).toBe(0)
  })

  it('BUG-813 相反证据: a deleted file in an existing seat and a customized file keep their old actions', () => {
    const root = mkTemp('r6-upgrade-opposite-')
    const { home } = bootstrap(root)
    rmSync(join(home, 'advisors', 'secretary', 'SOUL.md'))
    writeFileSync(join(home, 'advisors', 'chief', 'SOUL.md'), '# Local custom chief soul\n', 'utf8')

    const plan = planPackUpgrade({ dataDir: home, packDir: DEFAULT_PACK_DIR })
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    const byPath = new Map(plan.value.entries.map(e => [e.path, e.action]))
    expect(byPath.get('advisors/secretary/SOUL.md')).toBe('deleted-by-user')
    expect(byPath.get('advisors/chief/SOUL.md')).toBe('keep-local')
    // The deleted file's siblings for a seat that is still in the manifest stay unchanged.
    expect(byPath.get('advisors/secretary/seat.yaml')).toBe('unchanged')
  })
})
