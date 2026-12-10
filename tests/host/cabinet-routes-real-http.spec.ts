/**
 * Real-HTTP end-to-end tests for `/api/cabinet.*` routes over DSH's actual Host carrier:
 * - `@deepseek-ai/dsh-host-webserver` (`WebServer`, OS-assigned loopback port `0`)
 * - `@deepseek-ai/dsh-client-connection` (`ClientConnection` token exchange, cookie/Origin fence)
 * - Real `@deepseek-ai/dsh-schedule` (`ScheduleService`) reflection
 * - Real `@deepseek-ai/dsh-workspace` (`WorkspaceRegistry`)
 * - Real `cabinet-host` + `cabinet-roster` HTTP route auto-registration
 *
 * Proves auth rejection vs cookie admission, real schedule mutations, and concurrent `Promise.all`
 * 409 RMW serialization across `/api/cabinet.{file,seat,matter}` with zero disk corruption.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { apply as applyConnection, inject as connectionInject } from '@deepseek-ai/dsh-client-connection'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { loadCabinetManifest, loadMatters } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import * as cabinetRoster from '../../packages/dsh-smart-assistant/src/roster.ts'
import {
  createRealCabinetHarness,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

async function setupRealHttpHarness() {
  const harness = await createRealCabinetHarness({
    mountRoster: false,
    reconcileRoster: false,
    baseGuards: true,
  })
  activeHarnesses.push(harness)

  const ctx = harness.ctx
  if ((ctx as unknown as { get?: (k: string) => unknown }).get?.('credentials') === undefined) {
    const records = new Map<unknown, unknown>()
    ctx.provide('credentials' as never, {
      async modifyRecord(key: unknown, mutate: (current: unknown) => Promise<unknown>) {
        const current = records.get(key)
        const next = await mutate(current)
        if (next !== undefined) records.set(key, next)
        return next ?? current
      },
    } as never)
  }

  await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 })
  await ctx.plugin({ inject: [...connectionInject], apply: applyConnection })
  await ctx.plugin(cabinetRoster)
  const roster = (ctx.get as (k: string) => { reconcileSeats(): Promise<void> })('cabinetRoster')
  await roster.reconcileSeats()

  const webServer = (ctx as unknown as {
    webServer: {
      port: number
      register: (route: {
        kind: 'exact' | 'prefix'
        path: string
        handler: (req: unknown, res: unknown) => void
      }) => () => void
    }
  }).webServer
  const connection = (ctx as unknown as {
    connection: {
      authenticatedUrl(origin: string): string
      authorizeIndex(req: unknown, res: unknown): boolean
    }
  }).connection
  webServer.register({
    kind: 'exact',
    path: '/',
    handler: (req, res) => {
      if (!connection.authorizeIndex(req, res)) return
      const response = res as { writeHead: (status: number) => { end: (body?: string) => void } }
      response.writeHead(200).end('ok')
    },
  })
  const origin = `http://127.0.0.1:${String(webServer.port)}`
  const authUrl = connection.authenticatedUrl(origin)
  const tokenRes = await fetch(authUrl, { redirect: 'manual' })
  const cookie = tokenRes.headers.getSetCookie().map(c => c.split(';', 1)[0]).join('; ')
  if (!cookie) {
    throw new Error(`Expected browser auth cookie from ${authUrl}, got status=${tokenRes.status}`)
  }

  const authedFetch = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('cookie', cookie)
    headers.set('origin', origin)
    if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json')
    return fetch(`${origin}${path}`, { ...init, headers })
  }

  return { harness, origin, cookie, authedFetch }
}

describe('Real HTTP stack integration (WebServer + ClientConnection + ScheduleService + RMW 409)', () => {
  it('enforces real unauthenticated 401/403 fence vs authenticated 200 and reflects routine mutations in real ScheduleService', async () => {
    const { harness, origin, authedFetch } = await setupRealHttpHarness()

    const unauthState = await fetch(`${origin}/api/cabinet.state`)
    expect([401, 403]).toContain(unauthState.status)

    const authedState = await authedFetch('/api/cabinet.state')
    expect(authedState.status).toBe(200)
    const stateBody = await authedState.json() as {
      ok: boolean
      manifest: { seats: Array<{ id: string }> }
    }
    expect(stateBody.ok).toBe(true)
    expect(stateBody.manifest.seats.length).toBeGreaterThanOrEqual(4)

    const initialSchedules = await harness.ctx.schedule.list({})
    const beforeCount = initialSchedules.items.length

    const createRoutineRes = await authedFetch('/api/cabinet.routine', {
      method: 'POST',
      body: JSON.stringify({
        action: 'create',
        routine: {
          id: 'real-http-weekly-brief',
          title: '实栈周一经营简报',
          description: 'Real ScheduleService verification',
          seatId: 'chief',
          trigger: 'schedule',
          schedule: { kind: 'weekly', weekdays: [1], time: '09:00:00', timeZone: 'Asia/Shanghai' },
          prompt: '输出本周经营要点简报。',
          enabled: true,
        },
      }),
    })
    expect(createRoutineRes.status).toBe(200)

    const afterCreate = await harness.ctx.schedule.list({})
    expect(afterCreate.items.length).toBe(beforeCount + 1)
    expect(afterCreate.items.some(item => item.title.includes('实栈周一经营简报') || item.prompt.includes('本周经营要点'))).toBe(true)

    const disableRes = await authedFetch('/api/cabinet.routine', {
      method: 'POST',
      body: JSON.stringify({
        action: 'toggle',
        id: 'real-http-weekly-brief',
        enabled: false,
      }),
    })
    expect(disableRes.status).toBe(200)
    const afterDisable = await harness.ctx.schedule.list({})
    expect(afterDisable.items.length).toBe(beforeCount)
  })

  it('serializes concurrent Promise.all RMW contention across /api/cabinet.{file,seat,matter} with deterministic 409 and clean disk state', async () => {
    const { harness, authedFetch } = await setupRealHttpHarness()

    // 1. /api/cabinet.file concurrent expectedSha256 race: exactly 1 succeeds (200), others fail 409
    const getUser = await authedFetch('/api/cabinet.file?key=USER.md')
    expect(getUser.status).toBe(200)
    const initialUser = await getUser.json() as { ok: boolean; sha256: string; content: string }

    const fileAttempts = await Promise.all([
      authedFetch('/api/cabinet.file', {
        method: 'POST',
        body: JSON.stringify({
          key: 'USER.md',
          content: '# Profile\n- Winner A\n',
          expectedSha256: initialUser.sha256,
        }),
      }),
      authedFetch('/api/cabinet.file', {
        method: 'POST',
        body: JSON.stringify({
          key: 'USER.md',
          content: '# Profile\n- Winner B\n',
          expectedSha256: initialUser.sha256,
        }),
      }),
      authedFetch('/api/cabinet.file', {
        method: 'POST',
        body: JSON.stringify({
          key: 'USER.md',
          content: '# Profile\n- Winner C\n',
          expectedSha256: initialUser.sha256,
        }),
      }),
    ])
    const fileStatuses = fileAttempts.map(r => r.status).sort()
    expect(fileStatuses).toEqual([200, 409, 409])
    const userOnDisk = readFileSync(join(harness.dataDir, 'USER.md'), 'utf8')
    expect(['# Profile\n- Winner A\n', '# Profile\n- Winner B\n', '# Profile\n- Winner C\n']).toContain(userOnDisk)

    // 2. /api/cabinet.seat concurrent rotate race: 1 wins (200), concurrent racer hits 409
    const seatAttempts = await Promise.all([
      authedFetch('/api/cabinet.seat', {
        method: 'POST',
        body: JSON.stringify({ action: 'rotate', seatId: 'research' }),
      }),
      authedFetch('/api/cabinet.seat', {
        method: 'POST',
        body: JSON.stringify({ action: 'rotate', seatId: 'research' }),
      }),
    ])
    expect(seatAttempts.map(r => r.status).sort()).toEqual([200, 409])
    const loadedManifest = loadCabinetManifest(harness.dataDir)
    expect(loadedManifest.kind).toBe('ok')

    // 3. /api/cabinet.matter concurrent pending-item resolution race: 1 wins (200), racer hits 409, matters.json stays intact
    const seededMatterId = 'mtr-00000001'
    const primarySid = harness.host.getManifest().seats.find(s => s.primary)!.currentSessionId!
    harness.host.commitMatter({
      matterId: seededMatterId,
      title: '并发 RMW 测试专事',
      summary: 'Concurrent HTTP answer-pending race',
      originSessionId: primarySid,
      sessionId: primarySid,
      status: 'pending_confirm',
      pendingItems: [
        {
          id: 'pi-race-1',
          label: '确认执行并发竞态测试方案？',
          source: 'reply',
        },
      ],
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
    })

    const matterAttempts = await Promise.all([
      authedFetch('/api/cabinet.matter', {
        method: 'POST',
        body: JSON.stringify({
          action: 'answer-pending',
          matterId: seededMatterId,
          answer: '方案 A',
        }),
      }),
      authedFetch('/api/cabinet.matter', {
        method: 'POST',
        body: JSON.stringify({
          action: 'answer-pending',
          matterId: seededMatterId,
          answer: '方案 B',
        }),
      }),
    ])
    expect(matterAttempts.map(r => r.status).sort()).toEqual([200, 409])
    const mattersLoaded = loadMatters(harness.dataDir)
    expect(mattersLoaded.kind).toBe('ok')
  })
})
