/**
 * Round-4 R3 knowledge-core regressions (BUG-784, 786, 787, 788, 789, 790, 792, 793, 794).
 *
 * Each `it()` id is referenced verbatim by the bug card's `## 修好定义` / `## 修复落地`.
 * Every test was observed RED on HEAD b25bfd7 before the corresponding minimal fix.
 */
import {
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  chunkDocumentLines,
  discoverKnowledgeDirectory,
  inspectKnowledgeDocumentReadability,
  isSafeRelativeSubpath,
  resolveKnowledgeIngestTarget,
  resolveSeatKnowledgeCollections,
  slugifyIngestSource,
  type SeatSpec,
} from 'cabinet-core'
import { ingestFileIntoKnowledgeDir } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'

const roots: string[] = []
const indexes: CabinetKnowledgeIndex[] = []

afterEach(() => {
  for (const idx of indexes.splice(0)) idx.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

function track(idx: CabinetKnowledgeIndex): CabinetKnowledgeIndex {
  indexes.push(idx)
  return idx
}

const SHARED_DEFAULTS = {
  defaultId: 'shared-knowledge',
  defaultTitle: 'Shared',
  defaultDescription: '',
  scope: 'shared' as const,
  relDir: 'shared/knowledge',
  defaultClassification: 'internal' as const,
  defaultTrust: 'curated' as const,
}

function discoverShared(dataDir: string) {
  return discoverKnowledgeDirectory(dataDir, SHARED_DEFAULTS)
}

const SEAT: SeatSpec = {
  id: 'chief', displayName: 'Chief', roleSummary: 'r', preset: 'cabinet-general', clearance: 'confidential',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'C', color: '#000000',
}

function sharedKb(root: string, indexYaml = 'id: handbook\ntitle: Handbook\nclassification: internal\ntrust: curated\n'): {
  readonly dataDir: string
  readonly kb: string
} {
  const dataDir = join(root, 'cabinet')
  const kb = join(dataDir, 'shared', 'knowledge')
  mkdirSync(kb, { recursive: true })
  writeFileSync(join(kb, 'index.yaml'), indexYaml, 'utf8')
  return { dataDir, kb }
}

const META = {
  id: 'handbook', title: 'Handbook', description: 'Handbook', classification: 'internal' as const, trust: 'curated' as const,
}

describe('Round-4 R3 BUG-784 ingest slug leaf collision', () => {
  it('BUG-784 value: distinct source coordinates sharing a leaf name produce distinct slugs and never overwrite each other', () => {
    const root = tempRoot('r4-784-value-')
    const { kb } = sharedKb(root)
    const alphaDir = join(root, 'deliverables', '2026-12-18-alpha')
    const betaDir = join(root, 'deliverables', '2026-12-19-beta')
    mkdirSync(alphaDir, { recursive: true })
    mkdirSync(betaDir, { recursive: true })
    writeFileSync(join(alphaDir, 'report.md'), '# Alpha report\n\nALPHA_784_PAYLOAD\n', 'utf8')
    writeFileSync(join(betaDir, 'report.md'), '# Beta report\n\nBETA_784_PAYLOAD\n', 'utf8')

    const a = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(alphaDir, 'report.md'), targetDir: kb, fileName: 'report.md',
      sourceCoordinate: join(alphaDir, 'report.md'), indexMeta: META,
    })
    const b = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(betaDir, 'report.md'), targetDir: kb, fileName: 'report.md',
      sourceCoordinate: join(betaDir, 'report.md'), indexMeta: META,
    })

    expect(a.targetAbsPath).not.toBe(b.targetAbsPath)
    expect(existsSync(a.targetAbsPath)).toBe(true)
    expect(existsSync(b.targetAbsPath)).toBe(true)
    expect(readFileSync(a.targetAbsPath, 'utf8')).toContain('ALPHA_784_PAYLOAD')
    expect(readFileSync(b.targetAbsPath, 'utf8')).toContain('BETA_784_PAYLOAD')
    expect(b.supersededRelPath).toBeUndefined()
    expect(existsSync(join(kb, '.archive'))).toBe(false)

    // Same leaf + same immediate parent name, different ancestor directories: still distinct.
    expect(slugifyIngestSource('/x/one/shared/report.md'))
      .not.toBe(slugifyIngestSource('/x/two/shared/report.md'))
    expect(slugifyIngestSource('/x/one/shared/report.md'))
      .not.toBe(slugifyIngestSource('/x/one/other/report.md'))
  })

  it('BUG-784 representation: absolute and relative spellings of the same source coordinate share one slug', () => {
    const absolute = '/desk/deliverables/2026-12-20-alpha/report.md'
    const relative = 'deliverables/2026-12-20-alpha/report.md'
    expect(slugifyIngestSource(absolute)).toBe(slugifyIngestSource(relative))
    expect(slugifyIngestSource('deliverables\\2026-12-20-alpha\\report.md')).toBe(slugifyIngestSource(relative))
    expect(slugifyIngestSource('deliverables/2026-12-20-alpha/report.md?session=a#frag'))
      .toBe(slugifyIngestSource('deliverables/2026-12-20-alpha/report.md?session=a'))
    // A URL query is part of the identity: action URLs differ only by sessionId/seq.
    expect(slugifyIngestSource('api/present.open?sessionId=a&seq=1'))
      .not.toBe(slugifyIngestSource('api/present.open?sessionId=b&seq=2'))
    // No coordinate at all: the old fallback leaf slug is preserved.
    expect(slugifyIngestSource(undefined, 'report.md')).toBe('report')
  })

  it('BUG-784 timing: same-source updates still supersede their own file after a second source shares the leaf', () => {
    const root = tempRoot('r4-784-timing-')
    const { kb } = sharedKb(root)
    const alphaDir = join(root, 'deliverables', 'alpha')
    const betaDir = join(root, 'deliverables', 'beta')
    mkdirSync(alphaDir, { recursive: true })
    mkdirSync(betaDir, { recursive: true })
    const alphaDoc = join(alphaDir, 'report.md')
    writeFileSync(alphaDoc, '# Alpha\n\nALPHA_784_V1\n', 'utf8')
    writeFileSync(join(betaDir, 'report.md'), '# Beta\n\nBETA_784_V1\n', 'utf8')

    const first = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: alphaDoc, targetDir: kb, fileName: 'report.md',
      sourceCoordinate: alphaDoc, indexMeta: META,
    })
    const beta = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(betaDir, 'report.md'), targetDir: kb, fileName: 'report.md',
      sourceCoordinate: join(betaDir, 'report.md'), indexMeta: META,
    })
    expect(beta.targetAbsPath).not.toBe(first.targetAbsPath)

    writeFileSync(alphaDoc, '# Alpha\n\nALPHA_784_V2\n', 'utf8')
    const second = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: alphaDoc, targetDir: kb, fileName: 'report.md',
      sourceCoordinate: alphaDoc, indexMeta: META,
    })
    expect(second.targetAbsPath).toBe(first.targetAbsPath)
    expect(second.supersededRelPath).toBe('report.md')
    expect(readFileSync(second.targetAbsPath, 'utf8')).toContain('ALPHA_784_V2')
    expect(existsSync(beta.targetAbsPath)).toBe(true)
    expect(readFileSync(beta.targetAbsPath, 'utf8')).toContain('BETA_784_V1')
  })
})

