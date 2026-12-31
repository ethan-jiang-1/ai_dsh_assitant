/**
 * `它记得的` (Remembered) lens view inside Memory Hub:
 * on-demand Needs Decision / Recovery Alert / Dialog Carry Budget Bar, plus clean
 * grouped memory lists (`关于你`, `一起记得的事`, `幕僚各自记得的`) with dirty-data filtering.
 */
import type { GrowthProposalView, MemoryConflict, MemoryProposalRecord } from '../../core/types.ts'
import type { ReactElement } from 'react'
import type { CabinetStateSnapshot } from '../contract/api'
import {
  matchMemoryProposal, openSessionAndClose, readableSessionRef,
  renderConflictDiffCard, renderInlineBold, renderProposalsCard, type FileLoadMap,
} from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { localizeMemoryScope, localizeReviewTrigger } from '../contract/i18n-labels'
import {
  NIcon, NInlineEditor, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, cls, keyed, nTag, onVal, saveBarUi, smBtn, tid,
} from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import {
  describeCarryBudget, emptyRow, formatApplySourceLabel, formatMemoryTargetLabel,
  memoryBadge, sec, secHead,
} from './memory-hub-helpers'
import {
  formatShortDate, groupMemoryEntries, isMemoryEntryInlineEditable, parseMemoryEntries, type ParsedMemoryEntry,
} from './memory-parse'
import styles from './panels.module.css'

export interface RememberedViewProps {
  readonly ctx: ClientContext
  readonly state: CabinetStateSnapshot
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly busy: boolean
  readonly q: string
  readonly matchText: (s: string) => boolean
  readonly files: FileLoadMap['files']
  readonly fileReady: FileLoadMap['ready']
  readonly editingKey: string | undefined
  readonly draftText: string
  readonly sourceDirty: boolean
  readonly discardPending: boolean
  readonly inlineEdit: { key: string; lineIndex: number; value: string; original: string; rawTarget: string } | undefined
  readonly inlineDirty: boolean
  readonly inlineDiscardPending: boolean
  readonly expandedProv: readonly string[]
  readonly armedConflictId: string | undefined
  readonly filteredConflicts: readonly MemoryConflict[]
  readonly filteredProposals: readonly MemoryProposalRecord[]
  readonly filteredGrowth: readonly GrowthProposalView[]
  readonly filteredGrowthReceipts: readonly GrowthProposalView[]
  readonly growthDrafts: Readonly<Record<string, string>>
  readonly pruneArm: string | undefined
  readonly revertArm: string | undefined
  readonly memSeatId: string
  readonly seatMem: { status: 'idle' | 'loading' | 'ready' | 'error'; text: string }
  readonly onLoadAll: () => void
  readonly onOpenDream: () => void
  readonly onStartEdit: (key: string) => void
  readonly onChangeDraft: (v: string) => void
  readonly onKeepDraft: () => void
  readonly onCancelEdit: () => void
  readonly onDiscardEdit: () => void
  readonly onSaveEdit: () => void
  readonly onBeginInlineEdit: (key: string, lineIndex: number, text: string, rawTarget: string) => void
  readonly onChangeInlineEdit: (value: string) => void
  readonly onKeepInlineEdit: () => void
  readonly onCancelInlineEdit: () => void
  readonly onDiscardInlineEdit: () => void
  readonly onSaveInlineEdit: () => void
  readonly onAcceptInlineProposal: (p: MemoryProposalRecord) => void
  readonly onForgetEntry: (key: string, entry: ParsedMemoryEntry, matched?: MemoryProposalRecord) => void
  readonly onToggleWhy: (provKey: string) => void
  readonly onUndoApply: (opId: string) => void
  readonly onAcceptConflict: (c: MemoryConflict) => void
  readonly onKeepConflict: (c: MemoryConflict) => void
  readonly onConfirmProposal: (id: string) => void
  readonly onDismissProposal: (id: string) => void
  readonly onChangeGrowthDraft: (id: string, body: string) => void
  readonly onApproveGrowth: (gp: GrowthProposalView) => void
  readonly onDismissGrowth: (gp: GrowthProposalView) => void
  readonly onRevertGrowth: (gp: GrowthProposalView) => void
  readonly onSelectSeat: (seatId: string) => void
  readonly onRetrySeatMem: () => void
}

