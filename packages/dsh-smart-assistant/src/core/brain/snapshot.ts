/**
 * Cache-friendly Hot Memory prompt snapshot builder (B8 + B9).
 *
 * Host calls `buildFrozenPromptSnapshot` ONCE per root session and freezes the resulting text so
 * subsequent turns reuse the identical prefix and maximize LLM Prompt Cache hit rate.
 *
 * @module src/core/brain/snapshot
 */
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import {
  renderKnowledgeCatalog,
  resolveSeatKnowledgeCollections,
  type ResolvedKnowledgeCollection,
} from '../knowledge/catalog.ts'
import { isMatterWithinContinuationWindow, loadMatters } from '../roster/index.ts'
import type { SeatSpec } from '../roster/types.ts'
import { loadCommitments } from './commitments.ts'
import { loadConflicts } from './conflicts.ts'
import { memoryCapacityWarning } from './memory-guard.ts'
import { readAdvisorTopics, recallTopics, renderTopicRecall } from './recall.ts'
import {
  DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE,
  PEER_ROUTING_CUE_MAX_CHARS,
} from './snapshot-defaults.ts'

export {
  DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE,
  PEER_ROUTING_CUE_MAX_CHARS,
}

export type CabinetSessionRole = 'bound-seat' | 'primary-topic' | 'matter' | 'ephemeral'

export interface PromptSnapshotInput {
  readonly dataDir: string
  readonly deskDir: string
  readonly seat: SeatSpec
  /** Session classification governing identity framing (defaults to `'bound-seat'`). */
  readonly sessionRole?: CabinetSessionRole
  /** Optional initial query hint for summary-only lexical topic recall. */
  readonly queryHint?: string
  /** Total character cap for the frozen snapshot (default 14,000 chars). */
  readonly maxChars?: number
  /** Active cabinet seats (used to render structured `Delegatable Peer Roster` hints). */
  readonly peers?: readonly SeatSpec[]
  /** Optional pre-resolved knowledge collections visible to this seat (P3). */
  readonly knowledgeCollections?: readonly ResolvedKnowledgeCollection[]
  /** Optional custom Lobby triage guidance replacing `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE`. */
  readonly lobbyTriageGuidance?: string
}

function tierShortTag(preset: SeatSpec['preset']): string {
  if (preset === 'cabinet-external') return 'web'
  if (preset === 'cabinet-sealed') return 'offline'
  return 'general'
}

function formatPeerDirectoryLine(peerId: string, peerMap: ReadonlyMap<string, SeatSpec>): string {
  const peer = peerMap.get(peerId)
  if (peer === undefined) return `  - ${peerId}`
  const cue = peer.routing?.whenToConsult?.trim() || peer.roleSummary
  const cueChars = Array.from(cue)
  const clampedCue = cueChars.length > PEER_ROUTING_CUE_MAX_CHARS
    ? `${cueChars.slice(0, PEER_ROUTING_CUE_MAX_CHARS - 1).join('')}…`
    : cue
  const clearanceTag = peer.clearance === 'confidential' ? 'conf' : 'int'
  return `  - \`${peer.id}\` (${peer.displayName}|${tierShortTag(peer.preset)}|${clearanceTag}): ${clampedCue}`
}

function readOptionalText(fs: SafeBoundaryFs, relPath: string): string {
  const branded = asRelativePath(relPath)
  // fail-open-ok: read-only snapshot omits invalid relative path | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (branded.kind !== 'ok') return ''
  const res = fs.readText(branded.value)
  // fail-open-ok: read-only snapshot omits absent or unreadable files | owner: cabinet-core | approver: arch | expires: 2027-06-30
  return res.kind === 'ok' ? res.value.trim() : ''
}

