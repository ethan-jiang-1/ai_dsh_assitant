export function redactDiagnosticText(text: unknown): string
export function parseSessionJsonl(text: unknown): Record<string, unknown>[]
export function readSessionLogFile(filePath: string): Record<string, unknown>[]
export function exportSessionAsMarkdown(filePath: string): string
export function resolveSessionLogFile(options: {
  readonly home?: string
  readonly session?: string
  readonly file?: string
}): string
export function findSessionLogFilesInDir(dir: string): string[]
export function encodeBucketDir(cwd: unknown): string

export interface CabinetManifestSeat {
  readonly id: string
  readonly displayName: string
  readonly preset: string
  readonly primary?: boolean
  readonly currentSessionId?: string
}

export interface CabinetManifestLite {
  readonly deskDir: string
  readonly seats: readonly CabinetManifestSeat[]
}

/** Tolerant line parser for `cabinet.yaml` (key-order agnostic, apostrophe-safe paths). */
export function readManifestLite(cabinetDir: string): CabinetManifestLite

/** Keep only plain-object matter records from a dirty `matters.json`. */
export function sanitizeMatters(raw: unknown): Record<string, unknown>[]

export function loadBucketSessions(
  sessionsRoot: string,
  deskDir: string,
  explicitSessionId?: string,
): {
  readonly bucketDir: string | undefined
  readonly sessionsById: Map<string, readonly Record<string, unknown>[]>
  readonly mtimes: Map<string, number>
}

/** Raised when a home holds no usable session (the CLI maps it to its exit-2 contract). */
export class DiagnosisInputError extends Error {}

export interface SessionSmell {
  readonly code: string
  readonly severity: string
  readonly detail: string
  readonly sessionId?: string
  readonly seatId?: string
}

export interface OpenMatterCallTrace {
  readonly callId: string
  readonly turn: unknown
  readonly title: string
  readonly brief: string
  readonly contextFiles: readonly string[]
  readonly matterId?: string
  readonly sessionId?: string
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
    readonly isMatter?: boolean
    readonly matterId?: string
    readonly matterTitle?: string
  }
  readonly totalEvents: number
  readonly turns: number
  readonly timeWindow: { readonly firstEventAt: number | null; readonly lastEventAt: number | null; readonly wallClockMs: number }
  readonly stats: {
    readonly steps: number
    readonly llmMs: number
    readonly toolMs: number
    readonly ttftMs: number
    readonly ttftSteps: number
    readonly decodeMs: number
    readonly decodeTokens: number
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
  readonly openMatterCalls: readonly OpenMatterCallTrace[]
  readonly linkedSessionIds: readonly string[]
  readonly linkedDispatchIds: readonly string[]
  readonly recentAssistant: readonly string[]
  readonly smells: readonly SessionSmell[]
}

export interface CabinetFederationReport {
  readonly mode: 'cabinet-federation'
  readonly rootSessionId: string
  readonly rootSessionIds: readonly string[]
  readonly timeWindow: { readonly firstEventAt: number | null; readonly lastEventAt: number | null; readonly wallClockMs: number }
  readonly totals: {
    readonly sessions: number
    readonly matters: number
    readonly turns: number
    readonly steps: number
    readonly llmMs: number
    readonly toolMs: number
    readonly ttftMs: number
    readonly ttftSteps: number
    readonly decodeMs: number
    readonly decodeTokens: number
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
  readonly matters: readonly Record<string, unknown>[]
  readonly dispatches: readonly Record<string, unknown>[]
  readonly commands: readonly Record<string, unknown>[]
  readonly pluginTraces: readonly Record<string, unknown>[]
  readonly ifcAudit: readonly Record<string, unknown>[]
  readonly hostLogs: readonly { readonly ts: string; readonly level: string; readonly name: string; readonly message: string }[]
  readonly smells: readonly SessionSmell[]
}

export function summarizeCabinetSession(
  records: readonly Record<string, unknown>[],
  options?: {
    readonly ownOnly?: boolean
    readonly recent?: number
    readonly seatId?: string
    readonly seatDisplayName?: string
    readonly isPrimary?: boolean
    readonly isMatter?: boolean
    readonly matterId?: string
    readonly matterTitle?: string
    readonly siblingMatters?: readonly { readonly matterId?: string; readonly title: string; readonly sessionId?: string }[]
    readonly seatPresetsById?: ReadonlyMap<string, string>
  },
): SessionDiagnosisSummary

export function summarizeCabinetFederation(input: {
  readonly rootSessionId: string
  readonly rootSessionIds?: readonly string[]
  readonly sessionsById: Map<string, readonly Record<string, unknown>[]>
  readonly manifest?: { readonly seats?: readonly { readonly id: string; readonly displayName: string; readonly preset: string; readonly primary?: boolean; readonly currentSessionId?: string }[] }
  readonly dispatches?: readonly Record<string, unknown>[]
  readonly matters?: readonly Record<string, unknown>[]
  readonly hostLogs?: readonly { readonly ts?: string; readonly level?: string; readonly name?: string; readonly message?: string }[]
  readonly ifcAudit?: readonly Record<string, unknown>[]
}): CabinetFederationReport

export function formatDiagnosisText(report: SessionDiagnosisSummary | CabinetFederationReport): string

/** Read one DSH home and build the single-session or cabinet-federation report. */
export function buildDiagnosisReport(options: {
  readonly home: string
  readonly cabinet?: boolean
  readonly session?: string
}): SessionDiagnosisSummary | CabinetFederationReport
