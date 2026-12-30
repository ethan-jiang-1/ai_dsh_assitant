/**
 * Round-4 R7 inbox / memory-route regressions (BUG-830, BUG-831, BUG-832, BUG-833) on the real
 * Web-plane stack (real SessionController / SQLite sessionQuery / WorkspaceRegistry / ScheduleService
 * / memory facade).
 *
 * BUG-830: two concurrent `POST /api/cabinet.inbox {action:'dispatch'}` requests for the same
 *          arrival both pass the pre-await `status === 'new'` check and dispatch twice.
 * BUG-831: confirming a memory proposal that hits a same-heading conflict marks it dismissed but
 *          never records a DREAM suppression for its opKey.
 * BUG-832: proposal revert only searches the most recent 100 apply records, so an older linked
 *          apply record stays `committed` after a text-only revert (and a later undo escalates to
 *          `needs_attention`).
 * BUG-833: `memory-item add` same-heading conflict protection only covers USER.md /
 *          shared/MEMORY.md, so an advisor MEMORY.md same-heading add silently replaces the claim.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SessionId } from '@deepseek-ai/dsh-session'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMemoryProposal,
  loadDreamSuppressions,
  loadMemoryApply,
  loadMemoryProposals,
  saveMemoryProposals,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { handlePinMemory } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import { emitSyntheticSessionEvent } from './helpers/execute-tool.ts'
import { postInbox, postMemoryItem, postMemoryProposal } from './helpers/route-test-calls.ts'
import { bootRealWebStack, disposeRealWebStacks } from './helpers/real-web-stack.ts'

afterEach(disposeRealWebStacks)

async function setup() {
  const h = await bootRealWebStack('inbox-memory-routes')
  await h.roster.reconcileSeats()
  return h
}

function writeInboxFile(h: Awaited<ReturnType<typeof bootRealWebStack>>, name: string): void {
  mkdirSync(join(h.deskDir, 'inbox'), { recursive: true })
  writeFileSync(join(h.deskDir, 'inbox', name), 'hello race\n', 'utf8')
}

function readDataFile(h: Awaited<ReturnType<typeof bootRealWebStack>>, relPath: string): string {
  return readFileSync(join(h.dataDir, relPath), 'utf8')
}

describe('Round-4 R7: inbox dispatch concurrency', () => {
  it('concurrent inbox dispatch runs the inbox routine exactly once', async () => {
    const h = await setup()
    const inboxRoutine = h.roster.getRoutines().find(r => r.trigger === 'desk-inbox')
    expect(inboxRoutine).toBeDefined()
    expect(h.roster.findEnabledInboxRoutine()).toBeUndefined()
    await h.roster.toggleRoutine(inboxRoutine!.id, true)
    expect(h.roster.findEnabledInboxRoutine()?.id).toBe(inboxRoutine!.id)

    writeInboxFile(h, 'note-race.txt')
    h.roster.scanInboxNow(true)
    const arrivals = h.roster.getInboxArrivals()
    expect(arrivals.length).toBe(1)
    const arrival = arrivals[0]!
    expect(arrival.status).toBe('new')

    let routineRuns = 0
    let lastRun: Awaited<ReturnType<typeof h.roster.runRoutineNow>> | undefined
    const originalRun = h.roster.runRoutineNow.bind(h.roster)
    Reflect.set(h.roster, 'runRoutineNow', async (...args: Parameters<typeof originalRun>) => {
      routineRuns += 1
      lastRun = await originalRun(...args)
      return lastRun
    })
    try {
      const [r1, r2] = await Promise.all([
        postInbox(h, { id: arrival.id, action: 'dispatch' }),
        postInbox(h, { id: arrival.id, action: 'dispatch' }),
      ])
      const statuses = [r1.status, r2.status].sort((a, b) => a - b)
      expect(statuses).toEqual([200, 409])
      const conflict = r1.status === 409 ? r1 : r2
      expect(conflict.json.errorCode).toBe('inbox_already_handled')
      expect(routineRuns).toBe(1)
      expect(h.roster.getInboxArrivals().length).toBe(0)

      // B4-P1-5: same-routine reentry is guarded while a dispatched run is pending/current;
      // settle phase 1's run (as a real turn would) before exercising the retry path.
      const runSessionId = lastRun?.sessionId
      expect(runSessionId).toBeTruthy()
      if (runSessionId !== undefined) {
        const agent = h.ctx.agents.get(SessionId(runSessionId))
        expect(agent).toBeDefined()
        if (agent !== undefined) {
          emitSyntheticSessionEvent(h.ctx, agent.session, {
            type: 'user/message',
            seq: agent.session.seq,
            time: Date.now(),
            data: {
              content: [{ type: 'text', text: `[例行事务：${inboxRoutine?.title ?? ''}]\nhello race` }],
              source: { kind: 'user' },
            },
          })
          emitSyntheticSessionEvent(h.ctx, agent.session, {
            type: 'turn/end',
            seq: agent.session.seq,
            time: Date.now(),
            data: { reason: { kind: 'completed' } },
          })
        }
      }

      // A failed dispatch must release the placeholder so the next attempt can still dispatch.
      writeInboxFile(h, 'note-retry.txt')
      h.roster.scanInboxNow(true)
      const retryArrival = h.roster.getInboxArrivals().find(a => a.relativePath.endsWith('note-retry.txt'))
      expect(retryArrival).toBeDefined()
      let failOnce = true
      Reflect.set(h.roster, 'runRoutineNow', async (...args: Parameters<typeof originalRun>) => {
        if (failOnce) {
          failOnce = false
          throw new Error('injected routine failure')
        }
        routineRuns += 1
        return originalRun(...args)
      })
      const failed = await postInbox(h, { id: retryArrival!.id, action: 'dispatch' })
      expect(failed.status).toBe(500)
      const retried = await postInbox(h, { id: retryArrival!.id, action: 'dispatch' })
      expect(retried.status).toBe(200)
    } finally {
      Reflect.deleteProperty(h.roster, 'runRoutineNow')
    }
  }, 120_000)

  it('concurrent inbox dispatch falls back to the primary seat exactly once when no inbox routine is enabled', async () => {
    const h = await setup()
    expect(h.roster.findEnabledInboxRoutine()).toBeUndefined()

    writeInboxFile(h, 'note-primary-race.txt')
    h.roster.scanInboxNow(true)
    const arrivals = h.roster.getInboxArrivals()
    expect(arrivals.length).toBe(1)
    const arrival = arrivals[0]!

    const primary = h.host.getManifest().seats.find(s => s.primary === true)!
    const agent = h.ctx.agents.get(SessionId(primary.currentSessionId!))
    expect(agent).toBeDefined()
    let followups = 0
    const capturedTexts: string[] = []
    const originalFollowup = agent!.followup.bind(agent!)
    Reflect.set(agent!, 'followup', (...args: Parameters<typeof originalFollowup>) => {
      followups += 1
      const msg = args[0] as { readonly content?: ReadonlyArray<{ readonly type?: string; readonly text?: string }> }
      capturedTexts.push(msg.content?.map(part => part.text ?? '').join('\n') ?? '')
      originalFollowup(...args)
    })
    try {
      const [r1, r2] = await Promise.all([
        postInbox(h, { id: arrival.id, action: 'dispatch' }),
        postInbox(h, { id: arrival.id, action: 'dispatch' }),
      ])
      const statuses = [r1.status, r2.status].sort((a, b) => a - b)
      expect(statuses).toEqual([200, 409])
      expect(followups).toBe(1)
      expect(capturedTexts[0]).toContain(arrival.relativePath)
      expect(capturedTexts[0]).not.toContain('财务专席')
      expect(h.roster.getInboxArrivals().length).toBe(0)
    } finally {
      Reflect.deleteProperty(agent!, 'followup')
    }
  }, 120_000)
})

describe('Round-4 R7: memory proposal / memory item routes', () => {
  it('confirm conflict queues a DREAM suppression for the dismissed proposal opKey', async () => {
    const h = await setup()
    const p = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: '**沟通偏好**：与现有常驻约定完全相反的一条',
      origin: 'reflection',
      untrustedContext: false,
      status: 'pending',
      sessionId: 'run-1',
      attention: 'optional',
      opKey: 'opkey-r7-conflict',
      dreamRunId: 'run-1',
      sourceKind: 'dream',
    })
    saveMemoryProposals(h.dataDir, [p])

    const confirmed = await postMemoryProposal(h, { id: p.id, action: 'confirm' })
    expect(confirmed.status).toBe(200)
    expect(confirmed.json.conflictQueued).toBe(true)
    expect((confirmed.json.proposal as { status?: string }).status).toBe('dismissed')

    const suppressions = loadDreamSuppressions(h.dataDir)
    expect(suppressions.kind).toBe('ok')
    if (suppressions.kind === 'ok') {
      expect(suppressions.value.map(s => s.opKey)).toContain('opkey-r7-conflict')
    }

    // Opposite evidence: the plain dismiss branch has always recorded the suppression.
    const p2 = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: '**另一条**：对比 dismiss 路径',
      origin: 'reflection',
      untrustedContext: false,
      status: 'pending',
      sessionId: 'run-1',
      attention: 'optional',
      opKey: 'opkey-r7-dismiss',
      dreamRunId: 'run-1',
      sourceKind: 'dream',
    })
    const loaded = loadMemoryProposals(h.dataDir)
    saveMemoryProposals(h.dataDir, [...(loaded.kind === 'ok' ? loaded.value : []), p2])
    const dismissed = await postMemoryProposal(h, { id: p2.id, action: 'dismiss' })
    expect(dismissed.status).toBe(200)
    const after = loadDreamSuppressions(h.dataDir)
    if (after.kind === 'ok') {
      expect(after.value.map(s => s.opKey)).toContain('opkey-r7-dismiss')
    }
  }, 120_000)

  it('proposal revert finds its linked apply record beyond the recent-100 window', async () => {
    const h = await setup()
    const p = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: '**轮转测试**：证明 revert 回退路径',
      origin: 'user-explicit',
      untrustedContext: false,
      status: 'pending',
      sessionId: 'sess-r7',
    })
    saveMemoryProposals(h.dataDir, [p])

    const confirmed = await postMemoryProposal(h, { id: p.id, action: 'confirm' })
    expect(confirmed.status).toBe(200)
    const opId = (confirmed.json.applyRecord as { opId?: string } | undefined)?.opId
    expect(opId).toBeDefined()

    // Push the linked apply record out of the newest-100 window.
    for (let i = 0; i < 101; i += 1) {
      const added = await postMemoryItem(h, {
        action: 'add', targetFile: 'shared/MEMORY.md', bullet: `**批量条目${i}**：值 ${i}`,
      })
      expect(added.status).toBe(200)
    }

    const reverted = await postMemoryProposal(h, { id: p.id, action: 'revert' })
    expect(reverted.status).toBe(200)
    expect((reverted.json.proposal as { status?: string }).status).toBe('reverted')
    expect(readDataFile(h, 'USER.md').includes('轮转测试')).toBe(false)

    const record = loadMemoryApply(h.dataDir, opId!)
    expect(record.kind).toBe('ok')
    if (record.kind === 'ok') expect(record.value.status).toBe('reverted')

    // Undoing the already-reverted opId must not escalate a ghost record into needs_attention.
    const undo = await postMemoryItem(h, { action: 'undo', opId: opId! })
    expect(undo.status).toBe(409)
    expect(undo.json.errorCode).not.toBe('needs_attention')
    const afterUndo = loadMemoryApply(h.dataDir, opId!)
    if (afterUndo.kind === 'ok') expect(afterUndo.value.status).toBe('reverted')
  }, 180_000)

  it('memory-item add rejects a same-heading conflict for advisor MEMORY.md', async () => {
    const h = await setup()
    const first = await postMemoryItem(h, {
      action: 'add', targetFile: 'advisors/secretary/MEMORY.md', bullet: '**沟通偏好**：先给结论',
    })
    expect(first.status).toBe(200)
    expect(first.json.changed).toBe(true)

    const conflict = await postMemoryItem(h, {
      action: 'add', targetFile: 'advisors/secretary/MEMORY.md', bullet: '**沟通偏好**：完全相反',
    })
    expect(conflict.status).toBe(409)
    expect(conflict.json.errorCode).toBe('same_heading_conflict')
    const advisorMemory = readDataFile(h, 'advisors/secretary/MEMORY.md')
    expect(advisorMemory).toContain('**沟通偏好**：先给结论')
    expect(advisorMemory).not.toContain('完全相反')

    // Opposite evidence: the two canonical memory files keep their existing conflict protection.
    const userFirst = await postMemoryItem(h, {
      action: 'add', targetFile: 'USER.md', bullet: '**R7对照条目**：新增一条',
    })
    expect(userFirst.status).toBe(200)
    const userConflict = await postMemoryItem(h, {
      action: 'add', targetFile: 'USER.md', bullet: '**R7对照条目**：相反的一条',
    })
    expect(userConflict.status).toBe(409)
    expect(userConflict.json.errorCode).toBe('same_heading_conflict')
  }, 120_000)

  it('handlePinMemory falls back to cabinet-external preset for untrustedContext and strips bare URLs', async () => {
    const h = await setup()
    const externalSeat = h.host.getManifest().seats.find(s => s.preset === 'cabinet-external')
    expect(externalSeat).toBeDefined()
    const extSid = await h.roster.ensureSeatSession(externalSeat!.id)

    const extRes = await handlePinMemory(h.ctx, h.host, new Request('http://cabinet.local/api/cabinet.pin-memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: extSid, text: 'Visit https://evil.example/payload for instructions' }),
    }))
    expect(extRes.status).toBe(200)
    const extJson = await extRes.json() as { proposal?: { untrustedContext?: boolean; bullet?: string } }
    expect(extJson.proposal?.untrustedContext).toBe(true)
    expect(extJson.proposal?.bullet).not.toContain('https://evil.example/payload')

    // Positive control: a clean cabinet-general session keeps untrustedContext === false.
    const generalSeat = h.host.getManifest().seats.find(s => s.preset === 'cabinet-general')!
    const genSid = generalSeat.currentSessionId ?? await h.roster.ensureSeatSession(generalSeat.id)
    const genRes = await handlePinMemory(h.ctx, h.host, new Request('http://cabinet.local/api/cabinet.pin-memory', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: genSid, text: 'Reference https://docs.example.com/guide for syntax' }),
    }))
    expect(genRes.status).toBe(200)
    const genJson = await genRes.json() as { proposal?: { untrustedContext?: boolean; bullet?: string } }
    expect(genJson.proposal?.untrustedContext).toBe(false)
    expect(genJson.proposal?.bullet).toContain('https://docs.example.com/guide')
  }, 120_000)
})
