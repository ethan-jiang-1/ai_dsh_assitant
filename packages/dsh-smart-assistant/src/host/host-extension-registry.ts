/**
 * Companion & user extension registries owned by `CabinetHostService`:
 * - Sentinel `ToolPolicy` registry (`builtin < companion < user`)
 * - Companion blueprint `CabinetPackSource` registry & pack organization policy
 * - Pluggable `DeliverableVerifier` registry & verification outcome event bus
 *
 * Zero `node:fs` imports; zero circular runtime dependency on `service.ts`.
 *
 * @module dsh-smart-assistant/host/host-extension-registry
 */
import type { Context } from '@deepseek-ai/cordis'
import { SafeBoundaryFs, asRelativePath } from '../core/safety/index.ts'
import { PACK_MANIFEST_FILE, loadHomePackManifest, resolvePrimarySeat, validateRecommendedIntegrations } from '../core/roster/index.ts'
import { compileToolPolicySnapshot, evaluateToolPolicy as evaluateToolPolicyDecision, hasAnyAllowedMcpResourceServer as checkHasAnyAllowedMcpResourceServer, isMcpResourceServerAllowed as checkIsMcpResourceServerAllowed, isMcpServerVisibleToSeat as checkIsMcpServerVisibleToSeat, isToolAllowedInSeatSurface as checkIsToolAllowedInSeatSurface, validateToolPolicyRuleInput } from '../core/ifc/index.ts'
import type { PackOrganizationSpec } from '../core/roster/index.ts'
import type { DeliverableVerifier } from '../core/verify/index.ts'
import type { CabinetManifest, CompanionToolPolicySource, RecommendedIntegrationSpec, SeatSpec, ToolPolicyDecision, ToolPolicyRuleInput, ToolPolicySnapshot } from '../core/types.ts'
import { cabinetLogger } from './observability.ts'

/** Companion blueprint pack source registered at runtime via `ctx.cabinetHost.registerPackSource()`. */
export interface CabinetPackSource {
  /** Stable unique pack source identifier (`kebab-case` or namespaced `pkg:pack-id`). */
  readonly id: string
  /** Human-readable display title shown in CLI diagnostics. */
  readonly displayName: string
  /** Absolute directory containing `pack.yaml` and `advisors/`. */
  readonly packDir: string
  /** Owning npm companion package name when distributed as a bundle package. */
  readonly packageName?: string
  /** Optional credential-free MCP integration recommendations accompanying this pack source. */
  readonly recommendedIntegrations?: readonly RecommendedIntegrationSpec[]
}

/** Structured verification outcome emitted by `verify_deliverable` for dispatch milestones and companion observers. */
export interface VerificationOutcomeEvent {
  readonly sessionId: string
  readonly seatId: string
  readonly ok: boolean
  readonly filePath: string
  readonly figuresCount: number
  readonly recomputedCount: number
  readonly citationsCount: number
  readonly issuesCount: number
  /** Host-owned receipt content SHA-256 when `verify_deliverable` persisted an arithmetic receipt. */
  readonly receiptSha256?: string
  readonly aborted?: boolean
}

/** Dependencies injected into {@link HostExtensionRegistry}. */
export interface HostExtensionRegistryDeps {
  readonly ctx: Context
  readonly dataDir: string
  readonly userToolPolicies: readonly ToolPolicyRuleInput[]
  readonly getManifest: () => CabinetManifest
}

/**
 * Manages companion tool policies, blueprint pack sources, deliverable verifiers, and
 * verification outcome subscriptions for `CabinetHostService`.
 */
export class HostExtensionRegistry {
  private readonly ctx: Context
  private readonly dataDir: string
  private readonly userToolPolicies: readonly ToolPolicyRuleInput[]
  private readonly getManifest: () => CabinetManifest

  private readonly companionToolPolicies = new Map<string, readonly ToolPolicyRuleInput[]>()
  private toolPolicySnapshot: ToolPolicySnapshot
  private readonly toolPolicyListeners = new Set<() => void>()
  private readonly packSources = new Map<string, CabinetPackSource>()
  private readonly deliverableVerifiers = new Map<string, DeliverableVerifier>()
  private readonly verificationOutcomeListeners = new Set<(event: VerificationOutcomeEvent) => void>()

