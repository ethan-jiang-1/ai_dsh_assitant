/** Chinese product brand (`sidebar.brand.*`) with safe return-to-primary click interception and Home redirect panel. */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, findSeatBySession, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { archiveMatterWithToast, openSessionAndClose, svgBox } from './chrome/cards'
import { currentProductLang, tr, useProductLang } from './chrome/i18n'
import { showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface, readOptionalService } from './chrome/runtime'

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
const brandBtnAria = new WeakMap<Element, { readonly orig: string | null; count: number }>()
function useBrandAnchor(ctx: ClientContext, store: CabinetClientStore, checkRail: boolean) {
  const { useEffect, useRef } = reactSurface(), ref = useRef<HTMLSpanElement | null>(null), lang = useProductLang()
  const trigger = (el?: { closest?: (s: string) => unknown } | null): boolean => !(checkRail && typeof el?.closest === 'function' && el.closest('[class*="railMark"]') !== null)
  useEffect(() => {
    const btn = ref.current?.closest?.('button') as HTMLButtonElement | null | undefined; if (!btn || !trigger(ref.current)) return undefined
    const entry = brandBtnAria.get(btn) ?? { orig: btn.getAttribute('aria-label'), count: 0 }
    entry.count += 1; brandBtnAria.set(btn, entry)
    btn.setAttribute('aria-label', tr('回到私人主理人', 'Return to Personal Assistant', lang))
    const onKey = (e: KeyboardEvent): void => { if ((e.key === 'Enter' || e.key === ' ') && trigger(ref.current)) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); openPrimaryAssistant(ctx, store) } }
    const onBtnClick = (e: MouseEvent): void => { if (e.defaultPrevented || !trigger(ref.current)) return; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); openPrimaryAssistant(ctx, store) }
    btn.addEventListener('keydown', onKey, true); btn.addEventListener('click', onBtnClick, true)
    return () => {
      btn.removeEventListener('keydown', onKey, true); btn.removeEventListener('click', onBtnClick, true)
      const cur = brandBtnAria.get(btn); if (!cur) return
      cur.count -= 1
      if (cur.count <= 0) {
        brandBtnAria.delete(btn)
        if (cur.orig !== null) btn.setAttribute('aria-label', cur.orig); else btn.removeAttribute('aria-label')
      }
    }
  }, [lang])
  return { ref, onClick: (e: { currentTarget?: unknown; defaultPrevented?: boolean; stopPropagation?: () => void; preventDefault?: () => void }) => { if (e.defaultPrevented || !trigger(e.currentTarget as { closest?: (s: string) => unknown })) return; e.preventDefault?.(); e.stopPropagation?.(); openPrimaryAssistant(ctx, store) } }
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
  const primary = findPrimarySeat(store.getSnapshot())
  if (primary === undefined) return false
  if (primary.currentSessionId !== undefined) {
    try { openSessionAndClose(ctx, primary.currentSessionId); return true } catch { /* fall through */ }
  }
  void store.openSeatDirect(primary.id).then(sid => openSessionAndClose(ctx, sid)).catch(() => {})
  return true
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
    const activeMainSid = (): string | undefined => {
      const byId = readOptionalService<ClientContext['sessions']>(ctx, 'sessions')?.list?.getSnapshot().byId
      const mainRow = byId ? Object.entries(byId).find(([, v]) => (v?.retainedBy?.mainView ?? 0) > 0)?.[0] : undefined
      return mainRow ?? ctx.sidebarRight?.mounted?.getSnapshot()
    }
    const blockEvent = (e: KeyboardEvent): void => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.() }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat) return
      if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]') !== null) return
      const primaryKey = e.metaKey || e.ctrlKey, isDesktop = typeof document !== 'undefined' && document.documentElement.dataset.platform !== undefined
      if (!primaryKey) return
      const isAlt = e.altKey && !e.shiftKey, isShift = e.shiftKey && !e.altKey, isBareDesktop = isDesktop && !e.altKey && !e.shiftKey
      const lang = currentProductLang()
      if ((isAlt || isBareDesktop) && e.code === 'KeyK') { blockEvent(e); window.dispatchEvent(new CustomEvent('dsha:board-search')); return }
      if ((isAlt || isBareDesktop) && e.code === 'KeyN') {
        if (!openPrimaryAssistant(ctx, store)) return
        blockEvent(e); showCabinetToast(tr('直接在此交代新事项即可', 'Start any new matter right here', lang), { tone: 'success' })
        setTimeout(() => { (document.querySelector('[data-composer-input][contenteditable="true"], [data-composer-input] textarea, .dsw-composer [contenteditable="true"]') as HTMLElement | null)?.focus?.() }, 0)
        return
      }
      if ((isAlt || isBareDesktop) && e.code === 'KeyO') { blockEvent(e); showCabinetToast(tr('请在「我的幕僚 → 高级设置」管理工作台目录', 'Manage desk directory in My Team → Advanced', lang), { tone: 'warning' }); return }
      if (isAlt && e.code === 'KeyG') { blockEvent(e); showCabinetToast(tr('请通过事项或「我的幕僚」管理名称', 'Rename items from My Team or matter records', lang), { tone: 'warning' }); return }
      if (((!isDesktop && isShift) || (isDesktop && isAlt)) && e.code === 'KeyF') { blockEvent(e); showCabinetToast(tr('为保障事项与席位隔离，不支持直接分叉会话', 'Forking is disabled to preserve seat & matter isolation', lang), { tone: 'warning' }); return }
      if (!((!isDesktop && isAlt) || (isDesktop && (isShift || isAlt))) || e.code !== 'KeyA') return
      if ((ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null) !== null) return
      const sid = activeMainSid(); if (sid === undefined) return
      const st = store.getSnapshot(), matter = (st.matters ?? []).find(m => m.sessionId === sid && m.status !== 'archived')
      if (matter !== undefined) { blockEvent(e); void archiveMatterWithToast(ctx, store, matter, lang, true); return }
      if (findSeatBySession(st, sid) !== undefined) { blockEvent(e); showCabinetToast(tr('主理人与专业幕僚会话受保护，不可归档；如需新对话请用「开启新篇章」。', 'Advisor seats are protected from archival; use "New chapter" to rotate.', lang), { tone: 'warning' }) }
    }
    if (typeof window !== 'undefined') window.addEventListener('keydown', onKeyDown, true)
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeyDown, true)
      if (typeof stopLayout === 'function') stopLayout()
      for (const d of disposers) if (typeof d === 'function') (d as () => void)()
    }
  }, 'cabinet-client: brand & home anchor')
}
