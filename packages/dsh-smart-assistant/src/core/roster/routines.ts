/**
 * Declarative Routine specs stored at `<cabinetHome>/shared/routines.json` (V4-S3).
 *
 * Pure domain model & atomic JSON persistence (zero DSH imports, zero hardcoded showcase seat IDs).
 * Host `cabinet-roster` projects enabled `schedule` routines onto native `ctx.schedule`, maps
 * `desk-inbox` routines onto `DeskInboxWatcher`, and exposes `/routine` via native `ctx.commands`.
 *
 * @module src/core/roster/routines
 */
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import { escaped, type ReadResult } from '../safety/result.ts'
import type {
  RoutineScheduleSpec,
  RoutineSpec,
  RoutineTriggerKind,
  RoutineTriggerRecord,
} from '../types.ts'

export type {
  RoutineScheduleSpec,
  RoutineSpec,
  RoutineTriggerKind,
  RoutineTriggerRecord,
} from '../types.ts'

export const ROUTINES_RELATIVE_PATH = join('shared', 'routines.json')
const VALID_TRIGGERS = new Set<RoutineTriggerKind>(['schedule', 'desk-inbox', 'manual'])
const ROUTINE_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/u

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const VALID_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/u
const FIVE_FIELD_CRON_RE = /^[\d*\/,\-]+(?:\s+[\d*\/,\-]+){4}$/u
const IANA_TIME_ZONE_RE = /^[A-Za-z][A-Za-z0-9_+.-]*(?:\/[A-Za-z0-9_+.-]+)+$/u

/** Normalize `HH:mm` into `HH:mm:ss` required by `@deepseek-ai/dsh-schedule` (`localClockTime`). */
export function normalizeClockTime(raw: string): string {
  return /^([01]\d|2[0-3]):[0-5]\d$/u.test(raw) ? `${raw}:00` : raw
}

function isValidTimeZone(tz: string): boolean {
  // BUG-861: mirror DSH's canonicalizeTimeZone acceptance — UTC or an IANA Area/Location name.
  // Intl alone also accepts abbreviations/offsets (EST, CET, GMT, +08:00) that the scheduler rejects.
  if (tz === 'UTC') return true
  if (!IANA_TIME_ZONE_RE.test(tz)) return false
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function parseSchedule(raw: unknown): RoutineScheduleSpec | undefined {
  if (!isRecord(raw)) return undefined
  const kind = raw.kind
  if (kind !== 'daily' && kind !== 'weekly' && kind !== 'cron') return undefined
  const timeZone = typeof raw.timeZone === 'string' && raw.timeZone.trim() !== '' ? raw.timeZone.trim() : undefined
  if (timeZone !== undefined && !isValidTimeZone(timeZone)) return undefined
  if (kind === 'daily') {
    const time = typeof raw.time === 'string' ? raw.time.trim() : ''
    if (!VALID_TIME_RE.test(time)) return undefined
    return { kind, time, ...(timeZone !== undefined ? { timeZone } : {}) }
  }
  if (kind === 'weekly') {
    const time = typeof raw.time === 'string' ? raw.time.trim() : ''
    if (!VALID_TIME_RE.test(time) || !Array.isArray(raw.weekdays) || raw.weekdays.length === 0) return undefined
    const weekdays: number[] = []
    const seen = new Set<number>()
    for (const n of raw.weekdays) {
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 7) return undefined
      if (!seen.has(n)) { seen.add(n); weekdays.push(n) }
    }
    return { kind, time, weekdays, ...(timeZone !== undefined ? { timeZone } : {}) }
  }
  const expression = typeof raw.expression === 'string' ? raw.expression.trim() : ''
  if (!FIVE_FIELD_CRON_RE.test(expression)) return undefined
  return { kind, expression, ...(timeZone !== undefined ? { timeZone } : {}) }
}

