/**
 * V5-S3 Native `conversation.chat.turnTail` + `tool.call.toolview` cards (`cabinet_open_matter` & `cabinet_ask`).
 * @module dsh-smart-assistant/client/matter-cards
 */
import type { DispatchRecord } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findMatterById, findMatterBySession, useCabinetState } from './api'
import { matterStatusInfo, matterView, renderDeliverableCard, renderPendingItemsBlock, tierBadge } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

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

/** Open a specialist dispatch cleanly: subagents open in DSH's native right-sidebar split pane (`subagentchat`), root seats open in workspace. */
export function openSpecialistTarget(ctx: ClientContext, dispatch: Pick<DispatchRecord, 'executionMode' | 'childSessionId' | 'toSessionId' | 'fromSessionId'>): void {
  const childId = dispatch.childSessionId ?? dispatch.toSessionId
  if (dispatch.executionMode === 'subagent' && childId && dispatch.fromSessionId && typeof ctx.sidebarRight?.openResource === 'function') {
    const query = new URLSearchParams({ parent: dispatch.fromSessionId, mode: 'continuable' })
    ctx.sidebarRight.openResource(`dsh-resource://subagentchat/session/${encodeURIComponent(childId)}?${query.toString()}`, { kind: 'subagentchat', preferNewPane: true })
    return
  }
  if (dispatch.toSessionId) ctx.uiWorkspace?.openSession(dispatch.toSessionId)
}

function renderMatterCard(ctx: ClientContext, store: CabinetClientStore, phase: 'preparing' | 'start' | 'result', block: ToolViewBlock, keyPrefix: string): ReturnType<typeof ce> {
  const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store)
  const args = parseArgs(block), kv = phase === 'result' ? parseKV(resultText(block)) : {}
  const matterId = kv.matterId || undefined, sessionId = kv.sessionId || undefined
  const matter = findMatterById(state, matterId) ?? findMatterBySession(state, sessionId)
  const [pendingAnswers, setPendingAnswers] = useState<Readonly<Record<string, string>>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (phase === 'result' && (matterId || sessionId) && matter === undefined) void store.refresh(true) }, [phase, matterId, sessionId, matter === undefined])

  const title = matter?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('新独立专事', 'New Matter', lang))
  const initSeatId = kv.initialSeat ?? (typeof args.initialSeat === 'string' ? args.initialSeat.trim() : undefined)
  const initSeat = initSeatId ? state.manifest.seats.find(s => s.id === initSeatId) : undefined
  const summary = matter?.summary ?? (typeof args.brief === 'string' ? args.brief.trim().slice(0, 110) : '')
  const targetSid = matter?.sessionId ?? sessionId
  const isErr = phase === 'result' && (block.isError === true || resultText(block).startsWith('[cabinet_open_matter error]'))
  const status = isErr ? 'error' : phase !== 'result' ? 'opening' : (matter?.status ?? 'active')
  // BUG-111: one derived view drives the label, the pending badge, and the delivery entry.
  const view = matter !== undefined ? matterView(matter, lang) : undefined
  const st = view !== undefined ? { cls: view.cls, txt: view.label } : matterStatusInfo(status, lang)
  const readerSid = ctx.sidebarRight?.mounted?.getSnapshot() ?? targetSid
  const runPending = (work: Promise<unknown>): void => { if (busy) return; setBusy(true); void work.catch(() => {}).finally(() => setBusy(false)) }
  const deliverableCards = matter !== undefined && targetSid !== undefined
    ? matter.deliverableDirs
      .map(dir => state.deliverables.find(item => item.dir === dir) ?? { dir, title: dir.split('/').pop() ?? dir, files: [], updatedAt: '' })
      .slice(0, 3)
      .map(item => renderDeliverableCard(item, {
        testId: `${keyPrefix}-deliv-${item.dir}`, lang,
        disabled: readerSid === undefined,
        onOpen: () => { if (readerSid !== undefined) openDeliverableInReader(ctx, readerSid, { dir: item.dir, title: item.title }) },
      }))
    : []

  return ce('div', { className: `dsha-matter-card${status === 'archived' ? ' muted' : ''}`, 'data-testid': `${keyPrefix}-${matterId ?? 'pending'}`, 'data-status': status },
    ce('div', { className: 'dsha-matter-hd' },
      ce('span', { className: `dsha-matter-dot${status === 'active' ? ' running' : status === 'waiting_approval' || view?.awaiting === true ? ' warn' : ''}` }, tr('事', 'M', lang)),
      ce('strong', { className: 'dsha-matter-title' }, title),
      ce('span', { className: `dsha-cab-tag ${st.cls}` }, st.txt),
      view !== undefined && view.deliverableDirs.length > 0 ? ce('span', { className: 'dsha-cab-tag ok' }, tr(`📎 ${String(view.deliverableDirs.length)} 份交付物`, `📎 ${String(view.deliverableDirs.length)} file(s)`, lang)) : null,
      initSeat ? ce('span', { className: 'dsha-cab-tag' }, `${initSeat.displayName} · ${tierBadge(initSeat.preset)}`) : null),
    summary ? ce('div', { className: 'dsha-matter-sum' }, summary) : null,
    deliverableCards.length > 0 ? ce('div', { className: 'dsha-file-grid', 'data-testid': `${keyPrefix}-delivs-${matterId ?? 'pending'}` }, ...deliverableCards) : null,
    matter !== undefined && (matter.pendingItems?.length ?? 0) > 0
      ? renderPendingItemsBlock({
        matter, lang, busy, answers: pendingAnswers, testIdPrefix: keyPrefix,
        onAnswerChange: (itemId, value) => setPendingAnswers(prev => ({ ...prev, [`${matter.matterId}:${itemId}`]: value })),
        onSubmitItem: itemId => { const val = pendingAnswers[`${matter.matterId}:${itemId}`]; runPending(store.answerMatterPendingItems({ matterId: matter.matterId, itemId, ...(val ? { answer: val } : {}) })) },
        onSubmitAll: () => runPending(store.answerMatterPendingItems({ matterId: matter.matterId })),
      })
      : null,
    ce('div', { className: 'dsha-matter-act' },
      targetSid
        ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', style: { marginLeft: 'auto' }, 'data-testid': `${keyPrefix}-open-${matterId ?? targetSid}`, onClick: () => ctx.uiWorkspace?.openSession(targetSid) }, tr('进入独立对话 →', 'Open Matter →', lang))
        : ce('span', { className: 'dsha-view-muted' }, isErr ? resultText(block) : tr('正在准备独立会话…', 'Preparing thread…', lang))))
}

