/**
 * Round-5 S3 knowledge residuals (BUG-855/856/857/860):
 * 855 deep knowledge docs must not be hidden by a silent default depth cap;
 * 856 two collections sharing one normalized root must not self-exclude;
 * 857 a one-character CJK query must hit the FTS/fallback index;
 * 860 importSeatPackage must rewrite scope:seat knowledge paths to the new seat id.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  bootstrapCabinetHome,
  cloneSeatSafe,
  exportSeatPackage,
  importSeatPackage,
  loadEffectiveCabinetManifest,
  resolveSeatKnowledgeCollections,
  saveCabinetManifest,
  walkKnowledgeDirectoryTree,
  writeSeatYaml,
  type SeatSpec,
} from 'cabinet-core'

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

const CHIEF: SeatSpec = {
  id: 'chief', displayName: 'Chief', roleSummary: 'r', preset: 'cabinet-general', clearance: 'confidential',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'C', color: '#0891b2',
}

function writeSingleIndex(kb: string): void {
  writeFileSync(join(kb, 'index.yaml'), 'id: handbook\ntitle: Handbook\nclassification: internal\ntrust: curated\n', 'utf8')
}

describe('Round-5 S3 BUG-855 knowledge walk depth cap', () => {
  function setupDepthTree(): { dataDir: string; kb: string; seven: string } {
    const root = tempRoot('r5-855-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    const six = join(kb, ...['a', 'b', 'c', 'd', 'e', 'f'], 'six.md')
    const seven = join(kb, ...['a', 'b2', 'c', 'd', 'e', 'f', 'g'], 'seven.md')
    mkdirSync(dirname(six), { recursive: true })
    mkdirSync(dirname(seven), { recursive: true })
    writeFileSync(six, '# six\n\nDEPTH_SIX_TOKEN\n', 'utf8')
    writeFileSync(seven, '# seven\n\nDEPTH_SEVEN_TOKEN\n', 'utf8')
    writeSingleIndex(kb)
    return { dataDir, kb, seven }
  }

  it('值域: 7 层文档计入 docCount 并可检索', async () => {
    const { dataDir } = setupDepthTree()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    expect(cols.find(c => c.id === 'handbook')?.docCount).toBe(2)
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: 'DEPTH_SEVEN_TOKEN', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })

  it('表示: 显式 maxDepth 仍限制遍历', () => {
    const { kb } = setupDepthTree()
    const seen: string[] = []
    walkKnowledgeDirectoryTree(kb, { maxDepth: 2, onFile: (full) => { seen.push(full) } })
    expect(seen).toHaveLength(0)
    const all: string[] = []
    walkKnowledgeDirectoryTree(kb, { onFile: (full) => { all.push(full) } })
    expect(all.some(f => f.endsWith('seven.md'))).toBe(true)
  })

  it('表示与边界: 相对路径根也能被索引检索命中深度文档', async () => {
    const { kb } = setupDepthTree()
    const cols = resolveSeatKnowledgeCollections({
      dataDir: dirname(dirname(kb)),
      seat: { ...CHIEF, knowledge: [{ id: 'kb', title: 'KB', scope: 'mount', path: relative(process.cwd(), kb), classification: 'internal', trust: 'curated' }] },
      includeTopics: false,
    })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: 'DEPTH_SEVEN_TOKEN', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })

  it('时序: 深文档加入后重新搜索可命中', async () => {
    const root = tempRoot('r5-855-time-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    writeSingleIndex(kb)
    writeFileSync(join(kb, 'flat.md'), '# flat\n\nFLAT_TOKEN\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    expect((await idx.search({ query: 'FLAT_TOKEN', collections: cols })).hits.length).toBeGreaterThan(0)
    const deep = join(kb, ...['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'deep.md')
    mkdirSync(dirname(deep), { recursive: true })
    writeFileSync(deep, '# deep\n\nDEEP_NEW_TOKEN\n', 'utf8')
    const cols2 = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    expect((await idx.search({ query: 'DEEP_NEW_TOKEN', collections: cols2 })).hits.length).toBeGreaterThan(0)
  })
})

describe('Round-5 S3 BUG-856 duplicate collection roots self-exclude', () => {
  function setupDupRoot(): string {
    const root = tempRoot('r5-856-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), [
      'collections:',
      '  - id: handbook',
      '    title: Handbook',
      '    path: .',
      '    classification: internal',
      '    trust: curated',
      '  - id: handbook-alias',
      '    title: Handbook alias',
      '    path: ./',
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(kb, 'guide.md'), '# Guide\n\nDUPLICATE_ROOT_TOKEN\n', 'utf8')
    return dataDir
  }

  it('值域: 同根两个集合都不再被自排除', () => {
    const dataDir = setupDupRoot()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    for (const id of ['handbook', 'handbook-alias']) {
      const col = cols.find(c => c.id === id)
      expect(col?.excludedRoots ?? []).toEqual([])
    }
  })

  it('表示: 同根别名拼写（. 与 ./）同判可检索', async () => {
    const dataDir = setupDupRoot()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: 'DUPLICATE_ROOT_TOKEN', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })

  it('时序: 同根冲突元数据取最严并合并 untrustedFiles', () => {
    const root = tempRoot('r5-856-strict-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), [
      'collections:',
      '  - id: pub',
      '    title: Pub',
      '    path: .',
      '    classification: public',
      '    trust: curated',
      '  - id: secret',
      '    title: Secret',
      '    path: ./',
      '    classification: confidential',
      '    trust: external-untrusted',
      '    untrustedFiles:',
      '      - guide.md',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(kb, 'guide.md'), '# Guide\n\nSECRET_SAME_ROOT_TOKEN\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    expect(cols.every(c => c.classification === 'confidential')).toBe(true)
    expect(cols.every(c => c.trust === 'external-untrusted')).toBe(true)
    const internal = resolveSeatKnowledgeCollections({ dataDir, seat: { ...CHIEF, clearance: 'internal' } })
    expect(internal).toHaveLength(0)
  })

  it('时序: 加第二个同根条目后搜索仍命中', async () => {
    const dataDir = setupDupRoot()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    expect(cols.filter(c => c.id === 'handbook' || c.id === 'handbook-alias').length).toBe(2)
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    expect((await idx.search({ query: 'DUPLICATE_ROOT_TOKEN', collections: cols })).hits.length).toBeGreaterThan(0)
  })
})

describe('Round-5 S3 BUG-857 single-char CJK query', () => {
  function setupCjk(): string {
    const root = tempRoot('r5-857-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    writeFileSync(join(kb, 'tax.md'), '# 税制\n\n增值税改革要点。\n', 'utf8')
    writeSingleIndex(kb)
    return dataDir
  }

  it('值域: 单字 CJK 查询命中', async () => {
    const dataDir = setupCjk()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: '税', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })

  it('表示: 多字 CJK 与英文查询不受影响', async () => {
    const dataDir = setupCjk()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    expect((await idx.search({ query: '增值税', collections: cols })).hits.length).toBeGreaterThan(0)
    expect((await idx.search({ query: '税制', collections: cols })).hits.length).toBeGreaterThan(0)
    expect((await idx.search({ query: 'nonexistenttoken', collections: cols })).hits.length).toBe(0)
  })

  it('时序: 重建索引后单字查询仍命中', async () => {
    const dataDir = setupCjk()
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: CHIEF })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    await idx.search({ query: '税', collections: cols })
    idx.rebuild()
    const res = await idx.search({ query: '税', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })
})

describe('Round-5 S3 BUG-860 sibling: cloneSeatSafe drops seat knowledge when cloning', () => {
  it('邻格: 克隆席位丢弃 seat-scope 知识声明（克隆不拷知识文件）', () => {
    const source: SeatSpec = {
      ...CHIEF,
      knowledge: [{
        id: 'research-memos', title: 'Research memos', scope: 'seat',
        path: 'advisors/chief/knowledge', classification: 'internal', trust: 'curated',
      }],
    }
    const cloned = cloneSeatSafe(source, { id: 'clone', displayName: 'Clone', dropSeatKnowledge: true })
    expect(cloned.knowledge ?? []).toHaveLength(0)
    const kept = cloneSeatSafe(source, { id: 'clone2', displayName: 'Clone2' })
    expect(kept.knowledge).toHaveLength(1)
  })
})

describe('Round-5 S3 BUG-860 importSeatPackage keeps source knowledge path', () => {
  it('值域: 导入后 seat-scope 知识集合仍可解析', () => {
    const root = tempRoot('r5-860-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const pkgDir = join(root, 'pkg')
    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    const loaded = loadEffectiveCabinetManifest(srcHome)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    const research = loaded.value.seats.find(s => s.id === 'research')
    expect(research).toBeDefined()
    if (research === undefined) return
    const withKb = loaded.value.seats.map(s => s.id === 'research'
      ? {
        ...s,
        knowledge: [{
          id: 'research-memos', title: 'Research memos', scope: 'seat' as const,
          path: 'advisors/research/knowledge', classification: 'internal' as const, trust: 'curated' as const,
        }],
      }
      : s)
    saveCabinetManifest(srcHome, { ...loaded.value, seats: withKb }, loaded.value.revision)
    writeSeatYaml(srcHome, withKb.find(s => s.id === 'research')!)
    mkdirSync(join(srcHome, 'advisors', 'research', 'knowledge'), { recursive: true })
    writeFileSync(join(srcHome, 'advisors', 'research', 'knowledge', 'memo.md'), '# memo\n\nIMPORTED_860_TOKEN\n', 'utf8')
    expect(exportSeatPackage({ dataDir: srcHome, seatId: 'research', outDir: pkgDir }).kind).toBe('ok')
    expect(importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'market-analyst' }).kind).toBe('ok')
    const dstManifest = loadEffectiveCabinetManifest(dstHome)
    expect(dstManifest.kind).toBe('ok')
    if (dstManifest.kind !== 'ok') return
    const imported = dstManifest.value.seats.find(s => s.id === 'market-analyst')
    expect(imported).toBeDefined()
    if (imported === undefined) return
    const resolved = resolveSeatKnowledgeCollections({ dataDir: dstHome, seat: imported })
    expect(resolved.some(c => c.id === 'research-memos')).toBe(true)
    expect(existsSync(join(dstHome, 'advisors', 'market-analyst', 'knowledge', 'memo.md'))).toBe(true)
  })

  it('表示: 只重写旧席前缀、shared scope 路径不动', () => {
    const root = tempRoot('r5-860-repr-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const pkgDir = join(root, 'pkg')
    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    const loaded = loadEffectiveCabinetManifest(srcHome)
    if (loaded.kind !== 'ok') return
    const withKb = loaded.value.seats.map(s => s.id === 'research'
      ? {
        ...s,
        knowledge: [{
          id: 'research-memos', title: 'Research memos', scope: 'seat' as const,
          path: 'advisors/research/knowledge/sub', classification: 'internal' as const, trust: 'curated' as const,
        }, {
          id: 'shared-notes', title: 'Shared notes', scope: 'shared' as const,
          path: 'shared/knowledge', classification: 'internal' as const, trust: 'curated' as const,
        }],
      }
      : s)
    saveCabinetManifest(srcHome, { ...loaded.value, seats: withKb }, loaded.value.revision)
    writeSeatYaml(srcHome, withKb.find(s => s.id === 'research')!)
    mkdirSync(join(srcHome, 'advisors', 'research', 'knowledge', 'sub'), { recursive: true })
    writeFileSync(join(srcHome, 'advisors', 'research', 'knowledge', 'sub', 'memo.md'), '# memo\n', 'utf8')
    expect(exportSeatPackage({ dataDir: srcHome, seatId: 'research', outDir: pkgDir }).kind).toBe('ok')
    expect(importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'market-analyst' }).kind).toBe('ok')
    const dstManifest = loadEffectiveCabinetManifest(dstHome)
    if (dstManifest.kind !== 'ok') return
    const imported = dstManifest.value.seats.find(s => s.id === 'market-analyst')
    expect(imported?.knowledge?.[0]?.path).toBe('advisors/market-analyst/knowledge/sub')
    expect(imported?.knowledge?.find(k => k.id === 'shared-notes')?.path).toBe('shared/knowledge')
  })

  it('时序: 导入后知识集合可被 kb_search 检索', async () => {
    const root = tempRoot('r5-860-time-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const pkgDir = join(root, 'pkg')
    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    const loaded = loadEffectiveCabinetManifest(srcHome)
    if (loaded.kind !== 'ok') return
    const withKb = loaded.value.seats.map(s => s.id === 'research'
      ? {
        ...s,
        knowledge: [{
          id: 'research-memos', title: 'Research memos', scope: 'seat' as const,
          path: 'advisors/research/knowledge', classification: 'internal' as const, trust: 'curated' as const,
        }],
      }
      : s)
    saveCabinetManifest(srcHome, { ...loaded.value, seats: withKb }, loaded.value.revision)
    writeSeatYaml(srcHome, withKb.find(s => s.id === 'research')!)
    mkdirSync(join(srcHome, 'advisors', 'research', 'knowledge'), { recursive: true })
    writeFileSync(join(srcHome, 'advisors', 'research', 'knowledge', 'memo.md'), '# memo\n\nIMPORTED_860_TIME_TOKEN\n', 'utf8')
    expect(exportSeatPackage({ dataDir: srcHome, seatId: 'research', outDir: pkgDir }).kind).toBe('ok')
    expect(importSeatPackage({ dataDir: dstHome, packageDir: pkgDir, newSeatId: 'market-analyst' }).kind).toBe('ok')
    const dstManifest = loadEffectiveCabinetManifest(dstHome)
    if (dstManifest.kind !== 'ok') return
    const imported = dstManifest.value.seats.find(s => s.id === 'market-analyst')
    if (imported === undefined) return
    const cols = resolveSeatKnowledgeCollections({ dataDir: dstHome, seat: imported })
    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: 'IMPORTED_860_TIME_TOKEN', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })
})
