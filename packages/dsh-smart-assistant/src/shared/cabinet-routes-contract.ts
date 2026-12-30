/**
 * Single source of truth for all 19 `/api/cabinet.*` HTTP route contracts (Request / Response /
 * ErrorCode discriminated unions) shared between `src/host/routes/*` and `src/client/contract/api.ts`.
 *
 * Strictly browser-safe: zero `node:*`, zero `@deepseek-ai/*`, type-only imports from
 * `../core/types.ts` and `./cabinet-api.ts`.
 *
 * @module dsh-smart-assistant/shared/cabinet-routes-contract
 */
import type {
  AuthorizedDir,
  CabinetManifest,
  CabinetPresetId,
  ClearanceLevel,
  DeliverableBundleView,
  DeliverableFileView,
  DeskForbiddenReason,
  DeskPathValidation,
  DispatchRecord,
  DreamDetailsView,
  DreamErrorCode,
  DreamStateIndex,
  DreamStatusSummary,
  GrowthAction,
  GrowthProposalView,
  GrowthTelemetryStore,
  KnowledgeClassification,
  KnowledgeCollectionSpec,
  KnowledgeGrowthProposalRecord,
  KnowledgeSearchHit,
  MatterRecord,
  MemoryApplyRecord,
  MemoryBudgetReport,
  MemoryConflict,
  MemoryProposalRecord,
  RoutineScheduleSpec,
  RoutineSpec,
  RoutineTriggerKind,
  SeatCapabilitiesSpec,
  SeatRoutingContract,
  SeatSpec,
  SkillGrowthProposalRecord,
} from '../core/types.ts'
import type {
  CabinetDeliverableAttribution,
  CabinetStateWireShape,
  InboxArrivalSummary,
  SessionTurnIntentView,
} from './cabinet-api.ts'

/** Canonical list of all 19 `/api/cabinet.*` routes registered by `cabinet-roster`. */
export const CABINET_ROUTE_PATHS = [
  '/api/cabinet.state',
  '/api/cabinet.seat',
  '/api/cabinet.seat-direct',
  '/api/cabinet.desk',
  '/api/cabinet.file',
  '/api/cabinet.memory-item',
  '/api/cabinet.dream',
  '/api/cabinet.conflict',
  '/api/cabinet.memory-proposal',
  '/api/cabinet.growth',
  '/api/cabinet.inbox',
  '/api/cabinet.dispatch',
  '/api/cabinet.turn-intent',
  '/api/cabinet.pin-memory',
  '/api/cabinet.routine',
  '/api/cabinet.matter',
  '/api/cabinet.commitments',
  '/api/cabinet.deliverable',
  '/api/cabinet.source',
] as const

export type CabinetRoutePath = (typeof CABINET_ROUTE_PATHS)[number]

/** Structured error codes emitted by `/api/cabinet.*` routes and underlying coordinators. */
export type CabinetRouteErrorCode =
  | DreamErrorCode
  | 'not_found'
  | 'conflict'
  | 'invalid'
  | 'invalid_json'
  | 'invalid_request'
  | 'invalid_param'
  | 'invalid_action'
  | 'invalid_expected_revision'
  | 'invalid_expected_sha256'
  | 'invalid_file_key'
  | 'invalid_target_file'
  | 'invalid_commitments'
  | 'invalid_depth_mode'
  | 'invalid_seat_id'
  | 'invalid_authorized_dirs'
  | 'invalid_preset_or_clearance'
  | 'invalid_capabilities'
  | 'invalid_knowledge'
  | 'seat_busy'
  | 'rotation_required'
  | 'missing_required'
  | 'revision_conflict'
  | 'primary_immutable'
  | 'seat_not_found'
  | 'empty_file'
  | 'empty_extract'
  | 'rejected_content'
  | 'storage_unavailable'
  | 'storage_corrupt'
  | 'file_modified'
  | 'cap_exceeded'
  | 'file_too_large'
  | 'target_missing'
  | 'conflict_not_found'
  | 'conflict_resolved'
  | 'proposal_not_found'
  | 'proposal_not_pending'
  | 'confirm_untrusted_required'
  | 'confirm_confidential_required'
  | 'needs_attention'
  | 'same_heading_conflict'
  | 'message_not_found'
  | 'dream_unavailable'
  | 'inbox_escaped'
  | 'inbox_not_found'
  | 'inbox_already_handled'
  | 'no_primary_seat'
  | 'session_unavailable'
  | 'dispatch_not_found'
  | 'dispatches_persist_failed'
  | 'routine_not_found'
  | 'matter_not_found'
  | 'matters_corrupt'
  | 'matters_conflict'
  | 'telemetry_corrupt'
  | 'empty_or_relative'
  | 'root_home'
  | 'forbidden_root'

