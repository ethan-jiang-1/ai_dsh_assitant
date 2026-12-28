/**
 * Round-2 first-round remediation (R1) — seat ownership after rotation, archive window and
 * background consolidation. One `it()` per bug: BUG-714, 719, 726, 727, 728, 729, 731.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  executeSeatRotation,
  isMatterWithinContinuationWindow,
  type CabinetManifest,
  type SeatSpec,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import type { BrainHooksHandle } from '../../packages/dsh-smart-assistant/src/index.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

/**
 * Wait deterministically (without mutating archive state or sleeping on a wall-clock timeout)
 * until the serialized archive-domain queue and all in-flight archive consolidations settle.
 */
async function drainArchiveSettlement(h: RealCabinetHarness): Promise<void> {
  const coord = Reflect.get(h.roster as object, 'matters') as {
    waitForArchiveIdle(): Promise<void>
  }
  await coord.waitForArchiveIdle()
}

describe('Round-2 R1: seat ownership, archive window and consolidation', () => {
  it('retired seat chapter is bound-seat and never consolidated into primary memory', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    await h.roster!.ensureSeatSession('secretary')
    const secSid = h.host.getSeatById('secretary')!.currentSessionId!
    const secAgent = h.ctx.agents.get(SessionId(secSid))!
    secAgent.session.append(
      'user/message',
      createUserMessage({ content: [{ type: 'text', text: '秘书席专属：老板的体检结论是早期高血压，需保密。' }], source: { kind: 'user' } }),
      { surfaceOp: 'append' },
    )
    const llm = h.ctx.get('llm') as { prepareCall: (...args: unknown[]) => Promise<unknown> }
    let calls = 0
    llm.prepareCall = (async () => {
      calls += 1
      return {
        config: {},
        stream: async function* () {
          yield { type: 'text-delta', text: '{"operations":[{"op":"append","text":"SECRETARY_MEDICAL_LEAK_TOKEN","importance":3}]}' }
        },
      }
    })
    const outcome = await h.roster!.rotateSeat('secretary')
    await vi.waitFor(() => { expect(calls).toBe(1) }, { timeout: 2_000 })
    // Negative: no second (archive-event) consolidation may run once the queue settles.
    await drainArchiveSettlement(h)
    expect(calls).toBe(1)
    const oldAgent = h.ctx.agents.get(SessionId(String(outcome.oldSessionId)))
    expect(oldAgent).toBeDefined()
    expect(h.host.classifySessionRole(oldAgent!)).toBe('bound-seat')
    // onBeforeRotate's correct-seat consolidation only — no second archive-event consolidation.
    expect(calls).toBe(1)
    const chiefMem = readFileSync(join(h.dataDir, 'advisors', 'chief', 'MEMORY.md'), 'utf8')
    expect(chiefMem).not.toContain('SECRETARY_MEDICAL_LEAK_TOKEN')
    const secMem = readFileSync(join(h.dataDir, 'advisors', 'secretary', 'MEMORY.md'), 'utf8')
    expect(secMem).toContain('SECRETARY_MEDICAL_LEAK_TOKEN')
  })

  it('clearMatterPendingQuestion leaves archived matter updatedAt untouched', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const oldIso = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
    seedTestMatter(h.host, {
      matterId: 'mtr-old-pending', title: '旧事项', originSessionId: 'chief', sessionId: 'sess-old-pending',
      status: 'archived', createdAt: oldIso, updatedAt: oldIso, linkedDispatchIds: [], deliverableDirs: [],
      pendingQuestion: true,
    })
    const coord = Reflect.get(h.roster as object, 'matters') as { clearMatterPendingQuestion(sid: string): void }
    coord.clearMatterPendingQuestion('sess-old-pending')
    const after = h.host.getMatterById('mtr-old-pending')!
    expect(after.updatedAt).toBe(oldIso)
    expect(after.pendingQuestion).toBe(true)
    expect(isMatterWithinContinuationWindow(after)).toBe(false)

    // The active path still clears the flag.
    const nowIso = new Date().toISOString()
    seedTestMatter(h.host, {
      ...after, matterId: 'mtr-live-pending', sessionId: 'sess-live-pending', status: 'turned', updatedAt: nowIso,
    })
    coord.clearMatterPendingQuestion('sess-live-pending')
    expect(h.host.getMatterById('mtr-live-pending')?.pendingQuestion).toBe(false)
  })

  it('retiredSessionIds beyond 20 are kept and the 21st chapter never returns to Topics', async () => {
    const seat: SeatSpec = {
      id: 'advisor-alpha', displayName: 'Alpha', roleSummary: 'Reviews.', preset: 'cabinet-general',
      clearance: 'confidential', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [],
      badge: 'A', color: '#2563eb', currentSessionId: 'sess-old',
      retiredSessionIds: Array.from({ length: 20 }, (_, i) => `sess-retired-${String(i)}`),
    }
    const manifest: CabinetManifest = { schemaVersion: 1, revision: 3, seats: [seat] }
    const outcome = await executeSeatRotation({
      ensureWorkspace: async () => ({ id: 'ws-new' }),
      createSession: async () => ({ sessionId: 'sess-new' }),
      renameSession: async () => {},
      pinSession: async () => {},
      listSchedules: async () => [],
      createSchedule: async () => ({ id: 'sched-unused' }),
      deleteSchedule: async () => ({ deleted: true }),
      saveManifest: (next, expectedRevision) => ({ ...next, revision: expectedRevision + 1 }),
      archiveSession: async () => {},
    }, { manifest, seatId: 'advisor-alpha', targetDeskDir: '/desk' })
    expect(outcome.manifest.seats[0]?.retiredSessionIds).toHaveLength(21)
    expect(outcome.manifest.seats[0]?.retiredSessionIds).toContain('sess-old')

    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const chapter = await h.createAgent({ sessionId: 'sess-chapter-21', cwd: h.deskDir, presetId: 'cabinet-general' })
    const current = h.host.getManifest()
    const chief = current.seats.find(s => s.primary)!
    h.host.commitManifest({
      ...current,
      seats: current.seats.map(s => (s.id === chief.id ? { ...s, retiredSessionIds: [...(s.retiredSessionIds ?? []), 'sess-chapter-21'] } : s)),
    }, current.revision)
    expect(h.host.classifySessionRole(chapter)).toBe('bound-seat')
  })

  it('cold archived topic still consolidates once', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const origCreate = h.ctx.agents.create.bind(h.ctx.agents)
    let captured: { dispose: () => Promise<void> } | undefined
    h.ctx.agents.create = (async (...args: Parameters<typeof origCreate>) => {
      const handle = await origCreate(...args)
      captured = handle
      return handle
    })
    const a = await h.createAgent({ sessionId: 'sess-topic-cold', cwd: h.deskDir, presetId: 'cabinet-general' })
    a.session.append(
      'user/message',
      createUserMessage({ content: [{ type: 'text', text: '请记住：冷态话题也应在归档时巩固。' }], source: { kind: 'user' } }),
      { surfaceOp: 'append' },
    )
    const llm = h.ctx.get('llm') as { prepareCall: (...args: unknown[]) => Promise<unknown> }
    let calls = 0
    llm.prepareCall = (async () => {
      calls += 1
      return { config: {}, stream: async function* () { yield { type: 'text-delta', text: '{"operations":[]}' } } }
    })
    await captured!.dispose()
    await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
    await vi.waitFor(() => { expect(calls).toBe(1) }, { timeout: 2_000 })
    // Negative: a cold archived topic must not consolidate twice once the queue settles.
    await drainArchiveSettlement(h)
    expect(calls).toBe(1)
  })

  it('re-archive of an archived matter is idempotent and keeps the 30d boundary', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const oldIso = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
    seedTestMatter(h.host, {
      matterId: 'mtr-rearchive', title: '已归档旧案', originSessionId: 'chief', sessionId: 'sess-rearchive',
      status: 'archived', createdAt: oldIso, updatedAt: oldIso, linkedDispatchIds: [], deliverableDirs: [],
    })
    const before = h.host.getMatterById('mtr-rearchive')!
    await h.roster!.closeAndArchiveMatter('mtr-rearchive')
    const after = h.host.getMatterById('mtr-rearchive')!
    expect(after.updatedAt).toBe(before.updatedAt)
    expect(isMatterWithinContinuationWindow(after)).toBe(false)
  })

  it('reopen failure keeps the matter archived and retry succeeds after unarchive is restored (BUG-1104)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await h.roster!.openMatter({
      title: '恢复失败保持归档', brief: '验证 unarchive 失败不被吞', originSessionId: primarySid,
    })
    const matterId = opened.matter.matterId
    await h.roster!.closeAndArchiveMatter(matterId)
    expect(h.host.getMatterById(matterId)?.status).toBe('archived')

    const ws = h.ctx.workspaceRegistry
    const origUnarchive = ws.unarchiveSession.bind(ws)
    ws.unarchiveSession = async () => { throw new Error('injected_unarchive_fail') }
    try {
      await expect(h.roster!.reopenMatter(matterId)).rejects.toThrow('injected_unarchive_fail')
      expect(h.host.getMatterById(matterId)?.status).toBe('archived')
      h.roster!.reconcileActiveMatters()
      expect(h.host.getMatterById(matterId)?.status).toBe('archived')
    } finally {
      ws.unarchiveSession = origUnarchive
    }
    const reopened = await h.roster!.reopenMatter(matterId)
    expect(reopened.status).not.toBe('archived')
  }, 120_000)

  it('archive-unarchive during consolidation leaves the matter active and event sync serialized (BUG-1110)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const opened = await h.roster!.openMatter({
      title: '归档撤销竞态', brief: 'consolidation 窗口内取消归档', originSessionId: primarySid,
    })
    const matterId = opened.matter.matterId
    const sid = SessionId(opened.matter.sessionId)

    const brain = h.ctx.get('cabinetBrain') as BrainHooksHandle
    const origConsolidate = brain.consolidateSessionNow.bind(brain)
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const enteredP = new Promise<void>((resolve) => { entered = resolve })
    brain.consolidateSessionNow = async (...args: Parameters<BrainHooksHandle['consolidateSessionNow']>) => {
      entered()
      await gate
      return origConsolidate(...args)
    }

    const coordinator = Reflect.get(h.roster!, 'matters') as {
      onWorkspaceArchiveDomainChanged: () => Promise<void>
      closeAndArchiveMatter: (...args: unknown[]) => Promise<unknown>
    }
    let archivedCommits = 0
    const origReplace = h.host.replaceMattersProjection.bind(h.host)
    h.host.replaceMattersProjection = (next) => {
      if (next.find(m => m.matterId === matterId)?.status === 'archived') archivedCommits += 1
      origReplace(next)
    }
    const origClose = coordinator.closeAndArchiveMatter.bind(coordinator)
    let closePromise: Promise<unknown> | undefined
    coordinator.closeAndArchiveMatter = (...args: unknown[]) => {
      const p = origClose(...args)
      closePromise = p
      return p
    }
    try {
      await h.ctx.workspaceRegistry.archiveSession(sid, { stopActivity: true })
      await enteredP
      await h.ctx.workspaceRegistry.unarchiveSession(sid)
      release()
      const closeResult = await closePromise as { readonly status?: string } | undefined
      await coordinator.onWorkspaceArchiveDomainChanged()
      expect(archivedCommits).toBe(0)
      expect(closeResult?.status).not.toBe('archived')
      expect(h.host.getMatterById(matterId)?.status).not.toBe('archived')
      expect(h.ctx.workspaceRegistry.archivedSessionIds.map(String)).not.toContain(String(sid))
    } finally {
      release()
      brain.consolidateSessionNow = origConsolidate
      coordinator.closeAndArchiveMatter = origClose
      h.host.replaceMattersProjection = origReplace
    }
  }, 120_000)

  it('native archive and unarchive sync a matter even when its session has no live agent (BUG-1110)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    const ws = await h.ctx.workspaceRegistry.create(h.deskDir, '私人幕僚台')
    const created = await h.ctx.sessionController.create({ workspaceId: ws.id, agentPreset: 'cabinet-general' })
    const sid = SessionId(String(created.sessionId))
    const nowIso = new Date().toISOString()
    seedTestMatter(h.host, {
      matterId: 'mtr-cold-1110', title: '无活代理事项', originSessionId: primarySid, sessionId: String(sid),
      status: 'active', createdAt: nowIso, updatedAt: nowIso, linkedDispatchIds: [], deliverableDirs: [],
    })

    await h.ctx.workspaceRegistry.archiveSession(sid, { stopActivity: true })
    await vi.waitFor(() => { expect(h.host.getMatterById('mtr-cold-1110')?.status).toBe('archived') }, { timeout: 2_000 })
    await h.ctx.workspaceRegistry.unarchiveSession(sid)
    await vi.waitFor(() => { expect(h.host.getMatterById('mtr-cold-1110')?.status).not.toBe('archived') }, { timeout: 2_000 })
  }, 30_000)

  it('healing a protected seat archive uses the domain-change snapshot on a real workspace registry (BUG-1110 sibling)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const primarySid = h.host.getSeatById('chief')!.currentSessionId!
    await h.ctx.workspaceRegistry.archiveSession(SessionId(primarySid), { stopActivity: true })
    await vi.waitFor(() => {
      expect(h.ctx.workspaceRegistry.archivedSessionIds.map(String)).not.toContain(primarySid)
    }, { timeout: 2_000 })
  }, 30_000)

  it('archive-unarchive-archive consolidates only once per seq', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const a = await h.createAgent({ sessionId: 'sess-topic-rearchive', cwd: h.deskDir, presetId: 'cabinet-general' })
    const appendUser = (text: string): void => {
      a.session.append(
        'user/message',
        createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }),
        { surfaceOp: 'append' },
      )
    }
    appendUser('请记住：年度预算以美元计价。')
    const llm = h.ctx.get('llm') as { prepareCall: (...args: unknown[]) => Promise<unknown> }
    let calls = 0
    llm.prepareCall = (async () => {
      calls += 1
      return { config: {}, stream: async function* () { yield { type: 'text-delta', text: '{"operations":[]}' } } }
    })
    await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
    await vi.waitFor(() => { expect(calls).toBe(1) }, { timeout: 2_000 })
    // Negative: the same seq must not consolidate again before a new human message.
    await drainArchiveSettlement(h)
    expect(calls).toBe(1)
    await h.ctx.workspaceRegistry.unarchiveSession(a.id)
    await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
    await drainArchiveSettlement(h)
    expect(calls).toBe(1)
    // A new human message advances seq → consolidation is allowed again.
    await h.ctx.workspaceRegistry.unarchiveSession(a.id)
    appendUser('补充：季度末以人民币复核。')
    await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
    await vi.waitFor(() => { expect(calls).toBe(2) }, { timeout: 2_000 })
    expect(calls).toBe(2)
  })

  it('failed consolidation does not advance the watermark and idle retry is armed', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const a = await h.createAgent({ sessionId: 'sess-topic-fail', cwd: h.deskDir, presetId: 'cabinet-general' })
    for (let i = 0; i < 3; i += 1) {
      a.session.append(
        'user/message',
        createUserMessage({ content: [{ type: 'text', text: `请记住第 ${String(i)} 条偏好。` }], source: { kind: 'user' } }),
        { surfaceOp: 'append' },
      )
    }
    const llm = h.ctx.get('llm') as { prepareCall: (...args: unknown[]) => Promise<unknown> }
    let attempts = 0
    llm.prepareCall = (async () => {
      attempts += 1
      throw new Error('injected_llm_failure')
    })

    const realSetTimeout = globalThis.setTimeout
    const idleTimers: Array<() => void> = []
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: (...args: unknown[]) => void, delay?: number, ...rest: unknown[]) => {
      if (delay === 45_000) {
        idleTimers.push(() => { cb(...rest) })
        return { unref() {} }
      }
      return realSetTimeout(cb, delay, ...rest)
    }) as typeof globalThis.setTimeout)
    try {
      await h.ctx.workspaceRegistry.archiveSession(a.id, { stopActivity: true })
      await vi.waitFor(() => { expect(attempts).toBe(1) }, { timeout: 2_000 })
      await drainArchiveSettlement(h)
      expect(attempts).toBe(1)
      await h.ctx.workspaceRegistry.unarchiveSession(a.id)
      ;(h.ctx as { emit(n: 'agent/status', p: { readonly agent: typeof a; readonly status: 'idle' }): void }).emit(
        'agent/status',
        { agent: a, status: 'idle' },
      )
      expect(idleTimers.length).toBe(1)
      idleTimers[0]!()
      await vi.waitFor(() => { expect(attempts).toBe(2) }, { timeout: 2_000 })
      expect(attempts).toBe(2)
    } finally {
      setTimeoutSpy.mockRestore()
    }
  })
})
