/**
 * Rung 3 — registry lifecycle (HMR safety) for `cabinet-host` and `cabinet-roster`.
 *
 * Mirrors `vendor/dsh/packages/todo/tool-todo/tests/projection.spec.ts` ("drops the key when the
 * fiber unloads"): every contribution a plugin makes must be revoked when its fiber is disposed,
 * while native built-ins stay untouched. Runs on the real stack (`mountAgentLoopTestDependencies`:
 * real `ToolRuntime`, `SystemPrompt`, `CommandRuntime`, `ApprovalService`, `AgentLoop`) — the only
 * stand-in is the model (`installLlmReplay`). The hard guard is asserted *behaviourally*: an
 * external-tier read of a confidential file is denied before dispose and reaches the filesystem after.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { executeSingleTool } from './helpers/execute-tool.ts'
import {
  createRealCabinetHarness,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

/** Registered by `cabinet-host` (`installVerifyTools` + `installBrainHooks` + `CabinetGrowthCoordinator`) on the agent scope. */
const CABINET_HOST_TOOLS = [
  'session_recall',
  'remember_preference',
  'revise_memory',
  'verify_deliverable',
  'read_document',
  'kb_search',
  'propose_skill',
  'ingest_knowledge',
]
/** Registered by `cabinet-roster` (`CabinetRosterService`) on the agent scope. */
const CABINET_ROSTER_TOOLS = ['cabinet_open_matter', 'cabinet_ask']
const NATIVE_BUILT_INS = ['read', 'glob', 'skill']

function toolNames(harness: RealCabinetHarness, agent: Parameters<typeof assembleContextFor>[0]): string[] {
  return harness.ctx.tools.getAll(agent).map(s => s.name).sort()
}

async function hasBrainSection(harness: RealCabinetHarness, agent: Parameters<typeof assembleContextFor>[0]): Promise<boolean> {
  const assembled = await harness.ctx.systemPrompt.assemble(assembleContextFor(agent))
  return assembled.sections.some(s => s.name === 'cabinet:brain')
}

