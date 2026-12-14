/**
 * Pure read-only diagnosis & incident reconstruction core for `dsh-smart-assistant` (V3 + V5).
 *
 * - Consumes DSH native session logs (plain `.jsonl` and native `.jsonl.zstd` via `node:zlib`).
 * - Aligns core metrics (`turns`, `steps`, `llmMs`, `toolMs`, `ttftMs`, `ttftSteps`,
 *   `decodeMs`, `decodeTokens`, `inTok`, `outTok`, `cacheRead`, `cacheHitRate`, `maxContext`)
 *   with `@deepseek-ai/dsh-session-stats` and `@deepseek-ai/dsh-session`.
 * - Skips inherited fork prefixes (`session/end-seed { inherited: true }`) when `ownOnly: true`.
 * - Pairs native `command/run`<->`command/done`, `approval/asked`<->`approval/decided`, and
 *   consumes `plugin:cabinet/*` ignorable traces.
 * - Reconstructs V3 + V5 federated topology (`primary root + N specialist roots + V5 dedicated
 *   Matter roots via shared/matters.json + per-seat/per-matter subagents`) linked by `cabinet.yaml`,
 *   `matters.json`, `dispatches.json`, `plugin:cabinet/dispatch`, `cabinet-consult`, and
 *   `parentSession`, correlating `<DSH_HOME>/logs/cabinet-host.log` and
 *   `<cabinetHome>/audit/ifc-approvals.jsonl` within the incident time window.
 * - Detects 5 V3 smells + 5 V5 trajectory smells (Clean Handoff cross-matter leak, Lobby internal
 *   ID leak, Lobby calling `cabinet_ask`, skipped `cabinet_calc`, nested `cabinet_open_matter`).
 * - Reads a cabinet home tolerantly: `cabinet.yaml` is parsed line-by-line without a YAML
 *   dependency, dirty `matters.json` entries are filtered, and a `.zstd` file that decodes to zero
 *   records falls through to the next candidate log in the same session directory.
 *
 * Strictly read-only, zero model calls, zero side effects.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { formatSessionMarkdown } from '@deepseek-ai/dsh-session-log-export'
import { decodeMultiFrameZstd } from '../../tools/dev/lib/zstd-frames.ts'
import { asRecord, asRecordList } from '../cdp/probe-utils.ts'

export interface CabinetManifestSeat {
  readonly id: string
  readonly displayName: string
  readonly preset: string
  readonly primary?: boolean
  readonly currentSessionId?: string
}

export interface CabinetManifestLite {
  readonly deskDir: string
  readonly seats: readonly CabinetManifestSeat[]
}

export interface SessionSmell {
  readonly code: string
  readonly severity: string
  readonly detail: string
  readonly sessionId?: string
  readonly seatId?: string
}

export interface OpenMatterCallTrace {
  readonly callId: string
  readonly turn: unknown
  readonly title: string
  readonly brief: string
  readonly contextFiles: readonly string[]
  matterId?: string
  sessionId?: string
}

export interface SessionCommandTrace {
  readonly commandId: string
  readonly name: string
  readonly args?: string
  readonly kind: string
  readonly durationMs: number | null
  readonly sessionId?: string
  readonly seatId?: string
}

export interface SessionApprovalTrace {
  readonly id: string
  readonly toolName: string
  readonly time: number | null
  decided: boolean
  outcome?: string
}

export interface SessionPluginTrace {
  readonly type: string
  readonly seq: number | null
  readonly time: number | null
  readonly data: Record<string, unknown>
  readonly sessionId?: string
  readonly seatId?: string
}

export interface HostLogEntrySummary {
  readonly ts: string
  readonly level: string
  readonly name: string
  readonly message: string
}

export interface SiblingMatterRef {
  readonly matterId?: string
  readonly title: string
  readonly sessionId?: string
}

export interface SessionDiagnosisSummary {
  readonly session: {
    readonly id: string
    readonly cwd: string
    readonly preset: string
    readonly createdAt: number | null
    readonly parentSession: string
    readonly delegationDepth: number
    readonly seatId?: string
    readonly seatDisplayName?: string
    readonly isPrimary?: boolean
    readonly isMatter?: boolean
    readonly matterId?: string
    readonly matterTitle?: string
  }
  readonly totalEvents: number
  readonly turns: number
  readonly timeWindow: { readonly firstEventAt: number | null; readonly lastEventAt: number | null; readonly wallClockMs: number }
  readonly stats: {
    readonly steps: number
    readonly llmMs: number
    readonly toolMs: number
    readonly ttftMs: number
    readonly ttftSteps: number
    readonly decodeMs: number
    readonly decodeTokens: number
    readonly toolCalls: number
    readonly toolErrors: number
    readonly inTok: number
    readonly outTok: number
    readonly cacheRead: number
    readonly cacheWrite: number
    readonly cacheHitRate: number
    readonly maxContext: number
    readonly requestHeaderCount: number
    readonly reasoningEffort: string | null
  }
  readonly commands: readonly SessionCommandTrace[]
  readonly approvals: readonly SessionApprovalTrace[]
  readonly pluginTraces: readonly SessionPluginTrace[]
  readonly openMatterCalls: readonly OpenMatterCallTrace[]
  readonly linkedSessionIds: readonly string[]
  readonly linkedDispatchIds: readonly string[]
  readonly recentAssistant: readonly string[]
  readonly smells: readonly SessionSmell[]
  readonly hostLogs?: readonly HostLogEntrySummary[]
}

export interface CabinetFederationReport {
  readonly mode: 'cabinet-federation'
  readonly rootSessionId: string
  readonly rootSessionIds: readonly string[]
  readonly timeWindow: { readonly firstEventAt: number | null; readonly lastEventAt: number | null; readonly wallClockMs: number }
  readonly totals: {
    readonly sessions: number
    readonly matters: number
    readonly turns: number
    readonly steps: number
    readonly llmMs: number
    readonly toolMs: number
    readonly ttftMs: number
    readonly ttftSteps: number
    readonly decodeMs: number
    readonly decodeTokens: number
    readonly wallClockMs: number
    readonly toolCalls: number
    readonly toolErrors: number
    readonly inTok: number
    readonly outTok: number
    readonly cacheRead: number
    readonly cacheWrite: number
    readonly cacheHitRate: number
    readonly maxContext: number
  }
  readonly sessions: readonly SessionDiagnosisSummary[]
  readonly matters: readonly Record<string, unknown>[]
  readonly dispatches: readonly Record<string, unknown>[]
  readonly commands: readonly SessionCommandTrace[]
  readonly pluginTraces: readonly SessionPluginTrace[]
  readonly ifcAudit: readonly Record<string, unknown>[]
  readonly hostLogs: readonly HostLogEntrySummary[]
  readonly smells: readonly SessionSmell[]
}

const TOKEN_QUERY = /((?:[?&]|\b)token=)[^\s&"'<>]+/gi
const BEARER_SECRET = /([Bb][Ee][Aa][Rr][Ee][Rr]\s+)[A-Za-z0-9._~+/=-]{8,}/g
const SK_SECRET = /\bsk-[A-Za-z0-9_-]{8,}\b/g

const DEV_SKILL_MARKERS = [
  'AGENTS.md —— 本 repo',
  'dev-startup',
  'pre-push-evidence',
  'repo-live-probe',
  'semantic-drift-audit',
  'agent-note-judgment',
  'client-ui-contribution',
]

const MEMORY_PROTECTED_RE = /(?:^|[/\\])(?:USER\.md|shared[/\\]MEMORY\.md)$/i
const DELIVERABLES_PATH_RE = /(?:^|[/\\])deliverables[/\\]/i

/**
 * Durable dispatch-result `source.kind` values. The live value mirrors
 * `DISPATCH_RESULT_SOURCE_KIND` in `packages/dsh-smart-assistant/src/core/roster/sources.ts` (`'派单回传'`);
 * this probe stays a standalone Node script, so the literal is mirrored here instead of
 * imported from src/core, and `tests/host/session-diagnose.spec.ts` pins it against the real
 * constant so the two can never drift again (BUG-162). `'cabinet-dispatch-result'` is the
 * pre-BUG-105 value still present in archived session logs.
 */
const DISPATCH_RESULT_SOURCE_KINDS = new Set(['派单回传', 'cabinet-dispatch-result'])

// V5 smell detectors
const INTERNAL_ID_LEAK_RE = /\b(?:mtr-[a-z0-9-]{4,}|dsp-[a-z0-9-]{4,}|session-(?:[0-9a-f]{6,}|(?=[a-z0-9-]*\d)[a-z0-9-]{4,}))\b/gi
const FINANCIAL_CALC_FIGURE_RE = new RegExp(
  '(?:(?:¥|￥|\\$|USD|RMB|CNY)\\s*\\d[\\d,]*(?:\\.\\d+)?'
  + '|\\d[\\d,]*(?:\\.\\d+)?\\s*(?:万元|亿元|美元|人民币)'
  + '|(?:毛利|毛利率|净利|净利率|营收|收入|利润|成本|费用|预算|合计|总计|总额|均价|单价'
  + '|回报率|收益率|税率|税后|折现|NPV|IRR|ROI|EBITDA|CAGR)\\s*[:：约为是]?\\s*-?\\d[\\d,]*(?:\\.\\d+)?\\s*%?'
  + '|\\b\\d+(?:\\.\\d+)?\\s*[+\\-*/×÷]\\s*\\d+(?:\\.\\d+)?\\s*=\\s*-?\\d[\\d,]*(?:\\.\\d+)?)',
  'i',
)
const FINANCE_TASK_HINT_RE = /财务|算账|核算|营收|毛利|净利|成本|预算|税|估值|并购|ROI|NPV|IRR|EBITDA|finance|calc|revenue|margin|profit|budget/i
const MATTER_TITLE_SUFFIX_RE = new RegExp(
  '(?:\\s*(?:方案|报告|计划|框架|分析|梳理|项目|事项|任务|总结|调研|评估|决策|准备|处理|草稿|清单|制度|流程|培训'
  + '|plan|report|memo|task|matter|framework|analysis|draft))+$',
  'giu',
)
const GENERIC_MATTER_STEMS = new Set(['readme', 'index', 'data', 'notes', 'summary', 'draft', 'memo', 'report', 'plan', 'file', 'files'])

