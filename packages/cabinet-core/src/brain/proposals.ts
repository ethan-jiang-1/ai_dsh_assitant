/**
 * Provenance-aware memory proposals & one-click confirm/revert helpers for `USER.md` and
 * `shared/MEMORY.md` (V3 live memory without silent poisoning).
 *
 * @module cabinet-core/brain/proposals
 */
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { ok, type ReadResult } from '../safety/result.ts'
import { checkMemoryCap } from './memory-guard.ts'

export const MEMORY_PROPOSALS_FILE = 'shared/memory-proposals.json'
const MAX_PROPOSALS = 40

export type MemoryProposalTarget = 'USER.md' | 'shared/MEMORY.md'
/**
 * `user-explicit` — the bullet IS the principal's verbatim words (BUG-112: only this qualifies).
 * `reflection` — background consolidation derived from direct human utterances.
 * `model-synthesis` — the principal said something, the assistant generalised a standing rule.
 */
export type MemoryProposalOrigin = 'user-explicit' | 'reflection' | 'model-synthesis'
export type MemoryProposalStatus = 'pending' | 'applied' | 'reverted' | 'dismissed'

export interface MemoryProposalRecord {
  readonly id: string
  readonly targetFile: MemoryProposalTarget
  readonly bullet: string
  readonly origin: MemoryProposalOrigin
  readonly untrustedContext: boolean
  readonly status: MemoryProposalStatus
  readonly createdAt: string
  readonly sessionId: string
  /** Verbatim principal words this memory rests on (BUG-112 provenance). */
  readonly sourceQuote?: string
  /** The part the assistant derived on its own, separable from the quote. */
  readonly synthesis?: string
  /** Where the rule applies (`全员沟通` / `研发预算` …). */
  readonly scope?: string
  /** 0–1 self-reported confidence; assumption-like memories also carry `reviewTrigger`. */
  readonly confidence?: number
  /** When this should be re-examined (e.g. `下季度预算复核时`). */
  readonly reviewTrigger?: string
  /** Optional substring/heading target to replace an existing bullet in-place instead of appending. */
  readonly replaces?: string
  /** Original bullet line overwritten during in-place supersede, restored verbatim on 1-click Undo. */
  readonly previousLine?: string
}

const PROMPT_INJECTION_RE = new RegExp(
  [
    String.raw`(?:ignore\s+(?:all\s+)?previous\s+instructions`,
    String.raw`|<system(?:-reminder)?\b|<\/?tool_call\b|override\s+system\s+prompt|exfiltrate|execute\s+shell)`,
  ].join(''),
  'iu',
)
const UNTRUSTED_URL_RE = /(?:https?|file|ftp|javascript|data|vbscript):|\/\/[a-z0-9-]+\.[a-z]{2,}/iu
const BULLET_HEADING_RE = /^(?:\*\*([^*:：]{1,40})\*\*|([^\s*:：]{1,24}))\s*[:：]/u

function stripInvisibleMemoryChars(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/gu, '')
}

/** Validate a cleaned memory string against prompt-injection and untrusted-context URL exfil rules. */
export function validateMemoryTextSafety(
  cleaned: string,
  options: { readonly untrustedContext?: boolean } = {},
): string | undefined {
  if (PROMPT_INJECTION_RE.test(cleaned)) {
    return 'Rejected suspicious instruction-like pattern in memory bullet.'
  }
  // Every scheme that can exfiltrate or execute, plus protocol-relative hosts (BUG-158).
  if (options.untrustedContext === true && UNTRUSTED_URL_RE.test(cleaned)) {
    return 'Untrusted context memory proposals may not embed raw URLs.'
  }
  return undefined
}

function extractBulletHeading(bullet: string): string | undefined {
  const m = BULLET_HEADING_RE.exec(bullet.trim())
  const label = (m?.[1] ?? m?.[2])?.trim()
  return label !== undefined && label.length >= 2 ? label : undefined
}

/** Sanitize and validate a single memory bullet before persisting or queuing. */
export function normalizeMemoryBullet(
  raw: string,
  options: { readonly untrustedContext?: boolean } = {},
): { readonly ok: true; readonly bullet: string } | { readonly ok: false; readonly error: string } {
  const cleaned = stripInvisibleMemoryChars(raw)
    .replace(/[\r\n]+/g, ' ')
    .replace(/^\s*[-*•]\s+/u, '')
    .trim()
  if (cleaned === '') return { ok: false, error: 'Memory bullet must be non-empty.' }
  if (cleaned.length > 220) return { ok: false, error: 'Memory bullet exceeds 220 characters.' }
  const unsafe = validateMemoryTextSafety(cleaned, options)
  if (unsafe !== undefined) return { ok: false, error: unsafe }
  return { ok: true, bullet: cleaned }
}

