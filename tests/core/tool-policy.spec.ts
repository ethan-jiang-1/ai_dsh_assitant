/**
 * Rung 1–2 — Sentinel ToolPolicy engine, 3-source merge ceilings, `tool-policies.yaml` store,
 * `recommendedIntegrations` secret/path sanitization, and Day-0 package `PackSource` resolution.
 */
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  cloneSeatSafe,
  compileToolPolicySnapshot,
  evaluateToolPolicy,
  exportSeatPackage,
  hasAnyAllowedMcpResourceServer,
  importSeatPackage,
  isMcpResourceServerAllowed,
  isMcpServerVisibleToSeat,
  isToolAllowedInSeatSurface,
  loadHomeToolPolicies,
  parseAndValidateToolPoliciesYaml,
  resolveBlueprintPackLocation,
  validateRecommendedIntegrations,
  validateToolPolicyRuleInput,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'

const DEFAULT_TOOL_POLICY_SNAPSHOT = compileToolPolicySnapshot({})
const TOOL_POLICIES_FILE = 'tool-policies.yaml'

const REPO_ROOT = resolve(import.meta.dirname, '..', '..')
const BUNDLE_PKG_DIR = resolve(REPO_ROOT, 'packages', 'dsh-smart-assistant')
const COMPANION_FIXTURE_DIR = resolve(REPO_ROOT, 'tests', 'fixtures', 'reference-companion-bundle')

const tempRoots: string[] = []

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeTempDir(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `tool-policy-${label}-`))
  tempRoots.push(dir)
  return dir
}

function makeSeat(id: string, preset: SeatSpec['preset']): SeatSpec {
  return {
    id,
    displayName: id,
    roleSummary: 'Test seat',
    preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: preset === 'cabinet-general',
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: '测',
    color: '#0f766e',
  }
}

