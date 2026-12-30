/** Native `ui-workspace` & `ui-conversation` slots: leading avatar, hover card, rotate menu item, hero chip, and header utility pill. */
import type { SeatStarterSpec } from '../../core/types.ts'
import { seatInk } from '../contract/cards'
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import {
  findMatterBySession, findPrimarySeat, findSeatBySession, getMatterDispatchAttention, isDecisionProposal, isDispatchAlert,
  isDispatchRunning, isMatterUnread, isPrimaryTopicSession, isSeatRunning, pendingOf, projectCabinetLifecycle,
  useCabinetSignal, useCabinetState, type CabinetClientStore,
} from '../contract/api'
import {
  archiveMatterWithToast, archiveTopicWithToast, clearanceLabel, fmtScheduleAt, injectSlots,
  matterDeliverableDirs, matterView, safeOpenSession, seatBadge, svgBox, tierLabel,
} from '../contract/cards'
import { openSeatDirectAndClose, openSessionAndClose, openSubagentPreview } from '../contract/navigation'
import type { ClientContext, SlotComponent } from '../contract/contracts'
import { fmtErr, pluralEn, tr, useT } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID, CABINET_PANEL_ID } from '../contract/ids'
import { NIcon, NMenu, NStateDot, cabTag as smTag, cls, keyed, smBtn, tailSlots, toastWarn, useBusyLock } from '../contract/primitives'
import {
  buildMatterParticipants, buildRoleEngagements, useNativeBoardContext,
  type MatterRoleParticipant, type UseSessionsHook, type UseSessionStatusHook, type UseWorkspacesHook,
} from '../contract/role-projection'
import { mountedSid, useMountedSessionId } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import { applyTurnIntentWithSync } from './composer-controls'
import styles from './conversation.module.css'

const MATTER_TAG_CLASS: Readonly<Record<'ok' | 'warn' | 'err' | 'run', string | undefined>> = {
  ok: sharedStyles.ok,
  warn: sharedStyles.warn,
  err: sharedStyles.err,
  run: sharedStyles.run,
}

export { clearanceLabel, seatBadge, tierLabel }

export function createSeatLeading(store: CabinetClientStore): (props: { sessionId: string }) => ReactElement | null {
  return function CabinetSeatLeading({ sessionId }) {
    const [, t] = useT()
    const signal = useCabinetSignal(store, (s) => {
      const seat = findSeatBySession(s, sessionId)
      if (seat != null) return `seat:${seat.id}:${String(seat.disabled)}:${String(s.rotatingSeatId === seat.id)}:${String(isSeatRunning(s, seat.id))}:${seat.color}:${seat.badge}:${seat.displayName}`
      const matter = findMatterBySession(s, sessionId)
      if (matter != null) return `matter:${matter.matterId}:${matter.status}:${String(isMatterUnread(matter))}:${String(matter.pendingQuestion === true)}:${(matter.pendingItems ?? []).length}:${matter.title}:${getMatterDispatchAttention(s, matter).signalKey}`
      return `topic:${sessionId}:${findPrimarySeat(s)?.id ?? ''}`
    })
    void signal
    const state = store.getSnapshot()
    const seat = findSeatBySession(state, sessionId)
    if (seat == null) {
      const matter = findMatterBySession(state, sessionId)
      if (matter != null) {
        const attn = getMatterDispatchAttention(state, matter)
        const waiting = matterView(matter, 'zh').awaiting || attn.hasAlert
        const unread = isMatterUnread(matter)
        const titleTail = matter.pendingQuestion ? t(' · 待你回答', ' · Awaiting your answer')
          : waiting ? t(' · 等待你确认', ' · Needs your review')
            : unread ? t(' · 有新回复，点开查看', ' · New reply, open to clear') : ''
        return (
          <span
            className={cls(
              sharedStyles.matterDot,
              waiting ? sharedStyles.warn : attn.hasRunning ? sharedStyles.running : unread && sharedStyles.unread,
            )}
            data-testid={`dsha-matter-leading-${matter.matterId}`}
            {...(matter.status === 'archived' ? { style: { opacity: 0.45 } } : {})}
            {...(unread ? { 'data-unread': 'true' } : {})}
            title={t(`专项跟进 · ${matter.title}${titleTail}`, `Matter · ${matter.title}${titleTail}`)}
          >
            {t('事', 'M')}
          </span>
        )
      }
      if (!isPrimaryTopicSession(state, sessionId)) return null
      const primary = findPrimarySeat(state)
      return (
        <span
          data-testid="dsha-topic-leading"
          className={sharedStyles.topicDot}
          title={t(`${primary?.displayName ?? '私人主理人'} · 分话题（共享记忆与幕僚团）`, `${primary?.displayName ?? 'Assistant'} · Topic thread`)}
        >
          {t('话', 'T')}
        </span>
      )
    }
    const off = seat.disabled === true
    const rot = state.rotatingSeatId === seat.id
    const running = isSeatRunning(state, seat.id)
    return (
      <span
        className={cls(sharedStyles.seatDot, running && sharedStyles.running)}
        data-testid={`dsha-seat-leading-${seat.id}`}
        {...(rot ? { 'data-rotating': 'true', 'aria-busy': true } : {})}
        {...(running ? { 'data-status': 'running' } : {})}
        style={{ background: seat.color || 'var(--dsha-accent)', color: seatInk(seat.color), ...(off ? { opacity: 0.4, filter: 'grayscale(1)' } : {}) }}
        title={rot ? t(`${seat.displayName}（开启新篇章中…）`, `${seat.displayName} (Rotating…)`)
          : off ? t(`${seat.displayName}（已停用）`, `${seat.displayName} (Disabled)`)
            : running ? t(`${seat.displayName}（后台协同执行中…）`, `${seat.displayName} (Running handoff…)`) : seat.displayName}
      >
        {rot ? '…' : seatBadge(seat.badge, seat.displayName)}
      </span>
    )
  }
}

const smTxt = (text: string): ReactElement => <span style={{ fontSize: '11px' }}>{text}</span>

const MATTER_HOVER_STATUS: Readonly<Record<string, readonly [cls: '' | 'ok' | 'warn', zh: string, en: string]>> = {
  delivered: ['ok', '✓ 已交付', '✓ Ready'],
  pending_confirm: ['warn', '◐ 待你复核', '◐ Needs review'],
  waiting_approval: ['warn', '⚠ 待确认', '⚠ Approval'],
  turned: ['', '已回复', 'Replied'],
  archived: ['', '已归档', 'Archived'],
}