export function createOpenMatterToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReturnType<typeof ce> {
  return function CabinetOpenMatterCard({ phase, block }) { return renderMatterCard(ctx, store, phase, block, 'dsha-matter-card') }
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

export function createCabinetAskToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReturnType<typeof ce> {
  return function CabinetAskCard({ phase, block }) {
    const lang = useProductLang(), state = useCabinetState(store)
    const args = parseArgs(block), kv = phase === 'result' ? parseKV(resultText(block)) : {}
    const dispatchId = kv.dispatchId || undefined, toId = kv.to ?? (typeof args.to === 'string' ? args.to.trim() : '')
    const seat = state.manifest.seats.find(s => s.id === toId)
    const dispatch = dispatchId ? (state.recentDispatches ?? []).find(d => d.dispatchId === dispatchId) ?? (state.activeDispatches ?? []).find(d => d.dispatchId === dispatchId) : undefined
    const title = dispatch?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('专席隔离委派', 'Specialist Handoff', lang))
    const status = dispatch?.status ?? (phase !== 'result' ? 'running' : (block.isError ? 'error' : 'running'))
    const statusCls = status === 'done' ? 'ok' : status === 'waiting_approval' || status === 'error' || status === 'interrupted' ? 'warn' : 'run'
    const statusTxt = status === 'done' ? tr('✓ 已回流', '✓ Settled', lang) : status === 'waiting_approval' ? tr('⚠ 待确认', '⚠ Approval', lang) : status === 'error' || status === 'interrupted' ? tr('中断', 'Error', lang) : tr('◉ 隔离执行中', '◉ Isolated run', lang)
    const activeSid = ctx.sidebarRight?.mounted?.getSnapshot()

    return ce('div', { className: 'dsha-ask-card', 'data-testid': `dsha-ask-card-${dispatchId ?? (toId || 'pending')}`, 'data-status': status },
      ce('div', { className: 'dsha-matter-hd' },
        ce('span', { className: 'dsha-seat-dot', style: { background: seat?.color || 'var(--dsha-accent)' } }, seat?.badge || '专'),
        ce('strong', { className: 'dsha-matter-title' }, `${seat?.displayName ?? toId} · ${title}`),
        ce('span', { className: 'dsha-cab-tag' }, tierBadge(dispatch?.toPreset ?? seat?.preset)),
        ce('span', { className: `dsha-cab-tag ${statusCls}` }, statusTxt)),
      dispatch?.replyPreview ? ce('div', { className: 'dsha-matter-sum' }, dispatch.replyPreview) : null,
      dispatch && (dispatch.toSessionId || (dispatch.deliverableDir && activeSid))
        ? ce('div', { className: 'dsha-matter-act' },
            dispatch.toSessionId ? ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => openSpecialistTarget(ctx, dispatch) }, dispatch.executionMode === 'subagent' ? tr('右栏透视专席', 'Inspect in right pane', lang) : tr('查看专席', 'Open seat', lang)) : null,
            dispatch.deliverableDir && activeSid ? ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => openDeliverableInReader(ctx, activeSid, { dir: dispatch.deliverableDir!, title: dispatch.title, authorLabel: dispatch.toDisplayName }) }, tr('右栏溯源阅读', 'Open in reader', lang)) : null)
        : null)
  }
}

export function registerMatterCards(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => {
    const disposers = [
      slots.inject('conversation.chat.turnTail', () => slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-smart-assistant.matter-turn-cards', order: 15 }, createMatterTurnTail(ctx, store) as never)),
      slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_open_matter' }, createOpenMatterToolView(ctx, store) as never)),
      slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_ask' }, createCabinetAskToolView(ctx, store) as never)),
    ]
    return () => { for (const d of disposers) if (typeof d === 'function') (d as () => void)() }
  }, 'cabinet-client: toolview & turnTail matter cards')
}
