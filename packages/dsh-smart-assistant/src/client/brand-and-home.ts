/** V3.5 Chinese product brand (`sidebar.brand.*`) and resident 1-click Home anchor (`sidebar.panellist` order 1). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'

export const CABINET_HOME_PANEL_ID = 'cabinet-home'

export function CabinetBrandMark({ size = 20 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'data-testid': 'dsha-brand-mark', 'aria-hidden': true },
    ce('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5.5, fill: 'var(--dsha-accent)' }),
    ce('path', { d: 'M8 8.5h8M8 12.2h5.2M8 15.8h8', stroke: '#ffffff', strokeWidth: 2, strokeLinecap: 'round' }),
    ce('circle', { cx: 16.2, cy: 12.2, r: 1.4, fill: '#ffffff' }))
}

export function CabinetHeroBrandMark({ size = 34 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'data-testid': 'dsha-hero-brand-mark', 'aria-hidden': true },
    ce('rect', { x: 2.5, y: 2.5, width: 31, height: 31, rx: 9, fill: 'var(--dsha-accent-tint)', stroke: 'var(--dsha-accent-line)', strokeWidth: 1.5 }),
    ce('path', { d: 'M11 12.5h14M11 18h9.2M11 23.5h14', stroke: 'var(--dsha-accent)', strokeWidth: 2.4, strokeLinecap: 'round' }),
    ce('circle', { cx: 24.5, cy: 18, r: 2.1, fill: 'var(--dsha-accent)' }))
}

export function CabinetBrandName(): ReturnType<typeof ce> {
  const lang = useProductLang()
  return ce('span', { className: 'dsha-brand-name', 'data-testid': 'dsha-brand-name' }, tr('私人幕僚台', 'Executive Cabinet', lang))
}

function HomeIcon({ size = 16 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
    ce('path', { d: 'M3.5 9.2L10 3.8l6.5 5.4V16a1.5 1.5 0 0 1-1.5 1.5h-3.3v-4.2a1.7 1.7 0 0 0-3.4 0v4.2H5A1.5 1.5 0 0 1 3.5 16V9.2Z', stroke: 'currentColor', strokeWidth: 1.55, strokeLinejoin: 'round' }))
}

function countPrimaryAlerts(state: ReturnType<CabinetClientStore['getSnapshot']>): number {
  return (state.activeDispatches ?? []).filter(d => d.status === 'waiting_approval' || d.status === 'interrupted').length
}

export function openPrimaryAssistant(ctx: ClientContext, store: CabinetClientStore): boolean {
  const sid = findPrimarySeat(store.getSnapshot())?.currentSessionId
  if (sid === undefined) return false
  try {
    ctx.uiWorkspace?.openSession(sid)
    ctx.layout?.selectPanel(null)
    return true
  } catch {
    return false
  }
}

export function createHomeRedirectPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetHomeRedirectPanel() {
    const lang = useProductLang()
    const { useEffect } = reactSurface()
    const state = useCabinetState(store)
    const primary = findPrimarySeat(state)

    useEffect(() => {
      if (openPrimaryAssistant(ctx, store)) return
      void store.refresh(true).then(() => { openPrimaryAssistant(ctx, store) })
    }, [primary?.currentSessionId])

    return ce('div', { className: 'dsha-cab', 'data-testid': 'dsha-home-redirect' },
      ce('div', { className: 'dsha-cab-body' },
        ce('div', { className: 'dsha-cab-card' },
          ce('strong', undefined, tr('正在回到私人助理…', 'Returning to your Personal Assistant…', lang)),
          primary?.currentSessionId
            ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': 'dsha-home-open-primary', onClick: () => openPrimaryAssistant(ctx, store) }, tr('立即进入主对话', 'Open main chat', lang))
            : null)))
  }
}

export function registerBrandAndHome(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return

  const NavIcon = (props: { readonly size?: number }) => {
    const alertCount = countPrimaryAlerts(useCabinetState(store))
    return ce('span', { style: { position: 'relative', display: 'inline-flex' } }, ce(HomeIcon, props), alertCount > 0 ? ce('span', { className: 'dsha-nav-badge', 'data-testid': 'dsha-nav-home-badge' }, String(alertCount)) : null)
  }

  ctx.effect(() => {
    const disposers = [
      slots.inject('sidebar.brand.mark', () => slots.register({ name: 'sidebar.brand.mark' }, CabinetBrandMark as never)),
      slots.inject('sidebar.brand.name', () => slots.register({ name: 'sidebar.brand.name' }, CabinetBrandName as never)),
      slots.inject('conversation.hero.brand.mark', () => slots.register({ name: 'conversation.hero.brand.mark' }, CabinetHeroBrandMark as never)),
      slots.inject('main', () => slots.register({ name: 'main', key: CABINET_HOME_PANEL_ID }, createHomeRedirectPanel(ctx, store) as never)),
    ]
    // BUG-128: the rail entry and the pinned workspace row are the same session, so it carries the
    // primary's name. The sidebar projects labels once at mount, so re-register on a real change.
    let navName = '', navStop: (() => void) | undefined
    const syncNav = (): void => {
      const name = findPrimarySeat(store.getSnapshot())?.displayName ?? tr('私人助理', 'Personal Assistant')
      if (name === navName) return
      navName = name
      if (navStop !== undefined) navStop()
      navStop = slots.inject('sidebar.panellist', () => slots.register({ name: 'sidebar.panellist', id: CABINET_HOME_PANEL_ID, order: 1, label: () => navName }, NavIcon as never)) as (() => void) | undefined
    }
    syncNav()
    const stopNav = store.subscribe(syncNav)
    const stopLayout = ctx.layout?.panelInfo?.subscribe?.(() => {
      try {
        if (ctx.layout?.panelInfo.getSnapshot().activePanelId === CABINET_HOME_PANEL_ID) {
          openPrimaryAssistant(ctx, store)
        }
      } catch {
        // Ignore transient navigation errors during startup
      }
    })
    return () => {
      stopNav(); navStop?.()
      if (typeof stopLayout === 'function') stopLayout()
      for (const d of disposers) if (typeof d === 'function') (d as () => void)()
    }
  }, 'cabinet-client: brand & home anchor')
}
