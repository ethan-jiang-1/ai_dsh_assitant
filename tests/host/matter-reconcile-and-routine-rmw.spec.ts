/**
 * BUG-159/160 regressions on the host side:
 * - rehydration must not erase a pending `ask_user_question`, resurrect items the principal already
 *   answered, or downgrade a freshly opened matter to「对话中」;
 * - concurrent routine projection must not create duplicate schedules or overwrite each other's
 *   `routines.json`.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { loadMatters, loadRoutines, saveMatters, saveRoutines, type MatterRecord, type RoutineSpec } from 'cabinet-core'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/index.ts'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/roster.ts'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
const contexts: Context[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'rmw-'))
  temps.push(d)
  return d
}
afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

function matter(over: Partial<MatterRecord> & Pick<MatterRecord, 'matterId' | 'sessionId' | 'status'>): MatterRecord {
  return { title: over.matterId, originSessionId: 'session-primary', createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z', linkedDispatchIds: [], deliverableDirs: [], ...over }
}

const README = ['# 活动方案', '', '状态：for review', '', '## 需要你拍板', '', '- 预算档位：A 档 / B 档', ''].join('\n')

async function makeTestCtx(deskDir: string): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  mkdirSync(deskDir, { recursive: true })
  await ctx.plugin(FsLocal, { cwd: deskDir })
  await mountAgentLoopTestDependencies(ctx, {
    tools: { mode: 'native' },
    workingDirectory: true,
    systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
  })
  return ctx
}

async function makeHost(dataDir: string, deskDir: string): Promise<CabinetHostService> {
  const ctx = await makeTestCtx(deskDir)
  return new CabinetHostService(ctx, { dataDir, deskDir })
}

describe('BUG-159 reconcile keeps what the principal already said', () => {
  it('keeps a fresh active matter active, preserves pendingQuestion, and uses the delivery watermark', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const dir = 'deliverables/2026-12-02-live'
    const staleDir = 'deliverables/2026-12-02-live-stale'
    const partialDir = 'deliverables/2026-12-02-live-partial'
    for (const target of [dir, staleDir, partialDir]) {
      mkdirSync(join(deskDir, target), { recursive: true })
      writeFileSync(join(deskDir, target, 'README.md'), README)
    }
    saveMatters(dataDir, [
      matter({ matterId: 'mtr-fresh', sessionId: 'session-fresh', status: 'active', pendingQuestion: true }),
      // Answered after the file was written: only real pendingAnsweredAt blocks re-extraction (BUG-280).
      matter({ matterId: 'mtr-answered', sessionId: 'session-answered', status: 'pending_confirm', deliverableDirs: [dir], deliverableState: 'review', pendingItems: [], pendingAnsweredAt: new Date(Date.now() + 5_000).toISOString() }),
      // Updated by background callback WITHOUT pendingAnsweredAt: still re-extracts pending items (BUG-280).
      matter({ matterId: 'mtr-stale', sessionId: 'session-stale', status: 'pending_confirm', deliverableDirs: [staleDir], deliverableState: 'review', pendingItems: [], updatedAt: new Date(Date.now() + 10_000).toISOString() }),
      // BUG-425: a partial answer removes one row; the other answers must survive the pre-answer-delivery
      // suppression window instead of being wiped by an empty re-extraction.
      matter({
        matterId: 'mtr-partial', sessionId: 'session-partial', status: 'pending_confirm', deliverableDirs: [partialDir], deliverableState: 'review',
        pendingItems: [
          { id: 'pi-a', label: '预算档位：A / B', source: 'deliverable' },
          { id: 'pi-b', label: '参加人数上限', source: 'deliverable' },
          { id: 'pi-c', label: '具体出发日期', source: 'deliverable' },
        ],
        pendingAnsweredAt: new Date(Date.now() + 5_000).toISOString(),
      }),
    ])

    const host = await makeHost(dataDir, deskDir)
    const ctx2 = await makeTestCtx(deskDir)
    ctx2.provide('cabinetHost', host)
    const roster = new CabinetRosterService(ctx2)
    roster.reconcileActiveMatters()

    const fresh = host.getMatterById('mtr-fresh')!
    expect(fresh.status).toBe('active')
    expect(fresh.pendingQuestion).toBe(true)
    expect(host.getMatterById('mtr-answered')?.pendingItems ?? []).toEqual([])
    expect((host.getMatterById('mtr-stale')?.pendingItems ?? []).length).toBeGreaterThan(0)
    const partial = host.getMatterById('mtr-partial')!
    expect(partial.pendingItems?.map(item => item.label)).toEqual(['预算档位：A / B', '参加人数上限', '具体出发日期'])
    expect(partial.status).toBe('pending_confirm')
    expect(loadMatters(dataDir).kind).toBe('ok')
  })

  it('BUG-436/439: reconcile drops globs, empty dirs, and bundles owned by another matter', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const sales = 'deliverables/2026-12-01-sales-team-party'
    const barbie = 'deliverables/2026-12-03-barbie-party'
    const team = 'deliverables/2026-12-05-team-halfday-social'
    const empty = 'deliverables/2026-12-04-empty'
    for (const dir of [sales, barbie, team]) {
      mkdirSync(join(deskDir, dir), { recursive: true })
      writeFileSync(join(deskDir, dir, 'README.md'), '# 交付\n\n状态：confirmed\n')
    }
    mkdirSync(join(deskDir, empty), { recursive: true })
    saveMatters(dataDir, [
      matter({ matterId: 'mtr-sales', sessionId: 's-sales', status: 'delivered', createdAt: '2026-12-01T08:00:00.000Z', deliverableDirs: [sales] }),
      matter({ matterId: 'mtr-barbie', sessionId: 's-barbie', status: 'delivered', createdAt: '2026-12-03T08:00:00.000Z', deliverableDirs: [sales, barbie] }),
      matter({ matterId: 'mtr-team', sessionId: 's-team', status: 'delivered', createdAt: '2026-12-05T08:00:00.000Z', deliverableDirs: ['deliverables/*', sales, barbie, team, empty] }),
    ])
    const host = await makeHost(dataDir, deskDir)
    const ctx2 = await makeTestCtx(deskDir)
    ctx2.provide('cabinetHost', host)
    const roster = new CabinetRosterService(ctx2)
    roster.reconcileActiveMatters()

    expect(host.getMatterById('mtr-sales')?.deliverableDirs).toEqual([sales])
    expect(host.getMatterById('mtr-barbie')?.deliverableDirs).toEqual([barbie])
    expect(host.getMatterById('mtr-team')?.deliverableDirs).toEqual([team])
    expect(host.getMatterById('mtr-team')?.deliverableDirs.some(dir => dir.includes('*'))).toBe(false)
    expect(host.getMatterById('mtr-team')?.deliverableDirs).not.toContain(empty)
  })
})

describe('BUG-160 routine projection is single-flight and merge-safe', () => {
  it('creates one native schedule under concurrent syncs and keeps a single scheduleId', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const host = await makeHost(dataDir, deskDir)
    const primary = host.getManifest().seats.find(seat => seat.primary === true)
    expect(primary).toBeDefined()
    host.commitManifest({ ...host.getManifest(), seats: host.getManifest().seats.map(seat => (seat.primary === true ? { ...seat, currentSessionId: 'sess-primary' } : seat)) }, host.getManifest().revision)

    const routine: RoutineSpec = {
      id: 'morning', title: '晨报', prompt: '汇总', trigger: 'schedule', triggerLabel: '每天 08:00',
      schedule: { kind: 'daily', time: '08:00' }, enabled: true,
    }
    saveRoutines(dataDir, [routine])

    let created = 0
    const schedules: Array<{ id: string; title: string; target?: { kind: string; sessionId?: string } }> = []
    const ctx = await makeTestCtx(deskDir)
    ctx.provide('cabinetHost', host)
    ctx.provide('schedule', {
      // A faithful stand-in: a created row IS listed on the next pass, which is what lets the
      // queued re-run converge instead of duplicating.
      list: async () => ({ items: [...schedules], shown: schedules.length, total: schedules.length, limit: 500, offset: 0 }),
      create: async (input: { title?: string; target?: { kind: string; sessionId?: string } }) => {
        created += 1
        await new Promise(resolve => { setTimeout(resolve, 25) })
        const row = { id: `sch-${String(created)}`, title: String(input.title ?? ''), ...(input.target ? { target: input.target } : {}) }
        schedules.push(row)
        return row
      },
      edit: async () => ({}),
    } as never)
    const roster = new CabinetRosterService(ctx)
    await Promise.all([roster.syncRoutineSchedules(), roster.syncRoutineSchedules()])

    expect(created).toBe(1)
    const saved = loadRoutines(dataDir)
    expect(saved.kind).toBe('ok')
    if (saved.kind === 'ok') {
      expect(saved.value).toHaveLength(1)
      expect(saved.value[0]?.scheduleId).toBe('sch-1')
    }
    expect(readFileSync(join(dataDir, 'shared', 'routines.json'), 'utf8')).toContain('sch-1')
    expect(existsSync(join(dataDir, 'shared', 'routines.json.corrupt-1'))).toBe(false)
  })
})
