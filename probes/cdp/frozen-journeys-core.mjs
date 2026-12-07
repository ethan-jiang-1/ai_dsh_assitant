/**
 * Keyless frozen-replay CDP probe core helpers (`TE-S3` / `AC-06`).
 *
 * Pure ESM Node built-ins + repo-internal tmp helper only:
 * - Synthesizes valid v4 projected session JSONL fixtures for child Matter/seat turns
 *   without live API keys (`@deepseek-ai/dsh-llm-replay`).
 * - Builds isolated `--patch` overlays over `probeHome` with uncompressed JSONL
 *   (`compression: 'none'`) so disk persistence and session call ledger are inspectable.
 * - Verifies BOTH frontend state expectations (returned to caller) and persisted disk +
 *   session `.jsonl` consumption counts (`verifyFrozenJourneyDiskAndLogs`).
 */
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Build a minimal assistant text response as `StreamChunk[]` for `@deepseek-ai/dsh-llm-replay`.
 * @param {string} text
 * @returns {Array<Record<string, unknown>>}
 */
export function buildReplayTextChunks(text) {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'usage', usage: { inputTokens: 16, outputTokens: Math.max(4, text.length) } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

/**
 * Build an assistant tool-call response as `StreamChunk[]` for `@deepseek-ai/dsh-llm-replay`.
 * @param {string} callId
 * @param {string} name
 * @param {Record<string, unknown>} args
 * @param {string} [preludeText]
 * @returns {Array<Record<string, unknown>>}
 */
export function buildReplayToolCallChunks(callId, name, args, preludeText) {
  /** @type {Array<Record<string, unknown>>} */
  const chunks = []
  let index = 0
  if (typeof preludeText === 'string' && preludeText.length > 0) {
    chunks.push(
      { type: 'block-start', index, blockType: 'text' },
      { type: 'text-delta', index, text: preludeText },
      { type: 'block-end', index, block: { type: 'text', text: preludeText } },
    )
    index += 1
  }
  const serializedArgs = JSON.stringify(args)
  chunks.push(
    { type: 'block-start', index, blockType: 'tool-call' },
    { type: 'tool-call-delta', index, id: callId, name, argumentsDelta: serializedArgs },
    { type: 'block-end', index, block: { type: 'tool-call', id: callId, name, arguments: serializedArgs } },
    { type: 'usage', usage: { inputTokens: 20, outputTokens: 18 } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  )
  return chunks
}

/**
 * Extract display text and serialized chunks into a v4 projected `assistant/message` row.
 * @param {Array<Record<string, unknown>>} chunks
 * @param {number} step
 * @returns {{ content: Array<Record<string, unknown>>, stream: Array<Record<string, unknown>>, toolCalls: Array<{ id: string, name: string, arguments: string }> }}
 */
function materializeAssistantStep(chunks, step) {
  /** @type {Array<Record<string, unknown>>} */
  const content = []
  /** @type {Array<{ id: string, name: string, arguments: string }>} */
  const toolCalls = []
  const stream = chunks.map((chunk, idx) => ({
    type: 'chunk',
    time: 1_788_699_415_000 + step * 100 + idx,
    chunk,
  }))
  for (const chunk of chunks) {
    if (chunk.type !== 'block-end' || typeof chunk.block !== 'object' || chunk.block === null) continue
    const block = /** @type {Record<string, unknown>} */ (chunk.block)
    content.push(block)
    if (block.type === 'tool-call' && typeof block.id === 'string' && typeof block.name === 'string') {
      toolCalls.push({
        id: block.id,
        name: block.name,
        arguments: typeof block.arguments === 'string' ? block.arguments : '{}',
      })
    }
  }
  return { content, stream, toolCalls }
}

/**
 * Emit a valid v4 projected JSONL session log accepted by `@deepseek-ai/dsh-llm-replay` (`childFiles`).
 * Projected rows omit `seq` and `time` so `parseSessionFixture` completes envelopes cleanly.
 * @param {{ id: string, createdAt: number, calls: Array<Array<Record<string, unknown>>>, provider?: string, model?: string }} input
 * @returns {string}
 */
export function buildProjectedChildSessionJsonl({
  id,
  createdAt,
  calls,
  provider = 'deepseek-official',
  model = 'deepseek-flash',
}) {
  const lines = [
    JSON.stringify({
      type: 'session',
      version: 4,
      id: `{{session:${id}}}`,
      createdAt,
      cwd: '{{cwd}}',
      isSeeded: false,
      delegationDepth: 0,
    }),
    JSON.stringify({ type: 'turn/start', data: { turn: 1 } }),
  ]
  for (let i = 0; i < calls.length; i += 1) {
    const step = i + 1
    const msgId = `{{message:${id}-a-${step}}}`
    const { content, stream, toolCalls } = materializeAssistantStep(calls[i], step)
    lines.push(JSON.stringify({ type: 'step/start', data: { turn: 1, step } }))
    lines.push(JSON.stringify({
      type: 'assistant/message',
      data: {
        turn: 1,
        step,
        message: {
          role: 'assistant',
          content,
          source: { kind: 'model', provider, model },
          id: msgId,
        },
        usage: { inputTokens: 16, outputTokens: 12 },
        stream,
      },
      surfaceOp: 'append',
    }))
    for (const tc of toolCalls) {
      lines.push(JSON.stringify({
        type: 'tool/call',
        data: { turn: 1, step, callId: tc.id, name: tc.name, arguments: tc.arguments },
      }))
      lines.push(JSON.stringify({
        type: 'tool/result',
        data: {
          turn: 1,
          step,
          message: {
            role: 'tool',
            source: { kind: 'tool', callId: tc.id },
            toolCallId: tc.id,
            content: [{ type: 'text', text: 'ok' }],
            isError: false,
            id: `{{message:${id}-tr-${tc.id}}}`,
          },
        },
        surfaceOp: 'append',
      }))
    }
    lines.push(JSON.stringify({ type: 'step/end', data: { turn: 1, step } }))
  }
  lines.push(JSON.stringify({ type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } }))
  return `${lines.join('\n')}\n`
}

/**
 * Build a Cordis `--patch` JSON-compatible overlay array for keyless frozen replay Web probes.
 * @param {{ probeHome: string, primaryScriptPath: string, childFiles: string[], provider?: string, model?: string }} input
 * @returns {Array<Record<string, unknown>>}
 */
export function buildFrozenReplayPatch({
  probeHome,
  primaryScriptPath,
  childFiles,
  provider = 'deepseek-official',
  model = 'deepseek-flash',
}) {
  return [
    { id: 'llm-deepseek', disabled: true },
    { id: 'llm-deepseek-account', disabled: true },
    { id: 'session-title-llm', disabled: true },
    {
      id: 'session-persistence-jsonl',
      config: {
        root: join(probeHome, 'sessions'),
        compression: 'none',
      },
    },
    {
      id: 'storage-json',
      config: {
        root: join(probeHome, 'storages'),
      },
    },
    {
      id: 'agent-default-model',
      config: {
        provider,
        model,
      },
    },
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
                    id: model,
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
  ]
}

/**
 * Prepare an isolated DSH probe home inside `runtime/tmp/...` reusing preinstalled
 * bundle dependencies from `runtime/harness-home/profiles/dev/node_modules` without mutating dev home.
 * @param {{ repoRoot: string, probeHome: string, routines: Array<Record<string, unknown>>, memoryProposals: Array<Record<string, unknown>>, deliverable: { dirName: string, readmeMd: string, reportMd: string, verifyJson: Record<string, unknown>, inboxCsvName: string, inboxCsvText: string } }} input
 * @returns {{ ok: true, profileDir: string, dataDir: string, deskDir: string } | { ok: false, blockedReason: string }}
 */
export function prepareIsolatedProbeHome({ repoRoot, probeHome, routines, memoryProposals, deliverable }) {
  const sourceProfile = join(repoRoot, 'runtime', 'harness-home', 'profiles', 'dev')
  const sourcePkg = join(sourceProfile, 'package.json')
  const sourceNodeModules = join(sourceProfile, 'node_modules')
  if (!existsSync(sourcePkg) || !existsSync(sourceNodeModules)) {
    return {
      ok: false,
      blockedReason: 'missing runtime/harness-home/profiles/dev — run `bash tools/dev/setup.sh` first',
    }
  }

  const profileDir = join(probeHome, 'profiles', 'dev')
  mkdirSync(profileDir, { recursive: true })
  copyFileSync(sourcePkg, join(profileDir, 'package.json'))
  const sourceLock = join(sourceProfile, 'pnpm-lock.yaml')
  if (existsSync(sourceLock)) copyFileSync(sourceLock, join(profileDir, 'pnpm-lock.yaml'))
  const dstModules = join(profileDir, 'node_modules')
  if (!existsSync(dstModules)) symlinkSync(sourceNodeModules, dstModules, 'junction')
  const replayLink = join(sourceNodeModules, '@deepseek-ai', 'dsh-llm-replay')
  const vendorReplay = join(repoRoot, 'vendor', 'dsh', 'packages', 'test-support', 'llm-replay')
  if (!existsSync(replayLink) && existsSync(vendorReplay)) {
    mkdirSync(join(sourceNodeModules, '@deepseek-ai'), { recursive: true })
    symlinkSync(vendorReplay, replayLink, 'junction')
  }
  if (!existsSync(replayLink)) {
    return {
      ok: false,
      blockedReason: 'missing @deepseek-ai/dsh-llm-replay in profile node_modules and vendor/dsh',
    }
  }

  writeFileSync(join(profileDir, 'cordis.yml'), '[]\n', 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n', 'utf8')

  const dataDir = join(probeHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  mkdirSync(join(dataDir, 'shared'), { recursive: true })
  mkdirSync(join(deskDir, 'inbox'), { recursive: true })
  const delivDir = join(deskDir, 'deliverables', deliverable.dirName)
  mkdirSync(delivDir, { recursive: true })

  writeFileSync(join(dataDir, 'shared', 'routines.json'), `${JSON.stringify(routines, null, 2)}\n`, 'utf8')
  writeFileSync(join(dataDir, 'shared', 'memory-proposals.json'), `${JSON.stringify(memoryProposals, null, 2)}\n`, 'utf8')
  writeFileSync(join(deskDir, 'inbox', deliverable.inboxCsvName), deliverable.inboxCsvText, 'utf8')
  writeFileSync(join(delivDir, 'README.md'), deliverable.readmeMd, 'utf8')
  writeFileSync(join(delivDir, 'report.md'), deliverable.reportMd, 'utf8')
  writeFileSync(join(delivDir, 'verify.json'), `${JSON.stringify(deliverable.verifyJson, null, 2)}\n`, 'utf8')

  return { ok: true, profileDir, dataDir, deskDir }
}

/**
 * Recursively scan uncompressed JSONL session files and tally persisted `assistant/message` counts,
 * Step-1 `[Turn Intent Guidance]` injections (`BUG-392`), and late `answer_to_pending_question` replies (`BUG-393`).
 * @param {string} sessionsRoot
 * @returns {{
 *   totalFiles: number,
 *   totalAssistantCalls: number,
 *   step1TurnIntentSessions: string[],
 *   pendingQuestionReplySessions: string[],
 *   sessions: Array<{ file: string, sessionId: string, assistantCalls: number, hasStep1TurnIntent: boolean, hasPendingQuestionReply: boolean }>
 * }}
 */
export function countPersistedReplayTurns(sessionsRoot) {
  /** @type {Array<{ file: string, sessionId: string, assistantCalls: number, hasStep1TurnIntent: boolean, hasPendingQuestionReply: boolean }>} */
  const sessions = []
  if (!existsSync(sessionsRoot)) {
    return { totalFiles: 0, totalAssistantCalls: 0, step1TurnIntentSessions: [], pendingQuestionReplySessions: [], sessions }
  }
  const stack = [sessionsRoot]
  while (stack.length > 0) {
    const dir = stack.pop()
    if (dir === undefined) continue
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      const stat = lstatSync(full)
      if (stat.isDirectory()) {
        stack.push(full)
      } else if (entry.endsWith('.jsonl')) {
        const lines = readFileSync(full, 'utf8').split(/\r?\n/u).filter(Boolean)
        let sessionId = entry
        let assistantCalls = 0
        let hasStep1TurnIntent = false
        let hasPendingQuestionReply = false
        for (const [idx, line] of lines.entries()) {
          try {
            const parsed = JSON.parse(line)
            if (idx === 0 && parsed?.type === 'session' && typeof parsed.id === 'string') {
              sessionId = parsed.id
            }
            if (parsed?.type === 'user/message') {
              const rawMsg = JSON.stringify(parsed.data ?? '')
              if (assistantCalls === 0 && rawMsg.includes('[Turn Intent Guidance]')) {
                hasStep1TurnIntent = true
              }
              if (parsed.data?.source?.kind === 'user-question-reply' || rawMsg.includes('answer_to_pending_question')) {
                hasPendingQuestionReply = true
              }
            }
            if (parsed?.type === 'assistant/message') {
              assistantCalls += 1
            }
          } catch {
            // Skip malformed line; reported naturally via missing count
          }
        }
        sessions.push({ file: full, sessionId, assistantCalls, hasStep1TurnIntent, hasPendingQuestionReply })
      }
    }
  }
  const totalAssistantCalls = sessions.reduce((acc, item) => acc + item.assistantCalls, 0)
  const step1TurnIntentSessions = sessions.filter(s => s.hasStep1TurnIntent).map(s => s.sessionId)
  const pendingQuestionReplySessions = sessions.filter(s => s.hasPendingQuestionReply).map(s => s.sessionId)
  return { totalFiles: sessions.length, totalAssistantCalls, step1TurnIntentSessions, pendingQuestionReplySessions, sessions }
}

/**
 * Verify backend disk files and persisted session JSONL replay consumption after CDP journeys finish.
 * @param {{
 *   probeHome: string,
 *   expectedMatterTitle: string,
 *   expectedMatterStatus: string,
 *   expectedMemoryBullet: string,
 *   expectedProposalId: string,
 *   expectedRoutineId: string,
 *   expectedDeliverableDirName: string,
 *   expectedExactAssistantCalls: number,
 *   expectedMinSessions: number,
 *   requireTurnIntentGuidanceOnStep1?: boolean,
 *   requireAnswerToPendingQuestion?: boolean,
 * }} input
 * @returns {{ ok: boolean, problems: string[], summary: Record<string, unknown> }}
 */
export function verifyFrozenJourneyDiskAndLogs({
  probeHome,
  expectedMatterTitle,
  expectedMatterStatus,
  expectedMemoryBullet,
  expectedProposalId,
  expectedRoutineId,
  expectedDeliverableDirName,
  expectedExactAssistantCalls,
  expectedMinSessions,
  requireTurnIntentGuidanceOnStep1 = false,
  requireAnswerToPendingQuestion = false,
}) {
  /** @type {string[]} */
  const problems = []
  const dataDir = join(probeHome, 'cabinet')
  const mattersFile = join(dataDir, 'shared', 'matters.json')
  const userMdFile = join(dataDir, 'USER.md')
  const proposalsFile = join(dataDir, 'shared', 'memory-proposals.json')
  const routinesFile = join(dataDir, 'shared', 'routines.json')
  const verifyFile = join(dataDir, 'desk', 'deliverables', expectedDeliverableDirName, 'verify.json')

  /** @type {Array<Record<string, unknown>>} */
  let matters = []
  if (!existsSync(mattersFile)) {
    problems.push(`missing matters.json: ${mattersFile}`)
  } else {
    try {
      const parsed = JSON.parse(readFileSync(mattersFile, 'utf8'))
      matters = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.matters) ? parsed.matters : [])
      const match = matters.find(m => m?.title === expectedMatterTitle)
      if (!match) {
        problems.push(`matters.json missing matter titled "${expectedMatterTitle}"`)
      } else if (match.status !== expectedMatterStatus) {
        problems.push(`matter "${expectedMatterTitle}" status=${String(match.status)}, expected ${expectedMatterStatus}`)
      }
    } catch (err) {
      problems.push(`matters.json invalid JSON: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const userMd = existsSync(userMdFile) ? readFileSync(userMdFile, 'utf8') : ''
  if (!userMd.includes(expectedMemoryBullet)) {
    problems.push(`USER.md missing confirmed memory bullet: "${expectedMemoryBullet}"`)
  }

  /** @type {Array<Record<string, unknown>>} */
  let proposals = []
  if (!existsSync(proposalsFile)) {
    problems.push(`missing memory-proposals.json: ${proposalsFile}`)
  } else {
    try {
      const parsed = JSON.parse(readFileSync(proposalsFile, 'utf8'))
      proposals = Array.isArray(parsed) ? parsed : []
      const prop = proposals.find(p => p?.id === expectedProposalId)
      if (!prop) problems.push(`memory-proposals.json missing id=${expectedProposalId}`)
      else if (prop.status !== 'applied') problems.push(`proposal ${expectedProposalId} status=${String(prop.status)}, expected applied`)
    } catch (err) {
      problems.push(`memory-proposals.json invalid JSON: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** @type {Array<Record<string, unknown>>} */
  let routines = []
  if (!existsSync(routinesFile)) {
    problems.push(`missing routines.json: ${routinesFile}`)
  } else {
    try {
      const parsed = JSON.parse(readFileSync(routinesFile, 'utf8'))
      routines = Array.isArray(parsed) ? parsed : []
      const r = routines.find(item => item?.id === expectedRoutineId)
      if (!r) {
        problems.push(`routines.json missing id=${expectedRoutineId}`)
      } else {
        if (r.enabled !== true) problems.push(`routine ${expectedRoutineId} enabled=${String(r.enabled)}, expected true`)
        if (typeof r.lastRunAt !== 'string' || r.lastRunAt.length === 0) {
          problems.push(`routine ${expectedRoutineId} missing lastRunAt after manual run`)
        }
        if (r.lastStatus !== 'ok') {
          problems.push(`routine ${expectedRoutineId} lastStatus=${String(r.lastStatus)}, expected ok`)
        }
      }
    } catch (err) {
      problems.push(`routines.json invalid JSON: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  if (!existsSync(verifyFile)) {
    problems.push(`missing deliverable verify.json: ${verifyFile}`)
  }

  const ledger = countPersistedReplayTurns(join(probeHome, 'sessions'))
  const activeSessions = ledger.sessions.filter(s => s.assistantCalls > 0)
  if (activeSessions.length < expectedMinSessions) {
    problems.push(`persisted session logs had ${activeSessions.length} active session(s), expected >= ${expectedMinSessions}`)
  }
  if (ledger.totalAssistantCalls !== expectedExactAssistantCalls) {
    problems.push(`persisted assistant/message calls=${ledger.totalAssistantCalls}, expected exact replay budget ${expectedExactAssistantCalls}`)
  }
  if (requireTurnIntentGuidanceOnStep1 && ledger.step1TurnIntentSessions.length === 0) {
    problems.push('persisted session logs missing Step-1 [Turn Intent Guidance] user/message before first assistant/message (BUG-392)')
  }
  if (requireAnswerToPendingQuestion && ledger.pendingQuestionReplySessions.length === 0) {
    problems.push('persisted session logs missing answer_to_pending_question reply after timed ask_user_question submit (BUG-393)')
  }

  return {
    ok: problems.length === 0,
    problems,
    summary: {
      mattersCount: matters.length,
      proposalsApplied: proposals.filter(p => p?.status === 'applied').length,
      routinesCount: routines.length,
      sessionFiles: ledger.totalFiles,
      activeSessions: activeSessions.length,
      totalAssistantCalls: ledger.totalAssistantCalls,
      step1TurnIntentSessions: ledger.step1TurnIntentSessions.length,
      pendingQuestionReplySessions: ledger.pendingQuestionReplySessions.length,
    },
  }
}

/** @param {number} ms */
export function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Explicit return contract for `launchFrozenCdpPage` so `tsc -p tsconfig.scripts.strict.json`
 * catches any caller/provider drift (e.g. a missing `settle()` cleanup method) at `--noEmit` time.
 * @typedef {{
 *   evaluate: (expression: string, awaitPromise?: boolean) => Promise<unknown>,
 *   waitFor: (predicateJs: string, label: string, timeoutMs?: number) => Promise<unknown>,
 *   click: (selector: string, label?: string) => Promise<void>,
 *   submitComposerPrompt: (selector: string, text: string) => Promise<void>,
 *   pressShortcut: (spec: { code: string, key: string, primary?: boolean, alt?: boolean, shift?: boolean }) => Promise<void>,
 *   reload: () => Promise<void>,
 *   consoleProblems: string[],
 *   exceptions: string[],
 *   close: () => Promise<void>,
 *   settle: () => Promise<void>,
 * }} FrozenCdpPage
 */

/**
 * Console degradation warning tripwire aligned with `vendor/dsh/apps/web/tests/scaffold.ts` `watchConsole`:
 * optional plugin boot failures (`web boot: warning`) and silent WebSocket self-healing
 * (`connection lost`, `gap repair`, `discontinuous`) must fail CDP runs rather than pass green.
 */
export const CONSOLE_DEGRADATION_WARNING_RE = /connection lost|gap repair|discontinuous|web boot: warning/i

/**
 * Classify a CDP `Runtime.consoleAPICalled` event into `'error' | 'degradation-warning' | null`.
 * @param {string} type
 * @param {string} text
 * @returns {'error' | 'degradation-warning' | null}
 */
export function classifyConsoleEvent(type, text) {
  if (type === 'error') return 'error'
  if (type === 'warning' && CONSOLE_DEGRADATION_WARNING_RE.test(String(text ?? ''))) {
    return 'degradation-warning'
  }
  return null
}

/**
 * Remove only `connection lost` warnings emitted during an intentional `Page.reload()` window.
 * Earlier warnings and all `gap repair` / `discontinuous` / `web boot: warning` entries remain fatal.
 * Mirrors `vendor/dsh/apps/web/tests/scaffold.ts` `acknowledgeReloadConnectionLoss`.
 * @param {string[]} consoleProblems
 * @param {number} warningStart
 */
export function acknowledgeReloadConnectionLoss(consoleProblems, warningStart) {
  const start = Math.max(0, Math.min(consoleProblems.length, warningStart))
  const reloadTail = consoleProblems.splice(start)
  for (const entry of reloadTail) {
    if (!/^console\.warn:\s*.*connection lost/i.test(entry)) {
      consoleProblems.push(entry)
    }
  }
}

/**
 * Build a browser preload script that anchors `Date` to `anchorEpochMs` while still advancing
 * with real elapsed wall time (leaving native `setTimeout`/`setInterval` intact so timers &
 * polling remain real). Prevents midnight/date-bucket drift in frozen CDP journeys.
 * @param {number} anchorEpochMs
 * @returns {string}
 */
export function buildPinnedClockScript(anchorEpochMs) {
  const anchor = Number(anchorEpochMs)
  if (!Number.isFinite(anchor)) throw new Error(`invalid anchorEpochMs: ${String(anchorEpochMs)}`)
  return `(() => {
    const NativeDate = Date
    const realStart = NativeDate.now()
    const anchor = ${JSON.stringify(anchor)}
    const nowMs = () => anchor + (NativeDate.now() - realStart)
    function PinnedDate(...args) {
      if (!(this instanceof PinnedDate)) return new NativeDate(nowMs()).toString()
      if (args.length === 0) return new NativeDate(nowMs())
      return new NativeDate(...args)
    }
    PinnedDate.prototype = NativeDate.prototype
    Object.setPrototypeOf(PinnedDate, NativeDate)
    PinnedDate.now = nowMs
    PinnedDate.parse = NativeDate.parse
    PinnedDate.UTC = NativeDate.UTC
    globalThis.Date = PinnedDate
  })()`
}

/**
 * Minimal Promise-capable CDP WebSocket page controller matching Chrome 153 headless flags
 * established in `webui-shots.mjs` (group cleanup, `--no-proxy-server`, `--crash-dumps-dir`).
 * @param {{ chromeBin: string, url: string, userDataDir: string, lang?: string, viewport?: { width: number, height: number }, bootTimeoutMs?: number, pinnedClockEpochMs?: number }} options
 * @returns {Promise<FrozenCdpPage>}
 */
export async function launchFrozenCdpPage({
  chromeBin,
  url,
  userDataDir,
  lang = 'zh-CN',
  viewport = { width: 1280, height: 900 },
  bootTimeoutMs = 30_000,
  pinnedClockEpochMs,
}) {
  mkdirSync(userDataDir, { recursive: true })
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-proxy-server',
    `--lang=${lang}`,
    `--user-data-dir=${userDataDir}`,
    `--crash-dumps-dir=${userDataDir}`,
    `--window-size=${viewport.width},${viewport.height}`,
    '--remote-allow-origins=*',
    '--remote-debugging-port=0',
    url,
  ]

  const proc = spawn(chromeBin, args, { env: process.env, detached: true })
  let chromeStderr = ''
  proc.stderr?.on('data', chunk => {
    chromeStderr = (chromeStderr + String(chunk)).slice(-4000)
  })

  /** @type {WebSocket | undefined} */
  let socket
  /** @type {Map<number, (msg: Record<string, unknown>) => void>} */
  const pending = new Map()
  let nextId = 0
  /** @type {string[]} */
  const consoleProblems = []
  /** @type {string[]} */
  const exceptions = []

  const close = async () => {
    try { socket?.close() } catch {}
    const killGroup = (/** @type {NodeJS.Signals} */ sig) => {
      if (proc.pid !== undefined) {
        try { process.kill(-proc.pid, sig) } catch {}
      }
    }
    killGroup('SIGTERM')
    await new Promise(resolve => {
      const timer = setTimeout(() => resolve(undefined), 3000)
      proc.once('exit', () => { clearTimeout(timer); resolve(undefined) })
    })
    killGroup('SIGKILL')
    try { rmSync(userDataDir, { recursive: true, force: true }) } catch {}
  }

  /** @param {string} method @param {Record<string, unknown>} [params] */
  const send = (method, params = {}) => {
    const id = ++nextId
    return new Promise((resolve) => {
      pending.set(id, resolve)
      socket?.send(JSON.stringify({ id, method, params }))
    })
  }

  /** @param {string} expression @param {boolean} [awaitPromise] */
  const evaluate = async (expression, awaitPromise = false) => {
    const resp = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise })
    if (resp?.error) throw new Error(`CDP error: ${JSON.stringify(resp.error)}`)
    const details = resp?.result?.exceptionDetails
    if (details) {
      const msg = details.exception?.description ?? details.text ?? JSON.stringify(details)
      throw new Error(`CDP page exception: ${String(msg)}`)
    }
    return resp?.result?.result?.value
  }

  /**
   * Poll browser condition inside JS using real-time waits.
   * @param {string} predicateJs
   * @param {string} label
   * @param {number} [timeoutMs]
   */
  const waitFor = async (predicateJs, label, timeoutMs = 15_000) => {
    const deadline = Date.now() + timeoutMs
    let lastErr
    while (Date.now() < deadline) {
      try {
        const res = await evaluate(`(() => { ${predicateJs} })()`, false)
        if (res) return res
      } catch (err) {
        lastErr = err
      }
      await delay(150)
    }
    throw new Error(`CDP timeout waiting for "${label}" after ${timeoutMs}ms${lastErr ? ` (last error: ${String(lastErr)})` : ''}`)
  }

  /**
   * Click the first matching DOM element reliably via mouse event coordinates or DOM `.click()`.
   * @param {string} selector
   * @param {string} [label]
   */
  const click = async (selector, label = selector) => {
    await waitFor(`return Boolean(document.querySelector(${JSON.stringify(selector)}))`, `selector ${label}`)
    const ok = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)})
      if (!el) return false
      el.scrollIntoView({ block: 'center', inline: 'center' })
      el.click()
      return true
    })()`, false)
    if (!ok) throw new Error(`click failed for ${label}`)
  }

  /**
   * Submit one prompt through the composer, verifying every step instead of assuming it worked.
   *
   * The native composer is a Lexical contenteditable whose send button stays disabled until the editor
   * state updates, and focusing it right after a view transition can race the transition. A single
   * `Input.insertText` + click therefore succeeds or silently no-ops depending on timing (BUG-094).
   * This helper retries the whole focus → insert → verify → submit cycle and fails loud instead of
   * leaving a journey waiting 20s for a card that will never appear.
   * @param {string} selector
   * @param {string} text
   */
  const submitComposerPrompt = async (selector, text) => {
    await waitFor(`return Boolean(document.querySelector(${JSON.stringify(selector)}))`, `composer ${selector}`)
    const deadline = Date.now() + 8_000
    let lastDiagnostic = 'no attempt recorded'
    while (Date.now() < deadline) {
      const rect = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        if (!el) return null
        el.scrollIntoView({ block: 'center', inline: 'center' })
        const r = el.getBoundingClientRect()
        return { x: Math.round(r.left + Math.max(8, r.width / 2)), y: Math.round(r.top + Math.max(8, r.height / 2)) }
      })()`, false)
      if (rect === null) { await delay(120); continue }
      const pt = /** @type {{ x: number, y: number }} */ (rect)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
      await delay(140)

      // Focus through the DOM as well: a lost pointer focus is the failure this retry exists for.
      await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        if (!el) return false
        el.focus()
        const sel = window.getSelection()
        if (sel) {
          const range = document.createRange()
          range.selectNodeContents(el)
          range.collapse(false)
          sel.removeAllRanges()
          sel.addRange(range)
        }
        return document.activeElement === el
      })()`, false)
      await delay(120)

      // Clear any residue, then insert. `Input.insertText` is the primary path; execCommand is the
      // fallback for an editor that dropped the synthesized composition event.
      await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        if (!el) return false
        el.focus()
        document.execCommand('selectAll', false)
        document.execCommand('delete', false)
        return true
      })()`, false)
      await send('Input.insertText', { text })
      await delay(220)

      const landed = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        const want = ${JSON.stringify(text)}
        const got = (el && el.innerText) || ''
        if (got.includes(want)) return { ok: true, via: 'insertText' }
        el && el.focus()
        return { ok: false, got: got.slice(0, 80) }
      })()`, false)
      if (landed.ok !== true && landed.via === undefined) {
        await evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)})
          if (!el) return false
          el.focus()
          document.execCommand('insertText', false, ${JSON.stringify(text)})
          return true
        })()`, false)
        await delay(220)
      }

      const state = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        const got = (el && el.innerText) || ''
        const btn = document.querySelector('button[aria-label="发送消息"], button[aria-label="Send message"], button[aria-label="排队发送"], button[aria-label="Send"]')
        return { hasText: got.includes(${JSON.stringify(text)}), canSend: Boolean(btn && !btn.disabled) }
      })()`, false)
      lastDiagnostic = JSON.stringify(state)
      if (state.hasText !== true) { await delay(200); continue }

      if (state.canSend === true) {
        await evaluate(`(() => {
          const btn = document.querySelector('button[aria-label="发送消息"], button[aria-label="Send message"], button[aria-label="排队发送"], button[aria-label="Send"]')
          if (btn && !btn.disabled) { btn.click(); return true }
          return false
        })()`, false)
      } else {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
      }
      await delay(450)

      // Accepted means the composer released the draft; anything else retries the whole cycle.
      const cleared = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        const got = (el && el.innerText) || ''
        return { cleared: !got.includes(${JSON.stringify(text)}) }
      })()`, false)
      if (cleared.cleared === true) {
        if (process.env.DSH_PROBE_DEBUG === '1') console.error(`PROBE-DEBUG submit ok: ${text.slice(0, 24)}`)
        return
      }
      await delay(200)
    }
    throw new Error(`composer submit never took for ${selector} (last state ${lastDiagnostic})`)
  }

  /**
   * Dispatch a real CDP keyboard shortcut using the active platform's primary modifier
   * (`Meta` on macOS, `Ctrl` on Linux/Windows) plus optional `Alt` / `Shift`.
   * @param {{ code: string, key: string, primary?: boolean, alt?: boolean, shift?: boolean }} spec
   */
  const pressShortcut = async ({ code, key, primary = true, alt = false, shift = false }) => {
    const isMac = Boolean(await evaluate(`/mac/i.test(navigator.platform || navigator.userAgent || '')`, false))
    const modifiers = (alt ? 1 : 0) | (primary && !isMac ? 2 : 0) | (primary && isMac ? 4 : 0) | (shift ? 8 : 0)
    const vk = key === 'Escape' ? 27 : (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0)
    await send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      code,
      key,
      modifiers,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      code,
      key,
      modifiers,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    })
  }

  try {
    const browserWs = await new Promise((resolve, reject) => {
      let buf = ''
      const timer = setTimeout(() => reject(new Error(`Chrome DevTools URL timeout: ${chromeStderr.slice(-300)}`)), bootTimeoutMs)
      proc.stderr?.on('data', chunk => {
        buf += String(chunk)
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf)
        if (m) {
          clearTimeout(timer)
          resolve(m[1])
        }
      })
      proc.once('exit', code => {
        clearTimeout(timer)
        reject(new Error(`Chrome exited prematurely (${code}): ${chromeStderr.slice(-300)}`))
      })
    })
    const httpBase = String(browserWs).replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '')
    const targets = await (await fetch(`${httpBase}/json/list`)).json()
    const page = Array.isArray(targets) ? targets.find(t => t.type === 'page') : undefined
    if (!page?.webSocketDebuggerUrl) throw new Error('Chrome exposed no page target')

    socket = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket?.addEventListener('open', resolve)
      socket?.addEventListener('error', () => reject(new Error('CDP WebSocket failed to open')))
    })
    socket.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id !== undefined) {
        pending.get(msg.id)?.(msg)
        pending.delete(msg.id)
        return
      }
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (msg.params?.args ?? []).map((/** @type {{ value?: unknown, description?: string, type?: string }} */ a) => String(a.value ?? a.description ?? a.type ?? '')).join(' ')
        const kind = classifyConsoleEvent(String(msg.params?.type ?? ''), text)
        if (kind === 'error') {
          consoleProblems.push(text.slice(0, 300))
        } else if (kind === 'degradation-warning') {
          consoleProblems.push(`console.warn: ${text.slice(0, 280)}`)
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params?.exceptionDetails
        exceptions.push(String(details?.exception?.description ?? details?.text ?? 'exception').slice(0, 300))
      }
    })
    socket.addEventListener('close', () => {
      for (const resolve of pending.values()) resolve({ error: { message: 'CDP socket closed' } })
      pending.clear()
    })

    await send('Page.enable')
    await send('Runtime.enable')
    if (typeof pinnedClockEpochMs === 'number' && Number.isFinite(pinnedClockEpochMs)) {
      await send('Page.addScriptToEvaluateOnNewDocument', { source: buildPinnedClockScript(pinnedClockEpochMs) })
    }
    await send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setLocaleOverride', { locale: lang })
    await send('Emulation.setUserAgentOverride', { acceptLanguage: `${lang},${lang.split('-')[0]};q=0.9,en;q=0.8` })

    const reload = async () => {
      const warningStart = consoleProblems.length
      await send('Page.reload', {})
      await delay(400)
      await waitFor('return document.readyState === "complete" && (document.querySelectorAll("*").length > 10)', 'reloaded document boot', bootTimeoutMs)
      acknowledgeReloadConnectionLoss(consoleProblems, warningStart)
    }

    await waitFor('return document.readyState === "complete" && (document.querySelectorAll("*").length > 10)', 'initial document boot', bootTimeoutMs)
    return {
      evaluate,
      waitFor,
      click,
      reload,
      submitComposerPrompt,
      pressShortcut,
      consoleProblems,
      exceptions,
      close,
      settle: close,
    }
  } catch (err) {
    await close()
    throw err
  }
}
