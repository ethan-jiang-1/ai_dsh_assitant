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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDailyScheduleRecord, ScheduleId } from '@deepseek-ai/dsh-schedule'
import { createUserMessage, ReasoningEffortId, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { buildPromptPreviewReport, parseSkillFrontmatterMeta, saveRoutines, type RoutineSpec } from 'cabinet-core'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { resolveSupportedEffortForModel } from '../../packages/dsh-smart-assistant/src/host/roster-shared.ts'
import { listAllSchedules, listSchedulesForSession, retargetScheduleToSession } from '../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import {
  createRealCabinetHarness,
  textStreamChunks,
  toolCallStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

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
    const allPaged = await listAllSchedules(fakePaged as Parameters<typeof listAllSchedules>[0])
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
    saveRoutines(h.dataDir, [routines[0]!])

    const okRow = await h.roster!.toggleRoutine('rtn-ui-hhmm', true)
    expect(okRow?.enabled).toBe(true)
    expect(okRow?.scheduleId).toBeTruthy()

    // BUG-926: persisting an invalid schedule (`25:99`) fails closed as corrupt (409) before overwriting routines.json.
    saveRoutines(h.dataDir, routines)
    let badErr: unknown
    try {
      await h.roster!.toggleRoutine('rtn-ui-invalid', true)
    } catch (err) {
      badErr = err
    }
    expect(badErr).toBeInstanceOf(CabinetDomainError)
    expect([409, 422]).toContain((badErr as CabinetDomainError).status)
    expect(h.roster!.getRoutines().find(r => r.id === 'rtn-ui-invalid')?.enabled ?? false).toBe(false)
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

    const topicAgent = await h.createAgent({
      sessionId: 'skill-parity-topic',
      cwd: h.deskDir,
      presetId: 'cabinet-general',
    })

    const mountedTools = new Set<string>([
      ...h.ctx.tools.getAll(chiefResolved.agent).map(s => s.name),
      ...h.ctx.tools.getAll(topicAgent).map(s => s.name),
      ...h.ctx.tools.getAll(financeResolved.agent).map(s => s.name),
    ])

    const cabinetToolPattern = /`((?:cabinet_[a-z_]+|verify_deliverable|read_document|remember_preference|revise_memory|session_recall))`/g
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

  it('keeps a curated skill that names cabinet_calc visible only to seats whose effective tools include it', () => {
    const packDir = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
    const projectEconomicsRaw = readFileSync(join(SKILLS_DIR, 'project-economics', 'SKILL.md'), 'utf8')
    expect(projectEconomicsRaw).toContain('cabinet_calc')
    expect(parseSkillFrontmatterMeta(projectEconomicsRaw)?.requiresTools).toContain('cabinet_calc')

    const chief = buildPromptPreviewReport({ rootDir: packDir, seatId: 'chief', curatedSkillsDir: SKILLS_DIR })
    expect(chief.ok).toBe(true)
    expect(chief.effectiveTools).not.toContain('cabinet_calc')
    expect(chief.visibleSkills.map(s => s.name)).not.toContain('project-economics')

    // Opposite control: the cabinet-sealed finance seat mounts cabinet_calc and still sees the skill.
    const finance = buildPromptPreviewReport({ rootDir: packDir, seatId: 'finance', curatedSkillsDir: SKILLS_DIR })
    expect(finance.ok).toBe(true)
    expect(finance.effectiveTools).toContain('cabinet_calc')
    expect(finance.visibleSkills.map(s => s.name)).toContain('project-economics')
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

  it('handles DSH 0.2.2 paused schedules without duplicating routines, cleans paused orphans on disable, and migrates paused schedules across rotateSeat', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!

    saveRoutines(h.dataDir, [{
      id: 'rtn-bug445',
      title: '暂停回归晨报',
      description: '验证 paused 态不重复且可清理',
      trigger: 'schedule',
      triggerLabel: '每天 09:00',
      schedule: { kind: 'daily', time: '09:00', timeZone: 'Asia/Shanghai' },
      prompt: '输出晨报',
      enabled: true,
    }])
    await h.roster!.syncRoutineSchedules()
    const initial = await h.ctx.schedule.list({ limit: 500 })
    expect(initial.total).toBe(1)
    const origId = initial.items[0]!.id

    // User pauses the routine schedule in native 0.2.2 `自动化任务` UI
    await h.ctx.schedule.edit({ id: origId, action: 'update', patch: { active: false } })
    const afterPause = await h.ctx.schedule.list({ limit: 500 })
    expect(afterPause.items[0]?.status).toBe('paused')

    // Re-sync reactivates in place (same ScheduleId) instead of creating a duplicate!
    await h.roster!.syncRoutineSchedules()
    const afterResync = await h.ctx.schedule.list({ limit: 500 })
    expect(afterResync.total).toBe(1)
    expect(String(afterResync.items[0]!.id)).toBe(String(origId))
    expect(afterResync.items[0]!.status).toBe('active')

    // Pause again, then disable in Routines -> paused row MUST be deleted (zero orphans)
    await h.ctx.schedule.edit({ id: origId, action: 'update', patch: { active: false } })
    await h.roster!.toggleRoutine('rtn-bug445', false)
    const afterDisable = await h.ctx.schedule.list({ limit: 500 })
    expect(afterDisable.total).toBe(0)

    // Paused user schedule on chief MUST migrate across rotateSeat (not stranded on archived session)
    const pausedUserSched = await h.ctx.schedule.create({
      title: '用户暂停的提醒',
      prompt: '稍后恢复',
      timing: { kind: 'daily', daily: { time: '10:00:00', time_zone: 'Asia/Shanghai' } },
      target: { kind: 'session', sessionId: SessionId(chiefSid) },
    })
    await h.ctx.schedule.edit({ id: pausedUserSched.id, action: 'update', patch: { active: false } })

    const rotated = await h.roster!.rotateSeat('chief')
    const oldLeft = await listSchedulesForSession(h.ctx.schedule, chiefSid)
    const newMoved = await listSchedulesForSession(h.ctx.schedule, rotated.newSessionId)
    expect(oldLeft).toHaveLength(0)
    expect(newMoved).toHaveLength(1)
    expect(String(newMoved[0]!.id)).toBe(String(pausedUserSched.id))
    expect(newMoved[0]!.status).toBe('paused')
  })

  it('applies updated seat reasoningEffort after initial host model.select(), while still respecting explicit manual user model/selection', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error('failed to resolve chief')
    const chiefAgent = resolved.agent
    expect(String(chiefAgent.model.current()?.reasoningEffort)).toBe('low')

    // Update seat capabilities.modelProfile.reasoningEffort from 'low' -> 'medium'
    const m = h.host.getManifest()
    h.host.commitManifest({
      ...m,
      seats: m.seats.map(s => s.id === 'chief'
        ? { ...s, capabilities: { ...(s.capabilities ?? {}), modelProfile: { reasoningEffort: 'medium' } } }
        : s),
    }, m.revision)
    await h.roster!.syncSeatEffort('chief')
    expect(String(chiefAgent.model.current()?.reasoningEffort)).toBe('medium')

    // Negative control: explicit manual user selection MUST be respected on subsequent syncs
    const cur = chiefAgent.model.current()!
    chiefAgent.model.select({ provider: cur.provider, model: cur.model, reasoningEffort: ReasoningEffortId('high') })
    await h.roster!.syncSeatEffort('chief')
    expect(String(chiefAgent.model.current()?.reasoningEffort)).toBe('high')
  })

  it('clamps secretary medium effort on DeepSeek-style efforts [off,low,high,max] across root session and cabinet_ask subagent', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    const deepseekProviders = [{
      id: 'mock',
      name: 'DeepSeek-Shape Mock',
      models: [{
        id: 'mock',
        name: 'DeepSeek-Shape Model',
        contextWindow: 128_000,
        reasoningEfforts: ['off', 'low', 'high', 'max'],
        // Intentionally 'high' (NOT 'low') so the subagent test proves dispatch-coordinator actively clamped medium -> low.
        defaultReasoningEffort: 'high',
      }],
    }]
    const rootReplay = h.installReplay({
      providers: deepseekProviders,
      entries: [{ kind: 'chunks', chunks: textStreamChunks('secretary root ok') }],
    })
    await h.roster!.reconcileSeats()
    await h.roster!.ensureSeatSession('secretary')
    const secSid = h.host.getSeatById('secretary')!.currentSessionId!
    const secResolved = await h.ctx.sessionController.resolveAgent(SessionId(secSid))
    if ('error' in secResolved) throw new Error('failed to resolve secretary')
    const secAgent = secResolved.agent
    await h.roster!.syncSeatEffort('secretary')

    expect(String(secAgent.model.current()?.reasoningEffort)).toBe('low')
    const traces = (secAgent.session.ownEvents() as readonly { readonly type: string; readonly data?: unknown }[])
      .filter(e => e.type === 'plugin:cabinet/effort-override')
      .map(e => e.data as { readonly applied?: boolean; readonly to?: string; readonly reason?: string })
    const fallbackTraces = traces.filter(t => t.reason === 'seat_profile_medium_fallback_low')
    // Exactly 1 entry proves F5 eliminated the duplicate concurrent syncAgentEffort in syncSeatEffort.
    // On harness creation `agent/created` runs before `bindSeatSession`, so `primary_default_low` sets 'low' first;
    // the subagent assertion below (with defaultReasoningEffort='high') proves active medium -> low clamping.
    expect(fallbackTraces, JSON.stringify(traces)).toHaveLength(1)
    expect(fallbackTraces[0]).toMatchObject({ applied: false, from: 'low', to: 'low', reason: 'seat_profile_medium_fallback_low' })

    secAgent.followup(createUserMessage({ content: [{ type: 'text', text: 'Draft Tuesday plan' }], source: { kind: 'user' } }))
    await secAgent.whenIdle()
    rootReplay.assertConsumed()
    rootReplay.dispose()

    // Explicit manual user selection must still override after fallback sync.
    const secCur = secAgent.model.current()!
    secAgent.model.select({ provider: secCur.provider, model: secCur.model, reasoningEffort: ReasoningEffortId('high') })
    await h.roster!.syncSeatEffort('secretary')
    expect(String(secAgent.model.current()?.reasoningEffort)).toBe('high')

    // Delegated subagent spawn via cabinet_ask must also clamp secretary's 'medium' to 'low'.
    const dispatchReplay = h.installReplay({
      providers: deepseekProviders,
      entries: [
        {
          kind: 'chunks',
          chunks: toolCallStreamChunks('call-ask-sec', 'cabinet_ask', {
            to: 'secretary',
            title: 'Schedule check',
            brief: 'Confirm next Tuesday blocks',
            wait: true,
          }),
        },
        { kind: 'chunks', chunks: textStreamChunks('chief received secretary reply') },
      ],
      childEntries: [
        [textStreamChunks('secretary subagent ok')],
      ],
    })
    const dispatchTopic = await h.createAgent({
      sessionId: 'clamp-sec-topic',
      cwd: h.deskDir,
      presetId: 'cabinet-general',
    })
    dispatchTopic.followup(createUserMessage({ content: [{ type: 'text', text: 'Ask secretary for Tuesday plan' }], source: { kind: 'user' } }))
    await dispatchTopic.whenIdle()

    const secDispatch = h.roster!.getDispatches().find(d => d.toSeatId === 'secretary')
    expect(secDispatch).toBeDefined()
    expect(secDispatch!.executionMode).toBe('subagent')
    expect(secDispatch!.status).toBe('done')
    const subJsonl = await h.readPersistedSessionJsonl(secDispatch!.childSessionId!)
    const subReqHeader = subJsonl.trim().split('\n')
      .map(line => JSON.parse(line) as { type?: string; data?: { header?: { config?: { reasoningEffort?: string } } } })
      .find(ev => ev.type === 'request/header')
    expect(subReqHeader?.data?.header?.config?.reasoningEffort).toBe('low')
    dispatchReplay.assertConsumed()
  }, 30_000)

  it('omits reasoningEffort on non-reasoning models for both root session and cabinet_ask subagent', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    const plainProviders = [{
      id: 'mock',
      name: 'Non-Reasoning Mock',
      models: [{
        id: 'mock',
        name: 'Plain Model',
        contextWindow: 128_000,
      }],
    }]
    const rootReplay = h.installReplay({
      providers: plainProviders,
      entries: [{ kind: 'chunks', chunks: textStreamChunks('plain root ok') }],
    })
    await h.roster!.reconcileSeats()
    await h.roster!.ensureSeatSession('secretary')
    const secSid = h.host.getSeatById('secretary')!.currentSessionId!
    const secAgent = h.ctx.agents.get(SessionId(secSid))!
    await h.roster!.syncSeatEffort('secretary')

    expect(secAgent.model.current()?.reasoningEffort).toBeUndefined()
    const traces = (secAgent.session.ownEvents() as readonly { readonly type: string; readonly data?: unknown }[])
      .filter(e => e.type === 'plugin:cabinet/effort-override')
      .map(e => e.data as { readonly applied?: boolean; readonly reason?: string })
    expect(traces.some(t => t.applied === false && t.reason === 'model_effort_unsupported')).toBe(true)

    secAgent.followup(createUserMessage({ content: [{ type: 'text', text: 'Draft Tuesday plan' }], source: { kind: 'user' } }))
    await secAgent.whenIdle()
    rootReplay.assertConsumed()
    rootReplay.dispose()

    const dispatchReplay = h.installReplay({
      providers: plainProviders,
      entries: [
        {
          kind: 'chunks',
          chunks: toolCallStreamChunks('call-ask-sec-plain', 'cabinet_ask', {
            to: 'secretary',
            title: 'Plain schedule check',
            brief: 'Confirm blocks without reasoning effort',
            wait: true,
          }),
        },
        { kind: 'chunks', chunks: textStreamChunks('chief plain ok') },
      ],
      childEntries: [
        [textStreamChunks('secretary plain subagent ok')],
      ],
    })
    const dispatchTopic = await h.createAgent({
      sessionId: 'plain-sec-topic',
      cwd: h.deskDir,
      presetId: 'cabinet-general',
    })
    dispatchTopic.followup(createUserMessage({ content: [{ type: 'text', text: 'Ask secretary plain' }], source: { kind: 'user' } }))
    await dispatchTopic.whenIdle()

    const secDispatch = h.roster!.getDispatches().find(d => d.toSeatId === 'secretary')
    expect(secDispatch).toBeDefined()
    expect(secDispatch!.executionMode).toBe('subagent')
    expect(secDispatch!.status).toBe('done')
    const subJsonl = await h.readPersistedSessionJsonl(secDispatch!.childSessionId!)
    const subReqHeader = subJsonl.trim().split('\n')
      .map(line => JSON.parse(line) as { type?: string; data?: { header?: { config?: { reasoningEffort?: string } } } })
      .find(ev => ev.type === 'request/header')
    expect(subReqHeader?.data?.header?.config?.reasoningEffort).toBeUndefined()
    dispatchReplay.assertConsumed()
  }, 30_000)

  it('guards TOCTOU races across resolveModelInfo await (F1 abort/model-switch, F2 manual effort, F4 warn logs)', async () => {
    const warnings: string[] = []
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    const replay = h.installReplay({
      providers: [{
        id: 'mock',
        name: 'Dual Mock',
        models: [
          {
            id: 'mock',
            name: 'Model A',
            contextWindow: 128_000,
            reasoningEfforts: ['off', 'low', 'high', 'max'],
            defaultReasoningEffort: 'low',
          },
          {
            id: 'mock-alt',
            name: 'Model B (No Reasoning)',
            contextWindow: 128_000,
          },
        ],
      }],
      entries: [{ kind: 'chunks', chunks: textStreamChunks('switched child ok') }],
    })
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const chiefAgent = h.ctx.agents.get(SessionId(chiefSid))!
    const llmService = h.ctx.llm
    const origResolve = llmService.resolveModelInfo.bind(llmService)

    // F4: rejecting resolveModelInfo logs & keeps desired; malformed reasoning logs & omits effort.
    const f4RejectSpy = vi.spyOn(llmService, 'resolveModelInfo').mockRejectedValueOnce(new Error('catalog offline'))
    expect(await resolveSupportedEffortForModel(h.ctx, 'mock', 'mock', 'medium', { warn: msg => warnings.push(msg) }))
      .toBe('medium')
    const malformedInfo = JSON.parse(
      '{"provider":"mock","id":"mock","name":"M","reasoning":{"efforts":"bad"}}',
    ) as Awaited<ReturnType<typeof origResolve>>
    f4RejectSpy.mockResolvedValueOnce(malformedInfo)
    expect(await resolveSupportedEffortForModel(h.ctx, 'mock', 'mock', 'medium', { warn: msg => warnings.push(msg) }))
      .toBeUndefined()
    f4RejectSpy.mockRestore()
    expect(warnings.some(w => w.includes('resolveModelInfo failed') && w.includes('catalog offline'))).toBe(true)
    expect(warnings.some(w => w.includes('malformed reasoning metadata'))).toBe(true)

    // F2: manual 'max' selected during pending resolveModelInfo in deep mode must NOT be overwritten to 'high'.
    let releaseDeep!: () => void
    const deepGate = new Promise<void>((r) => { releaseDeep = r })
    let gatedOnce = false
    const spyResolve = vi.spyOn(llmService, 'resolveModelInfo').mockImplementation(async (provider, model, signal) => {
      if (!gatedOnce && model === 'mock') {
        gatedOnce = true
        await deepGate
      }
      return origResolve(provider, model, signal)
    })
    chiefAgent.model.select({ provider: 'mock', model: 'mock', reasoningEffort: ReasoningEffortId('low') })
    h.host.setTurnIntent(chiefSid, { depthMode: 'deep' })
    await new Promise(r => setTimeout(r, 10))
    chiefAgent.model.select({ provider: 'mock', model: 'mock', reasoningEffort: ReasoningEffortId('max') })
    releaseDeep()
    await new Promise(r => setTimeout(r, 20))
    expect(chiefAgent.model.current()?.reasoningEffort).toBe(ReasoningEffortId('max'))

    // F1a: aborting cabinet_ask during pending resolveModelInfo leaves zero dispatches and zero orphan child agents.
    let releaseAbort!: () => void
    const abortGate = new Promise<void>((r) => { releaseAbort = r })
    spyResolve.mockImplementation(async (provider, model, signal) => {
      await abortGate
      return origResolve(provider, model, signal)
    })
    const topicAgent = await h.createAgent({
      sessionId: 'toctou-ask-topic',
      cwd: h.deskDir,
      presetId: 'cabinet-general',
    })
    const abortCtrl = new AbortController()
    const agentsBefore = h.ctx.agents.list().length
    const askTool = h.ctx.tools.getAll(topicAgent).find(t => t.name === 'cabinet_ask')!
    const abortedPromise = executeSingleTool(h.ctx, {
      callId: ToolCallId('call-abort-mid-await'),
      name: askTool.name,
      arguments: { to: 'secretary', title: 'Abort test', brief: 'Should abort cleanly', wait: false },
      agent: topicAgent,
      signal: abortCtrl.signal,
    })
    await new Promise(r => setTimeout(r, 10))
    abortCtrl.abort()
    releaseAbort()
    const abortedRes = await abortedPromise
    const abortedValue = abortedRes.value as { status?: string } | undefined
    expect(abortedRes.isError || abortedValue?.status === 'error').toBe(true)
    expect(h.roster!.getDispatches()).toHaveLength(0)
    expect(h.ctx.agents.list().length).toBe(agentsBefore)

    // F1b: switching parent model to non-reasoning 'mock-alt' during pending resolveModelInfo resolves against 'mock-alt'.
    let releaseSwitch!: () => void
    const switchGate = new Promise<void>((r) => { releaseSwitch = r })
    let switchGated = false
    spyResolve.mockImplementation(async (provider, model, signal) => {
      if (!switchGated && model === 'mock') {
        switchGated = true
        await switchGate
      }
      return origResolve(provider, model, signal)
    })
    const switchedPromise = executeSingleTool(h.ctx, {
      callId: ToolCallId('call-switch-mid-await'),
      name: askTool.name,
      arguments: { to: 'secretary', title: 'Switch test', brief: 'Resolve on new model', wait: true },
      agent: topicAgent,
      signal: new AbortController().signal,
    })
    await new Promise(r => setTimeout(r, 10))
    topicAgent.model.select({ provider: 'mock', model: 'mock-alt' })
    releaseSwitch()
    const switchedRes = await switchedPromise
    expect((switchedRes.value as { status?: string }).status).toBe('completed')
    const switchedDispatch = h.roster!.getDispatches().find(d => d.title === 'Switch test')
    expect(switchedDispatch?.executionMode).toBe('subagent')
    const switchedJsonl = await h.readPersistedSessionJsonl(switchedDispatch!.childSessionId!)
    const switchedHeader = switchedJsonl.trim().split('\n')
      .map(line => JSON.parse(line) as { type?: string; data?: { header?: { config?: { model?: string; reasoningEffort?: string } } } })
      .find(ev => ev.type === 'request/header')
    expect(switchedHeader?.data?.header?.config?.model).toBe('mock-alt')
    expect(switchedHeader?.data?.header?.config?.reasoningEffort).toBeUndefined()
    spyResolve.mockRestore()
    replay.assertConsumed()
  }, 30_000)
})
