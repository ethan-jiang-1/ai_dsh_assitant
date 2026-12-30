/**
 * Wave 4 T10/T11 host regressions:
 * - verify_deliverable persists referenced source fingerprints; later source drift invalidates the
 *   host receipt (`receiptStale`, reason「底层引用数据源已变动」).
 * - RoutineCoordinator: orphan `[Routine]` schedule cleanup, failed cross-seat delete blocks a
 *   duplicate, title changes resync, reentry 409, disposed-session settlement, disabled-seat guards
 *   for every trigger, and `findEnabledInboxRoutine` skipping unavailable seats.
 * - DeskInboxWatcher: two-sample stability, canonical relativePath claim keys, persisted seen
 *   ledger across restart/relocation, and `handleGetState` fallback scan when not watching.
 * - `/api` error contract: routine errorCode passthrough, deliverable escaped/invalid/missing
 *   mapping + explicit `?file=` 404, and batch `answer-pending` (answers map, one wake).
 */
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { routineScheduleMatchesSpec, saveRoutines } from 'cabinet-core'
import { DeskInboxWatcher, InboxStabilityGate } from '../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts'
import { handleDeliverable, listDeliverableBundles } from '../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-route.ts'
import { handleMatter, handleRoutine } from '../../packages/dsh-smart-assistant/src/host/routes/workflow-routes.ts'
import { setScheduleActive } from '../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts'
import type { MatterRecord } from '../../packages/dsh-smart-assistant/src/core/types.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

