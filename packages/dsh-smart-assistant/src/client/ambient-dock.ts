/** V4 `conversation.input.dock` floating slim dock above composer (native StateDot + TextShimmer; 0px when idle). */
import type { CabinetClientStore } from './api'
import { findMatterBySession, findPrimarySeat, isMatterUnread, isPrimarySurfaceSession, useCabinetState } from './api'
import { CABINET_PANEL_ID } from './cabinet-panel'
import { lobbyAwaitingTotals, matterView } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NIcon, NStateDot, NTextShimmer } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

export const clipText = (text: string, max = 32): string => { const chars = Array.from(text); return chars.length > max ? `${chars.slice(0, max).join('')}…` : text }

export function createAmbientDock(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetAmbientDock({ sessionId }) {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store), [busy, setBusy] = useState(false), [dockErr, setDockErr] = useState<string | undefined>(), [seenMatters, setSeenMatters] = useState<readonly string[]>([]), [seenProposals, setSeenProposals] = useState<readonly string[]>([]), [mattersExpanded, setMattersExpanded] = useState(false), busyRef = useRef(false)
    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot(), primary = findPrimarySeat(state)
    const currentMatter = findMatterBySession(state, activeSid)
    const isPrimary = primary?.currentSessionId === undefined || activeSid === undefined || isPrimarySurfaceSession(state, activeSid)
    const isLobbyMain = primary?.currentSessionId !== undefined && activeSid === primary.currentSessionId
    const allDispatches = state.activeDispatches ?? []
    const dispatches = currentMatter !== undefined
      ? allDispatches.filter(d => d.matterId === currentMatter.matterId || d.fromSessionId === activeSid)
      : (isLobbyMain || activeSid === undefined) ? allDispatches : allDispatches.filter(d => d.fromSessionId === activeSid)
    const arrivals = state.inboxArrivals ?? []
    const proposals = (state.memoryProposals ?? []).filter(p =>
      p.status === 'pending' || (p.status === 'applied' && !seenProposals.includes(p.id) && (activeSid === undefined || p.sessionId === activeSid)))
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending')
    const lobbyMatters = isLobbyMain
      ? (state.matters ?? []).filter(m =>
        m.status !== 'archived'
        && (matterView(m, lang).awaiting || isMatterUnread(m) || m.status === 'delivered')
        && !seenMatters.includes(`${m.matterId}:${m.updatedAt}`))
      : []
    const awaitingMatters = lobbyMatters.filter(m => matterView(m, lang).awaiting)
    const awaitingTotals = lobbyAwaitingTotals(awaitingMatters)
    const topMatter = lobbyMatters.find(m => m.status === 'waiting_approval')
      ?? lobbyMatters.find(m => matterView(m, lang).pendingCount > 0 || m.pendingQuestion === true)
      ?? lobbyMatters.find(m => isMatterUnread(m))
      ?? lobbyMatters.at(-1)
    const activeMatter = findMatterBySession(state, activeSid)
    const activeMatterUnread = activeMatter !== undefined && isMatterUnread(activeMatter)
    const hasUnread = (state.matters ?? []).some(m => isMatterUnread(m))
    const hasRunning = allDispatches.some(d => d.status === 'queued' || d.status === 'running' || d.status === 'waiting_approval') || (state.matters ?? []).some(m => m.status === 'active')

    useEffect(() => {
      if (!isPrimary || activeMatter === undefined || !isMatterUnread(activeMatter)) return
      void store.markMatterSeen(activeMatter.matterId).catch(() => {})
    }, [isPrimary, activeMatter?.matterId, activeMatterUnread])

    useEffect(() => { if (!isPrimary) return undefined; const timer = setInterval(() => { void store.refresh(true) }, hasRunning || hasUnread ? 2_000 : 6_000); return () => { clearInterval(timer) } }, [isPrimary, hasRunning, hasUnread])

    if (!isPrimary || (dispatches.length === 0 && arrivals.length === 0 && proposals.length === 0 && pendingConflicts.length === 0 && topMatter === undefined && dockErr === undefined)) return null
    const run = (work: Promise<unknown>): void => { if (busyRef.current) return; busyRef.current = true; setBusy(true); setDockErr(undefined); store.setError(undefined); void work.catch((e: unknown) => { const m = fmtErr(e, lang); setDockErr(m); store.setError(m) }).finally(() => { busyRef.current = false; setBusy(false) }) }
    const waiting = dispatches.find(d => d.status === 'waiting_approval'), interrupted = dispatches.find(d => d.status === 'interrupted')
    // BUG-113: show what the seat is actually doing right now, not one frozen「后台消化中」line.
    const stageOf = (d: typeof dispatches[number]): string | undefined => {
      const running = (d.steps ?? []).filter(s => s.status === 'running').at(-1) ?? (d.steps ?? []).at(-1)
      return running?.label
    }
    const stageSuffix = dispatches.length === 1 ? (() => {
      const only = dispatches[0]!
      const stage = stageOf(only)
      return stage !== undefined && (only.status === 'running' || only.status === 'queued') ? ` · ${stage}` : ''
    })() : ''
    const topArrival = arrivals[0], pend = proposals.filter(p => p.status === 'pending'), topProp = pend.filter(p => p.origin === 'user-explicit').at(-1) ?? pend.at(-1) ?? proposals.at(-1)
    const topConflict = pendingConflicts[0]
    const dspTxt = waiting ? tr(`${waiting.toDisplayName} 等待确认`, `${waiting.toDisplayName} needs approval`, lang) : interrupted ? tr(`后台任务中断：${interrupted.title}`, `Interrupted: ${interrupted.title}`, lang) : tr(`后台消化中 (${String(dispatches.length)})${stageSuffix}`, `Working (${String(dispatches.length)})${stageSuffix}`, lang)
    const propClip = topProp ? clipText(topProp.bullet, 32) : ''
    const propTxt = topProp ? (topProp.status === 'pending' ? tr(`记住「${propClip}」？`, `Remember "${propClip}"?`, lang) : tr(`已记住「${propClip}」`, `Remembered "${propClip}"`, lang)) : ''
    const conflictTxt = topConflict ? tr(`采纳新规矩「${clipText(topConflict.proposedClaim, 24)}」？`, `Adopt "${clipText(topConflict.proposedClaim, 24)}"?`, lang) : ''
    const topDetail = topMatter
      ? (topMatter.status === 'waiting_approval' ? tr(`专事「${clipText(topMatter.title, 20)}」等待你确认`, `Matter "${clipText(topMatter.title, 20)}" needs review`, lang)
        : matterView(topMatter, lang).pendingCount > 0 || topMatter.pendingQuestion === true ? tr(`专事「${clipText(topMatter.title, 20)}」待你回答`, `Matter "${clipText(topMatter.title, 20)}" awaits your answer`, lang)
          : isMatterUnread(topMatter) ? tr(`专事「${clipText(topMatter.title, 20)}」有新回复`, `Matter "${clipText(topMatter.title, 20)}" has a new reply`, lang)
            : tr(`专事「${clipText(topMatter.title, 20)}」已交付`, `Matter "${clipText(topMatter.title, 20)}" ready`, lang))
      : ''
    // BUG-110: a standing aggregate entry —「N 个事项在等你，共 M 项」— that also names the top
    // matter, so the Lobby never looks calm while threads wait on the principal.
    const matterTxt = awaitingTotals.matters > 0
      ? `${tr(`${String(awaitingTotals.matters)} 个事项在等你，共 ${String(awaitingTotals.items)} 项`, `${String(awaitingTotals.matters)} matter(s) await you · ${String(awaitingTotals.items)} decision(s)`, lang)}${topDetail !== '' ? ` · ${topDetail}` : ''}`
      : topDetail

    return ce('div', { className: 'dsha-dock-bar', 'data-testid': 'dsha-ambient-dock' },
      dockErr ? ce('span', { className: 'dsha-dock-pill err', role: 'alert', 'data-testid': 'dsha-dock-error' },
        ce('span', { className: 'dsha-dock-txt', title: dockErr }, NIcon('Warning', 14), dockErr),
        ce('button', { type: 'button', className: 'dsha-dock-btn ghost', 'data-testid': 'dsha-dock-error-close', 'aria-label': tr('关闭提示', 'Dismiss', lang), onClick: () => { setDockErr(undefined); store.setError(undefined) } }, '×')) : null,
      topMatter ? ce('span', { className: `dsha-dock-pill${topMatter.status === 'waiting_approval' || awaitingTotals.matters > 0 ? ' warn' : ''}`, 'data-testid': 'dsha-dock-matter' },
        ce('span', { className: 'dsha-dock-txt', title: topMatter.summary ?? topMatter.title }, NStateDot({ state: topMatter.status === 'waiting_approval' || awaitingTotals.matters > 0 ? 'warning' : 'done', size: 8 }), matterTxt),
        awaitingMatters.length > 0 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-matter-count' }, `${String(awaitingMatters.length)}/${String(lobbyMatters.length)}`) : null,
        awaitingMatters.length > 0 ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', 'data-testid': 'dsha-dock-matter-expand', 'aria-expanded': mattersExpanded, onClick: () => setMattersExpanded(prev => !prev) }, mattersExpanded ? tr('收起', 'Collapse', lang) : tr('展开', 'Expand', lang)) : null,
        ce('button', { type: 'button', className: 'dsha-dock-btn', 'data-testid': 'dsha-dock-matter-open', onClick: () => { ctx.uiWorkspace?.openSession(topMatter.sessionId); void store.markMatterSeen(topMatter.matterId).catch(() => {}) } }, awaitingTotals.matters > 0 ? tr('去处理', 'Review', lang) : isMatterUnread(topMatter) ? tr('查看回复', 'Read reply', lang) : tr('进入查看', 'Open', lang)),
        ce('button', { type: 'button', className: 'dsha-dock-btn ghost', 'data-testid': 'dsha-dock-matter-dismiss', 'aria-label': tr('稍后查看', 'Dismiss', lang), onClick: () => setSeenMatters(prev => [...prev, `${topMatter.matterId}:${topMatter.updatedAt}`]) }, '×')) : null,
      // BUG-110: resolve every waiting matter in place —「全部按默认确认」sends one user turn per matter.
      mattersExpanded && awaitingMatters.length > 0 ? ce('span', { className: 'dsha-dock-pill', 'data-testid': 'dsha-dock-matter-list' },
        ce('span', { className: 'dsha-dock-rows' }, ...awaitingMatters.map(m => {
          const mv = matterView(m, lang)
          return ce('span', { key: m.matterId, className: 'dsha-dock-row', 'data-testid': `dsha-dock-matter-row-${m.matterId}` },
            ce('span', { className: 'dsha-dock-txt', title: m.summary ?? m.title }, `${clipText(m.title, 18)} · ${tr(`${String(mv.pendingCount)} 项待拍板`, `${String(mv.pendingCount)} decision(s)`, lang)}`),
            ce('button', { type: 'button', className: 'dsha-dock-btn', disabled: busy, 'data-testid': `dsha-dock-matter-confirm-${m.matterId}`, onClick: () => run(store.answerMatterPendingItems({ matterId: m.matterId })) }, tr('全部按默认确认', 'Confirm defaults', lang)),
            ce('button', { type: 'button', className: 'dsha-dock-btn ghost', onClick: () => { ctx.uiWorkspace?.openSession(m.sessionId); void store.markMatterSeen(m.matterId).catch(() => {}) } }, tr('去回复', 'Answer', lang)))
        }))) : null,
      topConflict ? ce('span', { className: 'dsha-dock-pill warn', 'data-testid': 'dsha-dock-conflict' },
        ce('span', { className: 'dsha-dock-txt', title: `${topConflict.existingClaim} -> ${topConflict.proposedClaim}` }, NIcon('Warning', 14), conflictTxt),
        pendingConflicts.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-conflict-count' }, `1/${String(pendingConflicts.length)}`) : null,
        ce('button', { type: 'button', className: 'dsha-dock-btn', disabled: busy, 'data-testid': 'dsha-dock-conflict-accept', onClick: () => { if (topConflict.untrusted) { setDockErr(tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang)); return } run(store.resolveConflict(topConflict.id, 'accept_proposed')) } }, tr('采纳', 'Accept', lang)),
        ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-conflict-keep', onClick: () => run(store.resolveConflict(topConflict.id, 'keep_existing')) }, tr('保留原样', 'Keep', lang))) : null,
      dispatches.length > 0 ? ce('span', { className: `dsha-dock-pill${waiting || interrupted ? ' warn' : ''}`, 'data-testid': 'dsha-dock-dispatches' },
        ce('span', { className: 'dsha-dock-txt', title: dspTxt }, NStateDot({ state: waiting || interrupted ? 'warning' : 'ongoing', size: waiting || interrupted ? 8 : 13 }), NTextShimmer({ active: !waiting && !interrupted, children: dspTxt })),
        (waiting || interrupted) && dispatches.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-dispatches-count' }, `(+${String(dispatches.length - 1)})`) : null,
        waiting?.toSessionId ? ce('button', { type: 'button', className: 'dsha-dock-btn', onClick: () => ctx.uiWorkspace?.openSession(waiting.toSessionId!) }, tr('去确认', 'Review', lang)) : null,
        interrupted ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-dismiss-dispatch', onClick: () => run(store.dismissDispatch(interrupted.dispatchId)) }, '×') : ce('button', { type: 'button', className: 'dsha-dock-btn ghost', onClick: () => ctx.layout?.selectPanel(CABINET_PANEL_ID) }, tr('详情', 'View', lang))) : null,
      topArrival ? ce('span', { className: 'dsha-dock-pill', 'data-testid': 'dsha-dock-inbox' },
        ce('span', { className: 'dsha-dock-txt', title: topArrival.fileName }, NIcon('DeliverDoc', 14), topArrival.fileName),
        arrivals.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-inbox-count' }, `(+${String(arrivals.length - 1)})`) : null,
        ce('button', { type: 'button', className: 'dsha-dock-btn', disabled: busy, 'data-testid': 'dsha-dock-inbox-dispatch', onClick: () => run(store.inboxOp(topArrival.id, 'dispatch')) }, tr('交给主理人拆解', 'Analyze', lang)),
        ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-inbox-dismiss', onClick: () => run(store.inboxOp(topArrival.id, 'dismiss')) }, tr('忽略', 'Dismiss', lang))) : null,
      topProp ? ce('span', { className: `dsha-dock-pill${topProp.status === 'pending' ? ' warn' : ''}`, 'data-testid': 'dsha-dock-memory' },
        ce('span', { className: 'dsha-dock-txt', title: topProp.bullet }, topProp.status === 'pending' ? NIcon('Think', 14) : NIcon('Check', 14), propTxt),
        topProp.status === 'pending' && pend.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-memory-count' }, `1/${String(pend.length)}`) : null,
        topProp.status === 'pending' ? ce('button', { type: 'button', className: 'dsha-dock-btn', disabled: busy, 'data-testid': 'dsha-dock-mem-confirm', onClick: () => run(store.resolveMemoryProposal(topProp.id, 'confirm')) }, tr('确认', 'Confirm', lang)) : null,
        topProp.status === 'pending' ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-mem-dismiss', onClick: () => run(store.resolveMemoryProposal(topProp.id, 'dismiss')) }, tr('忽略', 'Ignore', lang)) : null,
        topProp.status === 'applied' ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-mem-revert', onClick: () => run(store.resolveMemoryProposal(topProp.id, 'revert')) }, tr('撤回', 'Undo', lang)) : null,
        topProp.status === 'applied' ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', 'data-testid': 'dsha-dock-mem-dismiss-applied', 'aria-label': tr('关闭提示', 'Dismiss', lang), onClick: () => setSeenProposals(prev => [...prev, topProp.id]) }, '×') : null) : null)
  }
}

export function registerAmbientDock(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => { const d = slots.inject('conversation.input.dock', () => slots.register({ name: 'conversation.input.dock', id: 'dsh-smart-assistant.ambient-dock', order: 20 }, createAmbientDock(ctx, store) as never)); return () => { if (typeof d === 'function') (d as () => void)() } }, 'cabinet-client: ambient dock')
}
