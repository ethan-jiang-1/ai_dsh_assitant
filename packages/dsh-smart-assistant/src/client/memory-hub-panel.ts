/** AI-native `记忆与成果` (Memory & Vault) panel, opened from the sidebar footer utilities. */
import type { GrowthProposalRecord, KnowledgeSearchHit, MemoryConflict } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import {
  appendMemoryLine, commitmentStatusTag, flattenSchedules, fmtScheduleAt, loadFilesStatus, matchMemoryProposal,
  openSchedulesPanel, openSessionAndClose, overdueCommitments, parseCommitmentRows, parseMemoryItems,
  readableSessionRef, registerNavPanel, renderConflictDiffCard, renderDeliverableCard, renderInlineBold,
  renderProposalsCard, updateMemoryLine, type FileLoadMap,
} from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useT } from './chrome/i18n'
import {
  NFileIcon, NIcon, NInlineEditor, NInput, NRiskConfirm, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, dv, nTag, onVal, saveBarUi, sc, smBtn, sp, st, tid, toastOk, toastWarn,
  useBusyLock,
} from './chrome/primitives'
import { createElement as ce, reactSurface, type El } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

export const CABINET_MEMORY_PANEL_ID = 'cabinet-memory-hub'
const HUB_KEYS = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md'] as const
type HubTab = 'all' | 'memory' | 'kb' | 'skills' | 'commitments' | 'deliverables'
interface HubSkillItem { slug: string
  title: string
  description: string
  scope: 'bundled' | 'shared' | 'seat'
  ownerSeatId?: string
  seats?: readonly string[]
  body: string
  hits: number
  negativeCount: number }

interface EditSkillState {
  slug: string
  title: string
  description: string
  body: string
  originalBody: string
  scope: string
  seats: readonly string[]
  originalSeats: readonly string[]
}
type RiskModalState = { kind: 'conflict'; item: MemoryConflict } | { kind: 'growth'; item: GrowthProposalRecord; bodyDraft?: string }
const ORIGIN_LABEL: Readonly<Record<string, readonly [zh: string, en: string]>> = { reflection: ['后台归纳', 'Background reflection'] }
function memoryBadge(p: { origin: string; sourceQuote?: string } | undefined, lang: 'zh' | 'en'): { tone: 'quiet' | 'success' | 'neutral' | 'warning'; label: string } {
  if (p == null) return { tone: 'quiet', label: tr('来源未记录', 'Provenance unknown', lang) }
  if (p.origin === 'user-explicit') return typeof p.sourceQuote === 'string' && p.sourceQuote.trim() !== '' ? { tone: 'success', label: tr('你的原话', 'Your verbatim words', lang) }
    : { tone: 'neutral', label: tr('你确认记入（无逐字原话）', 'Confirmed (no verbatim quote)', lang) }
  const pair = ORIGIN_LABEL[p.origin] ?? ['主理人引申', 'Assistant synthesis'] as const
  return { tone: 'warning', label: tr(pair[0], pair[1], lang) }
}
const sec = (testId: string, ...kids: Array<El | null>) => ce('section', { className: 'dsha-section', 'data-testid': testId }, ...kids)
const emptyRow = (msg: string, extra?: El | null, testId?: string) => ce('div', { className: 'dsha-empty-row', ...(testId ? tid(testId) : {}) }, sp( msg), extra ?? null)
const secHead = (iconName: Parameters<typeof NIcon>[0], title: string, extra?: El | null) =>
  dv('dsha-sec-hd', sc('dsha-sec-title', NIcon(iconName, 14), title), extra ?? null)

