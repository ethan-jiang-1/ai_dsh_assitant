/**
 * Host DREAM consolidation coordinator (`DreamCoordinator`):
 * - Low-frequency cross-session reconciliation with 3-tier model fallback
 *   (`livePrimaryAgent -> primary modelProfile -> agentDefaultModel`) and low reasoning effort.
 * - Strict read-only gather & staging before any publish; zero transcript / sealed / non-primary
 *   specialist leakage; prompt-carry budget awareness (1,875 / 2,250 chars = 75% of 2,500 / 3,000).
 * - Fiber-scoped UUID lease + `dispose()` AbortController for HMR safety.
 * - Idempotent staging resume across crashes, dual-bucket `superseded` isolation, narrow lossless
 *   auto-clean via `MemoryWriteFacade`, and batch dismiss/revert operations.
 *
 * @module dsh-smart-assistant/host/dream-coordinator
 */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { asRelativePath, describeFailure, readValueOrAbsent, readValueOrUndefined } from '../core/safety/index.ts'
import { resolvePrimarySeat } from '../core/roster/index.ts'
import { loadGrowthProposals, loadGrowthTelemetry, runSleepSynthesis, saveGrowthProposals, supersedePriorOptionalGrowthProposals } from '../core/growth/index.ts'
import { enqueueConflict, loadConflicts, loadMemoryProposals, saveConflicts, saveMemoryProposals, supersedePriorOptionalMemoryProposals } from '../core/brain/index.ts'
import { addDreamSuppression, appendDreamJournal, buildDreamReconciliationPrompt, computeDeterministicLosslessClean, computeDreamOpKey, computeDreamSourceFingerprint, computeMemoryPromptBudget, deleteDreamStaging, evaluateDreamDue, listDreamRuns, loadDreamRun, loadDreamStaging, loadDreamState, loadDreamSuppressions, readDreamJournal, saveDreamRun, saveDreamStaging, saveDreamState, sha256TextHex, validateDreamModelOutput, DREAM_MAX_OPTIONAL_GROWTH } from '../core/dream/index.ts'
import type { DreamStagingPlan, StagedDreamAutoClean } from '../core/dream/index.ts'
import type { DreamDetailsView, DreamErrorCode, DreamPendingRequest, DreamRunRecord, DreamRunResult, DreamRunStage, DreamStateIndex, DreamStatusSummary, DreamSuppressionEntry, DreamTriggerKind, GrowthProposalRecord, MemoryProposalRecord } from '../core/types.ts'
import { DreamModelAbortedError, planDreamConsolidation } from './memory-llm-seams.ts'
import type { MemoryWriteFacade, UndoMemoryApplyResult } from './memory-write-facade.ts'
import { cabinetLogger, getOptionalCtxService, type SubsystemLogger } from './observability.ts'
import { openBrainBoundary, readBrainFile } from './routes/shared.ts'
import type { CabinetHostService } from './service.ts'

const LEASE_TTL_MS = 10 * 60_000
const DEFAULT_DREAM_TIMEOUT_MS = 45_000
const DEFAULT_IDLE_DEBOUNCE_MS = 60_000

/** Optional runtime overrides for {@link DreamCoordinator} (timeouts, debounce, test checkpoints). */
export interface DreamCoordinatorOptions {
  readonly timeoutMs?: number
  readonly idleDebounceMs?: number
  readonly onStageCheckpoint?: (stage: DreamRunStage, run: DreamRunRecord) => void | Promise<void>
}

/** Immediate outcome returned when scheduling or triggering a DREAM run. */
export type DreamRequestOutcome =
  | {
    readonly ok: true
    readonly started: true
    readonly queued?: undefined
    readonly skipped?: undefined
    readonly runId: string
    readonly reason: string
    readonly runPromise: Promise<DreamRunRecord | undefined>
  }
  | {
    readonly ok: true
    readonly queued: true
    readonly started?: undefined
    readonly skipped?: undefined
    readonly runId?: string
    readonly reason: string
    readonly runPromise: Promise<DreamRunRecord | undefined>
  }
  | {
    readonly ok: true
    readonly skipped: true
    readonly started?: undefined
    readonly queued?: undefined
    readonly reason: string
    readonly runPromise?: undefined
  }
  | {
    readonly ok: false
    readonly started?: undefined
    readonly queued?: undefined
    readonly skipped?: undefined
    readonly errorCode: DreamErrorCode
    readonly error: string
    readonly runPromise?: undefined
  }

interface GatheredDreamInputs {
  readonly userMd: string
  readonly sharedMd: string
  readonly primaryDisplayName: string
  readonly primarySeatId?: string
  readonly primarySeatMemoryMd: string
  readonly allMemoryProposals: readonly MemoryProposalRecord[]
  readonly cleanProposals: readonly MemoryProposalRecord[]
  readonly existingGrowthProposals: readonly GrowthProposalRecord[]
  readonly skills: ReturnType<NonNullable<Context['cabinetGrowth']>['listCabinetSkills']>
  readonly telemetry: ReturnType<typeof loadGrowthTelemetry>
  readonly sourceFingerprint: string
  readonly budget: ReturnType<typeof computeMemoryPromptBudget>
}

interface DreamModelRoute {
  readonly provider: string
  readonly model: string
  readonly maxTokens: number
}

class DreamAbortError extends Error {
  readonly code: DreamErrorCode

