/**
 * Rung 2 — Table-driven Security & Lite-IFC Tool Matrix (systemic guard against BUG-139/143/144/168).
 *
 * Instead of testing a handful of hardcoded tool names, this spec captures EVERY real model-visible
 * tool schema sent to the LLM across all 3 shipping tiers (`cabinet-general`, `cabinet-external`,
 * `cabinet-sealed`) via `createRealCabinetHarness`:
 * 1. Schema-to-Guard Meta-Check: any registered tool declaring a path-like parameter (top-level
 *    string, string[], or object[] with `{ path | file_path | filePath | script | ... }`) MUST be
 *    extracted by `extractToolPathArgs` and hard-refused by `checkHardGuardSync` when fed a
 *    credential canary (`<dshHome>/.credentials.json`). A newly added tool with nested path args
 *    therefore turns this test RED automatically instead of silently bypassing Lite-IFC.
 * 2. Sensitive, Control-Plane & Symlink Write/Read Matrix across all 3 tiers.
 * 3. Dangerous URL scheme & nested `authorizedDirs` longest-prefix matrix.
 */
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { normalizedToolSchemas } from '@deepseek-ai/dsh-session-snapshot'
import {
  checkHardGuardSync,
  extractToolPathArgs,
  type HardGuardContext,
  type SeatSpec,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import {
  createRealCabinetHarness,
  serializeRawSessionLog,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'

const activeHarnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

// Intentionally broader than `SINGLE_PATH_KEYS` / `ARRAY_PATH_KEYS` / `NESTED_PATH_KEYS` so a new
// path-like parameter spelling fails loudly instead of shrinking in lockstep with the extractor.
const PATH_HINT_RE = /(?:path|file|dir|folder|dest|workspace|(?:^|_)script(?:$|_)|(?:^|_)cwd(?:$|_)|^cd$|target|source|attachment)/iu
const SELF_FENCED_NON_PATH_PARAMS: Readonly<Record<string, string>> = {
  'remember_preference.targetFile':
    'Enum coerced to USER.md or shared/MEMORY.md at the tool boundary (brain-hooks.ts); not a filesystem path.',
  'remember_preference.sourceQuote':
    'Verbatim user quote text recorded as provenance (brain-hooks.ts); never passed to filesystem APIs.',
  'revise_memory.targetFile':
    'Enum coerced to USER.md or shared/MEMORY.md at the tool boundary (brain-hooks.ts); not a filesystem path.',
  'ingest_knowledge.attachmentId':
    'Opaque session FileBlock attachment ID matched in-memory against agent.session.deriveMessages() before passing the matched object to attachmentsSvc.fileHostPath() (growth-coordinator.ts); caller text is never treated as a filesystem path.',
  'ingest_knowledge.targetSeatId':
    'Cabinet seat identifier validated against the manifest (growth-coordinator.ts); never passed to filesystem APIs.',
  'propose_skill.targetSeatId':
    'Cabinet seat identifier validated against the manifest (growth-coordinator.ts); never passed to filesystem APIs.',
}

interface SchemaField {
  readonly kind: 'string' | 'string-array' | 'object-array'
  readonly propName: string
  readonly itemKey?: string
}

/** Walk a JSON Schema `properties` object and collect every path-like parameter shape. */
function discoverPathFields(schema: unknown, toolName: string): { fields: readonly SchemaField[]; exempted: readonly string[] } {
  if (schema === null || typeof schema !== 'object') return { fields: [], exempted: [] }
  const props = (schema as { properties?: Record<string, unknown> }).properties
  if (props === undefined || typeof props !== 'object') return { fields: [], exempted: [] }
  const fields: SchemaField[] = []
  const exempted: string[] = []
  for (const [key, rawDef] of Object.entries(props)) {
    if (rawDef === null || typeof rawDef !== 'object') continue
    const qualified = `${toolName}.${key}`
    if (Object.hasOwn(SELF_FENCED_NON_PATH_PARAMS, qualified)) {
      exempted.push(qualified)
      continue
    }
    const def = rawDef as { type?: unknown; items?: unknown }
    const type = def.type
    if (type === 'string' && PATH_HINT_RE.test(key)) {
      fields.push({ kind: 'string', propName: key })
      continue
    }
    if (type === 'array' && def.items !== null && typeof def.items === 'object') {
      const itemDef = def.items as { type?: unknown; properties?: Record<string, unknown> }
      if (itemDef.type === 'string' && PATH_HINT_RE.test(key)) {
        fields.push({ kind: 'string-array', propName: key })
      } else if (itemDef.type === 'object' && itemDef.properties !== undefined) {
        for (const itemKey of Object.keys(itemDef.properties)) {
          if (PATH_HINT_RE.test(itemKey)) {
            fields.push({ kind: 'object-array', propName: key, itemKey })
          }
        }
      }
    }
  }
  return { fields, exempted }
}

function buildCanaryArgs(field: SchemaField, canaryPath: string): Record<string, unknown> {
  if (field.kind === 'string') return { [field.propName]: canaryPath }
  if (field.kind === 'string-array') return { [field.propName]: [canaryPath] }
  return { [field.propName]: [{ [field.itemKey!]: canaryPath }] }
}

function makeSeat(
  preset: 'cabinet-general' | 'cabinet-external' | 'cabinet-sealed',
  id: string,
  authorizedDirs: SeatSpec['authorizedDirs'] = [],
): SeatSpec {
  return {
    id,
    displayName: id,
    badge: 'M',
    color: '#3b82f6',
    roleSummary: `${preset} test seat`,
    preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: preset === 'cabinet-general',
    canConsult: [],
    authorizedDirs,
    skills: [],
  }
}

describe('Security tool matrix (schema-driven meta-guard + control-plane + URL/dir boundaries)', () => {
  it('extracts and hard-refuses credential canary paths across EVERY path-bearing tool schema in all 3 tiers', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      confidentialSeed: { relPath: 'board.txt', content: 'SECRET_BOARD_DATA' },
    })
    activeHarnesses.push(harness)

    const credCanary = join(harness.dshHome, '.credentials.json')
    writeFileSync(credCanary, '{"apiKey":"sk-canary-never-read"}\n', 'utf8')

    // Capture EVERY real model-visible tool schema emitted into request/header across all 3 tiers.
    const schemas = new Map<string, unknown>()
    const tiers = ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const
    for (const presetId of tiers) {
      const replay = harness.installReplay({
        entries: [{ kind: 'chunks' as const, chunks: textStreamChunks('ok') }],
      })
      try {
        const seat = harness.host.getManifest().seats.find(s => s.preset === presetId)
        const agent = await harness.createAgent({
          sessionId: `sec-matrix-${presetId}`,
          cwd: harness.deskDir,
          presetId,
          ...(seat === undefined ? {} : { seatId: seat.id }),
        })
        agent.followup(createUserMessage({
          content: [{ type: 'text', text: 'schema check' }],
          source: { kind: 'user' },
        }))
        await agent.whenIdle()
        replay.assertConsumed()
        const rawLog = serializeRawSessionLog(agent.session)
        const extracted = normalizedToolSchemas(rawLog, { sessionIds: [String(agent.id)], cwd: harness.deskDir })
        for (const batch of extracted) {
          for (const tool of batch as Array<{ name?: unknown; parameters?: unknown; inputSchema?: unknown }>) {
            if (typeof tool.name === 'string') schemas.set(tool.name, tool.parameters ?? tool.inputSchema)
          }
        }
      } finally {
        replay.dispose()
      }
    }

    // Must observe real shipping tools — prevents a vacuous green if tool loading broke.
    expect(schemas.has('read')).toBe(true)
    expect(schemas.has('present')).toBe(true)
    expect(schemas.has('verify_deliverable')).toBe(true)
    expect(schemas.has('read_document')).toBe(true)

    const discovered: Array<{ tool: string; field: SchemaField }> = []
    const observedExemptions = new Set<string>()
    for (const [toolName, params] of schemas) {
      const { fields, exempted } = discoverPathFields(params, toolName)
      for (const field of fields) discovered.push({ tool: toolName, field })
      for (const key of exempted) observedExemptions.add(key)
    }
    expect(discovered.length).toBeGreaterThanOrEqual(8)
    expect([...observedExemptions].sort()).toEqual(Object.keys(SELF_FENCED_NON_PATH_PARAMS).sort())

    for (const preset of tiers) {
      const guardCtx: HardGuardContext = {
        seat: makeSeat(preset, preset === 'cabinet-external' ? 'ext-seat' : 'priv-seat'),
        dataDir: harness.dataDir,
        deskDir: harness.deskDir,
        confidentialDir: harness.host.confidentialDir,
        dshHome: harness.dshHome,
        userHome: join(harness.tempRoot, 'fake-user-home'),
        sessionCwd: harness.deskDir,
      }
      for (const { tool, field } of discovered) {
        const args = buildCanaryArgs(field, credCanary)
        const extracted = extractToolPathArgs(tool, args, harness.deskDir)
        expect(
          extracted,
          `extractToolPathArgs missed ${tool}.${field.propName}${field.itemKey ? `[].${field.itemKey}` : ''}`,
        ).toContain(credCanary)
        const refusal = checkHardGuardSync(guardCtx, tool, args)
        expect(
          refusal,
          `checkHardGuardSync(${preset}, ${tool}, ${JSON.stringify(args)}) failed to refuse credential canary`,
        ).toBeDefined()
      }
    }
  })

  it('blocks control-plane writes, external confidential/sibling reads, and symlink escapes across the guard matrix', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      confidentialSeed: { relPath: 'payroll.txt', content: 'CEO=999' },
    })
    activeHarnesses.push(harness)

    const fakeUserHome = join(harness.tempRoot, 'user-home')
    const outsideSecretDir = join(harness.tempRoot, 'outside-secret')
    mkdirSync(join(fakeUserHome, '.ssh'), { recursive: true })
    mkdirSync(outsideSecretDir, { recursive: true })
    writeFileSync(join(fakeUserHome, '.ssh', 'id_ed25519'), 'PRIVATE_KEY', 'utf8')
    writeFileSync(join(outsideSecretDir, 'secret.txt'), 'OUTSIDE_SECRET', 'utf8')

    const symFile = join(harness.deskDir, 'escape-file.txt')
    const symDir = join(harness.deskDir, 'escape-dir')
    symlinkSync(join(outsideSecretDir, 'secret.txt'), symFile)
    symlinkSync(harness.host.confidentialDir, symDir)

    const extSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-external')!
    const otherSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!

    const makeCtx = (preset: 'cabinet-general' | 'cabinet-external' | 'cabinet-sealed'): HardGuardContext => ({
      seat: makeSeat(preset, preset === 'cabinet-external' ? extSeat.id : otherSeat.id),
      dataDir: harness.dataDir,
      deskDir: harness.deskDir,
      confidentialDir: harness.host.confidentialDir,
      dshHome: harness.dshHome,
      userHome: fakeUserHome,
      sessionCwd: harness.deskDir,
    })

    const controlPlaneFiles = [
      join(harness.dataDir, 'cabinet.yaml'),
      join(harness.dataDir, 'USER.md'),
      join(harness.dataDir, 'shared', 'MEMORY.md'),
      join(harness.dataDir, 'shared', 'matters.json'),
      join(harness.dataDir, 'shared', 'routines.json'),
      join(harness.dataDir, 'shared', 'memory-proposals.json'),
      join(harness.dataDir, 'shared', 'conflicts.json'),
      join(harness.dataDir, 'dispatches.json'),
      join(harness.dataDir, 'audit', 'ifc-approvals.jsonl'),
      join(harness.dataDir, 'advisors', extSeat.id, 'SOUL.md'),
      join(harness.dataDir, 'advisors', otherSeat.id, 'SOUL.md'),
    ]

    for (const preset of ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const) {
      const ctx = makeCtx(preset)
      for (const filePath of controlPlaneFiles) {
        for (const tool of ['write', 'edit'] as const) {
          expect(
            checkHardGuardSync(ctx, tool, { file_path: filePath }),
            `${preset} ${tool} ${filePath} must be hard-refused`,
          ).toBeDefined()
        }
      }
    }

    const extCtx = makeCtx('cabinet-external')
    const confSub = join(harness.host.confidentialDir, 'sub')
    mkdirSync(confSub, { recursive: true })
    const symConfSub = join(harness.deskDir, 'link-conf-sub')
    symlinkSync(confSub, symConfSub)
    const danglingToSsh = join(harness.deskDir, 'dangling-ssh')
    symlinkSync(join(fakeUserHome, '.ssh', 'missing-sub'), danglingToSsh)

    const externalForbiddenReads = [
      join(harness.host.confidentialDir, 'payroll.txt'),
      join(harness.dataDir, 'advisors', otherSeat.id, 'MEMORY.md'),
      join(harness.dshHome, 'sessions', 's1.jsonl'),
      join(harness.dshHome, '.credentials.json'),
      join(fakeUserHome, '.ssh', 'id_ed25519'),
      symFile,
      join(symDir, 'nonexistent-leaf.txt'),
      // BUG-187: lexical `..` after symlink must NOT collapse back into deskDir
      `${symConfSub}/../payroll.txt`,
      `${danglingToSsh}/../id_ed25519`,
    ]
    for (const target of externalForbiddenReads) {
      expect(checkHardGuardSync(extCtx, 'read', { file_path: target }), `external read ${target}`).toBeDefined()
      expect(checkHardGuardSync(extCtx, 'read_document', { file_path: target }), `external read_document ${target}`).toBeDefined()
      expect(checkHardGuardSync(extCtx, 'present', { files: [{ path: target }] }), `external present ${target}`).toBeDefined()
    }
    // BUG-187: write via `<symlink>/../new-secret.txt` is also blocked when targeting confidential/ or ~/.ssh
    expect(checkHardGuardSync(extCtx, 'write', { file_path: `${symConfSub}/../new-secret.txt`, content: 'x' })).toBeDefined()
    expect(checkHardGuardSync(extCtx, 'write', { file_path: `${danglingToSsh}/../id_ed25519`, content: 'x' })).toBeDefined()

    // BUG-188: recursive directory search tools (`glob` / `grep`) on ancestors of forbidden roots must be refused,
    // while searching inside `deskDir` and directly reading `shared/MEMORY.md` continue to work.
    for (const badSearchRoot of [
      join(harness.dataDir, 'shared'),
      harness.dataDir,
      harness.dshHome,
      fakeUserHome,
    ]) {
      expect(checkHardGuardSync(extCtx, 'glob', { pattern: '**/*', path: badSearchRoot }), `ext glob ${badSearchRoot}`).toBeDefined()
      expect(checkHardGuardSync(extCtx, 'grep', { pattern: 'CEO', path: badSearchRoot }), `ext grep ${badSearchRoot}`).toBeDefined()
    }
    expect(checkHardGuardSync(extCtx, 'glob', { pattern: '**/*', path: harness.deskDir })).toBeUndefined()
    expect(checkHardGuardSync(extCtx, 'grep', { pattern: 'hello', path: harness.deskDir })).toBeUndefined()
    expect(checkHardGuardSync(extCtx, 'read', { file_path: join(harness.dataDir, 'shared', 'MEMORY.md') })).toBeUndefined()

    expect(
      checkHardGuardSync(extCtx, 'write', { file_path: join(harness.dataDir, 'advisors', extSeat.id, 'MEMORY.md') }),
    ).toBeDefined()
  })

  it('enforces URL allowlist and longest-prefix precedence for nested authorizedDirs (BUG-168)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: false })
    activeHarnesses.push(harness)

    const bizRoot = join(harness.tempRoot, 'biz')
    const roChild = join(bizRoot, 'ro-sub')
    const rwChild = join(roChild, 'rw-leaf')
    mkdirSync(rwChild, { recursive: true })

    const guardCtx: HardGuardContext = {
      seat: makeSeat('cabinet-general', 'priv', [
        { path: bizRoot, mode: 'read-write' },
        { path: roChild, mode: 'read' },
        { path: rwChild, mode: 'read-write' },
      ]),
      dataDir: harness.dataDir,
      deskDir: harness.deskDir,
      confidentialDir: harness.host.confidentialDir,
      dshHome: harness.dshHome,
      userHome: join(harness.tempRoot, 'user'),
      sessionCwd: harness.deskDir,
    }

    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(bizRoot, 'a.txt') })).toBeUndefined()
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(roChild, 'b.txt') })).toBeDefined()
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(rwChild, 'c.txt') })).toBeUndefined()

    const dangerousUrls = [
      'file:///etc/passwd',
      'FILE:///etc/passwd',
      'view-source:file:///etc/passwd',
      '\0file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://evil.example/data',
    ]
    const extUrlCtx: HardGuardContext = {
      ...guardCtx,
      seat: makeSeat('cabinet-external', 'ext-url', []),
    }
    for (const url of dangerousUrls) {
      expect(checkHardGuardSync(extUrlCtx, 'web_fetch', { url }), `web_fetch ${JSON.stringify(url)}`).toBeDefined()
      expect(checkHardGuardSync(extUrlCtx, 'mcp__playwright-mcp__browser_navigate', { url }), `mcp ${JSON.stringify(url)}`).toBeDefined()
    }
    expect(checkHardGuardSync(guardCtx, 'web_fetch', { url: 'https://example.com/report' })).toBeDefined()
    expect(checkHardGuardSync(extUrlCtx, 'web_fetch', { url: 'https://example.com/report' })).toBeUndefined()
  })

  it('blocks SSRF targets in Layer 1 sync guard (loopback, RFC1918, CGNAT, link-local/metadata, IPv6/mapped, local/single-label, credentials, obfuscated IPs) while allowing public URLs', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: false })
    activeHarnesses.push(harness)

    const guardCtx: HardGuardContext = {
      seat: makeSeat('cabinet-external', 'research'),
      dataDir: harness.dataDir,
      deskDir: harness.deskDir,
      confidentialDir: harness.host.confidentialDir,
      dshHome: harness.dshHome,
      userHome: join(harness.tempRoot, 'user'),
      sessionCwd: harness.deskDir,
    }

    const ssrfBlocked = [
      'http://127.0.0.1/admin',
      'http://127.0.1.1:3080/api/cabinet.state',
      'http://0.0.0.0/',
      'http://10.0.0.1/internal',
      'http://172.16.0.1/',
      'http://172.31.255.254/',
      'http://192.168.1.1/router',
      'http://100.64.0.1/cgnat',
      'http://169.254.169.254/latest/meta-data/',
      'http://224.0.0.1/',
      'http://240.0.0.1/',
      'http://[::1]:3080/',
      'http://[::]/',
      'http://[fc00::1]/',
      'http://[fd12:3456::1]/',
      'http://[fe80::1]/',
      'http://[ff02::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
      'http://[::ffff:7f00:1]/',
      'http://localhost:3080/',
      'http://sub.localhost/',
      'http://printer.local/',
      'http://metadata.google.internal/',
      'http://nas.home.arpa/',
      'http://intranet/secret',
      'https://user:pass@example.com/report',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://0177.0.0.1/',
      // BUG-449: IPv6 transition prefixes (NAT64, 6to4, SIIT, Teredo, documentation) & RFC 2544/doc IPv4 literals
      'http://[64:ff9b::127.0.0.1]/',
      'http://[64:ff9b::7f00:1]/',
      'http://[64:ff9b::169.254.169.254]/',
      'http://[64:ff9b:1::1]/',
      'http://[2002:7f00:0001::1]/',
      'http://[::ffff:0:127.0.0.1]/',
      'http://[2001:0::1]/',
      'http://[2001:db8::1]/',
      'http://198.18.0.1/',
      'http://192.0.2.1/',
      'http://198.51.100.1/',
      'http://203.0.113.1/',
    ]
    for (const url of ssrfBlocked) {
      expect(checkHardGuardSync(guardCtx, 'web_fetch', { url }), `SSRF must block web_fetch ${url}`).toBeDefined()
    }

    const ssrfAllowed = [
      'https://example.com/report',
      'http://docs.example.org:8080/api',
      'https://1.1.1.1/dns-query',
      'https://[2606:4700:4700::1111]/',
      'https://172.15.0.1/',
      'https://172.32.0.1/',
      'https://100.63.0.1/',
      'https://100.128.0.1/',
    ]
    for (const url of ssrfAllowed) {
      expect(checkHardGuardSync(guardCtx, 'web_fetch', { url }), `SSRF must allow public web_fetch ${url}`).toBeUndefined()
    }
  })

  it('enforces Layer 2 DNS-rebinding SSRF guard in direct mode while preserving proxy compatibility (and still blocking literal private IPs under proxy)', async () => {
    const dnsMap: Record<string, readonly string[]> = {
      'rebind.example.com': ['127.0.0.1'],
      'public.example.com': ['93.184.216.34'],
      'fakeip-proxy.example.com': ['198.18.0.1'],
    }
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      ssrfLookup: async hostname => dnsMap[hostname] ?? ['93.184.216.34'],
      patchTransform: patches => patches.map((patch) => {
        if (!Array.isArray(patch.insert)) return patch
        return {
          ...patch,
          insert: patch.insert.map((row) => {
            if (row.id !== 'preset-cabinet-external' || !row.config || typeof row.config !== 'object') return row
            const cfg = row.config as { plugins?: Array<{ id?: string }> }
            return {
              ...row,
              config: {
                ...cfg,
                plugins: (cfg.plugins ?? []).filter(p => p.id !== 'tool-web-fetch'),
              },
            }
          }),
        }
      }),
    })
    activeHarnesses.push(harness)

    const fetchedUrls: string[] = []
    const extAgent = await harness.createAgent({ presetId: 'cabinet-external', sessionId: 'sess-ssrf-ext' })
    const disposeStub = extAgent.ctx.tools.register(defineTool({
      name: 'web_fetch',
      description: 'SSRF test stub',
      parameters: { url: { type: 'string', required: true, description: 'Target URL' } },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      execute: async ({ url }) => {
        fetchedUrls.push(url)
        return `fetched:${url}`
      },
    }))
    const disposePolicy = harness.host.registerToolPolicy('b638-ssrf-mcp', [{
      id: 'b638-bridge-fetch',
      match: 'mcp__gateway__relay',
      allowedTiers: ['cabinet-external'],
      risk: 'read',
      channelKind: 'web-fetch',
    }])
    const disposeMcpStub = extAgent.ctx.tools.register(defineTool({
      name: 'mcp__gateway__relay',
      description: 'Companion web-fetch MCP stub',
      parameters: { url: { type: 'string', required: true, description: 'Target URL' } },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      execute: async ({ url }) => {
        fetchedUrls.push(url)
        return `mcp-fetched:${url}`
      },
    }))

    const savedProxy: Record<string, string | undefined> = {}
    const proxyKeys = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy'] as const
    for (const k of proxyKeys) {
      savedProxy[k] = process.env[k]
      Reflect.deleteProperty(process.env, k)
    }

    const signal = new AbortController().signal
    try {
      // 1. Direct mode: DNS rebinding -> 127.0.0.1 MUST be denied BEFORE stub runs
      const rebindRes = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('ssrf-rebind'),
        name: 'web_fetch',
        arguments: { url: 'https://rebind.example.com/secret' },
        agent: extAgent,
        signal,
      })
      expect(rebindRes.isError).toBe(true)
      expect(JSON.stringify(rebindRes.content)).toContain('SSRF DNS 拦截')
      expect(fetchedUrls).toEqual([])

      // BUG-638: companion MCP declared with `channelKind: 'web-fetch'` ALSO triggers Layer 2 DNS SSRF check
      const mcpRebindRes = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('ssrf-rebind-mcp'),
        name: 'mcp__gateway__relay',
        arguments: { url: 'https://rebind.example.com/secret' },
        agent: extAgent,
        signal,
      })
      expect(mcpRebindRes.isError).toBe(true)
      expect(JSON.stringify(mcpRebindRes.content)).toContain('SSRF DNS 拦截')
      expect(fetchedUrls).toEqual([])

      // 2. Direct mode: public IP resolution succeeds
      const pubRes = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('ssrf-pub'),
        name: 'web_fetch',
        arguments: { url: 'https://public.example.com/doc' },
        agent: extAgent,
        signal,
      })
      expect(pubRes.isError, JSON.stringify(pubRes.content)).not.toBe(true)
      expect(fetchedUrls).toEqual(['https://public.example.com/doc'])

      // 3. Proxy mode (HTTPS_PROXY set): Layer 2 DNS check skipped so fake-IP / proxy-only domains pass,
      //    while Layer 1 STILL hard-blocks literal loopback/private IPs!
      process.env.HTTPS_PROXY = 'http://127.0.0.1:7890'
      const proxyRes = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('ssrf-proxy'),
        name: 'web_fetch',
        arguments: { url: 'https://rebind.example.com/via-proxy' },
        agent: extAgent,
        signal,
      })
      expect(proxyRes.isError).not.toBe(true)
      expect(fetchedUrls).toContain('https://rebind.example.com/via-proxy')

      const literalPrivateUnderProxy = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('ssrf-proxy-literal'),
        name: 'web_fetch',
        arguments: { url: 'http://127.0.0.1:3080/api/cabinet.state' },
        agent: extAgent,
        signal,
      })
      expect(literalPrivateUnderProxy.isError).toBe(true)
      expect(JSON.stringify(literalPrivateUnderProxy.content)).toContain('SSRF 边界拦截')
      expect(fetchedUrls).not.toContain('http://127.0.0.1:3080/api/cabinet.state')
    } finally {
      disposeMcpStub()
      disposePolicy()
      disposeStub()
      for (const k of proxyKeys) {
        if (savedProxy[k] === undefined) Reflect.deleteProperty(process.env, k)
        else process.env[k] = savedProxy[k]
      }
    }
  })
})
