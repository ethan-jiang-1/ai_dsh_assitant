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
import { SafeBoundaryFs, asRelativePath, openExistingBoundaryOrAbsent, readValueOrUndefined } from '../core/safety/index.ts'
import { findMatterById, findMatterBySessionId, findSeatBindingInMatters, isCabinetPreset, isMatterWithinContinuationWindow, loadCabinetManifest, loadDispatchRecords, loadEffectiveCabinetManifest, loadHomePackManifest, loadMatters, resolveBlueprintPackLocation, resolvePrimarySeat, saveCabinetManifest, validateDeskDir } from '../core/roster/index.ts'
import { CabinetKnowledgeIndex, matchKnowledgeCollectionPath, resolveSeatKnowledgeCollections } from '../core/knowledge/index.ts'
import { bootstrapCabinetHome } from '../core/brain/index.ts'
import { SubagentWriteOwnership, TAINT_STATE_RELATIVE_PATH, TaintTracker, TurnCircuitBreaker, TurnWriteBudget, WriteApproverState, expandTildePath, isInsideDir, loadHomeToolPolicies, resolveCanonicalSync, isForbiddenAuthorizedDir } from '../core/ifc/index.ts'
import type { PackOrganizationSpec } from '../core/roster/index.ts'
import type { CabinetSessionRole } from '../core/brain/index.ts'
import type { HardGuardContext, TurnCircuitBreakerConfig } from '../core/ifc/index.ts'
import type { DeliverableVerifier, SourceFingerprint } from '../core/verify/index.ts'
import type { CabinetManifest, CabinetPresetId, MatterRecord, ResolvedKnowledgeCollection, SeatSpec, ToolPolicyDecision, ToolPolicyRuleInput, ToolPolicySnapshot } from '../core/types.ts'
import {
  HostExtensionRegistry,
  type CabinetPackSource,
  type VerificationOutcomeEvent,
} from './host-extension-registry.ts'
import { loadRoutineSessions } from './routine-sessions.ts'
import { cabinetLogger, getOptionalCtxService, installCabinetHostLogger, type CabinetHostLogger } from './observability.ts'
import { KeyedSerialQueue } from './serial-queue.ts'
import {
  SessionPromptState,
  type SessionTurnIntent,
  type TurnDepthMode,
} from './session-prompt-state.ts'

