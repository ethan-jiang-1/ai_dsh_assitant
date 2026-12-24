/** Round-2 R5 (BUG-735): out-of-order batch responses must not overwrite the newest matters snapshot. */
import { describe, expect, it, vi } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { archiveReadyMattersBatch } from '../../packages/dsh-smart-assistant/src/client/contract/cards'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'

const ms = [
  { matterId: 'm1', title: 'One', originSessionId: 'chief', sessionId: 'sess-1', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
  { matterId: 'm2', title: 'Two', originSessionId: 'chief', sessionId: 'sess-2', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
]

function payload(matters: readonly unknown[]) {
  return {
    ok: true, dataDir: '/tmp', deskDir: '/tmp', manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [] },
    matters, deliverables: [], conflicts: [], auditTail: [], schedulesBySeat: {}, primaryTopicSessionIds: [],
    activeDispatches: [], recentDispatches: [], memoryProposals: [], growthProposals: [], routines: [], inboxArrivals: [],
  }
}

describe('Round-2 R5: batch response ordering', () => {
  it('BUG-735 a stale matters snapshot arriving last does not undo the newer archive state', async () => {
    let releaseM1!: () => void
    const m1Gate = new Promise<void>((resolve) => { releaseM1 = resolve })
    let m2Applied = false
    const store = new CabinetClientStore(async (input, init) => {
      if (typeof input === 'string' && input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { matterId?: string }
        // The real host bumps `updatedAt` on every archive transition (BUG-751); keep the mock faithful
        // so the client's order-independent updatedAt merge is exercised instead of a tie.
        const snapA = ms.map(m => (m.matterId === 'm1' ? { ...m, status: 'archived', updatedAt: '2026-12-03T04:00:00Z' } : m))
        const snapB = ms.map(m => ({ ...m, status: 'archived', updatedAt: m.matterId === 'm1' ? '2026-12-03T04:00:00Z' : '2026-12-03T04:00:01Z' }))
        if (body.matterId === 'm1') {
          // m1's response was captured right after its commit (before m2) and is held until m2 finishes applying.
          await m1Gate
          return Response.json({ ok: true, matter: snapA[0], matters: snapA })
        }
        return Response.json({ ok: true, matter: snapB[1], matters: snapB })
      }
      return Response.json(payload(ms))
    })
    await store.refresh()
    const origCloseMatter = store.closeMatter.bind(store)
    vi.spyOn(store, 'closeMatter').mockImplementation(async (matterId) => {
      const res = await origCloseMatter(matterId)
      if (matterId === 'm2') {
        m2Applied = true
        releaseM1()
      }
      return res
    })
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      uiWorkspace: { openSession: () => {}, archiveSession: async () => {} },
    }
    await archiveReadyMattersBatch(ctx, store, [
      { matterId: 'm1', sessionId: 'sess-1', title: 'One' },
      { matterId: 'm2', sessionId: 'sess-2', title: 'Two' },
    ], 'en')
    expect(m2Applied).toBe(true)
    const snapshot = store.getSnapshot()
    expect(snapshot.matters?.find(m => m.matterId === 'm2')?.status).toBe('archived')
    expect(snapshot.matters?.find(m => m.matterId === 'm1')?.status).toBe('archived')
  })
})