/** Standard error envelope returned on non-2xx / `ok: false` responses across `/api/cabinet.*`. */
export interface CabinetRouteErrorResponse {
  readonly ok: false
  readonly error: string
  readonly errorCode?: CabinetRouteErrorCode | undefined
  readonly forbiddenReason?: DeskForbiddenReason | undefined
  readonly warnings?: readonly string[] | undefined
  readonly existingClaim?: string | undefined
  readonly currentSha256?: string | undefined
  readonly record?: MemoryApplyRecord | undefined
  readonly beforeText?: string | undefined
  readonly currentText?: string | undefined
  readonly routines?: readonly RoutineSpec[] | undefined
  readonly status?: DreamStatusSummary | undefined
}

/** Shared wire DTO mirroring `SeatRotationOutcome` in `core/roster/rotation.ts`. */
export interface SeatRotationOutcomeWire {
  readonly seatId: string
  readonly oldSessionId: string | undefined
  readonly newSessionId: string
  readonly workspaceId: string
  readonly migratedScheduleCount: number
  readonly deletedOldScheduleCount: number
  readonly manifest: CabinetManifest
}

/** Shared wire DTO mirroring file migration counts from `relocateDeskDir`. */
export interface DeskMigrationSummaryWire {
  readonly migratedFiles: number
  readonly skippedConflicts: number
}

/** Shared wire DTO mirroring `CommitmentEntry` in `core/brain/commitments.ts`. */
export interface CommitmentEntryWire {
  readonly id: string
  readonly text: string
  readonly quote: string
  readonly sourceSessionId: string
  readonly sourceTurn: number
  readonly dueAt?: string | undefined
  readonly ownerSeatId?: string | undefined
  readonly status: 'open' | 'done' | 'cancelled'
  readonly createdAt: string
  readonly updatedAt: string
  readonly dedupeKey: string
}

/** Shared wire DTO mirroring `ListedCabinetSkill` & client `HubSkillItem`. */
export interface ListedCabinetSkillWire {
  readonly slug: string
  readonly title: string
  readonly description: string
  readonly scope: 'bundled' | 'shared' | 'seat'
  readonly ownerSeatId?: string | undefined
  readonly tiers?: readonly CabinetPresetId[] | undefined
  readonly requiresTools?: readonly string[] | undefined
  readonly modelInvocable?: boolean | undefined
  readonly userInvocable?: boolean | undefined
  readonly seats?: readonly string[] | undefined
  readonly body: string
  readonly hits: number
  readonly negativeCount: number
  readonly updatedAtMs?: number | undefined
  readonly relPath?: string | undefined
}

/** Shared wire DTO for a single verification row shown in the Source-Linked Reader. */
export interface DeliverableVerifyRowWire {
  readonly label: string
  readonly value: string
  readonly ok?: boolean | undefined
}

/** Shared wire DTO for the verification block returned by `GET /api/cabinet.deliverable`. */
export interface DeliverableVerificationWire {
  readonly header?: string | undefined
  readonly rows: readonly DeliverableVerifyRowWire[]
  readonly trust?: 'host-recomputed' | 'seat-declared' | undefined
  readonly trustReason?: string | undefined
  readonly receiptStale?: boolean | undefined
}

/** Shared refusal DTO mirroring `DeliverableReadError` in `core/verify/reader.ts`. */
export interface DeliverableReadErrorWire {
  readonly ok: false
  readonly reason: string
  readonly errorCode?: 'not_found' | 'escaped' | 'invalid' | 'unreadable' | undefined
}

/** Shared wire DTO for one item in `POST /api/cabinet.dream` `revert-run` results. */
export type DreamUndoItemWire =
  | {
    readonly ok: true
    readonly record: MemoryApplyRecord
    readonly sha256: string
    readonly text: string
  }
  | {
    readonly ok: false
    readonly status: 403 | 404 | 409 | 422 | 500
    readonly errorCode?: 'needs_attention' | undefined
    readonly record?: MemoryApplyRecord | undefined
    readonly beforeText?: string | undefined
    readonly currentText?: string | undefined
    readonly error: string
  }

