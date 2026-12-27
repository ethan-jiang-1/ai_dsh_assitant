/**
 * Shared host↔client wire contract for `/api/cabinet.state` and mutually-exclusive UI resource
 * state projections. Zero `@deepseek-ai/*`, zero `node:*`, type-only imports from `../core/types.ts`.
 *
 * @module dsh-smart-assistant/shared/cabinet-api
 */
import type {
  CabinetManifest,
  DispatchRecord,
  DreamStatusSummary,
  GrowthProposalView,
  GrowthTelemetryStore,
  IfcAuditEntry,
  MatterRecord,
  MemoryApplyRecord,
  MemoryBudgetReport,
  MemoryConflict,
  MemoryProposalRecord,
  ResolvedKnowledgeCollection,
  RoutineSpec,
} from '../core/types.ts'

/** Lightweight schedule summary projected per seat in `/api/cabinet.state`. */
export interface CabinetScheduleSummary {
  id: string
  title: string
  scheduledAt?: string
  kind?: string
  sessionId?: string
  scopeTitle?: string
  targetKind?: 'session' | 'new'
  archivedMatter?: boolean
}

/** Deliverable directory summary returned by `/api/cabinet.state`. */
export interface CabinetDeliverableSummary {
  dir: string
  title: string
  files: readonly string[]
  updatedAt: string
  verified?: boolean
  verificationTrust?: 'host-recomputed' | 'seat-declared'
  factCount?: number
  authorSeatId?: string
  authorLabel?: string
}

/** Pending inbox file arrival entry returned by `/api/cabinet.state`. */
export interface InboxArrivalSummary {
  id: string
  fileName: string
  relativePath: string
  sizeBytes: number
  detectedAt: string
  status: string
}

/** Per-session depth & delegate intent returned by `/api/cabinet.state`. */
export interface SessionTurnIntentView {
  depthMode: 'quick' | 'deep'
  explicitDepth?: boolean
  delegateSeatId?: string
}

/**
 * Single source of truth for the JSON payload returned by `GET /api/cabinet.state` and extended
 * by the browser `CabinetStateSnapshot`. Both host and client type-check against this shape.
 */
export interface CabinetStateWireShape {
  dataDir: string
  deskDir: string
  packageVersion?: string
  primarySeatId?: string
  manifest: CabinetManifest
  conflicts: readonly MemoryConflict[]
  conflictsError?: boolean
  memoryProposalsError?: boolean
  growthProposalsError?: boolean
  auditTail: readonly IfcAuditEntry[]
  deliverables: readonly CabinetDeliverableSummary[]
  schedulesBySeat: Readonly<Record<string, readonly CabinetScheduleSummary[]>>
  schedulesError?: boolean
  ignoredInboxFiles?: readonly string[]
  reconcileError?: string
  knowledgeBySeat?: Readonly<Record<string, readonly ResolvedKnowledgeCollection[]>>
  seatBlankById?: Readonly<Record<string, boolean>>
  primaryTopicSessionIds?: readonly string[]
  matters?: readonly MatterRecord[]
  mattersError?: boolean
  turnIntentBySession?: Readonly<Record<string, SessionTurnIntentView>>
  activeDispatches?: readonly DispatchRecord[]
  recentDispatches?: readonly DispatchRecord[]
  memoryProposals?: readonly MemoryProposalRecord[]
  memoryProposalHistory?: readonly MemoryProposalRecord[]
  growthProposals?: readonly GrowthProposalView[]
  growthTelemetry?: GrowthTelemetryStore
  dreamStatus?: DreamStatusSummary | undefined
  recentMemoryApplies?: readonly MemoryApplyRecord[] | undefined
  memoryBudget?: MemoryBudgetReport | undefined
  inboxArrivals?: readonly InboxArrivalSummary[]
  routines?: readonly RoutineSpec[]
}

/**
 * Mutually-exclusive state projection for an independently-failable backend sub-resource
 * (`memoryProposals`, `growthProposals`, `conflicts`, `schedules`, `matters`).
 */
export type AsyncResourceState<T> =
  | { readonly status: 'uninitialized' }
  | { readonly status: 'error'; readonly fallback: T }
  | { readonly status: 'ready'; readonly data: T }

/** Project memory proposals into a mutually-exclusive three-state view. */
export function projectMemoryProposalsState(
  state: Pick<CabinetStateWireShape, 'memoryProposals' | 'memoryProposalsError'> & { readonly ready: boolean },
): AsyncResourceState<readonly MemoryProposalRecord[]> {
  if (state.memoryProposalsError === true) {
    return { status: 'error', fallback: state.memoryProposals ?? [] }
  }
  if (!state.ready) return { status: 'uninitialized' }
  return { status: 'ready', data: state.memoryProposals ?? [] }
}

/** Project growth proposals into a mutually-exclusive three-state view. */
export function projectGrowthProposalsState(
  state: Pick<CabinetStateWireShape, 'growthProposals' | 'growthProposalsError'> & { readonly ready: boolean },
): AsyncResourceState<readonly GrowthProposalView[]> {
  if (state.growthProposalsError === true) {
    return { status: 'error', fallback: state.growthProposals ?? [] }
  }
  if (!state.ready) return { status: 'uninitialized' }
  return { status: 'ready', data: state.growthProposals ?? [] }
}

/** Project memory conflicts into a mutually-exclusive three-state view. */
export function projectConflictsState(
  state: Pick<CabinetStateWireShape, 'conflicts' | 'conflictsError'> & { readonly ready: boolean },
): AsyncResourceState<readonly MemoryConflict[]> {
  if (state.conflictsError === true) {
    return { status: 'error', fallback: state.conflicts }
  }
  if (!state.ready) return { status: 'uninitialized' }
  return { status: 'ready', data: state.conflicts }
}

/** Project per-seat schedules into a mutually-exclusive three-state view. */
export function projectSchedulesState(
  state: Pick<CabinetStateWireShape, 'schedulesBySeat' | 'schedulesError'> & { readonly ready: boolean },
): AsyncResourceState<Readonly<Record<string, readonly CabinetScheduleSummary[]>>> {
  if (state.schedulesError === true) {
    return { status: 'error', fallback: state.schedulesBySeat }
  }
  if (!state.ready) return { status: 'uninitialized' }
  return { status: 'ready', data: state.schedulesBySeat }
}

/** Project dedicated matters into a mutually-exclusive three-state view. */
export function projectMattersState(
  state: Pick<CabinetStateWireShape, 'matters' | 'mattersError'> & { readonly ready: boolean },
): AsyncResourceState<readonly MatterRecord[]> {
  if (state.mattersError === true) {
    return { status: 'error', fallback: state.matters ?? [] }
  }
  if (!state.ready) return { status: 'uninitialized' }
  return { status: 'ready', data: state.matters ?? [] }
}
