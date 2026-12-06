/** Cabinet Room panel (`main[key='cabinet']`, opened from the sidebar footer utilities; DSH 960px page, native Menu, StateDot/TextShimmer, Modal confirm, PresentedFileCard deliverables). */
import type { AuthorizedDir, CabinetPresetId, ClearanceLevel, KnowledgeClassification, SeatReasoningEffort, SeatSpec } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, isSeatRunning, useCabinetState } from './api'
import { autoSlug, registerNavPanel, renderConflictDiffCard } from './chrome/cards'
import type { ClientContext, DirectoryListingView } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, NIcon, NMenu, NModal, NStateDot, NTag, NTextShimmer, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface, readOptionalService } from './chrome/runtime'
import { clearanceLabel, seatBadge, tierLabel } from './sidebar-slots'

const FORBIDDEN_REASON_ZH: Readonly<Record<string, string>> = { plugin_package: '不能将包含插件源码的目录设为工作台，请改选独立干净目录。', sessions: '禁止将 DSH 会话目录设为工作台，请改选独立干净目录。', cabinet_home: '不能将幕僚数据目录或保留子目录设为工作台，请改选独立干净目录。', reserved_subdir: '不能将幕僚数据目录或保留子目录设为工作台，请改选独立干净目录。' }
function deskErrText(r: { readonly error?: string; readonly errorCode?: string; readonly forbiddenReason?: string }, lang: 'zh' | 'en'): string {
  if (lang === 'en') return r.error ?? 'Invalid desk path.'
  if (r.errorCode === 'empty_or_relative') return '请输入有效的绝对路径（支持 ~/ 开头）。'
  if (r.errorCode === 'forbidden_root') return FORBIDDEN_REASON_ZH[r.forbiddenReason ?? ''] ?? '禁止将系统凭据目录（如 ~/.ssh）设为工作台，请改选独立干净目录。'
  return r.errorCode === 'root_home' ? '不能直接把家目录或 DSH 根目录设为工作台，请选择子目录。' : (r.error ?? '工作台路径无效。')
}
const deskWarnText = (r: { readonly warnings?: readonly string[]; readonly warningCodes?: readonly string[] }, lang: 'zh' | 'en'): readonly string[] => (lang === 'en' || !r.warningCodes?.length) ? (r.warnings ?? []) : r.warningCodes.map(c => c === 'agents_md' ? '所选目录含 AGENTS.md，工程指令可能影响幕僚行为' : '所选目录含 .git 仓库，建议改用独立干净子目录')
export const CABINET_PANEL_ID = 'cabinet'
const panelDrafts: { tab: 'seats' | 'brain' | 'audit'; fileKey: string; files: Map<string, { draft: string; base: string }>; seatDraft?: SeatDraft | undefined } = { tab: 'seats', fileKey: 'USER.md', files: new Map() }
export function resetCabinetPanelDrafts(): void { panelDrafts.tab = 'seats'; panelDrafts.fileKey = 'USER.md'; panelDrafts.files.clear(); panelDrafts.seatDraft = undefined }
const fmtSeatErr = (e: unknown, lang: 'zh' | 'en'): string => {
  const m = fmtErr(e, lang)
  return !m.includes('invalid cabinet.yaml') ? m : m.includes('.color') ? tr('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).', lang) : m.includes('.roleSummary') ? tr('请填写席位职责简介。', 'Role summary is required.', lang) : tr('席位配置校验未通过，请检查输入项后重试。', 'Invalid seat settings; please verify inputs.', lang)
}

interface SeatDraft { mode: 'create' | 'edit' | 'clone'; sourceSeatId?: string; id: string; displayName: string; roleSummary: string; preset: CabinetPresetId; clearance: ClearanceLevel; badge: string; color: string; canDispatch: boolean; canConsultText: string; whenToConsult: string; skillsText: string; skillMode: 'scoped' | 'all'; fsMode: 'read-write' | 'read-only'; reasoningEffort: SeatReasoningEffort; authorizedDirs: AuthorizedDir[] }
type Notice = { readonly text: string; readonly tone: 'ok' | 'warn' | 'err' }
const BLANK_DRAFT = (): SeatDraft => ({ mode: 'create', id: '', displayName: '', roleSummary: '', preset: 'cabinet-general', clearance: 'internal', badge: '', color: '#0f766e', canDispatch: false, canConsultText: '', whenToConsult: '', skillsText: '', skillMode: 'scoped', fsMode: 'read-write', reasoningEffort: 'inherit', authorizedDirs: [] })
const field = (label: string, child: ReturnType<typeof ce>, style?: Record<string, string>) => ce('label', { className: 'dsha-cab-lbl', style }, label, child)
const onVal = (fn: (v: string) => void) => (e: { target: { value: string } }) => fn(e.target.value)
const auditTone = (o: string): 'danger' | 'warning' | 'success' => /deny|denied|reject/i.test(o) ? 'danger' : /pending|frozen|unwound|ask/i.test(o) ? 'warning' : 'success'
const fmtTime = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso.slice(11, 19) : d.toLocaleTimeString([], { hour12: false }) }
const RELOCATE_STEPS = (lang: 'zh' | 'en'): readonly string[] => tr('1.校验目录,2.迁移文件并补齐骨架,3.新建会话,4.迁入日程,5.切换清单,6.归档旧台', '1.Validated,2.Migrated files & scaffolded,3.New sessions,4.Migrated schedules,5.Switched manifest,6.Archived old', lang).split(',')

