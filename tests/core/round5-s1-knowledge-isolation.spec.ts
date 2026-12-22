/**
 * Round-5 S1 (BUG-852/853/854/868) knowledge isolation and seat export regressions.
 *
 * BUG-852: a present-but-wrong-shape `collections` key must fail closed, not fall back to the
 *          permissive single-collection internal/curated defaults.
 * BUG-853: a backslash-spelled collection path must not lose the untrustedFiles registration.
 * BUG-854: source slug digest must use the full source coordinate, not the last two dirs + leaf.
 * BUG-868: exporting a seat into a reused non-empty outDir must be refused, not merged.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  bootstrapCabinetHome,
  exportSeatPackage,
  fileTrustForCollection,
  resolveKnowledgeIngestTarget,
  resolveSeatKnowledgeCollections,
  slugifyIngestSource,
  type SeatSpec,
} from 'cabinet-core'
import { ingestFileIntoKnowledgeDir } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_PACK_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')

const roots: string[] = []
const indexes: CabinetKnowledgeIndex[] = []
afterEach(() => {
  for (const idx of indexes.splice(0)) idx.close()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

const EXT_SEAT: SeatSpec = {
  id: 'research', displayName: 'Research', roleSummary: 'r', preset: 'cabinet-external', clearance: 'internal',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'R', color: '#0891b2',
}
const GEN_SEAT: SeatSpec = {
  ...EXT_SEAT, id: 'chief', displayName: 'Chief', preset: 'cabinet-general', clearance: 'confidential',
}
const SECRET = 'SECRET_MALFORMED_COLLECTIONS_852'
const TOKEN = 'alpha-beta-gamma-852'

function writeMalformedKb(dataDir: string, index: string): void {
  const kb = join(dataDir, 'shared', 'knowledge')
  mkdirSync(join(kb, 'secret'), { recursive: true })
  writeFileSync(join(kb, 'index.yaml'), index, 'utf8')
  writeFileSync(join(kb, 'secret', 'memo.md'), `# Secret\n\n${SECRET} ${TOKEN}\n`, 'utf8')
}

describe('Round-5 S1 BUG-852 malformed collections shape fail-closed', () => {
  it('BUG-852 值域: collections 非数组形状锁死整份 index', () => {
    const root = tempRoot('r5-852-value-')
    const dataDir = join(root, 'cabinet')
    writeMalformedKb(dataDir, 'collections:\n  id: sec\n  title: Sec\n  path: secret\n  classification: confidential\n  trust: curated\n')
    expect(resolveSeatKnowledgeCollections({ dataDir, seat: EXT_SEAT })).toHaveLength(0)
    const chief = resolveSeatKnowledgeCollections({ dataDir, seat: GEN_SEAT })
    expect(chief).toHaveLength(1)
    expect(chief[0]?.classification).toBe('confidential')
    expect(chief[0]?.trust).toBe('external-untrusted')
  })

  it('BUG-852 表示: 对象与字符串形状同判锁死', () => {
    const root = tempRoot('r5-852-repr-')
    const objectShape = join(root, 'a', 'cabinet')
    const stringShape = join(root, 'b', 'cabinet')
    writeMalformedKb(objectShape, 'collections:\n  id: sec\n  title: Sec\n  path: secret\n  classification: confidential\n  trust: curated\n')
    writeMalformedKb(stringShape, 'collections: "secret"\n')
    expect(resolveSeatKnowledgeCollections({ dataDir: objectShape, seat: EXT_SEAT })).toHaveLength(0)
    expect(resolveSeatKnowledgeCollections({ dataDir: stringShape, seat: EXT_SEAT })).toHaveLength(0)
  })

  it('BUG-852 时序: external 席不再命中锁死 index', async () => {
    const root = tempRoot('r5-852-time-')
    const dataDir = join(root, 'cabinet')
    writeMalformedKb(dataDir, 'collections:\n  id: sec\n  title: Sec\n  path: secret\n  classification: confidential\n  trust: curated\n')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: EXT_SEAT })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: TOKEN, collections: cols })
    expect(res.hits).toHaveLength(0)
  })

  it('BUG-852 表示: ingest 目标解析拒绝未知 enum', () => {
    const root = tempRoot('r5-852-enum-')
    const dataDir = join(root, 'cabinet')
    writeMalformedKb(dataDir, 'collections:\n  - id: sec\n    title: Sec\n    path: secret\n    classification: confidental\n    trust: curated\n')
    expect(resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' }).ok).toBe(false)
  })

  it('BUG-852 值域: ingest 目标解析拒绝非数组 collections', () => {
    const root = tempRoot('r5-852-ingest-')
    const dataDir = join(root, 'cabinet')
    writeMalformedKb(dataDir, 'collections:\n  id: sec\n  title: Sec\n  path: secret\n  classification: confidential\n  trust: curated\n')
    const res = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' })
    expect(res.ok).toBe(false)
  })
})

describe('Round-5 S1 BUG-853 backslash collection path keeps untrustedFiles', () => {
  function setupBackslashKb(): { dataDir: string; kb: string; colDir: string; src: string; target: string } {
    const root = tempRoot('r5-853-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    const colDir = join(kb, 'market', 'docs')
    mkdirSync(colDir, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), [
      'collections:',
      '  - id: mkt',
      '    title: Market docs',
      "    path: 'market\\docs'",
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(colDir, 'report.md'), '# Report\n\nORIGINAL_853\n', 'utf8')
    const src = join(root, 'deliverables', 'ext-deliverable', 'report.md')
    mkdirSync(dirname(src), { recursive: true })
    writeFileSync(src, '# Report\n\nEXTERNAL_UNTRUSTED_853\n', 'utf8')
    const res = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: colDir,
      indexDir: kb,
      indexEntryId: 'mkt',
      fileName: 'report.md',
      sourceCoordinate: src,
      indexMeta: { id: 'mkt', title: 'Market docs', description: '', classification: 'internal', trust: 'external-untrusted' },
    })
    return { dataDir, kb, colDir, src, target: res.targetAbsPath }
  }

  it('BUG-853 值域: 反斜杠集合路径的 untrustedFiles 留在根内', () => {
    const { kb, target } = setupBackslashKb()
    const yaml = readFileSync(join(kb, 'index.yaml'), 'utf8')
    expect(yaml).not.toContain('../market/docs/')
    expect(yaml).toContain('untrustedFiles')
    expect(yaml).toContain(target.split('/').pop() ?? '')
  })

  it('BUG-853 表示: 反斜杠与正斜杠集合路径同判', () => {
    const { dataDir, target } = setupBackslashKb()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: GEN_SEAT })
    const col = cols.find(c => c.id === 'mkt')
    expect(col).toBeDefined()
    expect(fileTrustForCollection(col!, target)).toBe('external-untrusted')
  })

  it('BUG-853 时序: 反斜杠集合入库后重新发现仍不可信', () => {
    const { dataDir, target } = setupBackslashKb()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: GEN_SEAT })
    const col = cols.find(c => c.id === 'mkt')
    expect(col?.untrustedFiles.length).toBeGreaterThan(0)
    expect(fileTrustForCollection(col!, target)).toBe('external-untrusted')
  })
})

describe('Round-5 S1 BUG-854 source slug digest collision', () => {
  function setup(): { root: string; kb: string; aFile: string; bFile: string; meta: Record<string, unknown> } {
    const root = tempRoot('r5-854-')
    const kb = join(root, 'shared', 'knowledge')
    const aFile = join(root, 'deliverables', '2026-12-18-alpha', 'reports', 'final', 'report.md')
    const bFile = join(root, 'deliverables', '2026-12-19-beta', 'reports', 'final', 'report.md')
    for (const [dir, token] of [[join(root, 'deliverables', '2026-12-18-alpha'), 'ALPHA_PAYLOAD_854'], [join(root, 'deliverables', '2026-12-19-beta'), 'BETA_PAYLOAD_854']] as const) {
      mkdirSync(join(dir, 'reports', 'final'), { recursive: true })
      writeFileSync(join(dir, 'reports', 'final', 'report.md'), `# Report\n\n${token}\n`, 'utf8')
    }
    mkdirSync(kb, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), 'id: handbook\ntitle: Handbook\nclassification: internal\ntrust: curated\n', 'utf8')
    const meta = { id: 'handbook', title: 'Handbook', description: 'Handbook', classification: 'internal', trust: 'curated' }
    return { root, kb, aFile, bFile, meta }
  }

  it('BUG-854 值域: 完整坐标参与 digest', () => {
    const { root, aFile, bFile } = setup()
    expect(slugifyIngestSource(aFile, '', root)).not.toBe(slugifyIngestSource(bFile, '', root))
    expect(slugifyIngestSource(aFile, '', root)).toBe(slugifyIngestSource(aFile, '', root))
    // Desk-anchored absolute/relative parity for the same coordinate.
    expect(slugifyIngestSource('/desk/deliverables/2026-12-20-alpha/report.md', '', '/desk'))
      .toBe(slugifyIngestSource('deliverables/2026-12-20-alpha/report.md', '', '/desk'))
    // A nested directory named like an old anchor must not discard the bundle prefix.
    expect(slugifyIngestSource('/desk/deliverables/2026-12-18-alpha/inbox/report.md', '', '/desk'))
      .not.toBe(slugifyIngestSource('/desk/deliverables/2026-12-19-beta/inbox/report.md', '', '/desk'))
    // Non-desk sources (authorizedDirs) that merely contain an inbox segment stay distinct.
    expect(slugifyIngestSource('/tmp/x/team-a/inbox/report.md', '', '/desk'))
      .not.toBe(slugifyIngestSource('/tmp/x/team-b/inbox/report.md', '', '/desk'))
  })

  it('BUG-854 表示: 符号链 desk 根的绝对/相对拼写同 slug', () => {
    const root = tempRoot('r5-854-symlink-')
    const realDesk = join(root, 'realdesk')
    mkdirSync(join(realDesk, 'deliverables', '2026-alpha'), { recursive: true })
    writeFileSync(join(realDesk, 'deliverables', '2026-alpha', 'report.md'), '# Report\n', 'utf8')
    const linkDesk = join(root, 'linkdesk')
    symlinkSync(realDesk, linkDesk, 'dir')
    expect(slugifyIngestSource(join(linkDesk, 'deliverables', '2026-alpha', 'report.md'), '', linkDesk))
      .toBe(slugifyIngestSource(join(realDesk, 'deliverables', '2026-alpha', 'report.md'), '', linkDesk))
  })

  it('BUG-854 表示: 末两级相同的前缀差异不再撞 slug', () => {
    const { root, aFile, bFile } = setup()
    expect(slugifyIngestSource(aFile, '', root).includes('report')).toBe(true)
    expect(slugifyIngestSource(bFile, '', root).includes('report')).toBe(true)
    expect(slugifyIngestSource(aFile, '', root)).not.toBe(slugifyIngestSource(bFile, '', root))
  })

  it('BUG-854 时序: 异源同名不互覆', () => {
    const { root, kb, aFile, bFile, meta } = setup()
    const a = ingestFileIntoKnowledgeDir({ sourceCanonicalPath: aFile, targetDir: kb, fileName: 'report.md', sourceCoordinate: aFile, sourceAnchor: root, indexMeta: meta as never })
    const b = ingestFileIntoKnowledgeDir({ sourceCanonicalPath: bFile, targetDir: kb, fileName: 'report.md', sourceCoordinate: bFile, sourceAnchor: root, indexMeta: meta as never })
    expect(a.targetAbsPath).not.toBe(b.targetAbsPath)
    expect(existsSync(a.targetAbsPath)).toBe(true)
    expect(existsSync(b.targetAbsPath)).toBe(true)
    expect(readFileSync(a.targetAbsPath, 'utf8')).toContain('ALPHA_PAYLOAD_854')
    expect(readFileSync(b.targetAbsPath, 'utf8')).toContain('BETA_PAYLOAD_854')
  })
})

describe('Round-5 S1 BUG-868 export-seat reused non-empty outDir', () => {
  function bootHomes(): { root: string; homeA: string; homeB: string } {
    const root = tempRoot('r5-868-')
    const homeA = join(root, 'home-a')
    const homeB = join(root, 'home-b')
    bootstrapCabinetHome({ dataDir: homeA, deskDir: join(root, 'desk-a'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: homeB, deskDir: join(root, 'desk-b'), showcaseSeedDir: DEFAULT_PACK_DIR })
    return { root, homeA, homeB }
  }

  it('BUG-868 值域: 非空 outDir 拒绝导出', () => {
    const { root, homeA } = bootHomes()
    const fresh = join(root, 'fresh-out')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir: fresh }).kind).toBe('ok')
    const nonEmpty = join(root, 'non-empty')
    mkdirSync(nonEmpty, { recursive: true })
    writeFileSync(join(nonEmpty, 'stray.txt'), 'stray', 'utf8')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir: nonEmpty }).kind).toBe('corrupt')
    const empty = join(root, 'empty')
    mkdirSync(empty, { recursive: true })
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir: empty }).kind).toBe('ok')
    const aFile = join(root, 'not-a-dir')
    writeFileSync(aFile, 'x', 'utf8')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir: aFile }).kind).toBe('corrupt')
    const dirOnly = join(root, 'dir-only')
    mkdirSync(join(dirOnly, 'nested'), { recursive: true })
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir: dirOnly }).kind).toBe('corrupt')
  })

  it('BUG-868 表示: 复用 outDir 不再静默合并', () => {
    const { root, homeA } = bootHomes()
    const outDir = join(root, 'reuse')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir }).kind).toBe('ok')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'secretary', outDir }).kind).toBe('corrupt')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'secretary', outDir: join(root, 'reuse-2') }).kind).toBe('ok')
  })

  it('BUG-868 时序: 拒绝导出且旧包不被新包污染', () => {
    const { root, homeA } = bootHomes()
    mkdirSync(join(homeA, 'advisors', 'secretary', 'skills', 'secret-skill'), { recursive: true })
    writeFileSync(join(homeA, 'advisors', 'secretary', 'skills', 'secret-skill', 'SKILL.md'),
      '---\nname: secret-skill\ndescription: SECRETARIAT_PRIVATE_SKILL\n---\nDo not leak.\n', 'utf8')
    const outDir = join(root, 'out')
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'secretary', outDir }).kind).toBe('ok')
    const snapshotTree = (dir: string, prefix = ''): Record<string, string> => {
      const out: Record<string, string> = {}
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
        if (entry.isDirectory()) Object.assign(out, snapshotTree(join(dir, entry.name), rel))
        else out[rel] = readFileSync(join(dir, entry.name), 'utf8')
      }
      return out
    }
    const before = snapshotTree(outDir)
    expect(exportSeatPackage({ dataDir: homeA, seatId: 'finance', outDir }).kind).toBe('corrupt')
    expect(snapshotTree(outDir)).toEqual(before)
    expect(existsSync(join(outDir, 'skills', 'secret-skill', 'SKILL.md'))).toBe(true)
    expect(readdirSync(outDir).sort()).toContain('seat.yaml')
    expect(readFileSync(join(outDir, 'seat.yaml'), 'utf8')).toContain('secretary')
  })
})
