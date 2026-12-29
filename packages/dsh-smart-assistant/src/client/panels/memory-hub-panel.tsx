/** AI-native `记忆` (Memory) panel, opened from the sidebar footer utilities. */
import type { GrowthProposalRecord, KnowledgeSearchHit, MemoryConflict, MemoryProposalRecord } from '../../core/types.ts'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import {
  CabinetApiError, findPrimarySeat, isDecisionProposal, pendingOf, projectConflictsState, projectGrowthProposalsState,
  projectMemoryProposalsState,
  useCabinetState, type CabinetClientStore, type MemoryItemMutationResult,
} from '../contract/api'
import {
  loadFilesStatus, openSessionAndClose, registerNavPanel, type FileLoadMap,
} from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { useLatest, useVersionedAsync } from '../contract/hooks'
import { fmtErr, pluralEn, useT } from '../contract/i18n'
import { CABINET_MEMORY_PANEL_ID } from '../contract/ids'
import {
  NIcon, NInput, cabCard as card, cabRow as row, clearCabinetToast,
  cls, nTag, onVal, pageShell, saveBarUi, smBtn, tid, toastOk, toastWarn, useBusyLock,
} from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import {
  HUB_KEYS,
  MemoryHubRiskModal,
  formatMemoryTargetLabel,
  memoryDrafts,
  readApiErrorDetails,
  sec,
  secHead,
  type EditSkillState,
  type HubLens,
  type HubSkillItem,
  type HubSubView,
  type RiskModalState,
} from './memory-hub-helpers'
import { DreamRecoveryTab } from './dream-tab'
import { findInlineEditAnchor, isMemoryEntryInlineEditable, parseMemoryEntries, type ParsedMemoryEntry } from './memory-parse'
import { MemoryPlaybooksView } from './memory-playbooks-view'
import { MemoryRememberedView } from './memory-remembered-view'
import styles from './panels.module.css'

export { CABINET_MEMORY_PANEL_ID }

/** Applied edit proposals rewrite a line; explicit Forget must delete the current line, not undo the snapshot. */
const isAppliedEditProposal = (p: MemoryProposalRecord | undefined): boolean =>
  p?.status === 'applied'
  && (p.previousLine !== undefined || p.operation === 'rewrite' || p.operation === 'merge')

const mId = <T extends Record<string, unknown> = Record<string, never>>(s: string, extra?: T) =>
  tid(`dsha-memhub-${s}`, extra)

