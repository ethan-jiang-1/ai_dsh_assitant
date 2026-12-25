/**
 * Keyless frozen-replay CDP probe core helpers (`TE-S3` / `AC-06`).
 *
 * Pure TypeScript Node built-ins only:
 * - Synthesizes valid v4 projected session JSONL fixtures for child Matter/seat turns
 *   without live API keys (`@deepseek-ai/dsh-llm-replay`).
 * - Builds isolated `--patch` overlays over `probeHome` with uncompressed JSONL
 *   (`compression: 'none'`) so disk persistence and session call ledger are inspectable.
 * - Verifies BOTH frontend state expectations (returned to caller) and persisted disk +
 *   session `.jsonl` consumption counts (`verifyFrozenJourneyDiskAndLogs`).
 */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchCdpBrowser, type CdpRequestRecord, type CdpSendResponse, type ColorSchemePreference } from './cdp-driver.ts'
import { asRecord, asRecordList } from './probe-utils.ts'

export interface ReplayChunk extends Record<string, unknown> {
  readonly type: string
}

export interface StagedDevProfileResult {
  readonly ok: true
  readonly profileDir: string
  readonly replayLinked: boolean
}

export interface BlockedProbeHomeResult {
  readonly ok: false
  readonly blockedReason: string
}

export interface PreparedIsolatedProbeHome extends StagedDevProfileResult {
  readonly dataDir: string
  readonly deskDir: string
}

export interface FrozenCdpPage {
  evaluate(expression: string, awaitPromise?: boolean): Promise<unknown>
  waitFor(predicateJs: string, label: string, timeoutMs?: number): Promise<unknown>
  click(selector: string, label?: string): Promise<void>
  submitComposerPrompt(selector: string, text: string): Promise<void>
  pressShortcut(spec: {
    readonly code: string
    readonly key: string
    readonly primary?: boolean
    readonly alt?: boolean
    readonly shift?: boolean
  }): Promise<void>
  reload(): Promise<void>
  setNetworkOffline(offline: boolean): Promise<CdpSendResponse>
  setColorScheme(scheme: ColorSchemePreference): Promise<CdpSendResponse>
  getNavigations(): number
  resetNavigations(): void
  captureScreenshot(): Promise<Buffer>
  send(method: string, params?: Record<string, unknown>): Promise<CdpSendResponse>
  readonly consoleProblems: string[]
  readonly exceptions: string[]
  readonly failedRequests: string[]
  readonly requests: CdpRequestRecord[]
  close(): Promise<void>
  settle(): Promise<void>
}

/**
 * Build a minimal assistant text response as `StreamChunk[]` for `@deepseek-ai/dsh-llm-replay`.
 */
