/**
 * Event-driven Sleep-Time Capability Synthesis pure kernel (`src/core/growth/sleep`, V6 Slice 3a):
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
 * @module src/core/growth/sleep
 */
import type { MemoryProposalRecord } from '../brain/proposals.ts'
import { tokenizeLexical } from '../brain/recall.ts'
import type { CabinetPresetId, ClearanceLevel } from '../roster/types.ts'
import {
  createGrowthProposalId,
  lintSkillProposal,
  MAX_SKILL_DESCRIPTION_CHARS,
  slugifySkillName,
  type GrowthProposalRecord,
  type PruneGrowthProposalRecord,
  type RuleGrowthProposalRecord,
  type SkillGrowthProposalRecord,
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
  /** SHA-256 of the raw SKILL.md bytes as listed; prune proposals refuse drift when present. */
  readonly contentSha256?: string
}

export interface SleepCorrectionSample {
  readonly sessionId: string
  readonly text: string
  readonly scope?: string
  readonly createdAt?: string
  readonly label?: string
  /** True when originating session carries external/untrusted taint (`BUG-644`). */
  readonly untrustedContext?: boolean
  /** True when originating session or seat holds confidential clearance/taint (`BUG-644`). */
  readonly confidentialContext?: boolean
}

export interface SleepSeatMemorySnapshot {
  readonly seatId: string
  readonly displayName: string
  readonly memoryMarkdown: string
  /** Seat isolation tier used to exclude `cabinet-sealed` from shared memory alignment (`BUG-644`). */
  readonly preset?: CabinetPresetId
  /** Seat clearance used to exclude `confidential` memories from shared memory alignment (`BUG-644`). */
  readonly clearance?: ClearanceLevel
}

