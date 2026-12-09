/**
 * Rung 2 Step-K failure injection, single-flight concurrency, and cascade-cleanup matrix
 * across the four single-responsibility host coordinators decomposed from `roster-bridge.ts`:
 * - `SeatLifecycleCoordinator` (rotate step failure + post-commit archive warning + lazy single-flight)
 * - `RoutineCoordinator` (schedule.create failure rollback + single-flight sync + disabled-seat cleanup)
 * - `MatterCoordinator` (per-title concurrent openMatter serialization + rename failure orphan cleanup)
 * - `DispatchCoordinator` (subagent spawn failure rollback + matter-archive cascade interrupt)
 *
 * Uses `createRealCabinetHarness` with real Cordis / Agent / Session / WorkspaceRegistry /
 * ScheduleService (zero FakeAgent, zero private `ctx.provide('tools'|'agents'|'systemPrompt', fake)`).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import {
  loadDispatchRecords,
  loadRoutines,
  saveRoutines,
  type RoutineSpec,
} from 'cabinet-core'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { readRecentHostLogFile } from '../../packages/dsh-smart-assistant/src/host/observability.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

async function bootRealRoster() {
  const h = await createRealCabinetHarness({ mountRoster: true })
  harnesses.push(h)
  const roster = h.roster!
  await roster.reconcileSeats()
  return { h, roster }
}

describe('Host coordinator Step-K failure & concurrency matrix (Slice 1)', () => {
  it('SeatLifecycle: rotateSeat rolls back on Step-2 rename failure, releases lock, and preserves commit on WorkspaceActiveSessionError', async () => {
    const { h, roster } = await bootRealRoster()
    const primaryBefore = h.host.getSeatById('chief')!
    const origSid = primaryBefore.currentSessionId!
    expect(origSid).toBeTruthy()

    // Inject Step-2 failure on sessionController.rename
    const origRename = h.ctx.sessionController.rename.bind(h.ctx.sessionController)
    let failOnce = true
    h.ctx.sessionController.rename = (async (req: Parameters<typeof origRename>[0]) => {
      if (failOnce) {
        failOnce = false
        throw new Error('injected_rename_failure')
      }
      return origRename(req)
    })

    await expect(roster.rotateSeat('chief')).rejects.toThrow('injected_rename_failure')
    // Manifest must still point to original session (zero partial write)
    expect(h.host.getSeatById('chief')?.currentSessionId).toBe(origSid)

    // Lock must be released: retry now succeeds, even when Step-5 archiveSession throws WorkspaceActiveSessionError
    h.ctx.sessionController.rename = origRename
    const origArchive = h.ctx.workspaceRegistry.archiveSession.bind(h.ctx.workspaceRegistry)
    h.ctx.workspaceRegistry.archiveSession = (async () => {
      const err = new Error('cannot archive currently active session')
      err.name = 'WorkspaceActiveSessionError'
      throw err
    })

    const outcome = await roster.rotateSeat('chief')
    h.ctx.workspaceRegistry.archiveSession = origArchive
    expect(outcome.newSessionId).toBeTruthy()
    expect(outcome.newSessionId).not.toBe(origSid)
    expect(h.host.getSeatById('chief')?.currentSessionId).toBe(outcome.newSessionId)
  })

  it('SeatLifecycle: concurrent ensureSeatSession calls are single-flight and create exactly one session', async () => {
    const { h, roster } = await bootRealRoster()
    let createCalls = 0
    const origCreate = h.ctx.sessionController.create.bind(h.ctx.sessionController)
    h.ctx.sessionController.create = (async (req: Parameters<typeof origCreate>[0]) => {
      createCalls += 1
      await new Promise(resolve => setTimeout(resolve, 25))
      return origCreate(req)
    })

    const [sidA, sidB, sidC] = await Promise.all([
      roster.ensureSeatSession('research'),
      roster.ensureSeatSession('research'),
      roster.ensureSeatSession('research'),
    ])
    h.ctx.sessionController.create = origCreate
    expect(createCalls).toBe(1)
    expect(sidA).toBe(sidB)
    expect(sidB).toBe(sidC)
    expect(h.host.getSeatById('research')?.currentSessionId).toBe(sidA)
  })

  it('RoutineCoordinator: toggleRoutine rolls back on ctx.schedule.create failure and syncRoutineSchedules is single-flight', async () => {
    const { h, roster } = await bootRealRoster()
    const routine: RoutineSpec = {
      id: 'rtn-fail-matrix',
      title: '每日晨报矩阵',
      description: '验证调度创建失败回滚',
      trigger: 'schedule',
      triggerLabel: '每天 08:30',
      schedule: { kind: 'daily', time: '08:30:00' },
      prompt: '生成今日晨报。',
      enabled: false,
    }
    saveRoutines(h.dataDir, [routine])

    // Inject failure in ScheduleService.create
    const origCreate = h.ctx.schedule.create.bind(h.ctx.schedule)
    let shouldFail = true
    let createCount = 0
    h.ctx.schedule.create = (async (
      req: Parameters<typeof origCreate>[0],
      actorSid?: Parameters<typeof origCreate>[1],
      signal?: Parameters<typeof origCreate>[2],
    ) => {
      createCount += 1
      if (shouldFail) throw new Error('injected_schedule_reject')
      await new Promise(resolve => setTimeout(resolve, 20))
      return origCreate(req, actorSid, signal)
    })

    let caught: unknown
    try {
      await roster.toggleRoutine(routine.id, true)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(CabinetDomainError)
    expect((caught as CabinetDomainError).status).toBe(422)

    // Disk must be rolled back to enabled=false with no scheduleId
    const afterFail = loadRoutines(h.dataDir)
    expect(afterFail.kind).toBe('ok')
    if (afterFail.kind === 'ok') {
      const row = afterFail.value.find(r => r.id === routine.id)!
      expect(row.enabled).toBe(false)
      expect(row.scheduleId).toBeUndefined()
    }

    // Now allow create and fire concurrent syncRoutineSchedules — must create only once (no duplicates)
    shouldFail = false
    createCount = 0
    await roster.toggleRoutine(routine.id, true)
    await Promise.all([roster.syncRoutineSchedules(), roster.syncRoutineSchedules()])
    h.ctx.schedule.create = origCreate

    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const nativePage = await h.ctx.schedule.list({ active: true, limit: 500 })
    const matching = nativePage.items.filter(
      r => r.target.kind !== 'new' && String(r.target.sessionId) === primarySid && r.title === `[Routine] ${routine.title}`,
    )
    expect(matching).toHaveLength(1)
    expect(createCount).toBe(1)
  })

  it('MatterCoordinator: concurrent openMatter serializes per title and Step-2 rename failure leaves zero ghost matter', async () => {
    const { h, roster } = await bootRealRoster()
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!

    // 1. Step-2 rename failure must roll back orphan session & leave zero ghost matter on disk
    const origRename = h.ctx.sessionController.rename.bind(h.ctx.sessionController)
    let failRename = true
    h.ctx.sessionController.rename = (async (req: Parameters<typeof origRename>[0]) => {
      if (failRename) {
        failRename = false
        throw new Error('injected_matter_rename_fail')
      }
      return origRename(req)
    })

    await expect(roster.openMatter({
      title: 'Q3 预算复核',
      brief: '核对三季度全部门预算偏差',
      originSessionId: primarySid,
    })).rejects.toThrow('injected_matter_rename_fail')
    expect(h.host.getMatters()).toHaveLength(0)

    // 2. Concurrent openMatter with normalized equivalent title must serialize: 1 created, 1 reused
    h.ctx.sessionController.rename = origRename
    const [first, second] = await Promise.all([
      roster.openMatter({
        title: 'Q3 预算复核',
        brief: '初版预算复核要求',
        originSessionId: primarySid,
      }),
      roster.openMatter({
        title: '  q3   预算复核 ',
        brief: '补充关注研发人头成本',
        originSessionId: primarySid,
      }),
    ])
    expect(first.reused).toBeUndefined()
    expect(second.reused).toBe(true)
    expect(second.matter.matterId).toBe(first.matter.matterId)
    expect(h.host.getMatters()).toHaveLength(1)
  })

  it('DispatchCoordinator: spawn failure rolls back matter state, and archive cascades interrupt onto open dispatches', async () => {
    const { h, roster } = await bootRealRoster()
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!

    const opened = await roster.openMatter({
      title: '收购尽调专项',
      brief: '排查目标公司财务与公开舆情风险',
      originSessionId: primarySid,
    })
    const matterResolved = await h.ctx.sessionController.resolveAgent(SessionId(opened.matter.sessionId))
    if ('error' in matterResolved) throw new Error(matterResolved.error.message)
    const matterAgent = matterResolved.agent

    // 1. Inject startActivation failure — must roll back dispatch, specialistChildren, and keep matter not stuck active
    const subagents = h.ctx.subagents as unknown as {
      startActivation: (spec: { childId?: unknown }) => Promise<unknown>
    }
    const origStart = subagents.startActivation.bind(subagents)
    subagents.startActivation = async () => {
      throw new Error('injected_spawn_boom')
    }

    const failedRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-spawn-fail'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '公开舆情核查', brief: '查公开风险', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    expect(failedRes.isError).toBe(false)
    expect(JSON.stringify(failedRes.value)).toContain('"status":"error"')
    const afterSpawnFail = h.host.getMatterById(opened.matter.matterId)!
    expect(afterSpawnFail.linkedDispatchIds).toHaveLength(0)
    expect(afterSpawnFail.specialistChildren?.research).toBeUndefined()
    expect(afterSpawnFail.status).not.toBe('active')
    expect(roster.getDispatches()).toHaveLength(0)

    // 2. Successful async subagent dispatch interrupted immediately when matter is archived
    subagents.startActivation = async (spec: { childId?: unknown }) => {
      const cid = typeof spec.childId === 'string' ? spec.childId : 'sub-never-finishes'
      return {
        childId: SessionId(cid),
        messageId: `msg-${cid}`,
        result: new Promise(() => {}),
        dispose: async () => {},
      }
    }

    const okRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-spawn-ok'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '舆情追踪', brief: '持续追踪公开报道', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    subagents.startActivation = origStart
    expect(JSON.stringify(okRes.value)).toContain('"status":"dispatched"')
    expect(roster.getActiveDispatches()).toHaveLength(1)

    await roster.closeAndArchiveMatter(opened.matter.matterId)
    expect(roster.getActiveDispatches().filter(d => d.status === 'running' || d.status === 'queued')).toHaveLength(0)
    const persisted = loadDispatchRecords(h.dataDir)
    expect(persisted.kind).toBe('ok')
    if (persisted.kind === 'ok') {
      expect(persisted.value.some(d => d.matterId === opened.matter.matterId && d.status === 'interrupted')).toBe(true)
    }
  })

  it('BUG-613: cabinet_ask titles the spawned specialist session "<seat> · <task>" (never the CABINET_CONSULT envelope), and a rename failure never fails the dispatch', async () => {
    const { h, roster } = await bootRealRoster()
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await roster.openMatter({ title: '子会话标题', brief: '专席子会话命名', originSessionId: primarySid })
    const matterResolved = await h.ctx.sessionController.resolveAgent(SessionId(opened.matter.sessionId))
    if ('error' in matterResolved) throw new Error(matterResolved.error.message)
    const researchName = h.host.getSeatById('research')!.displayName

    const renames: Array<{ sessionId: string; title: string }> = []
    let failRename = false
    // BUG-613: the title goes through `sessionTitle`, NOT `sessionController.rename` — ordinary
    // routing refuses a subagent-owned identity. This stand-in keeps the real service's liveness
    // contract (the Session must be the live one in the store), which is what the old blind
    // `sessionController.rename` recording stub hid.
    const unprovideTitles = h.ctx.provide('sessionTitle' as never, {
      rename: (session: Session, title: string) => {
        if (h.ctx.agents.get(SessionId(String(session.id)))?.session !== session) {
          throw new Error(`session "${String(session.id)} is not live in this store"`)
        }
        if (failRename) throw new Error('injected_title_failure')
        renames.push({ sessionId: String(session.id), title })
        return { title }
      },
    } as never)
    // The spawn stub creates the real subagent-owned child Session the way the spawn provider does,
    // so the coordinator finds a live Session to title.
    let childResult: () => Promise<{ stopReason: string; output: [{ type: 'text'; text: string }] }> = () => new Promise(() => {})
    const spawnChild = async (spec: { childId?: unknown; agentPreset?: string }): Promise<{
      childId: SessionId
      messageId: string
      result: Promise<{ stopReason: string; output: [{ type: 'text'; text: string }] }>
      dispose: () => Promise<void>
    }> => {
      const cid = SessionId(String(spec.childId))
      const preset = typeof spec.agentPreset === 'string' ? spec.agentPreset : 'cabinet-external'
      await h.ctx.agents.create({
        sessionId: cid,
        meta: { cwd: h.deskDir, agentPreset: preset, origin: 'subagent', parentSession: SessionId(opened.matter.sessionId) },
        agentOptions: { provider: 'mock', model: 'mock' },
        setup: async (agentCtx) => { await h.ctx.agentPresets.mount(agentCtx, preset) },
      })
      return { childId: cid, messageId: `msg-${String(cid)}`, result: childResult(), dispose: async () => {} }
    }
    const origStart: unknown = Reflect.get(h.ctx.subagents, 'startActivation')
    Reflect.set(h.ctx.subagents, 'startActivation', spawnChild)
    const titleWarns = (): readonly string[] => readRecentHostLogFile(h.dshHome, 80)
      .map(entry => entry.message)
      .filter(message => message.includes('could not title specialist session'))
    try {
      // Async path: the child session is renamed to the descriptor label, not the envelope's first line.
      const ok = await executeSingleTool(h.ctx, {
        callId: ToolCallId('call-title-ok'),
        name: 'cabinet_ask',
        arguments: { to: 'research', title: '舆情追踪', brief: '持续追踪公开报道', wait: false },
        agent: matterResolved.agent,
        signal: new AbortController().signal,
      })
      const okValue = ok.value as { status: string; sessionId: string }
      expect(okValue.status).toBe('dispatched')
      expect(renames).toEqual([{ sessionId: okValue.sessionId, title: `${researchName} · 舆情追踪` }])
      expect(renames.every(r => !r.title.includes('CABINET_CONSULT'))).toBe(true)
      // A successful title leaves no warning behind (the best-effort catch did not swallow anything).
      expect(titleWarns()).toEqual([])

      // Rename failure is best-effort: the dispatch still starts.
      failRename = true
      const failed = await executeSingleTool(h.ctx, {
        callId: ToolCallId('call-title-fail'),
        name: 'cabinet_ask',
        arguments: { to: 'finance', title: '台账复核', brief: '复核台账', wait: false },
        agent: matterResolved.agent,
        signal: new AbortController().signal,
      })
      expect((failed.value as { status: string }).status).toBe('dispatched')
      // The swallowed rename failure is still visible in the host log.
      expect(titleWarns().some(message => message.includes('injected_title_failure'))).toBe(true)

      // Sync path (wait:true): rename still lands before the wait branch resolves.
      renames.length = 0
      failRename = false
      const financeName = h.host.getSeatById('finance')!.displayName
      childResult = () => Promise.resolve({ stopReason: 'completed', output: [{ type: 'text', text: '台账已复核' }] })
      const synced = await executeSingleTool(h.ctx, {
        callId: ToolCallId('call-title-sync'),
        name: 'cabinet_ask',
        arguments: { to: 'finance', title: '同步复核', brief: '等待完成', wait: true },
        agent: matterResolved.agent,
        signal: new AbortController().signal,
      })
      const syncValue = synced.value as { status: string; sessionId: string }
      expect(syncValue.status).toBe('completed')
      expect(renames).toEqual([{ sessionId: syncValue.sessionId, title: `${financeName} · 同步复核` }])
      expect(renames.every(r => !r.title.includes('CABINET_CONSULT'))).toBe(true)
    } finally {
      Reflect.set(h.ctx.subagents, 'startActivation', origStart)
      unprovideTitles()
    }
  })

  it('DispatchCoordinator ignores late async subagent settlement after plugin dispose without throwing on inactive ctx', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true, reconcileRoster: true })
    harnesses.push(h)
    const roster = h.roster!
    const primary = h.host.getSeatById('chief')!
    const opened = await roster.openMatter({
      title: '停机防崩复现',
      brief: '子代理在卸载后返回不能触发未捕获异常',
      originSessionId: primary.currentSessionId!,
    })
    const matterAgent = h.ctx.agents.list().find(a => String(a.id) === opened.matter.sessionId)!
    const subagents = h.ctx.subagents as unknown as {
      startActivation: (spec: { childId?: unknown }) => Promise<{
        childId: SessionId
        messageId: string
        result: Promise<{ output: unknown[]; stopReason: string; diagnostic?: string }>
        dispose: () => Promise<void>
      }>
    }
    const origStart = subagents.startActivation
    let resolveLate!: (v: { output: unknown[]; stopReason: string }) => void
    subagents.startActivation = async (spec: { childId?: unknown }) => {
      const cid = typeof spec.childId === 'string' ? spec.childId : 'sub-late-settle'
      return {
        childId: SessionId(cid),
        messageId: `msg-${cid}`,
        result: new Promise((resolve) => { resolveLate = resolve }),
        dispose: async () => {},
      }
    }

    const res = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-late-settle'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '延迟回流', brief: '模拟卸载后回流', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    subagents.startActivation = origStart
    expect(JSON.stringify(res.value)).toContain('"status":"dispatched"')

    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => { rejections.push(reason) }
    process.on('unhandledRejection', onRejection)
    try {
      await h.rosterFiber!.dispose()
      resolveLate({ output: [{ role: 'assistant', content: [{ type: 'text', text: 'late output' }] }], stopReason: 'completed' })
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(rejections).toHaveLength(0)
    } finally {
      process.off('unhandledRejection', onRejection)
    }
  })
})