describe('Round-4 R3 BUG-786 index.yaml unknown enum fallback', () => {
  it('BUG-786 value: unknown classification or trust enum locks the whole index down (single and collections form)', () => {
    const cases: Array<{ label: string; yaml: string }> = [
      { label: 'classification Confidential', yaml: 'id: kb\ntitle: KB\nclassification: Confidential\ntrust: external-untrusted\n' },
      { label: 'classification secret', yaml: 'id: kb\ntitle: KB\nclassification: secret\ntrust: curated\n' },
      { label: 'trust untrusted', yaml: 'id: kb\ntitle: KB\nclassification: confidential\ntrust: untrusted\n' },
      { label: 'trust external_untrusted', yaml: 'id: kb\ntitle: KB\nclassification: confidential\ntrust: external_untrusted\n' },
      { label: 'classification wrong type', yaml: 'id: kb\ntitle: KB\nclassification: 7\ntrust: curated\n' },
      {
        label: 'collections classification Secret',
        yaml: 'collections:\n  - id: kb\n    title: KB\n    path: .\n    classification: Secret\n    trust: curated\n',
      },
      {
        label: 'collections trust untrusted',
        yaml: 'collections:\n  - id: kb\n    title: KB\n    path: .\n    classification: confidential\n    trust: untrusted\n',
      },
    ]
    for (const c of cases) {
      const root = tempRoot('r4-786-value-')
      const { dataDir, kb } = sharedKb(root, c.yaml)
      writeFileSync(join(kb, 'secret.md'), 'SECRET_786\n', 'utf8')
      const cols = discoverShared(dataDir)
      expect(cols.length, c.label).toBe(1)
      expect(cols[0]?.classification, c.label).toBe('confidential')
      expect(cols[0]?.trust, c.label).toBe('external-untrusted')
    }
  })

  it('BUG-786 representation: missing enum fields keep their documented defaults and valid enums still resolve', () => {
    const root = tempRoot('r4-786-representation-')
    const { dataDir, kb } = sharedKb(root, 'id: kb\ntitle: KB\n')
    writeFileSync(join(kb, 'note.md'), 'NOTE_786\n', 'utf8')
    const defaults = discoverShared(dataDir)
    expect(defaults[0]?.id).toBe('kb')
    expect(defaults[0]?.classification).toBe('internal')
    expect(defaults[0]?.trust).toBe('curated')

    writeFileSync(join(kb, 'index.yaml'), 'id: kb\ntitle: KB\nclassification: confidential\ntrust: external-untrusted\n', 'utf8')
    const explicit = discoverShared(dataDir)
    expect(explicit[0]?.classification).toBe('confidential')
    expect(explicit[0]?.trust).toBe('external-untrusted')

    writeFileSync(join(kb, 'index.yaml'), 'collections:\n  - id: kb\n    title: KB\n    path: .\n    classification: public\n    trust: curated\n', 'utf8')
    const collection = discoverShared(dataDir)
    expect(collection[0]?.classification).toBe('public')
    expect(collection[0]?.trust).toBe('curated')
  })

  it('BUG-786 timing: repairing an invalid enum restores the collection without a stale lockdown', () => {
    const root = tempRoot('r4-786-timing-')
    const { dataDir, kb } = sharedKb(root, 'id: kb\ntitle: KB\nclassification: Confidential\ntrust: curated\n')
    writeFileSync(join(kb, 'secret.md'), 'SECRET_786_TIMING\n', 'utf8')
    const locked = discoverShared(dataDir)
    expect(locked[0]?.classification).toBe('confidential')
    expect(locked[0]?.id).toBe('shared-knowledge')

    writeFileSync(join(kb, 'index.yaml'), 'id: kb\ntitle: KB\nclassification: confidential\ntrust: curated\n', 'utf8')
    const repaired = discoverShared(dataDir)
    expect(repaired[0]?.id).toBe('kb')
    expect(repaired[0]?.classification).toBe('confidential')
    expect(repaired[0]?.trust).toBe('curated')
  })
})

