/**
 * DSH-native Host Observability Layer (`dsh-smart-assistant/host/observability`):
 * 1. Session decision trace: appends `ignorable: true` log-only records via `@deepseek-ai/dsh-session`
 *    `appendPluginRecord(session, 'plugin:cabinet/...', data)` — zero model/KV-cache footprint,
 *    automatically included in native `/export` ZIPs and Session Inspector.
 * 2. Process-level logger exporter: registers ONE persistent Cordis `ctx.logger.exporter({ levels: { default: 2 } })`
 *    bound to the host fiber (Cordis 0.2.2+ levels: ERROR=0, WARN=1, INFO=2, DEBUG=3), replaying
 *    `ctx.logger.buffer` on install so early-boot cabinet WARN/ERROR records are never dropped after
 *    `app-boot` disposes its startup exporter. Feeds both a bounded in-memory ring buffer
 *    (for `/cabinet-diagnostics`) and a redacted, 256 KiB rotating log file
 *    `<DSH_HOME>/logs/cabinet-host.log`.
 *
 * Hard boundaries:
 * - Never writes authoritative business state into `ignorable: true` plugin records
 *   (bounded fail-safe exception: `plugin:cabinet/effort-override` serves strictly as an advisory
 *   read-back heuristic to preserve a principal's manual effort selection over host defaults).
 * - Never throws back into host business flows; skips non-`Session` stubs and defers inside
 *   `session/event` listener stacks to avoid reentrant append errors.
 *
 * @module dsh-smart-assistant/host/observability
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Logger, type Context, type Exporter, type Message } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { type PluginRecordMap, type SessionSeq } from '@deepseek-ai/dsh-session'
import { Session, appendPluginRecord } from '@deepseek-ai/dsh-session-store'

/** Host log relative path under `DSH_HOME`. */
export const CABINET_HOST_LOG_REL = 'logs/cabinet-host.log'

/** Default single-file rotation cap (256 KiB). */
export const CABINET_HOST_LOG_MAX_BYTES = 256 * 1024

/** In-memory ring buffer limit for instant `/cabinet-diagnostics` reads. */
export const CABINET_HOST_LOG_RING_LIMIT = 200

export interface CabinetIfcGateTrace {
  readonly kind:
    | 'hard-deny'
    | 'ifc-transfer'
    | 'tool-policy-ask'
    | 'write-budget-ask'
    | 'write-budget-overflow-allowed'
    | 'approval-decided'
    | 'taint'
    | 'mcp-silent-failure'
  readonly outcome: string
  readonly seatId: string
  readonly toolName: string
  readonly targetSeatId?: string
  readonly payloadHash?: string
  readonly rules?: readonly string[]
  readonly reason?: string
  readonly confidentialRead?: boolean
  readonly untrustedInput?: boolean
}

export interface CabinetDispatchTrace {
  readonly phase:
    | 'enqueue'
    | 'fifo'
    | 'sync_wait'
    | 'busy'
    | 'waiting_approval'
    | 'approval_auto_rejection_expected'
    | 'settled'
    | 'wakeup'
    | 'circuit_break'
    | 'interrupted'
    | 'failed'
  readonly dispatchId: string
  readonly fromSeatId: string
  readonly toSeatId: string
  readonly toSessionId?: string
  readonly mode?: 'async' | 'sync'
  readonly batchSize?: number
  readonly durationMs?: number
  readonly reason?: string
}

export interface CabinetMemoryTrace {
  readonly op:
    | 'apply'
    | 'supersede'
    | 'pending'
    | 'reject'
    | 'revert'
    | 'confirm'
    | 'dismiss'
    | 'consolidate'
    | 'conflict'
    | 'delta_inject'
    | 'snapshot_refresh'
    | 'revise-edit'
    | 'revise-delete'
  readonly targetFile?: string
  readonly rev?: number
  readonly chars?: number
  readonly count?: number
  readonly reason?: string
}

export interface CabinetEffortOverrideTrace {
  readonly applied: boolean
  readonly seatId: string
  readonly from?: string
  readonly to?: string
  readonly reason: string
}

export interface CabinetVerifyTrace {
  readonly tool: 'cabinet_calc' | 'verify_deliverable'
  readonly pass: boolean
  readonly seatId: string
  readonly errorsCount?: number
  readonly dirtySource?: boolean
  readonly summary?: string
}

