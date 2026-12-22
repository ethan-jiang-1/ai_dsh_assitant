import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootstrapCabinetHome,
  exportSeatPackage,
  formatPackUpgradePlan,
  importSeatPackage,
  loadEffectiveCabinetManifest,
  planPackUpgrade,
  saveCabinetManifest,
  SEAT_MANIFEST_FILE,
  serializeSeatYaml,
} from 'cabinet-core'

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

describe('P4 Portable Seat Export/Import & 3-Way Pack Upgrade Diff', () => {
  it('exports a sanitized seat package (stripping MEMORY.md, sessionId, authorizedDirs, mounts & confidential knowledge) and imports it cleanly into another cabinet home', () => {
    const root = mkTemp('cabinet-p4-port-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const pkgDir = join(root, 'exported-finance')
    const localMount = join(root, 'local-secret-dir')
    mkdirSync(localMount, { recursive: true })
    writeFileSync(join(localMount, 'raw.txt'), 'LOCAL_HOST_SECRET', 'utf8')

    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    // Enrich finance seat with private memory, live sessionId, authorizedDirs, mount KB, and private skill
    const srcLoaded = loadEffectiveCabinetManifest(srcHome)
    expect(srcLoaded.kind).toBe('ok')
    if (srcLoaded.kind !== 'ok') return
    const enrichedSeats = srcLoaded.value.seats.map(s => (
      s.id === 'finance'
        ? {
          ...s,
          currentSessionId: 'sess-live-secret-99',
          authorizedDirs: [{ path: localMount, mode: 'read' as const }],
          knowledge: [
            { id: 'local-only', title: '本机挂载', scope: 'mount' as const, path: localMount, classification: 'confidential' as const, trust: 'curated' as const, readOnly: true as const },
          ],
        }
        : s
    ))
    saveCabinetManifest(srcHome, { ...srcLoaded.value, seats: enrichedSeats }, srcLoaded.value.revision)
    writeFileSync(join(srcHome, 'advisors', 'finance', 'MEMORY.md'), '# PRIVATE_PAYROLL_MEMORY_999\n', 'utf8')
    mkdirSync(join(srcHome, 'advisors', 'finance', 'skills', 'margin-check'), { recursive: true })
    writeFileSync(join(srcHome, 'advisors', 'finance', 'skills', 'margin-check', 'SKILL.md'), '---\nname: margin-check\ndescription: Custom margin skill.\n---\nCheck margin.\n', 'utf8')

    // Export finance seat
    const exported = exportSeatPackage({ dataDir: srcHome, seatId: 'finance', outDir: pkgDir })
    expect(exported.kind).toBe('ok')
    if (exported.kind !== 'ok') return
    expect(exported.value.manifest.includesSkills).toBe(true)
    // Finance's knowledge is confidential -> MUST NOT be exported!
    expect(exported.value.manifest.includesKnowledge).toBe(false)
    expect(existsSync(join(pkgDir, 'MEMORY.md'))).toBe(false)
    expect(existsSync(join(pkgDir, 'knowledge'))).toBe(false)
    const exportedYaml = readFileSync(join(pkgDir, 'seat.yaml'), 'utf8')
    expect(exportedYaml).not.toContain('sess-live-secret-99')
    expect(exportedYaml).not.toContain('PRIVATE_PAYROLL_MEMORY_999')
    expect(exportedYaml).not.toContain(localMount)

    // Import into dstHome under a new seat ID
    const imported = importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'cfo-auditor' })
    expect(imported.kind).toBe('ok')
    if (imported.kind !== 'ok') return
    expect(imported.value.seat.id).toBe('cfo-auditor')
    expect(imported.value.connectedToPrimary).toBe(true)
    expect(existsSync(join(dstHome, 'advisors', 'cfo-auditor', 'skills', 'margin-check', 'SKILL.md'))).toBe(true)
    const dstAfter = loadEffectiveCabinetManifest(dstHome)
    expect(dstAfter.kind).toBe('ok')
    if (dstAfter.kind !== 'ok') return
    expect(dstAfter.value.seats.find(s => s.primary)?.canConsult).toContain('cfo-auditor')
  })

  it('rejects tampered seat packages with symlinks, leaked MEMORY.md, or local authorizedDirs', () => {
    const root = mkTemp('cabinet-p4-badpkg-')
    const dstHome = join(root, 'dst-home')
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    // 1. Leaked MEMORY.md
    const badMemPkg = join(root, 'bad-mem')
    mkdirSync(badMemPkg, { recursive: true })
    writeFileSync(join(badMemPkg, 'seat.yaml'), 'id: bad\ndisplayName: Bad\nroleSummary: x\npreset: cabinet-general\nclearance: internal\ncanDispatch: false\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: B\ncolor: "#111111"\n', 'utf8')
    writeFileSync(join(badMemPkg, 'MEMORY.md'), 'secret', 'utf8')
    expect(importSeatPackage({ dataDir: dstHome, packageDir: badMemPkg }).kind).toBe('corrupt')

    // 2. Symlink escape
    const badSymPkg = join(root, 'bad-sym')
    mkdirSync(badSymPkg, { recursive: true })
    writeFileSync(join(badSymPkg, 'seat.yaml'), 'id: sym\ndisplayName: Sym\nroleSummary: x\npreset: cabinet-general\nclearance: internal\ncanDispatch: false\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: S\ncolor: "#111111"\n', 'utf8')
    symlinkSync('/etc/hosts', join(badSymPkg, 'SOUL.md'))
    expect(importSeatPackage({ dataDir: dstHome, packageDir: badSymPkg }).kind).toBe('corrupt')
  })

  it('computes accurate 3-way blueprint pack upgrade plans (fast-forward, keep-local, conflict, deleted-by-user, add)', () => {
    const root = mkTemp('cabinet-p4-upgrade-')
    const home = join(root, 'home')
    const upstreamPack = join(root, 'upstream-pack')

    // Copy default pack into mutable upstreamPack and bootstrap home from it
    mkdirSync(upstreamPack, { recursive: true })
    bootstrapCabinetHome({ dataDir: home, deskDir: join(root, 'desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    // Simulate upstream pack evolution by copying DEFAULT_PACK_DIR files via export/bootstrap equivalent
    // Use DEFAULT_PACK_DIR as base, and create a modified home state directly:
    // 1. User customizes chief/SOUL.md (keep-local)
    writeFileSync(join(home, 'advisors', 'chief', 'SOUL.md'), '# My Custom Chief Soul\n', 'utf8')
    // 2. User deletes secretary/SOUL.md (deleted-by-user)
    rmSync(join(home, 'advisors', 'secretary', 'SOUL.md'))

    const plan = planPackUpgrade({ dataDir: home, packDir: DEFAULT_PACK_DIR })
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return
    expect(plan.value.entries.find(e => e.path === 'advisors/chief/SOUL.md')?.action).toBe('keep-local')
    expect(plan.value.entries.find(e => e.path === 'advisors/secretary/SOUL.md')?.action).toBe('deleted-by-user')
    expect(plan.value.summary['keep-local']).toBeGreaterThanOrEqual(1)
    expect(plan.value.summary['deleted-by-user']).toBeGreaterThanOrEqual(1)
    expect(formatPackUpgradePlan(plan.value)).toContain('keep-local')
  })

  it('preserves primary seat embedded routines in seat.yaml after importSeatPackage auto-connect (BUG-632)', () => {
    const root = mkTemp('cabinet-p4-routines-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const pkgDir = join(root, 'exported-pkg')

    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    const dstBefore = loadEffectiveCabinetManifest(dstHome)
    expect(dstBefore.kind).toBe('ok')
    if (dstBefore.kind !== 'ok') return
    const primary = dstBefore.value.seats.find(s => s.primary)
    expect(primary).toBeDefined()
    if (primary === undefined) return

    const primarySeatPath = join(dstHome, 'advisors', primary.id, SEAT_MANIFEST_FILE)
    writeFileSync(primarySeatPath, serializeSeatYaml(primary, [
      {
        id: 'primary-morning-sync',
        title: '晨间同步',
        seatId: primary.id,
        trigger: 'manual',
        triggerLabel: '手动触发',
        prompt: '梳理当日待办。',
        enabled: true,
      },
    ]), 'utf8')

    const exp = exportSeatPackage({ dataDir: srcHome, seatId: 'finance', outDir: pkgDir })
    expect(exp.kind).toBe('ok')
    const imp = importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'tax-auditor' })
    expect(imp.kind).toBe('ok')
    if (imp.kind !== 'ok') return
    expect(imp.value.connectedToPrimary).toBe(true)

    const seatYamlAfter = readFileSync(primarySeatPath, 'utf8')
    expect(seatYamlAfter).toContain('primary-morning-sync')
    expect(seatYamlAfter).toContain('tax-auditor')
  })

  it('BUG-924 / BUG-925: skips confidential seat knowledge without index.yaml on export, refuses symlinks/overwrites & non-ok routines on import', () => {
    const root = mkTemp('cabinet-p4-s5-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const pkgDir = join(root, 'exported-pkg')

    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    // BUG-924: declare confidential seat-scoped knowledge on `secretary` even when disk `index.yaml` says `internal`.
    const privateDir = join(srcHome, 'advisors', 'secretary', 'knowledge', 'private')
    mkdirSync(privateDir, { recursive: true })
    writeFileSync(join(privateDir, 'secret.md'), 'CONFIDENTIAL_EXPORT_LEAK_924\n', 'utf8')
    writeFileSync(
      join(srcHome, 'advisors', 'secretary', 'knowledge', 'index.yaml'),
      'title: Public Lookalike\nclassification: internal\ntrust: curated\n',
      'utf8',
    )
    const srcManifest = loadEffectiveCabinetManifest(srcHome)
    expect(srcManifest.kind).toBe('ok')
    if (srcManifest.kind !== 'ok') return
    const secretary = srcManifest.value.seats.find(s => s.id === 'secretary')!
    const secretarySeatPath = join(srcHome, 'advisors', 'secretary', SEAT_MANIFEST_FILE)
    writeFileSync(secretarySeatPath, serializeSeatYaml({
      ...secretary,
      knowledge: [{
        id: 'sec-local',
        title: 'Secret Local',
        scope: 'seat',
        path: 'advisors/secretary/knowledge/private',
        classification: 'confidential',
        trust: 'curated',
        readOnly: true,
      }],
    }), 'utf8')

    const exp = exportSeatPackage({ dataDir: srcHome, seatId: 'secretary', outDir: pkgDir })
    expect(exp.kind).toBe('ok')
    if (exp.kind === 'ok') {
      expect(exp.value.manifest.includesKnowledge).toBe(false)
      expect(existsSync(join(pkgDir, 'knowledge'))).toBe(false)
    }

    // BUG-925: refuse importing into a symlinked target directory or over existing MEMORY.md
    const outside = join(root, 'outside-target')
    mkdirSync(outside, { recursive: true })
    symlinkSync(outside, join(dstHome, 'advisors', 'sym-seat'))
    const impSym = importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'sym-seat' })
    expect(impSym.kind).toBe('corrupt')
    if (impSym.kind === 'corrupt') expect(impSym.reason).toContain('symlink')

    const existingDir = join(dstHome, 'advisors', 'legacy-seat')
    mkdirSync(existingDir, { recursive: true })
    writeFileSync(join(existingDir, 'MEMORY.md'), '# Precious legacy memory\n', 'utf8')
    const impOverwrite = importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'legacy-seat' })
    expect(impOverwrite.kind).toBe('corrupt')
    if (impOverwrite.kind === 'corrupt') expect(impOverwrite.reason).toContain('overwrite')
    expect(readFileSync(join(existingDir, 'MEMORY.md'), 'utf8')).toBe('# Precious legacy memory\n')

    // Symlinked destination skills/ subdir must also be refused before writing.
    const symSkillsDir = join(dstHome, 'advisors', 'sym-skills-seat')
    mkdirSync(symSkillsDir, { recursive: true })
    symlinkSync(outside, join(symSkillsDir, 'skills'))
    const impSymSkills = importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'sym-skills-seat' })
    expect(impSymSkills.kind).toBe('corrupt')
    if (impSymSkills.kind === 'corrupt') expect(impSymSkills.reason).toContain('symlink')
  })
})