function optString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function stringOrEmpty(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function normalizeHostLogs(rawLogs: readonly Record<string, unknown>[]): HostLogEntrySummary[] {
  return rawLogs.map(entry => ({
    ts: stringOrEmpty(entry.ts),
    level: stringOrEmpty(entry.level) || 'info',
    name: stringOrEmpty(entry.name),
    message: redactDiagnosticText(entry.message ?? ''),
  }))
}

/** Redact tokens and API keys from any rendered diagnostic text. */
export function redactDiagnosticText(text: unknown): string {
  const raw = typeof text === 'string'
    ? text
    : text instanceof Error
      ? (text.stack ?? text.message)
      : typeof text === 'number' || typeof text === 'boolean'
        ? String(text)
        : ''
  return raw
    .replace(TOKEN_QUERY, '$1<redacted>')
    .replace(BEARER_SECRET, '$1<redacted>')
    .replace(SK_SECRET, 'sk-<redacted>')
}

function nonNeg(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0
}

function toEpochMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Date.parse(v)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function extractText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(extractText).filter(Boolean).join(' ')
  const rec = asRecord(value)
  if (rec !== undefined) {
    if (typeof rec.text === 'string') return rec.text
    if (rec.message !== undefined) return extractText(rec.message)
    if (rec.content !== undefined) return extractText(rec.content)
  }
  return ''
}

function parseArgsObject(raw: unknown): Record<string, unknown> {
  const direct = asRecord(raw)
  if (direct !== undefined) return direct
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try {
    return asRecord(JSON.parse(raw)) ?? {}
  } catch {
    return {}
  }
}

/**
 * Mirror `@deepseek-ai/dsh-llm`'s `assistantStreamFirstTokenTime` for `dsh-session-stats` alignment.
 */
function streamFirstTokenTime(stream: unknown): number | null {
  if (!Array.isArray(stream)) return null
  for (const rawRecord of stream) {
    const record = asRecord(rawRecord)
    if (record === undefined) continue
    if (record.type === 'chunk') {
      const chunk = asRecord(record.chunk)
      if (chunk === undefined) continue
      const isDelta = (
        ((chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') && typeof chunk.text === 'string' && chunk.text !== '')
        || (chunk.type === 'tool-call-delta' && ((typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '') || chunk.name !== undefined))
      )
      if (isDelta && typeof record.time === 'number' && Number.isFinite(record.time) && record.time >= 0) {
        return record.time
      }
      continue
    }
    if (record.type === 'tool-call-chunks' && record.name !== undefined && typeof record.time0 === 'number' && Number.isFinite(record.time0)) {
      return record.time0
    }
    if (record.type === 'text-chunks' || record.type === 'reasoning-chunks' || record.type === 'tool-call-chunks') {
      const fragments = record.type === 'tool-call-chunks' ? record.args : record.texts
      if (!Array.isArray(fragments) || typeof record.time0 !== 'number' || !Number.isFinite(record.time0)) continue
      let time = record.time0
      const dtList = Array.isArray(record.dt) ? record.dt : undefined
      for (let i = 0; i < fragments.length; i += 1) {
        if (i > 0 && dtList !== undefined && typeof dtList[i - 1] === 'number') {
          time += dtList[i - 1] as number
        }
        if (typeof fragments[i] === 'string' && fragments[i] !== '') return time
      }
    }
  }
  return null
}

/** Extract distinctive core phrase of a Matter title for Clean Handoff cross-matter leak matching. */
function coreMatterTitle(title: unknown): string {
  const raw = typeof title === 'string' ? title.trim() : ''
  if (raw === '') return ''
  const stripped = raw.replace(MATTER_TITLE_SUFFIX_RE, '').trim()
  return stripped.length >= 4 ? stripped : raw
}

/** Extract meaningful file stem tokens (>= 4 chars) from workspace-relative file paths. */
function fileStemTokens(filePath: string): string[] {
  const base = filePath.split(/[/\\]/).pop() ?? ''
  const stem = base.replace(/\.[a-z0-9]+$/i, '')
  return stem
    .split(/[-_.\s]+/)
    .map(s => s.trim().toLowerCase())
    .filter(s => s.length >= 4 && !GENERIC_MATTER_STEMS.has(s))
}

/** Parse plain JSONL text into session records (skipping empty or corrupt lines). */
export function parseSessionJsonl(text: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const line of stringOrEmpty(text).split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = asRecord(JSON.parse(trimmed))
      if (parsed !== undefined) out.push(parsed)
    } catch {
      // Ignore truncated trailing line on active sessions
    }
  }
  return out
}

/** Read and decode either `.jsonl` or concatenated multi-frame `.jsonl.zstd` from disk. */
export function readSessionLogFile(filePath: string): Record<string, unknown>[] {
  if (!existsSync(filePath)) return []
  const raw = readFileSync(filePath)
  const text = filePath.endsWith('.zstd') || filePath.endsWith('.zst')
    ? decodeMultiFrameZstd(raw, { lenient: true })
    : raw.toString('utf8')
  return parseSessionJsonl(text)
}

/** Export a `.jsonl` or `.jsonl.zstd` session log as readable Markdown via `@deepseek-ai/dsh-session-log-export`. */
export function exportSessionAsMarkdown(filePath: string): string {
  if (!existsSync(filePath)) {
    throw new DiagnosisInputError(`session log file not found: ${filePath}`)
  }
  const events = readSessionLogFile(filePath)
  return formatSessionMarkdown(events as never, filePath)
}

/** Locate the primary `.jsonl`/`.jsonl.zstd` file for `--markdown` export given explicit `--file` or `--home` + `--session`. */
export function resolveSessionLogFile({
  home,
  session,
  file,
}: {
  readonly home?: string
  readonly session?: string
  readonly file?: string
}): string {
  if (typeof file === 'string' && file.trim() !== '') {
    const abs = resolve(file)
    if (!existsSync(abs)) {
      throw new DiagnosisInputError(`session log file not found: ${abs}`)
    }
    return abs
  }
  const safeHome = home ?? ''
  const cabinetDir = join(safeHome, 'cabinet')
  const manifest = readManifestLite(cabinetDir)
  const sessionsRoot = join(safeHome, 'sessions')
  if (!existsSync(sessionsRoot)) {
    throw new DiagnosisInputError(`no sessions directory found under ${safeHome}`)
  }
  const canonicalDesk = canonicalizePath(manifest.deskDir)
  const candidateBuckets = [...new Set([manifest.deskDir, canonicalDesk].filter(Boolean))].map(p => join(sessionsRoot, encodeBucketDir(p)))
  const dirs = readdirSync(sessionsRoot, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => join(sessionsRoot, d.name))
  const orderedBuckets = [...new Set([...candidateBuckets.filter(d => existsSync(d)), ...dirs])]

  const primarySeat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]
  const wantedSid = (typeof session === 'string' && session.trim() !== '')
    ? session.trim()
    : primarySeat?.currentSessionId

  let latestFile: string | undefined
  let latestMtime = -1
  for (const bucket of orderedBuckets) {
    for (const sub of readdirSync(bucket, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue
      if (wantedSid && sub.name !== wantedSid) continue
      const candidates = findSessionLogFilesInDir(join(bucket, sub.name))
      for (const candidate of candidates) {
        let mtime = 0
        try { mtime = statSync(candidate).mtimeMs } catch { /* ignore */ }
        if (mtime > latestMtime) {
          latestMtime = mtime
          latestFile = candidate
        }
        break
      }
      if (wantedSid && latestFile) return latestFile
    }
  }
  if (!latestFile) {
    throw new DiagnosisInputError(`no matching session log file found under ${sessionsRoot}`)
  }
  return latestFile
}

const SESSION_LOG_CANDIDATES = ['session.v4.jsonl.zstd', 'session.v4.jsonl', 'session.v3.jsonl.zstd', 'session.v3.jsonl']

/** Every session log file inside one session directory, in preference order. */
export function findSessionLogFilesInDir(dir: string): string[] {
  return SESSION_LOG_CANDIDATES
    .map(name => join(dir, name))
    .filter(candidate => existsSync(candidate))
}

/** Encode a workspace cwd to DSH's canonical session bucket directory name (matches `session-persistence-jsonl` `projectKey`). */
export function encodeBucketDir(cwd: unknown): string {
  const str = stringOrEmpty(cwd)
  if (str.length === 0) return '--root--'
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
      separatorRun = false
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root'
  return `--${slug.slice(0, 251)}--`
}

const YAML_DOUBLE_ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  '"': '"',
  '\\': '\\',
  '/': '/',
}

/**
 * Parse the right-hand side of one `key: value` line as a YAML scalar.
 * Handles double-quoted values, single-quoted values with `''` escapes, and plain scalars with
 * trailing `# comments`. Apostrophes inside quoted or plain values are preserved.
 */
function parseYamlScalar(raw: unknown): string {
  const text = stringOrEmpty(raw).trim()
  if (text === '') return ''
  const quote = text[0]
  if (quote === '"' || quote === "'") {
    let out = ''
    for (let i = 1; i < text.length; i += 1) {
      const ch = text[i]
      if (ch === undefined) break
      if (quote === '"' && ch === '\\' && i + 1 < text.length) {
        const next = text[i + 1] ?? ''
        out += YAML_DOUBLE_ESCAPES[next] ?? next
        i += 1
        continue
      }
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") {
          out += "'"
          i += 1
          continue
        }
        return out.trim()
      }
      out += ch
    }
    // Unterminated quote: stay tolerant and treat the rest of the line as the value.
    return text.slice(1).trim()
  }
  const commentAt = text.search(/\s#/)
  return (commentAt >= 0 ? text.slice(0, commentAt) : text).trim()
}