export function buildReplayTextChunks(text: string): Record<string, unknown>[] {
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
 */
export function buildReplayToolCallChunks(
  callId: string,
  name: string,
  args: Readonly<Record<string, unknown>>,
  preludeText?: string,
): Record<string, unknown>[] {
  const chunks: Record<string, unknown>[] = []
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
 */
function materializeAssistantStep(
  chunks: readonly Record<string, unknown>[],
  step: number,
): {
  readonly content: Record<string, unknown>[]
  readonly stream: Record<string, unknown>[]
  readonly toolCalls: { readonly id: string; readonly name: string; readonly arguments: string }[]
} {
  const content: Record<string, unknown>[] = []
  const toolCalls: { readonly id: string; readonly name: string; readonly arguments: string }[] = []
  const stream = chunks.map((chunk, idx) => ({
    type: 'chunk',
    time: 1_788_699_415_000 + step * 100 + idx,
    chunk,
  }))
  for (const chunk of chunks) {
    if (chunk.type !== 'block-end') continue
    const block = asRecord(chunk.block)
    if (block === undefined) continue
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
 */
export function buildProjectedChildSessionJsonl({
  id,
  createdAt,
  calls,
  provider = 'deepseek-official',
  model = 'deepseek-flash',
}: {
  readonly id: string
  readonly createdAt: number
  readonly calls: readonly (readonly Record<string, unknown>[])[]
  readonly provider?: string
  readonly model?: string
}): string {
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
    const stepCalls = calls[i]
    if (stepCalls === undefined) continue
    const step = i + 1
    const msgId = `{{message:${id}-a-${step}}}`
    const { content, stream, toolCalls } = materializeAssistantStep(stepCalls, step)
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
 */
export function buildFrozenReplayPatch({
  probeHome,
  primaryScriptPath,
  childFiles,
  provider = 'deepseek-official',
  model = 'deepseek-flash',
}: {
  readonly probeHome: string
  readonly primaryScriptPath: string
  readonly childFiles: readonly string[]
  readonly provider?: string
  readonly model?: string
}): Record<string, unknown>[] {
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
 * Shared profile staging helper: clones `runtime/harness-home/profiles/dev` into `probeHome`
 * (reusing node_modules via junction). It only reads the dev profile — never writes back into
 * it; `bash tools/dev/setup.sh` provides the `@deepseek-ai/dsh-llm-replay` link.
 */
export function stageIsolatedDevProfile({
  repoRoot,
  probeHome,
  requireReplay = false,
}: {
  readonly repoRoot: string
  readonly probeHome: string
  readonly requireReplay?: boolean
}): StagedDevProfileResult | BlockedProbeHomeResult {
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
  const replayLinked = existsSync(replayLink)
  if (requireReplay && !replayLinked) {
    return {
      ok: false,
      blockedReason: 'missing @deepseek-ai/dsh-llm-replay in runtime/harness-home/profiles/dev/node_modules — run `bash tools/dev/setup.sh` first (the test world never writes back into the dev profile)',
    }
  }

  writeFileSync(join(profileDir, 'cordis.yml'), '[]\n', 'utf8')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n', 'utf8')
  return { ok: true, profileDir, replayLinked }
}

/**
 * Prepare an isolated DSH probe home inside `runtime/tmp/...` reusing preinstalled
 * bundle dependencies from `runtime/harness-home/profiles/dev/node_modules` without mutating dev home.
 */
export function prepareIsolatedProbeHome({
  repoRoot,
  probeHome,
  routines,
  memoryProposals,
  deliverable,
}: {
  readonly repoRoot: string
  readonly probeHome: string
  readonly routines: readonly Record<string, unknown>[]
  readonly memoryProposals: readonly Record<string, unknown>[]
  readonly deliverable: {
    readonly dirName: string
    readonly readmeMd: string
    readonly reportMd: string
    readonly verifyJson: Readonly<Record<string, unknown>>
    readonly inboxCsvName: string
    readonly inboxCsvText: string
  }
}): PreparedIsolatedProbeHome | BlockedProbeHomeResult {
  const staged = stageIsolatedDevProfile({ repoRoot, probeHome, requireReplay: true })
  if (!staged.ok) return staged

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

  return { ...staged, dataDir, deskDir }
}

/**
 * Recursively scan uncompressed JSONL session files and tally persisted `assistant/message` counts,
 * Step-1 `[Turn Intent Guidance]` injections (`BUG-392`), and late `answer_to_pending_question` replies (`BUG-393`).
 */
export function countPersistedReplayTurns(sessionsRoot: string): {
  readonly totalFiles: number
  readonly totalAssistantCalls: number
  readonly step1TurnIntentSessions: string[]
  readonly pendingQuestionReplySessions: string[]
  readonly approvalAsks: number
  readonly approvalAskSessions: string[]
  readonly sessions: {
    readonly file: string
    readonly sessionId: string
    readonly assistantCalls: number
    readonly hasStep1TurnIntent: boolean
    readonly hasPendingQuestionReply: boolean
    readonly approvalAsks: number
  }[]
} {
  const sessions: {
    readonly file: string
    readonly sessionId: string
    readonly assistantCalls: number
    readonly hasStep1TurnIntent: boolean
    readonly hasPendingQuestionReply: boolean
    readonly approvalAsks: number
  }[] = []
  if (!existsSync(sessionsRoot)) {
    return {
      totalFiles: 0,
      totalAssistantCalls: 0,
      step1TurnIntentSessions: [],
      pendingQuestionReplySessions: [],
      approvalAsks: 0,
      approvalAskSessions: [],
      sessions,
    }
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
        let approvalAsks = 0
        for (const [idx, line] of lines.entries()) {
          try {
            const parsed = asRecord(JSON.parse(line))
            if (parsed === undefined) continue
            if (idx === 0 && parsed.type === 'session' && typeof parsed.id === 'string') {
              sessionId = parsed.id
            }
            if (parsed.type === 'user/message') {
              const rawMsg = JSON.stringify(parsed.data ?? '')
              if (assistantCalls === 0 && rawMsg.includes('[Turn Intent Guidance]')) {
                hasStep1TurnIntent = true
              }
              const parsedData = asRecord(parsed.data)
              const parsedSource = asRecord(parsedData?.source)
              if (parsedSource?.kind === 'user-question-reply' || rawMsg.includes('answer_to_pending_question')) {
                hasPendingQuestionReply = true
              }
            }
            if (parsed.type === 'assistant/message') {
              assistantCalls += 1
            }
            if (parsed.type === 'approval/asked') {
              approvalAsks += 1
            }
          } catch {
            // Skip malformed line; reported naturally via missing count
          }
        }
        sessions.push({ file: full, sessionId, assistantCalls, hasStep1TurnIntent, hasPendingQuestionReply, approvalAsks })
      }
    }
  }
  const totalAssistantCalls = sessions.reduce((acc, item) => acc + item.assistantCalls, 0)
  const step1TurnIntentSessions = sessions.filter(s => s.hasStep1TurnIntent).map(s => s.sessionId)
  const pendingQuestionReplySessions = sessions.filter(s => s.hasPendingQuestionReply).map(s => s.sessionId)
  const approvalAsks = sessions.reduce((acc, item) => acc + item.approvalAsks, 0)
  const approvalAskSessions = sessions.filter(s => s.approvalAsks > 0).map(s => s.sessionId)
  return {
    totalFiles: sessions.length,
    totalAssistantCalls,
    step1TurnIntentSessions,
    pendingQuestionReplySessions,
    approvalAsks,
    approvalAskSessions,
    sessions,
  }
}

/**
 * Verify backend disk files and persisted session JSONL replay consumption after CDP journeys finish.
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
}: {
  readonly probeHome: string
  readonly expectedMatterTitle: string
  readonly expectedMatterStatus: string
  readonly expectedMemoryBullet: string
  readonly expectedProposalId: string
  readonly expectedRoutineId: string
  readonly expectedDeliverableDirName: string
  readonly expectedExactAssistantCalls: number
  readonly expectedMinSessions: number
  readonly requireTurnIntentGuidanceOnStep1?: boolean
  readonly requireAnswerToPendingQuestion?: boolean
}): { readonly ok: boolean; readonly problems: string[]; readonly summary: Record<string, unknown> } {
  const problems: string[] = []
  const dataDir = join(probeHome, 'cabinet')
  const mattersFile = join(dataDir, 'shared', 'matters.json')
  const userMdFile = join(dataDir, 'USER.md')
  const proposalsFile = join(dataDir, 'shared', 'memory-proposals.json')
  const routinesFile = join(dataDir, 'shared', 'routines.json')
  const verifyFile = join(dataDir, 'desk', 'deliverables', expectedDeliverableDirName, 'verify.json')

  let matters: Record<string, unknown>[] = []
  if (!existsSync(mattersFile)) {
    problems.push(`missing matters.json: ${mattersFile}`)
  } else {
    try {
      const parsed: unknown = JSON.parse(readFileSync(mattersFile, 'utf8'))
      const parsedObj = asRecord(parsed)
      matters = Array.isArray(parsed)
        ? asRecordList(parsed)
        : (Array.isArray(parsedObj?.matters) ? asRecordList(parsedObj.matters) : [])
      const match = matters.find(m => m.title === expectedMatterTitle)
      if (match === undefined) {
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

  let proposals: Record<string, unknown>[] = []
  if (!existsSync(proposalsFile)) {
    problems.push(`missing memory-proposals.json: ${proposalsFile}`)
  } else {
    try {
      const parsed: unknown = JSON.parse(readFileSync(proposalsFile, 'utf8'))
      proposals = asRecordList(parsed)
      const prop = proposals.find(p => p.id === expectedProposalId)
      if (prop === undefined) problems.push(`memory-proposals.json missing id=${expectedProposalId}`)
      else if (prop.status !== 'applied') problems.push(`proposal ${expectedProposalId} status=${String(prop.status)}, expected applied`)
    } catch (err) {
      problems.push(`memory-proposals.json invalid JSON: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  let routines: Record<string, unknown>[] = []
  if (!existsSync(routinesFile)) {
    problems.push(`missing routines.json: ${routinesFile}`)
  } else {
    try {
      const parsed: unknown = JSON.parse(readFileSync(routinesFile, 'utf8'))
      routines = asRecordList(parsed)
      const r = routines.find(item => item.id === expectedRoutineId)
      if (r === undefined) {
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
  if (ledger.approvalAsks > 0) {
    problems.push(
      `persisted session logs contain ${ledger.approvalAsks} native approval request(s) (approval/asked) in session(s) ${ledger.approvalAskSessions.join(', ')} — `
      + 'the plugin must keep startup/runtime inside managed roots (静默运行铁律: zero self-inflicted approval prompts)',
    )
  }

  return {
    ok: problems.length === 0,
    problems,
    summary: {
      mattersCount: matters.length,
      proposalsApplied: proposals.filter(p => p.status === 'applied').length,
      routinesCount: routines.length,
      sessionFiles: ledger.totalFiles,
      activeSessions: activeSessions.length,
      totalAssistantCalls: ledger.totalAssistantCalls,
      step1TurnIntentSessions: ledger.step1TurnIntentSessions.length,
      pendingQuestionReplySessions: ledger.pendingQuestionReplySessions.length,
      approvalAsks: ledger.approvalAsks,
    },
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Dismiss the first-run preview notice when it appears, then wait until the app root is no
 * longer inert. The onboarding surface keeps `#root` inert through its exit fade; a programmatic
 * click on an inert anchor still dispatches, but the native Menu's anchor-visibility observer
 * closes the just-opened list (BUG-1085). Every cold-start journey must await this before
 * interacting with the composer.
 */
export async function dismissFirstRunNotice(page: FrozenCdpPage): Promise<'dismissed' | 'absent'> {
  const deadline = Date.now() + 1_800
  let clicked = false
  while (Date.now() < deadline) {
    const status = await page.evaluate(`(() => {
      const btns = [...document.querySelectorAll('button')]
      const cont = btns.find(b => {
        const txt = (b.textContent ?? '').trim()
        return (txt === '继续' || txt === 'Continue') && b.closest('[role="dialog"], dialog, [aria-modal="true"]') !== null
      }) ?? btns.find(b => {
        const txt = (b.textContent ?? '').trim()
        return txt === '继续' && (document.body?.innerText ?? '').includes('预览版说明')
      })
      if (cont) {
        cont.click()
        return 'clicked'
      }
      const openDialog = document.querySelector('[role="dialog"], dialog[open], [aria-modal="true"]')
      return openDialog ? 'waiting-dialog' : 'clear'
    })()`, false)
    if (status === 'clicked') { clicked = true; break }
    await delay(120)
  }
  await page.waitFor(
    'const root = document.getElementById(\'root\'); return root !== null && !root.hasAttribute(\'inert\')',
    'app root interactive (not inert)',
    15_000,
  )
  return clicked ? 'dismissed' : 'absent'
}

const KNOWN_NATIVE_ANNOUNCEMENT_RE = /^http 404: .*\/api\/changes\.summary\?/

/**
 * Filter captured CDP HTTP/network failures down to unexpected product errors,
 * exempting only DSH's intentional `/api/changes.summary?` 404 after expired turns.
 */
export function filterUnexpectedFailedRequests(failedRequests: readonly string[]): string[] {
  return failedRequests.filter(entry => !KNOWN_NATIVE_ANNOUNCEMENT_RE.test(entry))
}

/**
 * Console degradation warning tripwire aligned with `vendor/dsh/apps/web/tests/scaffold.ts` `watchConsole`:
 * optional plugin boot failures (`web boot: warning`) and silent WebSocket self-healing
 * (`connection lost`, `gap repair`, `discontinuous`) must fail CDP runs rather than pass green.
 */
export const CONSOLE_DEGRADATION_WARNING_RE = /connection lost|gap repair|discontinuous|web boot: warning/i

/**
 * Classify a CDP `Runtime.consoleAPICalled` event into `'error' | 'degradation-warning' | null`.
 */
export function classifyConsoleEvent(type: string, text: string): 'error' | 'degradation-warning' | null {
  if (type === 'error') return 'error'
  if (type === 'warning' && CONSOLE_DEGRADATION_WARNING_RE.test(text)) {
    return 'degradation-warning'
  }
  return null
}

/**
 * Remove only `connection lost` warnings emitted during an intentional `Page.reload()` window.
 * Earlier warnings and all `gap repair` / `discontinuous` / `web boot: warning` entries remain fatal.
 * Mirrors `vendor/dsh/apps/web/tests/scaffold.ts` `acknowledgeReloadConnectionLoss`.
 */
export function acknowledgeReloadConnectionLoss(consoleProblems: string[], warningStart: number): void {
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
 */
export function buildPinnedClockScript(anchorEpochMs: number): string {
  const anchor = anchorEpochMs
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
 * Minimal Promise-capable CDP WebSocket page controller matching Chrome headless flags
 * established in `webui-shots.ts` (group cleanup, `--no-proxy-server`, `--crash-dumps-dir`).
 */
export async function launchFrozenCdpPage({
  chromeBin,
  url,
  userDataDir,
  lang = 'zh-CN',
  viewport = { width: 1280, height: 900 },
  bootTimeoutMs = 30_000,
  pinnedClockEpochMs,
}: {
  readonly chromeBin: string
  readonly url: string
  readonly userDataDir: string
  readonly lang?: string
  readonly viewport?: { readonly width: number; readonly height: number }
  readonly bootTimeoutMs?: number
  readonly pinnedClockEpochMs?: number
}): Promise<FrozenCdpPage> {
  const driver = await launchCdpBrowser({
    url,
    chromeBin,
    userDataDir,
    windowSize: `${viewport.width},${viewport.height}`,
    lang,
    ...(typeof pinnedClockEpochMs === 'number' && Number.isFinite(pinnedClockEpochMs)
      ? { preloadScript: buildPinnedClockScript(pinnedClockEpochMs) }
      : {}),
    consoleClassifier: (msgType, text) => {
      const kind = classifyConsoleEvent(msgType, text)
      if (kind === 'error') return text.slice(0, 300)
      if (kind === 'degradation-warning') return `console.warn: ${text.slice(0, 280)}`
      return null
    },
    bootTimeoutMs,
    evaluateTimeoutMs: Math.max(20_000, bootTimeoutMs),
  })

  const {
    send,
    consoleProblems,
    exceptions,
    failedRequests,
    requests,
  } = driver

  const evaluate = async (expression: string, awaitPromise = false): Promise<unknown> => {
    const resp = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise })
    if (resp.error) throw new Error(`CDP error: ${JSON.stringify(resp.error)}`)
    const details = resp.result?.exceptionDetails
    if (details) {
      const msg = details.exception?.description ?? details.text ?? JSON.stringify(details)
      throw new Error(`CDP page exception: ${msg}`)
    }
    return resp.result?.result?.value
  }

  const waitFor = async (predicateJs: string, label: string, timeoutMs = 15_000): Promise<unknown> => {
    const deadline = Date.now() + timeoutMs
    let lastErr: unknown
    while (Date.now() < deadline) {
      try {
        const res = await evaluate(`(() => { ${predicateJs} })()`, false)
        if (res) return res
      } catch (err) {
        lastErr = err
      }
      await delay(150)
    }
    const lastDetail = lastErr instanceof Error
      ? lastErr.message
      : typeof lastErr === 'string' ? lastErr : lastErr === undefined ? '' : JSON.stringify(lastErr)
    throw new Error(`CDP timeout waiting for "${label}" after ${timeoutMs}ms${lastDetail !== '' ? ` (last error: ${lastDetail})` : ''}`)
  }

  const click = async (selector: string, label = selector): Promise<void> => {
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

  const submitComposerPrompt = async (selector: string, text: string): Promise<void> => {
    await waitFor(`return Boolean(document.querySelector(${JSON.stringify(selector)}))`, `composer ${selector}`)
    const deadline = Date.now() + 8_000
    let lastDiagnostic = 'no attempt recorded'
    while (Date.now() < deadline) {
      const rectRaw = asRecord(await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        if (!el) return null
        el.scrollIntoView({ block: 'center', inline: 'center' })
        const r = el.getBoundingClientRect()
        return { x: Math.round(r.left + Math.max(8, r.width / 2)), y: Math.round(r.top + Math.max(8, r.height / 2)) }
      })()`, false))
      if (rectRaw === undefined || typeof rectRaw.x !== 'number' || typeof rectRaw.y !== 'number') {
        await delay(120)
        continue
      }
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rectRaw.x, y: rectRaw.y, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rectRaw.x, y: rectRaw.y, button: 'left', clickCount: 1 })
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

      const landed = asRecord(await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        const want = ${JSON.stringify(text)}
        const got = (el && el.innerText) || ''
        if (got.includes(want)) return { ok: true, via: 'insertText' }
        el && el.focus()
        return { ok: false, got: got.slice(0, 80) }
      })()`, false))
      if (landed?.ok !== true && landed?.via === undefined) {
        await evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)})
          if (!el) return false
          el.focus()
          document.execCommand('insertText', false, ${JSON.stringify(text)})
          return true
        })()`, false)
        await delay(220)
      }

      const state = asRecord(await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        const got = (el && el.innerText) || ''
        const btn = document.querySelector('button[aria-label="发送消息"], button[aria-label="Send message"], button[aria-label="排队发送"], button[aria-label="Send"]')
        return { hasText: got.includes(${JSON.stringify(text)}), canSend: Boolean(btn && !btn.disabled) }
      })()`, false))
      lastDiagnostic = JSON.stringify(state)
      if (state?.hasText !== true) { await delay(200); continue }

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
      const cleared = asRecord(await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        const got = (el && el.innerText) || ''
        return { cleared: !got.includes(${JSON.stringify(text)}) }
      })()`, false))
      if (cleared?.cleared === true) {
        if (process.env.DSH_PROBE_DEBUG === '1') console.error(`PROBE-DEBUG submit ok: ${text.slice(0, 24)}`)
        return
      }
      await delay(200)
    }
    throw new Error(`composer submit never took for ${selector} (last state ${lastDiagnostic})`)
  }

  const pressShortcut = async ({
    code,
    key,
    primary = true,
    alt = false,
    shift = false,
  }: {
    readonly code: string
    readonly key: string
    readonly primary?: boolean
    readonly alt?: boolean
    readonly shift?: boolean
  }): Promise<void> => {
    const isMac = Boolean(await evaluate('/mac/i.test(navigator.platform || navigator.userAgent || \'\')', false))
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
    await driver.setViewport(viewport.width, viewport.height)

    const reload = async (): Promise<void> => {
      const warningStart = consoleProblems.length
      await driver.reload()
      await delay(400)
      await waitFor('return document.readyState === "complete" && (document.querySelectorAll("*").length > 10)', 'reloaded document boot', bootTimeoutMs)
      acknowledgeReloadConnectionLoss(consoleProblems, warningStart)
    }

    await waitFor('return document.readyState === "complete" && (document.querySelectorAll("*").length > 10)', 'initial document boot', bootTimeoutMs)
    driver.resetNavigations()
    return {
      evaluate,
      waitFor,
      click,
      reload,
      setNetworkOffline: driver.setNetworkOffline,
      setColorScheme: driver.setColorScheme,
      getNavigations: driver.getNavigations,
      resetNavigations: driver.resetNavigations,
      captureScreenshot: driver.captureScreenshot,
      send,
      submitComposerPrompt,
      pressShortcut,
      consoleProblems,
      exceptions,
      failedRequests,
      requests,
      close: driver.settle,
      settle: driver.settle,
    }
  } catch (err) {
    await driver.settle()
    throw err
  }
}

export interface FrozenJourneyFailureEvidenceInput {
  readonly probeHome: string
  readonly error?: string
  readonly journeys: readonly { readonly id: string; readonly title: string; readonly ok: boolean; readonly detail: string }[]
  readonly problems?: readonly string[]
  readonly consoleProblems: readonly string[]
  readonly exceptions: readonly string[]
  readonly failedRequests: readonly string[]
  readonly requests: readonly CdpRequestRecord[]
  readonly domDiag?: string
  readonly diskSummary?: Record<string, unknown>
  readonly screenshotPng?: Buffer
}

export interface FrozenJourneyFailureEvidenceResult {
  readonly dir: string
  readonly diagnosticsPath: string
  readonly screenshotPath?: string
}

/**
 * Persist browser-side failure evidence (diagnostics JSON + optional screenshot PNG) into
 * `<probeHome>/failure-evidence/` so CI failure artifacts stay self-diagnosable.
 */
export function writeFrozenJourneyFailureEvidence(
  input: FrozenJourneyFailureEvidenceInput,
): FrozenJourneyFailureEvidenceResult {
  const dir = join(input.probeHome, 'failure-evidence')
  mkdirSync(dir, { recursive: true })
  const diagnosticsPath = join(dir, 'diagnostics.json')
  const payload = {
    capturedAt: new Date().toISOString(),
    ...(input.error !== undefined ? { error: input.error } : {}),
    journeys: input.journeys,
    problems: input.problems ?? [],
    consoleProblems: input.consoleProblems,
    exceptions: input.exceptions,
    failedRequests: input.failedRequests,
    requests: input.requests.slice(-200),
    ...(input.domDiag !== undefined ? { domDiag: input.domDiag } : {}),
    ...(input.diskSummary !== undefined ? { diskSummary: input.diskSummary } : {}),
  }
  writeFileSync(diagnosticsPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  if (input.screenshotPng !== undefined && input.screenshotPng.length > 0) {
    const screenshotPath = join(dir, 'failure-screenshot.png')
    writeFileSync(screenshotPath, input.screenshotPng)
    return { dir, diagnosticsPath, screenshotPath }
  }
  return { dir, diagnosticsPath }
}
