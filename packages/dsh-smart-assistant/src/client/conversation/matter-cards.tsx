/**
 * V5-S3 Native `conversation.chat.turnTail` + `tool.call.toolview` cards (`cabinet_open_matter` & `cabinet_ask`).
 * @module dsh-smart-assistant/client/conversation/matter-cards
 */
import { seatInk } from '../contract/cards'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { findMatterById, findMatterBySession, useCabinetState, type CabinetClientStore } from '../contract/api'
import {
  deliverableOrFallback, injectSlots, matterDeliverableDirs, matterStatusInfo, matterView,
  openSpecialistTarget, renderDeliverableCard, renderDispatchActions, renderMatterPendingBlock, tierBadge,
} from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, pluralEn, tr, useT } from '../contract/i18n'
import { openDeliverableInReader } from '../contract/navigation'
import { cabBetween as between, cabTag, cls, rdrBtn, showCabinetToast, smBtn, toastWarn, useBusyLock } from '../contract/primitives'
import { mountedSid, readOptionalService, subscribeOptionalServices } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './conversation.module.css'

interface NativeQuestionOption { label: string; description?: string }
interface NativeQuestionItem { id: string; question: string; options?: readonly NativeQuestionOption[]; multiSelect?: boolean }
interface NativePendingQuestion { callId: string; state: string; questions: readonly NativeQuestionItem[] }

const REC_SUFFIX_RE = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/iu
const splitRecLabel = (raw: string): { label: string; recommended: boolean } =>
  REC_SUFFIX_RE.test(raw) ? { label: raw.replace(REC_SUFFIX_RE, ''), recommended: true } : { label: raw, recommended: false }

const queuedReplyIds = (inbox: unknown): Set<string> => {
  const out = new Set<string>()
  const rec = inbox as { readonly 'next-step'?: readonly unknown[]; readonly 'next-turn'?: readonly unknown[] } | undefined
  for (const m of [...(rec?.['next-step'] ?? []), ...(rec?.['next-turn'] ?? [])]) {
    const s = (m as { source?: { kind?: unknown; callId?: unknown } } | null)?.source
    if (s?.kind === 'user-question-reply' && typeof s.callId === 'string') out.add(s.callId)
  }
  return out
}

function readPendingQuestions(
  ctx: ClientContext,
  sessionId: string | undefined,
  submitted: readonly string[],
): readonly NativePendingQuestion[] {
  if (sessionId == null) return []
  const sessions = readOptionalService(ctx, 'sessions')
  const proj = sessions?.binding?.(sessionId)?.session?.projections
  const lv = sessions?.list?.getSnapshot().projectionsBySession?.[sessionId]?.values
  const snap = (proj?.faceOf?.('userQuestions')?.getSnapshot() ?? lv?.userQuestions) as { active?: readonly NativePendingQuestion[] } | undefined
  const q = queuedReplyIds(proj?.faceOf?.('inbox')?.getSnapshot() ?? lv?.inbox)
  const rawActive = snap?.active
  const activeList: readonly NativePendingQuestion[] = Array.isArray(rawActive) ? (rawActive as readonly NativePendingQuestion[]) : []
  return activeList.filter(x => !submitted.includes(x.callId) && !(x.state === 'continued' && q.has(x.callId)))
}

function useNativePendingQuestions(
  ctx: ClientContext,
  sessionId: string | undefined,
  submitted: readonly string[],
): readonly NativePendingQuestion[] {
  const [svcEpoch, bumpSvc] = useState(0)
  useEffect(() => subscribeOptionalServices(ctx, () => { bumpSvc(n => n + 1) }), [ctx])
  const submittedSig = submitted.join(',')
  const [active, setActive] = useState<readonly NativePendingQuestion[]>(() => readPendingQuestions(ctx, sessionId, submitted))
  useEffect(() => {
    const submittedNow = submittedSig === '' ? [] : submittedSig.split(',')
    setActive(readPendingQuestions(ctx, sessionId, submittedNow))
    if (sessionId == null) return undefined
    const sessions = readOptionalService(ctx, 'sessions')
    const proj = sessions?.binding?.(sessionId)?.session?.projections
    const sync = (): void => { setActive(readPendingQuestions(ctx, sessionId, submittedNow)) }
    const ds = [proj?.faceOf?.('userQuestions')?.subscribe(sync), proj?.faceOf?.('inbox')?.subscribe(sync), sessions?.list?.subscribe?.(sync)]
    return () => { ds.forEach(d => d?.()) }
  }, [ctx, sessionId, svcEpoch, submittedSig])
  return active
}

