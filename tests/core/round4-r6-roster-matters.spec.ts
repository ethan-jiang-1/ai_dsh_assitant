/**
 * Round-4 R6 roster regressions — matters (BUG-814 / BUG-815 / BUG-817).
 *
 * - BUG-814: trimming at the active cap must not wipe every archived matter.
 * - BUG-815: negated / pending deliverable state markers are not a confirmed self-declaration.
 * - BUG-817: mergePendingItems must respect MAX_PENDING_ITEMS so save → load is stable.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  classifyDeliverableText,
  extractPendingItems,
  isDeliverableClosedOrVoid,
  loadMatters,
  loadRoutines,
  MAX_MATTERS,
  mergePendingItems,
  saveMatters,
  trimMatterRecords,
  type MatterPendingItem,
  type MatterRecord,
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

const mk = (
  i: number,
  status: MatterRecord['status'] = 'active',
  updatedAt = '2026-12-20T00:00:00.000Z',
): MatterRecord => ({
  matterId: `mtr-${String(i)}`,
  title: `M${String(i)}`,
  originSessionId: 'sess-1',
  sessionId: `sess-${String(i)}`,
  status,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt,
  linkedDispatchIds: [],
  deliverableDirs: [],
})

describe('Round-4 R6 roster: matters trim at the cap (BUG-814)', () => {
  it('BUG-814 值域: trimming 1000 active + archived keeps the newest archived record', () => {
    const active = Array.from({ length: MAX_MATTERS }, (_, i) => mk(i, 'active'))
    const archivedOne = active.map((m, i) => i === 0 ? { ...m, status: 'archived' as const, updatedAt: '2026-12-21T00:00:00.000Z' } : m)
    const next = [...archivedOne, mk(9999, 'active', '2026-12-21T00:00:00.000Z')]

    const trimmed = trimMatterRecords(next)
    expect(trimmed.filter(m => m.status === 'archived').map(m => m.matterId)).toEqual(['mtr-0'])
    expect(trimmed.filter(m => m.status !== 'archived')).toHaveLength(MAX_MATTERS)

    // Several archived at the active cap: keep the newest by updatedAt (BUG-730 order preserved).
    const threeArchived = [
      { ...mk(0, 'archived', '2026-12-18T00:00:00.000Z') },
      { ...mk(1, 'archived', '2026-12-21T00:00:00.000Z') },
      { ...mk(2, 'archived', '2026-12-19T00:00:00.000Z') },
      ...Array.from({ length: MAX_MATTERS }, (_, i) => mk(100 + i, 'active')),
    ]
    const trimmedThree = trimMatterRecords(threeArchived)
    expect(trimmedThree.filter(m => m.status === 'archived').map(m => m.matterId)).toEqual(['mtr-1'])

    // When there is room the archived budget still applies and the total stays <= maxMatters.
    const withRoom = [
      ...Array.from({ length: 500 }, (_, i) => mk(i, 'active')),
      ...Array.from({ length: 600 }, (_, i) => mk(1000 + i, 'archived', `2026-12-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`)),
    ]
    expect(trimMatterRecords(withRoom)).toHaveLength(MAX_MATTERS)
  })

  it('BUG-814 时序: archive → open a new matter → save → load keeps the archived record', () => {
    const dir = mkTemp('r6-matter-cap-')
    const active = Array.from({ length: MAX_MATTERS }, (_, i) => mk(i, 'active'))
    saveMatters(dir, active)

    const archivedOne = active.map((m, i) => i === 0 ? { ...m, status: 'archived' as const, updatedAt: '2026-12-21T00:00:00.000Z' } : m)
    saveMatters(dir, archivedOne)
    const afterArchive = loadMatters(dir)
    expect(afterArchive.kind).toBe('ok')
    if (afterArchive.kind !== 'ok') return
    expect(afterArchive.value.filter(m => m.status === 'archived')).toHaveLength(1)

    // The 409 hint says "archive one then open a new matter": the new active matter makes total 1001.
    saveMatters(dir, [...archivedOne, mk(9999, 'active', '2026-12-21T00:00:00.000Z')])
    const loaded = loadMatters(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    expect(loaded.value.filter(m => m.status === 'archived').map(m => m.matterId)).toEqual(['mtr-0'])
    expect(loaded.value).toHaveLength(MAX_MATTERS + 1)
  })

  it('BUG-814 表示: active records are never trimmed; archived is the only trimmed state', () => {
    const allActive = Array.from({ length: MAX_MATTERS + 5 }, (_, i) => mk(i, 'active'))
    expect(trimMatterRecords(allActive)).toHaveLength(MAX_MATTERS + 5)

    const mixed = [
      ...Array.from({ length: MAX_MATTERS }, (_, i) => mk(i, 'active')),
      mk(5000, 'archived', '2026-12-21T00:00:00.000Z'),
    ]
    const trimmed = trimMatterRecords(mixed)
    expect(trimmed.some(m => m.matterId === 'mtr-5000')).toBe(true)
    expect(trimmed.filter(m => m.status !== 'archived')).toHaveLength(MAX_MATTERS)
  })
})

describe('Round-4 R6 roster: deliverable contract negation (BUG-815)', () => {
  const nonFinalStates = [
    '状态：未作废（待主人拍板）',
    '状态：待确认是否作废',
    '状态：待定稿',
    '状态：非定稿',
    '状态：未关档',
  ]

  it('BUG-815 值域: negated / pending state markers are not confirmed and are not closed', () => {
    for (const text of nonFinalStates) {
      expect(isDeliverableClosedOrVoid(text), text).toBe(false)
      expect(classifyDeliverableText(text), text).not.toBe('confirmed')
    }
    expect(classifyDeliverableText('状态：待确认是否作废')).toBe('review')
    expect(classifyDeliverableText('状态：未作废（待主人拍板）')).toBe('review')
    expect(classifyDeliverableText('状态：待定稿')).toBe('review')
    expect(classifyDeliverableText('状态：非定稿')).toBe('review')
    expect(classifyDeliverableText('状态：未关档')).toBe('review')
  })

  it('BUG-815 值域: pending items of a negated-state deliverable are extracted again', () => {
    const doc = '状态：待确认是否作废\n\n## 待主人拍板\n- 预算档位：A/B'
    expect(classifyDeliverableText(doc)).toBe('review')
    expect(extractPendingItems([doc]).map(i => i.label)).toEqual(['预算档位：A/B'])
  })

  it('BUG-815 表示: English negation, full-width punctuation and markdown wrappers share the verdict', () => {
    for (const text of ['Status: not final', 'Status: to be confirmed', 'Status: unconfirmed', 'Status: pending confirmation']) {
      expect(classifyDeliverableText(text), text).not.toBe('confirmed')
    }
    expect(classifyDeliverableText('Status：待确认是否作废')).toBe('review')
    expect(classifyDeliverableText('**状态**：未关档')).toBe('review')
    expect(classifyDeliverableText('**Status**: not final')).not.toBe('confirmed')
  })

  it('BUG-815 时序: a state line moving from confirmed to pending flips back to review and re-extracts items', () => {
    expect(classifyDeliverableText('状态：已定稿')).toBe('confirmed')
    expect(classifyDeliverableText('状态：待定稿')).toBe('review')
    const reread = '状态：待确认是否作废\n\n## 待主人拍板\n- 预算档位：A/B'
    expect(extractPendingItems([reread])).toHaveLength(1)
  })

  it('BUG-815 相反证据: explicit confirmed and closed declarations stay terminal', () => {
    expect(isDeliverableClosedOrVoid('状态：已作废')).toBe(true)
    expect(classifyDeliverableText('状态：已作废')).toBe('confirmed')
    expect(isDeliverableClosedOrVoid('状态：已关档')).toBe(true)
    expect(classifyDeliverableText('状态：已定稿')).toBe('confirmed')
    expect(classifyDeliverableText('# 交付\n\n- 版本状态：已定稿（非 draft 草稿，正式 confirmed）')).toBe('confirmed')
    expect(classifyDeliverableText('# 交付\n\n本文档已从 draft 阶段升级为定稿，状态：confirmed。')).toBe('confirmed')
    // A body sentence that only mentions an old plan being voided is still not itself closed.
    expect(isDeliverableClosedOrVoid('原 BBQ 方案已确认整体作废，改按本方案推进。')).toBe(false)
    expect(classifyDeliverableText('状态：`delivered`（可直接照买）')).toBe('confirmed')
  })
})

describe('Round-4 R6 roster: mergePendingItems cap (BUG-817)', () => {
  const prev: MatterPendingItem[] = Array.from({ length: 20 }, (_, i) => ({
    id: `pi-prev-${String(i)}`,
    label: `待主人拍板：旧决策 ${String(i)}（预算/人数）`,
    source: 'deliverable',
  }))
  const nextText = '## 待主人拍板\n' + Array.from({ length: 20 }, (_, i) => `- 待主人拍板：新决策 ${String(i)}（预算/人数）`).join('\n')

  it('BUG-817 值域: the merged union is capped at MAX_PENDING_ITEMS (20)', () => {
    const next = extractPendingItems([nextText])
    expect(next).toHaveLength(20)
    const merged = mergePendingItems(prev, next, false)
    expect(merged).toHaveLength(20)
    expect(new Set(merged.map(i => i.id)).size).toBe(20)
    // Fresh `next` rows win the limited slots.
    expect(merged.every(i => i.label.includes('新决策'))).toBe(true)

    // Under the cap the union is unchanged (BUG-425 preservation stays intact).
    const small = mergePendingItems(prev.slice(0, 3), next.slice(0, 2), false)
    expect(small).toHaveLength(5)
    expect(small.map(i => i.label)).toEqual([
      ...next.slice(0, 2).map(i => i.label),
      ...prev.slice(0, 3).map(i => i.label),
    ])
    expect(small.slice(2).map(i => i.id)).toEqual(['pi-prev-0', 'pi-prev-1', 'pi-prev-2'])
    expect(mergePendingItems(prev, [], false)).toHaveLength(20)
    expect(mergePendingItems(prev, next, true)).toEqual([])
  })

  it('BUG-817 时序: save → load after an over-cap merge returns exactly the merged list', () => {
    const dir = mkTemp('r6-pending-merge-')
    const next = extractPendingItems([nextText])
    const merged = mergePendingItems(prev, next, false)
    const matter: MatterRecord = {
      ...mk(1, 'active', '2026-12-21T00:00:00.000Z'),
      pendingItems: merged,
    }
    saveMatters(dir, [matter])
    const loaded = loadMatters(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    const items = loaded.value[0]?.pendingItems ?? []
    expect(items).toHaveLength(20)
    expect(items.map(i => i.id)).toEqual(merged.map(i => i.id))
    expect(items.map(i => i.label)).toEqual(merged.map(i => i.label))
  })

  it('BUG-817 表示: same-label dedupe happens before the cap and keeps the previous id', () => {
    const prevOne: MatterPendingItem[] = [{ id: 'pi-keep', label: '待主人拍板：预算档位（A/B）', source: 'deliverable' }]
    const next = extractPendingItems(['## 待主人拍板\n- 待主人拍板：预算档位（A/B）'])
    expect(next).toHaveLength(1)
    const merged = mergePendingItems(prevOne, next, false)
    expect(merged).toHaveLength(1)
    expect(merged[0]?.id).toBe('pi-keep')
  })

  it('BUG-926 / BUG-927: loadRoutines and loadMatters return corrupt instead of stripping invalid schedules or skipping malformed rows', () => {
    const dir = mkTemp('r6-s5-corrupt-')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    writeFileSync(join(dir, 'shared', 'routines.json'), JSON.stringify([
      {
        id: 'rtn-bad-tz',
        title: 'Bad TZ',
        trigger: 'schedule',
        prompt: 'Run report',
        enabled: true,
        schedule: { kind: 'cron', expression: '0 9 * * *', timeZone: 'GMT' },
      },
    ]), 'utf8')
    expect(loadRoutines(dir).kind).toBe('corrupt')
    // Valid + invalid mixed array must also return corrupt rather than silently dropping the bad item.
    writeFileSync(join(dir, 'shared', 'routines.json'), JSON.stringify([
      { id: 'rtn-ok', title: 'OK', trigger: 'manual', prompt: 'Do ok', enabled: true },
      { id: 'rtn-missing-sched', title: 'Missing', trigger: 'schedule', prompt: 'Bad', enabled: true },
    ]), 'utf8')
    expect(loadRoutines(dir).kind).toBe('corrupt')

    writeFileSync(join(dir, 'shared', 'matters.json'), JSON.stringify([
      mk(1, 'active', '2026-12-21T00:00:00.000Z'),
      { ...mk(2, 'active', '2026-12-21T00:00:00.000Z'), status: 'typo_status' },
    ]), 'utf8')
    expect(loadMatters(dir).kind).toBe('corrupt')
  })
})
