/**
 * Shared Layer 0 Matter<->Role engagement projection, sidebar fold persistence,
 * strict drag-to-split gating, and fallback native hooks (zero DSH runtime imports).
 * @module dsh-smart-assistant/client/contract/role-projection
 */
import type { DispatchRecord, MatterRecord, SeatSpec } from '../../core/types.ts'
import type { DragEvent as ReactDragEvent } from 'react'
import { findPrimarySeat, isDispatchAlert, isDispatchRunning, isReliableDispatchDeliverable, mergeDispatches, type CabinetStateSnapshot } from './api'
import { matterDeliverableDirs } from './cards'
import type { SessionStatus } from './contracts'
import { tr } from './i18n'
import { BOARD_FOLDS_STORAGE_KEY, SESSION_DRAG_MIME } from './ids'

export interface NativeBoardSessionSummary {
  readonly id: string
  readonly title?: string
  readonly displayTitle?: string
  readonly running?: boolean
  readonly blank?: boolean
  readonly updatedAt?: number
  readonly retainedBy?: { readonly mainView?: number }
}

export interface NativeBoardSessionList {
  readonly byId?: Readonly<Record<string, NativeBoardSessionSummary | undefined>>
  /** Client session-list arrival phase; fallback fixtures omit it and are treated as ready. */
  readonly phase?: 'pending' | 'ready'
}

export interface NativeBoardWorkspacesSnapshot {
  readonly archivedSessionIds?: readonly string[]
}

export interface NativeSectionScroller {
  readonly bindScrollerRef?: (el: HTMLElement | null) => void
}

export type UseSessionsHook = <T>(sel: (s: NativeBoardSessionList) => T) => T
export type UseSessionStatusHook = <T>(sel: (s: ReadonlyMap<string, SessionStatus>) => T) => T
export type UseWorkspacesHook = <T>(sel: (s: NativeBoardWorkspacesSnapshot) => T) => T
export type UseSectionScrollerHook = () => NativeSectionScroller

const EMPTY_SESSION_LIST: NativeBoardSessionList = {}
const EMPTY_STATUS_MAP: ReadonlyMap<string, SessionStatus> = new Map()
const EMPTY_WORKSPACES: NativeBoardWorkspacesSnapshot = {}
const EMPTY_SCROLLER: NativeSectionScroller = {}

/** Stable fallback hooks so components always satisfy `react/rules-of-hooks` when mounted outside DSH. */
export const NOOP_USE_SESSIONS: UseSessionsHook = sel => sel(EMPTY_SESSION_LIST)
export const NOOP_USE_SESSION_STATUS: UseSessionStatusHook = sel => sel(EMPTY_STATUS_MAP)
export const NOOP_USE_WORKSPACES: UseWorkspacesHook = sel => sel(EMPTY_WORKSPACES)
export const NOOP_USE_SECTION_SCROLLER: UseSectionScrollerHook = () => EMPTY_SCROLLER

/** Shared reader for native `useSessions` / `useSessionStatus` / `useWorkspaces` props (unconditional hook order). */
export function useNativeBoardContext(props: {
  readonly useSessions?: UseSessionsHook | undefined
  readonly useSessionStatus?: UseSessionStatusHook | undefined
  readonly useWorkspaces?: UseWorkspacesHook | undefined
}): {
  readonly sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>
  readonly statusMap: ReadonlyMap<string, SessionStatus>
  readonly archivedSet: ReadonlySet<string>
  readonly sessionListPhase: 'pending' | 'ready'
} {
  const sessionsById = (props.useSessions ?? NOOP_USE_SESSIONS)(s => s.byId) ?? {}
  const statusMap = (props.useSessionStatus ?? NOOP_USE_SESSION_STATUS)(s => s)
  const archivedIds = (props.useWorkspaces ?? NOOP_USE_WORKSPACES)(s => s.archivedSessionIds) ?? []
  const sessionListPhase = (props.useSessions ?? NOOP_USE_SESSIONS)(s => s.phase) ?? 'ready'
  return { sessionsById, statusMap, archivedSet: new Set(archivedIds), sessionListPhase }
}

export interface BoardFoldState {
  readonly matters: boolean
  readonly topics: boolean
  readonly roles: boolean
}

export const DEFAULT_BOARD_FOLDS: BoardFoldState = { matters: true, topics: true, roles: true }

export function readBoardFolds(): BoardFoldState {
  if (typeof localStorage === 'undefined') return DEFAULT_BOARD_FOLDS
  try {
    const raw = localStorage.getItem(BOARD_FOLDS_STORAGE_KEY)
    if (raw == null || raw === '') return DEFAULT_BOARD_FOLDS
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_BOARD_FOLDS
    const rec = parsed as Record<string, unknown>
    return {
      matters: typeof rec.matters === 'boolean' ? rec.matters : true,
      topics: typeof rec.topics === 'boolean' ? rec.topics : true,
      roles: typeof rec.roles === 'boolean' ? rec.roles : true,
    }
  } catch {
    return DEFAULT_BOARD_FOLDS
  }
}

