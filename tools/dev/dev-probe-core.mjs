#!/usr/bin/env node
/**
 * Generic, zero-business-coupling live dev-tab incident & lock-contention probe core
 * for DSH plugin repositories.
 *
 * Designed to be copy-paste portable across DSH plugin repos:
 * - Zero dependency on any plugin's business schema (`cabinet.yaml`, etc.).
 * - Optional per-repo semantic enrichment via `<repoRoot>/tools/dev/dev-probe-adapter.mjs`.
 * - Sandbox-safe process & lock inspection: never relies solely on `/bin/ps` (which fails
 *   with EPERM in restricted agent sandboxes); falls back cleanly to `lsof` scoped to the
 *   repo's isolated `dshHome` + loopback listening ports.
 * - Strictly obeys Dual-Home Isolation (Gate 9): defaults to `<repoRoot>/runtime/harness-home`
 *   (or explicit `ASSISTANT_DSH_HOME` / `--home`), never falls back to `~/.dsh`.
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeMultiFrameZstd } from './lib/zstd-frames.mjs'

const TOKEN_QUERY_RE = /((?:[?&]|\b)token=)[^\s&"'<>]+/gi
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi
const SK_RE = /\bsk-[A-Za-z0-9_-]{8,}\b/g
const API_KEY_RE = /((?:api[_-]?key|secret|password)\s*[=:]\s*)[^\s&"',;]+/gi

const DSH_COMMAND_RE = /(?:^|[/\s])(?:dsh(?:\.mjs)?|bin\.[jt]s)(?:\s|$)|\bdsh\s+web\b/u

/** Redact tokens, Bearer headers, API keys and inline secrets before printing. */
export function redactDiagText(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(TOKEN_QUERY_RE, '$1<redacted>')
    .replace(BEARER_RE, '$1<redacted>')
    .replace(SK_RE, 'sk-<redacted>')
    .replace(API_KEY_RE, '$1<redacted>')
}

/** Whether a child_process failure indicates sandbox/OS permission denial rather than missing target. */
export function isPermissionError(error) {
  if (!error || typeof error !== 'object') return false
  const code = /** @type {{ code?: unknown }} */ (error).code
  if (code === 'EPERM' || code === 'EACCES') return true
  const status = /** @type {{ status?: unknown }} */ (error).status
  const stderr = String(/** @type {{ stderr?: unknown }} */ (error).stderr ?? '')
  const msg = String(/** @type {{ message?: unknown }} */ (error).message ?? '')
  const combined = `${stderr}\n${msg}`
  if (/Operation not permitted|Permission denied|EPERM/i.test(combined)) return true
  // macOS sandbox sometimes exits 1 from /bin/ps with empty stderr when blocked by Seatbelt
  return status === 1 && /\/bin\/ps|\bps\b/.test(msg) && combined.includes('Operation not permitted')
}

function runCmdSafe(bin, args) {
  try {
    return {
      ok: true,
      stdout: execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
      eperm: false,
    }
  } catch (error) {
    return {
      ok: false,
      stdout: String(/** @type {{ stdout?: unknown }} */ (error)?.stdout ?? ''),
      eperm: isPermissionError(error),
    }
  }
}

/**
 * Parse `lsof -Fn` output into a Map<pid, Set<string>> of open file/socket names.
 * @param {string} raw
 * @returns {Map<number, Set<string>>}
 */
export function parseLsofFieldNames(raw) {
  /** @type {Map<number, Set<string>>} */
  const byPid = new Map()
  let currentPid = -1
  for (const line of raw.split(/\r?\n/u)) {
    if (line.startsWith('p')) {
      const pid = Number.parseInt(line.slice(1), 10)
      currentPid = Number.isInteger(pid) && pid > 0 ? pid : -1
      if (currentPid > 0 && !byPid.has(currentPid)) byPid.set(currentPid, new Set())
    } else if (line.startsWith('n') && currentPid > 0) {
      byPid.get(currentPid)?.add(line.slice(1))
    }
  }
  return byPid
}

/**
 * Parse `lsof -iTCP -sTCP:LISTEN -P -n -Fn` into Map<pid, number[]> of listening TCP ports.
 * @param {string} raw
 * @returns {Map<number, number[]>}
 */
export function parseListeningPortsByPid(raw) {
  /** @type {Map<number, number[]>} */
  const portsByPid = new Map()
  for (const [pid, names] of parseLsofFieldNames(raw)) {
    /** @type {Set<number>} */
    const ports = new Set()
    for (const name of names) {
      const match = /:(\d+)$/u.exec(name)
      if (match) {
        const port = Number.parseInt(match[1], 10)
        if (Number.isInteger(port) && port > 0) ports.add(port)
      }
    }
    if (ports.size > 0) portsByPid.set(pid, [...ports].sort((a, b) => a - b))
  }
  return portsByPid
}