/** Shared wire DTO for creating a routine via `POST /api/cabinet.routine`. */
export interface RoutineCreateInputWire {
  readonly id: string
  readonly title: string
  readonly description?: string | undefined
  readonly seatId?: string | undefined
  readonly trigger: RoutineTriggerKind
  readonly triggerLabel?: string | undefined
  readonly schedule?: RoutineScheduleSpec | undefined
  readonly prompt: string
  readonly enabled?: boolean | undefined
}

/** Shared wire DTO for optional user edits when confirming a growth proposal. */
export interface GrowthEditsWire {
  readonly title?: string | undefined
  readonly description?: string | undefined
  readonly body?: string | undefined
  readonly classification?: KnowledgeClassification | undefined
  readonly supersedeOld?: boolean | undefined
}

/** Shared wire DTO for a knowledge gap candidate returned by `kb-search`. */
export interface KnowledgeGapSummaryWire {
  readonly topic: string
  readonly count: number
  readonly source: 'marker' | 'zero-hit-search'
}

// 1. GET /api/cabinet.state
export interface CabinetStateResponse extends CabinetStateWireShape {
  readonly ok: true
}

// 2. POST /api/cabinet.seat
export interface SeatRotateRequest {
  readonly action: 'rotate'
  readonly seatId: string
  readonly expectedRevision?: number | undefined
}

export interface SeatCloneRequest {
  readonly action: 'clone'
  readonly sourceSeatId: string
  readonly id: string
  readonly displayName: string
  readonly expectedRevision?: number | undefined
  readonly roleSummary?: string | undefined
  readonly badge?: string | undefined
  readonly color?: string | undefined
  readonly autoConnectPrimary?: boolean | undefined
  readonly routing?: SeatRoutingContract | undefined
}

export interface SeatCreateRequest {
  readonly action: 'create'
  readonly id: string
  readonly displayName: string
  readonly preset: CabinetPresetId
  readonly clearance: ClearanceLevel
  readonly expectedRevision?: number | undefined
  readonly roleSummary?: string | undefined
  readonly canDispatch?: boolean | undefined
  readonly canConsult?: readonly string[] | undefined
  readonly skills?: readonly string[] | undefined
  readonly badge?: string | undefined
  readonly color?: string | undefined
  readonly autoConnectPrimary?: boolean | undefined
  readonly authorizedDirs?: readonly AuthorizedDir[] | undefined
  readonly capabilities?: SeatCapabilitiesSpec | undefined
  readonly knowledge?: readonly KnowledgeCollectionSpec[] | undefined
  readonly routing?: SeatRoutingContract | undefined
}

export interface SeatToggleDisabledRequest {
  readonly action: 'toggle-disabled'
  readonly seatId: string
  readonly expectedRevision?: number | undefined
}

export interface SeatUpdateRequest {
  readonly action: 'update'
  readonly seatId: string
  readonly expectedRevision?: number | undefined
  readonly displayName?: string | undefined
  readonly roleSummary?: string | undefined
  readonly preset?: CabinetPresetId | undefined
  readonly clearance?: ClearanceLevel | undefined
  readonly canDispatch?: boolean | undefined
  readonly canConsult?: readonly string[] | undefined
  readonly skills?: readonly string[] | undefined
  readonly badge?: string | undefined
  readonly color?: string | undefined
  readonly authorizedDirs?: readonly AuthorizedDir[] | undefined
  readonly capabilities?: SeatCapabilitiesSpec | undefined
  readonly knowledge?: readonly KnowledgeCollectionSpec[] | undefined
  readonly routing?: SeatRoutingContract | undefined
}

export type SeatRouteRequest =
  | SeatRotateRequest
  | SeatCloneRequest
  | SeatCreateRequest
  | SeatToggleDisabledRequest
  | SeatUpdateRequest

export interface SeatRotateSuccessResponse {
  readonly ok: true
  readonly outcome: SeatRotationOutcomeWire
  readonly manifest: CabinetManifest
}

export interface SeatMutationSuccessResponse {
  readonly ok: true
  readonly seat: SeatSpec | undefined
  readonly manifest: CabinetManifest
}

export interface SeatUpdateSuccessResponse extends SeatMutationSuccessResponse {
  readonly convergedDisableNativeTools?: readonly string[] | undefined
  readonly rotated?: boolean | undefined
  readonly outcome?: SeatRotationOutcomeWire | undefined
}