  constructor(code: DreamErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

function makeDefaultState(nowIso: string): DreamStateIndex {
  return {
    version: 1,
    generation: 0,
    updatedAt: nowIso,
  }
}

/** Host coordinator running low-frequency, strictly read-only-generation DREAM reconciliation. */
export class DreamCoordinator {
  private readonly ctx: Context
  private readonly host: CabinetHostService
  private readonly facade: MemoryWriteFacade
  private readonly log: SubsystemLogger
  private readonly leaseOwner = randomUUID()
  private readonly timeoutMs: number
  private readonly idleDebounceMs: number
  private readonly onStageCheckpoint?: ((stage: DreamRunStage, run: DreamRunRecord) => void | Promise<void>) | undefined

  private disposed = false
  private idleTimer: ReturnType<typeof setTimeout> | undefined
  private activeController: AbortController | undefined
  private activeRunId: string | undefined
  private activeRunPromise: Promise<DreamRunRecord | undefined> | undefined

  constructor(
    ctx: Context,
    host: CabinetHostService,
    facade: MemoryWriteFacade,
    options: DreamCoordinatorOptions = {},
  ) {
    this.ctx = ctx
    this.host = host
    this.facade = facade
    this.log = cabinetLogger(ctx, 'dream')
    this.timeoutMs = options.timeoutMs ?? DEFAULT_DREAM_TIMEOUT_MS
    this.idleDebounceMs = options.idleDebounceMs ?? DEFAULT_IDLE_DEBOUNCE_MS
    this.onStageCheckpoint = options.onStageCheckpoint

    ctx.effect(() => () => {
      this.dispose()
    }, 'cabinet-dream.lifecycle')
  }


  /** Load the DREAM state, turning corrupt/escaped/unreadable ledgers into a fail-closed result. */
  private loadDreamStateGuarded(nowIso: string): {
    readonly ok: true
    readonly state: DreamStateIndex
  } | {
    readonly ok: false
    readonly errorCode: 'INDEX_CORRUPT'
    readonly error: string
  } {
    const stateRes = loadDreamState(this.host.dataDir)
    if (stateRes.kind === 'corrupt' || stateRes.kind === 'escaped' || stateRes.kind === 'unreadable') {
      const reason = describeFailure(stateRes) ?? stateRes.kind
      this.facade.markIndexCorrupt(reason)
      return { ok: false, errorCode: 'INDEX_CORRUPT', error: reason }
    }
    return { ok: true, state: stateRes.kind === 'ok' ? stateRes.value : makeDefaultState(nowIso) }
  }

  /** Dispose timers and abort any in-flight DREAM LLM call on HMR unload. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.idleTimer !== undefined) {
      clearTimeout(this.idleTimer)
      this.idleTimer = undefined
    }
    this.activeController?.abort()
  }

  /** Wait until any active DREAM execution loop settles (useful for deterministic tests). */
  async waitForIdle(): Promise<void> {
    await this.facade.whenReady()
    while (this.activeRunPromise !== undefined) {
      await this.activeRunPromise.catch(() => undefined)
    }
  }

  /**
   * Schedule a debounced opportunity check without blocking caller (used on startup/idle).
   * @param trigger - Trigger source (`startup`, `idle`, `manual`, or `external`).
   */
  maybeScheduleDream(trigger: DreamTriggerKind): void {
    if (this.disposed) return
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer)
    // A manual request is explicit principal intent: skip the 60s idle debounce entirely.
    const delay = trigger === 'startup' || trigger === 'manual' ? 0 : this.idleDebounceMs
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined
      if (this.disposed) return
      const run = this.requestDream(trigger).catch((err: unknown) => {
        this.log.warn(`scheduled DREAM (${trigger}) failed: ${err instanceof Error ? err.message : String(err)}`)
      })
      this.host.trackDiskWrite(run.then(() => undefined))
    }, delay)
    if (typeof this.idleTimer.unref === 'function') this.idleTimer.unref()
  }

  /**
   * Request a DREAM consolidation check/run (opportunistic or manual).
   * @param trigger - Trigger source (`startup`, `idle`, `manual`, or `external`).
   * @param opts - Optional `force` override and diagnostic `reason`.
   * @returns Request outcome (`started`, `queued`, `skipped`, or error details).
   */
  async requestDream(
    trigger: DreamTriggerKind,
    opts?: { readonly force?: boolean; readonly reason?: string },
  ): Promise<DreamRequestOutcome> {
    await this.facade.whenReady()
    if (this.disposed) {
      return { ok: false, errorCode: 'ABORTED', error: 'DREAM coordinator is disposed.' }
    }

    const corruption = this.facade.getIndexCorruption()
    if (corruption.corrupt) {
      return {
        ok: false,
        errorCode: 'INDEX_CORRUPT',
        error: corruption.reason ?? 'DREAM state index is corrupt; rebuild index before running.',
      }
    }

    // Coalesce concurrent requests onto state.pendingRequest if a run is already active.
    if (this.activeRunPromise !== undefined) {
      const nowIso = new Date().toISOString()
      await this.facade.runLocked(() => {
        const stateRes = loadDreamState(this.host.dataDir)
        if (stateRes.kind === 'corrupt' || stateRes.kind === 'escaped' || stateRes.kind === 'unreadable') {
          this.facade.markIndexCorrupt(describeFailure(stateRes) ?? stateRes.kind)
          return
        }
        const prev = stateRes.kind === 'ok' ? stateRes.value : makeDefaultState(nowIso)
        // A queued manual request is explicit principal intent: a later auto opportunity must not
        // overwrite it with a trigger the due gate may then drop (BUG-810).
        if (trigger !== 'manual' && prev.pendingRequest?.trigger === 'manual') return
        const pendingRequest: DreamPendingRequest = {
          requestId: `req-${randomUUID().slice(0, 8)}`,
          requestedAt: nowIso,
          trigger,
          ...(opts?.force === true ? { force: true } : {}),
          ...(opts?.reason !== undefined ? { reason: opts.reason } : {}),
        }
        saveDreamState(this.host.dataDir, { ...prev, pendingRequest, updatedAt: nowIso })
      })
      return {
        ok: true,
        queued: true,
        ...(this.activeRunId !== undefined ? { runId: this.activeRunId } : {}),
        reason: 'coalesced_into_pending_request',
        runPromise: this.activeRunPromise,
      }
    }

    // 1. Check if an interrupted run already has a staging plan ready to publish without re-running LLM.
    const resumable = this.findResumableStagedRun()
    if (resumable !== undefined) {
      const nowIso = new Date().toISOString()
      const stateGuard = this.loadDreamStateGuarded(nowIso)
      if (!stateGuard.ok) return stateGuard
      const prevState = stateGuard.state
      const nextGen = Math.max(prevState.generation, resumable.run.lease.generation) + 1
      const resumedRun: DreamRunRecord = {
        ...resumable.run,
        status: 'running',
        stage: 'publish',
        attempts: { ...resumable.run.attempts, restart: resumable.run.attempts.restart + 1 },
        lease: {
          owner: this.leaseOwner,
          generation: nextGen,
          expiresAt: new Date(Date.now() + LEASE_TTL_MS).toISOString(),
        },
        updatedAt: nowIso,
      }
      saveDreamRun(this.host.dataDir, resumedRun)
      const { pendingRequest: _dropPending, ...stateWithoutPending } = prevState
      saveDreamState(this.host.dataDir, {
        ...stateWithoutPending,
        activeRunId: resumedRun.runId,
        generation: nextGen,
        updatedAt: nowIso,
      })
      appendDreamJournal(this.host.dataDir, {
        timestamp: nowIso,
        kind: 'run_resumed_from_staging',
        runId: resumedRun.runId,
        detail: 'Resumed interrupted DREAM run directly from staging plan (skipped model call).',
      })
      const runPromise = this.launchRun(resumedRun, async () => {
        await this.publishStagingPlan(resumedRun, resumable.plan, undefined, this.gatherReadOnlyInputs())
        return loadDreamRun(this.host.dataDir, resumedRun.runId).kind === 'ok'
          ? (loadDreamRun(this.host.dataDir, resumedRun.runId) as { readonly kind: 'ok'; readonly value: DreamRunRecord }).value
          : resumedRun
      })
      return { ok: true, started: true, runId: resumedRun.runId, reason: 'resumed_from_staging', runPromise }
    }

    // 2. Read-only gather & due evaluation (including pendingRequest from earlier enqueue crash).
    const nowIso = new Date().toISOString()
    const stateGuard = this.loadDreamStateGuarded(nowIso)
    if (!stateGuard.ok) return stateGuard
    const state = stateGuard.state
    const pendingRequest = state.pendingRequest
    const pendingManual = pendingRequest?.trigger === 'manual'
    const effectiveForce = opts?.force === true || pendingRequest?.force === true
    const effectiveTrigger: DreamTriggerKind = pendingManual ? 'manual' : trigger
    const gathered = this.gatherReadOnlyInputs()
    const baselineAt = state.lastDeepRunAt === undefined ? this.resolveBaselineIso(nowIso) : undefined
    const due = evaluateDreamDue({
      trigger: effectiveTrigger,
      nowIso,
      ...(state.lastDeepRunAt !== undefined ? { lastDeepRunAt: state.lastDeepRunAt } : {}),
      ...(baselineAt !== undefined ? { baselineAt } : {}),
      sourceFingerprint: gathered.sourceFingerprint,
      ...(state.lastSourceFingerprint !== undefined ? { lastSourceFingerprint: state.lastSourceFingerprint } : {}),
      budget: gathered.budget,
      ...(effectiveForce ? { force: true } : {}),
    })

    // BUG-810: a coalesced auto (`idle`/`startup`/`external`) pendingRequest must not short-circuit
    // the due gate — after the active run completes the fingerprint is unchanged and it would run
    // again immediately. Only an explicit queued manual request (or a still-due auto request) runs.
    if (!due.due && !pendingManual) {
      if (pendingRequest !== undefined) {
        const { pendingRequest: _drop, ...rest } = state
        saveDreamState(this.host.dataDir, { ...rest, updatedAt: nowIso })
      }
      return { ok: true, skipped: true, reason: due.reason }
    }

    // 3. Persist initial run record & launch pipeline.
    const nextGen = state.generation + 1
    const runId = `drm-${nowIso.slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 6)}`
    const initialRun: DreamRunRecord = {
      version: 1,
      runId,
      ...(state.pendingRequest !== undefined ? { requestId: state.pendingRequest.requestId } : {}),
      trigger: effectiveTrigger,
      status: 'running',
      stage: 'gather',
      createdAt: nowIso,
      updatedAt: nowIso,
      attempts: { model: 0, restart: 0 },
      lease: {
        owner: this.leaseOwner,
        generation: nextGen,
        expiresAt: new Date(Date.now() + LEASE_TTL_MS).toISOString(),
      },
      sourceFingerprint: gathered.sourceFingerprint,
    }
    saveDreamRun(this.host.dataDir, initialRun)
    const { pendingRequest: _consumed, ...restState } = state
    saveDreamState(this.host.dataDir, {
      ...restState,
      activeRunId: runId,
      generation: nextGen,
      updatedAt: nowIso,
    })
    appendDreamJournal(this.host.dataDir, {
      timestamp: nowIso,
      kind: 'run_started',
      runId,
      detail: `Started DREAM (${effectiveTrigger}, reason=${due.reason}).`,
    })

    const runPromise = this.launchRun(initialRun, () => this.executeFullPipeline(initialRun, gathered))
    return { ok: true, started: true, runId, reason: due.reason, runPromise }
  }

  /**
   * Cancel any queued pending request and abort an active run cleanly.
   * @returns Cancellation acknowledgement and optional aborted `runId`.
   */
  async cancelQueued(): Promise<{ readonly ok: true; readonly cancelledRunId?: string }> {
    await this.facade.whenReady()
    const cancelledRunId = this.activeRunId
    this.activeController?.abort()

    await this.facade.runLocked(() => {
      const nowIso = new Date().toISOString()
      const stateRes = loadDreamState(this.host.dataDir)
      if (stateRes.kind === 'ok') {
        const { pendingRequest: _p, activeRunId: _a, ...rest } = stateRes.value
        saveDreamState(this.host.dataDir, { ...rest, updatedAt: nowIso })
      }
      if (cancelledRunId !== undefined) {
        const runRes = loadDreamRun(this.host.dataDir, cancelledRunId)
        if (runRes.kind === 'ok' && runRes.value.status === 'running') {
          saveDreamRun(this.host.dataDir, {
            ...runRes.value,
            status: 'interrupted',
            updatedAt: nowIso,
            error: { code: 'ABORTED', message: 'Cancelled by principal.' },
          })
          // BUG-697: a cancelled run must not keep a resumable staging checkpoint.
          deleteDreamStaging(this.host.dataDir, cancelledRunId)
          appendDreamJournal(this.host.dataDir, {
            timestamp: nowIso,
            kind: 'run_cancelled',
            runId: cancelledRunId,
            detail: 'Cancelled queued/active DREAM run.',
          })
        }
      }
    })

    if (this.activeRunPromise !== undefined) {
      await this.activeRunPromise.catch(() => undefined)
    }
    return {
      ok: true,
      ...(cancelledRunId !== undefined ? { cancelledRunId } : {}),
    }
  }

  /**
   * Dismiss all pending optional proposals produced by `runId` and suppress their `opKey`s for 90 days.
   * @param runId - Identifier of the DREAM run whose pending optional items are dismissed.
   * @returns Count of dismissed proposals.
   */
  async dismissRunProposals(runId: string): Promise<{ readonly ok: true; readonly dismissedCount: number }> {
    await this.facade.whenReady()
    return this.facade.runLocked(() => {
      const nowIso = new Date().toISOString()
      let dismissedCount = 0
      // Pre-check suppressions readability before saving proposals so partial writes never occur.
      const supCheck = loadDreamSuppressions(this.host.dataDir, nowIso)
      if (supCheck.kind !== 'ok' && supCheck.kind !== 'absent') {
        throw new Error(`suppressions.json is ${supCheck.kind}; refusing to dismiss DREAM run proposals`)
      }

      const mpRes = loadMemoryProposals(this.host.dataDir)
      if (mpRes.kind !== 'ok' && mpRes.kind !== 'absent') {
        throw new Error(`memory-proposals.json is ${mpRes.kind}; refusing to dismiss DREAM run proposals`)
      }
      // Read both ledgers before either write: a corrupt growth ledger must not become a
      // post-commit exception after the memory proposals were already dismissed.
      const gpLoaded = loadGrowthProposals(this.host.dataDir)
      if (gpLoaded.kind !== 'ok' && gpLoaded.kind !== 'absent') {
        throw new Error(`growth-proposals.json is ${gpLoaded.kind}; refusing to dismiss DREAM run proposals`)
      }
      const mpList = readValueOrAbsent(mpRes, [])
      const gpList = readValueOrAbsent(gpLoaded, [])
      const suppressedKeys: string[] = []
      if (mpList.some(p => p.dreamRunId === runId && p.status === 'pending')) {
        const nextMp = mpList.map((p) => {
          if (p.dreamRunId === runId && p.status === 'pending') {
            dismissedCount += 1
            if (p.opKey !== undefined) suppressedKeys.push(p.opKey)
            return { ...p, status: 'dismissed' as const }
          }
          return p
        })
        saveMemoryProposals(this.host.dataDir, nextMp)
      }

      if (gpList.some(g => g.dreamRunId === runId && g.status === 'pending')) {
        const nextGp = gpList.map((g) => {
          if (g.dreamRunId === runId && g.status === 'pending') {
            dismissedCount += 1
            if (g.opKey !== undefined) suppressedKeys.push(g.opKey)
            return { ...g, status: 'dismissed' as const, resolvedAt: nowIso }
          }
          return g
        })
        saveGrowthProposals(this.host.dataDir, nextGp)
      }
      // Proposals are persisted first; only then record 90-day suppressions (fail-closed precheck
      // above means a corrupt suppression ledger can never leave proposals half-dismissed).
      for (const opKey of suppressedKeys) {
        addDreamSuppression(this.host.dataDir, opKey, 'dismissed', nowIso)
      }

      appendDreamJournal(this.host.dataDir, {
        timestamp: nowIso,
        kind: 'run_dismissed',
        runId,
        detail: `Dismissed ${dismissedCount} pending optional suggestion(s) from run ${runId} (90d suppressed).`,
      })
      return { ok: true as const, dismissedCount }
    })
  }

  /**
   * Reverse-order line-level undo of committed applies belonging to `runId`.
   * @param runId - Identifier of the DREAM run whose committed writes should be reverted.
   * @returns Per-item undo results and counts of reverted vs `needs_attention` items.
   */
  async revertRunApplies(runId: string): Promise<{
    readonly ok: boolean
    readonly revertedCount: number
    readonly needsAttentionCount: number
    readonly results: readonly UndoMemoryApplyResult[]
  }> {
    await this.facade.whenReady()
    return this.facade.runLocked(async () => {
      const targets = this.facade.listAllApplies()
        .filter(r => r.dreamRunId === runId && r.status === 'committed')
      const results: UndoMemoryApplyResult[] = []
      let revertedCount = 0
      let needsAttentionCount = 0
      for (const rec of targets) {
        const res = await this.facade.undoApply(rec.opId, { lockHeld: true })
        results.push(res)
        if (res.ok) revertedCount += 1
        else if (res.errorCode === 'needs_attention') needsAttentionCount += 1
      }
      return {
        ok: needsAttentionCount === 0,
        revertedCount,
        needsAttentionCount,
        results,
      }
    })
  }

  /**
   * Return compact status snapshot embedded inside `/api/cabinet.state`.
   * @returns Compact {@link DreamStatusSummary}.
   */
  getStatusSummary(): DreamStatusSummary {
    const dataDir = this.host.dataDir
    const corruption = this.facade.getIndexCorruption()
    const stateRes = loadDreamState(dataDir)
    const state = readValueOrUndefined(stateRes)
    const runs = listDreamRuns(dataDir)
    const activeRun = runs.find(r => r.status === 'running')
    const lastRun = runs[0]
    const needsAttentionCount = this.facade.listAllApplies().filter(r => r.status === 'needs_attention').length

    const mpRes = loadMemoryProposals(dataDir)
    const optionalMemoryCount = mpRes.kind === 'ok'
      ? mpRes.value.filter(p => p.status === 'pending' && p.attention === 'optional').length
      : 0
    const optionalGrowthLoaded = loadGrowthProposals(dataDir)
    const optionalGrowthCount = optionalGrowthLoaded.kind === 'ok'
      ? optionalGrowthLoaded.value.filter(g => g.status === 'pending' && g.attention === 'optional').length
      : 0

    return {
      indexCorrupt: corruption.corrupt,
      ...(corruption.reason !== undefined ? { indexCorruptReason: corruption.reason } : {}),
      running: activeRun !== undefined || this.activeRunPromise !== undefined,
      ...(activeRun !== undefined ? { activeRun } : {}),
      ...(state?.pendingRequest !== undefined ? { pendingRequest: state.pendingRequest } : {}),
      ...(state?.lastDeepRunAt !== undefined ? { lastDeepRunAt: state.lastDeepRunAt } : {}),
      ...(lastRun !== undefined ? { lastRun } : {}),
      needsAttentionCount,
      optionalMemoryCount,
      optionalGrowthCount,
    }
  }

  /**
   * Return full payload served by `GET /api/cabinet.dream`.
   * @returns Full {@link DreamDetailsView} for Organize & Recovery UI.
   */
  getDetailsView(): DreamDetailsView {
    const gathered = this.gatherReadOnlyInputs()
    return {
      status: this.getStatusSummary(),
      runs: listDreamRuns(this.host.dataDir),
      recentApplies: this.facade.listRecentApplies(40),
      needsAttention: this.facade.getNeedsAttentionViews(),
      budget: gathered.budget,
      journal: readDreamJournal(this.host.dataDir).slice(-80).reverse(),
    }
  }

  private findResumableStagedRun(): { readonly run: DreamRunRecord; readonly plan: DreamStagingPlan } | undefined {
    for (const run of listDreamRuns(this.host.dataDir)) {
      if (run.status !== 'interrupted') continue
      // A principal cancellation is terminal — only a crash-interrupted run may resume from staging.
      if (run.error?.code === 'ABORTED') continue
      const staged = loadDreamStaging(this.host.dataDir, run.runId)
      if (staged.kind === 'ok') {
        return { run, plan: staged.value }
      }
    }
    return undefined
  }

  private launchRun(
    run: DreamRunRecord,
    work: () => Promise<DreamRunRecord | undefined>,
  ): Promise<DreamRunRecord | undefined> {
    const controller = new AbortController()
    this.activeController = controller
    this.activeRunId = run.runId

    const settled = work()
      .catch(async (err: unknown) => {
        if (err instanceof DreamAbortError && (err.code === 'ABORTED' || err.code === 'LEASE_LOST')) {
          await this.host.writeQueue.run('brain:all', () => {
            this.markRunErrorSafe(run.runId, 'interrupted', err.code, err.message)
          })
          return undefined
        }
        const message = err instanceof Error ? err.message : String(err)
        this.log.warn(`DREAM run ${run.runId} threw unexpectedly: ${message}`)
        await this.host.writeQueue.run('brain:all', () => {
          this.markRunErrorSafe(run.runId, 'failed', 'INTERNAL_ERROR', message)
        })
        return undefined
      })
    const promise: Promise<DreamRunRecord | undefined> = settled.then(async (value) => {
      try {
        // Read `pendingRequest` inside `brain:all` so a coalesced request saved during the run is
        // never missed by an unlocked read racing ahead of its write.
        await this.host.writeQueue.run('brain:all', () => {
          this.scheduleFollowUpIfPending()
        })
      } finally {
        if (this.activeController === controller) this.activeController = undefined
        if (this.activeRunId === run.runId) this.activeRunId = undefined
        if (this.activeRunPromise === promise) this.activeRunPromise = undefined
      }
      return value
    })

    this.activeRunPromise = promise
    this.host.trackDiskWrite(promise.then(() => undefined))
    return promise
  }

  private scheduleFollowUpIfPending(): void {
    if (this.disposed || this.facade.getIndexCorruption().corrupt) return
    const stateRes = loadDreamState(this.host.dataDir)
    if (stateRes.kind === 'ok' && stateRes.value.pendingRequest !== undefined) {
      const trig = stateRes.value.pendingRequest.trigger
      queueMicrotask(() => {
        if (!this.disposed) this.maybeScheduleDream(trig)
      })
    }
  }

  private assertLeaseAndActive(runId: string): DreamRunRecord {
    if (this.disposed || this.activeController?.signal.aborted === true) {
      throw new DreamAbortError('ABORTED', 'DREAM run aborted on dispose or cancellation.')
    }
    const loaded = loadDreamRun(this.host.dataDir, runId)
    if (loaded.kind !== 'ok') {
      throw new DreamAbortError('LEASE_LOST', `Run record missing for ${runId}.`)
    }
    if (loaded.value.lease.owner !== this.leaseOwner || loaded.value.status !== 'running') {
      throw new DreamAbortError('LEASE_LOST', `Lease lost for DREAM run ${runId}.`)
    }
    // BUG-697: the generation / expiry / active-run fence must be checked together, otherwise a
    // stale handle can keep writing after another run took over or the lease expired.
    const stateRes = loadDreamState(this.host.dataDir)
    if (stateRes.kind !== 'ok'
      || stateRes.value.activeRunId !== runId
      || stateRes.value.generation !== loaded.value.lease.generation
      || Date.parse(loaded.value.lease.expiresAt) <= Date.now()) {
      throw new DreamAbortError('LEASE_LOST', `Lease lost for DREAM run ${runId}.`)
    }
    return loaded.value
  }

  private async transitionStage(runId: string, stage: DreamRunStage, checkpoint?: string): Promise<DreamRunRecord> {
    const current = this.assertLeaseAndActive(runId)
    const next: DreamRunRecord = {
      ...current,
      stage,
      ...(checkpoint !== undefined ? { checkpoint } : {}),
      updatedAt: new Date().toISOString(),
    }
    saveDreamRun(this.host.dataDir, next)
    if (this.onStageCheckpoint !== undefined) {
      await this.onStageCheckpoint(stage, next)
    }
    return next
  }

  private async executeFullPipeline(
    initialRun: DreamRunRecord,
    gathered: GatheredDreamInputs,
  ): Promise<DreamRunRecord> {
    const runId = initialRun.runId
    await this.transitionStage(runId, 'gather', 'inputs_gathered')

    // Compute narrow deterministic lossless auto-clean candidates (exact duplicates & factory seed placeholders ONLY).
    const autoCleans = this.buildAutoCleans(gathered.userMd, gathered.sharedMd)
    const suppressionsRes = loadDreamSuppressions(this.host.dataDir)
    const suppressions = readValueOrAbsent(suppressionsRes, [])

    // Compute deterministic sleep growth suggestions scoped strictly to non-sealed primary + shared skills.
    const sleepGrowth = this.buildScopedSleepProposals(gathered, suppressions, runId)

    // Stage: model call (strictly read-only, tool-less, 3-tier model fallback, low reasoning effort).
    let run = await this.transitionStage(runId, 'model', 'calling_model')
    let rawOutput = ''
    let modelError: { readonly code: DreamErrorCode; readonly message: string } | undefined

    const route = this.resolveDreamModelRoute()
    const llm = getOptionalCtxService(this.ctx, 'llm') as Context['llm'] | undefined
    if (llm === undefined || route === undefined) {
      modelError = {
        code: 'MODEL_UNAVAILABLE',
        message: 'No live model, primary seat modelProfile, or agentDefaultModel available for DREAM.',
      }
    } else {
      run = {
        ...this.assertLeaseAndActive(runId),
        attempts: { ...run.attempts, model: run.attempts.model + 1 },
        updatedAt: new Date().toISOString(),
      }
      saveDreamRun(this.host.dataDir, run)

      const prompt = buildDreamReconciliationPrompt({
        userMd: gathered.userMd,
        sharedMd: gathered.sharedMd,
        primarySeatDisplayName: gathered.primaryDisplayName,
        primarySeatMemoryMd: gathered.primarySeatMemoryMd,
        cleanProposals: gathered.cleanProposals,
      })

      try {
        rawOutput = await planDreamConsolidation({
          llm,
          route,
          prompt,
          timeoutMs: this.timeoutMs,
          ...(this.activeController !== undefined ? { parentSignal: this.activeController.signal } : {}),
          isAborted: () => this.disposed,
        })
      } catch (err: unknown) {
        if (err instanceof DreamModelAbortedError) {
          throw new DreamAbortError('ABORTED', err.message)
        }
        modelError = {
          code: 'MODEL_FAILED',
          message: err instanceof Error ? err.message : String(err),
        }
      }
    }

    this.assertLeaseAndActive(runId)

    // Stage: validate & persist immutable staging plan BEFORE touching any target file or proposals.
    run = await this.transitionStage(runId, 'validate', 'validating_output')
    const nowIso = new Date().toISOString()

    let validated = {
      validJson: false,
      degraded: modelError !== undefined,
      memoryOps: [] as ReturnType<typeof validateDreamModelOutput>['memoryOps'],
      conflicts: [] as ReturnType<typeof validateDreamModelOutput>['conflicts'],
      droppedCount: 0,
    }
    if (modelError === undefined && rawOutput.trim() !== '') {
      validated = validateDreamModelOutput({
        rawOutput,
        userMd: gathered.userMd,
        sharedMd: gathered.sharedMd,
        primarySeatMemoryMd: gathered.primarySeatMemoryMd,
        cleanProposals: gathered.cleanProposals,
        suppressions,
        runId,
        nowIso,
      })
    } else if (modelError === undefined && rawOutput.trim() === '') {
      validated = { ...validated, validJson: false, degraded: true }
    }

    // If model failed completely and produced zero deterministic ops, fail the run visibly without mutating files.
    const hasDeterministicWork = autoCleans.length > 0 || sleepGrowth.length > 0
    if (modelError !== undefined && !hasDeterministicWork) {
      return this.finishRunFailed(runId, modelError.code, modelError.message)
    }

    const plan: DreamStagingPlan = {
      version: 1,
      runId,
      sourceFingerprint: gathered.sourceFingerprint,
      createdAt: nowIso,
      degraded: validated.degraded || modelError !== undefined,
      modelOutputValid: validated.validJson,
      memoryOps: validated.memoryOps,
      growthProposals: sleepGrowth,
      conflicts: validated.conflicts,
      autoCleans,
    }
    saveDreamStaging(this.host.dataDir, plan)
    run = {
      ...this.assertLeaseAndActive(runId),
      stage: 'publish',
      checkpoint: 'staging_ready',
      updatedAt: new Date().toISOString(),
    }
    saveDreamRun(this.host.dataDir, run)
    if (this.onStageCheckpoint !== undefined) {
      await this.onStageCheckpoint('publish', run)
    }

    return this.publishStagingPlan(run, plan, modelError?.message, gathered)
  }

  private async publishStagingPlan(
    run: DreamRunRecord,
    plan: DreamStagingPlan,
    degradedReason?: string,
    gathered?: GatheredDreamInputs,
  ): Promise<DreamRunRecord> {
    const runId = run.runId
    this.assertLeaseAndActive(runId)

    const outcome = await this.facade.runLocked(async () => {
      // Re-verify lease inside `brain:all` lock before mutating any state.
      this.assertLeaseAndActive(runId)
      const dataDir = this.host.dataDir
      const nowIso = new Date().toISOString()

      const suppRes = loadDreamSuppressions(dataDir, nowIso)
      if (suppRes.kind !== 'ok' && suppRes.kind !== 'absent') {
        throw new Error(`suppressions.json is ${suppRes.kind}; refusing to publish DREAM plan without suppressions`)
      }
      const suppressions = readValueOrAbsent(suppRes, [])
      const suppressedKeys = new Set(suppressions.map(s => s.opKey))

      // Precheck EVERY target ledger before the first write: a corrupt growth-proposals.json must
      // fail closed instead of silently dropping growth proposals and reporting success.
      const mpLoaded = loadMemoryProposals(dataDir)
      if (mpLoaded.kind !== 'ok' && mpLoaded.kind !== 'absent') {
        throw new Error(`memory-proposals.json is ${mpLoaded.kind}; refusing to overwrite during DREAM publish`)
      }
      const gpLoaded = loadGrowthProposals(dataDir)
      if (gpLoaded.kind !== 'ok' && gpLoaded.kind !== 'absent') {
        throw new Error(`growth-proposals.json is ${gpLoaded.kind}; refusing to overwrite during DREAM publish`)
      }
      const cflLoaded = loadConflicts(dataDir)
      if (cflLoaded.kind !== 'ok' && cflLoaded.kind !== 'absent') {
        throw new Error(`conflicts.json is ${cflLoaded.kind}; refusing to overwrite during DREAM publish`)
      }

      // 1. Supersede prior untouched `optional` proposals (never touch `decision` or active `applied`!).
      const existingMp = readValueOrAbsent(mpLoaded, [])
      const nextMp = [...supersedePriorOptionalMemoryProposals(existingMp, runId)]
      const existingMpOpKeys = new Set(
        nextMp.flatMap(p => ((p.status === 'pending' || p.status === 'applied') && p.opKey !== undefined ? [p.opKey] : [])),
      )

      const publishedMemoryIds: string[] = []
      for (const op of plan.memoryOps) {
        if (suppressedKeys.has(op.opKey)) continue
        const existingSameKey = nextMp.find(p => p.dreamRunId === runId && p.opKey === op.opKey)
        if (existingSameKey !== undefined) {
          publishedMemoryIds.push(existingSameKey.id)
          continue
        }
        if (existingMpOpKeys.has(op.opKey)) continue
        const rec: MemoryProposalRecord = {
          id: `mp-${randomUUID().slice(0, 10)}`,
          targetFile: op.targetFile,
          bullet: op.bullet,
          origin: 'reflection',
          untrustedContext: false,
          status: 'pending',
          createdAt: nowIso,
          sessionId: runId,
          attention: 'optional',
          opKey: op.opKey,
          dreamRunId: runId,
          sourceKind: 'dream',
          operation: op.operation,
          ...(op.targetLines !== undefined && op.targetLines.length > 0 ? { targetLines: op.targetLines } : {}),
          evidence: op.evidence,
          synthesis: op.reason,
        }
        nextMp.push(rec)
        existingMpOpKeys.add(op.opKey)
        publishedMemoryIds.push(rec.id)
      }
      saveMemoryProposals(dataDir, nextMp)

      // 2. Publish optional growth proposals (idempotent by opKey + runId, keeping prior `decision` intact).
      const publishedGrowthIds: string[] = []
      {
        const existingGp = readValueOrAbsent(gpLoaded, [])
        const nextGp = [...supersedePriorOptionalGrowthProposals(existingGp, runId)]
        const existingGpOpKeys = new Set(
          nextGp.flatMap(g => ((g.status === 'pending' || g.status === 'applied') && g.opKey !== undefined ? [g.opKey] : [])),
        )
        for (const gp of plan.growthProposals) {
          const key = gp.opKey ?? computeDreamOpKey({ kind: 'growth', targetFile: gp.targetScope, operation: gp.kind, bullet: gp.title })
          if (suppressedKeys.has(key)) continue
          const alreadyInRun = nextGp.find(g => g.dreamRunId === runId && g.opKey === key)
          if (alreadyInRun !== undefined) {
            publishedGrowthIds.push(alreadyInRun.id)
            continue
          }
          if (existingGpOpKeys.has(key)) continue
          const withMeta: GrowthProposalRecord = {
            ...gp,
            attention: 'optional',
            dreamRunId: runId,
            opKey: key,
          }
          nextGp.push(withMeta)
          existingGpOpKeys.add(key)
          publishedGrowthIds.push(withMeta.id)
        }
        const growthChanged = nextGp.length !== existingGp.length
          || nextGp.some((record, index) => record !== existingGp[index])
        if (growthChanged || publishedGrowthIds.length > 0) {
          saveGrowthProposals(dataDir, nextGp)
        }
      }

      // 3. Enqueue detected contradictions into `conflicts.json` (`enqueueConflict` is idempotent).
      const publishedConflictIds: string[] = []
      if (plan.conflicts.length > 0) {
        let queue = readValueOrAbsent(cflLoaded, [])
        const beforeIds = new Set(queue.map(c => c.id))
        for (const c of plan.conflicts) {
          queue = enqueueConflict(queue, { ...c, nowIso })
        }
        for (const c of queue) {
          if (!beforeIds.has(c.id)) publishedConflictIds.push(c.id)
        }
        saveConflicts(dataDir, queue)
      }

      // 4. Execute narrow lossless deterministic auto-clean via MemoryWriteFacade (reversible via applies/).
      const existingApplies = this.facade.listAllApplies()
      let autoCleanedCount = 0
      const cleanedNextText = new Map<string, string>()
      for (const clean of plan.autoCleans) {
        if (suppressedKeys.has(clean.opKey)) continue
        const alreadyAppliedInRun = existingApplies.some(a => a.dreamRunId === runId && a.opKey === clean.opKey)
        if (alreadyAppliedInRun) {
          autoCleanedCount += 1
          cleanedNextText.set(clean.targetFile, clean.nextText)
          continue
        }
        const boundary = openBrainBoundary(this.host, false)
        const currentRead = readBrainFile(boundary, clean.targetFile)
        if (currentRead.kind === 'refused') continue
        const currentText = currentRead.kind === 'absent' ? '' : currentRead.content
        if (sha256TextHex(currentText) !== clean.expectedBeforeHash) {
          // File changed concurrently while DREAM was running; skip auto-clean safely instead of clobbering.
          continue
        }
        const applied = await this.facade.applyOperation({
          canonicalKey: clean.targetFile,
          sourceKind: 'auto_clean',
          operation: 'delete',
          precomputedNextText: clean.nextText,
          expectedSha256: clean.expectedBeforeHash,
          summary: clean.summary,
          dreamRunId: runId,
          opKey: clean.opKey,
          lockHeld: true,
        })
        if (applied.ok && applied.changed) {
          autoCleanedCount += 1
          cleanedNextText.set(clean.targetFile, clean.nextText)
        }
      }

      const totalProduced = autoCleanedCount + publishedMemoryIds.length + publishedGrowthIds.length + publishedConflictIds.length
      const result: DreamRunResult = {
        degraded: plan.degraded,
        autoCleanedCount,
        memoryProposalIds: publishedMemoryIds,
        growthProposalIds: publishedGrowthIds,
        conflictIds: publishedConflictIds,
        ...(degradedReason !== undefined ? { reason: degradedReason } : {}),
      }
      const completedStatus = totalProduced === 0 && !plan.degraded ? 'empty' : 'completed'
      const doneRun: DreamRunRecord = {
        ...this.assertLeaseAndActive(runId),
        status: completedStatus,
        stage: 'done',
        checkpoint: 'published',
        completedAt: nowIso,
        updatedAt: nowIso,
        result,
      }
      // 5. Strict commit order: lease fence → run record → state index → delete staging LAST so a
      // crash before the state index lands can still resume from the immutable staging plan.
      saveDreamRun(dataDir, doneRun)

      // Only replace the text of files this run actually auto-cleaned; every other input stays at
      // its gather-time value so concurrent manual edits are never silently absorbed into the
      // watermark.
      const postFingerprint = cleanedNextText.size > 0 && gathered !== undefined
        ? computeDreamSourceFingerprint({
          userMd: cleanedNextText.get('USER.md') ?? gathered.userMd,
          sharedMd: cleanedNextText.get('shared/MEMORY.md') ?? gathered.sharedMd,
          primarySeatMemoryMd: gathered.primarySeatMemoryMd,
          memoryProposals: gathered.cleanProposals,
          skills: gathered.skills,
          telemetry: gathered.telemetry,
        })
        : (cleanedNextText.size > 0 ? this.gatherReadOnlyInputs().sourceFingerprint : plan.sourceFingerprint)
      const stateRes = loadDreamState(dataDir)
      if (stateRes.kind !== 'corrupt' && stateRes.kind !== 'escaped' && stateRes.kind !== 'unreadable') {
        const prev = stateRes.kind === 'ok' ? stateRes.value : makeDefaultState(nowIso)
        const { activeRunId: _dropActive, ...rest } = prev
        const clearPending = prev.pendingRequest?.requestId === doneRun.requestId ? undefined : prev.pendingRequest
        const { pendingRequest: _dropPending, ...withoutPending } = rest
        // BUG-811: an unparseable model response must not consume the source watermark. The
        // cooldown anchor (`lastDeepRunAt`) still advances so retries stay rate-limited.
        const modelOutputValid = plan.modelOutputValid !== false
        saveDreamState(dataDir, {
          ...withoutPending,
          ...(clearPending !== undefined ? { pendingRequest: clearPending } : {}),
          lastDeepRunAt: nowIso,
          ...(modelOutputValid ? { lastSourceFingerprint: postFingerprint } : {}),
          updatedAt: nowIso,
        })
      }

      deleteDreamStaging(dataDir, runId)
      appendDreamJournal(dataDir, {
        timestamp: nowIso,
        kind: 'run_completed',
        runId,
        detail: `DREAM ${completedStatus} (degraded=${String(plan.degraded)}, autoClean=${autoCleanedCount}, memoryOps=${publishedMemoryIds.length}, growthOps=${publishedGrowthIds.length}, conflicts=${publishedConflictIds.length}).`,
      })
      return doneRun
    })

    return outcome
  }

  private buildAutoCleans(userMd: string, sharedMd: string): readonly StagedDreamAutoClean[] {
    const out: StagedDreamAutoClean[] = []
    for (const [file, content] of [['USER.md', userMd], ['shared/MEMORY.md', sharedMd]] as const) {
      const cleaned = computeDeterministicLosslessClean(file, content)
      if (!cleaned.changed) continue
      out.push({
        opKey: computeDreamOpKey({
          kind: 'auto_clean',
          targetFile: file,
          operation: 'delete',
          targetLines: cleaned.removedLines,
        }),
        targetFile: file,
        summary: cleaned.summary,
        expectedBeforeHash: sha256TextHex(content),
        nextText: cleaned.nextText,
        linePatch: cleaned.linePatch,
      })
    }
    return out
  }

  private buildScopedSleepProposals(
    gathered: GatheredDreamInputs,
    suppressions: readonly DreamSuppressionEntry[],
    runId: string,
  ): readonly GrowthProposalRecord[] {
    const nowIso = new Date().toISOString()
    const suppressedKeys = new Set(suppressions.map(s => s.opKey))
    const primarySeat = resolvePrimarySeat(this.host.getManifest())
    const seatMemories = gathered.primarySeatId !== undefined && primarySeat !== undefined
      ? [{
        seatId: gathered.primarySeatId,
        displayName: gathered.primaryDisplayName,
        memoryMarkdown: gathered.primarySeatMemoryMd,
        preset: primarySeat.preset,
        clearance: primarySeat.clearance,
      }]
      : []

    const generated = runSleepSynthesis({
      nowIso,
      existingSkills: gathered.skills,
      existingProposals: gathered.existingGrowthProposals,
      memoryProposals: gathered.allMemoryProposals,
      seatMemories,
      telemetry: gathered.telemetry,
    })

    const out: GrowthProposalRecord[] = []
    for (const g of generated) {
      const opKey = computeDreamOpKey({
        kind: 'growth',
        targetFile: g.targetScope,
        operation: g.kind,
        bullet: g.title,
      })
      if (suppressedKeys.has(opKey)) continue
      out.push({
        ...g,
        attention: 'optional',
        dreamRunId: runId,
        opKey,
      })
      if (out.length >= DREAM_MAX_OPTIONAL_GROWTH) break
    }
    return out
  }

  private gatherReadOnlyInputs(): GatheredDreamInputs {
    const dataDir = this.host.dataDir
    const boundary = openBrainBoundary(this.host, false)
    const readText = (relKey: string): string => {
      const res = readBrainFile(boundary, relKey)
      // fail-open-ok: read-only DREAM gather omits refused files | owner: cabinet-host | approver: arch | expires: 2027-06-30
      return res.kind === 'ok' ? res.content : ''
    }

    const userMd = readText('USER.md')
    const sharedMd = readText('shared/MEMORY.md')
    const manifest = this.host.getManifest()
    const primary = resolvePrimarySeat(manifest)
    const primaryAllowed = primary !== undefined
      && primary.disabled !== true
      && primary.preset !== 'cabinet-sealed'
      && primary.clearance !== 'confidential'
    const primarySeatMemoryMd = primaryAllowed ? readText(`advisors/${primary.id}/MEMORY.md`) : ''

    const mpLoaded = loadMemoryProposals(dataDir)
    const allMemoryProposals = readValueOrAbsent(mpLoaded, [])
    // BUG-806: confidentialRead-derived proposals are as tainted as untrusted ones for DREAM's
    // external model prompt, evidence corpus and source fingerprint.
    const cleanProposals = allMemoryProposals.filter(p => !p.untrustedContext && !p.confidentialContext && p.dreamRunId === undefined)
    const growthProposalsLoaded = loadGrowthProposals(dataDir)
    const existingGrowthProposals = readValueOrAbsent(growthProposalsLoaded, [])
    const growthSvc = this.ctx.get('cabinetGrowth')
    const allSkills = growthSvc?.listCabinetSkills() ?? []
    const sealedSeatIds = new Set(manifest.seats.filter(seat => seat.preset === 'cabinet-sealed').map(seat => seat.id))
    // BUG-681: `listCabinetSkills` is the management-panel listing (all seats). DREAM's read-only
    // input must not sweep cabinet-sealed / non-primary private SKILL.md bodies into its prompt.
    const skills = allSkills.filter((skill) => {
      // Any scope: a skill restricted to cabinet-sealed tiers/seats is never a DREAM input.
      if ((skill.tiers ?? []).includes('cabinet-sealed')) return false
      if (skill.seats !== undefined && skill.seats.length > 0 && skill.seats.every(id => sealedSeatIds.has(id))) return false
      if (skill.scope !== 'seat') return true
      if (primary === undefined || skill.ownerSeatId !== primary.id) return false
      if (skill.seats !== undefined && skill.seats.length > 0 && !skill.seats.includes(primary.id)) return false
      return this.host.getSeatById(primary.id)?.preset !== 'cabinet-sealed'
    })
    const telemetry = loadGrowthTelemetry(dataDir)
    const budget = computeMemoryPromptBudget(userMd, sharedMd)
    const sourceFingerprint = computeDreamSourceFingerprint({
      userMd,
      sharedMd,
      primarySeatMemoryMd,
      memoryProposals: cleanProposals,
      skills,
      telemetry,
    })

    return {
      userMd,
      sharedMd,
      primaryDisplayName: primary?.displayName ?? 'Principal Chief',
      ...(primaryAllowed ? { primarySeatId: primary.id } : {}),
      primarySeatMemoryMd,
      allMemoryProposals,
      cleanProposals,
      existingGrowthProposals,
      skills,
      telemetry,
      sourceFingerprint,
      budget,
    }
  }

  private resolveDreamModelRoute(): DreamModelRoute | undefined {
    const manifest = this.host.getManifest()
    const primary = resolvePrimarySeat(manifest)
    const maxTokens = Math.max(2048, Math.min(4096, primary?.capabilities?.modelProfile?.maxTokens ?? 3072))

    // Tier 1: live primary agent model
    if (primary?.currentSessionId !== undefined) {
      const live = this.ctx.get('agents')?.list().find(a => String(a.id) === primary.currentSessionId)
      const cur = live?.model.current()
      const provider = cur?.provider ?? live?.options.provider
      const model = cur?.model ?? live?.options.model
      if (typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '') {
        return { provider, model, maxTokens }
      }
    }

    const defaultSvc = getOptionalCtxService(this.ctx, 'agentDefaultModel') as {
      readonly currentSelection?: () => { readonly provider?: string; readonly model?: string }
    } | undefined
    const defaultSel = typeof defaultSvc?.currentSelection === 'function' ? defaultSvc.currentSelection() : undefined

    // Tier 2: primary seat modelProfile hint (`provider/model` or `model` paired with default provider)
    const hint = primary?.capabilities?.modelProfile?.modelHint?.trim()
    if (hint !== undefined && hint !== '') {
      const slash = hint.indexOf('/')
      if (slash > 0 && slash < hint.length - 1) {
        return {
          provider: hint.slice(0, slash),
          model: hint.slice(slash + 1),
          maxTokens,
        }
      }
      if (typeof defaultSel?.provider === 'string' && defaultSel.provider !== '') {
        return { provider: defaultSel.provider, model: hint, maxTokens }
      }
    }

    // Tier 3: native DSH agentDefaultModel selection (solves lazy-wake `agents.list() === []`)
    if (typeof defaultSel?.provider === 'string' && defaultSel.provider !== '' && typeof defaultSel.model === 'string' && defaultSel.model !== '') {
      return { provider: defaultSel.provider, model: defaultSel.model, maxTokens }
    }

    return undefined
  }

  private resolveBaselineIso(fallbackIso: string): string {
    // Use `cabinet.yaml` (generated fresh on home creation) rather than copied template `USER.md`,
    // whose `mtimeMs` can reflect the package build/checkout date rather than home creation time.
    const boundary = openBrainBoundary(this.host, false)
    const rel = asRelativePath('cabinet.yaml')
    // Preserved behaviour: an unavailable or unreadable baseline file falls back to the supplied ISO.
    if (boundary.kind !== 'ok' || rel.kind !== 'ok') return fallbackIso
    const st = boundary.value.statRegularFile(rel.value)
    if (st.kind !== 'ok') return fallbackIso
    const ms = st.value.birthtimeMs > 0 ? st.value.birthtimeMs : st.value.mtimeMs
    if (Number.isFinite(ms) && ms > 0) return new Date(ms).toISOString()
    return fallbackIso
  }

  private async finishRunFailed(runId: string, code: DreamErrorCode, message: string): Promise<DreamRunRecord> {
    return this.facade.runLocked(() => {
      this.assertLeaseAndActive(runId)
      this.markRunErrorSafe(runId, 'failed', code, message)
      const loaded = loadDreamRun(this.host.dataDir, runId)
      if (loaded.kind === 'ok') return loaded.value
      throw new DreamAbortError(code, message)
    })
  }

  private markRunErrorSafe(
    runId: string,
    status: 'interrupted' | 'failed',
    code: DreamErrorCode,
    message: string,
  ): void {
    const nowIso = new Date().toISOString()
    const loaded = loadDreamRun(this.host.dataDir, runId)
    if (loaded.kind === 'ok' && loaded.value.status === 'running') {
      saveDreamRun(this.host.dataDir, {
        ...loaded.value,
        status,
        ...(status === 'failed' ? { stage: 'done' as const, completedAt: nowIso } : {}),
        updatedAt: nowIso,
        error: { code, message },
      })
    }
    // A failed/cancelled/lost-lease run is terminal: drop any staging checkpoint so a later boot
    // cannot resume a run whose lease was already abandoned.
    deleteDreamStaging(this.host.dataDir, runId)
    const stateRes = loadDreamState(this.host.dataDir)
    if (stateRes.kind === 'ok' && stateRes.value.activeRunId === runId) {
      const { activeRunId: _drop, ...rest } = stateRes.value
      saveDreamState(this.host.dataDir, { ...rest, updatedAt: nowIso })
    }
    appendDreamJournal(this.host.dataDir, {
      timestamp: nowIso,
      kind: status === 'interrupted' ? 'run_interrupted' : 'run_failed',
      runId,
      detail: `DREAM ${status} (${code}): ${message}`,
    })
  }
}
