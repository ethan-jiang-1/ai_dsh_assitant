/**
 * Unified Growth Proposal pure kernel (`src/core/growth/proposals`, V6 Slice 2):
 *
 * Manages durable instruction-tier and knowledge-ingestion growth proposals under
 * `<cabinetHome>/shared/growth-proposals.json`:
 * - Enforces DSH upstream `SKILL_NAME_RE` (strict ASCII kebab-case), `description <= 500` chars
 *   (because `dsh-tool-skill` publishes ONLY `[name, description]` to the model, P0-1),
 *   `metadata.title` human display name, and `<= 120` line skill budget to prevent patchwork bloat.
 * - Rejects prompt-injection patterns and (under untrusted contexts) external URLs before any
 *   instruction-tier proposal can be queued or applied.
 * - Supports both creating a new self-contained `SKILL.md` AND patching an existing skill's
 *   `## Known Failure Modes` section cleanly without spawning competing duplicate skills.
 * - Detects superseded same-topic knowledge documents so older versions archive cleanly into
 *   `.archive/` (dot-prefixed so `catalog.ts` and `index-engine.ts` automatically exclude them).
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/growth/proposals
 */
import { createHash } from 'node:crypto'
import { dirname, extname, join, basename, resolve, sep } from 'node:path'
import { Document, parse as parseYaml, Scalar, stringify as stringifyYaml } from 'yaml'
import { extractFrontmatterBlock } from '../../shared/markdown-scan.ts'
import {
  PROMPT_INJECTION_RE,
  UNTRUSTED_URL_RE,
  applyMemoryBullet,
  findConflictingLine,
  hasUntrustedUrl,
  revertMemoryBullet,
  stripInvisibleMemoryChars,
} from '../brain/proposals.ts'
import { checkMemoryCap } from '../brain/memory-guard.ts'
import {
  assertLedgerWritableOrQuarantine,
  ensureWorkspaceDirectory,
  openExistingBoundaryOrAbsent,
  SafeBoundaryFs,
  writeBoundedTextOrThrow,
} from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { describeFailure, ok, readValueOrAbsent, type ReadResult } from '../safety/result.ts'
import { SKILL_NAME_RE } from '../roster/capabilities.ts'
import type { CabinetPresetId } from '../roster/types.ts'
import type {
  PruneGrowthProposalRecord,
  RuleGrowthProposalRecord,
} from '../internal-types.ts'
import type {
  GrowthProposalRecord,
  GrowthProposalView,
  SkillGrowthProposalRecord,
} from '../types.ts'

export type {
  GrowthProposalBase,
  PruneGrowthProposalRecord,
  RuleGrowthProposalRecord,
} from '../internal-types.ts'
export type {
  GrowthProposalKind,
  GrowthProposalOrigin,
  GrowthProposalRecord,
  GrowthProposalStatus,
  KnowledgeGrowthProposalRecord,
  SkillGrowthProposalRecord,
} from '../types.ts'

export const GROWTH_PROPOSALS_REL = 'shared/growth-proposals.json'
export const MAX_GROWTH_PROPOSALS = 60
export const MAX_SKILL_DESCRIPTION_CHARS = 300
export const MAX_LEARNED_SKILL_LINES = 120
export const MAX_SKILL_BODY_CHARS = 8_000
export const MAX_SKILL_FAILURE_MODE_CHARS = 600
export const MAX_SKILL_TITLE_CHARS = 80

export interface SkillLintInput {
  readonly name: string
  readonly title?: string
  readonly description: string
  readonly body: string
  readonly failureMode?: string
  readonly untrustedContext: boolean
}

export type SkillLintResult =
  | { readonly ok: true; readonly lineCount: number }
  | { readonly ok: false; readonly reason: string }

