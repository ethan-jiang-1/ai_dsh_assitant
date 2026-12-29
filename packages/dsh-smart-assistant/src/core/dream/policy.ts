/**
 * DREAM prompt-carry budget metrics, hit-excluded source fingerprinting, and due policy.
 * Zero `@deepseek-ai/*` imports.
 *
 * @module src/core/dream/policy
 */
import { createHash } from 'node:crypto'
import { MEMORY_MAX_LINES, MEMORY_WARN_SOFT_RATIO, measureMemory } from '../brain/memory-guard.ts'
import type { SleepExistingSkill } from '../growth/sleep.ts'
import type { MemoryFileBudgetStatus } from '../internal-types.ts'
import type {
  DreamTriggerKind,
  GrowthTelemetryStore,
  MemoryBudgetReport,
  MemoryProposalRecord,
} from '../types.ts'
import {
  DREAM_AUTO_COOLDOWN_HOURS,
  DREAM_INTERVAL_DAYS,
  SHARED_DREAM_PRESSURE_CHARS,
  SHARED_PROMPT_BUDGET_CHARS,
  USER_DREAM_PRESSURE_CHARS,
  USER_PROMPT_BUDGET_CHARS,
} from './schema.ts'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const BULLET_LINE_RE = /^\s*[-*•]\s+/u

/**
 * Compute prompt-carry budget status for a single Markdown brain file aligned with
 * `snapshot.ts` (`2,500` chars for `USER.md`, `3,000` chars for `shared/MEMORY.md`).
 */
export function computeMemoryFileBudget(
  file: 'USER.md' | 'shared/MEMORY.md',
  rawText: string,
  limitChars: number,
  pressureChars: number,
): MemoryFileBudgetStatus {
  const trimmed = rawText.trim()
  const chars = trimmed.length
  const { lines } = measureMemory(rawText)
  const pressure = chars >= pressureChars || lines >= Math.floor(MEMORY_MAX_LINES * MEMORY_WARN_SOFT_RATIO)
  const exceeded = chars > limitChars

  let truncatedBulletCount = 0
  if (exceeded) {
    const cutoff = Math.max(0, limitChars - 24)
    let offset = 0
    for (const line of trimmed.split(/\r?\n/u)) {
      const lineEnd = offset + line.length
      if (BULLET_LINE_RE.test(line) && lineEnd > cutoff) {
        truncatedBulletCount += 1
      }
      offset = lineEnd + 1
    }
  }

  return {
    file,
    chars,
    limitChars,
    pressureChars,
    lines,
    maxLines: MEMORY_MAX_LINES,
    pressure,
    exceeded,
    truncatedBulletCount,
  }
}

/** Compute combined prompt-carry budget report for `USER.md` and `shared/MEMORY.md`. */
export function computeMemoryPromptBudget(userMd: string, sharedMd: string): MemoryBudgetReport {
  const user = computeMemoryFileBudget('USER.md', userMd, USER_PROMPT_BUDGET_CHARS, USER_DREAM_PRESSURE_CHARS)
  const shared = computeMemoryFileBudget('shared/MEMORY.md', sharedMd, SHARED_PROMPT_BUDGET_CHARS, SHARED_DREAM_PRESSURE_CHARS)
  return {
    user,
    shared,
    anyPressure: user.pressure || shared.pressure,
    anyExceeded: user.exceeded || shared.exceeded,
  }
}

/** Input set used to derive the DREAM deduplication & change-detection fingerprint. */
export interface DreamFingerprintInput {
  readonly userMd: string
  readonly sharedMd: string
  /** Non-sealed primary seat `advisors/<primary>/MEMORY.md` (empty when sealed or absent). */
  readonly primarySeatMemoryMd: string
  /** Clean, non-DREAM memory proposals (`dreamRunId === undefined`, `!untrustedContext`, `!confidentialContext`). */
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly skills: readonly Pick<SleepExistingSkill, 'slug' | 'description' | 'body' | 'scope' | 'ownerSeatId'>[]
  readonly telemetry: GrowthTelemetryStore
}

/**
 * Compute deterministic SHA-256 fingerprint over DREAM inputs while STRICTLY EXCLUDING
 * read-only hit telemetry (`hits`, `lastHitAt`) so normal `kb_search` / `skill` usage
 * never self-triggers background DREAM consolidation.
 */