const mId = <T extends Record<string, unknown> = Record<string, never>>(s: string, extra?: T) =>
  tid(`dsha-memhub-${s}`, extra)

export function MemoryRememberedView(props: RememberedViewProps): ReactElement {
  const {
    ctx, state, lang, t, busy, q, matchText, files, fileReady,
    editingKey, draftText, sourceDirty, discardPending,
    inlineEdit, inlineDirty, inlineDiscardPending, expandedProv,
    armedConflictId, filteredConflicts, filteredProposals,
    filteredGrowth, filteredGrowthReceipts, growthDrafts, pruneArm, revertArm,
    memSeatId, seatMem, onLoadAll, onOpenDream,
    onStartEdit, onChangeDraft, onKeepDraft, onCancelEdit, onDiscardEdit, onSaveEdit,
    onBeginInlineEdit, onChangeInlineEdit, onKeepInlineEdit, onCancelInlineEdit,
    onDiscardInlineEdit, onSaveInlineEdit, onAcceptInlineProposal, onForgetEntry, onToggleWhy, onUndoApply,
    onAcceptConflict, onKeepConflict, onConfirmProposal, onDismissProposal,
    onChangeGrowthDraft, onApproveGrowth, onDismissGrowth, onRevertGrowth,
    onSelectSeat, onRetrySeatMem,
  } = props

  const history = state.memoryProposalHistory ?? []
  const recentChanges = (state.recentMemoryApplies ?? [])
    .filter(a => a.status === 'committed')
    // BUG-779: the memory search filters every remembered section, recent changes included.
    .filter(a => matchText([
      a.summary ?? '', a.linePatch.insertedLines.join(' '), a.linePatch.removedLines.join(' '),
      formatMemoryTargetLabel(a.targetFile, lang),
    ].join(' ')))
    .slice(0, 10)
  const tSave = t('保存', 'Save')
  const tRetry = t('重试加载', 'Retry')
  const tDismiss = t('忽略', 'Dismiss')
  const budgetInfo = describeCarryBudget(state.memoryBudget, lang)
  const dreamAlert = state.dreamStatus?.indexCorrupt === true || (state.dreamStatus?.needsAttentionCount ?? 0) > 0
  const selectedSeat = state.manifest.seats.find(s => s.id === memSeatId)

  const parsedUser = parseMemoryEntries(files['USER.md'])
  const parsedShared = parseMemoryEntries(files['shared/MEMORY.md'])
  const showUserCard = editingKey === 'USER.md'
    || fileReady['USER.md'] === false
    || fileReady['USER.md'] === undefined
    || q !== ''
    || parsedUser.length > 0
    || parsedShared.length === 0
  const showSharedCard = editingKey === 'shared/MEMORY.md'
    || fileReady['shared/MEMORY.md'] === false
    || parsedShared.length > 0

  const renderEntryRow = (
    item: ParsedMemoryEntry,
    key: 'USER.md' | 'shared/MEMORY.md',
    allEntries: readonly ParsedMemoryEntry[],
    testId: string,
    title: string,
    cardReady: boolean,
    compactText: boolean,
  ): ReactElement => {
    const mTid = (sub: string, extra?: Record<string, unknown>) => tid(`${testId}-${sub}`, extra)
    const isInline = inlineEdit?.key === key && inlineEdit.lineIndex === item.lineIndex
    const inlineEditable = cardReady && isMemoryEntryInlineEditable(item, allEntries)
    const rawOnlyHint = item.indent.length > 0
      ? t('嵌套子项请用「编辑原文」修改或删除', 'Edit or delete nested items in Edit source')
      : item.fencedCollision === true
        ? t('代码块内含同名条目，请用「编辑原文」精确定位', 'Matches a bullet inside a code block; use Edit source')
        : t('存在重复条目，请用「编辑原文」精确定位', 'Duplicate entry; use Edit source to edit safely')
    const proposal = matchMemoryProposal(history, item.text, key) ?? matchMemoryProposal(history, item.rawText, key)
    const provKey = `${key}:${item.lineIndex}`
    const expanded = expandedProv.includes(provKey)
    const badge = memoryBadge(proposal, lang)
    const isManualEdited = proposal?.sourceKind === 'manual_edit' || proposal?.editedAt != null
    const editDate = formatShortDate(proposal?.editedAt ?? proposal?.createdAt)
    const quoteText = proposal?.sourceQuote?.trim() || item.inlineQuote?.trim()
    const synthText = proposal?.synthesis?.trim() || item.inlineSynthesis?.trim()
    const hasQuote = quoteText != null && quoteText !== ''
    const shownText = compactText ? item.displayBody : item.text
    const rawTarget = `- ${item.rawText}`
    const metaTags = [
      proposal?.scope != null ? t(`适用范围：${localizeMemoryScope(proposal.scope, lang)}`, `Scope: ${localizeMemoryScope(proposal.scope, 'en')}`) : undefined,
      proposal?.confidence != null
        ? t(`置信 ${String(Math.round(proposal.confidence * 100))}%`, `Confidence ${String(Math.round(proposal.confidence * 100))}%`)
        : undefined,
      proposal?.reviewTrigger != null ? t(`复审 ${localizeReviewTrigger(proposal.reviewTrigger, lang)}`, `Review ${proposal.reviewTrigger}`) : undefined,
    ].filter((x): x is string => x != null)
    const scopeDisclosure = t(
      '谁能用：所有幕僚（含可联网查证的外联幕僚；敏感数据请放机密库或内密席）',
      'Who uses this: All advisors (including web-connected external seats; keep sensitive data in confidential KB or sealed seats)',
    )

    return (
      <li key={String(item.lineIndex)} className={cls(sharedStyles.memItem, styles.col4)} style={{ alignItems: 'stretch' }}>
        {row([
          isInline ? (
            <div key="ed" className={styles.col4Flex}>
              <NInlineEditor
                value={inlineEdit.value}
                label={title}
                onChange={onChangeInlineEdit}
                onSave={onSaveInlineEdit}
                onCancel={onCancelInlineEdit}
              />
              {saveBarUi(t, busy, {
                discarding: inlineDiscardPending,
                dirty: inlineDirty,
                dirtyMsg: t('有未保存的修改 · 回车保存 · Esc 取消', 'Unsaved changes · Enter to save / Esc to cancel'),
                cleanMsg: t('行内编辑模式', 'Inline editor'),
                onKeep: onKeepInlineEdit,
                onCancel: onCancelInlineEdit,
                onDiscard: onDiscardInlineEdit,
                onSave: onSaveInlineEdit,
                saveLabel: tSave,
                saveDisabled: busy || !inlineDirty,
                cancelId: `${testId}-inline-cancel`,
                discardId: `${testId}-inline-discard`,
                saveId: `${testId}-inline-save`,
              })}
            </div>
          ) : (
            <span
              key="tx"
              role="button"
              tabIndex={0}
              aria-expanded={expanded}
              className={cls(styles.wrapTxt, styles.memRowBtn)}
              onClick={() => { onToggleWhy(provKey) }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onToggleWhy(provKey)
                }
              }}
            >
              {renderInlineBold(shownText)}
            </span>
          ),
        ], { style: { gap: '8px', alignItems: 'flex-start' } })}
        <div className={styles.memProv} data-dsha-mem-prov="1" data-testid={`${testId}-prov-${item.lineIndex}`}>
          {nTag(badge.tone, badge.label)}
          {cardReady && !inlineEditable
            ? nTag('quiet', t('请用编辑原文', 'Use Edit source'), `${testId}-raw-hint-${item.lineIndex}`)
            : null}
          <span className={sharedStyles.viewMuted}>
            {isManualEdited
              ? t(`你于 ${editDate || '最近'} 手动修改`, `Edited by you${editDate ? ` (${editDate})` : ''}`)
              : proposal != null
                ? t(`来源会话 ${readableSessionRef(state, proposal.sessionId)}`, `From ${readableSessionRef(state, proposal.sessionId)}`)
                : t('（手动编辑或内建模板）', '(manual edit or built-in)')}
          </span>
          <span className={sharedStyles.memAct} data-dsha-mem-act="1" style={{ marginLeft: 'auto' }}>
            {proposal?.status === 'pending'
              ? smBtn('primary', t('对', 'Accept'), () => { onAcceptInlineProposal(proposal) }, mTid(`accept-${item.lineIndex}`, {
                key: 'acc',
                disabled: busy,
                'aria-label': t(`确认记住：${item.text.slice(0, 24)}`, `Accept memory: ${item.text.slice(0, 24)}`),
              }))
              : null}
            {smBtn('ghost', t('改', 'Edit'), () => { onBeginInlineEdit(key, item.lineIndex, item.rawText, rawTarget) }, mTid(`edit-${item.lineIndex}`, {
              key: 'ed',
              disabled: busy || isInline || !inlineEditable,
              ...(cardReady && !inlineEditable ? { title: rawOnlyHint } : {}),
              'aria-label': t(`改：${item.text.slice(0, 24)}`, `Edit: ${item.text.slice(0, 24)}`),
            }))}
            {cardReady
              ? smBtn('ghost', t('忘掉', 'Forget'), () => { onForgetEntry(key, item, proposal) }, mTid(`forget-${item.lineIndex}`, {
                key: 'fg',
                disabled: busy || isInline || !inlineEditable,
                ...(!inlineEditable ? { title: rawOnlyHint } : {}),
                'aria-label': t(`忘掉：${item.text.slice(0, 24)}`, `Forget: ${item.text.slice(0, 24)}`),
              }))
              : null}
            {smBtn('ghost', t('为什么记这个', 'Why this?'), () => { onToggleWhy(provKey) }, mTid(`why-${item.lineIndex}`, {
              key: 'why',
              'aria-expanded': expanded,
              'aria-label': t(`为什么记这个：${item.text.slice(0, 24)}`, `Why this: ${item.text.slice(0, 24)}`),
            }))}
            {expanded && proposal != null && ctx.uiWorkspace != null
              ? smBtn('ghost', t('跳回源会话', 'Open source chat'), () => {
                openSessionAndClose(ctx, proposal.sessionId)
              }, mTid(`jump-${item.lineIndex}`, { key: 'jmp' }))
              : null}
          </span>
        </div>
        {expanded ? (
          <div className={cls(sharedStyles.viewMuted, styles.memDetailDrawer)} data-testid={`${testId}-prov-detail-${item.lineIndex}`}>
            <div>
              {isManualEdited
                ? t(
                  `你于 ${editDate || '最近'} 手动修改${hasQuote ? `（原曾源自：「${quoteText}」）` : '。'}`,
                  `Edited by you${editDate ? ` on ${editDate}` : ''}${hasQuote ? ` (originally from "${quoteText}")` : '.'}`,
                )
                : hasQuote
                  ? t(`原话：「${quoteText}」`, `Verbatim: "${quoteText}"`)
                  : proposal?.origin === 'user-explicit'
                    ? t('由你确认记入（未附逐字原话引文）。', 'Confirmed by you (no verbatim quote recorded).')
                    : proposal != null
                      ? t('没有逐字原话：这条是主理人的综合判断。', 'No verbatim quote: this line is assistant synthesis.')
                      : t('由你直接写入或随包默认保留。', 'Added directly by you or included at setup.')}
              {synthText != null && synthText !== '' ? t(` · 引申：${synthText}`, ` · Inferred: ${synthText}`) : null}
            </div>
            <div>{scopeDisclosure}</div>
            {metaTags.length > 0 ? row(metaTags.map(m => <span key={m}>{nTag('quiet', m)}</span>), { style: { marginTop: '4px', gap: '4px' } }) : null}
          </div>
        ) : null}
      </li>
    )
  }

  const renderMemoryCard = (
    testId: string,
    title: string,
    key: 'USER.md' | 'shared/MEMORY.md',
    allEntries: readonly ParsedMemoryEntry[],
    emptyHint: string,
  ): ReactElement => {
    const items = allEntries.filter(it => matchText(`${it.rawText} ${it.inlineQuote ?? ''} ${it.inlineSynthesis ?? ''}`))
    const blocks = groupMemoryEntries(items)
    const isEditing = editingKey === key
    const cardReady = fileReady[key] === true
    const cardLoading = fileReady[key] === undefined
    const cardFailed = fileReady[key] === false
    const uaPlatform = typeof navigator !== 'undefined'
      ? ((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.userAgent)
      : ''
    const shortcutMod = /Mac|iPhone|iPad/iu.test(uaPlatform) ? '⌘' : 'Ctrl'

    return sec(
      testId,
      <div className={sharedStyles.secHd}>
        <span className={sharedStyles.secTitle}>{title}{items.length > 0 ? nTag('quiet', String(items.length)) : null}</span>
        {!isEditing
          ? smBtn('ghost', t('编辑原文', 'Edit source'), () => { onStartEdit(key) }, tid(`${testId}-edit`, {
            disabled: !cardReady,
            icon: NIcon('Edit', 13),
          }))
          : null}
      </div>,
      card([
        isEditing ? stack([
          <textarea
            key="ta"
            data-testid={`${testId}-ta`}
            className={sharedStyles.cabTa}
            aria-label={t(`记忆原文：${title}`, `Memory source: ${title}`)}
            value={draftText}
            onChange={onVal(onChangeDraft)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                onSaveEdit()
              } else if (e.key === 'Escape') {
                onCancelEdit()
              }
            }}
          />,
          <div key="sb">
            {saveBarUi(t, busy, {
              discarding: discardPending,
              dirty: sourceDirty,
              dirtyMsg: t(`有未保存的修改 · 按 ${shortcutMod}S 保存`, `Unsaved changes · ${shortcutMod}S to save`),
              cleanMsg: t('原文编辑模式', 'Source editor'),
              onKeep: onKeepDraft,
              onCancel: onCancelEdit,
              onDiscard: onDiscardEdit,
              onSave: onSaveEdit,
              saveLabel: busy ? t('保存中…', 'Saving…') : t('保存修改', 'Save'),
              saveDisabled: busy,
              discardId: `${testId}-discard-confirm`,
              saveId: `${testId}-save`,
            })}
          </div>,
        ], { key: 'edit' })
          : cardLoading
            ? keyed('loading', emptyRow(
              t('正在读取记忆…', 'Loading memory…'),
              undefined,
              `${testId}-loading`,
            ))
            : cardFailed
              ? keyed('err', emptyRow(
                t('加载原文失败，为保护既有记忆已暂停编辑。', 'Failed to load file; editing disabled to prevent overwrite.'),
                smBtn('outline', tRetry, onLoadAll),
                `${testId}-error`,
              ))
              : items.length === 0
                ? keyed('empty', muted(q !== '' ? t('无匹配条目。', 'No matching items.') : emptyHint))
                : (
                  <div key="blocks" className={styles.memList}>
                    {blocks.map((block) => {
                      if (block.kind === 'group') {
                        return (
                          <details
                            key={`grp:${block.topic}`}
                            className={styles.memGroup}
                            data-testid={`${testId}-group-${block.topic}`}
                            open={q !== '' ? true : undefined}
                          >
                            <summary className={styles.memGroupSum}>
                              <span>{block.topic}</span>
                              {nTag('quiet', String(block.items.length))}
                            </summary>
                            <ul className={cls(styles.memList, styles.memGroupBody)}>
                              {block.items.map(it => renderEntryRow(it, key, allEntries, testId, title, cardReady, true))}
                            </ul>
                          </details>
                        )
                      }
                      return (
                        <ul key={`flat:${String(block.item.lineIndex)}`} className={styles.memList}>
                          {renderEntryRow(block.item, key, allEntries, testId, title, cardReady, false)}
                        </ul>
                      )
                    })}
                  </div>
                ),
      ]),
    )
  }

  const seatEntries = parseMemoryEntries(seatMem.text)
    // BUG-779: the same query that filters the main files must filter the selected seat's memory.
    .filter(it => matchText(`${it.rawText} ${it.inlineQuote ?? ''} ${it.inlineSynthesis ?? ''}`))
  const seatBlocks = groupMemoryEntries(seatEntries)

  return (
    <div data-testid="dsha-memhub-remembered">
      {dreamAlert ? (
        <div
          className={cls(sharedStyles.cabNotice, sharedStyles.warn)}
          role="status"
          data-testid="dsha-memhub-recovery-alert"
        >
          <span>
            {state.dreamStatus?.indexCorrupt === true
              ? t('后台整理索引需要重建修复，请及时检查。', 'Background memory index needs repair.')
              : t(
                `有 ${state.dreamStatus?.needsAttentionCount ?? 0} 条撤销/整理变更需要你处理外改冲突。`,
                `${state.dreamStatus?.needsAttentionCount ?? 0} undo/cleanup record(s) need attention after external edits.`,
              )}
          </span>
          {smBtn('outline', t('前往处理', 'Review & recover'), onOpenDream, mId('alert-open-dream'))}
        </div>
      ) : null}

      {budgetInfo.show ? (
        <div className={styles.budgetBar} role="status" data-testid="dsha-memhub-budget-bar">
          <span>{budgetInfo.text}</span>
          {smBtn('outline', t('前往整理', 'Organize'), onOpenDream, mId('budget-open-dream'))}
        </div>
      ) : null}

      {filteredConflicts.length > 0 ? sec(
        'dsha-memhub-conflicts',
        secHead('Warning', t(`需要你决定 · 记忆冲突（${filteredConflicts.length}）`, `Needs Decision · Conflicts (${filteredConflicts.length})`)),
        stack(filteredConflicts.map(c => renderConflictDiffCard(c, {
          testIdPrefix: 'dsha-memhub-conflict',
          busy,
          lang,
          armed: armedConflictId === c.id,
          onAccept: () => { onAcceptConflict(c) },
          onKeep: () => { onKeepConflict(c) },
        }))),
      ) : null}

      {renderProposalsCard(filteredProposals, {
        testId: 'dsha-memhub-proposals',
        busy,
        lang,
        onConfirm: onConfirmProposal,
        onDismiss: onDismissProposal,
      })}

      {filteredGrowth.length > 0 ? sec(
        'dsha-memhub-growth',
        secHead('Think', t(`需要你决定 · 能力建议（${filteredGrowth.length}）`, `Needs Decision · Growth (${filteredGrowth.length})`)),
        stack(filteredGrowth.map((gp) => {
          const gDraft = growthDrafts[gp.id] ?? (gp.kind === 'skill' ? (gp.skillBody ?? '') : '')
          const gActions: readonly string[] = gp.allowedActions ?? []
          return card([
            between([
              <strong key="t">
                {gp.kind === 'skill'
                  ? t(`✨ 打法提案：${gp.title}`, `✨ Playbook draft: ${gp.title}`)
                  : gp.kind === 'prune'
                    ? t(`🗑 退役建议：${gp.title}`, `🗑 Retire playbook: ${gp.title}`)
                    : gp.kind === 'rule'
                      ? t(`📌 口径合并：${gp.title}`, `📌 Merge rule: ${gp.title}`)
                      : t(`📚 资料入库：${gp.title}`, `📚 KB ingest: ${gp.title}`)}
              </strong>,
              row([
                gp.untrustedContext ? <span key="u">{nTag('warning', t('外源上下文 · 须二次核对', 'Untrusted · confirm required'))}</span> : null,
                gp.confidentialContext === true ? <span key="c">{nTag('warning', t('涉密上下文 · 须二次核对', 'Confidential · confirm required'))}</span> : null,
                !gp.untrustedContext && gp.confidentialContext !== true ? <span key="p">{nTag('info', t('待批准', 'Pending'))}</span> : null,
              ], { key: 'tg' }),
            ], { key: 'h' }),
            <div key="m" className={sharedStyles.viewMuted}>{gp.summary}</div>,
            gp.kind === 'skill' && gp.skillBody ? (
              <textarea
                key="ta"
                data-testid={`dsha-memhub-growth-body-${gp.id}`}
                className={sharedStyles.cabTa}
                aria-label={t(`能力建议正文：${gp.title}`, `Growth proposal body: ${gp.title}`)}
                value={gDraft}
                onChange={onVal((v) => { onChangeGrowthDraft(gp.id, v) })}
              />
            ) : null,
            row([
              gActions.includes('dismiss')
                ? smBtn('ghost', tDismiss, () => { onDismissGrowth(gp) }, mId(`growth-dismiss-${gp.id}`, { key: 'd', disabled: busy }))
                : null,
              gActions.includes('confirm')
                ? smBtn(
                  'primary',
                  (gp.untrustedContext || gp.confidentialContext === true)
                    ? t('核对并批准', 'Review & approve')
                    : gp.kind === 'skill'
                      ? t('批准并生效', 'Approve & apply')
                      : gp.kind === 'prune'
                        ? (pruneArm === gp.id ? t('再次点击确认删除', 'Click again to delete') : t('退役并删除', 'Retire & delete'))
                        : gp.kind === 'rule' ? t('确认合并', 'Confirm merge') : t('确认存入', 'Confirm ingest'),
                  () => { onApproveGrowth(gp) },
                  mId(`growth-approve-${gp.id}`, { key: 'a', disabled: busy }),
                )
                : null,
            ], { key: 'r', className: sharedStyles.end }),
          ], mId(`growth-${gp.id}`, { key: gp.id }))
        })),
      ) : null}

      {filteredGrowthReceipts.length > 0 ? sec(
        'dsha-memhub-growth-receipts',
        secHead('Think', t(`已生效（可撤回，${filteredGrowthReceipts.length}）`, `Applied (revertable, ${filteredGrowthReceipts.length})`)),
        stack(filteredGrowthReceipts.map(gp => card([
          between([
            <strong key="t">{gp.title}</strong>,
            <span key="tg">{nTag('success', t('已生效', 'Applied'))}</span>,
          ], { key: 'h' }),
          <div key="m" className={sharedStyles.viewMuted}>{gp.summary}</div>,
          row([
            (gp.allowedActions ?? []).includes('revert')
              ? smBtn(
                'ghost',
                revertArm === gp.id ? t('再次点击确认撤回', 'Click again to undo') : t('撤回', 'Undo'),
                () => { onRevertGrowth(gp) },
                mId(`growth-revert-${gp.id}`, { key: 'r', disabled: busy }),
              )
              : <span key="nr" className={sharedStyles.viewMuted}>{t('资料已入库，撤回请到资料库处理。', 'Filed into library; undo there.')}</span>,
          ], { key: 'r', className: sharedStyles.end }),
        ], mId(`growth-receipt-${gp.id}`, { key: gp.id })))),
      ) : null}

      {showUserCard
        ? renderMemoryCard(
          'dsha-memhub-user',
          t('关于你', 'About You'),
          'USER.md',
          parsedUser,
          t('还没有记住的个人偏好；可在上方记一条，或在对话里说「记住：…」。', 'Nothing remembered yet. Add above or say "Remember: ..." in chat.'),
        )
        : null}

      {showSharedCard
        ? renderMemoryCard(
          'dsha-memhub-shared',
          t('一起记得的事', 'Shared Context'),
          'shared/MEMORY.md',
          parsedShared,
          t('无匹配的共享记忆条目。', 'No matching shared notes.'),
        )
        : null}

      {state.manifest.seats.length > 0 ? sec(
        'dsha-memhub-seat-mem',
        secHead('Think', t('幕僚各自记得的', 'Per-Seat Private Memory'), (
          <select
            data-testid="dsha-memhub-seat-select"
            aria-label={t('选择要查看专属记忆的幕僚', 'Advisor whose private memory to view')}
            className={sharedStyles.cabIn}
            value={memSeatId}
            onChange={onVal(onSelectSeat)}
          >
            <option value="">{t('选择一位幕僚…', 'Select advisor…')}</option>
            {state.manifest.seats.map(s => <option key={s.id} value={s.id}>{s.displayName}</option>)}
          </select>
        )),
        memSeatId !== '' ? card([
          selectedSeat != null ? (
            <div key="scope-note" className={cls(sharedStyles.viewMuted, styles.mb6)}>
              {selectedSeat.preset === 'cabinet-sealed'
                ? t(
                  `内密严格隔离（${selectedSeat.displayName}）：仅本席可读写，绝不共享或进入自动汇总整理。`,
                  `Strict sealed isolation (${selectedSeat.displayName}): private to this seat only; excluded from cross-seat sharing.`,
                )
                : t(
                  `仅「${selectedSeat.displayName}」本席自记，默认不注入其他幕僚对话。`,
                  `Private notes for "${selectedSeat.displayName}"; not shared with other seats.`,
                )}
            </div>
          ) : null,
          seatMem.status === 'error'
            ? keyed('err', emptyRow(
              t('加载席位专属记忆失败，请重试。', 'Failed to load advisor memory.'),
              smBtn('outline', tRetry, onRetrySeatMem),
              'dsha-memhub-seat-mem-error',
            ))
            : seatMem.status === 'loading'
              ? keyed('loading', muted(t('正在加载席位专属记忆…', 'Loading advisor memory…')))
              : seatEntries.length === 0
                ? keyed('empty', muted(q !== ''
                  ? t('无匹配条目。', 'No matching items.')
                  : t('该席位尚无专属记忆条目。', 'No private memory notes for this advisor.')))
                : (
                  <div key="sl" className={styles.memList}>
                    {seatBlocks.map(block => (block.kind === 'group' ? (
                      <details key={`sg:${block.topic}`} className={styles.memGroup} open={q !== '' ? true : undefined}>
                        <summary className={styles.memGroupSum}>
                          <span>{block.topic}</span>
                          {nTag('quiet', String(block.items.length))}
                        </summary>
                        <ul className={cls(styles.memList, styles.memGroupBody)}>
                          {block.items.map(it => (
                            <li key={String(it.lineIndex)} className={sharedStyles.memItem}>
                              <span className={styles.wrapTxt}>{renderInlineBold(it.displayBody)}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      <ul key={`sf:${String(block.item.lineIndex)}`} className={styles.memList}>
                        <li className={sharedStyles.memItem}>
                          <span className={styles.wrapTxt}>{renderInlineBold(block.item.text)}</span>
                        </li>
                      </ul>
                    )))}
                  </div>
                ),
        ]) : null,
      ) : null}

      {recentChanges.length > 0 ? sec(
        'dsha-memhub-recent-changes',
        secHead('Refresh', t(`最近变化（可独立撤销，${recentChanges.length}）`, `Recent Changes (undoable, ${recentChanges.length})`)),
        card(recentChanges.map((ap) => {
          const preview = ap.summary
            ?? ap.linePatch.insertedLines[0]
            ?? ap.linePatch.removedLines[0]
            ?? formatMemoryTargetLabel(ap.targetFile, lang)
          const dateLabel = formatShortDate(ap.updatedAt)
          return (
            <div key={ap.opId} className={styles.recentRow} data-testid={`dsha-memhub-recent-${ap.opId}`}>
              <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                {row([
                  <span key="kind">{nTag('quiet', formatApplySourceLabel(ap.sourceKind, lang))}</span>,
                  <span key="tgt" className={sharedStyles.viewMuted}>{formatMemoryTargetLabel(ap.targetFile, lang)}</span>,
                  dateLabel !== '' ? <span key="dt" className={sharedStyles.viewMuted}>{dateLabel}</span> : null,
                ], { style: { gap: '6px' } })}
                <div className={styles.wrapTxt}>{preview}</div>
              </div>
              {smBtn('outline', t('撤销', 'Undo'), () => { onUndoApply(ap.opId) }, mId(`undo-${ap.opId}`, { disabled: busy }))}
            </div>
          )
        })),
      ) : null}
    </div>
  )
}
