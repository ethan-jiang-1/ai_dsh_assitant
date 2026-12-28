/**
 * Per-session prompt snapshot, turn-intent/guidance, incremental memory delta, skill-catalog
 * invalidation, and source-read fingerprint state owned by `CabinetHostService`.
 *
 * Zero `node:fs` imports; zero circular runtime dependency on `service.ts`.
 *
 * @module dsh-smart-assistant/host/session-prompt-state
 */
import type { Agent } from '@deepseek-ai/dsh-agent'
import { resolvePrimarySeat } from '../core/roster/index.ts'
import { isInsideDir, resolveCanonicalSync } from '../core/ifc/index.ts'
import { snapshotSourceFiles } from '../core/verify/index.ts'
import type { CabinetSessionRole } from '../core/brain/index.ts'
import type { SourceFingerprint } from '../core/verify/index.ts'
import type { CabinetManifest, MatterRecord, SeatSpec } from '../core/types.ts'

/** Per-turn reasoning depth mode selected by the principal. */
export type TurnDepthMode = 'quick' | 'deep'

/** Mutable per-session turn intent (depth mode plus optional one-shot specialist delegation). */
export interface SessionTurnIntent {
  readonly depthMode: TurnDepthMode
  readonly delegateSeatId?: string
  readonly explicitDepth?: boolean
}

/** Minimal read-only host lookup callbacks injected into {@link SessionPromptState}. */
export interface SessionPromptStateDeps {
  readonly getActiveDeskDir: () => string
  readonly getManifest: () => CabinetManifest
  readonly getSeatById: (seatId: string) => SeatSpec | undefined
  readonly getSubagentSeatBinding: (childSessionId: string) => { readonly seatId: string; readonly matterId?: string } | undefined
  readonly getMatterBySessionId: (sessionId: string) => MatterRecord | undefined
  readonly rootSessionIdOf: (sessionId: string) => string
  readonly lookupBoundSeatId: (sessionId: string, rootSid?: string) => string | undefined
  readonly classifySessionRole: (agent: Agent) => CabinetSessionRole
  readonly listLiveAgents: () => readonly Agent[]
}

/**
 * Manages B8 frozen prompt snapshots, turn guidance rollback state (BUG-392/418),
 * monotonic memory deltas (BUG-283), skill invalidators (BUG-442), and bounded file-read
 * fingerprints (B15) for `CabinetHostService`.
 */
export class SessionPromptState {
  private readonly deps: SessionPromptStateDeps
  private readonly frozenSnapshots = new Map<string, string>()
  private readonly frozenSnapshotSeats = new Map<string, string>()
  private readonly skillInvalidators = new Set<(seatId?: string) => void>()
  private memoryRev = 0
  private readonly memoryDeltas: Array<{ readonly rev: number; readonly summary: string; readonly seatId?: string }> = []
  private readonly sessionMemoryRev = new Map<string, number>()
  private readonly turnIntents = new Map<string, SessionTurnIntent>()
  private readonly turnIntentListeners = new Set<(sessionId: string, intent: SessionTurnIntent) => void>()
  private readonly lastGuidedTurnSeq = new Map<string, string | number>()
  private readonly sessionReadFingerprints = new Map<string, Map<string, SourceFingerprint>>()

  constructor(deps: SessionPromptStateDeps) {
    this.deps = deps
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
    candidates.push(resolveCanonicalSync(this.deps.getActiveDeskDir(), '/'))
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

  private resolveTurnDelegateGuidance(sessionId: string, target: SeatSpec): string | undefined {
    if (this.deps.getSubagentSeatBinding(sessionId) !== undefined) return undefined
    const isMatter = this.deps.getMatterBySessionId(sessionId) !== undefined
    const rootSid = this.deps.rootSessionIdOf(sessionId)
    const boundSeatId = this.deps.lookupBoundSeatId(sessionId, rootSid)
    const primary = resolvePrimarySeat(this.deps.getManifest())
    const boundSeat = boundSeatId !== undefined ? this.deps.getSeatById(boundSeatId) : undefined
    const liveAgent = this.deps.listLiveAgents().find(a => String(a.id) === sessionId)
    if (!isMatter && boundSeat === undefined && liveAgent !== undefined && this.deps.classifySessionRole(liveAgent) === 'ephemeral') {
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
      const target = this.deps.getSeatById(savedDelegate)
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

  /**
   * Drop both halves of a frozen snapshot entry (text + owning seat).
   * @param sessionId - Session identifier whose frozen snapshot should be removed.
   */
  dropFrozenSnapshot(sessionId: string): void {
    this.frozenSnapshots.delete(sessionId)
    this.frozenSnapshotSeats.delete(sessionId)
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
   * Invalidate cached skill catalogs for live sessions (`seatId` omitted = all seats).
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
    const liveAgents = this.deps.listLiveAgents()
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
   * `sessionMemoryRev` to `memoryRev`.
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

  /** Clear all cached prompt snapshots, turn intents, deltas, invalidators, and read fingerprints. */
  dispose(): void {
    this.frozenSnapshots.clear()
    this.frozenSnapshotSeats.clear()
    this.skillInvalidators.clear()
    this.memoryDeltas.length = 0
    this.sessionMemoryRev.clear()
    this.turnIntents.clear()
    this.turnIntentListeners.clear()
    this.lastGuidedTurnSeq.clear()
    this.sessionReadFingerprints.clear()
  }
}
