/**
 * Round-5 S4 routine time semantics (BUG-859 fractional seconds, BUG-861 timezone/cron validation).
 */
import { describe, expect, it } from 'vitest'
import { parseRoutineSpec, routineScheduleMatchesSpec, type RoutineSpec } from 'cabinet-core'

function daily(time: string): RoutineSpec {
  return {
    id: 'r-daily', title: 'Daily', trigger: 'schedule', triggerLabel: 'Daily', prompt: 'Ping', enabled: true,
    schedule: { kind: 'daily', time, timeZone: 'UTC' },
  }
}

describe('Round-5 S4 BUG-859 fractional-second clock times', () => {
  it('BUG-859 值域: 小数秒补零同判', () => {
    for (const time of ['09:00:00.5', '09:00:00.50', '09:00:00.500']) {
      expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '09:00:00.500', timeZone: 'UTC' }, daily(time)), time).toBe(true)
    }
  })

  it('BUG-859 表示: 时钟时间各写法同判', () => {
    for (const time of ['09:00', '09:00:00', '09:00:00.000']) {
      expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '09:00:00.000', timeZone: 'UTC' }, daily(time)), time).toBe(true)
    }
    expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '09:00:00.500', timeZone: 'UTC' }, daily('09:00:00.5'))).toBe(true)
    expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '09:00:00.500', timeZone: 'UTC' }, daily('09:00:00.501'))).toBe(false)
  })
})

describe('Round-5 S4 BUG-861 routine validation parity', () => {
  function scheduleRoutine(schedule: unknown) {
    return parseRoutineSpec({ id: 'r-x', title: 'X', prompt: 'Ping', trigger: 'schedule', schedule })
  }

  it('BUG-861 值域: DSH 会拒的时区/cron 在 parse 期被丢弃 schedule', () => {
    for (const timeZone of ['EST', 'CET', 'GMT', '+08:00']) {
      const parsed = scheduleRoutine({ kind: 'daily', time: '09:00', timeZone })
      expect(parsed, timeZone).toBeDefined()
      expect(parsed?.schedule, timeZone).toBeUndefined()
    }
    const badCron = scheduleRoutine({ kind: 'cron', expression: '0 9 * * mon-fri', timeZone: 'UTC' })
    expect(badCron).toBeDefined()
    expect(badCron?.schedule).toBeUndefined()
  })

  it('BUG-861 表示: 合法时区与 cron 仍接受', () => {
    for (const timeZone of ['UTC', 'Asia/Shanghai', 'Etc/UTC']) {
      expect(scheduleRoutine({ kind: 'daily', time: '09:00', timeZone })?.schedule, timeZone).toBeDefined()
    }
    expect(scheduleRoutine({ kind: 'cron', expression: '0 9 * * 1-5', timeZone: 'UTC' })?.schedule).toBeDefined()
    expect(scheduleRoutine({ kind: 'cron', expression: '*/15 * * * *', timeZone: 'UTC' })?.schedule).toBeDefined()
  })
})
