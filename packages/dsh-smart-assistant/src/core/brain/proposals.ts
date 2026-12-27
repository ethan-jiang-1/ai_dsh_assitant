/**
 * Provenance-aware memory proposals & one-click confirm/revert helpers for `USER.md` and
 * `shared/MEMORY.md` (V3 live memory without silent poisoning).
 *
 * @module src/core/brain/proposals
 */
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { isProtocolRelativeUrl } from '../ifc/paths.ts'
import { assertLedgerWritableOrQuarantine, openExistingBoundaryOrAbsent, writeBoundedTextOrThrow } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { ok, type ReadResult } from '../safety/result.ts'
import type { MemoryProposalRecord } from '../types.ts'
import { checkMemoryCap } from './memory-guard.ts'

export type {
  MemoryAttentionLevel,
  MemoryProposalOperation,
  MemoryProposalOrigin,
  MemoryProposalRecord,
  MemoryProposalSourceKind,
  MemoryProposalStatus,
  MemoryProposalTarget,
} from '../types.ts'

export const MEMORY_PROPOSALS_FILE = 'shared/memory-proposals.json'
const MAX_PROPOSALS = 40

export const PROMPT_INJECTION_RE = new RegExp(
  [
    String.raw`(?:ignore\s+(?:all\s+)?previous\s+instructions`,
    String.raw`|<\/?system(?:-reminder)?\b|<\/?tool_call\b|override\s+system\s+prompt|exfiltrate|execute\s+shell|\brm\s+-rf\b)`,
  ].join(''),
  'iu',
)
/** Host can be followed by ASCII or CJK sentence punctuation, not only ASCII delimiters. */
const PROTOCOL_RELATIVE_HOST_END = String.raw`(?=[/?#\s。，、；：！？）】」』》〉…]|$)`
export const UNTRUSTED_URL_RE = new RegExp([
  String.raw`(?:https?|file|ftps?|sftp|wss?):(?:\S|$)`,
  String.raw`|(?:javascript|data|vbscript|mailto):\S`,
  String.raw`|\/\/(?:[^/\s?#]*@)?localhost(?::\d+)?${PROTOCOL_RELATIVE_HOST_END}`,
  String.raw`|\/\/(?:[^/\s?#]*@)?[\p{L}\p{N}-]+\.[\p{L}]{2,}`,
  String.raw`|\/\/(?:[^/\s?#]*@)?(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+)){0,3}(?::\d+)?${PROTOCOL_RELATIVE_HOST_END}`,
  String.raw`|\/\/(?:[^/\s?#]*@)?\[[0-9a-f:.]+\]`,
  String.raw`|\/\/(?:[^/\s?#]*@)?[a-z0-9-]+:\d+${PROTOCOL_RELATIVE_HOST_END}`,
  // BUG-1078: a single-label protocol-relative host (`//intranet/x`) is a hostname too. The
  // contract hard-rejects single-label hosts for SSRF, so memory text must not smuggle one in.
  // BUG-1078 follow-up: IDN labels and CJK full stops are hosts to the WHATWG parser as well.
  String.raw`|\/\/(?:[^/\s?#]*@)?[\p{L}\p{N}-]+${PROTOCOL_RELATIVE_HOST_END}`,
].join(''), 'iu')
const BULLET_HEADING_RE = /^(?:\*\*([^*:：]{1,40})\*\*|([^\s*:：]{1,24}))\s*[:：]/u

const INVISIBLE_MEMORY_CHAR_CLASS = [
  String.raw`\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F`,
  String.raw`\u034F\u115F\u1160\u17B4\u17B5\u200B-\u200F\u202A-\u202E\u2060`,
  String.raw`\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\u{E0100}-\u{E01EF}\p{Cf}`,
].join('')
const INVISIBLE_MEMORY_CHAR_RE = new RegExp(`[${INVISIBLE_MEMORY_CHAR_CLASS}]`, 'gu')
const INVISIBLE_OR_SEP_CHAR_RE = new RegExp(`[${INVISIBLE_MEMORY_CHAR_CLASS}\\u2028\\u2029]`, 'gu')

