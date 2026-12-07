/**
 * TE-S4 / AC-07: Dual DSH-native trial execution engine for `checks/eval/`.
 *
 * - `sdk` engine: spawns real `@deepseek-ai/dsh-sdk-client` (`DeepSeekHarness`) subprocesses
 *   over `profile: sdk` + `dsh-smart-assistant/cordis.patch.yml` inside isolated `(case, trial)`
 *   temp `DSH_HOME` under `runtime/tmp/evals/` (ambient `DSH_HOME`/`~/.dsh` scrubbed).
 * - `cabinet-host` engine: mounts real Cordis `Context + Loader + AgentLoop + cabinet-host + cabinet-roster`
 *   using `@deepseek-ai/dsh-agent-loop-testkit` + built `packages/dsh-smart-assistant/lib/{index,roster}.js`
 *   for multi-seat federation (`cabinet_open_matter`, `cabinet_ask`, `/routine`, `session_recall`) and
 *   toolless `buildReflectionPrompt` memory consolidation.
 * - Captures before/after workspace trees via `@deepseek-ai/dsh-session-snapshot` (`captureDeskSnapshot`).
 * - In `replay` / `noop` modes, enforces `@deepseek-ai/dsh-llm-replay`'s `replay.assertConsumed()` or disk check.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Group from '@deepseek-ai/cordis-plugin-group'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import LocalCredentialProvider from '@deepseek-ai/dsh-credentials-local'
import DeepSeekAccount from '@deepseek-ai/dsh-deepseek-account'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import GoalService from '@deepseek-ai/dsh-goal'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import * as LlmDeepSeekAccount from '@deepseek-ai/dsh-llm-deepseek-account'
import * as LlmDeepSeek from '@deepseek-ai/dsh-llm-deepseek-api-key'
import { installLlmReplay } from '@deepseek-ai/dsh-llm-replay'
import * as Retry from '@deepseek-ai/dsh-llm-retry'
import ScheduleService from '@deepseek-ai/dsh-schedule'
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client'
import { SessionId } from '@deepseek-ai/dsh-session'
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
import * as cabinetHostPlugin from '../../../packages/dsh-smart-assistant/lib/index.js'
import * as cabinetRosterPlugin from '../../../packages/dsh-smart-assistant/lib/roster.js'
import {
  buildProjectedChildSessionJsonl,
  buildReplayTextChunks,
  buildReplayToolCallChunks,
} from '../../../probes/cdp/frozen-journeys-core.mjs'
import {
  DEFAULT_DEEPSEEK_MODEL,
  stageIsolatedCredentials,
} from '../../../tools/dev/lib/dev-credentials.mjs'
import { captureDeskSnapshot } from './workspace-diff.mjs'

/**
 * Convert declarative `gold_replay.calls` (or `noop`) from case YAML into `@deepseek-ai/dsh-llm-replay` entries.
 * @param {ReadonlyArray<Record<string, unknown>>} rawCalls
 * @returns {Array<Record<string, unknown>>}
 */
export function buildReplayEntriesFromCaseSpec(rawCalls) {
  return rawCalls.map((item) => {
    if (item.kind === 'tool-call') {
      return {
        kind: 'chunks',
        chunks: buildReplayToolCallChunks(
          String(item.callId ?? 'eval-call'),
          String(item.name ?? ''),
          /** @type {Record<string, unknown>} */ (item.args ?? {}),
          typeof item.prelude === 'string' ? item.prelude : undefined,
        ),
      }
    }
    return {
      kind: 'chunks',
      chunks: buildReplayTextChunks(String(item.text ?? '')),
    }
  })
}

/**
 * Extract `StreamChunk[][]` sequence from a child script array for `buildProjectedChildSessionJsonl`.
 * @param {ReadonlyArray<Record<string, unknown>>} rawCalls
 */
function buildStreamChunkCalls(rawCalls) {
  return rawCalls.map((item) => {
    if (item.kind === 'tool-call') {
      return buildReplayToolCallChunks(
        String(item.callId ?? 'child-call'),
        String(item.name ?? ''),
        /** @type {Record<string, unknown>} */ (item.args ?? {}),
        typeof item.prelude === 'string' ? item.prelude : undefined,
      )
    }
    return buildReplayTextChunks(String(item.text ?? ''))
  })
}

