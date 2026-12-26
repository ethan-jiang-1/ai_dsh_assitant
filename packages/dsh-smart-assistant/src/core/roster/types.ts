/**
 * Declarative seat & cabinet manifest contracts (`cabinet.yaml`).
 *
 * Runtime rules key exclusively on these structural fields (`preset`, `clearance`, `canDispatch`,
 * `canConsult`, `authorizedDirs`) — zero hardcoded showcase seat IDs ever enter runtime code.
 *
 * @module src/core/roster/types
 */

import type { ToolPolicyRuleInput } from '../ifc/tool-policy.ts'

/** The three fixed physical capability presets declared in `patches/cabinet-core.patch.yml`. */
export type CabinetPresetId = 'cabinet-general' | 'cabinet-external' | 'cabinet-sealed'

export const CABINET_PRESET_IDS: readonly CabinetPresetId[] = [
  'cabinet-general',
  'cabinet-external',
  'cabinet-sealed',
]

/**
 * Type guard checking whether `value` matches one of the three fixed cabinet preset IDs.
 * @param value - Optional preset string identifier to validate.
 * @returns True when `value` is a valid {@link CabinetPresetId}.
 */
export function isCabinetPreset(value: string | undefined): value is CabinetPresetId {
  return value === 'cabinet-general' || value === 'cabinet-external' || value === 'cabinet-sealed'
}

/** Static security clearance tiers for Lite-IFC. */
export type ClearanceLevel = 'internal' | 'confidential'

export const CLEARANCE_LEVELS: readonly ClearanceLevel[] = ['internal', 'confidential']

/** Knowledge sensitivity classification for refined Lite-IFC (P3). */
export type KnowledgeClassification = 'public' | 'internal' | 'confidential'

export const KNOWLEDGE_CLASSIFICATIONS: readonly KnowledgeClassification[] = [
  'public',
  'internal',
  'confidential',
]

/** Knowledge source trustworthiness for prompt-injection containment (P3). */
export type KnowledgeTrust = 'curated' | 'external-untrusted'

export const KNOWLEDGE_TRUST_LEVELS: readonly KnowledgeTrust[] = [
  'curated',
  'external-untrusted',
]

/** Where a knowledge collection lives relative to `<cabinetHome>`. */
export type KnowledgeScope = 'shared' | 'seat' | 'mount'

/** First-class declarative read-only knowledge collection (distinct from dynamic `MEMORY.md`, P3). */
export interface KnowledgeCollectionSpec {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly scope: KnowledgeScope
  /** Relative path under `<cabinetHome>` for `shared`/`seat`, or absolute/`~` path for `mount`. */
  readonly path: string
  readonly classification: KnowledgeClassification
  readonly trust: KnowledgeTrust
  readonly readOnly?: true
}

/** One explicitly authorized external business directory bound to a seat. */
export interface AuthorizedDir {
  /** Absolute path to the authorized external directory. */
  readonly path: string
  /** Read-only or explicit read-write authorization (WriteApprover only unlocks `read-write`). */
  readonly mode: 'read' | 'read-write'
  /** Optional sensitivity level (defaults to `confidential` when omitted for backward safety). */
  readonly classification?: KnowledgeClassification
  /** Optional trust level (defaults to `curated` when omitted; `external-untrusted` taints reads). */
  readonly trust?: KnowledgeTrust
}

/** Explicit delegation routing hints compiled into the primary advisor's frozen roster directory. */
export interface SeatRoutingContract {
  readonly whenToConsult?: string
  readonly cannotHandle?: string
  readonly typicalOutputs?: readonly string[]
}

/** Declarative reasoning effort options mapped to DSH `agent/request` & `agentOptions`. */
export type SeatReasoningEffort = 'off' | 'low' | 'medium' | 'high' | 'max' | 'inherit'

/** Fine-grained tool scoping inside a seat's physical security tier ceiling (P2). */
export interface SeatToolsCapabilitySpec {
  readonly fsMode?: 'read-only' | 'read-write'
  readonly calc?: boolean
  readonly sessionRecall?: boolean
  readonly disableNativeTools?: readonly string[]
}

/** Per-seat skill visibility policy mapped to DSH native `agent.ctx.skills.registerProvider` (P2). */
export interface SeatSkillsCapabilitySpec {
  readonly mode?: 'scoped' | 'all'
}

/** Per-seat default model / reasoning profile mapped to DSH `agent/request` & `agentOptions` (P2). */
export interface SeatModelProfileSpec {
  readonly reasoningEffort?: SeatReasoningEffort
  readonly modelHint?: string
  readonly maxTokens?: number
}

/** Two-layer capability profile constrained by the seat's physical `preset` tier ceiling (P2). */
export interface SeatCapabilitiesSpec {
  readonly tools?: SeatToolsCapabilitySpec
  readonly skills?: SeatSkillsCapabilitySpec
  readonly modelProfile?: SeatModelProfileSpec
}

/** Optional per-seat Day-0/blank-chat starter card overriding built-in client starter defaults. */
export interface SeatStarterSpec {
  /** Short category eyebrow shown above the card title. */
  readonly kicker: string
  /** Concise card headline. */
  readonly title: string
  /** Supporting one-line description. */
  readonly detail: string
  /** Prompt text inserted into composer (or auto-submitted when `autoSend` is true). */
  readonly prompt: string
  /** Immediately submit `prompt` on click when true. */
  readonly autoSend?: boolean
  /** Switch turn depth mode to `deep` before prefilling/submitting when true. */
  readonly deep?: boolean
}