export function stripInvisibleControls(text: string): string {
  return stripInvisibleMemoryChars(text).trim()
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Generate a strict DSH-compliant ASCII kebab-case skill slug (`SKILL_NAME_RE`). */
export function slugifySkillName(raw: string, fallbackPrefix = 'playbook'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .replace(/-{2,}/gu, '-')
    .slice(0, 48)
    .replace(/-+$/gu, '')
  if (cleaned !== '' && SKILL_NAME_RE.test(cleaned)) return cleaned
  const hash = createHash('sha256').update(raw.trim() || fallbackPrefix).digest('hex').slice(0, 8)
  const prefix = fallbackPrefix.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'playbook'
  return `${prefix}-${hash}`
}

/** Deterministic security & budget lint for a proposed `SKILL.md` (P0-1 + anti-poisoning + anti-bloat). */
export function lintSkillProposal(input: SkillLintInput): SkillLintResult {
  const name = stripInvisibleControls(input.name)
  const title = stripInvisibleControls(input.title ?? '')
  const desc = stripInvisibleControls(input.description)
  const body = stripInvisibleControls(input.body)
  if (!SKILL_NAME_RE.test(name)) {
    return { ok: false, reason: `Skill name "${name}" must be strict ASCII kebab-case matching ${SKILL_NAME_RE.source}.` }
  }
  if (Array.from(title).length > MAX_SKILL_TITLE_CHARS) {
    return { ok: false, reason: `Skill title exceeds ${MAX_SKILL_TITLE_CHARS} chars.` }
  }
  if (desc === '') {
    return { ok: false, reason: 'Skill description (with trigger conditions) is required.' }
  }
  if (Array.from(desc).length > MAX_SKILL_DESCRIPTION_CHARS) {
    return { ok: false, reason: `Skill description exceeds ${MAX_SKILL_DESCRIPTION_CHARS} chars (DSH tool-skill catalog limit).` }
  }
  if (body === '') {
    return { ok: false, reason: 'Skill body cannot be empty.' }
  }
  if (Array.from(body).length > MAX_SKILL_BODY_CHARS) {
    return { ok: false, reason: `Skill body exceeds ${MAX_SKILL_BODY_CHARS} chars.` }
  }
  if (input.failureMode !== undefined && Array.from(stripInvisibleControls(input.failureMode)).length > MAX_SKILL_FAILURE_MODE_CHARS) {
    return { ok: false, reason: `Skill failure mode exceeds ${MAX_SKILL_FAILURE_MODE_CHARS} chars.` }
  }
  const lineCount = body.split(/\r?\n/u).length
  if (lineCount > MAX_LEARNED_SKILL_LINES) {
    return { ok: false, reason: `Skill body has ${lineCount} lines, exceeding the ${MAX_LEARNED_SKILL_LINES}-line anti-bloat budget. Compact older rules before adding new ones.` }
  }
  const combined = `${title}\n${desc}\n${body}`
  const combinedRaw = `${input.title ?? ''}\n${input.description}\n${input.body}`
  if (PROMPT_INJECTION_RE.test(combined.normalize('NFKC'))) {
    return { ok: false, reason: 'Skill proposal rejected by static anti-injection guard.' }
  }
  if (input.untrustedContext && (UNTRUSTED_URL_RE.test(combined.normalize('NFKC')) || hasUntrustedUrl(combinedRaw))) {
    return { ok: false, reason: 'Skill proposal originating from untrusted external context cannot embed external URLs.' }
  }
  return { ok: true, lineCount }
}

/** Validate a skill `targetSeats` array (no newlines, YAML metacharacters, or traversal segments). */
export function areValidSkillTargetSeats(seats: readonly string[]): boolean {
  return seats.every(s => SAFE_SCOPE_RE.test(s))
}

/** Validate a skill `targetTiers` array against canonical cabinet presets. */
export function areValidSkillTargetTiers(tiers: readonly string[]): tiers is readonly CabinetPresetId[] {
  return tiers.every(t => GROWTH_PRESET_IDS.has(t))
}

/** Compose a self-contained DSH-compatible `SKILL.md` document via safe YAML serialization. */
export function composeSkillMarkdown(input: {
  readonly name: string
  readonly title?: string
  readonly description: string
  readonly body: string
  readonly tiers?: readonly CabinetPresetId[]
  readonly seats?: readonly string[]
}): string {
  const cleanName = stripInvisibleControls(input.name)
  if (!SKILL_NAME_RE.test(cleanName)) {
    throw new Error(`Invalid skill name "${cleanName}".`)
  }
  const cleanTitle = input.title !== undefined ? stripInvisibleControls(input.title).replace(/[\r\n]+/gu, ' ').trim() : ''
  const cleanDesc = stripInvisibleControls(input.description).replace(/[\r\n]+/gu, ' ').trim()
  const cleanBody = stripInvisibleControls(input.body)
  if (input.tiers !== undefined && !areValidSkillTargetTiers(input.tiers)) {
    throw new Error('Invalid skill targetTiers entry.')
  }
  if (input.seats !== undefined && !areValidSkillTargetSeats(input.seats)) {
    throw new Error('Invalid skill targetSeats entry.')
  }
  const doc = new Document()
  doc.set('name', cleanName)
  const descScalar = new Scalar(cleanDesc)
  descScalar.type = Scalar.QUOTE_DOUBLE
  doc.set('description', descScalar)
  if (cleanTitle !== '' || (input.tiers !== undefined && input.tiers.length > 0) || (input.seats !== undefined && input.seats.length > 0)) {
    const metadata: Record<string, unknown> = {}
    if (cleanTitle !== '') {
      const titleScalar = new Scalar(cleanTitle)
      titleScalar.type = Scalar.QUOTE_DOUBLE
      metadata.title = titleScalar
    }
    if (input.tiers !== undefined && input.tiers.length > 0) metadata.tiers = [...input.tiers]
    if (input.seats !== undefined && input.seats.length > 0) metadata.seats = [...input.seats]
    doc.set('metadata', metadata)
  }
  const fm = doc.toString({ lineWidth: 0 }).trimEnd()
  return `---\n${fm}\n---\n\n${cleanBody}\n`
}

/**
 * Append a new anti-pattern bullet under `## Known Failure Modes` of an existing `SKILL.md`,
 * enforcing the `MAX_LEARNED_SKILL_LINES` budget and idempotency.
 */
export function applyFailureModePatch(
  existingMarkdown: string,
  failureModeLine: string,
  opts?: { readonly untrustedContext?: boolean },
): { readonly ok: true; readonly nextMarkdown: string; readonly changed: boolean } | { readonly ok: false; readonly reason: string } {
  // BUG-975: fold line/paragraph breaks so failure-mode bullets can never inject new Markdown headings.
  const clean = stripInvisibleControls(failureModeLine)
    .replace(/[\r\n\u2028\u2029]+/gu, ' ')
    .replace(/^[-*•]\s+/u, '')
    .trim()
  if (clean === '') return { ok: false, reason: 'Failure mode text cannot be empty.' }
  if (Array.from(clean).length > MAX_SKILL_FAILURE_MODE_CHARS) {
    return { ok: false, reason: `Failure mode text exceeds ${MAX_SKILL_FAILURE_MODE_CHARS} chars.` }
  }
  if (PROMPT_INJECTION_RE.test(clean.normalize('NFKC'))) {
    return { ok: false, reason: 'Failure mode patch rejected by static anti-injection guard.' }
  }
  if (opts?.untrustedContext === true && (UNTRUSTED_URL_RE.test(clean.normalize('NFKC')) || hasUntrustedUrl(failureModeLine))) {
    return { ok: false, reason: 'Failure mode patch containing external URLs is blocked when derived from untrusted context.' }
  }

  const bullet = `- ${clean}`
  if (existingMarkdown.includes(clean)) {
    return { ok: true, nextMarkdown: existingMarkdown, changed: false }
  }

  const sectionRe = /^##\s+Known Failure Modes\s*$/mu
  let next: string
  if (sectionRe.test(existingMarkdown)) {
    next = existingMarkdown.replace(sectionRe, m => `${m}\n${bullet}`)
  } else {
    next = `${existingMarkdown.trimEnd()}\n\n## Known Failure Modes\n\n${bullet}\n`
  }

  const bodyPart = (extractFrontmatterBlock(next)?.body ?? next).trim()
  const lines = bodyPart.split(/\r?\n/u).length
  if (lines > MAX_LEARNED_SKILL_LINES) {
    return {
      ok: false,
      reason: `Patched skill would reach ${lines} lines (limit ${MAX_LEARNED_SKILL_LINES}). Consolidate existing bullets before patching.`,
    }
  }
  return { ok: true, nextMarkdown: next, changed: true }
}

/** Normalize a filename stem by stripping common version/date/copy suffixes for supersede detection. */
export function normalizeKnowledgeDocStem(fileName: string): string {
  const ext = extname(fileName)
  const stem = basename(fileName, ext).toLowerCase()
  return stem
    .replace(/[\s_-]*(?:v\d+(?:\.\d+)*|ver\d+|rev\d+|final|draft|最新版|终版|修订版|草稿|\(\d+\)|（\d+）)$/giu, '')
    .replace(/[\s_-]*(?:20\d{2}[-_.]?\d{2}[-_.]?\d{2}|20\d{2}q[1-4])$/giu, '')
    .replace(/[\s_-]+/gu, '')
    .trim()
}

/**
 * Find an existing file in `targetDir` that looks like an older version of `incomingFileName`
 * (ignoring dot-prefixed entries such as `.archive/` and `index.yaml`).
 */
export function findSupersededKnowledgeFile(targetDir: string, incomingFileName: string): string | undefined {
  const opened = SafeBoundaryFs.open({ root: targetDir, label: 'knowledge target directory' })
  // fail-open-ok: read-only lookup; no older version when dir missing/unusable | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return undefined
  const listed = opened.value.listEntries()
  // fail-open-ok: read-only lookup; no older version when dir unreadable | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (listed.kind !== 'ok') return undefined
  const incomingBase = basename(incomingFileName)
  const incomingNorm = normalizeKnowledgeDocStem(incomingBase)
  if (incomingNorm.length < 2) return undefined
  for (const entry of [...listed.value].sort((a, b) => a.name.localeCompare(b.name))) {
    const lowerName = entry.name.toLowerCase()
    if (entry.kind !== 'file' || entry.name.startsWith('.') || lowerName === 'index.yaml' || lowerName === 'index.yml') continue
    if (entry.name === incomingBase) return entry.name
    const existingNorm = normalizeKnowledgeDocStem(entry.name)
    if (existingNorm !== '' && existingNorm === incomingNorm) return entry.name
  }
  return undefined
}

export function createGrowthProposalId(seed: string): string {
  return `gp-${createHash('sha256').update(`${seed}:${Date.now()}:${Math.random()}`).digest('hex').slice(0, 10)}`
}

const GROWTH_PROPOSAL_ORIGINS = new Set([
  'user-explicit', 'deliverable-distill', 'correction-distill',
  'sleep-escalation', 'sleep-patch', 'sleep-prune', 'sleep-align',
])
const GROWTH_PROPOSAL_STATUSES = new Set(['pending', 'applied', 'dismissed', 'reverted', 'superseded'])
const GROWTH_ATTENTIONS = new Set(['decision', 'optional'])
const GROWTH_PRESET_IDS = new Set(['cabinet-general', 'cabinet-external', 'cabinet-sealed'])
const GROWTH_CLASSIFICATIONS = new Set(['public', 'internal', 'confidential'])
const GROWTH_TRUSTS = new Set(['curated', 'external-untrusted'])
const GROWTH_SKILL_MODES = new Set(['create', 'patch'])
const GROWTH_SOURCE_KINDS = new Set(['attachment', 'inbox', 'deliverable'])

const isOneOf = (value: unknown, allowed: ReadonlySet<string>): boolean =>
  typeof value === 'string' && allowed.has(value)
const isOptionalString = (value: unknown): boolean => value === undefined || typeof value === 'string'
const isOptionalBoolean = (value: unknown): boolean => value === undefined || typeof value === 'boolean'
const isOptionalNumber = (value: unknown): boolean =>
  value === undefined || (typeof value === 'number' && Number.isFinite(value))
const isOptionalStringArray = (value: unknown): boolean =>
  value === undefined || (Array.isArray(value) && value.every(item => typeof item === 'string'))
const isOptionalSubset = (value: unknown, allowed: ReadonlySet<string>): boolean =>
  value === undefined || (Array.isArray(value) && value.every(item => isOneOf(item, allowed)))

/**
 * Exhaustive shape check for one persisted growth proposal record (BUG-880) — mirrors
 * memory's `isProposalRecord`: base + every optional field type, plus enum domains.
 */
export function isGrowthProposalRecord(value: unknown): value is GrowthProposalRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.id === 'string'
    // Unknown future kinds stay loadable so the lifecycle can still dismiss them (data-model:14).
    && typeof r.kind === 'string'
    && isOneOf(r.origin, GROWTH_PROPOSAL_ORIGINS)
    && isOneOf(r.status, GROWTH_PROPOSAL_STATUSES)
    && typeof r.createdAt === 'string'
    && typeof r.targetScope === 'string'
    && typeof r.title === 'string'
    && typeof r.summary === 'string'
    && typeof r.untrustedContext === 'boolean'
    && isOptionalString(r.resolvedAt)
    && isOptionalString(r.sessionId)
    && (r.attention === undefined || isOneOf(r.attention, GROWTH_ATTENTIONS))
    && isOptionalString(r.opKey)
    && isOptionalString(r.dreamRunId)
    && isOptionalBoolean(r.confidentialContext)
    && isOptionalStringArray(r.evidence)
    && isOptionalString(r.skillSlug)
    && isOptionalString(r.skillDescription)
    && isOptionalString(r.skillBody)
    && (r.skillMode === undefined || isOneOf(r.skillMode, GROWTH_SKILL_MODES))
    && isOptionalString(r.patchFailureMode)
    && isOptionalSubset(r.targetTiers, GROWTH_PRESET_IDS)
    && (r.targetSeats === undefined || (Array.isArray(r.targetSeats) && r.targetSeats.every(item => typeof item === 'string' && SAFE_SCOPE_RE.test(item))))
    && isOptionalString(r.previousContent)
    && isOptionalString(r.writtenRelPath)
    && isOptionalString(r.sourceFileName)
    && (r.sourceKind === undefined || isOneOf(r.sourceKind, GROWTH_SOURCE_KINDS))
    && isOptionalString(r.sourceRef)
    && isOptionalString(r.sourceCoordinate)
    && isOptionalString(r.targetCollectionId)
    && (r.classification === undefined || isOneOf(r.classification, GROWTH_CLASSIFICATIONS))
    && (r.trust === undefined || isOneOf(r.trust, GROWTH_TRUSTS))
    && isOptionalString(r.supersededRelPath)
    && isOptionalString(r.archivedRelPath)
    && isOptionalBoolean(r.supersedeOld)
    && isOptionalNumber(r.chunkCount)
    && isOptionalNumber(r.tocCount)
    && isOptionalString(r.readabilityWarning)
    && isOptionalString(r.targetFile)
    && isOptionalString(r.lineText)
    && isOptionalString(r.appliedBullet)
    && isOptionalString(r.previousLine)
    && isOptionalBoolean(r.appliedNoop)
    && isOptionalString(r.appliedContentSha256)
    && isOptionalString(r.expectedSha256)
}