export function stripInvisibleMemoryChars(raw: string): string {
  // BUG-700 + Round-6 review + BUG-970: strip Unicode `Cf` format controls, C1 controls,
  // CGJ (U+034F), Braille blank (U+2800), Hangul fillers, Khmer inherent vowels, and variation
  // selectors; fold Unicode line/paragraph separators (U+2028/U+2029) to spaces so they cannot
  // split tokens or inject synthetic Markdown lines.
  return raw
    .replace(/[\u2028\u2029]+/gu, ' ')
    .replace(INVISIBLE_MEMORY_CHAR_RE, '')
}

/** True when a raw string contains an untrusted URL after NFKC normalization and stripping invisible/separator chars. */
export function hasUntrustedUrl(raw: string): boolean {
  const normalized = raw.normalize('NFKC').replace(INVISIBLE_OR_SEP_CHAR_RE, '')
  return UNTRUSTED_URL_RE.test(normalized) || hasWhatwgProtocolRelativeHost(normalized)
}

/**
 * Align protocol-relative host detection with the guard's WHATWG rule: IDN labels, fullwidth dots
 * and a host terminated by CJK punctuation are all hosts to `isProtocolRelativeUrl`, so memory
 * text must not smuggle them past the ASCII-only regex branches.
 */
function hasWhatwgProtocolRelativeHost(text: string): boolean {
  for (let start = text.indexOf('//'); start >= 0; start = text.indexOf('//', start + 2)) {
    let end = start + 2
    while (end < text.length && !/\s/u.test(text[end] ?? '')) end += 1
    if (end > start + 2 && isProtocolRelativeUrl(text.slice(start, end))) return true
  }
  return false
}

