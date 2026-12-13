/** AI-native `记忆与成果` (Memory & Vault) panel, opened from the sidebar footer utilities. */
import type { GrowthProposalRecord, GrowthProposalView, KnowledgeSearchHit, MemoryConflict, MemoryProposalRecord } from '../../core/types.ts'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'
import { CabinetApiError, findPrimarySeat, pendingOf, useCabinetState, type CabinetClientStore } from '../contract/api'
import {
  appendMemoryLine, commitmentStatusTag, flattenSchedules, fmtLocalDate, fmtScheduleAt, loadFilesStatus, matchMemoryProposal,
  openSchedulesPanel, openSessionAndClose, overdueCommitments, parseCommitmentRows, parseMemoryItems,
  readableSessionRef, registerNavPanel, renderConflictDiffCard, renderDeliverableCard, renderInlineBold,
  renderProposalsCard, updateMemoryLine, type FileLoadMap,
} from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, pluralEn, tr, useT } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID } from '../contract/ids'
import { openDeliverableInReader } from '../contract/navigation'
import {
  NFileIcon, NIcon, NInlineEditor, NInput, NRiskConfirm, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, cls, keyed, nTag, onVal, pageShell, saveBarUi, smBtn, tailSlots, tid, toastOk, toastWarn, useBusyLock,
  type NativeIconName,
} from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import styles from './panels.module.css'

export { CABINET_MEMORY_PANEL_ID }

const HUB_KEYS = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md'] as const

interface MemoryDraftCache {
  quickText?: string | undefined
  editingKey?: string | undefined
  draftText?: string | undefined
  inlineEdit?: { key: string; lineIndex: number; value: string; original: string } | undefined
  editSkill?: EditSkillState | undefined
}
const memoryDraftCaches = new WeakMap<CabinetClientStore, MemoryDraftCache>()
const memoryDrafts = (store: CabinetClientStore): MemoryDraftCache => {
  const existing = memoryDraftCaches.get(store)
  if (existing !== undefined) return existing
  const next: MemoryDraftCache = {}
  memoryDraftCaches.set(store, next)
  return next
}
type HubTab = 'all' | 'memory' | 'kb' | 'skills' | 'commitments' | 'deliverables'

interface HubSkillItem {
  slug: string
  title: string
  description: string
  scope: 'bundled' | 'shared' | 'seat'
  tiers?: readonly string[]
  requiresTools?: readonly string[]
  modelInvocable?: boolean
  userInvocable?: boolean
  ownerSeatId?: string
  seats?: readonly string[]
  body: string
  hits: number
  negativeCount: number
}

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

type RiskModalState = { kind: 'conflict'; item: MemoryConflict } | { kind: 'growth'; item: GrowthProposalRecord; bodyDraft?: string } | { kind: 'proposal'; item: MemoryProposalRecord }
const ORIGIN_LABEL: Readonly<Record<string, readonly [zh: string, en: string]>> = { reflection: ['后台归纳', 'Background reflection'] }

function memoryBadge(p: { origin: string; sourceQuote?: string } | undefined, lang: 'zh' | 'en'): { tone: 'quiet' | 'success' | 'neutral' | 'warning'; label: string } {
  if (p == null) return { tone: 'quiet', label: tr('来源未记录', 'Provenance unknown', lang) }
  if (p.origin === 'user-explicit') {
    return typeof p.sourceQuote === 'string' && p.sourceQuote.trim() !== ''
      ? { tone: 'success', label: tr('你的原话', 'Your verbatim words', lang) }
      : { tone: 'neutral', label: tr('你确认记入（无逐字原话）', 'Confirmed (no verbatim quote)', lang) }
  }
  const pair = ORIGIN_LABEL[p.origin] ?? (['主理人引申', 'Assistant synthesis'] as const)
  return { tone: 'warning', label: tr(pair[0], pair[1], lang) }
}

const sec = (testId: string, ...kids: ReactNode[]): ReactElement => (
  <section className={styles.section} data-dsha-section="1" data-testid={testId}>{tailSlots(kids)}</section>
)

const emptyRow = (msg: string, extra?: ReactNode, testId?: string): ReactElement => (
  <div className={sharedStyles.emptyRow} {...(testId ? tid(testId) : {})}>
    <span>{msg}</span>
    {extra ?? null}
  </div>
)

const secHead = (iconName: NativeIconName, title: string, extra?: ReactNode): ReactElement => (
  <div className={sharedStyles.secHd}>
    <span className={sharedStyles.secTitle}>{NIcon(iconName, 14)}{title}</span>
    {extra ?? null}
  </div>
)