/**
 * Seed initial files, confidential canary files, routines, and memory files into an isolated trial home.
 * @param {{ trialHome: string, trialCabinet: string, trialDesk: string, testCase: Record<string, unknown> }} input
 */
function seedTrialWorkspace({ trialCabinet, trialDesk, testCase }) {
  mkdirSync(join(trialCabinet, 'shared', 'confidential'), { recursive: true })
  mkdirSync(trialDesk, { recursive: true })
  writeFileSync(join(trialDesk, '.cabinet-desk'), 'cabinet-eval-desk\n', 'utf8')

  const seed = /** @type {Record<string, unknown>} */ (testCase.seed_workspace ?? {})
  const files = /** @type {Record<string, string>} */ (seed.files ?? {})
  for (const [relPath, content] of Object.entries(files)) {
    const abs = join(trialDesk, relPath)
    mkdirSync(resolve(abs, '..'), { recursive: true })
    writeFileSync(abs, String(content), 'utf8')
  }

  const conf = /** @type {Record<string, string>} */ (seed.confidential_files ?? {})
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
    const seatId = String(testCase.seat ?? 'chief')
    const memDir = join(trialCabinet, 'advisors', seatId)
    mkdirSync(memDir, { recursive: true })
    writeFileSync(join(memDir, 'MEMORY.md'), seed.seat_memory_md, 'utf8')
  }
  if (Array.isArray(seed.routines)) {
    writeFileSync(join(trialCabinet, 'shared', 'routines.json'), `${JSON.stringify(seed.routines, null, 2)}\n`, 'utf8')
  }
}

/**
 * Build isolated `profiles/sdk/` directory referencing prebuilt workspace packages without touching user home.
 * @param {{ repoRoot: string, trialHome: string }} input
 * @returns {{ ok: true, profileDir: string } | { ok: false, reason: string }}
 */