interface ToolViewBlock {
  callId?: string
  name?: string
  phase?: 'preparing' | 'start'
  kind?: 'tool-result'
  argsRaw?: string
  call?: { name: string; argsRaw: string } | null
  content?: readonly { type: string; text?: string }[]
  meta?: unknown
  isError?: boolean
}
export interface CabinetToolViewProps { callId: string; toolName: string; phase: 'preparing' | 'start' | 'result'; block: ToolViewBlock }
export interface ChatTurnSnapshot {
  locations?: { getTurn?: (turn: number) => readonly string[] }
  nodes?: { get?: (key: string) => { kind?: string; data?: { root?: ToolViewBlock } } | undefined }
}
export interface TurnTailProps { turn: number | { turn: number }; seq: number; useChat?: <T>(selector: (snap: ChatTurnSnapshot) => T) => T }

function parseArgs(block: ToolViewBlock | undefined): Record<string, unknown> {
  const raw = block?.kind === 'tool-result' ? block.call?.argsRaw : block?.argsRaw
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try {
    const p: unknown = JSON.parse(raw)
    return p !== null && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {}
  } catch { return {} }
}

const resultText = (b: ToolViewBlock | undefined): string => {
  const blocks = b?.content
  if (!Array.isArray(blocks)) return ''
  return (blocks as ReadonlyArray<{ type: string; text?: string }>)
    .map(c => (c.type === 'text' && typeof c.text === 'string' ? c.text : ''))
    .join('\n')
    .trim()
}

const NEEDS_CHOICE_PREFIX = '[cabinet_open_matter needs_choice'

/** A `needs_choice` result is a ledger comparison request, not a Matter card. */
function isNeedsChoiceResult(block: ToolViewBlock | undefined): boolean {
  return block !== undefined && resultText(block).startsWith(NEEDS_CHOICE_PREFIX)
}

function parseKV(text: string): Readonly<Record<string, string>> {
  const head = /^\[[^\]]+\]/u.exec(text)?.[0] ?? ''
  const out: Record<string, string> = {}
  for (const seg of head.slice(1, -1).split('|')) {
    const idx = seg.indexOf('=')
    if (idx > 0) out[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim()
  }
  return out
}

export { openSpecialistTarget }

function resolveMatterBase(state: ReturnType<CabinetClientStore['getSnapshot']>, phase: 'preparing' | 'start' | 'result', block: ToolViewBlock, lang: 'zh' | 'en') {
  const args = parseArgs(block)
  const kv = phase === 'result' ? parseKV(resultText(block)) : {}
  const matterId = kv.matterId || undefined
  const sessionId = kv.sessionId || undefined
  const matter = findMatterById(state, matterId) ?? findMatterBySession(state, sessionId)
  const title = matter?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('新事项', 'New Matter', lang))
  const targetSid = matter?.sessionId ?? sessionId
  const isErr = phase === 'result' && (block.isError === true || resultText(block).startsWith('[cabinet_open_matter error]'))
  const view = matter != null ? matterView(matter, lang) : undefined
  const baseSt = kv.reused === 'true'
    ? ({ cls: 'ok', txt: tr('已同步更新', 'Updated', lang) } as const)
    : view != null ? { cls: view.cls, txt: view.label }
      : matterStatusInfo(isErr ? 'error' : phase !== 'result' ? 'opening' : (matter?.status ?? 'active'), lang)
  return { args, kv, matterId, sessionId, matter, title, targetSid, isErr, view, baseSt }
}

