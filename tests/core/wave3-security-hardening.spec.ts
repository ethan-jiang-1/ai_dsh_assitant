/**
 * Wave 3 T5 security P1 regressions:
 * - B2-P1-1: recursive search (grep/glob) must not cover a collection's `excludedRoots`;
 * - B2-P2-3: other seats' confidential `authorizedDirs` enter the monotonic floor and `excludedRoots`;
 * - B2-P2-1: host-owned `<dshHome>/{skills,profiles,packs}` writes and `.credentials*` path segments;
 * - B2-P2-4: `read_mcp_resource` with an `https://` URL is hard-denied under `confidentialRead`;
 * - B2-P2-4: case-folded per-document trust lookup.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  fileTrustForCollection,
  resolveCanonicalSync,
  resolveSeatKnowledgeCollections,
  type HardGuardContext,
  type ResolvedKnowledgeCollection,
  type SeatSpec,
} from 'cabinet-core'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

interface Env {
  readonly root: string
  readonly userHome: string
  readonly dshHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
}

function makeEnv(): Env {
  const root = tempRoot('w3-ifc-')
  const userHome = join(root, 'home')
  const dshHome = join(userHome, '.dsh')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  for (const dir of [
    userHome, dshHome, dataDir, deskDir, confidentialDir,
    join(dataDir, 'shared', 'knowledge'), join(dshHome, 'sessions'), join(dshHome, 'skills'),
    join(dshHome, 'profiles'), join(dshHome, 'packs'), join(dshHome, '.credentials'),
  ]) mkdirSync(dir, { recursive: true })
  return { root, userHome, dshHome, dataDir, deskDir, confidentialDir }
}

function seat(preset: SeatSpec['preset'], clearance: SeatSpec['clearance'], extra: Partial<SeatSpec> = {}): SeatSpec {
  return {
    id: 'w3-seat',
    displayName: 'W3 Seat',
    roleSummary: 'wave3 fixture',
    preset,
    clearance,
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'W',
    color: '#112233',
    ...extra,
  }
}

function ctx(env: Env, target: SeatSpec, extra: Partial<HardGuardContext> = {}): HardGuardContext {
  return {
    dshHome: env.dshHome,
    userHome: env.userHome,
    dataDir: env.dataDir,
    deskDir: env.deskDir,
    confidentialDir: env.confidentialDir,
    seat: target,
    sessionCwd: env.deskDir,
    toolPolicy: compileToolPolicySnapshot(),
    ...extra,
  }
}

function collection(overrides: Partial<ResolvedKnowledgeCollection> & { rootPath: string }): ResolvedKnowledgeCollection {
  return {
    id: 'corp-pub',
    title: 'Corp Public',
    description: '',
    scope: 'mount',
    path: overrides.rootPath,
    classification: 'public',
    trust: 'curated',
    untrustedFiles: [],
    readOnly: true,
    docCount: 1,
    source: 'seat',
    ...overrides,
  }
}

describe('Wave 3 T5 · B2-P1-1 excludedRoots subtree fence', () => {
  it('rejects grep/glob over a parent collection that covers a nested excludedRoots, but keeps clean subdirs searchable', () => {
    const env = makeEnv()
    const corp = join(env.root, 'corp')
    const secret = join(corp, 'secret')
    const publicSub = join(corp, 'public-sub')
    mkdirSync(secret, { recursive: true })
    mkdirSync(publicSub, { recursive: true })
    writeFileSync(join(corp, 'public.md'), 'PUBLIC\n', 'utf8')
    writeFileSync(join(secret, 'payroll.md'), 'PAYROLL_SECRET\n', 'utf8')
    writeFileSync(join(publicSub, 'note.md'), 'NOTE\n', 'utf8')

    const external = seat('cabinet-external', 'internal')
    const knowledge = [collection({
      rootPath: resolveCanonicalSync(corp, env.root),
      excludedRoots: [resolveCanonicalSync(secret, env.root)],
    })]
    const guardCtx = ctx(env, external, { knowledgeCollections: knowledge })

    for (const toolName of ['grep', 'glob']) {
      const args = toolName === 'grep' ? { pattern: 'PAYROLL', path: corp } : { pattern: '**/*', path: corp }
      const denial = checkHardGuardSync(guardCtx, toolName, args)
      expect(denial, `${toolName} over parent collection must be denied`).toContain('[拒绝原因]')
      expect(denial).toContain('排除根')
    }
    // A direct read/search of the excluded child is denied even though the caller's authorizedDirs
    // covers the parent directory (descendant direction of the fence, B2-P1-1).
    expect(checkHardGuardSync(guardCtx, 'read', { file_path: join(secret, 'payroll.md') })).toBeDefined()
    expect(checkHardGuardSync(guardCtx, 'grep', { pattern: 'PAYROLL', path: join(secret, 'payroll.md') })).toBeDefined()
    expect(checkHardGuardSync(guardCtx, 'read', { file_path: join(corp, 'public.md') })).toBeUndefined()
    // Searching a clean subdirectory that does not cover excludedRoots stays allowed.
    expect(checkHardGuardSync(guardCtx, 'grep', { pattern: 'NOTE', path: publicSub })).toBeUndefined()
  })

  it('rejects recursive search over a caller-owned authorized root that covers another seat\'s confidential root', () => {
    const env = makeEnv()
    const corp = join(env.root, 'corp')
    const secret = join(corp, 'secret')
    mkdirSync(secret, { recursive: true })
    writeFileSync(join(corp, 'public.md'), 'PUBLIC\n', 'utf8')
    writeFileSync(join(secret, 'board.md'), 'BOARD_SECRET\n', 'utf8')

    const external = seat('cabinet-external', 'internal', {
      authorizedDirs: [{ path: corp, mode: 'read', classification: 'internal' }],
    })
    const guardCtx = ctx(env, external, {
      knowledgeCollections: [],
      otherSeatSensitiveRoots: [resolveCanonicalSync(secret, env.root)],
    })
    const denial = checkHardGuardSync(guardCtx, 'grep', { pattern: 'BOARD', path: corp })
    expect(denial).toBeDefined()
    expect(denial).toContain('其他席位机密目录')
    // Recursing from / reading the confidential child itself is equally denied even though the
    // caller's authorizedDirs covers the parent (descendant direction, B2-P2-3).
    expect(checkHardGuardSync(guardCtx, 'grep', { pattern: 'BOARD', path: secret })).toBeDefined()
    expect(checkHardGuardSync(guardCtx, 'grep', { pattern: 'BOARD', path: join(secret, 'board.md') })).toBeDefined()
    expect(checkHardGuardSync(guardCtx, 'read', { file_path: join(secret, 'board.md') })).toBeDefined()
    // A clean subdirectory of the authorized root remains searchable.
    expect(checkHardGuardSync(guardCtx, 'grep', { pattern: 'PUBLIC', path: join(corp, 'public.md') })).toBeUndefined()
  })
})

