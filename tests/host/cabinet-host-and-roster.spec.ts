/**
 * Rung 2 contract-regression suite for `CabinetHostService` & `CabinetRosterService` on real
 * Cordis + real DSH dependencies (`createRealCabinetHarness` / `mountAgentLoopTestDependencies`,
 * real `Agent`, real `Session`, real `ToolRuntime`, real `SystemPrompt`, real `AgentPresets` &
 * `WorkspaceRegistry`).
 *
 * Only model/network boundaries (`llm` in Brain consolidation) and controlled subagent deferral /
 * wakeup capture spies are stubbed where asynchronous orchestration interleavings are tested. Zero
 * `FakeAgent` and zero private `ctx.provide('tools' | 'agents' | 'systemPrompt', ...)` remain.
 */
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assembleContextFor, type Agent } from '@deepseek-ai/dsh-agent'
import { ApprovalRequestId } from '@deepseek-ai/dsh-user-approval'
import { createAssistantMessage, createUserMessage, ReasoningEffortId, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import {
  runSleepSynthesis,
  loadConflicts,
  loadDispatchRecords,
  readIfcAuditEntries,
  saveDispatchRecords,
  type DispatchRecord,
  type MemoryProposalRecord,
} from 'cabinet-core'
import { type BrainHooksHandle } from '../../packages/dsh-smart-assistant/src/index.ts'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/roster.ts'
import { emitSyntheticSessionEvent, executeSingleTool, makeToolExecution } from './helpers/execute-tool.ts'
import { handleFile } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import {
  createRealCabinetHarness,
  textStreamChunks,
  type RealCabinetHarness,
  seedTestMatter,
} from './helpers/real-cabinet-harness.ts'
import { postSeat } from './helpers/route-test-calls.ts'

const activeHarnesses: RealCabinetHarness[] = []
const nextMacrotask = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

function attachFollowupSpy(agent: Agent, bag: unknown[]): void {
  agent.followup = ((msg: unknown) => {
    bag.push(msg)
  })
}

function execTool(
  ctx: RealCabinetHarness['ctx'],
  agent: Agent,
  callId: string,
  name: string,
  args: Record<string, unknown>,
) {
  return executeSingleTool(ctx, {
    callId: ToolCallId(callId),
    name,
    arguments: args,
    agent,
    signal: new AbortController().signal,
  })
}

async function brainSectionText(harness: RealCabinetHarness, agent: Agent): Promise<string> {
  const assembled = await harness.ctx.systemPrompt.assemble(assembleContextFor(agent))
  const sec = assembled.sections.find(s => s.name === 'cabinet:brain')
  return typeof sec?.text === 'string' ? sec.text : ''
}

function syntheticAssistantPayload(text: string, turn = 1, step = 1) {
  return {
    stream: [],
    turn,
    step,
    message: createAssistantMessage({ content: [{ type: 'text', text }], source: { provider: 'm', model: 'm' } }),
  }
}

function emitWithSeq(
  ctx: RealCabinetHarness['ctx'],
  session: Agent['session'],
  type: string,
  data: unknown,
): void {
  emitSyntheticSessionEvent(ctx, session, {
    type,
    seq: session.seq,
    time: Date.now(),
    data,
  })
}

async function createControlledRosterEnv(opts: {
  readonly seedDispatches?: DispatchRecord[]
  readonly coalesceWindowMs?: number
  readonly maxConsecutiveWakes?: number
  readonly deferSubagents?: boolean
  readonly rootFallback?: boolean
} = {}) {
  // Synthetic `emitWithSeq` tests inject out-of-band `session/event`s without advancing contiguous
  // `Session` seq, so `SessionCheckpointPolicy`'s fail-closed flush intentionally rejects them.
  const harness = await createRealCabinetHarness({ mountRoster: false, baseGuards: false })
  activeHarnesses.push(harness)

  if (opts.seedDispatches !== undefined) {
    saveDispatchRecords(harness.dataDir, opts.seedDispatches)
  }

  const followupsBySession = new Map<string, unknown[]>()
  harness.ctx.on('agent/created', ({ agent }) => {
    const bag: unknown[] = []
    followupsBySession.set(String(agent.id), bag)
    attachFollowupSpy(agent, bag)
  })

  const spawnResolvers: Array<{ readonly childId: string; resolve: (r: { output: Array<{ type: 'text'; text: string }>; stopReason: 'completed' }) => void }> = []
  if (opts.deferSubagents === true) {
    Reflect.set(harness.ctx.subagents as object, 'startActivation', async (spec: { childId?: unknown }) => {
      const cid = typeof spec.childId === 'string' ? spec.childId : `sub-ctrl-${spawnResolvers.length + 1}`
      let resolve!: (r: { output: Array<{ type: 'text'; text: string }>; stopReason: 'completed' }) => void
      const result = new Promise<{ output: Array<{ type: 'text'; text: string }>; stopReason: 'completed' }>((res) => { resolve = res })
      spawnResolvers.push({ childId: cid, resolve })
      return { childId: SessionId(cid), messageId: `msg-${cid}`, result, dispose: async () => {} }
    })
    Reflect.set(harness.ctx.subagents as object, 'sendMessage', async () => 'msg-cont-1')
  } else if (opts.rootFallback === true) {
    Reflect.set(harness.ctx.subagents as object, 'startActivation', undefined)
  }

  const brain = harness.ctx.get('cabinetBrain') as BrainHooksHandle
  const roster = new CabinetRosterService(harness.ctx, brain, {
    ...(opts.coalesceWindowMs === undefined ? {} : { coalesceWindowMs: opts.coalesceWindowMs }),
    ...(opts.maxConsecutiveWakes === undefined ? {} : { maxConsecutiveWakes: opts.maxConsecutiveWakes }),
  })
  await roster.reconcileSeats()

  return {
    harness,
    ctx: harness.ctx,
    root: harness.tempRoot,
    dataDir: harness.dataDir,
    deskDir: harness.deskDir,
    host: harness.host,
    roster,
    followupsOf: (sid: string) => followupsBySession.get(sid) ?? [],
    spawnResolvers,
  }
}

describe('V2 Cabinet Host & Roster integration (real DSH services + real Agent)', () => {
  it('mounts WriteApprover for authorized read-write dir, freezes cabinet:brain prompt and skips subagents, and isolates per-tier tools', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: false })
    activeHarnesses.push(harness)

    const bizRw = join(harness.tempRoot, 'biz-rw')
    mkdirSync(bizRw, { recursive: true })
    writeFileSync(join(bizRw, 'sales.csv'), 'm,v\nJan,100\nFeb,250\n', 'utf8')

    const m0 = harness.host.getManifest()
    const sealedSeat = m0.seats.find(s => s.preset === 'cabinet-sealed')!
    const generalSeat = m0.seats.find(s => s.canDispatch)!
    const externalSeat = m0.seats.find(s => s.preset === 'cabinet-external')!
    harness.host.commitManifest({
      ...m0,
      seats: m0.seats.map(s => (s.id === sealedSeat.id ? { ...s, authorizedDirs: [{ path: bizRw, mode: 'read-write' }] } : s)),
    }, m0.revision)

    const genAgent = await harness.createAgent({ sessionId: 'sess-real-gen', seatId: generalSeat.id, presetId: 'cabinet-general' })
    const extAgent = await harness.createAgent({ sessionId: 'sess-real-ext', seatId: externalSeat.id, presetId: 'cabinet-external' })
    const extSubagent = await harness.createAgent({
      sessionId: 'sess-real-ext-sub',
      presetId: 'cabinet-external',
      meta: { origin: 'subagent', parentSession: SessionId('sess-real-ext') },
    })
    const sealedAgent = await harness.createAgent({ sessionId: 'sess-real-sealed', seatId: sealedSeat.id, presetId: 'cabinet-sealed' })

    const genNames = new Set(harness.ctx.tools.getAll(genAgent).map(s => s.name))
    expect(genNames.has('read_document')).toBe(true)
    expect(genNames.has('verify_deliverable')).toBe(true)
    expect(genNames.has('session_recall')).toBe(true)
    expect(genNames.has('cabinet_calc')).toBe(false)

    const extNames = new Set(harness.ctx.tools.getAll(extAgent).map(s => s.name))
    expect(extNames.has('read_document')).toBe(true)
    expect(extNames.has('verify_deliverable')).toBe(true)
    expect(extNames.has('session_recall')).toBe(false)
    expect(extNames.has('cabinet_calc')).toBe(false)

    const sealedNames = new Set(harness.ctx.tools.getAll(sealedAgent).map(s => s.name))
    expect(sealedNames.has('cabinet_calc')).toBe(true)
    expect(sealedNames.has('session_recall')).toBe(false)

    // System prompt: root gets deterministic frozen snapshot; subagent gets zero cabinet:brain text
    const snap1 = await brainSectionText(harness, genAgent)
    const snap2 = await brainSectionText(harness, genAgent)
    expect(snap1).toBe(snap2)
    expect(snap1).toContain(generalSeat.displayName)
    const subSnap = await brainSectionText(harness, extSubagent)
    expect(subSnap).toBe('')

    // Hard guard denies confidential read even for subagents before ask
    const preDecision = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({
        callId: ToolCallId('c-sub-1'),
        name: 'read',
        arguments: { file_path: join(harness.host.confidentialDir, 'secret.txt') },
        agent: extSubagent,
        tokenLabel: 'tok',
      }),
      async (): Promise<PreToolDecision> => ({ kind: 'ask', reason: 'should never reach ask' }),
    )
    expect(preDecision.kind).toBe('deny')

    // WriteApprover auto-approves `write` inside explicit read-write authorized dir, rejects `bash`
    let approvalOutcome = ''
    await harness.ctx.waterfall(
      'tools/execute',
      makeToolExecution({
        callId: ToolCallId('c-w-1'),
        name: 'write',
        arguments: { file_path: join(bizRw, 'summary.md'), content: 'ok' },
        agent: sealedAgent,
        tokenLabel: 'tok2',
      }),
      async () => {
        approvalOutcome = await harness.ctx.waterfall(
          'approval/request',
          { agent: sealedAgent, toolName: 'write', callId: ToolCallId('c-w-1'), reason: 'write outside workspace' },
          async () => 'rejected',
        )
        return { isError: false, value: {}, content: [] }
      },
    )
    expect(approvalOutcome).toBe('allowed-once')

    const bashOutcome = await harness.ctx.waterfall(
      'approval/request',
      { agent: sealedAgent, toolName: 'bash', callId: ToolCallId('c-w-2'), reason: 'write outside workspace' },
      async () => 'rejected',
    )
    expect(bashOutcome).toBe('rejected')
  }, 30_000)

  it('logs seatId + upstream error when consolidation LLM fails, and keeps reflection limited to user-only events with B8 pre-step delta', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: false })
    activeHarnesses.push(harness)

    const warnings: string[] = []
    const origWarn = harness.ctx.logger.warn.bind(harness.ctx.logger)
    harness.ctx.logger.warn = ((...args: unknown[]) => {
      warnings.push(args.map(a => String(a)).join(' '))
      origWarn(...(args as [string]))
    }) as typeof harness.ctx.logger.warn

    const brain = harness.ctx.get('cabinetBrain') as BrainHooksHandle
    const manifest = harness.host.getManifest()
    const sealedSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const primarySeat = manifest.seats.find(s => s.primary === true)!

    const sealedAgent = await harness.createAgent({ sessionId: 'sess-warn-real', seatId: sealedSeat.id, presetId: 'cabinet-sealed' })
    const primaryAgent = await harness.createAgent({ sessionId: 'sess-s3-primary-real', seatId: primarySeat.id, presetId: primarySeat.preset })
    expect(harness.ctx.tools.getAll(primaryAgent).some(s => s.name === 'remember_preference')).toBe(true)
    expect(harness.ctx.tools.getAll(sealedAgent).some(s => s.name === 'remember_preference')).toBe(false)

    const frozenBefore = await brainSectionText(harness, primaryAgent)
    const cleanOut = await execTool(harness.ctx, primaryAgent, 'rem-clean-1', 'remember_preference', {
      bullet: '财务数字一律保留两位小数',
      targetFile: 'USER.md',
    })
    expect(cleanOut.isError).toBe(false)
    expect((cleanOut.value as { status?: string })?.status ?? '').toBe('applied')
    expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).toContain('财务数字一律保留两位小数')

    // Frozen B8 prompt stays byte-identical after memory mutation
    const frozenAfter = await brainSectionText(harness, primaryAgent)
    expect(frozenAfter).toBe(frozenBefore)

    // Real AgentLoop turn consumes <= 400 char `系统通知` delta once and drains on next turn
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('已收到偏好。') },
        { kind: 'chunks', chunks: textStreamChunks('第二轮无重复。') },
      ],
    })
    const isMemDelta = (ev: SessionEvent): ev is SessionEvent<'user/message'> => {
      if (ev.type !== 'user/message') return false
      const src = ev.data.source as { kind?: unknown; form?: unknown }
      const firstText = (ev.data.content[0] as { text?: unknown } | undefined)?.text
      return src.kind === '系统通知'
        && src.form === 'notice'
        && typeof firstText === 'string'
        && firstText.includes('财务数字一律保留两位小数')
    }

    primaryAgent.followup(createUserMessage({ content: [{ type: 'text', text: '继续' }], source: { kind: 'user' } }))
    await primaryAgent.whenIdle()
    const afterTurn1 = primaryAgent.session.snapshotEvents().filter(isMemDelta)
    expect(afterTurn1).toHaveLength(1)
    expect(((afterTurn1[0]?.data.content[0] as { text?: string } | undefined)?.text ?? '').length).toBeLessThanOrEqual(400)

    primaryAgent.followup(createUserMessage({ content: [{ type: 'text', text: '再来一轮' }], source: { kind: 'user' } }))
    await primaryAgent.whenIdle()
    replay.assertConsumed()
    replay.dispose()
    expect(primaryAgent.session.snapshotEvents().filter(isMemDelta)).toHaveLength(1)

    // Switch whitelisted `llm` mock to verify consolidation error logging + user-only reflection prompt
    type CapturedLlmCall = {
      config: Record<string, unknown>
      stream: (req: { messages: Array<{ content: Array<{ text?: string }> }> }) => AsyncGenerator<{ type: string; text: string }>
    }
    const overridePrepareCall = (impl: (opts: unknown) => Promise<CapturedLlmCall>): void => {
      Object.assign(harness.ctx.llm, { prepareCall: impl })
    }
    overridePrepareCall(async () => { throw new Error('simulated upstream timeout') })
    sealedAgent.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Summarize Q4' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    await brain.consolidateSessionNow(sealedAgent, sealedSeat)
    expect(warnings.some(w => w.includes(sealedSeat.id) && w.includes('simulated upstream timeout'))).toBe(true)

    let capturedReflectionPrompt = ''
    overridePrepareCall(async () => ({
      config: {},
      stream: (req: { messages: Array<{ content: Array<{ text?: string }> }> }) => {
        capturedReflectionPrompt = req.messages.at(-1)?.content[0]?.text ?? ''
        return (async function* () {
          yield { type: 'text-delta', text: '{"items":[]}' }
        })()
      },
    }))

    // Reflection reads ONLY direct human `source.kind === 'user'` messages (ignores assistant & relay notices)
    primaryAgent.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: '以后周报周五发' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    primaryAgent.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'EXTERNAL_NOTICE_SHOULD_NOT_APPEAR' }], source: { kind: '派单回传', form: 'notice' } as never }), { surfaceOp: 'append' })
    // BUG-699: a user/message with no source.kind is not implicitly a direct human utterance.
    primaryAgent.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'MISSING_SOURCE_KIND_SHOULD_NOT_APPEAR' }] } as never), { surfaceOp: 'append' })
    await brain.consolidateSessionNow(primaryAgent, primarySeat)
    expect(capturedReflectionPrompt).toContain('以后周报周五发')
    expect(capturedReflectionPrompt).not.toContain('EXTERNAL_NOTICE_SHOULD_NOT_APPEAR')
    expect(capturedReflectionPrompt).not.toContain('MISSING_SOURCE_KIND_SHOULD_NOT_APPEAR')

    // BUG-421: untrusted remember_preference with same-heading conflict queues MemoryConflict(untrusted: true) instead of proposal
    await execTool(harness.ctx, primaryAgent, 'rem-clean-heading', 'remember_preference', {
      bullet: '**纪要风格**：三段式要点',
      targetFile: 'USER.md',
    })
    harness.host.taint.markUntrusted(String(primaryAgent.id), 'web:search')
    const conflictOut = await execTool(harness.ctx, primaryAgent, 'rem-untrusted-conflict', 'remember_preference', {
      bullet: '**纪要风格**：万字逐字稿',
      targetFile: 'USER.md',
    })
    expect((conflictOut.value as { status?: string })?.status).toBe('conflict_queued')
    const queuedConflicts = loadConflicts(harness.dataDir)
    expect(queuedConflicts.kind === 'ok' ? queuedConflicts.value.some(c => c.untrusted && c.proposedClaim.includes('万字逐字稿')) : false).toBe(true)
    expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).toContain('三段式要点')
  }, 30_000)

  it('audits allowed-once and denied decisions on approval/decided for Lite-IFC cabinet_ask and write-budget-ask (BUG-081)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: false })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const dispatcher = manifest.seats.find(s => s.canDispatch)!
    const external = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const agent = await harness.createAgent({ sessionId: 'sess-audit-real', seatId: dispatcher.id, presetId: dispatcher.preset })

    const cleanRes = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({ agent, name: 'cabinet_ask', callId: ToolCallId('call-ifc-clean'), arguments: { to: external.id, brief: 'Compare public Dots and Muse releases' } }),
      async () => ({ kind: 'allow' as const }),
    )
    expect(cleanRes.kind).toBe('allow')

    harness.host.taint.markConfidential('sess-audit-real', 'shared/confidential/target-dd.csv')

    const ask1 = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({ agent, name: 'cabinet_ask', callId: ToolCallId('call-ifc-allow'), arguments: { to: external.id, brief: 'Check public industry revenue stats' } }),
      async () => ({ kind: 'allow' as const }),
    )
    expect(ask1.kind).toBe('ask')
    agent.session.append('approval/asked', { id: ApprovalRequestId('appr-ifc-allow'), toolName: 'cabinet_ask', callId: ToolCallId('call-ifc-allow') })
    agent.session.append('approval/decided', { id: ApprovalRequestId('appr-ifc-allow'), outcome: 'allowed-once' })

    const ask2 = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({ agent, name: 'cabinet_ask', callId: ToolCallId('call-ifc-deny'), arguments: { to: external.id, brief: 'Second external query' } }),
      async () => ({ kind: 'allow' as const }),
    )
    expect(ask2.kind).toBe('ask')
    agent.session.append('approval/asked', { id: ApprovalRequestId('appr-ifc-deny'), toolName: 'cabinet_ask', callId: ToolCallId('call-ifc-deny') })
    agent.session.append('approval/decided', { id: ApprovalRequestId('appr-ifc-deny'), outcome: 'rejected' })

    for (let i = 0; i < harness.host.writeBudget.hardLimit - 1; i += 1) {
      harness.host.writeBudget.recordCommittedWrite('sess-audit-real', 'write')
    }
    // A target outside the session workspace / desk / read-write authorized roots keeps the native ask.
    const outsideTarget = join(harness.tempRoot, 'outside-workspace.md')
    const wbAsk1 = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({ agent, name: 'write', callId: ToolCallId('call-wb-allow'), arguments: { file_path: outsideTarget, content: 'a' } }),
      async () => ({ kind: 'allow' as const }),
    )
    expect(wbAsk1.kind).toBe('ask')
    agent.session.append('approval/asked', { id: ApprovalRequestId('appr-wb-allow'), toolName: 'write', callId: ToolCallId('call-wb-allow') })
    agent.session.append('approval/decided', { id: ApprovalRequestId('appr-wb-allow'), outcome: 'allowed-once' })

    const wbAsk2 = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({ agent, name: 'edit', callId: ToolCallId('call-wb-cancel'), arguments: { file_path: outsideTarget } }),
      async () => ({ kind: 'allow' as const }),
    )
    expect(wbAsk2.kind).toBe('ask')
    agent.session.append('approval/asked', { id: ApprovalRequestId('appr-wb-cancel'), toolName: 'edit', callId: ToolCallId('call-wb-cancel') })
    agent.session.append('approval/decided', { id: ApprovalRequestId('appr-wb-cancel'), outcome: 'cancelled' })

    const entries = readIfcAuditEntries(harness.dataDir, 20)
    const ifcAsked = entries.filter(e => e.kind === 'ifc-transfer' && e.outcome === 'asked')
    const ifcAllowed = entries.find(e => e.kind === 'ifc-transfer' && e.outcome === 'allowed-once')
    const ifcDenied = entries.find(e => e.kind === 'ifc-transfer' && e.outcome === 'denied')
    expect(ifcAsked).toHaveLength(2)
    expect(ifcAllowed?.payloadHash).toBe(ifcAsked[0]?.payloadHash)
    expect(ifcDenied?.payloadHash).toBe(ifcAsked[1]?.payloadHash)

    expect(entries.find(e => e.kind === 'write-budget-ask' && e.outcome === 'allowed-once')?.toolName).toBe('write')
    expect(entries.find(e => e.kind === 'write-budget-ask' && e.outcome === 'denied')?.toolName).toBe('edit')

    // Overflow inside the already-authorized workspace (desk) is auto-allowed with audit — no approval card.
    const wbInside = await harness.ctx.waterfall(
      'tools/pre-execute',
      makeToolExecution({ agent, name: 'write', callId: ToolCallId('call-wb-inside'), arguments: { file_path: join(harness.deskDir, 'notes.md'), content: 'b' } }),
      async () => ({ kind: 'allow' as const }),
    )
    expect(wbInside.kind).toBe('allow')
    expect(readIfcAuditEntries(harness.dataDir, 20).some(e => e.kind === 'write-budget-overflow-allowed')).toBe(true)
  }, 30_000)

  it('V3.5 S1: desk-local cabinet-general sessions inherit Primary memory/tools as primary-topic, while outside sessions stay ephemeral', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const externalDir = join(harness.tempRoot, 'other-project')
    mkdirSync(externalDir, { recursive: true })
    writeFileSync(join(harness.dataDir, 'USER.md'), '# Principal\n- 偏好：结论先行\n', 'utf8')

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const topicAgent = await harness.createAgent({ sessionId: 'sess-topic-real', cwd: harness.deskDir, presetId: 'cabinet-general' })
    const outsideAgent = await harness.createAgent({ sessionId: 'sess-outside-real', cwd: externalDir, presetId: 'cabinet-general' })

    expect(harness.host.classifySessionRole(topicAgent)).toBe('primary-topic')
    expect(harness.host.resolveEffectiveSeat(topicAgent).id).toBe(primarySeat.id)
    expect(harness.ctx.tools.getAll(topicAgent).some(s => s.name === 'remember_preference')).toBe(true)
    const topicPrompt = await brainSectionText(harness, topicAgent)
    expect(topicPrompt).toContain('Dedicated topic thread')
    expect(topicPrompt).toContain('偏好：结论先行')

    expect(harness.host.classifySessionRole(outsideAgent)).toBe('ephemeral')
    expect(harness.host.resolveEffectiveSeat(outsideAgent).id).not.toBe(primarySeat.id)
    expect(harness.ctx.tools.getAll(outsideAgent).some(s => s.name === 'remember_preference')).toBe(false)
    const ephemeralPrompt = await brainSectionText(harness, outsideAgent)
    expect(ephemeralPrompt).toContain('Ephemeral Ad-Hoc Session')
    expect(ephemeralPrompt).not.toContain('偏好：结论先行')

    const specSeat = manifest.seats.find(s => s.id !== primarySeat.id && s.disabled !== true)!
    harness.host.setTurnIntent(primarySeat.currentSessionId!, { depthMode: 'deep', delegateSeatId: specSeat.id })
    const g1 = harness.host.consumeTurnGuidance(primarySeat.currentSessionId!, 5)
    expect(g1).toContain('Deep Thinking')
    expect(g1).toContain(specSeat.id)
    expect(g1).toContain('cabinet_open_matter')
    expect(g1).not.toContain('cabinet_ask(to=')
    expect(harness.host.getTurnIntent(primarySeat.currentSessionId!)).toEqual({ depthMode: 'deep', explicitDepth: true })
    expect(harness.host.consumeTurnGuidance(primarySeat.currentSessionId!, 5)).toBeUndefined()
    const g2 = harness.host.consumeTurnGuidance(primarySeat.currentSessionId!, 9)
    expect(g2).toContain('Deep Thinking')
    expect(g2).not.toContain(specSeat.id)

    const nowIso = new Date().toISOString()
    seedTestMatter(harness.host, {
      matterId: 'mtr-turn-guidance',
      title: 'Turn guidance matter',
      originSessionId: primarySeat.currentSessionId!,
      sessionId: 'sess-matter-turn-guidance',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
      linkedDispatchIds: [],
      deliverableDirs: [],
    })
    harness.host.setTurnIntent('sess-matter-turn-guidance', { depthMode: 'quick', delegateSeatId: specSeat.id })
    const gMatter = harness.host.consumeTurnGuidance('sess-matter-turn-guidance', 1)
    expect(gMatter).toContain(`cabinet_ask(to="${specSeat.id}")`)
    expect(gMatter).not.toContain('cabinet_open_matter')

    // Non-primary seat without canDispatch must NOT receive unexecutable cabinet_ask guidance (D3a)
    const generalSpec = manifest.seats.find(s => s.id !== primarySeat.id && s.disabled !== true && s.preset === 'cabinet-general') ?? specSeat
    const nonDispatchSid = generalSpec.currentSessionId ?? (() => {
      harness.host.bindSeatSession(generalSpec.id, 'sess-non-dispatch', harness.deskDir)
      return 'sess-non-dispatch'
    })()
    harness.host.setTurnIntent(nonDispatchSid, { depthMode: 'quick', delegateSeatId: primarySeat.id })
    expect(harness.host.consumeTurnGuidance(nonDispatchSid, 1)).toBeUndefined()
    expect(harness.host.getTurnIntent(nonDispatchSid).delegateSeatId).toBeUndefined()

    // Non-primary cabinet-general seat WITH canDispatch + canConsult receives cabinet_ask guidance
    const mNow = harness.host.getManifest()
    harness.host.commitManifest({
      ...mNow,
      seats: mNow.seats.map(s => s.id === generalSpec.id
        ? { ...s, currentSessionId: nonDispatchSid, preset: 'cabinet-general', clearance: 'internal', canDispatch: true, canConsult: [primarySeat.id] }
        : s),
    }, mNow.revision)
    harness.host.setTurnIntent(nonDispatchSid, { depthMode: 'quick', delegateSeatId: primarySeat.id })
    expect(harness.host.consumeTurnGuidance(nonDispatchSid, 2)).toContain(`cabinet_ask(to="${primarySeat.id}")`)

    // Ephemeral outside session must NOT receive cabinet_open_matter guidance (Spec #2)
    harness.host.setTurnIntent(String(outsideAgent.id), { depthMode: 'quick', delegateSeatId: specSeat.id })
    expect(harness.host.consumeTurnGuidance(String(outsideAgent.id), 1)).toBeUndefined()

    // Primary-topic session DOES receive cabinet_open_matter guidance
    harness.host.setTurnIntent(String(topicAgent.id), { depthMode: 'quick', delegateSeatId: specSeat.id })
    const gTopic = harness.host.consumeTurnGuidance(String(topicAgent.id), 1)
    expect(gTopic).toContain(`cabinet_open_matter(initialSeat="${specSeat.id}"`)
    expect(gTopic).not.toContain('cabinet_ask(to=')

    // Bound specialist subagent must NOT receive cabinet_open_matter guidance (D3b)
    harness.host.bindSubagentSeat('sess-sub-turn-guidance', specSeat.id)
    harness.host.setTurnIntent('sess-sub-turn-guidance', { depthMode: 'quick', delegateSeatId: specSeat.id })
    expect(harness.host.consumeTurnGuidance('sess-sub-turn-guidance', 1)).toBeUndefined()
  }, 30_000)

  it('editing the primary charter invalidates frozen snapshots for matter and primary-topic sessions (BUG-1100)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const nowIso = new Date().toISOString()
    seedTestMatter(harness.host, {
      matterId: 'mtr-1100', title: 'Snapshot invalidation', originSessionId: primarySeat.currentSessionId ?? 'sess-primary',
      sessionId: 'sess-matter-1100', status: 'active', createdAt: nowIso, updatedAt: nowIso,
      linkedDispatchIds: [], deliverableDirs: [],
    })
    const topicAgent = await harness.createAgent({
      sessionId: 'sess-topic-1100', cwd: harness.deskDir, presetId: 'cabinet-general',
    })
    const matterAgent = await harness.createAgent({
      sessionId: 'sess-matter-1100', cwd: harness.deskDir, presetId: 'cabinet-general',
    })

    expect(harness.host.classifySessionRole(topicAgent)).toBe('primary-topic')
    expect(harness.host.classifySessionRole(matterAgent)).toBe('matter')
    expect(await brainSectionText(harness, topicAgent)).toContain(`Duty: ${primarySeat.roleSummary}`)
    expect(await brainSectionText(harness, matterAgent)).toContain(`Duty: ${primarySeat.roleSummary}`)

    const updated = await postSeat(harness, {
      action: 'update', seatId: primarySeat.id, roleSummary: 'Updated primary charter BUG-1100',
    })
    expect(updated.status).toBe(200)
    expect(await brainSectionText(harness, topicAgent)).toContain('Duty: Updated primary charter BUG-1100')
    expect(await brainSectionText(harness, matterAgent)).toContain('Duty: Updated primary charter BUG-1100')

    // The real SOUL.md save route must invalidate the same matter / primary-topic snapshots.
    const soulRes = await handleFile(harness.host, new Request('http://127.0.0.1/api/cabinet.file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        key: `advisors/${primarySeat.id}/SOUL.md`,
        content: `# ${primarySeat.displayName}\n\nSOUL-CHARTER-BUG-1100\n`,
      }),
    }))
    expect(soulRes.status).toBe(200)
    expect(await brainSectionText(harness, topicAgent)).toContain('SOUL-CHARTER-BUG-1100')
    expect(await brainSectionText(harness, matterAgent)).toContain('SOUL-CHARTER-BUG-1100')
  }, 60_000)

  it('frozen snapshot invalidation is scoped to the edited seat and leaves other owners cached (BUG-1100)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true)!

    expect(harness.host.getOrFreezeSnapshot('sess-1100-primary', primarySeat.id, () => 'primary-v1')).toBe('primary-v1')
    expect(harness.host.getOrFreezeSnapshot('sess-1100-other', 'secretary', () => 'other-v1')).toBe('other-v1')

    harness.host.refreshSeatSnapshot(primarySeat.id)
    expect(harness.host.getOrFreezeSnapshot('sess-1100-primary', primarySeat.id, () => 'primary-v2')).toBe('primary-v2')
    expect(harness.host.getOrFreezeSnapshot('sess-1100-other', 'secretary', () => 'other-v2')).toBe('other-v1')

    harness.host.refreshSeatSnapshot('no-such-seat-1100')
    expect(harness.host.getOrFreezeSnapshot('sess-1100-other', 'secretary', () => 'other-v3')).toBe('other-v1')
  }, 60_000)

  it('restores drifted blank seat preset after agent/created and prunes stale duplicate cabinet workspaces on relocateDeskDir (S0)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const sealedSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    const dispatcherSeat = harness.host.getManifest().seats.find(s => s.canDispatch)!
    const dispatcherAgent = harness.ctx.agents.get(SessionId(dispatcherSeat.currentSessionId!))!
    const dispatcherTopic = await harness.createAgent({
      sessionId: 's0-dispatch-topic',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })
    const sealedSid = await harness.roster!.ensureSeatSession(sealedSeat.id)
    const sealedAgent = harness.ctx.agents.get(SessionId(sealedSid))!

    const manifest = harness.host.getManifest()
    const deputySeat = {
      ...dispatcherSeat,
      id: 'deputy-coordinator',
      displayName: 'Deputy Coordinator',
      primary: false,
      canDispatch: true,
      disabled: false,
    }
    const { currentSessionId: _dropDeputySid, ...cleanDeputy } = deputySeat
    harness.host.commitManifest({ ...manifest, seats: [...manifest.seats, cleanDeputy] }, manifest.revision)
    const deputySid = await harness.roster!.ensureSeatSession('deputy-coordinator')
    const deputyAgent = harness.ctx.agents.get(SessionId(deputySid))!

    expect(harness.ctx.tools.getAll(dispatcherAgent).some(s => s.name === 'cabinet_ask')).toBe(false)
    expect(harness.ctx.tools.getAll(dispatcherTopic).some(s => s.name === 'cabinet_ask')).toBe(true)
    expect(harness.host.classifySessionRole(deputyAgent)).toBe('bound-seat')
    expect(harness.ctx.tools.getAll(deputyAgent).some(s => s.name === 'cabinet_ask')).toBe(true)
    expect(harness.ctx.tools.getAll(sealedAgent).some(s => s.name === 'cabinet_ask')).toBe(false)

    // Simulate blank hijack appending cabinet-general selection on sealed seat -> sync restores cabinet-sealed
    sealedAgent.session.append('agent-preset/selected', { agentPreset: 'cabinet-general' })
    const rot = await harness.roster!.syncSeatPresetOrRotate(sealedSeat.id)
    expect(rot.rotated).toBe(false)
    expect(harness.host.getSeatById(sealedSeat.id)?.preset).toBe('cabinet-sealed')

    // S0 duplicate stale workspace pruning vs live workspace preservation
    const dupArchivedDir = join(harness.tempRoot, 'dup-archived')
    const dupLiveDir = join(harness.tempRoot, 'dup-live')
    mkdirSync(dupArchivedDir, { recursive: true })
    mkdirSync(dupLiveDir, { recursive: true })
    const dupArchivedWs = await harness.ctx.workspaceRegistry.create(dupArchivedDir, '高管幕僚台')
    const dupLiveWs = await harness.ctx.workspaceRegistry.create(dupLiveDir, '高管幕僚台')
    const archAgent = await harness.createAgent({ sessionId: 'sess-dup-arch', cwd: dupArchivedDir })
    const liveAgent = await harness.createAgent({ sessionId: 'sess-dup-live', cwd: dupLiveDir })
    await dupArchivedWs.attachSession(archAgent.id)
    await harness.ctx.workspaceRegistry.archiveSession(archAgent.id)
    await dupLiveWs.attachSession(liveAgent.id)

    const deskV2 = join(harness.tempRoot, 'desk-s0-relocated')
    mkdirSync(deskV2, { recursive: true })
    await harness.roster!.relocateDeskDir(deskV2)

    expect(existsSync(join(deskV2, '.cabinet-desk'))).toBe(true)
    const wsPathsAfter = harness.ctx.workspaceRegistry.list().map(w =>
      harness.ctx.workspaceRegistry.environments.mainDirectory(w.defaultEnvironmentId))
    expect(wsPathsAfter).not.toContain(dupArchivedDir)
    expect(wsPathsAfter).toContain(dupLiveDir)
    expect(wsPathsAfter).toContain(deskV2)
  }, 30_000)

  it('S2 async dispatch & sync cabinet_ask unwinding on real Agent (boot recovery, effort, busy_with_user, FIFO, waiting_approval, coalescing, circuit breaker)', async () => {
    const env = await createControlledRosterEnv({
      coalesceWindowMs: 40,
      maxConsecutiveWakes: 2,
      rootFallback: true,
      seedDispatches: [{
        dispatchId: 'dsp-stale-boot',
        fromSeatId: 'primary-old',
        fromSessionId: 'sess-old',
        toSeatId: 'ext-old',
        toDisplayName: 'Old Seat',
        title: 'Stale in-flight task',
        status: 'running',
        queuedAt: '2026-11-28T09:00:00Z',
        startedAt: '2026-11-28T09:00:05Z',
      }],
    })

    expect(env.roster.getActiveDispatches().some(d => d.dispatchId === 'dsp-stale-boot' && d.status === 'interrupted')).toBe(true)
    expect(env.roster.dismissDispatch('dsp-stale-boot')).toBe(true)
    expect(env.roster.getActiveDispatches()).toHaveLength(0)

    const bizPrivate = join(env.root, 'biz-private')
    mkdirSync(bizPrivate, { recursive: true })
    writeFileSync(join(bizPrivate, 'q4-secret.csv'), 'k,v\nmargin,42\n', 'utf8')

    const m0 = env.host.getManifest()
    const primarySeat = m0.seats.find(s => s.primary === true)!
    const extSeat = m0.seats.find(s => s.preset === 'cabinet-external')!
    const sealedSeat = m0.seats.find(s => s.preset === 'cabinet-sealed')!
    const primarySid = primarySeat.currentSessionId!
    const primaryAgent = env.ctx.agents.get(SessionId(primarySid))!
    const followups = env.followupsOf(primarySid)

    // Confidential authorized read dynamically taints primary
    env.host.commitManifest({
      ...m0,
      seats: m0.seats.map(s => (s.id === primarySeat.id ? { ...s, authorizedDirs: [{ path: bizPrivate, mode: 'read' }] } : s)),
    }, m0.revision)
    await env.ctx.waterfall(
      'tools/post-execute',
      makeToolExecution({ agent: primaryAgent, name: 'read', callId: ToolCallId('c-priv-1'), arguments: { file_path: join(bizPrivate, 'q4-secret.csv') } }),
      { isError: false, content: [], value: {} },
      async () => ({ kind: 'accept' as const }),
    )
    expect(env.host.taint.effective(primarySid).confidentialRead).toBe(true)
    env.host.taint.clear(primarySid)

    // Primary seat default reasoningEffort: 'low' + turn-intent deep/quick overrides via agent.model.select() (0.2.2)
    expect(primaryAgent.model.current()?.reasoningEffort).toBe(ReasoningEffortId('low'))
    // agent/request must never mutate provider/model/reasoningEffort in 0.2.2
    const reqCheck = await (primaryAgent.ctx as {
      waterfall(
        name: 'agent/request',
        req: { readonly agent: Agent; readonly turn: number; readonly step: number; readonly signal: AbortSignal },
        next: () => Promise<{ provider: string; model: string; reasoningEffort: ReturnType<typeof ReasoningEffortId> }>,
      ): Promise<{ reasoningEffort?: string }>
    }).waterfall(
      'agent/request',
      { agent: primaryAgent, turn: 1, step: 1, signal: new AbortController().signal },
      async () => ({ provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: ReasoningEffortId('medium') }),
    )
    expect(reqCheck.reasoningEffort).toBe(ReasoningEffortId('medium'))
    // Preserve 'off' when model explicitly sets off (flush microtasks so async check would have fired if moved).
    const baseRoute = primaryAgent.model.current()!
    primaryAgent.model.select({ provider: baseRoute.provider, model: baseRoute.model, reasoningEffort: ReasoningEffortId('off') })
    env.host.setTurnIntent(primarySid, { depthMode: 'deep' })
    await new Promise(resolve => setTimeout(resolve, 15))
    expect(primaryAgent.model.current()?.reasoningEffort).toBe(ReasoningEffortId('off'))
    // Raise 'low' -> 'high' on deep mode
    primaryAgent.model.select({ provider: baseRoute.provider, model: baseRoute.model, reasoningEffort: ReasoningEffortId('low') })
    env.host.setTurnIntent(primarySid, { depthMode: 'deep' })
    await vi.waitFor(() => {
      expect(primaryAgent.model.current()?.reasoningEffort).toBe(ReasoningEffortId('high'))
    }, { timeout: 2_000 })
    // BUG-417: preserve native 'max' when turnIntent.depthMode === 'deep'
    primaryAgent.model.select({ provider: baseRoute.provider, model: baseRoute.model, reasoningEffort: ReasoningEffortId('max') })
    env.host.setTurnIntent(primarySid, { depthMode: 'deep' })
    await new Promise(resolve => setTimeout(resolve, 15))
    expect(primaryAgent.model.current()?.reasoningEffort).toBe(ReasoningEffortId('max'))
    // Lower 'high' -> 'low' on explicit quick mode
    primaryAgent.model.select({ provider: baseRoute.provider, model: baseRoute.model, reasoningEffort: ReasoningEffortId('high') })
    env.host.setTurnIntent(primarySid, { depthMode: 'quick' })
    await vi.waitFor(() => {
      expect(primaryAgent.model.current()?.reasoningEffort).toBe(ReasoningEffortId('low'))
    }, { timeout: 2_000 })

    // Dispatch to ext & sealed in parallel with wait: false from a primary-topic session (root path by pre-materializing)
    const topicAgent = await env.harness.createAgent({
      sessionId: 's2-dispatch-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const topicSid = String(topicAgent.id)
    const topicFollowups = env.followupsOf(topicSid)
    await env.roster.ensureSeatSession(extSeat.id)
    await env.roster.ensureSeatSession(sealedSeat.id)
    const [r1Res, f1Res] = await Promise.all([
      execTool(env.ctx, topicAgent, 'ask-r1', 'cabinet_ask', { to: extSeat.id, title: '竞品调研', brief: 'Compare public tools', wait: false }),
      execTool(env.ctx, topicAgent, 'ask-f1', 'cabinet_ask', { to: sealedSeat.id, title: '利润核算', brief: 'Verify Q4 margin', wait: false }),
    ])
    const r1 = r1Res.value as { status: string; dispatchId: string; sessionId: string }
    const f1 = f1Res.value as { status: string; dispatchId: string; sessionId: string }
    expect(r1.status).toBe('dispatched')
    expect(f1.status).toBe('dispatched')

    const extAgent = env.ctx.agents.get(SessionId(r1.sessionId))!
    const sealedAgent = env.ctx.agents.get(SessionId(f1.sessionId))!

    // busy_with_user when human 1v1 turn active on sealedAgent
    Object.defineProperty(sealedAgent, 'status', { get: () => 'running', configurable: true })
    emitWithSeq(env.ctx, sealedAgent.session, 'user/message', { source: { kind: 'user' }, content: [] })
    const busyRes = await execTool(env.ctx, topicAgent, 'ask-busy', 'cabinet_ask', { to: sealedSeat.id, title: '插队', brief: 'Interrupt human' })
    expect((busyRes.value as { status: string }).status).toBe('busy_with_user')
    Object.defineProperty(sealedAgent, 'status', { get: () => 'idle', configurable: true })
    emitWithSeq(env.ctx, sealedAgent.session, 'turn/end', { turn: 1 })

    // Same-seat FIFO allows queuing second dispatch after snapshot messages
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: r1.dispatchId, fromSeatId: primarySeat.id }, content: [],
    })
    for (const snapKind of ['runtime-context', 'skill-catalog', 'time-context']) {
      emitWithSeq(env.ctx, extAgent.session, 'user/message', { source: { kind: snapKind, form: 'snapshot' }, content: [] })
    }
    const r2Res = await execTool(env.ctx, topicAgent, 'ask-r2', 'cabinet_ask', { to: extSeat.id, title: '补充调研', brief: 'Also check Grok' })
    const r2 = r2Res.value as { status: string; dispatchId: string }
    expect(r2.status).toBe('dispatched')

    // Start f1 on sealedAgent -> approval/asked wakes immediately (wake #1) -> decided -> both complete coalesced (wake #2)!
    emitWithSeq(env.ctx, sealedAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: f1.dispatchId, fromSeatId: primarySeat.id }, content: [],
    })
    emitWithSeq(env.ctx, sealedAgent.session, 'approval/asked', { id: 'ap-s2', toolName: 'write' })
    await vi.waitFor(() => { expect(topicFollowups).toHaveLength(1) }, { timeout: 2_000 })

    emitWithSeq(env.ctx, sealedAgent.session, 'approval/decided', { id: 'ap-s2', outcome: 'allowed-once' })
    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('External public summary', 1, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 1 })
    emitWithSeq(env.ctx, sealedAgent.session, 'assistant/message', syntheticAssistantPayload('Verified Q4 margin: 38.0%', 2, 1))
    emitWithSeq(env.ctx, sealedAgent.session, 'turn/end', { turn: 2 })
    expect(env.host.taint.effective(topicSid)).toMatchObject({ confidentialRead: true, untrustedInput: true })
    await vi.waitFor(() => { expect(topicFollowups).toHaveLength(2) }, { timeout: 2_000 })
    expect((topicFollowups[1] as { source: { dispatchIds: string[] } }).source.dispatchIds).toEqual([r1.dispatchId, f1.dispatchId])

    // Circuit breaker (`maxConsecutiveWakes = 2`): r2 suppresses wakeup until human user/message resets counter
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: r2.dispatchId, fromSeatId: primarySeat.id }, content: [],
    })
    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('Suppressed wake summary', 2, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 2 })
    await vi.waitFor(() => {
      expect(env.roster.getDispatches().find(d => d.dispatchId === r2.dispatchId)?.status).toBe('done')
    }, { timeout: 2_000 })
    // Negative: no wake may appear after the coalesce window. A quiet window is the only way to prove absence.
    await new Promise(r => setTimeout(r, 80))
    expect(topicFollowups).toHaveLength(2)

    emitWithSeq(env.ctx, topicAgent.session, 'user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '继续查一下' }] })
    // BUG-906: starting a new human turn flushes the circuit-breaker-parked `r2` settlement immediately.
    await vi.waitFor(() => { expect(topicFollowups).toHaveLength(3) }, { timeout: 2_000 })
    env.host.taint.clear(topicSid)
    const r3Res = await execTool(env.ctx, topicAgent, 'ask-r3', 'cabinet_ask', { to: extSeat.id, title: '重置后任务', brief: 'After reset' })
    expect(r3Res.isError).toBe(false)
    const r3 = r3Res.value as { dispatchId: string }
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: r3.dispatchId, fromSeatId: primarySeat.id }, content: [],
    })
    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('Post-reset summary', 3, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 3 })
    await vi.waitFor(() => { expect(topicFollowups).toHaveLength(4) }, { timeout: 2_000 })
    expect(followups).toHaveLength(0)
  }, 30_000)

  it('/096/105 & BUG-184: subagent write overflow degrades with audit, rejected verdict dedupes without waking, and archiving keeps late settle interrupted', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 3, deferSubagents: true })

    const m0 = env.host.getManifest()
    const primarySeat = m0.seats.find(s => s.primary === true)!
    const extSeat = m0.seats.find(s => s.preset === 'cabinet-external')!
    const primarySid = primarySeat.currentSessionId!
    const primaryAgent = env.ctx.agents.get(SessionId(primarySid))!
    const primaryFollowups = env.followupsOf(primarySid)
    const topicAgent = await env.harness.createAgent({
      sessionId: 'bug184-dispatch-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const topicSid = String(topicAgent.id)
    const topicFollowups = env.followupsOf(topicSid)

    // Dispatch subagent from primary-topic
    const dispatchedRes = await execTool(env.ctx, topicAgent, 'ask-sub-8', 'cabinet_ask', { to: extSeat.id, title: '八文件交付', brief: 'Produce 8 files' })
    const dispatched = dispatchedRes.value as { status: string; dispatchId: string; sessionId: string }
    expect(dispatched.status).toBe('dispatched')

    const childHandle = await env.ctx.agents.create({
      sessionId: SessionId(dispatched.sessionId),
      meta: { cwd: env.deskDir, agentPreset: 'cabinet-external', origin: 'subagent', parentSession: SessionId(topicSid) },
      agentOptions: { provider: 'mock', model: 'mock' },
      setup: async (agentCtx) => { await env.ctx.agentPresets.mount(agentCtx, 'cabinet-external') },
    })
    const childAgent = childHandle.agent

    const runWrite = async (agent: Agent, i: number) => {
      const exec = makeToolExecution({
        callId: ToolCallId(`${String(agent.id)}-w-${i}`),
        name: 'write',
        arguments: { file_path: join(env.deskDir, `probe-${String(agent.id)}-${i}.md`), content: 'x' },
        agent,
        tokenLabel: `tok-${i}`,
      })
      const decision = await env.ctx.waterfall('tools/pre-execute', exec, async (): Promise<PreToolDecision> => ({ kind: 'allow' }))
      const post = await env.ctx.waterfall('tools/post-execute', exec, { isError: false, content: [], value: {} }, async () => ({ kind: 'accept' as const }))
      return { decision, notice: post.additionalContexts?.[0] }
    }

    const noticeText = (notice: { readonly content?: readonly unknown[] } | undefined): string => {
      const block = notice?.content?.[0]
      if (block === null || typeof block !== 'object') return ''
      const text: unknown = Reflect.get(block, 'text')
      return typeof text === 'string' ? text : ''
    }
    const noticeSummary = (notice: { readonly source?: object } | undefined): string | undefined => {
      const source = notice?.source
      if (source === undefined) return undefined
      const summary: unknown = Reflect.get(source, 'summary')
      return typeof summary === 'string' ? summary : undefined
    }

    for (let i = 1; i <= 5; i += 1) {
      const r = await runWrite(childAgent, i)
      expect(r.decision.kind).toBe('allow')
      if (i >= 4) expect(noticeSummary(r.notice)).toBe(`写盘额度 ${i}/5`)
      // BUG-612: a never-approval specialist must be told the cap only audits — not blocks — before it hits the wall.
      if (i >= 4) expect(noticeText(r.notice)).toContain('不会被拦截')
    }
    for (let i = 6; i <= 8; i += 1) {
      const r = await runWrite(childAgent, i)
      expect(r.decision.kind).toBe('allow')
      expect(noticeText(r.notice)).toContain('已放行并审计')
    }
    expect(readIfcAuditEntries(env.dataDir, 20).filter(e => e.kind === 'write-budget-overflow-allowed')).toHaveLength(3)

    // Interactive root overflow inside its authorized workspace is auto-allowed with audit (no approval card)
    for (let i = 1; i <= 5; i += 1) await runWrite(primaryAgent, i)
    const rootOverflow = await runWrite(primaryAgent, 6)
    expect(rootOverflow.decision.kind).toBe('allow')
    expect(noticeSummary(rootOverflow.notice)).toBe('写盘额度 6/5（已自动放行）')
    expect(noticeText(rootOverflow.notice)).toContain('已自动放行并审计')
    expect(readIfcAuditEntries(env.dataDir, 20).some(e => e.kind === 'write-budget-overflow-allowed' && e.seatId === primarySeat.id)).toBe(true)
    emitSyntheticSessionEvent(env.ctx, primaryAgent.session, { type: 'user/message', seq: 1, time: Date.now(), data: { source: { kind: '派单回传', form: 'notice' }, content: [] } })
    expect((await runWrite(primaryAgent, 7)).decision.kind).toBe('allow')

    // Subagent approval/asked -> rejected dedupes on dispatch steps and does not wake caller
    const beforeWakes = topicFollowups.length
    const dispatchRecord = () => env.roster.getDispatches().find(d => d.dispatchId === dispatched.dispatchId)!
    for (const [idx, toolName] of ['write', 'edit'].entries()) {
      emitSyntheticSessionEvent(env.ctx, childAgent.session, { type: 'approval/asked', seq: idx * 2 + 1, time: Date.now(), data: { id: `ap-sub-${idx}`, toolName } })
      emitSyntheticSessionEvent(env.ctx, childAgent.session, { type: 'approval/decided', seq: idx * 2 + 2, time: Date.now(), data: { id: `ap-sub-${idx}`, outcome: 'rejected' } })
    }
    await vi.waitFor(() => {
      expect([...(dispatchRecord().steps ?? [])].filter(s => s.label === '审批被拒，按拒绝继续（该席位无审批通道）')).toHaveLength(1)
      expect(topicFollowups.length).toBe(beforeWakes)
    }, { timeout: 2_000 })

    env.spawnResolvers[0]!.resolve({ output: [{ type: 'text', text: '8 份文件全部落盘。' }], stopReason: 'completed' })
    await vi.waitFor(() => {
      expect(dispatchRecord().status).toBe('done')
      expect(topicFollowups.length).toBe(beforeWakes + 1)
    }, { timeout: 5_000, interval: 25 })
    expect(primaryFollowups).toHaveLength(0)

    // BUG-184: archiving a matter interrupts dispatch and refuses late settle overwrite
    const { matter } = await env.roster.openMatter({ title: '归档中专事', brief: '后台子代理跑一半被归档', originSessionId: primarySid })
    const matterAgent = env.ctx.agents.get(SessionId(matter.sessionId))!
    const matterFollowups = env.followupsOf(matter.sessionId)
    const archAsk = await execTool(env.ctx, matterAgent, 'ask-184', 'cabinet_ask', { to: extSeat.id, title: '长耗时调研', brief: '查数据', wait: false })
    const archDid = (archAsk.value as { dispatchId: string }).dispatchId
    const followBeforeArch = matterFollowups.length
    await env.roster.closeAndArchiveMatter(matter.matterId)
    expect(env.roster.getDispatches().find(d => d.dispatchId === archDid)?.status).toBe('interrupted')

    env.spawnResolvers[1]!.resolve({ output: [], stopReason: 'completed' })
    // Negative: the late settlement must be ignored after archive; wait out the settlement window.
    await new Promise(r => setTimeout(r, 40))
    const persisted = loadDispatchRecords(env.dataDir)
    expect(persisted.kind === 'ok' && persisted.value.find(d => d.dispatchId === archDid)?.status).toBe('interrupted')
    expect(matterFollowups.length).toBe(followBeforeArch)
  }, 30_000)

  it('/106 & BUG-208: interactive wait retargeting, suppression, and sawTurnStart gating in root-session fallback mode', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 3, rootFallback: true })

    const m0 = env.host.getManifest()
    const primarySeat = m0.seats.find(s => s.primary === true)!
    const extSeat = m0.seats.find(s => s.preset === 'cabinet-external')!
    const primaryAgent = await env.harness.createAgent({
      sessionId: 'bug208-dispatch-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const primarySid = String(primaryAgent.id)
    const followups = env.followupsOf(primarySid)

    // Pre-materialize external root session (triggers interactive root fallback mode)
    const extSid = await env.roster.ensureSeatSession(extSeat.id)
    const targetAgent = env.ctx.agents.get(SessionId(extSid))!

    // BUG-099/106: same-tick asked->decided(rejected) retargets queued notice; 2nd wakes waiting; 3rd suppressed
    const d1Res = await execTool(env.ctx, primaryAgent, 'ask-99', 'cabinet_ask', { to: extSeat.id, title: '公开信息核查', brief: 'Verify filings' })
    const d1 = (d1Res.value as { dispatchId: string }).dispatchId
    emitWithSeq(env.ctx, targetAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: d1, fromSeatId: primarySeat.id }, content: [],
    })
    emitWithSeq(env.ctx, targetAgent.session, 'approval/asked', { id: 'ap-int-1', toolName: 'write' })
    emitWithSeq(env.ctx, targetAgent.session, 'approval/decided', { id: 'ap-int-1', outcome: 'rejected' })
    await vi.waitFor(() => {
      expect(followups).toHaveLength(1)
      expect((followups[0] as { content: Array<{ text: string }> }).content[0]?.text).toContain('审批已有结果（审批被拒')
    }, { timeout: 2_000 })

    emitWithSeq(env.ctx, targetAgent.session, 'approval/asked', { id: 'ap-int-2', toolName: 'edit' })
    await vi.waitFor(() => { expect(followups).toHaveLength(2) }, { timeout: 2_000 })
    emitWithSeq(env.ctx, targetAgent.session, 'approval/asked', { id: 'ap-int-3', toolName: 'write' })
    // Negative: a second pending approval must not add another wake; wait out the coalesce window.
    await new Promise(r => setTimeout(r, 50))
    expect(followups).toHaveLength(2)

    emitWithSeq(env.ctx, targetAgent.session, 'approval/decided', { id: 'ap-int-2', outcome: 'allowed-once' })
    emitWithSeq(env.ctx, targetAgent.session, 'approval/decided', { id: 'ap-int-3', outcome: 'allowed-once' })
    emitWithSeq(env.ctx, targetAgent.session, 'assistant/message', syntheticAssistantPayload('Public filings verified: 3 matches.', 1, 1))
    emitWithSeq(env.ctx, targetAgent.session, 'turn/end', { turn: 1 })
    await vi.waitFor(() => { expect(followups).toHaveLength(3) }, { timeout: 2_000 })

    // BUG-208: FIFO Task 1 events emitted BEFORE Task 2's turn/start never unblock wait=true Task 2
    const t1Res = await execTool(env.ctx, primaryAgent, 'ask-208-1', 'cabinet_ask', { to: extSeat.id, title: 'Task 1', brief: 'BG 1', wait: false })
    const t1Did = (t1Res.value as { dispatchId: string }).dispatchId
    emitWithSeq(env.ctx, targetAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', dispatchId: t1Did, fromSeatId: primarySeat.id }, content: [],
    })

    let settled = false
    const waitPromise = execTool(env.ctx, primaryAgent, 'ask-208-2', 'cabinet_ask', { to: extSeat.id, title: 'Task 2', brief: 'Wait 2', wait: true }).then((r) => {
      settled = true
      return r.value as { status: string; reply?: string }
    })
    await nextMacrotask()
    emitWithSeq(env.ctx, targetAgent.session, 'turn/start', { turn: 2 })
    emitWithSeq(env.ctx, targetAgent.session, 'approval/asked', { id: 'ap-t1', toolName: 'write' })
    emitWithSeq(env.ctx, targetAgent.session, 'tool/call', { name: 'ask_user_question', callId: 'q-t1' })
    emitWithSeq(env.ctx, targetAgent.session, 'turn/end', { turn: 2 })
    // Negative: Task 1's events must not settle Task 2; wait out the coalesce window.
    await new Promise(r => setTimeout(r, 20))
    expect(settled).toBe(false)

    // Real DSH order: `turn/start` is appended before the claiming `user/message(cabinet-consult)`.
    const task2 = env.roster.getDispatches().find(d => d.title === 'Task 2' && d.executionMode === 'root-session')
    if (task2 === undefined) throw new Error('Task 2 dispatch record missing')
    emitWithSeq(env.ctx, targetAgent.session, 'turn/start', { turn: 3 })
    emitWithSeq(env.ctx, targetAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: task2.dispatchId, fromSeatId: primarySeat.id }, content: [],
    })
    emitWithSeq(env.ctx, targetAgent.session, 'assistant/message', syntheticAssistantPayload('Task 2 real answer', 3, 1))
    emitWithSeq(env.ctx, targetAgent.session, 'turn/end', { turn: 3 })
    const outcome = await waitPromise
    expect(outcome.status).toBe('completed')
    expect(outcome.reply).toContain('Task 2 real answer')
  }, 30_000)

  it('/098/103 & BUG-109/110/111/113/114: matter conversation states, tool-event deliverables, pending answers, milestones, and empty-inbox routines', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    mkdirSync(join(harness.deskDir, 'inbox'), { recursive: true })

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const primaryAgent = harness.ctx.agents.get(SessionId(primarySeat.currentSessionId!))!
    const primaryFollowups: unknown[] = []
    attachFollowupSpy(primaryAgent, primaryFollowups)

    const { matter } = await harness.roster!.openMatter({
      title: '闲聊与待拍板验证',
      brief: '初始任务简述',
      originSessionId: primarySeat.currentSessionId!,
    })
    const matterAgent = harness.ctx.agents.get(SessionId(matter.sessionId))!
    const matterFollowups: unknown[] = []
    attachFollowupSpy(matterAgent, matterFollowups)
    const current = () => harness.host.getMatterById(matter.matterId)!

    // Plain turn -> `turned`, preserves non-substantive summary
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'user/message', seq: 1, time: Date.now(), data: { source: { kind: 'user' }, content: [{ type: 'text', text: '你好' }] } })
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'assistant/message', seq: 2, time: Date.now(), data: syntheticAssistantPayload('这个画面没有推送通道，机制说明如下。', 1, 1) })
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'turn/end', seq: 3, time: Date.now(), data: { turn: 1 } })
    expect(current().status).toBe('turned')
    expect(current().summary).toBe('初始任务简述')

    // ask_user_question flips pendingQuestion on/off
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'tool/call', seq: 4, time: Date.now(), data: { name: 'ask_user_question', callId: 'q-1' } })
    expect(current().pendingQuestion).toBe(true)
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'tool/result', seq: 5, time: Date.now(), data: { message: { toolCallId: 'q-1', name: 'ask_user_question', content: [] } } })
    expect(current().pendingQuestion).toBe(false)

    // `present` tool call with `for review` README -> `pending_confirm` + structured items + Lobby answer
    const dlvDir = join(harness.deskDir, 'deliverables', '2026-12-01-party')
    mkdirSync(dlvDir, { recursive: true })
    writeFileSync(join(dlvDir, 'README.md'), '# Party\n\n状态：for review（待主人拍板）\n\n## 需要你拍板\n\n- 预算档位：A / B\n- 截止日期', 'utf8')
    writeFileSync(join(dlvDir, '01-plan.md'), '# 主方案\n\n## 结论与建议\n\n推荐 B 档 15,000 元，覆盖 40 人。', 'utf8')

    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, {
      type: 'tool/call', seq: 6, time: Date.now(),
      data: { name: 'present', callId: 'p-1', arguments: JSON.stringify({ files: [{ path: join(dlvDir, '01-plan.md') }, { path: join(dlvDir, 'README.md') }] }) },
    })
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, {
      type: 'tool/result', seq: 7, time: Date.now(),
      data: { message: { toolCallId: 'p-1', name: 'present', content: [], isError: false } },
    })
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'assistant/message', seq: 8, time: Date.now(), data: syntheticAssistantPayload('细节都在文件里。', 2, 1) })
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, { type: 'turn/end', seq: 9, time: Date.now(), data: { turn: 2 } })

    expect(current().status).toBe('pending_confirm')
    expect(current().deliverableState).toBe('review')
    expect(current().pendingItems?.map(i => i.label)).toEqual(['预算档位：A / B', '截止日期'])
    expect(current().summary).toBe('推荐 B 档 15,000 元，覆盖 40 人。')

    const beforeAns = matterFollowups.length
    const answered = await harness.roster!.answerMatterPendingItems({ matterId: matter.matterId })
    expect(matterFollowups.length).toBe(beforeAns + 1)
    expect(answered.pendingItems).toEqual([])
    expect(answered.status).toBe('active')
    // BUG-420: polling reconcileActiveMatters must NOT snap back to pending_confirm over the pre-answer draft deliverable
    expect(harness.roster!.reconcileActiveMatters()).toBe(0)
    expect(current().status).toBe('active')
    emitWithSeq(harness.ctx, matterAgent.session, 'turn/end', { turn: 3 })
    harness.roster!.reconcileActiveMatters()
    expect(current().status).toBe('turned')

    // BUG-114: empty-inbox routine refuses to wake seat and records reason
    mkdirSync(join(harness.dataDir, 'shared'), { recursive: true })
    writeFileSync(join(harness.dataDir, 'shared', 'routines.json'), JSON.stringify([{
      id: 'inbox-finance-check', title: '桌台表格离线核验', trigger: 'desk-inbox', triggerLabel: '收件箱新文件',
      seatId: primarySeat.id, prompt: '核验桌台表格', enabled: true,
    }]), 'utf8')
    const wakesBefore = primaryFollowups.length
    const run = await harness.roster!.runRoutineNow('inbox-finance-check')
    expect(run.skipped).toBe(true)
    expect(run.notice).toContain('收件箱当前为空')
    expect(primaryFollowups.length).toBe(wakesBefore)
    const persisted = JSON.parse(readFileSync(join(harness.dataDir, 'shared', 'routines.json'), 'utf8')) as Array<{ lastTrigger?: { kind: string; reason: string } }>
    expect(persisted[0]?.lastTrigger).toMatchObject({ kind: 'manual', reason: '手动试跑（收件箱当前为空）' })
  }, 30_000)

  it(', BUG-259, BUG-283, BUG-286, BUG-287: locks reflection merge, recovers parent lineage, scopes deltas, taints reused matter contextFiles & blocks symlinked README verify', async () => {
    const harness = await createRealCabinetHarness()
    activeHarnesses.push(harness)
    await harness.roster!.reconcileSeats()
    const seats = harness.host.getManifest().seats
    const primary = seats.find(s => s.primary === true) ?? seats[0]!
    const ext = seats.find(s => s.preset === 'cabinet-external')!
    const primarySid = primary.currentSessionId!
    const extSid = ext.currentSessionId!

    // BUG-283: scoped seat deltas do not leak to other seats; long shared queues consume incrementally
    harness.host.recordMemoryChange('PRIVATE_SECRET_RULE', { seatId: 'sealed-only' })
    expect(harness.host.consumeMemoryDeltaForSession(extSid, ext.id)).toBeUndefined()
    for (let i = 0; i < 6; i += 1) {
      harness.host.recordMemoryChange(`Shared rule ${i}: ${'x'.repeat(70)}`)
    }
    const batch1 = harness.host.consumeMemoryDeltaForSession(primarySid, primary.id)
    const batch2 = harness.host.consumeMemoryDeltaForSession(primarySid, primary.id)
    expect(batch1).toContain('Shared rule 0')
    expect(batch2).toBeDefined()
    expect(batch2).not.toContain('Shared rule 0')

    // BUG-286: openMatter reuse taints confidential contextFiles
    const { matter } = await harness.roster!.openMatter({
      title: 'Reuse taint check',
      brief: 'Initial brief',
      originSessionId: primarySid,
    })
    expect(harness.host.taint.effective(matter.sessionId).confidentialRead).toBe(false)
    await harness.roster!.openMatter({
      title: 'Reuse taint check',
      brief: 'Followup with secret file',
      originSessionId: primarySid,
      contextFiles: [join(harness.dataDir, 'shared', 'confidential', 'board.md')],
    })
    expect(harness.host.taint.effective(matter.sessionId).confidentialRead).toBe(true)

    // BUG-259: parentChainOf lazily resolves subagent -> matter lineage from mattersCache
    harness.host.bindSubagentSeat('sub-orphan-1', ext.id, matter.matterId)
    expect(harness.host.parentChainOf('sub-orphan-1')).toContain(matter.sessionId)

    // BUG-287: verify_deliverable directory fallback refuses symlinked README.md
    const extAgent = harness.ctx.agents.get(SessionId(extSid))!
    const sneakyDir = join(harness.deskDir, 'deliverables', 'sneaky-dir')
    mkdirSync(sneakyDir, { recursive: true })
    const confTarget = join(harness.dataDir, 'shared', 'confidential', 'trap.md')
    writeFileSync(confTarget, '# SECRET_TITLE\n', 'utf8')
    symlinkSync(confTarget, join(sneakyDir, 'README.md'))
    const verifyRes = await execTool(harness.ctx, extAgent, 'v-link', 'verify_deliverable', { file_path: sneakyDir })
    const vObj = verifyRes.value as { ok?: boolean; issues?: string[] } | undefined
    expect(vObj?.ok ?? false).toBe(false)
  }, 30_000)

  it('/268/269/270/272/275/277/278/280/285: serializes settlements, skips running/error misreport, tracks root fallback waits, preserves question:* & locks openMatter', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5, deferSubagents: true })
    activeHarnesses.push(env.harness)
    const primarySeat = env.host.getManifest().seats.find(s => s.primary)!
    const sealedSeat = env.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    const primaryAgent = env.ctx.agents.get(SessionId(primarySeat.currentSessionId!))!

    // BUG-278: concurrent openMatter calls with identical title serialize and create only ONE matter
    const [m1, m2] = await Promise.all([
      env.roster.openMatter({ title: 'Same Concurrent Matter', brief: 'Brief 1', originSessionId: primarySeat.currentSessionId! }),
      env.roster.openMatter({ title: 'Same Concurrent Matter', brief: 'Brief 2', originSessionId: primarySeat.currentSessionId! }),
    ])
    expect(m1.matter.matterId).toBe(m2.matter.matterId)
    expect(m2.reused).toBe(true)

    // BUG-245: active reused matter with existing confirmed deliverable stays 'active' until turn/end
    const dDir = join(env.deskDir, 'deliverables', 'conc-dlv')
    mkdirSync(dDir, { recursive: true })
    writeFileSync(join(dDir, 'README.md'), '状态：confirmed\n', 'utf8')
    seedTestMatter(env.host, { ...env.host.getMatterById(m1.matter.matterId)!, deliverableDirs: ['deliverables/conc-dlv'], status: 'active' })
    env.roster.reconcileActiveMatters()
    expect(env.host.getMatterById(m1.matter.matterId)?.status).toBe('active')

    // BUG-275: multiple ask_user_question interactions keep pendingQuestion true until last question result
    const mAgent = env.ctx.agents.get(SessionId(m1.matter.sessionId))!
    emitWithSeq(env.ctx, mAgent.session, 'tool/call', { name: 'ask_user_question', callId: 'qa-1' })
    emitWithSeq(env.ctx, mAgent.session, 'tool/call', { name: 'ask_user_question', callId: 'qa-2' })
    expect(env.host.getMatterById(m1.matter.matterId)?.pendingQuestion).toBe(true)
    emitWithSeq(env.ctx, mAgent.session, 'tool/result', { message: { toolCallId: 'qa-1', name: 'ask_user_question', content: [] } })
    expect(env.host.getMatterById(m1.matter.matterId)?.pendingQuestion).toBe(true)
    emitWithSeq(env.ctx, mAgent.session, 'tool/result', { message: { toolCallId: 'qa-2', name: 'ask_user_question', content: [] } })
    expect(env.host.getMatterById(m1.matter.matterId)?.pendingQuestion).toBe(false)

    // BUG-285: agent-message and subagent-settled reset turn write budget
    env.host.writeBudget.recordCommittedWrite(primarySeat.currentSessionId!, 'write')
    expect(env.host.writeBudget.currentCount(primarySeat.currentSessionId!)).toBe(1)
    emitWithSeq(env.ctx, primaryAgent.session, 'user/message', { source: { kind: 'agent-message' }, content: [] })
    expect(env.host.writeBudget.currentCount(primarySeat.currentSessionId!)).toBe(0)
    env.host.writeBudget.recordCommittedWrite(primarySeat.currentSessionId!, 'write')
    emitWithSeq(env.ctx, primaryAgent.session, 'user/message', { source: { kind: 'subagent-settled' }, content: [] })
    expect(env.host.writeBudget.currentCount(primarySeat.currentSessionId!)).toBe(0)

    // BUG-277: rotateSeat rejects busy seat instead of silently leaving old session running
    Object.defineProperty(primaryAgent, 'status', { get: () => 'running', configurable: true })
    await expect(env.roster.rotateSeat(primarySeat.id)).rejects.toThrow()
    Object.defineProperty(primaryAgent, 'status', { get: () => 'idle', configurable: true })

    // BUG-268/269: settleAsyncDispatch error wakes caller with failure copy (never '已完成')
    const errTopic = await env.harness.createAgent({
      sessionId: 'bug268-dispatch-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const followups = env.followupsOf(String(errTopic.id)) as Array<{ content?: Array<{ text?: string }> }>
    await env.roster.ensureSeatSession(sealedSeat.id)
    const errAsk = await execTool(env.ctx, errTopic, 'ask-err', 'cabinet_ask', {
      to: sealedSeat.id, title: 'Failure test', brief: 'run',
    })
    const errDsp = (errAsk.value as { dispatchId: string; sessionId: string })
    const errResolver = env.spawnResolvers.find(r => r.childId === errDsp.sessionId)
    expect(errResolver).toBeDefined()
    errResolver!.resolve({ output: [{ type: 'text', text: 'boom' }], stopReason: 'aborted' as never })
    await vi.waitFor(() => {
      expect(followups.some(f => (f.content?.[0]?.text ?? '').includes('执行失败') && !(f.content?.[0]?.text ?? '').includes('已完成'))).toBe(true)
    }, { timeout: 2000 })

    // BUG-377: cabinet_ask spawn error & wait:true error exit must NOT leave matter stuck active or phantom linkedDispatchIds
    const openedMatter = await env.roster.openMatter({
      title: 'Spawn Fail Matter',
      brief: 'Test error rollback',
      originSessionId: primarySeat.currentSessionId!,
    })
    const m377Agent = env.ctx.agents.get(SessionId(openedMatter.matter.sessionId))!
    emitWithSeq(env.ctx, m377Agent.session, 'turn/start', {})
    emitWithSeq(env.ctx, m377Agent.session, 'turn/end', { reason: { kind: 'completed' } })
    expect(env.host.getMatterById(openedMatter.matter.matterId)?.status).toBe('turned')

    const subagentsSvc = env.ctx.subagents as {
      startActivation: (...args: unknown[]) => Promise<unknown>
      sendMessage: (...args: unknown[]) => Promise<unknown>
    }
    env.roster.reconcileActiveMatters()
    const origStart = subagentsSvc.startActivation
    const origSend = subagentsSvc.sendMessage
    subagentsSvc.startActivation = async () => { throw new Error('spawn exploded') }
    subagentsSvc.sendMessage = async () => { throw new Error('send exploded') }
    try {
      const spawnFailRes = await execTool(env.ctx, m377Agent, 'ask-spawn-fail', 'cabinet_ask', {
        to: sealedSeat.id, title: 'Broken Spawn', brief: 'should rollback',
      })
      expect((spawnFailRes.value as { status: string }).status).toBe('error')
      const afterSpawnFail = env.host.getMatterById(openedMatter.matter.matterId)!
      expect(afterSpawnFail.status).toBe('turned')
      expect(afterSpawnFail.linkedDispatchIds).toEqual([])
      expect(env.roster.reconcileActiveMatters()).toBe(0)
      expect(env.host.getMatterById(openedMatter.matter.matterId)!.status).toBe('turned')

      // wait:true error exit also resets matter out of active
      subagentsSvc.startActivation = async () => ({
        result: Promise.resolve({ stopReason: 'error', diagnostic: 'model crashed', output: [] }),
      })
      const waitFailRes = await execTool(env.ctx, m377Agent, 'ask-wait-fail', 'cabinet_ask', {
        to: sealedSeat.id, title: 'Wait Error', brief: 'returns stopReason error', wait: true,
      })
      expect((waitFailRes.value as { status: string }).status).toBe('error')
      expect(env.host.getMatterById(openedMatter.matter.matterId)!.status).toBe('turned')
    } finally {
      subagentsSvc.startActivation = origStart
      subagentsSvc.sendMessage = origSend
    }

    // BUG-378: answering pending items followed by turn/end (without modifying deliverable files) never resurrects answered pendingItems
    const delivRel = 'deliverables/2026-bug378-plan'
    mkdirSync(join(env.deskDir, delivRel), { recursive: true })
    writeFileSync(join(env.deskDir, delivRel, 'README.md'), '# 方案\n\n状态：for review\n\n## 需要你拍板\n\n- 预算档位：A 档 / B 档\n', 'utf8')
    const matter378 = await env.roster.openMatter({
      title: 'Pending Answer Matter',
      brief: 'Need principal decision',
      originSessionId: primarySeat.currentSessionId!,
    })
    const m378Agent = env.ctx.agents.get(SessionId(matter378.matter.sessionId))!
    seedTestMatter(env.host, { ...env.host.getMatterById(matter378.matter.matterId)!, deliverableDirs: [delivRel] })
    env.roster.reconcileActiveMatters()
    const beforeAnswer = env.host.getMatterById(matter378.matter.matterId)!
    expect(beforeAnswer.pendingItems?.length).toBeGreaterThan(0)
    await env.roster.answerMatterPendingItems({ matterId: matter378.matter.matterId, answer: '选 A 档' })
    expect(env.host.getMatterById(matter378.matter.matterId)?.pendingItems ?? []).toEqual([])
    emitWithSeq(env.ctx, m378Agent.session, 'turn/start', {})
    emitWithSeq(env.ctx, m378Agent.session, 'assistant/message', { message: createAssistantMessage({ content: [{ type: 'text', text: '收到，已按 A 档推进。' }], source: { provider: 'mock', model: 'mock' } }) })
    emitWithSeq(env.ctx, m378Agent.session, 'turn/end', { reason: { kind: 'completed' } })
    const afterTurnEnd = env.host.getMatterById(matter378.matter.matterId)!
    expect(afterTurnEnd.pendingItems ?? []).toEqual([])
    expect(afterTurnEnd.pendingQuestion).toBe(false)
    expect(afterTurnEnd.status).toBe('pending_confirm')

    // BUG-419: timed ask_user_question returning { pending: true } enters `continued` and keeps pendingQuestion: true
    // until user-question-reply
    emitWithSeq(env.ctx, m378Agent.session, 'tool/call', { name: 'ask_user_question', callId: 'qa-timed-1' })
    expect(env.host.getMatterById(matter378.matter.matterId)?.pendingQuestion).toBe(true)
    emitWithSeq(env.ctx, m378Agent.session, 'tool/result', {
      message: { role: 'tool', toolCallId: 'qa-timed-1', content: [{ type: 'text', text: JSON.stringify({ pending: true, callId: 'qa-timed-1' }) }] },
    })
    expect(env.host.getMatterById(matter378.matter.matterId)?.pendingQuestion).toBe(true)
    emitWithSeq(env.ctx, m378Agent.session, 'turn/end', { reason: { kind: 'completed' } })
    expect(env.host.getMatterById(matter378.matter.matterId)?.pendingQuestion).toBe(true)
    emitWithSeq(env.ctx, m378Agent.session, 'user/message', {
      id: 'msg-uq-1',
      source: { kind: 'user-question-reply', callId: 'qa-timed-1' },
      content: [{ type: 'text', text: JSON.stringify({ answers: [{ id: 'q1', answer: '确认' }] }) }],
    })
    expect(env.host.getMatterById(matter378.matter.matterId)?.pendingQuestion).toBe(false)

    // BUG-382: concurrent/queued routines + intervening normal user turn settle each routine accurately
    const { saveRoutines } = await import('cabinet-core')
    saveRoutines(env.dataDir, [
      { id: 'rt-a', title: '例程甲', prompt: '执行甲', trigger: 'manual', triggerLabel: '手动', seatId: primarySeat.id, enabled: true },
      { id: 'rt-b', title: '例程乙', prompt: '执行乙', trigger: 'manual', triggerLabel: '手动', seatId: primarySeat.id, enabled: true },
    ])
    await env.roster.runRoutineNow('rt-a')
    await env.roster.runRoutineNow('rt-b')
    const routineSid = await env.roster.ensureRoutineSession(primarySeat.id)
    const routineAgent = env.ctx.agents.get(SessionId(routineSid))!
    // Normal user turn finishes first -> must NOT close rt-a or rt-b
    emitWithSeq(env.ctx, primaryAgent.session, 'user/message', { content: [{ type: 'text', text: '普通日常提问' }], source: { kind: 'user' } })
    emitWithSeq(env.ctx, primaryAgent.session, 'turn/end', { reason: { kind: 'completed' } })
    expect(env.roster.getRoutines().find(r => r.id === 'rt-a')?.lastStatus).toBe('running')
    expect(env.roster.getRoutines().find(r => r.id === 'rt-b')?.lastStatus).toBe('running')
    // Routine A turn runs & finishes -> settles ONLY rt-a
    emitWithSeq(env.ctx, routineAgent.session, 'user/message', { content: [{ type: 'text', text: '[Routine: 例程甲]\n执行甲' }], source: { kind: 'user' } })
    emitWithSeq(env.ctx, routineAgent.session, 'turn/end', { reason: { kind: 'completed' } })
    expect(env.roster.getRoutines().find(r => r.id === 'rt-a')?.lastStatus).toBe('ok')
    expect(env.roster.getRoutines().find(r => r.id === 'rt-b')?.lastStatus).toBe('running')
    // Routine B turn runs & finishes -> settles rt-b
    emitWithSeq(env.ctx, routineAgent.session, 'user/message', { content: [{ type: 'text', text: '[Routine: 例程乙]\n执行乙' }], source: { kind: 'user' } })
    emitWithSeq(env.ctx, routineAgent.session, 'turn/end', { reason: { kind: 'completed' } })
    expect(env.roster.getRoutines().find(r => r.id === 'rt-b')?.lastStatus).toBe('ok')
  }, 30_000)

  it('sibling dispatches stamp only the bundle their own child session observed', async () => {
    const seedDispatch = (
      dispatchId: string,
      seat: { readonly id: string; readonly displayName: string },
      childSessionId: string,
    ): DispatchRecord => ({
      dispatchId,
      fromSeatId: 'primary',
      fromSessionId: 'sess-primary',
      toSeatId: seat.id,
      toDisplayName: seat.displayName,
      title: dispatchId,
      status: 'running',
      queuedAt: '2026-12-03T01:00:00.000Z',
      childSessionId,
      toSessionId: childSessionId,
    })
    const env = await createControlledRosterEnv({ seedDispatches: [
      seedDispatch('dsp-a', { id: 'seat-a', displayName: '财务' }, 'sess-dsp-a'),
      seedDispatch('dsp-b', { id: 'seat-b', displayName: '调研' }, 'sess-dsp-b'),
    ] })
    const childA = await env.harness.createAgent({ sessionId: 'sess-dsp-a' })
    const childB = await env.harness.createAgent({ sessionId: 'sess-dsp-b' })

    const dirA = 'deliverables/2026-12-03-rd-cost-roi'
    const dirB = 'deliverables/2026-11-29-rd-transformation-tooling'
    for (const dir of [dirA, dirB]) {
      mkdirSync(join(env.deskDir, dir), { recursive: true })
      writeFileSync(join(env.deskDir, dir, 'README.md'), '# 交付\n\n状态：confirmed\n')
    }
    const emitPresent = (session: Agent['session'], callId: string, dir: string): void => {
      emitWithSeq(env.ctx, session, 'tool/call', {
        name: 'present',
        callId,
        arguments: JSON.stringify({ files: [{ path: join(env.deskDir, dir, 'README.md') }] }),
      })
      emitWithSeq(env.ctx, session, 'tool/result', {
        message: { role: 'tool', toolCallId: callId, name: 'present', content: [], isError: false },
      })
    }
    emitPresent(childA.session, 'present-a', dirA)
    emitPresent(childB.session, 'present-b', dirB)

    const recordA = env.roster.getDispatches().find(record => record.dispatchId === 'dsp-a')!
    const recordB = env.roster.getDispatches().find(record => record.dispatchId === 'dsp-b')!
    expect(recordA.deliverableDir).toBe(dirA)
    expect(recordB.deliverableDir).toBe(dirB)
  }, 30_000)

  it('/426: answering one pending item keeps the siblings across turn/end and reconcile', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5 })
    const primarySeat = env.host.getManifest().seats.find(s => s.primary)!
    const opened = await env.roster.openMatter({
      title: 'Partial Pending Answer',
      brief: 'Three decisions, answer one',
      originSessionId: primarySeat.currentSessionId!,
    })
    const rel = 'deliverables/2026-bug425-partial'
    mkdirSync(join(env.deskDir, rel), { recursive: true })
    writeFileSync(join(env.deskDir, rel, 'README.md'), [
      '# 方案',
      '',
      '状态：for review（待主人拍板）',
      '',
      '## 需要你拍板',
      '',
      '- 预算档位：A 档 / B 档',
      '- 参加人数上限',
      '- 具体出发日期',
    ].join('\n'), 'utf8')
    seedTestMatter(env.host, { ...env.host.getMatterById(opened.matter.matterId)!, deliverableDirs: [rel] })
    env.roster.reconcileActiveMatters()
    const before = env.host.getMatterById(opened.matter.matterId)!
    expect(before.pendingItems?.map(item => item.label)).toEqual(['预算档位：A 档 / B 档', '参加人数上限', '具体出发日期'])
    expect(new Set(before.pendingItems?.map(item => item.id)).size).toBe(3)

    const first = before.pendingItems![0]!
    await env.roster.answerMatterPendingItems({ matterId: opened.matter.matterId, itemId: first.id, answer: '选 B 档' })
    const afterAnswer = env.host.getMatterById(opened.matter.matterId)!
    expect(afterAnswer.pendingItems?.map(item => item.label)).toEqual(['参加人数上限', '具体出发日期'])
    expect(afterAnswer.pendingItems?.some(item => item.id === first.id)).toBe(false)

    const agent = env.ctx.agents.get(SessionId(opened.matter.sessionId))!
    emitWithSeq(env.ctx, agent.session, 'turn/start', {})
    emitWithSeq(env.ctx, agent.session, 'assistant/message', { message: createAssistantMessage({ content: [{ type: 'text', text: '收到，按 B 档推进；其余两项继续挂着。' }], source: { provider: 'mock', model: 'mock' } }) })
    emitWithSeq(env.ctx, agent.session, 'turn/end', { reason: { kind: 'completed' } })
    const afterTurn = env.host.getMatterById(opened.matter.matterId)!
    expect(afterTurn.pendingItems?.map(item => item.label)).toEqual(['参加人数上限', '具体出发日期'])

    env.roster.reconcileActiveMatters()
    const afterReconcile = env.host.getMatterById(opened.matter.matterId)!
    expect(afterReconcile.pendingItems?.map(item => item.label)).toEqual(['参加人数上限', '具体出发日期'])
    expect(afterReconcile.status).toBe('pending_confirm')
  }, 30_000)

  it('releases subagent write ownership when a dispatch settles, before the child agent is disposed', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 3, deferSubagents: true })
    const seats = env.host.getManifest().seats
    const externalSeat = seats.find(s => s.preset === 'cabinet-external')!
    const callerTopic = await env.harness.createAgent({
      sessionId: 'owner-settle-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })

    const dispatchedRes = await execTool(env.ctx, callerTopic, 'ask-owner-settle', 'cabinet_ask', {
      to: externalSeat.id,
      title: '写所有权结算',
      brief: '验证 dispatch 终结释放路径所有权',
      wait: false,
    })
    const dispatched = dispatchedRes.value as { readonly status: string; readonly dispatchId: string; readonly sessionId: string }
    expect(dispatched.status).toBe('dispatched')

    const path = join(env.deskDir, 'deliverables', 'ownership-settle.md')
    expect(env.host.subagentWriteOwnership.claimOrCheck(dispatched.sessionId, path)).toEqual({ ok: true })
    expect(env.host.subagentWriteOwnership.ownerOf(path)).toBe(dispatched.sessionId)

    const resolver = env.spawnResolvers.find(r => r.childId === dispatched.sessionId)
    expect(resolver).toBeDefined()
    resolver!.resolve({ output: [{ type: 'text', text: '已完成。' }], stopReason: 'completed' })
    await vi.waitFor(() => {
      expect(env.roster.getDispatches().find(d => d.dispatchId === dispatched.dispatchId)?.status).toBe('done')
    }, { timeout: 5_000, interval: 25 })
    expect(env.host.subagentWriteOwnership.ownerOf(path)).toBeUndefined()
  }, 30_000)

  it('M4: revise_memory edits/deletes single match via MemoryWriteFacade, stops when ambiguous, and rejects untrusted', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const sealedSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')
    const primarySeat = manifest.seats.find(s => s.primary === true)
    expect(sealedSeat).toBeDefined()
    expect(primarySeat).toBeDefined()
    if (sealedSeat === undefined || primarySeat === undefined || primarySeat.currentSessionId === undefined) return

    const sealedAgent = await harness.createAgent({ sessionId: 'sess-rev-sealed', seatId: sealedSeat.id, presetId: 'cabinet-sealed' })
    const primaryAgent = harness.ctx.agents.get(SessionId(primarySeat.currentSessionId))
    expect(primaryAgent).toBeDefined()
    if (primaryAgent === undefined) return

    expect(harness.ctx.tools.getAll(primaryAgent).some(s => s.name === 'revise_memory')).toBe(true)
    expect(harness.ctx.tools.getAll(sealedAgent).some(s => s.name === 'revise_memory')).toBe(false)

    await execTool(harness.ctx, primaryAgent, 'rev-seed-1', 'remember_preference', {
      bullet: '**周报格式**：先写结论再写背景',
      targetFile: 'USER.md',
    })
    await execTool(harness.ctx, primaryAgent, 'rev-seed-2', 'remember_preference', {
      bullet: '**周报时间**：每周五下午五点发送',
      targetFile: 'USER.md',
    })

    // 1. Multiple matches -> ambiguous with zero disk write
    const beforeAmb = readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')
    const ambRes = await execTool(harness.ctx, primaryAgent, 'rev-amb', 'revise_memory', {
      action: 'edit',
      query: '周报',
      newBullet: '**周报格式**：只看风险',
    })
    const ambVal = ambRes.value as { status?: string; candidates?: readonly string[] }
    expect(ambVal.status).toBe('ambiguous')
    expect(ambVal.candidates?.length).toBe(2)
    expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).toBe(beforeAmb)

    // 2. Zero matches -> not_found
    const nfRes = await execTool(harness.ctx, primaryAgent, 'rev-nf', 'revise_memory', {
      action: 'delete',
      query: '不存在的条目',
    })
    expect((nfRes.value as { status?: string }).status).toBe('not_found')

    // 3. Unique match -> edits cleanly with manual_edit provenance and facade opId undo
    const editRes = await execTool(harness.ctx, primaryAgent, 'rev-ed', 'revise_memory', {
      action: 'edit',
      query: '周报时间',
      newBullet: '**周报时间**：改到周四下午四点',
    })
    const editVal = editRes.value as { status?: string; opId?: string }
    expect(editVal.status).toBe('applied')
    expect(editVal.opId).toBeDefined()
    expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).toContain('改到周四下午四点')
    expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).not.toContain('每周五下午五点发送')

    const facade = harness.ctx.get('cabinetMemoryWrites')
    expect(facade).toBeDefined()
    if (facade !== undefined && editVal.opId !== undefined) {
      const undone = await facade.undoApply(editVal.opId)
      expect(undone.ok).toBe(true)
      expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).toContain('每周五下午五点发送')
    }

    // 4. Untrusted session cannot silently revise or delete durable memory
    harness.host.taint.markUntrusted(String(primaryAgent.id), 'web_fetch')
    const taintRes = await execTool(harness.ctx, primaryAgent, 'rev-taint', 'revise_memory', {
      action: 'delete',
      query: '周报格式',
    })
    expect((taintRes.value as { status?: string }).status).toBe('rejected')
    expect(readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')).toContain('先写结论再写背景')
  }, 30_000)

  it('records model-authored revise_memory edits as synthesis so the sleep escalation gate stays closed', async () => {
    // BUG-1022: revise_memory's newBullet is authored by the model, so it must not claim
    // user-explicit provenance and slip through the cross-matter escalation gate.
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat?.currentSessionId).toBeDefined()
    if (primarySeat?.currentSessionId === undefined) return
    const primaryAgent = harness.ctx.agents.get(SessionId(primarySeat.currentSessionId))
    expect(primaryAgent).toBeDefined()
    if (primaryAgent === undefined) return

    await execTool(harness.ctx, primaryAgent, 'rev-origin-seed', 'remember_preference', {
      bullet: '**周报格式**：先写结论再写背景',
      targetFile: 'USER.md',
    })
    const revisedText = '**格式要求**：以后每次汇报都必须先按固定格式复核数据口径并标注来源'
    const editRes = await execTool(harness.ctx, primaryAgent, 'rev-origin-edit', 'revise_memory', {
      action: 'edit',
      query: '周报格式',
      newBullet: revisedText,
      targetFile: 'USER.md',
    })
    const editVal = editRes.value as { status?: string; proposalId?: string }
    expect(editVal.status).toBe('applied')
    expect(editVal.proposalId).toBeDefined()

    const list = JSON.parse(
      readFileSync(join(harness.dataDir, 'shared', 'memory-proposals.json'), 'utf8'),
    ) as MemoryProposalRecord[]
    const proposal = list.find(p => p.id === editVal.proposalId)
    expect(proposal).toBeDefined()
    if (proposal === undefined) return
    expect(proposal.origin).toBe('model-synthesis')
    expect(proposal.sourceKind).toBe('manual_edit')
    expect(proposal.sourceQuote).toBeUndefined()
    expect(proposal.synthesis).toContain('以后每次汇报')
    expect(proposal.bullet).toContain('以后每次汇报')

    // Two applied copies from distinct sessions must produce zero shared-skill escalation.
    const escalated = runSleepSynthesis({
      existingSkills: [],
      existingProposals: [],
      memoryProposals: [
        { ...proposal, sessionId: 'sess-rev-origin-a' },
        { ...proposal, sessionId: 'sess-rev-origin-b' },
      ],
      telemetry: { schemaVersion: 1, skills: {}, knowledge: {}, memories: {}, goldenDeliverables: [], knowledgeGaps: [] },
    }).filter(p => p.origin === 'sleep-escalation')
    expect(escalated).toHaveLength(0)
  }, 30_000)

  it('unrelated tool/result never clears matter.pendingQuestion or resumes waiting dispatch', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const roster = harness.roster!
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true)!
    const primarySid = primarySeat.currentSessionId!
    const opened = await roster.openMatter({
      title: '待拍板保护验证',
      brief: '验证无关工具结果不会误清 pendingQuestion',
      originSessionId: primarySid,
    })
    const matterSid = opened.matter.sessionId
    const matterAgent = harness.ctx.agents.get(SessionId(matterSid))!

    // Simulate post-restart state where matters.json has pendingQuestion: true but in-memory pendingInteractions is empty.
    seedTestMatter(harness.host, {
      ...harness.host.getMatterById(opened.matter.matterId)!,
      pendingQuestion: true,
    })

    const dispatches = Reflect.get(roster, 'dispatches') as {
      maybeResumeRunningAfterInteraction(sid: string, outcome: string): void
    }
    const resumeSpy = vi.spyOn(dispatches, 'maybeResumeRunningAfterInteraction')

    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, {
      type: 'tool/result',
      seq: matterAgent.session.seq,
      time: Date.now(),
      data: { message: { role: 'tool', toolCallId: ToolCallId('read-1'), content: [{ type: 'text', text: 'file contents' }] } },
    })
    expect(harness.host.getMatterById(opened.matter.matterId)?.pendingQuestion).toBe(true)
    expect(resumeSpy).not.toHaveBeenCalled()

    // Positive control: a tracked ask_user_question call cleared by its own tool/result DOES clear pendingQuestion and resume.
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, {
      type: 'tool/call',
      seq: matterAgent.session.seq,
      time: Date.now(),
      data: { name: 'ask_user_question', callId: 'q-995', arguments: {} },
    })
    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, {
      type: 'tool/result',
      seq: matterAgent.session.seq,
      time: Date.now(),
      data: { message: { role: 'tool', toolCallId: ToolCallId('read-2'), content: [{ type: 'text', text: 'other output' }] } },
    })
    expect(harness.host.getMatterById(opened.matter.matterId)?.pendingQuestion).toBe(true)
    expect(resumeSpy).not.toHaveBeenCalled()

    emitSyntheticSessionEvent(harness.ctx, matterAgent.session, {
      type: 'tool/result',
      seq: matterAgent.session.seq,
      time: Date.now(),
      data: { message: { role: 'tool', toolCallId: ToolCallId('q-995'), content: [{ type: 'text', text: 'answered' }] } },
    })
    expect(harness.host.getMatterById(opened.matter.matterId)?.pendingQuestion).toBe(false)
    expect(resumeSpy).toHaveBeenCalledWith(matterSid, 'answered')
  }, 30_000)
})
