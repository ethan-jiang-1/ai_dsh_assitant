/**
 * Declarative Matter (独立专事) registry stored at `<cabinetHome>/shared/matters.json` (V5-S1).
 *
 * Pure domain model & atomic JSON persistence (zero DSH imports, zero hardcoded showcase seat IDs).
 * Each Matter owns one dedicated DSH native root session (`sessionId`) plus an optional map of
 * per-seat continuable subagent child sessions (`specialistChildren[seatId] = childSessionId`)
 * so cross-matter specialist work runs in true parallel with zero context/taint contamination.
 *
 * @module src/core/roster/matters
 */
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import { escaped, type ReadResult } from '../safety/result.ts'
import { scanMarkdownLines } from '../verify/markdown-scan.ts'
import { isDeliverableClosedOrVoid, type DeliverableContractState } from './deliverable-contract.ts'
import type { MatterPendingItem, MatterRecord, MatterStatus } from '../types.ts'

export type { MatterPendingItem, MatterRecord, MatterStatus } from '../types.ts'

/** Legacy pre-V2.1 status accepted on load and migrated to `'delivered'`. */
export const LEGACY_MATTER_STATUS_DONE = 'done' as const

export const MATTERS_RELATIVE_PATH = join('shared', 'matters.json')
const VALID_STATUSES = new Set<string>(['active', 'waiting_approval', 'pending_confirm', 'turned', 'delivered', 'archived', LEGACY_MATTER_STATUS_DONE])
const VALID_CONTRACT_STATES = new Set<string>(['draft', 'review', 'confirmed'])
export const MAX_MATTERS = 1000
const MAX_PENDING_ITEMS = 20
/** Continuation window during which the model may auto-reopen an archived Matter via `cabinet_open_matter`. */
export const MATTER_ARCHIVE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/** True when a Matter is active or was archived within the auto-continuation window (`MATTER_ARCHIVE_WINDOW_MS`). */
export function isMatterWithinContinuationWindow(
  matter: Pick<MatterRecord, 'status' | 'updatedAt'>,
  nowMs = Date.now(),
): boolean {
  if (matter.status !== 'archived') return true
  const updatedMs = Date.parse(matter.updatedAt)
  // Round-2 BUG-739: a future-dated updatedAt must not count as "just archived" (negative age).
  return Number.isFinite(updatedMs) && nowMs >= updatedMs && nowMs - updatedMs <= MATTER_ARCHIVE_WINDOW_MS
}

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
  const usedIds = new Set<string>()
  const seenLabels = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    if (label === '') continue
    const key = pendingLabelKey(label)
    if (seenLabels.has(key)) continue
    seenLabels.add(key)
    const rawId = typeof item.id === 'string' && item.id.trim() !== '' ? item.id.trim() : pendingItemId(label)
    const id = uniquePendingItemId(rawId, usedIds)
    usedIds.add(id)
    out.push({ id, label, source: typeof item.source === 'string' && item.source.trim() !== '' ? item.source.trim() : 'deliverable' })
    if (out.length >= MAX_PENDING_ITEMS) break
  }
  return out.length > 0 ? out : undefined
}

