/** Ambient `conversation.composer.dock` 1-line strip: active background queue, live inbox arrivals, and memory confirmations (0px when idle). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { CABINET_PANEL_ID } from './cabinet-panel'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'

export function createAmbientDock(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetAmbientDock({ sessionId }) {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store), [busy, setBusy] = useState(false)
    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot(), primary = findPrimarySeat(state)
    const isPrimary = primary?.currentSessionId === undefined || activeSid === undefined || activeSid === primary.currentSessionId
    const dispatches = state.activeDispatches ?? [], arrivals = state.inboxArrivals ?? [], proposals = state.memoryProposals ?? []
    const hasRunning = dispatches.some(d => d.status === 'queued' || d.status === 'running' || d.status === 'waiting_approval')

    useEffect(() => {
      if (!isPrimary) return undefined
      const ms = hasRunning ? 2_000 : 6_000
      const timer = setInterval(() => { void store.refresh(true) }, ms)
      return () => { clearInterval(timer) }
    }, [isPrimary, hasRunning])

    if (!isPrimary || (dispatches.length === 0 && arrivals.length === 0 && proposals.length === 0)) return null
    const run = (work: Promise<unknown>): void => { if (busy) return; setBusy(true); void work.catch((e: unknown) => store.setError(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false)) }
    const waiting = dispatches.find(d => d.status === 'waiting_approval'), interrupted = dispatches.find(d => d.status === 'interrupted')
    const topArrival = arrivals[0], pend = proposals.filter(p => p.status === 'pending'), topProp = pend.filter(p => p.origin === 'user-explicit').at(-1) ?? pend.at(-1) ?? proposals.at(-1)

    return ce('div', { className: 'dsha-dock-bar', 'data-testid': 'dsha-ambient-dock' },
      dispatches.length > 0 ? ce('span', { className: `dsha-dock-pill${waiting || interrupted ? ' warn' : ''}`, 'data-testid': 'dsha-dock-dispatches' },
        ce('span', undefined, waiting ? tr(`⚠️ ${waiting.toDisplayName} 等待确认`, `⚠️ ${waiting.toDisplayName} needs approval`, lang) : interrupted ? tr(`⚠️ 后台任务中断：${interrupted.title}`, `⚠️ Interrupted: ${interrupted.title}`, lang) : tr(`⏳ 后台消化中 (${String(dispatches.length)})`, `⏳ Working (${String(dispatches.length)})`, lang)),
        waiting?.toSessionId ? ce('button', { type: 'button', className: 'dsha-dock-btn', onClick: () => ctx.uiWorkspace?.openSession(waiting.toSessionId!) }, tr('去确认', 'Review', lang)) : null,
        interrupted ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-dismiss-dispatch', onClick: () => run(store.dismissDispatch(interrupted.dispatchId)) }, '×') : ce('button', { type: 'button', className: 'dsha-dock-btn ghost', onClick: () => ctx.layout?.selectPanel(CABINET_PANEL_ID) }, tr('详情', 'View', lang))) : null,
      topArrival ? ce('span', { className: 'dsha-dock-pill', 'data-testid': 'dsha-dock-inbox' },
        ce('span', undefined, `📥 ${topArrival.fileName}`),
        ce('button', { type: 'button', className: 'dsha-dock-btn', disabled: busy, 'data-testid': 'dsha-dock-inbox-dispatch', onClick: () => run(store.inboxOp(topArrival.id, 'dispatch')) }, tr('交给主理人拆解', 'Analyze', lang)),
        ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-inbox-dismiss', onClick: () => run(store.inboxOp(topArrival.id, 'dismiss')) }, tr('忽略', 'Dismiss', lang))) : null,
      topProp ? ce('span', { className: `dsha-dock-pill${topProp.status === 'pending' ? ' warn' : ''}`, 'data-testid': 'dsha-dock-memory' },
        ce('span', undefined, topProp.status === 'pending' ? tr(`💡 记住「${topProp.bullet.slice(0, 32)}」？`, `💡 Remember "${topProp.bullet.slice(0, 32)}"?`, lang) : tr(`✓ 已记住「${topProp.bullet.slice(0, 32)}」`, `✓ Remembered "${topProp.bullet.slice(0, 32)}"`, lang)),
        topProp.status === 'pending' ? ce('button', { type: 'button', className: 'dsha-dock-btn', disabled: busy, 'data-testid': 'dsha-dock-mem-confirm', onClick: () => run(store.resolveMemoryProposal(topProp.id, 'confirm')) }, tr('确认', 'Confirm', lang)) : null,
        topProp.status === 'pending' ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-mem-dismiss', onClick: () => run(store.resolveMemoryProposal(topProp.id, 'dismiss')) }, tr('忽略', 'Ignore', lang)) : null,
        topProp.status === 'applied' ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', disabled: busy, 'data-testid': 'dsha-dock-mem-revert', onClick: () => run(store.resolveMemoryProposal(topProp.id, 'revert')) }, tr('撤回', 'Undo', lang)) : null) : null)
  }
}

export function registerAmbientDock(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => { const d = slots.inject('conversation.composer.dock', () => slots.register({ name: 'conversation.composer.dock', id: 'dsh-smart-assistant.ambient-dock', order: 20 }, createAmbientDock(ctx, store) as never)); return () => { if (typeof d === 'function') (d as () => void)() } }, 'cabinet-client: ambient dock')
}
