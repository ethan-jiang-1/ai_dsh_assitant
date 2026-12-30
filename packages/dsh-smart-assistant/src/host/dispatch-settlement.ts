/**
 * Pure & IO-bounded dispatch settlement batching and spillover helpers extracted from `dispatch-coordinator.ts`.
 *
 * Handles oversized reply spillover (`> DISPATCH_SPILLOVER_INLINE_CHARS`) into the host-owned
 * classification-separated delivery store under `<dataDir>/shared/`, untrusted external wrapping,
 * and `[CABINET_DISPATCH_RESULT]` wakeup envelope composition.
 *
 * @module dsh-smart-assistant/host/dispatch-settlement
 */
import { join } from 'node:path'
import { asRelativePath, describeFailure, openExistingBoundaryOrAbsent } from '../core/safety/index.ts'
import { DISPATCH_SPILLOVER_INLINE_CHARS, formatBoundedDispatchReply, wrapUntrustedExternalContent } from '../core/ifc/index.ts'
import type { PendingSettlementEntry } from '../core/roster/index.ts'
import type { DispatchRecord } from '../core/types.ts'

export type PendingSettlement = PendingSettlementEntry
/** Physical spill bucket for an oversized dispatch reply (B2-P1-4). */
export type DispatchSpillClass = 'confidential' | 'untrusted' | 'clean'

export interface ComposedSettlementWakeup {
  readonly deliveredBatch: readonly PendingSettlement[]
  readonly sections: readonly string[]
  readonly summary: string
  readonly envelope: string
}

/** Host-owned relative location of one spill file; never under the shared desk. */
function spillRelPath(dispatchId: string, spillClass: DispatchSpillClass): string {
  const safeId = dispatchId.replace(/[^A-Za-z0-9._-]/gu, '_')
  if (spillClass === 'confidential') return `shared/confidential/dispatches/${safeId}.md`
  if (spillClass === 'untrusted') return `shared/dispatches/untrusted/${safeId}.md`
  return `shared/dispatches/${safeId}.md`
}

/**
 * Persist an oversized dispatch reply into the host-owned spill bucket under `<dataDir>/shared/`
 * through `SafeBoundaryFs` (symlink-refusing, pre-planted-link safe) and return a bounded excerpt
 * pointing at the canonical absolute address the caller can read.
 */
export function spillOversizedDispatchReply(
  dataDir: string,
  dispatchId: string,
  rawReply: string,
  spillClass: DispatchSpillClass,
  warn: (message: string) => void,
): string {
  if (rawReply.length <= DISPATCH_SPILLOVER_INLINE_CHARS) return rawReply
  const relPath = spillRelPath(dispatchId, spillClass)
  const absPath = join(dataDir, relPath)
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  const rel = asRelativePath(relPath)
  if (opened.kind === 'ok' && rel.kind === 'ok') {
    const written = opened.value.writeTextSync(rel.value, rawReply)
    if (written.kind === 'ok') {
      return formatBoundedDispatchReply(rawReply, join(opened.value.root, rel.value)).text
    }
    warn(`failed to spill oversized reply for ${dispatchId}: ${describeFailure(written) ?? written.kind}`)
  } else {
    const failure = opened.kind === 'ok' ? rel : opened
    warn(`failed to spill oversized reply for ${dispatchId}: ${describeFailure(failure) ?? failure.kind}`)
  }
  return formatBoundedDispatchReply(rawReply, `${absPath} (spill failed; in-memory bounded)`).text
}

/**
 * Format settled dispatch batch records into bounded sections, notification summary, and wakeup envelope text.
 */
