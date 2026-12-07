/** Routines panel (Switch toggles, native Schedule bridge, 1-click run + Toast; opened from the sidebar footer utilities). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { autoSlug, flattenSchedules, fmtLocalDateTime, fmtRoutineReason, fmtRoutineTrigger, fmtScheduleAt, openSchedulesPanel, openSessionAndClose, readableSessionRef, registerNavPanel,
  tierBadge } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, useT } from './chrome/i18n'
import { NIcon, NModal, NSwitch, NTag, cabBetween as between, cabCard as card, cabMuted as muted, cabRow as row, cabStack as stack, onVal, showCabinetToast, smBtn } from './chrome/primitives'
import { createElement as ce, reactSurface, type El } from './chrome/runtime'
import { openRightTabForSession } from './reader-tab'

export const CABINET_ROUTINES_PANEL_ID = 'cabinet-routines'

export function createRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): () => El {
  return function CabinetRoutinesPanel() {
    const [lang, t] = useT(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [busyId, setBusyId] = useState<string | undefined>(), busyRef = useRef(false)
    const [confirmDel, setConfirmDel] = useState<{ id: string; title: string } | undefined>()
    const [creating, setCreating] = useState(false), [rid, setRid] = useState(''), [rtitle, setRtitle] = useState(''), [rseat, setRseat] = useState('')
    const [rtrigger, setRtrigger] = useState<'manual' | 'desk-inbox'>('manual'), [rprompt, setRprompt] = useState('')
    useEffect(() => { void store.refresh(true) }, [])
    const primary = findPrimarySeat(state), routines = state.routines ?? [], schedules = flattenSchedules(state), openNativeSchedules = () => openSchedulesPanel(ctx)
    const openScheduleDetail = (item: { id: string; seatId: string; sessionId?: string; targetKind?: 'session' | 'new' }): void => {
      if (item.targetKind === 'new') { openNativeSchedules(); return }
      const sid = item.sessionId ?? state.manifest.seats.find(s => s.id === item.seatId)?.currentSessionId ?? primary?.currentSessionId
      if (sid === undefined) return
      ctx.layout?.selectPanel(null)
      openRightTabForSession(ctx, sid, () => ctx.sidebarRight?.openTab('scheduleTask', { params: { sessionId: sid, id: item.id }, revealIfOpened: true, preferNewPane: false }),
        ['无法打开定时提醒详情：', 'Could not open reminder detail: '])
    }
    const runBusy = (id: string, work: () => Promise<void>): void => {
      if (busyRef.current) return
      busyRef.current = true; setBusyId(id)
      void work().catch((e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning', holdMs: 4500 })).finally(() => { busyRef.current = false; setBusyId(undefined) })
    }
    const onToggle = (id: string, next: boolean): void =>
      runBusy(id, () => store.toggleRoutine(id, next).then(r =>
        showCabinetToast(r.enabled ? t(`已开启「${r.title}」`, `Enabled "${r.title}"`) : t(`已暂停「${r.title}」`, `Paused "${r.title}"`), { tone: 'success' })))
    const onRun = (id: string): void => runBusy(id, () => store.runRoutine(id).then(res => {
      if (res.skipped === true) {
        const seatName = state.manifest.seats.find(s => s.id === res.seatId)?.displayName ?? 'assistant'
        showCabinetToast(res.notice && lang === 'zh' ? res.notice : t(`收件箱当前为空，未唤醒${seatName}。`, `Desk inbox is empty; ${seatName} was not woken.`), { tone: 'warning', holdMs: 4200 })
        return
      }
      showCabinetToast(t(`已触发「${res.routine.title}」，正在切换至负责幕僚…`, `Triggered "${res.routine.title}"…`), { tone: 'success' })
      if (res.sessionId !== undefined) openSessionAndClose(ctx, res.sessionId)
    }))
    const onCreate = (): void => {
      const rawId = rid.trim(), title = rtitle.trim(), prompt = rprompt.trim()
      if (title === '' || prompt === '' || (rawId !== '' && !/^[a-z0-9][a-z0-9-]{0,47}$/u.test(rawId))) {
        showCabinetToast(t('请填写标题与执行指令（若填自定义 ID 须为小写字母/数字/-）。', 'Title and prompt are required (custom id must use lowercase letters, digits, or -).'), { tone: 'warning' })
        return
      }
      const id = rawId !== '' ? rawId : autoSlug('rule', title, routines.map(r => r.id), 48)
      runBusy('__create__', () => store.createRoutine({ id, title, trigger: rtrigger, ...(rseat ? { seatId: rseat } : {}), prompt, enabled: false }).then(() => {
        setCreating(false); setRid(''); setRtitle(''); setRprompt('')
        showCabinetToast(t(`已新建流程规则「${title}」`, `Created routine "${title}"`), { tone: 'success' })
      }))
    }
    const onDelete = (id: string, title: string): void => runBusy(id, () => store.deleteRoutine(id).then(() => showCabinetToast(t(`已删除「${title}」`, `Deleted "${title}"`), { tone: 'success' })))

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-routines-panel', 'aria-label': t('流程规则', 'Flow rules') },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            ce('div', undefined, ce('h1', undefined, t('流程规则', 'Flow rules')),
              ce('p', { className: 'dsha-page-sub' },
                t('这里统一管理你的常驻流程规则与主理人设定的定时提醒（点击下方提醒可直达右栏详情，或在「自动化任务」查看全部日程）。',
                  'Manage reusable flow rules and standing reminders here (click a reminder for right-pane detail or open Automations).'))),
            row([
              smBtn('primary', t('新建规则', 'New Rule'), () => setCreating(v => !v), { icon: NIcon('Plus', 13), 'data-testid': 'dsha-routine-add' }),
              smBtn('ghost', t('去「自动化任务」', 'Open Automations'), openNativeSchedules, { icon: NIcon('Clock', 14), 'data-testid': 'dsha-routines-open-schedules' }),
              primary?.currentSessionId
                ? smBtn('outline', t(`回到${primary.displayName}`, `Back to ${primary.displayName}`), () => openSessionAndClose(ctx, primary.currentSessionId!),
                  { 'data-testid': 'dsha-routines-back-primary' }) : null])),
          creating ? card([
            row([
              ce('input', { className: 'dsha-cab-in', style: { flex: 1 }, 'data-testid': 'dsha-routine-title', placeholder: t('规则名称', 'Title'), value: rtitle, onChange: onVal(setRtitle) }),
              ce('select', { className: 'dsha-cab-in', value: rseat, onChange: onVal(setRseat) },
                ce('option', { value: '' }, t('默认主理人', 'Default primary')),
                ...state.manifest.seats.filter(s => !s.disabled).map(s => ce('option', { key: s.id, value: s.id }, s.displayName))),
              ce('select', { className: 'dsha-cab-in', value: rtrigger, onChange: onVal(v => setRtrigger(v as 'manual' | 'desk-inbox')) },
                ce('option', { value: 'manual' }, t('手动触发', 'Manual')),
                ce('option', { value: 'desk-inbox' }, t('收件箱落入', 'Desk inbox')))]),
            ce('input', { className: 'dsha-cab-in', style: { width: '100%', boxSizing: 'border-box' }, 'data-testid': 'dsha-routine-prompt',
              placeholder: t('触发时发给负责幕僚的执行指令', 'Prompt sent to advisor when triggered'), value: rprompt, onChange: onVal(setRprompt) }),
            ce('details', { className: 'dsha-adv-details', 'data-testid': 'dsha-routine-form-advanced' },
              ce('summary', { className: 'dsha-adv-summary' }, t('高级选项：自定义规则标识', 'Advanced: Custom rule ID')),
              row([
                ce('input', { className: 'dsha-cab-in', style: { width: '210px' }, 'data-testid': 'dsha-routine-id', placeholder: t('留空自动生成（如 weekly-risk）', 'Auto if blank (e.g. weekly-risk)'),
                  value: rid, onChange: onVal(setRid) })], { style: { marginTop: '8px' } })),
            row([
              smBtn('primary', t('保存规则', 'Save Rule'), onCreate, { 'data-testid': 'dsha-routine-submit', disabled: busyId !== undefined }),
              smBtn('outline', t('取消', 'Cancel'), () => setCreating(false))])], { 'data-testid': 'dsha-routine-form' }) : null,
          routines.length === 0 ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, t('当前尚未配置流程规则（可在 shared/routines.json 中声明）。', 'No routines configured yet.')))
            : ce('div', { className: 'dsha-cab-grid' }, ...routines.map(r => {
                const rawSeat = r.seatId !== undefined ? state.manifest.seats.find(s => s.id === r.seatId) : undefined, seatDisabled = rawSeat?.disabled === true, seat = seatDisabled ? undefined
                  : (rawSeat ?? primary)
                const trigIcon = NIcon(r.trigger === 'schedule' ? 'Clock' : r.trigger === 'desk-inbox' ? 'DeliverDoc' : 'Think', 13), trigText = fmtRoutineTrigger(r, lang),
                  reasonText = fmtRoutineReason(r, state, lang)
                const disabledHint = seatDisabled && rawSeat ? t(`请先在「我的幕僚」启用 ${rawSeat.displayName}`, `Enable ${rawSeat.displayName} in My Team first`) : undefined
                return card([
                  between([ce('strong', { style: { fontWeight: 500, fontSize: '14px' } }, r.title),
                    NSwitch({ checked: r.enabled && !seatDisabled, disabled: busyId !== undefined || (seatDisabled && !r.enabled), label: r.enabled
                      ? t(`暂停 ${r.title}`, `Pause ${r.title}`) : t(`开启 ${r.title}`, `Enable ${r.title}`), 'data-testid': `dsha-routine-toggle-${r.id}`,
                      onChange: next => onToggle(r.id, next) })]),
                  r.description ? muted(r.description) : null,
                  row([NTag({ tone: 'neutral', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, trigIcon, trigText) }), rawSeat
                    && seatDisabled ? NTag({ tone: 'warning',
                      children: t(`${rawSeat.displayName} 已停用 · 已暂停`, `${rawSeat.displayName} disabled · paused`) }) : seat ? NTag({ tone: 'outline', children: `${seat.displayName} · ${tierBadge(seat.preset,
                        lang)}` }) : null]),
                  r.lastTrigger !== undefined || r.sourceSessionId !== undefined || r.sourceQuote !== undefined
                    ? row([
                      r.lastTrigger !== undefined
                        ? NTag({
                          tone: 'info',
                          'data-testid': `dsha-routine-trigger-${r.id}`,
                          children: `${reasonText} · ${fmtLocalDateTime(r.lastTrigger.at)}`,
                        })
                        : null,
                      r.sourceSessionId !== undefined
                        ? smBtn(
                          'ghost',
                          t(`来源对话 ${readableSessionRef(state, r.sourceSessionId)}`, `From ${readableSessionRef(state, r.sourceSessionId)}`),
                          () => openSessionAndClose(ctx, r.sourceSessionId!),
                          { 'data-testid': `dsha-routine-source-${r.id}`, title: r.sourceQuote ?? '' },
                        )
                        : NTag({ tone: 'quiet', 'data-testid': `dsha-routine-source-${r.id}`, children: t('内置默认例程', 'Built-in default') })], { style: { flexWrap: 'wrap', gap: '4px' } })
                    : null,
                  row([
                    ce('span', { className: 'dsha-view-muted', style: { fontSize: '12px' },
                      ...(r.lastRunAt ? { title: t(`上次运行（UTC）：${r.lastRunAt}`, `Last run (UTC): ${r.lastRunAt}`) } : {}) }, r.lastRunAt ? `${t('上次：',
                        'Last: ')}${fmtLocalDateTime(r.lastRunAt)}${reasonText ? ` · ${reasonText}` : ''}` : t('尚未试跑', 'Never run yet')),
                    row([
                      smBtn('ghost', t('删除', 'Delete'), () => setConfirmDel({ id: r.id, title: r.title }), { disabled: busyId !== undefined, 'data-testid': `dsha-routine-del-${r.id}` }),
                      smBtn('primary', busyId === r.id ? t('触发中…', 'Running…') : t('立即试跑', 'Run now'), () => onRun(r.id),
                        { disabled: busyId !== undefined || seatDisabled, ...(disabledHint !== undefined ? { title: disabledHint } : {}), 'data-testid': `dsha-routine-run-${r.id}` })],
                          { style: { gap: '6px' } })], { style: { justifyContent: 'space-between', marginTop: 'auto', paddingTop: '4px' } })],
                            { key: r.id, 'data-testid': `dsha-routine-card-${r.id}` })
              })),
          ce('section', { className: 'dsha-cab-card', 'data-testid': 'dsha-routines-schedules-section' },
            between([ce('strong', { style: { fontWeight: 500, fontSize: '14px' } }, t('主理人设定的定时提醒', 'Standing Scheduled Reminders')),
              ce('span', { className: 'dsha-view-muted', style: { fontSize: '12px' } }, t('点击查看右栏执行详情', 'Open right-pane detail'))]),
            schedules.length === 0 ? muted(t('暂无激活中的定时提醒；在对话里说「每周五 17:00 提醒我…」即可自动创建。', 'No active scheduled reminders yet.'))
              : stack(schedules.map(item => {
                  const when = fmtScheduleAt(item.scheduledAt)
                  return smBtn('outline', `${item.title} · ${item.scopeTitle ?? item.seatName}${when ? ` (${when})` : ''}`, () => openScheduleDetail(item),
                    { key: `${item.seatId}:${item.id}`, 'data-testid': `dsha-routine-sched-${item.id}` })
                }))))),
      NModal({
        open: confirmDel !== undefined,
        title: t('确认删除流程规则？', 'Delete flow rule?'),
        description: confirmDel ? t(`删除「${confirmDel.title}」后不可撤销，该规则将不再触发。`, `Deleting "${confirmDel.title}" cannot be undone.`) : '',
        closeLabel: t('关闭', 'Close'),
        onClose: () => setConfirmDel(undefined),
        footer: row([
          smBtn('outline', t('取消', 'Cancel'), () => setConfirmDel(undefined), { 'data-testid': 'dsha-routine-del-cancel' }),
          smBtn('primary', t('确认删除', 'Delete'), () => { const target = confirmDel; setConfirmDel(undefined); if (target) onDelete(target.id, target.title) },
            { disabled: busyId !== undefined, 'data-testid': 'dsha-routine-del-confirm' }),
        ]),
      }))
  }
}

export function registerRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_ROUTINES_PANEL_ID, createRoutinesPanel(ctx, store), 'cabinet-client: routines panel')
}
