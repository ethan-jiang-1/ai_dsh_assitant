/**
 * V5-S3 Native `conversation.chat.turnTail` + `tool.call.toolview` cards (`cabinet_open_matter` & `cabinet_ask`).
 * @module dsh-smart-assistant/client/matter-cards
 */
import type { CabinetClientStore } from './api'
import { findMatterById, findMatterBySession, useCabinetState } from './api'
import { deliverableOrFallback, injectSlots, matterStatusInfo, matterView, openSpecialistTarget, renderDeliverableCard, renderMatterPendingBlock, tierBadge } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface, readOptionalService, subscribeOptionalServices } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

interface NativeQuestionOption { readonly label: string; readonly description?: string }
interface NativeQuestionItem { readonly id: string; readonly question: string; readonly options?: readonly NativeQuestionOption[]; readonly multiSelect?: boolean }
interface NativePendingQuestion { readonly callId: string; readonly state: string; readonly questions: readonly NativeQuestionItem[] }

const REC_SUFFIX_RE = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/iu
const splitRecLabel = (raw: string): { readonly label: string; readonly recommended: boolean } => REC_SUFFIX_RE.test(raw) ? { label: raw.replace(REC_SUFFIX_RE, ''), recommended: true } : { label: raw, recommended: false }

const queuedReplyIds = (inbox: unknown): Set<string> => {
  const out = new Set<string>(), rec = inbox as { readonly 'next-step'?: readonly unknown[]; readonly 'next-turn'?: readonly unknown[] } | undefined
  for (const m of [...(rec?.['next-step'] ?? []), ...(rec?.['next-turn'] ?? [])]) { const s = (m as { readonly source?: { readonly kind?: unknown; readonly callId?: unknown } } | null)?.source; if (s?.kind === 'user-question-reply' && typeof s.callId === 'string') out.add(s.callId) }
  return out
}
function useNativePendingQuestions(ctx: ClientContext, sessionId: string | undefined, submitted: readonly string[]): readonly NativePendingQuestion[] {
  const { useEffect, useState } = reactSurface(), [svcEpoch, bumpSvc] = useState(0)
  useEffect(() => subscribeOptionalServices(ctx, () => bumpSvc(n => n + 1)), [ctx.root])
  const readActive = (): readonly NativePendingQuestion[] => {
    if (sessionId === undefined) return []
    const sessions = readOptionalService<ClientContext['sessions']>(ctx, 'sessions'), proj = sessions?.binding?.(sessionId)?.session?.projections, lv = sessions?.list?.getSnapshot?.().projectionsBySession?.[sessionId]?.values
    const snap = (proj?.faceOf?.('userQuestions')?.getSnapshot() ?? lv?.userQuestions) as { readonly active?: readonly NativePendingQuestion[] } | undefined, q = queuedReplyIds(proj?.faceOf?.('inbox')?.getSnapshot() ?? lv?.inbox)
    return (Array.isArray(snap?.active) ? snap.active : []).filter(x => !submitted.includes(x.callId) && !(x.state === 'continued' && q.has(x.callId)))
  }
  const [active, setActive] = useState<readonly NativePendingQuestion[]>(readActive)
  useEffect(() => {
    setActive(readActive()); if (sessionId === undefined) return undefined
    const sessions = readOptionalService<ClientContext['sessions']>(ctx, 'sessions'), proj = sessions?.binding?.(sessionId)?.session?.projections, sync = () => setActive(readActive())
    const u1 = proj?.faceOf?.('userQuestions')?.subscribe?.(sync), u2 = proj?.faceOf?.('inbox')?.subscribe?.(sync), u3 = sessions?.list?.subscribe?.(sync)
    return () => { u1?.(); u2?.(); u3?.() }
  }, [sessionId, svcEpoch, submitted.join(',')])
  return active
}