  constructor(deps: HostExtensionRegistryDeps) {
    this.ctx = deps.ctx
    this.dataDir = deps.dataDir
    this.userToolPolicies = deps.userToolPolicies
    this.getManifest = deps.getManifest
    this.toolPolicySnapshot = compileToolPolicySnapshot({ userRules: this.userToolPolicies })
  }

  /**
   * Register companion Sentinel `ToolPolicy` rules and return an idempotent cleanup disposer.
   * Built-in redlines and physical tier ceilings remain immutable (tighten-only).
   * @param sourceId - Unique companion plugin or source identifier.
   * @param rules - Policy rules contributed by the companion source.
   * @returns Synchronous disposer unregistering `sourceId` and recomputing live containment.
   */
  registerToolPolicy(sourceId: string, rules: readonly ToolPolicyRuleInput[]): () => void {
    const cleanId = sourceId.trim()
    if (cleanId === '') throw new Error('registerToolPolicy: sourceId must be a non-empty string')
    if (this.companionToolPolicies.has(cleanId)) {
      throw new Error(`registerToolPolicy: duplicate sourceId "${cleanId}" is already registered`)
    }
    const validated: ToolPolicyRuleInput[] = []
    for (let i = 0; i < rules.length; i += 1) {
      const checked = validateToolPolicyRuleInput(rules[i], `${cleanId}.rules[${String(i)}]`)
      if (checked.kind !== 'ok') {
        const msg = 'reason' in checked ? checked.reason : checked.kind
        throw new Error(`registerToolPolicy("${cleanId}"): ${msg}`)
      }
      validated.push(checked.value)
    }
    this.companionToolPolicies.set(cleanId, validated)
    this.recomputeToolPolicySnapshot()
    let disposed = false
    return () => {
      if (disposed) return
      disposed = true
      if (this.companionToolPolicies.delete(cleanId)) {
        this.recomputeToolPolicySnapshot()
      }
    }
  }

  /**
   * Return the compiled active Sentinel {@link ToolPolicySnapshot} (builtin + companion + user YAML).
   * @returns Compiled `ToolPolicySnapshot`.
   */
  listToolPolicies(): ToolPolicySnapshot {
    return this.toolPolicySnapshot
  }

  /**
   * Evaluate Sentinel `ToolPolicy` for a tool/argument pair under `seat`'s isolation tier.
   * @param seat - Effective seat specification.
   * @param toolName - Invoked or inspected tool identifier.
   * @param args - Optional tool arguments (used to validate `server` on shared MCP resource tools).
   * @returns Evaluated {@link ToolPolicyDecision}.
   */
  evaluateToolPolicy(
    seat: Pick<SeatSpec, 'id' | 'preset'>,
    toolName: string,
    args?: Record<string, unknown>,
  ): ToolPolicyDecision {
    return evaluateToolPolicyDecision(this.toolPolicySnapshot, seat, toolName, args)
  }

  /**
   * Determine whether `server` (`mcp:<server>` prompt section / tool surface) is visible to `seat`.
   * @param seat - Effective seat specification.
   * @param server - Target MCP server name.
   * @returns True when `server` has policy authorization for `seat.preset`.
   */
  isMcpServerVisibleToSeat(seat: Pick<SeatSpec, 'id' | 'preset'>, server: string): boolean {
    return checkIsMcpServerVisibleToSeat(this.toolPolicySnapshot, seat, server)
  }

  /**
   * Determine whether shared MCP resource operations may access `server` under `seat`'s policy.
   * @param seat - Effective seat specification.
   * @param server - Target MCP server name.
   * @returns True when `server` is allowed for `seat.preset`.
   */
  isMcpResourceServerAllowed(seat: Pick<SeatSpec, 'id' | 'preset'>, server: string): boolean {
    return checkIsMcpResourceServerAllowed(this.toolPolicySnapshot, seat, server)
  }

