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
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { dshCachePath, resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import {
  CabinetKnowledgeIndex,
  TAINT_STATE_RELATIVE_PATH,
  TaintTracker,
  TurnWriteBudget,
  WriteApproverState,
  bootstrapCabinetHome,
  findMatterById,
  findMatterBySessionId,
  findSeatBindingInMatters,
  isInsideDir,
  loadCabinetManifest,
  loadDispatchRecords,
  loadEffectiveCabinetManifest,
  loadHomePackManifest,
  loadMatters,
  matchKnowledgeCollectionPath,
  resolveCanonicalSync,
  resolvePrimarySeat,
  isForbiddenAuthorizedDir,
  resolveSeatKnowledgeCollections,
  saveCabinetManifest,
  saveMatters,
  upsertMatter,
  validateDeskDir,
  type CabinetManifest,
  type CabinetPresetId,
  type CabinetSessionRole,
  type HardGuardContext,
  type MatterRecord,
  type PackOrganizationSpec,
  type ResolvedKnowledgeCollection,
  type SeatSpec,
} from '../core/index.ts'
import { getOptionalCtxService, installCabinetHostLogger, type CabinetHostLogger } from './observability.ts'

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
}

const DEFAULT_BLUEPRINT_PACK_ID = 'executive-cabinet'

export type TurnDepthMode = 'quick' | 'deep'

export interface SessionTurnIntent {
  readonly depthMode: TurnDepthMode
  readonly delegateSeatId?: string
  readonly explicitDepth?: boolean
}

function resolvePackageRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  for (const candidate of [resolve(here, '..'), resolve(here, '..', '..'), resolve(here, '..', '..', '..')]) {
    if (existsSync(join(candidate, 'package.json')) && existsSync(join(candidate, 'packs'))) {
      return candidate
    }
  }
  return resolve(here, '..')
}

function resolveBlueprintPackDir(packageDir: string, activePack?: string): string | undefined {
  const packId = activePack?.trim() || DEFAULT_BLUEPRINT_PACK_ID
  const candidates = [
    join(packageDir, 'packs', packId),
    join(packageDir, 'packs', DEFAULT_BLUEPRINT_PACK_ID),
  ]
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return undefined
}

