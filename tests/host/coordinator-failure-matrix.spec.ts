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
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { ScheduleId } from '@deepseek-ai/dsh-schedule'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import type { SubagentResult } from '@deepseek-ai/dsh-subagent'
import {
  RevisionConflictError,
  loadDispatchRecords,
  loadGrowthProposals,
  loadMatters,
  loadMemoryProposals,
  loadRoutines,
  saveGrowthProposals,
  saveMemoryProposals,
  saveRoutines,
  type RoutineSpec,
} from 'cabinet-core'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { readRecentHostLogFile } from '../../packages/dsh-smart-assistant/src/host/observability.ts'
import { handleFile, handleMemoryItem, handleMemoryProposal, handlePinMemory } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import { handleGrowth } from '../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { executeSingleTool, makeToolExecution } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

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
    let releaseCreate!: () => void
    const createGate = new Promise<void>((resolve) => { releaseCreate = resolve })
    h.ctx.sessionController.create = (async (req: Parameters<typeof origCreate>[0]) => {
      createCalls += 1
      await createGate
      return origCreate(req)
    })

    const concurrent = Promise.all([
      roster.ensureSeatSession('research'),
      roster.ensureSeatSession('research'),
      roster.ensureSeatSession('research'),
    ])
    await vi.waitFor(() => { expect(createCalls).toBe(1) })
    releaseCreate()
    const [sidA, sidB, sidC] = await concurrent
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

    const routineSid = await roster.ensureRoutineSession('chief')
    const nativePage = await h.ctx.schedule.list({ active: true, limit: 500 })
    const matching = nativePage.items.filter(
      r => r.target.kind !== 'new' && String(r.target.sessionId) === routineSid && r.title === `[Routine] ${routine.title}`,
    )
    expect(matching).toHaveLength(1)
    expect(createCount).toBe(1)
  })

  it('deleteRoutine keeps the routine when native schedule delete fails and treats schedule_not_found as idempotent success (BUG-1101)', async () => {
    const { h, roster } = await bootRealRoster()
    const routine = await roster.createRoutine({
      id: 'rtn-delete-fail-1101',
      title: '删除失败保留例程',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      prompt: '测试删除失败',
      enabled: true,
    })
    expect(routine.scheduleId).toBeDefined()
    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    let failDelete = true
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if (failDelete && req.action === 'delete') throw new Error('injected_schedule_delete_fail')
      return origEdit(req)
    })
    try {
      await expect(roster.deleteRoutine(routine.id)).rejects.toThrow(CabinetDomainError)
      expect(roster.getRoutines().some(r => r.id === routine.id)).toBe(true)
      const nativeAfterFail = await h.ctx.schedule.list({ active: true, limit: 200 })
      expect(nativeAfterFail.items.some(item => String(item.id) === routine.scheduleId)).toBe(true)

      failDelete = false
      expect(await roster.deleteRoutine(routine.id)).toBe(true)
      expect(roster.getRoutines().some(r => r.id === routine.id)).toBe(false)
      const nativeAfterOk = await h.ctx.schedule.list({ active: true, limit: 200 })
      expect(nativeAfterOk.items.some(item => String(item.id) === routine.scheduleId)).toBe(false)

      // schedule_not_found is idempotent success: the native schedule is already gone.
      const idempotent = await roster.createRoutine({
        id: 'rtn-delete-idempotent-1101',
        title: '已消失定时幂等删除',
        trigger: 'schedule',
        triggerLabel: '每天 10:00',
        schedule: { kind: 'daily', time: '10:00' },
        prompt: '测试已消失定时',
        enabled: true,
      })
      expect(idempotent.scheduleId).toBeDefined()
      const gone = await origEdit({ id: ScheduleId(idempotent.scheduleId!), action: 'delete' })
      expect('deleted' in gone && gone.deleted).toBe(true)
      expect(await roster.deleteRoutine(idempotent.id)).toBe(true)
      expect(roster.getRoutines().some(r => r.id === idempotent.id)).toBe(false)
    } finally {
      h.ctx.schedule.edit = origEdit
    }
  }, 120_000)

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
    const origStart: unknown = Reflect.get(h.ctx.subagents, 'startActivation')
    Reflect.set(h.ctx.subagents, 'startActivation', async () => {
      throw new Error('injected_spawn_boom')
    })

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
    Reflect.set(h.ctx.subagents, 'startActivation', async (spec: { childId?: unknown }) => {
      const cid = typeof spec.childId === 'string' ? spec.childId : 'sub-never-finishes'
      return {
        childId: SessionId(cid),
        messageId: `msg-${cid}`,
        result: new Promise(() => {}),
        dispose: async () => {},
      }
    })

    const okRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-spawn-ok'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '舆情追踪', brief: '持续追踪公开报道', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    Reflect.set(h.ctx.subagents, 'startActivation', origStart)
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

  it('cabinet_ask titles the spawned specialist session "<seat> · <task>" (never the CABINET_CONSULT envelope), and a rename failure never fails the dispatch', async () => {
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
    const stKey: string = 'sessionTitle'
    const unprovideTitles = h.ctx.provide(stKey, {
      rename: (session: Session, title: string) => {
        if (h.ctx.agents.get(SessionId(String(session.id)))?.session !== session) {
          throw new Error(`session "${String(session.id)} is not live in this store"`)
        }
        if (failRename) throw new Error('injected_title_failure')
        renames.push({ sessionId: String(session.id), title })
        return { title }
      },
    })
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
    const origStart: unknown = Reflect.get(h.ctx.subagents, 'startActivation')
    let resolveLate!: (v: SubagentResult) => void
    Reflect.set(h.ctx.subagents, 'startActivation', async (spec: { childId?: unknown }) => {
      const cid = typeof spec.childId === 'string' ? spec.childId : 'sub-late-settle'
      return {
        childId: SessionId(cid),
        messageId: `msg-${cid}`,
        result: new Promise((resolve) => { resolveLate = resolve }),
        dispose: async () => {},
      }
    })

    const res = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-late-settle'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '延迟回流', brief: '模拟卸载后回流', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    Reflect.set(h.ctx.subagents, 'startActivation', origStart)
    expect(JSON.stringify(res.value)).toContain('"status":"dispatched"')

    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => { rejections.push(reason) }
    process.on('unhandledRejection', onRejection)
    try {
      await h.rosterFiber!.dispose()
      resolveLate({ output: [{ type: 'text', text: 'late output' }], stopReason: 'completed' })
      await new Promise<void>((resolve) => { setImmediate(resolve) })
      expect(rejections).toHaveLength(0)
    } finally {
      process.off('unhandledRejection', onRejection)
    }
  })
})

