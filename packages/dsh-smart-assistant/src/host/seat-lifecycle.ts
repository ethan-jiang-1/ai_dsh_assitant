/**
 * Single-responsibility coordinator for Seat lifecycle, lazy materialization,
 * 6-step lossless session rotation, desk directory relocation, and stale workspace pruning.
 *
 * @module dsh-smart-assistant/host/seat-lifecycle
 */
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  RevisionConflictError,
  ensureDeskBoundaryMarker,
  executeDeskRelocation,
  executeSeatRotation,
  isInsideDir,
  resolvePrimarySeat,
  resolveCanonicalSync,
  validateDeskDir,
  type SeatRotationOutcome,
  type SeatSpec,
} from '../core/index.ts'
import type { BrainHooksHandle } from './brain-hooks.ts'
import { getOptionalCtxService, recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import { RELOCATE_CONSOLIDATE_TIMEOUT_MS } from './roster-shared.ts'
import {
  createScheduleForSession,
  deleteScheduleById,
  listLiveSchedulesForSession,
  retargetScheduleToSession,
} from './schedule-helpers.ts'

export interface SeatLifecycleDeps {
  readonly ctx: Context
  readonly log: SubsystemLogger
  readonly brainHooks: BrainHooksHandle | undefined
  readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  readonly syncRoutineSchedules: () => Promise<ReadonlyMap<string, string>>
  readonly reconcileActiveMatters: () => number
  readonly rebindInboxWatcher: (deskDir: string) => void
}

export class SeatLifecycleCoordinator {
  private readonly ctx: Context
  private readonly log: SubsystemLogger
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  private readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  private readonly syncRoutineSchedules: () => Promise<ReadonlyMap<string, string>>
  private readonly reconcileActiveMatters: () => number
  private readonly rebindInboxWatcher: (deskDir: string) => void

  private readonly rotatingSeats = new Set<string>()
  private readonly ensuringSeats = new Map<string, Promise<string>>()
  private reconcileInFlight: Promise<void> | undefined
  private relocateInFlight: Promise<readonly SeatRotationOutcome[]> | undefined
  private lastReconcileError: string | undefined
  private lastDeskMigration: { readonly migratedFiles: number; readonly skippedConflicts: number } | undefined

  constructor(deps: SeatLifecycleDeps) {
    this.ctx = deps.ctx
    this.log = deps.log
    this.brainHooks = deps.brainHooks
    this.isAgentBusy = deps.isAgentBusy
    this.syncDispatchTools = deps.syncDispatchTools
    this.syncRoutineSchedules = deps.syncRoutineSchedules
    this.reconcileActiveMatters = deps.reconcileActiveMatters
    this.rebindInboxWatcher = deps.rebindInboxWatcher
  }

  dispose(): void {
    this.rotatingSeats.clear()
    this.ensuringSeats.clear()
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
    if (seat?.currentSessionId === undefined) return { busy: false }
    return this.isAgentBusy(seat.currentSessionId)
  }

  /**
   * V3 D2 Reconciliation (single-flight):
   * - Binds any already-persisted seat sessions;
   * - Creates and uniquely pins ONLY the declarative `primary` seat if it has no session yet;
   * - Leaves non-primary specialist seats lazy until first `cabinet_ask` or `ensureSeatSession()`.
   */
  async reconcileSeats(): Promise<void> {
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

    mkdirSync(host.deskDir, { recursive: true })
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
          if (err instanceof RevisionConflictError && attempt < 3) continue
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
  async healProtectedArchivedSeats(): Promise<void> {
    if (this.relocateInFlight !== undefined) return
    const wsReg = this.ctx.get('workspaceRegistry')
    if (wsReg === undefined) return
    const archived = new Set(wsReg.archivedSessionIds.map(String))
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
    return run
  }

  private async runEnsureSeatSession(seatId: string): Promise<string> {
    const host = this.ctx.cabinetHost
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

    mkdirSync(host.deskDir, { recursive: true })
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
        if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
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
    const wsReg = this.ctx.workspaceRegistry as unknown as {
      list?: () => readonly { readonly id: unknown; readonly title?: string; readonly sessionIds?: readonly unknown[] }[]
      delete?: (id: never) => Promise<boolean>
      unpinSession?: (id: never) => Promise<unknown>
      archivedSessionIds?: readonly unknown[]
      pinnedSessionIds?: readonly unknown[]
    }
    if (typeof wsReg.list !== 'function') return
    const archived = new Set((wsReg.archivedSessionIds ?? []).map(String))
    const pinned = new Set((wsReg.pinnedSessionIds ?? []).map(String))
    const manifest = this.ctx.cabinetHost.getManifest()
    const primarySid = resolvePrimarySeat(manifest)?.currentSessionId
    const activeSeatSids = new Set(
      manifest.seats.flatMap(s => (s.disabled !== true && s.currentSessionId !== undefined ? [s.currentSessionId] : [])),
    )
    const cabinetWorkspaces = wsReg.list().filter(w => w.title === '私人幕僚台' || w.title === '高管幕僚台')
    for (const ws of cabinetWorkspaces) {
      const wsId = String(ws.id)
      const sids = (ws.sessionIds ?? []).map(String)
      if (typeof wsReg.unpinSession === 'function') {
        for (const sid of sids) {
          if (sid !== primarySid && pinned.has(sid)) {
            await wsReg.unpinSession(SessionId(sid) as never).catch(() => false)
          }
        }
      }
      if (wsId === keepWorkspaceId || typeof wsReg.delete !== 'function') continue
      if (!sids.some(sid => activeSeatSids.has(sid)) && sids.every(sid => archived.has(sid))) {
        await wsReg.delete(ws.id as never).catch(() => false)
      }
    }
  }

  /** Align a bound seat's native session with its updated `preset` (in-place if blank, else 6-step rotate). */
  async syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    const host = this.ctx.cabinetHost
    const seat = host.getSeatById(seatId)
    if (seat === undefined || seat.disabled === true || seat.currentSessionId === undefined) {
      return { rotated: false }
    }
    const sid = seat.currentSessionId
    const live = this.ctx.agents.list().find(a => String(a.id) === sid)
    if (live !== undefined) {
      // oxlint-disable-next-line typescript/no-deprecated -- existing reader deferred per 2026-09-09 DSH policy
      const own = live.session.ownEvents()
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
          workspaceId: workspaceId as never,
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
      if (!check.ok || check.canonicalPath === undefined) {
        throw new Error(check.error ?? `Invalid desk directory: ${destDir}`)
      }
      mkdirSync(check.canonicalPath, { recursive: true })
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
    const run = this.runRelocateDeskDir(newDeskDir).finally(() => {
      if (this.relocateInFlight === run) this.relocateInFlight = undefined
    })
    this.relocateInFlight = run
    return run
  }

  private async runRelocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    const host = this.ctx.cabinetHost
    const check = validateDeskDir(newDeskDir, {
      dshHome: host.dshHome,
      userHome: host.userHome,
      packageDir: host.packageDir,
      dataDir: host.dataDir,
    })
    if (!check.ok || check.canonicalPath === undefined) {
      throw new Error(check.error ?? `Invalid desk directory: ${newDeskDir}`)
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
    const liveMatters = host.getMatters().filter(m => m.status !== 'archived')
    if (liveMatters.length > 0) {
      throw new Error(`还有 ${liveMatters.length} 件在办事项仍绑定当前工作台（${liveMatters.map(m => m.title).slice(0, 3).join('、')}）。请先办完归档或等待完成后再搬家。`)
    }
    try {
      this.reconcileActiveMatters()
    } catch (err) {
      this.log.warn(`reconcileActiveMatters failed before desk relocate: ${err instanceof Error ? err.message : String(err)}`)
    }

    for (const seat of host.getManifest().seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      const busy = this.isAgentBusy(seat.currentSessionId)
      if (busy.busy) {
        throw new Error(`席位「${seat.displayName}」正在执行任务或等待审批，请完成后再搬家工作台。`)
      }
    }

    mkdirSync(canonicalPath, { recursive: true })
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
    await this.syncRoutineSchedules().catch((err: unknown) => {
      this.log.warn(`syncRoutineSchedules failed after relocateDeskDir: ${err instanceof Error ? err.message : String(err)}`)
    })
    return outcomes
  }
}

/**
 * Copy the desk contents into a new desk without overwriting anything there (BUG-437). Symlinks
 * and non-file entries count as skipped; the old desk stays as a recoverable snapshot.
 *
 * Both roots are canonicalized before the containment check so host path aliases (macOS
 * `/var` -> `/private/var`) cannot turn a nested target into `sub/sub/...` recursion (BUG-713).
 *
 * @param oldDeskDir - Current desk directory (may be an un-canonicalized host spelling).
 * @param newDeskDir - Destination desk directory.
 * @returns Counts of copied files and skipped (symlink/conflict) entries.
 */
export function migrateDeskContents(
  oldDeskDir: string,
  newDeskDir: string,
): { readonly migratedFiles: number; readonly skippedConflicts: number } {
  const sourceRoot = resolveCanonicalSync(oldDeskDir, oldDeskDir)
  const targetRoot = resolveCanonicalSync(newDeskDir, newDeskDir)
  if (sourceRoot === targetRoot || !existsSync(sourceRoot)) return { migratedFiles: 0, skippedConflicts: 0 }
  let migratedFiles = 0
  let skippedConflicts = 0
  const fold = (value: string): string =>
    process.platform === 'darwin' || process.platform === 'win32' ? value.toLowerCase() : value
  const targetInsideSource = isInsideDir(fold(targetRoot), fold(sourceRoot))
  const walk = (rel: string): void => {
    const src = join(sourceRoot, rel)
    const dst = join(targetRoot, rel)
    // Never recurse into a target nested inside the source desk.
    if (targetInsideSource && isInsideDir(fold(src), fold(targetRoot))) return
    let stat: ReturnType<typeof lstatSync>
    try { stat = lstatSync(src) } catch { return }
    if (stat.isSymbolicLink()) { skippedConflicts += 1; return }
    if (stat.isDirectory()) {
      mkdirSync(dst, { recursive: true })
      for (const name of readdirSync(src)) walk(rel === '' ? name : join(rel, name))
      return
    }
    if (!stat.isFile()) { skippedConflicts += 1; return }
    if (existsSync(dst)) { skippedConflicts += 1; return }
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
    migratedFiles += 1
  }
  for (const name of readdirSync(sourceRoot)) {
    if (name === '.cabinet-desk') continue
    walk(name)
  }
  return { migratedFiles, skippedConflicts }
}
