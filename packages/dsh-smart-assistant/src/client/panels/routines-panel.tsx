/** Routines panel (Switch toggles, native Schedule bridge, 1-click run + Toast; opened from the sidebar footer utilities). */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import {
  findPrimarySeat, projectCabinetLifecycle, projectSchedulesState, useCabinetState, type CabinetClientStore,
} from '../contract/api'
import { CommitmentLedgerSection, autoSlug, flattenSchedules, fmtLocalDateTime, fmtRoutineReason, fmtRoutineTrigger, openSchedulesPanel, openSessionAndClose, readableSessionRef, registerNavPanel, tierBadge, fmtScheduleAt } from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, useT } from '../contract/i18n'
import { CABINET_ROUTINES_PANEL_ID } from '../contract/ids'
import { openRightTabForSession } from '../contract/navigation'
import {
  NIcon, NModal, NSwitch, cabBetween as between, cabCard as card, cabMuted as muted, cabRow as row, cabStack as stack,
  cls, nTag, onVal, pageShell, smBtn, tid, toastOk, toastWarn,
} from '../contract/primitives'
import primStyles from '../contract/primitives.module.css'
import sharedStyles from '../contract/shared.module.css'
import styles from './panels.module.css'

export { CABINET_ROUTINES_PANEL_ID }