/**
 * Tolerant line parser for `cabinet.yaml`: extracts `deskDir` plus seat
 * `id`/`displayName`/`preset`/`primary`/`currentSessionId` without a YAML dependency.
 *
 * Deliberately key-order agnostic (`id` need not be the first key), dot-path safe (quoted paths
 * with apostrophes), and nested-sequence safe (`canConsult`, `skills`, `authorizedDirs` list items
 * never become seats). Includes are ignored; a missing or unreadable manifest falls back to
 * `<cabinetDir>/desk` with no seats (BUG-164).
 */
export function readManifestLite(cabinetDir: string): CabinetManifestLite {
  const fallbackDeskDir = join(cabinetDir, 'desk')
  const file = join(cabinetDir, 'cabinet.yaml')
  if (!existsSync(file)) return { deskDir: fallbackDeskDir, seats: [] }
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return { deskDir: fallbackDeskDir, seats: [] }
  }

  const seats: CabinetManifestSeat[] = []
  let current: Record<string, string> | null = null
  let deskDir = ''
  let inSeats = false
  let seatItemIndent = -1
  let seatPropIndent = -1

  const flushSeat = (): void => {
    if (current === null) return
    const id = (current.id ?? '').trim()
    if (id !== '') {
      seats.push({
        id,
        displayName: current.displayName ?? id,
        preset: current.preset ?? 'cabinet-general',
        ...((current.primary ?? '').toLowerCase() === 'true' ? { primary: true } : {}),
        ...(current.currentSessionId !== undefined && current.currentSessionId !== '' ? { currentSessionId: current.currentSessionId } : {}),
      })
    }
    current = null
  }

  for (const rawLine of text.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
    const trimmed = rawLine.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indent = rawLine.length - rawLine.trimStart().length
    const content = rawLine.trim()

    // Seat sequence items: only dashes at the sequence indent start a new seat; deeper dashes are
    // nested sequences (`canConsult`, `skills`, `authorizedDirs`) and must not flush one.
    if (inSeats && content.startsWith('-')) {
      if (seatItemIndent < 0) seatItemIndent = indent
      if (indent !== seatItemIndent) continue
      flushSeat()
      current = {}
      seatPropIndent = -1
      const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(content.slice(1).trim())
      if (pair?.[1] !== undefined) current[pair[1]] = parseYamlScalar(pair[2])
      continue
    }

    if (indent === 0) {
      flushSeat()
      inSeats = false
      const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(content)
      if (pair === null) continue
      if (pair[1] === 'deskDir') {
        deskDir = parseYamlScalar(pair[2])
      } else if (pair[1] === 'seats') {
        inSeats = (pair[2] ?? '').trim() !== '[]'
      }
      continue
    }

    if (!inSeats || current === null) continue
    if (seatPropIndent < 0) seatPropIndent = indent
    if (indent !== seatPropIndent) continue
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(content)
    if (pair?.[1] !== undefined) current[pair[1]] = parseYamlScalar(pair[2])
  }
  flushSeat()

  return { deskDir: deskDir !== '' ? deskDir : fallbackDeskDir, seats }
}

/**
 * Keep only plain-object matter records: a dirty `shared/matters.json` may carry `null`, strings,
 * numbers or arrays, and every downstream `.sessionId`/`.matterId` read must stay safe (BUG-164).
 */
export function sanitizeMatters(raw: unknown): Record<string, unknown>[] {
  const rec = asRecord(raw) ?? {}
  const list = Array.isArray(raw) ? raw : (Array.isArray(rec.records) ? rec.records : [])
  return asRecordList(list)
}

function canonicalizePath(targetPath: string): string {
  if (targetPath.trim() === '') return ''
  let cur = resolve(targetPath)
  const tail: string[] = []
  while (!existsSync(cur)) {
    const parent = dirname(cur)
    if (parent === cur) break
    tail.unshift(cur.slice(parent.length + (parent.endsWith('/') ? 0 : 1)))
    cur = parent
  }
  try {
    const real = realpathSync(cur)
    return tail.length > 0 ? join(real, ...tail) : real
  } catch {
    return resolve(targetPath)
  }
}

/**
 * Load all sessions inside ONLY the target workspace bucket (never scans unrelated buckets).
 * Each session directory may hold a shadowing `.zstd` file that decodes to zero records; candidates
 * are tried in preference order until one yields records (BUG-164).
 */
export function loadBucketSessions(
  sessionsRoot: string,
  deskDir: string,
  explicitSessionId?: string,
): {
  readonly bucketDir: string | undefined
  readonly sessionsById: Map<string, readonly Record<string, unknown>[]>
  readonly mtimes: Map<string, number>
} {
  const sessionsById = new Map<string, readonly Record<string, unknown>[]>()
  const mtimes = new Map<string, number>()
  if (!existsSync(sessionsRoot)) return { bucketDir: undefined, sessionsById, mtimes }

  // Prefer the encoded bucket matching deskDir or its realpath (e.g. macOS /tmp -> /private/tmp).
  const canonicalDesk = canonicalizePath(deskDir)
  const directCandidates = [...new Set([deskDir, canonicalDesk].filter(Boolean))].map(p => join(sessionsRoot, encodeBucketDir(p)))
  let bucketDir = explicitSessionId
    ? (directCandidates.find(d => existsSync(join(d, explicitSessionId))) ?? '')
    : (directCandidates.find(d => existsSync(d)) ?? '')
  if (!bucketDir) {
    const dirs = readdirSync(sessionsRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => join(sessionsRoot, d.name))
    if (explicitSessionId) {
      bucketDir = dirs.find(d => existsSync(join(d, explicitSessionId))) ?? directCandidates.find(d => existsSync(d)) ?? dirs[0] ?? ''
    } else if (canonicalDesk) {
      bucketDir = dirs.find((d) => {
        for (const sub of readdirSync(d, { withFileTypes: true })) {
          if (!sub.isDirectory()) continue
          for (const lf of findSessionLogFilesInDir(join(d, sub.name))) {
            const recs = readSessionLogFile(lf)
            const hdr = recs.find(r => r.type === 'session')
            const hdrData = asRecord(hdr?.data)
            const cwd = hdr?.cwd ?? hdrData?.cwd
            if (typeof cwd === 'string' && canonicalizePath(cwd) === canonicalDesk) return true
            break
          }
        }
        return false
      }) ?? dirs.find(d => d.includes('cabinet-desk')) ?? ''
    } else {
      bucketDir = dirs.find(d => d.includes('cabinet-desk')) ?? dirs[0] ?? ''
    }
  }
  if (!bucketDir || !existsSync(bucketDir)) return { bucketDir: undefined, sessionsById, mtimes }

  for (const entry of readdirSync(bucketDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const sessionDir = join(bucketDir, entry.name)
    let logFile: string | undefined
    let recs: Record<string, unknown>[] = []
    for (const candidate of findSessionLogFilesInDir(sessionDir)) {
      recs = readSessionLogFile(candidate)
      if (recs.length > 0) {
        logFile = candidate
        break
      }
    }
    if (logFile === undefined) continue
    const hdr = recs.find(r => r.type === 'session')
    const hdrData = asRecord(hdr?.data)
    const rawSid = hdr?.id ?? hdrData?.id
    const sid = optString(rawSid) ?? entry.name
    sessionsById.set(sid, recs)
    try { mtimes.set(sid, statSync(logFile).mtimeMs) } catch { mtimes.set(sid, 0) }
  }
  return { bucketDir, sessionsById, mtimes }
}

function readJsonFileSafe(filePath: string): unknown {
  if (!existsSync(filePath)) return undefined
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return undefined
  }
}

function readJsonlFileSafe(filePath: string): Record<string, unknown>[] {
  if (!existsSync(filePath)) return []
  try {
    return parseSessionJsonl(readFileSync(filePath, 'utf8'))
  } catch {
    return []
  }
}

/**
 * Every workspace entry point a cabinet federation must scan (BUG-132). Order matters: the primary
 * seat first (it is the report's headline root), then bound seats, matters and topic roots.
 */
function collectCabinetRoots({
  manifest,
  matters,
  sessionsById,
  primarySeat,
}: {
  readonly manifest: { readonly seats?: readonly { readonly currentSessionId?: string }[]; readonly deskDir?: string }
  readonly matters: readonly Record<string, unknown>[]
  readonly sessionsById: Map<string, readonly Record<string, unknown>[]>
  readonly primarySeat?: { readonly currentSessionId?: string }
}): string[] {
  const roots: string[] = []
  const add = (sid: unknown): void => {
    if (typeof sid !== 'string' || sid === '' || !sessionsById.has(sid) || roots.includes(sid)) return
    roots.push(sid)
  }
  add(primarySeat?.currentSessionId)
  for (const seat of manifest.seats ?? []) add(seat.currentSessionId)
  for (const m of matters) {
    if (m.status === 'archived') continue
    add(m.sessionId)
    add(m.originSessionId)
  }
  const canonicalDesk = typeof manifest.deskDir === 'string' && manifest.deskDir !== ''
    ? canonicalizePath(manifest.deskDir)
    : undefined
  for (const [sid, recs] of sessionsById.entries()) {
    const hdr = recs.find(r => r.type === 'session')
    const hdrData = asRecord(hdr?.data)
    const parent = hdr?.parentSession ?? hdrData?.parentSession
    const cwd = hdr?.cwd ?? hdrData?.cwd
    if (parent !== undefined && parent !== '') continue
    if (canonicalDesk !== undefined && (typeof cwd !== 'string' || canonicalizePath(cwd) !== canonicalDesk)) continue
    add(sid)
  }
  return roots
}

/** Raised for a home that holds no usable session (the CLI maps it to its exit-2 contract). */
export class DiagnosisInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DiagnosisInputError'
  }
}

/**
 * Read one DSH home and build the single-session or cabinet-federation diagnosis report.
 * The home is never mutated; every input is optional and every malformed file degrades safely.
 */