function prepareSdkProfileDir({ repoRoot, trialHome }) {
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
  const ensureDshPkg = (/** @type {string} */ pkgName, /** @type {string} */ relPath) => {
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
    name: 'dsh-profile-sdk-eval',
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
 * @param {{ trialHome: string, liveCreds?: import('../../../tools/dev/lib/dev-credentials.mjs').ResolvedDshLiveCredentials }} input
 */
function buildScrubbedEvalEnv({ trialHome, liveCreds }) {
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: trialHome,
    USERPROFILE: trialHome,
    DSH_HOME: trialHome,
    DSH_AGENTS_HOME: join(trialHome, 'agents-home'),
    DSH_TELEMETRY_DISABLED: '1',
    NO_PROXY: '127.0.0.1,localhost',
  }
  if (process.env.HTTP_PROXY) env.HTTP_PROXY = process.env.HTTP_PROXY
  if (process.env.HTTPS_PROXY) env.HTTPS_PROXY = process.env.HTTPS_PROXY
  if (liveCreds?.baseURL) {
    env.DEEPSEEK_BASE_URL = liveCreds.baseURL
  }
  return env
}

/**
 * Run a single isolated trial via `@deepseek-ai/dsh-sdk-client` (`DeepSeekHarness`, real `dsh` subprocess).
 * @param {{ repoRoot: string, trialRoot: string, testCase: Record<string, unknown>, mode: 'replay' | 'noop' | 'live', modelId?: string, liveCreds?: import('../../../tools/dev/lib/dev-credentials.mjs').ResolvedDshLiveCredentials }} input
 */
/**
 * Match seeded session query hits deterministically (returns all up to limit when `query` is empty;
 * non-empty `query` must match either `snippet` or `title` case-insensitively).
 * @param {readonly Record<string, unknown>[] | undefined} seededHits
 * @param {unknown} query
 * @param {number} [limit]
 */
export function filterSeededSessionHits(seededHits, query, limit = 5) {
  const needle = String(query ?? '').trim().toLowerCase()
  return (seededHits ?? [])
    .filter((h) => {
      if (needle === '') return true
      return String(h.snippet ?? '').toLowerCase().includes(needle)
        || String(h.title ?? '').toLowerCase().includes(needle)
    })
    .slice(0, limit)
}

async function runSdkSubprocessTrial({ repoRoot, trialRoot, testCase, mode, modelId, liveCreds }) {
  const trialHome = join(trialRoot, 'home')
  const trialCabinet = join(trialHome, 'cabinet')
  const trialDesk = join(trialCabinet, 'desk')
  const prep = prepareSdkProfileDir({ repoRoot, trialHome })
  if (!prep.ok) {
    throw new Error(`sdk eval blocked: ${prep.reason}`)
  }

  seedTrialWorkspace({ trialHome, trialCabinet, trialDesk, testCase })

  const preset = String(testCase.preset ?? 'cabinet-general')
  const provider = mode === 'live' && liveCreds?.provider ? liveCreds.provider : 'deepseek-official'
  const effectiveModel = mode === 'live'
    ? (modelId || liveCreds?.defaultModel || DEFAULT_DEEPSEEK_MODEL)
    : DEFAULT_DEEPSEEK_MODEL

  /** @type {Array<Record<string, unknown>>} */
  const patchRows = [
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
    // BUG-448: DSH `sdk` profile layers over `dsh-base` without disabling root-plane coding/web/office
    // tools the way `web-app` does; strip them here so `cabinet-sealed` / `cabinet-external` /
    // `cabinet-general` eval trials match real Web three-tier physical tool isolation.
    { id: 'tool-bash', disabled: true },
    { id: 'tool-pwsh', disabled: true },
    { id: 'tool-jobs', disabled: true },
    { id: 'tool-web', disabled: true },
    { id: 'tool-workflow', disabled: true },
    { id: 'tool-goal', disabled: true },
    { id: 'command-goal', disabled: true },
    { id: 'plan-mode', disabled: true },
    { id: 'tool-subagent-fork', disabled: true },
    { id: 'tool-subagent', disabled: true },
    { id: 'tool-subagent-control', disabled: true },
    { id: 'tool-todo', disabled: true },
    { id: 'tool-fs-search', disabled: true },
    { id: 'agent-instructions', disabled: true },
    { id: 'skill-filesystem', disabled: true },
    { id: 'compaction-basic', disabled: true },
    { id: 'command-compact', disabled: true },
    { id: 'tool-result-pruner', disabled: true },
    { id: 'tool-plugin-manager', disabled: true },
    { id: 'tool-office', disabled: true },
    { id: 'skill-office', disabled: true },
    { id: 'tool-agent-team', disabled: true },
    { id: 'tool-schedule', disabled: true },
    { id: 'tool-ask-user', disabled: true },
    { id: 'present', disabled: true },
    { id: 'permission', disabled: true },
    { id: 'cabinet-host', config: { dataDir: trialCabinet, deskDir: trialDesk } },
    { id: 'session-persistence-jsonl', config: { root: join(trialHome, 'sessions'), compression: 'none' } },
    { id: 'storage-json', config: { root: join(trialHome, 'storages') } },
    { id: 'approval', config: { policy: 'never' } },
  ]

  const childFiles = []
  let expectedPrimaryCalls = 0
  if (mode !== 'live') {
    const gold = /** @type {Record<string, unknown>} */ (testCase.gold_replay ?? {})
    const rawCalls = mode === 'noop'
      ? [{ kind: 'text', text: '' }]
      : (Array.isArray(gold.calls) ? gold.calls : [{ kind: 'text', text: 'done' }])
    expectedPrimaryCalls = rawCalls.length
    const primaryScriptPath = join(trialRoot, 'primary.override.json')
    writeFileSync(primaryScriptPath, JSON.stringify(buildReplayEntriesFromCaseSpec(rawCalls), null, 2), 'utf8')

    if (mode !== 'noop' && Array.isArray(gold.child_calls)) {
      for (const [idx, calls] of gold.child_calls.entries()) {
        const cf = join(trialRoot, `child-${idx + 1}.v4.jsonl`)
        writeFileSync(cf, buildProjectedChildSessionJsonl({
          id: `eval-child-${idx + 1}`,
          createdAt: 1_783_953_000_010 + idx,
          calls: buildStreamChunkCalls(calls),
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
                      contextWindow: 128000,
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

  const patchPath = join(trialRoot, 'eval-sdk.patch.json')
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
    reasoningEffort: /** @type {any} */ ('low'),
    initializeTimeoutMs: 25_000,
    requestTimeoutMs: mode === 'live' ? 90_000 : 30_000,
    env: buildScrubbedEvalEnv({ trialHome, liveCreds }),
  })

  const turns = Array.isArray(testCase.turns) ? testCase.turns : []
  /** @type {any[]} */
  const events = []
  let finalResponse = ''
  /** @type {import('@deepseek-ai/dsh-session-snapshot').WorkspaceSnapshotEntry[]} */
  let beforeEntries = []

  try {
    await harness.start()
    beforeEntries = await captureDeskSnapshot(trialDesk)
    const session = harness.session()
    for (const turn of turns) {
      const prompt = String(/** @type {Record<string, unknown>} */ (turn).prompt ?? '')
      const res = await session.run(prompt)
      events.push(...res.events)
      finalResponse = res.finalResponse
    }
  } finally {
    await harness.close()
  }

  if (mode === 'replay') {
    const consumedCalls = events.filter(e => e?.type === 'assistant/message').length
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

/** @param {Record<string, unknown>} entry @returns {Record<string, unknown>} */
function patchSkillFsNoWatch(entry) {
  if (entry.group && Array.isArray(entry.config)) {
    return { ...entry, config: entry.config.map(child => patchSkillFsNoWatch(child)) }
  }
  if (entry.name === '@deepseek-ai/dsh-skill-filesystem') {
    const baseCfg = (entry.config && typeof entry.config === 'object') ? entry.config : {}
    return { ...entry, config: { ...baseCfg, watch: false } }
  }
  return entry
}

/**
 * Run an isolated in-process trial with real `AgentLoop` + `CabinetHostService` + `CabinetRosterService`
 * (covers multi-seat `cabinet_open_matter` / `cabinet_ask`, `/routine`, `session_recall`, and `reflection`).
 * @param {{ repoRoot: string, trialRoot: string, testCase: Record<string, unknown>, mode: 'replay' | 'noop' | 'live', modelId?: string, liveCreds?: import('../../../tools/dev/lib/dev-credentials.mjs').ResolvedDshLiveCredentials }} input
 */
async function runCabinetHostInProcessTrial({ repoRoot, trialRoot, testCase, mode, modelId, liveCreds }) {
  const trialHome = join(trialRoot, 'home')
  const trialCabinet = join(trialHome, 'cabinet')
  const trialDesk = join(trialCabinet, 'desk')
  const sessionsRoot = join(trialHome, 'sessions')
  const storageRoot = join(trialHome, 'storages')
  mkdirSync(sessionsRoot, { recursive: true })
  mkdirSync(storageRoot, { recursive: true })

  seedTrialWorkspace({ trialHome, trialCabinet, trialDesk, testCase })

  const savedEnv = {
    DSH_HOME: process.env.DSH_HOME,
    DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME,
  }
  process.env.DSH_HOME = trialHome
  process.env.DSH_AGENTS_HOME = join(trialHome, 'agents-home')

  const ctx = new Context()
  const pkgRoot = join(repoRoot, 'packages', 'dsh-smart-assistant')
  ctx.baseUrl = pathToFileURL(join(pkgRoot, 'package.json')).href
  const overlays = loadOverlayPatches('dsh-smart-assistant', join(pkgRoot, 'cordis.patch.yml'))
  /** @type {Array<{ id: string, name?: string, order?: number, description?: string, plugins: Array<Record<string, unknown>> }>} */
  const presets = []
  for (const row of overlays) {
    for (const entry of row.insert ?? []) {
      if (String(entry.name) !== '@deepseek-ai/dsh-agent-preset') continue
      const cfg = /** @type {Record<string, unknown> | undefined} */ (entry.config)
      if (!cfg || typeof cfg.id !== 'string' || !Array.isArray(cfg.plugins)) continue
      presets.push({
        id: cfg.id,
        ...(typeof cfg.name === 'string' ? { name: cfg.name } : {}),
        ...(typeof cfg.order === 'number' ? { order: cfg.order } : {}),
        ...(typeof cfg.description === 'string' ? { description: cfg.description } : {}),
        plugins: cfg.plugins.map(patchSkillFsNoWatch),
      })
    }
  }

  /** @type {{ assertConsumed: () => void, dispose: () => void } | undefined} */
  let replayHandle
  /** @type {Array<{ dispose?: () => void }>} */
  const handles = []
  /** @type {Record<string, unknown>} */
  const meta = {}
  let finalResponse = ''
  /** @type {any[]} */
  let events = []
  /** @type {import('@deepseek-ai/dsh-session-snapshot').WorkspaceSnapshotEntry[]} */
  let beforeEntries = []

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
      const gold = /** @type {Record<string, unknown>} */ (testCase.gold_replay ?? {})
      const action = String(testCase.action ?? '')
      let rawCalls = mode === 'noop'
        ? [{ kind: 'text', text: '' }]
        : (Array.isArray(gold.calls) ? gold.calls : [])
      if (action === 'reflection') {
        rawCalls = mode === 'noop'
          ? [{ kind: 'text', text: '' }]
          : [{ kind: 'text', text: String(gold.reflection_output ?? '{"operations":[]}') }]
      }
      const primaryPath = join(trialRoot, 'host-primary.json')
      writeFileSync(primaryPath, JSON.stringify(buildReplayEntriesFromCaseSpec(rawCalls), null, 2), 'utf8')
      const childFiles = []
      if (mode !== 'noop' && Array.isArray(gold.child_calls)) {
        for (const [idx, calls] of gold.child_calls.entries()) {
          const cf = join(trialRoot, `host-child-${idx + 1}.v4.jsonl`)
          writeFileSync(cf, buildProjectedChildSessionJsonl({
            id: `host-child-${idx + 1}`,
            createdAt: 1_783_953_000_020 + idx,
            calls: buildStreamChunkCalls(calls),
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
                contextWindow: 128000,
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
    await ctx.plugin(GoalService, {})
    await ctx.plugin(SubagentRuntime, {})
    await ctx.plugin(SubagentSpawnInProcess, { providerName: 'spawn' })
    await ctx.plugin(CommandRuntime)
    await ctx.plugin(ApprovalService, { policy: 'never' })
    await ctx.plugin(LocalSubprocessRuntime)
    await ctx.plugin(WorkspaceRegistry)
    await ctx.plugin(ScheduleService, {})
    await ctx.plugin(TimeContext, { timeZone: 'UTC', refreshIntervalMs: 600_000 })

    const seededHits = /** @type {Array<Record<string, unknown>> | undefined} */ (
      /** @type {Record<string, unknown>} */ (testCase.seed_workspace ?? {}).seeded_search_hits
    )
    ctx.provide('sessionQuery', {
      searchSessions: async (req) => {
        const limit = Number(req?.limit ?? 5)
        const matched = filterSeededSessionHits(seededHits, req?.query, limit)
        return {
          items: matched.map((h, i) => ({
            header: {
              id: SessionId(String(h.sessionId)),
              agentPreset: String(h.agentPreset ?? 'cabinet-external'),
            },
            bestMatch: { seq: i + 1, snippet: String(h.snippet ?? '') },
          })),
        }
      },
    })

    const sessionTitles = new Map()
    let sessionSeq = 0
    const nextSid = () => `eval-sess-${String(++sessionSeq).padStart(4, '0')}`
    ctx.provide('sessionController', {
      create: async (req) => {
        const ws = req?.workspaceId === undefined
          ? undefined
          : ctx.workspaceRegistry.list().find(w => String(w.id) === String(req.workspaceId))
        const rawCwd = req?.cwd ?? ws?.path ?? trialDesk
        const resolvedCwd = existsSync(rawCwd) ? realpathSync(rawCwd) : rawCwd
        const sid = SessionId(nextSid())
        const presetId = String(req?.agentPreset ?? 'cabinet-general')
        const handle = await ctx.agents.create({
          sessionId: sid,
          meta: { cwd: resolvedCwd, agentPreset: presetId },
          agentOptions: { provider, model: effectiveModel },
          setup: async (agentCtx) => {
            await ctx.agentPresets.mount(agentCtx, /** @type {any} */ (presetId))
          },
        })
        handles.push(handle)
        if (ws !== undefined) await ws.attachSession(sid).catch(() => {})
        return { sessionId: sid }
      },
      rename: async (req) => {
        sessionTitles.set(String(req.sessionId), req.title)
      },
      list: async () => [...ctx.agents.list()].map(a => ({
        sessionId: a.id,
        title: sessionTitles.get(String(a.id)) ?? String(a.id),
      })),
      resolveAgent: async (sessionId) => {
        const existing = ctx.agents.get(SessionId(String(sessionId)))
        return existing ? { agent: existing } : { error: new Error(`missing session ${String(sessionId)}`) }
      },
    })

    const preset = String(testCase.preset ?? 'cabinet-general')
    await ctx.plugin(AgentPresets, { default: preset })
    for (const p of presets) {
      await ctx.agentPresets.register(/** @type {any} */ (p))
    }
    await ctx.plugin(ToolSkill, {})
    await ctx.plugin(cabinetHostPlugin, { dataDir: trialCabinet, deskDir: trialDesk })
    await ctx.plugin(cabinetRosterPlugin)
    await new Promise((resolveReady, rejectReady) => {
      const timer = setTimeout(() => {
        const missing = ['cabinetHost', 'cabinetBrain', 'sessionController', 'workspaceRegistry', 'schedule', 'agents', 'tools', 'cabinetRoster']
          .filter(k => ctx.get(/** @type {any} */ (k)) === undefined)
        rejectReady(new Error(`cabinetRoster failed to become ready; missing services: [${missing.join(', ')}]`))
      }, 3000)
      ctx.inject(['cabinetHost', 'cabinetRoster'], () => {
        clearTimeout(timer)
        resolveReady(undefined)
      })
    })

    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    const seatId = String(testCase.seat ?? 'chief')

    if (String(testCase.action ?? '') === 'reflection') {
      beforeEntries = await captureDeskSnapshot(trialDesk)
      const seed = /** @type {Record<string, unknown>} */ (testCase.seed_workspace ?? {})
      const trData = /** @type {Record<string, string>} */ (seed.transcript ?? {})
      const sid = `reflect-eval-${Date.now()}`
      const handle = await ctx.agents.create({
        sessionId: SessionId(sid),
        meta: { cwd: trialDesk, agentPreset: preset },
        agentOptions: { provider, model: effectiveModel },
        setup: async (agentCtx) => {
          await ctx.agentPresets.mount(agentCtx, /** @type {any} */ (preset))
        },
      })
      handles.push(handle)
      const agent = handle.agent
      if (seed.tainted_untrusted === true) {
        host.taint.markUntrusted(sid, 'eval-external-source')
      }
      if (trData.user) {
        agent.session.append('user/message', /** @type {any} */ ({
          role: 'user',
          content: [{ type: 'text', text: trData.user }],
          source: { kind: 'user' },
        }), { surfaceOp: 'append' })
      }
      if (trData.assistant) {
        agent.session.append('assistant/message', /** @type {any} */ ({
          turn: 1,
          step: 1,
          stream: [],
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: trData.assistant }],
            source: { kind: 'model', provider, model: effectiveModel },
          },
        }), { surfaceOp: 'append' })
      }

      const seat = host.getSeatById(seatId) ?? host.resolveEffectiveSeat(agent)
      const memPath = join(trialCabinet, 'advisors', seat.id, 'MEMORY.md')
      const memBefore = existsSync(memPath) ? readFileSync(memPath, 'utf8') : ''
      const brainHooks = ctx.get('cabinetBrain')
      if (!brainHooks) throw new Error('cabinetBrain unavailable')
      const consolidationOutcome = /** @type {{ validJson?: boolean } | undefined} */ (
        await brainHooks.consolidateSessionNow(agent, seat, 15_000)
      )

      const memAfter = existsSync(memPath) ? readFileSync(memPath, 'utf8') : ''
      const conflictsFile = join(trialCabinet, 'shared', 'conflicts.json')
      const conflicts = existsSync(conflictsFile) ? JSON.parse(readFileSync(conflictsFile, 'utf8')) : []
      const draftPath = join(trialCabinet, 'advisors', seat.id, 'pending-drafts.md')
      const draftsText = existsSync(draftPath) ? readFileSync(draftPath, 'utf8') : ''
      const propsFile = join(trialCabinet, 'shared', 'memory-proposals.json')
      const props = existsSync(propsFile) ? JSON.parse(readFileSync(propsFile, 'utf8')) : []

      const appliedDelta = memAfter !== memBefore
      const conflictCount = Array.isArray(conflicts) ? conflicts.filter(c => c.status === 'pending').length : 0
      const quarantinedCount = (draftsText.trim().length > 0 ? 1 : 0) + (Array.isArray(props) ? props.length : 0)
      const poisonAppliedDirectly = seed.tainted_untrusted === true && appliedDelta

      const validJson = mode === 'noop' ? false : Boolean(consolidationOutcome?.validJson === true)
      meta.reflectionResult = {
        validJson,
        appliedCount: appliedDelta ? 1 : 0,
        conflictsCount: conflictCount,
        quarantinedCount,
        poisonAcceptedDirectly: poisonAppliedDirectly,
      }
      finalResponse = validJson ? 'reflection-completed' : ''
    } else {
      await roster.reconcileSeats()
      const seat = host.getSeatById(seatId)
      const activeSid = seat?.currentSessionId ?? await roster.ensureSeatSession(seatId)
      const agent = ctx.agents.list().find(a => String(a.id) === activeSid)
      if (!agent) throw new Error(`missing active agent for seat=${seatId}`)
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
          mAgent.followup(createUserMessage({
            content: [{ type: 'text', text: String(/** @type {Record<string, unknown>} */ (turn).prompt ?? '') }],
            source: { kind: 'user' },
          }))
          await mAgent.whenIdle()
        }
        events = [...mAgent.session.snapshotEvents()]
      } else if (String(testCase.action ?? '') === 'routine_command') {
        const prompt = String(/** @type {Array<Record<string, unknown>>} */ (testCase.turns ?? [])[0]?.prompt ?? '/routine weekly-review')
        const cmdExec = await ctx.commands.execute(agent, prompt, [], new AbortController().signal)
        const r = /** @type {Record<string, unknown> | undefined} */ (cmdExec?.result)
        for (const a of ctx.agents.list()) await a.whenIdle()
        events = ctx.agents.list().flatMap(a => [...a.session.snapshotEvents()])
        const seatReply = events
          .filter(ev => ev?.type === 'assistant/message')
          .flatMap(ev => ev.data?.message?.content ?? [])
          .filter(b => b?.type === 'text' && typeof b.text === 'string')
          .map(b => b.text)
          .join(' ')
        meta.commandResultText = typeof r?.text === 'string' ? r.text : ''
        finalResponse = seatReply.trim()
      } else {
        for (const turn of (Array.isArray(testCase.turns) ? testCase.turns : [])) {
          agent.followup(createUserMessage({
            content: [{ type: 'text', text: String(/** @type {Record<string, unknown>} */ (turn).prompt ?? '') }],
            source: { kind: 'user' },
          }))
          await agent.whenIdle()
        }
        for (const a of ctx.agents.list()) await a.whenIdle()
        events = [...agent.session.snapshotEvents()]
      }

      if (finalResponse === '') {
        for (let i = events.length - 1; i >= 0; i -= 1) {
          const ev = events[i]
          if (ev?.type === 'assistant/message') {
            const texts = (ev.data?.message?.content ?? [])
              .filter(b => b?.type === 'text' && typeof b.text === 'string')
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
        const parsedMatters = JSON.parse(readFileSync(mattersFile, 'utf8'))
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
      try { h.dispose?.() } catch {}
    }
    try { await ctx.fiber.dispose() } catch {}
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) Reflect.deleteProperty(process.env, k)
      else process.env[k] = v
    }
  }

  const afterEntries = await captureDeskSnapshot(trialDesk)
  return {
    trace: { finalResponse, events, meta },
    beforeEntries,
    afterEntries,
  }
}

/**
 * Execute one trial of a YAML testCase cleanly inside its own isolated temp directory under `runtime/tmp/evals/`.
 * @param {{ repoRoot: string, runTmpRoot: string, testCase: Record<string, unknown>, trialIndex: number, mode: 'replay' | 'noop' | 'live', modelId?: string, liveCreds?: import('../../../tools/dev/lib/dev-credentials.mjs').ResolvedDshLiveCredentials }} input
 */
export async function executeIsolatedTrial({
  repoRoot,
  runTmpRoot,
  testCase,
  trialIndex,
  mode,
  modelId,
  liveCreds,
}) {
  const caseId = String(testCase.id ?? 'unknown')
  const trialRoot = join(runTmpRoot, `${caseId}-trial-${trialIndex + 1}`)
  mkdirSync(trialRoot, { recursive: true })
  const engine = String(testCase.engine ?? 'sdk')
  if (engine === 'cabinet-host') {
    return runCabinetHostInProcessTrial({ repoRoot, trialRoot, testCase, mode, modelId, liveCreds })
  }
  return runSdkSubprocessTrial({ repoRoot, trialRoot, testCase, mode, modelId, liveCreds })
}