export interface SeatRouteSuccessByAction {
  readonly rotate: SeatRotateSuccessResponse
  readonly clone: SeatMutationSuccessResponse
  readonly create: SeatMutationSuccessResponse
  readonly 'toggle-disabled': SeatUpdateSuccessResponse
  readonly update: SeatUpdateSuccessResponse
}

export type SeatRouteSuccessResponse = SeatRouteSuccessByAction[SeatRouteRequest['action']]

// 3. POST /api/cabinet.seat-direct
export interface SeatDirectRequest {
  readonly seatId: string
}

export interface SeatDirectSuccessResponse {
  readonly ok: true
  readonly seatId: string
  readonly sessionId: string
  readonly manifest: CabinetManifest
}

// 4. POST /api/cabinet.desk
export type DeskRouteRequest =
  | { readonly action: 'validate'; readonly deskDir: string }
  | { readonly action: 'relocate'; readonly deskDir: string }

export type DeskValidateResponse = DeskPathValidation

export type DeskRelocateSuccessResponse =
  | {
    readonly ok: true
    readonly noop: true
    readonly deskDir: string
    readonly message: string
    readonly outcomes: readonly SeatRotationOutcomeWire[]
    readonly manifest: CabinetManifest
  }
  | {
    readonly ok: true
    readonly noop?: false | undefined
    readonly deskDir: string
    readonly warnings: readonly string[]
    readonly warningCodes?: readonly ('agents_md' | 'git_repo')[] | undefined
    readonly migration?: DeskMigrationSummaryWire | undefined
    readonly outcomes: readonly SeatRotationOutcomeWire[]
    readonly manifest: CabinetManifest
  }

export interface DeskRouteResponseByAction {
  readonly validate: DeskValidateResponse
  readonly relocate: DeskRelocateSuccessResponse | CabinetRouteErrorResponse
}

export type DeskRouteResponse = DeskValidateResponse | DeskRelocateSuccessResponse | CabinetRouteErrorResponse

// 5. GET/POST /api/cabinet.file
export interface FileGetQuery {
  readonly key: string
}

export interface FileGetSuccessResponse {
  readonly ok: true
  readonly key: string
  readonly content: string
  readonly sha256: string
}

export interface FilePostRequest {
  readonly key: string
  readonly content: string
  readonly expectedSha256?: string | undefined
}

export interface FilePostSuccessResponse {
  readonly ok: true
  readonly key: string
  readonly sha256: string
}

// 6. POST /api/cabinet.memory-item
export type MemoryItemRequest =
  | {
    readonly action: 'add'
    readonly targetFile: string
    readonly bullet: string
    readonly replaces?: string | undefined
    readonly expectedSha256?: string | undefined
  }
  | {
    readonly action: 'edit'
    readonly targetFile: string
    readonly targetLine: string
    readonly bullet: string
    readonly expectedSha256?: string | undefined
  }
  | {
    readonly action: 'delete'
    readonly targetFile: string
    readonly targetLine: string
    readonly expectedSha256?: string | undefined
  }
  | {
    readonly action: 'undo'
    readonly opId: string
  }

export interface MemoryItemMutationResult {
  readonly ok?: true | undefined
  readonly key?: string | undefined
  readonly changed?: boolean | undefined
  readonly content?: string | undefined
  readonly sha256?: string | undefined
  readonly record?: MemoryApplyRecord | undefined
  readonly memoryProposals?: readonly MemoryProposalRecord[] | undefined
  readonly memoryProposalHistory?: readonly MemoryProposalRecord[] | undefined
  readonly memoryProposalsError?: boolean | undefined
  readonly recentMemoryApplies?: readonly MemoryApplyRecord[] | undefined
  readonly conflicts?: readonly MemoryConflict[] | undefined
  readonly memoryBudget?: MemoryBudgetReport | undefined
}

export interface MemoryItemSuccessResponse extends MemoryItemMutationResult {
  readonly ok: true
  readonly key: string
  readonly content: string
  readonly sha256: string
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly memoryProposalHistory: readonly MemoryProposalRecord[]
  readonly memoryProposalsError: boolean
  readonly recentMemoryApplies: readonly MemoryApplyRecord[]
}

// 7. GET/POST /api/cabinet.dream
export interface DreamGetSuccessResponse extends DreamDetailsView {
  readonly ok: true
}

export type DreamPostRequest =
  | { readonly action: 'run'; readonly force?: boolean | undefined; readonly reason?: string | undefined }
  | { readonly action: 'cancel' }
  | { readonly action: 'dismiss-run'; readonly runId: string }
  | { readonly action: 'revert-run'; readonly runId: string }
  | {
    readonly action: 'resolve-attention'
    readonly opId: string
    readonly resolution: 'resolved_keep_current' | 'resolved_reapplied' | 'resolved_force_reverted'
  }
  | { readonly action: 'rebuild-index' }