export interface CabinetLifecycleTrace {
  readonly op: 'inbox_arrive' | 'inbox_dispatch' | 'inbox_dismiss' | 'seat_lazy_wake' | 'seat_rotate' | 'desk_relocate'
  readonly seatId?: string
  readonly sessionId?: string
  readonly detail?: string
}

export interface CabinetCircuitBreakerTrace {
  readonly stage: 'stage1_block' | 'stage2_reject'
  readonly code: string
  readonly step: number
  readonly toolName?: string
  readonly reason: string
}

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:cabinet/ifc-gate': CabinetIfcGateTrace
    'plugin:cabinet/dispatch': CabinetDispatchTrace
    'plugin:cabinet/memory': CabinetMemoryTrace
    'plugin:cabinet/effort-override': CabinetEffortOverrideTrace
    'plugin:cabinet/verify': CabinetVerifyTrace
    'plugin:cabinet/lifecycle': CabinetLifecycleTrace
    'plugin:cabinet/circuit-breaker': CabinetCircuitBreakerTrace
  }
}

export type CabinetPluginRecordType =
  | 'plugin:cabinet/ifc-gate'
  | 'plugin:cabinet/dispatch'
  | 'plugin:cabinet/memory'
  | 'plugin:cabinet/effort-override'
  | 'plugin:cabinet/verify'
  | 'plugin:cabinet/lifecycle'
  | 'plugin:cabinet/circuit-breaker'

export interface CabinetHostLogEntry {
  readonly ts: string
  readonly level: Message['type']
  readonly name: string
  readonly message: string
  readonly deskDir?: string
}

export interface CabinetHostLogger {
  readonly logPath: string
  recent(limit?: number): readonly CabinetHostLogEntry[]
  count(): number
  setDeskDir(deskDir: string): void
  dispose(): void
}

export interface CabinetHostLoggerOptions {
  readonly deskDir?: string
  readonly maxBytes?: number
  readonly ringLimit?: number
}

export interface SubsystemLogger {
  readonly info: (msg: string, ...args: unknown[]) => void
  readonly warn: (msg: string, ...args: unknown[]) => void
  readonly error: (msg: string, ...args: unknown[]) => void
}

