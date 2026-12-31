/**
 * DSH-Native thin left-sidebar Action Board (`sidebar.workspaces` priority -10) and bottom utility bar
 * (`sidebar.footer.action`), consuming native `useSessions`/`useSessionStatus`/`useWorkspaces`/`usePanelInfo`/
 * `useSectionScroller`, `uiWorkspace`, and `@deepseek-ai/dsh-client-ui-primitives`. Zero child-slot
 * re-declarations so HMR/unmount falls back cleanly to native `WorkspaceBrowser`.
 * @module dsh-smart-assistant/client/board/action-board
 */
import type { MatterRecord } from '../../core/types.ts'
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react'
import type { CabinetClientStore, CabinetStateSnapshot } from '../contract/api'
import {
  countAlertDispatches, findPrimarySeat, findSeatBySession, getMatterDispatchAttention, isDecisionProposal,
  isMatterUnread, isPrimaryTopicSession, pendingOf, projectCabinetLifecycle, projectMattersState, useCabinetState,
} from '../contract/api'
import {
  archiveMatterWithToast, archiveReadyMattersBatch, archiveTopicWithToast, injectSlots,
  matterDeliverableDirs, matterView, navBadgeIcon, openSessionAndClose, seatBadge, seatInk,
} from '../contract/cards'
import { openPrimaryAssistant, openSeatDirectAndClose } from '../contract/navigation'
import type { ClientContext, SessionStatus } from '../contract/contracts'
import { useKeyedSingleFlight, useVersionedAsync } from '../contract/hooks'
import { fmtErr, pluralEn, tr, useProductLang } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID, CABINET_PANEL_ID, CABINET_ROUTINES_PANEL_ID } from '../contract/ids'
import { NIcon, NMenu, NStateDot, cls, toastOk, toastWarn } from '../contract/primitives'
import {
  NOOP_USE_SECTION_SCROLLER,
  buildMatterParticipants, buildRoleBoardEntries, isSessionDraggable, readBoardFolds, startSessionDrag,
  useNativeBoardContext, writeBoardFolds,
  type BoardFoldState, type NativeBoardSessionSummary, type UseSectionScrollerHook, type UseSessionsHook,
  type UseSessionStatusHook, type UseWorkspacesHook,
} from '../contract/role-projection'
import { mountedSid as getMountedSid, useMountedSessionId } from '../contract/runtime'
import { searchShortcutHint as getSearchShortcutHint } from '../contract/shortcut-hints'
import styles from './board.module.css'

export interface ActionBoardProps {
  wide?: boolean
  expandSidebar?: () => void
  useSessions?: UseSessionsHook
  useSessionStatus?: UseSessionStatusHook
  useWorkspaces?: UseWorkspacesHook
  usePanelInfo?: <T>(sel: (s: { activePanelId: string | null }) => T) => T
  useSectionScroller?: UseSectionScrollerHook
}

export type MatterBucket = 'waiting' | 'active' | 'done' | 'archived'
export interface BoardMatterEntry {
  matter: MatterRecord
  bucket: MatterBucket
  subText: string
  dot: 'warning' | 'ongoing' | 'done' | 'idle'
}

export function classifyMatterForBoard(
  matter: MatterRecord,
  state: CabinetStateSnapshot,
  nativeStatus: SessionStatus | undefined,
  nativeSummary: NativeBoardSessionSummary | undefined,
  nativeArchived: boolean,
  lang: 'zh' | 'en',
): BoardMatterEntry {
  if (matter.status === 'archived' || nativeArchived) {
    return { matter, bucket: 'archived', dot: 'idle', subText: tr('已归档', 'Archived', lang) }
  }
  const mv = matterView(matter, lang)
  const attn = getMatterDispatchAttention(state, matter)
  const dsp = attn.runningDispatch
  const alert = attn.alertDispatch
  if (nativeStatus?.pendingInteraction != null || mv.awaiting || alert != null) {
    return {
      matter,
      bucket: 'waiting',
      dot: 'warning',
      subText: mv.pendingCount > 0
        ? tr(`${mv.pendingCount} 项待定`, `${mv.pendingCount} to decide`, lang)
        : matter.status === 'waiting_approval' || alert != null ? tr('待你确认', 'Needs review', lang) : tr('等你拍板', 'Awaiting you', lang),
    }
  }
  const unread = isMatterUnread(matter)
  if (nativeStatus?.running || nativeSummary?.running || dsp || matter.status === 'active') {
    const stage = dsp ? ((dsp.steps ?? []).filter(s => s.status === 'running').at(-1)?.label ?? dsp.toDisplayName) : undefined
    return {
      matter,
      bucket: 'active',
      dot: 'ongoing',
      subText: stage ? tr(`${stage}进行中…`, `${stage}…`, lang) : unread ? tr('有新进展', 'New update', lang) : tr('办理中', 'In progress', lang),
    }
  }
  const n = matterDeliverableDirs(state, matter).length
  const subText = n > 0
    ? tr(`${n} 份成果 · 可归档`, `${pluralEn(n, 'deliverable', 'deliverables')} · ready`, lang)
    : matter.status === 'turned'
      ? (unread ? tr('有新回复 · 可归档', 'New reply · ready', lang) : tr('已回复 · 可归档', 'Replied · ready', lang))
      : tr('已交卷 · 可归档', 'Ready to archive', lang)
  return { matter, bucket: 'done', dot: 'done', subText }
}

const HomeGlyph = ({ size = 16 }: { size?: number }): ReactElement => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
    <path
      d="M3.5 9.2L10 3.8l6.5 5.4V16a1.5 1.5 0 0 1-1.5 1.5h-3.3v-4.2a1.7 1.7 0 0 0-3.4 0v4.2H5A1.5 1.5 0 0 1 3.5 16V9.2Z"
      stroke="currentColor"
      strokeWidth={1.55}
      strokeLinejoin="round"
    />
  </svg>
)

const MemGlyph = ({ size = 15 }: { size?: number }): ReactElement => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h8A1.5 1.5 0 0 1 16 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-8A2.5 2.5 0 0 1 4 14.5v-9Z" stroke="currentColor" strokeWidth={1.45} />
    <path d="M7.5 7h5M7.5 10h5M7.5 13h3" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" />
  </svg>
)

