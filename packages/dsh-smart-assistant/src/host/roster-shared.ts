/**
 * Shared primitives, domain error type, and constants for `CabinetRosterService` and its
 * single-responsibility host coordinators.
 *
 * @module dsh-smart-assistant/host/roster-shared
 */
import { TURN_INITIATING_SOURCE_KINDS, type RoutineSpec } from '../core/index.ts'

export interface RunRoutineResult {
  readonly routine: RoutineSpec
  readonly sessionId?: string
  readonly seatId: string
  readonly skipped?: boolean
  readonly notice?: string
}

export class CabinetDomainError extends Error {
  readonly code: 'NOT_FOUND' | 'CONFLICT' | 'INVALID'
  readonly status: number

  constructor(code: 'NOT_FOUND' | 'CONFLICT' | 'INVALID', status: number, message: string) {
    super(message)
    this.name = 'CabinetDomainError'
    this.code = code
    this.status = status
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
