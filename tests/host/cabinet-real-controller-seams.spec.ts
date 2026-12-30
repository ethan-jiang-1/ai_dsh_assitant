/**
 * Rung 4 / Rung 2 real-controller host seam spec:
 *
 * Boots a real Web-plane Cordis Loader with real `@deepseek-ai/dsh-api-session-controller`,
 * `@deepseek-ai/dsh-workspace`, `@deepseek-ai/dsh-session-query-sqlite`, `@deepseek-ai/dsh-schedule`,
 * and the shipped `dsh-smart-assistant` bundle patches (`cabinet-host` + `cabinet-roster`) —
 * ZERO `ctx.provide('sessionController'|'workspaceRegistry'|'sessionQuery'|'schedule', ...)` stubs.
 *
 * Proves real end-to-end host seams against real DSH services:
 * 1. `cabinet-roster` activates alongside real `sessionController`, `workspaceRegistry`, `sessionQuery`, `schedule`;
 * 2. Seat provisioning/rotation, Matter open->archive->reopen, Schedule retargeting, and `rename` persistence;
 * 3. `ArchivedSessionGate` turn rejection, `observeSession` lease disposal, preset topic projection,
 *    and CJK `lexicalFallbackSessionSearch` confidential taint propagation + external refusal.
 */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAssistantMessage, createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { installLlmReplay } from '@deepseek-ai/dsh-llm-replay'
import { SessionId } from '@deepseek-ai/dsh-session'
import { handlePinMemory } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-route.ts'
import { createScheduleForSession, listLiveSchedulesForSession } from '../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { buildReplaySessionJsonl, DEFAULT_REPLAY_PROVIDERS, textStreamChunks } from './helpers/real-cabinet-harness.ts'
import { bootRealWebStack, disposeRealWebStacks } from './helpers/real-web-stack.ts'
import { waitForCondition } from './helpers/wait-for-condition.ts'

afterEach(async () => {
  await disposeRealWebStacks()
})