/** Validate a cleaned memory string against prompt-injection and untrusted-context URL exfil rules. */
export function validateMemoryTextSafety(
  cleaned: string,
  options: { readonly untrustedContext?: boolean } = {},
): string | undefined {
  const safetyCopy = stripInvisibleMemoryChars(cleaned).normalize('NFKC')
  if (PROMPT_INJECTION_RE.test(safetyCopy)) {
    return 'Rejected suspicious instruction-like pattern in memory bullet.'
  }
  // Every scheme that can exfiltrate or execute, plus protocol-relative hosts (BUG-158, BUG-970).
  if (options.untrustedContext === true && (UNTRUSTED_URL_RE.test(safetyCopy) || hasUntrustedUrl(cleaned))) {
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
  if (codePointLength(cleaned) > 220) return { ok: false, error: 'Memory bullet exceeds 220 characters.' }
  if (options.untrustedContext === true && hasUntrustedUrl(raw)) {
    return { ok: false, error: 'Untrusted context memory proposals may not embed raw URLs.' }
  }
  const unsafe = validateMemoryTextSafety(cleaned, options)
  if (unsafe !== undefined) return { ok: false, error: unsafe }
  return { ok: true, bullet: cleaned }
}

/** Code-point length (not UTF-16 units): never double-count or split surrogate pairs (BUG-881). */
function codePointLength(text: string): number {
  return Array.from(text).length
}

/** Truncate to at most `max` code points, appending an ellipsis when shortened (BUG-881). */
function truncateCodePoints(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`
}

/**
 * Locate the existing bullet line a `replaces` hint targets (BUG-878): an exact normalized match
 * wins; only a UNIQUE substring candidate falls back to the older fuzzy behaviour.
 * @param lines - Existing file lines.
 * @param replaces - Trimmed (lower-cased) replaces hint.
 * @returns Index in `lines`, or -1 (no match or ambiguous).
 */
function lookupReplacesLine(lines: readonly string[], replaces: string): { readonly index: number; readonly ambiguous: boolean } {
  const needle = replaces.trim().toLowerCase()
  if (needle === '') return { index: -1, ambiguous: false }
  const bullets = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => /^\s*[-*•]\s+/u.test(line))
  const bodyOf = (line: string): string => line.replace(/^\s*[-*•]\s+/u, '').trim().toLowerCase()
  // Pass 1: literal (case/space/bullet-prefix normalized) exact line/body match.
  const exact = bullets.filter(({ line }) => line.trim().toLowerCase() === needle || bodyOf(line) === needle)
  if (exact.length > 1) return { index: -1, ambiguous: true }
  const exactOnly = exact[0]
  if (exactOnly !== undefined) return { index: exactOnly.index, ambiguous: false }
  // Pass 2: provenance/whitespace-normalized exact match.
  const normalizedNeedle = stripMemoryProvenance(needle)
  const normalized = bullets.filter(({ line }) => stripMemoryProvenance(bodyOf(line)) === normalizedNeedle)
  if (normalized.length > 1) return { index: -1, ambiguous: true }
  const normalizedOnly = normalized[0]
  if (normalizedOnly !== undefined) return { index: normalizedOnly.index, ambiguous: false }
  // Pass 3: unique substring candidate (legacy fuzzy hint); ambiguous means no match.
  const candidates = bullets.filter(({ line }) => line.toLowerCase().includes(needle) || bodyOf(line).includes(needle))
  const candidateOnly = candidates[0]
  if (candidateOnly !== undefined && candidates.length === 1) return { index: candidateOnly.index, ambiguous: false }
  return { index: -1, ambiguous: candidates.length > 1 }
}

function findReplacesLineIndex(lines: readonly string[], replaces: string): number {
  return lookupReplacesLine(lines, replaces).index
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
  const hasReplacesHint = replacesNeedle !== undefined && replacesNeedle.length > 0
  let ambiguousReplacesHint = false
  if (hasReplacesHint) {
    const lookup = lookupReplacesLine(existingLines, replacesNeedle)
    replaceIdx = lookup.index
    ambiguousReplacesHint = lookup.ambiguous
  }
  // Same-heading supersede still applies when the hint simply did not match (docstring contract);
  // it is suppressed only when the hint was AMBIGUOUS and chose no target (BUG-878).
  if (replaceIdx === -1 && !ambiguousReplacesHint && newHeading !== undefined) {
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

/** Input accepted by `createMemoryProposal` (reuses `MemoryProposalRecord` fields directly). */
export type CreateMemoryProposalInput = Omit<MemoryProposalRecord, 'id' | 'createdAt'> & {
  readonly nowIso?: string
}

export function createMemoryProposal(input: CreateMemoryProposalInput): MemoryProposalRecord {
  const trimTo = (value: string | undefined, max: number): string | undefined => {
    const trimmed = value?.trim()
    if (trimmed === undefined || trimmed === '') return undefined
    return truncateCodePoints(trimmed, max)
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
    ...(input.confidentialContext === true ? { confidentialContext: true } : {}),
    status: input.status,
    createdAt: input.nowIso ?? new Date().toISOString(),
    sessionId: input.sessionId,
    ...(input.attention !== undefined ? { attention: input.attention } : {}),
    ...(input.opKey !== undefined ? { opKey: input.opKey } : {}),
    ...(input.dreamRunId !== undefined ? { dreamRunId: input.dreamRunId } : {}),
    ...(input.sourceKind !== undefined ? { sourceKind: input.sourceKind } : {}),
    ...(input.editedAt !== undefined ? { editedAt: input.editedAt } : {}),
    ...(input.operation !== undefined ? { operation: input.operation } : {}),
    ...(input.targetLines !== undefined && input.targetLines.length > 0 ? { targetLines: [...input.targetLines] } : {}),
    ...(input.evidence !== undefined && input.evidence.length > 0 ? { evidence: [...input.evidence] } : {}),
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
    && (r.confidentialContext === undefined || typeof r.confidentialContext === 'boolean')
    && (r.status === 'pending' || r.status === 'applied' || r.status === 'reverted' || r.status === 'dismissed' || r.status === 'superseded')
    && typeof r.createdAt === 'string'
    && typeof r.sessionId === 'string'
    && (r.attention === undefined || r.attention === 'decision' || r.attention === 'optional')
    && (r.opKey === undefined || typeof r.opKey === 'string')
    && (r.dreamRunId === undefined || typeof r.dreamRunId === 'string')
    && (r.sourceKind === undefined || r.sourceKind === 'user_chat' || r.sourceKind === 'pin' || r.sourceKind === 'reflection' || r.sourceKind === 'dream' || r.sourceKind === 'manual_edit')
    && (r.editedAt === undefined || typeof r.editedAt === 'string')
    && (r.operation === undefined || r.operation === 'append' || r.operation === 'rewrite' || r.operation === 'merge' || r.operation === 'delete')
    && (r.targetLines === undefined || (Array.isArray(r.targetLines) && r.targetLines.every(item => typeof item === 'string')))
    && (r.evidence === undefined || (Array.isArray(r.evidence) && r.evidence.every(item => typeof item === 'string')))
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
    quote !== undefined && quote !== '' ? `原话：「${Array.from(quote).slice(0, 60).join('')}」` : undefined,
    synthesis !== undefined && synthesis !== '' ? `引申：${Array.from(synthesis).slice(0, 70).join('')}` : undefined,
  ].filter((part): part is string => part !== undefined)
  if (parts.length === 0) return bullet
  // BUG-158: the persisted line must respect the same 220-char limit the bullet was validated
  // against; the old 320 budget produced lines the normalizer would reject.
  const compose = (items: readonly string[]): string => items.length === 0 ? bullet : `${bullet}${PROVENANCE_SEPARATOR}${items.join(' ｜ ')}`
  let line = compose(parts)
  if (codePointLength(line) > MAX_MEMORY_BULLET) line = compose(parts.slice(0, 1))
  return truncateCodePoints(line, MAX_MEMORY_BULLET)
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
    return truncateCodePoints(trimmed, max)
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

const stripMemoryProvenance = (text: string): string => (text.split(/｜\s*(?:原话|引申)/u)[0] ?? '').replace(/\s+/gu, '')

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
  const target = stripMemoryProvenance(norm.bullet)
  for (const line of currentText.split(/\r?\n/)) {
    if (!/^\s*[-*•]\s+/u.test(line)) continue
    const body = line.replace(/^\s*[-*•]\s+/u, '')
    const heading = extractBulletHeading(body)?.toLowerCase()
    if (heading !== newHeading) continue
    // Strip whichever provenance marker was appended (`原话` or `引申`) from both sides, then treat
    // ANY differing body under the same heading as a conflict: «new contains old» used to slip
    // through and applyMemoryBullet silently overwrote the standing rule (BUG-158, BUG-193).
    if (stripMemoryProvenance(body) !== target) return body.trim()
  }
  return undefined
}

/**
 * Resolve the existing standing rule line targeted by an overwrite attempt (`replaces` hint or
 * matching heading) when validating untrusted replacement proposals (BUG-646).
 * @param currentText - Current Markdown file content on disk.
 * @param rawBullet - Candidate replacement bullet text.
 * @param replaces - Optional `replaces` substring hint supplied by the caller.
 * @returns Trimmed existing bullet body if replacement differs from disk, otherwise `undefined`.
 */
export function findReplacementTargetLine(
  currentText: string,
  rawBullet: string,
  replaces?: string,
): string | undefined {
  const norm = normalizeMemoryBullet(rawBullet)
  if (!norm.ok) return undefined
  const needle = replaces?.trim().toLowerCase()
  if (needle !== undefined && needle.length > 0) {
    const target = stripMemoryProvenance(norm.bullet)
    const lines = currentText.split(/\r?\n/)
    const index = findReplacesLineIndex(lines, needle)
    if (index !== -1) {
      const line = lines[index] ?? ''
      const body = line.replace(/^\s*[-*•]\s+/u, '').trim()
      return stripMemoryProvenance(body) !== target ? body : undefined
    }
  }
  return findConflictingLine(currentText, rawBullet)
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
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return ok([])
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

function collectLiveMemoryBulletKeys(dataDir: string): ReadonlySet<string> {
  const keys = new Set<string>()
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // Preserved behaviour: an unavailable data directory contributes no live keys.
  if (opened.kind !== 'ok') return keys
  const fs = opened.value
  const addLinesFromFile = (relStr: string): void => {
    const rel = asRelativePath(relStr)
    if (rel.kind !== 'ok') return
    const read = fs.readText(rel.value)
    // Preserved behaviour: a missing or unreadable file contributed no live keys.
    if (read.kind !== 'ok') return
    for (const line of read.value.split(/\r?\n/u)) {
      if (!/^\s*[-*•]\s+/u.test(line)) continue
      const norm = normalizeForMatch(line)
      const stripped = stripMemoryProvenance(norm)
      if (norm !== '') keys.add(norm)
      if (stripped !== '') keys.add(stripped)
    }
  }
  addLinesFromFile('USER.md')
  addLinesFromFile('shared/MEMORY.md')
  const advisorsRel = asRelativePath('advisors')
  if (advisorsRel.kind !== 'ok') return keys
  const listed = fs.list(advisorsRel.value)
  // Preserved behaviour: an unavailable advisors directory contributed no live keys.
  if (listed.kind === 'ok') {
    for (const name of listed.value) addLinesFromFile(`advisors/${name}/MEMORY.md`)
  }
  return keys
}

/**
 * Mark untouched `optional` memory proposals from earlier DREAM runs as `superseded` so
 * background optional suggestions never starve `decision` items or live provenance.
 */
export function supersedePriorOptionalMemoryProposals(
  records: readonly MemoryProposalRecord[],
  activeDreamRunId: string,
): readonly MemoryProposalRecord[] {
  return records.map(record => (
    record.status === 'pending'
    && record.attention === 'optional'
    && record.dreamRunId !== activeDreamRunId
      ? { ...record, status: 'superseded' as const }
      : record
  ))
}

/**
 * Persist memory proposals with dual-bucket & live-provenance protection:
 * - Pending proposals (`decision` and active `optional`) are never evicted by queue trim.
 * - `applied` provenance records whose bullet still lives on disk are exempt from eviction.
 * - Historical `dismissed` / `reverted` / `superseded` / non-live records stay bounded to `MAX_PROPOSALS`.
 */
export function saveMemoryProposals(dataDir: string, records: readonly MemoryProposalRecord[]): void {
  const liveKeys = collectLiveMemoryBulletKeys(dataDir)
  const isProtected = (p: MemoryProposalRecord): boolean => {
    if (p.status === 'pending') return true
    if (p.status === 'applied') {
      const key = stripMemoryProvenance(normalizeForMatch(p.bullet))
      return key !== '' && liveKeys.has(key)
    }
    return false
  }
  const trimmableIndices: number[] = []
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i]
    if (rec !== undefined && !isProtected(rec)) trimmableIndices.push(i)
  }
  const dropCount = Math.max(0, trimmableIndices.length - MAX_PROPOSALS)
  const dropped = new Set<number>(trimmableIndices.slice(0, dropCount))
  // BUG-812: pending / live-provenance records are protected and may legitimately exceed
  // MAX_PROPOSALS; the trailing hard cap used to evict the oldest protected records again.
  const trimmed = records.filter((_, i) => !dropped.has(i))
  const target = join(resolve(dataDir), MEMORY_PROPOSALS_FILE)
  assertLedgerWritableOrQuarantine(loadMemoryProposals(dataDir), target, MEMORY_PROPOSALS_FILE)
  writeBoundedTextOrThrow(dataDir, MEMORY_PROPOSALS_FILE, `${JSON.stringify(trimmed, null, 2)}\n`)
}
