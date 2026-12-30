/**
 * `session_recall` host tool registration (`cabinet-general` / sessionRecall-capable seats only):
 * queries built-in `ctx.sessionQuery.searchSessions(...)` (never imports
 * `@deepseek-ai/dsh-tool-session-query`), wraps external-seat hits with untrusted boundaries, and
 * taints the caller (and its ancestors) when external or confidential content is recalled.
 *
 * @module dsh-smart-assistant/host/tools/session-recall-tool
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionHeader } from '@deepseek-ai/dsh-session'
import type {
  SessionEventResultFilter,
  SessionEventSearchDocument,
  SessionRecord,
  SessionTitleObservationResult,
} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-workspace'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isCabinetPreset, isMatterWithinContinuationWindow, resolveEffectiveCapabilities, resolvePrimarySeat } from '../../core/roster/index.ts'
import { extractLexicalSnippet, queryHasCjk, scoreLexicalText } from '../../core/brain/index.ts'
import { resolveCanonicalSync, wrapUntrustedExternalContent } from '../../core/ifc/index.ts'
import type { SubsystemLogger } from '../observability.ts'
import type { CabinetHostService } from '../service.ts'
import {
  COMMON_SEARCH_OUTPUT_PROPS,
  isSignalAborted,
  propagateSelfAndAncestorsTaint,
  racePromiseWithAbort,
  renderSearchText,
} from './shared.ts'

/** Escape a metadata value for the single-line `key="value"` session_recall frame (Round-2 BUG-717). */
function recallMetaValue(value: string): string {
  return value.replace(/\\/gu, '\\\\').replace(/"/gu, '\\"').replace(/[\r\n\t]+/gu, ' ').trim()
}

interface RecallHit {
  readonly header: SessionHeader
  readonly bestMatch: { readonly seq: number; readonly snippet: string }
}

interface RecallCorpusEngine {
  readonly listSessions?: (signal?: AbortSignal) => Promise<SessionRecord[]>
  readonly filterEvents?: (
    sessionId: SessionHeader['id'],
    filters: readonly SessionEventResultFilter[],
  ) => Promise<SessionEventSearchDocument[]>
  readonly readTitleSnapshots?: (
    sessionIds: readonly SessionHeader['id'][],
    signal?: AbortSignal,
  ) => Promise<SessionTitleObservationResult[]>
}

const MAX_LEXICAL_SCAN_SESSIONS = 48
const LEXICAL_FALLBACK_BUDGET_MS = 8_000
const RECALL_EVENT_TYPES = ['user/message', 'assistant/message', 'tool/result'] as const

/** Round-robin across candidate buckets so no bucket can starve another out of the scan window. */
function interleaveBuckets<T>(buckets: readonly (readonly T[])[]): T[] {
  const out: T[] = []
  const max = Math.max(0, ...buckets.map(bucket => bucket.length))
  for (let i = 0; i < max; i += 1) {
    for (const bucket of buckets) {
      const item = bucket[i]
      if (item !== undefined) out.push(item)
    }
  }
  return out
}

function isDeskTopicHeader(header: SessionHeader, canonicalDesk: string, deskDir: string): boolean {
  const preset = header.agentPreset === undefined || header.agentPreset === '' ? 'unknown' : header.agentPreset
  return header.origin !== 'subagent'
    && preset === 'cabinet-general'
    && typeof header.cwd === 'string'
    && resolveCanonicalSync(header.cwd, deskDir) === canonicalDesk
}

async function fetchTopicTitles(
  corpusEngine: RecallCorpusEngine,
  topicIds: readonly SessionHeader['id'][],
  topicTitles: Map<string, string>,
  signal: AbortSignal,
  warn: (message: string) => void,
): Promise<void> {
  if (topicIds.length === 0 || typeof corpusEngine.readTitleSnapshots !== 'function') return
  try {
    const obs = await corpusEngine.readTitleSnapshots(topicIds, signal)
    for (const entry of obs) {
      if (entry.status === 'fulfilled' && entry.value.title?.title) {
        topicTitles.set(String(entry.sessionId), entry.value.title.title)
      }
    }
  } catch (err) {
    warn(`session_recall topic title lookup skipped: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * Compensate for SQLite FTS5 `unicode61` missing continuous CJK substrings by scanning recent
 * logical sessions via public `ctx.sessionQuery.listSessions` + `filterEvents`.
 * All returned hits flow through the caller's exact classification, untrusted wrapping, and taint
 * propagation path.
 */
async function lexicalFallbackSessionSearch(params: {
  readonly corpusEngine: RecallCorpusEngine
  readonly host: CabinetHostService
  readonly canonicalDesk: string
  readonly query: string
  readonly seenIds: ReadonlySet<string>
  readonly maxToAdd: number
  readonly topicTitles: Map<string, string>
  readonly signal: AbortSignal
  readonly warn: (message: string) => void
  /** True → scan message content; false → title-only (cheap) channel. */
  readonly contentScan: boolean
}): Promise<RecallHit[]> {
  const { corpusEngine, host, canonicalDesk, query, seenIds, maxToAdd, topicTitles, signal, warn, contentScan } = params
  if (maxToAdd <= 0 || typeof corpusEngine.listSessions !== 'function' || typeof corpusEngine.filterEvents !== 'function') {
    return []
  }
  let records: SessionRecord[]
  try {
    records = await corpusEngine.listSessions(signal)
  } catch (err) {
    warn(`session_recall lexical fallback listSessions skipped: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
  const seatBoundIds = new Set<string>()
  for (const s of host.getManifest().seats) {
    if (s.currentSessionId !== undefined) seatBoundIds.add(s.currentSessionId)
    for (const r of s.retiredSessionIds ?? []) seatBoundIds.add(r)
  }

  const matterTitleMatches: Array<{ readonly score: number; readonly rec: SessionRecord }> = []
  const cabinetPriority: SessionRecord[] = []
  const otherSessions: SessionRecord[] = []
  for (const rec of records) {
    if (rec.formatStatus === 'migration-required') continue
    const recSid = String(rec.header.id)
    if (seenIds.has(recSid)) continue
    const matter = host.getMatterBySessionId(recSid)
    if (matter !== undefined) {
      const mTitleScore = scoreLexicalText(matter.title, query)
      if (mTitleScore > 0) {
        matterTitleMatches.push({ score: mTitleScore, rec })
        continue
      }
      cabinetPriority.push(rec)
      continue
    }
    if (
      isDeskTopicHeader(rec.header, canonicalDesk, host.deskDir)
      || seatBoundIds.has(recSid)
      || host.getSubagentSeatBinding(recSid) !== undefined
    ) {
      cabinetPriority.push(rec)
    } else {
      otherSessions.push(rec)
    }
  }
  matterTitleMatches.sort((a, b) => b.score - a.score || b.rec.header.createdAt - a.rec.header.createdAt)
  // Round-2 BUG-718: interleave cabinet-priority and other-session buckets so a large desk-topic
  // corpus cannot starve other sessions out of the fixed scan window; report truncation.
  const orderedCandidates = [
    ...matterTitleMatches.map(item => item.rec),
    ...interleaveBuckets([cabinetPriority, otherSessions]),
  ]
  const candidates = orderedCandidates.slice(0, MAX_LEXICAL_SCAN_SESSIONS)
  if (orderedCandidates.length > candidates.length) {
    warn(`session_recall lexical fallback truncated: scanned ${String(candidates.length)}/${String(orderedCandidates.length)} candidate sessions`)
  }
  if (candidates.length === 0) return []

  const candidateTopicIds = candidates
    .filter(rec =>
      host.getMatterBySessionId(String(rec.header.id)) === undefined
      && !seatBoundIds.has(String(rec.header.id))
      && host.getSubagentSeatBinding(String(rec.header.id)) === undefined
      && isDeskTopicHeader(rec.header, canonicalDesk, host.deskDir)
      && !topicTitles.has(String(rec.header.id)))
    .map(rec => rec.header.id)
  await fetchTopicTitles(corpusEngine, candidateTopicIds, topicTitles, signal, warn)

  const scored: Array<{ readonly score: number; readonly createdAt: number; readonly hit: RecallHit }> = []
  const deadline = Date.now() + LEXICAL_FALLBACK_BUDGET_MS
  for (const rec of candidates) {
    if (signal.aborted) break
    if (Date.now() > deadline) {
      warn(`session_recall lexical fallback budget exhausted after ${String(scored.length)} matches`)
      break
    }
    const recSid = String(rec.header.id)
    const knownTitle = host.getMatterBySessionId(recSid)?.title ?? topicTitles.get(recSid) ?? ''
    const titleScore = knownTitle !== '' ? scoreLexicalText(knownTitle, query) : 0
    if (!contentScan) {
      // Round-2 BUG-725: cheap title-only channel for non-CJK queries that already have FTS hits.
      if (titleScore <= 0) continue
      scored.push({
        score: titleScore * 4,
        createdAt: rec.header.createdAt,
        hit: { header: rec.header, bestMatch: { seq: 0, snippet: knownTitle } },
      })
      continue
    }
    let docs: SessionEventSearchDocument[] = []
    try {
      // Round-2 BUG-734: filterEvents has no signal parameter — race it so an abort is honoured.
      docs = await racePromiseWithAbort(
        corpusEngine.filterEvents(rec.header.id, [{ kind: 'type', values: [...RECALL_EVENT_TYPES] }]),
        signal,
        'session_recall filterEvents',
      )
    } catch (err) {
      if (isSignalAborted(signal)) break
      warn(`session_recall lexical fallback filterEvents skipped (${recSid}): ${err instanceof Error ? err.message : String(err)}`)
      if (titleScore <= 0) continue
    }
    let bestDoc: SessionEventSearchDocument | undefined
    let bestDocScore = 0
    for (const doc of docs) {
      const raw = scoreLexicalText(doc.text, query)
      if (raw <= 0) continue
      const docScore = raw * (doc.type === 'tool/result' ? 1 : 2) + (doc.surface === 'current' ? 0.25 : 0)
      if (
        bestDoc === undefined
        || docScore > bestDocScore
        || (docScore === bestDocScore && doc.seq > bestDoc.seq)
      ) {
        bestDoc = doc
        bestDocScore = docScore
      }
    }
    const totalScore = titleScore * 4 + bestDocScore
    if (totalScore <= 0) continue
    // Round-2 BUG-737: a title-only hit must not borrow an unrelated message as its snippet.
    const snippet = bestDoc !== undefined
      ? extractLexicalSnippet(bestDoc.text, query, 240)
      : knownTitle
    scored.push({
      score: totalScore,
      createdAt: rec.header.createdAt,
      hit: {
        header: rec.header,
        bestMatch: {
          seq: bestDoc !== undefined ? bestDoc.seq : 0,
          snippet,
        },
      },
    })
  }
  scored.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)
  return scored.slice(0, maxToAdd).map(item => item.hit)
}

export function registerSessionRecallTool(
  ctx: Context,
  agent: Agent,
  host: CabinetHostService,
  log: SubsystemLogger,
): () => void {
  const sid = String(agent.id)
  return agent.ctx.tools.register(defineTool({
    name: 'session_recall',
    description: 'Search historical sessions using the built-in DSH full-text sessionQuery engine. Use this when asked about something discussed, saved, or stored in an earlier session or by another seat before concluding it was not found. Excerpts from external-tier sessions are framed as untrusted data.',
    parameters: {
      query: { type: 'string', required: true, description: 'Plain-text search query (treated strictly as data).' },
      limit: { type: 'integer', description: 'Maximum matching sessions to return (1..20, default 5).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: COMMON_SEARCH_OUTPUT_PROPS,
      },
      render: renderSearchText,
    },
    isConcurrencySafe: () => true,
    timeoutMs: host.resolveToolTimeoutMs('session_recall', 30_000),
    execute: async ({ query, limit }, exec) => {
      if (exec.signal.aborted) {
        return { ok: false, hitCount: 0, text: 'session_recall aborted.' }
      }
      const seat = host.resolveEffectiveSeat(agent)
      if (!resolveEffectiveCapabilities(seat).sessionRecall) {
        return {
          ok: false,
          hitCount: 0,
          text: `session_recall is disabled for seat "${seat.id}" (${seat.preset}).`,
        }
      }
      const engine = ctx.get('sessionQuery')
      if (engine === undefined) {
        return { ok: false, hitCount: 0, text: 'sessionQuery service is unavailable in this composition.' }
      }
      const maxLimit = Math.min(Math.max(limit ?? 5, 1), 20)
      const canonicalDesk = resolveCanonicalSync(host.deskDir, host.deskDir)
      const manifest = host.getManifest()
      const seats = manifest.seats
      const primarySeat = resolvePrimarySeat(manifest)
      const agentsSvc = ctx.get('agents') as { get?: (id: unknown) => Agent | undefined } | undefined
      type ClassifiedHit =
        | { readonly kind: 'matter'; readonly hitSid: string; readonly matter: NonNullable<ReturnType<typeof host.getMatterBySessionId>> }
        | { readonly kind: 'subagent'; readonly hitSid: string; readonly seatLabel: string; readonly ownerTitle?: string }
        | { readonly kind: 'seat'; readonly hitSid: string; readonly seatLabel: string; readonly retired: boolean }
        | { readonly kind: 'topic'; readonly hitSid: string }
        | { readonly kind: 'session'; readonly hitSid: string }
      /**
       * Resolve a hit's owner seat, header preset, and effective taint through the same manifest
       * bindings the `@session` reference guard uses. `createdAt` lets an LRU-evicted taint entry
       * fail closed (B2-P1-3) instead of masquerading as a clean historical session.
       */
      const assessHit = (hit: RecallHit) => {
        const hitSid = String(hit.header.id)
        const rawPreset = hit.header.agentPreset
        const preset = rawPreset === undefined || rawPreset === '' ? 'unknown' : rawPreset
        const matter = host.getMatterBySessionId(hitSid)
        const binding = host.getSubagentSeatBinding(hitSid)
        const seatMatch = seats.find(s => s.currentSessionId === hitSid || (s.retiredSessionIds ?? []).includes(hitSid))
        const liveAgent = agentsSvc?.get?.(hitSid)
        const liveSeat = liveAgent !== undefined ? host.resolveEffectiveSeat(liveAgent) : undefined
        let meta: ClassifiedHit
        let ownerSeat: (typeof seats)[number] | undefined
        if (matter !== undefined) {
          meta = { kind: 'matter', hitSid, matter }
          ownerSeat = liveSeat ?? primarySeat
        } else if (binding !== undefined) {
          const boundSeat = seats.find(s => s.id === binding.seatId)
          const seatLabel = boundSeat?.displayName ?? binding.seatId
          const ownerTitle = binding.matterId !== undefined ? host.getMatterById(binding.matterId)?.title : undefined
          meta = { kind: 'subagent', hitSid, seatLabel, ...(ownerTitle !== undefined ? { ownerTitle } : {}) }
          ownerSeat = boundSeat ?? liveSeat
        } else if (seatMatch !== undefined) {
          meta = {
            kind: 'seat',
            hitSid,
            seatLabel: seatMatch.displayName,
            retired: seatMatch.currentSessionId !== hitSid,
          }
          ownerSeat = seatMatch
        } else {
          const isTopic = isDeskTopicHeader(hit.header, canonicalDesk, host.deskDir)
          meta = { kind: isTopic ? 'topic' : 'session', hitSid }
          ownerSeat = liveSeat ?? (isTopic ? primarySeat : undefined)
        }
        const createdAt = typeof hit.header.createdAt === 'number' && Number.isFinite(hit.header.createdAt)
          ? hit.header.createdAt
          : undefined
        return { hit, hitSid, preset, meta, ownerSeat, hitTaint: host.effectiveSessionTaint(hitSid, createdAt) }
      }
      const callerConfidential = seat.clearance === 'confidential'
      // B2-P1-3: a non-confidential seat must never recall sealed/confidential/confidentialRead or
      // non-cabinet history. Unknown/non-cabinet presets and unresolved owners fail closed.
      const allowedForCaller = (assessed: ReturnType<typeof assessHit>): boolean => {
        if (callerConfidential) return true
        if (!isCabinetPreset(assessed.preset)) return false
        if (assessed.preset === 'cabinet-sealed') return false
        if (assessed.hitTaint.confidentialRead) return false
        if (assessed.ownerSeat === undefined) return false
        return assessed.ownerSeat.preset !== 'cabinet-sealed' && assessed.ownerSeat.clearance !== 'confidential'
      }
      const page = await engine.searchSessions(
        // Round-2 BUG-736: ask for one extra row so self-filtering can still fill `limit`.
        { query, limit: maxLimit + 1 },
        { signal: exec.signal },
      )
      const hits: RecallHit[] = []
      for (const item of page.items) {
        if (String(item.header.id) === sid) continue
        if (!allowedForCaller(assessHit(item))) continue
        hits.push(item)
        if (hits.length >= maxLimit) break
      }
      const topicTitles = new Map<string, string>()
      const corpusEngine: RecallCorpusEngine = engine
      if (
        hits.length < maxLimit
        && query.trim() !== ''
        && !isSignalAborted(exec.signal)
      ) {
        const seenIds = new Set<string>([sid, ...hits.map(item => String(item.header.id))])
        const fallbackHits = await lexicalFallbackSessionSearch({
          corpusEngine,
          host,
          canonicalDesk,
          query,
          seenIds,
          maxToAdd: maxLimit - hits.length,
          topicTitles,
          signal: exec.signal,
          warn: (message) => { log.warn(message) },
          // Round-2 BUG-725: run the cheap title channel for every shortfall (Latin queries too);
          // only pay for the content scan when CJK or when FTS returned nothing.
          contentScan: queryHasCjk(query) || hits.length === 0,
        })
        for (const item of fallbackHits) {
          if (!allowedForCaller(assessHit(item))) continue
          hits.push(item)
          if (hits.length >= maxLimit) break
        }
      }
      if (hits.length === 0) {
        return { ok: true, hitCount: 0, text: `No historical sessions matched "${query}".` }
      }
      const archivedSet = new Set((ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
      const classified = hits.map(assessHit)

      const topicHitIds = classified
        .filter((item): item is typeof item & { readonly meta: { readonly kind: 'topic' } } =>
          item.meta.kind === 'topic' && !topicTitles.has(item.meta.hitSid))
        .map(item => item.hit.header.id)
      await fetchTopicTitles(corpusEngine, topicHitIds, topicTitles, exec.signal, (message) => { log.warn(message) })

      let touchedExternal = false
      let touchedSealed = false
      let hasReopenableArchivedMatter = false
      let hasManualRestoreArchive = false
      const formatted: string[] = []
      for (const { hit, hitSid, preset, meta, ownerSeat, hitTaint } of classified) {
        const nonCabinet = !isCabinetPreset(preset)
        const isExternal = preset === 'cabinet-external'
          || ownerSeat?.preset === 'cabinet-external'
          || hitTaint.untrustedInput
          || nonCabinet
        if (isExternal) touchedExternal = true
        // BUG-144(c) + BUG-204: a `cabinet-sealed` hit or any runtime-tainted session (e.g. a
        // `cabinet-general` session that read confidential files or untrusted web output) must
        // propagate taint into the recalling session so recall never launders taint.
        // Non-cabinet/unknown presets fail closed as both taints (B2-P1-3).
        if (preset === 'cabinet-sealed' || ownerSeat?.preset === 'cabinet-sealed'
          || hitTaint.confidentialRead || nonCabinet) {
          touchedSealed = true
        }
        const isArchived = archivedSet.has(hitSid)
        let metaTag: string
        if (meta.kind === 'matter') {
          const m = meta.matter
          const mArchived = m.status === 'archived' || isArchived
          const reopenable = !mArchived || isMatterWithinContinuationWindow(m)
          if (mArchived && reopenable) hasReopenableArchivedMatter = true
          if (mArchived && !reopenable) hasManualRestoreArchive = true
          const parts = [
            'matter',
            `title="${recallMetaValue(m.title)}"`,
            `status=${mArchived ? 'archived' : m.status}`,
            reopenable ? `matterId=${m.matterId}` : 'archived>30d',
            ...(m.deliverableDirs.length > 0 ? [`deliverables=${recallMetaValue(m.deliverableDirs.join(','))}`] : []),
          ]
          metaTag = ` [${parts.join(' | ')}]`
        } else if (meta.kind === 'subagent') {
          const parts = [
            'subagent',
            `seat="${recallMetaValue(meta.seatLabel)}"`,
            ...(meta.ownerTitle !== undefined ? [`matter="${recallMetaValue(meta.ownerTitle)}"`] : []),
            ...(isArchived ? ['archived'] : []),
          ]
          metaTag = ` [${parts.join(' | ')}]`
        } else if (meta.kind === 'seat') {
          const parts = ['seat', `seat="${recallMetaValue(meta.seatLabel)}"`, ...(meta.retired || isArchived ? ['archived'] : [])]
          metaTag = ` [${parts.join(' | ')}]`
        } else if (meta.kind === 'topic') {
          if (isArchived) hasManualRestoreArchive = true
          const topicTitle = topicTitles.get(hitSid)
          const parts = ['topic', ...(topicTitle !== undefined ? [`title="${recallMetaValue(topicTitle)}"`] : []), ...(isArchived ? ['archived'] : [])]
          metaTag = ` [${parts.join(' | ')}]`
        } else {
          metaTag = isArchived ? ' [session | archived]' : ''
        }
        const excerpt = hit.bestMatch.snippet.trim()
        const line = `- session=${hit.header.id} (preset=${preset}, seq=${hit.bestMatch.seq})${metaTag}:\n  ${excerpt}`
        // Round-2 BUG-716: the whole hit line (meta titles included) is external data, not only
        // the excerpt. Wrapping the line keeps the metadata inside the untrusted frame.
        formatted.push(isExternal ? wrapUntrustedExternalContent(`session:${hit.header.id}`, line) : line)
      }
      if (hasReopenableArchivedMatter || hasManualRestoreArchive) {
        formatted.push(
          '(Recall note: archived matters within 30d can be reopened via cabinet_open_matter(matterId) — never show internal IDs; '
          + 'older archived matters & archived topics stay readable here and can be restored 1-click from the left-sidebar Archived drawer.)',
        )
      }
      if (touchedExternal) {
        propagateSelfAndAncestorsTaint(host, sid, 'untrusted', 'session_recall:external-session', 'session_recall:external-session')
      }
      if (touchedSealed) {
        // A delegated child can call `session_recall` too (it inherits the general-tier tool
        // surface), so the recall must reach its caller or the parent could launder it.
        // V5 spawned specialist subagents propagate taint exclusively on dispatch settlement.
        propagateSelfAndAncestorsTaint(host, sid, 'confidential', 'session_recall:sealed-session', 'session_recall:sealed-session')
      }
      return {
        ok: true,
        hitCount: classified.length,
        text: formatted.join('\n'),
      }
    },
  }))
}