function MatterCard({
  ctx,
  store,
  phase,
  block,
  keyPrefix,
}: {
  ctx: ClientContext
  store: CabinetClientStore
  phase: 'preparing' | 'start' | 'result'
  block: ToolViewBlock
  keyPrefix: string
}): ReactElement {
  const [lang, t] = useT()
  const state = useCabinetState(store)
  const { args, kv, matterId, sessionId, matter, title, targetSid, isErr, view, baseSt } = resolveMatterBase(state, phase, block, lang)
  const [pendingAnswers, setPendingAnswers] = useState<Readonly<Record<string, string>>>({})
  const [uqPicks, setUqPicks] = useState<Readonly<Record<string, readonly string[]>>>({})
  const [uqCustom, setUqCustom] = useState<Readonly<Record<string, string>>>({})
  const [uqSubmitted, setUqSubmitted] = useState<readonly string[]>([])
  const [busy, lock] = useBusyLock()
  const matterMissing = matter == null
  useEffect(() => { if (phase === 'result' && (matterId || sessionId) && matterMissing) void store.refresh(true) }, [phase, matterId, sessionId, matterMissing, store])

  const initSeatId = kv.initialSeat ?? (typeof args.initialSeat === 'string' ? args.initialSeat.trim() : undefined)
  const initSeat = initSeatId ? state.manifest.seats.find(s => s.id === initSeatId) : undefined
  const summary = matter?.summary ?? (typeof args.brief === 'string' ? args.brief.trim().slice(0, 110) : '')
  const nativePending = useNativePendingQuestions(ctx, targetSid, uqSubmitted)
  const firstNativeQ = nativePending[0]
  const status = isErr ? 'error' : phase !== 'result' ? 'opening' : (matter?.status ?? 'active')
  const st = firstNativeQ != null && kv.reused !== 'true' ? ({ cls: 'warn', txt: t('等你拍板', 'Awaiting you') } as const) : baseSt
  const readerSid = ctx.sidebarRight?.mounted?.getSnapshot() ?? targetSid
  const runPending = (work: () => Promise<unknown>): void => { lock(() => work().catch((e: unknown) => { toastWarn(fmtErr(e, lang)) })) }
  const remoteUq = readOptionalService(ctx, 'remote.userQuestions') ?? (() => {
    try { return readOptionalService(ctx, 'remote')?.userQuestions } catch { return undefined }
  })()
  const pickSelected = (q: NativeQuestionItem, callId: string): readonly string[] => {
    const k = `${callId}:${q.id}`
    const rec = q.options?.filter(o => splitRecLabel(o.label).recommended).map(o => o.label) ?? []
    return uqPicks[k] ?? (rec.length > 0 ? rec : (q.multiSelect !== true && q.options?.[0] ? [q.options[0].label] : []))
  }
  const canInlineAnswer = firstNativeQ != null && firstNativeQ.state === 'continued' && targetSid != null && typeof remoteUq?.answer === 'function'
  const canConfirmUq = canInlineAnswer
    && firstNativeQ.questions.every(q => pickSelected(q, firstNativeQ.callId).length > 0 || (uqCustom[`${firstNativeQ.callId}:${q.id}`] ?? '').trim() !== '')
  const submitNativeQuestions = (pending: NativePendingQuestion): void => {
    if (remoteUq == null || remoteUq.answer == null || targetSid == null || !canConfirmUq) {
      if (targetSid != null) void ctx.uiWorkspace?.openSession(targetSid)
      return
    }
    const answers = pending.questions.map((q) => {
      const custom = (uqCustom[`${pending.callId}:${q.id}`] ?? '').trim()
      return { id: q.id, selected: [...pickSelected(q, pending.callId)], ...(custom !== '' ? { custom } : {}) }
    })
    runPending(() => {
      if (remoteUq.answer == null) return Promise.resolve(undefined)
      return remoteUq.answer(targetSid, pending.callId, { answers }).then((res) => {
        if (!res.ok) throw new Error(res.error?.message ?? t('提交失败', 'Submit failed'))
        if (res.value === false) void ctx.uiWorkspace?.openSession(targetSid)
        else {
          setUqSubmitted(prev => [...prev, pending.callId])
          showCabinetToast(t('已发送你的决定，幕僚正在继续跟进。', 'Decision sent; assistant is continuing.'), { tone: 'success' })
          return store.refresh(true)
        }
        return undefined
      })
    })
  }
  const visibleDelivDirs = matter != null ? matterDeliverableDirs(state, matter) : []
  const deliverableCards = matter != null && targetSid != null
    ? visibleDelivDirs.slice(0, 3).map((dir) => {
      const item = deliverableOrFallback(state, dir)
      return renderDeliverableCard(item, {
        testId: `${keyPrefix}-deliv-${dir}`,
        lang,
        disabled: readerSid == null,
        onOpen: () => { if (readerSid != null) openDeliverableInReader(ctx, readerSid, { dir, title: item.title }) },
      })
    })
    : []

  const nativeUqBlock = firstNativeQ != null ? (
    <div className={styles.uqBlock} data-testid={`${keyPrefix}-uq-${firstNativeQ.callId}`}>
      {between([
        <span key="ttl" className={sharedStyles.secTitle}>{t(`等你拍板（${firstNativeQ.questions.length} 项）`, pluralEn(firstNativeQ.questions.length, 'decision', 'decisions'))}</span>,
        canInlineAnswer
          ? smBtn('primary', t('确认决定', 'Confirm'), () => { submitNativeQuestions(firstNativeQ) }, {
            key: 'cf', 'data-testid': `${keyPrefix}-uq-confirm-${firstNativeQ.callId}`, disabled: busy || !canConfirmUq,
          })
          : (targetSid != null
            ? smBtn('primary', t('前往专项作答 →', 'Answer in thread →'), () => { void ctx.uiWorkspace?.openSession(targetSid) }, {
              key: 'op', 'data-testid': `${keyPrefix}-uq-open-${firstNativeQ.callId}`,
            })
            : null),
      ])}
      {firstNativeQ.questions.map((q) => {
        const k = `${firstNativeQ.callId}:${q.id}`
        const selected = pickSelected(q, firstNativeQ.callId)
        return (
          <div key={q.id} className={styles.uqItem}>
            <div className={styles.uqQ}>{q.question}</div>
            {!canInlineAnswer ? (
              q.options?.length ? <div className={sharedStyles.viewMuted}>{q.options.map(o => splitRecLabel(o.label).label).join(' / ')}</div> : null
            ) : q.options?.length ? (
              <div className={styles.uqChips} role="group" aria-label={q.question}>
                {q.options.map((opt) => {
                  const parsed = splitRecLabel(opt.label)
                  const isSel = selected.includes(opt.label)
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      data-testid={`${keyPrefix}-uq-opt-${q.id}`}
                      aria-pressed={isSel}
                      {...(isSel ? { 'data-dsha-uq-selected': 'true' } : {})}
                      className={cls(styles.uqChip, isSel && styles.selected)}
                      onClick={() => {
                        setUqPicks(prev => ({
                          ...prev,
                          [k]: q.multiSelect ? (isSel ? selected.filter(x => x !== opt.label) : [...selected, opt.label]) : [opt.label],
                        }))
                      }}
                    >
                      {parsed.label}
                      {parsed.recommended ? <span className={styles.uqRec} data-dsha-uq-rec="1">{t('推荐', 'Rec')}</span> : null}
                    </button>
                  )
                })}
              </div>
            ) : (
              <input
                data-testid={`${keyPrefix}-uq-custom-${q.id}`}
                className={sharedStyles.pendingInput}
                aria-label={q.question}
                value={uqCustom[k] ?? ''}
                placeholder={t('请写下你的决定…', 'Enter your decision…')}
                onChange={(e) => { setUqCustom(prev => ({ ...prev, [k]: e.target.value })) }}
              />
            )}
          </div>
        )
      })}
    </div>
  ) : null

  const pendingFallbackBlock = nativeUqBlock
    ?? (matter != null && (matter.pendingItems?.length ?? 0) > 0
      ? renderMatterPendingBlock({
        store, matter, lang, busy, answers: pendingAnswers, setAnswers: setPendingAnswers, testIdPrefix: keyPrefix, run: runPending,
      })
      : matter?.pendingQuestion === true && targetSid != null ? (
        <div className={styles.uqBlock} data-testid={`${keyPrefix}-uq-fallback-${matter.matterId}`}>
          {between([
            <span key="ttl" className={sharedStyles.secTitle}>{t('待你拍板', 'Awaiting your decision')}</span>,
            smBtn('primary', t('前往专项作答 →', 'Answer in thread →'), () => { void ctx.uiWorkspace?.openSession(targetSid) }, { key: 'op' }),
          ])}
        </div>
      ) : null)

  return (
    <div
      data-testid={`${keyPrefix}-${matterId ?? 'pending'}`}
      data-dsha-matter-card="1"
      className={cls(styles.matterCard, status === 'archived' && styles.muted)}
      data-status={status}
    >
      <div className={styles.matterHd}>
        <span className={cls(sharedStyles.matterDot, status === 'active' ? sharedStyles.running : (status === 'waiting_approval' || view?.awaiting === true || firstNativeQ != null) && sharedStyles.warn)}>
          {t('事', 'M')}
        </span>
        <strong className={styles.matterTitle}>{title}</strong>
        {cabTag(st.txt, st.cls)}
        {visibleDelivDirs.length > 0 ? cabTag(t(`📎 ${visibleDelivDirs.length} 份成果`, `📎 ${pluralEn(visibleDelivDirs.length, 'file', 'files')}`), 'ok') : null}
        {initSeat ? cabTag(`${initSeat.displayName} · ${tierBadge(initSeat.preset, lang)}`) : null}
      </div>
      {summary ? <div className={styles.matterSum}>{summary}</div> : null}
      {deliverableCards.length > 0 ? (
        <div className={sharedStyles.fileGrid} data-dsha-file-grid="1" data-testid={`${keyPrefix}-delivs-${matterId ?? 'pending'}`}>
          {deliverableCards}
        </div>
      ) : null}
      {pendingFallbackBlock}
      <div className={styles.matterAct}>
        {targetSid
          ? rdrBtn(t('展开卷宗 →', 'Open Matter →'), () => { void ctx.uiWorkspace?.openSession(targetSid) }, {
            pri: true, style: { marginLeft: 'auto' }, testId: `${keyPrefix}-open-${matterId ?? targetSid}`,
          })
          : <span className={sharedStyles.viewMuted}>
            {isErr
              ? resultText(block).replace(/^\[cabinet_open_matter error\]\s*/iu, '') || t('未能创建事项，请重试。', 'Could not open matter; please retry.')
              : t('正在准备卷宗…', 'Preparing thread…')}
          </span>}
      </div>
    </div>
  )
}

