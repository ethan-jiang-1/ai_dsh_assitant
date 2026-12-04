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
import { SessionId } from '@deepseek-ai/dsh-session'
import { saveRoutines, type RoutineSpec } from 'cabinet-core'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SKILLS_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills')

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Skill examples & UI form payloads ↔ real DSH ScheduleService / tool schema parity (Slice 4)', () => {
  it('validates morning-brief SKILL.md schedule time examples directly against real ScheduleService (and proves HH:mm fails)', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = SessionId(h.host.getSeatById('chief')!.currentSessionId!)

    const morningBrief = readFileSync(join(SKILLS_DIR, 'morning-brief', 'SKILL.md'), 'utf8')
    const timeLiterals = [...morningBrief.matchAll(/\btime:\s*'([^']+)'/g)].map(m => m[1]!)
    expect(timeLiterals.length).toBeGreaterThanOrEqual(2)
    for (const t of timeLiterals) {
      expect(t, `morning-brief SKILL.md time literal "${t}" must include :ss`).toMatch(/^\d{2}:\d{2}:\d{2}$/)
    }

    // Real ScheduleService accepts the weekly rule shape taught by morning-brief/SKILL.md
    const created = await h.ctx.schedule.create(chiefSid, {
      title: 'Skill weekly parity check',
      prompt: '[weekly review] parity check',
      weekly: {
        weekdays: [1],
        time: timeLiterals[0]!,
        time_zone: 'Asia/Shanghai',
      },
    } as never)
    expect(created.id).toBeTruthy()

    // Negative control: HH:mm without seconds MUST fail real ScheduleService validation (BUG-379/388)
    await expect(h.ctx.schedule.create(chiefSid, {
      title: 'Bad HH:mm without seconds',
      prompt: 'should fail',
      daily: {
        time: '09:00',
        time_zone: 'Asia/Shanghai',
      },
    } as never)).rejects.toThrow()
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
})
