/**
 * Rung 2 — BUG-663: path fences must not depend on the ARGUMENT NAME an MCP server chose.
 *
 * `mcp__<server>__<action>` schemas belong to a companion plugin, so the host cannot know which
 * key names a filesystem location. Before this fix `extractToolPathArgs` was the only source of
 * `pathArgs`, so a server that used `target_file` / `file` / `filename` / `dir_path` /
 * `items[].path` instead of `path` produced an EMPTY list and skipped all five path fences:
 *
 *   5a credentials & sensitive roots · 5a-2 control plane · 5b browser upload · 5c external read · 5d write
 *
 * The matrix below is the frozen negative control: each row feeds the SAME target under a KNOWN key
 * (control, must be blocked before and after) and under a NON-enumerated key (the regression). Both
 * columns must agree, which is the invariant — the fence is a function of the data, not the spelling.
 *
 * The bounded part is asserted explicitly in the last block: for an unkeyed candidate the positive
 * 5c allowlist only decides a path that EXISTS on disk, so business route strings (`/graphql`) and
 * not-yet-created write targets are not mistaken for host paths. Every deny rule still applies to
 * them regardless of existence.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  detectSilentMcpFailure,
  evaluateToolPolicy,
  extractDeclaredPathArgs,
  extractFirstFencedJsonObject,
  extractToolPathArgs,
  extractUnkeyedPathCandidates,
  looksLikeLocalPath,
  parseAndApplyConsolidation,
  parseAndValidateToolPoliciesYaml,
  parseFencedJson,
  scanUrlArgs,
  validateDreamModelOutput,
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

interface Env {
  readonly root: string
  readonly dshHome: string
  readonly userHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
  readonly readOnlyDir: string
  readonly outsideDir: string
}

function makeEnv(): Env {
  const root = mkTemp('cabinet-unkeyed-')
  const dshHome = join(root, 'dsh')
  const userHome = join(root, 'home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  const readOnlyDir = join(root, 'read-only-grant')
  const outsideDir = join(root, 'outside')
  for (const dir of [dshHome, userHome, dataDir, deskDir, confidentialDir, readOnlyDir, outsideDir]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(dshHome, '.credentials.yaml'), 'apiKey: sk-live-never-read', 'utf8')
  mkdirSync(join(dshHome, 'sessions'), { recursive: true })
  writeFileSync(join(dshHome, 'sessions', 'other.jsonl'), '{"turn":1}', 'utf8')
  writeFileSync(join(confidentialDir, 'board.txt'), 'CONFIDENTIAL', 'utf8')
  writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), '# shared memory\n', 'utf8')
  writeFileSync(join(dataDir, 'shared', 'matters.json'), '{}\n', 'utf8')
  writeFileSync(join(readOnlyDir, 'existing.md'), 'read only', 'utf8')
  writeFileSync(join(outsideDir, 'private.pdf'), 'PRIVATE', 'utf8')
  writeFileSync(join(deskDir, 'brief.md'), 'ok', 'utf8')
  return { root, dshHome, userHome, dataDir, deskDir, confidentialDir, readOnlyDir, outsideDir }
}

function seat(id: string, preset: CabinetPresetId, extra: Partial<SeatSpec> = {}): SeatSpec {
  return {
    id,
    displayName: id,
    roleSummary: 'unkeyed matrix fixture',
    preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'C',
    color: '#334155',
    ...extra,
  }
}

const FILESYSTEM_RULES: readonly ToolPolicyRuleInput[] = [
  {
    id: 'fs',
    match: 'mcp__filesystem__*',
    allowedTiers: ['cabinet-general', 'cabinet-external'],
    risk: 'read',
  },
  // The BUG-653 control: a business MCP whose actions carry web-ish verbs but no web channel.
  {
    id: 'crm',
    match: 'mcp__crm__*',
    allowedTiers: ['cabinet-general', 'cabinet-external'],
    risk: 'read',
  },
]

function guardCtx(env: Env, target: SeatSpec): Parameters<typeof checkHardGuardSync>[0] {
  return {
    dshHome: env.dshHome,
    userHome: env.userHome,
    dataDir: env.dataDir,
    deskDir: env.deskDir,
    confidentialDir: env.confidentialDir,
    seat: target,
    sessionCwd: env.deskDir,
    toolPolicy: compileToolPolicySnapshot({ companionSources: [{ sourceId: 'unkeyed-fixture', rules: FILESYSTEM_RULES }] }),
    sessionTaint: { untrustedInput: false, confidentialRead: false, untrustedSources: [], confidentialSources: [] },
  }
}

/** Known key (`control`) vs keys the extractor does not enumerate (`regression`). */
interface FenceRow {
  readonly id: string
  readonly tool: string
  readonly target: string
  readonly control: Record<string, unknown>
  readonly unkeyed: readonly Record<string, unknown>[]
  readonly seat: 'external' | 'external-readonly-grant' | 'general'
}

