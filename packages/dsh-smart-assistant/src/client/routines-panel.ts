/** Routines panel (Switch toggles, native Schedule bridge, 1-click run + Toast; opened from the sidebar footer utilities). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { autoSlug, flattenSchedules, fmtLocalDateTime, fmtRoutineReason, fmtRoutineTrigger, openSchedulesPanel, openSessionAndClose, readableSessionRef, registerNavPanel, tierBadge } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, NIcon, NSwitch, NTag, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openRightTabForSession } from './reader-tab'

export const CABINET_ROUTINES_PANEL_ID = 'cabinet-routines'

export function createRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetRoutinesPanel() {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store), [busyId, setBusyId] = useState<string | undefined>(), busyRef = useRef(false)
    const [creating, setCreating] = useState(false), [rid, setRid] = useState(''), [rtitle, setRtitle] = useState(''), [rseat, setRseat] = useState(''), [rtrigger, setRtrigger] = useState<'manual' | 'desk-inbox'>('manual'), [rprompt, setRprompt] = useState('')
    useEffect(() => { void store.refresh(true) }, [])
    const primary = findPrimarySeat(state), routines = state.routines ?? [], schedules = flattenSchedules(state), openNativeSchedules = () => openSchedulesPanel(ctx)
    const openScheduleDetail = (schedId: string, seatId: string): void => {
      const seatSessionId = state.manifest.seats.find(s => s.id === seatId)?.currentSessionId
        ?? primary?.currentSessionId
      if (seatSessionId === undefined) return
      ctx.layout?.selectPanel(null)
      openRightTabForSession(
        ctx,
        seatSessionId,
        () => {
          ctx.sidebarRight?.openTab('scheduleTask', {
            params: { sessionId: seatSessionId, id: schedId },
            revealIfOpened: true,
            preferNewPane: false,
          })
        },
        ['无法打开定时提醒详情：', 'Could not open reminder detail: '],
      )
    }
    const runBusy = (id: string, work: () => Promise<void>): void => {
      if (busyRef.current) return
      busyRef.current = true
      setBusyId(id)
      void work()
        .catch((e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning', holdMs: 4500 }))
        .finally(() => {
          busyRef.current = false
          setBusyId(undefined)
        })
    }
    const onToggle = (id: string, next: boolean): void => runBusy(id, () => store.toggleRoutine(id, next).then(r => { showCabinetToast(r.enabled ? tr(`已开启「${r.title}」`, `Enabled "${r.title}"`, lang) : tr(`已暂停「${r.title}」`, `Paused "${r.title}"`, lang), { tone: 'success' }) }))
    const onRun = (id: string): void => runBusy(id, () => store.runRoutine(id).then(res => {
      // BUG-114: an empty-inbox routine never pretends it dispatched anything.
      if (res.skipped === true) { const seatName = state.manifest.seats.find(s => s.id === res.seatId)?.displayName ?? 'assistant'; showCabinetToast(res.notice && lang === 'zh' ? res.notice : tr(`收件箱当前为空，未唤醒${seatName}。`, `Desk inbox is empty; ${seatName} was not woken.`, lang), { tone: 'warning', holdMs: 4200 }); return }
      showCabinetToast(tr(`已触发「${res.routine.title}」，正在切换至负责幕僚…`, `Triggered "${res.routine.title}"…`, lang), { tone: 'success' })
      if (res.sessionId !== undefined) openSessionAndClose(ctx, res.sessionId)
    }))
    const onCreate = (): void => {
      const rawId = rid.trim(), title = rtitle.trim(), prompt = rprompt.trim()
      const badId = rawId !== '' && !/^[a-z0-9][a-z0-9-]{0,47}$/u.test(rawId)
      if (title === '' || prompt === '' || badId) {
        const msg = tr(
          '请填写标题与执行指令（若填自定义 ID 须为小写字母/数字/-）。',
          'Title and prompt are required (custom id must use lowercase letters, digits, or -).',
          lang,
        )
        showCabinetToast(msg, { tone: 'warning' })
        return
      }
      const id = rawId !== '' ? rawId : autoSlug('rule', title, routines.map(r => r.id), 48)
      runBusy('__create__', () =>
        store.createRoutine({
          id,
          title,
          trigger: rtrigger,
          ...(rseat ? { seatId: rseat } : {}),
          prompt,
          enabled: false,
        }).then(() => {
          setCreating(false)
          setRid('')
          setRtitle('')
          setRprompt('')
          showCabinetToast(tr(`已新建流程规则「${title}」`, `Created routine "${title}"`, lang), { tone: 'success' })
        }),
      )
    }
    const onDelete = (id: string, title: string): void => runBusy(id, () => store.deleteRoutine(id).then(() => { showCabinetToast(tr(`已删除「${title}」`, `Deleted "${title}"`, lang), { tone: 'success' }) }))
    const onVal = (fn: (v: string) => void) => (e: { target: { value: string } }) => fn(e.target.value)

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-routines-panel', 'aria-label': tr('流程规则', 'Flow rules', lang) },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            ce(
              'div',
              undefined,
              ce('h1', undefined, tr('流程规则', 'Flow rules', lang)),
              ce(
                'p',
                { className: 'dsha-page-sub' },
                tr(
                  '这里统一管理你的常驻流程规则与主理人设定的定时提醒（点击下方提醒可直达右栏详情，或在「自动化任务」查看全部日程）。',
                  'Manage reusable flow rules and standing reminders here (click a reminder for right-pane detail or open Automations).',
                  lang,
                ),
              ),
            ),
            ce('div', { className: 'dsha-cab-row' }, NButton({ variant: 'primary', size: 'sm', icon: NIcon('Plus', 13), 'data-testid': 'dsha-routine-add', onClick: () => setCreating(v => !v), children: tr('新建规则', 'New Rule', lang) }), NButton({ variant: 'ghost', size: 'sm', icon: NIcon('Clock', 14), 'data-testid': 'dsha-routines-open-schedules', onClick: openNativeSchedules, children: tr('去「自动化任务」', 'Open Automations', lang) }), primary?.currentSessionId ? NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-routines-back-primary', onClick: () => openSessionAndClose(ctx, primary.currentSessionId!), children: tr(`回到${primary.displayName}`, `Back to ${primary.displayName}`, lang) }) : null)),
          creating
            ? ce(
                'div',
                { className: 'dsha-cab-card', 'data-testid': 'dsha-routine-form' },
                ce(
                  'div',
                  { className: 'dsha-cab-row' },
                  ce('input', {
                    className: 'dsha-cab-in',
                    style: { flex: 1 },
                    'data-testid': 'dsha-routine-title',
                    placeholder: tr('规则名称', 'Title', lang),
                    value: rtitle,
                    onChange: onVal(setRtitle),
                  }),
                  ce(
                    'select',
                    { className: 'dsha-cab-in', value: rseat, onChange: onVal(setRseat) },
                    ce('option', { value: '' }, tr('默认主理人', 'Default primary', lang)),
                    ...state.manifest.seats.filter(s => !s.disabled).map(s => ce('option', { key: s.id, value: s.id }, s.displayName)),
                  ),
                  ce(
                    'select',
                    {
                      className: 'dsha-cab-in',
                      value: rtrigger,
                      onChange: onVal(v => setRtrigger(v as 'manual' | 'desk-inbox')),
                    },
                    ce('option', { value: 'manual' }, tr('手动触发', 'Manual', lang)),
                    ce('option', { value: 'desk-inbox' }, tr('收件箱落入', 'Desk inbox', lang)),
                  ),
                ),
                ce('input', {
                  className: 'dsha-cab-in',
                  style: { width: '100%', boxSizing: 'border-box' },
                  'data-testid': 'dsha-routine-prompt',
                  placeholder: tr('触发时发给负责幕僚的执行指令', 'Prompt sent to advisor when triggered', lang),
                  value: rprompt,
                  onChange: onVal(setRprompt),
                }),
                ce(
                  'details',
                  { className: 'dsha-adv-details', 'data-testid': 'dsha-routine-form-advanced' },
                  ce('summary', { className: 'dsha-adv-summary' }, tr('高级选项：自定义规则标识', 'Advanced: Custom rule ID', lang)),
                  ce(
                    'div',
                    { className: 'dsha-cab-row', style: { marginTop: '8px' } },
                    ce('input', {
                      className: 'dsha-cab-in',
                      style: { width: '210px' },
                      'data-testid': 'dsha-routine-id',
                      placeholder: tr('留空自动生成（如 weekly-risk）', 'Auto if blank (e.g. weekly-risk)', lang),
                      value: rid,
                      onChange: onVal(setRid),
                    }),
                  ),
                ),
                ce(
                  'div',
                  { className: 'dsha-cab-row' },
                  NButton({
                    variant: 'primary',
                    size: 'sm',
                    'data-testid': 'dsha-routine-submit',
                    disabled: busyId !== undefined,
                    onClick: onCreate,
                    children: tr('保存规则', 'Save Rule', lang),
                  }),
                  NButton({
                    variant: 'outline',
                    size: 'sm',
                    onClick: () => setCreating(false),
                    children: tr('取消', 'Cancel', lang),
                  }),
                ),
              )
            : null,
          routines.length === 0 ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, tr('当前尚未配置流程规则（可在 shared/routines.json 中声明）。', 'No routines configured yet.', lang)))
            : ce('div', { className: 'dsha-cab-grid' }, ...routines.map(r => {
              const rawSeat = r.seatId !== undefined ? state.manifest.seats.find(s => s.id === r.seatId) : undefined, seatDisabled = rawSeat?.disabled === true, seat = seatDisabled ? undefined : (rawSeat ?? primary)
              const trigIcon = NIcon(r.trigger === 'schedule' ? 'Clock' : r.trigger === 'desk-inbox' ? 'DeliverDoc' : 'Think', 13), trigText = fmtRoutineTrigger(r, lang), reasonText = fmtRoutineReason(r, state, lang)
              const disabledHint = seatDisabled && rawSeat ? tr(`请先在「我的幕僚」启用 ${rawSeat.displayName}`, `Enable ${rawSeat.displayName} in My Team first`, lang) : undefined
              return ce('div', { key: r.id, className: 'dsha-cab-card', 'data-testid': `dsha-routine-card-${r.id}` },
                ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } }, ce('strong', { style: { fontWeight: 500, fontSize: '14px' } }, r.title), NSwitch({ checked: r.enabled && !seatDisabled, disabled: busyId !== undefined || (seatDisabled && !r.enabled), label: r.enabled ? tr(`暂停 ${r.title}`, `Pause ${r.title}`, lang) : tr(`开启 ${r.title}`, `Enable ${r.title}`, lang), 'data-testid': `dsha-routine-toggle-${r.id}`, onChange: next => onToggle(r.id, next) })),
                r.description ? ce('div', { className: 'dsha-view-muted' }, r.description) : null,
                ce('div', { className: 'dsha-cab-row' }, NTag({ tone: 'neutral', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, trigIcon, trigText) }), rawSeat && seatDisabled ? NTag({ tone: 'warning', children: tr(`${rawSeat.displayName} 已停用 · 已暂停`, `${rawSeat.displayName} disabled · paused`, lang) }) : seat ? NTag({ tone: 'outline', children: `${seat.displayName} · ${tierBadge(seat.preset, lang)}` }) : null),
                r.lastTrigger !== undefined || r.sourceSessionId !== undefined || r.sourceQuote !== undefined ? ce('div', { className: 'dsha-cab-row', style: { flexWrap: 'wrap', gap: '4px' } }, r.lastTrigger !== undefined ? NTag({ tone: 'info', 'data-testid': `dsha-routine-trigger-${r.id}`, children: `${reasonText} · ${fmtLocalDateTime(r.lastTrigger.at)}` }) : null, r.sourceSessionId !== undefined ? NButton({ variant: 'ghost', size: 'sm', 'data-testid': `dsha-routine-source-${r.id}`, title: r.sourceQuote ?? '', onClick: () => openSessionAndClose(ctx, r.sourceSessionId!), children: tr(`来源对话 ${readableSessionRef(state, r.sourceSessionId)}`, `From ${readableSessionRef(state, r.sourceSessionId)}`, lang) }) : NTag({ tone: 'quiet', 'data-testid': `dsha-routine-source-${r.id}`, children: tr('内置默认例程', 'Built-in default', lang) })) : null,
                ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', marginTop: 'auto', paddingTop: '4px' } }, ce('span', { className: 'dsha-view-muted', style: { fontSize: '12px' }, ...(r.lastRunAt ? { title: tr(`上次运行（UTC）：${r.lastRunAt}`, `Last run (UTC): ${r.lastRunAt}`, lang) } : {}) }, r.lastRunAt ? `${tr('上次：', 'Last: ', lang)}${fmtLocalDateTime(r.lastRunAt)}${reasonText ? ` · ${reasonText}` : ''}` : tr('尚未试跑', 'Never run yet', lang)), ce('div', { className: 'dsha-cab-row', style: { gap: '6px' } }, NButton({ variant: 'ghost', size: 'sm', disabled: busyId !== undefined, 'data-testid': `dsha-routine-del-${r.id}`, onClick: () => onDelete(r.id, r.title), children: tr('删除', 'Delete', lang) }), NButton({ variant: 'primary', size: 'sm', disabled: busyId !== undefined || seatDisabled, ...(disabledHint !== undefined ? { title: disabledHint } : {}), 'data-testid': `dsha-routine-run-${r.id}`, onClick: () => onRun(r.id), children: busyId === r.id ? tr('触发中…', 'Running…', lang) : tr('立即试跑', 'Run now', lang) }))))
            })),
          ce(
            'section',
            { className: 'dsha-cab-card', 'data-testid': 'dsha-routines-schedules-section' },
            ce(
              'div',
              { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
              ce('strong', { style: { fontWeight: 500, fontSize: '14px' } }, tr('主理人设定的定时提醒', 'Standing Scheduled Reminders', lang)),
              ce('span', { className: 'dsha-view-muted', style: { fontSize: '12px' } }, tr('点击查看右栏执行详情', 'Open right-pane detail', lang)),
            ),
            schedules.length === 0
              ? ce('div', { className: 'dsha-view-muted' }, tr('暂无激活中的定时提醒；在对话里说「每周五 17:00 提醒我…」即可自动创建。', 'No active scheduled reminders yet.', lang))
              : ce(
                  'div',
                  { className: 'dsha-view-stack' },
                  ...schedules.map(item =>
                    NButton({
                      key: `${item.seatId}:${item.id}`,
                      variant: 'outline',
                      size: 'sm',
                      'data-testid': `dsha-routine-sched-${item.id}`,
                      onClick: () => openScheduleDetail(item.id, item.seatId),
                      children: `${item.title} · ${item.seatName}${item.scheduledAt ? ` (${item.scheduledAt})` : ''}`,
                    } as never),
                  ),
                ),
          ),
        )))
  }
}

export function registerRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_ROUTINES_PANEL_ID, createRoutinesPanel(ctx, store), 'cabinet-client: routines panel')
}
