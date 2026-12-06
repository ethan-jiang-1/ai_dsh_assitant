/**
 * Rung 2 cross-layer schema parity spec (Slice 4 — breaks BUG-379 / BUG-388 circular self-verification):
 * - Feeds schedule examples extracted directly from `presets/assistant/skills/morning-brief/SKILL.md`
 *   into REAL DSH `ScheduleService.create(...)` (plus negative control proving `HH:mm` without seconds fails);
 * - Verifies every cabinet-owned tool referenced in backticks across all 13 curated skills exists in
 *   the real mounted tool registry for its tier;
 * - Feeds UI routine form payloads (`09:00`, `09:00:00`, invalid `25:99`) through REAL
 *   `CabinetRosterService.toggleRoutine` + REAL `ScheduleService`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { createDailyScheduleRecord, ScheduleId } from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import { saveRoutines, type RoutineSpec } from 'cabinet-core'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { listAllSchedules, listSchedulesForSession, retargetScheduleToSession } from '../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SKILLS_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills')

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Skill examples & UI form payloads ↔ real DSH ScheduleService / tool schema parity (Slice 4)', () => {
  it('validates morning-brief SKILL.md 0.2.2 rrule examples directly against real ScheduleService, proves invalid HH:mm/rrule fail, and verifies pagination + in-place rotation retargeting', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = SessionId(h.host.getSeatById('chief')!.currentSessionId!)

    const morningBrief = readFileSync(join(SKILLS_DIR, 'morning-brief', 'SKILL.md'), 'utf8')
    expect(morningBrief).not.toContain('schedule_update')
    expect(morningBrief).not.toContain('schedule_delete')
    expect(morningBrief).toContain('schedule_edit')
    const rruleLiterals = [...morningBrief.matchAll(/`?(DTSTART;TZID=[^`\n]+\\nRRULE:[^`\n;]+(?:;[^`\n;]+)*)`?/gu)]
      .map(m => m[1]!.replace(/\\n/g, '\n'))
    expect(rruleLiterals.length).toBeGreaterThanOrEqual(2)

    // Real ScheduleService accepts every rrule taught by morning-brief/SKILL.md
    const createdIds: string[] = []
    for (const rrule of rruleLiterals) {
      const created = await h.ctx.schedule.create({
        title: 'Skill rrule parity check',
        prompt: '[weekly review] parity check',
        timing: { kind: 'rrule', rrule },
        target: { kind: 'session', sessionId: chiefSid },
      })
      expect(created.id).toBeTruthy()
      createdIds.push(String(created.id))
    }

    // Negative controls: HH:mm without seconds AND malformed RRULE MUST fail real ScheduleService validation
    await expect(h.ctx.schedule.create({
      title: 'Bad HH:mm without seconds',
      prompt: 'should fail',
      timing: { kind: 'daily', daily: { time: '09:00', time_zone: 'Asia/Shanghai' } },
      target: { kind: 'session', sessionId: chiefSid },
    })).rejects.toThrow()
    await expect(h.ctx.schedule.create({
      title: 'Bad RRULE',
      prompt: 'should fail',
      timing: { kind: 'rrule', rrule: 'FREQ=WEEKLY;BYDAY=MO' },
      target: { kind: 'session', sessionId: chiefSid },
    })).rejects.toThrow()

    // Pagination helper reads across multiple pages without silent truncation
    const fakePaged = {
      list: async ({ offset = 0 }: { offset?: number }) => {
        const all = Array.from({ length: 505 }, (_, i) => ({
          id: `sch-p-${i}`,
          title: `Task ${i}`,
          target: { kind: 'session' as const, sessionId: chiefSid },
        }))
        const slice = all.slice(offset, offset + 500)
        return { items: slice, shown: slice.length, total: all.length, limit: 500, offset }
      },
    }
    const allPaged = await listAllSchedules(fakePaged as never)
    expect(allPaged).toHaveLength(505)

    // Real 6-step seat rotation retargets active schedules atomically in place (same ScheduleId!) and archives old session cleanly
    const rotated = await h.roster!.rotateSeat('chief')
    expect(rotated.newSessionId).not.toBe(String(chiefSid))
    expect(rotated.migratedScheduleCount).toBe(createdIds.length)
    expect(rotated.deletedOldScheduleCount).toBe(0)
    const oldRows = await listSchedulesForSession(h.ctx.schedule, String(chiefSid), true)
    const newRows = await listSchedulesForSession(h.ctx.schedule, rotated.newSessionId, true)
    expect(oldRows).toHaveLength(0)
    expect(newRows.map(r => String(r.id)).sort()).toEqual([...createdIds].sort())
  })

  it('normalizes UI routine form HH:mm -> HH:mm:00 through toggleRoutine -> real ScheduleService and rejects invalid time with 422 rollback', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()

    const routines: RoutineSpec[] = [
      {
        id: 'rtn-ui-hhmm',
        title: '表单短时间格式',
        description: '验证前端提交 HH:mm 自动补秒',
        trigger: 'schedule',
        triggerLabel: '每天 09:00',
        schedule: { kind: 'daily', time: '09:00', timeZone: 'Asia/Shanghai' },
        prompt: '输出晨报',
        enabled: false,
      },
      {
        id: 'rtn-ui-invalid',
        title: '表单非法时间格式',
        description: '验证非法时间被真 ScheduleService 拒绝并回滚',
        trigger: 'schedule',
        triggerLabel: '每天 25:99',
        schedule: { kind: 'daily', time: '25:99', timeZone: 'Asia/Shanghai' },
        prompt: '不应生效',
        enabled: false,
      },
    ]
    saveRoutines(h.dataDir, routines)

    const okRow = await h.roster!.toggleRoutine('rtn-ui-hhmm', true)
    expect(okRow?.enabled).toBe(true)
    expect(okRow?.scheduleId).toBeTruthy()

    let badErr: unknown
    try {
      await h.roster!.toggleRoutine('rtn-ui-invalid', true)
    } catch (err) {
      badErr = err
    }
    expect(badErr).toBeInstanceOf(CabinetDomainError)
    expect((badErr as CabinetDomainError).status).toBe(422)
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-ui-invalid')?.enabled).toBe(false)
  })

  it('verifies every cabinet-owned tool referenced in all 13 curated SKILL.md files exists in real mounted tool registries', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()

    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const financeSid = await h.roster!.ensureSeatSession('finance')
    const chiefResolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    const financeResolved = await h.ctx.sessionController.resolveAgent(SessionId(financeSid))
    if ('error' in chiefResolved || 'error' in financeResolved) {
      throw new Error('failed to resolve chief/finance agents for skill parity check')
    }

    const mountedTools = new Set<string>([
      ...h.ctx.tools.schemas(chiefResolved.agent).map(s => s.name),
      ...h.ctx.tools.schemas(financeResolved.agent).map(s => s.name),
    ])

    const cabinetToolPattern = /`((?:cabinet_[a-z_]+|verify_deliverable|read_document|remember_preference|session_recall))`/g
    const skillDirs = readdirSync(SKILLS_DIR)
    expect(skillDirs.length).toBeGreaterThanOrEqual(13)
    const referencedTools = new Set<string>()
    for (const dir of skillDirs) {
      const content = readFileSync(join(SKILLS_DIR, dir, 'SKILL.md'), 'utf8')
      for (const m of content.matchAll(cabinetToolPattern)) {
        if (m[1]) referencedTools.add(m[1])
      }
    }
    expect(referencedTools.size).toBeGreaterThan(0)
    for (const toolName of referencedTools) {
      expect(mountedTools.has(toolName), `tool "${toolName}" referenced in SKILL.md must exist in real mounted tool registries`).toBe(true)
    }
  })

  it('losslessly reads 0.2.1 v1 persisted schedule.json rows (sessionId -> target.kind=session) and retargets them in place', async () => {
    const legacyId = ScheduleId('sch-v1-morning-brief')
    const legacyRecord = createDailyScheduleRecord(
      legacyId,
      '每日晨报',
      { time: '09:00:00', time_zone: 'Asia/Shanghai' },
      Date.parse('2026-09-16T00:00:00.000Z'),
      '汇总今日待办',
    )
    const v1Json = JSON.stringify({
      unit: { name: 'schedule', version: 1 },
      global: null,
      tables: {
        tasks: {
          [legacyId]: {
            record: legacyRecord,
            sessionId: 'sess-chief-v1',
            status: 'active',
          },
        },
      },
    }, null, 2)

    const h = await createRealCabinetHarness({
      mountRoster: true,
      seedStorageFiles: { 'schedule.json': v1Json },
    })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!

    const rows = await listSchedulesForSession(h.ctx.schedule, 'sess-chief-v1', true)
    expect(rows).toHaveLength(1)
    expect(String(rows[0]!.id)).toBe('sch-v1-morning-brief')
    expect(rows[0]!.target).toEqual({ kind: 'session', sessionId: 'sess-chief-v1' })

    // In-place retarget migrates v1 row cleanly to the live chief session without changing ScheduleId
    await retargetScheduleToSession(h.ctx.schedule, String(rows[0]!.id), chiefSid)
    expect(await listSchedulesForSession(h.ctx.schedule, 'sess-chief-v1', true)).toHaveLength(0)
    const moved = await listSchedulesForSession(h.ctx.schedule, chiefSid, true)
    expect(moved).toHaveLength(1)
    expect(String(moved[0]!.id)).toBe('sch-v1-morning-brief')
    expect(moved[0]!.target).toEqual({ kind: 'session', sessionId: chiefSid })
  })
})
