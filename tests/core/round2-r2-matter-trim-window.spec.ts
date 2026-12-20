/** Round-2 R2 (BUG-730, BUG-739): matters trim order and continuation-window value domain. */
import { describe, expect, it } from 'vitest'
import {
  isMatterWithinContinuationWindow,
  MATTER_ARCHIVE_WINDOW_MS,
  trimMatterRecords,
  type MatterRecord,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'

const mk = (i: number, updatedAt: string, status: MatterRecord['status'] = 'archived'): MatterRecord => ({
  matterId: `mtr-${String(i).padStart(4, '0')}`,
  title: `Matter ${i}`,
  originSessionId: 'chief',
  sessionId: `sess-${String(i)}`,
  status,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt,
  linkedDispatchIds: [],
  deliverableDirs: [],
})

describe('Round-2 R2: matters trim order and continuation window', () => {
  it('BUG-730 trimMatterRecords keeps the newest archived by updatedAt, not by creation order', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z')
    const old = new Date(now - 40 * 24 * 60 * 60 * 1000).toISOString()
    const list = Array.from({ length: 1001 }, (_, i) => mk(i, old))
    // index 0 (oldest created) was just re-archived → its updatedAt is the newest.
    list[0] = mk(0, new Date(now).toISOString())
    const trimmed = trimMatterRecords(list)
    expect(trimmed).toHaveLength(1000)
    expect(trimmed.some(m => m.matterId === 'mtr-0000')).toBe(true)
    expect(trimmed.some(m => m.matterId === 'mtr-0001')).toBe(false)
    expect(trimmed[0]?.matterId).toBe('mtr-0000')

    // Active records are never dropped (even at the cap), and <= max is returned untouched.
    const withActive = [...trimMatterRecords(list), mk(2000, new Date(now).toISOString(), 'active')]
    expect(trimMatterRecords(withActive)).toHaveLength(1000)
    expect(trimMatterRecords(withActive).some(m => m.matterId === 'mtr-2000')).toBe(true)
    expect(trimMatterRecords(list.slice(0, 3))).toEqual(list.slice(0, 3))
  })

  it('BUG-739 isMatterWithinContinuationWindow rejects future updatedAt', () => {
    const now = Date.parse('2026-12-21T00:00:00.000Z')
    expect(isMatterWithinContinuationWindow(
      { status: 'archived', updatedAt: new Date(now + 1).toISOString() }, now,
    )).toBe(false)
    expect(isMatterWithinContinuationWindow(
      { status: 'archived', updatedAt: new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString() }, now,
    )).toBe(false)
    expect(isMatterWithinContinuationWindow(
      { status: 'archived', updatedAt: new Date(now - MATTER_ARCHIVE_WINDOW_MS).toISOString() }, now,
    )).toBe(true)
    expect(isMatterWithinContinuationWindow(
      { status: 'archived', updatedAt: new Date(now - MATTER_ARCHIVE_WINDOW_MS - 1).toISOString() }, now,
    )).toBe(false)
    expect(isMatterWithinContinuationWindow(
      { status: 'archived', updatedAt: new Date(now - 10).toISOString() }, now,
    )).toBe(true)
  })
})