export function composeSettlementWakeupBatch(input: {
  readonly batch: readonly PendingSettlement[]
  readonly liveRecordOf: (dispatchId: string, fallback: DispatchRecord) => DispatchRecord
  readonly dataDir: string
  /** Resolves whether a target seat's replies are confidential (e.g. `clearance: 'confidential'`). */
  readonly isConfidentialSeat?: (seatId: string) => boolean
  readonly warn: (message: string) => void
}): ComposedSettlementWakeup {
  const { batch, liveRecordOf, dataDir, warn } = input
  const sections: string[] = []
  const deliveredBatch: PendingSettlement[] = []
  const spillClassOf = (preset: string | undefined, live: DispatchRecord): DispatchSpillClass => {
    if (preset === 'cabinet-sealed' || live.toPreset === 'cabinet-sealed' || input.isConfidentialSeat?.(live.toSeatId) === true) {
      return 'confidential'
    }
    if (preset === 'cabinet-external' || live.taintProvenance === 'web-tainted') return 'untrusted'
    return 'clean'
  }

  for (const item of batch) {
    const { record, reply, preset, decisionOutcome } = item
    const live = liveRecordOf(record.dispatchId, record)
    if (live.status === 'interrupted') continue
    if (live.status === 'waiting_approval') {
      deliveredBatch.push(item)
      sections.push(
        `[${live.dispatchId}] ${live.toDisplayName} 在处理「${live.title}」时暂停，正在等待主人审批/确认（${live.reason ?? 'approval'}）。请简短提醒主人前往「${live.toDisplayName}」会话（侧栏橙点或幕僚室）确认，切勿重新派单。`,
      )
      continue
    }
    if (live.status === 'error') {
      deliveredBatch.push(item)
      const boundedErrorReply = spillOversizedDispatchReply(dataDir, live.dispatchId, reply, spillClassOf(preset, live), warn)
      // BUG-707: an external seat's error text is still untrusted web content; wrap it exactly as
      // the completed branch does before it reaches the caller's context.
      const errorBody = preset === 'cabinet-external' || live.taintProvenance === 'web-tainted'
        ? wrapUntrustedExternalContent(`${live.toSeatId}:${live.dispatchId}`, boundedErrorReply)
        : boundedErrorReply
      sections.push(
        `[${live.dispatchId}] ${live.toDisplayName} 在处理「${live.title}」时执行失败（${live.reason ?? 'error'}）：\n${errorBody}`,
      )
      continue
    }
    if (live.status === 'running') {
      if (decisionOutcome === undefined) continue
      deliveredBatch.push(item)
      const verdict = decisionOutcome === 'approved'
        ? '审批通过'
        : decisionOutcome === 'rejected' ? '审批被拒，专席按拒绝继续' : '问题已答复'
      sections.push(
        `[${live.dispatchId}] ${live.toDisplayName} 的${decisionOutcome === 'answered' ? '提问' : '审批'}已有结果（${verdict}），继续执行中，完成后自动回传，请勿重新派单。`,
      )
      continue
    }
    deliveredBatch.push(item)
    const boundedReply = spillOversizedDispatchReply(dataDir, live.dispatchId, reply, spillClassOf(preset, live), warn)
    const body = preset === 'cabinet-external' || live.taintProvenance === 'web-tainted'
      ? wrapUntrustedExternalContent(`${live.toSeatId}:${live.dispatchId}`, boundedReply)
      : boundedReply
    sections.push(`[${live.dispatchId}] ${live.toDisplayName}（${preset ?? 'specialist'}）已完成「${live.title}」:\n${body}`)
  }

  const liveStatuses = deliveredBatch.map(b => liveRecordOf(b.record.dispatchId, b.record).status)
  const hasWaiting = liveStatuses.some(status => status === 'waiting_approval')
  const hasError = liveStatuses.some(status => status === 'error')
  // BUG-843: running items that merely carry an approval/answer verdict are still executing —
  // they must not be counted or worded as completed tasks.
  const runningDecisionCount = deliveredBatch.filter(
    (b, i) => liveStatuses[i] === 'running' && b.decisionOutcome !== undefined,
  ).length
  const completedCount = liveStatuses.filter(status => status === 'done').length
  const summaryTitles = deliveredBatch.map(b => b.record.title).join(' / ')
  const summary = hasWaiting
    ? `后台幕僚需要主人确认: ${summaryTitles}`
    : hasError
      ? `后台幕僚执行失败: ${summaryTitles}`
      : runningDecisionCount > 0
        ? (completedCount > 0
          ? `后台幕僚完成 ${completedCount} 项任务，另有 ${runningDecisionCount} 项已获审批/答复、继续执行中: ${summaryTitles}`
          : `后台幕僚已获审批/答复、继续执行中: ${summaryTitles}`)
        : `后台幕僚完成 ${deliveredBatch.length} 项任务: ${summaryTitles}`

  const envelope = [
    '[CABINET_DISPATCH_RESULT]',
    sections.join('\n\n'),
    '（请用中文向主人清晰转述以上幕僚结果与待办；除非主人明确要求，请勿再次派单。）',
  ].join('\n\n')

  return { deliveredBatch, sections, summary, envelope }
}
