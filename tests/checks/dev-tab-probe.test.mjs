import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  fetchLiveBlackbox,
  formatLiveProbeText,
  isPermissionError,
  parseLsofFieldNames,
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
    expect(snap.hostLogs).toHaveLength(1)
    expect(snap.hostLogs[0].message).toContain('token=<redacted>')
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
    expect(lines).toHaveLength(2)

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
})