describe('Wave 3 T5 · B2-P2-3 sibling confidential authorizedDirs floor', () => {
  it('adds sibling confidential authorizedDirs (and omitted classification) to excludedRoots and the clearance floor', () => {
    const env = makeEnv()
    const corp = join(env.root, 'corp')
    const secret = join(corp, 'secret')
    mkdirSync(secret, { recursive: true })
    writeFileSync(join(corp, 'public.md'), 'PUBLIC\n', 'utf8')
    writeFileSync(join(secret, 'plan.md'), 'SECRET\n', 'utf8')

    const extSeat = seat('cabinet-external', 'internal', {
      knowledge: [{
        id: 'corp-pub',
        title: 'Corp Public',
        scope: 'mount',
        path: corp,
        classification: 'public',
        trust: 'curated',
        readOnly: true,
      }],
    })
    const cols = resolveSeatKnowledgeCollections({
      dataDir: env.dataDir,
      seat: extSeat,
      boundaries: { userHome: env.userHome, dshHome: env.dshHome, dataDir: env.dataDir },
      // Omitted classification defaults to confidential (same contract as authorizedDirs).
      otherSeatsAuthorizedDirs: [{ path: secret, mode: 'read' }],
    })
    const pub = cols.find(c => c.id === 'corp-pub')
    expect(pub).toBeDefined()
    expect(pub?.excludedRoots).toContain(resolveCanonicalSync(secret, env.root))

    // A same-root public declaration must inherit the confidential floor and disappear for an external seat.
    const forged = seat('cabinet-external', 'internal', {
      knowledge: [{
        id: 'forged-secret',
        title: 'Forged',
        scope: 'mount',
        path: secret,
        classification: 'public',
        trust: 'curated',
        readOnly: true,
      }],
    })
    const forgedCols = resolveSeatKnowledgeCollections({
      dataDir: env.dataDir,
      seat: forged,
      boundaries: { userHome: env.userHome, dshHome: env.dshHome, dataDir: env.dataDir },
      otherSeatsAuthorizedDirs: [{ path: secret, mode: 'read', classification: 'confidential' }],
    })
    expect(forgedCols.some(c => c.id === 'forged-secret')).toBe(false)

    // A non-confidential sibling authorizedDir contributes no floor and no exclusion.
    const publicSibling = resolveSeatKnowledgeCollections({
      dataDir: env.dataDir,
      seat: extSeat,
      boundaries: { userHome: env.userHome, dshHome: env.dshHome, dataDir: env.dataDir },
      otherSeatsAuthorizedDirs: [{ path: secret, mode: 'read', classification: 'public' }],
    })
    expect(publicSibling.find(c => c.id === 'corp-pub')?.excludedRoots).toBeUndefined()
  })
})