export function loadGrowthProposals(dataDir: string): ReadResult<readonly GrowthProposalRecord[]> {
  // BUG-975: enforce SafeBoundaryFs so symlinked shared/ or growth-proposals.json returns `escaped`
  // instead of reading outside the cabinet data directory.
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return ok([])
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(GROWTH_PROPOSALS_REL)
  if (rel.kind !== 'ok') return rel
  const parsed = opened.value.readJson<readonly GrowthProposalRecord[]>(
    rel.value,
    (v): v is readonly GrowthProposalRecord[] => Array.isArray(v) && v.every(isGrowthProposalRecord),
  )
  if (parsed.kind === 'absent') return ok([])
  return parsed
}

/** Mark untouched `optional` growth proposals from earlier DREAM runs as `superseded`. */
export function supersedePriorOptionalGrowthProposals(
  records: readonly GrowthProposalRecord[],
  activeDreamRunId: string,
): readonly GrowthProposalRecord[] {
  return records.map(record => (
    record.status === 'pending'
    && record.attention === 'optional'
    && record.dreamRunId !== activeDreamRunId
      ? { ...record, status: 'superseded' as const }
      : record
  ))
}

/**
 * Persist growth proposals while protecting pending `decision` / active proposals from eviction
 * by optional DREAM/sleep items.
 */
