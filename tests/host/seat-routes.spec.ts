/**
 * Round-4 R7 seat-route regressions (BUG-827, BUG-828, BUG-829) on the fast cabinet harness
 * (real AgentLoop / ToolRuntime / WorkspaceRegistry / ScheduleService; `sessionController` and
 * `sessionQuery` are typed contract stubs; only the LLM is replayed). The real-controller seam is
 * `cabinet-real-controller-seams.spec.ts`, not this fast host-logic layer.
 *
 * BUG-827: the `rotation_required` gate never clears after a rotation because a freshly rotated
 *          (blank) session still counts as live; and a seat with no `capabilities` gets a 409 on a
 *          client-style rename because the client writes the default `fsMode: read-write`.
 * BUG-828: the `capsChanged` modelProfile signature misses `maxTokens`.
 * BUG-829: a non-primary seat's `maxTokens` `agent/request` listener is disposed by
 *          `syncDispatchTools()` and never re-bound.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { ApprovalRequestId } from '@deepseek-ai/dsh-user-approval'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'
import { driveOneTurn, postSeat } from './helpers/route-test-calls.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

async function setup(): Promise<RealCabinetHarness> {
  const h = await createRealCabinetHarness({ reconcileRoster: true })
  harnesses.push(h)
  return h
}

describe('Round-4 R7: seat capability gate and effort listener', () => {
  it('rotation_required clears after rotating onto a blank session; default fsMode is not a change', async () => {
    const h = await setup()

    // --- part 1: a live (started) session still blocks capability/clearance changes ---
    const created = await postSeat(h, {
      action: 'create', id: 'rot-seat', displayName: '轮转席', preset: 'cabinet-general', clearance: 'internal',
    })
    expect(created.status).toBe(200)
    const sid = await h.roster!.ensureSeatSession('rot-seat')
    await driveOneTurn(h, sid)

    const blocked = await postSeat(h, {
      action: 'update', seatId: 'rot-seat', capabilities: { tools: { fsMode: 'read-only' } },
    })
    expect(blocked.status).toBe(409)
    expect(blocked.json.errorCode).toBe('rotation_required')
    expect(h.host.getSeatById('rot-seat')?.capabilities?.tools?.fsMode).toBeUndefined()

    // --- rotate to a fresh, blank session: the gate must now be solvable ---
    const rotated = await postSeat(h, { action: 'rotate', seatId: 'rot-seat' })
    expect(rotated.status).toBe(200)
    const newSid = h.host.getSeatById('rot-seat')?.currentSessionId
    expect(newSid).toBeDefined()
    expect(newSid).not.toBe(sid)

    // If blankness cannot be established the gate stays fail-closed.
    const sc = h.ctx.sessionController
    const originalList = sc.list.bind(sc)
    Reflect.set(sc, 'list', async () => {
      throw new Error('session list unavailable')
    })
    try {
      const unavailable = await postSeat(h, {
        action: 'update', seatId: 'rot-seat', capabilities: { tools: { fsMode: 'read-only' } },
      })
      expect(unavailable.status).toBe(409)
      expect(unavailable.json.errorCode).toBe('rotation_required')
    } finally {
      Reflect.set(sc, 'list', originalList)
    }

    const afterRotate = await postSeat(h, {
      action: 'update', seatId: 'rot-seat', capabilities: { tools: { fsMode: 'read-only' } },
    })
    expect(afterRotate.status).toBe(200)
    expect(h.host.getSeatById('rot-seat')?.capabilities?.tools?.fsMode).toBe('read-only')

    const clearanceAfterRotate = await postSeat(h, {
      action: 'update', seatId: 'rot-seat', clearance: 'confidential',
    })
    expect(clearanceAfterRotate.status).toBe(200)
    expect(h.host.getSeatById('rot-seat')?.clearance).toBe('confidential')

    // Once that rotated session has started, the gate protects it again.
    await driveOneTurn(h, newSid!)
    const liveAgain = await postSeat(h, {
      action: 'update', seatId: 'rot-seat', clearance: 'internal',
    })
    expect(liveAgain.status).toBe(409)
    expect(liveAgain.json.errorCode).toBe('rotation_required')

    // --- part 2: no-capabilities seat + client-style rename (default fsMode read-write) ---
    const noCaps = await postSeat(h, {
      action: 'create', id: 'nocap-seat', displayName: '无能力席', preset: 'cabinet-general', clearance: 'internal',
    })
    expect(noCaps.status).toBe(200)
    expect((noCaps.json.seat as { capabilities?: unknown }).capabilities).toBeUndefined()
    const noCapsSid = await h.roster!.ensureSeatSession('nocap-seat')
    await driveOneTurn(h, noCapsSid)

    const rename = await postSeat(h, {
      action: 'update',
      seatId: 'nocap-seat',
      displayName: '无能力席2',
      roleSummary: '无能力席 (cabinet-general)',
      preset: 'cabinet-general',
      clearance: 'internal',
      badge: '无',
      color: '#0f766e',
      canDispatch: false,
      canConsult: [],
      routing: {},
      capabilities: { tools: { fsMode: 'read-write' } },
      authorizedDirs: [],
    })
    expect(rename.status).toBe(200)
    expect(h.host.getSeatById('nocap-seat')?.displayName).toBe('无能力席2')
  }, 120_000)

  it('capsChanged includes modelProfile.maxTokens so a live maxTokens-only update is 409', async () => {
    const h = await setup()
    const created = await postSeat(h, {
      action: 'create',
      id: 'mt-profile-seat',
      displayName: '令牌席',
      preset: 'cabinet-general',
      clearance: 'internal',
      capabilities: { modelProfile: { reasoningEffort: 'inherit', maxTokens: 1000 } },
    })
    expect(created.status).toBe(200)
    const sid = await h.roster!.ensureSeatSession('mt-profile-seat')
    await driveOneTurn(h, sid)

    const maxTokensOnly = await postSeat(h, {
      action: 'update', seatId: 'mt-profile-seat',
      capabilities: { modelProfile: { reasoningEffort: 'inherit', maxTokens: 2000 } },
    })
    expect(maxTokensOnly.status).toBe(409)
    expect(maxTokensOnly.json.errorCode).toBe('rotation_required')
    expect(h.host.getSeatById('mt-profile-seat')?.capabilities?.modelProfile?.maxTokens).toBe(1000)

    // Control: the same guard already fires for a reasoningEffort-only change.
    const effortOnly = await postSeat(h, {
      action: 'update', seatId: 'mt-profile-seat',
      capabilities: { modelProfile: { reasoningEffort: 'high', maxTokens: 1000 } },
    })
    expect(effortOnly.status).toBe(409)

    // Removing maxTokens is also a capability change.
    const removed = await postSeat(h, {
      action: 'update', seatId: 'mt-profile-seat',
      capabilities: { modelProfile: { reasoningEffort: 'inherit' } },
    })
    expect(removed.status).toBe(409)

    // After a rotation to a blank session the change is allowed and lands in the manifest.
    const rotated = await postSeat(h, { action: 'rotate', seatId: 'mt-profile-seat' })
    expect(rotated.status).toBe(200)
    const afterRotate = await postSeat(h, {
      action: 'update', seatId: 'mt-profile-seat',
      capabilities: { modelProfile: { reasoningEffort: 'inherit', maxTokens: 2000 } },
    })
    expect(afterRotate.status).toBe(200)
    expect(h.host.getSeatById('mt-profile-seat')?.capabilities?.modelProfile?.maxTokens).toBe(2000)
  }, 120_000)

  it('a non-primary maxTokens agent/request listener survives syncDispatchTools()', async () => {
    const h = await setup()
    const created = await postSeat(h, {
      action: 'create',
      id: 'mt-seat',
      displayName: '监听席',
      preset: 'cabinet-general',
      clearance: 'internal',
      capabilities: { modelProfile: { reasoningEffort: 'inherit', maxTokens: 1234 } },
    })
    expect(created.status).toBe(200)
    const sid = await h.roster!.ensureSeatSession('mt-seat')

    const effort = Reflect.get(h.roster!, 'effort') as object
    const disposers = Reflect.get(effort, 'effortDisposers') as Map<string, () => void>
    expect(disposers.has(sid)).toBe(true)

    h.roster!.syncDispatchTools()
    expect(disposers.has(sid)).toBe(true)

    // A second sync must be idempotent too (no duplicate listener, no disposal).
    h.roster!.syncDispatchTools()
    expect(disposers.has(sid)).toBe(true)
  }, 120_000)

  it('seat mutate rejects stale or malformed expectedRevision with 409/400 without overwriting security boundaries', async () => {
    const h = await setup()
    const created = await postSeat(h, {
      action: 'create',
      id: 'rev-seat',
      displayName: '并发席',
      preset: 'cabinet-general',
      clearance: 'confidential',
    })
    expect(created.status).toBe(200)
    const revBefore = h.host.getManifest().revision

    const tightened = await postSeat(h, {
      action: 'update',
      seatId: 'rev-seat',
      expectedRevision: revBefore,
      clearance: 'internal',
    })
    expect(tightened.status).toBe(200)
    expect(h.host.getSeatById('rev-seat')?.clearance).toBe('internal')

    const stale = await postSeat(h, {
      action: 'update',
      seatId: 'rev-seat',
      expectedRevision: revBefore,
      clearance: 'confidential',
    })
    expect(stale.status).toBe(409)
    expect(stale.json.errorCode).toBe('revision_conflict')
    expect(h.host.getSeatById('rev-seat')?.clearance).toBe('internal')

    const malformed = await postSeat(h, {
      action: 'update',
      seatId: 'rev-seat',
      expectedRevision: -1,
      displayName: '坏版本号',
    })
    expect(malformed.status).toBe(400)
    expect(malformed.json.errorCode).toBe('invalid_expected_revision')

    for (const badRev of ['1', 1.5, null]) {
      const bad = await postSeat(h, {
        action: 'update',
        seatId: 'rev-seat',
        expectedRevision: badRev,
        displayName: '非法类型版本号',
      })
      expect(bad.status).toBe(400)
      expect(bad.json.errorCode).toBe('invalid_expected_revision')
    }

    const omitted = await postSeat(h, {
      action: 'update',
      seatId: 'rev-seat',
      displayName: '省略版本号兼容',
    })
    expect(omitted.status).toBe(200)
    expect(h.host.getSeatById('rev-seat')?.displayName).toBe('省略版本号兼容')
  }, 120_000)

  it('seat update preserves the full routing contract and explicit empty routing clears it (BUG-1113)', async () => {
    const h = await setup()
    const routing = {
      whenToConsult: '合同审查',
      cannotHandle: '税务申报',
      typicalOutputs: ['风险清单', '条款建议'],
    }
    const created = await postSeat(h, {
      action: 'create', id: 'route-seat', displayName: '路由席', preset: 'cabinet-general', clearance: 'internal', routing,
    })
    expect(created.status).toBe(200)
    expect(h.host.getSeatById('route-seat')?.routing).toEqual(routing)

    const updated = await postSeat(h, {
      action: 'update', seatId: 'route-seat', displayName: '路由席2',
      routing: { ...routing, whenToConsult: '合规审查' },
    })
    expect(updated.status).toBe(200)
    expect(h.host.getSeatById('route-seat')?.routing).toEqual({ ...routing, whenToConsult: '合规审查' })

    const renamed = await postSeat(h, { action: 'update', seatId: 'route-seat', displayName: '路由席3' })
    expect(renamed.status).toBe(200)
    expect(h.host.getSeatById('route-seat')?.routing).toEqual({ ...routing, whenToConsult: '合规审查' })

    const cleared = await postSeat(h, { action: 'update', seatId: 'route-seat', routing: {} })
    expect(cleared.status).toBe(200)
    expect(h.host.getSeatById('route-seat')?.routing).toBeUndefined()
  }, 120_000)

  it('toggle-disabled refuses a busy seat with 409 seat_busy and allows retry after it is idle (BUG-1119)', async () => {
    const h = await setup()
    const created = await postSeat(h, {
      action: 'create', id: 'busy-seat', displayName: '忙碌席', preset: 'cabinet-general', clearance: 'internal',
    })
    expect(created.status).toBe(200)
    const sid = await h.roster!.ensureSeatSession('busy-seat')
    const agent = h.ctx.agents.get(SessionId(sid))
    expect(agent).toBeDefined()
    const originalStatus = Object.getOwnPropertyDescriptor(agent!, 'status')
    const setStatus = (status: 'running' | 'idle'): void => {
      Object.defineProperty(agent!, 'status', { get: () => status, configurable: true })
    }
    try {
      setStatus('running')
      const blocked = await postSeat(h, { action: 'toggle-disabled', seatId: 'busy-seat' })
      expect(blocked.status).toBe(409)
      expect(blocked.json.errorCode).toBe('seat_busy')
      expect(h.host.getSeatById('busy-seat')?.disabled).not.toBe(true)

      // Pending user interaction is busy through the same predicate (not just status === running).
      setStatus('idle')
      agent!.session.append('approval/asked', { id: ApprovalRequestId('appr-busy-seat'), toolName: 'write' })
      const pendingBlocked = await postSeat(h, { action: 'toggle-disabled', seatId: 'busy-seat' })
      expect(pendingBlocked.status).toBe(409)
      expect(pendingBlocked.json.errorCode).toBe('seat_busy')
      expect(h.host.getSeatById('busy-seat')?.disabled).not.toBe(true)
      agent!.session.append('approval/decided', { id: ApprovalRequestId('appr-busy-seat'), outcome: 'rejected' })

      // A non-empty actionable inbox is busy too.
      agent!.inbox.append('next-turn', createUserMessage({
        content: [{ type: 'text', text: 'queued work for busy-seat' }],
        source: { kind: 'user' },
      }))
      const inboxBlocked = await postSeat(h, { action: 'toggle-disabled', seatId: 'busy-seat' })
      expect(inboxBlocked.status).toBe(409)
      expect(inboxBlocked.json.errorCode).toBe('seat_busy')
      expect(h.host.getSeatById('busy-seat')?.disabled).not.toBe(true)
      agent!.inbox.clear()

      setStatus('idle')
      const disabled = await postSeat(h, { action: 'toggle-disabled', seatId: 'busy-seat' })
      expect(disabled.status).toBe(200)
      expect(h.host.getSeatById('busy-seat')?.disabled).toBe(true)

      // Enabling a disabled seat must not be blocked by its retained session being busy.
      setStatus('running')
      const enabled = await postSeat(h, { action: 'toggle-disabled', seatId: 'busy-seat' })
      expect(enabled.status).toBe(200)
      expect(h.host.getSeatById('busy-seat')?.disabled).not.toBe(true)
    } finally {
      if (originalStatus !== undefined) Object.defineProperty(agent!, 'status', originalStatus)
      else Reflect.deleteProperty(agent!, 'status')
    }
  }, 120_000)
})
