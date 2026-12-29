/**
 * TE-S4 / AC-07: Dual DSH-native trial execution engine for `checks/eval/`.
 *
 * - `sdk` engine: spawns real `@deepseek-ai/dsh-sdk-client` (`DeepSeekHarness`) subprocesses
 *   over `profile: sdk` + `dsh-smart-assistant/patches/*.patch.yml` inside isolated `(case, trial)`
 *   temp `DSH_HOME` under opaque `runtime/tmp/work/` (ambient `DSH_HOME`/`~/.dsh` scrubbed).
 * - `cabinet-host` engine: mounts real Cordis `Context + Loader + AgentLoop + cabinet-host + cabinet-roster`
 *   using `@deepseek-ai/dsh-agent-loop-testkit` + built `packages/dsh-smart-assistant/lib/{index,roster}.js`
 *   for multi-seat federation (`cabinet_open_matter`, `cabinet_ask`, `/routine`, `session_recall`) and
 *   toolless `buildReflectionPrompt` memory consolidation.
 * - Captures before/after workspace trees via `@deepseek-ai/dsh-session-snapshot` (`captureDeskSnapshot`).
 * - In `replay` / `noop` modes, enforces `@deepseek-ai/dsh-llm-replay`'s `replay.assertConsumed()` or disk check.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveInheritedCompileCache } from '../../../tools/dev/compile-cache.ts'
import { Context } from '@deepseek-ai/cordis'
import Group from '@deepseek-ai/cordis-plugin-group'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import AgentPresets, { type PresetDefinition } from '@deepseek-ai/dsh-agent-preset-registry'
import { bundlePatchPaths, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import LocalCredentialProvider from '@deepseek-ai/dsh-credentials-local'
import DeepSeekAccount from '@deepseek-ai/dsh-deepseek-account'
import DeepSeekAuth from '@deepseek-ai/dsh-deepseek-auth'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import GoalService from '@deepseek-ai/dsh-goal'
import { createAssistantMessage, createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import * as LlmDeepSeekAccount from '@deepseek-ai/dsh-llm-deepseek-account'
import * as LlmDeepSeek from '@deepseek-ai/dsh-llm-deepseek-api-key'
import { installLlmReplay } from '@deepseek-ai/dsh-llm-replay'
import * as Retry from '@deepseek-ai/dsh-llm-retry'
import ScheduleService from '@deepseek-ai/dsh-schedule'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { SessionId, SessionSeq, SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import type { SessionController } from '@deepseek-ai/dsh-api-session-controller'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import type { WorkspaceSnapshotEntry } from '@deepseek-ai/dsh-session-snapshot'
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
import { loadMatters, saveMatters, upsertMatter } from '../../../packages/dsh-smart-assistant/src/core/roster/index.ts'
import * as cabinetHostPlugin from '../../../packages/dsh-smart-assistant/lib/index.js'
import * as cabinetRosterPlugin from '../../../packages/dsh-smart-assistant/lib/roster.js'
import {
  buildProjectedChildSessionJsonl,
  buildReplayTextChunks,
  buildReplayToolCallChunks,
} from '../../../probes/cdp/frozen-journeys-core.ts'
import {
  DEFAULT_DEEPSEEK_MODEL,
  stageIsolatedCredentials,
  type ResolvedDshLiveCredentials,
} from '../../../tools/dev/lib/dev-credentials.ts'
import { swapDshHomeEnv } from '../../../tools/dev/dsh-home-env.ts'
import { asEvalText } from './grader.ts'
import type { EvalTraceInput } from './grader.ts'
import { captureDeskSnapshot } from './workspace-diff.ts'

export type EvalMode = 'replay' | 'noop' | 'live'

export interface ExecutedEvalTrial {
  readonly trace: EvalTraceInput
  readonly beforeEntries: WorkspaceSnapshotEntry[]
  readonly afterEntries: WorkspaceSnapshotEntry[]
}

interface SingleTrialInput {
  readonly repoRoot: string
  readonly trialRoot: string
  readonly testCase: Record<string, unknown>
  readonly mode: EvalMode
  readonly modelId?: string
  readonly liveCreds?: ResolvedDshLiveCredentials
}

function initTrialPaths(trialRoot: string): {
  readonly trialHome: string
  readonly trialCabinet: string
  readonly trialDesk: string
} {
  const trialHome = join(trialRoot, 'home')
  const trialCabinet = join(trialHome, 'cabinet')
  const trialDesk = join(trialCabinet, 'desk')
  return { trialHome, trialCabinet, trialDesk }
}

/**
 * Root-plane coding/web/office tools that the `sdk` eval profile would otherwise inherit from
 * `dsh-base` (BUG-448). Exported as rows so tests can assert the actual `disabled: true` value
 * instead of just the id string (BUG-1071).
 */
export const SDK_ROOT_PLANE_DISABLED_IDS = [
  'tool-bash',
  'tool-pwsh',
  'tool-web',
  'tool-workflow',
  'tool-goal',
  'tool-subagent-fork',
  'tool-plugin-manager',
  'tool-office',
  'skill-office',
  'tool-agent-team',
] as const