/** Declarative MCP integration recommendation attached to a pack or seat template (credential-free). */
export interface RecommendedIntegrationSpec {
  /** MCP server identifier matching DSH `dsh-mcp-manager` server key. */
  readonly server: string
  /** Human-readable summary of what the integration unlocks for this pack or seat. */
  readonly summary: string
  /** Symbolic DSH credential reference keys only (e.g. `CRM_API_TOKEN`, never raw secrets). */
  readonly credentialRefs?: readonly string[]
  /** Suggested Sentinel ToolPolicy rules scoped to this integration. */
  readonly suggestedPolicies?: readonly ToolPolicyRuleInput[]
}

/** One declarative advisor seat in `cabinet.yaml`. */
export interface SeatSpec {
  /** Stable kebab-case seat identifier (e.g. directory name under `advisors/<id>/`). */
  readonly id: string
  /** Human-readable seat display title (locked on the native root session via rename). */
  readonly displayName: string
  /** Concise one-line duty summary shown in hover cards and prompt identity. */
  readonly roleSummary: string
  /** Physical capability tier preset bound to this seat's root session. */
  readonly preset: CabinetPresetId
  /** Maximum data clearance this seat may read or hold. */
  readonly clearance: ClearanceLevel
  /** Whether this seat receives the single-hop `cabinet_ask` tool. */
  readonly canDispatch: boolean
  /** Target seat IDs this seat is allowed to consult via `cabinet_ask`. */
  readonly canConsult: readonly string[]
  /** External business directories explicitly authorized for this seat. */
  readonly authorizedDirs: readonly AuthorizedDir[]
  /** Curated skill identifiers preferred by this seat. */
  readonly skills: readonly string[]
  /** Single-character or short avatar badge for the native sidebar leading slot. */
  readonly badge: string
  /** Hex accent color for the seat badge. */
  readonly color: string
  /** Optional explicit delegation & boundary contract surfaced to dispatchable peers. */
  readonly routing?: SeatRoutingContract
  /** Optional fine-grained capability profile bounded by `preset` physical tier ceiling (P2). */
  readonly capabilities?: SeatCapabilitiesSpec
  /** Optional declarative knowledge collections explicitly bound to this seat (P3). */
  readonly knowledge?: readonly KnowledgeCollectionSpec[]
  /** Optional custom starter cards rendered on hero/blank onboarding (defaults preserved when absent). */
  readonly starters?: readonly SeatStarterSpec[]
  /** Optional human-readable rhythm suggestion copied on safe clone (never live schedules). */
  readonly suggestedRhythm?: string
  /** Optional credential-free recommended external integrations & policy suggestions. */
  readonly recommendedIntegrations?: readonly RecommendedIntegrationSpec[]
  /** Bound native DSH root session ID, updated atomically on creation and 6-step rotation. */
  readonly currentSessionId?: string
  /** Recent previous root sessions retained so archived/rotated threads keep their seat identity. */
  readonly retiredSessionIds?: readonly string[]
  /** When true, marks this seat as the V3 front-door primary Personal Agent (at most one per cabinet). */
  readonly primary?: boolean
  /** When true, the seat stays in the manifest for reference but is skipped at runtime. */
  readonly disabled?: boolean
}

/** Root declarative cabinet manifest persisted at `<cabinetHome>/cabinet.yaml`. */
export interface CabinetManifest {
  readonly schemaVersion: 1
  /** Monotonic optimistic concurrency revision incremented on every atomic save. */
  readonly revision: number
  /** Blueprint pack identifier from which this cabinet home was bootstrapped (e.g. `executive-cabinet`). */
  readonly activePack?: string
  /** Active clean desk directory (`<deskDir>`, defaults to `<cabinetHome>/desk`). */
  readonly deskDir?: string
  /** Declarative advisor seats in display order. */
  readonly seats: readonly SeatSpec[]
}

export type DeskForbiddenReason =
  | 'sessions'
  | 'credentials'
  | 'plugin_package'
  | 'cabinet_home'
  | 'reserved_subdir'

/** Result of validating a candidate clean desk or data directory path. */
export type DeskPathValidation =
  | {
    readonly ok: true
    readonly canonicalPath: string
    readonly warnings: readonly string[]
    readonly warningCodes?: readonly ('agents_md' | 'git_repo')[]
  }
  | {
    readonly ok: false
    readonly error: string
    readonly errorCode: 'empty_or_relative' | 'root_home'
    readonly warnings: readonly string[]
  }
  | {
    readonly ok: false
    readonly error: string
    readonly errorCode: 'forbidden_root'
    readonly forbiddenReason: DeskForbiddenReason
    readonly warnings: readonly string[]
  }

/** Overrides required/permitted when safely cloning a seat template. */
export interface CloneSeatOverrides {
  readonly id: string
  readonly displayName: string
  readonly roleSummary?: string
  readonly badge?: string
  readonly color?: string
  readonly preset?: CabinetPresetId
  readonly clearance?: ClearanceLevel
  readonly routing?: SeatRoutingContract
  /** Drop `scope:'seat'` knowledge declarations (the clone route copies no seat knowledge files). */
  readonly dropSeatKnowledge?: boolean
}
