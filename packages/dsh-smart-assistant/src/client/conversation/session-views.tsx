/** V3.5 Green Box 2 (`conversation.view`): per-session companion tab `进展与成果`. */
import type { SeatSpec } from '../../core/types.ts'
import { closesMarkdownFence, openMarkdownFence, type MarkdownFence } from '../../shared/markdown-scan.ts'
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  findPrimarySeat, projectSchedulesState, scopeDeliverablesForSession, scopeSessionContext,
  scopeSpecialistDeliverables, useCabinetState, type CabinetClientStore, type SpecialistScopedDeliverable,
} from '../contract/api'
import {
  CommitmentLedgerSection, archiveMatterWithToast, clearanceLabel, deliverableOrFallback, flattenSchedules,
  fmtScheduleAt, inboxDispatchLabel, injectSlots, matterDeliverableDirs, matterView,
  notifyInboxDispatched, renderDeliverableCard, renderDispatchActions, renderMatterPendingBlock,
  renderSpecialistDeliverableCard, seatBadge, seatInk, tierBadge, tierLabel,
} from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, tr, useT } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID, CABINET_PROGRESS_VIEW_ID } from '../contract/ids'
import { openDeliverableInReader, openSeatDirectAndClose, openSessionAndClose, openSubagentPreview } from '../contract/navigation'
import { cabBetween as between, cabMuted as muted, cabRow as row, cabStack as stack, cabTag, cls, keyed, rdrBtn as rBtn, smBtn, tailSlots, toastOk, useBusyLock } from '../contract/primitives'
import {
  buildMatterParticipants, buildRoleEngagements, useNativeBoardContext,
} from '../contract/role-projection'
import sharedStyles from '../contract/shared.module.css'
import styles from './conversation.module.css'
import { ViewFooter, type CompanionViewProps } from './view-footer'

export { CABINET_PROGRESS_VIEW_ID }

const DISPATCH_STEP_CLASS = {
  done: styles.done,
  running: styles.running,
  warn: styles.warn,
} as const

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
    ?? (seat.canDispatch
      ? (['综合协调档：可维护长期记忆与日程，并按需单跳请托后台隔离专席并行处理重点事项。', 'General coordination tier: manages long-term memory and schedules, and delegates complex work single-hop to isolated specialists.'] as const)
      : (['综合辅助专席：可读写干净工作台、管理承诺与日程，不跨席委派任务。', 'Dedicated assistant seat: works on the clean desk, commitments, and schedules without cross-seat delegation.'] as const))
  return tr(pair[0], pair[1], lang)
}

