/**
 * DSH-Native thin left-sidebar Action Board (`sidebar.workspaces` priority -10) and bottom utility bar
 * (`sidebar.footer.action`), consuming native `useSessions`/`useSessionStatus`/`useWorkspaces`/`usePanelInfo`,
 * `uiWorkspace`, and `@deepseek-ai/dsh-client-ui-primitives`. Zero child-slot re-declarations so HMR/unmount
 * falls back cleanly to native `WorkspaceBrowser`.
 * @module dsh-smart-assistant/client/board/action-board
 */
import type { MatterRecord } from 'cabinet-core/types'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { CabinetClientStore, CabinetStateSnapshot } from '../contract/api'
import { countAlertDispatches, findPrimarySeat, findSeatBySession, isDispatchRunning, isMatterUnread, pendingOf, useCabinetState } from '../contract/api'
import { injectSlots, matterDeliverableDirs, matterView, navBadgeIcon, openSessionAndClose } from '../contract/cards'
import { openPrimaryAssistant } from '../contract/navigation'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, pluralEn, tr, useProductLang } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID, CABINET_PANEL_ID, CABINET_ROUTINES_PANEL_ID } from '../contract/ids'
import { NIcon, NStateDot, cls, toastOk, toastWarn } from '../contract/primitives'
import { mountedSid as getMountedSid, useMountedSessionId } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './board.module.css'

interface NativeSessionSummary {
  id: string
  title?: string
  displayTitle?: string
  running?: boolean
  retainedBy?: { mainView?: number }
}
interface NativeSessionStatus { running?: boolean; pendingInteraction?: unknown; completionUnread?: boolean }
interface NativeSessionList { byId?: Readonly<Record<string, NativeSessionSummary | undefined>> }
interface NativeWorkspacesSnapshot { archivedSessionIds?: readonly string[] }