function isCabinetPreset(value: string | undefined): value is CabinetPresetId {
  return value === 'cabinet-general' || value === 'cabinet-external' || value === 'cabinet-sealed'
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
  /** Process-level rotating logger handle exposed for diagnostics and teardown. */
  readonly observability: CabinetHostLogger

  private manifest: CabinetManifest
  private activeDeskDir: string
  private readonly sessionSeatId = new Map<string, string>()
  private readonly subagentSeatBindings = new Map<string, { readonly seatId: string; readonly matterId?: string }>()
  private mattersCache: readonly MatterRecord[] = []
  private readonly sessionCwd = new Map<string, string>()
  private readonly sessionParent = new Map<string, string>()
  private readonly sessionPreset = new Map<string, CabinetPresetId>()
  private readonly frozenSnapshots = new Map<string, string>()
  private readonly inFlightWrites = new Set<Promise<void>>()
  private readonly skillInvalidators = new Set<(seatId?: string) => void>()
  private memoryRev = 0
  private readonly memoryDeltas: Array<{ readonly rev: number; readonly summary: string; readonly seatId?: string }> = []
  private readonly sessionMemoryRev = new Map<string, number>()
  private readonly brainWriteQueues = new Map<string, Promise<unknown>>()
  private readonly turnIntents = new Map<string, SessionTurnIntent>()
  /** Optional Layer 2 DNS lookup override used by tests for SSRF guards. */
  readonly ssrfLookup?: (hostname: string) => Promise<readonly string[]>
  private readonly lastGuidedTurnSeq = new Map<string, string | number>()

  constructor(ctx: Context, config: CabinetHostConfig = {}) {
    super(ctx, 'cabinetHost')
    if (config.ssrfLookup !== undefined) this.ssrfLookup = config.ssrfLookup
    this.dshHome = resolveDshHome()
    this.userHome = homedir()
    this.packageDir = resolvePackageRoot()
    this.dataDir = resolve(config.dataDir ?? join(this.dshHome, 'cabinet'))
    this.confidentialDir = join(this.dataDir, 'shared', 'confidential')
    // BUG-145: 1 seat = 1 long-lived root session, so a restart or HMR reload would otherwise drop
    // every mark while the still-poisoned transcript stays in the model context. The sidecar is
    // read once here (boot) and rewritten atomically on each observable taint transition; the
    // in-memory `Map` remains the read path. Explicit path: `<cabinetHome>/shared/session-taint.json`.
    this.taint = new TaintTracker({ path: join(this.dataDir, TAINT_STATE_RELATIVE_PATH) })
    this.knowledgeIndex = new CabinetKnowledgeIndex(dshCachePath({ dshHome: this.dshHome }, 'cabinet', 'kb-index.db'))

    // BUG-155: read the manifest BEFORE scaffolding. Bootstrapping the default `desk/` first either
    // skipped the real `deskDir` (custom/relocated desk never got its marker and subdirs) or
    // re-created the abandoned default on every restart.
    // A missing data directory reads as `absent` (there is nothing to parse yet); only a present
    // directory that fails to resolve is a real refusal.
    const load = (): ReturnType<typeof loadCabinetManifest> =>
      existsSync(this.dataDir) ? loadEffectiveCabinetManifest(this.dataDir) : { kind: 'absent' }
    let loaded = load()
    if (loaded.kind === 'corrupt' || loaded.kind === 'escaped' || loaded.kind === 'unreadable') {
      const detail = 'reason' in loaded ? loaded.reason : loaded.kind
      throw new Error(`cabinet-host: refusing to start with invalid cabinet.yaml (${detail})`)
    }
    const loadedDesk = loaded.kind === 'ok' ? loaded.value.deskDir : undefined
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
    const seedDir = resolveBlueprintPackDir(this.packageDir, config.activePack)
    bootstrapCabinetHome({
      dataDir: this.dataDir,
      deskDir: deskHint,
      ...(seedDir !== undefined ? { showcaseSeedDir: seedDir } : {}),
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
    this.reindexManifestSessions()
    this.reloadMattersAndBindings()

    // Drain only already in-flight local disk writes on plugin teardown (never start new network calls)
    ctx.effect(() => async () => {
      this.knowledgeIndex.close()
      this.observability.dispose()
      if (this.inFlightWrites.size > 0) {
        await Promise.allSettled([...this.inFlightWrites])
      }
    }, 'cabinet-host.drainWrites')
  }

  /** Return the active clean desk directory path. */
  get deskDir(): string {
    return this.activeDeskDir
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
    const committed = saveCabinetManifest(this.dataDir, next, expectedRevision)
    this.manifest = committed
    if (committed.deskDir !== undefined) {
      this.activeDeskDir = resolve(committed.deskDir)
      this.observability.setDeskDir(this.activeDeskDir)
    }
    this.reindexManifestSessions()
    return committed
  }

  /**
   * Serialize async read-modify-write mutations on shared brain files by key (BUG-258, BUG-289).
   * @param key - Lock bucket identifier (e.g. `'brain:all'`).
   * @param fn - Critical-section callback returning a value or promise.
   * @returns Result resolved from `fn`.
   */
  withBrainWriteLock<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.brainWriteQueues.get(key) ?? Promise.resolve()
    const run = prev.catch(() => undefined).then(fn)
    const tracked = run.then(() => undefined, () => undefined)
    this.brainWriteQueues.set(key, tracked)
    void tracked.finally(() => {
      if (this.brainWriteQueues.get(key) === tracked) {
        this.brainWriteQueues.delete(key)
      }
    })
    return run
  }

  /**
   * Track an in-flight local disk write so plugin teardown drains it cleanly.
   * @param work - Pending write promise to track until settled.
   */
  trackDiskWrite(work: Promise<void>): void {
    this.inFlightWrites.add(work)
    void work.finally(() => { this.inFlightWrites.delete(work) })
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
    if (isCabinetPreset(header.agentPreset)) {
      this.sessionPreset.set(sid, header.agentPreset)
    }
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
    this.frozenSnapshots.delete(sessionId)
    this.notifySessionBindingChange()
  }

  /**
   * V5-S1: Bind a spawned specialist subagent `childSessionId` to its governing `seatId`.
   * @param childSessionId - Spawned subagent session identifier.
   * @param seatId - Specialist seat identifier governing tool/taint isolation.
   * @param matterId - Optional owning matter identifier.
   */
  bindSubagentSeat(childSessionId: string, seatId: string, matterId?: string): void {
    this.subagentSeatBindings.set(childSessionId, {
      seatId,
      ...(matterId !== undefined ? { matterId } : {}),
    })
    this.frozenSnapshots.delete(childSessionId)
  }

  /**
   * Roll back a tentative child subagent binding when activation fails before spawn (BUG-273).
   * @param childSessionId - Child subagent session identifier to unbind.
   */
  unbindSubagentSeat(childSessionId: string): void {
    this.subagentSeatBindings.delete(childSessionId)
    this.frozenSnapshots.delete(childSessionId)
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
    const next = upsertMatter(this.mattersCache, matter)
    saveMatters(this.dataDir, next)
    this.mattersCache = next
    if (matter.specialistChildren !== undefined) {
      for (const [seatId, cid] of Object.entries(matter.specialistChildren)) {
        this.subagentSeatBindings.set(cid, { seatId, matterId: matter.matterId })
      }
    }
    this.notifySessionBindingChange()
    return matter
  }

  private reloadMattersAndBindings(): void {
    const loaded = loadMatters(this.dataDir)
    this.mattersCache = loaded.kind === 'ok' ? loaded.value : []
    for (const m of this.mattersCache) {
      if (m.specialistChildren === undefined) continue
      for (const [seatId, cid] of Object.entries(m.specialistChildren)) {
        this.subagentSeatBindings.set(cid, { seatId, matterId: m.matterId })
      }
    }
    const dsp = loadDispatchRecords(this.dataDir)
    if (dsp.kind === 'ok') {
      for (const r of dsp.value) {
        if (r.childSessionId !== undefined && !this.subagentSeatBindings.has(r.childSessionId)) {
          this.subagentSeatBindings.set(r.childSessionId, {
            seatId: r.toSeatId,
            ...(r.matterId !== undefined ? { matterId: r.matterId } : {}),
          })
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

    const boundSeatId = this.sessionSeatId.get(sid) ?? this.sessionSeatId.get(rootSid)
    if (boundSeatId !== undefined && this.getSeatById(boundSeatId) !== undefined) {
      return 'bound-seat'
    }

    const headerCwd = agent.session.header.cwd
    const headerPreset = agent.session.header.agentPreset
    const preset: CabinetPresetId = isCabinetPreset(headerPreset)
      ? headerPreset
      : (this.sessionPreset.get(rootSid) ?? this.defaultConfiguredPreset())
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

    const boundSeatId = this.sessionSeatId.get(sid) ?? this.sessionSeatId.get(rootSid)
    if (boundSeatId !== undefined) {
      const seat = this.getSeatById(boundSeatId)
      if (seat !== undefined) return seat
    }

    if (this.classifySessionRole(agent) === 'primary-topic') {
      const primary = resolvePrimarySeat(this.manifest)
      if (primary !== undefined) return primary
    }

    const headerPreset = agent.session.header.agentPreset
    const preset: CabinetPresetId = isCabinetPreset(headerPreset)
      ? headerPreset
      : (this.sessionPreset.get(rootSid) ?? this.defaultConfiguredPreset())
    return anonymousSeatForPreset(rootSid, preset)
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
    const sharedKnowledge = packLoaded.kind === 'ok' ? packLoaded.value.knowledge : undefined
    return resolveSeatKnowledgeCollections({
      dataDir: this.dataDir,
      seat,
      ...(sharedKnowledge !== undefined ? { sharedKnowledge } : {}),
      includeTopics,
    }).filter(c => isForbiddenAuthorizedDir(c.rootPath, {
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
  resolveSessionAttachmentPaths(agent: Agent): readonly string[] {
    // oxlint-disable-next-line typescript/no-deprecated -- existing reader deferred per 2026-09-09 DSH policy
    const own = agent.session.ownEvents()
    if (own.length === 0) return []
    const attachmentsSvc = getOptionalCtxService(this.ctx, 'attachments') as {
      readonly fileHostPath?: (ref: unknown) => string
      readonly imageHostPath?: (ref: unknown) => string
    } | undefined
    const cwd = this.resolveSessionCwd(agent)
    const out = new Set<string>()
    for (const ev of own) {
      if (ev.type !== 'user/message') continue
      const blocks = (ev.data as { readonly content?: readonly unknown[] }).content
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
   * Build the pure synchronous `HardGuardContext` for `checkHardGuardSync`.
   * @param agent - Live agent instance executing a gated tool.
   * @returns Immutable `HardGuardContext` evaluated synchronously by Lite-IFC guards.
   */
  buildHardGuardContext(agent: Agent): HardGuardContext {
    const seat = this.resolveEffectiveSeat(agent)
    const allowedAttachmentPaths = this.resolveSessionAttachmentPaths(agent)
    return {
      dshHome: this.dshHome,
      userHome: this.userHome,
      dataDir: this.dataDir,
      deskDir: this.activeDeskDir,
      confidentialDir: this.confidentialDir,
      seat,
      sessionCwd: this.resolveSessionCwd(agent),
      knowledgeCollections: this.resolveSeatKnowledge(seat, false),
      ...(allowedAttachmentPaths.length > 0 ? { allowedAttachmentPaths } : {}),
    }
  }

  private readonly turnIntentListeners = new Set<(sessionId: string, intent: SessionTurnIntent) => void>()
  private readonly sessionBindingListeners = new Set<() => void>()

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
        notes.push(`The principal requested collaborating with advisor "${target.displayName}" (id: ${target.id}) on this turn: dispatch specialist work via cabinet_ask(to="${target.id}") instead of guessing in your head.`)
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
   * @param build - Factory invoked once on cache miss to build the frozen snapshot string.
   * @returns Cached or newly built frozen snapshot string.
   */
  getOrFreezeSnapshot(sessionId: string, build: () => string): string {
    const existing = this.frozenSnapshots.get(sessionId)
    if (existing !== undefined) return existing
    const built = build()
    this.frozenSnapshots.set(sessionId, built)
    this.sessionMemoryRev.set(sessionId, this.memoryRev)
    return built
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
      // oxlint-disable-next-line typescript/no-deprecated -- existing reader deferred per 2026-09-09 DSH policy
      const own = agent.session.ownEvents()
      if (own.some(ev => ev.type === 'user/message' || ev.type === 'assistant/message')) {
        nonBlankSids.add(sid)
      }
    }
    for (const sid of [...this.frozenSnapshots.keys()]) {
      // Seat-scoped edits (SOUL/routing/capabilities) must reach a live conversation; a stale
      // frozen charter is a safety lie even though it costs a prompt-cache miss.
      if (seatId === undefined && nonBlankSids.has(sid)) continue
      if (seatId === undefined) {
        this.frozenSnapshots.delete(sid)
        continue
      }
      const boundSeatId = this.sessionSeatId.get(sid) ?? this.subagentSeatBindings.get(sid)?.seatId
      if (boundSeatId === seatId) {
        this.frozenSnapshots.delete(sid)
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
    this.frozenSnapshots.delete(sessionId)
    this.sessionMemoryRev.delete(sessionId)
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
    this.notifySessionBindingChange()
  }
}
