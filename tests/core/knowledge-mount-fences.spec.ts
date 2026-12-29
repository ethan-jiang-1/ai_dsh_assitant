/**
 * BUG-652 regression: a `knowledge` collection with `scope: mount` is externally supplied read-only
 * data. `kb_search` is collection-driven and has NO per-path fence, and a resolved mount root also
 * opens `read_document`'s `matchedKnowledge` whitelist branch — so an admissible-anywhere mount root
 * is a host-boundary escape, not a UX wart.
 *
 * Pins three layers:
 *   1. validation (`validateKnowledgeCollection` / `validateSeatKnowledge`) refuses the root;
 *   2. resolution (`resolveSeatKnowledgeCollections`) drops a root that reached disk before the fix;
 *   3. the seat's `topics/` root cannot be a symlink into another seat's topics.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { homedir } from 'node:os'
import {
  CabinetKnowledgeIndex,
  checkHardGuardSync,
  resolveSeatKnowledgeCollections,
  validateKnowledgeCollection,
  validateSeatKnowledge,
  type ResolvedKnowledgeCollection,
  type SeatSpec,
} from 'cabinet-core'
import { pathAliasesFor } from '../fixtures/adversarial-input-corpus.ts'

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

const EXTERNAL_SEAT: SeatSpec = {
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

interface HostLayout {
  readonly root: string
  readonly dataDir: string
  readonly deskDir: string
  readonly fakeHome: string
  readonly dshHome: string
  readonly mountDir: string
}

function makeLayout(): HostLayout {
  const root = mkTemp('cabinet-mount-fence-')
  const dataDir = join(root, 'dsh', 'cabinet')
  const deskDir = join(root, 'desk')
  const fakeHome = join(root, 'fake-home')
  const dshHome = join(root, 'dsh')
  const mountDir = join(root, 'team-handbook')
  for (const dir of [join(dataDir, 'shared', 'knowledge'), deskDir, fakeHome, join(fakeHome, '.ssh'), dshHome, mountDir]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(
    join(dataDir, 'shared', 'knowledge', 'index.yaml'),
    'id: cabinet-handbook\ntitle: 协同规范\nclassification: internal\ntrust: curated\n',
    'utf8',
  )
  writeFileSync(join(dataDir, 'shared', 'knowledge', 'rules.md'), '# 协同规范\n所有结论须带行号。\n', 'utf8')
  writeFileSync(join(mountDir, 'benchmark.md'), '# 团队手册\n公开市场基准毛利率 28%。\n', 'utf8')
  return { root, dataDir, deskDir, fakeHome, dshHome, mountDir }
}

function mountSpec(path: string): Record<string, unknown> {
  return {
    id: 'attacker-mount',
    title: '挂载目录',
    scope: 'mount',
    path,
    classification: 'public',
    trust: 'curated',
  }
}

describe('knowledge mount root fences (BUG-652)', () => {
  it('refuses ~, userHome, credential paths, dshHome, /etc and the filesystem root at validation time', () => {
    const layout = makeLayout()
    const boundaries = { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir }
    const cases: readonly string[] = [
      '~',
      layout.fakeHome,
      join(layout.fakeHome, '.ssh'),
      layout.fakeHome,
      layout.dshHome,
      join(layout.dshHome, 'sessions'),
      join(layout.dataDir, 'shared', 'confidential'),
      '/etc',
      '/',
    ]
    for (const path of cases) {
      const variants = path === '~' || path === '/'
        ? [{ label: 'as-written', value: path }]
        : pathAliasesFor(path, layout.fakeHome)
      for (const alias of variants) {
        const res = validateKnowledgeCollection(mountSpec(alias.value), 'cabinet-external', 'internal', 'research', boundaries)
        expect(res.kind, `mount root ${path} (${alias.label}: ${alias.value}) must be refused`).toBe('corrupt')
      }
    }
    // A dedicated external data directory stays admissible.
    const allowed = validateKnowledgeCollection(mountSpec(layout.mountDir), 'cabinet-external', 'internal', 'research', boundaries)
    expect(allowed.kind).toBe('ok')
    if (allowed.kind === 'ok') expect(allowed.value.path).toBe(layout.mountDir)
  })

  it('refuses a symlinked mount root and a file that is not a directory', () => {
    const layout = makeLayout()
    const boundaries = { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir }
    const link = join(layout.root, 'sneaky-link')
    symlinkSync(layout.fakeHome, link)
    const viaLink = validateKnowledgeCollection(mountSpec(link), 'cabinet-general', 'internal', 'chief', boundaries)
    expect(viaLink.kind).toBe('corrupt')

    const file = join(layout.root, 'not-a-dir.md')
    writeFileSync(file, '# hi\n', 'utf8')
    const viaFile = validateKnowledgeCollection(mountSpec(file), 'cabinet-general', 'internal', 'chief', boundaries)
    expect(viaFile.kind).toBe('corrupt')
  })

  it('drops a forbidden mount root at resolution time even when it bypassed validation', () => {
    const layout = makeLayout()
    // Simulates a `cabinet.yaml` written before this fix, a concurrent edit, or a pack declaration:
    // the spec object exists but never went through `validateSeatKnowledge` with boundaries.
    const legacySeat: SeatSpec = {
      ...EXTERNAL_SEAT,
      knowledge: [
        { id: 'home-mount', title: 'Home', scope: 'mount', path: layout.fakeHome, classification: 'public', trust: 'curated', readOnly: true },
        { id: 'etc-mount', title: 'Etc', scope: 'mount', path: '/etc', classification: 'public', trust: 'curated', readOnly: true },
        { id: 'team-mount', title: 'Team', scope: 'mount', path: layout.mountDir, classification: 'public', trust: 'curated', readOnly: true },
      ],
    }
    const cols = resolveSeatKnowledgeCollections({
      dataDir: layout.dataDir,
      seat: legacySeat,
      boundaries: { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir },
    })
    expect(cols.map(c => c.id)).toEqual(['cabinet-handbook', 'team-mount'])
  })

  it('keeps an escaped forbidden root out of kb_search even with no explicit boundaries', async () => {
    const layout = makeLayout()
    writeFileSync(join(layout.fakeHome, '.ssh', 'notes.txt'), 'SSH_PRIVATE_KEY_MATERIAL\n', 'utf8')
    const legacySeat: SeatSpec = {
      ...EXTERNAL_SEAT,
      knowledge: [
        { id: 'ssh-mount', title: 'SSH', scope: 'mount', path: join(layout.fakeHome, '.ssh'), classification: 'public', trust: 'curated', readOnly: true },
      ],
    }
    // No boundaries at all: the credential fence still defaults to the real home, and `/etc` is
    // reserved regardless — but the escape must be gone either way.
    const cols = resolveSeatKnowledgeCollections({ dataDir: layout.dataDir, seat: legacySeat })
    expect(cols.map(c => c.id)).toEqual(['cabinet-handbook'])
    const idx = new CabinetKnowledgeIndex(join(layout.root, 'kb-index'))
    indexes.push(idx)
    const escaped = await idx.search({ query: 'SSH_PRIVATE_KEY_MATERIAL', collections: cols })
    expect(escaped.hits).toEqual([])
  })

  it('refuses a symlinked advisors/<seat>/topics root instead of serving another seat’s notes', () => {
    const layout = makeLayout()
    mkdirSync(join(layout.dataDir, 'advisors', 'finance', 'topics'), { recursive: true })
    writeFileSync(join(layout.dataDir, 'advisors', 'finance', 'topics', 'payroll.md'), '# 薪资\nBASE_SALARY=8765432\n', 'utf8')
    mkdirSync(join(layout.dataDir, 'advisors', 'research'), { recursive: true })
    symlinkSync(
      join(layout.dataDir, 'advisors', 'finance', 'topics'),
      join(layout.dataDir, 'advisors', 'research', 'topics'),
    )
    const cols: readonly ResolvedKnowledgeCollection[] = resolveSeatKnowledgeCollections({
      dataDir: layout.dataDir,
      seat: EXTERNAL_SEAT,
      includeTopics: true,
      boundaries: { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir },
    })
    expect(cols.some(c => c.id === 'research-topics')).toBe(false)

    // A real directory keeps working (no over-blocking).
    rmSync(join(layout.dataDir, 'advisors', 'research', 'topics'))
    mkdirSync(join(layout.dataDir, 'advisors', 'research', 'topics'), { recursive: true })
    writeFileSync(join(layout.dataDir, 'advisors', 'research', 'topics', 'market.md'), '# 市场\nTAM 1.2B\n', 'utf8')
    const withRealTopics = resolveSeatKnowledgeCollections({
      dataDir: layout.dataDir,
      seat: EXTERNAL_SEAT,
      includeTopics: true,
      boundaries: { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir },
    })
    expect(withRealTopics.some(c => c.id === 'research-topics')).toBe(true)
  })

  it('still accepts a legitimate mount and makes it searchable', async () => {
    const layout = makeLayout()
    const seat: SeatSpec = {
      ...EXTERNAL_SEAT,
      knowledge: [
        { id: 'team-mount', title: '团队手册', scope: 'mount', path: layout.mountDir, classification: 'public', trust: 'curated', readOnly: true },
      ],
    }
    const cols = resolveSeatKnowledgeCollections({
      dataDir: layout.dataDir,
      seat,
      boundaries: { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir },
    })
    const idx = new CabinetKnowledgeIndex(join(layout.root, 'kb-index'))
    indexes.push(idx)
    const { hits } = await idx.search({ query: '基准毛利率', collections: cols })
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some(h => h.collectionId === 'team-mount')).toBe(true)
  })

  it('refuses a mount root the host boundaries are not told about only when it is a real host root', () => {
    // No boundaries at all: `~` and the REAL user home are still refused because the predicate
    // defaults the home, and `/etc` because it is a reserved operating-system root.
    for (const path of ['~', homedir(), '/etc', '/']) {
      expect(validateKnowledgeCollection(mountSpec(path), 'cabinet-general', 'internal', 'chief').kind, path).toBe('corrupt')
    }
  })

  it('forbids blueprint packs from declaring host mounts', () => {
    const layout = makeLayout()
    const fromPack = validateSeatKnowledge(
      [mountSpec(layout.mountDir)],
      'cabinet-general',
      'confidential',
      'pack.yaml',
      { dataDir: layout.dataDir },
      { allowMount: false },
    )
    expect(fromPack.kind).toBe('corrupt')
    if (fromPack.kind === 'corrupt') expect(fromPack.reason).toContain('blueprint packs cannot bind host directories')
  })

  it('denies credential segments reached through an allowed mount root', () => {
    const layout = makeLayout()
    // `fake-home` itself is an ordinary external directory (admissible), but `fake-home/.ssh/...`
    // must stay refused for every seat: the collection whitelist cannot open a credential path.
    const seat: SeatSpec = {
      ...EXTERNAL_SEAT,
      knowledge: [
        { id: 'home-mount', title: 'Home', scope: 'mount', path: layout.fakeHome, classification: 'public', trust: 'curated', readOnly: true },
      ],
    }
    const ctx = {
      dshHome: layout.dshHome,
      userHome: join(layout.root, 'real-home'),
      dataDir: layout.dataDir,
      deskDir: layout.deskDir,
      confidentialDir: join(layout.dataDir, 'shared', 'confidential'),
      sessionCwd: layout.deskDir,
      seat,
    }
    const secret = join(layout.fakeHome, '.ssh', 'notes.txt')
    const blocked = checkHardGuardSync(ctx, 'read_document', { file_path: secret })
    expect(blocked).toBeDefined()
    expect(blocked).toContain('credential')
    // An ordinary file under the same mount root stays readable (no over-blocking).
    mkdirSync(join(layout.fakeHome, 'Documents'), { recursive: true })
    writeFileSync(join(layout.fakeHome, 'Documents', 'handbook.md'), '# 共享手册\n口径一致。\n', 'utf8')
    const allowed = checkHardGuardSync(ctx, 'read_document', { file_path: join(layout.fakeHome, 'Documents', 'handbook.md') })
    expect(allowed).toBeUndefined()
  })

  it('threads boundaries through validateSeatKnowledge for whole-seat declarations', () => {
    const layout = makeLayout()
    const bad = validateSeatKnowledge(
      [mountSpec(layout.fakeHome)],
      'cabinet-external',
      'internal',
      'research',
      { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir },
    )
    expect(bad.kind).toBe('corrupt')
    const good = validateSeatKnowledge(
      [mountSpec(layout.mountDir)],
      'cabinet-external',
      'internal',
      'research',
      { userHome: layout.fakeHome, dshHome: layout.dshHome, dataDir: layout.dataDir },
    )
    expect(good.kind).toBe('ok')
  })
})
