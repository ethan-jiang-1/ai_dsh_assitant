/**
 * BUG-144 / BUG-145 adversarial specs on the REAL host stack: `createRealCabinetHarness` mounts the
 * shipping `cabinet-host` plugin over the vendor testkit (`ToolRuntime`, `ToolGuard`,
 * `ApprovalService`, `WorkingDirectory`, `Subprocess`) — the only stand-ins are the replayed model
 * and the vendor `sessionQuery` service. Every taint assertion therefore observes the same hooks
 * that gate production: `tools/post-execute` (marks) and `tools/pre-execute` (`cabinet_ask` gate).
 *
 * Proven guarantees:
 * 1. `grep` rooted at an ANCESTOR of `shared/confidential/` really returns the secret and taints the
 *    caller, so its next external dispatch escalates to a Lite-IFC approval (BUG-144a).
 * 2. A delegated subagent that reads confidential content taints its caller — a subagent outcome can
 *    no longer launder the parent through `delivery: 'caller'` (BUG-144b).
 * 3. `session_recall` returning a `cabinet-sealed` session taints the caller as `confidentialRead`
 *    (BUG-144c).
 * 4. Taint is written to `<cabinetHome>/shared/session-taint.json` on the transition and a fresh
 *    `CabinetHostService` on the same cabinet home boots tainted (restart / HMR reload, BUG-145).
 * 5. The hard guard and `WriteApprover` keep the FRONT of their waterfalls after an HMR reload, even
 *    with a competing gate registered before them (BUG-168).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import { SessionId } from '@deepseek-ai/dsh-session'
import * as cabinetHostPlugin from '../../packages/dsh-smart-assistant/src/index.ts'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/index.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const SECRET = 'SECRET_PAYROLL_Q4_8812'
const SEALED_SNIPPET = 'CONFIDENTIAL Q4 EBITDA = 42.8M USD'

const activeHarnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

/** Run only the shipping `tools/pre-execute` chain and observe the Lite-IFC gate's own decision. */
async function cabinetAskDecision(harness: RealCabinetHarness, agent: Agent, toSeatId: string): Promise<PreToolDecision> {
  return harness.ctx.waterfall(
    'tools/pre-execute',
    {
      callId: ToolCallId(`ifc-ask-${String(agent.id)}`),
      rootCallId: ToolCallId(`ifc-ask-${String(agent.id)}`),
      token: Symbol('ifc-ask'),
      name: 'cabinet_ask',
      arguments: { to: toSeatId, brief: '对比公开的竞品功能变化' },
      agent,
      signal: new AbortController().signal,
    } as never,
    async (): Promise<PreToolDecision> => ({ kind: 'allow' }),
  ) as Promise<PreToolDecision>
}