/**
 * Purely apply a normalized bullet to `USER.md` or `shared/MEMORY.md`, enforcing 200-line / 25 KB cap.
 * Supports clean in-place supersede when `options.replaces` matches an existing bullet line OR when
 * the bullet shares the exact same bold heading (`**Heading**：`) as an existing bullet, returning
 * `replacedLine` so 1-click Undo restores the original line losslessly.
 */
export function applyMemoryBullet(
  currentText: string,
  rawBullet: string,
  /** Cap label; an `advisors/<id>/MEMORY.md` key is allowed when a frozen conflict is accepted (BUG-147). */
  fileLabel: string = 'USER.md',
  options: { readonly untrustedContext?: boolean; readonly replaces?: string } = {},
): {
  readonly ok: true
  readonly nextText: string
  readonly normalizedBullet: string
  readonly alreadyPresent: boolean
  readonly replacedLine?: string
} | { readonly ok: false; readonly error: string } {
  const norm = normalizeMemoryBullet(rawBullet, options)
  if (!norm.ok) return norm
  const line = `- ${norm.bullet}`
  const trimmedBody = currentText.replace(/\r?\n$/u, '')
  const existingLines = trimmedBody === '' ? [] : trimmedBody.split(/\r?\n/)
  if (existingLines.some(l => l.trim() === line)) {
    return { ok: true, nextText: currentText, normalizedBullet: norm.bullet, alreadyPresent: true }
  }

  const replacesNeedle = options.replaces?.trim().toLowerCase()
  const newHeading = extractBulletHeading(norm.bullet)?.toLowerCase()
  let replaceIdx = -1
  if (replacesNeedle !== undefined && replacesNeedle.length > 0) {
    replaceIdx = existingLines.findIndex(l => /^\s*[-*•]\s+/u.test(l) && l.toLowerCase().includes(replacesNeedle))
  }
  if (replaceIdx === -1 && newHeading !== undefined) {
    replaceIdx = existingLines.findIndex((l) => {
      if (!/^\s*[-*•]\s+/u.test(l)) return false
      const existingHeading = extractBulletHeading(l.replace(/^\s*[-*•]\s+/u, ''))?.toLowerCase()
      return existingHeading === newHeading
    })
  }

  let nextText: string
  let replacedLine: string | undefined
  if (replaceIdx !== -1) {
    replacedLine = existingLines[replaceIdx]
    const updatedLines = [...existingLines]
    updatedLines[replaceIdx] = line
    const joined = updatedLines.join('\n').replace(/\n+$/u, '')
    nextText = `${joined}\n`
  } else {
    const base = currentText.trimEnd()
    nextText = base === '' ? `${line}\n` : `${base}\n${line}\n`
  }
  const capErr = checkMemoryCap(currentText, nextText, fileLabel)
  if (capErr !== undefined) return { ok: false, error: capErr }
  return {
    ok: true,
    nextText,
    normalizedBullet: norm.bullet,
    alreadyPresent: false,
    ...(replacedLine !== undefined ? { replacedLine } : {}),
  }
}

/** Purely revert a previously applied bullet line (restoring `previousLine` in-place when superseded). */
export function revertMemoryBullet(
  currentText: string,
  normalizedBullet: string,
  previousLine?: string,
): { readonly nextText: string; readonly removed: boolean } {
  const target = `- ${normalizedBullet.replace(/^\s*[-*•]\s+/u, '').trim()}`
  const trimmedBody = currentText.replace(/\r?\n$/u, '')
  const lines = trimmedBody === '' ? [] : trimmedBody.split(/\r?\n/)
  let removed = false
  const kept: string[] = []
  for (const line of lines) {
    if (!removed && line.trim() === target) {
      removed = true
      if (previousLine !== undefined) kept.push(previousLine)
      continue
    }
    kept.push(line)
  }
  if (!removed) return { nextText: currentText, removed: false }
  const joined = kept.join('\n').replace(/\n+$/u, '')
  return { nextText: joined === '' ? '' : `${joined}\n`, removed: true }
}

