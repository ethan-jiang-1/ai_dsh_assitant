import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  buildFrozenPromptSnapshot,
  checkHardGuardSync,
  cloneSeatSafe,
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
    expect(financeCols.map(c => c.id)).toEqual(['handbook', 'finance-rules', 'finance-topics'])

    const researchCols = resolveSeatKnowledgeCollections({ dataDir, seat: researchWithMount, includeTopics: true })
    expect(researchCols.map(c => c.id)).toEqual(['handbook', 'bench'])
    const researchSnap = buildFrozenPromptSnapshot({ dataDir, deskDir, seat: researchWithMount, knowledgeCollections: researchCols })
    expect(researchSnap).toContain('`handbook`')
    expect(researchSnap).toContain('`bench`')
    expect(researchSnap).not.toContain('finance-rules')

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

    // Folded seat topics/ also recalls seamlessly under seat-scoped collection id
    const topicRes = await idx.search({ query: '大客户账期', collections: financeCols })
    expect(topicRes.hits.some(h => h.collectionId === 'finance-topics' && h.relativePath === 'cashflow.md')).toBe(true)

    // Corrupt the derived DB on disk and verify a fresh index self-heals automatically
    idx.close()
    writeFileSync(dbPath, 'NOT_A_VALID_SQLITE_FILE_CORRUPTED_BYTES', 'utf8')
    const recovered = new CabinetKnowledgeIndex(dbPath)
    indexes.push(recovered)
    const afterCorrupt = await recovered.search({ query: 'verify_deliverable', collections: financeCols })
    expect(afterCorrupt.backend).toBe('sqlite-fts5')
    expect(afterCorrupt.hits.some(h => h.collectionId === 'handbook')).toBe(true)
  })

  it('isolates seat topics and colliding custom collection IDs in shared SQLite index by root_path & abs_path', async () => {
    const root = mkTemp('cabinet-b639-iso-')
    const dataDir = join(root, 'cabinet')
    const dbPath = join(root, 'cache', 'kb-index.db')
    const finTopics = join(dataDir, 'advisors', 'finance', 'topics')
    const resTopics = join(dataDir, 'advisors', 'research', 'topics')
    // BUG-783: `scope: mount` shares the `authorizedDirs` fence, so the advisors/ tree is a
    // private-seat boundary and can no longer be mounted. Keep the colliding custom collections
    // outside the cabinet data dir (this test still pins BUG-639's shared-index isolation).
    const finCustom = join(root, 'custom-kb', 'finance')
    const resCustom = join(root, 'custom-kb', 'research')
    for (const d of [finTopics, resTopics, finCustom, resCustom]) mkdirSync(d, { recursive: true })

    // Identical filenames, byte lengths, and mtimes across sealed finance vs external research
    const finContent = '# Secrets\nBOARD_PRIVATE_MARGIN_778899\n'
    const resPublic = '# Public\nMARKET_BENCHMARK_OPEN_112233\n'
    expect(Buffer.byteLength(finContent)).toBe(Buffer.byteLength(resPublic))
    const sameTime = new Date('2026-12-13T00:00:00Z')
    const pairs = [
      [finTopics, finContent],
      [resTopics, resPublic],
      [finCustom, finContent],
      [resCustom, resPublic],
    ] as const
    for (const [dir, content] of pairs) {
      const p = join(dir, 'note.md')
      writeFileSync(p, content, 'utf8')
      utimesSync(p, sameTime, sameTime)
    }

    const finCols = resolveSeatKnowledgeCollections({
      dataDir,
      seat: {
        ...SEALED_SEAT,
        knowledge: [{
          id: 'shared-collision',
          title: 'Finance Custom',
          scope: 'mount',
          path: finCustom,
          classification: 'confidential',
          trust: 'curated',
          readOnly: true,
        }],
      },
      includeTopics: true,
    })
    const resCols = resolveSeatKnowledgeCollections({
      dataDir,
      seat: {
        ...EXTERNAL_SEAT,
        knowledge: [{
          id: 'shared-collision',
          title: 'Research Custom',
          scope: 'mount',
          path: resCustom,
          classification: 'public',
          trust: 'curated',
          readOnly: true,
        }],
      },
      includeTopics: true,
    })

    const idx = new CabinetKnowledgeIndex(dbPath)
    indexes.push(idx)

    // 1. Sealed seat indexes its topics & colliding custom ID first
    const finHit = await idx.search({ query: 'BOARD_PRIVATE_MARGIN_778899', collections: finCols })
    expect(finHit.backend).toBe('sqlite-fts5')
    expect(finHit.hits.length).toBeGreaterThanOrEqual(2)

    // 2. External seat querying the sealed token MUST get 0 hits; querying its own returns ONLY research-scoped hits
    const leakAttempt = await idx.search({ query: 'BOARD_PRIVATE_MARGIN_778899', collections: resCols })
    expect(leakAttempt.hits).toHaveLength(0)

    const resOwn = await idx.search({ query: 'MARKET_BENCHMARK_OPEN_112233', collections: resCols })
    expect(resOwn.hits.some(h => h.collectionId === 'research-topics' && h.absolutePath === join(resTopics, 'note.md'))).toBe(true)
    expect(resOwn.hits.some(h => h.collectionId === 'shared-collision' && h.absolutePath === join(resCustom, 'note.md'))).toBe(true)
    expect(resOwn.hits.every(h => !h.absolutePath.includes('advisors/finance'))).toBe(true)

    // 3. Alternating back to finance still preserves finance's indexed docs without thrashing
    const finAfter = await idx.search({ query: 'BOARD_PRIVATE_MARGIN_778899', collections: finCols })
    expect(finAfter.hits.some(h => h.collectionId === 'finance-topics' && h.absolutePath === join(finTopics, 'note.md'))).toBe(true)
    expect(finAfter.hits.some(h => h.collectionId === 'shared-collision' && h.absolutePath === join(finCustom, 'note.md'))).toBe(true)
  })

  it('corrupt or hostile XLSX in a KB collection does not wipe kb-index.db or break healthy sibling search', async () => {
    const root = mkTemp('cabinet-b643-kb-')
    const dataDir = join(root, 'cabinet')
    const dbPath = join(root, 'cache', 'kb-index.db')
    const kbDir = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })
    writeFileSync(join(kbDir, 'index.yaml'), 'id: handbook\ntitle: 规范\nclassification: internal\ntrust: curated\n', 'utf8')
    writeFileSync(join(kbDir, 'healthy.md'), '# Healthy Policy\nHEALTHY_SIBLING_TOKEN_42\n', 'utf8')

    // Build minimal stored-ZIP oom.xlsx with hostile r="ZZZZZZ1"
    const xml = Buffer.from('<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="ZZZZZZ1"><v>1</v></c></row></sheetData></worksheet>', 'utf8')
    const name = Buffer.from('xl/worksheets/sheet1.xml', 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(xml.length, 18)
    local.writeUInt32LE(xml.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(xml.length, 20)
    central.writeUInt32LE(xml.length, 24)
    central.writeUInt16LE(name.length, 28)
    const cdStart = local.length + name.length + xml.length
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(1, 8)
    eocd.writeUInt16LE(1, 10)
    eocd.writeUInt32LE(central.length + name.length, 12)
    eocd.writeUInt32LE(cdStart, 16)
    writeFileSync(join(kbDir, 'oom.xlsx'), Buffer.concat([local, name, xml, central, name, eocd]))

    const idx = new CabinetKnowledgeIndex(dbPath)
    indexes.push(idx)
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEALED_SEAT, includeTopics: false })
    const res = await idx.search({ query: 'HEALTHY_SIBLING_TOKEN_42', collections: cols })
    expect(res.backend).toBe('sqlite-fts5')
    expect(existsSync(dbPath)).toBe(true)
    expect(res.hits.some(h => h.relativePath === 'healthy.md')).toBe(true)
  })

  it('cleans stale SQLite rows when a collection becomes empty and rolls back failed sync transactions atomically', async () => {
    const root = mkTemp('cabinet-b976-kb-')
    const dataDir = join(root, 'cabinet')
    const dbPath = join(root, 'cache', 'kb-index.db')
    const kbDir = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })
    writeFileSync(join(kbDir, 'index.yaml'), 'id: handbook\ntitle: 规范\nclassification: internal\ntrust: curated\n', 'utf8')
    const doc1 = join(kbDir, 'doc1.md')
    const doc2 = join(kbDir, 'doc2.md')
    writeFileSync(doc1, '# One\nSTALE_CHECK_TOKEN_976\n', 'utf8')
    writeFileSync(doc2, '# Two\nSTALE_CHECK_TOKEN_976\n', 'utf8')

    const idx = new CabinetKnowledgeIndex(dbPath)
    indexes.push(idx)
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEALED_SEAT, includeTopics: false })

    const initial = await idx.search({ query: 'STALE_CHECK_TOKEN_976', collections: cols })
    expect(initial.hits).toHaveLength(2)

    // Delete all indexable docs and search again -> kb_docs, kb_chunks, kb_chunks_fts MUST be empty.
    rmSync(doc1)
    rmSync(doc2)
    const afterEmpty = await idx.search({ query: 'STALE_CHECK_TOKEN_976', collections: cols })
    expect(afterEmpty.hits).toHaveLength(0)

    const inspectDb = new DatabaseSync(dbPath, { readOnly: true })
    try {
      expect((inspectDb.prepare('SELECT COUNT(*) AS n FROM kb_docs').get() as { n: number }).n).toBe(0)
      expect((inspectDb.prepare('SELECT COUNT(*) AS n FROM kb_chunks').get() as { n: number }).n).toBe(0)
      expect((inspectDb.prepare('SELECT COUNT(*) AS n FROM kb_chunks_fts').get() as { n: number }).n).toBe(0)
    } finally {
      inspectDb.close()
    }

    // (a) Empty never-indexed workspace must NOT eagerly create kb-index.db on disk.
    const emptyRoot = mkTemp('cabinet-b976-empty-')
    const emptyDataDir = join(emptyRoot, 'cabinet')
    const emptyDbPath = join(emptyRoot, 'cache', 'kb-index.db')
    const emptyKbDir = join(emptyDataDir, 'shared', 'knowledge')
    mkdirSync(emptyKbDir, { recursive: true })
    writeFileSync(join(emptyKbDir, 'index.yaml'), 'id: empty\ntitle: 空库\nclassification: internal\ntrust: curated\n', 'utf8')
    const emptyIdx = new CabinetKnowledgeIndex(emptyDbPath)
    indexes.push(emptyIdx)
    const emptyCols = resolveSeatKnowledgeCollections({ dataDir: emptyDataDir, seat: SEALED_SEAT, includeTopics: false })
    const emptyRes = await emptyIdx.search({ query: 'anything', collections: emptyCols })
    expect(emptyRes.hits).toHaveLength(0)
    expect(existsSync(emptyDbPath)).toBe(false)

    // (b) Multi-file mid-loop failure: fail on the 2nd file's kb_docs insert and verify the 1st file
    // AND 2nd file are BOTH rolled back cleanly across kb_docs, kb_chunks, and kb_chunks_fts.
    const doc3 = join(kbDir, 'doc3.md')
    const doc4 = join(kbDir, 'doc4.md')
    writeFileSync(doc3, '# Three\nTX_ATOMIC_TOKEN_976\n', 'utf8')
    writeFileSync(doc4, '# Four\nTX_ATOMIC_TOKEN_976\n', 'utf8')
    const triggerDb = new DatabaseSync(dbPath)
    triggerDb.exec(`
      CREATE TRIGGER fail_second_doc BEFORE INSERT ON kb_docs
      WHEN NEW.rel_path = 'doc4.md'
      BEGIN
        SELECT RAISE(ABORT, 'simulated mid-loop crash');
      END;
    `)
    triggerDb.close()

    const duringCrash = await idx.search({ query: 'TX_ATOMIC_TOKEN_976', collections: cols })
    expect(duringCrash.backend).toBe('lexical-fallback')

    const afterCrashDb = new DatabaseSync(dbPath)
    try {
      expect((afterCrashDb.prepare('SELECT COUNT(*) AS n FROM kb_docs').get() as { n: number }).n).toBe(0)
      expect((afterCrashDb.prepare('SELECT COUNT(*) AS n FROM kb_chunks').get() as { n: number }).n).toBe(0)
      expect((afterCrashDb.prepare('SELECT COUNT(*) AS n FROM kb_chunks_fts').get() as { n: number }).n).toBe(0)
      afterCrashDb.exec('DROP TRIGGER fail_second_doc')
    } finally {
      afterCrashDb.close()
    }

    const healed = await idx.search({ query: 'TX_ATOMIC_TOKEN_976', collections: cols })
    expect(healed.backend).toBe('sqlite-fts5')
    expect(healed.hits.map(h => h.relativePath).sort()).toEqual(['doc3.md', 'doc4.md'])
  })
})
