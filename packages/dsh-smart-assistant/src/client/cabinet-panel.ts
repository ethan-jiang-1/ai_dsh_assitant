/**
 * Cabinet Room panel (`main[key='cabinet']`, opened from the sidebar footer utilities;
 * DSH 960px page, native Menu, StateDot/TextShimmer, Modal confirm).
 */
import type { AuthorizedDir, CabinetPresetId, ClearanceLevel, KnowledgeClassification, SeatReasoningEffort, SeatSpec } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, isSeatRunning, useCabinetState } from './api'
import { autoSlug, openUntrustedConflict, registerNavPanel, renderConflictDiffCard } from './chrome/cards'
import type { ClientContext, DirectoryListingView } from './chrome/contracts'
import { fmtErr, tr, useT } from './chrome/i18n'
import {
  NIcon, NMenu, NModal, NStateDot, NTag, NTextShimmer, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, dv, nTag, onVal, sc, smBtn as btn, sp, toastOk, toastWarn, useBusyLock,
} from './chrome/primitives'
import { createElement as ce, reactSurface, readOptionalService, type El } from './chrome/runtime'
import { clearanceLabel, seatBadge, tierLabel } from './sidebar-slots'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'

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
  (lang === 'en' || !r.warningCodes?.length) ? (r.warnings ?? []) : r.warningCodes.map(c => c === 'agents_md' ? '所选目录含 AGENTS.md，工程指令可能影响幕僚行为' : '所选目录含 .git 仓库，建议改用独立干净子目录')

export const CABINET_PANEL_ID = 'cabinet'
const panelDrafts: { tab: 'seats' | 'brain' | 'audit'
  fileKey: string
  files: Map<string, { draft: string
    base: string }>
  seatDraft?: SeatDraft | undefined } = { tab: 'seats', fileKey: 'USER.md', files: new Map() }
export function resetCabinetPanelDrafts(): void { panelDrafts.tab = 'seats'; panelDrafts.fileKey = 'USER.md'; panelDrafts.files.clear(); panelDrafts.seatDraft = undefined }
const fmtSeatErr = (e: unknown, lang: 'zh' | 'en'): string => {
  const m = fmtErr(e, lang)
  if (/invalid authorizeddirs/iu.test(m)) return tr('授权目录路径不合法或指向受禁目录，请使用有效的绝对路径（支持 ~/）。', 'Invalid or forbidden authorized directory; use a valid absolute path.', lang)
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
type Notice = { text: string; tone: 'ok' | 'warn' | 'err' }
const BLANK_DRAFT = (): SeatDraft => ({
  mode: 'create', id: '', displayName: '', roleSummary: '', preset: 'cabinet-general', clearance: 'internal',
  badge: '', color: '#0f766e', canDispatch: false, canConsultText: '', whenToConsult: '', fsMode: 'read-write', reasoningEffort: 'inherit', authorizedDirs: [],
})
const field = (label: string, child: El, style?: Record<string, string>) => ce('label', { className: 'dsha-cab-lbl', style }, label, child)
const auditTone = (o: string): 'danger' | 'warning' | 'success' => /deny|denied|reject/i.test(o) ? 'danger' : /pending|frozen|unwound|ask/i.test(o) ? 'warning' : 'success'
const fmtTime = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso.slice(11, 19) : d.toLocaleTimeString([], { hour12: false })
}
const RELOCATE_STEPS = (lang: 'zh' | 'en'): readonly string[] =>
  tr('1.校验目录,2.迁移文件并补齐骨架,3.新建会话,4.迁入日程,5.切换清单,6.归档旧台', '1.Validated,2.Migrated files & scaffolded,3.New sessions,4.Migrated schedules,5.Switched manifest,6.Archived old', lang).split(',')
const clampDirClass = (preset: CabinetPresetId, cls: KnowledgeClassification): KnowledgeClassification => (preset === 'cabinet-external' && cls === 'confidential' ? 'internal' : cls)
const clampDirsForPreset = (dirs: readonly AuthorizedDir[], preset: CabinetPresetId): AuthorizedDir[] =>
  preset === 'cabinet-external' ? dirs.map(d => (d.classification == null || d.classification === 'confidential' ? { ...d, classification: 'internal' as const } : d)) : [...dirs]
const inp = (value: string, onChange: (v: string) => void, extra?: Record<string, unknown>) =>
  ce('input', { className: 'dsha-cab-in', value, onChange: onVal(onChange), ...extra })
const sel = (
  value: string,
  onChange: (v: string) => void,
  opts: ReadonlyArray<readonly [string, string]>,
  extra?: Record<string, unknown>,
) =>
  ce('select', { className: 'dsha-cab-in', value, onChange: onVal(onChange), ...extra }, ...opts.map(([v, l]) => ce('option', { value: v }, l)))

