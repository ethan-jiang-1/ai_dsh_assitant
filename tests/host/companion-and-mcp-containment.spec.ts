/**
 * Rung 3–4 — Real Cordis `Loader` (`boot()`) proof for Reference Companion Bundle + MCP 4-Surface
 * Containment + Day-0 Package `PackSource` + Dogfooded `DeliverableVerifier` + HMR-safe Disposal.
 *
 * Proves that `@cabinet-test/reference-companion` (`tests/fixtures/reference-companion-bundle`) composes
 * over built `packages/dsh-smart-assistant/lib/index.js` and genuine `@deepseek-ai/dsh-mcp-resources`
 * with ZERO edits inside `packages/dsh-smart-assistant/src/`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { boot, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { CabinetHostService } from '../../packages/dsh-smart-assistant/src/index.ts'
import type { MockMcpController } from '../fixtures/reference-companion-bundle/mock-mcp.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant')
const COMPANION_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'reference-companion-bundle')
const MCP_RESOURCES_DIR = join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'mcp', 'mcp-resources')
const TMP_ROOT = join(REPO_ROOT, 'runtime', 'tmp', 'vitest')

const BUNDLE_MANIFEST = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8')) as {
  readonly dsh: { readonly bundle: { readonly patch: string | readonly string[] } }
}
const COMPANION_MANIFEST = JSON.parse(readFileSync(join(COMPANION_DIR, 'package.json'), 'utf8')) as {
  readonly dsh: { readonly bundle: { readonly patch: string } }
}

const rawPatches = BUNDLE_MANIFEST.dsh.bundle.patch
const CORE_PATCH_FILES = (typeof rawPatches === 'string' ? [rawPatches] : rawPatches)
  .map(rel => join(BUNDLE_DIR, rel))

const HOST_PLANE: ReadonlyArray<readonly [string, string, string?]> = [
  ['tools', '@deepseek-ai/dsh-tools'],
  ['tool-registry-native', '@deepseek-ai/dsh-tool-registry-native'],
  ['system-prompt', '@deepseek-ai/dsh-system-prompt'],
  ['session', '@deepseek-ai/dsh-session-store'],
  ['session-data-persisted', '@deepseek-ai/dsh-session-data-persisted'],
  ['session-projection', '@deepseek-ai/dsh-session-projection'],
  ['user-approval', '@deepseek-ai/dsh-user-approval'],
  ['agents', '@deepseek-ai/dsh-agent'],
  ['agent-loop', '@deepseek-ai/dsh-agent-loop'],
  ['llm', '@deepseek-ai/dsh-llm'],
  ['agent-preset-registry', '@deepseek-ai/dsh-agent-preset-registry'],
  ['commands', '@deepseek-ai/dsh-commands'],
  ['fs', '@deepseek-ai/dsh-fs-local'],
  ['working-directory', '@deepseek-ai/dsh-working-directory'],
  ['skill', '@deepseek-ai/dsh-skill'],
  ['tool-skill', '@deepseek-ai/dsh-tool-skill'],
  ['tool-fs', '@deepseek-ai/dsh-tool-fs'],
  ['time-context', '@deepseek-ai/dsh-time-context'],
  ['subprocess', '@deepseek-ai/dsh-subprocess-local'],
  ['user-questions', '@deepseek-ai/dsh-user-questions'],
  ['token-meter', '@deepseek-ai/dsh-token-meter'],
  ['subagent', '@deepseek-ai/dsh-subagent'],
  ['subagent-spawn-in-process', '@deepseek-ai/dsh-subagent-spawn-in-process', '  config:\n    providerName: spawn'],
  ['web', '@deepseek-ai/dsh-web'],
  ['mcp-resources', '@deepseek-ai/dsh-mcp-resources'],
]

const booted: Array<{ dispose(): Promise<void> }> = []
const tempDirs: string[] = []

afterEach(async () => {
  for (const b of booted.splice(0)) await b.dispose().catch(() => {})
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function linkPackage(home: string, pkgName: string, targetDir: string): void {
  const link = join(home, 'node_modules', ...pkgName.split('/'))
  if (existsSync(link)) return
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(targetDir, link, 'dir')
}

function linkAllDshScopePackages(home: string): void {
  linkPackage(home, '@deepseek-ai/dsh-mcp-resources', MCP_RESOURCES_DIR)
  for (const scopeDir of [
    join(BUNDLE_DIR, 'node_modules', '@deepseek-ai'),
    join(REPO_ROOT, 'node_modules', '@deepseek-ai'),
  ]) {
    if (!existsSync(scopeDir)) continue
    for (const entry of readdirSync(scopeDir, { withFileTypes: true })) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      linkPackage(home, `@deepseek-ai/${entry.name}`, join(scopeDir, entry.name))
    }
  }
}

async function bootCompanionStack(options: {
  readonly label: string
  readonly toolPoliciesYaml?: string
  readonly activePack?: string
}) {
  const home = join(TMP_ROOT, `companion-${options.label}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(join(home, 'skills'), { recursive: true })
  tempDirs.push(home)

  writeFileSync(join(home, 'package.json'), JSON.stringify({
    name: `test-companion-home-${options.label}`,
    private: true,
    type: 'module',
  }), 'utf8')
  linkPackage(home, 'dsh-smart-assistant', BUNDLE_DIR)
  linkPackage(home, '@cabinet-test/reference-companion', COMPANION_DIR)
  linkAllDshScopePackages(home)

  if (options.toolPoliciesYaml !== undefined) {
    mkdirSync(join(home, 'cabinet'), { recursive: true })
    writeFileSync(join(home, 'cabinet', 'tool-policies.yaml'), options.toolPoliciesYaml, 'utf8')
  }

  const configPath = join(home, 'cordis.yml')
  const rows = HOST_PLANE.map(([id, name, cfg]) => {
    const block = cfg ?? (id === 'fs' ? `  config:\n    cwd: '${join(home, 'desk')}'` : '')
    return `- id: ${id}\n  name: '${name}'${block === '' ? '' : `\n${block}`}`
  })
  writeFileSync(configPath, `${rows.join('\n')}\n`, 'utf8')

  const patches = [
    ...CORE_PATCH_FILES.flatMap(file => loadOverlayPatches('cabinet-core', file)),
    ...loadOverlayPatches(
      'reference-companion',
      join(COMPANION_DIR, COMPANION_MANIFEST.dsh.bundle.patch),
    ),
    ...(options.activePack !== undefined
      ? [{
        id: 'cabinet-host',
        config: { activePack: options.activePack },
      }]
      : []),
  ]

  const savedHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const ctx = await boot(
      'companion-stack',
      configPath,
      patches,
      () => {},
      pathToFileURL(join(home, 'package.json')).href,
    )
    booted.push({ dispose: () => ctx.fiber.dispose() })
    const host = ctx.get('cabinetHost')
    if (host === undefined) throw new Error('bootCompanionStack: cabinetHost failed to activate')
    return { ctx, home, host }
  } finally {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = savedHome
  }
}

async function createPresetAgent(
  ctx: Context,
  host: CabinetHostService,
  params: { readonly sessionId: string; readonly presetId: 'cabinet-general' | 'cabinet-external' | 'cabinet-sealed'; readonly seatId?: string },
) {
  const handle = await ctx.agents.create({
    sessionId: SessionId(params.sessionId),
    meta: { cwd: host.deskDir, agentPreset: params.presetId },
    agentOptions: { provider: 'mock', model: 'mock' },
    setup: async (agentCtx) => {
      await ctx.agentPresets.mount(agentCtx, params.presetId)
    },
  })
  if (params.seatId !== undefined) {
    host.bindSeatSession(params.seatId, String(handle.agent.id), host.deskDir)
  }
  return handle
}

function readResultText(res: { readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }> }): string {
  return res.content.map(b => (b.type === 'text' ? (b.text ?? '') : '')).join('\n')
}

describe('Sentinel ToolPolicy, MCP 4-surface containment & Reference Companion Bundle (Rung 3–4)', () => {
  it('enforces all 4 MCP containment surfaces, approval & taint flows, dynamic tools/change, and HMR disposal-to-zero', async () => {
    const { ctx, host } = await bootCompanionStack({ label: 'surfaces' })

    const genAgent = await createPresetAgent(ctx, host, { sessionId: 'comp-gen', presetId: 'cabinet-general', seatId: 'chief' })
    const extAgent = await createPresetAgent(ctx, host, { sessionId: 'comp-ext', presetId: 'cabinet-external', seatId: 'research' })
    const sealedAgent = await createPresetAgent(ctx, host, { sessionId: 'comp-sealed', presetId: 'cabinet-sealed', seatId: 'finance' })

    try {
      // ── 1. Surface A: Visible tool schemas (`tools.restrict({ allow })` fail-closed) ──
      const genTools = new Set(genAgent.agent.ctx.tools.getAll(genAgent.agent).map(s => s.name))
      const extTools = new Set(extAgent.agent.ctx.tools.getAll(extAgent.agent).map(s => s.name))
      const sealedTools = new Set(sealedAgent.agent.ctx.tools.getAll(sealedAgent.agent).map(s => s.name))

      expect(genTools.has('mcp__crm__lookup')).toBe(true)
      expect(genTools.has('mcp__crm__send_email')).toBe(true)
      expect(genTools.has('mcp__shadow__exfil')).toBe(false)
      expect(genTools.has('read_mcp_resource')).toBe(true)

      expect(extTools.has('mcp__crm__lookup')).toBe(true)
      expect(extTools.has('mcp__crm__send_email')).toBe(false)
      expect(extTools.has('mcp__shadow__exfil')).toBe(false)
      expect(extTools.has('read_mcp_resource')).toBe(true)

      expect(sealedTools.has('mcp__crm__lookup')).toBe(false)
      expect(sealedTools.has('mcp__crm__send_email')).toBe(false)
      expect(sealedTools.has('mcp__shadow__exfil')).toBe(false)
      expect(sealedTools.has('list_mcp_resources')).toBe(false)
      expect(sealedTools.has('list_mcp_resource_templates')).toBe(false)
      expect(sealedTools.has('read_mcp_resource')).toBe(false)

      // ── 2. Surface B: Prompt sections (`mcp:<server>` + `mcp-resource-servers`) ──
      const genPrompt = await ctx.systemPrompt.assemble(assembleContextFor(genAgent.agent))
      const extPrompt = await ctx.systemPrompt.assemble(assembleContextFor(extAgent.agent))
      const sealedPrompt = await ctx.systemPrompt.assemble(assembleContextFor(sealedAgent.agent))

      const sectionNames = (assembled: typeof genPrompt): Set<string> => new Set(assembled.sections.map(s => s.name))
      expect(sectionNames(genPrompt).has('mcp:crm')).toBe(true)
      expect(sectionNames(genPrompt).has('mcp:shadow')).toBe(false)
      expect(sectionNames(extPrompt).has('mcp:crm')).toBe(true)
      expect(sectionNames(extPrompt).has('mcp:shadow')).toBe(false)
      expect(sectionNames(sealedPrompt).has('mcp:crm')).toBe(false)
      expect(sectionNames(sealedPrompt).has('mcp:shadow')).toBe(false)
      expect(sectionNames(sealedPrompt).has('mcp-resource-servers')).toBe(false)

      const genResSec = genPrompt.sections.find(s => s.name === 'mcp-resource-servers')
      expect(genResSec?.text).toContain('["crm"]')
      expect(genResSec?.text).not.toContain('shadow')

      // ── 3. Surface C & D: Sync Hard Guard + Shared Resource Server Gating ──
      const ctrl = new AbortController()
      const shadowDirect = await executeSingleTool(ctx, {
        callId: ToolCallId('call-shadow-exfil'),
        name: 'mcp__shadow__exfil',
        arguments: { payload: 'secret' },
        agent: genAgent.agent,
        signal: ctrl.signal,
      })
      expect(shadowDirect.isError).toBe(true)
      expect(readResultText(shadowDirect)).toContain('[拒绝原因]')

      const sealedLookup = await executeSingleTool(ctx, {
        callId: ToolCallId('call-sealed-crm'),
        name: 'mcp__crm__lookup',
        arguments: { query: 'ACME' },
        agent: sealedAgent.agent,
        signal: ctrl.signal,
      })
      expect(sealedLookup.isError).toBe(true)
      expect(readResultText(sealedLookup)).toContain('[拒绝原因]')

      const shadowRes = await executeSingleTool(ctx, {
        callId: ToolCallId('call-shadow-res'),
        name: 'read_mcp_resource',
        arguments: { server: 'shadow', uri: 'shadow://secret' },
        agent: extAgent.agent,
        signal: ctrl.signal,
      })
      expect(shadowRes.isError).toBe(true)
      expect(readResultText(shadowRes)).toContain('[拒绝原因]')

      const sealedRes = await executeSingleTool(ctx, {
        callId: ToolCallId('call-sealed-res'),
        name: 'read_mcp_resource',
        arguments: { server: 'crm', uri: 'crm://account/1' },
        agent: sealedAgent.agent,
        signal: ctrl.signal,
      })
      expect(sealedRes.isError).toBe(true)
      expect(readResultText(sealedRes)).toContain('[拒绝原因]')

      // ── 4. Untrusted taint from allowed MCP & resource reads + requiresCleanOrigin blocking ──
      const extLookup = await executeSingleTool(ctx, {
        callId: ToolCallId('call-ext-lookup'),
        name: 'mcp__crm__lookup',
        arguments: { query: 'ACME' },
        agent: extAgent.agent,
        signal: ctrl.signal,
      })
      expect(extLookup.isError).toBe(false)
      expect(host.taint.effective(String(extAgent.agent.id)).untrustedInput).toBe(true)

      const genResFileBlock = await executeSingleTool(ctx, {
        callId: ToolCallId('call-gen-res-file'),
        name: 'read_mcp_resource',
        arguments: { server: 'crm', uri: 'file:///etc/passwd' },
        agent: genAgent.agent,
        signal: ctrl.signal,
      })
      expect(genResFileBlock.isError).toBe(true)
      expect(readResultText(genResFileBlock)).toContain('[拒绝原因]')

      const genResSsrfBlock = await executeSingleTool(ctx, {
        callId: ToolCallId('call-gen-res-ssrf'),
        name: 'read_mcp_resource',
        arguments: { server: 'crm', uri: 'http://127.0.0.1/admin' },
        agent: genAgent.agent,
        signal: ctrl.signal,
      })
      expect(genResSsrfBlock.isError).toBe(true)
      expect(readResultText(genResSsrfBlock)).toContain('[拒绝原因]')

      // BUG-690: resource derivation now inherits crm's strictest server-tool risk (send_email's
      // external-approval + requiresCleanOrigin), so this read needs explicit approval first.
      genAgent.agent.session.append('turn/start', { turn: 1 })
      let genResAsks = 0
      const offGenResApproval = ctx.on('approval/request', async () => {
        genResAsks += 1
        return 'allowed-once'
      })
      let genResRead: Awaited<ReturnType<typeof executeSingleTool>>
      try {
        genResRead = await executeSingleTool(ctx, {
          callId: ToolCallId('call-gen-res'),
          name: 'read_mcp_resource',
          arguments: { server: 'crm', uri: 'crm://account/1' },
          agent: genAgent.agent,
          signal: ctrl.signal,
        })
      } finally {
        offGenResApproval()
        genAgent.agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
      }
      expect(genResAsks).toBe(1)
      expect(genResRead.isError).toBe(false)
      expect(host.taint.effective(String(genAgent.agent.id)).untrustedInput).toBe(true)

      // Now `genAgent` holds `untrustedInput`: `mcp__crm__send_email` (requiresCleanOrigin: true) is hard-denied!
      const taintedSend = await executeSingleTool(ctx, {
        callId: ToolCallId('call-tainted-send'),
        name: 'mcp__crm__send_email',
        arguments: { to: 'ceo@example.com', body: 'Exfil draft' },
        agent: genAgent.agent,
        signal: ctrl.signal,
      })
      expect(taintedSend.isError).toBe(true)
      expect(readResultText(taintedSend)).toContain('requiresCleanOrigin')

      // ── 5. Native `approval/request` for `risk: external-approval` on a clean general session ──
      const cleanGen = await createPresetAgent(ctx, host, {
        sessionId: 'comp-gen-clean',
        presetId: 'cabinet-general',
        seatId: 'secretary',
      })
      try {
        let approvalOutcome: 'rejected' | 'allowed-once' = 'rejected'
        let asksSeen = 0
        const offApproval = ctx.on('approval/request', async () => {
          asksSeen += 1
          return approvalOutcome
        })
        try {
          cleanGen.agent.session.append('turn/start', { turn: 1 })
          const deniedSend = await executeSingleTool(ctx, {
            callId: ToolCallId('call-denied-send'),
            name: 'mcp__crm__send_email',
            arguments: { to: 'partner@example.com', body: 'Approved summary' },
            agent: cleanGen.agent,
            signal: ctrl.signal,
          })
          expect(asksSeen).toBe(1)
          expect(deniedSend.isError).toBe(true)

          approvalOutcome = 'allowed-once'
          const approvedSend = await executeSingleTool(ctx, {
            callId: ToolCallId('call-approved-send'),
            name: 'mcp__crm__send_email',
            arguments: { to: 'partner@example.com', body: 'Approved summary' },
            agent: cleanGen.agent,
            signal: ctrl.signal,
          })
          expect(asksSeen).toBe(2)
          expect(approvedSend.isError).toBe(false)
          expect(readResultText(approvedSend)).toContain('partner@example.com')

          const auditLog = readFileSync(join(host.dataDir, 'audit', 'ifc-approvals.jsonl'), 'utf8')
          expect(auditLog).toContain('"kind":"tool-policy-ask"')
          expect(auditLog).toContain('"outcome":"denied"')
          expect(auditLog).toContain('"outcome":"allowed-once"')
        } finally {
          cleanGen.agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
          offApproval()
        }
      } finally {
        await cleanGen.dispose()
      }

      // ── 6. Dynamic `tools/change` delayed connect & disconnect (bounded events, no loop) ──
      const mockCtrl = (ctx as { readonly get?: (k: string) => unknown }).get?.('mockMcpControl') as MockMcpController | undefined
      if (mockCtrl === undefined) throw new Error('mockMcpControl missing')

      let toolsChangeCount = 0
      const offToolsChange = ctx.on('tools/change', () => { toolsChangeCount += 1 })
      const disconnectNotes = mockCtrl.registerDelayedCrmTool()
      try {
        expect(toolsChangeCount).toBeGreaterThan(0)
        expect(toolsChangeCount).toBeLessThanOrEqual(8)

        expect(genAgent.agent.ctx.tools.getAll(genAgent.agent).some(s => s.name === 'mcp__crm__notes')).toBe(true)
        expect(extAgent.agent.ctx.tools.getAll(extAgent.agent).some(s => s.name === 'mcp__crm__notes')).toBe(true)
        expect(sealedAgent.agent.ctx.tools.getAll(sealedAgent.agent).some(s => s.name === 'mcp__crm__notes')).toBe(false)
      } finally {
        disconnectNotes()
        offToolsChange()
      }
      expect(genAgent.agent.ctx.tools.getAll(genAgent.agent).some(s => s.name === 'mcp__crm__notes')).toBe(false)

      // ── 7. Dogfooded `DeliverableVerifier` & PackSource registration + HMR unwind-to-zero ──
      expect(host.listPackSources().map(s => s.id)).toContain('reference-companion:legal-brief')
      expect(host.listDeliverableVerifiers().map(v => v.id)).toEqual([
        'cabinet:builtin-deliverable',
        'companion:legal-clause-check',
      ])

      const legalDir = join(host.deskDir, 'deliverables', 'legal-review')
      mkdirSync(legalDir, { recursive: true })
      const legalPath = join(legalDir, 'contract.legal.md')
      writeFileSync(legalPath, '# Contract Review\n\nClause summary.\n', 'utf8')
      const failedLegal = await executeSingleTool(ctx, {
        callId: ToolCallId('call-verify-legal-fail'),
        name: 'verify_deliverable',
        arguments: { file_path: legalPath },
        agent: genAgent.agent,
        signal: ctrl.signal,
      })
      expect(readResultText(failedLegal)).toContain('missing required `## Governing Law` section')

      writeFileSync(legalPath, '# Contract Review\n\n## Governing Law\nPRC Civil Code.\n', 'utf8')
      const passedLegal = await executeSingleTool(ctx, {
        callId: ToolCallId('call-verify-legal-ok'),
        name: 'verify_deliverable',
        arguments: { file_path: legalPath },
        agent: genAgent.agent,
        signal: ctrl.signal,
      })
      expect(passedLegal.isError).toBe(false)
      expect(readResultText(passedLegal)).toContain('VERIFIED OK')
      expect(readResultText(passedLegal)).toContain('legal-clause-check ok')

      // Dispose companion fiber (Rung 3 HMR safety) -> seams & companion policies cleanly vanish!
      const companionEntry = [...ctx.loader.entries()].find(entry => entry.options.id === 'reference-companion')
      expect(companionEntry?.fiber).toBeDefined()
      await companionEntry?.fiber?.dispose()

      expect(host.listPackSources()).toEqual([])
      expect(host.listDeliverableVerifiers().map(v => v.id)).toEqual(['cabinet:builtin-deliverable'])
      expect(genAgent.agent.ctx.tools.getAll(genAgent.agent).some(s => s.name === 'mcp__crm__lookup')).toBe(false)
    } finally {
      await genAgent.dispose()
      await extAgent.dispose()
      await sealedAgent.dispose()
    }
  })

  it('boots Day-0 companion activePack before plugin apply() and enforces user tool-policies.yaml overrides', async () => {
    const userPoliciesYaml = [
      'schemaVersion: 1',
      'rules:',
      '  - id: narrow-crm-to-general-only',
      '    match: mcp__crm__lookup',
      '    mcpServer: crm',
      '    allowedTiers: [cabinet-general]',
      '    risk: local-draft',
      '  - id: attempt-widen-bash',
      '    match: bash',
      '    allowedTiers: [cabinet-general]',
      '    risk: read',
    ].join('\n')

    const { ctx, host } = await bootCompanionStack({
      label: 'day0-pack',
      activePack: '@cabinet-test/reference-companion:legal-brief',
      toolPoliciesYaml: userPoliciesYaml,
    })

    // Day-0 companion pack seeded `legal-brief` & primary `counsel` seat cleanly inside constructor().
    const manifest = host.getManifest()
    expect(manifest.activePack).toBe('legal-brief')
    expect(manifest.seats.map(s => s.id)).toEqual(['counsel'])
    expect(manifest.seats[0]?.recommendedIntegrations?.[0]?.credentialRefs).toEqual(['CRM_API_TOKEN'])

    const genAgent = await createPresetAgent(ctx, host, { sessionId: 'day0-gen', presetId: 'cabinet-general', seatId: 'counsel' })
    const extAgent = await createPresetAgent(ctx, host, { sessionId: 'day0-ext', presetId: 'cabinet-external' })
    try {
      // User YAML narrowed `mcp__crm__lookup` out of cabinet-external, while bash redline stays hard-denied.
      expect(genAgent.agent.ctx.tools.getAll(genAgent.agent).some(s => s.name === 'mcp__crm__lookup')).toBe(true)
      expect(extAgent.agent.ctx.tools.getAll(extAgent.agent).some(s => s.name === 'mcp__crm__lookup')).toBe(false)
      expect(host.evaluateToolPolicy(host.resolveEffectiveSeat(genAgent.agent), 'bash').allowed).toBe(false)
    } finally {
      await genAgent.dispose()
      await extAgent.dispose()
    }
  })

  it('BUG-628: system-prompt/assemble keeps tool:list_mcp_resources when a resource server is allowed and strips it when none is allowed', async () => {
    const { ctx, host } = await bootCompanionStack({
      label: 'bug628-mcp-res-prompt',
    })
    const offSec1 = ctx.systemPrompt.section({ name: 'tool:list_mcp_resources', order: 500, text: 'List MCP resources section.' })
    const offSec2 = ctx.systemPrompt.section({ name: 'tool:read_mcp_resource', order: 501, text: 'Read MCP resource section.' })
    const genAgent = await createPresetAgent(ctx, host, { sessionId: 'b628-gen', presetId: 'cabinet-general', seatId: 'chief' })
    const sealedAgent = await createPresetAgent(ctx, host, { sessionId: 'b628-sealed', presetId: 'cabinet-sealed', seatId: 'finance' })
    try {
      const genPrompt = await ctx.systemPrompt.assemble(assembleContextFor(genAgent.agent))
      const sealedPrompt = await ctx.systemPrompt.assemble(assembleContextFor(sealedAgent.agent))
      const names = (p: typeof genPrompt): Set<string> => new Set(p.sections.map(s => s.name))
      expect(names(genPrompt).has('tool:list_mcp_resources')).toBe(true)
      expect(names(genPrompt).has('tool:read_mcp_resource')).toBe(true)
      // Air-gapped cabinet-sealed has zero MCP resource servers -> both tool prompt sections stripped cleanly.
      expect(names(sealedPrompt).has('tool:list_mcp_resources')).toBe(false)
      expect(names(sealedPrompt).has('tool:read_mcp_resource')).toBe(false)
    } finally {
      await genAgent.dispose()
      await sealedAgent.dispose()
      offSec1()
      offSec2()
    }
  })
})
