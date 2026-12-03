/** Native `sidebar.panellist` + `main[key='cabinet']` Cabinet Room panel (DSH 960px page, native Menu, StateDot/TextShimmer, Modal confirm, PresentedFileCard deliverables). */
import type { AuthorizedDir, CabinetPresetId, ClearanceLevel, SeatSpec } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { renderDeliverableCard } from './chrome/cards'
import type { ClientContext, DirectoryListingView } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, NDiffBlock, NIcon, NMenu, NModal, NStateDot, NTag, NTextShimmer, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'
import { clearanceLabel, seatBadge, tierLabel } from './sidebar-slots'

function deskErrText(r: { readonly error?: string; readonly errorCode?: string }, lang: 'zh' | 'en'): string {
  if (lang === 'en') return r.error ?? 'Invalid desk path.'
  if (r.errorCode === 'empty_or_relative') return '请输入有效的绝对路径（支持 ~/ 开头）。'
  if (r.errorCode === 'forbidden_root') return /plugin package/i.test(r.error ?? '') ? '不能将包含插件源码的目录设为工作台，请改选独立干净目录。' : /sessions directory/i.test(r.error ?? '') ? '禁止将 DSH 会话目录设为工作台，请改选独立干净目录。' : '禁止将系统凭据目录（如 ~/.ssh）设为工作台，请改选独立干净目录。'
  return r.errorCode === 'root_home' ? '不能直接把家目录或 DSH 根目录设为工作台，请选择子目录。' : (r.error ?? '工作台路径无效。')
}
const deskWarnText = (r: { readonly warnings?: readonly string[]; readonly warningCodes?: readonly string[] }, lang: 'zh' | 'en'): readonly string[] => (lang === 'en' || !r.warningCodes?.length) ? (r.warnings ?? []) : r.warningCodes.map(c => c === 'agents_md' ? '所选目录含 AGENTS.md，工程指令可能影响幕僚行为' : '所选目录含 .git 仓库，建议改用独立干净子目录')
export const CABINET_PANEL_ID = 'cabinet'
export function CabinetPanelIcon({ size = 16 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true }, ce('rect', { x: 2.5, y: 3, width: 15, height: 14, rx: 3, stroke: 'currentColor', strokeWidth: 1.4 }), ce('path', { d: 'M6.5 7.5h7M6.5 11h4.5M13.5 11v3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))
}

interface SeatDraft { mode: 'create' | 'edit' | 'clone'; sourceSeatId?: string; id: string; displayName: string; roleSummary: string; preset: CabinetPresetId; clearance: ClearanceLevel; badge: string; color: string; canDispatch: boolean; canConsultText: string; authorizedDirs: AuthorizedDir[] }
type Notice = { readonly text: string; readonly tone: 'ok' | 'warn' | 'err' }
const BLANK_DRAFT = (): SeatDraft => ({ mode: 'create', id: '', displayName: '', roleSummary: '', preset: 'cabinet-general', clearance: 'internal', badge: '幕', color: '#0f766e', canDispatch: false, canConsultText: '', authorizedDirs: [] })
const field = (label: string, child: ReturnType<typeof ce>, style?: Record<string, string>) => ce('label', { className: 'dsha-cab-lbl', style }, label, child)
const auditTone = (o: string): 'danger' | 'warning' | 'success' => /deny|denied|reject/i.test(o) ? 'danger' : /pending|frozen|unwound|ask/i.test(o) ? 'warning' : 'success'
const fmtTime = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso.slice(11, 19) : d.toLocaleTimeString([], { hour12: false }) }
const RELOCATE_STEPS = (lang: 'zh' | 'en'): readonly string[] => tr('1.校验目录,2.补齐骨架,3.新建会话,4.迁入日程,5.切换清单,6.归档旧台', '1.Validated,2.Scaffolded,3.New sessions,4.Migrated schedules,5.Switched manifest,6.Archived old', lang).split(',')

export function createCabinetPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetMainPanel() {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [tab, setTab] = useState<'seats' | 'brain' | 'deliverables' | 'audit'>('seats'), [notice, setNotice] = useState<Notice | undefined>(), [deskInput, setDeskInput] = useState(state.deskDir)
    const [browse, setBrowse] = useState<DirectoryListingView | undefined>(), [picking, setPicking] = useState(false), [draft, setDraft] = useState<SeatDraft | undefined>(), [newDirPath, setNewDirPath] = useState(''), [saving, setSaving] = useState(false), [newDirMode, setNewDirMode] = useState<'read' | 'read-write'>('read'), [openingSeatId, setOpeningSeatId] = useState<string | undefined>()
    const [openMenuSeatId, setOpenMenuSeatId] = useState<string | undefined>(), [confirmDlg, setConfirmDlg] = useState<{ readonly title: string; readonly desc: string; readonly onConfirm: () => void } | undefined>()
    const [fileKey, setFileKey] = useState('USER.md'), [fileText, setFileText] = useState(''), [savedText, setSavedText] = useState('')
    const fileDirty = fileText !== savedText, fileKeyRef = useRef(fileKey), fileDirtyRef = useRef(fileDirty), savingRef = useRef(false), openingRef = useRef<string | undefined>(undefined)
    fileKeyRef.current = fileKey; fileDirtyRef.current = fileDirty

    useEffect(() => { void store.refresh() }, [])
    useEffect(() => { if (state.deskDir) setDeskInput(state.deskDir) }, [state.deskDir])
    useEffect(() => { if (tab !== 'brain') return undefined; let off = false; void store.readFile(fileKey).then(r => { if (!off) { setFileText(r.content); setSavedText(r.content) } }, (e: unknown) => { if (!off) setNotice({ text: fmtErr(e, lang), tone: 'err' }) }); return () => { off = true } }, [tab, fileKey])

    const runAction = (work: Promise<unknown>, okMsg: string): void => { setNotice(undefined); store.setError(undefined); void work.then(() => { setNotice({ text: okMsg, tone: 'ok' }); showCabinetToast(okMsg, { tone: 'success' }) }, (e: unknown) => { const m = fmtErr(e, lang); setNotice({ text: m, tone: 'err' }); showCabinetToast(m, { tone: 'warning' }) }) }
    const browseErr = (e: unknown): void => setNotice({ text: /browse capability/i.test(String(e)) ? tr('未选择目录（当前环境不支持网页目录浏览，请在系统弹窗选择或直接填写路径）。', 'No directory chosen (in-browser listing unavailable here; enter path directly).', lang) : fmtErr(e, lang), tone: 'warn' })
    const browseDir = (): void => { ctx.uiWorkspace?.listDirectory?.(deskInput || undefined).then(setBrowse, browseErr) }
    const pickDir = (onPicked: (p: string) => void): void => { if (picking) return; const uiw = ctx.uiWorkspace; if (uiw?.pickDirectory !== undefined) { setPicking(true); void uiw.pickDirectory().then(p => { if (p) onPicked(p); else browseDir() }, browseDir).finally(() => setPicking(false)) } else browseDir() }
    const startRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      setNotice(undefined); store.setError(undefined); const layout = ctx.layout; let timer: ReturnType<typeof setTimeout> | undefined
      const keepPanel = (): void => { try { if (layout?.panelInfo.getSnapshot().activePanelId === null) layout.selectPanel(CABINET_PANEL_ID) } catch (e) { setNotice({ text: fmtErr(e, lang), tone: 'warn' }) } }
      const stopGuard = layout?.panelInfo?.subscribe?.(keepPanel)
      void store.deskOp({ action: 'relocate', deskDir: deskInput }).then(r => { if (!r.ok) { stopGuard?.(); setNotice({ text: deskErrText(r, lang), tone: 'err' }); return }; keepPanel(); if (stopGuard !== undefined) timer = setTimeout(stopGuard, 600) }, (e: unknown) => { if (timer !== undefined) clearTimeout(timer); stopGuard?.(); setNotice({ text: fmtErr(e, lang), tone: 'err' }) })
    }
    const openDraft = (next: SeatDraft | undefined): void => { setDraft(next); setNewDirPath(''); setNewDirMode('read'); setBrowse(undefined) }
    const openDirect = (seat: SeatSpec): void => { if (seat.currentSessionId !== undefined) { ctx.uiWorkspace?.openSession(seat.currentSessionId); return }; if (openingRef.current === seat.id) return; openingRef.current = seat.id; setOpeningSeatId(seat.id); setNotice(undefined); store.setError(undefined); void store.openSeatDirect(seat.id).then(sid => ctx.uiWorkspace?.openSession(sid), (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' })).finally(() => { if (openingRef.current === seat.id) openingRef.current = undefined; setOpeningSeatId(prev => prev === seat.id ? undefined : prev) }) }
    const submitDraft = (): void => {
      if (draft === undefined || savingRef.current) return
      const sid = draft.id.trim(), dname = draft.displayName.trim()
      if (draft.mode !== 'edit' && !/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid)) { setNotice({ text: tr('席位 ID 须为小写字母、数字或连字符（如 legal）。', 'Seat ID must use lowercase letters, digits, or hyphens.', lang), tone: 'err' }); return }
      if (draft.mode !== 'edit' && state.manifest.seats.some(s => s.id === sid)) { setNotice({ text: tr(`席位 ID「${sid}」已存在，请更换。`, `Seat ID "${sid}" already exists.`, lang), tone: 'err' }); return }
      if (dname === '') { setNotice({ text: tr('请填写席位显示名称。', 'Display name is required.', lang), tone: 'err' }); return }
      const canConsult = draft.canConsultText.split(',').map(s => s.trim()).filter(Boolean)
      const payload = draft.mode === 'clone' ? { action: 'clone', sourceSeatId: draft.sourceSeatId, id: sid, displayName: dname, roleSummary: draft.roleSummary, badge: draft.badge, color: draft.color } : { action: draft.mode === 'edit' ? 'update' : 'create', [draft.mode === 'edit' ? 'seatId' : 'id']: sid, displayName: dname, roleSummary: draft.roleSummary, preset: draft.preset, clearance: draft.clearance, badge: draft.badge, color: draft.color, canDispatch: draft.canDispatch, canConsult, authorizedDirs: draft.authorizedDirs }
      savingRef.current = true; setNotice(undefined); store.setError(undefined); setSaving(true); void store.mutateSeat(payload).then(res => { openDraft(undefined); const m = res.rotated === true ? tr('席位已保存，已自动开启新篇章并迁移日程以切换能力档位。', 'Seat saved; rotated to a fresh session for the new tier.', lang) : tr('席位已保存。', 'Seat saved.', lang); setNotice({ text: m, tone: 'ok' }); showCabinetToast(m, { tone: 'success' }) }, (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' })).finally(() => { savingRef.current = false; setSaving(false) })
    }

    const fileKeys = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md', ...state.manifest.seats.flatMap(s => [`advisors/${s.id}/SOUL.md`, `advisors/${s.id}/MEMORY.md`])]
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending'), enabledSeats = state.manifest.seats.filter(s => !s.disabled && s.currentSessionId !== undefined), primarySeat = findPrimarySeat(state)
    const allBlank = enabledSeats.length > 0 && state.seatBlankById !== undefined && enabledSeats.every(s => state.seatBlankById?.[s.id] === true)
    const memLines = fileText === '' ? 0 : fileText.split(/\r?\n/u).length, isMem = fileKey.endsWith('MEMORY.md'), isRelocating = state.relocate?.state === 'relocating', relocateDone = state.relocate?.state === 'done' || state.relocatedAt !== undefined
    const relocWarns = state.relocate?.state === 'done' ? deskWarnText(state.relocate, lang) : []
    const relocateNotice: Notice | undefined = isRelocating ? { text: tr('正在并行整理记忆并原子切换工作台，请稍候…', 'Consolidating memory and relocating desk atomically…', lang), tone: 'warn' } : (tab === 'seats' && state.relocate?.state === 'done' ? (relocWarns.length > 0 ? { text: `${tr('工作台已无损搬家', 'Desk relocated', lang)}：${relocWarns.join('；')}`, tone: 'warn' } : { text: tr('工作台已 6 步无损搬家，日程已保留。', 'Desk relocated safely.', lang), tone: 'ok' }) : undefined)
    const banner: Notice | undefined = isRelocating ? relocateNotice : ((state.error ? { text: fmtErr(state.error, lang), tone: 'err' } : undefined) ?? notice ?? relocateNotice)
    const dismissNotice = (): void => { setNotice(undefined); store.setError(undefined); if (!isRelocating) store.clearRelocateFeedback() }

    const guardDirty = (zh: string, en: string, proceed: () => void): void => {
      if (!fileDirty) { proceed(); return }
      setConfirmDlg({ title: tr('放弃未保存的修改？', 'Discard unsaved edits?', lang), desc: tr(zh, en, lang), onConfirm: () => { setConfirmDlg(undefined); proceed() } })
    }
    const doAcceptConflict = (c: { readonly id: string; readonly targetFile: string }, okOverwrite: boolean): void => {
      const fb = fileKeys.includes(c.targetFile.trim()) ? c.targetFile.trim() : 'shared/MEMORY.md'
      setNotice(undefined); store.setError(undefined)
      void store.resolveConflict(c.id, 'accept_proposed').then(async res => {
        const k = res?.writtenFileKey ?? fb
        if (fileKeyRef.current === k) {
          if (fileDirtyRef.current && !okOverwrite) { setNotice({ text: tr('已采纳新观察落盘，当前编辑器保留未保存改动（请手动保存或切换文件刷新）。', 'Accepted to disk; kept your unsaved editor edits.', lang), tone: 'warn' }); return }
          const latest = await store.readFile(k); if (fileKeyRef.current === k) { setFileText(latest.content); setSavedText(latest.content) }
        }
        const m = tr('已采纳新观察。', 'Accepted proposed.', lang); setNotice({ text: m, tone: 'ok' }); showCabinetToast(m, { tone: 'success' })
      }, (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' }))
    }
    const acceptConflict = (c: { readonly id: string; readonly targetFile: string; readonly untrusted?: boolean }): void => {
      if (c.untrusted === true) { setNotice({ text: tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang), tone: 'warn' }); return }
      const fb = fileKeys.includes(c.targetFile.trim()) ? c.targetFile.trim() : 'shared/MEMORY.md'
      if (fileKeyRef.current === fb && fileDirty) {
        guardDirty('当前文件有未保存的修改，采纳新观察将用磁盘最新内容刷新编辑器并放弃未保存改动，是否继续？', 'Discard unsaved edits in this file and accept the proposed claim?', () => doAcceptConflict(c, true))
        return
      }
      doAcceptConflict(c, false)
    }

    const tabs = [['seats', tr('席位与工作台', 'Seats & Desk', lang)], ['brain', tr(`档案与冲突 (${String(pendingConflicts.length)})`, `Files & Conflicts (${String(pendingConflicts.length)})`, lang)], ['deliverables', tr('交付物', 'Deliverables', lang)], ['audit', tr('审计流水', 'Audit', lang)]] as const
    const sealText = (preset: CabinetPresetId): string => preset === 'cabinet-sealed' ? tr('SEALED · 物理断网', 'SEALED · Offline', lang) : preset === 'cabinet-external' ? tr('EXT · 外联隔离', 'EXT · Isolated', lang) : tr('COORD · 综合协调', 'COORD · General', lang)
    const switchTab = (k: 'seats' | 'brain' | 'deliverables' | 'audit'): void => {
      const go = (): void => { setTab(k); setNotice(undefined); store.setError(undefined); if (!isRelocating) store.clearRelocateFeedback(); if (k !== 'seats') void store.refresh() }
      if (k !== tab && tab === 'brain') guardDirty('当前档案有未保存的修改，切换页签将放弃改动，是否继续？', 'Discard unsaved file edits and switch tab?', go)
      else go()
    }

    const renderSeatCard = (seat: SeatSpec) => {
      const isBlank = state.seatBlankById?.[seat.id] === true, isRot = state.rotatingSeatId === seat.id, isPri = primarySeat?.id === seat.id, isOpening = openingSeatId === seat.id
      const isRun = (state.activeDispatches ?? []).some(d => d.toSeatId === seat.id && (d.status === 'queued' || d.status === 'running'))
      const statusNode = seat.disabled
        ? NTag({ tone: 'quiet', children: tr('已停用', 'Off', lang) })
        : isRun
          ? NTag({ tone: 'info', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, NStateDot({ state: 'ongoing', size: 11 }), NTextShimmer({ active: true, children: tr('执行中', 'Running', lang) })) })
          : isPri
            ? NTag({ tone: 'success', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, NStateDot({ state: 'done', size: 7 }), tr('主入口', 'Primary', lang)) })
            : NTag({ tone: isBlank ? 'neutral' : 'success', children: ce('span', { className: 'dsha-cab-row', style: { gap: '4px' } }, NStateDot({ state: isBlank ? 'idle' : 'done', size: 7 }), isBlank ? tr('按需唤醒', 'Standby', lang) : tr('就绪', 'Ready', lang)) })
      const menuItems = [
        ...(!seat.disabled && seat.currentSessionId ? [{ id: 'rotate', label: isRot ? tr('轮转中…', 'Rotating…', lang) : tr('开启新篇章', 'New chapter', lang), disabled: isRot }] : []),
        { id: 'edit', label: tr('编辑席位', 'Edit seat', lang) },
        { id: 'clone', label: tr('安全克隆', 'Clone seat', lang) },
        ...(!isPri || seat.disabled ? [{ id: 'toggle', label: seat.disabled ? tr('启用席位', 'Enable', lang) : tr('停用席位', 'Disable', lang), danger: !seat.disabled }] : []),
      ]
      const onMenuSelect = (id: string): void => {
        setOpenMenuSeatId(undefined)
        if (id === 'rotate') runAction(store.mutateSeat({ action: 'rotate', seatId: seat.id }), tr('已开启新篇章。', 'Rotated.', lang))
        else if (id === 'edit') openDraft({ mode: 'edit', id: seat.id, displayName: seat.displayName, roleSummary: seat.roleSummary, preset: seat.preset, clearance: seat.clearance, badge: seat.badge, color: seat.color, canDispatch: seat.canDispatch, canConsultText: seat.canConsult.join(', '), authorizedDirs: [...seat.authorizedDirs] })
        else if (id === 'clone') openDraft({ mode: 'clone', sourceSeatId: seat.id, id: `${seat.id}-copy`, displayName: `${seat.displayName} ${tr('(副本)', '(Copy)', lang)}`, roleSummary: seat.roleSummary, preset: seat.preset, clearance: seat.clearance, badge: seat.badge, color: seat.color, canDispatch: false, canConsultText: '', authorizedDirs: [] })
        else if (id === 'toggle') runAction(store.mutateSeat({ action: 'toggle-disabled', seatId: seat.id }), tr('状态已更新。', 'Updated.', lang))
      }
      return ce('div', { key: seat.id, className: 'dsha-cab-card', 'data-testid': `dsha-seat-card-${seat.id}`, style: seat.disabled ? { opacity: 0.55 } : undefined },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', alignItems: 'flex-start' } },
          ce('div', { className: 'dsha-cab-row', style: { flex: '1', minWidth: '0', flexWrap: 'nowrap' } },
            ce('span', { className: `dsha-seat-dot${isRun ? ' running' : ''}`, style: { background: seat.color || 'var(--dsha-accent)' } }, seatBadge(seat.badge, seat.displayName)),
            ce('strong', { style: { minWidth: '0', overflowWrap: 'anywhere', fontWeight: 500 } }, seat.displayName),
            statusNode),
          NTag({ tone: seat.preset === 'cabinet-sealed' ? 'success' : seat.preset === 'cabinet-external' ? 'warning' : 'outline', children: sealText(seat.preset) })),
        ce('div', { className: 'dsha-view-muted' }, seat.roleSummary),
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', marginTop: 'auto', paddingTop: '4px' } },
          ce('span', { style: { fontSize: '11.5px', color: 'var(--dsw-alias-label-tertiary)' } }, `${clearanceLabel(seat.clearance, lang)} · ${tr(`授权 ${String(seat.authorizedDirs.length)} 目录`, `${String(seat.authorizedDirs.length)} dirs`, lang)} · ${tr(`${String(state.schedulesBySeat[seat.id]?.length ?? 0)} 项日程`, `${String(state.schedulesBySeat[seat.id]?.length ?? 0)} sched`, lang)}`),
          ce('div', { className: 'dsha-cab-row', style: { gap: '6px' } },
            !seat.disabled ? NButton({ variant: 'primary', size: 'sm', disabled: isOpening, 'aria-busy': isOpening, 'data-testid': `dsha-seat-open-${seat.id}`, onClick: () => openDirect(seat), children: isOpening ? tr('打开中…', 'Opening…', lang) : isPri ? (isBlank ? tr('发起首轮对话', 'Start first chat', lang) : tr('进入主对话', 'Open', lang)) : tr('1v1 直连', '1v1 Direct', lang) }) : null,
            NMenu({
              open: openMenuSeatId === seat.id, align: 'end', side: 'bottom', portal: true, items: menuItems,
              'data-testid': `dsha-seat-more-${seat.id}`,
              onSelect: onMenuSelect, onClose: () => setOpenMenuSeatId(undefined),
              anchor: NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('更多操作', 'More actions', lang), 'aria-expanded': openMenuSeatId === seat.id, title: tr('更多操作', 'More actions', lang), onClick: () => setOpenMenuSeatId(prev => (prev === seat.id ? undefined : seat.id)), children: NIcon('Ellipsis', 15) }),
            }))))
    }

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-cabinet-panel', 'aria-label': tr('我的幕僚', 'My Team', lang) },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            ce('div', undefined,
              ce('h1', undefined, tr('我的幕僚', 'My Team', lang)),
              ce('p', { className: 'dsha-page-sub' }, tr('主理人统筹全局，专业幕僚按物理三档独立隔离并支持 1v1 直连。', 'Chief of Staff coordinates; isolated specialists run in sealed or external tiers.', lang))),
            ce('div', { className: 'dsha-cab-row' },
              tab !== 'seats' ? NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-cab-tab-seats', onClick: () => switchTab('seats'), children: tr('← 返回幕僚画廊', '← Back to Team', lang) }) : null,
              tab !== 'seats' ? tabs.filter(([k]) => k !== 'seats').map(([k, label]) => NButton({ key: k, variant: tab === k ? 'primary' : 'outline', size: 'sm', 'data-testid': `dsha-cab-tab-${k}`, onClick: () => switchTab(k), children: label } as never)) : null,
              tab === 'seats' ? NButton({ variant: 'primary', size: 'sm', icon: NIcon('Plus', 13), 'data-testid': 'dsha-seat-add', onClick: () => openDraft(BLANK_DRAFT()), children: tr('新增专席', 'Add Seat', lang) }) : null,
              NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('刷新', 'Refresh', lang), title: tr('刷新', 'Refresh', lang), onClick: () => { setNotice(undefined); store.setError(undefined); void store.refresh() }, children: NIcon('Refresh', 14) }))),

          banner ? ce('div', { className: `dsha-cab-notice ${banner.tone}`, 'data-testid': 'dsha-cab-notice' }, ce('span', undefined, banner.text), !isRelocating ? NButton({ variant: 'ghost', size: 'sm', 'data-testid': 'dsha-cab-notice-close', 'aria-label': tr('关闭提示', 'Dismiss', lang), onClick: dismissNotice, children: NIcon('Close', 12) }) : null) : null,

          tab === 'seats' ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
            allBlank ? ce('div', { className: 'dsha-cab-warn', 'data-testid': 'dsha-day0-guide' }, tr('提示：日常仅需在左栏与唯一主理人对话；后台专业幕僚默认按需唤醒，也可在此点「1v1 直连」直接进入隔离专席。', 'Tip: Chat with your primary Personal Agent daily; isolated background specialists wake on demand or via 1v1 Direct below.', lang)) : null,
            draft !== undefined ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-seat-form' },
              ce('strong', undefined, (() => { const srcName = state.manifest.seats.find(s => s.id === draft.sourceSeatId)?.displayName ?? draft.sourceSeatId ?? ''; return draft.mode === 'clone' ? tr(`安全克隆席位（源席位：${srcName}）`, `Safe Clone Seat (${srcName})`, lang) : draft.mode === 'edit' ? tr(`编辑席位：${draft.id}`, `Edit Seat: ${draft.id}`, lang) : tr('新增幕僚席位', 'New Advisor Seat', lang) })()),
              draft.mode === 'clone' ? ce('div', { className: 'dsha-cab-diff' }, ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, tr('克隆继承项', 'Inherited', lang)), ce('div', undefined, tr('工作档位与密级、SOUL.md 人格模板、技能列表', 'Preset tier, clearance, SOUL.md & skills', lang))), ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, tr('强制剥离项', 'Stripped for safety', lang)), ce('div', undefined, tr(`advisors/${draft.sourceSeatId ?? ''}/MEMORY.md、授权目录、旧会话与定时日程`, 'Private MEMORY.md, authorized dirs, old sessions & schedules', lang)))) : null,
              ce('div', { className: 'dsha-cab-row' },
                field(tr('席位 ID', 'Seat ID', lang), ce('input', { className: 'dsha-cab-in', style: { width: '185px' }, disabled: draft.mode === 'edit', placeholder: tr('如 legal（小写字母/数字/-）', 'e.g. legal (a-z, 0-9, -)', lang), value: draft.id, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, id: e.target.value }) })),
                field(tr('显示名', 'Display name', lang), ce('input', { className: 'dsha-cab-in', style: { width: '150px' }, placeholder: tr('法务顾问', 'Legal Counsel', lang), value: draft.displayName, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, displayName: e.target.value }) })),
                field(tr('徽章', 'Badge', lang), ce('input', { className: 'dsha-cab-in', style: { width: '56px' }, placeholder: tr('幕', 'A', lang), value: draft.badge, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, badge: e.target.value }) })),
                field(tr('色值', 'Color', lang), ce('input', { className: 'dsha-cab-in', style: { width: '88px' }, placeholder: '#0f766e', value: draft.color, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, color: e.target.value }) }))),
              field(tr('职责简介', 'Role summary', lang), ce('input', { className: 'dsha-cab-in', style: { width: '100%', boxSizing: 'border-box' }, placeholder: tr('一句说明职责与把关边界', 'Concise role summary', lang), value: draft.roleSummary, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, roleSummary: e.target.value }) })),
              draft.mode !== 'clone' ? ce('div', { className: 'dsha-cab-row' },
                field(tr('能力档位', 'Tier', lang), ce('select', { className: 'dsha-cab-in', value: draft.preset, onChange: (e: { target: { value: string } }) => { const p = e.target.value as CabinetPresetId; setDraft({ ...draft, preset: p, ...(p === 'cabinet-external' ? { clearance: 'internal' } : {}), ...(p !== 'cabinet-general' ? { canDispatch: false } : {}) }) } }, ce('option', { value: 'cabinet-general' }, tierLabel('cabinet-general', lang)), ce('option', { value: 'cabinet-external' }, tierLabel('cabinet-external', lang)), ce('option', { value: 'cabinet-sealed' }, tierLabel('cabinet-sealed', lang)))),
                field(tr('保密级别', 'Clearance', lang), ce('select', { className: 'dsha-cab-in', disabled: draft.preset === 'cabinet-external', value: draft.clearance, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, clearance: e.target.value as ClearanceLevel }) }, ce('option', { value: 'internal' }, clearanceLabel('internal', lang)), ce('option', { value: 'confidential' }, clearanceLabel('confidential', lang)))),
                ce('label', { className: 'dsha-cab-row', style: { fontSize: '12px', paddingTop: '14px' } }, ce('input', { type: 'checkbox', disabled: draft.preset !== 'cabinet-general', checked: draft.canDispatch, onChange: (e: { target: { checked: boolean } }) => setDraft({ ...draft, canDispatch: e.target.checked }) }), tr('允许跨席调度', 'Can dispatch', lang)),
                field(tr('可咨询席位（逗号分隔）', 'Consultable seats', lang), ce('input', { className: 'dsha-cab-in', style: { width: '100%', boxSizing: 'border-box' }, placeholder: tr('如 secretary, finance', 'e.g. secretary, finance', lang), value: draft.canConsultText, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, canConsultText: e.target.value }) }), { flex: '1', minWidth: '180px' })) : null,
              draft.mode !== 'clone' ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                ce('div', { className: 'dsha-reader-label' }, tr('显式授权业务目录', 'Authorized business directories', lang)),
                ...draft.authorizedDirs.map((d, idx) => ce('div', { key: `${d.path}:${String(idx)}`, className: 'dsha-cab-row' }, ce('span', { className: 'dsha-reader-mono', style: { fontSize: '11.5px' } }, `${d.path} [${d.mode === 'read-write' ? tr('读写', 'read-write', lang) : tr('只读', 'read', lang)}]`), NButton({ variant: 'ghost', size: 'sm', onClick: () => setDraft({ ...draft, authorizedDirs: draft.authorizedDirs.filter((_, i) => i !== idx) }), children: NIcon('Close', 12) }))),
                ce('div', { className: 'dsha-cab-row' }, ce('input', { className: 'dsha-cab-in', style: { flex: 1 }, placeholder: tr('输入目录路径（支持 ~/）或点选', '/path/to/folder', lang), value: newDirPath, onChange: (e: { target: { value: string } }) => setNewDirPath(e.target.value) }), ce('select', { className: 'dsha-cab-in', value: newDirMode, onChange: (e: { target: { value: string } }) => setNewDirMode(e.target.value as 'read' | 'read-write') }, ce('option', { value: 'read' }, tr('只读', 'read', lang)), ce('option', { value: 'read-write' }, tr('读写', 'read-write', lang))), NButton({ variant: 'outline', size: 'sm', disabled: picking, onClick: () => pickDir(p => setNewDirPath(p)), children: tr('选目录', 'Pick', lang) }), NButton({ variant: 'outline', size: 'sm', onClick: () => { if (!newDirPath.trim()) return; setDraft({ ...draft, authorizedDirs: [...draft.authorizedDirs, { path: newDirPath.trim(), mode: newDirMode }] }); setNewDirPath('') }, children: tr('添加', 'Add', lang) }))) : null,
              ce('div', { className: 'dsha-cab-row' }, NButton({ variant: 'primary', size: 'sm', 'data-testid': 'dsha-seat-submit', disabled: saving, 'aria-busy': saving, onClick: submitDraft, children: saving ? tr('保存中…', 'Saving…', lang) : tr('保存', 'Save', lang) }), NButton({ variant: 'outline', size: 'sm', disabled: saving, onClick: () => openDraft(undefined), children: tr('取消', 'Cancel', lang) }))) : null,
            ce('div', { className: 'dsha-cab-grid' }, ...state.manifest.seats.map(renderSeatCard)),
            ce('details', { className: 'dsha-cab-card dsha-adv-details', 'data-testid': 'dsha-desk-advanced', open: isRelocating || relocateDone || browse !== undefined },
              ce('summary', { className: 'dsha-adv-summary' }, tr('高级设置、原始档案与安全审计', 'Advanced: Desk relocation, raw files & audit', lang)),
              ce('div', { className: 'dsha-cab-row', style: { marginTop: '10px' } },
                ...tabs.filter(([k]) => k !== 'seats').map(([k, label]) => NButton({ key: k, variant: 'outline', size: 'sm', 'data-testid': `dsha-cab-tab-${k}`, onClick: () => switchTab(k), children: label } as never))),
              ce('div', { className: 'dsha-cab-row', style: { marginTop: '10px' } },
                ce('input', { className: 'dsha-cab-in', style: { flex: 1, minWidth: '220px' }, disabled: isRelocating, 'data-testid': 'dsha-desk-input', value: deskInput, onChange: (e: { target: { value: string } }) => setDeskInput(e.target.value) }),
                NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-desk-pick', disabled: picking || isRelocating, onClick: () => pickDir(p => setDeskInput(p)), children: picking ? tr('选择中…', 'Picking…', lang) : tr('选择目录', 'Pick dir', lang) }),
                NButton({ variant: 'outline', size: 'sm', disabled: isRelocating, onClick: () => { store.clearRelocateFeedback(); void store.deskOp({ action: 'validate', deskDir: deskInput }).then(r => { const w = deskWarnText(r, lang); setNotice(!r.ok ? { text: deskErrText(r, lang), tone: 'err' } : w.length > 0 ? { text: w.join('；'), tone: 'warn' } : { text: tr('路径校验通过，干净可用。', 'Desk path valid.', lang), tone: 'ok' }) }, (e: unknown) => setNotice({ text: fmtErr(e, lang), tone: 'err' })) }, children: tr('校验', 'Validate', lang) }),
                NButton({ variant: 'primary', size: 'sm', disabled: isRelocating, 'aria-busy': isRelocating, 'data-testid': 'dsha-desk-relocate', onClick: startRelocate, children: isRelocating ? tr('搬家中…', 'Relocating…', lang) : tr('切换并搬家', 'Relocate', lang) })),
              isRelocating ? ce('div', { className: 'dsha-cab-row', 'data-testid': 'dsha-relocate-busy' }, NTag({ tone: 'warning', children: tr('正在整理记忆并原子切换全部席位…', 'Consolidating & relocating all seats…', lang) })) : null,
              (!isRelocating && relocateDone) ? ce('div', { className: 'dsha-cab-row', 'data-testid': 'dsha-relocate-steps' }, ...RELOCATE_STEPS(lang).map(st => NTag({ key: st, tone: 'success', children: `✓ ${st}` } as never))) : null,
              browse !== undefined ? ce('div', { className: 'dsha-cab-row', 'data-testid': 'dsha-dir-browser' }, ce('span', { className: 'dsha-reader-mono', style: { fontSize: '11.5px' } }, browse.path), ...(browse.crumbs ?? []).slice(-3).map(c => NButton({ key: c.path, variant: 'ghost', size: 'sm', onClick: () => { void ctx.uiWorkspace?.listDirectory?.(c.path).then(setBrowse) }, children: c.name || '/' } as never)), ...browse.entries.slice(0, 8).map(e => NButton({ key: e.path, variant: 'outline', size: 'sm', onClick: () => { setDeskInput(e.path); void ctx.uiWorkspace?.listDirectory?.(e.path).then(setBrowse) }, children: e.name } as never)), NButton({ variant: 'ghost', size: 'sm', onClick: () => setBrowse(undefined), children: tr('收起', 'Hide', lang) })) : null)) : null,

          tab === 'brain' ? ce('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
            ce('div', { className: 'dsha-cab-card' },
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('div', { className: 'dsha-cab-row' }, ce('select', { className: 'dsha-cab-in', 'data-testid': 'dsha-file-select', value: fileKey, onChange: (e: { target: { value: string } }) => { const nextK = e.target.value; guardDirty('当前文件有未保存的修改，切换将放弃改动，是否继续？', 'Discard unsaved edits and switch file?', () => { setNotice(undefined); setFileKey(nextK) }) } }, ...fileKeys.map(k => ce('option', { key: k, value: k }, k))), isMem ? NTag({ 'data-testid': 'dsha-mem-line-count', tone: memLines > 200 ? 'danger' : memLines > 180 ? 'warning' : 'success', children: `${String(memLines)} / 200 ${tr('行', 'lines', lang)}` }) : null, fileDirty ? NTag({ 'data-testid': 'dsha-file-dirty', tone: 'warning', children: tr('未保存', 'Unsaved', lang) }) : null),
                NButton({ variant: 'primary', size: 'sm', 'data-testid': 'dsha-file-save', onClick: () => { const saveKey = fileKey, saveContent = fileText; runAction(store.saveFile(saveKey, saveContent).then(() => { if (fileKeyRef.current === saveKey) setSavedText(saveContent) }), tr('文件已保存。', 'File saved.', lang)) }, children: tr('保存文件', 'Save File', lang) })),
              ce('textarea', { className: 'dsha-cab-ta', 'data-testid': 'dsha-file-editor', value: fileText, onChange: (e: { target: { value: string } }) => setFileText(e.target.value) })),
            ce('div', { className: 'dsha-cab-card' },
              ce('strong', undefined, tr(`记忆冲突冻结队列（${String(pendingConflicts.length)} 待裁决）`, `Frozen Memory Conflicts (${String(pendingConflicts.length)} pending)`, lang)),
              pendingConflicts.length === 0 ? ce('div', { className: 'dsha-view-muted' }, tr('当前无待裁决冲突。', 'No pending conflicts.', lang))
                : ce('div', { className: 'dsha-view-stack' }, ...pendingConflicts.map(c => {
                  const srcName = state.manifest.seats.find(s => s.currentSessionId === c.sourceSessionId)?.displayName
                  return ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `dsha-conflict-${c.id}` },
                    ce('div', { className: 'dsha-cab-row', style: { fontSize: '12px' } }, ce('span', { className: 'dsha-reader-mono' }, c.targetFile), srcName ? NTag({ tone: 'neutral', children: srcName }) : null, c.untrusted ? NTag({ tone: 'warning', children: tr('外部/不可信来源', 'Untrusted source', lang) }) : null),
                    NDiffBlock({ path: c.targetFile, oldText: c.existingClaim, newText: c.proposedClaim, lang }),
                    ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'flex-end' } }, NButton({ variant: 'outline', size: 'sm', onClick: () => runAction(store.resolveConflict(c.id, 'keep_existing'), tr('已保留原结论。', 'Kept existing.', lang)), children: tr('保留原结论', 'Keep existing', lang) }), NButton({ variant: 'primary', size: 'sm', onClick: () => acceptConflict(c), children: tr('采纳新观察', 'Accept proposed', lang) })))
                })))) : null,

          tab === 'deliverables' ? (state.deliverables.length === 0
            ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, tr('工作台 deliverables/ 暂无正式交付包。', 'No deliverables under desk/deliverables/ yet.', lang)))
            : ce('div', { className: 'dsha-file-grid' }, ...state.deliverables.map(item => {
              const targetSeat = (item.authorSeatId ? enabledSeats.find(s => s.id === item.authorSeatId) : undefined) ?? primarySeat ?? enabledSeats[0]
              const authorLabel = item.authorLabel ?? targetSeat?.displayName
              return renderDeliverableCard({ ...item, ...(authorLabel ? { authorLabel } : {}) }, {
                testId: `dsha-deliv-${item.dir}`, lang, disabled: targetSeat?.currentSessionId === undefined,
                onOpen: () => { if (targetSeat?.currentSessionId) openDeliverableInReader(ctx, targetSeat.currentSessionId, { dir: item.dir, title: item.title, ...(authorLabel ? { authorLabel } : {}) }) },
              })
            }))) : null,

          tab === 'audit' ? ce('div', { className: 'dsha-cab-card' },
            ce('strong', undefined, tr('Lite-IFC 审批与隔离审计流水（只读）', 'Lite-IFC Audit Log (read-only)', lang)),
            state.auditTail.length === 0 ? ce('div', { className: 'dsha-view-muted' }, tr('暂无审批记录。', 'No audit entries yet.', lang))
              : ce('div', { className: 'dsha-audit-wrap', 'data-testid': 'dsha-audit-wrap' }, ce('table', { className: 'dsha-audit-tbl' },
                ce('thead', undefined, ce('tr', undefined, ce('th', undefined, tr('时间', 'Time', lang)), ce('th', undefined, tr('类型 / 结果', 'Type / Outcome', lang)), ce('th', undefined, tr('席位', 'Seat', lang)), ce('th', undefined, tr('工具', 'Tool', lang)), ce('th', undefined, tr('详情', 'Detail', lang)))),
                ce('tbody', undefined, ...state.auditTail.slice().reverse().map((e, i) => ce('tr', { key: String(i) }, ce('td', { className: 'dsha-reader-mono' }, fmtTime(e.timestamp)), ce('td', undefined, NTag({ tone: auditTone(e.outcome), children: `${e.kind}/${e.outcome}` })), ce('td', { className: 'dsha-reader-mono' }, e.seatId), ce('td', { className: 'dsha-reader-mono' }, e.toolName), ce('td', undefined, e.detail))))))) : null)),

      NModal({
        open: confirmDlg !== undefined, title: confirmDlg?.title ?? '', description: confirmDlg?.desc,
        closeLabel: tr('关闭', 'Close', lang), onClose: () => setConfirmDlg(undefined),
        footer: ce('div', { className: 'dsha-cab-row' },
          NButton({ variant: 'outline', size: 'sm', onClick: () => setConfirmDlg(undefined), children: tr('继续编辑', 'Keep editing', lang) }),
          NButton({ variant: 'primary', size: 'sm', onClick: () => confirmDlg?.onConfirm(), children: tr('放弃修改', 'Discard', lang) })),
      }))
  }
}

