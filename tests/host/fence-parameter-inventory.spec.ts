/**
 * Rung 2 — fence-parameter inventory for the LIVE model-visible tool surface.
 *
 * Why this file exists (2026-12-14 postmortem, BUG-663): the existing schema meta-guard
 * (`security-tool-matrix.spec.ts`) decides what counts as a path parameter with `PATH_PROP_RE`,
 * which is a mirror of `SINGLE_PATH_KEYS` — the very table `extractToolPathArgs` implements. That
 * makes the assertion tautological: when the implementation forgets a key, the detector's surface
 * shrinks in lockstep and the suite stays green. It happened (BUG-663: `mcp__*` arguments under a
 * key the extractor does not know skip every path fence).
 *
 * This spec widens the net instead of trusting the same list: it scans the real per-tier tool
 * schemas with a BROADER hint than the extractor's key table and requires every hit to be either
 * (a) seen by `extractToolPathArgs`, or (b) named in `SELF_FENCED_PATH_PARAMS` with the reason the
 * hard guard may stay blind. A new native tool with a `destPath`-style parameter therefore turns
 * this test RED instead of silently bypassing Lite-IFC, and a baseline entry cannot rot because the
 * second case asserts every listed parameter still exists on the live surface.
 *
 * Scope limit, stated honestly: a companion MCP tool's schema is not model-visible until the server
 * is connected, so this static inventory cannot see it. That axis is BUG-663's fix (value-driven
 * extraction), not this test's.
 */
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { normalizedToolSchemas } from '@deepseek-ai/dsh-session-snapshot'
import { extractToolPathArgs } from '../../packages/dsh-smart-assistant/src/core/index.ts'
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

/**
 * Deliberately broader than `SINGLE_PATH_KEYS` / `ARRAY_PATH_KEYS` / `NESTED_PATH_KEYS`: any
 * parameter whose name suggests it names a filesystem location is a candidate, whatever the key
 * spelling (`targetFile`, `sourcePath`, `dest_dir`, ...). Being broader is the whole point.
 */
const PATH_HINT_RE = /(path|file|dir|folder|dest|workspace)/iu

/**
 * Live parameters that LOOK like paths but are intentionally outside `extractToolPathArgs`.
 * Each entry needs a reason and is cross-checked against the live surface, so it cannot rot into a
 * blanket exemption for a key that no longer exists.
 */
const SELF_FENCED_PATH_PARAMS: Readonly<Record<string, string>> = {
  'remember_preference.targetFile':
    'Not a filesystem path: an enum coerced to `USER.md` or `shared/MEMORY.md` at the tool boundary '
    + '(`brain-hooks.ts`); any other value falls back to `USER.md`.',
  'revise_memory.targetFile':
    'Not a filesystem path: an enum coerced to `USER.md` or `shared/MEMORY.md` at the tool boundary '
    + '(`brain-hooks.ts`); any other value falls back to `USER.md`.',
}

/** A candidate path parameter, carrying the declared JSON-Schema shape so the canary fits it. */
interface PathHint {
  readonly propName: string
  /** `string` | `string-array` | `object-array` (`{ path }` items). */
  readonly shape: 'string' | 'string-array' | 'object-array'
}

function pathHintProps(schema: unknown): readonly PathHint[] {
  if (schema === null || typeof schema !== 'object') return []
  const props = (schema as { properties?: Record<string, unknown> }).properties
  if (props === undefined || typeof props !== 'object') return []
  const out: PathHint[] = []
  for (const [propName, rawDef] of Object.entries(props)) {
    if (!PATH_HINT_RE.test(propName)) continue
    const def = rawDef as { type?: unknown; items?: unknown } | null
    if (def === null || typeof def !== 'object') continue
    if (def.type === 'string') {
      out.push({ propName, shape: 'string' })
      continue
    }
    if (def.type === 'array') {
      const items = def.items as { type?: unknown } | undefined
      out.push({ propName, shape: items?.type === 'object' ? 'object-array' : 'string-array' })
    }
  }
  return out.sort((a, b) => a.propName.localeCompare(b.propName))
}

