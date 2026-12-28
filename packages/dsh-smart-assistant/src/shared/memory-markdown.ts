/**
 * Shared memory-bullet, provenance, starter-placeholder, and commitment-ledger parsers.
 *
 * Single source of truth consumed by both `src/core/` and `src/client/`.
 * Zero `@deepseek-ai/*`, zero `node:*`, type-only imports from `../core/types.ts`.
 *
 * @module dsh-smart-assistant/shared/memory-markdown
 */
import type { MemoryProposalRecord } from '../core/types.ts'

/** Canonical bullet-line prefix matcher shared across memory & dream parsers. */
export const MEMORY_BULLET_LINE_RE = /^\s*[-*•]\s+/u

/** Known factory starter placeholder fragments shipped in `packs/executive-cabinet/USER.md`. */
export const KNOWN_FACTORY_SEED_PLACEHOLDERS: readonly string[] = [
  '（首次对话或随时手动补充你当前最关心的 1–3 件大事）',
  '首次对话或随时手动补充你当前最关心的 1–3 件大事',
  '（当前无记录）',
  '(当前无记录)',
]

const SEED_FOCUS_RE = /^\*\*当前阶段重点\*\*\s*[:：]\s*（?首次对话或随时手动补充/u
const HEADING_ALLOW_SLASH_RE = /^(?:\*\*([^*:：]{2,40})\*\*|([^\s*:：]{2,24}))\s*[:：](?:\s*(.*))?$/u
const HEADING_NO_SLASH_RE = /^(?:\*\*([^*:：]{2,40})\*\*|([^\s*:：/]{2,24}))\s*[:：](?:\s*(.*))?$/u
const PROVENANCE_TAIL_RE = /[｜|]\s*(?:(?:原话|引申)(?:\s*[:：])?|(?:Quote|Synthesis)\s*[:：])/iu
const INLINE_PROVENANCE_SPLIT_RE = /\s*[｜|]\s*(?=(?:原话|引申|Quote|Synthesis)\s*[:：])/iu
const COMMITMENT_LINE_RE = /^- \[( |x|-)\]\s+`([^`]+)`\s+(.*)$/u

/** True when a raw bullet body (with or without leading `- `) is a factory starter placeholder. */
export function isSeedMemoryPlaceholder(rawLineOrBody: string): boolean {
  const norm = rawLineOrBody.trim().replace(MEMORY_BULLET_LINE_RE, '').replace(/\s+/gu, ' ').trim()
  if (norm === '') return true
  if (KNOWN_FACTORY_SEED_PLACEHOLDERS.includes(norm)) return true
  return SEED_FOCUS_RE.test(norm)
}

/**
 * Extract the bold or plain topic heading label of a memory bullet, or `undefined`.
 * Defaults to `allowSlash: true` so core conflict detection catches `Q4/目标：` and bold `**file**:`;
 * UI grouping passes `allowSlash: false` to avoid collapsing slash paths into topic headers.
 */
export function extractMemoryBulletHeading(
  bullet: string,
  options: { readonly allowSlash?: boolean } = {},
): string | undefined {
  const trimmed = bullet.trim()
  if (/^[a-z]+:\/\//iu.test(trimmed)) return undefined
  const re = options.allowSlash === false ? HEADING_NO_SLASH_RE : HEADING_ALLOW_SLASH_RE
  const match = re.exec(trimmed)
  if (match === null) return undefined
  const boldLabel = match[1]?.trim()
  const plainLabel = match[2]?.trim()
  const label = boldLabel ?? plainLabel ?? ''
  if (label.length < 2) return undefined
  if (boldLabel === undefined && /^(?:https?|ftp|file)$/iu.test(label)) return undefined
  return label
}

/** Split a memory bullet into an optional topic heading and display body for UI grouping. */
export function splitMemoryHeadingAndBody(text: string): { readonly topic?: string; readonly displayBody: string } {
  const trimmed = text.trim()
  if (/^[a-z]+:\/\//iu.test(trimmed)) return { displayBody: text }
  const match = HEADING_NO_SLASH_RE.exec(trimmed)
  if (match === null) return { displayBody: text }
  const boldLabel = match[1]?.trim()
  const plainLabel = match[2]?.trim()
  const label = boldLabel ?? plainLabel ?? ''
  const rest = (match[3] ?? '').trim()
  if (label.length < 2 || rest === '') return { displayBody: text }
  if (boldLabel === undefined && /^(?:https?|ftp|file)$/iu.test(label)) return { displayBody: text }
  return { topic: label, displayBody: rest }
}

/** Strip trailing Chinese (`｜原话`/`｜引申`) or English (`| Quote:`/`| Synthesis:`) provenance and whitespace (case-insensitive). */
export function stripMemoryProvenance(text: string): string {
  const m = PROVENANCE_TAIL_RE.exec(text)
  const head = m !== null ? text.slice(0, m.index) : text
  return head.replace(/\s+/gu, '')
}

/** Split inline provenance tags out of a rendered memory bullet body (case-insensitive, `|` or `｜`, `:` or `：`). */
export function splitMemoryInlineProvenance(rawText: string): {
  readonly text: string
  readonly inlineQuote?: string
  readonly inlineSynthesis?: string
} {
  const parts = rawText.split(INLINE_PROVENANCE_SPLIT_RE)
  const text = (parts[0] ?? rawText).trim()
  let inlineQuote: string | undefined
  let inlineSynthesis: string | undefined
  for (let i = 1; i < parts.length; i += 1) {
    const seg = (parts[i] ?? '').trim()
    const qm = /^(?:原话|Quote)\s*[:：]\s*(.+)$/iu.exec(seg)
    if (qm?.[1] !== undefined) {
      inlineQuote = qm[1].replace(/^「|」$/gu, '').trim()
      continue
    }
    const sm = /^(?:引申|Synthesis)\s*[:：]\s*(.+)$/iu.exec(seg)
    if (sm?.[1] !== undefined) {
      inlineSynthesis = sm[1].trim()
    }
  }
  return {
    text: text === '' ? rawText.trim() : text,
    ...(inlineQuote !== undefined && inlineQuote !== '' ? { inlineQuote } : {}),
    ...(inlineSynthesis !== undefined && inlineSynthesis !== '' ? { inlineSynthesis } : {}),
  }
}

/** Normalize a memory line for exact or prefix provenance matching. */
export function normalizeMemoryForMatch(text: string): string {
  return text.replace(MEMORY_BULLET_LINE_RE, '').replace(/\s+/gu, '').toLowerCase()
}

/**
 * Match one rendered memory line back to its newest provenance record, supporting both Chinese
 * (`｜原话` / `｜引申`) and English (`| Quote:` / `| Synthesis:`) tails with `|`/`｜` and `:`/`：`.
 */
export function matchMemoryProposalForLine(
  proposals: readonly MemoryProposalRecord[],
  line: string,
  targetFile?: string,
): MemoryProposalRecord | undefined {
  const normalized = normalizeMemoryForMatch(line)
  if (normalized === '') return undefined
  const scoped = targetFile !== undefined ? proposals.filter(p => p.targetFile === targetFile) : proposals
  for (let i = scoped.length - 1; i >= 0; i -= 1) {
    const proposal = scoped[i]
    if (proposal === undefined) continue
    const candidate = normalizeMemoryForMatch(proposal.bullet)
    if (candidate === '') continue
    if (normalized === candidate) return proposal
    if (normalized.startsWith(candidate)) {
      const tail = normalized.slice(candidate.length)
      if (new RegExp(`^${PROVENANCE_TAIL_RE.source}`, 'iu').test(tail)) return proposal
    }
  }
  return undefined
}

/** One parsed commitment ledger row (`shared/commitments.md`). */
export interface CommitmentRow {
  readonly id: string
  readonly status: 'open' | 'done' | 'cancelled'
  readonly text: string
  readonly dueAt: string
  readonly quote: string
  readonly sourceSessionId: string
  readonly fields: ReadonlyMap<string, string>
}

/** One open overdue commitment line surfaced in review queues. */
export type OverdueCommitment = Omit<CommitmentRow, 'status' | 'fields'>

/**
 * Parse `shared/commitments.md` rows using the LAST `<!-- … -->` on each line so body text
 * containing comment markers cannot swallow metadata fields (BUG-167).
 */
export function parseCommitmentRows(markdown?: string): readonly CommitmentRow[] {
  if (typeof markdown !== 'string' || markdown === '') return []
  const out: CommitmentRow[] = []
  for (const rawLine of markdown.split(/\r?\n/u)) {
    const match = COMMITMENT_LINE_RE.exec(rawLine.trim())
    if (match === null) continue
    const body = (match[3] ?? '').trim()
    const open = body.lastIndexOf('<!--')
    if (open < 0 || !body.endsWith('-->')) continue
    const text = body.slice(0, open).trim()
    const fields = new Map<string, string>()
    for (const part of body.slice(open + 4, -3).split('|')) {
      const eq = part.indexOf('=')
      if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim())
    }
    const mark = match[1]
    out.push({
      id: match[2] ?? '',
      status: mark === ' ' ? 'open' : mark === 'x' ? 'done' : 'cancelled',
      text,
      dueAt: fields.get('due') ?? '',
      quote: fields.get('quote') ?? '',
      sourceSessionId: fields.get('session') ?? 'unknown',
      fields,
    })
  }
  return out
}

/** Open commitments whose due date has already elapsed. */
export function overdueCommitments(markdown: string, now: number = Date.now()): readonly OverdueCommitment[] {
  return parseCommitmentRows(markdown)
    .filter(r => r.status === 'open' && r.dueAt !== '' && Number.isFinite(Date.parse(r.dueAt)) && Date.parse(r.dueAt) < now)
    .map(({ id, text, dueAt, quote, sourceSessionId }) => ({ id, text, dueAt, quote, sourceSessionId }))
}
