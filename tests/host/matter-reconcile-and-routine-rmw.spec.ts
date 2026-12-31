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
import { ScheduleId, type ScheduleCatalogEntry, type ScheduleService, type ScheduleTarget } from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import { loadMatters, loadRoutines, saveDispatchRecords, saveMatters, saveRoutines, type DispatchRecord, type MatterRecord, type RoutineSpec } from 'cabinet-core'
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

describe('reconcile keeps what the principal already said (BUG-159)', () => {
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

  it('/439: reconcile drops globs, empty dirs, and bundles owned by another matter', async () => {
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

  it('/452: dispatch ownership & date guard reclaim hijacked dirs, and reconcile purges closed/stale pending rows', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const outdoorDir = 'deliverables/2026-12-01-outdoor-party-procurement'
    const barbieDir = 'deliverables/2026-12-03-barbie-party'
    const bbqDir = 'deliverables/2026-11-29-bbq-party-plan'

    mkdirSync(join(deskDir, outdoorDir), { recursive: true })
    writeFileSync(join(deskDir, outdoorDir, 'README.md'), [
      '# 户外 Party 采购方案',
      '',
      '## 4. 未决事项与状态',
      '- 状态：`delivered`（可直接照买；单价待下单校准）。',
    ].join('\n'))

    mkdirSync(join(deskDir, barbieDir), { recursive: true })
    writeFileSync(join(deskDir, barbieDir, 'README.md'), [
      '# 芭比主题派对策划',
      '',
      '状态：draft',
      '',
      '## 需要你拍板',
      '- 待拍板：P1 形态 A/B（默认 A）',
      '- 已知的口径折衷：可省 300 元',
    ].join('\n'))

    mkdirSync(join(deskDir, bbqDir), { recursive: true })
    writeFileSync(join(deskDir, bbqDir, 'README.md'), [
      '# BBQ 方案',
      '',
      '- ⛔ 关档（2026-12-06）：本方案整体作废，不再执行。',
      '- 状态：`archived`（2026-12-06 关档，不再推进）。',
      '',
      '### 历史未决项（关档前状态，留档）',
      '- 待主人/太太回填：T1 最终人数',
      '- 状态：`for review`',
    ].join('\n'))
    // Primary doc inside the voided bundle still carries historical review wording; README closure must win.
    writeFileSync(join(deskDir, bbqDir, '01-plan.md'), '# BBQ 正文\n\n状态：for review\n\n## 待拍板\n- A 案 vs B 案\n')

    saveMatters(dataDir, [
      matter({
        matterId: 'mtr-outdoor', sessionId: 's-outdoor', status: 'turned',
        createdAt: '2026-11-30T16:18:49.000Z', linkedDispatchIds: ['dsp-outdoor'], deliverableDirs: [],
      }),
      matter({
        matterId: 'mtr-barbie', sessionId: 's-barbie', status: 'pending_confirm', deliverableState: 'draft',
        createdAt: '2026-12-03T12:20:44.000Z', deliverableDirs: [outdoorDir, barbieDir],
        pendingItems: [
          { id: 'pi-old-1', label: '状态：delivered（可直接照买', source: 'deliverable' },
          { id: 'pi-old-2', label: '待补（不填也能照买）：① 实际人数', source: 'deliverable' },
          { id: 'pi-old-3', label: '待拍板：P1 形态 A/B（默认 A）', source: 'deliverable' },
        ],
      }),
      matter({
        matterId: 'mtr-bbq', sessionId: 's-bbq', status: 'pending_confirm', deliverableState: 'review',
        createdAt: '2026-11-29T09:17:27.000Z', deliverableDirs: [bbqDir], pendingQuestion: true,
        pendingItems: [
          { id: 'pi-void', label: '⛔ 关档（2026-12-06）：本方案整体作废，不再执行。', source: 'deliverable' },
          { id: 'pi-old', label: '待主人/太太回填：T1 最终人数', source: 'deliverable' },
        ],
      }),
    ])
    const outdoorDispatch: DispatchRecord = {
      dispatchId: 'dsp-outdoor', fromSeatId: 'chief', fromSessionId: 's-outdoor',
      toSeatId: 'secretary', toDisplayName: '机要秘书', title: '户外采购方案', status: 'done',
      queuedAt: '2026-11-30T16:19:00.000Z', finishedAt: '2026-11-30T16:23:57.000Z',
      matterId: 'mtr-outdoor', deliverableDir: outdoorDir,
    }
    saveDispatchRecords(dataDir, [outdoorDispatch])

    const host = await makeHost(dataDir, deskDir)
    const ctx2 = await makeTestCtx(deskDir)
    ctx2.provide('cabinetHost', host)
    const roster = new CabinetRosterService(ctx2)
    roster.reconcileActiveMatters()

    // BUG-451: mtr-outdoor reclaims its dispatch bundle and reaches delivered; mtr-barbie drops the predating dir.
    const outdoor = host.getMatterById('mtr-outdoor')!
    expect(outdoor.deliverableDirs).toEqual([outdoorDir])
    expect(outdoor.status).toBe('delivered')
    expect(outdoor.pendingItems ?? []).toEqual([])

    const barbie = host.getMatterById('mtr-barbie')!
    expect(barbie.deliverableDirs).toEqual([barbieDir])
    expect(barbie.pendingItems?.map(i => i.label)).toEqual(['待拍板：P1 形态 A/B（默认 A）'])

    // BUG-452: voided BBQ bundle exits pending_confirm with zero pending items and no pendingQuestion.
    const bbq = host.getMatterById('mtr-bbq')!
    expect(bbq.status).toBe('delivered')
    expect(bbq.pendingItems ?? []).toEqual([])
    expect(bbq.pendingQuestion).not.toBe(true)

    // Idempotent second reconcile pass.
    expect(roster.reconcileActiveMatters()).toBe(0)
  })

  it('a mis-stamped dispatch on a later matter cannot steal an earlier matter’s dated bundle', async () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const roiDir = 'deliverables/2026-12-03-rd-cost-roi'
    mkdirSync(join(deskDir, roiDir), { recursive: true })
    writeFileSync(join(deskDir, roiDir, 'README.md'), '# ROI\n\n状态：confirmed\n')

    saveMatters(dataDir, [
      matter({ matterId: 'mtr-old', sessionId: 's-old', status: 'delivered', createdAt: '2026-11-29T09:00:00.000Z', deliverableDirs: [roiDir] }),
      matter({ matterId: 'mtr-new', sessionId: 's-new', status: 'turned', createdAt: '2026-12-05T09:00:00.000Z', deliverableDirs: [] }),
    ])
    saveDispatchRecords(dataDir, [{
      dispatchId: 'dsp-misstamped', fromSeatId: 'chief', fromSessionId: 's-new',
      toSeatId: 'finance', toDisplayName: '财务与数据官', title: '共享设备核算', status: 'done',
      queuedAt: '2026-12-05T09:30:00.000Z', finishedAt: '2026-12-05T09:35:00.000Z',
      matterId: 'mtr-new', deliverableDir: roiDir,
    }])

    const host = await makeHost(dataDir, deskDir)
    const ctx2 = await makeTestCtx(deskDir)
    ctx2.provide('cabinetHost', host)
    const roster = new CabinetRosterService(ctx2)
    roster.reconcileActiveMatters()

    expect(host.getMatterById('mtr-old')?.deliverableDirs).toEqual([roiDir])
    expect(host.getMatterById('mtr-new')?.deliverableDirs).toEqual([])
  })
})

