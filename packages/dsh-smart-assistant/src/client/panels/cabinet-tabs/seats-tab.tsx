/**
 * Seat gallery grid (`cabGrid`) rendered on the main Cabinet Room tab.
 * Owns per-card direct-open lock and overflow menu open state.
 */
import type { SeatSpec } from '../../../core/types.ts'
import { useState, type ReactElement } from 'react'
import { isSeatRunning, type CabinetClientStore, type CabinetStateSnapshot } from '../../contract/api'
import { clearanceLabel, seatBadge, seatInk } from '../../contract/cards'
import type { ClientContext, SessionStatus } from '../../contract/contracts'
import { useKeyedSingleFlight } from '../../contract/hooks'
import { pluralEn } from '../../contract/i18n'
import {
  NIcon, NMenu, NStateDot, NTextShimmer, cabBetween as between, cabCard as card,
  cabRow as row, cls, nTag, smBtn as btn, tid,
} from '../../contract/primitives'
import { buildRoleEngagements, type NativeBoardSessionSummary } from '../../contract/role-projection'
import sharedStyles from '../../contract/shared.module.css'
import styles from '../panels.module.css'
import { seatDraftFromSeat, type ConfirmDialogState, type SeatDraft } from './shared'

export interface SeatsGalleryProps {
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly ctx: ClientContext
  readonly state: CabinetStateSnapshot
  readonly store: CabinetClientStore
  readonly primarySeatId: string | undefined
  readonly sessionsById: Readonly<Record<string, NativeBoardSessionSummary | undefined>>
  readonly statusMap: ReadonlyMap<string, SessionStatus>
  readonly archivedSet: ReadonlySet<string>
  readonly onOpenDraft: (next: SeatDraft) => void
  readonly setConfirmDlg: (dlg: ConfirmDialogState | undefined) => void
  readonly runAction: (work: Promise<unknown>, okMsg: string) => void
  readonly clearErr: () => void
  readonly setErr: (e: unknown) => void
}

