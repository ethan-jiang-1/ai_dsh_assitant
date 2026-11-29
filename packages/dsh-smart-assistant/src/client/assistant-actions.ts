/** V4-S2 native `conversation.chat.assistant-actions`: 1-click `✦ 记住这条` memory pin on primary/topic replies. */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, findSeatBySession, isPrimaryTopicSession, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'

export function createAssistantPinAction(ctx: ClientContext, store: CabinetClientStore): (props: { readonly messageId?: string; readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetAssistantPinAction({ messageId, sessionId }) {
    const lang = useProductLang()
    const { useState } = reactSurface()
    const state = useCabinetState(store)
    const [status, setStatus] = useState<'idle' | 'busy' | 'pinned'>('idle')

    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    if (activeSid === undefined) return null
    const primary = findPrimarySeat(state)
    const seat = findSeatBySession(state, activeSid)
    const isPrimary = primary !== undefined && (isPrimaryTopicSession(state, activeSid) || (seat !== undefined && seat.id === primary.id))
    if (!isPrimary) return null

    const onPin = (): void => {
      if (status !== 'idle') return
      setStatus('busy')
      void store.pinMemory(activeSid, messageId)
        .then(() => setStatus('pinned'), () => setStatus('idle'))
    }

    return ce('button', {
      type: 'button',
      className: `dsha-pin-btn${status === 'pinned' ? ' saved' : ''}`,
      disabled: status !== 'idle',
      'data-testid': 'dsha-pin-memory-btn',
      title: tr('把这条回复的要点送入上方 1 键记忆确认条', 'Send this reply to the 1-click memory confirmation bar', lang),
      onClick: onPin,
    }, status === 'pinned'
      ? tr('✓ 已送入确认', '✓ Queued', lang)
      : status === 'busy'
        ? tr('摘录中…', 'Pinning…', lang)
        : tr('✦ 记住这条', '✦ Remember', lang))
  }
}

export function registerAssistantActions(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return
  ctx.effect(() => {
    const dispose = slots.inject('conversation.chat.assistant-actions', () => slots.register({
      name: 'conversation.chat.assistant-actions',
      id: 'dsh-smart-assistant.pin-memory',
      order: 25,
      inject: (sessionId: string) => ({ sessionId }),
    }, createAssistantPinAction(ctx, store) as never))
    return () => { if (typeof dispose === 'function') (dispose as () => void)() }
  }, 'cabinet-client: assistant pin-memory action')
}
