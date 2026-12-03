/** Native DSH `sidebar.panellist` order 4: Routines panel (Switch toggles, native Schedule bridge, 1-click run + Toast). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { readableSessionRef, registerNavPanel, tierBadge } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, NIcon, NSwitch, NTag, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

export const CABINET_ROUTINES_PANEL_ID = 'cabinet-routines'

function RoutinesIcon({ size = 16 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
    ce('circle', { cx: 10, cy: 10, r: 6.8, stroke: 'currentColor', strokeWidth: 1.4 }),
    ce('path', { d: 'M10 6.2v4.1l2.7 1.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}

export function createRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetRoutinesPanel() {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store)
    const [busyId, setBusyId] = useState<string | undefined>()
    useEffect(() => { void store.refresh(true) }, [])

    const primary = findPrimarySeat(state), routines = state.routines ?? []
    const openNativeSchedules = (): void => { try { ctx.layout?.selectPanel('schedules') } catch { /* optional */ } }
    const onToggle = (id: string, next: boolean): void => {
      if (busyId !== undefined) return
      setBusyId(id)
      void store.toggleRoutine(id, next).then(
        r => showCabinetToast(r.enabled ? tr(`已开启「${r.title}」`, `Enabled "${r.title}"`, lang) : tr(`已暂停「${r.title}」`, `Paused "${r.title}"`, lang), { tone: 'success' }),
        (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning', holdMs: 4500 }),
      ).finally(() => setBusyId(undefined))
    }
    const onRun = (id: string): void => {
      if (busyId !== undefined) return
      setBusyId(id)
      void store.runRoutine(id).then(res => {
        // BUG-114: an empty-inbox routine never pretends it dispatched anything.
        if (res.skipped === true) { showCabinetToast(res.notice ?? tr('当前没有可处理的新文件。', 'Nothing to process right now.', lang), { tone: 'warning', holdMs: 4200 }); return }
        showCabinetToast(tr(`已触发「${res.routine.title}」，正在切换至负责幕僚…`, `Triggered "${res.routine.title}"…`, lang), { tone: 'success' })
        if (res.sessionId !== undefined) ctx.uiWorkspace?.openSession(res.sessionId)
        ctx.layout?.selectPanel(null)
      }, (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning', holdMs: 4500 })).finally(() => setBusyId(undefined))
    }

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-routines-panel', 'aria-label': tr('流程规则', 'Flow rules', lang) },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            ce('div', undefined,
              ce('h1', undefined, tr('流程规则', 'Flow rules', lang)),
              ce('p', { className: 'dsha-page-sub' }, tr('这里是你定义的流程规则：收件箱有新文件或到点自动跑，也可 /routine 立即试跑。一次性的提醒与日程在「自动化任务」里管理。', 'Rules you define: they run on new desk-inbox files or on schedule, and /routine runs one now. One-off reminders live in Automations.', lang))),
            ce('div', { className: 'dsha-cab-row' },
              NButton({ variant: 'ghost', size: 'sm', icon: NIcon('Clock', 14), 'data-testid': 'dsha-routines-open-schedules', onClick: openNativeSchedules, children: tr('去「自动化任务」', 'Open Automations', lang) }),
              primary?.currentSessionId ? NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-routines-back-primary', onClick: () => { ctx.uiWorkspace?.openSession(primary.currentSessionId!); ctx.layout?.selectPanel(null) }, children: tr(`回到${primary.displayName}`, `Back to ${primary.displayName}`, lang) }) : null)),
          routines.length === 0
            ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, tr('当前尚未配置流程规则（可在 shared/routines.json 中声明）。', 'No routines configured yet.', lang)))
            : ce('div', { className: 'dsha-cab-grid' }, ...routines.map(r => {
              const seat = state.manifest.seats.find(s => s.id === r.seatId) ?? primary
              const trigIcon = r.trigger === 'schedule' ? NIcon('Clock', 13) : r.trigger === 'desk-inbox' ? NIcon('DeliverDoc', 13) : NIcon('Think', 13)
              return ce('div', { key: r.id, className: 'dsha-cab-card', 'data-testid': `dsha-routine-card-${r.id}` },
                ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                  ce('strong', { style: { fontWeight: 500, fontSize: '14px' } }, r.title),
                  NSwitch({ checked: r.enabled, disabled: busyId !== undefined, label: r.enabled ? tr(`暂停 ${r.title}`, `Pause ${r.title}`, lang) : tr(`开启 ${r.title}`, `Enable ${r.title}`, lang), 'data-testid': `dsha-routine-toggle-${r.id}`, onChange: next => onToggle(r.id, next) })),
                r.description ? ce('div', { className: 'dsha-view-muted' }, r.description) : null,
                ce('div', { className: 'dsha-cab-row' },
                  NTag({ tone: 'neutral', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, trigIcon, r.triggerLabel) }),
                  seat ? NTag({ tone: 'outline', children: `${seat.displayName} · ${tierBadge(seat.preset)}` }) : null,
                  NTag({ tone: 'quiet', children: `/routine ${r.id}` })),
                // BUG-114: the trigger reason and the provenance are first-class card content.
                r.lastTrigger !== undefined || r.sourceSessionId !== undefined || r.sourceQuote !== undefined
                  ? ce('div', { className: 'dsha-cab-row', style: { flexWrap: 'wrap', gap: '4px' } },
                    r.lastTrigger !== undefined ? NTag({ tone: 'info', 'data-testid': `dsha-routine-trigger-${r.id}`, children: `${r.lastTrigger.reason} · ${r.lastTrigger.at.slice(5, 16).replace('T', ' ')}` }) : null,
                    r.sourceSessionId !== undefined
                      ? NButton({ variant: 'ghost', size: 'sm', 'data-testid': `dsha-routine-source-${r.id}`, title: r.sourceQuote ?? '', onClick: () => { ctx.uiWorkspace?.openSession(r.sourceSessionId!); ctx.layout?.selectPanel(null) }, children: tr(`来源对话 ${readableSessionRef(state, r.sourceSessionId)}`, `From ${readableSessionRef(state, r.sourceSessionId)}`, lang) })
                      : NTag({ tone: 'quiet', 'data-testid': `dsha-routine-source-${r.id}`, children: tr('内置默认例程', 'Built-in default', lang) }))
                  : null,
                ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', marginTop: 'auto', paddingTop: '4px' } },
                  ce('span', { className: 'dsha-view-muted', style: { fontSize: '12px' } }, r.lastRunAt ? tr(`上次：${r.lastRunAt.slice(0, 16).replace('T', ' ')}${r.lastSummary ? ` · ${r.lastSummary}` : ''}`, `Last: ${r.lastRunAt.slice(0, 16).replace('T', ' ')}${r.lastSummary ? ` · ${r.lastSummary}` : ''}`, lang) : tr('尚未试跑', 'Never run yet', lang)),
                  NButton({ variant: 'primary', size: 'sm', disabled: busyId !== undefined, 'data-testid': `dsha-routine-run-${r.id}`, onClick: () => onRun(r.id), children: busyId === r.id ? tr('触发中…', 'Running…', lang) : tr('立即试跑', 'Run now', lang) })))
            })))))
  }
}

export function registerRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): void {
  const NavIcon = (props: { readonly size?: number }) => {
    const active = (useCabinetState(store).routines ?? []).filter(r => r.enabled).length
    return ce('span', { style: { position: 'relative', display: 'inline-flex' } }, ce(RoutinesIcon, props), active > 0 ? ce('span', { className: 'dsha-nav-badge info', 'data-testid': 'dsha-nav-routines-badge' }, String(active)) : null)
  }
  registerNavPanel(ctx, { id: CABINET_ROUTINES_PANEL_ID, order: 4, label: () => tr('流程规则', 'Flow rules'), icon: NavIcon, body: createRoutinesPanel(ctx, store), effectLabel: 'cabinet-client: routines panel' })
}