export interface SleepSynthesisInput {
  readonly nowIso?: string
  readonly staleDays?: number
  readonly existingSkills: readonly SleepExistingSkill[]
  readonly existingProposals: readonly GrowthProposalRecord[]
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly extraCorrections?: readonly SleepCorrectionSample[]
  readonly seatMemories?: readonly SleepSeatMemorySnapshot[]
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

function proposalKeyMatch(p: GrowthProposalRecord, key: string): boolean {
  if (p.title === key) return true
  if ((p.kind === 'skill' || p.kind === 'prune') && p.skillSlug === key) return true
  if ((p.kind === 'rule' || p.kind === 'prune') && p.targetFile === key) return true
  return false
}

function alreadyProposedKey(proposals: readonly GrowthProposalRecord[], kind: string, origin: string, key: string): boolean {
  return proposals.some(p => p.kind === kind && p.origin === origin && proposalKeyMatch(p, key))
}

const ALLOWED_ESCALATION_SOURCE_KINDS = new Set(['user_chat', 'pin', 'manual_edit'])

/**
 * Job 1: Cross-matter escalation — promote repeated user corrections/procedural preferences
 * observed across `>= 2` distinct sessions into one `pending` skill draft.
 * Strictly excludes model-synthesized / reflection / DREAM-originated memories (`BUG-977`).
 */
export function analyzeCrossMatterEscalation(input: SleepSynthesisInput): readonly SkillGrowthProposalRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const samples: SleepCorrectionSample[] = []
  for (const mp of input.memoryProposals) {
    if (mp.status !== 'applied') continue
    if (mp.origin !== 'user-explicit') continue
    if (mp.dreamRunId !== undefined) continue
    if (mp.sourceKind === undefined || !ALLOWED_ESCALATION_SOURCE_KINDS.has(mp.sourceKind)) continue
    const text = (mp.sourceQuote ?? mp.bullet).trim()
    if (text.length < 10 || !PROCEDURAL_HINT_RE.test(text)) continue
    samples.push({
      sessionId: mp.sessionId,
      text,
      scope: (mp.targetFile.startsWith('advisors/') ? mp.targetFile.split('/')[1] : undefined) ?? 'shared',
      createdAt: mp.createdAt,
      label: mp.bullet.slice(0, 60),
      untrustedContext: mp.untrustedContext,
      ...(mp.confidentialContext === true ? { confidentialContext: true } : {}),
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
  const out: SkillGrowthProposalRecord[] = []
  const existingSlugs = new Set(input.existingSkills.map(s => s.slug))

  for (let i = 0; i < tokenized.length; i += 1) {
    const anchor = tokenized[i]
    if (anchor === undefined || used.has(i)) continue
    const cluster = [anchor.sample]
    const distinctSessions = new Set<string>([anchor.sample.sessionId])
    const clusterIndices = [i]
    used.add(i)
    for (let j = i + 1; j < tokenized.length; j += 1) {
      const cand = tokenized[j]
      if (cand === undefined || used.has(j)) continue
      if (jaccardSimilarity(anchor.tokens, cand.tokens) >= 0.4) {
        cluster.push(cand.sample)
        distinctSessions.add(cand.sample.sessionId)
        clusterIndices.push(j)
        used.add(j)
      }
    }
    if (distinctSessions.size < 2) {
      // BUG-1046: a same-session cluster used to keep its `used` marks, so those samples could
      // never anchor or join a later cross-session cluster (input-order-dependent silent loss).
      // Only a cluster that actually crosses sessions may consume its samples.
      for (const idx of clusterIndices) used.delete(idx)
      continue
    }

    const canonicalRule = cluster[cluster.length - 1]?.text ?? ''
    const slug = slugifySkillName(canonicalRule.slice(0, 40), 'habit')
    if (existingSlugs.has(slug) || alreadyProposedKey(input.existingProposals, 'skill', 'sleep-escalation', slug)) {
      continue
    }
    const firstScope = cluster[0]?.scope
    const targetScope = firstScope && firstScope !== 'shared' && cluster.every(c => c.scope === firstScope)
      ? firstScope
      : 'shared'
    const clusterUntrusted = cluster.some(c => c.untrustedContext === true)
    const clusterConfidential = cluster.some(c => c.confidentialContext === true)
    if (clusterConfidential && targetScope === 'shared') {
      continue
    }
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
    const lint = lintSkillProposal({ name: slug, title, description, body, untrustedContext: clusterUntrusted })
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
      untrustedContext: clusterUntrusted,
      ...(clusterConfidential ? { confidentialContext: true } : {}),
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
export function analyzeAntiPatternPatches(input: SleepSynthesisInput): readonly SkillGrowthProposalRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const out: SkillGrowthProposalRecord[] = []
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
export function analyzeActivePruning(input: SleepSynthesisInput): readonly PruneGrowthProposalRecord[] {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const nowMs = Date.parse(nowIso)
  const staleMs = (input.staleDays ?? 60) * DAY_MS
  const out: PruneGrowthProposalRecord[] = []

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
      ...(sk.contentSha256 !== undefined ? { expectedSha256: sk.contentSha256 } : {}),
    })
  }
  return out
}

/** Run all deterministic Slice 3a + eval-gated Slice 3b sleep analyzers with strict zero-noise discipline. */
export function runSleepSynthesis(input: SleepSynthesisInput): readonly GrowthProposalRecord[] {
  const max = input.maxProposals ?? 5
  const combined: GrowthProposalRecord[] = [
    ...analyzeCrossMatterEscalation(input),
    ...analyzeAntiPatternPatches(input),
    ...analyzeActivePruning(input),
    ...detectCrossSeatAlignmentIssues(input.seatMemories ?? [], input.existingProposals, input.nowIso),
  ]
  const seen = new Set<string>()
  const deduped: GrowthProposalRecord[] = []
  for (const item of combined) {
    const slug = item.kind === 'skill' || item.kind === 'prune' ? item.skillSlug : undefined
    const sig = `${item.kind}:${item.origin}:${slug ?? item.title}`
    if (seen.has(sig)) continue
    seen.add(sig)
    deduped.push(item)
    if (deduped.length >= max) break
  }
  return deduped
}

const QUALIFIER_RE = /(?:20\d{2}年?|Q[1-4]|国内|海外|北美|欧洲|亚太|华东|华南|华北|预算|实际|历史|同比|环比|高管|普通|全员|SaaS|硬件|软件|线上|线下)/giu
const METRIC_CLAIM_RE = /^[-*•]?\s*([^:：\n]{2,36}?)\s*(?:[:：=为是达])\s*(\d+(?:\.\d+)?)\s*(%|元|万元|万|亿元|亿|天|年|小时|RMB|USD)(?=$|[\s,，。；;）)])/u

interface ParsedMetricClaim {
  readonly seatId: string
  readonly displayName: string
  readonly subject: string
  readonly qualifiers: string
  readonly value: number
  readonly unit: string
  readonly raw: string
  readonly external: boolean
}

function parseSeatMetricClaims(snap: SleepSeatMemorySnapshot): readonly ParsedMetricClaim[] {
  const out: ParsedMetricClaim[] = []
  for (const rawLine of snap.memoryMarkdown.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#') || line.startsWith('>')) continue
    const clean = line.replace(/^[-*•]\s+/u, '').trim()
    const m = METRIC_CLAIM_RE.exec(clean)
    if (m === null) continue
    const rawSubject = m[1]?.trim() ?? ''
    const value = Number(m[2])
    const unit = (m[3] ?? '').toUpperCase()
    if (!Number.isFinite(value)) continue
    const quals = [...new Set([...clean.matchAll(QUALIFIER_RE)].map(q => q[0].toUpperCase()))].sort().join('|')
    const baseSubject = rawSubject.replace(QUALIFIER_RE, '').replace(/[\s\-_·，,。()（）]+/gu, '').toLowerCase()
    if (baseSubject.length < 2) continue
    out.push({
      seatId: snap.seatId,
      displayName: snap.displayName,
      subject: baseSubject,
      qualifiers: quals,
      value,
      unit,
      raw: clean,
      external: snap.preset === 'cabinet-external',
    })
  }
  return out
}

/**
 * Slice 3b (eval-gated, 0% FP on multi-context): detect genuine numeric contradictions across
 * different advisor seats on the EXACT same metric subject, unit, and extracted context qualifiers
 * (different years/quarters/regions/budget-vs-actual are NEVER flagged as contradictions).
 */
export function detectCrossSeatAlignmentIssues(
  seatMemories: readonly SleepSeatMemorySnapshot[],
  existingProposals: readonly GrowthProposalRecord[],
  nowIso = new Date().toISOString(),
): readonly RuleGrowthProposalRecord[] {
  const eligible = seatMemories.filter(snap => snap.preset !== 'cabinet-sealed' && snap.clearance !== 'confidential')
  if (eligible.length < 2) return []
  const byKey = new Map<string, ParsedMetricClaim[]>()
  for (const snap of eligible) {
    for (const claim of parseSeatMetricClaims(snap)) {
      const k = `${claim.subject}::${claim.qualifiers}::${claim.unit}`
      const bucket = byKey.get(k) ?? []
      bucket.push(claim)
      byKey.set(k, bucket)
    }
  }
  const out: RuleGrowthProposalRecord[] = []
  for (const [k, list] of byKey) {
    const bySeat = new Map<string, ParsedMetricClaim>()
    for (const c of list) bySeat.set(c.seatId, c)
    if (bySeat.size < 2) continue
    const distinct = [...bySeat.values()]
    const vals = new Set(distinct.map(c => c.value))
    if (vals.size < 2) continue
    const firstClaim = distinct[0]
    if (firstClaim === undefined) continue
    const title = `跨席口径差异：${firstClaim.subject}`
    if (alreadyProposedKey(existingProposals, 'rule', 'sleep-align', title)) continue
    const evidence = distinct.map(c => `${c.displayName}(${c.seatId}): ${c.raw}`)
    out.push({
      id: createGrowthProposalId(`sleep-align:${k}`),
      kind: 'rule',
      origin: 'sleep-align',
      status: 'pending',
      createdAt: nowIso,
      targetScope: 'shared',
      title,
      summary: `${distinct.map(c => `${c.displayName}=${String(c.value)}${c.unit}`).join(' vs ')}，建议在共享记忆统一口径`,
      // A claim contributed by a `cabinet-external` seat stays untrusted even after alignment.
      untrustedContext: distinct.some(c => c.external),
      evidence,
      targetFile: 'shared/MEMORY.md',
      lineText: `${firstClaim.raw}（已对齐）`,
    })
  }
  return out
}

const MISSING_DATA_RE = /\[(?:待补数据|MISSING_DATA)\s*[:：]\s*([^\]\n]{2,60})\]/giu