const TOKEN_QUERY = /((?:[?&]|\b)token=)[^\s&"'<>]+/gi
const BEARER_SECRET = /(Bearer\s+)[a-z0-9._~+/=-]{8,}/gi
const SK_SECRET = /\bsk-[A-Za-z0-9_-]{8,}\b/g
const API_KEY_PARAM = /((?:api[_-]?key|secret|password)\s*[=:]\s*)[^\s&"',;]+/gi

/** Redact URL tokens, Bearer credentials, API keys, and inline secrets before logging. */
export function redactLogText(text: string): string {
  return text
    .replace(TOKEN_QUERY, '$1<redacted>')
    .replace(BEARER_SECRET, '$1<redacted>')
    .replace(SK_SECRET, 'sk-<redacted>')
    .replace(API_KEY_PARAM, '$1<redacted>')
}

/** Append one line to a bounded rotating log file (rotates to `.1` when size >= `maxBytes`). */
export function appendRotatingLine(
  logPath: string,
  line: string,
  maxBytes: number = CABINET_HOST_LOG_MAX_BYTES,
): void {
  mkdirSync(dirname(logPath), { recursive: true })
  if (existsSync(logPath) && statSync(logPath).size >= maxBytes) {
    try {
      renameSync(logPath, `${logPath}.1`)
    } catch {
      // Rotation failure must never block appending the current record
    }
  }
  appendFileSync(logPath, line, 'utf8')
}

/** Format arbitrary log arguments safely (preserves Error messages; never crashes on circular refs or BigInt). */
export function safeFormatArg(value: unknown): string {
  if (value instanceof Error) {
    const label = value.name !== '' && value.name !== 'Error' ? `${value.name}: ` : ''
    return `${label}${value.message}`
  }
  if (typeof value === 'string') return value
  if (typeof value === 'bigint') return `${String(value)}n`
  if (value === null || typeof value !== 'object') return String(value)
  const seen = new WeakSet<object>()
  try {
    return JSON.stringify(value, (_key, item: unknown) => {
      if (item instanceof Error) return { name: item.name, message: item.message }
      if (typeof item === 'bigint') return `${String(item)}n`
      if (item !== null && typeof item === 'object') {
        if (seen.has(item)) return '[Circular]'
        seen.add(item)
      }
      return item
    })
  } catch {
    return '[Unserializable]'
  }
}

function isCabinetLoggerMessage(message: Message): boolean {
  const name = message.name
  if (
    name === 'dsh-smart-assistant'
    || name === 'cabinet-host'
    || name === 'cabinet-roster'
    || name.startsWith('cabinet:')
    || name.startsWith('cabinet-')
  ) {
    return true
  }
  const args: readonly unknown[] = message.args
  const first = args[0]
  if (typeof first === 'string') {
    return first.startsWith('cabinet-host')
      || first.startsWith('cabinet-roster')
      || first.startsWith('cabinet:')
  }
  return false
}

/** Obtain a named `cabinet:<subsystem>` logger safely (compatible with minimal unit-test stubs & spies). */
export function cabinetLogger(ctx: Context | undefined, subsystem: string): SubsystemLogger {
  const raw = ctx?.logger as unknown
  if (typeof raw === 'function') {
    const named = (raw as (name: string) => SubsystemLogger)(`cabinet:${subsystem}`)
    const own = raw as unknown as Record<string, unknown>
    const callLevel = (level: 'info' | 'warn' | 'error', msg: string, args: unknown[]): void => {
      if (Object.prototype.hasOwnProperty.call(own, level) && typeof own[level] === 'function') {
        ;(own[level] as (m: string, ...rest: unknown[]) => void)(`cabinet:${subsystem}: ${msg}`, ...args)
        return
      }
      named[level](msg, ...args)
    }
    return {
      info: (msg, ...args) =>{  callLevel('info', msg, args) },
      warn: (msg, ...args) =>{  callLevel('warn', msg, args) },
      error: (msg, ...args) =>{  callLevel('error', msg, args) },
    }
  }
  const fallback = raw as Partial<SubsystemLogger> | undefined
  return {
    info: (msg, ...args) => fallback?.info?.(`cabinet:${subsystem}: ${msg}`, ...args),
    warn: (msg, ...args) => fallback?.warn?.(`cabinet:${subsystem}: ${msg}`, ...args),
    error: (msg, ...args) => fallback?.error?.(`cabinet:${subsystem}: ${msg}`, ...args),
  }
}

/**
 * Append one `ignorable: true` `plugin:cabinet/*` trace record onto a real DSH `Session`.
 * - Silently skips stub/non-`Session` objects (e.g., isolated unit tests).
 * - Set `options.defer = true` when invoked inside a synchronous `session/event` listener
 *   to avoid reentrant `Session.append()` errors.
 * - Never throws back into host business flows.
 */
export function recordCabinetTrace<K extends CabinetPluginRecordType>(
  session: unknown,
  type: K,
  data: PluginRecordMap[K],
  options?: { readonly defer?: boolean; readonly logger?: Pick<SubsystemLogger, 'warn'> },
): SessionSeq | undefined {
  if (!(session instanceof Session)) return undefined
  const commit = (): SessionSeq | undefined => {
    try {
      return appendPluginRecord(session, type, data)
    } catch (error) {
      options?.logger?.warn(`cabinet:trace failed to append ${type}: ${safeFormatArg(error)}`)
      return undefined
    }
  }
  if (options?.defer === true) {
    queueMicrotask(() => { commit() })
    return undefined
  }
  try {
    return appendPluginRecord(session, type, data)
  } catch (error) {
    // Synchronous append inside an active `session/event` publication stack throws a transient
    // Error; defer once on a microtask instead of matching fragile error-message regexes.
    if (!(error instanceof TypeError)) {
      queueMicrotask(() => { commit() })
      return undefined
    }
    options?.logger?.warn(`cabinet:trace failed to append ${type}: ${safeFormatArg(error)}`)
    return undefined
  }
}

/** Read the tail of `<DSH_HOME>/logs/cabinet-host.log` from disk (cold-start fallback). */
export function readRecentHostLogFile(dshHome: string, limit = 20): readonly CabinetHostLogEntry[] {
  const logPath = join(dshHome, CABINET_HOST_LOG_REL)
  if (!existsSync(logPath)) return []
  try {
    const raw = readFileSync(logPath, 'utf8')
    const lines = raw.split(/\r?\n/u).filter(Boolean)
    const out: CabinetHostLogEntry[] = []
    for (const line of lines.slice(-Math.max(1, limit * 2))) {
      try {
        const parsed = JSON.parse(line) as Partial<CabinetHostLogEntry>
        if (typeof parsed.ts === 'string' && typeof parsed.message === 'string') {
          out.push({
            ts: parsed.ts,
            level: (parsed.level ?? 'info'),
            name: typeof parsed.name === 'string' ? parsed.name : 'cabinet',
            message: parsed.message,
            ...(typeof parsed.deskDir === 'string' ? { deskDir: parsed.deskDir } : {}),
          })
        }
      } catch {
        // Ignore malformed lines
      }
    }
    return out.slice(-Math.max(1, limit))
  } catch {
    return []
  }
}

/**
 * Install the single persistent Cordis logger exporter (`levels: { default: 2 }`) for `dsh-smart-assistant`.
 * Automatically disposes when the hosting Cordis fiber tears down.
 */
export function installCabinetHostLogger(
  ctx: Context,
  dshHome: string,
  options: CabinetHostLoggerOptions = {},
): CabinetHostLogger {
  const ringLimit = Math.max(1, options.ringLimit ?? CABINET_HOST_LOG_RING_LIMIT)
  const maxBytes = options.maxBytes ?? CABINET_HOST_LOG_MAX_BYTES
  const logPath = join(dshHome, CABINET_HOST_LOG_REL)
  const ring: CabinetHostLogEntry[] = []
  let totalCount = 0
  let currentDeskDir = options.deskDir ?? ''
  let disposed = false

  const exporter: Exporter = {
    colors: false,
    // Cordis LoggerLevel (0.2.2+): ERROR=0, WARN=1, INFO=2, DEBUG=3; default=2 captures ERROR/WARN/INFO without DEBUG noise.
    levels: { default: 2 },
    formatters: {
      o: (value: unknown) => safeFormatArg(value),
      O: (value: unknown) => safeFormatArg(value),
    },
    export(message: Message): void {
      if (disposed) return
      try {
        if (!isCabinetLoggerMessage(message)) return
        const formatted = redactLogText(Logger.format(this, message)).replace(/\s+/g, ' ').trim().slice(0, 1_000)
        if (formatted === '') return
        const entry: CabinetHostLogEntry = {
          ts: new Date(message.ts).toISOString(),
          level: message.type,
          name: message.name,
          message: formatted,
          ...(currentDeskDir !== '' ? { deskDir: currentDeskDir } : {}),
        }
        totalCount += 1
        ring.push(entry)
        if (ring.length > ringLimit) ring.shift()
        appendRotatingLine(logPath, `${JSON.stringify(entry)}\n`, maxBytes)
      } catch {
        // Formatting or disk-write errors must never break host execution
      }
    },
  }

  let unregister: (() => void) | undefined
  const loggerSvc = ctx.logger as unknown as {
    buffer?: readonly Message[]
    exporter?: (target: Exporter) => () => void
  } | undefined
  const bufferedList = loggerSvc?.buffer
  if (bufferedList !== undefined) {
    for (const buffered of bufferedList) {
      if (buffered.type === 'warn' || buffered.type === 'error') {
        exporter.export(buffered)
      }
    }
  }
  if (typeof loggerSvc?.exporter === 'function') {
    unregister = loggerSvc.exporter(exporter)
  }

  return {
    logPath,
    recent: (limit = 10) => ring.slice(-Math.max(1, limit)),
    count: () => totalCount,
    setDeskDir: (deskDir: string) => { currentDeskDir = deskDir },
    dispose: () => {
      if (disposed) return
      disposed = true
      unregister?.()
    },
  }
}

/** Read an optional/loosely typed Cordis service without tripping `no-confusing-void-expression` on `as never`. */
export function getOptionalCtxService(ctx: Context, name: string): unknown {
  return (ctx.get as (serviceName: string) => unknown)(name)
}

/** Subscribe to native `agent-preset/selected`, sync host preset cache, and reconcile the live agent. */
export function onAgentPresetSelected(
  ctx: Context,
  host: { readonly notifySessionPresetChanged: (sessionId: string, preset: string) => void },
  onAgent: (agent: Agent) => void,
): () => void {
  return (ctx.on as (event: string, listener: (sessionId: unknown, presetId: unknown) => void) => () => void)(
    'agent-preset/selected',
    (sessionId, presetId) => {
      if (typeof presetId === 'string') {
        host.notifySessionPresetChanged(String(sessionId), presetId)
      }
      const live = ctx.agents.list().find(a => String(a.id) === String(sessionId))
      if (live !== undefined) onAgent(live)
    },
  )
}
