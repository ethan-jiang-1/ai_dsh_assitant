/**
 * BUG-125 regression on the host side: a persisted matter keeps whatever its last live turn wrote,
 * so an upgraded home shows「✓ 已交付」over a deliverable README that still says `for review`, and a
 * directory a dispatch reported never reaches the matter. `reconcileActiveMatters()` re-derives the
 * record from disk on boot and on every state read; this proves the derivation, the backfill, the
 * archived exemption and the no-op idempotency, against a real desk directory.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { saveDispatchRecords, saveMatters, type DispatchRecord, type MatterRecord } from 'cabinet-core'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/index.ts'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/roster.ts'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'rehydrate-'))
  temps.push(d)
  return d
}
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

const NOW = '2026-12-01T08:00:00.000Z'
const DIR = 'deliverables/2026-12-02-rehydrate'

function matter(over: Partial<MatterRecord> & Pick<MatterRecord, 'matterId' | 'sessionId' | 'status'>): MatterRecord {
  return {
    title: over.matterId, originSessionId: 'session-primary', createdAt: NOW, updatedAt: NOW,
    linkedDispatchIds: [], deliverableDirs: [], ...over,
  }
}

function dispatch(): DispatchRecord {
  return {
    dispatchId: 'dsp-rehydrate-1', fromSeatId: 'chief', fromSessionId: 'session-primary',
    toSeatId: 'research', toDisplayName: '调研与情报官', title: '核验活动方案', status: 'done',
    queuedAt: NOW, finishedAt: NOW, matterId: 'mtr-rehydrate-1', deliverableDir: DIR,
  }
}

describe('active-matter rehydration (BUG-125)', () => {
  it('re-derives status, dirs, contract state and pending items; leaves archived matters and clean homes alone', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    mkdirSync(join(deskDir, DIR), { recursive: true })
    // A self-declared contract in the README (the bundle keeps「for review」), a dedicated primary
    // document (that is where the conclusion is read from) and one open decision.
    writeFileSync(join(deskDir, DIR, 'README.md'), ['# 运营大型活动方案', '', '状态：for review', '', '六份交付物见同目录。', ''].join('\n'))
    writeFileSync(join(deskDir, DIR, '01-plan.md'), [
      '# 一页活动总案',
      '',
      '状态：for review',
      '',
      '## 结论',
      '',
      '建议采用 B 档预算，等主人确认出席人数后即可定档。',
      '',
      '## 需要你拍板',
      '',
      '- 预算档位：A 档 8 万 / B 档 15 万',
      '',
    ].join('\n'))
    // The record still says delivered, has no dirs, and carries the「分两处看」fragment.
    saveMatters(dataDir, [
      matter({ matterId: 'mtr-rehydrate-1', sessionId: 'session-matter-1', status: 'delivered', summary: '分两处看，我说明白：', linkedDispatchIds: ['dsp-rehydrate-1'] }),
      matter({ matterId: 'mtr-archived-1', sessionId: 'session-matter-old', status: 'archived', summary: '已归档的旧摘要', deliverableDirs: [] }),
      // A record that only ever captured a bundle header: the metadata line is dropped, not shown.
      matter({ matterId: 'mtr-metadata-1', sessionId: 'session-matter-2', status: 'delivered', summary: '> 版本 v1.0 · 状态：draft（待主人改口径）' }),
    ])
    saveDispatchRecords(dataDir, [dispatch()])

    const ctx = new Context()
    await ctx.plugin(FsLocal, { cwd: deskDir })
    await mountAgentLoopTestDependencies(ctx, {
      tools: { mode: 'native' },
      workingDirectory: true,
      systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
    })
    const host = new CabinetHostService(ctx, { dataDir, deskDir })
    const roster = new CabinetRosterService(ctx)

    expect(roster.reconcileActiveMatters()).toBe(2)

    const fixed = host.getMatterById('mtr-rehydrate-1')!
    expect(fixed.status).toBe('pending_confirm')
    expect(fixed.deliverableState).toBe('review')
    expect(fixed.deliverableDirs).toEqual([DIR])
    expect(fixed.pendingItems?.map(item => item.label).join(' ')).toContain('预算档位')
    expect(fixed.pendingQuestion).toBe(true)
    expect(fixed.summary).toBe('建议采用 B 档预算，等主人确认出席人数后即可定档。')

    expect(host.getMatterById('mtr-metadata-1')?.summary).toBeUndefined()

    const archived = host.getMatterById('mtr-archived-1')!
    expect(archived.status).toBe('archived')
    expect(archived.summary).toBe('已归档的旧摘要')
    expect(archived.deliverableDirs).toEqual([])

    // Second pass is a no-op: same bytes, same mtime — the read path cannot churn the file.
    const file = join(dataDir, 'shared', 'matters.json')
    const before = readFileSync(file, 'utf8')
    const beforeMtime = statSync(file).mtimeMs
    expect(roster.reconcileActiveMatters()).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(statSync(file).mtimeMs).toBe(beforeMtime)

    await ctx.fiber.dispose()
  })
})