describe('Round-4 R3 BUG-787 silent chunk/file cap truncation', () => {
  function bigDocument(): readonly string[] {
    const lines: string[] = ['# Big Book']
    for (let i = 0; i < 9000; i += 1) lines.push(`Line ${i}: filler text about ordinary policy wording number ${i}.`)
    lines.push('TAIL_TOKEN_UNSEARCHABLE_787')
    return lines
  }

  it('BUG-787 value: documents past the old 120-chunk cap are fully chunked and the tail is searchable', async () => {
    const root = tempRoot('r4-787-chunk-')
    const { dataDir, kb } = sharedKb(root)
    const lines = bigDocument()
    const doc = join(kb, 'big.md')
    writeFileSync(doc, lines.join('\n'), 'utf8')

    const inspect = inspectKnowledgeDocumentReadability(doc)
    expect(inspect.ok).toBe(true)
    expect(inspect.extractable).toBe(true)
    expect(inspect.chunkCount).toBeGreaterThan(120)
    const chunked = chunkDocumentLines(lines, 'text')
    expect(chunked.chunks.length).toBe(inspect.chunkCount)
    expect(chunked.chunks.some(c => c.text.includes('TAIL_TOKEN_UNSEARCHABLE_787'))).toBe(true)

    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const res = await idx.search({ query: 'TAIL_TOKEN_UNSEARCHABLE_787', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
  })

  it('BUG-787 value: collections past the old 300-file cap are fully indexed (no silent file drop)', async () => {
    const root = tempRoot('r4-787-files-')
    const { dataDir, kb } = sharedKb(root)
    for (let i = 0; i < 305; i += 1) {
      writeFileSync(join(kb, `doc-${String(i).padStart(3, '0')}.md`), `# Doc ${i}\nUNIQUE_TOKEN_787_${i}\n`, 'utf8')
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const res = await idx.search({ query: 'UNIQUE_TOKEN_787_304', collections: cols })
    expect(res.indexedFiles).toBe(305)
    expect(res.hits.length).toBeGreaterThan(0)
    expect(res.hits[0]?.relativePath).toBe('doc-304.md')
  })

  it('BUG-787 representation: readability chunkCount matches chunks returned for an oversized document', () => {
    const root = tempRoot('r4-787-representation-')
    const { kb } = sharedKb(root)
    const lines = bigDocument()
    const doc = join(kb, 'big.md')
    writeFileSync(doc, lines.join('\n'), 'utf8')
    const inspect = inspectKnowledgeDocumentReadability(doc)
    const chunked = chunkDocumentLines(lines, 'text')
    expect(inspect.chunkCount).toBe(chunked.chunks.length)
    expect(inspect.chunkCount).toBeGreaterThan(120)
    expect(chunked.chunks.at(-1)?.text).toContain('TAIL_TOKEN_UNSEARCHABLE_787')
  })

  it('BUG-787 timing: shrinking a previously oversized document reindexes to its new chunk count', async () => {
    const root = tempRoot('r4-787-timing-')
    const { dataDir, kb } = sharedKb(root)
    const doc = join(kb, 'big.md')
    writeFileSync(doc, bigDocument().join('\n'), 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    expect((await idx.search({ query: 'TAIL_TOKEN_UNSEARCHABLE_787', collections: cols })).hits.length).toBeGreaterThan(0)
    expect(inspectKnowledgeDocumentReadability(doc).chunkCount).toBeGreaterThan(120)

    writeFileSync(doc, '# Small\n\nSMALL_TOKEN_787\n', 'utf8')
    expect(inspectKnowledgeDocumentReadability(doc).chunkCount).toBeLessThan(120)
    expect((await idx.search({ query: 'TAIL_TOKEN_UNSEARCHABLE_787', collections: cols })).hits).toEqual([])
    expect((await idx.search({ query: 'SMALL_TOKEN_787', collections: cols })).hits.length).toBeGreaterThan(0)
  })
})

describe('Round-4 R3 BUG-788 mtime/size-only staleness', () => {
  it('BUG-788 value: same-size content change with restored mtime is reindexed (content hash, not mtime)', async () => {
    const root = tempRoot('r4-788-value-')
    const { dataDir, kb } = sharedKb(root)
    const doc = join(kb, 'policy.md')
    writeFileSync(doc, '# Policy\nOLD_VERSION_TOKEN_AAAA\n', 'utf8')
    const fixed = new Date('2026-01-01T00:00:00.000Z')
    utimesSync(doc, fixed, fixed)

    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    expect((await idx.search({ query: 'OLD_VERSION_TOKEN_AAAA', collections: cols })).hits.length).toBe(1)

    writeFileSync(doc, '# Policy\nNEW_VERSION_TOKEN_BBBB\n', 'utf8')
    utimesSync(doc, fixed, fixed)
    expect((await idx.search({ query: 'OLD_VERSION_TOKEN_AAAA', collections: cols })).hits).toEqual([])
    const fresh = await idx.search({ query: 'NEW_VERSION_TOKEN_BBBB', collections: cols })
    expect(fresh.hits.length).toBe(1)
    expect(fresh.hits[0]?.snippet).toContain('NEW_VERSION_TOKEN_BBBB')
  })

  it('BUG-788 representation: an mtime-only touch with identical bytes does not drop or duplicate hits', async () => {
    const root = tempRoot('r4-788-representation-')
    const { dataDir, kb } = sharedKb(root)
    const doc = join(kb, 'policy.md')
    writeFileSync(doc, '# Policy\nSTABLE_TOKEN_788\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const first = await idx.search({ query: 'STABLE_TOKEN_788', collections: cols })
    expect(first.hits.length).toBe(1)
    utimesSync(doc, new Date('2026-06-01T00:00:00.000Z'), new Date('2026-06-01T00:00:00.000Z'))
    const second = await idx.search({ query: 'STABLE_TOKEN_788', collections: cols })
    expect(second.hits.length).toBe(1)
    expect(second.indexedFiles).toBe(1)
  })

  it('BUG-788 timing: a stale index self-heals on the next search and a rebuild keeps the same result', async () => {
    const root = tempRoot('r4-788-timing-')
    const { dataDir, kb } = sharedKb(root)
    const doc = join(kb, 'policy.md')
    writeFileSync(doc, '# Policy\nOLD_VERSION_TOKEN_AAAA\n', 'utf8')
    const fixed = new Date('2026-01-01T00:00:00.000Z')
    utimesSync(doc, fixed, fixed)
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    await idx.search({ query: 'OLD_VERSION_TOKEN_AAAA', collections: cols })

    writeFileSync(doc, '# Policy\nNEW_VERSION_TOKEN_BBBB\n', 'utf8')
    utimesSync(doc, fixed, fixed)
    expect((await idx.search({ query: 'NEW_VERSION_TOKEN_BBBB', collections: cols })).hits.length).toBe(1)
    idx.rebuild()
    const afterRebuild = await idx.search({ query: 'NEW_VERSION_TOKEN_BBBB', collections: cols })
    expect(afterRebuild.hits.length).toBe(1)
    expect((await idx.search({ query: 'OLD_VERSION_TOKEN_AAAA', collections: cols })).hits).toEqual([])
  })
})

describe('Round-4 R3 BUG-789 concurrent openDb connection leak', () => {
  /** Count open file descriptors whose inode is `target` (POSIX only; undefined elsewhere). */
  function countOpenFdsFor(target: string): number | undefined {
    try {
      const st = statSync(target)
      let count = 0
      for (const name of readdirSync('/dev/fd')) {
        const fd = Number(name)
        if (!Number.isInteger(fd) || fd < 0) continue
        try {
          const fst = fstatSync(fd)
          if (fst.ino === st.ino && fst.dev === st.dev) count += 1
        } catch {
          // The fd table can change between readdir and fstat.
        }
      }
      return count
    } catch {
      return undefined
    }
  }

  it('BUG-789 value: three concurrent first searches open exactly one SQLite connection and close() releases it', async () => {
    const root = tempRoot('r4-789-value-')
    const { dataDir, kb } = sharedKb(root)
    writeFileSync(join(kb, 'policy.md'), '# Policy\nCONCURRENT_TOKEN_789\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const dbPath = join(root, 'cache', 'kb-index.db')
    const idx = track(new CabinetKnowledgeIndex(dbPath))

    const results = await Promise.all([
      idx.search({ query: 'CONCURRENT_TOKEN_789', collections: cols }),
      idx.search({ query: 'CONCURRENT_TOKEN_789', collections: cols }),
      idx.search({ query: 'CONCURRENT_TOKEN_789', collections: cols }),
    ])
    for (const res of results) {
      expect(res.backend).toBe('sqlite-fts5')
      expect(res.hits.length).toBe(1)
    }
    const beforeClose = countOpenFdsFor(dbPath)
    if (beforeClose !== undefined) expect(beforeClose).toBe(1)
    idx.close()
    const afterClose = countOpenFdsFor(dbPath)
    if (afterClose !== undefined) expect(afterClose).toBe(0)
  })

  it('BUG-789 timing: close() during an in-flight open does not leak and a later search reopens cleanly', async () => {
    const root = tempRoot('r4-789-timing-')
    const { dataDir, kb } = sharedKb(root)
    writeFileSync(join(kb, 'policy.md'), '# Policy\nREOPEN_TOKEN_789\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const dbPath = join(root, 'cache', 'kb-index.db')
    const idx = track(new CabinetKnowledgeIndex(dbPath))

    const pending = idx.search({ query: 'REOPEN_TOKEN_789', collections: cols })
    idx.close()
    const res = await pending
    expect(res.hits.length).toBeGreaterThan(0)
    const afterClose = countOpenFdsFor(dbPath)
    if (afterClose !== undefined) expect(afterClose).toBe(0)

    const again = await idx.search({ query: 'REOPEN_TOKEN_789', collections: cols })
    expect(again.hits.length).toBe(1)
    expect(again.backend).toBe('sqlite-fts5')
  })
})

describe('Round-4 R3 BUG-790 ingest-target vs discovery collection validation', () => {
  it('BUG-790 value: invalid collection ids and missing titles are rejected by ingest-target exactly as discovery rejects them', () => {
    const cases: Array<{ label: string; entry: string; collectionId: string }> = [
      { label: 'uppercase+space id', entry: '  - id: Market Report\n    title: Market\n    path: m\n', collectionId: 'Market Report' },
      { label: 'missing title', entry: '  - id: market\n    path: m\n', collectionId: 'market' },
      { label: 'blank title', entry: '  - id: market\n    title: "   "\n    path: m\n', collectionId: 'market' },
      { label: 'leading dash id', entry: '  - id: -market\n    title: Market\n    path: m\n', collectionId: '-market' },
      { label: 'unsafe path', entry: '  - id: market\n    title: Market\n    path: ../m\n', collectionId: 'market' },
    ]
    for (const c of cases) {
      const root = tempRoot('r4-790-value-')
      const { dataDir, kb } = sharedKb(root, `collections:\n${c.entry}`)
      mkdirSync(join(kb, 'm'), { recursive: true })
      expect(discoverShared(dataDir), c.label).toEqual([])
      const target = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: c.collectionId })
      expect(target.ok, c.label).toBe(false)
      if (!target.ok) expect(target.candidates ?? [], c.label).toEqual([])
    }
  })

  it('BUG-790 representation: trimmed valid id/title resolve in both paths; invalid id stays unselectable', () => {
    const root = tempRoot('r4-790-representation-')
    const { dataDir, kb } = sharedKb(root, 'collections:\n  - id: "  market  "\n    title: "  Market  "\n    path: m\n')
    mkdirSync(join(kb, 'm'), { recursive: true })
    const cols = discoverShared(dataDir)
    expect(cols.map(c => c.id)).toEqual(['market'])
    const target = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'market' })
    expect(target.ok).toBe(true)
    if (target.ok) {
      expect(target.target.collectionId).toBe('market')
      expect(target.target.dir).toBe(join(kb, 'm'))
    }

    writeFileSync(join(kb, 'index.yaml'), 'collections:\n  - id: Market Report\n    title: Market\n    path: m\n', 'utf8')
    expect(discoverShared(dataDir)).toEqual([])
    expect(resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'Market Report' }).ok).toBe(false)
  })

  it('BUG-790 timing: repairing index.yaml makes a previously rejected collection ingestable', () => {
    const root = tempRoot('r4-790-timing-')
    const { dataDir, kb } = sharedKb(root, 'collections:\n  - id: market\n    path: m\n')
    mkdirSync(join(kb, 'm'), { recursive: true })
    expect(resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'market' }).ok).toBe(false)

    writeFileSync(join(kb, 'index.yaml'), 'collections:\n  - id: market\n    title: Market\n    path: m\n', 'utf8')
    const target = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'market' })
    expect(target.ok).toBe(true)
    if (target.ok) expect(target.target.dir).toBe(join(kb, 'm'))
    expect(discoverShared(dataDir).map(c => c.id)).toEqual(['market'])
  })
})

