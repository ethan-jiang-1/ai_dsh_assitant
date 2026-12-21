/**
 * Round-4 R1 / BUG-783 regression: a `scope: mount` knowledge collection may not point INSIDE
 * `<dataDir>/advisors/` — otherwise an external seat can mount another seat's confidential
 * `knowledge/` directory and get its documents labelled `public`. The `advisors` tree is a hard
 * private-seat boundary (security contract §1.2) and mount follows the same rules as
 * `authorizedDirs`, at validation and at resolution.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CabinetKnowledgeIndex,
  resolveSeatKnowledgeCollections,
  validateKnowledgeCollection,
  validateSeatKnowledge,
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
const SEALED_SEAT: SeatSpec = {
  ...EXT_SEAT, id: 'vault', displayName: 'Vault', preset: 'cabinet-sealed', clearance: 'confidential',
}

const MARGIN_TOKEN = 'BOARD_CONFIDENTIAL_MARGIN_783'

interface Layout {
  readonly root: string
  readonly userHome: string
  readonly dshHome: string
  readonly dataDir: string
  readonly financeKb: string
  readonly boundaries: { readonly userHome: string; readonly dshHome: string; readonly dataDir: string }
}

function makeLayout(): Layout {
  const root = tempRoot('r4-783-')
  const userHome = join(root, 'home')
  const dshHome = join(userHome, '.dsh')
  const dataDir = join(dshHome, 'cabinet')
  const financeKb = join(dataDir, 'advisors', 'finance', 'knowledge')
  mkdirSync(financeKb, { recursive: true })
  mkdirSync(join(dataDir, 'shared', 'knowledge'), { recursive: true })
  writeFileSync(join(financeKb, 'index.yaml'), 'id: finance-rules\ntitle: Finance\nclassification: confidential\ntrust: curated\n', 'utf8')
  writeFileSync(join(financeKb, 'margin.md'), `${MARGIN_TOKEN}\n`, 'utf8')
  return { root, userHome, dshHome, dataDir, financeKb, boundaries: { userHome, dshHome, dataDir } }
}

function mountSpec(path: string, id = 'peek'): Record<string, unknown> {
  return { id, title: 'Peek', scope: 'mount', path, classification: 'public', trust: 'curated', readOnly: true }
}

function mountSpecTyped(path: string, id = 'peek'): NonNullable<SeatSpec['knowledge']>[number] {
  return { id, title: 'Peek', scope: 'mount', path, classification: 'public', trust: 'curated', readOnly: true }
}

describe('Round-4 R1 BUG-783 advisors-tree mount fence', () => {
  it('BUG-783: validateKnowledgeCollection refuses a mount root inside <dataDir>/advisors/<other>/knowledge', () => {
    const layout = makeLayout()
    const existing = [
      layout.financeKb,
      join(layout.dataDir, 'advisors', 'finance'),
      join(layout.dataDir, 'advisors', 'research', 'knowledge'),
    ]
    for (const target of existing) {
      const res = validateKnowledgeCollection(mountSpec(target), 'cabinet-external', 'internal', 'research', layout.boundaries)
      expect(res.kind, target).toBe('corrupt')
      if (res.kind === 'corrupt') expect(res.reason, target).toContain('advisors')
    }

    // Non-existent descendants are refused as well (existence is not the fence).
    const ghost = join(layout.dataDir, 'advisors', 'ghost', 'knowledge')
    expect(validateKnowledgeCollection(mountSpec(ghost), 'cabinet-external', 'internal', 'research', layout.boundaries).kind).toBe('corrupt')

    // The advisors root itself was already refused by the pre-existing covers() fence.
    expect(validateKnowledgeCollection(mountSpec(join(layout.dataDir, 'advisors')), 'cabinet-external', 'internal', 'research', layout.boundaries).kind).toBe('corrupt')

    // Whole-seat declaration goes through the same validation.
    const seatRes = validateSeatKnowledge([mountSpec(layout.financeKb)], 'cabinet-external', 'internal', 'research', layout.boundaries)
    expect(seatRes.kind).toBe('corrupt')
  })

  it('BUG-783 matrix: lexical, trailing-slash, ..-normalized, symlinked and non-existent advisors spellings are refused at validation and resolution', () => {
    const layout = makeLayout()
    const alias = join(layout.root, 'alias-to-cabinet')
    symlinkSync(layout.dataDir, alias)
    const spellings = [
      layout.financeKb,
      `${layout.financeKb}/`,
      `${layout.dataDir}/shared/../advisors/finance/knowledge`,
      join(alias, 'advisors', 'finance', 'knowledge'),
      join(layout.dataDir, 'advisors', 'ghost', 'knowledge'),
    ]
    const seats: readonly SeatSpec[] = [EXT_SEAT, GEN_SEAT, SEALED_SEAT]
    for (const seat of seats) {
      for (const path of spellings) {
        const verdict = validateKnowledgeCollection(mountSpec(path), seat.preset, seat.clearance, seat.id, layout.boundaries)
        expect(verdict.kind, `${seat.preset} validate ${path}`).toBe('corrupt')
        const cols = resolveSeatKnowledgeCollections({
          dataDir: layout.dataDir,
          seat: { ...seat, knowledge: [mountSpecTyped(path)] },
          boundaries: layout.boundaries,
        })
        expect(cols.some(c => c.id === 'peek'), `${seat.preset} resolve ${path}`).toBe(false)
      }
    }

    // Resolution still refuses without boundaries: `dataDir` is a required option there.
    const noBoundaries = resolveSeatKnowledgeCollections({
      dataDir: layout.dataDir,
      seat: { ...EXT_SEAT, knowledge: [mountSpecTyped(layout.financeKb)] },
    })
    expect(noBoundaries.some(c => c.id === 'peek')).toBe(false)
  })

  it('BUG-783: resolveSeatKnowledgeCollections drops a legacy advisors-tree mount and kb_search cannot reach the other seat document', async () => {
    const layout = makeLayout()
    const seat: SeatSpec = { ...EXT_SEAT, knowledge: [mountSpecTyped(layout.financeKb)] }
    for (const boundaries of [layout.boundaries, undefined]) {
      const cols = resolveSeatKnowledgeCollections({
        dataDir: layout.dataDir,
        seat,
        ...(boundaries !== undefined ? { boundaries } : {}),
      })
      expect(cols.some(c => c.id === 'peek')).toBe(false)

      const idx = new CabinetKnowledgeIndex(':memory:')
      try {
        const res = await idx.search({ query: MARGIN_TOKEN, collections: cols })
        expect(res.hits).toEqual([])
      } finally {
        idx.close()
      }
    }
  })

  it('BUG-783: the advisors-tree fence does not over-block unrelated mounts, sibling prefix names or shared knowledge mounts', () => {
    const layout = makeLayout()
    const external = join(layout.root, 'team-handbook')
    const sibling = join(layout.dataDir, 'advisors-backup', 'knowledge')
    const sharedKb = join(layout.dataDir, 'shared', 'knowledge')
    mkdirSync(external, { recursive: true })
    mkdirSync(sibling, { recursive: true })
    writeFileSync(join(external, 'benchmark.md'), 'BENCHMARK_783\n', 'utf8')
    writeFileSync(join(sibling, 'notes.md'), 'SIBLING_783\n', 'utf8')

    for (const path of [external, sibling, sharedKb]) {
      const res = validateKnowledgeCollection(mountSpec(path), 'cabinet-external', 'internal', 'research', layout.boundaries)
      expect(res.kind, path).toBe('ok')
    }

    const seat: SeatSpec = {
      ...EXT_SEAT,
      knowledge: [
        mountSpecTyped(external, 'team'),
        mountSpecTyped(sibling, 'sibling'),
        mountSpecTyped(sharedKb, 'shared-mount'),
      ],
    }
    const cols = resolveSeatKnowledgeCollections({ dataDir: layout.dataDir, seat, boundaries: layout.boundaries })
    expect(cols.some(c => c.id === 'team')).toBe(true)
    expect(cols.some(c => c.id === 'sibling')).toBe(true)
    expect(cols.some(c => c.id === 'shared-mount')).toBe(true)
  })
})
