/**
 * Single-responsibility coordinator for Seat lifecycle, lazy materialization,
 * seat mutation policy validation, transactional CRUD/rollback serialized on `'manifest:all'`,
 * 6-step lossless session rotation, desk directory relocation, and stale workspace pruning.
 *
 * @module dsh-smart-assistant/host/seat-lifecycle
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { asRelativePath, describeFailure, ensureWorkspaceDirectory, isUnknownArray, openExistingBoundaryOrAbsent } from '../core/safety/index.ts'
import {
  RevisionConflictError,
  SEAT_MANIFEST_FILE,
  doesSeatUpdateRequireBlankSession,
  executeDeskRelocation,
  executeSeatRotation,
  isActiveMatter,
  planCloneSeatTransaction,
  planCreateSeatTransaction,
  planNewSeatManifestRollback,
  planRestoreSeatSpec,
  planToggleSeatDisabledTransaction,
  planUpdateSeatTransaction,
  resolvePrimarySeat,
  validateCloneSeatInput,
  validateDeskDir,
  writeSeatYaml,
  type CloneSeatPlanInput,
  type CreateSeatPlanInput,
  type PlannedNewSeatTransaction,
  type SeatKernelFailure,
  type SeatRotationOutcome,
  type UpdateSeatPlanInput,
} from '../core/roster/index.ts'
import { ensureDeskBoundaryMarker } from '../core/brain/index.ts'
import type { CabinetManifest, SeatSpec } from '../core/types.ts'
import type { BrainHooksHandle } from './brain-hooks.ts'
import {
  migrateDeskContents,
  rollbackSeatArtifactsOnDisk,
  stageSeatArtifacts,
  type SeatArtifactSnapshot,
} from './host-fs-gateway.ts'
export { migrateDeskContents } from './host-fs-gateway.ts'
export { parseAuthorizedDirsInput as parseAuthorizedDirs } from '../core/roster/index.ts'
import { getOptionalCtxService, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import { CabinetDomainError, RELOCATE_CONSOLIDATE_TIMEOUT_MS } from './roster-shared.ts'
import {
  createScheduleForSession,
  deleteScheduleById,
  listLiveSchedulesForSession,
  retargetScheduleToSession,
} from './schedule-helpers.ts'
import type { CabinetHostService } from './service.ts'
import { loadRoutineSessions, saveRoutineSessions } from './routine-sessions.ts'

function throwSeatKernelFailure(failure: SeatKernelFailure): never {
  throw new CabinetDomainError(failure.code, failure.status, failure.message, failure.errorCode)
}

function readLiveToolNames(ctx: Context): readonly string[] {
  const tools = ctx.get('tools') as { getAll?: () => readonly { name: string }[] } | undefined
  if (typeof tools?.getAll !== 'function') return []
  return tools.getAll().map(schema => schema.name)
}


function formatErr(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function syncSeatYamlIfTracked(dataDir: string, seat: SeatSpec): void {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? 'cabinet data directory unavailable')
  const rel = asRelativePath(`advisors/${seat.id}/${SEAT_MANIFEST_FILE}`)
  if (rel.kind !== 'ok') throw new Error(rel.reason)
  const tracked = opened.value.resolveRegularFile(rel.value)
  if (tracked.kind === 'absent') return
  if (tracked.kind !== 'ok') throw new Error(describeFailure(tracked) ?? `cannot inspect ${rel.value}`)
  writeSeatYaml(dataDir, seat)
}

function readBrainFileForClone(dataDir: string, canonicalKey: string): string | undefined {
  const boundary = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  switch (boundary.kind) {
    case 'absent':
      return undefined
    case 'escaped':
      throw new CabinetDomainError('INVALID', 403, describeFailure(boundary) ?? 'cabinet data directory escapes boundary')
    case 'corrupt':
    case 'unreadable':
      throw new CabinetDomainError('INTERNAL', 500, describeFailure(boundary) ?? 'cabinet data directory unavailable.')
    case 'ok':
      break
  }
  const rel = asRelativePath(canonicalKey)
  if (rel.kind !== 'ok') {
    throw new CabinetDomainError('INVALID', 403, rel.reason)
  }
  const read = boundary.value.readText(rel.value)
  switch (read.kind) {
    case 'ok':
      return read.value
    case 'absent':
      return undefined
    case 'escaped':
      throw new CabinetDomainError('INVALID', 403, describeFailure(read) ?? 'path escapes the cabinet data directory')
    case 'corrupt':
    case 'unreadable':
      throw new CabinetDomainError('INTERNAL', 500, describeFailure(read) ?? 'cannot read brain file')
  }
}

/**
 * BUG-827: report whether a seat's bound session is still blank (no turn has started).
 * `undefined` keeps the fail-closed `rotation_required` gate.
 */
async function blankSeatSession(ctx: Context, sessionId: string): Promise<boolean | undefined> {
  const sc = ctx.get('sessionController')
  if (sc === undefined || typeof sc.list !== 'function') return undefined
  try {
    const res = await sc.list({}, new AbortController().signal)
    const item = res.items.find(s => String(s.sessionId) === sessionId)
    return item?.blank
  } catch {
    return undefined
  }
}

/** Input payload for creating a new advisor seat. */
export type CreateSeatInput = CreateSeatPlanInput

/** Input payload for cloning an existing advisor seat without copying seat-private knowledge paths. */
export type CloneSeatInput = CloneSeatPlanInput

/** Input payload for updating an advisor seat's metadata, tier, capabilities, or knowledge bindings. */
export type UpdateSeatInput = UpdateSeatPlanInput

/** Input payload for enabling or disabling an advisor seat. */
export interface ToggleSeatDisabledInput {
  readonly seatId: string
  readonly expectedRevision?: number
}

/** Committed result returned after creating or cloning an advisor seat. */
export interface SeatMutationResult {
  readonly seat: SeatSpec | undefined
  readonly manifest: CabinetManifest
}

/** Committed result returned after updating or toggling an advisor seat. */
export interface SeatUpdateResult extends SeatMutationResult {
  readonly convergedDisableNativeTools?: readonly string[]
  readonly rotated?: boolean
  readonly outcome?: SeatRotationOutcome
}