export function createCabinetPanel(ctx: ClientContext, store: CabinetClientStore): () => El {
  return function CabinetMainPanel() {
    const [lang, t] = useT()
    const { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [tab, setTabState] = useState<'seats' | 'brain' | 'audit'>(() => (panelDrafts.files.size > 0 ? panelDrafts.tab : 'seats'))
    const [notice, setNotice] = useState<Notice>(), [deskInput, setDeskInput] = useState(state.deskDir)
    const [browse, setBrowse] = useState<{ target: 'desk' | 'seat-dir'; listing: DirectoryListingView }>()
    const [picking, setPicking] = useState(false), [draft, setDraftState] = useState<SeatDraft | undefined>(() => panelDrafts.seatDraft)
    const [advOpen, setAdvOpen] = useState(false)
    const [newDirPath, setNewDirPath] = useState(''), [saving, lockSave] = useBusyLock(), [conflictBusy, lockConflict] = useBusyLock()
    const [newDirMode, setNewDirMode] = useState<'read' | 'read-write'>('read'), [newDirClass, setNewDirClass] = useState<KnowledgeClassification>('confidential')
    const [openingSeatId, setOpeningSeatId] = useState<string>(), [openMenuSeatId, setOpenMenuSeatId] = useState<string>()
    const [confirmDlg, setConfirmDlg] = useState<{ title: string; desc: string; onConfirm: () => void } | undefined>()
    const [fileKey, setFileKeyState] = useState(() => panelDrafts.fileKey), [fileText, setFileText] = useState(''), [savedText, setSavedText] = useState('')
    const [savedSha, setSavedSha] = useState<string>(), [fileLoad, setFileLoad] = useState<{ state: 'loading' | 'ready' | 'error'; key?: string }>({ state: 'loading' })
    const setDraft = (next: SeatDraft | undefined): void => { panelDrafts.seatDraft = next; setDraftState(next) }
    const setTab = (k: 'seats' | 'brain' | 'audit'): void => { panelDrafts.tab = k; setTabState(k) }
    const setFileKey = (k: string): void => { panelDrafts.fileKey = k; setFileKeyState(k) }
    const onEditFile = (v: string): void => {
      setFileText(v)
      if (v !== savedText) panelDrafts.files.set(fileKeyRef.current, { draft: v, base: savedText })
      else panelDrafts.files.delete(fileKeyRef.current)
    }
    const fileReady = fileLoad.state === 'ready' && fileLoad.key === fileKey, fileDirty = fileReady && fileText !== savedText
    const fileKeyRef = useRef(fileKey), fileDirtyRef = useRef(fileDirty)
    const openingRef = useRef<string | undefined>(undefined), aliveRef = useRef(true)
    const relocStopRef = useRef<(() => void) | undefined>(undefined)
    const relocTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    fileKeyRef.current = fileKey; fileDirtyRef.current = fileDirty

    useEffect(() => () => {
      aliveRef.current = false
      relocStopRef.current?.()
      if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
    }, [])
    useEffect(() => { void store.refresh() }, [])
    useEffect(() => { if (state.deskDir) setDeskInput(state.deskDir) }, [state.deskDir])
    const applyFile = (key: string, r: { content: string; sha256?: string }, overwriteText: boolean): void => {
      panelDrafts.files.delete(key); setSavedText(r.content); setSavedSha(r.sha256); setFileLoad({ state: 'ready', key }); if (overwriteText) setFileText(r.content)
    }
    useEffect(() => {
      if (tab !== 'brain') return undefined
      let off = false; setFileLoad({ state: 'loading' }); if (!panelDrafts.files.has(fileKey)) { setFileText(''); setSavedText('') }
      void store.readFile(fileKey).then((r) => {
        if (off || !aliveRef.current) return
        const cached = panelDrafts.files.get(fileKey)
        if (cached == null) applyFile(fileKey, r, true)
        else {
          setSavedText(r.content); setSavedSha(r.sha256); setFileLoad({ state: 'ready', key: fileKey }); setFileText(cached.draft)
          if (cached.base !== r.content) setNotice({ text: t('磁盘文件在离开期间已被更新，已保留你未保存的草稿（可保存覆盖或点放弃修改）。', 'Disk file changed while away; kept your unsaved draft.'), tone: 'warn' })
        }
      }, (e: unknown) => { if (!off && aliveRef.current) { setFileLoad({ state: 'error' }); setErr(e) } })
      return () => { off = true }
    }, [tab, fileKey])

    const clearErr = (): void => { setNotice(undefined); store.setError(undefined) }
    const setErr = (e: unknown): void =>{  setNotice({ text: fmtErr(e, lang), tone: 'err' }) }
    const setOk = (m: string): void => { setNotice({ text: m, tone: 'ok' }); toastOk(m) }
    const runAction = (work: Promise<unknown>, okMsg: string): void => {
      clearErr()
      void work.then(() =>{  setOk(okMsg) }, (e: unknown) => { const m = fmtErr(e, lang); setNotice({ text: m, tone: 'err' }); toastWarn(m) })
    }
    const browseErr = (e: unknown): void =>{  setNotice({
      text: (e instanceof Error && (e.name === 'DirectoryBrowseError' || e.message.includes('browse capability')))
        ? t('未选择目录（当前环境不支持网页目录浏览，请在系统弹窗选择或直接填写路径）。', 'No directory chosen (in-browser listing unavailable here; enter path directly).')
        : fmtErr(e, lang),
      tone: 'warn',
    }) }
    const browseDir = (target: 'desk' | 'seat-dir', initial?: string): void => {
      ctx.uiWorkspace?.listDirectory?.(initial || (target === 'desk' ? deskInput : newDirPath) || undefined).then((listing) =>{  setBrowse({ target, listing }) }, browseErr)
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
    const renderDirBrowser = (target: 'desk' | 'seat-dir', onSelect: (p: string) => void, testId: string) =>
      browse?.target !== target ? null : row([
        sc('dsha-reader-mono dsha-f11', browse.listing.path),
        ...(browse.listing.crumbs ?? []).slice(-3).map(c => btn('ghost', c.name || '/', () =>{  browseDir(target, c.path) }, { key: c.path })),
        ...browse.listing.entries.slice(0, 8).map(e => btn('outline', e.name, () => { onSelect(e.path); browseDir(target, e.path) }, { key: e.path })),
        target === 'seat-dir' ? btn('primary', t('选定当前目录', 'Use this folder'), () => { onSelect(browse.listing.path); setBrowse(undefined) }, { 'data-testid': 'dsha-seat-dir-apply' }) : null,
        btn('ghost', t('收起', 'Hide'), () =>{  setBrowse(undefined) }),
      ], { 'data-testid': testId })
    const startRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      clearErr(); const layout = ctx.layout
      relocStopRef.current?.(); if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
      const keepPanel = (): void => { if (!aliveRef.current) return
        try { if (layout?.panelInfo.getSnapshot().activePanelId === null) layout.selectPanel(CABINET_PANEL_ID) } catch (e) { setNotice({ text: fmtErr(e, lang), tone: 'warn' }) } }
      const stopGuard = layout?.panelInfo?.subscribe?.(keepPanel); relocStopRef.current = stopGuard
      void store.deskOp({ action: 'relocate', deskDir: deskInput }).then((r) => {
        stopGuard?.(); if (!aliveRef.current) return
        if (!r.ok) { setNotice({ text: deskErrText(r, lang), tone: 'err' }); return }
        keepPanel()
        if (stopGuard != null) {
          relocStopRef.current = stopGuard
          relocTimerRef.current = setTimeout(() => { stopGuard(); relocStopRef.current = undefined }, 600)
        }
      }, (e: unknown) => {
        if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current); stopGuard?.(); relocStopRef.current = undefined
        if (aliveRef.current) setErr(e)
      })
    }
    const openDraft = (next: SeatDraft | undefined): void => {
      setDraft(next); setAdvOpen(false); setNewDirPath(''); setNewDirMode('read'); setNewDirClass(next?.preset === 'cabinet-external' ? 'internal' : 'confidential'); setBrowse(undefined)
    }
    const openDirect = (seat: SeatSpec): void => {
      if (openingRef.current === seat.id) return
      openingRef.current = seat.id; setOpeningSeatId(seat.id); clearErr()
      void store.openSeatDirect(seat.id).then(sid => ctx.uiWorkspace?.openSession(sid), setErr)
        .finally(() => {
          if (openingRef.current === seat.id) openingRef.current = undefined
          setOpeningSeatId(prev => prev === seat.id ? undefined : prev)
        })
    }
    const submitDraft = (): void => {
      if (draft == null || saving) return
      const dname = draft.displayName.trim(), rawSid = draft.id.trim()
      const sid = draft.mode !== 'edit' && rawSid === '' && dname !== '' ? autoSlug('seat', dname, state.manifest.seats.map(s => s.id), 32) : rawSid
      const role = draft.roleSummary.trim(), color = draft.color.trim(), badge = draft.badge.trim() || Array.from(dname)[0] || '幕', pendingDir = draft.mode !== 'clone' ? newDirPath.trim() : ''
      const badAuthDir = draft.mode !== 'clone' && draft.authorizedDirs.some(d => !/^(?:\/|~\/)/u.test(d.path.trim()))
      const advErr = (draft.mode !== 'edit' && (!/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) || state.manifest.seats.some(s => s.id === sid)))
        || !/^#[0-9a-fA-F]{3,8}$/u.test(color) || (pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir)) || badAuthDir
      const errMsg = dname === '' ? t('请填写席位显示名称。', 'Display name is required.')
        : draft.mode !== 'edit' && !/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) ? t('席位 ID 须为小写字母、数字或连字符（如 legal）。', 'Seat ID must use lowercase letters, digits, or hyphens.')
          : draft.mode !== 'edit' && state.manifest.seats.some(s => s.id === sid) ? t(`席位 ID「${sid}」已存在，请更换。`, `Seat ID "${sid}" already exists.`)
            : draft.mode === 'edit' && role === '' ? t('请填写席位职责简介。', 'Role summary is required.')
              : !/^#[0-9a-fA-F]{3,8}$/u.test(color) ? t('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).')
                : (pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir)) || badAuthDir ? t('授权目录须为绝对路径或 ~/ 开头。', 'Authorized directory must start with / or ~/.') : undefined
      if (errMsg != null) { if (advErr) setAdvOpen(true); setNotice({ text: errMsg, tone: 'err' }); return }
      const effDirClass = clampDirClass(draft.preset, newDirClass), baseDirs = clampDirsForPreset(draft.authorizedDirs, draft.preset)
      const authorizedDirs = pendingDir !== '' && !baseDirs.some(d => d.path === pendingDir && d.mode === newDirMode)
        ? [...baseDirs, { path: pendingDir, mode: newDirMode, ...(effDirClass !== 'confidential' ? { classification: effDirClass } : {}) }] : baseDirs
      const canConsult = draft.canConsultText.split(',').map(s => s.trim()).filter(Boolean)
      const routing = draft.whenToConsult.trim() !== '' ? { whenToConsult: draft.whenToConsult.trim() } : undefined
      const prevSkillCap = draft.mode === 'edit' ? state.manifest.seats.find(s => s.id === draft.id)?.capabilities?.skills : undefined
      const capabilities = { tools: { fsMode: draft.fsMode }, ...(prevSkillCap ? { skills: prevSkillCap } : {}),
        ...(draft.reasoningEffort !== 'inherit' ? { modelProfile: { reasoningEffort: draft.reasoningEffort } } : {}) }
      const payload = draft.mode === 'clone'
        ? { action: 'clone', sourceSeatId: draft.sourceSeatId, id: sid, displayName: dname, roleSummary: role, badge, color }
        : {
          action: draft.mode === 'edit' ? 'update' : 'create',
          [draft.mode === 'edit' ? 'seatId' : 'id']: sid,
          displayName: dname,
          roleSummary: role,
          preset: draft.preset,
          clearance: draft.clearance,
          badge,
          color,
          canDispatch: draft.canDispatch,
          canConsult,
          ...(routing ? { routing } : {}),
          capabilities,
          authorizedDirs,
        }
      lockSave(() => {
        clearErr()
        return store.mutateSeat(payload).then((res) => {
          openDraft(undefined)
          setOk(res.rotated === true ? t('席位已保存，已自动开启新篇章并迁移日程以切换能力档位。', 'Seat saved; rotated to a fresh session for the new tier.') : t('席位已保存。', 'Seat saved.'))
        }, (e: unknown) =>{  setNotice({ text: fmtSeatErr(e, lang), tone: 'err' }) })
      })
    }
    const fileKeys = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md', ...state.manifest.seats.flatMap(s => [`advisors/${s.id}/SOUL.md`, `advisors/${s.id}/MEMORY.md`])]
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending')
    const enabledSeats = state.manifest.seats.filter(s => !s.disabled && s.currentSessionId != null), primarySeat = findPrimarySeat(state)
    const allBlank = enabledSeats.length > 0 && state.seatBlankById != null && enabledSeats.every(s => state.seatBlankById?.[s.id] === true)
    const memLines = fileText === '' ? 0 : fileText.split(/\r?\n/u).length, isMem = fileKey.endsWith('MEMORY.md')
    const isRelocating = state.relocate?.state === 'relocating', relocateDone = state.relocate?.state === 'done' || state.relocatedAt != null
    const relocWarns = state.relocate?.state === 'done' ? deskWarnText(state.relocate, lang) : []
    const relocateNotice: Notice | undefined = isRelocating
      ? { text: t('正在并行整理记忆并原子切换工作台，请稍候…', 'Consolidating memory and relocating desk atomically…'), tone: 'warn' }
      : (tab === 'seats' && state.relocate?.state === 'done' ? (() => {
        const moved = state.relocate?.migratedFiles, skipped = state.relocate?.skippedConflicts
        const detail = moved != null
          ? t(`已迁入 ${moved} 个文件${skipped ? `，${skipped} 项冲突保留原样` : ''}；旧工作台原样保留。`,
            `Moved ${moved} file(s)${skipped ? `, kept ${skipped} conflict(s) as-is` : ''}; the old desk is kept intact.`)
          : t('工作台已搬家，旧工作台原样保留。', 'Desk relocated; the old desk is kept intact.')
        return { text: `${t('工作台已 6 步无损搬家', 'Desk relocated safely')}：${relocWarns.length > 0 ? `${relocWarns.join('；')} · ` : ''}${detail}`, tone: relocWarns.length > 0 ? 'warn' : 'ok' }
      })() : undefined)
    const banner: Notice | undefined = isRelocating ? relocateNotice : ((state.error ? { text: fmtErr(state.error, lang), tone: 'err' } : undefined) ?? notice ?? relocateNotice)
    const dismissNotice = (): void => { clearErr(); if (!isRelocating) store.clearRelocateFeedback() }
    const guardDirty = (zh: string, en: string, proceed: () => void): void =>{  !fileDirty ? proceed() : setConfirmDlg({
      title: t('放弃未保存的修改？', 'Discard unsaved edits?'), desc: t(zh, en),
      onConfirm: () => { panelDrafts.files.delete(fileKeyRef.current); setConfirmDlg(undefined); proceed() },
    }) }
    const runConflict = (work: () => Promise<unknown>): void =>{  lockConflict(work) }
    const doAcceptConflict = (c: { id: string; targetFile: string }, okOverwrite: boolean): void => {
      if (conflictBusy) return
      const fb = fileKeys.includes(c.targetFile.trim()) ? c.targetFile.trim() : 'shared/MEMORY.md'; clearErr()
      runConflict(() => store.resolveConflict(c.id, 'accept_proposed').then(async (res) => {
        const k = res?.writtenFileKey ?? fb
        if (fileKeyRef.current === k) {
          if (fileDirtyRef.current && !okOverwrite) { setNotice({ text: t('已采纳新观察落盘，当前编辑器保留未保存改动（请手动保存或切换文件刷新）。', 'Accepted to disk; kept your unsaved editor edits.'), tone: 'warn' }); return }
          applyFile(k, await store.readFile(k), true)
        }
        setOk(t('已采纳新观察。', 'Accepted proposed.'))
      }, setErr))
    }
    const acceptConflict = (c: { id: string; targetFile: string; untrusted?: boolean }): void => {
      if (c.untrusted === true) { openUntrustedConflict(ctx, CABINET_MEMORY_PANEL_ID, lang, (text) =>{  setNotice({ text, tone: 'warn' }) }); return }
      const fb = fileKeys.includes(c.targetFile.trim()) ? c.targetFile.trim() : 'shared/MEMORY.md'
      if (fileKeyRef.current === fb && fileDirty) guardDirty('当前文件有未保存的修改，采纳新观察将用磁盘最新内容刷新编辑器并放弃未保存改动，是否继续？', 'Discard unsaved edits in this file and accept the proposed claim?', () =>{  doAcceptConflict(c, true) })
      else doAcceptConflict(c, false)
    }

    const switchTab = (k: 'seats' | 'brain' | 'audit'): void => {
      if (k === tab) return
      const go = (): void => { setTab(k); clearErr(); if (!isRelocating) store.clearRelocateFeedback(); if (k !== 'seats') void store.refresh() }
      if (tab === 'brain') guardDirty('当前档案有未保存的修改，切换页签将放弃改动，是否继续？', 'Discard unsaved file edits and switch tab?', go); else go()
    }
    const subTabBtns = ([['brain', t('原始档案编辑', 'Raw Files')], ['audit', t('审计流水', 'Audit')]] as const)
      .map(([k, label]) => btn(tab === k ? 'primary' : 'outline', label, () =>{  switchTab(k) }, { key: k, 'data-testid': `dsha-cab-tab-${k}` }))
    const sealText = (p: CabinetPresetId): string => p === 'cabinet-sealed' ? t('离线核算 · 断网隔离', 'Offline · Sealed') : p === 'cabinet-external' ? t('公网查证 · 外联隔离', 'Public Web · Isolated')
      : t('综合协调 · 主控席', 'General · Coordinator')

    const renderSeatCard = (seat: SeatSpec) => {
      const isBlank = state.seatBlankById?.[seat.id] === true, isRot = state.rotatingSeatId === seat.id, isPri = primarySeat?.id === seat.id
      const isOpening = openingSeatId === seat.id, isRun = isSeatRunning(state, seat.id)
      const statusNode = seat.disabled ? nTag('quiet', t('已停用', 'Off'))
        : isRun ? nTag('info', row([NStateDot({ state: 'ongoing', size: 11 }), NTextShimmer({ active: true, children: t('执行中', 'Running') })], { className: 'dsha-cab-row dsha-g4' }))
          : nTag((isPri || !isBlank) ? 'success' : 'neutral',
            row([NStateDot({ state: isPri || !isBlank ? 'done' : 'idle', size: 7 }), isPri ? t('主入口', 'Primary') : isBlank ? t('按需唤醒', 'Standby') : t('就绪', 'Ready')],
              { className: 'dsha-cab-row dsha-g4' }))
      const menuItems = [
        ...(!seat.disabled && seat.currentSessionId ? [{ id: 'rotate', label: isRot ? t('轮转中…', 'Rotating…') : t('开启新篇章', 'New chapter'), disabled: isRot }] : []),
        { id: 'edit', label: t('编辑席位', 'Edit seat') }, { id: 'clone', label: t('安全克隆', 'Clone seat') },
        ...(!isPri || seat.disabled ? [{ id: 'toggle', label: seat.disabled ? t('启用席位', 'Enable') : t('停用席位', 'Disable'), danger: !seat.disabled }] : []),
      ]
      const onMenuSelect = (id: string): void => {
        setOpenMenuSeatId(undefined)
        if (id === 'rotate') runAction(store.mutateSeat({ action: 'rotate', seatId: seat.id }), t('已开启新篇章。', 'Rotated.'))
        else if (id === 'edit' || id === 'clone') openDraft({
          mode: id, ...(id === 'clone' ? { sourceSeatId: seat.id } : {}),
          id: id === 'clone' ? `${seat.id}-copy` : seat.id,
          displayName: id === 'clone' ? `${seat.displayName} ${t('(副本)', '(Copy)')}` : seat.displayName,
          roleSummary: seat.roleSummary, preset: seat.preset, clearance: seat.clearance, badge: seat.badge, color: seat.color,
          canDispatch: id === 'edit' && seat.canDispatch, canConsultText: id === 'edit' ? seat.canConsult.join(', ') : '',
          whenToConsult: seat.routing?.whenToConsult ?? '', fsMode: seat.capabilities?.tools?.fsMode ?? 'read-write',
          reasoningEffort: seat.capabilities?.modelProfile?.reasoningEffort ?? 'inherit', authorizedDirs: id === 'edit' ? [...seat.authorizedDirs] : [],
        })
        else if (id === 'toggle') runAction(store.mutateSeat({ action: 'toggle-disabled', seatId: seat.id }), t('状态已更新。', 'Updated.'))
      }
      const { id: sid } = seat
      const kbN = state.knowledgeBySeat?.[sid]?.length ?? 0, dirN = seat.authorizedDirs.length
      const scN = state.schedulesBySeat[sid]?.length ?? 0
      return card([
        between([
          row([ce('span', { className: `dsha-seat-dot${isRun ? ' running' : ''}`, style: { background: seat.color || 'var(--dsha-accent)' } }, seatBadge(seat.badge, seat.displayName)),
            ce('strong', { className: 'dsha-seat-ttl' }, seat.displayName), statusNode], { className: 'dsha-cab-row dsha-nowrap1' }),
          nTag(seat.preset === 'cabinet-sealed' ? 'success' : seat.preset === 'cabinet-external' ? 'warning' : 'outline', sealText(seat.preset)),
        ], { className: 'dsha-cab-row dsha-between dsha-ai-start' }),
        muted(seat.roleSummary),
        between([
          sc('dsha-f11-t',
            `${clearanceLabel(seat.clearance, lang)} · ${t(`${kbN} 知识库`, `${kbN} KB`)} · ${t(`授权 ${dirN} 目录`, `${dirN} dirs`)} · ${t(`${scN} 项日程`, `${scN} sched`)}`),
          row([
            !seat.disabled ? btn('primary', isOpening ? t('打开中…', 'Opening…') : isPri ? (isBlank ? t('发起首轮对话', 'Start first chat') : t('回到主场对话', 'Open Home Chat')) : t('1v1 直连', '1v1 Direct'),
              () =>{  openDirect(seat) }, { disabled: isOpening, 'aria-busy': isOpening, 'data-testid': `dsha-seat-open-${sid}` }) : null,
            NMenu({
              open: openMenuSeatId === sid, align: 'end', side: 'bottom', portal: true, items: menuItems, 'data-testid': `dsha-seat-more-${sid}`,
              onSelect: onMenuSelect, onClose: () =>{  setOpenMenuSeatId(undefined) },
              anchor: btn('ghost', NIcon('Ellipsis', 15), () =>{  setOpenMenuSeatId(prev => (prev === sid ? undefined : sid)) },
                { 'aria-label': t('更多操作', 'More actions'), 'aria-expanded': openMenuSeatId === sid, title: t('更多操作', 'More actions') }),
            }),
          ], { className: 'dsha-cab-row dsha-g6' }),
        ], { className: 'dsha-cab-row dsha-foot' }),
      ], { key: sid, 'data-testid': `dsha-seat-card-${sid}`, style: seat.disabled ? { opacity: 0.55 } : undefined })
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
      setNewDirPath(''); if (browse?.target === 'seat-dir') setBrowse(undefined)
    }

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-cabinet-panel', 'aria-label': t('我的幕僚', 'My Team') },
      dv('dsha-page-scroll',
        dv('dsha-page-content',
          dv('dsha-page-head',
            ce('div', undefined, ce('h1', undefined, t('我的幕僚', 'My Team')),
              ce('p', { className: 'dsha-page-sub' }, t('主理人统筹全局，专业幕僚按物理三档独立隔离并支持 1v1 直连。', 'Chief of Staff coordinates; isolated specialists run in sealed or external tiers.'))),
            row([
              tab !== 'seats' ? btn('outline', t('← 返回幕僚画廊', '← Back to Team'), () =>{  switchTab('seats') }, { 'data-testid': 'dsha-cab-tab-seats' }) : null,
              tab !== 'seats' ? subTabBtns : null,
              tab === 'seats' ? btn('primary', t('新增专席', 'Add Seat'), () =>{  openDraft(BLANK_DRAFT()) }, { icon: NIcon('Plus', 13), 'data-testid': 'dsha-seat-add' }) : null,
              btn('ghost', NIcon('Refresh', 14), () => { clearErr(); void store.refresh() }, { 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') }),
            ])),

          banner ? ce('div', { className: `dsha-cab-notice ${banner.tone}`, 'data-testid': 'dsha-cab-notice' },
            sp( banner.text),
            !isRelocating ? btn('ghost', NIcon('Close', 12), dismissNotice, { 'data-testid': 'dsha-cab-notice-close', 'aria-label': t('关闭提示', 'Dismiss') }) : null) : null,

          tab === 'seats' ? dv('dsha-col14',
            allBlank ? ce('div', { className: 'dsha-cab-warn', 'data-testid': 'dsha-day0-guide' },
              t('提示：日常仅需在左栏与唯一主理人对话；后台专业幕僚默认按需唤醒，也可在此点「1v1 直连」直接进入隔离专席。',
                'Tip: Chat with your primary Personal Agent daily; isolated background specialists wake on demand or via 1v1 Direct below.')) : null,
            draft != null ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-seat-form' },
              ce('strong', undefined, (() => {
                const srcName = state.manifest.seats.find(s => s.id === draft.sourceSeatId)?.displayName ?? draft.sourceSeatId ?? ''
                return draft.mode === 'clone'
                  ? t(`安全克隆席位（源席位：${srcName}）`, `Safe Clone Seat (${srcName})`) : draft.mode === 'edit' ? t(`编辑席位：${draft.id}`, `Edit Seat: ${draft.id}`) : t('新增幕僚席位', 'New Advisor Seat')
              })()),
              draft.mode === 'clone' ? dv('dsha-cab-diff',
                dv('dsha-cab-box keep', ce('strong', undefined, t('克隆继承项', 'Inherited')), ce('div', undefined, t('工作档位与密级、SOUL.md 人格模板、技能列表', 'Preset tier, clearance, SOUL.md & skills'))),
                dv('dsha-cab-box drop', ce('strong', undefined, t('强制剥离项', 'Stripped for safety')),
                  ce('div', undefined, t(`advisors/${draft.sourceSeatId ?? ''}/MEMORY.md、授权目录、旧会话与定时日程`, 'Private MEMORY.md, authorized dirs, old sessions & schedules')))) : null,
              row([
                field(t('显示名', 'Display name'),
                  inp(draft.displayName, (v) =>{  setDraft({ ...draft, displayName: v }) },
                    { className: 'dsha-cab-in dsha-w165', 'data-testid': 'dsha-seat-display-name', placeholder: t('法务顾问', 'Legal Counsel') })),
                field(t('职责简介', 'Role summary'),
                  inp(draft.roleSummary, (v) =>{  setDraft({ ...draft, roleSummary: v }) },
                    { className: 'dsha-cab-in dsha-in-full', 'data-testid': 'dsha-seat-role-summary', placeholder: t('一句说明职责与把关边界', 'Concise role summary') }), { flex: '1', minWidth: '200px' }),
                draft.mode !== 'clone' ? field(t('能力档位', 'Tier'), sel(draft.preset, (v) => {
                  const p = v as CabinetPresetId
                  if (p === 'cabinet-external' && newDirClass === 'confidential') setNewDirClass('internal')
                  setDraft({ ...draft, preset: p, authorizedDirs: clampDirsForPreset(draft.authorizedDirs, p),
                    ...(p === 'cabinet-external' ? { clearance: 'internal' } : {}), ...(p !== 'cabinet-general' ? { canDispatch: false } : {}) })
                }, (['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const).map(p => [p, tierLabel(p, lang)]),
                { 'data-testid': 'dsha-seat-preset', disabled: editingPrimary, title: editingPrimary ? t('主入口席位须保持综合协调档', 'Primary seat stays on General tier') : undefined })) : null,
              ]),
              ce('details', { className: 'dsha-adv-details', 'data-testid': 'dsha-seat-form-advanced', open: advOpen,
                onToggle: (e: { currentTarget: { open: boolean } }) =>{  setAdvOpen(e.currentTarget.open) } },
              ce('summary', { className: 'dsha-adv-summary' }, t('高级安全与权限设置（ID、授权目录与密级）', 'Advanced permissions, folders & technical ID')),
              ce('div', { className: 'dsha-view-stack', style: { marginTop: '8px' } },
                row(([
                  ['id', 'dsha-seat-id', '席位 ID', 'Seat ID', '185px', '留空自动生成（或填小写字母/-）', 'Auto if blank (a-z, 0-9, -)', draft.mode === 'edit'],
                  ['badge', 'dsha-seat-badge', '徽章', 'Badge', '56px', '幕', 'A', false],
                  ['color', 'dsha-seat-color', '色值', 'Color', '88px', '#0f766e', '#0f766e', false],
                ] as const).map(([k, tid, zl, el, w, zp, ep, dis]) =>
                  field(t(zl, el), inp(draft[k], (v) =>{  setDraft({ ...draft, [k]: v }) }, { key: k, style: { width: w }, 'data-testid': tid, disabled: dis, placeholder: t(zp, ep) })))),
                draft.mode !== 'clone' ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                  row([
                    field(t('保密级别', 'Clearance'),
                      sel(draft.clearance, (v) =>{  setDraft({ ...draft, clearance: v as ClearanceLevel }) },
                        [['internal', clearanceLabel('internal', lang)], ['confidential', clearanceLabel('confidential', lang)]], { disabled: draft.preset === 'cabinet-external' })),
                    ce('label', { className: 'dsha-cab-row', style: { fontSize: '12px', paddingTop: '14px' } },
                      ce('input', { type: 'checkbox', disabled: editingPrimary || draft.preset !== 'cabinet-general', checked: draft.canDispatch,
                        onChange: (e: { target: { checked: boolean } }) =>{  setDraft({ ...draft, canDispatch: e.target.checked }) } }),
                      t('允许跨席调度', 'Can dispatch')),
                    field(t('可咨询席位（逗号分隔）', 'Consultable seats'),
                      inp(draft.canConsultText, (v) =>{  setDraft({ ...draft, canConsultText: v }) }, { className: 'dsha-cab-in dsha-in-full', placeholder: t('如 secretary, finance', 'e.g. secretary, finance') }),
                      { flex: '1', minWidth: '180px' }),
                  ]),
                  row([
                    field(t('何时请托（路由提示）', 'When to consult'),
                      inp(draft.whenToConsult, (v) =>{  setDraft({ ...draft, whenToConsult: v }) }, { className: 'dsha-cab-in dsha-in-full', placeholder: t('如：合同审查、风险条款核对', 'e.g. Contract review & risk clauses') }),
                      { flex: '1', minWidth: '200px' }),
                    field(t('文件写入', 'FS mode'),
                      sel(draft.fsMode, (v) =>{  setDraft({ ...draft, fsMode: v as 'read-write' | 'read-only' }) },
                        [['read-write', t('允许工作台读写', 'read-write')], ['read-only', t('只读（禁 write/edit）', 'read-only')]])),
                    field(t('推理深度', 'Reasoning'),
                      sel(draft.reasoningEffort, (v) =>{  setDraft({ ...draft, reasoningEffort: v as SeatReasoningEffort }) },
                        (['inherit', 'off', 'low', 'medium', 'high', 'max'] as const).map(e => [e, effortLabel(e, lang)]))),
                  ]),
                  (draft.mode === 'edit' && (state.knowledgeBySeat?.[draft.id]?.length ?? 0) > 0) ? row([
                    sc('dsha-reader-label', t('已挂载知识库：', 'Knowledge:')),
                    ...(state.knowledgeBySeat?.[draft.id] ?? []).map(k =>
                      NTag({ key: k.id, tone: k.classification === 'confidential' ? 'warning' : 'outline', children: `${k.title} (${dirClassLabel(k.classification, lang)}/${k.docCount})` } as never)),
                  ], { className: 'dsha-cab-row dsha-wrap-g4' }) : null,
                  dv('dsha-reader-label', t('显式授权业务目录', 'Authorized business directories')),
                  ...draft.authorizedDirs.map((d, idx) => row([
                    sc('dsha-reader-mono dsha-f11',
                      `${d.path} [${d.mode === 'read-write' ? t('读写', 'read-write') : t('只读', 'read')} · ${dirClassLabel(d.classification, lang)}]`),
                    btn('ghost', NIcon('Close', 12), () =>{  setDraft({ ...draft, authorizedDirs: draft.authorizedDirs.filter((_, i) => i !== idx) }) }),
                  ], { key: `${d.path}:${idx}` })),
                  row([
                    inp(newDirPath, setNewDirPath, { className: 'dsha-cab-in dsha-flex1', 'data-testid': 'dsha-seat-dir-path', placeholder: t('输入目录路径（支持 ~/）或点选', '/path/to/folder') }),
                    sel(newDirMode, (v) =>{  setNewDirMode(v as 'read' | 'read-write') }, [['read', t('只读', 'read')], ['read-write', t('读写', 'read-write')]]),
                    sel(clampDirClass(draft.preset, newDirClass), (v) =>{  setNewDirClass(v as KnowledgeClassification) },
                      [...(draft.preset !== 'cabinet-external' ? [['confidential', t('机密', 'confidential')] as const] : []), ['internal', t('内部', 'internal')], ['public', t('公开', 'public')]]),
                    btn('outline', t('选目录', 'Pick'), () =>{  pickDir('seat-dir', setNewDirPath) }, { 'data-testid': 'dsha-seat-dir-pick', disabled: picking }),
                    btn('outline', t('添加', 'Add'), addAuthDir),
                  ]),
                  renderDirBrowser('seat-dir', setNewDirPath, 'dsha-seat-dir-browser')) : null)),
              row([
                btn('primary', saving ? t('保存中…', 'Saving…') : t('保存', 'Save'), submitDraft, { 'data-testid': 'dsha-seat-submit', disabled: saving, 'aria-busy': saving }),
                btn('outline', t('取消', 'Cancel'), () =>{  openDraft(undefined) }, { disabled: saving }),
              ])) : null,
            dv('dsha-cab-grid', ...state.manifest.seats.map(renderSeatCard)),
            ce('details', { className: 'dsha-cab-card dsha-adv-details', 'data-testid': 'dsha-desk-advanced', open: isRelocating || relocateDone || browse?.target === 'desk' },
              ce('summary', { className: 'dsha-adv-summary' }, t('高级设置、原始档案与安全审计', 'Advanced: Desk relocation, raw files & audit')),
              row(subTabBtns, { className: 'dsha-cab-row dsha-mt10' }),
              row([
                inp(deskInput, setDeskInput, { className: 'dsha-cab-in dsha-in-desk', disabled: isRelocating, 'data-testid': 'dsha-desk-input' }),
                btn('outline', picking ? t('选择中…', 'Picking…') : t('选择目录', 'Pick dir'), () =>{  pickDir('desk', setDeskInput) }, { 'data-testid': 'dsha-desk-pick', disabled: picking || isRelocating }),
                btn('outline', t('校验', 'Validate'), () => {
                  store.clearRelocateFeedback()
                  void store.deskOp({ action: 'validate', deskDir: deskInput }).then((r) => {
                    const w = deskWarnText(r, lang)
                    setNotice(!r.ok ? { text: deskErrText(r, lang), tone: 'err' } : w.length > 0 ? { text: w.join('；'), tone: 'warn' } : { text: t('路径校验通过，干净可用。', 'Desk path valid.'), tone: 'ok' })
                  }, setErr)
                }, { disabled: isRelocating }),
                btn('primary', isRelocating ? t('搬家中…', 'Relocating…') : t('切换并搬家', 'Relocate'), startRelocate, { disabled: isRelocating, 'aria-busy': isRelocating, 'data-testid': 'dsha-desk-relocate' }),
              ], { className: 'dsha-cab-row dsha-mt10' }),
              isRelocating ? row([nTag('warning', t('正在整理记忆并原子切换全部席位…', 'Consolidating & relocating all seats…'))], { 'data-testid': 'dsha-relocate-busy' }) : null,
              (!isRelocating && relocateDone) ? row(RELOCATE_STEPS(lang).map(st => NTag({ key: st, tone: 'success', children: `✓ ${st}` } as never)), { 'data-testid': 'dsha-relocate-steps' }) : null,
              renderDirBrowser('desk', setDeskInput, 'dsha-dir-browser'))) : null,

          tab === 'brain' ? dv('dsha-col14',
            card([
              between([
                row([
                  sel(fileKey, (nextK) =>{  guardDirty('当前文件有未保存的修改，切换将放弃改动，是否继续？', 'Discard unsaved edits and switch file?', () => { setNotice(undefined); setFileKey(nextK) }) },
                    fileKeys.map(k => [k, k]), { 'data-testid': 'dsha-file-select' }),
                  isMem ? NTag({ 'data-testid': 'dsha-mem-line-count', tone: memLines > 200 ? 'danger' : memLines > 180 ? 'warning' : 'success',
                    children: `${memLines} / 200 ${t('行', 'lines')}` }) : null,
                  fileDirty ? NTag({ 'data-testid': 'dsha-file-dirty', tone: 'warning', children: t('未保存', 'Unsaved') }) : null,
                ]),
                btn('primary', saving ? t('保存中…', 'Saving…') : t('保存文件', 'Save File'), () => {
                  if (!fileReady) return
                  lockSave(() => {
                    clearErr(); const saveKey = fileKey, saveContent = fileText
                    return store.saveFile(saveKey, saveContent, savedSha).then(async () => {
                      const r = await store.readFile(saveKey).catch(() => undefined)
                      if (fileKeyRef.current === saveKey) {
                        applyFile(saveKey, { content: saveContent, ...(r?.sha256 ? { sha256: r.sha256 } : {}) }, false)
                      }
                      else panelDrafts.files.delete(saveKey)
                      setOk(t('文件已保存。', 'File saved.'))
                    }, (e: unknown) => { const m = fmtErr(e, lang); setNotice({ text: m, tone: 'err' }); toastWarn(m) })
                  })
                }, { 'data-testid': 'dsha-file-save', disabled: !fileReady || saving, 'aria-busy': saving }),
              ]),
              ce('textarea', { className: 'dsha-cab-ta', 'data-testid': 'dsha-file-editor', disabled: !fileReady, value: fileText, onChange: onVal(onEditFile) })]),
            card([
              ce('strong', undefined, t(`记忆冲突冻结队列（${pendingConflicts.length} 待裁决）`, `Frozen Memory Conflicts (${pendingConflicts.length} pending)`)),
              !pendingConflicts.length ? muted(t('当前无待裁决冲突。', 'No pending conflicts.'))
                : stack(pendingConflicts.map((c) => {
                  const srcName = state.manifest.seats.find(s => s.currentSessionId === c.sourceSessionId)?.displayName
                  return renderConflictDiffCard(c, {
                    testIdPrefix: 'dsha-conflict', busy: conflictBusy, lang, hideDefaultUntrustedTag: true,
                    keepLabel: t('保留原结论', 'Keep existing'),
                    acceptLabel: c.untrusted ? t('前往「记忆与成果」核对', 'Review in Memory & Vault') : t('采纳新观察', 'Accept proposed'),
                    metaRow: row([sc('dsha-reader-mono', c.targetFile), srcName ? nTag('neutral', srcName) : null, c.untrusted
                      ? nTag('warning', t('外部/不可信来源', 'Untrusted source')) : null], { className: 'dsha-cab-row dsha-f12' }),
                    onKeep: () =>{  runConflict(() => store.resolveConflict(c.id, 'keep_existing').then(() =>{  setOk(t('已保留原结论。', 'Kept existing.')) }, setErr)) },
                    onAccept: () =>{  acceptConflict(c) },
                  })
                }))])) : null,

          tab === 'audit' ? card([
            ce('strong', undefined, t('Lite-IFC 审批与隔离审计流水（只读）', 'Lite-IFC Audit Log (read-only)')),
            !state.auditTail.length ? muted(t('暂无审批记录。', 'No audit entries yet.'))
              : ce('div', { className: 'dsha-audit-wrap', 'data-testid': 'dsha-audit-wrap' }, ce('table', { className: 'dsha-audit-tbl' },
                ce('thead', undefined, ce('tr', undefined, ...[t('时间', 'Time'), t('类型 / 结果', 'Type / Outcome'), t('席位', 'Seat'), t('工具', 'Tool'), t('详情', 'Detail')].map(h => ce('th', undefined, h)))),
                ce('tbody', undefined, ...state.auditTail.slice().reverse().map((e, i) => ce('tr', { key: String(i) },
                  ce('td', { className: 'dsha-reader-mono' }, fmtTime(e.timestamp)),
                  ce('td', undefined, NTag({ tone: auditTone(e.outcome), children: `${e.kind}/${e.outcome}` })),
                  ce('td', { className: 'dsha-reader-mono' }, e.seatId), ce('td', { className: 'dsha-reader-mono' }, e.toolName), ce('td', undefined, e.detail))))))]) : null)),

      NModal({
        open: confirmDlg != null, title: confirmDlg?.title ?? '', description: confirmDlg?.desc, closeLabel: t('关闭', 'Close'),
        onClose: () =>{  setConfirmDlg(undefined) },
        footer: row([btn('outline', t('继续编辑', 'Keep editing'), () =>{  setConfirmDlg(undefined) }), btn('primary', t('放弃修改', 'Discard'), () => confirmDlg?.onConfirm())]),
      }))
  }
}

