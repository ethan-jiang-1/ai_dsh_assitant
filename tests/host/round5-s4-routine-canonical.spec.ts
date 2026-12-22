/**
 * Round-5 S4 host-level routine schedule canonicalization (BUG-858 cron, BUG-859 fractional time,
 * BUG-861 invalid timezone must not persist a routine).
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { SeatSpec } from 'cabinet-core'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
})

async function boot(): Promise<{ h: RealCabinetHarness; seatId: string }> {
  const h = await createRealCabinetHarness({ reconcileRoster: true })
  harnesses.push(h)
  const primary: SeatSpec | undefined = h.host.getManifest().seats.find(s => s.primary === true)
  if (primary === undefined) throw new Error('no primary seat')
  return { h, seatId: primary.id }
}

describe('Round-5 S4 BUG-858 cron canonicalization', () => {
  it('BUG-858 值域: canonical cron 表达式稳定匹配', async () => {
    const { h, seatId } = await boot()
    const created = await h.roster!.createRoutine({
      id: 'rtn-cron-858', title: 'Cron canonical 858', prompt: 'Ping', trigger: 'schedule', triggerLabel: 'cron',
      schedule: { kind: 'cron', expression: '0 9 * * 1,3,5', timeZone: 'UTC' }, seatId, enabled: true,
    })
    const first = created.scheduleId
    expect(first).toBeTruthy()
    await h.roster!.syncRoutineSchedules()
    const after = h.roster!.getRoutines().find(r => r.id === 'rtn-cron-858')
    expect(after?.scheduleId).toBe(first)
  })

  it('BUG-858 表示: 声明写法被规范化为 DSH canonical', async () => {
    const { h, seatId } = await boot()
    const created = await h.roster!.createRoutine({
      id: 'rtn-cron-858-repr', title: 'Cron canonical 858 repr', prompt: 'Ping', trigger: 'schedule', triggerLabel: 'cron',
      schedule: { kind: 'cron', expression: '0 9 * * 1,3,5', timeZone: 'UTC' }, seatId, enabled: true,
    })
    expect(created.schedule?.expression).toBe('0 9 * * 1-5/2')
  })

  it('BUG-858 时序: 连续 sync scheduleId 不变', async () => {
    const { h, seatId } = await boot()
    const created = await h.roster!.createRoutine({
      id: 'rtn-cron-858-time', title: 'Cron canonical 858 time', prompt: 'Ping', trigger: 'schedule', triggerLabel: 'cron',
      schedule: { kind: 'cron', expression: '0 09 * * *', timeZone: 'UTC' }, seatId, enabled: true,
    })
    const first = created.scheduleId
    await h.roster!.syncRoutineSchedules()
    await h.roster!.syncRoutineSchedules()
    const after = h.roster!.getRoutines().find(r => r.id === 'rtn-cron-858-time')
    expect(after?.scheduleId).toBe(first)
  })
})

describe('Round-5 S4 BUG-859 fractional-second time', () => {
  it('BUG-859 时序: 小数秒 routine sync 不删建', async () => {
    const { h, seatId } = await boot()
    const created = await h.roster!.createRoutine({
      id: 'rtn-time-859', title: 'Fractional time 859', prompt: 'Ping', trigger: 'schedule', triggerLabel: 'daily',
      schedule: { kind: 'daily', time: '09:00:00.5', timeZone: 'UTC' }, seatId, enabled: true,
    })
    const first = created.scheduleId
    expect(first).toBeTruthy()
    await h.roster!.syncRoutineSchedules()
    await h.roster!.syncRoutineSchedules()
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-time-859')?.scheduleId).toBe(first)
  })
})

describe('Round-5 S4 BUG-861 invalid timezone does not persist', () => {
  it('BUG-861 时序: 无效时区 create 不落盘', async () => {
    const { h, seatId } = await boot()
    let err: unknown
    try {
      await h.roster!.createRoutine({
        id: 'rtn-tz-861', title: 'Bad timezone 861', prompt: 'Ping', trigger: 'schedule', triggerLabel: 'daily',
        schedule: { kind: 'daily', time: '09:00', timeZone: 'EST' }, seatId, enabled: true,
      })
    } catch (caught) {
      err = caught
    }
    expect((err as { status?: number } | undefined)?.status).toBe(400)
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-tz-861')).toBeUndefined()
  })

  it('BUG-861 值域: 数值越界 cron 也在 create 期 400（不再保存后 422）', async () => {
    const { h, seatId } = await boot()
    let err: unknown
    try {
      await h.roster!.createRoutine({
        id: 'rtn-cron-861', title: 'Bad cron 861', prompt: 'Ping', trigger: 'schedule', triggerLabel: 'cron',
        schedule: { kind: 'cron', expression: '0 99 * * *', timeZone: 'UTC' }, seatId, enabled: true,
      })
    } catch (caught) {
      err = caught
    }
    expect((err as { status?: number } | undefined)?.status).toBe(400)
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-cron-861')).toBeUndefined()
  })
})