describe('Round-4 R3 BUG-792 ./market relative knowledge path', () => {
  it('BUG-792 value: ./market, market and ./market/ are the same safe relative path', () => {
    for (const p of ['market', './market', 'market/', './market/', './', '.']) {
      expect(isSafeRelativeSubpath(p), p).toBe(true)
    }
    for (const p of ['../market', 'a/../b', '/market', 'C:\\market', '']) {
      expect(isSafeRelativeSubpath(p), p).toBe(false)
    }
  })

  it('BUG-792 representation: discovery and ingest-target agree for every relative spelling of the collection path', () => {
    for (const spelling of ['market', './market', 'market/', './market/']) {
      const root = tempRoot('r4-792-representation-')
      const { dataDir, kb } = sharedKb(root, [
        'collections:',
        '  - id: market',
        '    title: Market',
        `    path: ${JSON.stringify(spelling)}`,
        '    classification: internal',
        '    trust: curated',
        '',
      ].join('\n'))
      mkdirSync(join(kb, 'market'), { recursive: true })
      writeFileSync(join(kb, 'market', 'note.md'), 'MARKET_792\n', 'utf8')
      const cols = discoverShared(dataDir)
      expect(cols.map(c => c.id), spelling).toEqual(['market'])
      expect(cols[0]?.classification, spelling).toBe('internal')
      const target = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'market' })
      expect(target.ok, spelling).toBe(true)
      if (target.ok) expect(target.target.dir, spelling).toBe(join(kb, 'market'))
    }
  })

  it('BUG-792 timing: an ingest into ./market stays discoverable and searchable after the index is read again', async () => {
    const root = tempRoot('r4-792-timing-')
    const { dataDir, kb } = sharedKb(root, [
      'collections:',
      '  - id: market',
      '    title: Market',
      '    path: ./market',
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'))
    mkdirSync(join(kb, 'market'), { recursive: true })
    const src = join(root, 'note.md')
    writeFileSync(src, '# Note\n\nMARKET_792_TIMING\n', 'utf8')
    const target = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'market' })
    expect(target.ok).toBe(true)
    if (!target.ok) return
    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src, targetDir: target.target.dir, indexDir: kb, indexEntryId: 'market',
      fileName: 'note.md', sourceCoordinate: src, indexMeta: { ...META, id: 'market', title: 'Market' },
    })
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    expect(cols.map(c => c.id)).toContain('market')
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const res = await idx.search({ query: 'MARKET_792_TIMING', collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
    expect(res.hits[0]?.collectionId).toBe('market')
  })
})

