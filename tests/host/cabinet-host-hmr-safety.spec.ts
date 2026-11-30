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
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assembleContextFor } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import {
  createRealCabinetHarness,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

/** Registered by `cabinet-host` (`installVerifyTools` + `installBrainHooks`) on the agent scope. */
const CABINET_HOST_TOOLS = ['session_recall', 'remember_preference', 'verify_deliverable', 'read_document']
/** Registered by `cabinet-roster` (`CabinetRosterService`) on the agent scope. */
const CABINET_ROSTER_TOOLS = ['cabinet_open_matter', 'cabinet_ask']
const NATIVE_BUILT_INS = ['read', 'glob', 'skill']

function toolNames(harness: RealCabinetHarness, agent: Parameters<typeof assembleContextFor>[0]): string[] {
  return harness.ctx.tools.schemas(agent).map(s => s.name).sort()
}

async function hasBrainSection(harness: RealCabinetHarness, agent: Parameters<typeof assembleContextFor>[0]): Promise<boolean> {
  const assembled = await harness.ctx.systemPrompt.assemble(assembleContextFor(agent))
  return assembled.sections.some(s => s.name === 'cabinet:brain')
}

describe('cabinet-host registry contributions are revocable (HMR safety)', () => {
  it('tools, prompt section, diagnostics command, services, agent-bound hooks and the hard guard vanish on fiber dispose while native built-ins stay', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      confidentialSeed: { relPath: 'payroll.txt', content: 'SECRET_PAYROLL_HMR_7781' },
    })
    activeHarnesses.push(harness)
    const confidentialFile = join(harness.host.confidentialDir, 'payroll.txt')

    const manifest = harness.host.getManifest()
    const chiefSeat = manifest.seats.find(s => s.primary)!
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const chief = harness.ctx.agents.get(chiefSeat.currentSessionId as never)!
    const external = await harness.createAgent({
      sessionId: 'hmr-external-1',
      cwd: harness.deskDir,
      presetId: 'cabinet-external',
      seatId: externalSeat.id,
    })

    // ── present ──────────────────────────────────────────────────────────────
    expect(harness.ctx.get('cabinetHost')).toBeDefined()
    expect(harness.ctx.get('cabinetBrain')).toBeDefined()
    expect(toolNames(harness, chief)).toEqual(expect.arrayContaining([...CABINET_HOST_TOOLS, ...CABINET_ROSTER_TOOLS, ...NATIVE_BUILT_INS]))
    expect(toolNames(harness, external)).toEqual(expect.arrayContaining(['verify_deliverable', 'read_document', ...NATIVE_BUILT_INS]))
    expect(toolNames(harness, external)).not.toContain('cabinet_ask')
    expect(await hasBrainSection(harness, chief)).toBe(true)
    expect(harness.ctx.commands.find(chief, 'cabinet-diagnostics')).toBeDefined()

    const denied = await harness.ctx.tools.execute({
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
    for (const name of CABINET_ROSTER_TOOLS) expect(chiefAfter, `${name} must be revoked with the cascade`).not.toContain(name)

    // ── the hard guard is gone: the very same read now reaches the filesystem ─
    const allowed = await harness.ctx.tools.execute({
      callId: ToolCallId('hmr-read-after'),
      name: 'read',
      arguments: { file_path: confidentialFile },
      agent: external,
      signal: new AbortController().signal,
    })
    expect(allowed.isError, JSON.stringify(allowed.content)).toBe(false)
    expect(JSON.stringify(allowed.content)).toContain('SECRET_PAYROLL_HMR_7781')
  })
})

describe('cabinet-roster registry contributions are revocable (HMR safety)', () => {
  it('/routine command and cabinet_ask tool vanish on roster fiber dispose while cabinet-host contributions stay', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(chiefSeat.currentSessionId as never)!

    expect(harness.ctx.commands.find(chief, 'routine')).toBeDefined()
    expect(toolNames(harness, chief)).toEqual(expect.arrayContaining(CABINET_ROSTER_TOOLS))
    expect(harness.ctx.get('cabinetRoster')).toBeDefined()

    await harness.rosterFiber!.dispose()

    expect(harness.ctx.get('cabinetRoster')).toBeUndefined()
    expect(harness.ctx.commands.find(chief, 'routine')).toBeUndefined()
    for (const name of CABINET_ROSTER_TOOLS) expect(toolNames(harness, chief), `${name} must be revoked with the fiber`).not.toContain(name)

    // cabinet-host is a separate fiber: its contributions survive the roster unload.
    expect(harness.ctx.get('cabinetHost')).toBeDefined()
    expect(toolNames(harness, chief)).toEqual(expect.arrayContaining(CABINET_HOST_TOOLS))
    expect(await hasBrainSection(harness, chief)).toBe(true)
  })
})