export function maybeFocusPrimaryOnDay0(ctx: ClientContext, store: CabinetClientStore, signal?: AbortSignal): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = (): void => { if (timer != null) { clearTimeout(timer); timer = undefined } }
  if (signal?.aborted) return stop
  const st = store.getSnapshot(), sid = findPrimarySeat(st)?.currentSessionId
  if (sid === undefined || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return stop
  const mounted = ctx.sidebarRight?.mounted?.getSnapshot()
  if (mounted != null) {
    const known = st.manifest.seats.some(s => s.currentSessionId === mounted)
      || (st.matters ?? []).some(m => m.sessionId === mounted)
      || (st.primaryTopicSessionIds ?? []).includes(mounted)
    if (known || readOptionalService<ClientContext['sessions']>(ctx, 'sessions')?.list?.getSnapshot().byId?.[mounted]?.blank !== true) return stop
  }
  const shouldOpen = (): boolean => {
    if (signal?.aborted || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return false
    const cur = ctx.sidebarRight?.mounted?.getSnapshot()
    return cur == null || readOptionalService<ClientContext['sessions']>(ctx, 'sessions')?.list?.getSnapshot().byId?.[cur]?.blank === true
  }
  try { ctx.uiWorkspace?.openSession(sid) } catch (firstErr) {
    timer = setTimeout(() => {
      timer = undefined
      try {
        if (shouldOpen()) ctx.uiWorkspace?.openSession(sid)
      } catch (retryErr) {
        store.setError(retryErr instanceof Error ? retryErr.message : String(firstErr))
      }
    }, 450)
  }
  return stop
}
export function registerCabinetPanel(ctx: ClientContext, store: CabinetClientStore): void { resetCabinetPanelDrafts()
  registerNavPanel(ctx, CABINET_PANEL_ID, createCabinetPanel(ctx, store), 'cabinet-client: panel & nav') }
