import {
  loadMatters,
  saveMatters,
  upsertMatter,
  type MatterRecord,
} from '../../../packages/dsh-smart-assistant/src/core/index.ts'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import Group from '@deepseek-ai/cordis-plugin-group'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import AgentPresets, { type PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import { bundlePatchPaths, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import LocalCredentialProvider from '@deepseek-ai/dsh-credentials-local'
import DeepSeekAccount from '@deepseek-ai/dsh-deepseek-account'
import GoalService from '@deepseek-ai/dsh-goal'
import * as LlmDeepSeekAccount from '@deepseek-ai/dsh-llm-deepseek-account'
import * as LlmDeepSeek from '@deepseek-ai/dsh-llm-deepseek-api-key'
import DeepSeekAuth from '@deepseek-ai/dsh-deepseek-auth'
import {
  installLlmReplay,
  type ReplayEntry,
  type ReplayHandle,
  type ReplayProviderConfig,
} from '@deepseek-ai/dsh-llm-replay'
import * as Retry from '@deepseek-ai/dsh-llm-retry'
import * as RepeatToolReminder from '@deepseek-ai/dsh-repeat-tool-reminder'
import * as SessionCheckpointPolicy from '@deepseek-ai/dsh-session-checkpoint-policy'
import * as ToolCallTimeoutPolicy from '@deepseek-ai/dsh-tool-call-timeout-policy'
import {
  AssistantStreamAccumulator,
  BlockAssembler,
  createAssistantMessage,
  createToolResultMessage,
  type StreamChunk,
  ToolCallId,
} from '@deepseek-ai/dsh-llm'
import ScheduleService from '@deepseek-ai/dsh-schedule'
import type { SessionController } from '@deepseek-ai/dsh-api-session-controller'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { SESSION_FORMAT_VERSION, SessionId, SessionSeq, type Session, type SessionEvent, type SessionOrigin } from '@deepseek-ai/dsh-session'
import { sessionFormatCatalog } from '@deepseek-ai/dsh-session-format-catalog'
import { sessionFixtureFiles } from '@deepseek-ai/dsh-session-snapshot'

/** Canonical vendor fixture grammar: `session[.vN].jsonl` and `session.<ordinal>[.vN].jsonl`. */
const SESSION_FIXTURE_RE = /^session(?:\.[1-9]\d*)?(?:\.v[1-9]\d*)?\.jsonl$/

/** Register a statically-checked subset stub on Cordis `provide(string, value)` without `as never`. */
function provideTypedSubset<K extends string & keyof Context, M extends keyof Context[K]>(
  ctx: Context,
  name: K,
  impl: Pick<Context[K], M>,
): () => void {
  const key: string = name
  return ctx.provide(key, impl)
}

/** Replay-only provider catalog shared by every replay mount in this harness. */
export const DEFAULT_REPLAY_PROVIDERS: ReplayProviderConfig[] = [{
  id: 'mock',
  name: 'Mock',
  models: [{
    id: 'mock',
    name: 'Mock Model',
    contextWindow: 128_000,
    reasoningEfforts: ['off', 'low', 'medium', 'high'],
    defaultReasoningEffort: 'low',
  }],
}]

export type OverlayPatch = ReturnType<typeof loadOverlayPatches>[number]
export type OverlayEntry = NonNullable<OverlayPatch['insert']>[number]
/** What `ctx.plugin()` resolves to — only `dispose()` is needed by HMR-safety assertions. */
export type PluginFiber = Awaited<ReturnType<Context['plugin']>>
type SessionFormatEvent = Parameters<typeof sessionFormatCatalog.encodeCurrentEvent>[0]
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as SubagentSpawnInProcess from '@deepseek-ai/dsh-subagent-spawn-in-process'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import * as TimeContext from '@deepseek-ai/dsh-time-context'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import * as ToolFs from '@deepseek-ai/dsh-tool-fs'
import * as ToolSkill from '@deepseek-ai/dsh-tool-skill'
import { ApprovalService } from '@deepseek-ai/dsh-user-approval'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import WebRuntime from '@deepseek-ai/dsh-web'
import WorkspaceRegistry from '@deepseek-ai/dsh-workspace'
import * as cabinetHost from '../../../packages/dsh-smart-assistant/src/index.ts'
import { type CabinetHostService } from '../../../packages/dsh-smart-assistant/src/index.ts'
import * as cabinetRoster from '../../../packages/dsh-smart-assistant/src/roster.ts'
import { type CabinetRosterService } from '../../../packages/dsh-smart-assistant/src/roster.ts'
import type { TurnCircuitBreakerConfig } from 'cabinet-core'
import {
  DEFAULT_DEEPSEEK_MODEL,
  resolveDshLiveCredentials,
  stageIsolatedCredentials,
  type ResolvedDshLiveCredentials,
} from '../../../tools/dev/lib/dev-credentials.ts'

export const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url))
export const BUNDLE_PKG_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant')
const BUNDLE_PKG_MANIFEST = JSON.parse(readFileSync(join(BUNDLE_PKG_DIR, 'package.json'), 'utf8')) as {
  dsh: { bundle: { patch: string | string[] } }
}
export const BUNDLE_PATCH_PATHS = bundlePatchPaths(BUNDLE_PKG_DIR, BUNDLE_PKG_MANIFEST.dsh.bundle)