function clampSection(text: string, limit: number): string {
  if (text.length <= limit) return text
  // BUG-978: never slice through the middle of a UTF-16 surrogate pair (lone high surrogate).
  let end = Math.max(0, limit - 24)
  if (end > 0) {
    const lastUnit = text.charCodeAt(end - 1)
    if (lastUnit >= 0xD800 && lastUnit <= 0xDBFF) end -= 1
  }
  return `${text.slice(0, end).trimEnd()}\n… [truncated to budget]`
}

/**
 * Assemble one bounded, deterministic Hot Memory prompt section for a single advisor seat.
 * Returns empty string if `dataDir` cannot be opened safely.
 */
function sanitizeSingleLineMatterTitle(raw: string, maxLen = 60): string {
  return raw
    .replace(/[\r\n\u2028\u2029\t]+/gu, ' ')
    .replace(/·/gu, '-')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLen)
}

export function buildFrozenPromptSnapshot(input: PromptSnapshotInput): string {
  const opened = SafeBoundaryFs.open({ root: input.dataDir, label: 'cabinet data directory' })
  // fail-open-ok: read-only snapshot; empty when dataDir unavailable | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return ''
  const fs = opened.value
  const maxChars = input.maxChars ?? 18_000
  const role = input.sessionRole ?? 'bound-seat'

  if (role === 'ephemeral') {
    const ephemeralLines = [
      '## Ephemeral Ad-Hoc Session (Not Bound to Personal Advisor)',
      '- Session Mode: Ephemeral ad-hoc chat outside the Principal\'s managed cabinet desk.',
      `- Tier Preset: ${input.seat.preset} | Clearance: ${input.seat.clearance}`,
      '- Identity Rule: You are NOT the Principal\'s long-lived Primary Personal Advisor and you do NOT read or write their persistent memory (USER.md / shared/MEMORY.md). Never claim to be their personal advisor or say their memory is empty; if they expect continuity or ask who you are, state plainly that this is a temporary standalone chat and suggest clicking "← 回到私人主理人" at the top-right or "私人主理人" in the left sidebar.',
      '- Boundary Rule: Never search or read host software/repository source files (e.g. vendor/dsh or dev scripts) to troubleshoot UI navigation, and never propose writing launcher scripts to the user\'s OS Desktop.',
    ]
    return clampSection(ephemeralLines.join('\n'), maxChars)
  }

  const soul = readOptionalText(fs, `advisors/${input.seat.id}/SOUL.md`)
  const userProfile = readOptionalText(fs, 'USER.md')
  const sharedMemory = readOptionalText(fs, 'shared/MEMORY.md')
  const seatMemory = readOptionalText(fs, `advisors/${input.seat.id}/MEMORY.md`)

  const warnings: string[] = []
  const sharedWarn = memoryCapacityWarning(sharedMemory, 'shared/MEMORY.md')
  if (sharedWarn !== undefined) warnings.push(sharedWarn)
  const seatWarn = memoryCapacityWarning(seatMemory, `advisors/${input.seat.id}/MEMORY.md`)
  if (seatWarn !== undefined) warnings.push(seatWarn)

  const openCommitments = loadCommitments(input.dataDir)
    .filter(c => c.status === 'open')
    .slice(0, 12)
  const pendingConflicts = (() => {
    const res = loadConflicts(input.dataDir)
    return res.kind === 'ok' ? res.value.filter(c => c.status === 'pending').length : 0
  })()

  const parts: string[] = [
    '## Advisor Seat Identity',
    `- Seat: ${input.seat.displayName} (id: ${input.seat.id})`,
    `- Duty: ${input.seat.roleSummary}`,
    `- Tier Preset: ${input.seat.preset} | Clearance: ${input.seat.clearance}`,
    `- Clean Desk Directory: ${input.deskDir}`,
  ]
  if (role === 'primary-topic') {
    parts.push('- Session Mode: Dedicated topic thread of the Principal\'s Primary Personal Advisor (same advisor, shared long-term memory, preferences, and specialist dispatch; the pinned main thread remains available via "← 回到私人主理人").')
  } else if (role === 'matter') {
    parts.push('- Session Mode: Dedicated isolated Matter thread (一事一专会话). Stay laser-focused on this single matter, dispatch isolated specialists via `cabinet_ask` (default `wait: false`), and never mix unrelated matters into this thread.')
  }
  if ((role === 'bound-seat' || role === 'primary-topic') && input.seat.canDispatch) {
    const triage = input.lobbyTriageGuidance?.trim() || DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE
    parts.push(`- Lobby Multi-Matter Triage: ${triage}`)
    // B8 session-start frozen hint (same cache contract as Open Commitments; live changes resolve
    // through `cabinet_open_matter`). Sanitize and clamp titles so untrusted Matter titles cannot
    // inject prompt lines or starve reserved SOUL/memory budget.
    const loadedMatters = loadMatters(input.dataDir)
    if (loadedMatters.kind === 'ok') {
      const nowMs = Date.now()
      const parseUpdatedMs = (value: string): number => {
        const ms = Date.parse(value)
        return Number.isFinite(ms) ? ms : 0
      }
      const titles = [...loadedMatters.value]
        .filter(matter => isMatterWithinContinuationWindow(matter, nowMs))
        .sort((a, b) => parseUpdatedMs(b.updatedAt) - parseUpdatedMs(a.updatedAt))
        .slice(0, 12)
        .map(matter => sanitizeSingleLineMatterTitle(matter.title, 60))
        .filter(title => title !== '')
      if (titles.length > 0) {
        const renderedTitles = clampSection(titles.join(' · '), 450)
        parts.push(`- Active Matters (titles only; call cabinet_open_matter to compare or continue — when a shared-theme request could match one of these, do not guess): ${renderedTitles}`)
      }
    } else if (loadedMatters.kind !== 'absent') {
      warnings.push(`shared/matters.json unreadable (${loadedMatters.kind}); Active Matters omitted from prompt snapshot.`)
    }
  }
  if (input.seat.authorizedDirs.length > 0) {
    parts.push(`- Authorized External Directories: ${input.seat.authorizedDirs.map(d => `${d.path} (${d.mode})`).join(', ')}`)
  }
  if (input.seat.canDispatch && input.seat.canConsult.length > 0) {
    const peerMap = new Map((input.peers ?? []).filter(p => p.disabled !== true).map(p => [p.id, p]))
    const dispatchHint = input.seat.primary === true && role === 'bound-seat'
      ? 'open a Matter via cabinet_open_matter'
      : 'single-hop via cabinet_ask'
    if (peerMap.size > 0) {
      parts.push(`- Delegatable Peer Roster (${dispatchHint}):\n${input.seat.canConsult.map(id => formatPeerDirectoryLine(id, peerMap)).join('\n')}`)
    } else {
      parts.push(`- Delegatable Peer Seats (${dispatchHint}): ${input.seat.canConsult.join(', ')}`)
    }
  }
  if (input.seat.skills.length > 0) {
    parts.push(`- Recommended Curated Skills: ${input.seat.skills.join(', ')}`)
  }
  const knowledgeCols = input.knowledgeCollections ?? resolveSeatKnowledgeCollections({
    dataDir: input.dataDir,
    seat: input.seat,
    // Fallback path only: production callers pass resolved collections. Keep the dataDir boundary
    // explicit so a preview built without host context still cannot admit a dataDir-covering mount.
    boundaries: { dataDir: input.dataDir },
  })
  const knowledgeCatalog = renderKnowledgeCatalog(knowledgeCols, 650)
  if (knowledgeCatalog !== '') {
    parts.push(`- Knowledge Collections (kb_search/read_document):\n${knowledgeCatalog}`)
  }
  if (pendingConflicts > 0) {
    parts.push(`- Pending Memory Conflicts Awaiting Principal Choice: ${pendingConflicts} (stored in shared/conflicts.json; do not silently overwrite).`)
  }
  if (warnings.length > 0) {
    parts.push(`- Memory Budget Alerts:\n${warnings.map(w => `  - ${w}`).join('\n')}`)
  }

  const topics = readAdvisorTopics(input.dataDir, input.seat.id)
  const renderedTopics = (() => {
    if (topics.length === 0) return ''
    const hint = input.queryHint?.trim() || `${input.seat.displayName} ${input.seat.roleSummary}`
    return renderTopicRecall(recallTopics(topics, hint, 5))
  })()

  // Priority-aware section allocation (BUG-349): reserve budget for Identity, SOUL, Open Commitments,
  // and Seat Memory BEFORE truncating USER.md / Shared Memory / Topics, while preserving canonical order.
  const USER_HEADER = '\n## Principal Profile (USER.md — read-only unless principal confirms)\n'
  const SHARED_HEADER = '\n## Shared Cabinet Memory (shared/MEMORY.md)\n'
  // Exact bytes the two core memory sections need: header + full 2,500/3,000 caps + separators.
  const CORE_MEMORY_RESERVE = USER_HEADER.length + 2_500 + 1 + SHARED_HEADER.length + 3_000 + 1
  let headerText = parts.join('\n')
  if (maxChars >= CORE_MEMORY_RESERVE && headerText.length + CORE_MEMORY_RESERVE > maxChars) {
    // A pathological fixed header (e.g. a 12k-char roleSummary) must not silently squeeze out the
    // pre-reserved USER/shared memory caps (B3-P1-9).
    headerText = clampSection(headerText, maxChars - CORE_MEMORY_RESERVE)
  }
  const fixedHeaderLen = headerText.length
  let budgetLeft = Math.max(0, maxChars - fixedHeaderLen)
  const reserve = (header: string, body: string, cap: number): string | undefined => {
    if (body === '' || budgetLeft <= header.length + 2) return undefined
    const avail = Math.max(0, Math.min(cap, budgetLeft - header.length - 1))
    if (avail === 0) return undefined
    const clamped = clampSection(body, avail)
    const section = `${header}${clamped}`
    budgetLeft = Math.max(0, budgetLeft - section.length - 1)
    return section
  }

  // F3=A: at the normal 18k budget pre-reserve USER.md (2,500) and shared/MEMORY.md (3,000)
  // before SOUL/seat memory, so the 75% memory-pressure threshold stays mathematically honest.
  // Tiny explicit budgets (e.g. 2,200 test fixtures) keep the legacy SOUL-first priority (BUG-349).
  const preReserveProfileMemory = budgetLeft >= CORE_MEMORY_RESERVE
  let userSection: string | undefined
  let sharedSection: string | undefined
  if (preReserveProfileMemory) {
    userSection = reserve(USER_HEADER, userProfile, 2_500)
    sharedSection = reserve(SHARED_HEADER, sharedMemory, 3_000)
  }
  const soulSection = reserve('\n## Seat Charter (SOUL)\n', soul, 3_500)
  const listText = openCommitments.map(c => `- [${c.id}] ${c.text}${c.dueAt ? ` (due: ${c.dueAt})` : ''}`).join('\n')
  const commitSection = openCommitments.length > 0 ? reserve('\n## Open Commitments (shared/commitments.md)\n', listText, 1_500) : undefined
  const seatSection = reserve(`\n## Seat Memory (advisors/${input.seat.id}/MEMORY.md)\n`, seatMemory, 3_000)
  if (!preReserveProfileMemory) {
    userSection = reserve(USER_HEADER, userProfile, 2_500)
    sharedSection = reserve(SHARED_HEADER, sharedMemory, 3_000)
  }
  const topicSection = renderedTopics !== ''
    ? reserve('\n## Relevant Topic Summaries (read file explicitly if full detail is needed)\n', renderedTopics, 2_000)
    : undefined

  const sectionParts: string[] = []
  for (const sec of [soulSection, userSection, sharedSection, seatSection, commitSection, topicSection]) {
    if (sec !== undefined) sectionParts.push(sec)
  }

  return clampSection([headerText, ...sectionParts].join('\n'), maxChars)
}