  /**
   * Determine whether `seat` is permitted to use at least one MCP resource server.
   * @param seat - Effective seat specification.
   * @returns True when shared MCP resource tools stay visible in `seat`'s tool schema set.
   */
  hasAnyAllowedMcpResourceServer(seat: Pick<SeatSpec, 'id' | 'preset'>): boolean {
    return checkHasAnyAllowedMcpResourceServer(this.toolPolicySnapshot, seat)
  }

  /**
   * Unified surface visibility predicate shared by tool schema restriction and prompt section pruning.
   * @param seat - Effective seat specification.
   * @param toolName - Tool identifier to test.
   * @returns True when `toolName` should remain visible on `seat`.
   */
  isToolAllowedInSeatSurface(seat: Pick<SeatSpec, 'id' | 'preset'>, toolName: string): boolean {
    return checkIsToolAllowedInSeatSurface(this.toolPolicySnapshot, seat, toolName)
  }

  /**
   * Subscribe to active Sentinel `ToolPolicy` recompilations and return an unsubscribe callback.
   * @param listener - Callback invoked whenever companion tool policies register or unregister.
   * @returns Disposer removing `listener`.
   */
  onToolPolicyChange(listener: () => void): () => void {
    this.toolPolicyListeners.add(listener)
    return () => { this.toolPolicyListeners.delete(listener) }
  }

  private recomputeToolPolicySnapshot(): void {
    const companionSources: CompanionToolPolicySource[] = [...this.companionToolPolicies.entries()]
      .map(([sourceId, rules]) => ({ sourceId, rules }))
    this.toolPolicySnapshot = compileToolPolicySnapshot({
      companionSources,
      userRules: this.userToolPolicies,
    })
    for (const listener of [...this.toolPolicyListeners]) listener()
  }

  /**
   * Register a validated companion blueprint {@link CabinetPackSource} and return a cleanup disposer.
   * @param source - Blueprint pack source descriptor to register.
   * @returns Synchronous disposer removing `source.id` on plugin unload.
   */
  registerPackSource(source: CabinetPackSource): () => void {
    const id = source.id.trim()
    if (!/^[a-z0-9][a-z0-9.:/@_-]{0,96}$/iu.test(id)) {
      throw new Error(`registerPackSource: invalid source id "${source.id}"`)
    }
    if (this.packSources.has(id)) {
      throw new Error(`registerPackSource: duplicate pack source "${id}" is already registered`)
    }
    if (source.displayName.trim() === '') {
      throw new Error(`registerPackSource("${id}"): displayName must be a non-empty string`)
    }
    const opened = SafeBoundaryFs.open({ root: source.packDir, label: `packSource "${id}"` })
    if (opened.kind !== 'ok') {
      const detail = 'reason' in opened ? opened.reason : opened.kind
      throw new Error(`registerPackSource("${id}"): ${detail}`)
    }
    const manifestRel = asRelativePath(PACK_MANIFEST_FILE)
    if (manifestRel.kind !== 'ok') {
      throw new Error(`registerPackSource("${id}"): invalid pack manifest path`)
    }
    const manifestRes = opened.value.resolveRegularFile(manifestRel.value)
    if (manifestRes.kind !== 'ok') {
      const detail = manifestRes.kind === 'absent'
        ? `missing ${PACK_MANIFEST_FILE}`
        : ('reason' in manifestRes ? manifestRes.reason : manifestRes.kind)
      throw new Error(`registerPackSource("${id}"): ${detail}`)
    }
    const integrations = validateRecommendedIntegrations(source.recommendedIntegrations, `packSource(${id})`)
    if (integrations.kind !== 'ok') {
      const detail = 'reason' in integrations ? integrations.reason : integrations.kind
      throw new Error(`registerPackSource("${id}"): ${detail}`)
    }
    const stored: CabinetPackSource = {
      id,
      displayName: source.displayName.trim(),
      packDir: opened.value.root,
      ...(source.packageName !== undefined ? { packageName: source.packageName } : {}),
      ...(integrations.value !== undefined ? { recommendedIntegrations: integrations.value } : {}),
    }
    this.packSources.set(id, stored)
    let disposed = false
    return () => {
      if (disposed) return
      disposed = true
      this.packSources.delete(id)
    }
  }

