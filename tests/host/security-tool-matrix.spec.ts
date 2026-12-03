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
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { normalizedToolSchemas } from '@deepseek-ai/dsh-session-snapshot'
import {
  checkHardGuardSync,
  extractToolPathArgs,
  type HardGuardContext,
  type SeatSpec,
} from '../../packages/cabinet-core/src/index.ts'
import {
  createRealCabinetHarness,
  serializeRawSessionLog,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

const PATH_PROP_RE = /^(?:file_?path|path|dir|directory|cwd|cd|target|source|destination|deliverable_?dir|workspace|paths|files|file_?paths|contextFiles|attachments|source_fingerprints|script)$/iu
const NESTED_PATH_CONTAINER_RE = /^(?:files|source_fingerprints|figures|totals|attachments|items)$/iu

interface SchemaField {
  readonly kind: 'string' | 'string-array' | 'object-array'
  readonly propName: string
  readonly itemKey?: string
}

/** Walk a JSON Schema `properties` object and collect every path-bearing parameter shape. */
function discoverPathFields(schema: unknown): readonly SchemaField[] {
  if (schema === null || typeof schema !== 'object') return []
  const props = (schema as { properties?: Record<string, unknown> }).properties
  if (props === undefined || typeof props !== 'object') return []
  const out: SchemaField[] = []
  for (const [key, rawDef] of Object.entries(props)) {
    if (rawDef === null || typeof rawDef !== 'object') continue
    const def = rawDef as { type?: unknown; items?: unknown }
    const type = def.type
    if (type === 'string' && PATH_PROP_RE.test(key)) {
      out.push({ kind: 'string', propName: key })
      continue
    }
    if (type === 'array' && def.items !== null && typeof def.items === 'object') {
      const itemDef = def.items as { type?: unknown; properties?: Record<string, unknown> }
      if (itemDef.type === 'string' && PATH_PROP_RE.test(key)) {
        out.push({ kind: 'string-array', propName: key })
      } else if (itemDef.type === 'object' && itemDef.properties !== undefined && NESTED_PATH_CONTAINER_RE.test(key)) {
        for (const itemKey of Object.keys(itemDef.properties)) {
          if (PATH_PROP_RE.test(itemKey)) {
            out.push({ kind: 'object-array', propName: key, itemKey })
          }
        }
      }
    }
  }
  return out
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
    for (const [toolName, params] of schemas) {
      for (const field of discoverPathFields(params)) {
        discovered.push({ tool: toolName, field })
      }
    }
    expect(discovered.length).toBeGreaterThanOrEqual(8)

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
    for (const url of dangerousUrls) {
      expect(checkHardGuardSync(guardCtx, 'web_fetch', { url }), `web_fetch ${JSON.stringify(url)}`).toBeDefined()
      expect(checkHardGuardSync(guardCtx, 'mcp__playwright-mcp__browser_navigate', { url }), `mcp ${JSON.stringify(url)}`).toBeDefined()
    }
    expect(checkHardGuardSync(guardCtx, 'web_fetch', { url: 'https://example.com/report' })).toBeUndefined()
  })
})
