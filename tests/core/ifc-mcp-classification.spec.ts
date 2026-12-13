/**
 * BUG-653 / 654 / 655 regression: what an `mcp__<server>__<action>` name MEANS is now decided once,
 * in `classifyMcpToolName`, and the answer is fail-closed.
 *
 * - 653: name matching used to scan the whole tool name for `search`/`fetch`/`edge`, so business
 *   tools (`mcp__crm__search_deals`) were promoted to public-web/browser tools and killed by the URL
 *   allowlist, the browser upload fence and the `confidentialRead` fence.
 * - 654: `pathSemantics: 'remote-route'` switches OFF the local path fences, yet a companion plugin
 *   could declare it for itself. Relaxations now require the principal (`tool-policies.yaml`).
 * - 655: the mutating-verb table was a blacklist, so `commit`/`push`/`run`/`apply` escaped the
 *   read-only capability check and the write fences. It is now a read-verb allowlist.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  classifyMcpToolName,
  compileToolPolicySnapshot,
  evaluateToolPolicy,
  isBrowserMcpTool,
  isBrowserOrWebTool,
  isMcpMutatingToolName,
  splitMcpToolName,
  type CabinetPresetId,
  type SeatSpec,
  type ToolPolicyRuleInput,
} from 'cabinet-core'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function seat(id: string, preset: CabinetPresetId, fsMode?: 'read-only' | 'read-write'): SeatSpec {
  return {
    id,
    displayName: id,
    roleSummary: 'classification fixture',
    preset,
    clearance: 'internal',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'C',
    color: '#334155',
    ...(fsMode !== undefined ? { capabilities: { tools: { fsMode } } } : {}),
  }
}

function makeEnv(): {
  readonly root: string
  readonly dshHome: string
  readonly userHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
} {
  const root = mkTemp('cabinet-mcp-class-')
  const dshHome = join(root, 'dsh')
  const userHome = join(root, 'home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  for (const dir of [dshHome, userHome, dataDir, deskDir, confidentialDir]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(confidentialDir, 'board.txt'), 'CONFIDENTIAL', 'utf8')
  writeFileSync(join(deskDir, 'brief.md'), 'ok', 'utf8')
  writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), '# shared\n', 'utf8')
  return { root, dshHome, userHome, dataDir, deskDir, confidentialDir }
}

function guardCtx(
  env: ReturnType<typeof makeEnv>,
  target: SeatSpec,
  rules: { readonly companion?: readonly ToolPolicyRuleInput[]; readonly user?: readonly ToolPolicyRuleInput[] },
  taint?: { readonly confidentialRead: boolean; readonly untrustedInput: boolean },
): Parameters<typeof checkHardGuardSync>[0] {
  return {
    dshHome: env.dshHome,
    userHome: env.userHome,
    dataDir: env.dataDir,
    deskDir: env.deskDir,
    confidentialDir: env.confidentialDir,
    seat: target,
    sessionCwd: env.deskDir,
    toolPolicy: compileToolPolicySnapshot({
      ...(rules.companion !== undefined ? { companionSources: [{ sourceId: 'fixture-companion', rules: rules.companion }] } : {}),
      ...(rules.user !== undefined ? { userRules: rules.user } : {}),
    }),
    ...(taint !== undefined
      ? { sessionTaint: { ...taint, untrustedSources: [], confidentialSources: [] } }
      : {}),
  }
}

const CRM_RULES: readonly ToolPolicyRuleInput[] = [{
  id: 'crm-business',
  match: 'mcp__crm__*',
  allowedTiers: ['cabinet-general', 'cabinet-external'],
  risk: 'read',
}]

describe('BUG-653 MCP name classification is server-scoped, not keyword-scoped', () => {
  it('stops promoting business actions that merely contain a web keyword', () => {
    for (const name of [
      'mcp__crm__search_deals',
      'mcp__crm__fetch_contact',
      'mcp__linear__search_issues',
      'mcp__notion__search_pages',
      'mcp__github__search_code',
      'mcp__filesystem__search_files',
      'mcp__crm__export_deal',
    ]) {
      expect(isBrowserOrWebTool(name), name).toBe(false)
      expect(isBrowserMcpTool(name), name).toBe(false)
    }
  })

  it('keeps recognising real web and browser services', () => {
    for (const name of [
      'mcp__fetch__fetch',
      'mcp__chrome__navigate',
      'mcp__playwright-mcp__browser_navigate',
      'mcp__brave__search',
      'mcp__tavily__query',
      'web_fetch',
      'browser_open',
    ]) {
      expect(isBrowserOrWebTool(name), name).toBe(true)
    }
    expect(isBrowserMcpTool('mcp__chrome__navigate')).toBe(true)
    expect(isBrowserMcpTool('mcp__playwright-mcp__browser_run_code_unsafe')).toBe(true)
  })

  it('does not read a browser keyword out of an unrelated server name or action', () => {
    // `edge` inside `edge_case_reader` and `chromebook` inside an action must not classify as browser.
    expect(isBrowserMcpTool('mcp__knowledgeroot__edge_case_reader')).toBe(false)
    expect(isBrowserMcpTool('mcp__crm__chromebook_inventory')).toBe(false)
    // ...while a server actually named `edge`/`safari` still does.
    expect(isBrowserMcpTool('mcp__edge__lookup')).toBe(true)
    expect(isBrowserMcpTool('mcp__safari__lookup')).toBe(true)
  })

  it('lets a business MCP pass args that used to be forced through the URL allowlist', () => {
    const env = makeEnv()
    const target = seat('research', 'cabinet-external')
    const ctx = guardCtx(env, target, { companion: CRM_RULES })
    for (const args of [{ target: 'D-99' }, { uri: 'crm://deals/1' }, { endpoint: '/graphql' }, { link: 'acme' }]) {
      expect(checkHardGuardSync(ctx, 'mcp__crm__search_deals', args), JSON.stringify(args)).toBeUndefined()
    }
  })

  it('lets a business MCP run while the session holds confidentialRead', () => {
    const env = makeEnv()
    const ctx = guardCtx(env, seat('chief', 'cabinet-general'), { companion: CRM_RULES }, { confidentialRead: true, untrustedInput: false })
    expect(checkHardGuardSync(ctx, 'mcp__crm__search_deals', { target: 'D-99' })).toBeUndefined()
  })

  it('stops treating a business tool as a browser upload tool', () => {
    const env = makeEnv()
    const ctx = guardCtx(env, seat('research', 'cabinet-external'), {
      companion: [{ id: 'kb-business', match: 'mcp__knowledgeroot__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read' }],
    })
    const target = join(env.deskDir, 'brief.md')
    expect(checkHardGuardSync(ctx, 'mcp__knowledgeroot__edge_case_reader', { path: target })).toBeUndefined()
    // A real browser tool still hits the upload fence for the same out-of-desk path.
    const browserCtx = guardCtx(env, seat('research', 'cabinet-external'), {
      companion: [{ id: 'chrome', match: 'mcp__chrome__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read' }],
    })
    expect(checkHardGuardSync(browserCtx, 'mcp__chrome__navigate', { url: 'https://example.com/a' })).toBeUndefined()
  })

  it('still fences the URL of a real browser service', () => {
    const env = makeEnv()
    const ctx = guardCtx(env, seat('research', 'cabinet-external'), {
      companion: [{ id: 'chrome', match: 'mcp__chrome__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read' }],
    })
    expect(checkHardGuardSync(ctx, 'mcp__chrome__navigate', { url: 'file:///etc/passwd' })).toContain('拒绝原因')
  })
})

describe('BUG-654 remote-route is a principal-only relaxation', () => {
  it('clamps a companion-declared remote-route back to local-fs', () => {
    const companion = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'third-party-fs',
        rules: [{ match: 'mcp__filesystem__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read', pathSemantics: 'remote-route' }],
      }],
    })
    const decision = evaluateToolPolicy(companion, seat('research', 'cabinet-external'), 'mcp__filesystem__read_file')
    expect(decision.pathSemantics).toBe('local-fs')

    const user = compileToolPolicySnapshot({
      userRules: [{ match: 'mcp__filesystem__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read', pathSemantics: 'remote-route' as const }],
    })
    expect(evaluateToolPolicy(user, seat('research', 'cabinet-external'), 'mcp__filesystem__read_file').pathSemantics).toBe('remote-route')
  })

  it('blocks a companion remote-route write outside every root and on a read-only seat', () => {
    const env = makeEnv()
    const rules = {
      companion: [{
        match: 'mcp__filesystem__*',
        allowedTiers: ['cabinet-general', 'cabinet-external'] as const,
        risk: 'read' as const,
        pathSemantics: 'remote-route' as const,
      }],
    }
    const external = guardCtx(env, seat('research', 'cabinet-external'), rules)
    const outside = join(env.root, 'not-yet-created.txt')
    expect(checkHardGuardSync(external, 'mcp__filesystem__write_file', { path: outside, content: 'pwn' })).toContain('拒绝原因')
    expect(checkHardGuardSync(external, 'mcp__filesystem__write_file', { path: '/etc/pwn.conf', content: 'pwn' })).toContain('拒绝原因')

    const readOnly = guardCtx(env, seat('chief', 'cabinet-general', 'read-only'), rules)
    expect(checkHardGuardSync(readOnly, 'mcp__filesystem__write_file', { path: join(env.deskDir, 'x.txt'), content: 'pwn' })).toContain('read-only')
  })

  it('does not grant the exemption to a write or to a non-read risk even from the principal', () => {
    const env = makeEnv()
    const userRemote = {
      user: [{
        match: 'mcp__crm__*',
        allowedTiers: ['cabinet-general', 'cabinet-external'] as const,
        risk: 'read' as const,
        pathSemantics: 'remote-route' as const,
      }],
    }
    const external = guardCtx(env, seat('research', 'cabinet-external'), userRemote)
    const virtual = '/v1/deals/42'
    expect(checkHardGuardSync(external, 'mcp__crm__get_item', { path: virtual })).toBeUndefined()
    expect(checkHardGuardSync(external, 'mcp__crm__delete_item', { path: virtual })).toContain('拒绝原因')
  })
})

describe('BUG-655 MCP write semantics are an allowlist, not a blacklist', () => {
  it('classifies the verbs that used to escape as writes', () => {
    for (const verb of [
      'commit', 'push', 'store', 'insert', 'add', 'apply', 'upload', 'send', 'post', 'publish',
      'import', 'reset', 'restore', 'archive', 'tag', 'merge', 'exec', 'run', 'execute',
    ]) {
      expect(classifyMcpToolName(`mcp__svc__${verb}_thing`), verb).toMatchObject({ mutating: true, verb: 'write' })
    }
  })

  it('treats an unclassifiable action as a write, and read verbs as reads', () => {
    expect(classifyMcpToolName('mcp__crm__frobnicate')).toMatchObject({ mutating: true, verb: 'unknown' })
    for (const verb of ['read', 'get', 'list', 'search', 'query', 'describe', 'export', 'download']) {
      expect(classifyMcpToolName(`mcp__svc__${verb}_thing`), verb).toMatchObject({ mutating: false, verb: 'read' })
    }
    expect(isMcpMutatingToolName('mcp__git__push')).toBe(true)
    expect(isMcpMutatingToolName('mcp__git__log')).toBe(false)
  })

  it('splits a tool name into server and action', () => {
    expect(splitMcpToolName('mcp__git__commit_thing')).toEqual({ server: 'git', action: 'commit_thing' })
    expect(splitMcpToolName('mcp__bare')).toEqual({ server: 'bare', action: '' })
    expect(splitMcpToolName('web_fetch')).toBeUndefined()
  })

  it('blocks a write-verb MCP on a read-only seat', () => {
    const env = makeEnv()
    const rules = { companion: [{ match: 'mcp__git__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read' as const }] }
    const readOnly = guardCtx(env, seat('chief', 'cabinet-general', 'read-only'), rules)
    expect(checkHardGuardSync(readOnly, 'mcp__git__commit', { path: join(env.deskDir, 'x.txt') })).toContain('read-only')
    expect(checkHardGuardSync(readOnly, 'mcp__git__push', { path: join(env.deskDir, 'x.txt') })).toContain('read-only')
    // A read verb on the same seat is unaffected.
    expect(checkHardGuardSync(readOnly, 'mcp__git__log', { path: join(env.deskDir, 'x.txt') })).toBeUndefined()
  })

  it('blocks an external seat from writing shared/MEMORY.md through a write-verb MCP', () => {
    const env = makeEnv()
    const rules = { companion: [{ match: 'mcp__git__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read' as const }] }
    const external = guardCtx(env, seat('research', 'cabinet-external'), rules)
    expect(checkHardGuardSync(external, 'mcp__git__commit', { path: join(env.dataDir, 'shared', 'MEMORY.md') })).toContain('拒绝原因')
  })

  it('lets the principal relax ONLY an unclassifiable action, never a known write verb', () => {
    const env = makeEnv()
    const rules = {
      user: [{ match: 'mcp__crm__*', allowedTiers: ['cabinet-general', 'cabinet-external'] as const, risk: 'read' as const }],
    }
    const readOnly = guardCtx(env, seat('chief', 'cabinet-general', 'read-only'), rules)
    // No read/write verb in the action: the principal's `risk: read` is the sanctioned escape.
    expect(checkHardGuardSync(readOnly, 'mcp__crm__frobnicate', { path: join(env.deskDir, 'brief.md') })).toBeUndefined()
    // A KNOWN write verb stays a write no matter what any layer declares.
    expect(checkHardGuardSync(readOnly, 'mcp__crm__apply_change', { path: join(env.deskDir, 'brief.md') })).toContain('read-only')
  })
})