interface ToolViewBlock {
  readonly name?: string; readonly phase?: 'preparing' | 'start'; readonly kind?: 'tool-result'
  readonly argsRaw?: string; readonly call?: { readonly name: string; readonly argsRaw: string } | null
  readonly content?: readonly { readonly type: string; readonly text?: string }[]; readonly isError?: boolean
}
export interface CabinetToolViewProps { readonly callId: string; readonly toolName: string; readonly phase: 'preparing' | 'start' | 'result'; readonly block: ToolViewBlock }
interface ChatTurnSnapshot {
  readonly locations?: { readonly getTurn?: (turn: number) => readonly string[] }
  readonly nodes?: { readonly get?: (key: string) => { readonly kind?: string; readonly data?: { readonly root?: ToolViewBlock } } | undefined }
}
export interface TurnTailProps { readonly turn: number | { readonly turn: number }; readonly seq: number; readonly useChat?: <T>(selector: (snap: ChatTurnSnapshot) => T) => T }

function parseArgs(block: ToolViewBlock | undefined): Record<string, unknown> {
  const raw = block?.kind === 'tool-result' ? block.call?.argsRaw : block?.argsRaw
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try { const p = JSON.parse(raw) as unknown; return p !== null && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {} } catch { return {} }
}
const resultText = (b: ToolViewBlock | undefined): string => !b || !Array.isArray(b.content) ? '' : b.content.map(c => (c.type === 'text' && typeof c.text === 'string' ? c.text : '')).join('\n').trim()
function parseKV(text: string): Readonly<Record<string, string>> {
  const head = /^\[[^\]]+\]/u.exec(text)?.[0] ?? '', out: Record<string, string> = {}
  for (const seg of head.slice(1, -1).split('|')) { const idx = seg.indexOf('='); if (idx > 0) out[seg.slice(0, idx).trim()] = seg.slice(idx + 1).trim() }
  return out
}

export { openSpecialistTarget }

