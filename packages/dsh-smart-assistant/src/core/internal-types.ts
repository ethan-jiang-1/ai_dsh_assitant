/**
 * Core-internal shared type definitions removed from the public `src/core/types.ts` barrel
 * so `src/core/` exposes zero external-unused types.
 *
 * @module src/core/internal-types
 */
import type {
  DreamErrorCode,
  DreamRunStage,
  DreamTriggerKind,
  GrowthProposalOrigin,
  GrowthProposalStatus,
  MemoryAttentionLevel,
  RoutineTriggerKind,
} from './types.ts'

export type ConflictResolution = 'pending' | 'keep_existing' | 'accept_proposed'

export type MemoryProposalStatus = 'pending' | 'applied' | 'reverted' | 'dismissed' | 'superseded'
export type MemoryProposalSourceKind = 'user_chat' | 'pin' | 'reflection' | 'dream' | 'manual_edit'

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
  /** SHA-256 of the skill file observed when the prune proposal was created; apply refuses drift. */
  readonly expectedSha256?: string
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

export interface DispatchStep {
  readonly label: string
  readonly status: 'done' | 'running' | 'warn'
  readonly at: string
}

/** Why a routine fired this time (BUG-114): manual trial, an inbox file, or a schedule hit. */
export interface RoutineTriggerRecord {
  readonly kind: RoutineTriggerKind
  readonly reason: string
  readonly at: string
  readonly files?: readonly string[]
}

export type DreamRunStatus = 'running' | 'interrupted' | 'completed' | 'empty' | 'failed'

/** Per-fiber lease preventing stale HMR fibers from committing DREAM results. */
export interface DreamLease {
  readonly owner: string
  readonly generation: number
  readonly expiresAt: string
}

export type MemoryApplyStatus =
  | 'intent'
  | 'committed'
  | 'reverted'
  | 'needs_attention'
  | 'resolved_keep_current'
  | 'resolved_reapplied'
  | 'resolved_force_reverted'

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

export type { DreamErrorCode, DreamRunStage, DreamTriggerKind }