export function createMemoryProposal(input: {
  readonly targetFile: MemoryProposalTarget
  readonly bullet: string
  readonly origin: MemoryProposalOrigin
  readonly untrustedContext: boolean
  readonly status: MemoryProposalStatus
  readonly sessionId: string
  readonly sourceQuote?: string
  readonly synthesis?: string
  readonly scope?: string
  readonly confidence?: number
  readonly reviewTrigger?: string
  readonly replaces?: string
  readonly previousLine?: string
  readonly nowIso?: string
}): MemoryProposalRecord {
  const trimTo = (value: string | undefined, max: number): string | undefined => {
    const trimmed = value?.trim()
    if (trimmed === undefined || trimmed === '') return undefined
    return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
  }
  const sourceQuote = trimTo(input.sourceQuote, 220)
  const synthesis = trimTo(input.synthesis, 220)
  const scope = trimTo(input.scope, 60)
  const reviewTrigger = trimTo(input.reviewTrigger, 120)
  return {
    id: `mp-${randomUUID().slice(0, 10)}`,
    targetFile: input.targetFile,
    bullet: input.bullet,
    origin: input.origin,
    untrustedContext: input.untrustedContext,
    status: input.status,
    createdAt: input.nowIso ?? new Date().toISOString(),
    sessionId: input.sessionId,
    ...(sourceQuote !== undefined ? { sourceQuote } : {}),
    ...(synthesis !== undefined ? { synthesis } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(input.confidence !== undefined && Number.isFinite(input.confidence)
      ? { confidence: Math.min(1, Math.max(0, input.confidence)) }
      : {}),
    ...(reviewTrigger !== undefined ? { reviewTrigger } : {}),
    ...(input.replaces !== undefined && input.replaces.trim() !== '' ? { replaces: input.replaces.trim() } : {}),
    ...(input.previousLine !== undefined ? { previousLine: input.previousLine } : {}),
  }
}

function isProposalRecord(value: unknown): value is MemoryProposalRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.id === 'string'
    && (r.targetFile === 'USER.md' || r.targetFile === 'shared/MEMORY.md')
    && typeof r.bullet === 'string'
    && (r.origin === 'user-explicit' || r.origin === 'reflection' || r.origin === 'model-synthesis')
    && typeof r.untrustedContext === 'boolean'
    && (r.status === 'pending' || r.status === 'applied' || r.status === 'reverted' || r.status === 'dismissed')
    && typeof r.createdAt === 'string'
    && typeof r.sessionId === 'string'
    && (r.sourceQuote === undefined || typeof r.sourceQuote === 'string')
    && (r.synthesis === undefined || typeof r.synthesis === 'string')
    && (r.scope === undefined || typeof r.scope === 'string')
    && (r.confidence === undefined || typeof r.confidence === 'number')
    && (r.reviewTrigger === undefined || typeof r.reviewTrigger === 'string')
    && (r.replaces === undefined || typeof r.replaces === 'string')
    && (r.previousLine === undefined || typeof r.previousLine === 'string')
}

const PROVENANCE_SEPARATOR = ' ｜ '
const MAX_MEMORY_BULLET = 220

/**
 * Compose the single bullet line actually written into `USER.md` / `shared/MEMORY.md` (BUG-112).
 * Verbatim principal words stay attributable and any assistant generalisation is explicitly marked,
 * so a later reader can tell「用户原话」from「主理人引申」without archaeology. Bounded to 320 chars.
 */
export function composeMemoryBullet(input: {
  readonly bullet: string
  readonly sourceQuote?: string
  readonly synthesis?: string
}): string {
  const bullet = input.bullet.trim()
  const quote = input.sourceQuote?.trim()
  const synthesis = input.synthesis?.trim()
  const parts = [
    quote !== undefined && quote !== '' ? `原话：「${quote.slice(0, 60)}」` : undefined,
    synthesis !== undefined && synthesis !== '' ? `引申：${synthesis.slice(0, 70)}` : undefined,
  ].filter((part): part is string => part !== undefined)
  if (parts.length === 0) return bullet
  // BUG-158: the persisted line must respect the same 220-char limit the bullet was validated
  // against; the old 320 budget produced lines the normalizer would reject.
  const compose = (items: readonly string[]): string => items.length === 0 ? bullet : `${bullet}${PROVENANCE_SEPARATOR}${items.join(' ｜ ')}`
  let line = compose(parts)
  if (line.length > MAX_MEMORY_BULLET) line = compose(parts.slice(0, 1))
  return line.length > MAX_MEMORY_BULLET ? `${line.slice(0, MAX_MEMORY_BULLET - 1)}…` : line
}

/**
 * Bound and clean the provenance fields written to `memory-proposals.json` (BUG-158 + BUG-375):
 * strips invisible characters and drops any field matching prompt-injection or untrusted URL rules.
 */