export function SeatsGallery({
  lang,
  t,
  ctx,
  state,
  store,
  primarySeatId,
  sessionsById,
  statusMap,
  archivedSet,
  onOpenDraft,
  setConfirmDlg,
  runAction,
  clearErr,
  setErr,
}: SeatsGalleryProps): ReactElement {
  const [openMenuSeatId, setOpenMenuSeatId] = useState<string>()
  const openFlight = useKeyedSingleFlight()

  const openDirect = (seat: SeatSpec): void => {
    clearErr()
    void openFlight.run(
      seat.id,
      // `.catch` after the chain also catches a rejected `openSession`, not only `openSeatDirect`.
      () => store.openSeatDirect(seat.id).then(sid => ctx.uiWorkspace?.openSession(sid)).catch(setErr),
    )
  }

  const sealText = (seat: SeatSpec): string => seat.preset === 'cabinet-sealed'
    ? t('离线核算 · 断网隔离', 'Offline · Sealed')
    : seat.preset === 'cabinet-external'
      ? t('公网查证 · 外联隔离', 'Public Web · Isolated')
      : (seat.primary === true || seat.canDispatch)
        ? t('综合协调 · 主控席', 'General · Coordinator')
        : t('综合辅助 · 专席', 'General · Specialist')

  const renderSeatCard = (seat: SeatSpec): ReactElement => {
    const directSid = seat.currentSessionId
    const directStatus = directSid != null ? statusMap.get(directSid) : undefined
    const directWaiting = directStatus?.pendingInteraction != null
    const directRunning = directStatus?.running === true || (directSid != null && sessionsById[directSid]?.running === true)
    const isBlank = state.seatBlankById?.[seat.id] === true || (directSid != null && sessionsById[directSid]?.blank === true)
    const isRot = state.rotatingSeatId === seat.id
    const isPri = primarySeatId === seat.id
    const isOpening = openFlight.isPending(seat.id)
    const isRun = isSeatRunning(state, seat.id) || directRunning
    const activeEngs = isPri
      ? []
      : buildRoleEngagements(state, seat.id, statusMap, sessionsById, archivedSet).filter(e => e.status !== 'archived')
    const hasWaitEng = activeEngs.some(e => e.status === 'waiting')
    const hasRunEng = activeEngs.some(e => e.status === 'running')
    const statusNode = seat.disabled ? nTag('quiet', t('已停用', 'Off'))
      : (directWaiting || hasWaitEng)
        ? nTag('warning', row([<NStateDot key="d" state="warning" size={7} />, t('待你确认', 'Needs review')], { className: styles.statusRow }))
        : (isRun || hasRunEng)
          ? nTag('info', row([
            <NStateDot key="d" state="ongoing" size={11} />,
            <NTextShimmer key="s" active={true}>{t('执行中', 'Running')}</NTextShimmer>,
          ], { className: styles.statusRow }))
          : activeEngs.length > 0 ? nTag('success', row([
            <NStateDot key="d" state="done" size={7} />,
            t(`在办 ${activeEngs.length} 件事`, pluralEn(activeEngs.length, 'active matter', 'active matters')),
          ], { className: styles.statusRow }))
            : nTag(
              (isPri || !isBlank) ? 'success' : 'neutral',
              row([
                <NStateDot key="d" state={isPri || !isBlank ? 'done' : 'idle'} size={7} />,
                isPri ? t('主入口', 'Primary') : isBlank ? t('按需唤醒', 'Standby') : t('就绪', 'Ready'),
              ], { className: styles.statusRow }),
            )
    const menuItems = [
      ...(!seat.disabled && seat.currentSessionId
        ? [{ id: 'rotate', label: isRot ? t('轮转中…', 'Rotating…') : t('开启新篇章', 'New chapter'), disabled: isRot }]
        : []),
      { id: 'edit', label: t('编辑席位', 'Edit seat') },
      { id: 'clone', label: t('安全克隆', 'Clone seat') },
      ...(!isPri || seat.disabled
        ? [{ id: 'toggle', label: seat.disabled ? t('启用席位', 'Enable') : t('停用席位', 'Disable'), danger: !seat.disabled }]
        : []),
    ]
    const onMenuSelect = (id: string): void => {
      setOpenMenuSeatId(undefined)
      if (id === 'rotate') {
        setConfirmDlg({
          title: t('为席开启新篇章？', 'Start a new chapter for this seat?'),
          desc: t(
            '将归档当前会话并迁移日程到新会话；旧篇章可在原生已归档列表中找回。',
            'The current session will be archived and schedules moved to a new one; the old chapter stays recoverable in the native archived list.',
          ),
          cancelLabel: t('取消', 'Cancel'),
          confirmLabel: t('开启新篇章', 'Start new chapter'),
          onConfirm: () => {
            setConfirmDlg(undefined)
            runAction(store.mutateSeat({ action: 'rotate', seatId: seat.id }), t('已开启新篇章。', 'Rotated.'))
          },
        })
      } else if (id === 'edit') onOpenDraft(seatDraftFromSeat(seat, state.manifest.revision))
      else if (id === 'clone') onOpenDraft({
        mode: 'clone',
        sourceSeatId: seat.id,
        id: `${seat.id}-copy`,
        displayName: `${seat.displayName} ${t('(副本)', '(Copy)')}`,
        roleSummary: seat.roleSummary,
        preset: seat.preset,
        clearance: seat.clearance,
        badge: seat.badge,
        color: seat.color,
        canDispatch: false,
        canConsultText: '',
        whenToConsult: seat.routing?.whenToConsult ?? '',
        fsMode: seat.capabilities?.tools?.fsMode ?? 'read-write',
        reasoningEffort: seat.capabilities?.modelProfile?.reasoningEffort ?? 'inherit',
        authorizedDirs: [],
      })
      else if (id === 'toggle') {
        setConfirmDlg({
          title: seat.disabled ? t('启用该席位？', 'Enable this seat?') : t('停用该席位？', 'Disable this seat?'),
          desc: seat.disabled
            ? t('启用后席位会重新参与调度，并可按需唤醒新会话。', 'It will rejoin dispatch and can be woken for a new session.')
            : t(
              '停用后它不再接新派单；进行中的任务需先完成。已有会话与档案保留，可随时重新启用。',
              'It stops taking new dispatches once idle; finish in-flight tasks first. Existing sessions and files are kept and it can be re-enabled.',
            ),
          cancelLabel: t('取消', 'Cancel'),
          confirmLabel: seat.disabled ? t('启用席位', 'Enable seat') : t('停用席位', 'Disable seat'),
          danger: !seat.disabled,
          onConfirm: () => {
            setConfirmDlg(undefined)
            runAction(store.mutateSeat({ action: 'toggle-disabled', seatId: seat.id }), t('状态已更新。', 'Updated.'))
          },
        })
      }
    }
    const { id: sid } = seat
    const kbN = state.knowledgeBySeat?.[sid]?.length ?? 0
    const dirN = seat.authorizedDirs.length
    const scN = state.schedulesBySeat[sid]?.length ?? 0
    return card([
      between([
        row([
          <span
            key="dot"
            className={cls(sharedStyles.seatDot, isRun && sharedStyles.running)}
            style={{ background: seat.color || 'var(--dsha-accent)', color: seatInk(seat.color) }}
          >
            {seatBadge(seat.badge, seat.displayName)}
          </span>,
          <strong key="ttl" className={styles.seatTtl}>{seat.displayName}</strong>,
          <span key="st" className={styles.statusKeep}>{statusNode}</span>,
        ], { key: 'l', className: styles.nowrap1 }),
        <span key="r" className={styles.sealKeep}>
          {nTag(seat.preset === 'cabinet-sealed' ? 'success' : seat.preset === 'cabinet-external' ? 'warning' : 'outline', sealText(seat))}
        </span>,
      ], { key: 'top', className: styles.aiStart }),
      <div key="sum" className={sharedStyles.viewMuted}>{seat.roleSummary}</div>,
      between([
        <span key="meta" className={styles.f11T}>
          {`${clearanceLabel(seat.clearance, lang)} · ${t(`${kbN} 知识库`, `${kbN} KB`)} · ${t(`授权 ${dirN} 目录`, `${dirN} dirs`)} · ${t(`${scN} 项日程`, `${scN} sched`)}`}
        </span>,
        row([
          !seat.disabled
            ? btn(
              'primary',
              isOpening
                ? t('打开中…', 'Opening…')
                : isPri
                  ? (isBlank ? t('发起首轮对话', 'Start first chat') : t('回到主场对话', 'Open Home Chat'))
                  : t('直接对话', 'Direct Chat'),
              () => { openDirect(seat) },
              { key: 'open', disabled: isOpening, 'aria-busy': isOpening, 'data-testid': `dsha-seat-open-${sid}` },
            )
            : null,
          <NMenu
            key="menu"
            open={openMenuSeatId === sid}
            align="end"
            side="bottom"
            portal={true}
            items={menuItems}
            data-testid={`dsha-seat-more-${sid}`}
            onSelect={onMenuSelect}
            onClose={() => { setOpenMenuSeatId(undefined) }}
            anchor={btn('ghost', NIcon('Ellipsis', 15), () => { setOpenMenuSeatId(prev => (prev === sid ? undefined : sid)) }, {
              'aria-label': t('更多操作', 'More actions'),
              'aria-expanded': openMenuSeatId === sid,
              title: t('更多操作', 'More actions'),
            })}
          />,
        ], { key: 'acts', className: styles.g6 }),
      ], { key: 'foot', className: styles.foot }),
    ], tid(`dsha-seat-card-${sid}`, { key: sid, ...(seat.disabled ? { style: { opacity: 0.55 } } : {}) }))
  }

  return (
    <div className={sharedStyles.cabGrid} data-dsha-cab-grid="1">
      {state.manifest.seats.map(renderSeatCard)}
    </div>
  )
}