export interface SeededSessionHit {
  readonly sessionId: string
  readonly agentPreset?: string
  readonly cwd?: string
  readonly origin?: SessionOrigin
  readonly title?: string
  readonly snippet: string
  readonly matchSource?: string
  readonly score?: number
  readonly updatedAt?: number
}

export interface RealCabinetHarnessOptions {
  /** Apply custom transform to parsed bundle patch rows (for negative-control mutations). */
  readonly patchTransform?: (patches: OverlayPatch[]) => OverlayPatch[]
  /** Override raw YAML text instead of reading declared bundle patches. */
  readonly patchYamlOverride?: string
  /** Remove `<deskDir>/.cabinet-desk` after host bootstrap (tests ancestor AGENTS.md leak isolation). */
  readonly removeDeskMarker?: boolean
  /** Write a decoy `AGENTS.md` inside `<deskDir>` (tests instruction isolation / snapshot diff). */
  readonly decoyDeskAgentsMd?: string
  /** Write a decoy `skills/dev-leak/SKILL.md` under an ancestor or custom skill root. */
  readonly decoyCustomSkill?: { readonly name: string; readonly description: string; readonly body: string }
  /** Mount `cabinet-roster` (default: true). */
  readonly mountRoster?: boolean
  /** Expose `/cabinet-diagnostics` on `cabinet-host` (default: false; enabled by debug overlay / HMR test). */
  readonly diagnosticsCommand?: boolean
  /** Reconcile primary seat automatically on boot when `mountRoster` is true (default: false unless needed). */
  readonly reconcileRoster?: boolean
  /** Seed search hits returned by `ctx.sessionQuery.searchSessions`. */
  readonly seededSearchHits?: SeededSessionHit[]
  /** Optional confidential seed file created under `<cabinetHome>/shared/confidential/<relPath>`. */
  readonly confidentialSeed?: { readonly relPath: string; readonly content: string }
  /** Optional files written under `<storageRoot>` before `StorageJson` / `ScheduleService` mount (e.g. v1 schedule.json). */
  readonly seedStorageFiles?: Record<string, string>
  /** Optional files written under `<cabinetHome>` before cabinet-host mounts (e.g. corrupt ledgers). */
  readonly seedCabinetFiles?: Record<string, string>
  /** Optional DNS lookup override passed to `cabinetHost` for Layer 2 SSRF tests. */
  readonly ssrfLookup?: (hostname: string) => Promise<readonly string[]>
  /** Optional per-turn Ring-2 circuit breaker threshold overrides passed to `cabinetHost`. */
  readonly circuitBreaker?: TurnCircuitBreakerConfig
  /** Optional per-tool `timeoutMs` overrides passed to `cabinetHost`. */
  readonly toolTimeouts?: Readonly<Record<string, number>>
  /** Mount `tool-fs` with its native `applyPatch` switch on (default off, matching the bundle patch). */
  readonly toolFsApplyPatch?: boolean
  /** Mount the real DeepSeek provider adapter so `live` suites can drive the shipping path. */
  readonly realProvider?: boolean
  /** Pre-resolved DSH native live credentials (defaults to `resolveDshLiveCredentials()` when `realProvider` is true). */
  readonly liveCredentials?: ResolvedDshLiveCredentials
  /** Mount real DeepSeek HTTP adapter + LlmRetry pointed at a local MockLlmServer. */
  readonly mockLlmServer?: {
    readonly baseURL: string
    readonly apiKey?: string
    readonly streamIdleTimeoutMs?: number
    readonly maxRetries?: number
    readonly initialDelayMs?: number
    readonly maxDelayMs?: number
  }
  /**
   * Mount the three DSH 0.2.2 `dsh-base` runtime guards
   * (`timeout-policy`, `session-checkpoint-policy`, `repeat-tool-reminder`; defaults to `true`).
   */
  readonly baseGuards?: boolean
  /** Optional persistence compression mode (`'none'` default for replay inspection, or `'zstd'` for cold rehydration). */
  readonly compression?: 'none' | 'zstd'
  /** Optional custom thresholds for `repeat-tool-reminder` when `baseGuards` is enabled. */
  readonly repeatToolThresholds?: number[]
  /** Keep tempRoot intact after `dispose()` so cold rehydration tests can inspect disk logs (caller removes `tempRoot`). */
  readonly keepTempDir?: boolean
}

