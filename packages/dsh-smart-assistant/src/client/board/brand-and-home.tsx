/** Chinese product brand (`sidebar.brand.*`) with safe return-to-primary click interception and Home redirect panel. */
import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent, type ReactElement, type SVGProps } from 'react'
import { findPrimarySeat, findSeatBySession, isPrimaryTopicSession, scopeSessionContext, useCabinetState, type CabinetClientStore } from '../contract/api'
import { archiveMatterWithToast, archiveTopicWithToast, injectSlots } from '../contract/cards'
import { openPrimaryAssistant } from '../contract/navigation'
import type { ClientContext } from '../contract/contracts'
import { currentProductLang, tr, useProductLang } from '../contract/i18n'
import { rdrBtn, toastOk, toastWarn } from '../contract/primitives'
import { mountedSid as getMountedSid, readOptionalService } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './board.module.css'

export { openPrimaryAssistant }
export const CABINET_HOME_PANEL_ID = 'cabinet-home'

const productBrandTitle = (lang: ReturnType<typeof useProductLang>): string => tr('私人幕僚台', 'Executive Cabinet', lang)

function brandMarkSvg(
  size: number,
  vb: string,
  testId: string,
  bgProps: SVGProps<SVGRectElement>,
  stroke: string,
  sw: number,
  dot: readonly [cx: number, cy: number, r: number],
  paths: readonly string[],
  extra?: SVGProps<SVGSVGElement>,
): ReactElement {
  return (
    <svg width={size} height={size} viewBox={vb} fill="none" aria-hidden={true} data-testid={testId} {...extra}>
      <rect {...bgProps} />
      <path d={paths.join('')} stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
      <circle cx={dot[0]} cy={dot[1]} r={dot[2]} fill={stroke} />
    </svg>
  )
}

export const CabinetBrandMark = ({ size = 20 }: { size?: number }): ReactElement =>
  brandMarkSvg(
    size,
    '0 0 24 24',
    'dsha-brand-mark',
    { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5.5, fill: 'var(--dsha-accent)' },
    'var(--dsha-on-accent)',
    2,
    [16.2, 12.2, 1.4],
    ['M8 8.5h8M8 12.2h5.2M8 15.8h8'],
  )

export function CabinetHeroBrandMark({ size = 34 }: { size?: number }): ReactElement {
  return (
    <span className={styles.heroBrand} data-testid="dsha-hero-brand">
      {brandMarkSvg(
        size,
        '0 0 36 36',
        'dsha-hero-brand-mark',
        { x: 2.5, y: 2.5, width: 31, height: 31, rx: 9, fill: 'var(--dsha-accent-tint)', stroke: 'var(--dsha-accent-line)', strokeWidth: 1.5 },
        'var(--dsha-accent)',
        2.4,
        [24.5, 18, 2.1],
        ['M11 12.5h14M11 18h9.2M11 23.5h14'],
        { style: { flexShrink: 0 } },
      )}
      <span className={styles.heroBrandName} data-testid="dsha-hero-brand-name">
        {productBrandTitle(useProductLang())}
      </span>
    </span>
  )
}

const brandBtnAria = new WeakMap<Element, { orig: string | null; count: number }>()

/** Minimal native event surface the brand anchor needs to intercept before DSH handles it. */
type PreventableEvent = { preventDefault?: () => void; stopPropagation?: () => void; stopImmediatePropagation?: () => void }

function useBrandAnchor(ctx: ClientContext, store: CabinetClientStore, checkRail: boolean) {
  const ref = useRef<HTMLSpanElement | null>(null)
  const lang = useProductLang()
  const trigger = useCallback((el?: { closest?: (s: string) => unknown } | null): boolean =>
    !(checkRail && typeof el?.closest === 'function' && el.closest('[class*="railMark"]') !== null), [checkRail])
  const fire = useCallback((e: PreventableEvent): void => {
    e.preventDefault?.()
    e.stopPropagation?.()
    e.stopImmediatePropagation?.()
    openPrimaryAssistant(ctx, store)
  }, [ctx, store])
  useEffect(() => {
    const btn = ref.current?.closest('button')
    if (!btn || !trigger(ref.current)) return undefined
    const entry = brandBtnAria.get(btn) ?? { orig: btn.getAttribute('aria-label'), count: 0 }
    entry.count += 1
    brandBtnAria.set(btn, entry)
    btn.setAttribute('aria-label', tr('回到私人主理人', 'Return to Personal Assistant', lang))
    const onKey = (e: KeyboardEvent): void => { if ((e.key === 'Enter' || e.key === ' ') && trigger(ref.current)) fire(e) }
    const onBtnClick = (e: MouseEvent): void => { if (!e.defaultPrevented && trigger(ref.current)) fire(e) }
    btn.addEventListener('keydown', onKey, true)
    btn.addEventListener('click', onBtnClick, true)
    return () => {
      btn.removeEventListener('keydown', onKey, true)
      btn.removeEventListener('click', onBtnClick, true)
      const cur = brandBtnAria.get(btn)
      if (!cur) return
      if (--cur.count <= 0) {
        brandBtnAria.delete(btn)
        if (cur.orig !== null) btn.setAttribute('aria-label', cur.orig)
        else btn.removeAttribute('aria-label')
      }
    }
  }, [lang, trigger, fire])
  return {
    ref,
    onClick: (e: ReactMouseEvent<HTMLSpanElement>) => {
      if (!e.defaultPrevented && trigger(e.currentTarget)) fire(e)
    },
  }
}

