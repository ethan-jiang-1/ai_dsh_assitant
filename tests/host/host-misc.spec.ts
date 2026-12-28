/**
 * Round-4 R8 (BUG-838, 842, 843, 845) — diagnostics secret redaction, `new_once` schedule
 * visibility, running-decision settlement copy, and relocate blocking on archived-session
 * active matters. One `it()` per bug.
 */
import { SessionId } from '@deepseek-ai/dsh-session'
import { afterEach, describe, expect, it } from 'vitest'
import { formatCabinetDiagnostics } from '../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts'
import { composeSettlementWakeupBatch } from '../../packages/dsh-smart-assistant/src/host/dispatch-settlement.ts'
import { scheduleTargetSessionId } from '../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-4 R8: diagnostics, state, settlement, relocate', () => {
  it('diagnostics redacts api_key/access_token/key and URL userinfo', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    let current = ''
    const leKey: string = 'launchEnvironment'
    h.ctx.provide(leKey, {
      get: (name: string) => {
        if (name === 'DEEPSEEK_BASE_URL') return { value: current, source: 'dotenv', path: '/tmp/.env.local' }
        if (name === 'DSH_HOME') return { value: h.dshHome, source: 'process' }
        return undefined
      },
      getFrom: () => undefined,
    })

    const cases: ReadonlyArray<readonly [string, string]> = [
      ['https://api.example.com/v1?api_key=APIKEY_SECRET_123', 'APIKEY_SECRET_123'],
      ['https://api.example.com/v1?access_token=ACCESS_SECRET_123', 'ACCESS_SECRET_123'],
      ['https://api.example.com/v1?key=KEY_SECRET_123', 'KEY_SECRET_123'],
      ['https://user:USERINFO_SECRET_123@api.example.com/v1', 'USERINFO_SECRET_123'],
    ]
    for (const [url, secret] of cases) {
      current = url
      const diag = formatCabinetDiagnostics(h.ctx, h.host, undefined, 'status')
      expect(diag.kind).toBe('success')
      expect(diag.text).toContain('launchEnv:')
      expect(diag.text, url).not.toContain(secret)
      expect(diag.text, url).toContain('<redacted>')
    }
  }, 30_000)

  it('new_once schedules are visible in cabinet.state primary bucket', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const primarySid = primary.currentSessionId!

    expect(scheduleTargetSessionId({ target: { kind: 'new_once', sessionId: SessionId('sess-new-once'), create: {} } })).toBeUndefined()
    expect(scheduleTargetSessionId({ target: { kind: 'new', create: {} } })).toBeUndefined()
    expect(scheduleTargetSessionId({ target: { kind: 'session', sessionId: SessionId(primarySid) } })).toBe(primarySid)

    const daily = { kind: 'daily' as const, daily: { time: '09:00:00', time_zone: 'Asia/Shanghai' } }
    await h.ctx.schedule.create({
      title: 'NEWONCE 提醒', prompt: '看一眼', timing: daily,
      target: { kind: 'new_once', create: { cwd: h.deskDir, agentPreset: 'cabinet-general' } },
    })
    await h.ctx.schedule.create({
      title: 'BOUND 提醒', prompt: '看一眼', timing: daily,
      target: { kind: 'session', sessionId: SessionId(primarySid) },
    })

    const res = await handleGetState(h.ctx, h.host, h.roster!)
    const json = await res.json() as {
      schedulesBySeat?: Record<string, Array<{ title?: string; targetKind?: string }>>
    }
    const all = Object.values(json.schedulesBySeat ?? {}).flat()
    expect(all.some(s => s.title === 'NEWONCE 提醒')).toBe(true)
    expect(all.some(s => s.title === 'BOUND 提醒')).toBe(true)
    expect((json.schedulesBySeat?.[primary.id] ?? []).some(s => s.title === 'NEWONCE 提醒')).toBe(true)
  }, 30_000)

  it('running-decision settlement summary says still running, not completed', () => {
    const record = {
      dispatchId: 'dsp-run-1', fromSeatId: 'chief', fromSessionId: 'sess-chief', toSeatId: 'finance',
      toDisplayName: '财务', title: '审批后继续的派单', status: 'running' as const,
      queuedAt: '2026-12-20T00:00:00.000Z', startedAt: '2026-12-20T00:00:01.000Z',
      taintProvenance: 'local-trusted' as const,
    }
    const running = composeSettlementWakeupBatch({
      batch: [{ record, reply: '', preset: 'cabinet-general', decisionOutcome: 'approved' }],
      liveRecordOf: (_id, fallback) => fallback,
      deskDir: '/tmp',
      warn: () => {},
    })
    expect(running.sections[0]).toContain('继续执行中')
    expect(running.summary).toContain('继续执行中')
    expect(running.summary).not.toContain('完成')

    const done = composeSettlementWakeupBatch({
      batch: [{
        record: { ...record, dispatchId: 'dsp-done-1', status: 'done' as const },
        reply: '交付完成', preset: 'cabinet-general',
      }],
      liveRecordOf: (_id, fallback) => fallback,
      deskDir: '/tmp',
      warn: () => {},
    })
    expect(done.summary).toContain('完成 1 项任务')
  })

  it('relocateDeskDir blocks active matter whose session is archived', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const opened = await h.roster!.openMatter({
      title: '搬家在办专事', brief: '验证在办专事是否阻止搬家', originSessionId: primary.currentSessionId!,
    })
    const matter = opened.matter
    const oldDesk = h.host.deskDir
    // Hold the async archive-consolidation window open so the matter is still active while its
    // session is already archived — exactly the window the contract requires us to block.
    const hooks = Reflect.get(h.roster as object, 'brainHooks') as
      | { consolidateSessionNow?: (...args: unknown[]) => Promise<unknown> }
      | undefined
    const original = hooks?.consolidateSessionNow
    let releaseGate: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { releaseGate = resolve })
    if (hooks !== undefined && original !== undefined) {
      hooks.consolidateSessionNow = async (...args: unknown[]) => {
        await gate
        return original.apply(hooks, args)
      }
    }
    try {
      await h.ctx.workspaceRegistry.archiveSession(SessionId(matter.sessionId), { stopActivity: true })
      expect(h.host.getMatterById(matter.matterId)?.status).toBe('active')

      const target = `${h.tempRoot}/moved-desk`
      const firstAttempt = await Promise.race([
        h.roster!.relocateDeskDir(target).then(
          () => 'resolved',
          (err: unknown) => `rejected:${err instanceof Error ? err.message : String(err)}`,
        ),
        new Promise<string>((resolve) => {
          setTimeout(() => { resolve('timeout') }, 3_000)
        }),
      ])
      expect(firstAttempt).toContain('rejected:')
      expect(firstAttempt).toContain('在办事项')
      expect(h.host.deskDir).toBe(oldDesk)

      // The async close path never completes without an LLM replay in this test, so archive the
      // matter explicitly once the window has been proven to block.
      releaseGate?.()
      seedTestMatter(h.host, {
        ...h.host.getMatterById(matter.matterId)!,
        status: 'archived',
        archivedFromStatus: 'active',
        updatedAt: new Date().toISOString(),
      })
      await h.roster!.relocateDeskDir(target)
      expect(h.host.deskDir).not.toBe(oldDesk)
    } finally {
      releaseGate?.()
      if (hooks !== undefined && original !== undefined) hooks.consolidateSessionNow = original
    }
  }, 30_000)
})