describe('real DSH Web-plane controller seams (zero sessionController/workspaceRegistry/sessionQuery stubs)', () => {
  it('bootRealWebStack.installReplay writes child replay fixtures from childEntries', async () => {
    const h = await bootRealWebStack('replay-child-entries')
    const handle = h.installReplay({
      entries: [{ kind: 'chunks', chunks: textStreamChunks('parent') }],
      childEntries: [[textStreamChunks('child')]],
    })
    expect(existsSync(join(h.home, 'replay', 'run-1', 'child-1.jsonl'))).toBe(true)
    handle.dispose()
  })

  it('activates cabinet-roster over real sessionController, workspaceRegistry, sessionQuery, and schedule, and provisions & rotates real persisted seat sessions', async () => {
    const { ctx } = await bootRealWebStack('seat-lifecycle')

    expect(ctx.get('sessionController')).toBeDefined()
    expect(ctx.get('workspaceRegistry')).toBeDefined()
    expect(ctx.get('sessionQuery')).toBeDefined()
    expect(ctx.get('schedule')).toBeDefined()
    expect(ctx.get('cabinetHost')).toBeDefined()
    expect(ctx.get('cabinetRoster')).toBeDefined()

    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()
    expect(roster.getReconcileError()).toBeUndefined()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat).toBeDefined()
    const primarySid = await roster.ensureSeatSession(primarySeat!.id)
    expect(primarySid).toBeTruthy()

    // Session exists in real workspaceRegistry under the cabinet desk workspace
    const deskWs = ctx.workspaceRegistry.list().find(w => w.path === host.deskDir)
    expect(deskWs).toBeDefined()
    expect(deskWs?.sessionIds).toContain(primarySid)

    // Real sessionQuery lists the provisioned session
    const listed = await ctx.sessionQuery.listSessions()
    expect(listed.some(s => String(s.header.id) === primarySid)).toBe(true)

    // Rotating the seat creates a fresh real session and retires the previous one
    const rotated = await roster.rotateSeat(primarySeat!.id)
    expect(rotated.newSessionId).toBeTruthy()
    expect(rotated.newSessionId).not.toBe(primarySid)
    const updatedSeat = host.getSeatById(primarySeat!.id)
    expect(updatedSeat?.currentSessionId).toBe(rotated.newSessionId)
    expect(updatedSeat?.retiredSessionIds ?? []).toContain(primarySid)
    expect(ctx.workspaceRegistry.list().find(w => w.path === host.deskDir)?.sessionIds).toContain(rotated.newSessionId)
  }, 30_000)

  it('propagates Matter open -> archive -> reopen cleanly across real sessionController and workspaceRegistry', async () => {
    const { ctx } = await bootRealWebStack('matter-lifecycle')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    const originSid = await roster.ensureSeatSession(primarySeat!.id)

    const { matter } = await roster.openMatter({
      title: 'Q4 Cashflow Review',
      brief: 'Audit operating cash runway and vendor contracts.',
      originSessionId: originSid,
    })
    expect(matter.status).toBe('active')
    expect(matter.sessionId).toBeTruthy()
    expect(ctx.workspaceRegistry.archivedSessionIds).not.toContain(matter.sessionId)

    const archived = await roster.closeAndArchiveMatter(matter.matterId)
    expect(archived.status).toBe('archived')
    expect(ctx.workspaceRegistry.archivedSessionIds).toContain(matter.sessionId)

    const reopened = await roster.reopenMatter(matter.matterId)
    expect(reopened.status).not.toBe('archived')
    expect(ctx.workspaceRegistry.archivedSessionIds).not.toContain(matter.sessionId)
  }, 30_000)

  it('enforces confidential-seat isolation on session_recall backed by real SQLite sessionQuery', async () => {
    const { ctx } = await bootRealWebStack('recall-isolation')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const seats = host.getManifest().seats
    const confidentialSeat = seats.find(s => s.clearance === 'confidential' && s.primary !== true)
    const lowerClearanceSeat = seats.find(s => s.clearance !== 'confidential')
    expect(confidentialSeat).toBeDefined()
    expect(lowerClearanceSeat).toBeDefined()

    const confSid = await roster.ensureSeatSession(confidentialSeat!.id)
    const lowerSid = await roster.ensureSeatSession(lowerClearanceSeat!.id)

    const confAgent = ctx.agents.list().find(a => String(a.id) === confSid)
    const lowerAgent = ctx.agents.list().find(a => String(a.id) === lowerSid)
    expect(confAgent).toBeDefined()
    expect(lowerAgent).toBeDefined()

    // Append a real confidential secret turn into the confidential seat's persisted session
    const secretToken = 'COBALT_SECRET_LEDGER_9481'
    confAgent!.session.append(
      'user/message',
      createUserMessage({
        content: [{ type: 'text', text: `Private board payroll note: ${secretToken}` }],
        source: { kind: 'user' },
      }),
      { surfaceOp: 'append' },
    )

    // Execute session_recall from both the lower-clearance seat (must NOT leak) and the owning
    // confidential seat (positive control: proves real SQLite sessionQuery indexed the token).
    const deniedRecall = await executeSingleTool(ctx, {
      callId: ToolCallId('real-ctrl-recall-lower'),
      name: 'session_recall',
      arguments: { query: secretToken },
      agent: lowerAgent!,
      signal: new AbortController().signal,
    })
    const deniedText = deniedRecall.content.map(part => ('text' in part ? part.text : '')).join('\n')
    expect(deniedText).not.toContain(secretToken)

    // BUG-1091: under shared-host load the real SQLite persistence observation can fail once;
    // retry the recall within a bounded window before asserting the positive control.
    let allowedText = ''
    await waitForCondition(async () => {
      const allowedRecall = await executeSingleTool(ctx, {
        callId: ToolCallId(`real-ctrl-recall-owner-${String(Date.now())}`),
        name: 'session_recall',
        arguments: { query: secretToken },
        agent: confAgent!,
        signal: new AbortController().signal,
      })
      allowedText = allowedRecall.content.map(part => ('text' in part ? part.text : '')).join('\n')
      return allowedText.includes(secretToken)
    }, { timeoutMs: 10_000, intervalMs: 200, maxAttempts: 50 })
    expect(allowedText).toContain(secretToken)
  }, 30_000)

  it('retargets active real ScheduleService schedules in place on rotateSeat', async () => {
    const { ctx } = await bootRealWebStack('rotate-schedules')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat).toBeDefined()
    const oldSid = await roster.ensureSeatSession(primarySeat!.id)

    const created = await createScheduleForSession(ctx.schedule, oldSid, {
      title: 'Daily Briefing Seam Check',
      prompt: 'Summarize today priorities.',
      timing: { kind: 'every', every_seconds: 3_600 },
    })
    const beforeOld = await listLiveSchedulesForSession(ctx.schedule, oldSid)
    expect(beforeOld).toHaveLength(1)
    expect(String(beforeOld[0]?.id)).toBe(String(created.id))

    const rotated = await roster.rotateSeat(primarySeat!.id)
    expect(rotated.newSessionId).not.toBe(oldSid)

    const afterOld = await listLiveSchedulesForSession(ctx.schedule, oldSid)
    expect(afterOld).toHaveLength(0)

    const afterNew = await listLiveSchedulesForSession(ctx.schedule, rotated.newSessionId)
    expect(afterNew).toHaveLength(1)
    expect(String(afterNew[0]?.id)).toBe(String(created.id))
    expect(afterNew[0]?.title).toBe('Daily Briefing Seam Check')
  }, 30_000)

  it('enforces real SessionController.rename subagent refusal and list().blank transition on turn/start', async () => {
    const { ctx } = await bootRealWebStack('controller-rename-blank')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat).toBeDefined()
    const primarySid = await roster.ensureSeatSession(primarySeat!.id)
    const primaryAgent = ctx.agents.list().find(a => String(a.id) === primarySid)
    expect(primaryAgent).toBeDefined()

    const abort = new AbortController()
    const beforeList = await ctx.sessionController.list({}, abort.signal)
    const beforeRow = beforeList.items.find(row => String(row.sessionId) === primarySid)
    expect(beforeRow?.blank).toBe(true)

    primaryAgent!.session.append('turn/start', { turn: 1 })
    const afterList = await ctx.sessionController.list({}, abort.signal)
    const afterRow = afterList.items.find(row => String(row.sessionId) === primarySid)
    expect(afterRow?.blank).toBe(false)

    const subHandle = await ctx.agents.create({
      sessionId: SessionId('sess-real-subagent-seam'),
      meta: {
        cwd: host.deskDir,
        agentPreset: 'cabinet-external',
        origin: 'subagent',
        parentSession: SessionId(primarySid),
      },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      await expect(
        ctx.sessionController.rename({ sessionId: subHandle.agent.id, title: 'Forbidden Rename' }),
      ).rejects.toThrow(/owned by subagent routing/)
    } finally {
      await subHandle.dispose()
    }
  }, 30_000)

  it('projects only unbound non-blank cabinet-general desk sessions into primaryTopicSessionIds over real SessionController', async () => {
    const { ctx } = await bootRealWebStack('state-topic-presets')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const generalCreated = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-general',
    })
    const sealedCreated = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-sealed',
    })
    const switchedCreated = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-general',
    })
    const nullPresetHandle = await ctx.agents.create({
      sessionId: SessionId('sess-real-null-preset-desk'),
      meta: { cwd: host.deskDir },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const generalAgent = ctx.agents.list().find(a => String(a.id) === String(generalCreated.sessionId))
      const sealedAgent = ctx.agents.list().find(a => String(a.id) === String(sealedCreated.sessionId))
      const switchedAgent = ctx.agents.list().find(a => String(a.id) === String(switchedCreated.sessionId))
      expect(generalAgent).toBeDefined()
      expect(sealedAgent).toBeDefined()
      expect(switchedAgent).toBeDefined()

      // Switch preset while blank: header stays `cabinet-general`, projection becomes `cabinet-sealed` (D1)
      switchedAgent!.session.append('agent-preset/selected', { agentPreset: 'cabinet-sealed' })
      generalAgent!.session.append('turn/start', { turn: 1 })
      sealedAgent!.session.append('turn/start', { turn: 1 })
      switchedAgent!.session.append('turn/start', { turn: 1 })
      nullPresetHandle.agent.session.append('turn/start', { turn: 1 })

      const res = await handleGetState(ctx, host, roster)
      expect(res.status).toBe(200)
      const state = await res.json() as { readonly primaryTopicSessionIds: readonly string[] }
      expect(state.primaryTopicSessionIds).toContain(String(generalCreated.sessionId))
      expect(state.primaryTopicSessionIds).not.toContain(String(sealedCreated.sessionId))
      expect(state.primaryTopicSessionIds).not.toContain(String(switchedCreated.sessionId))
      expect(state.primaryTopicSessionIds).not.toContain(String(nullPresetHandle.agent.id))
    } finally {
      await nullPresetHandle.dispose()
    }
  }, 30_000)

  it('rejects a model step via real ArchivedSessionGate while a Matter is archived and resumes after reopen', async () => {
    const { ctx, home } = await bootRealWebStack('archived-gate-step')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    const originSid = await roster.ensureSeatSession(primarySeat!.id)
    const { matter } = await roster.openMatter({
      title: 'Archived Gate Check',
      brief: 'Verify ArchivedSessionGate rejects turns while archived.',
      originSessionId: originSid,
    })
    const matterAgent = ctx.agents.list().find(a => String(a.id) === matter.sessionId)
    expect(matterAgent).toBeDefined()

    await roster.closeAndArchiveMatter(matter.matterId)
    expect(ctx.workspaceRegistry.archivedSessionIds).toContain(matter.sessionId)

    const replayFile = join(home, 'archived-gate-replay.jsonl')
    writeFileSync(
      replayFile,
      buildReplaySessionJsonl([textStreamChunks('resumed-after-reopen')], { id: matter.sessionId ?? 'matter-replay' }),
      'utf8',
    )
    const replay = installLlmReplay(ctx, {
      file: replayFile,
      providers: DEFAULT_REPLAY_PROVIDERS,
    })
    try {
      matterAgent!.followup(createUserMessage({
        content: [{ type: 'text', text: 'Should be blocked while archived' }],
        source: { kind: 'user' },
      }))
      await matterAgent!.whenIdle()
      const blockedEnd = matterAgent!.session.snapshotEvents().filter(e => e.type === 'turn/end').at(-1)
      expect((blockedEnd?.data as { readonly reason?: { readonly kind?: string } } | undefined)?.reason?.kind).toBe('blocked')
      // Replay entry must remain unconsumed while archived (zero LLM stream calls made).
      expect(() => { replay.assertConsumed() }).toThrow()

      await roster.reopenMatter(matter.matterId)
      expect(ctx.workspaceRegistry.archivedSessionIds).not.toContain(matter.sessionId)
      matterAgent!.followup(createUserMessage({
        content: [{ type: 'text', text: 'Now reopened' }],
        source: { kind: 'user' },
      }))
      await matterAgent!.whenIdle()
      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  }, 30_000)

  it('extracts assistant reply via real sessionQuery.observeSession and disposes the observation lease', async () => {
    const { ctx } = await bootRealWebStack('pin-observe-lease')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    const primarySid = await roster.ensureSeatSession(primarySeat!.id)
    const primaryAgent = ctx.agents.list().find(a => String(a.id) === primarySid)
    expect(primaryAgent).toBeDefined()

    const uniqueText = 'Always prepare a one-page executive summary before quarterly meetings.'
    const appended = primaryAgent!.session.append(
      'assistant/message',
      {
        turn: 1,
        step: 1,
        message: createAssistantMessage({
          content: [{ type: 'text', text: uniqueText }],
          source: { provider: 'mock', model: 'mock' },
        }),
        stream: [],
        usage: { inputTokens: 1, outputTokens: 1 },
      },
      { surfaceOp: 'append' },
    )
    const targetSeq = String(appended.seq)

    let observeCalls = 0
    let disposeCalls = 0
    const origObserve = ctx.sessionQuery.observeSession.bind(ctx.sessionQuery)
    ctx.sessionQuery.observeSession = async (...args) => {
      observeCalls += 1
      const obs = await origObserve(...args)
      const origDispose = obs[Symbol.dispose].bind(obs)
      obs[Symbol.dispose] = () => {
        disposeCalls += 1
        origDispose()
      }
      return obs
    }

    try {
      let status = 0
      let body: { readonly ok?: boolean; readonly proposal?: { readonly bullet?: string } } = {}
      await waitForCondition(async () => {
        const res = await handlePinMemory(
          ctx,
          host,
          new Request('http://127.0.0.1/api/cabinet.memory-pin', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            // Query by event seq so readAssistantMessagesForPin falls through to real observeSession().
            body: JSON.stringify({ sessionId: primarySid, messageId: targetSeq, targetFile: 'USER.md' }),
          }),
        )
        status = res.status
        body = await res.json() as { readonly ok?: boolean; readonly proposal?: { readonly bullet?: string } }
        return status === 200
      }, { timeoutMs: 10_000, intervalMs: 200, maxAttempts: 50 })

      expect(status).toBe(200)
      expect(body.ok).toBe(true)
      expect(body.proposal?.bullet).toContain(uniqueText)
      expect(observeCalls).toBeGreaterThanOrEqual(1)
      expect(disposeCalls).toBe(observeCalls)
    } finally {
      ctx.sessionQuery.observeSession = origObserve
    }
  }, 30_000)

  it('enforces confidential-seat refusal and taint propagation on CJK lexicalFallbackSessionSearch over real SQLite sessionQuery', async () => {
    const { ctx } = await bootRealWebStack('recall-cjk-lexical')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const seats = host.getManifest().seats
    const sealedSeat = seats.find(s => s.preset === 'cabinet-sealed' && s.clearance === 'confidential')
    const primarySeat = seats.find(s => s.primary === true)
    const externalSeat = seats.find(s => s.preset === 'cabinet-external')
    expect(sealedSeat).toBeDefined()
    expect(primarySeat).toBeDefined()
    expect(externalSeat).toBeDefined()

    const sealedSid = await roster.ensureSeatSession(sealedSeat!.id)
    const primarySid = await roster.ensureSeatSession(primarySeat!.id)
    const extSid = await roster.ensureSeatSession(externalSeat!.id)
    const sealedAgent = ctx.agents.list().find(a => String(a.id) === sealedSid)
    const primaryAgent = ctx.agents.list().find(a => String(a.id) === primarySid)
    const extAgent = ctx.agents.list().find(a => String(a.id) === extSid)
    expect(sealedAgent).toBeDefined()
    expect(primaryAgent).toBeDefined()
    expect(extAgent).toBeDefined()

    const cjkSecret = '机密董事会薪酬方案九四八一'
    sealedAgent!.session.append(
      'user/message',
      createUserMessage({
        content: [{ type: 'text', text: `内部机密备忘：${cjkSecret}` }],
        source: { kind: 'user' },
      }),
      { surfaceOp: 'append' },
    )

    // External tier is physically blocked from `session_recall` (must refuse without leaking the secret).
    const deniedRecall = await executeSingleTool(ctx, {
      callId: ToolCallId('real-ctrl-cjk-external'),
      name: 'session_recall',
      arguments: { query: cjkSecret },
      agent: extAgent!,
      signal: new AbortController().signal,
    })
    const deniedText = deniedRecall.content.map(part => ('text' in part ? part.text : '')).join('\n')
    expect(deniedText).toContain('拒绝原因')
    expect(deniedText).toContain('session_recall')
    expect(deniedText).toContain('cabinet-external')
    expect(deniedText).not.toContain(cjkSecret)

    // Cross-seat recall from the general primary seat MUST actually hit `sealedSid` via lexical
    // fallback (never match the echoed query on a zero-hit reply) and propagate confidential taint.
    let hitText = ''
    await waitForCondition(async () => {
      const hitRecall = await executeSingleTool(ctx, {
        callId: ToolCallId(`real-ctrl-cjk-primary-${String(Date.now())}`),
        name: 'session_recall',
        arguments: { query: cjkSecret },
        agent: primaryAgent!,
        signal: new AbortController().signal,
      })
      hitText = hitRecall.content.map(part => ('text' in part ? part.text : '')).join('\n')
      return hitText.includes(`session=${sealedSid}`)
    }, { timeoutMs: 10_000, intervalMs: 200, maxAttempts: 50 })
    expect(hitText).toContain(`session=${sealedSid}`)
    expect(hitText).toContain(cjkSecret)
    expect(hitText).not.toContain('No historical sessions matched')
    expect(host.effectiveSessionTaint(primarySid).confidentialRead).toBe(true)
  }, 30_000)

  it('persists SessionController.rename title updates across list() and sessionQuery.listSessions()', async () => {
    const { ctx } = await bootRealWebStack('controller-rename-persist')
    const host = ctx.cabinetHost

    const created = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-general',
    })
    const sid = String(created.sessionId)
    const renamedTitle = 'Board Q4 Deck'
    await ctx.sessionController.rename({ sessionId: created.sessionId, title: renamedTitle })

    const abort = new AbortController()
    const listed = await ctx.sessionController.list({}, abort.signal)
    const row = listed.items.find(item => String(item.sessionId) === sid)
    expect(row?.projections?.values?.title).toBe(renamedTitle)

    await waitForCondition(async () => {
      const queried = await ctx.sessionQuery.listSessions()
      if (!queried.some(item => String(item.header.id) === sid)) return false
      const obs = await ctx.sessionQuery.observeSession(created.sessionId, { projectionMode: 'all' })
      try {
        const events = await obs.data.readEvents()
        return events.some(ev => ev.type === 'session/title' && (ev.data as { readonly title?: string } | undefined)?.title === renamedTitle)
      } finally {
        obs[Symbol.dispose]()
      }
    }, { timeoutMs: 10_000, intervalMs: 200, maxAttempts: 50 })
  }, 30_000)
})