function queryListeningPorts() {
  const res = runCmdSafe('lsof', ['-iTCP', '-sTCP:LISTEN', '-P', '-n', '-Fn'])
  if (!res.ok) return new Map()
  return parseListeningPortsByPid(res.stdout)
}

/**
 * Verify that `pid` is a live DSH CLI/Web process rather than an unrelated recycled PID (BUG-266).
 * Falls back cleanly to `lsof` handle/port verification when `/bin/ps` is blocked by an agent sandbox.
 *
 * @param {unknown} pid
 * @param {{ home?: string, url?: string, repoRoot?: string }} [context]
 * @returns {boolean}
 */
export function verifyPidIsDshInstance(pid, context = {}) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false
  /** @type {number} */
  const numericPid = pid
  try {
    process.kill(numericPid, 0)
  } catch (error) {
    if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'EPERM')) {
      return false
    }
  }

  const psRes = runCmdSafe('ps', ['-p', String(numericPid), '-o', 'command='])
  if (psRes.ok) {
    return DSH_COMMAND_RE.test(psRes.stdout)
  }
  if (!psRes.eperm) {
    return false
  }

  // Sandbox fallback: `/bin/ps` is denied (EPERM). Verify via `lsof` open handles/listening port.
  const fdRes = runCmdSafe('lsof', ['-p', String(numericPid), '-Fn'])
  if (!fdRes.ok) return false
  const openNames = [...(parseLsofFieldNames(fdRes.stdout).get(numericPid) ?? [])]
  if (openNames.length === 0) return false

  let expectedPort
  if (typeof context.url === 'string' && context.url !== '') {
    try {
      const parsed = new URL(context.url)
      const p = Number.parseInt(parsed.port, 10)
      if (Number.isInteger(p) && p > 0) expectedPort = p
    } catch { /* ignore malformed url */ }
  }

  const listenRes = runCmdSafe('lsof', ['-p', String(numericPid), '-a', '-iTCP', '-sTCP:LISTEN', '-P', '-n', '-Fn'])
  const listeningPorts = listenRes.ok ? (parseListeningPortsByPid(listenRes.stdout).get(numericPid) ?? []) : []

  if (expectedPort !== undefined) {
    if (!listeningPorts.includes(expectedPort)) return false
  }

  if (typeof context.home === 'string' && context.home !== '') {
    const absHome = resolve(context.home)
    const touchesHome = openNames.some(n => {
      if (!n.startsWith('/')) return false
      const resolved = resolve(n)
      return resolved === absHome || resolved.startsWith(`${absHome}/`)
    })
    if (touchesHome) return true
  }

  // Bare --verify-pid (no home/url): require DSH native addon or CLI path AND an active TCP listener
  // so an arbitrary Node test runner (`process.pid`) still returns false (BUG-266).
  const hasDshArtifact = openNames.some(n =>
    n.includes('/vendor/dsh/') || n.includes('/dsh-native-') || /\/dsh(?:\.mjs)?$/u.test(n),
  )
  return hasDshArtifact && listeningPorts.length > 0
}

/**
 * Discover all live processes holding open handles or `session.lock` under `home`.
 * Strictly scoped to `home` (`lsof +D <home>`).
 *
 * @param {string} home
 * @returns {Array<{
 *   pid: number,
 *   ports: number[],
 *   isDsh: boolean,
 *   openFiles: string[],
 *   lockedSessions: Array<{ sessionId: string, lockPath: string }>
 * }>}
 */
export function findLiveHomeHolders(home) {
  const absHome = resolve(home)
  if (!existsSync(absHome)) return []
  const res = runCmdSafe('lsof', ['-Fn', '+D', absHome])
  if (!res.ok && res.stdout === '') return []
  const filesByPid = parseLsofFieldNames(res.stdout)
  if (filesByPid.size === 0) return []
  const portsByPid = queryListeningPorts()
  /** @type {Array<{ pid: number, ports: number[], isDsh: boolean, openFiles: string[], lockedSessions: Array<{ sessionId: string, lockPath: string }> }>} */
  const holders = []
  for (const [pid, nameSet] of filesByPid) {
    const openFiles = [...nameSet].map(n => {
      if (!n.startsWith('/')) return n
      const abs = resolve(n)
      return abs.startsWith(`${absHome}/`) ? relative(absHome, abs) : n
    }).sort()
    const lockedSessions = []
    for (const rel of openFiles) {
      const match = /^sessions\/[^/]+\/([^/]+)\/session\.lock$/u.exec(rel)
      if (match) {
        lockedSessions.push({ sessionId: match[1], lockPath: rel })
      }
    }
    const ports = portsByPid.get(pid) ?? []
    const isDsh = verifyPidIsDshInstance(pid, { home: absHome })
    holders.push({ pid, ports, isDsh, openFiles, lockedSessions })
  }
  return holders.sort((a, b) => a.pid - b.pid)
}

