/**
 * Cabinet Room panel (`main[key='cabinet']`, opened from the sidebar footer utilities;
 * DSH 960px page, native Menu, StateDot/TextShimmer, Modal confirm).
 */
import { seatInk } from '../contract/cards'
import type { AuthorizedDir, CabinetPresetId, ClearanceLevel, KnowledgeClassification, SeatReasoningEffort, SeatSpec } from '../../core/types.ts'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { CabinetApiError, findPrimarySeat, isSeatRunning, useCabinetState, type CabinetClientStore } from '../contract/api'
import { autoSlug, clearanceLabel, registerNavPanel, seatBadge, tierLabel } from '../contract/cards'
import type { ClientContext, DirectoryListingView } from '../contract/contracts'
import { fmtErr, tr, useT, pluralEn } from '../contract/i18n'
import { localizeAuditDetail, localizeSeatDisplayName, localizeToolName } from '../contract/i18n-labels'
import { useLatest } from '../contract/hooks'
import { CABINET_PANEL_ID } from '../contract/ids'
import {
  NIcon, NMenu, NModal, NStateDot, NTag, NTextShimmer, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cls, keyed, nTag, onVal, pageShell, smBtn as btn, tid, useBusyLock,
} from '../contract/primitives'
import primStyles from '../contract/primitives.module.css'
import {
  buildRoleEngagements,
  useNativeBoardContext,
  type UseSessionStatusHook,
  type UseSessionsHook,
  type UseWorkspacesHook,
} from '../contract/role-projection'
import { mountedSid, readOptionalService } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './panels.module.css'

export { CABINET_PANEL_ID }

const CAB_DIR_ERR = '不能将幕僚数据目录或保留子目录设为工作台，请改选独立干净目录。'
const DESK_ERR_ZH: Readonly<Record<string, string>> = {
  plugin_package: '不能将包含插件源码的目录设为工作台，请改选独立干净目录。',
  sessions: '禁止将 DSH 会话目录设为工作台，请改选独立干净目录。',
  cabinet_home: CAB_DIR_ERR,
  reserved_subdir: CAB_DIR_ERR,
}

function deskErrText(r: { error?: string; errorCode?: string; forbiddenReason?: string }, lang: 'zh' | 'en'): string {
  if (lang === 'en') return r.error ?? 'Invalid desk path.'
  if (r.errorCode === 'empty_or_relative') return '请输入有效的绝对路径（支持 ~/ 开头）。'
  if (r.errorCode === 'forbidden_root') return DESK_ERR_ZH[r.forbiddenReason ?? ''] ?? '禁止将系统凭据目录（如 ~/.ssh）设为工作台，请改选独立干净目录。'
  return r.errorCode === 'root_home' ? '不能直接把家目录或 DSH 根目录设为工作台，请选择子目录。' : (r.error ?? '工作台路径无效。')
}

const deskWarnText = (r: { warnings?: readonly string[]; warningCodes?: readonly string[] }, lang: 'zh' | 'en'): readonly string[] =>
  (lang === 'en' || !r.warningCodes?.length)
    ? (r.warnings ?? [])
    : r.warningCodes.map(c => c === 'agents_md' ? '所选目录含 AGENTS.md，工程指令可能影响幕僚行为' : '所选目录含 .git 仓库，建议改用独立干净子目录')

const panelDrafts: {
  tab: 'seats' | 'brain' | 'audit'
  fileKey: string
  files: Map<string, { draft: string; base: string; baseSha?: string | undefined }>
  seatDraft?: SeatDraft | undefined
} = { tab: 'seats', fileKey: '', files: new Map() }

export function resetCabinetPanelDrafts(): void {
  panelDrafts.tab = 'seats'
  panelDrafts.fileKey = ''
  panelDrafts.files.clear()
  panelDrafts.seatDraft = undefined
}

const fmtSeatErr = (e: unknown, lang: 'zh' | 'en'): string => {
  if (e instanceof CabinetApiError && e.errorCode === 'revision_conflict') {
    return tr(
      '席位配置已被其他标签页或操作更新，请刷新核对后再保存。',
      'Seat settings changed in another tab or operation; refresh and review before saving.',
      lang,
    )
  }
  const m = fmtErr(e, lang)
  if (/invalid authorizeddirs/iu.test(m)) {
    return tr('授权目录路径不合法或指向受禁目录，请使用有效的绝对路径（支持 ~/）。', 'Invalid or forbidden authorized directory; use a valid absolute path.', lang)
  }
  const badConsult = /canConsult references unknown or self seat "([^"]+)"/iu.exec(m)?.[1]
  if (badConsult != null) {
    return tr(`可咨询席位「${badConsult}」不存在或指向自身；请改用有效席位的编号。`, `Can-consult seat "${badConsult}" is unknown or refers to this seat; use a valid seat id.`, lang)
  }
  return !m.includes('invalid cabinet.yaml') ? m
    : m.includes('.color') ? tr('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).', lang)
      : m.includes('.roleSummary') ? tr('请填写席位职责简介。', 'Role summary is required.', lang)
        : tr('席位配置校验未通过，请检查输入项后重试。', 'Invalid seat settings; please verify inputs.', lang)
}

const EFFORT_LABELS: Readonly<Record<SeatReasoningEffort, readonly [zh: string, en: string]>> = {
  inherit: ['跟随全局', 'Inherit'], off: ['关闭', 'Off'], low: ['低', 'Low'], medium: ['中', 'Medium'], high: ['高', 'High'], max: ['最高', 'Max'],
}
const effortLabel = (e: SeatReasoningEffort, lang: 'zh' | 'en'): string => tr(EFFORT_LABELS[e][0], EFFORT_LABELS[e][1], lang)

const DIR_CLASS_LABELS: Readonly<Record<KnowledgeClassification, readonly [zh: string, en: string]>> = {
  confidential: ['机密', 'Confidential'], internal: ['内部', 'Internal'], public: ['公开', 'Public'],
}
const dirClassLabel = (c: KnowledgeClassification | undefined, lang: 'zh' | 'en'): string => {
  const p = DIR_CLASS_LABELS[c ?? 'confidential']
  return tr(p[0], p[1], lang)
}

