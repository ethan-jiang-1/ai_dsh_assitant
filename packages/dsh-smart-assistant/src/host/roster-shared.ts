/**
 * Shared primitives, domain error type, and constants for `CabinetRosterService` and its
 * single-responsibility host coordinators.
 *
 * @module dsh-smart-assistant/host/roster-shared
 */
import type { Context } from '@deepseek-ai/cordis'
import { TURN_INITIATING_SOURCE_KINDS, resolveSupportedReasoningEffort } from '../core/roster/index.ts'
import type { RoutineSpec, SeatReasoningEffort } from '../core/types.ts'
import type { CabinetRouteErrorCode } from '../shared/cabinet-routes-contract.ts'
import { getOptionalCtxService, type SubsystemLogger } from './observability.ts'

export interface RunRoutineResult {
  readonly routine: RoutineSpec
  readonly sessionId?: string
  readonly seatId: string
  readonly skipped?: boolean
  readonly notice?: string
}

export class CabinetDomainError extends Error {
  readonly code: 'NOT_FOUND' | 'CONFLICT' | 'INVALID' | 'INTERNAL'
  readonly status: number
  /** Optional structured wire error code overriding the generic `code` mapping in `routeErrorResponse`. */
  readonly errorCode?: CabinetRouteErrorCode | undefined

  /**
   * @param code - Coarse domain error category.
   * @param status - HTTP status code returned by route handlers.
   * @param message - Human-readable error detail.
   * @param errorCode - Optional structured wire error code preferred over `code`.
   */
  constructor(
    code: 'NOT_FOUND' | 'CONFLICT' | 'INVALID' | 'INTERNAL',
    status: number,
    message: string,
    errorCode?: CabinetRouteErrorCode,
  ) {
    super(message)
    this.name = 'CabinetDomainError'
    this.code = code
    this.status = status
    if (errorCode !== undefined) this.errorCode = errorCode
  }
}

export const DEFAULT_WAIT_TIMEOUT_MS = 90_000
export const RELOCATE_CONSOLIDATE_TIMEOUT_MS = 8_000
export const DEFAULT_COALESCE_WINDOW_MS = 1_500
export const DEFAULT_MAX_CONSECUTIVE_WAKES = 3
export const TURN_INITIATING_SOURCES = new Set(TURN_INITIATING_SOURCE_KINDS)
/** Timeline step for an interactive approval verdict that landed on a waiting dispatch (BUG-099). */
export const APPROVAL_REJECTED_STEP = '审批被拒，按拒绝继续'
/** Timeline step for an auto-rejected ask on a no-approval (delegated subagent) dispatch (BUG-095). */
export const NEVER_APPROVAL_REJECTED_STEP = '审批被拒，按拒绝继续（该席位无审批通道）'

/** Milestone labels written onto a live dispatch's timeline (BUG-113), keyed by tool name. */
export const DISPATCH_MILESTONE_LABELS: Readonly<Record<string, string>> = {
  web_search: '联网检索资料中',
  read_document: '读取外部资料中',
  cabinet_calc: '离线测算中',
  verify_deliverable: '交付核验中',
  present: '交付文件已声明',
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function isPendingQuestionCall(event: { readonly type: string; readonly data?: unknown }): boolean {
  if (event.type !== 'tool/call') return false
  const data = event.data as { name?: unknown } | undefined
  return data?.name === 'ask_user_question' || data?.name === 'ask_user'
}

export function extractAssistantText(blocks: readonly { readonly type: string; readonly text?: string }[]): string {
  return blocks
    .map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
    .join('\n')
    .trim()
}

/**
 * Query `ctx.llm.resolveModelInfo(provider, model)` and clamp `desired` to an effort ID
 * actually supported by that route (returning `undefined` for non-reasoning models so upstream
 * `LlmRuntime` never throws `UNSUPPORTED_REASONING_EFFORT`). Falls back to `desired` only when
 * the route metadata or `llm` service is unavailable.
 */
export async function resolveSupportedEffortForModel(
  ctx: Context,
  provider: string | undefined,
  model: string | undefined,
  desired: Exclude<SeatReasoningEffort, 'inherit'>,
  logger?: Pick<SubsystemLogger, 'warn'>,
): Promise<string | undefined> {
  if (provider === undefined || provider.trim() === '' || model === undefined || model.trim() === '') {
    return desired
  }
  const llm = getOptionalCtxService(ctx, 'llm') as Context['llm'] | undefined
  if (llm === undefined || typeof llm.resolveModelInfo !== 'function') {
    return desired
  }
  try {
    const info = await llm.resolveModelInfo(provider, model)
    if (info.reasoning !== undefined && !Array.isArray(info.reasoning.efforts)) {
      logger?.warn(`malformed reasoning metadata for ${provider}/${model}; omitting reasoningEffort`)
      return undefined
    }
    // Pass `[]` (not `undefined`) when `info.reasoning` is absent so non-reasoning models omit effort.
    const supported = info.reasoning?.efforts.map(e => String(e.id)) ?? []
    return resolveSupportedReasoningEffort(desired, supported)
  } catch (err: unknown) {
    logger?.warn(
      `resolveModelInfo failed for ${provider}/${model}; keeping desired effort "${desired}": `
      + (err instanceof Error ? err.message : String(err)),
    )
    return desired
  }
}
