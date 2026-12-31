/**
 * Round-4 R8 (BUG-834..845) — host coordinator regressions for routine scheduling,
 * schedule-trigger attribution, turn/end verdicts, corrupt ledger safety, timeZone matching,
 * stale-running recovery and ghost-seat containment. One `it()` per bug.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Session } from '@deepseek-ai/dsh-session'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ScheduleId, renderRecurringReminderBatchFraming, renderReminderFraming } from '@deepseek-ai/dsh-schedule'
import { emitSyntheticSessionEvent } from './helpers/execute-tool.ts'
import { saveRoutines } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { formatCabinetDiagnostics } from '../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

function emitWithSeq(
  ctx: RealCabinetHarness['ctx'],
  session: Session,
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

async function routineRows(h: RealCabinetHarness, title: string) {
  const page = await h.ctx.schedule.list({ limit: 500 })
  return page.items.filter(row => row.title === `[Routine] ${title}`)
}

describe('Round-4 R8: routine coordinator', () => {
  it('same-title routines keep their own native schedules across repeated syncs', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const schedule = { kind: 'daily' as const, time: '09:00' }

    await h.roster!.createRoutine({
      id: 'rtn-same-a', title: '同名晨报', prompt: 'A 的晨报', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule, seatId: primary.id, enabled: true,
    })
    await h.roster!.createRoutine({
      id: 'rtn-same-b', title: '同名晨报', prompt: 'B 的晨报', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule, seatId: primary.id, enabled: true,
    })

    expect(await routineRows(h, '同名晨报')).toHaveLength(2)
    await h.roster!.syncRoutineSchedules()
    await h.roster!.syncRoutineSchedules()
    await h.roster!.syncRoutineSchedules()

    const rows = await routineRows(h, '同名晨报')
    expect(rows).toHaveLength(2)
    for (const routine of h.roster!.getRoutines().filter(r => r.id === 'rtn-same-a' || r.id === 'rtn-same-b')) {
      expect(routine.scheduleId).toBeTruthy()
      expect(rows.some(row => String(row.id) === routine.scheduleId)).toBe(true)
    }
    // The two same-title routines must still own two distinct native schedules.
    expect(new Set(rows.map(row => String(row.id))).size).toBe(2)

    // A disabled same-title sibling must not delete the enabled routines' schedules.
    await h.roster!.createRoutine({
      id: 'rtn-same-c', title: '同名晨报', prompt: 'C 的晨报', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule, seatId: primary.id, enabled: false,
    })
    await h.roster!.syncRoutineSchedules()
    expect(await routineRows(h, '同名晨报')).toHaveLength(2)

    // Legacy adoption: a unique-title routine with no scheduleId still claims its existing row once.
    const legacy = await h.roster!.createRoutine({
      id: 'rtn-legacy', title: '唯一遗留晨报', prompt: '遗留晨报内容', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule, seatId: primary.id, enabled: true,
    })
    const legacyId = legacy.scheduleId
    expect(legacyId).toBeTruthy()
    saveRoutines(h.dataDir, h.roster!.getRoutines().map((r) => {
      if (r.id !== 'rtn-legacy') return r
      const { scheduleId: _drop, ...rest } = r
      return rest
    }))
    await h.roster!.syncRoutineSchedules()
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-legacy')?.scheduleId).toBe(legacyId)
    expect(await routineRows(h, '唯一遗留晨报')).toHaveLength(1)

    // Cross-seat same-title routines must also keep two distinct native schedules.
    const otherSeat = h.host.getManifest().seats.find(s => s.id !== primary.id && s.disabled !== true)!
    await h.roster!.createRoutine({
      id: 'rtn-cross-seat-a', title: '跨席同名', prompt: '跨席 A', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule, seatId: primary.id, enabled: true,
    })
    await h.roster!.createRoutine({
      id: 'rtn-cross-seat-b', title: '跨席同名', prompt: '跨席 B', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule, seatId: otherSeat.id, enabled: true,
    })
    await h.roster!.syncRoutineSchedules()
    await h.roster!.syncRoutineSchedules()
    const crossRows = await routineRows(h, '跨席同名')
    expect(crossRows).toHaveLength(2)
    for (const routine of h.roster!.getRoutines().filter(r => r.id.startsWith('rtn-cross-seat-'))) {
      expect(crossRows.some(row => String(row.id) === routine.scheduleId)).toBe(true)
    }
  }, 30_000)

  it('schedule delivery stamps lastRunAt/lastStatus/lastTrigger/lastSummary and turn/end settles', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const primarySid = primary.currentSessionId!
    const agent = h.ctx.agents.get(SessionId(primarySid))!
    const routine = await h.roster!.createRoutine({
      id: 'rtn-sched-state', title: '定时状态探针', prompt: '执行定时任务。', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00' }, seatId: primary.id, enabled: true,
    })
    expect(routine.scheduleId).toBeTruthy()

    const reminder = renderReminderFraming({
      id: ScheduleId(routine.scheduleId!),
      prompt: routine.prompt,
      scheduledAt: new Date().toISOString(),
    })
    emitWithSeq(h.ctx, agent.session, 'user/message', {
      content: [{ type: 'text', text: reminder }],
      source: { kind: 'schedule' },
    })
    const afterDelivery = h.roster!.getRoutines().find(r => r.id === routine.id)!
    expect(afterDelivery.lastRunAt).toBeTruthy()
    expect(afterDelivery.lastStatus).toBe('running')
    expect(afterDelivery.lastTrigger?.kind).toBe('schedule')
    expect(afterDelivery.lastTrigger?.reason).toContain('定时命中')
    expect(afterDelivery.lastSummary).toContain('执行中')

    emitWithSeq(h.ctx, agent.session, 'turn/end', { reason: { kind: 'completed' } })
    const afterEnd = h.roster!.getRoutines().find(r => r.id === routine.id)!
    expect(afterEnd.lastStatus).toBe('ok')
    expect(afterEnd.lastSummary).toContain('已完成')

    // Batch framing: one reminder message carrying two routines must stamp both.
    const second = await h.roster!.createRoutine({
      id: 'rtn-sched-state-2', title: '定时状态探针二', prompt: '执行第二条定时任务。', trigger: 'schedule',
      triggerLabel: '每天 10:00', schedule: { kind: 'daily', time: '10:00' }, seatId: primary.id, enabled: true,
    })
    const batch = renderRecurringReminderBatchFraming([
      { record: { id: ScheduleId(routine.scheduleId!), prompt: routine.prompt }, occurrenceAt: new Date().toISOString() },
      { record: { id: ScheduleId(second.scheduleId!), prompt: second.prompt }, occurrenceAt: new Date().toISOString() },
    ])
    emitWithSeq(h.ctx, agent.session, 'user/message', {
      content: [{ type: 'text', text: batch }],
      source: { kind: 'schedule' },
    })
    for (const id of [routine.id, second.id]) {
      expect(h.roster!.getRoutines().find(r => r.id === id)?.lastStatus).toBe('running')
    }
    emitWithSeq(h.ctx, agent.session, 'turn/end', { reason: { kind: 'completed' } })
    for (const id of [routine.id, second.id]) {
      expect(h.roster!.getRoutines().find(r => r.id === id)?.lastStatus).toBe('ok')
    }

    // A schedule *change* notice (not a delivery) must not stamp a routine run.
    await h.roster!.createRoutine({
      id: 'rtn-sched-state-3', title: '定时状态探针三', prompt: '第三条。', trigger: 'schedule',
      triggerLabel: '每天 11:00', schedule: { kind: 'daily', time: '11:00' }, seatId: primary.id, enabled: true,
    })
    const thirdBefore = h.roster!.getRoutines().find(r => r.id === 'rtn-sched-state-3')!
    emitWithSeq(h.ctx, agent.session, 'user/message', {
      content: [{ type: 'text', text: '[SCHEDULE CHANGE]\nchange: update\nschedule_id_json: "sched-x"' }],
      source: { kind: 'schedule' },
    })
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-sched-state-3')?.lastRunAt).toBe(thirdBefore.lastRunAt)
  }, 30_000)

  it('routine turn/end treats every non-completed reason as an error', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    saveRoutines(h.dataDir, [{
      id: 'rtn-end-reason', title: '结束原因例程', prompt: '执行', trigger: 'manual',
      triggerLabel: '手动', seatId: primary.id, enabled: true,
    }])

    const runAndEnd = async (reason: string | undefined): Promise<{ status?: string | undefined; summary?: string | undefined }> => {
      await h.roster!.runRoutineNow('rtn-end-reason')
      const routineSid = await h.roster!.ensureRoutineSession(primary.id)
      const agent = h.ctx.agents.get(SessionId(routineSid))!
      emitWithSeq(h.ctx, agent.session, 'user/message', {
        content: [{ type: 'text', text: '[Routine: 结束原因例程]\n执行' }],
        source: { kind: 'user' },
      })
      emitWithSeq(h.ctx, agent.session, 'turn/end', {
        ...(reason === undefined ? {} : { reason: { kind: reason } }),
      })
      const routine = h.roster!.getRoutines().find(r => r.id === 'rtn-end-reason')!
      return { status: routine.lastStatus, summary: routine.lastSummary }
    }

    const completed = await runAndEnd('completed')
    expect(completed.status).toBe('ok')
    expect(completed.summary).toContain('已完成')

    for (const reason of ['blocked', 'max-tokens', 'interrupted', 'forked', 'error', 'aborted']) {
      const outcome = await runAndEnd(reason)
      expect(outcome.status, `endReason=${reason}`).toBe('error')
      expect(outcome.summary, `endReason=${reason}`).toContain(`执行异常：${reason}`)
    }

    const missing = await runAndEnd(undefined)
    expect(missing.status).toBe('ok')
  }, 60_000)

  it('routine runs use a dedicated routine session and leave the seat 1v1 blank', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const seatSid = primary.currentSessionId!
    saveRoutines(h.dataDir, [{
      id: 'rtn-isolated-1v1', title: '隔离例程', prompt: '执行隔离验证', trigger: 'manual',
      triggerLabel: '手动', seatId: primary.id, enabled: true,
    }])

    const ran = await h.roster!.runRoutineNow('rtn-isolated-1v1')
    expect(h.roster!.isSeatBusy(primary.id).busy).toBe(true)
    expect(ran.sessionId).toBeTruthy()
    expect(ran.sessionId).not.toBe(seatSid)
    expect(ran.sessionId).toBe(await h.roster!.ensureRoutineSession(primary.id))
    expect(await h.roster!.ensureRoutineSession(primary.id)).toBe(ran.sessionId)

    const listed = await h.ctx.sessionController.list({}, new AbortController().signal)
    const seatItem = listed.items.find(item => String(item.sessionId) === seatSid)
    expect(seatItem?.blank).toBe(true)
    const routineItem = listed.items.find(item => String(item.sessionId) === ran.sessionId)
    expect(routineItem?.blank).toBe(false)

    // A new sync still leaves the seat's 1v1 untouched and reuses the routine session.
    await h.roster!.syncRoutineSchedules()
    expect(h.host.getSeatById(primary.id)?.currentSessionId).toBe(seatSid)
    expect(await h.roster!.ensureRoutineSession(primary.id)).toBe(ran.sessionId)
  }, 30_000)

  it('routine sessions bind to their seat identity and desk relocation retires them', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const research = h.host.getManifest().seats.find(s => s.id === 'research')!
    const oldSid = await h.roster!.ensureRoutineSession(research.id)
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(oldSid))
    if ('error' in resolved) throw new Error('routine session agent missing')
    expect(h.host.classifySessionRole(resolved.agent)).toBe('bound-seat')
    expect(h.host.resolveEffectiveSeat(resolved.agent).id).toBe(research.id)

    const newDesk = join(h.tempRoot, 'desk-routine-relocated')
    mkdirSync(newDesk, { recursive: true })
    await h.roster!.relocateDeskDir(newDesk)
    const newSid = await h.roster!.ensureRoutineSession(research.id)
    expect(newSid).not.toBe(oldSid)
    expect(h.ctx.workspaceRegistry.archivedSessionIds.map(String)).toContain(oldSid)
    expect(h.host.getSeatById(research.id)?.currentSessionId).not.toBe(oldSid)
  }, 60_000)

  it('corrupt routines.json never prunes native routine schedules', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const routine = await h.roster!.createRoutine({
      id: 'rtn-corrupt-keep', title: '损坏保留例程', prompt: '保留我', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00' }, seatId: primary.id, enabled: true,
    })
    const scheduleId = routine.scheduleId!
    expect(scheduleId).toBeTruthy()

    const path = join(h.dataDir, 'shared', 'routines.json')
    const good = readFileSync(path, 'utf8')
    for (const corrupt of ['{ broken json', '{"not":"an array"}']) {
      writeFileSync(path, corrupt, 'utf8')
      expect(h.roster!.getRoutines()).toEqual([])
      await h.roster!.syncRoutineSchedules()
      const page = await h.ctx.schedule.list({ limit: 500 })
      expect(page.items.some(row => String(row.id) === scheduleId), `corrupt=${corrupt}`).toBe(true)
      const diag = formatCabinetDiagnostics(h.ctx, h.host, undefined, 'status')
      expect(diag.text).toContain('routines')
      expect(diag.text).toContain('CORRUPT')
    }

    writeFileSync(path, good, 'utf8')
    await h.roster!.syncRoutineSchedules()
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-corrupt-keep')?.scheduleId).toBe(scheduleId)
  }, 30_000)

  it('schedule timeZone changes rebuild the native schedule for daily/weekly/cron', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const common = { trigger: 'schedule' as const, seatId: primary.id, enabled: true }
    await h.roster!.createRoutine({
      ...common, id: 'rtn-tz-daily', title: '时区日例程', prompt: '日任务',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00', timeZone: 'Asia/Shanghai' },
    })
    await h.roster!.createRoutine({
      ...common, id: 'rtn-tz-weekly', title: '时区周例程', prompt: '周任务',
      triggerLabel: '每周一 09:00', schedule: { kind: 'weekly', time: '09:00', weekdays: [1], timeZone: 'Asia/Shanghai' },
    })
    await h.roster!.createRoutine({
      ...common, id: 'rtn-tz-cron', title: '时区 Cron 例程', prompt: 'Cron 任务',
      triggerLabel: '每周一 09:00', schedule: { kind: 'cron', expression: '0 9 * * 1', timeZone: 'Asia/Shanghai' },
    })

    const before = h.roster!.getRoutines()
    const tzIds = ['rtn-tz-daily', 'rtn-tz-weekly', 'rtn-tz-cron']
    const beforeIds = new Map(before.filter(r => tzIds.includes(r.id)).map(r => [r.id, r.scheduleId]))
    const page0 = await h.ctx.schedule.list({ limit: 500 })
    for (const id of beforeIds.values()) {
      const row = page0.items.find(item => String(item.id) === id) as { timeZone?: string } | undefined
      expect(row?.timeZone).toBe('Asia/Shanghai')
    }

    saveRoutines(h.dataDir, before.map(r => (
      r.schedule === undefined ? r : { ...r, schedule: { ...r.schedule, timeZone: 'America/New_York' } }
    )))
    await h.roster!.syncRoutineSchedules()
    const after = h.roster!.getRoutines()
    const page1 = await h.ctx.schedule.list({ limit: 500 })
    for (const id of tzIds) {
      const routine = after.find(r => r.id === id)!
      expect(routine.scheduleId, id).toBeTruthy()
      expect(routine.scheduleId, id).not.toBe(beforeIds.get(id))
      const row = page1.items.find(item => String(item.id) === routine.scheduleId) as { timeZone?: string } | undefined
      expect(row?.timeZone, id).toBe('America/New_York')
    }

    // Equivalent IANA alias must not rebuild on every sync (US/Eastern resolves to America/New_York).
    const aliasIds = new Map(after.filter(r => tzIds.includes(r.id)).map(r => [r.id, r.scheduleId]))
    saveRoutines(h.dataDir, after.map(r => (
      r.schedule === undefined ? r : { ...r, schedule: { ...r.schedule, timeZone: 'US/Eastern' } }
    )))
    await h.roster!.syncRoutineSchedules()
    for (const id of tzIds) {
      expect(h.roster!.getRoutines().find(r => r.id === id)?.scheduleId, id).toBe(aliasIds.get(id))
    }
  }, 30_000)

  it('stale running routine converges on sync while an in-process run stays running', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    saveRoutines(h.dataDir, [{
      id: 'rtn-stale-running', title: '中断的例程', prompt: '执行', trigger: 'manual', triggerLabel: '手动',
      enabled: true, lastStatus: 'running', lastSummary: '手动试跑 · 已派发至 主理人（执行中）',
      lastRunAt: '2026-12-21T01:00:00.000Z',
    }])
    await h.roster!.syncRoutineSchedules()
    const recovered = h.roster!.getRoutines().find(r => r.id === 'rtn-stale-running')!
    expect(recovered.lastStatus).toBe('error')
    expect(recovered.lastSummary).toContain('服务重启中断')

    // A run started in this process (pending/current) must NOT be treated as stale by a sync.
    await h.roster!.runRoutineNow('rtn-stale-running')
    await h.roster!.syncRoutineSchedules()
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-stale-running')?.lastStatus).toBe('running')
  }, 30_000)

  it('ghost seatId never falls back to primary (run + sync)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    saveRoutines(h.dataDir, [{
      id: 'rtn-ghost-run', title: '幽灵席位例程', prompt: '执行', trigger: 'manual', triggerLabel: '手动',
      enabled: true, seatId: 'ghost-seat',
    }])
    await expect(h.roster!.runRoutineNow('rtn-ghost-run')).rejects.toThrow(/ghost-seat/)

    saveRoutines(h.dataDir, [{
      id: 'rtn-ghost-sched', title: '幽灵定时例程', prompt: '执行', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00' }, enabled: true, seatId: 'ghost-seat',
    }])
    const errors = await h.roster!.syncRoutineSchedules()
    expect(errors.has('rtn-ghost-sched')).toBe(true)
    const ghostRows = (await h.ctx.schedule.list({ limit: 500 })).items
      .filter(row => row.title === '[Routine] 幽灵定时例程')
    expect(ghostRows).toHaveLength(0)

    // Positive control: omitting seatId still targets the primary seat.
    saveRoutines(h.dataDir, [{
      id: 'rtn-default-seat', title: '无席位例程', prompt: '执行', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00' }, enabled: true,
    }])
    await h.roster!.syncRoutineSchedules()
    const defaultRows = (await h.ctx.schedule.list({ limit: 500 })).items
      .filter(row => row.title === '[Routine] 无席位例程')
    expect(defaultRows).toHaveLength(1)
    const routineSid = await h.roster!.ensureRoutineSession(primary.id)
    expect((defaultRows[0]?.target as { sessionId?: string } | undefined)?.sessionId).toBe(routineSid)
    expect(routineSid).not.toBe(primary.currentSessionId)
  }, 30_000)

  it('syncRoutineSchedules creates replacement before deleting old schedule and never double-deletes', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const created = await h.roster!.createRoutine({
      id: 'rtn-994', title: '原子替换例程', prompt: '旧提示词', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00' }, seatId: primary.id, enabled: true,
    })
    const oldId = created.scheduleId!
    expect(oldId).toBeTruthy()

    // Change prompt so routineScheduleMatchesSpec returns false and triggers replacement.
    saveRoutines(h.dataDir, h.roster!.getRoutines().map(r => (
      r.id === 'rtn-994' ? { ...r, prompt: '新提示词' } : r
    )))

    const ops: string[] = []
    const origCreate = h.ctx.schedule.create.bind(h.ctx.schedule)
    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    h.ctx.schedule.create = (async () => {
      ops.push('create:fail')
      throw new Error('schedule backend temporarily unavailable')
    })
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if ((req as { action?: string }).action === 'delete') {
        ops.push(`delete:${String((req as { id?: unknown }).id)}`)
      }
      return origEdit(req)
    })

    const errors = await h.roster!.syncRoutineSchedules()
    expect(errors.get('rtn-994')).toContain('schedule backend temporarily unavailable')
    // Old schedule must stay alive and undeleted, with no dangling scheduleId.
    expect(ops).toEqual(['create:fail'])
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-994')?.scheduleId).toBe(oldId)
    expect((await routineRows(h, '原子替换例程')).map(row => String(row.id))).toEqual([oldId])

    // Once create succeeds, replacement must be created BEFORE deleting old schedule (exactly once).
    ops.length = 0
    h.ctx.schedule.create = (async (req: Parameters<typeof origCreate>[0]) => {
      ops.push('create:ok')
      return origCreate(req)
    })
    const errorsAfter = await h.roster!.syncRoutineSchedules()
    expect(errorsAfter.size).toBe(0)
    const newId = h.roster!.getRoutines().find(r => r.id === 'rtn-994')?.scheduleId
    expect(newId).toBeTruthy()
    expect(newId).not.toBe(oldId)
    expect(ops).toEqual(['create:ok', `delete:${oldId}`])
    expect((await routineRows(h, '原子替换例程')).map(row => String(row.id))).toEqual([newId])

    // When create succeeds and delete of the replaced row fails, orphan pruning retries deletion.
    // If delete fails transiently on the first attempt, the orphan pass deletes it (no duplicate left, no stale error).
    saveRoutines(h.dataDir, h.roster!.getRoutines().map(r => (
      r.id === 'rtn-994' ? { ...r, prompt: '第三次提示词' } : r
    )))
    let failFirstDelete = true
    const retryOps: string[] = []
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if ((req as { action?: string }).action === 'delete') {
        const id = String((req as { id?: unknown }).id)
        if (failFirstDelete) {
          failFirstDelete = false
          retryOps.push(`delete-fail:${id}`)
          throw new Error('transient delete error')
        }
        retryOps.push(`delete-ok:${id}`)
      }
      return origEdit(req)
    })
    const errorsTransient = await h.roster!.syncRoutineSchedules()
    expect(errorsTransient.size).toBe(0)
    const thirdId = h.roster!.getRoutines().find(r => r.id === 'rtn-994')?.scheduleId
    expect(thirdId).toBeTruthy()
    expect(thirdId).not.toBe(newId)
    expect(retryOps).toEqual([`delete-fail:${newId}`, `delete-ok:${newId}`])
    expect((await routineRows(h, '原子替换例程')).map(row => String(row.id))).toEqual([thirdId])

    // When delete fails persistently (both immediate and orphan retry), syncErrors surfaces it.
    saveRoutines(h.dataDir, h.roster!.getRoutines().map(r => (
      r.id === 'rtn-994' ? { ...r, prompt: '第四次提示词' } : r
    )))
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if ((req as { action?: string }).action === 'delete') {
        throw new Error('persistent delete error')
      }
      return origEdit(req)
    })
    const errorsPersistent = await h.roster!.syncRoutineSchedules()
    expect(errorsPersistent.get('rtn-994')).toContain(`Failed to delete replaced schedule ${thirdId}`)
    h.ctx.schedule.edit = origEdit
  }, 30_000)

  it('updateRoutine preserves runtime state, syncs schedule changes, and rolls back on sync failure (U-05)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    saveRoutines(h.dataDir, [{
      id: 'rtn-edit-u05',
      title: '可编辑例行',
      prompt: '原指令',
      trigger: 'manual',
      triggerLabel: '手动触发',
      seatId: primary.id,
      enabled: true,
      lastRunAt: '2026-12-01T09:00:00.000Z',
      lastStatus: 'ok',
      lastSummary: '历史成功',
    }])

    const updated = await h.roster!.updateRoutine('rtn-edit-u05', {
      title: '已编辑定时例行',
      prompt: '新指令',
      trigger: 'schedule',
      schedule: { kind: 'daily', time: '09:30' },
      enabled: true,
    })
    expect(updated.title).toBe('已编辑定时例行')
    expect(updated.triggerLabel).toBe('每天 09:30')
    expect(updated.lastStatus).toBe('ok')
    expect(updated.lastSummary).toBe('历史成功')
    expect(updated.scheduleId).toBeTruthy()

    // Clear seatId back to primary via explicit empty string, and reject malformed schedule even on manual trigger.
    const reassigned = await h.roster!.updateRoutine('rtn-edit-u05', { seatId: 'finance' })
    expect(reassigned.seatId).toBe('finance')
    const backToPrimary = await h.roster!.updateRoutine('rtn-edit-u05', { seatId: '' })
    expect(backToPrimary.seatId).toBeUndefined()
    const origScheduleId = backToPrimary.scheduleId
    await expect(h.roster!.updateRoutine('rtn-edit-u05', {
      trigger: 'manual',
      schedule: { kind: 'cron', expression: 'not-a-cron' },
    })).rejects.toThrow(/cron|Invalid/iu)

    // Rollback on create failure leaves routines.json AND native ScheduleService with zero dual-active/orphan rows.
    const origCreate = h.ctx.schedule.create.bind(h.ctx.schedule)
    h.ctx.schedule.create = async () => { throw new Error('boom create') }
    await expect(h.roster!.updateRoutine('rtn-edit-u05', {
      title: '应回滚',
      prompt: '坏指令',
      trigger: 'schedule',
      schedule: { kind: 'daily', time: '10:30' },
      enabled: true,
    })).rejects.toThrow(/boom create/u)
    h.ctx.schedule.create = origCreate
    const afterRollback = h.roster!.getRoutines().find(r => r.id === 'rtn-edit-u05')!
    expect(afterRollback.title).toBe('已编辑定时例行')
    expect(afterRollback.prompt).toBe('新指令')
    expect(afterRollback.triggerLabel).toBe('每天 09:30')
    const rowsAfterRollback = (await h.ctx.schedule.list({ limit: 500 })).items.filter(r => r.title.includes('已编辑定时例行') || r.title.includes('应回滚'))
    expect(rowsAfterRollback).toHaveLength(1)
    expect(String(rowsAfterRollback[0]?.id)).toBe(origScheduleId)

    // Concurrent updateRoutine vs toggleRoutine must serialize without lost-update.
    await Promise.all([
      h.roster!.toggleRoutine('rtn-edit-u05', false),
      h.roster!.updateRoutine('rtn-edit-u05', { title: '并发改名' }),
    ])
    const afterRace = h.roster!.getRoutines().find(r => r.id === 'rtn-edit-u05')!
    expect(afterRace.title).toBe('并发改名')
    expect(afterRace.enabled).toBe(false)
  }, 30_000)
})