function renderMatterCard(ctx: ClientContext, store: CabinetClientStore, phase: 'preparing' | 'start' | 'result', block: ToolViewBlock, keyPrefix: string): ReturnType<typeof ce> {
  const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store)
  const args = parseArgs(block), kv = phase === 'result' ? parseKV(resultText(block)) : {}
  const matterId = kv.matterId || undefined, sessionId = kv.sessionId || undefined
  const matter = findMatterById(state, matterId) ?? findMatterBySession(state, sessionId)
  const [pendingAnswers, setPendingAnswers] = useState<Readonly<Record<string, string>>>({})
  const [uqPicks, setUqPicks] = useState<Readonly<Record<string, readonly string[]>>>({})
  const [uqCustom, setUqCustom] = useState<Readonly<Record<string, string>>>({})
  const [uqSubmitted, setUqSubmitted] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (phase === 'result' && (matterId || sessionId) && matter === undefined) void store.refresh(true) }, [phase, matterId, sessionId, matter === undefined])

  const title = matter?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('新事项', 'New Matter', lang))
  const isReused = kv.reused === 'true'
  const initSeatId = kv.initialSeat ?? (typeof args.initialSeat === 'string' ? args.initialSeat.trim() : undefined)
  const initSeat = initSeatId ? state.manifest.seats.find(s => s.id === initSeatId) : undefined
  const summary = matter?.summary ?? (typeof args.brief === 'string' ? args.brief.trim().slice(0, 110) : '')
  const targetSid = matter?.sessionId ?? sessionId
  const nativePending = useNativePendingQuestions(ctx, targetSid, uqSubmitted)
  const firstNativeQ = nativePending[0]
  const isErr = phase === 'result' && (block.isError === true || resultText(block).startsWith('[cabinet_open_matter error]'))
  const status = isErr ? 'error' : phase !== 'result' ? 'opening' : (matter?.status ?? 'active')
  // BUG-111: one derived view drives the label, the pending badge, and the delivery entry.
  const view = matter !== undefined ? matterView(matter, lang) : undefined
  const st = isReused ? { cls: 'ok', txt: tr('已同步更新', 'Updated', lang) }
    : firstNativeQ !== undefined ? { cls: 'warn', txt: tr('等你拍板', 'Awaiting you', lang) }
      : view !== undefined ? { cls: view.cls, txt: view.label } : matterStatusInfo(status, lang)
  const readerSid = ctx.sidebarRight?.mounted?.getSnapshot() ?? targetSid
  const runPending = (work: Promise<unknown>): void => { if (busy) return; setBusy(true); void work.catch((e: unknown) => { showCabinetToast(fmtErr(e, lang), { tone: 'warning' }) }).finally(() => setBusy(false)) }
  const remoteUq = readOptionalService<NonNullable<ClientContext['remote']>['userQuestions']>(ctx, 'remote.userQuestions') ?? (() => {
    try { return readOptionalService<ClientContext['remote']>(ctx, 'remote')?.userQuestions } catch { return undefined }
  })()
  const pickSelected = (q: NativeQuestionItem, callId: string): readonly string[] => {
    const k = `${callId}:${q.id}`, rec = q.options?.filter(o => splitRecLabel(o.label).recommended).map(o => o.label) ?? []
    return uqPicks[k] ?? (rec.length > 0 ? rec : (q.multiSelect !== true && q.options?.[0] ? [q.options[0].label] : []))
  }
  const canInlineAnswer = firstNativeQ !== undefined && firstNativeQ.state === 'continued' && targetSid !== undefined && typeof remoteUq?.answer === 'function'
  const canConfirmUq = canInlineAnswer && firstNativeQ.questions.every(q => pickSelected(q, firstNativeQ.callId).length > 0 || (uqCustom[`${firstNativeQ.callId}:${q.id}`] ?? '').trim() !== '')
  const submitNativeQuestions = (pending: NativePendingQuestion): void => {
    if (!canConfirmUq || targetSid === undefined || typeof remoteUq?.answer !== 'function') { if (targetSid !== undefined) ctx.uiWorkspace?.openSession(targetSid); return }
    const answers = pending.questions.map(q => { const custom = (uqCustom[`${pending.callId}:${q.id}`] ?? '').trim(); return { id: q.id, selected: [...pickSelected(q, pending.callId)], ...(custom !== '' ? { custom } : {}) } })
    runPending(remoteUq.answer(targetSid, pending.callId, { answers }).then(res => { if (res?.ok === false) throw new Error(res.error?.message ?? tr('提交失败', 'Submit failed', lang)); if (res?.value === false) ctx.uiWorkspace?.openSession(targetSid); else { setUqSubmitted(prev => [...prev, pending.callId]); showCabinetToast(tr('已发送你的决定，幕僚正在继续跟进。', 'Decision sent; assistant is continuing.', lang), { tone: 'success' }); return store.refresh(true) } }))
  }
  const deliverableCards = matter !== undefined && targetSid !== undefined ? matter.deliverableDirs.slice(0, 3).map(dir => { const item = deliverableOrFallback(state, dir); return renderDeliverableCard(item, { testId: `${keyPrefix}-deliv-${dir}`, lang, disabled: readerSid === undefined, onOpen: () => { if (readerSid !== undefined) openDeliverableInReader(ctx, readerSid, { dir, title: item.title }) } }) }) : []

  const nativeUqBlock = firstNativeQ !== undefined ? ce('div', { className: 'dsha-uq-block', 'data-testid': `${keyPrefix}-uq-${firstNativeQ.callId}` },
    ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
      ce('span', { className: 'dsha-sec-title' }, tr(`等你拍板（${String(firstNativeQ.questions.length)} 项）`, `${String(firstNativeQ.questions.length)} decision(s)`, lang)),
      canInlineAnswer
        ? NButton({ variant: 'primary', size: 'sm', disabled: busy || !canConfirmUq, 'data-testid': `${keyPrefix}-uq-confirm-${firstNativeQ.callId}`, onClick: () => submitNativeQuestions(firstNativeQ), children: tr('确认决定', 'Confirm', lang) })
        : (targetSid !== undefined ? NButton({ variant: 'primary', size: 'sm', 'data-testid': `${keyPrefix}-uq-open-${firstNativeQ.callId}`, onClick: () => ctx.uiWorkspace?.openSession(targetSid), children: tr('前往专项作答 →', 'Answer in thread →', lang) }) : null)),
    ...firstNativeQ.questions.map(q => {
      const k = `${firstNativeQ.callId}:${q.id}`, selected = pickSelected(q, firstNativeQ.callId)
      return ce('div', { key: q.id, className: 'dsha-uq-item' }, ce('div', { className: 'dsha-uq-q' }, q.question),
        !canInlineAnswer
          ? (q.options?.length ? ce('div', { className: 'dsha-view-muted' }, q.options.map(o => splitRecLabel(o.label).label).join(' / ')) : null)
          : q.options?.length ? ce('div', { className: 'dsha-uq-chips' }, ...q.options.map(opt => {
            const parsed = splitRecLabel(opt.label), isSel = selected.includes(opt.label)
            return ce('button', { key: opt.label, type: 'button', className: `dsha-uq-chip${isSel ? ' selected' : ''}`, 'data-testid': `${keyPrefix}-uq-opt-${q.id}`, onClick: () => setUqPicks(prev => ({ ...prev, [k]: q.multiSelect ? (isSel ? selected.filter(x => x !== opt.label) : [...selected, opt.label]) : [opt.label] })) }, parsed.label, parsed.recommended ? ce('span', { className: 'dsha-uq-rec' }, tr('推荐', 'Rec', lang)) : null)
          })) : ce('input', { className: 'dsha-pending-input', 'data-testid': `${keyPrefix}-uq-custom-${q.id}`, 'aria-label': q.question, value: uqCustom[k] ?? '', placeholder: tr('请写下你的决定…', 'Enter your decision…', lang), onChange: (e: { target: { value: string } }) => setUqCustom(prev => ({ ...prev, [k]: e.target.value })) }))
    })) : null
  const pendingFallbackBlock = nativeUqBlock ?? (matter !== undefined && (matter.pendingItems?.length ?? 0) > 0 ? renderMatterPendingBlock({ store, matter, lang, busy, answers: pendingAnswers, setAnswers: setPendingAnswers, testIdPrefix: keyPrefix, run: runPending }) : matter?.pendingQuestion === true && targetSid !== undefined ? ce('div', { className: 'dsha-uq-block', 'data-testid': `${keyPrefix}-uq-fallback-${matter.matterId}` }, ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } }, ce('span', { className: 'dsha-sec-title' }, tr('待你拍板', 'Awaiting your decision', lang)), NButton({ variant: 'primary', size: 'sm', onClick: () => ctx.uiWorkspace?.openSession(targetSid), children: tr('前往专项作答 →', 'Answer in thread →', lang) }))) : null)

  return ce('div', { className: `dsha-matter-card${status === 'archived' ? ' muted' : ''}`, 'data-testid': `${keyPrefix}-${matterId ?? 'pending'}`, 'data-status': status },
    ce('div', { className: 'dsha-matter-hd' },
      ce('span', { className: `dsha-matter-dot${status === 'active' ? ' running' : status === 'waiting_approval' || view?.awaiting === true || firstNativeQ !== undefined ? ' warn' : ''}` }, tr('事', 'M', lang)),
      ce('strong', { className: 'dsha-matter-title' }, title), ce('span', { className: `dsha-cab-tag ${st.cls}` }, st.txt),
      view !== undefined && view.deliverableDirs.length > 0 ? ce('span', { className: 'dsha-cab-tag ok' }, tr(`📎 ${String(view.deliverableDirs.length)} 份成果`, `📎 ${String(view.deliverableDirs.length)} file(s)`, lang)) : null,
      initSeat ? ce('span', { className: 'dsha-cab-tag' }, `${initSeat.displayName} · ${tierBadge(initSeat.preset, lang)}`) : null),
    summary ? ce('div', { className: 'dsha-matter-sum' }, summary) : null,
    deliverableCards.length > 0 ? ce('div', { className: 'dsha-file-grid', 'data-testid': `${keyPrefix}-delivs-${matterId ?? 'pending'}` }, ...deliverableCards) : null,
    pendingFallbackBlock,
    ce('div', { className: 'dsha-matter-act' }, targetSid ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', style: { marginLeft: 'auto' }, 'data-testid': `${keyPrefix}-open-${matterId ?? targetSid}`, onClick: () => ctx.uiWorkspace?.openSession(targetSid) }, tr('展开卷宗 →', 'Open Matter →', lang)) : ce('span', { className: 'dsha-view-muted' }, isErr ? resultText(block) : tr('正在准备卷宗…', 'Preparing thread…', lang))))
}

export function createOpenMatterToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReturnType<typeof ce> {
  return function CabinetOpenMatterCard({ phase, block }) {
    const lang = useProductLang(), state = useCabinetState(store), args = parseArgs(block), kv = phase === 'result' ? parseKV(resultText(block)) : {}
    const matterId = kv.matterId || undefined, sessionId = kv.sessionId || undefined
    const matter = findMatterById(state, matterId) ?? findMatterBySession(state, sessionId)
    const title = matter?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('新事项', 'New Matter', lang))
    const targetSid = matter?.sessionId ?? sessionId, isErr = phase === 'result' && (block.isError === true || resultText(block).startsWith('[cabinet_open_matter error]'))
    const view = matter !== undefined ? matterView(matter, lang) : undefined
    const st = kv.reused === 'true' ? { cls: 'ok', txt: tr('已同步更新', 'Updated', lang) } : view !== undefined ? { cls: view.cls, txt: view.label } : matterStatusInfo(isErr ? 'error' : phase !== 'result' ? 'opening' : (matter?.status ?? 'active'), lang)
    return ce('div', { className: 'dsha-matter-tool-row', 'data-testid': `dsha-matter-tool-${matterId ?? 'pending'}`, 'data-status': matter?.status ?? (isErr ? 'error' : 'opening') },
      ce('span', { className: 'dsha-matter-dot' }, tr('事', 'M', lang)),
      ce('span', { className: 'dsha-matter-title' }, title),
      ce('span', { className: `dsha-cab-tag ${st.cls}` }, st.txt),
      targetSid ? ce('button', { type: 'button', className: 'dsha-reader-btn', style: { marginLeft: 'auto' }, 'data-testid': `dsha-matter-tool-open-${matterId ?? targetSid}`, onClick: () => ctx.uiWorkspace?.openSession(targetSid) }, tr('展开 →', 'Open →', lang)) : null)
  }
}