export function writeBoardFolds(next: BoardFoldState): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(BOARD_FOLDS_STORAGE_KEY, JSON.stringify(next))
  } catch { /* ignore private-mode / quota errors */ }
}

export type RoleEngagementStatus = 'waiting' | 'running' | 'ready' | 'archived'

export interface RoleEngagement {
  readonly matter: MatterRecord
  readonly seatId: string
  readonly childSessionId?: string
  readonly parentSessionId: string
  readonly latestDispatch?: DispatchRecord
  readonly status: RoleEngagementStatus
  readonly deliverableDirs: readonly string[]
}

export interface MatterRoleParticipant {
  readonly seat: SeatSpec
  readonly status: 'waiting' | 'running' | 'ready'
  readonly dot: 'warning' | 'ongoing' | 'done'
  readonly childSessionId?: string
  readonly parentSessionId: string
  readonly latestDispatch?: DispatchRecord
}

export interface RoleBoardEntry {
  readonly seat: SeatSpec
  readonly status: 'waiting' | 'running' | 'ready' | 'standby'
  readonly dot: 'warning' | 'ongoing' | 'done' | 'idle'
  readonly subText: string
  readonly activeEngagements: readonly RoleEngagement[]
  readonly allEngagements: readonly RoleEngagement[]
  readonly canDrag: boolean
}

export interface SpecialistChildMatch {
  readonly matter: MatterRecord
  readonly seat: SeatSpec
  readonly parentSessionId: string
}

const STATUS_RANK: Readonly<Record<RoleEngagementStatus, number>> = {
  waiting: 0,
  running: 1,
  ready: 2,
  archived: 3,
}

const dispatchTime = (d: DispatchRecord): string => d.finishedAt ?? d.startedAt ?? d.queuedAt

function pickLatestDispatch(dispatches: readonly DispatchRecord[]): DispatchRecord | undefined {
  if (dispatches.length === 0) return undefined
  const weight = (d: DispatchRecord): number => (d.status === 'waiting_approval' ? 0 : isDispatchRunning(d) ? 1 : 2)
  return [...dispatches].sort((a, b) => weight(a) - weight(b) || dispatchTime(b).localeCompare(dispatchTime(a)))[0]
}

function resolveSeatMatterLink(
  matter: MatterRecord,
  seatId: string,
  allDispatches: readonly DispatchRecord[],
  deliverableContributorsByDir: ReadonlyMap<string, ReadonlySet<string>>,
  state: CabinetStateSnapshot,
): {
  readonly engaged: boolean
  readonly dispatches: readonly DispatchRecord[]
  readonly childSessionId?: string
  readonly parentSessionId: string
  readonly delivDirs: readonly string[]
} {
  const canonicalChild = matter.specialistChildren?.[seatId]
  const dispatches = allDispatches.filter(d =>
    d.toSeatId === seatId && (d.matterId === matter.matterId || d.fromSessionId === matter.sessionId))
  const delivDirs = matterDeliverableDirs(state, matter).filter((dir) => {
    const contributors = deliverableContributorsByDir.get(dir)
    if (contributors?.has(seatId) === true) return true
    return dispatches.some(d => d.status !== 'error' && d.deliverableDir === dir && isReliableDispatchDeliverable(state, d))
  })
  const engaged = canonicalChild != null || dispatches.some(d => d.status !== 'error') || delivDirs.length > 0
  const subagentDispatches = dispatches.filter(d => d.executionMode === 'subagent' && d.childSessionId != null)
  const canonicalMatch = canonicalChild != null ? subagentDispatches.find(d => d.childSessionId === canonicalChild) : undefined
  const latestSub = pickLatestDispatch(subagentDispatches)
  const childSessionId = canonicalChild ?? latestSub?.childSessionId
  const parentSessionId = canonicalMatch?.fromSessionId ?? latestSub?.fromSessionId ?? matter.sessionId
  return {
    engaged,
    dispatches,
    ...(childSessionId !== undefined ? { childSessionId } : {}),
    parentSessionId,
    delivDirs,
  }
}

