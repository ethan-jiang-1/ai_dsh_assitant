/**
 * Round-4 R1 / BUG-782 regression: an explicit seat knowledge declaration for the SAME root as a
 * discovered multi-collection index must inherit that root's `excludedRoots`. Without it an
 * external seat could `kb_search` a nested confidential collection through the explicit id and
 * get hits labelled `public` (BUG-677's leak returning through the explicit-merge path).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  matchKnowledgeCollectionPath,
  resolveCanonicalSync,
  resolveSeatKnowledgeCollections,
  validateKnowledgeCollection,
  type SeatSpec,
} from 'cabinet-core'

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

const SECRET_TOKEN = 'TOP_SECRET_PAYROLL_782'
const PUBLIC_TOKEN = 'PUBLIC_NOTES_782'

/** Build `shared/knowledge` with a `collections:` index: parent `pub` (path `.`) + nested `sec`. */
function writeSharedKb(dataDir: string): { kb: string; secretRoot: string } {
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
  writeFileSync(join(kb, 'poll-notes.md'), `${PUBLIC_TOKEN}\n`, 'utf8')
  writeFileSync(join(kb, 'secret', 'payroll.md'), `${SECRET_TOKEN}\n`, 'utf8')
  return { kb, secretRoot: join(kb, 'secret') }
}

function sharedExplicit(
  id: string,
  path: string,
  classification: 'public' | 'internal' | 'confidential' = 'public',
  trust: 'curated' | 'external-untrusted' = 'curated',
): NonNullable<SeatSpec['knowledge']>[number] {
  return { id, title: id, scope: 'shared', path, classification, trust, readOnly: true }
}

