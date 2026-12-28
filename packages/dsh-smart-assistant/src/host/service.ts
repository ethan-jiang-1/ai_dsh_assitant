/**
 * Universal V2 Cabinet Host Service (`ctx.cabinetHost`).
 *
 * Activates in BOTH Web and Headless (`dev-task`) compositions. Owns:
 * - Idempotent cabinet home & clean desk seeding (never overwrites user edits);
 * - Strict declarative manifest loading & optimistic atomic persistence (`cabinet.yaml`);
 * - Synchronous session-to-seat, session-cwd, and subagent parent-lineage caches;
 * - Shared Lite-IFC state (`TaintTracker`, `WriteApproverState`, `TurnWriteBudget`).
 *
 * ZERO hardcoded showcase seat IDs exist anywhere in this module.
 *
 * @module dsh-smart-assistant/host/service
 */
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { dshCachePath, resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import {
  CabinetKnowledgeIndex,
  PACK_MANIFEST_FILE,
  SafeBoundaryFs,
  SubagentWriteOwnership,
  TAINT_STATE_RELATIVE_PATH,
  TaintTracker,
  TurnCircuitBreaker,
  TurnWriteBudget,
  WriteApproverState,
  asRelativePath,
  bootstrapCabinetHome,
  findMatterById,
  findMatterBySessionId,
  findSeatBindingInMatters,
  isActiveMatter,
  isCabinetPreset,
  isInsideDir,
  loadCabinetManifest,
  loadDispatchRecords,
  loadEffectiveCabinetManifest,
  loadHomePackManifest,
  loadHomeToolPolicies,
  loadMatters,
  openExistingBoundaryOrAbsent,
  readValueOrUndefined,
  matchKnowledgeCollectionPath,
  resolveBlueprintPackLocation,
  resolveCanonicalSync,
  resolvePrimarySeat,
  isForbiddenAuthorizedDir,
  resolveSeatKnowledgeCollections,
  saveCabinetManifest,
  saveMatters,
  snapshotSourceFiles,
  trimMatterRecords,
  upsertMatter,
  validateDeskDir,
  validateRecommendedIntegrations,
  compileToolPolicySnapshot,
  evaluateToolPolicy as evaluateToolPolicyDecision,
  hasAnyAllowedMcpResourceServer as checkHasAnyAllowedMcpResourceServer,
  isMcpResourceServerAllowed as checkIsMcpResourceServerAllowed,
  isMcpServerVisibleToSeat as checkIsMcpServerVisibleToSeat,
  isToolAllowedInSeatSurface as checkIsToolAllowedInSeatSurface,
  validateToolPolicyRuleInput,
  type CabinetManifest,
  type CabinetPresetId,
  type CabinetSessionRole,
  type CompanionToolPolicySource,
  type DeliverableVerifier,
  type HardGuardContext,
  type MatterRecord,
  type PackOrganizationSpec,
  type RecommendedIntegrationSpec,
  type ResolvedKnowledgeCollection,
  type SeatSpec,
  type SourceFingerprint,
  type ToolPolicyDecision,
  type ToolPolicyRuleInput,
  type ToolPolicySnapshot,
  type TurnCircuitBreakerConfig,
} from '../core/index.ts'
import { cabinetLogger, getOptionalCtxService, installCabinetHostLogger, type CabinetHostLogger } from './observability.ts'
import { KeyedSerialQueue } from './serial-queue.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    cabinetHost: CabinetHostService
  }
}

/** Configuration options parsed by the `cabinet-host` Cordis plugin. */
export interface CabinetHostConfig {
  dataDir?: string
  deskDir?: string
  activePack?: string
  /** Expose `/cabinet-diagnostics` slash command (dev/debug only; hidden from end users by default). */
  diagnosticsCommand?: boolean
  /** Optional DNS lookup override for Layer 2 `web_fetch` SSRF verification (defaults to `dns/promises.lookup`). */
  ssrfLookup?: (hostname: string) => Promise<readonly string[]>
  /** Optional per-turn circuit breaker threshold overrides (fail-closed positive integers). */
  circuitBreaker?: TurnCircuitBreakerConfig
  /** Optional per-tool timeout overrides in ms (positive finite numbers override async host tool defaults). */
  toolTimeouts?: Readonly<Record<string, number>>
}

export type TurnDepthMode = 'quick' | 'deep'

export interface SessionTurnIntent {
  readonly depthMode: TurnDepthMode
  readonly delegateSeatId?: string
  readonly explicitDepth?: boolean
}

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

function resolvePackageRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  for (const candidate of [resolve(here, '..'), resolve(here, '..', '..'), resolve(here, '..', '..', '..')]) {
    const opened = SafeBoundaryFs.open({ root: candidate, label: 'package root candidate' })
    if (opened.kind !== 'ok') continue
    const listed = opened.value.listEntries()
    if (listed.kind !== 'ok') continue
    const names = new Set(listed.value.map(entry => entry.name))
    if (names.has('package.json') && names.has('packs')) return candidate
  }
  return resolve(here, '..')
}

function readPackageVersion(packageDir: string): string {
  try {
    const opened = readValueOrUndefined(openExistingBoundaryOrAbsent(packageDir, 'package directory'))
    if (opened === undefined) return ''
    const manifestRel = asRelativePath('package.json')
    if (manifestRel.kind !== 'ok') throw new Error(manifestRel.reason)
    const text = readValueOrUndefined(opened.readText(manifestRel.value))
    if (text === undefined) return ''
    const parsed = JSON.parse(text) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version.trim() : ''
  } catch {
    return ''
  }
}

