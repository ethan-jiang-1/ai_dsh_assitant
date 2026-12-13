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
  DEFAULT_TOOL_POLICY_SNAPSHOT,
  evaluateToolPolicy,
  exportSeatPackage,
  hasAnyAllowedMcpResourceServer,
  importSeatPackage,
  isMcpResourceServerAllowed,
  isMcpServerVisibleToSeat,
  loadHomeToolPolicies,
  parseAndValidateToolPoliciesYaml,
  resolveBlueprintPackLocation,
  sanitizeRecommendedIntegrations,
  TOOL_POLICIES_FILE,
  validateRecommendedIntegrations,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'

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

    // sanitizeRecommendedIntegrations strips unsafe entries if bypassed in memory before clone/export.
    const cleaned = sanitizeRecommendedIntegrations([
      { server: 'good', summary: 'Safe summary', credentialRefs: ['SAFE_REF', 'bad-ref-value'] },
      { server: 'badpath', summary: `Uses ${['', 'Users', 'alice', 'private.key'].join('/')}`, credentialRefs: ['KEY_REF'] },
    ])
    expect(cleaned).toEqual([{ server: 'good', summary: 'Safe summary', credentialRefs: ['SAFE_REF'] }])

    const sourceSeat: SeatSpec = {
      ...makeSeat('counsel', 'cabinet-general'),
      recommendedIntegrations: [
        { server: 'crm', summary: 'CRM lookup', credentialRefs: ['CRM_API_TOKEN'] },
        { server: 'leaked', summary: 'Uses ~/.ssh/id_rsa', credentialRefs: ['SSH_KEY'] },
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
})
