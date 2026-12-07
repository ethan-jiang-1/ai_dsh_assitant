import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  fetchLiveBlackbox,
  fetchLivePluginInventory,
  formatLiveProbeText,
  isPermissionError,
  parseLsofFieldNames,
  readRecentStartupLogs,
  redactDiagText,
  scanRepoDevState,
  verifyPidIsDshInstance,
} from '../../tools/dev/dev-probe-core.mjs'
import { registryPath } from '../../tools/dev/instance.mjs'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const tempDirs = []

function makeTempDir(prefix) {
  const dir = mkTmpDir('vitest/dev-tab-probe', prefix)
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    rmSync(dir, { recursive: true, force: true })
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
    expect(() => new Function(clientCode)).not.toThrow()

    let registered = null
    globalThis.__ModuleLoader__ = {
      load(entry) { registered = entry },
    }
    try {
      new Function(clientCode)()
      expect(registered?.id).toBe('@dsh-dev/tab-diag')
      const mod = registered.factory()
      expect(mod.inject).toEqual([])
      expect(typeof mod.apply).toBe('function')
    } finally {
      delete globalThis.__ModuleLoader__
    }

    const hostMod = await import('../../tools/dev/dev-tab-diag/index.js')
    expect('default' in hostMod).toBe(false)
    expect(hostMod.name).toBe('dev-tab-diag')
    expect(hostMod.inject).toEqual(['connection'])

    const fakeHome = makeTempDir('diag-home-')
    const routes = new Map()
    let registeredExporter = null
    let disposedCount = 0
    const ctx = {
      get baseDir() {
        throw new Error('cannot get property "baseDir" without inject')
      },
      get(key) {
        return key === 'baseDir' ? join(fakeHome, 'profiles', 'dev') : undefined
      },
      logger: {
        buffer: [
          { type: 'info', name: 'loader', args: ['early info skipped'], ts: 1796454411700 },
          { type: 'warn', name: 'loader', args: ['early boot warning token=earlysecret99'], ts: 1796454411710 },
        ],
        exporter(exp) {
          registeredExporter = exp
          return () => { registeredExporter = null }
        },
      },
      connection: {
        fetch: {
          register(spec) {
            routes.set(spec.path, spec)
            return () => { disposedCount += 1; routes.delete(spec.path) }
          },
        },
      },
      effect(fn) {
        const cleanup = fn()
        this._cleanup = cleanup
      },
    }

    hostMod.apply(ctx, { label: 'test-plugin' })
    expect(routes.has('/api/dev-diag/event')).toBe(true)
    expect(routes.has('/api/dev-diag/snapshot')).toBe(true)
    expect(registeredExporter).not.toBeNull()

    // Core WARN/ERROR captured; INFO ignored; secrets redacted
    registeredExporter.export({ type: 'info', name: 'session', args: ['ignored info'], ts: 1796454411740 })
    registeredExporter.export({
      type: 'warn',
      name: 'session-controller',
      args: ['writer held token=supersecret123'],
      ts: 1796454411750,
    })

    const eventRoute = routes.get('/api/dev-diag/event')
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
    const snapRes = await snapRoute.fetch(new Request('http://127.0.0.1/api/dev-diag/snapshot'))
    const snap = await snapRes.json()
    expect(snap.ok).toBe(true)
    expect(snap.homeDir).toBe(fakeHome)
    expect(snap.hostLogs).toHaveLength(2)
    expect(snap.hostLogs[0].message).toContain('early boot warning token=<redacted>')
    expect(snap.hostLogs[0].message).not.toContain('earlysecret99')
    expect(snap.hostLogs[1].message).toContain('token=<redacted>')
    expect(snap.clientEvents).toHaveLength(1)
    expect(snap.clientEvents[0].message).toContain('token=<redacted>')
    expect(snap.clientEvents[0].path).toContain('token=<redacted>')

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

    ctx._cleanup()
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
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
    const addr = srv.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0

    // Spawn an orphan child holding session.lock open
    const child = spawn(process.execPath, [
      '-e',
      `const fs = require('node:fs'); const fd = fs.openSync(${JSON.stringify(join(sessDir, 'session.lock'))}, 'r+'); console.log('LOCKED'); setInterval(() => {}, 10000);`,
    ], { stdio: ['ignore', 'pipe', 'ignore'] })
    await new Promise((resolve, reject) => {
      child.stdout.once('data', () => resolve())
      child.once('error', reject)
      setTimeout(() => reject(new Error('lock holder child timed out')), 4000)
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
      expect(report.lockedSessions[0].sessionId).toBe('session-generic-1')
      expect(report.lockedSessions[0].title).toBe('Generic Plugin Thread')
      expect(report.lockedSessions[0].lockHolders.some(h => h.pid === child.pid)).toBe(true)

      // Live blackbox endpoint works via token -> cookie auth
      expect(report.liveBlackbox).toBeDefined()
      expect(report.liveBlackbox.ok).toBe(false) // dead pid=99999999 skips fetch cleanly
      const directLive = await fetchLiveBlackbox(`http://127.0.0.1:${port}/?token=live-tok`)
      expect(directLive.ok).toBe(true)
      expect(directLive.snapshot.clientEvents[0].message).toBe('toast seen')

      const text = formatLiveProbeText(report)
      expect(text).toContain('session-generic-1')
      expect(text).toContain('Generic Plugin Thread')
      expect(text).not.toContain('live-tok')
    } finally {
      child.kill('SIGKILL')
      await new Promise(resolve => srv.close(resolve))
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
    expect(startupLogs[0].summaryLine).toContain('dsh: startup failed: missing webServer')
    expect(startupLogs[0].summaryLine).not.toContain('topsecret999')
    expect(startupLogs[0].excerpt).toContain('api_key=<redacted>')

    const srv = createServer((req, res) => {
      if (req.url === '/?token=inv-tok') {
        res.writeHead(200, { 'set-cookie': 'dsh_auth=inv; Path=/; HttpOnly' })
        res.end('ok')
        return
      }
      if (req.url === '/api/pluginInventory/list' && req.method === 'POST' && req.headers.cookie?.includes('dsh_auth=inv')) {
        const chunks = []
        req.on('data', c => chunks.push(c))
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          const args = parsed?.payload?.args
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
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
    const addr = srv.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    try {
      const res = await fetchLivePluginInventory(`http://127.0.0.1:${port}/?token=inv-tok`)
      expect(res.ok).toBe(true)
      expect(res.inventory.activeCount).toBe(1)
      expect(res.inventory.totalEntries).toBe(2)
      expect(res.inventory.inactiveEnabled).toEqual([
        { entryId: 'broken-opt', moduleName: 'opt-pkg', fiberPhase: 'failed', diagnostic: 'boom token=<redacted>' },
      ])
      expect(res.inventory.brokenPresets).toEqual([
        { id: 'bad-preset', broken: 'invalid yaml sk-<redacted>' },
      ])
      const formatted = formatLiveProbeText({
        profile: 'dev',
        home: fakeHome,
        ledger: null,
        orphanDshHolders: [],
        liveHolders: [],
        lockedSessions: [],
        recentSessions: [],
        liveBlackbox: { ok: false, reason: 'none' },
        livePluginInventory: res,
        blackboxLogTail: [],
        startupLogs,
        serverLogTail: [],
        staleTestLedgers: 0,
      })
      expect(formatted).toContain('Live Plugin Inventory: active=1/2, inactiveEnabled=1, presets=2, brokenPresets=1')
      expect(formatted).toContain('Startup Diagnostic Logs (1 recent under logs/startup-*.log):')
      expect(formatted).not.toContain('leaked123')
      expect(formatted).not.toContain('topsecret999')
    } finally {
      await new Promise(resolve => srv.close(resolve))
    }
  })

  it('reconciles native schedules and active matters against Cabinet state in dev-probe-adapter (parity & drift controls)', async () => {
    const {
      enrichLiveProbe,
      evaluateCabinetReconciliation,
      readDiskActiveSchedules,
    } = await import('../../tools/dev/dev-probe-adapter.mjs')
    const { fetchAuthedJson } = await import('../../tools/dev/dev-probe-core.mjs')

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
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
    const addr = srv.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    try {
      const report = {
        profile: 'dev',
        home: fakeHome,
        ledger: null,
        orphanDshHolders: [],
        liveHolders: [],
        lockedSessions: [],
        recentSessions: [],
        liveBlackbox: { ok: false, reason: 'none' },
        livePluginInventory: { ok: false, reason: 'none' },
        blackboxLogTail: [],
        startupLogs: [],
        serverLogTail: [],
        staleTestLedgers: 0,
        pluginContext: null,
      }
      await enrichLiveProbe(report, {
        liveUrl: `http://127.0.0.1:${port}/?token=rec-tok`,
        fetchLive: true,
        fetchAuthedJson,
      })
      expect(report.pluginContext?.reconciliation?.drift).toBe(true)
      expect(report.pluginContext?.reconciliation?.schedules?.delta).toBe(1)
      const text = formatLiveProbeText(report)
      expect(text).toContain('Cabinet Reconciliation (live): schedules(nativeInScope=2, cabinetVisible=1, delta=1)')
      expect(text).toContain('[DRIFT]')
      expect(text).not.toContain('rec-tok')
    } finally {
      await new Promise(resolve => srv.close(resolve))
    }
  })
})