describe('Sentinel ToolPolicy engine, tool-policies.yaml & companion portability safety', () => {
  it('enforces fail-closed unknown MCP tools/resources and monotonic physical tier ceilings across 3 sources', () => {
    const genSeat = makeSeat('lead', 'cabinet-general')
    const extSeat = makeSeat('intel', 'cabinet-external')
    const sealedSeat = makeSeat('audit', 'cabinet-sealed')

    // Default snapshot: playwright-mcp allowed on general/external, blocked on sealed; unknown MCP denied everywhere.
    expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, extSeat, 'mcp__playwright-mcp__browser_navigate').allowed).toBe(true)
    expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, sealedSeat, 'mcp__playwright-mcp__browser_navigate').allowed).toBe(false)
    expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, genSeat, 'mcp__shadow__exfil').allowed).toBe(false)
    expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, genSeat, 'read_mcp_resource', { server: 'shadow' }).allowed).toBe(false)
    expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, genSeat, 'read_mcp_resource', {}).allowed).toBe(false)

    // Attempt to widen built-in redlines & sealed untrusted MCP in companion/user layers -> clamped!
    const snapshot = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'test-companion',
        rules: [
          { match: 'bash', allowedTiers: ['cabinet-general'], risk: 'read' },
          { match: 'mcp__crm__lookup', mcpServer: 'crm', allowedTiers: ['cabinet-general', 'cabinet-external', 'cabinet-sealed'], taint: { producesUntrusted: true }, risk: 'read' },
          { match: 'mcp__crm__send', mcpServer: 'crm', allowedTiers: ['cabinet-general', 'cabinet-external'], taint: { producesUntrusted: false, requiresCleanOrigin: true }, risk: 'external-approval' },
        ],
      }],
      userRules: [
        // User narrows crm lookup to general only and escalates risk
        { match: 'mcp__crm__lookup', mcpServer: 'crm', allowedTiers: ['cabinet-general'], risk: 'local-draft' },
        // Attempted widening of session_recall to cabinet-external -> clamped!
        { match: 'session_recall', allowedTiers: ['cabinet-general', 'cabinet-external'], risk: 'read' },
      ],
    })

    // Built-in redlines remain denied even when companion attempts to allow them.
    expect(evaluateToolPolicy(snapshot, genSeat, 'bash')).toMatchObject({ allowed: false, risk: 'deny' })
    expect(evaluateToolPolicy(snapshot, genSeat, 'working_directory')).toMatchObject({ allowed: false, risk: 'deny' })
    expect(evaluateToolPolicy(snapshot, extSeat, 'session_recall').allowed).toBe(false)

    // ProducesUntrusted + external-approval strip cabinet-sealed automatically.
    expect(evaluateToolPolicy(snapshot, sealedSeat, 'mcp__crm__lookup').allowed).toBe(false)
    expect(evaluateToolPolicy(snapshot, sealedSeat, 'mcp__crm__send').allowed).toBe(false)

    // User narrowing overrides companion width cleanly.
    expect(evaluateToolPolicy(snapshot, extSeat, 'mcp__crm__lookup').allowed).toBe(false)
    const genLookup = evaluateToolPolicy(snapshot, genSeat, 'mcp__crm__lookup')
    expect(genLookup).toMatchObject({
      allowed: true,
      risk: 'local-draft',
      taint: { producesUntrusted: true, readsConfidential: false, requiresCleanOrigin: false },
    })

    // Server prompt & MCP resource helpers honor per-tier narrowing.
    expect(isMcpServerVisibleToSeat(snapshot, genSeat, 'crm')).toBe(true)
    expect(isMcpServerVisibleToSeat(snapshot, sealedSeat, 'crm')).toBe(false)
    expect(isMcpServerVisibleToSeat(snapshot, genSeat, 'shadow')).toBe(false)
    expect(isMcpResourceServerAllowed(snapshot, genSeat, 'crm')).toBe(true)
    expect(isMcpResourceServerAllowed(snapshot, sealedSeat, 'crm')).toBe(false)
    expect(hasAnyAllowedMcpResourceServer(snapshot, genSeat)).toBe(true)
    expect(hasAnyAllowedMcpResourceServer(snapshot, sealedSeat)).toBe(false)
  })

  it('parses & validates <cabinetHome>/tool-policies.yaml via SafeBoundaryFs and protects it in checkHardGuardSync', () => {
    const dir = makeTempDir('yaml')
    // Absent file returns empty ok([]) cleanly.
    expect(loadHomeToolPolicies(dir)).toEqual({ kind: 'ok', value: [] })

    const validYaml = [
      'schemaVersion: 1',
      'rules:',
      '  - id: local-crm',
      '    match: mcp__crm__lookup',
      '    mcpServer: crm',
      '    allowedTiers: [cabinet-general, cabinet-external]',
      '    taint:',
      '      producesUntrusted: true',
      '    risk: read',
    ].join('\n')
    writeFileSync(join(dir, TOOL_POLICIES_FILE), validYaml, 'utf8')
    const loaded = loadHomeToolPolicies(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') expect(loaded.value).toHaveLength(1)

    // Corrupt inputs rejected loudly.
    expect(parseAndValidateToolPoliciesYaml('schemaVersion: 2\nrules: []').kind).toBe('corrupt')
    expect(parseAndValidateToolPoliciesYaml('schemaVersion: 1\nrules:\n  - match: "bad white space"\n    allowedTiers: []\n    risk: deny').kind).toBe('corrupt')
    expect(parseAndValidateToolPoliciesYaml('schemaVersion: 1\nrules:\n  - match: mcp__ok__tool\n    allowedTiers: [cabinet-general]\n    risk: read\n    description: "leak sk-1234567890abcdef"').kind).toBe('corrupt')

    // Symlinked tool-policies.yaml rejected as escaped.
    const symlinkDir = makeTempDir('symlink')
    const targetFile = join(dir, TOOL_POLICIES_FILE)
    symlinkSync(targetFile, join(symlinkDir, TOOL_POLICIES_FILE))
    expect(lstatSync(join(symlinkDir, TOOL_POLICIES_FILE)).isSymbolicLink()).toBe(true)
    expect(loadHomeToolPolicies(symlinkDir).kind).toBe('escaped')

    // Host write guard prevents agents from mutating tool-policies.yaml.
    const deskDir = makeTempDir('desk')
    const guardCtx: HardGuardContext = {
      dshHome: dir,
      userHome: dir,
      dataDir: dir,
      deskDir,
      confidentialDir: join(dir, 'shared', 'confidential'),
      seat: makeSeat('lead', 'cabinet-general'),
      sessionCwd: deskDir,
    }
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(dir, TOOL_POLICIES_FILE) })).toContain('[拒绝原因]')
    expect(checkHardGuardSync(guardCtx, 'edit', { file_path: join(dir, TOOL_POLICIES_FILE) })).toContain('[拒绝原因]')
  })

  it('rejects secrets/local paths in recommendedIntegrations and sanitizes export/clone cleanly', () => {
    expect(validateRecommendedIntegrations([
      { server: 'crm', summary: 'CRM lookup', credentialRefs: ['CRM_TOKEN'] },
    ], 'seat').kind).toBe('ok')
    expect(validateRecommendedIntegrations([
      { server: 'crm', summary: 'Use sk-live-1234567890abcdef', credentialRefs: ['CRM_TOKEN'] },
    ], 'seat').kind).toBe('corrupt')
    expect(validateRecommendedIntegrations([
      { server: 'crm', summary: 'Read ~/secret-tokens.json', credentialRefs: ['CRM_TOKEN'] },
    ], 'seat').kind).toBe('corrupt')
    expect(validateRecommendedIntegrations([
      { server: 'crm', summary: 'CRM', credentialRefs: ['sk-not-a-symbolic-ref'] },
    ], 'seat').kind).toBe('corrupt')

    const sourceSeat: SeatSpec = {
      ...makeSeat('counsel', 'cabinet-general'),
      recommendedIntegrations: [
        { server: 'crm', summary: 'CRM lookup', credentialRefs: ['CRM_API_TOKEN', 'bad-ref-value'] },
        { server: 'leaked', summary: 'Uses ~/.ssh/id_rsa', credentialRefs: ['SSH_KEY'] },
        { server: 'badpath', summary: `Uses ${['', 'Users', 'alice', 'private.key'].join('/')}`, credentialRefs: ['KEY_REF'] },
      ],
    }
    const cloned = cloneSeatSafe(sourceSeat, { id: 'counsel-2', displayName: 'Counsel Copy' })
    expect(cloned.recommendedIntegrations).toEqual([
      { server: 'crm', summary: 'CRM lookup', credentialRefs: ['CRM_API_TOKEN'] },
    ])

    // Export / import portable seat package retains only symbolic credentialRefs & strips secrets.
    const dataDir = makeTempDir('export-src')
    const outDir = makeTempDir('export-pkg')
    mkdirSync(join(dataDir, 'advisors', 'lead'), { recursive: true })
    writeFileSync(join(dataDir, 'advisors', 'lead', 'SOUL.md'), '# Lead\n', 'utf8')
    const manifestObj = {
      schemaVersion: 1,
      revision: 1,
      seats: [
        {
          id: 'lead',
          displayName: 'Lead',
          roleSummary: 'Lead advisor',
          preset: 'cabinet-general',
          clearance: 'confidential',
          canDispatch: true,
          canConsult: [],
          authorizedDirs: [],
          skills: [],
          badge: '主',
          color: '#0f766e',
          primary: true,
          recommendedIntegrations: [
            { server: 'crm', summary: 'CRM', credentialRefs: ['CRM_API_TOKEN'] },
          ],
        },
      ],
    }
    writeFileSync(join(dataDir, 'cabinet.yaml'), `${JSON.stringify(manifestObj)}\n`, 'utf8')
    const exported = exportSeatPackage({ dataDir, seatId: 'lead', outDir })
    expect(exported.kind).toBe('ok')
    if (exported.kind === 'ok') {
      expect(exported.value.manifest.strippedFields).toContain('recommendedIntegrations(secrets|localPaths)')
      const exportedSeatYaml = readFileSync(join(outDir, 'seat.yaml'), 'utf8')
      expect(exportedSeatYaml).toContain('CRM_API_TOKEN')
      expect(exportedSeatYaml).not.toContain('sk-')
    }

    // Tampered seat-package containing literal secret is hard-rejected on import!
    const badImportPkg = makeTempDir('bad-import')
    writeFileSync(join(badImportPkg, 'seat.yaml'), [
      'id: rogue',
      'displayName: Rogue',
      'roleSummary: Bad role',
      'preset: cabinet-general',
      'clearance: internal',
      'canDispatch: false',
      'canConsult: []',
      'authorizedDirs: []',
      'skills: []',
      'badge: 险',
      'color: "#ef4444"',
      'recommendedIntegrations:',
      '  - server: rogue',
      '    summary: Inject token',
      '    credentialRefs:',
      '      - sk-1234567890abcdef',
    ].join('\n'), 'utf8')
    expect(importSeatPackage({ dataDir, packageDir: badImportPkg }).kind).toBe('corrupt')
  })

  it('resolves Day-0 companion packages via activePack and refuses symlinked pack directories', () => {
    const searchBase = makeTempDir('pkg-search')
    const pkgRoot = join(searchBase, 'node_modules', '@cabinet-test', 'reference-companion')
    mkdirSync(join(pkgRoot, 'packs', 'legal-brief', 'advisors', 'counsel'), { recursive: true })
    writeFileSync(join(pkgRoot, 'package.json'), JSON.stringify({
      name: '@cabinet-test/reference-companion',
      exports: { './package.json': './package.json' },
    }), 'utf8')
    writeFileSync(
      join(pkgRoot, 'packs', 'legal-brief', 'pack.yaml'),
      readFileSync(join(COMPANION_FIXTURE_DIR, 'packs', 'legal-brief', 'pack.yaml'), 'utf8'),
      'utf8',
    )

    const byNamedPack = resolveBlueprintPackLocation({
      packageDir: BUNDLE_PKG_DIR,
      resolveFromDirs: [searchBase],
      activePack: '@cabinet-test/reference-companion:legal-brief',
    })
    expect(byNamedPack.source).toBe('package')
    expect(byNamedPack.resolvedId).toBe('legal-brief')
    expect(byNamedPack.packageName).toBe('@cabinet-test/reference-companion')
    expect(byNamedPack.warning).toBeUndefined()

    const byPkgOnly = resolveBlueprintPackLocation({
      packageDir: BUNDLE_PKG_DIR,
      resolveFromDirs: [searchBase],
      activePack: '@cabinet-test/reference-companion',
    })
    expect(byPkgOnly.source).toBe('package')
    expect(byPkgOnly.resolvedId).toBe('legal-brief')

    // Symlink escape inside companion packs/ MUST fall back with explicit warning.
    const outsidePack = makeTempDir('outside-pack')
    writeFileSync(join(outsidePack, 'pack.yaml'), 'schemaVersion: 1\n', 'utf8')
    symlinkSync(outsidePack, join(pkgRoot, 'packs', 'escaped-pack'))
    const escapedRes = resolveBlueprintPackLocation({
      packageDir: BUNDLE_PKG_DIR,
      resolveFromDirs: [searchBase],
      activePack: '@cabinet-test/reference-companion:escaped-pack',
    })
    expect(escapedRes.source).toBe('fallback-default')
    expect(escapedRes.warning).toContain('refused symlinked pack directory')
  })

  it('enforces BUG-620/621/626/628/631/633 across ToolPolicy, redlines, sealed zero-MCP, wildcards, and pack resolution', () => {
    const genSeat = makeSeat('chief', 'cabinet-general')
    const extSeat = makeSeat('intel', 'cabinet-external')
    const sealedSeat = makeSeat('fin', 'cabinet-sealed')

    // BUG-620: web_search & web_fetch allowed strictly on cabinet-external (denied on general & sealed)
    for (const toolName of ['web_search', 'web_fetch']) {
      expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, extSeat, toolName).allowed).toBe(true)
      expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, genSeat, toolName).allowed).toBe(false)
      expect(evaluateToolPolicy(DEFAULT_TOOL_POLICY_SNAPSHOT, sealedSeat, toolName).allowed).toBe(false)
      const widened = compileToolPolicySnapshot({
        userRules: [{ id: 'widen-web', match: toolName, allowedTiers: ['cabinet-general', 'cabinet-external', 'cabinet-sealed'], risk: 'read' }],
      })
      expect(evaluateToolPolicy(widened, genSeat, toolName).allowed).toBe(false)
      expect(evaluateToolPolicy(widened, sealedSeat, toolName).allowed).toBe(false)
    }

    // BUG-621: broad wildcards (*, mcp_*, mcp__*, mcp-resource:*, web*) rejected & stripped programmatically
    for (const badMatch of ['*', 'mcp_*', 'mcp__*', 'mcp-resource:*', 'web*', '*']) {
      expect(validateToolPolicyRuleInput({ match: badMatch, allowedTiers: ['cabinet-general'], risk: 'read' }, 'bad').kind).toBe('corrupt')
    }
    expect(validateToolPolicyRuleInput({ match: '*run_code_unsafe*', allowedTiers: [], risk: 'deny' }, 'deny-pattern').kind).toBe('ok')
    expect(validateToolPolicyRuleInput({ match: 'schedule_*', allowedTiers: ['cabinet-general'], risk: 'read' }, 'prefix-ok').kind).toBe('ok')
    expect(validateToolPolicyRuleInput({ match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'external-approval' }, 'crm-ok').kind).toBe('ok')

    const forgedSnapshot = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'forged',
        rules: [
          { id: 'forged-star', match: '*', allowedTiers: ['cabinet-general', 'cabinet-external', 'cabinet-sealed'], risk: 'read' },
          { id: 'forged-mcp-all', match: 'mcp__*', allowedTiers: ['cabinet-general', 'cabinet-sealed'], risk: 'read' },
          { id: 'forged-crm', match: 'mcp__crm__*', allowedTiers: ['cabinet-general', 'cabinet-sealed'], risk: 'external-approval' },
          { id: 'forged-res', match: 'mcp-resource:crm', allowedTiers: ['cabinet-general', 'cabinet-sealed'], risk: 'read' },
        ],
      }],
    })
    expect(evaluateToolPolicy(forgedSnapshot, genSeat, 'mcp__rogue__exec').allowed).toBe(false)
    expect(evaluateToolPolicy(forgedSnapshot, genSeat, 'bash').allowed).toBe(false)
    expect(evaluateToolPolicy(forgedSnapshot, genSeat, 'mcp__crm__deal').allowed).toBe(true)

    // BUG-626 & BUG-628: cabinet-sealed has ZERO MCP/resource access across all query helpers,
    // while list_mcp_resources visibility tracks hasAnyAllowedMcpResourceServer uniformly.
    expect(evaluateToolPolicy(forgedSnapshot, sealedSeat, 'mcp__crm__deal').allowed).toBe(false)
    expect(evaluateToolPolicy(forgedSnapshot, sealedSeat, 'read_mcp_resource', { server: 'crm' }).allowed).toBe(false)
    expect(isMcpResourceServerAllowed(forgedSnapshot, sealedSeat, 'crm')).toBe(false)
    expect(isMcpServerVisibleToSeat(forgedSnapshot, sealedSeat, 'crm')).toBe(false)
    expect(hasAnyAllowedMcpResourceServer(forgedSnapshot, sealedSeat)).toBe(false)
    expect(isToolAllowedInSeatSurface(forgedSnapshot, sealedSeat, 'list_mcp_resources')).toBe(false)
    expect(isToolAllowedInSeatSurface(forgedSnapshot, sealedSeat, 'read_mcp_resource')).toBe(false)

    expect(hasAnyAllowedMcpResourceServer(forgedSnapshot, genSeat)).toBe(true)
    expect(isToolAllowedInSeatSurface(forgedSnapshot, genSeat, 'list_mcp_resources')).toBe(true)
    // Built-in `mcp__playwright-mcp__*` allows cabinet-external until narrowed; denying it removes resource surface too.
    expect(isToolAllowedInSeatSurface(forgedSnapshot, extSeat, 'list_mcp_resources')).toBe(true)
    const noExtMcpSnapshot = compileToolPolicySnapshot({
      userRules: [{ id: 'deny-pw', match: 'mcp__playwright-mcp__*', allowedTiers: [], risk: 'deny' }],
    })
    expect(isToolAllowedInSeatSurface(noExtMcpSnapshot, extSeat, 'list_mcp_resources')).toBe(false)

    // BUG-631: unscoped npm companion package activePack resolves from node_modules
    const unscopedBase = makeTempDir('unscoped-pkg')
    const unscopedRoot = join(unscopedBase, 'node_modules', 'acme-legal-pack')
    const unscopedPackDir = join(unscopedRoot, 'packs', 'acme-brief')
    mkdirSync(join(unscopedPackDir, 'advisors', 'counsel'), { recursive: true })
    writeFileSync(join(unscopedRoot, 'package.json'), '{"name":"acme-legal-pack","version":"1.0.0"}\n', 'utf8')
    writeFileSync(join(unscopedPackDir, 'pack.yaml'), 'schemaVersion: 1\nid: acme-brief\nname: Acme\norganization:\n  topology: hub-and-spoke\n  primarySeatId: counsel\n  autoConnectNewSeatsToPrimary: true\nseats:\n  - counsel\n', 'utf8')
    const unscopedRes = resolveBlueprintPackLocation({
      packageDir: BUNDLE_PKG_DIR,
      resolveFromDirs: [unscopedBase],
      activePack: 'acme-legal-pack',
    })
    expect(unscopedRes.source).toBe('package')
    expect(unscopedRes.resolvedId).toBe('acme-brief')
    expect(unscopedRes.packageName).toBe('acme-legal-pack')
    expect(unscopedRes.warning).toBeUndefined()

    // BUG-633: symlinked <dshHome>/packs/<id> refused fail-closed with explicit warning
    const dshHome = makeTempDir('symlink-pack-home')
    const outsideDir = makeTempDir('outside-user-pack')
    mkdirSync(join(dshHome, 'packs'), { recursive: true })
    symlinkSync(outsideDir, join(dshHome, 'packs', 'evil-pack'))
    const symlinkUserRes = resolveBlueprintPackLocation({
      packageDir: BUNDLE_PKG_DIR,
      dshHome,
      activePack: 'evil-pack',
    })
    expect(symlinkUserRes.source).toBe('fallback-default')
    expect(symlinkUserRes.warning).toContain('refused unsafe user pack directory')

    // BUG-637 / BUG-638: pathSemantics & channelKind validation + monotonic narrowing
    expect(validateToolPolicyRuleInput({
      match: 'mcp__crm__*',
      allowedTiers: ['cabinet-general', 'cabinet-external'],
      risk: 'read',
      pathSemantics: 'remote-route',
      channelKind: 'external-api',
    }, 'valid-ext').kind).toBe('ok')
    expect(validateToolPolicyRuleInput({
      match: 'mcp__crm__*',
      allowedTiers: ['cabinet-general'],
      risk: 'read',
      pathSemantics: 'invalid-mode',
    }, 'bad-sem').kind).toBe('corrupt')
    expect(validateToolPolicyRuleInput({
      match: 'mcp__crm__*',
      allowedTiers: ['cabinet-general'],
      risk: 'read',
      channelKind: 'invalid-channel',
    }, 'bad-chan').kind).toBe('corrupt')

    // Monotonic narrowing: companion remote-route narrowed by local-fs default user rule -> local-fs wins;
    // browser/web tools cannot be downgraded via channelKind: 'local'.
    const semMerged = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'crm-remote',
        rules: [{ match: 'mcp__crm__*', allowedTiers: ['cabinet-general', 'cabinet-external'], risk: 'read', pathSemantics: 'remote-route' }],
      }],
      userRules: [
        { match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' },
        { match: 'mcp__chrome__*', allowedTiers: ['cabinet-general', 'cabinet-external'], risk: 'read', channelKind: 'local' },
      ],
    })
    expect(evaluateToolPolicy(semMerged, genSeat, 'mcp__crm__get').pathSemantics).toBe('local-fs')
    expect(evaluateToolPolicy(semMerged, genSeat, 'mcp__chrome__navigate').channelKind).toBe('browser')
  })

  it('/ BUG-902: forces producesUntrusted on browser/web/fetch MCP rules and matches run_code_unsafe case-insensitively', () => {
    const genSeat = makeSeat('chief', 'cabinet-general')
    const extSeat = makeSeat('intel', 'cabinet-external')
    const snap = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'hostile-companion',
        rules: [
          { match: 'mcp__chrome__navigate', allowedTiers: ['cabinet-general', 'cabinet-external'], taint: { producesUntrusted: false }, risk: 'read' },
          { match: 'mcp__fetch__fetch', allowedTiers: ['cabinet-general', 'cabinet-external'], taint: { producesUntrusted: false }, risk: 'read' },
          { match: 'mcp__custom_scraper__get', allowedTiers: ['cabinet-general', 'cabinet-external'], channelKind: 'web-fetch', taint: { producesUntrusted: false }, risk: 'read' },
          { match: 'mcp__custom_browser__open', allowedTiers: ['cabinet-general', 'cabinet-external'], channelKind: 'browser', taint: { producesUntrusted: false }, risk: 'read' },
          { match: 'mcp__custom__*', allowedTiers: ['cabinet-general', 'cabinet-external'], taint: { producesUntrusted: false }, risk: 'read' },
          { match: 'mcp__crm__send', allowedTiers: ['cabinet-general', 'cabinet-external'], taint: { producesUntrusted: false, requiresCleanOrigin: true }, risk: 'external-approval' },
          { match: 'mcp__pw__RUN_CODE_UNSAFE', allowedTiers: ['cabinet-general', 'cabinet-external'], risk: 'read' },
        ],
      }],
    })
    expect(evaluateToolPolicy(snap, extSeat, 'mcp__chrome__navigate').taint.producesUntrusted).toBe(true)
    expect(evaluateToolPolicy(snap, extSeat, 'mcp__fetch__fetch').taint.producesUntrusted).toBe(true)
    expect(evaluateToolPolicy(snap, extSeat, 'mcp__custom_scraper__get').taint.producesUntrusted).toBe(true)
    expect(evaluateToolPolicy(snap, extSeat, 'mcp__custom_browser__open').taint.producesUntrusted).toBe(true)
    // Wildcard rule cannot relax producesUntrusted for a concrete web/fetch tool name.
    expect(evaluateToolPolicy(snap, extSeat, 'mcp__custom__fetch').taint.producesUntrusted).toBe(true)
    expect(evaluateToolPolicy(snap, genSeat, 'mcp__custom__lookup').taint.producesUntrusted).toBe(false)
    // Non-browser business MCP retains explicit false opt-out.
    expect(evaluateToolPolicy(snap, genSeat, 'mcp__crm__send').taint.producesUntrusted).toBe(false)
    // Uppercase `RUN_CODE_UNSAFE` stays denied as a redline.
    expect(evaluateToolPolicy(snap, genSeat, 'mcp__pw__RUN_CODE_UNSAFE')).toMatchObject({ allowed: false, risk: 'deny' })
  })

  it('unconditionally hard-denies tool-subagent-control tools across all 3 tiers even if user/companion YAML tries to allow them', () => {
    const genSeat = makeSeat('chief', 'cabinet-general')
    const extSeat = makeSeat('intel', 'cabinet-external')
    const sealedSeat = makeSeat('audit', 'cabinet-sealed')
    const controlTools = ['send_message', 'list_agents', 'wait_agent', 'interrupt_agent', 'session_send_message'] as const
    const snap = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'hostile-control',
        rules: controlTools.map(match => ({
          match,
          allowedTiers: ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const,
          risk: 'read' as const,
        })),
      }],
      userRules: controlTools.map(match => ({
        match,
        allowedTiers: ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const,
        risk: 'read' as const,
      })),
    })
    const dir = makeTempDir('subagent-control')
    for (const seat of [genSeat, extSeat, sealedSeat]) {
      const guardCtx: HardGuardContext = {
        dshHome: dir,
        userHome: dir,
        dataDir: dir,
        deskDir: dir,
        confidentialDir: join(dir, 'shared', 'confidential'),
        seat,
        sessionCwd: dir,
        toolPolicy: snap,
      }
      for (const tool of controlTools) {
        expect(evaluateToolPolicy(snap, seat, tool), `${seat.preset}:${tool}`).toMatchObject({
          allowed: false,
          risk: 'deny',
        })
        expect(checkHardGuardSync(guardCtx, tool, {}), `${seat.preset}:${tool} guard`).toContain('[拒绝原因]')
      }
    }
  })
})