export function createRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): () => ReactElement {
  return function CabinetRoutinesPanel() {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [busyId, setBusyId] = useState<string>()
    const busyRef = useRef(false)
    const [confirmDel, setConfirmDel] = useState<{ id: string; title: string }>()
    const [creating, setCreating] = useState(false)
    const [editingId, setEditingId] = useState<string>()
    const [rid, setRid] = useState('')
    const [rtitle, setRtitle] = useState('')
    const [rseat, setRseat] = useState('')
    const [rtrigger, setRtrigger] = useState<'manual' | 'desk-inbox' | 'schedule'>('manual')
    const [rschedKind, setRschedKind] = useState<'daily' | 'weekly'>('daily')
    const [rschedTime, setRschedTime] = useState('09:00')
    const [rschedDays, setRschedDays] = useState<readonly number[]>([1, 2, 3, 4, 5])
    const [origSchedule, setOrigSchedule] = useState<(typeof routines)[number]['schedule']>(undefined)
    const [scheduleTouched, setScheduleTouched] = useState(false)
    const [rprompt, setRprompt] = useState('')
    const [formError, setFormError] = useState<'title' | 'prompt' | 'id' | 'time' | undefined>()
    const [advancedOpen, setAdvancedOpen] = useState(false)
    const [commitmentsMd, setCommitmentsMd] = useState('')
    const [commitmentsError, setCommitmentsError] = useState<string>()
    const [commitmentsLoaded, setCommitmentsLoaded] = useState(false)
    const aliveRef = useRef(true)
    const commitmentsSeqRef = useRef(0)
    const langRef = useRef(lang)
    langRef.current = lang
    const refreshCommitments = useCallback((): void => {
      const seq = ++commitmentsSeqRef.current
      void store.readFile('shared/commitments.md').then((r) => {
        if (!aliveRef.current || seq !== commitmentsSeqRef.current) return
        setCommitmentsError(undefined)
        setCommitmentsLoaded(true)
        if (typeof r.content === 'string') setCommitmentsMd(r.content)
      }, (e: unknown) => {
        if (!aliveRef.current || seq !== commitmentsSeqRef.current) return
        setCommitmentsError(fmtErr(e, langRef.current))
        setCommitmentsLoaded(true)
      })
    }, [])

    useEffect(() => {
      aliveRef.current = true
      void store.refresh(true)
      refreshCommitments()
      return () => { aliveRef.current = false }
    }, [refreshCommitments])
    const primary = findPrimarySeat(state)
    const routines = state.routines ?? []
    const enabledSeats = state.manifest.seats.filter(s => !s.disabled)
    const preservedSeatId = rseat !== '' && !enabledSeats.some(s => s.id === rseat) ? rseat : undefined
    const preservedSeat = preservedSeatId !== undefined ? state.manifest.seats.find(s => s.id === preservedSeatId) : undefined
    const schedules = flattenSchedules(state)
    const openNativeSchedules = (): void => { openSchedulesPanel(ctx) }
    const openScheduleDetail = (item: { id: string; seatId: string; sessionId?: string; targetKind?: 'session' | 'new' }): void => {
      if (item.targetKind === 'new') { openNativeSchedules(); return }
      const sid = item.sessionId ?? state.manifest.seats.find(s => s.id === item.seatId)?.currentSessionId ?? primary?.currentSessionId
      if (sid == null) {
        toastWarn(t('该提醒的原会话已不存在，已打开「自动化任务」查看全部日程。', 'The reminder session no longer exists; opening Automations instead.'), { holdMs: 4200 })
        openNativeSchedules()
        return
      }
      ctx.layout?.selectPanel(null)
      openRightTabForSession(
        ctx,
        sid,
        () => ctx.sidebarRight?.openTab('scheduleTask', { params: { sessionId: sid, id: item.id }, revealIfOpened: true, preferNewPane: false }),
        ['无法打开定时提醒详情：', 'Could not open reminder detail: '],
      )
    }
    const runBusy = (id: string, work: () => Promise<void>): void => {
      if (busyRef.current) return
      busyRef.current = true
      setBusyId(id)
      void work()
        .catch((e: unknown) => { toastWarn(fmtErr(e, lang), { holdMs: 4500 }) })
        .finally(() => { busyRef.current = false; setBusyId(undefined) })
    }
    const onToggle = (id: string, next: boolean): void => {
      runBusy(id, () => store.toggleRoutine(id, next).then((r) => {
        toastOk(r.enabled ? t(`已开启「${r.title}」`, `Enabled "${r.title}"`) : t(`已暂停「${r.title}」`, `Paused "${r.title}"`))
      }))
    }
    const onRun = (id: string): void => {
      runBusy(id, () => store.runRoutine(id).then((res) => {
        if (res.skipped === true) {
          const seatName = state.manifest.seats.find(s => s.id === res.seatId)?.displayName ?? primary?.displayName ?? t('主理人', 'your advisor')
          toastWarn(res.notice && lang === 'zh' ? res.notice : t(`收件箱当前为空，未唤醒${seatName}。`, `Desk inbox is empty; ${seatName} was not woken.`), { holdMs: 4200 })
          return
        }
        toastOk(t(`已触发「${res.routine.title}」`, `Triggered "${res.routine.title}"`))
        if (res.sessionId != null) openSessionAndClose(ctx, res.sessionId)
      }))
    }
    const focusFormField = (field: 'title' | 'prompt' | 'id' | 'time'): void => {
      const testid = field === 'title' ? 'dsha-routine-title'
        : field === 'prompt' ? 'dsha-routine-prompt'
          : field === 'time' ? 'dsha-routine-schedule-time' : 'dsha-routine-id'
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="${testid}"]`)
        if (el instanceof HTMLElement) el.focus({ preventScroll: false })
      })
    }
    const resetForm = (): void => {
      setCreating(false)
      setEditingId(undefined)
      setAdvancedOpen(false)
      setFormError(undefined)
      setRid('')
      setRtitle('')
      setRseat('')
      setRtrigger('manual')
      setRschedKind('daily')
      setRschedTime('09:00')
      setRschedDays([1, 2, 3, 4, 5])
      setOrigSchedule(undefined)
      setScheduleTouched(false)
      setRprompt('')
    }
    const openEdit = (r: (typeof routines)[number]): void => {
      setEditingId(r.id)
      setRid(r.id)
      setRtitle(r.title)
      setRseat(r.seatId ?? '')
      setRtrigger(r.trigger)
      setOrigSchedule(r.schedule)
      setScheduleTouched(false)
      if (r.schedule?.kind === 'weekly') {
        setRschedKind('weekly')
        setRschedTime(r.schedule.time.slice(0, 5))
        setRschedDays(r.schedule.weekdays)
      } else if (r.schedule?.kind === 'daily') {
        setRschedKind('daily')
        setRschedTime(r.schedule.time.slice(0, 5))
      } else {
        setRschedKind('daily')
        setRschedTime('09:00')
      }
      setRprompt(r.prompt)
      setFormError(undefined)
      setCreating(true)
      requestAnimationFrame(() => {
        const form = document.querySelector('[data-testid="dsha-routine-form"]')
        if (form instanceof HTMLElement) form.scrollIntoView({ block: 'start' })
      })
    }
    const onCreate = (): void => {
      const rawId = rid.trim()
      const title = rtitle.trim()
      const prompt = rprompt.trim()
      const keepOrigSchedule = editingId !== undefined && rtrigger === 'schedule' && !scheduleTouched && origSchedule !== undefined
      const schedValid = rtrigger !== 'schedule' || keepOrigSchedule
        || (/^([01]\d|2[0-3]):[0-5]\d$/u.test(rschedTime.trim()) && (rschedKind === 'daily' || rschedDays.length > 0))
      if (title === '' || prompt === '' || !schedValid || (editingId === undefined && rawId !== '' && !/^[a-z0-9][a-z0-9-]{0,47}$/u.test(rawId))) {
        const field = title === '' ? 'title' : prompt === '' ? 'prompt' : !schedValid ? 'time' : 'id'
        setFormError(field)
        if (field === 'id') setAdvancedOpen(true)
        focusFormField(field)
        toastWarn(t('请填写名称、指令及有效时间。', 'Title, prompt, and valid schedule time are required.'))
        return
      }
      setFormError(undefined)
      const schedule = rtrigger === 'schedule'
        ? (keepOrigSchedule
          ? origSchedule
          : rschedKind === 'weekly'
            ? {
              kind: 'weekly' as const,
              time: rschedTime.trim(),
              weekdays: [...rschedDays].sort((a, b) => a - b),
              ...(origSchedule !== undefined && origSchedule.kind !== 'cron' && origSchedule.timeZone ? { timeZone: origSchedule.timeZone } : {}),
            }
            : {
              kind: 'daily' as const,
              time: rschedTime.trim(),
              ...(origSchedule !== undefined && origSchedule.kind !== 'cron' && origSchedule.timeZone ? { timeZone: origSchedule.timeZone } : {}),
            })
        : undefined
      const payload = {
        title,
        trigger: rtrigger,
        ...(schedule !== undefined ? { schedule } : {}),
        ...(editingId !== undefined ? { seatId: rseat } : (rseat ? { seatId: rseat } : {})),
        prompt,
      }
      if (editingId !== undefined) {
        runBusy('__update__', () => store.updateRoutine(editingId, payload).then(() => {
          resetForm()
          toastOk(t(`已更新例行事务「${title}」`, `Updated routine "${title}"`))
        }))
        return
      }
      const id = rawId !== '' ? rawId : autoSlug('rule', title, routines.map(r => r.id), 48)
      runBusy('__create__', () => store.createRoutine({ id, ...payload, enabled: false }).then(() => {
        resetForm()
        toastOk(t(`已创建「${title}」（当前为暂停）`, `Created "${title}" (paused)`))
      }))
    }
    const onDelete = (id: string, title: string): void => {
      runBusy(id, () => store.deleteRoutine(id).then(() => {
        toastOk(t(`已删除「${title}」`, `Deleted "${title}"`))
      }))
    }

    const lifecycle = projectCabinetLifecycle(state)
    return pageShell(
      'dsha-routines-panel',
      t('例行事务', 'Routines'),
      <div>
        <h1>{t('例行事务', 'Routines')}</h1>
        <p className={primStyles.pageSub}>
          {t('这里统一管理你的常驻例行事务与主理人设定的定时提醒（点击下方提醒可直达右栏详情，或在「自动化任务」查看全部日程）。',
            'Manage reusable routines and standing reminders here (click a reminder for right-pane detail or open Automations).')}
        </p>
      </div>,
      row([
        smBtn('primary', t('新建例行', 'New Routine'), () => {
          if (creating && editingId === undefined) {
            resetForm()
            return
          }
          resetForm()
          setCreating(true)
          requestAnimationFrame(() => {
            const form = document.querySelector('[data-testid="dsha-routine-form"]')
            if (form instanceof HTMLElement) {
              form.scrollIntoView({ block: 'start' })
              const input = form.querySelector('[data-testid="dsha-routine-title"]')
              if (input instanceof HTMLElement) input.focus({ preventScroll: true })
            }
          })
        }, tid('dsha-routine-add', { key: 'add', icon: NIcon('Plus', 13) })),
        smBtn('ghost', t('去「自动化任务」', 'Open Automations'), openNativeSchedules, tid('dsha-routines-open-schedules', { key: 'sched', icon: NIcon('Clock', 14) })),
        primary?.currentSessionId
          ? smBtn('outline', t(`回到${primary.displayName}`, `Back to ${primary.displayName}`), () => { openSessionAndClose(ctx, primary.currentSessionId) },
            tid('dsha-routines-back-primary', { key: 'bp' }))
          : null,
      ]),
      [
        projectSchedulesState(state).status === 'error' ? (
          <div key="sched-err" role="alert" data-testid="dsha-routines-schedules-error" className={cls(sharedStyles.cabNotice, sharedStyles.warn)}>
            <span>{t('定时提醒加载失败，当前列表可能不完整。', 'Schedules failed to load; this list may be incomplete.')}</span>
            {smBtn('outline', t('重试加载', 'Retry'), () => { void store.refresh() }, tid('dsha-routines-schedules-retry', { key: 'retry' }))}
          </div>
        ) : null,
        creating ? card([
          row([
            <input
              key="t"
              data-testid="dsha-routine-title"
              className={cls(sharedStyles.cabIn, styles.inTitle)}
              aria-label={t('例行名称', 'Routine title')}
              aria-invalid={formError === 'title'}
              aria-describedby={formError === 'title' ? 'dsha-routine-form-error' : undefined}
              placeholder={t('例行名称', 'Title')}
              value={rtitle}
              onChange={onVal((v) => { setFormError(undefined); setRtitle(v) })}
            />,
            <select key="s" className={sharedStyles.cabIn} aria-label={t('负责幕僚', 'Owning advisor')} value={rseat} onChange={onVal(setRseat)}>
              <option value="">{t('默认主理人', 'Default primary')}</option>
              {preservedSeatId !== undefined ? (
                <option value={preservedSeatId} disabled data-testid="dsha-routine-seat-original">
                  {preservedSeat?.disabled === true
                    ? t(`${preservedSeat.displayName}（已停用）`, `${preservedSeat.displayName} (disabled)`)
                    : t(`${preservedSeatId}（席位缺失）`, `${preservedSeatId} (missing seat)`)}
                </option>
              ) : null}
              {enabledSeats.map(s => <option key={s.id} value={s.id}>{s.displayName}</option>)}
            </select>,
            <select key="tr" className={sharedStyles.cabIn} aria-label={t('触发方式', 'Trigger')} value={rtrigger} onChange={onVal((v) => { setRtrigger(v as 'manual' | 'desk-inbox' | 'schedule') })}>
              <option value="manual">{t('手动触发', 'Manual')}</option>
              <option value="desk-inbox">{t('收件箱落入', 'Desk inbox')}</option>
              <option value="schedule">{t('定时触发', 'Scheduled')}</option>
            </select>,
          ], { key: 'r1' }),
          rtrigger === 'schedule' ? row([
            <select key="sk" className={sharedStyles.cabIn} aria-label={t('周期', 'Frequency')} value={rschedKind} onChange={onVal((v) => { setFormError(undefined); setScheduleTouched(true); setRschedKind(v as 'daily' | 'weekly') })}>
              <option value="daily">{t('每天', 'Daily')}</option>
              <option value="weekly">{t('每周', 'Weekly')}</option>
            </select>,
            <input
              key="st"
              type="time"
              data-testid="dsha-routine-schedule-time"
              className={sharedStyles.cabIn}
              aria-label={t('触发时间', 'Trigger time')}
              aria-invalid={formError === 'time'}
              aria-describedby={formError === 'time' ? 'dsha-routine-form-error' : undefined}
              value={rschedTime}
              onChange={onVal((v) => { setFormError(undefined); setScheduleTouched(true); setRschedTime(v) })}
            />,
            rschedKind === 'weekly' ? row(([1, 2, 3, 4, 5, 6, 7] as const).map(d => (
              <label key={d} className={sharedStyles.cabRow} style={{ fontSize: '12px', gap: '3px' }}>
                <input
                  type="checkbox"
                  checked={rschedDays.includes(d)}
                  onChange={(e) => {
                    setFormError(undefined)
                    setScheduleTouched(true)
                    setRschedDays(prev => (e.target.checked ? [...new Set([...prev, d])].sort((a, b) => a - b) : prev.filter(x => x !== d)))
                  }}
                />
                {t(['一', '二', '三', '四', '五', '六', '日'][d - 1] ?? String(d), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d - 1] ?? String(d))}
              </label>
            )), { key: 'wd', className: styles.wrapG4 }) : null,
            origSchedule?.kind === 'cron' && !scheduleTouched
              ? <span key="cron-keep" className={sharedStyles.viewMuted}>{t(`保留原 Cron：${origSchedule.expression}`, `Keeping cron: ${origSchedule.expression}`)}</span>
              : null,
          ], { key: 'sched-row', className: styles.wrapG4 }) : null,
          <input
            key="pr"
            className={cls(sharedStyles.cabIn, styles.inFull)}
            data-testid="dsha-routine-prompt"
            aria-label={t('执行指令', 'Prompt')}
            aria-invalid={formError === 'prompt'}
            aria-describedby={formError === 'prompt' ? 'dsha-routine-form-error' : undefined}
            placeholder={t('触发时发给负责幕僚的执行指令', 'Prompt sent to advisor when triggered')}
            value={rprompt}
            onChange={onVal((v) => { setFormError(undefined); setRprompt(v) })}
          />,
          editingId === undefined ? (
            <details key="adv" className={sharedStyles.advDetails} open={advancedOpen} onToggle={(e) => { setAdvancedOpen(e.currentTarget.open) }} data-testid="dsha-routine-form-advanced">
              <summary className={sharedStyles.advSummary}>{t('高级选项：自定义编号', 'Advanced: Custom routine ID')}</summary>
              {row([
                <input
                  key="rid"
                  className={cls(sharedStyles.cabIn, styles.in210)}
                  data-testid="dsha-routine-id"
                  aria-label={t('自定义编号', 'Custom routine ID')}
                  aria-invalid={formError === 'id'}
                  aria-describedby={formError === 'id' ? 'dsha-routine-form-error' : undefined}
                  placeholder={t('留空自动生成（仅支持小写字母、数字或短横线）', 'Auto if blank (a-z, 0-9, or -)')}
                  value={rid}
                  onChange={onVal((v) => { setFormError(undefined); setRid(v) })}
                />,
              ], { className: sharedStyles.mt8 })}
            </details>
          ) : null,
          formError !== undefined ? (
            <div key="ferr" id="dsha-routine-form-error" data-testid="dsha-routine-form-error" role="alert" className={sharedStyles.cabWarn}>
              {t('请填写例行名称、执行指令及有效时间；自定义编号须为小写字母、数字或短横线。', 'Title, prompt, and valid time are required; custom id must use lowercase letters, digits, or -.')}
            </div>
          ) : null,
          row([
            smBtn('primary', editingId !== undefined ? t('保存修改', 'Save changes') : t('保存例行', 'Save Routine'), onCreate, tid('dsha-routine-submit', { key: 's', disabled: busyId != null })),
            smBtn('outline', t('取消', 'Cancel'), resetForm, { key: 'c' }),
          ], { key: 'act' }),
        ], tid('dsha-routine-form', { key: 'create-form' })) : null,
        lifecycle.phase === 'idle' || lifecycle.phase === 'booting' ? (
          <div key="loading" className={sharedStyles.emptyRow} aria-live="polite">{t('正在加载例行事务…', 'Loading routines…')}</div>
        ) : lifecycle.phase === 'boot_error' || lifecycle.error != null ? (
          <div key="err" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-routines-state-error">
            <span>{t('例行事务加载失败，当前可能不是最新。', 'Routines failed to load; this view may be stale.')}</span>
            {smBtn('outline', t('重试加载', 'Retry'), () => { void store.refresh() })}
          </div>
        ) : !routines.length ? (
          <div key="empty" className={sharedStyles.emptyRow}>
            <span>{t('当前尚未配置例行事务。', 'No routines configured yet.')}</span>
          </div>
        ) : (
          <div key="grid" className={sharedStyles.cabGrid} data-dsha-cab-grid="1">
            {routines.map((r) => {
              const rawSeat = r.seatId != null ? state.manifest.seats.find(s => s.id === r.seatId) : undefined
              const seatDisabled = rawSeat?.disabled === true
              const seatMissing = r.seatId != null && rawSeat === undefined
              const seatUnavailable = seatDisabled || seatMissing
              const seat = seatUnavailable ? undefined : (rawSeat ?? primary)
              const trigIcon = NIcon(r.trigger === 'schedule' ? 'Clock' : r.trigger === 'desk-inbox' ? 'DeliverDoc' : 'Think', 13)
              const trigText = fmtRoutineTrigger(r, lang)
              const reasonText = fmtRoutineReason(r, state, lang)
              const disabledHint = seatDisabled
                ? t(`请先在「我的幕僚」启用 ${rawSeat.displayName}`, `Enable ${rawSeat.displayName} in My Team first`)
                : seatMissing
                  ? t(`负责席位 ${r.seatId} 已不存在，请编辑该例程改用可用席位`, `Seat ${r.seatId} no longer exists; edit this routine to pick an available seat`)
                  : undefined
              return card([
                between([
                  <strong key="t" className={sharedStyles.f14}>{r.title}</strong>,
                  <NSwitch
                    key="sw"
                    data-testid={`dsha-routine-toggle-${r.id}`}
                    checked={r.enabled && !seatUnavailable}
                    disabled={busyId != null || seatUnavailable}
                    label={seatDisabled
                      ? t(`${rawSeat.displayName} 已停用，规则已暂停`, `${rawSeat.displayName} disabled; rule paused`)
                      : seatMissing
                        ? t(`负责席位 ${r.seatId} 不存在，规则已暂停`, `Seat ${r.seatId} missing; rule paused`)
                        : r.enabled ? t(`暂停 ${r.title}`, `Pause ${r.title}`) : t(`开启 ${r.title}`, `Enable ${r.title}`)}
                    onChange={(next) => { onToggle(r.id, next) }}
                  />,
                ], { key: 'h' }),
                r.description ? <div key="d" className={sharedStyles.viewMuted}>{r.description}</div> : null,
                row([
                  <span key="tg" className={styles.routineTrigTag}>
                    {nTag('neutral', <span className={styles.routineTrigInner}>{trigIcon}<span>{trigText}</span></span>)}
                  </span>,
                  r.lastStatus === 'error' ? <span key="err">{nTag('danger', t('上次执行异常', 'Last run failed'))}</span> : null,
                  rawSeat && seatDisabled
                    ? <span key="ds" data-testid={`dsha-routine-seat-disabled-${r.id}`}>{nTag('warning', t(`${rawSeat.displayName} 已停用 · 已暂停`, `${rawSeat.displayName} disabled · paused`))}</span>
                    : seatMissing
                      ? <span key="ms" data-testid={`dsha-routine-seat-missing-${r.id}`}>{nTag('warning', t(`席位 ${r.seatId} 已缺失 · 已暂停`, `Seat ${r.seatId} missing · paused`))}</span>
                      : seat ? <span key="st">{nTag('outline', `${seat.displayName} · ${tierBadge(seat.preset, lang)}`)}</span> : null,
                ], { key: 'r1', className: styles.wrapG4 }),
                r.lastTrigger != null || r.sourceSessionId != null || r.sourceQuote != null ? row([
                  r.lastTrigger != null
                    ? (
                      <span key="lt" className={styles.routineTrigTag}>
                        {nTag(
                          'info',
                          `${reasonText}${typeof r.lastTrigger.at === 'string' && r.lastTrigger.at.trim() !== '' ? ` · ${fmtLocalDateTime(r.lastTrigger.at)}` : ''}`,
                          `dsha-routine-trigger-${r.id}`,
                        )}
                      </span>
                    )
                    : null,
                  r.sourceSessionId != null
                    ? smBtn('ghost', t(`来源对话 ${readableSessionRef(state, r.sourceSessionId)}`, `From ${readableSessionRef(state, r.sourceSessionId)}`),
                      () => { openSessionAndClose(ctx, r.sourceSessionId) }, tid(`dsha-routine-source-${r.id}`, { key: 'src', title: r.sourceQuote ?? '' }))
                    : <span key="src">{nTag('quiet', t('内置默认例程', 'Built-in default'), `dsha-routine-source-${r.id}`)}</span>,
                ], { key: 'r2', className: styles.wrapG4 }) : null,
                row([
                  <span
                    key="lr"
                    className={cls(sharedStyles.viewMuted, sharedStyles.f12)}
                    {...(r.lastRunAt ? { title: t(`上次运行：${fmtLocalDateTime(r.lastRunAt)}`, `Last run: ${fmtLocalDateTime(r.lastRunAt)}`) } : {})}
                  >
                    {r.lastRunAt ? `${t('上次：', 'Last: ')}${fmtLocalDateTime(r.lastRunAt)}${reasonText ? ` · ${reasonText}` : ''}` : t('尚未试跑', 'Never run yet')}
                  </span>,
                  row([
                    smBtn('ghost', t('编辑', 'Edit'), () => { openEdit(r) }, tid(`dsha-routine-edit-${r.id}`, { key: 'ed', disabled: busyId != null })),
                    smBtn('ghost', t('删除', 'Delete'), () => { setConfirmDel({ id: r.id, title: r.title }) }, tid(`dsha-routine-del-${r.id}`, { key: 'del', disabled: busyId != null })),
                    smBtn('primary', busyId === r.id ? t('触发中…', 'Running…') : t('立即试跑', 'Run now'), () => { onRun(r.id) },
                      tid(`dsha-routine-run-${r.id}`, { key: 'run', disabled: busyId != null || seatUnavailable, ...(disabledHint != null ? { title: disabledHint } : {}) })),
                  ], { key: 'btns', className: styles.footBtns }),
                ], { key: 'ft', className: styles.foot }),
              ], tid(`dsha-routine-card-${r.id}`, { key: r.id, ...(r.lastStatus === 'error' ? { className: styles.routineCardErr } : {}) }))
            })}
          </div>
        ),
        <section key="sched" data-testid="dsha-routines-schedules-section" className={sharedStyles.cabCard} data-dsha-cab-card="1">
          {between([
            <strong key="t" className={sharedStyles.f14}>{t('主理人设定的定时提醒', 'Standing Scheduled Reminders')}</strong>,
            <span key="s" className={cls(sharedStyles.viewMuted, sharedStyles.f12)}>{t('点击查看右栏执行详情', 'Open right-pane detail')}</span>,
          ])}
          {!schedules.length ? muted(t('暂无激活中的定时提醒；在对话里说「每周五 17:00 提醒我…」即可自动创建。', 'No active scheduled reminders yet.'))
            : stack(schedules.map((item) => {
              const when = fmtScheduleAt(item.scheduledAt)
              return smBtn('outline', `${item.title} · ${item.scopeTitle ?? item.seatName}${when ? ` (${when})` : ''}`, () => { openScheduleDetail(item) },
                tid(`dsha-routine-sched-${item.id}`, { key: `${item.seatId}:${item.id}` }))
            }))}
        </section>,
        <section key="commits" data-testid="dsha-routines-commitments-section" className={sharedStyles.cabCard} data-dsha-cab-card="1">
          {between([
            <strong key="t" className={sharedStyles.f14}>{t('承诺待办与到期跟踪', 'Commitments & Due Items')}</strong>,
            smBtn('ghost', NIcon('Refresh', 13), () => { refreshCommitments(); void store.refresh(true) }, { key: 'rc', 'aria-label': t('刷新承诺', 'Refresh commitments') }),
          ])}
          {commitmentsError != null ? (
            <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-routines-commitments-error">
              <span>{t(`承诺待办读取失败：${commitmentsError}`, `Failed to load commitments: ${commitmentsError}`)}</span>
              {smBtn('outline', t('重试加载', 'Retry'), refreshCommitments, tid('dsha-routines-commitments-retry', { key: 'retry' }))}
            </div>
          ) : !commitmentsLoaded ? (
            <div key="commitments-loading" className={sharedStyles.viewMuted} role="status" data-testid="dsha-routines-commitments-loading">
              {t('正在读取承诺待办…', 'Loading commitments…')}
            </div>
          ) : (
            <CommitmentLedgerSection
              markdown={commitmentsMd}
              ctx={ctx}
              store={store}
              state={state}
              lang={lang}
              overdueTestId="dsha-routines-overdue"
              onAfterMutate={() => { refreshCommitments(); return store.refresh(true) }}
              emptyHint={t('暂无待跟踪的承诺事项。', 'No open commitments yet.')}
            />
          )}
        </section>,
      ],
      <NModal
        open={confirmDel != null}
        title={t('确认删除这项例行事务？', 'Delete routine?')}
        description={confirmDel ? t(`删除「${confirmDel.title}」后不可撤销，该例行事务将不再触发。`, `Deleting "${confirmDel.title}" cannot be undone.`) : ''}
        closeLabel={t('关闭', 'Close')}
        onClose={() => { setConfirmDel(undefined) }}
        footer={row([
          smBtn('outline', t('取消', 'Cancel'), () => { setConfirmDel(undefined) }, tid('dsha-routine-del-cancel', { key: 'c' })),
          smBtn('primary', t('确认删除', 'Delete'), () => {
            const target = confirmDel
            setConfirmDel(undefined)
            if (target) onDelete(target.id, target.title)
          }, tid('dsha-routine-del-confirm', { key: 'ok', disabled: busyId != null })),
        ])}
      />,
    )
  }
}

export function registerRoutinesPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_ROUTINES_PANEL_ID, createRoutinesPanel(ctx, store), 'cabinet-client: routines panel')
}
