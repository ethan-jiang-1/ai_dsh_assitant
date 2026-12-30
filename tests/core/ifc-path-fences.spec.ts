/**
 * Round-1 S1 regressions: tilde / double-slash / unkeyed-write / SSRF proxy / reserved roots /
 * nested readonly authorized dirs / symlink alias walks (BUG-671, 672, 673, 674, 692, 693, 694).
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SafeBoundaryFs,
  WriteApproverState,
  asRelativePath,
  assertAllowedExternalRoot,
  checkHardGuardSync,
  compileToolPolicySnapshot,
  findSymlinkBelowRoot,
  isUrlCoveredByOutboundProxy,
  looksLikeLocalPath,
  resolveCanonicalSync,
  runOfflineCalc,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'
import { resolveAndReadFencedDeliverableTarget } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { pathAliasesFor } from '../fixtures/adversarial-input-corpus.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/ifc-round1-s1', import.meta.url))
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

function makeEnv() {
  const root = tempRoot('s1-')
  const userHome = join(root, 'home')
  const dshHome = join(userHome, '.dsh')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  for (const d of [
    userHome, dshHome, dataDir, deskDir, confidentialDir,
    join(dshHome, 'sessions'), join(dataDir, 'advisors', 'ext'), join(dataDir, 'shared', 'knowledge'),
  ]) mkdirSync(d, { recursive: true })
  writeFileSync(join(confidentialDir, 'secret.md'), 'TOP SECRET\n', 'utf8')
  writeFileSync(join(userHome, '.bashrc'), 'export X=1\n', 'utf8')
  writeFileSync(join(userHome, 'note.md'), 'ok\n', 'utf8')
  writeFileSync(join(dataDir, 'USER.md'), '# User\n', 'utf8')
  writeFileSync(join(dshHome, 'sessions', 's.jsonl'), '{}\n', 'utf8')
  writeFileSync(join(deskDir, 'note.md'), 'ok\n', 'utf8')

  const externalSeat: SeatSpec = {
    id: 'ext',
    displayName: 'External',
    roleSummary: 'External',
    preset: 'cabinet-external',
    clearance: 'internal',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'E',
    color: '#059669',
  }
  const generalSeat: SeatSpec = {
    ...externalSeat,
    id: 'gen',
    displayName: 'General',
    preset: 'cabinet-general',
    clearance: 'confidential',
  }
  const toolPolicy = compileToolPolicySnapshot({
    companionSources: [{
      sourceId: 's1-filesystem-mcp',
      rules: [{
        id: 's1-fs-mcp',
        match: 'mcp__filesystem__*',
        allowedTiers: ['cabinet-general', 'cabinet-external'],
        risk: 'read',
      }],
    }],
  })
  const externalCtx: HardGuardContext = {
    dshHome, userHome, dataDir, deskDir, confidentialDir, seat: externalSeat, sessionCwd: deskDir, toolPolicy,
  }
  const generalCtx: HardGuardContext = { ...externalCtx, seat: generalSeat, toolPolicy }
  return { root, userHome, dshHome, dataDir, deskDir, confidentialDir, externalSeat, generalSeat, externalCtx, generalCtx }
}

describe('Round-1 S1 path fences', () => {
  it('tilde paths and shared path aliases are expanded before hard-guard fences and WriteApprover auto-approval', () => {
    const env = makeEnv()
    const ctx = env.externalCtx
    const secretFile = join(env.confidentialDir, 'secret.md')
    for (const alias of pathAliasesFor(secretFile, env.userHome)) {
      expect(checkHardGuardSync(ctx, 'read', { file_path: alias.value }), alias.label).toContain('拒绝原因')
    }
    for (const alias of pathAliasesFor(join(env.userHome, '.bashrc'), env.userHome)) {
      expect(checkHardGuardSync(ctx, 'write', { file_path: alias.value }), alias.label).toContain('拒绝原因')
    }
    for (const alias of pathAliasesFor(join(env.dataDir, 'USER.md'), env.userHome)) {
      expect(checkHardGuardSync(ctx, 'write', { file_path: alias.value }), alias.label).toContain('拒绝原因')
    }
    for (const alias of pathAliasesFor(join(env.dshHome, 'sessions'), env.userHome)) {
      expect(checkHardGuardSync(ctx, 'glob', { path: alias.value, pattern: '*' }), alias.label).toContain('拒绝原因')
    }
    // Expansion must not turn allowed reads into denials for a general seat.
    expect(checkHardGuardSync(env.generalCtx, 'read', { file_path: '~/note.md' })).toBeUndefined()

    const approver = new WriteApproverState()
    approver.trackStart({
      callId: 'c1', agentId: 'a1', toolName: 'write', args: { file_path: '~/.bashrc' }, sessionCwd: env.deskDir,
    })
    expect(approver.shouldAutoApprove({
      callId: 'c1', agentId: 'a1', toolName: 'write', reason: 'write outside workspace', deskDir: env.deskDir,
      authorizedDirs: [], userHome: env.userHome,
    })).toBe(false)
  })

  it('double-slash POSIX spellings are still fenced as local paths', () => {
    const env = makeEnv()
    expect(looksLikeLocalPath('//etc/passwd')).toBe(true)
    const doubleSlashSecret = `//${join(env.confidentialDir, 'secret.md').slice(1)}`
    expect(checkHardGuardSync(env.externalCtx, 'mcp__filesystem__read_file', { target_file: doubleSlashSecret })).toContain('拒绝原因')
  })

  it('an unkeyed MCP write to a not-yet-existing outside path is fenced', () => {
    const env = makeEnv()
    const outside = join(env.root, 'outside-new', 'pwned.txt')
    expect(checkHardGuardSync(env.externalCtx, 'mcp__filesystem__write_file', { output_file: outside, content: 'x' }))
      .toContain('拒绝原因')
    expect(checkHardGuardSync(env.externalCtx, 'mcp__filesystem__write_file', {
      output_file: join(env.deskDir, 'out.txt'), content: 'x',
    })).toBeUndefined()
  })

  it('URL proxy coverage mirrors dsh-http-proxy (scheme slots, SOCKS reject, NO_PROXY)', () => {
    expect(isUrlCoveredByOutboundProxy('http://rebind.example/x', { ALL_PROXY: 'socks5://127.0.0.1:1080' })).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://rebind.example/x', { HTTPS_PROXY: 'http://127.0.0.1:8080' })).toBe(false)
    expect(isUrlCoveredByOutboundProxy('https://rebind.example/x', { HTTPS_PROXY: 'http://127.0.0.1:8080' })).toBe(true)
    expect(isUrlCoveredByOutboundProxy('http://rebind.example/x', {
      HTTP_PROXY: 'http://127.0.0.1:8080', NO_PROXY: 'rebind.example',
    })).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://rebind.example/x', { HTTP_PROXY: 'http://127.0.0.1:8080' })).toBe(true)
  })

  it('reserved system trees are refused for every descendant path', () => {
    expect(assertAllowedExternalRoot('/private/etc')).toBeDefined()
    expect(assertAllowedExternalRoot('/etc/ssl')).toBeDefined()
    expect(assertAllowedExternalRoot('/Library/Keychains')).toBeDefined()
    const allowed = tempRoot('allowed-root-')
    expect(assertAllowedExternalRoot(allowed)).toBeUndefined()
  })

  it('a read-only authorized dir inside deskDir still blocks writes', () => {
    const env = makeEnv()
    const roDir = join(env.deskDir, 'readonly-ref')
    mkdirSync(roDir, { recursive: true })
    writeFileSync(join(roDir, 'a.md'), 'ref\n', 'utf8')
    const seat: SeatSpec = { ...env.generalSeat, authorizedDirs: [{ path: roDir, mode: 'read' }] }
    const ctx: HardGuardContext = { ...env.generalCtx, seat }
    expect(checkHardGuardSync(ctx, 'write', { file_path: join(roDir, 'a.md') })).toContain('拒绝原因')
    // Ordinary desk writes still pass.
    expect(checkHardGuardSync(ctx, 'write', { file_path: join(env.deskDir, 'plain.md') })).toBeUndefined()
  })

  it('internal parent symlinks are refused by SafeBoundaryFs, the fenced deliverable, and cabinet_calc', async () => {
    const sroot = join(tempRoot('sbfs-'), 'root')
    mkdirSync(join(sroot, 'sub'), { recursive: true })
    writeFileSync(join(sroot, 'sub', 'a.txt'), 'x', 'utf8')
    symlinkSync(join(sroot, 'sub'), join(sroot, 'link'))
    const opened = SafeBoundaryFs.open({ root: sroot, label: 's1 root' })
    expect(opened.kind).toBe('ok')
    if (opened.kind === 'ok') {
      const linked = asRelativePath('link/a.txt')
      const direct = asRelativePath('sub/a.txt')
      expect(linked.kind).toBe('ok')
      expect(direct.kind).toBe('ok')
      if (linked.kind === 'ok' && direct.kind === 'ok') {
        expect(opened.value.readText(linked.value).kind).toBe('escaped')
        expect(opened.value.readText(direct.value).kind).toBe('ok')
      }
    }

    const fencedRoot = tempRoot('fenced-')
    const desk = join(fencedRoot, 'desk')
    mkdirSync(join(desk, 'sub'), { recursive: true })
    writeFileSync(join(desk, 'sub', 'target.md'), '# Title\n', 'utf8')
    symlinkSync(join(desk, 'sub'), join(desk, 'linksub'))
    const alias = join(fencedRoot, 'alias')
    symlinkSync(desk, alias)
    const realInput = join(desk, 'linksub', 'target.md')
    const fenced = resolveAndReadFencedDeliverableTarget({
      filePath: realInput, cwd: alias, deskDir: alias, authorizedDirs: [],
    })
    expect(fenced.ok).toBe(false)

    const calcAlias = tempRoot('calc-')
    const calcDesk = join(calcAlias, 'desk')
    mkdirSync(join(calcDesk, 'sub'), { recursive: true })
    writeFileSync(join(calcDesk, 'sub', 'target.md'), 'SECRET_VIA_ALIAS\n', 'utf8')
    symlinkSync(join(calcDesk, 'sub'), join(calcDesk, 'linksub'))
    const calcLink = join(calcAlias, 'alias')
    symlinkSync(calcDesk, calcLink)
    const blocked = await runOfflineCalc('return readText("linksub/target.md")', [calcLink], calcLink)
    expect(blocked.ok).toBe(false)
    expect(blocked.error).toContain('symbolic links')
    const allowed = await runOfflineCalc('return readText("sub/target.md")', [calcLink], calcLink)
    expect(allowed.ok).toBe(true)
  })

  it('B2-P2-2: findSymlinkBelowRoot inspects raw segments before `..` folding and the fenced reader refuses them', () => {
    const root = tempRoot('symdotdot-')
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'a'), { recursive: true })
    mkdirSync(join(desk, 'b'), { recursive: true })
    symlinkSync(join(desk, 'b'), join(desk, 'a', 'link'))
    writeFileSync(join(desk, 'target.md'), '# Title\n', 'utf8')
    const canonicalDesk = resolveCanonicalSync(desk, desk)
    // `path.resolve` would fold `a/link/../target.md` to `a/target.md` and hide the symlink segment;
    // the raw walk must report the `a/link` symlink before applying `..`.
    const rawWithDotDot = `${desk}/a/link/../target.md`
    const found = findSymlinkBelowRoot(canonicalDesk, rawWithDotDot, desk)
    expect(found).toBeDefined()
    expect(found?.replaceAll('\\', '/')).toMatch(/\/a\/link$/u)
    // No symlink segment → no finding.
    expect(findSymlinkBelowRoot(canonicalDesk, 'a/target.md', desk)).toBeUndefined()

    const refused = resolveAndReadFencedDeliverableTarget({
      filePath: rawWithDotDot,
      cwd: desk,
      deskDir: desk,
      authorizedDirs: [],
    })
    expect(refused.ok).toBe(false)
    if (refused.ok) throw new Error('expected symlinked deliverable refusal')
    expect(refused.issue).toContain('symlinked deliverable')
    const clean = resolveAndReadFencedDeliverableTarget({
      filePath: 'target.md',
      cwd: desk,
      deskDir: desk,
      authorizedDirs: [],
    })
    expect(clean.ok).toBe(true)
  })
})