describe('BUG-144: Lite-IFC taint cannot be laundered through parent scopes, subagents or sealed recall', () => {
  it('taints on an ancestor-rooted grep, on a subagent confidential read, and on sealed session recall', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      confidentialSeed: { relPath: 'payroll.txt', content: SECRET },
      seededSearchHits: [
        { sessionId: 'sealed-cfo-history', agentPreset: 'cabinet-sealed', snippet: SEALED_SNIPPET },
        { sessionId: 'general-topic-history', agentPreset: 'cabinet-general', snippet: '公开新闻：行业政策摘要' },
      ],
    })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const chiefSeat = manifest.seats.find(s => s.primary)!
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const chief = harness.ctx.agents.get(chiefSeat.currentSessionId as never)!
    const confidentialFile = join(harness.host.confidentialDir, 'payroll.txt')

    // ── 1. Parent-dir grep: `<cabinetHome>/shared` is an ANCESTOR of `shared/confidential/` ──────
    expect(harness.host.taint.effective(String(chief.id)).confidentialRead).toBe(false)
    const grepRun = await harness.ctx.tools.execute({
      callId: ToolCallId('bug144-parent-grep'),
      name: 'grep',
      arguments: { pattern: 'SECRET_PAYROLL', path: join(harness.dataDir, 'shared') },
      agent: chief,
      signal: new AbortController().signal,
    })
    // The scope really crossed the vault: the confidential line came back through the search.
    expect(grepRun.isError).toBe(false)
    expect(JSON.stringify(grepRun.content)).toContain(SECRET)
    // …and the walker is now marked, so the next external dispatch cannot be a "clean query".
    expect(harness.host.taint.effective(String(chief.id)).confidentialRead).toBe(true)
    const chiefAsk = await cabinetAskDecision(harness, chief, externalSeat.id)
    expect(chiefAsk.kind).toBe('ask')
    if (chiefAsk.kind === 'ask') expect(chiefAsk.reason).toContain('Lite-IFC downward transfer')

    // Sibling control: an untargeted read of the desk does NOT taint, and its dispatch stays clean.
    writeFileSync(join(harness.deskDir, 'ifc-public-note.md'), 'public draft\n', 'utf8')
    const sibling = await harness.createAgent({
      sessionId: 'bug144-clean-sibling',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: chiefSeat.id,
    })
    const deskRead = await harness.ctx.tools.execute({
      callId: ToolCallId('bug144-clean-read'),
      name: 'read',
      arguments: { file_path: join(harness.deskDir, 'ifc-public-note.md') },
      agent: sibling,
      signal: new AbortController().signal,
    })
    expect(deskRead.isError).toBe(false)
    expect(harness.host.taint.effective(String(sibling.id)).confidentialRead).toBe(false)
    const cleanAsk = await cabinetAskDecision(harness, sibling, externalSeat.id)
    expect(cleanAsk.kind).toBe('allow')

    // Same reverse-containment rule for an explicitly authorized private dir: a grep rooted at its
    // parent returns the private memo, so that search is a confidential read too.
    const privateParent = join(harness.tempRoot, 'fin-private')
    const privateDir = join(privateParent, 'q4-docs')
    mkdirSync(privateDir, { recursive: true })
    writeFileSync(join(privateDir, 'board-memo.md'), 'PRIVATE_BOARD_MEMO_7712\n', 'utf8')
    const beforeAuthorize = harness.host.getManifest()
    harness.host.commitManifest({
      ...beforeAuthorize,
      seats: beforeAuthorize.seats.map(s =>
        s.id === chiefSeat.id
          ? { ...s, authorizedDirs: [...s.authorizedDirs, { path: privateDir, mode: 'read' as const }] }
          : s,
      ),
    }, beforeAuthorize.revision)
    const scoped = await harness.createAgent({
      sessionId: 'bug144-private-scope',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: chiefSeat.id,
    })
    const privateGrep = await harness.ctx.tools.execute({
      callId: ToolCallId('bug144-private-scope'),
      name: 'grep',
      arguments: { pattern: 'PRIVATE_BOARD_MEMO', path: privateParent },
      agent: scoped,
      signal: new AbortController().signal,
    })
    expect(privateGrep.isError).toBe(false)
    expect(JSON.stringify(privateGrep.content)).toContain('PRIVATE_BOARD_MEMO_7712')
    expect(harness.host.taint.effective(String(scoped.id)).confidentialRead).toBe(true)

    // ── 2. Subagent launder: the child reads the vault, the parent never sees its hooks ──────────
    const parent = await harness.createAgent({
      sessionId: 'bug144-launder-parent',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: chiefSeat.id,
    })
    const child = await harness.createAgent({
      sessionId: 'bug144-launder-child',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      meta: { origin: 'subagent', parentSession: SessionId('bug144-launder-parent') },
    })
    expect(harness.host.parentChainOf(String(child.id))).toEqual(['bug144-launder-parent'])
    expect(harness.host.taint.effective(String(child.id)).confidentialRead).toBe(false)
    expect(harness.host.taint.effective(String(parent.id)).confidentialRead).toBe(false)
    const childRead = await harness.ctx.tools.execute({
      callId: ToolCallId('bug144-child-read'),
      name: 'read',
      arguments: { file_path: confidentialFile },
      agent: child,
      signal: new AbortController().signal,
    })
    expect(childRead.isError).toBe(false)
    expect(JSON.stringify(childRead.content)).toContain(SECRET)
    expect(harness.host.taint.effective(String(child.id)).confidentialRead).toBe(true)
    // The read happened inside the child, yet the caller that will summarise its outcome is tainted.
    expect(harness.host.taint.effective(String(parent.id)).confidentialRead).toBe(true)
    const launderedAsk = await cabinetAskDecision(harness, parent, externalSeat.id)
    expect(launderedAsk.kind).toBe('ask')

    // ── 3. session_recall returns a cabinet-sealed session's content ─────────────────────────────
    const recallAgent = await harness.createAgent({
      sessionId: 'bug144-recall',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: chiefSeat.id,
    })
    expect(harness.host.taint.effective(String(recallAgent.id)).confidentialRead).toBe(false)
    const recall = await harness.ctx.tools.execute({
      callId: ToolCallId('bug144-sealed-recall'),
      name: 'session_recall',
      arguments: { query: 'EBITDA' },
      agent: recallAgent,
      signal: new AbortController().signal,
    })
    expect(recall.isError).toBe(false)
    expect(JSON.stringify(recall.content)).toContain(SEALED_SNIPPET)
    expect(harness.host.taint.effective(String(recallAgent.id)).confidentialRead).toBe(true)
    expect(harness.host.taint.effective(String(recallAgent.id)).untrustedInput).toBe(false)
    const recallAsk = await cabinetAskDecision(harness, recallAgent, externalSeat.id)
    expect(recallAsk.kind).toBe('ask')

    // A general-tier hit alone is not confidential: recall precision is preserved.
    const cleanRecallAgent = await harness.createAgent({
      sessionId: 'bug144-clean-recall',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: chiefSeat.id,
    })
    const cleanRecall = await harness.ctx.tools.execute({
      callId: ToolCallId('bug144-clean-recall'),
      name: 'session_recall',
      arguments: { query: '公开新闻' },
      agent: cleanRecallAgent,
      signal: new AbortController().signal,
    })
    expect(cleanRecall.isError).toBe(false)
    expect(JSON.stringify(cleanRecall.content)).toContain('公开新闻')
    expect(harness.host.taint.effective(String(cleanRecallAgent.id)).confidentialRead).toBe(false)
    expect(harness.host.taint.effective(String(cleanRecallAgent.id)).untrustedInput).toBe(false)
  })
})

