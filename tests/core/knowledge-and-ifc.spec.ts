import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  checkHardGuardSync,
  cloneSeatSafe,
  renderKnowledgeCatalog,
  resolveSeatKnowledgeCollections,
  validateKnowledgeCollection,
  type SeatSpec,
} from 'cabinet-core'

const tempDirs: string[] = []
const indexes: CabinetKnowledgeIndex[] = []

afterEach(() => {
  for (const idx of indexes.splice(0)) idx.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const SEALED_SEAT: SeatSpec = {
  id: 'finance',
  displayName: '财务与数据官',
  roleSummary: '财务测算与核算',
  preset: 'cabinet-sealed',
  clearance: 'confidential',
  canDispatch: false,
  canConsult: [],
  authorizedDirs: [],
  skills: ['project-economics'],
  badge: '财',
  color: '#d97706',
}

const EXTERNAL_SEAT: SeatSpec = {
  id: 'research',
  displayName: '调研与情报官',
  roleSummary: '外部调研',
  preset: 'cabinet-external',
  clearance: 'internal',
  canDispatch: false,
  canConsult: [],
  authorizedDirs: [],
  skills: ['market-sizing'],
  badge: '研',
  color: '#0891b2',
}

describe('P3 Knowledge Collections & Refined Lite-IFC (core)', () => {
  it('validates knowledge collection schemas and enforces external/internal physical ceilings', () => {
    const okInternal = validateKnowledgeCollection(
      {
        id: 'industry-reports',
        title: '行业公开报告',
        scope: 'shared',
        path: 'shared/knowledge/reports',
        classification: 'internal',
        trust: 'external-untrusted',
      },
      'cabinet-external',
      'internal',
      'research',
    )
    expect(okInternal.kind).toBe('ok')

    const deniedConf = validateKnowledgeCollection(
      {
        id: 'board-secrets',
        title: '董事会机密',
        scope: 'seat',
        path: 'advisors/research/knowledge',
        classification: 'confidential',
        trust: 'curated',
      },
      'cabinet-external',
      'internal',
      'research',
    )
    expect(deniedConf.kind).toBe('corrupt')

    const deniedTraversal = validateKnowledgeCollection(
      {
        id: 'escape',
        title: '越界路径',
        scope: 'shared',
        path: '../secrets',
        classification: 'public',
        trust: 'curated',
      },
      'cabinet-general',
      'confidential',
      'chief',
    )
    expect(deniedTraversal.kind).toBe('corrupt')

    // Safe clone strips local mounts and confidential collections when target is internal/external
    const sourceWithKb: SeatSpec = {
      ...SEALED_SEAT,
      knowledge: [
        { id: 'local-mount', title: '本地目录', scope: 'mount', path: '/tmp/local-kb', classification: 'internal', trust: 'curated', readOnly: true },
        { id: 'secret-kb', title: '机密准则', scope: 'seat', path: 'advisors/finance/knowledge', classification: 'confidential', trust: 'curated', readOnly: true },
        { id: 'public-kb', title: '公共规范', scope: 'shared', path: 'shared/knowledge', classification: 'public', trust: 'curated', readOnly: true },
      ],
    }
    const clonedExternal = cloneSeatSafe(sourceWithKb, {
      id: 'ext-clone',
      displayName: '外联克隆',
      preset: 'cabinet-external',
      clearance: 'internal',
    })
    expect(clonedExternal.knowledge?.map(k => k.id)).toEqual(['public-kb'])
  })

  it('resolves shared, seat, mount, and topics collections while hard-enforcing read-only & clearance in checkHardGuardSync', () => {
    const root = mkTemp('cabinet-p3-kb-')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(root, 'desk')
    const mountDir = join(root, 'external-ref')
    mkdirSync(join(dataDir, 'shared', 'knowledge'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'finance', 'knowledge'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'finance', 'topics'), { recursive: true })
    mkdirSync(deskDir, { recursive: true })
    mkdirSync(mountDir, { recursive: true })

    writeFileSync(
      join(dataDir, 'shared', 'knowledge', 'index.yaml'),
      'id: handbook\ntitle: 协同规范\nclassification: internal\ntrust: curated\n',
      'utf8',
    )
    writeFileSync(join(dataDir, 'shared', 'knowledge', 'rules.md'), '# 交付规范\n所有结论须附带行号。\n', 'utf8')
    writeFileSync(
      join(dataDir, 'advisors', 'finance', 'knowledge', 'index.yaml'),
      'id: finance-rules\ntitle: 财务口径\nclassification: confidential\ntrust: curated\n',
      'utf8',
    )
    writeFileSync(join(dataDir, 'advisors', 'finance', 'knowledge', 'margin.md'), '# 毛利率红线\n项目毛利率不得低于 35%。\n', 'utf8')
    writeFileSync(join(dataDir, 'advisors', 'finance', 'topics', 'q3.md'), '# Q3 现金流\n回款周期需控制在 45 天内。\n', 'utf8')
    writeFileSync(join(mountDir, 'public-benchmark.md'), '# 行业对标\n公开市场基准毛利率 28%。\n', 'utf8')

    const researchWithMount: SeatSpec = {
      ...EXTERNAL_SEAT,
      knowledge: [{
        id: 'bench',
        title: '公开对标库',
        scope: 'mount',
        path: mountDir,
        classification: 'public',
        trust: 'external-untrusted',
        readOnly: true,
      }],
    }

    const financeCols = resolveSeatKnowledgeCollections({ dataDir, seat: SEALED_SEAT, includeTopics: true })
    expect(financeCols.map(c => c.id)).toEqual(['handbook', 'finance-rules', 'seat-topics'])

    const researchCols = resolveSeatKnowledgeCollections({ dataDir, seat: researchWithMount, includeTopics: true })
    expect(researchCols.map(c => c.id)).toEqual(['handbook', 'bench'])
    expect(renderKnowledgeCatalog(researchCols)).toContain('`handbook`')
    expect(renderKnowledgeCatalog(researchCols)).toContain('`bench`')
    expect(renderKnowledgeCatalog(researchCols)).not.toContain('finance-rules')

    const guardCtx = {
      dshHome: join(root, 'dsh'),
      userHome: root,
      dataDir,
      deskDir,
      confidentialDir: join(dataDir, 'shared', 'confidential'),
      seat: researchWithMount,
      sessionCwd: deskDir,
      knowledgeCollections: researchCols,
    }
    // External seat CAN read its mounted public knowledge collection
    expect(checkHardGuardSync(guardCtx, 'read_document', { file_path: join(mountDir, 'public-benchmark.md') })).toBeUndefined()
    // External seat CANNOT write to a read-only knowledge collection
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(mountDir, 'public-benchmark.md'), content: 'tamper' })).toContain('拒绝原因')
    // Sealed seat ALSO cannot write into read-only shared/knowledge
    const sealedGuardCtx = { ...guardCtx, seat: SEALED_SEAT, knowledgeCollections: financeCols }
    expect(checkHardGuardSync(sealedGuardCtx, 'write', { file_path: join(dataDir, 'shared', 'knowledge', 'rules.md'), content: 'tamper' })).toContain('只读')
  })

  it('indexes Chinese & English docs in lazy SQLite FTS5, folds topics/, and self-heals on DB corruption', async () => {
    const root = mkTemp('cabinet-p3-fts-')
    const dataDir = join(root, 'cabinet')
    const dbPath = join(root, 'cache', 'kb-index.db')
    mkdirSync(join(dataDir, 'shared', 'knowledge'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'finance', 'knowledge'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'finance', 'topics'), { recursive: true })

    writeFileSync(
      join(dataDir, 'shared', 'knowledge', 'index.yaml'),
      'id: handbook\ntitle: 协同规范\nclassification: internal\ntrust: curated\n',
      'utf8',
    )
    writeFileSync(
      join(dataDir, 'shared', 'knowledge', 'delivery.md'),
      '# 交付标准\n\nL2 正式交付包必须通过 verify_deliverable 算术与引用门禁。\n',
      'utf8',
    )
    writeFileSync(
      join(dataDir, 'advisors', 'finance', 'knowledge', 'index.yaml'),
      'id: finance-rules\ntitle: 财务红线\nclassification: confidential\ntrust: curated\n',
      'utf8',
    )
    writeFileSync(
      join(dataDir, 'advisors', 'finance', 'knowledge', 'margin.md'),
      '# 毛利率核算\n\n云服务项目毛利率底线为 42%，低于该阈值必须触发高管审批。\n',
      'utf8',
    )
    writeFileSync(
      join(dataDir, 'advisors', 'finance', 'topics', 'cashflow.md'),
      '# Q4 现金流备忘\n\n重点盯防大客户账期拉长导致的现金流缺口。\n',
      'utf8',
    )

    const idx = new CabinetKnowledgeIndex(dbPath)
    indexes.push(idx)
    const financeCols = resolveSeatKnowledgeCollections({ dataDir, seat: SEALED_SEAT, includeTopics: true })

    // Chinese query recalls confidential finance rule with accurate line range
    const marginRes = await idx.search({ query: '毛利率底线', collections: financeCols })
    expect(marginRes.backend).toBe('sqlite-fts5')
    expect(marginRes.hits.length).toBeGreaterThanOrEqual(1)
    expect(marginRes.hits[0]!.collectionId).toBe('finance-rules')
    expect(marginRes.hits[0]!.classification).toBe('confidential')
    expect(marginRes.hits[0]!.snippet).toContain('42%')
    expect(marginRes.hits[0]!.lineStart).toBeGreaterThanOrEqual(1)

    // Folded seat topics/ also recalls seamlessly
    const topicRes = await idx.search({ query: '大客户账期', collections: financeCols })
    expect(topicRes.hits.some(h => h.collectionId === 'seat-topics' && h.relativePath === 'cashflow.md')).toBe(true)

    // Corrupt the derived DB on disk and verify a fresh index self-heals automatically
    idx.close()
    writeFileSync(dbPath, 'NOT_A_VALID_SQLITE_FILE_CORRUPTED_BYTES', 'utf8')
    const recovered = new CabinetKnowledgeIndex(dbPath)
    indexes.push(recovered)
    const afterCorrupt = await recovered.search({ query: 'verify_deliverable', collections: financeCols })
    expect(afterCorrupt.backend).toBe('sqlite-fts5')
    expect(afterCorrupt.hits.some(h => h.collectionId === 'handbook')).toBe(true)
  })
})
