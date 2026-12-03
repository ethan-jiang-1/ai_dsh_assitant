/** Native DSH `sidebar.panellist` order 3: AI-native `记忆与成果` (Memory & Vault) panel. */
import type { MemoryConflict } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import { appendMemoryLine, flattenSchedules, loadFilesMap, matchMemoryProposal, overdueCommitments, parseCommitmentRows, parseMemoryItems, readableSessionRef, registerNavPanel, renderConflictDiffCard, renderDeliverableCard, renderInlineBold, renderProposalsCard, updateMemoryLine } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, NFileIcon, NIcon, NInlineEditor, NInput, NRiskConfirm, NTag, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

export const CABINET_MEMORY_PANEL_ID = 'cabinet-memory-hub'
const HUB_KEYS = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md'] as const
type HubTab = 'all' | 'memory' | 'commitments' | 'deliverables'

function MemoryHubIcon({ size = 16 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true }, ce('rect', { x: 3.5, y: 3, width: 13, height: 14, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.4 }), ce('path', { d: 'M6.8 7.4h6.4M6.8 10.6h6.4M6.8 13.8h4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))
}

export function createMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetMemoryHubPanel() {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [files, setFiles] = useState<Readonly<Record<string, string>>>({}), [tab, setTab] = useState<HubTab>('all'), [query, setQuery] = useState('')
    const [quickText, setQuickText] = useState(''), [quickTarget, setQuickTarget] = useState<'USER.md' | 'shared/MEMORY.md'>('USER.md'), [editingKey, setEditingKey] = useState<string | undefined>(), [draftText, setDraftText] = useState('')
    const [inlineEdit, setInlineEdit] = useState<{ readonly key: string; readonly lineIndex: number; readonly value: string } | undefined>()
    const [armedConflictId, setArmedConflictId] = useState<string | undefined>(), [riskConflict, setRiskConflict] = useState<MemoryConflict | undefined>(), [riskAck, setRiskAck] = useState(false), [busy, setBusy] = useState(false)
    const [expandedProv, setExpandedProv] = useState<readonly string[]>([]), [restating, setRestating] = useState<{ readonly id: string; readonly text: string } | undefined>()
    const armTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    const loadAll = (): Promise<void> => loadFilesMap(store, HUB_KEYS).then(setFiles)
    useEffect(() => { let off = false; void store.refresh(true); void loadFilesMap(store, HUB_KEYS).then(map => { if (!off) setFiles(map) }); return () => { off = true } }, [state.manifest.revision, state.conflicts.length, (state.memoryProposals ?? []).map(proposal => proposal.status).join('')])
    useEffect(() => () => { if (armTimerRef.current !== undefined) clearTimeout(armTimerRef.current) }, [])

    const run = (work: Promise<unknown>, okMsg: string, undo?: () => void): void => {
      if (busy) return
      setBusy(true)
      void work.then(async () => { await loadAll(); showCabinetToast(okMsg, { tone: 'success', ...(undo ? { actions: [{ prefix: ' · ', label: tr('撤销', 'Undo', lang), onClick: undo }] } : {}) }) }, (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning', holdMs: 4500 })).finally(() => setBusy(false))
    }
    const saveWithUndo = (key: string, nextContent: string, okMsg: string, onDone?: () => void): void => {
      const prev = files[key] ?? ''
      run(store.saveFile(key, nextContent).then(() => { onDone?.() }), okMsg, () => { void store.saveFile(key, prev).then(() => loadAll()).then(() => showCabinetToast(tr('已撤销修改', 'Reverted', lang), { tone: 'success' })) })
    }
    const submitQuickRemember = (): void => {
      const text = quickText.trim(); if (text === '' || busy) return
      saveWithUndo(quickTarget, appendMemoryLine(files[quickTarget] ?? '', text), quickTarget === 'USER.md' ? tr('已记住到「我的画像与偏好」', 'Saved to Preferences', lang) : tr('已记住到「跨幕僚共享背景」', 'Saved to Shared Context', lang), () => setQuickText(''))
    }
    const startEdit = (key: string): void => { setInlineEdit(undefined); setEditingKey(key); setDraftText(files[key] ?? '') }
    const sourceDirty = editingKey !== undefined && draftText !== (files[editingKey] ?? '')
    const saveEdit = (): void => { if (editingKey !== undefined) saveWithUndo(editingKey, draftText, tr('已保存更新', 'Saved', lang), () => setEditingKey(undefined)) }
    const saveInlineLine = (): void => { if (inlineEdit !== undefined) saveWithUndo(inlineEdit.key, updateMemoryLine(files[inlineEdit.key] ?? '', inlineEdit.lineIndex, inlineEdit.value), tr('已更新该条记忆', 'Memory updated', lang), () => setInlineEdit(undefined)) }
    const onAcceptConflict = (c: MemoryConflict): void => {
      if (c.untrusted) { setRiskConflict(c); setRiskAck(false); return }
      if (armedConflictId !== c.id) {
        setArmedConflictId(c.id); if (armTimerRef.current !== undefined) clearTimeout(armTimerRef.current)
        armTimerRef.current = setTimeout(() => setArmedConflictId(prev => (prev === c.id ? undefined : prev)), 4000); return
      }
      setArmedConflictId(undefined); run(store.resolveConflict(c.id, 'accept_proposed', true), tr('已采纳新规矩', 'Accepted new rule', lang))
    }

    const primary = findPrimarySeat(state), arrivals = state.inboxArrivals ?? [], schedules = flattenSchedules(state)
    const history = state.memoryProposalHistory ?? []
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending'), pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending')
    const q = query.trim().toLowerCase(), matchText = (t: string): boolean => q === '' || t.toLowerCase().includes(q)
    const openNativeSchedules = (): void => { try { ctx.layout?.selectPanel('schedules') } catch { /* optional */ } }

    const renderMemoryCard = (testId: string, title: string, key: 'USER.md' | 'shared/MEMORY.md', emptyHint: string) => {
      const items = parseMemoryItems(files[key]).filter(it => matchText(it.text)), isEditing = editingKey === key
      return ce('section', { className: 'dsha-section', 'data-testid': testId },
        ce('div', { className: 'dsha-sec-hd' },
          ce('span', { className: 'dsha-sec-title' }, title, items.length > 0 ? NTag({ tone: 'quiet', children: String(items.length) }) : null),
          !isEditing ? NButton({ variant: 'ghost', size: 'sm', icon: NIcon('Edit', 13), 'data-testid': `${testId}-edit`, onClick: () => startEdit(key), children: tr('编辑原文', 'Edit source', lang) }) : null),
        ce('div', { className: 'dsha-cab-card' },
          isEditing
            ? ce('div', { className: 'dsha-view-stack' },
                ce('textarea', { className: 'dsha-cab-ta', 'data-testid': `${testId}-ta`, value: draftText, onChange: (e: { target: { value: string } }) => setDraftText(e.target.value), onKeyDown: (e: { key: string; metaKey?: boolean; ctrlKey?: boolean; preventDefault: () => void }) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveEdit() } else if (e.key === 'Escape') setEditingKey(undefined) } }),
                ce('div', { className: 'dsha-save-bar' },
                  ce('span', undefined, sourceDirty ? tr('有未保存的修改 · ⌘S 保存', 'Unsaved changes · ⌘S to save', lang) : tr('原文编辑模式', 'Source editor', lang)),
                  ce('div', { className: 'dsha-cab-row' },
                    NButton({ variant: 'outline', size: 'sm', disabled: busy, onClick: () => setEditingKey(undefined), children: tr('取消', 'Cancel', lang) }),
                    NButton({ variant: 'primary', size: 'sm', disabled: busy, 'data-testid': `${testId}-save`, onClick: saveEdit, children: busy ? tr('保存中…', 'Saving…', lang) : tr('保存修改', 'Save', lang) }))))
            : items.length === 0
              ? ce('div', { className: 'dsha-view-muted' }, q !== '' ? tr('无匹配条目。', 'No matching items.', lang) : emptyHint)
              : ce('ul', { className: 'dsha-mem-list' }, ...items.map(item => {
                const isInline = inlineEdit?.key === key && inlineEdit.lineIndex === item.lineIndex
                // BUG-112: every line answers「它凭什么记这个」with its provenance, and carries
                // 对 / 改 / 别记 / 为什么记这个 without leaving the panel.
                const proposal = matchMemoryProposal(history, item.text)
                const provKey = `${key}:${String(item.lineIndex)}`
                const expanded = expandedProv.includes(provKey)
                const originLabel = proposal === undefined
                  ? tr('来源未记录', 'Provenance unknown', lang)
                  : proposal.origin === 'user-explicit'
                    ? tr('你的原话', 'Your verbatim words', lang)
                    : proposal.origin === 'reflection'
                      ? tr('后台归纳', 'Background reflection', lang)
                      : tr('主理人引申', 'Assistant synthesis', lang)
                return ce('li', { key: String(item.lineIndex), className: 'dsha-mem-item', style: { flexDirection: 'column', alignItems: 'stretch', gap: '4px' } },
                  ce('div', { className: 'dsha-cab-row', style: { gap: '8px', alignItems: 'flex-start' } },
                    isInline ? ce('div', { style: { flex: 1, minWidth: 0 } }, NInlineEditor({ value: inlineEdit.value, label: title, onChange: v => setInlineEdit({ ...inlineEdit, value: v }), onSave: saveInlineLine, onCancel: () => setInlineEdit(undefined) })) : ce('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' } }, ...renderInlineBold(item.text)),
                    !isInline ? ce('span', { className: 'dsha-mem-pencil' }, NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('行内编辑', 'Edit item', lang), title: tr('点击原地修改', 'Edit inline', lang), onClick: () => setInlineEdit({ key, lineIndex: item.lineIndex, value: item.text }), children: NIcon('Edit', 13) })) : null),
                  ce('div', { className: 'dsha-mem-prov', 'data-testid': `${testId}-prov-${String(item.lineIndex)}` },
                    NTag({ tone: proposal === undefined ? 'quiet' : proposal.origin === 'user-explicit' ? 'success' : 'warning', children: originLabel }),
                    proposal?.scope !== undefined ? NTag({ tone: 'quiet', children: tr(`作用域 ${proposal.scope}`, `Scope ${proposal.scope}`, lang) }) : null,
                    proposal?.confidence !== undefined ? NTag({ tone: 'quiet', children: tr(`置信 ${String(Math.round(proposal.confidence * 100))}%`, `Confidence ${String(Math.round(proposal.confidence * 100))}%`, lang) }) : null,
                    proposal?.reviewTrigger !== undefined ? NTag({ tone: 'quiet', children: tr(`复审 ${proposal.reviewTrigger}`, `Review ${proposal.reviewTrigger}`, lang) }) : null,
                    proposal !== undefined ? ce('span', { className: 'dsha-view-muted' }, tr(`来源会话 ${readableSessionRef(state, proposal.sessionId)}`, `From ${readableSessionRef(state, proposal.sessionId)}`, lang)) : ce('span', { className: 'dsha-view-muted' }, tr('（手动编辑或内建模板）', '(manual edit or built-in)', lang)),
                    ce('span', { className: 'dsha-mem-act', style: { marginLeft: 'auto' } },
                      proposal !== undefined && proposal.status === 'pending'
                        ? NButton({ variant: 'primary', size: 'sm', disabled: busy, 'data-testid': `${testId}-accept-${String(item.lineIndex)}`, onClick: () => run(store.resolveMemoryProposal(proposal.id, 'confirm'), tr('已确认记住', 'Confirmed', lang)), children: tr('对', 'Accept', lang) })
                        : null,
                      NButton({ variant: 'ghost', size: 'sm', disabled: busy || isInline, 'data-testid': `${testId}-edit-${String(item.lineIndex)}`, onClick: () => setInlineEdit({ key, lineIndex: item.lineIndex, value: item.text }), children: tr('改', 'Edit', lang) }),
                      proposal !== undefined && proposal.status === 'applied'
                        ? NButton({ variant: 'ghost', size: 'sm', disabled: busy, 'data-testid': `${testId}-forget-${String(item.lineIndex)}`, onClick: () => run(store.resolveMemoryProposal(proposal.id, 'revert'), tr('已剔除这条记忆', 'Forgotten', lang)), children: tr('别记', 'Forget', lang) })
                        : null,
                      proposal !== undefined
                        ? NButton({ variant: 'ghost', size: 'sm', 'aria-expanded': expanded, 'data-testid': `${testId}-why-${String(item.lineIndex)}`, onClick: () => setExpandedProv(prev => (expanded ? prev.filter(k => k !== provKey) : [...prev, provKey])), children: tr('为什么记这个', 'Why this?', lang) })
                        : null,
                      expanded && proposal !== undefined && ctx.uiWorkspace !== undefined
                        ? NButton({ variant: 'ghost', size: 'sm', 'data-testid': `${testId}-jump-${String(item.lineIndex)}`, onClick: () => { ctx.uiWorkspace?.openSession(proposal.sessionId); ctx.layout?.selectPanel(null) }, children: tr('跳回源会话', 'Open source chat', lang) })
                        : null)),
                  expanded && proposal !== undefined
                    ? ce('div', { className: 'dsha-view-muted', 'data-testid': `${testId}-prov-detail-${String(item.lineIndex)}` },
                      proposal.sourceQuote !== undefined ? tr(`原话：「${proposal.sourceQuote}」`, `Verbatim: "${proposal.sourceQuote}"`, lang) : tr('没有逐字原话：这条是主理人的综合判断。', 'No verbatim quote: this line is assistant synthesis.', lang),
                      proposal.synthesis !== undefined ? tr(` · 引申：${proposal.synthesis}`, ` · Inferred: ${proposal.synthesis}`, lang) : null)
                    : null)
              }))))
    }

    const commitmentRows = parseCommitmentRows(files['shared/commitments.md'] ?? '').filter(row => row.status !== 'cancelled' && matchText(row.text))
    const filteredSchedules = schedules.filter(s => matchText(`${s.title} ${s.scheduledAt ?? ''}`))
    const filteredArrivals = arrivals.filter(a => matchText(a.fileName)), filteredDeliverables = state.deliverables.filter(d => matchText(`${d.title} ${d.dir} ${d.authorLabel ?? ''}`))
    const delivTotal = arrivals.length + state.deliverables.length
    const tabs: ReadonlyArray<readonly [HubTab, string]> = [['all', tr('全部', 'All', lang)], ['memory', tr('偏好与共识', 'Memory', lang)], ['commitments', tr('承诺待办', 'Commitments', lang)], ['deliverables', tr(`交付文档 (${String(delivTotal)})`, `Deliverables (${String(delivTotal)})`, lang)]]

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-memory-hub-panel', 'aria-label': tr('记忆与成果', 'Memory & Vault', lang) },
      ce('div', { className: 'dsha-page-scroll' },
        ce('div', { className: 'dsha-page-content' },
          ce('div', { className: 'dsha-page-head' },
            ce('div', { className: 'dsha-cab-row' }, ce('h1', undefined, tr('记忆与成果', 'Memory & Vault', lang)), pendingConflicts.length > 0 ? NTag({ tone: 'warning', children: tr(`${String(pendingConflicts.length)} 条冲突待裁决`, `${String(pendingConflicts.length)} conflicts`, lang) }) : null),
            ce('div', { className: 'dsha-cab-row' },
              NButton({ variant: 'ghost', size: 'sm', icon: NIcon('Clock', 14), onClick: openNativeSchedules, children: tr('自动化任务', 'Schedules', lang) }),
              primary?.currentSessionId ? NButton({ variant: 'outline', size: 'sm', 'data-testid': 'dsha-memhub-back-primary', onClick: () => { ctx.uiWorkspace?.openSession(primary.currentSessionId!); ctx.layout?.selectPanel(null) }, children: tr(`回到${primary.displayName}`, `Back to ${primary.displayName}`, lang) }) : null,
              NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('刷新', 'Refresh', lang), title: tr('刷新', 'Refresh', lang), onClick: () => void Promise.all([store.refresh(true), loadAll()]), children: NIcon('Refresh', 14) }))),

          ce('div', { className: 'dsha-quick-bar', 'data-testid': 'dsha-memhub-quick-remember' },
            NIcon('Think', 15),
            NInput({ value: quickText, onChange: setQuickText, disabled: busy, 'data-testid': 'dsha-memhub-quick-input', 'aria-label': tr('快速记住一条偏好或背景', 'Quickly remember a preference or note', lang), placeholder: tr('告诉主理人记住一条偏好或约定，回车即记…', 'Tell your assistant something to remember, press Enter…', lang), onKeyDown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); submitQuickRemember() } } }),
            NButton({ variant: 'ghost', size: 'sm', disabled: busy, title: tr('切换写入位置', 'Switch target memory', lang), onClick: () => setQuickTarget(prev => (prev === 'USER.md' ? 'shared/MEMORY.md' : 'USER.md')), children: quickTarget === 'USER.md' ? tr('记入：个人偏好', 'To: Preferences', lang) : tr('记入：跨幕僚共识', 'To: Shared', lang) }),
            NButton({ variant: 'primary', size: 'sm', disabled: busy || quickText.trim() === '', 'data-testid': 'dsha-memhub-quick-submit', onClick: submitQuickRemember, children: tr('记住', 'Save', lang) })),

          ce('div', { className: 'dsha-filter-row' },
            ce('div', { className: 'dsha-filter-tabs', role: 'tablist', 'aria-label': tr('内容分区', 'Sections', lang) }, ...tabs.map(([id, label]) => ce('button', { key: id, type: 'button', role: 'tab', 'aria-selected': tab === id, className: `dsha-filter-tab${tab === id ? ' on' : ''}`, onClick: () => setTab(id) }, label))),
            ce('div', { className: 'dsha-search-box' },
              NInput({ type: 'search', value: query, onChange: setQuery, icon: NIcon('Search', 14), 'aria-label': tr('搜索记忆与交付文档', 'Search memory and deliverables', lang), placeholder: tr('搜索记忆、待办或交付…', 'Search memory or files…', lang) }),
              query !== '' ? NButton({ variant: 'ghost', size: 'sm', 'aria-label': tr('清除搜索', 'Clear search', lang), onClick: () => setQuery(''), children: NIcon('Close', 12) }) : null)),

          pendingConflicts.length > 0 ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-conflicts' },
            ce('div', { className: 'dsha-sec-hd' }, ce('span', { className: 'dsha-sec-title' }, NIcon('Warning', 14), tr(`待你裁决的记忆冲突（${String(pendingConflicts.length)}）`, `Memory Conflicts (${String(pendingConflicts.length)})`, lang))),
            ce('div', { className: 'dsha-view-stack' }, ...pendingConflicts.map(c => renderConflictDiffCard(c, { testIdPrefix: 'dsha-memhub-conflict', busy, lang, armed: armedConflictId === c.id, onAccept: () => onAcceptConflict(c), onKeep: () => { setArmedConflictId(undefined); run(store.resolveConflict(c.id, 'keep_existing'), tr('已保留原规矩', 'Kept current rule', lang)) } })))) : null,

          renderProposalsCard(pendingProposals, { testId: 'dsha-memhub-proposals', busy, lang, onConfirm: id => run(store.resolveMemoryProposal(id, 'confirm'), tr('已确认记住', 'Saved to memory', lang)), onDismiss: id => run(store.resolveMemoryProposal(id, 'dismiss'), tr('已忽略', 'Ignored', lang)) }),
          (tab === 'all' || tab === 'memory') ? renderMemoryCard('dsha-memhub-user', tr('我的画像与偏好', 'About Me & Preferences', lang), 'USER.md', tr('尚未记录个人偏好；可在上方输入一句回车即记，或在对话里说「记住：…」。', 'No preferences yet. Use the bar above or say "Remember: ..." in chat.', lang)) : null,
          (tab === 'all' || tab === 'memory') ? renderMemoryCard('dsha-memhub-shared', tr('跨幕僚共享背景', 'Shared Background', lang), 'shared/MEMORY.md', tr('暂无跨幕僚共享共识；确认后的重要背景会自动同步给各专业幕僚。', 'No shared notes yet.', lang)) : null,

          // BUG-114: due promises land in an explicit review queue instead of disappearing.
          (tab === 'all' || tab === 'commitments') && overdueCommitments(files['shared/commitments.md'] ?? '').length > 0
            ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-overdue' },
              ce('div', { className: 'dsha-sec-hd' }, ce('span', { className: 'dsha-sec-title' }, NIcon('Warning', 14), tr(`到期待复审（${String(overdueCommitments(files['shared/commitments.md'] ?? '').length)}）`, `Overdue for review (${String(overdueCommitments(files['shared/commitments.md'] ?? '').length)})`, lang))),
              ce('div', { className: 'dsha-view-stack' }, ...overdueCommitments(files['shared/commitments.md'] ?? '').map(entry => ce('div', { key: entry.id, className: 'dsha-view-item', 'data-testid': `dsha-overdue-${entry.id}` },
                ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                  ce('strong', { style: { fontWeight: 500 } }, entry.text),
                  NTag({ tone: 'warning', children: tr(`到期 ${entry.dueAt?.slice(0, 10) ?? ''}`, `Due ${entry.dueAt?.slice(0, 10) ?? ''}`, lang) })),
                entry.quote !== '' ? ce('div', { className: 'dsha-view-muted' }, tr(`原话：「${entry.quote}」`, `Verbatim: "${entry.quote}"`, lang)) : null,
                restating?.id === entry.id
                  ? NInlineEditor({ value: restating.text, label: entry.text, onChange: v => setRestating({ id: entry.id, text: v }), onSave: () => { const draft = restating; if (draft === undefined) return; run(store.commitmentsOp({ action: 'edit', id: entry.id, text: draft.text }).then(() => setRestating(undefined)), tr('已改口径', 'Restated', lang), () => { void run(store.commitmentsOp({ action: 'edit', id: entry.id, text: entry.text }), tr('已撤销改口径', 'Reverted', lang)) }) }, onCancel: () => setRestating(undefined) })
                  : ce('div', { className: 'dsha-cab-row' },
                    NButton({ variant: 'outline', size: 'sm', disabled: busy, 'data-testid': `dsha-overdue-postpone-${entry.id}`, onClick: () => run(store.commitmentsOp({ action: 'postpone', id: entry.id, days: 1 }), tr('已延期一天', 'Postponed one day', lang)), children: tr('延期 1 天', 'Postpone 1 day', lang) }),
                    NButton({ variant: 'ghost', size: 'sm', disabled: busy, 'data-testid': `dsha-overdue-restate-${entry.id}`, onClick: () => setRestating({ id: entry.id, text: entry.text }), children: tr('改口径', 'Restate', lang) }),
                    NButton({ variant: 'ghost', size: 'sm', disabled: busy, 'data-testid': `dsha-overdue-cancel-${entry.id}`, onClick: () => run(store.commitmentsOp({ action: 'cancel', id: entry.id }), tr('已作废并留痕', 'Cancelled with a trace', lang)), children: tr('作废', 'Cancel', lang) }),
                    entry.sourceSessionId !== 'unknown' && ctx.uiWorkspace !== undefined
                      ? NButton({ variant: 'ghost', size: 'sm', onClick: () => { ctx.uiWorkspace?.openSession(entry.sourceSessionId); ctx.layout?.selectPanel(null) }, children: tr('来源会话', 'Source chat', lang) })
                      : null))))) : null,

          (tab === 'all' || tab === 'commitments') ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-schedules' },
            ce('div', { className: 'dsha-sec-hd' }, ce('span', { className: 'dsha-sec-title' }, NIcon('Clock', 14), tr('承诺待办与定时提醒', 'Commitments & Reminders', lang)), NButton({ variant: 'ghost', size: 'sm', onClick: openNativeSchedules, children: tr('管理定时任务 →', 'Manage schedules →', lang) })),
            filteredSchedules.length === 0 && commitmentRows.length === 0
              ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, q !== '' ? tr('无匹配的待办或提醒。', 'No matching commitments.', lang) : tr('暂无待跟踪的承诺事项，定时提醒由左侧「自动化任务」统一管理。', 'No open commitments. Manage recurring reminders in Automations.', lang)), NButton({ variant: 'outline', size: 'sm', onClick: openNativeSchedules, children: tr('查看自动化任务', 'Open Automations', lang) }))
              : ce('div', { className: 'dsha-cab-card' }, filteredSchedules.length > 0 ? ce('div', { className: 'dsha-cab-row' }, ...filteredSchedules.map(s => NTag({ tone: 'info', children: `${s.title}${s.scheduledAt ? ` · ${s.scheduledAt}` : ''}` }))) : null, commitmentRows.length > 0 ? ce('ul', { className: 'dsha-mem-list' }, ...commitmentRows.map(row => ce('li', { key: row.id, className: 'dsha-mem-item', 'data-testid': `dsha-commit-${row.id}` },
              ce('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' } }, ...renderInlineBold(row.text)),
              row.status === 'done' ? NTag({ tone: 'quiet', children: tr('已完成', 'Done', lang) }) : row.dueAt !== '' ? NTag({ tone: 'info', children: tr(`到期 ${row.dueAt.slice(0, 10)}`, `Due ${row.dueAt.slice(0, 10)}`, lang) }) : null))) : null)) : null,

          (tab === 'all' || tab === 'deliverables') ? ce('section', { className: 'dsha-section', 'data-testid': 'dsha-memhub-deliverables' },
            ce('div', { className: 'dsha-sec-hd' }, ce('span', { className: 'dsha-sec-title' }, NIcon('DeliverDoc', 14), tr(`收件箱与正式交付文档（${String(delivTotal)}）`, `Inbox & Deliverables (${String(delivTotal)})`, lang))),
            filteredArrivals.length > 0 ? ce('div', { className: 'dsha-cab-card' }, ...filteredArrivals.map(a => ce('div', { key: a.id, className: 'dsha-mem-item' }, ce('span', { className: 'dsha-cab-row', style: { flex: 1, minWidth: 0, flexWrap: 'nowrap' } }, NFileIcon({ path: a.fileName, size: 18 }), ce('span', { style: { minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' } }, a.fileName)), ce('div', { className: 'dsha-cab-row' }, NButton({ variant: 'ghost', size: 'sm', disabled: busy, onClick: () => run(store.inboxOp(a.id, 'dismiss'), tr('已忽略', 'Dismissed', lang)), children: tr('忽略', 'Dismiss', lang) }), NButton({ variant: 'primary', size: 'sm', disabled: busy, onClick: () => run(store.inboxOp(a.id, 'dispatch'), tr('已派发给主理人拆解', 'Dispatched', lang)), children: tr('交给主理人拆解', 'Analyze', lang) }))))) : null,
            filteredDeliverables.length === 0
              ? ce('div', { className: 'dsha-empty-row' }, ce('span', undefined, q !== '' ? tr('无匹配的交付文档。', 'No matching deliverables.', lang) : tr('工作台暂无正式交付文档；交办方案或财务核验后，成果卡片会汇总在这里。', 'No formal deliverables yet.', lang)))
              : ce('div', { className: 'dsha-file-grid' }, ...filteredDeliverables.map(item => renderDeliverableCard(item, { testId: `dsha-memhub-deliv-${item.dir}`, lang, disabled: primary?.currentSessionId === undefined, onOpen: () => { if (primary?.currentSessionId) openDeliverableInReader(ctx, primary.currentSessionId, { dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}) }) } })))) : null)),

      NRiskConfirm({
        open: riskConflict !== undefined, title: tr('确认采纳外部来源的记忆覆盖？', 'Overwrite memory from external source?', lang),
        description: riskConflict ? tr(`该更新来自外部网页/不可信来源：将覆盖「${riskConflict.existingClaim}」为「${riskConflict.proposedClaim}」。`, `Untrusted provenance: replaces "${riskConflict.existingClaim}" with "${riskConflict.proposedClaim}".`, lang) : '',
        acknowledgeLabel: tr('我已核实该外部信息可信，确认写入长期记忆', 'I verified this external claim and confirm writing it to memory', lang),
        cancelLabel: tr('取消', 'Cancel', lang), closeLabel: tr('关闭', 'Close', lang), confirmLabel: tr('确认采纳', 'Confirm overwrite', lang),
        acknowledged: riskAck, disabled: busy, onAcknowledgedChange: setRiskAck,
        onCancel: () => { setRiskConflict(undefined); setRiskAck(false) },
        onConfirm: () => { const target = riskConflict; if (target === undefined) return; setRiskConflict(undefined); setRiskAck(false); run(store.resolveConflict(target.id, 'accept_proposed', true), tr('已采纳新规矩', 'Accepted new rule', lang)) },
      }))
  }
}

export function registerMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): void {
  const NavIcon = (props: { readonly size?: number }) => {
    const snap = useCabinetState(store), count = snap.conflicts.filter(c => c.status === 'pending').length + (snap.memoryProposals ?? []).filter(p => p.status === 'pending').length
    return ce('span', { style: { position: 'relative', display: 'inline-flex' } }, ce(MemoryHubIcon, props), count > 0 ? ce('span', { className: 'dsha-nav-badge', 'data-testid': 'dsha-nav-memory-badge' }, String(count)) : null)
  }
  registerNavPanel(ctx, { id: CABINET_MEMORY_PANEL_ID, order: 3, label: () => tr('记忆与成果', 'Memory & Vault'), icon: NavIcon, body: createMemoryHubPanel(ctx, store), effectLabel: 'cabinet-client: memory hub panel' })
}