export function createSeatHover(store: CabinetClientStore): (props: { sessionId: string }) => ReactElement | null {
  return function CabinetSeatHover({ sessionId }) {
    const [lang, t] = useT()
    const signal = useCabinetSignal(store, (s) => {
      const seat = findSeatBySession(s, sessionId)
      if (seat != null) {
        const nextSched = s.schedulesBySeat[seat.id]?.[0]
        return `seat:${seat.id}:${seat.displayName}:${seat.roleSummary}:${seat.preset}:${seat.badge}:${String(seat.disabled)}:${seat.clearance}:${seat.authorizedDirs.length}:${String(isSeatRunning(s, seat.id))}:${nextSched ? `${nextSched.scheduledAt ?? ''}:${nextSched.title}` : ''}`
      }
      const matter = findMatterBySession(s, sessionId)
      if (matter != null) return `matter:${matter.matterId}:${matter.status}:${String(isMatterUnread(matter))}:${String(matter.pendingQuestion === true)}:${String(matterDeliverableDirs(s, matter).length)}:${matter.summary ?? ''}:${Object.keys(matter.specialistChildren ?? {}).length}:${getMatterDispatchAttention(s, matter).signalKey}`
      return `none:${sessionId}`
    })
    void signal
    const state = store.getSnapshot()
    const seat = findSeatBySession(state, sessionId)
    if (seat == null) {
      const matter = findMatterBySession(state, sessionId)
      if (matter == null) return null
      const linked = Object.keys(matter.specialistChildren ?? {}).length
      const dlvN = matterDeliverableDirs(state, matter).length
      const [mCls, zh, en] = matter.pendingQuestion
        ? (['warn', '❓ 待你回答', '❓ Awaiting answer'] as const)
        : (MATTER_HOVER_STATUS[matter.status] ?? (['', '◉ 执行中', '◉ Active'] as const))
      return (
        <div className={styles.seatHover} data-testid={`dsha-matter-hover-${matter.matterId}`}>
          <div className={sharedStyles.cabRow}>
            {smTag(t('专项跟进', 'Matter'))}
            {smTag(t(zh, en), mCls)}
            {linked > 0 ? smTxt(t(`${linked} 位幕僚协同`, pluralEn(linked, 'specialist', 'specialists'))) : null}
            {dlvN > 0 ? smTxt(t(`${dlvN} 份交付物`, pluralEn(dlvN, 'file', 'files'))) : null}
          </div>
          {matter.summary ? <div>{matter.summary}</div> : null}
          {isMatterUnread(matter) ? (
            <div style={{ fontSize: '11px', color: 'var(--dsha-accent)' }}>
              {t('✉ 有新回复，点开专事即清零', '✉ New reply — open the thread to clear')}
            </div>
          ) : null}
        </div>
      )
    }
    const nextSched = state.schedulesBySeat[seat.id]?.[0]
    const running = isSeatRunning(state, seat.id)
    return (
      <div className={styles.seatHover} data-testid={`dsha-seat-hover-${seat.id}`}>
        <div className={sharedStyles.cabRow}>
          {smTag(tierLabel(seat.preset, lang))}
          {running ? smTag(t('● 执行中', '● RUN'), 'ok') : null}
          {seat.disabled ? smTag(t('已停用', 'Disabled'), 'warn') : null}
          {smTxt(clearanceLabel(seat.clearance, lang))}
          {seat.authorizedDirs.length > 0 ? smTxt(t(`授权 ${seat.authorizedDirs.length} 目录`, `${seat.authorizedDirs.length} dirs`)) : null}
        </div>
        <div>{seat.roleSummary}</div>
        {nextSched == null ? null : (
          <div style={{ fontSize: '11px', color: 'var(--dsha-accent)' }}>
            {t(`下次日程：${nextSched.title}`, `Next: ${nextSched.title}`)}
            {nextSched.scheduledAt ? ` · ${fmtScheduleAt(nextSched.scheduledAt)}` : ''}
          </div>
        )}
      </div>
    )
  }
}

function menuActionBtn(
  store: CabinetClientStore,
  busy: boolean,
  lock: (fn: () => Promise<unknown>) => void,
  setMenuOpen: (o: boolean) => void,
  testId: string,
  runAction: () => Promise<void>,
  ...children: ReactNode[]
): ReactElement {
  return (
    <button
      type="button"
      data-testid={testId}
      role="menuitem"
      disabled={busy}
      className={styles.menuBtn}
      onClick={() => {
        lock(() => {
          setMenuOpen(false)
          return runAction().catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err)
            store.setError(msg)
            toastWarn(fmtErr(err))
          })
        })
      }}
    >
      {tailSlots(children)}
    </button>
  )
}

const createSessionMenuSlot = <T,>(
  store: CabinetClientStore,
  resolve: (state: ReturnType<CabinetClientStore['getSnapshot']>, sessionId: string, lang: 'zh' | 'en') => T | undefined,
  build: (item: T, lang: 'zh' | 'en') => { testId: string; run: () => Promise<void>; children: ReactNode[] },
) =>
  function CabinetSessionMenuItem({
    sessionId,
    useMenuOpenState,
  }: {
    sessionId: string
    useMenuOpenState: () => readonly [boolean, (open: boolean) => void]
  }): ReactElement | null {
    const [lang] = useT()
    const [busy, lock] = useBusyLock()
    const [, setMenuOpen] = useMenuOpenState()
    const item = resolve(useCabinetState(store), sessionId, lang)
    if (item == null) return null
    const cfg = build(item, lang)
    return menuActionBtn(store, busy, lock, setMenuOpen, cfg.testId, cfg.run, ...cfg.children)
  }

export const createCloseMatterMenuItem = (store: CabinetClientStore, openSession: (sid: string) => void) =>
  createSessionMenuSlot(
    store,
    (s, sid) => { const m = findMatterBySession(s, sid); return m && m.status !== 'archived' ? { m, primary: findPrimarySeat(s) } : undefined },
    ({ m, primary }, lang) => ({
      testId: `dsha-menu-close-matter-${m.matterId}`,
      run: () => store.closeMatter(m.matterId).then(() => { if (primary?.currentSessionId) openSession(primary.currentSessionId) }),
      children: [tr('✓ 结案沉淀并归档', '✓ Close, consolidate & archive', lang)],
    }),
  )

export const createRotateMenuItem = (store: CabinetClientStore, openSession: (sid: string) => void) =>
  createSessionMenuSlot(
    store,
    (s, sid) => findSeatBySession(s, sid),
    (seat, lang) => ({
      testId: `dsha-menu-rotate-${seat.id}`,
      run: () =>
        store.mutateSeat({ action: 'rotate', seatId: seat.id }).then((res) => {
          const nextId = res.outcome.newSessionId
          if (nextId !== '') openSession(nextId)
        }),
      children: [
        keyed('rotate', svgBox(
          14,
          '0 0 16 16',
          {},
          <path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.6h-2.6" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />,
        )),
        tr('开启新篇章（轮转会话并迁日程）', 'Start new chapter (rotate & migrate schedules)', lang),
      ],
    }),
  )