export interface SeatLifecycleDeps {
  readonly ctx: Context
  readonly log: SubsystemLogger
  readonly brainHooks: BrainHooksHandle | undefined
  readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  readonly openDispatchBusy: (seatId: string) => { readonly busy: boolean; readonly reason?: string }
  readonly hasOpenDispatches: () => boolean
  readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  readonly syncRoutineSchedules: () => Promise<ReadonlyMap<string, string>>
  readonly reconcileActiveMatters: () => number
  readonly stampMatterDeskDirs: (deskDir: string) => void
  readonly rebindInboxWatcher: (deskDir: string) => void
  readonly syncSeatEffort: (seatId: string) => Promise<void>
  readonly syncSeatPresetOrRotate: (seatId: string) => Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }>
}

export class SeatLifecycleCoordinator {
  private readonly ctx: Context
  private readonly log: SubsystemLogger
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  private readonly openDispatchBusy: (seatId: string) => { readonly busy: boolean; readonly reason?: string }
  private readonly hasOpenDispatches: () => boolean
  private readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  private readonly syncRoutineSchedules: () => Promise<ReadonlyMap<string, string>>
  private readonly reconcileActiveMatters: () => number
  private readonly stampMatterDeskDirs: (deskDir: string) => void
  private readonly rebindInboxWatcher: (deskDir: string) => void
  private readonly syncSeatEffort: (seatId: string) => Promise<void>
  private readonly syncSeatPresetOrRotateDep: (
    seatId: string,
  ) => Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }>

  private readonly rotatingSeats = new Set<string>()
  private readonly rotationReservations = new Set<string>()
  private readonly ensuringSeats = new Map<string, Promise<string>>()
  private readonly ensuringRoutineSessions = new Map<string, Promise<string>>()
  private readonly manifestLockContext = new AsyncLocalStorage<boolean>()
  private reconcileInFlight: Promise<void> | undefined
  private relocateInFlight: Promise<readonly SeatRotationOutcome[]> | undefined
  private lastReconcileError: string | undefined
  private lastDeskMigration: { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined

  constructor(deps: SeatLifecycleDeps) {
    this.ctx = deps.ctx
    this.log = deps.log
    this.brainHooks = deps.brainHooks
    this.isAgentBusy = deps.isAgentBusy
    this.openDispatchBusy = deps.openDispatchBusy
    this.hasOpenDispatches = deps.hasOpenDispatches
    this.syncDispatchTools = deps.syncDispatchTools
    this.syncRoutineSchedules = deps.syncRoutineSchedules
    this.reconcileActiveMatters = deps.reconcileActiveMatters
    this.stampMatterDeskDirs = deps.stampMatterDeskDirs
    this.rebindInboxWatcher = deps.rebindInboxWatcher
    this.syncSeatEffort = deps.syncSeatEffort
    this.syncSeatPresetOrRotateDep = deps.syncSeatPresetOrRotate
  }

  dispose(): void {
    this.rotatingSeats.clear()
    this.rotationReservations.clear()
    this.ensuringSeats.clear()
    this.ensuringRoutineSessions.clear()
  }

  /** Best-effort manifest reload after CAS conflict; failure must not skip rollback/cleanup. */
  private reloadManifestQuietly(host: CabinetHostService): void {
    try {
      host.reloadManifestFromDisk()
    } catch (err) {
      this.log.warn(`manifest reload failed after CAS conflict: ${formatErr(err)}`)
    }
  }

  /** Whether a relocation is in flight (method keeps TS from narrowing the mutable field across awaits). */
  private isRelocating(): boolean {
    return this.relocateInFlight !== undefined
  }

  /** Run a critical section under the global `'manifest:all'` lock, reentrant in the same async context. */
  private async withManifestLock<T>(fn: () => Promise<T>): Promise<T> {
    return this.ctx.cabinetHost.writeQueue.run('manifest:all', () => this.manifestLockContext.run(true, fn))
  }

  getReconcileError(): string | undefined {
    return this.lastReconcileError
  }

  setReconcileError(message: string | undefined): void {
    this.lastReconcileError = message
  }

  isPrimarySeatId(seatId: string): boolean {
    return resolvePrimarySeat(this.ctx.cabinetHost.getManifest())?.id === seatId
  }

  isSeatBusy(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId !== undefined) {
      const agentBusy = this.isAgentBusy(seat.currentSessionId)
      if (agentBusy.busy) return agentBusy
    }
    const routineSid = loadRoutineSessions(this.ctx.cabinetHost.dataDir)[seatId]
    if (routineSid !== undefined && routineSid !== seat?.currentSessionId) {
      const routineBusy = this.isAgentBusy(routineSid)
      if (routineBusy.busy) return routineBusy
    }
    // Lazy seats have no root session: their in-flight work lives in bound dispatch child
    // sessions. Count queued/running/waiting dispatches as seat busy too (B1-P0-3).
    const dispatchBusy = this.openDispatchBusy(seatId)
    if (dispatchBusy.busy) return dispatchBusy
    return { busy: false }
  }

  private rollbackSeatArtifacts(host: CabinetHostService, seatId: string, snapshot: SeatArtifactSnapshot): void {
    try {
      rollbackSeatArtifactsOnDisk(host.dataDir, snapshot)
    } catch (err) {
      this.log.error(`seat artifact rollback failed for seat=${seatId}: ${formatErr(err)}`)
    }
  }

  private rollbackNewSeatManifest(host: CabinetHostService, newSeatId: string, previousPrimaryId: string): void {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = host.getManifest()
      const nextManifest = planNewSeatManifestRollback(current, newSeatId, previousPrimaryId)
      try {
        host.commitManifest(nextManifest, current.revision)
        return
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) {
          this.reloadManifestQuietly(host)
          continue
        }
        this.log.error(`new seat manifest rollback failed for seat=${newSeatId} rev=${current.revision}: ${formatErr(err)}`)
        return
      }
    }
    this.log.error(`new seat manifest rollback failed for seat=${newSeatId}: optimistic-lock retries exhausted`)
  }

  private async commitNewSeatWithArtifacts(params: {
    readonly host: CabinetHostService
    readonly expectedRevision: number
    readonly newSeat: SeatSpec
    readonly candidateManifest: CabinetManifest
    readonly updatedPrimary?: SeatSpec
    readonly stagedFiles: Readonly<Record<string, string>>
    readonly postSyncEffort: boolean
  }): Promise<SeatMutationResult> {
    const { host, expectedRevision, newSeat, candidateManifest, updatedPrimary, stagedFiles, postSyncEffort } = params
    let snapshot: SeatArtifactSnapshot
    try {
      snapshot = stageSeatArtifacts(host.dataDir, newSeat.id, stagedFiles)
    } catch (err) {
      throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
    }
    try {
      host.commitManifest(candidateManifest, expectedRevision)
    } catch (err) {
      this.rollbackSeatArtifacts(host, newSeat.id, snapshot)
      if (err instanceof RevisionConflictError) {
        this.reloadManifestQuietly(host)
        throw err
      }
      throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
    }
    if (updatedPrimary !== undefined) {
      try {
        syncSeatYamlIfTracked(host.dataDir, updatedPrimary)
      } catch (err) {
        this.rollbackNewSeatManifest(host, newSeat.id, updatedPrimary.id)
        this.rollbackSeatArtifacts(host, newSeat.id, snapshot)
        throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
      }
    }
    host.refreshSeatSnapshot(undefined, `Added advisor seat "${newSeat.displayName}" (${newSeat.id})`)
    await this.reconcileSeatsLocked()
    if (postSyncEffort) {
      this.syncDispatchTools()
      await this.syncSeatEffort(newSeat.id)
    }
    return { seat: host.getSeatById(newSeat.id), manifest: host.getManifest() }
  }

  private restoreSeatSpec(host: CabinetHostService, seatId: string, existing: SeatSpec): boolean {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = host.getManifest()
      const plan = planRestoreSeatSpec(current, seatId, existing)
      if (plan.kind === 'missing') {
        this.log.error(`preset rollback failed for seat=${seatId}: seat disappeared from cabinet.yaml`)
        return false
      }
      if (plan.kind === 'session_rebound') {
        this.log.error(
          `preset rollback refused for seat=${seatId}: currentSessionId changed `
            + `(${existing.currentSessionId ?? 'none'} -> ${plan.currentSessionId}); keeping bound session`,
        )
        return false
      }
      try {
        host.commitManifest(plan.nextManifest, current.revision)
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) {
          this.reloadManifestQuietly(host)
          continue
        }
        this.log.error(`preset rollback failed for seat=${seatId} rev=${current.revision}: ${formatErr(err)}`)
        return false
      }
      let yamlSynced = true
      try {
        syncSeatYamlIfTracked(host.dataDir, plan.restored)
      } catch (err) {
        yamlSynced = false
        this.log.error(`seat.yaml rollback sync failed for seat=${seatId}: ${formatErr(err)}`)
      }
      this.syncDispatchTools()
      return yamlSynced
    }
    this.log.error(`preset rollback failed for seat=${seatId}: optimistic-lock retries exhausted`)
    return false
  }

  private commitPlannedNewSeat(
    host: CabinetHostService,
    expectedRevision: number,
    plan: PlannedNewSeatTransaction,
    postSyncEffort: boolean,
  ): Promise<SeatMutationResult> {
    return this.commitNewSeatWithArtifacts({
      host,
      expectedRevision,
      newSeat: plan.nextSeat,
      candidateManifest: plan.candidateManifest,
      ...(plan.updatedPrimary !== undefined ? { updatedPrimary: plan.updatedPrimary } : {}),
      stagedFiles: plan.stagedFiles,
      postSyncEffort,
    })
  }

  async createSeat(input: CreateSeatInput): Promise<SeatMutationResult> {
    const host = this.ctx.cabinetHost
    return this.withManifestLock(async () => {
      const manifest = host.getManifest()
      const plan = planCreateSeatTransaction(manifest, input, {
        boundaries: { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir },
        autoConnectEnabled: host.getPackOrganization().autoConnectNewSeatsToPrimary,
        liveToolNames: readLiveToolNames(this.ctx),
      })
      if (!plan.ok) throwSeatKernelFailure(plan)
      return this.commitPlannedNewSeat(host, manifest.revision, plan, true)
    })
  }

  async cloneSeat(input: CloneSeatInput): Promise<SeatMutationResult> {
    const host = this.ctx.cabinetHost
    return this.withManifestLock(async () => {
      const manifest = host.getManifest()
      const validated = validateCloneSeatInput(manifest, input)
      if (!validated.ok) throwSeatKernelFailure(validated)
      const targetSoul = readBrainFileForClone(host.dataDir, `advisors/${validated.newId}/SOUL.md`)
      const sourceSoulContent = targetSoul === undefined
        ? readBrainFileForClone(host.dataDir, `advisors/${validated.source.id}/SOUL.md`)
        : undefined
      const targetMemory = readBrainFileForClone(host.dataDir, `advisors/${validated.newId}/MEMORY.md`)
      const plan = planCloneSeatTransaction(manifest, input, {
        autoConnectEnabled: host.getPackOrganization().autoConnectNewSeatsToPrimary,
        ...(sourceSoulContent !== undefined ? { sourceSoulContent } : {}),
        targetSoulExists: targetSoul !== undefined,
        targetMemoryExists: targetMemory !== undefined,
      })
      if (!plan.ok) throwSeatKernelFailure(plan)
      return this.commitPlannedNewSeat(host, manifest.revision, plan, false)
    })
  }

  async toggleSeatDisabled(input: ToggleSeatDisabledInput): Promise<SeatUpdateResult> {
    const host = this.ctx.cabinetHost
    return this.withManifestLock(async () => {
      const manifest = host.getManifest()
      const plan = planToggleSeatDisabledTransaction(manifest, {
        seatId: input.seatId,
        ...(input.expectedRevision !== undefined ? { expectedRevision: input.expectedRevision } : {}),
        isSeatBusy: this.isSeatBusy(input.seatId.trim()).busy,
      })
      if (!plan.ok) throwSeatKernelFailure(plan)
      return this.commitSeatUpdatePlan(host, plan, input.expectedRevision ?? manifest.revision)
    })
  }

  async updateSeat(input: UpdateSeatInput): Promise<SeatUpdateResult> {
    const host = this.ctx.cabinetHost
    return this.withManifestLock(async () => {
      const manifest = host.getManifest()
      const seatCtx = {
        boundaries: { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir },
        liveToolNames: readLiveToolNames(this.ctx),
      }
      const needsBlankCheck = doesSeatUpdateRequireBlankSession(manifest, input, seatCtx)
      const existingSid = host.getSeatById(input.seatId.trim())?.currentSessionId
      const isBlankSession = needsBlankCheck
        ? (existingSid === undefined ? true : await blankSeatSession(this.ctx, existingSid))
        : undefined
      const plan = planUpdateSeatTransaction(manifest, input, {
        ...seatCtx,
        ...(isBlankSession !== undefined ? { isBlankSession } : {}),
        isSeatBusy: this.isSeatBusy(input.seatId.trim()).busy,
      })
      if (!plan.ok) throwSeatKernelFailure(plan)
      return this.commitSeatUpdatePlan(host, plan, input.expectedRevision ?? manifest.revision)
    })
  }

  private async commitSeatUpdatePlan(
    host: CabinetHostService,
    plan: Extract<ReturnType<typeof planUpdateSeatTransaction>, { readonly ok: true }>,
    expectedRevision: number,
  ): Promise<SeatUpdateResult> {
    const { seatId, existing, updated, candidateManifest, convergedAway, archivedDisabledSid } = plan
    try {
      host.commitManifest(candidateManifest, expectedRevision)
    } catch (err) {
      if (err instanceof RevisionConflictError) this.reloadManifestQuietly(host)
      throw err
    }
    try {
      syncSeatYamlIfTracked(host.dataDir, updated)
    } catch (err) {
      this.restoreSeatSpec(host, seatId, existing)
      throw new CabinetDomainError('INTERNAL', 500, formatErr(err))
    }
    host.refreshSeatSnapshot(seatId, `Updated advisor seat "${updated.displayName}" (${updated.id})`)
    if (archivedDisabledSid !== undefined) {
      const registry = this.ctx.get('workspaceRegistry')
      if (typeof registry?.archiveSession === 'function') {
        await registry.archiveSession(SessionId(archivedDisabledSid), { stopActivity: true }).catch((err: unknown) => {
          this.log.warn(`archiveSession failed for disabled seat=${seatId} session=${archivedDisabledSid}: ${formatErr(err)}`)
        })
      }
      if (plan.needsScheduleSyncAfterArchive) {
        await this.syncRoutineSchedules().catch((err: unknown) => {
          this.log.warn(`syncRoutineSchedules failed after seat=${seatId} archive: ${formatErr(err)}`)
        })
      }
    }
    let presetSync: { readonly rotated: boolean; readonly outcome?: SeatRotationOutcome } | undefined
    if (plan.needsPresetSync) {
      try {
        presetSync = await this.syncSeatPresetOrRotateDep(seatId)
      } catch (err) {
        const restored = this.restoreSeatSpec(host, seatId, existing)
        if (!restored) {
          this.log.error(
            `seat=${seatId} may still advertise a preset that diverges from its bound session; manual review required`,
          )
        }
        throw err
      }
    }
    if (plan.needsRename && !presetSync?.rotated && updated.currentSessionId !== undefined) {
      const sc = this.ctx.get('sessionController')
      if (sc !== undefined) {
        await sc.rename({ sessionId: SessionId(updated.currentSessionId), title: updated.displayName }).catch((err: unknown) => {
          this.log.warn(`sessionController.rename failed for seat=${seatId} session=${updated.currentSessionId}: ${formatErr(err)}`)
        })
      }
    }
    if (plan.needsReconcile) {
      await this.reconcileSeatsLocked()
    }
    if (plan.needsScheduleSyncAfterToggle) {
      await this.syncRoutineSchedules().catch((err: unknown) => {
        this.log.warn(`syncRoutineSchedules failed after seat=${seatId} toggle: ${formatErr(err)}`)
      })
    }
    this.syncDispatchTools()
    await this.syncSeatEffort(seatId)
    return {
      seat: host.getSeatById(seatId),
      manifest: host.getManifest(),
      ...(convergedAway.length > 0 ? { convergedDisableNativeTools: convergedAway } : {}),
      ...(presetSync?.rotated ? { rotated: true, outcome: presetSync.outcome } : {}),
    }
  }

  /**
   * V3 D2 Reconciliation (single-flight):
   * - Binds any already-persisted seat sessions;
   * - Creates and uniquely pins ONLY the declarative `primary` seat if it has no session yet;
   * - Leaves non-primary specialist seats lazy until first `cabinet_ask` or `ensureSeatSession()`.
   */
  async reconcileSeats(): Promise<void> {
    if (this.manifestLockContext.getStore() === true) return this.reconcileSeatsLocked()
    return this.withManifestLock(() => this.reconcileSeatsLocked())
  }

  private async reconcileSeatsLocked(): Promise<void> {
    if (this.reconcileInFlight !== undefined) return this.reconcileInFlight
    const run = this.runReconcileSeats().finally(() => {
      if (this.reconcileInFlight === run) this.reconcileInFlight = undefined
    })
    this.reconcileInFlight = run
    return run
  }

  private async runReconcileSeats(): Promise<void> {
    this.lastReconcileError = undefined
    const host = this.ctx.cabinetHost
    let manifest = host.getManifest()
    if (manifest.seats.length === 0) return

    ensureWorkspaceDirectory(host.deskDir)
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')

    const primarySeat = resolvePrimarySeat(manifest)
    const archivedSet = new Set((this.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
    let changed = false
    const updatedSeats: SeatSpec[] = []
    const createdBindings = new Map<string, string>()
    const clearedArchived = new Set<string>()

    for (const seat of manifest.seats) {
      if (seat.disabled === true) {
        updatedSeats.push(seat)
        continue
      }
      if (seat.currentSessionId !== undefined && !archivedSet.has(seat.currentSessionId)) {
        host.bindSeatSession(seat.id, seat.currentSessionId, host.deskDir)
        updatedSeats.push(seat)
        continue
      }
      if (seat.currentSessionId !== undefined && archivedSet.has(seat.currentSessionId)) {
        this.log.warn(`seat=${seat.id} persisted session=${seat.currentSessionId} was archived; healing binding`)
        clearedArchived.add(seat.id)
        changed = true
      }
      if (primarySeat === undefined || seat.id !== primarySeat.id) {
        if (clearedArchived.has(seat.id)) {
          const { currentSessionId: _dropped, ...rest } = seat
          updatedSeats.push(rest)
        } else {
          updatedSeats.push(seat)
        }
        continue
      }
      const preSid = SessionId(`session-${randomUUID()}`)
      host.bindSeatSession(seat.id, String(preSid), host.deskDir)
      const created = await this.ctx.sessionController.create({
        workspaceId: ws.id,
        agentPreset: seat.preset,
        sessionId: preSid,
      })
      await this.ctx.sessionController.rename({
        sessionId: created.sessionId,
        title: seat.displayName,
      })
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
      const sid = String(created.sessionId)
      host.bindSeatSession(seat.id, sid, host.deskDir)
      updatedSeats.push({ ...seat, currentSessionId: sid })
      createdBindings.set(seat.id, sid)
      changed = true
    }

    if (changed) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        manifest = host.getManifest()
        const seats = manifest.seats.map((seat) => {
          const sid = createdBindings.get(seat.id)
          if (sid !== undefined && (seat.currentSessionId === undefined || clearedArchived.has(seat.id))) {
            return { ...seat, currentSessionId: sid }
          }
          if (clearedArchived.has(seat.id)) {
            const { currentSessionId: _dropped, ...rest } = seat
            return rest
          }
          return seat
        })
        try {
          manifest = host.commitManifest({ ...manifest, deskDir: host.deskDir, seats }, manifest.revision)
          break
        } catch (err) {
          if (err instanceof RevisionConflictError && attempt < 3) {
            this.reloadManifestQuietly(host)
            continue
          }
          for (const orphanSid of createdBindings.values()) {
            await this.ctx.workspaceRegistry.archiveSession(SessionId(orphanSid), { stopActivity: true }).catch((archErr: unknown) => {
              this.log.warn(`reconcileSeats orphan cleanup failed (${orphanSid}): ${archErr instanceof Error ? archErr.message : String(archErr)}`)
            })
            host.clearSessionSnapshot(orphanSid)
          }
          throw err
        }
      }
    }
    await this.pruneStaleCabinetWorkspaces(String(ws.id))
    this.syncDispatchTools()
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed: ${err instanceof Error ? err.message : String(err)}`)
    })
    try {
      this.reconcileActiveMatters()
    } catch (err) {
      this.log.warn(`reconcileActiveMatters failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /**
   * Unarchive any active enabled seat session that was archived externally at runtime
   * (e.g. via leaked native shortcuts / IPC), preventing permanent primary/seat lockout (BUG-396).
   */
  async healProtectedArchivedSeats(archivedSessionIds?: readonly unknown[]): Promise<void> {
    if (this.relocateInFlight !== undefined) return
    const wsReg = this.ctx.get('workspaceRegistry')
    if (wsReg === undefined) return
    const archived = new Set((archivedSessionIds ?? wsReg.archivedSessionIds).map(String))
    if (archived.size === 0) return
    const manifest = this.ctx.cabinetHost.getManifest()
    const primaryId = resolvePrimarySeat(manifest)?.id
    for (const seat of manifest.seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      if (this.rotatingSeats.has(seat.id)) continue
      if (!archived.has(seat.currentSessionId)) continue
      const sid = SessionId(seat.currentSessionId)
      this.log.warn(`protecting active seat=${seat.id} session=${seat.currentSessionId} from accidental archive`)
      await wsReg.unarchiveSession(sid).catch((err: unknown) => {
        this.log.warn(`failed to unarchive protected seat=${seat.id}: ${err instanceof Error ? err.message : String(err)}`)
      })
      if (seat.id === primaryId && typeof wsReg.pinSession === 'function') {
        await wsReg.pinSession(sid).catch(() => {})
      }
    }
  }

  /** Lazy-create (or return existing unarchived) native root session for any enabled seat (single-flight). */
  async ensureSeatSession(seatId: string): Promise<string> {
    const existingFlight = this.ensuringSeats.get(seatId)
    if (existingFlight !== undefined) return existingFlight
    const run = this.runEnsureSeatSession(seatId).finally(() => {
      if (this.ensuringSeats.get(seatId) === run) this.ensuringSeats.delete(seatId)
    })
    this.ensuringSeats.set(seatId, run)
    // HMR teardown must wait for an in-flight lazy wake even though it is not queued on manifest:all.
    this.ctx.cabinetHost.trackDiskWrite(run.then(() => undefined, () => undefined))
    return run
  }

  /**
   * Lazy-create (or return existing unarchived) dedicated「例行」session for a seat (single-flight).
   * Routine runs use this session instead of the seat's 1v1 conversation, so a background run
   * can never turn a never-chatted seat's blank onboarding into an active conversation.
   */
  async ensureRoutineSession(seatId: string): Promise<string> {
    const existingFlight = this.ensuringRoutineSessions.get(seatId)
    if (existingFlight !== undefined) return existingFlight
    const run = this.runEnsureRoutineSession(seatId).finally(() => {
      if (this.ensuringRoutineSessions.get(seatId) === run) this.ensuringRoutineSessions.delete(seatId)
    })
    this.ensuringRoutineSessions.set(seatId, run)
    this.ctx.cabinetHost.trackDiskWrite(run.then(() => undefined, () => undefined))
    return run
  }

  private async runEnsureRoutineSession(seatId: string): Promise<string> {
    const host = this.ctx.cabinetHost
    if (this.isRelocating()) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成后再执行例行事务。')
    }
    const seat = host.getSeatById(seatId)
    if (seat === undefined || seat.disabled === true) {
      throw new Error(`Unknown or disabled seat "${seatId}".`)
    }
    const saved = loadRoutineSessions(host.dataDir)[seatId]
    if (saved !== undefined) {
      const archived = this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(saved))
      if (!archived) {
        host.bindSeatSession(seatId, saved, host.deskDir)
        return saved
      }
    }
    ensureWorkspaceDirectory(host.deskDir)
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')
    const preSid = SessionId(`session-${randomUUID()}`)
    const created = await this.ctx.sessionController.create({
      workspaceId: ws.id,
      agentPreset: seat.preset,
      sessionId: preSid,
    })
    await this.ctx.sessionController.rename({
      sessionId: created.sessionId,
      title: `例行 · ${seat.displayName}`,
    })
    saveRoutineSessions(host.dataDir, { ...loadRoutineSessions(host.dataDir), [seatId]: String(created.sessionId) })
    host.bindSeatSession(seatId, String(created.sessionId), host.deskDir)
    this.log.info(`routine session ready seat=${seatId} session=${String(created.sessionId)}`)
    return String(created.sessionId)
  }

  private async runEnsureSeatSession(seatId: string): Promise<string> {
    const host = this.ctx.cabinetHost
    if (this.isRelocating()) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成后再唤醒席位。')
    }
    const initial = host.getSeatById(seatId)
    if (initial === undefined || initial.disabled === true) {
      throw new Error(`Unknown or disabled seat "${seatId}".`)
    }
    if (
      initial.currentSessionId !== undefined
      && !this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(initial.currentSessionId))
    ) {
      host.bindSeatSession(initial.id, initial.currentSessionId, host.deskDir)
      return initial.currentSessionId
    }

    ensureWorkspaceDirectory(host.deskDir)
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')
    const preSid = SessionId(`session-${randomUUID()}`)
    host.bindSeatSession(initial.id, String(preSid), host.deskDir)
    const created = await this.ctx.sessionController.create({
      workspaceId: ws.id,
      agentPreset: initial.preset,
      sessionId: preSid,
    })
    await this.ctx.sessionController.rename({
      sessionId: created.sessionId,
      title: initial.displayName,
    })
    if (this.isPrimarySeatId(seatId)) {
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
    }
    const sid = String(created.sessionId)
    if (this.isRelocating()) {
      await this.ctx.workspaceRegistry.archiveSession(created.sessionId, { stopActivity: true }).catch(() => {})
      throw new Error('工作台搬家正在进行中，本次席位唤醒已取消，请在搬家完成后重试。')
    }

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const latest = host.getManifest()
      const idx = latest.seats.findIndex(s => s.id === seatId)
      const current = latest.seats[idx]
      if (current === undefined) throw new Error(`Seat "${seatId}" was removed during lazy wake.`)
      if (
        current.currentSessionId !== undefined
        && !this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(current.currentSessionId))
      ) {
        await this.ctx.workspaceRegistry.archiveSession(created.sessionId).catch(() => {})
        host.bindSeatSession(current.id, current.currentSessionId, host.deskDir)
        return current.currentSessionId
      }
      const nextSeats = latest.seats.map((s, i) => (i === idx ? { ...s, currentSessionId: sid } : s))
      try {
        host.commitManifest({ ...latest, deskDir: host.deskDir, seats: nextSeats }, latest.revision)
        break
      } catch (err) {
        if (err instanceof RevisionConflictError && attempt + 1 < 4) {
          this.reloadManifestQuietly(host)
          continue
        }
        await this.ctx.workspaceRegistry.archiveSession(created.sessionId).catch(() => {})
        throw err
      }
    }

    host.bindSeatSession(seatId, sid, host.deskDir)
    this.log.info(`lazy-woke seat=${seatId} session=${sid}`)
    this.syncDispatchTools()
    return sid
  }

  private async pruneStaleCabinetWorkspaces(keepWorkspaceId: string): Promise<void> {
    const wsReg = this.ctx.get('workspaceRegistry')
    if (wsReg === undefined) return
    if (typeof wsReg.list !== 'function') return
    const archived = new Set((isUnknownArray(wsReg.archivedSessionIds) ? wsReg.archivedSessionIds : []).map(String))
    const pinned = new Set((isUnknownArray(wsReg.pinnedSessionIds) ? wsReg.pinnedSessionIds : []).map(String))
    const manifest = this.ctx.cabinetHost.getManifest()
    const primarySid = resolvePrimarySeat(manifest)?.currentSessionId
    const activeSeatSids = new Set(
      manifest.seats.flatMap(s => (s.disabled !== true && s.currentSessionId !== undefined ? [s.currentSessionId] : [])),
    )
    const cabinetWorkspaces = wsReg.list().filter(w => w.title === '私人幕僚台' || w.title === '高管幕僚台')
    for (const ws of cabinetWorkspaces) {
      const wsId = String(ws.id)
      const sids = (isUnknownArray(ws.sessionIds) ? ws.sessionIds : []).map(String)
      if (typeof wsReg.unpinSession === 'function') {
        for (const sid of sids) {
          if (sid !== primarySid && pinned.has(sid)) {
            await wsReg.unpinSession(SessionId(sid)).catch((err: unknown) => {
              this.log.warn(`failed to unpin stale session=${sid}: ${err instanceof Error ? err.message : String(err)}`)
              return false
            })
          }
        }
      }
      if (wsId === keepWorkspaceId || typeof wsReg.delete !== 'function') continue
      if (!sids.some(sid => activeSeatSids.has(sid)) && sids.every(sid => archived.has(sid))) {
        await wsReg.delete(ws.id).catch((err: unknown) => {
          this.log.warn(`failed to delete stale workspace=${wsId}: ${err instanceof Error ? err.message : String(err)}`)
          return false
        })
      }
    }
  }

  /** Align a bound seat's native session with its updated `preset` (in-place if blank, else 6-step rotate). */
  async syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    if (this.manifestLockContext.getStore() === true) return this.syncSeatPresetOrRotateLocked(seatId)
    return this.withManifestLock(() => this.syncSeatPresetOrRotateLocked(seatId))
  }

  private async syncSeatPresetOrRotateLocked(
    seatId: string,
  ): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    const host = this.ctx.cabinetHost
    const seat = host.getSeatById(seatId)
    if (seat === undefined || seat.disabled === true || seat.currentSessionId === undefined) {
      return { rotated: false }
    }
    const sid = seat.currentSessionId
    const live = this.ctx.agents.list().find(a => String(a.id) === sid)
    if (live !== undefined) {
      const own = await live.session.readEvents(live.session.inheritedEventCount)
      const hasStarted = own.some(e => (e as { type?: string }).type === 'turn/start')
      if (!hasStarted) {
        const ap = getOptionalCtxService(this.ctx, 'agentPresets') as { select?: (a: Agent, p: string) => Promise<string> } | undefined
        if (typeof ap?.select === 'function') {
          try {
            await ap.select(live, seat.preset)
            host.notifySessionPresetChanged(sid, seat.preset)
            this.syncDispatchTools(sid)
            return { rotated: false }
          } catch {
            // Fall through to 6-step rotation
          }
        }
      }
    }
    const outcome = await this.rotateSeat(seatId)
    return { rotated: true, outcome }
  }

  private buildRotationPorts(opts: {
    readonly fallbackSeatId?: string
    readonly archiveErrorMode: 'rotate' | 'relocate'
    readonly onWorkspaceEnsured?: (workspaceId: string) => void
    readonly onManifestCommitted: (committed: ReturnType<SeatLifecycleDeps['ctx']['cabinetHost']['commitManifest']>) => void
  }): Parameters<typeof executeSeatRotation>[0] {
    const host = this.ctx.cabinetHost
    const hooks = this.brainHooks
    return {
      readManifest: () => host.getManifest(),
      reloadManifest: () => { this.reloadManifestQuietly(host) },
      ensureWorkspace: async (dir) => {
        const ws = await this.ctx.workspaceRegistry.create(dir, '私人幕僚台')
        const id = String(ws.id)
        opts.onWorkspaceEnsured?.(id)
        return { id }
      },
      createSession: async ({ workspaceId, agentPreset, seatId }) => {
        const preSid = SessionId(`session-${randomUUID()}`)
        host.bindSeatSession(seatId, String(preSid), host.deskDir)
        const res = await this.ctx.sessionController.create({
          workspaceId: WorkspaceId(workspaceId),
          agentPreset,
          sessionId: preSid,
        })
        return { sessionId: String(res.sessionId) }
      },
      renameSession: async ({ sessionId, title }) => {
        await this.ctx.sessionController.rename({ sessionId: SessionId(sessionId), title })
      },
      pinSession: async (sessionId, seat) => {
        const targetId = seat?.id ?? opts.fallbackSeatId
        if (targetId !== undefined && this.isPrimarySeatId(targetId)) {
          await this.ctx.workspaceRegistry.pinSession(SessionId(sessionId))
        }
      },
      listSchedules: async sessionId => listLiveSchedulesForSession(this.ctx.schedule, sessionId),
      createSchedule: async (sessionId, payload) => {
        const created = await createScheduleForSession(this.ctx.schedule, sessionId, {
          title: payload.title,
          prompt: payload.prompt,
          timing: payload.timing,
        })
        return { id: String(created.id) }
      },
      deleteSchedule: async ({ id }) => deleteScheduleById(this.ctx.schedule, id),
      retargetSchedule: async ({ id, toSessionId }) => retargetScheduleToSession(this.ctx.schedule, id, toSessionId),
      archiveSession: async (sessionId) => {
        if (opts.archiveErrorMode === 'relocate') {
          await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId)).catch((err: unknown) => {
            this.log.warn(`archiveSession failed during relocate (${sessionId}): ${err instanceof Error ? err.message : String(err)}`)
          })
          return
        }
        try {
          await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId))
        } catch (err) {
          if (err instanceof Error && err.name === 'WorkspaceActiveSessionError') {
            this.log.warn(`archiveSession skipped on old session ${sessionId} after rotation commit: ${err.message}`)
          } else {
            this.log.warn(`archiveSession failed on old session ${sessionId} after rotation commit: ${err instanceof Error ? err.message : String(err)}`)
          }
        }
      },
      saveManifest: (nextManifest, expectedRevision) => {
        const committed = host.commitManifest(nextManifest, expectedRevision)
        opts.onManifestCommitted(committed)
        return committed
      },
      ...(hooks !== undefined ? {
        onBeforeRotate: async (seat, oldSessionId) => {
          const live = this.ctx.agents.list().find(a => String(a.id) === oldSessionId)
          if (live !== undefined) {
            await hooks.consolidateSessionNow(live, seat, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
          }
        },
      } : {}),
    }
  }

  /** Rotate one seat onto a fresh native root session (or relocate it to a new clean deskDir). */
  async rotateSeat(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    if (this.rotatingSeats.has(seatId) || this.rotationReservations.has(seatId)) {
      throw new Error('该席位正在开启新篇章，请等待当前轮转完成。')
    }
    // Reserve synchronously before the manifest queue so two same-tick rotate requests cannot
    // both pass the pre-check and then rotate twice sequentially (B1-P1-2 regression).
    this.rotationReservations.add(seatId)
    try {
      if (this.manifestLockContext.getStore() === true) return await this.rotateSeatLocked(seatId, targetDeskDir)
      return await this.withManifestLock(() => this.rotateSeatLocked(seatId, targetDeskDir))
    } finally {
      this.rotationReservations.delete(seatId)
    }
  }

  private async rotateSeatLocked(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    if (this.rotatingSeats.has(seatId)) {
      throw new Error('该席位正在开启新篇章，请等待当前轮转完成。')
    }
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成后再轮转席位。')
    }
    const busy = this.isSeatBusy(seatId)
    if (busy.busy) {
      throw new Error(`席位 "${seatId}" 当前正在执行任务或等待审批（${busy.reason ?? 'busy'}），请完成后再轮转。`)
    }
    this.rotatingSeats.add(seatId)
    try {
      const host = this.ctx.cabinetHost
      const destDir = targetDeskDir ?? host.deskDir
      const check = validateDeskDir(destDir, {
        dshHome: host.dshHome,
        userHome: host.userHome,
        packageDir: host.packageDir,
        dataDir: host.dataDir,
      })
      if (!check.ok) {
        throw new Error(check.error)
      }
      ensureWorkspaceDirectory(check.canonicalPath)
      ensureDeskBoundaryMarker(check.canonicalPath)

      const canonicalTarget = check.canonicalPath
      const outcome = await executeSeatRotation(
        this.buildRotationPorts({
          fallbackSeatId: seatId,
          archiveErrorMode: 'rotate',
          onManifestCommitted: (committed) => {
            const seat = committed.seats.find(s => s.id === seatId)
            if (seat?.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, canonicalTarget)
            }
          },
        }),
        {
          manifest: host.getManifest(),
          seatId,
          targetDeskDir: canonicalTarget,
        },
      )
      this.syncDispatchTools()
      const rotatedSession = this.ctx.agents.get(SessionId(outcome.newSessionId))?.session
        ?? (outcome.oldSessionId !== undefined ? this.ctx.agents.get(SessionId(outcome.oldSessionId))?.session : undefined)
      if (rotatedSession !== undefined) {
        recordCabinetTrace(rotatedSession, 'plugin:cabinet/lifecycle', {
          op: 'seat_rotate',
          seatId,
          sessionId: outcome.newSessionId,
          detail: outcome.oldSessionId !== undefined ? `from=${outcome.oldSessionId}` : 'fresh',
        })
      }
      await this.syncRoutineSchedules().catch((err: unknown) => {
        this.log.warn(`syncRoutineSchedules failed after rotateSeat(${seatId}): ${err instanceof Error ? err.message : String(err)}`)
      })
      return outcome
    } finally {
      this.rotatingSeats.delete(seatId)
    }
  }

  /** BUG-437: files copied by the last `relocateDeskDir` (the old desk is kept as a snapshot). */
  getLastDeskMigration(): { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined {
    return this.lastDeskMigration
  }

  /**
   * BUG-437:「搬家」must actually carry the desk contents. Copy every top-level entry (except the
   * boundary marker) into the new desk without overwriting anything there; the old desk stays
   * untouched as a recoverable snapshot. Symlinks and non-file entries are counted as skipped.
   */
  private migrateDeskContents(
    oldDeskDir: string,
    newDeskDir: string,
  ): { readonly migratedFiles: number; readonly skippedConflicts: number } {
    return migrateDeskContents(oldDeskDir, newDeskDir)
  }

  /** Relocate active seats (primary + materialized specialists) to a brand-new clean desk directory atomically. */
  async relocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成。')
    }
    if (this.rotatingSeats.size > 0) {
      throw new Error('有席位正在开启新篇章，请等待轮转完成后再搬家。')
    }
    if (this.ensuringSeats.size > 0) {
      throw new Error('有席位正在唤醒中，请等待该席位就绪后再搬家。')
    }
    if (this.ensuringRoutineSessions.size > 0) {
      throw new Error('有例行会话正在准备中，请等待完成后再搬家。')
    }
    const host = this.ctx.cabinetHost
    const run = host.writeQueue
      .run('manifest:all', () => {
        if (this.rotatingSeats.size > 0) throw new Error('有席位正在开启新篇章，请等待轮转完成后再搬家。')
        if (this.ensuringSeats.size > 0) throw new Error('有席位正在唤醒中，请等待该席位就绪后再搬家。')
        if (this.ensuringRoutineSessions.size > 0) throw new Error('有例行会话正在准备中，请等待完成后再搬家。')
        this.relocateInFlight = run
        return host.writeQueue.run('matters:all', () => this.runRelocateDeskDir(newDeskDir))
      })
      .finally(() => {
        if (this.relocateInFlight === run) this.relocateInFlight = undefined
      })
    const outcomes = await run
    // Run routine reconciliation after releasing the manifest lock: it may lazily wake seats.
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed after relocateDeskDir: ${err instanceof Error ? err.message : String(err)}`)
    })
    return outcomes
  }

  /**
   * A relocated desk invalidates the old「例行」sessions (their cwd is the previous desk). Archive
   * them and drop the ledger so the next routine run creates fresh sessions under the new desk.
   */
  private async retireRoutineSessionsForRelocation(): Promise<void> {
    const host = this.ctx.cabinetHost
    const ledger = loadRoutineSessions(host.dataDir)
    const ids = Object.values(ledger)
    if (ids.length === 0) return
    for (const sid of ids) {
      try {
        await this.ctx.workspaceRegistry.archiveSession(SessionId(sid), { stopActivity: true })
      } catch (err) {
        this.log.warn(`failed to archive routine session ${sid} during relocation: ${formatErr(err)}`)
      }
    }
    // Re-read before saving: a concurrent ensure may have saved a fresh mapping during the awaits.
    const fresh = loadRoutineSessions(host.dataDir)
    const next: Record<string, string> = {}
    for (const [seatId, routineSid] of Object.entries(fresh)) {
      if (ledger[seatId] !== routineSid) next[seatId] = routineSid
    }
    saveRoutineSessions(host.dataDir, next)
  }

  private async runRelocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    const host = this.ctx.cabinetHost
    const check = validateDeskDir(newDeskDir, {
      dshHome: host.dshHome,
      userHome: host.userHome,
      packageDir: host.packageDir,
      dataDir: host.dataDir,
    })
    if (!check.ok) {
      throw new Error(check.error)
    }
    const canonicalPath = check.canonicalPath
    const currentDesk = validateDeskDir(host.deskDir, {
      dshHome: host.dshHome,
      userHome: host.userHome,
      packageDir: host.packageDir,
      dataDir: host.dataDir,
    })
    if (currentDesk.ok && currentDesk.canonicalPath === canonicalPath) return []
    // BUG-845: matter status is the single source of truth — an active matter whose session was just
    // archived (async closeAndArchiveMatter still in flight) must still block the move. Check before
    // reconcileActiveMatters(), which would otherwise auto-archive archived-session matters mid-call.
    const liveMatters = host.getMatters().filter(isActiveMatter)
    if (liveMatters.length > 0) {
      throw new Error(`还有 ${liveMatters.length} 件在办事项仍绑定当前工作台（${liveMatters.map(m => m.title).slice(0, 3).join('、')}）。请先办完归档或等待完成后再搬家。`)
    }
    if (this.hasOpenDispatches()) {
      throw new Error('还有在途派单子代理正在执行，请等待所有派单结算后再搬家工作台。')
    }
    for (const agent of this.ctx.agents.list()) {
      if (host.classifySessionRole(agent) !== 'primary-topic') continue
      const topicBusy = this.isAgentBusy(String(agent.id))
      if (topicBusy.busy) {
        throw new Error(`当前工作台仍有活跃主题会话（${topicBusy.reason ?? 'busy'}），请等待该会话完成后再搬家工作台。`)
      }
    }
    try {
      this.reconcileActiveMatters()
    } catch (err) {
      this.log.warn(`reconcileActiveMatters failed before desk relocate: ${err instanceof Error ? err.message : String(err)}`)
    }

    for (const seat of host.getManifest().seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      const busy = this.isSeatBusy(seat.id)
      if (busy.busy) {
        throw new Error(`席位「${seat.displayName}」正在执行任务或等待审批，请完成后再搬家工作台。`)
      }
    }

    this.stampMatterDeskDirs(host.deskDir)
    ensureWorkspaceDirectory(canonicalPath)
    this.lastDeskMigration = this.migrateDeskContents(host.deskDir, canonicalPath)
    ensureDeskBoundaryMarker(canonicalPath)
    let targetWorkspaceId: string | undefined

    const outcomes = await executeDeskRelocation(
      this.buildRotationPorts({
        archiveErrorMode: 'relocate',
        onWorkspaceEnsured: (wsId) => { targetWorkspaceId = wsId },
        onManifestCommitted: (committed) => {
          for (const seat of committed.seats) {
            if (seat.disabled !== true && seat.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, canonicalPath)
            }
          }
        },
      }),
      {
        manifest: host.getManifest(),
        targetDeskDir: canonicalPath,
      },
    )

    await this.retireRoutineSessionsForRelocation()
    const keepWsId = targetWorkspaceId ?? String((await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')).id)
    await this.pruneStaleCabinetWorkspaces(keepWsId)
    this.rebindInboxWatcher(host.deskDir)
    this.syncDispatchTools()
    const relocatedSession = outcomes
      .map(o => this.ctx.agents.get(SessionId(o.newSessionId))?.session)
      .find((s): s is NonNullable<typeof s> => s !== undefined)
      ?? this.ctx.agents.list()[0]?.session
    if (relocatedSession !== undefined) {
      recordCabinetTrace(relocatedSession, 'plugin:cabinet/lifecycle', {
        op: 'desk_relocate',
        sessionId: String(relocatedSession.id),
        detail: `${canonicalPath} (seats=${outcomes.length})`,
      })
    }
    return outcomes
  }
}
