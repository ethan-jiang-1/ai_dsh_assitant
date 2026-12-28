/**
 * Zero-Node shared domain types barrel (`src/core/types`).
 *
 * Single source of truth consumed by browser `src/client/` (`import type ... from 'src/core/types'`)
 * under `tsconfig.client.json` (`types: []`, zero `@types/node`) as well as Node modules in
 * `src/core` and `dsh-smart-assistant`.
 *
 * @module src/core/types
 */
import type {
  CabinetPresetId,
  KnowledgeClassification,
  KnowledgeScope,
  KnowledgeTrust,
} from './roster/types.ts'

export type {
  ToolCatalogEntry,
  ToolLayerKind,
  ToolPolicyTag,
} from './ifc/tool-catalog.ts'
export type {
  CompanionToolPolicySource,
  ResolvedToolPolicyEntry,
  ResolvedToolPolicyTaint,
  SeatToolPolicyTarget,
  ToolPolicyDecision,
  ToolPolicyRisk,
  ToolPolicyRuleInput,
  ToolPolicySnapshot,
  ToolPolicySourceKind,
  ToolPolicyTaintSpec,
} from './ifc/tool-policy.ts'
export type {
  AuthorizedDir,
  CabinetManifest,
  CabinetPresetId,
  ClearanceLevel,
  CloneSeatOverrides,
  DeskForbiddenReason,
  DeskPathValidation,
  KnowledgeClassification,
  KnowledgeCollectionSpec,
  KnowledgeScope,
  KnowledgeTrust,
  RecommendedIntegrationSpec,
  SeatCapabilitiesSpec,
  SeatModelProfileSpec,
  SeatReasoningEffort,
  SeatRoutingContract,
  SeatSkillsCapabilitySpec,
  SeatSpec,
  SeatStarterSpec,
  SeatToolsCapabilitySpec,
} from './roster/types.ts'

export type ConflictResolution = 'pending' | 'keep_existing' | 'accept_proposed'

export interface MemoryConflict {
  readonly id: string
  readonly targetFile: string
  readonly existingClaim: string
  readonly proposedClaim: string
  readonly sourceSessionId: string
  readonly untrusted: boolean
  readonly detectedAt: string
  readonly status: ConflictResolution
  readonly resolvedAt?: string
}

export type MemoryProposalTarget = 'USER.md' | 'shared/MEMORY.md'

export type MemoryAttentionLevel = 'decision' | 'optional'

/**
 * `user-explicit` — the bullet IS the principal's verbatim words (BUG-112: only this qualifies).
 * `reflection` — background consolidation derived from direct human utterances.
 * `model-synthesis` — the principal said something, the assistant generalised a standing rule.
 */
export type MemoryProposalOrigin = 'user-explicit' | 'reflection' | 'model-synthesis'
export type MemoryProposalStatus = 'pending' | 'applied' | 'reverted' | 'dismissed' | 'superseded'
export type MemoryProposalSourceKind = 'user_chat' | 'pin' | 'reflection' | 'dream' | 'manual_edit'
export type MemoryProposalOperation = 'append' | 'rewrite' | 'merge' | 'delete'

export interface MemoryProposalRecord {
  readonly id: string
  readonly targetFile: MemoryProposalTarget
  readonly bullet: string
  readonly origin: MemoryProposalOrigin
  readonly untrustedContext: boolean
  /** True when the proposing session held `confidentialRead` taint (BUG-680). */
  readonly confidentialContext?: boolean
  readonly status: MemoryProposalStatus
  readonly createdAt: string
  readonly sessionId: string
  /** Attention bucket separating primary decisions from silent DREAM optional suggestions. */
  readonly attention?: MemoryAttentionLevel
  /** Deterministic idempotency key (`dk-...`) preventing duplicate publish across restarts. */
  readonly opKey?: string
  /** Originating DREAM run identifier when queued by cross-session consolidation. */
  readonly dreamRunId?: string
  /** Fine-grained provenance kind (`manual_edit` marks principal edits made in the panel/chat). */
  readonly sourceKind?: MemoryProposalSourceKind
  /** Timestamp of the latest manual edit by the principal. */
  readonly editedAt?: string
  /** Operation kind when queued by DREAM (`append` / `rewrite` / `merge` / `delete`). */
  readonly operation?: MemoryProposalOperation
  /** Exact target disk lines to replace or remove when applying a DREAM rewrite/merge/delete. */
  readonly targetLines?: readonly string[]
  /** Grounded source snippets backing a DREAM consolidation proposal. */
  readonly evidence?: readonly string[]
  /** Verbatim principal words this memory rests on (BUG-112 provenance). */
  readonly sourceQuote?: string
  /** The part the assistant derived on its own, separable from the quote. */
  readonly synthesis?: string
  /** Where the rule applies (`全员沟通` / `研发预算` …). */
  readonly scope?: string
  /** 0–1 self-reported confidence; assumption-like memories also carry `reviewTrigger`. */
  readonly confidence?: number
  /** When this should be re-examined (e.g. `下季度预算复核时`). */
  readonly reviewTrigger?: string
  /** Optional substring/heading target to replace an existing bullet in-place instead of appending. */
  readonly replaces?: string
  /** Original bullet line overwritten during in-place supersede, restored verbatim on 1-click Undo. */
  readonly previousLine?: string
}

