/**
 * Shared types, draft cache, desk-path diagnostics, and form controls used by two or more
 * modules under `cabinet-tabs/` and the owning `cabinet-panel.tsx` shell.
 */
import type { AuthorizedDir, CabinetPresetId, ClearanceLevel, SeatReasoningEffort, SeatSpec } from '../../../core/types.ts'
import type { CSSProperties, ReactElement } from 'react'
import { onVal } from '../../contract/primitives'
import sharedStyles from '../../contract/shared.module.css'

export type CabinetTabId = 'seats' | 'brain' | 'audit'

export type Notice = { text: string; tone: 'ok' | 'warn' | 'err'; field?: 'display' | 'id' | 'color' | 'dir' | 'role' }

export interface ConfirmDialogState {
  title: string
  desc: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void
}

export interface SeatDraft {
  mode: 'create' | 'edit' | 'clone'
  sourceSeatId?: string
  baseRevision?: number | undefined
  /** Canonical SeatSpec snapshot captured when the edit draft opened; detects same-seat remote edits. */
  baseSeatJson?: string | undefined
  /** True once the baseline seat changed remotely; saving stays blocked until an explicit reload. */
  staleBase?: boolean | undefined
  id: string
  displayName: string
  roleSummary: string
  preset: CabinetPresetId
  clearance: ClearanceLevel
  badge: string
  color: string
  canDispatch: boolean
  canConsultText: string
  whenToConsult: string
  fsMode: 'read-write' | 'read-only'
  reasoningEffort: SeatReasoningEffort
  authorizedDirs: AuthorizedDir[]
}

export const panelDrafts: {
  tab: CabinetTabId
  fileKey: string
  files: Map<string, { draft: string; base: string; baseSha?: string | undefined }>
  seatDraft?: SeatDraft | undefined
} = { tab: 'seats', fileKey: '', files: new Map() }

/** Single constructor for an edit draft: carries the full baseline SeatSpec and all hidden fields. */
export const seatDraftFromSeat = (seat: SeatSpec, revision: number): SeatDraft => ({
  mode: 'edit',
  baseRevision: revision,
  baseSeatJson: JSON.stringify(seat),
  id: seat.id,
  displayName: seat.displayName,
  roleSummary: seat.roleSummary,
  preset: seat.preset,
  clearance: seat.clearance,
  badge: seat.badge,
  color: seat.color,
  canDispatch: seat.canDispatch,
  canConsultText: seat.canConsult.join(', '),
  whenToConsult: seat.routing?.whenToConsult ?? '',
  fsMode: seat.capabilities?.tools?.fsMode ?? 'read-write',
  reasoningEffort: seat.capabilities?.modelProfile?.reasoningEffort ?? 'inherit',
  authorizedDirs: [...seat.authorizedDirs],
})

const CAB_DIR_ERR = '不能将幕僚数据目录或保留子目录设为工作台，请改选独立干净目录。'
const DESK_ERR_ZH: Readonly<Record<string, string>> = {
  plugin_package: '不能将包含插件源码的目录设为工作台，请改选独立干净目录。',
  sessions: '禁止将 DSH 会话目录设为工作台，请改选独立干净目录。',
  cabinet_home: CAB_DIR_ERR,
  reserved_subdir: CAB_DIR_ERR,
}

export function deskErrText(
  r: { error?: string | undefined; errorCode?: string | undefined; forbiddenReason?: string | undefined },
  lang: 'zh' | 'en',
): string {
  if (lang === 'en') return r.error ?? 'Invalid desk path.'
  if (r.errorCode === 'empty_or_relative') return '请输入有效的绝对路径（支持 ~/ 开头）。'
  if (r.errorCode === 'forbidden_root') {
    return DESK_ERR_ZH[r.forbiddenReason ?? ''] ?? '禁止将系统凭据目录（如 ~/.ssh）设为工作台，请改选独立干净目录。'
  }
  return r.errorCode === 'root_home' ? '不能直接把家目录或 DSH 根目录设为工作台，请选择子目录。' : (r.error ?? '工作台路径无效。')
}

export const deskWarnText = (
  r: { warnings?: readonly string[] | undefined; warningCodes?: readonly string[] | undefined },
  lang: 'zh' | 'en',
): readonly string[] =>
  (lang === 'en' || !r.warningCodes?.length)
    ? (r.warnings ?? [])
    : r.warningCodes.map(c =>
      c === 'agents_md'
        ? '所选目录含 AGENTS.md，工程指令可能影响幕僚行为'
        : '所选目录含 .git 仓库，建议改用独立干净子目录')

export const inp = (
  value: string,
  onChange: (v: string) => void,
  extra?: {
    className?: string
    placeholder?: string
    style?: CSSProperties
    disabled?: boolean
    'data-testid'?: string
    id?: string
    'aria-label'?: string
    'aria-describedby'?: string
    'aria-invalid'?: boolean
    key?: string
  },
): ReactElement => {
  const { className, key, ...rest } = extra ?? {}
  return <input key={key} className={className ?? sharedStyles.cabIn} value={value} onChange={onVal(onChange)} {...rest} />
}

export const sel = <T extends string>(
  value: T,
  onChange: (v: T) => void,
  opts: ReadonlyArray<readonly [T, string]>,
  extra?: { disabled?: boolean; title?: string | undefined; 'data-testid'?: string; 'aria-label'?: string },
): ReactElement => (
  <select className={sharedStyles.cabIn} value={value} onChange={onVal((v) => { onChange(v as T) })} {...extra}>
    {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
)