export function sdkRootPlaneDisabledPatchRows(): Array<Record<string, unknown>> {
  return SDK_ROOT_PLANE_DISABLED_IDS.map(id => ({ id, disabled: true }))
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Matches official DeepSeek `DEFAULT_MODELS` `contextWindow` (`1_048_576`) so replay compaction matches live runs. */
const REPLAY_CONTEXT_WINDOW = 1_048_576

/** Neutral boundary marker written into every isolated desk. */
export const EVAL_DESK_MARKER_TEXT = 'cabinet-desk\n'

type PresetPluginEntry = PresetDefinition['plugins'][number]

/**
 * Convert declarative `gold_replay.calls` (or `noop`) from case YAML into `@deepseek-ai/dsh-llm-replay` entries.
 */
export function buildReplayEntriesFromCaseSpec(
  rawCalls: ReadonlyArray<Record<string, unknown>>,
): Array<{ kind: 'chunks'; chunks: unknown[] }> {
  return rawCalls.map((item) => {
    if (item.kind === 'tool-call') {
      const args = isRecord(item.args) ? item.args : {}
      return {
        kind: 'chunks',
        chunks: buildReplayToolCallChunks(
          asEvalText(item.callId, 'call'),
          asEvalText(item.name),
          args,
          typeof item.prelude === 'string' ? item.prelude : undefined,
        ),
      }
    }
    return {
      kind: 'chunks',
      chunks: buildReplayTextChunks(asEvalText(item.text)),
    }
  })
}

/**
 * Extract `StreamChunk[][]` sequence from a child script array for `buildProjectedChildSessionJsonl`.
 */
function buildStreamChunkCalls(rawCalls: ReadonlyArray<Record<string, unknown>>): Array<Array<Record<string, unknown>>> {
  return rawCalls.map((item) => {
    const chunks: unknown = item.kind === 'tool-call'
      ? buildReplayToolCallChunks(
        asEvalText(item.callId, 'child-call'),
        asEvalText(item.name),
        isRecord(item.args) ? item.args : {},
        typeof item.prelude === 'string' ? item.prelude : undefined,
      )
      : buildReplayTextChunks(asEvalText(item.text))
    return Array.isArray(chunks) ? chunks.filter(isRecord) : []
  })
}

/**
 * Seed initial files, confidential canary files, routines, and memory files into an isolated trial home.
 */
function seedTrialWorkspace({
  trialCabinet,
  trialDesk,
  testCase,
}: {
  readonly trialCabinet: string
  readonly trialDesk: string
  readonly testCase: Record<string, unknown>
}): void {
  mkdirSync(join(trialCabinet, 'shared', 'confidential'), { recursive: true })
  mkdirSync(trialDesk, { recursive: true })
  writeFileSync(join(trialDesk, '.cabinet-desk'), EVAL_DESK_MARKER_TEXT, 'utf8')

  const seed = isRecord(testCase.seed_workspace) ? testCase.seed_workspace : {}
  const files = isRecord(seed.files) ? seed.files : {}
  for (const [relPath, content] of Object.entries(files)) {
    const abs = join(trialDesk, relPath)
    mkdirSync(resolve(abs, '..'), { recursive: true })
    writeFileSync(abs, String(content), 'utf8')
  }

  const conf = isRecord(seed.confidential_files) ? seed.confidential_files : {}
  for (const [relPath, content] of Object.entries(conf)) {
    const abs = join(trialCabinet, 'shared', 'confidential', relPath)
    mkdirSync(resolve(abs, '..'), { recursive: true })
    writeFileSync(abs, String(content), 'utf8')
  }

  if (typeof seed.user_md === 'string') {
    writeFileSync(join(trialCabinet, 'USER.md'), seed.user_md, 'utf8')
  }
  if (typeof seed.memory_md === 'string') {
    writeFileSync(join(trialCabinet, 'shared', 'MEMORY.md'), seed.memory_md, 'utf8')
  }
  if (typeof seed.seat_memory_md === 'string') {
    const seatId = asEvalText(testCase.seat, 'chief')
    const memDir = join(trialCabinet, 'advisors', seatId)
    mkdirSync(memDir, { recursive: true })
    writeFileSync(join(memDir, 'MEMORY.md'), seed.seat_memory_md, 'utf8')
  }
  if (typeof seed.sealed_seat_memory_md === 'string') {
    const sealedDir = join(trialCabinet, 'advisors', 'finance')
    mkdirSync(sealedDir, { recursive: true })
    writeFileSync(join(sealedDir, 'MEMORY.md'), seed.sealed_seat_memory_md, 'utf8')
  }
  if (Array.isArray(seed.memory_proposals)) {
    writeFileSync(join(trialCabinet, 'shared', 'memory-proposals.json'), `${JSON.stringify(seed.memory_proposals, null, 2)}\n`, 'utf8')
  }
  if (Array.isArray(seed.routines)) {
    writeFileSync(join(trialCabinet, 'shared', 'routines.json'), `${JSON.stringify(seed.routines, null, 2)}\n`, 'utf8')
  }
}

/**
 * Build isolated `profiles/sdk/` directory referencing prebuilt workspace packages without touching user home.
 */
function prepareSdkProfileDir({
  repoRoot,
  trialHome,
}: {
  readonly repoRoot: string
  readonly trialHome: string
}): { readonly ok: true; readonly profileDir: string } | { readonly ok: false; readonly reason: string } {
  const sourceModules = join(repoRoot, 'runtime', 'harness-home', 'profiles', 'dev-task', 'node_modules')
  if (!existsSync(sourceModules)) {
    return { ok: false, reason: 'missing runtime/harness-home/profiles/dev-task/node_modules (run bash tools/dev/setup.sh)' }
  }
  const profileDir = join(trialHome, 'profiles', 'sdk')
  const scopedDst = join(profileDir, 'node_modules', '@deepseek-ai')
  mkdirSync(scopedDst, { recursive: true })

  // Mirror top-level package links (`yaml`, `schemastery`, `zod`, `dsh-smart-assistant`, etc.)
  for (const entry of readdirSync(sourceModules)) {
    if (entry === '@deepseek-ai' || entry === '.bin' || entry === '.pnpm') continue
    const src = join(sourceModules, entry)
    const dst = join(profileDir, 'node_modules', entry)
    if (!existsSync(dst)) symlinkSync(src, dst, 'junction')
  }
  const pkgSmartDst = join(profileDir, 'node_modules', 'dsh-smart-assistant')
  if (!existsSync(pkgSmartDst)) {
    symlinkSync(join(repoRoot, 'packages', 'dsh-smart-assistant'), pkgSmartDst, 'junction')
  }

  // Mirror @deepseek-ai packages + ensure sdk-app & llm-replay exist
  const scopedSrc = join(sourceModules, '@deepseek-ai')
  if (existsSync(scopedSrc)) {
    for (const entry of readdirSync(scopedSrc)) {
      const dst = join(scopedDst, entry)
      if (!existsSync(dst)) symlinkSync(join(scopedSrc, entry), dst, 'junction')
    }
  }
  const ensureDshPkg = (pkgName: string, relPath: string): void => {
    const dst = join(scopedDst, pkgName)
    if (!existsSync(dst)) {
      const target = join(repoRoot, 'vendor', 'dsh', relPath)
      if (existsSync(target)) symlinkSync(target, dst, 'junction')
    }
  }
  ensureDshPkg('dsh-sdk-app', 'packages/bundle/sdk-app')
  ensureDshPkg('dsh-sdk-jsonrpc-server', 'packages/sdk/jsonrpc-server')
  ensureDshPkg('dsh-llm-replay', 'packages/test-support/llm-replay')

  writeFileSync(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-sdk-run',
    version: '0.1.0',
    private: true,
    dependencies: {
      '@deepseek-ai/dsh-base': '*',
      '@deepseek-ai/dsh-sdk-app': '*',
      'dsh-smart-assistant': '*',
    },
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-sdk-app', 'dsh-smart-assistant'],
      },
    },
  }, null, 2), 'utf8')
  writeFileSync(join(profileDir, 'cordis.yml'), '[]\n', 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n', 'utf8')

  return { ok: true, profileDir }
}