export type DreamRunActionSuccessResponse =
  | {
    readonly ok: true
    readonly started: true
    readonly queued?: undefined
    readonly skipped?: undefined
    readonly runId: string
    readonly reason: string
    readonly status: DreamStatusSummary
  }
  | {
    readonly ok: true
    readonly queued: true
    readonly started?: undefined
    readonly skipped?: undefined
    readonly runId?: string | undefined
    readonly reason: string
    readonly status: DreamStatusSummary
  }
  | {
    readonly ok: true
    readonly skipped: true
    readonly started?: undefined
    readonly queued?: undefined
    readonly reason: string
    readonly status: DreamStatusSummary
  }

export interface DreamCancelSuccessResponse {
  readonly ok: true
  readonly cancelledRunId?: string | undefined
  readonly status: DreamStatusSummary
  readonly details: DreamDetailsView
}

export interface DreamDismissRunSuccessResponse {
  readonly ok: true
  readonly dismissedCount: number
  readonly status: DreamStatusSummary
  readonly details: DreamDetailsView
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly memoryProposalsError: boolean
}

export interface DreamRevertRunResponse {
  readonly ok: boolean
  readonly revertedCount: number
  readonly needsAttentionCount: number
  readonly results: readonly DreamUndoItemWire[]
  readonly status: DreamStatusSummary
  readonly details: DreamDetailsView
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly memoryProposalsError: boolean
}

export interface DreamResolveAttentionSuccessResponse {
  readonly ok: true
  readonly record: MemoryApplyRecord
  readonly status: DreamStatusSummary
  readonly details: DreamDetailsView
}

export interface DreamRebuildIndexSuccessResponse {
  readonly ok: true
  readonly state: DreamStateIndex
  readonly status: DreamStatusSummary
  readonly details: DreamDetailsView
}

export interface DreamPostResponseByAction {
  readonly run: DreamRunActionSuccessResponse
  readonly cancel: DreamCancelSuccessResponse
  readonly 'dismiss-run': DreamDismissRunSuccessResponse
  readonly 'revert-run': DreamRevertRunResponse
  readonly 'resolve-attention': DreamResolveAttentionSuccessResponse
  readonly 'rebuild-index': DreamRebuildIndexSuccessResponse
}

export type DreamPostResponse = DreamPostResponseByAction[DreamPostRequest['action']]

// 8. POST /api/cabinet.conflict
export interface ConflictRouteRequest {
  readonly id: string
  readonly resolution: 'keep_existing' | 'accept_proposed'
  readonly confirmUntrusted?: boolean | undefined
}

export interface ConflictRouteSuccessResponse {
  readonly ok: true
  readonly conflicts: readonly MemoryConflict[]
  readonly writtenFileKey?: string | undefined
  readonly applyRecord?: MemoryApplyRecord | undefined
  readonly recentMemoryApplies?: readonly MemoryApplyRecord[] | undefined
}

// 9. POST /api/cabinet.memory-proposal
export interface MemoryProposalRouteRequest {
  readonly id: string
  readonly action: 'confirm' | 'revert' | 'dismiss' | 'forget'
  readonly confirmUntrusted?: boolean | undefined
  readonly confirmConfidential?: boolean | undefined
}

export interface MemoryProposalRouteSuccessResponse {
  readonly ok: true
  readonly conflictQueued?: boolean | undefined
  readonly proposal: MemoryProposalRecord
  readonly conflict?: MemoryConflict | undefined
  readonly applyRecord?: MemoryApplyRecord | undefined
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly memoryProposalHistory?: readonly MemoryProposalRecord[] | undefined
  readonly memoryProposalsError: boolean
  readonly recentMemoryApplies?: readonly MemoryApplyRecord[] | undefined
}