export function saveGrowthProposals(dataDir: string, records: readonly GrowthProposalRecord[]): void {
  const isProtected = (r: GrowthProposalRecord): boolean => r.status === 'pending'
  const trimmableIndices: number[] = []
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i]
    if (rec !== undefined && !isProtected(rec)) trimmableIndices.push(i)
  }
  const dropCount = Math.max(0, trimmableIndices.length - MAX_GROWTH_PROPOSALS)
  const dropped = new Set<number>(trimmableIndices.slice(0, dropCount))
  // BUG-812: never re-trim protected pending records with a trailing hard cap.
  const trimmed = records.filter((_, i) => !dropped.has(i))
  // BUG-880 + S3 review: check loader BEFORE mkdir/write; fail closed (throw) on symlink escapes
  // or unreadable ledgers instead of quarantining or writing through an escaped path.
  const target = join(dataDir, GROWTH_PROPOSALS_REL)
  assertLedgerWritableOrQuarantine(loadGrowthProposals(dataDir), target, GROWTH_PROPOSALS_REL)
  writeBoundedTextOrThrow(dataDir, GROWTH_PROPOSALS_REL, `${JSON.stringify(trimmed, null, 2)}\n`)
}

import { allowedGrowthActions } from './lifecycle.ts'

export { allowedGrowthActions, type GrowthAction } from './lifecycle.ts'

/**
 * Attach the server-authoritative action set to each record before it leaves the host.
 *
 * The browser cannot import core RUNTIME code (the client bundle rejects Node imports and the
 * type-only rule is enforced by gate 7b), so shipping the answer is how the panel and the FSM stay
 * one source instead of two tables that drift (BUG-651/662/667).
 *
 * @param records - Proposals to project.
 * @returns The same records plus `allowedActions`.
 */
export function toGrowthProposalViews(
  records: readonly GrowthProposalRecord[],
): readonly GrowthProposalView[] {
  return records.map(record => ({ ...record, allowedActions: allowedGrowthActions(record) }))
}

export function selectActiveGrowthProposals(
  records: readonly GrowthProposalRecord[],
  nowMs = Date.now(),
  receiptTtlMs = 10 * 60_000,
): readonly GrowthProposalRecord[] {
  const active = records.filter((r) => {
    if (r.status === 'pending') return true
    if (r.status === 'applied') {
      const ts = Date.parse(r.resolvedAt ?? r.createdAt)
      return Number.isFinite(ts) && nowMs - ts <= receiptTtlMs
    }
    return false
  })
  if (active.length <= 8) return active
  // BUG-879: never truncate pending proposals with a trailing slice(-8); only the newest eight
  // applied receipts are capped. All pending records stay visible (BUG-812 protection).
  const receipts = active.filter(r => r.status !== 'pending')
  const excess = Math.min(receipts.length, active.length - 8)
  let dropped = 0
  return active.filter((r) => {
    if (r.status !== 'pending' && dropped < excess) {
      dropped += 1
      return false
    }
    return true
  })
}