type StarterTuple = readonly [
  zhKicker: string,
  enKicker: string,
  zhTitle: string,
  enTitle: string,
  zhDetail: string,
  enDetail: string,
  zhPrompt: string,
  enPrompt: string,
  autoSend?: boolean,
  deep?: boolean,
]

const HERO_STARTERS: readonly StarterTuple[] = [
  ['深度思考', 'Deep think', '深想拆解难题', 'Deep analysis', '切换高思考深度，先拆核心矛盾', 'Switch to Deep mode & structure trade-offs', '帮我深度拆解一下：', 'Please deeply analyze: ', false, true],
  ['多事分办', 'Multi-matter', '同时交办多件事', 'Delegate multiple matters', '一次交代多件无关事项，自动分窗并行推进', 'Hand off unrelated matters into isolated threads', '帮我同时推进这几件事，按独立事项分别建窗并派对应幕僚处理：\n1. ',
    'Please open separate isolated Matter threads for these tasks:\n1. ', false, false],
  ['定时与例行', 'Schedules', '常规流程与定时', 'Routines & schedules', '查看或一键试跑晨报、周复盘与收件箱例行', 'List or run standing routines & schedules', '/routine', '/routine', true, false],
]

/** BUG-113: preset-shaped first tasks for a blank specialist session so the first click teaches what this seat is for. */
const SPECIALIST_STARTERS: Readonly<Record<string, readonly StarterTuple[]>> = {
  'cabinet-external': [
    ['公开调研', 'Web research', '帮我查清一个外部问题', 'Research an outside question', '公开信息检索 + 来源标注 + 结论摘要', 'Public sources, citations, and a conclusion', '请帮我调研这个问题的公开资料，给出带来源链接的结论摘要：',
      'Research this question from public sources and give me a cited summary: '],
    ['方案对比', 'Comparison', '对比两三个可选方案', 'Compare shortlisted options', '列出维度、优劣势与推荐项', 'Criteria, trade-offs, and a recommendation', '请对比这几个可选方案，按维度列出优劣势并给出推荐：',
      'Compare these options by criteria and recommend one: '],
    ['事实核对', 'Fact-check', '核对我手头这些说法', 'Fact-check claims I have', '逐条标注可信 / 存疑 / 无法证实', 'Mark each claim verified, doubtful, or unverifiable', '请核对我下面这些说法，逐条标注可信度与来源：',
      'Verify these claims and mark each with a confidence and source: '],
  ],
  'cabinet-sealed': [
    ['数字复算', 'Arithmetic', '帮我复算一组数字', 'Recompute a set of numbers', '离线确定性测算，不联网', 'Deterministic offline arithmetic', '请用离线测算复算这组数字，并指出与我的口径是否一致：',
      'Recompute these numbers offline and tell me whether they match my figures: '],
    ['口径核验', 'Verification', '核验一份表格或方案', 'Verify a sheet or plan', '金额一致性、引用、结构与口径', 'Totals, citations, structure, and definitions', '请核验工作台里这份交付文档的口径一致性：',
      'Verify the internal consistency of this deliverable: '],
    ['预算测算', 'Sensitivity', '做一版预算敏感性测算', 'Model budget sensitivity', '按三档假设给出结果区间', 'Range under three assumption tiers', '请基于这几项假设做一版预算敏感性测算，给出三档结果：',
      'Model budget sensitivity under three assumption tiers: '],
  ],
  'cabinet-general': [
    ['决策备忘', 'Decision memo', '立一份决策备忘', 'Draft a decision memo', '结论、依据、代价、下一步', 'Conclusion, evidence, cost, next step', '请就这件事写一份决策备忘，包含结论、依据、代价与下一步：',
      'Draft a decision memo for this: conclusion, evidence, cost, next step: '],
    ['步骤拆解', 'Step breakdown', '把一件事拆成可执行步骤', 'Break one job into steps', '排序、负责人、时间点与验收', 'Ordering, owner, timing, acceptance', '请把这件事拆成可执行步骤，标明顺序、负责人与验收标准：',
      'Break this into executable steps with ordering, owners, and acceptance: '],
    ['风险排查', 'Risk review', '挑出方案里的风险', 'Surface the risks', '最坏情况、触发条件与兜底', 'Worst case, triggers, and fallbacks', '请挑出这个方案的主要风险，说明触发条件与兜底动作：',
      'Surface the main risks with triggers and fallbacks: '],
  ],
}

const PRESET_PROMPTS = new Set(
  [...HERO_STARTERS, ...Object.values(SPECIALIST_STARTERS).flat()].flatMap(([, , , , , , z, e]) => [z.trim(), e.trim()]),
)
const hasCabAlert = (s: ReturnType<CabinetClientStore['getSnapshot']>): boolean =>
  s.conflicts.some(c => c.status === 'pending') || (s.activeDispatches ?? []).some(isDispatchAlert)

const withoutTrailingStop = (text: string): string => text.replace(/[。．.!！?？\s]+$/u, '')

function focusComposerEnd(): void {
  const el = typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>('[contenteditable="true"], textarea')
    : null
  if (el === null) return
  el.focus()
  if (el instanceof HTMLTextAreaElement) { el.setSelectionRange(el.value.length, el.value.length); return }
  if (typeof window === 'undefined' || typeof document.createRange !== 'function') return
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(r)
}