// 10. POST /api/cabinet.growth
export type GrowthRouteRequest =
  | {
    readonly action: 'resolve'
    readonly id: string
    readonly decision: GrowthAction
    readonly edits?: GrowthEditsWire | undefined
    readonly confirmUntrusted?: boolean | undefined
    readonly confirmConfidential?: boolean | undefined
  }
  | {
    readonly action: 'ingest-deliverable'
    readonly actionUrl: string
    readonly scope?: 'shared' | 'seat' | undefined
    readonly collectionId?: string | undefined
    readonly classification?: KnowledgeClassification | undefined
    readonly supersedeOld?: boolean | undefined
    readonly confirm?: boolean | undefined
  }
  | {
    readonly action: 'distill-deliverable'
    readonly actionUrl: string
  }
  | {
    readonly action: 'ingest-inbox'
    readonly inboxId: string
    readonly scope?: 'shared' | 'seat' | undefined
    readonly targetSeatId?: string | undefined
    readonly collectionId?: string | undefined
    readonly classification?: KnowledgeClassification | undefined
    readonly supersedeOld?: boolean | undefined
  }
  | {
    readonly action: 'feedback'
    readonly kind: 'skills' | 'knowledge' | 'memories'
    readonly key: string
    readonly note?: string | undefined
  }
  | {
    readonly action: 'kb-search'
    readonly query: string
    readonly seatId?: string | undefined
    readonly collectionId?: string | undefined
  }
  | { readonly action: 'list-skills' }
  | {
    readonly action: 'save-skill'
    readonly slug: string
    readonly title: string
    readonly description: string
    readonly body: string
    readonly targetScope?: string | undefined
    readonly seats?: readonly string[] | undefined
    readonly tiers?: readonly CabinetPresetId[] | undefined
  }
  | {
    readonly action: 'toggle-golden'
    readonly dir: string
    readonly title?: string | undefined
    readonly seatId?: string | undefined
  }
  | { readonly action: 'export-skills' }

export interface GrowthProposalsPatch {
  readonly growthProposals: readonly GrowthProposalView[]
  readonly growthProposalsError: boolean
}

export interface GrowthRouteSuccessByAction {
  readonly resolve: GrowthProposalsPatch & {
    readonly ok: true
    readonly record: GrowthProposalView | undefined
  }
  readonly 'ingest-deliverable': GrowthProposalsPatch & {
    readonly ok: true
    readonly status: 'applied' | 'pending'
    readonly proposal: KnowledgeGrowthProposalRecord
  }
  readonly 'distill-deliverable': GrowthProposalsPatch & {
    readonly ok: true
    readonly proposal: GrowthProposalView | undefined
  }
  readonly 'ingest-inbox': GrowthProposalsPatch & {
    readonly ok: true
    readonly status: 'applied' | 'pending'
    readonly proposal: KnowledgeGrowthProposalRecord
    readonly inboxArrivals: readonly InboxArrivalSummary[]
  }
  readonly feedback: {
    readonly ok: true
    readonly telemetry: GrowthTelemetryStore
  }
  readonly 'kb-search': {
    readonly ok: true
    readonly backend: string
    readonly indexedFiles: number
    readonly hits: readonly KnowledgeSearchHit[]
    readonly gaps: readonly KnowledgeGapSummaryWire[]
  }
  readonly 'list-skills': {
    readonly ok: true
    readonly skills: readonly ListedCabinetSkillWire[]
    readonly telemetry: GrowthTelemetryStore
  }
  readonly 'save-skill': {
    readonly ok: true
    readonly skill: SkillGrowthProposalRecord
    readonly skills: readonly ListedCabinetSkillWire[]
  }
  readonly 'toggle-golden': {
    readonly ok: true
    readonly marked: boolean
    readonly telemetry: GrowthTelemetryStore
  }
  readonly 'export-skills': {
    readonly ok: true
    readonly markdown: string
  }
}

export type GrowthRouteSuccessResponse = GrowthRouteSuccessByAction[GrowthRouteRequest['action']]

// 11. POST /api/cabinet.inbox
export type InboxRouteRequest =
  | { readonly id: string; readonly action: 'dismiss' }
  | { readonly id: string; readonly action: 'dispatch'; readonly prompt?: string | undefined }

export interface InboxRouteSuccessByAction {
  readonly dismiss: {
    readonly ok: true
    readonly inboxArrivals: readonly InboxArrivalSummary[]
  }
  readonly dispatch: {
    readonly ok: true
    readonly sessionId?: string | undefined
    readonly seatId: string
    readonly routine?: RoutineSpec | undefined
    readonly relativePath: string
    readonly inboxArrivals: readonly InboxArrivalSummary[]
  }
}

export type InboxRouteSuccessResponse = InboxRouteSuccessByAction[InboxRouteRequest['action']]

// 12. POST /api/cabinet.dispatch
export type DispatchRouteRequest =
  | { readonly dispatchId: string; readonly action: 'dismiss' }
  | { readonly action: 'rehydrate' }

