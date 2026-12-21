/**
 * Round-3 remediation (R4) — security-fence neighbours: unknown native tools fail closed,
 * the commitments ledger is write-fenced, direct-child session references pass the clearance
 * gate, and sync dispatch error outcomes propagate taint (BUG-745..748).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  evaluateToolPolicy,
  type CabinetPresetId,
  type SeatSpec,
} from 'cabinet-core'
import { createRealCabinetHarness, type RealCabinetHarness } from '../host/helpers/real-cabinet-harness.ts'
import { executeSingleTool } from '../host/helpers/execute-tool.ts'

const harnesses: RealCabinetHarness[] = []
const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function seat(preset: CabinetPresetId): SeatSpec {
  return {
    id: 'probe', displayName: 'probe', roleSummary: 'probe', preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'C', color: '#334155',
  }
}

function guardCtxFor(env: { dshHome: string; userHome: string; dataDir: string; deskDir: string; confidentialDir: string }) {
  return {
    dshHome: env.dshHome, userHome: env.userHome, dataDir: env.dataDir, deskDir: env.deskDir,
    confidentialDir: env.confidentialDir, seat: seat('cabinet-general'), sessionCwd: env.deskDir,
    toolPolicy: compileToolPolicySnapshot(),
    sessionTaint: { untrustedInput: false, confidentialRead: false, untrustedSources: [], confidentialSources: [] },
  } as Parameters<typeof checkHardGuardSync>[0]
}

function execTool(harness: RealCabinetHarness, agent: Agent, callId: string, name: string, args: Record<string, unknown>) {
  return executeSingleTool(harness.ctx, {
    callId: ToolCallId(callId), name, arguments: args, agent, signal: new AbortController().signal,
  })
}

describe('Round-3 R4: security-fence neighbours', () => {
  it('BUG-745 unknown native tool is fail-closed on every tier; known native tools stay allowed', () => {
    const snapshot = compileToolPolicySnapshot()
    for (const preset of ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const) {
      expect(evaluateToolPolicy(snapshot, seat(preset), 'dsh_unknown_new_tool').allowed).toBe(false)
    }
    expect(evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read').allowed).toBe(true)
    expect(evaluateToolPolicy(snapshot, seat('cabinet-general'), 'write').allowed).toBe(true)
  })

  it('BUG-746 shared/commitments.md is write-fenced like the other hot-memory files', () => {
    const root = mkdtempSync(join(tmpdir(), 'cabinet-r4-commitments-'))
    tempDirs.push(root)
    const dshHome = join(root, 'dsh')
    const userHome = join(root, 'home')
    const dataDir = join(dshHome, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const confidentialDir = join(dataDir, 'shared', 'confidential')
    for (const dir of [dshHome, userHome, dataDir, deskDir, confidentialDir, join(dataDir, 'shared')]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(dataDir, 'shared', 'commitments.md'), '# commitments\n', 'utf8')
    const ctx = guardCtxFor({ dshHome, userHome, dataDir, deskDir, confidentialDir })
    expect(checkHardGuardSync(ctx, 'write', { file_path: join(dataDir, 'shared', 'commitments.md'), content: 'pwn' })).toBeDefined()
    expect(checkHardGuardSync(ctx, 'write', { file_path: join(dataDir, 'shared', 'MEMORY.md'), content: 'pwn' })).toBeDefined()
  })

  it('BUG-747 a direct child with confidential taint cannot be @session-referenced by an internal-clearance seat', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true, baseGuards: false })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const internalSeat: SeatSpec = {
      id: 'internal-general', displayName: 'Internal General', roleSummary: 'x', preset: 'cabinet-general',
      clearance: 'internal', canDispatch: true, canConsult: ['secretary'], authorizedDirs: [], skills: [],
      badge: 'I', color: '#334155',
    }
    harness.host.commitManifest({ ...manifest, seats: [...manifest.seats, internalSeat] }, manifest.revision)
    const caller = await harness.createAgent({
      sessionId: 'bug747-caller', cwd: harness.deskDir, presetId: 'cabinet-general', seatId: 'internal-general',
    })
    const child = await harness.createAgent({
      sessionId: 'bug747-child', cwd: harness.deskDir, presetId: 'cabinet-general',
      meta: { origin: 'subagent', parentSession: SessionId(String(caller.id)) },
    })
    harness.host.taint.markConfidential(String(child.id), 'bug747:confidential-child')

    const candidates = [{ sessionId: String(child.id) }]
    class FakeSessionReferenceResolver extends Service {
      constructor(c: Context) { super(c, 'sessionReferenceResolver') }
      async listCandidates() { return candidates }
      async prepare(agent: Agent, _content: unknown, refs: ReadonlyArray<{ sessionId: string }>) {
        return { content: [], refs, agent }
      }
    }
    await harness.ctx.plugin(FakeSessionReferenceResolver)
    const resolver = harness.ctx.get('sessionReferenceResolver') as {
      listCandidates: (agent: Agent) => Promise<Array<{ sessionId: string }>>
    }
    const visible = (await resolver.listCandidates(caller)).map(c => c.sessionId)
    expect(visible).not.toContain(String(child.id))
  })

  it('BUG-748 a sync dispatch error outcome still propagates the specialist taint to the caller', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true, baseGuards: false })
    harnesses.push(harness)
    const chief = harness.host.getManifest().seats.find(s => s.primary)!
    const chiefAgent = harness.ctx.agents.get(chief.currentSessionId as never)!
    const subagents = harness.ctx.subagents as unknown as {
      startActivation: (...args: unknown[]) => Promise<unknown>
    }
    const origStart = subagents.startActivation
    subagents.startActivation = async (spec: { childId?: unknown }) => {
      harness.host.taint.markConfidential(String(spec.childId), 'bug748:confidential-child')
      return {
        childId: spec.childId,
        messageId: 'msg-bug748',
        result: Promise.resolve({ output: [], stopReason: 'error', diagnostic: 'boom' }),
        dispose: async () => {},
      }
    }
    try {
      const res = await execTool(harness, chiefAgent, 'bug748-ask', 'cabinet_ask', {
        to: 'secretary', title: 'Taint on error', brief: 'trigger a sync error outcome', wait: true,
      })
      expect((res.value as { status?: string }).status).toBe('error')
      expect(harness.host.taint.effective(String(chiefAgent.id)).confidentialRead).toBe(true)
    } finally {
      subagents.startActivation = origStart
    }
  })
})
