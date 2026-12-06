/**
 * Event-driven Sleep-Time Capability Synthesis pure kernel (`cabinet-core/growth/sleep`, V6 Slice 3a):
 *
 * Strictly event-driven (triggered on matter close/archive or `compaction/summary` via `ownEvents()`,
 * NEVER via `ctx.schedule` polling), deterministic, zero-noise when nothing durable qualifies:
 * 1. Cross-matter escalation (`sleep-escalation`): detects repeated user corrections/procedural rules
 *    across `>= 2` distinct sessions/matters and drafts a reusable `SKILL.md` proposal.
 * 2. Anti-pattern skill patching (`sleep-patch`): detects existing learned skills with repeated
 *    negative feedback (`negativeCount >= 2`) and drafts a targeted `+ Known Failure Mode` patch.
 * 3. Active pruning (`sleep-prune`): flags stale (`>= 60` days unused) or repeatedly downvoted
 *    learned skills for human-confirmed retirement.
 * 4. Desensitized portable skill export (`exportDesensitizedSkillsBundle`) stripping machine-local
 *    paths, emails, and credential-like tokens.
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module cabinet-core/growth/sleep
 */
import type { MemoryProposalRecord } from '../brain/proposals.ts'
import { tokenizeLexical } from '../brain/recall.ts'
import {
  createGrowthProposalId,
  lintSkillProposal,
  MAX_SKILL_DESCRIPTION_CHARS,
  slugifySkillName,
  type GrowthProposalRecord,
} from './proposals.ts'
import type { GrowthTelemetryStore } from './telemetry.ts'

export interface SleepExistingSkill {
  readonly slug: string
  readonly title: string
  readonly description: string
  readonly scope: 'bundled' | 'shared' | 'seat'
  readonly ownerSeatId?: string
  readonly body: string
  readonly updatedAtMs?: number
  readonly relPath?: string
}

export interface SleepCorrectionSample {
  readonly sessionId: string
  readonly text: string
  readonly scope?: string
  readonly createdAt?: string
  readonly label?: string
}

export interface SleepSynthesisInput {
  readonly nowIso?: string
  readonly staleDays?: number
  readonly existingSkills: readonly SleepExistingSkill[]
  readonly existingProposals: readonly GrowthProposalRecord[]
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly extraCorrections?: readonly SleepCorrectionSample[]
  readonly telemetry: GrowthTelemetryStore
  readonly maxProposals?: number
}

const PROCEDURAL_HINT_RE = /(?:每次|今后|以后|必须|务必|不要|禁止|先|再|按|格式|模板|口径|复核|核验|标注|always|never|must|workflow|checklist|format|verify|cite)/iu
const DAY_MS = 24 * 60 * 60 * 1000

function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const tok of a) {
    if (b.has(tok)) inter += 1
  }
  const union = a.size + b.size - inter
  return union === 0 ? 0 : inter / union
}

function alreadyProposedKey(proposals: readonly GrowthProposalRecord[], kind: string, origin: string, key: string): boolean {
  return proposals.some(p =>
    p.kind === kind
    && p.origin === origin
    && (p.skillSlug === key || p.targetFile === key || p.title === key),
  )
}

/**
 * Job 1: Cross-matter escalation — promote repeated user corrections/procedural preferences
 * observed across `>= 2` distinct sessions into one `pending` skill draft.
 */
