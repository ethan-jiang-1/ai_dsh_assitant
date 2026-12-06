/**
 * DSH-Native thin left-sidebar Action Board (`sidebar.workspaces` priority -10) and bottom utility bar
 * (`sidebar.footer.action`), consuming native `useSessions`/`useSessionStatus`/`useWorkspaces`/`usePanelInfo`,
 * `uiWorkspace`, and `@deepseek-ai/dsh-client-ui-primitives`. Zero child-slot re-declarations so HMR/unmount
 * falls back cleanly to native `WorkspaceBrowser`.
 * @module dsh-smart-assistant/client/action-board
 */
import type { MatterRecord } from 'cabinet-core'
import type { CabinetClientStore, CabinetStateSnapshot } from './api'
import { countAlertDispatches, findPrimarySeat, findSeatBySession, isDispatchRunning, isMatterUnread, useCabinetState } from './api'
import { openPrimaryAssistant } from './brand-and-home'
import { CABINET_PANEL_ID } from './cabinet-panel'
import { injectSlots, matterDeliverableDirs, matterView, navBadgeIcon, openSessionAndClose, svgBox } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NIcon, NStateDot, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'
import { CABINET_ROUTINES_PANEL_ID } from './routines-panel'

interface NativeSessionSummary {
  id: string; title?: string; displayTitle?: string; running?: boolean; retainedBy?: { mainView?: number }
}
interface NativeSessionList { byId?: Readonly<Record<string, NativeSessionSummary | undefined>> }
interface NativeSessionStatus { running?: boolean; pendingInteraction?: unknown; completed?: boolean }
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
  matter: MatterRecord; bucket: MatterBucket; subText: string; dot: 'warning' | 'ongoing' | 'done' | 'idle'
}

export function classifyMatterForBoard(matter: MatterRecord, state: CabinetStateSnapshot, nativeStatus: NativeSessionStatus | undefined, nativeSummary: NativeSessionSummary | undefined,
  nativeArchived: boolean, lang: 'zh' | 'en'): BoardMatterEntry {
  if (matter.status === 'archived' || nativeArchived) return { matter, bucket: 'archived', dot: 'idle', subText: tr('已归档', 'Archived', lang) }
  const mv = matterView(matter, lang), dsp = (state.activeDispatches ?? []).find(d => (d.matterId === matter.matterId || d.fromSessionId === matter.sessionId) && isDispatchRunning(d))
  if (nativeStatus?.pendingInteraction != null || mv.awaiting) {
    return { matter, bucket: 'waiting', dot: 'warning', subText: mv.pendingCount > 0
      ? tr(`${String(mv.pendingCount)} 项待定`, `${String(mv.pendingCount)} to decide`, lang) : matter.status === 'waiting_approval' ? tr('待你确认', 'Needs review', lang) : tr('等你拍板', 'Awaiting you', lang) }
  }
  const unread = isMatterUnread(matter)
  if (nativeStatus?.running || nativeSummary?.running || dsp || matter.status === 'active') {
    const stage = dsp ? ((dsp.steps ?? []).filter(s => s.status === 'running').at(-1)?.label ?? dsp.toDisplayName) : undefined
    return { matter, bucket: 'active', dot: 'ongoing', subText: stage ? tr(`${stage}进行中…`, `${stage}…`, lang) : unread ? tr('有新进展', 'New update', lang) : tr('办理中', 'In progress', lang) }
  }
  const n = matterDeliverableDirs(state, matter).length
  const subText = n > 0 ? tr(`${String(n)} 份成果 · 可归档`, `${String(n)} deliverable(s) · ready`, lang)
    : matter.status === 'turned' ? (unread ? tr('有新回复 · 可归档', 'New reply · ready', lang) : tr('已回复 · 可归档', 'Replied · ready', lang))
      : tr('已交卷 · 可归档', 'Ready to archive', lang)
  return { matter, bucket: 'done', dot: 'done', subText }
}