function buildContributorMap(state: CabinetStateSnapshot): ReadonlyMap<string, ReadonlySet<string>> {
  const out = new Map<string, Set<string>>()
  const add = (dir: string, seatId: string | undefined): void => {
    if (seatId == null || seatId === '') return
    let set = out.get(dir)
    if (set === undefined) {
      set = new Set()
      out.set(dir, set)
    }
    set.add(seatId)
  }
  for (const d of state.deliverables) {
    add(d.dir, d.authorSeatId)
    add(d.dir, d.verifierSeatId)
    for (const cid of d.contributorSeatIds ?? []) add(d.dir, cid)
  }
  return out
}

function computeEngagementStatus(
  matter: MatterRecord,
  dispatches: readonly DispatchRecord[],
  childSessionId: string | undefined,
  statusMap: ReadonlyMap<string, SessionStatus> | undefined,
  sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>,
  archivedSet: ReadonlySet<string>,
): RoleEngagementStatus {
  if (matter.status === 'archived' || archivedSet.has(matter.sessionId)) return 'archived'
  const hasWaitingDsp = dispatches.some(isDispatchAlert)
  const childStatus = childSessionId != null ? statusMap?.get(childSessionId) : undefined
  if (hasWaitingDsp || childStatus?.pendingInteraction != null) return 'waiting'
  const hasRunningDsp = dispatches.some(isDispatchRunning)
  const childRunning = childSessionId != null && (childStatus?.running === true || sessionsById[childSessionId]?.running === true)
  if (hasRunningDsp || childRunning) return 'running'
  return 'ready'
}

/**
 * Derive all Matters a specialist Role participates in, strictly deduped per `(matterId, seatId)`.
 * `MatterRecord.specialistChildren` is the canonical durable link (immune to `dispatches.json`'s cap);
 * `activeDispatches` is the durable authority for live status, while `useSessionStatus` only OR-promotes.
 */
export function buildRoleEngagements(
  state: CabinetStateSnapshot,
  seatId: string,
  statusMap: ReadonlyMap<string, SessionStatus> | undefined,
  sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>,
  archivedSet: ReadonlySet<string>,
): readonly RoleEngagement[] {
  const allDispatches = mergeDispatches(state)
  const contributorsByDir = buildContributorMap(state)
  const out: RoleEngagement[] = []
  for (const matter of state.matters ?? []) {
    const link = resolveSeatMatterLink(matter, seatId, allDispatches, contributorsByDir, state)
    if (!link.engaged) continue
    const latestDispatch = pickLatestDispatch(link.dispatches)
    const status = computeEngagementStatus(matter, link.dispatches, link.childSessionId, statusMap, sessionsById, archivedSet)
    out.push({
      matter,
      seatId,
      ...(link.childSessionId !== undefined ? { childSessionId: link.childSessionId } : {}),
      parentSessionId: link.parentSessionId,
      ...(latestDispatch !== undefined ? { latestDispatch } : {}),
      status,
      deliverableDirs: link.delivDirs,
    })
  }
  return out.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || b.matter.updatedAt.localeCompare(a.matter.updatedAt))
}

/** Derive enabled specialist Roles participating in one Matter, sorted `waiting -> running -> ready`. */
export function buildMatterParticipants(
  state: CabinetStateSnapshot,
  matter: MatterRecord,
  statusMap: ReadonlyMap<string, SessionStatus> | undefined,
  sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>,
  archivedSet: ReadonlySet<string>,
): readonly MatterRoleParticipant[] {
  const primary = findPrimarySeat(state)
  const allDispatches = mergeDispatches(state)
  const contributorsByDir = buildContributorMap(state)
  const out: MatterRoleParticipant[] = []
  for (const seat of state.manifest.seats) {
    if (seat.disabled === true || seat.id === primary?.id) continue
    const link = resolveSeatMatterLink(matter, seat.id, allDispatches, contributorsByDir, state)
    if (!link.engaged) continue
    const latestDispatch = pickLatestDispatch(link.dispatches)
    const raw = computeEngagementStatus(matter, link.dispatches, link.childSessionId, statusMap, sessionsById, archivedSet)
    const status: MatterRoleParticipant['status'] = raw === 'waiting' ? 'waiting' : raw === 'running' ? 'running' : 'ready'
    out.push({
      seat,
      status,
      dot: status === 'waiting' ? 'warning' : status === 'running' ? 'ongoing' : 'done',
      ...(link.childSessionId !== undefined ? { childSessionId: link.childSessionId } : {}),
      parentSessionId: link.parentSessionId,
      ...(latestDispatch !== undefined ? { latestDispatch } : {}),
    })
  }
  return out.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])
}