interface SeatDraft {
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

type Notice = { text: string; tone: 'ok' | 'warn' | 'err'; field?: 'display' | 'id' | 'color' | 'dir' | 'role' }
const BLANK_DRAFT = (): SeatDraft => ({
  mode: 'create', id: '', displayName: '', roleSummary: '', preset: 'cabinet-general', clearance: 'internal',
  badge: '', color: '#0f766e', canDispatch: false, canConsultText: '', whenToConsult: '', fsMode: 'read-write', reasoningEffort: 'inherit', authorizedDirs: [],
})

/** Single constructor for an edit draft: carries the full baseline SeatSpec and all hidden fields. */
const seatDraftFromSeat = (seat: SeatSpec, revision: number): SeatDraft => ({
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

const field = (label: string, child: ReactElement, style?: CSSProperties): ReactElement => (
  <label className={styles.cabLbl} style={style}>
    {label}
    {child}
  </label>
)

const auditTone = (o: string, kind = ''): 'danger' | 'warning' | 'success' | 'neutral' => {
  if (kind === 'hard-deny' || /deny|denied|reject|fail|error/iu.test(o)) return 'danger'
  if (/ask|pending|frozen|unwound|untrusted|confidential/iu.test(o)) return 'warning'
  if (/allow|ok|approved|done/iu.test(o)) return 'success'
  return 'neutral'
}

const fmtTime = (iso: string, lang: 'zh' | 'en' = 'zh'): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}
const auditKindLabel = (kind: string, lang: 'zh' | 'en'): string => {
  const map: Readonly<Record<string, readonly [string, string]>> = {
    fs: ['文件', 'File'], schedule: ['日程', 'Schedule'], dispatch: ['派单', 'Dispatch'],
    tool: ['工具', 'Tool'], ask: ['问询', 'Ask'], memory: ['记忆', 'Memory'], ifc: ['安全隔离', 'IFC'],
    'hard-deny': ['强制拦截', 'Hard deny'], 'ifc-transfer': ['跨席转移', 'IFC transfer'],
    'tool-policy-ask': ['工具策略问询', 'Tool policy ask'],
    'write-auto-approved': ['写入自动放行', 'Write auto-approved'], 'write-budget-ask': ['写入预算问询', 'Write budget ask'],
    'write-budget-overflow-allowed': ['写入超预算放行', 'Write over budget allowed'], 'memory-conflict': ['记忆冲突', 'Memory conflict'],
    'approval-decided': ['审批裁决', 'Approval decided'], taint: ['污染标记', 'Taint'],
    'untrusted-marked': ['外源标记', 'Untrusted marked'], 'confidential-marked': ['机密标记', 'Confidential marked'],
    'cabinet-consult': ['幕僚咨询', 'Cabinet consult'], deny: ['拒绝', 'Denied'], allow: ['允许', 'Allowed'],
  }
  const pair = map[kind]
  return pair ? tr(pair[0], pair[1], lang) : kind
}
const auditOutcomeLabel = (outcome: string, lang: 'zh' | 'en'): string => {
  const map: Readonly<Record<string, readonly [string, string]>> = {
    allow: ['允许', 'Allowed'], allowed: ['允许', 'Allowed'], allowed_once: ['单次允许', 'Allowed once'],
    deny: ['拒绝', 'Denied'], denied: ['拒绝', 'Denied'], pending: ['待确认', 'Pending'],
    frozen: ['已冻结', 'Frozen'], unwound: ['已回滚', 'Unwound'], ask: ['待问询', 'Awaiting answer'],
    asked: ['待问询', 'Awaiting answer'], 'allowed-once': ['单次允许', 'Allowed once'],
    ok: ['通过', 'OK'], error: ['失败', 'Failed'],
    'allowed-clean-query': ['干净查询允许', 'Clean query allowed'], 'untrusted-marked': ['未可信标记', 'Untrusted marked'],
    'confidential-marked': ['机密标记', 'Confidential marked'], 'approval-decided': ['审批已裁决', 'Approval decided'],
    'write-auto-approved': ['自动放行', 'Auto-approved'], 'write-budget-ask': ['预算问询', 'Budget ask'],
    'write-budget-overflow-allowed': ['超预算放行', 'Over-budget allowed'], 'memory-conflict': ['记忆冲突', 'Memory conflict'],
    'cabinet-consult': ['幕僚咨询', 'Cabinet consult'], taint: ['污染标记', 'Taint'],
  }
  const pair = map[outcome]
  return pair ? tr(pair[0], pair[1], lang) : outcome
}

const RELOCATE_STEPS = (lang: 'zh' | 'en'): readonly string[] =>
  tr('1.校验目录,2.迁移文件并补齐骨架,3.新建会话,4.迁入日程,5.切换清单,6.归档旧台', '1.Validated,2.Migrated files & scaffolded,3.New sessions,4.Migrated schedules,5.Switched manifest,6.Archived old', lang).split(',')

const clampDirClass = (preset: CabinetPresetId, clsVal: KnowledgeClassification): KnowledgeClassification =>
  (preset === 'cabinet-external' && clsVal === 'confidential' ? 'internal' : clsVal)

const clampDirsForPreset = (dirs: readonly AuthorizedDir[], preset: CabinetPresetId): AuthorizedDir[] =>
  preset === 'cabinet-external'
    ? dirs.map(d => (d.classification == null || d.classification === 'confidential' ? { ...d, classification: 'internal' as const } : d))
    : [...dirs]

function buildSeatToolsCapabilities(
  existingTools: NonNullable<SeatSpec['capabilities']>['tools'] | undefined,
  existingPreset: CabinetPresetId | undefined,
  nextPreset: CabinetPresetId,
  fsMode: 'read-only' | 'read-write',
): Record<string, unknown> {
  const tools: Record<string, unknown> = { ...(existingTools ?? {}) }
  if (existingPreset !== undefined && nextPreset !== existingPreset) {
    if (nextPreset === 'cabinet-external') delete tools.calc
    if (nextPreset !== 'cabinet-general') delete tools.sessionRecall
    // BUG-659: which `disableNativeTools` entries a target tier can inherit is owned by the server
    // (`restrictableNativeToolsForPreset`); a second hand-written copy here drifted and 400'd every
    // tier switch that mentioned `session_recall`. The server converges the list on a preset change,
    // so the client forwards what the principal declared and never guesses.
  }
  tools.fsMode = fsMode
  return tools
}

const inp = (
  value: string,
  onChange: (v: string) => void,
  extra?: {
    className?: string
    placeholder?: string
    style?: CSSProperties
    disabled?: boolean
    'data-testid'?: string
    'aria-label'?: string
    'aria-describedby'?: string
    'aria-invalid'?: boolean
    key?: string
  },
): ReactElement => {
  const { className, key, ...rest } = extra ?? {}
  return <input key={key} className={className ?? sharedStyles.cabIn} value={value} onChange={onVal(onChange)} {...rest} />
}

const sel = <T extends string>(
  value: T,
  onChange: (v: T) => void,
  opts: ReadonlyArray<readonly [T, string]>,
  extra?: { disabled?: boolean; title?: string | undefined; 'data-testid'?: string; 'aria-label'?: string },
): ReactElement => (
  <select className={sharedStyles.cabIn} value={value} onChange={onVal((v) => { onChange(v as T) })} {...extra}>
    {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
)

export interface CabinetPanelProps {
  readonly useSessions?: UseSessionsHook | undefined
  readonly useSessionStatus?: UseSessionStatusHook | undefined
  readonly useWorkspaces?: UseWorkspacesHook | undefined
}

export function createCabinetPanel(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: CabinetPanelProps) => ReactElement {
  return function CabinetMainPanel(props: CabinetPanelProps) {
    const { sessionsById, statusMap, archivedSet } = useNativeBoardContext(props)
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [tab, setTabState] = useState<'seats' | 'brain' | 'audit'>(() => (panelDrafts.files.size > 0 ? panelDrafts.tab : 'seats'))
    const [notice, setNotice] = useState<Notice>()
    const [deskInput, setDeskInput] = useState(state.deskDir)
    const [browse, setBrowse] = useState<{ target: 'desk' | 'seat-dir'; listing: DirectoryListingView }>()
    const [picking, setPicking] = useState(false)
    const [draft, setDraftState] = useState<SeatDraft | undefined>(() => panelDrafts.seatDraft)
    const [advOpen, setAdvOpen] = useState(false)
    const [newDirPath, setNewDirPath] = useState('')
    const [saving, lockSave] = useBusyLock()
    const [newDirMode, setNewDirMode] = useState<'read' | 'read-write'>('read')
    const [newDirClass, setNewDirClass] = useState<KnowledgeClassification>('confidential')
    const [openingSeatId, setOpeningSeatId] = useState<string>()
    const [openMenuSeatId, setOpenMenuSeatId] = useState<string>()
    const [confirmDlg, setConfirmDlg] = useState<{ title: string; desc: string; onConfirm: () => void } | undefined>()
    const [relocateConfirm, setRelocateConfirm] = useState(false)
    const [fileKey, setFileKeyState] = useState(() => panelDrafts.fileKey)
    const [fileText, setFileText] = useState('')
    const [savedText, setSavedText] = useState('')
    const [savedSha, setSavedSha] = useState<string>()
    const [fileLoad, setFileLoad] = useState<{ state: 'loading' | 'ready' | 'error'; key?: string }>({ state: 'loading' })
    const [fileConflict, setFileConflict] = useState(false)
    const [fileReloadTick, setFileReloadTick] = useState(0)

    const setDraft = useCallback((next: SeatDraft | undefined): void => {
      panelDrafts.seatDraft = next
      setDraftState(next)
    }, [])
    const setD = <K extends keyof SeatDraft>(k: K) => (v: SeatDraft[K]): void => {
      if (panelDrafts.seatDraft != null) setDraft({ ...panelDrafts.seatDraft, [k]: v })
    }
    const td = (c: ReactNode, tdCls?: string): ReactElement => <td {...(tdCls ? { className: tdCls } : {})} {...(typeof c === 'string' ? { title: c } : {})}>{c}</td>
    const fIn = (label: string, key: 'canConsultText' | 'whenToConsult', placeholder: string, minWidth = '200px'): ReactElement =>
      field(label, inp(draft?.[key] ?? '', setD(key), { className: cls(sharedStyles.cabIn, styles.inFull), placeholder }), { flex: '1', minWidth })
    const setTab = (k: 'seats' | 'brain' | 'audit'): void => { panelDrafts.tab = k; setTabState(k) }
    const setFileKey = (k: string): void => { panelDrafts.fileKey = k; setFileKeyState(k); setFileConflict(false) }
    const diskShaRef = useRef<string | undefined>(undefined)
    const onEditFile = (v: string): void => {
      setFileText(v)
      if (v !== savedText) {
        const existing = panelDrafts.files.get(fileKeyRef.current)
        panelDrafts.files.set(fileKeyRef.current, {
          draft: v,
          base: existing?.base ?? savedText,
          baseSha: existing?.baseSha ?? savedSha,
        })
      } else {
        panelDrafts.files.delete(fileKeyRef.current)
        setFileConflict(false)
        setSavedSha(diskShaRef.current)
      }
    }

    const fileKeys = state.manifest.seats.map(s => `advisors/${s.id}/SOUL.md`)
    const activeFileKey = fileKeys.includes(fileKey) ? fileKey : (fileKeys[0] ?? '')
    const fileReady = activeFileKey !== '' && fileLoad.state === 'ready' && fileLoad.key === activeFileKey
    const fileDirty = fileReady && fileText !== savedText
    const fileKeyRef = useRef(activeFileKey)
    const fileTextRef = useRef(fileText)
    const fileDirtyRef = useRef(fileDirty)
    const openingRef = useRef<string | undefined>(undefined)
    const aliveRef = useRef(true)
    const relocStopRef = useRef<(() => void) | undefined>(undefined)
    const relocTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    fileKeyRef.current = activeFileKey
    fileTextRef.current = fileText
    fileDirtyRef.current = fileDirty

    useEffect(() => () => {
      aliveRef.current = false
      relocStopRef.current?.()
      if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
    }, [])
    useEffect(() => { void store.refresh() }, [])
    useEffect(() => { if (state.deskDir) setDeskInput(state.deskDir) }, [state.deskDir])

    // BUG-1033 / BUG-1106: rebind an open draft only when the edited seat itself is unchanged.
    // A same-seat remote edit must keep the stale expectedRevision and block save until reload.
    const reconcileSeatDraftRevision = useCallback((nextRevision: number): boolean => {
      const cur = panelDrafts.seatDraft
      if (cur?.mode !== 'edit' || cur.baseRevision === nextRevision) return false
      const latestSeat = store.getSnapshot().manifest.seats.find(s => s.id === cur.id)
      if (latestSeat === undefined || cur.baseSeatJson === undefined || JSON.stringify(latestSeat) !== cur.baseSeatJson) {
        if (cur.staleBase !== true) {
          setDraft({ ...cur, staleBase: true })
          setNotice({
            text: t(
              `席位配置已被其他标签页更新；草稿基线已过期（rev ${String(cur.baseRevision ?? '?')} → ${String(nextRevision)}）。请载入最新配置后再保存。`,
              `Seat settings were changed in another tab; the draft baseline is stale (rev ${String(cur.baseRevision ?? '?')} → ${String(nextRevision)}). Load the latest settings before saving.`,
            ),
            tone: 'warn',
          })
        }
        return true
      }
      const from = cur.baseRevision
      setDraft({ ...cur, baseRevision: nextRevision, baseSeatJson: JSON.stringify(latestSeat), staleBase: false })
      setNotice({
        text: t(
          `席位配置已被其他标签页或操作更新，已载入最新基线（rev ${String(from ?? '?')} → ${String(nextRevision)}）；请核对草稿后再次保存。`,
          `Seat settings changed in another tab or operation; baseline updated (rev ${String(from ?? '?')} → ${String(nextRevision)}). Review your draft and save again.`,
        ),
        tone: 'warn',
      })
      return true
    }, [setDraft, t])
    const manifestRevisionRef = useRef(state.manifest.revision)
    useEffect(() => {
      const prev = manifestRevisionRef.current
      manifestRevisionRef.current = state.manifest.revision
      if (prev !== state.manifest.revision) reconcileSeatDraftRevision(state.manifest.revision)
    }, [state.manifest.revision, reconcileSeatDraftRevision])

    const applyFile = (key: string, r: { content: string; sha256?: string }, overwriteText: boolean): void => {
      panelDrafts.files.delete(key)
      diskShaRef.current = r.sha256
      setSavedText(r.content)
      setSavedSha(r.sha256)
      setFileLoad({ state: 'ready', key })
      if (overwriteText) setFileText(r.content)
    }

    const clearErr = (): void => { setNotice(undefined); store.setError(undefined) }
    const setErr = (e: unknown): void => { setNotice({ text: fmtErr(e, lang), tone: 'err' }) }
    const setOk = (m: string): void => { setNotice({ text: m, tone: 'ok' }) }
    const warnErr = (e: unknown): void => { const m = fmtErr(e, lang); setNotice({ text: m, tone: 'err' }) }
    const reloadLatestFile = (): void => {
      if (activeFileKey === '') return
      setNotice(undefined)
      setFileConflict(false)
      void store.readFile(activeFileKey).then((r) => {
        if (!aliveRef.current) return
        applyFile(activeFileKey, r, true)
        setOk(t('已载入磁盘最新内容。', 'Loaded the latest on-disk version.'))
      }, setErr)
    }

    const latestText = useLatest({ t, setErr })
    useEffect(() => {
      if (tab !== 'brain' || activeFileKey === '') return undefined
      let off = false
      setFileLoad({ state: 'loading' })
      if (!panelDrafts.files.has(activeFileKey)) { setFileText(''); setSavedText('') }
      void store.readFile(activeFileKey).then((r) => {
        if (off || !aliveRef.current) return
        const cached = panelDrafts.files.get(activeFileKey)
        diskShaRef.current = r.sha256
        if (cached == null) applyFile(activeFileKey, r, true)
        else {
          const diskChanged = cached.base !== r.content
          setSavedText(r.content)
          // Preserve the draft baseline SHA so saving against a modified disk file triggers 409 instead of overwriting.
          setSavedSha(diskChanged ? cached.baseSha : (cached.baseSha ?? r.sha256))
          setFileLoad({ state: 'ready', key: activeFileKey })
          setFileText(cached.draft)
          if (diskChanged) {
            setFileConflict(true)
            setNotice({ text: latestText.current.t('磁盘文件在离开期间已被更新，已保留你未保存的草稿；请先载入最新内容核对后再保存，或放弃修改。', 'Disk file changed while away; kept your unsaved draft. Reload the latest version before saving or discard your draft.'), tone: 'warn' })
          }
        }
      }, (e: unknown) => { if (!off && aliveRef.current) { setFileLoad({ state: 'error' }); latestText.current.setErr(e) } })
      return () => { off = true }
    }, [tab, activeFileKey, latestText, fileReloadTick])

    const runAction = (work: Promise<unknown>, okMsg: string): void => {
      clearErr()
      void work.then(() => { setOk(okMsg) }, warnErr)
    }
    const browseErr = (e: unknown): void => {
      setNotice({
        text: (e instanceof Error && (e.name === 'DirectoryBrowseError' || e.message.includes('browse capability')))
          ? t('未选择目录（当前环境不支持网页目录浏览，请在系统弹窗选择或直接填写路径）。', 'No directory chosen (in-browser listing unavailable here; enter path directly).')
          : fmtErr(e, lang),
        tone: 'warn',
      })
    }
    const browseDir = (target: 'desk' | 'seat-dir', initial?: string): void => {
      ctx.uiWorkspace?.listDirectory?.(initial || (target === 'desk' ? deskInput : newDirPath) || undefined)
        .then((listing) => { setBrowse({ target, listing }) }, browseErr)
    }
    const pickDir = (target: 'desk' | 'seat-dir', onPicked: (p: string) => void): void => {
      if (picking) return
      const uiw = ctx.uiWorkspace
      if (uiw?.pickDirectory !== undefined) {
        setPicking(true)
        void uiw.pickDirectory().then((p) => { if (p) { setBrowse(undefined); onPicked(p) } }, () => { browseDir(target) })
          .finally(() => { setPicking(false) })
      } else browseDir(target)
    }
    const renderDirBrowser = (target: 'desk' | 'seat-dir', onSelect: (p: string) => void, testId: string): ReactElement | null =>
      browse?.target !== target ? null : row([
        <span key="p" className={cls(sharedStyles.readerMono, sharedStyles.f11)}>{browse.listing.path}</span>,
        ...(browse.listing.crumbs ?? []).slice(-3).map(c => btn('ghost', c.name || '/', () => { browseDir(target, c.path) }, { key: c.path })),
        ...browse.listing.entries.map(e => btn('outline', e.name, () => { onSelect(e.path); browseDir(target, e.path) }, { key: e.path })),
        target === 'seat-dir' ? btn('primary', t('选定当前目录', 'Use this folder'), () => { onSelect(browse.listing.path); setBrowse(undefined) }, tid('dsha-seat-dir-apply', { key: 'apply' })) : null,
        btn('ghost', t('收起', 'Hide'), () => { setBrowse(undefined) }, { key: 'hide' }),
      ], tid(testId))

    const requestRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      const next = deskInput.trim().replace(/\/+$/u, '')
      const current = state.deskDir.trim().replace(/\/+$/u, '')
      if (next === current) {
        setNotice({ text: t('工作台已经是该目录，无需搬家。', 'The desk already lives in that directory.'), tone: 'warn' })
        return
      }
      setRelocateConfirm(true)
    }
    const startRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      clearErr()
      const layout = ctx.layout
      relocStopRef.current?.()
      if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
      const keepPanel = (): void => {
        if (!aliveRef.current) return
        try { if (layout?.panelInfo.getSnapshot().activePanelId === null) layout.selectPanel(CABINET_PANEL_ID) }
        catch (e) { setNotice({ text: fmtErr(e, lang), tone: 'warn' }) }
      }
      const stopGuard = layout?.panelInfo.subscribe(keepPanel)
      relocStopRef.current = stopGuard
      void store.deskOp({ action: 'relocate', deskDir: deskInput }).then((r) => {
        if (!aliveRef.current) {
          stopGuard?.()
          if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
          return
        }
        if (!r.ok) {
          stopGuard?.()
          if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
          setNotice({ text: deskErrText(r, lang), tone: 'err' })
          return
        }
        if (r.noop === true) {
          stopGuard?.()
          if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
          setNotice({ text: t('工作台已经是该目录，无需搬家。', 'The desk already lives in that directory.'), tone: 'warn' })
          return
        }
        keepPanel()
        if (stopGuard != null) {
          relocStopRef.current = stopGuard
          relocTimerRef.current = setTimeout(() => {
            stopGuard()
            if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
            relocTimerRef.current = undefined
          }, 600)
        } else {
          relocStopRef.current = undefined
        }
      }, (e: unknown) => {
        if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
        stopGuard?.()
        if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
        if (aliveRef.current) setErr(e)
      })
    }

    const openDraft = (next: SeatDraft | undefined): void => {
      setDraft(next)
      setAdvOpen(false)
      setNewDirPath('')
      setNewDirMode('read')
      setNewDirClass(next?.preset === 'cabinet-external' ? 'internal' : 'confidential')
      setBrowse(undefined)
      if (next == null) return
      requestAnimationFrame(() => {
        const form = document.querySelector('[data-testid="dsha-seat-form"]')
        if (!(form instanceof HTMLElement)) return
        form.scrollIntoView({ block: 'start' })
        const first = form.querySelector('[data-testid="dsha-seat-display-name"]')
        if (first instanceof HTMLElement) first.focus({ preventScroll: true })
      })
    }

    const openDirect = (seat: SeatSpec): void => {
      if (openingRef.current === seat.id) return
      openingRef.current = seat.id
      setOpeningSeatId(seat.id)
      clearErr()
      void store.openSeatDirect(seat.id).then(sid => ctx.uiWorkspace?.openSession(sid), setErr)
        .finally(() => {
          if (openingRef.current === seat.id) openingRef.current = undefined
          setOpeningSeatId(prev => prev === seat.id ? undefined : prev)
        })
    }

    const submitDraft = (): void => {
      if (draft == null || saving || draft.staleBase === true) return
      const dname = draft.displayName.trim()
      const rawSid = draft.id.trim()
      const sid = draft.mode !== 'edit' && rawSid === '' && dname !== '' ? autoSlug('seat', dname, state.manifest.seats.map(s => s.id), 32) : rawSid
      const role = draft.roleSummary.trim()
      const color = draft.color.trim()
      const badge = draft.badge.trim() || Array.from(dname)[0] || '幕'
      const pendingDir = draft.mode !== 'clone' ? newDirPath.trim() : ''
      const badAuthDir = draft.mode !== 'clone' && draft.authorizedDirs.some(d => !/^(?:\/|~\/)/u.test(d.path.trim()))
      const advErr = (draft.mode !== 'edit' && (!/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) || state.manifest.seats.some(s => s.id === sid)))
        || !/^#[0-9a-fA-F]{3,8}$/u.test(color) || (pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir)) || badAuthDir
      const errMsg = dname === '' ? t('请填写席位显示名称。', 'Display name is required.')
        : draft.mode !== 'edit' && !/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) ? t('席位编号须为小写字母、数字或短横线。', 'Seat ID must use lowercase letters, digits, or hyphens.')
          : draft.mode !== 'edit' && state.manifest.seats.some(s => s.id === sid) ? t(`席位编号「${sid}」已存在，请更换。`, `Seat ID "${sid}" already exists.`)
            : draft.mode === 'edit' && role === '' ? t('请填写席位职责简介。', 'Role summary is required.')
              : !/^#[0-9a-fA-F]{3,8}$/u.test(color) ? t('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).')
                : (pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir)) || badAuthDir ? t('授权目录须为绝对路径或 ~/ 开头。', 'Authorized directory must start with / or ~/.') : undefined
      const errField = dname === '' ? 'display' as const
        : draft.mode !== 'edit' && (!/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) || state.manifest.seats.some(s => s.id === sid)) ? 'id' as const
          : draft.mode === 'edit' && role === '' ? 'role' as const
            : !/^#[0-9a-fA-F]{3,8}$/u.test(color) ? 'color' as const
              : 'dir' as const
      if (errMsg != null) {
        if (advErr) setAdvOpen(true)
        setNotice({ text: errMsg, tone: 'err', field: errField })
        requestAnimationFrame(() => {
          const map = { display: 'dsha-seat-display-name', id: 'dsha-seat-id', color: 'dsha-seat-color', dir: 'dsha-seat-dir-path', role: 'dsha-seat-role-summary' } as const
          const el = document.querySelector(`[data-testid="${map[errField]}"]`)
          if (el instanceof HTMLElement) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }) }
        })
        return
      }
      const effDirClass = clampDirClass(draft.preset, newDirClass)
      const baseDirs = clampDirsForPreset(draft.authorizedDirs, draft.preset)
      const authorizedDirs = pendingDir !== '' && !baseDirs.some(d => d.path === pendingDir && d.mode === newDirMode)
        ? [...baseDirs, { path: pendingDir, mode: newDirMode, ...(effDirClass !== 'confidential' ? { classification: effDirClass } : {}) }]
        : baseDirs
      const canConsult = draft.canConsultText.split(',').map(s => s.trim()).filter(Boolean)
      const existingSeat = draft.mode === 'edit' ? state.manifest.seats.find(s => s.id === draft.id) : undefined
      // The edit form only exposes whenToConsult; preserve every other declared routing field.
      const routing: { whenToConsult?: string; cannotHandle?: string; typicalOutputs?: readonly string[] } = {
        ...(existingSeat?.routing ?? {}),
      }
      if (draft.whenToConsult.trim() !== '') routing.whenToConsult = draft.whenToConsult.trim()
      else delete routing.whenToConsult
      const existingCaps = existingSeat?.capabilities
      // The edit form only renders fsMode, skills and reasoningEffort. Preserve every other
      // declarative capability (calc, sessionRecall, disableNativeTools, modelHint, maxTokens) that
      // remains valid on `draft.preset`, while clamping tier-incompatible fields on preset switch (BUG-649).
      const capabilities = {
        tools: buildSeatToolsCapabilities(existingCaps?.tools, existingSeat?.preset, draft.preset, draft.fsMode),
        ...(existingCaps?.skills != null ? { skills: existingCaps.skills } : {}),
        ...(draft.reasoningEffort !== 'inherit'
          ? { modelProfile: { ...(existingCaps?.modelProfile ?? {}), reasoningEffort: draft.reasoningEffort } }
          : (existingCaps?.modelProfile != null ? { modelProfile: { ...existingCaps.modelProfile, reasoningEffort: undefined } } : {})),
      }
      const payload = draft.mode === 'clone'
        ? { action: 'clone', sourceSeatId: draft.sourceSeatId, id: sid, displayName: dname, roleSummary: role, badge, color }
        : {
          action: draft.mode === 'edit' ? 'update' : 'create',
          [draft.mode === 'edit' ? 'seatId' : 'id']: sid,
          ...(draft.mode === 'edit' && draft.baseRevision !== undefined ? { expectedRevision: draft.baseRevision } : {}),
          displayName: dname,
          roleSummary: role,
          preset: draft.preset,
          clearance: draft.clearance,
          badge,
          color,
          canDispatch: draft.canDispatch,
          canConsult,
          // Host replaces the whole routing block when present: send the preserved baseline
          // fields so clearing whenToConsult cannot wipe cannotHandle / typicalOutputs.
          routing,
          capabilities,
          authorizedDirs,
        }
      lockSave(() => {
        clearErr()
        return store.mutateSeat(payload).then((res) => {
          openDraft(undefined)
          setOk(res.rotated === true
            ? t('席位已保存，已自动开启新篇章并迁移日程以切换能力档位。', 'Seat saved; rotated to a fresh session for the new tier.')
            : t('席位已保存。', 'Seat saved.'))
        }, async (e: unknown) => {
          setNotice({ text: fmtSeatErr(e, lang), tone: 'err' })
          if (e instanceof CabinetApiError && e.errorCode === 'revision_conflict') {
            await store.refresh()
            if (aliveRef.current) reconcileSeatDraftRevision(store.getSnapshot().manifest.revision)
          }
        })
      })
    }

    const enabledSeats = state.manifest.seats.filter(s => !s.disabled && s.currentSessionId != null)
    const primarySeat = findPrimarySeat(state)
    const allBlank = enabledSeats.length > 0 && state.seatBlankById != null && enabledSeats.every(s => state.seatBlankById?.[s.id] === true)
    const isRelocating = state.relocate?.state === 'relocating'
    const relocateDone = state.relocate?.state === 'done' || state.relocatedAt != null
    const relocWarns = state.relocate?.state === 'done' ? deskWarnText(state.relocate, lang) : []
    const relocateNotice: Notice | undefined = isRelocating
      ? { text: t('正在并行整理记忆并原子切换工作台，请稍候…', 'Consolidating memory and relocating desk atomically…'), tone: 'warn' }
      : (tab === 'seats' && state.relocate?.state === 'done' ? (() => {
        const reloc = state.relocate
        const moved = reloc.migratedFiles
        const skipped = reloc.skippedConflicts
        const detail = moved != null
          ? t(`已迁入 ${moved} 个文件${skipped ? `，${skipped} 项冲突保留原样` : ''}；旧工作台原样保留。`,
            `Moved ${pluralEn(moved, 'file', 'files')}${skipped ? `, kept ${pluralEn(skipped, 'conflict', 'conflicts')} as-is` : ''}; the old desk is kept intact.`)
          : t('工作台已搬家，旧工作台原样保留。', 'Desk relocated; the old desk is kept intact.')
        return { text: `${t('工作台已 6 步无损搬家', 'Desk relocated safely')} · ${relocWarns.length > 0 ? `${relocWarns.join(' · ')} · ` : ''}${detail}`, tone: relocWarns.length > 0 ? 'warn' : 'ok' }
      })() : undefined)
    const banner: Notice | undefined = isRelocating
      ? relocateNotice
      : ((state.error ? { text: fmtErr(state.error, lang), tone: 'err' } : undefined) ?? notice ?? relocateNotice)
    const dismissNotice = (): void => { clearErr(); if (!isRelocating) store.clearRelocateFeedback() }

    const guardDirty = (zh: string, en: string, proceed: () => void): void => {
      if (!fileDirty) { proceed(); return }
      setConfirmDlg({
        title: t('放弃未保存的修改？', 'Discard unsaved edits?'),
        desc: t(zh, en),
        onConfirm: () => { panelDrafts.files.delete(fileKeyRef.current); setConfirmDlg(undefined); proceed() },
      })
    }

    const switchTab = (k: 'seats' | 'brain' | 'audit'): void => {
      if (k === tab) return
      const go = (): void => {
        setTab(k); clearErr(); if (!isRelocating) store.clearRelocateFeedback(); if (k !== 'seats') void store.refresh()
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const root = document.querySelector('[data-testid="dsha-cabinet-panel"]')
          const heading = root?.querySelector('h1')
          if (heading instanceof HTMLElement) {
            heading.tabIndex = -1
            heading.focus({ preventScroll: true })
            heading.scrollIntoView({ block: 'start' })
          }
        }))
      }
      if (tab === 'brain') guardDirty('当前档案有未保存的修改，切换页签将放弃改动，是否继续？', 'Discard unsaved file edits and switch tab?', go)
      else go()
    }
    const subTabBtns = ([['brain', t('角色设定', 'Advisor Personas')], ['audit', t('安全记录', 'Security Log')]] as const)
      .map(([k, label]) => btn(tab === k ? 'primary' : 'outline', label, () => { switchTab(k) }, tid(`dsha-cab-tab-${k}`, { key: k })))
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
      const isPri = primarySeat?.id === seat.id
      const isOpening = openingSeatId === seat.id
      const isRun = isSeatRunning(state, seat.id) || directRunning
      const activeEngs = isPri
        ? []
        : buildRoleEngagements(state, seat.id, statusMap, sessionsById, archivedSet).filter(e => e.status !== 'archived')
      const hasWaitEng = activeEngs.some(e => e.status === 'waiting')
      const hasRunEng = activeEngs.some(e => e.status === 'running')
      const statusNode = seat.disabled ? nTag('quiet', t('已停用', 'Off'))
        : (directWaiting || hasWaitEng)
          ? nTag('warning', row([<NStateDot key="d" state="warning" size={7} />, t('待你确认', 'Needs review')], { className: styles.g4 }))
          : (isRun || hasRunEng)
            ? nTag('info', row([
              <NStateDot key="d" state="ongoing" size={11} />,
              <NTextShimmer key="s" active={true}>{t('执行中', 'Running')}</NTextShimmer>,
            ], { className: styles.g4 }))
            : activeEngs.length > 0 ? nTag('success', row([
              <NStateDot key="d" state="done" size={7} />,
              t(`在办 ${activeEngs.length} 件事`, pluralEn(activeEngs.length, 'active matter', 'active matters')),
            ], { className: styles.g4 }))
              : nTag(
                (isPri || !isBlank) ? 'success' : 'neutral',
                row([
                  <NStateDot key="d" state={isPri || !isBlank ? 'done' : 'idle'} size={7} />,
                  isPri ? t('主入口', 'Primary') : isBlank ? t('按需唤醒', 'Standby') : t('就绪', 'Ready'),
                ], { className: styles.g4 }),
              )
      const menuItems = [
        ...(!seat.disabled && seat.currentSessionId ? [{ id: 'rotate', label: isRot ? t('轮转中…', 'Rotating…') : t('开启新篇章', 'New chapter'), disabled: isRot }] : []),
        { id: 'edit', label: t('编辑席位', 'Edit seat') },
        { id: 'clone', label: t('安全克隆', 'Clone seat') },
        ...(!isPri || seat.disabled ? [{ id: 'toggle', label: seat.disabled ? t('启用席位', 'Enable') : t('停用席位', 'Disable'), danger: !seat.disabled }] : []),
      ]
      const onMenuSelect = (id: string): void => {
        setOpenMenuSeatId(undefined)
        if (id === 'rotate') {
          setConfirmDlg({
            title: t('为席开启新篇章？', 'Start a new chapter for this seat?'),
            desc: t('将归档当前会话并迁移日程到新会话；旧篇章可在原生已归档列表中找回。', 'The current session will be archived and schedules moved to a new one; the old chapter stays recoverable in the native archived list.'),
            onConfirm: () => { setConfirmDlg(undefined); runAction(store.mutateSeat({ action: 'rotate', seatId: seat.id }), t('已开启新篇章。', 'Rotated.')) },
          })
        }
        else if (id === 'edit') openDraft(seatDraftFromSeat(seat, state.manifest.revision))
        else if (id === 'clone') openDraft({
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
              : t('停用后它不再接新派单；进行中的任务需先完成。已有会话与档案保留，可随时重新启用。', 'It stops taking new dispatches once idle; finish in-flight tasks first. Existing sessions and files are kept and it can be re-enabled.'),
            onConfirm: () => { setConfirmDlg(undefined); runAction(store.mutateSeat({ action: 'toggle-disabled', seatId: seat.id }), t('状态已更新。', 'Updated.')) },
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
            <span key="st">{statusNode}</span>,
          ], { key: 'l', className: styles.nowrap1 }),
          <span key="r">{nTag(seat.preset === 'cabinet-sealed' ? 'success' : seat.preset === 'cabinet-external' ? 'warning' : 'outline', sealText(seat))}</span>,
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
                isOpening ? t('打开中…', 'Opening…') : isPri ? (isBlank ? t('发起首轮对话', 'Start first chat') : t('回到主场对话', 'Open Home Chat')) : t('直接对话', 'Direct Chat'),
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

    const editingPrimary = draft?.mode === 'edit' && primarySeat?.id === draft.id
    const addAuthDir = (): void => {
      const p = newDirPath.trim()
      if (draft == null || !p) return
      if (!/^(?:\/|~\/)/u.test(p)) { setNotice({ text: t('授权目录须为绝对路径或 ~/ 开头。', 'Authorized directory must start with / or ~/.'), tone: 'err' }); return }
      if (draft.authorizedDirs.some(d => d.path === p && d.mode === newDirMode)) { setNotice({ text: t('该授权目录已在列表中。', 'Authorized directory already added.'), tone: 'warn' }); return }
      clearErr()
      const effClass = clampDirClass(draft.preset, newDirClass)
      setDraft({ ...draft, authorizedDirs: [...draft.authorizedDirs, { path: p, mode: newDirMode, ...(effClass !== 'confidential' ? { classification: effClass } : {}) }] })
      setNewDirPath('')
      if (browse?.target === 'seat-dir') setBrowse(undefined)
    }

    return pageShell(
      'dsha-cabinet-panel',
      t('我的幕僚', 'My Team'),
      <div>
        <h1 tabIndex={-1}>{t('我的幕僚', 'My Team')}</h1>
        <p className={primStyles.pageSub}>
          {t('主理人统筹全局，专业幕僚按物理三档独立隔离并支持单独对话。', 'Chief of Staff coordinates; isolated specialists run in sealed or external tiers.')}
          {state.manifest.activePack ? <span data-testid="dsha-active-pack">{` · ${t('已启用蓝图', 'Pack active')}`}</span> : null}
          {state.packageVersion ? <span data-testid="dsha-cabinet-version">{` · v${state.packageVersion}`}</span> : null}
        </p>
      </div>,
      row([
        tab !== 'seats' ? btn('outline', t('← 返回幕僚画廊', '← Back to Team'), () => { switchTab('seats') }, tid('dsha-cab-tab-seats', { key: 'back' })) : null,
        tab !== 'seats' ? subTabBtns : null,
        tab === 'seats' ? btn('primary', t('新增专席', 'Add Seat'), () => { openDraft(BLANK_DRAFT()) }, tid('dsha-seat-add', { key: 'add', icon: NIcon('Plus', 13) })) : null,
        btn('ghost', NIcon('Refresh', 14), () => { clearErr(); void store.refresh() }, { key: 'ref', 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') }),
      ]),
      [
        banner ? (
          <div
            key="banner"
            id="dsha-cab-notice"
            data-testid="dsha-cab-notice"
            role={banner.tone === 'err' ? 'alert' : 'status'}
            aria-live={banner.tone === 'err' ? 'assertive' : 'polite'}
            data-dsha-tone={banner.tone}
            {...(banner.tone === 'err' ? { 'data-dsha-err': '1' } : {})}
            className={cls(sharedStyles.cabNotice, banner.tone !== 'warn' && sharedStyles[banner.tone])}
          >
            <span>{banner.text}</span>
            {!isRelocating ? btn('ghost', NIcon('Close', 12), dismissNotice, tid('dsha-cab-notice-close', { 'aria-label': t('关闭提示', 'Dismiss') })) : null}
          </div>
        ) : null,

        tab === 'seats' ? (
          <div key="seats" className={styles.col14}>
            {allBlank ? (
              <div className={sharedStyles.cabWarn} data-testid="dsha-day0-guide">
                {t('提示：日常仅需在左栏与唯一主理人对话；后台专业幕僚默认按需唤醒，也可在此点「直接对话」直接进入隔离专席。',
                  'Tip: Chat with your primary Personal Agent daily; isolated background specialists wake on demand or via Direct Chat below.')}
              </div>
            ) : null}
            {draft != null ? (
              <div className={sharedStyles.cabCard} data-dsha-cab-card="1" data-testid="dsha-seat-form">
                <strong>
                  {(() => {
                    const srcName = state.manifest.seats.find(s => s.id === draft.sourceSeatId)?.displayName ?? draft.sourceSeatId ?? ''
                    return draft.mode === 'clone'
                      ? t(`安全克隆席位（源席位：${srcName}）`, `Safe Clone Seat (${srcName})`)
                      : draft.mode === 'edit' ? t(`编辑席位：${draft.id}`, `Edit Seat: ${draft.id}`) : t('新增幕僚席位', 'New Advisor Seat')
                  })()}
                </strong>
                {draft.mode === 'clone' ? (
                  <div className={sharedStyles.cabDiff}>
                    <div className={cls(sharedStyles.cabBox, sharedStyles.keep)}>
                      <strong>{t('克隆继承项', 'Inherited')}</strong>
                      <div>{t('工作档位与密级、角色设定与擅长打法', 'Preset tier, clearance, persona & skills')}</div>
                    </div>
                    <div className={cls(sharedStyles.cabBox, sharedStyles.drop)}>
                      <strong>{t('强制剥离项', 'Stripped for safety')}</strong>
                      <div>{t('原席位的私有记忆、授权目录、旧会话与定时日程', 'Private memory, authorized dirs, old sessions & schedules')}</div>
                    </div>
                  </div>
                ) : null}
                {row([
                  <span key="dn">
                    {field(t('显示名', 'Display name'),
                      inp(draft.displayName, setD('displayName'), tid('dsha-seat-display-name', {
                        className: cls(sharedStyles.cabIn, styles.w165),
                        placeholder: t('法务顾问', 'Legal Counsel'),
                        ...(banner?.tone === 'err' ? { 'aria-invalid': true, 'aria-describedby': 'dsha-cab-notice' } : {}),
                      })))}
                  </span>,
                  <span key="rs" style={{ flex: '1', minWidth: '200px', display: 'flex' }}>
                    {field(t('职责简介', 'Role summary'),
                      inp(draft.roleSummary, setD('roleSummary'), tid('dsha-seat-role-summary', { className: cls(sharedStyles.cabIn, styles.inFull), placeholder: t('一句说明职责与把关边界', 'Concise role summary'), ...(banner?.tone === 'err' && banner.field === 'role' ? { 'aria-invalid': true, 'aria-describedby': 'dsha-cab-notice' } : {}) })),
                      { flex: '1', minWidth: '200px' })}
                  </span>,
                  draft.mode !== 'clone' ? (
                    <span key="pr">
                      {field(t('能力档位', 'Tier'), sel(draft.preset, (p) => {
                        if (p === 'cabinet-external' && newDirClass === 'confidential') setNewDirClass('internal')
                        setDraft({
                          ...draft,
                          preset: p,
                          authorizedDirs: clampDirsForPreset(draft.authorizedDirs, p),
                          ...(p === 'cabinet-external' ? { clearance: 'internal' } : {}),
                          ...(p !== 'cabinet-general' ? { canDispatch: false } : {}),
                        })
                      }, (['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const).map(p => [p, tierLabel(p, lang)] as const),
                      tid('dsha-seat-preset', { disabled: editingPrimary, title: editingPrimary ? t('主入口席位须保持综合协调档', 'Primary seat stays on General tier') : undefined })))}
                    </span>
                  ) : null,
                ])}
                <details
                  className={sharedStyles.advDetails}
                  data-testid="dsha-seat-form-advanced"
                  open={advOpen}
                  onToggle={(e) => { setAdvOpen(e.currentTarget.open) }}
                >
                  <summary className={sharedStyles.advSummary}>
                    {t('高级安全与权限设置（编号、授权目录与密级）', 'Advanced permissions, folders & technical ID')}
                  </summary>
                  <div className={sharedStyles.viewStack} style={{ marginTop: '8px' }}>
                    {row(([
                      ['id', 'dsha-seat-id', '席位编号', 'Seat ID', '185px', '留空自动生成（小写字母、数字或短横线）', 'Auto if blank (a-z, 0-9, -)', draft.mode === 'edit'],
                      ['badge', 'dsha-seat-badge', '徽章', 'Badge', '56px', '幕', 'A', false],
                      ['color', 'dsha-seat-color', '色值', 'Color', '88px', '#0f766e', '#0f766e', false],
                    ] as const).map(([k, idKey, zl, el, w, zp, ep, dis]) => (
                      <span key={k}>
                        {field(t(zl, el), inp(
                          draft[k],
                          setD(k),
                          tid(idKey, { style: { width: w }, disabled: dis, placeholder: t(zp, ep), ...(banner?.tone === 'err' && banner.field === k ? { 'aria-invalid': true, 'aria-describedby': 'dsha-cab-notice' } : {}) }),
                        ))}
                      </span>
                    )))}
                    {draft.mode !== 'clone' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {row([
                          <span key="cl">
                            {field(t('保密级别', 'Clearance'), sel(draft.clearance, setD('clearance'),
                              [['internal', clearanceLabel('internal', lang)], ['confidential', clearanceLabel('confidential', lang)]],
                              { disabled: draft.preset === 'cabinet-external' }))}
                          </span>,
                          <label key="cd" className={sharedStyles.cabRow} style={{ fontSize: '12px', paddingTop: '14px' }}>
                            <input
                              type="checkbox"
                              disabled={editingPrimary || draft.preset !== 'cabinet-general'}
                              checked={draft.canDispatch}
                              onChange={(e) => { setD('canDispatch')(e.target.checked) }}
                            />
                            {t('允许跨席调度', 'Can dispatch')}
                          </label>,
                          <span key="cc" style={{ flex: '1', minWidth: '180px', display: 'flex' }}>
                            {fIn(t('可咨询席位（逗号分隔）', 'Consultable seats'), 'canConsultText', t('填写其他席位编号，用逗号分隔', 'Comma-separated seat IDs'), '180px')}
                          </span>,
                        ])}
                        {row([
                          <span key="wtc" style={{ flex: '1', minWidth: '200px', display: 'flex' }}>
                            {fIn(t('何时请托（路由提示）', 'When to consult'), 'whenToConsult', t('如：合同审查、风险条款核对', 'e.g. Contract review & risk clauses'))}
                          </span>,
                          <span key="fsm">
                            {field(t('文件写入', 'FS mode'), sel(draft.fsMode, setD('fsMode'),
                              [['read-write', t('允许工作台读写', 'read-write')], ['read-only', t('只读（不可改写文件）', 'read-only')]]))}
                          </span>,
                          <span key="re">
                            {field(t('推理深度', 'Reasoning'), sel(draft.reasoningEffort, setD('reasoningEffort'),
                              (['inherit', 'off', 'low', 'medium', 'high', 'max'] as const).map(e => [e, effortLabel(e, lang)])))}
                          </span>,
                        ])}
                        {(draft.mode === 'edit' && (state.knowledgeBySeat?.[draft.id]?.length ?? 0) > 0) ? row([
                          <span key="klbl" className={sharedStyles.readerLabel}>{t('已挂载知识库：', 'Knowledge:')}</span>,
                          ...(state.knowledgeBySeat?.[draft.id] ?? []).map(k => (
                            <NTag key={k.id} tone={k.classification === 'confidential' ? 'warning' : 'outline'}>
                              {`${k.title} (${dirClassLabel(k.classification, lang)}/${k.docCount})`}
                            </NTag>
                          )),
                        ], { className: styles.wrapG4 }) : null}
                        <div className={sharedStyles.readerLabel}>{t('显式授权业务目录', 'Authorized business directories')}</div>
                        {draft.authorizedDirs.map((d, idx) => row([
                          <span key="p" className={cls(sharedStyles.readerMono, sharedStyles.f11)}>
                            {`${d.path} [${d.mode === 'read-write' ? t('读写', 'read-write') : t('只读', 'read')} · ${dirClassLabel(d.classification, lang)}]`}
                          </span>,
                          btn('ghost', NIcon('Close', 12), () => { setD('authorizedDirs')(draft.authorizedDirs.filter((_, i) => i !== idx)) }, {
                            key: 'del',
                            'aria-label': t(`移除授权目录 ${d.path}`, `Remove authorized directory ${d.path}`),
                          }),
                        ], { key: `${d.path}:${idx}` }))}
                        {row([
                          inp(newDirPath, setNewDirPath, tid('dsha-seat-dir-path', { key: 'path', className: cls(sharedStyles.cabIn, styles.flex1), placeholder: t('输入目录路径（支持 ~/）或点选', '/path/to/folder'), 'aria-label': t('目录路径', 'Directory path') })),
                          <span key="mode">{sel(newDirMode, setNewDirMode, [['read', t('只读', 'read')], ['read-write', t('读写', 'read-write')]], { 'aria-label': t('访问模式', 'Access mode') })}</span>,
                          <span key="cls">
                            {sel(clampDirClass(draft.preset, newDirClass), setNewDirClass, [
                              ...(draft.preset !== 'cabinet-external' ? [['confidential', t('机密', 'confidential')] as const] : []),
                              ['internal', t('内部', 'internal')],
                              ['public', t('公开', 'public')],
                            ], { 'aria-label': t('目录密级', 'Directory classification') })}
                          </span>,
                          btn('outline', t('选目录', 'Pick'), () => { pickDir('seat-dir', setNewDirPath) }, tid('dsha-seat-dir-pick', { key: 'pick', disabled: picking })),
                          btn('outline', t('添加', 'Add'), addAuthDir, { key: 'add' }),
                        ])}
                        {renderDirBrowser('seat-dir', setNewDirPath, 'dsha-seat-dir-browser')}
                      </div>
                    ) : null}
                  </div>
                </details>
                {row([
                  draft.mode === 'edit' && draft.staleBase === true ? btn('outline', t('载入最新配置', 'Load latest settings'), () => {
                    const latest = store.getSnapshot().manifest.seats.find(s => s.id === draft.id)
                    if (latest === undefined) return
                    setNotice(undefined)
                    openDraft(seatDraftFromSeat(latest, store.getSnapshot().manifest.revision))
                  }, tid('dsha-seat-reload-latest', { key: 'reload' })) : null,
                  btn('primary', saving ? t('保存中…', 'Saving…') : t('保存', 'Save'), submitDraft, tid('dsha-seat-submit', { key: 'save', disabled: saving || draft.staleBase === true, 'aria-busy': saving })),
                  btn('outline', t('取消', 'Cancel'), () => { openDraft(undefined) }, { key: 'cancel', disabled: saving }),
                ])}
              </div>
            ) : null}
            <div className={sharedStyles.cabGrid} data-dsha-cab-grid="1">
              {state.manifest.seats.map(renderSeatCard)}
            </div>
            <details
              className={cls(sharedStyles.cabCard, sharedStyles.advDetails)}
              data-dsha-cab-card="1"
              data-testid="dsha-desk-advanced"
              open={isRelocating || relocateDone || browse?.target === 'desk'}
            >
              <summary className={sharedStyles.advSummary}>
                {t('高级设置、席位人设与安全审计', 'Advanced: Desk relocation, personas & audit')}
              </summary>
              {row(subTabBtns, { className: styles.mt10 })}
              {row([
                inp(deskInput, setDeskInput, tid('dsha-desk-input', {
                  key: 'desk',
                  className: cls(sharedStyles.cabIn, styles.inDesk),
                  disabled: isRelocating,
                  'aria-label': t('工作台目录', 'Desk directory'),
                  placeholder: t('工作台绝对路径，支持 ~/', 'Absolute desk path, ~/ supported'),
                })),
                btn('outline', picking ? t('选择中…', 'Picking…') : t('选择目录', 'Pick dir'), () => { pickDir('desk', setDeskInput) }, tid('dsha-desk-pick', { key: 'pick', disabled: picking || isRelocating })),
                btn('outline', t('校验', 'Validate'), () => {
                  store.clearRelocateFeedback()
                  void store.deskOp({ action: 'validate', deskDir: deskInput }).then((r) => {
                    const w = deskWarnText(r, lang)
                    setNotice(!r.ok ? { text: deskErrText(r, lang), tone: 'err' } : w.length > 0 ? { text: w.join(lang === 'zh' ? '；' : ' · '), tone: 'warn' } : { text: t('路径校验通过，干净可用。', 'Desk path valid.'), tone: 'ok' })
                  }, setErr)
                }, { key: 'val', disabled: isRelocating }),
                btn('primary', isRelocating ? t('搬家中…', 'Relocating…') : t('切换并搬家', 'Relocate'), requestRelocate, tid('dsha-desk-relocate', { key: 'rel', disabled: isRelocating, 'aria-busy': isRelocating })),
              ], { className: styles.mt10 })}
              {isRelocating ? row([<span key="w">{nTag('warning', t('正在整理记忆并原子切换全部席位…', 'Consolidating & relocating all seats…'))}</span>], tid('dsha-relocate-busy')) : null}
              {(!isRelocating && relocateDone) ? row(RELOCATE_STEPS(lang).map(rs => <NTag key={rs} tone="success">{`✓ ${rs}`}</NTag>), tid('dsha-relocate-steps')) : null}
              {renderDirBrowser('desk', setDeskInput, 'dsha-dir-browser')}
            </details>
          </div>
        ) : null,

        tab === 'brain' ? (
          <div key="brain" className={styles.col14}>
            {card([
              between([
                row([
                  <span key="sel">
                    {sel(activeFileKey, (nextK) => {
                      guardDirty('当前文件有未保存的修改，切换将放弃改动，是否继续？', 'Discard unsaved edits and switch file?', () => { setNotice(undefined); setFileKey(nextK) })
                    }, fileKeys.map((k) => {
                      const seatObj = state.manifest.seats.find(s => `advisors/${s.id}/SOUL.md` === k)
                      return [k, seatObj ? t(`${seatObj.displayName} · 角色设定`, `${seatObj.displayName} · Persona`) : k] as const
                    }), tid('dsha-file-select', { 'aria-label': t('选择要编辑的角色设定', 'Choose a seat persona to edit') }))}
                  </span>,
                  fileDirty ? <NTag key="fd" data-testid="dsha-file-dirty" tone="warning">{t('未保存', 'Unsaved')}</NTag> : null,
                ], { key: 'l' }),
                btn('primary', saving ? t('保存中…', 'Saving…') : t('保存人设', 'Save Persona'), () => {
                  if (!fileReady) return
                  lockSave(() => {
                    clearErr()
                    const saveKey = activeFileKey
                    const saveContent = fileText
                    return store.saveFile(saveKey, saveContent, savedSha).then(async (res) => {
                      const returnedSha = typeof res.sha256 === 'string' && res.sha256.trim() !== '' ? res.sha256.trim() : undefined
                      const refreshedSha = returnedSha ?? (await store.readFile(saveKey).catch(() => undefined))?.sha256?.trim()
                      const nextSha = refreshedSha != null && refreshedSha !== '' ? refreshedSha : savedSha
                      const currentDraft = panelDrafts.files.get(saveKey)
                      const typedInFlight = fileKeyRef.current === saveKey
                        ? fileTextRef.current !== saveContent
                        : (currentDraft != null && currentDraft.draft !== saveContent)
                      if (typedInFlight) {
                        const latestText = fileKeyRef.current === saveKey ? fileTextRef.current : (currentDraft?.draft ?? saveContent)
                        panelDrafts.files.set(saveKey, { draft: latestText, base: saveContent, baseSha: nextSha })
                        if (aliveRef.current && fileKeyRef.current === saveKey) {
                          diskShaRef.current = nextSha
                          setSavedText(saveContent)
                          setSavedSha(nextSha)
                          setFileConflict(false)
                        }
                      } else if (aliveRef.current && fileKeyRef.current === saveKey) {
                        setFileConflict(false)
                        applyFile(saveKey, { content: saveContent, ...(nextSha != null ? { sha256: nextSha } : {}) }, false)
                      } else {
                        panelDrafts.files.delete(saveKey)
                      }
                      if (aliveRef.current) setOk(t('文件已保存。', 'File saved.'))
                    }, (e: unknown) => {
                      if (!aliveRef.current) return
                      if (e instanceof CabinetApiError && e.errorCode === 'file_modified' && fileKeyRef.current === saveKey) {
                        setFileConflict(true)
                      }
                      warnErr(e)
                    })
                  })
                }, tid('dsha-file-save', { key: 's', disabled: !fileReady || saving, 'aria-busy': saving })),
              ], { key: 'head' }),
              fileLoad.state === 'error' ? row([
                <span key="msg" className={sharedStyles.viewMuted}>{t('人设文件读取失败，编辑器已锁定。', 'Persona file failed to load; the editor is locked.')}</span>,
                btn('outline', t('重试读取', 'Retry read'), () => { setFileReloadTick(n => n + 1) }, tid('dsha-file-retry', { key: 'retry' })),
              ], { key: 'load-err', className: sharedStyles.mt8 }) : null,
              fileConflict ? row([
                <span key="msg" className={sharedStyles.viewMuted}>{t('磁盘文件已被其他改动更新；当前草稿尚未保存。', 'The on-disk file changed; your draft is not saved yet.')}</span>,
                btn('outline', t('载入磁盘最新内容', 'Load latest on disk'), () => {
                  guardDirty('载入磁盘最新内容会放弃当前草稿，是否继续？', 'Loading the latest disk version discards your draft. Continue?', reloadLatestFile)
                }, { key: 'reload' }),
                btn('ghost', t('保留草稿', 'Keep draft'), () => { setFileConflict(false) }, { key: 'keep' }),
              ], { key: 'conflict', className: sharedStyles.mt8 }) : null,
              <textarea
                key="ed"
                data-testid="dsha-file-editor"
                className={sharedStyles.cabTa}
                aria-label={t(
                  `角色设定正文：${state.manifest.seats.find(s => `advisors/${s.id}/SOUL.md` === activeFileKey)?.displayName ?? ''}`,
                  `Seat persona content: ${state.manifest.seats.find(s => `advisors/${s.id}/SOUL.md` === activeFileKey)?.displayName ?? activeFileKey}`,
                )}
                disabled={!fileReady}
                value={fileText}
                onChange={onVal(onEditFile)}
              />,
            ], { key: 'ed-card' })}
          </div>
        ) : null,

        tab === 'audit' ? card([
          <strong key="ttl">{t('安全与审批记录（只读）', 'Security & Approval Log (read-only)')}</strong>,
          !state.auditTail.length ? keyed('none', muted(t('暂无审批记录。', 'No audit entries yet.'))) : (
            <div key="wrap" className={styles.auditWrap} data-testid="dsha-audit-wrap" tabIndex={0} role="region" aria-label={t('安全与审批记录，可横向滚动', 'Security & approval log, horizontally scrollable')}>
              <table className={cls(sharedStyles.dataTable, styles.auditTbl)} data-dsha-audit-tbl="1" aria-label={t('安全与审批记录', 'Security & approval log')}>
                <thead>
                  <tr>
                    {[t('时间', 'Time'), t('类型 / 结果', 'Type / Outcome'), t('席位', 'Seat'), t('工具', 'Tool'), t('详情', 'Detail')].map(h => <th key={h} scope="col">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {state.auditTail.slice().reverse().map((e, i) => (
                    <tr key={String(i)}>
                      {td(fmtTime(e.timestamp, lang), sharedStyles.readerMono)}
                      {td(<span title={`${auditKindLabel(e.kind, lang)} / ${auditOutcomeLabel(e.outcome, lang)}`}><NTag tone={auditTone(e.outcome, e.kind)}>{`${auditKindLabel(e.kind, lang)} / ${auditOutcomeLabel(e.outcome, lang)}`}</NTag></span>)}
                      {td(<span title={e.seatId}>{localizeSeatDisplayName(e.seatId, state.manifest.seats, lang)}</span>)}
                      {td(<span title={e.toolName}>{localizeToolName(e.toolName, lang)}</span>)}
                      {td(localizeAuditDetail(e.detail, lang))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {state.auditTail.length >= 40 ? (
                <div className={sharedStyles.viewMuted} data-testid="dsha-audit-window-note">
                  {t('仅显示最近 40 条审批记录。', 'Showing the most recent 40 audit entries.')}
                </div>
              ) : null}
            </div>
          ),
        ], { key: 'audit' }) : null,
      ],
      <>
        <NModal
          open={confirmDlg != null}
          title={confirmDlg?.title ?? ''}
          {...(confirmDlg?.desc !== undefined ? { description: confirmDlg.desc } : {})}
          closeLabel={t('关闭', 'Close')}
          onClose={() => { setConfirmDlg(undefined) }}
          footer={row([
            btn('outline', t('继续编辑', 'Keep editing'), () => { setConfirmDlg(undefined) }, { key: 'k' }),
            btn('primary', t('放弃修改', 'Discard'), () => confirmDlg?.onConfirm(), { key: 'd' }),
          ])}
        />
        <NModal
          open={relocateConfirm}
          title={t('确认迁移全部席位的工作台？', 'Relocate every seat’s desk?')}
          description={t(`将把全部席位的文件根从「${state.deskDir}」迁到「${deskInput}」，并为各席位轮转新会话；旧工作台保留。`, `Moves every seat’s file root from "${state.deskDir}" to "${deskInput}" and rotates each seat onto a new session; the old desk is kept.`)}
          closeLabel={t('关闭', 'Close')}
          onClose={() => { setRelocateConfirm(false) }}
          footer={row([
            btn('outline', t('取消', 'Cancel'), () => { setRelocateConfirm(false) }, tid('dsha-desk-relocate-cancel', { key: 'c' })),
            btn('primary', t('确认搬家', 'Relocate'), () => { setRelocateConfirm(false); startRelocate() }, tid('dsha-desk-relocate-confirm', { key: 'r' })),
          ])}
        />
      </>,
    )
  }
}

export function maybeFocusPrimaryOnDay0(ctx: ClientContext, store: CabinetClientStore, signal?: AbortSignal): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = (): void => { if (timer != null) { clearTimeout(timer); timer = undefined } }
  if (signal?.aborted) return stop
  const st = store.getSnapshot()
  const sid = findPrimarySeat(st)?.currentSessionId
  if (sid === undefined || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return stop
  const mounted = mountedSid(ctx)
  if (mounted != null) {
    const known = st.manifest.seats.some(s => s.currentSessionId === mounted)
      || (st.matters ?? []).some(m => m.sessionId === mounted)
      || (st.primaryTopicSessionIds ?? []).includes(mounted)
    if (known || readOptionalService(ctx, 'sessions')?.list?.getSnapshot().byId?.[mounted]?.blank !== true) return stop
  }
  const shouldOpen = (): boolean => {
    if (signal?.aborted || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return false
    const cur = mountedSid(ctx)
    return cur == null || readOptionalService(ctx, 'sessions')?.list?.getSnapshot().byId?.[cur]?.blank === true
  }
  try {
    void ctx.uiWorkspace?.openSession(sid)
  } catch (firstErr) {
    timer = setTimeout(() => {
      timer = undefined
      try { if (shouldOpen()) void ctx.uiWorkspace?.openSession(sid) }
      catch (retryErr) { store.setError(retryErr instanceof Error ? retryErr.message : String(firstErr)) }
    }, 450)
  }
  return stop
}

export function registerCabinetPanel(ctx: ClientContext, store: CabinetClientStore): void {
  resetCabinetPanelDrafts()
  registerNavPanel(ctx, CABINET_PANEL_ID, createCabinetPanel(ctx, store), 'cabinet-client: panel & nav')
}
