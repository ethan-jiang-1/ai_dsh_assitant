/**
 * Pure diagnostic smell detectors extracted from `diagnose-core.ts`.
 *
 * Isolates leaked dev-repo marker detection, Clean Handoff cross-matter leak scans,
 * `plugin:cabinet/*` trace smell rules (including Ring-2 circuit breaker alerts and
 * MCP HTTP-200 soft-failure warnings), and
 * federated Matter contradiction checks without changing `diagnose-core.ts` signatures.
 */

export interface SessionSmell {
  readonly code: string
  readonly severity: string
  readonly detail: string
  readonly sessionId?: string
  readonly seatId?: string
}

export interface OpenMatterCallTrace {
  readonly callId: string
  readonly turn: unknown
  readonly title: string
  readonly brief: string
  readonly contextFiles: readonly string[]
  matterId?: string
  sessionId?: string
}

export interface SiblingMatterRef {
  readonly matterId?: string
  readonly title: string
  readonly sessionId?: string
}

export interface ApprovalSummaryLite {
  readonly id: string
  readonly toolName: string
  readonly decided: boolean
}

export const DEV_SKILL_MARKERS = [
  'AGENTS.md —— 本 repo',
  'dev-startup',
  'pre-push-evidence',
  'repo-live-probe',
  'semantic-drift-audit',
  'agent-note-judgment',
  'client-ui-contribution',
] as const

const MATTER_TITLE_SUFFIX_RE = new RegExp(
  '(?:\\s*(?:方案|报告|计划|框架|分析|梳理|项目|事项|任务|总结|调研|评估|决策|准备|处理|草稿|清单|制度|流程|培训'
  + '|plan|report|memo|task|matter|framework|analysis|draft))+$',
  'giu',
)
const GENERIC_MATTER_STEMS = new Set(['readme', 'index', 'data', 'notes', 'summary', 'draft', 'memo', 'report', 'plan', 'file', 'files'])