export type GrowthProposalKind = 'skill' | 'knowledge' | 'rule' | 'prune'

export type GrowthProposalOrigin =
  | 'user-explicit'
  | 'deliverable-distill'
  | 'correction-distill'
  | 'sleep-escalation'
  | 'sleep-patch'
  | 'sleep-prune'
  | 'sleep-align'

export type GrowthProposalStatus = 'pending' | 'applied' | 'dismissed' | 'reverted' | 'superseded'

/** A lifecycle action the server FSM can execute on a proposal (`allowedGrowthActions` owns the rule). */
export type GrowthAction = 'confirm' | 'dismiss' | 'revert'

/**
 * A proposal as served to the client: the persisted record plus the lifecycle actions the server will
 * actually accept. The browser renders buttons from this (it may not import core runtime code), so a
 * `409`-only action can never be shown — the same reason `allowedGrowthActions` exists.
 */
export type GrowthProposalView = GrowthProposalRecord & {
  /**
   * Actions the server will accept. Optional only so a browser can tolerate a payload produced by a
   * host that predates the field (the panel then renders no lifecycle button); the current host
   * always fills it via `toGrowthProposalViews`.
   */
  readonly allowedActions?: readonly GrowthAction[]
}

export interface GrowthProposalBase {
  readonly id: string
  readonly origin: GrowthProposalOrigin
  readonly status: GrowthProposalStatus
  readonly createdAt: string
  readonly resolvedAt?: string
  readonly sessionId?: string
  /** Attention bucket separating primary decisions from silent DREAM optional suggestions. */
  readonly attention?: MemoryAttentionLevel
  /** Deterministic idempotency key preventing duplicate publish across restarts. */
  readonly opKey?: string
  /** Originating DREAM run identifier when queued by cross-session consolidation. */
  readonly dreamRunId?: string
  /** Target seat id, or `'shared'` for cabinet-wide shared skills/knowledge. */
  readonly targetScope: string
  readonly title: string
  readonly summary: string
  readonly untrustedContext: boolean
  readonly confidentialContext?: boolean
  readonly evidence?: readonly string[]
}

export interface SkillGrowthProposalRecord extends GrowthProposalBase {
  readonly kind: 'skill'
  readonly skillSlug?: string
  readonly skillDescription?: string
  readonly skillBody?: string
  readonly skillMode?: 'create' | 'patch'
  readonly patchFailureMode?: string
  readonly targetTiers?: readonly CabinetPresetId[]
  readonly targetSeats?: readonly string[]
  readonly previousContent?: string
  readonly writtenRelPath?: string
}

export interface KnowledgeGrowthProposalRecord extends GrowthProposalBase {
  readonly kind: 'knowledge'
  readonly sourceFileName?: string
  readonly sourceKind?: 'attachment' | 'inbox' | 'deliverable'
  readonly sourceRef?: string
  /** Filesystem-ish source coordinate kept through pending → confirm (BUG-785). */
  readonly sourceCoordinate?: string
  /** Collection id the document will be filed under once applied (BUG-661). */
  readonly targetCollectionId?: string
  readonly classification?: KnowledgeClassification
  readonly trust?: KnowledgeTrust
  readonly supersededRelPath?: string
  readonly archivedRelPath?: string
  /** Creation-time `supersedeOld` choice kept through pending → confirm (BUG-882). */
  readonly supersedeOld?: boolean
  readonly chunkCount?: number
  readonly tocCount?: number
  readonly readabilityWarning?: string
  readonly writtenRelPath?: string
}