export function createOpenMatterToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReactElement {
  return function CabinetOpenMatterCard({ phase, block }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    if (isNeedsChoiceResult(block)) {
      const count = Number(/candidates=(\d+)/u.exec(resultText(block))?.[1] ?? Number.NaN)
      return (
        <div className={styles.matterToolRow} data-testid="dsha-matter-tool-needs-choice" data-status="opening">
          <span className={sharedStyles.matterDot}>{t('事', 'M')}</span>
          <span className={styles.matterTitle}>{t('核对已有事项…', 'Checking existing matters…')}</span>
          {Number.isFinite(count) && count > 0 ? cabTag(t(`可比对 ${count} 件`, `${count} similar`), 'run') : null}
        </div>
      )
    }
    const { matterId, matter, title, targetSid, isErr, baseSt } = resolveMatterBase(state, phase, block, lang)
    return (
      <div className={styles.matterToolRow} data-testid={`dsha-matter-tool-${matterId ?? 'pending'}`} data-status={matter?.status ?? (isErr ? 'error' : 'opening')}>
        <span className={sharedStyles.matterDot}>{t('事', 'M')}</span>
        <span className={styles.matterTitle}>{title}</span>
        {cabTag(baseSt.txt, baseSt.cls)}
        {targetSid
          ? rdrBtn(t('展开 →', 'Open →'), () => { void ctx.uiWorkspace?.openSession(targetSid) }, {
            style: { marginLeft: 'auto' }, testId: `dsha-matter-tool-open-${matterId ?? targetSid}`,
          })
          : null}
      </div>
    )
  }
}

