/**
 * Read-only cabinet state snapshot projection route (`/api/cabinet.state`).
 *
 * Separated from `state-and-seat.ts` to isolate snapshot projection churn from seat/desk mutation
 * logic while preserving the existing response contract verbatim.
 *
 * @module dsh-smart-assistant/host/routes/state-route
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-schedule'
import { isActiveMatter, loadMatters, resolvePrimarySeat } from '../../core/roster/index.ts'
import { toGrowthProposalViews } from '../../core/growth/index.ts'
import { loadConflicts } from '../../core/brain/index.ts'
import { computeMemoryPromptBudget } from '../../core/dream/index.ts'
import { readIfcAuditEntries, resolveCanonicalSync } from '../../core/ifc/index.ts'
import type { MemoryConflict } from '../../core/types.ts'
import type { CabinetStateResponse } from '../../shared/cabinet-routes-contract.ts'
import { cabinetLogger } from '../observability.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import { listAllSchedules, scheduleTargetSessionId } from '../schedule-helpers.ts'
import type { CabinetHostService } from '../service.ts'
import { loadRoutineSessions } from '../routine-sessions.ts'
import { listDeliverableBundles } from './deliverable-routes.ts'
import {
  errorMessage,
  openBrainBoundary,
  readBrainFile,
  selectMemoryProposalView,
  typedJsonRes,
} from './shared.ts'

export async function handleGetState(
  ctx: Context,
  host: CabinetHostService,
  roster: Pick<
    CabinetRosterService,
    'getActiveDispatches' | 'getDispatches' | 'getDispatchesError'
    | 'getInboxArrivals' | 'getIgnoredInboxFiles' | 'getReconcileError' | 'getRoutines'
  > & {
    readonly isInboxWatching?: () => boolean
    readonly scanInboxNow?: () => void
  },
): Promise<Response> {
  const facade = ctx.get('cabinetMemoryWrites')
  if (facade !== undefined) await facade.whenReady()
  const manifest = host.getManifest()
  const loadedMatters = loadMatters(host.dataDir)
  const mattersError = loadedMatters.kind !== 'ok' && loadedMatters.kind !== 'absent'
  const loadedConflicts = loadConflicts(host.dataDir)
  const conflictsError = loadedConflicts.kind !== 'ok'
  // Read-only state projection: the error bit above is part of the response; write routes
  // re-read and reject corrupt ledgers with 409.
  // fail-open-ok: read-only state; writes return 409 | owner: cabinet-host | approver: arch | expires: 2027-06-30
  const conflicts: readonly MemoryConflict[] = loadedConflicts.kind === 'ok' ? loadedConflicts.value : []
  const auditTail = readIfcAuditEntries(host.dataDir, 40)
  const primarySeatId = resolvePrimarySeat(manifest)?.id
  const activeDispatches = roster.getActiveDispatches()
  const allDispatches = roster.getDispatches()
  const dispatchesError = roster.getDispatchesError() !== undefined
  const recentDispatches = allDispatches.slice().reverse()
  // BUG-112: provenance survives the transient receipt — the panel reads the full recent history,
  // so「为什么记这个」still answers hours later instead of expiring after 10 minutes.
  const { memoryProposals, memoryProposalHistory, memoryProposalsError } = selectMemoryProposalView(host.dataDir)
  // BUG-1057: if the fs watcher died (or could not start), the read projection still rescans the
  // inbox so newly dropped files are never invisible while watching is down.
  if (typeof roster.isInboxWatching === 'function' && typeof roster.scanInboxNow === 'function'
    && !roster.isInboxWatching()) {
    roster.scanInboxNow()
  }
  const inboxArrivals = roster.getInboxArrivals()
  const ignoredInboxFiles = roster.getIgnoredInboxFiles()

  const seatBlankById: Record<string, boolean> = {}
  const primaryTopicSessionIds: string[] = []
  // BUG-1088 / BUG-1099: read-only GET projects disk truth directly without mutating host cache.
  // fail-open-ok: read-only state; writes return 409 | owner: cabinet-host | approver: arch | expires: 2027-06-30
  const matters = loadedMatters.kind === 'ok' ? loadedMatters.value : []
  const deliverables = listDeliverableBundles(host.dataDir, host.deskDir, manifest.seats, ctx, {
    dispatches: allDispatches,
    matters,
  })
  // BUG-1088: a corrupt matters.json must not read as an empty account. `host.getMatters()` is the
  // in-memory projection ([] on a failed reload); the read result is the honest source for the flag.
  const matterSessionIds = new Set(matters.map(m => m.sessionId))
  const boundSessionIds = new Set(
    manifest.seats
      .flatMap(s => [s.currentSessionId, ...(s.retiredSessionIds ?? [])])
      .filter((id): id is string => id !== undefined && id !== ''),
  )
  // Dedicated「例行」sessions are background execution records, not primary topics.
  for (const sid of Object.values(loadRoutineSessions(host.dataDir))) boundSessionIds.add(sid)
  const canonicalDesk = resolveCanonicalSync(host.deskDir, host.deskDir)
  const blankBySid = new Map<string, boolean>()
  const seenBySc = new Set<string>()
  const sc = ctx.get('sessionController')
  if (sc !== undefined && typeof sc.list === 'function') {
    try {
      const res = await sc.list({}, new AbortController().signal)
      const items = res.items
      for (const s of items) {
        const sid = String(s.sessionId)
        seenBySc.add(sid)
        blankBySid.set(sid, s.blank)
      }
      for (const item of items) {
        const sid = String(item.sessionId)
        if (boundSessionIds.has(sid) || matterSessionIds.has(sid)) continue
        if (item.origin === 'subagent' || item.blank) continue
        if (typeof item.cwd === 'string' && resolveCanonicalSync(item.cwd, host.deskDir) === canonicalDesk) {
          // Real SessionSummary carries `agentPreset` under `projections.values.agentPreset` (never top-level).
          // Fail closed (never fall back to stale `header.agentPreset` or default to `cabinet-general`).
          const projected = item.projections?.values.agentPreset
          if (projected === 'cabinet-general') primaryTopicSessionIds.push(sid)
        }
      }
      for (const seat of manifest.seats) {
        if (seat.currentSessionId === undefined) {
          seatBlankById[seat.id] = true
        } else if (blankBySid.has(seat.currentSessionId)) {
          seatBlankById[seat.id] = blankBySid.get(seat.currentSessionId) === true
        }
      }
    } catch (err) {
      cabinetLogger(ctx, 'routes').warn(`sessionController.list failed: ${errorMessage(err)}`)
    }
  }
  const agentsSvc = ctx.get('agents')
  if (agentsSvc !== undefined && typeof agentsSvc.list === 'function') {
    for (const agent of agentsSvc.list()) {
      const sid = String(agent.id)
      if (boundSessionIds.has(sid) || matterSessionIds.has(sid) || seenBySc.has(sid) || primaryTopicSessionIds.includes(sid)) continue
      if (agent.session.header.origin === 'subagent') continue
      if (blankBySid.get(sid) === true) continue
      const own = await agent.session.readEvents(agent.session.inheritedEventCount)
      if (own.length > 0 && !own.some(e => (e as { type?: string }).type === 'turn/start' || (e as { type?: string }).type === 'user/message')) continue
      if (host.classifySessionRole(agent) === 'primary-topic') primaryTopicSessionIds.push(sid)
    }
  }

  type ScheduleSummaryRow = {
    readonly id: string
    readonly title: string
    readonly scheduledAt?: string
    readonly kind?: string
    readonly sessionId?: string
    readonly scopeTitle?: string
    readonly targetKind?: 'session' | 'new'
    readonly archivedMatter?: boolean
  }
  const schedulesBySeat: Record<string, ScheduleSummaryRow[]> = {}
  let schedulesError = false
  const schedSvc = ctx.get('schedule')
  if (schedSvc !== undefined) {
    const seatBySid = new Map<string, string>()
    for (const seat of manifest.seats) {
      if (seat.currentSessionId !== undefined) {
        seatBySid.set(seat.currentSessionId, seat.id)
        schedulesBySeat[seat.id] = []
      }
    }
    const activeMatterBySid = new Map(matters.filter(isActiveMatter).map(m => [m.sessionId, m]))
    const topicSet = new Set(primaryTopicSessionIds)
    try {
      const allActive = await listAllSchedules(schedSvc, true)
      for (const r of allActive) {
        // Routine-generated schedules are implementation detail of the rule card; exposing them
        // as principal reminders duplicates the rule and lets the native editor silently disarm it.
        if (typeof r.title === 'string' && /^\[Routine\]\s/u.test(r.title)) continue
        const targetSid = scheduleTargetSessionId(r)
        const directSeatId = targetSid !== undefined ? seatBySid.get(targetSid) : undefined
        const matter = targetSid !== undefined ? activeMatterBySid.get(targetSid) : undefined
        const isPrimaryExtra = directSeatId === undefined && primarySeatId !== undefined
          && (targetSid === undefined || matter !== undefined || topicSet.has(targetSid))
        const bucketSeatId = directSeatId ?? (isPrimaryExtra ? primarySeatId : undefined)
        if (bucketSeatId === undefined) continue
        const bucket = (schedulesBySeat[bucketSeatId] ??= [])
        const id = String(r.id)
        if (bucket.some(entry => entry.id === id)) continue
        bucket.push({
          id,
          title: r.title,
          ...(typeof r.scheduledAt === 'string' ? { scheduledAt: r.scheduledAt } : {}),
          ...(typeof r.kind === 'string' ? { kind: r.kind } : {}),
          ...(targetSid !== undefined ? { sessionId: targetSid, targetKind: 'session' as const } : { targetKind: 'new' as const }),
          ...(matter !== undefined ? { scopeTitle: matter.title } : {}),
        })
      }
    } catch (err) {
      schedulesError = true
      cabinetLogger(ctx, 'routes').warn(`schedule.list failed: ${errorMessage(err)}`)
      for (const seat of manifest.seats) {
        if (seat.currentSessionId !== undefined) schedulesBySeat[seat.id] = []
      }
    }
  }

  const wsReg = ctx.get('workspaceRegistry') as { readonly archivedSessionIds?: readonly unknown[] } | undefined
  const archivedSessionSet = new Set((wsReg?.archivedSessionIds ?? []).map(String))
  const clientManifest = archivedSessionSet.size === 0 ? manifest : {
    ...manifest,
    seats: manifest.seats.map((seat) => {
      if (seat.currentSessionId !== undefined && archivedSessionSet.has(seat.currentSessionId)) {
        seatBlankById[seat.id] = true
        const { currentSessionId: _archived, ...rest } = seat
        return rest
      }
      return seat
    }),
  }

  const knowledgeBySeat = Object.fromEntries(
    manifest.seats.map(s => [s.id, host.resolveSeatKnowledge(s, false)]),
  )

  const reconcileError = roster.getReconcileError()
  const growth = ctx.get('cabinetGrowth')
  // BUG-1061: corrupt growth-proposals.json must surface growthProposalsError, not an empty list.
  const growthProposalView = growth?.getActiveProposalsView()
  const growthProposals = toGrowthProposalViews(growthProposalView?.proposals ?? [])
  const growthTelemetry = growth?.getTelemetry()
  const brainBoundary = openBrainBoundary(host, false)
  const userRead = readBrainFile(brainBoundary, 'USER.md')
  const sharedRead = readBrainFile(brainBoundary, 'shared/MEMORY.md')
  const memoryBudget = computeMemoryPromptBudget(
    // fail-open-ok: read-only prompt budget projection | owner: cabinet-host | approver: arch | expires: 2027-06-30
    userRead.kind === 'ok' ? userRead.content : '',
    // fail-open-ok: read-only prompt budget projection | owner: cabinet-host | approver: arch | expires: 2027-06-30
    sharedRead.kind === 'ok' ? sharedRead.content : '',
  )
  const dream = ctx.get('cabinetDream')
  const dreamStatus = dream?.getStatusSummary()
  const recentMemoryApplies = facade?.listRecentApplies(30) ?? []
  const payload: CabinetStateResponse = {
    ok: true,
    dataDir: host.dataDir,
    deskDir: host.deskDir,
    ...(host.packageVersion !== '' ? { packageVersion: host.packageVersion } : {}),
    ...(primarySeatId !== undefined ? { primarySeatId } : {}),
    manifest: clientManifest,
    conflicts,
    ...(conflictsError ? { conflictsError: true } : {}),
    auditTail,
    deliverables,
    schedulesBySeat,
    ...(schedulesError ? { schedulesError: true } : {}),
    knowledgeBySeat,
    seatBlankById,
    primaryTopicSessionIds,
    matters,
    ...(mattersError ? { mattersError: true } : {}),
    turnIntentBySession: host.getAllTurnIntents(),
    activeDispatches,
    recentDispatches,
    ...(dispatchesError ? { dispatchesError: true } : {}),
    memoryProposals,
    ...(memoryProposalsError ? { memoryProposalsError: true } : {}),
    memoryProposalHistory,
    memoryBudget,
    ...(dreamStatus !== undefined ? { dreamStatus } : {}),
    recentMemoryApplies,
    growthProposals,
    ...(growthProposalView?.error === true ? { growthProposalsError: true } : {}),
    ...(growthTelemetry !== undefined ? { growthTelemetry } : {}),
    inboxArrivals,
    ...(ignoredInboxFiles.length > 0 ? { ignoredInboxFiles } : {}),
    routines: roster.getRoutines(),
    ...(reconcileError !== undefined ? { reconcileError } : {}),
  }
  return typedJsonRes<CabinetStateResponse>(payload)
}