export interface RuleGrowthProposalRecord extends GrowthProposalBase {
  readonly kind: 'rule'
  readonly targetFile?: string
  readonly lineText?: string
  readonly writtenRelPath?: string
  readonly previousContent?: string
  /** Normalized bullet persisted by an applied rule proposal for line-level revert (`BUG-650`). */
  readonly appliedBullet?: string
  /** Original bullet line replaced in-place when applying a rule proposal (`BUG-650`). */
  readonly previousLine?: string
  /** True when the rule bullet was already present and apply made no disk change (`BUG-703`). */
  readonly appliedNoop?: boolean
}

export interface PruneGrowthProposalRecord extends GrowthProposalBase {
  readonly kind: 'prune'
  readonly targetFile?: string
  readonly lineText?: string
  readonly skillSlug?: string
  readonly previousLine?: string
  readonly writtenRelPath?: string
  readonly previousContent?: string
}

/**
 * Discriminated union over all known growth proposal variants (`kind`).
 * Persisted forward-compatible unknown kinds remain loadable and dismiss-only at the JSON/lifecycle boundary
 * (`isGrowthProposalRecord` / `allowedGrowthActions`, `docs/contracts/data-model.md`).
 */
export type GrowthProposalRecord =
  | SkillGrowthProposalRecord
  | KnowledgeGrowthProposalRecord
  | RuleGrowthProposalRecord
  | PruneGrowthProposalRecord

export interface TelemetryCounter {
  readonly hits: number
  readonly lastHitAt?: string
  readonly negativeCount: number
  readonly lastNegativeAt?: string
  readonly lastNote?: string
}

export interface GoldenDeliverableEntry {
  readonly dir: string
  readonly title: string
  readonly seatId?: string
  readonly markedAt: string
}

export interface KnowledgeGapEntry {
  readonly topic: string
  readonly count: number
  readonly lastSeenAt: string
  readonly seatId?: string
}

export interface GrowthTelemetryStore {
  readonly schemaVersion: 1
  readonly skills: Readonly<Record<string, TelemetryCounter>>
  readonly knowledge: Readonly<Record<string, TelemetryCounter>>
  readonly memories: Readonly<Record<string, TelemetryCounter>>
  readonly goldenDeliverables: readonly GoldenDeliverableEntry[]
  readonly knowledgeGaps: readonly KnowledgeGapEntry[]
}

export interface IfcAuditEntry {
  readonly timestamp: string
  readonly kind:
    | 'hard-deny'
    | 'ifc-transfer'
    | 'tool-policy-ask'
    | 'write-auto-approved'
    | 'write-budget-ask'
    | 'write-budget-overflow-allowed'
    | 'memory-conflict'
  readonly seatId: string
  readonly sessionId: string
  readonly toolName: string
  readonly outcome: 'denied' | 'asked' | 'allowed-once' | 'allowed-clean-query' | 'rejected' | 'frozen'
  readonly payloadHash?: string
  readonly detail: string
}

/** One runtime-resolved knowledge collection visible to a seat. */
export interface ResolvedKnowledgeCollection {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly scope: KnowledgeScope
  /** Display path (relative under `<cabinetHome>` for shared/seat, or mount path). */
  readonly path: string
  /** Canonical absolute root directory on disk. */
  readonly rootPath: string
  readonly classification: KnowledgeClassification
  readonly trust: KnowledgeTrust
  /**
   * Canonical absolute paths of individual documents whose own trust is `external-untrusted` even
   * though the collection is curated (BUG-660). Ingesting one external note must not demote the
   * curated handbook that shares its directory, so trust is resolved PER DOCUMENT here.
   */
  readonly untrustedFiles: readonly string[]
  /**
   * Canonical roots of nested collections inside this collection root (BUG-677): enumeration and
   * path matching must not attribute their files to this (possibly less classified) parent.
   */
  readonly excludedRoots?: readonly string[]
  readonly readOnly: boolean
  readonly docCount: number
  readonly source: 'pack' | 'seat' | 'discovered' | 'topics'
}

