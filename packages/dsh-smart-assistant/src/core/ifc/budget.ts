/**
 * Per-turn persistent write budget gate & straight-line escalation policy (B13).
 *
 * - Counts persistent file writes per session turn (reset on each new user turn).
 * - `count <= freeLimit` (default 3): `'silent'`
 * - `freeLimit < count < hardLimit` (default 6): `'warn-post'` (attach post-execute feedback)
 * - `count >= hardLimit` on an interactive session: `'ask-pre'` (ask principal confirmation)
 * - `count >= hardLimit` on a `never`-approval session (delegated subagent — no human can
 *   ever approve, upstream pins `approvalPolicy: 'never'`): `'overflow-allow'` — degrade to
 *   allow + audit instead of a guaranteed-auto-rejected ask that silently truncates
 *   multi-file deliverables mid-flight (BUG-096). The hard guard, not the budget, is the
 *   security boundary; every overflow pass is auditable by the host adapter.
 * - Sensitive actions (deletes, credential paths, external sends, system paths) NEVER get
 *   budget-discounted and NEVER deduplicate repeated or malformed escalations.
 *
 * @module cabinet-core/ifc/budget
 */

export interface TurnWriteBudgetConfig {
  readonly freeLimit?: number
  readonly hardLimit?: number
}

export type WriteBudgetStage = 'silent' | 'warn-post' | 'ask-pre' | 'overflow-allow'

/** Whether a human can ever approve an ask from this session (`never` = delegated subagent). */
export type WriteBudgetApprovalPolicy = 'interactive' | 'never'

export interface WriteBudgetEvaluation {
  readonly stage: WriteBudgetStage
  readonly nextCount: number
  readonly reason?: string
  readonly displayReason?: { readonly en: string; readonly zh: string }
}

const PERSISTENT_WRITE_TOOLS = new Set(['write', 'edit'])

export class TurnWriteBudget {
  readonly freeLimit: number
  readonly hardLimit: number
  private readonly counts = new Map<string, number>()

  constructor(config: TurnWriteBudgetConfig = {}) {
    this.freeLimit = config.freeLimit ?? 3
    this.hardLimit = config.hardLimit ?? 6
  }

  /** Reset counter when a fresh principal user turn begins on `sessionId`. */
  resetTurn(sessionId: string): void {
    this.counts.set(sessionId, 0)
  }

  /** Current persistent write count for `sessionId` in the open turn. */
  currentCount(sessionId: string): number {
    return this.counts.get(sessionId) ?? 0
  }

  /**
   * Evaluate the pre-execute stage for a write call (WITHOUT mutating the count yet — count
   * increments on commit via `recordCommittedWrite`).
   * Sensitive operations always return `'ask-pre'` regardless of remaining free budget;
   * `never`-approval sessions (delegated subagents) degrade the hard-limit ask to
   * `'overflow-allow'` so the adapter can pass the write through with an audit entry.
   */
  evaluatePreExecute(
    sessionId: string,
    toolName: string,
    options: {
      readonly sensitive?: boolean
      readonly targetLabel?: string
      readonly approvalPolicy?: WriteBudgetApprovalPolicy
    } = {},
  ): WriteBudgetEvaluation {
    const current = this.currentCount(sessionId)
    const nextCount = current + 1
    const target = options.targetLabel ?? toolName
    const approvalPolicy = options.approvalPolicy ?? 'interactive'

    if (options.sensitive === true) {
      return {
        stage: 'ask-pre',
        nextCount,
        reason: `Sensitive mutation requires explicit principal confirmation (budget discount disabled): ${target}`,
        displayReason: {
          en: `Confirm sensitive action "${toolName}" on ${target}. Sensitive operations are never auto-discounted.`,
          zh: `确认执行敏感操作「${toolName}」（目标：${target}）。删除/凭据/外发/系统路径永不折算免费额度。`,
        },
      }
    }

    if (!PERSISTENT_WRITE_TOOLS.has(toolName)) {
      return { stage: 'silent', nextCount: current }
    }

    if (nextCount >= this.hardLimit) {
      if (approvalPolicy === 'never') {
        return {
          stage: 'overflow-allow',
          nextCount,
          reason: `Per-turn write budget overflown (${nextCount} >= ${this.hardLimit}) on ${target}; no-approval session degraded to allow + audit (BUG-096)`,
          displayReason: {
            en: `Write budget overflow (${nextCount} >= ${this.hardLimit}) auto-allowed with audit on no-approval session for ${target}.`,
            zh: `本回合持久化写文件已达 ${nextCount} 次（阈值 ${this.hardLimit}）；本席位无审批通道，已降级放行并审计：${target}。`,
          },
        }
      }
      return {
        stage: 'ask-pre',
        nextCount,
        reason: `Per-turn persistent write budget reached (${nextCount} >= ${this.hardLimit}) on ${target}`,
        displayReason: {
          en: `This advisor has reached ${nextCount} file writes in a single turn (limit ${this.hardLimit}). Confirm continuing write to ${target}.`,
          zh: `本回合持久化写文件已达 ${nextCount} 次（确认阈值 ${this.hardLimit}）。确认继续写入：${target}。`,
        },
      }
    }

    if (nextCount > this.freeLimit) {
      return {
        stage: 'warn-post',
        nextCount,
        reason: `Write budget notice: ${nextCount}/${this.hardLimit - 1} automatic writes used this turn. Keep edits tightly scoped.`,
      }
    }

    return { stage: 'silent', nextCount }
  }

  /** Record a committed write after tool execution succeeds. */
  recordCommittedWrite(sessionId: string, toolName: string): number {
    if (!PERSISTENT_WRITE_TOOLS.has(toolName)) return this.currentCount(sessionId)
    const next = this.currentCount(sessionId) + 1
    this.counts.set(sessionId, next)
    return next
  }
}