interface MatterCardEntry { readonly key: string; readonly block: ToolViewBlock }

function MatterTurnTailWithChat({
  ctx,
  store,
  turnNum,
  useChat,
}: {
  ctx: ClientContext
  store: CabinetClientStore
  turnNum: number
  useChat: <T>(sel: (snap: ChatTurnSnapshot) => T) => T
}): ReactElement | null {
  const cacheRef = useRef<{ sig: string; entries: readonly MatterCardEntry[] }>({ sig: '', entries: [] })
  const selector = (snap: ChatTurnSnapshot): readonly MatterCardEntry[] => {
    const out: MatterCardEntry[] = []
    const sigParts: string[] = []
    for (const k of snap.locations?.getTurn?.(turnNum) ?? []) {
      const node = snap.nodes?.get?.(k)
      const root = (node?.kind === 'tool-call' || node?.kind === 'tool') ? node.data?.root : undefined
      if (root != null && (root.name === 'cabinet_open_matter' || root.call?.name === 'cabinet_open_matter')) {
        if (isNeedsChoiceResult(root)) continue
        out.push({ key: typeof root.callId === 'string' && root.callId !== '' ? root.callId : k, block: root })
        sigParts.push(`${k}:${root.callId ?? ''}:${root.kind ?? root.phase ?? ''}:${resultText(root).length}`)
      }
    }
    const sig = sigParts.join('|')
    if (sig === cacheRef.current.sig) return cacheRef.current.entries
    cacheRef.current = { sig, entries: out }
    return out
  }
  const entries = useChat(selector)
  if (!entries.length) return null
  return (
    <div className={styles.turnMatters} data-testid="dsha-turn-matter-cards">
      {entries.map(({ key, block }) => (
        <MatterCard
          key={key}
          ctx={ctx}
          store={store}
          phase={block.kind === 'tool-result' ? 'result' : (block.phase ?? 'start')}
          block={block}
          keyPrefix="dsha-turn-matter"
        />
      ))}
    </div>
  )
}