function parseTriggerRecord(raw: unknown): RoutineTriggerRecord | undefined {
  if (!isRecord(raw)) return undefined
  const kind = raw.kind
  if (kind !== 'schedule' && kind !== 'desk-inbox' && kind !== 'manual') return undefined
  if (typeof raw.reason !== 'string' || raw.reason.trim() === '') return undefined
  const files = Array.isArray(raw.files)
    ? raw.files.filter((f): f is string => typeof f === 'string' && f.trim() !== '').slice(0, 8)
    : undefined
  return {
    kind,
    reason: raw.reason.trim().slice(0, 240),
    at: typeof raw.at === 'string' && raw.at.trim() !== '' ? raw.at.trim() : new Date(0).toISOString(),
    ...(files !== undefined && files.length > 0 ? { files } : {}),
  }
}

/** Parse and validate one JSON/YAML routine entry into a canonical `RoutineSpec`. */
export function parseRoutineSpec(item: unknown, defaultSeatId?: string): RoutineSpec | undefined {
  if (!isRecord(item)) return undefined
  const id = typeof item.id === 'string' ? item.id.trim() : ''
  const title = typeof item.title === 'string' ? item.title.trim() : ''
  const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : ''
  const trigger = item.trigger as RoutineTriggerKind
  if (!ROUTINE_ID_RE.test(id) || title === '' || prompt === '' || !VALID_TRIGGERS.has(trigger)) return undefined
  const triggerLabel = typeof item.triggerLabel === 'string' && item.triggerLabel.trim() !== ''
    ? item.triggerLabel.trim()
    : (trigger === 'schedule' ? '定时触发' : trigger === 'desk-inbox' ? '收件箱新文件' : '手动触发')
  const sched = parseSchedule(item.schedule)
  // BUG-926: never silently strip an invalid schedule (e.g. unsupported timezone `GMT` or malformed cron).
  if (item.schedule !== undefined && sched === undefined) return undefined
  if (trigger === 'schedule' && item.enabled === true && sched === undefined) return undefined
  const resolvedSeat = typeof item.seatId === 'string' && item.seatId.trim() !== ''
    ? item.seatId.trim()
    : defaultSeatId
  return {
    id,
    title,
    ...(typeof item.description === 'string' && item.description.trim() !== '' ? { description: item.description.trim() } : {}),
    trigger,
    triggerLabel,
    ...(sched ? { schedule: sched } : {}),
    ...(resolvedSeat !== undefined && resolvedSeat !== '' ? { seatId: resolvedSeat } : {}),
    prompt,
    enabled: item.enabled === true,
    ...(typeof item.scheduleId === 'string' && item.scheduleId.trim() !== '' ? { scheduleId: item.scheduleId.trim() } : {}),
    ...(typeof item.lastRunAt === 'string' ? { lastRunAt: item.lastRunAt } : {}),
    ...(item.lastStatus === 'ok' || item.lastStatus === 'running' || item.lastStatus === 'error' ? { lastStatus: item.lastStatus } : {}),
    ...(typeof item.lastSummary === 'string' ? { lastSummary: item.lastSummary } : {}),
    ...(typeof item.sourceSessionId === 'string' && item.sourceSessionId.trim() !== ''
      ? { sourceSessionId: item.sourceSessionId.trim() }
      : {}),
    ...(typeof item.sourceQuote === 'string' && item.sourceQuote.trim() !== ''
      ? { sourceQuote: item.sourceQuote.trim().slice(0, 200) }
      : {}),
    ...(() => {
      const lastTrigger = parseTriggerRecord(item.lastTrigger)
      return lastTrigger !== undefined ? { lastTrigger } : {}
    })(),
  }
}