export function analyzeCrossMatterEscalation(input: SleepSynthesisInput): readonly GrowthProposalRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const samples: SleepCorrectionSample[] = []
  for (const mp of input.memoryProposals) {
    if (mp.status === 'dismissed' || mp.status === 'reverted') continue
    const text = (mp.sourceQuote ?? mp.bullet).trim()
    if (text.length < 10 || !PROCEDURAL_HINT_RE.test(text)) continue
    samples.push({
      sessionId: mp.sessionId,
      text,
      scope: (mp.targetFile.startsWith('advisors/') ? mp.targetFile.split('/')[1] : undefined) ?? 'shared',
      createdAt: mp.createdAt,
      label: mp.bullet.slice(0, 60),
    })
  }
  for (const extra of input.extraCorrections ?? []) {
    const text = extra.text.trim()
    if (text.length < 10 || !PROCEDURAL_HINT_RE.test(text)) continue
    samples.push({ ...extra, text })
  }
  if (samples.length < 2) return []

  const tokenized = samples.map(s => ({ sample: s, tokens: new Set(tokenizeLexical(s.text)) }))
  const used = new Set<number>()
  const out: GrowthProposalRecord[] = []
  const existingSlugs = new Set(input.existingSkills.map(s => s.slug))

  for (let i = 0; i < tokenized.length; i += 1) {
    if (used.has(i)) continue
    const anchor = tokenized[i]!
    const cluster = [anchor.sample]
    const distinctSessions = new Set<string>([anchor.sample.sessionId])
    used.add(i)
    for (let j = i + 1; j < tokenized.length; j += 1) {
      if (used.has(j)) continue
      const cand = tokenized[j]!
      if (jaccardSimilarity(anchor.tokens, cand.tokens) >= 0.4) {
        cluster.push(cand.sample)
        distinctSessions.add(cand.sample.sessionId)
        used.add(j)
      }
    }
    if (distinctSessions.size < 2) continue

    const canonicalRule = cluster[cluster.length - 1]!.text
    const slug = slugifySkillName(canonicalRule.slice(0, 40), 'habit')
    if (existingSlugs.has(slug) || alreadyProposedKey(input.existingProposals, 'skill', 'sleep-escalation', slug)) {
      continue
    }
    const targetScope = cluster.every(c => c.scope && c.scope === cluster[0]!.scope && c.scope !== 'shared')
      ? cluster[0]!.scope!
      : 'shared'
    const title = canonicalRule.replace(/^[•\-*\d.\s]+/u, '').slice(0, 26)
    const description = `Apply this recurring principal rule observed across ${String(distinctSessions.size)} sessions: ${canonicalRule}`.slice(0, MAX_SKILL_DESCRIPTION_CHARS)
    const body = [
      `# ${title}`,
      '',
      '## Operating Rule',
      '',
      `- ${canonicalRule}`,
      '',
      '## Evidence From Past Sessions',
      '',
      ...cluster.slice(0, 4).map(c => `- [${c.sessionId}] ${c.text}`),
    ].join('\n')
    const lint = lintSkillProposal({ name: slug, title, description, body, untrustedContext: false })
    if (!lint.ok) continue

    out.push({
      id: createGrowthProposalId(`sleep-esc:${slug}`),
      kind: 'skill',
      origin: 'sleep-escalation',
      status: 'pending',
      createdAt: nowIso,
      targetScope,
      title,
      summary: `跨 ${String(distinctSessions.size)} 个会话重复出现的纠偏，建议固化为自动打法`,
      untrustedContext: false,
      evidence: cluster.slice(0, 4).map(c => `${c.sessionId}: ${c.text.slice(0, 80)}`),
      skillSlug: slug,
      skillDescription: description,
      skillBody: body,
      skillMode: 'create',
    })
  }
  return out
}

/**
 * Job 2: Anti-pattern skill patching — when an existing learned skill receives `>= 2` negative
 * feedback marks ("这次不该用"), draft a targeted `+ Known Failure Mode` patch instead of a new skill.
 */
export function analyzeAntiPatternPatches(input: SleepSynthesisInput): readonly GrowthProposalRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const out: GrowthProposalRecord[] = []
  for (const sk of input.existingSkills) {
    if (sk.scope === 'bundled') continue
    const stat = input.telemetry.skills[sk.slug]
    if (stat === undefined || stat.negativeCount < 2) continue
    if (alreadyProposedKey(input.existingProposals, 'skill', 'sleep-patch', sk.slug)) continue
    const note = stat.lastNote?.trim() || 'Avoid triggering this skill when task scope does not explicitly match its target deliverable.'
    const failureMode = `Do not auto-apply "${sk.title}" out of scope (${String(stat.negativeCount)} user flags): ${note}`
    out.push({
      id: createGrowthProposalId(`sleep-patch:${sk.slug}`),
      kind: 'skill',
      origin: 'sleep-patch',
      status: 'pending',
      createdAt: nowIso,
      targetScope: sk.scope === 'seat' && sk.ownerSeatId ? sk.ownerSeatId : 'shared',
      title: `${sk.title} · 避坑补丁`,
      summary: `该打法已收到 ${String(stat.negativeCount)} 次「这次不该用」反馈，建议追加 Known Failure Mode 边界约束`,
      untrustedContext: false,
      evidence: [`negativeCount=${String(stat.negativeCount)}`, ...(stat.lastNote ? [stat.lastNote] : [])],
      skillSlug: sk.slug,
      skillDescription: sk.description,
      skillBody: sk.body,
      skillMode: 'patch',
      patchFailureMode: failureMode,
    })
  }
  return out
}

