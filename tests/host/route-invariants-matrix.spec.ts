/**
 * Rung 2 — Table-driven HTTP Route Invariant Matrix (`/api/cabinet.*`).
 *
 * Enforces four universal invariants across the shipping `registerCabinetRoutes` table so new
 * routes or refactors cannot reintroduce BUG-142, BUG-146, BUG-147, BUG-148, BUG-159, BUG-161,
 * or BUG-169:
 * 1. Malformed / non-object JSON on ANY POST route returns 400 with zero disk mutations (`Mb == 0`).
 * 2. Failed write mutations (4xx/5xx) leave `cabinet.yaml`, `advisors/`, and brain files byte-identical.
 * 3. Illegal state transitions (re-accepting resolved conflict, dismissing applied proposal,
 *    untrusted conflict without explicit `confirmUntrusted: true`, cap-exceeded conflict) are
 *    rejected cleanly without corrupting state.
 * 4. `GET /api/cabinet.state` polling is idempotent on disk and never wipes complementary matter
 *    states (`pendingQuestion: true`, `reply`-sourced `pendingItems`, fresh `active` matters).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMemoryProposal,
  enqueueConflict,
  loadConflicts,
  saveConflicts,
  saveMemoryProposals,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { registerCabinetRoutes } from '../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts'
import { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/host/service.ts'
import { seedTestMatter } from './helpers/real-cabinet-harness.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const TMP_ROOT = join(REPO_ROOT, 'runtime', 'tmp', 'vitest')

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

interface RegisteredRoute {
  readonly path: string
  readonly methods: readonly string[]
  readonly fetch: (req: Request) => Promise<Response>
}

/** Recursively snapshot every regular file under `dir` as relative-path → raw utf8 text. */
function snapshotDir(dir: string, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    const full = join(dir, entry.name)
    if (entry.isDirectory()) Object.assign(out, snapshotDir(full, rel))
    else if (entry.isFile()) out[rel] = readFileSync(full, 'utf8')
  }
  return out
}

