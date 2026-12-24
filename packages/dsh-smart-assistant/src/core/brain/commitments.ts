/**
 * Explicit commitments ledger (`shared/commitments.md`) with evidence anchors, noise filtering,
 * same-turn idempotent deduplication, and soft cancellation (B4).
 *
 * @module src/core/brain/commitments
 */
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'

export const COMMITMENTS_REL_PATH = 'shared/commitments.md'

export type CommitmentStatus = 'open' | 'done' | 'cancelled'

export interface CommitmentEntry {
  readonly id: string
  readonly text: string
  /** Bounded verbatim quote from the principal or conversation proving the commitment. */
  readonly quote: string
  readonly sourceSessionId: string
  readonly sourceTurn: number
  readonly dueAt?: string
  readonly ownerSeatId?: string
  readonly status: CommitmentStatus
  readonly createdAt: string
  readonly updatedAt: string
  /** Deterministic key for same-turn retry idempotency. */
  readonly dedupeKey: string
}

export interface NewCommitmentInput {
  readonly text: string
  readonly quote: string
  readonly sourceSessionId: string
  readonly sourceTurn: number
  readonly dueAt?: string
  readonly ownerSeatId?: string
  readonly nowIso?: string
}

const NOISE_ONLY_RE = /^(?:hi|hello|thanks|thank you|ok|okay|好的|收到|谢谢|你好|哈哈|嗯+)[!！.。?？\s]*$/iu

/** Reject trivial greetings or blank utterances so noise never pollutes the commitments ledger. */
export function isCommitmentNoise(text: string): boolean {
  const cleaned = text.trim()
  return cleaned.length < 4 || NOISE_ONLY_RE.test(cleaned)
}

export function buildCommitmentDedupeKey(sessionId: string, turn: number, text: string): string {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ')
  return createHash('sha256').update(`${sessionId}|${turn}|${normalized}`).digest('hex').slice(0, 16)
}

function escapeMeta(value: string): string {
  // `<!--` / `-->` inside the body would open a comment the ledger parser cannot see past (BUG-167).
  return value.replace(/[\r\n|]+/g, ' ').replace(/<!--|-->/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Parse `shared/commitments.md` into structured entries (tolerant of prose headers). */
export function parseCommitmentsMarkdown(markdown: string): readonly CommitmentEntry[] {
  const entries: CommitmentEntry[] = []
  const rowRe = /^- \[( |x|-)\]\s+`([^`]+)`\s+(.*)$/u
  for (const line of markdown.split(/\r?\n/)) {
    const m = rowRe.exec(line.trim())
    if (m === null) continue
    // Metadata is the LAST `<!-- … -->` on the line: a body that contains the marker must not
    // swallow the fields (BUG-167).
    const body = (m[3] ?? '').trim()
    const open = body.lastIndexOf('<!--')
    if (open < 0 || !body.endsWith('-->')) continue
    const mark = m[1]
    const id = m[2] ?? ''
    const text = body.slice(0, open).trim()
    const metaRaw = body.slice(open + 4, -3).trim()
    const status: CommitmentStatus = mark === 'x' ? 'done' : (mark === '-' ? 'cancelled' : 'open')
    const fields = new Map<string, string>()
    for (const part of metaRaw.split('|')) {
      const eq = part.indexOf('=')
      if (eq <= 0) continue
      fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim())
    }
    const sourceSessionId = fields.get('session') ?? 'unknown'
    const sourceTurn = Number(fields.get('turn') ?? '0')
    const quote = fields.get('quote') ?? ''
    const dueAt = fields.get('due')
    const ownerSeatId = fields.get('owner')
    const createdAt = fields.get('created') ?? ''
    const updatedAt = fields.get('updated') ?? createdAt
    const dedupeKey = fields.get('dedupe') ?? buildCommitmentDedupeKey(sourceSessionId, sourceTurn, text)
    entries.push({
      id,
      text,
      quote,
      sourceSessionId,
      sourceTurn: Number.isFinite(sourceTurn) ? sourceTurn : 0,
      ...(dueAt !== undefined && dueAt !== '' ? { dueAt } : {}),
      ...(ownerSeatId !== undefined && ownerSeatId !== '' ? { ownerSeatId } : {}),
      status,
      createdAt,
      updatedAt,
      dedupeKey,
    })
  }
  return entries
}

export function sanitizeCommitmentText(raw: string, maxCodePoints = 200): string {
  const escaped = escapeMeta(raw)
  const chars = Array.from(escaped)
  return chars.length > maxCodePoints ? chars.slice(0, maxCodePoints).join('') : escaped
}

/** Render one commitment entry as a Markdown ledger bullet line. */
function renderCommitmentLine(e: CommitmentEntry): string {
  const mark = e.status === 'done' ? 'x' : (e.status === 'cancelled' ? '-' : ' ')
  const metaParts = [
    `session=${escapeMeta(e.sourceSessionId)}`,
    `turn=${e.sourceTurn}`,
    `quote=${escapeMeta(Array.from(e.quote).slice(0, 140).join(''))}`,
    ...(e.dueAt !== undefined ? [`due=${escapeMeta(e.dueAt)}`] : []),
    ...(e.ownerSeatId !== undefined ? [`owner=${escapeMeta(e.ownerSeatId)}`] : []),
    `created=${escapeMeta(e.createdAt)}`,
    `updated=${escapeMeta(e.updatedAt)}`,
    `dedupe=${escapeMeta(e.dedupeKey)}`,
  ]
  return `- [${mark}] \`${e.id}\` ${escapeMeta(e.text)} <!-- ${metaParts.join(' | ')} -->`
}

