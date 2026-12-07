/**
 * Generic dev-only Host blackbox plugin (`@dsh-dev/tab-diag`).
 *
 * Portable across DSH plugin repositories with zero external package dependencies:
 * - Captures browser-side errors, failed fetches, and Toast/alert banners via `/api/dev-diag/event`.
 * - Captures host-side Cordis `WARN`/`ERROR` logs across all subsystems.
 * - Persists a redacted, bounded rotating log at `<DSH_HOME>/logs/dev-blackbox.jsonl`.
 * - Serves `GET /api/dev-diag/snapshot` inside DSH's own auth boundary for live probes.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dev-tab-diag'
export const inject = ['connection']

const MAX_RING = 120
const MAX_LOG_BYTES = 256 * 1024
const MAX_EVENT_BODY_BYTES = 16 * 1024

const TOKEN_QUERY_RE = /((?:[?&]|\b)token=)[^\s&"'<>]+/gi
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi
const SK_RE = /\bsk-[A-Za-z0-9_-]{8,}\b/g
const API_KEY_RE = /((?:api[_-]?key|secret|password)\s*[=:]\s*)[^\s&"',;]+/gi

function redactText(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(TOKEN_QUERY_RE, '$1<redacted>')
    .replace(BEARER_RE, '$1<redacted>')
    .replace(SK_RE, 'sk-<redacted>')
    .replace(API_KEY_RE, '$1<redacted>')
}

function safeFormatArg(value) {
  if (value instanceof Error) return `${value.name !== 'Error' ? `${value.name}: ` : ''}${value.message}`
  if (typeof value === 'string') return value
  if (typeof value === 'bigint') return `${String(value)}n`
  if (value === null || typeof value !== 'object') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return '[Unserializable]'
  }
}

function formatCordisArgs(args) {
  if (!Array.isArray(args) || args.length === 0) return ''
  const [first, ...rest] = args
  if (typeof first !== 'string') return args.map(safeFormatArg).join(' ')
  let idx = 0
  const formatted = first.replace(/%[sdioO]/g, token => {
    if (idx >= rest.length) return token
    const val = rest[idx++]
    return safeFormatArg(val)
  })
  const tail = rest.slice(idx).map(safeFormatArg).filter(Boolean)
  return tail.length > 0 ? `${formatted} ${tail.join(' ')}` : formatted
}

function appendRotatingJsonl(logPath, record) {
  mkdirSync(dirname(logPath), { recursive: true })
  if (existsSync(logPath) && statSync(logPath).size >= MAX_LOG_BYTES) {
    try {
      renameSync(logPath, `${logPath}.1`)
    } catch { /* ignore rotation races */ }
  }
  appendFileSync(logPath, `${JSON.stringify(record)}\n`, 'utf8')
}

function resolveIsolatedHome(ctx, config) {
  if (typeof config?.dshHome === 'string' && config.dshHome.trim() !== '') {
    return resolve(config.dshHome)
  }
  const explicit = process.env.ASSISTANT_DSH_HOME
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    return resolve(explicit)
  }
  let baseDir
  try {
    baseDir = typeof ctx?.get === 'function' ? ctx.get('baseDir') : undefined
  } catch { /* ignore */ }
  if (typeof baseDir === 'string' && baseDir !== '' && basename(dirname(baseDir)) === 'profiles') {
    return resolve(dirname(dirname(baseDir)))
  }
  return resolve(join(fileURLToPath(new URL('../../..', import.meta.url)), 'runtime', 'harness-home'))
}

export function apply(ctx, config = {}) {
  const startedAt = Date.now()
  const homeDir = resolveIsolatedHome(ctx, config)
  const logPath = join(homeDir, 'logs', 'dev-blackbox.jsonl')
  const pluginLabel = typeof config?.label === 'string' && config.label.trim() !== '' ? config.label.trim() : 'dev'

  /** @type {Array<Record<string, unknown>>} */
  const clientEvents = []
  /** @type {Array<Record<string, unknown>>} */
  const hostLogs = []

  const pushRecord = (ring, entry) => {
    ring.push(entry)
    if (ring.length > MAX_RING) ring.shift()
    try {
      appendRotatingJsonl(logPath, entry)
    } catch { /* never break host */ }
  }

  // Cordis 0.2.2 LoggerLevel: ERROR=0, WARN=1, INFO=2, DEBUG=3.
  // `default: 1` captures WARN(1) and ERROR(0) across ALL DSH & plugin subsystems without INFO/DEBUG noise.
  const exporter = {
    colors: false,
    levels: { default: 1 },
    export(message) {
      if (!message || (message.type !== 'warn' && message.type !== 'error')) return
      const text = redactText(formatCordisArgs(message.args)).replace(/\s+/g, ' ').trim().slice(0, 1000)
      if (text === '') return
      pushRecord(hostLogs, {
        source: 'host',
        ts: new Date(message.ts ?? Date.now()).toISOString(),
        level: message.type,
        name: String(message.name ?? 'dsh'),
        message: text,
      })
    },
  }

  ctx.effect(() => {
    // Replay early-boot WARN/ERROR records buffered before `connection` activated
    // (mirrors vendor/dsh web-failure-matrix.expected.e2e.ts `ctx.logger.buffer.forEach`).
    if (Array.isArray(ctx.logger?.buffer)) {
      for (const buffered of ctx.logger.buffer) {
        try { exporter.export(buffered) } catch { /* never break host */ }
      }
    }
    let unregisterExporter
    if (typeof ctx.logger?.exporter === 'function') {
      unregisterExporter = ctx.logger.exporter(exporter)
    }

    const fetchReg = ctx.connection?.fetch
    const disposers = []
    if (fetchReg && typeof fetchReg.register === 'function') {
      disposers.push(fetchReg.register({
        path: '/api/dev-diag/event',
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            const rawText = await request.text()
            if (rawText.length > MAX_EVENT_BODY_BYTES) {
              return Response.json({ ok: false, error: 'payload too large' }, { status: 413 })
            }
            const raw = JSON.parse(rawText)
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
              return Response.json({ ok: false, error: 'invalid json' }, { status: 400 })
            }
            const entry = {
              source: 'client',
              ts: typeof raw.ts === 'string' ? raw.ts : new Date().toISOString(),
              kind: redactText(String(raw.kind ?? 'event')).slice(0, 48),
              message: redactText(String(raw.message ?? '')).slice(0, 800),
              ...(typeof raw.sessionId === 'string' && raw.sessionId !== '' ? { sessionId: raw.sessionId.slice(0, 128) } : {}),
              ...(typeof raw.path === 'string' && raw.path !== '' ? { path: redactText(raw.path).slice(0, 240) } : {}),
              ...(typeof raw.detail === 'string' && raw.detail !== '' ? { detail: redactText(raw.detail).slice(0, 400) } : {}),
            }
            pushRecord(clientEvents, entry)
            return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } })
          } catch {
            return Response.json({ ok: false, error: 'bad request' }, { status: 400 })
          }
        },
      }))

      disposers.push(fetchReg.register({
        path: '/api/dev-diag/snapshot',
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async () => Response.json({
          ok: true,
          pid: process.pid,
          startedAt,
          uptimeMs: Date.now() - startedAt,
          homeDir,
          pluginLabel,
          logPath,
          clientEvents,
          hostLogs,
        }, { headers: { 'cache-control': 'no-store' } }),
      }))
    }

    return () => {
      unregisterExporter?.()
      for (const dispose of disposers) {
        try { void dispose() } catch { /* ignore */ }
      }
    }
  }, 'dev-tab-diag.lifecycle')
}
