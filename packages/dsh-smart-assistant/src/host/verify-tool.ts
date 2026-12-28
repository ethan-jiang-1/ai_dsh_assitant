/**
 * Host-level per-agent tool registration (`installVerifyTools`):
 * - `verify_deliverable` (all 3 tiers): runs deterministic memo structure, arithmetic, citation
 *   (including `:L<start>-L<end>` & `#p<N>`/`#section=`), and dirty source-freshness gates.
 * - `read_document` (all 3 tiers, fenced by `checkHardGuardSync`): pure read-only text/Office/PDF
 *   extractor returning line/page numbers without requiring a Shell.
 * - `cabinet_calc` (`cabinet-sealed` ONLY): zero-network deterministic `node:vm` calculation tool.
 * - `session_recall` (`cabinet-general` ONLY, Phase 0 Contract #1): queries built-in
 *   `ctx.sessionQuery.searchSessions(...)` (NEVER imports `@deepseek-ai/dsh-tool-session-query`),
 *   wraps external-seat hits with untrusted boundaries, and taints the caller (and its ancestors)
 *   when external content is recalled; `cabinet-sealed`/unlabeled hits mark `confidentialRead`
 *   (BUG-144c).
 *
 * @module dsh-smart-assistant/host/verify-tool
 */
import { dirname, isAbsolute, join, relative } from 'node:path'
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
import {
  MEMO_SECTIONS,
  SafeBoundaryFs,
  checkArithmetic,
  checkCitations,
  checkDecisionMemo,
  checkHardGuardSync,
  checkRelativeLinks,
  checkSequenceContinuity,
  checkSourceFreshness,
  citationsFromRecord,
  crossCheckDeclaredNumbers,
  describeFailure,
  expandTildePath,
  extractDocumentText,
  extractLexicalSnippet,
  formatVerifiedNumber,
  isForbiddenAuthorizedDir,
  isInsideDir,
  isMatterWithinContinuationWindow,
  missingMemoSectionMessage,
  parseCitationLocator,
  queryHasCjk,
  resolveCanonicalSync,
  resolveCitationWorkspacePaths,
  resolveEffectiveCapabilities,
  runOfflineCalc,
  scoreLexicalText,
  wrapUntrustedExternalContent,
  type DeliverableVerificationContext,
  type DeliverableVerificationOutcome,
  type Figure,
  type FigureTotal,
  type SourceFingerprint,
} from '../core/index.ts'
import {
  isSafeRegularFileInDir,
  recordHostDeliverableProvenance,
  recordHostVerificationReceipt,
  resolveAndReadFencedDeliverableTarget,
} from './host-fs-gateway.ts'
import { cabinetLogger, onAgentPresetSelected, recordCabinetTrace } from './observability.ts'
import type { CabinetHostService } from './service.ts'

function isSignalAborted(signal: AbortSignal): boolean {
  return signal.aborted
}

function racePromiseWithAbort<T>(promise: Promise<T>, signal: AbortSignal, label: string): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {})
    return Promise.reject(new Error(`${label} aborted`))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      void promise.catch(() => {})
      reject(new Error(`${label} aborted`))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(err instanceof Error ? err : new Error(String(err)))
      },
    )
  })
}

const COMMON_SEARCH_OUTPUT_PROPS = {
  ok: { type: 'boolean' as const, required: true as const },
  hitCount: { type: 'integer' as const, required: true as const },
  text: { type: 'string' as const, required: true as const },
} as const

function renderSearchText(_args: unknown, value: { readonly text: string }): [{ type: 'text'; text: string }] {
  return [{ type: 'text', text: value.text }]
}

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

function propagateSelfAndAncestorsTaint(
  host: CabinetHostService,
  sid: string,
  kind: 'confidential' | 'untrusted',
  selfReason: string,
  ancestorReason: string,
): void {
  if (kind === 'confidential') host.taint.markConfidential(sid, selfReason)
  else host.taint.markUntrusted(sid, selfReason)
  if (host.getSubagentSeatBinding(sid) === undefined) {
    for (const ancestor of host.parentChainOf(sid)) {
      if (kind === 'confidential') host.taint.markConfidential(ancestor, ancestorReason)
      else host.taint.markUntrusted(ancestor, ancestorReason)
    }
  }
}

