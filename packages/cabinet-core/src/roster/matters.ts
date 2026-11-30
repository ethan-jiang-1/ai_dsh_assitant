/**
 * Declarative Matter (独立专事) registry stored at `<cabinetHome>/shared/matters.json` (V5-S1).
 *
 * Pure domain model & atomic JSON persistence (zero DSH imports, zero hardcoded showcase seat IDs).
 * Each Matter owns one dedicated DSH native root session (`sessionId`) plus an optional map of
 * per-seat continuable subagent child sessions (`specialistChildren[seatId] = childSessionId`)
 * so cross-matter specialist work runs in true parallel with zero context/taint contamination.
 *
 * @module cabinet-core/roster/matters
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import type { ReadResult } from '../safety/result.ts'

/**
 * Matter lifecycle (BUG-098): `active` (dispatch running) -> `waiting_approval`
 * (a human verdict is genuinely pending) -> `turned` (someone is talking in the thread)
 * -> `delivered` (dispatch done AND deliverable directories exist) -> `archived`.
 * Legacy `'done'` records read-migrate to `'delivered'`; a turn end alone never means
 * delivered — the old model stamped `done` on every conversational turn.
 */
export type MatterStatus = 'active' | 'waiting_approval' | 'turned' | 'delivered' | 'archived'

/** Legacy pre-V2.1 status accepted on load and migrated to `'delivered'`. */
export const LEGACY_MATTER_STATUS_DONE = 'done' as const

export interface MatterRecord {
  readonly matterId: string
  readonly title: string
  readonly summary?: string
  readonly originSessionId: string
  readonly sessionId: string
  readonly status: MatterStatus
  readonly createdAt: string
  readonly updatedAt: string
  readonly linkedDispatchIds: readonly string[]
  readonly deliverableDirs: readonly string[]
  /** Maps specialist `seatId -> childSessionId` for same-matter continuable subagent reuse. */
  readonly specialistChildren?: Readonly<Record<string, string>>
  /** Last assistant reply time in the matter thread (drives the Lobby unread badge, BUG-097). */
  readonly lastReplyAt?: string
  /** Last time the principal viewed this matter thread (`lastReplyAt > lastSeenAt` = unread). */
  readonly lastSeenAt?: string
  /** True while the thread's latest assistant turn ended on a pending `ask_user_question` (BUG-097). */
  readonly pendingQuestion?: boolean
}

export const MATTERS_RELATIVE_PATH = join('shared', 'matters.json')
const VALID_STATUSES = new Set<string>(['active', 'waiting_approval', 'turned', 'delivered', 'archived', LEGACY_MATTER_STATUS_DONE])
const MAX_MATTERS = 200

