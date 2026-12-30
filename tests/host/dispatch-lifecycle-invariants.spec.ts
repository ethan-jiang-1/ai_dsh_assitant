/**
 * Domain invariants for the DispatchCoordinator lifecycle and deliverable attribution.
 *
 * - queued dispatches are promoted only by their own `cabinet-consult` message claim (BUG-1031);
 * - a root-session `wait:true` timeout/abort leaves the dispatch live for the advisor's real turn end (BUG-1040);
 * - a dispatch resumed after an approval can wake the caller again on a later waiting_approval (BUG-1045);
 * - a human-message wake-counter reset survives an in-flight settlement flush (BUG-1049);
 * - deliverable ownership comes only from producing tool fields, never from a read path (BUG-1021).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { collectDeliverableDirsForToolCall, saveDispatchRecords, type DispatchRecord } from 'cabinet-core'
import { readHostDeliverableProvenance } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { type BrainHooksHandle } from '../../packages/dsh-smart-assistant/src/index.ts'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/roster.ts'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { emitSyntheticSessionEvent, executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

function attachFollowupSpy(agent: Agent, bag: unknown[]): void {
  agent.followup = ((msg: unknown) => {
    bag.push(msg)
  })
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

function syntheticAssistantPayload(text: string, turn = 1, step = 1) {
  return {
    stream: [],
    turn,
    step,
    message: createAssistantMessage({ content: [{ type: 'text', text }], source: { provider: 'm', model: 'm' } }),
  }
}

async function createControlledRosterEnv(opts: {
  readonly seedDispatches?: DispatchRecord[]
  readonly coalesceWindowMs?: number
  readonly maxConsecutiveWakes?: number
  readonly rootFallback?: boolean
} = {}) {
  // Synthetic `emitWithSeq` tests inject out-of-band `session/event`s without advancing contiguous
  // `Session` seq, so `SessionCheckpointPolicy`'s fail-closed flush intentionally rejects them.
  const harness = await createRealCabinetHarness({ mountRoster: false, baseGuards: false })
  harnesses.push(harness)

  if (opts.seedDispatches !== undefined) {
    saveDispatchRecords(harness.dataDir, opts.seedDispatches)
  }

  const followupsBySession = new Map<string, unknown[]>()
  harness.ctx.on('agent/created', ({ agent }) => {
    const bag: unknown[] = []
    followupsBySession.set(String(agent.id), bag)
    attachFollowupSpy(agent, bag)
  })

  if (opts.rootFallback === true) {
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
    host: harness.host,
    roster,
    deskDir: harness.deskDir,
    dataDir: harness.dataDir,
    followupsOf: (sid: string) => followupsBySession.get(sid) ?? [],
  }
}

async function askAsync(
  env: Awaited<ReturnType<typeof createControlledRosterEnv>>,
  primaryAgent: Agent,
  to: string,
  callId: string,
  title: string,
): Promise<string> {
  const res = await executeSingleTool(env.ctx, {
    callId: ToolCallId(callId),
    name: 'cabinet_ask',
    arguments: { to, title, brief: title, wait: false },
    agent: primaryAgent,
    signal: new AbortController().signal,
  })
  return (res.value as { dispatchId: string }).dispatchId
}

describe('dispatch lifecycle invariants', () => {
  it('keeps a queued dispatch queued until its own consult message claims the turn', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5, rootFallback: true })
    const manifest = env.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const extSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const primaryAgent = await env.harness.createAgent({
      sessionId: 'dli-fifo-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const extSid = await env.roster.ensureSeatSession(extSeat.id)
    const extAgent = env.ctx.agents.get(SessionId(extSid))!

    const d1 = await askAsync(env, primaryAgent, extSeat.id, 'ask-fifo-1', 'First task')
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: d1, fromSeatId: primarySeat.id },
      content: [],
    })
    expect(env.roster.getDispatches().find(d => d.dispatchId === d1)?.status).toBe('running')

    // A human message is already waiting for the next turn when the primary queues D2 behind D1.
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'human question' }],
    })
    const d2 = await askAsync(env, primaryAgent, extSeat.id, 'ask-fifo-2', 'Second task')
    expect(env.roster.getDispatches().find(d => d.dispatchId === d2)?.status).toBe('queued')

    // D1 finishes: D2 must NOT be promoted; the next turn belongs to the human message.
    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('D1 answer', 1, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 1 })
    expect(env.roster.getDispatches().find(d => d.dispatchId === d1)?.status).toBe('done')
    expect(env.roster.getDispatches().find(d => d.dispatchId === d2)?.status).toBe('queued')

    // The human turn ends: it must not settle D2 with the human answer.
    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('HUMAN TURN ANSWER', 2, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 2 })
    const afterHuman = env.roster.getDispatches().find(d => d.dispatchId === d2)!
    expect(afterHuman.status).toBe('queued')
    expect(afterHuman.replyPreview).toBeUndefined()

    // D2's own consult message claims the turn; its real reply settles D2.
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: d2, fromSeatId: primarySeat.id },
      content: [],
    })
    expect(env.roster.getDispatches().find(d => d.dispatchId === d2)?.status).toBe('running')
    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('D2 real answer', 3, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 3 })
    const settled = env.roster.getDispatches().find(d => d.dispatchId === d2)!
    expect(settled.status).toBe('done')
    expect(settled.replyPreview).toContain('D2 real answer')
  }, 30_000)

  it('settles the running wait:true owner even when a queued sibling exists behind it (B1-P0-1)', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5, rootFallback: true })
    const manifest = env.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const extSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const primaryAgent = await env.harness.createAgent({
      sessionId: 'dli-deadlock-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const extSid = await env.roster.ensureSeatSession(extSeat.id)
    const extAgent = env.ctx.agents.get(SessionId(extSid))!

    const pending = executeSingleTool(env.ctx, {
      callId: ToolCallId('ask-deadlock-1'),
      name: 'cabinet_ask',
      arguments: { to: extSeat.id, title: 'Owner wait', brief: 'Owner wait', wait: true },
      agent: primaryAgent,
      signal: new AbortController().signal,
    })
    await vi.waitFor(() => {
      expect(env.roster.getDispatches().some(d => d.title === 'Owner wait')).toBe(true)
    }, { timeout: 2_000 })
    const owner = env.roster.getDispatches().find(d => d.title === 'Owner wait')!
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: owner.dispatchId, fromSeatId: primarySeat.id },
      content: [],
    })
    emitWithSeq(env.ctx, extAgent.session, 'turn/start', { turn: 1 })

    // A second dispatch from another Matter/session is queued behind the running owner; it must
    // not mask the owner's own turn/end.
    const secondAgent = await env.harness.createAgent({
      sessionId: 'dli-deadlock-topic-2',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const queued = await executeSingleTool(env.ctx, {
      callId: ToolCallId('ask-deadlock-2'),
      name: 'cabinet_ask',
      arguments: { to: extSeat.id, title: 'Queued sibling', brief: 'Queued sibling', wait: false },
      agent: secondAgent,
      signal: new AbortController().signal,
    })
    expect((queued.value as { status: string }).status).toBe('dispatched')
    expect(env.roster.getDispatches().find(d => d.title === 'Queued sibling')?.status).toBe('queued')

    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('owner answer', 1, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 1 })

    const outcome = await pending
    const value = outcome.value as { status: string; reply?: string }
    expect(value.status).toBe('completed')
    expect(value.reply).toContain('owner answer')
    const settledOwner = env.roster.getDispatches().find(d => d.dispatchId === owner.dispatchId)!
    expect(settledOwner.status).toBe('done')
    expect(settledOwner.replyPreview).toBeDefined()
  }, 30_000)

  it('keeps a root-fallback wait:true dispatch live after the inline wait times out', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5, rootFallback: true })
    const manifest = env.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const extSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const primaryAgent = await env.harness.createAgent({
      sessionId: 'dli-timeout-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const primarySid = String(primaryAgent.id)
    const extSid = await env.roster.ensureSeatSession(extSeat.id)
    const extAgent = env.ctx.agents.get(SessionId(extSid))!

    const realSetTimeout = globalThis.setTimeout
    const timeoutCallbacks: Array<() => void> = []
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: (...args: unknown[]) => void, delay?: number, ...rest: unknown[]) => {
      if (delay === 90_000) {
        timeoutCallbacks.push(() => { cb(...rest) })
        return { unref() {} }
      }
      return realSetTimeout(cb, delay, ...rest)
    }) as typeof globalThis.setTimeout)

    try {
      const pending = executeSingleTool(env.ctx, {
        callId: ToolCallId('ask-timeout-1'),
        name: 'cabinet_ask',
        arguments: { to: extSeat.id, title: 'Timeout task', brief: 'Timeout task', wait: true },
        agent: primaryAgent,
        signal: new AbortController().signal,
      })
      await vi.waitFor(() => {
        expect(env.roster.getDispatches().some(d => d.title === 'Timeout task')).toBe(true)
      }, { timeout: 2_000 })
      const record = env.roster.getDispatches().find(d => d.title === 'Timeout task')!

      emitWithSeq(env.ctx, extAgent.session, 'user/message', {
        source: { kind: 'cabinet-consult', form: 'relay', dispatchId: record.dispatchId, fromSeatId: primarySeat.id },
        content: [],
      })
      emitWithSeq(env.ctx, extAgent.session, 'turn/start', { turn: 1 })
      expect(timeoutCallbacks).toHaveLength(1)
      timeoutCallbacks[0]!()

      const outcome = await pending
      const value = outcome.value as { status: string; reason?: string }
      expect(value.status).toBe('awaiting_principal_in_advisor_session')
      expect(value.reason).toBe('wait_timeout_90s')

      const afterTimeout = env.roster.getDispatches().find(d => d.dispatchId === record.dispatchId)!
      expect(afterTimeout.status).toBe('running')
      expect(afterTimeout.replyPreview).toBeUndefined()

      // The advisor's real completion still settles the dispatch and wakes the caller.
      emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('late but real answer', 1, 1))
      emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 1 })
      await vi.waitFor(() => {
        const settled = env.roster.getDispatches().find(d => d.dispatchId === record.dispatchId)!
        expect(settled.status).toBe('done')
        expect(settled.replyPreview).toContain('late but real answer')
      }, { timeout: 2_000 })
      await vi.waitFor(() => { expect(env.followupsOf(primarySid).length).toBeGreaterThan(0) }, { timeout: 2_000 })
    } finally {
      setTimeoutSpy.mockRestore()
    }
  }, 30_000)

  it('keeps a root-fallback wait:true dispatch live after caller abort and still settles on turn end', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5, rootFallback: true })
    const manifest = env.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const extSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const primaryAgent = await env.harness.createAgent({
      sessionId: 'dli-abort-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const primarySid = String(primaryAgent.id)
    const extSid = await env.roster.ensureSeatSession(extSeat.id)
    const extAgent = env.ctx.agents.get(SessionId(extSid))!

    const ac = new AbortController()
    const pending = executeSingleTool(env.ctx, {
      callId: ToolCallId('ask-abort-1'),
      name: 'cabinet_ask',
      arguments: { to: extSeat.id, title: 'Abort task', brief: 'Abort task', wait: true },
      agent: primaryAgent,
      signal: ac.signal,
    })
    await vi.waitFor(() => {
      expect(env.roster.getDispatches().some(d => d.title === 'Abort task')).toBe(true)
    }, { timeout: 2_000 })
    const record = env.roster.getDispatches().find(d => d.title === 'Abort task')!

    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId: record.dispatchId, fromSeatId: primarySeat.id },
      content: [],
    })
    emitWithSeq(env.ctx, extAgent.session, 'turn/start', { turn: 1 })
    ac.abort()

    const outcome = await pending
    // The tool pipeline converts a cancelled call into an ABORTED tool result; the dispatch
    // record must nonetheless stay live instead of being written terminal by the wait branch.
    expect(outcome.isError).toBe(true)
    const afterAbort = env.roster.getDispatches().find(d => d.dispatchId === record.dispatchId)!
    expect(afterAbort.status).toBe('running')
    expect(afterAbort.reason).toBeUndefined()

    emitWithSeq(env.ctx, extAgent.session, 'assistant/message', syntheticAssistantPayload('answer after abort', 1, 1))
    emitWithSeq(env.ctx, extAgent.session, 'turn/end', { turn: 1 })
    await vi.waitFor(() => {
      const settled = env.roster.getDispatches().find(d => d.dispatchId === record.dispatchId)!
      expect(settled.status).toBe('done')
      expect(settled.replyPreview).toContain('answer after abort')
    }, { timeout: 2_000 })
    await vi.waitFor(() => { expect(env.followupsOf(primarySid).length).toBeGreaterThan(0) }, { timeout: 2_000 })
  }, 30_000)

  it('wakes the caller again when a resumed dispatch enters waiting_approval a second time', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 5, rootFallback: true })
    const manifest = env.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const extSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const primaryAgent = await env.harness.createAgent({
      sessionId: 'dli-waiting-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    const primarySid = String(primaryAgent.id)
    const extSid = await env.roster.ensureSeatSession(extSeat.id)
    const extAgent = env.ctx.agents.get(SessionId(extSid))!
    const followups = env.followupsOf(primarySid)

    const dispatchId = await askAsync(env, primaryAgent, extSeat.id, 'ask-waiting-1', 'Second waiting')
    emitWithSeq(env.ctx, extAgent.session, 'user/message', {
      source: { kind: 'cabinet-consult', form: 'relay', dispatchId, fromSeatId: primarySeat.id },
      content: [],
    })
    emitWithSeq(env.ctx, extAgent.session, 'approval/asked', { id: 'ap-second-1', toolName: 'write' })
    await vi.waitFor(() => { expect(followups).toHaveLength(1) }, { timeout: 2_000 })
    expect(env.roster.getDispatches().find(d => d.dispatchId === dispatchId)?.status).toBe('waiting_approval')

    emitWithSeq(env.ctx, extAgent.session, 'approval/decided', { id: 'ap-second-1', outcome: 'allowed-once' })
    expect(env.roster.getDispatches().find(d => d.dispatchId === dispatchId)?.status).toBe('running')

    emitWithSeq(env.ctx, extAgent.session, 'approval/asked', { id: 'ap-second-2', toolName: 'edit' })
    await vi.waitFor(() => { expect(followups).toHaveLength(2) }, { timeout: 2_000 })
    expect(env.roster.getDispatches().find(d => d.dispatchId === dispatchId)?.status).toBe('waiting_approval')
  }, 30_000)

  it('does not let an in-flight settlement flush overwrite the human-message wake-counter reset', async () => {
    const env = await createControlledRosterEnv({ coalesceWindowMs: 20, maxConsecutiveWakes: 3, rootFallback: true })
    const primarySeat = env.host.getManifest().seats.find(s => s.primary === true)!
    const primarySid = primarySeat.currentSessionId!
    const followups = env.followupsOf(primarySid)

    const dispatches = Reflect.get(env.roster, 'dispatches') as {
      kernel: {
        readonly dispatches: ReadonlyMap<string, DispatchRecord>
        readonly pendingSettlements: ReadonlyMap<string, ReadonlyArray<{ record: DispatchRecord; reply: string; preset?: string }>>
        readonly consecutiveWakes: ReadonlyMap<string, number>
      }
      flushSettlements(fromSessionId: string): Promise<void>
      onHumanMessage(sessionId: string): void
    }
    const baseRecord: DispatchRecord = {
      dispatchId: 'dsp-wake-reset',
      fromSeatId: 'chief',
      fromSessionId: primarySid,
      toSeatId: 'research',
      toDisplayName: 'Research',
      title: 'wake counter reset',
      status: 'done',
      queuedAt: '2026-12-23T00:00:00.000Z',
      startedAt: '2026-12-23T00:00:01.000Z',
      finishedAt: '2026-12-23T00:01:00.000Z',
    }
    dispatches.kernel = {
      ...dispatches.kernel,
      dispatches: new Map(dispatches.kernel.dispatches).set(baseRecord.dispatchId, baseRecord),
      pendingSettlements: new Map(dispatches.kernel.pendingSettlements).set(primarySid, [{ record: baseRecord, reply: 'done result' }]),
      consecutiveWakes: new Map(dispatches.kernel.consecutiveWakes).set(primarySid, 2),
    }

    let enterResolve!: () => void
    const entered = new Promise<void>((resolve) => { enterResolve = resolve })
    let releaseResolve!: () => void
    const gate = new Promise<void>((resolve) => { releaseResolve = resolve })
    const origResolve = env.ctx.sessionController.resolveAgent.bind(env.ctx.sessionController)
    env.ctx.sessionController.resolveAgent = (async (...args: Parameters<typeof origResolve>) => {
      enterResolve()
      await gate
      return origResolve(...args)
    })

    try {
      const firstFlush = dispatches.flushSettlements(primarySid)
      await entered
      dispatches.onHumanMessage(primarySid)
      expect(dispatches.kernel.consecutiveWakes.get(primarySid)).toBe(0)
      releaseResolve()
      await firstFlush

      // Reset survives the in-flight flush: the wake count is 1, not the stale 2 + 1 = 3.
      expect(dispatches.kernel.consecutiveWakes.get(primarySid)).toBe(1)
      await new Promise(r => setTimeout(r, 30))
      expect(followups).toHaveLength(1)

      // A following completed dispatch must still be delivered (not circuit-broken).
      const second: DispatchRecord = { ...baseRecord, dispatchId: 'dsp-wake-reset-2' }
      dispatches.kernel = {
        ...dispatches.kernel,
        dispatches: new Map(dispatches.kernel.dispatches).set(second.dispatchId, second),
        pendingSettlements: new Map(dispatches.kernel.pendingSettlements).set(primarySid, [{ record: second, reply: 'second result' }]),
      }
      await dispatches.flushSettlements(primarySid)
      expect(dispatches.kernel.pendingSettlements.get(primarySid)).toBeUndefined()
      expect(followups).toHaveLength(2)
    } finally {
      env.ctx.sessionController.resolveAgent = origResolve
    }
  }, 30_000)

  it('does not attribute a deliverable from read paths or non-path tool fields', async () => {
    const otherDir = 'deliverables/2026-12-01-other'
    const ownDir = 'deliverables/2026-12-01-own'
    const desk = '/tmp/desk'
    expect(collectDeliverableDirsForToolCall('read', { file_path: `${otherDir}/README.md` }, desk)).toEqual([])
    expect(collectDeliverableDirsForToolCall('glob', { pattern: `${otherDir}/**` }, desk)).toEqual([])
    expect(collectDeliverableDirsForToolCall('verify_deliverable', {
      file_path: 'x.md',
      workspace: otherDir,
      figures: [{ label: 'x', value: 1, script: `${otherDir}/README.md` }],
    }, desk)).toEqual([])
    expect(collectDeliverableDirsForToolCall('write', { file_path: `${ownDir}/README.md`, content: otherDir }, desk)).toEqual([ownDir])
    expect(collectDeliverableDirsForToolCall('present', {
      files: [{ path: `${ownDir}/README.md`, description: otherDir }],
    }, desk)).toEqual([ownDir])

    const env = await createControlledRosterEnv({
      seedDispatches: [{
        dispatchId: 'dsp-attribution',
        fromSeatId: 'primary',
        fromSessionId: 'sess-primary',
        toSeatId: 'ext',
        toDisplayName: 'External',
        title: 'attribution',
        status: 'running',
        queuedAt: '2026-12-03T01:00:00.000Z',
        toSessionId: 'sess-attribution',
      }],
    })
    const session = await env.harness.createAgent({ sessionId: 'sess-attribution' })
    mkdirSync(join(env.deskDir, otherDir), { recursive: true })
    writeFileSync(join(env.deskDir, otherDir, 'README.md'), '# Other\n\n状态：confirmed\n')
    mkdirSync(join(env.deskDir, ownDir), { recursive: true })
    writeFileSync(join(env.deskDir, ownDir, 'README.md'), '# Own\n\n状态：confirmed\n')

    emitWithSeq(env.ctx, session.session, 'tool/call', {
      name: 'read',
      callId: 'read-other',
      arguments: JSON.stringify({ file_path: join(env.deskDir, otherDir, 'README.md') }),
    })
    emitWithSeq(env.ctx, session.session, 'tool/call', {
      name: 'verify_deliverable',
      callId: 'verify-other',
      arguments: JSON.stringify({ file_path: 'x.md', workspace: join(env.deskDir, otherDir) }),
    })
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-attribution')?.deliverableDir).toBeUndefined()

    emitWithSeq(env.ctx, session.session, 'tool/call', {
      name: 'write',
      callId: 'write-own',
      arguments: JSON.stringify({ file_path: join(env.deskDir, ownDir, 'README.md'), content: 'x' }),
    })
    emitWithSeq(env.ctx, session.session, 'tool/result', {
      turn: 1,
      step: 1,
      message: { role: 'tool', toolCallId: 'write-own', content: [{ type: 'text', text: 'ok' }], isError: false },
    })
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-attribution')?.deliverableDir).toBe(ownDir)

    // Matter-level attribution follows the same rule: a read never claims the bundle.
    const primary = env.host.getManifest().seats.find(s => s.primary === true)!
    const opened = await env.roster.openMatter({
      title: '归属不变量',
      brief: 'attribution',
      originSessionId: primary.currentSessionId!,
    })
    const matterAgent = env.ctx.agents.get(SessionId(opened.matter.sessionId))!
    emitWithSeq(env.ctx, matterAgent.session, 'tool/call', {
      name: 'read',
      callId: 'matter-read-other',
      arguments: JSON.stringify({ file_path: join(env.deskDir, otherDir, 'README.md') }),
    })
    expect(env.host.getMatterById(opened.matter.matterId)?.deliverableDirs ?? []).toEqual([])
    emitWithSeq(env.ctx, matterAgent.session, 'tool/call', {
      name: 'write',
      callId: 'matter-write-own',
      arguments: JSON.stringify({ file_path: join(env.deskDir, ownDir, 'README.md'), content: 'x' }),
    })
    emitWithSeq(env.ctx, matterAgent.session, 'tool/result', {
      turn: 1,
      step: 1,
      message: { role: 'tool', toolCallId: 'matter-write-own', content: [{ type: 'text', text: 'ok' }], isError: false },
    })
    expect(env.host.getMatterById(opened.matter.matterId)?.deliverableDirs ?? []).toContain(ownDir)
  }, 30_000)

  it('captures a first-time single-file write on non-error tool/result and never scrapes prose replies', async () => {
    const newDir = 'deliverables/2026-12-28-first-write'
    const failedDir = 'deliverables/2026-12-28-failed-write'
    const proseDir = 'deliverables/2026-12-01-prose-only'
    const env = await createControlledRosterEnv({
      seedDispatches: [{
        dispatchId: 'dsp-first-write',
        fromSeatId: 'primary',
        fromSessionId: 'sess-primary',
        toSeatId: 'ext',
        toDisplayName: 'External',
        title: 'first-write',
        status: 'running',
        queuedAt: '2026-12-28T01:00:00.000Z',
        toSessionId: 'sess-first-write',
      }],
    })
    const session = await env.harness.createAgent({ sessionId: 'sess-first-write' })
    mkdirSync(join(env.deskDir, proseDir), { recursive: true })
    writeFileSync(join(env.deskDir, proseDir, 'README.md'), '# Prose\n\n状态：confirmed\n')

    // 1. Brand-new directory absent at tool/call, created before non-error tool/result -> captured.
    emitWithSeq(env.ctx, session.session, 'tool/call', {
      name: 'write',
      callId: 'w-ok',
      arguments: JSON.stringify({ file_path: join(env.deskDir, newDir, 'README.md'), content: '# New\n' }),
    })
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-first-write')?.deliverableDir).toBeUndefined()
    mkdirSync(join(env.deskDir, newDir), { recursive: true })
    writeFileSync(join(env.deskDir, newDir, 'README.md'), '# New\n', 'utf8')
    emitWithSeq(env.ctx, session.session, 'tool/result', {
      turn: 1,
      step: 1,
      message: { role: 'tool', toolCallId: 'w-ok', content: [{ type: 'text', text: 'ok' }], isError: false },
    })
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-first-write')?.deliverableDir).toBe(newDir)

    // 2. Errored tool/result must NOT record attribution even if files exist.
    emitWithSeq(env.ctx, session.session, 'tool/call', {
      name: 'write',
      callId: 'w-err',
      arguments: JSON.stringify({ file_path: join(env.deskDir, failedDir, 'README.md'), content: '# Bad\n' }),
    })
    mkdirSync(join(env.deskDir, failedDir), { recursive: true })
    writeFileSync(join(env.deskDir, failedDir, 'README.md'), '# Bad\n', 'utf8')
    emitWithSeq(env.ctx, session.session, 'tool/result', {
      turn: 1,
      step: 2,
      message: { role: 'tool', toolCallId: 'w-err', content: [{ type: 'text', text: 'boom' }], isError: true },
    })
    expect(readHostDeliverableProvenance(env.dataDir, failedDir)).toBeUndefined()
    const mattersCoord = Reflect.get(env.roster, 'matters') as {
      observedDeliverableDirs: (sid: string) => readonly string[]
    }
    expect(mattersCoord.observedDeliverableDirs('sess-first-write')).not.toContain(failedDir)
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-first-write')?.deliverableDir).toBe(newDir)

    // 2b. Pre-existing dirs must NOT be attributed at tool/call or on errored write / verify_deliverable.
    const existingErrDir = 'deliverables/2026-12-28-existing-err'
    const existingVerifyDir = 'deliverables/2026-12-28-existing-verify'
    for (const d of [existingErrDir, existingVerifyDir]) {
      mkdirSync(join(env.deskDir, d), { recursive: true })
      writeFileSync(join(env.deskDir, d, 'README.md'), '# Existing\n', 'utf8')
    }
    const errSession = await env.harness.createAgent({ sessionId: 'sess-err-existing' })
    const errRecord: DispatchRecord = {
      dispatchId: 'dsp-err-existing',
      fromSeatId: 'primary',
      fromSessionId: 'sess-primary',
      toSeatId: 'ext',
      toDisplayName: 'External',
      title: 'err-existing',
      status: 'running',
      queuedAt: '2026-12-28T01:02:00.000Z',
      toSessionId: 'sess-err-existing',
    }
    const dispatches = Reflect.get(env.roster, 'dispatches') as {
      kernel: { readonly dispatches: ReadonlyMap<string, DispatchRecord> }
      settleAsyncDispatch: (id: string, sid: string, reply: string) => void
    }
    dispatches.kernel = {
      ...dispatches.kernel,
      dispatches: new Map(dispatches.kernel.dispatches).set(errRecord.dispatchId, errRecord),
    }
    emitWithSeq(env.ctx, errSession.session, 'tool/call', {
      name: 'write',
      callId: 'we-existing',
      arguments: JSON.stringify({ file_path: join(env.deskDir, existingErrDir, 'README.md'), content: '# Boom\n' }),
    })
    emitWithSeq(env.ctx, errSession.session, 'tool/call', {
      name: 'verify_deliverable',
      callId: 'vf-existing',
      arguments: JSON.stringify({ file_path: join(env.deskDir, existingVerifyDir, 'README.md') }),
    })
    expect(readHostDeliverableProvenance(env.dataDir, existingErrDir)).toBeUndefined()
    expect(readHostDeliverableProvenance(env.dataDir, existingVerifyDir)).toBeUndefined()
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-err-existing')?.deliverableDir).toBeUndefined()
    emitWithSeq(env.ctx, errSession.session, 'tool/result', {
      turn: 1,
      step: 1,
      message: { role: 'tool', toolCallId: 'we-existing', content: [{ type: 'text', text: 'boom' }], isError: true },
    })
    emitWithSeq(env.ctx, errSession.session, 'tool/result', {
      turn: 1,
      step: 2,
      message: { role: 'tool', toolCallId: 'vf-existing', content: [{ type: 'text', text: 'failed' }], isError: false },
    })
    expect(readHostDeliverableProvenance(env.dataDir, existingErrDir)).toBeUndefined()
    expect(readHostDeliverableProvenance(env.dataDir, existingVerifyDir)).toBeUndefined()
    expect(mattersCoord.observedDeliverableDirs('sess-err-existing')).toEqual([])
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-err-existing')?.deliverableDir).toBeUndefined()

    // 3. Settling a dispatch whose prose mentions an older deliverable must NOT scrape it.
    const proseRecord: DispatchRecord = {
      dispatchId: 'dsp-prose-only',
      fromSeatId: 'primary',
      fromSessionId: 'sess-primary',
      toSeatId: 'ext',
      toDisplayName: 'External',
      title: 'prose-only',
      status: 'running',
      queuedAt: '2026-12-28T01:05:00.000Z',
      toSessionId: 'sess-prose-only',
    }
    dispatches.kernel = {
      ...dispatches.kernel,
      dispatches: new Map(dispatches.kernel.dispatches).set(proseRecord.dispatchId, proseRecord),
    }
    dispatches.settleAsyncDispatch(proseRecord.dispatchId, 'sess-prose-only', `参考旧包 ${proseDir}/README.md`)
    expect(env.roster.getDispatches().find(d => d.dispatchId === 'dsp-prose-only')?.deliverableDir).toBeUndefined()
  }, 30_000)

  it('keeps dispatchId out of model-visible cabinet_ask render text while preserving it in presentationMeta', async () => {
    const env = await createControlledRosterEnv()
    const primarySeat = env.host.getManifest().seats.find(s => s.primary === true)
    const targetSeat = env.host.getManifest().seats.find(s => s.primary !== true && s.disabled !== true)
    expect(primarySeat).toBeDefined()
    expect(targetSeat).toBeDefined()

    const primaryAgent = await env.harness.createAgent({
      sessionId: 'dli-render-topic',
      cwd: env.deskDir,
      presetId: 'cabinet-general',
    })
    expect(primaryAgent).toBeDefined()

    const res = await executeSingleTool(env.ctx, {
      callId: ToolCallId('call-no-dsp-leak'),
      name: 'cabinet_ask',
      arguments: { to: 'nonexistent-seat', title: 'leak check', brief: 'check render' },
      agent: primaryAgent,
      signal: new AbortController().signal,
    })
    const rendered = res.content.map(part => ('text' in part ? part.text : '')).join('\n')
    expect(rendered).not.toContain('dispatchId=')
    expect(rendered).not.toContain('dsp-')
    const valueId = (res.value as { readonly dispatchId?: string }).dispatchId
    expect(valueId).toMatch(/^dsp-/u)
    expect((res.meta as { readonly dispatchId?: string } | undefined)?.dispatchId).toBe(valueId)

    // F2: also verify the completed render branch directly (different template line from error).
    const askTool = env.ctx.tools.get('cabinet_ask', primaryAgent)
    expect(askTool).toBeDefined()
    const completedValue = {
      status: 'completed',
      to: targetSeat!.id,
      dispatchId: 'dsp-completed-check',
      title: 'completed check',
      reply: 'all verified',
    }
    const completedBlocks = askTool!.output?.render?.(
      { to: targetSeat!.id, brief: 'check completed' },
      completedValue,
    ) ?? []
    const completedText = completedBlocks.map(part => ('text' in part ? part.text : '')).join('\n')
    expect(completedText).toContain('[cabinet_ask completed | to=')
    expect(completedText).not.toContain('dispatchId=')
    expect(completedText).not.toContain('dsp-completed-check')
    expect(askTool!.output?.presentationMeta?.({ to: targetSeat!.id, brief: 'check completed' }, completedValue))
      .toEqual({ dispatchId: 'dsp-completed-check' })
  }, 30_000)
})