function stringOrEmpty(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

/** Extract distinctive core phrase of a Matter title for Clean Handoff cross-matter leak matching. */
export function coreMatterTitle(title: unknown): string {
  const raw = typeof title === 'string' ? title.trim() : ''
  if (raw === '') return ''
  const stripped = raw.replace(MATTER_TITLE_SUFFIX_RE, '').trim()
  return stripped.length >= 4 ? stripped : raw
}

/** Extract meaningful file stem tokens (>= 4 chars) from workspace-relative file paths. */
export function fileStemTokens(filePath: string): string[] {
  const base = filePath.split(/[/\\]/).pop() ?? ''
  const stem = base.replace(/\.[a-z0-9]+$/i, '')
  return stem
    .split(/[-_.\s]+/)
    .map(s => s.trim().toLowerCase())
    .filter(s => s.length >= 4 && !GENERIC_MATTER_STEMS.has(s))
}

/** Record any leaked repository developer-skill markers found in session text. */
export function scanContextLeakedMarkers(text: string, leakedMarkers: string[]): void {
  if (!text) return
  for (const marker of DEV_SKILL_MARKERS) {
    if (text.includes(marker) && !leakedMarkers.includes(marker)) {
      leakedMarkers.push(marker)
    }
  }
}

/** Detect Clean Handoff cross-contamination where one Matter references sibling IDs/titles. */
export function detectSiblingMatterLeak(input: {
  readonly text: string
  readonly contextLabel: string
  readonly siblingMatters: readonly SiblingMatterRef[] | undefined
  readonly matterId: string | undefined
  readonly matterTitle: string | undefined
  readonly headerSessionId: string
  readonly addSmell: (code: string, severity: string, detail: string) => void
}): void {
  const { text, contextLabel, siblingMatters, matterId, matterTitle, headerSessionId, addSmell } = input
  if (!text || siblingMatters === undefined) return
  const lowerText = text.toLowerCase()
  const selfTitleLower = (matterTitle ?? '').toLowerCase()
  for (const sib of siblingMatters) {
    if (matterId !== undefined && sib.matterId === matterId) continue
    if (sib.sessionId !== undefined && sib.sessionId === headerSessionId) continue
    if (typeof sib.matterId === 'string' && sib.matterId !== '' && lowerText.includes(sib.matterId.toLowerCase())) {
      addSmell('v5-clean-handoff-leak', 'error', `${contextLabel} referenced sibling matterId "${sib.matterId}"`)
      continue
    }
    const sibTitle = sib.title.trim()
    const sibCore = coreMatterTitle(sibTitle)
    const candidates = [sibTitle, sibCore].filter(t => t.length >= 4 && !selfTitleLower.includes(t.toLowerCase()))
    const hit = candidates.find(t => lowerText.includes(t.toLowerCase()))
    if (hit !== undefined) {
      addSmell('v5-clean-handoff-leak', 'error', `${contextLabel} leaked sibling matter "${sibTitle}" (matched "${hit}")`)
    }
  }
}

/** Evaluate per-trace smells on `plugin:cabinet/*` records (dispatch, effort override, Ring-2 circuit breaker). */
export function evaluatePluginTraceSmells(input: {
  readonly type: string
  readonly data: Record<string, unknown>
  readonly isPrimaryLobby: boolean
  readonly addSmell: (code: string, severity: string, detail: string) => void
}): { readonly sawIntentionalHighEffort: boolean } {
  const { type, data, isPrimaryLobby, addSmell } = input
  let sawIntentionalHighEffort = false

  if (type === 'plugin:cabinet/dispatch') {
    if (data.phase === 'circuit_break') {
      addSmell('dispatch-anomaly', 'error', `Auto-wakeup circuit breaker triggered on ${stringOrEmpty(data.dispatchId)} (${stringOrEmpty(data.reason)})`)
    } else if (data.phase === 'busy') {
      addSmell('dispatch-anomaly', 'warn', `cabinet_ask rejected busy_with_user for ${stringOrEmpty(data.toSeatId)} (${stringOrEmpty(data.reason)})`)
    } else if (data.phase === 'interrupted') {
      addSmell('dispatch-anomaly', 'warn', `Interrupted dispatch ${stringOrEmpty(data.dispatchId)} survived restart`)
    }
  }

  if (type === 'plugin:cabinet/effort-override' && isPrimaryLobby) {
    if (data.reason === 'explicit_user_choice' || data.reason === 'model_off') {
      sawIntentionalHighEffort = true
    } else if (data.applied === false) {
      addSmell('l0-overwrite-or-effort-miss', 'warn', `Primary seat effort override did not apply (${stringOrEmpty(data.reason)})`)
    }
  }

  if (type === 'plugin:cabinet/circuit-breaker') {
    const stage = stringOrEmpty(data.stage) || 'unknown'
    const code = stringOrEmpty(data.code) || 'unknown'
    const detail = stringOrEmpty(data.reason)
    const sev = stage === 'stage2_reject' ? 'error' : 'warn'
    addSmell(
      'cabinet-circuit-breaker-tripped',
      sev,
      `Ring-2 circuit breaker ${stage} (${code}${detail !== '' ? `: ${detail}` : ''})`,
    )
  }

  if (type === 'plugin:cabinet/ifc-gate' && data.kind === 'mcp-silent-failure') {
    const toolName = stringOrEmpty(data.toolName) || 'unknown'
    const detail = stringOrEmpty(data.reason)
    addSmell(
      'mcp-silent-failure',
      'warn',
      `External MCP tool ${toolName} returned HTTP-200 with a soft-failure payload${detail !== '' ? `: ${detail}` : ''}`,
    )
  }

  return { sawIntentionalHighEffort }
}

/** Evaluate intra-session sibling cross-contamination across `cabinet_open_matter` calls. */
export function evaluateOpenMatterCrossContamination(
  openMatterCalls: readonly OpenMatterCallTrace[],
  addSmell: (code: string, severity: string, detail: string) => void,
): void {
  for (let i = 0; i < openMatterCalls.length; i += 1) {
    const a = openMatterCalls[i]
    if (a === undefined) continue
    const aTitleLower = a.title.toLowerCase()
    const aBriefLower = a.brief.toLowerCase()
    for (let j = 0; j < openMatterCalls.length; j += 1) {
      if (i === j) continue
      const b = openMatterCalls[j]
      if (b === undefined) continue
      if (b.matterId && aBriefLower.includes(b.matterId.toLowerCase())) {
        addSmell('v5-clean-handoff-leak', 'error', `cabinet_open_matter("${a.title}") brief leaked sibling matterId "${b.matterId}"`)
      }
      const bCore = coreMatterTitle(b.title)
      const candidates = [b.title, bCore].filter(t => t.length >= 4 && !aTitleLower.includes(t.toLowerCase()))
      const hit = candidates.find(t => aBriefLower.includes(t.toLowerCase()))
      if (hit !== undefined) {
        addSmell('v5-clean-handoff-leak', 'error', `cabinet_open_matter("${a.title}") brief contaminated by sibling matter "${b.title}" (matched "${hit}")`)
      }
      const bTitleTokens = new Set(
        [b.title.toLowerCase(), bCore.toLowerCase(), ...b.title.toLowerCase().split(/\s+/)].filter(s => s.length >= 4),
      )
      for (const file of a.contextFiles) {
        for (const stem of fileStemTokens(file)) {
          const matchesB = [...bTitleTokens].some(tok => tok.includes(stem) || stem.includes(tok))
          const matchesA = aTitleLower.includes(stem)
          if (matchesB && !matchesA) {
            addSmell('v5-clean-handoff-leak', 'error', `cabinet_open_matter("${a.title}") contextFiles included sibling file "${file}" belonging to "${b.title}"`)
          }
        }
      }
    }
  }
}

/** Evaluate end-of-session V3 header-drift, context-leak, effort-miss, and unresolved approval smells. */
export function evaluatePostLoopSmells(input: {
  readonly driftHeaderCount: number
  readonly requestHeaderCount: number
  readonly leakedMarkers: readonly string[]
  readonly isPrimaryLobby: boolean
  readonly lastReasoningEffort: string | null
  readonly sawIntentionalHighEffort: boolean
  readonly approvals: Iterable<ApprovalSummaryLite>
  readonly addSmell: (code: string, severity: string, detail: string) => void
}): void {
  const {
    driftHeaderCount,
    requestHeaderCount,
    leakedMarkers,
    isPrimaryLobby,
    lastReasoningEffort,
    sawIntentionalHighEffort,
    approvals,
    addSmell,
  } = input
  if (driftHeaderCount > 0) {
    addSmell('b8-header-drift', 'warn', `Frozen system header drifted (${requestHeaderCount} request/header events, ${driftHeaderCount} non-resume changes — Prompt Cache risk)`)
  }
  if (leakedMarkers.length > 0) {
    addSmell('context-leak', 'error', `Dev repository instructions/skills leaked into session context: ${leakedMarkers.join(', ')}`)
  }
  if (isPrimaryLobby && lastReasoningEffort === 'high' && !sawIntentionalHighEffort) {
    addSmell('l0-overwrite-or-effort-miss', 'warn', 'Primary seat ran at reasoningEffort=high without explicit user choice or effort-override skip trace')
  }
  for (const app of approvals) {
    if (!app.decided) {
      addSmell('dispatch-anomaly', 'warn', `Unresolved approval "${app.id}" on tool "${app.toolName}"`)
    }
  }
}

/** Detect contradictions between federated `matters.json` status and deliverable/summary contracts (BUG-125/132). */
export function evaluateFederationMatterSmells(
  relevantMatters: readonly Record<string, unknown>[],
): SessionSmell[] {
  const smells: SessionSmell[] = []
  for (const m of relevantMatters) {
    const label = `matter:${stringOrEmpty(m.matterId)}`
    const dirs = Array.isArray(m.deliverableDirs) ? m.deliverableDirs.length : 0
    if (m.status === 'delivered' && (m.deliverableState === 'draft' || m.deliverableState === 'review')) {
      smells.push({
        sessionId: stringOrEmpty(m.sessionId),
        seatId: label,
        code: 'matter-delivered-contradicts-contract',
        severity: 'warn',
        detail: `"${stringOrEmpty(m.title)}" says delivered but its deliverable declares ${stringOrEmpty(m.deliverableState)}`,
      })
    }
    if (m.status === 'delivered' && dirs === 0) {
      smells.push({
        sessionId: stringOrEmpty(m.sessionId),
        seatId: label,
        code: 'matter-delivered-without-deliverables',
        severity: 'warn',
        detail: `"${stringOrEmpty(m.title)}" says delivered but declares no deliverable directory`,
      })
    }
    const summary = typeof m.summary === 'string' ? m.summary.trim() : ''
    if (summary !== '' && (/[：:]$/u.test(summary) || summary.startsWith('>'))) {
      smells.push({
        sessionId: stringOrEmpty(m.sessionId),
        seatId: label,
        code: 'matter-summary-fragment',
        severity: 'warn',
        detail: `"${stringOrEmpty(m.title)}" summary is empty, a metadata line or a cut fragment: "${summary.slice(0, 60)}"`,
      })
    }
  }
  return smells
}
