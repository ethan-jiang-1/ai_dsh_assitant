export function redactDiagnosticText(text: unknown): string
export function parseSessionJsonl(text: unknown): Record<string, unknown>[]
export function readSessionLogFile(filePath: string): Record<string, unknown>[]

export interface SessionSmell {
  readonly code: string
  readonly severity: string
  readonly detail: string
  readonly sessionId?: string
  readonly seatId?: string
}

export interface SessionDiagnosisSummary {
  readonly session: {
    readonly id: string
    readonly cwd: string
    readonly preset: string
    readonly createdAt: number | null
    readonly parentSession: string
    readonly delegationDepth: number
    readonly seatId?: string
    readonly seatDisplayName?: string
    readonly isPrimary?: boolean
  }
  readonly totalEvents: number
  readonly turns: number
  readonly timeWindow: { readonly firstEventAt: number | null; readonly lastEventAt: number | null; readonly wallClockMs: number }
  readonly stats: {
    readonly steps: number
    readonly llmMs: number
    readonly toolMs: number
    readonly toolCalls: number
    readonly toolErrors: number
    readonly inTok: number
    readonly outTok: number
    readonly cacheRead: number
    readonly cacheWrite: number
    readonly cacheHitRate: number
    readonly maxContext: number
    readonly requestHeaderCount: number
    readonly reasoningEffort: string | null
  }
  readonly commands: readonly { readonly commandId: string; readonly name: string; readonly args?: string; readonly kind: string; readonly durationMs: number | null }[]
  readonly approvals: readonly { readonly id: string; readonly toolName: string; readonly time: number | null; readonly decided: boolean; readonly outcome?: string }[]
  readonly pluginTraces: readonly { readonly type: string; readonly seq: number | null; readonly time: number | null; readonly data: Record<string, unknown>; readonly seatId?: string }[]
  readonly linkedSessionIds: readonly string[]
  readonly linkedDispatchIds: readonly string[]
  readonly recentAssistant: readonly string[]
  readonly smells: readonly SessionSmell[]
}

export interface CabinetFederationReport {
  readonly mode: 'cabinet-federation'
  readonly rootSessionId: string
  readonly timeWindow: { readonly firstEventAt: number | null; readonly lastEventAt: number | null; readonly wallClockMs: number }
  readonly totals: {
    readonly sessions: number
    readonly turns: number
    readonly steps: number
    readonly llmMs: number
    readonly toolMs: number
    readonly wallClockMs: number
    readonly toolCalls: number
    readonly toolErrors: number
    readonly inTok: number
    readonly outTok: number
    readonly cacheRead: number
    readonly cacheWrite: number
    readonly cacheHitRate: number
    readonly maxContext: number
  }
  readonly sessions: readonly SessionDiagnosisSummary[]
  readonly dispatches: readonly Record<string, unknown>[]
  readonly commands: readonly Record<string, unknown>[]
  readonly pluginTraces: readonly Record<string, unknown>[]
  readonly ifcAudit: readonly Record<string, unknown>[]
  readonly hostLogs: readonly { readonly ts: string; readonly level: string; readonly name: string; readonly message: string }[]
  readonly smells: readonly SessionSmell[]
}

export function summarizeCabinetSession(
  records: readonly Record<string, unknown>[],
  options?: { readonly ownOnly?: boolean; readonly recent?: number; readonly seatId?: string; readonly seatDisplayName?: string; readonly isPrimary?: boolean },
): SessionDiagnosisSummary

export function summarizeCabinetFederation(input: {
  readonly rootSessionId: string
  readonly sessionsById: Map<string, readonly Record<string, unknown>[]>
  readonly manifest?: { readonly seats?: readonly { readonly id: string; readonly displayName: string; readonly preset: string; readonly primary?: boolean; readonly currentSessionId?: string }[] }
  readonly dispatches?: readonly Record<string, unknown>[]
  readonly hostLogs?: readonly { readonly ts?: string; readonly level?: string; readonly name?: string; readonly message?: string }[]
  readonly ifcAudit?: readonly Record<string, unknown>[]
}): CabinetFederationReport

export function formatDiagnosisText(report: SessionDiagnosisSummary | CabinetFederationReport): string