describe('routine projection is single-flight and merge-safe (BUG-160)', () => {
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
    const schedules: ScheduleCatalogEntry[] = []
    const ctx = await makeTestCtx(deskDir)
    ctx.provide('cabinetHost', host)
    const scheduleStub = {
      // A faithful stand-in: a created row IS listed on the next pass, which is what lets the
      // queued re-run converge instead of duplicating.
      list: async () => ({ items: [...schedules], shown: schedules.length, total: schedules.length, limit: 500, offset: 0 }),
      create: async (input) => {
        created += 1
        await new Promise((resolve) => { setTimeout(resolve, 25) })
        const id = ScheduleId(`sch-${String(created)}`)
        const target: ScheduleTarget = input.target?.kind === 'session'
          ? { kind: 'session', sessionId: input.target.sessionId }
          : { kind: 'new_once', sessionId: SessionId('sess-reserved'), create: { cwd: deskDir } }
        const row: ScheduleCatalogEntry = {
          id,
          kind: 'every',
          everySeconds: 3600,
          title: input.title,
          prompt: input.prompt,
          scheduledAt: '2026-12-02T09:00:00.000Z',
          target,
          involvedSessionIds: [],
          status: 'active',
        }
        schedules.push(row)
        return row
      },
      edit: async req => ({ id: req.id, code: 'schedule_not_found' }),
    } satisfies Pick<ScheduleService, 'list' | 'create' | 'edit'>
    const scheduleKey: string = 'schedule'
    ctx.provide(scheduleKey, scheduleStub)
    ctx.provide('workspaceRegistry', {
      archivedSessionIds: [],
      create: async () => ({ id: 'ws-routine-test' }),
    })
    ctx.provide('sessionController', {
      create: async () => ({ sessionId: SessionId('session-routine-test') }),
      rename: async () => ({}),
    })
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