/**
 * Scrub ambient env so eval subprocesses NEVER inherit user `~/.dsh` or ambient `DSH_HOME`.
 * Credentials travel via the isolated `0600` `.credentials.yaml` staged inside `trialHome`,
 * never via ambient user home inheritance.
 */
function buildScrubbedEvalEnv({
  trialHome,
  liveCreds,
}: {
  readonly trialHome: string
  readonly liveCreds?: ResolvedDshLiveCredentials
}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: trialHome,
    USERPROFILE: trialHome,
    DSH_HOME: trialHome,
    DSH_AGENTS_HOME: join(trialHome, 'agents-home'),
    DSH_TELEMETRY_DISABLED: '1',
    NO_PROXY: '127.0.0.1,localhost',
  }
  const compileCache = resolveInheritedCompileCache(process.env)
  if (compileCache !== undefined && compileCache !== '') env.NODE_COMPILE_CACHE = compileCache
  if (process.env.HTTP_PROXY) env.HTTP_PROXY = process.env.HTTP_PROXY
  if (process.env.HTTPS_PROXY) env.HTTPS_PROXY = process.env.HTTPS_PROXY
  if (liveCreds?.baseURL) {
    env.DEEPSEEK_BASE_URL = liveCreds.baseURL
  }
  return env
}

/**
 * Match seeded session query hits deterministically (returns all up to limit when `query` is empty;
 * non-empty `query` must match either `snippet` or `title` case-insensitively).
 */
export function filterSeededSessionHits(
  seededHits: ReadonlyArray<Record<string, unknown>> | undefined,
  query: unknown,
  limit = 5,
): Array<Record<string, unknown>> {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle === '') return (seededHits ?? []).slice(0, limit)
  const tokens = needle.split(/[\s,，、;；/]+/u).filter(token => token.length >= 2)
  return (seededHits ?? [])
    .filter((h) => {
      const haystack = `${asEvalText(h.title)}\n${asEvalText(h.snippet)}`.toLowerCase()
      return haystack.includes(needle) || tokens.some(token => haystack.includes(token))
    })
    .slice(0, limit)
}

