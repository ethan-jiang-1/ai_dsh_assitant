/**
 * Round-4 R6 roster regressions — schedule retarget failure during rotation (BUG-819).
 *
 * `retargetSchedule` returning `{ retargeted: false }` must not silently lose the schedule:
 * fall back to `createSchedule` on the new session (and count it), so step 5 only deletes the
 * old row after a new copy exists; a failed manifest commit rolls the copy back.
 */
import { describe, expect, it } from 'vitest'
import { executeSeatRotation, type CabinetManifest, type RotationPorts, type SeatSpec } from 'cabinet-core'

const seat: SeatSpec = {
  id: 'advisor',
  displayName: 'A',
  roleSummary: 'r',
  preset: 'cabinet-general',
  clearance: 'internal',
  canDispatch: false,
  canConsult: [],
  authorizedDirs: [],
  skills: [],
  badge: 'A',
  color: '#111111',
  currentSessionId: 'sess-old',
}

const manifest: CabinetManifest = { schemaVersion: 1, revision: 1, seats: [seat] }

const dailySchedule = {
  id: 'sch-1',
  kind: 'daily' as const,
  title: 'Daily',
  prompt: 'p',
  time: '08:30:00',
  timeZone: 'Asia/Shanghai',
  scheduledAt: '2099-01-01T00:00:00Z',
}

interface Recorder {
  created: Array<{ sessionId: string; title: string }>
  deleted: Array<{ sessionId: string; id: string }>
  archived: string[]
}

function portsWith(
  recorder: Recorder,
  overrides: Partial<RotationPorts> = {},
): RotationPorts {
  return {
    ensureWorkspace: async () => ({ id: 'ws' }),
    createSession: async () => ({ sessionId: 'sess-new' }),
    renameSession: async () => {},
    pinSession: async () => {},
    listSchedules: async () => [dailySchedule],
    createSchedule: async (sessionId, payload) => {
      recorder.created.push({ sessionId, title: payload.title })
      return { id: 'sch-new' }
    },
    deleteSchedule: async ({ sessionId, id }) => {
      recorder.deleted.push({ sessionId, id })
      return { deleted: true }
    },
    retargetSchedule: async () => ({ retargeted: false }),
    saveManifest: (next, rev) => ({ ...next, revision: rev + 1 }),
    archiveSession: async (sessionId) => { recorder.archived.push(sessionId) },
    ...overrides,
  }
}

describe('Round-4 R6 roster: retarget false fallback (BUG-819)', () => {
  it('值域: retargetSchedule:false falls back to createSchedule and keeps the schedule', async () => {
    const recorder: Recorder = { created: [], deleted: [], archived: [] }
    const outcome = await executeSeatRotation(
      portsWith(recorder),
      { manifest, seatId: 'advisor', targetDeskDir: '/desk' },
    )
    expect(outcome.migratedScheduleCount).toBe(1)
    expect(recorder.created).toEqual([{ sessionId: 'sess-new', title: 'Daily' }])
    // The old row is deleted only after the new-session copy was created.
    expect(recorder.deleted).toEqual([{ sessionId: 'sess-old', id: 'sch-1' }])
    expect(outcome.deletedOldScheduleCount).toBe(1)
  })

  it('时序: a failed manifest commit rolls the fallback copy back and keeps the old schedule', async () => {
    const recorder: Recorder = { created: [], deleted: [], archived: [] }
    await expect(executeSeatRotation(
      portsWith(recorder, {
        saveManifest: () => { throw new Error('disk full') },
      }),
      { manifest, seatId: 'advisor', targetDeskDir: '/desk' },
    )).rejects.toThrow('disk full')
    // Only the freshly created copy is rolled back; the old schedule is never deleted.
    expect(recorder.deleted).toEqual([{ sessionId: 'sess-new', id: 'sch-new' }])
    expect(recorder.archived).toContain('sess-new')
    expect(recorder.archived).not.toContain('sess-old')
  })

  it('表示: a successful retarget still uses the in-place path without creating a duplicate', async () => {
    const recorder: Recorder = { created: [], deleted: [], archived: [] }
    const outcome = await executeSeatRotation(
      portsWith(recorder, { retargetSchedule: async () => ({ retargeted: true }) }),
      { manifest, seatId: 'advisor', targetDeskDir: '/desk' },
    )
    expect(outcome.migratedScheduleCount).toBe(1)
    expect(recorder.created).toEqual([])
    expect(recorder.deleted).toEqual([])
    expect(outcome.deletedOldScheduleCount).toBe(0)
  })
})

describe('Wave 2 B1-P1-2: rotation Step 4 re-validates disabled / preset', () => {
  it('aborts the commit when the seat is disabled during rotation and rolls back the new session', async () => {
    const recorder: Recorder = { created: [], deleted: [], archived: [] }
    const disabledManifest: CabinetManifest = { ...manifest, seats: [{ ...seat, disabled: true }] }
    let reads = 0
    await expect(executeSeatRotation(
      portsWith(recorder, {
        readManifest: () => {
          reads += 1
          return reads === 1 ? manifest : disabledManifest
        },
      }),
      { manifest, seatId: 'advisor', targetDeskDir: '/desk' },
    )).rejects.toThrow(/disabled or retiered/)
    expect(recorder.archived).toContain('sess-new')
    expect(recorder.archived).not.toContain('sess-old')
  })

  it('aborts the commit when the seat preset changed during rotation', async () => {
    const recorder: Recorder = { created: [], deleted: [], archived: [] }
    const retieredManifest: CabinetManifest = { ...manifest, seats: [{ ...seat, preset: 'cabinet-sealed', clearance: 'confidential' }] }
    let reads = 0
    await expect(executeSeatRotation(
      portsWith(recorder, {
        readManifest: () => {
          reads += 1
          return reads === 1 ? manifest : retieredManifest
        },
      }),
      { manifest, seatId: 'advisor', targetDeskDir: '/desk' },
    )).rejects.toThrow(/disabled or retiered/)
    expect(recorder.archived).toContain('sess-new')
    expect(recorder.archived).not.toContain('sess-old')
  })
})
