/**
 * Domain invariants for RoutineCoordinator ↔ native ScheduleService reconciliation.
 *
 * - a failed native delete blocks a disable (rolls back enabled + scheduleId) instead of lying (BUG-1032);
 * - a failed delete during spec replacement never leaves two active routine schedules (BUG-1044).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { saveRoutines } from 'cabinet-core'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

async function routineRows(h: RealCabinetHarness, title: string) {
  const page = await h.ctx.schedule.list({ limit: 500 })
  return page.items.filter(row => row.title === `[Routine] ${title}`)
}

describe('routine schedule reconciliation invariants', () => {
  it('rolls back a disable when the native schedule delete fails, then succeeds on retry', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const created = await h.roster!.createRoutine({
      id: 'rtn-disable-fail',
      title: '停用失败例程',
      prompt: '执行',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      seatId: primary.id,
      enabled: true,
    })
    const scheduleId = created.scheduleId
    expect(scheduleId).toBeTruthy()

    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    let deleteAttempts = 0
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if ((req as { action?: string }).action === 'delete') {
        deleteAttempts += 1
        throw new Error('injected delete failure')
      }
      return origEdit(req)
    })

    await expect(h.roster!.toggleRoutine('rtn-disable-fail', false)).rejects.toBeInstanceOf(CabinetDomainError)
    expect(deleteAttempts).toBeGreaterThan(0)

    const afterFailedDisable = h.roster!.getRoutines().find(r => r.id === 'rtn-disable-fail')!
    expect(afterFailedDisable.enabled).toBe(true)
    expect(afterFailedDisable.scheduleId).toBe(scheduleId)
    const liveRows = await routineRows(h, '停用失败例程')
    expect(liveRows.map(row => String(row.id))).toEqual([scheduleId])
    expect(liveRows[0]?.status).toBe('active')

    // Once the backend recovers, disabling removes the live schedule and drops scheduleId.
    h.ctx.schedule.edit = origEdit
    const disabled = await h.roster!.toggleRoutine('rtn-disable-fail', false)
    expect(disabled?.enabled).toBe(false)
    expect(disabled?.scheduleId).toBeUndefined()
    expect(await routineRows(h, '停用失败例程')).toHaveLength(0)
  }, 30_000)

  it('keeps the old scheduleId and pauses the replacement when pause, delete, and rollback delete all fail', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const created = await h.roster!.createRoutine({
      id: 'rtn-replace-pause-fail',
      title: '更替暂停失败例程',
      prompt: '旧提示词',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      seatId: primary.id,
      enabled: true,
    })
    const oldId = created.scheduleId!
    expect(oldId).toBeTruthy()

    saveRoutines(h.dataDir, h.roster!.getRoutines().map(r => (
      r.id === 'rtn-replace-pause-fail'
        ? { ...r, prompt: '新提示词', schedule: { kind: 'daily' as const, time: '10:00' } }
        : r
    )))

    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      const action = (req as { action?: string }).action
      if (action === 'delete') throw new Error('injected delete failure')
      // The old row cannot be paused; the replacement row still can.
      if (action === 'update' && String((req as { id?: unknown }).id) === oldId) {
        throw new Error('injected pause failure')
      }
      return origEdit(req)
    })

    const errors = await h.roster!.syncRoutineSchedules()
    expect(errors.has('rtn-replace-pause-fail')).toBe(true)

    // No committed replacement: routines.json must keep the old identity even though a new
    // native row was created, and that new row must be paused rather than left active.
    const afterFailedReplace = h.roster!.getRoutines().find(r => r.id === 'rtn-replace-pause-fail')!
    expect(afterFailedReplace.scheduleId).toBe(oldId)
    const rowsAfterFailedReplace = await routineRows(h, '更替暂停失败例程')
    const activeAfter = rowsAfterFailedReplace.filter(row => row.status === 'active')
    expect(activeAfter).toHaveLength(1)
    expect(String(activeAfter[0]?.id)).toBe(oldId)
    const replacement = rowsAfterFailedReplace.find(row => String(row.id) !== oldId)
    expect(replacement?.status).toBe('paused')

    // Once the backend recovers, the old row is replaced and the paused replacement is pruned.
    h.ctx.schedule.edit = origEdit
    await h.roster!.syncRoutineSchedules()
    const afterRecovery = await routineRows(h, '更替暂停失败例程')
    expect(afterRecovery).toHaveLength(1)
    expect(afterRecovery[0]?.status).toBe('active')
    const newId = h.roster!.getRoutines().find(r => r.id === 'rtn-replace-pause-fail')!.scheduleId
    expect(newId).not.toBe(oldId)
    expect(String(afterRecovery[0]?.id)).toBe(newId)
  }, 30_000)

  it('never leaves two active routine schedules when replacing an old schedule and delete fails', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const created = await h.roster!.createRoutine({
      id: 'rtn-replace-fail',
      title: '更替失败例程',
      prompt: '旧提示词',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00' },
      seatId: primary.id,
      enabled: true,
    })
    const oldId = created.scheduleId!
    expect(oldId).toBeTruthy()

    saveRoutines(h.dataDir, h.roster!.getRoutines().map(r => (
      r.id === 'rtn-replace-fail'
        ? { ...r, prompt: '新提示词', schedule: { kind: 'daily' as const, time: '10:00' } }
        : r
    )))

    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if ((req as { action?: string }).action === 'delete') throw new Error('injected delete failure')
      return origEdit(req)
    })

    const errors = await h.roster!.syncRoutineSchedules()
    expect(errors.has('rtn-replace-fail')).toBe(true)
    const rowsAfterFailedReplace = await routineRows(h, '更替失败例程')
    const activeAfter = rowsAfterFailedReplace.filter(row => row.status === 'active')
    expect(activeAfter).toHaveLength(1)
    const newId = h.roster!.getRoutines().find(r => r.id === 'rtn-replace-fail')!.scheduleId
    expect(String(activeAfter[0]?.id)).toBe(newId)
    expect(newId).not.toBe(oldId)
    expect(rowsAfterFailedReplace.find(row => String(row.id) === oldId)?.status).toBe('paused')

    // A second sync with the delete still failing must not add a third schedule.
    await h.roster!.syncRoutineSchedules()
    expect((await routineRows(h, '更替失败例程')).filter(row => row.status === 'active')).toHaveLength(1)

    // After recovery the paused old row is cleaned up and exactly one active row remains.
    h.ctx.schedule.edit = origEdit
    await h.roster!.syncRoutineSchedules()
    const rowsAfterRecovery = await routineRows(h, '更替失败例程')
    expect(rowsAfterRecovery.map(row => String(row.id))).toEqual([newId])
    expect(rowsAfterRecovery[0]?.status).toBe('active')
  }, 30_000)
})