export function createMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): () => ReactElement {
  return function CabinetMemoryHubPanel() {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [fileState, setFileState] = useState<FileLoadMap>({ files: {}, ready: {}, shas: {} })
    const { files, ready: fileReady, shas } = fileState
    const [lens, setLens] = useState<HubLens>(() => memoryDrafts(store).lens ?? 'remembered')
    const [subView, setSubView] = useState<HubSubView>(() => memoryDrafts(store).subView ?? 'main')
    const [rawKey, setRawKey] = useState<'USER.md' | 'shared/MEMORY.md'>(() => memoryDrafts(store).rawKey ?? 'USER.md')
    const [query, setQuery] = useState('')
    const [quickText, setQuickText] = useState(() => memoryDrafts(store).quickText ?? '')
    const [quickTarget, setQuickTarget] = useState<'USER.md' | 'shared/MEMORY.md'>('USER.md')
    const [editingKey, setEditingKey] = useState<string | undefined>(() => memoryDrafts(store).editingKey)
    const [draftText, setDraftText] = useState(() => memoryDrafts(store).draftText ?? '')
    const [inlineEdit, setInlineEdit] = useState<
      { key: string; lineIndex: number; value: string; original: string; rawTarget: string } | undefined
    >(() => memoryDrafts(store).inlineEdit)
    const [inlineDiscardTarget, setInlineDiscardTarget] = useState<
      { key: string; lineIndex: number; value: string; rawTarget: string }
    >()
    const [sameHeadingConflict, setSameHeadingConflict] = useState<{
      targetFile: 'USER.md' | 'shared/MEMORY.md'
      bullet: string
      existingClaim: string
      expectedSha256?: string
    }>()
    const [armedConflictId, setArmedConflictId] = useState<string>()
    const [riskModal, setRiskModal] = useState<RiskModalState>()
    const [riskAck, setRiskAck] = useState(false)
    const [busy, lock] = useBusyLock()
    const [expandedProv, setExpandedProv] = useState<readonly string[]>([])
    const [discardTarget, setDiscardTarget] = useState<string>()
    const [memSeatId, setMemSeatId] = useState('')
    const [seatMem, setSeatMem] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; text: string }>({ status: 'idle', text: '' })
    const [seatMemTick, setSeatMemTick] = useState(0)
    const [kbQuery, setKbQuery] = useState('')
    const [kbHits, setKbHits] = useState<readonly KnowledgeSearchHit[]>([])
    const [kbMeta, setKbMeta] = useState<string>()
    const [skills, setSkills] = useState<readonly HubSkillItem[]>([])
    const [skillsState, setSkillsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
    const [editSkill, setEditSkill] = useState<EditSkillState | undefined>(() => memoryDrafts(store).editSkill)
    const [skillDiscard, setSkillDiscard] = useState<{ kind: 'close' } | { kind: 'lens'; lens: HubLens } | { kind: 'skill'; next: EditSkillState }>()
    const [growthDrafts, setGrowthDrafts] = useState<Readonly<Record<string, string>>>({})
    const [pruneArm, setPruneArm] = useState<string>()
    const [revertArm, setRevertArm] = useState<string>()
    const [draftShas, setDraftShas] = useState<Readonly<Record<string, string>>>(() => memoryDrafts(store).draftShas ?? {})
    const [exportMd, setExportMd] = useState<string>()
    const armTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const filesReq = useVersionedAsync()
    const skillsReq = useVersionedAsync()
    const kbReq = useVersionedAsync()
    const seatMemReq = useVersionedAsync()
    const exportReq = useVersionedAsync()
    const aliveRef = useRef(true)
    const kbLoading = kbReq.loading

    useEffect(() => {
      const cache = memoryDrafts(store)
      cache.quickText = quickText
      cache.editingKey = editingKey
      cache.draftText = draftText
      cache.rawKey = rawKey
      cache.draftShas = draftShas
      cache.inlineEdit = inlineEdit
      cache.editSkill = editSkill
      cache.lens = lens
      cache.subView = subView
    }, [quickText, editingKey, draftText, rawKey, draftShas, inlineEdit, editSkill, lens, subView])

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
    const loadAll = (): Promise<FileLoadMap | undefined> =>
      filesReq.run(({ signal }) => loadFilesStatus(store, HUB_KEYS, signal), { onSuccess: applyFiles })
    const loadSkills = (): void => {
      setSkillsState('loading')
      void skillsReq.run(
        ({ signal }) => store.growthOp({ action: 'list-skills' }, { signal }),
        {
          onSuccess: (r) => {
            setSkills([...r.skills])
            setSkillsState('ready')
          },
          onError: () => {
            setSkills([])
            setSkillsState('error')
          },
        },
      )
    }

    const conflictSig = state.conflicts.map(c => `${c.id}:${c.status}`).join(',')
    const propSig = (state.memoryProposals ?? []).map(p => `${p.id}:${p.status}`).join(',')
    const skillProposalSig = (state.growthProposals ?? [])
      .filter(p => p.kind === 'skill' || p.kind === 'prune')
      .map(p => `${p.id}:${p.status}`)
      .join(',')
    const skillProposalSigRef = useRef(skillProposalSig)
    useEffect(() => {
      if (skillProposalSigRef.current === skillProposalSig) return
      skillProposalSigRef.current = skillProposalSig
      setSkillsState('idle')
    }, [skillProposalSig])
    const { run: runSeatMem, invalidate: invalidateSeatMem } = seatMemReq
    const latestLoaders = useLatest({ loadAll, loadSkills })
    useEffect(() => {
      void store.refresh(true)
      void latestLoaders.current.loadAll()
    }, [state.manifest.revision, conflictSig, propSig, latestLoaders])
    useEffect(() => { if (lens === 'playbooks' && skillsState === 'idle') latestLoaders.current.loadSkills() }, [lens, skillsState, latestLoaders])
    useEffect(() => {
      if (memSeatId === '') {
        invalidateSeatMem()
        setSeatMem({ status: 'idle', text: '' })
        return
      }
      setSeatMem(prev => ({ status: 'loading', text: prev.text }))
      void runSeatMem(
        ({ signal }) => store.readFile(`advisors/${memSeatId}/MEMORY.md`, signal),
        {
          onSuccess: (r) => { setSeatMem({ status: 'ready', text: r.content }) },
          onError: () => { setSeatMem({ status: 'error', text: '' }) },
        },
      )
    }, [memSeatId, seatMemTick, state.manifest.revision, conflictSig, propSig, invalidateSeatMem, runSeatMem])
    useEffect(() => () => { aliveRef.current = false; if (armTimerRef.current != null) clearTimeout(armTimerRef.current) }, [])

    const memFocus = state.memoryFocus
    useEffect(() => {
      if (memFocus == null) return
      if (memFocus.seatId != null) setMemSeatId(memFocus.seatId)
      if (memFocus.tab === 'dream') setSubView('dream')
      else if (memFocus.tab === 'raw') setSubView('raw')
      else if (memFocus.tab === 'playbooks') { setSubView('main'); setLens('playbooks') }
      else if (memFocus.tab === 'remembered') { setSubView('main'); setLens('remembered') }
      store.consumeMemoryFocus()
    }, [memFocus])

    const editorRef = useRef({ editingKey, draftText, files, inlineEdit })
    editorRef.current = { editingKey, draftText, files, inlineEdit }

    const loadLatestForConflict = async (targetKey?: string): Promise<void> => {
      const fresh = await loadAll()
      if (!aliveRef.current || fresh == null || targetKey == null || !fresh.ready[targetKey]) return
      const nextSha = fresh.shas?.[targetKey]
      const nextContent = fresh.files[targetKey] ?? ''
      if (typeof nextSha === 'string' && nextSha.trim() !== '') recordDraftSha(targetKey, nextSha)
      else clearDraftSha(targetKey)
      setSameHeadingConflict((prev) => {
        if (prev == null || prev.targetFile !== targetKey) return prev
        const { expectedSha256: _old, ...rest } = prev
        return nextSha != null && nextSha.trim() !== '' ? { ...rest, expectedSha256: nextSha.trim() } : rest
      })
      const cur = editorRef.current
      let preservedDirty = false
      let inlineDropped = false
      if (cur.editingKey === targetKey) {
        if (cur.draftText === (cur.files[targetKey] ?? '')) setDraftText(nextContent)
        else preservedDirty = true
      }
      if (cur.inlineEdit != null && cur.inlineEdit.key === targetKey) {
        const edit = cur.inlineEdit
        if (edit.value === edit.original) {
          setInlineEdit(undefined)
        } else {
          // BUG-1034: re-anchor the inline target after an external rewrite (same text moved, or
          // the bullet at the same line was rewritten) so the next save cannot loop target_missing.
          const anchor = findInlineEditAnchor(nextContent, edit)
          if (anchor == null) {
            setInlineEdit(undefined)
            setInlineDiscardTarget(undefined)
            inlineDropped = true
          } else if (edit.value === anchor.rawText) {
            setInlineEdit(undefined)
          } else {
            setInlineEdit({ ...edit, lineIndex: anchor.lineIndex, original: anchor.rawText, rawTarget: anchor.rawTarget })
            preservedDirty = true
          }
        }
      }
      if (inlineDropped) {
        toastWarn(t(
          '该条记忆已被外部改写或删除，已载入最新内容；请重新打开行内编辑。',
          'That memory line was changed or removed externally; loaded the latest file. Reopen inline edit to try again.',
        ), { holdMs: 4500 })
      } else if (preservedDirty) {
        toastWarn(t(
          '已更新文件基线版本并保留你的未保存草稿；如需查看最新原文请取消编辑。',
          'Updated the file baseline while keeping your unsaved draft; cancel editing to view the latest disk text.',
        ), { holdMs: 4500 })
      }
    }

    const onErr = (e: unknown, holdMs?: number): void => { toastWarn(fmtErr(e, lang), holdMs ? { holdMs } : undefined) }
    const run = (
      work: Promise<unknown> | (() => Promise<unknown>),
      okMsg: string,
      undo?: () => void,
      afterLoad?: (fresh: FileLoadMap | undefined) => void,
      conflictKey?: string,
    ): void => {
      lock(() =>
        (typeof work === 'function' ? work() : work).then(async () => {
          const fresh = await loadAll()
          afterLoad?.(fresh)
          toastOk(okMsg, undo ? { actions: [{ prefix: ' · ', label: t('撤销', 'Undo'), onClick: undo }] } : undefined)
        }, (e: unknown) => {
          if (e instanceof CabinetApiError && e.status === 409) {
            toastWarn(t('文件已被外部修改；请先载入最新内容再保存。', 'The file changed externally; load the latest version before saving.'), {
              actions: [{ label: t('载入最新', 'Load latest'), onClick: () => { void loadLatestForConflict(conflictKey) } }],
            })
            return
          }
          onErr(e, 4500)
        }))
    }

    const syncMemoryItemResult = (res: MemoryItemMutationResult, fallbackKey?: string): void => {
      const targetKey = res.key ?? fallbackKey
      if (targetKey == null || res.content == null) return
      const nextContent = res.content
      const nextSha = res.sha256
      setFileState(prev => ({
        files: { ...prev.files, [targetKey]: nextContent },
        ready: { ...prev.ready, [targetKey]: true },
        shas: {
          ...prev.shas,
          ...(nextSha != null && nextSha !== '' ? { [targetKey]: nextSha } : {}),
        },
      }))
    }

    const execUndoApply = async (opId: string): Promise<void> => {
      try {
        const res = await store.memoryItem({ action: 'undo', opId })
        syncMemoryItemResult(res)
        await loadAll()
        toastOk(t('已撤销该项变更', 'Undone'))
      } catch (e: unknown) {
        if (e instanceof CabinetApiError && e.status === 409 && e.errorCode === 'needs_attention') {
          clearCabinetToast()
          toastWarn(
            t('该条后续又被修改过，请前往「后台整理记录与恢复」处理冲突。', 'This line changed afterward; resolve it in Organize & Recovery.'),
            {
              actions: [{ label: t('前往处理', 'Review & recover'), onClick: () => { setSubView('dream') } }],
            },
          )
          void store.refresh(true)
          return
        }
        onErr(e, 4500)
      }
    }

    const undoApply = (opId: string): void => {
      lock(() => execUndoApply(opId))
    }

    const runMemoryMutation = (
      work: () => Promise<MemoryItemMutationResult>,
      fallbackKey: string,
      okMsg: string,
      onDone?: (res: MemoryItemMutationResult) => void,
      onHeadingConflict?: (existingClaim: string) => void,
    ): void => {
      lock(() =>
        work().then(async (res) => {
          syncMemoryItemResult(res, fallbackKey)
          onDone?.(res)
          await loadAll()
          const opId = res.record?.opId
          toastOk(
            okMsg,
            opId != null
              ? { actions: [{ prefix: ' · ', label: t('撤销', 'Undo'), onClick: () => { undoApply(opId) } }] }
              : undefined,
          )
        }, (e: unknown) => {
          if (e instanceof CabinetApiError && e.status === 409) {
            if (e.errorCode === 'same_heading_conflict' && onHeadingConflict != null) {
              const existing = readApiErrorDetails(e.details).existingClaim
              onHeadingConflict(typeof existing === 'string' ? existing : '')
              return
            }
            toastWarn(t('文件已被外部修改；请先载入最新内容再保存。', 'The file changed externally; load the latest version before saving.'), {
              actions: [{ label: t('载入最新', 'Load latest'), onClick: () => { void loadLatestForConflict(fallbackKey) } }],
            })
            return
          }
          onErr(e, 4500)
        }))
    }

    const clearDraftSha = (key: string): void => {
      setDraftShas((prev) => {
        if (!(key in prev)) return prev
        const { [key]: _drop, ...rest } = prev
        return rest
      })
    }
    const recordDraftSha = (key: string, shaOverride?: string): void => {
      const sha = shaOverride ?? shas?.[key]
      setDraftShas((prev) => {
        if (typeof sha === 'string' && sha.trim() !== '') return { ...prev, [key]: sha.trim() }
        if (!(key in prev)) return prev
        const { [key]: _drop, ...rest } = prev
        return rest
      })
    }
    const readExpectedSha = (key: string): string | undefined => {
      const d = draftShas[key]
      if (typeof d === 'string' && d.trim() !== '') return d.trim()
      const s = shas?.[key]
      return typeof s === 'string' && s.trim() !== '' ? s.trim() : undefined
    }

    const saveWithUndo = (
      key: string,
      nextContent: string,
      okMsg: string,
      onDone?: (fresh: FileLoadMap | undefined) => void,
      expectedShaOverride?: string,
    ): void => {
      if (!isReady(key)) { notReadyErr(); return }
      const prev = files[key] ?? ''
      const override = typeof expectedShaOverride === 'string' && expectedShaOverride.trim() !== ''
        ? expectedShaOverride.trim()
        : undefined
      const expectedSha = override ?? readExpectedSha(key)
      run(
        () => store.saveFile(key, nextContent, expectedSha),
        okMsg,
        () => {
          void store.readFile(key).then((cur) => {
            if (cur.content !== nextContent) {
              toastWarn(t('文件已有新改动，无法自动一键撤销。', 'File changed since edit; cannot auto-undo.'))
              return undefined
            }
            return store.saveFile(key, prev, cur.sha256).then(() => loadAll()).then(() => { toastOk(t('已撤销修改', 'Reverted')) })
          }).catch((e: unknown) => { onErr(e) })
        },
        (fresh) => {
          clearDraftSha(key)
          onDone?.(fresh)
        },
        key,
      )
    }

    const submitQuickRemember = (replaces?: string): void => {
      const text = (replaces != null && sameHeadingConflict != null ? sameHeadingConflict.bullet : quickText).trim()
      const target = replaces != null && sameHeadingConflict != null ? sameHeadingConflict.targetFile : quickTarget
      if (text === '' || busy) return
      const expectedSha256 = replaces != null && sameHeadingConflict != null ? sameHeadingConflict.expectedSha256 : shas?.[target]
      runMemoryMutation(
        () => store.memoryItem({
          action: 'add',
          targetFile: target,
          bullet: text,
          ...(replaces != null ? { replaces } : {}),
          ...(expectedSha256 != null ? { expectedSha256 } : {}),
        }),
        target,
        target === 'USER.md' ? t('已存入「关于你」', 'Saved to About You') : t('已存入「一起记得的事」', 'Saved to Shared Context'),
        () => {
          setSameHeadingConflict(undefined)
          setQuickText('')
        },
        (existingClaim) => {
          setSameHeadingConflict({
            targetFile: target,
            bullet: text,
            existingClaim,
            ...(expectedSha256 != null ? { expectedSha256 } : {}),
          })
        },
      )
    }

    const sourceDirty = editingKey != null && draftText !== (files[editingKey] ?? '')
    const applySwitchEdit = (target: string | undefined, fresh?: FileLoadMap): void => {
      setDiscardTarget(undefined)
      setInlineEdit(undefined)
      if (editingKey != null && editingKey !== target) clearDraftSha(editingKey)
      setEditingKey(target)
      const nextText = target != null ? ((fresh?.ready[target] ? fresh.files[target] : files[target]) ?? '') : ''
      setDraftText(nextText)
      if (target != null) recordDraftSha(target, fresh?.ready[target] ? fresh.shas?.[target] : undefined)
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
    const beginInlineEdit = (key: string, lineIndex: number, value: string, rawTarget: string): void => {
      if (inlineEdit != null && (inlineEdit.key !== key || inlineEdit.lineIndex !== lineIndex) && inlineDirty) {
        setInlineDiscardTarget({ key, lineIndex, value, rawTarget })
        return
      }
      setInlineDiscardTarget(undefined)
      setInlineEdit({ key, lineIndex, value, original: value, rawTarget })
      recordDraftSha(key)
    }
    const discardInlineEdit = (): void => {
      const target = inlineDiscardTarget
      setInlineDiscardTarget(undefined)
      if (target != null) {
        setInlineEdit({ ...target, original: target.value })
        recordDraftSha(target.key)
      }
    }
    const saveInlineLine = (): void => {
      const edit = inlineEdit
      if (edit == null) return
      if (edit.value.replace(/\r?\n/gu, ' ').trim() === '') {
        toastWarn(t('内容不能为空；如需删除请点「忘掉」或用「编辑原文」。', 'Cannot be empty; use Forget or Edit source to delete.'))
        return
      }
      const expectedSha256 = readExpectedSha(edit.key)
      runMemoryMutation(
        () => store.memoryItem({
          action: 'edit',
          targetFile: edit.key,
          targetLine: edit.rawTarget,
          bullet: edit.value,
          ...(expectedSha256 != null ? { expectedSha256 } : {}),
        }),
        edit.key,
        t('已更新该条记忆', 'Memory updated'),
        () => {
          clearDraftSha(edit.key)
          setInlineEdit(undefined)
          setInlineDiscardTarget(undefined)
        },
      )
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
      run(() => store.resolveConflict(c.id, 'accept_proposed', true), t('已采纳新约定', 'Accepted new rule'))
    }

    const resolveGrowthProposal = (
      p: GrowthProposalRecord,
      decision: 'confirm' | 'dismiss' | 'revert',
      bodyDraft?: string,
      confirmFlags?: { readonly confirmUntrusted?: boolean; readonly confirmConfidential?: boolean },
    ): void => {
      const edits = p.kind === 'skill' && decision === 'confirm' && bodyDraft != null && bodyDraft !== (p.skillBody ?? '')
        ? { body: bodyDraft }
        : undefined
      run(
        () => store.growthOp({
          action: 'resolve',
          id: p.id,
          decision,
          ...(edits ? { edits } : {}),
          ...(confirmFlags?.confirmUntrusted ? { confirmUntrusted: true } : {}),
          ...(confirmFlags?.confirmConfidential ? { confirmConfidential: true } : {}),
        }),
        decision === 'confirm'
          ? t('已批准并生效', 'Approved and applied')
          : decision === 'revert' ? t('已撤回', 'Reverted') : t('已忽略提案', 'Dismissed proposal'),
      )
    }
    const onApproveGrowth = (p: GrowthProposalRecord): void => {
      const draft = p.kind === 'skill' ? (growthDrafts[p.id] ?? p.skillBody ?? '') : undefined
      if (p.kind === 'prune' && pruneArm !== p.id) {
        setPruneArm(p.id)
        toastWarn(
          t(`「${p.title}」将被退役并删除技能文件；再次点击确认。`, `"${p.title}" will be retired and deleted; click again to confirm.`),
          { holdMs: 4200 },
        )
        return
      }
      setPruneArm(undefined)
      if (p.untrustedContext || p.confidentialContext === true) {
        setRiskModal({ kind: 'growth', item: p, ...(draft != null ? { bodyDraft: draft } : {}) })
        setRiskAck(false)
        return
      }
      resolveGrowthProposal(p, 'confirm', draft)
    }

    const runKbSearch = (): void => {
      const term = kbQuery.trim()
      if (!term || busy || kbLoading) return
      const seatIds = Object.entries(state.knowledgeBySeat ?? {}).filter(([, cols]) => cols.length > 0).map(([sid]) => sid)
      void kbReq.run(
        ({ signal }) => Promise.all(
          seatIds.length > 0
            ? seatIds.map(sid => store.searchKnowledge(term, sid, signal))
            : [store.searchKnowledge(term, undefined, signal)],
        ),
        {
          onSuccess: (rows) => {
            const seen = new Set<string>()
            const hits = rows.flatMap(r => r.hits).filter((h) => {
              // BUG-1079: hits from different collections may share a path/line; keep both.
              const key = `${h.collectionId}:${h.relativePath}:${h.lineStart}`
              if (seen.has(key)) return false
              seen.add(key)
              return true
            })
            const indexedFiles = rows.reduce((n, r) => n + r.indexedFiles, 0)
            setKbHits(hits)
            setKbMeta(t(
              `「${term}」命中 ${hits.length} 条（索引 ${indexedFiles} 份）`,
              `"${term}": ${pluralEn(hits.length, 'hit', 'hits')} / ${pluralEn(indexedFiles, 'file', 'files')}`,
            ))
          },
          onError: (e: unknown) => { onErr(e) },
        },
      )
    }

    const skillDirty = editSkill != null
      && (editSkill.body !== editSkill.originalBody || editSkill.seats.join(',') !== editSkill.originalSeats.join(','))
    const applySkillTarget = (target: { kind: 'close' } | { kind: 'lens'; lens: HubLens } | { kind: 'skill'; next: EditSkillState }): void => {
      setSkillDiscard(undefined)
      if (target.kind === 'close') setEditSkill(undefined)
      else if (target.kind === 'lens') { setEditSkill(undefined); setLens(target.lens) }
      else setEditSkill(target.next)
    }
    const switchLens = (next: HubLens): void => {
      if (next === lens) return
      if (skillDirty) { setSkillDiscard({ kind: 'lens', lens: next }); return }
      setSkillDiscard(undefined)
      setSameHeadingConflict(undefined)
      setLens(next)
      requestAnimationFrame(() => {
        const panel = document.querySelector('[data-testid="dsha-memory-hub-panel"]')
        const scroller = panel?.firstElementChild
        if (scroller instanceof HTMLElement) scroller.scrollTop = 0
      })
    }
    const openSkillEditor = (sk: HubSkillItem): void => {
      const next: EditSkillState = {
        slug: sk.slug, title: sk.title, description: sk.description, body: sk.body, originalBody: sk.body,
        scope: sk.scope === 'seat' && sk.ownerSeatId ? sk.ownerSeatId : 'shared',
        seats: sk.seats ?? [], originalSeats: sk.seats ?? [],
      }
      if (skillDirty && editSkill.slug !== sk.slug) { setSkillDiscard({ kind: 'skill', next }); return }
      setSkillDiscard(undefined)
      setEditSkill(next)
    }
    const saveSkillEdit = (): void => {
      if (!editSkill || busy) return
      if (editSkill.body.trim() === '') {
        toastWarn(t('打法正文不能为空，请填写具体执行步骤。', 'Playbook body cannot be empty.'))
        return
      }
      const { slug, title, description, body, scope, seats } = editSkill
      run(() => store.growthOp({
        action: 'save-skill', slug, title, description, body, targetScope: scope, seats,
      }).then((r) => {
        setSkills([...r.skills])
        setSkillDiscard(undefined)
        setEditSkill(undefined)
      }), t('打法已更新', 'Playbook updated'))
    }

    const primary = findPrimarySeat(state)
    const pendingConflicts = pendingOf(state.conflicts)
    const pendingProposals = pendingOf(state.memoryProposals).filter(isDecisionProposal)
    const pendingGrowth = pendingOf(state.growthProposals).filter(isDecisionProposal)
    const appliedGrowth = (state.growthProposals ?? []).filter(p => p.status === 'applied')
    const q = query.trim().toLowerCase()
    const matchText = (s: string): boolean => q === '' || s.toLowerCase().includes(q)
    const filteredConflicts = pendingConflicts.filter(c => matchText(`${c.targetFile} ${c.existingClaim} ${c.proposedClaim}`))
    const filteredProposals = pendingProposals.filter(p => matchText(p.bullet))
    const filteredGrowth = pendingGrowth.filter(p => matchText(`${p.title} ${p.summary}`))
    const filteredGrowthReceipts = appliedGrowth.filter(p => matchText(`${p.title} ${p.summary}`))
    const kbCollections = [...new Map(Object.values(state.knowledgeBySeat ?? {}).flat().map(c => [c.id, c])).values()]

    const lenses: ReadonlyArray<readonly [HubLens, string]> = [
      ['remembered', t('它记得的', 'Remembered')],
      ['playbooks', t('学会的打法与资料', 'Playbooks & Knowledge')],
    ]
    const lensIds = lenses.map(([id]) => id)
    const onLensKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: HubLens): void => {
      const idx = lensIds.indexOf(id)
      let next: HubLens | undefined
      if (event.key === 'ArrowRight') next = lensIds[(idx + 1) % lensIds.length]
      else if (event.key === 'ArrowLeft') next = lensIds[(idx - 1 + lensIds.length) % lensIds.length]
      else if (event.key === 'Home') next = lensIds[0]
      else if (event.key === 'End') next = lensIds[lensIds.length - 1]
      if (next === undefined) return
      event.preventDefault()
      switchLens(next)
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="dsha-memhub-tab-${next}"]`)
        if (el instanceof HTMLElement) el.focus()
      })
    }

    const acceptProposal = (proposal: MemoryProposalRecord): void => {
      if (proposal.untrustedContext || proposal.confidentialContext === true) { setRiskModal({ kind: 'proposal', item: proposal }); setRiskAck(false); return }
      run(() => store.resolveMemoryProposal(proposal.id, 'confirm').then((r) => {
        if (r.conflictQueued) {
          throw new Error(t('已冻结为记忆冲突，尚未写入；请前往裁决。', 'Frozen as a memory conflict; nothing was written.'))
        }
      }), t('已确认记住', 'Saved to memory'))
    }

    const forgetEntry = (key: string, entry: ParsedMemoryEntry, matched?: MemoryProposalRecord): void => {
      if (matched?.status === 'applied') {
        if (isAppliedEditProposal(matched)) {
          run(store.resolveMemoryProposal(matched.id, 'forget'), t('已忘掉这条记忆', 'Forgotten'), undefined, undefined, key)
        } else {
          run(store.resolveMemoryProposal(matched.id, 'revert'), t('已忘掉这条记忆', 'Forgotten'), undefined, undefined, key)
        }
        return
      }
      if (!isMemoryEntryInlineEditable(entry, parseMemoryEntries(files[key]))) {
        toastWarn(t(
          '嵌套、重复或与代码块同名的条目请用「编辑原文」修改或删除。',
          'Edit or delete nested, duplicate, or fenced-collision items in Edit source.',
        ), { holdMs: 4500 })
        return
      }
      const expectedSha256 = shas?.[key]
      runMemoryMutation(
        () => store.memoryItem({
          action: 'delete',
          targetFile: key,
          targetLine: `- ${entry.rawText}`,
          ...(expectedSha256 != null ? { expectedSha256 } : {}),
        }),
        key,
        t('已忘掉这条记忆', 'Forgotten'),
      )
    }

    const openRawEditor = (key: 'USER.md' | 'shared/MEMORY.md' = 'USER.md'): void => {
      if (!isReady(key)) { notReadyErr(); return }
      if (inlineDirty) {
        toastWarn(t('当前有未保存的行内修改，请先保存或取消后再打开原始文件。', 'Save or cancel your inline edit before opening raw files.'))
        return
      }
      if (sourceDirty && editingKey !== key) {
        if (editingKey === 'USER.md' || editingKey === 'shared/MEMORY.md') setRawKey(editingKey)
        setSubView('raw')
        setDiscardTarget(key)
        return
      }
      setRawKey(key)
      setSubView('raw')
      if (editingKey !== key) applySwitchEdit(key)
    }

    return pageShell(
      'dsha-memory-hub-panel',
      t('记忆', 'Memory'),
      row([
        <h1 key="h1">{t('记忆', 'Memory')}</h1>,
        pendingConflicts.length > 0
          ? <span key="c">{nTag('warning', t(`${pendingConflicts.length} 条冲突待裁决`, pluralEn(pendingConflicts.length, 'conflict', 'conflicts')))}</span>
          : null,
      ]),
      row([
        primary?.currentSessionId
          ? smBtn(
            'outline',
            t(`回到${primary.displayName}`, `Back to ${primary.displayName}`),
            () => { openSessionAndClose(ctx, primary.currentSessionId) },
            mId('back-primary', { key: 'bp' }),
          )
          : null,
        smBtn('ghost', NIcon('Refresh', 14), () => {
          void Promise.all([store.refresh(), loadAll()]).catch((e: unknown) => { onErr(e) })
          if (lens === 'playbooks') loadSkills()
          if (memSeatId !== '') setSeatMemTick(n => n + 1)
        }, { key: 'ref', 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') }),
      ]),
      [
        state.error != null ? (
          <div key="serr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-state-error">
            <span>{t('记忆数据加载失败，当前显示的是上次成功加载的内容。', 'Memory could not refresh; showing last successful load.')}</span>
            {smBtn('ghost', t('重试加载', 'Retry'), () => { void Promise.all([store.refresh(), loadAll()]).catch((e: unknown) => { onErr(e) }) })}
          </div>
        ) : null,
        failedKeys.length > 0 ? (
          <div
            key="lerr"
            className={cls(sharedStyles.cabNotice, sharedStyles.err)}
            role="alert"
            aria-live="assertive"
            data-dsha-err="1"
            data-testid="dsha-memhub-load-error"
          >
            <span>
              {t(
                `部分记忆内容读取失败，写入已锁定以防误清空：${failedKeys.map(k => formatMemoryTargetLabel(k, lang)).join('、')}`,
                `Some memory files could not be read; writes are locked to protect existing data: ${failedKeys.map(k => formatMemoryTargetLabel(k, lang)).join(', ')}`,
              )}
            </span>
            {smBtn('ghost', t('重试加载', 'Retry'), () => void loadAll())}
          </div>
        ) : null,

        ...(subView === 'dream' ? [
          <DreamRecoveryTab
            key="dream-view"
            store={store}
            state={state}
            lang={lang}
            t={t}
            parentBusy={busy}
            onBack={() => { setLens('remembered'); setSubView('main') }}
            onJumpToConflicts={() => { setLens('remembered'); setSubView('main') }}
            onUndoApply={execUndoApply}
          />,
        ] : subView === 'raw' ? [
          <div key="raw-view" data-testid="dsha-memhub-raw-view">
            {sec(
              'dsha-memhub-raw-sec',
              secHead(
                'Edit',
                t('原始文件', 'Raw Files'),
                row([
                  <span key="adv">{nTag('quiet', t('高级', 'Advanced'))}</span>,
                  smBtn(rawKey === 'USER.md' ? 'primary' : 'ghost', 'USER.md', () => { openRawEditor('USER.md') }, { key: 'u' }),
                  smBtn(rawKey === 'shared/MEMORY.md' ? 'primary' : 'ghost', 'shared/MEMORY.md', () => { openRawEditor('shared/MEMORY.md') }, { key: 's' }),
                  smBtn('ghost', t('返回', 'Back'), () => {
                    if (sourceDirty) setDiscardTarget('__close__')
                    else { setSubView('main'); applySwitchEdit(undefined) }
                  }, mId('raw-back', { key: 'b' })),
                ], { className: styles.wrapG4 }),
              ),
              card([
                <textarea
                  key="rta"
                  data-testid="dsha-memhub-raw-ta"
                  className={cls(sharedStyles.cabTa, styles.editorTa)}
                  aria-label={rawKey}
                  value={editingKey === rawKey ? draftText : (files[rawKey] ?? '')}
                  onChange={onVal((v) => {
                    if (editingKey !== rawKey) setEditingKey(rawKey)
                    setDiscardTarget(undefined)
                    setDraftText(v)
                  })}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                      e.preventDefault()
                      const isDirty = editingKey === rawKey && draftText !== (files[rawKey] ?? '')
                      if (!busy && isReady(rawKey) && isDirty) {
                        saveWithUndo(rawKey, draftText, t('已保存原始文件', 'Raw file saved'), (fresh) => {
                          applySwitchEdit(rawKey, fresh)
                        })
                      }
                    }
                  }}
                />,
                <div key="rsb">
                  {saveBarUi(t, busy, {
                    discarding: discardTarget != null,
                    dirty: editingKey === rawKey && draftText !== (files[rawKey] ?? ''),
                    dirtyMsg: t('有未保存的修改', 'Unsaved changes'),
                    cleanMsg: rawKey,
                    onKeep: () => { setDiscardTarget(undefined) },
                    onCancel: () => {
                      if (sourceDirty) setDiscardTarget('__close__')
                      else { applySwitchEdit(undefined); setSubView('main') }
                    },
                    onDiscard: () => {
                      if (discardTarget != null && discardTarget !== '__close__') {
                        if (discardTarget === 'USER.md' || discardTarget === 'shared/MEMORY.md') setRawKey(discardTarget)
                        applySwitchEdit(discardTarget)
                      } else {
                        applySwitchEdit(undefined)
                        setSubView('main')
                      }
                    },
                    onSave: () => {
                      const content = editingKey === rawKey ? draftText : (files[rawKey] ?? '')
                      saveWithUndo(rawKey, content, t('已保存原始文件', 'Raw file saved'), (fresh) => {
                        applySwitchEdit(rawKey, fresh)
                      })
                    },
                    saveLabel: t('保存修改', 'Save'),
                    saveDisabled: busy || !isReady(rawKey),
                    discardId: 'dsha-memhub-raw-discard',
                    saveId: 'dsha-memhub-raw-save',
                  })}
                </div>,
              ]),
            )}
          </div>,
        ] : [
          <div key="qbar" className={styles.quickBar} data-dsha-quick-bar="1" data-testid="dsha-memhub-quick-remember">
            {NIcon('Think', 15)}
            <NInput
              value={quickText}
              onChange={(v) => { setSameHeadingConflict(undefined); setQuickText(v) }}
              disabled={busy}
              aria-label={t('快速记住一条偏好或背景', 'Quickly remember a preference or note')}
              data-testid="dsha-memhub-quick-input"
              placeholder={t('+ 记一条偏好或约定，回车即记…', '+ Note a preference or standing rule, press Enter…')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  submitQuickRemember()
                }
              }}
            />
            {smBtn(
              'ghost',
              quickTarget === 'USER.md' ? t('记入：关于你', 'To: About You') : t('记入：一起记得的事', 'To: Shared'),
              () => { setQuickTarget(prev => (prev === 'USER.md' ? 'shared/MEMORY.md' : 'USER.md')) },
              { disabled: busy, title: t('切换写入位置', 'Switch target memory') },
            )}
            {smBtn('primary', t('记一条', 'Remember'), () => { submitQuickRemember() }, mId('quick-submit', {
              disabled: busy || quickText.trim() === '' || !isReady(quickTarget),
            }))}
          </div>,

          sameHeadingConflict != null ? (
            <div
              key="shc"
              className={cls(sharedStyles.cabNotice, sharedStyles.warn)}
              role="status"
              data-testid="dsha-memhub-same-heading-conflict"
            >
              <span>
                {t(
                  `已有同主题条目（${sameHeadingConflict.existingClaim}），是否替换？`,
                  `An entry with the same heading exists (${sameHeadingConflict.existingClaim}). Replace it?`,
                )}
              </span>
              {row([
                smBtn('primary', t('覆盖旧条目', 'Replace existing'), () => {
                  submitQuickRemember(sameHeadingConflict.existingClaim)
                }, mId('same-heading-replace', { key: 'rep', disabled: busy })),
                smBtn('ghost', t('取消', 'Cancel'), () => { setSameHeadingConflict(undefined) }, mId('same-heading-cancel', { key: 'can' })),
              ])}
            </div>
          ) : null,

          <div key="frow" className={styles.filterRow}>
            <div className={styles.filterTabs} role="tablist" aria-label={t('记忆双透镜', 'Memory lenses')}>
              {lenses.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  data-testid={`dsha-memhub-tab-${id}`}
                  data-dsha-filter-tab="1"
                  id={`dsha-memhub-tab-${id}`}
                  aria-selected={lens === id}
                  aria-controls="dsha-memhub-tabpanel"
                  className={cls(styles.filterTab, lens === id && styles.on)}
                  onClick={() => { switchLens(id) }}
                  onKeyDown={(e) => { onLensKeyDown(e, id) }}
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
                data-testid="dsha-memhub-search"
                icon={NIcon('Search', 14)}
                aria-label={t('筛选记忆、打法与资料', 'Filter memory, playbooks, and knowledge')}
                placeholder={t('筛选记忆、打法或来源…', 'Filter memory, playbooks, or sources…')}
              />
              {query !== '' ? smBtn('ghost', NIcon('Close', 12), () => { setQuery('') }, { 'aria-label': t('清除筛选', 'Clear filter') }) : null}
            </div>
          </div>,

          projectMemoryProposalsState(state).status === 'error' ? (
            <div key="perr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-proposals-error">
              <span>{t('待确认记忆队列读取失败；提案可能未显示。', 'The pending-memory queue could not be read; proposals may be missing.')}</span>
              {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() })}
            </div>
          ) : null,
          projectGrowthProposalsState(state).status === 'error' ? (
            <div key="gerr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-growth-proposals-error">
              <span>{t('能力建议队列读取失败；建议可能未显示。', 'The growth-proposal queue could not be read; proposals may be missing.')}</span>
              {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() })}
            </div>
          ) : null,
          projectConflictsState(state).status === 'error' ? (
            <div key="cerr" className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-memhub-conflicts-error">
              <span>{t('记忆冲突队列读取失败；待裁决项可能未显示。', 'The memory conflict queue could not be read; pending decisions may be missing.')}</span>
              {smBtn('ghost', t('重试加载', 'Retry'), () => { void store.refresh() })}
            </div>
          ) : null,

          <div key="lens-panel" id="dsha-memhub-tabpanel" role="tabpanel" aria-labelledby={`dsha-memhub-tab-${lens}`}>
            {lens === 'remembered' ? (
              <MemoryRememberedView
                key="remembered-lens"
                ctx={ctx}
                state={state}
                lang={lang}
                t={t}
                busy={busy}
                q={q}
                matchText={matchText}
                files={files}
                fileReady={fileReady}
                editingKey={editingKey}
                draftText={draftText}
                sourceDirty={sourceDirty}
                discardPending={discardTarget != null}
                inlineEdit={inlineEdit}
                inlineDirty={inlineDirty}
                inlineDiscardPending={inlineDiscardTarget != null}
                expandedProv={expandedProv}
                armedConflictId={armedConflictId}
                filteredConflicts={filteredConflicts}
                filteredProposals={filteredProposals}
                filteredGrowth={filteredGrowth}
                filteredGrowthReceipts={filteredGrowthReceipts}
                growthDrafts={growthDrafts}
                pruneArm={pruneArm}
                revertArm={revertArm}
                memSeatId={memSeatId}
                seatMem={seatMem}
                onLoadAll={() => { void loadAll() }}
                onOpenDream={() => { setSubView('dream') }}
                onStartEdit={startEdit}
                onChangeDraft={(v) => { setDiscardTarget(undefined); setDraftText(v) }}
                onKeepDraft={() => { setDiscardTarget(undefined) }}
                onCancelEdit={cancelSourceEdit}
                onDiscardEdit={() => { applySwitchEdit(discardTarget === '__close__' ? undefined : discardTarget) }}
                onSaveEdit={saveEdit}
                onBeginInlineEdit={beginInlineEdit}
                onChangeInlineEdit={(v) => { if (inlineEdit != null) setInlineEdit({ ...inlineEdit, value: v }) }}
                onKeepInlineEdit={() => { setInlineDiscardTarget(undefined) }}
                onCancelInlineEdit={() => { setInlineEdit(undefined); setInlineDiscardTarget(undefined) }}
                onDiscardInlineEdit={discardInlineEdit}
                onSaveInlineEdit={saveInlineLine}
                onAcceptInlineProposal={acceptProposal}
                onForgetEntry={forgetEntry}
                onToggleWhy={(pk) => {
                  setExpandedProv(prev => (prev.includes(pk) ? prev.filter(x => x !== pk) : [...prev, pk]))
                }}
                onUndoApply={undoApply}
                onAcceptConflict={onAcceptConflict}
                onKeepConflict={(c) => {
                  setArmedConflictId(undefined)
                  run(() => store.resolveConflict(c.id, 'keep_existing'), t('已保留原约定', 'Kept current rule'))
                }}
                onConfirmProposal={(id) => {
                  const prop = pendingProposals.find(p => p.id === id)
                  if (prop != null) acceptProposal(prop)
                }}
                onDismissProposal={(id) => { run(() => store.resolveMemoryProposal(id, 'dismiss'), t('已忽略', 'Ignored')) }}
                onChangeGrowthDraft={(id, body) => { setGrowthDrafts(prev => ({ ...prev, [id]: body })) }}
                onApproveGrowth={onApproveGrowth}
                onDismissGrowth={(gp) => { resolveGrowthProposal(gp, 'dismiss') }}
                onRevertGrowth={(gp) => {
                  if (revertArm !== gp.id) {
                    setRevertArm(gp.id)
                    toastWarn(
                      t('撤回会撤销刚刚生效的改动；再次点击确认。', 'Undoing reverses the change just applied; click again to confirm.'),
                      { holdMs: 4200 },
                    )
                    return
                  }
                  setRevertArm(undefined)
                  resolveGrowthProposal(gp, 'revert')
                }}
                onSelectSeat={setMemSeatId}
                onRetrySeatMem={() => { setSeatMemTick(n => n + 1) }}
              />
            ) : (
              <MemoryPlaybooksView
                key="playbooks-lens"
                lang={lang}
                t={t}
                busy={busy}
                queryEmpty={q === ''}
                matchText={matchText}
                seats={state.manifest.seats}
                skills={skills}
                skillsState={skillsState}
                editSkill={editSkill}
                skillDirty={skillDirty}
                skillDiscardPending={skillDiscard != null}
                exportMd={exportMd}
                kbCollections={kbCollections}
                kbQuery={kbQuery}
                kbHits={kbHits}
                kbMeta={kbMeta}
                kbLoading={kbLoading}
                onReloadSkills={loadSkills}
                onExportSkills={() => {
                  void exportReq.run(
                    ({ signal }) => store.growthOp({ action: 'export-skills' }, { signal }),
                    {
                      onSuccess: (r) => {
                        if (r.markdown.trim() === '') {
                          toastWarn(t('没有可导出的打法内容。', 'No playbook content to export.'))
                          return
                        }
                        setExportMd(r.markdown)
                        toastWarn(t(
                          '导出已生成（仅部分脱敏，分享前请复核）',
                          'Export ready (partial redaction; review first)',
                        ))
                      },
                      onError: (e: unknown) => { onErr(e) },
                    },
                  )
                }}
                onCloseExport={() => { setExportMd(undefined) }}
                onOpenSkill={openSkillEditor}
                onChangeSkill={(next) => { setSkillDiscard(undefined); setEditSkill(next) }}
                onCancelSkill={() => { if (skillDirty) setSkillDiscard({ kind: 'close' }); else { setSkillDiscard(undefined); setEditSkill(undefined) } }}
                onKeepSkill={() => { setSkillDiscard(undefined) }}
                onDiscardSkill={() => { if (skillDiscard != null) applySkillTarget(skillDiscard) }}
                onSaveSkill={saveSkillEdit}
                onKbQueryChange={(v) => { kbReq.invalidate(); setKbQuery(v); setKbHits([]); setKbMeta(undefined) }}
                onRunKbSearch={runKbSearch}
              />
            )}
          </div>,

          <footer key="hub-footer" className={styles.hubFooter} data-testid="dsha-memhub-footer">
            <span>{t('平时不用管，幕僚在对话里会自然记住与回忆。', 'Managed naturally in chat; inspect or tidy up here anytime.')}</span>
            <span className={styles.hubFooterLinks}>
              {smBtn('ghost', t('后台整理记录与恢复', 'Organize & Recovery'), () => { setSubView('dream') }, mId('open-dream'))}
              <span>·</span>
              {smBtn('ghost', t('原始文件（高级）', 'Raw Files (Advanced)'), () => { openRawEditor('USER.md') }, mId('open-raw'))}
            </span>
          </footer>,
        ]),
      ],
      <MemoryHubRiskModal
        riskModal={riskModal}
        riskAck={riskAck}
        busy={busy}
        t={t}
        onAcknowledgedChange={setRiskAck}
        onCancel={() => { setRiskModal(undefined); setRiskAck(false) }}
        onConfirm={(target) => {
          setRiskModal(undefined)
          setRiskAck(false)
          if (target.kind === 'growth') {
            resolveGrowthProposal(target.item, 'confirm', target.bodyDraft, {
              ...(target.item.untrustedContext ? { confirmUntrusted: true } : {}),
              ...(target.item.confidentialContext === true ? { confirmConfidential: true } : {}),
            })
          } else if (target.kind === 'proposal') {
            run(() => store.resolveMemoryProposal(
              target.item.id,
              'confirm',
              target.item.untrustedContext,
              target.item.confidentialContext === true,
            ).then((r) => {
              if (r.conflictQueued) {
                throw new Error(t('已冻结为记忆冲突，尚未写入；请前往裁决。', 'Frozen as a memory conflict; nothing was written.'))
              }
            }), t('已确认记住', 'Saved to memory'))
          } else {
            run(store.resolveConflict(target.item.id, 'accept_proposed', true), t('已采纳新约定', 'Accepted new rule'))
          }
        }}
      />,
    )
  }
}

export function registerMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): void {
  registerNavPanel(ctx, CABINET_MEMORY_PANEL_ID, createMemoryHubPanel(ctx, store), 'cabinet-client: memory hub panel')
}