export function sanitizeProvenance(
  input: {
    readonly sourceQuote?: string
    readonly synthesis?: string
    readonly scope?: string
    readonly reviewTrigger?: string
  },
  options: { readonly untrustedContext?: boolean } = {},
): { readonly sourceQuote?: string; readonly synthesis?: string; readonly scope?: string; readonly reviewTrigger?: string } {
  const clean = (value: string | undefined, max: number): string | undefined => {
    const trimmed = value === undefined
      ? undefined
      : stripInvisibleMemoryChars(value).replace(/[\u0000-\u001f\u007f]+/gu, ' ').trim()
    if (trimmed === undefined || trimmed === '') return undefined
    if (validateMemoryTextSafety(trimmed, options) !== undefined) return undefined
    return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
  }
  const sourceQuote = clean(input.sourceQuote, 120)
  const synthesis = clean(input.synthesis, 160)
  const scope = clean(input.scope, 40)
  const reviewTrigger = clean(input.reviewTrigger, 60)
  return {
    ...(sourceQuote !== undefined ? { sourceQuote } : {}),
    ...(synthesis !== undefined ? { synthesis } : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(reviewTrigger !== undefined ? { reviewTrigger } : {}),
  }
}

/** Validate raw provenance inputs before writing a proposal (BUG-375). */
export function validateProvenanceSafety(
  input: {
    readonly sourceQuote?: string
    readonly synthesis?: string
    readonly scope?: string
    readonly reviewTrigger?: string
  },
  options: { readonly untrustedContext?: boolean } = {},
): string | undefined {
  for (const raw of [input.sourceQuote, input.synthesis, input.scope, input.reviewTrigger]) {
    if (typeof raw !== 'string') continue
    const cleaned = stripInvisibleMemoryChars(raw).replace(/[\r\n]+/g, ' ').trim()
    if (cleaned === '') continue
    const err = validateMemoryTextSafety(cleaned, options)
    if (err !== undefined) return err
  }
  return undefined
}

const normalizeForMatch = (text: string): string => text
  .replace(/^[-*•]\s+/u, '')
  .replace(/\s+/gu, '')
  .toLowerCase()

/**
 * Find an existing bullet that would be silently overwritten (BUG-112): the same bold/plain heading
 * already carries a materially different standing rule. Callers must freeze a conflict instead of
 * applying, unless the caller explicitly passed `replaces`.
 */
export function findConflictingLine(currentText: string, rawBullet: string): string | undefined {
  const norm = normalizeMemoryBullet(rawBullet)
  if (!norm.ok) return undefined
  const newHeading = extractBulletHeading(norm.bullet)?.toLowerCase()
  if (newHeading === undefined) return undefined
  const stripProvenance = (text: string): string => (text.split(/｜\s*(?:原话|引申)/u)[0] ?? '').replace(/\s+/gu, '')
  const target = stripProvenance(norm.bullet)
  for (const line of currentText.split(/\r?\n/)) {
    if (!/^\s*[-*•]\s+/u.test(line)) continue
    const body = line.replace(/^\s*[-*•]\s+/u, '')
    const heading = extractBulletHeading(body)?.toLowerCase()
    if (heading !== newHeading) continue
    // Strip whichever provenance marker was appended (`原话` or `引申`) from both sides, then treat
    // ANY differing body under the same heading as a conflict: «new contains old» used to slip
    // through and applyMemoryBullet silently overwrote the standing rule (BUG-158, BUG-193).
    const comparable = stripProvenance(body)
    if (comparable !== target) return body.trim()
  }
  return undefined
}

/**
 * Find the provenance record behind one rendered memory line (BUG-112): the newest proposal whose
 * bullet is the prefix of the line (provenance is appended after the bullet) or matches it exactly.
 */
export function findProposalForLine(  proposals: readonly MemoryProposalRecord[],
  line: string,
  targetFile?: string,
): MemoryProposalRecord | undefined {
  const normalized = normalizeForMatch(line)
  if (normalized === '') return undefined
  const scoped = targetFile !== undefined ? proposals.filter(p => p.targetFile === targetFile) : proposals
  for (let index = scoped.length - 1; index >= 0; index -= 1) {
    const proposal = scoped[index]
    if (proposal === undefined) continue
    const candidate = normalizeForMatch(proposal.bullet)
    if (candidate === '') continue
    if (normalized === candidate || normalized.startsWith(`${candidate}｜原话`) || normalized.startsWith(`${candidate}｜引申`)) return proposal
  }
  return undefined
}

export function loadMemoryProposals(dataDir: string): ReadResult<readonly MemoryProposalRecord[]> {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(MEMORY_PROPOSALS_FILE)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<readonly MemoryProposalRecord[]>(
    rel.value,
    (v): v is readonly MemoryProposalRecord[] => Array.isArray(v) && v.every(isProposalRecord),
  )
  if (parsed.kind === 'absent') return ok([])
  return parsed
}

export function saveMemoryProposals(dataDir: string, records: readonly MemoryProposalRecord[]): void {
  const trimmed = records.slice(-MAX_PROPOSALS)
  const loaded = loadMemoryProposals(dataDir)
  if (loaded.kind !== 'ok' && loaded.kind !== 'absent') quarantineCorruptFile(join(resolve(dataDir), MEMORY_PROPOSALS_FILE))
  atomicWriteFileSync(join(resolve(dataDir), MEMORY_PROPOSALS_FILE), `${JSON.stringify(trimmed, null, 2)}\n`)
}
