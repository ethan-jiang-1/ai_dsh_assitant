/**
 * Round-4 R6 roster regressions — dispatches (BUG-816 / BUG-818).
 *
 * - BUG-816: trimDispatchRecords must honour maxRecords even when open records exceed the cap.
 * - BUG-818: loadDispatchRecords must validate optional field shapes (steps, timestamps, enums).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  appendDispatchStep,
  loadDispatchRecords,
  saveDispatchRecords,
  trimDispatchRecords,
  type DispatchRecord,
} from 'cabinet-core'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const mkDispatch = (i: number, status: DispatchRecord['status']): DispatchRecord => ({
  dispatchId: `dsp-${String(i)}`,
  fromSeatId: 'chief',
  fromSessionId: 's-chief',
  toSeatId: 'research',
  toDisplayName: '研究官',
  title: `T${String(i)}`,
  status,
  queuedAt: new Date(1_700_000_000_000 + i).toISOString(),
})

const baseRecord: DispatchRecord = {
  dispatchId: 'dsp-base',
  fromSeatId: 'chief',
  fromSessionId: 's-chief',
  toSeatId: 'research',
  toDisplayName: '研究官',
  title: 'Base',
  status: 'running',
  queuedAt: '2026-12-21T00:00:00.000Z',
}

function writeDispatches(dir: string, value: unknown): void {
  writeFileSync(join(dir, 'dispatches.json'), JSON.stringify(value), 'utf8')
}

describe('Round-4 R6 roster: dispatch trim cap (BUG-816)', () => {
  it('BUG-816 值域: trimDispatchRecords honours maxRecords when open records exceed the cap', () => {
    for (const status of ['interrupted', 'running', 'waiting_approval', 'queued'] as const) {
      const records = Array.from({ length: 60 }, (_, i) => mkDispatch(i, status))
      expect(trimDispatchRecords(records), status).toHaveLength(50)
    }
    const sixty = Array.from({ length: 60 }, (_, i) => mkDispatch(i, 'interrupted'))
    expect(trimDispatchRecords(sixty, 0)).toEqual([])
    expect(trimDispatchRecords(sixty, 1)).toHaveLength(1)

    // 60 interrupted + 5 done: the cap holds and the fresh terminal rows get budget again.
    const mixed = [...sixty, ...Array.from({ length: 5 }, (_, i) => mkDispatch(100 + i, 'done'))]
    const trimmedMixed = trimDispatchRecords(mixed)
    expect(trimmedMixed).toHaveLength(50)
    expect(trimmedMixed.filter(r => r.status === 'done')).toHaveLength(5)
  })

  it('BUG-816 表示: in-flight records outrank interrupted/terminal rows under the cap', () => {
    const running = mkDispatch(9999, 'running')
    const records = [running, ...Array.from({ length: 60 }, (_, i) => mkDispatch(i, 'interrupted'))]
    const trimmed = trimDispatchRecords(records)
    expect(trimmed).toHaveLength(50)
    expect(trimmed.some(r => r.dispatchId === running.dispatchId)).toBe(true)
    expect(trimmed.filter(r => r.status === 'interrupted')).toHaveLength(49)

    // Old BUG-295 contract: one active dispatch + 60 terminal rows keeps the active dispatch.
    const legacy = [running, ...Array.from({ length: 60 }, (_, i) => mkDispatch(i, 'done'))]
    const legacyTrimmed = trimDispatchRecords(legacy)
    expect(legacyTrimmed).toHaveLength(50)
    expect(legacyTrimmed.some(r => r.dispatchId === running.dispatchId)).toBe(true)
  })

  it('BUG-816 时序: save → load round-trip of 60 interrupted records stays at the cap', () => {
    const dir = mkTemp('r6-dispatch-trim-')
    const records = Array.from({ length: 60 }, (_, i) => mkDispatch(i, 'interrupted'))
    saveDispatchRecords(dir, records)
    const onDisk = JSON.parse(readFileSync(join(dir, 'dispatches.json'), 'utf8')) as unknown[]
    expect(onDisk).toHaveLength(50)
    const loaded = loadDispatchRecords(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') expect(loaded.value).toHaveLength(50)
  })
})

describe('Round-4 R6 roster: dispatch optional-field shape validation (BUG-818)', () => {
  it('BUG-818 值域: malformed optional fields make loadDispatchRecords corrupt', () => {
    const dir = mkTemp('r6-dispatch-shape-')
    const malformed: unknown[] = [
      { ...baseRecord, steps: 'not-an-array' },
      { ...baseRecord, steps: { label: 'x' } },
      { ...baseRecord, steps: [{ label: 123, status: 'running', at: '2026-12-21T00:00:00.000Z' }] },
      { ...baseRecord, steps: [{ label: 'x', status: 'bogus', at: '2026-12-21T00:00:00.000Z' }] },
      { ...baseRecord, steps: [{ label: 'x', status: 'running', at: 123 }] },
      { ...baseRecord, toSessionId: 42 },
      { ...baseRecord, toPreset: 'not-a-preset' },
      { ...baseRecord, startedAt: 42 },
      { ...baseRecord, finishedAt: 42 },
      { ...baseRecord, reason: 42 },
      { ...baseRecord, replyPreview: 42 },
      { ...baseRecord, taintProvenance: 'weird' },
      { ...baseRecord, deliverableDir: 42 },
      { ...baseRecord, matterId: 42 },
      { ...baseRecord, executionMode: 'weird' },
      { ...baseRecord, childSessionId: 42 },
    ]
    for (const record of malformed) {
      writeDispatches(dir, [record])
      expect(loadDispatchRecords(dir).kind, JSON.stringify(record)).toBe('corrupt')
    }
  })

  it('BUG-818 表示: valid optional fields and omitted/empty steps still load', () => {
    const dir = mkTemp('r6-dispatch-shape-ok-')
    writeDispatches(dir, [baseRecord])
    const withoutSteps = loadDispatchRecords(dir)
    expect(withoutSteps.kind).toBe('ok')

    writeDispatches(dir, [{
      ...baseRecord,
      toSessionId: 'sess-2',
      toPreset: 'cabinet-general',
      startedAt: '2026-12-21T00:00:01.000Z',
      finishedAt: '2026-12-21T00:00:02.000Z',
      reason: 'ok',
      replyPreview: 'preview',
      taintProvenance: 'local-trusted',
      deliverableDir: 'deliverables/2026-12-21-demo',
      matterId: 'mtr-1',
      executionMode: 'subagent',
      childSessionId: 'sess-child',
      steps: [{ label: 'running', status: 'running', at: '2026-12-21T00:00:01.000Z' }],
    }])
    const full = loadDispatchRecords(dir)
    expect(full.kind).toBe('ok')
    if (full.kind === 'ok') expect(full.value[0]?.steps).toHaveLength(1)

    writeDispatches(dir, [{ ...baseRecord, steps: [] }])
    expect(loadDispatchRecords(dir).kind).toBe('ok')
  })

  it('BUG-818 时序: a loaded record can append a step, save, and reload without a TypeError', () => {
    const dir = mkTemp('r6-dispatch-shape-append-')
    writeDispatches(dir, [baseRecord])
    const loaded = loadDispatchRecords(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    const first = loaded.value[0]!
    const steps = appendDispatchStep(first, 'started', 'running')
    expect(steps).toHaveLength(1)
    saveDispatchRecords(dir, [{ ...first, steps }])
    const reloaded = loadDispatchRecords(dir)
    expect(reloaded.kind).toBe('ok')
    if (reloaded.kind === 'ok') expect(reloaded.value[0]?.steps?.map(s => s.label)).toEqual(['started'])
  })
})
