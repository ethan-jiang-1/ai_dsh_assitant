/**
 * Secondary `后台整理记录与恢复` (Background Organize & Recovery / DREAM) subview inside Memory Hub.
 * Surfacing all 7 DREAM runtime states, `needs_attention` dual-terminal exit, `indexCorrupt` rebuild,
 * read-only pointer back to homepage conflicts, auto-clean undo, and optional suggestion batch triage.
 */
import type {
  DreamDetailsView,
  DreamRunRecord,
  GrowthProposalView,
  MemoryProposalRecord,
} from '../../core/types.ts'
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { pendingOf, type CabinetClientStore, type CabinetStateSnapshot, type DreamActionPayload } from '../contract/api'
import { useKeyedSingleFlight, useVersionedAsync } from '../contract/hooks'
import { fmtErr } from '../contract/i18n'
import { localizeDreamDetail, localizeDreamReason, localizeDreamTrigger } from '../contract/i18n-labels'
import {
  NIcon, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, cls, keyed, nTag, smBtn, tid, toastOk, toastWarn, useBusyLock,
} from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import { formatMemoryTargetLabel, MemoryHubRiskModal, sec, secHead, type RiskModalState } from './memory-hub-helpers'
import { formatShortDate } from './memory-parse'
import styles from './panels.module.css'

export interface DreamRecoveryTabProps {
  readonly store: CabinetClientStore
  readonly state: CabinetStateSnapshot
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly parentBusy: boolean
  readonly onBack: () => void
  readonly onJumpToConflicts: () => void
  readonly onUndoApply: (opId: string) => Promise<void>
}

const dId = <T extends Record<string, unknown> = Record<string, never>>(s: string, extra?: T) =>
  tid(`dsha-dream-${s}`, extra)

function resolveStatusBanner(
  details: DreamDetailsView | undefined,
  state: CabinetStateSnapshot,
  lang: 'zh' | 'en',
  t: (zh: string, en: string) => string,
): {
  readonly kind: 'corrupt' | 'attention' | 'running' | 'queued' | 'interrupted' | 'failed' | 'degraded' | 'idle'
  readonly tone: 'err' | 'warn' | 'info'
  readonly text: string
} {
  const status = details?.status ?? state.dreamStatus
  if (status?.indexCorrupt === true) {
    const reason = localizeDreamReason(status.indexCorruptReason, lang)
    return {
      kind: 'corrupt',
      tone: 'err',
      text: t(
        `整理索引损坏，已安全暂停自动整理${reason ? `（${reason}）` : ''}。`,
        `Organize index is corrupted; automatic runs are paused${reason ? ` (${reason})` : ''}.`,
      ),
    }
  }
  const attCount = details?.needsAttention.length ?? status?.needsAttentionCount ?? 0
  if (attCount > 0) {
    return {
      kind: 'attention',
      tone: 'warn',
      text: t(
        `有 ${attCount} 条撤回或整理写入遇到外部改写，请选择保留现状或强制回滚。`,
        `${attCount} edit/undo operation(s) hit external changes; choose keep current or force revert.`,
      ),
    }
  }
  if (status?.running === true) {
    return {
      kind: 'running',
      tone: 'info',
      text: t('正在后台核对近期对话记忆与打法…', 'Background consolidation is reviewing recent memories and playbooks…'),
    }
  }
  if (status?.pendingRequest != null) {
    const trig = localizeDreamTrigger(status.pendingRequest.trigger, lang)
    return {
      kind: 'queued',
      tone: 'info',
      text: t(
        `已排队等待整理（触发方式：${trig}）。`,
        `Consolidation is queued (trigger: ${trig}).`,
      ),
    }
  }
  const last = status?.lastRun
  if (last?.status === 'interrupted') {
    return {
      kind: 'interrupted',
      tone: 'warn',
      text: t(
        '上一轮整理在完成前中断，已保留断点进度，可点「现在整理」续跑。',
        'Last consolidation was interrupted with a saved checkpoint; run now to resume.',
      ),
    }
  }
  if (last?.status === 'failed') {
    const errMsg = localizeDreamReason(last.error?.message, lang)
    return {
      kind: 'failed',
      tone: 'err',
      text: t(
        `上一轮整理失败${errMsg ? `：${errMsg}` : '。'}`,
        `Last consolidation failed${errMsg ? `: ${errMsg}` : '.'}`,
      ),
    }
  }
  if (last?.result?.degraded === true) {
    return {
      kind: 'degraded',
      tone: 'warn',
      text: t(
        '本轮仅完成基础整理（当前未连模型），已保留现有内容。',
        'Last run was degraded: no chat model was available, so only deterministic tidy ran.',
      ),
    }
  }
  const lastWhen = status?.lastDeepRunAt != null ? formatShortDate(status.lastDeepRunAt) : ''
  return {
    kind: 'idle',
    tone: 'info',
    text: lastWhen !== ''
      ? t(`后台整理空闲 · 上次完成于 ${lastWhen}。`, `Idle · last completed ${lastWhen}.`)
      : t('后台整理空闲 · 会话空闲或超预算时自动核对。', 'Idle · runs automatically on quiet idle periods or when carry limits tighten.'),
  }
}