describe('cabinet-host registry contributions are revocable (HMR safety)', () => {
  it('tools, prompt section, diagnostics command, services, agent-bound hooks and the hard guard vanish on fiber dispose while native built-ins stay', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      diagnosticsCommand: true,
      confidentialSeed: { relPath: 'payroll.txt', content: 'SECRET_PAYROLL_HMR_7781' },
    })
    activeHarnesses.push(harness)
    const confidentialFile = join(harness.host.confidentialDir, 'payroll.txt')

    const manifest = harness.host.getManifest()
    const chiefSeat = manifest.seats.find(s => s.primary)!
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!
    const topic = await harness.createAgent({
      sessionId: 'hmr-primary-topic-1',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })
    const external = await harness.createAgent({
      sessionId: 'hmr-external-1',
      cwd: harness.deskDir,
      presetId: 'cabinet-external',
      seatId: externalSeat.id,
    })

    // ── present ──────────────────────────────────────────────────────────────
    expect(harness.ctx.get('cabinetHost')).toBeDefined()
    expect(harness.ctx.get('cabinetBrain')).toBeDefined()
    expect(harness.ctx.get('cabinetGrowth')).toBeDefined()
    expect(toolNames(harness, chief)).toEqual(expect.arrayContaining([...CABINET_HOST_TOOLS, 'cabinet_open_matter', ...NATIVE_BUILT_INS]))
    expect(toolNames(harness, chief)).not.toContain('cabinet_ask')
    expect(toolNames(harness, topic)).toEqual(expect.arrayContaining([...CABINET_ROSTER_TOOLS]))
    expect(toolNames(harness, external)).toEqual(expect.arrayContaining(['verify_deliverable', 'read_document', ...NATIVE_BUILT_INS]))
    expect(toolNames(harness, external)).not.toContain('cabinet_ask')
    expect(await hasBrainSection(harness, chief)).toBe(true)
    expect(harness.ctx.commands.find(chief, 'cabinet-diagnostics')).toBeDefined()

    const denied = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('hmr-read-before'),
      name: 'read',
      arguments: { file_path: confidentialFile },
      agent: external,
      signal: new AbortController().signal,
    })
    expect(denied.isError, JSON.stringify(denied.content)).toBe(true)
    expect(JSON.stringify(denied.content)).toContain('拒绝原因')
    expect(JSON.stringify(denied.content)).not.toContain('SECRET_PAYROLL_HMR_7781')

    // ── dispose only the cabinet-host fiber ──────────────────────────────────
    await harness.hostFiber.dispose()

    // ── removed ──────────────────────────────────────────────────────────────
    expect(harness.ctx.get('cabinetHost')).toBeUndefined()
    expect(harness.ctx.get('cabinetBrain')).toBeUndefined()
    expect(harness.ctx.get('cabinetGrowth')).toBeUndefined()
    const chiefAfter = toolNames(harness, chief)
    for (const name of CABINET_HOST_TOOLS) expect(chiefAfter, `${name} must be revoked with the fiber`).not.toContain(name)
    expect(await hasBrainSection(harness, chief)).toBe(false)
    expect(harness.ctx.commands.find(chief, 'cabinet-diagnostics')).toBeUndefined()

    // ── native built-ins untouched ───────────────────────────────────────────
    expect(chiefAfter).toEqual(expect.arrayContaining(NATIVE_BUILT_INS))
    // ── Cordis reactive injection: `cabinet-roster` declares `cabinetHost` in `static inject`,
    //    so unloading the host service cascades into the roster fiber. Pinned, not assumed: the
    //    cascade must take the roster's own contributions with it and leave native built-ins alone.
    expect(harness.ctx.get('cabinetRoster')).toBeUndefined()
    const topicAfter = toolNames(harness, topic)
    for (const name of CABINET_ROSTER_TOOLS) {
      expect(chiefAfter, `${name} must be revoked with the cascade`).not.toContain(name)
      expect(topicAfter, `${name} must be revoked with the cascade`).not.toContain(name)
    }

    // ── the hard guard is gone: the very same read now reaches the filesystem ─
    const allowed = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('hmr-read-after'),
      name: 'read',
      arguments: { file_path: confidentialFile },
      agent: external,
      signal: new AbortController().signal,
    })
    expect(allowed.isError, JSON.stringify(allowed.content)).toBe(false)
    expect(JSON.stringify(allowed.content)).toContain('SECRET_PAYROLL_HMR_7781')
  })

  it('P2 native tools.restrict and scoped skills.registerProvider isolate per-seat tools/skills and unwind cleanly on dispose (HMR safety)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const sealedSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const auditorSeat = {
      ...sealedSeat,
      id: 'read-only-auditor',
      displayName: '只读审计官',
      currentSessionId: undefined,
      skills: ['finance-compliance', 'work-delivery'],
      capabilities: {
        tools: { fsMode: 'read-only' as const, calc: true, disableNativeTools: ['apply_patch'] },
        skills: { mode: 'scoped' as const },
        modelProfile: { reasoningEffort: 'high' as const },
      },
    }
    const { currentSessionId: _drop, ...cleanAuditor } = auditorSeat
    harness.host.commitManifest({ ...manifest, seats: [...manifest.seats, cleanAuditor] }, manifest.revision)

    // Add a seat-private skill under advisors/read-only-auditor/skills/
    const privateSkillDir = join(harness.dataDir, 'advisors', 'read-only-auditor', 'skills', 'audit-checklist')
    mkdirSync(privateSkillDir, { recursive: true })
    writeFileSync(
      join(privateSkillDir, 'SKILL.md'),
      '---\nname: audit-checklist\ndescription: Seat-private audit checklist for read-only auditor.\n---\n\nAlways verify totals.\n',
      'utf8',
    )

    const auditor = await harness.createAgent({
      sessionId: 'p2-auditor-1',
      cwd: harness.deskDir,
      presetId: 'cabinet-sealed',
      seatId: 'read-only-auditor',
    })

    // Downward pruning hides write/edit from the LLM wire schemas via global tool-fs + native
    // tools.restrict() (ignoring unregistered `apply_patch` without throwing) AND denies execution via hard guard
    const beforeAssembled = await harness.ctx.systemPrompt.assemble(assembleContextFor(auditor))
    const beforeWireTools = harness.ctx.tools.getAll(auditor).map(t => t.name).sort()
    expect(beforeWireTools).toContain('read')
    expect(beforeWireTools).toContain('cabinet_calc')
    expect(beforeWireTools).not.toContain('write')
    expect(beforeWireTools).not.toContain('edit')
    expect(beforeAssembled.sections.map(s => s.name)).not.toContain('tool:write')

    const deniedWrite = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('p2-auditor-write-denied'),
      name: 'write',
      arguments: { file_path: join(harness.deskDir, 'blocked.md'), content: 'should fail' },
      agent: auditor,
      signal: new AbortController().signal,
    })
    expect(deniedWrite.isError).toBe(true)
    expect(JSON.stringify(deniedWrite.content)).toContain('read-only')

    // Native scoped SkillProvider exposes ONLY scoped curated skills + seat-private skill
    // (never morning-brief/session-recall/market-sizing)
    const beforeSkills = (await harness.ctx.skills.list({ cwd: harness.deskDir, scope: auditor })).map(s => s.name)
    expect(beforeSkills).toEqual(expect.arrayContaining(['finance-compliance', 'work-delivery', 'workspace-discovery', 'audit-checklist']))
    expect(beforeSkills).not.toContain('morning-brief')
    expect(beforeSkills).not.toContain('session-recall')
    expect(beforeSkills).not.toContain('market-sizing')

    // Disposing cabinet-host restores native write/edit and removes the scoped skill provider
    await harness.hostFiber.dispose()
    const afterWireTools = harness.ctx.tools.getAll(auditor).map(t => t.name).sort()
    expect(afterWireTools).toEqual(expect.arrayContaining(['read', 'write', 'edit']))
    expect(afterWireTools).not.toContain('cabinet_calc')
    const afterSkills = (await harness.ctx.skills.list({ cwd: harness.deskDir, scope: auditor })).map(s => s.name)
    expect(afterSkills).not.toContain('audit-checklist')
    expect(afterSkills).not.toContain('finance-compliance')
  })

  it('hides /cabinet-diagnostics from end users by default unless diagnosticsCommand is enabled', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!
    expect(harness.ctx.commands.find(chief, 'cabinet-diagnostics')).toBeUndefined()
  })
})

