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
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import type { ReadResult } from '../safety/result.ts'
import { scanMarkdownLines } from '../verify/markdown-scan.ts'
import type { DeliverableContractState } from './deliverable-contract.ts'

/**
 * Matter lifecycle (BUG-098 + BUG-109): `active` (dispatch running) -> `waiting_approval`
 * (a human verdict is genuinely pending on an approval) -> `pending_confirm` (deliverables
 * exist but their own self-declaration still says draft / for review) -> `turned` (someone
 * is talking in the thread) -> `delivered` (dispatch done AND every deliverable declares
 * itself final) -> `archived`.
 * Legacy `'done'` records read-migrate to `'delivered'`; a turn end alone never means
 * delivered — the old model stamped `done` on every conversational turn.
 */
export type MatterStatus = 'active' | 'waiting_approval' | 'pending_confirm' | 'turned' | 'delivered' | 'archived'

/** Legacy pre-V2.1 status accepted on load and migrated to `'delivered'`. */
export const LEGACY_MATTER_STATUS_DONE = 'done' as const

/** One decision / backfill item a matter is waiting on the principal for (BUG-110). */
export interface MatterPendingItem {
  readonly id: string
  readonly label: string
  /** Where the item was read from (`deliverable` / `reply`). */
  readonly source: string
}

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
  /** Self-declared contract state of the deliverables on disk (BUG-109). */
  readonly deliverableState?: DeliverableContractState
  /** Structured items the principal still has to decide / backfill (BUG-110). */
  readonly pendingItems?: readonly MatterPendingItem[]
  /** Maps specialist `seatId -> childSessionId` for same-matter continuable subagent reuse. */
  readonly specialistChildren?: Readonly<Record<string, string>>
  /** Last assistant reply time in the matter thread (drives the Lobby unread badge, BUG-097). */
  readonly lastReplyAt?: string
  /** Last time the principal viewed this matter thread (`lastReplyAt > lastSeenAt` = unread). */
  readonly lastSeenAt?: string
  /** Last time the principal answered pending decisions on this matter (BUG-185). */
  readonly pendingAnsweredAt?: string
  /** True while the thread's latest assistant turn ended on a pending `ask_user_question` (BUG-097). */
  readonly pendingQuestion?: boolean
  /** Status immediately before archiving so `reopenMatter` restores delivered vs turned accurately (BUG-222). */
  readonly archivedFromStatus?: Exclude<MatterStatus, 'archived'>
}

export const MATTERS_RELATIVE_PATH = join('shared', 'matters.json')
const VALID_STATUSES = new Set<string>(['active', 'waiting_approval', 'pending_confirm', 'turned', 'delivered', 'archived', LEGACY_MATTER_STATUS_DONE])
const VALID_CONTRACT_STATES = new Set<string>(['draft', 'review', 'confirmed'])
const MAX_MATTERS = 200
const MAX_PENDING_ITEMS = 20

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

function pendingItemsOf(raw: unknown): readonly MatterPendingItem[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: MatterPendingItem[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    if (label === '') continue
    const id = typeof item.id === 'string' && item.id.trim() !== '' ? item.id.trim() : `pi-${String(out.length + 1)}`
    out.push({ id, label, source: typeof item.source === 'string' && item.source.trim() !== '' ? item.source.trim() : 'deliverable' })
    if (out.length >= MAX_PENDING_ITEMS) break
  }
  return out.length > 0 ? out : undefined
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
      const pendingItems = pendingItemsOf(item.pendingItems)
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
        ...(typeof item.deliverableState === 'string' && VALID_CONTRACT_STATES.has(item.deliverableState)
          ? { deliverableState: item.deliverableState as DeliverableContractState }
          : {}),
        ...(pendingItems !== undefined ? { pendingItems } : {}),
        ...(specialistChildren !== undefined ? { specialistChildren } : {}),
        ...(optionalTimestamp(item.lastReplyAt) !== undefined ? { lastReplyAt: optionalTimestamp(item.lastReplyAt)! } : {}),
        ...(optionalTimestamp(item.lastSeenAt) !== undefined ? { lastSeenAt: optionalTimestamp(item.lastSeenAt)! } : {}),
        ...(optionalTimestamp(item.pendingAnsweredAt) !== undefined ? { pendingAnsweredAt: optionalTimestamp(item.pendingAnsweredAt)! } : {}),
        ...(item.pendingQuestion === true ? { pendingQuestion: true } : {}),
        ...(normalizeMatterStatus(item.archivedFromStatus) !== undefined && normalizeMatterStatus(item.archivedFromStatus) !== 'archived'
          ? { archivedFromStatus: normalizeMatterStatus(item.archivedFromStatus) as Exclude<MatterStatus, 'archived'> }
          : {}),
      })
    }
    return { kind: 'ok', value: out }
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
}