function jsonRequest(body: Record<string, unknown>): Request {
  return new Request('http://local/api/cabinet', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('Wave 4 host receipt source drift (B4-P1-2)', () => {
  it('verify_deliverable persists sourceFingerprints and source drift invalidates the receipt', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error(resolved.error.message)

    const sourceDir = join(h.deskDir, 'sources')
    mkdirSync(sourceDir, { recursive: true })
    const sourcePath = join(sourceDir, 'q3.csv')
    const sourceText = 'metric,value\nrev,1300\n'
    writeFileSync(sourcePath, sourceText, 'utf8')
    const dir = join(h.deskDir, 'deliverables', 'wave4-source-drift')
    mkdirSync(dir, { recursive: true })
    const markdown = '# 报告\n\n营收 1,300 万。\n'
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')

    const res = await executeSingleTool(h.ctx, {
      callId: ToolCallId('wave4-src-verify'),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/wave4-source-drift/README.md',
        figures: [{ label: '营收', value: 13_000_000, script: '10000000+3000000' }],
        source_fingerprints: [{ path: 'sources/q3.csv', mtimeMs: statSync(sourcePath).mtimeMs, sha256: sha256(sourceText) }],
      },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect((res.value as { ok: boolean }).ok).toBe(true)

    const ledger = JSON.parse(readFileSync(
      join(h.host.dataDir, 'shared', 'verification-receipts.json'),
      'utf8',
    )) as Record<string, { readonly sourceFingerprints?: ReadonlyArray<{ path: string; sha256: string; workspaceRoot?: string }> }>
    const receiptSources = ledger['deliverables/wave4-source-drift::README.md']?.sourceFingerprints ?? []
    expect(receiptSources).toHaveLength(1)
    expect(receiptSources[0]).toMatchObject({ path: 'sources/q3.csv', sha256: sha256(sourceText) })
    expect(receiptSources[0]?.workspaceRoot).toBeTruthy()

    const before = listDeliverableBundles(h.host.dataDir, h.host.deskDir, h.host.getManifest().seats)
    expect(before.find(item => item.dir === 'deliverables/wave4-source-drift')?.verified).toBe(true)

    writeFileSync(sourcePath, 'metric,value\nrev,9999\n', 'utf8')
    const after = listDeliverableBundles(h.host.dataDir, h.host.deskDir, h.host.getManifest().seats)
    const drifted = after.find(item => item.dir === 'deliverables/wave4-source-drift')
    expect(drifted?.verified).toBe(false)
    expect(drifted?.verificationTrust).toBe('seat-declared')
    expect(drifted?.receiptStale).toBe(true)

    const deliv = handleDeliverable(
      h.host,
      new Request('http://local/api/cabinet.deliverable?dir=deliverables/wave4-source-drift'),
    )
    const body = await deliv.json() as {
      verification?: { trust?: string; trustReason?: string; receiptStale?: boolean }
      attribution?: { receiptStale?: boolean }
    }
    expect(body.verification?.trust).toBe('seat-declared')
    expect(body.verification?.receiptStale).toBe(true)
    expect(body.verification?.trustReason).toBe('底层引用数据源已变动')
    expect(body.attribution?.receiptStale).toBe(true)
  }, 30_000)
})

describe('Wave 4 RoutineCoordinator (B4-P1-4 / B4-P1-5)', () => {
  it('includes the title in the native schedule match (renamed routine resyncs)', () => {
    const routine = {
      id: 'rtn-title', title: '新标题', prompt: '执行', trigger: 'schedule' as const,
      triggerLabel: '每天 09:00', schedule: { kind: 'daily' as const, time: '09:00' }, enabled: true,
    }
    const row = { title: '[Routine] 旧标题', prompt: '执行', kind: 'daily', time: '09:00:00' }
    expect(routineScheduleMatchesSpec(row, routine)).toBe(false)
    expect(routineScheduleMatchesSpec({ ...row, title: '[Routine] 新标题' }, routine)).toBe(true)
  })

  it('prunes orphan [Routine] schedules on unknown sessions while leaving user schedules alone', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const daily = { kind: 'daily' as const, daily: { time: '09:00:00', time_zone: 'Asia/Shanghai' } }
    // A live session that is NOT any seat's currentSessionId stands in for a deleted/rotated seat.
    const created = await h.ctx.sessionController.create({ cwd: h.deskDir, agentPreset: 'cabinet-general' })
    const orphanSid = SessionId(String(created.sessionId))
    const orphan = await h.ctx.schedule.create({
      title: '[Routine] 孤儿例程', prompt: '旧提示词', timing: daily,
      target: { kind: 'session', sessionId: orphanSid },
    })
    const userSchedule = await h.ctx.schedule.create({
      title: '用户的普通提醒', prompt: '看一眼', timing: daily,
      target: { kind: 'session', sessionId: orphanSid },
    })
    await h.roster!.syncRoutineSchedules()
    const page = await h.ctx.schedule.list({ limit: 500 })
    expect(page.items.some(row => String(row.id) === String(orphan.id))).toBe(false)
    expect(page.items.some(row => String(row.id) === String(userSchedule.id))).toBe(true)
  }, 30_000)

  it('blocks creating a duplicate when deleting the previous-session row fails', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const other = h.host.getManifest().seats.find(s => s.id !== primary.id && s.disabled !== true)!
    await h.roster!.createRoutine({
      id: 'rtn-cross-seat', title: '跨席转移例程', prompt: '执行', trigger: 'schedule',
      triggerLabel: '每天 09:00', schedule: { kind: 'daily', time: '09:00' }, seatId: primary.id, enabled: true,
    })
    saveRoutines(h.dataDir, h.roster!.getRoutines().map(r => (
      r.id === 'rtn-cross-seat' ? { ...r, seatId: other.id } : r
    )))
    const origEdit = h.ctx.schedule.edit.bind(h.ctx.schedule)
    h.ctx.schedule.edit = (async (req: Parameters<typeof origEdit>[0]) => {
      if ((req as { action?: string }).action === 'delete') throw new Error('injected delete failure')
      return origEdit(req)
    })
    try {
      const errors = await h.roster!.syncRoutineSchedules()
      expect(errors.has('rtn-cross-seat')).toBe(true)
      const rows = (await h.ctx.schedule.list({ limit: 500 })).items.filter(row => row.title === '[Routine] 跨席转移例程')
      expect(rows).toHaveLength(1)
      expect(String(rows[0]?.id)).toBe(h.roster!.getRoutines().find(r => r.id === 'rtn-cross-seat')?.scheduleId)
    } finally {
      h.ctx.schedule.edit = origEdit
    }
    await h.roster!.syncRoutineSchedules()
    const afterRecovery = (await h.ctx.schedule.list({ limit: 500 })).items.filter(row => row.title === '[Routine] 跨席转移例程')
    expect(afterRecovery).toHaveLength(1)
  }, 30_000)

  it('rejects same-routine reentry with 409 and settles pending runs on agent/disposed', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    await h.roster!.createRoutine({
      id: 'wave4-manual', title: 'Wave4 手动例程', prompt: '执行', trigger: 'manual',
      triggerLabel: '手动触发', enabled: false,
    })
    // Two same-tick calls must not both pass the pre-check before the first run registers: the
    // reservation is synchronous, so exactly one runs and the other gets 409 (B4-P1-5).
    const outcomes = await Promise.allSettled([
      h.roster!.runRoutineNow('wave4-manual'),
      h.roster!.runRoutineNow('wave4-manual'),
    ])
    const fulfilled: unknown[] = []
    const rejected: unknown[] = []
    for (const o of outcomes) {
      if (o.status === 'fulfilled') fulfilled.push(o.value)
      else rejected.push(o.reason)
    }
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]).toMatchObject({ status: 409 })
    const first = fulfilled[0] as Awaited<ReturnType<NonNullable<typeof h.roster>['runRoutineNow']>>
    const sid = first.sessionId!
    expect(sid).toBeTruthy()
    expect(h.roster!.getRoutines().find(r => r.id === 'wave4-manual')?.lastStatus).toBe('running')

    // roster-bridge forwards `agent/disposed` to the routine coordinator; the stuck `running`
    // row settles to error instead of blocking reentry forever.
    h.ctx.emit('agent/disposed', { agent: { id: SessionId(sid) } as Agent })
    const settled = h.roster!.getRoutines().find(r => r.id === 'wave4-manual')
    expect(settled?.lastStatus).toBe('error')
    expect(settled?.lastSummary ?? '').toContain('会话已销毁')
  }, 30_000)

  it('forbids enabling a desk-inbox routine on a disabled seat and skips unusable inbox routines', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const manifest = h.host.getManifest()
    const primary = manifest.seats.find(s => s.primary === true)!
    const other = manifest.seats.find(s => s.id !== primary.id && s.disabled !== true)!
    await h.roster!.toggleSeatDisabled({ seatId: other.id })
    expect(h.host.getSeatById(other.id)?.disabled).toBe(true)

    await h.roster!.createRoutine({
      id: 'rtn-inbox-disabled', title: '停用席收件箱例程', prompt: '分诊', trigger: 'desk-inbox',
      triggerLabel: '收件箱新文件', seatId: other.id, enabled: false,
    })
    await expect(h.roster!.toggleRoutine('rtn-inbox-disabled', true)).rejects.toMatchObject({ status: 422 })

    saveRoutines(h.dataDir, [
      {
        id: 'inbox-bad-seat', title: '坏席位收件箱', prompt: '分诊', trigger: 'desk-inbox',
        triggerLabel: '收件箱新文件', seatId: other.id, enabled: true,
      },
      {
        id: 'inbox-primary-fallback', title: '主理人收件箱', prompt: '分诊', trigger: 'desk-inbox',
        triggerLabel: '收件箱新文件', seatId: primary.id, enabled: true,
      },
    ])
    expect(h.roster!.findEnabledInboxRoutine()?.id).toBe('inbox-primary-fallback')
    saveRoutines(h.dataDir, [{
      id: 'inbox-bad-seat', title: '坏席位收件箱', prompt: '分诊', trigger: 'desk-inbox',
      triggerLabel: '收件箱新文件', seatId: other.id, enabled: true,
    }])
    expect(h.roster!.findEnabledInboxRoutine()).toBeUndefined()
  }, 30_000)

  it('setScheduleActive surfaces backend errors instead of reporting success', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    await expect(setScheduleActive(h.ctx.schedule, 'sched-wave4-missing', true)).rejects.toThrow()
  }, 30_000)
})

