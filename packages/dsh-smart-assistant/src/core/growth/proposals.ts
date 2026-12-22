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
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { extname, join, basename, resolve, sep } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { applyMemoryBullet, revertMemoryBullet } from '../brain/proposals.ts'
import { atomicWriteFileSync, quarantineCorruptFile } from '../safety/atomic-write.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import { SKILL_NAME_RE } from '../roster/capabilities.ts'
import type { CabinetPresetId } from '../roster/types.ts'
import type { GrowthProposalRecord, GrowthProposalView } from '../types.ts'

export type {
  GrowthProposalKind,
  GrowthProposalOrigin,
  GrowthProposalRecord,
  GrowthProposalStatus,
} from '../types.ts'

export const GROWTH_PROPOSALS_REL = 'shared/growth-proposals.json'
export const MAX_GROWTH_PROPOSALS = 60
export const MAX_SKILL_DESCRIPTION_CHARS = 500
export const MAX_LEARNED_SKILL_LINES = 120

export interface SkillLintInput {
  readonly name: string
  readonly title?: string
  readonly description: string
  readonly body: string
  readonly untrustedContext: boolean
}

export type SkillLintResult =
  | { readonly ok: true; readonly lineCount: number }
  | { readonly ok: false; readonly reason: string }

const INJECTION_RE = new RegExp(
  [
    String.raw`(?:ignore\s+(?:all\s+)?previous\s+instructions`,
    String.raw`|<\/?system\b|<\/?tool_call\b|override\s+system\s+prompt|exfiltrate|execute\s+shell|\brm\s+-rf\b)`,
  ].join(''),
  'iu',
)
const EXTERNAL_URL_RE = /(?:https?|file|ftp|javascript|data|vbscript):\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}/iu
const INVISIBLE_BIDI_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu

export function stripInvisibleControls(text: string): string {
  return text.replace(INVISIBLE_BIDI_RE, '').trim()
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
  const desc = stripInvisibleControls(input.description)
  const body = stripInvisibleControls(input.body)
  if (!SKILL_NAME_RE.test(name)) {
    return { ok: false, reason: `Skill name "${name}" must be strict ASCII kebab-case matching ${SKILL_NAME_RE.source}.` }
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
  const lineCount = body.split(/\r?\n/u).length
  if (lineCount > MAX_LEARNED_SKILL_LINES) {
    return { ok: false, reason: `Skill body has ${lineCount} lines, exceeding the ${MAX_LEARNED_SKILL_LINES}-line anti-bloat budget. Compact older rules before adding new ones.` }
  }
  const combined = `${input.title ?? ''}\n${desc}\n${body}`
  if (INJECTION_RE.test(combined)) {
    return { ok: false, reason: 'Skill proposal rejected by static anti-injection guard.' }
  }
  if (input.untrustedContext && EXTERNAL_URL_RE.test(combined)) {
    return { ok: false, reason: 'Skill proposal originating from untrusted external context cannot embed external URLs.' }
  }
  return { ok: true, lineCount }
}

function yamlQuote(value: string): string {
  const clean = value.replace(/[\r\n]+/gu, ' ').trim()
  return JSON.stringify(clean)
}

/** Compose a self-contained DSH-compatible `SKILL.md` document. */
export function composeSkillMarkdown(input: {
  readonly name: string
  readonly title?: string
  readonly description: string
  readonly body: string
  readonly tiers?: readonly CabinetPresetId[]
  readonly seats?: readonly string[]
}): string {
  const metaLines: string[] = []
  if (input.title !== undefined && input.title.trim() !== '') {
    metaLines.push(`  title: ${yamlQuote(input.title)}`)
  }
  if (input.tiers !== undefined && input.tiers.length > 0) {
    metaLines.push('  tiers:')
    for (const t of input.tiers) metaLines.push(`    - ${t}`)
  }
  if (input.seats !== undefined && input.seats.length > 0) {
    metaLines.push('  seats:')
    for (const s of input.seats) metaLines.push(`    - ${s}`)
  }
  const fm = [
    '---',
    `name: ${input.name}`,
    `description: ${yamlQuote(input.description)}`,
    ...(metaLines.length > 0 ? ['metadata:', ...metaLines] : []),
    '---',
  ].join('\n')
  return `${fm}\n\n${input.body.trim()}\n`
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
  const clean = stripInvisibleControls(failureModeLine).replace(/^[-*•]\s*/u, '').trim()
  if (clean === '') return { ok: false, reason: 'Failure mode text cannot be empty.' }
  if (INJECTION_RE.test(clean)) return { ok: false, reason: 'Failure mode patch rejected by static anti-injection guard.' }
  if (opts?.untrustedContext === true && EXTERNAL_URL_RE.test(clean)) {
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

  const bodyPart = next.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, '').trim()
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
  if (!existsSync(targetDir)) return undefined
  const incomingBase = basename(incomingFileName)
  const incomingNorm = normalizeKnowledgeDocStem(incomingBase)
  if (incomingNorm.length < 2) return undefined
  let entries
  try {
    entries = readdirSync(targetDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    return undefined
  }
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || entry.name === 'index.yaml') continue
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
function isGrowthProposalRecord(value: unknown): value is GrowthProposalRecord {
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
    && isOptionalStringArray(r.targetSeats)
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
}

export function loadGrowthProposals(dataDir: string): ReadResult<readonly GrowthProposalRecord[]> {
  const abs = join(dataDir, GROWTH_PROPOSALS_REL)
  if (!existsSync(abs)) return ok([])
  try {
    const raw: unknown = JSON.parse(readFileSync(abs, 'utf8'))
    if (!Array.isArray(raw)) return corrupt('growth-proposals.json must be a JSON array')
    if (!raw.every(isGrowthProposalRecord)) return corrupt('growth-proposals.json contains malformed records')
    return ok(raw)
  } catch (error) {
    return corrupt(`growth-proposals.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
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
  mkdirSync(join(dataDir, 'shared'), { recursive: true })
  // BUG-880: never overwrite a damaged growth-proposals ledger silently — reuse the loader
  // verdict (covers malformed array elements as well as invalid JSON) and quarantine first.
  const loaded = loadGrowthProposals(dataDir)
  if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
    quarantineCorruptFile(join(dataDir, GROWTH_PROPOSALS_REL))
  }
  atomicWriteFileSync(join(dataDir, GROWTH_PROPOSALS_REL), `${JSON.stringify(trimmed, null, 2)}\n`)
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

/** Check whether a skill `targetScope` is safe (`"shared"` or a single safe seat ID segment). */
export function isSafeSkillTargetScope(targetScope: string): boolean {
  return targetScope === 'shared' || SAFE_SCOPE_RE.test(targetScope)
}

/** Resolve a relative path under `dataDir`, rejecting traversal or escape outside allowed prefixes. */
function resolveContainedPath(
  dataDir: string,
  relPath: string,
  allowedPrefixes: readonly string[],
): string | undefined {
  const norm = relPath.replaceAll('\\', '/').trim()
  if (norm === '' || norm.startsWith('/') || norm.split('/').some(seg => seg === '..' || seg === '')) {
    return undefined
  }
  if (!allowedPrefixes.some(prefix => norm.startsWith(prefix))) return undefined
  const rootAbs = resolve(dataDir)
  const targetAbs = resolve(rootAbs, norm)
  if (targetAbs !== rootAbs && !targetAbs.startsWith(`${rootAbs}${sep}`)) return undefined
  return targetAbs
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
  const block = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u
  const oldMatch = block.exec(oldRaw)
  const newMatch = block.exec(newRaw)
  if (oldMatch?.[1] === undefined || newMatch?.[1] === undefined) return newRaw
  let parsed: unknown
  try {
    parsed = parseYaml(oldMatch[1])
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
  return `---\n${yamlText}\n---\n\n${newRaw.slice(newMatch[0].length).trim()}\n`
}

export function applySkillProposalOnDisk(
  dataDir: string,
  proposal: GrowthProposalRecord,
  edits?: { readonly title?: string; readonly description?: string; readonly body?: string },
): { readonly ok: true; readonly record: GrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  if (!isSafeSkillTargetScope(proposal.targetScope)) {
    return { ok: false, reason: `Invalid skill targetScope "${proposal.targetScope}".` }
  }
  const slug = proposal.skillSlug ?? slugifySkillName(proposal.title)
  if (!SKILL_NAME_RE.test(slug)) {
    return { ok: false, reason: `Invalid skill slug "${slug}".` }
  }
  const title = (edits?.title ?? proposal.title).trim()
  const description = (edits?.description ?? proposal.skillDescription ?? '').trim()
  const body = (edits?.body ?? proposal.skillBody ?? '').trim()

  const relPath = resolveSkillProposalRelPath(proposal.targetScope, slug)
  const absPath = resolveContainedPath(dataDir, relPath, ['skills/', 'advisors/'])
  if (absPath === undefined) return { ok: false, reason: `Skill target path escapes cabinet home: "${relPath}".` }
  const prevContent = existsSync(absPath) ? readFileSync(absPath, 'utf8') : undefined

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
  mkdirSync(resolve(absPath, '..'), { recursive: true })
  atomicWriteFileSync(absPath, finalMarkdown)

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
      ...(prevContent !== undefined ? { previousContent: prevContent } : {}),
    },
  }
}

function removeFileAndEmptyParent(absPath: string): void {
  if (!existsSync(absPath)) return
  rmSync(absPath, { force: true })
  const dir = resolve(absPath, '..')
  try {
    if (existsSync(dir) && readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true })
  } catch {
    // ignore cleanup error
  }
}

function resolveExistingProposalRelPath(
  explicitRel: string | undefined,
  proposal: GrowthProposalRecord,
): string | undefined {
  return explicitRel
    ?? (proposal.skillSlug !== undefined && isSafeSkillTargetScope(proposal.targetScope) && SKILL_NAME_RE.test(proposal.skillSlug)
      ? resolveSkillProposalRelPath(proposal.targetScope, proposal.skillSlug)
      : undefined)
}

/** Losslessly revert an applied `skill` proposal on disk. */
export function revertSkillProposalOnDisk(
  dataDir: string,
  proposal: GrowthProposalRecord,
): { readonly ok: true; readonly record: GrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = resolveExistingProposalRelPath(proposal.writtenRelPath, proposal)
  if (relPath === undefined) return { ok: false, reason: 'Missing written skill path to revert.' }
  const absPath = resolveContainedPath(dataDir, relPath, ['skills/', 'advisors/'])
  if (absPath === undefined) return { ok: false, reason: `Skill revert path escapes cabinet home: "${relPath}".` }
  if (proposal.previousContent !== undefined) {
    mkdirSync(resolve(absPath, '..'), { recursive: true })
    atomicWriteFileSync(absPath, proposal.previousContent)
  } else {
    removeFileAndEmptyParent(absPath)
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
  proposal: GrowthProposalRecord,
): { readonly ok: true; readonly record: GrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = resolveExistingProposalRelPath(proposal.targetFile, proposal)
  if (relPath === undefined) return { ok: false, reason: 'Missing target skill path to prune.' }
  const absPath = resolveContainedPath(dataDir, relPath, ['skills/', 'advisors/'])
  if (absPath === undefined) return { ok: false, reason: `Skill prune path escapes cabinet home: "${relPath}".` }
  const prevContent = existsSync(absPath) ? readFileSync(absPath, 'utf8') : undefined
  removeFileAndEmptyParent(absPath)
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
  proposal: GrowthProposalRecord,
): { readonly ok: true; readonly record: GrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = proposal.targetFile ?? 'shared/MEMORY.md'
  if (relPath !== 'shared/MEMORY.md' && relPath !== 'USER.md') {
    return { ok: false, reason: `Unsupported rule target file "${relPath}".` }
  }
  const absPath = resolveContainedPath(dataDir, relPath, ['shared/', 'USER.md'])
  if (absPath === undefined) return { ok: false, reason: `Rule target path escapes cabinet home: "${relPath}".` }
  const rawLine = stripInvisibleControls(proposal.lineText ?? proposal.summary).replace(/^[-*•]\s*/u, '').trim()
  if (rawLine === '') return { ok: false, reason: 'Rule proposal lineText is empty.' }
  if (INJECTION_RE.test(rawLine)) return { ok: false, reason: 'Rule proposal rejected by static anti-injection guard.' }

  const prevContent = existsSync(absPath) ? readFileSync(absPath, 'utf8') : ''
  const applied = applyMemoryBullet(prevContent, rawLine, relPath, {
    untrustedContext: proposal.untrustedContext,
  })
  if (!applied.ok) return { ok: false, reason: applied.error }
  if (!applied.alreadyPresent) {
    mkdirSync(resolve(absPath, '..'), { recursive: true })
    atomicWriteFileSync(absPath, applied.nextText)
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
  proposal: GrowthProposalRecord,
): { readonly ok: true; readonly record: GrowthProposalRecord } | { readonly ok: false; readonly reason: string } {
  const relPath = proposal.writtenRelPath ?? proposal.targetFile ?? 'shared/MEMORY.md'
  if (relPath !== 'shared/MEMORY.md' && relPath !== 'USER.md') {
    return { ok: false, reason: `Unsupported rule target file "${relPath}".` }
  }
  const absPath = resolveContainedPath(dataDir, relPath, ['shared/', 'USER.md'])
  if (absPath === undefined) return { ok: false, reason: `Rule revert path escapes cabinet home: "${relPath}".` }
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
  const bullet = proposal.appliedBullet ?? stripInvisibleControls(proposal.lineText ?? proposal.summary).replace(/^[-*•]\s*/u, '').trim()
  if (bullet === '') {
    return { ok: false, reason: 'Rule proposal lacks appliedBullet text for revert.' }
  }
  const currentContent = existsSync(absPath) ? readFileSync(absPath, 'utf8') : ''
  const reverted = revertMemoryBullet(currentContent, bullet, proposal.previousLine)
  if (!reverted.removed) {
    return { ok: false, reason: `Rule bullet is no longer present in ${relPath}; nothing to revert.` }
  }
  mkdirSync(resolve(absPath, '..'), { recursive: true })
  atomicWriteFileSync(absPath, reverted.nextText)
  return {
    ok: true,
    record: {
      ...proposal,
      status: 'reverted',
      resolvedAt: new Date().toISOString(),
    },
  }
}