function TurnMatterCardItem({ ctx, store, block }: { readonly ctx: ClientContext; readonly store: CabinetClientStore; readonly block: ToolViewBlock }): ReturnType<typeof ce> {
  return renderMatterCard(ctx, store, block.kind === 'tool-result' ? 'result' : (block.phase ?? 'start'), block, 'dsha-turn-matter')
}

/** Uncollapsed turn-level Matter Cards rendered directly below the Lobby assistant reply (`conversation.chat.turnTail`). */
export function createMatterTurnTail(ctx: ClientContext, store: CabinetClientStore): (props: TurnTailProps) => ReturnType<typeof ce> | null {
  return function CabinetMatterTurnTail({ turn, useChat }) {
    const { useRef } = reactSurface()
    const cacheRef = useRef<{ sig: string; blocks: readonly ToolViewBlock[] }>({ sig: '', blocks: [] })
    const turnNum = typeof turn === 'number' ? turn : turn?.turn
    const blocks = useChat && typeof turnNum === 'number' ? useChat((snap) => {
      const out: ToolViewBlock[] = [], sigParts: string[] = []
      for (const k of snap?.locations?.getTurn?.(turnNum) ?? []) {
        const node = snap?.nodes?.get?.(k)
        const root = (node?.kind === 'tool-call' || node?.kind === 'tool') ? node.data?.root : undefined
        if (root !== undefined && (root.name === 'cabinet_open_matter' || root.call?.name === 'cabinet_open_matter')) {
          out.push(root); sigParts.push(`${k}:${root.kind ?? root.phase ?? ''}:${resultText(root).length}`)
        }
      }
      const sig = sigParts.join('|')
      if (sig === cacheRef.current.sig) return cacheRef.current.blocks
      cacheRef.current = { sig, blocks: out }
      return out
    }) : []
    return blocks.length === 0 ? null : ce('div', { className: 'dsha-turn-matters', 'data-testid': 'dsha-turn-matter-cards' }, ...blocks.map((block, i) => ce(TurnMatterCardItem, { key: String(i), ctx, store, block })))
  }
}

