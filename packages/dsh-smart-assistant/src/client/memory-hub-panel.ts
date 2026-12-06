/** AI-native `记忆与成果` (Memory & Vault) panel, opened from the sidebar footer utilities. */
import type { KnowledgeSearchHit, MemoryConflict } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { appendMemoryLine, commitmentStatusTag, flattenSchedules, loadFilesStatus, matchMemoryProposal, openSchedulesPanel, openSessionAndClose, overdueCommitments, parseCommitmentRows,
  parseMemoryItems, readableSessionRef, registerNavPanel, renderConflictDiffCard, renderDeliverableCard, renderInlineBold, renderProposalsCard, updateMemoryLine,
    type FileLoadMap } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useT } from './chrome/i18n'
import {
  NFileIcon, NIcon, NInlineEditor, NInput, NRiskConfirm, NTag,
  cabCard as card, cabMuted as muted, cabRow as row, cabStack as stack, showCabinetToast, smBtn,
} from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

export const CABINET_MEMORY_PANEL_ID = 'cabinet-memory-hub'
const HUB_KEYS = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md'] as const
type HubTab = 'all' | 'memory' | 'kb' | 'skills' | 'commitments' | 'deliverables'
interface HubSkillItem { slug: string;
  title: string;
  description: string;
  scope: 'bundled' | 'shared' | 'seat';
  ownerSeatId?: string;
  seats?: readonly string[];
  body: string;
  hits: number;
  negativeCount: number }

const ORIGIN_LABEL: Readonly<Record<string, readonly [zh: string, en: string]>> = { reflection: ['后台归纳', 'Background reflection'] }
function memoryBadge(p: { origin: string; sourceQuote?: string } | undefined, lang: 'zh' | 'en'): { tone: 'quiet' | 'success' | 'neutral' | 'warning'; label: string } {
  if (p === undefined) return { tone: 'quiet', label: tr('来源未记录', 'Provenance unknown', lang) }
  if (p.origin === 'user-explicit') return typeof p.sourceQuote === 'string' && p.sourceQuote.trim() !== '' ? { tone: 'success', label: tr('你的原话', 'Your verbatim words', lang) }
    : { tone: 'neutral', label: tr('你确认记入（无逐字原话）', 'Confirmed (no verbatim quote)', lang) }
  const pair = ORIGIN_LABEL[p.origin] ?? ['主理人引申', 'Assistant synthesis'] as const
  return { tone: 'warning', label: tr(pair[0], pair[1], lang) }
}
const secHead = (iconName: Parameters<typeof NIcon>[0], title: string, extra?: ReturnType<typeof ce> | null) =>
  ce('div', { className: 'dsha-sec-hd' }, ce('span', { className: 'dsha-sec-title' }, NIcon(iconName, 14), title), extra ?? null)
const wrapTxt = { flex: 1, minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }

export function createMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetMemoryHubPanel() {
    const [lang, t] = useT(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [fileState, setFileState] = useState<FileLoadMap>({ files: {}, ready: {}, shas: {} }), { files, ready: fileReady, shas } = fileState
    const [tab, setTab] = useState<HubTab>('all'), [query, setQuery] = useState(''), [quickText, setQuickText] = useState('')
    const [quickTarget, setQuickTarget] = useState<'USER.md' | 'shared/MEMORY.md'>('USER.md'), [editingKey, setEditingKey] = useState<string | undefined>(), [draftText, setDraftText] = useState('')
    const [inlineEdit, setInlineEdit] = useState<{ key: string; lineIndex: number; value: string; original: string } | undefined>()
    const [inlineDiscardTarget, setInlineDiscardTarget] = useState<{ key: string; lineIndex: number; value: string } | undefined>()
    const [armedConflictId, setArmedConflictId] = useState<string | undefined>(), [riskConflict, setRiskConflict] = useState<MemoryConflict | undefined>(),
      [riskAck, setRiskAck] = useState(false), [busy, setBusy] = useState(false)
    const [expandedProv, setExpandedProv] = useState<readonly string[]>([]), [restating, setRestating] = useState<{ id: string;
      text: string } | undefined>(), [discardTarget, setDiscardTarget] = useState<string | undefined>()
    const [memSeatId, setMemSeatId] = useState(''), [seatMemText, setSeatMemText] = useState<string | undefined>()
    const [kbQuery, setKbQuery] = useState(''), [kbHits, setKbHits] = useState<readonly KnowledgeSearchHit[]>([]), [kbMeta, setKbMeta] = useState<string | undefined>()
    const [skills, setSkills] = useState<readonly HubSkillItem[]>([]), [editSkill, setEditSkill] = useState<{ slug: string;
      title: string;
      description: string;
      body: string;
      scope: string;
      seats: readonly string[] } | undefined>(), [exportMd, setExportMd] = useState<string | undefined>()
    const armTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), busyRef = useRef(false), loadSeqRef = useRef(0), aliveRef = useRef(true)

    const applyFiles = (next: FileLoadMap): void => setFileState(prev => ({
      files: Object.fromEntries(HUB_KEYS.map(k => [k, next.ready[k] ? (next.files[k] ?? '') : (prev.files[k] ?? '')])),
      ready: next.ready,
      shas: Object.fromEntries(HUB_KEYS.map(k => [k, next.ready[k] ? (next.shas?.[k] ?? '') : (prev.shas?.[k] ?? '')]).filter(([, v]) => v !== '')),
    }))
    const isReady = (k: string): boolean => fileReady[k] === true, failedKeys = HUB_KEYS.filter(k => fileReady[k] === false)
    const notReadyErr = (): void => showCabinetToast(t('原文件未加载完成，请先重试再保存。', 'File not loaded; retry first.'), { tone: 'warning', holdMs: 4500 })
    const loadAll = (): Promise<void> => { const seq = ++loadSeqRef.current; return loadFilesStatus(store, HUB_KEYS).then(map => { if (aliveRef.current && seq === loadSeqRef.current) applyFiles(map) }) }
    const loadSkills = (): void => {
      void store.growthOp<{ skills?: readonly HubSkillItem[] }>({ action: 'list-skills' }).then(r => { if (aliveRef.current && Array.isArray(r.skills)) setSkills(r.skills) }, () => {}) }
    const conflictSig = state.conflicts.map(c => `${c.id}:${c.status}`).join(','), propSig = (state.memoryProposals ?? []).map(p => `${p.id}:${p.status}`).join(',')
    useEffect(() => { void store.refresh(true); void loadAll() }, [state.manifest.revision, conflictSig, propSig])
    useEffect(() => { if (tab === 'skills') loadSkills() }, [tab])
    useEffect(() => {
      if (memSeatId === '') { setSeatMemText(undefined); return undefined }
      let off = false; void store.readFile(`advisors/${memSeatId}/MEMORY.md`).then(r => { if (!off) setSeatMemText(r.content) }, () => { if (!off) setSeatMemText('') })
      return () => { off = true }
    }, [memSeatId])
    useEffect(() => () => { aliveRef.current = false; if (armTimerRef.current !== undefined) clearTimeout(armTimerRef.current) }, [])

    const run = (work: Promise<unknown> | (() => Promise<unknown>), okMsg: string, undo?: () => void): void => {
      if (busyRef.current) return
      busyRef.current = true; setBusy(true)
      void (typeof work === 'function' ? work() : work).then(async () => {
        await loadAll()
        showCabinetToast(okMsg, { tone: 'success', ...(undo ? { actions: [{ prefix: ' · ', label: t('撤销', 'Undo'), onClick: undo }] } : {}) })
      }, (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning', holdMs: 4500 })).finally(() => { busyRef.current = false; setBusy(false) })
    }
    const saveWithUndo = (key: string, nextContent: string, okMsg: string, onDone?: () => void): void => {
      if (!isReady(key)) { notReadyErr(); return }
      const prev = files[key] ?? '', expectedSha = shas?.[key]
      run(() => store.saveFile(key, nextContent, expectedSha).then(() => onDone?.()), okMsg, () => {
        void store.readFile(key).then(cur => cur.content !== nextContent
          ? showCabinetToast(t('文件已有新改动，无法自动一键撤销。', 'File changed since edit; cannot auto-undo.'), { tone: 'warning' })
          : store.saveFile(key, prev, cur.sha256).then(() => loadAll()).then(() => showCabinetToast(t('已撤销修改', 'Reverted'), { tone: 'success' }))).catch((e: unknown) =>
            showCabinetToast(fmtErr(e, lang), { tone: 'warning' }))
      })
    }
    const submitQuickRemember = (): void => {
      const text = quickText.trim()
      if (text !== '' && !busyRef.current) saveWithUndo(quickTarget, appendMemoryLine(files[quickTarget] ?? '', text), quickTarget === 'USER.md' ? t('已记住到「我的画像与偏好」', 'Saved to Preferences')
        : t('已记住到「跨幕僚共享背景」', 'Saved to Shared Context'), () => setQuickText(''))
    }
    const sourceDirty = editingKey !== undefined && draftText !== (files[editingKey] ?? '')
    const applySwitchEdit = (target: string | undefined): void => { setDiscardTarget(undefined);
      setInlineEdit(undefined);
      setEditingKey(target);
      setDraftText(target !== undefined ? (files[target] ?? '') : '') }
    const startEdit = (key: string): void => !isReady(key) ? notReadyErr() : sourceDirty ? setDiscardTarget(key) : applySwitchEdit(key)
    const cancelSourceEdit = (): void => sourceDirty ? setDiscardTarget('__close__') : applySwitchEdit(undefined)
    const saveEdit = (): void => { if (editingKey !== undefined) saveWithUndo(editingKey, draftText, t('已保存更新', 'Saved'), () => applySwitchEdit(undefined)) }
    const inlineDirty = inlineEdit !== undefined && inlineEdit.value !== inlineEdit.original
    const beginInlineEdit = (key: string, lineIndex: number, value: string): void => {
      if (inlineEdit !== undefined && (inlineEdit.key !== key || inlineEdit.lineIndex !== lineIndex) && inlineDirty) { setInlineDiscardTarget({ key, lineIndex, value }); return }
      setInlineDiscardTarget(undefined); setInlineEdit({ key, lineIndex, value, original: value })
    }
    const discardInlineEdit = (): void => { const target = inlineDiscardTarget; setInlineDiscardTarget(undefined); if (target !== undefined) setInlineEdit({ ...target, original: target.value }) }
    const saveInlineLine = (): void => {
      if (inlineEdit === undefined) return
      if (inlineEdit.value.replace(/\r?\n/gu, ' ').trim() === '') { showCabinetToast(t('内容不能为空；如需删除请点「别记」或用「编辑原文」。', 'Cannot be empty; use Forget or Edit source to delete.'), { tone: 'warning' }); return }
      saveWithUndo(inlineEdit.key, updateMemoryLine(files[inlineEdit.key] ?? '', inlineEdit.lineIndex, inlineEdit.value), t('已更新该条记忆', 'Memory updated'),
        () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) })
    }
    const onAcceptConflict = (c: MemoryConflict): void => {
      if (c.untrusted) { setRiskConflict(c); setRiskAck(false); return }
      if (armedConflictId !== c.id) {
        setArmedConflictId(c.id)
        if (armTimerRef.current !== undefined) clearTimeout(armTimerRef.current)
        armTimerRef.current = setTimeout(() => setArmedConflictId(prev => (prev === c.id ? undefined : prev)), 4000)
        return
      }
      setArmedConflictId(undefined); run(() => store.resolveConflict(c.id, 'accept_proposed', true), t('已采纳新规矩', 'Accepted new rule'))
    }
    const onErr = (e: unknown): void => showCabinetToast(fmtErr(e, lang), { tone: 'warning' })
    const runKbSearch = (): void => {
      const term = kbQuery.trim(); if (!term || busyRef.current) return
      void store.searchKnowledge(term).then(r => {
        if (!aliveRef.current) return
        setKbHits(r.hits); setKbMeta(t(`命中 ${String(r.hits.length)} 条（索引 ${String(r.indexedFiles)} 份）`, `${String(r.hits.length)} hit(s) / ${String(r.indexedFiles)} file(s)`))
      }, onErr)
    }
    const saveSkillEdit = (): void => {
      if (!editSkill || busyRef.current) return
      const { slug, title, description, body, scope, seats } = editSkill
      run(() => store.growthOp<{ skills?: readonly HubSkillItem[] }>({ action: 'save-skill', slug, title, description, body, targetScope: scope, seats }).then(r => {
        if (Array.isArray(r.skills)) setSkills(r.skills); setEditSkill(undefined) }), t('打法已更新', 'Skill updated'))
    }

    const primary = findPrimarySeat(state), arrivals = state.inboxArrivals ?? [], schedules = flattenSchedules(state), history = state.memoryProposalHistory ?? []
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending'), pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending')
    const q = query.trim().toLowerCase(), matchText = (s: string): boolean => q === '' || s.toLowerCase().includes(q), openNativeSchedules = () => openSchedulesPanel(ctx)
    const overdue = overdueCommitments(files['shared/commitments.md'] ?? ''), overdueIds = new Set(overdue.map(o => o.id))
    const filteredConflicts = pendingConflicts.filter(c => matchText(`${c.targetFile} ${c.existingClaim} ${c.proposedClaim}`))
    const filteredProposals = pendingProposals.filter(p => matchText(p.bullet)), filteredOverdue = overdue.filter(o => matchText(`${o.text} ${o.quote}`))
    const goldenDirs = new Set((state.growthTelemetry?.goldenDeliverables ?? []).map(g => g.dir))
    const kbCollections = [...new Map(Object.values(state.knowledgeBySeat ?? {}).flat().map(c => [c.id, c])).values()]

    const renderMemoryCard = (testId: string, title: string, key: 'USER.md' | 'shared/MEMORY.md', emptyHint: string) => {
      const items = parseMemoryItems(files[key]).filter(it => matchText(it.text)), isEditing = editingKey === key, cardReady = isReady(key), cardFailed = fileReady[key] === false
      return ce('section', { className: 'dsha-section', 'data-testid': testId },
        ce('div', { className: 'dsha-sec-hd' },
          ce('span', { className: 'dsha-sec-title' }, title, items.length > 0 ? NTag({ tone: 'quiet', children: String(items.length) }) : null),
          !isEditing ? smBtn('ghost', t('编辑原文', 'Edit source'), () => startEdit(key), { disabled: !cardReady, icon: NIcon('Edit', 13), 'data-testid': `${testId}-edit` }) : null),
        card([
          isEditing ? stack([
            ce('textarea', { className: 'dsha-cab-ta',
              'data-testid': `${testId}-ta`, value: draftText, onChange: (e: { target: { value: string } }) => { setDiscardTarget(undefined); setDraftText(e.target.value) },
                onKeyDown: (e: { key: string; metaKey?: boolean; ctrlKey?: boolean; preventDefault: () => void }) => { if ((e.metaKey || e.ctrlKey)
                  && e.key.toLowerCase() === 's') { e.preventDefault(); saveEdit() } else if (e.key === 'Escape') cancelSourceEdit() } }),
            ce('div', { className: 'dsha-save-bar' },
              ce('span', undefined, discardTarget !== undefined ? t('有未保存修改，确认放弃吗？', 'Discard unsaved changes?') : sourceDirty ? t('有未保存的修改 · ⌘S 保存', 'Unsaved changes · ⌘S to save')
                : t('原文编辑模式', 'Source editor')),
              row([
                discardTarget !== undefined ? smBtn('outline', t('继续编辑', 'Keep editing'), () => setDiscardTarget(undefined)) : smBtn('outline', t('取消', 'Cancel'), cancelSourceEdit, { disabled: busy }),
                discardTarget !== undefined
                  ? smBtn('primary', t('放弃修改', 'Discard'), () => applySwitchEdit(discardTarget === '__close__' ? undefined : discardTarget),
                    { 'data-testid': `${testId}-discard-confirm` }) : smBtn('primary', busy ? t('保存中…', 'Saving…') : t('保存修改', 'Save'), saveEdit, { disabled: busy, 'data-testid': `${testId}-save` }),
              ])),
          ])
            : cardFailed ? ce('div',
              { className: 'dsha-empty-row',
                'data-testid': `${testId}-error` }, ce('span', undefined, t('加载原文失败，为保护既有记忆已暂停编辑。', 'Failed to load file; editing disabled to prevent overwrite.')),
                  smBtn('outline', t('重试加载', 'Retry'), () => void loadAll()))
              : items.length === 0 ? muted(q !== '' ? t('无匹配条目。', 'No matching items.') : emptyHint)
                : ce('ul', { className: 'dsha-mem-list' }, ...items.map(item => {
                    const isInline = inlineEdit?.key === key && inlineEdit.lineIndex === item.lineIndex, proposal = matchMemoryProposal(history, item.text, key),
                      provKey = `${key}:${String(item.lineIndex)}`, expanded = expandedProv.includes(provKey)
                    const badge = memoryBadge(proposal, lang), hasQuote = typeof proposal?.sourceQuote === 'string' && proposal.sourceQuote.trim() !== ''
                    const metaTags = [proposal?.scope !== undefined
                      ? t(`作用域 ${proposal.scope}`, `Scope ${proposal.scope}`) : undefined, proposal?.confidence !== undefined
                        ? t(`置信 ${String(Math.round(proposal.confidence * 100))}%`, `Confidence ${String(Math.round(proposal.confidence * 100))}%`) : undefined,
                          proposal?.reviewTrigger !== undefined ? t(`复审 ${proposal.reviewTrigger}`, `Review ${proposal.reviewTrigger}`) : undefined].filter((x): x is string => x !== undefined)
                    return ce('li', { key: String(item.lineIndex), className: 'dsha-mem-item', style: { flexDirection: 'column', alignItems: 'stretch', gap: '4px' } },
                      row([
                        isInline ? ce('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' } },
                          NInlineEditor({ value: inlineEdit.value, label: title, onChange: v => setInlineEdit({ ...inlineEdit, value: v }), onSave: saveInlineLine,
                            onCancel: () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) } }),
                          ce('div', { className: 'dsha-save-bar' },
                            ce('span', undefined, inlineDiscardTarget !== undefined ? t('有未保存修改，确认放弃吗？', 'Discard unsaved changes?') : inlineDirty
                              ? t('有未保存的修改 · Enter 保存 / Esc 取消', 'Unsaved changes · Enter to save / Esc to cancel') : t('行内编辑模式', 'Inline editor')),
                            row([
                              inlineDiscardTarget !== undefined ? smBtn('outline', t('继续编辑', 'Keep editing'), () => setInlineDiscardTarget(undefined))
                                : smBtn('outline', t('取消', 'Cancel'), () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) },
                                  { disabled: busy, 'data-testid': `${testId}-inline-cancel` }),
                              inlineDiscardTarget !== undefined
                                ? smBtn('primary', t('放弃修改', 'Discard'), discardInlineEdit,
                                  { 'data-testid': `${testId}-inline-discard` }) : smBtn('primary', t('保存', 'Save'), saveInlineLine, { disabled: busy || !inlineDirty, 'data-testid': `${testId}-inline-save` }),
                            ])))
                          : ce('span', { style: wrapTxt }, ...renderInlineBold(item.text)),
                        !isInline && cardReady ? ce('span', { className: 'dsha-mem-pencil' },
                          smBtn('ghost', NIcon('Edit', 13), () => beginInlineEdit(key, item.lineIndex, item.text), { 'aria-label': t('行内编辑', 'Edit item'), title: t('点击原地修改', 'Edit inline') }))
                            : null,
                      ], { style: { gap: '8px', alignItems: 'flex-start' } }),
                      ce('div', { className: 'dsha-mem-prov', 'data-testid': `${testId}-prov-${String(item.lineIndex)}` },
                        NTag({ tone: badge.tone, children: badge.label }),
                        ce('span', { className: 'dsha-view-muted' }, proposal !== undefined
                          ? t(`来源会话 ${readableSessionRef(state, proposal.sessionId)}`, `From ${readableSessionRef(state, proposal.sessionId)}`) : t('（手动编辑或内建模板）', '(manual edit or built-in)')),
                        ce('span', { className: 'dsha-mem-act', style: { marginLeft: 'auto' } },
                          proposal?.status === 'pending'
                            ? smBtn('primary', t('对', 'Accept'), () => run(store.resolveMemoryProposal(proposal.id, 'confirm'), t('已确认记住', 'Confirmed')),
                              { disabled: busy, 'data-testid': `${testId}-accept-${String(item.lineIndex)}` }) : null,
                          smBtn('ghost', t('改', 'Edit'), () => beginInlineEdit(key, item.lineIndex, item.text),
                            { disabled: busy || isInline || !cardReady, 'data-testid': `${testId}-edit-${String(item.lineIndex)}` }),
                          proposal?.status === 'applied'
                            ? smBtn('ghost', t('别记', 'Forget'), () => run(store.resolveMemoryProposal(proposal.id, 'revert'), t('已剔除这条记忆', 'Forgotten')),
                              { disabled: busy, 'data-testid': `${testId}-forget-${String(item.lineIndex)}` }) : null,
                          proposal !== undefined ? smBtn('ghost', t('为什么记这个', 'Why this?'), () => setExpandedProv(prev => (expanded ? prev.filter(k => k !== provKey) : [...prev, provKey])),
                            { 'aria-expanded': expanded, 'data-testid': `${testId}-why-${String(item.lineIndex)}` }) : null,
                          expanded && proposal !== undefined && ctx.uiWorkspace !== undefined
                            ? smBtn('ghost', t('跳回源会话', 'Open source chat'), () => openSessionAndClose(ctx, proposal.sessionId),
                              { 'data-testid': `${testId}-jump-${String(item.lineIndex)}` }) : null)),
                      expanded && proposal !== undefined ? ce('div', { className: 'dsha-view-muted', 'data-testid': `${testId}-prov-detail-${String(item.lineIndex)}` },
                        hasQuote ? t(`原话：「${proposal.sourceQuote}」`, `Verbatim: "${proposal.sourceQuote}"`) : proposal.origin === 'user-explicit'
                          ? t('由你确认记入（未附逐字原话引文）。', 'Confirmed by you (no verbatim quote recorded).') : t('没有逐字原话：这条是主理人的综合判断。', 'No verbatim quote: this line is assistant synthesis.'),
                        proposal.synthesis !== undefined ? t(` · 引申：${proposal.synthesis}`, ` · Inferred: ${proposal.synthesis}`) : null,
                        metaTags.length > 0 ? row(metaTags.map(m => NTag({ tone: 'quiet', children: m })), { style: { marginTop: '4px', gap: '4px' } }) : null) : null)
                  }))]))
    }

    const commitmentRows = parseCommitmentRows(files['shared/commitments.md'] ?? '').filter(r => r.status !== 'cancelled' && !overdueIds.has(r.id) && matchText(r.text))
    const filteredSchedules = schedules.filter(s => matchText(`${s.title} ${s.scheduledAt ?? ''}`)), filteredArrivals = arrivals.filter(a => matchText(a.fileName))
    const filteredDeliverables = state.deliverables.filter(d => matchText(`${d.title} ${d.dir} ${d.authorLabel ?? ''}`)), delivTotal = arrivals.length + state.deliverables.length
    const tabs: ReadonlyArray<readonly [HubTab, string]> = [
      ['all', t('全部', 'All')], ['memory', t('偏好与共识', 'Memory')], ['kb', t('资料库', 'Knowledge')],
      ['skills', t('打法库', 'Skills')], ['commitments', t('承诺待办', 'Commitments')],
      ['deliverables', t(`交付文档 (${String(delivTotal)})`, `Deliverables (${String(delivTotal)})`)],
    ]

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-memory-hub-panel', 'aria-label': t('记忆与成果', 'Memory & Vault') },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            row([ce('h1', undefined, t('记忆与成果', 'Memory & Vault')), pendingConflicts.length > 0
              ? NTag({ tone: 'warning', children: t(`${String(pendingConflicts.length)} 条冲突待裁决`, `${String(pendingConflicts.length)} conflicts`) }) : null]),
            row([
              smBtn('ghost', t('自动化任务', 'Schedules'), openNativeSchedules, { icon: NIcon('Clock', 14) }),
              primary?.currentSessionId
                ? smBtn('outline', t(`回到${primary.displayName}`, `Back to ${primary.displayName}`), () => openSessionAndClose(ctx, primary.currentSessionId),
                  { 'data-testid': 'dsha-memhub-back-primary' }) : null,
              smBtn('ghost', NIcon('Refresh', 14), () => { void Promise.all([store.refresh(true), loadAll()]); if (tab === 'skills') loadSkills() },
                { 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') }),
            ])),

          ce('div', { className: 'dsha-quick-bar', 'data-testid': 'dsha-memhub-quick-remember' },
            NIcon('Think', 15),
            NInput({ value: quickText, onChange: setQuickText, disabled: busy, 'data-testid': 'dsha-memhub-quick-input', 'aria-label': t('快速记住一条偏好或背景', 'Quickly remember a preference or note'),
              placeholder: t('告诉主理人记住一条偏好或约定，回车即记…', 'Tell your assistant something to remember, press Enter…'),
                onKeyDown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault();
                  submitQuickRemember() } } }),
            smBtn('ghost', quickTarget === 'USER.md' ? t('记入：个人偏好', 'To: Preferences') : t('记入：跨幕僚共识', 'To: Shared'), () =>
              setQuickTarget(prev => (prev === 'USER.md' ? 'shared/MEMORY.md' : 'USER.md')), { disabled: busy, title: t('切换写入位置', 'Switch target memory') }),
            smBtn('primary', t('记住', 'Save'), submitQuickRemember, { disabled: busy || quickText.trim() === '' || !isReady(quickTarget), 'data-testid': 'dsha-memhub-quick-submit' })),
          failedKeys.length > 0 ? ce('div', { className: 'dsha-cab-notice err', 'data-testid': 'dsha-memhub-load-error' },
            t(`部分文件读取失败（${failedKeys.join(', ')}），写入已锁定以防误清空：`, `Failed to load (${failedKeys.join(', ')}); writes locked to protect existing data:`), ' ',
              smBtn('ghost', t('重试加载', 'Retry'), () => void loadAll())) : null,

          ce('div', { className: 'dsha-filter-row' },
            ce('div', { className: 'dsha-filter-tabs', role: 'tablist', 'aria-label': t('内容分区', 'Sections') },
              ...tabs.map(([id, label]) =>
                ce('button', { key: id, type: 'button', role: 'tab', 'data-testid': `dsha-memhub-tab-${id}`, 'aria-selected': tab === id, className: `dsha-filter-tab${tab === id ? ' on'
                  : ''}`, onClick: () => setTab(id) }, label))),
            ce('div', { className: 'dsha-search-box' },
              NInput({ type: 'search', value: query, onChange: setQuery, icon: NIcon('Search', 14), 'aria-label': t('搜索记忆与交付文档', 'Search memory and deliverables'),
                placeholder: t('搜索记忆、待办或交付…', 'Search memory or files…') }),
              query !== '' ? smBtn('ghost', NIcon('Close', 12), () => setQuery(''), { 'aria-label': t('清除搜索', 'Clear search') }) : null)),

          filteredConflicts.length > 0
            ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-conflicts' },
              secHead('Warning', t(`待你裁决的记忆冲突（${String(filteredConflicts.length)}）`, `Memory Conflicts (${String(filteredConflicts.length)})`)),
                stack(filteredConflicts.map(c =>
                  renderConflictDiffCard(c,
                    { testIdPrefix: 'dsha-memhub-conflict', busy, lang, armed: armedConflictId === c.id, onAccept: () => onAcceptConflict(c),
                      onKeep: () => { setArmedConflictId(undefined); run(() => store.resolveConflict(c.id, 'keep_existing'), t('已保留原规矩', 'Kept current rule')) } })))) : null,
          renderProposalsCard(filteredProposals,
            { testId: 'dsha-memhub-proposals', busy, lang, onConfirm: id => run(() => store.resolveMemoryProposal(id, 'confirm'), t('已确认记住', 'Saved to memory')), onDismiss: id =>
              run(() => store.resolveMemoryProposal(id, 'dismiss'), t('已忽略', 'Ignored')) }),
          (tab === 'all' || tab === 'memory')
            ? renderMemoryCard('dsha-memhub-user', t('我的画像与偏好', 'About Me & Preferences'), 'USER.md',
              t('尚未记录个人偏好；可在上方输入一句回车即记，或在对话里说「记住：…」。', 'No preferences yet. Use the bar above or say "Remember: ..." in chat.')) : null,
          (tab === 'all' || tab === 'memory') ? renderMemoryCard('dsha-memhub-shared', t('跨幕僚共享背景', 'Shared Background'), 'shared/MEMORY.md', t('暂无跨幕僚共享共识；确认后的重要背景会自动同步给各专业幕僚。', 'No shared notes yet.')) : null,
          tab === 'memory' && state.manifest.seats.length > 0 ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-seat-mem' },
            secHead('Think', t('按席位查看专属记忆', 'Per-Seat Memory'),
              ce('select', { className: 'dsha-cab-in', 'data-testid': 'dsha-memhub-seat-select', value: memSeatId, onChange: (e: { target: { value: string } }) => setMemSeatId(e.target.value) },
                ce('option', { value: '' }, t('选择一位幕僚…', 'Select advisor…')), ...state.manifest.seats.map(s => ce('option', { key: s.id, value: s.id }, s.displayName)))),
            memSeatId !== '' ? card([parseMemoryItems(seatMemText).length === 0 ? muted(t('该席位尚无专属记忆条目。', 'No private memory notes for this advisor.'))
              : ce('ul', { className: 'dsha-mem-list' },
                ...parseMemoryItems(seatMemText).map(it => ce('li', { key: String(it.lineIndex), className: 'dsha-mem-item' }, ce('span', { style: wrapTxt }, ...renderInlineBold(it.text)))))])
                  : null) : null,

          tab === 'kb' ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-kb' },
            secHead('Search', t(`资料库与试搜（${String(kbCollections.length)}）`, `Knowledge (${String(kbCollections.length)})`)),
            card([
              kbCollections.length === 0 ? muted(t('尚未挂载资料库；拖入文件或点击「收入资料库」即可建索引。', 'No knowledge collections yet; drop a file or save a deliverable.'))
                : row(kbCollections.map(c => ce('span', { key: c.id }, NTag({ tone: c.classification === 'confidential' ? 'warning' : 'outline', children: `${c.title} · ${String(c.docCount)}` })))),
              row([
                NInput({ value: kbQuery, onChange: setKbQuery, 'data-testid': 'dsha-memhub-kb-input', placeholder: t('关键词即时检索本地资料库…', 'Search local knowledge base…'),
                  onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); runKbSearch() } } }),
                smBtn('primary', t('试搜', 'Search'), runKbSearch, { 'data-testid': 'dsha-memhub-kb-search' }),
              ], { style: { marginTop: '8px' } }),
              kbMeta ? ce('div', { className: 'dsha-view-muted', style: { marginTop: '6px' } }, kbMeta) : null,
              kbHits.length > 0 ? stack(kbHits.map((h, i) =>
                ce('div', { key: String(i), className: 'dsha-view-item' },
                  row([ce('strong', undefined,
                    `${h.relativePath}:L${String(h.lineStart)}`), h.sectionPath ? NTag({ tone: 'quiet', children: h.sectionPath }) : null]), muted(h.snippet))),
                      { 'data-testid': 'dsha-memhub-kb-hits', style: { marginTop: '6px' } }) : null,
            ])) : null,

          tab === 'skills' ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-skills' },
            secHead('Think', t(`打法库（${String(skills.length)}）`, `Skills (${String(skills.length)})`),
              smBtn('outline', t('脱敏导出', 'Export'), () =>
                void store.growthOp<{ markdown?: string }>({ action: 'export-skills' }).then(r => { if (!aliveRef.current) return; if (r.markdown) setExportMd(r.markdown);
                  showCabinetToast(t('已生成脱敏打法包', 'Export ready'), { tone: 'success' }) }, e => { if (aliveRef.current) onErr(e) }), { 'data-testid': 'dsha-memhub-skills-export' })),
            exportMd ? card([ce('textarea', { className: 'dsha-cab-ta', readOnly: true, value: exportMd }), smBtn('ghost', t('收起', 'Close'), () => setExportMd(undefined))],
              { 'data-testid': 'dsha-memhub-skills-export-box' }) : null,
            editSkill ? card([
              ce('strong', undefined, t(`微调：${editSkill.title}`, `Edit: ${editSkill.title}`)),
              ce('textarea', { className: 'dsha-cab-ta', 'data-testid': 'dsha-memhub-skill-body', value: editSkill.body, onChange: (e: { target: { value: string } }) =>
                setEditSkill({ ...editSkill, body: e.target.value }) }),
              editSkill.scope === 'shared'
                ? row(state.manifest.seats.map(s =>
                  ce('label', { key: s.id, className: 'dsha-cab-row', style: { fontSize: '12px' } },
                    ce('input', { type: 'checkbox', checked: editSkill.seats.length === 0 || editSkill.seats.includes(s.id),
                      onChange: (e: { target: { checked: boolean } }) => { const all = state.manifest.seats.map(x => x.id), b = editSkill.seats.length ? editSkill.seats : all,
                        n = e.target.checked ? [...new Set([...b, s.id])] : b.filter(x => x !== s.id);
                        if (n.length) setEditSkill({ ...editSkill, seats: n.length === all.length ? [] : n }) } }), s.displayName))) : null,
              row([smBtn('primary', t('保存', 'Save'), saveSkillEdit, { 'data-testid': 'dsha-memhub-skill-save', disabled: busy }), smBtn('outline', t('取消', 'Cancel'), () => setEditSkill(undefined))]),
            ], { 'data-testid': 'dsha-memhub-skill-editor' }) : null,
            skills.filter(s => matchText(`${s.title} ${s.description}`)).length === 0 ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, t('暂无打法条目。', 'No skills yet.')))
              : stack(skills.filter(s => matchText(`${s.title} ${s.description}`)).map(sk => card([
                  row([
                    ce('strong', undefined, sk.title),
                    row([
                      NTag({ tone: sk.scope === 'bundled' ? 'quiet' : 'info', children: sk.scope === 'bundled' ? t('内置', 'Bundled') : sk.scope === 'shared' ? t('共享', 'Shared') : t('专属', 'Seat') }),
                      NTag({ tone: 'neutral', children: t(`命中 ${String(sk.hits)}`, `${String(sk.hits)} hits`) }),
                      sk.negativeCount > 0 ? NTag({ tone: 'warning', children: t(`负反馈 ${String(sk.negativeCount)}`, `${String(sk.negativeCount)} flagged`) }) : null,
                      sk.scope !== 'bundled' ? smBtn('ghost', t('微调', 'Edit'), () =>
                        setEditSkill({ slug: sk.slug, title: sk.title, description: sk.description, body: sk.body, scope: sk.scope === 'seat' && sk.ownerSeatId ? sk.ownerSeatId : 'shared',
                          seats: sk.seats ?? [] }), { 'data-testid': `dsha-memhub-skill-edit-${sk.slug}` }) : null,
                    ]),
                  ], { className: 'dsha-cab-row dsha-between' }),
                  muted(sk.description),
                ], { key: `${sk.scope}:${sk.ownerSeatId ?? ''}:${sk.slug}`, 'data-testid': `dsha-memhub-skill-${sk.slug}` })))) : null,

          (tab === 'all' || tab === 'commitments') && filteredOverdue.length > 0 ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-overdue' },
            secHead('Warning', t(`到期待复审（${String(filteredOverdue.length)}）`, `Overdue for review (${String(filteredOverdue.length)})`)),
            stack(filteredOverdue.map(entry => ce('div', { key: entry.id, className: 'dsha-view-item', 'data-testid': `dsha-overdue-${entry.id}` },
              row([ce('strong', { style: { fontWeight: 500 } }, entry.text),
                NTag({ tone: 'warning', children: t(`到期 ${entry.dueAt?.slice(0, 10) ?? ''}`, `Due ${entry.dueAt?.slice(0, 10) ?? ''}`) })], { className: 'dsha-cab-row dsha-between' }),
              entry.quote !== '' ? muted(t(`原话：「${entry.quote}」`, `Verbatim: "${entry.quote}"`)) : null,
              restating?.id === entry.id
                ? NInlineEditor({ value: restating.text, label: entry.text, onChange: v => setRestating({ id: entry.id, text: v }),
                  onSave: () => { const txt = restating?.text.trim() ?? '';
                    if (!txt) { showCabinetToast(t('请输入修改后的承诺内容，或按 Esc 取消。', 'Enter new wording or press Esc to cancel.'), { tone: 'warning' });
                      return } run(store.commitmentsOp({ action: 'edit', id: entry.id, text: txt }).then(() => setRestating(undefined)), t('已改口径', 'Restated'),
                        () => { void store.commitmentsOp({ action: 'edit', id: entry.id, text: entry.text }).then(() => loadAll()).then(() =>
                          showCabinetToast(t('已撤销改口径', 'Reverted'), { tone: 'success' })).catch((e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning' })) }) }, onCancel: () =>
                            setRestating(undefined) })
                : row([
                    smBtn('outline', t('延期 1 天', 'Postpone 1 day'), () => run(store.commitmentsOp({ action: 'postpone', id: entry.id, days: 1 }), t('已延期一天', 'Postponed one day')),
                      { disabled: busy, 'data-testid': `dsha-overdue-postpone-${entry.id}` }),
                    smBtn('ghost', t('改口径', 'Restate'), () => setRestating({ id: entry.id, text: entry.text }), { disabled: busy, 'data-testid': `dsha-overdue-restate-${entry.id}` }),
                    smBtn('ghost', t('作废', 'Cancel'), () => run(store.commitmentsOp({ action: 'cancel', id: entry.id }), t('已作废并留痕', 'Cancelled with a trace')),
                      { disabled: busy, 'data-testid': `dsha-overdue-cancel-${entry.id}` }),
                    entry.sourceSessionId !== 'unknown' && ctx.uiWorkspace !== undefined ? smBtn('ghost', t('来源会话', 'Source chat'), () => openSessionAndClose(ctx, entry.sourceSessionId)) : null,
                  ]))))) : null,
          (tab === 'all' || tab === 'commitments') ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-schedules' },
            secHead('Clock', t('承诺待办与定时提醒', 'Commitments & Reminders'), smBtn('ghost', t('管理定时任务 →', 'Manage schedules →'), openNativeSchedules)),
            filteredSchedules.length === 0 && commitmentRows.length === 0
              ? ce('div', { className: 'dsha-empty-row' },
                ce('span', undefined, q !== '' ? t('无匹配的待办或提醒。', 'No matching commitments.')
                  : t('暂无待跟踪的承诺事项，定时提醒可在左栏「规矩」与「自动化任务」中查看管理。', 'No open commitments. Manage recurring reminders in Routines or Automations.')),
                    smBtn('outline', t('查看自动化任务', 'Open Automations'), openNativeSchedules))
              : card([filteredSchedules.length > 0 ? row(filteredSchedules.map(s => NTag({ tone: 'info', children: `${s.title}${s.scheduledAt ? ` · ${s.scheduledAt}` : ''}` }))) : null,
                commitmentRows.length > 0
                  ? ce('ul', { className: 'dsha-mem-list' },
                    ...commitmentRows.map(r =>
                      ce('li', { key: r.id, className: 'dsha-mem-item',
                        'data-testid': `dsha-commit-${r.id}` }, ce('span', { style: wrapTxt }, ...renderInlineBold(r.text)), commitmentStatusTag(r, lang)))) : null])) : null,
          (tab === 'all' || tab === 'deliverables') ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-deliverables' },
            secHead('DeliverDoc', t(`收件箱与正式交付文档（${String(delivTotal)}）`, `Inbox & Deliverables (${String(delivTotal)})`)),
            filteredArrivals.length > 0
              ? card(filteredArrivals.map(a =>
                ce('div', { key: a.id, className: 'dsha-mem-item' },
                  ce('span', { className: 'dsha-cab-row', style: { flex: 1, minWidth: 0, flexWrap: 'nowrap' } }, NFileIcon({ path: a.fileName, size: 18 }),
                    ce('span', { style: { minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' } }, a.fileName)),
                      row([smBtn('ghost', t('忽略', 'Dismiss'), () => run(store.inboxOp(a.id, 'dismiss'), t('已忽略', 'Dismissed')), { disabled: busy }),
                        smBtn('primary', t('交给主理人拆解', 'Analyze'), () => run(store.inboxOp(a.id, 'dispatch'), t('已派发给主理人拆解', 'Dispatched')), { disabled: busy })])))) : null,
            filteredDeliverables.length === 0
              ? ce('div', { className: 'dsha-empty-row' },
                ce('span', undefined, q !== '' ? t('无匹配的交付文档。', 'No matching deliverables.') : t('工作台暂无正式交付文档；交办方案或财务核验后，成果卡片会汇总在这里。', 'No formal deliverables yet.')))
              : ce('div', { className: 'dsha-file-grid' }, ...filteredDeliverables.map(item => ce('div', { key: item.dir, style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                  renderDeliverableCard(item,
                    { testId: `dsha-memhub-deliv-${item.dir}`, lang, disabled: primary?.currentSessionId === undefined,
                      onOpen: () => { if (primary?.currentSessionId) openDeliverableInReader(ctx, primary.currentSessionId,
                        { dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}) }) } }),
                  tab === 'deliverables' ? smBtn('ghost', goldenDirs.has(item.dir) ? t('★ 已标为标杆案例', '★ Golden benchmark') : t('☆ 标为标杆案例', '☆ Mark golden'), () =>
                    run(() => store.growthOp({ action: 'toggle-golden', dir: item.dir, title: item.title, ...(item.authorSeatId ? { seatId: item.authorSeatId } : {}) }),
                      t('已更新标杆案例标记', 'Updated golden marker')), { 'data-testid': `dsha-memhub-golden-${item.dir}` }) : null)))) : null)),
      NRiskConfirm({ open: riskConflict !== undefined, title: t('确认采纳外部来源的记忆覆盖？', 'Overwrite memory from external source?'), description: riskConflict
        ? t(`该更新来自外部网页/不可信来源：将覆盖「${riskConflict.existingClaim}」为「${riskConflict.proposedClaim}」。`,
          `Untrusted provenance: replaces "${riskConflict.existingClaim}" with "${riskConflict.proposedClaim}".`) : '',
            acknowledgeLabel: t('我已核实该外部信息可信，确认写入长期记忆', 'I verified this external claim and confirm writing it to memory'), cancelLabel: t('取消', 'Cancel'), closeLabel: t('关闭', 'Close'),
              confirmLabel: t('确认采纳', 'Confirm overwrite'), acknowledged: riskAck, disabled: busy, onAcknowledgedChange: setRiskAck,
                onCancel: () => { setRiskConflict(undefined); setRiskAck(false) },
                  onConfirm: () => { const target = riskConflict; if (target === undefined) return; setRiskConflict(undefined); setRiskAck(false);
                    run(store.resolveConflict(target.id, 'accept_proposed', true), t('已采纳新规矩', 'Accepted new rule')) } }))
  }
}

export function registerMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_MEMORY_PANEL_ID, createMemoryHubPanel(ctx, store), 'cabinet-client: memory hub panel')
}
