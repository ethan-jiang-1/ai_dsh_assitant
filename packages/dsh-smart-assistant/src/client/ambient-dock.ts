/**
   * V5 `conversation.input.dock` floating slim dock above composer
   * (single-point alerting: ephemeral non-matter items only; 0px when idle).
   */
import type { CabinetClientStore } from './api'
import { findMatterBySession, findPrimarySeat, isDispatchRunning, isMatterUnread, isPrimarySurfaceSession, useCabinetState } from './api'
import { CABINET_PANEL_ID } from './cabinet-panel'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'
import { injectSlots, openSpecialistTarget, openUntrustedConflict } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, useT } from './chrome/i18n'
import { NIcon, NStateDot, NTextShimmer, useBusyLock } from './chrome/primitives'
import { createElement as ce, reactSurface, type El } from './chrome/runtime'

const dismissedApplied = new Set<string>()
export const clipText = (text: string, max = 32): string => { const chars = Array.from(text); return chars.length > max ? `${chars.slice(0, max).join('')}…` : text }

export function createAmbientDock(ctx: ClientContext, store: CabinetClientStore): (props: { sessionId?: string }) => El | null {
  return function CabinetAmbientDock({ sessionId }) {
    const [lang, t] = useT(), { useEffect, useState } = reactSurface(), state = useCabinetState(store), [busy, lock] = useBusyLock(),
      [dockErr, setDockErr] = useState<string>(), [, bumpSeen] = useState(0)
    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    const primary = findPrimarySeat(state)
    const currentMatter = findMatterBySession(state, activeSid)
    const isPrimary = primary?.currentSessionId == null
      || activeSid == null
      || isPrimarySurfaceSession(state, activeSid)
    const isLobbyMain = primary?.currentSessionId != null && activeSid === primary.currentSessionId
    const allDispatches = state.activeDispatches ?? []
    const dispatches = currentMatter != null
      ? allDispatches.filter(d => d.matterId === currentMatter.matterId || d.fromSessionId === activeSid)
      : (isLobbyMain || activeSid == null)
        ? allDispatches
        : allDispatches.filter(d => d.fromSessionId === activeSid)
    const arrivals = currentMatter != null ? [] : (state.inboxArrivals ?? [])
    const pendingConflicts = currentMatter != null ? [] : state.conflicts.filter(c => c.status === 'pending')
    const proposals = (state.memoryProposals ?? []).filter(
      p => (p.status === 'pending' && (currentMatter == null || p.sessionId === activeSid))
        || (p.status === 'applied' && !dismissedApplied.has(p.id) && (activeSid == null || p.sessionId === activeSid)),
    )
    const pendingGrowth = (state.growthProposals ?? []).filter(
      p => p.status === 'pending' && (currentMatter == null || p.sessionId === activeSid),
    )
    const activeMatterUnread = currentMatter != null && isMatterUnread(currentMatter)
    useEffect(() => {
      if (isPrimary && activeMatterUnread && currentMatter != null) {
        void store.markMatterSeen(currentMatter.matterId).catch(() => {})
      }
    }, [isPrimary, currentMatter?.matterId, activeMatterUnread])

    if (
      !isPrimary
      || (!dispatches.length
        && !arrivals.length
        && !proposals.length
        && !pendingGrowth.length
        && !pendingConflicts.length
        && dockErr == null)
    ) return null
    const run = (work: Promise<unknown>): void => {
      lock(() => {
        setDockErr(undefined)
        store.setError(undefined)
        return work.catch((e: unknown) => {
          const m = fmtErr(e, lang)
          setDockErr(m)
          store.setError(m)
        })
      })
    }
    const focusDsp = dispatches.find(d => d.status === 'waiting_approval') ?? dispatches.find(d => d.status === 'interrupted'), onlyDsp = dispatches.length === 1 ? dispatches[0] : undefined
    const onlyStage = onlyDsp != null && isDispatchRunning(onlyDsp) ? ((onlyDsp.steps ?? []).filter(s => s.status === 'running').at(-1) ?? (onlyDsp.steps ?? []).at(-1))?.label : undefined
    const topArrival = arrivals[0], pend = proposals.filter(p => p.status === 'pending'), topProp = pend.filter(p => p.origin === 'user-explicit').at(-1) ?? pend.at(-1) ?? proposals.at(-1),
      topConflict = pendingConflicts.find(c => !c.untrusted) ?? pendingConflicts[0], topGrowth = pendingGrowth.at(-1)
    const dspTxt = focusDsp?.status === 'waiting_approval'
      ? t(`${focusDsp.toDisplayName} 等待确认`, `${focusDsp.toDisplayName} needs approval`)
      : focusDsp?.status === 'interrupted'
        ? t(`后台任务中断：${focusDsp.title}`, `Interrupted: ${focusDsp.title}`)
        : t(
          `幕僚办理中 (${dispatches.length})${onlyStage ? ` · ${onlyStage}` : ''}`,
          `Working (${dispatches.length})${onlyStage ? ` · ${onlyStage}` : ''}`,
        )
    const propClip = topProp ? clipText(topProp.bullet, 32) : '', propTxt = topProp
      ? (topProp.status === 'pending' ? t(`记住「${propClip}」？`, `Remember "${propClip}"?`) : t(`已记住「${propClip}」`, `Remembered "${propClip}"`)) : ''
    const conflictTxt = topConflict ? t(`采纳新规矩「${clipText(topConflict.proposedClaim, 24)}」？`, `Adopt "${clipText(topConflict.proposedClaim, 24)}"?`) : ''
    const pill = (testId: string, mod: string, title: string | undefined, txtContent: ReadonlyArray<unknown>, ...tail: Array<El | null>) =>
      ce('span', { className: `dsha-dock-pill${mod ? ` ${mod}` : ''}`, 'data-testid': testId }, ce('span', { className: 'dsha-dock-txt', title }, ...(txtContent as never[])), ...tail)
    const dBtn = (
      label: string,
      onClick: () => void,
      opts?: { ghost?: boolean; testId?: string; disabled?: boolean; aria?: string; expanded?: boolean },
    ) =>
      ce('button', { type: 'button', className: `dsha-dock-btn${opts?.ghost ? ' ghost'
        : ''}`, disabled: opts?.disabled, 'data-testid': opts?.testId, 'aria-label': opts?.aria, 'aria-expanded': opts?.expanded, onClick }, label)

    return ce('div', { className: 'dsha-dock-bar', 'data-testid': 'dsha-ambient-dock' },
      dockErr ? ce('span', { className: 'dsha-dock-pill err', role: 'alert', 'data-testid': 'dsha-dock-error' },
        ce('span', { className: 'dsha-dock-txt', title: dockErr }, NIcon('Warning', 14), dockErr),
        dBtn('×', () => { setDockErr(undefined); store.setError(undefined) }, { ghost: true, testId: 'dsha-dock-error-close', aria: t('关闭提示', 'Dismiss') })) : null,
      topConflict ? pill('dsha-dock-conflict', 'warn', `${topConflict.existingClaim} -> ${topConflict.proposedClaim}`, [NIcon('Warning', 14), conflictTxt],
        pendingConflicts.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-conflict-count' }, `1/${pendingConflicts.length}`) : null,
        dBtn(topConflict.untrusted ? t('前往核对', 'Review') : t('采纳', 'Accept'), () => {
          if (topConflict.untrusted) { openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, setDockErr); return }
          run(store.resolveConflict(topConflict.id, 'accept_proposed'))
        }, { disabled: busy, testId: 'dsha-dock-conflict-accept' }),
        dBtn(t('保留原样', 'Keep'), () =>{  run(store.resolveConflict(topConflict.id, 'keep_existing')) }, { ghost: true, disabled: busy, testId: 'dsha-dock-conflict-keep' })) : null,
      dispatches.length > 0 ? pill('dsha-dock-dispatches', focusDsp != null ? 'warn' : '', dspTxt,
        [NStateDot({ state: focusDsp != null ? 'warning' : 'ongoing', size: focusDsp != null ? 8 : 13 }), NTextShimmer({ active: focusDsp == null, children: dspTxt })],
        focusDsp != null && dispatches.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-dispatches-count' }, `(+${dispatches.length - 1})`) : null,
        focusDsp?.status === 'waiting_approval' && focusDsp.toSessionId ? dBtn(t('去确认', 'Review'), () =>{  openSpecialistTarget(ctx, focusDsp) }) : null,
        focusDsp?.status === 'interrupted' ? dBtn('×', () =>{  run(store.dismissDispatch(focusDsp.dispatchId)) }, { ghost: true, disabled: busy, testId: 'dsha-dock-dismiss-dispatch' })
          : dBtn(t('详情', 'View'), () => ctx.layout?.selectPanel(CABINET_PANEL_ID), { ghost: true })) : null,
      topArrival ? pill('dsha-dock-inbox', '', topArrival.fileName, [NIcon('DeliverDoc', 14), topArrival.fileName],
        arrivals.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-inbox-count' }, `(+${arrivals.length - 1})`) : null,
        dBtn(t('交给主理人拆解', 'Analyze'), () =>{  run(store.inboxOp(topArrival.id, 'dispatch')) }, { disabled: busy, testId: 'dsha-dock-inbox-dispatch' }),
        dBtn(t('忽略', 'Dismiss'), () =>{  run(store.inboxOp(topArrival.id, 'dismiss')) }, { ghost: true, disabled: busy, testId: 'dsha-dock-inbox-dismiss' })) : null,
      topProp ? pill('dsha-dock-memory', topProp.status === 'pending' ? 'warn' : '', topProp.bullet, [topProp.status === 'pending' ? NIcon('Think', 14) : NIcon('Check', 14), propTxt],
        topProp.status === 'pending' && pend.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-memory-count' }, `1/${pend.length}`) : null,
        topProp.status === 'pending' ? dBtn(t('确认', 'Confirm'), () =>{  run(store.resolveMemoryProposal(topProp.id, 'confirm')) }, { disabled: busy, testId: 'dsha-dock-mem-confirm' }) : null,
        topProp.status === 'pending' ? dBtn(t('忽略', 'Ignore'), () =>{  run(store.resolveMemoryProposal(topProp.id, 'dismiss')) }, { ghost: true, disabled: busy, testId: 'dsha-dock-mem-dismiss' }) : null,
        topProp.status === 'applied' ? dBtn(t('撤回', 'Undo'), () =>{  run(store.resolveMemoryProposal(topProp.id, 'revert')) }, { ghost: true, disabled: busy, testId: 'dsha-dock-mem-revert' }) : null,
        topProp.status === 'applied'
          ? dBtn('×', () => { dismissedApplied.add(topProp.id); bumpSeen(n => n + 1) }, { ghost: true, testId: 'dsha-dock-mem-dismiss-applied', aria: t('关闭提示', 'Dismiss') }) : null) : null,
      topGrowth ? pill('dsha-dock-growth', 'warn', topGrowth.summary, [NIcon('Think', 14), t(`进修提案「${clipText(topGrowth.title, 24)}」`, `Growth draft "${clipText(topGrowth.title, 24)}"`)],
        pendingGrowth.length > 1 ? ce('span', { className: 'dsha-dock-cnt', 'data-testid': 'dsha-dock-growth-count' }, `1/${pendingGrowth.length}`) : null,
        dBtn(topGrowth.untrustedContext ? t('前往核对', 'Review') : t('批准', 'Approve'),
          () => {
            if (topGrowth.untrustedContext) { openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, setDockErr); return }
            run(store.growthOp({ action: 'resolve', id: topGrowth.id, decision: 'confirm' }))
          }, { disabled: busy, testId: 'dsha-dock-growth-confirm' }),
        dBtn(t('忽略', 'Dismiss'), () =>{  run(store.growthOp({ action: 'resolve', id: topGrowth.id, decision: 'dismiss' })) }, { ghost: true, disabled: busy, testId: 'dsha-dock-growth-dismiss' })) : null)
  }
}

export function registerAmbientDock(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: ambient dock', slots =>
    [slots.inject('conversation.input.dock', () =>
      slots.register({ name: 'conversation.input.dock', id: 'dsh-smart-assistant.ambient-dock', order: 20 }, createAmbientDock(ctx, store) as never))])
}