describe('Wave 4 DeskInboxWatcher + state fallback (B4-P1-6)', () => {
  it('two-sample stability gate accepts only equal consecutive (size, mtimeMs) samples', () => {
    const gate = new InboxStabilityGate()
    expect(gate.observe('a.csv', { size: 4, mtimeMs: 1 })).toBe('changed')
    expect(gate.observe('a.csv', { size: 8, mtimeMs: 2 })).toBe('changed')
    expect(gate.observe('a.csv', { size: 8, mtimeMs: 2 })).toBe('stable')
    // A third observation after "stable" starts a fresh pair.
    expect(gate.observe('a.csv', { size: 8, mtimeMs: 2 })).toBe('changed')
    expect(gate.observe('a.csv', undefined)).toBe('removed')
  })

  it('watcher waits for two stable samples before emitting a new arrival', async () => {
    const root = tempRoot('wave4-inbox-stable-')
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'inbox'), { recursive: true })
    const watcher = new DeskInboxWatcher(desk, {
      dataDir: join(root, 'cabinet'), debounceMs: 40, stabilityMs: 100,
    })
    // fs.watch event delivery is best-effort in sandboxed CI; drive the same stability entry point
    // the watch callback schedules so the two-sample contract is deterministic.
    const feedSample = (fileName: string): void => {
      const fn = Reflect.get(watcher, 'sampleForStability') as ((name: string) => void) | undefined
      expect(fn).toBeTypeOf('function')
      Reflect.apply(fn!, watcher, [fileName])
    }
    try {
      const path = join(desk, 'inbox', 'big.csv')
      writeFileSync(path, 'a,1\n', 'utf8')
      feedSample('big.csv')
      await sleep(30)
      expect(watcher.getNewArrivals()).toHaveLength(0)
      appendFileSync(path, 'b,2\n', 'utf8')
      feedSample('big.csv')
      expect(watcher.getNewArrivals()).toHaveLength(0)
      await vi.waitFor(() => {
        expect(watcher.getNewArrivals()).toHaveLength(1)
      }, { timeout: 3000, interval: 25 })
      expect(watcher.getNewArrivals()[0]?.sizeBytes).toBe(readFileSync(path).length)
    } finally {
      watcher.dispose()
    }
  })

  it('keys in-flight claims by canonical relativePath', () => {
    const root = tempRoot('wave4-inbox-claim-')
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'inbox'), { recursive: true })
    writeFileSync(join(desk, 'inbox', 'claim.csv'), 'a,1\n', 'utf8')
    const watcher = new DeskInboxWatcher(desk, { dataDir: join(root, 'cabinet') })
    try {
      watcher.scanNow()
      const arrival = watcher.getNewArrivals()[0]!
      expect(watcher.tryClaimArrival(arrival.id)).toBe(true)
      expect(watcher.tryClaimArrival(arrival.relativePath)).toBe(false)
      expect(watcher.tryClaimArrival('./inbox/claim.csv')).toBe(false)
      expect(watcher.tryClaimArrival('inbox/other.csv')).toBe(true)
      watcher.releaseArrival(arrival.id)
      expect(watcher.tryClaimArrival(arrival.relativePath)).toBe(true)
    } finally {
      watcher.dispose()
    }
  })

  it('persists settled fingerprints across restart and relocation while keeping unprocessed files', async () => {
    const root = tempRoot('wave4-inbox-persist-')
    const dataDir = join(root, 'cabinet')
    mkdirSync(join(dataDir, 'shared'), { recursive: true })
    const deskA = join(root, 'desk-a')
    mkdirSync(join(deskA, 'inbox'), { recursive: true })
    writeFileSync(join(deskA, 'inbox', 'processed.csv'), 'done,1\n', 'utf8')
    writeFileSync(join(deskA, 'inbox', 'pending.csv'), 'todo,2\n', 'utf8')

    const first = new DeskInboxWatcher(deskA, { dataDir })
    // Initial scans also wait for the two-sample stability gate now.
    await vi.waitFor(() => {
      expect(first.getNewArrivals().find(a => a.fileName === 'processed.csv')).toBeDefined()
    }, { timeout: 2_000 })
    const processed = first.getNewArrivals().find(a => a.fileName === 'processed.csv')
    expect(processed).toBeDefined()
    expect(first.dismiss(processed!.id)).toBe(true)
    const ledgerPath = join(dataDir, 'shared', 'inbox-seen.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) as { entries: Array<{ fileName: string }> }
    expect(ledger.entries.map(e => e.fileName)).toEqual(['processed.csv'])
    first.dispose()

    // Simulate restart + desk relocation: fresh watcher on a copied desk (new mtimes, same contents).
    const deskB = join(root, 'desk-b')
    mkdirSync(join(deskB, 'inbox'), { recursive: true })
    copyFileSync(join(deskA, 'inbox', 'processed.csv'), join(deskB, 'inbox', 'processed.csv'))
    copyFileSync(join(deskA, 'inbox', 'pending.csv'), join(deskB, 'inbox', 'pending.csv'))
    const second = new DeskInboxWatcher(deskB, { dataDir })
    try {
      await vi.waitFor(() => {
        expect(second.getNewArrivals().map(a => a.fileName)).toEqual(['pending.csv'])
      }, { timeout: 2_000 })
    } finally {
      second.dispose()
    }
  })

  it('rescans the inbox from handleGetState when the watcher is not running', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const watching = vi.spyOn(h.roster!, 'isInboxWatching').mockReturnValue(false)
    const scan = vi.spyOn(h.roster!, 'scanInboxNow')
    try {
      await handleGetState(h.ctx, h.host, h.roster!)
      expect(scan).toHaveBeenCalledTimes(1)
    } finally {
      watching.mockRestore()
      scan.mockRestore()
    }
  }, 30_000)
})