async function createRouteMatrixHarness(opts?: { readonly failCreateSession?: () => boolean }) {
  mkdirSync(TMP_ROOT, { recursive: true })
  const root = mkdtempSync(join(TMP_ROOT, 'route-matrix-'))
  tempDirs.push(root)
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  mkdirSync(join(dataDir, 'shared', 'confidential'), { recursive: true })
  writeFileSync(join(dataDir, 'shared', 'confidential', 'payroll.txt'), 'SECRET_PAYROLL\n', 'utf8')

  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome

  const ctx = new Context()
  mkdirSync(deskDir, { recursive: true })
  await ctx.plugin(FsLocal, { cwd: deskDir })
  await mountAgentLoopTestDependencies(ctx, {
    tools: { mode: 'native' },
    workingDirectory: true,
    systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
  })
  let seq = 0
  const routes = new Map<string, RegisteredRoute>()
  const followups = new Map<string, unknown[]>()

  ctx.provide('workspaceRegistry', {
    archivedSessionIds: [],
    create: async (dir: string) => ({ id: `ws-${dir}` }),
    pinSession: async () => {},
    archiveSession: async () => {},
  })
  ctx.provide('sessionController', {
    create: async () => {
      if (opts?.failCreateSession?.() === true) throw new Error('injected sessionController.create failure')
      seq += 1
      return { sessionId: `session-matrix-${String(seq).padStart(4, '0')}` }
    },
    rename: async () => {},
    resolveAgent: async (sid: unknown) => ({
      agent: {
        id: sid,
        session: { header: { id: sid, cwd: deskDir } },
        followup: (msg: unknown) => {
          const list = followups.get(String(sid)) ?? []
          list.push(msg)
          followups.set(String(sid), list)
        },
      },
    }),
  })
  ctx.provide('schedule', {
    list: async () => ({ items: [], shown: 0, total: 0, limit: 100, offset: 0 }),
    create: async () => ({ id: 'sch-1' }),
    delete: async () => ({ deleted: true }),
  })
  ctx.provide('connection', {
    fetch: {
      register: (def: RegisteredRoute) => {
        routes.set(def.path, def)
        return () => { routes.delete(def.path) }
      },
    },
  })

  const host = new CabinetHostService(ctx, { dataDir, deskDir })
  const roster = new CabinetRosterService(ctx)
  registerCabinetRoutes(ctx, host, roster)
  await roster.reconcileSeats()

  const call = async (path: string, method: 'GET' | 'POST', body?: unknown, rawBody?: string): Promise<Response> => {
    const url = new URL(`http://127.0.0.1${path}`)
    const route = routes.get(url.pathname)
    if (route === undefined) throw new Error(`Route not registered: ${url.pathname}`)
    const init: RequestInit = { method }
    if (method === 'POST') {
      init.headers = { 'content-type': 'application/json' }
      init.body = rawBody ?? (body === undefined ? '' : JSON.stringify(body))
    }
    return route.fetch(new Request(url.toString(), init))
  }

  return {
    root,
    dshHome,
    dataDir,
    deskDir,
    host,
    roster,
    routes,
    call,
    cleanup: async () => {
      await ctx.fiber.dispose()
      if (prevHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
      else process.env.DSH_HOME = prevHome
    },
  }
}

describe('HTTP route invariants matrix (/api/cabinet.*)', () => {
  it('Invariant 1: every registered POST route rejects malformed / non-object JSON with 400 and Mb === 0', async () => {
    const h = await createRouteMatrixHarness()
    try {
      const postPaths = [...h.routes.values()]
        .filter(r => r.methods.includes('POST'))
        .map(r => r.path)
      expect(postPaths.length).toBeGreaterThanOrEqual(12)

      const before = snapshotDir(h.dataDir)
      for (const path of postPaths) {
        for (const rawBody of ['{broken-json', '[]', 'null', '"plain-string"', '12345']) {
          const res = await h.call(path, 'POST', undefined, rawBody)
          expect(res.status, `POST ${path} with ${rawBody} must return 400`).toBe(400)
        }
      }
      expect(snapshotDir(h.dataDir)).toEqual(before)
    } finally {
      await h.cleanup()
    }
  })

  it('Invariant 1b: wrong-type payload fields return 400 invalid_request with Mb === 0', async () => {
    const h = await createRouteMatrixHarness()
    try {
      const before = snapshotDir(h.dataDir)
      const cases: readonly (readonly [string, Record<string, unknown>])[] = [
        ['/api/cabinet.seat', { action: 123 }],
        ['/api/cabinet.seat', { action: 'create', id: 'x-bad', displayName: 999 }],
        ['/api/cabinet.seat', { action: 'create', id: 'x-bad', displayName: 'X', canDispatch: 'yes' }],
        ['/api/cabinet.seat', { action: 'create', id: 'x-bad', displayName: 'X', skills: 'not-array' }],
        ['/api/cabinet.desk', { action: 'validate', deskDir: 42 }],
        ['/api/cabinet.matter', { action: 'create', title: ['bad'], brief: 'ok' }],
        ['/api/cabinet.routine', { action: 'toggle', id: 'r1', enabled: 'true' }],
        ['/api/cabinet.turn-intent', { sessionId: 's1', delegateSeatId: 123 }],
        ['/api/cabinet.growth', { action: 'resolve', id: 'gp-1', decision: 'confirm', confirmUntrusted: 'yes' }],
        ['/api/cabinet.file', { key: 'shared/MEMORY.md', content: 12345 }],
        ['/api/cabinet.memory-item', { action: 'add', targetFile: 'shared/MEMORY.md', bullet: ['bad'] }],
        ['/api/cabinet.memory-proposal', { id: 'mp-1', action: 'confirm', confirmUntrusted: 1 }],
        ['/api/cabinet.conflict', { id: 99, resolution: 'accept_proposed' }],
        ['/api/cabinet.conflict', { id: 'cf-1', resolution: 'accept_proposed', confirmUntrusted: 'yes' }],
        ['/api/cabinet.dream', { action: 'run', force: 'yes' }],
        ['/api/cabinet.dream', { action: 'dismiss-run', runId: 42 }],
        ['/api/cabinet.inbox', { id: 'in-1', action: 'dispatch', prompt: 123 }],
        ['/api/cabinet.dispatch', { dispatchId: 123, action: 'dismiss' }],
        ['/api/cabinet.pin-memory', { sessionId: 's1', targetFile: 123 }],
        ['/api/cabinet.commitments', { id: 'c1', action: 'edit', text: ['bad'] }],
        ['/api/cabinet.seat-direct', { seatId: 42 }],
        ['/api/cabinet.seat', { action: 'create', id: 'x-bad', displayName: 'X', skills: ['ok', 123] }],
        ['/api/cabinet.seat', { action: 'update', seatId: 'chief', routing: 'bad' }],
        ['/api/cabinet.seat', { action: 'update', seatId: 'chief', routing: { typicalOutputs: ['ok', 123] } }],
        ['/api/cabinet.routine', { action: 'create', routine: { id: 'r1', title: 'T', trigger: 'manual', prompt: 'p', enabled: 'true' } }],
        ['/api/cabinet.routine', { action: 'create', routine: null }],
        ['/api/cabinet.routine', { action: 'create', routine: 'not-an-object' }],
        ['/api/cabinet.routine', { action: 'create', id: 'r1', title: 'T', trigger: 'manual', prompt: 'p', schedule: 'bad' }],
        ['/api/cabinet.commitments', { id: 'c1', action: 'cancel', days: 'abc' }],
        ['/api/cabinet.commitments', { id: 'c1', action: 'postpone', days: '2' }],
        ['/api/cabinet.growth', { action: 'list-skills', seats: 123 }],
        ['/api/cabinet.growth', { action: 'save-skill', tiers: 'bad' }],
        ['/api/cabinet.growth', { action: 'resolve', id: 'g1', decision: 'confirm', edits: 42 }],
        ['/api/cabinet.memory-proposal', { id: 123, action: 'confirm' }],
        ['/api/cabinet.inbox', { id: 'in-1', action: 123 }],
      ]
      for (const [path, payload] of cases) {
        const res = await h.call(path, 'POST', payload)
        expect(res.status, `POST ${path} ${JSON.stringify(payload)} must return 400`).toBe(400)
        const json = await res.json() as { readonly ok?: boolean; readonly errorCode?: string }
        expect(json.ok, `POST ${path} ${JSON.stringify(payload)} ok`).toBe(false)
        expect(json.errorCode, `POST ${path} ${JSON.stringify(payload)} errorCode`).toBe('invalid_request')
      }
      expect(snapshotDir(h.dataDir)).toEqual(before)
      // Positive control: nullableString accepts explicit `null` to clear delegateSeatId.
      const clearDelegate = await h.call('/api/cabinet.turn-intent', 'POST', { sessionId: 's1', delegateSeatId: null })
      expect(clearDelegate.status).toBe(200)
      const cleared = await clearDelegate.json() as { readonly ok?: boolean }
      expect(cleared.ok).toBe(true)
    } finally {
      await h.cleanup()
    }
  })

  it('Invariant 2: failed write mutations leave cabinet.yaml, advisors/, and brain files byte-identical', async () => {
    let shouldFailCreate = false
    const h = await createRouteMatrixHarness({ failCreateSession: () => shouldFailCreate })
    try {
      const extSeat = h.host.getManifest().seats.find(s => s.preset === 'cabinet-external')!
      await h.roster.ensureSeatSession(extSeat.id)
      const originalExt = h.host.getSeatById(extSeat.id)!

      const beforeInvalidCreate = snapshotDir(h.dataDir)
      const rCreate = await h.call('/api/cabinet.seat', 'POST', {
        action: 'create',
        id: 'ghost-matrix-seat',
        displayName: 'Ghost',
        preset: 'cabinet-external',
        clearance: 'confidential',
      })
      expect(rCreate.status).toBeGreaterThanOrEqual(400)
      expect(rCreate.status).toBeLessThan(500)
      expect(existsSync(join(h.dataDir, 'advisors', 'ghost-matrix-seat'))).toBe(false)
      expect(snapshotDir(h.dataDir)).toEqual(beforeInvalidCreate)

      const rClone = await h.call('/api/cabinet.seat', 'POST', {
        action: 'clone',
        sourceSeatId: originalExt.id,
        id: 'ghost-matrix-clone',
        displayName: 'Ghost Clone',
        color: 'not-a-color',
      })
      expect(rClone.status).toBeGreaterThanOrEqual(400)
      expect(existsSync(join(h.dataDir, 'advisors', 'ghost-matrix-clone'))).toBe(false)
      expect(snapshotDir(h.dataDir)).toEqual(beforeInvalidCreate)

      shouldFailCreate = true
      const rUpdate = await h.call('/api/cabinet.seat', 'POST', {
        action: 'update',
        seatId: originalExt.id,
        preset: 'cabinet-sealed',
        clearance: 'confidential',
      })
      shouldFailCreate = false
      expect(rUpdate.status).toBeGreaterThanOrEqual(400)
      const afterExt = h.host.getSeatById(originalExt.id)!
      expect(afterExt.preset).toBe('cabinet-external')
      expect(afterExt.clearance).toBe('internal')
      expect(afterExt.currentSessionId).toBe(originalExt.currentSessionId)

      for (const badDir of [h.dataDir, join(h.dataDir, 'shared', 'confidential')]) {
        const rv = await h.call('/api/cabinet.desk', 'POST', { action: 'validate', deskDir: badDir })
        expect(rv.status).toBe(200)
        const vJson = await rv.json() as { ok: boolean }
        expect(vJson.ok).toBe(false)

        const rr = await h.call('/api/cabinet.desk', 'POST', { action: 'relocate', deskDir: badDir })
        expect(rr.status).toBeGreaterThanOrEqual(400)
        expect(h.host.deskDir).toBe(h.deskDir)
      }

      const oversized = Array.from({ length: 220 }, (_, i) => `- line ${String(i + 1)}`).join('\n') + '\n'
      const beforeFile = readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')
      const rTrail = await h.call('/api/cabinet.file', 'POST', { key: 'shared/MEMORY.md ', content: oversized })
      expect(rTrail.status).toBe(422)
      expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).toBe(beforeFile)

      const outsideFile = join(h.root, 'outside.txt')
      writeFileSync(outsideFile, 'OUTSIDE_LEAK_CANARY', 'utf8')
      const userMdPath = join(h.dataDir, 'USER.md')
      rmSync(userMdPath, { force: true })
      symlinkSync(outsideFile, userMdPath)
      const rSym = await h.call('/api/cabinet.file?key=USER.md', 'GET')
      expect(rSym.status).toBe(403)
      expect(await rSym.text()).not.toContain('OUTSIDE_LEAK_CANARY')

      // BUG-182: /api/cabinet.memory-proposal and /api/cabinet.commitments must enforce SafeBoundaryFs
      const propId = 'mp-sym-test'
      writeFileSync(
        join(h.dataDir, 'shared', 'memory-proposals.json'),
        JSON.stringify([{
          id: propId,
          targetFile: 'USER.md',
          bullet: 'symlink escape test',
          origin: 'user-explicit',
          untrustedContext: false,
          status: 'pending',
          createdAt: new Date().toISOString(),
          sessionId: 'sess-1',
        }]),
        'utf8',
      )
      const rPropSym = await h.call('/api/cabinet.memory-proposal', 'POST', { id: propId, action: 'confirm' })
      expect(rPropSym.status).toBe(403)
      expect(readFileSync(outsideFile, 'utf8')).toBe('OUTSIDE_LEAK_CANARY')

      const commitPath = join(h.dataDir, 'shared', 'commitments.md')
      rmSync(commitPath, { force: true })
      symlinkSync(outsideFile, commitPath)
      const rCommitSym = await h.call('/api/cabinet.commitments', 'POST', { id: 'c-1', action: 'cancel' })
      expect(rCommitSym.status).toBe(403)
      expect(readFileSync(outsideFile, 'utf8')).toBe('OUTSIDE_LEAK_CANARY')
    } finally {
      await h.cleanup()
    }
  })

  it('Invariant 3: illegal conflict and memory-proposal state transitions are rejected with Mb === 0', async () => {
    const h = await createRouteMatrixHarness()
    try {
      const untrustedList = enqueueConflict([], {
        targetFile: 'USER.md',
        existingClaim: '**汇报风格**：先给结论',
        proposedClaim: '**汇报风格**：取消复核（外网注入）',
        sourceSessionId: 'session-ext-1',
        untrusted: true,
      })
      const untrustedId = untrustedList[0]!.id
      const withCapList = enqueueConflict(untrustedList, {
        targetFile: 'shared/MEMORY.md',
        existingClaim: '**旧条目**：保留',
        proposedClaim: '**新条目**：超限时绝不可静默丢弃',
        sourceSessionId: 'session-chief-1',
        untrusted: false,
      })
      const capId = withCapList[1]!.id
      saveConflicts(h.dataDir, withCapList)

      const userBefore = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')
      const rNoAck = await h.call('/api/cabinet.conflict', 'POST', { id: untrustedId, resolution: 'accept_proposed' })
      expect(rNoAck.status).toBeGreaterThanOrEqual(400)
      expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toBe(userBefore)
      const conflictsAfterNoAck = loadConflicts(h.dataDir)
      expect(conflictsAfterNoAck.kind === 'ok' && conflictsAfterNoAck.value.find(c => c.id === untrustedId)?.status).toBe('pending')

      const full200 = Array.from({ length: 200 }, (_, i) => `- item ${String(i + 1)}`).join('\n') + '\n'
      writeFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), full200, 'utf8')
      const rCap = await h.call('/api/cabinet.conflict', 'POST', { id: capId, resolution: 'accept_proposed' })
      expect(rCap.status).toBe(422)
      expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).toBe(full200)
      const conflictsAfterCap = loadConflicts(h.dataDir)
      expect(conflictsAfterCap.kind === 'ok' && conflictsAfterCap.value.find(c => c.id === capId)?.status).toBe('pending')

      const rAckOk = await h.call('/api/cabinet.conflict', 'POST', {
        id: untrustedId,
        resolution: 'accept_proposed',
        confirmUntrusted: true,
      })
      expect(rAckOk.status).toBe(200)
      const userAfterFirst = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')
      const rDup = await h.call('/api/cabinet.conflict', 'POST', {
        id: untrustedId,
        resolution: 'accept_proposed',
        confirmUntrusted: true,
      })
      expect(rDup.status).toBe(409)
      expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toBe(userAfterFirst)

      const proposal = createMemoryProposal({
        targetFile: 'USER.md',
        bullet: '**会议纪要**：每条带责任人与截止日期',
        origin: 'user-explicit',
        untrustedContext: false,
        sessionId: 'session-chief-1',
        status: 'pending',
      })
      saveMemoryProposals(h.dataDir, [proposal])
      expect((await h.call('/api/cabinet.memory-proposal', 'POST', { id: proposal.id, action: 'confirm' })).status).toBe(200)
      expect((await h.call('/api/cabinet.memory-proposal', 'POST', { id: proposal.id, action: 'dismiss' })).status).toBe(409)
    } finally {
      await h.cleanup()
    }
  })

  it('Invariant 4: GET /api/cabinet.state is idempotent and preserves complementary matter states (BUG-159)', async () => {
    const h = await createRouteMatrixHarness()
    try {
      const now = '2026-12-02T12:00:00.000Z'
      seedTestMatter(h.host, {
        matterId: 'mtr-ask-user',
        title: '预算审批澄清',
        originSessionId: 'session-root-1',
        sessionId: 'session-mtr-1',
        status: 'pending_confirm',
        pendingQuestion: true,
        pendingItems: [{ id: 'pi-reply-1', label: '确认是否含海外差旅', source: 'reply' }],
        linkedDispatchIds: [],
        deliverableDirs: [],
        createdAt: now,
        updatedAt: now,
      })
      seedTestMatter(h.host, {
        matterId: 'mtr-fresh-active',
        title: '新建年度复盘',
        originSessionId: 'session-root-1',
        sessionId: 'session-mtr-2',
        status: 'active',
        linkedDispatchIds: [],
        deliverableDirs: [],
        createdAt: now,
        updatedAt: now,
      })

      const mattersPath = join(h.dataDir, 'shared', 'matters.json')
      const res1 = await h.call('/api/cabinet.state', 'GET')
      expect(res1.status).toBe(200)
      const afterPoll1 = readFileSync(mattersPath, 'utf8')

      const res2 = await h.call('/api/cabinet.state', 'GET')
      expect(res2.status).toBe(200)
      const afterPoll2 = readFileSync(mattersPath, 'utf8')
      expect(afterPoll2).toBe(afterPoll1)

      const mAsk = h.host.getMatterById('mtr-ask-user')!
      expect(mAsk.pendingQuestion).toBe(true)
      expect(mAsk.pendingItems).toHaveLength(1)
      expect(mAsk.status).toBe('pending_confirm')

      const mFresh = h.host.getMatterById('mtr-fresh-active')!
      expect(mFresh.status).toBe('active')
    } finally {
      await h.cleanup()
    }
  })

  it('POST /api/cabinet.memory-proposal requires explicit confirmConfidential: true for confidentialContext proposals', async () => {
    const h = await createRouteMatrixHarness()
    try {
      const proposal = createMemoryProposal({
        targetFile: 'USER.md',
        bullet: '董事会机密预算上限 5000 万',
        sessionId: 'session-sealed-1',
        status: 'pending',
        untrustedContext: false,
        confidentialContext: true,
        origin: 'model-synthesis',
        sourceKind: 'pin',
      })
      saveMemoryProposals(h.dataDir, [proposal])

      const userMdPath = join(h.dataDir, 'USER.md')
      const beforeUserMd = existsSync(userMdPath) ? readFileSync(userMdPath, 'utf8') : undefined
      const denied = await h.call('/api/cabinet.memory-proposal', 'POST', {
        id: proposal.id,
        action: 'confirm',
      })
      expect(denied.status).toBe(409)
      const deniedJson = await denied.json() as { errorCode?: string }
      expect(deniedJson.errorCode).toBe('confirm_confidential_required')
      expect(existsSync(userMdPath) ? readFileSync(userMdPath, 'utf8') : undefined).toBe(beforeUserMd)

      const strFlagDenied = await h.call('/api/cabinet.memory-proposal', 'POST', {
        id: proposal.id,
        action: 'confirm',
        confirmConfidential: 'true',
      })
      expect(strFlagDenied.status).toBe(400)
      const strFlagJson = await strFlagDenied.json() as { errorCode?: string }
      expect(strFlagJson.errorCode).toBe('invalid_request')
      expect(existsSync(userMdPath) ? readFileSync(userMdPath, 'utf8') : undefined).toBe(beforeUserMd)

      const falseFlagDenied = await h.call('/api/cabinet.memory-proposal', 'POST', {
        id: proposal.id,
        action: 'confirm',
        confirmConfidential: false,
      })
      expect(falseFlagDenied.status).toBe(409)
      const falseFlagJson = await falseFlagDenied.json() as { errorCode?: string }
      expect(falseFlagJson.errorCode).toBe('confirm_confidential_required')
      expect(existsSync(userMdPath) ? readFileSync(userMdPath, 'utf8') : undefined).toBe(beforeUserMd)

      const allowed = await h.call('/api/cabinet.memory-proposal', 'POST', {
        id: proposal.id,
        action: 'confirm',
        confirmConfidential: true,
      })
      expect(allowed.status).toBe(200)
      expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('董事会机密预算上限 5000 万')
    } finally {
      await h.cleanup()
    }
  })
})