export function createMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): () => El {
  return function CabinetMemoryHubPanel() {
    const [lang, t] = useT(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [fileState, setFileState] = useState<FileLoadMap>({ files: {}, ready: {}, shas: {} })
    const { files, ready: fileReady, shas } = fileState
    const [tab, setTab] = useState<HubTab>('all'), [query, setQuery] = useState(''), [quickText, setQuickText] = useState('')
    const [quickTarget, setQuickTarget] = useState<'USER.md' | 'shared/MEMORY.md'>('USER.md')
    const [editingKey, setEditingKey] = useState<string>(), [draftText, setDraftText] = useState('')
    const [inlineEdit, setInlineEdit] = useState<{ key: string; lineIndex: number; value: string; original: string }>()
    const [inlineDiscardTarget, setInlineDiscardTarget] = useState<{ key: string; lineIndex: number; value: string }>()
    const [armedConflictId, setArmedConflictId] = useState<string>(), [riskModal, setRiskModal] = useState<RiskModalState>()
    const [riskAck, setRiskAck] = useState(false), [busy, lock] = useBusyLock()
    const [expandedProv, setExpandedProv] = useState<readonly string[]>([])
    const [restating, setRestating] = useState<{ id: string; text: string; original: string }>()
    const [discardTarget, setDiscardTarget] = useState<string>()
    const [memSeatId, setMemSeatId] = useState(''), [seatMem, setSeatMem] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; text: string }>({ status: 'idle', text: '' }),
      [seatMemTick, setSeatMemTick] = useState(0)
    const [kbQuery, setKbQuery] = useState(''), [kbHits, setKbHits] = useState<readonly KnowledgeSearchHit[]>([]), [kbMeta, setKbMeta] = useState<string>()
    const [skills, setSkills] = useState<readonly HubSkillItem[]>([]), [editSkill, setEditSkill] = useState<EditSkillState>(),
      [skillDiscard, setSkillDiscard] = useState<{ kind: 'close' } | { kind: 'tab'; tab: HubTab } | { kind: 'skill'; next: EditSkillState }>(),
      [growthDrafts, setGrowthDrafts] = useState<Readonly<Record<string, string>>>({}), [exportMd, setExportMd] = useState<string>()
    const armTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), loadSeqRef = useRef(0), aliveRef = useRef(true)

    const applyFiles = (next: FileLoadMap): void =>{  setFileState(prev => ({
      files: Object.fromEntries(HUB_KEYS.map(k => [k, next.ready[k] ? (next.files[k] ?? '') : (prev.files[k] ?? '')])),
      ready: next.ready,
      shas: Object.fromEntries(HUB_KEYS.map(k => [k, next.ready[k] ? (next.shas?.[k] ?? '') : (prev.shas?.[k] ?? '')]).filter(([, v]) => v !== '')),
    })) }
    const isReady = (k: string): boolean => fileReady[k] === true, failedKeys = HUB_KEYS.filter(k => fileReady[k] === false)
    const notReadyErr = (): void =>{  toastWarn(t('原文件未加载完成，请先重试再保存。', 'File not loaded; retry first.'), { holdMs: 4500 }) }
    const loadAll = (): Promise<void> => {
      const seq = ++loadSeqRef.current
      return loadFilesStatus(store, HUB_KEYS).then((map) => { if (aliveRef.current && seq === loadSeqRef.current) applyFiles(map) })
    }
    const loadSkills = (): void => {
      void store.growthOp<{ skills?: readonly HubSkillItem[] }>({ action: 'list-skills' }).then((r) => { if (aliveRef.current && Array.isArray(r.skills)) setSkills(r.skills) }, () => {}) }
    const conflictSig = state.conflicts.map(c => `${c.id}:${c.status}`).join(','), propSig = (state.memoryProposals ?? []).map(p => `${p.id}:${p.status}`).join(',')
    useEffect(() => { void store.refresh(true); void loadAll() }, [state.manifest.revision, conflictSig, propSig])
    useEffect(() => { if (tab === 'skills') loadSkills() }, [tab])
    useEffect(() => {
      if (memSeatId === '') { setSeatMem({ status: 'idle', text: '' }); return }
      let off = false; setSeatMem(prev => ({ status: 'loading', text: prev.text }))
      void store.readFile(`advisors/${memSeatId}/MEMORY.md`).then((r) => { if (!off) setSeatMem({ status: 'ready', text: r.content }) }, () => { if (!off) setSeatMem({ status: 'error', text: '' }) })
      return () => { off = true }
    }, [memSeatId, seatMemTick, state.manifest.revision, conflictSig, propSig])
    useEffect(() => () => { aliveRef.current = false; if (armTimerRef.current != null) clearTimeout(armTimerRef.current) }, [])

    const onErr = (e: unknown, holdMs?: number): void =>{  toastWarn(fmtErr(e, lang), holdMs ? { holdMs } : undefined) }
    const run = (work: Promise<unknown> | (() => Promise<unknown>), okMsg: string, undo?: () => void): void =>{  lock(() =>
      (typeof work === 'function' ? work() : work).then(async () => {
        await loadAll(); toastOk(okMsg, undo ? { actions: [{ prefix: ' · ', label: t('撤销', 'Undo'), onClick: undo }] } : undefined)
      }, (e) =>{  onErr(e, 4500) })) }
    const saveWithUndo = (key: string, nextContent: string, okMsg: string, onDone?: () => void): void => {
      if (!isReady(key)) { notReadyErr(); return }
      const prev = files[key] ?? '', expectedSha = shas?.[key]
      run(() => store.saveFile(key, nextContent, expectedSha).then(() => onDone?.()), okMsg, () => {
        void store.readFile(key).then(cur => cur.content !== nextContent
          ? toastWarn(t('文件已有新改动，无法自动一键撤销。', 'File changed since edit; cannot auto-undo.'))
          : store.saveFile(key, prev, cur.sha256).then(() => loadAll()).then(() =>{  toastOk(t('已撤销修改', 'Reverted')) })).catch((e) =>{  onErr(e) })
      })
    }
    const submitQuickRemember = (): void => {
      const text = quickText.trim()
      if (text !== '' && !busy) saveWithUndo(quickTarget, appendMemoryLine(files[quickTarget] ?? '', text), quickTarget === 'USER.md' ? t('已记住到「我的画像与偏好」', 'Saved to Preferences')
        : t('已记住到「跨幕僚共享背景」', 'Saved to Shared Context'), () =>{  setQuickText('') })
    }
    const sourceDirty = editingKey != null && draftText !== (files[editingKey] ?? '')
    const applySwitchEdit = (target: string | undefined): void => { setDiscardTarget(undefined)
      setInlineEdit(undefined)
      setEditingKey(target)
      setDraftText(target != null ? (files[target] ?? '') : '') }
    const startEdit = (key: string): void =>{  !isReady(key) ? notReadyErr() : sourceDirty ? setDiscardTarget(key) : applySwitchEdit(key) }
    const cancelSourceEdit = (): void =>{  sourceDirty ? setDiscardTarget('__close__') : applySwitchEdit(undefined) }
    const saveEdit = (): void => { if (editingKey != null) saveWithUndo(editingKey, draftText, t('已保存更新', 'Saved'), () =>{  applySwitchEdit(undefined) }) }
    const inlineDirty = inlineEdit != null && inlineEdit.value !== inlineEdit.original
    const beginInlineEdit = (key: string, lineIndex: number, value: string): void => {
      if (inlineEdit != null && (inlineEdit.key !== key || inlineEdit.lineIndex !== lineIndex) && inlineDirty) {
        setInlineDiscardTarget({ key, lineIndex, value })
        return
      }
      setInlineDiscardTarget(undefined)
      setInlineEdit({ key, lineIndex, value, original: value })
    }
    const discardInlineEdit = (): void => {
      const target = inlineDiscardTarget
      setInlineDiscardTarget(undefined)
      if (target != null) setInlineEdit({ ...target, original: target.value })
    }
    const saveInlineLine = (): void => {
      if (inlineEdit == null) return
      if (inlineEdit.value.replace(/\r?\n/gu, ' ').trim() === '') { toastWarn(t('内容不能为空；如需删除请点「别记」或用「编辑原文」。', 'Cannot be empty; use Forget or Edit source to delete.')); return }
      saveWithUndo(inlineEdit.key, updateMemoryLine(files[inlineEdit.key] ?? '', inlineEdit.lineIndex, inlineEdit.value), t('已更新该条记忆', 'Memory updated'),
        () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) })
    }
    const onAcceptConflict = (c: MemoryConflict): void => {
      if (c.untrusted) { setRiskModal({ kind: 'conflict', item: c }); setRiskAck(false); return }
      if (armedConflictId !== c.id) {
        setArmedConflictId(c.id)
        if (armTimerRef.current != null) clearTimeout(armTimerRef.current)
        armTimerRef.current = setTimeout(() =>{  setArmedConflictId(prev => (prev === c.id ? undefined : prev)) }, 4000)
        return
      }
      setArmedConflictId(undefined); run(() => store.resolveConflict(c.id, 'accept_proposed', true), t('已采纳新规矩', 'Accepted new rule'))
    }
    const resolveGrowthProposal = (p: GrowthProposalRecord, decision: 'confirm' | 'dismiss', bodyDraft?: string): void => {
      const edits = p.kind === 'skill' && decision === 'confirm' && bodyDraft != null && bodyDraft !== (p.skillBody ?? '') ? { body: bodyDraft } : undefined
      run(() => store.growthOp({ action: 'resolve', id: p.id, decision, ...(edits ? { edits } : {}) }).then(() => {
        if (tab === 'skills') loadSkills()
      }), decision === 'confirm' ? t('已批准并生效', 'Approved and applied') : t('已忽略提案', 'Dismissed proposal'))
    }
    const onApproveGrowth = (p: GrowthProposalRecord): void => {
      const draft = p.kind === 'skill' ? (growthDrafts[p.id] ?? p.skillBody ?? '') : undefined
      if (p.untrustedContext) { setRiskModal({ kind: 'growth', item: p, ...(draft != null ? { bodyDraft: draft } : {}) }); setRiskAck(false); return }
      resolveGrowthProposal(p, 'confirm', draft)
    }
    const runKbSearch = (): void => {
      const term = kbQuery.trim(); if (!term || busy) return
      void store.searchKnowledge(term).then((r) => {
        if (!aliveRef.current) return
        setKbHits(r.hits); setKbMeta(t(`命中 ${r.hits.length} 条（索引 ${r.indexedFiles} 份）`, `${r.hits.length} hit(s) / ${r.indexedFiles} file(s)`))
      }, onErr)
    }
    const skillDirty = editSkill != null && (editSkill.body !== editSkill.originalBody || editSkill.seats.join(',') !== editSkill.originalSeats.join(','))
    const applySkillTarget = (target: { kind: 'close' } | { kind: 'tab'; tab: HubTab } | { kind: 'skill'; next: EditSkillState }): void => {
      setSkillDiscard(undefined)
      if (target.kind === 'close') setEditSkill(undefined)
      else if (target.kind === 'tab') { setEditSkill(undefined); setTab(target.tab) }
      else setEditSkill(target.next)
    }
    const switchTab = (next: HubTab): void => {
      if (next === tab) return
      if (skillDirty) { setSkillDiscard({ kind: 'tab', tab: next }); return }
      setSkillDiscard(undefined); setTab(next)
    }
    const openSkillEditor = (sk: HubSkillItem): void => {
      const next: EditSkillState = { slug: sk.slug, title: sk.title, description: sk.description, body: sk.body, originalBody: sk.body,
        scope: sk.scope === 'seat' && sk.ownerSeatId ? sk.ownerSeatId : 'shared', seats: sk.seats ?? [], originalSeats: sk.seats ?? [] }
      if (skillDirty && editSkill?.slug !== sk.slug) { setSkillDiscard({ kind: 'skill', next }); return }
      setSkillDiscard(undefined); setEditSkill(next)
    }
    const cancelSkillEdit = (): void => { if (skillDirty) setSkillDiscard({ kind: 'close' }); else { setSkillDiscard(undefined); setEditSkill(undefined) } }
    const saveSkillEdit = (): void => {
      if (!editSkill || busy) return
      if (editSkill.body.trim() === '') { toastWarn(t('打法正文不能为空，请填写具体执行步骤。', 'Skill body cannot be empty.')); return }
      const { slug, title, description, body, scope, seats } = editSkill
      run(() => store.growthOp<{ skills?: readonly HubSkillItem[] }>({ action: 'save-skill', slug, title, description, body, targetScope: scope, seats }).then((r) => {
        if (Array.isArray(r.skills)) setSkills(r.skills); setSkillDiscard(undefined); setEditSkill(undefined) }), t('打法已更新', 'Skill updated'))
    }

    const primary = findPrimarySeat(state), arrivals = state.inboxArrivals ?? []
    const schedules = flattenSchedules(state), history = state.memoryProposalHistory ?? []
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending'), pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending')
    const pendingGrowth = (state.growthProposals ?? []).filter(p => p.status === 'pending')
    const q = query.trim().toLowerCase(), matchText = (s: string): boolean => q === '' || s.toLowerCase().includes(q), openNativeSchedules = () =>{  openSchedulesPanel(ctx) }
    const overdue = overdueCommitments(files['shared/commitments.md'] ?? ''), overdueIds = new Set(overdue.map(o => o.id))
    const filteredConflicts = pendingConflicts.filter(c => matchText(`${c.targetFile} ${c.existingClaim} ${c.proposedClaim}`))
    const filteredProposals = pendingProposals.filter(p => matchText(p.bullet)), filteredOverdue = overdue.filter(o => matchText(`${o.text} ${o.quote}`))
    const filteredGrowth = pendingGrowth.filter(p => matchText(`${p.title} ${p.summary}`)
      && (tab === 'all' || (tab === 'skills' && p.kind === 'skill') || (tab === 'kb' && p.kind === 'knowledge')))
    const goldenDirs = new Set((state.growthTelemetry?.goldenDeliverables ?? []).map(g => g.dir))
    const kbCollections = [...new Map(Object.values(state.knowledgeBySeat ?? {}).flat().map(c => [c.id, c])).values()]

    const tSave = t('保存', 'Save'), tRetry = t('重试加载', 'Retry'), tDismiss = t('忽略', 'Dismiss')
    const saveBar = (o: Parameters<typeof saveBarUi>[2]) => saveBarUi(t, busy, o)
    const renderMemoryCard = (testId: string, title: string, key: 'USER.md' | 'shared/MEMORY.md', emptyHint: string) => {
      const items = parseMemoryItems(files[key]).filter(it => matchText(it.text))
      const isEditing = editingKey === key, cardReady = isReady(key), cardFailed = fileReady[key] === false
      return sec(testId,
        dv('dsha-sec-hd',
          sc('dsha-sec-title', title, items.length > 0 ? nTag('quiet', String(items.length)) : null),
          !isEditing ? smBtn('ghost', t('编辑原文', 'Edit source'), () =>{  startEdit(key) }, { disabled: !cardReady, icon: NIcon('Edit', 13), 'data-testid': `${testId}-edit` }) : null),
        card([
          isEditing ? stack([
            ce('textarea', { className: 'dsha-cab-ta', 'data-testid': `${testId}-ta`, value: draftText, onChange: onVal((v) => { setDiscardTarget(undefined); setDraftText(v) }),
              onKeyDown: (e: { key: string; metaKey?: boolean; ctrlKey?: boolean; preventDefault: () => void }) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveEdit() } else if (e.key === 'Escape') cancelSourceEdit()
              } }),
            saveBar({ discarding: discardTarget != null, dirty: sourceDirty, dirtyMsg: t('有未保存的修改 · ⌘S 保存', 'Unsaved changes · ⌘S to save'), cleanMsg: t('原文编辑模式', 'Source editor'),
              onKeep: () =>{  setDiscardTarget(undefined) }, onCancel: cancelSourceEdit, onDiscard: () =>{  applySwitchEdit(discardTarget === '__close__' ? undefined : discardTarget) }, onSave: saveEdit,
              saveLabel: busy ? t('保存中…', 'Saving…') : t('保存修改', 'Save'), saveDisabled: busy, discardId: `${testId}-discard-confirm`, saveId: `${testId}-save` }),
          ])
            : cardFailed ? emptyRow(t('加载原文失败，为保护既有记忆已暂停编辑。', 'Failed to load file; editing disabled to prevent overwrite.'), smBtn('outline', tRetry, () => void loadAll()), `${testId}-error`)
              : !items.length ? muted(q !== '' ? t('无匹配条目。', 'No matching items.') : emptyHint)
                : ce('ul', { className: 'dsha-mem-list' }, ...items.map((item) => {
                  const isInline = inlineEdit?.key === key && inlineEdit.lineIndex === item.lineIndex
                  const proposal = matchMemoryProposal(history, item.text, key)
                  const provKey = `${key}:${item.lineIndex}`, expanded = expandedProv.includes(provKey)
                  const badge = memoryBadge(proposal, lang), hasQuote = typeof proposal?.sourceQuote === 'string' && proposal.sourceQuote.trim() !== ''
                  const metaTags = [proposal?.scope != null ? t(`作用域 ${proposal.scope}`, `Scope ${proposal.scope}`) : undefined,
                    proposal?.confidence != null ? t(`置信 ${String(Math.round(proposal.confidence * 100))}%`, `Confidence ${String(Math.round(proposal.confidence * 100))}%`) : undefined,
                    proposal?.reviewTrigger != null ? t(`复审 ${proposal.reviewTrigger}`, `Review ${proposal.reviewTrigger}`) : undefined].filter((x): x is string => x != null)
                  return ce('li', { key: String(item.lineIndex), className: 'dsha-mem-item dsha-col4', style: { alignItems: 'stretch' } },
                    row([
                      isInline ? dv('dsha-col4-flex',
                        NInlineEditor({
                          value: inlineEdit.value, label: title, onChange: (v) => { setInlineEdit({ ...inlineEdit, value: v }) },
                          onSave: saveInlineLine, onCancel: () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) },
                        }),
                        saveBar({ discarding: inlineDiscardTarget != null, dirty: inlineDirty, dirtyMsg: t('有未保存的修改 · Enter 保存 / Esc 取消', 'Unsaved changes · Enter to save / Esc to cancel'),
                          cleanMsg: t('行内编辑模式', 'Inline editor'), onKeep: () =>{  setInlineDiscardTarget(undefined) }, onCancel: () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) },
                          onDiscard: discardInlineEdit, onSave: saveInlineLine, saveLabel: tSave, saveDisabled: busy || !inlineDirty, cancelId: `${testId}-inline-cancel`,
                          discardId: `${testId}-inline-discard`, saveId: `${testId}-inline-save` }))
                        : sc('dsha-wrap-txt', ...renderInlineBold(item.text)),
                      !isInline && cardReady ? sc('dsha-mem-pencil',
                        smBtn('ghost', NIcon('Edit', 13), () =>{  beginInlineEdit(key, item.lineIndex, item.text) }, { 'aria-label': t('行内编辑', 'Edit item'), title: t('点击原地修改', 'Edit inline') }))
                        : null,
                    ], { style: { gap: '8px', alignItems: 'flex-start' } }),
                    ce('div', { className: 'dsha-mem-prov', 'data-testid': `${testId}-prov-${item.lineIndex}` },
                      nTag(badge.tone, badge.label),
                      sc('dsha-view-muted', proposal != null
                        ? t(`来源会话 ${readableSessionRef(state, proposal.sessionId)}`, `From ${readableSessionRef(state, proposal.sessionId)}`) : t('（手动编辑或内建模板）', '(manual edit or built-in)')),
                      ce('span', { className: 'dsha-mem-act', style: { marginLeft: 'auto' } },
                        proposal?.status === 'pending'
                          ? smBtn('primary', t('对', 'Accept'), () =>{  run(store.resolveMemoryProposal(proposal.id, 'confirm'), t('已确认记住', 'Confirmed')) },
                            tid(`${testId}-accept-${item.lineIndex}`, { disabled: busy })) : null,
                        smBtn('ghost', t('改', 'Edit'), () =>{  beginInlineEdit(key, item.lineIndex, item.text) },
                          tid(`${testId}-edit-${item.lineIndex}`, { disabled: busy || isInline || !cardReady })),
                        cardReady
                          ? smBtn('ghost', t('别记', 'Forget'), () => {
                            if (proposal?.status === 'applied') {
                              run(store.resolveMemoryProposal(proposal.id, 'revert'), t('已剔除这条记忆', 'Forgotten'))
                            } else {
                              saveWithUndo(key, updateMemoryLine(files[key] ?? '', item.lineIndex, ''), t('已剔除这条记忆', 'Forgotten'))
                            }
                          }, tid(`${testId}-forget-${item.lineIndex}`, { disabled: busy || isInline })) : null,
                        proposal != null ? smBtn('ghost', t('为什么记这个', 'Why this?'), () =>{  setExpandedProv(prev => (expanded ? prev.filter(k => k !== provKey) : [...prev, provKey])) },
                          { 'aria-expanded': expanded, 'data-testid': `${testId}-why-${item.lineIndex}` }) : null,
                        expanded && proposal != null && ctx.uiWorkspace != null
                          ? smBtn('ghost', t('跳回源会话', 'Open source chat'), () =>{  openSessionAndClose(ctx, proposal.sessionId) },
                            tid(`${testId}-jump-${item.lineIndex}`)) : null)),
                    expanded && proposal != null ? ce('div', { className: 'dsha-view-muted', 'data-testid': `${testId}-prov-detail-${item.lineIndex}` },
                      hasQuote ? t(`原话：「${proposal.sourceQuote}」`, `Verbatim: "${proposal.sourceQuote}"`) : proposal.origin === 'user-explicit'
                        ? t('由你确认记入（未附逐字原话引文）。', 'Confirmed by you (no verbatim quote recorded).') : t('没有逐字原话：这条是主理人的综合判断。', 'No verbatim quote: this line is assistant synthesis.'),
                      proposal.synthesis != null ? t(` · 引申：${proposal.synthesis}`, ` · Inferred: ${proposal.synthesis}`) : null,
                      metaTags.length > 0 ? row(metaTags.map(m => nTag('quiet', m)), { style: { marginTop: '4px', gap: '4px' } }) : null) : null)
                }))]))
    }

    const commitmentRows = parseCommitmentRows(files['shared/commitments.md'] ?? '').filter(r => r.status !== 'cancelled' && !overdueIds.has(r.id) && matchText(r.text))
    const filteredSchedules = schedules.filter(s => matchText(`${s.title} ${s.scheduledAt ?? ''}`)), filteredArrivals = arrivals.filter(a => matchText(a.fileName))
    const filteredDeliverables = state.deliverables.filter(d => matchText(`${d.title} ${d.dir} ${d.authorLabel ?? ''}`)), delivTotal = arrivals.length + state.deliverables.length
    const tabs: ReadonlyArray<readonly [HubTab, string]> = [
      ['all', t('全部', 'All')], ['memory', t('偏好与共识', 'Memory')], ['kb', t('资料库', 'Knowledge')],
      ['skills', t('打法库', 'Skills')], ['commitments', t('承诺待办', 'Commitments')],
      ['deliverables', t(`交付文档 (${delivTotal})`, `Deliverables (${delivTotal})`)],
    ]

    return ce('section', { className: 'dsha-page', 'data-testid': 'dsha-memory-hub-panel', 'aria-label': t('记忆与成果', 'Memory & Vault') },
      dv('dsha-page-scroll',
        dv('dsha-page-content',
          dv('dsha-page-head',
            row([ce('h1', undefined, t('记忆与成果', 'Memory & Vault')), pendingConflicts.length > 0
              ? nTag('warning', t(`${pendingConflicts.length} 条冲突待裁决`, `${pendingConflicts.length} conflicts`)) : null]),
            row([
              smBtn('ghost', t('自动化任务', 'Schedules'), openNativeSchedules, { icon: NIcon('Clock', 14) }),
              primary?.currentSessionId
                ? smBtn('outline', t(`回到${primary.displayName}`, `Back to ${primary.displayName}`), () =>{  openSessionAndClose(ctx, primary.currentSessionId) },
                  tid('dsha-memhub-back-primary')) : null,
              smBtn('ghost', NIcon('Refresh', 14), () => { void Promise.all([store.refresh(true), loadAll()]); if (tab === 'skills') loadSkills(); if (memSeatId !== '') setSeatMemTick(n => n + 1) },
                { 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') }),
            ])),

          ce('div', { className: 'dsha-quick-bar', 'data-testid': 'dsha-memhub-quick-remember' },
            NIcon('Think', 15),
            NInput({ value: quickText, onChange: setQuickText, disabled: busy, 'data-testid': 'dsha-memhub-quick-input', 'aria-label': t('快速记住一条偏好或背景', 'Quickly remember a preference or note'),
              placeholder: t('告诉主理人记住一条偏好或约定，回车即记…', 'Tell your assistant something to remember, press Enter…'),
              onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault()
                submitQuickRemember() } } }),
            smBtn('ghost', quickTarget === 'USER.md' ? t('记入：个人偏好', 'To: Preferences') : t('记入：跨幕僚共识', 'To: Shared'), () =>{
              setQuickTarget(prev => (prev === 'USER.md' ? 'shared/MEMORY.md' : 'USER.md')) }, { disabled: busy, title: t('切换写入位置', 'Switch target memory') }),
            smBtn('primary', t('记住', 'Save'), submitQuickRemember, tid('dsha-memhub-quick-submit', { disabled: busy || quickText.trim() === '' || !isReady(quickTarget) }))),
          failedKeys.length > 0 ? ce('div', { className: 'dsha-cab-notice err', 'data-testid': 'dsha-memhub-load-error' },
            t(`部分文件读取失败（${failedKeys.join(', ')}），写入已锁定以防误清空：`, `Failed to load (${failedKeys.join(', ')}); writes locked to protect existing data:`), ' ',
            smBtn('ghost', tRetry, () => void loadAll())) : null,

          dv('dsha-filter-row',
            ce('div', { className: 'dsha-filter-tabs', role: 'tablist', 'aria-label': t('内容分区', 'Sections') },
              ...tabs.map(([id, label]) =>
                ce('button', { key: id, type: 'button', role: 'tab', 'data-testid': `dsha-memhub-tab-${id}`, 'aria-selected': tab === id, className: `dsha-filter-tab${tab === id ? ' on'
                  : ''}`, onClick: () =>{  switchTab(id) } }, label))),
            dv('dsha-search-box',
              NInput({ type: 'search', value: query, onChange: setQuery, icon: NIcon('Search', 14), 'aria-label': t('搜索记忆与交付文档', 'Search memory and deliverables'),
                placeholder: t('搜索记忆、待办或交付…', 'Search memory or files…') }),
              query !== '' ? smBtn('ghost', NIcon('Close', 12), () =>{  setQuery('') }, { 'aria-label': t('清除搜索', 'Clear search') }) : null)),

          filteredConflicts.length > 0
            ? sec('dsha-memhub-conflicts',
              secHead('Warning', t(`待你裁决的记忆冲突（${filteredConflicts.length}）`, `Memory Conflicts (${filteredConflicts.length})`)),
              stack(filteredConflicts.map(c => renderConflictDiffCard(c, { testIdPrefix: 'dsha-memhub-conflict', busy, lang, armed: armedConflictId === c.id, onAccept: () =>{  onAcceptConflict(c) },
                onKeep: () => { setArmedConflictId(undefined); run(() => store.resolveConflict(c.id, 'keep_existing'), t('已保留原规矩', 'Kept current rule')) } })))) : null,
          renderProposalsCard(filteredProposals,
            { testId: 'dsha-memhub-proposals', busy, lang, onConfirm: (id) =>{  run(() => store.resolveMemoryProposal(id, 'confirm'), t('已确认记住', 'Saved to memory')) },
              onDismiss: (id) =>{  run(() => store.resolveMemoryProposal(id, 'dismiss'), t('已忽略', 'Ignored')) } }),
          filteredGrowth.length > 0 ? sec('dsha-memhub-growth',
            secHead('Think', t(`待你批准的进修提案（${filteredGrowth.length}）`, `Pending Growth Proposals (${filteredGrowth.length})`)),
            stack(filteredGrowth.map((gp) => {
              const gDraft = growthDrafts[gp.id] ?? gp.skillBody ?? ''
              return card([
                between([
                  st( gp.kind === 'skill' ? t(`✨ 打法提案：${gp.title}`, `✨ Skill draft: ${gp.title}`) : t(`📚 资料入库：${gp.title}`, `📚 KB ingest: ${gp.title}`)),
                  gp.untrustedContext ? nTag('warning', t('外源上下文 · 须二次核对', 'Untrusted · confirm required')) : nTag('info', t('待批准', 'Pending')),
                ]),
                muted(gp.summary),
                gp.kind === 'skill' && gp.skillBody ? ce('textarea', {
                  className: 'dsha-cab-ta', 'data-testid': `dsha-memhub-growth-body-${gp.id}`, value: gDraft,
                  onChange: onVal((v) =>{  setGrowthDrafts(prev => ({ ...prev, [gp.id]: v })) }),
                }) : null,
                row([
                  smBtn('ghost', tDismiss, () =>{  resolveGrowthProposal(gp, 'dismiss') }, tid(`dsha-memhub-growth-dismiss-${gp.id}`, { disabled: busy })),
                  smBtn('primary', gp.untrustedContext ? t('核对并批准', 'Review & approve') : gp.kind === 'skill' ? t('批准并生效', 'Approve & apply') : t('确认存入', 'Confirm ingest'),
                    () =>{  onApproveGrowth(gp) }, tid(`dsha-memhub-growth-approve-${gp.id}`, { disabled: busy })),
                ], { className: 'dsha-cab-row dsha-end' }),
              ], tid(`dsha-memhub-growth-${gp.id}`, { key: gp.id }))
            }))) : null,
          (tab === 'all' || tab === 'memory')
            ? renderMemoryCard('dsha-memhub-user', t('我的画像与偏好', 'About Me & Preferences'), 'USER.md',
              t('尚未记录个人偏好；可在上方输入一句回车即记，或在对话里说「记住：…」。', 'No preferences yet. Use the bar above or say "Remember: ..." in chat.')) : null,
          (tab === 'all' || tab === 'memory') ? renderMemoryCard('dsha-memhub-shared', t('跨幕僚共享背景', 'Shared Background'), 'shared/MEMORY.md', t('暂无跨幕僚共享共识；确认后的重要背景会自动同步给各专业幕僚。', 'No shared notes yet.')) : null,
          tab === 'memory' && state.manifest.seats.length > 0 ? sec('dsha-memhub-seat-mem',
            secHead('Think', t('按席位查看专属记忆', 'Per-Seat Memory'),
              ce('select', { className: 'dsha-cab-in', 'data-testid': 'dsha-memhub-seat-select', value: memSeatId, onChange: onVal(setMemSeatId) },
                ce('option', { value: '' }, t('选择一位幕僚…', 'Select advisor…')), ...state.manifest.seats.map(s => ce('option', { key: s.id, value: s.id }, s.displayName)))),
            memSeatId !== '' ? card([
              seatMem.status === 'error'
                ? emptyRow(t('加载席位专属记忆失败，请重试。', 'Failed to load advisor memory.'), smBtn('outline', tRetry, () =>{  setSeatMemTick(n => n + 1) }), 'dsha-memhub-seat-mem-error')
                : seatMem.status === 'loading' ? muted(t('正在加载席位专属记忆…', 'Loading advisor memory…'))
                  : parseMemoryItems(seatMem.text).length === 0 ? muted(t('该席位尚无专属记忆条目。', 'No private memory notes for this advisor.'))
                    : ce('ul', { className: 'dsha-mem-list' }, ...parseMemoryItems(seatMem.text).map(it =>
                      ce('li', { key: String(it.lineIndex), className: 'dsha-mem-item' }, sc('dsha-wrap-txt', ...renderInlineBold(it.text)))))])
              : null) : null,

          tab === 'kb' ? sec('dsha-memhub-kb',
            secHead('Search', t(`资料库与试搜（${kbCollections.length}）`, `Knowledge (${kbCollections.length})`)),
            card([
              !kbCollections.length ? muted(t('尚未挂载资料库；拖入文件或点击「收入资料库」即可建索引。', 'No knowledge collections yet; drop a file or save a deliverable.'))
                : row(kbCollections.map(c => ce('span', { key: c.id }, nTag(c.classification === 'confidential' ? 'warning' : 'outline', `${c.title} · ${c.docCount}`)))),
              dv('dsha-kb-search',
                NInput({ value: kbQuery, onChange: setKbQuery, 'data-testid': 'dsha-memhub-kb-input', placeholder: t('关键词即时检索本地资料库…', 'Search local knowledge base…'),
                  onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); runKbSearch() } } }),
                smBtn('primary', t('试搜', 'Search'), runKbSearch, tid('dsha-memhub-kb-search'))),
              kbMeta ? dv('dsha-view-muted dsha-mt6', kbMeta) : null,
              kbHits.length > 0 ? stack(kbHits.map((h, i) => ce('div', { key: String(i), className: 'dsha-view-item' },
                row([st( `${h.relativePath}:L${h.lineStart}`), h.sectionPath ? nTag('quiet', h.sectionPath) : null]), muted(h.snippet))),
              { className: 'dsha-view-stack dsha-mt6', 'data-testid': 'dsha-memhub-kb-hits' }) : null,
            ])) : null,

          tab === 'skills' ? sec('dsha-memhub-skills',
            secHead('Think', t(`打法库（${skills.length}）`, `Skills (${skills.length})`),
              smBtn('outline', t('脱敏导出', 'Export'), () =>
                void store.growthOp<{ markdown?: string }>({ action: 'export-skills' }).then((r) => { if (!aliveRef.current) return; if (r.markdown) setExportMd(r.markdown)
                  toastOk(t('已生成脱敏打法包', 'Export ready')) }, (e) => { if (aliveRef.current) onErr(e) }), tid('dsha-memhub-skills-export'))),
            exportMd ? card([ce('textarea', { className: 'dsha-cab-ta', readOnly: true, value: exportMd }), smBtn('ghost', t('收起', 'Close'), () =>{  setExportMd(undefined) })],
              tid('dsha-memhub-skills-export-box')) : null,
            editSkill ? card([
              st( t(`微调：${editSkill.title}`, `Edit: ${editSkill.title}`)),
              ce('textarea', { className: 'dsha-cab-ta', 'data-testid': 'dsha-memhub-skill-body', value: editSkill.body,
                onChange: onVal((v) => { setSkillDiscard(undefined); setEditSkill({ ...editSkill, body: v }) }) }),
              editSkill.scope === 'shared'
                ? row(state.manifest.seats.map(s => ce('label', { key: s.id, className: 'dsha-cab-row', style: { fontSize: '12px' } },
                  ce('input', { type: 'checkbox', checked: !editSkill.seats.length || editSkill.seats.includes(s.id),
                    onChange: (e: { target: { checked: boolean } }) => {
                      const all = state.manifest.seats.map(x => x.id), b = editSkill.seats.length ? editSkill.seats : all
                      const n = e.target.checked ? [...new Set([...b, s.id])] : b.filter(x => x !== s.id)
                      if (n.length) { setSkillDiscard(undefined); setEditSkill({ ...editSkill, seats: n.length === all.length ? [] : n }) }
                    },
                  }), s.displayName))) : null,
              saveBar({
                discarding: skillDiscard != null, dirty: skillDirty,
                dirtyMsg: t('有未保存的打法修改', 'Unsaved skill edits'), cleanMsg: t('打法正文编辑模式', 'Skill editor'),
                onKeep: () =>{  setSkillDiscard(undefined) }, onCancel: cancelSkillEdit,
                onDiscard: () => { if (skillDiscard != null) applySkillTarget(skillDiscard) },
                onSave: saveSkillEdit, saveLabel: tSave, saveDisabled: busy,
                cancelId: 'dsha-memhub-skill-cancel', discardId: 'dsha-memhub-skill-discard', saveId: 'dsha-memhub-skill-save',
              }),
            ], tid('dsha-memhub-skill-editor')) : null,
            skills.filter(s => matchText(`${s.title} ${s.description}`)).length === 0 ? emptyRow(t('暂无打法条目。', 'No skills yet.'))
              : stack(skills.filter(s => matchText(`${s.title} ${s.description}`)).map(sk => card([
                between([
                  st( sk.title),
                  row([
                    nTag(sk.scope === 'bundled' ? 'quiet' : 'info', sk.scope === 'bundled' ? t('内置', 'Bundled') : sk.scope === 'shared' ? t('共享', 'Shared') : t('专属', 'Seat')),
                    nTag('neutral', t(`命中 ${sk.hits}`, `${sk.hits} hits`)),
                    sk.negativeCount > 0 ? nTag('warning', t(`负反馈 ${sk.negativeCount}`, `${sk.negativeCount} flagged`)) : null,
                    sk.scope !== 'bundled' ? smBtn('ghost', t('微调', 'Edit'), () =>{  openSkillEditor(sk) }, tid(`dsha-memhub-skill-edit-${sk.slug}`)) : null,
                  ]),
                ]),
                muted(sk.description),
              ], { key: `${sk.scope}:${sk.ownerSeatId ?? ''}:${sk.slug}`, 'data-testid': `dsha-memhub-skill-${sk.slug}` })))) : null,

          (tab === 'all' || tab === 'commitments') && filteredOverdue.length > 0 ? sec('dsha-memhub-overdue',
            secHead('Warning', t(`到期待复审（${filteredOverdue.length}）`, `Overdue for review (${filteredOverdue.length})`)),
            stack(filteredOverdue.map(entry => ce('div', { key: entry.id, className: 'dsha-view-item', 'data-testid': `dsha-overdue-${entry.id}` },
              between([ce('strong', { style: { fontWeight: 500 } }, entry.text),
                nTag('warning', t(`到期 ${entry.dueAt?.slice(0, 10) ?? ''}`, `Due ${entry.dueAt?.slice(0, 10) ?? ''}`))]),
              entry.quote !== '' ? muted(t(`原话：「${entry.quote}」`, `Verbatim: "${entry.quote}"`)) : null,
              restating?.id === entry.id
                ? (() => {
                  const saveRestate = (): void => {
                    const txt = restating?.text.trim() ?? ''
                    if (!txt) { toastWarn(t('请输入修改后的承诺内容，或点取消。', 'Enter new wording or cancel.')); return }
                    run(store.commitmentsOp({ action: 'edit', id: entry.id, text: txt }).then(() =>{  setRestating(undefined) }), t('已改口径', 'Restated'),
                      () => { void store.commitmentsOp({ action: 'edit', id: entry.id, text: entry.text }).then(() => loadAll()).then(() =>{
                        toastOk(t('已撤销改口径', 'Reverted')) }).catch((e) =>{  onErr(e) }) })
                  }
                  const restateDirty = restating.text.trim() !== restating.original.trim()
                  return dv('dsha-col4',
                    NInlineEditor({
                      value: restating.text, label: entry.text, onChange: (v) => { setRestating({ ...restating, text: v }) },
                      onSave: saveRestate, onCancel: () => { setRestating(undefined) },
                    }),
                    saveBar({
                      discarding: false, dirty: restateDirty,
                      dirtyMsg: t('已修改 · Enter 保存 / Esc 取消', 'Edited · Enter to save / Esc to cancel'),
                      cleanMsg: t('改口径编辑模式 · Enter 保存 / Esc 取消', 'Restate mode · Enter to save / Esc to cancel'),
                      onKeep: () => {}, onCancel: () => { setRestating(undefined) }, onDiscard: () => { setRestating(undefined) },
                      onSave: saveRestate, saveLabel: tSave, saveDisabled: busy || restating.text.trim() === '',
                      cancelId: 'dsha-overdue-restate-cancel', discardId: 'dsha-overdue-restate-discard', saveId: 'dsha-overdue-restate-save',
                    }))
                })()
                : row([
                  smBtn('outline', t('延期 1 天', 'Postpone 1 day'), () =>{  run(store.commitmentsOp({ action: 'postpone', id: entry.id, days: 1 }), t('已延期一天', 'Postponed one day')) },
                    tid(`dsha-overdue-postpone-${entry.id}`, { disabled: busy })),
                  smBtn('ghost', t('改口径', 'Restate'), () =>{  setRestating({ id: entry.id, text: entry.text, original: entry.text }) }, tid(`dsha-overdue-restate-${entry.id}`, { disabled: busy })),
                  smBtn('ghost', t('作废', 'Cancel'), () =>{  run(store.commitmentsOp({ action: 'cancel', id: entry.id }), t('已作废并留痕', 'Cancelled with a trace')) },
                    tid(`dsha-overdue-cancel-${entry.id}`, { disabled: busy })),
                  entry.sourceSessionId !== 'unknown' && ctx.uiWorkspace != null ? smBtn('ghost', t('来源会话', 'Source chat'), () =>{  openSessionAndClose(ctx, entry.sourceSessionId) }) : null,
                ]))))) : null,
          (tab === 'all' || tab === 'commitments') ? sec('dsha-memhub-schedules',
            secHead('Clock', t('承诺待办与定时提醒', 'Commitments & Reminders'), smBtn('ghost', t('管理定时任务 →', 'Manage schedules →'), openNativeSchedules)),
            !filteredSchedules.length && !commitmentRows.length
              ? emptyRow(q !== '' ? t('无匹配的待办或提醒。', 'No matching commitments.')
                : t('暂无待跟踪的承诺事项，定时提醒可在左栏「规矩」与「自动化任务」中查看管理。', 'No open commitments. Manage recurring reminders in Routines or Automations.'),
              smBtn('outline', t('查看自动化任务', 'Open Automations'), openNativeSchedules))
              : card([filteredSchedules.length > 0
                ? row(filteredSchedules.map(s => nTag('info', `${s.title}${s.scheduledAt ? ` · ${fmtScheduleAt(s.scheduledAt)}` : ''}`))) : null,
              commitmentRows.length > 0
                ? ce('ul', { className: 'dsha-mem-list' }, ...commitmentRows.map(r => ce('li', { key: r.id, className: 'dsha-mem-item', 'data-testid': `dsha-commit-${r.id}` },
                  sc('dsha-wrap-txt', ...renderInlineBold(r.text)), commitmentStatusTag(r, lang)))) : null])) : null,
          (tab === 'all' || tab === 'deliverables') ? sec('dsha-memhub-deliverables',
            secHead('DeliverDoc', t(`收件箱与正式交付文档（${delivTotal}）`, `Inbox & Deliverables (${delivTotal})`)),
            filteredArrivals.length > 0
              ? card(filteredArrivals.map(a =>
                ce('div', { key: a.id, className: 'dsha-mem-item' },
                  ce('span', { className: 'dsha-cab-row dsha-flex1', style: { flexWrap: 'nowrap' } }, NFileIcon({ path: a.fileName, size: 18 }),
                    sc('dsha-wrap-txt', a.fileName)),
                  row([smBtn('ghost', tDismiss, () =>{  run(store.inboxOp(a.id, 'dismiss'), t('已忽略', 'Dismissed')) }, { disabled: busy }),
                    smBtn('primary', t('交给主理人拆解', 'Analyze'), () =>{  run(store.inboxOp(a.id, 'dispatch'), t('已派发给主理人拆解', 'Dispatched')) }, { disabled: busy })])))) : null,
            !filteredDeliverables.length
              ? emptyRow(q !== '' ? t('无匹配的交付文档。', 'No matching deliverables.') : t('工作台暂无正式交付文档；交办方案或财务核验后，成果卡片会汇总在这里。', 'No formal deliverables yet.'))
              : dv('dsha-file-grid', ...filteredDeliverables.map(item => ce('div', { key: item.dir, className: 'dsha-col4' },
                renderDeliverableCard(item,
                  { testId: `dsha-memhub-deliv-${item.dir}`, lang, disabled: primary?.currentSessionId == null,
                    onOpen: () => { if (primary?.currentSessionId) openDeliverableInReader(ctx, primary.currentSessionId,
                      { dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}) }) } }),
                tab === 'deliverables' ? smBtn('ghost', goldenDirs.has(item.dir) ? t('★ 已标为标杆案例', '★ Golden benchmark') : t('☆ 标为标杆案例', '☆ Mark golden'), () =>{
                  run(() => store.growthOp({ action: 'toggle-golden', dir: item.dir, title: item.title, ...(item.authorSeatId ? { seatId: item.authorSeatId } : {}) }),
                    t('已更新标杆案例标记', 'Updated golden marker')) }, tid(`dsha-memhub-golden-${item.dir}`)) : null)))) : null)),
      NRiskConfirm((() => {
        const isG = riskModal?.kind === 'growth', gi = isG ? riskModal.item : undefined, ci = riskModal?.kind === 'conflict' ? riskModal.item : undefined
        return {
          open: riskModal != null,
          title: isG ? t('确认批准含外源上下文的进修提案？', 'Approve growth proposal from external context?') : t('确认采纳外部来源的记忆覆盖？', 'Overwrite memory from external source?'),
          description: gi ? t(`该进修提案「${gi.title}」来源于含外部网页/不可信内容的会话：${gi.summary}`, `Untrusted context: approving "${gi.title}" will activate: ${gi.summary}`)
            : ci ? t(`该更新来自外部网页/不可信来源：将覆盖「${ci.existingClaim}」为「${ci.proposedClaim}」。`, `Untrusted provenance: replaces "${ci.existingClaim}" with "${ci.proposedClaim}".`) : '',
          acknowledgeLabel: isG ? t('我已核对提案内容可信，确认批准生效', 'I reviewed this draft and confirm activating it')
            : t('我已核实该外部信息可信，确认写入长期记忆', 'I verified this external claim and confirm writing it to memory'),
          cancelLabel: t('取消', 'Cancel'), closeLabel: t('关闭', 'Close'), confirmLabel: isG ? t('确认批准', 'Confirm approve') : t('确认采纳', 'Confirm overwrite'),
          acknowledged: riskAck, disabled: busy, onAcknowledgedChange: setRiskAck,
          onCancel: () => { setRiskModal(undefined); setRiskAck(false) },
          onConfirm: () => {
            const target = riskModal; if (target == null) return
            setRiskModal(undefined); setRiskAck(false)
            if (target.kind === 'growth') resolveGrowthProposal(target.item, 'confirm', target.bodyDraft)
            else run(store.resolveConflict(target.item.id, 'accept_proposed', true), t('已采纳新规矩', 'Accepted new rule'))
          },
        }
      })()))
  }
}

export function registerMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_MEMORY_PANEL_ID, createMemoryHubPanel(ctx, store), 'cabinet-client: memory hub panel')
}
