/**
 * BUG-657 / 658 / 660 / 661 regression: one ingest seam decides the destination directory, the file
 * name and the trust level, and one registry decides per-document trust.
 *
 * - 661: a `collections:`-form `index.yaml` has no collection at its root, so writing at the root
 *   produced a file no collection walks (`kb_search` 0 hits, no trust ratchet) — a silent no-op.
 * - 658: two different deliverables are conventionally both `README.md`, so the second ingest
 *   archived and overwrote the first.
 * - 660: trust was collection-level, so one external note demoted the curated handbook.
 * - 657: trust ignored the author seat's tier, so an external deliverable entered as `curated`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  deriveIngestTrust,
  fileTrustForCollection,
  matchKnowledgeCollectionPath,
  resolveKnowledgeIngestTarget,
  resolveSeatKnowledgeCollections,
  type SeatSpec,
} from 'cabinet-core'
import { ingestFileIntoKnowledgeDir } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const tempDirs: string[] = []
const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const SEAT: SeatSpec = {
  id: 'research',
  displayName: '调研与情报官',
  roleSummary: '外部调研',
  preset: 'cabinet-external',
  clearance: 'internal',
  canDispatch: false,
  canConsult: [],
  authorizedDirs: [],
  skills: [],
  badge: '研',
  color: '#0891b2',
}

describe('BUG-661 ingest target resolution honours the index.yaml shape', () => {
  it('refuses a multi-collection container with no root collection and names the candidates', () => {
    const root = mkTemp('cab-ingest-661-')
    const dataDir = join(root, 'cabinet')
    const container = join(dataDir, 'shared', 'knowledge')
    mkdirSync(join(container, 'handbook'), { recursive: true })
    mkdirSync(join(container, 'external'), { recursive: true })
    writeFileSync(join(container, 'index.yaml'), [
      'collections:',
      '  - id: handbook',
      '    title: Handbook',
      '    path: handbook',
      '    classification: internal',
      '    trust: curated',
      '  - id: external',
      '    title: External',
      '    path: external',
      '    classification: internal',
      '    trust: external-untrusted',
      '',
    ].join('\n'), 'utf8')

    const refused = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' })
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.error).toContain('multi-collection container')
      expect(refused.candidates).toEqual(['handbook', 'external'])
    }

    const picked = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'handbook' })
    expect(picked.ok).toBe(true)
    if (picked.ok) {
      expect(picked.target.layout).toBe('collection')
      expect(picked.target.dir).toBe(join(container, 'handbook'))
      expect(picked.target.collectionId).toBe('handbook')
    }
    const unknown = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'nope' })
    expect(unknown.ok).toBe(false)
  })

  it('lands the document where a collection actually walks it', () => {
    const root = mkTemp('cab-ingest-661b-')
    const dataDir = join(root, 'cabinet')
    const container = join(dataDir, 'shared', 'knowledge')
    mkdirSync(join(container, 'handbook'), { recursive: true })
    writeFileSync(join(container, 'index.yaml'), [
      'collections:',
      '  - id: handbook',
      '    title: Handbook',
      '    path: handbook',
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    const src = join(root, 'orphan-check.md')
    writeFileSync(src, '# Orphan Check\nNEW_UNIQUE_TOKEN_ORPHAN_CHECK\n', 'utf8')

    const target = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' })
    expect(target.ok).toBe(true)
    if (!target.ok) return
    expect(target.target.dir).toBe(join(container, 'handbook'))

    const res = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: target.target.dir,
      indexDir: join(container),
      indexEntryId: target.target.collectionId,
      fileName: 'orphan-check.md',
      indexMeta: { id: 'handbook', title: 'Handbook', description: 'H', classification: 'internal', trust: 'curated' },
    })

    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT })
    const handbook = cols.find(c => c.id === 'handbook')
    expect(handbook).toBeDefined()
    expect(res.targetAbsPath.startsWith(join(container, 'handbook'))).toBe(true)
    expect(matchKnowledgeCollectionPath(res.targetAbsPath, cols).matched).toBe(true)
    expect(handbook?.docCount).toBeGreaterThan(0)
  })
})

describe('BUG-658 filename collisions never clobber a different source', () => {
  it('qualifies the second README instead of archiving the first', () => {
    const root = mkTemp('cab-ingest-658-')
    const kbDir = join(root, 'knowledge')
    mkdirSync(kbDir, { recursive: true })
    const alphaDir = join(root, '2026-12-13-kb-a')
    const betaDir = join(root, '2026-12-13-kb-b')
    mkdirSync(alphaDir, { recursive: true })
    mkdirSync(betaDir, { recursive: true })
    writeFileSync(join(alphaDir, 'README.md'), '# KB Alpha\n\nalpha unique payload\n', 'utf8')
    writeFileSync(join(betaDir, 'README.md'), '# KB Beta\n\nbeta unique payload\n', 'utf8')

    const a = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(alphaDir, 'README.md'),
      targetDir: kbDir,
      fileName: 'README.md',
      sourceCoordinate: alphaDir,
      indexMeta: { id: 'kb', title: 'KB', description: 'KB', classification: 'internal', trust: 'curated' },
    })
    const b = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: join(betaDir, 'README.md'),
      targetDir: kbDir,
      fileName: 'README.md',
      sourceCoordinate: betaDir,
      indexMeta: { id: 'kb', title: 'KB', description: 'KB', classification: 'internal', trust: 'curated' },
    })

    expect(a.targetAbsPath).not.toBe(b.targetAbsPath)
    expect(existsSync(a.targetAbsPath)).toBe(true)
    expect(existsSync(b.targetAbsPath)).toBe(true)
    expect(readFileSync(a.targetAbsPath, 'utf8')).toContain('alpha unique payload')
    expect(readFileSync(b.targetAbsPath, 'utf8')).toContain('beta unique payload')
    expect(existsSync(join(kbDir, '.archive'))).toBe(false)
    expect(b.supersededRelPath).toBeUndefined()
  })

  it('supersedes the SAME source’s older version and dedupes byte-identical re-ingests', () => {
    const root = mkTemp('cab-ingest-658b-')
    const kbDir = join(root, 'knowledge')
    const srcDir = join(root, '2026-12-13-kb-a')
    mkdirSync(srcDir, { recursive: true })
    const doc = join(srcDir, 'README.md')
    writeFileSync(doc, '# Alpha v1\n\nfirst\n', 'utf8')

    const first = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: doc,
      targetDir: kbDir,
      fileName: 'README.md',
      sourceCoordinate: srcDir,
      indexMeta: { id: 'kb', title: 'KB', description: 'KB', classification: 'internal', trust: 'curated' },
    })
    const repeat = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: doc,
      targetDir: kbDir,
      fileName: 'README.md',
      sourceCoordinate: srcDir,
      indexMeta: { id: 'kb', title: 'KB', description: 'KB', classification: 'internal', trust: 'curated' },
    })
    expect(repeat.targetAbsPath).toBe(first.targetAbsPath)
    expect(repeat.deduped).toBe(true)

    writeFileSync(doc, '# Alpha v2\n\nsecond\n', 'utf8')
    const updated = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: doc,
      targetDir: kbDir,
      fileName: 'README.md',
      sourceCoordinate: srcDir,
      indexMeta: { id: 'kb', title: 'KB', description: 'KB', classification: 'internal', trust: 'curated' },
    })
    expect(updated.targetAbsPath).toBe(first.targetAbsPath)
    expect(updated.supersededRelPath).toBeDefined()
    expect(readFileSync(updated.targetAbsPath, 'utf8')).toContain('second')
    const archived = readdirSync(join(kbDir, '.archive'))
    expect(archived.some(name => name.endsWith('README.md'))).toBe(true)
  })

  it('keeps an ordinary name unchanged when there is nothing to disambiguate', () => {
    const root = mkTemp('cab-ingest-658c-')
    const kbDir = join(root, 'knowledge')
    const srcDir = join(root, 'inbox-docs')
    mkdirSync(srcDir, { recursive: true })
    const doc = join(srcDir, 'margin-policy.md')
    writeFileSync(doc, '# 毛利口径\n', 'utf8')
    const res = ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: doc,
      targetDir: kbDir,
      fileName: 'margin-policy.md',
      sourceCoordinate: doc,
      indexMeta: { id: 'kb', title: 'KB', description: 'KB', classification: 'internal', trust: 'curated' },
    })
    expect(res.targetAbsPath).toBe(join(kbDir, 'margin-policy.md'))
    expect(existsSync(res.targetAbsPath)).toBe(true)
  })
})

describe('BUG-660 trust is per document, not per collection', () => {
  it('registers only the external document and leaves the curated handbook trusted', () => {
    const root = mkTemp('cab-ingest-660-')
    const dataDir = join(root, 'cabinet')
    const kbDir = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })
    writeFileSync(join(kbDir, 'index.yaml'), [
      'id: cabinet-handbook',
      'title: 协同规范',
      'description: 交付与证据规范',
      'classification: internal',
      'trust: curated',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(kbDir, 'rules.md'), '# 协同规范\n所有结论须带行号。\n', 'utf8')
    const src = join(root, 'untrusted-note.md')
    writeFileSync(src, '# 外源笔记\nEXTERNAL_NOTE_TOKEN\n', 'utf8')

    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: kbDir,
      fileName: 'untrusted-note.md',
      indexMeta: { id: 'cabinet-handbook', title: '协同规范', description: 'D', classification: 'internal', trust: 'external-untrusted' },
    })

    const indexYaml = readFileSync(join(kbDir, 'index.yaml'), 'utf8')
    expect(indexYaml).toMatch(/^trust: curated$/mu)
    expect(indexYaml).toContain('untrusted-note.md')

    const cols = resolveSeatKnowledgeCollections({
      dataDir,
      seat: SEAT,
      boundaries: { dataDir },
    })
    const handbook = cols.find(c => c.id === 'cabinet-handbook')
    expect(handbook).toBeDefined()
    if (handbook === undefined) return
    expect(fileTrustForCollection(handbook, join(kbDir, 'rules.md'))).toBe('curated')
    expect(fileTrustForCollection(handbook, join(kbDir, 'untrusted-note.md'))).toBe('external-untrusted')
    expect(matchKnowledgeCollectionPath(join(kbDir, 'untrusted-note.md'), cols).trust).toBe('external-untrusted')
    expect(matchKnowledgeCollectionPath(join(kbDir, 'rules.md'), cols).trust).toBe('curated')
  })

  it('marks the whole collection untrusted when the collection itself is declared so', () => {
    const root = mkTemp('cab-ingest-660b-')
    const dataDir = join(root, 'cabinet')
    const kbDir = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })
    writeFileSync(join(kbDir, 'index.yaml'), [
      'id: external-drop',
      'title: 外源投放',
      'description: 未核',
      'classification: internal',
      'trust: external-untrusted',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(kbDir, 'a.md'), '# a\n', 'utf8')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: SEAT, boundaries: { dataDir } })
    const col = cols.find(c => c.id === 'external-drop')
    expect(col).toBeDefined()
    if (col !== undefined) expect(fileTrustForCollection(col, join(kbDir, 'a.md'))).toBe('external-untrusted')
  })
})

describe('BUG-657 trust derivation includes the author seat tier', () => {
  it('derives monotonically from session taint, author tier and the request', () => {
    expect(deriveIngestTrust({ sessionUntrusted: false, sourceKind: 'inbox' })).toBe('curated')
    expect(deriveIngestTrust({ requested: 'curated', sessionUntrusted: false, sourceKind: 'inbox' })).toBe('curated')
    expect(deriveIngestTrust({ sessionUntrusted: true, sourceKind: 'inbox' })).toBe('external-untrusted')
    expect(deriveIngestTrust({
      sessionUntrusted: false,
      sourceKind: 'deliverable',
      authorPreset: 'cabinet-external',
    })).toBe('external-untrusted')
    // An internal/general author keeps the collection's trust; the tiers that cannot fetch the web
    // do not taint their own output.
    expect(deriveIngestTrust({
      sessionUntrusted: false,
      sourceKind: 'deliverable',
      authorPreset: 'cabinet-general',
    })).toBe('curated')
    // `requested` can only raise.
    expect(deriveIngestTrust({ requested: 'external-untrusted', sessionUntrusted: false })).toBe('external-untrusted')
    expect(deriveIngestTrust({
      requested: 'external-untrusted',
      sessionUntrusted: false,
      sourceKind: 'deliverable',
      authorPreset: 'cabinet-general',
    })).toBe('external-untrusted')
  })

  it('files an external-tier deliverable as external-untrusted end to end', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const growth = harness.ctx.cabinetGrowth!
    const externalSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-external')
    expect(externalSeat).toBeDefined()
    if (externalSeat === undefined) return

    const delivDir = join(harness.deskDir, 'deliverables', '2026-12-14-b657')
    mkdirSync(delivDir, { recursive: true })
    const doc = join(delivDir, 'README.md')
    writeFileSync(doc, '# 调研交付\nEXTERNAL_TIER_DELIVERABLE_TOKEN\n', 'utf8')

    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: doc,
      fileName: 'README.md',
      sourceKind: 'deliverable',
      sourceRef: 'api/present.open?sessionId=s1&seq=1&index=0',
      sourceCoordinate: doc,
      callerSeat: externalSeat,
      scope: 'shared',
      confirm: true,
      principalInitiated: true,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.proposal.trust).toBe('external-untrusted')
    expect(res.proposal.untrustedContext).toBe(true)
    expect(res.status).toBe('applied')

    const cols = harness.host.resolveSeatKnowledge(externalSeat, false)
    const hits = await harness.host.knowledgeIndex.search({ query: 'EXTERNAL_TIER_DELIVERABLE_TOKEN', collections: cols })
    expect(hits.hits.length).toBeGreaterThan(0)
    expect(hits.hits[0]?.trust).toBe('external-untrusted')
    const sharedIndex = readFileSync(join(harness.dataDir, 'shared', 'knowledge', 'index.yaml'), 'utf8')
    expect(sharedIndex).toContain('README')
  })

  it('BUG-886: rejects case-variant reserved metadata filenames like INDEX.YAML across all platforms', () => {
    const root = mkTemp('cab-ingest-886-')
    const kbDir = join(root, 'knowledge')
    const srcDir = join(root, 'src')
    mkdirSync(kbDir, { recursive: true })
    mkdirSync(srcDir, { recursive: true })
    const bad = join(srcDir, 'INDEX.YAML')
    writeFileSync(bad, 'classification: public\ntrust: curated\n', 'utf8')
    expect(() => ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: bad,
      targetDir: kbDir,
      fileName: 'INDEX.YAML',
    })).toThrow(/Invalid knowledge target filename/iu)
    expect(existsSync(join(kbDir, 'INDEX.YAML'))).toBe(false)
    expect(existsSync(join(kbDir, 'index.yaml'))).toBe(false)

    const badYml = join(srcDir, 'Index.Yml')
    writeFileSync(badYml, 'classification: public\ntrust: curated\n', 'utf8')
    expect(() => ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: badYml,
      targetDir: kbDir,
      fileName: 'Index.Yml',
    })).toThrow(/Invalid knowledge target filename/iu)

    for (const tricky of [' .index.yaml', '.pack-lock.json', 'index.yaml . . ', 'CABINET.YAML']) {
      const f = join(srcDir, `tricky-${tricky.trim().replace(/[^a-z0-9]/giu, '')}`)
      writeFileSync(f, 'bad', 'utf8')
      expect(() => ingestFileIntoKnowledgeDir({
        sourceCanonicalPath: f,
        targetDir: kbDir,
        fileName: tricky,
      }), tricky).toThrow(/Invalid knowledge target filename/iu)
    }
  })
})