export interface KnowledgeSearchHit {
  readonly collectionId: string
  readonly collectionTitle: string
  readonly relativePath: string
  readonly absolutePath: string
  readonly format: string
  readonly sectionPath?: string
  readonly lineStart: number
  readonly lineEnd: number
  readonly snippet: string
  readonly score: number
  readonly classification: KnowledgeClassification
  readonly trust: KnowledgeTrust
}

export type DispatchStatus = 'queued' | 'running' | 'waiting_approval' | 'done' | 'interrupted' | 'error'

export interface DispatchStep {
  readonly label: string
  readonly status: 'done' | 'running' | 'warn'
  readonly at: string
}

export interface DispatchRecord {
  readonly dispatchId: string
  readonly fromSeatId: string
  readonly fromSessionId: string
  readonly toSeatId: string
  readonly toDisplayName: string
  readonly toSessionId?: string
  readonly toPreset?: CabinetPresetId
  readonly title: string
  readonly status: DispatchStatus
  readonly queuedAt: string
  readonly startedAt?: string
  readonly finishedAt?: string
  readonly reason?: string
  readonly replyPreview?: string
  readonly taintProvenance?: 'local-trusted' | 'web-tainted'
  readonly deliverableDir?: string
  /** Host-verified arithmetic receipt content SHA-256 captured from `verify_deliverable` (M2-A). */
  readonly verificationReceiptSha256?: string
  readonly steps?: readonly DispatchStep[]
  readonly matterId?: string
  readonly executionMode?: 'subagent' | 'root-session'
  readonly childSessionId?: string
}

/**
 * `draft` — the file declares itself a draft; `review` — awaiting principal review;
 * `confirmed` — final/confirmed (default for backward compatibility when omitted).
 */
export type DeliverableContractState = 'draft' | 'review' | 'confirmed'

/**
 * Matter lifecycle: `active` (dispatch running) -> `waiting_approval` -> `pending_confirm` ->
 * `turned` -> `delivered` -> `archived`.
 */
export type MatterStatus = 'active' | 'waiting_approval' | 'pending_confirm' | 'turned' | 'delivered' | 'archived'

/** One decision / backfill item a matter is waiting on the principal for (BUG-110). */
export interface MatterPendingItem {
  readonly id: string
  readonly label: string
  /** Where the item was read from (`deliverable` / `reply`). */
  readonly source: string
}

export interface MatterRecord {
  readonly matterId: string
  readonly title: string
  readonly summary?: string
  readonly originSessionId: string
  readonly sessionId: string
  readonly status: MatterStatus
  readonly createdAt: string
  readonly updatedAt: string
  readonly linkedDispatchIds: readonly string[]
  readonly deliverableDirs: readonly string[]
  /** Self-declared contract state of the deliverables on disk (BUG-109). */
  readonly deliverableState?: DeliverableContractState
  /** Structured items the principal still has to decide / backfill (BUG-110). */
  readonly pendingItems?: readonly MatterPendingItem[]
  /** Maps specialist `seatId -> childSessionId` for same-matter continuable subagent reuse. */
  readonly specialistChildren?: Readonly<Record<string, string>>
  /** Last assistant reply time in the matter thread (drives the Lobby unread badge, BUG-097). */
  readonly lastReplyAt?: string
  /** Last time the principal viewed this matter thread (`lastReplyAt > lastSeenAt` = unread). */
  readonly lastSeenAt?: string
  /** Last time the principal answered pending decisions on this matter (BUG-185). */
  readonly pendingAnsweredAt?: string
  /** True while the thread's latest assistant turn ended on a pending `ask_user_question` (BUG-097). */
  readonly pendingQuestion?: boolean
  /** Status immediately before archiving so `reopenMatter` restores delivered vs turned accurately (BUG-222). */
  readonly archivedFromStatus?: Exclude<MatterStatus, 'archived'>
}

export type RoutineTriggerKind = 'schedule' | 'desk-inbox' | 'manual'

export type RoutineScheduleSpec =
  | { readonly kind: 'daily'; readonly time: string; readonly timeZone?: string }
  | { readonly kind: 'weekly'; readonly time: string; readonly weekdays: readonly number[]; readonly timeZone?: string }
  | { readonly kind: 'cron'; readonly expression: string; readonly timeZone?: string }