/** Shared drag-to-split eligibility gate mirroring DSH `Rows.tsx:557` plus Cabinet safety guards. */
export function isSessionDraggable(
  sessionId: string | undefined,
  mainSid: string | undefined,
  activePanelId: string | null,
  archivedSet: ReadonlySet<string>,
  sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>,
  extraBlocked = false,
): boolean {
  if (extraBlocked || sessionId == null || sessionId === '') return false
  if (activePanelId !== null || sessionId === mainSid || archivedSet.has(sessionId)) return false
  // Round-2 BUG-738: fail closed — without a loaded session summary (useSessions pending/empty)
  // the row is not known to be a valid, non-blank, draggable session.
  const summary = sessionsById[sessionId]
  if (summary == null) return false
  if (summary.blank === true) return false
  return true
}

export const startSessionDrag = (sessionId: string) => (e: ReactDragEvent<HTMLElement>): void => {
  e.dataTransfer.effectAllowed = 'copy'
  e.dataTransfer.setData(SESSION_DRAG_MIME, sessionId)
}

/** Build flat sidebar Role entries (enabled non-primary seats only) with aggregated live status. */
export function buildRoleBoardEntries(
  state: CabinetStateSnapshot,
  statusMap: ReadonlyMap<string, SessionStatus> | undefined,
  sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>,
  archivedSet: ReadonlySet<string>,
  mainSid: string | undefined,
  activePanelId: string | null,
  lang: 'zh' | 'en',
): readonly RoleBoardEntry[] {
  const primary = findPrimarySeat(state)
  const specialists = state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary?.id)
  return specialists.map((seat): RoleBoardEntry => {
    const allEngagements = buildRoleEngagements(state, seat.id, statusMap, sessionsById, archivedSet)
    const activeEngagements = allEngagements.filter(e => e.status !== 'archived')
    const directSid = seat.currentSessionId
    const directStatus = directSid != null ? statusMap?.get(directSid) : undefined
    const directWaiting = directStatus?.pendingInteraction != null
    const directRunning = directStatus?.running === true || (directSid != null && sessionsById[directSid]?.running === true)
    const firstWait = activeEngagements.find(e => e.status === 'waiting')
    const firstRun = activeEngagements.find(e => e.status === 'running')
    const isBlank = state.seatBlankById?.[seat.id] === true || (directSid != null && sessionsById[directSid]?.blank === true)
    const status: RoleBoardEntry['status'] = (directWaiting || firstWait != null)
      ? 'waiting'
      : (directRunning || firstRun != null)
        ? 'running'
        : (activeEngagements.length > 0 || (directSid != null && !isBlank))
          ? 'ready'
          : 'standby'
    const dot: RoleBoardEntry['dot'] = status === 'waiting'
      ? 'warning'
      : status === 'running'
        ? 'ongoing'
        : status === 'ready'
          ? 'done'
          : 'idle'
    const firstEng = activeEngagements[0]
    const subText = firstWait != null
      ? tr(`待确认 · ${firstWait.matter.title}`, `Review · ${firstWait.matter.title}`, lang)
      : directWaiting
        ? tr('待你确认', 'Needs review', lang)
        : firstRun != null
          ? tr(`办理中 · ${firstRun.matter.title}`, `Working · ${firstRun.matter.title}`, lang)
          : directRunning
            ? tr('对话处理中…', 'Working…', lang)
            : firstEng != null
              ? firstEng.matter.title
              : status === 'standby'
                ? tr('按需唤醒', 'Standby', lang)
                : tr('待命 · 可直接对话', 'Ready · direct chat', lang)
    return {
      seat,
      status,
      dot,
      subText,
      activeEngagements,
      allEngagements,
      canDrag: isSessionDraggable(directSid, mainSid, activePanelId, archivedSet, sessionsById, isBlank),
    }
  })
}

/** Identify whether `sessionId` is a Cabinet specialist subagent child spawned under a Matter. */
export function findCabinetSpecialistChild(state: CabinetStateSnapshot, sessionId: string | undefined): SpecialistChildMatch | undefined {
  if (sessionId == null || sessionId === '') return undefined
  for (const matter of state.matters ?? []) {
    if (matter.specialistChildren == null) continue
    for (const [seatId, cid] of Object.entries(matter.specialistChildren)) {
      if (cid !== sessionId) continue
      const seat = state.manifest.seats.find(s => s.id === seatId)
      if (seat != null) return { matter, seat, parentSessionId: matter.sessionId }
    }
  }
  for (const d of mergeDispatches(state)) {
    if (d.executionMode !== 'subagent' || d.childSessionId !== sessionId) continue
    const seat = state.manifest.seats.find(s => s.id === d.toSeatId)
    const matter = d.matterId != null
      ? (state.matters ?? []).find(m => m.matterId === d.matterId)
      : (state.matters ?? []).find(m => m.sessionId === d.fromSessionId)
    if (seat != null && matter != null) {
      return { matter, seat, parentSessionId: d.fromSessionId || matter.sessionId }
    }
  }
  return undefined
}