describe('Round-4 R1 BUG-782 explicit same-root excludedRoots', () => {
  it('BUG-782: explicit same-root shared declaration inherits excludedRoots and cannot search the nested confidential collection', async () => {
    const root = tempRoot('r4-782-main-')
    const dataDir = join(root, 'cabinet')
    const { secretRoot } = writeSharedKb(dataDir)

    const seat: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [sharedExplicit('my-shared', 'shared/knowledge')],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(cols.some(c => c.id === 'sec')).toBe(false)
    const declared = cols.find(c => c.id === 'my-shared')
    expect(declared).toBeDefined()
    expect(declared?.excludedRoots).toContain(secretRoot)
    // The discovered parent and every explicit declaration over the same root share the exclusion.
    expect(cols.find(c => c.id === 'pub')?.excludedRoots).toContain(secretRoot)
    expect(matchKnowledgeCollectionPath(resolveCanonicalSync(join(secretRoot, 'payroll.md'), root), cols).matched).toBe(false)

    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const secretHits = await idx.search({ query: SECRET_TOKEN, collections: cols })
    expect(secretHits.hits).toEqual([])
    const publicHits = await idx.search({ query: PUBLIC_TOKEN, collections: cols })
    expect(publicHits.hits.length).toBeGreaterThan(0)

    // No over-blocking: a general seat still sees the nested confidential collection.
    const genCols = resolveSeatKnowledgeCollections({ dataDir, seat: GEN_SEAT })
    expect(genCols.some(c => c.id === 'sec')).toBe(true)
  })

  it('BUG-782 value-domain: inherited exclusion holds for every explicit classification and trust declared for the same root', () => {
    const root = tempRoot('r4-782-values-')
    const dataDir = join(root, 'cabinet')
    const { secretRoot } = writeSharedKb(dataDir)
    const secretFile = resolveCanonicalSync(join(secretRoot, 'payroll.md'), root)

    for (const classification of ['public', 'internal', 'confidential'] as const) {
      for (const trust of ['curated', 'external-untrusted'] as const) {
        const general: SeatSpec = {
          ...GEN_SEAT,
          knowledge: [sharedExplicit('my-shared', 'shared/knowledge', classification, trust)],
        }
        const generalCol = resolveSeatKnowledgeCollections({ dataDir, seat: general }).find(c => c.id === 'my-shared')
        expect(generalCol, `general ${classification}/${trust}`).toBeDefined()
        expect(generalCol?.classification, `general ${classification}/${trust}`).toBe(classification)
        expect(generalCol?.trust, `general ${classification}/${trust}`).toBe(trust)
        expect(generalCol?.excludedRoots, `general ${classification}/${trust}`).toContain(secretRoot)

        // External/internal seats still cannot bind a confidential declaration at all; every other
        // declaration inherits the exclusion instead of dropping it.
        const external: SeatSpec = {
          ...EXT_SEAT,
          knowledge: [sharedExplicit('my-shared', 'shared/knowledge', classification, trust)],
        }
        const externalCol = resolveSeatKnowledgeCollections({ dataDir, seat: external }).find(c => c.id === 'my-shared')
        if (classification === 'confidential') {
          expect(externalCol, `external ${classification}/${trust}`).toBeUndefined()
        } else {
          expect(externalCol, `external ${classification}/${trust}`).toBeDefined()
          expect(externalCol?.excludedRoots, `external ${classification}/${trust}`).toContain(secretRoot)
        }
      }
    }

    // `excludedRoots` is not a declarable field: a spec cannot forge or clear the exclusion surface.
    const forged = validateKnowledgeCollection({
      ...sharedExplicit('forged', 'shared/knowledge'),
      excludedRoots: [],
    }, 'cabinet-external', 'internal', 'research')
    expect(forged.kind).toBe('corrupt')
    if (forged.kind === 'corrupt') expect(forged.reason).toContain('unknown key')

    // No nested collection -> no exclusion surface (undefined, not an empty list).
    const plainDataDir = join(root, 'cabinet-plain')
    const plainKb = join(plainDataDir, 'shared', 'knowledge')
    mkdirSync(plainKb, { recursive: true })
    writeFileSync(join(plainKb, 'index.yaml'), 'id: plain\ntitle: Plain\nclassification: public\ntrust: curated\n', 'utf8')
    writeFileSync(join(plainKb, 'a.md'), 'PLAIN_782\n', 'utf8')
    const plainSeat: SeatSpec = { ...EXT_SEAT, knowledge: [sharedExplicit('plain', 'shared/knowledge')] }
    const plainCols = resolveSeatKnowledgeCollections({ dataDir: plainDataDir, seat: plainSeat })
    expect(plainCols.find(c => c.id === 'plain')?.excludedRoots).toBeUndefined()
    expect(matchKnowledgeCollectionPath(secretFile, resolveSeatKnowledgeCollections({
      dataDir, seat: { ...EXT_SEAT, knowledge: [sharedExplicit('my-shared', 'shared/knowledge')] },
    })).matched).toBe(false)
  })

  it('BUG-782 matrix: trailing slash, duplicate id, seat scope and mount alias spellings inherit the same excludedRoots verdict', () => {
    const root = tempRoot('r4-782-matrix-')
    const userHome = join(root, 'home')
    const dshHome = join(userHome, '.dsh')
    const dataDir = join(dshHome, 'cabinet')
    const { kb, secretRoot } = writeSharedKb(dataDir)

    // A seat-scope discovered root with its own nested confidential collection.
    const own = join(dataDir, 'advisors', 'research', 'knowledge')
    const privateRoot = join(own, 'private')
    mkdirSync(privateRoot, { recursive: true })
    writeFileSync(join(own, 'index.yaml'), [
      'collections:',
      '  - id: own',
      '    title: Own',
      '    path: .',
      '    classification: internal',
      '    trust: curated',
      '  - id: priv',
      '    title: Priv',
      '    path: private',
      '    classification: confidential',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(own, 'own.md'), 'OWN_PUBLIC_782\n', 'utf8')
    writeFileSync(join(privateRoot, 'notes.md'), 'OWN_PRIVATE_782\n', 'utf8')

    const boundaries = { userHome, dshHome, dataDir }
    const seat: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [
        sharedExplicit('my-shared', 'shared/knowledge'),
        sharedExplicit('my-shared-slash', 'shared/knowledge/'),
        { id: 'my-mount', title: 'Mount alias', scope: 'mount', path: kb, classification: 'public', trust: 'curated', readOnly: true },
        { id: 'my-own', title: 'Own', scope: 'seat', path: 'advisors/research/knowledge', classification: 'internal', trust: 'curated', readOnly: true },
      ],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat, boundaries })

    for (const id of ['pub', 'my-shared', 'my-shared-slash', 'my-mount']) {
      const col = cols.find(c => c.id === id)
      expect(col, id).toBeDefined()
      expect(col?.excludedRoots, id).toContain(secretRoot)
    }
    for (const id of ['own', 'my-own']) {
      const col = cols.find(c => c.id === id)
      expect(col, id).toBeDefined()
      expect(col?.excludedRoots, id).toContain(privateRoot)
    }
    expect(cols.some(c => c.id === 'sec' || c.id === 'priv')).toBe(false)
    expect(matchKnowledgeCollectionPath(resolveCanonicalSync(join(secretRoot, 'payroll.md'), root), cols).matched).toBe(false)
    expect(matchKnowledgeCollectionPath(resolveCanonicalSync(join(privateRoot, 'notes.md'), root), cols).matched).toBe(false)
  })

  it('BUG-782 timing: excludedRoots are recomputed when a nested collection is added or removed after the explicit declaration', async () => {
    const root = tempRoot('r4-782-timing-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    const nested = [
      '  - id: sec',
      '    title: Sec',
      '    path: secret',
      '    classification: confidential',
      '    trust: curated',
    ]
    const writeIndex = (withNested: boolean): void => {
      writeFileSync(join(kb, 'index.yaml'), [
        'collections:',
        '  - id: pub',
        '    title: Pub',
        '    path: .',
        '    classification: public',
        '    trust: curated',
        ...(withNested ? nested : []),
        '',
      ].join('\n'), 'utf8')
    }
    writeIndex(false)
    writeFileSync(join(kb, 'poll-notes.md'), `${PUBLIC_TOKEN}\n`, 'utf8')

    const seat: SeatSpec = { ...EXT_SEAT, knowledge: [sharedExplicit('my-shared', 'shared/knowledge')] }
    const before = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(before.find(c => c.id === 'my-shared')?.excludedRoots).toBeUndefined()

    // The index grows a nested confidential collection after the explicit declaration was resolved.
    mkdirSync(join(kb, 'secret'), { recursive: true })
    writeFileSync(join(kb, 'secret', 'payroll.md'), `${SECRET_TOKEN}\n`, 'utf8')
    writeIndex(true)
    const after = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(after.find(c => c.id === 'my-shared')?.excludedRoots).toContain(join(kb, 'secret'))

    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    expect((await idx.search({ query: SECRET_TOKEN, collections: after })).hits).toEqual([])
    expect((await idx.search({ query: PUBLIC_TOKEN, collections: after })).hits.length).toBeGreaterThan(0)

    // Removing the nested declaration recomputes too: no stale exclusion survives.
    writeIndex(false)
    const removed = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(removed.find(c => c.id === 'my-shared')?.excludedRoots).toBeUndefined()
  })
})