/** Why a routine fired this time (BUG-114): manual trial, an inbox file, or a schedule hit. */
export interface RoutineTriggerRecord {
  readonly kind: RoutineTriggerKind
  readonly reason: string
  readonly at: string
  readonly files?: readonly string[]
}

export interface RoutineSpec {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly trigger: RoutineTriggerKind
  readonly triggerLabel: string
  readonly schedule?: RoutineScheduleSpec
  readonly seatId?: string
  readonly prompt: string
  readonly enabled: boolean
  readonly scheduleId?: string
  readonly lastRunAt?: string
  readonly lastStatus?: 'ok' | 'running' | 'error'
  readonly lastSummary?: string
  /** Where this routine came from: the chat that created it, with the verbatim ask (BUG-114). */
  readonly sourceSessionId?: string
  readonly sourceQuote?: string
  /** Structured reason for the latest run. */
  readonly lastTrigger?: RoutineTriggerRecord
}

/** One figure a delivery claims. */
export interface Figure {
  readonly label: string
  readonly value: number
  readonly script: string
}

/** A claimed total over a set of figures. */
export interface FigureTotal {
  readonly label: string
  readonly over: readonly string[]
  readonly value: number
  readonly script: string
}

/** Read-only summary of a prepared deliverable bundle under `<workspace>/deliverables/<folder>`. */
export interface DeliverableBundleView {
  readonly ok: true
  readonly dir: string
  readonly files: readonly string[]
  readonly primaryFile: string
  readonly primaryContent: string
  /** True when `primaryContent` was cut at the preview character cap. */
  readonly truncated?: boolean
  readonly readmeContent?: string
  readonly citations: readonly string[]
}

/** Read-only single file content inside a bundle or cited workspace source. */
export interface DeliverableFileView {
  readonly ok: true
  readonly path: string
  readonly content: string
  readonly truncated: boolean
  readonly startLine?: number
  readonly highlightLines?: readonly [number, number]
}

export type DreamTriggerKind = 'startup' | 'idle' | 'manual' | 'external'
export type DreamRunStatus = 'running' | 'interrupted' | 'completed' | 'empty' | 'failed'
export type DreamRunStage = 'gather' | 'model' | 'validate' | 'publish' | 'done'
export type DreamErrorCode =
  | 'MODEL_UNAVAILABLE'
  | 'MODEL_FAILED'
  | 'INVALID_OUTPUT'
  | 'LEASE_LOST'
  | 'ABORTED'
  | 'INDEX_CORRUPT'
  | 'DUPLICATE_ACTIVE_RUN'
  | 'INTERNAL_ERROR'

/** Coalesced pending DREAM consolidation request persisted in `shared/dream/state.json`. */
export interface DreamPendingRequest {
  readonly requestId: string
  readonly requestedAt: string
  readonly trigger: DreamTriggerKind
  readonly reason?: string
  /** Manual "Organize now" force survives queueing across an active run. */
  readonly force?: boolean
  readonly lastAttemptAt?: string
  readonly attempts?: number
}

/** Per-fiber lease preventing stale HMR fibers from committing DREAM results. */
export interface DreamLease {
  readonly owner: string
  readonly generation: number
  readonly expiresAt: string
}

/** Terminal summary attached to a completed or empty DREAM run. */
export interface DreamRunResult {
  readonly degraded: boolean
  readonly autoCleanedCount: number
  readonly memoryProposalIds: readonly string[]
  readonly growthProposalIds: readonly string[]
  readonly conflictIds: readonly string[]
  readonly reason?: string
}

/** Authoritative persisted record for a single DREAM consolidation run (`shared/dream/runs/<runId>.json`). */
export interface DreamRunRecord {
  readonly version: 1
  readonly runId: string
  readonly requestId?: string
  readonly trigger: DreamTriggerKind
  readonly status: DreamRunStatus
  readonly stage: DreamRunStage
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt?: string
  readonly attempts: { readonly model: number; readonly restart: number }
  readonly lease: DreamLease
  readonly sourceFingerprint: string
  readonly checkpoint?: string
  readonly result?: DreamRunResult
  readonly error?: { readonly code: DreamErrorCode; readonly message: string }
}