export function installVerifyTools(ctx: Context, host: CabinetHostService): void {
  const log = cabinetLogger(ctx, 'verify')
  const agentDisposers = new Map<string, Array<() => void>>()
  const calcDisposers = new Map<string, () => void>()
  const recallDisposers = new Map<string, () => void>()

  const runBuiltinVerification = (vCtx: DeliverableVerificationContext): DeliverableVerificationOutcome => {
    const issues: string[] = []
    const warnings: string[] = []
    const { targetFile, baseWorkspace, markdown, seat, deskDir, checkMemoStructure, figures, totals, sourceFingerprints } = vCtx

    // Relative-link & label-consistency gate (BUG-100/102)
    const fileDir = dirname(targetFile)
    const linkCheck = checkRelativeLinks(markdown, fileDir)
    for (const p of linkCheck.problems) {
      issues.push(p.reason === 'missing'
        // BUG-610: one wording for missing, directory, and out-of-bundle paths avoids outside existence oracle.
        ? `broken relative link "${p.target}" (L${p.line}): not a regular file inside this bundle — it is missing, a directory, or outside the bundle (links cannot leave the bundle; cite another bundle as plain backticked \`path:Lx-Ly\` text instead of a link)`
        : `label mismatch (L${p.line}): "${p.label}" points at "${p.target}" — the label's number disagrees with the target file's number`)
    }
    // Sequence continuity (BUG-102): gaps WARN; legitimate merges must be recorded in the README.
    const fileDirBoundary = SafeBoundaryFs.open({ root: fileDir, label: 'deliverable directory' })
    if (fileDirBoundary.kind !== 'ok') {
      throw new Error(describeFailure(fileDirBoundary) ?? 'deliverable directory is unavailable')
    }
    const fileDirListed = fileDirBoundary.value.listEntries()
    if (fileDirListed.kind !== 'ok') {
      throw new Error(describeFailure(fileDirListed) ?? 'deliverable directory cannot be listed')
    }
    const seqCheck = checkSequenceContinuity(fileDirListed.value.map(entry => entry.name))
    if (seqCheck.missing.length > 0) {
      warnings.push(`numbering gap: missing ${seqCheck.missing.join(', ')} — if files were merged, record the merge in the directory README`)
    }

    // Arithmetic gate (when figures or totals are supplied, BUG-191)
    let checkedFigures = 0
    let recomputedFigures = 0
    if (figures.length > 0 || totals.length > 0) {
      const canonicalFileDir = resolveCanonicalSync(fileDir, '/')
      const arith = checkArithmetic(figures, totals, {
        // BUG-115/134/139: delegate to single host-fs-gateway regular-file check inside bundle dir.
        scriptExists: scriptPath => isSafeRegularFileInDir(canonicalFileDir, scriptPath),
      })
      if (arith.kind !== 'ok') {
        issues.push(`arithmetic gate failed: ${arith.kind === 'corrupt' ? arith.reason : arith.kind}`)
      } else {
        checkedFigures = arith.value.figures
        recomputedFigures = arith.value.recomputed
        for (const p of arith.value.problems) {
          issues.push(`arithmetic[${p.label}] (${p.reason}): ${p.detail}`)
        }
      }
      // BUG-115/116/191: always cross-check declared numbers even if `figures` was empty.
      const declared = [
        ...figures.map(f => ({ label: f.label, value: f.value, kind: 'figure' as const })),
        ...totals.map(t => ({ label: t.label, value: t.value, kind: 'total' as const })),
      ]
      for (const mismatch of crossCheckDeclaredNumbers(markdown, declared).mismatches) {
        issues.push(
          mismatch.reason === 'not-finite'
            ? `declared ${mismatch.kind} "${mismatch.label}" is not a finite number`
            : `declared ${mismatch.kind} "${mismatch.label}" = ${String(mismatch.value)} does not appear in the document body — 正文与声明必须对得上`,
        )
      }
    }

    // Memo structure & placeholder gate (optional)
    if (checkMemoStructure) {
      const memo = checkDecisionMemo(markdown)
      if (memo.kind !== 'ok') {
        issues.push(`memo structure failed: ${memo.kind === 'corrupt' ? memo.reason : memo.kind}`)
      } else {
        const found = new Set(memo.value.sectionsFound)
        for (const required of MEMO_SECTIONS) {
          if (!found.has(required)) issues.push(missingMemoSectionMessage(required, memo.value.headings))
        }
        for (const ph of memo.value.placeholders) {
          issues.push(`standing placeholder at L${ph.line}: "${ph.match}" — 裸占位必须写完；若确需回填，请写清缺什么、谁补、影响哪个结论（例：「待补：缺 2025 年工资薪金总额，需财务补，影响 A 档测算」）`)
        }
        for (const bf of memo.value.backfills) {
          warnings.push(`open backfill at L${bf.line}: ${bf.detail.slice(0, 80)}`)
        }
      }
    }

    // Citations gate (including :Lstart-Lend & #pN anchors; BUG-373 runs hard guard per local citation)
    const citations = citationsFromRecord(markdown)
    const guardCtx = {
      dshHome: host.dshHome,
      userHome: host.userHome,
      dataDir: host.dataDir,
      deskDir,
      confidentialDir: host.confidentialDir,
      seat,
      sessionCwd: baseWorkspace,
      knowledgeCollections: host.resolveSeatKnowledge(seat, false),
      toolPolicy: host.listToolPolicies(),
    }
    const safeCitations = citations.filter((c) => {
      const target = c.target.trim()
      if (/^https?:/iu.test(target)) return true
      const loc = parseCitationLocator(target)
      if (/^[a-z][a-z0-9+.-]*:/iu.test(loc.filePath)) return true
      // BUG-914: guard EVERY candidate spelling `checkCitations` may probe, never just the first
      // `existsSync` hit (a `dir%20a/` directory must never mask a fenced `dir a` file).
      const candidatePaths = resolveCitationWorkspacePaths(baseWorkspace, loc.filePath)
      const pathsToCheck = candidatePaths.length > 0
        ? candidatePaths
        : [isAbsolute(loc.filePath) ? loc.filePath : join(baseWorkspace, loc.filePath)]
      for (const absCited of pathsToCheck) {
        const denied = checkHardGuardSync(guardCtx, 'read', { file_path: absCited })
        if (denied !== undefined) {
          issues.push(`citation "${c.target}" refused by hard guard: ${denied}`)
          return false
        }
      }
      return true
    })
    const citVerdict = checkCitations(baseWorkspace, safeCitations)
    if (citVerdict.kind !== 'ok') {
      issues.push(`citations gate failed: ${citVerdict.kind === 'corrupt' ? citVerdict.reason : citVerdict.kind}`)
    } else {
      for (const p of citVerdict.value.problems) {
        issues.push(`citation "${p.citation.target}" invalid (${p.reason})`)
      }
    }

    // Source freshness gate (B15)
    if (sourceFingerprints.length > 0) {
      const fresh = checkSourceFreshness(baseWorkspace, sourceFingerprints)
      for (const entry of fresh.entries) {
        if (entry.status !== 'fresh') {
          issues.push(`stale evidence source "${entry.path}": ${entry.status}`)
        }
      }
    }

    const arithmeticNote = checkedFigures > 0
      ? `figures=${String(checkedFigures)} (${String(recomputedFigures)} recomputed from expressions)`
      : 'no arithmetic figures declared — numbers were NOT recomputed'
    const summaryNote = issues.length === 0
      ? `${arithmeticNote}, citations=${String(citations.length)} verified, 0 issues${warnings.length > 0 ? `, ${String(warnings.length)} warning(s)` : ''}.`
      : `${String(issues.length)} issue(s) found across arithmetic/citations/structure/freshness/links.`
    return {
      issues,
      warnings,
      summaryNote,
      ...(figures.length + totals.length > 0
        ? { arithmetic: { declared: figures.length + totals.length, recomputed: recomputedFigures } }
        : {}),
    }
  }

  // Dogfood the DeliverableVerifier seam by registering built-in checks at priority 0.
  ctx.effect(() => host.registerDeliverableVerifier({
    id: 'cabinet:builtin-deliverable',
    description: 'Built-in structural links, arithmetic, decision memo, citation, and freshness checks.',
    priority: 0,
    verify: runBuiltinVerification,
  }), 'cabinet-host.builtinDeliverableVerifier')

  const registerCalcTool = (agent: Agent): () => void => {
    const sid = String(agent.id)
    return agent.ctx.tools.register(defineTool({
      name: 'cabinet_calc',
      description: 'Execute deterministic offline JavaScript calculations in a network-free VM sandbox. Exposes readText(path), readCsv(path), round(n, digits), sum(arr), and mean(arr) fenced to the clean desk and authorized directories.',
      parameters: {
        code: { type: 'string', required: true, description: 'JavaScript function body returning a JSON-serializable calculation result.' },
        timeout_ms: { type: 'integer', description: 'Optional timeout in milliseconds (100..2000, default 2000).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            resultJson: { type: 'string', required: true },
            filesRead: { type: 'array', required: true, items: { type: 'string' } },
            untrusted: { type: 'boolean' },
            error: { type: 'string' },
          },
        },
        render: (_args, value) => {
          const text = value.ok
            ? `CALC RESULT:\n${value.resultJson}`
            : `CALC ERROR: ${value.error ?? 'unknown error'}`
          return [{
            type: 'text',
            text: value.untrusted === true ? wrapUntrustedExternalContent('cabinet_calc:untrusted-input', text) : text,
          }]
        },
      },
      isConcurrencySafe: () => true,
      execute: async ({ code, timeout_ms }) => {
        const seat = host.resolveEffectiveSeat(agent)
        const cwd = host.resolveSessionCwd(agent)
        if (!resolveEffectiveCapabilities(seat).calc) {
          return Promise.resolve({
            ok: false,
            resultJson: 'null',
            filesRead: [],
            error: `cabinet_calc is disabled for seat "${seat.id}" (${seat.preset}).`,
          })
        }
        const permittedKnowledgeRoots = host
          .resolveSeatKnowledge(seat, true)
          .filter(c => c.scope !== 'mount' || isForbiddenAuthorizedDir(c.rootPath, {
            userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir,
          }) === undefined)
          .map(c => c.rootPath)
        const roots = [
          host.deskDir,
          join(host.dataDir, 'advisors', seat.id),
          join(host.dataDir, 'shared'),
          join(host.dataDir, 'USER.md'),
          ...seat.authorizedDirs.map(d => d.path),
          ...permittedKnowledgeRoots,
        ]
        const guardCtx = await host.resolveHardGuardContext(agent)
        const res = runOfflineCalc(code, roots, cwd, {
          ...(timeout_ms !== undefined ? { timeoutMs: Math.min(timeout_ms, 2000) } : {}),
          dshHome: host.dshHome,
          userHome: host.userHome,
          dataDir: host.dataDir,
          allowConfidential: seat.clearance === 'confidential',
          checkPath: canonical => checkHardGuardSync(guardCtx, 'cabinet_calc', { file_path: canonical }),
        })
        let touchedUntrusted = false
        const seatAuthRoots = seat.authorizedDirs.map(d => d.path)
        for (const readFile of res.filesRead) {
          host.recordSessionFileRead(sid, readFile, cwd, seatAuthRoots)
          if (host.isConfidentialReadTarget(readFile, cwd, seat.id)) {
            propagateSelfAndAncestorsTaint(host, sid, 'confidential', `cabinet_calc:${readFile}`, `subagent:cabinet_calc:${readFile}`)
          }
          if (host.isUntrustedReadTarget(readFile, cwd, seat)) {
            touchedUntrusted = true
            propagateSelfAndAncestorsTaint(host, sid, 'untrusted', `cabinet_calc:${readFile}`, `subagent:cabinet_calc:${readFile}`)
          }
        }
        recordCabinetTrace(agent.session, 'plugin:cabinet/verify', {
          tool: 'cabinet_calc',
          pass: res.ok,
          seatId: seat.id,
          ...(res.error !== undefined ? { summary: res.error.slice(0, 160) } : {}),
        }, { logger: log })
        if (!res.ok) {
          log.warn(`cabinet_calc failed seat=${seat.id}: ${res.error ?? 'unknown error'}`)
        }
        return Promise.resolve({
          ok: res.ok,
          resultJson: res.ok ? JSON.stringify(res.result, null, 2) : 'null',
          filesRead: [...res.filesRead],
          ...(touchedUntrusted ? { untrusted: true } : {}),
          ...(res.error !== undefined ? { error: res.error } : {}),
        })
      },
    }))
  }

  const registerRecallTool = (agent: Agent): () => void => {
    const sid = String(agent.id)
    return agent.ctx.tools.register(defineTool({
      name: 'session_recall',
      description: 'Search historical sessions using the built-in DSH full-text sessionQuery engine. Excerpts from external-tier sessions are framed as untrusted data.',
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
        const page = await engine.searchSessions(
          // Round-2 BUG-736: ask for one extra row so self-filtering can still fill `limit`.
          { query, limit: maxLimit + 1 },
          { signal: exec.signal },
        )
        const hits: RecallHit[] = page.items.filter(item => String(item.header.id) !== sid).slice(0, maxLimit)
        const canonicalDesk = resolveCanonicalSync(host.deskDir, host.deskDir)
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
          hits.push(...fallbackHits)
        }
        if (hits.length === 0) {
          return { ok: true, hitCount: 0, text: `No historical sessions matched "${query}".` }
        }
        const archivedSet = new Set((ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
        const seats = host.getManifest().seats
        type ClassifiedHit =
          | { readonly kind: 'matter'; readonly hitSid: string; readonly matter: NonNullable<ReturnType<typeof host.getMatterBySessionId>> }
          | { readonly kind: 'subagent'; readonly hitSid: string; readonly seatLabel: string; readonly ownerTitle?: string }
          | { readonly kind: 'seat'; readonly hitSid: string; readonly seatLabel: string; readonly retired: boolean }
          | { readonly kind: 'topic'; readonly hitSid: string }
          | { readonly kind: 'session'; readonly hitSid: string }

        const classified = hits.map((hit): { readonly hit: typeof hit; readonly preset: string; readonly meta: ClassifiedHit } => {
          const hitSid = String(hit.header.id)
          const rawPreset = hit.header.agentPreset
          const preset = rawPreset === undefined || rawPreset === '' ? 'unknown' : rawPreset
          const matter = host.getMatterBySessionId(hitSid)
          if (matter !== undefined) return { hit, preset, meta: { kind: 'matter', hitSid, matter } }
          const binding = host.getSubagentSeatBinding(hitSid)
          if (binding !== undefined) {
            const seatLabel = seats.find(s => s.id === binding.seatId)?.displayName ?? binding.seatId
            const ownerTitle = binding.matterId !== undefined ? host.getMatterById(binding.matterId)?.title : undefined
            return { hit, preset, meta: { kind: 'subagent', hitSid, seatLabel, ...(ownerTitle !== undefined ? { ownerTitle } : {}) } }
          }
          const seatMatch = seats.find(s => s.currentSessionId === hitSid || (s.retiredSessionIds ?? []).includes(hitSid))
          if (seatMatch !== undefined) {
            return { hit, preset, meta: { kind: 'seat', hitSid, seatLabel: seatMatch.displayName, retired: seatMatch.currentSessionId !== hitSid } }
          }
          const isTopic = isDeskTopicHeader(hit.header, canonicalDesk, host.deskDir)
          return { hit, preset, meta: { kind: isTopic ? 'topic' : 'session', hitSid } }
        })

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
        for (const { hit, preset, meta } of classified) {
          const hitSid = meta.hitSid
          const hitTaint = host.effectiveSessionTaint(hitSid)
          const isExternal = preset === 'cabinet-external' || hitTaint.untrustedInput
          if (isExternal) touchedExternal = true
          // BUG-144(c) + BUG-204: a `cabinet-sealed` hit or any runtime-tainted session (e.g. a
          // `cabinet-general` session that read confidential files or untrusted web output) must
          // propagate taint into the recalling session so recall never launders taint.
          if (preset === 'cabinet-sealed' || preset === 'unknown' || hitTaint.confidentialRead) {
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

  const syncConditionalTools = (agent: Agent): void => {
    const sid = String(agent.id)
    if (!agentDisposers.has(sid)) return
    const seat = host.resolveEffectiveSeat(agent)
    const caps = resolveEffectiveCapabilities(seat)

    const hasCalc = calcDisposers.has(sid)
    if (caps.calc && !hasCalc) {
      calcDisposers.set(sid, registerCalcTool(agent))
    } else if (!caps.calc && hasCalc) {
      calcDisposers.get(sid)?.()
      calcDisposers.delete(sid)
    }

    const hasRecall = recallDisposers.has(sid)
    if (caps.sessionRecall && !hasRecall) {
      recallDisposers.set(sid, registerRecallTool(agent))
    } else if (!caps.sessionRecall && hasRecall) {
      recallDisposers.get(sid)?.()
      recallDisposers.delete(sid)
    }
  }

  const syncAllConditionalTools = (): void => {
    for (const agent of ctx.agents.list()) {
      syncConditionalTools(agent)
    }
  }

  const bindAgent = (agent: Agent): void => {
    const sid = String(agent.id)
    if (agentDisposers.has(sid)) return
    const disposers: Array<() => void> = []
    agentDisposers.set(sid, disposers)

    host.observeAgent(agent)

    // Note: downward native pruning (`disableNativeTools`) & MCP containment are owned centrally
    // by `installToolPolicyHooks` (`tool-policy-hooks.ts`) via fail-closed `tools.restrict({ allow })`.

    // 1. `read_document` — all 3 cabinet presets (read-only, fenced by checkHardGuardSync)
    disposers.push(agent.ctx.tools.register(defineTool({
      name: 'read_document',
      description: 'Read a text, Markdown, CSV, JSON, YAML, DOCX, XLSX, PPTX, or PDF document from the clean desk or authorized directories with line and page numbers (no shell required).',
      parameters: {
        file_path: { type: 'string', required: true, description: 'Path to the document file.' },
        start_line: { type: 'integer', description: '1-based starting line number (default 1).' },
        max_lines: { type: 'integer', description: 'Maximum lines to return (default 200, max 1000).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            path: { type: 'string', required: true },
            format: { type: 'string', required: true },
            totalLines: { type: 'integer', required: true },
            truncated: { type: 'boolean', required: true },
            omittedCells: { type: 'integer' },
            content: { type: 'string', required: true },
            error: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.ok
            ? `[${value.format} | ${value.path} | lines=${value.totalLines}${value.truncated ? ' (truncated)' : ''}`
              + `${typeof value.omittedCells === 'number' && value.omittedCells > 0 ? ` ${value.omittedCells} cells omitted` : ''}]\n${value.content}`
            : `read_document error: ${value.error ?? 'unknown failure'}`,
        }],
      },
      isConcurrencySafe: () => true,
      execute: ({ file_path, start_line, max_lines }) => {
        const seat = host.resolveEffectiveSeat(agent)
        const cwd = host.resolveSessionCwd(agent)
        const canonical = resolveCanonicalSync(expandTildePath(file_path, host.userHome), cwd)
        const extracted = extractDocumentText(canonical, {
          ...(start_line !== undefined ? { startLine: start_line } : {}),
          ...(max_lines !== undefined ? { maxLines: max_lines } : {}),
        })
        if (extracted.ok) host.recordSessionFileRead(sid, canonical, cwd, seat.authorizedDirs.map(d => d.path))
        const isUntrusted = extracted.ok && host.isUntrustedReadTarget(canonical, cwd, seat)
        return Promise.resolve({
          ok: extracted.ok,
          path: extracted.path,
          format: extracted.format,
          totalLines: extracted.totalLines,
          truncated: extracted.truncated,
          ...(extracted.omittedCells !== undefined ? { omittedCells: extracted.omittedCells } : {}),
          content: isUntrusted ? wrapUntrustedExternalContent(`doc:${extracted.path}`, extracted.content) : extracted.content,
          ...(extracted.error !== undefined ? { error: extracted.error } : {}),
        })
      },
    })))

    // 1b. `kb_search` — all 3 cabinet presets (lazy SQLite FTS5 + document-reader over seat-permitted knowledge collections & topics, P3b)
    disposers.push(agent.ctx.tools.register(defineTool({
      name: 'kb_search',
      description: 'Search this seat\'s permitted read-only knowledge collections (shared/knowledge, seat knowledge, mounted collections, and seat topics) across Markdown, text, CSV, JSON, YAML, DOCX, XLSX, PPTX, and PDF files. Returns line/page-anchored snippets with sensitivity and trust labels.',
      parameters: {
        query: { type: 'string', required: true, description: 'Search terms (Chinese or English, treated strictly as data).' },
        collection: { type: 'string', description: 'Optional collection ID to restrict search scope.' },
        limit: { type: 'integer', description: 'Maximum hits to return (1..20, default 6).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...COMMON_SEARCH_OUTPUT_PROPS,
            backend: { type: 'string', required: true },
            indexedFiles: { type: 'integer', required: true },
          },
        },
        render: renderSearchText,
      },
      isConcurrencySafe: () => true,
      timeoutMs: host.resolveToolTimeoutMs('kb_search', 30_000),
      execute: async ({ query, collection, limit }, exec) => {
        if (exec.signal.aborted) {
          return {
            ok: false,
            backend: 'sqlite-fts5',
            indexedFiles: 0,
            hitCount: 0,
            text: 'kb_search aborted.',
          }
        }
        const seat = host.resolveEffectiveSeat(agent)
        const collections = host.resolveSeatKnowledge(seat, true).filter(c => c.scope !== 'mount' || isForbiddenAuthorizedDir(c.rootPath, {
          userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir,
        }) === undefined)
        if (collections.length === 0) {
          return {
            ok: true,
            backend: 'sqlite-fts5',
            indexedFiles: 0,
            hitCount: 0,
            text: 'No knowledge collections are configured or populated for this seat.',
          }
        }
        const res = await racePromiseWithAbort(
          host.knowledgeIndex.search({
            query,
            collections,
            ...(collection !== undefined ? { collectionId: collection } : {}),
            limit: limit ?? 6,
            signal: exec.signal,
          }),
          exec.signal,
          'kb_search',
        )
        if (res.hits.length === 0) {
          return {
            ok: true,
            backend: res.backend,
            indexedFiles: res.indexedFiles,
            hitCount: 0,
            text: `No knowledge hits matched "${query}" across ${String(res.indexedFiles)} file(s).`,
          }
        }
        let touchedConfidential = false
        let touchedUntrusted = false
        const lines: string[] = []
        const cwd = host.resolveSessionCwd(agent)
        const colsById = new Map(collections.map(c => [c.id, c]))
        for (const hit of res.hits) {
          const hitCol = colsById.get(hit.collectionId)
          const hitAbs = hitCol !== undefined ? join(hitCol.rootPath, hit.relativePath) : undefined
          const isConfHit = hit.classification === 'confidential'
            || (hitAbs !== undefined && host.isConfidentialReadTarget(hitAbs, cwd, seat.id))
          const isUntrustedHit = hit.trust === 'external-untrusted'
            || (hitAbs !== undefined && host.isUntrustedReadTarget(hitAbs, cwd, seat))
          if (isConfHit) touchedConfidential = true
          if (isUntrustedHit) touchedUntrusted = true
          const effectiveCls = isConfHit ? 'confidential' : hit.classification
          const effectiveTrust = isUntrustedHit ? 'external-untrusted' : hit.trust
          const sectionTag = hit.sectionPath !== undefined && hit.sectionPath !== '' ? ` · §${hit.sectionPath}` : ''
          const line = `- [${hit.collectionId}] ${hit.relativePath}:L${hit.lineStart}-L${hit.lineEnd}${sectionTag} (${hit.format} | ${effectiveCls}/${effectiveTrust})\n${hit.snippet}`
          // BUG-891: keep attacker-controlled relativePath and sectionPath inside the untrusted frame.
          lines.push(isUntrustedHit
            ? wrapUntrustedExternalContent(`kb:${hit.collectionId}`, line)
            : line)
        }
        if (touchedConfidential) {
          const reason = `kb_search:${query.slice(0, 60)}`
          propagateSelfAndAncestorsTaint(host, sid, 'confidential', reason, `subagent:${reason}`)
        }
        if (touchedUntrusted) {
          const reason = `kb_search:untrusted:${query.slice(0, 60)}`
          propagateSelfAndAncestorsTaint(host, sid, 'untrusted', reason, `subagent:${reason}`)
        }
        return {
          ok: true,
          backend: res.backend,
          indexedFiles: res.indexedFiles,
          hitCount: res.hits.length,
          text: lines.join('\n\n'),
        }
      },
    })))

    // 2. `verify_deliverable` — all 3 cabinet presets (deterministic arithmetic + memo + citations + freshness)
    disposers.push(agent.ctx.tools.register(defineTool({
      name: 'verify_deliverable',
      description: 'Deterministically verify a deliverable document or bundle directory: checks decision-memo structure & standing placeholders, declared arithmetic figures & totals, local/URL citation existence & line bounds, optional source-file freshness, relative-link existence with line numbers (links must stay inside the bundle directory — cite other bundles as plain backticked `path:Lx-Ly` text), `NN-` label ↔ target-filename agreement (mismatches FAIL), and numbered-file sequence continuity (gaps WARN — legitimate merges must be recorded in the directory README; warnings never flip `ok`). Every declared `figures`/`totals` entry needs a `script` that is either a computable expression (`360+120+90`, `(2500*0.03)+2000`) or a shipped file path (`calc.py`): expressions are really evaluated and compared with `value`, paths must exist in the bundle, and prose such as `3.5kg x 168` is REFUSED. Declared `value` must match the recomputed result within a relative tolerance of 1e-9 (so a repeating decimal needs about 10 significant digits, e.g. `166.6666667` not `166.666667`), and declared numbers must also appear in the document body verbatim, and when no figures are declared the receipt says the numbers were not recomputed.',
      parameters: {
        file_path: { type: 'string', required: true, description: 'Path to the deliverable Markdown file (or README.md inside a deliverable directory).' },
        workspace: { type: 'string', description: 'Base workspace directory for resolving relative citations (defaults to session cwd).' },
        check_memo_structure: { type: 'boolean', description: 'Check 5-section decision memo headings and placeholders (default false).' },
        figures: {
          type: 'array',
          description: 'Optional declared figures { label, value, script } verified by the arithmetic gate.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              label: { type: 'string', required: true },
              value: { type: 'number', required: true },
              script: { type: 'string', required: true },
            },
          },
        },
        totals: {
          type: 'array',
          description: 'Optional claimed totals { label, over, value, script } checked against figures.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              label: { type: 'string', required: true },
              over: { type: 'array', required: true, items: { type: 'string' } },
              value: { type: 'number', required: true },
              script: { type: 'string', required: true },
            },
          },
        },
        source_fingerprints: {
          type: 'array',
          description: 'Optional source fingerprints { path, mtimeMs, sha256 } to verify underlying evidence has not drifted.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: { type: 'string', required: true },
              mtimeMs: { type: 'number', required: true },
              sha256: { type: 'string', required: true },
            },
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            filePath: { type: 'string', required: true },
            summary: { type: 'string', required: true },
            issues: { type: 'array', required: true, items: { type: 'string' } },
            warnings: { type: 'array', required: true, items: { type: 'string' } },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.ok
            ? `VERIFIED OK (${value.filePath}): ${value.summary}`
            : `VERIFICATION FAILED (${value.filePath}):\n${value.issues.map(i => `- ${i}`).join('\n')}`,
        }],
      },
      isConcurrencySafe: () => true,
      timeoutMs: host.resolveToolTimeoutMs('verify_deliverable', 30_000),
      execute: async ({ file_path, workspace, check_memo_structure, figures, totals, source_fingerprints }, exec) => {
        if (exec.signal.aborted) {
          host.emitVerificationOutcome({
            sessionId: sid,
            seatId: host.resolveEffectiveSeat(agent).id,
            ok: false,
            filePath: file_path,
            figuresCount: 0,
            recomputedCount: 0,
            citationsCount: 0,
            issuesCount: 1,
            aborted: true,
          })
          return {
            ok: false,
            filePath: file_path,
            summary: 'verify_deliverable aborted.',
            issues: ['verify_deliverable aborted before verification started.'],
            warnings: [],
          }
        }
        const seat = host.resolveEffectiveSeat(agent)
        const cwd = host.resolveSessionCwd(agent)
        const fenced = resolveAndReadFencedDeliverableTarget({
          filePath: file_path,
          cwd,
          ...(workspace !== undefined ? { workspace } : {}),
          deskDir: host.deskDir,
          authorizedDirs: seat.authorizedDirs,
        })
        if (!fenced.ok) {
          host.emitVerificationOutcome({
            sessionId: sid,
            seatId: seat.id,
            ok: false,
            filePath: fenced.filePath,
            figuresCount: 0,
            recomputedCount: 0,
            citationsCount: 0,
            issuesCount: 1,
            aborted: false,
          })
          return {
            ok: false,
            filePath: fenced.filePath,
            summary: fenced.summary,
            issues: [fenced.issue],
            warnings: [],
          }
        }
        const { targetFile, resolvedTarget, baseWorkspace, markdown } = fenced
        const figList: readonly Figure[] = (figures ?? []).map(f => ({ label: f.label, value: f.value, script: f.script }))
        const totList: readonly FigureTotal[] = (totals ?? []).map(t => ({
          label: t.label,
          over: [...t.over],
          value: t.value,
          script: t.script,
        }))
        const snaps: readonly SourceFingerprint[] = (source_fingerprints ?? []).map(s => ({
          path: s.path,
          mtimeMs: s.mtimeMs,
          sha256: s.sha256,
        }))

        // Track confidential & untrusted taint for the target deliverable itself AND local citations (BUG-900),
        // and auto-inject session-captured read fingerprints for cited in-workspace sources (B15 / M2-A).
        if (host.isConfidentialReadTarget(resolvedTarget, cwd, seat.id)) {
          propagateSelfAndAncestorsTaint(host, sid, 'confidential', `verify_deliverable:${resolvedTarget}`, `subagent:verify_deliverable:${resolvedTarget}`)
        }
        if (host.isUntrustedReadTarget(resolvedTarget, cwd, seat)) {
          propagateSelfAndAncestorsTaint(host, sid, 'untrusted', `verify_deliverable:${resolvedTarget}`, `subagent:verify_deliverable:${resolvedTarget}`)
        }
        const guardCtx = await host.resolveHardGuardContext(agent)
        const citations = citationsFromRecord(markdown)
        const baseWorkspaceCanonical = resolveCanonicalSync(baseWorkspace, '/')
        const sessionReads = host.getSessionFileReads(sid)
        const explicitCanonicals = new Set(snaps.map(s => resolveCanonicalSync(s.path, baseWorkspaceCanonical)))
        const seenAutoCanonicals = new Set<string>()
        const autoSnaps: SourceFingerprint[] = []
        for (const c of citations) {
          const target = c.target.trim()
          if (/^https?:/iu.test(target)) continue
          const loc = parseCitationLocator(target)
          if (/^[a-z][a-z0-9+.-]*:/iu.test(loc.filePath)) continue
          const candidatePaths = resolveCitationWorkspacePaths(baseWorkspace, loc.filePath)
          const pathsToCheck = candidatePaths.length > 0
            ? candidatePaths
            : [isAbsolute(loc.filePath) ? loc.filePath : join(baseWorkspace, loc.filePath)]
          for (const absCited of pathsToCheck) {
            if (checkHardGuardSync(guardCtx, 'read', { file_path: absCited }) !== undefined) continue
            const canonicalCited = resolveCanonicalSync(absCited, baseWorkspace)
            if (host.isConfidentialReadTarget(canonicalCited, cwd, seat.id)) {
              propagateSelfAndAncestorsTaint(host, sid, 'confidential', c.target, `subagent:${c.target}`)
            }
            if (host.isUntrustedReadTarget(canonicalCited, cwd, seat)) {
              propagateSelfAndAncestorsTaint(host, sid, 'untrusted', c.target, `subagent:${c.target}`)
            }
            if (
              sessionReads !== undefined
              && isInsideDir(canonicalCited, baseWorkspaceCanonical)
              && canonicalCited !== resolvedTarget
              && !explicitCanonicals.has(canonicalCited)
              && !seenAutoCanonicals.has(canonicalCited)
            ) {
              const cached = sessionReads.get(canonicalCited)
              if (cached !== undefined) {
                seenAutoCanonicals.add(canonicalCited)
                autoSnaps.push({
                  path: relative(baseWorkspaceCanonical, canonicalCited).replaceAll('\\', '/') || loc.filePath,
                  mtimeMs: cached.mtimeMs,
                  sha256: cached.sha256,
                })
              }
            }
          }
        }

        const vCtx: DeliverableVerificationContext = {
          targetFile,
          baseWorkspace,
          markdown,
          seat,
          deskDir: host.deskDir,
          checkMemoStructure: check_memo_structure === true,
          figures: figList,
          totals: totList,
          sourceFingerprints: autoSnaps.length > 0 ? [...snaps, ...autoSnaps] : snaps,
          signal: exec.signal,
        }

        const issues: string[] = []
        const warnings: string[] = []
        let builtinNote: string | undefined
        let builtinArithmetic: { readonly declared: number; readonly recomputed: number } | undefined
        const extraNotes: string[] = []
        const COMPANION_VERIFIER_TIMEOUT_MS = 5_000

        for (const verifier of host.listDeliverableVerifiers()) {
          if (isSignalAborted(exec.signal)) break
          if (verifier.id === 'cabinet:builtin-deliverable') {
            if (verifier.match !== undefined && !verifier.match(vCtx)) continue
            const outcome = await racePromiseWithAbort(
              Promise.resolve(verifier.verify(vCtx)),
              exec.signal,
              verifier.id,
            )
            issues.push(...outcome.issues)
            if (outcome.warnings !== undefined) warnings.push(...outcome.warnings)
            if (outcome.summaryNote !== undefined) builtinNote = outcome.summaryNote
            if (outcome.arithmetic !== undefined) builtinArithmetic = outcome.arithmetic
            continue
          }

          let timer: ReturnType<typeof setTimeout> | undefined
          try {
            const matched = verifier.match === undefined ? true : verifier.match(vCtx)
            if (!matched) continue
            const outcome = await Promise.race([
              racePromiseWithAbort(Promise.resolve(verifier.verify(vCtx)), exec.signal, verifier.id),
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                  reject(new Error(`timed out after ${String(COMPANION_VERIFIER_TIMEOUT_MS)}ms`))
                }, COMPANION_VERIFIER_TIMEOUT_MS)
              }),
            ])
            issues.push(...outcome.issues)
            if (outcome.warnings !== undefined) warnings.push(...outcome.warnings)
            if (outcome.summaryNote !== undefined && outcome.summaryNote.trim() !== '') {
              extraNotes.push(outcome.summaryNote.trim())
            }
          } catch (err) {
            if (isSignalAborted(exec.signal)) break
            const detail = err instanceof Error ? err.message : String(err)
            log.warn(`companion DeliverableVerifier "${verifier.id}" failed: ${detail}`)
            issues.push(`companion verifier "${verifier.id}" failed (${detail}); verification failed closed.`)
          } finally {
            if (timer !== undefined) clearTimeout(timer)
          }
        }

        if (isSignalAborted(exec.signal)) {
          host.emitVerificationOutcome({
            sessionId: sid,
            seatId: seat.id,
            ok: false,
            filePath: targetFile,
            figuresCount: figList.length + totList.length,
            recomputedCount: builtinArithmetic?.recomputed ?? 0,
            citationsCount: citations.length,
            issuesCount: 1,
            aborted: true,
          })
          return {
            ok: false,
            filePath: targetFile,
            summary: 'verify_deliverable aborted.',
            issues: ['verify_deliverable aborted before completion.'],
            warnings,
          }
        }

        const baseSummary = issues.length === 0
          ? (builtinNote ?? 'verification passed, 0 issues.')
          : `${String(issues.length)} issue(s) found across arithmetic/citations/structure/freshness/links.`
        const summary = extraNotes.length > 0 ? `${baseSummary} (${extraNotes.join('; ')})` : baseSummary
        const dirtySource = issues.some(i => i.startsWith('stale evidence source'))
        recordCabinetTrace(agent.session, 'plugin:cabinet/verify', {
          tool: 'verify_deliverable',
          pass: issues.length === 0,
          seatId: seat.id,
          errorsCount: issues.length,
          dirtySource,
          summary: summary.slice(0, 160),
        }, { logger: log })
        let receiptSha256: string | undefined
        if (issues.length > 0) {
          log.warn(`verify_deliverable failed seat=${seat.id} issues=${issues.length}: ${issues[0] ?? ''}`)
        } else if (figList.length > 0 || totList.length > 0) {
          const declaredTotal = figList.length + totList.length
          if (builtinArithmetic !== undefined
            && builtinArithmetic.declared === declaredTotal
            && builtinArithmetic.recomputed === declaredTotal) {
            // Persist host-owned receipt outside <deskDir> keyed by content SHA-256 (Slice 2 structural defense).
            const verifiedRows = [
              ...totList.map(t => ({ label: t.label, value: formatVerifiedNumber(t.value), ok: true as const })),
              ...figList.map(f => ({ label: f.label, value: formatVerifiedNumber(f.value), ok: true as const })),
            ]
            receiptSha256 = recordHostVerificationReceipt(host.dataDir, host.deskDir, resolvedTarget, {
              documentText: markdown,
              seatId: seat.id,
              rows: verifiedRows,
              header: `${String(verifiedRows.length)}/${String(verifiedRows.length)} 算术核验通过`,
            })
            if (receiptSha256 !== undefined) {
              const verifiedMatterId = host.getSubagentSeatBinding(sid)?.matterId ?? host.getMatterBySessionId(sid)?.matterId
              try {
                recordHostDeliverableProvenance(host.dataDir, host.deskDir, resolvedTarget, {
                  seatId: seat.id,
                  sessionId: sid,
                  ...(verifiedMatterId !== undefined ? { matterId: verifiedMatterId } : {}),
                  role: 'verifier',
                })
              } catch (err) {
                log.warn(`deliverable provenance record failed seat=${seat.id}: ${err instanceof Error ? err.message : String(err)}`)
              }
            }
          } else {
            // BUG-682: script-path entries are NOT host-recomputed. Withholding the receipt keeps the
            // bundle seat-declared instead of claiming a mechanical verification the host never did.
            warnings.push(
              `host arithmetic receipt withheld: only ${String(builtinArithmetic?.recomputed ?? 0)}/${String(declaredTotal)} declared value(s) were evaluated by the host (script-file entries remain seat-declared)`,
            )
          }
        }
        host.emitVerificationOutcome({
          sessionId: sid,
          seatId: seat.id,
          ok: issues.length === 0,
          filePath: targetFile,
          figuresCount: figList.length + totList.length,
          recomputedCount: builtinArithmetic?.recomputed ?? 0,
          citationsCount: citations.length,
          issuesCount: issues.length,
          ...(receiptSha256 !== undefined ? { receiptSha256 } : {}),
          aborted: false,
        })
        return { ok: issues.length === 0, filePath: targetFile, summary, issues, warnings }
      },
    })))

    // 3 & 4. `cabinet_calc` and `session_recall` are mounted & torn down dynamically as seat bindings/presets evolve.
    syncConditionalTools(agent)
  }

  for (const agent of ctx.agents.list()) bindAgent(agent)
  const offCreated = ctx.on('agent/created', ({ agent }) => { bindAgent(agent) })
  const offDisposed = ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    host.clearSessionFileReads(sid)
    agentDisposers.delete(sid)
    calcDisposers.get(sid)?.()
    calcDisposers.delete(sid)
    recallDisposers.get(sid)?.()
    recallDisposers.delete(sid)
  })
  const offBindingChange = host.onSessionBindingChange(() => { syncAllConditionalTools() })
  const offPresetSelected = onAgentPresetSelected(ctx, host, syncConditionalTools)
  ctx.effect(() => () => {
    offCreated()
    offDisposed()
    offBindingChange()
    offPresetSelected()
    for (const list of agentDisposers.values()) {
      for (const dispose of list) dispose()
    }
    agentDisposers.clear()
    for (const dispose of calcDisposers.values()) dispose()
    calcDisposers.clear()
    for (const dispose of recallDisposers.values()) dispose()
    recallDisposers.clear()
  }, 'cabinet-host.verifyTools')
}
