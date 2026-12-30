/**
 * V5 `conversation.input.dock` floating slim dock above composer
 * (single-point alerting: ephemeral non-matter items only; 0px when idle).
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { activeDispatchesForMatter, findMatterBySession, findPrimarySeat, isDecisionProposal, isDispatchActive, isDispatchRunning, isMatterUnread, isPrimarySurfaceSession, pendingOf, useCabinetState, type CabinetClientStore } from '../contract/api'
import { inboxDispatchLabel, injectSlots, notifyInboxDispatched, openSpecialistTarget, openUntrustedConflict } from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, useT } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID, CABINET_PANEL_ID } from '../contract/ids'
import { NIcon, NStateDot, NTextShimmer, cls, tailSlots, toastWarn, useBusyLock } from '../contract/primitives'
import { mountedSid } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './conversation.module.css'

const DOCK_TONE_CLASS = {
  info: styles.info,
  warn: styles.warn,
  err: styles.err,
} as const

const dismissedApplied = new Set<string>()
const confirmedInDock = new Set<string>()
const dismissKey = (sessionId: string | undefined, proposalId: string): string => `${sessionId ?? ''}:${proposalId}`
export const clipText = (text: string, max = 32): string => {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : text
}

export function createAmbientDock(ctx: ClientContext, store: CabinetClientStore): (props: { sessionId?: string }) => ReactElement | null {
  return function CabinetAmbientDock({ sessionId }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [busy, lock] = useBusyLock()
    const [revertArm, setRevertArm] = useState<string>()
    const [pruneArm, setPruneArm] = useState<string>()
    const [dockErr, setDockErr] = useState<string>()
    const [collapsed, setCollapsed] = useState(false)
    const [, bumpSeen] = useState(0)
    const activeSid = sessionId ?? mountedSid(ctx)
    const primary = findPrimarySeat(state)
    const currentMatter = findMatterBySession(state, activeSid)
    const isPrimary = primary?.currentSessionId == null || activeSid == null || isPrimarySurfaceSession(state, activeSid)
    const isLobbyMain = primary?.currentSessionId != null && activeSid === primary.currentSessionId
    const allDispatches = (state.activeDispatches ?? []).filter(isDispatchActive)
    const dispatches = currentMatter != null
      ? activeDispatchesForMatter(state, currentMatter)
      : (isLobbyMain || activeSid == null) ? allDispatches : allDispatches.filter(d => d.fromSessionId === activeSid)
    const arrivals = currentMatter != null ? [] : (state.inboxArrivals ?? [])
    const pendingConflicts = currentMatter != null ? [] : pendingOf(state.conflicts)
    const proposals = (state.memoryProposals ?? []).filter(
      p => (p.status === 'pending' && isDecisionProposal(p) && (currentMatter == null || p.sessionId === activeSid))
        || (p.status === 'applied'
          && !dismissedApplied.has(dismissKey(activeSid, p.id))
          && (activeSid == null || p.sessionId === activeSid || confirmedInDock.has(dismissKey(activeSid, p.id)))),
    )
    const pendingGrowth = pendingOf(state.growthProposals).filter(
      p => isDecisionProposal(p) && (currentMatter == null || p.sessionId === activeSid),
    )
    const activeMatterUnread = currentMatter != null && isMatterUnread(currentMatter)
    const curMatterId = currentMatter?.matterId

    useEffect(() => {
      if (isPrimary && activeMatterUnread && curMatterId != null) void store.markMatterSeen(curMatterId).catch(() => {})
    }, [isPrimary, curMatterId, activeMatterUnread])

    useEffect(() => {
      if (revertArm == null) return undefined
      const timer = setTimeout(() => { setRevertArm(undefined) }, 6000)
      return () => { clearTimeout(timer) }
    }, [revertArm])

    useEffect(() => {
      if (pruneArm == null) return undefined
      const timer = setTimeout(() => { setPruneArm(undefined) }, 6000)
      return () => { clearTimeout(timer) }
    }, [pruneArm])

    const pillCountPre = Number(pendingConflicts.length > 0) + Number(dispatches.length > 0) + Number(arrivals.length > 0)
      + Number(proposals.length > 0) + Number(pendingGrowth.length > 0)
    const urgentSig = [
      ...pendingConflicts.filter(c => c.untrusted).map(c => c.id),
      ...dispatches.filter(d => d.status === 'waiting_approval' || d.status === 'interrupted').map(d => d.dispatchId),
    ].join(',')
    const prevDockSigRef = useRef({ pillCount: pillCountPre, urgentSig })
    useEffect(() => {
      const prev = prevDockSigRef.current
      if ((prev.pillCount <= 1 && pillCountPre >= 2) || (urgentSig !== '' && urgentSig !== prev.urgentSig)) {
        setCollapsed(false)
      }
      prevDockSigRef.current = { pillCount: pillCountPre, urgentSig }
    }, [pillCountPre, urgentSig])

    useEffect(() => {
      const appliedKeys = new Set((state.memoryProposals ?? []).filter(p => p.status === 'applied').map(p => dismissKey(activeSid, p.id)))
      for (const k of [...confirmedInDock]) {
        if (k.startsWith(`${activeSid ?? ''}:`) && !appliedKeys.has(k)) confirmedInDock.delete(k)
      }
    }, [state.memoryProposals, activeSid])

    const nothingToShow = !dispatches.length
      && !arrivals.length
      && !proposals.length
      && !pendingGrowth.length
      && !pendingConflicts.length
      && dockErr == null
    if (!isPrimary || nothingToShow) return null

    const run = (work: () => Promise<unknown>): void => {
      lock(() => {
        setDockErr(undefined)
        return work().catch((e: unknown) => {
          const m = fmtErr(e, lang)
          setDockErr(m)
        })
      })
    }

    const focusDsp = dispatches.find(d => d.status === 'waiting_approval') ?? dispatches.find(d => d.status === 'interrupted')
    const onlyDsp = dispatches.length === 1 ? dispatches[0] : undefined
    const onlyStage = onlyDsp != null && isDispatchRunning(onlyDsp)
      ? ((onlyDsp.steps ?? []).filter(s => s.status === 'running').at(-1) ?? (onlyDsp.steps ?? []).at(-1))?.label
      : undefined
    const topArrival = arrivals[0]
    const pend = proposals.filter(p => p.status === 'pending')
    const topProp = pend.filter(p => p.origin === 'user-explicit').at(-1) ?? pend.at(-1) ?? proposals.at(-1)
    const topConflict = pendingConflicts.find(c => !c.untrusted) ?? pendingConflicts[0]
    const topGrowth = pendingGrowth.at(-1)
    const pillCount = Number(topConflict != null) + Number(dispatches.length > 0) + Number(topArrival != null)
      + Number(topProp != null) + Number(topGrowth != null)
    const dspTxt = focusDsp?.status === 'waiting_approval'
      ? t(`${focusDsp.toDisplayName} 等待确认`, `${focusDsp.toDisplayName} needs approval`)
      : focusDsp?.status === 'interrupted'
        ? t(`后台任务中断：${focusDsp.title}`, `Interrupted: ${focusDsp.title}`)
        : t(`幕僚办理中（${dispatches.length}）${onlyStage ? ` · ${onlyStage}` : ''}`, `Working (${dispatches.length})${onlyStage ? ` · ${onlyStage}` : ''}`)
    const propClip = topProp ? clipText(topProp.bullet, 32) : ''
    const propTxt = topProp
      ? (topProp.status === 'pending'
        ? t(`记住「${propClip}」？`, `Remember "${propClip}"?`)
        : topProp.sourceKind === 'manual_edit'
          ? t(`已修改「${propClip}」`, `Updated "${propClip}"`)
          : t(`已记住「${propClip}」`, `Remembered "${propClip}"`))
      : ''
    const conflictTxt = topConflict ? t(`采纳新约定「${clipText(topConflict.proposedClaim, 24)}」？`, `Adopt "${clipText(topConflict.proposedClaim, 24)}"?`) : ''
    const liveText = topConflict ? t('新的记忆冲突待裁决', 'New memory conflict to review')
      : pend.length > 0 ? t('新的记忆提案待确认', 'New memory proposal to confirm')
        : arrivals.length > 0 ? t('收件箱有新文件', 'New inbox file')
          : topGrowth != null ? t('有新的能力建议', 'New growth proposal')
            : dispatches.length > 0 ? dspTxt : ''

    const pill = (testId: string, mod: '' | 'info' | 'warn' | 'err', title: string | undefined, txtContent: ReactNode, ...tail: ReactNode[]): ReactElement => (
      <span
        data-testid={testId}
        data-dsha-dock-pill="1"
        {...(mod !== '' ? { 'data-dsha-tone': mod } : {})}
        className={cls(styles.dockPill, mod !== '' && DOCK_TONE_CLASS[mod])}
      >
        <span className={styles.dockTxt} title={title}>{txtContent}</span>
        {tailSlots(tail)}
      </span>
    )

    const cnt = (testId: string, text: string): ReactElement => (
      <span data-testid={testId} className={styles.dockCnt}>{text}</span>
    )

    const dBtn = (
      label: string,
      onClick: () => void,
      testId?: string,
      opts?: { ghost?: boolean; aria?: string; dis?: boolean },
    ): ReactElement => (
      <button
        type="button"
        className={cls(sharedStyles.dockBtn, opts?.ghost && sharedStyles.ghost)}
        {...(opts?.dis !== undefined ? { disabled: opts.dis } : {})}
        {...(testId ? { 'data-testid': testId } : {})}
        {...(opts?.aria ? { 'aria-label': opts.aria } : {})}
        onClick={onClick}
      >
        {label}
      </button>
    )

    return (
      <div className={styles.dockBar} data-dsha-dock="1" data-testid="dsha-ambient-dock">
        {liveText !== '' ? <span className={styles.srOnly} role="status" aria-live="polite">{liveText}</span> : null}
        {dockErr ? (
          <span
            data-testid="dsha-dock-error"
            data-dsha-dock-pill="1"
            data-dsha-tone="err"
            data-dsha-err="1"
            className={cls(styles.dockPill, styles.err)}
            role="alert"
          >
            <span className={styles.dockTxt} title={dockErr}>{NIcon('Warning', 14)}{dockErr}</span>
            {dBtn('×', () => { setDockErr(undefined) }, 'dsha-dock-error-close', { ghost: true, aria: t('关闭提示', 'Dismiss') })}
          </span>
        ) : null}
        {pillCount >= 2 ? (
          <div className={styles.dockSummaryRow}>
            <button
              type="button"
              className={styles.dockSummaryBtn}
              data-testid="dsha-dock-summary-toggle"
              aria-expanded={!collapsed}
              onClick={() => { setCollapsed(v => !v) }}
            >
              {collapsed
                ? t(`${pillCount} 项待处理 ▾`, `${pillCount} items ▾`)
                : t(`收起提示（${pillCount}）▴`, `Collapse (${pillCount}) ▴`)}
            </button>
          </div>
        ) : null}
        {!collapsed || pillCount < 2 ? (
          <>
            {topConflict ? pill(
              'dsha-dock-conflict',
              topConflict.untrusted ? 'warn' : 'info',
              `${topConflict.existingClaim} → ${topConflict.proposedClaim}`,
              <>{NIcon(topConflict.untrusted ? 'Warning' : 'Think', 14)}{conflictTxt}</>,
              pendingConflicts.length > 1 ? cnt('dsha-dock-conflict-count', `1/${pendingConflicts.length}`) : null,
              dBtn(topConflict.untrusted ? t('前往核对', 'Review') : t('采纳', 'Accept'), () => {
                if (topConflict.untrusted) {
                  store.requestMemoryFocus({ tab: 'remembered' })
                  openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, setDockErr)
                  return
                }
                run(() => store.resolveConflict(topConflict.id, 'accept_proposed'))
              }, 'dsha-dock-conflict-accept', { dis: busy }),
              dBtn(t('保留原样', 'Keep'), () => { run(() => store.resolveConflict(topConflict.id, 'keep_existing')) }, 'dsha-dock-conflict-keep', { ghost: true, dis: busy }),
            ) : null}
            {dispatches.length > 0 ? pill(
              'dsha-dock-dispatches',
              focusDsp != null ? 'warn' : '',
              dspTxt,
              <>
                <NStateDot state={focusDsp != null ? 'warning' : 'ongoing'} size={focusDsp != null ? 8 : 13} />
                <NTextShimmer active={focusDsp == null}>{dspTxt}</NTextShimmer>
              </>,
              focusDsp != null && dispatches.length > 1 ? cnt('dsha-dock-dispatches-count', `(+${dispatches.length - 1})`) : null,
              focusDsp?.status === 'waiting_approval' && focusDsp.toSessionId ? dBtn(t('去确认', 'Review'), () => { openSpecialistTarget(ctx, focusDsp) }) : null,
              focusDsp?.status === 'interrupted'
                ? dBtn('×', () => { run(() => store.dismissDispatch(focusDsp.dispatchId)) }, 'dsha-dock-dismiss-dispatch', { ghost: true, dis: busy })
                : dBtn(t('详情', 'View'), () => ctx.layout?.selectPanel(CABINET_PANEL_ID), undefined, { ghost: true }),
            ) : null}
            {topArrival ? pill(
              'dsha-dock-inbox',
              '',
              topArrival.fileName,
              <>{NIcon('DeliverDoc', 14)}{topArrival.fileName}</>,
              arrivals.length > 1 ? cnt('dsha-dock-inbox-count', `(+${arrivals.length - 1})`) : null,
              dBtn(inboxDispatchLabel(state, lang), () => {
                run(() => store.inboxOp(topArrival.id, 'dispatch').then((res) => { notifyInboxDispatched(ctx, state, res, activeSid, lang) }))
              }, 'dsha-dock-inbox-dispatch', { dis: busy }),
              dBtn(t('忽略', 'Dismiss'), () => { run(() => store.inboxOp(topArrival.id, 'dismiss')) }, 'dsha-dock-inbox-dismiss', { ghost: true, dis: busy }),
            ) : null}
            {topProp ? pill(
              'dsha-dock-memory',
              topProp.status === 'pending' ? 'info' : '',
              topProp.bullet,
              <>{topProp.status === 'pending' ? NIcon('Think', 14) : NIcon('Check', 14)}{propTxt}</>,
              topProp.status === 'pending' && pend.length > 1 ? cnt('dsha-dock-memory-count', `1/${pend.length}`) : null,
              topProp.status === 'pending' ? dBtn(
                topProp.untrustedContext || topProp.confidentialContext === true ? t('前往核对', 'Review') : t('确认', 'Confirm'),
                () => {
                  if (topProp.untrustedContext || topProp.confidentialContext === true) {
                    store.requestMemoryFocus({ tab: 'remembered' })
                    openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, setDockErr)
                    return
                  }
                  const propKey = dismissKey(activeSid, topProp.id)
                  run(() => store.resolveMemoryProposal(topProp.id, 'confirm').then((r) => {
                    if (r.conflictQueued) throw new Error(t('已冻结为记忆冲突，尚未写入。', 'Frozen as a memory conflict; nothing was written.'))
                    confirmedInDock.add(propKey)
                    while (confirmedInDock.size > 200) {
                      const oldest = confirmedInDock.values().next().value
                      if (oldest === undefined) break
                      confirmedInDock.delete(oldest)
                    }
                  }))
                },
                'dsha-dock-mem-confirm',
                { dis: busy },
              ) : null,
              topProp.status === 'pending' ? dBtn(t('忽略', 'Ignore'), () => { run(() => store.resolveMemoryProposal(topProp.id, 'dismiss')) }, 'dsha-dock-mem-dismiss', { ghost: true, dis: busy }) : null,
              topProp.status === 'applied'
                ? dBtn(t('为什么', 'Why'), () => {
                  store.requestMemoryFocus({ tab: 'remembered' })
                  ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID)
                }, 'dsha-dock-mem-why', { ghost: true, dis: busy })
                : null,
              topProp.status === 'applied' ? dBtn(revertArm === topProp.id ? t('再次点击确认撤回', 'Click again to undo') : t('撤回', 'Undo'), () => {
                if (revertArm !== topProp.id) {
                  setRevertArm(topProp.id)
                  toastWarn(t('撤回会删除已写入的记忆；再次点击确认。', 'Undo removes the written memory; click again to confirm.'))
                  return
                }
                setRevertArm(undefined)
                run(() => store.resolveMemoryProposal(topProp.id, 'revert'))
              }, 'dsha-dock-mem-revert', { ghost: true, dis: busy }) : null,
              topProp.status === 'applied'
                ? dBtn('×', () => {
                  const k = dismissKey(activeSid, topProp.id)
                  dismissedApplied.add(k)
                  confirmedInDock.delete(k)
                  if (dismissedApplied.size > 200) dismissedApplied.clear()
                  bumpSeen(n => n + 1)
                }, 'dsha-dock-mem-dismiss-applied', { ghost: true, aria: t('关闭提示', 'Dismiss') })
                : null,
            ) : null}
            {topGrowth ? pill(
              'dsha-dock-growth',
              topGrowth.untrustedContext || topGrowth.confidentialContext === true ? 'warn' : 'info',
              topGrowth.summary,
              <>{NIcon('Think', 14)}{t(`能力建议「${clipText(topGrowth.title, 24)}」`, `Growth draft "${clipText(topGrowth.title, 24)}"`)}</>,
              pendingGrowth.length > 1 ? cnt('dsha-dock-growth-count', `1/${pendingGrowth.length}`) : null,
              dBtn(
                topGrowth.untrustedContext || topGrowth.confidentialContext === true
                  ? t('前往核对', 'Review')
                  : topGrowth.kind === 'prune' && pruneArm === topGrowth.id
                    ? t('再次点击确认删除', 'Click again to delete')
                    : t('批准', 'Approve'),
                () => {
                  if (topGrowth.untrustedContext || topGrowth.confidentialContext === true) {
                    store.requestMemoryFocus({ tab: 'remembered' })
                    openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, setDockErr)
                    return
                  }
                  if (topGrowth.kind === 'prune' && pruneArm !== topGrowth.id) {
                    setPruneArm(topGrowth.id)
                    toastWarn(
                      t(`「${topGrowth.title}」将被退役并删除技能文件；再次点击确认。`, `"${topGrowth.title}" will be retired and deleted; click again to confirm.`),
                      { holdMs: 4200 },
                    )
                    return
                  }
                  setPruneArm(undefined)
                  run(() => store.growthOp({ action: 'resolve', id: topGrowth.id, decision: 'confirm' }))
                },
                'dsha-dock-growth-confirm',
                { dis: busy },
              ),
              dBtn(t('忽略', 'Dismiss'), () => { run(() => store.growthOp({ action: 'resolve', id: topGrowth.id, decision: 'dismiss' })) }, 'dsha-dock-growth-dismiss', { ghost: true, dis: busy }),
            ) : null}
          </>
        ) : null}
      </div>
    )
  }
}

export function registerAmbientDock(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: ambient dock', slots => [
    slots.inject('conversation.input.dock', () =>
      slots.register({ name: 'conversation.input.dock', id: 'dsh-smart-assistant.ambient-dock', order: 20 }, createAmbientDock(ctx, store))),
  ])
}