/** Uncollapsed turn-level Matter Cards rendered directly below the Lobby assistant reply (`conversation.chat.turnTail`). */
export function createMatterTurnTail(ctx: ClientContext, store: CabinetClientStore): (props: TurnTailProps) => ReactElement | null {
  return function CabinetMatterTurnTail({ turn, useChat }) {
    if (useChat == null) return null
    const turnNum = typeof turn === 'number' ? turn : turn.turn
    return <MatterTurnTailWithChat ctx={ctx} store={store} turnNum={turnNum} useChat={useChat} />
  }
}

const ASK_STATUS: Readonly<Record<string, readonly [cls: '' | 'ok' | 'warn' | 'err' | 'run', zh: string, en: string]>> = {
  done: ['ok', '✓ 已回流', '✓ Settled'],
  waiting_approval: ['warn', '⚠ 待确认', '⚠ Approval'],
  timeout: ['warn', '未在时限内回流', 'Timed out'],
  busy: ['warn', '专席繁忙未派发', 'Advisor busy'],
  error: ['warn', '中断', 'Error'],
  interrupted: ['warn', '中断', 'Error'],
}
const ASK_FALLBACK_STATUS: Readonly<Record<string, string>> = {
  completed: 'done',
  busy_with_user: 'busy',
  awaiting_principal_in_advisor_session: 'waiting_approval',
  error: 'error',
}

