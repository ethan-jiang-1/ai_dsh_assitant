/**
 * Round-4 R1b / BUG-846 regression: an explicit `scope: shared|seat` declaration that points
 * INSIDE a discovered collection (not the same root) must inherit the ancestor's classification,
 * trust and per-document untrustedFiles floor — an explicit declaration can raise, never downgrade.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  fileTrustForCollection,
  resolveCanonicalSync,
  resolveSeatKnowledgeCollections,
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

const SECRET_TOKEN = 'TOP_SECRET_SUBDIR_846'

function writeSharedKb(dataDir: string): void {
  const kb = join(dataDir, 'shared', 'knowledge')
  mkdirSync(join(kb, 'secret', 'sub'), { recursive: true })
  mkdirSync(join(kb, 'other'), { recursive: true })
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
    '    trust: external-untrusted',
    '    untrustedFiles:',
    '      - sub/payroll.md',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(join(kb, 'secret', 'sub', 'payroll.md'), `${SECRET_TOKEN}\n`, 'utf8')
  writeFileSync(join(kb, 'other', 'note.md'), 'OTHER_NOTE_846\n', 'utf8')
}

function sharedExplicit(id: string, path: string, classification: 'public' | 'internal' | 'confidential' = 'public'): NonNullable<SeatSpec['knowledge']>[number] {
  return { id, title: id, scope: 'shared', path, classification, trust: 'curated', readOnly: true }
}

describe('Round-4 R1b BUG-846 explicit sub-directory inherits ancestor classification floor', () => {
  it('BUG-846: external seat cannot reach a confidential sub-directory through an explicit public declaration', () => {
    const dataDir = join(tempRoot('r4-846-ext-'), 'cabinet')
    writeSharedKb(dataDir)
    const seat: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [sharedExplicit('sub', 'shared/knowledge/secret/sub')],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(cols.some(c => c.id === 'sub')).toBe(false)
  })

  it('BUG-846: a confidential seat inherits classification, trust and untrustedFiles from the ancestor', async () => {
    const dataDir = join(tempRoot('r4-846-gen-'), 'cabinet')
    writeSharedKb(dataDir)
    const seat: SeatSpec = {
      ...GEN_SEAT,
      knowledge: [sharedExplicit('sub', 'shared/knowledge/secret/sub')],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat })
    const sub = cols.find(c => c.id === 'sub')
    expect(sub).toBeDefined()
    expect(sub?.classification).toBe('confidential')
    expect(sub?.trust).toBe('external-untrusted')
    const payroll = resolveCanonicalSync(join(dataDir, 'shared', 'knowledge', 'secret', 'sub', 'payroll.md'), dataDir)
    expect(sub?.untrustedFiles).toContain(payroll)
    expect(sub && fileTrustForCollection(sub, payroll)).toBe('external-untrusted')

    const idx = new CabinetKnowledgeIndex(':memory:')
    indexes.push(idx)
    const res = await idx.search({ query: SECRET_TOKEN, collections: cols })
    const hit = res.hits.find(h => h.collectionId === 'sub')
    expect(hit?.classification).toBe('confidential')
  })

  it('BUG-846: a sibling explicit path outside every discovered root keeps its declared public classification', () => {
    const dataDir = join(tempRoot('r4-846-sibling-'), 'cabinet')
    writeSharedKb(dataDir)
    const seat: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [sharedExplicit('other', 'shared/knowledge/other')],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(cols.find(c => c.id === 'other')?.classification).toBe('public')
  })

  it('BUG-846: the same ancestor floor applies to scope seat declarations', () => {
    const dataDir = join(tempRoot('r4-846-seat-'), 'cabinet')
    const seatKb = join(dataDir, 'advisors', 'chief', 'knowledge')
    mkdirSync(join(seatKb, 'sub'), { recursive: true })
    writeFileSync(join(seatKb, 'sub', 'private.md'), 'SEAT_PRIVATE_846\n', 'utf8')
    const seat: SeatSpec = {
      ...GEN_SEAT,
      knowledge: [{ id: 'seat-sub', title: 'seat-sub', scope: 'seat', path: 'advisors/chief/knowledge/sub', classification: 'public', trust: 'curated', readOnly: true }],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat })
    expect(cols.find(c => c.id === 'seat-sub')?.classification).toBe('confidential')
  })
})