/** Render structured commitments back into human-readable Markdown with embedded metadata comments. */
export function renderCommitmentsMarkdown(entries: readonly CommitmentEntry[]): string {
  const header = [
    '# 承诺与待办账本（Commitments）',
    '',
    '> 每条记录附带原话片段与来源会话锚点；取消采用软删除（`[-]`）保留历史痕迹。',
    '',
  ]
  if (entries.length === 0) {
    return `${header.join('\n')}（当前无记录）\n`
  }
  const lines = entries.map(renderCommitmentLine)
  return `${header.join('\n')}${lines.join('\n')}\n`
}

/**
 * Update parsed commitment rows in-place within existing markdown, preserving unmanaged lines
 * and custom notes/headings outside parsed entries (BUG-290).
 */
export function updateCommitmentsMarkdown(markdown: string, nextEntries: readonly CommitmentEntry[]): string {
  if (markdown.trim() === '') return renderCommitmentsMarkdown(nextEntries)
  const byId = new Map(nextEntries.map(e => [e.id, e]))
  const rowRe = /^- \[( |x|-)\]\s+`([^`]+)`\s+(.*)$/u
  const emittedIds = new Set<string>()
  const outLines: string[] = []
  for (const rawLine of markdown.replace(/\r?\n$/u, '').split(/\r?\n/u)) {
    const m = rowRe.exec(rawLine.trim())
    const body = (m?.[3] ?? '').trim()
    const open = body.lastIndexOf('<!--')
    if (m !== null && open >= 0 && body.endsWith('-->')) {
      const id = m[2] ?? ''
      const updated = byId.get(id)
      if (updated !== undefined) {
        outLines.push(renderCommitmentLine(updated))
        emittedIds.add(id)
        continue
      }
    }
    outLines.push(rawLine)
  }
  for (const entry of nextEntries) {
    if (!emittedIds.has(entry.id)) {
      outLines.push(renderCommitmentLine(entry))
    }
  }
  return `${outLines.join('\n')}\n`
}

export function loadCommitments(dataDir: string): readonly CommitmentEntry[] {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  // fail-open-ok: read-only commitment projection for prompt snapshot (never written back) | owner: cabinet-core | expires: 2027-06-30
  if (opened.kind !== 'ok') return []
  const rel = asRelativePath(COMMITMENTS_REL_PATH)
  // fail-open-ok: read-only commitment projection for prompt snapshot (never written back) | owner: cabinet-core | expires: 2027-06-30
  if (rel.kind !== 'ok') return []
  const read = opened.value.readText(rel.value)
  // fail-open-ok: read-only commitment projection for prompt snapshot (never written back) | owner: cabinet-core | expires: 2027-06-30
  if (read.kind !== 'ok') return []
  return parseCommitmentsMarkdown(read.value)
}

export function saveCommitments(dataDir: string, entries: readonly CommitmentEntry[]): void {
  atomicWriteFileSync(join(resolve(dataDir), COMMITMENTS_REL_PATH), renderCommitmentsMarkdown(entries))
}

/**
 * Add a commitment with noise filtering and same-turn idempotent deduplication.
 * Returns `{ added: false, entry }` if an identical `(sessionId, turn, text)` already exists,
 * or `{ added: false, reason: 'noise' }` if filtered as trivial chatter.
 */
export function recordCommitment(
  entries: readonly CommitmentEntry[],
  input: NewCommitmentInput,
): { readonly added: true; readonly entry: CommitmentEntry; readonly entries: readonly CommitmentEntry[] }
  | { readonly added: false; readonly reason: 'noise' | 'duplicate'; readonly entry?: CommitmentEntry; readonly entries: readonly CommitmentEntry[] } {
  if (isCommitmentNoise(input.text)) {
    return { added: false, reason: 'noise', entries }
  }
  const dedupeKey = buildCommitmentDedupeKey(input.sourceSessionId, input.sourceTurn, input.text)
  const existing = entries.find(e => e.dedupeKey === dedupeKey)
  if (existing !== undefined) {
    return { added: false, reason: 'duplicate', entry: existing, entries }
  }
  const now = input.nowIso ?? new Date().toISOString()
  const entry: CommitmentEntry = {
    id: `cmt-${dedupeKey.slice(0, 8)}`,
    text: input.text.trim(),
    quote: input.quote.trim().slice(0, 140),
    sourceSessionId: input.sourceSessionId,
    sourceTurn: input.sourceTurn,
    ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
    ...(input.ownerSeatId !== undefined ? { ownerSeatId: input.ownerSeatId } : {}),
    status: 'open',
    createdAt: now,
    updatedAt: now,
    dedupeKey,
  }
  return { added: true, entry, entries: [...entries, entry] }
}

/** Soft-cancel or complete a commitment without physically erasing its audit trail. */
export function transitionCommitment(
  entries: readonly CommitmentEntry[],
  id: string,
  status: CommitmentStatus,
  nowIso: string = new Date().toISOString(),
): readonly CommitmentEntry[] {
  return entries.map(entry =>
    entry.id === id ? { ...entry, status, updatedAt: nowIso } : entry,
  )
}
