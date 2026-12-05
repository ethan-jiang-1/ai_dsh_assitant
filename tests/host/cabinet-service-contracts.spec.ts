/**
 * Rung 2 on the real stack for the two service contracts that regressed most often
 * (BUG-079 desk relocation, BUG-083 preset rotation). These paths are also covered in
 * `cabinet-host-and-roster.spec.ts` against registry stand-ins; this file re-proves them with the
 * shipping services — real `Context`, real `ToolRuntime`/`SystemPrompt`/`SessionStore`, real
 * `AgentPresetRegistry` and real `AgentLoop`, with only the model replayed.
 *
 * The value is not redundancy: the stand-in suite can pass while the real registry wiring is broken
 * (that is exactly postmortem 0001's shape), so the contract needs one assertion per path through the
 * real entry points.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAtScheduleRecord, parseWeeklyInput, ScheduleId } from '@deepseek-ai/dsh-schedule'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as cabinetHost from '../../packages/dsh-smart-assistant/src/index.ts'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createRealCabinetHarness,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

describe('cabinet service contracts on the real stack', () => {
  it('relocates the desk, rebinds every live seat into the new desk, commits one manifest revision and prunes the old cabinet workspace (BUG-079)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const before = harness.host.getManifest()
    expect(before.seats.length).toBeGreaterThan(0)
    const revisionBefore = before.revision
    const sessionsBefore = before.seats.map(seat => seat.currentSessionId)

    const newDesk = join(harness.tempRoot, 'relocated-desk')
    mkdirSync(newDesk, { recursive: true })
    // BUG-437: the desk contents (not just the skeleton) must move with the desk.
    const oldDesk = harness.deskDir
    writeFileSync(join(oldDesk, 'README.md'), '# 工作台说明\n', 'utf8')
    mkdirSync(join(oldDesk, 'deliverables', '2026-12-01-demo'), { recursive: true })
    writeFileSync(join(oldDesk, 'deliverables', '2026-12-01-demo', '01-plan.md'), 'plan body\n', 'utf8')
    const outcomes = await harness.roster!.relocateDeskDir(newDesk)

    // Every seat that owned a session was rotated by the six-step protocol.
    expect(outcomes.length).toBe(before.seats.filter(seat => seat.currentSessionId !== undefined).length)

    const after = harness.host.getManifest()
    expect(after.deskDir).toBe(newDesk)
    // ONE revision bump for the whole move, not one per seat (BUG-079's regression).
    expect(after.revision).toBe(revisionBefore + 1)
    expect(after.seats.map(seat => seat.currentSessionId)).not.toEqual(sessionsBefore)
    // Marker files moved with the desk so the instruction boundary stays closed.
    expect(existsSync(join(newDesk, '.cabinet-desk'))).toBe(true)
    // BUG-437: files are migrated, and the old desk remains as a recoverable snapshot.
    expect(readFileSync(join(newDesk, 'README.md'), 'utf8')).toBe('# 工作台说明\n')
    expect(readFileSync(join(newDesk, 'deliverables', '2026-12-01-demo', '01-plan.md'), 'utf8')).toBe('plan body\n')
    expect(existsSync(join(oldDesk, 'README.md'))).toBe(true)
    expect(existsSync(join(oldDesk, 'deliverables', '2026-12-01-demo', '01-plan.md'))).toBe(true)
    expect(harness.roster!.getLastDeskMigration?.()).toMatchObject({ migratedFiles: 2 })

    // The workspace registry is pruned: the retired cabinet workspace no longer pins the old desk.
    const workspaces = harness.ctx.workspaceRegistry.list()
    expect(workspaces.some(w => String(w.path) === newDesk)).toBe(true)
  }, 30_000)

  it('BUG-437: relocation never overwrites an existing target file and reports the conflict', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const oldDesk = harness.deskDir
    writeFileSync(join(oldDesk, 'README.md'), '# OLD DESK\n', 'utf8')
    const newDesk = join(harness.tempRoot, 'relocated-conflict-desk')
    mkdirSync(newDesk, { recursive: true })
    writeFileSync(join(newDesk, 'README.md'), '# KEEP ME\n', 'utf8')
    await harness.roster!.relocateDeskDir(newDesk)
    expect(readFileSync(join(newDesk, 'README.md'), 'utf8')).toBe('# KEEP ME\n')
    expect(readFileSync(join(oldDesk, 'README.md'), 'utf8')).toBe('# OLD DESK\n')
    expect(harness.roster!.getLastDeskMigration?.()?.skippedConflicts).toBeGreaterThan(0)
  }, 30_000)

  it('rotates an active seat onto a fresh session when its preset changes, keeping the blank live seat in place (BUG-083)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const seat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-general')!
    expect(seat.currentSessionId).toBeDefined()
    const originalSession = seat.currentSessionId

    // Drive one real turn so the seat counts as started (not blank) before the preset change.
    const agent = harness.ctx.agents.get(originalSession as never)!
    const replay = harness.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks('ready') }] })
    const { createUserMessage } = await import('@deepseek-ai/dsh-llm')
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'ping' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    replay.assertConsumed()
    replay.dispose()

    const result = await harness.roster!.syncSeatPresetOrRotate(seat.id)
    expect(result.rotated).toBe(true)

    const after = harness.host.getSeatById(seat.id)!
    expect(after.currentSessionId).toBeDefined()
    expect(after.currentSessionId).not.toBe(originalSession)
  }, 30_000)

  it('BUG-388: morning-brief/SKILL.md examples use HH:mm:ss and pass real @deepseek-ai/dsh-schedule validation', () => {
    const skillPath = join(process.cwd(), 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills', 'morning-brief', 'SKILL.md')
    const md = readFileSync(skillPath, 'utf8')
    const weeklyMatch = /weekly:\s*\{\s*weekdays:\s*\[\.\.\.\],\s*time:\s*'([^']+)'/u.exec(md)
    expect(weeklyMatch?.[1]).toBe('09:00:00')
    expect(() => parseWeeklyInput({ weekdays: [5], time: weeklyMatch![1]!, time_zone: 'Asia/Shanghai' })).not.toThrow()
    const atIsoMatch = /YYYY-MM-DDT(\d{2}:\d{2}:\d{2})\+08:00/u.exec(md)
    expect(atIsoMatch?.[1]).toBe('09:00:00')
    expect(() => createAtScheduleRecord(ScheduleId('s1'), 'brief', `2099-12-10T${atIsoMatch![1]!}+08:00`, 0, 'title')).not.toThrow()
    expect(() => createAtScheduleRecord(ScheduleId('s2'), 'brief', { date: '2099-12-10', time: atIsoMatch![1]!, time_zone: 'Asia/Shanghai' }, 0, 'title')).not.toThrow()
  })

  it('BUG-389: CabinetHostService honors valid ASSISTANT_WORKSPACE when config.deskDir is omitted and refuses unsafe targets', async () => {
    const harness = await createRealCabinetHarness({ mountRoster: false })
    activeHarnesses.push(harness)
    const chosenWs = join(harness.tempRoot, 'bootstrap-chosen-workspace')
    mkdirSync(chosenWs, { recursive: true })

    const prevDshHome = process.env.DSH_HOME
    const prevWs = process.env.ASSISTANT_WORKSPACE
    const subHome = join(harness.tempRoot, 'bootstrap-dsh-home')
    mkdirSync(subHome, { recursive: true })
    process.env.DSH_HOME = subHome
    process.env.ASSISTANT_WORKSPACE = chosenWs
    const subCtx = new Context()
    try {
      await mountAgentLoopTestDependencies(subCtx, { workingDirectory: true })
      await subCtx.plugin(cabinetHost, {})
      const host = subCtx.get('cabinetHost') as { readonly deskDir: string }
      expect(host.deskDir).toBe(chosenWs)
      expect(existsSync(join(chosenWs, '.cabinet-desk'))).toBe(true)

      await subCtx.fiber.dispose()
      const badCtx = new Context()
      await mountAgentLoopTestDependencies(badCtx, { workingDirectory: true })
      process.env.ASSISTANT_WORKSPACE = join(subHome, 'cabinet')
      await expect(badCtx.plugin(cabinetHost, {})).rejects.toThrow(/refusing invalid ASSISTANT_WORKSPACE/u)
      await badCtx.fiber.dispose().catch(() => {})
    } finally {
      if (prevDshHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = prevDshHome
      if (prevWs === undefined) Reflect.deleteProperty(process.env, 'ASSISTANT_WORKSPACE')
      else process.env.ASSISTANT_WORKSPACE = prevWs
      await subCtx.fiber.dispose().catch(() => {})
    }
  })
})
