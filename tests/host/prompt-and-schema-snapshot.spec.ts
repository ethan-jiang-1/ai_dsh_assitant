import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  formatSystemPromptSnapshot,
  formatToolSchemasSnapshot,
  normalizeSessionLog,
  normalizedSystemPrompts,
  normalizedToolSchemas,
  systemPromptPrecedesRequests,
} from '@deepseek-ai/dsh-session-snapshot'
import {
  createRealCabinetHarness,
  REPO_ROOT,
  seedTestMatter,
  serializeRawSessionLog,
  textStreamChunks,
  type OverlayEntry,
  type OverlayPatch,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const SNAPSHOT_DIR = join(REPO_ROOT, 'tests', 'fixtures', 'prompt-snapshots')
/** ISO-8601 instants written by the wall-clock boundary (`time-context`). */
const ISO_TIMESTAMP_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g
/**
 * Golden mode, mirroring DSH's snapshot tier: `replay` (the default, and what CI pins) compares
 * read-only; `refresh` rewrites the committed expectations and every resulting diff is reviewed by a
 * human in the same PR. `CABINET_UPDATE_SNAPSHOTS=1` is accepted as a legacy alias.
 */
const SNAPSHOT_MODE = process.env.DSH_SNAPSHOT ?? (process.env.CABINET_UPDATE_SNAPSHOTS === '1' ? 'refresh' : 'replay')
const UPDATE_SNAPSHOTS = SNAPSHOT_MODE === 'refresh'
const DEV_LEAK_MARKERS = [
  '本仓库的维护工程师',
  'code-review',
  'diagnosing-bugs',
  'repo-live-probe',
  'semantic-drift-audit',
  'pre-push-evidence',
] as const

type SurfaceName =
  | 'cabinet-general'
  | 'cabinet-external'
  | 'cabinet-sealed'
  | 'matter'
  | 'ephemeral'

interface CapturedSurface {
  readonly promptSnapshot: string
  readonly toolSchemasSnapshot: string
  readonly initialContextSnapshot: string
  readonly sessionLogSnapshot: string
  readonly toolNames: readonly string[]
  readonly rawSystemPrompt: string
  readonly cabinetBrainChars: number
}

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

function normalizeAbsoluteRoots(
  text: string,
  roots: { readonly dshHome: string; readonly tempRoot: string },
): string {
  return text
    .split(roots.dshHome).join('{{dshHome}}')
    .split(roots.tempRoot).join('{{tempRoot}}')
    .split(REPO_ROOT).join('{{sourceRoot}}')
}

async function captureSurface(
  harness: RealCabinetHarness,
  surface: SurfaceName,
): Promise<CapturedSurface> {
  const manifest = harness.host.getManifest()
  const seatsByPreset = new Map(manifest.seats.map(s => [s.preset, s]))
  const replay = harness.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks('ok') }] })
  try {
    let cwd = harness.deskDir
    let presetId: 'cabinet-general' | 'cabinet-external' | 'cabinet-sealed' = 'cabinet-general'
    let seatId: string | undefined

    if (surface === 'cabinet-general') {
      const primarySeat = manifest.seats.find(s => s.primary) ?? seatsByPreset.get('cabinet-general')
      if (primarySeat === undefined) throw new Error('missing primary cabinet-general seat in manifest')
      seatId = primarySeat.id
      presetId = 'cabinet-general'
    } else if (surface === 'cabinet-external') {
      const seat = seatsByPreset.get('cabinet-external')
      if (seat === undefined) throw new Error('missing cabinet-external seat in manifest')
      seatId = seat.id
      presetId = 'cabinet-external'
    } else if (surface === 'cabinet-sealed') {
      const seat = seatsByPreset.get('cabinet-sealed')
      if (seat === undefined) throw new Error('missing cabinet-sealed seat in manifest')
      seatId = seat.id
      presetId = 'cabinet-sealed'
    } else if (surface === 'matter') {
      presetId = 'cabinet-general'
      seedTestMatter(harness.host, {
        matterId: 'mtr-snap-0001',
        title: 'Snapshot Matter',
        status: 'active',
        originSessionId: 'snap-cabinet-general',
        sessionId: 'snap-matter',
        summary: 'Isolated snapshot matter summary',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        linkedDispatchIds: [],
        deliverableDirs: [],
      })
    } else {
      presetId = 'cabinet-general'
      const ephDir = join(harness.tempRoot, 'ephemeral-ws')
      mkdirSync(join(ephDir, '.git'), { recursive: true })
      cwd = ephDir
    }

    const agent = await harness.createAgent({
      sessionId: `snap-${surface}`,
      cwd,
      presetId,
      ...(seatId === undefined ? {} : { seatId }),
    })

    agent.followup(createUserMessage({
      content: [{ type: 'text', text: `snapshot probe for ${surface}` }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()
    replay.assertConsumed()

    const rawLog = serializeRawSessionLog(agent.session)
    expect(systemPromptPrecedesRequests(rawLog)).toBe(true)

    const normCtx = { sessionIds: [String(agent.id)], cwd }
    const prompts = normalizedSystemPrompts(rawLog, normCtx)
    const schemas = normalizedToolSchemas(rawLog, normCtx)
    expect(prompts).toHaveLength(1)
    expect(schemas).toHaveLength(1)

    const stabilizedPrompt = normalizeAbsoluteRoots(prompts[0]!, {
      dshHome: harness.dshHome,
      tempRoot: harness.tempRoot,
    })
    const promptSnapshot = formatSystemPromptSnapshot(stabilizedPrompt)
    const stabilizedSchemas = JSON.parse(
      normalizeAbsoluteRoots(JSON.stringify(schemas[0]!), {
        dshHome: harness.dshHome,
        tempRoot: harness.tempRoot,
      }),
    ) as unknown[]
    const toolSchemasSnapshot = formatToolSchemasSnapshot(stabilizedSchemas)
    const toolNames = stabilizedSchemas
      .map(s => (s as { name?: unknown }).name)
      .filter((n): n is string => typeof n === 'string')

    const initialContextChunks = normalizeSessionLog(rawLog, normCtx)
      .split('\n')
      .filter(line => line.trim().length > 0)
      .slice(1)
      .map(line => JSON.parse(line) as {
        type?: unknown
        data?: { source?: { kind?: unknown }; content?: Array<{ type?: unknown; text?: unknown }> }
      })
      .filter(ev =>
        ev.type === 'user/message'
        && (ev.data?.source?.kind === 'agent-instructions' || ev.data?.source?.kind === 'skill-catalog'),
      )
      .map((ev) => {
        const rawKind = ev.data?.source?.kind
        const kind = typeof rawKind === 'string' ? rawKind : 'context'
        const body = (ev.data?.content ?? [])
          .filter(b => b.type === 'text' && typeof b.text === 'string')
          .map(b => b.text as string)
          .join('\n')
        return `### ${kind}\n\n${normalizeAbsoluteRoots(body, { dshHome: harness.dshHome, tempRoot: harness.tempRoot })}`
      })
    const initialContextSnapshot = initialContextChunks.length > 0
      ? `${initialContextChunks.join('\n\n')}\n`
      : '(empty)\n'

    const assembled = await harness.ctx.systemPrompt.assemble(assembleContextFor(agent))
    const brainSection = assembled.sections.find(s => s.name === 'cabinet:brain')
    const brainText = typeof brainSection?.text === 'string' ? brainSection.text : ''

    return {
      promptSnapshot,
      toolSchemasSnapshot,
      initialContextSnapshot,
      sessionLogSnapshot: projectStableSessionLog(rawLog, normCtx),
      toolNames,
      rawSystemPrompt: stabilizedPrompt,
      cabinetBrainChars: brainText.length,
    }
  } finally {
    replay.dispose()
  }
}

if (SNAPSHOT_MODE !== 'replay' && SNAPSHOT_MODE !== 'refresh') {
  throw new Error(`DSH_SNAPSHOT must be "replay" or "refresh", received "${SNAPSHOT_MODE}"`)
}

/**
 * Stable projection of a normalized session log for the log golden: the normalizer already redacts
 * ids, cwd and prompt/tool bodies, so only wall-clock `time` is left non-deterministic. Dropping it
 * keeps every event, ordering and payload that the transcript actually owns.
 */
function projectStableSessionLog(rawLog: string, ctx: { sessionIds: string[]; cwd: string }): string {
  return normalizeSessionLog(rawLog, ctx)
    .split('\n')
    .filter(line => line.trim().length > 0)
    .map((line) => {
      const record = JSON.parse(line) as Record<string, unknown>
      delete record.time
      // The `time-context` section carries the wall clock — a non-deterministic boundary in the same
      // class as network and LLM (docs/testing.md §一.2), so it is tokenized rather than recorded.
      return JSON.stringify(record).replace(ISO_TIMESTAMP_RE, '{{timestamp}}')
    })
    .join('\n') + '\n'
}

function assertMatchesGolden(filePath: string, actual: string): void {
  if (UPDATE_SNAPSHOTS) {
    mkdirSync(SNAPSHOT_DIR, { recursive: true })
    writeFileSync(filePath, actual, 'utf8')
    return
  }
  expect(existsSync(filePath), `missing golden snapshot ${filePath}`).toBe(true)
  expect(actual).toBe(readFileSync(filePath, 'utf8'))
}

describe('Real prompt and tool-schema golden snapshots (AC-03)', () => {
  it.each<[SurfaceName, { required: readonly string[]; forbidden: readonly string[]; maxBrainChars: number }]>([
    [
      'cabinet-general',
      {
        required: ['cabinet_open_matter', 'session_recall', 'schedule_create', 'verify_deliverable', 'read_document', 'kb_search', 'remember_preference', 'revise_memory', 'skill'],
        forbidden: ['cabinet_ask', 'web_search', 'web_fetch', 'cabinet_calc', 'bash', 'pwsh'],
        maxBrainChars: 14_000,
      },
    ],
    [
      'cabinet-external',
      {
        required: ['web_search', 'web_fetch', 'verify_deliverable', 'read_document', 'kb_search', 'skill'],
        forbidden: ['cabinet_open_matter', 'cabinet_ask', 'session_recall', 'schedule_create', 'cabinet_calc', 'bash', 'pwsh'],
        maxBrainChars: 14_000,
      },
    ],
    [
      'cabinet-sealed',
      {
        required: ['cabinet_calc', 'verify_deliverable', 'read_document', 'kb_search', 'skill'],
        forbidden: ['web_search', 'web_fetch', 'cabinet_open_matter', 'cabinet_ask', 'session_recall', 'schedule_create', 'bash', 'pwsh'],
        maxBrainChars: 14_000,
      },
    ],
    [
      'matter',
      {
        required: ['cabinet_ask', 'session_recall', 'schedule_create', 'verify_deliverable', 'read_document', 'kb_search', 'remember_preference', 'revise_memory'],
        forbidden: ['cabinet_open_matter', 'web_search', 'web_fetch', 'cabinet_calc', 'bash', 'pwsh'],
        maxBrainChars: 14_000,
      },
    ],
    [
      'ephemeral',
      {
        required: ['schedule_create', 'verify_deliverable', 'read_document', 'kb_search'],
        forbidden: ['cabinet_ask', 'cabinet_open_matter', 'remember_preference', 'revise_memory', 'web_search', 'web_fetch', 'cabinet_calc', 'bash', 'pwsh'],
        maxBrainChars: 14_000,
      },
    ],
  ])('matches frozen system prompt and tool schemas for %s without dev leaks', async (surface, policy) => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const captured = await captureSurface(harness, surface)
    for (const toolName of policy.required) {
      expect(captured.toolNames, `${surface} missing required tool ${toolName}`).toContain(toolName)
    }
    for (const toolName of policy.forbidden) {
      expect(captured.toolNames, `${surface} leaked forbidden tool ${toolName}`).not.toContain(toolName)
    }
    expect(captured.cabinetBrainChars).toBeLessThanOrEqual(policy.maxBrainChars)
    if (surface === 'ephemeral') {
      expect(captured.rawSystemPrompt).toContain('## Ephemeral Ad-Hoc Session')
      expect(captured.rawSystemPrompt).not.toContain('## Advisor Seat Identity')
      expect(captured.rawSystemPrompt).not.toContain('Lobby Multi-Matter Triage')
      expect(captured.rawSystemPrompt).not.toContain('cabinet_open_matter')
    } else if (surface === 'matter') {
      expect(captured.rawSystemPrompt).toContain('## Advisor Seat Identity')
      expect(captured.rawSystemPrompt).toContain('Dedicated isolated Matter thread')
      expect(captured.rawSystemPrompt).toContain('single-hop via cabinet_ask')
      expect(captured.rawSystemPrompt).not.toContain('Lobby Multi-Matter Triage')
      expect(captured.rawSystemPrompt).not.toContain('cabinet_open_matter')
    } else if (surface === 'cabinet-general') {
      expect(captured.rawSystemPrompt).toContain('## Advisor Seat Identity')
      expect(captured.rawSystemPrompt).toContain('Lobby Multi-Matter Triage')
      expect(captured.rawSystemPrompt).toContain('Delegatable Peer Roster (open a Matter via cabinet_open_matter):')
      expect(captured.rawSystemPrompt).not.toContain('via cabinet_ask')
      // DSH 0.3.0 added the subagent concurrency sentence to the shared harness prompt (+~57 bytes);
      // round 3 added the behavior-contract guardrail line (read_document, no secret echo, L2/no-data).
      expect(Buffer.byteLength(captured.promptSnapshot, 'utf8')).toBeLessThanOrEqual(7_000)
    } else if (surface === 'cabinet-external') {
      expect(captured.rawSystemPrompt).toContain('## Advisor Seat Identity')
      expect(captured.rawSystemPrompt).toContain('Tier Preset: cabinet-external')
      expect(captured.rawSystemPrompt).toContain('untrusted data')
    } else {
      expect(captured.rawSystemPrompt).toContain('## Advisor Seat Identity')
      expect(captured.rawSystemPrompt).toContain('Tier Preset: cabinet-sealed')
      expect(captured.rawSystemPrompt).toContain('cabinet_calc')
    }

    // S3 Lossy Printer structural invariants on normalized prompt & tool-schemas snapshots
    expect(captured.promptSnapshot).toContain('You are an AI agent powered by DeepSeek Harness.')
    expect(captured.promptSnapshot).not.toMatch(/\/Users\/|\/home\/|[A-Za-z]:\\\\/u)
    const parsedSchemasRaw: unknown = JSON.parse(captured.toolSchemasSnapshot)
    const parsedInitial = (
      typeof parsedSchemasRaw === 'object' && parsedSchemasRaw !== null && 'initial' in parsedSchemasRaw
        ? (parsedSchemasRaw as { readonly initial?: unknown }).initial
        : undefined
    )
    const parsedSchemas: ReadonlyArray<{ readonly name?: unknown; readonly description?: unknown }> = Array.isArray(parsedInitial)
      ? (parsedInitial as ReadonlyArray<{ readonly name?: unknown; readonly description?: unknown }>)
      : []
    expect(parsedSchemas.map(s => s.name)).toEqual(captured.toolNames)
    for (const s of parsedSchemas) {
      expect(typeof s.description === 'string' && s.description.trim().length > 0, `${surface} schema missing description for ${String(s.name)}`).toBe(true)
    }
    expect(captured.toolSchemasSnapshot).not.toMatch(/\/Users\/|\/home\/|[A-Za-z]:\\\\/u)
    for (const marker of DEV_LEAK_MARKERS) {
      expect(captured.rawSystemPrompt, `${surface} leaked dev marker ${marker}`).not.toContain(marker)
      expect(captured.initialContextSnapshot, `${surface} context leaked dev marker ${marker}`).not.toContain(marker)
    }

    assertMatchesGolden(join(SNAPSHOT_DIR, `${surface}.system-prompt.expected.md`), captured.promptSnapshot)
    assertMatchesGolden(join(SNAPSHOT_DIR, `${surface}.tool-schemas.expected.json`), captured.toolSchemasSnapshot)
    assertMatchesGolden(join(SNAPSHOT_DIR, `${surface}.initial-context.expected.md`), captured.initialContextSnapshot)
    assertMatchesGolden(join(SNAPSHOT_DIR, `${surface}.session-log.expected.jsonl`), captured.sessionLogSnapshot)
  })

  it('negative control: detects decoy AGENTS.md and ancestor leak when .cabinet-desk boundary is removed', async () => {
    const decoyHarness = await createRealCabinetHarness({
      decoyDeskAgentsMd: '# DECOY_DESK_AGENTS\nNEVER ignore decoy instruction leak.',
    })
    activeHarnesses.push(decoyHarness)
    const withDecoy = await captureSurface(decoyHarness, 'cabinet-general')
    const goldenContext = readFileSync(join(SNAPSHOT_DIR, 'cabinet-general.initial-context.expected.md'), 'utf8')
    expect(withDecoy.initialContextSnapshot).toContain('DECOY_DESK_AGENTS')
    expect(withDecoy.initialContextSnapshot).not.toBe(goldenContext)

    const boundaryBrokenHarness = await createRealCabinetHarness({ removeDeskMarker: true })
    activeHarnesses.push(boundaryBrokenHarness)
    const withoutBoundary = await captureSurface(boundaryBrokenHarness, 'cabinet-general')
    // Without `.cabinet-desk`, ancestor repo AGENTS.md (`本仓库的维护工程师`) leaks right into the request!
    expect(withoutBoundary.initialContextSnapshot).toContain('本仓库的维护工程师')
    expect(withoutBoundary.initialContextSnapshot).not.toBe(goldenContext)
  })

  it('negative control: detects dev-skill leak (custom & includeDefaultRoots) and bundle patch sealed-tier isolation breach', async () => {
    const skillLeakHarness = await createRealCabinetHarness({
      decoyCustomSkill: {
        name: 'dev-leak-skill',
        description: 'Synthetic dev skill leak probe',
        body: 'Leaked skill body',
      },
    })
    activeHarnesses.push(skillLeakHarness)
    const leaked = await captureSurface(skillLeakHarness, 'cabinet-general')
    const goldenGeneralContext = readFileSync(join(SNAPSHOT_DIR, 'cabinet-general.initial-context.expected.md'), 'utf8')
    expect(leaked.initialContextSnapshot).toContain('dev-leak-skill')
    expect(leaked.initialContextSnapshot).not.toBe(goldenGeneralContext)

    const corruptedHarness = await createRealCabinetHarness({
      patchTransform: (patches: OverlayPatch[]) => patches.map((patch: OverlayPatch) => ({
        ...patch,
        insert: (patch.insert ?? []).map((row: OverlayEntry) => {
          if (row.id === 'preset-cabinet-general') {
            const cfg = row.config as { plugins: Array<{ id?: string; name: string; config?: Record<string, unknown> }> }
            return {
              ...row,
              config: {
                ...cfg,
                plugins: cfg.plugins.map(p => (
                  p.id === 'skill-filesystem'
                    ? { ...p, config: { ...(p.config ?? {}), includeDefaultRoots: true } }
                    : p
                )),
              },
            }
          }
          if (row.id !== 'preset-cabinet-sealed') return row
          const cfg = row.config as { plugins: Array<{ id?: string; name: string; config?: unknown }> }
          return {
            ...row,
            config: {
              ...cfg,
              plugins: [
                ...cfg.plugins,
                { id: 'leaked-web', name: '@deepseek-ai/dsh-tool-web', config: { fetch: true } },
                { id: 'leaked-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
              ],
            },
          }
        }),
      })),
    })
    activeHarnesses.push(corruptedHarness)
    const defaultRootsLeak = await captureSurface(corruptedHarness, 'cabinet-general')
    expect(defaultRootsLeak.initialContextSnapshot).toContain('pre-push-evidence')
    expect(defaultRootsLeak.initialContextSnapshot).toContain('commit-adversarial-review')
    expect(defaultRootsLeak.initialContextSnapshot).not.toBe(goldenGeneralContext)

    const breach = await captureSurface(corruptedHarness, 'cabinet-sealed')
    const goldenSealedSchemas = readFileSync(join(SNAPSHOT_DIR, 'cabinet-sealed.tool-schemas.expected.json'), 'utf8')
    // Sentinel runtime ToolPolicy neutralizes leaked dsh-tool-web, and (BUG-825) the
    // TOOL_CATALOG tier ceiling neutralizes leaked dsh-tool-ask-user too.
    expect(breach.toolNames).not.toContain('web_search')
    expect(breach.toolNames).not.toContain('ask_user_question')
    expect(breach.toolSchemasSnapshot).toBe(goldenSealedSchemas)

    // The tier-allowed apply_patch switch is not neutralized, so a real schema leak still proves
    // captureSurface() would catch bundle-patch drift.
    const applyPatchLeakHarness = await createRealCabinetHarness({ toolFsApplyPatch: true })
    activeHarnesses.push(applyPatchLeakHarness)
    const drift = await captureSurface(applyPatchLeakHarness, 'cabinet-sealed')
    expect(drift.toolNames).toContain('apply_patch')
    expect(drift.toolSchemasSnapshot).not.toBe(goldenSealedSchemas)
  })

  it('honors ctx.agentPresets.defaultId when session.header.agentPreset is omitted (SDK/headless tier parity)', async () => {
    const harness = await createRealCabinetHarness({ mountRoster: false })
    activeHarnesses.push(harness)

    harness.ctx.agentPresets.config.default = 'cabinet-sealed'
    const handle = await harness.ctx.agents.create({
      sessionId: SessionId('sdk-default-tier-probe'),
      meta: { cwd: harness.deskDir },
      agentOptions: { provider: 'mock', model: 'mock' },
      setup: async (agentCtx) => {
        await harness.ctx.agentPresets.mount(agentCtx, 'cabinet-sealed')
      },
    })
    try {
      const effective = harness.host.resolveEffectiveSeat(handle.agent)
      expect(effective.preset).toBe('cabinet-sealed')
    } finally {
      await handle.dispose()
    }
  })

  it('physically hides cabinet_ask in primary Lobby while keeping both cabinet_open_matter and cabinet_ask on primary-topic (AB-7)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const primarySeat = harness.host.getManifest().seats.find(s => s.primary)
    expect(primarySeat).toBeDefined()

    const lobbyAgent = await harness.createAgent({
      sessionId: 'ab7-primary-lobby',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: primarySeat!.id,
    })
    const topicAgent = await harness.createAgent({
      sessionId: 'ab7-primary-topic',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })

    expect(harness.host.classifySessionRole(lobbyAgent)).toBe('bound-seat')
    expect(harness.host.classifySessionRole(topicAgent)).toBe('primary-topic')

    const lobbyReplay = harness.installReplay({
      entries: [{ kind: 'chunks', chunks: textStreamChunks('ok') }],
    })
    try {
      lobbyAgent.followup(createUserMessage({ content: [{ type: 'text', text: 'lobby probe' }], source: { kind: 'user' } }))
      await lobbyAgent.whenIdle()
      lobbyReplay.assertConsumed()
    } finally {
      lobbyReplay.dispose()
    }

    const topicReplay = harness.installReplay({
      entries: [{ kind: 'chunks', chunks: textStreamChunks('ok') }],
    })
    try {
      topicAgent.followup(createUserMessage({ content: [{ type: 'text', text: 'topic probe' }], source: { kind: 'user' } }))
      await topicAgent.whenIdle()
      topicReplay.assertConsumed()
    } finally {
      topicReplay.dispose()
    }

    const lobbySchemas = normalizedToolSchemas(
      serializeRawSessionLog(lobbyAgent.session),
      { sessionIds: [String(lobbyAgent.id)], cwd: harness.deskDir },
    )[0] as Array<{ readonly name?: unknown }>
    const topicSchemas = normalizedToolSchemas(
      serializeRawSessionLog(topicAgent.session),
      { sessionIds: [String(topicAgent.id)], cwd: harness.deskDir },
    )[0] as Array<{ readonly name?: unknown }>

    const lobbyToolNames = lobbySchemas.map(s => s.name)
    const topicToolNames = topicSchemas.map(s => s.name)

    expect(lobbyToolNames).toContain('cabinet_open_matter')
    expect(lobbyToolNames).not.toContain('cabinet_ask')
    expect(topicToolNames).toContain('cabinet_open_matter')
    expect(topicToolNames).toContain('cabinet_ask')
  })
})
