/**
 * Web-only Roster Bridge (`cabinet-roster` — disabled in Headless `dev-task` overlay):
 * - Declaratively binds 1 seat = 1 native DSH root session in `<deskDir>` (zero hardcoded seat names).
 * - Dynamically registers single-hop `cabinet_ask` ONLY on seats declaring `canDispatch: true`.
 * - Enforces B1/B2 safe cold wake via `ctx.sessionController.resolveAgent` (NEVER `agents.resume()`),
 *   checks active sessions via `ctx.agents.list()` (NEVER `roots()`), rejects busy targets cleanly
 *   (`busy_with_user`), and listens on `'session/event'` for BOTH `approval/asked` AND
 *   `tool/call` (`ask_user_question`) to unwind `wait: true` immediately without deadlock.
 * - Provides 6-step idempotent session rotation & `deskDir` relocation backed by `cabinet-core`.
 *
 * @module dsh-smart-assistant/host/roster-bridge
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { ScheduleId, type ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-workspace'
import {
  EXTERNAL_SEND_UNKNOWN_GUIDANCE,
  ensureDeskBoundaryMarker,
  executeDeskRelocation,
  executeSeatRotation,
  validateDeskDir,
  type ScheduleRecordInput,
  type SeatRotationOutcome,
  type SeatSpec,
} from 'cabinet-core'
import type { BrainHooksHandle } from './brain-hooks.ts'
import type { CabinetHostService } from './service.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    cabinetRoster: CabinetRosterService
  }
}

const DEFAULT_WAIT_TIMEOUT_MS = 90_000
const RELOCATE_CONSOLIDATE_TIMEOUT_MS = 8_000

function isPendingQuestionCall(event: { readonly type: string; readonly data?: unknown }): boolean {
  if (event.type !== 'tool/call') return false
  const data = event.data as { name?: unknown } | undefined
  return data?.name === 'ask_user_question' || data?.name === 'ask_user'
}

export class CabinetRosterService extends Service {
  static inject = ['cabinetHost', 'sessionController', 'workspaceRegistry', 'schedule', 'agents', 'tools']

  private readonly pendingInteractions = new Map<string, Set<string>>()
  private readonly dispatchDisposers = new Map<string, () => void>()
  private readonly rotatingSeats = new Set<string>()
  private readonly brainHooks: BrainHooksHandle | undefined
  private reconcileInFlight: Promise<void> | undefined
  private relocateInFlight: Promise<readonly SeatRotationOutcome[]> | undefined
  private lastReconcileError: string | undefined

  constructor(ctx: Context, brainHooks?: BrainHooksHandle) {
    super(ctx, 'cabinetRoster')
    this.brainHooks = brainHooks

    // Track pending approval / ask_user_question per session and guard bound seat presets against Day-0 blank hijack
    ctx.on('session/event', (session, event) => {
      const sid = String(session.id)
      if (event.type === 'approval/asked') {
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`approval:${String(event.data.id)}`)
        this.pendingInteractions.set(sid, set)
      } else if (event.type === 'approval/decided') {
        this.pendingInteractions.get(sid)?.delete(`approval:${String(event.data.id)}`)
      } else if (isPendingQuestionCall(event)) {
        const callId = String((event.data as { callId?: unknown; id?: unknown }).callId ?? (event.data as { id?: unknown }).id ?? 'q')
        const set = this.pendingInteractions.get(sid) ?? new Set<string>()
        set.add(`question:${callId}`)
        this.pendingInteractions.set(sid, set)
      } else if (event.type === 'tool/result') {
        const callId = String(event.data.message.toolCallId)
        this.pendingInteractions.get(sid)?.delete(`question:${callId}`)
      } else if ((event as { type: string }).type === 'agent-preset/selected') {
        const selected = (event as { data?: { agentPreset?: unknown } }).data?.agentPreset
        const live = ctx.agents.list().find(a => String(a.id) === sid)
        if (live !== undefined && typeof selected === 'string') this.enforceSeatPreset(live, selected)
      }
    })

    // Dynamically register `cabinet_ask` ONLY on seats declaring `canDispatch: true` (strict hop = 1)
    this.syncDispatchTools()
    ctx.on('agent/created', ({ agent }) => {
      this.bindDispatchTool(agent)
      queueMicrotask(() => { this.enforceSeatPreset(agent) })
    })
    ctx.on('agent/disposed', ({ agent }) => {
      const sid = String(agent.id)
      this.dispatchDisposers.delete(sid)
      this.pendingInteractions.delete(sid)
    })
    ctx.effect(() => () => {
      for (const dispose of this.dispatchDisposers.values()) dispose()
      this.dispatchDisposers.clear()
    }, 'cabinet-roster.dispatchTools')

    // Ensure declarative seats have root sessions in `<deskDir>` asynchronously on init
    ctx.effect(() => {
      void this.reconcileSeats().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err)
        this.lastReconcileError = message
        ctx.logger.warn(`cabinet-roster: initial seat reconciliation failed: ${message}`)
      })
      return () => {}
    }, 'cabinet-roster.reconcile')
  }

  /** Last initial or manual seat reconciliation error, if any. */
  getReconcileError(): string | undefined {
    return this.lastReconcileError
  }

  /** Ensure every active seat in `cabinet.yaml` has a pinned, title-locked native root session (single-flight). */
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
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '高管幕僚台')

    let changed = false
    const updatedSeats: SeatSpec[] = []

    for (const seat of manifest.seats) {
      if (seat.disabled === true) {
        updatedSeats.push(seat)
        continue
      }
      if (seat.currentSessionId !== undefined) {
        host.bindSeatSession(seat.id, seat.currentSessionId, host.deskDir)
        updatedSeats.push(seat)
        continue
      }
      // Never fabricate synthetic `assistant/message` events (Phase 0 Contract #2)!
      const created = await this.ctx.sessionController.create({
        workspaceId: ws.id,
        agentPreset: seat.preset,
      })
      await this.ctx.sessionController.rename({
        sessionId: created.sessionId,
        title: seat.displayName,
      })
      await this.ctx.workspaceRegistry.pinSession(created.sessionId)
      const sid = String(created.sessionId)
      host.bindSeatSession(seat.id, sid, host.deskDir)
      updatedSeats.push({ ...seat, currentSessionId: sid })
      changed = true
    }

    if (changed) {
      manifest = host.commitManifest(
        { ...manifest, deskDir: host.deskDir, seats: updatedSeats },
        manifest.revision,
      )
    }
    await this.pruneStaleCabinetWorkspaces(String(ws.id))
    this.syncDispatchTools()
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
    const activeSeatSids = new Set(
      this.ctx.cabinetHost.getManifest().seats
        .filter(s => s.disabled !== true && s.currentSessionId !== undefined)
        .map(s => s.currentSessionId!),
    )
    const cabinetWorkspaces = wsReg.list().filter(w => w.title === '高管幕僚台')
    for (const ws of cabinetWorkspaces) {
      const wsId = String(ws.id)
      const sids = (ws.sessionIds ?? []).map(String)
      // Unpin stale non-active sessions inside cabinet workspaces so old rotated/test sessions never clutter pins.
      if (typeof wsReg.unpinSession === 'function') {
        for (const sid of sids) {
          if (!activeSeatSids.has(sid) && pinned.has(sid)) {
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

  /** Check whether a seat's currently bound session is executing a turn or awaiting principal interaction. */
  isSeatBusy(seatId: string): { readonly busy: boolean; readonly reason?: string } {
    const seat = this.ctx.cabinetHost.getSeatById(seatId)
    if (seat?.currentSessionId === undefined) return { busy: false }
    return this.isAgentBusy(seat.currentSessionId)
  }

  /**
   * Align a bound seat's native session with its updated `preset`:
   * - Provably blank (0-turn) live sessions switch in-place via `agentPresets.select`;
   * - Active (non-blank) or cold sessions automatically undergo lossless 6-step rotation onto a
   *   fresh session created with the new `preset` (DSH locks `agentPreset` after turn 1).
   */
  async syncSeatPresetOrRotate(seatId: string): Promise<{ readonly rotated: boolean; readonly outcome?: SeatRotationOutcome }> {
    const host = this.ctx.cabinetHost
    const seat = host.getSeatById(seatId)
    if (seat === undefined || seat.disabled === true || seat.currentSessionId === undefined) {
      return { rotated: false }
    }
    const sid = seat.currentSessionId
    const live = this.ctx.agents.list().find(a => String(a.id) === sid)
    if (live !== undefined) {
      const own = typeof live.session?.ownEvents === 'function' ? live.session.ownEvents() : []
      const hasStarted = own.some(e => (e as { type?: string }).type === 'turn/start')
      if (!hasStarted) {
        const ap = this.ctx.get('agentPresets' as never) as { select?: (a: Agent, p: string) => Promise<string> } | undefined
        if (typeof ap?.select === 'function') {
          try {
            await ap.select(live, seat.preset)
            this.syncDispatchTools(sid)
            return { rotated: false }
          } catch {
            // Session already locked (`agent-preset/locked`) or preset switch failed — fall through to 6-step rotation
          }
        }
      }
    }
    const outcome = await this.rotateSeat(seatId)
    return { rotated: true, outcome }
  }

  /** Rotate one seat onto a fresh native root session (or relocate it to a new clean deskDir). */
  async rotateSeat(seatId: string, targetDeskDir?: string): Promise<SeatRotationOutcome> {
    if (this.rotatingSeats.has(seatId)) {
      throw new Error('该席位正在开启新篇章，请等待当前轮转完成。')
    }
    this.rotatingSeats.add(seatId)
    try {
      const host = this.ctx.cabinetHost
      const destDir = targetDeskDir ?? host.deskDir
      const check = validateDeskDir(destDir, {
        dshHome: host.dshHome,
        userHome: host.userHome,
        packageDir: host.packageDir,
      })
      if (!check.ok || check.canonicalPath === undefined) {
        throw new Error(check.error ?? `Invalid desk directory: ${destDir}`)
      }
      mkdirSync(check.canonicalPath, { recursive: true })
      ensureDeskBoundaryMarker(check.canonicalPath)

      const outcome = await executeSeatRotation(
        {
          readManifest: () => host.getManifest(),
          ensureWorkspace: async (dir) => {
            const ws = await this.ctx.workspaceRegistry.create(dir, '高管幕僚台')
            return { id: String(ws.id) }
          },
          createSession: async ({ workspaceId, agentPreset }) => {
            const res = await this.ctx.sessionController.create({
              workspaceId: workspaceId as never,
              agentPreset,
            })
            return { sessionId: String(res.sessionId) }
          },
          renameSession: async ({ sessionId, title }) => {
            await this.ctx.sessionController.rename({ sessionId: SessionId(sessionId), title })
          },
          pinSession: async (sessionId) => {
            await this.ctx.workspaceRegistry.pinSession(SessionId(sessionId))
          },
          listSchedules: async (sessionId) => {
            const rows = await this.ctx.schedule.list({ sessionId: SessionId(sessionId) })
            return rows as unknown as readonly ScheduleRecordInput[]
          },
          createSchedule: async (sessionId, payload) => {
            const created = await this.ctx.schedule.create(
              SessionId(sessionId),
              payload as unknown as ScheduleCreateRequest,
            )
            return { id: String(created.id) }
          },
          deleteSchedule: async ({ sessionId, id }) => {
            const res = await this.ctx.schedule.delete({
              sessionId: SessionId(sessionId),
              id: ScheduleId(id),
            })
            return { deleted: res.deleted }
          },
          archiveSession: async (sessionId) => {
            await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId))
          },
          saveManifest: (nextManifest, expectedRevision) => {
            const committed = host.commitManifest(nextManifest, expectedRevision)
            const seat = committed.seats.find(s => s.id === seatId)
            if (seat?.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, check.canonicalPath!)
            }
            return committed
          },
          ...(this.brainHooks !== undefined ? {
            onBeforeRotate: async (seat, oldSessionId) => {
              const live = this.ctx.agents.list().find(a => String(a.id) === oldSessionId)
              if (live !== undefined) {
                await this.brainHooks!.consolidateSessionNow(live, seat, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
              }
            },
          } : {}),
        },
        {
          manifest: host.getManifest(),
          seatId,
          targetDeskDir: check.canonicalPath,
        },
      )
      this.syncDispatchTools()
      return outcome
    } finally {
      this.rotatingSeats.delete(seatId)
    }
  }

  /** Relocate ALL active seats to a brand-new clean desk directory atomically (single-flight). */
  async relocateDeskDir(newDeskDir: string): Promise<readonly SeatRotationOutcome[]> {
    if (this.relocateInFlight !== undefined) {
      throw new Error('工作台搬家正在进行中，请等待本次搬家完成。')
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
    })
    if (!check.ok || check.canonicalPath === undefined) {
      throw new Error(check.error ?? `Invalid desk directory: ${newDeskDir}`)
    }
    const canonicalPath = check.canonicalPath

    // Reject relocation while an advisor seat is actively executing a turn or waiting on principal interaction
    for (const seat of host.getManifest().seats) {
      if (seat.disabled === true || seat.currentSessionId === undefined) continue
      const busy = this.isAgentBusy(seat.currentSessionId)
      if (busy.busy) {
        throw new Error(`席位「${seat.displayName}」正在执行任务或等待审批，请完成后再搬家工作台。`)
      }
    }

    mkdirSync(canonicalPath, { recursive: true })
    let targetWorkspaceId: string | undefined

    const outcomes = await executeDeskRelocation(
      {
        readManifest: () => host.getManifest(),
        ensureWorkspace: async (dir) => {
          const ws = await this.ctx.workspaceRegistry.create(dir, '高管幕僚台')
          targetWorkspaceId = String(ws.id)
          return { id: targetWorkspaceId }
        },
        createSession: async ({ workspaceId, agentPreset }) => {
          const res = await this.ctx.sessionController.create({
            workspaceId: workspaceId as never,
            agentPreset,
          })
          return { sessionId: String(res.sessionId) }
        },
        renameSession: async ({ sessionId, title }) => {
          await this.ctx.sessionController.rename({ sessionId: SessionId(sessionId), title })
        },
        pinSession: async (sessionId) => {
          await this.ctx.workspaceRegistry.pinSession(SessionId(sessionId))
        },
        listSchedules: async (sessionId) => {
          const rows = await this.ctx.schedule.list({ sessionId: SessionId(sessionId) })
          return rows as unknown as readonly ScheduleRecordInput[]
        },
        createSchedule: async (sessionId, payload) => {
          const created = await this.ctx.schedule.create(
            SessionId(sessionId),
            payload as unknown as ScheduleCreateRequest,
          )
          return { id: String(created.id) }
        },
        deleteSchedule: async ({ sessionId, id }) => {
          const res = await this.ctx.schedule.delete({
            sessionId: SessionId(sessionId),
            id: ScheduleId(id),
          })
          return { deleted: res.deleted }
        },
        archiveSession: async (sessionId) => {
          await this.ctx.workspaceRegistry.archiveSession(SessionId(sessionId)).catch((err: unknown) => {
            this.ctx.logger.warn(`cabinet-roster: archiveSession failed during relocate (${sessionId}): ${err instanceof Error ? err.message : String(err)}`)
          })
        },
        saveManifest: (nextManifest, expectedRevision) => {
          const committed = host.commitManifest(nextManifest, expectedRevision)
          for (const seat of committed.seats) {
            if (seat.disabled !== true && seat.currentSessionId !== undefined) {
              host.bindSeatSession(seat.id, seat.currentSessionId, canonicalPath)
            }
          }
          return committed
        },
        ...(this.brainHooks !== undefined ? {
          onBeforeRotate: async (seat, oldSessionId) => {
            const live = this.ctx.agents.list().find(a => String(a.id) === oldSessionId)
            if (live !== undefined) {
              await this.brainHooks!.consolidateSessionNow(live, seat, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
            }
          },
        } : {}),
      },
      {
        manifest: host.getManifest(),
        targetDeskDir: canonicalPath,
      },
    )

    const keepWsId = targetWorkspaceId ?? String((await this.ctx.workspaceRegistry.create(host.deskDir, '高管幕僚台')).id)
    await this.pruneStaleCabinetWorkspaces(keepWsId)
    this.syncDispatchTools()
    return outcomes
  }

  private isAgentBusy(sessionId: string): { readonly busy: boolean; readonly reason?: string } {
    const pending = this.pendingInteractions.get(sessionId)
    if (pending !== undefined && pending.size > 0) {
      return { busy: true, reason: 'pending_user_interaction' }
    }
    // Use ctx.agents.list() ONLY (Gate 2: never call ctx.agents.roots()!)
    const live = this.ctx.agents.list().find(a => String(a.id) === sessionId)
    if (live === undefined) return { busy: false }
    if (live.status === 'running') return { busy: true, reason: 'running' }
    if (live.inbox.nextTurn.length > 0 || live.inbox.nextStep.length > 0) {
      return { busy: true, reason: 'non_empty_inbox' }
    }
    return { busy: false }
  }

  /** Reconcile `cabinet_ask` registration & blank-session presets across all live agents. */
  syncDispatchTools(skipPresetSessionId?: string): void {
    const host = this.ctx.cabinetHost
    for (const agent of this.ctx.agents.list()) {
      const sid = String(agent.id)
      if (agent.session?.header?.origin === 'subagent') continue
      const seat = host.resolveEffectiveSeat(agent)
      const shouldHave = seat.canDispatch && seat.disabled !== true
      if (!shouldHave) {
        this.dispatchDisposers.get(sid)?.()
        this.dispatchDisposers.delete(sid)
      } else if (!this.dispatchDisposers.has(sid)) {
        this.bindDispatchTool(agent)
      }
      if (sid !== skipPresetSessionId) this.enforceSeatPreset(agent)
    }
  }

  private enforceSeatPreset(agent: Agent, observedPreset?: string): void {
    if (agent.session?.header?.origin === 'subagent') return
    const sid = String(agent.id)
    const seat = this.ctx.cabinetHost.getManifest().seats.find(s => s.currentSessionId === sid)
    if (seat === undefined || seat.disabled === true) return
    const own = typeof agent.session?.ownEvents === 'function' ? agent.session.ownEvents() : []
    if (own.some(e => (e as { type?: string }).type === 'turn/start')) return
    let loggedPreset: string | undefined
    for (const ev of own) {
      const rec = ev as { type?: string; data?: { agentPreset?: unknown } }
      if (rec.type === 'agent-preset/selected' && typeof rec.data?.agentPreset === 'string') loggedPreset = rec.data.agentPreset
    }
    const proj = this.ctx.get('sessionProjections' as never) as { stateOf?: (s: unknown, k: string) => unknown } | undefined
    const projPreset = proj?.stateOf?.(agent.session, 'agentPreset')
    const current = observedPreset ?? loggedPreset ?? (typeof projPreset === 'string' ? projPreset : undefined) ?? agent.session?.header?.agentPreset
    if (typeof current !== 'string' || current === seat.preset) return
    const ap = this.ctx.get('agentPresets' as never) as { select?: (a: Agent, p: string) => Promise<string> } | undefined
    if (typeof ap?.select === 'function') {
      void ap.select(agent, seat.preset).catch((err: unknown) => {
        this.ctx.logger.warn(`cabinet-roster: failed to restore seat preset (${seat.id} -> ${seat.preset}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }
  }

  private bindDispatchTool(agent: Agent): void {
    const host: CabinetHostService = this.ctx.cabinetHost
    const sid = String(agent.id)
    if (this.dispatchDisposers.has(sid)) return
    if (agent.session?.header?.origin === 'subagent') return

    const seat = host.resolveEffectiveSeat(agent)
    if (!seat.canDispatch || seat.disabled === true) return

    const dispose = agent.ctx.tools.register(defineTool({
      name: 'cabinet_ask',
      description: 'Consult a peer advisor seat via a single-hop native session message. Target seats do not have cabinet_ask (no loops). Never breaks into a busy advisor or deadlocks on approval prompts.',
      parameters: {
        to: { type: 'string', required: true, description: 'Target seat id from your canConsult list.' },
        brief: { type: 'string', required: true, description: 'Clear, self-contained task brief (desensitized if targeting an external-tier seat).' },
        contextFiles: {
          type: 'array',
          description: 'Optional workspace-relative file paths for the target advisor to inspect.',
          items: { type: 'string' },
        },
        wait: { type: 'boolean', description: 'Wait up to 90s for completion unless target pauses for principal interaction (default true).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', required: true },
            to: { type: 'string', required: true },
            dispatchId: { type: 'string', required: true },
            sessionId: { type: 'string' },
            reply: { type: 'string' },
            reason: { type: 'string' },
            guidance: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.status === 'completed'
            ? `[cabinet_ask completed | to=${value.to} | dispatchId=${value.dispatchId}]\n${value.reply ?? ''}`
            : `[cabinet_ask ${value.status} | to=${value.to} | dispatchId=${value.dispatchId}] ${value.reason ?? ''}${value.guidance ? `\n${value.guidance}` : ''}`,
        }],
      },
      execute: async ({ to, brief, contextFiles, wait }, exec) => {
        const dispatchId = `dsp-${randomUUID().slice(0, 12)}`
        const targetSeat = host.getSeatById(to)
        if (targetSeat === undefined || targetSeat.disabled === true) {
          return { status: 'error', to, dispatchId, reason: `Unknown or disabled target seat "${to}".` }
        }
        if (targetSeat.currentSessionId === undefined) {
          await this.reconcileSeats()
        }
        const refreshed = host.getSeatById(to)
        const targetSid = refreshed?.currentSessionId
        if (targetSid === undefined) {
          return { status: 'error', to, dispatchId, reason: `Target seat "${to}" has no bound root session.` }
        }

        // Reject archived targets cleanly
        if (this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(targetSid))) {
          return { status: 'error', to, dispatchId, sessionId: targetSid, reason: `Target seat session "${targetSid}" is archived; rotate or unarchive it first.` }
        }

        // Busy check before waking or injecting
        const busyState = this.isAgentBusy(targetSid)
        if (busyState.busy) {
          return {
            status: 'busy_with_user',
            to,
            dispatchId,
            sessionId: targetSid,
            reason: `Target advisor "${targetSeat.displayName}" is currently busy (${busyState.reason ?? 'active'}). Do not interrupt.`,
          }
        }

        // Safe cold wake through host `sessionController.resolveAgent` (NEVER `ctx.agents.resume()`!)
        const resolved = await this.ctx.sessionController.resolveAgent(SessionId(targetSid))
        if ('error' in resolved) {
          return {
            status: 'error',
            to,
            dispatchId,
            sessionId: targetSid,
            reason: `Could not wake target advisor session: ${resolved.error.message}`,
          }
        }
        const targetAgent = resolved.agent
        const filesBlock = contextFiles && contextFiles.length > 0
          ? `\nContext files:\n${contextFiles.map(f => `- ${f}`).join('\n')}`
          : ''
        const envelope = [
          `[[CABINET_CONSULT:${dispatchId}]]`,
          `From seat: ${seat.displayName} (${seat.id})`,
          `Brief:\n${brief}${filesBlock}`,
        ].join('\n\n')

        const msg = createUserMessage({
          content: [{ type: 'text', text: envelope }],
          source: {
            kind: 'cabinet-consult',
            form: 'relay',
            dispatchId,
            fromSeatId: seat.id,
          },
        })

        if (wait === false) {
          targetAgent.followup(msg)
          return {
            status: 'dispatched',
            to,
            dispatchId,
            sessionId: targetSid,
            reason: `Dispatched to ${targetSeat.displayName} in background.`,
          }
        }

        // Wait with anti-deadlock listener on `session/event` for approval/asked & ask_user_question
        return new Promise((resolveOutcome) => {
          let settled = false
          let latestReply = ''
          let sawTurnStart = false

          const finish = (outcome: {
            status: string
            to: string
            dispatchId: string
            sessionId?: string
            reply?: string
            reason?: string
            guidance?: string
          }): void => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            offEvent()
            exec.signal.removeEventListener('abort', onAbort)
            resolveOutcome(outcome)
          }

          const onAbort = (): void => {
            finish({
              status: 'awaiting_principal_in_advisor_session',
              to,
              dispatchId,
              sessionId: targetSid,
              reason: 'caller_aborted',
              guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
            })
          }

          const timer = setTimeout(() => {
            finish({
              status: 'awaiting_principal_in_advisor_session',
              to,
              dispatchId,
              sessionId: targetSid,
              reason: 'wait_timeout_90s',
              guidance: EXTERNAL_SEND_UNKNOWN_GUIDANCE,
            })
          }, DEFAULT_WAIT_TIMEOUT_MS)

          const offEvent = this.ctx.on('session/event', (session, event) => {
            if (String(session.id) !== targetSid) return
            if (event.type === 'turn/start') {
              sawTurnStart = true
              return
            }
            if (event.type === 'approval/asked') {
              finish({
                status: 'awaiting_principal_in_advisor_session',
                to,
                dispatchId,
                sessionId: targetSid,
                reason: `approval_asked:${event.data.toolName}`,
                guidance: `Advisor "${targetSeat.displayName}" requires principal approval in its sidebar session (orange dot). ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
              })
              return
            }
            if (isPendingQuestionCall(event)) {
              finish({
                status: 'awaiting_principal_in_advisor_session',
                to,
                dispatchId,
                sessionId: targetSid,
                reason: 'ask_user_question',
                guidance: `Advisor "${targetSeat.displayName}" asked the principal a direct question in its sidebar session. ${EXTERNAL_SEND_UNKNOWN_GUIDANCE}`,
              })
              return
            }
            if (event.type === 'assistant/message') {
              const text = event.data.message.content
                .map(b => (b.type === 'text' ? b.text : ''))
                .join('\n')
                .trim()
              if (text !== '') latestReply = text
              return
            }
            if (event.type === 'turn/end' && sawTurnStart) {
              finish({
                status: 'completed',
                to,
                dispatchId,
                sessionId: targetSid,
                reply: latestReply || '(completed with no text output)',
              })
            }
          })

          exec.signal.addEventListener('abort', onAbort, { once: true })
          targetAgent.followup(msg)
        })
      },
    }))
    this.dispatchDisposers.set(sid, dispose)
  }
}