export function loadRoutines(dataDir: string): ReadResult<readonly RoutineSpec[]> {
  const path = join(dataDir, ROUTINES_RELATIVE_PATH)
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(path, { throwIfNoEntry: false })
  } catch (err) {
    return { kind: 'unreadable', reason: err instanceof Error ? err.message : String(err) }
  }
  if (stat === undefined) return { kind: 'ok', value: [] }
  if (stat.isSymbolicLink()) return escaped('cabinet home', ROUTINES_RELATIVE_PATH)
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (err) {
    return { kind: 'unreadable', reason: err instanceof Error ? err.message : String(err) }
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return { kind: 'corrupt', reason: 'routines.json must be a JSON array' }
    const out: RoutineSpec[] = []
    for (let i = 0; i < parsed.length; i += 1) {
      const spec = parseRoutineSpec(parsed[i])
      if (spec === undefined) {
        return { kind: 'corrupt', reason: `routines.json[${String(i)}] is invalid or has an unsupported schedule` }
      }
      out.push(spec)
    }
    return { kind: 'ok', value: out }
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
}

export function saveRoutines(dataDir: string, routines: readonly RoutineSpec[]): void {
  const loaded = loadRoutines(dataDir)
  if (loaded.kind === 'corrupt') quarantineCorruptFile(join(dataDir, ROUTINES_RELATIVE_PATH))
  else if (loaded.kind === 'escaped' || loaded.kind === 'unreadable') {
    throw new Error(`refusing to overwrite ${loaded.kind} ${ROUTINES_RELATIVE_PATH}`)
  }
  atomicWriteFileSync(join(dataDir, ROUTINES_RELATIVE_PATH), `${JSON.stringify(routines, null, 2)}\n`)
}

export function findRoutineByQuery(routines: readonly RoutineSpec[], query: string): RoutineSpec | undefined {
  const q = query.trim().toLowerCase()
  if (q === '') return undefined
  return routines.find(r => r.id.toLowerCase() === q)
    ?? routines.find(r => r.title.toLowerCase() === q)
    ?? routines.find(r => r.id.toLowerCase().includes(q) || r.title.toLowerCase().includes(q))
}

/** Live native scheduler row shape compared against a declarative {@link RoutineSpec}. */
export interface LiveRoutineScheduleRow {
  readonly title?: string
  readonly prompt?: string
  readonly kind?: string
  readonly time?: string
  readonly weekdays?: readonly number[]
  readonly expression?: string
  readonly timeZone?: string
}

/**
 * Compare two IANA time zone spellings after canonical resolution (`US/Eastern` ≡ `America/New_York`).
 *
 * @param left - First time zone identifier (defaults to `Asia/Shanghai`).
 * @param right - Second time zone identifier (defaults to `Asia/Shanghai`).
 * @returns `true` when both resolve to the same canonical IANA zone.
 */
export function sameTimeZone(left: string | undefined, right: string | undefined): boolean {
  const a = left ?? 'Asia/Shanghai'
  const b = right ?? 'Asia/Shanghai'
  if (a === b) return true
  try {
    const canonical = (zone: string): string => Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone
    return canonical(a) === canonical(b)
  } catch {
    return false
  }
}

type RoutineScheduleField = Exclude<keyof RoutineScheduleSpec, 'kind'>

/** Parse `HH:mm[:ss[.SSS]]` into milliseconds since midnight (BUG-859 numeric time comparison). */
function clockTimeToMs(raw: string): number | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?$/u.exec(raw.trim())
  if (match === null) return undefined
  const ms = (match[4] ?? '').padEnd(3, '0')
  return ((Number(match[1]) * 60 + Number(match[2])) * 60 + Number(match[3] ?? '0')) * 1000 + Number(ms)
}

const ROUTINE_SCHEDULE_FIELD_MATCHERS: {
  readonly [K in RoutineScheduleField]: (row: LiveRoutineScheduleRow, sched: RoutineScheduleSpec) => boolean
} = {
  time: (row, sched) => {
    if (row.time === undefined || row.time === '') return true
    const expectedTime = sched.time ?? ''
    const actual = clockTimeToMs(row.time)
    const expected = clockTimeToMs(expectedTime)
    if (actual !== undefined && expected !== undefined) return actual === expected
    // Fallback for any non-canonical spelling: keep the historical string normalization.
    const norm = (t: string): string => normalizeClockTime(t.replace(/\.000$/u, ''))
    return norm(row.time) === norm(expectedTime)
  },
  weekdays: (row, sched) => {
    if (row.weekdays === undefined) return true
    const a = [...new Set(row.weekdays)].sort((x, y) => x - y).join(',')
    const b = [...new Set(sched.weekdays ?? [])].sort((x, y) => x - y).join(',')
    return a === b
  },
  expression: (row, sched) => row.expression === undefined || row.expression === sched.expression,
  timeZone: (row, sched) => row.timeZone === undefined || sameTimeZone(row.timeZone, sched.timeZone),
}