describe('Round-4 R3 BUG-793 dedupe rewrites fileSources ownership', () => {
  function fileSourcesOf(kb: string): string {
    return readFileSync(join(kb, 'index.yaml'), 'utf8')
  }

  it('BUG-793 value: cross-source byte-identical dedupe does not rewrite fileSources ownership', () => {
    const root = tempRoot('r4-793-value-')
    const { kb } = sharedKb(root)
    const alphaDir = join(root, 'deliverables', 'alpha')
    const betaDir = join(root, 'deliverables', 'beta')
    mkdirSync(alphaDir, { recursive: true })
    mkdirSync(betaDir, { recursive: true })
    writeFileSync(join(alphaDir, 'README.md'), '# Same\n\nSAME_BYTES_793\n', 'utf8')
    writeFileSync(join(betaDir, 'README.md'), '# Same\n\nSAME_BYTES_793\n', 'utf8')
    const alphaSlug = slugifyIngestSource(join(alphaDir, 'README.md'))
    const betaSlug = slugifyIngestSource(join(betaDir, 'README.md'))
    expect(alphaSlug).not.toBe(betaSlug)

    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(alphaDir, 'README.md'), targetDir: kb, fileName: 'README.md',
      sourceCoordinate: join(alphaDir, 'README.md'), indexMeta: META,
    })
    expect(fileSourcesOf(kb)).toContain(`README.md: ${alphaSlug}`)

    const deduped = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(betaDir, 'README.md'), targetDir: kb, fileName: 'README.md',
      sourceCoordinate: join(betaDir, 'README.md'), indexMeta: META,
    })
    expect(deduped.deduped).toBe(true)
    expect(fileSourcesOf(kb)).toContain(`README.md: ${alphaSlug}`)
    expect(fileSourcesOf(kb)).not.toContain(betaSlug)
  })

  it('BUG-793 representation: same-source dedupe still reports deduped and keeps the original owner', () => {
    const root = tempRoot('r4-793-representation-')
    const { kb } = sharedKb(root)
    const src = join(root, 'deliverables', 'alpha', 'README.md')
    mkdirSync(join(root, 'deliverables', 'alpha'), { recursive: true })
    writeFileSync(src, '# Same\n\nSAME_SOURCE_793\n', 'utf8')
    const first = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src, targetDir: kb, fileName: 'README.md',
      sourceCoordinate: src, indexMeta: META,
    })
    const repeat = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src, targetDir: kb, fileName: 'README.md',
      sourceCoordinate: src, indexMeta: META,
    })
    expect(repeat.deduped).toBe(true)
    expect(repeat.targetAbsPath).toBe(first.targetAbsPath)
    expect(fileSourcesOf(kb)).toContain(`README.md: ${slugifyIngestSource(src)}`)
  })

  it('BUG-793 timing: the original source\'s next version still supersedes its own file after a cross-source dedupe', () => {
    const root = tempRoot('r4-793-timing-')
    const { kb } = sharedKb(root)
    const alphaDir = join(root, 'deliverables', 'alpha')
    const betaDir = join(root, 'deliverables', 'beta')
    mkdirSync(alphaDir, { recursive: true })
    mkdirSync(betaDir, { recursive: true })
    const alphaDoc = join(alphaDir, 'README.md')
    writeFileSync(alphaDoc, '# Same\n\nSAME_BYTES_793\n', 'utf8')
    writeFileSync(join(betaDir, 'README.md'), '# Same\n\nSAME_BYTES_793\n', 'utf8')

    const first = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: alphaDoc, targetDir: kb, fileName: 'README.md',
      sourceCoordinate: alphaDoc, indexMeta: META,
    })
    const deduped = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(betaDir, 'README.md'), targetDir: kb, fileName: 'README.md',
      sourceCoordinate: join(betaDir, 'README.md'), indexMeta: META,
    })
    expect(deduped.deduped).toBe(true)

    writeFileSync(alphaDoc, '# Same\n\nALPHA_NEXT_793\n', 'utf8')
    const updated = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: alphaDoc, targetDir: kb, fileName: 'README.md',
      sourceCoordinate: alphaDoc, indexMeta: META,
    })
    expect(updated.targetAbsPath).toBe(first.targetAbsPath)
    expect(updated.supersededRelPath).toBe('README.md')
    expect(readFileSync(updated.targetAbsPath, 'utf8')).toContain('ALPHA_NEXT_793')
    expect(readdirSync(kb).filter(n => n.startsWith('README-'))).toEqual([])
  })
})

