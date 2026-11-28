import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { PreToolDecision, ToolDefinition, ToolGuard } from '@deepseek-ai/dsh-tools'
import {
  CabinetHostService,
  installBrainHooks,
  installIfcHooks,
  installVerifyTools,
} from '../../packages/dsh-smart-assistant/src/index.ts'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/roster.ts'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'host-'))
  temps.push(d)
  return d
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

interface FakeAgent {
  id: ReturnType<typeof SessionId>
  status: 'idle' | 'running'
  inbox: { nextTurn: unknown[]; nextStep: unknown[] }
  session: {
    id: ReturnType<typeof SessionId>
    header: { cwd: string; agentPreset: string; origin?: 'subagent'; parentSession?: ReturnType<typeof SessionId> }
    ownEvents: () => unknown[]
  }
  ctx: {
    tools: {
      register: (def: ToolDefinition) => () => void
    }
  }
  tools: Map<string, ToolDefinition>
  followups: unknown[]
  followup: (msg: unknown) => void
  options: Record<string, unknown>
}

function makeFakeAgent(
  id: string,
  cwd: string,
  agentPreset: string,
  extra: { origin?: 'subagent'; parentSession?: string; status?: 'idle' | 'running' } = {},
): FakeAgent {
  const sid = SessionId(id)
  const tools = new Map<string, ToolDefinition>()
  const followups: unknown[] = []
  return {
    id: sid,
    status: extra.status ?? 'idle',
    inbox: { nextTurn: [], nextStep: [] },
    session: {
      id: sid,
      header: {
        cwd,
        agentPreset,
        ...(extra.origin !== undefined ? { origin: extra.origin } : {}),
        ...(extra.parentSession !== undefined ? { parentSession: SessionId(extra.parentSession) } : {}),
      },
      ownEvents: () => [],
    },
    ctx: {
      tools: {
        register: (def: ToolDefinition) => {
          tools.set(def.name, def)
          return () => { tools.delete(def.name) }
        },
      },
    },
    tools,
    followups,
    followup: (msg: unknown) => { followups.push(msg) },
    options: {},
  }
}