export function createHeroSeatChip(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props?: {
  sessionId?: string
  useInput?: <T>(sel: (s: { draft: string }) => T) => T
  inputActions?: { setDraft?: (text: string) => void; submit?: () => void }
  useSessions?: UseSessionsHook
  useSessionStatus?: UseSessionStatusHook
  useWorkspaces?: UseWorkspacesHook
}) => ReactElement | null {
  return function CabinetHeroSeat(props) {
    const [lang, t] = useT()
    const [heroMattersOpen, setHeroMattersOpen] = useState(false)
    const state = useCabinetState(store)
    const { sessionsById, statusMap, archivedSet } = useNativeBoardContext({
      useSessions: props?.useSessions,
      useSessionStatus: props?.useSessionStatus,
      useWorkspaces: props?.useWorkspaces,
    })
    const liveDraft = props?.useInput ? props.useInput(s => s.draft) : ''
    const sid = useMountedSessionId(ctx)
    const activeSid = props?.sessionId ?? sid
    const seat = activeSid ? findSeatBySession(state, activeSid) : undefined
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    const primary = findPrimarySeat(state)
    const specialists = state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary?.id)
    const cabBtn = (
      <button
        type="button"
        data-testid="dsha-hero-cabinet-btn"
        data-dsha-util-pill="1"
        className={styles.utilPill}
        onClick={() => ctx.layout?.selectPanel(CABINET_PANEL_ID)}
      >
        {t(`我的幕僚 · ${specialists.length} 专席`, `My Team · ${specialists.length}`)}
        {hasCabAlert(state) ? <span className={styles.utilDot} /> : null}
      </button>
    )
    const backBtn = (lbl: string): ReactElement | null => {
      const priSid = primary?.currentSessionId
      return priSid == null ? null : (
        <button
          type="button"
          data-testid="dsha-hero-back-primary"
          data-dsha-hero-starter="1"
          className={cls(styles.heroStarter, styles.pri)}
          title={lbl}
          onClick={() => { void ctx.uiWorkspace?.openSession(priSid) }}
        >
          {lbl}
        </button>
      )
    }
    const seatStarterPrompts = new Set(seat?.starters?.map(s => s.prompt.trim()) ?? [])
    const trigger = (prompt: string, autoSend: boolean, deepMode = false): void => {
      const dom = props?.useInput != null || typeof document === 'undefined' ? ''
        : (document.querySelector('[contenteditable="true"]')?.textContent ?? (document.querySelector('textarea'))?.value ?? '')
      const cur = (props?.useInput != null ? liveDraft : dom).trim()
      if (cur !== ''
        && !PRESET_PROMPTS.has(cur)
        && !seatStarterPrompts.has(cur)
        && !cur.startsWith('帮我拆解桌台 inbox')
        && !cur.startsWith('帮我拆解收件箱新文件：')
        && !cur.startsWith('Analyze new desk inbox')) { focusComposerEnd(); return }
      if (deepMode && activeSid != null) void applyTurnIntentWithSync(store, activeSid, { depthMode: 'deep' }, lang)
      props?.inputActions?.setDraft?.(prompt)
      if (autoSend && typeof props?.inputActions?.submit === 'function') { queueMicrotask(() => { props.inputActions?.submit?.() }); return }
      queueMicrotask(focusComposerEnd)
    }
    const heroCard = (
      key: string,
      testId: string,
      pri: boolean,
      title: string,
      kicker: string,
      heading: string,
      detail: string,
      onClick: () => void,
    ): ReactElement => (
      <button
        key={key}
        type="button"
        data-testid={testId}
        data-dsha-hero-starter="1"
        className={cls(styles.heroCard, styles.heroStarter, pri && styles.pri)}
        title={title}
        onClick={onClick}
      >
        <span className={styles.heroCardK}>{kicker}</span>
        <span className={styles.heroCardT}>{heading}</span>
        <span className={styles.heroCardD}>{detail}</span>
      </button>
    )
    const heroShell = (lead: ReactElement, backText: string | undefined, ...tail: ReactNode[]): ReactElement => (
      <div className={styles.heroWrap} data-dsha-hero-wrap="1" data-testid="dsha-hero-wrap">
        <div className={styles.heroRow}>
          {lead}
          {backText != null ? backBtn(backText) : null}
          {cabBtn}
        </div>
        {tail}
      </div>
    )
    const renderDeclaredStarter = (starter: SeatStarterSpec, index: number, prefix: string): ReactElement => {
      const autoSend = starter.autoSend ?? false
      const deep = starter.deep ?? false
      return heroCard(
        String(index),
        `${prefix}-${String(index)}`,
        autoSend,
        autoSend ? t('点击立即发送开场白', 'Click to send immediately') : t('点击填入并聚焦输入框', 'Click to prefill and focus'),
        starter.kicker,
        starter.title,
        starter.detail,
        () => { trigger(starter.prompt, autoSend, deep) },
      )
    }

    const matter = findMatterBySession(state, activeSid)
    const isTopic = isPrimaryTopicSession(state, activeSid)
    if (seat == null) {
      if (primary?.currentSessionId == null) return null
      const backLbl = `← ${primary.displayName}`
      if (matter != null) {
        const mv = matterView(matter, lang)
        const visibleCount = matterDeliverableDirs(state, matter).length
        const dlvTxt = visibleCount > 0 ? t(`${visibleCount} 份成果`, pluralEn(visibleCount, 'file', 'files')) : t('尚无成果', 'No deliverables yet')
        return heroShell((
          <span className={styles.heroSeat} data-testid="dsha-hero-matter">
            <NStateDot state={mv.awaiting ? 'warning' : matter.status === 'active' ? 'ongoing' : 'done'} size={8} />
            <strong>{matter.title}</strong>
            {smTag(mv.label, mv.cls, { 'data-testid': 'dsha-hero-matter-status' })}
            <span className={styles.heroRole}>{t(`· ${dlvTxt} · 仅针对此事讨论与交付`, `· ${dlvTxt} · scoped to this matter`)}</span>
          </span>
        ), backLbl)
      }
      if (isTopic) {
        return heroShell((
          <span className={styles.heroSeat} data-testid="dsha-hero-topic">
            <strong>{`${primary.displayName} · ${t('分话题', 'Topic')}`}</strong>
            <span className={styles.heroRole}>{t('· 共享你的偏好与幕僚团', '· Shares your preferences & team')}</span>
          </span>
        ), backLbl)
      }
      return heroShell((
        <span className={cls(styles.heroSeat, styles.muted)} data-testid="dsha-hero-unbound">
          {t('临时对话 · 不写入长期记忆', 'Temporary chat · does not update memory')}
        </span>
      ), backLbl)
    }

    if (seat.disabled === true) return null
    const isPrimary = primary?.id === seat.id
    const arr = state.inboxArrivals?.[0]
    const chip = (
      <span data-testid="dsha-hero-seat" className={styles.heroSeat} title={seat.roleSummary}>
        <span className={sharedStyles.seatDot} style={{ background: seat.color || 'var(--dsha-accent)', color: seatInk(seat.color) }}>
          {seatBadge(seat.badge, seat.displayName)}
        </span>
        <strong>{seat.displayName}</strong>
        {isPrimary ? null : <span style={{ fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' }}>{clearanceLabel(seat.clearance, lang)}</span>}
        <span className={styles.heroRole}>
          {isPrimary ? t('· 随时吩咐，复杂事项自动分项跟进', '· Ask anything; heavy tasks run in parallel') : `· ${seat.roleSummary}`}
        </span>
      </span>
    )

    if (!isPrimary) {
      const sealMsg = seat.preset === 'cabinet-sealed'
        ? t('离线核算 · 无法联网，仅读取工作台与显式授权目录并做确定性复算', 'Offline sealed tier · no web access; reads desk & authorized folders only')
        : seat.preset === 'cabinet-external'
          ? t('公网查证 · 可检索公开资料，不接触内部机密目录', 'Public web research · searches public web; blocked from confidential folders')
          : seat.canDispatch
            ? t('综合协调 · 可维护记忆与日程并跨席派单', 'General coordination · manages memory, schedules & cross-seat dispatch')
            : t('综合辅助 · 仅处理工作台、日程与档案，不跨席派单', 'Dedicated assistant · handles desk, schedules & archives without cross-seat dispatch')
      const isBlankSeat = state.seatBlankById?.[seat.id] === true
        || (state.seatBlankById?.[seat.id] !== false && activeSid != null && sessionsById[activeSid]?.blank === true)
      const allEngagements = isBlankSeat
        ? buildRoleEngagements(state, seat.id, statusMap, sessionsById, archivedSet)
        : []
      const activeEngagements = allEngagements.filter(e => e.status !== 'archived')
      const archivedEngagements = allEngagements.filter(e => e.status === 'archived')
      const firstActive = activeEngagements[0]
      const introNode = firstActive != null ? (
        <div className={cls(styles.sealBanner, styles.specialistIntro)} data-testid="dsha-specialist-intro">
          <strong>{t(`${seat.displayName} 已参与 ${activeEngagements.length} 件在办事项`, `${seat.displayName} is engaged in ${pluralEn(activeEngagements.length, 'active matter', 'active matters')}`)}</strong>
          <div className={styles.heroEngStrip}>
            <span className={styles.heroEngNote}>
              {t('单独对话未开启，可下方开聊或直达：', 'No 1-on-1 chat yet — start below or jump to:')}
            </span>
            <button
              type="button"
              className={cls(styles.heroEngBtn, styles.pri)}
              data-testid="dsha-hero-role-matter-open"
              title={firstActive.matter.title}
              onClick={() => { openSessionAndClose(ctx, firstActive.matter.sessionId) }}
            >
              {t(`打开「${firstActive.matter.title}」→`, `Open "${firstActive.matter.title}" →`)}
            </button>
            {firstActive.childSessionId != null ? (
              <button
                type="button"
                className={styles.heroEngBtn}
                data-testid="dsha-hero-role-matter-preview"
                onClick={() => {
                  openSubagentPreview(ctx, {
                    parentSessionId: firstActive.parentSessionId,
                    childSessionId: firstActive.childSessionId ?? '',
                  })
                }}
              >
                {t('右栏看过程', 'Preview run')}
              </button>
            ) : null}
            {activeEngagements.length > 1 ? (
              <NMenu
                open={heroMattersOpen}
                align="start"
                side="bottom"
                portal={true}
                data-testid="dsha-hero-role-matters-menu"
                items={activeEngagements.map(eng => ({ id: eng.matter.matterId, label: eng.matter.title }))}
                onSelect={(matterId) => {
                  setHeroMattersOpen(false)
                  const eng = activeEngagements.find(x => x.matter.matterId === matterId)
                  if (eng != null) openSessionAndClose(ctx, eng.matter.sessionId)
                }}
                onClose={() => { setHeroMattersOpen(false) }}
                anchor={(
                  <button
                    type="button"
                    className={styles.heroEngBtn}
                    data-testid="dsha-hero-role-matters-more"
                    aria-expanded={heroMattersOpen}
                    onClick={() => { setHeroMattersOpen(o => !o) }}
                  >
                    {t(`其余 ${activeEngagements.length - 1} 件 ▾`, `${activeEngagements.length - 1} more ▾`)}
                  </button>
                )}
              />
            ) : null}
          </div>
        </div>
      ) : archivedEngagements.length > 0 ? (
        <div className={cls(styles.sealBanner, styles.specialistIntro)} data-testid="dsha-specialist-intro">
          <strong>{t(`${seat.displayName} 当前暂无在办事项`, `${seat.displayName} has no active matters`)}</strong>
          <div>
            {t(
              `单独对话尚未开启，曾参与 ${archivedEngagements.length} 件已归档事项；可在左栏「已归档」回看，或直接从下方发起 1v1 对话。`,
              `No direct 1-on-1 messages yet (previously engaged in ${pluralEn(archivedEngagements.length, 'archived matter', 'archived matters')}); browse Archived in the sidebar or start below.`,
            )}
          </div>
        </div>
      ) : (
        <div className={cls(styles.sealBanner, styles.specialistIntro)} data-testid="dsha-specialist-intro">
          <strong>{t(`${seat.displayName} 还没接到过任务`, `${seat.displayName} has no work yet`)}</strong>
          <div>
            {t(
              `这里是「${seat.displayName}」的独立对话：${withoutTrailingStop(seat.roleSummary || t('专职处理分派事项', 'Handles assigned work'))}。`
              + `当前尚未分配任务；此处内容仅本席可见，${primary?.displayName ?? t('主理人', 'the assistant')}也可在主场将任务委派至此。`,
              `This is ${seat.displayName}'s dedicated 1-on-1 chat: ${withoutTrailingStop(seat.roleSummary || 'handles assigned work')}. `
              + 'It is empty because nothing has been assigned yet — anything you say here stays in this thread, '
              + `and ${primary?.displayName ?? 'the assistant'} can also assign work from the home chat.`,
            )}
          </div>
        </div>
      )
      return heroShell(
        chip,
        `← ${primary?.displayName ?? ''}`,
        <div key="sb" className={styles.sealBanner} data-testid="dsha-specialist-boundary">{sealMsg}</div>,
        isBlankSeat ? (
          <div key="ob" className={styles.heroCards} data-testid="dsha-specialist-onboarding">
            {introNode}
            {(seat.starters !== undefined && seat.starters.length > 0
              ? seat.starters.map((starter, index) => renderDeclaredStarter(starter, index, 'dsha-specialist-starter'))
              : (SPECIALIST_STARTERS[seat.preset] ?? SPECIALIST_STARTERS['cabinet-general'] ?? []).map(([zk, ek, zT, eT, zD, eD, zP, eP], index) =>
                heroCard(String(index), `dsha-specialist-starter-${index}`, false, t('点击填入并聚焦输入框', 'Click to prefill and focus'), t(zk, ek), t(zT, eT), t(zD, eD), () => { trigger(t(zP, eP), false) })))}
          </div>
        ) : null,
      )
    }

    const declaredStarters = seat.starters !== undefined && seat.starters.length > 0 ? seat.starters : undefined
    const primaryStarterNodes = declaredStarters !== undefined
      ? (arr != null ? declaredStarters.slice(0, 2) : declaredStarters).map((starter, i) => renderDeclaredStarter(starter, i, 'dsha-hero-starter'))
      : (arr != null ? HERO_STARTERS.slice(0, 2) : HERO_STARTERS).map(([zk, ek, zL, eL, zD, eD, zP, eP, send = false, deep = false], i) =>
        heroCard(
          String(i),
          `dsha-hero-starter-${i}`,
          send,
          send ? t('点击立即发送开场白', 'Click to send immediately') : t('点击填入并聚焦输入框', 'Click to prefill and focus'),
          t(zk, ek),
          t(zL, eL),
          t(zD, eD),
          () => { trigger(t(zP, eP), send, deep) },
        ))
    return (
      <div className={styles.heroWrap} data-dsha-hero-wrap="1" data-testid="dsha-hero-wrap">
        <div className={styles.heroRow}>{chip}{cabBtn}</div>
        <div className={styles.heroCards} data-testid="dsha-hero-starters-row">
          {primaryStarterNodes}
          {arr == null ? null : heroCard(
            'inb',
            'dsha-hero-inbox',
            true,
            arr.fileName,
            t('桌面收件箱', 'Inbox file'),
            `📥 ${arr.fileName}`,
            t('交给幕僚团并行拆解', 'Analyze with team'),
            () => { trigger(t(`帮我拆解收件箱新文件：${arr.relativePath}`, `Analyze new desk inbox file: ${arr.relativePath}`), true) },
          )}
        </div>
      </div>
    )
  }
}

export function createMatterHeaderBack(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: { sessionId?: string }) => ReactElement | null {
  return function CabinetMatterHeaderBack({ sessionId }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const activeSid = sessionId ?? mountedSid(ctx)
    const primary = findPrimarySeat(state)
    if (primary?.currentSessionId == null || activeSid == null || activeSid === primary.currentSessionId) return null
    const targetSid = primary.currentSessionId
    return smBtn(
      'outline',
      <span data-short={t('返回', 'Back')}>
        {'← '}
        <span className={styles.backName}>{primary.displayName}</span>
      </span>,
      () => { safeOpenSession(ctx, targetSid, lang) },
      { className: styles.matterBack, 'data-testid': 'dsha-header-back-primary', title: `← ${primary.displayName}` },
    )
  }
}

/** Single source for the warm-paper surface discriminator; the dataset itself is written by its owner. */
function surfaceKind(state: ReturnType<CabinetClientStore['getSnapshot']>, activeSid: string | undefined): 'matter' | 'specialist' | 'lobby' {
  const primary = findPrimarySeat(state)
  const seat = activeSid ? findSeatBySession(state, activeSid) : undefined
  const matter = findMatterBySession(state, activeSid)
  return matter != null ? 'matter' : seat != null && seat.id !== primary?.id ? 'specialist' : 'lobby'
}

function syncSurfaceDataset(state: ReturnType<CabinetClientStore['getSnapshot']>, activeSid: string | undefined): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.dshaSurface = surfaceKind(state, activeSid)
}

export interface HeaderUtilityProps {
  sessionId?: string
  useSessions?: UseSessionsHook
  useSessionStatus?: UseSessionStatusHook
  useWorkspaces?: UseWorkspacesHook
}

export function createHeaderUtility(ctx: ClientContext, store: CabinetClientStore): (props: HeaderUtilityProps) => ReactElement | null {
  return function CabinetHeaderUtility({ sessionId, useSessions, useSessionStatus, useWorkspaces }) {
    const [lang, t] = useT()
    const [archiving, lockArchive] = useBusyLock()
    const [moreRolesOpen, setMoreRolesOpen] = useState(false)
    const [compactRolesOpen, setCompactRolesOpen] = useState(false)
    const [roleMattersOpen, setRoleMattersOpen] = useState(false)
    const state = useCabinetState(store)
    const { sessionsById, statusMap, archivedSet } = useNativeBoardContext({ useSessions, useSessionStatus, useWorkspaces })
    const activeSid = sessionId ?? mountedSid(ctx)
    const ready = state.ready
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, ready])
    const seat = activeSid ? findSeatBySession(state, activeSid) : undefined
    const primary = findPrimarySeat(state)
    const matter = findMatterBySession(state, activeSid)
    const isTopic = isPrimaryTopicSession(state, activeSid)
    const surface = surfaceKind(state, activeSid)
    useEffect(() => {
      if (typeof document === 'undefined') return
      document.documentElement.dataset.dshaSurface = surface
    }, [surface])

    const openParticipant = (p: MatterRoleParticipant): void => {
      if (p.childSessionId != null) {
        openSubagentPreview(ctx, { parentSessionId: p.parentSessionId, childSessionId: p.childSessionId })
        return
      }
      void openSeatDirectAndClose(ctx, store, p.seat, lang)
    }

    const specialists = state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary?.id)
    const pendingConflicts = pendingOf(state.conflicts).length
    const pendingProposals = pendingOf(state.memoryProposals).filter(isDecisionProposal).length
    const pendingGrowthProposals = pendingOf(state.growthProposals).filter(isDecisionProposal).length
    const dispatches = state.activeDispatches ?? []
    const waitingCount = dispatches.filter(isDispatchAlert).length
    const runningCount = new Set(dispatches.filter(isDispatchRunning).map(d => d.toSeatId)).size
    // BUG-875: an interrupted/alert dispatch is「等候主人」too — include it in the collapsed pill.
    const awaitingMatters = (state.matters ?? []).filter(m =>
      m.status !== 'archived' && (matterView(m, lang).awaiting || getMatterDispatchAttention(state, m).hasAlert))
    const awaitingTotals = {
      matters: awaitingMatters.length,
      items: awaitingMatters.reduce((sum, m) => sum
        + Math.max(matterView(m, lang).pendingCount,
          m.status === 'waiting_approval' || m.status === 'pending_confirm' ? 1 : 0), 0),
    }
    const topWaitingMatter = awaitingMatters[0]
    // BUG-876: one canonical decision count — decision-only memory + growth + conflicts (optional
    // DREAM suggestions are not "pending confirmation").
    const nonMatterAlerts = pendingConflicts + pendingProposals + pendingGrowthProposals + waitingCount
    const dot = nonMatterAlerts > 0 ? <span className={styles.utilDot} data-testid="dsha-header-alert-dot" /> : null
    const isPrimaryMain = primary?.currentSessionId != null && activeSid === primary.currentSessionId

    const collapsedPill = (count: number, target?: NonNullable<typeof state.matters>[number]): ReactElement | null =>
      count > 0 && target != null ? (
        <button
          type="button"
          data-testid="dsha-header-collapsed-alert"
          data-dsha-util-pill="1"
          className={cls(styles.utilPill, styles.warn, styles.collapsedAlert)}
          title={t(`${count} 件其他事项等你拍板 · 点击前往`, `${pluralEn(count, 'matter', 'matters')} awaiting you · Click to open`)}
          aria-label={t(`${count} 件其他事项等你拍板：${target.title}`, `${pluralEn(count, 'matter', 'matters')} awaiting you: ${target.title}`)}
          onClick={() => { if (safeOpenSession(ctx, target.sessionId, lang)) void store.markMatterSeen(target.matterId).catch(() => {}) }}
        >
          <NStateDot state="warning" size={7} />
          <span>
            {String(count)}
            <span className={styles.alertSuffix}>{t(' 件等你拍板', ' awaiting you')}</span>
            <span className={styles.alertShort}>{t(' 待拍板', ' due')}</span>
          </span>
        </button>
      ) : null

    if (!isPrimaryMain && primary?.currentSessionId != null) {
      const mv = matter != null ? matterView(matter, lang) : undefined
      const otherWaiting = awaitingMatters.filter(m => m.matterId !== matter?.matterId)
      const onArchive = (): void => { if (matter != null) lockArchive(() => archiveMatterWithToast(ctx, store, matter, lang, true)) }
      const openMatterPending = (): void => {
        if (typeof document === 'undefined' || matter == null) return
        const focusTarget = (): void => {
          setTimeout(() => {
            const target = document.querySelector(`[data-testid="dsha-view-pending-${matter.matterId}"]`)
            if (target instanceof HTMLElement) {
              target.scrollIntoView({ block: 'nearest' })
              target.focus({ preventScroll: true })
            }
          }, 80)
        }
        const tab = [...document.querySelectorAll('[data-conversation-tabs] [role="tab"], [role="tab"]')].find((x) => {
          const txt = x.textContent
          return txt.includes('进展与成果') || txt.includes('Progress')
        })
        if (tab instanceof HTMLElement) { tab.click(); focusTarget(); return }
        // Narrow layouts move non-first views into the host "More views" menu.
        const more = document.querySelector('[data-conversation-tabs] button[aria-haspopup="menu"], [data-conversation-tabs] button[aria-label*="more" i]')
        if (!(more instanceof HTMLElement)) { toastWarn(t('当前视图暂时无法切换，请手动打开「进展与成果」。', 'Could not switch views; open Progress & Files manually.')); return }
        more.click()
        setTimeout(() => {
          const item = [...document.querySelectorAll('[role="menuitem"]')].find((x) => {
            const txt = x.textContent
            return txt.includes('进展与成果') || txt.includes('Progress')
          })
          if (item instanceof HTMLElement) { item.click(); focusTarget() }
          else toastWarn(t('当前视图暂时无法切换，请手动打开「进展与成果」。', 'Could not switch views; open Progress & Files manually.'))
        }, 80)
      }
      const participants = matter != null
        ? buildMatterParticipants(state, matter, statusMap, sessionsById, archivedSet)
        : []
      const roleEngagements = seat != null && seat.id !== primary.id && matter == null
        ? buildRoleEngagements(state, seat.id, statusMap, sessionsById, archivedSet).filter(e => e.status !== 'archived')
        : []
      const roleMenuItems = (list: readonly MatterRoleParticipant[]) => list.map(p => ({
        id: p.seat.id,
        label: `${p.seat.displayName} · ${p.status === 'waiting'
          ? t('待确认', 'Needs review')
          : p.status === 'running' ? t('办理中', 'Working') : t('已参与', 'Engaged')}`,
      }))
      const onSelectRoleMenu = (seatId: string): void => {
        setMoreRolesOpen(false)
        setCompactRolesOpen(false)
        const target = participants.find(p => p.seat.id === seatId)
        if (target != null) openParticipant(target)
      }
      const roleStrip = participants.length > 0 ? (
        <span className={styles.headerRoles} data-testid="dsha-header-matter-roles">
          <span className={styles.headerRolesWide}>
            {participants.slice(0, 2).map(p => (
              <button
                key={p.seat.id}
                type="button"
                className={styles.headerRoleBtn}
                data-testid={`dsha-header-matter-role-${p.seat.id}`}
                style={{ background: p.seat.color || 'var(--dsha-accent)', color: seatInk(p.seat.color) }}
                title={`${p.seat.displayName} · ${p.childSessionId != null ? t('右栏查看过程', 'Preview run') : t('单独对话', 'Direct chat')}`}
                aria-label={`${p.seat.displayName} · ${p.childSessionId != null ? t('右栏查看过程', 'Preview run') : t('单独对话', 'Direct chat')}`}
                onClick={() => { openParticipant(p) }}
              >
                {seatBadge(p.seat.badge, p.seat.displayName)}
                <span className={styles.headerRoleDot}><NStateDot state={p.dot} size={6} /></span>
              </button>
            ))}
            {participants.length > 2 ? (
              <NMenu
                open={moreRolesOpen}
                align="end"
                side="bottom"
                portal={true}
                data-testid="dsha-header-matter-roles-more"
                items={roleMenuItems(participants.slice(2))}
                onSelect={onSelectRoleMenu}
                onClose={() => { setMoreRolesOpen(false) }}
                anchor={(
                  <button
                    type="button"
                    className={styles.headerRoleMoreBtn}
                    aria-expanded={moreRolesOpen}
                    onClick={() => { setMoreRolesOpen(o => !o) }}
                  >
                    {`+${participants.length - 2}`}
                  </button>
                )}
              />
            ) : null}
          </span>
          <span className={styles.headerRolesCompact}>
            <NMenu
              open={compactRolesOpen}
              align="end"
              side="bottom"
              portal={true}
              data-testid="dsha-header-matter-roles-compact"
              items={roleMenuItems(participants)}
              onSelect={onSelectRoleMenu}
              onClose={() => { setCompactRolesOpen(false) }}
              anchor={(
                <button
                  type="button"
                  className={cls(styles.utilPill, styles.headerRolesCompactBtn)}
                  aria-expanded={compactRolesOpen}
                  aria-label={t(`参与协作的 ${participants.length} 位幕僚`, `${participants.length} participating roles`)}
                  onClick={() => { setCompactRolesOpen(o => !o) }}
                >
                  {t(`${participants.length} 席`, String(participants.length))}
                  {NIcon('ChevronDown', 11)}
                </button>
              )}
            />
          </span>
        </span>
      ) : null
      const roleMattersPill = roleEngagements.length > 0 ? (
        <NMenu
          open={roleMattersOpen}
          align="end"
          side="bottom"
          portal={true}
          data-testid="dsha-header-role-matters-menu"
          items={roleEngagements.map(eng => ({ id: eng.matter.matterId, label: eng.matter.title }))}
          onSelect={(matterId) => {
            setRoleMattersOpen(false)
            const eng = roleEngagements.find(x => x.matter.matterId === matterId)
            if (eng != null) openSessionAndClose(ctx, eng.matter.sessionId)
          }}
          onClose={() => { setRoleMattersOpen(false) }}
          anchor={(
            <button
              type="button"
              data-testid="dsha-header-role-matters"
              data-dsha-util-pill="1"
              className={styles.utilPill}
              aria-expanded={roleMattersOpen}
              onClick={() => { setRoleMattersOpen(o => !o) }}
            >
              {t(`在办 ${roleEngagements.length} 件事`, pluralEn(roleEngagements.length, 'matter', 'matters'))}
              {NIcon('ChevronDown', 11)}
            </button>
          )}
        />
      ) : null
      const topicTitle = activeSid != null
        ? (sessionsById[activeSid]?.displayTitle ?? sessionsById[activeSid]?.title ?? tr('分话题对话', 'Topic thread', lang))
        : ''
      const onArchiveTopic = (): void => {
        if (isTopic && activeSid != null && !archivedSet.has(activeSid)) {
          lockArchive(() => archiveTopicWithToast(ctx, store, { sid: activeSid, title: topicTitle }, lang, true))
        }
      }
      return (
        <span className={styles.headerUtils} data-dsha-header-utils="1">
          {collapsedPill(otherWaiting.length, otherWaiting[0])}
          {roleStrip}
          {roleMattersPill}
          {matter != null && mv != null ? (
            mv.pendingCount > 0 ? (
              <button
                type="button"
                data-testid="dsha-header-matter-tag"
                data-dsha-header-matter-tag="1"
                className={cls(sharedStyles.cabTag, styles.headerMatterTag, mv.cls !== '' && MATTER_TAG_CLASS[mv.cls])}
                title={t('点击查看并答复待拍板项', 'Click to review pending items')}
                onClick={openMatterPending}
              >
                {mv.label}
              </button>
            ) : (
              <span
                className={cls(sharedStyles.cabTag, styles.headerMatterTag, mv.cls !== '' && MATTER_TAG_CLASS[mv.cls])}
                data-dsha-header-matter-tag="1"
                data-testid="dsha-header-matter-tag"
              >
                {mv.label}
              </span>
            )
          ) : seat == null && !isTopic ? smTag(t('临时对话', 'Temporary'), '', { 'data-testid': 'dsha-header-ephemeral-tag' }) : null}
          {matter != null && matter.status !== 'archived'
            ? smBtn(
              'outline',
              <span>
                {'✓ '}
                <span className={styles.archVerb}>{t('办完', '')}</span>
                {t('归档', 'Archive')}
              </span>,
              onArchive,
              { className: styles.matterArchive, disabled: archiving, 'data-testid': 'dsha-header-archive-matter' },
            )
            : isTopic && activeSid != null && !archivedSet.has(activeSid)
              ? smBtn(
                'outline',
                <span>{t('归档', 'Archive')}</span>,
                onArchiveTopic,
                { className: styles.matterArchive, disabled: archiving, 'data-testid': 'dsha-header-archive-topic' },
              )
              : null}
        </span>
      )
    }

    const lifecycle = projectCabinetLifecycle(state)
    const liveLabel = runningCount > 0
      ? t(`${runningCount} 位幕僚办理中`, `${runningCount} working`)
      : nonMatterAlerts > 0 ? t(`${nonMatterAlerts} 项待确认`, `${nonMatterAlerts} needs review`)
        : lifecycle.phase === 'boot_error' || (lifecycle.phase === 'ready' && lifecycle.error != null)
          ? t('幕僚 · 数据不可用', 'Team · unavailable')
          : lifecycle.phase !== 'ready' ? t('幕僚 · 加载中', 'Team · loading')
            : t(`幕僚 · ${specialists.length} 位待命`, `Team · ${specialists.length} ready`)
    const targetPanelId = waitingCount === 0
      && (pendingConflicts > 0 || pendingProposals > 0 || pendingGrowthProposals > 0)
      ? CABINET_MEMORY_PANEL_ID
      : CABINET_PANEL_ID
    return (
      <span className={styles.headerUtils} data-dsha-header-utils="1">
        {collapsedPill(awaitingTotals.matters, topWaitingMatter)}
        <button
          type="button"
          data-testid="dsha-header-cabinet-btn"
          data-dsha-util-pill="1"
          className={cls(styles.utilPill, nonMatterAlerts > 0 && styles.warn)}
          onClick={() => ctx.layout?.selectPanel(targetPanelId)}
        >
          {dot}
          {liveLabel}
        </button>
      </span>
    )
  }
}