export function maybeFocusPrimaryOnDay0(ctx: ClientContext, store: CabinetClientStore): void {
  const sid = findPrimarySeat(store.getSnapshot())?.currentSessionId
  if (sid === undefined || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return
  try { ctx.uiWorkspace?.openSession(sid) } catch (firstErr) { setTimeout(() => { try { if (ctx.layout?.panelInfo.getSnapshot().activePanelId === null) ctx.uiWorkspace?.openSession(sid) } catch (retryErr) { store.setError(retryErr instanceof Error ? retryErr.message : String(firstErr)) } }, 450) }
}
export function registerCabinetPanel(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  const Icon = (props: { readonly size?: number }) => { const st = useCabinetState(store); const p = (st.activeDispatches ?? []).filter(d => d.status === 'waiting_approval' || d.status === 'interrupted').length; return ce('span', { style: { position: 'relative', display: 'inline-flex' } }, ce(CabinetPanelIcon, props), p > 0 ? ce('span', { className: 'dsha-nav-badge', 'data-testid': 'dsha-nav-conflict-badge' }, String(p)) : null) }
  ctx.effect(() => { const d1 = slots.inject('sidebar.panellist', () => slots.register({ name: 'sidebar.panellist', id: CABINET_PANEL_ID, order: 5, label: () => tr('我的幕僚', 'My Team') }, Icon as never)), d2 = slots.inject('main', () => slots.register({ name: 'main', key: CABINET_PANEL_ID }, createCabinetPanel(ctx, store) as never)); return () => { if (typeof d1 === 'function') (d1 as () => void)(); if (typeof d2 === 'function') (d2 as () => void)() } }, 'cabinet-client: panel & nav')
}