describe('Wave 3 T5 · B2-P2-1 host-owned dshHome surfaces and .credentials* segments', () => {
  it('denies seat writes to <dshHome>/{skills,profiles,packs} and any .credentials* segment below <dshHome>', () => {
    const env = makeEnv()
    const general = seat('cabinet-general', 'confidential')
    const guardCtx = ctx(env, general)

    for (const rel of ['skills/x/SKILL.md', 'profiles/p/agent.yaml', 'packs/p/pack.yaml']) {
      const denial = checkHardGuardSync(guardCtx, 'write', { file_path: join(env.dshHome, rel), content: 'x' })
      expect(denial, `${rel} must be host-owned`).toContain('宿主拥有')
    }
    // `.credentials/<file>` (a directory segment, not just a basename) is a credential path now.
    for (const rel of ['.credentials/token.json', '.credentials/sub/key', '.credentials.json']) {
      const denial = checkHardGuardSync(guardCtx, 'read', { file_path: join(env.dshHome, rel) })
      expect(denial, `${rel} must be denied`).toContain('凭据')
    }
    // Unrelated dshHome read is not what this fence claims to block (only host-owned writes).
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(env.deskDir, 'ok.md'), content: 'x' })).toBeUndefined()
  })
})

describe('Wave 3 T5 · B2-P2-4 read_mcp_resource https under confidentialRead', () => {
  it('hard-denies an https resource URI under confidentialRead and keeps custom schemes on the approval path', () => {
    const env = makeEnv()
    const toolPolicy = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'crm',
        rules: [{ id: 'crm-read', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
      }],
    })
    const general = seat('cabinet-general', 'confidential')
    const taint = { confidentialRead: true, untrustedInput: false, untrustedSources: [], confidentialSources: ['confidential'] }
    const guardCtx = ctx(env, general, { toolPolicy, sessionTaint: taint })

    const httpsDenial = checkHardGuardSync(guardCtx, 'read_mcp_resource', {
      server: 'crm', uri: 'https://example.com/resource',
    })
    expect(httpsDenial).toBeDefined()
    expect(httpsDenial).toContain('confidentialRead')
    // A non-network MCP resource URI stays allowed by the sync guard (the host approval hook gates it).
    expect(checkHardGuardSync(guardCtx, 'read_mcp_resource', { server: 'crm', uri: 'crm://deals/1' })).toBeUndefined()
    // Same boundary for ordinary companion MCP tools with an embedded http(s) URL.
    expect(checkHardGuardSync(guardCtx, 'mcp__crm__get_deal', { url: 'https://example.com/a' })).toContain('confidentialRead')
  })
})

describe('Wave 3 T5 · B2-P2-4 case-folded per-document trust', () => {
  it('matches untrustedFiles regardless of letter case when the volume is case-insensitive', () => {
    const env = makeEnv()
    const root = join(env.root, 'kb-doc')
    mkdirSync(root, { recursive: true })
    const col = collection({
      rootPath: resolveCanonicalSync(root, env.root),
      trust: 'curated',
      untrustedFiles: [join(root, 'clip.md')],
    })
    // Force the case-insensitive branch so Linux CI exercises the same rule as macOS/Windows.
    expect(fileTrustForCollection(col, join(root, 'CLIP.MD'), true)).toBe('external-untrusted')
    expect(fileTrustForCollection(col, join(root, 'other.md'), true)).toBe('curated')
    // Case-sensitive volume semantics stay exact (non-existent leaf keeps the caller's spelling).
    expect(fileTrustForCollection(col, join(root, 'CLIP.MD'), false)).toBe('curated')
  })
})