describe('Round-4 R3 BUG-794 lexical query term cap drops CJK', () => {
  it('BUG-794 value: a 24-latin-word query still includes CJK terms and finds the Chinese document', async () => {
    const root = tempRoot('r4-794-value-')
    const { dataDir, kb } = sharedKb(root)
    writeFileSync(join(kb, 'margin.md'), '# 毛利分析\n\n毛利率与利率的变化说明。\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const latin = Array.from({ length: 24 }, (_, i) => `word${i}`).join(' ')
    const res = await idx.search({ query: `${latin} 毛利率`, collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
    expect(res.hits[0]?.relativePath).toBe('margin.md')
  })

  it('BUG-794 representation: CJK term quota holds for longer Latin lists and for reordered mixed queries', async () => {
    const root = tempRoot('r4-794-representation-')
    const { dataDir, kb } = sharedKb(root)
    writeFileSync(join(kb, 'margin.md'), '# 毛利分析\n\n毛利率与利率的变化说明。\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const latin = Array.from({ length: 100 }, (_, i) => `term${i}`).join(' ')
    const longRes = await idx.search({ query: `${latin} 毛利`, collections: cols })
    expect(longRes.hits.length).toBeGreaterThan(0)
    const reordered = await idx.search({ query: `毛利 ${latin}`, collections: cols })
    expect(reordered.hits.length).toBeGreaterThan(0)
  })

  it('BUG-794 timing: a pure-Latin 24+ term query still hits its Latin document (no quota regression)', async () => {
    const root = tempRoot('r4-794-timing-')
    const { dataDir, kb } = sharedKb(root)
    const latin = Array.from({ length: 24 }, (_, i) => `word${i}`)
    writeFileSync(join(kb, 'latin.md'), `# Latin\n\n${latin.join(' ')}\n`, 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const idx = track(new CabinetKnowledgeIndex(':memory:'))
    const res = await idx.search({ query: latin.join(' '), collections: cols })
    expect(res.hits.length).toBeGreaterThan(0)
    expect(res.hits[0]?.relativePath).toBe('latin.md')
  })
})

describe('S2 BUG-920: ingest-target fails closed on corrupt/unreadable/all-invalid index.yaml', () => {
  it('BUG-920: refuses corrupt YAML, scalar root, and all-invalid collections[] arrays', () => {
    const cases = [
      { label: 'corrupt yaml', yaml: 'collections: [unclosed' },
      { label: 'scalar root', yaml: 'just a string' },
      { label: 'empty collections', yaml: 'collections: []\n' },
      { label: 'all-invalid collections', yaml: 'collections:\n  - id: bad\n    title: Bad\n    path: ../escape\n' },
    ]
    for (const c of cases) {
      const root = tempRoot('s2-920-')
      const { dataDir } = sharedKb(root, c.yaml)
      const res = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' })
      expect(res.ok, c.label).toBe(false)
    }
  })
})