export const cleanPreview = (raw: string): string => {
  // Strip fenced blocks (keeping 4-space indented prose) plus inline triple-backtick spans.
  const kept: string[] = []
  let fence: MarkdownFence | undefined
  for (const line of raw.split(/\r?\n/u)) {
    if (fence !== undefined) {
      if (closesMarkdownFence(line, fence)) fence = undefined
      continue
    }
    const opened = openMarkdownFence(line)
    if (opened !== undefined) {
      fence = opened
      continue
    }
    kept.push(line)
  }
  const withoutInlineFences = kept.join('\n').replace(/(`{3,}|~{3,})[\s\S]*?\1/gu, ' ')
  const flat = withoutInlineFences
    .replace(/\[([^\]]*)\]\([^)]*\)?/g, '$1')
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, ' ')
    .replace(/[|*`#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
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
  return function CabinetProgressView({ sessionId, useSessions, useSessionStatus, useWorkspaces }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const { sessionsById, statusMap, archivedSet } = useNativeBoardContext({ useSessions, useSessionStatus, useWorkspaces })
    const topAnchor = useCompanionTopAnchor(sessionId)
    const [commitments, setCommitments] = useState('')
    const [commitmentsLoaded, setCommitmentsLoaded] = useState(false)
    const [commitmentsFailed, setCommitmentsFailed] = useState(false)
    const [commitmentsErr, setCommitmentsErr] = useState<string>()
    const commitmentsSeqRef = useRef(0)
    const [busy, lock] = useBusyLock()
    const [err, setErr] = useState<string>()
    const [pendingAnswers, setPendingAnswers] = useState<Readonly<Record<string, string>>>({})
    const [showArchivedDelivs, setShowArchivedDelivs] = useState(false)

    const refreshCommitments = useCallback((isMounted: () => boolean = () => true): void => {
      const seq = ++commitmentsSeqRef.current
      void store.readFile('shared/commitments.md').then((r) => {
        if (!isMounted() || seq !== commitmentsSeqRef.current) return
        setCommitmentsErr(undefined)
        setCommitmentsFailed(false)
        setCommitmentsLoaded(true)
        if (typeof r.content === 'string') setCommitments(r.content)
      }, (e: unknown) => {
        if (!isMounted() || seq !== commitmentsSeqRef.current) return
        setCommitmentsErr(fmtErr(e, lang))
        setCommitmentsFailed(true)
        setCommitmentsLoaded(true)
      })
    }, [lang])

    useEffect(() => {
      let off = false
      setErr(undefined)
      setCommitmentsLoaded(false)
      setCommitmentsFailed(false)
      setCommitmentsErr(undefined)
      void store.refresh(true)
      refreshCommitments(() => !off)
      return () => { off = true }
    }, [sessionId, refreshCommitments])

    const activeSid = sessionId ?? findPrimarySeat(state)?.currentSessionId
    const { currentMatter, isLobbyMain, specialistSeat, isEphemeral, dispatches } = scopeSessionContext(state, activeSid)
    const activeMatters = (state.matters ?? []).filter(m => m.status !== 'archived')
    const arrivals = isLobbyMain ? (state.inboxArrivals ?? []) : []
    const boardDelivDirs = isLobbyMain ? new Set(activeMatters.flatMap(m => matterDeliverableDirs(state, m))) : undefined
    const specialistScoped = specialistSeat != null ? scopeSpecialistDeliverables(state, specialistSeat, activeSid) : undefined
    const deliverables = specialistScoped != null
      ? specialistScoped.active.map(e => e.item)
      : scopeDeliverablesForSession(state, activeSid, boardDelivDirs)
    const archivedDelivEntries = specialistScoped?.archived ?? []
    const totalDeliverableCount = deliverables.length + archivedDelivEntries.length
    const schedules = isLobbyMain ? flattenSchedules(state) : specialistSeat != null
      ? (state.schedulesBySeat[specialistSeat.id] ?? [])
        .map(s => ({ ...s, seatId: specialistSeat.id, seatName: specialistSeat.displayName }))
      : []
    const isTopic = currentMatter == null
      && specialistSeat == null
      && activeSid != null
      && (state.primaryTopicSessionIds?.includes(activeSid) ?? false)
    const showCommitmentsCard = isLobbyMain || currentMatter != null || isTopic || schedules.length > 0
    const goldenDirs = new Set((state.growthTelemetry?.goldenDeliverables ?? []).map(g => g.dir))
    const matterParticipants = currentMatter != null
      ? buildMatterParticipants(state, currentMatter, statusMap, sessionsById, archivedSet)
      : []
    const roleEngagements = specialistSeat != null
      ? buildRoleEngagements(state, specialistSeat.id, statusMap, sessionsById, archivedSet).filter(e => e.status !== 'archived')
      : []
    const roleStatusTag = (status: 'waiting' | 'running' | 'ready' | 'archived'): ReactElement =>
      status === 'waiting' ? cabTag(t('待你确认', 'Needs review'), 'warn')
        : status === 'running' ? cabTag(t('办理中', 'Working'), 'run')
          : cabTag(t('已参与', 'Engaged'), 'ok')
    const run = (work: () => Promise<unknown>): void => {
      lock(() => {
        setErr(undefined)
        return work().catch((e: unknown) => { setErr(fmtErr(e, lang)) })
      })
    }
    const openDeliverable = (dir: string, title: string, authorLabel?: string): void => {
      const sid = activeSid ?? currentMatter?.sessionId
      if (sid != null) openDeliverableInReader(ctx, sid, { dir, title, ...(authorLabel ? { authorLabel } : {}) })
    }
    const renderScopedCard = (entry: SpecialistScopedDeliverable): ReactElement =>
      renderSpecialistDeliverableCard(entry, {
        specialistSeatId: specialistSeat?.id ?? '',
        testId: `dsha-view-deliv-${entry.item.dir}`,
        goldenTestId: `dsha-view-golden-${entry.item.dir}`,
        goldenActive: goldenDirs.has(entry.item.dir),
        busy,
        disabled: activeSid == null,
        lang,
        onOpen: () => { openDeliverable(entry.item.dir, entry.item.title, entry.item.authorLabel) },
        onToggleGolden: (seatId) => {
          run(() => store.growthOp({
            action: 'toggle-golden',
            dir: entry.item.dir,
            title: entry.item.title,
            ...(seatId ? { seatId } : {}),
          }).then(() => { toastOk(t('已更新范例标记', 'Updated golden marker')) }))
        },
      })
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
            golden: {
              active: goldenDirs.has(item.dir),
              busy,
              testId: `dsha-view-golden-${item.dir}`,
              onToggle: () => {
                const goldenSeatId = item.authorSeatId ?? item.contributorSeatIds?.[0]
                run(() => store.growthOp({
                  action: 'toggle-golden',
                  dir: item.dir,
                  title: item.title,
                  ...(goldenSeatId ? { seatId: goldenSeatId } : {}),
                }).then(() => { toastOk(t('已更新范例标记', 'Updated golden marker')) }))
              },
            },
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
          <ViewFooter ctx={ctx} sessionId={sessionId} />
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
        {specialistSeat != null ? mvCard(
          'dsha-view-safety-boundary',
          between([
            <strong key="t">{`${specialistSeat.displayName} · ${t('安全边界与记忆入口', 'Safety Boundary & Memory')}`}</strong>,
            <span key="tg">{cabTag(`${tierLabel(specialistSeat.preset, lang)} · ${clearanceLabel(specialistSeat.clearance, lang)}`, 'ok')}</span>,
          ]),
          <div style={{ fontSize: '12.5px' }}>{plainBoundarySummary(specialistSeat, lang)}</div>,
          between([
            keyed('auth', muted(specialistSeat.authorizedDirs.length > 0
              ? t(`显式授权目录：${specialistSeat.authorizedDirs.map(d => `${d.path} (${d.mode === 'read-write' ? t('读写', 'read-write') : t('只读', 'read')})`).join('；')}`,
                `Authorized dirs: ${specialistSeat.authorizedDirs.map(d => d.path).join(', ')}`)
              : t('显式授权目录：仅干净工作台（无额外外部目录权限）。', 'Authorized dirs: clean desk only.'))),
            rBtn(t('查看该席记忆 →', 'View advisor memory →'), () => {
              store.requestMemoryFocus({ seatId: specialistSeat.id, tab: 'remembered' })
              ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID)
            }, { key: 'mem', testId: 'dsha-progress-open-seat-memory' }),
          ]),
        ) : null}
        {specialistSeat != null ? mvCard(
          'dsha-view-role-matters',
          <strong>{t(`参与的事项（${roleEngagements.length}）`, `Active Matters (${roleEngagements.length})`)}</strong>,
          roleEngagements.length === 0
            ? muted(t('暂未参与活跃事项；主理人委派后会自动归集到这里。', 'Not currently engaged in any active matters.'))
            : stack(roleEngagements.map(eng => (
              <div
                key={eng.matter.matterId}
                className={sharedStyles.viewItem}
                data-dsha-view-item="1"
                data-testid={`dsha-view-role-matter-${eng.matter.matterId}`}
              >
                {between([
                  row([
                    <strong key="t">{eng.matter.title}</strong>,
                    <span key="st">{roleStatusTag(eng.status)}</span>,
                    eng.deliverableDirs.length > 0
                      ? <span key="dl">{cabTag(t(`📎 ${eng.deliverableDirs.length} 份`, `📎 ${eng.deliverableDirs.length}`), 'ok')}</span>
                      : null,
                  ], { key: 'l' }),
                  row([
                    rBtn(t('打开专事 →', 'Open Matter →'), () => {
                      openSessionAndClose(ctx, eng.matter.sessionId)
                    }, { key: 'open', pri: true, testId: `dsha-view-role-matter-open-${eng.matter.matterId}` }),
                    eng.childSessionId != null
                      ? rBtn(t('右栏查看过程', 'Preview run'), () => {
                        openSubagentPreview(ctx, { parentSessionId: eng.parentSessionId, childSessionId: eng.childSessionId ?? '' })
                      }, { key: 'prev', testId: `dsha-view-role-matter-preview-${eng.matter.matterId}` })
                      : null,
                  ], { key: 'r' }),
                ])}
                {eng.matter.summary ? muted(eng.matter.summary) : null}
              </div>
            ))),
        ) : null}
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
        {currentMatter != null && matterParticipants.length > 0 ? mvCard(
          'dsha-view-matter-roles',
          <strong>{t(`参与协作的幕僚（${matterParticipants.length}）`, `Participating Roles (${matterParticipants.length})`)}</strong>,
          stack(matterParticipants.map(p => (
            <div
              key={p.seat.id}
              className={sharedStyles.viewItem}
              data-dsha-view-item="1"
              data-testid={`dsha-view-matter-role-${p.seat.id}`}
            >
              {between([
                row([
                  <span
                    key="dot"
                    className={sharedStyles.seatDot}
                    style={{ background: p.seat.color || 'var(--dsha-accent)', color: seatInk(p.seat.color) }}
                    aria-hidden={true}
                  >
                    {seatBadge(p.seat.badge, p.seat.displayName)}
                  </span>,
                  <strong key="t">{p.seat.displayName}</strong>,
                  <span key="tr">{cabTag(tierBadge(p.seat.preset, lang))}</span>,
                  <span key="st">{roleStatusTag(p.status)}</span>,
                ], { key: 'l' }),
                row([
                  p.childSessionId != null
                    ? rBtn(t('右栏查看过程', 'Preview run'), () => {
                      openSubagentPreview(ctx, { parentSessionId: p.parentSessionId, childSessionId: p.childSessionId ?? '' })
                    }, { key: 'prev', pri: true, testId: `dsha-view-matter-role-preview-${p.seat.id}` })
                    : null,
                  rBtn(t('单独对话', 'Direct chat'), () => {
                    void openSeatDirectAndClose(ctx, store, p.seat, lang)
                  }, { key: 'dir', testId: `dsha-view-matter-role-direct-${p.seat.id}` }),
                ], { key: 'r' }),
              ])}
              {p.latestDispatch?.title
                ? muted(t(`最近交办：${p.latestDispatch.title}`, `Latest task: ${p.latestDispatch.title}`))
                : null}
            </div>
          ))),
        ) : null}
        {mvCard(
          'dsha-handoff-rail',
          between([
            <strong key="t">
              {currentMatter != null
                ? t(`本专项幕僚协作记录（${dispatches.length}）`, `Matter Handoffs (${dispatches.length})`)
                : t(`幕僚协作记录（${dispatches.length}）`, `Specialist Handoffs (${dispatches.length})`)}
            </strong>,
            rBtn(t('刷新', 'Refresh'), () => { void store.refresh(); if (isLobbyMain) refreshCommitments() }, { key: 'refresh', testId: 'dsha-view-refresh' }),
          ]),
          !dispatches.length ? muted(t('当前没有幕僚协同任务；在输入框指定幕僚或交办重点事项时，这里会实时展开跨席协作进度。', 'No specialist handoffs yet.'))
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
                          className={cls(styles.stepPill, DISPATCH_STEP_CLASS[s.status])}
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
                      ? rBtn(t('已知悉', 'Dismiss'), () => { run(() => store.dismissDispatch(d.dispatchId)) }, { key: 'ack', disabled: busy })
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
                rBtn(inboxDispatchLabel(state, lang), () => {
                  run(() => store.inboxOp(a.id, 'dispatch').then((res) => { notifyInboxDispatched(ctx, state, res, activeSid, lang) }))
                }, { key: 'analyze', pri: true, disabled: busy }),
                rBtn(t('忽略', 'Dismiss'), () => { run(() => store.inboxOp(a.id, 'dismiss')) }, { key: 'dismiss', disabled: busy }),
              ], { key: 'acts' }),
            ], { key: a.id, style: { justifyContent: 'space-between' } }))),
        ) : null}
        {isLobbyMain && !deliverables.length && (boardDelivDirs?.size ?? 0) > 0 ? mvCard(
          'dsha-view-deliverables-link',
          between([
            <span key="m" className={sharedStyles.viewMuted}>
              {t('以上事项成果与全部正式交付物已汇总在右栏「成果速览」；经验与记忆在左栏「记忆」。', 'Matter deliverables appear in the right-sidebar overview; memories live in Memory.')}
            </span>,
            rBtn(t('前往「记忆」', 'Open Memory'), () => ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID), { key: 'open' }),
          ]),
        ) : mvCard(
          'dsha-view-deliverables',
          <strong>{t(`成果与正式文档（${totalDeliverableCount}）`, `Deliverables (${totalDeliverableCount})`)}</strong>,
          !totalDeliverableCount
            ? muted(currentMatter != null
              ? t('本专项暂未生成正式交付文档；生成后会仅归集在这里，不与其他事项混淆。', 'No formal deliverables in this matter yet.')
              : t('工作台暂无正式交付文档；需要成文方案或财务核验包时，产出会汇总在这里。', 'No formal deliverables yet.'))
            : specialistScoped != null ? (
              <>
                {specialistScoped.active.length > 0 ? (
                  <div className={sharedStyles.fileGrid} data-dsha-file-grid="1">
                    {specialistScoped.active.map(renderScopedCard)}
                  </div>
                ) : muted(t('当前在办事项暂无成果；下方可展开查看已归档事项成果。', 'No deliverables from active matters yet; expand below for archived outputs.'))}
                {archivedDelivEntries.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className={styles.heroEngBtn}
                      data-testid="dsha-view-archived-delivs-toggle"
                      aria-expanded={showArchivedDelivs}
                      onClick={() => { setShowArchivedDelivs(prev => !prev) }}
                    >
                      {t(
                        `${showArchivedDelivs ? '▾' : '▸'} 已归档事项成果（${archivedDelivEntries.length}）`,
                        `${showArchivedDelivs ? '▾' : '▸'} Archived matter deliverables (${archivedDelivEntries.length})`,
                      )}
                    </button>
                    {showArchivedDelivs ? (
                      <div className={sharedStyles.fileGrid} data-dsha-file-grid="1">
                        {archivedDelivEntries.map(renderScopedCard)}
                      </div>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : renderDelivGrid(deliverables, dir => `dsha-view-deliv-${dir}`),
        )}
        {showCommitmentsCard ? mvCard(
          'dsha-view-commitments',
          <strong>{t('承诺待办与日程提醒', 'Commitments & Schedules')}</strong>,
          projectSchedulesState(state).status === 'error'
            ? <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-view-schedules-error">
              <span>{t('日程提醒加载失败，当前列表可能不完整。', 'Schedules failed to load; this list may be incomplete.')}</span>
              {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() }, { key: 'sched-retry' })}
            </div>
            : null,
          schedules.length > 0
            ? row(schedules.slice(0, 6).map(s => cabTag(`🕒 ${s.title}${s.scheduledAt ? ` (${fmtScheduleAt(s.scheduledAt)})` : ''}`, '', { key: s.id })))
            : null,
          (isLobbyMain || currentMatter != null || isTopic) ? (
            !commitmentsLoaded ? (
              <div className={sharedStyles.viewMuted} role="status" data-testid="dsha-view-commitments-loading">
                {t('正在读取承诺待办…', 'Loading commitments…')}
              </div>
            ) : commitmentsFailed ? (
              <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-view-commitments-error">
                {commitmentsErr ?? t('承诺待办暂时无法读取，请稍后重试。', 'Commitments could not be loaded; try again later.')}
              </div>
            ) : (
              <CommitmentLedgerSection
                markdown={commitments}
                ctx={ctx}
                store={store}
                state={state}
                lang={lang}
                maxRows={12}
                overdueTestId="dsha-view-overdue"
                onAfterMutate={() => { refreshCommitments(); return store.refresh(true) }}
                emptyHint={t('暂无待跟踪的承诺事项。', 'No open commitments yet.')}
              />
            )
          ) : null,
        ) : null}
        <ViewFooter ctx={ctx} sessionId={sessionId} />
      </div>
    )
  }
}

export function registerSessionViews(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: conversation companion views', slots => [
    slots.inject('conversation.view', () =>
      slots.register({ name: 'conversation.view', id: CABINET_PROGRESS_VIEW_ID, order: 10, label: () => tr('进展与成果', 'Progress & Files') }, createProgressView(ctx, store))),
  ])
}