export interface DispatchRouteSuccessResponse {
  readonly ok: true
  readonly activeDispatches: readonly DispatchRecord[]
}

// 13. POST /api/cabinet.turn-intent
export interface TurnIntentRouteRequest {
  readonly sessionId: string
  readonly depthMode?: 'quick' | 'deep' | undefined
  readonly delegateSeatId?: string | null | undefined
}

export interface TurnIntentRouteSuccessResponse {
  readonly ok: true
  readonly sessionId: string
  readonly intent: SessionTurnIntentView
  readonly turnIntentBySession: Readonly<Record<string, SessionTurnIntentView>>
}

// 14. POST /api/cabinet.pin-memory
export interface PinMemoryRouteRequest {
  readonly sessionId: string
  readonly messageId?: string | undefined
  readonly text?: string | undefined
  readonly targetFile?: 'USER.md' | 'shared/MEMORY.md' | undefined
}

export interface PinMemoryRouteSuccessResponse {
  readonly ok: true
  readonly proposal: MemoryProposalRecord
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly memoryProposalsError: boolean
}

// 15. POST /api/cabinet.routine
export type RoutineRouteRequest =
  | { readonly action: 'create'; readonly routine?: RoutineCreateInputWire | undefined }
  | (RoutineCreateInputWire & { readonly action: 'create' })
  | { readonly action: 'update'; readonly id: string; readonly routine: Partial<Omit<RoutineCreateInputWire, 'id'>> }
  | { readonly action: 'toggle'; readonly id: string; readonly enabled: boolean }
  | { readonly action: 'run'; readonly id: string }
  | { readonly action: 'delete'; readonly id: string }

export interface RoutineRouteSuccessByAction {
  readonly create: {
    readonly ok: true
    readonly routine: RoutineSpec
    readonly routines: readonly RoutineSpec[]
  }
  readonly update: {
    readonly ok: true
    readonly routine: RoutineSpec
    readonly routines: readonly RoutineSpec[]
  }
  readonly toggle: {
    readonly ok: true
    readonly routine: RoutineSpec
    readonly routines: readonly RoutineSpec[]
  }
  readonly run: {
    readonly ok: true
    readonly routine: RoutineSpec
    readonly sessionId?: string | undefined
    readonly seatId: string
    readonly skipped?: boolean | undefined
    readonly notice?: string | undefined
    readonly routines: readonly RoutineSpec[]
  }
  readonly delete: {
    readonly ok: true
    readonly deletedId: string
    readonly routines: readonly RoutineSpec[]
  }
}

export type RoutineRouteSuccessResponse = RoutineRouteSuccessByAction[RoutineRouteRequest['action']]

// 16. POST /api/cabinet.matter
export type MatterRouteRequest =
  | {
    readonly action: 'create'
    readonly title: string
    readonly brief: string
    readonly originSessionId?: string | undefined
    readonly initialSeat?: string | undefined
    readonly initialTaskTitle?: string | undefined
  }
  | { readonly action: 'close-and-archive'; readonly matterId: string }
  | { readonly action: 'reopen'; readonly matterId: string }
  | { readonly action: 'seen'; readonly matterId: string }
  | { readonly action: 'reconcile' }
  | { readonly action: 'rehydrate' }
  | {
    readonly action: 'answer-pending'
    readonly matterId: string
    readonly itemId?: string | undefined
    readonly answer?: string | undefined
    /** Batch of typed answers keyed by pending-item id; unanswered items use the default plan. */
    readonly answers?: Readonly<Record<string, string>> | undefined
  }

export interface MatterRouteSuccessByAction {
  readonly create: {
    readonly ok: true
    readonly matter: MatterRecord
    readonly matters: readonly MatterRecord[]
  }
  readonly 'close-and-archive': {
    readonly ok: true
    readonly matter: MatterRecord
    readonly matters: readonly MatterRecord[]
  }
  readonly reopen: {
    readonly ok: true
    readonly matter: MatterRecord
    readonly matters: readonly MatterRecord[]
  }
  readonly seen: {
    readonly ok: true
    readonly matter: MatterRecord
    readonly matters: readonly MatterRecord[]
  }
  readonly reconcile: {
    readonly ok: true
    readonly changed: number
    readonly matters: readonly MatterRecord[]
  }
  readonly rehydrate: {
    readonly ok: true
    readonly count: number
    readonly matters: readonly MatterRecord[]
  }
  readonly 'answer-pending': {
    readonly ok: true
    readonly matter: MatterRecord
    readonly matters: readonly MatterRecord[]
  }
}