export const createSafeBrandMark = (ctx: ClientContext, store: CabinetClientStore) =>
  function SafeCabinetBrandMark({ size = 20 }: { size?: number }): ReactElement {
    return (
      <span className={styles.brandHit} data-dsha-brand-hit="1" {...useBrandAnchor(ctx, store, true)}>
        <CabinetBrandMark size={size} />
      </span>
    )
  }

export const createSafeBrandName = (ctx: ClientContext, store: CabinetClientStore) =>
  function SafeCabinetBrandName(): ReactElement {
    const title = productBrandTitle(useProductLang())
    const version = useCabinetState(store).packageVersion
    return (
      <span
        className={styles.brandName}
        data-testid="dsha-brand-name"
        title={version ? `${title} v${version}` : title}
        {...useBrandAnchor(ctx, store, false)}
      >
        {title}
      </span>
    )
  }


export function createHomeRedirectPanel(ctx: ClientContext, store: CabinetClientStore): () => ReactElement {
  return function CabinetHomeRedirectPanel() {
    const lang = useProductLang()
    const primary = findPrimarySeat(useCabinetState(store))
    useEffect(() => {
      if (!openPrimaryAssistant(ctx, store)) {
        void store.refresh(true).then(() => { openPrimaryAssistant(ctx, store) })
      }
    }, [primary?.currentSessionId])
    return (
      <div className={styles.cab} data-testid="dsha-home-redirect">
        <div className={styles.cabBody}>
          <div className={sharedStyles.cabCard} data-dsha-cab-card="1">
            <strong>{tr('正在回到私人主理人…', 'Returning to your Personal Assistant…', lang)}</strong>
            {primary?.currentSessionId
              ? rdrBtn(tr('立即回到主理人对话', 'Open Home Chat', lang), () => openPrimaryAssistant(ctx, store), { pri: true, testId: 'dsha-home-open-primary' })
              : null}
          </div>
        </div>
      </div>
    )
  }
}