export function loadMatters(dataDir: string): ReadResult<readonly MatterRecord[]> {
  const path = join(dataDir, MATTERS_RELATIVE_PATH)
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(path, { throwIfNoEntry: false })
  } catch (err) {
    return { kind: 'unreadable', reason: err instanceof Error ? err.message : String(err) }
  }
  if (stat === undefined) return { kind: 'ok', value: [] }
  if (stat.isSymbolicLink()) return escaped('cabinet home', MATTERS_RELATIVE_PATH)
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (err) {
    return { kind: 'unreadable', reason: err instanceof Error ? err.message : String(err) }
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return { kind: 'corrupt', reason: 'matters.json must be a JSON array' }
    const out: MatterRecord[] = []
    for (let i = 0; i < parsed.length; i += 1) {
      const item: unknown = parsed[i]
      if (!isRecord(item)) {
        return { kind: 'corrupt', reason: `matters.json[${String(i)}] must be an object` }
      }
      const matterId = typeof item.matterId === 'string' ? item.matterId.trim() : ''
      const title = typeof item.title === 'string' ? item.title.trim() : ''
      const originSessionId = typeof item.originSessionId === 'string' ? item.originSessionId.trim() : ''
      const sessionId = typeof item.sessionId === 'string' ? item.sessionId.trim() : ''
      const status = normalizeMatterStatus(item.status)
      const createdAt = typeof item.createdAt === 'string' ? item.createdAt : ''
      const updatedAt = typeof item.updatedAt === 'string' ? item.updatedAt : createdAt
      if (!matterId || !title || !originSessionId || !sessionId || status === undefined || !createdAt) {
        return {
          kind: 'corrupt',
          reason: `matters.json[${String(i)}]${matterId ? ` (${matterId})` : ''} has missing required fields or invalid status`,
        }
      }
      const specialistChildren = stringMap(item.specialistChildren)
      const pendingItems = pendingItemsOf(item.pendingItems)
      const optionalTimestamp = (v: unknown): string | undefined =>
        typeof v === 'string' && v !== '' ? v : undefined
      const lastReplyAt = optionalTimestamp(item.lastReplyAt)
      const lastSeenAt = optionalTimestamp(item.lastSeenAt)
      const pendingAnsweredAt = optionalTimestamp(item.pendingAnsweredAt)
      const archivedFrom = normalizeMatterStatus(item.archivedFromStatus)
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
        ...(lastReplyAt !== undefined ? { lastReplyAt } : {}),
        ...(lastSeenAt !== undefined ? { lastSeenAt } : {}),
        ...(pendingAnsweredAt !== undefined ? { pendingAnsweredAt } : {}),
        ...(item.pendingQuestion === true ? { pendingQuestion: true } : {}),
        ...(archivedFrom !== undefined && archivedFrom !== 'archived'
          ? { archivedFromStatus: archivedFrom }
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
  const archivedCount = matters.length - activeCount
  if (archivedCount === 0) return matters
  // BUG-814: at the active cap the old `max(0, max - active)` budget was 0 and wiped every
  // archived record — exactly the state after the 409 hint「先归档一件再新建」. Reserve one
  // slot for the newest archived record so archiving then creating a matter never loses it.
  const archivedBudget = Math.max(1, maxMatters - activeCount)
  // Round-2 BUG-730: keep the newest archived records by updatedAt, not the tail of the array
  // (which is creation order — a reopened + re-archived old matter would be dropped first).
  const archivedByNewest = matters
    .map((m, index) => ({ m, index }))
    .filter(({ m }) => m.status === 'archived')
    .sort((a, b) => (Date.parse(b.m.updatedAt) || 0) - (Date.parse(a.m.updatedAt) || 0) || b.index - a.index)
    .slice(0, archivedBudget)
  const keepArchived = new Set(archivedByNewest.map(({ index }) => index))
  return matters.filter((m, index) => m.status !== 'archived' || keepArchived.has(index))
}

export function saveMatters(dataDir: string, matters: readonly MatterRecord[]): void {
  const trimmed = trimMatterRecords(matters)
  const loaded = loadMatters(dataDir)
  if (loaded.kind === 'corrupt') quarantineCorruptFile(join(dataDir, MATTERS_RELATIVE_PATH))
  else if (loaded.kind === 'escaped' || loaded.kind === 'unreadable') {
    throw new Error(`refusing to overwrite ${loaded.kind} ${MATTERS_RELATIVE_PATH}`)
  }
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
/** BUG-435: never lose the options the principal must decide on — keep the full decision
 * text (400 chars is a storage guard, not the old 90-char sentence cut). */
const MAX_PENDING_LABEL_CHARS = 400
/** BUG-434/452: leading metadata & informational notes are not decisions; drop before queue. */
const PENDING_META_LINE_RE = new RegExp(
  [
    String.raw`^(?:交付状态|状态|status|版本(?:状态)?|version|口径纪律|口径说明|口径约定`,
    String.raw`|金额口径|价格口径|数据口径|执行提示|执行说明|处置(?:说明|结果)?|处理结果|变更记录|备注|说明|注意)\s*[:：]`,
  ].join(''),
  'iu',
)
/** BUG-452: closed/voided/already-decided rows never belong in「等你拍板」. */
const PENDING_RESOLVED_LINE_RE = new RegExp(
  [
    String.raw`^(?:⛔|❌|✅|✓|✔)|^(?:已(?:拍板|定稿|确认|选定|决定|批准|关档|作废|结案|关闭|取消|处置)`,
    String.raw`|关档|作废|选档\s*[:：]\s*(?:主人|您|你)?已?(?:选定|确认|拍板|定为))`,
  ].join(''),
  'u',
)
const PENDING_VOID_LINE_RE = /本(?:方案|文件|文档|包)[^\n]{0,20}(?:整体作废|已作废|不再执行|已关档)/u
/** BUG-452: headings/bold subheadings marking resolved or archived sub-blocks inside a pending section. */
const RESOLVED_SECTION_RE = /(?:^|[\s（(])(?:历史未决|关档前|已拍板|已定稿|已确认|已选定|已处置|已解决|已关闭|已关档|已作废)/u
const RESUME_PENDING_SUB_RE = /^待(?:回填|补充|确认|拍板|定|校准|核定)/u
const BOLD_SUBHEADING_RE = /^\*\*([^*]{2,80})\*\*(?:[ \t]*[（(][^)）]{0,60}[)）])?[ \t]*[:：]?[ \t]*$/u
/** BUG-434: process notes that mention「拍板」but carry no choice of their own. */
const PENDING_FLOW_NOTE_RE = new RegExp(
  [
    String.raw`^(?:本文件|本文|文档)[^\n]{0,40}(?:转|进入)\s*(?:final|定稿)`,
    String.raw`|^(?:[^，,。；;]{0,14})?拍板后[，,、]?[^\n]{0,30}(?:转|进入)\s*(?:final|定稿)`,
    String.raw`|^(?:待|等)(?:拍板|确认)后[^\n]{0,20}(?:转|进入)`,
  ].join(''),
  'iu',
)
/** BUG-434: an explanatory「已知的…折衷」is only actionable when it actually asks to choose. */
const PENDING_EXPLANATION_RE = /^已知的(?:口径)?折[衷中]/u
const PENDING_ACTION_RE = new RegExp(
  [
    String.raw`[？?]|是否|要不要|待(?:主人|你|您|用户)?[ \t]*(?:拍板|确认|决定|裁决|回填|补充|核定|审批)`,
    String.raw`|(?:请|需要)[^\n]{0,12}(?:选择|确认|拍板|决定|回填)|(?:选择|选档|拍板|决定|确认)(?:一下|哪|方案|档|项)`,
    String.raw`|预算|人数|日期|时间|金额|期限|底线|结构|比例|选项|默认|冲突`,
  ].join(''),
  'u',
)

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
  return stripped.length > MAX_PENDING_LABEL_CHARS ? `${stripped.slice(0, MAX_PENDING_LABEL_CHARS - 1)}…` : stripped
}

/** BUG-434/452: a line is actionable only when it is not metadata, resolved/voided, or a non-choice note. */
export function isActionablePendingLine(label: string): boolean {
  if (label.startsWith('>')) return false
  if (PENDING_META_LINE_RE.test(label)) return false
  if (PENDING_RESOLVED_LINE_RE.test(label)) return false
  if (PENDING_VOID_LINE_RE.test(label)) return false
  if (PENDING_FLOW_NOTE_RE.test(label)) return false
  if (PENDING_EXPLANATION_RE.test(label) && !PENDING_ACTION_RE.test(label)) return false
  return true
}

/** Match key for「same decision across re-extractions」; ids must never depend on position. */
function pendingLabelKey(label: string): string {
  return label.toLowerCase().replace(/\s+/gu, ' ').trim()
}

/** BUG-426: stable id derived from the label, so two extraction passes never mint `pi-4` twice
 * for different rows while the same row keeps its id across passes. */
function pendingItemId(label: string): string {
  const key = pendingLabelKey(label).replace(/ /gu, '')
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `pi-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

/** BUG-426: id uniqueness is an invariant of the stored list, not a caller responsibility. */
function uniquePendingItemId(base: string, used: Set<string>): string {
  if (!used.has(base)) return base
  let suffix = 2
  while (used.has(`${base}-${String(suffix)}`)) suffix += 1
  return `${base}-${String(suffix)}`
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
  const usedIds = new Set<string>()
  const push = (label: string, source: string): void => {
    const clean = cleanPendingLabel(label)
    if (clean.length < 2 || !isActionablePendingLine(clean)) return
    const key = pendingLabelKey(clean)
    if (seen.has(key)) return
    seen.add(key)
    const id = uniquePendingItemId(pendingItemId(clean), usedIds)
    usedIds.add(id)
    out.push({ id, label: clean, source })
  }
  for (const text of texts) {
    if (text === undefined || text.trim() === '') continue
    if (isDeliverableClosedOrVoid(text)) continue
    let sectionLevel = 0
    let sectionHit = false
    let sectionPaused = false
    const scanned = scanMarkdownLines(text)
    for (const entry of scanned) {
      if (entry.inFence) continue
      const line = entry.trimmed
      if (line === '' || line.startsWith('|') || line.startsWith('---') || line.startsWith('>')) continue
      const heading = HEADING_RE.exec(line)
      const boldSub = BOLD_SUBHEADING_RE.exec(line)
      if (heading !== null) {
        const level = (heading[1] ?? '#').length
        const title = heading[2] ?? ''
        if (RESOLVED_SECTION_RE.test(title)) {
          sectionLevel = 0
          sectionPaused = false
          continue
        }
        if (PENDING_MARKER_RE.test(title)) {
          sectionLevel = level
          sectionHit = true
          sectionPaused = false
          continue
        }
        if (sectionLevel > 0 && level <= sectionLevel) {
          sectionLevel = 0
          sectionPaused = false
        }
        if (sectionLevel > 0 && !sectionPaused) push(title, 'deliverable')
        continue
      }
      if (boldSub !== null) {
        const boldTitle = boldSub[1] ?? ''
        if (RESOLVED_SECTION_RE.test(boldTitle)) {
          if (sectionLevel > 0) sectionPaused = true
          continue
        }
        if (PENDING_MARKER_RE.test(boldTitle) || RESUME_PENDING_SUB_RE.test(boldTitle)) {
          sectionLevel = sectionLevel > 0 ? sectionLevel : 3
          sectionHit = true
          sectionPaused = false
          continue
        }
        if (sectionLevel > 0 && !sectionPaused && /^\*\*[^*]{2,80}\*\*[ \t]*$/u.test(line)) {
          push(line, 'deliverable')
          continue
        }
        continue
      }
      if (sectionLevel === 0 || sectionPaused) continue
      if (!LIST_ITEM_RE.test(line)) continue
      if (/^(?:[-*•]|\d+[.)]|[（(]\d+[)）])[ \t]+\[[xX]\](?:\s|$)/u.test(line)) continue
      push(line, 'deliverable')
    }
    if (!sectionHit) {
      const unfenced = scanned.filter(e => !e.inFence).map(e => e.raw).join('\n')
      for (const sentence of unfenced.split(/(?:\r?\n)+/u)) {
        if (!PENDING_MARKER_RE.test(sentence)) continue
        if (!/\d+\s*(?:项|块|条|个|件)/u.test(sentence)) continue
        // BUG-434: a progress sentence that merely says「其余 3 项继续挂着」is not a decision.
        if (!PENDING_ACTION_RE.test(sentence)) continue
        push(sentence, 'reply')
      }
    }
    if (out.length >= maxItems) break
  }
  return out.slice(0, maxItems)
}

export interface MergePendingItemsOptions {
  /**
   * When true, `next` comes from a fresh read of this matter's live deliverable files, so stale
   * `source === 'deliverable'` items from `previous` that no longer appear in `next` are dropped
   * (BUG-452). When false (default), unanswered siblings from `previous` survive (BUG-425).
   */
  readonly replaceDeliverables?: boolean
}

function isTruncatedPrefixOfAny(candidateKey: string, fullKeys: readonly string[]): boolean {
  const stem = candidateKey.replace(/…+$/u, '').trim()
  if (stem.length < 16) return false
  return fullKeys.some(full => full.length > stem.length && full.startsWith(stem))
}

/**
 * Merge freshly extracted pending items with what the matter already carries (BUG-110).
 * BUG-425: by default preserves unanswered siblings after a partial answer while `deliverableTexts`
 * is suppressed; BUG-452: purges non-actionable rows, truncated duplicates, and stale deliverable
 * rows when `replaceDeliverables` is set from a fresh disk read. BUG-426 enforces unique ids.
 */
export function mergePendingItems(
  previous: readonly MatterPendingItem[] | undefined,
  next: readonly MatterPendingItem[],
  contractConfirmed: boolean,
  options?: MergePendingItemsOptions,
): readonly MatterPendingItem[] {
  if (contractConfirmed) return []
  const prevByLabel = new Map<string, MatterPendingItem>()
  for (const item of previous ?? []) {
    const key = pendingLabelKey(item.label)
    if (!prevByLabel.has(key)) prevByLabel.set(key, item)
  }
  const out: MatterPendingItem[] = []
  const usedIds = new Set<string>()
  const seenLabels = new Set<string>()
  const add = (item: MatterPendingItem, reuse: MatterPendingItem | undefined): void => {
    const key = pendingLabelKey(item.label)
    if (seenLabels.has(key)) return
    seenLabels.add(key)
    const id = uniquePendingItemId(reuse?.id ?? item.id, usedIds)
    usedIds.add(id)
    out.push({ ...item, id })
  }
  for (const item of next) add(item, prevByLabel.get(pendingLabelKey(item.label)))
  const nextKeys = [...seenLabels]
  for (const item of previous ?? []) {
    if (!isActionablePendingLine(item.label)) continue
    if (options?.replaceDeliverables === true && item.source === 'deliverable') continue
    const key = pendingLabelKey(item.label)
    if (seenLabels.has(key)) continue
    if (isTruncatedPrefixOfAny(key, nextKeys)) continue
    add(item, item)
  }
  // BUG-817: the loader (`pendingItemsOf`) reads at most MAX_PENDING_ITEMS. Without the same
  // cap here a 20 + 20 merge wrote 40 rows and the next load silently dropped the preserved
  // old rows. `next` (freshly read) wins the limited slots; the saved list now round-trips.
  return out.slice(0, MAX_PENDING_ITEMS)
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