export function buildDiagnosisReport(options: {
  readonly home: string
  readonly cabinet?: boolean
  readonly session?: string
}): SessionDiagnosisSummary | CabinetFederationReport {
  const home = options.home
  const cabinetDir = join(home, 'cabinet')
  const manifest = readManifestLite(cabinetDir)
  const sessionsRoot = join(home, 'sessions')
  const { bucketDir, sessionsById, mtimes } = loadBucketSessions(sessionsRoot, manifest.deskDir, options.session)

  if (sessionsById.size === 0) {
    throw new DiagnosisInputError(`no sessions found under ${sessionsRoot} (deskDir=${manifest.deskDir})`)
  }

  const dispatchesRaw = readJsonFileSafe(join(cabinetDir, 'dispatches.json'))
  const dispatchesObj = asRecord(dispatchesRaw)
  const dispatches = Array.isArray(dispatchesRaw)
    ? asRecordList(dispatchesRaw)
    : (Array.isArray(dispatchesObj?.records) ? asRecordList(dispatchesObj.records) : [])
  const matters = sanitizeMatters(readJsonFileSafe(join(cabinetDir, 'shared', 'matters.json')))
  const hostLogs = readJsonlFileSafe(join(home, 'logs', 'cabinet-host.log'))
  const ifcAudit = readJsonlFileSafe(join(cabinetDir, 'audit', 'ifc-approvals.jsonl'))

  const primarySeat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]
  let targetSid = options.session
  if (targetSid === undefined || targetSid === '') {
    if (primarySeat?.currentSessionId && sessionsById.has(primarySeat.currentSessionId)) {
      targetSid = primarySeat.currentSessionId
    } else {
      targetSid = [...mtimes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    }
  }

  // BUG-132: `--cabinet` is a federation of the whole workspace, not the reachable tree under one
  // root. Roots = the primary seat, every bound seat, every unarchived matter (session + origin) and
  // every workspace-level root session (a `+ 新会话` topic has no parent and no seat binding).
  if (options.cabinet === true) {
    const cabinetRoots = options.session
      ? [options.session]
      : collectCabinetRoots({
        manifest,
        matters,
        sessionsById,
        ...(primarySeat !== undefined ? { primarySeat } : {}),
      })
    const firstRoot = cabinetRoots[0]
    if (firstRoot === undefined) {
      throw new DiagnosisInputError(`no cabinet root session found in bucket ${String(bucketDir)}`)
    }
    return summarizeCabinetFederation({
      rootSessionId: firstRoot,
      rootSessionIds: cabinetRoots,
      sessionsById,
      manifest,
      dispatches,
      matters,
      hostLogs: hostLogs.map((entry) => {
        const ts = optString(entry.ts)
        const level = optString(entry.level)
        const name = optString(entry.name)
        const message = optString(entry.message)
        return {
          ...(ts !== undefined ? { ts } : {}),
          ...(level !== undefined ? { level } : {}),
          ...(name !== undefined ? { name } : {}),
          ...(message !== undefined ? { message } : {}),
        }
      }),
      ifcAudit,
    })
  }

  if (targetSid === undefined || !sessionsById.has(targetSid)) {
    throw new DiagnosisInputError(`session "${String(targetSid)}" not found in bucket ${String(bucketDir)}`)
  }
  const seat = manifest.seats.find(s => s.currentSessionId === targetSid)
  const matter = matters.find(m => m.sessionId === targetSid)
  const targetMatterId = optString(matter?.matterId)
  const targetMatterTitle = optString(matter?.title)
  const single = summarizeCabinetSession(sessionsById.get(targetSid) ?? [], {
    ...(seat ? { seatId: seat.id, seatDisplayName: seat.displayName, isPrimary: primarySeat?.id === seat.id && matter === undefined } : {}),
    ...(matter
      ? {
        isMatter: true,
        ...(targetMatterId !== undefined ? { matterId: targetMatterId } : {}),
        ...(targetMatterTitle !== undefined ? { matterTitle: targetMatterTitle } : {}),
      }
      : {}),
    siblingMatters: matters.map((m) => {
      const mId = optString(m.matterId)
      const sId = optString(m.sessionId)
      return {
        ...(mId !== undefined ? { matterId: mId } : {}),
        title: stringOrEmpty(m.title),
        ...(sId !== undefined ? { sessionId: sId } : {}),
      }
    }),
  })
  return {
    ...single,
    hostLogs: normalizeHostLogs(hostLogs.slice(-20)),
  }
}

/**
 * Summarize one DSH session's event log into metrics, traces, commands, and V3 + V5 smells.
 */
