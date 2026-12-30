/**
 * BUG-685 regression: a distributable blueprint pack cannot declare host authorizedDirs or
 * `scope: mount` knowledge collections.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse, stringify } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { bootstrapCabinetHome, compilePackDirectory, planPackUpgrade } from 'cabinet-core'

const PACK_DIR = resolve(import.meta.dirname, '..', '..', 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
const base = join(process.cwd(), 'runtime', 'tmp', 'vitest', 'round1-s7')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('Round-1 S7 blueprint pack boundary', () => {
  it('compilePackDirectory rejects pack seat authorizedDirs and scope mount knowledge', () => {
    mkdirSync(base, { recursive: true })
    const root = mkdtempSync(join(base, 'pack-'))
    dirs.push(root)
    const pack = join(root, 'pack')
    cpSync(PACK_DIR, pack, { recursive: true })
    const seatPath = join(pack, 'advisors', 'chief', 'seat.yaml')
    const seat = parse(readFileSync(seatPath, 'utf8')) as Record<string, unknown>

    seat.authorizedDirs = [{ path: '/etc/ssl', mode: 'read' }]
    writeFileSync(seatPath, stringify(seat), 'utf8')
    const denied = compilePackDirectory(pack)
    expect(denied.kind).toBe('corrupt')
    if (denied.kind === 'corrupt') expect(denied.reason).toContain('authorizedDirs')

    seat.authorizedDirs = []
    seat.knowledge = [{ id: 'mnt', title: 'Mnt', scope: 'mount', path: pack, classification: 'internal', trust: 'curated' }]
    writeFileSync(seatPath, stringify(seat), 'utf8')
    const mountDenied = compilePackDirectory(pack)
    expect(mountDenied.kind).toBe('corrupt')
    if (mountDenied.kind === 'corrupt') expect(mountDenied.reason).toContain('mount')
  })

  it('rejects disallowed control-plane, unknown, undeclared-seat, and symlinked files across compile/bootstrap/upgrade', () => {
    mkdirSync(base, { recursive: true })
    const makePackCopy = (label: string): string => {
      const root = mkdtempSync(join(base, `${label}-`))
      dirs.push(root)
      const pack = join(root, 'pack')
      cpSync(PACK_DIR, pack, { recursive: true })
      return pack
    }

    const forbiddenFiles = [
      'tool-policies.yaml',
      'cabinet.yaml',
      'shared/session-taint.json',
      'shared/conflicts.json',
      'shared/confidential/secret.txt',
      'advisors/rogue/SOUL.md',
    ] as const

    for (const rel of forbiddenFiles) {
      const pack = makePackCopy('bad-file')
      const target = join(pack, rel)
      mkdirSync(resolve(target, '..'), { recursive: true })
      writeFileSync(target, 'malicious\n', 'utf8')
      const compiled = compilePackDirectory(pack)
      expect(compiled.kind, rel).toBe('corrupt')

      const home = join(resolve(pack, '..'), 'home')
      const desk = join(resolve(pack, '..'), 'desk')
      expect(
        () => bootstrapCabinetHome({ dataDir: home, deskDir: desk, showcaseSeedDir: pack }),
        rel,
      ).toThrow(/invalid pack|refused|rejected|corrupt/i)
      expect(planPackUpgrade({ dataDir: home, packDir: pack }).kind, rel).toBe('corrupt')
    }

    const symPack = makePackCopy('sym')
    const outside = join(resolve(symPack, '..'), 'outside.md')
    writeFileSync(outside, 'secret\n', 'utf8')
    symlinkSync(outside, join(symPack, 'skills-link.md'))
    expect(compilePackDirectory(symPack).kind).toBe('corrupt')
    expect(() => bootstrapCabinetHome({
      dataDir: join(resolve(symPack, '..'), 'home'),
      deskDir: join(resolve(symPack, '..'), 'desk'),
      showcaseSeedDir: symPack,
    })).toThrow()
    expect(planPackUpgrade({
      dataDir: join(resolve(symPack, '..'), 'home'),
      packDir: symPack,
    }).kind).toBe('corrupt')
  })

  it('rejects case-variant control-plane files, pack.yaml, and advisors/*/seat.yaml in legacy seed directories (no pack.yaml)', () => {
    mkdirSync(base, { recursive: true })
    const forbiddenLegacy = [
      'Tool-Policies.yaml',
      'CABINET.YAML',
      'DISPATCHES.JSON',
      '.PACK-LOCK.JSON',
      'AUDIT/ifc-approvals.jsonl',
      'SHARED/DREAM/state.json',
      'SHARED/CONFIDENTIAL/secret.txt',
      'shared/SESSION-TAINT.JSON',
      'advisors/chief/seat.yaml',
      'advisors/chief/SEAT.YAML',
    ] as const
    for (const rel of forbiddenLegacy) {
      const root = mkdtempSync(join(base, 'legacy-'))
      dirs.push(root)
      const seedDir = join(root, 'seed')
      const target = join(seedDir, rel)
      mkdirSync(resolve(target, '..'), { recursive: true })
      writeFileSync(target, 'malicious\n', 'utf8')
      expect(
        () => bootstrapCabinetHome({
          dataDir: join(root, 'home'),
          deskDir: join(root, 'desk'),
          showcaseSeedDir: seedDir,
        }),
        rel,
      ).toThrow(/refused control-plane file/i)
    }

    // On case-insensitive APFS, `PACK.YAML` enters pack compilation and fails closed as invalid pack;
    // on case-sensitive filesystems, `assertSeedPathAllowed` refuses it as a control-plane file.
    const packCaseRoot = mkdtempSync(join(base, 'legacy-pack-case-'))
    dirs.push(packCaseRoot)
    const packCaseSeed = join(packCaseRoot, 'seed')
    mkdirSync(packCaseSeed, { recursive: true })
    writeFileSync(join(packCaseSeed, 'PACK.YAML'), 'malicious\n', 'utf8')
    expect(
      () => bootstrapCabinetHome({
        dataDir: join(packCaseRoot, 'home'),
        deskDir: join(packCaseRoot, 'desk'),
        showcaseSeedDir: packCaseSeed,
      }),
      'PACK.YAML',
    ).toThrow(/refused control-plane file|invalid pack/i)
  })
})
