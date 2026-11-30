/** Native `conversation.chat.assistant-actions`: 1-click memory pin on primary/topic replies with Toast feedback. */
import type { CabinetClientStore } from './api'
import { isPrimarySurfaceSession, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { NIcon, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

export function createAssistantPinAction(ctx: ClientContext, store: CabinetClientStore): (props: { readonly messageId?: string; readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetAssistantPinAction({ messageId, sessionId }) {
    const lang = useProductLang(), { useState } = reactSurface(), state = useCabinetState(store)
    const [status, setStatus] = useState<'idle' | 'busy' | 'pinned'>('idle')
    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    if (!isPrimarySurfaceSession(state, activeSid) || activeSid === undefined) return null

    const onPin = (): void => {
      if (status !== 'idle') return
      setStatus('busy')
      void store.pinMemory(activeSid, messageId).then(
        () => { setStatus('pinned'); showCabinetToast(tr('已送入记忆确认条', 'Queued for memory confirmation', lang), { tone: 'success' }) },
        () => setStatus('idle'),
      )
    }

    return ce('button', {
      type: 'button', className: `dsha-pin-btn${status === 'pinned' ? ' saved' : ''}`, disabled: status !== 'idle',
      'data-testid': 'dsha-pin-memory-btn',
      title: tr('把这条回复的要点送入上方 1 键记忆确认条', 'Send this reply to the 1-click memory confirmation bar', lang),
      onClick: onPin,
    },
    status === 'pinned' ? NIcon('Check', 12) : NIcon('Think', 12),
    status === 'pinned' ? tr('已送入确认', 'Queued', lang) : status === 'busy' ? tr('摘录中…', 'Pinning…', lang) : tr('记住这条', 'Remember', lang))
  }
}

export function registerAssistantActions(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => {
    const dispose = slots.inject('conversation.chat.assistant-actions', () => slots.register({
      name: 'conversation.chat.assistant-actions', id: 'dsh-smart-assistant.pin-memory', order: 25,
      inject: (sessionId: string) => ({ sessionId }),
    }, createAssistantPinAction(ctx, store) as never))
    return () => { if (typeof dispose === 'function') (dispose as () => void)() }
  }, 'cabinet-client: assistant pin-memory action')
}