export function trimMatterRecords(matters: readonly MatterRecord[], maxMatters = MAX_MATTERS): readonly MatterRecord[] {
  if (matters.length <= maxMatters) return matters
  const activeCount = matters.filter(m => m.status !== 'archived').length
  let archivedBudget = Math.max(0, maxMatters - activeCount)
  const kept: MatterRecord[] = []
  for (let i = matters.length - 1; i >= 0; i -= 1) {
    const m = matters[i]!
    if (m.status !== 'archived') {
      kept.push(m)
    } else if (archivedBudget > 0) {
      kept.push(m)
      archivedBudget -= 1
    }
  }
  kept.reverse()
  return kept
}

export function saveMatters(dataDir: string, matters: readonly MatterRecord[]): void {
  const trimmed = trimMatterRecords(matters)
  const loaded = loadMatters(dataDir)
  if (loaded.kind !== 'ok' && loaded.kind !== 'absent') quarantineCorruptFile(join(dataDir, MATTERS_RELATIVE_PATH))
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

export function findSeatBindingInMatters(  list: readonly MatterRecord[],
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
 * Single map from「files on disk + their self-declared contract state」to a matter status
 * (BUG-109). A matter is `delivered` only when deliverables exist AND none of them still
 * declares itself draft / for review; otherwise it waits for the principal.
 */
export function resolveDeliveredStatus(
  hasDeliverables: boolean,
  state: DeliverableContractState | undefined,
  currentStatus?: MatterStatus,
): MatterStatus {
  if (!hasDeliverables) {
    return currentStatus === 'delivered' && state !== 'draft' && state !== 'review'
      ? 'delivered'
      : 'turned'
  }
  return state === 'draft' || state === 'review' ? 'pending_confirm' : 'delivered'
}

/** Number of structured items this matter still awaits a principal verdict on (BUG-110). */
export function countPendingItems(matter: Pick<MatterRecord, 'pendingItems'>): number {
  return matter.pendingItems?.length ?? 0
}

/** True when the principal owes this matter a verdict / answer / backfill (BUG-110). */
export function isMatterAwaitingPrincipal(
  matter: Pick<MatterRecord, 'status' | 'pendingQuestion' | 'pendingItems'>,
): boolean {
  return matter.status === 'waiting_approval'
    || matter.status === 'pending_confirm'
    || matter.pendingQuestion === true
    || countPendingItems(matter) > 0
}

const PENDING_MARKER_RE = /待(?:主人|你|您|用户)?[ \t]*(?:拍板|确认|决定|裁决|回填|补充|核定|审批)|需要(?:你|您|主人)[ \t]*(?:拍板|确认|决定|提供)|未决/u
const LIST_ITEM_RE = /^(?:[-*•]|\d+[.)]|[（(]\d+[)）])[ \t]+/u
const HEADING_RE = /^(#{1,6})[ \t]+(.+)$/u
const MAX_PENDING_LABEL_CHARS = 90

function cleanPendingLabel(raw: string): string {
  const stripped = raw
    .replace(LIST_ITEM_RE, '')
    .replace(/^\[[ ]\]\s*/u, '')
    .replace(/^#{1,6}\s*/u, '')
    .replace(/^\*\*|\*\*$/gu, '')
    .replace(/^\|/u, '')
    .replace(/\|$/u, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/[*`_]/gu, '')
    .trim()
  const cut = stripped.search(/[。；;]/u)
  const bounded = cut > 6 ? stripped.slice(0, cut) : stripped
  return bounded.length > MAX_PENDING_LABEL_CHARS ? `${bounded.slice(0, MAX_PENDING_LABEL_CHARS - 1)}…` : bounded
}

/**
 * Extract the decisions / backfills a deliverable or reply still asks the principal for
 * (BUG-110, BUG-297). Ignores fenced code blocks and completed `- [x]` checkboxes.
 */
export function extractPendingItems(
  texts: readonly (string | undefined)[],
  maxItems = MAX_PENDING_ITEMS,
): readonly MatterPendingItem[] {
  const out: MatterPendingItem[] = []
  const seen = new Set<string>()
  const push = (label: string, source: string): void => {
    const clean = cleanPendingLabel(label)
    if (clean.length < 2) return
    const key = clean.toLowerCase().replace(/\s+/gu, '')
    if (seen.has(key)) return
    seen.add(key)
    out.push({ id: `pi-${String(out.length + 1)}`, label: clean, source })
  }
  for (const text of texts) {
    if (text === undefined || text.trim() === '') continue
    let sectionLevel = 0
    let sectionHit = false
    const scanned = scanMarkdownLines(text)
    for (const entry of scanned) {
      if (entry.inFence) continue
      const line = entry.trimmed
      if (line === '' || line.startsWith('|') || line.startsWith('---')) continue
      const heading = HEADING_RE.exec(line)
      const boldHeading = /^\*\*[^*]{2,80}\*\*[ \t]*$/u.test(line)
      if (heading !== null) {
        const level = heading[1]!.length
        const title = heading[2]!
        if (PENDING_MARKER_RE.test(title)) {
          sectionLevel = level
          sectionHit = true
          continue
        }
        if (sectionLevel > 0 && level <= sectionLevel) sectionLevel = 0
        if (sectionLevel > 0) push(title, 'deliverable')
        continue
      }
      if (boldHeading) {
        if (PENDING_MARKER_RE.test(line)) { sectionLevel = 3; sectionHit = true; continue }
        if (sectionLevel > 0) { push(line, 'deliverable'); continue }
        continue
      }
      if (sectionLevel === 0) continue
      if (!LIST_ITEM_RE.test(line)) continue
      if (/^(?:[-*•]|\d+[.)]|[（(]\d+[)）])[ \t]+\[[xX]\](?:\s|$)/u.test(line)) continue
      push(line, 'deliverable')
    }
    if (!sectionHit) {
      const unfenced = scanned.filter(e => !e.inFence).map(e => e.raw).join('\n')
      for (const sentence of unfenced.split(/(?:\r?\n)+/u)) {
        if (!PENDING_MARKER_RE.test(sentence)) continue
        if (!/\d+\s*(?:项|块|条|个|件)/u.test(sentence)) continue
        push(sentence, 'reply')
      }
    }
    if (out.length >= maxItems) break
  }
  return out.slice(0, maxItems)
}

/**
 * Merge freshly extracted pending items with what the matter already carries (BUG-110).
 * Items keep their original id while their label still matches, so an in-flight answer keeps
 * pointing at the right row; a confirmed contract clears the whole list.
 */
export function mergePendingItems(
  previous: readonly MatterPendingItem[] | undefined,
  next: readonly MatterPendingItem[],
  contractConfirmed: boolean,
): readonly MatterPendingItem[] {
  if (contractConfirmed) return []
  const byLabel = new Map<string, MatterPendingItem>()
  for (const item of previous ?? []) byLabel.set(item.label.toLowerCase(), item)
  const merged: MatterPendingItem[] = []
  for (const item of next) {
    const existing = byLabel.get(item.label.toLowerCase())
    merged.push(existing !== undefined ? { ...item, id: existing.id } : item)
  }
  return merged
}

/** One readable sentence summarizing a matter reply (BUG-103): first substantive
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

const CONCLUSION_HEADING_RE = /结论|建议|推荐|核心|方案概要|摘要|executive\s+summary|recommendation|conclusion/iu

/**
 * Pull the conclusion sentence out of a deliverable document (BUG-111): the first substantive
 * line under a conclusion-ish heading, else the first substantive line anywhere. Returns
 * `undefined` when the document carries no usable conclusion so callers keep the old summary.
 */
export function summarizeDeliverableConclusion(raw: string, maxChars = 110): string | undefined {
  if (raw.trim() === '') return undefined
  let inConclusion = false
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    // A bold TITLE is a section boundary; a bold SENTENCE (ends with 。！？) is the conclusion itself
    // — treating it as a heading reset the scan and dropped every doc that bolded its one-liner.
    const boldTitle = /^\*\*[^*]{2,80}\*\*[ \t]*$/u.test(trimmed) && !/[。！？!?…]\**\s*$/u.test(trimmed)
    if (/^#{1,6}\s+/u.test(trimmed) || boldTitle) {
      inConclusion = CONCLUSION_HEADING_RE.test(trimmed)
      continue
    }
    // Blockquote lines in a bundle header carry metadata (`> 版本 v1.0 · 状态：draft`), never the
    // conclusion itself; taking one made a rehydrated matter summary worse than the stale fragment.
    if (trimmed.startsWith('|') || trimmed.startsWith('---') || trimmed.startsWith('<') || trimmed.startsWith('>')) continue
    if (!inConclusion) continue
    const sentence = summarizeMatterReply(trimmed, maxChars)
    // Inside an explicit conclusion section the sentence itself is the conclusion; keyword
    // sniffing would drop perfectly good recommendations that happen not to contain「方案」.
    if (sentence !== undefined && sentence.length >= 8) return sentence
  }
  return undefined
}

/**
 * Overwrite gate for matter summaries (BUG-103): a fresh conversational turn may only
 * replace an existing summary when it carries real substance — a deliverable path or a
 * conclusion-ish marker. Mechanistic explanations and rhetorical questions never clobber
 * a delivery summary the principal still needs.
 */
export function isSubstantiveSummary(candidate: string): boolean {
  return SUBSTANTIVE_SUMMARY_RE.test(candidate)
}
