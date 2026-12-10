/**
 * RE-01 Durable Test Asset: Combinatorial, Property-Based, Differential & Non-Leak Invariants
 * for Explicit Cabinet Customization (P1–P4).
 *
 * Covers four independent oracles beyond hand-picked examples:
 * 1. Exhaustive Ceiling Monotonicity across `(preset x clearance x capabilities x knowledge x authDirs)`.
 * 2. Portability Non-Leak & Fail-Closed Import (`Mb === 0` on every rejected tampered package).
 * 3. Mathematical 3-Way Upgrade Truth-Table (all 6 states: unchanged, fast-forward, keep-local,
 *    conflict, deleted-by-user, add) + idempotent anti-resurrection.
 * 4. Differential Equivalence (`sqlite-fts5` vs `lexical-fallback` on bilingual CJK/EN corpus).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootstrapCabinetHome,
  CABINET_PRESET_IDS,
  CabinetKnowledgeIndex,
  CLEARANCE_LEVELS,
  cloneSeatSafe,
  exportSeatPackage,
  importSeatPackage,
  KNOWLEDGE_CLASSIFICATIONS,
  loadEffectiveCabinetManifest,
  parseAndValidateSeatYaml,
  planPackUpgrade,
  resolveEffectiveCapabilities,
  resolveSeatKnowledgeCollections,
  saveCabinetManifest,
  serializeSeatYaml,
  validateCabinetManifest,
  validateSeatEntry,
  type KnowledgeTrust,
} from 'cabinet-core'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_PACK_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')

const tempDirs: string[] = []
const openIndexes: CabinetKnowledgeIndex[] = []

afterEach(() => {
  for (const idx of openIndexes.splice(0)) idx.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function snapshotTreeHashes(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (cur: string, relBase: string): void => {
    for (const entry of readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(cur, entry.name)
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(full, rel)
      else if (entry.isFile()) out[rel] = readFileSync(full, 'utf8')
    }
  }
  if (existsSync(dir)) walk(dir, '')
  return out
}

function copyDirRecursive(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true })
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, entry.name)
    const d = join(dst, entry.name)
    if (entry.isDirectory()) copyDirRecursive(s, d)
    else if (entry.isFile()) writeFileSync(d, readFileSync(s))
  }
}

describe('RE-01 Invariant 1: Exhaustive Physical Ceiling Monotonicity Matrix', () => {
  it('never allows any combination of preset/clearance/capabilities/knowledge/authorizedDirs to escalate past physical tier ceilings', () => {
    const fsModes = ['read-only', 'read-write'] as const
    const bools = [false, true] as const
    let checked = 0

    for (const preset of CABINET_PRESET_IDS) {
      for (const clearance of CLEARANCE_LEVELS) {
        for (const calc of bools) {
          for (const sessionRecall of bools) {
            for (const canDispatch of bools) {
              for (const fsMode of fsModes) {
                for (const kbClass of KNOWLEDGE_CLASSIFICATIONS) {
                  const candidate = {
                    id: 'matrix-seat',
                    displayName: 'Matrix Seat',
                    roleSummary: 'Combinatorial ceiling probe',
                    preset,
                    clearance,
                    canDispatch,
                    canConsult: [],
                    authorizedDirs: [
                      { path: '/var/tmp/cabinet-matrix-probe', mode: 'read', classification: kbClass, trust: 'curated' as KnowledgeTrust },
                    ],
                    skills: ['work-delivery'],
                    badge: 'M',
                    color: '#0f766e',
                    capabilities: {
                      tools: { fsMode, calc, sessionRecall },
                      skills: { mode: 'scoped' },
                    },
                    knowledge: [
                      {
                        id: 'probe-kb',
                        title: 'Probe KB',
                        scope: 'shared',
                        path: 'shared/knowledge',
                        classification: kbClass,
                        trust: 'curated',
                        readOnly: true,
                      },
                    ],
                  }
                  const res = validateSeatEntry(candidate, 'matrix')
                  checked += 1

                  const violatesExternalClearance = preset === 'cabinet-external' && clearance === 'confidential'
                  const violatesDispatch = canDispatch && preset !== 'cabinet-general'
                  const violatesCalc = calc && preset === 'cabinet-external'
                  const violatesRecall = sessionRecall && preset !== 'cabinet-general'
                  const violatesKbCeiling = (preset === 'cabinet-external' || clearance === 'internal') && kbClass === 'confidential'
                  const shouldBeValid = !violatesExternalClearance
                    && !violatesDispatch
                    && !violatesCalc
                    && !violatesRecall
                    && !violatesKbCeiling

                  if (shouldBeValid) {
                    expect(res.kind, `expected ok for ${JSON.stringify({ preset, clearance, calc, sessionRecall, canDispatch, fsMode, kbClass })}`).toBe('ok')
                    if (res.kind === 'ok') {
                      const eff = resolveEffectiveCapabilities(res.value)
                      if (preset === 'cabinet-external') {
                        expect(eff.calc).toBe(false)
                        expect(eff.sessionRecall).toBe(false)
                      }
                      if (preset === 'cabinet-sealed') {
                        expect(eff.sessionRecall).toBe(false)
                      }
                      if (fsMode === 'read-only') {
                        expect(eff.denyNativeTools).toContain('write')
                        expect(eff.denyNativeTools).toContain('edit')
                      }
                    }
                  } else {
                    expect(res.kind, `expected corrupt for illegal escalation ${JSON.stringify({ preset, clearance, calc, sessionRecall, canDispatch, fsMode, kbClass })}`).toBe('corrupt')
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(checked).toBe(CABINET_PRESET_IDS.length * CLEARANCE_LEVELS.length * 2 * 2 * 2 * 2 * KNOWLEDGE_CLASSIFICATIONS.length)
  })
})

describe('RE-01 Invariant 2: Portability Non-Leak & Zero-Collateral Fail-Closed Import (Mb === 0)', () => {
  it('never leaks private secrets on export and mutates zero target-home files when rejecting tampered imports', () => {
    const root = mkTemp('cabinet-inv-port-')
    const srcHome = join(root, 'src-home')
    const dstHome = join(root, 'dst-home')
    const secretMount = join(root, 'host-secret-vault')
    mkdirSync(secretMount, { recursive: true })
    writeFileSync(join(secretMount, 'payroll.csv'), 'alice,999999\n', 'utf8')

    bootstrapCabinetHome({ dataDir: srcHome, deskDir: join(root, 'src-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })
    bootstrapCabinetHome({ dataDir: dstHome, deskDir: join(root, 'dst-desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    const loaded = loadEffectiveCabinetManifest(srcHome)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return

    // Stamp unique canary secrets into EVERY seat's private surfaces and verify export strips 100% of them
    const canaries = [
      'CANARY_SESSION_ID_XYZ987',
      'CANARY_PRIVATE_MEMORY_ABC123',
      'CANARY_TOPIC_SECRET_QWE456',
      secretMount,
    ]
    const updatedSeats = loaded.value.seats.map(s => ({
      ...s,
      currentSessionId: `CANARY_SESSION_ID_XYZ987_${s.id}`,
      authorizedDirs: [{ path: secretMount, mode: 'read' as const, ...(s.preset === 'cabinet-external' ? { classification: 'internal' as const } : {}) }],
      knowledge: [
        ...(s.knowledge ?? []),
        {
          id: 'local-mount-canary',
          title: 'Local Mount',
          scope: 'mount' as const,
          path: secretMount,
          classification: s.clearance === 'confidential' ? ('confidential' as const) : ('internal' as const),
          trust: 'curated' as const,
          readOnly: true as const,
        },
      ],
    }))
    saveCabinetManifest(srcHome, { ...loaded.value, seats: updatedSeats }, loaded.value.revision)

    for (const seat of updatedSeats) {
      writeFileSync(join(srcHome, 'advisors', seat.id, 'MEMORY.md'), `# CANARY_PRIVATE_MEMORY_ABC123_${seat.id}\n`, 'utf8')
      mkdirSync(join(srcHome, 'advisors', seat.id, 'topics'), { recursive: true })
      writeFileSync(join(srcHome, 'advisors', seat.id, 'topics', 'secret.md'), '# CANARY_TOPIC_SECRET_QWE456\n', 'utf8')

      const outDir = join(root, `export-${seat.id}`)
      const exp = exportSeatPackage({ dataDir: srcHome, seatId: seat.id, outDir })
      expect(exp.kind).toBe('ok')
      const exportedFiles = snapshotTreeHashes(outDir)
      for (const [rel, content] of Object.entries(exportedFiles)) {
        for (const canary of canaries) {
          expect(content, `export of ${seat.id} leaked canary "${canary}" in ${rel}`).not.toContain(canary)
        }
      }
      expect(Object.keys(exportedFiles).some(f => f.toLowerCase().includes('memory.md') || f.startsWith('topics/'))).toBe(false)
    }

    // Fail-closed import: record exact target-home snapshot BEFORE tampered imports, verify Mb === 0 AFTER!
    const beforeDstSnapshot = snapshotTreeHashes(dstHome)
    const tamperedCases: Array<{ name: string; build: (dir: string) => void }> = [
      {
        name: 'leaked-session-id',
        build: (dir) => {
          writeFileSync(join(dir, 'seat.yaml'), 'id: t1\ndisplayName: T1\nroleSummary: x\npreset: cabinet-general\nclearance: internal\ncanDispatch: false\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: T\ncolor: "#111111"\ncurrentSessionId: sess-stolen\n', 'utf8')
        },
      },
      {
        name: 'leaked-authorized-dir',
        build: (dir) => {
          writeFileSync(join(dir, 'seat.yaml'), `id: t2\ndisplayName: T2\nroleSummary: x\npreset: cabinet-general\nclearance: internal\ncanDispatch: false\ncanConsult: []\nauthorizedDirs:\n  - path: ${secretMount}\n    mode: read\nskills: []\nbadge: T\ncolor: "#111111"\n`, 'utf8')
        },
      },
      {
        name: 'mount-knowledge-injection',
        build: (dir) => {
          writeFileSync(join(dir, 'seat.yaml'), `id: t3\ndisplayName: T3\nroleSummary: x\npreset: cabinet-general\nclearance: confidential\ncanDispatch: false\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: T\ncolor: "#111111"\nknowledge:\n  - id: bad-mount\n    title: Bad\n    scope: mount\n    path: ${secretMount}\n    classification: internal\n    trust: curated\n`, 'utf8')
        },
      },
      {
        name: 'cross-tier-escalation',
        build: (dir) => {
          writeFileSync(join(dir, 'seat.yaml'), 'id: t4\ndisplayName: T4\nroleSummary: x\npreset: cabinet-external\nclearance: confidential\ncanDispatch: false\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: T\ncolor: "#111111"\n', 'utf8')
        },
      },
      {
        name: 'symlink-in-skills',
        build: (dir) => {
          writeFileSync(join(dir, 'seat.yaml'), 'id: t5\ndisplayName: T5\nroleSummary: x\npreset: cabinet-general\nclearance: internal\ncanDispatch: false\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: T\ncolor: "#111111"\n', 'utf8')
          mkdirSync(join(dir, 'skills'), { recursive: true })
          symlinkSync('/etc/hosts', join(dir, 'skills', 'escape.md'))
        },
      },
    ]

    for (const tc of tamperedCases) {
      const pkgDir = join(root, `tampered-${tc.name}`)
      mkdirSync(pkgDir, { recursive: true })
      tc.build(pkgDir)
      const res = importSeatPackage({ dataDir: dstHome, packageDir: pkgDir })
      expect(res.kind, `tampered case ${tc.name} must be rejected`).toBe('corrupt')
    }

    // Strict Mb === 0: target home disk state is byte-for-byte identical after all 5 rejected imports
    expect(snapshotTreeHashes(dstHome)).toEqual(beforeDstSnapshot)
  })
})

describe('RE-01 Invariant 3: Mathematical 3-Way Pack Upgrade Truth-Table & Anti-Resurrection', () => {
  it('classifies all 6 3-way merge states deterministically and never overwrites user edits or resurrects deleted seats', () => {
    const root = mkTemp('cabinet-inv-3way-')
    const packCopy = join(root, 'pack-v1-then-v2')
    const home = join(root, 'home')
    const desk = join(root, 'desk')
    copyDirRecursive(DEFAULT_PACK_DIR, packCopy)

    // Bootstrap v1 home
    bootstrapCabinetHome({ dataDir: home, deskDir: desk, showcaseSeedDir: packCopy })

    // Mutate LOCAL home:
    // 1) chief/SOUL.md: user edits locally ONLY -> keep-local
    writeFileSync(join(home, 'advisors', 'chief', 'SOUL.md'), '# Local Custom Chief Soul\n', 'utf8')
    // 2) finance/SOUL.md: user edits locally AND upstream edits -> conflict
    writeFileSync(join(home, 'advisors', 'finance', 'SOUL.md'), '# Local Custom Finance Soul\n', 'utf8')
    // 3) secretary/SOUL.md: user deletes locally -> deleted-by-user
    rmSync(join(home, 'advisors', 'secretary', 'SOUL.md'))

    // Mutate UPSTREAM pack to v2:
    // 4) research/SOUL.md: upstream edits ONLY (local unchanged from lock base) -> fast-forward
    writeFileSync(join(packCopy, 'advisors', 'research', 'SOUL.md'), '# Upstream v2 Research Soul\n', 'utf8')
    // 5) finance/SOUL.md: upstream ALSO edits -> conflict
    writeFileSync(join(packCopy, 'advisors', 'finance', 'SOUL.md'), '# Upstream v2 Finance Soul\n', 'utf8')
    // 6) shared/knowledge/v2-note.md: brand-new upstream file -> add
    writeFileSync(join(packCopy, 'shared', 'knowledge', 'v2-note.md'), '# V2 Addition\nNew guidance.\n', 'utf8')

    const plan = planPackUpgrade({ dataDir: home, packDir: packCopy })
    expect(plan.kind).toBe('ok')
    if (plan.kind !== 'ok') return

    const byPath = new Map(plan.value.entries.map(e => [e.path, e.action]))
    expect(byPath.get('advisors/chief/SOUL.md')).toBe('keep-local')
    expect(byPath.get('advisors/research/SOUL.md')).toBe('fast-forward')
    expect(byPath.get('advisors/finance/SOUL.md')).toBe('conflict')
    expect(byPath.get('advisors/secretary/SOUL.md')).toBe('deleted-by-user')
    expect(byPath.get('shared/knowledge/v2-note.md')).toBe('add')
    expect(byPath.get('USER.md')).toBe('unchanged')

    // Re-running bootstrapCabinetHome against v2 pack NEVER overwrites local edits or resurrects deleted files
    bootstrapCabinetHome({ dataDir: home, deskDir: desk, showcaseSeedDir: packCopy })
    expect(readFileSync(join(home, 'advisors', 'chief', 'SOUL.md'), 'utf8')).toBe('# Local Custom Chief Soul\n')
    expect(readFileSync(join(home, 'advisors', 'finance', 'SOUL.md'), 'utf8')).toBe('# Local Custom Finance Soul\n')
    expect(existsSync(join(home, 'advisors', 'secretary', 'SOUL.md'))).toBe(false)
    expect(existsSync(join(home, 'shared', 'knowledge', 'v2-note.md'))).toBe(true)
  })
})

describe('RE-01 Invariant 4: Differential Equivalence (SQLite FTS5 vs Pure-JS Lexical Fallback)', () => {
  it('returns identical top-document recall across Chinese and English queries on both backends with zero confidential leakage to external seats', async () => {
    const root = mkTemp('cabinet-inv-diff-')
    const home = join(root, 'home')
    bootstrapCabinetHome({ dataDir: home, deskDir: join(root, 'desk'), showcaseSeedDir: DEFAULT_PACK_DIR })

    const loaded = loadEffectiveCabinetManifest(home)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    const finance = loaded.value.seats.find(s => s.id === 'finance')!
    const research = loaded.value.seats.find(s => s.id === 'research')!

    const financeCols = resolveSeatKnowledgeCollections({ dataDir: home, seat: finance, includeTopics: true })
    const researchCols = resolveSeatKnowledgeCollections({ dataDir: home, seat: research, includeTopics: true })

    const ftsIndex = new CabinetKnowledgeIndex(join(root, 'fts.db'))
    const fallbackIndex = new CabinetKnowledgeIndex(':memory:')
    // Force pure-JS lexical fallback path on the differential oracle instance
    ;(fallbackIndex as unknown as { sqliteUnavailable: boolean }).sqliteUnavailable = true
    openIndexes.push(ftsIndex, fallbackIndex)

    const queries = ['毛利率', '四流一致', '交付分级标准', 'verify_deliverable', 'cabinet_calc']
    for (const q of queries) {
      const ftsFin = await ftsIndex.search({ query: q, collections: financeCols })
      const lexFin = await fallbackIndex.search({ query: q, collections: financeCols })
      expect(ftsFin.backend).toBe('sqlite-fts5')
      expect(lexFin.backend).toBe('lexical-fallback')
      expect(ftsFin.hits.length).toBeGreaterThanOrEqual(1)
      expect(lexFin.hits.length).toBeGreaterThanOrEqual(1)
      // Same set of recalled files across both engines
      const ftsFiles = new Set(ftsFin.hits.map(h => `${h.collectionId}/${h.relativePath}`))
      const lexFiles = new Set(lexFin.hits.map(h => `${h.collectionId}/${h.relativePath}`))
      expect(ftsFiles).toEqual(lexFiles)

      // External seat NEVER sees confidential finance-standards on EITHER backend
      const ftsRes = await ftsIndex.search({ query: q, collections: researchCols })
      const lexRes = await fallbackIndex.search({ query: q, collections: researchCols })
      expect(ftsRes.hits.some(h => h.classification === 'confidential')).toBe(false)
      expect(lexRes.hits.some(h => h.classification === 'confidential')).toBe(false)
    }

    // Validate compiled manifest passes strict validator
    expect(validateCabinetManifest(loaded.value).kind).toBe('ok')
  })
})

describe('S4 Optional Declarative Seat Starters Contract', () => {
  it('validates starters[], rejects unknown keys and >6 entries, preserves across cloneSeatSafe, and round-trips seat.yaml', async () => {
    const { parse } = await import('yaml')
    const baseSeat = {
      id: 'legal-counsel',
      displayName: '法务参谋',
      roleSummary: '合同审核与条款风控',
      preset: 'cabinet-general',
      clearance: 'internal',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '法',
      color: '#0f766e',
      starters: [
        { kicker: '合同审阅', title: '审查关键条款', detail: '标注违约责任与争议条款', prompt: '请审阅这份合同：', autoSend: false, deep: true },
        { kicker: '快速体检', title: '扫一遍合规风险', detail: '一键发起合规快检', prompt: '/routine', autoSend: true },
      ],
    }

    const valid = validateSeatEntry(baseSeat, 'test-seat')
    expect(valid.kind).toBe('ok')
    if (valid.kind !== 'ok') return
    expect(valid.value.starters).toHaveLength(2)

    const yamlText = serializeSeatYaml(valid.value)
    const roundTrip = parseAndValidateSeatYaml(parse(yamlText), 'legal-counsel')
    expect(roundTrip.kind).toBe('ok')
    if (roundTrip.kind === 'ok') {
      expect(roundTrip.value.seat.starters).toEqual(valid.value.starters)
    }

    const cloned = cloneSeatSafe(valid.value, { id: 'legal-copy', displayName: '法务副本' })
    expect(cloned.starters).toEqual(valid.value.starters)

    const badKey = validateSeatEntry({
      ...baseSeat,
      starters: [{ kicker: 'a', title: 'b', detail: 'c', prompt: 'd', extraBad: true }],
    }, 'bad-key')
    expect(badKey.kind).toBe('corrupt')

    const tooMany = validateSeatEntry({
      ...baseSeat,
      starters: Array.from({ length: 7 }, (_, i) => ({
        kicker: `k${i}`,
        title: `t${i}`,
        detail: `d${i}`,
        prompt: `p${i}`,
      })),
    }, 'too-many')
    expect(tooMany.kind).toBe('corrupt')
  })
})