export interface RealCabinetHarness {
  readonly ctx: Context
  readonly tempRoot: string
  readonly dshHome: string
  readonly sessionsRoot: string
  readonly dataDir: string
  readonly deskDir: string
  readonly host: CabinetHostService
  /** Fiber of the mounted `cabinet-host` plugin — dispose it to assert HMR safety (rung 3). */
  readonly hostFiber: PluginFiber
  readonly roster: CabinetRosterService | undefined
  /** Fiber of the mounted `cabinet-roster` plugin (undefined when `mountRoster: false`). */
  readonly rosterFiber: PluginFiber | undefined
  createAgent(params: {
    readonly sessionId: string
    readonly cwd?: string
    readonly presetId?: string
    readonly provider?: string
    readonly model?: string
    readonly seatId?: string
    readonly meta?: Record<string, unknown>
  }): Promise<Agent>
  installReplay(options: {
    readonly entries: ReplayEntry[]
    readonly childEntries?: StreamChunk[][][]
    readonly providers?: ReplayProviderConfig[]
  }): ReplayHandle
  /**
   * Replay a committed scenario directory (`tests/fixtures/scenarios/<name>/`) through the vendor
   * `dsh-llm-replay` `file` path: the highest-generation `session[.vN].jsonl` is the primary script and
   * every contiguous `session.<ordinal>[.vN].jsonl` is a child script. No override — the committed
   * log is both the replay input and the transcript golden (normalization fixed point).
   */
  installScenarioReplay(scenarioDir: string): ReplayHandle
  /** Read a persisted session's raw current-format JSONL, including a child that already disposed. */
  readPersistedSessionJsonl(sessionId: string): Promise<string>
  dispose(): Promise<void>
}

/** Absolute paths of one scenario directory's selected fixture roles: parent first, then contiguous children. */
export interface ScenarioFixturePaths {
  readonly primary: string
  readonly children: readonly string[]
}

/**
 * Select a scenario directory's replay inputs with the vendor canonical grammar
 * (`sessionFixtureFiles` from `@deepseek-ai/dsh-session-snapshot`): highest generation per role,
 * parent first, children in ordinal order. Fails loud on an orphan child or a non-canonical name.
 */
export function scenarioFixturePaths(scenarioDir: string): ScenarioFixturePaths {
  const names = readdirSync(scenarioDir).filter(name => SESSION_FIXTURE_RE.test(name))
  const files = sessionFixtureFiles(names)
  const primary = files.find(file => file.index === 0)
  if (primary === undefined) throw new Error(`${scenarioDir}: no parent session fixture`)
  const children = files.filter(file => file.index > 0)
  for (const [position, child] of children.entries()) {
    if (child.index !== position + 1) throw new Error(`${scenarioDir}: child ordinals must be contiguous`)
  }
  return {
    primary: join(scenarioDir, primary.name),
    children: children.map(child => join(scenarioDir, child.name)),
  }
}

export function textStreamChunks(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 12, outputTokens: Math.max(1, text.length) } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