const navSvg = (size: number, ...children: Array<ReturnType<typeof ce>>) => svgBox(size, '0 0 20 20', {}, ...children)
const HomeGlyph = ({ size = 16 }: { size?: number }) =>
  navSvg(size, ce('path', { d: 'M3.5 9.2L10 3.8l6.5 5.4V16a1.5 1.5 0 0 1-1.5 1.5h-3.3v-4.2a1.7 1.7 0 0 0-3.4 0v4.2H5A1.5 1.5 0 0 1 3.5 16V9.2Z', stroke: 'currentColor', strokeWidth: 1.55,
    strokeLinejoin: 'round' }))
const MemGlyph = ({ size = 15 }: { size?: number }) =>
  navSvg(size, ce('path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h8A1.5 1.5 0 0 1 16 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-8A2.5 2.5 0 0 1 4 14.5v-9Z', stroke: 'currentColor', strokeWidth: 1.45 }),
    ce('path', { d: 'M7.5 7h5M7.5 10h5M7.5 13h3', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }))
const RuleGlyph = ({ size = 15 }: { size?: number }) =>
  navSvg(size, ce('circle', { cx: 10, cy: 10, r: 6.8, stroke: 'currentColor', strokeWidth: 1.45 }),
    ce('path', { d: 'M10 6.2V10l2.6 1.6', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round' }))
const TeamGlyph = ({ size = 15 }: { size?: number }) =>
  navSvg(size, ce('circle', { cx: 7.5, cy: 7.5, r: 2.6, stroke: 'currentColor', strokeWidth: 1.45 }),
    ce('path', { d: 'M3 15.5c.5-2.2 2.2-3.5 4.5-3.5s4 1.3 4.5 3.5', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round' }),
      ce('circle', { cx: 13.8, cy: 8.2, r: 1.9, stroke: 'currentColor', strokeWidth: 1.4 }),
        ce('path', { d: 'M13.5 12.2c1.7.2 3 1.2 3.5 3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))

export function createActionBoard(ctx: ClientContext, store: CabinetClientStore): (props?: ActionBoardProps) => ReturnType<typeof ce> {
  return function CabinetActionBoard(props) {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store), wide = props?.wide !== false
    const [archOpen, setArchOpen] = useState(false), [searchOpen, setSearchOpen] = useState(false), [query, setQuery] = useState('')
    const boardRef = useRef<HTMLDivElement | null>(null), searchRef = useRef<HTMLInputElement | null>(null), focusOnExpand = useRef(false), navSeqRef = useRef(0), reopeningRef = useRef(new Set<string>())
    const openSearch = (): void => { setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 0) }
    useEffect(() => { if (wide && focusOnExpand.current) { focusOnExpand.current = false; openSearch() } }, [wide])
    useEffect(() => {
      if (typeof window === 'undefined') return undefined
      const closed = (): boolean => boardRef.current?.closest('[inert], [data-sidebar-collapsed]') != null
      const onSearch = (): void => {
        if (!wide) { focusOnExpand.current = true; props?.expandSidebar?.(); return }
        if (!closed()) { openSearch(); return }
        focusOnExpand.current = true; props?.expandSidebar?.(); setSearchOpen(true)
        const poll = (n: number): void => {
          if (!focusOnExpand.current) return
          if (!closed() && searchRef.current) { focusOnExpand.current = false; searchRef.current.focus(); return }
          if (n > 0) setTimeout(() => poll(n - 1), 35)
        }
        setTimeout(() => poll(12), 35)
      }
      window.addEventListener('dsha:board-search', onSearch); return () => { window.removeEventListener('dsha:board-search', onSearch) }
    }, [wide, props?.expandSidebar])
    const sessionsById = props?.useSessions ? (props.useSessions(s => s?.byId) ?? {}) : {}, statusMap = props?.useSessionStatus ? props.useSessionStatus(s => s) : undefined,
      archivedIds = props?.useWorkspaces ? (props.useWorkspaces(s => s?.archivedSessionIds) ?? []) : [], activePanelId = props?.usePanelInfo ? props.usePanelInfo(s => s?.activePanelId ?? null)
        : (ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null)
    const mainSid = Object.values(sessionsById).find(s => (s?.retainedBy?.mainView ?? 0) > 0)?.id ?? ctx.sidebarRight?.mounted?.getSnapshot(), primary = findPrimarySeat(state),
      primaryName = primary?.displayName ?? tr('私人主理人', 'Personal Assistant', lang)
    useEffect(() => { navSeqRef.current += 1 }, [activePanelId, mainSid])
    const isHomeActive = activePanelId === null && primary?.currentSessionId !== undefined && mainSid === primary.currentSessionId, archivedSet = new Set(archivedIds), q = query.trim().toLowerCase()
    const all = (state.matters ?? []).map(m => classifyMatterForBoard(m, state, statusMap?.get(m.sessionId), sessionsById[m.sessionId], archivedSet.has(m.sessionId), lang))
    const entries = q === ''
      ? all
      : all.filter(e => `${e.matter.title} ${e.matter.summary ?? ''} ${e.subText}`.toLowerCase().includes(q))
    const topics = (state.primaryTopicSessionIds ?? [])
      .filter(sid => !archivedSet.has(sid))
      .map(sid => ({ sid, title: sessionsById[sid]?.displayTitle ?? sessionsById[sid]?.title ?? tr('分话题对话', 'Topic thread', lang) }))
      .filter(t => q === '' || t.title.toLowerCase().includes(q))
    const by = (b: MatterBucket, src = entries) => src.filter(e => e.bucket === b)
    const waiting = by('waiting'), active = by('active'), done = by('done'), archived = by('archived')

    const openMatter = (entry: BoardMatterEntry): void => {
      if (isMatterUnread(entry.matter)) void store.markMatterSeen(entry.matter.matterId).catch(() => {})
      if (Object.keys(sessionsById).length > 0
        && sessionsById[entry.matter.sessionId] === undefined) { showCabinetToast(tr('未找到该事项的原会话，可能已被清理。', 'Original thread for this matter was not found.', lang), { tone: 'warning' });
        return }
      const navSeq = ++navSeqRef.current
      if (entry.bucket !== 'archived') { openSessionAndClose(ctx, entry.matter.sessionId); return }
      if (reopeningRef.current.has(entry.matter.matterId)) return
      reopeningRef.current.add(entry.matter.matterId)
      void (async () => {
        try {
          if (archivedSet.has(entry.matter.sessionId) && typeof ctx.uiWorkspace?.unarchiveSession === 'function') await ctx.uiWorkspace.unarchiveSession(entry.matter.sessionId)
          if (entry.matter.status === 'archived') await store.reopenMatter(entry.matter.matterId)
          if (navSeqRef.current === navSeq) openSessionAndClose(ctx, entry.matter.sessionId)
          showCabinetToast(tr(`已恢复办理「${entry.matter.title}」`, `Reopened "${entry.matter.title}"`, lang), { tone: 'success' })
        } catch (e: unknown) { showCabinetToast(fmtErr(e, lang), { tone: 'warning' }) } finally { reopeningRef.current.delete(entry.matter.matterId) }
      })()
    }

    if (!wide) {
      // BUG-250: collapsed rail renders unfiltered matters since no search filter UI exists in narrow mode.
      const railItems = [...by('waiting', all), ...by('active', all), ...by('done', all)], overflow = railItems.length - 6,
        expandLbl = tr(`展开全部 ${String(railItems.length)} 件事项`, `Expand all ${String(railItems.length)} matters`, lang)
      return ce('div', { className: 'dsha-board-rail', 'data-testid': 'dsha-action-board-rail' },
        ce('button', { type: 'button', className: `dsha-rail-btn${isHomeActive ? ' active'
          : ''}`, 'data-testid': 'dsha-home-anchor', title: primaryName, 'aria-label': primaryName, onClick: () => { navSeqRef.current += 1; openPrimaryAssistant(ctx, store) } }, ce(HomeGlyph, { size: 17 })),
        // BUG-431: keep the「expand all」affordance above the fold; the rail itself scrolls.
        overflow > 0 ? ce('button',
          { type: 'button', className: 'dsha-rail-btn dsha-rail-overflow', 'data-testid': 'dsha-rail-overflow', title: expandLbl, 'aria-label': expandLbl,
            onClick: () => { props?.expandSidebar?.() } }, `+${String(overflow)}`) : null,
        ...railItems.slice(0, 6).map(e =>
          ce('button', { key: e.matter.matterId, type: 'button', className: `dsha-rail-btn${activePanelId === null && mainSid === e.matter.sessionId ? ' active'
            : ''}`, 'data-testid': `dsha-board-item-${e.matter.matterId}`, title: `${e.matter.title} · ${e.subText}`, 'aria-label': e.matter.title, onClick: () => openMatter(e) }, NStateDot({ state: e.dot, size: 9 }))))
    }

    const row = (e: BoardMatterEntry, dotState: BoardMatterEntry['dot']) =>
      ce('button', {
        key: e.matter.matterId,
        type: 'button',
        className: `dsha-board-item ${e.bucket}${activePanelId === null && !isHomeActive && mainSid === e.matter.sessionId ? ' selected' : ''}`,
        'data-testid': `dsha-board-item-${e.matter.matterId}`,
        title: `${e.matter.title} · ${e.subText}`,
        onClick: () => openMatter(e),
      },
      ce('span', { className: 'dsha-board-dot' }, NStateDot({ state: dotState, size: dotState === 'ongoing' ? 10 : 7 })),
      ce('span', { className: 'dsha-board-meta' },
        ce('span', { className: 'dsha-board-title' }, e.matter.title),
        ce('span', { className: 'dsha-board-sub' }, e.subText)))
    const grp = (key: string, label: string, list: readonly BoardMatterEntry[], tone: 'warn' | 'run' | 'ok') => list.length === 0 ? null
      : ce('div', { key, className: 'dsha-board-group',
        'data-testid': `dsha-board-group-${key}` },
          ce('div', { className: `dsha-board-ghd ${tone}` }, NStateDot({ state: tone === 'warn' ? 'warning' : tone === 'run' ? 'ongoing' : 'done', size: tone === 'run' ? 10 : 7 }),
            ce('span', undefined, label), ce('span', { className: 'dsha-board-cnt' }, String(list.length))), ...list.map(e => row(e, e.dot)))

    return ce('div', { ref: boardRef, className: 'dsha-board', 'data-testid': 'dsha-action-board' },
      ce('button', { type: 'button', className: `dsha-home-anchor${isHomeActive ? ' active'
        : ''}`, 'data-testid': 'dsha-home-anchor', 'aria-current': isHomeActive ? 'page' : undefined, onClick: () => { navSeqRef.current += 1; openPrimaryAssistant(ctx, store) } },
        ce('span', { className: 'dsha-home-avatar', 'aria-hidden': true }, ce(HomeGlyph, { size: 16 })),
        ce('span', { className: 'dsha-home-meta' },
          ce('span', { className: 'dsha-home-trow' }, ce('span', { className: 'dsha-home-title' }, primaryName), !isHomeActive
            ? ce('span', { className: 'dsha-home-hint' }, tr('↩ 回主场', '↩ Home', lang)) : null),
              ce('span', { className: 'dsha-home-sub' }, tr('随时吩咐，所有事从这里开始', 'Start anything right here', lang)))),
      ce('div', { className: 'dsha-board-scroll' },
        (waiting.length + active.length + done.length + archived.length + topics.length > 0 || searchOpen || q !== '')
          ? ce('div', { className: 'dsha-board-sec dsha-cab-row dsha-between' }, ce('span', undefined, tr('手头的事', 'Matters', lang)),
            ce('button', { type: 'button', className: 'dsha-board-srch-btn', 'data-testid': 'dsha-board-search-btn', title: tr('搜索事项与话题 (Alt+⌘K)', 'Search matters & topics', lang),
              onClick: () => { if (searchOpen && q === '') setSearchOpen(false); else openSearch() } }, NIcon('Search', 12))) : null,
        searchOpen || q !== '' ? ce('div', { className: 'dsha-board-search-row' },
          ce('input', { ref: searchRef, type: 'search', className: 'dsha-cab-in', 'data-testid': 'dsha-board-search', value: query,
            placeholder: tr('搜索事项或分话题…', 'Filter matters or topics…', lang), onChange: (e: { target: { value: string } }) => setQuery(e.target.value),
              onKeyDown: (e: { key: string }) => { if (e.key === 'Escape') { setQuery('');
                setSearchOpen(false) } } })) : null,
        grp('waiting', tr('等你拍板', 'Awaiting your call', lang), waiting, 'warn'), grp('active', tr('办理中', 'In progress', lang), active, 'run'), grp('done', tr('已交卷', 'Ready', lang), done, 'ok'),
        topics.length > 0 ? ce('div', { className: 'dsha-board-group', 'data-testid': 'dsha-board-group-topics' },
          ce('div', { className: 'dsha-board-ghd' }, ce('span', { className: 'dsha-topic-dot' }, tr('话', 'T', lang)), ce('span', undefined, tr('分话题', 'Topics', lang)),
            ce('span', { className: 'dsha-board-cnt' }, String(topics.length))),
              ...topics.map(t => ce('button', {
                key: t.sid,
                type: 'button',
                className: `dsha-board-item${activePanelId === null && !isHomeActive && mainSid === t.sid ? ' selected' : ''}`,
                'data-testid': `dsha-board-topic-${t.sid}`,
                title: t.title,
                onClick: () => { navSeqRef.current += 1; openSessionAndClose(ctx, t.sid) },
              },
              ce('span', { className: 'dsha-board-dot' }, ce('span', { className: 'dsha-topic-dot' }, tr('话', 'T', lang))),
              ce('span', { className: 'dsha-board-meta' }, ce('span', { className: 'dsha-board-title' }, t.title))))) : null,
        archived.length > 0 ? ce('div', { className: 'dsha-board-arch' },
          ce('button', {
            type: 'button',
            className: `dsha-board-arch-btn${archOpen || q !== '' ? ' open' : ''}`,
            'data-testid': 'dsha-board-arch-toggle',
            'aria-expanded': archOpen || q !== '',
            onClick: () => setArchOpen(o => !o),
          },
          NIcon(archOpen || q !== '' ? 'ChevronDown' : 'ChevronRight', 12),
          ce('span', undefined, tr(`已归档（${String(archived.length)}）`, `Archived (${String(archived.length)})`, lang))),
          archOpen || q !== '' ? ce('div', { className: 'dsha-board-arch-list' }, ...archived.map(e => row(e, 'idle'))) : null) : null))
  }
}

export function createFooterUtilities(ctx: ClientContext, store: CabinetClientStore): (props?: { wide?: boolean; sessionId?: string; usePanelInfo?: ActionBoardProps['usePanelInfo'] }) => ReturnType<typeof ce> {
  return function CabinetFooterUtilities(props) {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store), wide = props?.wide !== false
    const [mountedSid, setMountedSid] = useState<string | undefined>(() => ctx.sidebarRight?.mounted?.getSnapshot())
    const [panelId, setPanelId] = useState<string | null>(() => ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null)
    useEffect(() => {
      const m = ctx.sidebarRight?.mounted, p = ctx.layout?.panelInfo
      setMountedSid(m?.getSnapshot()); setPanelId(p?.getSnapshot().activePanelId ?? null)
      const u1 = m?.subscribe?.(() => setMountedSid(m.getSnapshot())), u2 = props?.usePanelInfo ? undefined : p?.subscribe?.(() => setPanelId(p.getSnapshot().activePanelId ?? null))
      return () => { u1?.(); u2?.() }
    }, [ctx.sidebarRight?.mounted, ctx.layout?.panelInfo, props?.usePanelInfo])
    const activePanelId = props?.usePanelInfo ? props.usePanelInfo(s => s?.activePanelId ?? null) : panelId
    const primary = findPrimarySeat(state), curSid = props?.sessionId ?? mountedSid
    const inSpecialist = activePanelId === null && curSid !== undefined && (() => { const s = findSeatBySession(state, curSid); return s !== undefined && s.id !== primary?.id })()
    const memCount = state.conflicts.filter(c => c.status === 'pending').length + (state.memoryProposals ?? []).filter(p => p.status === 'pending').length + (state.growthProposals
      ?? []).filter(p => p.status === 'pending').length
    const routinesCount = (state.routines ?? []).filter(r => r.enabled).length
    const teamCount = countAlertDispatches(state)
    const items = [
      { id: CABINET_MEMORY_PANEL_ID, short: tr('记忆', 'Memory', lang), aria: tr('记忆与成果', 'Memory & Vault', lang), testId: 'dsha-footer-memory', badge: memCount, badgeId: 'dsha-nav-memory-badge',
        badgeCls: 'dsha-nav-badge', icon: MemGlyph, active: activePanelId === CABINET_MEMORY_PANEL_ID },
      { id: CABINET_ROUTINES_PANEL_ID, short: tr('规矩', 'Rules', lang), aria: tr('流程规则', 'Flow rules', lang), testId: 'dsha-footer-routines', badge: routinesCount,
        badgeId: 'dsha-nav-routines-badge', badgeCls: 'dsha-nav-badge info', icon: RuleGlyph, active: activePanelId === CABINET_ROUTINES_PANEL_ID },
      { id: CABINET_PANEL_ID, short: tr('幕僚', 'Team', lang), aria: tr('我的幕僚', 'My Team', lang), testId: 'dsha-footer-team', badge: teamCount, badgeId: 'dsha-nav-conflict-badge',
        badgeCls: 'dsha-nav-badge', icon: TeamGlyph, active: activePanelId === CABINET_PANEL_ID || inSpecialist },
    ] as const
    return ce('div', { className: `dsha-footer-utils${wide ? '' : ' rail'}`, 'data-testid': 'dsha-footer-utils' },
      ...items.map(it => ce('button', {
        key: it.id,
        type: 'button',
        className: `dsha-footer-btn${it.active ? ' active' : ''}`,
        'data-testid': it.testId,
        'aria-label': it.aria,
        title: it.aria,
        'aria-current': it.active ? 'page' : undefined,
        onClick: () => ctx.layout?.selectPanel(it.id),
      },
      navBadgeIcon(ce(it.icon, { size: wide ? 15 : 17 }), it.badge, it.badgeId, it.badgeCls),
      wide ? ce('span', { className: 'dsha-footer-lbl' }, it.short) : null)))
  }
}

export function registerActionBoard(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: action board & footer utilities', slots => [
    slots.inject('sidebar.workspaces', () => slots.register({ name: 'sidebar.workspaces', priority: -10 }, createActionBoard(ctx, store) as never)),
    slots.inject('sidebar.footer.action', () => slots.register({ name: 'sidebar.footer.action', id: 'dsh-smart-assistant.footer-utils', order: 10 }, createFooterUtilities(ctx, store) as never)),
  ])
}