const SAFE_SCOPE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/u
const SKILL_FILE_REL_RE = new RegExp(
  '^(?:skills/[a-z0-9][a-z0-9-]{0,63}/SKILL\\.md'
  + '|advisors/[a-z0-9][a-z0-9_-]{0,63}/skills/[a-z0-9][a-z0-9-]{0,63}/SKILL\\.md)$',
  'u',
)

/** Check whether a skill `targetScope` is safe (`"shared"` or a single safe seat ID segment). */
export function isSafeSkillTargetScope(targetScope: string): boolean {
  return targetScope === 'shared' || SAFE_SCOPE_RE.test(targetScope)
}

/**
 * Resolve a relative path under `dataDir`, rejecting traversal, symlinks in ANY segment
 * (existing ancestors or leaf), and paths outside `allowedPrefixes` (BUG-884).
 */
function resolveContainedPath(
  dataDir: string,
  relPath: string,
  allowedPrefixes: readonly string[],
): string | undefined {
  const norm = relPath.replaceAll('\\', '/').trim()
  if (norm === '' || norm.startsWith('/') || norm.split('/').some(seg => seg === '..' || seg === '.' || seg === '')) {
    return undefined
  }
  if (!allowedPrefixes.some(prefix => norm.startsWith(prefix))) return undefined
  const rel = asRelativePath(norm)
  if (rel.kind !== 'ok') throw new Error(rel.reason)
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') {
    // Pre-boundary behaviour: a not-yet-created home has no symlink segments to refuse.
    return resolve(dataDir, norm)
  }
  // fail-open-ok: old resolver returned undefined for unusable dataDir | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return undefined
  const resolved = opened.value.resolveContainedPath(rel.value)
  // fail-open-ok: old resolver treated stat failure as unsafe | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (resolved.kind !== 'ok') return undefined
  const rootReal = opened.value.root
  if (resolved.value !== rootReal && !resolved.value.startsWith(`${rootReal}${sep}`)) return undefined
  return resolved.value
}

/** Resolve a skill file path strictly matching `skills/<slug>/SKILL.md` or `advisors/<seat>/skills/<slug>/SKILL.md`. */
export function resolveContainedSkillFilePath(dataDir: string, relPath: string): string | undefined {
  const norm = relPath.replaceAll('\\', '/').trim()
  if (!SKILL_FILE_REL_RE.test(norm)) return undefined
  return resolveContainedPath(dataDir, norm, ['skills/', 'advisors/'])
}

/** Open the dataDir boundary for a mutation, creating a missing home the way the old mkdir+write did. */
function openMutationBoundary(dataDir: string): ReadResult<SafeBoundaryFs> {
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') return ensured
  return SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
}

/** Resolve the relative skill file path inside `<dataDir>` for a skill proposal. */
export function resolveSkillProposalRelPath(targetScope: string, skillSlug: string): string {
  if (!isSafeSkillTargetScope(targetScope)) {
    throw new Error(`Invalid skill targetScope "${targetScope}".`)
  }
  if (!SKILL_NAME_RE.test(skillSlug)) {
    throw new Error(`Invalid skill slug "${skillSlug}".`)
  }
  return targetScope === 'shared'
    ? `skills/${skillSlug}/SKILL.md`
    : `advisors/${targetScope}/skills/${skillSlug}/SKILL.md`
}