describe('V2 Cabinet Host & Roster integration (real Cordis Context)', () => {
  it('mounts dual checkHardGuard (pre-execute beats ask + tools.guard), freezes snapshots, skips subagents, and isolates per-tier tools', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const bizRw = join(root, 'biz-rw')
    mkdirSync(bizRw, { recursive: true })
    writeFileSync(join(bizRw, 'sales.csv'), 'm,v\nJan,100\nFeb,250\n', 'utf8')

    const ctx = new Context()
    const guards: ToolGuard[] = []
    const promptSections: Array<{ name: string; text: string | ((c: { agent?: unknown }) => string) }> = []
    const liveAgents: FakeAgent[] = []
    const sessionQueryCalls: unknown[] = []

    ctx.provide('tools', {
      guard: (fn: ToolGuard) => { guards.push(fn); return () => {} },
    } as never)
    ctx.provide('agents', {
      list: () => liveAgents,
    } as never)
    ctx.provide('systemPrompt', {
      section: (s: { name: string; text: string | ((c: { agent?: unknown }) => string) }) => {
        promptSections.push(s)
        return () => {}
      },
    } as never)
    ctx.provide('sessionQuery', {
      searchSessions: async (req: unknown) => {
        sessionQueryCalls.push(req)
        return {
          items: [{
            header: { id: SessionId('ext-hist-1'), agentPreset: 'cabinet-external' },
            bestMatch: { seq: 4, snippet: 'External competitor report snippet' },
          }],
        }
      },
    } as never)

    const host = new CabinetHostService(ctx, { dataDir, deskDir })
    // Attach authorized read-write business dir to the sealed seat declaratively
    const m0 = host.getManifest()
    const sealedSeat = m0.seats.find(s => s.preset === 'cabinet-sealed')!
    const generalSeat = m0.seats.find(s => s.canDispatch)!
    const externalSeat = m0.seats.find(s => s.preset === 'cabinet-external')!
    host.commitManifest({
      ...m0,
      seats: m0.seats.map(s =>
        s.id === sealedSeat.id ? { ...s, authorizedDirs: [{ path: bizRw, mode: 'read-write' }] } : s,
      ),
    }, m0.revision)

    installIfcHooks(ctx, host)
    installBrainHooks(ctx, host)
    installVerifyTools(ctx, host)

    const genAgent = makeFakeAgent('sess-gen', deskDir, 'cabinet-general')
    const extAgent = makeFakeAgent('sess-ext', deskDir, 'cabinet-external')
    const extSubagent = makeFakeAgent('sess-ext-sub', deskDir, 'cabinet-external', { origin: 'subagent', parentSession: 'sess-ext' })
    const sealedAgent = makeFakeAgent('sess-sealed', deskDir, 'cabinet-sealed')
    liveAgents.push(genAgent, extAgent, extSubagent, sealedAgent)

    host.bindSeatSession(generalSeat.id, 'sess-gen', deskDir)
    host.bindSeatSession(externalSeat.id, 'sess-ext', deskDir)
    host.bindSeatSession(sealedSeat.id, 'sess-sealed', deskDir)

    for (const a of liveAgents) {
      await ctx.serial('agent/created', { agent: a as never, source: 'startup' })
    }

    // Per-tier tool wiring verification
    expect(genAgent.tools.has('read_document')).toBe(true)
    expect(genAgent.tools.has('verify_deliverable')).toBe(true)
    expect(genAgent.tools.has('session_recall')).toBe(true)
    expect(genAgent.tools.has('cabinet_calc')).toBe(false)

    expect(extAgent.tools.has('read_document')).toBe(true)
    expect(extAgent.tools.has('verify_deliverable')).toBe(true)
    expect(extAgent.tools.has('session_recall')).toBe(false)
    expect(extAgent.tools.has('cabinet_calc')).toBe(false)

    expect(sealedAgent.tools.has('cabinet_calc')).toBe(true)
    expect(sealedAgent.tools.has('session_recall')).toBe(false)

    // session_recall executes built-in sessionQuery, frames external hit, and taints caller!
    const recallTool = genAgent.tools.get('session_recall')!
    const recallOut = await recallTool.execute({ query: 'competitor' }, { signal: new AbortController().signal } as never) as { ok: boolean; hitCount: number; text: string }
    expect(recallOut.ok).toBe(true)
    expect(recallOut.hitCount).toBe(1)
    expect(recallOut.text).toContain('<untrusted_external_data')
    expect(host.taint.effective('sess-gen').untrustedInput).toBe(true)

    // System prompt: root gets frozen snapshot; subagent gets empty string
    const brainSection = promptSections.find(s => s.name === 'cabinet:brain')!
    const snap1 = typeof brainSection.text === 'function' ? brainSection.text({ agent: genAgent }) : brainSection.text
    const snap2 = typeof brainSection.text === 'function' ? brainSection.text({ agent: genAgent }) : brainSection.text
    expect(snap1).toBe(snap2)
    expect(snap1).toContain(generalSeat.displayName)
    const subSnap = typeof brainSection.text === 'function' ? brainSection.text({ agent: extSubagent }) : ''
    expect(subSnap).toBe('')

    // Hard guard runs FIRST in tools/pre-execute (beats ask!) AND in ctx.tools.guard, including for subagent
    const preDecision = await ctx.waterfall(
      'tools/pre-execute',
      {
        callId: 'c-sub-1' as never,
        rootCallId: 'c-sub-1' as never,
        token: Symbol('tok') as never,
        name: 'read',
        arguments: { file_path: join(host.confidentialDir, 'secret.txt') },
        agent: extSubagent as never,
        signal: new AbortController().signal,
      },
      async (): Promise<PreToolDecision> => ({ kind: 'ask', reason: 'should never reach ask' }),
    )
    expect(preDecision.kind).toBe('deny')
    expect(guards).toHaveLength(1)
    expect(guards[0]!({
      callId: 'c-sub-1' as never,
      rootCallId: 'c-sub-1' as never,
      token: Symbol('tok') as never,
      name: 'read',
      arguments: { file_path: join(host.confidentialDir, 'secret.txt') },
      agent: extSubagent as never,
      signal: new AbortController().signal,
    })).toContain('[拒绝原因]')

    // WriteApprover auto-approves `write` inside explicit read-write dir during `tools/execute`, rejects `bash`
    const outPath = join(bizRw, 'summary.md')
    let approvalOutcome = ''
    await ctx.waterfall(
      'tools/execute',
      {
        callId: 'c-w-1' as never,
        rootCallId: 'c-w-1' as never,
        token: Symbol('tok2') as never,
        name: 'write',
        arguments: { file_path: outPath, content: 'ok' },
        agent: sealedAgent as never,
        signal: new AbortController().signal,
      },
      async () => {
        approvalOutcome = await ctx.waterfall(
          'approval/request',
          { agent: sealedAgent as never, toolName: 'write', callId: 'c-w-1' as never, reason: 'write outside workspace' },
          async () => 'rejected',
        )
        return { isError: false, value: {}, content: [] }
      },
    )
    expect(approvalOutcome).toBe('allowed-once')

    const bashOutcome = await ctx.waterfall(
      'approval/request',
      { agent: sealedAgent as never, toolName: 'bash', callId: 'c-w-1' as never, reason: 'write outside workspace' },
      async () => 'rejected',
    )
    expect(bashOutcome).toBe('rejected')

    await ctx.fiber.dispose()
  })

  it('cabinet_ask binds ONLY to canDispatch seats, detects busy targets, and unwinds immediately on approval/asked or ask_user_question', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')

    const ctx = new Context()
    const liveAgents: FakeAgent[] = []
    const createdSessions: string[] = []
    const renamed: Array<{ sessionId: string; title: string }> = []
    const pinned: string[] = []
    const archived: string[] = []
    const schedules = new Map<string, Array<{ id: string; kind: string; title: string; prompt: string; [k: string]: unknown }>>()

    const workspaces = new Map<string, { id: string; path: string; title: string; sessionIds: string[] }>()
    const deletedWorkspaces: string[] = []
    ctx.provide('tools', { guard: () => () => {} } as never)
    ctx.provide('agents', { list: () => liveAgents } as never)
    ctx.provide('systemPrompt', { section: () => () => {} } as never)
    ctx.provide('workspaceRegistry', {
      archivedSessionIds: archived,
      list: () => [...workspaces.values()],
      delete: async (id: string) => {
        deletedWorkspaces.push(String(id))
        return workspaces.delete(String(id))
      },
      create: async (dir: string, title = '高管幕僚台') => {
        const existing = [...workspaces.values()].find(w => w.path === dir)
        if (existing) return existing
        const ws = { id: `ws-${dir}`, path: dir, title, sessionIds: [] as string[] }
        workspaces.set(ws.id, ws)
        return ws
      },
      pinSession: async (sid: string) => { pinned.push(String(sid)) },
      archiveSession: async (sid: string) => { archived.push(String(sid)) },
    } as never)
    ctx.provide('sessionController', {
      create: async ({ workspaceId, agentPreset }: { workspaceId: string; agentPreset: string }) => {
        const sid = `sess-${createdSessions.length + 1}-${agentPreset}`
        createdSessions.push(sid)
        workspaces.get(workspaceId)?.sessionIds.push(sid)
        return { sessionId: SessionId(sid), agentPreset }
      },
      rename: async (req: { sessionId: string; title: string }) => {
        renamed.push({ sessionId: String(req.sessionId), title: req.title })
      },
      resolveAgent: async (sid: string) => {
        const found = liveAgents.find(a => String(a.id) === String(sid))
        if (!found) return { error: new Error(`not found: ${sid}`) }
        return { agent: found }
      },
    } as never)
    ctx.provide('schedule', {
      list: async ({ sessionId }: { sessionId: string }) => schedules.get(String(sessionId)) ?? [],
      create: async (sessionId: string, req: Record<string, unknown>) => {
        const id = `sch-${Math.random().toString(36).slice(2, 8)}`
        const list = schedules.get(String(sessionId)) ?? []
        list.push({ id, kind: 'daily', title: String(req.title ?? ''), prompt: String(req.prompt ?? ''), ...req })
        schedules.set(String(sessionId), list)
        return { id }
      },
      delete: async ({ sessionId, id }: { sessionId: string; id: string }) => {
        const list = schedules.get(String(sessionId)) ?? []
        const next = list.filter(x => x.id !== id)
        schedules.set(String(sessionId), next)
        return { deleted: next.length !== list.length }
      },
    } as never)

    const host = new CabinetHostService(ctx, { dataDir, deskDir })
    const roster = new CabinetRosterService(ctx)
    await roster.reconcileSeats()

    const manifest = host.getManifest()
    const dispatcherSeat = manifest.seats.find(s => s.canDispatch)!
    const targetSeat = manifest.seats.find(s => !s.canDispatch && dispatcherSeat.canConsult.includes(s.id))!
    expect(dispatcherSeat.currentSessionId).toBeDefined()
    expect(targetSeat.currentSessionId).toBeDefined()
    expect(pinned.length).toBe(manifest.seats.length)
    expect(renamed.some(r => r.title === dispatcherSeat.displayName)).toBe(true)

    const dispatcherAgent = makeFakeAgent(dispatcherSeat.currentSessionId!, deskDir, dispatcherSeat.preset)
    const targetAgent = makeFakeAgent(targetSeat.currentSessionId!, deskDir, targetSeat.preset)
    liveAgents.push(dispatcherAgent, targetAgent)
    await ctx.serial('agent/created', { agent: dispatcherAgent as never, source: 'startup' })
    await ctx.serial('agent/created', { agent: targetAgent as never, source: 'startup' })

    // Single-hop: ONLY canDispatch seat gets cabinet_ask
    expect(dispatcherAgent.tools.has('cabinet_ask')).toBe(true)
    expect(targetAgent.tools.has('cabinet_ask')).toBe(false)

    const askTool = dispatcherAgent.tools.get('cabinet_ask')!

    // Case 1: busy target returns busy_with_user without injecting
    targetAgent.status = 'running'
    const busyRes = await askTool.execute(
      { to: targetSeat.id, brief: 'Check numbers', wait: true },
      { signal: new AbortController().signal } as never,
    ) as { status: string }
    expect(busyRes.status).toBe('busy_with_user')
    expect(targetAgent.followups).toHaveLength(0)

    // Case 2: target emits approval/asked -> immediately unwinds without deadlock!
    targetAgent.status = 'idle'
    targetAgent.followup = (msg: unknown) => {
      targetAgent.followups.push(msg)
      queueMicrotask(() => {
        ctx.emit('session/event', targetAgent.session as never, {
          type: 'approval/asked',
          seq: 1,
          time: Date.now(),
          data: { id: 'appr-1', toolName: 'write' },
        } as never)
      })
    }
    const apprRes = await askTool.execute(
      { to: targetSeat.id, brief: 'Write report', wait: true },
      { signal: new AbortController().signal } as never,
    ) as { status: string; reason: string }
    expect(apprRes.status).toBe('awaiting_principal_in_advisor_session')
    expect(apprRes.reason).toContain('approval_asked')

    // Clear pending approval interaction so next call runs
    ctx.emit('session/event', targetAgent.session as never, {
      type: 'approval/decided',
      seq: 2,
      time: Date.now(),
      data: { id: 'appr-1', outcome: 'allowed-once' },
    } as never)

    // Case 3: target emits tool/call ask_user_question -> immediately unwinds!
    targetAgent.followup = (msg: unknown) => {
      targetAgent.followups.push(msg)
      queueMicrotask(() => {
        ctx.emit('session/event', targetAgent.session as never, {
          type: 'tool/call',
          seq: 3,
          time: Date.now(),
          data: { name: 'ask_user_question', callId: 'q-1' },
        } as never)
      })
    }
    const qRes = await askTool.execute(
      { to: targetSeat.id, brief: 'Need user confirmation', wait: true },
      { signal: new AbortController().signal } as never,
    ) as { status: string; reason: string }
    expect(qRes.status).toBe('awaiting_principal_in_advisor_session')
    expect(qRes.reason).toBe('ask_user_question')

    // Clear pending question
    ctx.emit('session/event', targetAgent.session as never, {
      type: 'tool/result',
      seq: 4,
      time: Date.now(),
      data: { turn: 1, step: 1, message: { toolCallId: 'q-1' } },
    } as never)

    // Case 4: normal completion returns target assistant reply
    targetAgent.followup = (msg: unknown) => {
      targetAgent.followups.push(msg)
      queueMicrotask(() => {
        ctx.emit('session/event', targetAgent.session as never, { type: 'turn/start', seq: 5, time: Date.now(), data: { turn: 2 } } as never)
        ctx.emit('session/event', targetAgent.session as never, {
          type: 'assistant/message',
          seq: 6,
          time: Date.now(),
          data: {
            turn: 2,
            step: 1,
            message: createAssistantMessage({
              content: [{ type: 'text', text: 'Done: Q4 profit is 950.' }],
              source: { provider: 'mock', model: 'mock' },
            }),
          },
        } as never)
        ctx.emit('session/event', targetAgent.session as never, { type: 'turn/end', seq: 7, time: Date.now(), data: { turn: 2, reason: { kind: 'completed' } } } as never)
      })
    }
    const doneRes = await askTool.execute(
      { to: targetSeat.id, brief: 'Summarize Q4', wait: true },
      { signal: new AbortController().signal } as never,
    ) as { status: string; reply: string }
    expect(doneRes.status).toBe('completed')
    expect(doneRes.reply).toContain('Q4 profit is 950')

    // Case 5: 6-step rotation via roster.rotateSeat migrates schedule & archives old session
    const oldTargetSid = targetSeat.currentSessionId!
    schedules.set(oldTargetSid, [{
      id: 'sch-old-1',
      kind: 'daily',
      title: 'Morning brief',
      prompt: 'Send daily summary',
      time: '08:30:00',
      timeZone: 'Asia/Shanghai',
      scheduledAt: '2026-11-29T00:30:00Z',
    }])
    const newDesk = join(root, 'desk-relocated')
    const rot = await roster.rotateSeat(targetSeat.id, newDesk)
    expect(rot.migratedScheduleCount).toBe(1)
    expect(rot.deletedOldScheduleCount).toBe(1)
    expect(schedules.get(oldTargetSid)).toHaveLength(0)
    expect(schedules.get(rot.newSessionId)).toHaveLength(1)
    expect(archived).toContain(oldTargetSid)

    // Case 6: relocateDeskDir prunes duplicate stale '高管幕僚台' workspaces whose sessions are archived, preserving non-cabinet or active workspaces
    workspaces.set('ws-stale-empty', { id: 'ws-stale-empty', path: join(root, 'old-empty'), title: '高管幕僚台', sessionIds: ['sess-archived-x'] })
    archived.push('sess-archived-x')
    workspaces.set('ws-active-user', { id: 'ws-active-user', path: join(root, 'user-keep'), title: '高管幕僚台', sessionIds: ['sess-user-live'] })
    const deskV3 = join(root, 'desk-v3')
    await roster.relocateDeskDir(deskV3)
    expect(deletedWorkspaces).toContain('ws-stale-empty')
    expect(deletedWorkspaces).not.toContain('ws-active-user')
    expect(workspaces.has(`ws-${deskV3}`)).toBe(true)

    await ctx.fiber.dispose()
    expect(dispatcherAgent.tools.size).toBe(0)
    expect(targetAgent.tools.size).toBe(0)
  })

  it('cleans up verify tools on fiber dispose and warns with seatId/sessionId when consolidation LLM fails', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const warnings: string[] = []

    const ctx = new Context()
    ctx.provide('tools', { guard: () => () => {} } as never)
    const liveAgents: FakeAgent[] = []
    ctx.provide('agents', { list: () => liveAgents } as never)
    ctx.provide('systemPrompt', { section: () => () => {} } as never)
    ctx.provide('llm', {
      prepareCall: async () => { throw new Error('simulated upstream timeout') },
    } as never)
    const originalWarn = ctx.logger.warn.bind(ctx.logger)
    ctx.logger.warn = ((...args: unknown[]) => {
      warnings.push(args.map(a => String(a)).join(' '))
      originalWarn(...(args as [string]))
    }) as typeof ctx.logger.warn

    const host = new CabinetHostService(ctx, { dataDir, deskDir })
    const brain = installBrainHooks(ctx, host)
    installVerifyTools(ctx, host)

    const seat = host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    const agent = makeFakeAgent('sess-warn-1', deskDir, 'cabinet-sealed')
    agent.options = { provider: 'mock', model: 'mock' }
    agent.session.ownEvents = () => [
      { type: 'user/message', data: { content: [{ type: 'text', text: 'Summarize Q4' }] } },
    ]
    liveAgents.push(agent)
    host.bindSeatSession(seat.id, 'sess-warn-1', deskDir)
    await ctx.serial('agent/created', { agent: agent as never, source: 'startup' })
    expect(agent.tools.size).toBeGreaterThan(0)

    await brain.consolidateSessionNow(agent as never, seat)
    expect(warnings.some(w => w.includes(seat.id) && w.includes('simulated upstream timeout'))).toBe(true)

    await ctx.fiber.dispose()
    expect(agent.tools.size).toBe(0)
  })
})