export function computeDreamSourceFingerprint(input: DreamFingerprintInput): string {
  const canonicalProposals = input.memoryProposals
    .filter(p => p.dreamRunId === undefined && !p.untrustedContext && !p.confidentialContext)
    .map(p => ({
      id: p.id,
      targetFile: p.targetFile,
      bullet: p.bullet,
      status: p.status,
      sourceQuote: p.sourceQuote ?? '',
      editedAt: p.editedAt ?? '',
    }))
    .sort((a, b) => a.id.localeCompare(b.id))

  const canonicalSkills = input.skills
    .filter(s => s.scope !== 'bundled')
    .map(s => ({
      slug: s.slug,
      scope: s.scope,
      ownerSeatId: s.ownerSeatId ?? '',
      description: s.description,
      body: s.body,
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug))

  const filterDecisionCounters = (
    map: Readonly<Record<string, { readonly negativeCount: number; readonly lastNegativeAt?: string; readonly lastNote?: string }>>,
  ) => Object.entries(map)
    .filter(([, counter]) => counter.negativeCount > 0 || (counter.lastNote !== undefined && counter.lastNote !== ''))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, counter]) => ({
      key,
      negativeCount: counter.negativeCount,
      lastNegativeAt: counter.lastNegativeAt ?? '',
      lastNote: counter.lastNote ?? '',
    }))

  const payload = {
    userMd: input.userMd.replace(/\r\n/gu, '\n'),
    sharedMd: input.sharedMd.replace(/\r\n/gu, '\n'),
    primarySeatMemoryMd: input.primarySeatMemoryMd.replace(/\r\n/gu, '\n'),
    memoryProposals: canonicalProposals,
    skills: canonicalSkills,
    decisionTelemetry: {
      skills: filterDecisionCounters(input.telemetry.skills),
      knowledge: filterDecisionCounters(input.telemetry.knowledge),
      memories: filterDecisionCounters(input.telemetry.memories),
      goldenDeliverables: [...input.telemetry.goldenDeliverables]
        .map(g => `${g.dir}|${g.title}|${g.seatId ?? ''}`)
        .sort(),
      knowledgeGaps: [...input.telemetry.knowledgeGaps]
        .filter(g => g.count >= 2)
        .map(g => `${g.topic}|${g.count}`)
        .sort(),
    },
  }

  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex')
}

/** Evaluation outcome deciding whether a DREAM trigger should run model reconciliation. */
export interface DreamDueDecision {
  readonly due: boolean
  readonly reason: string
  readonly pressure: boolean
}

/**
 * Evaluate whether DREAM consolidation is due:
 * - Manual trigger skips 7-day cadence & 24h auto cooldown; skips only when `force !== true` and
 *   both `lastDeepRunAt !== undefined` and `sourceFingerprint === lastSourceFingerprint`.
 * - Auto triggers (`startup` / `idle` / `external`) require `sourceFingerprint` change, respect the
 *   24h cooldown since `lastDeepRunAt`, and trigger on either `>= 7 days` elapsed, `75%` prompt
 *   budget pressure (`1,875` / `2,250` chars / `150` lines), or first-ever run (`lastDeepRunAt === undefined`).
 */
export function evaluateDreamDue(input: {
  readonly trigger: DreamTriggerKind
  readonly nowIso: string
  readonly lastDeepRunAt?: string
  readonly baselineAt?: string
  readonly sourceFingerprint: string
  readonly lastSourceFingerprint?: string
  readonly budget: MemoryBudgetReport
  readonly force?: boolean
}): DreamDueDecision {
  const pressure = input.budget.anyPressure
  const changed = input.lastSourceFingerprint === undefined || input.sourceFingerprint !== input.lastSourceFingerprint

  if (input.trigger === 'manual') {
    if (input.force === true || changed || input.lastDeepRunAt === undefined) {
      return { due: true, reason: 'manual_requested', pressure }
    }
    return { due: false, reason: 'unchanged_since_last_run', pressure }
  }

  if (!changed) {
    return { due: false, reason: 'fingerprint_unchanged', pressure }
  }

  const nowMs = Date.parse(input.nowIso)
  const lastMs = input.lastDeepRunAt !== undefined ? Date.parse(input.lastDeepRunAt) : Number.NaN
  if (Number.isFinite(lastMs) && Number.isFinite(nowMs)) {
    const elapsedMs = nowMs - lastMs
    if (elapsedMs < DREAM_AUTO_COOLDOWN_HOURS * HOUR_MS) {
      return { due: false, reason: 'auto_cooldown_24h', pressure }
    }
    if (pressure) {
      return { due: true, reason: 'budget_pressure_75pct', pressure }
    }
    if (elapsedMs >= DREAM_INTERVAL_DAYS * DAY_MS) {
      return { due: true, reason: 'interval_7d_elapsed', pressure }
    }
    return { due: false, reason: 'not_yet_due', pressure }
  }

  if (pressure) {
    return { due: true, reason: 'budget_pressure_75pct', pressure }
  }
  const baseMs = input.baselineAt !== undefined ? Date.parse(input.baselineAt) : Number.NaN
  if (Number.isFinite(baseMs) && Number.isFinite(nowMs) && nowMs - baseMs >= DREAM_INTERVAL_DAYS * DAY_MS) {
    return { due: true, reason: 'interval_7d_elapsed', pressure }
  }
  return { due: false, reason: 'not_yet_due', pressure }
}