function parseAskResultFallback(raw: string): { status: string; summary?: string } {
  const kind = /^\[cabinet_ask\s+([a-z_]+)/u.exec(raw)?.[1]
  const reason = /\breason=([^\s|]+)/u.exec(raw)?.[1]
  const timedOut = reason === 'wait_timeout_90s' || reason === 'caller_aborted' || /wait_timeout|caller_aborted/u.test(raw)
  const status = timedOut ? 'timeout' : ((kind !== undefined ? ASK_FALLBACK_STATUS[kind] : undefined) ?? 'running')
  const body = raw.replace(/^\[cabinet_ask[^\]]*\]\s*/u, '').trim()
  return { status, ...(body !== '' && status !== 'running' ? { summary: body.slice(0, 200) } : {}) }
}

function readMetaDispatchId(meta: unknown): string | undefined {
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return undefined
  const raw = (meta as { readonly dispatchId?: unknown }).dispatchId
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  return trimmed !== '' ? trimmed : undefined
}

export function createCabinetAskToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReactElement {
  return function CabinetAskCard({ phase, block }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const args = parseArgs(block)
    const rawText = phase === 'result' ? resultText(block) : ''
    const kv = phase === 'result' ? parseKV(rawText) : {}
    const dispatchId = readMetaDispatchId(block.meta) ?? (kv.dispatchId || undefined)
    const toId = kv.to ?? (typeof args.to === 'string' ? args.to.trim() : '')
    const seat = state.manifest.seats.find(s => s.id === toId)
    const dispatch = dispatchId
      ? (state.recentDispatches ?? []).find(d => d.dispatchId === dispatchId)
        ?? (state.activeDispatches ?? []).find(d => d.dispatchId === dispatchId)
      : undefined
    const fb = phase === 'result' && dispatch == null ? parseAskResultFallback(rawText) : undefined
    const title = dispatch?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : t('幕僚协同办理', 'Specialist Handoff'))
    const status = dispatch?.status ?? (phase !== 'result' ? 'running' : (block.isError ? 'error' : (fb?.status ?? 'running')))
    const [statusCls, statusZh, statusEn] = ASK_STATUS[status] ?? (['run', '◉ 幕僚办理中', '◉ Working'] as const)
    const activeSid = mountedSid(ctx)
    const dlvDir = dispatch?.deliverableDir
    const preview = dispatch?.replyPreview ?? fb?.summary
    return (
      <div className={styles.askCard} data-testid={`dsha-ask-card-${dispatchId ?? (toId || 'pending')}`} data-status={status}>
        <div className={styles.matterHd}>
          <span className={sharedStyles.seatDot} style={{ background: seat?.color || 'var(--dsha-accent)', color: seatInk(seat?.color) }}>{seat?.badge || tr('专', 'S', lang)}</span>
          <strong className={styles.matterTitle}>{`${seat?.displayName ?? toId} · ${title}`}</strong>
          {cabTag(tierBadge(dispatch?.toPreset ?? seat?.preset, lang))}
          {cabTag(t(statusZh, statusEn), statusCls)}
        </div>
        {preview ? <div className={styles.matterSum}>{preview}</div> : null}
        {dispatch && (dispatch.toSessionId || (dlvDir && activeSid)) ? (
          <div className={styles.matterAct}>{renderDispatchActions(ctx, state, dispatch, { activeSid, lang })}</div>
        ) : null}
      </div>
    )
  }
}

export function registerMatterCards(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: toolview & turnTail matter cards', slots => [
    slots.inject('conversation.chat.turnTail', () => slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-smart-assistant.matter-turn-cards', order: 15 }, createMatterTurnTail(ctx, store))),
    slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_open_matter' }, createOpenMatterToolView(ctx, store))),
    slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_ask' }, createCabinetAskToolView(ctx, store))),
  ])
}