describe('BUG-145: session taint survives a service restart / HMR reload', () => {
  it('writes an explicit atomic sidecar and a fresh CabinetHostService boots tainted', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: false,
      confidentialSeed: { relPath: 'board.txt', content: SECRET },
    })
    activeHarnesses.push(harness)
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary)!
    const agent = await harness.createAgent({
      sessionId: 'bug145-restart',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: primarySeat.id,
    })

    const read = await harness.ctx.tools.execute({
      callId: ToolCallId('bug145-read'),
      name: 'read',
      arguments: { file_path: join(harness.host.confidentialDir, 'board.txt') },
      agent,
      signal: new AbortController().signal,
    })
    expect(read.isError).toBe(false)
    expect(harness.host.taint.effective('bug145-restart').confidentialRead).toBe(true)

    // Persistence is synchronous with the mark: it is on disk before any shutdown/teardown.
    const sidecar = join(harness.dataDir, 'shared', 'session-taint.json')
    expect(existsSync(sidecar)).toBe(true)
    const persisted = JSON.parse(readFileSync(sidecar, 'utf8')) as {
      version: number
      sessions: Record<string, { confidentialRead: boolean; confidentialSources: string[] }>
    }
    expect(persisted.version).toBe(1)
    expect(persisted.sessions['bug145-restart']?.confidentialRead).toBe(true)

    // Simulated restart / HMR reload: a brand-new service (new tracker, same cabinet home) boots
    // with the mark restored before any tool can run.
    const restartedCtx = new Context()
    const restarted = new CabinetHostService(restartedCtx, { dataDir: harness.dataDir, deskDir: harness.deskDir })
    try {
      const restored = restarted.taint.effective('bug145-restart')
      expect(restored.confidentialRead).toBe(true)
      expect(restored.confidentialSources.some(source => source.endsWith('board.txt'))).toBe(true)
      expect(restarted.taint.effective('bug145-untouched').confidentialRead).toBe(false)
    } finally {
      await restartedCtx.fiber.dispose()
    }
  })
})