/** Merge updated skill metadata into existing YAML frontmatter without losing custom extension keys (`BUG-650`). */
function mergeSkillFrontmatter(
  oldRaw: string,
  newRaw: string,
  meta: {
    readonly slug: string
    readonly title: string
    readonly description: string
    readonly tiers?: readonly CabinetPresetId[]
    readonly seats?: readonly string[]
    readonly hasTiers: boolean
    readonly hasSeats: boolean
  },
): string {
  const oldFm = extractFrontmatterBlock(oldRaw)
  const newFm = extractFrontmatterBlock(newRaw)
  if (oldFm === undefined || newFm === undefined) return newRaw
  let parsed: unknown
  try {
    parsed = parseYaml(oldFm.yaml)
  } catch {
    return newRaw
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return newRaw
  const doc = { ...(parsed as Record<string, unknown>) }
  doc.name = meta.slug
  doc.description = meta.description.replace(/[\r\n]+/gu, ' ').trim()
  const prevMeta = doc.metadata
  const metaObj: Record<string, unknown> = prevMeta !== null && typeof prevMeta === 'object' && !Array.isArray(prevMeta)
    ? { ...(prevMeta as Record<string, unknown>) }
    : {}
  if (meta.title !== '') {
    metaObj.title = meta.title.replace(/[\r\n]+/gu, ' ').trim()
  }
  if (meta.hasTiers) {
    if (meta.tiers !== undefined && meta.tiers.length > 0) metaObj.tiers = [...meta.tiers]
    else delete metaObj.tiers
    delete doc.tiers
  }
  if (meta.hasSeats) {
    if (meta.seats !== undefined && meta.seats.length > 0) metaObj.seats = [...meta.seats]
    else delete metaObj.seats
    delete doc.seats
  }
  if (Object.keys(metaObj).length > 0) doc.metadata = metaObj
  else delete doc.metadata

  const yamlText = stringifyYaml(doc, { lineWidth: 0 }).trimEnd()
  return `---\n${yamlText}\n---\n\n${newFm.body.trim()}\n`
}

export function applySkillProposalOnDisk(
  dataDir: string,
  proposal: SkillGrowthProposalRecord,
  edits?: { readonly title?: string; readonly description?: string; readonly body?: string },
): { readonly ok: true; readonly record: SkillGrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  if (!isSafeSkillTargetScope(proposal.targetScope)) {
    return { ok: false, reason: `Invalid skill targetScope "${proposal.targetScope}".` }
  }
  const slug = proposal.skillSlug ?? slugifySkillName(proposal.title)
  if (!SKILL_NAME_RE.test(slug)) {
    return { ok: false, reason: `Invalid skill slug "${slug}".` }
  }
  const title = stripInvisibleControls(edits?.title ?? proposal.title)
  const description = stripInvisibleControls(edits?.description ?? proposal.skillDescription ?? '')
  const body = stripInvisibleControls(edits?.body ?? proposal.skillBody ?? '')
  if (proposal.targetTiers !== undefined && !areValidSkillTargetTiers(proposal.targetTiers)) {
    return { ok: false, reason: 'Invalid skill targetTiers entry.' }
  }
  if (proposal.targetSeats !== undefined && !areValidSkillTargetSeats(proposal.targetSeats)) {
    return { ok: false, reason: 'Invalid skill targetSeats entry.' }
  }

  const relPath = resolveSkillProposalRelPath(proposal.targetScope, slug)
  if (resolveContainedSkillFilePath(dataDir, relPath) === undefined) {
    return { ok: false, reason: `Skill target path escapes cabinet home or traverses a symlink: "${relPath}".` }
  }
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return { ok: false, reason: `Skill target path is invalid: "${relPath}".` }
  const opened = openMutationBoundary(dataDir)
  if (opened.kind !== 'ok') {
    return { ok: false, reason: `Skill target path is unavailable: "${relPath}" (${describeFailure(opened) ?? opened.kind}).` }
  }
  const boundary = opened.value
  const prevStat = boundary.statEntry(rel.value)
  if (prevStat.kind !== 'absent' && (prevStat.kind !== 'ok' || prevStat.value.kind !== 'file')) {
    return { ok: false, reason: `Skill target path is not a regular file: "${relPath}".` }
  }
  let prevContent: string | undefined
  if (prevStat.kind === 'ok') {
    const read = boundary.readText(rel.value)
    if (read.kind !== 'ok') return { ok: false, reason: `Skill target path is not readable: "${relPath}".` }
    prevContent = read.value
  }

  let finalMarkdown: string
  if (proposal.skillMode === 'patch' && prevContent !== undefined && edits?.body === undefined && proposal.patchFailureMode !== undefined) {
    const patched = applyFailureModePatch(prevContent, proposal.patchFailureMode, { untrustedContext: proposal.untrustedContext })
    if (!patched.ok) return patched
    finalMarkdown = patched.nextMarkdown
  } else {
    const lint = lintSkillProposal({
      name: slug,
      title,
      description,
      body,
      untrustedContext: proposal.untrustedContext,
    })
    if (!lint.ok) return lint
    finalMarkdown = composeSkillMarkdown({
      name: slug,
      title,
      description,
      body,
      ...(proposal.targetTiers !== undefined ? { tiers: proposal.targetTiers } : {}),
      ...(proposal.targetSeats !== undefined ? { seats: proposal.targetSeats } : {}),
    })
    if (prevContent !== undefined) {
      finalMarkdown = mergeSkillFrontmatter(prevContent, finalMarkdown, {
        slug,
        title,
        description,
        ...(proposal.targetTiers !== undefined ? { tiers: proposal.targetTiers } : {}),
        ...(proposal.targetSeats !== undefined ? { seats: proposal.targetSeats } : {}),
        hasTiers: proposal.targetTiers !== undefined,
        hasSeats: proposal.targetSeats !== undefined,
      })
    }
  }
  const written = boundary.writeTextSync(rel.value, finalMarkdown)
  if (written.kind !== 'ok') {
    return { ok: false, reason: `Cannot write skill "${relPath}": ${describeFailure(written) ?? written.kind}` }
  }
  const appliedContentSha256 = sha256Hex(finalMarkdown)

  return {
    ok: true,
    record: {
      ...proposal,
      status: 'applied',
      resolvedAt: new Date().toISOString(),
      title,
      skillSlug: slug,
      skillDescription: description,
      skillBody: body,
      writtenRelPath: relPath,
      appliedContentSha256,
      ...(prevContent !== undefined ? { previousContent: prevContent } : {}),
    },
  }
}

function removeFileAndEmptyParent(dataDir: string, relPath: string): void {
  const opened = SafeBoundaryFs.open({ root: resolve(dataDir), label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return
  const resolved = opened.value.resolveRegularFile(rel.value)
  if (resolved.kind !== 'ok') return
  opened.value.remove(rel.value)
  const parentRelStr = dirname(rel.value).replaceAll('\\', '/')
  if (parentRelStr !== '' && parentRelStr !== '.') {
    const parentRel = asRelativePath(parentRelStr)
    if (parentRel.kind === 'ok') opened.value.removeEmptyDir(parentRel.value)
  }
}

function resolveExistingProposalRelPath(
  explicitRel: string | undefined,
  proposal: SkillGrowthProposalRecord | PruneGrowthProposalRecord,
): string | undefined {
  return explicitRel
    ?? (proposal.skillSlug !== undefined && isSafeSkillTargetScope(proposal.targetScope) && SKILL_NAME_RE.test(proposal.skillSlug)
      ? resolveSkillProposalRelPath(proposal.targetScope, proposal.skillSlug)
      : undefined)
}

/** Losslessly revert an applied `skill` or `prune` proposal on disk. */
export function revertSkillProposalOnDisk(
  dataDir: string,
  proposal: SkillGrowthProposalRecord | PruneGrowthProposalRecord,
):
  | { readonly ok: true; readonly record: SkillGrowthProposalRecord | PruneGrowthProposalRecord }
  | { readonly ok: false; readonly reason: string } {
  const relPath = resolveExistingProposalRelPath(proposal.writtenRelPath, proposal)
  if (relPath === undefined) return { ok: false, reason: 'Missing written skill path to revert.' }
  if (resolveContainedSkillFilePath(dataDir, relPath) === undefined) {
    return { ok: false, reason: `Skill revert path is invalid or traverses a symlink: "${relPath}".` }
  }
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return { ok: false, reason: `Skill revert path is invalid: "${relPath}".` }
  const openedRes = openMutationBoundary(dataDir)
  if (openedRes.kind !== 'ok') {
    return { ok: false, reason: `Skill revert path is unavailable: "${relPath}" (${describeFailure(openedRes) ?? openedRes.kind}).` }
  }
  const opened = openedRes.value
  const currentRead = opened.readText(rel.value)
  if (currentRead.kind !== 'ok' && currentRead.kind !== 'absent') {
    return { ok: false, reason: `Skill revert path is not readable: "${relPath}".` }
  }
  const currentContent = readValueOrAbsent(currentRead, '')
  const alreadyRestored = currentRead.kind === 'ok'
    && proposal.previousContent !== undefined
    && currentContent === proposal.previousContent
  if (proposal.kind === 'prune') {
    // After a prune the file must be absent; restoring over a file that someone recreated would
    // silently clobber their new content.
    if (alreadyRestored) {
      return { ok: true, record: { ...proposal, status: 'reverted', resolvedAt: new Date().toISOString() } }
    }
    if (currentRead.kind === 'ok') {
      return { ok: false, reason: `Skill "${relPath}" was recreated after it was pruned; refusing to overwrite it.` }
    }
    if (proposal.previousContent === undefined) {
      return { ok: false, reason: 'Prune proposal has no saved content to restore.' }
    }
    const written = opened.writeTextSync(rel.value, proposal.previousContent)
    if (written.kind !== 'ok') {
      return { ok: false, reason: `Cannot revert skill "${relPath}": ${describeFailure(written) ?? written.kind}` }
    }
    return {
      ok: true,
      record: { ...proposal, status: 'reverted', resolvedAt: new Date().toISOString() },
    }
  }
  if (alreadyRestored) {
    return { ok: true, record: { ...proposal, status: 'reverted', resolvedAt: new Date().toISOString() } }
  }
  if (proposal.appliedContentSha256 !== undefined) {
    if (currentRead.kind !== 'ok') {
      return { ok: false, reason: `Skill "${relPath}" was removed after it was applied; refusing to overwrite it.` }
    }
    if (sha256Hex(currentContent) !== proposal.appliedContentSha256) {
      return { ok: false, reason: `Skill "${relPath}" changed on disk since it was applied; refusing to overwrite later edits.` }
    }
  }
  if (proposal.previousContent !== undefined) {
    const written = opened.writeTextSync(rel.value, proposal.previousContent)
    if (written.kind !== 'ok') {
      return { ok: false, reason: `Cannot revert skill "${relPath}": ${describeFailure(written) ?? written.kind}` }
    }
  } else {
    removeFileAndEmptyParent(dataDir, relPath)
  }
  return {
    ok: true,
    record: {
      ...proposal,
      status: 'reverted',
      resolvedAt: new Date().toISOString(),
    },
  }
}

/** Archive/remove a learned skill on disk for a confirmed `prune` proposal, preserving `previousContent` for undo. */
export function pruneLearnedSkillOnDisk(
  dataDir: string,
  proposal: PruneGrowthProposalRecord,
): { readonly ok: true; readonly record: PruneGrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = resolveExistingProposalRelPath(proposal.targetFile, proposal)
  if (relPath === undefined) return { ok: false, reason: 'Missing target skill path to prune.' }
  if (resolveContainedSkillFilePath(dataDir, relPath) === undefined) {
    return { ok: false, reason: `Skill prune path is not a valid SKILL.md target or traverses a symlink: "${relPath}".` }
  }
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return { ok: false, reason: `Skill prune path is invalid: "${relPath}".` }
  const openedRes = openMutationBoundary(dataDir)
  if (openedRes.kind !== 'ok') {
    return { ok: false, reason: `Skill prune path is unavailable: "${relPath}" (${describeFailure(openedRes) ?? openedRes.kind}).` }
  }
  const opened = openedRes.value
  const prevStat = opened.statEntry(rel.value)
  if (prevStat.kind !== 'absent' && (prevStat.kind !== 'ok' || prevStat.value.kind !== 'file')) {
    return { ok: false, reason: `Skill prune target is not a regular file: "${relPath}".` }
  }
  let prevContent: string | undefined
  if (prevStat.kind === 'ok') {
    const read = opened.readText(rel.value)
    if (read.kind !== 'ok') return { ok: false, reason: `Skill prune target is not readable: "${relPath}".` }
    prevContent = read.value
  }
  if (proposal.expectedSha256 !== undefined) {
    if (prevContent === undefined) {
      return { ok: false, reason: `Skill prune target "${relPath}" is already gone; refusing to prune again.` }
    }
    if (sha256Hex(prevContent) !== proposal.expectedSha256) {
      return { ok: false, reason: `Skill "${relPath}" changed on disk since the prune was proposed; refusing to delete it.` }
    }
  }
  removeFileAndEmptyParent(dataDir, relPath)
  return {
    ok: true,
    record: {
      ...proposal,
      status: 'applied',
      resolvedAt: new Date().toISOString(),
      writtenRelPath: relPath,
      ...(prevContent !== undefined ? { previousContent: prevContent } : {}),
    },
  }
}

/** Persist an approved `rule` (`sleep-align`) proposal into `shared/MEMORY.md` with 200-line cap & line-level undo (`BUG-650`). */
export function applyRuleProposalOnDisk(
  dataDir: string,
  proposal: RuleGrowthProposalRecord,
): { readonly ok: true; readonly record: RuleGrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = proposal.targetFile ?? 'shared/MEMORY.md'
  if (relPath !== 'shared/MEMORY.md' && relPath !== 'USER.md') {
    return { ok: false, reason: `Unsupported rule target file "${relPath}".` }
  }
  if (resolveContainedPath(dataDir, relPath, ['shared/', 'USER.md']) === undefined) {
    return { ok: false, reason: `Rule target path escapes cabinet home: "${relPath}".` }
  }
  const rawLine = stripInvisibleControls(proposal.lineText ?? proposal.summary).replace(/^[-*•]\s+/u, '').trim()
  if (rawLine === '') return { ok: false, reason: 'Rule proposal lineText is empty.' }
  if (PROMPT_INJECTION_RE.test(rawLine)) return { ok: false, reason: 'Rule proposal rejected by static anti-injection guard.' }

  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return { ok: false, reason: `Rule target path is invalid: "${relPath}".` }
  const openedRes = openMutationBoundary(dataDir)
  if (openedRes.kind !== 'ok') {
    return { ok: false, reason: `Rule target path is unavailable: "${relPath}" (${describeFailure(openedRes) ?? openedRes.kind}).` }
  }
  const opened = openedRes.value
  const prevRead = opened.readText(rel.value)
  if (prevRead.kind !== 'ok' && prevRead.kind !== 'absent') {
    return { ok: false, reason: `Rule target path is not readable: "${relPath}".` }
  }
  const prevContent = readValueOrAbsent(prevRead, '')
  // BUG-971 parity: a rule sharing a heading with a different standing line must not silently
  // overwrite it — freeze the decision for the principal instead.
  const conflicting = findConflictingLine(prevContent, rawLine)
  if (conflicting !== undefined) {
    return {
      ok: false,
      reason: `Rule conflicts with an existing memory line under the same heading: "${conflicting}".`,
    }
  }
  const applied = applyMemoryBullet(prevContent, rawLine, relPath, {
    untrustedContext: proposal.untrustedContext,
  })
  if (!applied.ok) return { ok: false, reason: applied.error }
  if (!applied.alreadyPresent) {
    const written = opened.writeTextSync(rel.value, applied.nextText)
    if (written.kind !== 'ok') {
      return { ok: false, reason: `Cannot write rule target "${relPath}": ${describeFailure(written) ?? written.kind}` }
    }
  }
  return {
    ok: true,
    record: {
      ...proposal,
      status: 'applied',
      resolvedAt: new Date().toISOString(),
      writtenRelPath: relPath,
      appliedBullet: applied.normalizedBullet,
      ...(applied.alreadyPresent ? { appliedNoop: true } : {}),
      ...(applied.replacedLine !== undefined ? { previousLine: applied.replacedLine } : {}),
      previousContent: prevContent,
    },
  }
}

/** Losslessly revert an applied `rule` proposal line-by-line without overwriting concurrent edits (`BUG-650`). */
export function revertRuleProposalOnDisk(
  dataDir: string,
  proposal: RuleGrowthProposalRecord,
): { readonly ok: true; readonly record: RuleGrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = proposal.writtenRelPath ?? proposal.targetFile ?? 'shared/MEMORY.md'
  if (relPath !== 'shared/MEMORY.md' && relPath !== 'USER.md') {
    return { ok: false, reason: `Unsupported rule target file "${relPath}".` }
  }
  if (resolveContainedPath(dataDir, relPath, ['shared/', 'USER.md']) === undefined) {
    return { ok: false, reason: `Rule revert path escapes cabinet home: "${relPath}".` }
  }
  // BUG-703: an `alreadyPresent` apply wrote nothing, so reverting must not delete the pre-existing
  // standing rule — only close the proposal's lifecycle.
  if (proposal.appliedNoop === true) {
    return {
      ok: true,
      record: {
        ...proposal,
        status: 'reverted',
        resolvedAt: new Date().toISOString(),
      },
    }
  }
  const bullet = proposal.appliedBullet ?? stripInvisibleControls(proposal.lineText ?? proposal.summary).replace(/^[-*•]\s+/u, '').trim()
  if (bullet === '') {
    return { ok: false, reason: 'Rule proposal lacks appliedBullet text for revert.' }
  }
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return { ok: false, reason: `Rule revert path is invalid: "${relPath}".` }
  const openedRes = openMutationBoundary(dataDir)
  if (openedRes.kind !== 'ok') {
    return { ok: false, reason: `Rule revert path is unavailable: "${relPath}" (${describeFailure(openedRes) ?? openedRes.kind}).` }
  }
  const opened = openedRes.value
  const currentRead = opened.readText(rel.value)
  if (currentRead.kind !== 'ok' && currentRead.kind !== 'absent') {
    return { ok: false, reason: `Rule revert path is not readable: "${relPath}".` }
  }
  const currentContent = readValueOrAbsent(currentRead, '')
  const reverted = revertMemoryBullet(currentContent, bullet, proposal.previousLine)
  if (!reverted.removed) {
    return { ok: false, reason: `Rule bullet is no longer present in ${relPath}; nothing to revert.` }
  }
  const capErr = checkMemoryCap(currentContent, reverted.nextText, relPath)
  if (capErr !== undefined) return { ok: false, reason: capErr }
  const written = opened.writeTextSync(rel.value, reverted.nextText)
  if (written.kind !== 'ok') {
    return { ok: false, reason: `Cannot revert rule target "${relPath}": ${describeFailure(written) ?? written.kind}` }
  }
  return {
    ok: true,
    record: {
      ...proposal,
      status: 'reverted',
      resolvedAt: new Date().toISOString(),
    },
  }
}