/** Small scheduling index persisted at `shared/dream/state.json`. */
export interface DreamStateIndex {
  readonly version: 1
  readonly pendingRequest?: DreamPendingRequest
  readonly activeRunId?: string
  readonly lastDeepRunAt?: string
  readonly lastSourceFingerprint?: string
  readonly generation: number
  readonly updatedAt: string
}

/** Line-level inverse patch supporting 30-day out-of-order Undo (`removedLines` / `insertedLines`). */
export interface MemoryLinePatch {
  readonly insertedLines: readonly string[]
  readonly removedLines: readonly string[]
}

export type MemoryWriteSourceKind = 'dream_apply' | 'auto_clean' | 'manual_edit' | 'conflict_resolve'
export type MemoryApplyStatus =
  | 'intent'
  | 'committed'
  | 'reverted'
  | 'needs_attention'
  | 'resolved_keep_current'
  | 'resolved_reapplied'
  | 'resolved_force_reverted'

/** Unified MemoryWriteFacade operation ledger (`shared/dream/applies/<opId>.json`). */
export interface MemoryApplyRecord {
  readonly version: 1
  readonly opId: string
  readonly proposalId?: string
  readonly conflictId?: string
  readonly dreamRunId?: string
  readonly opKey?: string
  readonly sourceKind: MemoryWriteSourceKind
  readonly targetFile: string
  readonly status: MemoryApplyStatus
  readonly beforeHash: string
  readonly afterHash: string
  readonly beforeSnapshot: string
  readonly linePatch: MemoryLinePatch
  readonly summary?: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly lastError?: string
}

/** Cooldown entry suppressing a dismissed or reverted DREAM `opKey` for 90 days. */
export interface DreamSuppressionEntry {
  readonly opKey: string
  readonly reason: 'dismissed' | 'reverted'
  readonly createdAt: string
  readonly expiresAt: string
}

/** Trim-bounded audit journal record in `shared/dream/journal.jsonl`. */
export interface DreamJournalEntry {
  readonly timestamp: string
  readonly kind: string
  readonly runId?: string
  readonly opId?: string
  readonly targetFile?: string
  readonly detail: string
}

/** Budget pressure status for one hot-injected Markdown file aligned with `snapshot.ts`. */
export interface MemoryFileBudgetStatus {
  readonly file: 'USER.md' | 'shared/MEMORY.md'
  readonly chars: number
  readonly limitChars: number
  readonly pressureChars: number
  readonly lines: number
  readonly maxLines: number
  readonly pressure: boolean
  readonly exceeded: boolean
  readonly truncatedBulletCount: number
}

/** Combined prompt-carry budget report for `USER.md` and `shared/MEMORY.md`. */
export interface MemoryBudgetReport {
  readonly user: MemoryFileBudgetStatus
  readonly shared: MemoryFileBudgetStatus
  readonly anyPressure: boolean
  readonly anyExceeded: boolean
}

/** Side-by-side detail surfaced in Organize & Recovery when a write/undo hits external modification. */
export interface DreamNeedsAttentionView {
  readonly record: MemoryApplyRecord
  readonly beforeText?: string
  readonly currentText?: string
}

/** Compact DREAM status snapshot projected inside `/api/cabinet.state`. */
export interface DreamStatusSummary {
  readonly indexCorrupt: boolean
  readonly indexCorruptReason?: string
  readonly running: boolean
  readonly activeRun?: DreamRunRecord
  readonly pendingRequest?: DreamPendingRequest
  readonly lastDeepRunAt?: string
  readonly lastRun?: DreamRunRecord
  readonly needsAttentionCount: number
  readonly optionalMemoryCount: number
  readonly optionalGrowthCount: number
}

/** Full payload served by `GET /api/cabinet.dream` for the secondary Organize & Recovery panel. */
export interface DreamDetailsView {
  readonly status: DreamStatusSummary
  readonly runs: readonly DreamRunRecord[]
  readonly recentApplies: readonly MemoryApplyRecord[]
  readonly needsAttention: readonly DreamNeedsAttentionView[]
  readonly budget: MemoryBudgetReport
  readonly journal: readonly DreamJournalEntry[]
}