export function summarizeCabinetSession(
  records: readonly Record<string, unknown>[],
  options: {
    readonly ownOnly?: boolean
    readonly recent?: number
    readonly seatId?: string
    readonly seatDisplayName?: string
    readonly isPrimary?: boolean
    readonly isMatter?: boolean
    readonly matterId?: string
    readonly matterTitle?: string
    readonly siblingMatters?: readonly SiblingMatterRef[]
    readonly seatPresetsById?: ReadonlyMap<string, string>
  } = {},
): SessionDiagnosisSummary {
  const ownOnly = options.ownOnly === true
  const recentLimit = Math.max(0, options.recent ?? 2)
  const headerRec = records.find(r => r.type === 'session') ?? {}
  const header = asRecord(headerRec.data) ?? headerRec
  const headerPreset = stringOrEmpty(header.agentPreset ?? header.preset)
  const delegationDepth = typeof header.delegationDepth === 'number' ? header.delegationDepth : 0
  const isMatterSession = options.isMatter === true
  const isPrimaryLobby = options.isPrimary === true && !isMatterSession && delegationDepth === 0

  let effective = records
  if (ownOnly) {
    let cut = -1
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i]
      const recData = asRecord(rec?.data)
      if (rec?.type === 'session/end-seed' && recData?.inherited === true) cut = i
    }
    if (cut >= 0) effective = records.slice(cut + 1)
  }

  let firstEventAt: number | null = null
  let lastEventAt: number | null = null
  let lastTurn: unknown = null
  let turns = 0
  let steps = 0
  let llmMs = 0
  let toolMs = 0
  let ttftMs = 0
  let ttftSteps = 0
  let decodeMs = 0
  let decodeTokens = 0
  let toolCalls = 0
  let toolErrors = 0
  let inTok = 0
  let outTok = 0
  let cacheRead = 0
  let cacheWrite = 0
  let maxContext = 0
  let requestHeaderCount = 0
  let driftHeaderCount = 0
  let lastReasoningEffort: string | null = null

  let openStep: { readonly turn: unknown; readonly step: unknown; readonly startTime: number; firstTokenTime: number | null } | null = null
  const pendingTools = new Map<string, { readonly time: number; readonly name: string; readonly args: Record<string, unknown> }>()
  const openCommands = new Map<string, { readonly name: string; readonly args?: string; readonly startedAt: number | null }>()
  const approvals = new Map<string, SessionApprovalTrace>()

  const commands: SessionCommandTrace[] = []
  const pluginTraces: SessionPluginTrace[] = []
  const linkedSessionIds = new Set<string>()
  const linkedDispatchIds = new Set<string>()
  const recentAssistant: string[] = []
  const openMatterCalls: OpenMatterCallTrace[] = []
  const openMatterIdxByCallId = new Map<string, number>()
  const smells: SessionSmell[] = []
  const seenSmellKeys = new Set<string>()

  let currentTurnHumanText = ''
  let currentTurnSawFileInput = false
  let currentTurnSawCabinetCalc = false
  let currentTurnSawDispatchResult = false
  let currentTurnDispatchedSealed = false
  let sawIntentionalHighEffort = false
  const leakedMarkers: string[] = []

  const scanLeakedMarkers = (text: string): void => {
    if (!text) return
    for (const marker of DEV_SKILL_MARKERS) {
      if (text.includes(marker) && !leakedMarkers.includes(marker)) {
        leakedMarkers.push(marker)
      }
    }
  }

  const addSmell = (code: string, severity: string, detail: string): void => {
    const key = `${code}:${detail}`
    if (seenSmellKeys.has(key)) return
    seenSmellKeys.add(key)
    smells.push({ code, severity, detail: redactDiagnosticText(detail) })
  }

  const headerSessionId = stringOrEmpty(header.id ?? header.sessionId)
  const checkSiblingMatterLeak = (text: string, contextLabel: string): void => {
    if (!text || options.siblingMatters === undefined) return
    const lowerText = text.toLowerCase()
    const selfTitleLower = (options.matterTitle ?? '').toLowerCase()
    for (const sib of options.siblingMatters) {
      if (options.matterId !== undefined && sib.matterId === options.matterId) continue
      if (sib.sessionId !== undefined && sib.sessionId === headerSessionId) continue
      if (typeof sib.matterId === 'string' && sib.matterId !== '' && lowerText.includes(sib.matterId.toLowerCase())) {
        addSmell('v5-clean-handoff-leak', 'error', `${contextLabel} referenced sibling matterId "${sib.matterId}"`)
        continue
      }
      const sibTitle = sib.title.trim()
      const sibCore = coreMatterTitle(sibTitle)
      const candidates = [sibTitle, sibCore].filter(t => t.length >= 4 && !selfTitleLower.includes(t.toLowerCase()))
      const hit = candidates.find(t => lowerText.includes(t.toLowerCase()))
      if (hit !== undefined) {
        addSmell('v5-clean-handoff-leak', 'error', `${contextLabel} leaked sibling matter "${sibTitle}" (matched "${hit}")`)
      }
    }
  }

  for (const ev of effective) {
    const t = toEpochMs(ev.time ?? ev.createdAt)
    if (t !== null) {
      if (firstEventAt === null || t < firstEventAt) firstEventAt = t
      if (lastEventAt === null || t > lastEventAt) lastEventAt = t
    }
    const type = stringOrEmpty(ev.type)
    const data = asRecord(ev.data) ?? {}

    if (type === 'request/header') {
      requestHeaderCount += 1
      const reason = typeof data.reason === 'string' ? data.reason : ''
      if (reason === 'change' || (requestHeaderCount > 1 && reason !== 'resume')) {
        driftHeaderCount += 1
      }
      const hdrObj = asRecord(data.header)
      const hdrConfig = asRecord(hdrObj?.config)
      const dataConfig = asRecord(data.config)
      const eff = hdrConfig?.reasoningEffort ?? dataConfig?.reasoningEffort ?? data.reasoningEffort
      if (typeof eff === 'string' && eff !== '') lastReasoningEffort = eff
      if (isMatterSession && Array.isArray(hdrObj?.tools)) {
        const hasNestedOpen = hdrObj.tools.some(tool => asRecord(tool)?.name === 'cabinet_open_matter')
        if (hasNestedOpen) {
          addSmell('v5-matter-nested-open', 'error', 'Dedicated Matter thread mounted `cabinet_open_matter` in request/header tools')
        }
      }
      scanLeakedMarkers(extractText([data.system, data.systemPrompt, hdrObj?.system]))
      continue
    }

    if (type === 'system/message') {
      const msgObj = asRecord(data.message)
      scanLeakedMarkers(extractText(msgObj?.content ?? data.content ?? data))
      continue
    }

    if (type === 'user/message') {
      const source = asRecord(data.source) ?? {}
      const sourceKind = stringOrEmpty(source.kind) || 'user'
      const text = extractText(data.content ?? data)
      if (sourceKind === 'user') {
        // Track per human turn so casual Turn-1 greetings do not taint legitimate Turn-N deliverables
        currentTurnHumanText = text.trim()
        currentTurnSawFileInput = /\.(?:csv|xlsx|xls|pdf|docx|pptx|md|json|txt)\b|inbox\/|deliverables\//i.test(text)
        currentTurnSawCabinetCalc = false
        currentTurnSawDispatchResult = false
        currentTurnDispatchedSealed = false
        if (isMatterSession) {
          checkSiblingMatterLeak(text, 'Matter handoff/user prompt')
        }
      } else if (sourceKind === 'cabinet-consult') {
        currentTurnSawCabinetCalc = false
        currentTurnSawDispatchResult = false
        currentTurnDispatchedSealed = false
        if (typeof source.dispatchId === 'string') linkedDispatchIds.add(source.dispatchId)
        if (isMatterSession) {
          checkSiblingMatterLeak(text, 'Matter consult message')
        }
      } else if (sourceKind === 'repeat-tool-reminder') {
        const summary = typeof source.summary === 'string' && source.summary.trim() !== ''
          ? source.summary.trim()
          : text.trim().slice(0, 120)
        addSmell('dsh-repeat-tool-loop', 'warn', `DSH repeat-tool-reminder triggered: ${summary || 'repeated identical tool call'}`)
      } else if (DISPATCH_RESULT_SOURCE_KINDS.has(sourceKind)) {
        currentTurnSawDispatchResult = true
        if (Array.isArray(source.dispatchIds)) {
          for (const id of source.dispatchIds) {
            if (typeof id === 'string') linkedDispatchIds.add(id)
          }
        }
      }
      if (sourceKind === 'skill-catalog' || sourceKind === 'agent-instructions') {
        scanLeakedMarkers(text)
      }
      continue
    }

    if (type === 'step/start') {
      openStep = { turn: data.turn, step: data.step, startTime: t ?? -1, firstTokenTime: null }
      continue
    }

    if (type === 'assistant/attempt') {
      if (openStep !== null && openStep.turn === data.turn && openStep.step === data.step && openStep.firstTokenTime === null) {
        const firstTok = streamFirstTokenTime(data.stream)
        if (firstTok !== null) openStep.firstTokenTime = firstTok
      }
      continue
    }

    if (type === 'assistant/message') {
      const usage = asRecord(data.usage) ?? {}
      if (openStep !== null && openStep.turn === data.turn && openStep.step === data.step && t !== null && openStep.startTime >= 0) {
        llmMs += Math.max(0, t - openStep.startTime)
        const firstToken = openStep.firstTokenTime ?? streamFirstTokenTime(data.stream)
        if (firstToken !== null) {
          ttftMs += Math.max(0, firstToken - openStep.startTime)
          ttftSteps += 1
          const outVal = usage.outputTokens
          if (typeof outVal === 'number' && Number.isFinite(outVal) && outVal >= 0) {
            decodeMs += Math.max(0, t - firstToken)
            decodeTokens += outVal
          }
        }
        openStep = null
      }
      const stepIn = nonNeg(usage.inputTokens)
      const stepOut = nonNeg(usage.outputTokens)
      const stepCacheRead = nonNeg(usage.cacheReadTokens)
      const stepCacheWrite = nonNeg(usage.cacheWriteTokens)
      inTok += stepIn
      outTok += stepOut
      cacheRead += stepCacheRead
      cacheWrite += stepCacheWrite
      const ctxSize = stepIn + stepCacheRead + stepCacheWrite
      if (ctxSize > maxContext) maxContext = ctxSize

      const msgObj = asRecord(data.message)
      const txt = extractText(msgObj?.content ?? data.content).trim()
      if (txt !== '') {
        if (recentLimit > 0) {
          recentAssistant.push(redactDiagnosticText(txt.slice(0, 220)))
          if (recentAssistant.length > recentLimit) recentAssistant.shift()
        }
        // V5 smell: user-facing assistant reply exposes internal mtr-/dsp-/session- IDs
        if ((isPrimaryLobby || isMatterSession || delegationDepth === 0) && header.origin !== 'subagent') {
          const leakedIds = [...new Set([...txt.matchAll(INTERNAL_ID_LEAK_RE)].map(m => m[0]))]
          if (leakedIds.length > 0) {
            addSmell('v5-lobby-internal-id-leak', 'warn', `Assistant output exposed internal ID(s): ${leakedIds.join(', ')}`)
          }
        }
        // V5 smell: financial numbers computed without `cabinet_calc`
        if (headerPreset === 'cabinet-sealed' && !currentTurnSawCabinetCalc && FINANCIAL_CALC_FIGURE_RE.test(txt)) {
          addSmell('v5-skipped-cabinet-calc', 'warn', 'Sealed advisor output financial figures without calling cabinet_calc in this turn')
        } else if (
          headerPreset === 'cabinet-general'
          && currentTurnDispatchedSealed
          && !currentTurnSawDispatchResult
          && FINANCIAL_CALC_FIGURE_RE.test(txt)
        ) {
          addSmell('v5-skipped-cabinet-calc', 'warn', 'Coordinator estimated/wrote financial figures in acknowledgement before cabinet_calc specialist result arrived')
        }
        if (isMatterSession) {
          checkSiblingMatterLeak(txt, 'Matter assistant message')
        }
      }
      continue
    }

    if (type === 'step/end') {
      if (lastTurn !== data.turn) {
        turns += 1
        lastTurn = data.turn
      }
      steps += 1
      openStep = null
      continue
    }

    if (type === 'tool/call') {
      toolCalls += 1
      const callId = stringOrEmpty(data.callId ?? data.id)
      const name = stringOrEmpty(data.name)
      const args = parseArgsObject(data.arguments)
      if (callId !== '') {
        pendingTools.set(callId, { time: t ?? 0, name, args })
      }
      if (name === 'write' || name === 'edit') {
        const target = stringOrEmpty(args.file_path ?? args.path)
        if (MEMORY_PROTECTED_RE.test(target)) {
          addSmell('memory-raw-fs-attempt', 'warn', `Model attempted raw ${name} on protected memory file "${target}" instead of remember_preference`)
        }
        if (
          DELIVERABLES_PATH_RE.test(target)
          && !currentTurnSawFileInput
          && currentTurnHumanText !== ''
          && currentTurnHumanText.length < 40
          && !/报告|汇报|纪要|交付|方案|起草|整理|分析|总结|文档|写入|文件|备忘|表格|memo|report|draft|deliverable/i.test(currentTurnHumanText)
        ) {
          addSmell('l0-overwrite-or-effort-miss', 'warn', `Casual short turn ("${currentTurnHumanText.slice(0, 30)}") wrote under deliverables/ without file inputs`)
        }
      }
      if (name === 'cabinet_open_matter') {
        if (isMatterSession) {
          addSmell('v5-matter-nested-open', 'error', 'Dedicated Matter thread attempted nested `cabinet_open_matter` call')
        }
        const title = typeof args.title === 'string' ? args.title.trim() : ''
        const brief = typeof args.brief === 'string' ? args.brief.trim() : ''
        const contextFiles = Array.isArray(args.contextFiles)
          ? args.contextFiles.filter((f): f is string => typeof f === 'string' && f.trim() !== '')
          : []
        const entry: OpenMatterCallTrace = { callId, turn: data.turn ?? turns, title, brief, contextFiles }
        openMatterCalls.push(entry)
        if (callId !== '') openMatterIdxByCallId.set(callId, openMatterCalls.length - 1)
      }
      if (name === 'cabinet_ask') {
        const toSeat = typeof args.to === 'string' ? args.to.trim() : ''
        const taskTitle = typeof args.title === 'string' ? args.title : ''
        const taskBrief = typeof args.brief === 'string' ? args.brief : ''
        if (isPrimaryLobby) {
          addSmell('v5-lobby-cabinet-ask', 'warn', `Primary Lobby called cabinet_ask(to="${toSeat}") directly instead of isolating via cabinet_open_matter`)
        }
        if (isMatterSession && taskBrief) {
          checkSiblingMatterLeak(taskBrief, `cabinet_ask(to="${toSeat}") brief`)
        }
        const targetPreset = options.seatPresetsById?.get(toSeat)
        if (targetPreset === 'cabinet-sealed' || FINANCE_TASK_HINT_RE.test(`${taskTitle} ${taskBrief}`)) {
          currentTurnDispatchedSealed = true
        }
      }
      continue
    }

    if (type === 'tool/result') {
      const msg = asRecord(data.message) ?? {}
      const msgSource = asRecord(msg.source)
      const callId = stringOrEmpty(msgSource?.callId ?? msg.toolCallId ?? data.callId)
      const isError = msg.isError === true || data.isError === true
      if (isError) toolErrors += 1
      if (callId !== '' && pendingTools.has(callId)) {
        const started = pendingTools.get(callId)
        pendingTools.delete(callId)
        if (started !== undefined && t !== null && started.time > 0) {
          toolMs += Math.max(0, t - started.time)
        }
        if (started?.name === 'cabinet_calc' && !isError) {
          currentTurnSawCabinetCalc = true
        }
        if (started?.name === 'cabinet_open_matter' && !isError) {
          const txt = extractText(msg.content ?? data)
          const sidMatch = /\bsessionId=([A-Za-z0-9_-]+)/.exec(txt)
          const mtrMatch = /\bmatterId=([A-Za-z0-9_-]+)/.exec(txt)
          if (sidMatch?.[1]) linkedSessionIds.add(sidMatch[1])
          const idx = openMatterIdxByCallId.get(callId)
          const callEntry = idx !== undefined ? openMatterCalls[idx] : undefined
          if (callEntry !== undefined) {
            if (mtrMatch?.[1]) callEntry.matterId = mtrMatch[1]
            if (sidMatch?.[1]) callEntry.sessionId = sidMatch[1]
          }
        }
      }
      continue
    }

    if (type === 'turn/end') {
      pendingTools.clear()
      continue
    }

    if (type === 'approval/asked') {
      const id = stringOrEmpty(data.id)
      if (id !== '') {
        approvals.set(id, {
          id,
          toolName: stringOrEmpty(data.toolName) || 'unknown',
          time: t,
          decided: false,
        })
      }
      continue
    }

    if (type === 'approval/decided') {
      const id = stringOrEmpty(data.id)
      const rec = approvals.get(id)
      const outcome = stringOrEmpty(data.outcome)
      if (rec !== undefined) {
        rec.decided = true
        rec.outcome = outcome
      } else if (id !== '') {
        approvals.set(id, { id, toolName: 'unknown', time: t, decided: true, outcome })
      }
      continue
    }

    if (type === 'command/run') {
      const cid = stringOrEmpty(data.commandId)
      if (cid !== '') {
        openCommands.set(cid, {
          name: stringOrEmpty(data.name),
          ...(typeof data.args === 'string' ? { args: data.args } : {}),
          startedAt: t,
        })
      }
      continue
    }

    if (type === 'command/done') {
      const cid = stringOrEmpty(data.commandId)
      const opened = openCommands.get(cid)
      openCommands.delete(cid)
      commands.push({
        commandId: cid,
        name: opened?.name ?? 'unknown',
        ...(opened?.args !== undefined ? { args: opened.args } : {}),
        kind: stringOrEmpty(data.kind) || 'unknown',
        durationMs: opened?.startedAt !== null && opened?.startedAt !== undefined && t !== null ? Math.max(0, t - opened.startedAt) : null,
      })
      continue
    }

    if (ev.ignorable === true && type.startsWith('plugin:cabinet/')) {
      pluginTraces.push({
        type,
        seq: typeof ev.seq === 'number' ? ev.seq : null,
        time: t,
        data,
      })
      if (type === 'plugin:cabinet/dispatch') {
        if (typeof data.toSessionId === 'string' && data.toSessionId !== '') {
          linkedSessionIds.add(data.toSessionId)
        }
        if (typeof data.dispatchId === 'string' && data.dispatchId !== '') {
          linkedDispatchIds.add(data.dispatchId)
        }
        if (data.phase === 'circuit_break') {
          addSmell('dispatch-anomaly', 'error', `Auto-wakeup circuit breaker triggered on ${stringOrEmpty(data.dispatchId)} (${stringOrEmpty(data.reason)})`)
        } else if (data.phase === 'busy') {
          addSmell('dispatch-anomaly', 'warn', `cabinet_ask rejected busy_with_user for ${stringOrEmpty(data.toSeatId)} (${stringOrEmpty(data.reason)})`)
        } else if (data.phase === 'interrupted') {
          addSmell('dispatch-anomaly', 'warn', `Interrupted dispatch ${stringOrEmpty(data.dispatchId)} survived restart`)
        }
      }
      if (type === 'plugin:cabinet/effort-override' && isPrimaryLobby) {
        if (data.reason === 'explicit_user_choice' || data.reason === 'model_off') {
          sawIntentionalHighEffort = true
        } else if (data.applied === false) {
          addSmell('l0-overwrite-or-effort-miss', 'warn', `Primary seat effort override did not apply (${stringOrEmpty(data.reason)})`)
        }
      }
      if (type === 'plugin:cabinet/circuit-breaker') {
        const stage = stringOrEmpty(data.stage) || 'unknown'
        const code = stringOrEmpty(data.code) || 'unknown'
        const detail = stringOrEmpty(data.reason)
        const sev = stage === 'stage2_reject' ? 'error' : 'warn'
        addSmell(
          'cabinet-circuit-breaker-tripped',
          sev,
          `Ring-2 circuit breaker ${stage} (${code}${detail !== '' ? `: ${detail}` : ''})`,
        )
      }
    }
  }

  // Intra-session Clean Handoff cross-contamination check across sibling `cabinet_open_matter` calls
  for (let i = 0; i < openMatterCalls.length; i += 1) {
    const a = openMatterCalls[i]
    if (a === undefined) continue
    const aTitleLower = a.title.toLowerCase()
    const aBriefLower = a.brief.toLowerCase()
    for (let j = 0; j < openMatterCalls.length; j += 1) {
      if (i === j) continue
      const b = openMatterCalls[j]
      if (b === undefined) continue
      if (b.matterId && aBriefLower.includes(b.matterId.toLowerCase())) {
        addSmell('v5-clean-handoff-leak', 'error', `cabinet_open_matter("${a.title}") brief leaked sibling matterId "${b.matterId}"`)
      }
      const bCore = coreMatterTitle(b.title)
      const candidates = [b.title, bCore].filter(t => t.length >= 4 && !aTitleLower.includes(t.toLowerCase()))
      const hit = candidates.find(t => aBriefLower.includes(t.toLowerCase()))
      if (hit !== undefined) {
        addSmell('v5-clean-handoff-leak', 'error', `cabinet_open_matter("${a.title}") brief contaminated by sibling matter "${b.title}" (matched "${hit}")`)
      }
      const bTitleTokens = new Set(
        [b.title.toLowerCase(), bCore.toLowerCase(), ...b.title.toLowerCase().split(/\s+/)].filter(s => s.length >= 4),
      )
      for (const file of a.contextFiles) {
        for (const stem of fileStemTokens(file)) {
          const matchesB = [...bTitleTokens].some(tok => tok.includes(stem) || stem.includes(tok))
          const matchesA = aTitleLower.includes(stem)
          if (matchesB && !matchesA) {
            addSmell('v5-clean-handoff-leak', 'error', `cabinet_open_matter("${a.title}") contextFiles included sibling file "${file}" belonging to "${b.title}"`)
          }
        }
      }
    }
  }

  // Post-loop V3 smell evaluations
  if (driftHeaderCount > 0) {
    addSmell('b8-header-drift', 'warn', `Frozen system header drifted (${requestHeaderCount} request/header events, ${driftHeaderCount} non-resume changes — Prompt Cache risk)`)
  }
  if (leakedMarkers.length > 0) {
    addSmell('context-leak', 'error', `Dev repository instructions/skills leaked into session context: ${leakedMarkers.join(', ')}`)
  }
  if (isPrimaryLobby && lastReasoningEffort === 'high' && !sawIntentionalHighEffort) {
    addSmell('l0-overwrite-or-effort-miss', 'warn', 'Primary seat ran at reasoningEffort=high without explicit user choice or effort-override skip trace')
  }
  for (const app of approvals.values()) {
    if (!app.decided) {
      addSmell('dispatch-anomaly', 'warn', `Unresolved approval "${app.id}" on tool "${app.toolName}"`)
    }
  }

  const totalInput = inTok + cacheRead + cacheWrite
  const cacheHitRate = totalInput > 0 ? Number(((cacheRead / totalInput) * 100).toFixed(1)) : 0
  const wallClockMs = firstEventAt !== null && lastEventAt !== null ? Math.max(0, lastEventAt - firstEventAt) : 0

  return {
    session: {
      id: headerSessionId,
      cwd: stringOrEmpty(header.cwd),
      preset: headerPreset,
      createdAt: toEpochMs(header.createdAt),
      parentSession: header.parentSession ? stringOrEmpty(header.parentSession) : '',
      delegationDepth,
      ...(options.seatId !== undefined ? { seatId: options.seatId } : {}),
      ...(options.seatDisplayName !== undefined ? { seatDisplayName: options.seatDisplayName } : {}),
      ...(isPrimaryLobby ? { isPrimary: true } : {}),
      ...(isMatterSession ? { isMatter: true } : {}),
      ...(options.matterId !== undefined ? { matterId: options.matterId } : {}),
      ...(options.matterTitle !== undefined ? { matterTitle: options.matterTitle } : {}),
    },
    totalEvents: effective.length,
    turns,
    timeWindow: { firstEventAt, lastEventAt, wallClockMs },
    stats: {
      steps,
      llmMs,
      toolMs,
      ttftMs,
      ttftSteps,
      decodeMs,
      decodeTokens,
      toolCalls,
      toolErrors,
      inTok,
      outTok,
      cacheRead,
      cacheWrite,
      cacheHitRate,
      maxContext,
      requestHeaderCount,
      reasoningEffort: lastReasoningEffort,
    },
    commands,
    approvals: [...approvals.values()],
    pluginTraces,
    openMatterCalls,
    linkedSessionIds: [...linkedSessionIds],
    linkedDispatchIds: [...linkedDispatchIds],
    recentAssistant,
    smells,
  }
}