export function toolCallStreamChunks(
  callId: string,
  name: string,
  args: Record<string, unknown>,
  preludeText?: string,
): StreamChunk[] {
  const chunks: StreamChunk[] = []
  let idx = 0
  if (preludeText !== undefined && preludeText.length > 0) {
    chunks.push(
      { type: 'block-start', index: idx, blockType: 'text' },
      { type: 'text-delta', index: idx, text: preludeText },
      { type: 'block-end', index: idx, block: { type: 'text', text: preludeText } },
    )
    idx += 1
  }
  const serializedArgs = JSON.stringify(args)
  chunks.push(
    { type: 'block-start', index: idx, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: idx, id: ToolCallId(callId), name, argumentsDelta: serializedArgs },
    { type: 'block-end', index: idx, block: { type: 'tool-call', id: ToolCallId(callId), name, arguments: serializedArgs } },
    { type: 'usage', usage: { inputTokens: 16, outputTokens: 12 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  )
  return chunks
}

function makeStreamEvent(seq: number, turn: number, step: number, chunks: readonly StreamChunk[]): SessionEvent<'assistant/message'> {
  const accumulator = new AssistantStreamAccumulator()
  const assembler = new BlockAssembler()
  for (const [index, chunk] of chunks.entries()) {
    accumulator.push({ time: 1_000 + index * 5, chunk })
    assembler.push(chunk)
  }
  return {
    type: 'assistant/message',
    seq: SessionSeq(seq),
    time: 1_000 + chunks.length * 5,
    data: {
      turn,
      step,
      stream: [...accumulator.snapshot()],
      message: createAssistantMessage({
        content: assembler.blocks(),
        source: { provider: 'mock', model: 'mock' },
      }),
      ...(assembler.usage === undefined ? {} : { usage: assembler.usage }),
    },
    surfaceOp: 'append',
  }
}

/** Build a valid v4 JSONL session log so `installLlmReplay` `childFiles` can replay child agents. */
export function buildReplaySessionJsonl(
  calls: readonly StreamChunk[][],
  header: { id: string; createdAt?: number; delegationDepth?: number },
): string {
  const events: SessionEvent[] = []
  let seq = 0
  const push = (type: string, data: Record<string, unknown>): void => {
    events.push({ type, seq: SessionSeq(seq++), time: 0, data } as SessionEvent)
  }
  push('turn/start', { turn: 1 })
  for (const [index, chunks] of calls.entries()) {
    const step = index + 1
    push('step/start', { turn: 1, step })
    events.push(makeStreamEvent(seq++, 1, step, chunks))
    for (const chunk of chunks) {
      if (chunk.type !== 'block-end' || chunk.block.type !== 'tool-call') continue
      push('tool/call', {
        turn: 1,
        step,
        callId: chunk.block.id,
        name: chunk.block.name,
        arguments: chunk.block.arguments,
      })
      events.push({
        type: 'tool/result',
        seq: SessionSeq(seq++),
        time: 0,
        data: {
          turn: 1,
          step,
          message: createToolResultMessage({ callId: chunk.block.id, content: [], isError: false }),
        },
        surfaceOp: 'append',
      })
    }
    push('step/end', { turn: 1, step })
  }
  push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  const headerLine = sessionFormatCatalog.encodeCurrentHeader(
    {
      version: SESSION_FORMAT_VERSION,
      id: SessionId(header.id),
      createdAt: header.createdAt ?? 1000,
      isSeeded: false,
      delegationDepth: header.delegationDepth ?? 1,
    },
    0,
  )
  const encodedEvents = (events as readonly SessionFormatEvent[]).map(ev => sessionFormatCatalog.encodeCurrentEvent(ev))
  return [JSON.stringify(headerLine), ...encodedEvents.map(ev => JSON.stringify(ev)), ''].join('\n')
}

export function serializeRawSessionLog(session: Session): string {
  const encodedEvents = (session.snapshotEvents() as readonly SessionFormatEvent[])
    .map(event => sessionFormatCatalog.encodeCurrentEvent(event))
  const header = sessionFormatCatalog.encodeCurrentHeader(
    {
      ...session.header,
      delegationDepth: session.header.delegationDepth ?? 0,
    },
    session.inheritedEventCount,
  )
  return [
    JSON.stringify(header),
    ...encodedEvents.map(record => JSON.stringify(record)),
    '',
  ].join('\n')
}

function patchSkillFilesystemWatch(entry: OverlayEntry): OverlayEntry {
  if (entry.group && Array.isArray(entry.config)) {
    return {
      ...entry,
      config: (entry.config as OverlayEntry[]).map((child: OverlayEntry) => patchSkillFilesystemWatch(child)),
    }
  }
  if (entry.name === '@deepseek-ai/dsh-skill-filesystem') {
    const baseCfg = (typeof entry.config === 'object' && entry.config !== null ? entry.config : {}) as Record<string, unknown>
    return {
      ...entry,
      config: { ...baseCfg, watch: false },
    }
  }
  return entry
}

export function parseCordisPresetDefinitions(options: {
  readonly patchTransform?: (patches: OverlayPatch[]) => OverlayPatch[]
  readonly patchYamlOverride?: string
  readonly tempPatchPath?: string
} = {}): PresetDefinition[] {
  let patches: OverlayPatch[]
  if (options.patchYamlOverride !== undefined && options.tempPatchPath !== undefined) {
    writeFileSync(options.tempPatchPath, options.patchYamlOverride, 'utf8')
    patches = loadOverlayPatches('cabinet-test', options.tempPatchPath)
  } else {
    patches = BUNDLE_PATCH_PATHS.flatMap(file => loadOverlayPatches('cabinet-test', file))
  }
  if (options.patchTransform !== undefined) {
    patches = options.patchTransform(patches)
  }
  const presets: PresetDefinition[] = []
  for (const patch of patches) {
    for (const row of patch.insert ?? []) {
      if (row.name !== '@deepseek-ai/dsh-agent-preset') continue
      const cfg = row.config as {
        readonly id?: unknown
        readonly name?: unknown
        readonly order?: unknown
        readonly description?: unknown
        readonly plugins?: OverlayEntry[]
      } | undefined
      if (cfg === undefined || typeof cfg.id !== 'string' || !Array.isArray(cfg.plugins)) continue
      presets.push({
        id: cfg.id,
        ...(typeof cfg.name === 'string' ? { name: cfg.name } : {}),
        ...(typeof cfg.order === 'number' ? { order: cfg.order } : {}),
        ...(typeof cfg.description === 'string' ? { description: cfg.description } : {}),
        plugins: cfg.plugins.map(patchSkillFilesystemWatch),
      })
    }
  }
  return presets
}

export async function createRealCabinetHarness(
  options: RealCabinetHarnessOptions = {},
): Promise<RealCabinetHarness> {
  const tmpParent = process.env.TMPDIR && process.env.TMPDIR.length > 0
    ? process.env.TMPDIR
    : join(REPO_ROOT, 'runtime', 'tmp', 'vitest')
  mkdirSync(tmpParent, { recursive: true })
  const tempRoot = realpathSync(mkdtempSync(join(tmpParent, 'cabinet-real-')))
  const dshHome = join(tempRoot, 'dsh-home')
  const agentsHome = join(tempRoot, 'agents-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const storageRoot = join(tempRoot, 'storage-json')
  const sessionsRoot = join(tempRoot, 'sessions')
  const replayRoot = join(tempRoot, 'replay')
  mkdirSync(dshHome, { recursive: true })
  mkdirSync(agentsHome, { recursive: true })
  mkdirSync(storageRoot, { recursive: true })
  if (options.seedStorageFiles !== undefined) {
    for (const [relName, content] of Object.entries(options.seedStorageFiles)) {
      writeFileSync(join(storageRoot, relName), content, 'utf8')
    }
  }
  mkdirSync(sessionsRoot, { recursive: true })
  mkdirSync(replayRoot, { recursive: true })
  if (options.seedCabinetFiles !== undefined) {
    for (const [relName, content] of Object.entries(options.seedCabinetFiles)) {
      const target = join(dataDir, relName)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content, 'utf8')
    }
  }

  const savedEnv = {
    DSH_HOME: process.env.DSH_HOME,
    DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME,
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
  }
  process.env.DSH_HOME = dshHome
  process.env.DSH_AGENTS_HOME = agentsHome
  if (options.mockLlmServer !== undefined) {
    process.env.DEEPSEEK_API_KEY = options.mockLlmServer.apiKey ?? 'mock-key'
  }

  const restoreEnv = (): void => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) Reflect.deleteProperty(process.env, k)
      else process.env[k] = v
    }
  }

  const handles: AgentHandle[] = []
  const replays: ReplayHandle[] = []
  const ctx = new Context()
  // Base URL resolves self-reference `dsh-smart-assistant/package.json` and parent `node_modules/@deepseek-ai/*`.
  ctx.baseUrl = pathToFileURL(join(BUNDLE_PKG_DIR, 'package.json')).href

  try {
    await ctx.plugin(Loader)
    ctx.loader.builtins.group = Group
    mkdirSync(deskDir, { recursive: true })
    await ctx.plugin(FsLocal, { cwd: deskDir })

    await mountAgentLoopTestDependencies(ctx, {
      tools: { mode: 'native' },
      workingDirectory: true,
      systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
    })
    await mountAgentLoopTestHarness(ctx)
    await ctx.plugin(DeepSeekAuth)

    const liveCreds = options.realProvider === true
      ? (options.liveCredentials ?? resolveDshLiveCredentials({ repoRoot: REPO_ROOT }))
      : undefined

    if (options.realProvider === true) {
      if (liveCreds !== undefined) {
        const stagedCredPath = stageIsolatedCredentials(dshHome, liveCreds)
        await ctx.plugin(LocalCredentialProvider, { path: stagedCredPath, watch: false })
        if (liveCreds.provider === 'deepseek-account') {
          await ctx.plugin(AuthorizationService)
          await ctx.plugin(DeepSeekAccount, {})
          await ctx.plugin(LlmDeepSeekAccount, {})
        }
      }
      await ctx.plugin(LlmDeepSeek, {
        ...(liveCreds?.baseURL ? { baseURL: liveCreds.baseURL } : {}),
      })
      await ctx.plugin(Retry)
    }

    if (options.mockLlmServer !== undefined) {
      await ctx.plugin(LlmDeepSeek, {
        baseURL: options.mockLlmServer.baseURL,
        streamIdleTimeoutMs: options.mockLlmServer.streamIdleTimeoutMs ?? 500,
        retryPolicy: {
          mode: 'normal',
          maxRetries: options.mockLlmServer.maxRetries ?? 2,
          backoff: {
            initialDelayMs: options.mockLlmServer.initialDelayMs ?? 10,
            maxDelayMs: options.mockLlmServer.maxDelayMs ?? 2_000,
            jitterRatio: 0,
          },
        },
      })
      await ctx.plugin(Retry)
    }

    await ctx.plugin(TokenMeter)
    await ctx.plugin(ToolFs, { applyPatch: options.toolFsApplyPatch === true })
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(WebRuntime, {})
    await ctx.plugin(UserQuestionService, {})
    await ctx.plugin(GoalService, {})
    await ctx.plugin(SubagentRuntime, {})
    await ctx.plugin(SubagentSpawnInProcess, { providerName: 'spawn' })
    await ctx.plugin(CommandRuntime)
    await ctx.plugin(ApprovalService, { policy: 'ask' })
    await ctx.plugin(LocalSubprocessRuntime)

    await ctx.plugin(Storage)
    await ctx.plugin(StorageJson, { root: storageRoot })
    await ctx.plugin(StorageDomain, { backend: 'json' })
    await ctx.plugin(JsonlSessionPersistence, { root: sessionsRoot, compression: options.compression ?? 'none' })
    if (options.baseGuards !== false) {
      await ctx.plugin(ToolCallTimeoutPolicy)
      await ctx.plugin(SessionCheckpointPolicy)
      await ctx.plugin(RepeatToolReminder, options.repeatToolThresholds === undefined ? {} : { thresholds: options.repeatToolThresholds })
    }
    await ctx.plugin(WorkspaceRegistry)

    const sessionTitles = new Map<string, string>()
    let sessionSeq = 0
    const nextSid = (): string => {
      sessionSeq += 1
      return `sess-test-${String(sessionSeq).padStart(4, '0')}`
    }
    const seededHits = options.seededSearchHits ?? []
    const sessionQueryStub = {
      searchSessions: async (req) => {
        const needle = (req?.query ?? '').trim().toLowerCase()
        const limit = req?.limit ?? 5
        const matched = seededHits
          .filter(h => h.snippet.toLowerCase().includes(needle) || (h.title ?? '').toLowerCase().includes(needle))
          .slice(0, limit)
        return {
          items: matched.map((h, i) => ({
            header: {
              id: SessionId(h.sessionId),
              version: SESSION_FORMAT_VERSION,
              createdAt: 0,
              isSeeded: false,
              agentPreset: h.agentPreset ?? 'cabinet-external',
              ...(h.cwd !== undefined ? { cwd: h.cwd } : {}),
              ...(h.origin !== undefined ? { origin: h.origin } : {}),
            },
            bestMatch: {
              sessionId: SessionId(h.sessionId),
              seq: SessionSeq(i + 1),
              type: 'user/message',
              time: 0,
              surface: 'current',
              snippet: h.snippet,
            },
            live: true,
            persisted: true,
          })),
          generation: 1,
          hasMore: false,
        }
      },
      readTitleSnapshots: async sessionIds =>
        sessionIds.map((sessionId) => {
          const hit = seededHits.find(h => h.sessionId === String(sessionId))
          return {
            sessionId,
            status: 'fulfilled' as const,
            value: {
              session: { id: sessionId, version: SESSION_FORMAT_VERSION, createdAt: 0, isSeeded: false },
              ...(hit?.title !== undefined ? { title: { title: hit.title, messageSeqs: [], source: { kind: 'user' as const }, eventSeq: SessionSeq(1), updatedAt: 0 } } : {}),
            },
          }
        }),
    } satisfies Pick<SessionQueryEngine, 'searchSessions' | 'readTitleSnapshots'>
    provideTypedSubset(ctx, 'sessionQuery', sessionQueryStub)

    const defaultProvider = options.mockLlmServer !== undefined
      ? 'deepseek-official'
      : options.realProvider === true
        ? (liveCreds?.provider ?? 'deepseek-official')
        : 'mock'
    const defaultModel = options.mockLlmServer !== undefined
      ? 'mock-model'
      : options.realProvider === true
        ? (liveCreds?.defaultModel ?? DEFAULT_DEEPSEEK_MODEL)
        : 'mock'

    const createViaController = async (req: { workspaceId?: string; cwd?: string; agentPreset?: string; title?: string }) => {
      const ws = req.workspaceId === undefined
        ? undefined
        : ctx.workspaceRegistry.list().find(w => String(w.id) === String(req.workspaceId))
      const rawCwd = req.cwd ?? ws?.path ?? deskDir
      const resolvedCwd = existsSync(rawCwd) ? realpathSync(rawCwd) : rawCwd
      const sid = SessionId(nextSid())
      const presetId = req.agentPreset ?? 'cabinet-general'
      const handle = await ctx.agents.create({
        sessionId: sid,
        meta: { cwd: resolvedCwd, agentPreset: presetId },
        agentOptions: { provider: defaultProvider, model: defaultModel },
        setup: async (agentCtx) => {
          await ctx.agentPresets.mount(agentCtx, presetId)
        },
      })
      handles.push(handle)
      if (ws !== undefined) {
        await ws.attachSession(sid).catch(() => {})
      }
      return { sessionId: sid }
    }

    const sessionControllerStub = {
      create: createViaController,
      rename: async (req) => {
        // Mirror the real ApiSessionController (BUG-613): ordinary routing refuses a subagent-owned
        // identity, so a test can never pass by renaming a specialist child through this path.
        if (ctx.agents.get(req.sessionId)?.session.header.origin === 'subagent') {
          throw new RemoteError('session/agent-busy', `session "${String(req.sessionId)}" is owned by subagent routing`, {
            reason: 'use subagent delivery for this child session',
          })
        }
        sessionTitles.set(String(req.sessionId), req.title)
        return { title: req.title, seq: SessionSeq(0) }
      },
      // Mirror the real SessionController's `SessionListValue` shape (BUG-827 reads `blank`):
      // DSH's list metadata is `blank` until the Session's first `turn/start`, and `agentPreset`
      // lives in `projections.values.agentPreset` (never as a top-level SessionSummary field).
      list: async () => ({
        items: await Promise.all([...ctx.agents.list()].map(async (a) => {
          const events = await a.session.readEvents()
          const hasTurnStart = events.some(e => a.session.isOwnSeq(e.seq) && e.type === 'turn/start')
          let resolvedPreset: string | null = a.session.header.agentPreset ?? null
          for (const e of events) {
            if (e.type === 'agent-preset/selected') {
              const nextPreset = (e.data as { readonly agentPreset?: unknown }).agentPreset
              if (typeof nextPreset === 'string') resolvedPreset = nextPreset
            }
          }
          const asOfSeq = events.at(-1)?.seq ?? -1
          return {
            sessionId: a.id,
            blank: !hasTurnStart,
            ...(a.session.header.cwd !== undefined ? { cwd: a.session.header.cwd } : {}),
            updatedAt: a.session.header.createdAt,
            agentAvailable: true,
            running: false,
            ...(a.session.header.origin !== undefined ? { origin: a.session.header.origin } : {}),
            projections: {
              kind: 'sequenced' as const,
              asOfSeq,
              values: { agentPreset: resolvedPreset },
            },
          }
        })),
      }),
      resolveAgent: async (sessionId) => {
        const existing = ctx.agents.get(sessionId)
        if (existing !== undefined) return { agent: existing }
        // Round-2 BUG-727: mirror the real session-controller's cold resume so tests can exercise
        // code paths that resolve a persisted (not-yet-live) session.
        try {
          const handle = await ctx.agents.resume({
            resumeSessionId: sessionId,
            agentOptions: { provider: defaultProvider, model: defaultModel },
          })
          handles.push(handle)
          return { agent: handle.agent }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return { error: new RemoteError('session/not-found', message, { sessionId }) }
        }
      },
    } satisfies Pick<SessionController, 'create' | 'rename' | 'list' | 'resolveAgent'>
    provideTypedSubset(ctx, 'sessionController', sessionControllerStub)

    await ctx.plugin(ScheduleService, {})
    await ctx.plugin(TimeContext, { timeZone: 'UTC', refreshIntervalMs: 600_000 })
    await ctx.plugin(AgentPresets, { default: 'cabinet-general' })

    const presets = parseCordisPresetDefinitions({
      ...(options.patchTransform === undefined ? {} : { patchTransform: options.patchTransform }),
      ...(options.patchYamlOverride === undefined ? {} : { patchYamlOverride: options.patchYamlOverride }),
      tempPatchPath: join(tempRoot, 'override.patch.yml'),
    })
    for (const preset of presets) {
      await ctx.agentPresets.register(preset)
    }

    await ctx.plugin(ToolSkill, {})
    const hostFiber = await ctx.plugin(cabinetHost, {
      dataDir,
      deskDir,
      ...(options.diagnosticsCommand === true ? { diagnosticsCommand: true } : {}),
      ...(options.ssrfLookup === undefined ? {} : { ssrfLookup: options.ssrfLookup }),
      ...(options.circuitBreaker === undefined ? {} : { circuitBreaker: options.circuitBreaker }),
      ...(options.toolTimeouts === undefined ? {} : { toolTimeouts: options.toolTimeouts }),
    })

    const host = ctx.get('cabinetHost') as CabinetHostService
    let roster: CabinetRosterService | undefined
    let rosterFiber: PluginFiber | undefined
    if (options.mountRoster !== false) {
      rosterFiber = await ctx.plugin(cabinetRoster)
      roster = ctx.get('cabinetRoster')
      if (roster === undefined) throw new Error('cabinetRoster service missing after mount')
      if (options.reconcileRoster === true || options.removeDeskMarker === true) {
        await roster.reconcileSeats()
      }
    }

    if (options.removeDeskMarker === true) {
      const marker = join(host.deskDir, '.cabinet-desk')
      if (existsSync(marker)) unlinkSync(marker)
    }
    if (options.decoyDeskAgentsMd !== undefined) {
      writeFileSync(join(host.deskDir, 'AGENTS.md'), options.decoyDeskAgentsMd, 'utf8')
    }
    if (options.decoyCustomSkill !== undefined) {
      const skillDir = join(dshHome, 'cabinet', 'skills', options.decoyCustomSkill.name)
      mkdirSync(skillDir, { recursive: true })
      writeFileSync(
        join(skillDir, 'SKILL.md'),
        `---\nname: ${options.decoyCustomSkill.name}\ndescription: ${options.decoyCustomSkill.description}\n---\n\n${options.decoyCustomSkill.body}\n`,
        'utf8',
      )
    }
    if (options.confidentialSeed !== undefined) {
      const target = resolve(host.confidentialDir, options.confidentialSeed.relPath)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, options.confidentialSeed.content, 'utf8')
    }

    let replayRunIdx = 0
    return {
      ctx,
      tempRoot,
      dshHome,
      sessionsRoot,
      dataDir: host.dataDir,
      deskDir: host.deskDir,
      host,
      hostFiber,
      roster,
      rosterFiber,
      async createAgent(params) {
        const sid = SessionId(params.sessionId)
        const targetCwd = params.cwd ?? host.deskDir
        const resolvedCwd = existsSync(targetCwd) ? realpathSync(targetCwd) : targetCwd
        const presetId = params.presetId ?? 'cabinet-general'
        if (params.seatId !== undefined) {
          host.bindSeatSession(params.seatId, String(sid), resolvedCwd)
        }
        const handle = await ctx.agents.create({
          sessionId: sid,
          meta: {
            cwd: resolvedCwd,
            agentPreset: presetId,
            ...(params.meta ?? {}),
          },
          agentOptions: {
            provider: params.provider ?? defaultProvider,
            model: params.model ?? defaultModel,
          },
          setup: async (agentCtx) => {
            await ctx.agentPresets.mount(agentCtx, presetId)
          },
        })
        handles.push(handle)
        return handle.agent
      },
      installReplay({ entries, childEntries = [], providers }) {
        replayRunIdx += 1
        const runDir = join(replayRoot, `run-${replayRunIdx}`)
        mkdirSync(runDir, { recursive: true })
        const overrideFile = join(runDir, 'primary.override.json')
        writeFileSync(overrideFile, JSON.stringify(entries), 'utf8')
        const childFiles = childEntries.map((calls, idx) => {
          const childPath = join(runDir, `child-${idx + 1}.jsonl`)
          writeFileSync(
            childPath,
            buildReplaySessionJsonl(calls, {
              id: `replay-child-${replayRunIdx}-${idx + 1}`,
              createdAt: 1_000 + idx,
              delegationDepth: 1,
            }),
            'utf8',
          )
          return childPath
        })
        const handle = installLlmReplay(ctx, {
          file: overrideFile,
          overrideFile,
          childFiles,
          providers: providers ?? DEFAULT_REPLAY_PROVIDERS,
        })
        replays.push(handle)
        return handle
      },
      installScenarioReplay(scenarioDir) {
        const paths = scenarioFixturePaths(scenarioDir)
        const handle = installLlmReplay(ctx, {
          file: paths.primary,
          childFiles: [...paths.children],
          providers: DEFAULT_REPLAY_PROVIDERS,
        })
        replays.push(handle)
        return handle
      },
      async readPersistedSessionJsonl(sessionId) {
        const handle = await ctx.sessionPersistence.open(SessionId(sessionId), 'read')
        try {
          const { events } = await handle.read()
          return [
            JSON.stringify(sessionFormatCatalog.encodeCurrentHeader(
              { ...handle.header, delegationDepth: handle.header.delegationDepth ?? 0 },
              handle.inheritedEventCount,
            )),
            // Upstream `handle.read()` yields `SessionEvent[]` while `encodeCurrentEvent` expects `SessionFormatEvent`
            // (upstream's own `developer-history.spec.ts` narrows identically).
            ...events.map(event => JSON.stringify(sessionFormatCatalog.encodeCurrentEvent(event as SessionFormatEvent))),
            '',
          ].join('\n')
        } finally {
          await handle.close()
        }
      },
      async dispose() {
        for (const r of replays.splice(0)) {
          try { r.dispose() } catch { /* ignore */ }
        }
        for (const h of handles.splice(0)) {
          await h.dispose().catch(() => {})
        }
        await ctx.fiber.dispose().catch(() => {})
        restoreEnv()
        if (options.keepTempDir !== true) {
          rmSync(tempRoot, { recursive: true, force: true })
        }
      },
    }
  } catch (err) {
    await ctx.fiber.dispose().catch(() => {})
    restoreEnv()
    rmSync(tempRoot, { recursive: true, force: true })
    throw err
  }
}

/** Seed a Matter fixture directly into `shared/matters.json` and refresh `host`'s read projection. */
export function seedTestMatter(host: CabinetHostService, matter: MatterRecord): MatterRecord {
  const disk = loadMatters(host.dataDir)
  if (disk.kind !== 'ok' && disk.kind !== 'absent') {
    throw new Error(`seedTestMatter: matters.json is ${disk.kind}`)
  }
  const base = disk.kind === 'ok' ? disk.value : host.getMatters()
  saveMatters(host.dataDir, upsertMatter(base, matter))
  host.reloadMattersAndBindings()
  return matter
}
