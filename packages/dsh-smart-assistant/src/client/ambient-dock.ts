/** V4 `conversation.input.dock` floating slim dock above composer (native StateDot + TextShimmer; 0px when idle). */
import type { CabinetClientStore } from './api'
import { findMatterBySession, findPrimarySeat, isDispatchRunning, isMatterUnread, isPrimarySurfaceSession, useCabinetState } from './api'
import { CABINET_PANEL_ID } from './cabinet-panel'
import { injectSlots, lobbyAwaitingTotals, matterView } from './chrome/cards'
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
    const hasRunning = allDispatches.some(d => isDispatchRunning(d) || d.status === 'waiting_approval') || (state.matters ?? []).some(m => m.status === 'active')

    useEffect(() => {
      if (!isPrimary || activeMatter === undefined || !isMatterUnread(activeMatter)) return
      void store.markMatterSeen(activeMatter.matterId).catch(() => {})
    }, [isPrimary, activeMatter?.matterId, activeMatterUnread])

    useEffect(() => { if (!isPrimary) return undefined; const timer = setInterval(() => { void store.refresh(true) }, hasRunning || hasUnread ? 2_000 : 6_000); return () => { clearInterval(timer) } }, [isPrimary, hasRunning, hasUnread])

    if (!isPrimary || (dispatches.length === 0 && arrivals.length === 0 && proposals.length === 0 && pendingConflicts.length === 0 && topMatter === undefined && dockErr === undefined)) return null
    const run = (work: Promise<unknown>): void => { if (busyRef.current) return; busyRef.current = true; setBusy(true); setDockErr(undefined); store.setError(undefined); void work.catch((e: unknown) => { const m = fmtErr(e, lang); setDockErr(m); store.setError(m) }).finally(() => { busyRef.current = false; setBusy(false) }) }
    const waiting = dispatches.find(d => d.status === 'waiting_approval'), interrupted = dispatches.find(d => d.status === 'interrupted')
    // BUG-113: show what the seat is actually doing right now, not one frozen「后台消化中」line.
    const onlyDsp = dispatches.length === 1 ? dispatches[0] : undefined
    const onlyStage = onlyDsp !== undefined && isDispatchRunning(onlyDsp) ? ((onlyDsp.steps ?? []).filter(s => s.status === 'running').at(-1) ?? (onlyDsp.steps ?? []).at(-1))?.label : undefined
    const topArrival = arrivals[0], pend = proposals.filter(p => p.status === 'pending'), topProp = pend.filter(p => p.origin === 'user-explicit').at(-1) ?? pend.at(-1) ?? proposals.at(-1), topConflict = pendingConflicts[0]
    const dspTxt = waiting ? tr(`${waiting.toDisplayName} 等待确认`, `${waiting.toDisplayName} needs approval`, lang) : interrupted ? tr(`后台任务中断：${interrupted.title}`, `Interrupted: ${interrupted.title}`, lang) : tr(`后台消化中 (${String(dispatches.length)})${onlyStage ? ` · ${onlyStage}` : ''}`, `Working (${String(dispatches.length)})${onlyStage ? ` · ${onlyStage}` : ''}`, lang)
    const propClip = topProp ? clipText(topProp.bullet, 32) : ''
    const propTxt = topProp ? (topProp.status === 'pending' ? tr(`记住「${propClip}」？`, `Remember "${propClip}"?`, lang) : tr(`已记住「${propClip}」`, `Remembered "${propClip}"`, lang)) : ''
    const conflictTxt = topConflict ? tr(`采纳新规矩「${clipText(topConflict.proposedClaim, 24)}」？`, `Adopt "${clipText(topConflict.proposedClaim, 24)}"?`, lang) : ''
    const topClip = topMatter ? clipText(topMatter.title, 20) : ''
    const topDetail = !topMatter ? ''
      : topMatter.status === 'waiting_approval' ? tr(`专事「${topClip}」等待你确认`, `Matter "${topClip}" needs review`, lang)
        : matterView(topMatter, lang).pendingCount > 0 || topMatter.pendingQuestion ? tr(`专事「${topClip}」待你回答`, `Matter "${topClip}" awaits your answer`, lang)
          : isMatterUnread(topMatter) ? tr(`专事「${topClip}」有新回复`, `Matter "${topClip}" has a new reply`, lang) : tr(`专事「${topClip}」已交付`, `Matter "${topClip}" ready`, lang)
    // BUG-110: a standing aggregate entry that also names the top matter while threads wait on the principal.
    const matterTxt = awaitingTotals.matters > 0 ? `${tr(`${String(awaitingTotals.matters)} 个事项在等你，共 ${String(awaitingTotals.items)} 项`, `${String(awaitingTotals.matters)} matter(s) await you · ${String(awaitingTotals.items)} decision(s)`, lang)}${topDetail !== '' ? ` · ${topDetail}` : ''}` : topDetail
    const pill = (testId: string, mod: string, title: string | undefined, txtContent: ReadonlyArray<unknown>, ...tail: Array<ReturnType<typeof ce> | null>) =>
      ce('span', { className: `dsha-dock-pill${mod ? ` ${mod}` : ''}`, 'data-testid': testId }, ce('span', { className: 'dsha-dock-txt', title }, ...(txtContent as never[])), ...tail)
    const dBtn = (label: string, onClick: () => void, opts?: { readonly ghost?: boolean; readonly testId?: string; readonly disabled?: boolean; readonly aria?: string; readonly expanded?: boolean }) =>
      ce('button', { type: 'button', className: `dsha-dock-btn${opts?.ghost ? ' ghost' : ''}`, disabled: opts?.disabled, 'data-testid': opts?.testId, 'aria-label': opts?.aria, 'aria-expanded': opts?.expanded, onClick }, label)

    return ce('div', { className: 'dsha-dock-bar', 'data-testid': 'dsha-ambient-dock' },
      dockErr ? ce('span', { className: 'dsha-dock-pill err', role: 'alert', 'data-testid': 'dsha-dock-error' }, ce('span', { className: 'dsha-dock-txt', title: dockErr }, NIcon('Warning', 14), dockErr), dBtn('×', () => { setDockErr(undefined); store.setError(undefined) }, { ghost: true, testId: 'dsha-dock-error-close', aria: tr('关闭提示', 'Dismiss', lang) })) : null,
      topMatter ? pill('dsha-dock-matter', topMatter.status === 'waiting_approval' || awaitingTotals.matters > 0 ? 'warn' : '', topMatter.summary ?? topMatter.title, [NStateDot({ state: topMatter.status === 'waiting_approval' || awaitingTotals.matters > 0 ? 'warning' : 'done', size: 8 }), matterTxt],
        awaitingMatters.length > 0 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-matter-count' }, `${String(awaitingMatters.length)}/${String(lobbyMatters.length)}`) : null,
        awaitingMatters.length > 0 ? dBtn(mattersExpanded ? tr('收起', 'Collapse', lang) : tr('展开', 'Expand', lang), () => setMattersExpanded(p => !p), { ghost: true, testId: 'dsha-dock-matter-expand', expanded: mattersExpanded }) : null,
        dBtn(awaitingTotals.matters > 0 ? tr('去处理', 'Review', lang) : isMatterUnread(topMatter) ? tr('查看回复', 'Read reply', lang) : tr('进入查看', 'Open', lang), () => { ctx.uiWorkspace?.openSession(topMatter.sessionId); void store.markMatterSeen(topMatter.matterId).catch(() => {}) }, { testId: 'dsha-dock-matter-open' }),
        dBtn('×', () => setSeenMatters(p => [...p, `${topMatter.matterId}:${topMatter.updatedAt}`]), { ghost: true, testId: 'dsha-dock-matter-dismiss', aria: tr('稍后查看', 'Dismiss', lang) })) : null,
      // BUG-110: resolve every waiting matter in place —「全部按默认确认」sends one user turn per matter.
      mattersExpanded && awaitingMatters.length > 0 ? ce('span', { className: 'dsha-dock-pill', 'data-testid': 'dsha-dock-matter-list' },
        ce('span', { className: 'dsha-dock-rows' }, ...awaitingMatters.map(m => ce('span', { key: m.matterId, className: 'dsha-dock-row', 'data-testid': `dsha-dock-matter-row-${m.matterId}` },
          ce('span', { className: 'dsha-dock-txt', title: m.summary ?? m.title }, `${clipText(m.title, 18)} · ${tr(`${String(matterView(m, lang).pendingCount)} 项待拍板`, `${String(matterView(m, lang).pendingCount)} decision(s)`, lang)}`),
          dBtn(tr('全部按默认确认', 'Confirm defaults', lang), () => run(store.answerMatterPendingItems({ matterId: m.matterId })), { disabled: busy, testId: `dsha-dock-matter-confirm-${m.matterId}` }),
          dBtn(tr('去回复', 'Answer', lang), () => { ctx.uiWorkspace?.openSession(m.sessionId); void store.markMatterSeen(m.matterId).catch(() => {}) }, { ghost: true }))))) : null,
      topConflict ? pill('dsha-dock-conflict', 'warn', `${topConflict.existingClaim} -> ${topConflict.proposedClaim}`, [NIcon('Warning', 14), conflictTxt],
        pendingConflicts.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-conflict-count' }, `1/${String(pendingConflicts.length)}`) : null,
        dBtn(tr('采纳', 'Accept', lang), () => { if (topConflict.untrusted) { setDockErr(tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang)); return } run(store.resolveConflict(topConflict.id, 'accept_proposed')) }, { disabled: busy, testId: 'dsha-dock-conflict-accept' }),
        dBtn(tr('保留原样', 'Keep', lang), () => run(store.resolveConflict(topConflict.id, 'keep_existing')), { ghost: true, disabled: busy, testId: 'dsha-dock-conflict-keep' })) : null,
      dispatches.length > 0 ? pill('dsha-dock-dispatches', waiting || interrupted ? 'warn' : '', dspTxt, [NStateDot({ state: waiting || interrupted ? 'warning' : 'ongoing', size: waiting || interrupted ? 8 : 13 }), NTextShimmer({ active: !waiting && !interrupted, children: dspTxt })],
        (waiting || interrupted) && dispatches.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-dispatches-count' }, `(+${String(dispatches.length - 1)})`) : null,
        waiting?.toSessionId ? dBtn(tr('去确认', 'Review', lang), () => ctx.uiWorkspace?.openSession(waiting.toSessionId!)) : null,
        interrupted ? dBtn('×', () => run(store.dismissDispatch(interrupted.dispatchId)), { ghost: true, disabled: busy, testId: 'dsha-dock-dismiss-dispatch' }) : dBtn(tr('详情', 'View', lang), () => ctx.layout?.selectPanel(CABINET_PANEL_ID), { ghost: true })) : null,
      topArrival ? pill('dsha-dock-inbox', '', topArrival.fileName, [NIcon('DeliverDoc', 14), topArrival.fileName],
        arrivals.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-inbox-count' }, `(+${String(arrivals.length - 1)})`) : null,
        dBtn(tr('交给主理人拆解', 'Analyze', lang), () => run(store.inboxOp(topArrival.id, 'dispatch')), { disabled: busy, testId: 'dsha-dock-inbox-dispatch' }),
        dBtn(tr('忽略', 'Dismiss', lang), () => run(store.inboxOp(topArrival.id, 'dismiss')), { ghost: true, disabled: busy, testId: 'dsha-dock-inbox-dismiss' })) : null,
      topProp ? pill('dsha-dock-memory', topProp.status === 'pending' ? 'warn' : '', topProp.bullet, [topProp.status === 'pending' ? NIcon('Think', 14) : NIcon('Check', 14), propTxt],
        topProp.status === 'pending' && pend.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-memory-count' }, `1/${String(pend.length)}`) : null,
        topProp.status === 'pending' ? dBtn(tr('确认', 'Confirm', lang), () => run(store.resolveMemoryProposal(topProp.id, 'confirm')), { disabled: busy, testId: 'dsha-dock-mem-confirm' }) : null,
        topProp.status === 'pending' ? dBtn(tr('忽略', 'Ignore', lang), () => run(store.resolveMemoryProposal(topProp.id, 'dismiss')), { ghost: true, disabled: busy, testId: 'dsha-dock-mem-dismiss' }) : null,
        topProp.status === 'applied' ? dBtn(tr('撤回', 'Undo', lang), () => run(store.resolveMemoryProposal(topProp.id, 'revert')), { ghost: true, disabled: busy, testId: 'dsha-dock-mem-revert' }) : null,
        topProp.status === 'applied' ? dBtn('×', () => setSeenProposals(p => [...p, topProp.id]), { ghost: true, testId: 'dsha-dock-mem-dismiss-applied', aria: tr('关闭提示', 'Dismiss', lang) }) : null) : null)
  }
}

export function registerAmbientDock(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: ambient dock', slots => [slots.inject('conversation.input.dock', () => slots.register({ name: 'conversation.input.dock', id: 'dsh-smart-assistant.ambient-dock', order: 20 }, createAmbientDock(ctx, store) as never))])
}