/**
 * Reconstruct the V3 + V5 multi-seat federated diagnostic report across primary + specialist roots +
 * dedicated Matter threads (`matters.json`) + spawned/forked subagents.
 */
export function summarizeCabinetFederation({
  rootSessionId,
  rootSessionIds = [],
  sessionsById,
  manifest,
  dispatches = [],
  matters = [],
  hostLogs = [],
  ifcAudit = [],
}: {
  readonly rootSessionId: string
  readonly rootSessionIds?: readonly string[]
  readonly sessionsById: Map<string, readonly Record<string, unknown>[]>
  readonly manifest?: { readonly seats?: readonly CabinetManifestSeat[] }
  readonly dispatches?: readonly Record<string, unknown>[]
  readonly matters?: readonly Record<string, unknown>[]
  readonly hostLogs?: readonly { readonly ts?: string; readonly level?: string; readonly name?: string; readonly message?: string }[]
  readonly ifcAudit?: readonly Record<string, unknown>[]
}): CabinetFederationReport {
  const seats = manifest?.seats ?? []
  const seatBySid = new Map<string, CabinetManifestSeat>()
  const seatById = new Map<string, CabinetManifestSeat>()
  const seatPresetsById = new Map<string, string>()
  for (const s of seats) {
    seatById.set(s.id, s)
    seatPresetsById.set(s.id, s.preset)
    if (typeof s.currentSessionId === 'string' && s.currentSessionId !== '') {
      seatBySid.set(s.currentSessionId, s)
    }
  }
  const primarySeat = seats.find(s => s.primary === true) ?? seats[0]
  // Dirty `matters.json` (null / primitives / arrays) must never reach a `.sessionId` read (BUG-164).
  const safeMatters = sanitizeMatters(matters)

  // V5 Matter indexes + subagent seat bindings
  const mattersBySessionId = new Map<string, Record<string, unknown>>()
  const mattersByOrigin = new Map<string, Record<string, unknown>[]>()
  const subagentSeatByChildId = new Map<string, { readonly seatId: string; readonly matterId?: string; readonly matterTitle?: string }>()
  for (const m of safeMatters) {
    if (typeof m.sessionId === 'string' && m.sessionId !== '') {
      mattersBySessionId.set(m.sessionId, m)
    }
    if (typeof m.originSessionId === 'string' && m.originSessionId !== '') {
      const list = mattersByOrigin.get(m.originSessionId) ?? []
      list.push(m)
      mattersByOrigin.set(m.originSessionId, list)
    }
    const specChildren = asRecord(m.specialistChildren)
    if (specChildren !== undefined) {
      for (const [seatId, childSid] of Object.entries(specChildren)) {
        if (typeof childSid === 'string' && childSid !== '') {
          const mId = optString(m.matterId)
          const mTitle = optString(m.title)
          subagentSeatByChildId.set(childSid, {
            seatId,
            ...(mId !== undefined ? { matterId: mId } : {}),
            ...(mTitle !== undefined ? { matterTitle: mTitle } : {}),
          })
        }
      }
    }
  }
  for (const d of dispatches) {
    if (typeof d.childSessionId === 'string' && d.childSessionId !== '' && typeof d.toSeatId === 'string') {
      if (!subagentSeatByChildId.has(d.childSessionId)) {
        const dMatterId = optString(d.matterId)
        subagentSeatByChildId.set(d.childSessionId, {
          seatId: d.toSeatId,
          ...(dMatterId !== undefined ? { matterId: dMatterId } : {}),
        })
      }
    }
  }

  const siblingMatters: SiblingMatterRef[] = safeMatters
    .filter((m): m is Record<string, unknown> & { title: string } => typeof m.title === 'string' && m.title.trim() !== '')
    .map((m) => {
      const mId = optString(m.matterId)
      const sId = optString(m.sessionId)
      return {
        ...(mId !== undefined ? { matterId: mId } : {}),
        title: m.title,
        ...(sId !== undefined ? { sessionId: sId } : {}),
      }
    })

  // Build parent -> children map from available sessions in the same workspace bucket
  const childrenByParent = new Map<string, string[]>()
  for (const [sid, recs] of sessionsById.entries()) {
    const hdr = recs.find(r => r.type === 'session')
    const hdrData = asRecord(hdr?.data)
    const parent = stringOrEmpty(hdr?.parentSession ?? hdrData?.parentSession)
    if (parent !== '') {
      const list = childrenByParent.get(parent) ?? []
      list.push(sid)
      childrenByParent.set(parent, list)
    }
  }

  // BFS discovery: every seed root -> subagent descendants + linked specialist roots + V5 Matters.
  // A single root silently dropped every matter opened from a `+ 新会话` topic thread, so the
  // cabinet federation mode passes one root per workspace entry point (BUG-132).
  const roots = [rootSessionId, ...rootSessionIds]
    .filter((sid): sid is string => typeof sid === 'string' && sid !== '')
    .filter((sid, index, all) => all.indexOf(sid) === index)
  const orderedIds: string[] = []
  const visited = new Set<string>()
  const summariesById = new Map<string, SessionDiagnosisSummary>()
  const queue = roots.map(sid => ({ sid, ownOnly: false }))

  while (queue.length > 0) {
    const item = queue.shift()
    if (!item || visited.has(item.sid) || !sessionsById.has(item.sid)) continue
    visited.add(item.sid)
    orderedIds.push(item.sid)

    const matter = mattersBySessionId.get(item.sid)
    const subBinding = subagentSeatByChildId.get(item.sid)
    const seat = seatBySid.get(item.sid) ?? (subBinding ? seatById.get(subBinding.seatId) : undefined)
    const isMatter = matter !== undefined
    const isPrimary = !isMatter && subBinding === undefined && seat !== undefined && primarySeat?.id === seat.id

    const matterIdVal = matter !== undefined ? optString(matter.matterId) : subBinding?.matterId
    const matterTitleVal = matter !== undefined ? optString(matter.title) : undefined
    const summary = summarizeCabinetSession(sessionsById.get(item.sid) ?? [], {
      ownOnly: item.ownOnly,
      ...(seat !== undefined
        ? {
          seatId: seat.id,
          seatDisplayName: seat.displayName,
        }
        : subBinding
          ? { seatId: subBinding.seatId }
          : {}),
      isPrimary,
      isMatter,
      ...(matterIdVal !== undefined ? { matterId: matterIdVal } : {}),
      ...(matterTitleVal !== undefined ? { matterTitle: matterTitleVal } : {}),
      siblingMatters,
      seatPresetsById,
    })
    summariesById.set(item.sid, summary)

    // 1. Subagent / fork descendants
    for (const childId of childrenByParent.get(item.sid) ?? []) {
      if (!visited.has(childId)) queue.push({ sid: childId, ownOnly: true })
    }
    // 2. Specialist / Matter sessions linked by traces & cabinet_open_matter tool results
    for (const linkedSid of summary.linkedSessionIds) {
      if (!visited.has(linkedSid) && sessionsById.has(linkedSid)) {
        queue.push({ sid: linkedSid, ownOnly: false })
      }
    }
    // 3. V5 Matters opened from this session
    for (const m of mattersByOrigin.get(item.sid) ?? []) {
      if (typeof m.sessionId === 'string' && !visited.has(m.sessionId) && sessionsById.has(m.sessionId)) {
        queue.push({ sid: m.sessionId, ownOnly: false })
      }
    }
    // 4. V5 specialistChildren bound to this Matter
    const specChildren = asRecord(matter?.specialistChildren)
    if (specChildren !== undefined) {
      for (const childSid of Object.values(specChildren)) {
        if (typeof childSid === 'string' && !visited.has(childSid) && sessionsById.has(childSid)) {
          queue.push({ sid: childSid, ownOnly: false })
        }
      }
    }
    // 5. Specialist sessions linked by dispatches.json
    for (const d of dispatches) {
      const fromMatches = d.fromSessionId === item.sid || (matter !== undefined && d.matterId === matter.matterId)
      if (!fromMatches) continue
      for (const targetSid of [d.toSessionId, d.childSessionId]) {
        if (typeof targetSid === 'string' && !visited.has(targetSid) && sessionsById.has(targetSid)) {
          queue.push({ sid: targetSid, ownOnly: false })
        }
      }
    }
  }

  // Aggregate metrics & global time window
  let firstEventAt: number | null = null
  let lastEventAt: number | null = null
  const totals = {
    sessions: orderedIds.length,
    matters: 0,
    turns: 0,
    steps: 0,
    llmMs: 0,
    toolMs: 0,
    ttftMs: 0,
    ttftSteps: 0,
    decodeMs: 0,
    decodeTokens: 0,
    wallClockMs: 0,
    toolCalls: 0,
    toolErrors: 0,
    inTok: 0,
    outTok: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cacheHitRate: 0,
    maxContext: 0,
  }
  const allSmells: SessionSmell[] = []
  const allCommands: SessionCommandTrace[] = []
  const allPluginTraces: SessionPluginTrace[] = []
  const sessions: SessionDiagnosisSummary[] = []

  for (const sid of orderedIds) {
    const s = summariesById.get(sid)
    if (!s) continue
    sessions.push(s)
    totals.turns += s.turns
    totals.steps += s.stats.steps
    totals.llmMs += s.stats.llmMs
    totals.toolMs += s.stats.toolMs
    totals.ttftMs += s.stats.ttftMs
    totals.ttftSteps += s.stats.ttftSteps
    totals.decodeMs += s.stats.decodeMs
    totals.decodeTokens += s.stats.decodeTokens
    totals.toolCalls += s.stats.toolCalls
    totals.toolErrors += s.stats.toolErrors
    totals.inTok += s.stats.inTok
    totals.outTok += s.stats.outTok
    totals.cacheRead += s.stats.cacheRead
    totals.cacheWrite += s.stats.cacheWrite
    if (s.stats.maxContext > totals.maxContext) totals.maxContext = s.stats.maxContext
    if (s.timeWindow.firstEventAt !== null && (firstEventAt === null || s.timeWindow.firstEventAt < firstEventAt)) {
      firstEventAt = s.timeWindow.firstEventAt
    }
    if (s.timeWindow.lastEventAt !== null && (lastEventAt === null || s.timeWindow.lastEventAt > lastEventAt)) {
      lastEventAt = s.timeWindow.lastEventAt
    }
    const label = s.session.seatId ?? (s.session.matterId ? `matter:${s.session.matterId}` : s.session.id)
    for (const sm of s.smells) allSmells.push({ sessionId: sid, seatId: label, ...sm })
    for (const cmd of s.commands) allCommands.push({ sessionId: sid, seatId: label, ...cmd })
    for (const tr of s.pluginTraces) allPluginTraces.push({ sessionId: sid, seatId: label, ...tr })
  }

  const totalInput = totals.inTok + totals.cacheRead + totals.cacheWrite
  totals.cacheHitRate = totalInput > 0 ? Number(((totals.cacheRead / totalInput) * 100).toFixed(1)) : 0
  totals.wallClockMs = firstEventAt !== null && lastEventAt !== null ? Math.max(0, lastEventAt - firstEventAt) : 0

  // Correlate V5 Matters belonging to any session in this federation
  const relevantMatters = safeMatters.filter(
    m => (typeof m.originSessionId === 'string' && visited.has(m.originSessionId))
      || (typeof m.sessionId === 'string' && visited.has(m.sessionId)),
  )
  totals.matters = relevantMatters.length

  // BUG-125/132: the audit surface has to see the same lies the Lobby was showing — a matter
  // declared delivered over a draft, a delivery with no files, a summary that is a fragment.
  for (const m of relevantMatters) {
    const label = `matter:${stringOrEmpty(m.matterId)}`
    const dirs = Array.isArray(m.deliverableDirs) ? m.deliverableDirs.length : 0
    if (m.status === 'delivered' && (m.deliverableState === 'draft' || m.deliverableState === 'review')) {
      allSmells.push({
        sessionId: stringOrEmpty(m.sessionId),
        seatId: label,
        code: 'matter-delivered-contradicts-contract',
        severity: 'warn',
        detail: `"${stringOrEmpty(m.title)}" says delivered but its deliverable declares ${stringOrEmpty(m.deliverableState)}`,
      })
    }
    if (m.status === 'delivered' && dirs === 0) {
      allSmells.push({
        sessionId: stringOrEmpty(m.sessionId),
        seatId: label,
        code: 'matter-delivered-without-deliverables',
        severity: 'warn',
        detail: `"${stringOrEmpty(m.title)}" says delivered but declares no deliverable directory`,
      })
    }
    const summary = typeof m.summary === 'string' ? m.summary.trim() : ''
    // An absent summary is not a smell (most matters never carry one); a present-but-fragment one is.
    if (summary !== '' && (/[：:]$/u.test(summary) || summary.startsWith('>'))) {
      allSmells.push({
        sessionId: stringOrEmpty(m.sessionId),
        seatId: label,
        code: 'matter-summary-fragment',
        severity: 'warn',
        detail: `"${stringOrEmpty(m.title)}" summary is empty, a metadata line or a cut fragment: "${summary.slice(0, 60)}"`,
      })
    }
  }

  // Correlate dispatches belonging to any session in this federation
  const relevantDispatches = dispatches.filter(
    d => (typeof d.fromSessionId === 'string' && visited.has(d.fromSessionId))
      || (typeof d.toSessionId === 'string' && visited.has(d.toSessionId))
      || (typeof d.childSessionId === 'string' && visited.has(d.childSessionId)),
  )
  for (const d of relevantDispatches) {
    if (d.status === 'interrupted') {
      allSmells.push({
        sessionId: stringOrEmpty(d.fromSessionId) || rootSessionId,
        seatId: stringOrEmpty(d.toSeatId) || 'unknown',
        code: 'dispatch-anomaly',
        severity: 'warn',
        detail: `Dispatch ${stringOrEmpty(d.dispatchId)} ("${stringOrEmpty(d.title)}") is marked interrupted`,
      })
    }
  }

  // Time-window correlate host logs and IFC audit entries (±5s margin around session window)
  const winStart = firstEventAt !== null ? firstEventAt - 5_000 : null
  const winEnd = lastEventAt !== null ? lastEventAt + 5_000 : null
  const inWindow = (tsRaw: unknown): boolean => {
    const ms = toEpochMs(tsRaw)
    if (ms === null || winStart === null || winEnd === null) return true
    return ms >= winStart && ms <= winEnd
  }

  const matchedHostLogs: HostLogEntrySummary[] = hostLogs
    .filter(e => inWindow(e.ts))
    .slice(-40)
    .map(e => ({
      ts: e.ts ?? '',
      level: e.level ?? 'info',
      name: e.name ?? '',
      message: redactDiagnosticText(e.message ?? ''),
    }))

  const matchedIfcAudit = ifcAudit
    .filter(e => (typeof e.sessionId === 'string' && visited.has(e.sessionId)) || inWindow(e.timestamp))
    .slice(-30)

  return {
    mode: 'cabinet-federation',
    rootSessionId,
    rootSessionIds: roots,
    timeWindow: { firstEventAt, lastEventAt, wallClockMs: totals.wallClockMs },
    totals,
    sessions,
    matters: relevantMatters,
    dispatches: relevantDispatches,
    commands: allCommands,
    pluginTraces: allPluginTraces,
    ifcAudit: matchedIfcAudit,
    hostLogs: matchedHostLogs,
    smells: allSmells,
  }
}