export interface ActionBoardProps {
  wide?: boolean
  expandSidebar?: () => void
  useSessions?: <T>(sel: (s: NativeSessionList) => T) => T
  useSessionStatus?: <T>(sel: (s: ReadonlyMap<string, NativeSessionStatus>) => T) => T
  useWorkspaces?: <T>(sel: (s: NativeWorkspacesSnapshot) => T) => T
  usePanelInfo?: <T>(sel: (s: { activePanelId: string | null }) => T) => T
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
  nativeStatus: NativeSessionStatus | undefined,
  nativeSummary: NativeSessionSummary | undefined,
  nativeArchived: boolean,
  lang: 'zh' | 'en',
): BoardMatterEntry {
  if (matter.status === 'archived' || nativeArchived) return { matter, bucket: 'archived', dot: 'idle', subText: tr('已归档', 'Archived', lang) }
  const mv = matterView(matter, lang)
  const dsp = (state.activeDispatches ?? [])
    .find(d => (d.matterId === matter.matterId || d.fromSessionId === matter.sessionId) && isDispatchRunning(d))
  if (nativeStatus?.completionUnread === true) {
    return { matter, bucket: 'waiting', dot: 'warning', subText: tr('已完成，待你查看', 'Completed; review it', lang) }
  }
  if (nativeStatus?.pendingInteraction != null || mv.awaiting) {
    return {
      matter,
      bucket: 'waiting',
      dot: 'warning',
      subText: mv.pendingCount > 0
        ? tr(`${mv.pendingCount} 项待定`, `${mv.pendingCount} to decide`, lang)
        : matter.status === 'waiting_approval' ? tr('待你确认', 'Needs review', lang) : tr('等你拍板', 'Awaiting you', lang),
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

export function createActionBoard(ctx: ClientContext, store: CabinetClientStore): (props?: ActionBoardProps) => ReactElement {
  return function CabinetActionBoard(props: ActionBoardProps = {}) {
    const lang = useProductLang()
    const state = useCabinetState(store)
    const wide = props.wide !== false
    const expandSidebar = props.expandSidebar
    const [archOpen, setArchOpen] = useState(false)
    const [searchOpen, setSearchOpen] = useState(false)
    const [query, setQuery] = useState('')
    const boardRef = useRef<HTMLDivElement | null>(null)
    const searchRef = useRef<HTMLInputElement | null>(null)
    const focusOnExpand = useRef(false)
    const navSeqRef = useRef(0)
    const reopeningRef = useRef(new Set<string>())
    const openSearch = (): void => { setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 0) }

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

    const sessionsById = props.useSessions ? (props.useSessions(s => s.byId) ?? {}) : {}
    const statusMap = props.useSessionStatus ? props.useSessionStatus(s => s) : undefined
    const archivedIds = props.useWorkspaces ? (props.useWorkspaces(s => s.archivedSessionIds) ?? []) : []
    const activePanelId = props.usePanelInfo ? props.usePanelInfo(s => s.activePanelId)
      : (ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null)
    const mainSid = Object.values(sessionsById).find(s => (s?.retainedBy?.mainView ?? 0) > 0)?.id ?? getMountedSid(ctx)
    const primary = findPrimarySeat(state)
    const primaryName = primary?.displayName ?? tr('私人主理人', 'Personal Assistant', lang)
    useEffect(() => { navSeqRef.current += 1 }, [activePanelId, mainSid])
    const isHomeActive = activePanelId === null && primary?.currentSessionId !== undefined && mainSid === primary.currentSessionId
    const archivedSet = new Set(archivedIds)
    const q = query.trim().toLowerCase()
    const all = (state.matters ?? []).map(m =>
      classifyMatterForBoard(m, state, statusMap?.get(m.sessionId), sessionsById[m.sessionId], archivedSet.has(m.sessionId), lang))
    const entries = q === '' ? all : all.filter(e => `${e.matter.title} ${e.matter.summary ?? ''} ${e.subText}`.toLowerCase().includes(q))
    const topics = (state.primaryTopicSessionIds ?? [])
      .filter(sid => !archivedSet.has(sid))
      .map(sid => ({ sid, title: sessionsById[sid]?.displayTitle ?? sessionsById[sid]?.title ?? tr('分话题对话', 'Topic thread', lang) }))
      .filter(t => q === '' || t.title.toLowerCase().includes(q))
    const by = (b: MatterBucket, src = entries) => src.filter(e => e.bucket === b)
    const waiting = by('waiting')
    const active = by('active')
    const done = by('done')
    const archived = by('archived')
    const noSearchMatch = q !== '' && !entries.length && !topics.length

    const openMatter = (entry: BoardMatterEntry): void => {
      if (Object.keys(sessionsById).length > 0 && sessionsById[entry.matter.sessionId] == null) {
        toastWarn(tr('未找到该事项的原会话，可能已被清理。', 'Original thread for this matter was not found.', lang))
        return
      }
      if (isMatterUnread(entry.matter)) void store.markMatterSeen(entry.matter.matterId).catch(() => {})
      const navSeq = ++navSeqRef.current
      if (entry.bucket !== 'archived') { openSessionAndClose(ctx, entry.matter.sessionId); return }
      if (reopeningRef.current.has(entry.matter.matterId)) return
      reopeningRef.current.add(entry.matter.matterId)
      void (async () => {
        try {
          if (archivedSet.has(entry.matter.sessionId) && typeof ctx.uiWorkspace?.unarchiveSession === 'function') {
            await ctx.uiWorkspace.unarchiveSession(entry.matter.sessionId)
          }
          if (entry.matter.status === 'archived') await store.reopenMatter(entry.matter.matterId)
          if (navSeqRef.current === navSeq) openSessionAndClose(ctx, entry.matter.sessionId)
          toastOk(tr(`已恢复办理「${entry.matter.title}」`, `Reopened "${entry.matter.title}"`, lang))
        } catch (e: unknown) {
          toastWarn(fmtErr(e, lang))
        } finally {
          reopeningRef.current.delete(entry.matter.matterId)
        }
      })()
    }

    if (!wide) {
      // BUG-250: collapsed rail renders unfiltered matters since no search filter UI exists in narrow mode.
      const railItems = [...by('waiting', all), ...by('active', all), ...by('done', all)]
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
            onClick={() => { navSeqRef.current += 1; openPrimaryAssistant(ctx, store) }}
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

    const row = (e: BoardMatterEntry, dotState: BoardMatterEntry['dot']): ReactElement => (
      <button
        key={e.matter.matterId}
        type="button"
        className={cls(
          styles.boardItem,
          e.bucket === 'waiting' && styles.waiting,
          e.bucket === 'archived' && styles.archived,
          activePanelId === null && !isHomeActive && mainSid === e.matter.sessionId && styles.selected,
        )}
        data-dsha-board-item="1"
        data-testid={`dsha-board-item-${e.matter.matterId}`}
        title={`${e.matter.title} · ${e.subText}`}
        onClick={() => { openMatter(e) }}
      >
        <span className={styles.boardDot}>
          <NStateDot state={dotState} size={dotState === 'ongoing' ? 10 : 7} />
        </span>
        <span className={styles.boardMeta}>
          <span className={styles.boardTitle}>{e.matter.title}</span>
          <span className={styles.boardSub}>{e.subText}</span>
        </span>
      </button>
    )

    const grp = (key: string, label: string, list: readonly BoardMatterEntry[], tone: 'warn' | 'run' | 'ok'): ReactElement | null =>
      !list.length ? null : (
        <div key={key} data-testid={`dsha-board-group-${key}`} className={styles.boardGroup}>
          <div className={cls(styles.boardGhd, tone === 'warn' && styles.warn)} data-dsha-board-ghd="1">
            <NStateDot state={tone === 'warn' ? 'warning' : tone === 'run' ? 'ongoing' : 'done'} size={tone === 'run' ? 10 : 7} />
            <span>{label}</span>
            <span className={styles.boardCnt}>{String(list.length)}</span>
          </div>
          {list.map(e => row(e, e.dot))}
        </div>
      )

    return (
      <div ref={boardRef} data-testid="dsha-action-board" data-dsha-board="1" className={styles.board}>
        <button
          type="button"
          className={cls(styles.homeAnchor, isHomeActive && styles.active)}
          data-testid="dsha-home-anchor"
          aria-current={isHomeActive ? 'page' : undefined}
          onClick={() => { navSeqRef.current += 1; openPrimaryAssistant(ctx, store) }}
        >
          <span className={styles.homeAvatar} aria-hidden={true}><HomeGlyph size={16} /></span>
          <span className={styles.homeMeta}>
            <span className={styles.homeTrow}>
              <span className={styles.homeTitle}>{primaryName}</span>
              {!isHomeActive ? <span className={styles.homeHint}>{tr('↩ 回主场', '↩ Home', lang)}</span> : null}
            </span>
            <span className={styles.homeSub}>{tr('随时吩咐，所有事从这里开始', 'Start anything right here', lang)}</span>
          </span>
        </button>
        <div className={styles.boardScroll}>
          {state.error != null ? (
            <div className={styles.boardEmpty} role="alert" data-testid="dsha-board-error">
              <span>{tr('看板数据加载失败，当前可能不是最新。', 'Board data failed to load; this view may be stale.', lang)}</span>
              <button type="button" className={styles.boardClearBtn} onClick={() => { void store.refresh() }}>{tr('重试加载', 'Retry', lang)}</button>
            </div>
          ) : null}
          {!state.ready && state.error == null ? (
            <div className={styles.boardEmpty} aria-live="polite" data-testid="dsha-board-loading">{tr('正在加载看板…', 'Loading board…', lang)}</div>
          ) : null}
          {(waiting.length + active.length + done.length + archived.length + topics.length > 0 || searchOpen || q !== '') ? (
            <div className={cls(styles.boardSec, sharedStyles.cabRow, sharedStyles.between)} data-dsha-board-sec="1">
              <span>{tr('手头的事', 'Matters', lang)}</span>
              <button
                type="button"
                className={styles.boardSrchBtn}
                data-dsha-board-srch-btn="1"
                data-testid="dsha-board-search-btn"
                title={tr(`搜索事项与话题 (Alt+${typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'}K)`, 'Search matters & topics', lang)}
                aria-expanded={searchOpen || q !== ''}
                aria-controls="dsha-board-search"
                onClick={() => {
                  if (searchOpen || q !== '') {
                    setQuery(''); setSearchOpen(false)
                    setTimeout(() => { const btn = document.querySelector('[data-testid="dsha-board-search-btn"]'); if (btn instanceof HTMLElement) btn.focus({ preventScroll: true }) }, 0)
                  } else openSearch()
                }}
              >
                {NIcon('Search', 12)}
              </button>
            </div>
          ) : null}
          {searchOpen || q !== '' ? (
            <div className={styles.boardSearchRow}>
              <input
                ref={searchRef}
                id="dsha-board-search"
                type="search"
                data-testid="dsha-board-search"
                className={sharedStyles.cabIn}
                aria-label={tr('搜索事项与话题', 'Search matters and topics', lang)}
                value={query}
                placeholder={tr('搜索事项或分话题…', 'Filter matters or topics…', lang)}
                onChange={(e) => { setQuery(e.target.value) }}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  setQuery(''); setSearchOpen(false)
                  setTimeout(() => { const btn = document.querySelector('[data-testid="dsha-board-search-btn"]'); if (btn instanceof HTMLElement) btn.focus({ preventScroll: true }) }, 0)
                }}
              />
            </div>
          ) : null}
          {noSearchMatch ? (
            <div className={styles.boardEmpty} data-testid="dsha-board-search-empty">
              <span>{tr('没有匹配的事项或分话题', 'No matching matters or topics', lang)}</span>
              <button
                type="button"
                className={styles.boardClearBtn}
                data-testid="dsha-board-search-clear"
                onClick={() => {
                  setQuery(''); setSearchOpen(false)
                  setTimeout(() => { const btn = document.querySelector('[data-testid="dsha-board-search-btn"]'); if (btn instanceof HTMLElement) btn.focus({ preventScroll: true }) }, 0)
                }}
              >
                {tr('清空搜索', 'Clear search', lang)}
              </button>
            </div>
          ) : null}
          {grp('waiting', tr('等你拍板', 'Awaiting your call', lang), waiting, 'warn')}
          {grp('active', tr('办理中', 'In progress', lang), active, 'run')}
          {grp('done', tr('已交卷', 'Ready', lang), done, 'ok')}
          {topics.length > 0 ? (
            <div className={styles.boardGroup} data-testid="dsha-board-group-topics">
              <div className={styles.boardGhd} data-dsha-board-ghd="1">
                <span className={sharedStyles.topicDot}>{tr('话', 'T', lang)}</span>
                <span>{tr('分话题', 'Topics', lang)}</span>
                <span className={styles.boardCnt}>{String(topics.length)}</span>
              </div>
              {topics.map(t => (
                <button
                  key={t.sid}
                  type="button"
                  className={cls(styles.boardItem, activePanelId === null && !isHomeActive && mainSid === t.sid && styles.selected)}
                  data-dsha-board-item="1"
                  data-testid={`dsha-board-topic-${t.sid}`}
                  title={t.title}
                  onClick={() => { navSeqRef.current += 1; openSessionAndClose(ctx, t.sid) }}
                >
                  <span className={styles.boardDot}><span className={sharedStyles.topicDot}>{tr('话', 'T', lang)}</span></span>
                  <span className={styles.boardMeta}><span className={styles.boardTitle}>{t.title}</span></span>
                </button>
              ))}
            </div>
          ) : null}
          {archived.length > 0 ? (
            <div className={styles.boardArch}>
              <button
                type="button"
                className={styles.boardArchBtn}
                data-testid="dsha-board-arch-toggle"
                aria-expanded={archOpen || q !== ''}
                aria-controls="dsha-board-arch-list"
                disabled={q !== ''}
                title={q !== '' ? tr('清空搜索后可折叠已归档', 'Clear the search to collapse archived', lang) : undefined}
                onClick={() => { setArchOpen(o => !o) }}
              >
                {NIcon(archOpen || q !== '' ? 'ChevronDown' : 'ChevronRight', 12)}
                <span>{tr(`已归档（${archived.length}）`, `Archived (${archived.length})`, lang)}</span>
              </button>
              {archOpen || q !== '' ? (
                <div className={styles.boardArchList} id="dsha-board-arch-list" data-dsha-board-arch-list="1">
                  {archived.map(e => row(e, 'idle'))}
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
    const memCount = pendingOf(state.conflicts).length + pendingOf(state.memoryProposals).length + pendingOf(state.growthProposals).length
    const routinesCount = (state.routines ?? []).filter(r => r.enabled && r.lastStatus === 'error').length
    const teamCount = countAlertDispatches(state)
    const items = [
      {
        id: CABINET_MEMORY_PANEL_ID, short: tr('记忆', 'Memory', lang), aria: tr('记忆与成果', 'Memory & Vault', lang),
        testId: 'dsha-footer-memory', badge: memCount, badgeId: 'dsha-nav-memory-badge',
        infoBadge: false, icon: MemGlyph, active: activePanelId === CABINET_MEMORY_PANEL_ID,
      },
      {
        id: CABINET_ROUTINES_PANEL_ID, short: tr('规矩', 'Rules', lang), aria: tr('流程规则', 'Flow rules', lang),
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
                ? tr(`，${it.badge} 条已启用`, `, ${it.badge} enabled`, lang)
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
              title={it.aria}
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
    slots.inject('sidebar.workspaces', () => slots.register({ name: 'sidebar.workspaces', priority: -10 }, createActionBoard(ctx, store) as never)),
    slots.inject('sidebar.footer.action', () => slots.register({ name: 'sidebar.footer.action', id: 'dsh-smart-assistant.footer-utils', order: 10 }, createFooterUtilities(ctx, store) as never)),
  ])
}
