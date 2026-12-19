/**
 * Round-1 S10 regressions: skill frontmatter fail-closed tiers/seats + symlink rejection (BUG-701)
 * and corrupt .pack-lock.json preserves evidence and blocks reseeding on every boot (BUG-706).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootstrapCabinetHome,
  parseSkillFrontmatterMeta,
  scanSkillDirectoryEntries,
  type SeatSpec,
} from 'cabinet-core'

const PACK_DIR = resolve(import.meta.dirname, '..', '..', 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
const base = join(process.cwd(), 'runtime', 'tmp', 'vitest', 'round1-s10')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})
function tempRoot(prefix: string): string {
  mkdirSync(base, { recursive: true })
  const root = mkdtempSync(join(base, prefix))
  dirs.push(root)
  return root
}

const seat: SeatSpec = {
  id: 's10', displayName: 'S10', roleSummary: 'test', preset: 'cabinet-general', clearance: 'confidential',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'S', color: '#111111',
}

function skillMd(extraMeta: string): string {
  return ['---', 'name: test-skill', 'description: A test skill', 'metadata:', extraMeta, '---', 'body'].join('\n')
}

describe('Round-1 S10 skill and pack-lock regressions', () => {
  it('BUG-701: explicit invalid tiers or empty seats reject the skill instead of widening visibility', () => {
    expect(parseSkillFrontmatterMeta(skillMd('  tiers:\n    - cabinet-seald'))).toBeUndefined()
    expect(parseSkillFrontmatterMeta(skillMd('  tiers: []'))).toBeUndefined()
    expect(parseSkillFrontmatterMeta(skillMd('  seats: []'))).toBeUndefined()
    const plain = parseSkillFrontmatterMeta(skillMd('  title: Fine'))
    expect(plain).toBeDefined()
    expect(plain?.tiers).toBeUndefined()
    expect(plain?.seats).toBeUndefined()
  })

  it('BUG-701: scanSkillDirectoryEntries rejects symlinked skill files and directories', () => {
    const root = tempRoot('skills-')
    const skills = join(root, 'skills')
    mkdirSync(join(skills, 'real-skill'), { recursive: true })
    writeFileSync(join(skills, 'real-skill', 'SKILL.md'), skillMd('  title: Real'), 'utf8')
    symlinkSync(join(skills, 'real-skill', 'SKILL.md'), join(skills, 'linked-file.md'))
    mkdirSync(join(root, 'outside-skill'), { recursive: true })
    writeFileSync(join(root, 'outside-skill', 'SKILL.md'), skillMd('  title: Outside'), 'utf8')
    symlinkSync(join(root, 'outside-skill'), join(skills, 'linked-dir'))

    const res = scanSkillDirectoryEntries(skills, {
      rootKind: 'shared', source: 'custom', rank: 300, seat, checkSeatAllowlist: true,
    })
    expect(res.active.map(e => e.meta.name)).toEqual(['test-skill'])
    expect(res.filteredOut.some(f => /symbolic link/u.test(f.reason))).toBe(true)
  })

  it('BUG-706: a corrupt .pack-lock.json stays in place and blocks reseeding on the second boot too', () => {
    const root = tempRoot('lock-')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: PACK_DIR })
    const deleted = join(dataDir, 'shared', 'commitments.md')
    unlinkSync(deleted)
    const lockPath = join(dataDir, '.pack-lock.json')
    writeFileSync(lockPath, '{corrupt', 'utf8')

    expect(() => bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: PACK_DIR })).toThrow()
    expect(readFileSync(lockPath, 'utf8')).toBe('{corrupt')
    expect(() => bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: PACK_DIR })).toThrow()
    expect(readFileSync(lockPath, 'utf8')).toBe('{corrupt')
    expect(() => readFileSync(deleted)).toThrow()
  })
})
