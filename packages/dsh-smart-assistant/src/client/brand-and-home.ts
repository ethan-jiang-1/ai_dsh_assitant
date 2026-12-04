/** Chinese product brand (`sidebar.brand.*`) with safe return-to-primary click interception and Home redirect panel. */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { openSessionAndClose, svgBox } from './chrome/cards'
import { currentProductLang, tr, useProductLang } from './chrome/i18n'
import { showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

export const CABINET_HOME_PANEL_ID = 'cabinet-home'

const productBrandTitle = (lang: ReturnType<typeof useProductLang>): string => tr('私人幕僚台', 'Executive Cabinet', lang)

export function CabinetBrandMark({ size = 20 }: { readonly size?: number }): ReturnType<typeof ce> {
  return svgBox(size, '0 0 24 24', { 'data-testid': 'dsha-brand-mark' }, ce('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5.5, fill: 'var(--dsha-accent)' }), ce('path', { d: 'M8 8.5h8M8 12.2h5.2M8 15.8h8', stroke: '#ffffff', strokeWidth: 2, strokeLinecap: 'round' }), ce('circle', { cx: 16.2, cy: 12.2, r: 1.4, fill: '#ffffff' }))
}
export function CabinetHeroBrandMark({ size = 34 }: { readonly size?: number }): ReturnType<typeof ce> {
  const title = productBrandTitle(useProductLang())
  return ce('span', { className: 'dsha-hero-brand', 'data-testid': 'dsha-hero-brand' },
    svgBox(size, '0 0 36 36', { 'data-testid': 'dsha-hero-brand-mark', style: { flexShrink: 0 } }, ce('rect', { x: 2.5, y: 2.5, width: 31, height: 31, rx: 9, fill: 'var(--dsha-accent-tint)', stroke: 'var(--dsha-accent-line)', strokeWidth: 1.5 }), ce('path', { d: 'M11 12.5h14M11 18h9.2M11 23.5h14', stroke: 'var(--dsha-accent)', strokeWidth: 2.4, strokeLinecap: 'round' }), ce('circle', { cx: 24.5, cy: 18, r: 2.1, fill: 'var(--dsha-accent)' })),
    ce('span', { className: 'dsha-hero-brand-name', 'data-testid': 'dsha-hero-brand-name' }, title))
}
function useBrandAnchor(ctx: ClientContext, store: CabinetClientStore, checkRail: boolean) {
  const { useEffect, useRef } = reactSurface(), ref = useRef<HTMLSpanElement | null>(null)
  const trigger = (el?: { closest?: (s: string) => unknown } | null): boolean => !(checkRail && typeof el?.closest === 'function' && el.closest('[class*="railMark"]') !== null)
  useEffect(() => {
    const btn = ref.current?.closest?.('button'); if (!btn) return undefined
    const onKey = (e: KeyboardEvent): void => { if ((e.key === 'Enter' || e.key === ' ') && trigger(ref.current)) { e.preventDefault(); e.stopPropagation(); openPrimaryAssistant(ctx, store) } }
    btn.addEventListener('keydown', onKey, true); return () => btn.removeEventListener('keydown', onKey, true)
  }, [])
  return { ref, onClick: (e: { currentTarget?: unknown; stopPropagation?: () => void; preventDefault?: () => void }) => { if (!trigger(e.currentTarget as { closest?: (s: string) => unknown })) return; e.preventDefault?.(); e.stopPropagation?.(); openPrimaryAssistant(ctx, store) } }
}
export const createSafeBrandMark = (ctx: ClientContext, store: CabinetClientStore) => function SafeCabinetBrandMark({ size = 20 }: { readonly size?: number }) {
  return ce('span', { className: 'dsha-brand-hit', ...useBrandAnchor(ctx, store, true) }, CabinetBrandMark({ size }))
}
export const createSafeBrandName = (ctx: ClientContext, store: CabinetClientStore) => function SafeCabinetBrandName() {
  return ce('span', { className: 'dsha-brand-name', 'data-testid': 'dsha-brand-name', ...useBrandAnchor(ctx, store, false) }, productBrandTitle(useProductLang()))
}
export function CabinetBrandName(): ReturnType<typeof ce> {
  return ce('span', { className: 'dsha-brand-name', 'data-testid': 'dsha-brand-name' }, productBrandTitle(useProductLang()))
}

export function openPrimaryAssistant(ctx: ClientContext, store: CabinetClientStore): boolean {
  const sid = findPrimarySeat(store.getSnapshot())?.currentSessionId
  if (sid === undefined) return false
  try { openSessionAndClose(ctx, sid); return true } catch { return false }
}

export function createHomeRedirectPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetHomeRedirectPanel() {
    const lang = useProductLang(), { useEffect } = reactSurface(), primary = findPrimarySeat(useCabinetState(store))
    useEffect(() => { if (!openPrimaryAssistant(ctx, store)) void store.refresh(true).then(() => { openPrimaryAssistant(ctx, store) }) }, [primary?.currentSessionId])
    return ce('div', { className: 'dsha-cab', 'data-testid': 'dsha-home-redirect' },
      ce('div', { className: 'dsha-cab-body' }, ce('div', { className: 'dsha-cab-card' },
        ce('strong', undefined, tr('正在回到私人主理人…', 'Returning to your Personal Assistant…', lang)),
        primary?.currentSessionId ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': 'dsha-home-open-primary', onClick: () => openPrimaryAssistant(ctx, store) }, tr('立即回到主理人对话', 'Open Home Chat', lang)) : null)))
  }
}

export function registerBrandAndHome(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => {
    const disposers = [
      slots.inject('sidebar.brand.mark', () => slots.register({ name: 'sidebar.brand.mark' }, createSafeBrandMark(ctx, store) as never)),
      slots.inject('sidebar.brand.name', () => slots.register({ name: 'sidebar.brand.name' }, createSafeBrandName(ctx, store) as never)),
      slots.inject('conversation.hero.brand.mark', () => slots.register({ name: 'conversation.hero.brand.mark' }, CabinetHeroBrandMark as never)),
      slots.inject('main', () => slots.register({ name: 'main', key: CABINET_HOME_PANEL_ID }, createHomeRedirectPanel(ctx, store) as never)),
    ]
    const stopLayout = ctx.layout?.panelInfo?.subscribe?.(() => {
      try {
        if (ctx.layout?.panelInfo.getSnapshot().activePanelId === CABINET_HOME_PANEL_ID) {
          openPrimaryAssistant(ctx, store)
        }
      } catch {
        // Ignore transient navigation errors during startup
      }
    })
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat || e.shiftKey) return
      if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]') !== null) return
      const isDesktop = typeof document !== 'undefined' && document.documentElement.dataset.platform !== undefined
      if (e.altKey ? !(e.metaKey || e.ctrlKey) : !(isDesktop && (e.metaKey || e.ctrlKey))) return
      if (e.code === 'KeyK') {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.()
        window.dispatchEvent(new CustomEvent('dsha:board-search'))
        return
      }
      if (e.code !== 'KeyN') return
      if (!openPrimaryAssistant(ctx, store)) return
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.()
      showCabinetToast(tr('直接在此交代新事项即可', 'Start any new matter right here', currentProductLang()), { tone: 'success' })
      setTimeout(() => { (document.querySelector('[data-composer-input][contenteditable="true"], [data-composer-input] textarea, .dsw-composer [contenteditable="true"]') as HTMLElement | null)?.focus?.() }, 0)
    }
    if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true)
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true)
      if (typeof stopLayout === 'function') stopLayout()
      for (const d of disposers) if (typeof d === 'function') (d as () => void)()
    }
  }, 'cabinet-client: brand & home anchor')
}
