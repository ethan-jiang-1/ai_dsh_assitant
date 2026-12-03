/**
 * BUG-138: steps 1-3 of the 6-step rotation and every staged seat of a desk relocation must roll
 * back on failure, a concurrent rotation must not be overwritten by a relocation retry, and a stale
 * schedule row must not abort the rest of the cleanup.
 */
import { describe, expect, it } from 'vitest'
import { executeDeskRelocation, executeSeatRotation, type RotationPorts } from 'cabinet-core'

const seat = (id: string, preset = 'cabinet-general' as const, currentSessionId?: string) => ({
  id, displayName: id, roleSummary: id, preset, clearance: 'internal' as const,
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: id.slice(0, 1).toUpperCase(), color: '#000',
  ...(currentSessionId !== undefined ? { currentSessionId } : {}),
})
const manifest = (seats: readonly Record<string, unknown>[]) => ({ schemaVersion: 1 as const, revision: 3, deskDir: '/desk', seats })

function ports(over: Partial<RotationPorts> = {}): RotationPorts & { readonly log: string[] } {
  const log: string[] = []
  const base: RotationPorts = {
    ensureWorkspace: async () => { log.push('ensureWorkspace'); return { id: 'ws-1' } },
    createSession: async () => { log.push('createSession'); return { sessionId: 'sess-new' } },
    renameSession: async () => { log.push('renameSession') },
    pinSession: async () => { log.push('pinSession') },
    listSchedules: async () => [{ id: 'sch-old', title: 't', prompt: 'p', kind: 'daily', time: '08:00', timeZone: 'Asia/Shanghai' } as never],
    createSchedule: async () => { log.push('createSchedule'); return { id: 'sch-new' } },
    deleteSchedule: async () => { log.push('deleteSchedule'); return { deleted: true } },
    archiveSession: async () => { log.push('archiveSession') },
    saveManifest: async m => { log.push('saveManifest'); return m as never },
    ...over,
  }
  return Object.assign(base, { log })
}

describe('BUG-138 rotation rollback', () => {
  it('archives the orphan session when rename fails before the manifest commit', async () => {
    const p = ports({ renameSession: async () => { throw new Error('rename failed') } })
    await expect(executeSeatRotation(p, { manifest: manifest([seat('s', 'cabinet-general', 'sess-old')]) as never, seatId: 's', targetDeskDir: '/desk' }))
      .rejects.toThrow('rename failed')
    expect(p.log).toContain('archiveSession')
    expect(p.log).not.toContain('saveManifest')
  })

  it('deletes already-created schedules and the session when the schedule copy fails', async () => {
    const p = ports({ createSchedule: async () => { throw new Error('schedule failed') } })
    await expect(executeSeatRotation(p, { manifest: manifest([seat('s', 'cabinet-general', 'sess-old')]) as never, seatId: 's', targetDeskDir: '/desk' }))
      .rejects.toThrow('schedule failed')
    expect(p.log).toContain('archiveSession')
    expect(p.log).not.toContain('saveManifest')
  })

  it('keeps cleaning after a stale schedule delete fails, then archives the old session', async () => {
    let calls = 0
    const p = ports({
      listSchedules: async () => [
        { id: 'sch-1', title: 'a', prompt: 'p', kind: 'daily', time: '08:00', timeZone: 'Asia/Shanghai' } as never,
        { id: 'sch-2', title: 'b', prompt: 'p', kind: 'daily', time: '08:00', timeZone: 'Asia/Shanghai' } as never,
      ],
      deleteSchedule: async () => { calls += 1; if (calls === 1) throw new Error('gone'); return { deleted: true } },
    })
    const outcome = await executeSeatRotation(p, { manifest: manifest([seat('s', 'cabinet-general', 'sess-old')]) as never, seatId: 's', targetDeskDir: '/desk' })
    expect(calls).toBe(2)
    expect(outcome.deletedOldScheduleCount).toBe(1)
    expect(p.log).toContain('archiveSession')
  })

  it('rolls back every staged seat when relocation fails mid-way', async () => {
    let created = 0
    const p = ports({
      createSession: async () => { created += 1; return { sessionId: `sess-new-${String(created)}` } },
      createSchedule: async () => { if (created >= 2) throw new Error('second seat failed'); return { id: 'sch-new' } },
    })
    await expect(executeDeskRelocation(p, {
      manifest: manifest([seat('a', 'cabinet-general', 'sess-a'), seat('b', 'cabinet-general', 'sess-b')]) as never,
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('second seat failed')
    // Both staged seats and schedules must be rolled back; nothing may be committed.
    expect(p.log.filter(entry => entry === 'archiveSession').length).toBe(2)
    expect(p.log).not.toContain('saveManifest')
  })

  it('BUG-183: rolls back mid-seat failures (rename/first schedule) and rolls back staged seats on concurrent rotation', async () => {
    // 1. Mid-seat rename failure on the 1st seat still archives that seat's new session
    const pRename = ports({ renameSession: async () => { throw new Error('rename mid-seat boom') } })
    await expect(executeDeskRelocation(pRename, {
      manifest: manifest([seat('a', 'cabinet-general', 'sess-a')]) as never,
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('rename mid-seat boom')
    expect(pRename.log.filter(entry => entry === 'archiveSession').length).toBe(1)

    // 2. Concurrent rotation detected in Phase 4 aborts AND rolls back staged sessions/schedules
    const pConc = ports({
      readManifest: () => manifest([seat('a', 'cabinet-general', 'sess-someone-else')]) as never,
    })
    await expect(executeDeskRelocation(pConc, {
      manifest: manifest([seat('a', 'cabinet-general', 'sess-a')]) as never,
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('concurrently rotated')
    expect(pConc.log).toContain('deleteSchedule')
    expect(pConc.log.filter(entry => entry === 'archiveSession').length).toBe(1)
    expect(pConc.log).not.toContain('saveManifest')
  })

  it('refuses to overwrite a seat rotated by another writer during the relocation retry', async () => {
    const p = ports({
      saveManifest: async () => { throw Object.assign(new Error('revision conflict'), { name: 'RevisionConflictError' }) },
      readManifest: () => manifest([seat('a', 'cabinet-general', 'sess-someone-else')]) as never,
    })
    await expect(executeDeskRelocation(p, {
      manifest: manifest([seat('a', 'cabinet-general', 'sess-a')]) as never,
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('concurrently rotated')
  })
})

describe('BUG-163 relocation retires disabled seats', () => {
  it('strips the disabled seat binding and archives its stale session after the move', async () => {
    const p = ports()
    const outcome = await executeDeskRelocation(p, {
      manifest: manifest([
        seat('live', 'cabinet-general', 'sess-live'),
        { ...seat('off', 'cabinet-general', 'sess-off'), disabled: true },
      ]) as never,
      targetDeskDir: '/desk-v2',
    })
    expect(outcome).toHaveLength(1)
    expect(p.log.filter(entry => entry === 'archiveSession').length).toBeGreaterThanOrEqual(2)
  })
})