export type { CabinetPackSource, SessionTurnIntent, TurnDepthMode, VerificationOutcomeEvent }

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
  private readonly sessionCreatedAt = new Map<string, number>()
  private readonly inFlightWrites = new Set<Promise<void>>()
  /** Per-key FIFO async serializer tracking all queued and active writes for teardown drain. */
  readonly writeQueue = new KeyedSerialQueue()
  private readonly extensions: HostExtensionRegistry
  private readonly promptState: SessionPromptState
  private readonly restrictionFailedSessions = new Set<string>()
  /** Optional Layer 2 DNS lookup override used by tests for SSRF guards. */
  readonly ssrfLookup?: (hostname: string) => Promise<readonly string[]>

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
          for (const retired of s.retiredSessionIds ?? []) ids.add(retired)
        }
        const now = Date.now()
        for (const m of this.mattersCache) {
          // Active matters AND archived matters still inside the 30-day reopen window must survive
          // LRU eviction; otherwise reopening an old matter hands the model a clean transcript.
          if (!isMatterWithinContinuationWindow(m, now)) continue
          ids.add(m.sessionId)
          if (m.specialistChildren !== undefined) {
            for (const cid of Object.values(m.specialistChildren)) ids.add(cid)
          }
        }
        const agents = this.ctx.get('agents')
        if (agents !== undefined) {
          for (const agent of agents.list()) {
            if (this.classifySessionRole(agent) === 'primary-topic') ids.add(String(agent.id))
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
        packageDir: this.packageDir,
      })
    }
    let loaded = load()
    if (loaded.kind === 'corrupt' || loaded.kind === 'escaped' || loaded.kind === 'unreadable') {
      const detail = 'reason' in loaded ? loaded.reason : loaded.kind
      throw new Error(`cabinet-host: refusing to start with invalid cabinet.yaml (${detail})`)
    }
    const loadedDesk = readValueOrUndefined(loaded)?.deskDir
    let canonicalLoadedDesk: string | undefined
    if (loadedDesk !== undefined) {
      const checkedLoadedDesk = validateDeskDir(loadedDesk, {
        dataDir: this.dataDir,
        dshHome: this.dshHome,
        userHome: this.userHome,
        packageDir: this.packageDir,
      })
      if (!checkedLoadedDesk.ok) {
        throw new Error(`cabinet-host: refusing invalid cabinet.yaml deskDir "${loadedDesk}" (${checkedLoadedDesk.error})`)
      }
      canonicalLoadedDesk = checkedLoadedDesk.canonicalPath
    }
    let canonicalConfigDesk: string | undefined
    if (config.deskDir !== undefined) {
      const checkedConfigDesk = validateDeskDir(config.deskDir, {
        dataDir: this.dataDir,
        dshHome: this.dshHome,
        userHome: this.userHome,
        packageDir: this.packageDir,
      })
      if (!checkedConfigDesk.ok) {
        throw new Error(`cabinet-host: refusing invalid config.deskDir "${config.deskDir}" (${checkedConfigDesk.error})`)
      }
      canonicalConfigDesk = checkedConfigDesk.canonicalPath
    }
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
    const deskHint = resolve(canonicalLoadedDesk ?? canonicalConfigDesk ?? envDesk ?? join(this.dataDir, 'desk'))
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

    this.activeDeskDir = resolve(canonicalLoadedDesk ?? this.manifest.deskDir ?? canonicalConfigDesk ?? envDesk ?? deskHint)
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
    this.extensions = new HostExtensionRegistry({
      ctx,
      dataDir: this.dataDir,
      userToolPolicies: loadedPolicies.value,
      getManifest: () => this.manifest,
    })
    this.promptState = new SessionPromptState({
      getActiveDeskDir: () => this.activeDeskDir,
      getManifest: () => this.manifest,
      getSeatById: seatId => this.getSeatById(seatId),
      getSubagentSeatBinding: childSid => this.getSubagentSeatBinding(childSid),
      getMatterBySessionId: sid => this.getMatterBySessionId(sid),
      rootSessionIdOf: sid => this.rootSessionIdOf(sid),
      lookupBoundSeatId: (sid, rootSid) => this.lookupBoundSeatId(sid, rootSid),
      classifySessionRole: agent => this.classifySessionRole(agent),
      listLiveAgents: () => this.ctx.get('agents')?.list() ?? [],
    })
    this.reindexManifestSessions()
    this.reloadMattersAndBindings()

    // Drain in-flight local disk writes FIRST before closing indexes/loggers on plugin teardown.
    ctx.effect(() => async () => {
      await this.drainWrites()
      this.extensions.dispose()
      this.promptState.dispose()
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
   * Reload `cabinet.yaml` (plus the active pack overlay) from disk after out-of-band edit/repair,
   * refreshing the in-memory revision so subsequent CAS retries are not stuck (B1-P1-6).
   * @returns The freshly loaded manifest snapshot.
   */
  reloadManifestFromDisk(): CabinetManifest {
    const loaded = loadEffectiveCabinetManifest(this.dataDir, {
      dataDir: this.dataDir,
      dshHome: this.dshHome,
      userHome: this.userHome,
      packageDir: this.packageDir,
    })
    if (loaded.kind !== 'ok') {
      const detail = loaded.kind === 'corrupt' ? loaded.reason : loaded.kind
      throw new Error(`cabinet-host: cannot reload cabinet.yaml (${detail})`)
    }
    this.manifest = loaded.value
    if (loaded.value.deskDir !== undefined) {
      this.activeDeskDir = resolve(loaded.value.deskDir)
      this.observability.setDeskDir(this.activeDeskDir)
    }
    this.reindexManifestSessions()
    this.notifySessionBindingChange()
    return loaded.value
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
    if (typeof header.createdAt === 'number' && Number.isFinite(header.createdAt)) {
      this.sessionCreatedAt.set(sid, header.createdAt)
    }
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
   * @param sessionCreatedAtMs - Optional `SessionHeader.createdAt` used to apply the LRU eviction watermark.
   * @returns Effective untrusted/confidential taint state.
   */
  effectiveSessionTaint(sessionId: string, sessionCreatedAtMs?: number): ReturnType<TaintTracker['effective']> {
    const ancestors = this.getSubagentSeatBinding(sessionId) !== undefined ? [] : this.parentChainOf(sessionId)
    const createdAt = sessionCreatedAtMs ?? this.sessionCreatedAt.get(sessionId)
    return this.taint.effective(sessionId, ancestors, createdAt)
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
    const otherSeats = this.manifest.seats.filter(s => s.id !== seat.id)
    const otherSeatsKnowledge = otherSeats
      .flatMap(s => (s.knowledge ?? []).filter(k => k.scope === 'mount' || k.scope === 'shared'))
    const otherSeatsAuthorizedDirs = otherSeats.flatMap(s => s.authorizedDirs)
    return resolveSeatKnowledgeCollections({
      dataDir: this.dataDir,
      seat,
      boundaries: { userHome: this.userHome, dshHome: this.dshHome, dataDir: this.dataDir },
      ...(sharedKnowledge !== undefined ? { sharedKnowledge } : {}),
      ...(otherSeatsKnowledge.length > 0 ? { otherSeatsKnowledge } : {}),
      ...(otherSeatsAuthorizedDirs.length > 0 ? { otherSeatsAuthorizedDirs } : {}),
      includeTopics,
    }).filter(c => c.scope !== 'mount' || isForbiddenAuthorizedDir(c.rootPath, {
      userHome: this.userHome, dshHome: this.dshHome, dataDir: this.dataDir,
    }) === undefined)
  }

  /**
   * Other seats' confidential `authorizedDirs` and confidential knowledge roots (B2-P1-1, B2-P2-3).
   * Recursive search tools must never traverse these even when the caller's own root covers an
   * ancestor; they are excluded from this seat's `kb_search` surface by the same floor.
   * @param seat - Effective seat whose own grants are excluded from the list.
   * @returns Canonical root paths that are private/confidential to other seats.
   */
  getOtherSeatSensitiveRoots(seat: SeatSpec): readonly string[] {
    const roots = new Set<string>()
    for (const other of this.manifest.seats) {
      if (other.id === seat.id) continue
      for (const dir of other.authorizedDirs) {
        if (dir.classification === undefined || dir.classification === 'confidential') {
          roots.add(resolveCanonicalSync(dir.path, this.activeDeskDir))
        }
      }
      for (const spec of other.knowledge ?? []) {
        if (spec.classification !== 'confidential' || spec.scope === 'seat') continue
        const abs = spec.scope === 'mount'
          ? expandTildePath(spec.path, this.userHome)
          : join(this.dataDir, spec.path)
        roots.add(resolveCanonicalSync(abs, this.activeDeskDir))
      }
    }
    return [...roots]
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
    // B2-P1-4: web-tainted/external dispatch spill files are untrusted data by construction.
    roots.add(resolveCanonicalSync(join(this.dataDir, 'shared', 'dispatches', 'untrusted'), cwd))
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
    const untrustedSpillRoot = fold(resolveCanonicalSync(join(this.dataDir, 'shared', 'dispatches', 'untrusted'), cwd))
    if (isInsideDir(target, untrustedSpillRoot)) return true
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
      otherSeatSensitiveRoots: this.getOtherSeatSensitiveRoots(seat),
      toolPolicy: this.extensions.listToolPolicies(),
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
    return this.extensions.registerToolPolicy(sourceId, rules)
  }

  /**
   * Return the compiled active Sentinel {@link ToolPolicySnapshot} (builtin + companion + user YAML).
   * @returns Compiled `ToolPolicySnapshot`.
   */
  listToolPolicies(): ToolPolicySnapshot {
    return this.extensions.listToolPolicies()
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
    return this.extensions.evaluateToolPolicy(seat, toolName, args)
  }

  /**
   * Determine whether `server` (`mcp:<server>` prompt section / tool surface) is visible to `seat`.
   * @param seat - Effective seat specification.
   * @param server - Target MCP server name.
   * @returns True when `server` has policy authorization for `seat.preset`.
   */
  isMcpServerVisibleToSeat(seat: Pick<SeatSpec, 'id' | 'preset'>, server: string): boolean {
    return this.extensions.isMcpServerVisibleToSeat(seat, server)
  }

  /**
   * Determine whether shared MCP resource operations (`list_mcp_resources` / `read_mcp_resource`)
   * may access `server` under `seat`'s policy.
   * @param seat - Effective seat specification.
   * @param server - Target MCP server name.
   * @returns True when `server` is allowed for `seat.preset`.
   */
  isMcpResourceServerAllowed(seat: Pick<SeatSpec, 'id' | 'preset'>, server: string): boolean {
    return this.extensions.isMcpResourceServerAllowed(seat, server)
  }

  /**
   * Determine whether `seat` is permitted to use at least one MCP resource server.
   * @param seat - Effective seat specification.
   * @returns True when shared MCP resource tools stay visible in `seat`'s tool schema set.
   */
  hasAnyAllowedMcpResourceServer(seat: Pick<SeatSpec, 'id' | 'preset'>): boolean {
    return this.extensions.hasAnyAllowedMcpResourceServer(seat)
  }

  /**
   * Unified surface visibility predicate shared by tool schema restriction and prompt section pruning.
   * @param seat - Effective seat specification.
   * @param toolName - Tool identifier to test.
   * @returns True when `toolName` should remain visible on `seat`.
   */
  isToolAllowedInSeatSurface(seat: Pick<SeatSpec, 'id' | 'preset'>, toolName: string): boolean {
    return this.extensions.isToolAllowedInSeatSurface(seat, toolName)
  }

  /**
   * Subscribe to active Sentinel `ToolPolicy` recompilations and return an unsubscribe callback.
   * @param listener - Callback invoked whenever companion tool policies register or unregister.
   * @returns Disposer removing `listener`.
   */
  onToolPolicyChange(listener: () => void): () => void {
    return this.extensions.onToolPolicyChange(listener)
  }

  /**
   * Register a validated companion blueprint {@link CabinetPackSource} and return a cleanup disposer.
   * Rejects duplicate IDs, missing `pack.yaml`, symlinks escaping `packDir`, and unsafe integrations.
   * @param source - Blueprint pack source descriptor to register.
   * @returns Synchronous disposer removing `source.id` on plugin unload.
   */
  registerPackSource(source: CabinetPackSource): () => void {
    return this.extensions.registerPackSource(source)
  }

  /**
   * List all active companion blueprint pack sources sorted by ID.
   * @returns Read-only snapshot of registered {@link CabinetPackSource} entries.
   */
  listPackSources(): readonly CabinetPackSource[] {
    return this.extensions.listPackSources()
  }

  /**
   * Register a custom {@link DeliverableVerifier} executed alongside built-in checks in `verify_deliverable`.
   * @param verifier - Pluggable verifier specification (`id`, optional `priority`/`match`, `verify`).
   * @returns Synchronous disposer unregistering `verifier.id` on plugin unload.
   */
  registerDeliverableVerifier(verifier: DeliverableVerifier): () => void {
    return this.extensions.registerDeliverableVerifier(verifier)
  }

  /**
   * List all active {@link DeliverableVerifier} hooks sorted deterministically by `(priority ?? 100, id)`.
   * @returns Ordered array of registered deliverable verifiers.
   */
  listDeliverableVerifiers(): readonly DeliverableVerifier[] {
    return this.extensions.listDeliverableVerifiers()
  }

  private readonly sessionBindingListeners = new Set<() => void>()

  /**
   * Subscribe to structured `verify_deliverable` outcomes and return an unsubscribe callback.
   * @param listener - Callback invoked with the structured verification outcome.
   * @returns Disposer function removing `listener`.
   */
  onVerificationOutcome(listener: (event: VerificationOutcomeEvent) => void): () => void {
    return this.extensions.onVerificationOutcome(listener)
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
    this.promptState.recordSessionFileRead(sessionId, canonicalPath, workspace, extraRoots)
  }

  /**
   * Return all cached read fingerprints for `sessionId` keyed by canonical file path.
   * @param sessionId - Target session identifier.
   * @returns Read-only map from canonical path to `SourceFingerprint`, or `undefined` when empty.
   */
  getSessionFileReads(sessionId: string): ReadonlyMap<string, SourceFingerprint> | undefined {
    return this.promptState.getSessionFileReads(sessionId)
  }

  /**
   * Release cached read fingerprints when a session/agent is disposed.
   * @param sessionId - Disposed session identifier.
   */
  clearSessionFileReads(sessionId: string): void {
    this.promptState.clearSessionFileReads(sessionId)
  }

  /**
   * Broadcast a structured `verify_deliverable` outcome to registered host observers.
   * @param event - Structured outcome produced by `verify_deliverable`.
   */
  emitVerificationOutcome(event: VerificationOutcomeEvent): void {
    this.extensions.emitVerificationOutcome(event)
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
    return this.promptState.onTurnIntentChange(listener)
  }

  /**
   * Read the current turn intent for `sessionId` (defaults to `quick`).
   * @param sessionId - Target session identifier.
   * @returns Stored or default `SessionTurnIntent`.
   */
  getTurnIntent(sessionId: string): SessionTurnIntent {
    return this.promptState.getTurnIntent(sessionId)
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
    return this.promptState.setTurnIntent(sessionId, patch)
  }

  /**
   * Snapshot all active per-session turn intents keyed by session ID.
   * @returns Record mapping session IDs to their `SessionTurnIntent`.
   */
  getAllTurnIntents(): Readonly<Record<string, SessionTurnIntent>> {
    return this.promptState.getAllTurnIntents()
  }

  private lookupBoundSeatId(sessionId: string, rootSid = this.rootSessionIdOf(sessionId)): string | undefined {
    return this.sessionSeatId.get(sessionId) ?? this.sessionSeatId.get(rootSid) ?? this.retiredSeatIdOf(sessionId)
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
    return this.promptState.consumeTurnGuidance(sessionId, latestUserTurnKey, opts)
  }

  /**
   * Read or cache the frozen Hot Memory snapshot for a root session (B8 Prompt Cache).
   * @param sessionId - Root or child session identifier.
   * @param seatId - Seat whose charter owns the snapshot; stored as the sole invalidation key.
   * @param build - Factory invoked once on cache miss to build the frozen snapshot string.
   * @returns Cached or newly built frozen snapshot string.
   */
  getOrFreezeSnapshot(sessionId: string, seatId: string, build: () => string): string {
    return this.promptState.getOrFreezeSnapshot(sessionId, seatId, build)
  }

  /** Drop both halves of a frozen snapshot entry (text + owning seat). */
  private dropFrozenSnapshot(sessionId: string): void {
    this.promptState.dropFrozenSnapshot(sessionId)
  }

  /**
   * Return declarative pack organization policy (falling back to hub-and-spoke auto-connect defaults).
   * @returns Effective `PackOrganizationSpec`.
   */
  getPackOrganization(): PackOrganizationSpec {
    return this.extensions.getPackOrganization()
  }

  /**
   * Register a per-provider skill invalidation callback (BUG-442).
   * @param fn - Callback notified when seat skills change.
   * @returns Disposer function unregistering `fn`.
   */
  registerSkillInvalidator(fn: (seatId?: string) => void): () => void {
    return this.promptState.registerSkillInvalidator(fn)
  }

  /**
   * Invalidate cached skill catalogs for live sessions (`seatId` omitted = all seats) so
   * new/edited skills hot-reload on next `agent/pre-step`.
   * @param seatId - Optional seat filter limiting invalidation scope.
   */
  invalidateSkillCatalog(seatId?: string): void {
    this.promptState.invalidateSkillCatalog(seatId)
  }

  /**
   * Initialize baseline `sessionMemoryRev` once for a newly bound session (BUG-444).
   * @param sessionId - Session identifier to initialize.
   */
  initSessionMemoryRev(sessionId: string): void {
    this.promptState.initSessionMemoryRev(sessionId)
  }

  /**
   * Refresh prompt snapshot state after declarative seat or `SOUL.md` edits.
   * @param seatId - Optional seat filter for scoped invalidation and memory delta scoping.
   * @param summary - Optional concise memory-delta notice emitted on live sessions' next turn.
   */
  refreshSeatSnapshot(seatId?: string, summary?: string): void {
    this.promptState.refreshSeatSnapshot(seatId, summary)
  }

  /**
   * Drop cached snapshot when a session disposes or explicitly refreshes.
   * @param sessionId - Session identifier whose cached snapshot and revision cursor are cleared.
   */
  clearSessionSnapshot(sessionId: string): void {
    this.promptState.clearSessionSnapshot(sessionId)
  }

  /**
   * Invalidate a session's cached Hot Memory snapshot on compaction while synchronizing
   * `sessionMemoryRev` to `memoryRev` so the next `systemPrompt.assemble` rebuilds fresh
   * memory cleanly without emitting redundant incremental delta notices.
   * @param sessionId - Session identifier whose frozen prompt snapshot should be rebuilt.
   */
  invalidateSessionPromptSnapshot(sessionId: string): void {
    this.promptState.invalidateSessionPromptSnapshot(sessionId)
  }

  /**
   * Record a live memory change so eligible sessions receive a B8-safe incremental delta on their next turn (BUG-283).
   * @param summary - Concise summary describing the memory update.
   * @param scope - Optional scope narrowing delivery to a specific `seatId`.
   * @returns Current monotonic memory revision after applying the change.
   */
  recordMemoryChange(summary: string, scope?: { readonly seatId?: string }): number {
    return this.promptState.recordMemoryChange(summary, scope)
  }

  /**
   * Return the current monotonic memory revision counter.
   * @returns Current `memoryRev` counter.
   */
  getMemoryRevision(): number {
    return this.promptState.getMemoryRevision()
  }

  /**
   * Consume unseen memory deltas eligible for `sessionId` (<= 400 chars) without skipping truncated entries (BUG-283).
   * @param sessionId - Session consuming incremental deltas.
   * @param seatId - Optional seat ID used to match seat-scoped deltas.
   * @returns Formatted delta block, or `undefined` when no eligible unseen deltas remain.
   */
  consumeMemoryDeltaForSession(sessionId: string, seatId?: string): string | undefined {
    return this.promptState.consumeMemoryDeltaForSession(sessionId, seatId)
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
    // Background「例行」sessions belong to their seat too (bound when the ledger is ensured).
    const seatIds = new Set(this.manifest.seats.map(seat => seat.id))
    for (const [seatId, routineSid] of Object.entries(loadRoutineSessions(this.dataDir))) {
      if (seatIds.has(seatId) && !this.sessionSeatId.has(routineSid)) this.sessionSeatId.set(routineSid, seatId)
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
