/**
 * Integration tests for authenticated Host routes (`/api/cabinet.*`) mounted via `cabinet-roster`
 * on a real Cordis Context (`ctx.connection.fetch.register`).
 */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { appendIfcAuditEntry, enqueueConflict, saveConflicts } from '../../packages/cabinet-core/src/index'
import { registerCabinetRoutes } from '../../packages/dsh-smart-assistant/src/host/cabinet-routes'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/host/roster-bridge'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/host/service'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

interface RegisteredRoute {
  readonly path: string
  readonly methods: readonly string[]
  readonly fetch: (req: Request) => Promise<Response>
}

async function setupRoutesHarness() {
  const root = makeTempDir('cabinet-routes-')
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  mkdirSync(join(deskDir, 'deliverables', '2026-q3-brief'), { recursive: true })
  mkdirSync(join(deskDir, 'sources'), { recursive: true })
  writeFileSync(join(deskDir, 'sources', 'q3.csv'), 'metric,value\nrev,1300\ncost,800\n', 'utf8')
  writeFileSync(
    join(deskDir, 'deliverables', '2026-q3-brief', 'memo.md'),
    '# Q3 经营简报\n\n## 事实\n- Q3 营收 1,300 万 (`sources/q3.csv:L2-L2`)\n## 假设\n- Q4 费率稳定\n## 建议\n- 推进方案 A\n',
    'utf8',
  )
  writeFileSync(join(deskDir, 'deliverables', '2026-q3-brief', 'verify.mjs'), 'console.log(1300)\n', 'utf8')
  writeFileSync(join(deskDir, 'deliverables', '2026-q3-brief', 'local-q3.csv'), 'k,v\na,100\nb,200\nc,300\n', 'utf8')
  writeFileSync(
    join(deskDir, 'deliverables', '2026-q3-brief', 'verify.json'),
    JSON.stringify({ summary: '2/2 算术核验通过', authorSeatId: 'finance', author: '财务与数据官', checks: [{ label: '营收合计', value: '¥1,300 万', ok: true }] }),
    'utf8',
  )

  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome

  const ctx = new Context()
  let seq = 0
  const renamed: Array<{ sessionId: string; title: string }> = []
  const schedulesBySession = new Map<string, Array<{ id: string; title: string; kind: string; prompt: string; scheduledAt: string }>>()
  const routes = new Map<string, RegisteredRoute>()

  ctx.provide('tools', { guard: () => () => {}, register: () => () => {}, schemas: () => [] })
  ctx.provide('agents', { list: () => [] })
  ctx.provide('systemPrompt', { section: () => () => {} })
  ctx.provide('workspaceRegistry', {
    create: async (dir: string) => ({ id: `ws-${dir}` }),
    pinSession: async () => {},
    archiveSession: async () => {},
  })
  ctx.provide('sessionController', {
    create: async () => ({ sessionId: `sess-${String(++seq)}` }),
    rename: async (req: { sessionId: string; title: string }) => { renamed.push({ sessionId: String(req.sessionId), title: req.title }) },
    resolveAgent: async () => ({ error: 'not_found' }),
    list: async () => ({ items: Array.from({ length: seq }, (_, idx) => ({ sessionId: `sess-${String(idx + 1)}`, blank: idx > 0 })) }),
  })
  ctx.provide('schedule', {
    list: async ({ sessionId }: { sessionId: string }) => schedulesBySession.get(String(sessionId)) ?? [],
    create: async (sessionId: string, req: { title: string; prompt: string; at?: string }) => {
      const id = `sch-${String(++seq)}`
      const rows = schedulesBySession.get(String(sessionId)) ?? []
      rows.push({ id, title: req.title, kind: 'at', prompt: req.prompt, scheduledAt: req.at ?? new Date(Date.now() + 60_000).toISOString() })
      schedulesBySession.set(String(sessionId), rows)
      return { id }
    },
    delete: async ({ sessionId, id }: { sessionId: string; id: string }) => {
      const rows = schedulesBySession.get(String(sessionId)) ?? []
      schedulesBySession.set(String(sessionId), rows.filter(r => r.id !== String(id)))
      return { deleted: true }
    },
  })
  ctx.provide('connection', {
    fetch: {
      register: (route: RegisteredRoute) => {
        routes.set(route.path, route)
        return async () => { routes.delete(route.path) }
      },
    },
  })

  const host = new CabinetHostService(ctx, { dataDir, deskDir })
  const roster = new CabinetRosterService(ctx)
  await roster.reconcileSeats()
  registerCabinetRoutes(ctx, host, roster)

  const call = async (pathWithQuery: string, method: 'GET' | 'POST' = 'GET', body?: unknown) => {
    const url = new URL(pathWithQuery, 'http://127.0.0.1')
    const route = routes.get(url.pathname)
    if (route === undefined) throw new Error(`Route not registered: ${url.pathname}`)
    const req = new Request(url.toString(), body === undefined
      ? { method }
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const res = await route.fetch(req)
    return { status: res.status, json: await res.json() as Record<string, unknown> }
  }

  const cleanup = async () => {
    await ctx.fiber.dispose()
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }

  return { root, dshHome, dataDir, deskDir, host, roster, renamed, schedulesBySession, routes, call, cleanup }
}

describe('authenticated /api/cabinet.* host routes', () => {
  it('serves unified state, manages seats (create/clone/update/rotate), and relocates deskDir', async () => {
    const h = await setupRoutesHarness()
    try {
      const firstSeat = h.host.getManifest().seats[0]!
      h.schedulesBySession.set(firstSeat.currentSessionId!, [{
        id: 'sch-morning',
        title: '晨报',
        kind: 'at',
        prompt: 'Prepare morning brief',
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      }])
      appendIfcAuditEntry(h.dataDir, {
        timestamp: new Date().toISOString(),
        kind: 'hard-deny',
        seatId: firstSeat.id,
        sessionId: firstSeat.currentSessionId!,
        toolName: 'read',
        outcome: 'denied',
        detail: 'blocked sensitive credential file',
      })

      const st = await h.call('/api/cabinet.state')
      expect(st.status).toBe(200)
      expect(st.json.ok).toBe(true)
      const delivs = st.json.deliverables as Array<Record<string, unknown>>
      expect(delivs).toHaveLength(1)
      expect(delivs[0]).toMatchObject({
        dir: 'deliverables/2026-q3-brief',
        verified: true,
        factCount: 1,
        authorSeatId: 'finance',
        authorLabel: '财务与数据官',
      })
      expect((st.json.auditTail as unknown[]).length).toBe(1)
      expect((st.json.schedulesBySeat as Record<string, unknown[]>)[firstSeat.id]).toHaveLength(1)
      const blanks = st.json.seatBlankById as Record<string, boolean>
      expect(blanks[firstSeat.id]).toBe(false)
      expect(Object.values(blanks).some(v => v === true)).toBe(true)

      // Create seat (lazy under V3 D2 until materialized via ensureSeatSession / 1v1 direct)
      const created = await h.call('/api/cabinet.seat', 'POST', {
        action: 'create',
        id: 'legal-counsel',
        displayName: '法务顾问',
        roleSummary: '审阅商业合同与合规边界',
        preset: 'cabinet-sealed',
        clearance: 'confidential',
        badge: '法',
        color: '#7c3aed',
      })
      expect(created.status).toBe(200)
      const legalSid = await h.roster.ensureSeatSession('legal-counsel')
      expect(legalSid).toBeDefined()
      const legal = h.host.getSeatById('legal-counsel')
      expect(legal?.currentSessionId).toBe(legalSid)

      // Security invariant: sealed seat cannot enable canDispatch
      const badUpdate = await h.call('/api/cabinet.seat', 'POST', {
        action: 'update',
        seatId: 'legal-counsel',
        canDispatch: true,
      })
      expect(badUpdate.status).toBe(409)

      // Valid update renames native session and authorizes read-only dir; safe clone strips privileges
      const goodUpdate = await h.call('/api/cabinet.seat', 'POST', {
        action: 'update',
        seatId: 'legal-counsel',
        displayName: '首席法务顾问',
        authorizedDirs: [{ path: join(h.root, 'contracts'), mode: 'read' }],
      })
      expect(goodUpdate.status).toBe(200)
      expect(h.renamed.some(r => r.title === '首席法务顾问')).toBe(true)

      // Changing preset on a bound seat automatically rotates onto a fresh session with the new preset (BUG-083)
      const oldLegalSid = h.host.getSeatById('legal-counsel')?.currentSessionId
      const presetUpdate = await h.call('/api/cabinet.seat', 'POST', {
        action: 'update',
        seatId: 'legal-counsel',
        preset: 'cabinet-general',
      })
      expect(presetUpdate.status).toBe(200)
      expect(presetUpdate.json.rotated).toBe(true)
      const newLegalSid = h.host.getSeatById('legal-counsel')?.currentSessionId
      expect(newLegalSid).toBeDefined()
      expect(newLegalSid).not.toBe(oldLegalSid)
      expect((presetUpdate.json.outcome as { oldSessionId?: string } | undefined)?.oldSessionId).toBe(oldLegalSid)

      const cloned = await h.call('/api/cabinet.seat', 'POST', {
        action: 'clone',
        sourceSeatId: 'legal-counsel',
        id: 'legal-eu',
        displayName: '欧盟法务顾问',
      })
      expect(cloned.status).toBe(200)
      const clonedSeat = h.host.getSeatById('legal-eu')!
      expect(clonedSeat.canDispatch).toBe(false)
      expect(clonedSeat.canConsult).toEqual([])
      expect(clonedSeat.authorizedDirs).toEqual([])
      expect(clonedSeat.currentSessionId).not.toBe(h.host.getSeatById('legal-counsel')?.currentSessionId)

      // Rotate seat migrates schedule
      const rotated = await h.call('/api/cabinet.seat', 'POST', { action: 'rotate', seatId: firstSeat.id })
      expect(rotated.status).toBe(200)
      const outcome = rotated.json.outcome as { newSessionId: string; migratedScheduleCount: number }
      expect(outcome.migratedScheduleCount).toBe(1)
      expect(h.schedulesBySession.get(outcome.newSessionId)).toHaveLength(1)

      // Desk validate refuses <dshHome>/sessions and warns on AGENTS.md
      const badDesk = await h.call('/api/cabinet.desk', 'POST', { action: 'validate', deskDir: join(h.dshHome, 'sessions') })
      expect(badDesk.json.ok).toBe(false)

      const newDesk = join(h.root, 'clean-desk-v2')
      mkdirSync(newDesk, { recursive: true })
      writeFileSync(join(newDesk, 'AGENTS.md'), '# repo rules\n', 'utf8')
      const warnedDesk = await h.call('/api/cabinet.desk', 'POST', { action: 'validate', deskDir: newDesk })
      expect(warnedDesk.json.ok).toBe(true)
      expect((warnedDesk.json.warnings as string[]).length).toBeGreaterThan(0)

      const relocated = await h.call('/api/cabinet.desk', 'POST', { action: 'relocate', deskDir: newDesk })
      expect(relocated.status).toBe(200)
      expect(relocated.json.ok).toBe(true)
    } finally {
      await h.cleanup()
    }
  })

  it('enforces file allowlist + 200-line cap, resolves frozen conflicts, and serves line-highlighted sources', async () => {
    const h = await setupRoutesHarness()
    try {
      // Traversal refused
      const refused = await h.call('/api/cabinet.file?key=../secret.txt')
      expect(refused.status).toBe(403)

      // Edit USER.md allowed
      const saved = await h.call('/api/cabinet.file', 'POST', { key: 'USER.md', content: '# Principal\nPrefers concise tables.\n' })
      expect(saved.status).toBe(200)
      const readBack = await h.call('/api/cabinet.file?key=USER.md')
      expect(readBack.json.content).toContain('Prefers concise tables.')

      // 200-line cap enforced on MEMORY.md
      const oversized = Array.from({ length: 220 }, (_, i) => `- item ${String(i)}`).join('\n')
      const capDenied = await h.call('/api/cabinet.file', 'POST', { key: 'shared/MEMORY.md', content: oversized })
      expect(capDenied.status).toBe(422)

      // Resolve frozen conflict -> accept_proposed appends to shared/MEMORY.md
      const list = enqueueConflict([], {
        targetFile: 'shared/MEMORY.md',
        existingClaim: 'FY26 预算上限 500 万',
        proposedClaim: 'FY26 预算上限调整为 620 万',
        sourceSessionId: 'sess-1',
        untrusted: false,
      })
      saveConflicts(h.dataDir, list)
      const resolved = await h.call('/api/cabinet.conflict', 'POST', { id: list[0]!.id, resolution: 'accept_proposed' })
      expect(resolved.status).toBe(200)
      expect(resolved.json.writtenFileKey).toBe('shared/MEMORY.md')
      expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).toContain('620 万')

      // Conflict targeting unknown/non-editable file falls back to shared/MEMORY.md and reports writtenFileKey
      const fallbackList = enqueueConflict([], {
        targetFile: 'advisors/deleted-seat/MEMORY.md',
        existingClaim: 'old',
        proposedClaim: 'fallback accepted claim',
        sourceSessionId: 'sess-1',
        untrusted: false,
      })
      saveConflicts(h.dataDir, fallbackList)
      const fallbackRes = await h.call('/api/cabinet.conflict', 'POST', { id: fallbackList[0]!.id, resolution: 'accept_proposed' })
      expect(fallbackRes.status).toBe(200)
      expect(fallbackRes.json.writtenFileKey).toBe('shared/MEMORY.md')
      expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).toContain('fallback accepted claim')

      // Deliverable + source reader with :L2-L2 highlighting (both desk-relative & bundle-local) & verify.json hydration
      const deliv = await h.call('/api/cabinet.deliverable?dir=deliverables/2026-q3-brief')
      expect(deliv.status).toBe(200)
      expect(deliv.json.scriptFile).toBe('verify.mjs')
      expect(deliv.json.verification).toEqual({
        header: '2/2 算术核验通过',
        rows: [{ label: '营收合计', value: '¥1,300 万', ok: true }],
      })
      const src = await h.call('/api/cabinet.source?target=sources/q3.csv:L2-L2&dir=deliverables/2026-q3-brief')
      expect(src.status).toBe(200)
      expect(src.json.highlightLines).toEqual([2, 2])
      const localSrc = await h.call('/api/cabinet.source?target=local-q3.csv:L2-L3&dir=deliverables/2026-q3-brief')
      expect(localSrc.status).toBe(200)
      expect(localSrc.json.highlightLines).toEqual([2, 3])
      const badSrc = await h.call('/api/cabinet.source?target=../../etc/passwd')
      expect(badSrc.status).toBe(404)

      // Underscore seat ID in brain file path is rejected consistently with SEAT_ID_RE
      const badSeatFile = await h.call('/api/cabinet.file?key=advisors/bad_id/MEMORY.md')
      expect(badSeatFile.status).toBe(403)
    } finally {
      await h.cleanup()
    }
  })

  it('exposes reconcileError on /api/cabinet.state and logs warnings on schedule failures', async () => {
    const root = makeTempDir('cabinet-routes-diag-')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const ctx = new Context()
    const warnings: string[] = []
    const routes = new Map<string, RegisteredRoute>()

    ctx.provide('tools', { guard: () => () => {}, register: () => () => {}, schemas: () => [] })
    ctx.provide('agents', { list: () => [] })
    ctx.provide('systemPrompt', { section: () => () => {} })
    ctx.provide('workspaceRegistry', {
      create: async () => { throw new Error('workspace registry offline') },
      pinSession: async () => {},
      archiveSession: async () => {},
    })
    ctx.provide('sessionController', {
      create: async () => ({ sessionId: 'sess-x' }),
      rename: async () => {},
      resolveAgent: async () => ({ error: 'not_found' }),
      list: async () => ({ items: [] }),
    })
    ctx.provide('schedule', {
      list: async () => { throw new Error('schedule store locked') },
    })
    ctx.provide('connection', {
      fetch: {
        register: (route: RegisteredRoute) => {
          routes.set(route.path, route)
          return async () => { routes.delete(route.path) }
        },
      },
    })
    const origWarn = ctx.logger.warn.bind(ctx.logger)
    ctx.logger.warn = ((...args: unknown[]) => {
      warnings.push(args.map(a => String(a)).join(' '))
      origWarn(...(args as [string]))
    }) as typeof ctx.logger.warn

    const host = new CabinetHostService(ctx, { dataDir, deskDir })
    const m = host.getManifest()
    host.commitManifest({
      ...m,
      seats: m.seats.map((s, i) => (i === 0 ? { ...s, currentSessionId: 'sess-existing-1' } : s)),
    }, m.revision)
    const roster = new CabinetRosterService(ctx)
    registerCabinetRoutes(ctx, host, roster)
    await new Promise(resolve => setTimeout(resolve, 20))

    try {
      const route = routes.get('/api/cabinet.state')!
      const res = await route.fetch(new Request('http://127.0.0.1/api/cabinet.state'))
      const json = await res.json() as Record<string, unknown>
      expect(json.ok).toBe(true)
      expect(json.reconcileError).toContain('workspace registry offline')
      expect(warnings.some(w => w.includes('schedule.list failed') && w.includes('schedule store locked'))).toBe(true)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
