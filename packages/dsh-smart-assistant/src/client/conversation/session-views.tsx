/** V3.5 Green Box 2 (`conversation.view`): per-session companion tabs `进展与成果` and `TA 记得的`. */
import type { SeatSpec } from '../../core/types.ts'
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  findPrimarySeat, findSeatBySession, isPrimarySurfaceSession, pendingOf,
  scopeDeliverablesForSession, scopeSessionContext, useCabinetState, type CabinetClientStore,
} from '../contract/api'
import {
  archiveMatterWithToast, clearanceLabel, deliverableOrFallback, flattenSchedules, fmtScheduleAt,
  injectSlots, loadFilesMap, matterDeliverableDirs, matterView, openUntrustedConflict,
  renderCommitmentList, renderConflictDiffCard, renderDeliverableCard, renderDispatchActions,
  renderMatterPendingBlock, renderProposalsCard, renderReadableBullets, tierBadge, tierLabel,
} from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, tr, useT } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID, CABINET_MEMORY_VIEW_ID, CABINET_PROGRESS_VIEW_ID } from '../contract/ids'
import { openDeliverableInReader } from '../contract/navigation'
import { cabBetween as between, cabMuted as muted, cabRow as row, cabStack as stack, cabTag, cls, rdrBtn as rBtn, smBtn, tailSlots, useBusyLock } from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import styles from './conversation.module.css'
import { ViewFooter, type CompanionViewProps } from './view-footer'

export { CABINET_MEMORY_VIEW_ID, CABINET_PROGRESS_VIEW_ID }

const BOUNDARY_SUMMARY: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  'cabinet-sealed': [
    '物理断网隔离：不能访问公网、无通用命令行，只访问干净工作台与显式授权目录，确保私密财务与经营数据绝不外泄。',
    'Physically offline sealed tier: no web access or shell; reads only the clean desk and explicitly authorized folders.',
  ],
  'cabinet-external': [
    '公网情报隔离：可搜索公开网络资料，物理禁止读取机密目录与执行命令行，所有外部信息均按不可信数据隔离处理。',
    'External web-research tier: searches public web; physically blocked from confidential folders and shell execution.',
  ],
}

const plainBoundarySummary = (seat: SeatSpec, lang: 'zh' | 'en'): string => {
  const pair = BOUNDARY_SUMMARY[seat.preset]
    ?? (['综合协调档：可维护长期记忆与日程，并按需单跳请托后台隔离专席并行处理重活。', 'General coordination tier: manages long-term memory and schedules, and delegates heavy work single-hop to isolated specialists.'] as const)
  return tr(pair[0], pair[1], lang)
}

