/** V3.5 Green Box 4 (`conversation.input.left`): restrained per-turn depth (`快答/深想`) and specialist delegation (`请幕僚`) pills. */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, findSeatBySession, isPrimaryTopicSession, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'

export function createComposerControls(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetComposerControls({ sessionId }) {
    const lang = useProductLang()
    const { useEffect, useState } = reactSurface()
    const state = useCabinetState(store)
    const [busy, setBusy] = useState(false)

    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    if (activeSid === undefined) return null

    const primary = findPrimarySeat(state)
    const seat = findSeatBySession(state, activeSid)
    const isTopic = isPrimaryTopicSession(state, activeSid)
    const isPrimary = primary !== undefined && (isTopic || (seat !== undefined && seat.id === primary.id))
    if (!isPrimary) return null

    const intent = state.turnIntentBySession?.[activeSid] ?? { depthMode: 'quick' as const }
    const isDeep = intent.depthMode === 'deep'
    const consultable = primary.canDispatch
      ? state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary.id && primary.canConsult.includes(s.id))
      : []

    const update = (patch: { readonly depthMode?: 'quick' | 'deep'; readonly delegateSeatId?: string | null }): void => {
      if (busy) return
      setBusy(true)
      void store.setTurnIntent(activeSid, patch).catch(() => {}).finally(() => setBusy(false))
    }

    return ce('div', { className: 'dsha-input-bar', 'data-testid': 'dsha-composer-controls' },
      ce('button', {
        type: 'button',
        className: `dsha-input-pill${isDeep ? ' on' : ''}`,
        disabled: busy,
        'aria-pressed': isDeep,
        'data-testid': 'dsha-input-depth-toggle',
        title: isDeep
          ? tr('当前为「深想」：复杂问题将先做系统拆解与判断，点击切回轻聊快答', 'Deep thinking enabled; click to switch to quick reply', lang)
          : tr('当前为「快答」：日常轻聊秒回，遇到复杂没头绪的事点此切换「深想」', 'Quick reply mode; click for deep structured thinking', lang),
        onClick: () => update({ depthMode: isDeep ? 'quick' : 'deep' }),
      }, isDeep ? tr('🧠 深想', '🧠 Deep', lang) : tr('⚡ 快答', '⚡ Quick', lang)),
      consultable.length > 0
        ? ce('select', {
            className: `dsha-input-pill dsha-input-sel${intent.delegateSeatId ? ' on' : ''}`,
            disabled: busy,
            'aria-label': tr('请幕僚协作', 'Collaborate with specialist', lang),
            'data-testid': 'dsha-input-delegate-select',
            value: intent.delegateSeatId ?? '',
            onChange: (e: { target: { value: string } }) => update({ delegateSeatId: e.target.value === '' ? null : e.target.value }),
          },
          ce('option', { value: '' }, tr('🤝 幕僚：自动', '🤝 Team: Auto', lang)),
          ...consultable.map(s => ce('option', { key: s.id, value: s.id }, tr(`🤝 请 ${s.displayName}`, `🤝 Ask ${s.displayName}`, lang))))
        : null)
  }
}

export function registerComposerControls(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return
  ctx.effect(() => {
    const dispose = slots.inject('conversation.input.left', () => slots.register({
      name: 'conversation.input.left',
      id: 'dsh-smart-assistant.composer-controls',
      order: 10,
    }, createComposerControls(ctx, store) as never))
    return () => { if (typeof dispose === 'function') (dispose as () => void)() }
  }, 'cabinet-client: composer controls')
}