export function createMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): () => ReactElement {
  return function CabinetMemoryHubPanel() {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [fileState, setFileState] = useState<FileLoadMap>({ files: {}, ready: {}, shas: {} })
    const { files, ready: fileReady, shas } = fileState
    const [tab, setTab] = useState<HubTab>('all')
    const [query, setQuery] = useState('')
    const [quickText, setQuickText] = useState(() => memoryDrafts(store).quickText ?? '')
    const [quickTarget, setQuickTarget] = useState<'USER.md' | 'shared/MEMORY.md'>('USER.md')
    const [editingKey, setEditingKey] = useState<string | undefined>(() => memoryDrafts(store).editingKey)
    const [draftText, setDraftText] = useState(() => memoryDrafts(store).draftText ?? '')
    const [inlineEdit, setInlineEdit] = useState<
      { key: string; lineIndex: number; value: string; original: string } | undefined
    >(() => memoryDrafts(store).inlineEdit)
    const [inlineDiscardTarget, setInlineDiscardTarget] = useState<{ key: string; lineIndex: number; value: string }>()
    const [armedConflictId, setArmedConflictId] = useState<string>()
    const [riskModal, setRiskModal] = useState<RiskModalState>()
    const [riskAck, setRiskAck] = useState(false)
    const [busy, lock] = useBusyLock()
    const [expandedProv, setExpandedProv] = useState<readonly string[]>([])
    const [restating, setRestating] = useState<{ id: string; text: string; original: string }>()
    const [cancelCommitArm, setCancelCommitArm] = useState<string>()
    const [discardTarget, setDiscardTarget] = useState<string>()
    const [memSeatId, setMemSeatId] = useState('')
    const [seatMem, setSeatMem] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; text: string }>({ status: 'idle', text: '' })
    const [seatMemTick, setSeatMemTick] = useState(0)
    const [kbQuery, setKbQuery] = useState('')
    const [kbHits, setKbHits] = useState<readonly KnowledgeSearchHit[]>([])
    const [kbMeta, setKbMeta] = useState<string>()
    const [kbLoading, setKbLoading] = useState(false)
    const [skills, setSkills] = useState<readonly HubSkillItem[]>([])
    const [skillsState, setSkillsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
    const [editSkill, setEditSkill] = useState<EditSkillState | undefined>(() => memoryDrafts(store).editSkill)
    const [skillDiscard, setSkillDiscard] = useState<{ kind: 'close' } | { kind: 'tab'; tab: HubTab } | { kind: 'skill'; next: EditSkillState }>()
    const [growthDrafts, setGrowthDrafts] = useState<Readonly<Record<string, string>>>({})
    const [pruneArm, setPruneArm] = useState<string>()
    const [revertArm, setRevertArm] = useState<string>()
    const [draftShas, setDraftShas] = useState<Readonly<Record<string, string>>>({})
    const [exportMd, setExportMd] = useState<string>()
    const armTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const loadSeqRef = useRef(0)
    const aliveRef = useRef(true)
    useEffect(() => {
      const cache = memoryDrafts(store)
      cache.quickText = quickText
      cache.editingKey = editingKey
      cache.draftText = draftText
      cache.inlineEdit = inlineEdit
      cache.editSkill = editSkill
    }, [quickText, editingKey, draftText, inlineEdit, editSkill])

    const applyFiles = (next: FileLoadMap): void => {
      setFileState(prev => ({
        files: Object.fromEntries(HUB_KEYS.map(k => [k, next.ready[k] ? (next.files[k] ?? '') : (prev.files[k] ?? '')])),
        ready: next.ready,
        shas: Object.fromEntries(HUB_KEYS.flatMap((k) => {
          const v = next.ready[k] ? next.shas?.[k] : prev.shas?.[k]
          return v != null && v !== '' ? [[k, v] as const] : []
        })),
      }))
    }
    const isReady = (k: string): boolean => fileReady[k] === true
    const failedKeys = HUB_KEYS.filter(k => fileReady[k] === false)
    const notReadyErr = (): void => { toastWarn(t('原文件未加载完成，请先重试再保存。', 'File not loaded; retry first.'), { holdMs: 4500 }) }
    const loadAll = (): Promise<void> => {
      const seq = ++loadSeqRef.current
      return loadFilesStatus(store, HUB_KEYS).then((map) => { if (aliveRef.current && seq === loadSeqRef.current) applyFiles(map) })
    }
    const loadSkills = (): void => {
      setSkillsState('loading')
      void store.growthOp<{ skills?: readonly HubSkillItem[] }>({ action: 'list-skills' })
        .then((r) => {
          if (!aliveRef.current) return
          setSkills(Array.isArray(r.skills) ? r.skills : [])
          setSkillsState('ready')
        }, () => { if (aliveRef.current) { setSkills([]); setSkillsState('error') } })
    }

    const conflictSig = state.conflicts.map(c => `${c.id}:${c.status}`).join(',')
    const propSig = (state.memoryProposals ?? []).map(p => `${p.id}:${p.status}`).join(',')
    useEffect(() => { void store.refresh(true); void loadAll() }, [state.manifest.revision, conflictSig, propSig])
    useEffect(() => { if (tab === 'skills' && skillsState === 'idle') loadSkills() }, [tab, skillsState])
    useEffect(() => {
      if (memSeatId === '') { setSeatMem({ status: 'idle', text: '' }); return }
      let off = false
      setSeatMem(prev => ({ status: 'loading', text: prev.text }))
      void store.readFile(`advisors/${memSeatId}/MEMORY.md`)
        .then((r) => { if (!off) setSeatMem({ status: 'ready', text: r.content }) }, () => { if (!off) setSeatMem({ status: 'error', text: '' }) })
      return () => { off = true }
    }, [memSeatId, seatMemTick, state.manifest.revision, conflictSig, propSig])
    useEffect(() => () => { aliveRef.current = false; if (armTimerRef.current != null) clearTimeout(armTimerRef.current) }, [])

    const onErr = (e: unknown, holdMs?: number): void => { toastWarn(fmtErr(e, lang), holdMs ? { holdMs } : undefined) }
    const run = (work: Promise<unknown> | (() => Promise<unknown>), okMsg: string, undo?: () => void): void => {
      lock(() =>
        (typeof work === 'function' ? work() : work).then(async () => {
          await loadAll()
          toastOk(okMsg, undo ? { actions: [{ prefix: ' · ', label: t('撤销', 'Undo'), onClick: undo }] } : undefined)
        }, (e: unknown) => {
          if (e instanceof CabinetApiError && e.status === 409) {
            toastWarn(t('文件已被外部修改；请先载入最新内容再保存。', 'The file changed externally; load the latest version before saving.'), {
              actions: [{ label: t('载入最新', 'Load latest'), onClick: () => { void loadAll() } }],
            })
            return
          }
          onErr(e, 4500)
        }))
    }

    const saveWithUndo = (key: string, nextContent: string, okMsg: string, onDone?: () => void, expectedShaOverride?: string): void => {
      if (!isReady(key)) { notReadyErr(); return }
      const prev = files[key] ?? ''
      const expectedSha = expectedShaOverride ?? draftShas[key] ?? shas?.[key]
      run(() => store.saveFile(key, nextContent, expectedSha).then(() => onDone?.()), okMsg, () => {
        void store.readFile(key).then((cur) => {
          if (cur.content !== nextContent) {
            toastWarn(t('文件已有新改动，无法自动一键撤销。', 'File changed since edit; cannot auto-undo.'))
            return undefined
          }
          return store.saveFile(key, prev, cur.sha256).then(() => loadAll()).then(() => { toastOk(t('已撤销修改', 'Reverted')) })
        }).catch((e: unknown) => { onErr(e) })
      })
    }

    const submitQuickRemember = (): void => {
      const text = quickText.trim()
      if (text !== '' && !busy) {
        saveWithUndo(
          quickTarget,
          appendMemoryLine(files[quickTarget] ?? '', text),
          quickTarget === 'USER.md' ? t('已记住到「我的画像与偏好」', 'Saved to Preferences') : t('已记住到「跨幕僚共享背景」', 'Saved to Shared Context'),
          () => { setQuickText('') },
        )
      }
    }

    const sourceDirty = editingKey != null && draftText !== (files[editingKey] ?? '')
    const applySwitchEdit = (target: string | undefined): void => {
      setDiscardTarget(undefined)
      setInlineEdit(undefined)
      setEditingKey(target)
      setDraftText(target != null ? (files[target] ?? '') : '')
      if (target != null) setDraftShas(prev => ({ ...prev, [target]: shas?.[target] ?? '' }))
    }
    const startEdit = (key: string): void => {
      if (!isReady(key)) notReadyErr()
      else if (sourceDirty) setDiscardTarget(key)
      else applySwitchEdit(key)
    }
    const cancelSourceEdit = (): void => { if (sourceDirty) setDiscardTarget('__close__'); else applySwitchEdit(undefined) }
    const saveEdit = (): void => {
      if (editingKey != null) saveWithUndo(editingKey, draftText, t('已保存更新', 'Saved'), () => { applySwitchEdit(undefined) })
    }

    const inlineDirty = inlineEdit != null && inlineEdit.value !== inlineEdit.original
    const beginInlineEdit = (key: string, lineIndex: number, value: string): void => {
      if (inlineEdit != null && (inlineEdit.key !== key || inlineEdit.lineIndex !== lineIndex) && inlineDirty) {
        setInlineDiscardTarget({ key, lineIndex, value })
        return
      }
      setInlineDiscardTarget(undefined)
      setInlineEdit({ key, lineIndex, value, original: value })
      setDraftShas(prev => ({ ...prev, [key]: shas?.[key] ?? '' }))
    }
    const discardInlineEdit = (): void => {
      const target = inlineDiscardTarget
      setInlineDiscardTarget(undefined)
      if (target != null) setInlineEdit({ ...target, original: target.value })
    }
    const saveInlineLine = (): void => {
      const edit = inlineEdit
      if (edit == null) return
      if (edit.value.replace(/\r?\n/gu, ' ').trim() === '') {
        toastWarn(t('内容不能为空；如需删除请点「别记」或用「编辑原文」。', 'Cannot be empty; use Forget or Edit source to delete.'))
        return
      }
      // Re-read and verify the captured line before writing; a poll may have refreshed the buffer
      // and shifted line numbers, so writing by the old index could overwrite another memory.
      void store.readFile(edit.key).then((r) => {
        if (!aliveRef.current) return
        const target = parseMemoryItems(r.content).find(it => it.lineIndex === edit.lineIndex)
        if (target == null || target.text !== edit.original) {
          toastWarn(t('文件已被更新，原来的记忆行已移动；请重新编辑。', 'The file changed and the original line moved; please edit again.'))
          setInlineEdit(undefined)
          void loadAll()
          return
        }
        saveWithUndo(
          edit.key,
          updateMemoryLine(r.content, edit.lineIndex, edit.value, t('（当前无记录）', '(No entries yet)')),
          t('已更新该条记忆', 'Memory updated'),
          () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) },
          r.sha256,
        )
      }, onErr)
    }

    const onAcceptConflict = (c: MemoryConflict): void => {
      if (c.untrusted) { setRiskModal({ kind: 'conflict', item: c }); setRiskAck(false); return }
      if (armedConflictId !== c.id) {
        setArmedConflictId(c.id)
        if (armTimerRef.current != null) clearTimeout(armTimerRef.current)
        armTimerRef.current = setTimeout(() => { setArmedConflictId(prev => (prev === c.id ? undefined : prev)) }, 4000)
        return
      }
      setArmedConflictId(undefined)
      run(() => store.resolveConflict(c.id, 'accept_proposed', true), t('已采纳新规矩', 'Accepted new rule'))
    }

    const resolveGrowthProposal = (p: GrowthProposalRecord, decision: 'confirm' | 'dismiss' | 'revert', bodyDraft?: string): void => {
      const edits = p.kind === 'skill' && decision === 'confirm' && bodyDraft != null && bodyDraft !== (p.skillBody ?? '') ? { body: bodyDraft } : undefined
      run(() => store.growthOp({ action: 'resolve', id: p.id, decision, ...(edits ? { edits } : {}) }).then(() => {
        if (tab === 'skills') loadSkills()
      }), decision === 'confirm'
        ? t('已批准并生效', 'Approved and applied')
        : decision === 'revert' ? t('已撤回', 'Reverted') : t('已忽略提案', 'Dismissed proposal'))
    }
    const onApproveGrowth = (p: GrowthProposalRecord): void => {
      const draft = p.kind === 'skill' ? (growthDrafts[p.id] ?? p.skillBody ?? '') : undefined
      if (p.kind === 'prune' && pruneArm !== p.id) {
        setPruneArm(p.id)
        toastWarn(t(`「${p.title}」将被退役并删除技能文件；再次点击确认。`, `"${p.title}" will be retired and its skill file deleted; click again to confirm.`), { holdMs: 4200 })
        return
      }
      setPruneArm(undefined)
      if (p.untrustedContext || p.confidentialContext === true) { setRiskModal({ kind: 'growth', item: p, ...(draft != null ? { bodyDraft: draft } : {}) }); setRiskAck(false); return }
      resolveGrowthProposal(p, 'confirm', draft)
    }

    const runKbSearch = (): void => {
      const term = kbQuery.trim()
      if (!term || busy || kbLoading) return
      setKbLoading(true)
      const seatIds = Object.entries(state.knowledgeBySeat ?? {})
        .filter(([, cols]) => cols.length > 0)
        .map(([sid]) => sid)
      const requests = seatIds.length > 0
        ? seatIds.map(sid => store.searchKnowledge(term, sid))
        : [store.searchKnowledge(term)]
      void Promise.all(requests).then((rows) => {
        if (!aliveRef.current) return
        const seen = new Set<string>()
        const hits = rows.flatMap(r => r.hits).filter((h) => {
          const key = `${h.relativePath}:${h.lineStart}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        const indexedFiles = rows.reduce((n, r) => n + r.indexedFiles, 0)
        setKbHits(hits)
        setKbMeta(t(`「${term}」命中 ${hits.length} 条（索引 ${indexedFiles} 份）`, `"${term}": ${pluralEn(hits.length, 'hit', 'hits')} / ${pluralEn(indexedFiles, 'file', 'files')}`))
      }, onErr).finally(() => { if (aliveRef.current) setKbLoading(false) })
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
      setSkillDiscard(undefined)
      setTab(next)
      requestAnimationFrame(() => {
        const panel = document.querySelector('[data-testid="dsha-memory-hub-panel"]')
        const scroller = panel?.firstElementChild
        if (scroller instanceof HTMLElement) scroller.scrollTop = 0
      })
    }
    const openSkillEditor = (sk: HubSkillItem): void => {
      const next: EditSkillState = {
        slug: sk.slug, title: sk.title, description: sk.description, body: sk.body, originalBody: sk.body,
        scope: sk.scope === 'seat' && sk.ownerSeatId ? sk.ownerSeatId : 'shared', seats: sk.seats ?? [], originalSeats: sk.seats ?? [],
      }
      if (skillDirty && editSkill.slug !== sk.slug) { setSkillDiscard({ kind: 'skill', next }); return }
      setSkillDiscard(undefined)
      setEditSkill(next)
    }
    const cancelSkillEdit = (): void => {
      if (skillDirty) setSkillDiscard({ kind: 'close' })
      else { setSkillDiscard(undefined); setEditSkill(undefined) }
    }
    const saveSkillEdit = (): void => {
      if (!editSkill || busy) return
      if (editSkill.body.trim() === '') { toastWarn(t('打法正文不能为空，请填写具体执行步骤。', 'Skill body cannot be empty.')); return }
      const { slug, title, description, body, scope, seats } = editSkill
      run(() => store.growthOp<{ skills?: readonly HubSkillItem[] }>({ action: 'save-skill', slug, title, description, body, targetScope: scope, seats }).then((r) => {
        if (Array.isArray(r.skills)) setSkills(r.skills)
        setSkillDiscard(undefined)
        setEditSkill(undefined)
      }), t('打法已更新', 'Skill updated'))
    }

    const primary = findPrimarySeat(state)
    const arrivals = state.inboxArrivals ?? []
    const schedules = flattenSchedules(state)
    const history = state.memoryProposalHistory ?? []
    const pendingConflicts = pendingOf(state.conflicts)
    const pendingProposals = pendingOf(state.memoryProposals)
    const pendingGrowth = pendingOf(state.growthProposals)
    // BUG-662: the server keeps `applied` records for a 10-minute receipt window so the principal can
    // undo them. Render them as receipts — never as a dismissable/approvable proposal.
    const appliedGrowth = (state.growthProposals ?? []).filter(p => p.status === 'applied')
    // BUG-667: eligibility is SERVED by the host (`allowedActions` from the core FSM); the browser
    // may not import core runtime code, so it renders the host's answer instead of a local copy.
    const canRevertGrowth = (p: GrowthProposalView): boolean => (p.allowedActions ?? []).includes('revert')
    const q = query.trim().toLowerCase()
    const matchText = (s: string): boolean => q === '' || s.toLowerCase().includes(q)
    const openNativeSchedules = (): void => { openSchedulesPanel(ctx) }
    const overdue = overdueCommitments(files['shared/commitments.md'] ?? '')
    const overdueIds = new Set(overdue.map(o => o.id))
    const filteredConflicts = pendingConflicts.filter(c => matchText(`${c.targetFile} ${c.existingClaim} ${c.proposedClaim}`))
    const filteredProposals = pendingProposals.filter(p => matchText(p.bullet))
    const filteredOverdue = overdue.filter(o => matchText(`${o.text} ${o.quote}`))
    const matchesGrowthTab = (p: GrowthProposalRecord): boolean =>
      tab === 'all' || (tab === 'skills' && p.kind === 'skill') || (tab === 'kb' && p.kind === 'knowledge')
    const filteredGrowth = pendingGrowth.filter(p => matchText(`${p.title} ${p.summary}`) && matchesGrowthTab(p))
    const filteredGrowthReceipts = appliedGrowth.filter(p => matchText(`${p.title} ${p.summary}`) && matchesGrowthTab(p))
    const filteredSkills = skills.filter(s => matchText(`${s.title} ${s.description}`))
    const goldenDirs = new Set((state.growthTelemetry?.goldenDeliverables ?? []).map(g => g.dir))
    const kbCollections = [...new Map(Object.values(state.knowledgeBySeat ?? {}).flat().map(c => [c.id, c])).values()]

    const tSave = t('保存', 'Save')
    const tRetry = t('重试加载', 'Retry')
    const tDismiss = t('忽略', 'Dismiss')
    const mId = <T extends Record<string, unknown> = Record<string, never>>(s: string, extra?: T) => tid(`dsha-memhub-${s}`, extra)
    const saveBar = (o: Parameters<typeof saveBarUi>[2]) => saveBarUi(t, busy, o)
    const opBtn = (
      variant: 'primary' | 'ghost' | 'outline',
      label: string,
      work: () => Promise<unknown>,
      zh: string,
      en: string,
      extra?: Record<string, unknown>,
    ) => smBtn(variant, label, () => { run(work, t(zh, en)) }, extra)

    const renderMemoryCard = (testId: string, title: string, key: 'USER.md' | 'shared/MEMORY.md', emptyHint: string): ReactElement => {
      const items = parseMemoryItems(files[key]).filter(it => matchText(it.text))
      const isEditing = editingKey === key
      const cardReady = isReady(key)
      const cardFailed = fileReady[key] === false
      const mTid = (sub: string, extra?: Record<string, unknown>) => tid(`${testId}-${sub}`, extra)
      return sec(
        testId,
        <div className={sharedStyles.secHd}>
          <span className={sharedStyles.secTitle}>{title}{items.length > 0 ? nTag('quiet', String(items.length)) : null}</span>
          {!isEditing ? smBtn('ghost', t('编辑原文', 'Edit source'), () => { startEdit(key) }, mTid('edit', { disabled: !cardReady, icon: NIcon('Edit', 13) })) : null}
        </div>,
        card([
          isEditing ? stack([
            <textarea
              key="ta"
              data-testid={`${testId}-ta`}
              className={sharedStyles.cabTa}
              aria-label={t(`记忆原文：${key}`, `Memory source: ${key}`)}
              value={draftText}
              onChange={onVal((v) => { setDiscardTarget(undefined); setDraftText(v) })}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveEdit() }
                else if (e.key === 'Escape') cancelSourceEdit()
              }}
            />,
            <div key="sb">
              {saveBar({
                discarding: discardTarget != null,
                dirty: sourceDirty,
                dirtyMsg: t(`有未保存的修改 · ${typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'}S 保存`, `Unsaved changes · ${typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'}S to save`),
                cleanMsg: t('原文编辑模式', 'Source editor'),
                onKeep: () => { setDiscardTarget(undefined) },
                onCancel: cancelSourceEdit,
                onDiscard: () => { applySwitchEdit(discardTarget === '__close__' ? undefined : discardTarget) },
                onSave: saveEdit,
                saveLabel: busy ? t('保存中…', 'Saving…') : t('保存修改', 'Save'),
                saveDisabled: busy,
                discardId: `${testId}-discard-confirm`,
                saveId: `${testId}-save`,
              })}
            </div>,
          ], { key: 'edit' })
            : cardFailed ? keyed('err', emptyRow(t('加载原文失败，为保护既有记忆已暂停编辑。', 'Failed to load file; editing disabled to prevent overwrite.'), smBtn('outline', tRetry, () => void loadAll()), `${testId}-error`))
              : !items.length ? keyed('empty', muted(q !== '' ? t('无匹配条目。', 'No matching items.') : emptyHint))
                : (
                  <ul key="list" className={styles.memList}>
                    {items.map((item) => {
                      const isInline = inlineEdit?.key === key && inlineEdit.lineIndex === item.lineIndex
                      const proposal = matchMemoryProposal(history, item.text, key)
                      const provKey = `${key}:${item.lineIndex}`
                      const expanded = expandedProv.includes(provKey)
                      const badge = memoryBadge(proposal, lang)
                      const hasQuote = typeof proposal?.sourceQuote === 'string' && proposal.sourceQuote.trim() !== ''
                      const metaTags = [
                        proposal?.scope != null ? t(`作用域 ${proposal.scope}`, `Scope ${proposal.scope}`) : undefined,
                        proposal?.confidence != null ? t(`置信 ${String(Math.round(proposal.confidence * 100))}%`, `Confidence ${String(Math.round(proposal.confidence * 100))}%`) : undefined,
                        proposal?.reviewTrigger != null ? t(`复审 ${proposal.reviewTrigger}`, `Review ${proposal.reviewTrigger}`) : undefined,
                      ].filter((x): x is string => x != null)
                      return (
                        <li key={String(item.lineIndex)} className={cls(sharedStyles.memItem, styles.col4)} style={{ alignItems: 'stretch' }}>
                          {row([
                            isInline ? (
                              <div key="ed" className={styles.col4Flex}>
                                <NInlineEditor
                                  value={inlineEdit.value}
                                  label={title}
                                  onChange={(v) => { setInlineEdit({ ...inlineEdit, value: v }) }}
                                  onSave={saveInlineLine}
                                  onCancel={() => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) }}
                                />
                                {saveBar({
                                  discarding: inlineDiscardTarget != null,
                                  dirty: inlineDirty,
                                  dirtyMsg: t('有未保存的修改 · Enter 保存 / Esc 取消', 'Unsaved changes · Enter to save / Esc to cancel'),
                                  cleanMsg: t('行内编辑模式', 'Inline editor'),
                                  onKeep: () => { setInlineDiscardTarget(undefined) },
                                  onCancel: () => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) },
                                  onDiscard: discardInlineEdit,
                                  onSave: saveInlineLine,
                                  saveLabel: tSave,
                                  saveDisabled: busy || !inlineDirty,
                                  cancelId: `${testId}-inline-cancel`,
                                  discardId: `${testId}-inline-discard`,
                                  saveId: `${testId}-inline-save`,
                                })}
                              </div>
                            ) : <span key="tx" className={styles.wrapTxt}>{renderInlineBold(item.text)}</span>,
                            !isInline && cardReady ? (
                              <span key="pen" className={sharedStyles.memPencil} data-dsha-mem-pencil="1">
                                {smBtn('ghost', NIcon('Edit', 13), () => { beginInlineEdit(key, item.lineIndex, item.text) }, {
                                  'aria-label': t(`行内编辑：${item.text.slice(0, 24)}`, `Edit item: ${item.text.slice(0, 24)}`),
                                  title: t('点击原地修改', 'Edit inline'),
                                })}
                              </span>
                            ) : null,
                          ], { style: { gap: '8px', alignItems: 'flex-start' } })}
                          <div className={styles.memProv} data-dsha-mem-prov="1" data-testid={`${testId}-prov-${item.lineIndex}`}>
                            {nTag(badge.tone, badge.label)}
                            <span className={sharedStyles.viewMuted}>
                              {proposal != null ? t(`来源会话 ${readableSessionRef(state, proposal.sessionId)}`, `From ${readableSessionRef(state, proposal.sessionId)}`) : t('（手动编辑或内建模板）', '(manual edit or built-in)')}
                            </span>
                            <span className={sharedStyles.memAct} data-dsha-mem-act="1" style={{ marginLeft: 'auto' }}>
                              {proposal?.status === 'pending'
                                ? opBtn('primary', t('对', 'Accept'), () => store.resolveMemoryProposal(proposal.id, 'confirm').then((r) => { if (r.conflictQueued) throw new Error(t('已冻结为记忆冲突，尚未写入；请前往裁决。', 'Frozen as a memory conflict; nothing was written.')) }), '已确认记住', 'Confirmed', mTid(`accept-${item.lineIndex}`, { key: 'acc', disabled: busy, 'aria-label': t(`确认记住：${item.text.slice(0, 24)}`, `Accept memory: ${item.text.slice(0, 24)}`) }))
                                : null}
                              {smBtn('ghost', t('改', 'Edit'), () => { beginInlineEdit(key, item.lineIndex, item.text) }, mTid(`edit-${item.lineIndex}`, { key: 'ed', disabled: busy || isInline || !cardReady, 'aria-label': t(`改：${item.text.slice(0, 24)}`, `Edit: ${item.text.slice(0, 24)}`) }))}
                              {cardReady ? smBtn('ghost', t('别记', 'Forget'), () => {
                                if (proposal?.status === 'applied') run(store.resolveMemoryProposal(proposal.id, 'revert'), t('已剔除这条记忆', 'Forgotten'))
                                else saveWithUndo(key, updateMemoryLine(files[key] ?? '', item.lineIndex, '', t('（当前无记录）', '(No entries yet)')), t('已剔除这条记忆', 'Forgotten'))
                              }, mTid(`forget-${item.lineIndex}`, { key: 'fg', disabled: busy || isInline, 'aria-label': t(`别记：${item.text.slice(0, 24)}`, `Forget: ${item.text.slice(0, 24)}`) })) : null}
                              {proposal != null ? smBtn('ghost', t('为什么记这个', 'Why this?'), () => {
                                setExpandedProv(prev => (expanded ? prev.filter(k => k !== provKey) : [...prev, provKey]))
                              }, mTid(`why-${item.lineIndex}`, { key: 'why', 'aria-expanded': expanded, 'aria-label': t(`为什么记这个：${item.text.slice(0, 24)}`, `Why this: ${item.text.slice(0, 24)}`) })) : null}
                              {expanded && proposal != null && ctx.uiWorkspace != null ? smBtn('ghost', t('跳回源会话', 'Open source chat'), () => {
                                openSessionAndClose(ctx, proposal.sessionId)
                              }, mTid(`jump-${item.lineIndex}`, { key: 'jmp' })) : null}
                            </span>
                          </div>
                          {expanded && proposal != null ? (
                            <div className={sharedStyles.viewMuted} data-testid={`${testId}-prov-detail-${item.lineIndex}`}>
                              {hasQuote
                                ? t(`原话：「${proposal.sourceQuote}」`, `Verbatim: "${proposal.sourceQuote}"`)
                                : proposal.origin === 'user-explicit'
                                  ? t('由你确认记入（未附逐字原话引文）。', 'Confirmed by you (no verbatim quote recorded).')
                                  : t('没有逐字原话：这条是主理人的综合判断。', 'No verbatim quote: this line is assistant synthesis.')}
                              {proposal.synthesis != null ? t(` · 引申：${proposal.synthesis}`, ` · Inferred: ${proposal.synthesis}`) : null}
                              {metaTags.length > 0 ? row(metaTags.map(m => <span key={m}>{nTag('quiet', m)}</span>), { style: { marginTop: '4px', gap: '4px' } }) : null}
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                ),
        ]),
      )
    }

    const commitmentRows = parseCommitmentRows(files['shared/commitments.md'] ?? '').filter(r => r.status !== 'cancelled' && !overdueIds.has(r.id) && matchText(r.text))
    const filteredSchedules = schedules.filter(s => matchText(`${s.title} ${s.scheduledAt ?? ''}`))
    const filteredArrivals = arrivals.filter(a => matchText(a.fileName))
    const filteredDeliverables = state.deliverables.filter(d => matchText(`${d.title} ${d.dir} ${d.authorLabel ?? ''}`))
    const delivTotal = state.deliverables.length
    const tabs: ReadonlyArray<readonly [HubTab, string]> = [
      ['all', t('全部', 'All')], ['memory', t('偏好与共识', 'Memory')], ['kb', t('资料库', 'Knowledge')],
      ['skills', t('打法库', 'Skills')], ['commitments', t('承诺待办', 'Commitments')],
      ['deliverables', t(`交付文档 (${delivTotal})`, `Deliverables (${delivTotal})`)],
    ]
    const tabIds = tabs.map(([id]) => id)
    const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: HubTab): void => {
      const idx = tabIds.indexOf(id)
      const last = tabIds.length - 1
      let next: HubTab | undefined
      if (event.key === 'ArrowRight') next = tabIds[(idx + 1) % tabIds.length]
      else if (event.key === 'ArrowLeft') next = tabIds[(idx - 1 + tabIds.length) % tabIds.length]
      else if (event.key === 'Home') next = tabIds[0]
      else if (event.key === 'End') next = tabIds[last]
      if (next === undefined) return
      event.preventDefault()
      switchTab(next)
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="dsha-memhub-tab-${next}"]`)
        if (el instanceof HTMLElement) el.focus()
      })
    }

    return pageShell(
      'dsha-memory-hub-panel',
      t('记忆与成果', 'Memory & Vault'),
      row([
        <h1 key="h1">{t('记忆与成果', 'Memory & Vault')}</h1>,
        pendingConflicts.length > 0 ? <span key="c">{nTag('warning', t(`${pendingConflicts.length} 条冲突待裁决`, `${pendingConflicts.length} conflicts`))}</span> : null,
      ]),
      row([
        smBtn('ghost', t('自动化任务', 'Schedules'), openNativeSchedules, { key: 'sched', icon: NIcon('Clock', 14) }),
        primary?.currentSessionId
          ? smBtn('outline', t(`回到${primary.displayName}`, `Back to ${primary.displayName}`), () => { openSessionAndClose(ctx, primary.currentSessionId) }, mId('back-primary', { key: 'bp' }))
          : null,
        smBtn('ghost', NIcon('Refresh', 14), () => {
          void Promise.all([store.refresh(), loadAll()]).catch((e: unknown) => { onErr(e) })
          if (tab === 'skills') loadSkills()
          if (memSeatId !== '') setSeatMemTick(n => n + 1)
        }, { key: 'ref', 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') }),
      ]),
      [
        <div key="qbar" className={styles.quickBar} data-dsha-quick-bar="1" data-testid="dsha-memhub-quick-remember">
          {NIcon('Think', 15)}
          <NInput
            value={quickText}
            onChange={setQuickText}
            disabled={busy}
            aria-label={t('快速记住一条偏好或背景', 'Quickly remember a preference or note')}
            data-testid="dsha-memhub-quick-input"
            placeholder={t('告诉主理人记住一条偏好或约定，回车即记…', 'Tell your assistant something to remember, press Enter…')}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submitQuickRemember() } }}
          />
          {smBtn('ghost', quickTarget === 'USER.md' ? t('记入：个人偏好', 'To: Preferences') : t('记入：跨幕僚共识', 'To: Shared'), () => {
            setQuickTarget(prev => (prev === 'USER.md' ? 'shared/MEMORY.md' : 'USER.md'))
          }, { disabled: busy, title: t('切换写入位置', 'Switch target memory') })}
          {smBtn('primary', t('记住', 'Save'), submitQuickRemember, mId('quick-submit', { disabled: busy || quickText.trim() === '' || !isReady(quickTarget) }))}
        </div>,
        state.error != null ? (
          <div key="serr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-state-error">
            <span>{t('记忆与成果数据加载失败，当前显示的是上次成功加载的内容。', 'Memory & Vault could not refresh; showing the last successful load.')}</span>
            {smBtn('ghost', t('重试加载', 'Retry'), () => { void Promise.all([store.refresh(), loadAll()]).catch((e: unknown) => { onErr(e) }) })}
          </div>
        ) : null,
        failedKeys.length > 0 ? (
          <div key="lerr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" aria-live="assertive" data-dsha-err="1" data-testid="dsha-memhub-load-error">
            <span>{t(`部分文件读取失败（${failedKeys.join(', ')}），写入已锁定以防误清空：`, `Failed to load (${failedKeys.join(', ')}); writes locked to protect existing data:`)}</span>
            {smBtn('ghost', tRetry, () => void loadAll())}
          </div>
        ) : null,

        <div key="frow" className={styles.filterRow}>
          <div className={styles.filterTabs} role="group" aria-label={t('内容分区', 'Sections')}>
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`dsha-memhub-tab-${id}`}
                data-dsha-filter-tab="1"
                id={`dsha-memhub-tab-${id}`}
                aria-pressed={tab === id}
                className={cls(styles.filterTab, tab === id && styles.on)}
                onClick={() => { switchTab(id) }}
                onKeyDown={(e) => { onTabKeyDown(e, id) }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={styles.searchBox} data-dsha-search-box="1">
            <NInput
              type="search"
              value={query}
              onChange={setQuery}
              icon={NIcon('Search', 14)}
              aria-label={t('搜索记忆与交付文档', 'Search memory and deliverables')}
              placeholder={t('搜索记忆、待办或交付…', 'Search memory or files…')}
            />
            {query !== '' ? smBtn('ghost', NIcon('Close', 12), () => { setQuery('') }, { 'aria-label': t('清除搜索', 'Clear search') }) : null}
          </div>
        </div>,

        state.memoryProposalsError === true ? (
          <div key="perr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-proposals-error">
            <span>{t('待确认记忆队列读取失败；提案可能未显示。', 'The pending-memory queue could not be read; proposals may be missing.')}</span>
            {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() })}
          </div>
        ) : null,
        state.conflictsError === true ? (
          <div key="cerr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-conflicts-error">
            <span>{t('记忆冲突队列读取失败；待裁决项可能未显示。', 'The memory conflict queue could not be read; pending decisions may be missing.')}</span>
            {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() })}
          </div>
        ) : null,
        filteredConflicts.length > 0 ? sec(
          'dsha-memhub-conflicts',
          secHead('Warning', t(`待你裁决的记忆冲突（${filteredConflicts.length}）`, `Memory Conflicts (${filteredConflicts.length})`)),
          stack(filteredConflicts.map(c => renderConflictDiffCard(c, {
            testIdPrefix: 'dsha-memhub-conflict',
            busy,
            lang,
            armed: armedConflictId === c.id,
            onAccept: () => { onAcceptConflict(c) },
            onKeep: () => { setArmedConflictId(undefined); run(() => store.resolveConflict(c.id, 'keep_existing'), t('已保留原规矩', 'Kept current rule')) },
          }))),
        ) : null,
        <span key="props">
          {renderProposalsCard(filteredProposals, {
            testId: 'dsha-memhub-proposals',
            busy,
            lang,
            onConfirm: (id) => {
              const proposal = pendingProposals.find(p => p.id === id)
              if (proposal?.untrustedContext === true) { setRiskModal({ kind: 'proposal', item: proposal }); setRiskAck(false); return }
              run(() => store.resolveMemoryProposal(id, 'confirm').then((r) => { if (r.conflictQueued) throw new Error(t('已冻结为记忆冲突，尚未写入；请前往裁决。', 'Frozen as a memory conflict; nothing was written.')) }), t('已确认记住', 'Saved to memory'))
            },
            onDismiss: (id) => { run(() => store.resolveMemoryProposal(id, 'dismiss'), t('已忽略', 'Ignored')) },
          })}
        </span>,
        filteredGrowth.length > 0 ? sec(
          'dsha-memhub-growth',
          secHead('Think', t(`待你批准的进修提案（${filteredGrowth.length}）`, `Pending Growth Proposals (${filteredGrowth.length})`)),
          stack(filteredGrowth.map((gp) => {
            const gDraft = growthDrafts[gp.id] ?? gp.skillBody ?? ''
            const gActions: readonly string[] = gp.allowedActions ?? []
            return card([
              between([
                <strong key="t">{gp.kind === 'skill' ? t(`✨ 打法提案：${gp.title}`, `✨ Skill draft: ${gp.title}`)
                  : gp.kind === 'prune' ? t(`🗑 退役建议：${gp.title}`, `🗑 Retire skill: ${gp.title}`)
                    : gp.kind === 'rule' ? t(`📌 口径合并：${gp.title}`, `📌 Merge rule: ${gp.title}`)
                      : t(`📚 资料入库：${gp.title}`, `📚 KB ingest: ${gp.title}`)}</strong>,
                <span key="tg">{gp.untrustedContext
                  ? nTag('warning', t('外源上下文 · 须二次核对', 'Untrusted · confirm required'))
                  : gp.confidentialContext === true
                    ? nTag('warning', t('涉密上下文 · 须二次核对', 'Confidential · confirm required'))
                    : nTag('info', t('待批准', 'Pending'))}</span>,
              ], { key: 'h' }),
              <div key="m" className={sharedStyles.viewMuted}>{gp.summary}</div>,
              gp.kind === 'skill' && gp.skillBody ? (
                <textarea
                  key="ta"
                  data-testid={`dsha-memhub-growth-body-${gp.id}`}
                  className={sharedStyles.cabTa}
                  aria-label={t(`进修提案正文：${gp.title}`, `Growth proposal body: ${gp.title}`)}
                  value={gDraft}
                  onChange={onVal((v) => { setGrowthDrafts(prev => ({ ...prev, [gp.id]: v })) })}
                />
              ) : null,
              row([
                gActions.includes('dismiss')
                  ? smBtn('ghost', tDismiss, () => { resolveGrowthProposal(gp, 'dismiss') }, mId(`growth-dismiss-${gp.id}`, { key: 'd', disabled: busy }))
                  : null,
                gActions.includes('confirm') ? smBtn('primary', (gp.untrustedContext || gp.confidentialContext === true) ? t('核对并批准', 'Review & approve')
                  : gp.kind === 'skill' ? t('批准并生效', 'Approve & apply')
                    : gp.kind === 'prune' ? (pruneArm === gp.id ? t('再次点击确认删除', 'Click again to delete') : t('退役并删除', 'Retire & delete'))
                      : gp.kind === 'rule' ? t('确认合并', 'Confirm merge') : t('确认存入', 'Confirm ingest'),
                () => { onApproveGrowth(gp) }, mId(`growth-approve-${gp.id}`, { key: 'a', disabled: busy })) : null,
              ], { key: 'r', className: sharedStyles.end }),
            ], mId(`growth-${gp.id}`, { key: gp.id }))
          })),
        ) : null,
        filteredGrowthReceipts.length > 0 ? sec(
          'dsha-memhub-growth-receipts',
          secHead('Think', t(`已生效（可撤回，${filteredGrowthReceipts.length}）`, `Applied (revertable, ${filteredGrowthReceipts.length})`)),
          stack(filteredGrowthReceipts.map(gp => card([
            between([
              <strong key="t">{gp.title}</strong>,
              <span key="tg">{nTag('success', t('已生效', 'Applied'))}</span>,
            ], { key: 'h' }),
            <div key="m" className={sharedStyles.viewMuted}>{gp.summary}</div>,
            row([
              canRevertGrowth(gp)
                ? smBtn('ghost',
                  revertArm === gp.id ? t('再次点击确认撤回', 'Click again to undo') : t('撤回', 'Undo'),
                  () => {
                    if (revertArm !== gp.id) {
                      setRevertArm(gp.id)
                      toastWarn(t('撤回会撤销刚刚生效的改动；再次点击确认。', 'Undoing reverses the change just applied; click again to confirm.'), { holdMs: 4200 })
                      return
                    }
                    setRevertArm(undefined)
                    resolveGrowthProposal(gp, 'revert')
                  },
                  mId(`growth-revert-${gp.id}`, { key: 'r', disabled: busy }))
                : <span key="nr" className={sharedStyles.viewMuted}>{t('资料已入库，撤回请到资料库处理。', 'Filed into the library; undo it there.')}</span>,
            ], { key: 'r', className: sharedStyles.end }),
          ], mId(`growth-receipt-${gp.id}`, { key: gp.id })))),
        ) : null,
        (tab === 'all' || tab === 'memory') ? <span key="u">{renderMemoryCard('dsha-memhub-user', t('我的画像与偏好', 'About Me & Preferences'), 'USER.md',
          t('尚未记录个人偏好；可在上方输入一句回车即记，或在对话里说「记住：…」。', 'No preferences yet. Use the bar above or say "Remember: ..." in chat.'))}</span> : null,
        (tab === 'all' || tab === 'memory') ? <span key="s">{renderMemoryCard('dsha-memhub-shared', t('跨幕僚共享背景', 'Shared Background'), 'shared/MEMORY.md',
          t('暂无跨幕僚共享共识；确认后的重要背景会自动同步给各专业幕僚。', 'No shared notes yet.'))}</span> : null,
        tab === 'memory' && state.manifest.seats.length > 0 ? sec(
          'dsha-memhub-seat-mem',
          secHead('Think', t('按席位查看专属记忆', 'Per-Seat Memory'), (
            <select data-testid="dsha-memhub-seat-select" aria-label={t('选择要查看专属记忆的幕僚', 'Advisor whose private memory to view')} className={sharedStyles.cabIn} value={memSeatId} onChange={onVal(setMemSeatId)}>
              <option value="">{t('选择一位幕僚…', 'Select advisor…')}</option>
              {state.manifest.seats.map(s => <option key={s.id} value={s.id}>{s.displayName}</option>)}
            </select>
          )),
          memSeatId !== '' ? card([
            seatMem.status === 'error'
              ? keyed('err', emptyRow(t('加载席位专属记忆失败，请重试。', 'Failed to load advisor memory.'), smBtn('outline', tRetry, () => { setSeatMemTick(n => n + 1) }), 'dsha-memhub-seat-mem-error'))
              : seatMem.status === 'loading' ? keyed('loading', muted(t('正在加载席位专属记忆…', 'Loading advisor memory…')))
                : parseMemoryItems(seatMem.text).length === 0 ? keyed('empty', muted(t('该席位尚无专属记忆条目。', 'No private memory notes for this advisor.')))
                  : (
                    <ul key="sl" className={styles.memList}>
                      {parseMemoryItems(seatMem.text).map(it => (
                        <li key={String(it.lineIndex)} className={sharedStyles.memItem}>
                          <span className={styles.wrapTxt}>{renderInlineBold(it.text)}</span>
                        </li>
                      ))}
                    </ul>
                  ),
          ]) : null,
        ) : null,

        tab === 'kb' ? sec(
          'dsha-memhub-kb',
          secHead('Search', t(`资料库与试搜（${kbCollections.length}）`, `Knowledge (${kbCollections.length})`)),
          card([
            !kbCollections.length
              ? (
                <div key="kbc" className={sharedStyles.viewMuted}>
                  {t(
                    '尚未挂载资料库；拖入文件或点击「收入资料库」即可建索引。',
                    'No knowledge collections yet; drop a file or save a deliverable.',
                  )}
                </div>
              )
              : row(
                kbCollections.map(c => (
                  <span key={c.id}>{nTag(c.classification === 'confidential' ? 'warning' : 'outline', `${c.title} · ${c.docCount} · ${c.classification === 'confidential' ? t('机密', 'Confidential') : c.classification === 'internal' ? t('内部', 'Internal') : t('公开', 'Public')}`)}</span>
                )),
                { key: 'kbc' },
              ),
            <div key="kbs" className={styles.kbSearch} data-dsha-kb-search="1">
              <NInput
                data-testid="dsha-memhub-kb-input"
                value={kbQuery}
                onChange={(v) => { setKbQuery(v); setKbHits([]); setKbMeta(undefined) }}
                aria-label={t('搜索本地资料库', 'Search local knowledge base')}
                placeholder={t('关键词即时检索本地资料库…', 'Search local knowledge base…')}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); runKbSearch() } }}
              />
              {smBtn('primary', kbLoading ? t('搜索中…', 'Searching…') : t('试搜', 'Search'), runKbSearch, mId('kb-search', { disabled: kbLoading }))}
            </div>,
            kbMeta ? <div key="kbm" className={cls(sharedStyles.viewMuted, styles.mt6)}>{kbMeta}</div> : null,
            kbHits.length > 0 ? stack(kbHits.map((h, i) => (
              <div key={String(i)} className={sharedStyles.viewItem} data-dsha-view-item="1">
                {row([
                  <strong key="p">{`${h.relativePath}:L${h.lineStart}`}</strong>,
                  h.sectionPath ? <span key="s">{nTag('quiet', h.sectionPath)}</span> : null,
                ])}
                {muted(h.snippet)}
              </div>
            )), { key: 'kbh', className: styles.mt6, 'data-testid': 'dsha-memhub-kb-hits' }) : null,
          ]),
        ) : null,

        tab === 'skills' ? sec(
          'dsha-memhub-skills',
          secHead('Think', t(`打法库（${filteredSkills.length}）`, `Skills (${filteredSkills.length})`), smBtn('outline', t('导出（未完全脱敏）', 'Export (partial redaction)'), () => {
            void store.growthOp<{ markdown?: string }>({ action: 'export-skills' }).then((r) => {
              if (!aliveRef.current) return
              if (typeof r.markdown !== 'string' || r.markdown.trim() === '') {
                toastWarn(t('没有可导出的打法内容。', 'No skill content to export.'))
                return
              }
              setExportMd(r.markdown)
              toastWarn(t('已生成导出包；仅脱敏凭据/邮箱/路径，分享前请复核业务内容。', 'Export ready; only credentials/emails/paths were redacted. Review business content before sharing.'))
            }, (e: unknown) => { if (aliveRef.current) onErr(e) })
          }, mId('skills-export'))),
          exportMd ? card([
            <textarea key="ta" className={sharedStyles.cabTa} readOnly={true} value={exportMd} aria-label={t('打法导出包（部分脱敏，分享前请复核）', 'Skill export (partial redaction; review before sharing)')} />,
            smBtn('ghost', t('收起', 'Close'), () => { setExportMd(undefined) }, { key: 'cl' }),
          ], mId('skills-export-box')) : null,
          editSkill ? card([
            <strong key="t">{t(`微调：${editSkill.title}`, `Edit: ${editSkill.title}`)}</strong>,
            <textarea
              key="body"
              className={sharedStyles.cabTa}
              data-testid="dsha-memhub-skill-body"
              aria-label={t(`打法正文：${editSkill.title}`, `Skill body: ${editSkill.title}`)}
              value={editSkill.body}
              onChange={onVal((v) => { setSkillDiscard(undefined); setEditSkill({ ...editSkill, body: v }) })}
            />,
            editSkill.scope === 'shared' ? row(state.manifest.seats.map(s => (
              <label key={s.id} className={sharedStyles.cabRow} style={{ fontSize: '12px' }}>
                <input
                  type="checkbox"
                  checked={!editSkill.seats.length || editSkill.seats.includes(s.id)}
                  onChange={(e) => {
                    const all = state.manifest.seats.map(x => x.id)
                    const b = editSkill.seats.length ? editSkill.seats : all
                    const n = e.target.checked ? [...new Set([...b, s.id])] : b.filter(x => x !== s.id)
                    if (n.length === 0) { toastWarn(t('至少保留一个席位；如需全席可见，请保持全部勾选。', 'Keep at least one seat; check all for shared visibility.')); return }
                    setSkillDiscard(undefined); setEditSkill({ ...editSkill, seats: n.length === all.length ? [] : n })
                  }}
                />
                {s.displayName}
              </label>
            )), { key: 'seats' }) : null,
            <div key="sb">
              {saveBar({
                discarding: skillDiscard != null,
                dirty: skillDirty,
                dirtyMsg: t('有未保存的打法修改', 'Unsaved skill edits'),
                cleanMsg: t('打法正文编辑模式', 'Skill editor'),
                onKeep: () => { setSkillDiscard(undefined) },
                onCancel: cancelSkillEdit,
                onDiscard: () => { if (skillDiscard != null) applySkillTarget(skillDiscard) },
                onSave: saveSkillEdit,
                saveLabel: tSave,
                saveDisabled: busy,
                cancelId: 'dsha-memhub-skill-cancel',
                discardId: 'dsha-memhub-skill-discard',
                saveId: 'dsha-memhub-skill-save',
              })}
            </div>,
          ], mId('skill-editor')) : null,
          skillsState === 'loading'
            ? emptyRow(t('正在加载打法库…', 'Loading skills…'))
            : skillsState === 'error'
              ? <div role="alert" data-testid="dsha-memhub-skills-error">{emptyRow(t('打法库加载失败。', 'Failed to load skills.'), smBtn('outline', tRetry, () => { loadSkills() }, mId('skills-retry')))}</div>
              : filteredSkills.length === 0
                ? emptyRow(q !== '' ? t('无匹配的打法条目。', 'No matching skills.') : t('暂无打法条目。', 'No skills yet.'))
                : stack(filteredSkills.map(sk => card([
                  between([
                    <strong key="t">{sk.title}</strong>,
                    row([
                      <span key="sc">{nTag(sk.scope === 'bundled' ? 'quiet' : 'info', sk.scope === 'bundled' ? t('内置', 'Bundled') : sk.scope === 'shared' ? t('共享', 'Shared') : t('专属', 'Seat'))}</span>,
                      <span key="ht">{nTag('neutral', t(`命中 ${sk.hits}`, `${sk.hits} hits`))}</span>,
                      sk.negativeCount > 0 ? <span key="ng">{nTag('warning', t(`负反馈 ${sk.negativeCount}`, `${sk.negativeCount} flagged`))}</span> : null,
                      sk.scope !== 'bundled'
                        ? smBtn('ghost', t('微调', 'Edit'), () => { openSkillEditor(sk) }, mId(`skill-edit-${sk.slug}`, { key: 'ed' }))
                        : null,
                    ], { key: 'r' }),
                  ], { key: 'h' }),
                  <div key="d" className={sharedStyles.viewMuted}>{sk.description}</div>,
                ], mId(`skill-${sk.slug}`, { key: `${sk.scope}:${sk.ownerSeatId ?? ''}:${sk.slug}` })))),
        ) : null,

        (tab === 'all' || tab === 'commitments') && filteredOverdue.length > 0 ? sec(
          'dsha-memhub-overdue',
          secHead('Warning', t(`到期待复审（${filteredOverdue.length}）`, `Overdue for review (${filteredOverdue.length})`)),
          stack(filteredOverdue.map(entry => (
            <div key={entry.id} className={sharedStyles.viewItem} data-dsha-view-item="1" data-testid={`dsha-overdue-${entry.id}`}>
              {between([
                <strong key="t" style={{ fontWeight: 500 }}>{entry.text}</strong>,
                <span key="d">{nTag('warning', t(`到期 ${fmtLocalDate(entry.dueAt)}`, `Due ${fmtLocalDate(entry.dueAt)}`))}</span>,
              ])}
              {entry.quote !== '' ? muted(t(`原话：「${entry.quote}」`, `Verbatim: "${entry.quote}"`)) : null}
              {restating?.id === entry.id ? (() => {
                const editing = restating
                const saveRestate = (): void => {
                  const txt = editing.text.trim()
                  if (!txt) { toastWarn(t('请输入修改后的承诺内容，或点取消。', 'Enter new wording or cancel.')); return }
                  run(store.commitmentsOp({ action: 'edit', id: entry.id, text: txt }).then(() => { setRestating(undefined) }), t('已改口径', 'Restated'),
                    () => {
                      void store.commitmentsOp({ action: 'edit', id: entry.id, text: entry.text }).then(() => loadAll())
                        .then(() => { toastOk(t('已撤销改口径', 'Reverted')) }).catch((e: unknown) => { onErr(e) })
                    })
                }
                const restateDirty = editing.text.trim() !== editing.original.trim()
                return (
                  <div className={styles.col4}>
                    <NInlineEditor
                      value={editing.text}
                      label={entry.text}
                      onChange={(v) => { setRestating({ ...editing, text: v }) }}
                      onSave={saveRestate}
                      onCancel={() => { setRestating(undefined) }}
                    />
                    {saveBar({
                      discarding: false,
                      dirty: restateDirty,
                      dirtyMsg: t('已修改 · Enter 保存 / Esc 取消', 'Edited · Enter to save / Esc to cancel'),
                      cleanMsg: t('改口径编辑模式 · Enter 保存 / Esc 取消', 'Restate mode · Enter to save / Esc to cancel'),
                      onKeep: () => {},
                      onCancel: () => { setRestating(undefined) },
                      onDiscard: () => { setRestating(undefined) },
                      onSave: saveRestate,
                      saveLabel: tSave,
                      saveDisabled: busy || editing.text.trim() === '',
                      cancelId: 'dsha-overdue-restate-cancel',
                      discardId: 'dsha-overdue-restate-discard',
                      saveId: 'dsha-overdue-restate-save',
                    })}
                  </div>
                )
              })() : row([
                opBtn('outline', t('延期 1 天', 'Postpone 1 day'), () => store.commitmentsOp({ action: 'postpone', id: entry.id, days: 1 }),
                  '已延期一天', 'Postponed one day', tid(`dsha-overdue-postpone-${entry.id}`, { key: 'p', disabled: busy })),
                smBtn('ghost', t('改口径', 'Restate'), () => { setRestating({ id: entry.id, text: entry.text, original: entry.text }) },
                  tid(`dsha-overdue-restate-${entry.id}`, { key: 'r', disabled: busy })),
                opBtn('ghost', t('作废', 'Cancel'), () => store.commitmentsOp({ action: 'cancel', id: entry.id }),
                  '已作废并留痕', 'Cancelled with a trace', tid(`dsha-overdue-cancel-${entry.id}`, { key: 'c', disabled: busy })),
                entry.sourceSessionId !== 'unknown' && ctx.uiWorkspace != null
                  ? smBtn('ghost', t('来源会话', 'Source chat'), () => { openSessionAndClose(ctx, entry.sourceSessionId) }, { key: 's' })
                  : null,
              ])}
            </div>
          ))),
        ) : null,

        (tab === 'all' || tab === 'commitments') ? sec(
          'dsha-memhub-schedules',
          secHead('Clock', t('承诺待办与定时提醒', 'Commitments & Reminders'), smBtn('ghost', t('管理定时任务 →', 'Manage schedules →'), openNativeSchedules)),
          state.schedulesError === true ? (
            <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-schedules-error">
              <span>{t('日程提醒加载失败，当前列表可能不完整。', 'Schedules failed to load; this list may be incomplete.')}</span>
              {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() }, tid('dsha-memhub-schedules-retry'))}
            </div>
          ) : !filteredSchedules.length && !commitmentRows.length ? emptyRow(
            q !== ''
              ? t('无匹配的待办或提醒。', 'No matching commitments.')
              : t('暂无待跟踪的承诺事项，定时提醒可在左栏「规矩」与「自动化任务」中查看管理。', 'No open commitments. Manage recurring reminders in Routines or Automations.'),
            smBtn('outline', t('查看自动化任务', 'Open Automations'), openNativeSchedules),
          ) : card([
            filteredSchedules.length > 0 ? row(filteredSchedules.map(s => (
              <span key={s.id}>{nTag('info', `${s.title}${s.scheduledAt ? ` · ${fmtScheduleAt(s.scheduledAt)}` : ''}`)}</span>
            )), { key: 'sc' }) : null,
            commitmentRows.length > 0 ? (
              <ul key="cl" className={styles.memList}>
                {commitmentRows.map(r => (
                  <li key={r.id} className={sharedStyles.memItem} data-testid={`dsha-commit-${r.id}`}>
                    {restating?.id === r.id
                      ? <input className={cls(sharedStyles.cabIn, styles.flex1)} aria-label={t('承诺新口径', 'New commitment wording')} value={restating.text} onChange={(e) => { setRestating({ ...restating, text: e.target.value }) }} />
                      : <span className={styles.wrapTxt}>{renderInlineBold(r.text)}</span>}
                    {commitmentStatusTag(r, lang)}
                    <span className={sharedStyles.memAct}>
                      {restating?.id === r.id ? (
                        <>
                          {smBtn('primary', t('保存', 'Save'), () => {
                            const text = restating.text.trim()
                            if (text === '') { toastWarn(t('承诺内容不能为空。', 'Commitment text cannot be empty.')); return }
                            run(store.commitmentsOp({ action: 'edit', id: r.id, text }), t('已改口径', 'Restated'), () => {
                              void store.commitmentsOp({ action: 'edit', id: r.id, text: r.text }).then(() => { setRestating(undefined) })
                            })
                          }, tid(`dsha-commit-save-${r.id}`, { key: 's' }))}
                          {smBtn('ghost', t('取消', 'Cancel'), () => { setRestating(undefined) }, tid(`dsha-commit-cancel-${r.id}`, { key: 'c' }))}
                        </>
                      ) : (
                        <>
                          {smBtn('ghost', t('改口径', 'Restate'), () => { setRestating({ id: r.id, text: r.text, original: r.text }) }, tid(`dsha-commit-edit-${r.id}`, { key: 'e' }))}
                          {smBtn('ghost', t('延期 1 天', '+1 day'), () => { run(store.commitmentsOp({ action: 'postpone', id: r.id, days: 1 }), t('已延期一天', 'Postponed one day')) }, tid(`dsha-commit-postpone-${r.id}`, { key: 'p' }))}
                          {smBtn('ghost', cancelCommitArm === r.id ? t('再次点击作废', 'Click again to cancel') : t('作废', 'Cancel'), () => {
                            if (cancelCommitArm !== r.id) { setCancelCommitArm(r.id); toastWarn(t('再次点击确认作废该承诺。', 'Click again to cancel this commitment.')); return }
                            setCancelCommitArm(undefined)
                            run(store.commitmentsOp({ action: 'cancel', id: r.id }), t('已作废', 'Cancelled'))
                          }, tid(`dsha-commit-cancel-op-${r.id}`, { key: 'x' }))}
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null,
          ]),
        ) : null,

        (tab === 'all' || tab === 'deliverables') ? sec(
          'dsha-memhub-deliverables',
          secHead('DeliverDoc', t(`收件箱与正式交付文档（${delivTotal}）`, `Inbox & Deliverables (${delivTotal})`)),
          state.ignoredInboxFiles != null && state.ignoredInboxFiles.length > 0 ? (
            <div className={cls(sharedStyles.cabNotice, sharedStyles.warn)} role="status" data-testid="dsha-memhub-inbox-unsupported">
              <span>{t(`有 ${state.ignoredInboxFiles.length} 个文件类型不在支持范围，未进入收件箱：${state.ignoredInboxFiles.slice(0, 3).join('、')}`, `${state.ignoredInboxFiles.length} unsupported inbox file(s) were skipped: ${state.ignoredInboxFiles.slice(0, 3).join(', ')}`)}</span>
            </div>
          ) : null,
          filteredArrivals.length > 0 ? card(filteredArrivals.map(a => (
            <div key={a.id} className={sharedStyles.memItem}>
              <span className={cls(sharedStyles.cabRow, styles.flex1)} style={{ flexWrap: 'nowrap' }}>
                <NFileIcon path={a.fileName} size={18} />
                <span className={styles.wrapTxt}>{a.fileName}</span>
              </span>
              {row([
                opBtn('ghost', tDismiss, () => store.inboxOp(a.id, 'dismiss'), '已忽略', 'Dismissed', { key: 'd', disabled: busy }),
                opBtn('primary', t('交给主理人拆解', 'Analyze'), () => store.inboxOp(a.id, 'dispatch'), '已派发给主理人拆解', 'Dispatched', { key: 'a', disabled: busy }),
              ])}
            </div>
          ))) : null,
          !filteredDeliverables.length
            ? emptyRow(q !== '' ? t('无匹配的交付文档。', 'No matching deliverables.') : t('工作台暂无正式交付文档；交办方案或财务核验后，成果卡片会汇总在这里。', 'No formal deliverables yet.'))
            : (
              <div className={sharedStyles.fileGrid} data-dsha-file-grid="1">
                {filteredDeliverables.map(item => (
                  <div key={item.dir} className={styles.col4}>
                    {renderDeliverableCard(item, {
                      testId: `dsha-memhub-deliv-${item.dir}`,
                      lang,
                      disabled: primary?.currentSessionId == null,
                      onOpen: () => {
                        if (primary?.currentSessionId) {
                          openDeliverableInReader(ctx, primary.currentSessionId, {
                            dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}),
                          })
                        }
                      },
                    })}
                    {tab === 'deliverables'
                      ? opBtn(
                        'ghost',
                        goldenDirs.has(item.dir) ? t('★ 已标为标杆案例', '★ Golden benchmark') : t('☆ 标为标杆案例', '☆ Mark golden'),
                        () => store.growthOp({ action: 'toggle-golden', dir: item.dir, title: item.title, ...(item.authorSeatId ? { seatId: item.authorSeatId } : {}) }),
                        '已更新标杆案例标记',
                        'Updated golden marker',
                        mId(`golden-${item.dir}`),
                      )
                      : null}
                  </div>
                ))}
              </div>
            ),
        ) : null,
      ],
      (() => {
        const isG = riskModal?.kind === 'growth'
        const isP = riskModal?.kind === 'proposal'
        const gi = isG ? riskModal.item : undefined
        const giConfOnly = gi !== undefined && !gi.untrustedContext && gi.confidentialContext === true
        const ci = riskModal?.kind === 'conflict' ? riskModal.item : undefined
        const pi = isP ? riskModal.item : undefined
        return (
          <NRiskConfirm
            open={riskModal != null}
            title={gi ? (giConfOnly ? t('确认批准含涉密上下文的进修提案？', 'Approve growth proposal from confidential context?') : t('确认批准含外源上下文的进修提案？', 'Approve growth proposal from external context?'))
              : isP ? t('确认记住来自外源的内容？', 'Remember content from an external source?')
                : t('确认采纳外部来源的记忆覆盖？', 'Overwrite memory from external source?')}
            description={gi ? (giConfOnly
              ? t(`该进修提案「${gi.title}」来源于涉密上下文，且目标范围/密级发生降级：${gi.summary}`, `Confidential context: approving "${gi.title}" affects a lower-clearance target: ${gi.summary}`)
              : t(`该进修提案「${gi.title}」来源于含外部网页/不可信内容的会话：${gi.summary}`, `Untrusted context: approving "${gi.title}" will activate: ${gi.summary}`))
              : pi ? t(`该记忆条目来自外部网页/不可信来源：将写入「${pi.bullet}」。`, `This memory came from untrusted external content: writes "${pi.bullet}".`)
                : ci ? t(`该更新来自外部网页/不可信来源：将覆盖「${ci.existingClaim}」为「${ci.proposedClaim}」。`, `Untrusted provenance: replaces "${ci.existingClaim}" with "${ci.proposedClaim}".`) : ''}
            acknowledgeLabel={gi ? (giConfOnly ? t('我已核对不含未脱敏机密信息，确认批准生效', 'I verified no unredacted confidential data leaks and confirm activating it') : t('我已核对提案内容可信，确认批准生效', 'I reviewed this draft and confirm activating it'))
              : isP ? t('我已核实该外源内容可信，确认写入长期记忆', 'I verified this external content and confirm writing it')
                : t('我已核实该外部信息可信，确认写入长期记忆', 'I verified this external claim and confirm writing it to memory')}
            cancelLabel={t('取消', 'Cancel')}
            closeLabel={t('关闭', 'Close')}
            confirmLabel={isG ? t('确认批准', 'Confirm approve') : isP ? t('确认记住', 'Confirm remember') : t('确认采纳', 'Confirm overwrite')}
            acknowledged={riskAck}
            disabled={busy}
            onAcknowledgedChange={setRiskAck}
            onCancel={() => { setRiskModal(undefined); setRiskAck(false) }}
            onConfirm={() => {
              const target = riskModal
              if (target == null) return
              setRiskModal(undefined)
              setRiskAck(false)
              if (target.kind === 'growth') resolveGrowthProposal(target.item, 'confirm', target.bodyDraft)
              else if (target.kind === 'proposal') run(store.resolveMemoryProposal(target.item.id, 'confirm', true).then((r) => { if (r.conflictQueued) throw new Error(t('已冻结为记忆冲突，尚未写入；请前往裁决。', 'Frozen as a memory conflict; nothing was written.')) }), t('已确认记住', 'Saved to memory'))
              else run(store.resolveConflict(target.item.id, 'accept_proposed', true), t('已采纳新规矩', 'Accepted new rule'))
            }}
          />
        )
      })(),
    )
  }
}

export function registerMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_MEMORY_PANEL_ID, createMemoryHubPanel(ctx, store), 'cabinet-client: memory hub panel')
}