/** Synthesize a safe anonymous policy seat for ad-hoc/unbound sessions based solely on preset tier. */
function anonymousSeatForPreset(sessionId: string, preset: CabinetPresetId): SeatSpec {
  return {
    id: `session-${sessionId.slice(0, 8)}`,
    displayName: 'Advisor Session',
    roleSummary: 'Unbound advisor session governed by preset tier policy.',
    preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: '幕',
    color: '#64748b',
  }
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

/**
 * Universal V2 host service (`ctx.cabinetHost`) managing manifest state, session bindings,
 * knowledge resolution, Lite-IFC taint/budget state, and host observability.
 */
export class CabinetHostService extends Service {
  /** Resolved DSH home directory. */
  readonly dshHome: string
  /** Current OS user home directory. */
  readonly userHome: string
  /** Resolved package root containing `packs/` and plugin metadata. */
  readonly packageDir: string
  /** Installed package semver read from this package's manifest. */
  readonly packageVersion: string
  /** Persistent cabinet data directory (`<dshHome>/cabinet` by default). */
  readonly dataDir: string
  /** Shared confidential directory (`<dataDir>/shared/confidential`). */
  readonly confidentialDir: string
  /** Per-session Lite-IFC taint tracker persisted in `<cabinetHome>/shared/session-taint.json`. */
  readonly taint: TaintTracker
  /** Lazily indexed SQLite FTS5 + document reader knowledge store. */
  readonly knowledgeIndex: CabinetKnowledgeIndex
  /** Multi-root write approval state shared between execute and approval hooks. */
  readonly writeApprover = new WriteApproverState()
  /** Per-turn write counter enforcing soft warnings and hard confirmation limits. */
  readonly writeBudget = new TurnWriteBudget()
  /** Two-stage per-session Ring-2 circuit breaker guarding unbounded steps and repeat loops. */
  readonly circuitBreaker: TurnCircuitBreaker
  /** Active-subagent canonical `deskDir` path ownership mutex. */
  readonly subagentWriteOwnership = new SubagentWriteOwnership()
  /** Process-level rotating logger handle exposed for diagnostics and teardown. */
  readonly observability: CabinetHostLogger
  private readonly toolTimeoutOverrides: Readonly<Record<string, number>>

  private manifest: CabinetManifest
  private activeDeskDir: string
  private readonly sessionSeatId = new Map<string, string>()
  private readonly subagentSeatBindings = new Map<string, { readonly seatId: string; readonly matterId?: string }>()
  private readonly dispatchChildIds = new Set<string>()
  private lastDrainTimedOut = false
  private mattersCache: readonly MatterRecord[] = []
  private readonly sessionCwd = new Map<string, string>()
  private readonly sessionParent = new Map<string, string>()
  private readonly sessionPreset = new Map<string, CabinetPresetId>()
  private readonly frozenSnapshots = new Map<string, string>()
  private readonly frozenSnapshotSeats = new Map<string, string>()
  private readonly inFlightWrites = new Set<Promise<void>>()
  private readonly skillInvalidators = new Set<(seatId?: string) => void>()
  private memoryRev = 0
  private readonly memoryDeltas: Array<{ readonly rev: number; readonly summary: string; readonly seatId?: string }> = []
  private readonly sessionMemoryRev = new Map<string, number>()
  /** Per-key FIFO async serializer tracking all queued and active writes for teardown drain. */
  readonly writeQueue = new KeyedSerialQueue()
  private readonly turnIntents = new Map<string, SessionTurnIntent>()
  private readonly userToolPolicies: readonly ToolPolicyRuleInput[]
  private readonly companionToolPolicies = new Map<string, readonly ToolPolicyRuleInput[]>()
  private toolPolicySnapshot: ToolPolicySnapshot
  private readonly toolPolicyListeners = new Set<() => void>()
  private readonly packSources = new Map<string, CabinetPackSource>()
  private readonly deliverableVerifiers = new Map<string, DeliverableVerifier>()
  private readonly restrictionFailedSessions = new Set<string>()
  private readonly sessionReadFingerprints = new Map<string, Map<string, SourceFingerprint>>()
  /** Optional Layer 2 DNS lookup override used by tests for SSRF guards. */
  readonly ssrfLookup?: (hostname: string) => Promise<readonly string[]>
  private readonly lastGuidedTurnSeq = new Map<string, string | number>()

  constructor(ctx: Context, config: CabinetHostConfig = {}) {
    super(ctx, 'cabinetHost')
    if (config.ssrfLookup !== undefined) this.ssrfLookup = config.ssrfLookup
    this.circuitBreaker = new TurnCircuitBreaker(config.circuitBreaker)
    this.toolTimeoutOverrides = config.toolTimeouts ?? {}
    this.dshHome = resolveDshHome()
    this.userHome = homedir()
    this.packageDir = resolvePackageRoot()
    this.packageVersion = readPackageVersion(this.packageDir)
    this.dataDir = resolve(config.dataDir ?? join(this.dshHome, 'cabinet'))
    this.confidentialDir = join(this.dataDir, 'shared', 'confidential')
    // BUG-145: 1 seat = 1 long-lived root session, so a restart or HMR reload would otherwise drop
    // every mark while the still-poisoned transcript stays in the model context. The sidecar is
    // read once here (boot) and rewritten atomically on each observable taint transition; the
    // in-memory `Map` remains the read path. Explicit path: `<cabinetHome>/shared/session-taint.json`.
    this.taint = new TaintTracker({
      path: join(this.dataDir, TAINT_STATE_RELATIVE_PATH),
      protectedSessionIds: () => {
        const ids = new Set<string>()
        for (const s of this.manifest.seats) {
          if (s.currentSessionId !== undefined) ids.add(s.currentSessionId)
        }
        for (const m of this.mattersCache) {
          if (isActiveMatter(m)) {
            ids.add(m.sessionId)
            if (m.specialistChildren !== undefined) {
              for (const cid of Object.values(m.specialistChildren)) ids.add(cid)
            }
          }
        }
        return ids
      },
    })
    if (this.taint.isStoreCorrupt) {
      cabinetLogger(ctx, 'cabinet:ifc').error(
        `Taint sidecar ${join(this.dataDir, TAINT_STATE_RELATIVE_PATH)} is corrupt or unreadable; entering fail-closed mode (all sessions treated as tainted until repaired or removed).`,
      )
    }
    this.knowledgeIndex = new CabinetKnowledgeIndex(dshCachePath({ dshHome: this.dshHome }, 'cabinet', 'kb-index.db'))

    // BUG-155: read the manifest BEFORE scaffolding. Bootstrapping the default `desk/` first either
    // skipped the real `deskDir` (custom/relocated desk never got its marker and subdirs) or
    // re-created the abandoned default on every restart.
    // A missing data directory reads as `absent` (there is nothing to parse yet); only a present
    // directory that fails to resolve is a real refusal.
    const load = (): ReturnType<typeof loadCabinetManifest> => {
      const opened = openExistingBoundaryOrAbsent(this.dataDir, 'cabinet data directory')
      if (opened.kind === 'absent') return { kind: 'absent' }
      if (opened.kind !== 'ok') return opened
      return loadEffectiveCabinetManifest(this.dataDir, {
        dataDir: this.dataDir,
        dshHome: this.dshHome,
        userHome: this.userHome,
      })
    }
    let loaded = load()
    if (loaded.kind === 'corrupt' || loaded.kind === 'escaped' || loaded.kind === 'unreadable') {
      const detail = 'reason' in loaded ? loaded.reason : loaded.kind
      throw new Error(`cabinet-host: refusing to start with invalid cabinet.yaml (${detail})`)
    }
    const loadedDesk = readValueOrUndefined(loaded)?.deskDir
    const envDeskRaw = config.deskDir === undefined ? process.env.ASSISTANT_WORKSPACE?.trim() : undefined
    let envDesk: string | undefined
    if (envDeskRaw !== undefined && envDeskRaw !== '') {
      const checked = validateDeskDir(envDeskRaw, {
        dataDir: this.dataDir,
        dshHome: this.dshHome,
        userHome: this.userHome,
        packageDir: this.packageDir,
      })
      if (!checked.ok) {
        throw new Error(`cabinet-host: refusing invalid ASSISTANT_WORKSPACE "${envDeskRaw}" (${checked.error})`)
      }
      envDesk = checked.canonicalPath
    }
    // `cabinet.yaml.deskDir` is the durable owner after first boot; config/env are only hints,
    // otherwise a panel relocation is silently reverted on the next launch/commit.
    const deskHint = resolve((typeof loadedDesk === 'string' && loadedDesk !== '' ? loadedDesk : undefined)
      ?? config.deskDir ?? envDesk ?? join(this.dataDir, 'desk'))
    const dshHomeRes = openExistingBoundaryOrAbsent(this.dshHome, 'DSH home')
    // fail-open-ok: read-only pack search hint; dataDir checked sep | owner: cabinet-host | approver: arch | expires: 2027-06-30
    const dshHomeBoundary = dshHomeRes.kind === 'ok' ? dshHomeRes.value : undefined
    const profilesRel = asRelativePath('profiles')
    if (profilesRel.kind !== 'ok') throw new Error(profilesRel.reason)
    const listedProfiles = dshHomeBoundary !== undefined
      ? readValueOrUndefined(dshHomeBoundary.listEntries(profilesRel.value))
      : undefined
    const profileDirs = (listedProfiles ?? [])
      .filter(entry => entry.kind === 'directory')
      .map(entry => join(this.dshHome, 'profiles', entry.name))
    const resolvedPack = resolveBlueprintPackLocation({
      packageDir: this.packageDir,
      dshHome: this.dshHome,
      resolveFromDirs: [this.dshHome, ...profileDirs, this.packageDir, process.cwd()],
      ...(config.activePack !== undefined ? { activePack: config.activePack } : {}),
    })
    const seedResult = bootstrapCabinetHome({
      dataDir: this.dataDir,
      deskDir: deskHint,
      ...(resolvedPack.packDir !== undefined ? { showcaseSeedDir: resolvedPack.packDir } : {}),
    })
    if (loaded.kind === 'absent') loaded = load()
    if (loaded.kind === 'ok') {
      this.manifest = loaded.value
    } else if (loaded.kind === 'absent') {
      this.manifest = { schemaVersion: 1, revision: 0, deskDir: deskHint, seats: [] }
    } else {
      throw new Error(`cabinet-host: refusing to start with invalid cabinet.yaml (${'reason' in loaded ? loaded.reason : loaded.kind})`)
    }

    this.activeDeskDir = resolve(this.manifest.deskDir ?? config.deskDir ?? envDesk ?? deskHint)
    this.observability = installCabinetHostLogger(ctx, this.dshHome, { deskDir: this.activeDeskDir })
    if (resolvedPack.warning !== undefined) {
      cabinetLogger(ctx, 'host').warn(resolvedPack.warning)
    }
    if (seedResult.warning !== undefined) {
      cabinetLogger(ctx, 'host').warn(seedResult.warning)
    }
    const loadedPolicies = loadHomeToolPolicies(this.dataDir)
    if (loadedPolicies.kind !== 'ok') {
      const detail = 'reason' in loadedPolicies ? loadedPolicies.reason : loadedPolicies.kind
      throw new Error(`cabinet-host: refusing to start with invalid tool-policies.yaml (${detail})`)
    }
    this.userToolPolicies = loadedPolicies.value
    this.toolPolicySnapshot = compileToolPolicySnapshot({ userRules: this.userToolPolicies })
    this.reindexManifestSessions()
    this.reloadMattersAndBindings()

    // Drain in-flight local disk writes FIRST before closing indexes/loggers on plugin teardown.
    ctx.effect(() => async () => {
      await this.drainWrites()
      this.companionToolPolicies.clear()
      this.toolPolicySnapshot = compileToolPolicySnapshot({ userRules: this.userToolPolicies })
      this.toolPolicyListeners.clear()
      this.verificationOutcomeListeners.clear()
      this.sessionReadFingerprints.clear()
      this.packSources.clear()
      this.deliverableVerifiers.clear()
      this.restrictionFailedSessions.clear()
      this.knowledgeIndex.close()
      this.observability.dispose()
    }, 'cabinet-host.drainWrites')
  }

  /** Return the active clean desk directory path. */
  get deskDir(): string {
    return this.activeDeskDir
  }

  /**
   * Resolve declarative `timeoutMs` for an async host tool with fail-closed override validation.
   * @param toolName - Host tool name registered under `cabinetHost`.
   * @param defaultMs - Default timeout budget in milliseconds when no positive override is configured.
   * @returns Resolved positive integer timeout in milliseconds.
   */
  resolveToolTimeoutMs(toolName: string, defaultMs: number): number {
    const raw = Object.hasOwn(this.toolTimeoutOverrides, toolName)
      ? this.toolTimeoutOverrides[toolName]
      : undefined
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return Math.max(1, Math.floor(raw))
    }
    return defaultMs
  }

  /**
   * Return the current in-memory cabinet manifest snapshot.
   * @returns Current `CabinetManifest` snapshot.
   */
  getManifest(): CabinetManifest {
    return this.manifest
  }

  /**
   * Atomically commit a new manifest revision via optimistic concurrency lock.
   * @param next - Replacement manifest snapshot to persist.
   * @param expectedRevision - Expected monotonic manifest revision for CAS check.
   * @returns Committed `CabinetManifest` with incremented revision.
   */
  commitManifest(next: CabinetManifest, expectedRevision: number): CabinetManifest {
    const committed = saveCabinetManifest(this.dataDir, next, expectedRevision, {
      userHome: this.userHome,
      dshHome: this.dshHome,
      dataDir: this.dataDir,
    })
    this.manifest = committed
    if (committed.deskDir !== undefined) {
      this.activeDeskDir = resolve(committed.deskDir)
      this.observability.setDeskDir(this.activeDeskDir)
    }
    this.reindexManifestSessions()
    this.notifySessionBindingChange()
    return committed
  }

  /**
   * Drain both tracked disk writes and queued `writeQueue` tasks (including follow-ups queued
   * mid-drain) with a bounded timeout so teardown/HMR cannot hang indefinitely on a stalled RPC.
   * @param options - Optional `maxPasses` (default `20`) and `timeoutMs` (default `10_000`, covering `RELOCATE_CONSOLIDATE_TIMEOUT_MS`).
   */
  async drainWrites(options?: { readonly maxPasses?: number; readonly timeoutMs?: number }): Promise<void> {
    if (this.inFlightWrites.size === 0 && this.writeQueue.pendingCount === 0) {
      this.lastDrainTimedOut = false
      return
    }
    if (this.lastDrainTimedOut && options?.timeoutMs === undefined) {
      return
    }
    const maxPasses = options?.maxPasses ?? 20
    const timeoutMs = options?.timeoutMs ?? 10_000
    const runDrain = async (): Promise<void> => {
      for (let pass = 0; pass < maxPasses; pass += 1) {
        const pendingDisk = [...this.inFlightWrites]
        const hadQueue = this.writeQueue.pendingCount > 0
        if (pendingDisk.length === 0 && !hadQueue) return
        if (pendingDisk.length > 0) await Promise.allSettled(pendingDisk)
        if (this.writeQueue.pendingCount > 0) await this.writeQueue.drain(undefined, maxPasses)
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<boolean>((resolveTimeout) => {
      timer = setTimeout(() => { resolveTimeout(true) }, timeoutMs)
      if (typeof timer.unref === 'function') timer.unref()
    })
    let timedOut: boolean
    try {
      timedOut = await Promise.race([runDrain().then(() => false), timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    this.lastDrainTimedOut = timedOut
    if (timedOut) {
      cabinetLogger(this.ctx, 'host').warn(
        `drainWrites timed out after ${String(timeoutMs)}ms (inFlight=${String(this.inFlightWrites.size)}, queued=${String(this.writeQueue.pendingCount)})`,
      )
    } else if (this.inFlightWrites.size > 0 || this.writeQueue.pendingCount > 0) {
      cabinetLogger(this.ctx, 'host').warn(
        `drainWrites exhausted ${String(maxPasses)} passes (inFlight=${String(this.inFlightWrites.size)}, queued=${String(this.writeQueue.pendingCount)})`,
      )
    }
  }

  /**
   * Synchronize the in-memory matters read projection and diff `specialistChildren` bindings
   * without touching disk, preserving dispatch-backed subagent bindings and invalidating stale snapshots.
   * @param next - Replacement matters snapshot emitted by `MatterCoordinator`.
   */
  replaceMattersProjection(next: readonly MatterRecord[]): void {
    const prevChildIds = new Set<string>()
    for (const matter of this.mattersCache) {
      if (matter.specialistChildren === undefined) continue
      for (const cid of Object.values(matter.specialistChildren)) prevChildIds.add(cid)
    }
    const nextChildIds = new Set<string>()
    for (const matter of next) {
      if (matter.specialistChildren === undefined) continue
      for (const [seatId, cid] of Object.entries(matter.specialistChildren)) {
        nextChildIds.add(cid)
        const prev = this.subagentSeatBindings.get(cid)
        this.subagentSeatBindings.set(cid, { seatId, matterId: matter.matterId })
        if (prev?.seatId !== seatId || prev.matterId !== matter.matterId) {
          this.dropFrozenSnapshot(cid)
        }
      }
    }
    for (const cid of prevChildIds) {
      if (!nextChildIds.has(cid) && !this.dispatchChildIds.has(cid)) {
        this.subagentSeatBindings.delete(cid)
        this.dropFrozenSnapshot(cid)
      }
    }
    this.mattersCache = next
    this.notifySessionBindingChange()
  }

  /**
   * Track an in-flight local disk write so plugin teardown drains it cleanly.
   * @param work - Pending write promise to track until settled.
   */
  trackDiskWrite(work: Promise<void>): void {
    this.inFlightWrites.add(work)
    const cleanup = (): void => { this.inFlightWrites.delete(work) }
    void work.then(cleanup, cleanup)
  }

  /**
   * Register an active agent's fixed cwd, preset, and subagent parent lineage synchronously.
   * @param agent - Live agent instance to inspect and cache.
   */
  observeAgent(agent: Agent): void {
    const sid = String(agent.id)
    const { header } = agent.session
    if (header.cwd !== undefined) {
      this.sessionCwd.set(sid, header.cwd)
    } else if (!this.sessionCwd.has(sid)) {
      this.sessionCwd.set(sid, this.activeDeskDir)
    }
    if (header.parentSession !== undefined) {
      this.sessionParent.set(sid, String(header.parentSession))
    }
    const ap = getOptionalCtxService(this.ctx, 'agentPresets') as { composedPreset?: (c: Context) => string | undefined } | undefined
    const livePreset = typeof ap?.composedPreset === 'function' ? ap.composedPreset(agent.ctx) : undefined
    if (isCabinetPreset(livePreset)) {
      this.sessionPreset.set(sid, livePreset)
    } else if (isCabinetPreset(header.agentPreset)) {
      this.sessionPreset.set(sid, header.agentPreset)
    }
  }

  /**
   * Synchronize cached preset identity after an in-place preset selection on a blank session
   * and notify subscribers to reconcile tool surfaces immediately.
   * @param sessionId - Target session identifier whose preset changed.
   * @param preset - Newly selected preset identifier.
   */
  notifySessionPresetChanged(sessionId: string, preset: string): void {
    if (isCabinetPreset(preset)) {
      this.sessionPreset.set(sessionId, preset)
    }
    this.dropFrozenSnapshot(sessionId)
    this.notifySessionBindingChange()
  }

  /**
   * Bind a known seat to a live or persisted session ID synchronously.
   * @param seatId - Manifest seat identifier.
   * @param sessionId - Target root session identifier.
   * @param cwd - Clean desk working directory bound to the session.
   */
  bindSeatSession(seatId: string, sessionId: string, cwd: string): void {
    this.sessionSeatId.set(sessionId, seatId)
    this.sessionCwd.set(sessionId, cwd)
    this.dropFrozenSnapshot(sessionId)
    this.notifySessionBindingChange()
  }

  /**
   * V5-S1: Bind a spawned specialist subagent `childSessionId` to its governing `seatId`.
   * @param childSessionId - Spawned subagent session identifier.
   * @param seatId - Specialist seat identifier governing tool/taint isolation.
   * @param matterId - Optional owning matter identifier.
   */
  bindSubagentSeat(childSessionId: string, seatId: string, matterId?: string): void {
    this.dispatchChildIds.add(childSessionId)
    this.subagentSeatBindings.set(childSessionId, {
      seatId,
      ...(matterId !== undefined ? { matterId } : {}),
    })
    this.dropFrozenSnapshot(childSessionId)
  }

  /**
   * Roll back a tentative child subagent binding when activation fails before spawn (BUG-273).
   * @param childSessionId - Child subagent session identifier to unbind.
   */
  unbindSubagentSeat(childSessionId: string): void {
    this.dispatchChildIds.delete(childSessionId)
    this.subagentSeatBindings.delete(childSessionId)
    this.dropFrozenSnapshot(childSessionId)
  }

  /**
   * V5-S1: Resolve persisted/in-memory specialist seat binding for a spawned subagent child session.
   * @param childSessionId - Subagent child session identifier.
   * @returns Binding metadata (`seatId` and optional `matterId`) if registered.
   */
  getSubagentSeatBinding(childSessionId: string): { readonly seatId: string; readonly matterId?: string } | undefined {
    const live = this.subagentSeatBindings.get(childSessionId)
    if (live !== undefined) return live
    const fromMatters = findSeatBindingInMatters(this.mattersCache, childSessionId)
    if (fromMatters !== undefined) {
      this.subagentSeatBindings.set(childSessionId, fromMatters)
      return fromMatters
    }
    return undefined
  }

  /**
   * V5-S1: Read declarative Matter records from `<cabinetHome>/shared/matters.json`.
   * @returns Snapshot list of all tracked `MatterRecord` entries.
   */
  getMatters(): readonly MatterRecord[] {
    return this.mattersCache
  }

  /**
   * Look up a cached Matter record by its ID.
   * @param matterId - Unique Matter identifier.
   * @returns Matching `MatterRecord` or `undefined`.
   */
  getMatterById(matterId: string): MatterRecord | undefined {
    return findMatterById(this.mattersCache, matterId)
  }

  /**
   * Look up a cached Matter record by its dedicated root session ID.
   * @param sessionId - DSH session identifier.
   * @returns Matching `MatterRecord` or `undefined`.
   */
  getMatterBySessionId(sessionId: string): MatterRecord | undefined {
    return findMatterBySessionId(this.mattersCache, sessionId)
  }

  /**
   * V5-S1: Atomically upsert a MatterRecord and refresh in-memory subagent bindings.
   * @param matter - Matter record to upsert onto `<cabinetHome>/shared/matters.json`.
   * @returns The persisted `MatterRecord`.
   */
  commitMatter(matter: MatterRecord): MatterRecord {
    const disk = loadMatters(this.dataDir)
    if (disk.kind !== 'ok' && disk.kind !== 'absent') {
      throw new Error(`matters.json is ${disk.kind}; refusing to overwrite`)
    }
    const base = disk.kind === 'ok' ? disk.value : this.mattersCache
    const next = upsertMatter(base, matter)
    saveMatters(this.dataDir, next)
    this.mattersCache = trimMatterRecords(next)
    if (matter.specialistChildren !== undefined) {
      for (const [seatId, cid] of Object.entries(matter.specialistChildren)) {
        this.subagentSeatBindings.set(cid, { seatId, matterId: matter.matterId })
      }
    }
    this.notifySessionBindingChange()
    return matter
  }

  /**
   * Remove a persisted Matter record by ID (used for transactional rollback when initial open fails).
   * @param matterId - Matter identifier to remove.
   * @returns `true` if a record was removed.
   */
  removeMatter(matterId: string): boolean {
    const disk = loadMatters(this.dataDir)
    if (disk.kind !== 'ok' && disk.kind !== 'absent') {
      throw new Error(`matters.json is ${disk.kind}; refusing to overwrite`)
    }
    const base = disk.kind === 'ok' ? disk.value : this.mattersCache
    const target = findMatterById(base, matterId)
    if (target === undefined) return false
    const next = base.filter(m => m.matterId !== matterId)
    saveMatters(this.dataDir, next)
    this.mattersCache = next
    if (target.specialistChildren !== undefined) {
      for (const cid of Object.values(target.specialistChildren)) {
        this.subagentSeatBindings.delete(cid)
      }
    }
    this.notifySessionBindingChange()
    return true
  }

  /**
   * Reload the persisted matters projection and its subagent bindings.
   * A corrupt / unreadable ledger must not deactivate the plugin at boot: it projects as an empty
   * cache while `/api/cabinet.state` reports `mattersError`, and a later read after repair rehydrates.
   */
  reloadMattersAndBindings(): void {
    const loaded = loadMatters(this.dataDir)
    if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
      cabinetLogger(this.ctx, 'host').warn(
        `matters.json is ${loaded.kind}; continuing with an empty matters projection until repaired (state reports mattersError).`,
      )
    }
    // fail-open-ok: boot stays ACTIVE + mattersError; writes refuse corrupt | owner: cabinet-host | approver: arch | expires: 2027-06-30
    this.mattersCache = loaded.kind === 'ok' ? loaded.value : []
    for (const m of this.mattersCache) {
      if (m.specialistChildren === undefined) continue
      for (const [seatId, cid] of Object.entries(m.specialistChildren)) {
        this.subagentSeatBindings.set(cid, { seatId, matterId: m.matterId })
      }
    }
    const dsp = loadDispatchRecords(this.dataDir)
    this.dispatchChildIds.clear()
    if (dsp.kind === 'ok') {
      for (const r of dsp.value) {
        if (r.childSessionId !== undefined) {
          this.dispatchChildIds.add(r.childSessionId)
          if (!this.subagentSeatBindings.has(r.childSessionId)) {
            this.subagentSeatBindings.set(r.childSessionId, {
              seatId: r.toSeatId,
              ...(r.matterId !== undefined ? { matterId: r.matterId } : {}),
            })
          }
        }
      }
    }
  }

  /**
   * Look up a configured seat specification by ID in the current manifest.
   * @param seatId - Seat identifier.
   * @returns Matching `SeatSpec` or `undefined`.
   */
  getSeatById(seatId: string): SeatSpec | undefined {
    return this.manifest.seats.find(s => s.id === seatId)
  }

  private resolveLazyParent(sessionId: string): string | undefined {
    const cached = this.sessionParent.get(sessionId)
    if (cached !== undefined) return cached
    for (const live of this.ctx.get('agents')?.list() ?? []) {
      if (String(live.id) === sessionId) {
        const parent = live.session.header.parentSession
        if (parent !== undefined) {
          const parentId = String(parent)
          this.sessionParent.set(sessionId, parentId)
          return parentId
        }
        break
      }
    }
    const subBinding = this.getSubagentSeatBinding(sessionId)
    if (subBinding?.matterId !== undefined) {
      const matter = this.getMatterById(subBinding.matterId)
      if (matter !== undefined && matter.sessionId !== sessionId) {
        this.sessionParent.set(sessionId, matter.sessionId)
        return matter.sessionId
      }
    }
    // BUG-372: dedicated matters are isolated root threads (initial taint was copied on creation);
    // NEVER treat `matter.originSessionId` as a parentSession or single-matter taint leaks back to the Lobby & sibling matters.
    return undefined
  }

  /**
   * Walk `parentSession` links to collect ancestor session IDs (with live/persisted fallback, BUG-259).
   * @param sessionId - Starting session identifier.
   * @returns Ordered ancestor session IDs from direct parent to root.
   */
  parentChainOf(sessionId: string): readonly string[] {
    const chain: string[] = []
    const visited = new Set<string>([sessionId])
    let cur = this.resolveLazyParent(sessionId)
    while (cur !== undefined && !visited.has(cur) && chain.length < 16) {
      visited.add(cur)
      chain.push(cur)
      cur = this.resolveLazyParent(cur)
    }
    return chain
  }

  /**
   * Effective Lite-IFC taint for a session. A host-bound specialist subagent created by
   * `cabinet_ask` was cleared through the cross-seat approval gate, so it does NOT inherit its
   * caller's taint (the caller is tainted when the dispatch settles — BUG-684). Anonymous
   * subagents still inherit their ancestor chain.
   *
   * @param sessionId - Session whose effective taint is needed.
   * @returns Effective untrusted/confidential taint state.
   */
  effectiveSessionTaint(sessionId: string): ReturnType<TaintTracker['effective']> {
    const ancestors = this.getSubagentSeatBinding(sessionId) !== undefined ? [] : this.parentChainOf(sessionId)
    return this.taint.effective(sessionId, ancestors)
  }

  /**
   * Resolve root ancestor session ID (returns `sessionId` itself for root sessions).
   * @param sessionId - Session identifier to resolve.
   * @returns Root ancestor session identifier.
   */
  rootSessionIdOf(sessionId: string): string {
    const chain = this.parentChainOf(sessionId)
    return chain[chain.length - 1] ?? sessionId
  }

  /**
   * Classify a session as `'bound-seat'`, `'matter'`, `'primary-topic'`, or `'ephemeral'`.
   * @param agent - Live agent instance to classify.
   * @returns Resolved `CabinetSessionRole`.
   */
  classifySessionRole(agent: Agent): CabinetSessionRole {
    this.observeAgent(agent)
    const sid = String(agent.id)
    const rootSid = this.rootSessionIdOf(sid)

    // V5-S1: Spawned specialist subagent resolves directly to its explicitly bound specialist seat.
    const subBinding = this.getSubagentSeatBinding(sid)
    if (subBinding !== undefined && this.getSeatById(subBinding.seatId) !== undefined) {
      return 'bound-seat'
    }

    if (this.getMatterBySessionId(sid) !== undefined) {
      return 'matter'
    }

    const boundSeatId = this.lookupBoundSeatId(sid, rootSid)
    if (boundSeatId !== undefined && this.getSeatById(boundSeatId) !== undefined) {
      return 'bound-seat'
    }

    const headerCwd = agent.session.header.cwd
    const preset = this.resolveLiveAgentPreset(agent, rootSid)
    // BUG-708: an explicit non-cabinet preset (e.g. DSH 0.3.0 `chat`) must not be mistaken for
    // the configured default and promoted to the primary-topic role.
    if (preset === undefined) return 'ephemeral'
    const primary = resolvePrimarySeat(this.manifest)
    if (
      headerCwd !== undefined
      && preset === 'cabinet-general'
      && primary !== undefined
      && primary.disabled !== true
      && resolveCanonicalSync(headerCwd, this.activeDeskDir) === resolveCanonicalSync(this.activeDeskDir, this.activeDeskDir)
    ) {
      return 'primary-topic'
    }
    return 'ephemeral'
  }

  /**
   * Resolve the effective `SeatSpec` governing an agent (including spawned specialist subagents,
   * dedicated Matter threads, delegated subagents, and `primary-topic` threads).
   * @param agent - Live agent instance.
   * @returns Effective `SeatSpec` governing security clearance and capabilities.
   */
  resolveEffectiveSeat(agent: Agent): SeatSpec {
    this.observeAgent(agent)
    const sid = String(agent.id)
    const rootSid = this.rootSessionIdOf(sid)

    const subBinding = this.getSubagentSeatBinding(sid)
    if (subBinding !== undefined) {
      const seat = this.getSeatById(subBinding.seatId)
      if (seat !== undefined) return seat
    }

    if (this.getMatterBySessionId(sid) !== undefined) {
      const primary = resolvePrimarySeat(this.manifest)
      if (primary !== undefined) return primary
    }

    const boundSeatId = this.lookupBoundSeatId(sid, rootSid)
    if (boundSeatId !== undefined) {
      const seat = this.getSeatById(boundSeatId)
      if (seat !== undefined) return seat
    }

    if (this.classifySessionRole(agent) === 'primary-topic') {
      const primary = resolvePrimarySeat(this.manifest)
      if (primary !== undefined) return primary
    }

    const preset = this.resolveLiveAgentPreset(agent, rootSid)
    return anonymousSeatForPreset(rootSid, preset ?? this.defaultConfiguredPreset())
  }

  private resolveLiveAgentPreset(agent: Agent, rootSid: string): CabinetPresetId | undefined {
    const ap = getOptionalCtxService(this.ctx, 'agentPresets') as { composedPreset?: (c: Context) => string | undefined } | undefined
    const composed = typeof ap?.composedPreset === 'function' ? ap.composedPreset(agent.ctx) : undefined
    if (composed !== undefined) return isCabinetPreset(composed) ? composed : undefined
    const cachedSelf = this.sessionPreset.get(String(agent.id))
    if (cachedSelf !== undefined) return cachedSelf
    const headerPreset = agent.session.header.agentPreset
    if (headerPreset !== undefined) return isCabinetPreset(headerPreset) ? headerPreset : undefined
    return this.sessionPreset.get(rootSid) ?? this.defaultConfiguredPreset()
  }

  /** Read active `agentPresets.defaultId` so SDK/headless profiles without header preset honor their configured tier. */
  private defaultConfiguredPreset(): CabinetPresetId {
    const raw = (getOptionalCtxService(this.ctx, 'agentPresets') as { readonly defaultId?: unknown } | undefined)?.defaultId
    return typeof raw === 'string' && isCabinetPreset(raw) ? raw : 'cabinet-general'
  }

  /**
   * Return synchronously cached session cwd (falling back to active clean `deskDir`).
   * @param agent - Live agent instance.
   * @returns Resolved working directory path.
   */
  resolveSessionCwd(agent: Agent): string {
    this.observeAgent(agent)
    const sid = String(agent.id)
    const rootSid = this.rootSessionIdOf(sid)
    return this.sessionCwd.get(sid) ?? this.sessionCwd.get(rootSid) ?? this.activeDeskDir
  }

  /**
   * Resolve every knowledge collection permitted for `seat` (shared + seat + explicit mounts + optional topics).
   * @param seat - Seat specification whose clearance and mounts determine visibility.
   * @param includeTopics - Whether to include seat topic directories (`false` by default).
   * @returns Ordered list of permitted knowledge collections.
   */
  resolveSeatKnowledge(seat: SeatSpec, includeTopics = false): readonly ResolvedKnowledgeCollection[] {
    const packLoaded = loadHomePackManifest(this.dataDir)
    const sharedKnowledge = readValueOrUndefined(packLoaded)?.knowledge
    const otherSeatsKnowledge = this.manifest.seats
      .filter(s => s.id !== seat.id)
      .flatMap(s => (s.knowledge ?? []).filter(k => k.scope === 'mount' || k.scope === 'shared'))
    return resolveSeatKnowledgeCollections({
      dataDir: this.dataDir,
      seat,
      boundaries: { userHome: this.userHome, dshHome: this.dshHome, dataDir: this.dataDir },
      ...(sharedKnowledge !== undefined ? { sharedKnowledge } : {}),
      ...(otherSeatsKnowledge.length > 0 ? { otherSeatsKnowledge } : {}),
      includeTopics,
    }).filter(c => c.scope !== 'mount' || isForbiddenAuthorizedDir(c.rootPath, {
      userHome: this.userHome, dshHome: this.dshHome, dataDir: this.dataDir,
    }) === undefined)
  }

  /**
   * Collect all confidential directories whose read/search must mark `confidentialRead` (BUG-374 + P3).
   * @param cwd - Caller working directory used for relative path resolution.
   * @param callerSeatId - Optional caller seat identifier to exclude non-sealed self-private dir.
   * @returns Canonical paths whose read triggers confidential taint.
   */
  getConfidentialRootsForTaint(cwd: string, callerSeatId?: string): readonly string[] {
    const roots = [
      resolveCanonicalSync(this.confidentialDir, cwd),
      resolveCanonicalSync(join(this.dshHome, 'sessions'), cwd),
    ]
    for (const s of this.manifest.seats) {
      for (const d of s.authorizedDirs) {
        if (d.classification === undefined || d.classification === 'confidential') {
          roots.push(resolveCanonicalSync(d.path, cwd))
        }
      }
      for (const col of this.resolveSeatKnowledge(s, false)) {
        if (col.classification === 'confidential') {
          roots.push(resolveCanonicalSync(col.rootPath, cwd))
        }
      }
      if (s.preset !== 'cabinet-external' && (callerSeatId === undefined || s.id !== callerSeatId || s.preset === 'cabinet-sealed')) {
        roots.push(resolveCanonicalSync(join(this.dataDir, 'advisors', s.id), cwd))
      }
    }
    return roots
  }

  /**
   * Determine whether `canonicalPath` belongs to any confidential vault, confidential knowledge
   * collection, cross-seat private dir, or `sessions/`.
   * @param canonicalPath - Symlink-resolved target path.
   * @param cwd - Caller session working directory.
   * @param callerSeatId - Optional caller seat identifier.
   * @returns `true` if reading `canonicalPath` touches confidential material.
   */
  isConfidentialReadTarget(canonicalPath: string, cwd: string, callerSeatId?: string): boolean {
    const caseFold = process.platform === 'darwin' || process.platform === 'win32'
    const fold = (p: string): string => (caseFold ? p.toLowerCase() : p)
    const target = fold(canonicalPath)
    if (this.getConfidentialRootsForTaint(cwd, callerSeatId).some(r => isInsideDir(target, fold(r)))) {
      return true
    }
    const advisorsRoot = fold(resolveCanonicalSync(join(this.dataDir, 'advisors'), cwd))
    if (isInsideDir(target, advisorsRoot)) {
      const callerSeat = callerSeatId !== undefined ? this.getSeatById(callerSeatId) : undefined
      const own = callerSeatId !== undefined
        ? fold(resolveCanonicalSync(join(this.dataDir, 'advisors', callerSeatId), cwd))
        : undefined
      const isOwnNonSealed = own !== undefined && isInsideDir(target, own) && callerSeat?.preset !== 'cabinet-sealed'
      const isExternalSeatDir = this.manifest.seats
        .filter(s => s.preset === 'cabinet-external')
        .some(s => isInsideDir(target, fold(resolveCanonicalSync(join(this.dataDir, 'advisors', s.id), cwd))))
      if (!isOwnNonSealed && !isExternalSeatDir) return true
    }
    return false
  }

  /**
   * Collect all canonical untrusted roots & individual `untrustedFiles` used by both
   * `isUntrustedReadTarget` and recursive-search reverse-containment taint (`BUG-898` SSOT).
   * @param cwd - Caller session working directory used to canonicalize relative roots.
   * @param seat - Effective `SeatSpec` whose `authorizedDirs` and knowledge collections apply.
   * @returns Deduplicated canonical untrusted directory and file paths.
   */
  getUntrustedRootsForTaint(cwd: string, seat: SeatSpec): readonly string[] {
    const roots = new Set<string>()
    roots.add(resolveCanonicalSync(join(this.dshHome, 'attachments'), cwd))
    roots.add(resolveCanonicalSync(join(this.activeDeskDir, 'inbox'), cwd))
    for (const d of seat.authorizedDirs) {
      if (d.trust === 'external-untrusted') roots.add(resolveCanonicalSync(d.path, cwd))
    }
    for (const c of this.resolveSeatKnowledge(seat, false)) {
      const colRoot = resolveCanonicalSync(c.rootPath, cwd)
      if (c.trust === 'external-untrusted') {
        roots.add(colRoot)
      } else if (c.untrustedFiles.length > 0) {
        for (const untrustedPath of c.untrustedFiles) {
          roots.add(resolveCanonicalSync(untrustedPath, colRoot))
        }
      }
    }
    return [...roots]
  }

  /**
   * Determine whether `canonicalPath` falls inside an `external-untrusted` source or attachment root.
   * @param canonicalPath - Symlink-resolved target path.
   * @param cwd - Caller session working directory.
   * @param seat - Effective `SeatSpec` for the reading session.
   * @returns `true` if the target is untrusted external content.
   */
  isUntrustedReadTarget(canonicalPath: string, cwd: string, seat: SeatSpec): boolean {
    const caseFold = process.platform === 'darwin' || process.platform === 'win32'
    const fold = (p: string): string => (caseFold ? p.toLowerCase() : p)
    const target = fold(canonicalPath)
    const attachmentsRoot = fold(resolveCanonicalSync(join(this.dshHome, 'attachments'), cwd))
    if (isInsideDir(target, attachmentsRoot)) return true
    const inboxRoot = fold(resolveCanonicalSync(join(this.activeDeskDir, 'inbox'), cwd))
    if (isInsideDir(target, inboxRoot)) return true
    for (const d of seat.authorizedDirs) {
      if (d.trust === 'external-untrusted' && isInsideDir(target, fold(resolveCanonicalSync(d.path, cwd)))) {
        return true
      }
    }
    const matched = matchKnowledgeCollectionPath(canonicalPath, this.resolveSeatKnowledge(seat, false), caseFold)
    return matched.matched && matched.trust === 'external-untrusted'
  }

  /**
   * Resolve exact canonical host paths of `FileBlock` attachments present in `agent.session`'s own
   * events (V6 Slice 1 / P1-1).
   * @param agent - Live agent instance to inspect for attachment file paths.
   * @returns Unique canonical attachment host paths, or empty array when unavailable.
   */
  async resolveSessionAttachmentPaths(agent: Agent): Promise<readonly string[]> {
    const own = await agent.session.readEvents(agent.session.inheritedEventCount)
    if (own.length === 0) return []
    const attachmentsSvc = getOptionalCtxService(this.ctx, 'attachments') as {
      readonly fileHostPath?: (ref: unknown) => string
      readonly imageHostPath?: (ref: unknown) => string
    } | undefined
    const cwd = this.resolveSessionCwd(agent)
    const out = new Set<string>()
    for (const ev of own) {
      if (ev.type !== 'user/message') continue
      const blocks = ev.data.content
      if (!Array.isArray(blocks)) continue
      for (const raw of blocks) {
        if (raw === null || typeof raw !== 'object') continue
        const block = raw as { readonly type?: unknown; readonly attachment?: unknown }
        if (block.type === 'file' && block.attachment !== undefined && typeof attachmentsSvc?.fileHostPath === 'function') {
          try {
            const p = attachmentsSvc.fileHostPath(block.attachment)
            if (typeof p === 'string' && p.trim() !== '') out.add(resolveCanonicalSync(p, cwd))
          } catch {
            // Ignore malformed attachment refs
          }
        } else if (block.type === 'image' && block.attachment !== undefined && typeof attachmentsSvc?.imageHostPath === 'function') {
          try {
            const p = attachmentsSvc.imageHostPath(block.attachment)
            if (typeof p === 'string' && p.trim() !== '') out.add(resolveCanonicalSync(p, cwd))
          } catch {
            // Ignore malformed attachment refs
          }
        }
      }
    }
    return [...out]
  }

  /**
   * Build the pure synchronous `HardGuardContext` for `checkHardGuardSync` using
   * attachment paths already resolved from this session's own events.
   * @param agent - Live agent instance executing a gated tool.
   * @param allowedAttachmentPaths - Own-session attachment paths resolved asynchronously.
   * @returns Immutable `HardGuardContext` evaluated synchronously by Lite-IFC guards.
   */
  buildHardGuardContext(agent: Agent, allowedAttachmentPaths: readonly string[] = []): HardGuardContext {
    const sid = String(agent.id)
    const seat = this.resolveEffectiveSeat(agent)
    return {
      dshHome: this.dshHome,
      userHome: this.userHome,
      dataDir: this.dataDir,
      deskDir: this.activeDeskDir,
      confidentialDir: this.confidentialDir,
      seat,
      sessionCwd: this.resolveSessionCwd(agent),
      knowledgeCollections: this.resolveSeatKnowledge(seat, false),
      toolPolicy: this.toolPolicySnapshot,
      sessionTaint: this.effectiveSessionTaint(sid),
      ...(this.restrictionFailedSessions.has(sid) ? { restrictionFailed: true } : {}),
      ...(allowedAttachmentPaths.length > 0 ? { allowedAttachmentPaths } : {}),
    }
  }

  /**
   * Resolve the async own-event attachment projection, then build the synchronous guard context.
   * @param agent - Live agent instance executing a gated tool.
   * @returns Immutable guard context with attachment paths resolved from this session's own events.
   */
  async resolveHardGuardContext(agent: Agent): Promise<HardGuardContext> {
    return this.buildHardGuardContext(agent, await this.resolveSessionAttachmentPaths(agent))
  }

  /**
   * Mark a live session as fail-closed restricted in `checkHardGuardSync` when `tools.restrict()` fails on bind.
   * @param sessionId - Session identifier to lock down.
   */
  markSessionRestrictionFailed(sessionId: string): void {
    this.restrictionFailedSessions.add(sessionId)
  }

  /**
   * Clear any fail-closed restriction fallback flag after `tools.restrict()` succeeds or the agent disposes.
   * @param sessionId - Session identifier to clear.
   */
  clearSessionRestrictionFailed(sessionId: string): void {
    this.restrictionFailedSessions.delete(sessionId)
  }

  /**
   * Check whether a session is currently locked down due to an initial `tools.restrict()` failure.
   * @param sessionId - Session identifier to inspect.
   * @returns True when non-host tools must fail-closed in `checkHardGuardSync`.
   */
  isSessionRestrictionFailed(sessionId: string): boolean {
    return this.restrictionFailedSessions.has(sessionId)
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
   * Determine whether shared MCP resource operations (`list_mcp_resources` / `read_mcp_resource`)
   * may access `server` under `seat`'s policy.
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
   * Rejects duplicate IDs, missing `pack.yaml`, symlinks escaping `packDir`, and unsafe integrations.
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

  private readonly turnIntentListeners = new Set<(sessionId: string, intent: SessionTurnIntent) => void>()
  private readonly sessionBindingListeners = new Set<() => void>()
  private readonly verificationOutcomeListeners = new Set<(event: VerificationOutcomeEvent) => void>()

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
   * Snapshot and cache a workspace- or authorized-dir-contained file read/write during `sessionId`
   * so `verify_deliverable` can automatically detect source drift (B15) without manual hashes.
   * @param sessionId - Active session identifier owning the read/write observation.
   * @param canonicalPath - Canonical absolute path of the read or written file.
   * @param workspace - Optional active session working directory allowed as a containment root.
   * @param extraRoots - Optional seat `authorizedDirs` paths allowed as containment roots.
   */
  recordSessionFileRead(
    sessionId: string,
    canonicalPath: string,
    workspace?: string,
    extraRoots?: readonly string[],
  ): void {
    const candidates: string[] = []
    if (workspace !== undefined) candidates.push(resolveCanonicalSync(workspace, '/'))
    candidates.push(resolveCanonicalSync(this.activeDeskDir, '/'))
    for (const extra of extraRoots ?? []) {
      candidates.push(resolveCanonicalSync(extra, '/'))
    }
    const root = candidates.find(dir => isInsideDir(canonicalPath, dir))
    if (root === undefined) return
    const snaps = snapshotSourceFiles(root, [canonicalPath])
    const snap = snaps[0]
    if (snap === undefined) return
    let bucket = this.sessionReadFingerprints.get(sessionId)
    if (bucket === undefined) {
      bucket = new Map<string, SourceFingerprint>()
      this.sessionReadFingerprints.set(sessionId, bucket)
    }
    // Maintain bounded LRU insertion order (cap 128 files per session).
    bucket.delete(canonicalPath)
    bucket.set(canonicalPath, snap)
    if (bucket.size > 128) {
      const oldest = bucket.keys().next().value
      if (oldest !== undefined) bucket.delete(oldest)
    }
  }

  /**
   * Return all cached read fingerprints for `sessionId` keyed by canonical file path.
   * @param sessionId - Target session identifier.
   * @returns Read-only map from canonical path to `SourceFingerprint`, or `undefined` when empty.
   */
  getSessionFileReads(sessionId: string): ReadonlyMap<string, SourceFingerprint> | undefined {
    return this.sessionReadFingerprints.get(sessionId)
  }

  /**
   * Release cached read fingerprints when a session/agent is disposed.
   * @param sessionId - Disposed session identifier.
   */
  clearSessionFileReads(sessionId: string): void {
    this.sessionReadFingerprints.delete(sessionId)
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

  /**
   * Subscribe to synchronous seat-session binding mutations and return an unsubscribe callback.
   * @param listener - Callback invoked whenever seat bindings or matters commit.
   * @returns Disposer function removing `listener`.
   */
  onSessionBindingChange(listener: () => void): () => void {
    this.sessionBindingListeners.add(listener)
    return () => { this.sessionBindingListeners.delete(listener) }
  }

  private notifySessionBindingChange(): void {
    for (const listener of [...this.sessionBindingListeners]) listener()
  }

  /**
   * Subscribe to per-session turn intent changes (deep/quick mode and one-shot delegation).
   * @param listener - Callback invoked with `(sessionId, nextIntent)`.
   * @returns Disposer function removing `listener`.
   */
  onTurnIntentChange(listener: (sessionId: string, intent: SessionTurnIntent) => void): () => void {
    this.turnIntentListeners.add(listener)
    return () => { this.turnIntentListeners.delete(listener) }
  }

  /**
   * Read the current turn intent for `sessionId` (defaults to `quick`).
   * @param sessionId - Target session identifier.
   * @returns Stored or default `SessionTurnIntent`.
   */
  getTurnIntent(sessionId: string): SessionTurnIntent {
    return this.turnIntents.get(sessionId) ?? { depthMode: 'quick' }
  }

  /**
   * Update and broadcast per-session turn intent (`depthMode` / `delegateSeatId`).
   * @param sessionId - Target session identifier.
   * @param patch - Partial turn intent fields (`null` clears `delegateSeatId`).
   * @returns Updated `SessionTurnIntent` snapshot.
   */
  setTurnIntent(
    sessionId: string,
    patch: { readonly depthMode?: TurnDepthMode; readonly delegateSeatId?: string | null },
  ): SessionTurnIntent {
    const prev = this.getTurnIntent(sessionId)
    const nextDepth: TurnDepthMode = patch.depthMode ?? prev.depthMode
    const explicitDepth = patch.depthMode !== undefined ? true : prev.explicitDepth
    const nextDelegate = patch.delegateSeatId === null
      ? undefined
      : (patch.delegateSeatId !== undefined ? patch.delegateSeatId : prev.delegateSeatId)
    const next: SessionTurnIntent = {
      depthMode: nextDepth,
      ...(explicitDepth === true ? { explicitDepth: true } : {}),
      ...(nextDelegate !== undefined ? { delegateSeatId: nextDelegate } : {}),
    }
    this.turnIntents.set(sessionId, next)
    for (const listener of this.turnIntentListeners) listener(sessionId, next)
    return next
  }

  /**
   * Snapshot all active per-session turn intents keyed by session ID.
   * @returns Record mapping session IDs to their `SessionTurnIntent`.
   */
  getAllTurnIntents(): Readonly<Record<string, SessionTurnIntent>> {
    return Object.fromEntries(this.turnIntents.entries())
  }

  private lookupBoundSeatId(sessionId: string, rootSid = this.rootSessionIdOf(sessionId)): string | undefined {
    return this.sessionSeatId.get(sessionId) ?? this.sessionSeatId.get(rootSid) ?? this.retiredSeatIdOf(sessionId)
  }

  private resolveTurnDelegateGuidance(sessionId: string, target: SeatSpec): string | undefined {
    if (this.getSubagentSeatBinding(sessionId) !== undefined) return undefined
    const isMatter = this.getMatterBySessionId(sessionId) !== undefined
    const rootSid = this.rootSessionIdOf(sessionId)
    const boundSeatId = this.lookupBoundSeatId(sessionId, rootSid)
    const primary = resolvePrimarySeat(this.manifest)
    const boundSeat = boundSeatId !== undefined ? this.getSeatById(boundSeatId) : undefined
    const liveAgent = this.ctx.get('agents')?.list().find(a => String(a.id) === sessionId)
    if (!isMatter && boundSeat === undefined && liveAgent !== undefined && this.classifySessionRole(liveAgent) === 'ephemeral') {
      return undefined
    }
    const authority = isMatter ? primary : (boundSeat ?? primary)
    if (
      authority === undefined
      || authority.disabled === true
      || !authority.canDispatch
      || target.id === authority.id
      || !authority.canConsult.includes(target.id)
    ) {
      return undefined
    }
    const isNonPrimaryBoundSeat = boundSeat !== undefined && primary !== undefined && boundSeat.id !== primary.id
    if (isMatter || isNonPrimaryBoundSeat) {
      return `The principal requested collaborating with advisor "${target.displayName}" (id: ${target.id}) on this turn: dispatch specialist work via cabinet_ask(to="${target.id}") instead of guessing in your head.`
    }
    return `The principal requested collaborating with advisor "${target.displayName}" (id: ${target.id}) on this turn: prefer opening or continuing a dedicated Matter via cabinet_open_matter(initialSeat="${target.id}", ...) instead of dispatching heavy deliverables directly in the Lobby or guessing in your head.`
  }

  /**
   * Consume concise per-user-turn guidance (B8-safe; does not mutate frozen prompt prefix)
   * when the principal explicitly chose `deep` thinking or selected a specialist collaborator.
   * @param sessionId - Live session identifier.
   * @param latestUserTurnKey - Monotonic key preventing duplicate injection on retries.
   * @param opts - Optional abort signal and commit predicate for pre-commit rollback.
   * @returns Formatted turn intent block, or `undefined` when no guidance applies.
   */
  consumeTurnGuidance(
    sessionId: string,
    latestUserTurnKey: string | number,
    opts?: { readonly signal?: AbortSignal; readonly isCommitted?: () => boolean },
  ): string | undefined {
    if (this.lastGuidedTurnSeq.get(sessionId) === latestUserTurnKey) return undefined
    const intent = this.getTurnIntent(sessionId)
    const notes: string[] = []
    if (intent.depthMode === 'deep') {
      notes.push('The principal selected "深想" (Deep Thinking) for this turn: analyze core tensions, key dimensions, and provide a structured judgment/framework first, then ask at most 1 decisive clarifying question instead of bouncing back a generic questionnaire.')
    }
    const savedDelegate = intent.delegateSeatId
    if (savedDelegate !== undefined) {
      const target = this.getSeatById(savedDelegate)
      if (target !== undefined && target.disabled !== true) {
        const line = this.resolveTurnDelegateGuidance(sessionId, target)
        if (line !== undefined) notes.push(line)
      }
      // One-shot specialist selection clears after the turn starts
      this.turnIntents.set(sessionId, {
        depthMode: intent.depthMode,
        ...(intent.explicitDepth === true ? { explicitDepth: true } : {}),
      })
    }
    if (notes.length === 0) return undefined
    this.lastGuidedTurnSeq.set(sessionId, latestUserTurnKey)
    if (opts?.signal !== undefined) {
      const rollback = (): void => {
        if (opts.isCommitted?.() === true) return
        if (this.lastGuidedTurnSeq.get(sessionId) === latestUserTurnKey) {
          this.lastGuidedTurnSeq.delete(sessionId)
        }
        if (savedDelegate !== undefined) {
          const cur = this.getTurnIntent(sessionId)
          if (cur.delegateSeatId === undefined) {
            this.turnIntents.set(sessionId, { ...cur, delegateSeatId: savedDelegate })
          }
        }
      }
      if (opts.signal.aborted) {
        rollback()
        return undefined
      }
      opts.signal.addEventListener('abort', rollback, { once: true })
    }
    return `[Turn Intent Guidance]\n${notes.map(n => `- ${n}`).join('\n')}`
  }

  /**
   * Read or cache the frozen Hot Memory snapshot for a root session (B8 Prompt Cache).
   * @param sessionId - Root or child session identifier.
   * @param seatId - Seat whose charter owns the snapshot; stored as the sole invalidation key.
   * @param build - Factory invoked once on cache miss to build the frozen snapshot string.
   * @returns Cached or newly built frozen snapshot string.
   */
  getOrFreezeSnapshot(sessionId: string, seatId: string, build: () => string): string {
    const existing = this.frozenSnapshots.get(sessionId)
    if (existing !== undefined && this.frozenSnapshotSeats.get(sessionId) === seatId) return existing
    const built = build()
    this.frozenSnapshots.set(sessionId, built)
    this.frozenSnapshotSeats.set(sessionId, seatId)
    this.sessionMemoryRev.set(sessionId, this.memoryRev)
    return built
  }

  /** Drop both halves of a frozen snapshot entry (text + owning seat). */
  private dropFrozenSnapshot(sessionId: string): void {
    this.frozenSnapshots.delete(sessionId)
    this.frozenSnapshotSeats.delete(sessionId)
  }

  /**
   * Return declarative pack organization policy (falling back to hub-and-spoke auto-connect defaults).
   * @returns Effective `PackOrganizationSpec`.
   */
  getPackOrganization(): PackOrganizationSpec {
    const loaded = loadHomePackManifest(this.dataDir)
    if (loaded.kind === 'ok') return loaded.value.organization
    const primary = resolvePrimarySeat(this.manifest)
    return {
      topology: 'hub-and-spoke',
      primarySeatId: primary?.id ?? '',
      autoConnectNewSeatsToPrimary: true,
    }
  }

  /**
   * Register a per-provider skill invalidation callback (BUG-442).
   * @param fn - Callback notified when seat skills change.
   * @returns Disposer function unregistering `fn`.
   */
  registerSkillInvalidator(fn: (seatId?: string) => void): () => void {
    this.skillInvalidators.add(fn)
    return () => { this.skillInvalidators.delete(fn) }
  }

  /**
   * Invalidate cached skill catalogs for live sessions (`seatId` omitted = all seats) so
   * new/edited skills hot-reload on next `agent/pre-step`.
   * @param seatId - Optional seat filter limiting invalidation scope.
   */
  invalidateSkillCatalog(seatId?: string): void {
    for (const fn of this.skillInvalidators) {
      try {
        fn(seatId)
      } catch {
        // Isolate individual provider errors
      }
    }
  }

  /**
   * Initialize baseline `sessionMemoryRev` once for a newly bound session (BUG-444).
   * @param sessionId - Session identifier to initialize.
   */
  initSessionMemoryRev(sessionId: string): void {
    if (!this.sessionMemoryRev.has(sessionId)) {
      this.sessionMemoryRev.set(sessionId, this.memoryRev)
    }
  }

  /**
   * Refresh prompt snapshot state after declarative seat or `SOUL.md` edits.
   * @param seatId - Optional seat filter for scoped invalidation and memory delta scoping.
   * @param summary - Optional concise memory-delta notice emitted on live sessions' next turn.
   */
  refreshSeatSnapshot(seatId?: string, summary?: string): void {
    const liveAgents = this.ctx.get('agents')?.list() ?? []
    const nonBlankSids = new Set<string>()
    for (const agent of liveAgents) {
      const sid = String(agent.id)
      const derived = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
      if (derived.some(m => m.role === 'user' || m.role === 'assistant')) {
        nonBlankSids.add(sid)
      }
    }
    for (const sid of [...this.frozenSnapshots.keys()]) {
      // Seat-scoped edits (SOUL/routing/capabilities) must reach a live conversation; a stale
      // frozen charter is a safety lie even though it costs a prompt-cache miss.
      if (seatId === undefined && nonBlankSids.has(sid)) continue
      if (seatId === undefined) {
        this.dropFrozenSnapshot(sid)
        continue
      }
      // The seat recorded at freeze time is the single owner of snapshot identity: matter,
      // primary-topic, retired, and bound sessions all invalidate through the same key.
      if (this.frozenSnapshotSeats.get(sid) === seatId) {
        this.dropFrozenSnapshot(sid)
      }
    }
    this.invalidateSkillCatalog(seatId)
    if (summary !== undefined && summary.trim() !== '') {
      this.recordMemoryChange(summary, seatId !== undefined ? { seatId } : undefined)
    }
  }

  /**
   * Drop cached snapshot when a session disposes or explicitly refreshes.
   * @param sessionId - Session identifier whose cached snapshot and revision cursor are cleared.
   */
  clearSessionSnapshot(sessionId: string): void {
    this.dropFrozenSnapshot(sessionId)
    this.sessionMemoryRev.delete(sessionId)
  }

  /**
   * Invalidate a session's cached Hot Memory snapshot on compaction while synchronizing
   * `sessionMemoryRev` to `memoryRev` so the next `systemPrompt.assemble` rebuilds fresh
   * memory cleanly without emitting redundant incremental delta notices.
   * @param sessionId - Session identifier whose frozen prompt snapshot should be rebuilt.
   */
  invalidateSessionPromptSnapshot(sessionId: string): void {
    this.dropFrozenSnapshot(sessionId)
    this.sessionMemoryRev.set(sessionId, this.memoryRev)
  }

  /**
   * Record a live memory change so eligible sessions receive a B8-safe incremental delta on their next turn (BUG-283).
   * @param summary - Concise summary describing the memory update.
   * @param scope - Optional scope narrowing delivery to a specific `seatId`.
   * @returns Current monotonic memory revision after applying the change.
   */
  recordMemoryChange(summary: string, scope?: { readonly seatId?: string }): number {
    const cleaned = summary.replace(/[\r\n]+/g, ' ').trim().slice(0, 140)
    if (cleaned === '') return this.memoryRev
    this.memoryRev += 1
    this.memoryDeltas.push({
      rev: this.memoryRev,
      summary: cleaned,
      ...(scope?.seatId !== undefined ? { seatId: scope.seatId } : {}),
    })
    if (this.memoryDeltas.length > 20) this.memoryDeltas.splice(0, this.memoryDeltas.length - 20)
    return this.memoryRev
  }

  /**
   * Return the current monotonic memory revision counter.
   * @returns Current `memoryRev` counter.
   */
  getMemoryRevision(): number {
    return this.memoryRev
  }

  /**
   * Consume unseen memory deltas eligible for `sessionId` (<= 400 chars) without skipping truncated entries (BUG-283).
   * @param sessionId - Session consuming incremental deltas.
   * @param seatId - Optional seat ID used to match seat-scoped deltas.
   * @returns Formatted delta block, or `undefined` when no eligible unseen deltas remain.
   */
  consumeMemoryDeltaForSession(sessionId: string, seatId?: string): string | undefined {
    const last = this.sessionMemoryRev.get(sessionId) ?? 0
    if (this.memoryRev <= last) return undefined
    const unseen = this.memoryDeltas.filter(d => d.rev > last)
    if (unseen.length === 0) {
      this.sessionMemoryRev.set(sessionId, this.memoryRev)
      return undefined
    }
    const eligible = unseen.filter(d => d.seatId === undefined || (seatId !== undefined && d.seatId === seatId))
    const lastUnseen = unseen[unseen.length - 1]
    if (eligible.length === 0) {
      if (lastUnseen !== undefined) this.sessionMemoryRev.set(sessionId, lastUnseen.rev)
      return undefined
    }
    const header = '[Cabinet Memory Update — apply on this and future turns]'
    const lines: string[] = [header]
    let total = header.length
    let consumedRev = last
    for (const item of eligible) {
      const line = `- ${item.summary}`
      if (total + line.length + 1 > 395) break
      lines.push(line)
      total += line.length + 1
      consumedRev = item.rev
    }
    if (consumedRev > last) {
      this.sessionMemoryRev.set(sessionId, consumedRev)
    }
    return lines.length > 1 ? lines.join('\n') : undefined
  }

  private reindexManifestSessions(): void {
    this.sessionSeatId.clear()
    for (const seat of this.manifest.seats) {
      if (seat.currentSessionId !== undefined) {
        this.sessionSeatId.set(seat.currentSessionId, seat.id)
      }
    }
    // Round-2 BUG-714/726: retired chapters are seat-bound too. Re-index them so a rotated
    // session is never mistaken for a primary-topic (which would consolidate a seat's private
    // transcript into the primary seat's MEMORY.md after the sessionSeatId map is rebuilt).
    for (const seat of this.manifest.seats) {
      for (const retired of seat.retiredSessionIds ?? []) {
        if (!this.sessionSeatId.has(retired)) this.sessionSeatId.set(retired, seat.id)
      }
    }
    this.notifySessionBindingChange()
  }

  /** Resolve the seat that owns a retired session chapter recorded on the manifest. */
  private retiredSeatIdOf(sessionId: string): string | undefined {
    for (const seat of this.manifest.seats) {
      if (seat.retiredSessionIds?.includes(sessionId) === true) return seat.id
    }
    return undefined
  }
}
