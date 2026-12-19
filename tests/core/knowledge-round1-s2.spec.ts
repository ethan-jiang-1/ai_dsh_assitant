/**
 * Round-1 S2 regressions: knowledge index trust / nested collection leak / explicit scope
 * boundaries / YAML fail-closed / multi-collection collision / foreign sqlite (BUG-676, 677,
 * 678, 688, 689, 702).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  discoverKnowledgeDirectory,
  fileTrustForCollection,
  isForbiddenAuthorizedDir,
  matchKnowledgeCollectionPath,
  resolveSeatKnowledgeCollections,
  slugifyIngestSource,
  type ResolvedKnowledgeCollection,
  type SeatSpec,
} from 'cabinet-core'
import { ingestFileIntoKnowledgeDir } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/round1-s2', import.meta.url))
const roots: string[] = []
function tempRoot(prefix: string): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const dir = mkdtempSync(join(TMP_BASE, prefix))
  roots.push(dir)
  return dir
}
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

const EXT_SEAT: SeatSpec = {
  id: 'research', displayName: 'Research', roleSummary: 'r', preset: 'cabinet-external', clearance: 'internal',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'R', color: '#0891b2',
}
const GEN_SEAT: SeatSpec = { ...EXT_SEAT, id: 'chief', displayName: 'Chief', preset: 'cabinet-general', clearance: 'confidential' }

function discoverShared(dataDir: string) {
  return discoverKnowledgeDirectory(dataDir, {
    defaultId: 'shared-knowledge', defaultTitle: 'S', defaultDescription: '',
    scope: 'shared', relDir: 'shared/knowledge',
    defaultClassification: 'internal', defaultTrust: 'curated',
  })
}

describe('Round-1 S2 knowledge isolation', () => {
  it('BUG-676: multi-collection untrustedFiles are written and read against the collection root', () => {
    const root = tempRoot('676-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    const market = join(kb, 'market')
    mkdirSync(market, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), [
      'collections:',
      '  - id: market',
      '    title: Market',
      '    path: market',
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    const src = join(root, 'brief.md')
    writeFileSync(src, '# Brief\nEXTERNAL_BRIEF_676\n', 'utf8')
    const res = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src, targetDir: market, indexDir: kb, indexEntryId: 'market',
      fileName: 'brief.md', sourceCoordinate: 'deliverables/2026-12-19-a',
      indexMeta: { id: 'market', title: 'Market', description: '', classification: 'internal', trust: 'external-untrusted' },
    })
    const cols = discoverShared(dataDir)
    const col = cols.find(c => c.id === 'market')
    expect(col).toBeDefined()
    expect(col?.untrustedFiles).toContain(res.targetAbsPath)
    expect(col ? fileTrustForCollection(col, res.targetAbsPath) : 'missing').toBe('external-untrusted')
  })

  it('BUG-677: nested confidential collections are excluded from the parent collection and not searchable by external seats', async () => {
    const root = tempRoot('677-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(join(kb, 'secret'), { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), [
      'collections:',
      '  - id: pub',
      '    title: Pub',
      '    path: .',
      '    classification: public',
      '    trust: curated',
      '  - id: sec',
      '    title: Sec',
      '    path: secret',
      '    classification: confidential',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(kb, 'poll-notes.md'), 'PUBLIC_NOTES_677\n', 'utf8')
    writeFileSync(join(kb, 'secret', 'payroll.md'), 'TOP_SECRET_PAYROLL_998877\n', 'utf8')

    const extCols = resolveSeatKnowledgeCollections({ dataDir, seat: EXT_SEAT })
    expect(extCols.some(c => c.id === 'sec')).toBe(false)
    const pub = extCols.find(c => c.id === 'pub')
    expect(pub?.excludedRoots).toContain(join(kb, 'secret'))
    expect(matchKnowledgeCollectionPath(join(kb, 'secret', 'payroll.md'), extCols).matched).toBe(false)

    const idx = new CabinetKnowledgeIndex(':memory:')
    try {
      const secretHits = await idx.search({ query: 'TOP_SECRET_PAYROLL_998877', collections: extCols })
      expect(secretHits.hits).toEqual([])
      const publicHits = await idx.search({ query: 'PUBLIC_NOTES_677', collections: extCols })
      expect(publicHits.hits.length).toBeGreaterThan(0)
      const genCols = resolveSeatKnowledgeCollections({ dataDir, seat: GEN_SEAT })
      const genHits = await idx.search({ query: 'TOP_SECRET_PAYROLL_998877', collections: genCols })
      expect(genHits.hits.some(h => h.collectionId === 'sec')).toBe(true)
    } finally {
      idx.close()
    }
  })

  it('BUG-678: protected subtree roots are forbidden and explicit shared/seat scopes cannot escape their roots', () => {
    const root = tempRoot('678-')
    const userHome = join(root, 'home')
    const dshHome = join(userHome, '.dsh')
    const dataDir = join(dshHome, 'cabinet')
    mkdirSync(join(dataDir, 'shared', 'knowledge', 'safe'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'research', 'knowledge'), { recursive: true })
    const boundaries = { userHome, dshHome, dataDir }
    expect(isForbiddenAuthorizedDir(join(dataDir, 'shared'), boundaries)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(dataDir, 'advisors'), boundaries)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(dataDir, 'shared', 'confidential'), boundaries)).toBeDefined()

    const seat: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [{
        id: 'leak', title: 'Leak', scope: 'shared', path: 'shared/confidential',
        classification: 'public', trust: 'curated', readOnly: true,
      }],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(cols.some(c => c.id === 'leak')).toBe(false)

    // BUG-678(b): an explicit declaration must keep the disk-side untrustedFiles for the same root.
    mkdirSync(join(dataDir, 'advisors', 'research', 'knowledge'), { recursive: true })
    writeFileSync(join(dataDir, 'advisors', 'research', 'knowledge', 'index.yaml'), [
      'id: research-knowledge',
      'title: R',
      'classification: internal',
      'trust: curated',
      'untrustedFiles:',
      '  - u.md',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(dataDir, 'advisors', 'research', 'knowledge', 'u.md'), 'UNTRUSTED_678\n', 'utf8')
    const seat2: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [{
        id: 'research-knowledge', title: 'R', scope: 'seat', path: 'advisors/research/knowledge',
        classification: 'internal', trust: 'curated', readOnly: true,
      }],
    }
    const cols2 = resolveSeatKnowledgeCollections({ dataDir, seat: seat2 })
    const declared = cols2.find(c => c.id === 'research-knowledge')
    expect(declared).toBeDefined()
    expect(declared?.untrustedFiles).toContain(join(dataDir, 'advisors', 'research', 'knowledge', 'u.md'))
    expect(declared ? fileTrustForCollection(declared, join(dataDir, 'advisors', 'research', 'knowledge', 'u.md')) : 'missing')
      .toBe('external-untrusted')
  })

  it('BUG-688: special filenames round-trip YAML and an unparseable index.yaml is fail-closed', () => {
    const root = tempRoot('688-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    const src = join(root, 'q4-secret.md')
    writeFileSync(src, 'TOP SECRET Q4 MERGER\n', 'utf8')
    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src, targetDir: kb, fileName: '{q4-secret.md',
      indexMeta: { id: 'shared-knowledge', title: 'S', description: 'd', classification: 'confidential', trust: 'external-untrusted' },
    })
    const cols = discoverShared(dataDir)
    expect(cols[0]?.classification).toBe('confidential')
    expect(cols[0]?.trust).toBe('external-untrusted')
    expect(cols[0]?.untrustedFiles.length).toBeGreaterThan(0)

    writeFileSync(join(kb, 'index.yaml'), 'collections: [unclosed\n', 'utf8')
    const broken = discoverShared(dataDir)
    expect(broken).toHaveLength(1)
    expect(broken[0]?.classification).toBe('confidential')
    expect(broken[0]?.trust).toBe('external-untrusted')
    expect(broken[0]?.docCount).toBeGreaterThan(0)
  })

  it('BUG-689: a multi-collection name collision stays inside its subcollection and README slugs differ per bundle', () => {
    const root = tempRoot('689-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    const market = join(kb, 'market')
    mkdirSync(market, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), [
      'collections:',
      '  - id: market',
      '    title: Market',
      '    path: market',
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    const a = join(root, 'a.md'); writeFileSync(a, 'AAA_689\n', 'utf8')
    const b = join(root, 'b.md'); writeFileSync(b, 'BBB_689\n', 'utf8')
    const first = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: a, targetDir: market, indexDir: kb, indexEntryId: 'market',
      fileName: 'README.md', sourceCoordinate: 'deliverables/2026-12-19-alpha', indexMeta: { id: 'market', title: 'Market', description: '', classification: 'internal', trust: 'curated' },
    })
    const second = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: b, targetDir: market, indexDir: kb, indexEntryId: 'market',
      fileName: 'README.md', sourceCoordinate: 'deliverables/2026-12-20-beta', indexMeta: { id: 'market', title: 'Market', description: '', classification: 'internal', trust: 'curated' },
    })
    expect(first.targetAbsPath.startsWith(market)).toBe(true)
    expect(second.targetAbsPath.startsWith(market)).toBe(true)
    expect(slugifyIngestSource('/desk/deliverables/2026-12-19-alpha/README.md'))
      .not.toBe(slugifyIngestSource('/desk/deliverables/2026-12-20-beta/README.md'))
  })

  it('BUG-702: CabinetKnowledgeIndex never deletes a foreign SQLite database', async () => {
    const root = tempRoot('702-')
    const foreign = join(root, 'foreign.db')
    const seed = new DatabaseSync(foreign)
    seed.exec("CREATE TABLE foreign_data(x TEXT); INSERT INTO foreign_data VALUES ('KEEP_ME');")
    seed.close()
    const colDir = join(root, 'col')
    mkdirSync(colDir, { recursive: true })
    writeFileSync(join(colDir, 'a.md'), 'hello foreign world\n', 'utf8')
    const collection: ResolvedKnowledgeCollection = {
      id: 'c1', title: 'C1', description: '', scope: 'shared', path: 'col', rootPath: colDir,
      classification: 'internal', trust: 'curated', untrustedFiles: [], readOnly: true, docCount: 1, source: 'discovered',
    }
    const idx = new CabinetKnowledgeIndex(foreign)
    try {
      const res = await idx.search({ query: 'hello', collections: [collection] })
      expect(res.hits.length).toBeGreaterThan(0)
    } finally {
      idx.close()
    }
    const check = new DatabaseSync(foreign)
    const tables = (check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(r => r.name)
    const row = check.prepare('SELECT x FROM foreign_data').get() as { x: string } | undefined
    check.close()
    expect(tables).toContain('foreign_data')
    expect(row?.x).toBe('KEEP_ME')
  })
})