const ASK_STATUS: Readonly<Record<string, readonly [cls: string, zh: string, en: string]>> = { done: ['ok', '✓ 已回流', '✓ Settled'], waiting_approval: ['warn', '⚠ 待确认', '⚠ Approval'], busy: ['warn', '专席繁忙未派发', 'Advisor busy'], error: ['warn', '中断', 'Error'], interrupted: ['warn', '中断', 'Error'] }
function parseAskResultFallback(raw: string): { readonly status: string; readonly summary?: string } {
  const kind = /^\[cabinet_ask\s+([a-z_]+)/u.exec(raw)?.[1]
  const status = kind === 'completed' ? 'done' : kind === 'busy_with_user' ? 'busy' : kind === 'awaiting_principal_in_advisor_session' ? 'waiting_approval' : kind === 'error' ? 'error' : kind === 'dispatched' ? 'running' : 'running'
  const body = raw.replace(/^\[cabinet_ask[^\]]*\]\s*/u, '').trim()
  return { status, ...(body !== '' && status !== 'running' ? { summary: body.slice(0, 200) } : {}) }
}
export function createCabinetAskToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReturnType<typeof ce> {
  return function CabinetAskCard({ phase, block }) {
    const lang = useProductLang(), state = useCabinetState(store), args = parseArgs(block), rawText = phase === 'result' ? resultText(block) : '', kv = phase === 'result' ? parseKV(rawText) : {}, dispatchId = kv.dispatchId || undefined, toId = kv.to ?? (typeof args.to === 'string' ? args.to.trim() : ''), seat = state.manifest.seats.find(s => s.id === toId)
    const dispatch = dispatchId ? (state.recentDispatches ?? []).find(d => d.dispatchId === dispatchId) ?? (state.activeDispatches ?? []).find(d => d.dispatchId === dispatchId) : undefined
    const fb = phase === 'result' && dispatch === undefined ? parseAskResultFallback(rawText) : undefined
    const title = dispatch?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('幕僚协同办理', 'Specialist Handoff', lang)), status = dispatch?.status ?? (phase !== 'result' ? 'running' : (block.isError ? 'error' : (fb?.status ?? 'running'))), [statusCls, statusZh, statusEn] = ASK_STATUS[status] ?? ['run', '◉ 幕僚办理中', '◉ Working'], activeSid = ctx.sidebarRight?.mounted?.getSnapshot(), preview = dispatch?.replyPreview ?? fb?.summary
    return ce('div', { className: 'dsha-ask-card', 'data-testid': `dsha-ask-card-${dispatchId ?? (toId || 'pending')}`, 'data-status': status },
      ce('div', { className: 'dsha-matter-hd' }, ce('span', { className: 'dsha-seat-dot', style: { background: seat?.color || 'var(--dsha-accent)' } }, seat?.badge || '专'), ce('strong', { className: 'dsha-matter-title' }, `${seat?.displayName ?? toId} · ${title}`), ce('span', { className: 'dsha-cab-tag' }, tierBadge(dispatch?.toPreset ?? seat?.preset, lang)), ce('span', { className: `dsha-cab-tag ${statusCls}` }, tr(statusZh, statusEn, lang))),
      preview ? ce('div', { className: 'dsha-matter-sum' }, preview) : null,
      dispatch && (dispatch.toSessionId || (dispatch.deliverableDir && activeSid)) ? ce('div', { className: 'dsha-matter-act' }, dispatch.toSessionId ? ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => openSpecialistTarget(ctx, dispatch) }, dispatch.executionMode === 'subagent' ? tr('右栏查看过程', 'Inspect in right pane', lang) : tr('查看幕僚对话', 'Open advisor chat', lang)) : null, dispatch.deliverableDir && activeSid ? ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => openDeliverableInReader(ctx, activeSid, { dir: dispatch.deliverableDir!, title: dispatch.title, authorLabel: dispatch.toDisplayName }) }, tr('对照核验文档', 'Open in reader', lang)) : null) : null)
  }
}

export function registerMatterCards(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: toolview & turnTail matter cards', slots => [
    slots.inject('conversation.chat.turnTail', () => slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-smart-assistant.matter-turn-cards', order: 15 }, createMatterTurnTail(ctx, store) as never)),
    slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_open_matter' }, createOpenMatterToolView(ctx, store) as never)),
    slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_ask' }, createCabinetAskToolView(ctx, store) as never)),
  ])
}