describe('Wave 4 /api error contract + batch answer-pending (B4-P2-1)', () => {
  it('maps deliverable escaped/invalid/missing and explicit missing ?file= to explicit statuses', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const outside = tempRoot('wave4-outside-')
    mkdirSync(join(h.deskDir, 'deliverables'), { recursive: true })
    symlinkSync(outside, join(h.deskDir, 'deliverables', 'escape'))
    const bundle = join(h.deskDir, 'deliverables', 'wave4-errors')
    mkdirSync(bundle, { recursive: true })
    writeFileSync(join(bundle, 'README.md'), '# 错误契约\n', 'utf8')

    const get = (query: string) => handleDeliverable(h.host, new Request(`http://local/api/cabinet.deliverable?${query}`))
    expect(get('dir=deliverables/escape').status).toBe(403)
    expect(get('dir=deliverables').status).toBe(400)
    const missing = get('dir=deliverables/does-not-exist')
    expect(missing.status).toBe(404)
    expect((await missing.json() as { errorCode?: string }).errorCode).toBe('not_found')

    const explicitMissing = get('dir=deliverables/wave4-errors&file=missing.md')
    expect(explicitMissing.status).toBe(404)
    const explicitBody = await explicitMissing.json() as { ok?: boolean; errorCode?: string; reason?: string }
    expect(explicitBody.ok).toBe(false)
    expect(explicitBody.errorCode).toBe('not_found')
    expect(explicitBody.reason).toContain('missing.md')
  }, 30_000)

  it('preserves routine errorCode through the route error envelope', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const res = await handleRoutine(h.roster!, jsonRequest({
      action: 'create', id: 'wave4-bad-seat', title: '坏席位', prompt: 'x', trigger: 'manual', seatId: 'no-such-seat',
    }))
    expect(res.status).toBe(404)
    const body = await res.json() as { ok?: boolean; errorCode?: string; error?: string }
    expect(body.ok).toBe(false)
    expect(body.errorCode).toBe('not_found')
    expect(body.error).toContain('no-such-seat')
  }, 30_000)

  it('applies batch answers and clears all pending items in ONE request with one wake', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const createdRes = await handleMatter(h.host, h.roster!, jsonRequest({
      action: 'create', title: 'Wave4 批量待决', brief: '批量测试', originSessionId: primary.currentSessionId,
    }))
    expect(createdRes.status).toBe(200)
    const created = await createdRes.json() as { matter: MatterRecord; ok: boolean }
    const matterId = created.matter.matterId
    const seeded = seedTestMatter(h.host, {
      ...h.host.getMatterById(matterId)!,
      status: 'pending_confirm',
      pendingQuestion: true,
      pendingItems: [
        { id: 'pi-a', label: '预算档位', source: 'deliverable' },
        { id: 'pi-b', label: '交付日期', source: 'deliverable' },
      ],
    })
    expect(seeded.pendingItems).toHaveLength(2)
    const sid = seeded.sessionId

    // Spy on the resolved agent's followup BEFORE answering so `one wake` is observable.
    const resolvedAgent = await h.ctx.sessionController.resolveAgent(SessionId(sid))
    if ('error' in resolvedAgent) throw new Error(resolvedAgent.error.message)
    const followupSpy = vi.spyOn(resolvedAgent.agent, 'followup')

    // An unknown item id fails closed and leaves the matter untouched.
    const unknown = await handleMatter(h.host, h.roster!, jsonRequest({
      action: 'answer-pending', matterId, answers: { 'pi-nope': 'x' },
    }))
    expect(unknown.status).toBe(404)
    expect(h.host.getMatterById(matterId)?.pendingItems).toHaveLength(2)

    // Batch answers: typed answer for pi-a, default plan for omitted pi-b, cleared in one plan.
    const res = await handleMatter(h.host, h.roster!, jsonRequest({
      action: 'answer-pending', matterId, answers: { 'pi-a': 'A 档 8,000' },
    }))
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; matter: MatterRecord }
    expect(body.matter.pendingItems).toEqual([])
    expect(body.matter.pendingQuestion).toBe(false)

    // Exactly ONE wake for the whole batch, carrying the typed answer and the default phrase.
    expect(followupSpy).toHaveBeenCalledTimes(1)
    const text = JSON.stringify(followupSpy.mock.calls[0]?.[0] ?? {})
    expect(text).toContain('专事待决项回复')
    expect(text).toContain('A 档 8,000')
    expect(text).toContain('按你的建议默认方案处理')
    expect(text).toContain('交付日期')
  }, 30_000)

  it('keeps single itemId/answer semantics intact (one row cleared, others remain)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const createdRes = await handleMatter(h.host, h.roster!, jsonRequest({
      action: 'create', title: 'Wave4 单项待决', brief: '单项测试', originSessionId: primary.currentSessionId,
    }))
    const created = await createdRes.json() as { matter: MatterRecord }
    const matterId = created.matter.matterId
    seedTestMatter(h.host, {
      ...h.host.getMatterById(matterId)!,
      status: 'pending_confirm',
      pendingQuestion: true,
      pendingItems: [
        { id: 'pi-a', label: '预算档位', source: 'deliverable' },
        { id: 'pi-b', label: '交付日期', source: 'deliverable' },
      ],
    })
    const res = await handleMatter(h.host, h.roster!, jsonRequest({
      action: 'answer-pending', matterId, itemId: 'pi-a', answer: '只回答这一条',
    }))
    expect(res.status).toBe(200)
    const body = await res.json() as { matter: MatterRecord }
    expect(body.matter.pendingItems?.map(item => item.id)).toEqual(['pi-b'])
    expect(body.matter.pendingQuestion).toBe(true)
  }, 30_000)
})