function readAllStateLedgers(repoRoot) {
  const startDir = join(repoRoot, 'runtime', 'state', 'start')
  if (!existsSync(startDir)) return []
  const out = []
  for (const name of readdirSync(startDir).sort()) {
    if (!name.startsWith('instance-') || !name.endsWith('.json')) continue
    const file = join(startDir, name)
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        out.push({ file: relative(repoRoot, file), ...parsed })
      }
    } catch { /* ignore corrupt json */ }
  }
  return out
}

function readSessionSummary(sessionDirPath, projCacheDir) {
  const sessionId = basename(sessionDirPath)
  const lockPath = join(sessionDirPath, 'session.lock')
  const zstdPath = join(sessionDirPath, 'session.v4.jsonl.zstd')
  const jsonlPath = join(sessionDirPath, 'session.v4.jsonl')
  let mtimeMs = 0
  let lockMtimeMs = 0
  let logBytes = 0
  try { mtimeMs = statSync(sessionDirPath).mtimeMs } catch {}
  try { lockMtimeMs = statSync(lockPath).mtimeMs; mtimeMs = Math.max(mtimeMs, lockMtimeMs) } catch {}
  try { const st = statSync(zstdPath); logBytes = st.size; mtimeMs = Math.max(mtimeMs, st.mtimeMs) } catch {}
  try { const st = statSync(jsonlPath); if (logBytes === 0) logBytes = st.size; mtimeMs = Math.max(mtimeMs, st.mtimeMs) } catch {}

  let title = null
  let turns = 0
  let lastHumanText = null
  let lastErrorText = null

  const projFile = join(projCacheDir, `${sessionId}.json`)
  if (existsSync(projFile)) {
    try {
      const proj = JSON.parse(readFileSync(projFile, 'utf8'))
      const rows = proj?.record?.rows
      if (typeof rows?.title?.val === 'string') title = rows.title.val
      if (typeof rows?.sessionStats?.val?.turns === 'number') turns = rows.sessionStats.val.turns
      const firstInput = rows?.titleInput?.val?.first
      if (typeof firstInput === 'string' && firstInput.trim() !== '') {
        lastHumanText = firstInput.trim().slice(0, 120)
      }
    } catch { /* ignore */ }
  }

  // Fallback / enrich last user input from zstd/jsonl if recently active
  let rawText = ''
  if (existsSync(zstdPath) && logBytes > 0 && logBytes <= 2 * 1024 * 1024) {
    try { rawText = decodeMultiFrameZstd(readFileSync(zstdPath), { lenient: true }) } catch {}
  } else if (existsSync(jsonlPath) && logBytes > 0 && logBytes <= 2 * 1024 * 1024) {
    try { rawText = readFileSync(jsonlPath, 'utf8') } catch {}
  }
  if (rawText !== '') {
    let seenTurns = 0
    for (const line of rawText.split(/\r?\n/u)) {
      if (!line.trim()) continue
      try {
        const ev = JSON.parse(line)
        if (ev.type === 'session/title' && typeof ev.data?.title === 'string') title = ev.data.title
        if (ev.type === 'turn/start') seenTurns += 1
        if (ev.type === 'user/message' || ev.type === 'agent/inbox/spliced') {
          const inserted = Array.isArray(ev.data?.inserted)
            ? ev.data.inserted
            : (ev.data?.message ? [ev.data.message] : (ev.data ? [ev.data] : []))
          for (const item of inserted) {
            const parts = Array.isArray(item?.content) ? item.content : []
            const txt = parts.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text).join(' ').trim()
            if (txt && item?.source?.kind === 'user') lastHumanText = redactDiagText(txt).slice(0, 140)
          }
        }
        if (ev.type === 'turn/end' && typeof ev.data?.reason?.kind === 'string' && ev.data.reason.kind !== 'completed') {
          lastErrorText = ev.data.reason.kind
        }
      } catch { /* ignore partial line */ }
    }
    turns = Math.max(turns, seenTurns)
  }

  return {
    sessionId,
    title,
    turns,
    logBytes,
    mtimeMs,
    lockMtimeMs,
    lastHumanText,
    lastErrorText,
  }
}

