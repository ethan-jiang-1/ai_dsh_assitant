/**
 * Pure & IO-bounded dispatch settlement batching and spillover helpers extracted from `dispatch-coordinator.ts`.
 *
 * Handles oversized reply spillover (`> DISPATCH_SPILLOVER_INLINE_CHARS` into `<deskDir>/.cabinet-dispatches/`),
 * untrusted external wrapping, and `[CABINET_DISPATCH_RESULT]` wakeup envelope composition.
 *
 * @module dsh-smart-assistant/host/dispatch-settlement
 */
import { join } from 'node:path'
import { atomicWriteFileSync } from '../core/safety/index.ts'
import { DISPATCH_SPILLOVER_INLINE_CHARS, formatBoundedDispatchReply, wrapUntrustedExternalContent } from '../core/ifc/index.ts'
import type { CabinetPresetId, DispatchRecord } from '../core/types.ts'

export interface PendingSettlement {
  readonly record: DispatchRecord
  readonly reply: string
  readonly preset?: CabinetPresetId
  readonly decisionOutcome?: 'approved' | 'rejected' | 'answered'
}

export interface ComposedSettlementWakeup {
  readonly deliveredBatch: readonly PendingSettlement[]
  readonly sections: readonly string[]
  readonly summary: string
  readonly envelope: string
}

/**
 * Persist oversized dispatch replies into `<deskDir>/.cabinet-dispatches/<id>.md` and return a bounded excerpt.
 */
export function spillOversizedDispatchReply(
  deskDir: string,
  dispatchId: string,
  rawReply: string,
  warn: (message: string) => void,
): string {
  if (rawReply.length <= DISPATCH_SPILLOVER_INLINE_CHARS) return rawReply
  const safeId = dispatchId.replace(/[^A-Za-z0-9._-]/gu, '_')
  const relPath = `.cabinet-dispatches/${safeId}.md`
  const absPath = join(deskDir, relPath)
  try {
    atomicWriteFileSync(absPath, rawReply)
    return formatBoundedDispatchReply(rawReply, relPath).text
  } catch (err) {
    warn(`failed to spill oversized reply for ${dispatchId}: ${err instanceof Error ? err.message : String(err)}`)
    return formatBoundedDispatchReply(rawReply, `${relPath} (spill failed; in-memory bounded)`).text
  }
}

/**
 * Format settled dispatch batch records into bounded sections, notification summary, and wakeup envelope text.
 */
export function composeSettlementWakeupBatch(input: {
  readonly batch: readonly PendingSettlement[]
  readonly liveRecordOf: (dispatchId: string, fallback: DispatchRecord) => DispatchRecord
  readonly deskDir: string
  readonly warn: (message: string) => void
}): ComposedSettlementWakeup {
  const { batch, liveRecordOf, deskDir, warn } = input
  const sections: string[] = []
  const deliveredBatch: PendingSettlement[] = []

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
      const boundedErrorReply = spillOversizedDispatchReply(deskDir, live.dispatchId, reply, warn)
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
    const boundedReply = spillOversizedDispatchReply(deskDir, live.dispatchId, reply, warn)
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
