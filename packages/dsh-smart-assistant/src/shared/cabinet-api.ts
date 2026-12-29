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
  SeatSpec,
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

/** Deliverable authorship & collaboration attribution shared by list and reader endpoints. */
export interface CabinetDeliverableAttribution {
  authorSeatId?: string
  authorLabel?: string
  contributorSeatIds?: readonly string[]
  contributorLabels?: readonly string[]
  verifierSeatId?: string
  verifierLabel?: string
  receiptStale?: boolean
  sourceSessionIds?: readonly string[]
  matterIds?: readonly string[]
}

/** Deliverable directory summary returned by `/api/cabinet.state`. */
export interface CabinetDeliverableSummary extends CabinetDeliverableAttribution {
  dir: string
  title: string
  files: readonly string[]
  defaultFile?: string
  updatedAt: string
  verified?: boolean
  verificationTrust?: 'host-recomputed' | 'seat-declared'
  factCount?: number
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
  dispatchesError?: boolean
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

const DELIVERABLE_DATE_PREFIX_RE = /^deliverables\/(\d{4}-\d{2}-\d{2})-/u

/**
 * Guard against legacy prose-scraped `dispatch.deliverableDir` entries that point at an older
 * bundle predating the dispatch's Matter without appearing in `matter.deliverableDirs`.
 */
export function isReliableMatterDispatchDir(
  dir: string | undefined,
  dispatch: Pick<DispatchRecord, 'matterId'>,
  matter: Pick<MatterRecord, 'createdAt' | 'deliverableDirs'> | undefined,
): boolean {
  if (dir === undefined || dir === '') return false
  if (dispatch.matterId === undefined || matter === undefined) return true
  if (matter.deliverableDirs.includes(dir)) return true
  const date = DELIVERABLE_DATE_PREFIX_RE.exec(dir)?.[1]
  if (date === undefined) return true
  const createdDate = matter.createdAt.slice(0, 10)
  const dirMs = Date.parse(`${date}T00:00:00Z`)
  const matterMs = Date.parse(`${createdDate}T00:00:00Z`)
  return !Number.isFinite(dirMs) || !Number.isFinite(matterMs) || matterMs - dirMs <= 86_400_000
}

/**
 * Single fallback chain for resolving the declarative front-door primary seat across host and client:
 * optional explicit `primarySeatId` -> enabled `primary === true` -> enabled `canDispatch === true` -> first enabled.
 */
export function resolvePrimarySeatFromList(
  seats: readonly SeatSpec[],
  primarySeatId?: string,
): SeatSpec | undefined {
  const enabled = seats.filter(s => s.disabled !== true)
  return (primarySeatId !== undefined && primarySeatId !== '' ? enabled.find(s => s.id === primarySeatId) : undefined)
    ?? enabled.find(s => s.primary === true)
    ?? enabled.find(s => s.canDispatch)
    ?? enabled[0]
}

/**
 * True when the principal genuinely owes a verdict/answer on this matter (BUG-427).
 * `pending_confirm` alone indicates a self-declared draft/review deliverable and stays excluded.
 */
export function isMatterAwaitingPrincipal(
  matter: Pick<MatterRecord, 'status' | 'pendingQuestion' | 'pendingItems'>,
): boolean {
  return matter.status === 'waiting_approval'
    || matter.pendingQuestion === true
    || (matter.pendingItems?.length ?? 0) > 0
}