export function DreamRecoveryTab(props: DreamRecoveryTabProps): ReactElement {
  const { store, state, lang, t, parentBusy, onBack, onJumpToConflicts, onUndoApply } = props
  const [details, setDetails] = useState<DreamDetailsView>()
  const [whyIds, setWhyIds] = useState<readonly string[]>([])
  const [untrustedArm, setUntrustedArm] = useState<string>()
  const [riskModal, setRiskModal] = useState<RiskModalState>()
  const [riskAck, setRiskAck] = useState(false)
  const [busy, lock] = useBusyLock()
  const detailsReq = useVersionedAsync()
  const itemFlight = useKeyedSingleFlight()
  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => { aliveRef.current = false }
  }, [])
  const loading = details === undefined && detailsReq.error === undefined
  const loadErr = detailsReq.error === undefined ? undefined : fmtErr(detailsReq.error, lang)

  const { run: runDetails } = detailsReq
  const refreshDetails = useCallback((): Promise<void> => {
    return runDetails(
      ({ signal }) => store.getDreamDetails(signal),
      { onSuccess: (data) => { setDetails(data) } },
    ).then(() => undefined)
  }, [runDetails, store])

  const dreamSig = [
    state.dreamStatus?.indexCorrupt ? '1' : '0',
    state.dreamStatus?.running ? '1' : '0',
    state.dreamStatus?.pendingRequest?.requestId ?? '',
    String(state.dreamStatus?.needsAttentionCount ?? 0),
    state.dreamStatus?.lastRun?.runId ?? '',
    state.dreamStatus?.lastRun?.status ?? '',
  ].join(':')

  useEffect(() => {
    void refreshDetails()
  }, [refreshDetails, dreamSig])

  const isBusy = parentBusy || busy
  const isRunBusy = isBusy || itemFlight.isAnyPending
  const runDreamTask = (task: () => Promise<void>): void => {
    lock(async () => {
      try {
        await task()
      } catch (err: unknown) {
        await refreshDetails()
        toastWarn(fmtErr(err, lang), { holdMs: 4500 })
      }
    })
  }
  const dismissOptionalItem = (key: string, work: () => Promise<unknown>): void => {
    void itemFlight.run(key, async () => {
      try {
        await work()
        await refreshDetails()
        if (aliveRef.current) toastOk(t('已忽略该建议', 'Dismissed suggestion'))
      } catch (err: unknown) {
        await refreshDetails()
        if (aliveRef.current) toastWarn(fmtErr(err, lang), { holdMs: 4500 })
      }
    })
  }
  const runAction = (payload: DreamActionPayload, okMsg: string): void => {
    runDreamTask(async () => {
      if (payload.action === 'dismiss-run') {
        const res = await store.postDreamAction(payload)
        await refreshDetails()
        if (res.dismissedCount === 0) {
          toastWarn(t('本轮没有待忽略的建议。', 'No pending suggestions to dismiss in this run.'))
          return
        }
        toastOk(t(`已忽略本轮 ${res.dismissedCount} 条可选建议`, `Dismissed ${res.dismissedCount} suggestion(s) from this run`))
        return
      }
      if (payload.action === 'revert-run') {
        const res = await store.postDreamAction(payload)
        await refreshDetails()
        if (res.revertedCount === 0) {
          toastWarn(t('本轮没有可撤回的已采纳写入。', 'No applied entries to revert in this run.'))
          return
        }
        toastOk(t(`已撤回本轮 ${res.revertedCount} 条已采纳写入`, `Reverted ${res.revertedCount} applied entry(s) from this run`))
        return
      }
      await store.postDreamAction(payload)
      await refreshDetails()
      toastOk(okMsg)
    })
  }

  const toggleWhy = (id: string): void => {
    setWhyIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  const banner = resolveStatusBanner(details, state, lang, t)
  const bannerCls = banner.tone === 'err' ? sharedStyles.err : banner.tone === 'warn' ? sharedStyles.warn : sharedStyles.info
  const pendingConflicts = pendingOf(state.conflicts)
  const needsAttention = details?.needsAttention ?? []
  const autoCleanApplies = (details?.recentApplies ?? state.recentMemoryApplies ?? [])
    .filter(a => a.sourceKind === 'auto_clean' && a.status === 'committed')
  const optionalMemories: readonly MemoryProposalRecord[] = pendingOf(state.memoryProposals)
    .filter(p => (p.attention ?? 'decision') === 'optional')
  const optionalGrowth: readonly GrowthProposalView[] = pendingOf(state.growthProposals)
    .filter(gp => (gp.attention ?? 'decision') === 'optional')
  const runs: readonly DreamRunRecord[] = details?.runs ?? []
  const batchRunId = optionalMemories[0]?.dreamRunId ?? optionalGrowth[0]?.dreamRunId ?? details?.status.lastRun?.runId
  const lastRunResult = batchRunId != null && details?.status.lastRun?.runId === batchRunId
    ? details.status.lastRun.result
    : undefined
  const batchCanRevert = batchRunId != null && (
    optionalMemories.some(m => m.dreamRunId === batchRunId)
    || ((lastRunResult?.memoryProposalIds.length ?? 0) > 0 || (lastRunResult?.autoCleanedCount ?? 0) > 0)
  )

  const statusLabel = (s: DreamRunRecord['status']): string => {
    switch (s) {
      case 'running': return t('运行中', 'Running')
      case 'interrupted': return t('已中断', 'Interrupted')
      case 'completed': return t('已完成', 'Completed')
      case 'empty': return t('无需改动', 'No changes')
      case 'failed': return t('失败', 'Failed')
    }
  }

  return (
    <div data-testid="dsha-memhub-dream-view">
      {sec(
        'dsha-dream-header',
        secHead(
          'Think',
          t('后台整理记录与恢复', 'Background Organize & Recovery'),
          smBtn('ghost', t('返回「它记得的」', 'Back to Remembered'), onBack, tid('dsha-memhub-dream-back')),
        ),
        card([
          <div
            key="status"
            role="status"
            aria-live="polite"
            data-testid="dsha-dream-status-banner"
            data-dream-state={banner.kind}
            className={cls(sharedStyles.cabNotice, bannerCls)}
          >
            <span>{banner.text}</span>
            {banner.kind === 'queued'
              ? smBtn('ghost', t('取消排队', 'Cancel queue'), () => {
                runAction({ action: 'cancel' }, t('已取消排队', 'Queue canceled'))
              }, dId('cancel-queue', { disabled: isBusy }))
              : null}
          </div>,
          loadErr != null ? (
            <div key="lerr" className={cls(sharedStyles.cabNotice, sharedStyles.err, styles.mt6)} role="alert" data-testid="dsha-dream-error">
              <span>{loadErr}</span>
              {smBtn('ghost', t('重试', 'Retry'), () => { void refreshDetails() })}
            </div>
          ) : null,
          loading ? (
            <div key="ld" className={cls(sharedStyles.viewMuted, styles.mt6)}>
              {t('正在加载整理记录…', 'Loading organize details…')}
            </div>
          ) : null,
          row([
            smBtn(
              'primary',
              banner.kind === 'running' ? t('整理中…', 'Organizing…') : t('现在整理', 'Organize now'),
              () => { runAction({ action: 'run', force: true }, t('已完成一轮整理检查', 'Consolidation pass complete')) },
              dId('run-now', { key: 'run', disabled: isRunBusy || banner.kind === 'running' || banner.kind === 'corrupt' }),
            ),
            smBtn('ghost', NIcon('Refresh', 13), () => { void refreshDetails() }, dId('refresh', {
              key: 'ref',
              disabled: isBusy,
              'aria-label': t('刷新状态', 'Refresh status'),
            })),
          ], { key: 'acts', className: styles.mt6 }),
        ]),
      )}

      {banner.kind === 'corrupt' ? sec(
        'dsha-dream-corrupt-card',
        secHead('Warning', t('索引恢复', 'Index Recovery')),
        card([
          keyed('msg', muted(t(
            '原始记忆文件完好；重建索引将把损坏的调度文件移入隔离区并重新对齐。',
            'Your Markdown memory files are intact; rebuilding moves the corrupted index aside and restores alignment.',
          ))),
          row([
            smBtn('primary', t('重建整理索引', 'Rebuild organize index'), () => {
              runAction({ action: 'rebuild-index' }, t('整理索引已重建', 'Organize index rebuilt'))
            }, dId('rebuild-index', { key: 'rb', disabled: isRunBusy })),
          ], { key: 'acts', className: styles.mt6 }),
        ]),
      ) : null}

      {needsAttention.length > 0 ? sec(
        'dsha-dream-attention-sec',
        secHead('Warning', t(`待处理的外改冲突（${needsAttention.length}）`, `Needs Attention (${needsAttention.length})`)),
        stack(needsAttention.map((item) => {
          const opId = item.record.opId
          const targetLabel = formatMemoryTargetLabel(item.record.targetFile, lang)
          return card([
            between([
              <strong key="t">{targetLabel}</strong>,
              <span key="tag">{nTag('warning', t('外部已修改', 'Modified externally'))}</span>,
            ], { key: 'hd' }),
            item.record.lastError != null ? <div key="err" className={sharedStyles.viewMuted}>{localizeDreamDetail(item.record.lastError, lang)}</div> : null,
            <div key="diff" className={styles.dreamDiffGrid}>
              <div className={styles.diffBox}>
                <strong>{t('旧（改写前快照）', 'Old (pre-edit snapshot)')}</strong>
                <pre className={styles.diffPre}>{item.beforeText ?? item.record.beforeSnapshot}</pre>
              </div>
              <div className={styles.diffBox}>
                <strong>{t('新（当前磁盘内容）', 'New (current disk content)')}</strong>
                <pre className={styles.diffPre}>{item.currentText ?? t('（未读取到最新正文）', '(Current text unavailable)')}</pre>
              </div>
            </div>,
            row([
              smBtn('outline', t('保留当前文件', 'Keep current file'), () => {
                runAction(
                  { action: 'resolve-attention', opId, resolution: 'resolved_keep_current' },
                  t('已确认保留当前内容', 'Kept current file'),
                )
              }, dId(`keep-${opId}`, { key: 'keep', disabled: isBusy })),
              smBtn('primary', t('强制回滚到修改前', 'Force revert to pre-edit'), () => {
                runAction(
                  { action: 'resolve-attention', opId, resolution: 'resolved_force_reverted' },
                  t('已回滚到修改前内容', 'Reverted to pre-edit snapshot'),
                )
              }, dId(`revert-${opId}`, { key: 'rev', disabled: isBusy })),
            ], { key: 'acts', className: sharedStyles.end }),
          ], dId(`attention-${opId}`, { key: opId }))
        })),
      ) : null}

      {pendingConflicts.length > 0 ? sec(
        'dsha-dream-conflict-pointer',
        secHead('Warning', t('未决记忆冲突', 'Pending Memory Conflicts')),
        card([
          between([
            <span key="msg">
              {t(
                `共有 ${pendingConflicts.length} 条矛盾记忆需要在首页「需要你决定」统一裁决（此处仅提示，不重复裁决）。`,
                `${pendingConflicts.length} memory conflict(s) await decision in Remembered -> Needs Decision.`,
              )}
            </span>,
            smBtn('outline', t('前往「需要你决定」', 'Go to Needs Decision'), onJumpToConflicts, dId('jump-conflicts', { key: 'jc' })),
          ], { key: 'ptr' }),
        ]),
      ) : null}

      {autoCleanApplies.length > 0 ? sec(
        'dsha-dream-autoclean',
        secHead('Refresh', t(`自动无损精简记录（${autoCleanApplies.length}）`, `Lossless Auto-Tidy Records (${autoCleanApplies.length})`)),
        card(autoCleanApplies.map(ap => (
          <div key={ap.opId} className={styles.recentRow} data-testid={`dsha-dream-autoclean-${ap.opId}`}>
            <div style={{ minWidth: 0, flex: '1 1 auto' }}>
              <div>
                <strong>{formatMemoryTargetLabel(ap.targetFile, lang)}</strong>
                {ap.summary != null ? ` · ${localizeDreamDetail(ap.summary, lang) ?? ap.summary}` : ''}
              </div>
              <div className={sharedStyles.viewMuted}>
                {t(
                  `移除 ${ap.linePatch.removedLines.length} 条重复/空占位行`,
                  `Removed ${ap.linePatch.removedLines.length} duplicate/seed line(s)`,
                )}
              </div>
            </div>
            {smBtn('outline', t('撤销', 'Undo'), () => {
              runDreamTask(async () => {
                await onUndoApply(ap.opId)
                await refreshDetails()
              })
            }, dId(`undo-${ap.opId}`, { disabled: isBusy }))}
          </div>
        ))),
      ) : null}

      {(optionalMemories.length > 0 || optionalGrowth.length > 0) ? sec(
        'dsha-dream-optional',
        secHead(
          'Think',
          t(
            `可选整理建议（${optionalMemories.length + optionalGrowth.length}）`,
            `Optional Suggestions (${optionalMemories.length + optionalGrowth.length})`,
          ),
          batchRunId != null ? row([
            smBtn('ghost', t('全部忽略本轮', 'Dismiss run'), () => {
              runAction({ action: 'dismiss-run', runId: batchRunId }, t('已忽略本轮可选建议', 'Dismissed suggestions from this run'))
            }, dId(`dismiss-run-${batchRunId}`, { key: 'dr', disabled: isRunBusy })),
            batchCanRevert ? smBtn('outline', t('撤回本轮已采纳', 'Revert run applies'), () => {
              runAction({ action: 'revert-run', runId: batchRunId }, t('已撤回本轮已采纳写入', 'Reverted applied entries from this run'))
            }, dId(`revert-run-${batchRunId}`, { key: 'rr', disabled: isRunBusy })) : null,
          ]) : undefined,
        ),
        stack([
          ...optionalMemories.map((p) => {
            const expanded = whyIds.includes(p.id)
            const oldClaim = p.previousLine ?? p.replaces
            const risky = p.untrustedContext || p.confidentialContext === true
            return card([
              between([
                <span key="tg">{nTag('info', formatMemoryTargetLabel(p.targetFile, lang))}</span>,
                smBtn('ghost', t('为什么', 'Why'), () => { toggleWhy(p.id) }, dId(`opt-why-${p.id}`, {
                  key: 'why',
                  'aria-expanded': expanded,
                })),
              ], { key: 'hd' }),
              p.untrustedContext ? <span key="u">{nTag('warning', t('含外源上下文 · 须人工确认', 'Untrusted context · confirm required'))}</span> : null,
              p.confidentialContext === true ? <span key="c">{nTag('warning', t('涉密上下文 · 须人工确认', 'Confidential context · confirm required'))}</span> : null,
              <div key="diff" className={styles.dreamDiffGrid}>
                {oldClaim != null && oldClaim !== '' ? (
                  <div className={styles.diffBox}>
                    <strong>{t('旧', 'Old')}</strong>
                    <div>{oldClaim}</div>
                  </div>
                ) : null}
                <div className={styles.diffBox}>
                  <strong>{t('新', 'New')}</strong>
                  <div>{p.bullet}</div>
                </div>
              </div>,
              expanded ? (
                <div
                  key="ev"
                  className={cls(sharedStyles.viewMuted, styles.memDetailDrawer)}
                  data-testid={`dsha-dream-opt-detail-${p.id}`}
                >
                  {p.synthesis ?? p.sourceQuote ?? t('来自后台跨会话去重与精简整理。', 'Suggested during cross-session consolidation.')}
                </div>
              ) : null,
              row([
                smBtn('ghost', t('忽略', 'Dismiss'), () => {
                  dismissOptionalItem(`m:${p.id}`, () => store.resolveMemoryProposal(p.id, 'dismiss'))
                }, dId(`opt-dismiss-${p.id}`, { key: 'dis', disabled: isBusy || itemFlight.isPending(`m:${p.id}`) })),
                smBtn('primary',
                  risky
                    ? (untrustedArm === p.id ? t('再次点击确认写入', 'Click again to confirm') : t('核对并采纳', 'Review & accept'))
                    : t('采纳', 'Apply'),
                  () => {
                    if (risky && untrustedArm !== p.id) {
                      setUntrustedArm(p.id)
                      toastWarn(
                        p.confidentialContext === true
                          ? t(
                            '该建议来自涉密或外源上下文，写入共享记忆后所有席位可见；请核对后再次点击确认。',
                            'This suggestion came from confidential or external context and will be shared across seats; review it and click again to confirm.',
                          )
                          : t(
                            '该建议来自外源内容，请核对后再次点击确认写入。',
                            'This suggestion came from external content; review it and click again to confirm.',
                          ),
                      )
                      return
                    }
                    runDreamTask(async () => {
                      try {
                        const res = await store.resolveMemoryProposal(
                          p.id,
                          'confirm',
                          p.untrustedContext,
                          p.confidentialContext === true,
                        )
                        await refreshDetails()
                        if (res.conflictQueued === true) {
                          toastWarn(t('已冻结为记忆冲突，尚未写入；请前往裁决。', 'Frozen as a memory conflict; nothing was written.'))
                          return
                        }
                        toastOk(t('已采纳整理建议', 'Applied suggestion'))
                      } finally {
                        setUntrustedArm(undefined)
                      }
                    })
                  }, dId(`opt-accept-${p.id}`, { key: 'acc', disabled: isBusy || itemFlight.isPending(`m:${p.id}`) })),
              ], { key: 'acts', className: sharedStyles.end }),
            ], dId(`opt-${p.id}`, { key: p.id }))
          }),
          ...optionalGrowth.map((gp) => {
            const expanded = whyIds.includes(gp.id)
            const risky = gp.untrustedContext || gp.confidentialContext === true
            return card([
              between([
                <strong key="t">{gp.title}</strong>,
                smBtn('ghost', t('为什么', 'Why'), () => { toggleWhy(gp.id) }, dId(`opt-why-${gp.id}`, {
                  key: 'why',
                  'aria-expanded': expanded,
                })),
              ], { key: 'hd' }),
              gp.untrustedContext ? <span key="u">{nTag('warning', t('含外源上下文 · 须人工确认', 'Untrusted context · confirm required'))}</span> : null,
              gp.confidentialContext === true ? <span key="c">{nTag('warning', t('涉密上下文 · 须人工确认', 'Confidential context · confirm required'))}</span> : null,
              <div key="diff" className={styles.dreamDiffGrid}>
                <div className={styles.diffBox}>
                  <strong>{t('新', 'New')}</strong>
                  <div>{gp.summary}</div>
                </div>
              </div>,
              expanded ? (
                <div key="ev" className={cls(sharedStyles.viewMuted, styles.memDetailDrawer)} data-testid={`dsha-dream-opt-detail-${gp.id}`}>
                  {gp.kind === 'skill' ? (gp.skillBody ?? gp.summary) : gp.summary}
                </div>
              ) : null,
              row([
                smBtn('ghost', t('忽略', 'Dismiss'), () => {
                  dismissOptionalItem(`g:${gp.id}`, () => store.growthOp({ action: 'resolve', id: gp.id, decision: 'dismiss' }))
                }, dId(`opt-dismiss-${gp.id}`, { key: 'dis', disabled: isBusy || itemFlight.isPending(`g:${gp.id}`) })),
                smBtn('primary', risky ? t('核对并采纳', 'Review & accept') : t('采纳', 'Apply'), () => {
                  if (risky) {
                    setRiskModal({ kind: 'growth', item: gp })
                    setRiskAck(false)
                    return
                  }
                  runDreamTask(async () => {
                    await store.growthOp({ action: 'resolve', id: gp.id, decision: 'confirm' })
                    await refreshDetails()
                    toastOk(t('已采纳整理建议', 'Applied suggestion'))
                  })
                }, dId(`opt-accept-${gp.id}`, { key: 'acc', disabled: isBusy || itemFlight.isPending(`g:${gp.id}`) })),
              ], { key: 'acts', className: sharedStyles.end }),
            ], dId(`opt-${gp.id}`, { key: gp.id }))
          }),
        ]),
      ) : null}

      {runs.length > 0 ? sec(
        'dsha-dream-runs',
        secHead('Think', t(`最近整理历史（${runs.length}）`, `Consolidation History (${runs.length})`)),
        card(runs.map((r) => {
          const dt = formatShortDate(r.completedAt ?? r.updatedAt)
          return (
            <div key={r.runId} className={styles.recentRow} data-testid={`dsha-dream-run-${r.runId}`}>
              <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                {row([
                  <span key="st">
                    {nTag(r.status === 'failed' || r.result?.degraded ? 'warning' : 'quiet', statusLabel(r.status))}
                  </span>,
                  <span key="tr" className={sharedStyles.viewMuted}>{localizeDreamTrigger(r.trigger, lang)}</span>,
                  dt !== '' ? <span key="dt" className={sharedStyles.viewMuted}>{dt}</span> : null,
                ], { style: { gap: '6px' } })}
                {r.result != null ? (
                  <div className={sharedStyles.viewMuted}>
                    {t(
                      `自动精简 ${r.result.autoCleanedCount} · 记忆建议 ${r.result.memoryProposalIds.length} · 能力建议 ${r.result.growthProposalIds.length}`,
                      `Auto-tidy ${r.result.autoCleanedCount} · Memory ${r.result.memoryProposalIds.length} · Playbook ${r.result.growthProposalIds.length}`,
                    )}
                  </div>
                ) : r.error != null ? <div className={sharedStyles.viewMuted}>{localizeDreamReason(r.error.message, lang)}</div> : null}
              </div>
              {r.status === 'completed' && ((r.result?.memoryProposalIds.length ?? 0) > 0 || (r.result?.autoCleanedCount ?? 0) > 0)
                ? smBtn('ghost', t('撤回本轮', 'Revert run'), () => {
                  runAction({ action: 'revert-run', runId: r.runId }, t('已尝试撤回本轮写入', 'Reverted run writes'))
                }, dId(`run-revert-${r.runId}`, { disabled: isBusy }))
                : null}
            </div>
          )
        })),
      ) : null}
      <MemoryHubRiskModal
        riskModal={riskModal}
        riskAck={riskAck}
        busy={isBusy}
        t={t}
        onAcknowledgedChange={setRiskAck}
        onCancel={() => { setRiskModal(undefined); setRiskAck(false) }}
        onConfirm={(target) => {
          setRiskModal(undefined)
          setRiskAck(false)
          if (target.kind === 'growth') {
            runDreamTask(async () => {
              await store.growthOp({
                action: 'resolve',
                id: target.item.id,
                decision: 'confirm',
                ...(target.item.untrustedContext ? { confirmUntrusted: true } : {}),
                ...(target.item.confidentialContext === true ? { confirmConfidential: true } : {}),
              })
              await refreshDetails()
              toastOk(t('已采纳整理建议', 'Applied suggestion'))
            })
          }
        }}
      />
    </div>
  )
}