const RuleGlyph = ({ size = 15 }: { size?: number }): ReactElement => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
    <circle cx={10} cy={10} r={6.8} stroke="currentColor" strokeWidth={1.45} />
    <path d="M10 6.2V10l2.6 1.6" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const TeamGlyph = ({ size = 15 }: { size?: number }): ReactElement => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden={true}>
    <circle cx={7.5} cy={7.5} r={2.6} stroke="currentColor" strokeWidth={1.45} />
    <path d="M3 15.5c.5-2.2 2.2-3.5 4.5-3.5s4 1.3 4.5 3.5" stroke="currentColor" strokeWidth={1.45} strokeLinecap="round" />
    <circle cx={13.8} cy={8.2} r={1.9} stroke="currentColor" strokeWidth={1.4} />
    <path d="M13.5 12.2c1.7.2 3 1.2 3.5 3" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
  </svg>
)

const ChatGlyph = ({ size = 13 }: { size?: number }): ReactElement => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
    <path
      d="M2.6 4.4A1.8 1.8 0 0 1 4.4 2.6h7.2a1.8 1.8 0 0 1 1.8 1.8v5.2a1.8 1.8 0 0 1-1.8 1.8H6.5L3.3 13.6V11.4a.8.8 0 0 0-.7-.8V4.4Z"
      stroke="currentColor"
      strokeWidth={1.35}
      strokeLinejoin="round"
    />
  </svg>
)

const podChevron = (open: boolean): ReactElement => (
  <span className={cls(styles.podChev, !open && styles.closed)} aria-hidden={true}>
    {NIcon('ChevronDown', 11)}
  </span>
)

function renderCollapsedAlerts(waitCount: number, runCount: number, lang: 'zh' | 'en'): ReactElement | null {
  if (waitCount <= 0 && runCount <= 0) return null
  return (
    <span className={styles.lensAlerts}>
      {waitCount > 0 ? <span className={cls(styles.lensPill, styles.warn)}>{tr(`${waitCount} 待拍板`, `${waitCount} due`, lang)}</span> : null}
      {runCount > 0 ? <span className={cls(styles.lensPill, styles.run)}>{tr(`${runCount} 进行中`, `${runCount} active`, lang)}</span> : null}
    </span>
  )
}

const ARCHIVE_PREVIEW_LIMIT = 20

interface BoardTopicEntry {
  readonly sid: string
  readonly title: string
  readonly updatedAt: number
}

type CombinedArchivedEntry =
  | { readonly kind: 'matter'; readonly ts: number; readonly entry: BoardMatterEntry }
  | { readonly kind: 'topic'; readonly ts: number; readonly topic: BoardTopicEntry }