function scheduleFieldsForKind(kind: RoutineScheduleSpec['kind']): readonly RoutineScheduleField[] {
  switch (kind) {
    case 'daily':
      return ['time', 'timeZone']
    case 'weekly':
      return ['time', 'weekdays', 'timeZone']
    case 'cron':
      return ['expression', 'timeZone']
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

/**
 * Decide whether a live native scheduler row still matches a declarative {@link RoutineSpec}.
 * Every optional field of {@link RoutineScheduleSpec} is accounted for via a compile-time
 * exhaustive matcher table so newly added schedule fields cannot be silently skipped.
 *
 * @param row - Live native schedule snapshot.
 * @param routine - Declarative routine specification.
 * @returns `true` when the live schedule matches the declared spec.
 */
export function routineScheduleMatchesSpec(
  row: LiveRoutineScheduleRow,
  routine: RoutineSpec,
): boolean {
  const sched = routine.schedule
  if (sched === undefined) return false
  if (row.prompt !== undefined && row.prompt !== routine.prompt) return false
  if (row.kind !== undefined && row.kind !== sched.kind) return false
  return scheduleFieldsForKind(sched.kind).every(field => ROUTINE_SCHEDULE_FIELD_MATCHERS[field](row, sched))
}

/** Convert a declarative RoutineScheduleSpec into a native DSH 0.2.2 ScheduleCreateRequest payload (without target). */
export function toRoutineSchedulePayload(routine: RoutineSpec): {
  readonly title: string
  readonly prompt: string
  readonly timing:
    | { readonly kind: 'daily'; readonly daily: { readonly time: string; readonly time_zone: string } }
    | { readonly kind: 'weekly'; readonly weekly: { readonly time: string; readonly weekdays: number[]; readonly time_zone: string } }
    | { readonly kind: 'cron'; readonly cron: { readonly expression: string; readonly time_zone: string } }
} | undefined {
  const sched = routine.schedule
  if (routine.trigger !== 'schedule' || sched === undefined) return undefined
  const timeZone = sched.timeZone ?? 'Asia/Shanghai'
  if (!isValidTimeZone(timeZone)) return undefined
  if (sched.kind === 'daily' && sched.time && VALID_TIME_RE.test(sched.time)) {
    return {
      title: `[Routine] ${routine.title}`,
      prompt: routine.prompt,
      timing: { kind: 'daily', daily: { time: normalizeClockTime(sched.time), time_zone: timeZone } },
    }
  }
  if (
    sched.kind === 'weekly'
    && sched.time && VALID_TIME_RE.test(sched.time)
    && sched.weekdays && sched.weekdays.length > 0
    && sched.weekdays.every(n => Number.isInteger(n) && n >= 1 && n <= 7)
  ) {
    return {
      title: `[Routine] ${routine.title}`,
      prompt: routine.prompt,
      timing: { kind: 'weekly', weekly: { time: normalizeClockTime(sched.time), weekdays: [...sched.weekdays], time_zone: timeZone } },
    }
  }
  if (sched.kind === 'cron' && sched.expression && FIVE_FIELD_CRON_RE.test(sched.expression)) {
    return {
      title: `[Routine] ${routine.title}`,
      prompt: routine.prompt,
      timing: { kind: 'cron', cron: { expression: sched.expression, time_zone: timeZone } },
    }
  }
  return undefined
}