export type MatterRouteSuccessResponse = MatterRouteSuccessByAction[MatterRouteRequest['action']]

// 17. POST /api/cabinet.commitments
export type CommitmentsRouteRequest =
  | { readonly action: 'postpone'; readonly id: string; readonly days?: number | undefined }
  | { readonly action: 'cancel'; readonly id: string }
  | { readonly action: 'edit'; readonly id: string; readonly text: string }

export interface CommitmentsRouteSuccessResponse {
  readonly ok: true
  readonly commitments: readonly CommitmentEntryWire[]
}

// 18. GET /api/cabinet.deliverable
export interface DeliverableGetQuery {
  readonly dir: string
  readonly file?: string | undefined
}

export interface DeliverableGetSuccessResponse {
  readonly ok: true
  readonly bundle: DeliverableBundleView
  readonly attribution?: CabinetDeliverableAttribution | undefined
  readonly scriptFile?: string | undefined
  readonly scriptContent?: string | undefined
  readonly verification?: DeliverableVerificationWire | undefined
}

export type DeliverableGetResponse = DeliverableGetSuccessResponse | DeliverableReadErrorWire

// 19. GET /api/cabinet.source
export interface SourceGetQuery {
  readonly target: string
  readonly dir?: string | undefined
}

export type SourceGetResponse = DeliverableFileView | DeliverableReadErrorWire

/** Master compile-time map binding all 19 `/api/cabinet.*` paths to their wire contracts. */
export interface CabinetRoutesContract {
  readonly '/api/cabinet.state': {
    readonly get: { readonly response: CabinetStateResponse }
  }
  readonly '/api/cabinet.seat': {
    readonly post: { readonly request: SeatRouteRequest; readonly response: SeatRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.seat-direct': {
    readonly post: { readonly request: SeatDirectRequest; readonly response: SeatDirectSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.desk': {
    readonly post: { readonly request: DeskRouteRequest; readonly response: DeskRouteResponse }
  }
  readonly '/api/cabinet.file': {
    readonly get: { readonly query: FileGetQuery; readonly response: FileGetSuccessResponse | CabinetRouteErrorResponse }
    readonly post: { readonly request: FilePostRequest; readonly response: FilePostSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.memory-item': {
    readonly post: { readonly request: MemoryItemRequest; readonly response: MemoryItemSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.dream': {
    readonly get: { readonly response: DreamGetSuccessResponse | CabinetRouteErrorResponse }
    readonly post: { readonly request: DreamPostRequest; readonly response: DreamPostResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.conflict': {
    readonly post: { readonly request: ConflictRouteRequest; readonly response: ConflictRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.memory-proposal': {
    readonly post: {
      readonly request: MemoryProposalRouteRequest
      readonly response: MemoryProposalRouteSuccessResponse | CabinetRouteErrorResponse
    }
  }
  readonly '/api/cabinet.growth': {
    readonly post: { readonly request: GrowthRouteRequest; readonly response: GrowthRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.inbox': {
    readonly post: { readonly request: InboxRouteRequest; readonly response: InboxRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.dispatch': {
    readonly post: { readonly request: DispatchRouteRequest; readonly response: DispatchRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.turn-intent': {
    readonly post: {
      readonly request: TurnIntentRouteRequest
      readonly response: TurnIntentRouteSuccessResponse | CabinetRouteErrorResponse
    }
  }
  readonly '/api/cabinet.pin-memory': {
    readonly post: { readonly request: PinMemoryRouteRequest; readonly response: PinMemoryRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.routine': {
    readonly post: { readonly request: RoutineRouteRequest; readonly response: RoutineRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.matter': {
    readonly post: { readonly request: MatterRouteRequest; readonly response: MatterRouteSuccessResponse | CabinetRouteErrorResponse }
  }
  readonly '/api/cabinet.commitments': {
    readonly post: {
      readonly request: CommitmentsRouteRequest
      readonly response: CommitmentsRouteSuccessResponse | CabinetRouteErrorResponse
    }
  }
  readonly '/api/cabinet.deliverable': {
    readonly get: { readonly query: DeliverableGetQuery; readonly response: DeliverableGetResponse }
  }
  readonly '/api/cabinet.source': {
    readonly get: { readonly query: SourceGetQuery; readonly response: SourceGetResponse }
  }
}