/** Migrate legacy statuses on read (in place once the next commit persists the record). */
function normalizeMatterStatus(raw: unknown): MatterStatus | undefined {
  if (raw === LEGACY_MATTER_STATUS_DONE) return 'delivered'
  return typeof raw === 'string' && VALID_STATUSES.has(raw) && raw !== LEGACY_MATTER_STATUS_DONE
    ? raw as MatterStatus
    : undefined
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function stringArray(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
}

function stringMap(raw: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(raw)) return undefined
  const entries: Array<[string, string]> = []
  for (const [k, v] of Object.entries(raw)) {
    if (k.trim() !== '' && typeof v === 'string' && v.trim() !== '') {
      entries.push([k.trim(), v.trim()])
    }
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

export function loadMatters(dataDir: string): ReadResult<readonly MatterRecord[]> {
  const path = join(dataDir, MATTERS_RELATIVE_PATH)
  if (!existsSync(path)) return { kind: 'ok', value: [] }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (!Array.isArray(parsed)) return { kind: 'corrupt', reason: 'matters.json must be a JSON array' }
    const out: MatterRecord[] = []
    for (const item of parsed) {
      if (!isRecord(item)) continue
      const matterId = typeof item.matterId === 'string' ? item.matterId.trim() : ''
      const title = typeof item.title === 'string' ? item.title.trim() : ''
      const originSessionId = typeof item.originSessionId === 'string' ? item.originSessionId.trim() : ''
      const sessionId = typeof item.sessionId === 'string' ? item.sessionId.trim() : ''
      const status = normalizeMatterStatus(item.status)
      const createdAt = typeof item.createdAt === 'string' ? item.createdAt : ''
      const updatedAt = typeof item.updatedAt === 'string' ? item.updatedAt : createdAt
      if (!matterId || !title || !originSessionId || !sessionId || status === undefined || !createdAt) continue
      const specialistChildren = stringMap(item.specialistChildren)
      const optionalTimestamp = (v: unknown): string | undefined =>
        typeof v === 'string' && v !== '' ? v : undefined
      out.push({
        matterId,
        title,
        ...(typeof item.summary === 'string' && item.summary.trim() !== '' ? { summary: item.summary.trim() } : {}),
        originSessionId,
        sessionId,
        status,
        createdAt,
        updatedAt,
        linkedDispatchIds: stringArray(item.linkedDispatchIds),
        deliverableDirs: stringArray(item.deliverableDirs),
        ...(specialistChildren !== undefined ? { specialistChildren } : {}),
        ...(optionalTimestamp(item.lastReplyAt) !== undefined ? { lastReplyAt: optionalTimestamp(item.lastReplyAt)! } : {}),
        ...(optionalTimestamp(item.lastSeenAt) !== undefined ? { lastSeenAt: optionalTimestamp(item.lastSeenAt)! } : {}),
        ...(item.pendingQuestion === true ? { pendingQuestion: true } : {}),
      })
    }
    return { kind: 'ok', value: out }
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
}

export function saveMatters(dataDir: string, matters: readonly MatterRecord[]): void {
  const trimmed = matters.length > MAX_MATTERS ? matters.slice(-MAX_MATTERS) : matters
  atomicWriteFileSync(join(dataDir, MATTERS_RELATIVE_PATH), `${JSON.stringify(trimmed, null, 2)}\n`)
}

export function upsertMatter(list: readonly MatterRecord[], matter: MatterRecord): readonly MatterRecord[] {
  const idx = list.findIndex(m => m.matterId === matter.matterId)
  if (idx === -1) return [...list, matter]
  return list.map((m, i) => (i === idx ? matter : m))
}

export function findMatterById(list: readonly MatterRecord[], matterId: string): MatterRecord | undefined {
  return list.find(m => m.matterId === matterId)
}

export function findMatterBySessionId(list: readonly MatterRecord[], sessionId: string): MatterRecord | undefined {
  return list.find(m => m.sessionId === sessionId)
}

export function findSeatBindingInMatters(
  list: readonly MatterRecord[],
  childSessionId: string,
): { readonly matterId: string; readonly seatId: string } | undefined {
  for (const m of list) {
    if (m.specialistChildren === undefined) continue
    for (const [seatId, cid] of Object.entries(m.specialistChildren)) {
      if (cid === childSessionId) return { matterId: m.matterId, seatId }
    }
  }
  return undefined
}

/**
 * One readable sentence summarizing a matter reply (BUG-103): first substantive
 * non-heading / non-table line, trimmed at a sentence terminator instead of a hard
 * 110-char cut. Falls back to a bounded whole-text strip.
 */
export function summarizeMatterReply(raw: string, maxChars = 110): string | undefined {
  const clean = (line: string): string => line
    .replace(/^#+\s*/u, '')
    .replace(/^[-*•]+\s*/u, '')
    .replace(/^\d+[.)、]\s*/u, '')
    .replace(/\*\*/gu, '')
    .replace(/^\*+|\*+$/gu, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .trim()
  const lines = raw.split(/\r?\n/u).map(l => l.trim()).filter(Boolean)
  let candidate = ''
  for (const line of lines) {
    if (line.startsWith('#') || line.startsWith('|') || line.startsWith('---') || line.startsWith('[') || line.startsWith('<')) continue
    const c = clean(line)
    if (c.length >= 8) { candidate = c; break }
  }
  if (candidate === '') {
    for (const line of lines) {
      const c = clean(line)
      if (c.length >= 4 && !c.startsWith('[') && !c.startsWith('<')) { candidate = c; break }
    }
  }
  if (candidate === '') {
    const fallback = raw.replace(/\s+/gu, ' ').trim()
    return fallback !== '' ? fallback.slice(0, maxChars) : undefined
  }
  // Cut at the FIRST sentence terminator; when the line has none, keep it whole
  // (a hard mid-slice cut is exactly the "half sentence" symptom BUG-103 reports).
  const terminator = candidate.search(/[。！？!?；;…]/u)
  if (terminator >= 0 && terminator + 1 <= maxChars) return candidate.slice(0, terminator + 1)
  return candidate.length <= maxChars ? candidate : `${candidate.slice(0, maxChars - 1)}…`
}

const SUBSTANTIVE_SUMMARY_RE = /deliverables\/|结论|建议|方案|决策|已完成|已交付|交付物|搞定|办妥|落盘|写好|整理完|已回复/u

/**
 * Overwrite gate for matter summaries (BUG-103): a fresh conversational turn may only
 * replace an existing summary when it carries real substance — a deliverable path or a
 * conclusion-ish marker. Mechanistic explanations and rhetorical questions never clobber
 * a delivery summary the principal still needs.
 */
export function isSubstantiveSummary(candidate: string): boolean {
  return SUBSTANTIVE_SUMMARY_RE.test(candidate)
}
