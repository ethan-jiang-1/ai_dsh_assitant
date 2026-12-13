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

/**
 * `user-explicit` — the bullet IS the principal's verbatim words (BUG-112: only this qualifies).
 * `reflection` — background consolidation derived from direct human utterances.
 * `model-synthesis` — the principal said something, the assistant generalised a standing rule.
 */
export type MemoryProposalOrigin = 'user-explicit' | 'reflection' | 'model-synthesis'
export type MemoryProposalStatus = 'pending' | 'applied' | 'reverted' | 'dismissed'

export interface MemoryProposalRecord {
  readonly id: string
  readonly targetFile: MemoryProposalTarget
  readonly bullet: string
  readonly origin: MemoryProposalOrigin
  readonly untrustedContext: boolean
  readonly status: MemoryProposalStatus
  readonly createdAt: string
  readonly sessionId: string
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

export type GrowthProposalStatus = 'pending' | 'applied' | 'dismissed' | 'reverted'

/** A lifecycle action the server FSM can execute on a proposal (`allowedGrowthActions` owns the rule). */
export type GrowthAction = 'confirm' | 'dismiss' | 'revert'

/**
 * A proposal as served to the client: the persisted record plus the lifecycle actions the server will
 * actually accept. The browser renders buttons from this (it may not import core runtime code), so a
 * `409`-only action can never be shown — the same reason `allowedGrowthActions` exists.
 */
export interface GrowthProposalView extends GrowthProposalRecord {
  /**
   * Actions the server will accept. Optional only so a browser can tolerate a payload produced by a
   * host that predates the field (the panel then renders no lifecycle button); the current host
   * always fills it via `toGrowthProposalViews`.
   */
  readonly allowedActions?: readonly GrowthAction[]
}

export interface GrowthProposalRecord {
  readonly id: string
  readonly kind: GrowthProposalKind
  readonly origin: GrowthProposalOrigin
  readonly status: GrowthProposalStatus
  readonly createdAt: string
  readonly resolvedAt?: string
  readonly sessionId?: string
  /** Target seat id, or `'shared'` for cabinet-wide shared skills/knowledge. */
  readonly targetScope: string
  readonly title: string
  readonly summary: string
  readonly untrustedContext: boolean
  readonly confidentialContext?: boolean
  readonly evidence?: readonly string[]
  // Skill fields
  readonly skillSlug?: string
  readonly skillDescription?: string
  readonly skillBody?: string
  readonly skillMode?: 'create' | 'patch'
  readonly patchFailureMode?: string
  readonly targetTiers?: readonly CabinetPresetId[]
  readonly targetSeats?: readonly string[]
  readonly previousContent?: string
  readonly writtenRelPath?: string
  // Knowledge fields
  readonly sourceFileName?: string
  readonly sourceKind?: 'attachment' | 'inbox' | 'deliverable'
  readonly sourceRef?: string
  /** Collection id the document will be filed under once applied (BUG-661). */
  readonly targetCollectionId?: string
  readonly classification?: KnowledgeClassification
  readonly trust?: KnowledgeTrust
  readonly supersededRelPath?: string
  readonly archivedRelPath?: string
  readonly chunkCount?: number
  readonly tocCount?: number
  readonly readabilityWarning?: string
  // Rule / Prune fields
  readonly targetFile?: string
  readonly lineText?: string
  /** Normalized bullet persisted by an applied rule proposal for line-level revert (`BUG-650`). */
  readonly appliedBullet?: string
  /** Original bullet line replaced in-place when applying a rule proposal (`BUG-650`). */
  readonly previousLine?: string
}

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

export interface RoutineScheduleSpec {
  readonly kind: 'daily' | 'weekly' | 'cron'
  readonly time?: string
  readonly weekdays?: readonly number[]
  readonly expression?: string
  readonly timeZone?: string
}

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
