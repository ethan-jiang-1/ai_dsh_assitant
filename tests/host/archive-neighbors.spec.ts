/**
 * Round-3 remediation (R5) — archive/ordering neighbours: no archived updatedAt bump from a
 * dispatch, concurrent close re-entry, invalid-JSON watermark retry, and retired-session
 * turn-intent authority (BUG-750, 752, 765, 769).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { isMatterWithinContinuationWindow } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { handleTurnIntent } from '../../packages/dsh-smart-assistant/src/host/routes/workflow-routes.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-3 R5: archive and ordering neighbours', () => {
  it('a dispatch after archive never bumps the archived updatedAt / reopens the 30-day window', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await h.roster!.openMatter({ title: '30 天归档窗重开', brief: '旧归档事项被派单复活', originSessionId: primarySid })
    const matterId = opened.matter.matterId
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(opened.matter.sessionId))
    if ('error' in resolved) throw new Error(resolved.error.message)
    const agent = resolved.agent
    const origStart = Reflect.get(h.ctx.subagents, 'startActivation')
    Reflect.set(h.ctx.subagents, 'startActivation', async (spec: { childId?: unknown }) => ({
      childId: spec.childId, messageId: 'msg-bug750', result: new Promise(() => {}), dispose: async () => {},
    }))
    try {
      await h.roster!.closeAndArchiveMatter(matterId, { skipWorkspaceArchive: true })
      const oldIso = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
      seedTestMatter(h.host, { ...h.host.getMatterById(matterId)!, updatedAt: oldIso })
      const before = h.host.getMatterById(matterId)!
      expect(isMatterWithinContinuationWindow(before)).toBe(false)
      await executeSingleTool(h.ctx, {
        callId: ToolCallId('bug750-ask'), name: 'cabinet_ask',
        arguments: { to: 'research', title: '旧归档派单', brief: '触发 updatedAt 回写', wait: false },
        agent, signal: new AbortController().signal,
      })
      const after = h.host.getMatterById(matterId)!
      expect(after.updatedAt).toBe(oldIso)
      expect(isMatterWithinContinuationWindow(after)).toBe(false)
    } finally {
      Reflect.set(h.ctx.subagents, 'startActivation', origStart)
    }
  })

  it('concurrent closeAndArchiveMatter commits archived only once (updatedAt not re-bumped)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await h.roster!.openMatter({ title: '并发重归档', brief: '并发 close 是否再次推进 updatedAt', originSessionId: primarySid })
    const matterId = opened.matter.matterId
    let archivedCommits = 0
    const origReplace = h.host.replaceMattersProjection.bind(h.host)
    h.host.replaceMattersProjection = (next) => {
      if (next.find(m => m.matterId === matterId)?.status === 'archived') archivedCommits += 1
      origReplace(next)
    }
    try {
      await Promise.all([
        h.roster!.closeAndArchiveMatter(matterId),
        h.roster!.closeAndArchiveMatter(matterId),
      ])
    } finally {
      h.host.replaceMattersProjection = origReplace
    }
    expect(archivedCommits).toBe(1)
  })

  it('an invalid-JSON consolidation does not advance the watermark, so a later archive retries', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const a = await h.createAgent({ sessionId: 'sess-bug765', cwd: h.deskDir, presetId: 'cabinet-general' })
    for (let i = 0; i < 4; i += 1) {
      a.session.append('user/message', createUserMessage({ content: [{ type: 'text', text: `请记住第 ${String(i)} 条偏好。` }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    }
    const llm = h.ctx.get('llm') as { prepareCall: (...args: unknown[]) => Promise<unknown> }
    let calls = 0
    llm.prepareCall = (async () => {
      calls += 1
      return { config: {}, stream: async function* () { yield { type: 'text-delta', text: 'not-json-at-all {{{' } } }
    })
    await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
    await vi.waitFor(() => { expect(calls).toBe(1) }, { timeout: 3000 })
    await h.ctx.workspaceRegistry.unarchiveSession(a.id)
    await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
    await vi.waitFor(() => { expect(calls).toBe(2) }, { timeout: 3000 })
  })

  it('turn-intent authority uses a retired chapter\'s own seat, not the primary seat', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    await h.roster!.ensureSeatSession('secretary')
    const outcome = await h.roster!.rotateSeat('secretary')
    const oldSid = String(outcome.oldSessionId)
    const res = await handleTurnIntent(h.host, new Request('http://127.0.0.1/api/cabinet.turn-intent', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: oldSid, delegateSeatId: 'research' }),
    }))
    // secretary has canDispatch:false → the retired chapter must be denied, not inherit chief's rights.
    expect(res.status).toBe(403)
  })
})