function isFederationReport(report: SessionDiagnosisSummary | CabinetFederationReport): report is CabinetFederationReport {
  return 'mode' in report && report.mode === 'cabinet-federation'
}

/** Format a single-session or federated diagnostic object into readable CLI text. */
export function formatDiagnosisText(report: SessionDiagnosisSummary | CabinetFederationReport): string {
  const lines: string[] = []
  if (isFederationReport(report)) {
    const t = report.totals
    const rootList = report.rootSessionIds.length > 0 ? report.rootSessionIds : [report.rootSessionId]
    lines.push(`=== Cabinet Federated Diagnosis (roots=${rootList.length}) ===`)
    if (rootList.length > 1) lines.push(`ROOTS: ${rootList.join(', ')}`)
    lines.push(
      `TOTAL: sessions=${t.sessions} matters=${t.matters} turns=${t.turns} steps=${t.steps} tools=${t.toolCalls} (err=${t.toolErrors}) `
      + `llmMs=${t.llmMs} toolMs=${t.toolMs} ttftMs=${t.ttftMs} wallMs=${t.wallClockMs} `
      + `inTok=${t.inTok} outTok=${t.outTok} cacheRead=${t.cacheRead} cacheHit=${t.cacheHitRate}% maxCtx=${t.maxContext}`,
    )
    lines.push('--- Per-Seat / Session Breakdown ---')
    for (const s of report.sessions) {
      const baseLabel = s.session.seatId ? `${s.session.seatId} (${s.session.seatDisplayName ?? ''})` : s.session.id
      const label = s.session.isMatter
        ? `matter:${s.session.matterId ?? s.session.id} "${s.session.matterTitle ?? ''}"`
        : (s.session.matterId ? `${baseLabel} [${s.session.matterId}]` : baseLabel)
      const st = s.stats
      lines.push(
        `- ${label} [${s.session.preset || 'unknown'}] sid=${s.session.id}: `
        + `turns=${s.turns} steps=${st.steps} tools=${st.toolCalls}/${st.toolErrors}err `
        + `in=${st.inTok} out=${st.outTok} cacheHit=${st.cacheHitRate}% hdrs=${st.requestHeaderCount}`
        + (st.reasoningEffort ? ` effort=${st.reasoningEffort}` : ''),
      )
    }
    const matters = report.matters
    if (matters.length > 0) {
      lines.push(`--- Matters (${matters.length}) ---`)
      for (const m of matters) {
        const spec = asRecord(m.specialistChildren)
        const childCount = spec !== undefined ? Object.keys(spec).length : 0
        const dlvCount = Array.isArray(m.deliverableDirs) ? m.deliverableDirs.length : 0
        lines.push(`- [${stringOrEmpty(m.status)}] ${stringOrEmpty(m.matterId)} "${stringOrEmpty(m.title)}" sid=${stringOrEmpty(m.sessionId)} children=${childCount} deliverables=${dlvCount}`)
      }
    }
    if (report.dispatches.length > 0) {
      lines.push(`--- Dispatches (${report.dispatches.length}) ---`)
      for (const d of report.dispatches) {
        const matterPart = typeof d.matterId === 'string' && d.matterId !== '' ? ` matter=${d.matterId}` : ''
        const reasonPart = typeof d.reason === 'string' && d.reason !== '' ? ` (${d.reason})` : ''
        lines.push(`- [${stringOrEmpty(d.status)}] ${stringOrEmpty(d.dispatchId)} ${stringOrEmpty(d.fromSeatId)}->${stringOrEmpty(d.toSeatId)} "${stringOrEmpty(d.title)}"${matterPart}${reasonPart}`)
      }
    }
  } else {
    const s = report
    const st = s.stats
    lines.push(`=== Cabinet Session Diagnosis (${s.session.id}) ===`)
    lines.push(
      `preset=${s.session.preset || 'unknown'} turns=${s.turns} steps=${st.steps} tools=${st.toolCalls} (err=${st.toolErrors}) `
      + `llmMs=${st.llmMs} toolMs=${st.toolMs} ttftMs=${st.ttftMs} wallMs=${s.timeWindow.wallClockMs} `
      + `inTok=${st.inTok} outTok=${st.outTok} cacheRead=${st.cacheRead} cacheHit=${st.cacheHitRate}% maxCtx=${st.maxContext} hdrs=${st.requestHeaderCount}`,
    )
  }

  const traces = report.pluginTraces
  if (traces.length > 0) {
    lines.push(`--- Native Plugin Traces (${traces.length}) ---`)
    for (const tr of traces.slice(-25)) {
      lines.push(`- ${tr.type}${tr.seatId ? ` [${tr.seatId}]` : ''}: ${redactDiagnosticText(JSON.stringify(tr.data)).slice(0, 180)}`)
    }
  }
  const cmds = report.commands
  if (cmds.length > 0) {
    lines.push(`--- Native Commands (${cmds.length}) ---`)
    for (const c of cmds) {
      lines.push(`- /${c.name}${c.args ? ` ${c.args}` : ''} -> ${c.kind}${c.durationMs !== null ? ` (${c.durationMs}ms)` : ''}`)
    }
  }
  const smells = report.smells
  lines.push(`--- Diagnostic Smells (${smells.length}) ---`)
  if (smells.length === 0) {
    lines.push('- none (clean)')
  } else {
    for (const sm of smells) {
      lines.push(`- [${sm.severity}] ${sm.code}${sm.seatId ? ` (${sm.seatId})` : ''}: ${sm.detail}`)
    }
  }
  const logs = report.hostLogs ?? []
  if (logs.length > 0) {
    lines.push(`--- Correlated Host Logs (${logs.length}) ---`)
    for (const l of logs.slice(-15)) {
      lines.push(`- ${l.ts} [${l.level}] ${l.name}: ${l.message}`)
    }
  }
  return lines.join('\n')
}