describe('Wave 4 production scanInboxNow stability gate (B4-P1-6)', () => {
  it('does not emit an arrival on the first production scan; it appears only after stable samples', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const inbox = join(h.deskDir, 'inbox')
    mkdirSync(inbox, { recursive: true })
    writeFileSync(join(inbox, 'stable.csv'), 'a,b\n1,2\n', 'utf8')

    h.roster!.scanInboxNow()
    expect(h.roster!.getInboxArrivals().some(a => a.fileName === 'stable.csv')).toBe(false)
    await vi.waitFor(() => {
      expect(h.roster!.getInboxArrivals().some(a => a.fileName === 'stable.csv')).toBe(true)
    }, { timeout: 3_000 })
  }, 30_000)
})

describe('Wave 4 archiveWarning surfacing (T12 host-sole archive)', () => {
  it('returns archiveWarning when the native workspace archive call fails', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const matter = seedTestMatter(h.host, {
      matterId: 'mtr-archive-warning',
      title: '归档告警',
      status: 'active',
      originSessionId: primary.currentSessionId!,
      sessionId: 'sess-archive-warning',
      summary: 'test',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
      deskDir: h.deskDir,
    })
    const wsReg = h.ctx.workspaceRegistry
    const origArchive = wsReg.archiveSession.bind(wsReg)
    wsReg.archiveSession = async () => { throw new Error('injected archive boom') }
    try {
      const closed = await h.roster!.closeAndArchiveMatter(matter.matterId)
      expect(closed.status).toBe('archived')
      expect(closed.archiveWarning).toContain('injected archive boom')
    } finally {
      wsReg.archiveSession = origArchive
    }
  }, 30_000)
})