export function createCabinetPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetMainPanel() {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [tab, setTabState] = useState<'seats' | 'brain' | 'audit'>(() => (panelDrafts.files.size > 0 ? panelDrafts.tab : 'seats')), [notice, setNotice] = useState<Notice | undefined>(), [deskInput, setDeskInput] = useState(state.deskDir)
    const [browse, setBrowse] = useState<{ readonly target: 'desk' | 'seat-dir'; readonly listing: DirectoryListingView } | undefined>(), [picking, setPicking] = useState(false), [draft, setDraftState] = useState<SeatDraft | undefined>(() => panelDrafts.seatDraft), [newDirPath, setNewDirPath] = useState(''), [saving, setSaving] = useState(false), [conflictBusy, setConflictBusy] = useState(false), [newDirMode, setNewDirMode] = useState<'read' | 'read-write'>('read'), [newDirClass, setNewDirClass] = useState<KnowledgeClassification>('confidential'), [openingSeatId, setOpeningSeatId] = useState<string | undefined>()
    const setDraft = (next: SeatDraft | undefined): void => { panelDrafts.seatDraft = next; setDraftState(next) }
    const [openMenuSeatId, setOpenMenuSeatId] = useState<string | undefined>(), [confirmDlg, setConfirmDlg] = useState<{ readonly title: string; readonly desc: string; readonly onConfirm: () => void } | undefined>()
    const [fileKey, setFileKeyState] = useState(() => panelDrafts.fileKey), [fileText, setFileText] = useState(''), [savedText, setSavedText] = useState(''), [savedSha, setSavedSha] = useState<string | undefined>(), [fileLoad, setFileLoad] = useState<{ readonly state: 'loading' | 'ready' | 'error'; readonly key?: string }>({ state: 'loading' })
    const setTab = (k: 'seats' | 'brain' | 'audit'): void => { panelDrafts.tab = k; setTabState(k) }
    const setFileKey = (k: string): void => { panelDrafts.fileKey = k; setFileKeyState(k) }
    const onEditFile = (v: string): void => { setFileText(v); if (v !== savedText) panelDrafts.files.set(fileKeyRef.current, { draft: v, base: savedText }); else panelDrafts.files.delete(fileKeyRef.current) }
    const fileReady = fileLoad.state === 'ready' && fileLoad.key === fileKey, fileDirty = fileReady && fileText !== savedText, fileKeyRef = useRef(fileKey), fileDirtyRef = useRef(fileDirty), savingRef = useRef(false), conflictBusyRef = useRef(false), openingRef = useRef<string | undefined>(undefined), aliveRef = useRef(true), relocStopRef = useRef<(() => void) | undefined>(undefined), relocTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    fileKeyRef.current = fileKey; fileDirtyRef.current = fileDirty

    useEffect(() => () => { aliveRef.current = false; relocStopRef.current?.(); if (relocTimerRef.current !== undefined) clearTimeout(relocTimerRef.current) }, [])
    useEffect(() => { void store.refresh() }, [])
    useEffect(() => { if (state.deskDir) setDeskInput(state.deskDir) }, [state.deskDir])
    const applyFile = (key: string, r: { readonly content: string; readonly sha256?: string }, overwriteText: boolean): void => {
      panelDrafts.files.delete(key); setSavedText(r.content); setSavedSha(r.sha256); setFileLoad({ state: 'ready', key }); if (overwriteText) setFileText(r.content)
    }
    useEffect(() => {
      if (tab !== 'brain') return undefined
      let off = false; setFileLoad({ state: 'loading' }); if (!panelDrafts.files.has(fileKey)) { setFileText(''); setSavedText('') }
      void store.readFile(fileKey).then(r => {
        if (off || !aliveRef.current) return
        const cached = panelDrafts.files.get(fileKey)
        if (cached === undefined) applyFile(fileKey, r, true)
        else { setSavedText(r.content); setSavedSha(r.sha256); setFileLoad({ state: 'ready', key: fileKey }); setFileText(cached.draft); if (cached.base !== r.content) setNotice({ text: tr('磁盘文件在离开期间已被更新，已保留你未保存的草稿（可保存覆盖或点放弃修改）。', 'Disk file changed while away; kept your unsaved draft.', lang), tone: 'warn' }) }
      }, (e: unknown) => { if (!off && aliveRef.current) { setFileLoad({ state: 'error' }); setNotice({ text: fmtErr(e, lang), tone: 'err' }) } })
      return () => { off = true }
    }, [tab, fileKey])

    const clearErr = (): void => { setNotice(undefined); store.setError(undefined) }
    const opt = (value: string, label: string) => ce('option', { value }, label)
    const runAction = (work: Promise<unknown>, okMsg: string): void => { clearErr(); void work.then(() => { setNotice({ text: okMsg, tone: 'ok' }); showCabinetToast(okMsg, { tone: 'success' }) }, (e: unknown) => { const m = fmtErr(e, lang); setNotice({ text: m, tone: 'err' }); showCabinetToast(m, { tone: 'warning' }) }) }
    const browseErr = (e: unknown): void => setNotice({ text: (e instanceof Error && (e.name === 'DirectoryBrowseError' || e.message.includes('browse capability'))) ? tr('未选择目录（当前环境不支持网页目录浏览，请在系统弹窗选择或直接填写路径）。', 'No directory chosen (in-browser listing unavailable here; enter path directly).', lang) : fmtErr(e, lang), tone: 'warn' })
    const browseDir = (target: 'desk' | 'seat-dir', initial?: string): void => { ctx.uiWorkspace?.listDirectory?.(initial || (target === 'desk' ? deskInput : newDirPath) || undefined).then(listing => setBrowse({ target, listing }), browseErr) }
    const pickDir = (target: 'desk' | 'seat-dir', onPicked: (p: string) => void): void => { if (picking) return; const uiw = ctx.uiWorkspace; if (uiw?.pickDirectory !== undefined) { setPicking(true); void uiw.pickDirectory().then(p => { if (p) { setBrowse(undefined); onPicked(p) } else browseDir(target) }, () => browseDir(target)).finally(() => setPicking(false)) } else browseDir(target) }
    const renderDirBrowser = (target: 'desk' | 'seat-dir', onSelect: (p: string) => void, testId: string) =>
      browse?.target !== target ? null : ce('div', { className: 'dsha-cab-row', 'data-testid': testId },
        ce('span', { className: 'dsha-reader-mono', style: { fontSize: '11.5px' } }, browse.listing.path),
        ...(browse.listing.crumbs ?? []).slice(-3).map(c => NButton({ key: c.path, variant: 'ghost', size: 'sm', onClick: () => browseDir(target, c.path), children: c.name || '/' } as never)),
        ...browse.listing.entries.slice(0, 8).map(e => NButton({ key: e.path, variant: 'outline', size: 'sm', onClick: () => { onSelect(e.path); browseDir(target, e.path) }, children: e.name } as never)),
        target === 'seat-dir' ? NButton({ variant: 'primary', size: 'sm', 'data-testid': 'dsha-seat-dir-apply', onClick: () => { onSelect(browse.listing.path); setBrowse(undefined) }, children: tr('选定当前目录', 'Use this folder', lang) }) : null,
        NButton({ variant: 'ghost', size: 'sm', onClick: () => setBrowse(undefined), children: tr('收起', 'Hide', lang) }))
    const startRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      clearErr(); const layout = ctx.layout
      relocStopRef.current?.(); if (relocTimerRef.current !== undefined) clearTimeout(relocTimerRef.current)
      const keepPanel = (): void => { if (!aliveRef.current) return; try { if (layout?.panelInfo.getSnapshot().activePanelId === null) layout.selectPanel(CABINET_PANEL_ID) } catch (e) { setNotice({ text: fmtErr(e, lang), tone: 'warn' }) } }
      const stopGuard = layout?.panelInfo?.subscribe?.(keepPanel); relocStopRef.current = stopGuard
      void store.deskOp({ action: 'relocate', deskDir: deskInput }).then(r => { stopGuard?.(); if (!aliveRef.current) return; if (!r.ok) { setNotice({ text: deskErrText(r, lang), tone: 'err' }); return }; keepPanel(); if (stopGuard !== undefined) { relocStopRef.current = stopGuard; relocTimerRef.current = setTimeout(() => { stopGuard(); relocStopRef.current = undefined }, 600) } }, (e: unknown) => { if (relocTimerRef.current !== undefined) clearTimeout(relocTimerRef.current); stopGuard?.(); relocStopRef.current = undefined; if (aliveRef.current) setNotice({ text: fmtErr(e, lang), tone: 'err' }) })
    }
    const openDraft = (next: SeatDraft | undefined): void => { setDraft(next); setNewDirPath(''); setNewDirMode('read'); setNewDirClass(next?.preset === 'cabinet-external' ? 'internal' : 'confidential'); setBrowse(undefined) }
    const openDirect = (seat: SeatSpec): void => { if (openingRef.current === seat.id) return; openingRef.current = seat.id; setOpeningSeatId(seat.id); clearErr(); void store.openSeatDirect(seat.id).then(sid => ctx.uiWorkspace?.openSession(sid), (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' })).finally(() => { if (openingRef.current === seat.id) openingRef.current = undefined; setOpeningSeatId(prev => prev === seat.id ? undefined : prev) }) }
    const submitDraft = (): void => {
      if (draft === undefined || savingRef.current) return
      const dname = draft.displayName.trim(), rawSid = draft.id.trim(), sid = draft.mode !== 'edit' && rawSid === '' && dname !== '' ? autoSlug('seat', dname, state.manifest.seats.map(s => s.id), 32) : rawSid
      const role = draft.roleSummary.trim(), color = draft.color.trim(), badge = draft.badge.trim() || Array.from(dname)[0] || '幕', pendingDir = draft.mode !== 'clone' ? newDirPath.trim() : ''
      const errMsg = draft.mode !== 'edit' && !/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) ? tr('席位 ID 须为小写字母、数字或连字符（如 legal）。', 'Seat ID must use lowercase letters, digits, or hyphens.', lang)
        : draft.mode !== 'edit' && state.manifest.seats.some(s => s.id === sid) ? tr(`席位 ID「${sid}」已存在，请更换。`, `Seat ID "${sid}" already exists.`, lang)
          : dname === '' ? tr('请填写席位显示名称。', 'Display name is required.', lang)
            : draft.mode === 'edit' && role === '' ? tr('请填写席位职责简介。', 'Role summary is required.', lang)
              : !/^#[0-9a-fA-F]{3,8}$/u.test(color) ? tr('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).', lang)
                : pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir) ? tr('授权目录须为绝对路径或 ~/ 开头。', 'Authorized directory must start with / or ~/.', lang) : undefined
      if (errMsg !== undefined) { setNotice({ text: errMsg, tone: 'err' }); return }
      const authorizedDirs = pendingDir !== '' && !draft.authorizedDirs.some(d => d.path === pendingDir && d.mode === newDirMode) ? [...draft.authorizedDirs, { path: pendingDir, mode: newDirMode, ...(newDirClass !== 'confidential' ? { classification: newDirClass } : {}) }] : draft.authorizedDirs, canConsult = draft.canConsultText.split(',').map(s => s.trim()).filter(Boolean), skills = draft.skillsText.split(',').map(s => s.trim()).filter(Boolean), routing = draft.whenToConsult.trim() !== '' ? { whenToConsult: draft.whenToConsult.trim() } : undefined, capabilities = { tools: { fsMode: draft.fsMode }, skills: { mode: draft.skillMode }, ...(draft.reasoningEffort !== 'inherit' ? { modelProfile: { reasoningEffort: draft.reasoningEffort } } : {}) }
      const payload = draft.mode === 'clone' ? { action: 'clone', sourceSeatId: draft.sourceSeatId, id: sid, displayName: dname, roleSummary: role, badge, color } : { action: draft.mode === 'edit' ? 'update' : 'create', [draft.mode === 'edit' ? 'seatId' : 'id']: sid, displayName: dname, roleSummary: role, preset: draft.preset, clearance: draft.clearance, badge, color, canDispatch: draft.canDispatch, canConsult, skills, ...(routing ? { routing } : {}), capabilities, authorizedDirs }
      savingRef.current = true; clearErr(); setSaving(true); void store.mutateSeat(payload).then(res => { openDraft(undefined); const m = res.rotated === true ? tr('席位已保存，已自动开启新篇章并迁移日程以切换能力档位。', 'Seat saved; rotated to a fresh session for the new tier.', lang) : tr('席位已保存。', 'Seat saved.', lang); setNotice({ text: m, tone: 'ok' }); showCabinetToast(m, { tone: 'success' }) }, (e: unknown) => setNotice({ text: fmtSeatErr(e, lang), tone: 'err' })).finally(() => { savingRef.current = false; setSaving(false) })
    }
    const fileKeys = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md', ...state.manifest.seats.flatMap(s => [`advisors/${s.id}/SOUL.md`, `advisors/${s.id}/MEMORY.md`])], pendingConflicts = state.conflicts.filter(c => c.status === 'pending'), enabledSeats = state.manifest.seats.filter(s => !s.disabled && s.currentSessionId !== undefined), primarySeat = findPrimarySeat(state), allBlank = enabledSeats.length > 0 && state.seatBlankById !== undefined && enabledSeats.every(s => state.seatBlankById?.[s.id] === true)
    const memLines = fileText === '' ? 0 : fileText.split(/\r?\n/u).length, isMem = fileKey.endsWith('MEMORY.md'), isRelocating = state.relocate?.state === 'relocating', relocateDone = state.relocate?.state === 'done' || state.relocatedAt !== undefined, relocWarns = state.relocate?.state === 'done' ? deskWarnText(state.relocate, lang) : []
    const relocateNotice: Notice | undefined = isRelocating ? { text: tr('正在并行整理记忆并原子切换工作台，请稍候…', 'Consolidating memory and relocating desk atomically…', lang), tone: 'warn' } : (tab === 'seats' && state.relocate?.state === 'done' ? (() => { const moved = state.relocate?.migratedFiles, skipped = state.relocate?.skippedConflicts; const detail = moved !== undefined ? tr(`已迁入 ${String(moved)} 个文件${skipped !== undefined && skipped > 0 ? `，${String(skipped)} 项冲突保留原样` : ''}；旧工作台原样保留。`, `Moved ${String(moved)} file(s)${skipped !== undefined && skipped > 0 ? `, kept ${String(skipped)} conflict(s) as-is` : ''}; the old desk is kept intact.`, lang) : tr('工作台已搬家，旧工作台原样保留。', 'Desk relocated; the old desk is kept intact.', lang); return relocWarns.length > 0 ? { text: `${tr('工作台已 6 步无损搬家', 'Desk relocated safely', lang)}：${relocWarns.join('；')} · ${detail}`, tone: 'warn' } : { text: `${tr('工作台已 6 步无损搬家', 'Desk relocated safely', lang)}：${detail}`, tone: 'ok' } })() : undefined)
    const banner: Notice | undefined = isRelocating ? relocateNotice : ((state.error ? { text: fmtErr(state.error, lang), tone: 'err' } : undefined) ?? notice ?? relocateNotice), dismissNotice = (): void => { clearErr(); if (!isRelocating) store.clearRelocateFeedback() }
    const guardDirty = (zh: string, en: string, proceed: () => void): void => !fileDirty ? proceed() : setConfirmDlg({ title: tr('放弃未保存的修改？', 'Discard unsaved edits?', lang), desc: tr(zh, en, lang), onConfirm: () => { panelDrafts.files.delete(fileKeyRef.current); setConfirmDlg(undefined); proceed() } })
    const runConflict = (work: () => Promise<unknown>): void => { if (!conflictBusyRef.current) { conflictBusyRef.current = true; setConflictBusy(true); void work().finally(() => { conflictBusyRef.current = false; setConflictBusy(false) }) } }
    const doAcceptConflict = (c: { readonly id: string; readonly targetFile: string }, okOverwrite: boolean): void => {
      if (conflictBusyRef.current) return; const fb = fileKeys.includes(c.targetFile.trim()) ? c.targetFile.trim() : 'shared/MEMORY.md'; clearErr()
      runConflict(() => store.resolveConflict(c.id, 'accept_proposed').then(async res => {
        const k = res?.writtenFileKey ?? fb
        if (fileKeyRef.current === k) {
          if (fileDirtyRef.current && !okOverwrite) { setNotice({ text: tr('已采纳新观察落盘，当前编辑器保留未保存改动（请手动保存或切换文件刷新）。', 'Accepted to disk; kept your unsaved editor edits.', lang), tone: 'warn' }); return }
          applyFile(k, await store.readFile(k), true)
        }
        const m = tr('已采纳新观察。', 'Accepted proposed.', lang); setNotice({ text: m, tone: 'ok' }); showCabinetToast(m, { tone: 'success' })
      }, (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' })))
    }
    const acceptConflict = (c: { readonly id: string; readonly targetFile: string; readonly untrusted?: boolean }): void => {
      if (c.untrusted === true) { setNotice({ text: tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang), tone: 'warn' }); return }
      const fb = fileKeys.includes(c.targetFile.trim()) ? c.targetFile.trim() : 'shared/MEMORY.md'
      if (fileKeyRef.current === fb && fileDirty) guardDirty('当前文件有未保存的修改，采纳新观察将用磁盘最新内容刷新编辑器并放弃未保存改动，是否继续？', 'Discard unsaved edits in this file and accept the proposed claim?', () => doAcceptConflict(c, true)); else doAcceptConflict(c, false)
    }

    const tabs = [['seats', tr('席位与工作台', 'Seats & Desk', lang)], ['brain', tr('原始档案编辑', 'Raw Files', lang)], ['audit', tr('审计流水', 'Audit', lang)]] as const
    const subTabBtns = tabs.filter(([k]) => k !== 'seats').map(([k, label]) => NButton({ key: k, variant: tab === k ? 'primary' : 'outline', size: 'sm', 'data-testid': `dsha-cab-tab-${k}`, onClick: () => switchTab(k), children: label } as never))
    const sealText = (preset: CabinetPresetId): string => preset === 'cabinet-sealed' ? tr('离线核算 · 断网隔离', 'Offline · Sealed', lang) : preset === 'cabinet-external' ? tr('公网查证 · 外联隔离', 'Public Web · Isolated', lang) : tr('综合协调 · 主控席', 'General · Coordinator', lang)
    const switchTab = (k: 'seats' | 'brain' | 'audit'): void => {
      if (k === tab) return
      const go = (): void => { setTab(k); clearErr(); if (!isRelocating) store.clearRelocateFeedback(); if (k !== 'seats') void store.refresh() }
      if (tab === 'brain') guardDirty('当前档案有未保存的修改，切换页签将放弃改动，是否继续？', 'Discard unsaved file edits and switch tab?', go); else go()
    }

    const renderSeatCard = (seat: SeatSpec) => {
      const isBlank = state.seatBlankById?.[seat.id] === true, isRot = state.rotatingSeatId === seat.id, isPri = primarySeat?.id === seat.id, isOpening = openingSeatId === seat.id, isRun = isSeatRunning(state, seat.id)
      const statusNode = seat.disabled ? NTag({ tone: 'quiet', children: tr('已停用', 'Off', lang) })
        : isRun ? NTag({ tone: 'info', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, NStateDot({ state: 'ongoing', size: 11 }), NTextShimmer({ active: true, children: tr('执行中', 'Running', lang) })) })
          : NTag({ tone: (isPri || !isBlank) ? 'success' : 'neutral', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, NStateDot({ state: isPri || !isBlank ? 'done' : 'idle', size: 7 }), isPri ? tr('主入口', 'Primary', lang) : isBlank ? tr('按需唤醒', 'Standby', lang) : tr('就绪', 'Ready', lang)) })
      const menuItems = [...(!seat.disabled && seat.currentSessionId ? [{ id: 'rotate', label: isRot ? tr('轮转中…', 'Rotating…', lang) : tr('开启新篇章', 'New chapter', lang), disabled: isRot }] : []), { id: 'edit', label: tr('编辑席位', 'Edit seat', lang) }, { id: 'clone', label: tr('安全克隆', 'Clone seat', lang) }, ...(!isPri || seat.disabled ? [{ id: 'toggle', label: seat.disabled ? tr('启用席位', 'Enable', lang) : tr('停用席位', 'Disable', lang), danger: !seat.disabled }] : [])]
      const onMenuSelect = (id: string): void => {
        setOpenMenuSeatId(undefined)
        if (id === 'rotate') runAction(store.mutateSeat({ action: 'rotate', seatId: seat.id }), tr('已开启新篇章。', 'Rotated.', lang))
        else if (id === 'edit') openDraft({ mode: 'edit', id: seat.id, displayName: seat.displayName, roleSummary: seat.roleSummary, preset: seat.preset, clearance: seat.clearance, badge: seat.badge, color: seat.color, canDispatch: seat.canDispatch, canConsultText: seat.canConsult.join(', '), whenToConsult: seat.routing?.whenToConsult ?? '', skillsText: seat.skills.join(', '), skillMode: seat.capabilities?.skills?.mode ?? 'scoped', fsMode: seat.capabilities?.tools?.fsMode ?? 'read-write', reasoningEffort: seat.capabilities?.modelProfile?.reasoningEffort ?? 'inherit', authorizedDirs: [...seat.authorizedDirs] })
        else if (id === 'clone') openDraft({ mode: 'clone', sourceSeatId: seat.id, id: `${seat.id}-copy`, displayName: `${seat.displayName} ${tr('(副本)', '(Copy)', lang)}`, roleSummary: seat.roleSummary, preset: seat.preset, clearance: seat.clearance, badge: seat.badge, color: seat.color, canDispatch: false, canConsultText: '', whenToConsult: seat.routing?.whenToConsult ?? '', skillsText: seat.skills.join(', '), skillMode: seat.capabilities?.skills?.mode ?? 'scoped', fsMode: seat.capabilities?.tools?.fsMode ?? 'read-write', reasoningEffort: seat.capabilities?.modelProfile?.reasoningEffort ?? 'inherit', authorizedDirs: [] })
        else if (id === 'toggle') runAction(store.mutateSeat({ action: 'toggle-disabled', seatId: seat.id }), tr('状态已更新。', 'Updated.', lang))
      }
      return ce('div', { key: seat.id, className: 'dsha-cab-card', 'data-testid': `dsha-seat-card-${seat.id}`, style: seat.disabled ? { opacity: 0.55 } : undefined },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', alignItems: 'flex-start' } },
          ce('div', { className: 'dsha-cab-row', style: { flex: '1', minWidth: '0', flexWrap: 'nowrap' } },
            ce('span', { className: `dsha-seat-dot${isRun ? ' running' : ''}`, style: { background: seat.color || 'var(--dsha-accent)' } }, seatBadge(seat.badge, seat.displayName)),
            ce('strong', { style: { minWidth: '0', overflowWrap: 'anywhere', fontWeight: 500 } }, seat.displayName), statusNode),
          NTag({ tone: seat.preset === 'cabinet-sealed' ? 'success' : seat.preset === 'cabinet-external' ? 'warning' : 'outline', children: sealText(seat.preset) })),
        ce('div', { className: 'dsha-view-muted' }, seat.roleSummary),
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', marginTop: 'auto', paddingTop: '4px' } },
          ce('span', { style: { fontSize: '11.5px', color: 'var(--dsw-alias-label-tertiary)' } }, `${clearanceLabel(seat.clearance, lang)} · ${tr(`${String(state.knowledgeBySeat?.[seat.id]?.length ?? 0)} 知识库`, `${String(state.knowledgeBySeat?.[seat.id]?.length ?? 0)} KB`, lang)} · ${tr(`授权 ${String(seat.authorizedDirs.length)} 目录`, `${String(seat.authorizedDirs.length)} dirs`, lang)} · ${tr(`${String(state.schedulesBySeat[seat.id]?.length ?? 0)} 项日程`, `${String(state.schedulesBySeat[seat.id]?.length ?? 0)} sched`, lang)}`),
          ce('div', { className: 'dsha-cab-row', style: { gap: '6px' } },
            !seat.disabled ? NButton({ variant: 'primary', size: 'sm', disabled: isOpening, 'aria-busy': isOpening, 'data-testid': `dsha-seat-open-${seat.id}`, onClick: () => openDirect(seat), children: isOpening ? tr('打开中…', 'Opening…', lang) : isPri ? (isBlank ? tr('发起首轮对话', 'Start first chat', lang) : tr('回到主场对话', 'Open Home Chat', lang)) : tr('1v1 直连', '1v1 Direct', lang) }) : null,
            NMenu({ open: openMenuSeatId === seat.id, align: 'end', side: 'bottom', portal: true, items: menuItems, 'data-testid': `dsha-seat-more-${seat.id}`, onSelect: onMenuSelect, onClose: () => setOpenMenuSeatId(undefined), anchor: NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('更多操作', 'More actions', lang), 'aria-expanded': openMenuSeatId === seat.id, title: tr('更多操作', 'More actions', lang), onClick: () => setOpenMenuSeatId(prev => (prev === seat.id ? undefined : seat.id)), children: NIcon('Ellipsis', 15) }) }))))
    }

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-cabinet-panel', 'aria-label': tr('我的幕僚', 'My Team', lang) },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            ce('div', undefined, ce('h1', undefined, tr('我的幕僚', 'My Team', lang)), ce('p', { className: 'dsha-page-sub' }, tr('主理人统筹全局，专业幕僚按物理三档独立隔离并支持 1v1 直连。', 'Chief of Staff coordinates; isolated specialists run in sealed or external tiers.', lang))),
            ce('div', { className: 'dsha-cab-row' },
              tab !== 'seats' ? NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-cab-tab-seats', onClick: () => switchTab('seats'), children: tr('← 返回幕僚画廊', '← Back to Team', lang) }) : null,
              tab !== 'seats' ? subTabBtns : null,
              tab === 'seats' ? NButton({ variant: 'primary', size: 'sm', icon: NIcon('Plus', 13), 'data-testid': 'dsha-seat-add', onClick: () => openDraft(BLANK_DRAFT()), children: tr('新增专席', 'Add Seat', lang) }) : null,
              NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('刷新', 'Refresh', lang), title: tr('刷新', 'Refresh', lang), onClick: () => { clearErr(); void store.refresh() }, children: NIcon('Refresh', 14) }))),

          banner ? ce('div', { className: `dsha-cab-notice ${banner.tone}`, 'data-testid': 'dsha-cab-notice' }, ce('span', undefined, banner.text), !isRelocating ? NButton({ variant: 'ghost', size: 'sm', 'data-testid': 'dsha-cab-notice-close', 'aria-label': tr('关闭提示', 'Dismiss', lang), onClick: dismissNotice, children: NIcon('Close', 12) }) : null) : null,

          tab === 'seats' ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
            allBlank ? ce('div', { className: 'dsha-cab-warn', 'data-testid': 'dsha-day0-guide' }, tr('提示：日常仅需在左栏与唯一主理人对话；后台专业幕僚默认按需唤醒，也可在此点「1v1 直连」直接进入隔离专席。', 'Tip: Chat with your primary Personal Agent daily; isolated background specialists wake on demand or via 1v1 Direct below.', lang)) : null,
            draft !== undefined ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-seat-form' },
              ce('strong', undefined, (() => { const srcName = state.manifest.seats.find(s => s.id === draft.sourceSeatId)?.displayName ?? draft.sourceSeatId ?? ''; return draft.mode === 'clone' ? tr(`安全克隆席位（源席位：${srcName}）`, `Safe Clone Seat (${srcName})`, lang) : draft.mode === 'edit' ? tr(`编辑席位：${draft.id}`, `Edit Seat: ${draft.id}`, lang) : tr('新增幕僚席位', 'New Advisor Seat', lang) })()),
              draft.mode === 'clone' ? ce('div', { className: 'dsha-cab-diff' }, ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, tr('克隆继承项', 'Inherited', lang)), ce('div', undefined, tr('工作档位与密级、SOUL.md 人格模板、技能列表', 'Preset tier, clearance, SOUL.md & skills', lang))), ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, tr('强制剥离项', 'Stripped for safety', lang)), ce('div', undefined, tr(`advisors/${draft.sourceSeatId ?? ''}/MEMORY.md、授权目录、旧会话与定时日程`, 'Private MEMORY.md, authorized dirs, old sessions & schedules', lang)))) : null,
              ce('div', { className: 'dsha-cab-row' },
                field(
                  tr('显示名', 'Display name', lang),
                  ce('input', {
                    className: 'dsha-cab-in',
                    style: { width: '165px' },
                    'data-testid': 'dsha-seat-display-name',
                    placeholder: tr('法务顾问', 'Legal Counsel', lang),
                    value: draft.displayName,
                    onChange: onVal(v => setDraft({ ...draft, displayName: v })),
                  }),
                ),
                field(
                  tr('职责简介', 'Role summary', lang),
                  ce('input', {
                    className: 'dsha-cab-in',
                    style: { width: '100%', boxSizing: 'border-box' },
                    'data-testid': 'dsha-seat-role-summary',
                    placeholder: tr('一句说明职责与把关边界', 'Concise role summary', lang),
                    value: draft.roleSummary,
                    onChange: onVal(v => setDraft({ ...draft, roleSummary: v })),
                  }),
                  { flex: '1', minWidth: '200px' },
                ),
                draft.mode !== 'clone'
                  ? (() => {
                      const editingPrimary = draft.mode === 'edit' && primarySeat?.id === draft.id
                      const tierTitle = editingPrimary
                        ? tr('主入口席位须保持综合协调档', 'Primary seat stays on General tier', lang)
                        : undefined
                      return field(
                        tr('能力档位', 'Tier', lang),
                        ce(
                          'select',
                          {
                            className: 'dsha-cab-in',
                            'data-testid': 'dsha-seat-preset',
                            disabled: editingPrimary,
                            title: tierTitle,
                            value: draft.preset,
                            onChange: onVal(v => {
                              const p = v as CabinetPresetId
                              setDraft({
                                ...draft,
                                preset: p,
                                ...(p === 'cabinet-external' ? { clearance: 'internal' } : {}),
                                ...(p !== 'cabinet-general' ? { canDispatch: false } : {}),
                              })
                            }),
                          },
                          ...(['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const)
                            .map(p => opt(p, tierLabel(p, lang))),
                        ),
                      )
                    })()
                  : null),
              ce('details', { className: 'dsha-adv-details', 'data-testid': 'dsha-seat-form-advanced' },
                ce(
                  'summary',
                  { className: 'dsha-adv-summary' },
                  tr('高级安全与权限设置（ID、授权目录与密级）', 'Advanced permissions, folders & technical ID', lang),
                ),
                ce('div', { className: 'dsha-view-stack', style: { marginTop: '8px' } },
                  ce('div', { className: 'dsha-cab-row' },
                    ...([
                      ['id', 'dsha-seat-id', '席位 ID', 'Seat ID', '185px',
                        '留空自动生成（或填小写字母/-）', 'Auto if blank (a-z, 0-9, -)', draft.mode === 'edit'],
                      ['badge', 'dsha-seat-badge', '徽章', 'Badge', '56px', '幕', 'A', false],
                      ['color', 'dsha-seat-color', '色值', 'Color', '88px', '#0f766e', '#0f766e', false],
                    ] as const).map(([k, tid, zl, el, w, zp, ep, dis]) =>
                      field(
                        tr(zl, el, lang),
                        ce('input', {
                          key: k,
                          className: 'dsha-cab-in',
                          style: { width: w },
                          'data-testid': tid,
                          disabled: dis,
                          placeholder: tr(zp, ep, lang),
                          value: draft[k],
                          onChange: onVal(v => setDraft({ ...draft, [k]: v })),
                        }),
                      ),
                    )),
                  draft.mode !== 'clone'
                    ? (() => {
                        const editingPrimary = draft.mode === 'edit' && primarySeat?.id === draft.id
                        return ce('div', { className: 'dsha-cab-row' },
                          field(
                            tr('保密级别', 'Clearance', lang),
                            ce(
                              'select',
                              {
                                className: 'dsha-cab-in',
                                disabled: draft.preset === 'cabinet-external',
                                value: draft.clearance,
                                onChange: onVal(v => setDraft({ ...draft, clearance: v as ClearanceLevel })),
                              },
                              opt('internal', clearanceLabel('internal', lang)),
                              opt('confidential', clearanceLabel('confidential', lang)),
                            ),
                          ),
                          ce(
                            'label',
                            { className: 'dsha-cab-row', style: { fontSize: '12px', paddingTop: '14px' } },
                            ce('input', {
                              type: 'checkbox',
                              disabled: editingPrimary || draft.preset !== 'cabinet-general',
                              checked: draft.canDispatch,
                              onChange: (e: { target: { checked: boolean } }) =>
                                setDraft({ ...draft, canDispatch: e.target.checked }),
                            }),
                            tr('允许跨席调度', 'Can dispatch', lang),
                          ),
                          field(
                            tr('可咨询席位（逗号分隔）', 'Consultable seats', lang),
                            ce('input', {
                              className: 'dsha-cab-in',
                              style: { width: '100%', boxSizing: 'border-box' },
                              placeholder: tr('如 secretary, finance', 'e.g. secretary, finance', lang),
                              value: draft.canConsultText,
                              onChange: onVal(v => setDraft({ ...draft, canConsultText: v })),
                            }),
                            { flex: '1', minWidth: '180px' },
                          ),
                        )
                      })()
                    : null,
                  draft.mode !== 'clone'
                    ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                        ce('div', { className: 'dsha-cab-row' },
                          field(
                            tr('何时请托（路由提示）', 'When to consult', lang),
                            ce('input', {
                              className: 'dsha-cab-in',
                              style: { width: '100%', boxSizing: 'border-box' },
                              placeholder: tr('如：合同审查、风险条款核对', 'e.g. Contract review & risk clauses', lang),
                              value: draft.whenToConsult,
                              onChange: onVal(v => setDraft({ ...draft, whenToConsult: v })),
                            }),
                            { flex: '1', minWidth: '200px' },
                          ),
                          field(
                            tr('策展技能（逗号分隔）', 'Skills (comma-sep)', lang),
                            ce('input', {
                              className: 'dsha-cab-in',
                              style: { width: '100%', boxSizing: 'border-box' },
                              placeholder: 'work-delivery, market-sizing',
                              value: draft.skillsText,
                              onChange: onVal(v => setDraft({ ...draft, skillsText: v })),
                            }),
                            { flex: '1', minWidth: '180px' },
                          ),
                        ),
                        ce('div', { className: 'dsha-cab-row' },
                          field(
                            tr('技能范围', 'Skill scope', lang),
                            ce(
                              'select',
                              {
                                className: 'dsha-cab-in',
                                value: draft.skillMode,
                                onChange: onVal(v => setDraft({ ...draft, skillMode: v as 'scoped' | 'all' })),
                              },
                              opt('scoped', tr('仅本席技能（隔离）', 'Scoped (isolated)', lang)),
                              opt('all', tr('同档全部兼容技能', 'All tier-compatible', lang)),
                            ),
                          ),
                          field(
                            tr('文件写入', 'FS mode', lang),
                            ce(
                              'select',
                              {
                                className: 'dsha-cab-in',
                                value: draft.fsMode,
                                onChange: onVal(v => setDraft({ ...draft, fsMode: v as 'read-write' | 'read-only' })),
                              },
                              opt('read-write', tr('允许工作台读写', 'read-write', lang)),
                              opt('read-only', tr('只读（禁 write/edit）', 'read-only', lang)),
                            ),
                          ),
                          field(
                            tr('推理深度', 'Reasoning', lang),
                            ce(
                              'select',
                              {
                                className: 'dsha-cab-in',
                                value: draft.reasoningEffort,
                                onChange: onVal(v => setDraft({ ...draft, reasoningEffort: v as SeatReasoningEffort })),
                              },
                              ...(['inherit', 'off', 'low', 'medium', 'high', 'max'] as const).map(e => opt(e, e)),
                            ),
                          ),
                        ),
                        (draft.mode === 'edit' && (state.knowledgeBySeat?.[draft.id]?.length ?? 0) > 0)
                          ? ce('div', { className: 'dsha-cab-row', style: { flexWrap: 'wrap', gap: '4px' } },
                              ce('span', { className: 'dsha-reader-label' }, tr('已挂载知识库：', 'Knowledge:', lang)),
                              ...(state.knowledgeBySeat?.[draft.id] ?? []).map(k =>
                                NTag({
                                  key: k.id,
                                  tone: k.classification === 'confidential' ? 'warning' : 'outline',
                                  children: `${k.title} (${k.classification}/${String(k.docCount)})`,
                                } as never),
                              ),
                            )
                          : null,
                        ce('div', { className: 'dsha-reader-label' }, tr('显式授权业务目录', 'Authorized business directories', lang)),
                        ...draft.authorizedDirs.map((d, idx) =>
                          ce('div', { key: `${d.path}:${String(idx)}`, className: 'dsha-cab-row' },
                            ce(
                              'span',
                              { className: 'dsha-reader-mono', style: { fontSize: '11.5px' } },
                              `${d.path} [${d.mode === 'read-write' ? tr('读写', 'read-write', lang) : tr('只读', 'read', lang)} · ${d.classification ?? 'confidential'}]`,
                            ),
                            NButton({
                              variant: 'ghost',
                              size: 'sm',
                              onClick: () => setDraft({
                                ...draft,
                                authorizedDirs: draft.authorizedDirs.filter((_, i) => i !== idx),
                              }),
                              children: NIcon('Close', 12),
                            }),
                          ),
                        ),
                        ce('div', { className: 'dsha-cab-row' },
                          ce('input', {
                            className: 'dsha-cab-in',
                            style: { flex: 1 },
                            'data-testid': 'dsha-seat-dir-path',
                            placeholder: tr('输入目录路径（支持 ~/）或点选', '/path/to/folder', lang),
                            value: newDirPath,
                            onChange: onVal(setNewDirPath),
                          }),
                          ce(
                            'select',
                            {
                              className: 'dsha-cab-in',
                              value: newDirMode,
                              onChange: onVal(v => setNewDirMode(v as 'read' | 'read-write')),
                            },
                            opt('read', tr('只读', 'read', lang)),
                            opt('read-write', tr('读写', 'read-write', lang)),
                          ),
                          ce(
                            'select',
                            {
                              className: 'dsha-cab-in',
                              value: newDirClass,
                              onChange: onVal(v => setNewDirClass(v as KnowledgeClassification)),
                            },
                            ...(draft.preset !== 'cabinet-external'
                              ? [opt('confidential', tr('机密', 'confidential', lang))]
                              : []),
                            opt('internal', tr('内部', 'internal', lang)),
                            opt('public', tr('公开', 'public', lang)),
                          ),
                          NButton({
                            variant: 'outline',
                            size: 'sm',
                            'data-testid': 'dsha-seat-dir-pick',
                            disabled: picking,
                            onClick: () => pickDir('seat-dir', p => setNewDirPath(p)),
                            children: tr('选目录', 'Pick', lang),
                          }),
                          NButton({
                            variant: 'outline',
                            size: 'sm',
                            onClick: () => {
                              if (!newDirPath.trim()) return
                              const extra = newDirClass !== 'confidential' ? { classification: newDirClass } : {}
                              setDraft({
                                ...draft,
                                authorizedDirs: [
                                  ...draft.authorizedDirs,
                                  { path: newDirPath.trim(), mode: newDirMode, ...extra },
                                ],
                              })
                              setNewDirPath('')
                              if (browse?.target === 'seat-dir') setBrowse(undefined)
                            },
                            children: tr('添加', 'Add', lang),
                          }),
                        ),
                        renderDirBrowser('seat-dir', setNewDirPath, 'dsha-seat-dir-browser'),
                      )
                    : null)),
              ce('div', { className: 'dsha-cab-row' }, NButton({ variant: 'primary', size: 'sm', 'data-testid': 'dsha-seat-submit', disabled: saving, 'aria-busy': saving, onClick: submitDraft, children: saving ? tr('保存中…', 'Saving…', lang) : tr('保存', 'Save', lang) }), NButton({ variant: 'outline', size: 'sm', disabled: saving, onClick: () => openDraft(undefined), children: tr('取消', 'Cancel', lang) }))) : null,
            ce('div', { className: 'dsha-cab-grid' }, ...state.manifest.seats.map(renderSeatCard)),
            ce('details', { className: 'dsha-cab-card dsha-adv-details', 'data-testid': 'dsha-desk-advanced', open: isRelocating || relocateDone || browse?.target === 'desk' },
              ce('summary', { className: 'dsha-adv-summary' }, tr('高级设置、原始档案与安全审计', 'Advanced: Desk relocation, raw files & audit', lang)),
              ce('div', { className: 'dsha-cab-row', style: { marginTop: '10px' } }, ...subTabBtns),
              ce('div', { className: 'dsha-cab-row', style: { marginTop: '10px' } },
                ce('input', { className: 'dsha-cab-in', style: { flex: 1, minWidth: '220px' }, disabled: isRelocating, 'data-testid': 'dsha-desk-input', value: deskInput, onChange: onVal(setDeskInput) }),
                NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-desk-pick', disabled: picking || isRelocating, onClick: () => pickDir('desk', setDeskInput), children: picking ? tr('选择中…', 'Picking…', lang) : tr('选择目录', 'Pick dir', lang) }),
                NButton({ variant: 'outline', size: 'sm', disabled: isRelocating, onClick: () => { store.clearRelocateFeedback(); void store.deskOp({ action: 'validate', deskDir: deskInput }).then(r => { const w = deskWarnText(r, lang); setNotice(!r.ok ? { text: deskErrText(r, lang), tone: 'err' } : w.length > 0 ? { text: w.join('；'), tone: 'warn' } : { text: tr('路径校验通过，干净可用。', 'Desk path valid.', lang), tone: 'ok' }) }, (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' })) }, children: tr('校验', 'Validate', lang) }),
                NButton({ variant: 'primary', size: 'sm', disabled: isRelocating, 'aria-busy': isRelocating, 'data-testid': 'dsha-desk-relocate', onClick: startRelocate, children: isRelocating ? tr('搬家中…', 'Relocating…', lang) : tr('切换并搬家', 'Relocate', lang) })),
              isRelocating ? ce('div', { className: 'dsha-cab-row', 'data-testid': 'dsha-relocate-busy' }, NTag({ tone: 'warning', children: tr('正在整理记忆并原子切换全部席位…', 'Consolidating & relocating all seats…', lang) })) : null,
              (!isRelocating && relocateDone) ? ce('div', { className: 'dsha-cab-row', 'data-testid': 'dsha-relocate-steps' }, ...RELOCATE_STEPS(lang).map(st => NTag({ key: st, tone: 'success', children: `✓ ${st}` } as never))) : null,
              renderDirBrowser('desk', setDeskInput, 'dsha-dir-browser'))) : null,

          tab === 'brain' ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
            ce('div', { className: 'dsha-cab-card' },
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('div', { className: 'dsha-cab-row' }, ce('select', { className: 'dsha-cab-in', 'data-testid': 'dsha-file-select', value: fileKey, onChange: onVal(nextK => guardDirty('当前文件有未保存的修改，切换将放弃改动，是否继续？', 'Discard unsaved edits and switch file?', () => { setNotice(undefined); setFileKey(nextK) })) }, ...fileKeys.map(k => opt(k, k))), isMem ? NTag({ 'data-testid': 'dsha-mem-line-count', tone: memLines > 200 ? 'danger' : memLines > 180 ? 'warning' : 'success', children: `${String(memLines)} / 200 ${tr('行', 'lines', lang)}` }) : null, fileDirty ? NTag({ 'data-testid': 'dsha-file-dirty', tone: 'warning', children: tr('未保存', 'Unsaved', lang) }) : null),
                NButton({ variant: 'primary', size: 'sm', 'data-testid': 'dsha-file-save', disabled: !fileReady || saving, onClick: () => { if (!fileReady) return; const saveKey = fileKey, saveContent = fileText; runAction(store.saveFile(saveKey, saveContent, savedSha).then(async () => { const r = await store.readFile(saveKey).catch(() => undefined); if (fileKeyRef.current === saveKey) applyFile(saveKey, { content: saveContent, ...(r?.sha256 ? { sha256: r.sha256 } : {}) }, false); else panelDrafts.files.delete(saveKey) }), tr('文件已保存。', 'File saved.', lang)) }, children: tr('保存文件', 'Save File', lang) })),
              ce('textarea', { className: 'dsha-cab-ta', 'data-testid': 'dsha-file-editor', disabled: !fileReady, value: fileText, onChange: onVal(onEditFile) })),
            ce('div', { className: 'dsha-cab-card' },
              ce('strong', undefined, tr(`记忆冲突冻结队列（${String(pendingConflicts.length)} 待裁决）`, `Frozen Memory Conflicts (${String(pendingConflicts.length)} pending)`, lang)),
              pendingConflicts.length === 0 ? ce('div', { className: 'dsha-view-muted' }, tr('当前无待裁决冲突。', 'No pending conflicts.', lang))
                : ce('div', { className: 'dsha-view-stack' }, ...pendingConflicts.map(c => {
                  const srcName = state.manifest.seats.find(s => s.currentSessionId === c.sourceSessionId)?.displayName
                  return renderConflictDiffCard(c, { testIdPrefix: 'dsha-conflict', busy: conflictBusy, lang, hideDefaultUntrustedTag: true, keepLabel: tr('保留原结论', 'Keep existing', lang), acceptLabel: tr('采纳新观察', 'Accept proposed', lang), metaRow: ce('div', { className: 'dsha-cab-row', style: { fontSize: '12px' } }, ce('span', { className: 'dsha-reader-mono' }, c.targetFile), srcName ? NTag({ tone: 'neutral', children: srcName }) : null, c.untrusted ? NTag({ tone: 'warning', children: tr('外部/不可信来源', 'Untrusted source', lang) }) : null), onKeep: () => runConflict(() => store.resolveConflict(c.id, 'keep_existing').then(() => { const m = tr('已保留原结论。', 'Kept existing.', lang); setNotice({ text: m, tone: 'ok' }); showCabinetToast(m, { tone: 'success' }) }, (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' }))), onAccept: () => acceptConflict(c) })
                })))) : null,

          tab === 'audit' ? ce('div', { className: 'dsha-cab-card' },
            ce('strong', undefined, tr('Lite-IFC 审批与隔离审计流水（只读）', 'Lite-IFC Audit Log (read-only)', lang)),
            state.auditTail.length === 0 ? ce('div', { className: 'dsha-view-muted' }, tr('暂无审批记录。', 'No audit entries yet.', lang))
              : ce('div', { className: 'dsha-audit-wrap', 'data-testid': 'dsha-audit-wrap' }, ce('table', { className: 'dsha-audit-tbl' },
                ce('thead', undefined, ce('tr', undefined, ...[tr('时间', 'Time', lang), tr('类型 / 结果', 'Type / Outcome', lang), tr('席位', 'Seat', lang), tr('工具', 'Tool', lang), tr('详情', 'Detail', lang)].map(h => ce('th', undefined, h)))),
                ce('tbody', undefined, ...state.auditTail.slice().reverse().map((e, i) => ce('tr', { key: String(i) }, ...[ce('td', { className: 'dsha-reader-mono' }, fmtTime(e.timestamp)), ce('td', undefined, NTag({ tone: auditTone(e.outcome), children: `${e.kind}/${e.outcome}` })), ce('td', { className: 'dsha-reader-mono' }, e.seatId), ce('td', { className: 'dsha-reader-mono' }, e.toolName), ce('td', undefined, e.detail)])))))) : null)),

      NModal({ open: confirmDlg !== undefined, title: confirmDlg?.title ?? '', description: confirmDlg?.desc, closeLabel: tr('关闭', 'Close', lang), onClose: () => setConfirmDlg(undefined), footer: ce('div', { className: 'dsha-cab-row' }, NButton({ variant: 'outline', size: 'sm', onClick: () => setConfirmDlg(undefined), children: tr('继续编辑', 'Keep editing', lang) }), NButton({ variant: 'primary', size: 'sm', onClick: () => confirmDlg?.onConfirm(), children: tr('放弃修改', 'Discard', lang) })) }))
  }
}

export function maybeFocusPrimaryOnDay0(ctx: ClientContext, store: CabinetClientStore, signal?: AbortSignal): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = (): void => { if (timer !== undefined) { clearTimeout(timer); timer = undefined } }
  if (signal?.aborted) return stop
  const st = store.getSnapshot(), sid = findPrimarySeat(st)?.currentSessionId
  if (sid === undefined || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return stop
  const mounted = ctx.sidebarRight?.mounted?.getSnapshot()
  if (mounted !== undefined) {
    const known = st.manifest.seats.some(s => s.currentSessionId === mounted) || (st.matters ?? []).some(m => m.sessionId === mounted) || (st.primaryTopicSessionIds ?? []).includes(mounted)
    const blank = readOptionalService<ClientContext['sessions']>(ctx, 'sessions')?.list?.getSnapshot().byId?.[mounted]?.blank
    if (known || blank !== true) return stop
  }
  const shouldOpen = (): boolean => {
    if (signal?.aborted || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return false
    const cur = ctx.sidebarRight?.mounted?.getSnapshot()
    if (cur === undefined) return true
    return readOptionalService<ClientContext['sessions']>(ctx, 'sessions')?.list?.getSnapshot().byId?.[cur]?.blank === true
  }
  try { ctx.uiWorkspace?.openSession(sid) } catch (firstErr) { timer = setTimeout(() => { timer = undefined; try { if (shouldOpen()) ctx.uiWorkspace?.openSession(sid) } catch (retryErr) { store.setError(retryErr instanceof Error ? retryErr.message : String(firstErr)) } }, 450) }
  return stop
}
export function registerCabinetPanel(ctx: ClientContext, store: CabinetClientStore): void { resetCabinetPanelDrafts(); registerNavPanel(ctx, CABINET_PANEL_ID, createCabinetPanel(ctx, store), 'cabinet-client: panel & nav') }