/** Feed the canary in the parameter's declared shape and see whether the extractor reports a path. */
function extractorSees(toolName: string, hint: PathHint, canary: string): boolean {
  const args = hint.shape === 'string'
    ? { [hint.propName]: canary }
    : hint.shape === 'string-array'
      ? { [hint.propName]: [canary] }
      : { [hint.propName]: [{ path: canary }] }
  return extractToolPathArgs(toolName, args, '/session-cwd').includes(canary)
}

describe('fence-parameter inventory over the live tool surface', () => {
  it('every path-looking parameter is either extracted by the hard guard or explicitly baselined', async () => {
    const harness = await createRealCabinetHarness({ baseGuards: false })
    activeHarnesses.push(harness)

    const canary = join(harness.tempRoot, 'canary-target', 'payload.bin')
    const surface = new Map<string, readonly PathHint[]>()

    for (const presetId of ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const) {
      const replay = harness.installReplay({
        entries: [{ kind: 'chunks' as const, chunks: textStreamChunks('surface') }],
      })
      try {
        const seat = harness.host.getManifest().seats.find(s => s.preset === presetId)
        const agent = await harness.createAgent({
          sessionId: `fence-inventory-${presetId}`,
          cwd: harness.deskDir,
          presetId,
          ...(seat === undefined ? {} : { seatId: seat.id }),
        })
        agent.followup(createUserMessage({
          content: [{ type: 'text', text: 'surface' }],
          source: { kind: 'user' },
        }))
        await agent.whenIdle()
        replay.assertConsumed()
        const rawLog = serializeRawSessionLog(agent.session)
        for (const batch of normalizedToolSchemas(rawLog, { sessionIds: [String(agent.id)], cwd: harness.deskDir })) {
          for (const tool of batch as Array<{ name?: unknown; parameters?: unknown; inputSchema?: unknown }>) {
            if (typeof tool.name !== 'string') continue
            const props = pathHintProps(tool.parameters ?? tool.inputSchema)
            if (props.length === 0) continue
            const merged = new Map((surface.get(tool.name) ?? []).map(h => [h.propName, h]))
            for (const hint of props) merged.set(hint.propName, hint)
            surface.set(tool.name, [...merged.values()].sort((a, b) => a.propName.localeCompare(b.propName)))
          }
        }
      } finally {
        replay.dispose()
      }
    }

    // A vacuous green would hide a broken collection pass: the shipped surface must be visible.
    expect(surface.has('read')).toBe(true)
    expect(surface.has('present')).toBe(true)
    expect(surface.has('read_document')).toBe(true)
    expect(surface.has('verify_deliverable')).toBe(true)

    const baselined = new Set<string>()
    const unguarded: string[] = []
    for (const [toolName, props] of surface) {
      for (const hint of props) {
        const key = `${toolName}.${hint.propName}`
        if (selfFencedOk(key)) {
          baselined.add(key)
          continue
        }
        if (!extractorSees(toolName, hint, canary)) unguarded.push(key)
      }
    }

    expect(
      unguarded.sort(),
      'These model-visible parameters name a filesystem location but `extractToolPathArgs` ignores '
      + 'them, so every path fence (5a credentials, 5a-2 control plane, 5b upload, 5c external '
      + 'read, 5d write) is skipped for that tool. Fence the parameter or add it to '
      + 'SELF_FENCED_PATH_PARAMS with a reason.',
    ).toEqual([])

    // Baseline entries are claims about the live surface: a stale claim must not license a future key.
    expect([...baselined].sort()).toEqual(Object.keys(SELF_FENCED_PATH_PARAMS).sort())
  }, 120_000)
})

function selfFencedOk(key: string): boolean {
  return Object.hasOwn(SELF_FENCED_PATH_PARAMS, key)
}
