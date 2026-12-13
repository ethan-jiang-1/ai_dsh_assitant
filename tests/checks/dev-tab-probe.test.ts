import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext, runInThisContext, Script } from 'node:vm'
import { zstdCompressSync } from 'node:zlib'
import yaml from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import {
  fetchLiveBlackbox,
  fetchLiveInspectorTree,
  fetchLivePluginInventory,
  formatLiveProbeText,
  isPermissionError,
  parseLsofFieldNames,
  readRecentStartupLogs,
  redactDiagText,
  scanRepoDevState,
  verifyPidIsDshInstance,
  type ProbeReport,
} from '../../tools/dev/dev-probe-core.ts'
import { decodeMultiFrameZstd } from '../../tools/dev/lib/zstd-frames.ts'
import { instanceReusable, registryPath } from '../../tools/dev/instance.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkTmpDir('vitest/dev-tab-probe', prefix)
  tempDirs.push(dir)
  return dir
}

function makeProbeReportFixture(home: string, overrides: Partial<ProbeReport> = {}): ProbeReport {
  return {
    schemaVersion: 1,
    scannedAt: '2026-12-07T00:00:00.000Z',
    repoRoot,
    home,
    profile: 'dev',
    ledger: null,
    staleTestLedgers: 0,
    liveHolders: [],
    orphanDshHolders: [],
    lockedSessions: [],
    recentSessions: [],
    liveBlackbox: { ok: false, reason: 'none' },
    livePluginInventory: { ok: false, reason: 'none' },
    liveInspectorTree: { ok: false, mounted: false, reason: 'none' },
    blackboxLogTail: [],
    cabinetLogTail: [],
    startupLogs: [],
    serverLogTail: [],
    pluginContext: null,
    ...overrides,
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('261205 generic dev-tab-probe & @dsh-dev/tab-diag', () => {
  it('redacts tokens/secrets and parses lsof -Fn + EPERM signatures accurately', () => {
    expect(redactDiagText('http://127.0.0.1:65532/?token=abc123&x=1 Bearer secret9999 sk-test12345678'))
      .toBe('http://127.0.0.1:65532/?token=<redacted>&x=1 Bearer <redacted> sk-<redacted>')

    const parsed = parseLsofFieldNames('p100\nf19\nn/a/b\np200\nf20\nn/c/d\n')
    expect([...(parsed.get(100) ?? [])]).toEqual(['/a/b'])
    expect([...(parsed.get(200) ?? [])]).toEqual(['/c/d'])

    expect(isPermissionError({ code: 'EPERM', message: 'fail' })).toBe(true)
    expect(isPermissionError({ status: 1, stderr: 'ps: Operation not permitted', message: 'Command failed' })).toBe(true)
    expect(isPermissionError({ code: 'ESRCH', message: 'No such process' })).toBe(false)
    expect(verifyPidIsDshInstance(process.pid)).toBe(false)
  })

  it('validates @dsh-dev/tab-diag classic-script browser bundle and Host blackbox lifecycle', async () => {
    const clientCode = readFileSync(join(repoRoot, 'tools', 'dev', 'dev-tab-diag', 'client.js'), 'utf8')
    expect(() => { new Script(clientCode) }).not.toThrow()

    interface ClientModuleEntry {
      readonly id: string
      readonly factory: () => { readonly inject: readonly string[]; readonly apply: () => void }
    }
    let registered: ClientModuleEntry | null = null
    Reflect.set(globalThis, '__ModuleLoader__', {
      load(entry: ClientModuleEntry) { registered = entry },
    })
    try {
      runInThisContext(clientCode)
      const loaded = registered as ClientModuleEntry | null
      expect(loaded?.id).toBe('@dsh-dev/tab-diag')
      if (!loaded) throw new Error('expected @dsh-dev/tab-diag registration')
      const mod = loaded.factory()
      expect(mod.inject).toEqual([])
      expect(typeof mod.apply).toBe('function')
    } finally {
      Reflect.deleteProperty(globalThis, '__ModuleLoader__')
    }

    const hostMod = await import('../../tools/dev/dev-tab-diag/index.js') as {
      readonly name: string
      readonly inject: readonly string[]
      readonly apply: (ctx: Record<string, unknown>, cfg: Record<string, unknown>) => void
    }
    expect('default' in hostMod).toBe(false)
    expect(hostMod.name).toBe('dev-tab-diag')
    expect(hostMod.inject).toEqual(['connection'])

    const fakeHome = makeTempDir('diag-home-')
    interface RouteSpec { readonly path: string; readonly fetch: (req: Request) => Promise<Response> }
    const routes = new Map<string, RouteSpec>()
    let registeredExporter: { export(entry: Record<string, unknown>): void } | null = null
    let disposedCount = 0
    let cleanupEffect: (() => void) | undefined
    const ctx: Record<string, unknown> = {
      get baseDir() {
        throw new Error('cannot get property "baseDir" without inject')
      },
      get(key: string) {
        return key === 'baseDir' ? join(fakeHome, 'profiles', 'dev') : undefined
      },
      logger: {
        buffer: [
          { type: 'info', name: 'loader', args: ['early info skipped'], ts: 1796454411700 },
          { type: 'warn', name: 'loader', args: ['early boot warning token=earlysecret99'], ts: 1796454411710 },
        ],
        exporter(exp: { export(entry: Record<string, unknown>): void }) {
          registeredExporter = exp
          return () => { registeredExporter = null }
        },
      },
      connection: {
        fetch: {
          register(spec: RouteSpec) {
            routes.set(spec.path, spec)
            return () => { disposedCount += 1; routes.delete(spec.path) }
          },
        },
      },
      effect(fn: () => (() => void)) {
        cleanupEffect = fn()
      },
    }

    hostMod.apply(ctx, { label: 'test-plugin' })
    expect(routes.has('/api/dev-diag/event')).toBe(true)
    expect(routes.has('/api/dev-diag/snapshot')).toBe(true)
    const activeExporter = registeredExporter as { export(entry: Record<string, unknown>): void } | null
    expect(activeExporter).not.toBeNull()
    if (!activeExporter) throw new Error('expected registeredExporter')

    // Core WARN/ERROR captured; INFO ignored; secrets redacted
    activeExporter.export({ type: 'info', name: 'session', args: ['ignored info'], ts: 1796454411740 })
    activeExporter.export({
      type: 'warn',
      name: 'session-controller',
      args: ['writer held token=supersecret123'],
      ts: 1796454411750,
    })

    const eventRoute = routes.get('/api/dev-diag/event')
    if (!eventRoute) throw new Error('missing eventRoute')
    const postRes = await eventRoute.fetch(new Request('http://127.0.0.1/api/dev-diag/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'ui-alert',
        message: '当前会话已被占用 ?token=secret00',
        sessionId: 'session-demo-1',
        path: '/sessions/session-demo-1?token=abc',
      }),
    }))
    expect(postRes.status).toBe(200)

    const snapRoute = routes.get('/api/dev-diag/snapshot')
    if (!snapRoute) throw new Error('missing snapRoute')
    const snapRes = await snapRoute.fetch(new Request('http://127.0.0.1/api/dev-diag/snapshot'))
    const snap = await snapRes.json() as {
      readonly ok: boolean
      readonly homeDir: string
      readonly hostLogs: Array<{ readonly message: string }>
      readonly clientEvents: Array<{ readonly message: string; readonly path: string }>
    }
    expect(snap.ok).toBe(true)
    expect(snap.homeDir).toBe(fakeHome)
    expect(snap.hostLogs).toHaveLength(2)
    expect(snap.hostLogs[0]?.message).toContain('early boot warning token=<redacted>')
    expect(snap.hostLogs[0]?.message).not.toContain('earlysecret99')
    expect(snap.hostLogs[1]?.message).toContain('token=<redacted>')
    expect(snap.clientEvents).toHaveLength(1)
    expect(snap.clientEvents[0]?.message).toContain('token=<redacted>')
    expect(snap.clientEvents[0]?.path).toContain('token=<redacted>')

    const oversizeRes = await eventRoute.fetch(new Request('http://127.0.0.1/api/dev-diag/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'ui-alert', message: 'x'.repeat(20_000) }),
    }))
    expect(oversizeRes.status).toBe(413)

    const blackboxPath = join(fakeHome, 'logs', 'dev-blackbox.jsonl')
    expect(existsSync(blackboxPath)).toBe(true)
    const lines = readFileSync(blackboxPath, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(3)

    cleanupEffect?.()
    expect(disposedCount).toBe(2)
    expect(registeredExporter).toBeNull()
  })

  it('works generically without cabinet.yaml, detects live session.lock holders & fetches live blackbox', async () => {
    const fakeRepo = makeTempDir('generic-repo-')
    const fakeHome = join(fakeRepo, 'runtime', 'harness-home')
    const sessDir = join(fakeHome, 'sessions', '--generic-ws--', 'session-generic-1')
    const projDir = join(fakeHome, 'storages', 'session_projcache', 'sessions')
    mkdirSync(sessDir, { recursive: true })
    mkdirSync(projDir, { recursive: true })
    writeFileSync(join(sessDir, 'session.lock'), '', 'utf8')
    writeFileSync(join(projDir, 'session-generic-1.json'), JSON.stringify({
      version: 7,
      record: {
        rows: {
          title: { val: 'Generic Plugin Thread' },
          sessionStats: { val: { turns: 1 } },
          titleInput: { val: { first: 'hello generic plugin' } },
        },
      },
    }), 'utf8')

    // Start a tiny local HTTP server simulating a live instance exposing /api/dev-diag/snapshot
    const srv = createServer((req, res) => {
      if (req.url === '/?token=live-tok') {
        res.writeHead(200, { 'set-cookie': 'dsh_auth=ok; Path=/; HttpOnly' })
        res.end('ok')
        return
      }
      if (req.url === '/api/dev-diag/snapshot' && req.headers.cookie?.includes('dsh_auth=ok')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          ok: true,
          pid: process.pid,
          clientEvents: [{ kind: 'ui-alert', ts: '2026-12-05T00:00:00Z', sessionId: 'session-generic-1', message: 'toast seen' }],
          hostLogs: [],
        }))
        return
      }
      res.writeHead(401)
      res.end('unauthorized')
    })
    await new Promise<void>((resolve) => { srv.listen(0, '127.0.0.1', () => { resolve() }) })
    const addr = srv.address() as AddressInfo
    const port = addr.port

    // Spawn an orphan child holding session.lock open
    const child = spawn(process.execPath, [
      '-e',
      `const fs = require('node:fs'); const fd = fs.openSync(${JSON.stringify(join(sessDir, 'session.lock'))}, 'r+'); console.log('LOCKED'); setInterval(() => {}, 10000);`,
    ], { stdio: ['ignore', 'pipe', 'ignore'] })
    await new Promise<void>((resolve, reject) => {
      child.stdout.once('data', () => { resolve() })
      child.once('error', reject)
      setTimeout(() => { reject(new Error('lock holder child timed out')) }, 4000)
    })

    try {
      const regFile = registryPath(fakeRepo, 'dev', fakeHome)
      mkdirSync(join(regFile, '..'), { recursive: true })
      writeFileSync(regFile, JSON.stringify({
        profile: 'dev',
        home: fakeHome,
        repoRoot: fakeRepo,
        pluginName: 'generic-plugin',
        port,
        url: `http://127.0.0.1:${port}/?token=live-tok`,
        pid: 99999999,
        startedAt: Date.now(),
      }), 'utf8')

      const report = await scanRepoDevState({ repoRoot: fakeRepo, home: fakeHome, profile: 'dev', fetchLive: true })
      expect(report.pluginContext).toBeNull()
      expect(report.lockedSessions).toHaveLength(1)
      expect(report.lockedSessions[0]?.sessionId).toBe('session-generic-1')
      expect(report.lockedSessions[0]?.title).toBe('Generic Plugin Thread')
      expect(report.lockedSessions[0]?.lockHolders.some((h: { readonly pid: number }) => h.pid === child.pid)).toBe(true)

      // Live blackbox endpoint works via token -> cookie auth
      expect(report.liveBlackbox).toBeDefined()
      expect(report.liveBlackbox.ok).toBe(false) // dead pid=99999999 skips fetch cleanly
      const directLive = await fetchLiveBlackbox(`http://127.0.0.1:${port}/?token=live-tok`)
      expect(directLive.ok).toBe(true)
      if (!directLive.ok) throw new Error(`expected directLive ok, got ${directLive.reason}`)
      const snapshot = directLive.snapshot as { readonly clientEvents: ReadonlyArray<{ readonly message: string }> }
      expect(snapshot.clientEvents[0]?.message).toBe('toast seen')

      const text = formatLiveProbeText(report)
      expect(text).toContain('session-generic-1')
      expect(text).toContain('Generic Plugin Thread')
      expect(text).not.toContain('live-tok')
    } finally {
      child.kill('SIGKILL')
      await new Promise<void>((resolve) => { srv.close(() => { resolve() }) })
    }
  })

  it('reads redacted DSH 0.2.2 startup-*.log dumps and queries live pluginInventory/list via cookie auth', async () => {
    const fakeHome = makeTempDir('startup-inv-home-')
    const logsDir = join(fakeHome, 'logs')
    mkdirSync(logsDir, { recursive: true })
    writeFileSync(
      join(logsDir, 'startup-2026-12-07T01-00-00.000Z-aaa.log'),
      'WARNING: Raw diagnostics may contain credentials.\n\ndsh: startup failed: missing webServer api_key=topsecret999\n',
      'utf8',
    )
    const startupLogs = readRecentStartupLogs(fakeHome, 3)
    expect(startupLogs).toHaveLength(1)
    expect(startupLogs[0]?.summaryLine).toContain('dsh: startup failed: missing webServer')
    expect(startupLogs[0]?.summaryLine).not.toContain('topsecret999')
    expect(startupLogs[0]?.excerpt).toContain('api_key=<redacted>')

    const srv = createServer((req, res) => {
      if (req.url === '/?token=inv-tok') {
        res.writeHead(200, { 'set-cookie': 'dsh_auth=inv; Path=/; HttpOnly' })
        res.end('ok')
        return
      }
      if (req.url === '/api/pluginInventory/list' && req.method === 'POST' && req.headers.cookie?.includes('dsh_auth=inv')) {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { readonly payload?: { readonly args?: unknown } }
          const args = parsed.payload?.args
          if (args === null || typeof args !== 'object' || Array.isArray(args)) {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ result: { ok: false, error: { message: 'Remote payload must contain exactly one plain-object args field' } } }))
            return
          }
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({
            result: {
              ok: true,
              value: {
                entries: [
                  { entryId: 'cabinet-host', moduleName: 'dsh-smart-assistant', enabled: true, fiberPhase: 'active' },
                  { entryId: 'broken-opt', moduleName: 'opt-pkg', enabled: true, fiberPhase: 'failed', diagnostic: 'boom token=leaked123' },
                ],
                agentPresets: [
                  { id: 'cabinet-general', isDefault: true, rows: [] },
                  { id: 'bad-preset', isDefault: false, broken: 'invalid yaml sk-secret123456', rows: [] },
                ],
              },
            },
          }))
        })
        return
      }
      res.writeHead(404)
      res.end('not found')
    })
    await new Promise<void>((resolve) => { srv.listen(0, '127.0.0.1', () => { resolve() }) })
    const addr = srv.address() as AddressInfo
    const port = addr.port
    try {
      const res = await fetchLivePluginInventory(`http://127.0.0.1:${port}/?token=inv-tok`)
      expect(res.ok).toBe(true)
      if (!res.ok) throw new Error(`expected inventory ok, got ${res.reason}`)
      expect(res.inventory.activeCount).toBe(1)
      expect(res.inventory.totalEntries).toBe(2)
      expect(res.inventory.inactiveEnabled).toEqual([
        { entryId: 'broken-opt', moduleName: 'opt-pkg', fiberPhase: 'failed', diagnostic: 'boom token=<redacted>' },
      ])
      expect(res.inventory.brokenPresets).toEqual([
        { id: 'bad-preset', broken: 'invalid yaml sk-<redacted>' },
      ])
      const formatted = formatLiveProbeText(makeProbeReportFixture(fakeHome, {
        livePluginInventory: res,
        startupLogs,
      }))
      expect(formatted).toContain('Live Plugin Inventory: active=1/2, inactiveEnabled=1, presets=2, brokenPresets=1')
      expect(formatted).toContain('Startup Diagnostic Logs (1 recent under logs/startup-*.log):')
      expect(formatted).not.toContain('leaked123')
      expect(formatted).not.toContain('topsecret999')
    } finally {
      await new Promise<void>((resolve) => { srv.close(() => { resolve() }) })
    }
  })

  it('reconciles native schedules and active matters against Cabinet state in dev-probe-adapter (parity & drift controls)', async () => {
    const {
      enrichLiveProbe,
      evaluateCabinetReconciliation,
      readDiskActiveSchedules,
    } = await import('../../tools/dev/dev-probe-adapter.ts')
    const { fetchAuthedJson } = await import('../../tools/dev/dev-probe-core.ts')

    // 1. Offline schedule.json v1/v2 parsing (active only, paused/completed excluded)
    const fakeHome = makeTempDir('reconcile-home-')
    mkdirSync(join(fakeHome, 'storages'), { recursive: true })
    mkdirSync(join(fakeHome, 'cabinet', 'shared'), { recursive: true })
    mkdirSync(join(fakeHome, 'sessions', '--desk--', 'sess-chief'), { recursive: true })
    mkdirSync(join(fakeHome, 'sessions', '--desk--', 'sess-mtr-1'), { recursive: true })
    writeFileSync(join(fakeHome, 'cabinet', 'cabinet.yaml'), [
      'schemaVersion: 1',
      'revision: 1',
      'deskDir: /tmp/desk',
      'seats:',
      '  - id: chief',
      '    displayName: 私人主理人',
      '    currentSessionId: sess-chief',
    ].join('\n'), 'utf8')
    writeFileSync(join(fakeHome, 'cabinet', 'shared', 'matters.json'), JSON.stringify({
      records: [
        { matterId: 'mtr-1', title: '存活事项', sessionId: 'sess-mtr-1', status: 'active' },
        { matterId: 'mtr-2', title: '已归档事项', sessionId: 'sess-archived', status: 'archived' },
      ],
    }), 'utf8')
    writeFileSync(join(fakeHome, 'storages', 'schedule.json'), JSON.stringify({
      unit: { name: 'schedule', version: 2 },
      tables: {
        tasks: {
          'sch-1': { status: 'active', target: { kind: 'session', sessionId: 'sess-mtr-1' } },
          'sch-2': { status: 'active', target: { kind: 'new' } },
          'sch-paused': { status: 'paused', target: { kind: 'session', sessionId: 'sess-chief' } },
        },
      },
    }), 'utf8')

    const diskScheds = readDiskActiveSchedules(fakeHome)
    expect(diskScheds).toEqual([
      { id: 'sch-1', targetKind: 'session', sessionId: 'sess-mtr-1' },
      { id: 'sch-2', targetKind: 'new' },
    ])

    // 2. Pure evaluator positive + NEGATIVE CONTROLS (schedule drift & orphan matter)
    const clean = evaluateCabinetReconciliation({
      mode: 'live',
      activeMatters: [{ matterId: 'mtr-1', sessionId: 'sess-mtr-1', title: '存活事项' }],
      diskSessionIds: new Set(['sess-chief', 'sess-mtr-1']),
      nativeActiveSchedules: diskScheds,
      cabinetVisibleScheduleIds: new Set(['sch-1', 'sch-2']),
      scopedSessionIds: new Set(['sess-chief', 'sess-mtr-1']),
    })
    expect(clean.drift).toBe(false)
    expect(clean.lines[0]).toContain('delta=0')
    expect(clean.lines[0]).not.toContain('[DRIFT]')

    const drifted = evaluateCabinetReconciliation({
      mode: 'live',
      activeMatters: [
        { matterId: 'mtr-1', sessionId: 'sess-mtr-1', title: '存活事项' },
        { matterId: 'mtr-orphan', sessionId: 'sess-missing', title: '孤儿事项' },
      ],
      diskSessionIds: new Set(['sess-chief', 'sess-mtr-1']),
      nativeActiveSchedules: diskScheds,
      cabinetVisibleScheduleIds: new Set(['sch-1']),
      scopedSessionIds: new Set(['sess-chief', 'sess-mtr-1']),
    })
    expect(drifted.drift).toBe(true)
    expect(drifted.schedules.delta).toBe(1)
    expect(drifted.matters.orphan).toBe(1)
    expect(drifted.lines[0]).toContain('[DRIFT]')

    // 3. Live enrichLiveProbe + formatLiveProbeText integration over real HTTP auth boundary
    const srv = createServer((req, res) => {
      if (req.url === '/?token=rec-tok') {
        res.writeHead(200, { 'set-cookie': 'dsh_auth=rec; Path=/; HttpOnly' })
        res.end('ok')
        return
      }
      if (req.url === '/api/cabinet.state' && req.headers.cookie?.includes('dsh_auth=rec')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          ok: true,
          schedulesBySeat: { chief: [{ id: 'sch-1', title: '提醒1' }] },
          primaryTopicSessionIds: [],
        }))
        return
      }
      if (req.url === '/api/schedule/list' && req.method === 'POST' && req.headers.cookie?.includes('dsh_auth=rec')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          result: {
            ok: true,
            value: {
              items: [
                { id: 'sch-1', target: { kind: 'session', sessionId: 'sess-mtr-1' } },
                { id: 'sch-2', target: { kind: 'new' } },
              ],
            },
          },
        }))
        return
      }
      res.writeHead(404)
      res.end('not found')
    })
    await new Promise<void>((resolve) => { srv.listen(0, '127.0.0.1', () => { resolve() }) })
    const addr = srv.address() as AddressInfo
    const port = addr.port
    try {
      const report = makeProbeReportFixture(fakeHome)
      await enrichLiveProbe(report, {
        liveUrl: `http://127.0.0.1:${port}/?token=rec-tok`,
        fetchLive: true,
        fetchAuthedJson,
      })
      const ctxReport = report.pluginContext as {
        readonly reconciliation?: { readonly drift?: boolean; readonly schedules?: { readonly delta?: number } }
      } | null
      expect(ctxReport?.reconciliation?.drift).toBe(true)
      expect(ctxReport?.reconciliation?.schedules?.delta).toBe(1)
      const text = formatLiveProbeText(report)
      expect(text).toContain('Cabinet Reconciliation (live): schedules(nativeInScope=2, cabinetVisible=1, delta=1)')
      expect(text).toContain('[DRIFT]')
      expect(text).not.toContain('rec-tok')
    } finally {
      await new Promise<void>((resolve) => { srv.close(() => { resolve() }) })
    }
  })

  it('decodes multi-frame Zstandard streams linearly and tolerates torn trailing frames only when lenient=true', () => {
    const f1 = zstdCompressSync(Buffer.from('{"a":1}\n'))
    const f2 = zstdCompressSync(Buffer.from('{"b":2}\n'))
    const combined = Buffer.concat([f1, f2])
    expect(decodeMultiFrameZstd(combined)).toBe('{"a":1}\n{"b":2}\n')
    expect(decodeMultiFrameZstd(combined, { lenient: false })).toBe('{"a":1}\n{"b":2}\n')

    const withTornTail = Buffer.concat([f1, f2.subarray(0, Math.max(4, f2.length - 3))])
    expect(decodeMultiFrameZstd(withTornTail, { lenient: true })).toBe('{"a":1}\n')
    expect(() => decodeMultiFrameZstd(withTornTail, { lenient: false })).toThrow(/decodeMultiFrameZstd/)

    expect(decodeMultiFrameZstd(Buffer.alloc(0))).toBe('')
    expect(decodeMultiFrameZstd(Buffer.from([0x00, 0x01, 0x02, 0x03]))).toBe('')
  })

  it('dev-tab-diag client captures console.error/warn and WebSocket remote.mux errors and restores cleanly on dispose', () => {
    const clientSource = readFileSync(join(repoRoot, 'tools/dev/dev-tab-diag/client.js'), 'utf8')
    const baseConsoleErrors: string[] = []
    const baseConsoleWarns: string[] = []
    const origError = (...args: unknown[]) => baseConsoleErrors.push(args.map(String).join(' '))
    const origWarn = (...args: unknown[]) => baseConsoleWarns.push(args.map(String).join(' '))
    const consoleMock = { error: origError, warn: origWarn, log: () => {} }
    const origFetch = async () => ({ status: 200, ok: true })
    const wsInstances: FakeWebSocket[] = []
    class FakeWebSocket {
      static CONNECTING = 0
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      url: string
      _listeners = new Map<string, Array<(ev: unknown) => void>>()
      constructor(url: string) {
        this.url = url
        wsInstances.push(this)
      }
      addEventListener(type: string, fn: (ev: unknown) => void) {
        const list = this._listeners.get(type) ?? []
        list.push(fn)
        this._listeners.set(type, list)
      }
      emit(type: string, ev: unknown) {
        for (const fn of this._listeners.get(type) ?? []) fn(ev)
      }
    }
    const listeners = new Map<string, unknown>()
    const windowMock = {
      fetch: origFetch,
      WebSocket: FakeWebSocket,
      location: { pathname: '/' },
      addEventListener(type: string, fn: unknown) { listeners.set(type, fn) },
      removeEventListener(type: string, fn: unknown) { if (listeners.get(type) === fn) listeners.delete(type) },
    }
    interface DiagClientEntry {
      readonly id: string
      readonly factory: () => { readonly apply: (ctx: { effect(fn: () => (() => void)): void }) => void }
    }
    let registeredEntry: DiagClientEntry | undefined
    const sandbox: {
      window: typeof windowMock
      location: typeof windowMock.location
      document: { title: string; baseURI: string }
      console: typeof consoleMock
      Date: DateConstructor
      URL: typeof URL
      String: StringConstructor
      JSON: JSON
      globalThis: unknown
      __ModuleLoader__: { load(entry: DiagClientEntry): void }
      __DSH_DEV_DIAG__?: { events(): Array<{ kind: string; message: string }> }
    } = {
      window: windowMock,
      location: windowMock.location,
      document: { title: 'Dev Tab', baseURI: 'http://127.0.0.1:4100/' },
      console: consoleMock,
      Date,
      URL,
      String,
      JSON,
      globalThis: null,
      __ModuleLoader__: {
        load(entry: DiagClientEntry) { registeredEntry = entry },
      },
    }
    sandbox.globalThis = sandbox
    runInNewContext(clientSource, sandbox)
    const entry = registeredEntry
    expect(entry?.id).toBe('@dsh-dev/tab-diag')
    if (!entry) throw new Error('expected @dsh-dev/tab-diag entry')
    const registeredPlugin = entry.factory()
    expect(typeof registeredPlugin?.apply).toBe('function')

    let disposeEffect: (() => void) | undefined
    registeredPlugin.apply({
      effect(fn: () => (() => void)) { disposeEffect = fn() },
    })

    consoleMock.error('secret-err token=abc123')
    consoleMock.warn('slow warn')
    const sock = new windowMock.WebSocket('ws://127.0.0.1:4100/api/remote.mux?token=abc')
    sock.emit('message', { data: JSON.stringify({ error: { message: 'Method boom' } }) })
    sock.emit('close', { code: 1006, reason: 'network drop' })
    sock.emit('error', {})

    const events = sandbox.__DSH_DEV_DIAG__?.events() ?? []
    expect(baseConsoleErrors).toHaveLength(1)
    expect(baseConsoleWarns).toHaveLength(1)
    expect(events.some(e => e.kind === 'console-error' && e.message.includes('token=<redacted>'))).toBe(true)
    expect(events.some(e => e.kind === 'console-warn' && e.message.includes('slow warn'))).toBe(true)
    expect(events.some(e => e.kind === 'rpc-error' && e.message.includes('Method boom'))).toBe(true)
    expect(events.some(e => e.kind === 'ws-close' && e.message.includes('code=1006'))).toBe(true)
    expect(events.some(e => e.kind === 'ws-error')).toBe(true)

    // Clean dispose restores original console, fetch, and WebSocket globals
    disposeEffect?.()
    expect(consoleMock.error).toBe(origError)
    expect(consoleMock.warn).toBe(origWarn)
    expect(windowMock.WebSocket).toBe(FakeWebSocket)
    expect(windowMock.fetch).toBe(origFetch)
  })

  it('fetchLiveInspectorTree handles 404 gracefully and reads DSHInspector.getCordisTree when mounted', async () => {
    const srv404 = createServer((req, res) => {
      if (req.url?.startsWith('/?token=')) {
        res.writeHead(303, { 'set-cookie': 'dsh_session=insp404; Path=/', location: '/' }).end()
        return
      }
      res.writeHead(404).end('not found')
    })
    await new Promise<void>((resolve) => { srv404.listen(0, '127.0.0.1', () => { resolve() }) })
    try {
      const port404 = (srv404.address() as AddressInfo).port
      const res404 = await fetchLiveInspectorTree(`http://127.0.0.1:${port404}/?token=t1`, 1200)
      expect(res404.ok).toBe(false)
      expect(res404.mounted).toBe(false)
      if (res404.ok) throw new Error('expected 404 inspector result to fail')
      expect(res404.status).toBe(404)
    } finally {
      srv404.closeAllConnections?.()
      await new Promise<void>((resolve) => { srv404.close(() => { resolve() }) })
    }

    const srvWs = createServer((req, res) => {
      if (req.url?.startsWith('/?token=')) {
        res.writeHead(303, { 'set-cookie': 'dsh_session=inspws; Path=/', location: '/' }).end()
        return
      }
      res.writeHead(404).end()
    })
    const upgradedSockets = new Set<Duplex>()
    srvWs.on('upgrade', (req, socket) => {
      upgradedSockets.add(socket)
      socket.once('close', () => upgradedSockets.delete(socket))
      if (req.url !== '/inspector/devtools/cdp' || req.headers.cookie !== 'dsh_session=inspws') {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        return
      }
      const key = req.headers['sec-websocket-key'] ?? ''
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
        + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      )
      socket.once('data', () => {
        const payload = Buffer.from(JSON.stringify({
          id: 1,
          result: { tree: { host: { tree: { children: [{}, {}] } }, clients: [{ source: { sourceId: 'main' } }] } },
        }), 'utf8')
        const header = payload.length < 126
          ? Buffer.from([0x81, payload.length])
          : Buffer.from([0x81, 126, (payload.length >> 8) & 0xff, payload.length & 0xff])
        socket.write(Buffer.concat([header, payload]))
        socket.end()
      })
    })
    await new Promise<void>((resolve) => { srvWs.listen(0, '127.0.0.1', () => { resolve() }) })
    try {
      const portWs = (srvWs.address() as AddressInfo).port
      const okTree = await fetchLiveInspectorTree(`http://127.0.0.1:${portWs}/?token=t2`, 1500)
      expect(okTree.ok).toBe(true)
      expect(okTree.mounted).toBe(true)
      if (!okTree.ok) throw new Error(`expected okTree ok, got ${okTree.reason}`)
      const tree = okTree.tree as { readonly clients?: readonly unknown[] }
      expect(tree.clients).toHaveLength(1)

      const fakeHome = makeTempDir('inspector-text')
      const text = formatLiveProbeText(makeProbeReportFixture(fakeHome, {
        liveInspectorTree: okTree,
      }))
      expect(text).toContain('Live Inspector Cordis Tree: mounted=true hostChildren=2 clients=1')
    } finally {
      for (const sock of upgradedSockets) sock.destroy()
      srvWs.closeAllConnections?.()
      await new Promise<void>((resolve) => { srvWs.close(() => { resolve() }) })
    }
  })

  it('validates debug.overlay.yml package resolution + start.sh --debug flag + expanded ARTIFACT_ROOTS invalidation', () => {
    const startSh = readFileSync(join(repoRoot, 'tools/dev/start.sh'), 'utf8')
    expect(startSh).toContain('--debug')
    expect(startSh).toContain('debug.overlay.yml')

    const overlayRaw = readFileSync(join(repoRoot, 'tools/dev/overlays/debug.overlay.yml'), 'utf8')
    const parsed = yaml.parse(overlayRaw) as Array<{ readonly insert?: Array<{ readonly name?: unknown }> }>
    expect(Array.isArray(parsed)).toBe(true)
    const pkgNames: string[] = []
    for (const row of parsed) {
      if (row && Array.isArray(row.insert)) {
        for (const item of row.insert) {
          if (typeof item?.name === 'string') pkgNames.push(item.name)
        }
      }
    }
    expect(pkgNames).toContain('@deepseek-ai/dsh-experimental-inspector')
    expect(pkgNames).toContain('@deepseek-ai/dsh-experimental-client-ui-stats')
    for (const pkg of pkgNames) {
      const vendorPkgJson = join(
        repoRoot,
        'vendor/dsh/packages/experimental',
        pkg.replace(/^@deepseek-ai\/dsh-experimental-/u, ''),
        'package.json',
      )
      const nodeModulesPkgJson = join(repoRoot, 'node_modules', pkg, 'package.json')
      const resolvedJson = existsSync(nodeModulesPkgJson) ? nodeModulesPkgJson : vendorPkgJson
      expect(existsSync(resolvedJson), `missing ${pkg}`).toBe(true)
      const pkgMeta = JSON.parse(readFileSync(resolvedJson, 'utf8')) as { readonly name: string }
      expect(pkgMeta.name).toBe(pkg)
    }

    const fakeRepo = makeTempDir('instance-roots')
    const fakeHome = join(fakeRepo, 'home')
    mkdirSync(join(fakeRepo, 'packages/dsh-smart-assistant/lib'), { recursive: true })
    mkdirSync(join(fakeRepo, 'packages/dsh-smart-assistant/patches'), { recursive: true })
    mkdirSync(join(fakeRepo, 'packages/dsh-smart-assistant/packs/executive-cabinet'), { recursive: true })
    mkdirSync(join(fakeRepo, 'tools/dev/dev-tab-diag'), { recursive: true })
    mkdirSync(join(fakeRepo, 'vendor'), { recursive: true })
    mkdirSync(fakeHome, { recursive: true })
    writeFileSync(join(fakeRepo, 'vendor/UPSTREAM.md'), 'pin\n', 'utf8')
    writeFileSync(join(fakeRepo, 'packages/dsh-smart-assistant/lib/index.js'), '// built\n', 'utf8')
    writeFileSync(join(fakeRepo, 'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml'), '[]\n', 'utf8')
    writeFileSync(join(fakeRepo, 'packages/dsh-smart-assistant/patches/executive-shell.patch.yml'), '[]\n', 'utf8')
    writeFileSync(join(fakeRepo, 'packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml'), 'id: exec\n', 'utf8')
    writeFileSync(join(fakeRepo, 'tools/dev/dev-tab-diag/client.js'), '// diag\n', 'utf8')

    const baseTime = new Date(Date.now() - 60_000)
    for (const rel of [
      'vendor/UPSTREAM.md',
      'packages/dsh-smart-assistant/lib/index.js',
      'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml',
      'packages/dsh-smart-assistant/patches/executive-shell.patch.yml',
      'packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml',
      'tools/dev/dev-tab-diag/client.js',
    ]) {
      utimesSync(join(fakeRepo, rel), baseTime, baseTime)
    }
    const entry = {
      profile: 'dev',
      home: fakeHome,
      url: 'http://127.0.0.1:43123/?token=ok',
      pid: process.pid,
      startedAt: Date.now() - 10_000,
    }

    for (const mutatedRel of [
      'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml',
      'packages/dsh-smart-assistant/patches/executive-shell.patch.yml',
      'packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml',
      'tools/dev/dev-tab-diag/client.js',
    ]) {
      const target = join(fakeRepo, mutatedRel)
      const now = new Date()
      utimesSync(target, now, now)
      const res = instanceReusable({ repoRoot: fakeRepo, profile: 'dev', home: fakeHome, entry })
      expect(res.reusable, `expected ${mutatedRel} edit to invalidate reuse`).toBe(false)
      utimesSync(target, baseTime, baseTime)
    }
  })
})