export const cleanPreview = (raw: string): string => {
  const flat = raw.replace(/```[\s\S]*?```/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)?/g, '$1').replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, ' ').replace(/[|*`#>]+/g, ' ').replace(/\s+/g, ' ').trim()
  return flat.length > 180 ? `${flat.slice(0, 180).replace(/[\s,，、;；:：.。]+$/u, '')}…` : flat
}

function useCompanionTopAnchor(sessionId?: string): { ref: (node: HTMLElement | null) => void } {
  const nodeRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const node = nodeRef.current
    if (node === null) return undefined
    const toTop = (): void => {
      if (typeof getComputedStyle !== 'function') return
      for (let el: HTMLElement | null = node; el !== null; el = el.parentElement) {
        const ov = getComputedStyle(el).overflowY
        if (ov === 'auto' || ov === 'scroll') { el.scrollTop = 0; return }
      }
    }
    toTop()
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(toTop) : undefined
    return () => { if (raf != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf) }
  }, [sessionId])
  return { ref: (node) => { nodeRef.current = node } }
}

const mvCard = (testId: string, ...children: ReactNode[]): ReactElement => (
  <div className={sharedStyles.cabCard} data-dsha-cab-card="1" data-testid={testId}>{tailSlots(children)}</div>
)

const DISPATCH_BADGE: Readonly<Record<string, readonly [cls: '' | 'ok' | 'warn' | 'err' | 'run', zh: string, en: string]>> = {
  queued: ['warn', '排队中', 'Queued'],
  running: ['run', '办理中', 'Working'],
  waiting_approval: ['warn', '待你确认', 'Needs approval'],
  interrupted: ['warn', '已中断', 'Interrupted'],
  error: ['err', '失败', 'Failed'],
  done: ['ok', '已完成', 'Done'],
}

export function createProgressView(ctx: ClientContext, store: CabinetClientStore): (props: CompanionViewProps) => ReactElement {
  return function CabinetProgressView({ sessionId, openView }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const topAnchor = useCompanionTopAnchor(sessionId)
    const [commitments, setCommitments] = useState('')
    const [busy, lock] = useBusyLock()
    const [err, setErr] = useState<string>()
    const [pendingAnswers, setPendingAnswers] = useState<Readonly<Record<string, string>>>({})

    const refreshCommitments = useCallback((isMounted: () => boolean = () => true): void => {
      void store.readFile('shared/commitments.md').then((r) => { if (isMounted()) setCommitments(r.content) }, (e: unknown) => { if (isMounted()) setErr(fmtErr(e, lang)) })
    }, [lang])

    useEffect(() => {
      let off = false
      setErr(undefined)
      void store.refresh(true)
      refreshCommitments(() => !off)
      return () => { off = true }
    }, [sessionId, refreshCommitments])

    const activeSid = sessionId ?? findPrimarySeat(state)?.currentSessionId
    const { currentMatter, isLobbyMain, specialistSeat, isEphemeral, dispatches } = scopeSessionContext(state, activeSid)
    const activeMatters = (state.matters ?? []).filter(m => m.status !== 'archived')
    const arrivals = isLobbyMain ? (state.inboxArrivals ?? []) : []
    const boardDelivDirs = isLobbyMain ? new Set(activeMatters.flatMap(m => matterDeliverableDirs(state, m))) : undefined
    const deliverables = scopeDeliverablesForSession(state, activeSid, boardDelivDirs)
    const schedules = isLobbyMain ? flattenSchedules(state) : specialistSeat != null
      ? (state.schedulesBySeat[specialistSeat.id] ?? [])
        .map(s => ({ ...s, seatId: specialistSeat.id, seatName: specialistSeat.displayName }))
      : []
    const showCommitmentsCard = isLobbyMain || schedules.length > 0
    const run = (work: Promise<unknown>): void => {
      lock(() => {
        setErr(undefined)
        return work.catch((e: unknown) => { setErr(fmtErr(e, lang)) })
      })
    }
    const openDeliverable = (dir: string, title: string, authorLabel?: string): void => {
      const sid = activeSid ?? currentMatter?.sessionId
      if (sid != null) openDeliverableInReader(ctx, sid, { dir, title, ...(authorLabel ? { authorLabel } : {}) })
    }
    const renderDelivGrid = (
      items: readonly ReturnType<typeof deliverableOrFallback>[],
      testIdFn: (dir: string) => string,
      fallbackSid?: string,
    ): ReactElement => (
      <div className={sharedStyles.fileGrid} data-dsha-file-grid="1">
        {items.map(item =>
          renderDeliverableCard(item, {
            testId: testIdFn(item.dir),
            lang,
            disabled: activeSid == null && fallbackSid == null,
            onOpen: () => { openDeliverable(item.dir, item.title, item.authorLabel) },
          }))}
      </div>
    )

    if (isEphemeral) {
      return (
        <div className={sharedStyles.viewWrap} data-dsha-view="1" ref={topAnchor.ref} data-testid="dsha-view-progress">
          {mvCard(
            'dsha-view-ephemeral',
            <strong>{t('临时对话（独立不入卷宗）', 'Temporary chat (isolated)')}</strong>,
            muted(
              t('这是独立发起的临时对话，不读取也不展示工作台机密交付、全局收件箱或主理人日程待办。需要协同幕僚或沉淀成果时，请切回「客厅」或开启具体事项。',
                'Isolated temporary chat. Confidential deliverables, desk inbox and standing schedules are hidden here; switch to Lobby or a Matter to work with your cabinet.'),
            ),
          )}
          <ViewFooter ctx={ctx} sessionId={sessionId} openView={openView} />
        </div>
      )
    }

    return (
      <div className={sharedStyles.viewWrap} data-dsha-view="1" ref={topAnchor.ref} data-testid="dsha-view-progress">
        {err ? <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-dsha-err="1">{err}</div> : null}
        {state.reconcileError != null ? <div className={cls(sharedStyles.cabNotice, sharedStyles.warn)} role="status" data-testid="dsha-view-reconcile-error">
          <span>{t('事项状态复核失败，部分状态可能不是最新。', 'Matter status reconciliation failed; some states may be stale.')}</span>
        </div> : null}
        {state.error != null ? <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-view-state-error">
          <span>{t('看板数据加载失败，当前显示的是上次成功加载的内容。', 'Could not refresh cabinet data; showing the last successful load.')}</span>
          {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() }, { key: 'state-retry' })}
        </div> : null}
        {currentMatter != null ? (() => {
          const mv = matterView(currentMatter, lang)
          return mvCard(
            'dsha-view-matter-scope',
            row([
              <strong key="t">{currentMatter.title}</strong>,
              <span key="c">{cabTag(mv.label, mv.cls)}</span>,
            ]),
            muted(currentMatter.summary ?? t('仅展示本事项的幕僚进展与成果，与其他事项互不干扰。', 'Scoped strictly to this matter.')),
            renderMatterPendingBlock({ store, matter: currentMatter, lang, busy, answers: pendingAnswers, setAnswers: setPendingAnswers, testIdPrefix: 'dsha-view', run }),
          )
        })() : null}
        {isLobbyMain && activeMatters.length > 0 ? mvCard(
          'dsha-view-matters-board',
          between([
            <strong key="t">{t(`手头的事（${activeMatters.length}）`, `Active Matters (${activeMatters.length})`)}</strong>,
            <span key="m" className={sharedStyles.viewMuted}>{t('每件事独立跟进，不串台', 'Each matter runs in its own thread')}</span>,
          ]),
          stack(activeMatters.map((m) => {
            const mv = matterView(m, lang)
            const dirs = matterDeliverableDirs(state, m)
            return (
              <div key={m.matterId} className={sharedStyles.viewItem} data-dsha-view-item="1" data-testid={`dsha-board-matter-${m.matterId}`}>
                {between([
                  row([
                    <span key="md" className={sharedStyles.matterDot}>{t('事', 'M')}</span>,
                    <strong key="t">{m.title}</strong>,
                    <span key="tg">{cabTag(mv.label, mv.cls)}</span>,
                    dirs.length > 0 ? <span key="dl">{cabTag(t(`📎 ${dirs.length} 份`, `📎 ${dirs.length}`), 'ok')}</span> : null,
                  ], { key: 'l' }),
                  row([
                    rBtn(
                      t('展开卷宗 →', 'Open →'),
                      () => { void ctx.uiWorkspace?.openSession(m.sessionId) },
                      { key: 'open', pri: true, testId: `dsha-board-open-${m.matterId}` },
                    ),
                    rBtn(t('办完归档', 'Archive'), () => { lock(() => archiveMatterWithToast(ctx, store, m, lang, false)) }, { key: 'archive', disabled: busy, testId: `dsha-board-close-${m.matterId}` }),
                  ], { key: 'r' }),
                ])}
                {m.summary ? muted(m.summary) : null}
                {dirs.length > 0 ? renderDelivGrid(dirs.map(dir => deliverableOrFallback(state, dir)), dir => `dsha-board-deliv-${m.matterId}-${dir}`, m.sessionId) : null}
                {renderMatterPendingBlock({ store, matter: m, lang, busy, answers: pendingAnswers, setAnswers: setPendingAnswers, testIdPrefix: 'dsha-board', run })}
              </div>
            )
          })),
        ) : null}
        {mvCard(
          'dsha-handoff-rail',
          between([
            <strong key="t">
              {currentMatter != null
                ? t(`本专项幕僚协作记录（${dispatches.length}）`, `Matter Handoffs (${dispatches.length})`)
                : t(`幕僚协作记录（${dispatches.length}）`, `Specialist Handoffs (${dispatches.length})`)}
            </strong>,
            rBtn(t('刷新', 'Refresh'), () => { void store.refresh(); if (isLobbyMain) refreshCommitments() }, { key: 'refresh' }),
          ]),
          !dispatches.length ? muted(t('当前没有幕僚协同任务；在输入框点将或交给主理人重活时，这里会实时展开协同交接轨。', 'No specialist handoffs yet.'))
            : stack(dispatches.map((d) => {
              const [dCls, dZh, dEn] = DISPATCH_BADGE[d.status] ?? (['warn', '状态未知', 'Unknown'] as const)
              return (
                <div key={d.dispatchId} className={sharedStyles.viewItem} data-dsha-view-item="1" data-testid={`dsha-view-dispatch-${d.dispatchId}`}>
                  {between([
                    row([
                      <strong key="t">{`${d.toDisplayName} · ${d.title}`}</strong>,
                      <span key="tb">{cabTag(tierBadge(d.toPreset ?? state.manifest.seats.find(s => s.id === d.toSeatId)?.preset, lang))}</span>,
                      d.taintProvenance === 'web-tainted' ? <span key="wt">{cabTag(t('🌐 外部来源', '🌐 Web'), 'warn')}</span> : null,
                    ], { key: 'l' }),
                    <span key="s">{cabTag(t(dZh, dEn), dCls)}</span>,
                  ])}
                  {d.steps && d.steps.length > 0 ? (
                    <div className={styles.handoffSteps} data-testid={`dsha-handoff-steps-${d.dispatchId}`}>
                      {d.steps.map((s, idx) => (
                        <span
                          key={String(idx)}
                          className={cls(styles.stepPill, styles[s.status])}
                        >
                          {`${s.status === 'done' ? '✓' : s.status === 'warn' ? '⚠' : '◉'} ${s.label}`}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {d.replyPreview ? muted(cleanPreview(d.replyPreview)) : null}
                  {row([
                    ...renderDispatchActions(ctx, state, d, {
                      activeSid,
                      lang,
                      pri: true,
                      includeApprovalLabel: true,
                      inspectTestId: `dsha-rail-inspect-${d.dispatchId}`,
                      readerTestId: 'dsha-rail-open-deliverable',
                    }),
                    d.status === 'interrupted'
                      ? rBtn(t('已知悉', 'Dismiss'), () => { run(store.dismissDispatch(d.dispatchId)) }, { key: 'ack', disabled: busy })
                      : null,
                  ])}
                </div>
              )
            })),
        )}
        {arrivals.length > 0 ? mvCard(
          'dsha-view-inbox',
          <strong>{t(`桌台收件箱待拆解（${arrivals.length}）`, `Desk Inbox (${arrivals.length})`)}</strong>,
          stack(arrivals.map(a =>
            row([
              <span key="fn">{`📥 ${a.fileName}`}</span>,
              row([
                rBtn(t('交给主理人拆解', 'Analyze'), () => { run(store.inboxOp(a.id, 'dispatch')) }, { key: 'analyze', pri: true, disabled: busy }),
                rBtn(t('忽略', 'Dismiss'), () => { run(store.inboxOp(a.id, 'dismiss')) }, { key: 'dismiss', disabled: busy }),
              ], { key: 'acts' }),
            ], { key: a.id, style: { justifyContent: 'space-between' } }))),
        ) : null}
        {isLobbyMain && !deliverables.length && (boardDelivDirs?.size ?? 0) > 0 ? mvCard(
          'dsha-view-deliverables-link',
          between([
            <span key="m" className={sharedStyles.viewMuted}>
              {t('以上事项成果与全部正式交付物已集中归档在左栏「记忆与成果」与右栏「成果速览」。', 'All matter deliverables are available in Memory & Vault and the right-sidebar overview.')}
            </span>,
            rBtn(t('前往「记忆与成果」', 'Open Memory & Vault'), () => ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID), { key: 'open' }),
          ]),
        ) : mvCard(
          'dsha-view-deliverables',
          <strong>{t(`成果与正式文档（${deliverables.length}）`, `Deliverables (${deliverables.length})`)}</strong>,
          !deliverables.length
            ? muted(currentMatter != null
              ? t('本专项暂未生成正式交付文档；生成后会仅归集在这里，不与其他事项混淆。', 'No formal deliverables in this matter yet.')
              : t('工作台暂无正式交付文档；需要成文方案或财务核验包时，产出会汇总在这里。', 'No formal deliverables yet.'))
            : renderDelivGrid(deliverables, dir => `dsha-view-deliv-${dir}`),
        )}
        {showCommitmentsCard ? mvCard(
          'dsha-view-commitments',
          <strong>{t('承诺待办与日程提醒', 'Commitments & Schedules')}</strong>,
          state.schedulesError === true
            ? <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-view-schedules-error">
              <span>{t('日程提醒加载失败，当前列表可能不完整。', 'Schedules failed to load; this list may be incomplete.')}</span>
              {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() }, { key: 'sched-retry' })}
            </div>
            : null,
          schedules.length > 0
            ? row(schedules.slice(0, 6).map(s => cabTag(`🕒 ${s.title}${s.scheduledAt ? ` (${fmtScheduleAt(s.scheduledAt)})` : ''}`, '', { key: s.id })))
            : null,
          isLobbyMain ? renderCommitmentList(commitments, t('暂无待跟踪的承诺事项。', 'No open commitments yet.'), lang, 12) : null,
        ) : null}
        <ViewFooter ctx={ctx} sessionId={sessionId} openView={openView} />
      </div>
    )
  }
}

export function createMemoryView(ctx: ClientContext, store: CabinetClientStore): (props: CompanionViewProps) => ReactElement {
  return function CabinetMemoryView({ sessionId, openView }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const topAnchor = useCompanionTopAnchor(sessionId)
    const [files, setFiles] = useState<Readonly<Record<string, string>>>({})
    const [busy, setBusy] = useState(false)
    const busyRef = useRef(false)
    const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'err' }>()
    useEffect(() => { setNotice(undefined) }, [sessionId])

    const primary = findPrimarySeat(state)
    const seat = sessionId ? findSeatBySession(state, sessionId) : undefined
    const isPrimary = isPrimarySurfaceSession(state, sessionId)
    const effectiveSeat = isPrimary ? primary : seat
    const keysToLoad = isPrimary && primary != null
      ? ['USER.md', 'shared/MEMORY.md', `advisors/${primary.id}/MEMORY.md`]
      : (effectiveSeat != null ? [`advisors/${effectiveSeat.id}/MEMORY.md`] : [])
    const proposalSig = (state.memoryProposals ?? []).map(p => `${p.id}:${p.status}`).join(',')
    const conflictSig = state.conflicts.map(c => `${c.id}:${c.status}`).join(',')
    const keysSig = keysToLoad.join('|')
    useEffect(() => {
      if (keysSig === '') return undefined
      const keys = keysSig.split('|')
      let off = false
      void loadFilesMap(store, keys).then((map) => { if (!off) setFiles(map) }, (e: unknown) => { if (!off) setNotice({ text: fmtErr(e, lang), tone: 'err' }) })
      return () => { off = true }
    }, [keysSig, state.manifest.revision, conflictSig, proposalSig, lang])

    const run = (work: Promise<unknown>, okMsg: string): void => {
      if (busyRef.current) return
      busyRef.current = true
      setBusy(true)
      setNotice(undefined)
      void work
        .then(
          () => {
            setNotice({ text: okMsg, tone: 'ok' })
            return loadFilesMap(store, keysToLoad).then(setFiles).catch((e: unknown) => { setNotice({ text: fmtErr(e, lang), tone: 'err' }) })
          },
          (e: unknown) => { setNotice({ text: fmtErr(e, lang), tone: 'err' }) },
        )
        .finally(() => { busyRef.current = false; setBusy(false) })
    }

    const priSid = primary?.currentSessionId
    if (effectiveSeat == null) {
      return (
        <div className={sharedStyles.viewWrap} data-dsha-view="1" data-testid="dsha-view-memory-ephemeral">
          <div className={sharedStyles.cabCard} data-dsha-cab-card="1">
            <strong>{t('临时自由对话', 'Ephemeral Ad-Hoc Chat')}</strong>
            {muted(t('当前会话不读取也不写入你的长期记忆与偏好；如需连贯上下文和后台幕僚协同，请回到你的私人主理人。', 'This temporary chat does not read or write your long-term memory. Return to your Personal Assistant for continuity.'))}
            {primary != null && priSid != null
              ? rBtn(
                t(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`),
                () => { void ctx.uiWorkspace?.openSession(priSid) },
                { pri: true },
              )
              : null}
          </div>
          <ViewFooter ctx={ctx} sessionId={sessionId} openView={openView} />
        </div>
      )
    }

    const pendingConflicts = pendingOf(state.conflicts)
    const pendingProposals = pendingOf(state.memoryProposals)
    return (
      <div className={sharedStyles.viewWrap} data-dsha-view="1" ref={topAnchor.ref} data-testid="dsha-view-memory">
        {notice ? (
          <div
            data-testid="dsha-view-memory-notice"
            {...(notice.tone === 'err' ? { 'data-dsha-err': '1' } : {})}
            className={cls(sharedStyles.cabNotice, sharedStyles[notice.tone])}
          >
            {notice.text}
          </div>
        ) : null}
        {isPrimary && pendingConflicts.length > 0 ? mvCard(
          'dsha-view-conflicts',
          <strong>{t(`⚖️ 待你裁决的记忆冲突（${pendingConflicts.length}）`, `⚖️ Memory Conflicts (${pendingConflicts.length})`)}</strong>,
          stack(pendingConflicts.map(c => renderConflictDiffCard(c, {
            testIdPrefix: 'dsha-view-conflict',
            busy,
            lang,
            ...(c.untrusted ? { acceptLabel: t('前往「记忆与成果」核对', 'Review in Memory & Vault') } : {}),
            onAccept: () => {
              if (c.untrusted) { openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, (text) => { setNotice({ text, tone: 'err' }) }); return }
              run(store.resolveConflict(c.id, 'accept_proposed'), t('已采纳新规矩并落盘生效。', 'Accepted and saved.'))
            },
            onKeep: () => { run(store.resolveConflict(c.id, 'keep_existing'), t('已保留原规矩。', 'Kept existing.')) },
          }))),
        ) : null}
        {isPrimary ? renderProposalsCard(pendingProposals, {
          testId: 'dsha-view-proposals',
          busy,
          lang,
          onConfirm: (id) => {
            const proposal = (state.memoryProposals ?? []).find(p => p.id === id)
            if (proposal?.untrustedContext === true) { openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, (text) => { setNotice({ text, tone: 'err' }) }); return }
            run(store.resolveMemoryProposal(id, 'confirm').then((r) => { if (r.conflictQueued) throw new Error(t('已冻结为记忆冲突，尚未写入。', 'Frozen as a memory conflict; nothing was written.')) }), t('已记住。', 'Saved.'))
          },
          onDismiss: (id) => { run(store.resolveMemoryProposal(id, 'dismiss'), t('已忽略。', 'Dismissed.')) },
        }) : null}
        {!isPrimary ? mvCard(
          'dsha-view-safety-boundary',
          between([
            <strong key="t">{`${effectiveSeat.displayName} · ${t('安全与权限边界', 'Safety Boundary')}`}</strong>,
            <span key="tg">{cabTag(`${tierLabel(effectiveSeat.preset, lang)} · ${clearanceLabel(effectiveSeat.clearance, lang)}`, 'ok')}</span>,
          ]),
          <div style={{ fontSize: '12.5px' }}>{plainBoundarySummary(effectiveSeat, lang)}</div>,
          muted(effectiveSeat.authorizedDirs.length > 0
            ? t(`显式授权目录：${effectiveSeat.authorizedDirs.map(d => `${d.path} (${d.mode === 'read-write' ? t('读写', 'read-write') : t('只读', 'read')})`).join('；')}`,
              `Authorized dirs: ${effectiveSeat.authorizedDirs.map(d => d.path).join(', ')}`)
            : t('显式授权目录：仅干净工作台（无额外外部目录权限）。', 'Authorized dirs: clean desk only.')),
        ) : null}
        {isPrimary ? mvCard(
          'dsha-view-user-profile',
          between([
            <strong key="t">{t('我的画像与偏好', 'About Me & Preferences')}</strong>,
            rBtn(t('编辑档案', 'Edit'), () => ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID), { key: 'edit' }),
          ]),
          renderReadableBullets(files['USER.md'] ?? '', t('还没有记录你的偏好；对话里直接说「记住：…」即可自动保存。', 'No preferences saved yet.'), 12, lang),
        ) : null}
        {isPrimary ? mvCard(
          'dsha-view-shared-memory',
          <strong>{t('跨幕僚共享背景', 'Shared Background')}</strong>,
          renderReadableBullets(files['shared/MEMORY.md'] ?? '', t('暂无跨幕僚共享记录。', 'No shared notes yet.'), 12, lang),
        ) : null}
        {mvCard(
          'dsha-view-seat-memory',
          <strong>{t(`${effectiveSeat.displayName} 记住的要点`, `${effectiveSeat.displayName} Memory`)}</strong>,
          renderReadableBullets(files[`advisors/${effectiveSeat.id}/MEMORY.md`] ?? '', t('这位顾问目前还没有沉淀专项记忆。', 'No advisor-specific notes yet.'), 12, lang),
        )}
        <ViewFooter ctx={ctx} sessionId={sessionId} openView={openView} />
      </div>
    )
  }
}

export function registerSessionViews(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: conversation companion views', slots => [
    slots.inject('conversation.view', () =>
      slots.register({ name: 'conversation.view', id: CABINET_PROGRESS_VIEW_ID, order: 10, label: () => tr('进展与成果', 'Progress & Files') }, createProgressView(ctx, store) as never)),
    slots.inject('conversation.view', () =>
      slots.register({ name: 'conversation.view', id: CABINET_MEMORY_VIEW_ID, order: 20, label: () => tr('TA 记得的', 'Memory & Rules') }, createMemoryView(ctx, store) as never)),
  ])
}