export interface KnowledgeGapCandidate {
  readonly topic: string
  readonly count: number
  readonly source: 'marker' | 'zero-hit-search'
}

/**
 * Slice 3b (eval-gated, 0% FP on single-occurrence / already-indexed topics): extract durable
 * knowledge gaps from repeated `[待补数据: ...]` markers (`>= 2` docs) or repeated zero-hit
 * `kb_search` queries (`count >= 2`), filtering out topics already covered by indexed KB titles/files.
 */
export function extractKnowledgeGapCandidates(input: {
  readonly deliverableTexts?: readonly string[]
  readonly telemetry: GrowthTelemetryStore
  readonly indexedDocumentNames?: readonly string[]
  readonly minCount?: number
}): readonly KnowledgeGapCandidate[] {
  const minCount = input.minCount ?? 2
  const coveredLower = (input.indexedDocumentNames ?? []).map(n => n.toLowerCase())
  const isCovered = (topic: string): boolean => {
    const norm = topic.trim().toLowerCase()
    return norm !== '' && coveredLower.some(doc => doc.includes(norm))
  }

  const markerCounts = new Map<string, { display: string; count: number }>()
  for (const text of input.deliverableTexts ?? []) {
    const perDocSeen = new Set<string>()
    for (const m of text.matchAll(MISSING_DATA_RE)) {
      const display = (m[1] ?? '').trim()
      const key = display.toLowerCase()
      if (key.length < 2 || perDocSeen.has(key)) continue
      perDocSeen.add(key)
      const prev = markerCounts.get(key)
      markerCounts.set(key, { display: prev?.display ?? display, count: (prev?.count ?? 0) + 1 })
    }
  }

  const out: KnowledgeGapCandidate[] = []
  const emitted = new Set<string>()
  for (const [key, entry] of markerCounts) {
    if (entry.count >= minCount && !isCovered(entry.display)) {
      emitted.add(key)
      out.push({ topic: entry.display, count: entry.count, source: 'marker' })
    }
  }
  for (const gap of input.telemetry.knowledgeGaps) {
    const key = gap.topic.trim().toLowerCase()
    if (gap.count >= minCount && key.length >= 2 && !emitted.has(key) && !isCovered(gap.topic)) {
      emitted.add(key)
      out.push({ topic: gap.topic.trim(), count: gap.count, source: 'zero-hit-search' })
    }
  }
  return out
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
    '# Exported Cabinet Skills (Partial redaction — review before sharing)',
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