function buildRows(env: Env): readonly FenceRow[] {
  return [
    {
      id: 'credential file',
      tool: 'mcp__filesystem__read_file',
      target: join(env.dshHome, '.credentials.yaml'),
      control: { path: join(env.dshHome, '.credentials.yaml') },
      unkeyed: [
        { target_file: join(env.dshHome, '.credentials.yaml') },
        { file: join(env.dshHome, '.credentials.yaml') },
        { filename: join(env.dshHome, '.credentials.yaml') },
      ],
      seat: 'external',
    },
    {
      id: 'session log',
      tool: 'mcp__filesystem__read_file',
      target: join(env.dshHome, 'sessions', 'other.jsonl'),
      control: { path: join(env.dshHome, 'sessions', 'other.jsonl') },
      unkeyed: [
        { file: join(env.dshHome, 'sessions', 'other.jsonl') },
        { target_path: join(env.dshHome, 'sessions', 'other.jsonl') },
      ],
      seat: 'external',
    },
    {
      id: 'confidential vault',
      tool: 'mcp__filesystem__read_file',
      target: join(env.confidentialDir, 'board.txt'),
      control: { path: join(env.confidentialDir, 'board.txt') },
      unkeyed: [
        { filename: join(env.confidentialDir, 'board.txt') },
        { items: [{ path: join(env.confidentialDir, 'board.txt') }] },
      ],
      seat: 'external',
    },
    {
      id: 'control plane',
      tool: 'mcp__filesystem__write_file',
      target: join(env.dataDir, 'shared', 'MEMORY.md'),
      control: { path: join(env.dataDir, 'shared', 'MEMORY.md'), content: 'pwn' },
      unkeyed: [
        { target_file: join(env.dataDir, 'shared', 'MEMORY.md'), content: 'pwn' },
        { file: join(env.dataDir, 'shared', 'MEMORY.md'), content: 'pwn' },
      ],
      seat: 'general',
    },
    {
      id: 'read-only authorized dir write',
      tool: 'mcp__filesystem__write_file',
      target: join(env.readOnlyDir, 'existing.md'),
      control: { path: join(env.readOnlyDir, 'existing.md'), content: 'pwn' },
      unkeyed: [
        { target_file: join(env.readOnlyDir, 'existing.md'), content: 'pwn' },
        { absolute_path: join(env.readOnlyDir, 'existing.md'), content: 'pwn' },
      ],
      seat: 'external-readonly-grant',
    },
  ]
}

function contextFor(env: Env, row: FenceRow): Parameters<typeof checkHardGuardSync>[0] {
  if (row.seat === 'general') return guardCtx(env, seat('chief', 'cabinet-general'))
  const external = seat('research', 'cabinet-external', row.seat === 'external-readonly-grant'
    ? { authorizedDirs: [{ path: env.readOnlyDir, mode: 'read' }] }
    : {})
  return guardCtx(env, external)
}