export function registerBrandAndHome(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: brand slots', slots => [
    slots.inject('sidebar.brand.mark', () => slots.register({ name: 'sidebar.brand.mark' }, createSafeBrandMark(ctx, store))),
    slots.inject('sidebar.brand.name', () => slots.register({ name: 'sidebar.brand.name' }, createSafeBrandName(ctx, store))),
    slots.inject('conversation.hero.brand.mark', () => slots.register({ name: 'conversation.hero.brand.mark' }, CabinetHeroBrandMark as never)),
    slots.inject('main', () => slots.register({ name: 'main', key: CABINET_HOME_PANEL_ID }, createHomeRedirectPanel(ctx, store) as never)),
    slots.inject('settings.general.group.display.item', () => slots.register({ name: 'settings.general.group.display.item', id: 'developer-tools', order: 15, priority: -10 }, (() => null))),
  ])
  ctx.effect(() => {
    const activePanel = (): string | null => ctx.layout?.panelInfo.getSnapshot().activePanelId ?? null
    const stopLayout = ctx.layout?.panelInfo.subscribe(() => {
      try {
        if (activePanel() === CABINET_HOME_PANEL_ID) openPrimaryAssistant(ctx, store)
      } catch { /* startup */ }
    })
    const activeMainSid = (): string | undefined => {
      const byId = readOptionalService(ctx, 'sessions')?.list?.getSnapshot().byId
      return (byId ? Object.entries(byId).find(([, v]) => (v?.retainedBy?.mainView ?? 0) > 0)?.[0] : undefined)
        ?? getMountedSid(ctx)
    }
    const blockEvent = (e: Event): void => {
      e.preventDefault()
      e.stopPropagation()
      ;(e as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.()
    }
    const focusComp = (): void => {
      setTimeout(() => {
        document.querySelector<HTMLElement>('[data-composer-input][contenteditable="true"], [data-composer-input] textarea, .dsw-composer [contenteditable="true"]')?.focus()
      }, 0)
    }
    const warnKeyToast = (zh: string, en: string, e: Event): void => { blockEvent(e); toastWarn(tr(zh, en, currentProductLang())) }
    const hasOpenModal = (): boolean => typeof document !== 'undefined'
      && [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].some(el =>
        el.closest('[inert], [hidden]') === null && (el.getAttribute('data-shortcut-modal') !== 'sidebar' || el.getAttribute('aria-modal') === 'true'))
    const inHdr = (t: EventTarget | null): boolean => typeof Element !== 'undefined' && t instanceof Element && t.closest('header[data-window-drag]') !== null
    const onCtx = (e: Event): void => { if (inHdr(e.target)) blockEvent(e) }
    const onClick = (e: MouseEvent): void => {
      if (activePanel() !== 'schedules' || !(e.target instanceof Element)) return
      const btn = e.target.closest('button')
      const mi = e.target.closest('[role="menuitem"]')
      const menu = mi?.closest('[role="menu"]')
      const btnGrp = btn?.closest('[data-testid="task-manager-page"] [role="group"]')
      const isNewBtn = btn !== null
        && btnGrp != null
        && btnGrp.querySelector('button[aria-haspopup="menu"]') !== null
        && btn.matches(':first-child')
        && !btn.hasAttribute('aria-haspopup')
      const isChatItem = mi !== null && menu != null && menu.querySelector('[role="menuitem"]') === mi
        && document.querySelector('[data-testid="task-manager-page"] [role="group"] button[aria-haspopup="menu"][aria-expanded="true"]') !== null
      if ((!isNewBtn && !isChatItem) || !openPrimaryAssistant(ctx, store)) return
      blockEvent(e)
      toastOk(tr('请直接向主理人交代定时要求，或在「自动化任务」下拉选「手动创建」', 'Tell your assistant your schedule request, or choose Create manually.', currentProductLang()))
      focusComp()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!e.repeat && inHdr(e.target) && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { blockEvent(e); return }
      if (e.repeat || hasOpenModal() || (!e.metaKey && !e.ctrlKey)) return
      const isDesktop = typeof document !== 'undefined' && document.documentElement.dataset.platform != null
      const isAlt = e.altKey && !e.shiftKey
      const isShift = e.shiftKey && !e.altKey
      const isBare = isDesktop && !e.altKey && !e.shiftKey
      const lang = currentProductLang()
      if ((isAlt || isBare) && e.code === 'KeyK') { blockEvent(e); window.dispatchEvent(new CustomEvent('dsha:board-search')); return }
      if ((isAlt || isBare) && e.code === 'KeyN' && openPrimaryAssistant(ctx, store)) {
        blockEvent(e)
        toastOk(tr('直接在此交代新事项即可', 'Start any new matter right here', lang))
        focusComp()
        return
      }
      if ((isAlt || isBare) && e.code === 'KeyP' && activePanel() === null) {
        const sid = activeMainSid()
        const st = store.getSnapshot()
        if (st.ready && sid != null && scopeSessionContext(st, sid).isEphemeral) {
          warnKeyToast('临时对话独立隔离，不支持检索工作台文件；请切回主理人或具体事项。', 'Temporary chat is isolated from desk file search; switch to Lobby or a Matter.', e)
          return
        }
      }
      if (isAlt && e.code === 'KeyG') { warnKeyToast('请通过事项或「我的幕僚」管理名称', 'Rename items from My Team or matter records', e); return }
      if (((!isDesktop && isShift) || (isDesktop && isAlt)) && e.code === 'KeyF') { warnKeyToast('为保障事项与席位隔离，不支持直接分叉会话', 'Forking is disabled to preserve seat & matter isolation', e); return }
      if (!((!isDesktop && isAlt) || (isDesktop && (isShift || isAlt))) || e.code !== 'KeyA' || activePanel() !== null) return
      const sid = activeMainSid()
      if (sid == null) return
      const st = store.getSnapshot()
      const matter = (st.matters ?? []).find(m => m.sessionId === sid && m.status !== 'archived')
      if (matter != null) { blockEvent(e); void archiveMatterWithToast(ctx, store, matter, lang, true); return }
      if (isPrimaryTopicSession(st, sid)) {
        blockEvent(e)
        const summary = readOptionalService(ctx, 'sessions')?.list?.getSnapshot().byId?.[sid]
        const title = summary?.displayTitle ?? summary?.title ?? tr('当前分话题', 'Topic thread', lang)
        void archiveTopicWithToast(ctx, store, { sid, title }, lang, true)
        return
      }
      if (findSeatBySession(st, sid) != null) {
        warnKeyToast(
          '主理人与专业幕僚会话受保护，不可归档；如需新对话请用「开启新篇章」。',
          'Advisor seats are protected from archival; use "New chapter" to rotate.',
          e,
        )
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('contextmenu', onCtx, true)
      window.addEventListener('click', onClick, true)
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onKeyDown, true)
        window.removeEventListener('contextmenu', onCtx, true)
        window.removeEventListener('click', onClick, true)
      }
      if (typeof stopLayout === 'function') stopLayout()
    }
  }, 'cabinet-client: brand & home anchor')
}