describe('cabinet-roster registry contributions are revocable (HMR safety)', () => {
  it('/routine command and cabinet_ask tool vanish on roster fiber dispose while cabinet-host contributions stay', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!
    const topic = await harness.createAgent({
      sessionId: 'hmr-roster-topic-1',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })
    const finSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    const fin = harness.ctx.agents.get(SessionId(finSeat.currentSessionId!))!
    const extSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-external')!
    const ext = harness.ctx.agents.get(SessionId(extSeat.currentSessionId!))!
    const ephemeral = await harness.createAgent({
      sessionId: 'bug484-ephemeral',
      cwd: `${harness.dshHome}/ephemeral-cmd-test`,
      presetId: 'cabinet-general',
    })

    // BUG-484: /routine is scoped to primary-surface root sessions with pure English host description
    // when no settings locale service is active, and dynamically switches to zh when locale.preference is zh (F-11).
    const chiefRoutine = harness.ctx.commands.find(chief, 'routine')
    expect(chiefRoutine).toBeDefined()
    expect(chiefRoutine?.description).toBe('List or run standing routines')
    expect(/[\u4e00-\u9fff]/.test(chiefRoutine?.description ?? '')).toBe(false)
    expect(harness.ctx.commands.find(fin, 'routine')).toBeUndefined()
    expect(harness.ctx.commands.find(ext, 'routine')).toBeUndefined()
    expect(harness.ctx.commands.find(ephemeral, 'routine')).toBeUndefined()
    expect(toolNames(harness, chief)).toContain('cabinet_open_matter')
    expect(toolNames(harness, chief)).not.toContain('cabinet_ask')
    expect(toolNames(harness, topic)).toEqual(expect.arrayContaining(CABINET_ROSTER_TOOLS))
    expect(harness.ctx.get('cabinetRoster')).toBeDefined()

    let localePref = 'zh'
    ;(harness.ctx.provide as (name: string, value: unknown) => void)('settings', {
      describe: () => [{ ns: 'locale', value: { preference: localePref } }],
    })
    await Promise.resolve()
    expect(harness.ctx.commands.find(chief, 'routine')?.description).toBe('查看或立即试跑常驻例行事务')
    localePref = 'en'
    ;(harness.ctx.emit as (event: string, ...args: unknown[]) => void)('settings/document-updated', 'locale')
    expect(harness.ctx.commands.find(chief, 'routine')?.description).toBe('List or run standing routines')

    await harness.rosterFiber!.dispose()

    expect(harness.ctx.get('cabinetRoster')).toBeUndefined()
    expect(harness.ctx.commands.find(chief, 'routine')).toBeUndefined()
    for (const name of CABINET_ROSTER_TOOLS) {
      expect(toolNames(harness, chief), `${name} must be revoked with the fiber`).not.toContain(name)
      expect(toolNames(harness, topic), `${name} must be revoked with the fiber`).not.toContain(name)
    }

    // cabinet-host is a separate fiber: its contributions survive the roster unload.
    expect(harness.ctx.get('cabinetHost')).toBeDefined()
    expect(toolNames(harness, chief)).toEqual(expect.arrayContaining(CABINET_HOST_TOOLS))
    expect(await hasBrainSection(harness, chief)).toBe(true)
  })
})
