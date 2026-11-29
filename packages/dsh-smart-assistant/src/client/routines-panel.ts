/** V4-S3 (`sidebar.panellist` order 4): DSH-native Routines panel (schedule + inbox + /routine + 1-click run). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'

export const CABINET_ROUTINES_PANEL_ID = 'cabinet-routines'

function RoutinesIcon({ size = 16 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
    ce('circle', { cx: 10, cy: 10, r: 6.8, stroke: 'currentColor', strokeWidth: 1.55 }),
    ce('path', { d: 'M10 6.2v4.1l2.7 1.6', stroke: 'currentColor', strokeWidth: 1.55, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}

export function createRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetRoutinesPanel() {
    const lang = useProductLang()
    const { useEffect, useState } = reactSurface()
    const state = useCabinetState(store)
    const [busyId, setBusyId] = useState<string | undefined>()
    const [notice, setNotice] = useState<{ readonly kind: 'ok' | 'err'; readonly text: string } | undefined>()

    useEffect(() => { void store.refresh(true) }, [])

    const primary = findPrimarySeat(state)
    const routines = state.routines ?? []
    const tierBadge = (preset?: string): string => preset === 'cabinet-sealed' ? 'SEALED' : preset === 'cabinet-external' ? 'EXT' : 'COORD'

    const onToggle = (id: string, next: boolean): void => {
      if (busyId !== undefined) return
      setBusyId(id); setNotice(undefined)
      void store.toggleRoutine(id, next)
        .then(r => setNotice({ kind: 'ok', text: r.enabled ? tr(`已开启「${r.title}」`, `Enabled "${r.title}"`, lang) : tr(`已暂停「${r.title}」`, `Paused "${r.title}"`, lang) }))
        .catch((e: unknown) => setNotice({ kind: 'err', text: fmtErr(e, lang) }))
        .finally(() => setBusyId(undefined))
    }

    const onRun = (id: string): void => {
      if (busyId !== undefined) return
      setBusyId(id); setNotice(undefined)
      void store.runRoutine(id)
        .then(res => {
          setNotice({ kind: 'ok', text: tr(`已触发「${res.routine.title}」，正在切换至负责幕僚…`, `Triggered "${res.routine.title}"…`, lang) })
          ctx.uiWorkspace?.openSession(res.sessionId)
          ctx.layout?.selectPanel(null)
        })
        .catch((e: unknown) => setNotice({ kind: 'err', text: fmtErr(e, lang) }))
        .finally(() => setBusyId(undefined))
    }

    return ce('div', { className: 'dsha-cab', 'data-testid': 'dsha-routines-panel' },
      ce('div', { className: 'dsha-cab-top' },
        ce('div', undefined,
          ce('strong', { style: { fontSize: '16px' } }, tr('Routines 常规流程', 'Routines', lang)),
          ce('span', { className: 'dsha-cab-sub' }, tr('直连 DSH 原生定时日程、桌台收件箱与 /routine 命令，一键开关或立即试跑。', 'Backed by native DSH schedules, desk inbox watcher, and /routine slash command.', lang))),
        primary?.currentSessionId ? ce('button', {
          type: 'button', className: 'dsha-reader-btn', 'data-testid': 'dsha-routines-back-primary',
          onClick: () => { ctx.uiWorkspace?.openSession(primary.currentSessionId!); ctx.layout?.selectPanel(null) },
        }, tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang)) : null),
      ce('div', { className: 'dsha-cab-body' },
        notice ? ce('div', { className: `dsha-cab-notice ${notice.kind}` }, notice.text) : null,
        routines.length === 0
          ? ce('div', { className: 'dsha-cab-card' }, ce('div', { className: 'dsha-view-muted' }, tr('当前尚未配置常规流程（可在 shared/routines.json 中声明）。', 'No routines configured yet.', lang)))
          : ce('div', { className: 'dsha-cab-grid' }, ...routines.map(r => {
            const seat = state.manifest.seats.find(s => s.id === r.seatId) ?? primary
            const triggerPrefix = r.trigger === 'schedule' ? '🕒' : r.trigger === 'desk-inbox' ? '📥' : '⚡'
            const isBusy = busyId === r.id
            return ce('div', { key: r.id, className: 'dsha-cab-card', 'data-testid': `dsha-routine-card-${r.id}` },
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('strong', undefined, r.title),
                ce('button', {
                  type: 'button',
                  className: `dsha-cab-tag ${r.enabled ? 'ok' : ''}`,
                  disabled: busyId !== undefined,
                  'aria-pressed': r.enabled,
                  'data-testid': `dsha-routine-toggle-${r.id}`,
                  onClick: () => onToggle(r.id, !r.enabled),
                }, r.enabled ? tr('● 已开启', '● Active', lang) : tr('○ 已暂停', '○ Paused', lang))),
              r.description ? ce('div', { className: 'dsha-view-muted' }, r.description) : null,
              ce('div', { className: 'dsha-cab-row' },
                ce('span', { className: 'dsha-cab-tag' }, `${triggerPrefix} ${r.triggerLabel}`),
                seat ? ce('span', { className: 'dsha-cab-tag' }, `${seat.displayName} · ${tierBadge(seat.preset)}`) : null,
                ce('span', { className: 'dsha-cab-tag' }, `/routine ${r.id}`)),
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('span', { className: 'dsha-view-muted' }, r.lastRunAt ? tr(`上次：${r.lastRunAt.slice(0, 16).replace('T', ' ')}${r.lastSummary ? ` · ${r.lastSummary}` : ''}`, `Last: ${r.lastRunAt.slice(0, 16).replace('T', ' ')}`, lang) : tr('尚未试跑', 'Never run yet', lang)),
                ce('button', {
                  type: 'button', className: 'dsha-reader-btn pri', disabled: busyId !== undefined,
                  'data-testid': `dsha-routine-run-${r.id}`,
                  onClick: () => onRun(r.id),
                }, isBusy ? tr('触发中…', 'Running…', lang) : tr('▶ 立即试跑', '▶ Run now', lang))))
          }))))
  }
}

export function registerRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return
  const NavIcon = (props: { readonly size?: number }) => {
    const snap = useCabinetState(store)
    const activeCount = (snap.routines ?? []).filter(r => r.enabled).length
    return ce('span', { style: { position: 'relative', display: 'inline-flex' } },
      ce(RoutinesIcon, props),
      activeCount > 0 ? ce('span', { className: 'dsha-nav-badge info', 'data-testid': 'dsha-nav-routines-badge' }, String(activeCount)) : null)
  }
  ctx.effect(() => {
    const d1 = slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist',
      id: CABINET_ROUTINES_PANEL_ID,
      order: 4,
      label: () => tr('常规流程', 'Routines'),
    }, NavIcon as never))
    const d2 = slots.inject('main', () => slots.register({ name: 'main', key: CABINET_ROUTINES_PANEL_ID }, createRoutinesPanel(ctx, store) as never))
    return () => {
      if (typeof d1 === 'function') (d1 as () => void)()
      if (typeof d2 === 'function') (d2 as () => void)()
    }
  }, 'cabinet-client: routines panel')
}