  /**
   * List all active companion blueprint pack sources sorted by ID.
   * @returns Read-only snapshot of registered {@link CabinetPackSource} entries.
   */
  listPackSources(): readonly CabinetPackSource[] {
    return [...this.packSources.values()].sort((a, b) => a.id.localeCompare(b.id))
  }

  /**
   * Return declarative pack organization policy (falling back to hub-and-spoke auto-connect defaults).
   * @returns Effective `PackOrganizationSpec`.
   */
  getPackOrganization(): PackOrganizationSpec {
    const loaded = loadHomePackManifest(this.dataDir)
    if (loaded.kind === 'ok') return loaded.value.organization
    const primary = resolvePrimarySeat(this.getManifest())
    return {
      topology: 'hub-and-spoke',
      primarySeatId: primary?.id ?? '',
      autoConnectNewSeatsToPrimary: true,
    }
  }

  /**
   * Register a custom {@link DeliverableVerifier} executed alongside built-in checks in `verify_deliverable`.
   * @param verifier - Pluggable verifier specification (`id`, optional `priority`/`match`, `verify`).
   * @returns Synchronous disposer unregistering `verifier.id` on plugin unload.
   */
  registerDeliverableVerifier(verifier: DeliverableVerifier): () => void {
    const id = verifier.id.trim()
    if (id === '') throw new Error('registerDeliverableVerifier: verifier id must be a non-empty string')
    if (this.deliverableVerifiers.has(id)) {
      throw new Error(`registerDeliverableVerifier: duplicate verifier id "${id}" is already registered`)
    }
    if (typeof verifier.verify !== 'function') {
      throw new Error(`registerDeliverableVerifier("${id}"): verify must be a function`)
    }
    const stored: DeliverableVerifier = {
      ...verifier,
      id,
    }
    this.deliverableVerifiers.set(id, stored)
    let disposed = false
    return () => {
      if (disposed) return
      disposed = true
      this.deliverableVerifiers.delete(id)
    }
  }

  /**
   * List all active {@link DeliverableVerifier} hooks sorted deterministically by `(priority ?? 100, id)`.
   * @returns Ordered array of registered deliverable verifiers.
   */
  listDeliverableVerifiers(): readonly DeliverableVerifier[] {
    return [...this.deliverableVerifiers.values()].sort(
      (a, b) => (a.priority ?? 100) - (b.priority ?? 100) || a.id.localeCompare(b.id),
    )
  }

  /**
   * Subscribe to structured `verify_deliverable` outcomes and return an unsubscribe callback.
   * @param listener - Callback invoked with the structured verification outcome.
   * @returns Disposer function removing `listener`.
   */
  onVerificationOutcome(listener: (event: VerificationOutcomeEvent) => void): () => void {
    this.verificationOutcomeListeners.add(listener)
    return () => { this.verificationOutcomeListeners.delete(listener) }
  }

  /**
   * Broadcast a structured `verify_deliverable` outcome to registered host observers.
   * @param event - Structured outcome produced by `verify_deliverable`.
   */
  emitVerificationOutcome(event: VerificationOutcomeEvent): void {
    for (const listener of [...this.verificationOutcomeListeners]) {
      try {
        listener(event)
      } catch (err) {
        cabinetLogger(this.ctx, 'host').warn(`verificationOutcome listener failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  /** Clear companion registries and listeners on plugin teardown. */
  dispose(): void {
    this.companionToolPolicies.clear()
    this.toolPolicySnapshot = compileToolPolicySnapshot({ userRules: this.userToolPolicies })
    this.toolPolicyListeners.clear()
    this.verificationOutcomeListeners.clear()
    this.packSources.clear()
    this.deliverableVerifiers.clear()
  }
}