export function registerSidebarSlots(ctx: ClientContext, store: CabinetClientStore): void {
  const openSession = (sid: string): void => { void ctx.uiWorkspace?.openSession(sid) }
  ctx.effect(() => {
    const sync = (): void => { syncSurfaceDataset(store.getSnapshot(), mountedSid(ctx)) }
    sync()
    const u1 = store.subscribe(sync)
    const u2 = ctx.sidebarRight?.mounted?.subscribe?.(sync)
    return () => { u1(); u2?.(); if (typeof document !== 'undefined') delete document.documentElement.dataset.dshaSurface }
  }, 'cabinet-client: surface dataset owner')
  // First four registrations remain mounted as the native workspace-list compatibility layer.
  const defs: ReadonlyArray<readonly [name: string, id: string, order: number, comp: SlotComponent]> = [
    ['sidebar.session.row.leading', 'dsh-smart-assistant.seat-leading', 10, createSeatLeading(store)],
    ['sidebar.session.row.hover', 'dsh-smart-assistant.seat-hover', 10, createSeatHover(store)],
    ['sidebar.workspaces.session.menu.item', 'dsh-smart-assistant.close-matter', 340, createCloseMatterMenuItem(store, openSession)],
    ['sidebar.workspaces.session.menu.item', 'dsh-smart-assistant.rotate-seat', 350, createRotateMenuItem(store, openSession)],
    ['conversation.hero.options', 'dsh-smart-assistant.hero-seat', 10, createHeroSeatChip(ctx, store)],
    ['conversation.session.header.actions', 'dsh-smart-assistant.matter-back', -15, createMatterHeaderBack(ctx, store)],
    ['conversation.session.header.utilities', 'dsh-smart-assistant.header-cabinet', 30, createHeaderUtility(ctx, store)],
  ]
  injectSlots(ctx, 'cabinet-client: sidebar slots', slots =>
    defs.map(([name, id, order, comp]) => slots.inject(name, () => slots.register({ name, id, order }, comp))))
}