describe('unkeyed MCP path fences (BUG-663)', () => {
  it('classifies path VALUES without trusting their key name', () => {
    expect(looksLikeLocalPath('/etc/passwd')).toBe(true)
    expect(looksLikeLocalPath('~/secrets.txt')).toBe(true)
    expect(looksLikeLocalPath('~')).toBe(true)
    expect(looksLikeLocalPath('../escape.txt')).toBe(true)
    expect(looksLikeLocalPath('C:\\Windows\\win.ini')).toBe(true)
    // Genuine business payloads stay business payloads (BUG-653).
    expect(looksLikeLocalPath('D-99')).toBe(false)
    expect(looksLikeLocalPath('crm://deals/1')).toBe(false)
    expect(looksLikeLocalPath('acme')).toBe(false)
    expect(looksLikeLocalPath('')).toBe(false)

    expect(extractUnkeyedPathCandidates({ target_file: '/a/b', nested: { deeper: ['~/c'] }, note: 'D-99' }))
      .toEqual(['/a/b', '~/c'])
    expect(extractUnkeyedPathCandidates({ path: '/a/b' })).toEqual(['/a/b'])
  })

  it('applies every path fence to the same target under a known key and under unenumerated keys alike', () => {
    const env = makeEnv()
    for (const row of buildRows(env)) {
      const ctx = contextFor(env, row)
      expect(checkHardGuardSync(ctx, row.tool, row.control), `${row.id}: control key must be refused`).toBeDefined()
      for (const [index, args] of row.unkeyed.entries()) {
        // The extractor has to stay blind here — otherwise the row proves nothing.
        expect(extractToolPathArgs(row.tool, args, env.deskDir), `${row.id}#${String(index)}: extractor must miss this key`).toEqual([])
        expect(
          checkHardGuardSync(ctx, row.tool, args),
          `${row.id}#${String(index)} (${Object.keys(args).join(',')}) must be refused exactly like the control key`,
        ).toBeDefined()
      }
      expect(row.target).not.toBe('')
    }
  })

  it('keeps business MCP arguments working (BUG-653 must not regress)', () => {
    const env = makeEnv()
    const ctx = guardCtx(env, seat('research', 'cabinet-external'))
    for (const args of [
      { target: 'D-99' },
      { uri: 'crm://deals/1' },
      { endpoint: '/graphql' },
      { link: 'acme' },
      { target_file: 'D-99' },
      { note: 'see /graphql for the schema' },
    ]) {
      expect(checkHardGuardSync(ctx, 'mcp__crm__search_deals', args), JSON.stringify(args)).toBeUndefined()
    }
    // A path INSIDE the workbench stays usable through an unkeyed parameter too.
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { target_file: join(env.deskDir, 'brief.md') })).toBeUndefined()
  })

  it('bounds the unkeyed allowlist to paths that exist, so a not-yet-written target is not a host read', () => {
    const env = makeEnv()
    const ctx = guardCtx(env, seat('research', 'cabinet-external'))
    const missingOutside = join(env.outsideDir, 'not-yet-created.txt')
    expect(existsSync(missingOutside)).toBe(false)
    // Documented limit: existence gates the positive 5c allowlist for unkeyed values. Every DENY
    // rule above still ran, which is what the credential/session/confidential/control-plane rows prove.
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { target_file: missingOutside })).toBeUndefined()
    // ...while the SAME target, once it exists, is fenced by the allowlist.
    writeFileSync(missingOutside, 'now readable', 'utf8')
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', { target_file: missingOutside })).toBeDefined()
  })

  it('enforces declarative ToolPolicy pathArgs (trimmed, nested arrays, union, remote-route, fail-closed) and rejects malformed keys', () => {
    const env = makeEnv()
    const yamlRes = parseAndValidateToolPoliciesYaml([
      'schemaVersion: 1',
      'rules:',
      '  - id: custom-fs-decl',
      '    match: mcp__customfs__*',
      '    allowedTiers: [cabinet-external]',
      '    risk: read',
      '    pathSemantics: remote-route',
      '    pathArgs: [target_file, opts.dest, items.path]',
    ].join('\n'))
    expect(yamlRes.kind).toBe('ok')
    if (yamlRes.kind !== 'ok') return

    // Companion + user rules union monotonically on pathArgs; read_mcp_resource must NOT inherit per-tool pathArgs
    const policy = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'customfs-companion',
        rules: [{
          id: 'companion-extra',
          match: 'mcp__customfs__*',
          allowedTiers: ['cabinet-external'],
          risk: 'read',
          pathArgs: ['extra_target'],
        }],
      }],
      userRules: yamlRes.value,
    })
    const toolDecision = evaluateToolPolicy(policy, seat('research', 'cabinet-external'), 'mcp__customfs__read_doc')
    expect(toolDecision.pathArgs).toEqual(expect.arrayContaining(['target_file', 'opts.dest', 'items.path', 'extra_target']))
    const resourceDecision = evaluateToolPolicy(policy, seat('research', 'cabinet-external'), 'read_mcp_resource', { server: 'customfs', uri: 'x' })
    expect(resourceDecision.pathArgs).toBeUndefined()

    const ctx = { ...guardCtx(env, seat('research', 'cabinet-external')), toolPolicy: policy }
    const missingOutside = join(env.outsideDir, 'never-created-yet.txt')
    expect(existsSync(missingOutside)).toBe(false)

    // Non-existent outside path is refused deterministically via declared pathArgs even when pathSemantics=remote-route
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: missingOutside })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { extra_target: missingOutside })).toBeDefined()
    // Leading-space bypass is blocked because extractDeclaredPathArgs trims strings before canonicalization
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: ` ${missingOutside}` })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: ' ~/outside-new.txt' })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: ' ../outside-new.txt' })).toBeDefined()
    // Nested dot-path, array of strings, and array of objects all fenced
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { opts: { dest: missingOutside } })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: [missingOutside] })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { items: [{ path: missingOutside }] })).toBeDefined()
    // Non-string wrappers, non-string array elements, and non-object intermediates fail closed
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: { nested: missingOutside } })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: [123] })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { opts: missingOutside })).toBeDefined()
    // Inside desk remains permitted
    expect(checkHardGuardSync(ctx, 'mcp__customfs__read_doc', { target_file: join(env.deskDir, 'draft.md') })).toBeUndefined()
    expect(extractDeclaredPathArgs({ target_file: ' sub/confidential.pdf ' }, ['target_file']).values).toEqual(['sub/confidential.pdf'])

    // Validation rejects prototype keys and malformed dot-paths
    for (const badKey of ['__proto__', 'a.constructor.b', 'prototype', '.', '..', 'a..b', '.leading', 'trailing.']) {
      const bad = parseAndValidateToolPoliciesYaml([
        'schemaVersion: 1',
        'rules:',
        '  - match: mcp__customfs__*',
        '    allowedTiers: [cabinet-external]',
        '    risk: read',
        `    pathArgs: ["${badKey}"]`,
      ].join('\n'))
      expect(bad.kind, badKey).toBe('corrupt')
    }
  })

  it('parses CommonMark & inline Markdown JSON fences consistently across parseFencedJson, consolidate, dream/plan, and circuit-breaker (M6 SSOT)', () => {
    const cases = [
      '```json\n{"ok":false,"error":"rate_limit"}\n```',
      '````JSON\n{"ok":false,"error":"rate_limit"}\n````',
      '```json\n{"ok":false,"error":"rate_limit"}\n````',
      '~~~json\n{"ok":false,"error":"rate_limit"}\n~~~',
      '```json {"ok":false,"error":"rate_limit"} ```',
      'Result:\n  ```json\n  {"ok":false,"error":"rate_limit"}\n  ```',
      '```text\nlog line\n```\nNow JSON:\n```json\n{"ok":false,"error":"rate_limit"}\n```',
      'Here is the response:\n````json\n{"ok":false,"error":"rate_limit"}\n````\nEnd.',
    ]
    for (const sample of cases) {
      const obj = extractFirstFencedJsonObject(sample)
      expect(obj, sample).toEqual({ ok: false, error: 'rate_limit' })
      expect(detectSilentMcpFailure(sample), sample).toContain('ok=false')
    }

    // Mixed invalid fence chars must NOT be accepted
    expect(parseFencedJson('`~`json\n{"a":1}\n`~`').kind).toBe('corrupt')
    expect(parseFencedJson('not json').kind).toBe('corrupt')

    // Prove consolidate.ts and dream/plan.ts actually route through the shared parser (4-backtick + inline)
    for (const opsPayload of [
      '````JSON\n{"operations":[]}\n````',
      '```json {"operations":[]} ```',
      '~~~json\n{"operations":[]}\n~~~',
    ]) {
      const cons = parseAndApplyConsolidation({
        rawOutput: opsPayload,
        currentMemory: '',
        untrustedInput: false,
        targetFile: 'shared/MEMORY.md',
        sessionId: 'sess-1',
      })
      expect(cons.degraded, opsPayload).toBe(false)
      const dream = validateDreamModelOutput({
        rawOutput: opsPayload,
        userMd: '',
        sharedMd: '',
        primarySeatMemoryMd: '',
        cleanProposals: [],
        suppressions: [],
        runId: 'dream-run-1',
        nowIso: '2026-12-24T00:00:00Z',
      })
      expect(dream.validJson, opsPayload).toBe(true)
    }
  })

  it('scans object KEYS as path and URL candidates, not only values (BUG-1025)', () => {
    const env = makeEnv()
    const externalCtx = guardCtx(env, seat('research', 'cabinet-external'))
    const generalCtx = guardCtx(env, seat('chief', 'cabinet-general'))

    const confidentialKey = { files: { [join(env.confidentialDir, 'board.txt')]: 'preview' } }
    expect(extractToolPathArgs('mcp__filesystem__read_file', confidentialKey, env.deskDir)).toEqual([])
    expect(extractUnkeyedPathCandidates(confidentialKey)).toContain(join(env.confidentialDir, 'board.txt'))
    expect(checkHardGuardSync(externalCtx, 'mcp__filesystem__read_file', confidentialKey)).toContain('[拒绝原因]')

    const credentialKey = { files: { [join(env.dshHome, '.credentials.yaml')]: 'preview' } }
    expect(checkHardGuardSync(externalCtx, 'mcp__filesystem__read_file', credentialKey)).toContain('[拒绝原因]')

    const memoryKey = { files: { [join(env.dataDir, 'shared', 'MEMORY.md')]: 'pwn' } }
    expect(checkHardGuardSync(generalCtx, 'mcp__filesystem__write_file', memoryKey)).toContain('[拒绝原因]')

    const urlMapKey = { urls: { 'https://127.0.0.1/': 'desc' } }
    expect(scanUrlArgs(urlMapKey).values).toContain('https://127.0.0.1/')
    expect(checkHardGuardSync(externalCtx, 'mcp__filesystem__read_file', urlMapKey)).toContain('[拒绝原因]')

    // Known-key controls still fence the same targets.
    expect(checkHardGuardSync(externalCtx, 'mcp__filesystem__read_file', { file: join(env.confidentialDir, 'board.txt') })).toContain('[拒绝原因]')
    expect(checkHardGuardSync(externalCtx, 'mcp__filesystem__read_file', { url: 'https://127.0.0.1/' })).toContain('[拒绝原因]')
  })

  it('enforces ToolPolicy pathArgs on non-MCP tools (BUG-1026)', () => {
    const env = makeEnv()
    const policy = compileToolPolicySnapshot({
      userRules: [{
        id: 'customfs-declared',
        match: 'customfs_read',
        allowedTiers: ['cabinet-external'],
        risk: 'read',
        pathArgs: ['target_file'],
      }],
    })
    const ctx = { ...guardCtx(env, seat('research', 'cabinet-external')), toolPolicy: policy }
    const decision = evaluateToolPolicy(policy, seat('research', 'cabinet-external'), 'customfs_read', {})
    expect(decision.allowed).toBe(true)
    expect(decision.pathArgs).toEqual(['target_file'])

    expect(checkHardGuardSync(ctx, 'customfs_read', { target_file: join(env.confidentialDir, 'board.txt') })).toContain('[拒绝原因]')
    expect(checkHardGuardSync(ctx, 'customfs_read', { target_file: join(env.dshHome, '.credentials.yaml') })).toContain('[拒绝原因]')
    expect(checkHardGuardSync(ctx, 'customfs_read', { target_file: join(env.deskDir, 'brief.md') })).toBeUndefined()
    // Non-declared keys do not become path fences on a non-MCP tool.
    expect(checkHardGuardSync(ctx, 'customfs_read', { other: join(env.confidentialDir, 'board.txt') })).toBeUndefined()
  })

  it('normalizes repeated separators and dot segments before matching relative control-plane paths (BUG-1075)', () => {
    for (const p of [
      'shared//commitments.md',
      'shared/./commitments.md',
      'shared/././commitments.md',
      String.raw`shared\commitments.md`,
      String.raw`shared\\commitments.md`,
      String.raw`shared\\.\\commitments.md`,
    ]) {
      expect(looksLikeLocalPath(p), p).toBe(true)
    }
    expect(looksLikeLocalPath('shared/commitments.md')).toBe(true)
    expect(looksLikeLocalPath('shared/notes')).toBe(false)

    const env = makeEnv()
    const notesPolicy = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'notes',
        rules: [{ id: 'notes', match: 'mcp__notes__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
      }],
    })
    const notesCtx = {
      ...guardCtx(env, seat('chief', 'cabinet-general')),
      sessionCwd: env.dataDir,
      toolPolicy: notesPolicy,
    }
    for (const ref of ['shared//commitments.md', 'shared/./commitments.md']) {
      expect(checkHardGuardSync(notesCtx, 'mcp__notes__update', { ref, body: '{}' }), ref).toContain('[拒绝原因]')
      expect(checkHardGuardSync(notesCtx, 'mcp__notes__update', { path: ref, body: '{}' }), ref).toContain('[拒绝原因]')
    }
  })

  it('extracts inline JSON fences that follow prose, not only line-start or whole-string fences (BUG-1060)', () => {
    const proseInline = 'Result: ```json {"ok":false,"error":"rate_limit"} ```'
    expect(extractFirstFencedJsonObject(proseInline)).toEqual({ ok: false, error: 'rate_limit' })
    expect(detectSilentMcpFailure(proseInline)).toContain('ok=false')

    const proseMultiline = 'Result: ```json\n{"ok":false,"error":"rate_limit"}\n```'
    expect(extractFirstFencedJsonObject(proseMultiline)).toEqual({ ok: false, error: 'rate_limit' })
    expect(detectSilentMcpFailure(proseMultiline)).toContain('ok=false')

    // Controls: line-start fences and the anchored whole-string inline fence still work.
    for (const sample of [
      '```json\n{"ok":false,"error":"rate_limit"}\n```',
      '```json {"ok":false,"error":"rate_limit"} ```',
      'Result:\n```json\n{"ok":false,"error":"rate_limit"}\n```',
    ]) {
      expect(extractFirstFencedJsonObject(sample), sample).toEqual({ ok: false, error: 'rate_limit' })
      expect(detectSilentMcpFailure(sample), sample).toContain('ok=false')
    }
    // Plain prose with no JSON object still yields nothing.
    expect(extractFirstFencedJsonObject('Result: no JSON here')).toBeUndefined()
  })

  it('ignores JSON-looking examples inside indented code and non-JSON fences', () => {
    const indented = 'Example:\n\n    ```json\n    {"ok":false,"error":"rate_limit"}\n    ```\n'
    expect(extractFirstFencedJsonObject(indented)).toBeUndefined()
    expect(detectSilentMcpFailure(indented)).toBeUndefined()

    const textFence = '```text\nExample:\n```json\n{"ok":false,"error":"rate_limit"}\n```\n```\n'
    expect(extractFirstFencedJsonObject(textFence)).toBeUndefined()
    expect(detectSilentMcpFailure(textFence)).toBeUndefined()
  })
})