describe('Phase 1 (S1): Host coordinator fault recovery, async RMW & native interrupt matrix', () => {
  it('RoutineCoordinator: fails loud on schedule list error, refuses primary fallback, rolls back createRoutine, preserves concurrent writes across deleteRoutine await, and persists running before followup', async () => {
    const { h, roster } = await bootRealRoster()
    const origList = h.ctx.schedule.list.bind(h.ctx.schedule)
    let createCalls = 0
    const origCreate = h.ctx.schedule.create.bind(h.ctx.schedule)
    h.ctx.schedule.create = (async (
      req: Parameters<typeof origCreate>[0],
      actorSid?: Parameters<typeof origCreate>[1],
      signal?: Parameters<typeof origCreate>[2],
    ) => {
      createCalls += 1
      return origCreate(req, actorSid, signal)
    })

    // 1. Existing scheduled routine + list() throws -> syncRoutineSchedules MUST fail loud instead of creating duplicates
    await roster.createRoutine({
      id: 'rtn-existing-sched',
      title: '既定日程',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      prompt: '汇总日报',
      enabled: true,
    })
    expect(createCalls).toBe(1)

    h.ctx.schedule.list = async () => { throw new Error('injected_schedule_list_fail') }
    await expect(roster.syncRoutineSchedules()).rejects.toThrow('injected_schedule_list_fail')
    expect(createCalls).toBe(1)
    h.ctx.schedule.list = origList

    // 2. Specialist ensureSeatSession throws -> MUST fail sync instead of falling back onto primary seat
    const origCreateSession = h.ctx.sessionController.create.bind(h.ctx.sessionController)
    h.ctx.sessionController.create = async () => { throw new Error('injected_seat_session_boom') }
    await expect(roster.createRoutine({
      id: 'rtn-no-primary-fallback',
      title: '专席例程防串位',
      seatId: 'research',
      trigger: 'schedule',
      triggerLabel: '每天 10:00',
      schedule: { kind: 'daily', time: '10:00' },
      prompt: '检索公开报告',
      enabled: true,
    })).rejects.toThrow(/CabinetDomainError|injected_seat_session_boom|无法同步|同步|session/u)
    h.ctx.sessionController.create = origCreateSession

    const loadedAfterCreateFail = loadRoutines(h.dataDir)
    expect(loadedAfterCreateFail.kind).toBe('ok')
    if (loadedAfterCreateFail.kind === 'ok') {
      expect(loadedAfterCreateFail.value.some(r => r.id === 'rtn-no-primary-fallback')).toBe(false)
    }
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const liveNative = await h.ctx.schedule.list({ active: true, limit: 500 })
    expect(liveNative.items.some(
      r => r.target.kind !== 'new' && String(r.target.sessionId) === primarySid && r.title === '[Routine] 专席例程防串位',
    )).toBe(false)

    // 3. createRoutine rolls back on schedule.create rejection (syncErrors)
    h.ctx.schedule.create = async () => { throw new Error('injected_create_sync_err') }
    await expect(roster.createRoutine({
      id: 'rtn-create-rollback',
      title: '创建回滚校验',
      trigger: 'schedule',
      triggerLabel: '每天 11:00',
      schedule: { kind: 'daily', time: '11:00' },
      prompt: '检查财务口径',
      enabled: true,
    })).rejects.toBeInstanceOf(CabinetDomainError)
    const afterCreateRollback = loadRoutines(h.dataDir)
    expect(afterCreateRollback.kind).toBe('ok')
    if (afterCreateRollback.kind === 'ok') {
      expect(afterCreateRollback.value.some(r => r.id === 'rtn-create-rollback')).toBe(false)
    }
    h.ctx.schedule.create = origCreate

    // 4. deleteRoutine async RMW: a routine created while schedule.edit(delete) awaits MUST survive
    const toDelete = await roster.createRoutine({
      id: 'rtn-to-delete',
      title: '待删除例程',
      trigger: 'schedule',
      triggerLabel: '每天 12:00',
      schedule: { kind: 'daily', time: '12:00' },
      prompt: '旧定时',
      enabled: true,
    })
    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    let deleteStartedResolve!: () => void
    let releaseDeleteResolve!: () => void
    const deleteStarted = new Promise<void>((resolve) => { deleteStartedResolve = resolve })
    const releaseDelete = new Promise<void>((resolve) => { releaseDeleteResolve = resolve })
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if (req.action === 'delete' && String(req.id) === toDelete.scheduleId) {
        deleteStartedResolve()
        await releaseDelete
      }
      return origEdit(req)
    })
    const delPromise = roster.deleteRoutine(toDelete.id)
    await deleteStarted
    await roster.createRoutine({
      id: 'rtn-concurrent-survivor',
      title: '并发幸存例程',
      trigger: 'manual',
      triggerLabel: '手动触发',
      prompt: '不能被 deleteRoutine 覆盖',
      enabled: false,
    })
    releaseDeleteResolve()
    expect(await delPromise).toBe(true)
    h.ctx.schedule.edit = origEdit

    const afterConcurrentDelete = loadRoutines(h.dataDir)
    expect(afterConcurrentDelete.kind).toBe('ok')
    if (afterConcurrentDelete.kind === 'ok') {
      expect(afterConcurrentDelete.value.some(r => r.id === 'rtn-to-delete')).toBe(false)
      expect(afterConcurrentDelete.value.some(r => r.id === 'rtn-concurrent-survivor')).toBe(true)
    }

    // 5. runRoutineNow persists running BEFORE followup and rolls back to error on followup throw
    const routineSid = await roster.ensureRoutineSession('chief')
    const routineResolved = await h.ctx.sessionController.resolveAgent(SessionId(routineSid))
    if ('error' in routineResolved) throw new Error('routine session agent missing')
    const routineAgent = routineResolved.agent
    let statusDuringFollowup: string | undefined
    const origFollowup = routineAgent.followup.bind(routineAgent)
    routineAgent.followup = () => {
      const snap = loadRoutines(h.dataDir)
      if (snap.kind === 'ok') {
        statusDuringFollowup = snap.value.find(r => r.id === 'rtn-concurrent-survivor')?.lastStatus
      }
      throw new Error('injected_routine_followup_boom')
    }
    await expect(roster.runRoutineNow('rtn-concurrent-survivor')).rejects.toThrow('injected_routine_followup_boom')
    routineAgent.followup = origFollowup
    expect(statusDuringFollowup).toBe('running')
    const afterFollowupErr = loadRoutines(h.dataDir)
    expect(afterFollowupErr.kind).toBe('ok')
    if (afterFollowupErr.kind === 'ok') {
      expect(afterFollowupErr.value.find(r => r.id === 'rtn-concurrent-survivor')?.lastStatus).toBe('error')
    }
  })

  it('DispatchCoordinator: retains startup AbortController, invokes native subagents.interrupt on archive/dispose/respawn, and never stamps aborted/errored empty child as done', async () => {
    const { h, roster } = await bootRealRoster()
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await roster.openMatter({
      title: '中断与错误结算核查',
      brief: '验证中断信号传递与失败不报完成',
      originSessionId: primarySid,
    })
    const matterResolved = await h.ctx.sessionController.resolveAgent(SessionId(opened.matter.sessionId))
    if ('error' in matterResolved) throw new Error(matterResolved.error.message)

    const interruptedTargets: Array<{ target: string; authorityKind: string }> = []
    const observedStartSignals: AbortSignal[] = []
    let settleAbortedChild!: (res: { stopReason: string; output: unknown[]; diagnostic?: string }) => void
    const origStart = Reflect.get(h.ctx.subagents, 'startActivation')
    const origInterrupt = Reflect.get(h.ctx.subagents, 'interrupt')

    Reflect.set(h.ctx.subagents, 'interrupt', (targetSid: SessionId, authority: { readonly kind: string }) => {
      interruptedTargets.push({ target: String(targetSid), authorityKind: authority.kind })
    })
    Reflect.set(h.ctx.subagents, 'startActivation', async (spec: { childId?: SessionId; signal: AbortSignal }) => {
      observedStartSignals.push(spec.signal)
      const cid = SessionId(String(spec.childId ?? 'sub-int-1'))
      return {
        childId: cid,
        messageId: `msg-${String(cid)}`,
        result: new Promise<{ stopReason: string; output: unknown[]; diagnostic?: string }>((resolve) => {
          settleAbortedChild = resolve
        }),
        dispose: async () => {},
      }
    })

    // 1. Archive matter -> must call subagents.interrupt(childSid, { kind: 'user' }) and abort startup signal
    const d1 = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-s1-int-1'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '长任务中断', brief: '测试原生 interrupt', wait: false },
      agent: matterResolved.agent,
      signal: new AbortController().signal,
    })
    const d1ChildSid = (d1.value as { sessionId: string }).sessionId
    expect(observedStartSignals[0]?.aborted).toBe(false)
    await roster.closeAndArchiveMatter(opened.matter.matterId)
    expect(observedStartSignals[0]?.aborted).toBe(true)
    expect(interruptedTargets).toContainEqual({ target: d1ChildSid, authorityKind: 'user' })

    // 2. Async settle with stopReason='aborted' and empty output must NEVER say completed / done
    const opened2 = await roster.openMatter({
      title: '失败空输出核查',
      brief: '排查中止后空输出状态',
      originSessionId: primarySid,
    })
    const matterResolved2 = await h.ctx.sessionController.resolveAgent(SessionId(opened2.matter.sessionId))
    if ('error' in matterResolved2) throw new Error(matterResolved2.error.message)

    const d2 = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-s1-err-empty'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '中止空输出', brief: '模拟空输出中止', wait: false },
      agent: matterResolved2.agent,
      signal: new AbortController().signal,
    })
    const d2Val = d2.value as { dispatchId: string; sessionId: string }
    settleAbortedChild({ stopReason: 'aborted', output: [] })
    await vi.waitFor(() => {
      const stored = loadDispatchRecords(h.dataDir)
      expect(stored.kind).toBe('ok')
      if (stored.kind !== 'ok') return
      expect(stored.value.find(r => r.dispatchId === d2Val.dispatchId)?.status).toBe('error')
    }, { timeout: 2_000 })

    const storedD2 = loadDispatchRecords(h.dataDir)
    expect(storedD2.kind).toBe('ok')
    if (storedD2.kind === 'ok') {
      const rec = storedD2.value.find(r => r.dispatchId === d2Val.dispatchId)
      expect(rec?.status).toBe('error')
      expect(rec?.replyPreview).not.toContain('completed with no text output')
    }

    // 3. Open async dispatch + dispose() -> aborts signal and interrupts child
    const d3 = await executeSingleTool(h.ctx, {
      callId: ToolCallId('call-s1-dispose-int'),
      name: 'cabinet_ask',
      arguments: { to: 'finance', title: '停机中断', brief: '测试 dispose 中断', wait: false },
      agent: matterResolved2.agent,
      signal: new AbortController().signal,
    })
    const d3ChildSid = (d3.value as { sessionId: string }).sessionId
    await h.rosterFiber!.dispose()
    expect(interruptedTargets).toContainEqual({ target: d3ChildSid, authorityKind: 'user' })
    Reflect.set(h.ctx.subagents, 'startActivation', origStart)
    Reflect.set(h.ctx.subagents, 'interrupt', origInterrupt)
  })

  it('MatterCoordinator: answerMatterPendingItems commits before followup & rolls back on throw; openMatter rolls back ledger & archives orphan if resolveAgent fails', async () => {
    const { h, roster } = await bootRealRoster()
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!

    // 1. openMatter with resolveAgent failing -> rolls back matters.json & archives created session
    const origResolve = h.ctx.sessionController.resolveAgent.bind(h.ctx.sessionController)
    h.ctx.sessionController.resolveAgent = async () => origResolve(SessionId('injected_resolve_fail'))

    await expect(roster.openMatter({
      title: '首单不可达专事',
      brief: '测试 resolveAgent 失败清理孤儿',
      originSessionId: primarySid,
    })).rejects.toThrow(/injected_resolve_fail/)
    h.ctx.sessionController.resolveAgent = origResolve

    expect(h.host.getMatters()).toHaveLength(0)
    expect(loadMatters(h.dataDir)).toEqual({ kind: 'ok', value: [] })
    expect(h.ctx.workspaceRegistry.archivedSessionIds.length).toBeGreaterThanOrEqual(1)

    // 2. answerMatterPendingItems persists BEFORE followup & rolls back if followup throws
    const opened = await roster.openMatter({
      title: '待决回滚测试',
      brief: '验证先持久化后投递与异常回滚',
      originSessionId: primarySid,
    })
    seedTestMatter(h.host, {
      ...opened.matter,
      status: 'pending_confirm',
      pendingQuestion: true,
      pendingItems: [{ id: 'pi-1', label: '确认预算口径', source: 'deliverable' }],
    })
    const mAgent = h.ctx.agents.get(SessionId(opened.matter.sessionId))!
    const origFollowup = mAgent.followup.bind(mAgent)
    let pendingCountDuringFollowup: number | undefined
    mAgent.followup = () => {
      pendingCountDuringFollowup = h.host.getMatterById(opened.matter.matterId)?.pendingItems?.length ?? 0
      throw new Error('injected_matter_followup_boom')
    }

    await expect(roster.answerMatterPendingItems({
      matterId: opened.matter.matterId,
      itemId: 'pi-1',
      answer: '按A档推进',
    })).rejects.toThrow('injected_matter_followup_boom')
    mAgent.followup = origFollowup

    expect(pendingCountDuringFollowup).toBe(0)
    const rolledBack = h.host.getMatterById(opened.matter.matterId)!
    expect(rolledBack.pendingItems?.map(i => i.id)).toEqual(['pi-1'])
    expect(rolledBack.status).toBe('pending_confirm')
  })

  it('SeatLifecycle: reconcileSeats archives orphan session after 4 CAS conflicts, and rotateSeat warns on non-WorkspaceActiveSessionError archive error', async () => {
    // Part A: reconcileSeats archives orphan session on CAS conflict exhaustion
    const h1 = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h1)
    const origCommit = h1.host.commitManifest.bind(h1.host)
    const createdSids: string[] = []
    const origCreate = h1.ctx.sessionController.create.bind(h1.ctx.sessionController)
    h1.ctx.sessionController.create = (async (req: Parameters<typeof origCreate>[0]) => {
      const res = await origCreate(req)
      createdSids.push(String(res.sessionId))
      return res
    })
    h1.host.commitManifest = () => { throw new RevisionConflictError(1, 2) }
    await expect(h1.roster!.reconcileSeats()).rejects.toBeInstanceOf(RevisionConflictError)
    h1.host.commitManifest = origCommit
    h1.ctx.sessionController.create = origCreate
    expect(createdSids.length).toBeGreaterThanOrEqual(1)
    for (const csid of createdSids) {
      expect(h1.ctx.workspaceRegistry.archivedSessionIds.map(String)).toContain(csid)
    }

    // Part B: rotateSeat logs warn on non-WorkspaceActiveSessionError archive failure without dropping rotation
    const { h, roster } = await bootRealRoster()
    const origArchive = h.ctx.workspaceRegistry.archiveSession.bind(h.ctx.workspaceRegistry)
    h.ctx.workspaceRegistry.archiveSession = async () => { throw new Error('injected_disk_archive_boom') }
    const rotated = await roster.rotateSeat('chief')
    h.ctx.workspaceRegistry.archiveSession = origArchive
    expect(rotated.newSessionId).toBeTruthy()
    const logs = readRecentHostLogFile(h.dshHome, 80)
    expect(logs.some(e => e.level === 'warn' && e.message.includes('injected_disk_archive_boom'))).toBe(true)
  })

  it('GrowthCoordinator: ingestKnowledgeFile cleans up orphan KB file on saveGrowthProposals error, and resolveDeliverableCoordinate refuses mismatched seq', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true, reconcileRoster: true })
    harnesses.push(h)
    const growth = h.ctx.cabinetGrowth!
    const chief = h.host.getManifest().seats.find(s => s.primary)!
    const chiefAgent = h.ctx.agents.get(SessionId(chief.currentSessionId!))!

    // 1. Mismatched seq in resolveDeliverableCoordinate must NOT silently read a different event's file
    const firstFile = join(h.deskDir, 'first-deliv.md')
    writeFileSync(firstFile, '# First Deliverable\nSECRET_OR_STALE\n', 'utf8')
    chiefAgent.session.append('deliverables/presented', {
      turn: 0,
      callId: ToolCallId('call-deliv-1'),
      files: [{ path: firstFile }],
    })
    const badRes = await growth.resolveDeliverableCoordinate(
      `api/present.open?sessionId=${encodeURIComponent(String(chiefAgent.id))}&seq=99999&index=0`,
    )
    expect(badRes.ok).toBe(false)

    // 2. saveGrowthProposals failure after ingestFileIntoKnowledgeDir removes newly written orphan file
    const inboxDir = join(h.deskDir, 'inbox')
    mkdirSync(inboxDir, { recursive: true })
    const srcFile = join(inboxDir, 'orphan-rollback-test.md')
    writeFileSync(srcFile, '# Orphan Test\nContent to clean up on proposal write error.\n', 'utf8')

    // Inject failure into saveGrowthProposals via directory collision at growth-proposals.json
    const proposalsPath = join(h.dataDir, 'shared', 'growth-proposals.json')
    mkdirSync(join(h.dataDir, 'shared'), { recursive: true })
    // Turn growth-proposals.json into a directory so saveGrowthProposals throws EISDIR
    mkdirSync(proposalsPath, { recursive: true })
    await expect(growth.ingestKnowledgeFile({
      sourceAbsPath: srcFile,
      fileName: 'orphan-rollback-test.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/orphan-rollback-test.md',
      callerSeat: chief,
      sessionId: String(chiefAgent.id),
      scope: 'shared',
      classification: 'internal',
      confirm: true,
      principalInitiated: true,
    })).rejects.toThrow()
    expect(existsSync(join(h.dataDir, 'shared', 'knowledge', 'orphan-rollback-test.md'))).toBe(false)
    // Verify normal list works when directory removed (just keep test clean)
    saveGrowthProposals(join(h.dataDir, 'shared', 'nonexistent-check'), [])
    expect(loadGrowthProposals(join(h.dataDir, 'shared', 'nonexistent-check'))).toEqual({ kind: 'ok', value: [] })
  })

  it('does not reuse a live matter specialist child after target seat preset or capability changes', async () => {
    const { h, roster } = await bootRealRoster()
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await roster.openMatter({
      title: '跨档位复用检查',
      brief: '核验专事子席复用签名',
      originSessionId: primarySid,
    })
    const matterResolved = await h.ctx.sessionController.resolveAgent(SessionId(opened.matter.sessionId))
    if ('error' in matterResolved) throw new Error(matterResolved.error.message)
    const matterAgent = matterResolved.agent

    const subagents = h.ctx.subagents
    const spawnCalls: Array<{ childId: string; preset: string | undefined }> = []
    const resolvers: Array<(res: { stopReason: string; output: unknown[] }) => void> = []
    let sendCalls = 0
    Reflect.set(subagents, 'startActivation', async (spec: { childId?: unknown; agentPreset?: string }) => {
      const cid = typeof spec.childId === 'string' ? spec.childId : 'sub-gen'
      spawnCalls.push({ childId: cid, preset: spec.agentPreset })
      await h.createAgent({
        sessionId: cid,
        cwd: h.deskDir,
        presetId: spec.agentPreset ?? 'cabinet-general',
        meta: { origin: 'subagent', parentSession: matterAgent.id },
      })
      return {
        result: new Promise<{ stopReason: string; output: unknown[] }>((resolve) => {
          resolvers.push(resolve)
        }),
      }
    })
    Reflect.set(subagents, 'sendMessage', async () => {
      sendCalls += 1
    })

    // 1. Spawn initial research specialist child and settle it so it stays live & idle.
    const firstRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('bug889-spawn-1'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '初查', brief: '收集公开数据', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    expect(firstRes.isError).toBe(false)
    expect(spawnCalls).toHaveLength(1)
    const firstChildId = spawnCalls[0]!.childId
    const firstDispatchId = (firstRes.value as { dispatchId?: string }).dispatchId
    expect(firstDispatchId).toBeTruthy()
    resolvers[0]!({ stopReason: 'completed', output: [{ type: 'text', text: 'done 1' }] })
    await vi.waitFor(() => {
      expect(roster.getDispatches().find(d => d.dispatchId === firstDispatchId)?.status).toBe('done')
    }, { timeout: 2_000 })

    // 2. Revoke capability on `research` -> MUST spawn a fresh child (sendCalls stays 0).
    const m = h.host.getManifest()
    h.host.commitManifest({
      ...m,
      seats: m.seats.map(s => (
        s.id === 'research'
          ? { ...s, capabilities: { ...(s.capabilities ?? {}), tools: { ...(s.capabilities?.tools ?? {}), fsMode: 'read-only' as const } } }
          : s
      )),
    }, m.revision)
    const freshRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('bug889-spawn-2'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '降权后复查', brief: '确认新子席', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    expect(freshRes.isError).toBe(false)
    expect(spawnCalls).toHaveLength(2)
    expect(sendCalls).toBe(0)
    const secondChildId = spawnCalls[1]!.childId
    expect(secondChildId).not.toBe(firstChildId)
    const secondDispatchId = (freshRes.value as { dispatchId?: string }).dispatchId
    expect(secondDispatchId).toBeTruthy()
    resolvers[1]!({ stopReason: 'completed', output: [{ type: 'text', text: 'done 2' }] })
    await vi.waitFor(() => {
      expect(roster.getDispatches().find(d => d.dispatchId === secondDispatchId)?.status).toBe('done')
    }, { timeout: 2_000 })

    // 3. Changing `authorizedDirs` invalidates the live second child and spawns a third child (sendCalls stays 0).
    const m3 = h.host.getManifest()
    const extraDir = join(h.tempRoot, 'bug889-extra-dir')
    mkdirSync(extraDir, { recursive: true })
    h.host.commitManifest({
      ...m3,
      seats: m3.seats.map(s => (
        s.id === 'research'
          ? { ...s, authorizedDirs: [...s.authorizedDirs, { path: extraDir, mode: 'read' as const, classification: 'public' as const, trust: 'external-untrusted' as const }] }
          : s
      )),
    }, m3.revision)
    const freshAfterDir = await executeSingleTool(h.ctx, {
      callId: ToolCallId('bug889-spawn-3'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '目录变更后派单', brief: '确认签名含 authorizedDirs', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    expect(freshAfterDir.isError).toBe(false)
    expect(spawnCalls).toHaveLength(3)
    expect(sendCalls).toBe(0)
    const thirdChildId = spawnCalls[2]!.childId
    expect(thirdChildId).not.toBe(secondChildId)
    const thirdDispatchId = (freshAfterDir.value as { dispatchId?: string }).dispatchId
    expect(thirdDispatchId).toBeTruthy()
    resolvers[2]!({ stopReason: 'completed', output: [{ type: 'text', text: 'done 3' }] })
    await vi.waitFor(() => {
      expect(roster.getDispatches().find(d => d.dispatchId === thirdDispatchId)?.status).toBe('done')
    }, { timeout: 2_000 })

    // 4. Unchanged preset + clearance + capabilities + dirs/knowledge on `research` -> reuses third child via sendMessage.
    const reuseRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('bug889-reuse-ok'),
      name: 'cabinet_ask',
      arguments: { to: 'research', title: '续查', brief: '补充来源', wait: false },
      agent: matterAgent,
      signal: new AbortController().signal,
    })
    expect(reuseRes.isError).toBe(false)
    expect(sendCalls).toBe(1)
    expect(spawnCalls).toHaveLength(3)
  })

  it('S6 (BUG-903/904/905/907/908/910/913): propagates confidentialContext, blocks shared downgrade, fences ingest-inbox, fails closed on corrupt ledgers, rejects noop applied/revert, and re-checks archived status after await', async () => {
    const { h, roster } = await bootRealRoster()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const financeSid = await roster.ensureSeatSession('finance')

    // BUG-903: handlePinMemory from a cabinet-sealed seat sets confidentialContext: true
    const pinResp = await handlePinMemory(h.ctx, h.host, new Request('http://local/api/cabinet.pin-memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId: financeSid,
        text: 'Sealed Q4 EBITDA projection is confidential',
        targetFile: 'shared/MEMORY.md',
      }),
    }))
    expect(pinResp.status).toBe(200)
    const pinJson = await pinResp.json() as { proposal: { confidentialContext?: boolean } }
    expect(pinJson.proposal.confidentialContext).toBe(true)

    // BUG-904: resolveProposal refuses downgrading a confidential-origin proposal to internal in shared/knowledge
    const srcFile = join(h.deskDir, 'secret-904.md')
    writeFileSync(srcFile, '# Confidential\nSECRET_904\n', 'utf8')
    const growth = h.ctx.cabinetGrowth!
    saveGrowthProposals(h.dataDir, [{
      id: 'gp-904',
      kind: 'knowledge',
      origin: 'user-explicit',
      status: 'pending',
      createdAt: new Date().toISOString(),
      targetScope: 'shared',
      title: 'Secret 904',
      summary: 'Confidential doc',
      untrustedContext: false,
      confidentialContext: true,
      sourceRef: srcFile,
      sourceFileName: 'secret-904.md',
      classification: 'internal',
    }])
    const unconfirmedConf = await growth.resolveProposal('gp-904', 'confirm', { classification: 'internal' })
    expect(unconfirmedConf.ok).toBe(false)
    if (!unconfirmedConf.ok) {
      expect(unconfirmedConf.statusCode).toBe(409)
      expect(unconfirmedConf.errorCode).toBe('confirm_confidential_required')
    }
    const downgradeRes = await growth.resolveProposal('gp-904', 'confirm', { classification: 'internal' }, { confirmConfidential: true })
    expect(downgradeRes.ok).toBe(false)
    if (!downgradeRes.ok) expect(downgradeRes.statusCode).toBe(400)
    // Also reject confidential-origin downgrade to a non-shared internal seat (edits: undefined).
    saveGrowthProposals(h.dataDir, [{
      id: 'gp-904-seat',
      kind: 'knowledge',
      origin: 'user-explicit',
      status: 'pending',
      createdAt: new Date().toISOString(),
      targetScope: 'research',
      title: 'Secret 904 Seat',
      summary: 'Confidential doc to external seat',
      untrustedContext: false,
      confidentialContext: true,
      sourceRef: srcFile,
      sourceFileName: 'secret-904.md',
      classification: 'internal',
    }])
    const seatDowngradeRes = await growth.resolveProposal('gp-904-seat', 'confirm', undefined, { confirmConfidential: true })
    expect(seatDowngradeRes.ok).toBe(false)
    if (!seatDowngradeRes.ok) expect(seatDowngradeRes.statusCode).toBe(400)

    // BUG-938: brain-routes handleFile & handleMemoryItem reject explicit empty expectedSha256 (fail-closed)
    const emptyShaFileRes = await handleFile(h.host, new Request('http://local/api/cabinet.file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'USER.md', content: '- updated\n', expectedSha256: '' }),
    }))
    expect(emptyShaFileRes.status).toBe(400)
    const emptyShaItemRes = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'add', targetFile: 'USER.md', bullet: 'No empty sha', expectedSha256: '   ' }),
    }))
    expect(emptyShaItemRes.status).toBe(400)
    const nullShaFileRes = await handleFile(h.host, new Request('http://local/api/cabinet.file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'USER.md', content: '- updated\n', expectedSha256: null }),
    }))
    expect(nullShaFileRes.status).toBe(400)
    const numShaFileRes = await handleFile(h.host, new Request('http://local/api/cabinet.file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'USER.md', content: '- updated\n', expectedSha256: 123 }),
    }))
    expect(numShaFileRes.status).toBe(400)
    // HTTP growth-routes rejects non-boolean string "true" with 400 invalid_request, and boolean false with 409 confirmation required
    const strConfirmRes = await handleGrowth(h.ctx, h.host, roster, new Request('http://local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: 'gp-904-seat', decision: 'confirm', confirmConfidential: 'true' }),
    }))
    expect(strConfirmRes.status).toBe(400)
    expect(((await strConfirmRes.json()) as { errorCode?: string }).errorCode).toBe('invalid_request')
    const falseConfirmRes = await handleGrowth(h.ctx, h.host, roster, new Request('http://local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: 'gp-904-seat', decision: 'confirm', confirmConfidential: false }),
    }))
    expect(falseConfirmRes.status).toBe(409)

    // BUG-905: ingest-inbox refuses traversal AND symlinked <deskDir>/inbox directory
    const outsideDir = join(h.tempRoot, 'outside-inbox-905')
    mkdirSync(outsideDir, { recursive: true })
    writeFileSync(join(outsideDir, 'escape.md'), 'ESCAPE\n', 'utf8')
    const travRes = await handleGrowth(h.ctx, h.host, roster, new Request('http://local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ingest-inbox', inboxId: '../outside-inbox-905/escape.md' }),
    }))
    expect(travRes.status).toBe(403)
    const inboxPath = join(h.deskDir, 'inbox')
    rmSync(inboxPath, { recursive: true, force: true })
    symlinkSync(outsideDir, inboxPath)
    const symInboxRes = await handleGrowth(h.ctx, h.host, roster, new Request('http://local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ingest-inbox', inboxId: 'inbox/escape.md' }),
    }))
    expect(symInboxRes.status).toBe(403)

    // BUG-908: noop confirm on already-present memory line marks dismissed (not applied), and revert without apply record returns 409
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n\n- 偏好简洁回复\n', 'utf8')
    saveMemoryProposals(h.dataDir, [{
      id: 'mp-noop-908',
      targetFile: 'USER.md',
      bullet: '偏好简洁回复',
      origin: 'user-explicit',
      untrustedContext: false,
      status: 'pending',
      createdAt: new Date().toISOString(),
      sessionId: chiefSid,
    }])
    const confirmNoop = await handleMemoryProposal(h.ctx, h.host, new Request('http://local/api/cabinet.memory-proposal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'mp-noop-908', action: 'confirm' }),
    }))
    expect(confirmNoop.status).toBe(200)
    const noopJson = await confirmNoop.json() as { proposal: { status: string } }
    expect(noopJson.proposal.status).toBe('dismissed')
    // Legacy applied proposal with no apply record must be refused on revert (never delete existing memory).
    const mpNow = loadMemoryProposals(h.dataDir)
    saveMemoryProposals(h.dataDir, [
      ...(mpNow.kind === 'ok' ? mpNow.value : []),
      {
        id: 'mp-legacy-908',
        targetFile: 'USER.md',
        bullet: '偏好简洁回复',
        origin: 'user-explicit',
        untrustedContext: false,
        status: 'applied',
        createdAt: new Date().toISOString(),
        sessionId: chiefSid,
      },
    ])
    const revertNoRecord = await handleMemoryProposal(h.ctx, h.host, new Request('http://local/api/cabinet.memory-proposal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'mp-legacy-908', action: 'revert' }),
    }))
    expect(revertNoRecord.status).toBe(409)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('偏好简洁回复')

    // BUG-907: corrupt memory-proposals.json refuses pin-memory with 409 instead of overwriting
    writeFileSync(join(h.dataDir, 'shared', 'memory-proposals.json'), '{corrupt', 'utf8')
    const corruptPin = await handlePinMemory(h.ctx, h.host, new Request('http://local/api/cabinet.pin-memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: chiefSid, text: 'Should not overwrite corrupt ledger' }),
    }))
    expect(corruptPin.status).toBe(409)
    expect(readFileSync(join(h.dataDir, 'shared', 'memory-proposals.json'), 'utf8')).toBe('{corrupt')

    // BUG-910: deleteRoutine refuses corrupt routines.json without overwriting
    writeFileSync(join(h.dataDir, 'shared', 'routines.json'), '{corrupt-rtn', 'utf8')
    await expect(roster.deleteRoutine('any-id')).rejects.toThrow(CabinetDomainError)
    expect(readFileSync(join(h.dataDir, 'shared', 'routines.json'), 'utf8')).toBe('{corrupt-rtn')

    // BUG-913: answerMatterPendingItems re-checks status === 'archived' after await resolveAgent
    const opened = await roster.openMatter({
      title: '竞态归档核验',
      brief: '验证 await 后终态复核',
      originSessionId: chiefSid,
    })
    seedTestMatter(h.host, {
      ...opened.matter,
      status: 'pending_confirm',
      pendingItems: [{ id: 'pi-913', label: '确认预算', source: 'deliverable' }],
    })
    const origResolve = h.ctx.sessionController.resolveAgent.bind(h.ctx.sessionController)
    h.ctx.sessionController.resolveAgent = (async (sid: Parameters<typeof origResolve>[0]) => {
      const res = await origResolve(sid)
      // Simulate concurrent archive while resolveAgent was awaited.
      const mNow = h.host.getMatterById(opened.matter.matterId)!
      seedTestMatter(h.host, { ...mNow, status: 'archived', updatedAt: '2026-12-23T00:00:00.000Z' })
      return res
    })
    try {
      await expect(roster.answerMatterPendingItems({
        matterId: opened.matter.matterId,
        itemId: 'pi-913',
        answer: '同意',
      })).rejects.toThrow(/archived/)
      expect(h.host.getMatterById(opened.matter.matterId)?.status).toBe('archived')
      expect(h.host.getMatterById(opened.matter.matterId)?.updatedAt).toBe('2026-12-23T00:00:00.000Z')
    } finally {
      h.ctx.sessionController.resolveAgent = origResolve
    }
  })

  it('/991/992: DispatchCoordinator guards terminal onConsultMessage, preserves settlements on wake failure, and stamps sync taintProvenance', async () => {
    const { h, roster } = await bootRealRoster()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const generalSeat = h.host.getManifest().seats.find(s => s.preset === 'cabinet-general' && s.primary !== true)
      ?? h.host.getSeatById('research')
      ?? h.host.getManifest().seats[0]!
    const resSid = await roster.ensureSeatSession(generalSeat.id)

    const dispatches = Reflect.get(roster, 'dispatches') as {
      kernel: {
        readonly dispatches: ReadonlyMap<string, Record<string, unknown>>
        readonly activeDispatchBySession: ReadonlyMap<string, string>
        readonly asyncDispatchIds: ReadonlySet<string>
        readonly pendingSettlements: ReadonlyMap<string, ReadonlyArray<{ record: Record<string, unknown>; reply: string; preset?: string }>>
        readonly consecutiveWakes: ReadonlyMap<string, number>
      }
      onConsultMessage(sessionId: string, dispatchId: string): void
      runFlushSettlements(fromSessionId: string): Promise<void>
      settleSyncDispatchRecord(record: Record<string, unknown>, rawReply: string, sessionId: string): void
      getDispatches(): ReadonlyArray<Record<string, unknown>>
    }
    const patchKernel = (patch: Partial<typeof dispatches.kernel>) => {
      dispatches.kernel = { ...dispatches.kernel, ...patch }
    }

    // BUG-990: onConsultMessage must only transition queued -> running; never resurrect terminal
    // states or clobber running / waiting_approval / startedAt / steps.
    const baseRecord = {
      dispatchId: 'dsp-990-term',
      fromSeatId: 'chief',
      fromSessionId: chiefSid,
      toSeatId: generalSeat.id,
      toDisplayName: generalSeat.displayName,
      toSessionId: resSid,
      title: '终态防复活',
      status: 'interrupted',
      queuedAt: '2026-12-23T00:00:00.000Z',
      startedAt: '2026-12-23T00:00:10.000Z',
      steps: [{ label: '已派发', status: 'done', at: '2026-12-23T00:00:00.000Z' }],
    }
    for (const status of ['interrupted', 'done', 'error', 'waiting_approval', 'running'] as const) {
      const id = `dsp-990-${status}`
      patchKernel({ dispatches: new Map(dispatches.kernel.dispatches).set(id, { ...baseRecord, dispatchId: id, status }) })
      dispatches.onConsultMessage(resSid, id)
      const after = dispatches.kernel.dispatches.get(id)!
      expect(after.status).toBe(status)
      expect(after.startedAt).toBe('2026-12-23T00:00:10.000Z')
      expect((after.steps as unknown[]).length).toBe(1)
      expect(dispatches.kernel.activeDispatchBySession.get(resSid)).toBeUndefined()
    }

    dispatches.onConsultMessage(resSid, 'dsp-990-unknown')
    expect(dispatches.kernel.activeDispatchBySession.get(resSid)).toBeUndefined()

    // Positive control: queued dispatch transitions to running normally.
    patchKernel({ dispatches: new Map(dispatches.kernel.dispatches).set('dsp-990-live', { ...baseRecord, dispatchId: 'dsp-990-live', status: 'queued' }) })
    dispatches.onConsultMessage(resSid, 'dsp-990-live')
    expect(dispatches.kernel.dispatches.get('dsp-990-live')?.status).toBe('running')
    expect(dispatches.kernel.activeDispatchBySession.get(resSid)).toBe('dsp-990-live')

    // BUG-991: runFlushSettlements keeps batch and wake counter on transient resolveAgent error
    // or followup throw, and drops batch on permanent 'session/not-found' error.
    const doneRecord = { ...baseRecord, dispatchId: 'dsp-991-done', status: 'done', finishedAt: '2026-12-23T00:01:00.000Z' }
    patchKernel({
      dispatches: new Map(dispatches.kernel.dispatches).set('dsp-991-done', doneRecord),
      pendingSettlements: new Map(dispatches.kernel.pendingSettlements).set(chiefSid, [{ record: doneRecord, reply: '完成回传', preset: generalSeat.preset }]),
      consecutiveWakes: new Map(dispatches.kernel.consecutiveWakes).set(chiefSid, 0),
    })

    const origResolve = h.ctx.sessionController.resolveAgent.bind(h.ctx.sessionController)
    h.ctx.sessionController.resolveAgent = async () => ({
      error: new RemoteError('gateway/internal', 'transient store error', {}),
    })
    await dispatches.runFlushSettlements(chiefSid)
    expect(dispatches.kernel.pendingSettlements.get(chiefSid)?.length).toBe(1)
    expect(dispatches.kernel.consecutiveWakes.get(chiefSid)).toBe(0)

    h.ctx.sessionController.resolveAgent = origResolve
    const chiefAgent = h.ctx.agents.get(SessionId(chiefSid))!
    const origFollowup = chiefAgent.followup.bind(chiefAgent)
    chiefAgent.followup = (() => { throw new Error('transient followup failure') })
    await dispatches.runFlushSettlements(chiefSid)
    expect(dispatches.kernel.pendingSettlements.get(chiefSid)?.length).toBe(1)
    expect(dispatches.kernel.consecutiveWakes.get(chiefSid)).toBe(0)

    let delivered = 0
    chiefAgent.followup = ((msg: Parameters<typeof origFollowup>[0]) => {
      delivered += 1
      origFollowup(msg)
    })
    await dispatches.runFlushSettlements(chiefSid)
    expect(delivered).toBe(1)
    expect(dispatches.kernel.pendingSettlements.get(chiefSid)).toBeUndefined()
    expect(dispatches.kernel.consecutiveWakes.get(chiefSid)).toBe(1)

    // Permanent resolveAgent error ('session/not-found') drops the batch instead of retrying forever.
    patchKernel({
      pendingSettlements: new Map(dispatches.kernel.pendingSettlements).set(chiefSid, [{ record: doneRecord, reply: '永久失败回传', preset: generalSeat.preset }]),
    })
    h.ctx.sessionController.resolveAgent = async () => ({
      error: new RemoteError('session/not-found', 'session missing', { sessionId: SessionId(chiefSid) }),
    })
    await dispatches.runFlushSettlements(chiefSid)
    expect(dispatches.kernel.pendingSettlements.get(chiefSid)).toBeUndefined()
    expect(dispatches.kernel.consecutiveWakes.get(chiefSid)).toBe(1)
    h.ctx.sessionController.resolveAgent = origResolve

    // BUG-992: settleSyncDispatchRecord mirrors settleAsyncDispatch taintProvenance / toPreset projection.
    const syncClean = {
      ...baseRecord,
      dispatchId: 'dsp-992-clean',
      status: 'running',
      taintProvenance: 'local-trusted',
    }
    dispatches.settleSyncDispatchRecord(syncClean, 'clean reply', resSid)
    expect(dispatches.getDispatches().find(d => d.dispatchId === 'dsp-992-clean')?.taintProvenance).toBe('local-trusted')

    h.host.taint.markUntrusted(resSid, 'web_fetch')
    const syncTainted = {
      ...baseRecord,
      dispatchId: 'dsp-992-tainted',
      status: 'running',
      taintProvenance: 'local-trusted',
    }
    dispatches.settleSyncDispatchRecord(syncTainted, 'tainted reply', resSid)
    const persisted = loadDispatchRecords(h.dataDir)
    const taintedRec = persisted.kind === 'ok'
      ? persisted.value.find(d => d.dispatchId === 'dsp-992-tainted')
      : undefined
    expect(taintedRec?.taintProvenance).toBe('web-tainted')
    expect(taintedRec?.toPreset).toBe(generalSeat.preset)

    // Monotonic non-downgrade: an already web-tainted record never downgrades to local-trusted on clean session.
    const cleanGeneralSid = 'clean-sync-992'
    dispatches.settleSyncDispatchRecord({
      ...baseRecord,
      dispatchId: 'dsp-992-monotonic',
      status: 'running',
      taintProvenance: 'web-tainted',
    }, 'already tainted', cleanGeneralSid)
    expect(dispatches.getDispatches().find(d => d.dispatchId === 'dsp-992-monotonic')?.taintProvenance).toBe('web-tainted')

    // cabinet-external target seat marks web-tainted even with clean runtime taint.
    const externalSeat = h.host.getManifest().seats.find(s => s.preset === 'cabinet-external')
    expect(externalSeat).toBeDefined()
    dispatches.settleSyncDispatchRecord({
      ...baseRecord,
      dispatchId: 'dsp-992-external',
      toSeatId: externalSeat!.id,
      toDisplayName: externalSeat!.displayName,
      status: 'running',
      taintProvenance: 'local-trusted',
    }, 'external reply', 'clean-ext-992')
    const extRec = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-992-external')
    expect(extRec?.taintProvenance).toBe('web-tainted')
    expect(extRec?.toPreset).toBe('cabinet-external')
  })

  it('records structured verify_deliverable pass/fail milestones on active dispatches and ignores aborts and terminal dispatches', async () => {
    const { h, roster } = await bootRealRoster()
    const chiefSeat = h.host.getManifest().seats.find(s => s.primary)!
    const financeSeat = h.host.getManifest().seats.find(s => !s.primary && s.preset === 'cabinet-sealed')
      ?? h.host.getManifest().seats.find(s => !s.primary)!
    const chiefSid = await roster.ensureSeatSession(chiefSeat.id)
    const finSid = await roster.ensureSeatSession(financeSeat.id)
    const finAgent = h.ctx.agents.get(SessionId(finSid))!

    const dispatches = Reflect.get(roster, 'dispatches') as {
      kernel: {
        readonly dispatches: ReadonlyMap<string, Record<string, unknown>>
        readonly activeDispatchBySession: ReadonlyMap<string, string>
      }
      settleSyncDispatchRecord(record: Record<string, unknown>, rawReply: string, sessionId: string): void
      getDispatches(): ReadonlyArray<{
        readonly dispatchId: string
        readonly steps?: readonly { readonly label: string; readonly status: string }[]
      }>
    }
    const seedActive = (record: Record<string, unknown>) => {
      const id = String(record.dispatchId)
      dispatches.kernel = {
        ...dispatches.kernel,
        dispatches: new Map(dispatches.kernel.dispatches).set(id, record),
        activeDispatchBySession: new Map(dispatches.kernel.activeDispatchBySession).set(finSid, id),
      }
    }

    const baseDispatch = {
      dispatchId: 'dsp-verify-live',
      fromSeatId: chiefSeat.id,
      fromSessionId: chiefSid,
      toSeatId: financeSeat.id,
      toDisplayName: financeSeat.displayName,
      toSessionId: finSid,
      title: '核验里程碑实测',
      status: 'running',
      queuedAt: '2026-12-26T00:00:00.000Z',
      startedAt: '2026-12-26T00:00:05.000Z',
      steps: [{ label: '已派发', status: 'done', at: '2026-12-26T00:00:00.000Z' }],
    }
    seedActive(baseDispatch)

    const bundleDir = join(h.deskDir, 'deliverables', 'verify-milestone')
    mkdirSync(bundleDir, { recursive: true })
    const sourceFile = join(bundleDir, 'source.txt')
    writeFileSync(sourceFile, 'Line 1: Q4 budget 300\nLine 2: Ops 200\n', 'utf8')

    // 1. Passing verification with figures + total + citation -> `交付核验通过（2 项金额 · 1 处引用）` (status: done)
    //    Also register a throwing companion listener to prove emitVerificationOutcome isolates errors.
    const offThrowing = h.host.onVerificationOutcome(() => { throw new Error('boom-companion-observer') })
    const passReport = join(bundleDir, 'report-pass.md')
    writeFileSync(
      passReport,
      '# 预算核验\n\n基础预算 300，合计 300。\n\n## 事实与依据\n- `deliverables/verify-milestone/source.txt:L1-L2` — Q4 预算源数据\n',
      'utf8',
    )
    const passRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-pass-1'),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/verify-milestone/report-pass.md',
        figures: [{ label: '基础预算', value: 300, script: '300' }],
        totals: [{ label: '合计', over: ['基础预算'], value: 300, script: '300' }],
      },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    offThrowing()
    expect(JSON.stringify(passRes.content)).toContain('VERIFIED OK')
    const afterPass = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-live')
    expect(afterPass?.steps?.at(-1)).toMatchObject({
      label: '交付核验通过（2 项金额 · 1 处引用）',
      status: 'done',
    })

    // 2. Failing verification (wrong total, `isError` is false on ToolResultMessage!) -> `交付核验未通过` (status: warn)
    const failRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-fail-1'),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/verify-milestone/report-pass.md',
        figures: [{ label: '基础预算', value: 300, script: '300' }],
        totals: [{ label: '合计', over: ['基础预算'], value: 999, script: '999' }],
      },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(failRes.isError).not.toBe(true)
    expect(JSON.stringify(failRes.content)).toContain('VERIFICATION FAILED')
    const afterFail = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-live')
    expect(afterFail?.steps?.at(-1)).toMatchObject({
      label: '交付核验未通过',
      status: 'warn',
    })

    // 3. Passing verification with zero figures and zero citations -> plain `交付核验通过`
    const plainReport = join(bundleDir, 'report-plain.md')
    writeFileSync(plainReport, '# 简报\n\n纯文字纪要。\n', 'utf8')
    const plainRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-plain-1'),
      name: 'verify_deliverable',
      arguments: { file_path: 'deliverables/verify-milestone/report-plain.md' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(plainRes.content)).toContain('VERIFIED OK')
    const afterPlain = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-live')
    expect(afterPlain?.steps?.at(-1)).toMatchObject({
      label: '交付核验通过',
      status: 'done',
    })

    // 4. Fenced missing target failure -> `交付核验未通过` (status: warn)
    const missingRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-missing-1'),
      name: 'verify_deliverable',
      arguments: { file_path: 'deliverables/verify-milestone/does-not-exist.md' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(missingRes.content)).toContain('VERIFICATION FAILED')
    const afterMissing = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-live')
    expect(afterMissing?.steps?.at(-1)).toMatchObject({
      label: '交付核验未通过',
      status: 'warn',
    })

    // 5. Pre-aborted signal must NOT append a false `交付核验未通过` step
    const stepsBeforeAbort = afterMissing?.steps?.length ?? 0
    const aborted = new AbortController()
    aborted.abort()
    await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-aborted-1'),
      name: 'verify_deliverable',
      arguments: { file_path: 'deliverables/verify-milestone/report-plain.md' },
      agent: finAgent,
      signal: aborted.signal,
    })
    expect(dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-live')?.steps?.length).toBe(stepsBeforeAbort)

    // 6. Terminal dispatch (`done` / `error` / `interrupted`) ignores late verification outcomes
    for (const terminalStatus of ['done', 'error', 'interrupted'] as const) {
      const termId = `dsp-verify-${terminalStatus}`
      seedActive({ ...baseDispatch, dispatchId: termId, status: terminalStatus })
      await executeSingleTool(h.ctx, {
        callId: ToolCallId(`verify-term-${terminalStatus}`),
        name: 'verify_deliverable',
        arguments: { file_path: 'deliverables/verify-milestone/report-plain.md' },
        agent: finAgent,
        signal: new AbortController().signal,
      })
      expect(dispatches.getDispatches().find(d => d.dispatchId === termId)?.steps?.length).toBe(1)
    }

    // 7. Sync settlement (`wait: true`) preserves mid-turn verification milestones instead of spreading stale pre-turn steps
    dispatches.kernel = {
      ...dispatches.kernel,
      activeDispatchBySession: new Map(dispatches.kernel.activeDispatchBySession).set(finSid, 'dsp-verify-live'),
    }
    dispatches.settleSyncDispatchRecord(baseDispatch, '已完成核验并提交报告', finSid)
    const settledSync = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-live')
    expect(settledSync?.steps?.some(s => s.label === '交付核验通过（2 项金额 · 1 处引用）' && s.status === 'done')).toBe(true)
    expect(settledSync?.steps?.at(-1)?.label).toBe('复核完成')

    // Persisted dispatches.json reflects the live verification steps
    const loaded = loadDispatchRecords(h.dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') {
      const persisted = loaded.value.find(d => d.dispatchId === 'dsp-verify-live')
      expect(persisted?.steps?.some(s => s.label === '交付核验通过（2 项金额 · 1 处引用）' && s.status === 'done')).toBe(true)
      expect(persisted?.steps?.some(s => s.label === '交付核验未通过' && s.status === 'warn')).toBe(true)
    }

    // 8. Disposing roster fiber unsubscribes onVerificationOutcome (no stale mutations after dispose)
    const liveAfterDispose = { ...baseDispatch, dispatchId: 'dsp-verify-after-dispose', status: 'running' }
    seedActive(liveAfterDispose)
    const rosterCtx = Reflect.get(roster, 'ctx') as { readonly fiber: { dispose(): Promise<void> } }
    await rosterCtx.fiber.dispose()
    h.host.emitVerificationOutcome({
      sessionId: finSid,
      seatId: financeSeat.id,
      ok: true,
      filePath: 'deliverables/verify-milestone/report-plain.md',
      figuresCount: 0,
      recomputedCount: 0,
      citationsCount: 0,
      issuesCount: 0,
    })
    expect(dispatches.getDispatches().find(d => d.dispatchId === 'dsp-verify-after-dispose')?.steps?.length).toBe(1)
  })

  it('MatterCoordinator & RoutineCoordinator serialize concurrent RMW on dedicated locks without re-entrant or cross-lock deadlocks', async () => {
    const { h, roster } = await bootRealRoster()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!

    // 1. Concurrent distinct openMatter calls serialize cleanly on `'matters:all'` with zero lost writes
    const [m1, m2, m3] = await Promise.all([
      roster.openMatter({ title: '并发事项甲', brief: '推进甲', originSessionId: chiefSid }),
      roster.openMatter({ title: '并发事项乙', brief: '推进乙', originSessionId: chiefSid }),
      roster.openMatter({ title: '并发事项丙', brief: '推进丙', originSessionId: chiefSid }),
    ])
    const allIds = new Set(h.host.getMatters().map(m => m.matterId))
    expect(allIds.has(m1.matter.matterId)).toBe(true)
    expect(allIds.has(m2.matter.matterId)).toBe(true)
    expect(allIds.has(m3.matter.matterId)).toBe(true)

    // 2. closeAndArchiveMatter runs consolidation (`'brain:all'`) outside `'matters:all'` (no cross-lock deadlock),
    //    and openMatter({ matterId }) reopens via `reopenMatterLocked` without re-entrant `'matters:all'` deadlock
    const archived = await roster.closeAndArchiveMatter(m1.matter.matterId)
    expect(archived.status).toBe('archived')
    const continued = await roster.openMatter({
      matterId: m1.matter.matterId,
      title: '并发事项甲',
      brief: '归档后直接续接不死锁',
      originSessionId: chiefSid,
    })
    expect(continued.reused).toBe(true)
    expect(continued.matter.status).not.toBe('archived')

    // 3. Scheduled routine delete + concurrent same-title enabled createRoutine serialize on `'routines:sync'`
    //    so the new routine NEVER adopts a dying native schedule about to be deleted by `deleteRoutine`.
    const rOld = await roster.createRoutine({
      id: 'rtn-sched-race-1',
      title: '每日晨报竞争',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      prompt: '生成晨报',
      enabled: true,
    })
    expect(rOld.scheduleId).toBeDefined()
    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    let delStartedResolve!: () => void
    let releaseDelResolve!: () => void
    const delStarted = new Promise<void>((resolve) => { delStartedResolve = resolve })
    const releaseDel = new Promise<void>((resolve) => { releaseDelResolve = resolve })
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if (req.action === 'delete' && String(req.id) === rOld.scheduleId) {
        delStartedResolve()
        await releaseDel
      }
      return origEdit(req)
    })
    const delWork = roster.deleteRoutine(rOld.id)
    await delStarted
    const createWork = roster.createRoutine({
      id: 'rtn-sched-race-2',
      title: '每日晨报竞争',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      prompt: '生成晨报',
      enabled: true,
    })
    releaseDelResolve()
    const [delOk, rNew] = await Promise.all([delWork, createWork])
    h.ctx.schedule.edit = origEdit
    expect(delOk).toBe(true)
    expect(rNew.scheduleId).toBeDefined()
    expect(rNew.scheduleId).not.toBe(rOld.scheduleId)
    const liveSchedules = await h.ctx.schedule.list({ active: true, limit: 200 })
    expect(liveSchedules.items.some(item => String(item.id) === rNew.scheduleId)).toBe(true)

    // 4. Sibling model tools reject invalid enum values instead of silently falling back
    const chiefAgentRes = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in chiefAgentRes) throw new Error(chiefAgentRes.error.message)
    const chiefAgent = chiefAgentRes.agent
    const toolText = (r: Awaited<ReturnType<typeof executeSingleTool>>): string =>
      r.content.map(b => (b.type === 'text' ? b.text : '')).join('\n')
    const badRemember = await executeSingleTool(h.ctx, {
      callId: ToolCallId('enum-bad-remember'),
      name: 'remember_preference',
      arguments: { bullet: '规则', targetFile: 'SOUL.md' },
      agent: chiefAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(badRemember)).toContain('rejected')
    const badRevise = await executeSingleTool(h.ctx, {
      callId: ToolCallId('enum-bad-revise'),
      name: 'revise_memory',
      arguments: { action: 'edit', query: '中文', newBullet: '新规则', targetFile: 'SOUL.md' },
      agent: chiefAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(badRevise)).toContain('rejected')
    const badPropose = await executeSingleTool(h.ctx, {
      callId: ToolCallId('enum-bad-propose'),
      name: 'propose_skill',
      arguments: { title: 'Test', description: 'Desc', body: '# Body', mode: 'overwrite', scope: 'seat' },
      agent: chiefAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(badPropose)).toContain('Invalid mode')
    const badIngestSrc = join(h.deskDir, 'inbox', 'enum-test.md')
    mkdirSync(join(h.deskDir, 'inbox'), { recursive: true })
    writeFileSync(badIngestSrc, '# Enum Test\n', 'utf8')
    const badIngest = await executeSingleTool(h.ctx, {
      callId: ToolCallId('enum-bad-ingest'),
      name: 'ingest_knowledge',
      arguments: { sourcePath: 'inbox/enum-test.md', scope: 'shared', classification: 'CONFIDENTIAL' },
      agent: chiefAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(badIngest)).toContain('Invalid classification')
  }, 60_000)

  it('M2-A levers: auto B15 source freshness across read/read_document/cabinet_calc, DispatchRecord receiptSha256 binding, and glob(path+/) hint', async () => {
    const { h, roster } = await bootRealRoster()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const financeSeat = h.host.getSeatById('finance')!
    const finSid = await roster.ensureSeatSession(financeSeat.id)
    const finRes = await h.ctx.sessionController.resolveAgent(SessionId(finSid))
    if ('error' in finRes) throw new Error(finRes.error.message)
    const finAgent = finRes.agent

    const toolText = (r: Awaited<ReturnType<typeof executeSingleTool>>): string =>
      r.content.map(b => (b.type === 'text' ? b.text : '')).join('\n')

    // 1. Auto source-file freshness (B15): read_document + cabinet_calc record session fingerprints;
    //    mutating a cited source before verify_deliverable fails automatically without manual source_fingerprints.
    const srcDir = join(h.deskDir, 'sources')
    const delivDir = join(h.deskDir, 'deliverables', 'm2a-freshness')
    mkdirSync(srcDir, { recursive: true })
    mkdirSync(delivDir, { recursive: true })
    const csvPath = join(srcDir, 'q4-rev.csv')
    const calcSrcPath = join(srcDir, 'q4-cost.txt')
    writeFileSync(csvPath, 'metric,value\nrev,1000\n', 'utf8')
    writeFileSync(calcSrcPath, '400\n', 'utf8')
    const reportPath = join(delivDir, 'report.md')
    writeFileSync(
      reportPath,
      '# Q4 财务核验\n\n## 事实与依据\n- 营收 1000 元 (`sources/q4-rev.csv:L2-L2`)\n- 成本 400 元 (`sources/q4-cost.txt:L1-L1`)\n- 自引 (`deliverables/m2a-freshness/report.md:L1-L1`)\n\n## 结论\n- 毛利 600 元\n',
      'utf8',
    )

    // Read csv via read_document, read cost via real cabinet_calc `readText` helper, and read the deliverable itself.
    const rdRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-rd-csv'),
      name: 'read_document',
      arguments: { file_path: 'sources/q4-rev.csv' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(rdRes.isError).toBe(false)
    const calcRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-calc-cost'),
      name: 'cabinet_calc',
      arguments: { code: 'return Number(readText("sources/q4-cost.txt").trim())' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(calcRes.isError).toBe(false)
    expect(toolText(calcRes)).toContain('400')
    expect(h.host.getSessionFileReads(finSid)?.size ?? 0).toBe(2)

    const rdSelf = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-rd-self'),
      name: 'read_document',
      arguments: { file_path: 'deliverables/m2a-freshness/report.md' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(rdSelf.isError).toBe(false)

    // Self-edit guard: modifying a deliverable that cites itself must NOT trigger stale-source false positive.
    writeFileSync(
      reportPath,
      '# Q4 财务核验（修订）\n\n## 事实与依据\n- 营收 1000 元 (`sources/q4-rev.csv:L2-L2`)\n- 成本 400 元 (`sources/q4-cost.txt:L1-L1`)\n- 自引 (`deliverables/m2a-freshness/report.md:L1-L1`)\n\n## 结论\n- 毛利 600 元\n',
      'utf8',
    )

    // Bind an active dispatch on finance so we also test DispatchRecord.verificationReceiptSha256!
    const dispatches = Reflect.get(roster, 'dispatches') as {
      kernel: {
        readonly dispatches: ReadonlyMap<string, Record<string, unknown>>
        readonly activeDispatchBySession: ReadonlyMap<string, string>
      }
      settleSyncDispatchRecord(record: Record<string, unknown>, rawReply: string, sessionId: string): void
      getDispatches(): ReadonlyArray<Record<string, unknown>>
    }
    const dspBase = {
      dispatchId: 'dsp-m2a-receipt',
      fromSeatId: 'chief',
      fromSessionId: chiefSid,
      toSeatId: financeSeat.id,
      toDisplayName: financeSeat.displayName,
      toSessionId: finSid,
      title: 'M2-A 核验绑定',
      status: 'running',
      queuedAt: '2026-12-26T00:00:00.000Z',
      startedAt: '2026-12-26T00:00:01.000Z',
      steps: [{ label: '已派发', status: 'done', at: '2026-12-26T00:00:00.000Z' }],
    }
    dispatches.kernel = {
      ...dispatches.kernel,
      dispatches: new Map(dispatches.kernel.dispatches).set('dsp-m2a-receipt', { ...dspBase }),
      activeDispatchBySession: new Map(dispatches.kernel.activeDispatchBySession).set(finSid, 'dsp-m2a-receipt'),
    }

    // Fresh verify_deliverable succeeds AND binds 64-hex verificationReceiptSha256 onto DispatchRecord.
    const freshVerify = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-verify-fresh'),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/m2a-freshness/report.md',
        figures: [
          { label: '营收', value: 1000, script: '1000' },
          { label: '成本', value: 400, script: '400' },
          { label: '毛利', value: 600, script: '1000-400' },
        ],
      },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(freshVerify)).toContain('VERIFIED OK')
    const boundSha = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-m2a-receipt')?.verificationReceiptSha256
    expect(typeof boundSha).toBe('string')
    expect(boundSha).toMatch(/^[a-f0-9]{64}$/u)

    // Persisted dispatches.json passes strict schema load with verificationReceiptSha256 intact.
    const loadedDsp = loadDispatchRecords(h.dataDir)
    expect(loadedDsp.kind).toBe('ok')
    if (loadedDsp.kind === 'ok') {
      expect(loadedDsp.value.find(d => d.dispatchId === 'dsp-m2a-receipt')?.verificationReceiptSha256).toBe(boundSha)
    }

    // Citations-only verify_deliverable (no host arithmetic receipt) must clear stale verificationReceiptSha256.
    const citeOnlyVerify = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-verify-cite-only'),
      name: 'verify_deliverable',
      arguments: { file_path: 'deliverables/m2a-freshness/report.md' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(citeOnlyVerify)).toContain('VERIFIED OK')
    expect(dispatches.getDispatches().find(d => d.dispatchId === 'dsp-m2a-receipt')?.verificationReceiptSha256).toBeUndefined()

    // Mutate the cabinet_calc-read source (`q4-cost.txt`) WITHOUT re-reading -> auto-detects drift!
    writeFileSync(calcSrcPath, '450\n', 'utf8')
    const staleCalcVerify = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-verify-stale-calc'),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/m2a-freshness/report.md',
        figures: [{ label: '营收', value: 1000, script: '1000' }],
      },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(staleCalcVerify)).toContain('VERIFICATION FAILED')
    expect(toolText(staleCalcVerify)).toContain('stale evidence source')

    // Re-read via cabinet_calc, then verify same-session `edit` updates snapshot (multi-file read -> edit -> verify passes).
    await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-calc-cost-refresh'),
      name: 'cabinet_calc',
      arguments: { code: 'return Number(readText("sources/q4-cost.txt").trim())' },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    writeFileSync(csvPath, 'metric,value\nrev,1200\n', 'utf8')
    await h.ctx.waterfall(
      'tools/post-execute',
      makeToolExecution({
        callId: ToolCallId('m2a-self-edit-csv'),
        name: 'edit',
        arguments: { file_path: 'sources/q4-rev.csv' },
        agent: finAgent,
        signal: new AbortController().signal,
      }),
      { isError: false, value: {}, content: [{ type: 'text', text: 'edited' }] },
      async () => ({ kind: 'accept' as const }),
    )
    h.host.circuitBreaker.resetTurn(finSid)
    const reVerified = await executeSingleTool(h.ctx, {
      callId: ToolCallId('m2a-verify-refreshed'),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/m2a-freshness/report.md',
        figures: [{ label: '营收', value: 1000, script: '1000' }],
      },
      agent: finAgent,
      signal: new AbortController().signal,
    })
    expect(toolText(reVerified)).toContain('VERIFIED OK')
    const refreshedSha = dispatches.getDispatches().find(d => d.dispatchId === 'dsp-m2a-receipt')?.verificationReceiptSha256
    expect(refreshedSha).toBe(boundSha)
    dispatches.settleSyncDispatchRecord(dspBase, '核验已完成', finSid)
    expect(dispatches.getDispatches().find(d => d.dispatchId === 'dsp-m2a-receipt')?.verificationReceiptSha256).toBe(boundSha)

    // 2. Native `glob(path + '/')` empty-result recovery hint (fires on root-prefix mismatch, stays quiet on `**/` or `path: '.'` or hits)
    const chiefAgentRes = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in chiefAgentRes) throw new Error(chiefAgentRes.error.message)
    const chiefAgent = chiefAgentRes.agent
    const postDecisionEmpty = await h.ctx.waterfall(
      'tools/post-execute',
      makeToolExecution({
        callId: ToolCallId('m2a-glob-empty'),
        name: 'glob',
        arguments: { path: 'deliverables', pattern: 'm2a-freshness/*.md' },
        agent: chiefAgent,
        signal: new AbortController().signal,
      }),
      { isError: false, value: { root: 'deliverables', paths: [] }, content: [{ type: 'text', text: 'No files found' }] },
      async () => ({ kind: 'accept' as const }),
    )
    const hintText = (postDecisionEmpty.additionalContexts ?? [])
      .flatMap(m => m.content)
      .map(c => (c.type === 'text' ? c.text : ''))
      .join('\n')
    expect(hintText).toContain('glob 检索提示')

    // Valid `**/` pattern, `path: '.'`, already-prefixed pattern, or non-empty hit must NOT emit a spurious recovery hint.
    for (const [id, globArgs, paths, text] of [
      ['m2a-glob-starstar', { path: 'deliverables', pattern: '**/*.pdf' }, [], 'No files found'],
      ['m2a-glob-dot', { path: '.', pattern: 'deliverables/*.pdf' }, [], 'No files found'],
      ['m2a-glob-prefixed', { path: 'deliverables', pattern: 'deliverables/*.pdf' }, [], 'No files found'],
      ['m2a-glob-hit', { path: 'deliverables', pattern: 'm2a-freshness/*.md' }, ['deliverables/m2a-freshness/report.md'], 'deliverables/m2a-freshness/report.md'],
    ] as const) {
      h.host.circuitBreaker.resetTurn(chiefSid)
      const dec = await h.ctx.waterfall(
        'tools/post-execute',
        makeToolExecution({
          callId: ToolCallId(id),
          name: 'glob',
          arguments: globArgs,
          agent: chiefAgent,
          signal: new AbortController().signal,
        }),
        { isError: false, value: { root: globArgs.path, paths: [...paths] }, content: [{ type: 'text', text }] },
        async () => ({ kind: 'accept' as const }),
      )
      expect(dec.additionalContexts ?? [], id).toHaveLength(0)
    }

    // Native `read` records session read fingerprint via tools/post-execute.
    await h.ctx.waterfall(
      'tools/post-execute',
      makeToolExecution({
        callId: ToolCallId('m2a-native-read'),
        name: 'read',
        arguments: { file_path: 'sources/q4-rev.csv' },
        agent: chiefAgent,
        signal: new AbortController().signal,
      }),
      { isError: false, value: {}, content: [{ type: 'text', text: 'metric,value\nrev,1200\n' }] },
      async () => ({ kind: 'accept' as const }),
    )
    expect(h.host.getSessionFileReads(chiefSid)?.size ?? 0).toBe(1)

    // 3. agent/disposed clears session read fingerprint cache
    expect(h.host.getSessionFileReads(finSid)?.size ?? 0).toBeGreaterThan(0)
    h.ctx.emit('agent/disposed', { agent: finAgent })
    expect(h.host.getSessionFileReads(finSid)).toBeUndefined()
  }, 60_000)
})
