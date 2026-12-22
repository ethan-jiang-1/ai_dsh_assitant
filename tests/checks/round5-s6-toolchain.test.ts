/**
 * Round-5 S6 toolchain / scaffold hardening:
 * 867 backlog:history slug traversal; 869 import-seat corrupt routines; 870 e2e-world symlink isolation;
 * 871 init-seat --primary second primary; 872 sweep unknown flags.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootstrapCabinetHome,
  exportSeatPackage,
  importSeatPackage,
  loadEffectiveCabinetManifest,
  loadRoutines,
  scaffoldPackDirectory,
  scaffoldSeatFiles,
} from 'cabinet-core'
import { lookupBacklogHistory } from '../../tools/maintenance/backlog-history.ts'
import { createE2eRunHome } from '../../tools/dev/e2e-world.ts'
import { normalizeSweepArgv } from '../../tools/maintenance/sweep.ts'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_PACK_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('Round-5 S6 BUG-867 backlog history slug traversal', () => {
  function fixture(): string {
    const root = tempRoot('r5-867-')
    mkdirSync(join(root, '_backlog', 'issues'), { recursive: true })
    mkdirSync(join(root, 'docs'), { recursive: true })
    writeFileSync(join(root, 'docs', 'target.md'), 'SECRET_OUTSIDE_BACKLOG\n', 'utf8')
    writeFileSync(join(root, '_backlog', 'issues', '261222-sample.md'), '# sample\n', 'utf8')
    return root
  }

  it('BUG-867 值域: slug 穿越被拒', () => {
    const root = fixture()
    expect(lookupBacklogHistory({ repoRoot: root, query: '../../docs/target' }).found).toBe(false)
  })

  it('BUG-867 表示: 非法 slug 与合法 slug 同判', () => {
    const root = fixture()
    expect(lookupBacklogHistory({ repoRoot: root, query: '261222-sample' }).found).toBe(true)
    expect(lookupBacklogHistory({ repoRoot: root, query: '../issues/261222-sample' }).found).toBe(false)
    expect(lookupBacklogHistory({ repoRoot: root, query: 'a/../b' }).found).toBe(false)
  })

  it('BUG-867 时序: 合法查询仍可还原', () => {
    const root = fixture()
    const res = lookupBacklogHistory({ repoRoot: root, query: '261222-sample' })
    expect(res.found).toBe(true)
    if (res.found) expect(res.content).toContain('# sample')
  })
})

describe('Round-5 S6 BUG-869 import-seat corrupt routines', () => {
  function fixture(seatId: string): { homeB: string; pkg: string } {
    const root = tempRoot('r5-869-')
    const homeA = join(root, 'home-a')
    const homeB = join(root, 'home-b')
    const pkg = join(root, 'pkg')
    bootstrapCabinetHome({ dataDir: homeA, deskDir: join(root, 'desk-a'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: homeB, deskDir: join(root, 'desk-b'), showcaseSeedDir: DEFAULT_PACK_DIR })
    expect(exportSeatPackage({ dataDir: homeA, seatId, outDir: pkg }).kind).toBe('ok')
    return { homeB, pkg }
  }

  it('BUG-869 值域: 损坏 routines 时导入 fail-closed', () => {
    const { homeB, pkg } = fixture('finance')
    writeFileSync(join(homeB, 'shared', 'routines.json'), '{ definitely not json', 'utf8')
    const res = importSeatPackage({ dataDir: homeB, packageDir: pkg, newSeatId: 'finance-copy' })
    expect(res.kind).toBe('corrupt')
    expect(loadRoutines(homeB).kind).toBe('corrupt')
    const manifest = loadEffectiveCabinetManifest(homeB)
    expect(manifest.kind === 'ok' && manifest.value.seats.some(s => s.id === 'finance-copy')).toBe(false)
  })

  it('BUG-869 表示: 无 routine 的导入不触碰损坏账本', () => {
    const { homeB, pkg } = fixture('secretary')
    writeFileSync(join(homeB, 'shared', 'routines.json'), '{ definitely not json', 'utf8')
    const res = importSeatPackage({ dataDir: homeB, packageDir: pkg, newSeatId: 'secretary-copy' })
    expect(res.kind).toBe('ok')
    expect(loadRoutines(homeB).kind).toBe('corrupt')
    expect(readFileSync(join(homeB, 'shared', 'routines.json'), 'utf8')).toContain('definitely not json')
  })

  it('BUG-869 时序: 拒绝时不留半成品', () => {
    const { homeB, pkg } = fixture('finance')
    writeFileSync(join(homeB, 'shared', 'routines.json'), '{ definitely not json', 'utf8')
    expect(importSeatPackage({ dataDir: homeB, packageDir: pkg, newSeatId: 'finance-copy' }).kind).toBe('corrupt')
    expect(existsSync(join(homeB, 'advisors', 'finance-copy'))).toBe(false)
    expect(readFileSync(join(homeB, 'shared', 'routines.json'), 'utf8')).toBe('{ definitely not json')
  })
})

describe('Round-5 S6 BUG-870 e2e-world symlink isolation', () => {
  it('BUG-870 值域: 符号链 runs 指向 harness-home 时拒绝', () => {
    const base = tempRoot('r5-870-')
    mkdirSync(join(base, 'harness-home'), { recursive: true })
    writeFileSync(join(base, 'harness-home', 'USER_SENTINEL.txt'), 'do not touch\n', 'utf8')
    mkdirSync(join(base, 'e2e'), { recursive: true })
    symlinkSync(join(base, 'harness-home'), join(base, 'e2e', 'runs'), 'dir')
    expect(() => createE2eRunHome('symlink-probe', base)).toThrow()
  })

  it('BUG-870 表示: 符号链与真实目录不同判', () => {
    const okBase = tempRoot('r5-870-repr-')
    mkdirSync(join(okBase, 'harness-home'), { recursive: true })
    mkdirSync(join(okBase, 'e2e', 'runs'), { recursive: true })
    expect(() => createE2eRunHome('real-dir', okBase)).not.toThrow()
    const linkBase = tempRoot('r5-870-repr-link-')
    mkdirSync(join(linkBase, 'harness-home'), { recursive: true })
    mkdirSync(join(linkBase, 'e2e'), { recursive: true })
    const other = tempRoot('r5-870-other-')
    symlinkSync(other, join(linkBase, 'e2e', 'runs'), 'dir')
    expect(() => createE2eRunHome('link-other', linkBase)).toThrow()
  })

  it('BUG-870 时序: 拒绝后 harness-home 不被写入', () => {
    const base = tempRoot('r5-870-time-')
    mkdirSync(join(base, 'harness-home'), { recursive: true })
    writeFileSync(join(base, 'harness-home', 'USER_SENTINEL.txt'), 'do not touch\n', 'utf8')
    mkdirSync(join(base, 'e2e'), { recursive: true })
    symlinkSync(join(base, 'harness-home'), join(base, 'e2e', 'runs'), 'dir')
    expect(() => createE2eRunHome('symlink-probe', base)).toThrow()
    expect(readdirSync(join(base, 'harness-home'))).toEqual(['USER_SENTINEL.txt'])
  })
})

describe('Round-5 S6 BUG-871 init-seat --primary second primary', () => {
  it('BUG-871 值域: 已有 primary 时 --primary 被拒', () => {
    const root = tempRoot('r5-871-')
    const packDir = join(root, 'pack')
    cpSync(DEFAULT_PACK_DIR, packDir, { recursive: true })
    const res = scaffoldSeatFiles({
      packDir, id: 'deputy', displayName: 'Deputy', preset: 'cabinet-general', primary: true,
    })
    expect(res.kind).toBe('corrupt')
  })

  it('BUG-871 值域: 仅 organization.primarySeatId 也足以拒绝', () => {
    const packDir = tempRoot('r5-871-org-')
    mkdirSync(packDir, { recursive: true })
    writeFileSync(join(packDir, 'pack.yaml'), 'schemaVersion: 1\nid: p\norganization:\n  primarySeatId: chief\nseats: [chief]\n', 'utf8')
    const res = scaffoldSeatFiles({ packDir, id: 'deputy', displayName: 'Deputy', preset: 'cabinet-general', primary: true })
    expect(res.kind).toBe('corrupt')
  })

  it('BUG-871 值域: 仅 seat.yaml primary:true 也足以拒绝', () => {
    const packDir = tempRoot('r5-871-seat-')
    mkdirSync(join(packDir, 'advisors', 'chief'), { recursive: true })
    writeFileSync(join(packDir, 'pack.yaml'), 'schemaVersion: 1\nid: p\nseats: [chief]\n', 'utf8')
    writeFileSync(join(packDir, 'advisors', 'chief', 'seat.yaml'), 'id: chief\nprimary: true\n', 'utf8')
    const res = scaffoldSeatFiles({ packDir, id: 'deputy', displayName: 'Deputy', preset: 'cabinet-general', primary: true })
    expect(res.kind).toBe('corrupt')
  })

  it('BUG-871 时序: scaffoldPackDirectory force 换 primary 仍成功', () => {
    const root = tempRoot('r5-871-force-')
    const packDir = join(root, 'pack')
    cpSync(DEFAULT_PACK_DIR, packDir, { recursive: true })
    const res = scaffoldPackDirectory({ targetDir: packDir, id: 'replacement', primarySeatId: 'lead', force: true })
    expect(res.kind).toBe('ok')
  })

  it('BUG-871 表示: 无 primary 的 pack 可设 primary', () => {
    const packDir = tempRoot('r5-871-ok-')
    const res = scaffoldSeatFiles({
      packDir, id: 'lead', displayName: 'Lead', preset: 'cabinet-general', primary: true,
    })
    expect(res.kind).toBe('ok')
  })

  it('BUG-871 时序: 拒绝后不留半成品', () => {
    const root = tempRoot('r5-871-time-')
    const packDir = join(root, 'pack')
    cpSync(DEFAULT_PACK_DIR, packDir, { recursive: true })
    const before = readFileSync(join(packDir, 'pack.yaml'), 'utf8')
    expect(scaffoldSeatFiles({
      packDir, id: 'deputy', displayName: 'Deputy', preset: 'cabinet-general', primary: true,
    }).kind).toBe('corrupt')
    expect(existsSync(join(packDir, 'advisors', 'deputy', 'seat.yaml'))).toBe(false)
    expect(readFileSync(join(packDir, 'pack.yaml'), 'utf8')).toBe(before)
  })
})

describe('Round-5 S6 BUG-872 sweep argv strictness', () => {
  it('BUG-872 值域: 未知 flag 与等号写法', () => {
    expect(normalizeSweepArgv(['--bogus-flag']).ok).toBe(false)
    const accepted = normalizeSweepArgv(['--min-age-minutes=0', '--keep=whatever'])
    expect(accepted.ok).toBe(true)
  })

  it('BUG-872 表示: 等号与空格写法同判', () => {
    const equals = normalizeSweepArgv(['--min-age-minutes=0', '--keep=whatever', '--root=/tmp/x'])
    const spaced = normalizeSweepArgv(['--min-age-minutes', '0', '--keep', 'whatever', '--root', '/tmp/x'])
    expect(equals.ok && equals.argv).toEqual(spaced.ok ? spaced.argv : null)
  })

  it('BUG-872 值域: 值不能用下一个 flag 顶替', () => {
    expect(normalizeSweepArgv(['--keep', '--apply']).ok).toBe(false)
    expect(normalizeSweepArgv(['--root', '--bogus-flag']).ok).toBe(false)
  })

  it('BUG-872 时序: 未知 flag 退出 2 不执行清扫', () => {
    const out = spawnSync(process.execPath, ['--import', 'tsx/esm', 'tools/maintenance/sweep.ts', '--bogus-flag'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 60_000,
    })
    expect(out.status).toBe(2)
  })
})
