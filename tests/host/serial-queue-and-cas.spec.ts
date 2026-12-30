/**
 * Rung 2 unit & lifecycle invariants for `KeyedSerialQueue` and `CabinetHostService.drainWrites` (S-C2a).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import { DeskInboxWatcher } from '../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-shared.ts'
import { isRevisionConflictError, routeErrorResponse } from '../../packages/dsh-smart-assistant/src/host/routes/shared.ts'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-route.ts'
import { handleDispatch, handleMatter } from '../../packages/dsh-smart-assistant/src/host/routes/workflow-routes.ts'
import { KeyedSerialQueue } from '../../packages/dsh-smart-assistant/src/host/serial-queue.ts'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/host/service.ts'
import { loadCabinetManifest } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const tempDirs: string[] = []
const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('KeyedSerialQueue', () => {
  it('runs same-key tasks FIFO, isolates rejections, allows cross-key concurrency, and auto-prunes idle keys', async () => {
    const queue = new KeyedSerialQueue()
    const order: string[] = []
    let releaseA1!: () => void
    const a1Gate = new Promise<void>((resolve) => { releaseA1 = resolve })
    let releaseB1!: () => void
    const b1Gate = new Promise<void>((resolve) => { releaseB1 = resolve })

    const pA1 = queue.run('k:a', async () => {
      order.push('a1:start')
      await a1Gate
      order.push('a1:throw')
      throw new Error('boom-a1')
    })
    const pA2 = queue.run('k:a', async () => {
      order.push('a2:run')
      return 'ok-a2'
    })
    const pB1 = queue.run('k:b', async () => {
      order.push('b1:start')
      await b1Gate
      order.push('b1:done')
      return 'ok-b1'
    })

    await vi.waitFor(() => {
      expect(order).toContain('a1:start')
      expect(order).toContain('b1:start')
    })
    expect(order).not.toContain('a2:run')
    expect(queue.pendingCount).toBe(3)

    releaseB1()
    await expect(pB1).resolves.toBe('ok-b1')
    expect(order).toContain('b1:done')
    expect(order).not.toContain('a2:run')

    releaseA1()
    await expect(pA1).rejects.toThrow('boom-a1')
    await expect(pA2).resolves.toBe('ok-a2')
    expect(order).toEqual(['a1:start', 'b1:start', 'b1:done', 'a1:throw', 'a2:run'])

    await vi.waitFor(() => { expect(queue.pendingCount).toBe(0) })
  })

  it('drains prefix-matched tasks including follow-up tasks enqueued mid-drain', async () => {
    const queue = new KeyedSerialQueue()
    const events: string[] = []
    let releaseSlow!: () => void
    const slowGate = new Promise<void>((resolve) => { releaseSlow = resolve })

    void queue.run('other:x', async () => {
      events.push('other:start')
      await slowGate
      events.push('other:end')
    })
    void queue.run('matters:all', async () => {
      events.push('m1')
      await Promise.resolve()
      void queue.run('matters:archive-sync', async () => {
        await Promise.resolve()
        events.push('m2')
      })
    })

    await queue.drain('matters:')
    expect(events).toContain('m1')
    expect(events).toContain('m2')
    expect(events).not.toContain('other:end')

    releaseSlow()
    await queue.drain()
    expect(events).toContain('other:end')
    expect(queue.pendingCount).toBe(0)
  })

  it('bounds drain() on maxPasses and isolates synchronous throws', async () => {
    const queue = new KeyedSerialQueue()
    await expect(queue.run('sync', () => { throw new Error('sync-boom') })).rejects.toThrow('sync-boom')
    await expect(queue.run('sync', () => 'recovered')).resolves.toBe('recovered')

    let waves = 0
    const enqueueNext = (): void => {
      waves += 1
      if (waves < 10) {
        void queue.run('loop:k', async () => {
          await Promise.resolve()
          enqueueNext()
        })
      }
    }
    enqueueNext()
    await queue.drain('loop:', 2)
    expect(waves).toBeLessThan(10)
    await queue.drain('loop:', 20)
    expect(waves).toBe(10)
    expect(queue.pendingCount).toBe(0)
  })
})

describe('CabinetHostService drainWrites, replaceMattersProjection, errorCode, and inbox claim', () => {
  it('drainWrites warns on timeout and skips a second default-timeout hang during host teardown', async () => {
    const prevHome = process.env.DSH_HOME
    const root = mkTmpDir('vitest', 'serial-timeout-')
    tempDirs.push(root)
    const home = mkdtempSync(join(root, 'home-'))
    process.env.DSH_HOME = home
    const warnings: string[] = []
    try {
      const ctx = new Context()
      const off = ctx.logger.exporter({
        export(msg) {
          if (msg.type === 'warn') warnings.push((Array.isArray(msg.args) ? msg.args.map(String) : []).join(' '))
        },
      })
      const host = new CabinetHostService(ctx, { dataDir: join(home, 'cabinet') })
      let release!: () => void
      const hung = new Promise<void>((resolve) => { release = resolve })
      void host.writeQueue.run('hang:1', () => hung)

      await host.drainWrites({ timeoutMs: 40 })
      expect(warnings.some(w => w.includes('drainWrites timed out after 40ms'))).toBe(true)

      const started = Date.now()
      await host.drainWrites()
      expect(Date.now() - started).toBeLessThan(500)

      release()
      await host.drainWrites()
      await ctx.fiber.dispose()
      await off()
    } finally {
      if (prevHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevHome
    }
  })

  it('replaceMattersProjection preserves dispatch-backed bindings, prunes matter-only bindings, and drops stale snapshots', async () => {
    const prevHome = process.env.DSH_HOME
    const root = mkTmpDir('vitest', 'serial-proj-')
    tempDirs.push(root)
    const home = mkdtempSync(join(root, 'home-'))
    process.env.DSH_HOME = home
    try {
      const ctx = new Context()
      const host = new CabinetHostService(ctx, { dataDir: join(home, 'cabinet') })
      host.bindSubagentSeat('child-dispatch', 'research', 'mtr-1')
      host.getOrFreezeSnapshot('child-dispatch', 'research', () => 'snap-dispatch')
      host.getOrFreezeSnapshot('child-matter-only', 'finance', () => 'snap-matter-only')

      host.replaceMattersProjection([{
        matterId: 'mtr-1',
        title: 'M1',
        originSessionId: 'origin',
        sessionId: 'sess-m1',
        status: 'active',
        createdAt: '2026-12-28T00:00:00.000Z',
        updatedAt: '2026-12-28T00:00:00.000Z',
        linkedDispatchIds: [],
        deliverableDirs: [],
        specialistChildren: {
          research: 'child-dispatch',
          finance: 'child-matter-only',
        },
      }])

      host.replaceMattersProjection([])
      expect(host.getSubagentSeatBinding('child-dispatch')).toEqual({ seatId: 'research', matterId: 'mtr-1' })
      expect(host.getSubagentSeatBinding('child-matter-only')).toBeUndefined()
      expect(host.getOrFreezeSnapshot('child-matter-only', 'finance', () => 'rebuilt')).toBe('rebuilt')
      await ctx.fiber.dispose()
    } finally {
      if (prevHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevHome
    }
  })

  it('routeErrorResponse prefers explicit CabinetDomainError.errorCode and DeskInboxWatcher preserves claims across rebind', async () => {
    const errRes = routeErrorResponse(new CabinetDomainError('CONFLICT', 409, 'busy', 'seat_busy'))
    expect(errRes.status).toBe(409)
    await expect(errRes.json()).resolves.toEqual({ ok: false, errorCode: 'seat_busy', error: 'busy' })

    const fallbackRes = routeErrorResponse(new CabinetDomainError('NOT_FOUND', 404, 'missing'))
    await expect(fallbackRes.json()).resolves.toEqual({ ok: false, errorCode: 'not_found', error: 'missing' })

    // Built-bundle/HMR duplicate classes fail `instanceof`; the public shape still maps.
    const crossBundleRes = routeErrorResponse({
      name: 'CabinetDomainError',
      code: 'CONFLICT',
      status: 409,
      message: 'rotate first',
      errorCode: 'rotation_required',
    })
    await expect(crossBundleRes.json()).resolves.toEqual({
      ok: false,
      errorCode: 'rotation_required',
      error: 'rotate first',
    })
    expect(isRevisionConflictError({ name: 'RevisionConflictError', message: 'stale', expected: 1, actual: 2 })).toBe(true)
    expect(isRevisionConflictError(new Error('ordinary'))).toBe(false)

    const root = mkTmpDir('vitest', 'serial-inbox-')
    tempDirs.push(root)
    const deskA = mkdtempSync(join(root, 'desk-a-'))
    const deskB = mkdtempSync(join(root, 'desk-b-'))
    const watcher = new DeskInboxWatcher(deskA)
    try {
      expect(watcher.tryClaimArrival('inb-1')).toBe(true)
      expect(watcher.tryClaimArrival('inb-1')).toBe(false)
      watcher.rebind(deskB)
      expect(watcher.tryClaimArrival('inb-1')).toBe(false)
      watcher.releaseArrival('inb-1')
      expect(watcher.tryClaimArrival('inb-1')).toBe(true)
    } finally {
      watcher.dispose()
    }
  })
})

describe('S-C2b: read-only GET state, corrupt matters events, and fail-loud dispatch CAS', () => {
  it('GET /api/cabinet.state has zero write/reconcile/scan side effects yet projects repaired matters.json (BUG-1099)', async () => {
    const h = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: { 'shared/matters.json': '{ corrupt' },
    })
    harnesses.push(h)
    const reloadSpy = vi.spyOn(h.host, 'reloadMattersAndBindings')
    const scanSpy = vi.spyOn(h.roster!, 'scanInboxNow')
    const reconcileSpy = vi.spyOn(h.roster!, 'reconcileActiveMatters')

    const res1 = await handleGetState(h.ctx, h.host, h.roster!)
    const j1 = await res1.json() as { matters?: unknown[]; mattersError?: boolean }
    expect(j1.mattersError).toBe(true)
    expect(j1.matters).toEqual([])
    expect(readFileSync(join(h.dataDir, 'shared', 'matters.json'), 'utf8')).toBe('{ corrupt')

    const repaired = [{
      matterId: 'mtr-get-pure',
      title: '纯只读投影',
      originSessionId: 'chief',
      sessionId: 'sess-get-pure',
      status: 'active',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
    }]
    writeFileSync(join(h.dataDir, 'shared', 'matters.json'), JSON.stringify(repaired), 'utf8')

    const res2 = await handleGetState(h.ctx, h.host, h.roster!)
    const j2 = await res2.json() as { matters?: Array<{ matterId: string }>; mattersError?: boolean }
    expect(j2.mattersError).toBeUndefined()
    expect(j2.matters?.map(m => m.matterId)).toEqual(['mtr-get-pure'])
    expect(h.host.getMatterById('mtr-get-pure')).toBeUndefined()
    const mtimeBefore = statSync(join(h.dataDir, 'shared', 'matters.json')).mtimeMs
    const res3 = await handleGetState(h.ctx, h.host, h.roster!)
    expect(res3.status).toBe(200)
    expect(statSync(join(h.dataDir, 'shared', 'matters.json')).mtimeMs).toBe(mtimeBefore)
    expect(reloadSpy).not.toHaveBeenCalled()
    expect(scanSpy).not.toHaveBeenCalled()
    expect(reconcileSpy).not.toHaveBeenCalled()

    // Explicit rehydrate reloads host projection; close-and-archive also works via disk fallback (zero 404 ghost).
    const rehydrateRes = await handleMatter(h.host, h.roster!, new Request('http://127.0.0.1/api/cabinet.matter', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'rehydrate' }),
    }))
    expect(rehydrateRes.status).toBe(200)
    expect(h.host.getMatterById('mtr-get-pure')?.matterId).toBe('mtr-get-pure')

    // Strict reconcile route rejects corrupt matters.json with 409 matters_corrupt.
    writeFileSync(join(h.dataDir, 'shared', 'matters.json'), '{ corrupt', 'utf8')
    const badReconcile = await handleMatter(h.host, h.roster!, new Request('http://127.0.0.1/api/cabinet.matter', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'reconcile' }),
    }))
    expect(badReconcile.status).toBe(409)
    await expect(badReconcile.json()).resolves.toMatchObject({ ok: false, errorCode: 'matters_corrupt' })
  }, 30_000)

  it('answerMatterPendingItems does not leak pendingMatterTurnSids when mutateMatter throws', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await h.roster!.openMatter({ title: '失败不泄漏', brief: '验证 pendingMatterTurnSids 清理', originSessionId: primarySid })
    seedTestMatter(h.host, {
      ...opened.matter,
      status: 'pending_confirm',
      pendingQuestion: true,
      pendingItems: [{ id: 'pi-leak-1', label: '确认项', source: 'reply' }],
    })
    const mattersCoord = Reflect.get(h.roster!, 'matters') as { pendingMatterTurnSids: Set<string> }
    mattersCoord.pendingMatterTurnSids.delete(opened.matter.sessionId)
    expect(mattersCoord.pendingMatterTurnSids.has(opened.matter.sessionId)).toBe(false)
    writeFileSync(join(h.dataDir, 'shared', 'matters.json'), '{ corrupt', 'utf8')
    await expect(h.roster!.answerMatterPendingItems({ matterId: opened.matter.matterId, itemId: 'pi-leak-1', answer: '确认' }))
      .rejects.toMatchObject({ status: 409, errorCode: 'matters_corrupt' })
    expect(mattersCoord.pendingMatterTurnSids.has(opened.matter.sessionId)).toBe(false)
  }, 30_000)

  it('logs corrupt matters.json errors on session/event without throwing or overwriting corrupt bytes', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const matterAgent = await h.createAgent({ sessionId: 'sess-corrupt-ev', cwd: h.deskDir, presetId: 'cabinet-general' })
    seedTestMatter(h.host, {
      matterId: 'mtr-corrupt-ev',
      title: '损坏事件容错',
      originSessionId: 'chief',
      sessionId: String(matterAgent.id),
      status: 'active',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
    })
    const mattersPath = join(h.dataDir, 'shared', 'matters.json')
    writeFileSync(mattersPath, '{ corrupted mid-run', 'utf8')

    const errors: string[] = []
    const off = h.ctx.logger.exporter({
      export(msg) {
        if (msg.type === 'error') errors.push((Array.isArray(msg.args) ? msg.args.map(String) : []).join(' '))
      },
    })
    try {
      expect(() => {
        matterAgent.session.append('assistant/message', {
          turn: 1,
          step: 1,
          stream: [],
          message: createAssistantMessage({
            content: [{ type: 'text', text: 'reply text' }],
            source: { provider: 'mock', model: 'mock' },
          }),
        }, { surfaceOp: 'append' })
      }).not.toThrow()
      expect(() => {
        matterAgent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
      }).not.toThrow()
      expect(readFileSync(mattersPath, 'utf8')).toBe('{ corrupted mid-run')
      expect(errors.some(e => e.includes('touchMatterLastReply') && e.includes('corrupt'))).toBe(true)
      expect(errors.some(e => e.includes('handleMatterTurnEnd') && e.includes('corrupt'))).toBe(true)
    } finally {
      await off()
    }
  }, 30_000)

  it('refuses to overwrite corrupt dispatches.json on boot, surfaces dispatchesError, and rolls back failed dismissDispatch', async () => {
    const corruptRaw = '{ bad dispatches json'
    const h = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: { 'dispatches.json': corruptRaw },
    })
    harnesses.push(h)
    expect(h.roster!.getDispatchesError()).toBeDefined()
    expect(readFileSync(join(h.dataDir, 'dispatches.json'), 'utf8')).toBe(corruptRaw)

    const res = await handleGetState(h.ctx, h.host, h.roster!)
    const json = await res.json() as { dispatchesError?: boolean }
    expect(json.dispatchesError).toBe(true)

    const h2 = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: {
        'dispatches.json': JSON.stringify([{
          dispatchId: 'dsp-rb-1',
          fromSeatId: 'chief',
          fromSessionId: 'sess-chief',
          toSeatId: 'research',
          toDisplayName: '研究专席',
          title: '回滚测试',
          status: 'done',
          queuedAt: '2026-12-28T00:00:00.000Z',
        }]),
      },
    })
    harnesses.push(h2)
    expect(h2.roster!.getDispatches().map(d => d.dispatchId)).toEqual(['dsp-rb-1'])
    // Corrupt disk after boot so writeJsonCas refuses dismissDispatch overwrite.
    writeFileSync(join(h2.dataDir, 'dispatches.json'), corruptRaw, 'utf8')
    let caught: unknown
    try {
      h2.roster!.dismissDispatch('dsp-rb-1')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(CabinetDomainError)
    expect((caught as CabinetDomainError).status).toBe(409)
    expect((caught as CabinetDomainError).errorCode).toBe('dispatches_persist_failed')
    expect(h2.roster!.getDispatches().map(d => d.dispatchId)).toEqual(['dsp-rb-1'])
    expect(readFileSync(join(h2.dataDir, 'dispatches.json'), 'utf8')).toBe(corruptRaw)
    expect(h2.roster!.getDispatchesError()).toBeDefined()

    const httpDismiss = await handleDispatch(h2.roster!, new Request('http://127.0.0.1/api/cabinet.dispatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dispatchId: 'dsp-rb-1', action: 'dismiss' }),
    }))
    expect(httpDismiss.status).toBe(409)
    await expect(httpDismiss.json()).resolves.toMatchObject({ ok: false, errorCode: 'dispatches_persist_failed' })
  }, 30_000)
})

describe('CabinetHostService teardown drain order', () => {
  it('drains queued writeQueue tasks BEFORE disposing observability and closing knowledgeIndex', async () => {
    const prevHome = process.env.DSH_HOME
    const root = mkTmpDir('vitest', 'serial-drain-')
    tempDirs.push(root)
    const home = mkdtempSync(join(root, 'home-'))
    process.env.DSH_HOME = home
    try {
      const ctx = new Context()
      const host = new CabinetHostService(ctx, { dataDir: join(home, 'cabinet') })
      const sequence: string[] = []
      const origDisposeObs = host.observability.dispose.bind(host.observability)
      host.observability.dispose = () => {
        sequence.push('observability:dispose')
        origDisposeObs()
      }
      const origCloseKb = host.knowledgeIndex.close.bind(host.knowledgeIndex)
      host.knowledgeIndex.close = () => {
        sequence.push('knowledgeIndex:close')
        origCloseKb()
      }

      let releaseWrite!: () => void
      const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve })
      const queuedWrite = host.writeQueue.run('brain:all', async () => {
        sequence.push('write:start')
        await writeGate
        sequence.push('write:end')
      })

      const teardown = ctx.fiber.dispose()
      await vi.waitFor(() => { expect(sequence).toContain('write:start') })
      expect(sequence).not.toContain('observability:dispose')
      expect(sequence).not.toContain('knowledgeIndex:close')

      releaseWrite()
      await Promise.all([queuedWrite, teardown])
      expect(sequence.indexOf('write:end')).toBeLessThan(sequence.indexOf('observability:dispose'))
      expect(sequence.indexOf('write:end')).toBeLessThan(sequence.indexOf('knowledgeIndex:close'))
    } finally {
      if (prevHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevHome
    }
  })
})

describe('SeatLifecycleCoordinator transactional CRUD (S-C2c)', () => {
  it('rolls back BOTH cabinet.yaml (new seat + primary canConsult) and staged artifacts when primary seat.yaml sync fails', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    expect(primary).toBeDefined()
    expect(h.host.getPackOrganization().autoConnectNewSeatsToPrimary).toBe(true)
    const originalConsult = [...primary.canConsult]
    expect(originalConsult).not.toContain('rb-seat')

    // Turn primary seat.yaml into a directory so syncSeatYamlIfTracked throws AFTER commitManifest succeeds.
    const primarySeatYaml = join(h.dataDir, 'advisors', primary.id, 'seat.yaml')
    rmSync(primarySeatYaml, { force: true })
    mkdirSync(primarySeatYaml, { recursive: true })

    let caught: unknown
    try {
      await h.roster!.createSeat({
        id: 'rb-seat',
        displayName: '回滚席位',
        preset: 'cabinet-general',
        clearance: 'internal',
        autoConnectPrimary: true,
      })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(CabinetDomainError)
    expect((caught as CabinetDomainError).code).toBe('INTERNAL')
    expect((caught as CabinetDomainError).status).toBe(500)
    const errRes = routeErrorResponse(caught)
    expect(errRes.status).toBe(500)
    const errBody = await errRes.json() as Record<string, unknown>
    expect(errBody.ok).toBe(false)
    expect('errorCode' in errBody).toBe(false)
    expect(h.host.getSeatById('rb-seat')).toBeUndefined()
    expect(h.host.getSeatById(primary.id)?.canConsult).toEqual(originalConsult)
    const disk = loadCabinetManifest(h.dataDir)
    expect(disk.kind).toBe('ok')
    if (disk.kind === 'ok') {
      expect(disk.value.seats.some(s => s.id === 'rb-seat')).toBe(false)
      expect(disk.value.seats.find(s => s.id === primary.id)?.canConsult).toEqual(originalConsult)
    }
    expect(existsSync(join(h.dataDir, 'advisors', 'rb-seat', 'seat.yaml'))).toBe(false)
    expect(existsSync(join(h.dataDir, 'advisors', 'rb-seat', 'SOUL.md'))).toBe(false)
    expect(existsSync(join(h.dataDir, 'advisors', 'rb-seat', 'MEMORY.md'))).toBe(false)
  }, 30_000)

  it('serializes overlapping createSeat and updateSeat across await on manifest:all without losing either update', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    expect(primary.currentSessionId).toBeDefined()

    const sc = h.ctx.sessionController
    const origList = sc.list.bind(sc)
    let enteredList!: () => void
    const listEntered = new Promise<void>((resolve) => { enteredList = resolve })
    let releaseList!: () => void
    const listGate = new Promise<void>((resolve) => { releaseList = resolve })
    sc.list = async (req, signal) => {
      enteredList()
      await listGate
      return origList(req, signal)
    }

    try {
      // updateSeat reads rev R, enters await blankSeatSession(), and holds 'manifest:all' open.
      const pUpdate = h.roster!.updateSeat({
        seatId: primary.id,
        hasCapabilities: true,
        capabilities: { tools: { fsMode: 'read-only' } },
      })
      await listEntered

      const pCreate = h.roster!.createSeat({
        id: 'ser-seat',
        displayName: '串行新席位',
        preset: 'cabinet-general',
        clearance: 'internal',
        autoConnectPrimary: true,
      })

      // While updateSeat is suspended before commitManifest, createSeat MUST remain blocked behind 'manifest:all'.
      await new Promise((resolve) => { setTimeout(resolve, 25) })
      expect(h.host.getSeatById('ser-seat')).toBeUndefined()

      releaseList()
      const [updated, created] = await Promise.all([pUpdate, pCreate])
      expect(updated.seat?.id).toBe(primary.id)
      expect(created.seat?.id).toBe('ser-seat')
      expect(h.host.getSeatById('ser-seat')?.displayName).toBe('串行新席位')
      expect(h.host.getSeatById(primary.id)?.canConsult).toContain('ser-seat')
      expect(h.host.getSeatById(primary.id)?.capabilities?.tools?.fsMode).toBe('read-only')
    } finally {
      releaseList()
      sc.list = origList
    }
  }, 30_000)

  it('merges an external dispatches repair on CAS conflict without swallowing in-memory changes and supports rehydrate route (B1-P1-6)', async () => {
    const seed = {
      dispatchId: 'dsp-merge-a',
      fromSeatId: 'chief',
      fromSessionId: 'sess-chief',
      toSeatId: 'research',
      toDisplayName: '研究专席',
      title: 'Merge A',
      status: 'done',
      queuedAt: '2026-12-28T00:00:00.000Z',
    }
    const h = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: { 'dispatches.json': JSON.stringify([seed]) },
    })
    harnesses.push(h)
    const external = {
      dispatchId: 'dsp-merge-external',
      fromSeatId: 'chief',
      fromSessionId: 'sess-chief',
      toSeatId: 'research',
      toDisplayName: '研究专席',
      title: 'External repair',
      status: 'done',
      queuedAt: '2026-12-28T00:01:00.000Z',
    }
    const dispatchesPath = join(h.dataDir, 'dispatches.json')
    writeFileSync(dispatchesPath, JSON.stringify([seed, external]), 'utf8')

    // dismissDispatch triggers persist against a stale hash: the bounded merge must adopt the
    // external record, keep this process's deletion of dsp-merge-a, and clear the sticky error.
    expect(h.roster!.dismissDispatch('dsp-merge-a')).toBe(true)
    expect(h.roster!.getDispatchesError()).toBeUndefined()
    const onDisk = JSON.parse(readFileSync(dispatchesPath, 'utf8')) as Array<{ dispatchId: string }>
    expect(onDisk.map(d => d.dispatchId)).toEqual(['dsp-merge-external'])
    expect(h.roster!.getDispatches().map(d => d.dispatchId)).toContain('dsp-merge-external')

    // Repair after corruption becomes reachable through the explicit rehydrate action.
    writeFileSync(dispatchesPath, '{ corrupt', 'utf8')
    expect(() => h.roster!.dismissDispatch('dsp-merge-external')).toThrow()
    expect(h.roster!.getDispatchesError()).toBeDefined()
    const repaired = [{ ...external, dispatchId: 'dsp-repaired', title: 'Repaired' }]
    writeFileSync(dispatchesPath, JSON.stringify(repaired), 'utf8')
    const res = await handleDispatch(h.roster!, new Request('http://127.0.0.1/api/cabinet.dispatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'rehydrate' }),
    }))
    expect(res.status).toBe(200)
    expect(h.roster!.getDispatches().map(d => d.dispatchId)).toEqual(['dsp-repaired'])
    expect(h.roster!.getDispatchesError()).toBeUndefined()
  }, 30_000)

  it('honours an external deletion of an unchanged dispatch record during CAS merge (three-way)', async () => {
    const a = {
      dispatchId: 'dsp-3w-a',
      fromSeatId: 'chief',
      fromSessionId: 'sess-chief',
      toSeatId: 'research',
      toDisplayName: '研究专席',
      title: 'A',
      status: 'done',
      queuedAt: '2026-12-28T00:00:00.000Z',
    }
    const b = { ...a, dispatchId: 'dsp-3w-b', title: 'B', queuedAt: '2026-12-28T00:01:00.000Z' }
    const h = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: { 'dispatches.json': JSON.stringify([a, b]) },
    })
    harnesses.push(h)
    const path = join(h.dataDir, 'dispatches.json')
    // External repair deletes A (unchanged in memory); B is dismissed in memory at the same time.
    writeFileSync(path, JSON.stringify([b]), 'utf8')
    expect(h.roster!.dismissDispatch('dsp-3w-b')).toBe(true)
    const onDisk = JSON.parse(readFileSync(path, 'utf8')) as Array<{ dispatchId: string }>
    expect(onDisk).toEqual([])
    expect(h.roster!.getDispatches()).toEqual([])
  }, 30_000)

})
