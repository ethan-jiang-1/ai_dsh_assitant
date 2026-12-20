/** Round-2 R4 (BUG-718, 725, 734, 736, 737): CJK fallback recall quality and cost. */
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

interface StubSessionQuery {
  searchSessions: unknown
  listSessions: unknown
  filterEvents: unknown
  readTitleSnapshots: unknown
}

function makeHeader(id: string, cwd: string, agentPreset = 'cabinet-general') {
  return { id: SessionId(id), version: 4 as const, createdAt: Date.now(), isSeeded: false, cwd, agentPreset }
}

function rec(id: string, cwd: string) {
  return { header: makeHeader(id, cwd), live: false, persisted: true }
}

function hit(id: string, cwd: string, snippet: string) {
  return { header: makeHeader(id, cwd), bestMatch: { seq: 1, snippet } }
}

function stubQuery(h: RealCabinetHarness): StubSessionQuery {
  return h.ctx.get('sessionQuery') as unknown as StubSessionQuery
}

describe('Round-2 R4: CJK fallback recall quality and cost', () => {
  it('BUG-725 a single unrelated FTS hit no longer suppresses the title channel for Latin queries', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const chief = h.host.getManifest().seats.find(s => s.primary)!
    const nowIso = new Date().toISOString()
    h.host.commitMatter({
      matterId: 'mtr-r4-latin', title: 'Acquisition Playbook', originSessionId: 'chief',
      sessionId: 'sess-r4-matter-latin', status: 'active', createdAt: nowIso, updatedAt: nowIso,
      linkedDispatchIds: [], deliverableDirs: [],
    })
    const caller = await h.createAgent({
      sessionId: 'r4-725-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: chief.id,
    })
    const sq = stubQuery(h)
    sq.searchSessions = async () => ({ items: [hit('decoy-fts', h.deskDir, 'Acquisition decoy snippet')] })
    sq.listSessions = async () => [rec('sess-r4-matter-latin', h.deskDir), rec('decoy-fts', h.deskDir)]
    let filterCalls = 0
    sq.filterEvents = async () => { filterCalls += 1; return [] }
    sq.readTitleSnapshots = async () => []
    const out = await executeSingleTool(h.ctx, {
      callId: ToolCallId('r4-725'), name: 'session_recall', arguments: { query: 'Acquisition', limit: 5 },
      agent: caller, signal: new AbortController().signal,
    })
    const v = out.value as { hitCount: number; text: string }
    expect(v.hitCount).toBe(2)
    expect(v.text).toContain('Acquisition Playbook')
    expect(v.text).toContain('decoy-fts')
    expect(filterCalls).toBe(0) // cheap title-only channel, no content scan
  })

  it('BUG-718 interleaving lets an other-session hit through a 48-topic cabinet corpus', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const chief = h.host.getManifest().seats.find(s => s.primary)!
    const caller = await h.createAgent({
      sessionId: 'r4-718-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: chief.id,
    })
    const sq = stubQuery(h)
    const deskTopics = Array.from({ length: 48 }, (_, i) => rec(`desk-topic-${String(i)}`, h.deskDir))
    sq.searchSessions = async () => ({ items: [hit('fts-only', h.deskDir, '冷链 FTS 命中')] })
    sq.listSessions = async () => [...deskTopics, rec('other-session', '/tmp')]
    sq.filterEvents = async (sessionId: unknown) => String(sessionId) === 'other-session'
      ? [{
        sessionId: SessionId('other-session'), seq: 3, type: 'assistant/message', time: Date.now(),
        surface: 'current', text: '冷链运输成本下降，值得回顾。',
      }]
      : []
    sq.readTitleSnapshots = async () => []
    const out = await executeSingleTool(h.ctx, {
      callId: ToolCallId('r4-718'), name: 'session_recall', arguments: { query: '冷链', limit: 5 },
      agent: caller, signal: new AbortController().signal,
    })
    const v = out.value as { hitCount: number; text: string }
    expect(v.hitCount).toBe(2)
    expect(v.text).toContain('other-session')
  })

  it('BUG-736 limit=20 returns 20 hits after self-filtering (asks upstream for 21)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const chief = h.host.getManifest().seats.find(s => s.primary)!
    const caller = await h.createAgent({
      sessionId: 'r4-736-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: chief.id,
    })
    const sq = stubQuery(h)
    let requestedLimit = 0
    sq.searchSessions = async (req: { limit?: number }) => {
      requestedLimit = req.limit ?? 0
      const others = Array.from({ length: requestedLimit - 1 }, (_, i) => hit(`filler-${String(i)}`, h.deskDir, 'zzz filler'))
      return { items: [hit(String(caller.id), h.deskDir, 'self hit'), ...others] }
    }
    sq.listSessions = async () => []
    sq.filterEvents = async () => []
    sq.readTitleSnapshots = async () => []
    const out = await executeSingleTool(h.ctx, {
      callId: ToolCallId('r4-736'), name: 'session_recall', arguments: { query: 'zzz-filler', limit: 20 },
      agent: caller, signal: new AbortController().signal,
    })
    expect(requestedLimit).toBe(21)
    expect((out.value as { hitCount: number }).hitCount).toBe(20)
  })

  it('BUG-737 a title-only hit reports the title as its snippet with seq 0 (no unrelated message)', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const chief = h.host.getManifest().seats.find(s => s.primary)!
    const nowIso = new Date().toISOString()
    h.host.commitMatter({
      matterId: 'mtr-r4-title', title: 'Acquisition Playbook', originSessionId: 'chief',
      sessionId: 'sess-r4-title', status: 'active', createdAt: nowIso, updatedAt: nowIso,
      linkedDispatchIds: [], deliverableDirs: [],
    })
    const caller = await h.createAgent({
      sessionId: 'r4-737-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: chief.id,
    })
    const sq = stubQuery(h)
    sq.searchSessions = async () => ({ items: [] })
    sq.listSessions = async () => [rec('sess-r4-title', h.deskDir)]
    sq.filterEvents = async () => [{
      sessionId: SessionId('sess-r4-title'), seq: 1, type: 'assistant/message', time: Date.now(),
      surface: 'current', text: '本季经营复盘与渠道梳理。',
    }]
    sq.readTitleSnapshots = async () => []
    const out = await executeSingleTool(h.ctx, {
      callId: ToolCallId('r4-737'), name: 'session_recall', arguments: { query: 'Acquisition', limit: 5 },
      agent: caller, signal: new AbortController().signal,
    })
    const v = out.value as { text: string }
    expect(v.text).toContain('\n  Acquisition Playbook')
    expect(v.text).not.toContain('本季经营复盘与渠道梳理。')
    expect(v.text).toContain('seq=0')
  })

  it('BUG-734 an aborted session_recall stops a hung filterEvents instead of waiting for timeout', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const chief = h.host.getManifest().seats.find(s => s.primary)!
    const caller = await h.createAgent({
      sessionId: 'r4-734-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: chief.id,
    })
    const sq = stubQuery(h)
    sq.searchSessions = async () => ({ items: [] })
    sq.listSessions = async () => [rec('r4-734-topic-a', h.deskDir), rec('r4-734-topic-b', h.deskDir)]
    sq.filterEvents = () => new Promise(() => { /* never resolves */ })
    sq.readTitleSnapshots = async () => []
    const ac = new AbortController()
    const timer = setTimeout(() => { ac.abort() }, 50)
    const started = Date.now()
    const out = await executeSingleTool(h.ctx, {
      callId: ToolCallId('r4-734'), name: 'session_recall', arguments: { query: '冷链', limit: 5 },
      agent: caller, signal: ac.signal,
    })
    clearTimeout(timer)
    // The abort surfaces as an aborted tool result; the point is it returns promptly.
    expect(Date.now() - started).toBeLessThan(3000)
    expect(out).toBeDefined()
  })
})