function readJsonlTail(filePath, limit = 20) {
  if (!existsSync(filePath)) return []
  try {
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/u).filter(Boolean)
    const out = []
    for (const line of lines.slice(-Math.max(1, limit))) {
      try {
        out.push(JSON.parse(line))
      } catch {
        out.push({ raw: redactDiagText(line).slice(0, 300) })
      }
    }
    return out
  } catch {
    return []
  }
}

function readTextTail(filePath, limit = 20) {
  if (!existsSync(filePath)) return []
  try {
    return readFileSync(filePath, 'utf8')
      .split(/\r?\n/u)
      .filter(Boolean)
      .slice(-Math.max(1, limit))
      .map(l => redactDiagText(l))
  } catch {
    return []
  }
}

/**
 * Read newest DSH 0.2.2 native startup diagnostic files (`<DSH_HOME>/logs/startup-*.log`)
 * written by `apps/cli/src/startup-diagnostics.ts` on `StartupError`, redacted and bounded.
 * @param {string} absHome
 * @param {number} [limit]
 * @returns {Array<{ file: string, mtimeMs: number, summaryLine: string, excerpt: string }>}
 */
export function readRecentStartupLogs(absHome, limit = 3) {
  const logsDir = join(absHome, 'logs')
  if (!existsSync(logsDir)) return []
  try {
    const candidates = readdirSync(logsDir)
      .filter(name => /^startup-[\w.-]+\.log$/u.test(name))
      .map((file) => {
        const full = join(logsDir, file)
        let mtimeMs = 0
        try { mtimeMs = statSync(full).mtimeMs } catch { /* ignore */ }
        return { file, full, mtimeMs }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs || b.file.localeCompare(a.file))
      .slice(0, Math.max(1, limit))

    return candidates.map(({ file, full, mtimeMs }) => {
      let raw = ''
      try { raw = readFileSync(full, 'utf8') } catch { /* ignore */ }
      const redacted = redactDiagText(raw)
      const nonEmpty = redacted.split(/\r?\n/u).map(l => l.trim()).filter(Boolean)
      const summaryLine = nonEmpty.find(l => !l.startsWith('WARNING:')) ?? nonEmpty[0] ?? ''
      return {
        file,
        mtimeMs,
        summaryLine: summaryLine.slice(0, 240),
        excerpt: redacted.slice(0, 1200),
      }
    })
  } catch {
    return []
  }
}

/**
 * Exchange a token-authenticated instance URL for its session cookie and fetch one JSON endpoint.
 * Generic across all DSH plugin repos; never persists raw tokens into report structures.
 * @param {string} url
 * @param {string} apiPath
 * @param {{ method?: string, body?: unknown, timeoutMs?: number }} [options]
 * @returns {Promise<{ ok: true, status: number, data: any } | { ok: false, status?: number, reason: string }>}
 */
export async function fetchAuthedJson(url, apiPath, { method = 'GET', body, timeoutMs = 1500 } = {}) {
  if (typeof url !== 'string' || url === '') return { ok: false, reason: 'no instance URL recorded' }
  try {
    const u = new URL(url)
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const boot = await fetch(url, { redirect: 'manual', signal: ac.signal })
      const cookies = boot.headers.getSetCookie().map(entry => entry.split(';')[0]).join('; ')
      const target = `${u.origin}${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`
      /** @type {Record<string, string>} */
      const headers = {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(cookies.length > 0 ? { cookie: cookies } : {}),
      }
      const res = await fetch(target, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: ac.signal,
      })
      if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}` }
      const data = await res.json()
      return { ok: true, status: res.status, data }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Query DSH 0.2.2 `@deepseek-ai/dsh-host-plugin-inventory` (`POST /api/pluginInventory/list`)
 * through the authenticated cookie boundary to observe real Cordis Loader Fiber phases and
 * per-preset composition health.
 * @param {string} url
 * @param {number} [timeoutMs]
 */
export async function fetchLivePluginInventory(url, timeoutMs = 1500) {
  if (typeof url !== 'string' || url === '') return { ok: false, reason: 'no instance URL recorded' }
  try {
    const u = new URL(url)
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const boot = await fetch(url, { redirect: 'manual', signal: ac.signal })
      const cookies = boot.headers.getSetCookie().map(entry => entry.split(';')[0]).join('; ')
      const target = `${u.origin}/api/pluginInventory/list`
      /** @type {Record<string, string>} */
      const headers = {
        'content-type': 'application/json',
        ...(cookies.length > 0 ? { cookie: cookies } : {}),
      }
      const res = await fetch(target, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: 'client-request',
          rpcId: randomUUID(),
          method: 'pluginInventory/list',
          payload: { args: {} },
        }),
        signal: ac.signal,
      })
      if (res.status === 404) return { ok: false, status: 404, reason: 'pluginInventory/list not mounted in this instance' }
      if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}` }
      const body = await res.json()
      if (body?.result?.ok !== true || !Array.isArray(body?.result?.value?.entries)) {
        return { ok: false, reason: String(body?.result?.error?.message ?? 'invalid pluginInventory/list response') }
      }
      const snap = body.result.value
      const entries = snap.entries
      const activeCount = entries.filter(e => e?.fiberPhase === 'active').length
      const inactiveEnabled = entries
        .filter(e => e?.enabled === true && e?.fiberPhase !== 'active')
        .map(e => ({
          entryId: String(e.entryId ?? ''),
          moduleName: String(e.moduleName ?? ''),
          fiberPhase: e.fiberPhase ?? null,
          ...(typeof e.diagnostic === 'string' && e.diagnostic !== '' ? { diagnostic: redactDiagText(e.diagnostic).slice(0, 300) } : {}),
        }))
      const presets = Array.isArray(snap.agentPresets) ? snap.agentPresets : []
      const brokenPresets = presets
        .filter(p => typeof p?.broken === 'string' && p.broken.trim() !== '')
        .map(p => ({ id: String(p.id ?? ''), broken: redactDiagText(String(p.broken)).slice(0, 300) }))
      return {
        ok: true,
        inventory: {
          totalEntries: entries.length,
          activeCount,
          inactiveEnabled,
          agentPresetsCount: presets.length,
          brokenPresets,
        },
      }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Optionally query `@deepseek-ai/dsh-experimental-inspector` (`DSHInspector.getCordisTree` over
 * `/inspector/devtools/cdp`) when mounted (e.g. via `tools/dev/overlays/debug.overlay.yml`).
 * Gracefully returns `{ ok: false, mounted: false }` when the dev instance does not mount inspector.
 * @param {string} url
 * @param {number} [timeoutMs]
 */