export function createActionBoard(ctx: ClientContext, store: CabinetClientStore): (props?: ActionBoardProps) => ReactElement {
  return function CabinetActionBoard(props: ActionBoardProps = {}) {
    const lang = useProductLang()
    const state = useCabinetState(store)
    const wide = props.wide !== false
    const expandSidebar = props.expandSidebar
    const [folds, setFolds] = useState<BoardFoldState>(readBoardFolds)
    const [archOpen, setArchOpen] = useState(false)
    const [archShowAll, setArchShowAll] = useState(false)
    const [searchOpen, setSearchOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [hoveredRoleId, setHoveredRoleId] = useState<string | null>(null)
    const [hoveredMatterId, setHoveredMatterId] = useState<string | null>(null)
    const [roleMenuId, setRoleMenuId] = useState<string | null>(null)
    const flight = useKeyedSingleFlight()
    const navReq = useVersionedAsync()
    const boardRef = useRef<HTMLDivElement | null>(null)
    const searchRef = useRef<HTMLInputElement | null>(null)
    const focusOnExpand = useRef(false)
    const focusSearchOnOpen = useRef(false)
    const focusButtonOnClose = useRef(false)
    const q = query.trim().toLowerCase()
    const searching = q !== ''
    const boardNotice = (testId: string, text: string): ReactElement => (
      <div className={styles.boardEmpty} role="alert" data-testid={testId}>
        <span>{text}</span>
        <button type="button" className={styles.boardClearBtn} onClick={() => { void store.refresh() }}>
          {tr('重试加载', 'Retry', lang)}
        </button>
      </div>
    )
    const toggleFold = (key: keyof BoardFoldState): void => {
      // Round-2 BUG-720: while a search auto-expands the lenses, the fold toggle is a no-op and
      // must not flip the persisted fold state (clearing the search restores the original folds).
      if (searching) return
      setFolds((prev) => {
        const next: BoardFoldState = { ...prev, [key]: !prev[key] }
        writeBoardFolds(next)
        return next
      })
    }
    const openSearch = (): void => {
      if (searchRef.current !== null) { searchRef.current.focus(); return }
      focusSearchOnOpen.current = true
      setSearchOpen(true)
    }
    const closeSearch = (): void => {
      setQuery('')
      setSearchOpen(false)
      focusButtonOnClose.current = true
    }

    useEffect(() => {
      if (!focusSearchOnOpen.current || !searchOpen) return
      focusSearchOnOpen.current = false
      searchRef.current?.focus()
    }, [searchOpen])

    useEffect(() => {
      if (!focusButtonOnClose.current || searchOpen) return
      focusButtonOnClose.current = false
      document.querySelector<HTMLElement>('[data-testid="dsha-board-search-btn"]')?.focus({ preventScroll: true })
    }, [searchOpen])

    useEffect(() => {
      if (wide && focusOnExpand.current) { focusOnExpand.current = false; openSearch() }
    }, [wide])

    useEffect(() => {
      if (typeof window === 'undefined') return undefined
      const closed = (): boolean => boardRef.current?.closest('[inert], [data-sidebar-collapsed]') != null
      const onSearch = (): void => {
        if (!wide) { focusOnExpand.current = true; expandSidebar?.(); return }
        if (!closed()) { openSearch(); return }
        focusOnExpand.current = true
        expandSidebar?.()
        setSearchOpen(true)
        const poll = (n: number): void => {
          if (!focusOnExpand.current) return
          if (!closed() && searchRef.current) { focusOnExpand.current = false; searchRef.current.focus(); return }
          if (n > 0) setTimeout(() => { poll(n - 1) }, 35)
        }
        setTimeout(() => { poll(12) }, 35)
      }
      window.addEventListener('dsha:board-search', onSearch)
      return () => { window.removeEventListener('dsha:board-search', onSearch) }
    }, [wide, expandSidebar])

    const { sessionsById, statusMap, archivedSet, sessionListPhase } = useNativeBoardContext(props)
    const scroller = (props.useSectionScroller ?? NOOP_USE_SECTION_SCROLLER)()
    const activePanelId = props.usePanelInfo ? props.usePanelInfo(s => s.activePanelId)
      : (ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null)
    const mainSid = Object.values(sessionsById).find(s => (s?.retainedBy?.mainView ?? 0) > 0)?.id ?? getMountedSid(ctx)
    const primary = findPrimarySeat(state)
    const primaryName = primary?.displayName ?? tr('私人主理人', 'Personal Assistant', lang)
    const { invalidate: invalidateNav } = navReq
    useEffect(() => { invalidateNav() }, [activePanelId, mainSid, invalidateNav])
    const isHomeActive = activePanelId === null && primary?.currentSessionId !== undefined && mainSid === primary.currentSessionId
    const mattersState = projectMattersState(state)
    const mattersList = mattersState.status === 'ready'
      ? mattersState.data
      : mattersState.status === 'error' ? mattersState.fallback : []
    const all = mattersList.map(m =>
      classifyMatterForBoard(m, state, statusMap.get(m.sessionId), sessionsById[m.sessionId], archivedSet.has(m.sessionId), lang))
    const participantsByMatter = new Map(
      all
        .filter(e => e.bucket !== 'archived' || searching)
        .map(e => [e.matter.matterId, buildMatterParticipants(state, e.matter, statusMap, sessionsById, archivedSet)] as const),
    )
    const entries = !searching ? all : all.filter((e) => {
      const pNames = (participantsByMatter.get(e.matter.matterId) ?? []).map(p => p.seat.displayName).join(' ')
      return `${e.matter.title} ${e.matter.summary ?? ''} ${e.subText} ${pNames}`.toLowerCase().includes(q)
    })
    const allTopics: readonly BoardTopicEntry[] = (state.primaryTopicSessionIds ?? [])
      .filter(sid => isPrimaryTopicSession(state, sid))
      .map(sid => ({
        sid,
        title: sessionsById[sid]?.displayTitle ?? sessionsById[sid]?.title ?? tr('分话题对话', 'Topic thread', lang),
        updatedAt: sessionsById[sid]?.updatedAt ?? 0,
      }))
    const filteredTopics = !searching ? allTopics : allTopics.filter(t => t.title.toLowerCase().includes(q))
    const topics = filteredTopics.filter(t => !archivedSet.has(t.sid))
    const archivedTopics = filteredTopics.filter(t => archivedSet.has(t.sid))
    const allRoles = buildRoleBoardEntries(state, statusMap, sessionsById, archivedSet, mainSid, activePanelId, lang)
    const roles = !searching ? allRoles : allRoles.filter((r) => {
      const mTitles = r.activeEngagements.map(e => e.matter.title).join(' ')
      return `${r.seat.displayName} ${r.seat.roleSummary} ${r.seat.badge} ${mTitles}`.toLowerCase().includes(q)
    })
    const by = (b: MatterBucket, src = entries) => src.filter(e => e.bucket === b)
    const waiting = by('waiting')
    const active = by('active')
    const done = by('done')
    const archivedMatters = by('archived')
    const combinedArchived: readonly CombinedArchivedEntry[] = [
      ...archivedMatters.map((entry): CombinedArchivedEntry => ({
        kind: 'matter',
        ts: Date.parse(entry.matter.updatedAt) || 0,
        entry,
      })),
      ...archivedTopics.map((topic): CombinedArchivedEntry => ({
        kind: 'topic',
        ts: topic.updatedAt,
        topic,
      })),
    ].sort((a, b) => b.ts - a.ts)
    const totalArchived = combinedArchived.length
    const visibleArchived = !searching && !archShowAll && totalArchived > ARCHIVE_PREVIEW_LIMIT
      ? combinedArchived.slice(0, ARCHIVE_PREVIEW_LIMIT)
      : combinedArchived
    const hiddenArchivedCount = totalArchived - visibleArchived.length
    const activeMatterCount = waiting.length + active.length + done.length
    const bucketCount = (waiting.length > 0 ? 1 : 0) + (active.length > 0 ? 1 : 0) + (done.length > 0 ? 1 : 0)
    const waitRolesCount = roles.filter(r => r.status === 'waiting').length
    const runRolesCount = roles.filter(r => r.status === 'running').length
    const mattersOpen = searching ? (activeMatterCount > 0) : folds.matters
    const topicsOpen = searching ? (topics.length > 0) : folds.topics
    const rolesOpen = searching ? (roles.length > 0) : folds.roles
    const noSearchMatch = searching && !activeMatterCount && !topics.length && !roles.length && !totalArchived
    const showHeader = activeMatterCount + totalArchived + topics.length + roles.length > 0 || searchOpen || searching

    const withArchiving = (key: string, work: () => Promise<unknown>): void => {
      void flight.run(`archive:${key}`, work)
    }

    const unarchiveAndOpen = (opts: {
      readonly lockKey: string
      readonly sid: string
      readonly matter?: MatterRecord
      readonly restoredMsg: string
      readonly missingMsg: string
    }): void => {
      // BUG-1123: the session list may still be arriving; opening now would retain an unknown id.
      if (sessionListPhase === 'pending') return
      if (Object.keys(sessionsById).length > 0 && sessionsById[opts.sid] == null) {
        toastWarn(opts.missingMsg)
        return
      }
      void flight.run(`reopen:${opts.lockKey}`, () =>
        navReq.run(
          async ({ isCurrent }) => {
            try {
              if (!isCurrent()) return
              if (opts.matter != null && opts.matter.status === 'archived') {
                // Host reopenMatter owns the native workspace unarchive for matters.
                await store.reopenMatter(opts.matter.matterId)
              } else if (archivedSet.has(opts.sid) && typeof ctx.uiWorkspace?.unarchiveSession === 'function') {
                // Topics have no matter route: their native unarchive stays client-owned.
                await ctx.uiWorkspace.unarchiveSession(opts.sid)
              }
              if (!isCurrent()) return
              openSessionAndClose(ctx, opts.sid)
              toastOk(opts.restoredMsg)
            } catch (e: unknown) {
              if (isCurrent()) toastWarn(fmtErr(e, lang))
            }
          },
        ),
      )
    }

    const openMatter = (entry: BoardMatterEntry): void => {
      if (sessionListPhase === 'pending') return
      if (isMatterUnread(entry.matter)) void store.markMatterSeen(entry.matter.matterId).catch(() => {})
      if (entry.bucket !== 'archived') {
        if (Object.keys(sessionsById).length > 0 && sessionsById[entry.matter.sessionId] == null) {
          toastWarn(tr('未找到该事项的原会话，可能已被清理。', 'Original thread for this matter was not found.', lang))
          return
        }
        navReq.invalidate()
        openSessionAndClose(ctx, entry.matter.sessionId)
        return
      }
      unarchiveAndOpen({
        lockKey: `m:${entry.matter.matterId}`,
        sid: entry.matter.sessionId,
        matter: entry.matter,
        restoredMsg: tr(`已恢复办理「${entry.matter.title}」`, `Reopened "${entry.matter.title}"`, lang),
        missingMsg: tr('未找到该事项的原会话，可能已被清理。', 'Original thread for this matter was not found.', lang),
      })
    }

    const openArchivedTopic = (t: BoardTopicEntry): void => {
      unarchiveAndOpen({
        lockKey: `t:${t.sid}`,
        sid: t.sid,
        restoredMsg: tr(`已恢复分话题「${t.title}」`, `Restored "${t.title}"`, lang),
        missingMsg: tr('未找到该分话题的原会话，可能已被清理。', 'Original thread for this topic was not found.', lang),
      })
    }

    const archiveDoneMatter = (e: BoardMatterEntry): void => {
      withArchiving(e.matter.matterId, () => archiveMatterWithToast(ctx, store, e.matter, lang, mainSid === e.matter.sessionId))
    }

    const archiveTopic = (t: BoardTopicEntry): void => {
      withArchiving(t.sid, () => archiveTopicWithToast(ctx, store, t, lang, mainSid === t.sid))
    }

    const archiveAllReady = (): void => {
      if (done.length === 0) return
      void flight.run('archive-batch', () => archiveReadyMattersBatch(ctx, store, done.map(e => e.matter), lang, mainSid))
    }

    const openRoleDirect = (seat: { readonly id: string; readonly currentSessionId?: string | undefined }): void => {
      navReq.invalidate()
      void flight.run(`role:${seat.id}`, () => openSeatDirectAndClose(ctx, store, seat, lang))
    }

    if (!wide) {
      // BUG-250: collapsed rail renders unfiltered matters since no search filter UI exists in narrow mode.
      const railWaiting = by('waiting', all)
      const railItems = [...railWaiting, ...by('active', all), ...by('done', all)]
      const overflow = railItems.length - 6
      const expandLbl = tr(`展开全部 ${railItems.length} 件事项`, `Expand all ${railItems.length} matters`, lang)
      return (
        <div className={styles.boardRail} data-dsha-board="1" data-testid="dsha-action-board-rail">
          <button
            type="button"
            className={cls(styles.railBtn, isHomeActive && styles.active)}
            data-dsha-rail-btn="1"
            data-testid="dsha-home-anchor"
            title={primaryName}
            aria-label={primaryName}
            onClick={() => { navReq.invalidate(); openPrimaryAssistant(ctx, store) }}
          >
            <HomeGlyph size={17} />
          </button>
          {/* BUG-431: keep the「expand all」affordance above the fold; the rail itself scrolls. */}
          {overflow > 0 ? (
            <button
              type="button"
              className={cls(styles.railBtn, styles.railOverflow)}
              data-dsha-rail-btn="1"
              data-testid="dsha-rail-overflow"
              title={expandLbl}
              aria-label={expandLbl}
              onClick={() => { props.expandSidebar?.() }}
            >
              {`+${overflow}`}
            </button>
          ) : null}
          {railWaiting.length > 0 ? (
            <button
              type="button"
              className={cls(styles.railBtn, styles.railWaitBadge)}
              data-dsha-rail-btn="1"
              data-testid="dsha-rail-waiting-count"
              title={tr(`${railWaiting.length} 件待拍板`, `${railWaiting.length} awaiting your call`, lang)}
              aria-label={tr(`${railWaiting.length} 件待拍板`, `${railWaiting.length} awaiting your call`, lang)}
              onClick={() => { props.expandSidebar?.() }}
            >
              {railWaiting.length > 9 ? '9+' : String(railWaiting.length)}
            </button>
          ) : null}
          {railItems.slice(0, 6).map(e => (
            <button
              key={e.matter.matterId}
              type="button"
              className={cls(styles.railBtn, activePanelId === null && mainSid === e.matter.sessionId && styles.active)}
              data-dsha-rail-btn="1"
              data-testid={`dsha-board-item-${e.matter.matterId}`}
              title={`${e.matter.title} · ${e.subText}`}
              aria-label={e.matter.title}
              onClick={() => { openMatter(e) }}
            >
              <NStateDot state={e.dot} size={9} />
            </button>
          ))}
        </div>
      )
    }

    const row = (e: BoardMatterEntry, dotState: BoardMatterEntry['dot']): ReactElement => {
      const participants = participantsByMatter.get(e.matter.matterId) ?? []
      const canDrag = e.bucket !== 'archived' && isSessionDraggable(e.matter.sessionId, mainSid, activePanelId, archivedSet, sessionsById)
      const isCrossMatch = hoveredRoleId != null && participants.some(p => p.seat.id === hoveredRoleId)
      const isSelected = activePanelId === null && !isHomeActive && mainSid === e.matter.sessionId
      if (e.bucket === 'archived') {
        return (
          <div key={e.matter.matterId} className={styles.rowWrap}>
            <button
              type="button"
              className={cls(styles.archItem, isSelected && styles.selected)}
              data-dsha-board-item="1"
              data-testid={`dsha-board-item-${e.matter.matterId}`}
              title={`${e.matter.title} · ${e.subText}`}
              onClick={() => { openMatter(e) }}
            >
              <span className={styles.archTitle}>{e.matter.title}</span>
              <span className={styles.archRestoreCue} aria-hidden={true}>{NIcon('Unarchive', 12)}</span>
            </button>
          </div>
        )
      }
      return (
        <div
          key={e.matter.matterId}
          className={styles.rowWrap}
          draggable={canDrag}
          onDragStart={canDrag ? startSessionDrag(e.matter.sessionId) : undefined}
          onMouseEnter={() => { setHoveredMatterId(e.matter.matterId) }}
          onMouseLeave={() => { setHoveredMatterId(prev => (prev === e.matter.matterId ? null : prev)) }}
        >
          <button
            type="button"
            className={cls(
              styles.boardItem,
              e.bucket === 'waiting' && styles.waiting,
              isSelected && styles.selected,
              !isSelected && isCrossMatch && styles.crossMatch,
            )}
            data-dsha-board-item="1"
            data-testid={`dsha-board-item-${e.matter.matterId}`}
            title={`${e.matter.title} · ${e.subText}`}
            onClick={() => { openMatter(e) }}
          >
            <span className={styles.boardDot}>
              <NStateDot state={dotState} size={dotState === 'ongoing' ? 9 : 7} />
            </span>
            <span className={styles.boardMeta}>
              <span className={styles.boardTitle}>{e.matter.title}</span>
              <span className={styles.boardSubRow}>
                <span className={styles.boardSub}>{e.subText}</span>
                {participants.length > 0 ? (
                  <span className={styles.matterRolePips} aria-hidden={true}>
                    {participants.slice(0, 3).map(p => (
                      <span
                        key={p.seat.id}
                        className={styles.roleMiniBadge}
                        style={{ '--dsha-seat-c': p.seat.color || 'var(--dsha-accent)', '--dsha-seat-ink': seatInk(p.seat.color) } as CSSProperties}
                        title={p.seat.displayName}
                      >
                        {seatBadge(p.seat.badge, p.seat.displayName)}
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </span>
          </button>
          {e.bucket === 'done' ? (
            <button
              type="button"
              className={styles.rowActBtn}
              data-testid={`dsha-board-archive-matter-${e.matter.matterId}`}
              disabled={flight.isPending(`archive:${e.matter.matterId}`)}
              aria-label={tr(`归档「${e.matter.title}」`, `Archive "${e.matter.title}"`, lang)}
              title={tr('办完归档', 'Archive', lang)}
              onClick={() => { archiveDoneMatter(e) }}
            >
              {NIcon('Archive', 12)}
            </button>
          ) : null}
        </div>
      )
    }

    const grp = (key: string, label: string, list: readonly BoardMatterEntry[], tone: 'warn' | 'run' | 'ok'): ReactElement | null =>
      !list.length ? null : (
        <div key={key} data-testid={`dsha-board-group-${key}`} className={styles.boardGroup}>
          <div className={styles.bentoSubBar} data-dsha-board-ghd="1">
            <span className={cls(styles.bentoSubPill, tone === 'warn' && styles.warn, tone === 'run' && styles.run)}>
              {bucketCount > 1 || tone !== 'ok' ? `${label} · ${list.length}` : label}
            </span>
            {key === 'done' && list.length >= 2 && !searching ? (
              <button
                type="button"
                className={styles.boardGhdAct}
                data-testid="dsha-board-archive-ready-all"
                disabled={flight.isPending('archive-batch')}
                title={tr('一键归档全部已交卷事项（可撤销）', 'Archive all ready matters (undoable)', lang)}
                onClick={archiveAllReady}
              >
                {tr('全部归档', 'Archive all', lang)}
              </button>
            ) : null}
          </div>
          {list.map(e => row(e, e.dot))}
        </div>
      )

    const hoveredParticipants = hoveredMatterId != null ? (participantsByMatter.get(hoveredMatterId) ?? []) : []
    const searchShortcutHint = getSearchShortcutHint()
    const searchBtnTitle = tr(
      `搜索事项、分话题与角色（${searchShortcutHint}）`,
      `Search matters, topics & roles (${searchShortcutHint})`,
      lang,
    )

    return (
      <div ref={boardRef} data-testid="dsha-action-board" data-dsha-board="1" className={styles.board}>
        <button
          type="button"
          className={cls(styles.homeAnchor, isHomeActive && styles.active)}
          data-testid="dsha-home-anchor"
          aria-current={isHomeActive ? 'page' : undefined}
          onClick={() => { navReq.invalidate(); openPrimaryAssistant(ctx, store) }}
        >
          <span className={styles.homeAvatar} aria-hidden={true}><HomeGlyph size={15} /></span>
          <span className={styles.homeMeta}>
            <span className={styles.homeTrow}>
              <span className={styles.homeTitle}>{primaryName}</span>
              {!isHomeActive ? <span className={styles.homeHint}>{tr('↩ 回主场', '↩ Home', lang)}</span> : null}
            </span>
            <span className={styles.homeSub}>{tr('随时吩咐，所有事从这里开始', 'Start anything right here', lang)}</span>
          </span>
        </button>
        {showHeader ? (
          searchOpen || searching ? (
            <div className={styles.bentoSearchBox}>
              {NIcon('Search', 12)}
              <input
                ref={searchRef}
                id="dsha-board-search"
                type="search"
                data-testid="dsha-board-search"
                className={styles.bentoSearchInput}
                aria-label={tr('搜索事项、分话题或角色', 'Search matters, topics, or roles', lang)}
                value={query}
                placeholder={tr('搜事项、话题或幕僚…', 'Filter all views…', lang)}
                onChange={(e) => { setQuery(e.target.value) }}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  closeSearch()
                }}
              />
              <button
                type="button"
                className={styles.bentoSearchClear}
                data-dsha-board-srch-btn="1"
                data-testid="dsha-board-search-btn"
                aria-label={tr('关闭搜索', 'Close search', lang)}
                title={tr('关闭搜索（Esc）', 'Close search (Esc)', lang)}
                aria-expanded={true}
                aria-controls="dsha-board-search"
                onClick={closeSearch}
              >
                {NIcon('Close', 11)}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={styles.bentoSearchBtn}
              data-dsha-board-srch-btn="1"
              data-testid="dsha-board-search-btn"
              title={searchBtnTitle}
              aria-expanded={false}
              onClick={openSearch}
            >
              {NIcon('Search', 12)}
              <span className={styles.bentoSearchPlaceholder}>{tr('搜事项、话题或幕僚…', 'Filter all views…', lang)}</span>
              <span className={styles.bentoSearchKbd} aria-hidden={true}>{searchShortcutHint}</span>
            </button>
          )
        ) : null}
        <div ref={scroller.bindScrollerRef} className={styles.boardScroll}>
          {(() => {
            const lifecycle = projectCabinetLifecycle(state)
            const hasErr = lifecycle.phase === 'boot_error' || (lifecycle.phase === 'ready' && lifecycle.error != null)
            return <>
              {hasErr ? boardNotice('dsha-board-error', tr('看板数据加载失败，当前可能不是最新。', 'Board data failed to load; this view may be stale.', lang)) : null}
              {mattersState.status === 'error' ? boardNotice('dsha-board-matters-error', tr('事项账本读取失败；已保存的事项暂时不显示。', 'Matters ledger could not be read; saved matters are hidden.', lang)) : null}
              {lifecycle.phase === 'idle' || lifecycle.phase === 'booting' ? (
                <div className={styles.boardEmpty} aria-live="polite" data-testid="dsha-board-loading">
                  {tr('正在加载看板…', 'Loading board…', lang)}
                </div>
              ) : null}
            </>
          })()}
          {noSearchMatch ? (
            <div className={styles.boardEmpty} data-testid="dsha-board-search-empty">
              <span>{tr('没有匹配的事项、分话题或角色', 'No matching matters, topics, or roles', lang)}</span>
              <button
                type="button"
                className={styles.boardClearBtn}
                data-testid="dsha-board-search-clear"
                onClick={closeSearch}
              >
                {tr('清空搜索', 'Clear search', lang)}
              </button>
            </div>
          ) : null}
          {showHeader && activeMatterCount > 0 ? (
            <section
              className={styles.bentoPod}
              data-dsha-board-sec="1"
              data-testid="dsha-board-section-matters"
            >
              <button
                type="button"
                className={cls(styles.bentoPodHd, !mattersOpen && styles.collapsed)}
                data-testid="dsha-board-toggle-matters"
                aria-expanded={mattersOpen}
                {...(mattersOpen ? { 'aria-controls': 'dsha-board-matters-body' } : {})}
                disabled={searching}
                title={searching ? tr('清空搜索后可折叠分组', 'Clear the search to collapse sections', lang) : undefined}
                onClick={() => { toggleFold('matters') }}
              >
                {podChevron(mattersOpen)}
                <span>{tr('手头的事', 'Matters', lang)}</span>
                {!mattersOpen ? renderCollapsedAlerts(waiting.length, active.length, lang) : null}
                <span className={styles.bentoCnt}>{String(activeMatterCount)}</span>
              </button>
              {mattersOpen ? (
                <div id="dsha-board-matters-body" className={styles.bentoPodBody}>
                  {grp('waiting', tr('等你拍板', 'Awaiting your call', lang), waiting, 'warn')}
                  {grp('active', tr('办理中', 'In progress', lang), active, 'run')}
                  {grp('done', tr('已交卷', 'Ready', lang), done, 'ok')}
                </div>
              ) : null}
            </section>
          ) : null}
          {topics.length > 0 ? (
            <section className={styles.bentoPod} data-testid="dsha-board-group-topics">
              <button
                type="button"
                className={cls(styles.bentoPodHd, !topicsOpen && styles.collapsed)}
                data-dsha-board-ghd="1"
                data-testid="dsha-board-toggle-topics"
                aria-expanded={topicsOpen}
                {...(topicsOpen ? { 'aria-controls': 'dsha-board-topics-body' } : {})}
                disabled={searching}
                title={searching ? tr('清空搜索后可折叠分组', 'Clear the search to collapse sections', lang) : undefined}
                onClick={() => { toggleFold('topics') }}
              >
                {podChevron(topicsOpen)}
                <span>{tr('分话题', 'Topics', lang)}</span>
                <span className={styles.bentoCnt}>{String(topics.length)}</span>
              </button>
              {topicsOpen ? (
                <div id="dsha-board-topics-body" className={styles.bentoPodBody}>
                  {topics.map((t) => {
                    const canDrag = isSessionDraggable(t.sid, mainSid, activePanelId, archivedSet, sessionsById)
                    return (
                      <div
                        key={t.sid}
                        className={styles.rowWrap}
                        draggable={canDrag}
                        onDragStart={canDrag ? startSessionDrag(t.sid) : undefined}
                      >
                        <button
                          type="button"
                          className={cls(styles.topicItem, activePanelId === null && !isHomeActive && mainSid === t.sid && styles.selected)}
                          data-dsha-board-item="1"
                          data-testid={`dsha-board-topic-${t.sid}`}
                          title={t.title}
                          onClick={() => { if (sessionListPhase === 'pending') return; navReq.invalidate(); openSessionAndClose(ctx, t.sid) }}
                        >
                          <span className={styles.topicGlyph}><ChatGlyph size={13} /></span>
                          <span className={styles.topicTitle}>{t.title}</span>
                        </button>
                        <button
                          type="button"
                          className={styles.rowActBtn}
                          data-testid={`dsha-board-archive-topic-${t.sid}`}
                          disabled={flight.isPending(`archive:${t.sid}`)}
                          aria-label={tr(`归档分话题「${t.title}」`, `Archive topic "${t.title}"`, lang)}
                          title={tr('归档分话题', 'Archive topic', lang)}
                          onClick={() => { archiveTopic(t) }}
                        >
                          {NIcon('Archive', 12)}
                        </button>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
          {roles.length > 0 ? (
            <section className={styles.bentoPod} data-testid="dsha-board-group-roles">
              <button
                type="button"
                className={cls(styles.bentoPodHd, !rolesOpen && styles.collapsed)}
                data-dsha-board-ghd="1"
                data-testid="dsha-board-toggle-roles"
                aria-expanded={rolesOpen}
                {...(rolesOpen ? { 'aria-controls': 'dsha-board-roles-body' } : {})}
                disabled={searching}
                title={searching ? tr('清空搜索后可折叠分组', 'Clear the search to collapse sections', lang) : undefined}
                onClick={() => { toggleFold('roles') }}
              >
                {podChevron(rolesOpen)}
                <span>{tr('幕僚角色', 'Roles', lang)}</span>
                {!rolesOpen ? renderCollapsedAlerts(waitRolesCount, runRolesCount, lang) : null}
                <span className={styles.bentoCnt}>{String(roles.length)}</span>
              </button>
              {rolesOpen ? (
                <div id="dsha-board-roles-body" className={styles.bentoPodBody}>
                  {roles.map((r) => {
                    const isRoleSelected = activePanelId === null
                      && !isHomeActive
                      && r.seat.currentSessionId != null
                      && mainSid === r.seat.currentSessionId
                    const isCrossMatch = hoveredParticipants.some(p => p.seat.id === r.seat.id)
                    const directSid = r.seat.currentSessionId
                    // BUG-1123: the board renders from cabinet.state before the client Session list is
                    // ready. Opening a seat then reaches `sessions.retain` with an id it has never seen
                    // and shows a false「原会话已归档或不存在」toast. A seat whose summary has not
                    // arrived while the list is still empty is not clickable yet.
                    const sessionSummaryReady = directSid == null || sessionsById[directSid] != null
                    return (
                      <div
                        key={r.seat.id}
                        className={cls(
                          styles.roleRowWrap,
                          isRoleSelected && styles.selected,
                          !isRoleSelected && isCrossMatch && styles.crossMatch,
                        )}
                        draggable={r.canDrag}
                        onDragStart={r.canDrag && directSid != null ? startSessionDrag(directSid) : undefined}
                        onMouseEnter={() => { setHoveredRoleId(r.seat.id) }}
                        onMouseLeave={() => { setHoveredRoleId(prev => (prev === r.seat.id ? null : prev)) }}
                      >
                        <button
                          type="button"
                          className={cls(styles.roleMainBtn, r.status === 'waiting' && styles.waiting, r.status === 'running' && styles.running)}
                          data-dsha-board-role="1"
                          data-testid={`dsha-board-role-${r.seat.id}`}
                          disabled={flight.isPending(`role:${r.seat.id}`) || sessionListPhase === 'pending' || !sessionSummaryReady}
                          title={sessionSummaryReady
                            ? `${r.seat.displayName} · ${r.subText}`
                            : sessionListPhase === 'pending'
                              ? tr('正在加载会话…', 'Loading session…')
                              : tr('该席位的当前会话不可用。', 'This seat’s current session is unavailable.')}
                          onClick={() => { openRoleDirect(r.seat) }}
                        >
                          <span
                            className={styles.roleBadge}
                            style={{ '--dsha-seat-c': r.seat.color || 'var(--dsha-accent)', '--dsha-seat-ink': seatInk(r.seat.color) } as CSSProperties}
                            aria-hidden={true}
                          >
                            {seatBadge(r.seat.badge, r.seat.displayName)}
                            {r.status === 'waiting' || r.status === 'running' ? (
                              <span
                                className={cls(styles.roleAvDot, r.status === 'waiting' ? styles.warn : styles.run)}
                                data-dsha-role-live-dot={r.status}
                              />
                            ) : null}
                          </span>
                          <span className={styles.boardMeta}>
                            <span className={styles.boardTitle}>{r.seat.displayName}</span>
                            <span className={styles.boardSub}>{r.subText}</span>
                          </span>
                        </button>
                        {r.activeEngagements.length > 0 ? (
                          <NMenu
                            open={roleMenuId === r.seat.id}
                            align="end"
                            side="bottom"
                            portal={true}
                            data-testid={`dsha-board-role-menu-${r.seat.id}`}
                            items={r.activeEngagements.map(eng => ({
                              id: eng.matter.matterId,
                              label: eng.matter.title,
                            }))}
                            onSelect={(matterId) => {
                              setRoleMenuId(null)
                              if (sessionListPhase === 'pending') return
                              const eng = r.activeEngagements.find(x => x.matter.matterId === matterId)
                              if (eng != null) {
                                navReq.invalidate()
                                openSessionAndClose(ctx, eng.matter.sessionId)
                              }
                            }}
                            onClose={() => { setRoleMenuId(null) }}
                            anchor={(
                              <button
                                type="button"
                                className={styles.roleCountBtn}
                                data-testid={`dsha-board-role-matters-${r.seat.id}`}
                                aria-label={tr(
                                  `${r.seat.displayName}参与的 ${r.activeEngagements.length} 件事项`,
                                  `${pluralEn(r.activeEngagements.length, 'matter', 'matters')} for ${r.seat.displayName}`,
                                  lang,
                                )}
                                aria-expanded={roleMenuId === r.seat.id}
                                title={tr(
                                  `查看参与的 ${r.activeEngagements.length} 件事项`,
                                  `Jump to ${pluralEn(r.activeEngagements.length, 'matter', 'matters')}`,
                                  lang,
                                )}
                                onClick={() => { setRoleMenuId(prev => (prev === r.seat.id ? null : r.seat.id)) }}
                              >
                                {String(r.activeEngagements.length)}
                                {NIcon('ChevronDown', 10)}
                              </button>
                            )}
                          />
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
          {totalArchived > 0 ? (
            <div className={styles.boardArch} data-testid="dsha-board-arch-vault">
              <button
                type="button"
                className={styles.boardArchBtn}
                data-testid="dsha-board-arch-toggle"
                aria-expanded={archOpen || searching}
                {...(archOpen || searching ? { 'aria-controls': 'dsha-board-arch-list' } : {})}
                disabled={searching}
                title={searching ? tr('清空搜索后可折叠已归档', 'Clear the search to collapse archived', lang) : undefined}
                onClick={() => { setArchOpen(o => !o) }}
              >
                {podChevron(archOpen || searching)}
                <span>{tr('已归档', 'Archived', lang)}</span>
                <span className={styles.archCnt}>{String(totalArchived)}</span>
              </button>
              {archOpen || searching ? (
                <div className={styles.boardArchList} id="dsha-board-arch-list" data-dsha-board-arch-list="1">
                  {visibleArchived.map(item => (item.kind === 'matter' ? row(item.entry, 'idle') : (
                    <div key={`t:${item.topic.sid}`} className={styles.rowWrap}>
                      <button
                        type="button"
                        className={styles.archItem}
                        data-testid={`dsha-board-arch-topic-${item.topic.sid}`}
                        title={`${item.topic.title} · ${tr('分话题 · 已归档', 'Topic · Archived', lang)}`}
                        onClick={() => { openArchivedTopic(item.topic) }}
                      >
                        <span className={styles.archTitle}>{item.topic.title}</span>
                        <span className={styles.archTypeTag}>{tr('话题', 'Topic', lang)}</span>
                        <span className={styles.archRestoreCue} aria-hidden={true}>{NIcon('Unarchive', 12)}</span>
                      </button>
                    </div>
                  )))}
                  {!searching && hiddenArchivedCount > 0 ? (
                    <button
                      type="button"
                      className={styles.archMoreBtn}
                      data-testid="dsha-board-arch-more"
                      onClick={() => { setArchShowAll(true) }}
                    >
                      {tr(`显示更早的 ${hiddenArchivedCount} 条…`, `Show ${hiddenArchivedCount} older…`, lang)}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    )
  }
}

export function createFooterUtilities(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props?: { wide?: boolean; sessionId?: string; usePanelInfo?: ActionBoardProps['usePanelInfo'] }) => ReactElement {
  return function CabinetFooterUtilities(props) {
    const lang = useProductLang()
    const state = useCabinetState(store)
    const wide = props?.wide !== false
    const mountedSid = useMountedSessionId(ctx)
    const [panelId, setPanelId] = useState<string | null>(() => ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null)

    useEffect(() => {
      const p = ctx.layout?.panelInfo
      setPanelId(p?.getSnapshot().activePanelId ?? null)
      return props?.usePanelInfo ? undefined : p?.subscribe(() => { setPanelId(p.getSnapshot().activePanelId ?? null) })
    }, [props?.usePanelInfo])

    const activePanelId = props?.usePanelInfo ? props.usePanelInfo(s => s.activePanelId) : panelId
    const primary = findPrimarySeat(state)
    const curSid = props?.sessionId ?? mountedSid
    const inSpecialist = activePanelId === null && curSid !== undefined && (() => {
      const s = findSeatBySession(state, curSid)
      return s !== undefined && s.id !== primary?.id
    })()
    const memCount = pendingOf(state.conflicts).length
      + pendingOf(state.memoryProposals).filter(isDecisionProposal).length
      + pendingOf(state.growthProposals).filter(isDecisionProposal).length
    const routinesCount = (state.routines ?? []).filter(r => r.enabled && r.lastStatus === 'error').length
    const teamCount = countAlertDispatches(state)
    const items = [
      {
        id: CABINET_MEMORY_PANEL_ID, short: tr('记忆', 'Memory', lang), aria: tr('记忆', 'Memory', lang),
        testId: 'dsha-footer-memory', badge: memCount, badgeId: 'dsha-nav-memory-badge',
        infoBadge: false, icon: MemGlyph, active: activePanelId === CABINET_MEMORY_PANEL_ID,
      },
      {
        id: CABINET_ROUTINES_PANEL_ID, short: tr('例行', 'Routines', lang), aria: tr('例行事务', 'Routines', lang),
        testId: 'dsha-footer-routines', badge: routinesCount, badgeId: 'dsha-nav-routines-badge',
        infoBadge: false, icon: RuleGlyph, active: activePanelId === CABINET_ROUTINES_PANEL_ID,
      },
      {
        id: CABINET_PANEL_ID, short: tr('幕僚', 'Team', lang), aria: tr('我的幕僚', 'My Team', lang),
        testId: 'dsha-footer-team', badge: teamCount, badgeId: 'dsha-nav-conflict-badge',
        infoBadge: false, icon: TeamGlyph, active: activePanelId === CABINET_PANEL_ID || inSpecialist,
      },
    ] as const
    return (
      <div
        className={cls(styles.footerUtils, !wide && styles.rail)}
        data-testid="dsha-footer-utils"
        data-dsha-footer-utils="1"
        {...(!wide ? { 'data-dsha-footer-rail': '1' } : {})}
      >
        {items.map((it) => {
          const IconComp = it.icon
          const countLabel = it.badge > 0
            ? (it.testId === 'dsha-footer-memory'
              ? tr(`，${it.badge} 项待处理`, `, ${it.badge} pending`, lang)
              : it.testId === 'dsha-footer-routines'
                // BUG-780: the badge counts enabled routines whose last run failed, not enabled routines.
                ? tr(`，${it.badge} 条例行上次失败`, `, ${it.badge} routine(s) failed`, lang)
                : tr(`，${it.badge} 项待确认`, `, ${it.badge} needs review`, lang))
            : ''
          return (
            <button
              key={it.id}
              type="button"
              data-testid={it.testId}
              data-dsha-footer-btn="1"
              className={cls(styles.footerBtn, it.active && styles.active)}
              aria-label={`${it.aria}${countLabel}`}
              title={`${it.aria}${countLabel}`}
              {...(it.active ? { 'aria-current': 'page' } : {})}
              onClick={() => ctx.layout?.selectPanel(it.id)}
            >
              {navBadgeIcon(<IconComp size={wide ? 15 : 17} />, it.badge, it.badgeId, { info: it.infoBadge, rail: !wide })}
              {wide ? <span className={styles.footerLbl}>{it.short}</span> : null}
            </button>
          )
        })}
      </div>
    )
  }
}

export function registerActionBoard(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: action board & footer utilities', slots => [
    slots.inject('sidebar.workspaces', () => slots.register({ name: 'sidebar.workspaces', priority: -10 }, createActionBoard(ctx, store))),
    slots.inject('sidebar.footer.action', () => slots.register({ name: 'sidebar.footer.action', id: 'dsh-smart-assistant.footer-utils', order: 10 }, createFooterUtilities(ctx, store))),
  ])
}