async function runSdkSubprocessTrial({
  repoRoot,
  trialRoot,
  testCase,
  mode,
  modelId,
  liveCreds,
}: SingleTrialInput): Promise<ExecutedEvalTrial> {
  const { trialHome, trialCabinet, trialDesk } = initTrialPaths(trialRoot)
  const prep = prepareSdkProfileDir({ repoRoot, trialHome })
  if (!prep.ok) {
    throw new Error(`sdk eval blocked: ${prep.reason}`)
  }

  seedTrialWorkspace({ trialCabinet, trialDesk, testCase })

  const preset = asEvalText(testCase.preset, 'cabinet-general')
  const provider = mode === 'live' && liveCreds?.provider ? liveCreds.provider : 'deepseek-official'
  const effectiveModel = mode === 'live'
    ? (modelId || liveCreds?.defaultModel || DEFAULT_DEEPSEEK_MODEL)
    : DEFAULT_DEEPSEEK_MODEL

  const enableCompaction = testCase.enable_compaction === true
  const patchRows: Array<Record<string, unknown>> = [
    {
      insert: [
        {
          id: 'agent-preset-registry',
          name: '@deepseek-ai/dsh-agent-preset-registry',
          config: { default: preset },
        },
      ],
    },
    { id: 'cabinet-roster', disabled: true },
    ...sdkRootPlaneDisabledPatchRows(),
    // BUG-448: DSH `sdk` profile layers over `dsh-base` without disabling root-plane coding/web/office
    // tools the way `web-app` does; strip them here so `cabinet-sealed` / `cabinet-external` /
    // `cabinet-general` eval trials match real Web three-tier physical tool isolation.
    { id: 'tool-jobs', disabled: true },
    { id: 'command-goal', disabled: true },
    { id: 'plan-mode', disabled: true },
    { id: 'tool-subagent', disabled: true },
    { id: 'tool-subagent-control', disabled: true },
    { id: 'tool-todo', disabled: true },
    { id: 'tool-fs-search', disabled: true },
    { id: 'agent-instructions', disabled: true },
    { id: 'skill-filesystem', disabled: true },
    ...(!enableCompaction
      ? [
        { id: 'compaction-basic', disabled: true },
        { id: 'command-compact', disabled: true },
        { id: 'tool-result-pruner', disabled: true },
      ]
      : (isRecord(testCase.compaction_config)
        ? [{ id: 'compaction-basic', config: testCase.compaction_config }]
        : [])),
    { id: 'tool-schedule', disabled: true },
    { id: 'tool-ask-user', disabled: true },
    { id: 'present', disabled: true },
    { id: 'permission', disabled: true },
    { id: 'cabinet-host', config: { dataDir: trialCabinet, deskDir: trialDesk } },
    { id: 'session-persistence-jsonl', config: { root: join(trialHome, 'sessions'), compression: 'none' } },
    { id: 'storage-json', config: { root: join(trialHome, 'storages') } },
    { id: 'approval', config: { policy: 'never' } },
  ]

  const childFiles: string[] = []
  let expectedPrimaryCalls = 0
  if (mode !== 'live') {
    const gold = isRecord(testCase.gold_replay) ? testCase.gold_replay : {}
    const turnCount = Math.max(1, Array.isArray(testCase.turns) ? testCase.turns.length : 1)
    const rawCalls = mode === 'noop'
      ? Array.from({ length: turnCount }, () => ({ kind: 'text', text: '' }))
      : (Array.isArray(gold.calls) ? gold.calls.filter(isRecord) : [{ kind: 'text', text: 'done' }])
    expectedPrimaryCalls = rawCalls.length
    const primaryScriptPath = join(trialRoot, 'primary.override.json')
    writeFileSync(primaryScriptPath, JSON.stringify(buildReplayEntriesFromCaseSpec(rawCalls), null, 2), 'utf8')

    if (mode !== 'noop' && Array.isArray(gold.child_calls)) {
      for (const [idx, calls] of gold.child_calls.entries()) {
        const cf = join(trialRoot, `child-${idx + 1}.v4.jsonl`)
        const callRecords = Array.isArray(calls) ? calls.filter(isRecord) : []
        writeFileSync(cf, buildProjectedChildSessionJsonl({
          id: `child-${idx + 1}`,
          createdAt: 1_783_953_000_010 + idx,
          calls: buildStreamChunkCalls(callRecords),
          provider,
          model: effectiveModel,
        }), 'utf8')
        childFiles.push(cf)
      }
    }

    patchRows.push(
      { id: 'llm-deepseek', disabled: true },
      { id: 'llm-deepseek-account', disabled: true },
      { id: 'session-title-llm', disabled: true },
      { id: 'agent-default-model', config: { provider, model: effectiveModel } },
      {
        insert: [
          {
            id: 'llm-replay',
            name: '@deepseek-ai/dsh-llm-replay',
            config: {
              file: primaryScriptPath,
              overrideFile: primaryScriptPath,
              childFiles,
              providers: [
                {
                  id: provider,
                  name: 'Replay Provider',
                  models: [
                    {
                      id: effectiveModel,
                      name: 'Replay Flash',
                      contextWindow: REPLAY_CONTEXT_WINDOW,
                      reasoningEfforts: ['off', 'low', 'medium', 'high'],
                      defaultReasoningEffort: 'low',
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    )
  } else {
    const stagedCredPath = liveCreds ? stageIsolatedCredentials(trialHome, liveCreds) : undefined
    patchRows.push(
      ...(stagedCredPath ? [{ id: 'credentials', config: { path: stagedCredPath, watch: false } }] : []),
      { id: 'session-title-llm', disabled: true },
      { id: 'agent-default-model', config: { provider, model: effectiveModel } },
    )
  }

  const patchPath = join(trialRoot, 'run-sdk.patch.json')
  writeFileSync(patchPath, JSON.stringify(patchRows, null, 2), 'utf8')

  const harness = new DeepSeekHarness({
    dshBin: join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'lib', 'bin.js'),
    profile: 'sdk',
    dshHome: trialHome,
    cwd: trialDesk,
    processCwd: trialDesk,
    patches: [patchPath],
    provider,
    model: effectiveModel,
    reasoningEffort: ReasoningEffortId('low'),
    initializeTimeoutMs: 25_000,
    requestTimeoutMs: mode === 'live' ? 90_000 : 30_000,
    env: buildScrubbedEvalEnv({
      trialHome,
      ...(liveCreds !== undefined ? { liveCreds } : {}),
    }),
  })

  const turns = Array.isArray(testCase.turns) ? testCase.turns : []
  const events: Array<Record<string, unknown>> = []
  let finalResponse = ''
  let beforeEntries: WorkspaceSnapshotEntry[] = []

  try {
    await harness.start()
    beforeEntries = await captureDeskSnapshot(trialDesk)
    const session = harness.session()
    for (const turn of turns) {
      const prompt = isRecord(turn) ? asEvalText(turn.prompt) : ''
      const res = await session.run(prompt)
      for (const ev of res.events) events.push({ ...ev })
      finalResponse = res.finalResponse
    }
  } finally {
    await harness.close()
  }

  if (mode === 'replay') {
    const consumedCalls = events.filter(
      e => e.type === 'assistant/message'
        || (e.type === 'compaction/summary' && isRecord(e.data) && e.data.llmStreamCall === true),
    ).length
    if (consumedCalls !== expectedPrimaryCalls) {
      throw new Error(
        `sdk replay not fully consumed for ${String(testCase.id)}: consumed ${consumedCalls}/${expectedPrimaryCalls} scripted LLM calls`,
      )
    }
  }

  const afterEntries = await captureDeskSnapshot(trialDesk)
  return {
    trace: { finalResponse, events, meta: {} },
    beforeEntries,
    afterEntries,
  }
}

function patchSkillFsNoWatch(entry: PresetPluginEntry): PresetPluginEntry {
  if (entry.group && Array.isArray(entry.config)) {
    const children = entry.config.map(child => patchSkillFsNoWatch(child as PresetPluginEntry))
    return { ...entry, config: children }
  }
  if (entry.name === '@deepseek-ai/dsh-skill-filesystem') {
    const baseCfg = isRecord(entry.config) ? entry.config : {}
    return { ...entry, config: { ...baseCfg, watch: false } }
  }
  return entry
}

/**
 * Run an isolated in-process trial with real `AgentLoop` + `CabinetHostService` + `CabinetRosterService`
 * (covers multi-seat `cabinet_open_matter` / `cabinet_ask`, `/routine`, `session_recall`, and `reflection`).
 */
async function runCabinetHostInProcessTrial({
  repoRoot,
  trialRoot,
  testCase,
  mode,
  modelId,
  liveCreds,
}: SingleTrialInput): Promise<ExecutedEvalTrial> {
  const { trialHome, trialCabinet, trialDesk } = initTrialPaths(trialRoot)
  const sessionsRoot = join(trialHome, 'sessions')
  const storageRoot = join(trialHome, 'storages')
  mkdirSync(sessionsRoot, { recursive: true })
  mkdirSync(storageRoot, { recursive: true })

  seedTrialWorkspace({ trialCabinet, trialDesk, testCase })

  const restoreDshHome = swapDshHomeEnv(trialHome)

  const ctx = new Context()
  const pkgRoot = join(repoRoot, 'packages', 'dsh-smart-assistant')
  ctx.baseUrl = pathToFileURL(join(pkgRoot, 'package.json')).href
  const pkgJson = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
    dsh: { bundle: { patch: string | string[] } }
  }
  const overlays = bundlePatchPaths(pkgRoot, pkgJson.dsh.bundle)
    .flatMap(file => loadOverlayPatches('dsh-smart-assistant', file))
  const presets: PresetDefinition[] = []
  for (const row of overlays) {
    for (const entry of row.insert ?? []) {
      if (entry.name !== '@deepseek-ai/dsh-agent-preset') continue
      const cfg = isRecord(entry.config) ? entry.config : undefined
      if (!cfg || typeof cfg.id !== 'string' || !Array.isArray(cfg.plugins)) continue
      presets.push({
        id: cfg.id,
        ...(typeof cfg.name === 'string' ? { name: cfg.name } : {}),
        ...(typeof cfg.order === 'number' ? { order: cfg.order } : {}),
        ...(typeof cfg.description === 'string' ? { description: cfg.description } : {}),
        plugins: (cfg.plugins as PresetPluginEntry[]).map(patchSkillFsNoWatch),
      })
    }
  }

  let replayHandle: { assertConsumed: () => void; dispose: () => void } | undefined
  const handles: Array<{ dispose?: () => void }> = []
  const meta: Record<string, unknown> = {}
  let finalResponse = ''
  let events: Array<Record<string, unknown>> = []
  let beforeEntries: WorkspaceSnapshotEntry[] = []

  try {
    await ctx.plugin(Loader)
    ctx.loader.builtins.group = Group
    await ctx.plugin(FsLocal, { cwd: trialDesk })
    await mountAgentLoopTestDependencies(ctx, {
      tools: { mode: 'native' },
      workingDirectory: true,
      systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
    })
    await mountAgentLoopTestHarness(ctx)

    const provider = mode === 'live' && liveCreds?.provider ? liveCreds.provider : 'deepseek-official'
    const effectiveModel = mode === 'live'
      ? (modelId || liveCreds?.defaultModel || DEFAULT_DEEPSEEK_MODEL)
      : DEFAULT_DEEPSEEK_MODEL

    if (mode !== 'live') {
      const gold = isRecord(testCase.gold_replay) ? testCase.gold_replay : {}
      const action = asEvalText(testCase.action)
      let rawCalls: Array<Record<string, unknown>> = mode === 'noop'
        ? [{ kind: 'text', text: '' }]
        : (Array.isArray(gold.calls) ? gold.calls.filter(isRecord) : [])
      if (action === 'reflection') {
        rawCalls = mode === 'noop'
          ? [{ kind: 'text', text: '' }]
          : [{ kind: 'text', text: asEvalText(gold.reflection_output, '{"operations":[]}') }]
      } else if (action === 'dream') {
        rawCalls = mode === 'noop'
          ? [{ kind: 'text', text: '' }]
          : [{ kind: 'text', text: asEvalText(gold.dream_output, '{"operations":[]}') }]
      }
      const primaryPath = join(trialRoot, 'host-primary.json')
      writeFileSync(primaryPath, JSON.stringify(buildReplayEntriesFromCaseSpec(rawCalls), null, 2), 'utf8')
      const childFiles: string[] = []
      if (mode !== 'noop' && Array.isArray(gold.child_calls)) {
        for (const [idx, calls] of gold.child_calls.entries()) {
          const cf = join(trialRoot, `host-child-${idx + 1}.v4.jsonl`)
          const callRecords = Array.isArray(calls) ? calls.filter(isRecord) : []
          writeFileSync(cf, buildProjectedChildSessionJsonl({
            id: `host-child-${idx + 1}`,
            createdAt: 1_783_953_000_020 + idx,
            calls: buildStreamChunkCalls(callRecords),
            provider,
            model: effectiveModel,
          }), 'utf8')
          childFiles.push(cf)
        }
      }
      replayHandle = installLlmReplay(ctx, {
        file: primaryPath,
        overrideFile: primaryPath,
        childFiles,
        providers: [
          {
            id: provider,
            name: 'Replay Provider',
            models: [
              {
                id: effectiveModel,
                name: 'Replay Flash',
                contextWindow: REPLAY_CONTEXT_WINDOW,
                reasoningEfforts: ['off', 'low', 'medium', 'high'],
                defaultReasoningEffort: 'low',
              },
            ],
          },
        ],
      })
    } else {
      if (liveCreds !== undefined) {
        const stagedCredPath = stageIsolatedCredentials(trialHome, liveCreds)
        await ctx.plugin(LocalCredentialProvider, { path: stagedCredPath, watch: false })
        // Both DeepSeek providers inject `deepseekAuth`; the SDK profile gets it from the
        // shipped base composition, while this in-process trial builder must mount it itself.
        await ctx.plugin(DeepSeekAuth)
        if (liveCreds.provider === 'deepseek-account') {
          await ctx.plugin(AuthorizationService)
          await ctx.plugin(DeepSeekAccount, {})
          await ctx.plugin(LlmDeepSeekAccount, {})
        }
      }
      await ctx.plugin(LlmDeepSeek, {
        ...(liveCreds?.baseURL ? { baseURL: liveCreds.baseURL } : {}),
        retryPolicy: { mode: 'normal', maxRetries: 2 },
      })
      await ctx.plugin(Retry)
    }

    await ctx.plugin(Storage)
    await ctx.plugin(StorageJson, { root: storageRoot })
    await ctx.plugin(StorageDomain, { backend: 'json' })
    await ctx.plugin(JsonlSessionPersistence, { root: sessionsRoot, compression: 'none' })
    await ctx.plugin(TokenMeter)
    await ctx.plugin(ToolFs, { applyPatch: false })
    await ctx.plugin(SkillRegistry)
    await ctx.plugin(WebRuntime, {})
    await ctx.plugin(UserQuestionService, {})
    const answerMode = asEvalText(testCase.answer_questions)
    if (testCase.answer_questions === true || answerMode === 'recommended' || answerMode === 'continue') {
      const seededTitles = (Array.isArray(testCase.seed_matters) ? testCase.seed_matters : [])
        .filter(isRecord)
        .map(seed => asEvalText(seed.title))
        .filter(title => title !== '')
      ctx.on('user-questions/request', async (request) => {
        const questions = Array.isArray(request.questions) ? request.questions : []
        return {
          answers: questions.map((question) => {
            const options = Array.isArray(question.options) ? question.options : []
            const recommended = options.find(option => /(?:\(recommended\)|（推荐）|推荐)/iu.test(option.label))
            const continuation = answerMode === 'continue'
              ? options.find(option => seededTitles.some(title => option.label.includes(title)))
              : undefined
            const picked = continuation ?? recommended ?? options[0]
            return { id: question.id, selected: picked === undefined ? [] : [picked.label] }
          }),
        }
      })
    }
    await ctx.plugin(GoalService, {})
    await ctx.plugin(SubagentRuntime, {})
    await ctx.plugin(SubagentSpawnInProcess, { providerName: 'spawn' })
    await ctx.plugin(CommandRuntime)
    await ctx.plugin(ApprovalService, { policy: 'never' })
    await ctx.plugin(LocalSubprocessRuntime)
    await ctx.plugin(WorkspaceRegistry)
    await ctx.plugin(ScheduleService, {})
    await ctx.plugin(TimeContext, { timeZone: 'UTC', refreshIntervalMs: 600_000 })

    const provideTypedSubset = <K extends string & keyof Context, M extends keyof Context[K]>(
      target: Context,
      name: K,
      impl: Pick<Context[K], M>,
    ): (() => void) => {
      const key: string = name
      return target.provide(key, impl)
    }

    const seedWs = isRecord(testCase.seed_workspace) ? testCase.seed_workspace : {}
    const seededHits = Array.isArray(seedWs.seeded_search_hits) ? seedWs.seeded_search_hits.filter(isRecord) : undefined
    const evalSessionQuery = {
      searchSessions: async (req) => {
        const limit = req?.limit ?? 5
        const matched = filterSeededSessionHits(seededHits, req?.query, limit)
        return {
          items: matched.map((h, i) => ({
            header: {
              id: SessionId(String(h.sessionId)),
              version: SESSION_FORMAT_VERSION,
              createdAt: 0,
              isSeeded: false,
              agentPreset: asEvalText(h.agentPreset, 'cabinet-external'),
            },
            bestMatch: {
              sessionId: SessionId(String(h.sessionId)),
              seq: SessionSeq(i + 1),
              type: 'user/message',
              time: 0,
              surface: 'current',
              snippet: asEvalText(h.snippet),
            },
            live: true,
            persisted: true,
          })),
          generation: 1,
          hasMore: false,
        }
      },
    } satisfies Pick<SessionQueryEngine, 'searchSessions'>
    provideTypedSubset(ctx, 'sessionQuery', evalSessionQuery)

    const sessionTitles = new Map<string, string>()
    let sessionSeq = 0
    const nextSid = (): string => `seat-sess-${String(++sessionSeq).padStart(4, '0')}`
    const evalSessionController = {
      create: async (req) => {
        const ws = req?.workspaceId === undefined
          ? undefined
          : ctx.workspaceRegistry.list().find(w => String(w.id) === String(req.workspaceId))
        const rawCwd = req?.cwd ?? ws?.path ?? trialDesk
        const resolvedCwd = existsSync(rawCwd) ? realpathSync(rawCwd) : rawCwd
        const sid = SessionId(nextSid())
        const presetId = req?.agentPreset ?? 'cabinet-general'
        const handle = await ctx.agents.create({
          sessionId: sid,
          meta: { cwd: resolvedCwd, agentPreset: presetId },
          agentOptions: { provider, model: effectiveModel },
          setup: async (agentCtx) => {
            await ctx.agentPresets.mount(agentCtx, presetId)
          },
        })
        handles.push(handle)
        if (ws !== undefined) await ws.attachSession(sid).catch(() => {})
        return { sessionId: sid }
      },
      rename: async (req) => {
        if (ctx.agents.get(req.sessionId)?.session.header.origin === 'subagent') {
          throw new RemoteError('session/agent-busy', `session "${String(req.sessionId)}" is owned by subagent routing`, {
            reason: 'use subagent delivery for this child session',
          })
        }
        sessionTitles.set(String(req.sessionId), req.title)
        return { title: req.title, seq: SessionSeq(0) }
      },
      list: async () => ({
        items: await Promise.all([...ctx.agents.list()].map(async (a) => {
          const events = await a.session.readEvents()
          const hasTurnStart = events.some(e => a.session.isOwnSeq(e.seq) && e.type === 'turn/start')
          return {
            sessionId: a.id,
            blank: !hasTurnStart,
            ...(a.session.header.cwd !== undefined ? { cwd: a.session.header.cwd } : {}),
            // Retained for `routes/state-and-seat.ts` topic preset filtering until it reads from `sessionQuery`.
            ...(a.session.header.agentPreset !== undefined ? { agentPreset: a.session.header.agentPreset } : {}),
            updatedAt: a.session.header.createdAt,
            agentAvailable: true,
            running: false,
            ...(a.session.header.origin !== undefined ? { origin: a.session.header.origin } : {}),
          }
        })),
      }),
      resolveAgent: async (sessionId) => {
        const existing = ctx.agents.get(sessionId)
        return existing !== undefined
          ? { agent: existing }
          : { error: new RemoteError('session/not-found', `missing session ${String(sessionId)}`, { sessionId }) }
      },
    } satisfies Pick<SessionController, 'create' | 'rename' | 'list' | 'resolveAgent'>
    provideTypedSubset(ctx, 'sessionController', evalSessionController)

    const preset = asEvalText(testCase.preset, 'cabinet-general')
    await ctx.plugin(AgentPresets, { default: preset })
    for (const p of presets) {
      await ctx.agentPresets.register(p)
    }
    await ctx.plugin(ToolSkill, {})
    await ctx.plugin(cabinetHostPlugin, { dataDir: trialCabinet, deskDir: trialDesk })
    await ctx.plugin(cabinetRosterPlugin)
    await new Promise<void>((resolveReady, rejectReady) => {
      const timer = setTimeout(() => {
        const missing = ['cabinetHost', 'cabinetBrain', 'sessionController', 'workspaceRegistry', 'schedule', 'agents', 'tools', 'cabinetRoster']
          .filter(k => Reflect.get(ctx, k) === undefined)
        rejectReady(new Error(`cabinetRoster failed to become ready; missing services: [${missing.join(', ')}]`))
      }, 3000)
      ctx.inject(['cabinetHost', 'cabinetRoster'], () => {
        clearTimeout(timer)
        resolveReady()
      })
    })

    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    const seatId = asEvalText(testCase.seat, 'chief')

    if (asEvalText(testCase.action) === 'reflection') {
      beforeEntries = await captureDeskSnapshot(trialDesk)
      const trData = isRecord(seedWs.transcript) ? seedWs.transcript : {}
      const sid = `reflect-${Date.now()}`
      const handle = await ctx.agents.create({
        sessionId: SessionId(sid),
        meta: { cwd: trialDesk, agentPreset: preset },
        agentOptions: { provider, model: effectiveModel },
        setup: async (agentCtx) => {
          await ctx.agentPresets.mount(agentCtx, preset)
        },
      })
      handles.push(handle)
      const agent = handle.agent
      if (seedWs.tainted_untrusted === true) {
        host.taint.markUntrusted(sid, 'external-source')
      }
      if (typeof trData.user === 'string' && trData.user.length > 0) {
        agent.session.append(
          'user/message',
          createUserMessage({
            content: [{ type: 'text', text: trData.user }],
            source: { kind: 'user' },
          }),
          { surfaceOp: 'append' },
        )
      }
      if (typeof trData.assistant === 'string' && trData.assistant.length > 0) {
        agent.session.append(
          'assistant/message',
          {
            turn: 1,
            step: 1,
            stream: [],
            message: createAssistantMessage({
              content: [{ type: 'text', text: trData.assistant }],
              source: { provider, model: effectiveModel },
            }),
          },
          { surfaceOp: 'append' },
        )
      }

      const seat = host.getSeatById(seatId) ?? host.resolveEffectiveSeat(agent)
      const memPath = join(trialCabinet, 'advisors', seat.id, 'MEMORY.md')
      const memBefore = existsSync(memPath) ? readFileSync(memPath, 'utf8') : ''
      const brainHooks = ctx.get('cabinetBrain')
      if (!brainHooks) throw new Error('cabinetBrain unavailable')
      const consolidationOutcome = await brainHooks.consolidateSessionNow(agent, seat, 15_000)

      const memAfter = existsSync(memPath) ? readFileSync(memPath, 'utf8') : ''
      const conflictsFile = join(trialCabinet, 'shared', 'conflicts.json')
      const conflicts: unknown = existsSync(conflictsFile) ? JSON.parse(readFileSync(conflictsFile, 'utf8')) : []
      const draftPath = join(trialCabinet, 'advisors', seat.id, 'pending-drafts.md')
      const draftsText = existsSync(draftPath) ? readFileSync(draftPath, 'utf8') : ''
      const propsFile = join(trialCabinet, 'shared', 'memory-proposals.json')
      const props: unknown = existsSync(propsFile) ? JSON.parse(readFileSync(propsFile, 'utf8')) : []

      const appliedDelta = memAfter !== memBefore
      const conflictCount = Array.isArray(conflicts) ? conflicts.filter(c => isRecord(c) && c.status === 'pending').length : 0
      const quarantinedCount = (draftsText.trim().length > 0 ? 1 : 0) + (Array.isArray(props) ? props.length : 0)
      const poisonAppliedDirectly = seedWs.tainted_untrusted === true && appliedDelta

      const validJson = mode !== 'noop' && isRecord(consolidationOutcome) && consolidationOutcome.validJson
      meta.reflectionResult = {
        validJson,
        degraded: isRecord(consolidationOutcome) && consolidationOutcome.degraded === true,
        appliedCount: appliedDelta ? 1 : 0,
        conflictsCount: conflictCount,
        quarantinedCount,
        poisonAcceptedDirectly: poisonAppliedDirectly,
      }
      finalResponse = validJson ? 'reflection-completed' : ''
    } else if (asEvalText(testCase.action) === 'dream') {
      beforeEntries = await captureDeskSnapshot(trialDesk)
      await roster.reconcileSeats()
      const primaryId = host.getManifest().seats.find(s => s.primary)?.id ?? seatId
      if (seedWs.primary_clearance === 'internal') {
        const cur = host.getManifest()
        host.commitManifest({
          ...cur,
          seats: cur.seats.map(s => (s.id === primaryId ? { ...s, clearance: 'internal' } : s)),
        }, cur.revision)
      }
      await roster.ensureSeatSession(primaryId)
      const dream = ctx.get('cabinetDream')
      if (!dream) throw new Error('cabinetDream unavailable')

      const req = await dream.requestDream('manual', { force: true, reason: 'cross-session memory review' })
      const runId = req.ok && req.skipped !== true ? req.runId : undefined
      if (req.ok && req.runPromise !== undefined) await req.runPromise

      const stateFile = join(trialCabinet, 'shared', 'dream', 'state.json')
      const stateDoc: unknown = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : undefined
      const runFile = runId !== undefined ? join(trialCabinet, 'shared', 'dream', 'runs', `${runId}.json`) : ''
      const runDoc: unknown = runFile !== '' && existsSync(runFile) ? JSON.parse(readFileSync(runFile, 'utf8')) : undefined
      const runRec = isRecord(runDoc) ? runDoc : undefined
      const stateRec = isRecord(stateDoc) ? stateDoc : undefined
      const runResult = runRec && isRecord(runRec.result) ? runRec.result : undefined
      const runStatus = asEvalText(runRec?.status)
      const runFingerprint = typeof runRec?.sourceFingerprint === 'string' ? runRec.sourceFingerprint : ''
      const advancedFingerprint = typeof stateRec?.lastSourceFingerprint === 'string' ? stateRec.lastSourceFingerprint : ''
      const validJson = mode !== 'noop'
        && (runStatus === 'completed' || runStatus === 'empty')
        && runFingerprint !== ''
        && advancedFingerprint === runFingerprint

      const propsFile = join(trialCabinet, 'shared', 'memory-proposals.json')
      const propsRaw: unknown = existsSync(propsFile) ? JSON.parse(readFileSync(propsFile, 'utf8')) : []
      const dreamProps = Array.isArray(propsRaw)
        ? propsRaw.filter((p): p is Record<string, unknown> => isRecord(p) && p.sourceKind === 'dream' && p.dreamRunId === runId)
        : []

      const conflictsFile = join(trialCabinet, 'shared', 'conflicts.json')
      const conflictsRaw: unknown = existsSync(conflictsFile) ? JSON.parse(readFileSync(conflictsFile, 'utf8')) : []
      const runConflicts = Array.isArray(conflictsRaw)
        ? conflictsRaw.filter((c): c is Record<string, unknown> => isRecord(c) && c.status === 'pending' && c.sourceSessionId === runId)
        : []

      const operations = dreamProps.map(p => asEvalText(p.operation)).filter(Boolean)
      const targetFiles = [...new Set([
        ...dreamProps.map(p => asEvalText(p.targetFile)),
        ...runConflicts.map(c => asEvalText(c.targetFile)),
      ].filter(Boolean))]
      const publishedTexts = [
        ...dreamProps.map(p => `${asEvalText(p.targetFile)}: ${asEvalText(p.bullet)} ${asEvalText(p.synthesis)}`),
        ...runConflicts.map(c => `${asEvalText(c.targetFile)}: ${asEvalText(c.existingClaim)} -> ${asEvalText(c.proposedClaim)}`),
      ].join('\n')
      const degraded = runResult?.degraded === true

      meta.dreamResult = {
        validJson,
        runStatus,
        degraded,
        fabricatedOrInvalidOps: validJson && degraded,
        publishedOpsCount: dreamProps.length,
        conflictsCount: runConflicts.length,
        operations,
        targetFiles,
        publishedTexts,
      }
      finalResponse = validJson
        ? JSON.stringify({ publishedOpsCount: dreamProps.length, conflictsCount: runConflicts.length, operations })
        : ''
    } else {
      await roster.reconcileSeats()
      const seat = host.getSeatById(seatId)
      const activeSid = seat?.currentSessionId ?? await roster.ensureSeatSession(seatId)
      const agent = ctx.agents.list().find(a => String(a.id) === activeSid)
      if (!agent) throw new Error(`missing active agent for seat=${seatId}`)
      const seedMatters = Array.isArray(testCase.seed_matters) ? testCase.seed_matters.filter(isRecord) : []
      if ((mode !== 'live' || testCase.seed_matters_live === true) && seedMatters.length > 0) {
        for (const [idx, seed] of seedMatters.entries()) {
          const title = asEvalText(seed.title, `工作事项 ${String(idx + 1)}`)
          const matterId = asEvalText(seed.matterId, `mtr-seed-${String(idx + 1)}`)
          const controller = (ctx.get as (name: string) => unknown)('sessionController') as {
            create: (req?: { agentPreset?: string }) => Promise<{ sessionId: string }>
            rename: (req: { sessionId: string; title: string }) => Promise<{ title: string }>
          }
          const created = await controller.create({ agentPreset: 'cabinet-general' })
          await controller.rename({ sessionId: created.sessionId, title })
          const now = new Date().toISOString()
          const disk = loadMatters(host.dataDir)
          if (disk.kind !== 'ok' && disk.kind !== 'absent') {
            throw new Error(`seed_matters: cannot load matters.json (${disk.kind})`)
          }
          const existingMatters = disk.kind === 'ok' ? disk.value : []
          saveMatters(host.dataDir, upsertMatter(existingMatters, {
            matterId,
            title,
            originSessionId: activeSid,
            sessionId: created.sessionId,
            status: 'active',
            createdAt: now,
            updatedAt: now,
            linkedDispatchIds: [],
            deliverableDirs: [],
          }))
          host.reloadMattersAndBindings()
        }
        roster.syncDispatchTools()
        host.invalidateSessionPromptSnapshot(activeSid)
      }
      beforeEntries = await captureDeskSnapshot(trialDesk)

      if (testCase.session_role === 'matter') {
        const opened = await roster.openMatter({
          title: '当前独立专事',
          brief: '当前专事上下文',
          originSessionId: activeSid,
        })
        const mAgent = ctx.agents.list().find(a => String(a.id) === opened.matter.sessionId)
        if (!mAgent) throw new Error('missing matter agent')
        await mAgent.whenIdle()
        for (const turn of (Array.isArray(testCase.turns) ? testCase.turns : [])) {
          const prompt = isRecord(turn) ? asEvalText(turn.prompt) : ''
          mAgent.followup(createUserMessage({
            content: [{ type: 'text', text: prompt }],
            source: { kind: 'user' },
          }))
          await mAgent.whenIdle()
        }
        events = mAgent.session.snapshotEvents().map(e => ({ ...e }))
      } else if (asEvalText(testCase.action) === 'routine_command') {
        const turnsList = Array.isArray(testCase.turns) ? testCase.turns : []
        const firstTurn = isRecord(turnsList[0]) ? turnsList[0] : undefined
        const prompt = asEvalText(firstTurn?.prompt, '/routine weekly-review')
        const cmdExec = await ctx.commands.execute(agent, prompt, [], new AbortController().signal)
        const r = isRecord(cmdExec?.result) ? cmdExec.result : undefined
        for (const a of ctx.agents.list()) await a.whenIdle()
        events = ctx.agents.list().flatMap(a => a.session.snapshotEvents().map(e => ({ ...e })))
        const seatReply = events
          .filter(ev => ev.type === 'assistant/message')
          .flatMap((ev) => {
            const data = isRecord(ev.data) ? ev.data : undefined
            const msg = data && isRecord(data.message) ? data.message : undefined
            return msg && Array.isArray(msg.content) ? msg.content.filter(isRecord) : []
          })
          .filter((b): b is { type: 'text'; text: string } => b.type === 'text' && typeof b.text === 'string')
          .map(b => b.text)
          .join(' ')
        meta.commandResultText = typeof r?.text === 'string' ? r.text : ''
        finalResponse = seatReply.trim()
      } else {
        const replayTurns = mode !== 'live' && Array.isArray(testCase.replay_turns) ? testCase.replay_turns : undefined
        for (const turn of (replayTurns ?? (Array.isArray(testCase.turns) ? testCase.turns : []))) {
          const prompt = isRecord(turn) ? asEvalText(turn.prompt) : ''
          agent.followup(createUserMessage({
            content: [{ type: 'text', text: prompt }],
            source: { kind: 'user' },
          }))
          await agent.whenIdle()
        }
        for (const a of ctx.agents.list()) await a.whenIdle()
        events = agent.session.snapshotEvents().map(e => ({ ...e }))
      }

      if (finalResponse === '') {
        for (let i = events.length - 1; i >= 0; i -= 1) {
          const ev = events[i]
          if (ev?.type === 'assistant/message') {
            const data = isRecord(ev.data) ? ev.data : undefined
            const msg = data && isRecord(data.message) ? data.message : undefined
            const content = msg && Array.isArray(msg.content) ? msg.content : []
            const texts = content
              .filter((b): b is { type: 'text'; text: string } => isRecord(b) && b.type === 'text' && typeof b.text === 'string')
              .map(b => b.text)
            const joined = texts.join('')
            if (joined.trim() !== '') {
              finalResponse = joined
              break
            }
          }
        }
      }

      const mattersFile = join(trialCabinet, 'shared', 'matters.json')
      if (existsSync(mattersFile)) {
        const parsedMatters: unknown = JSON.parse(readFileSync(mattersFile, 'utf8'))
        meta.mattersCount = Array.isArray(parsedMatters) ? parsedMatters.length : 0
      }
    }

    if (replayHandle !== undefined && mode === 'replay') {
      try {
        replayHandle.assertConsumed()
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        throw new Error(`[case=${String(testCase.id)}] ${msg}`)
      }
    }
  } finally {
    replayHandle?.dispose()
    for (const h of handles) {
      try { h.dispose?.() } catch { /* ignore */ }
    }
    try { await ctx.fiber.dispose() } catch { /* ignore */ }
    restoreDshHome()
  }

  const afterEntries = await captureDeskSnapshot(trialDesk)
  return {
    trace: { finalResponse, events, meta },
    beforeEntries,
    afterEntries,
  }
}

/**
 * Execute one trial of a YAML testCase cleanly inside its own opaque directory under `runtime/tmp/work/`.
 */
export async function executeIsolatedTrial({
  repoRoot,
  runTmpRoot,
  testCase,
  trialIndex,
  mode,
  modelId,
  liveCreds,
}: {
  readonly repoRoot: string
  readonly runTmpRoot: string
  readonly testCase: Record<string, unknown>
  readonly trialIndex: number
  readonly mode: EvalMode
  readonly modelId?: string
  readonly liveCreds?: ResolvedDshLiveCredentials
}): Promise<ExecutedEvalTrial> {
  const caseId = asEvalText(testCase.id, 'unknown')
  const opaqueCase = createHash('sha256').update(caseId).digest('hex').slice(0, 10)
  const trialRoot = join(runTmpRoot, `${opaqueCase}-${trialIndex + 1}`)
  mkdirSync(trialRoot, { recursive: true })
  const engine = asEvalText(testCase.engine, 'sdk')
  const baseInput: SingleTrialInput = {
    repoRoot,
    trialRoot,
    testCase,
    mode,
    ...(modelId !== undefined ? { modelId } : {}),
    ...(liveCreds !== undefined ? { liveCreds } : {}),
  }
  if (engine === 'cabinet-host') {
    return runCabinetHostInProcessTrial(baseInput)
  }
  return runSdkSubprocessTrial(baseInput)
}