/**
 * A competitor gate registered BEFORE `cabinet-host` reloads (a stale HMR-remounted approval row or
 * a foreign plugin that mounted earlier) answers every pre-execute with `ask` and every approval
 * with `rejected` — the two shapes the BUG-168 probe used to win by registration order alone.
 */
describe('BUG-168: the hard guard and WriteApprover keep the front slot across an HMR reload', () => {
  it('denies and auto-approves below a gate that registered first', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary)!

    // The competitor registers while `cabinet-host` is unloaded: it now owns the earlier slot.
    harness.ctx.on('tools/pre-execute', async () => ({ kind: 'ask', reason: 'BUG-168 earlier gate answered first' }))
    harness.ctx.on('approval/request', async () => 'rejected')

    // HMR reload: the host's listeners are revoked with the fiber and re-registered AFTER the gate,
    // so only `{ prepend: true }` can put the hard guard and the approver back in front of it.
    await harness.hostFiber.dispose()
    expect(harness.ctx.get('cabinetHost')).toBeUndefined()
    await harness.ctx.plugin(cabinetHostPlugin, { dataDir: harness.dataDir, deskDir: harness.deskDir })
    const host = harness.ctx.get('cabinetHost') as CabinetHostService | undefined
    expect(host).toBeDefined()

    const agent = await harness.createAgent({
      sessionId: 'bug168-prepend-order',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
      seatId: primarySeat.id,
    })
    const exec = (name: string, args: Record<string, unknown>, callId: string) => ({
      callId: ToolCallId(callId),
      rootCallId: ToolCallId(callId),
      token: Symbol(callId),
      name,
      arguments: args,
      agent,
      signal: new AbortController().signal,
    }) as never

    // Negative control: the competitor gate IS live and owns the earlier slot, so a benign call
    // reaches it (it would also answer the two calls below without `prepend`).
    const benign = await harness.ctx.waterfall(
      'tools/pre-execute',
      exec('read', { file_path: join(harness.deskDir, 'public-note.md') }, 'bug168-benign'),
      async () => ({ kind: 'allow' }),
    ) as { kind: string; reason?: string }
    expect(benign.kind).toBe('ask')
    expect(benign.reason).toContain('BUG-168 earlier gate')

    // 1. A credential read is DENIED by the hard guard, not asked by the earlier gate (BUG-168a).
    const denied = await harness.ctx.waterfall(
      'tools/pre-execute',
      exec('read', { file_path: join(harness.dshHome, '.credentials.json') }, 'bug168-credential'),
      async () => ({ kind: 'allow' }),
    ) as { kind: string; reason?: string }
    expect(denied.kind).toBe('deny')
    expect(denied.reason).toContain('[拒绝原因]')

    // 2. An authorized desk write is AUTO-APPROVED, not rejected by the earlier gate (BUG-168b).
    let trackedOutcome = ''
    await harness.ctx.waterfall(
      'tools/execute',
      exec('write', { file_path: join(host!.deskDir, 'bug168-write.md'), content: 'ok' }, 'bug168-write'),
      async () => {
        trackedOutcome = await harness.ctx.waterfall(
          'approval/request',
          { agent, toolName: 'write', callId: ToolCallId('bug168-write'), reason: 'write outside workspace sandbox' } as never,
          async () => 'rejected',
        ) as string
        return { isError: false, value: {}, content: [] }
      },
    )
    expect(trackedOutcome).toBe('allowed-once')

    // Negative control: an UNTRACKED call cannot satisfy the five conditions, so the earlier
    // rejecter wins — proving the gate is live on `approval/request` too.
    const untrackedOutcome = await harness.ctx.waterfall(
      'approval/request',
      { agent, toolName: 'write', callId: ToolCallId('bug168-untracked'), reason: 'write outside workspace sandbox' } as never,
      async () => 'unavailable',
    )
    expect(untrackedOutcome).toBe('rejected')
  })
})
