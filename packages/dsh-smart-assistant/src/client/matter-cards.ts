/**
 * V5-S3 Native `tool.call.toolview` cards:
 * - `cabinet_open_matter`: Grok-Bot clickable Matter Card inline in Lobby (live status + 1-line summary + 1-click jump).
 * - `cabinet_ask`: Compact specialist handoff card replacing generic JSON rows (tier seal + live status + reader link).
 * @module dsh-smart-assistant/client/matter-cards
 */
import type { CabinetClientStore } from './api'
import { findMatterById, findMatterBySession, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

interface ToolViewBlock {
  readonly phase?: 'preparing' | 'start'
  readonly kind?: 'tool-result'
  readonly argsRaw?: string
  readonly call?: { readonly name: string; readonly argsRaw: string } | null
  readonly content?: readonly { readonly type: string; readonly text?: string }[]
  readonly isError?: boolean
}

export interface CabinetToolViewProps {
  readonly callId: string
  readonly toolName: string
  readonly phase: 'preparing' | 'start' | 'result'
  readonly block: ToolViewBlock
}

function parseArgs(block: ToolViewBlock | undefined): Record<string, unknown> {
  if (!block) return {}
  const raw = block.kind === 'tool-result' ? block.call?.argsRaw : block.argsRaw
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch { return {} }
}

function resultText(block: ToolViewBlock | undefined): string {
  if (!block || !Array.isArray(block.content)) return ''
  return block.content.map(c => (c.type === 'text' && typeof c.text === 'string' ? c.text : '')).join('\n').trim()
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

function tierBadge(preset: string | undefined): string {
  return preset === 'cabinet-sealed' ? 'SEALED' : preset === 'cabinet-external' ? 'EXT' : 'COORD'
}

export function createOpenMatterToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReturnType<typeof ce> {
  return function CabinetOpenMatterCard({ phase, block }) {
    const lang = useProductLang(), { useEffect } = reactSurface(), state = useCabinetState(store)
    const args = parseArgs(block), kv = phase === 'result' ? parseKV(resultText(block)) : {}
    const matterId = kv.matterId || undefined, sessionId = kv.sessionId || undefined
    const matter = findMatterById(state, matterId) ?? findMatterBySession(state, sessionId)

    useEffect(() => {
      if (phase === 'result' && (matterId || sessionId) && matter === undefined) void store.refresh(true)
    }, [phase, matterId, sessionId, matter === undefined])

    const title = matter?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('新独立专事', 'New Matter', lang))
    const initSeatId = kv.initialSeat ?? (typeof args.initialSeat === 'string' ? args.initialSeat.trim() : undefined)
    const initSeat = initSeatId ? state.manifest.seats.find(s => s.id === initSeatId) : undefined
    const summary = matter?.summary ?? (typeof args.brief === 'string' ? args.brief.trim().slice(0, 110) : '')
    const targetSid = matter?.sessionId ?? sessionId
    const isErr = phase === 'result' && (block.isError === true || resultText(block).startsWith('[cabinet_open_matter error]'))

    const status = isErr ? 'error' : phase !== 'result' ? 'opening' : (matter?.status ?? 'active')
    const statusCls = status === 'done' ? 'ok' : status === 'waiting_approval' || status === 'error' ? 'warn' : status === 'archived' ? '' : 'run'
    const statusTxt = status === 'opening' ? tr('立项中…', 'Opening…', lang)
      : status === 'waiting_approval' ? tr('⚠ 待你确认', '⚠ Needs review', lang)
        : status === 'done' ? tr('✓ 已交付', '✓ Ready', lang)
          : status === 'archived' ? tr('已归档', 'Archived', lang)
            : status === 'error' ? tr('立项失败', 'Failed', lang)
              : tr('◉ 执行中', '◉ Active', lang)

    return ce('div', { className: `dsha-matter-card${status === 'archived' ? ' muted' : ''}`, 'data-testid': `dsha-matter-card-${matterId ?? 'pending'}`, 'data-status': status },
      ce('div', { className: 'dsha-matter-hd' },
        ce('span', { className: `dsha-matter-dot${status === 'active' ? ' running' : status === 'waiting_approval' ? ' warn' : ''}` }, tr('事', 'M', lang)),
        ce('strong', { className: 'dsha-matter-title' }, title),
        ce('span', { className: `dsha-cab-tag ${statusCls}` }, statusTxt),
        initSeat ? ce('span', { className: 'dsha-cab-tag' }, `${initSeat.displayName} · ${tierBadge(initSeat.preset)}`) : null),
      summary ? ce('div', { className: 'dsha-matter-sum' }, summary) : null,
      ce('div', { className: 'dsha-matter-act' },
        matter && matter.deliverableDirs.length > 0 ? ce('span', { className: 'dsha-cab-tag ok' }, tr(`📎 ${String(matter.deliverableDirs.length)} 份交付物`, `📎 ${String(matter.deliverableDirs.length)} file(s)`, lang)) : null,
        targetSid
          ? ce('button', {
              type: 'button',
              className: 'dsha-reader-btn pri',
              'data-testid': `dsha-matter-open-${matterId ?? targetSid}`,
              onClick: () => ctx.uiWorkspace?.openSession(targetSid),
            }, tr('进入独立对话 →', 'Open Matter →', lang))
          : ce('span', { className: 'dsha-view-muted' }, isErr ? resultText(block) : tr('正在准备独立会话…', 'Preparing thread…', lang))))
  }
}

export function createCabinetAskToolView(ctx: ClientContext, store: CabinetClientStore): (props: CabinetToolViewProps) => ReturnType<typeof ce> {
  return function CabinetAskCard({ phase, block }) {
    const lang = useProductLang(), state = useCabinetState(store)
    const args = parseArgs(block), kv = phase === 'result' ? parseKV(resultText(block)) : {}
    const dispatchId = kv.dispatchId || undefined
    const toId = kv.to ?? (typeof args.to === 'string' ? args.to.trim() : '')
    const seat = state.manifest.seats.find(s => s.id === toId)
    const dispatch = dispatchId
      ? (state.recentDispatches ?? []).find(d => d.dispatchId === dispatchId) ?? (state.activeDispatches ?? []).find(d => d.dispatchId === dispatchId)
      : undefined
    const title = dispatch?.title ?? kv.title ?? (typeof args.title === 'string' && args.title.trim() ? args.title.trim() : tr('专席隔离委派', 'Specialist Handoff', lang))
    const status = dispatch?.status ?? (phase !== 'result' ? 'running' : (block.isError ? 'error' : 'running'))
    const statusCls = status === 'done' ? 'ok' : status === 'waiting_approval' || status === 'error' || status === 'interrupted' ? 'warn' : 'run'
    const statusTxt = status === 'done' ? tr('✓ 已回流', '✓ Settled', lang)
      : status === 'waiting_approval' ? tr('⚠ 待确认', '⚠ Approval', lang)
        : status === 'error' || status === 'interrupted' ? tr('中断', 'Error', lang)
          : tr('◉ 隔离执行中', '◉ Isolated run', lang)
    const activeSid = ctx.sidebarRight?.mounted?.getSnapshot()

    return ce('div', { className: 'dsha-ask-card', 'data-testid': `dsha-ask-card-${dispatchId ?? (toId || 'pending')}`, 'data-status': status },
      ce('div', { className: 'dsha-matter-hd' },
        ce('span', { className: 'dsha-seat-dot', style: { background: seat?.color || 'var(--dsha-accent)' } }, seat?.badge || '专'),
        ce('strong', { className: 'dsha-matter-title' }, `${seat?.displayName ?? toId} · ${title}`),
        ce('span', { className: 'dsha-cab-tag' }, tierBadge(dispatch?.toPreset ?? seat?.preset)),
        ce('span', { className: `dsha-cab-tag ${statusCls}` }, statusTxt)),
      dispatch?.replyPreview ? ce('div', { className: 'dsha-matter-sum' }, dispatch.replyPreview) : null,
      dispatch?.deliverableDir && activeSid
        ? ce('div', { className: 'dsha-matter-act' },
            ce('button', {
              type: 'button',
              className: 'dsha-reader-btn',
              onClick: () => openDeliverableInReader(ctx, activeSid, { dir: dispatch.deliverableDir!, title: dispatch.title, authorLabel: dispatch.toDisplayName }),
            }, tr('右栏溯源阅读', 'Open in reader', lang)))
        : null)
  }
}

export function registerMatterCards(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return
  ctx.effect(() => {
    const disposers = [
      slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_open_matter' }, createOpenMatterToolView(ctx, store) as never)),
      slots.inject('tool.call.toolview', () => slots.register({ name: 'tool.call.toolview', key: 'cabinet_ask' }, createCabinetAskToolView(ctx, store) as never)),
    ]
    return () => { for (const d of disposers) if (typeof d === 'function') (d as () => void)() }
  }, 'cabinet-client: toolview matter cards')
}