/**
 * Job 3: Active pruning — flag stale learned skills (`>= staleDays` days without hits) or
 * heavily downvoted skills (`negativeCount >= 3 && negativeCount >= hits`) for retirement.
 */
export function analyzeActivePruning(input: SleepSynthesisInput): readonly GrowthProposalRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const nowMs = Date.parse(nowIso)
  const staleMs = (input.staleDays ?? 60) * DAY_MS
  const out: GrowthProposalRecord[] = []

  for (const sk of input.existingSkills) {
    if (sk.scope === 'bundled') continue
    if (alreadyProposedKey(input.existingProposals, 'prune', 'sleep-prune', sk.slug)) continue
    const stat = input.telemetry.skills[sk.slug]
    const hits = stat?.hits ?? 0
    const neg = stat?.negativeCount ?? 0
    const lastHitMs = stat?.lastHitAt ? Date.parse(stat.lastHitAt) : undefined
    const refMs = lastHitMs ?? sk.updatedAtMs
    const isStale = refMs !== undefined && Number.isFinite(refMs) && (nowMs - refMs) >= staleMs && hits === 0
    const isStaleUsed = lastHitMs !== undefined && Number.isFinite(lastHitMs) && (nowMs - lastHitMs) >= staleMs
    const isNoisy = neg >= 3 && neg >= hits
    if (!isStale && !isStaleUsed && !isNoisy) continue

    const reason = isNoisy
      ? `累计 ${String(neg)} 次负反馈（命中仅 ${String(hits)} 次），建议停用瘦身`
      : `超过 ${String(input.staleDays ?? 60)} 天未被调用，建议归档以保持提示词清爽`
    out.push({
      id: createGrowthProposalId(`sleep-prune:${sk.slug}`),
      kind: 'prune',
      origin: 'sleep-prune',
      status: 'pending',
      createdAt: nowIso,
      targetScope: sk.scope === 'seat' && sk.ownerSeatId ? sk.ownerSeatId : 'shared',
      title: `瘦身建议：${sk.title}`,
      summary: reason,
      untrustedContext: false,
      evidence: [`hits=${String(hits)}`, `negativeCount=${String(neg)}`, ...(stat?.lastHitAt ? [`lastHitAt=${stat.lastHitAt}`] : [])],
      skillSlug: sk.slug,
      ...(sk.relPath !== undefined ? { targetFile: sk.relPath } : {}),
    })
  }
  return out
}

/** Run all deterministic Slice 3a sleep analyzers with strict zero-noise discipline. */
export function runSleepSynthesis(input: SleepSynthesisInput): readonly GrowthProposalRecord[] {
  const max = input.maxProposals ?? 5
  const combined: GrowthProposalRecord[] = [
    ...analyzeCrossMatterEscalation(input),
    ...analyzeAntiPatternPatches(input),
    ...analyzeActivePruning(input),
  ]
  const seen = new Set<string>()
  const deduped: GrowthProposalRecord[] = []
  for (const item of combined) {
    const sig = `${item.kind}:${item.origin}:${item.skillSlug ?? item.title}`
    if (seen.has(sig)) continue
    seen.add(sig)
    deduped.push(item)
    if (deduped.length >= max) break
  }
  return deduped
}

const SECRET_RE = /\b(?:sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[a-zA-Z0-9._-]{16,})\b/gu
const LOCAL_PATH_RE = /(?:\/(?:Users|home|var|tmp|private)\/[^\s`'"<>)]+|[A-Za-z]:\\[^\s`'"<>)]+)/gu
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gu

/** Export user-learned skills into a portable Markdown bundle with local paths, emails, and tokens redacted. */
export function exportDesensitizedSkillsBundle(skills: readonly SleepExistingSkill[]): string {
  const learned = skills.filter(s => s.scope !== 'bundled')
  const sanitize = (text: string): string => text
    .replace(SECRET_RE, '[REDACTED_SECRET]')
    .replace(LOCAL_PATH_RE, '[REDACTED_PATH]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
  if (learned.length === 0) return '# Exported Cabinet Skills\n\n(No user-learned skills to export yet.)\n'
  return [
    '# Exported Cabinet Skills (Desensitized)',
    '',
    ...learned.flatMap(s => [
      `## ${sanitize(s.title)} (\`${s.slug}\`)`,
      '',
      `- Scope: ${s.scope}${s.ownerSeatId ? ` (${s.ownerSeatId})` : ''}`,
      `- Description: ${sanitize(s.description)}`,
      '',
      sanitize(s.body),
      '',
      '---',
      '',
    ]),
  ].join('\n')
}
