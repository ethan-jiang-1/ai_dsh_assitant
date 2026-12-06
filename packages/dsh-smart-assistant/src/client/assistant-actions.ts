/** Native `conversation.chat.assistant-actions`: 1-click memory pin on primary/topic replies with Toast feedback. */
import { CabinetApiError, type CabinetClientStore, isPrimarySurfaceSession, useCabinetState } from './api'
import { injectSlots } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NIcon, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

const PIN_ERR: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  message_not_found: ['未找到该条回复记录，可能已被清理。', 'Reply message was not found.'],
  empty_extract: ['当前回复仅含链接或代码块，没有可摘录的正文要点。', 'Reply only contained links or code blocks; nothing to pin.'],
  restricted_content: ['该内容包含受限外链或模式，无法直接记入长期记忆。', 'Content contains restricted URLs or patterns and cannot be pinned.'],
}
export function createAssistantPinAction(ctx: ClientContext, store: CabinetClientStore): (props: { messageId?: string; sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetAssistantPinAction({ messageId, sessionId }) {
    const lang = useProductLang(), { useState } = reactSurface(), state = useCabinetState(store), [status, setStatus] = useState<'idle' | 'busy' | 'pinned'>('idle')
    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    if (!isPrimarySurfaceSession(state, activeSid) || activeSid === undefined) return null
    const onPin = (): void => {
      if (status !== 'idle') return; setStatus('busy')
      void store.pinMemory(activeSid, messageId).then(
        () => { setStatus('pinned'); showCabinetToast(tr('已送入记忆确认条', 'Queued for memory confirmation', lang), { tone: 'success' }) },
        (err: unknown) => {
          setStatus('idle')
          const code = err instanceof CabinetApiError ? (err.errorCode ?? (err.status === 404 ? 'empty_reply' : err.status === 422 ? 'restricted_content' : '')) : '', pair = PIN_ERR[code]
          showCabinetToast(pair ? tr(pair[0], pair[1], lang) : err instanceof CabinetApiError && err.status === 404 ? tr('当前回复没有可摘录的正文要点。', 'No text content in this reply to remember.', lang)
            : fmtErr(err, lang), { tone: 'warning' })
        })
    }
    return ce('button', { type: 'button', className: `dsha-pin-btn${status === 'pinned' ? ' saved'
      : ''}`, disabled: status !== 'idle', 'data-testid': 'dsha-pin-memory-btn', title: tr('把这条回复的要点送入上方 1 键记忆确认条', 'Send this reply to the 1-click memory confirmation bar', lang), onClick: onPin },
      status === 'pinned' ? NIcon('Check', 12) : NIcon('Think', 12), status === 'pinned' ? tr('已送入确认', 'Queued', lang) : status === 'busy' ? tr('摘录中…', 'Pinning…', lang) : tr('记住这条', 'Remember', lang))
  }
}

export function registerAssistantActions(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: assistant pin-memory action', slots => [
    slots.inject('conversation.chat.assistant-actions', () =>
      slots.register({ name: 'conversation.chat.assistant-actions', id: 'dsh-smart-assistant.pin-memory', order: 25, inject: (sessionId: string) => ({ sessionId }) },
        createAssistantPinAction(ctx, store) as never)),
  ])
}