export async function fetchLiveInspectorTree(url, timeoutMs = 1500) {
  if (typeof url !== 'string' || url === '') return { ok: false, mounted: false, reason: 'no instance URL recorded' }
  if (typeof WebSocket !== 'function') return { ok: false, mounted: false, reason: 'global WebSocket unavailable' }
  try {
    const u = new URL(url)
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    let cookies = ''
    try {
      const boot = await fetch(url, { redirect: 'manual', signal: ac.signal })
      cookies = boot.headers.getSetCookie().map(entry => entry.split(';')[0]).join('; ')
    } finally {
      clearTimeout(timer)
    }
    const wsProtocol = u.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${wsProtocol}//${u.host}/inspector/devtools/cdp`
    const headers = {
      origin: u.origin,
      ...(cookies.length > 0 ? { cookie: cookies } : {}),
    }

    return await new Promise((resolve) => {
      let settled = false
      let errorHandled = false
      const done = (result) => {
        if (settled) return
        settled = true
        clearTimeout(wsTimer)
        try { ws.close() } catch { /* ignore */ }
        resolve(result)
      }
      const ws = new WebSocket(wsUrl, /** @type {any} */ ({ headers }))
      const wsTimer = setTimeout(() => done({ ok: false, mounted: false, reason: 'timeout waiting for DSHInspector.getCordisTree' }), timeoutMs)
      ws.addEventListener('open', () => {
        try {
          ws.send(JSON.stringify({ id: 1, method: 'DSHInspector.getCordisTree' }))
        } catch (err) {
          done({ ok: false, mounted: false, reason: err instanceof Error ? err.message : String(err) })
        }
      })
      ws.addEventListener('message', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data ?? ''))
          if (parsed?.id === 1) {
            if (parsed.error) {
              done({ ok: false, mounted: false, reason: String(parsed.error.message ?? 'CDP error') })
            } else {
              const tree = parsed.result?.tree ?? parsed.result
              done({ ok: true, mounted: true, tree })
            }
          }
        } catch {
          // Ignore unrelated notification frames
        }
      })
      ws.addEventListener('error', async () => {
        errorHandled = true
        try {
          const probeRes = await fetch(`${u.origin}/inspector/devtools/cdp`, {
            headers: cookies.length > 0 ? { cookie: cookies } : {},
          })
          done({ ok: false, mounted: false, status: probeRes.status, reason: `HTTP ${probeRes.status}` })
        } catch {
          done({ ok: false, mounted: false, reason: 'inspector WebSocket connection refused' })
        }
      })
      ws.addEventListener('close', (ev) => {
        if (errorHandled) return
        done({ ok: false, mounted: false, reason: `inspector socket closed (${ev.code})` })
      })
    })
  } catch (error) {
    return { ok: false, mounted: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

export async function fetchLiveBlackbox(url, timeoutMs = 1500) {
  if (typeof url !== 'string' || url === '') return { ok: false, reason: 'no instance URL recorded' }
  try {
    const u = new URL(url)
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    try {
      const boot = await fetch(url, { redirect: 'manual', signal: ac.signal })
      const cookies = boot.headers.getSetCookie().map(entry => entry.split(';')[0]).join('; ')
      const target = `${u.origin}/api/dev-diag/snapshot`
      /** @type {Record<string, string>} */
      const headers = cookies.length > 0 ? { cookie: cookies } : {}
      const res = await fetch(target, { headers, signal: ac.signal })
      if (res.status === 404) return { ok: false, status: 404, reason: 'dev-tab-diag not mounted in this instance' }
      if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}` }
      const body = await res.json()
      return { ok: true, snapshot: body }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

async function loadOptionalAdapter(repoRoot) {
  const adapterPath = join(repoRoot, 'tools', 'dev', 'dev-probe-adapter.mjs')
  if (!existsSync(adapterPath)) return null
  try {
    const mod = await import(pathToFileURL(adapterPath).href)
    return typeof mod.enrichLiveProbe === 'function' ? mod.enrichLiveProbe : null
  } catch {
    return null
  }
}

/**
 * Run a complete live incident & lock-contention scan for one DSH plugin repository.
 * @param {{ repoRoot: string, home: string, profile?: string, limit?: number, fetchLive?: boolean }} options
 */
export async function scanRepoDevState({
  repoRoot,
  home,
  profile = 'dev',
  limit = 12,
  fetchLive = true,
}) {
  const absRoot = resolve(repoRoot)
  const absHome = resolve(home)
  const ledgers = readAllStateLedgers(absRoot)
  const matchingLedgers = ledgers.filter(l => l.home === absHome && (profile ? l.profile === profile : true))
  const currentLedger = matchingLedgers.sort((a, b) => Number(b.startedAt ?? 0) - Number(a.startedAt ?? 0))[0] ?? null

  const currentLedgerAlive = currentLedger
    ? verifyPidIsDshInstance(currentLedger.pid, { home: absHome, url: currentLedger.url, repoRoot: absRoot })
    : false

  const holders = findLiveHomeHolders(absHome)
  const currentPid = currentLedgerAlive ? currentLedger.pid : null

  const annotatedHolders = holders.map(h => ({
    ...h,
    role: h.pid === currentPid ? 'current' : (h.isDsh ? 'orphan-dsh' : 'other'),
  }))

  // Collect sessions & lock mappings
  const sessionsRoot = join(absHome, 'sessions')
  const projCacheDir = join(absHome, 'storages', 'session_projcache', 'sessions')
  const lockOwnerBySession = new Map()
  for (const h of annotatedHolders) {
    for (const ls of h.lockedSessions) {
      const arr = lockOwnerBySession.get(ls.sessionId) ?? []
      arr.push({ pid: h.pid, role: h.role, ports: h.ports })
      lockOwnerBySession.set(ls.sessionId, arr)
    }
  }

  /** @type {Array<ReturnType<typeof readSessionSummary> & { workspaceBucket: string, lockHolders: Array<{ pid: number, role: string, ports: number[] }>, contentionRisk: boolean }>} */
  const sessions = []
  if (existsSync(sessionsRoot)) {
    for (const bucket of readdirSync(sessionsRoot, { withFileTypes: true })) {
      if (!bucket.isDirectory()) continue
      const bucketPath = join(sessionsRoot, bucket.name)
      for (const sess of readdirSync(bucketPath, { withFileTypes: true })) {
        if (!sess.isDirectory()) continue
        const summary = readSessionSummary(join(bucketPath, sess.name), projCacheDir)
        const lockHolders = lockOwnerBySession.get(summary.sessionId) ?? []
        const contentionRisk = lockHolders.some(lh => currentPid !== null && lh.pid !== currentPid)
        sessions.push({
          ...summary,
          workspaceBucket: bucket.name,
          lockHolders,
          contentionRisk,
        })
      }
    }
  }
  sessions.sort((a, b) => b.mtimeMs - a.mtimeMs)

  // Live blackbox, plugin inventory & optional debug inspector snapshots from current instance (if alive)
  const canQueryLive = fetchLive && currentLedgerAlive && typeof currentLedger?.url === 'string'
  const [liveBlackbox, livePluginInventory, liveInspectorTree] = canQueryLive
    ? await Promise.all([
        fetchLiveBlackbox(currentLedger.url),
        fetchLivePluginInventory(currentLedger.url),
        fetchLiveInspectorTree(currentLedger.url),
      ])
    : [
        { ok: false, reason: currentLedgerAlive ? 'skipped' : 'no live recorded instance' },
        { ok: false, reason: currentLedgerAlive ? 'skipped' : 'no live recorded instance' },
        { ok: false, mounted: false, reason: currentLedgerAlive ? 'skipped' : 'no live recorded instance' },
      ]

  const blackboxLogTail = readJsonlTail(join(absHome, 'logs', 'dev-blackbox.jsonl'), limit)
  const serverLogTail = readTextTail(join(absRoot, 'runtime', 'state', 'start', 'server.log'), 15)
  const cabinetLogTail = readJsonlTail(join(absHome, 'logs', 'cabinet-host.log'), 10)
  const startupLogs = readRecentStartupLogs(absHome, 3)

  const staleTestLedgers = ledgers.filter(l => typeof l.home === 'string' && l.home.includes('runtime/tmp/') && !existsSync(l.home)).length

  const report = {
    schemaVersion: 1,
    scannedAt: new Date().toISOString(),
    repoRoot: absRoot,
    home: absHome,
    profile,
    ledger: currentLedger
      ? {
          file: currentLedger.file,
          pid: currentLedger.pid,
          alive: currentLedgerAlive,
          url: redactDiagText(String(currentLedger.url ?? '')),
          startedAt: currentLedger.startedAt,
          pluginName: currentLedger.pluginName ?? null,
        }
      : null,
    staleTestLedgers,
    liveHolders: annotatedHolders,
    orphanDshHolders: annotatedHolders.filter(h => h.role === 'orphan-dsh'),
    lockedSessions: sessions.filter(s => s.lockHolders.length > 0),
    recentSessions: sessions.slice(0, limit),
    liveBlackbox,
    livePluginInventory,
    liveInspectorTree,
    blackboxLogTail,
    cabinetLogTail,
    startupLogs,
    serverLogTail,
    /** @type {Record<string, unknown> | null} */
    pluginContext: null,
  }

  const enrich = await loadOptionalAdapter(absRoot)
  if (enrich !== null) {
    try {
      await enrich(report, {
        liveUrl: canQueryLive ? currentLedger.url : null,
        fetchLive: canQueryLive,
        fetchAuthedJson,
      })
    } catch (error) {
      report.pluginContext = { adapterError: error instanceof Error ? error.message : String(error) }
    }
  }

  return report
}

function fmtTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '-'
  return new Date(ms).toISOString()
}

/** Format a live probe report as concise, action-oriented terminal text. */
export function formatLiveProbeText(report) {
  const lines = []
  lines.push(`=== Live Dev Tab Probe (${report.profile}) ===`)
  lines.push(`Home: ${report.home}`)
  if (report.ledger) {
    lines.push(
      `Ledger: pid=${report.ledger.pid} (${report.ledger.alive ? 'ALIVE' : 'DEAD'})`
      + ` url=${report.ledger.url || '-'} (${report.ledger.file})`,
    )
  } else {
    lines.push('Ledger: (none recorded for this home/profile)')
  }

  if (report.orphanDshHolders.length > 0) {
    lines.push('')
    lines.push('!! ORPHAN DSH PROCESSES DETECTED (lock contention risk) !!')
    for (const h of report.orphanDshHolders) {
      const locks = h.lockedSessions.map(l => l.sessionId).join(', ') || 'none'
      lines.push(`  - orphan pid=${h.pid} ports=[${h.ports.join(',') || 'none'}] locks=[${locks}]`)
    }
  }

  lines.push('')
  lines.push(`Live Home Holders (${report.liveHolders.length}):`)
  if (report.liveHolders.length === 0) {
    lines.push('  (none)')
  } else {
    for (const h of report.liveHolders) {
      lines.push(
        `  - [${h.role}] pid=${h.pid} ports=[${h.ports.join(',') || 'none'}] locked=${h.lockedSessions.length}`,
      )
    }
  }

  lines.push('')
  lines.push(`Locked Sessions (${report.lockedSessions.length}):`)
  if (report.lockedSessions.length === 0) {
    lines.push('  (none)')
  } else {
    for (const s of report.lockedSessions) {
      const holdersStr = s.lockHolders.map(lh => `${lh.pid}(${lh.role})`).join(', ')
      const flag = s.contentionRisk ? ' [CONTENTION RISK]' : ''
      const label = s.pluginLabel ? ` [${s.pluginLabel}]` : ''
      lines.push(
        `  - ${s.sessionId}${label}${flag} title=${JSON.stringify(s.title)} turns=${s.turns} holders=[${holdersStr}]`,
      )
    }
  }

  lines.push('')
  lines.push(`Recent Sessions (top ${report.recentSessions.length}):`)
  for (const s of report.recentSessions.slice(0, 6)) {
    const label = s.pluginLabel ? ` [${s.pluginLabel}]` : ''
    const preview = s.lastHumanText ? ` lastUser=${JSON.stringify(s.lastHumanText)}` : ''
    lines.push(
      `  - ${s.sessionId}${label} mtime=${fmtTime(s.mtimeMs)} turns=${s.turns} bytes=${s.logBytes} title=${JSON.stringify(s.title)}${preview}`,
    )
  }

  lines.push('')
  if (report.liveBlackbox?.ok) {
    const snap = report.liveBlackbox.snapshot
    const clientEvs = Array.isArray(snap?.clientEvents) ? snap.clientEvents : []
    const hostLogs = Array.isArray(snap?.hostLogs) ? snap.hostLogs : []
    lines.push(`Live Blackbox (${snap?.pid ? `pid=${snap.pid}` : 'connected'}): clientEvents=${clientEvs.length}, hostLogs=${hostLogs.length}`)
    for (const ev of clientEvs.slice(-8)) {
      lines.push(`  [client:${ev.kind}] ${ev.ts} sid=${ev.sessionId ?? '-'} ${redactDiagText(String(ev.message ?? ''))}`)
    }
    for (const log of hostLogs.slice(-8)) {
      lines.push(`  [host:${log.level}] ${log.ts} ${log.name}: ${redactDiagText(String(log.message ?? ''))}`)
    }
  } else {
    lines.push(`Live Blackbox: unavailable (${report.liveBlackbox?.reason ?? 'unknown'})`)
    if (report.blackboxLogTail.length > 0) {
      lines.push(`Disk dev-blackbox.jsonl tail (${report.blackboxLogTail.length}):`)
      for (const ev of report.blackboxLogTail.slice(-8)) {
        lines.push(`  [${ev.source ?? 'log'}:${ev.kind ?? ev.level ?? 'info'}] ${ev.ts ?? '-'} ${redactDiagText(String(ev.message ?? ev.raw ?? ''))}`)
      }
    }
  }

  if (report.livePluginInventory?.ok) {
    const inv = report.livePluginInventory.inventory
    lines.push('')
    lines.push(
      `Live Plugin Inventory: active=${inv.activeCount}/${inv.totalEntries},`
      + ` inactiveEnabled=${inv.inactiveEnabled.length}, presets=${inv.agentPresetsCount}, brokenPresets=${inv.brokenPresets.length}`,
    )
    for (const row of inv.inactiveEnabled.slice(0, 8)) {
      lines.push(`  - [${String(row.fiberPhase)}] ${row.entryId || row.moduleName}${row.diagnostic ? `: ${row.diagnostic}` : ''}`)
    }
    for (const bp of inv.brokenPresets.slice(0, 5)) {
      lines.push(`  - [broken-preset] ${bp.id}: ${bp.broken}`)
    }
  }

  if (report.liveInspectorTree?.mounted && report.liveInspectorTree.tree) {
    const tree = report.liveInspectorTree.tree
    const clients = Array.isArray(tree.clients) ? tree.clients.length : 0
    const hostChildren = Array.isArray(tree.host?.tree?.children) ? tree.host.tree.children.length : undefined
    lines.push(
      `Live Inspector Cordis Tree: mounted=true${hostChildren !== undefined ? ` hostChildren=${hostChildren}` : ''} clients=${clients}`,
    )
  }

  const reconciliationLines = Array.isArray(report.pluginContext?.reconciliationLines)
    ? report.pluginContext.reconciliationLines
    : []
  if (reconciliationLines.length > 0) {
    lines.push('')
    for (const line of reconciliationLines) {
      lines.push(redactDiagText(String(line)))
    }
  }

  if (Array.isArray(report.startupLogs) && report.startupLogs.length > 0) {
    lines.push('')
    lines.push(`Startup Diagnostic Logs (${report.startupLogs.length} recent under logs/startup-*.log):`)
    for (const sl of report.startupLogs) {
      lines.push(`  - ${sl.file} (${fmtTime(sl.mtimeMs)}): ${sl.summaryLine}`)
    }
  }

  if (report.serverLogTail.length > 0) {
    lines.push('')
    lines.push(`server.log tail (${report.serverLogTail.length}):`)
    for (const line of report.serverLogTail.slice(-5)) lines.push(`  ${line}`)
  }
  if (report.staleTestLedgers > 0) {
    lines.push('')
    lines.push(`Note: ${report.staleTestLedgers} stale test ledger file(s) under runtime/state/start/ (pointing to deleted tmp homes).`)
  }
  return lines.join('\n')
}
