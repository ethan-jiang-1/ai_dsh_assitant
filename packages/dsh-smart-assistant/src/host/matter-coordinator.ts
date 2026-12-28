/**
 * Single-responsibility coordinator for Dedicated Matters (`一事一专会话`):
 * - Clean-handoff creation (`openMatter`) with per-title serialization & origin/context taint inheritance
 * - Archive & reopen lifecycle synchronized bidirectionally with DSH `workspaceRegistry`
 * - Deliverable bundle inspection, pending-item reconciliation, and disk rehydration (`reconcileActiveMatters`)
 *
 * @module dsh-smart-assistant/host/matter-coordinator
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { SafeBoundaryFs, asRelativePath, describeFailure, ensureWorkspaceDirectory, openExistingBoundaryOrAbsent, readJsonArrayWithHash, writeJsonCas } from '../core/safety/index.ts'
import { classifyDeliverableTexts, collectDeliverableDirsForToolCall, extractPendingItems, isActionablePendingLine, isDeliverableClosedOrVoid, isMatterWithinContinuationWindow, isSubstantiveSummary, MAX_MATTERS, MATTERS_RELATIVE_PATH, mergePendingItems, findMatterById, isActiveMatter, loadMatters, parseMattersArray, resolveDeliveredStatus, resolvePrimarySeat, summarizeDeliverableConclusion, summarizeMatterReply, trimMatterRecords, upsertMatter } from '../core/roster/index.ts'
import { ensureDeskBoundaryMarker } from '../core/brain/index.ts'
import { resolveCanonicalSync } from '../core/ifc/index.ts'
import { readDeliverableBundle } from '../core/verify/index.ts'
import type { DeliverableContractState, DispatchRecord, MatterPendingItem, MatterRecord, MatterStatus, SeatSpec } from '../core/types.ts'
import type { BrainHooksHandle } from './brain-hooks.ts'
import { recordHostDeliverableProvenance } from './host-fs-gateway.ts'
import { getOptionalCtxService, type SubsystemLogger } from './observability.ts'
import { CabinetDomainError, RELOCATE_CONSOLIDATE_TIMEOUT_MS, nowIso } from './roster-shared.ts'

/**
 * Whether the DSH 0.3.0 `sessionProjections` wire view reports a still-answerable native
 * `ask_user_question` for this session. 0.3.0 replaced the 0.2.2-era `checkpoint()` read with
 * `getProjections(session, keys)` whose `values[key]` is the projection's wire view
 * (`{ active, settled }` for the `userQuestions` key; see
 * `vendor/dsh/packages/interaction/user-questions/src/projection.ts`). Missing service or method
 * reads as "no active question" — the caller's own pending-interaction ledger stays authoritative.
 * @param projections - optional `sessionProjections` service (shape-checked, never throws).
 * @param session - live session whose projection view is read.
 * @returns true when at least one native question remains answerable.
 */
export function hasActiveProjectionQuestion(projections: unknown, session: unknown): boolean {
  if (projections === null || typeof projections !== 'object') return false
  const read = (projections as { getProjections?: unknown }).getProjections
  if (typeof read !== 'function') return false
  let snapshot: { values?: Record<string, unknown> } | undefined
  try {
    snapshot = (read as (subject: unknown, keys: readonly string[]) => unknown).call(projections, session, ['userQuestions']) as
      | { values?: Record<string, unknown> }
      | undefined
  } catch {
    return false
  }
  const view = snapshot?.values?.userQuestions as { readonly active?: readonly unknown[] } | undefined
  const active = view?.active
  return Array.isArray(active) && active.length > 0
}

function sameMatterState(a: MatterRecord, b: MatterRecord): boolean {
  return a.status === b.status
    && a.summary === b.summary
    && (a.pendingQuestion === true) === (b.pendingQuestion === true)
    && a.deliverableState === b.deliverableState
    && JSON.stringify(a.deliverableDirs) === JSON.stringify(b.deliverableDirs)
    && JSON.stringify(a.pendingItems ?? []) === JSON.stringify(b.pendingItems ?? [])
}

export interface MatterCoordinatorDeps {
  readonly ctx: Context
  readonly log: SubsystemLogger
  readonly brainHooks: BrainHooksHandle | undefined
  readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  readonly getDispatches: () => readonly DispatchRecord[]
  readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
  readonly stampDispatchDeliverableDir: (sessionId: string, dirs: readonly string[]) => void
  readonly interruptOpenDispatchesForMatter: (matterId: string) => number
  readonly hasPendingQuestionInteraction?: (sessionId: string) => boolean
}

/** Input accepted by `openMatter`; `matterId` / `asNew` implement revision continuity. */
export interface OpenMatterInput {
  readonly title: string
  readonly brief: string
  readonly originSessionId: string
  /** Continue an existing Matter (archived within the 30-day window is reopened first). */
  readonly matterId?: string
  /** The caller compared against the candidate list and confirmed this is a new Matter. */
  readonly asNew?: boolean
  /** Internal: the model-facing tool path (only these creations become same-turn siblings). */
  readonly fromTool?: boolean
  readonly initialSeat?: string
  readonly initialTaskTitle?: string
  readonly contextFiles?: readonly string[]
  readonly signal?: AbortSignal
}

/** One comparable Matter offered back to the model before it opens a new one. */
export interface OpenMatterCandidate {
  readonly matterId: string
  readonly title: string
  readonly status: MatterStatus
  readonly updatedAt: string
  readonly archived: boolean
}

/** Pure gate decision: `needsChoice` means the tool must not create anything yet. */
export interface OpenMatterGateDecision {
  readonly needsChoice: boolean
  readonly candidates: readonly OpenMatterCandidate[]
}

const OPEN_MATTER_CANDIDATE_LIMIT = 15

function normalizeMatterTitle(value: string): string {
  return value.trim().replace(/\s+/gu, ' ').toLowerCase()
}


export class MatterCoordinator {
  private readonly ctx: Context
  private readonly log: SubsystemLogger
  private readonly brainHooks: BrainHooksHandle | undefined
  private readonly isAgentBusy: (sessionId: string) => { readonly busy: boolean; readonly reason?: string }
  private readonly syncDispatchTools: (skipPresetSessionId?: string) => void
  private readonly getDispatches: () => readonly DispatchRecord[]
  private readonly computeMatterStatus: (matterId: string, fallback: MatterStatus) => MatterStatus
  private readonly stampDispatchDeliverableDir: (sessionId: string, dirs: readonly string[]) => void
  private readonly interruptOpenDispatchesForMatter: (matterId: string) => number
  private readonly hasPendingQuestionInteraction: (sessionId: string) => boolean

  private readonly sessionDeliverableDirs = new Map<string, string[]>()
  private readonly pendingDeliverableCalls = new Map<string, Map<string, { readonly toolName: string; readonly dirs: readonly string[] }>>()
  private readonly latestMatterReply = new Map<string, string>()
  private readonly pendingMatterTurnSids = new Set<string>()
  private readonly pendingAnswerInFlight = new Set<string>()
  /** Matters created by this tool during the current turn, keyed by the origin session. */
  private readonly turnSiblings = new Map<string, Set<string>>()
  private prevArchivedSids: Set<string>
  private readonly pendingArchiveConsolidations = new Set<Promise<void>>()

  constructor(deps: MatterCoordinatorDeps) {
    this.ctx = deps.ctx
    this.log = deps.log
    this.brainHooks = deps.brainHooks
    this.isAgentBusy = deps.isAgentBusy
    this.syncDispatchTools = deps.syncDispatchTools
    this.getDispatches = deps.getDispatches
    this.computeMatterStatus = deps.computeMatterStatus
    this.stampDispatchDeliverableDir = deps.stampDispatchDeliverableDir
    this.interruptOpenDispatchesForMatter = deps.interruptOpenDispatchesForMatter
    this.hasPendingQuestionInteraction = deps.hasPendingQuestionInteraction ?? (() => false)
    this.prevArchivedSids = new Set((deps.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
  }

  dispose(): void {
    this.sessionDeliverableDirs.clear()
    this.pendingDeliverableCalls.clear()
    this.latestMatterReply.clear()
    this.pendingMatterTurnSids.clear()
    this.pendingAnswerInFlight.clear()
    this.turnSiblings.clear()
  }

  /**
   * Keep `matters.json` synchronized when native workspace shortcuts/menus archive or unarchive a
   * matter session (BUG-224). Events are serialized so a fast unarchive can never be overtaken by
   * an in-flight archive; each run uses the event snapshot when provided because `domain/changed`
   * is emitted before the registry's own cached state is updated.
   */
  onWorkspaceArchiveDomainChanged(archivedSessionIds?: readonly unknown[]): Promise<void> {
    return this.ctx.cabinetHost.writeQueue.run('matters:archive-sync', async () => {
      try {
        await this.syncWorkspaceArchiveDomain(archivedSessionIds)
      } catch (err: unknown) {
        this.log.warn(`workspace archive sync failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    })
  }

  private async syncWorkspaceArchiveDomain(providedArchived?: readonly unknown[]): Promise<void> {
    const nextArchived = new Set((providedArchived ?? this.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
    for (const matter of this.ctx.cabinetHost.getMatters()) {
      if (isActiveMatter(matter) && nextArchived.has(matter.sessionId)) {
        await this.closeAndArchiveMatter(matter.matterId, {
          skipWorkspaceArchive: true,
          requireWorkspaceArchived: true,
        }).catch((err: unknown) => {
          this.log.warn(`sync archive failed for matter=${matter.matterId}: ${err instanceof Error ? err.message : String(err)}`)
        })
      } else if (!isActiveMatter(matter) && this.prevArchivedSids.has(matter.sessionId) && !nextArchived.has(matter.sessionId)) {
        await this.reopenMatter(matter.matterId, { skipWorkspaceUnarchive: true }).catch((err: unknown) => {
          this.log.warn(`sync reopen failed for matter=${matter.matterId}: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    }
    this.prevArchivedSids = nextArchived
  }

  /**
   * Sole synchronous disk write primitive for `shared/matters.json`.
   * Performs `readJsonArrayWithHash -> parseMattersArray -> transform -> writeJsonCas`
   * with bounded retry on external SHA conflict and fail-closed refusal on corrupt/escaped files.
   */
  private updateMatters(
    transform: (latest: readonly MatterRecord[]) => readonly MatterRecord[] | undefined,
  ): { readonly changed: boolean; readonly matters: readonly MatterRecord[] } {
    const host = this.ctx.cabinetHost
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const raw = readJsonArrayWithHash(host.dataDir, MATTERS_RELATIVE_PATH, 'matters.json')
      if (raw.kind !== 'ok') {
        throw new CabinetDomainError(
          'CONFLICT',
          409,
          `matters.json is ${raw.kind}: ${describeFailure(raw) ?? raw.kind}`,
          'matters_corrupt',
        )
      }
      const parsed = parseMattersArray(raw.value.items)
      if (parsed.kind !== 'ok') {
        throw new CabinetDomainError(
          'CONFLICT',
          409,
          `matters.json is ${parsed.kind}: ${describeFailure(parsed) ?? parsed.kind}`,
          'matters_corrupt',
        )
      }
      const nextRaw = transform(parsed.value)
      if (nextRaw === undefined) {
        return { changed: false, matters: parsed.value }
      }
      const trimmed = trimMatterRecords(nextRaw)
      const written = writeJsonCas(host.dataDir, MATTERS_RELATIVE_PATH, trimmed, {
        expectedSha256: raw.value.sha256,
        label: 'matters.json',
      })
      if (written.kind === 'ok') {
        host.replaceMattersProjection(trimmed)
        return { changed: true, matters: trimmed }
      }
      if (written.kind === 'conflict') {
        if (attempt + 1 < 4) continue
        throw new CabinetDomainError(
          'CONFLICT',
          409,
          'matters.json concurrent modification conflict persisted after 4 CAS attempts.',
          'matters_conflict',
        )
      }
      throw new CabinetDomainError(
        'CONFLICT',
        409,
        `matters.json write refused (${written.kind}): ${describeFailure(written) ?? written.kind}`,
        'matters_corrupt',
      )
    }
    throw new CabinetDomainError('CONFLICT', 409, 'matters.json CAS retries exhausted.', 'matters_conflict')
  }

  /** Atomically transform a single Matter record on disk and refresh the host read projection. */
  private mutateMatter(
    matterId: string,
    transform: (latest: MatterRecord) => MatterRecord | undefined,
  ): MatterRecord | undefined {
    let updated: MatterRecord | undefined
    this.updateMatters((list) => {
      updated = undefined
      const current = findMatterById(list, matterId)
      if (current === undefined) return undefined
      const next = transform(current)
      if (next === undefined) return undefined
      updated = next
      return upsertMatter(list, next)
    })
    return updated
  }

  /** Event-listener wrapper so corrupt/contended `matters.json` logs loudly without aborting sibling listeners. */
  private safeMutateMatter(
    context: string,
    matterId: string,
    transform: (latest: MatterRecord) => MatterRecord | undefined,
  ): MatterRecord | undefined {
    try {
      return this.mutateMatter(matterId, transform)
    } catch (err) {
      this.log.error(`${context} failed for matter=${matterId}: ${err instanceof Error ? err.message : String(err)}`)
      return undefined
    }
  }

  /**
   * Advance only `lastSeenAt` so viewing a matter thread clears its unread badge without bumping `updatedAt` (BUG-185).
   * @param matterId - Matter identifier.
   * @returns Updated record, or `undefined` if not found.
   */
  markMatterSeen(matterId: string): MatterRecord | undefined {
    const now = nowIso()
    return this.mutateMatter(matterId, latest => ({ ...latest, lastSeenAt: now }))
  }

  /**
   * Bind a newly spawned specialist child session onto an active Matter record (BUG-750).
   * @param matterId - Owning matter identifier.
   * @param seatId - Specialist seat identifier.
   * @param childSessionId - Spawned subagent session identifier.
   */
  bindSpecialistChild(matterId: string, seatId: string, childSessionId: string): void {
    this.safeMutateMatter('bindSpecialistChild', matterId, (latest) => {
      if (!isActiveMatter(latest)) return undefined
      return {
        ...latest,
        updatedAt: nowIso(),
        specialistChildren: { ...(latest.specialistChildren ?? {}), [seatId]: childSessionId },
      }
    })
  }

  /**
   * Roll back a failed specialist child spawn against the latest active Matter state (BUG-750).
   * @param matterId - Owning matter identifier.
   * @param seatId - Specialist seat identifier.
   * @param childSessionId - Failed child session identifier.
   * @param prevChildSessionId - Previously bound child session ID to restore, if any.
   * @param dispatchId - Dispatch record identifier to unlink.
   */
  rollbackSpecialistChild(
    matterId: string,
    seatId: string,
    childSessionId: string,
    prevChildSessionId: string | undefined,
    dispatchId: string,
  ): void {
    this.safeMutateMatter('rollbackSpecialistChild', matterId, (latest) => {
      if (!isActiveMatter(latest)) return undefined
      const { specialistChildren: oldChildren, ...matterRest } = latest
      const restChildren = oldChildren !== undefined && oldChildren[seatId] === childSessionId
        ? (() => {
          const { [seatId]: _removed, ...rest } = oldChildren
          return prevChildSessionId !== undefined ? { ...rest, [seatId]: prevChildSessionId } : rest
        })()
        : oldChildren
      const nextLinks = latest.linkedDispatchIds.filter(id => id !== dispatchId)
      const fallbackStatus = latest.status === 'active'
        ? resolveDeliveredStatus(
          this.hasLiveDeliverables(latest, latest.deliverableDirs),
          latest.deliverableState,
          'turned',
        )
        : latest.status
      return {
        ...matterRest,
        status: this.computeMatterStatus(latest.matterId, fallbackStatus),
        linkedDispatchIds: nextLinks,
        updatedAt: nowIso(),
        ...(restChildren !== undefined && Object.keys(restChildren).length > 0 ? { specialistChildren: restChildren } : {}),
      }
    })
  }

  /**
   * Explicitly reload `shared/matters.json` into the host read projection after out-of-band repair.
   * @returns Reload count on success, or failure kind when corrupt/escaped/unreadable.
   */
  rehydrateMatters(): { readonly ok: true; readonly count: number } | { readonly ok: false; readonly kind: string } {
    const host = this.ctx.cabinetHost
    const loaded = loadMatters(host.dataDir)
    if (loaded.kind !== 'ok') {
      return { ok: false, kind: loaded.kind }
    }
    host.replaceMattersProjection(loaded.value)
    return { ok: true, count: loaded.value.length }
  }

  /** Look up a matter in memory, rehydrating from disk once if absent (prevents 404 ghosts after out-of-band repair, BUG-1099). */
  private resolveMatterWithDiskFallback(matterId: string): MatterRecord | undefined {
    const host = this.ctx.cabinetHost
    const cached = host.getMatterById(matterId)
    if (cached !== undefined) return cached
    const rehydrated = this.rehydrateMatters()
    if (!rehydrated.ok) return undefined
    return host.getMatterById(matterId)
  }

  onTurnInitiated(sessionId: string): void {
    this.latestMatterReply.delete(sessionId)
    this.turnSiblings.delete(sessionId)
  }

  onTurnStart(sessionId: string): void {
    this.latestMatterReply.delete(sessionId)
    this.turnSiblings.delete(sessionId)
  }

  onSessionDisposed(sessionId: string): void {
    this.pendingDeliverableCalls.delete(sessionId)
    this.latestMatterReply.delete(sessionId)
    this.turnSiblings.delete(sessionId)
  }

  onAssistantMessage(sessionId: string, text: string): void {
    if (this.ctx.cabinetHost.getMatterBySessionId(sessionId) !== undefined) {
      this.latestMatterReply.set(sessionId, text)
      this.touchMatterLastReply(sessionId)
    }
  }

  onTurnEndCleanup(sessionId: string): void {
    this.pendingDeliverableCalls.delete(sessionId)
    this.pendingMatterTurnSids.delete(sessionId)
  }

  clearLatestMatterReply(sessionId: string): void {
    this.latestMatterReply.delete(sessionId)
  }

  private dirHasFiles(dir: string): boolean {
    try {
      const opened = SafeBoundaryFs.open({ root: dir, label: 'deliverable directory' })
      if (opened.kind !== 'ok') return false
      const listed = opened.value.listEntries()
      if (listed.kind !== 'ok') return false
      return listed.value.some(entry => !entry.name.startsWith('.'))
    } catch {
      return false
    }
  }

  /**
   * BUG-439/451: `deliverableDirs` ownership resolution.
   * 1. Tier-1 (authoritative): dispatches that explicitly produced `rec.deliverableDir` for an
   *    existing `rec.matterId` always own that directory, regardless of passive claims elsewhere.
   * 2. Tier-2 (matter claims): existing `matter.deliverableDirs` (plus optional `extraClaim` for the
   *    matter currently being updated/reconciled), rejecting non-dispatch claims where a dated
   *    directory predates the matter's UTC creation date by >1 calendar day (timezone-safe).
   *    Among eligible claims (`createdAt <= dirDate`), the latest eligible matter wins.
   */
  private dirOwners(
    extraClaim?: { readonly matterId: string; readonly createdAt: string; readonly dirs: readonly string[] },
  ): ReadonlyMap<string, string> {
    const matters = this.ctx.cabinetHost.getMatters()
    const mattersById = new Map(matters.map(m => [m.matterId, m]))
    const owners = new Map<string, string>()

    const dirPredatesWithEarlierMatter = (dir: string, matterId: string, createdAt: string): boolean => {
      const date = /^deliverables\/(\d{4}-\d{2}-\d{2})-/u.exec(dir)?.[1]
      if (date === undefined) return false
      const dirMs = Date.parse(`${date}T00:00:00Z`)
      const matterMs = Date.parse(`${createdAt.slice(0, 10)}T00:00:00Z`)
      if (!Number.isFinite(dirMs) || !Number.isFinite(matterMs) || matterMs - dirMs <= 86_400_000) return false
      return matters.some(other => other.matterId !== matterId && other.createdAt.slice(0, 10) <= date)
    }

    // Tier 1a: dispatch-authored ownership beats passive prose/read mentions, while still rejecting
    // historically mis-stamped dispatches whose bundle predates the matter when an earlier matter exists.
    const dispatchClaims = new Map<string, { readonly matterId: string; readonly queuedAt: string; readonly dispatchId: string }>()
    for (const rec of this.getDispatches()) {
      const recMatter = rec.matterId !== undefined ? mattersById.get(rec.matterId) : undefined
      if (recMatter === undefined) continue
      const dir = rec.deliverableDir
      if (dir === undefined || dir === '') continue
      if (dirPredatesWithEarlierMatter(dir, recMatter.matterId, recMatter.createdAt)) continue
      const prev = dispatchClaims.get(dir)
      if (
        prev === undefined
        || rec.queuedAt.localeCompare(prev.queuedAt) < 0
        || (rec.queuedAt === prev.queuedAt && rec.dispatchId.localeCompare(prev.dispatchId) < 0)
      ) {
        dispatchClaims.set(dir, { matterId: recMatter.matterId, queuedAt: rec.queuedAt, dispatchId: rec.dispatchId })
      }
    }
    for (const [dir, claim] of dispatchClaims) owners.set(dir, claim.matterId)

    // Tier 1b: direct tool-observed provenance on a matter's own session (unless owned by Tier 1a).
    const sessionObservedOwners = new Map<string, string>()
    for (const matter of matters) {
      for (const dir of this.observedDeliverableDirs(matter.sessionId)) {
        if (dir !== '' && !owners.has(dir) && !sessionObservedOwners.has(dir)) {
          sessionObservedOwners.set(dir, matter.matterId)
        }
      }
    }

    // Tier 2: persisted matter claims + current candidate claims (rejecting predating hijackers).
    const claims = new Map<string, Array<{ readonly matterId: string; readonly createdAt: string }>>()
    const addClaim = (dir: string, matterId: string, createdAt: string): void => {
      if (dir === '' || owners.has(dir)) return
      const directOwner = sessionObservedOwners.get(dir)
      if (directOwner !== matterId && dirPredatesWithEarlierMatter(dir, matterId, createdAt)) return
      const list = claims.get(dir) ?? []
      if (!list.some(item => item.matterId === matterId)) list.push({ matterId, createdAt })
      claims.set(dir, list)
    }
    for (const matter of matters) {
      for (const dir of matter.deliverableDirs) addClaim(dir, matter.matterId, matter.createdAt)
    }
    if (extraClaim !== undefined) {
      for (const dir of extraClaim.dirs) addClaim(dir, extraClaim.matterId, extraClaim.createdAt)
    }
    for (const [dir, list] of claims) {
      const date = /^deliverables\/(\d{4}-\d{2}-\d{2})-/u.exec(dir)?.[1]
      const byRecency = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.matterId.localeCompare(b.matterId))
      const eligible = date !== undefined ? byRecency.filter(claim => claim.createdAt.slice(0, 10) <= date) : []
      const owner = (eligible.length > 0 ? eligible : [...byRecency].reverse())[0]
      if (owner !== undefined) owners.set(dir, owner.matterId)
    }
    for (const [dir, matterId] of sessionObservedOwners) {
      if (!owners.has(dir)) owners.set(dir, matterId)
    }
    return owners
  }

  /**
   * BUG-436/439/451 write-time gate: only real, non-empty desk directories that belong to
   * this matter (and do not predate it without dispatch provenance) may enter `deliverableDirs`.
   */
  private ownedDeliverableDirs(matterId: string, dirs: readonly string[]): readonly string[] {
    const matter = this.ctx.cabinetHost.getMatterById(matterId)
    const owners = this.dirOwners(matter !== undefined ? { matterId, createdAt: matter.createdAt, dirs } : undefined)
    const out: string[] = []
    for (const dir of dirs) {
      if (dir === '' || out.includes(dir)) continue
      const owner = owners.get(dir)
      if (matter !== undefined ? owner !== matterId : (owner !== undefined && owner !== matterId)) continue
      if (!this.dirHasFiles(join(this.ctx.cabinetHost.deskDir, dir))) continue
      out.push(dir)
    }
    return out
  }

  hasLiveDeliverables(matter: MatterRecord, extraDirs: readonly string[]): boolean {
    const dirs = extraDirs.length > 0 ? extraDirs : matter.deliverableDirs
    return dirs.some(d => this.dirHasFiles(join(this.ctx.cabinetHost.deskDir, d)))
  }

  noteDeliverableArgs(sessionId: string, raw: unknown, toolName: string, callId?: string): readonly string[] {
    if (raw === undefined || toolName === 'verify_deliverable') return []
    let payload: unknown = raw
    if (typeof raw === 'string') {
      if (raw.trim() === '') return []
      try { payload = JSON.parse(raw) } catch { return [] }
    }
    // BUG-1021: only the named tool's producing fields may attribute a deliverable; a path that
    // merely appears in a read/glob/grep argument (or free text) is not ownership evidence.
    const candidateDirs = collectDeliverableDirsForToolCall(toolName, payload, this.ctx.cabinetHost.deskDir)
    if (candidateDirs.length === 0) return []
    // `tool/call` fires before tool execution in agent-loop, so stash candidates until `tool/result`
    // confirms the call succeeded without poisoning provenance on failed edits/verifies.
    if (callId !== undefined && callId !== '') {
      let pending = this.pendingDeliverableCalls.get(sessionId)
      if (pending === undefined) {
        pending = new Map()
        this.pendingDeliverableCalls.set(sessionId, pending)
      }
      if (pending.size >= 64) {
        const oldest = pending.keys().next().value
        if (oldest !== undefined) pending.delete(oldest)
      }
      pending.set(callId, { toolName, dirs: candidateDirs })
      return []
    }
    const existingDirs = candidateDirs.filter(dir => this.dirHasFiles(join(this.ctx.cabinetHost.deskDir, dir)))
    if (existingDirs.length > 0) this.commitObservedDeliverableDirs(sessionId, existingDirs, toolName)
    return existingDirs
  }

  /**
   * Confirm or discard deliverable bundle candidates stashed during `tool/call` once `tool/result`
   * settles (closing the first-time single-file `write` timing gap without prose regex scraping).
   */
  confirmPendingDeliverableCall(sessionId: string, callId: string, succeeded: boolean): {
    readonly toolName?: string
    readonly dirs: readonly string[]
  } {
    const pending = this.pendingDeliverableCalls.get(sessionId)
    const entry = pending?.get(callId)
    if (entry === undefined) return { dirs: [] }
    pending?.delete(callId)
    if (pending?.size === 0) this.pendingDeliverableCalls.delete(sessionId)
    if (!succeeded) return { dirs: [] }
    const confirmed = entry.dirs.filter(dir => this.dirHasFiles(join(this.ctx.cabinetHost.deskDir, dir)))
    if (confirmed.length > 0) this.commitObservedDeliverableDirs(sessionId, confirmed, entry.toolName)
    return { toolName: entry.toolName, dirs: confirmed }
  }

  private resolveProvenanceSeatAndMatter(sessionId: string): { readonly seatId?: string; readonly matterId?: string } {
    const host = this.ctx.cabinetHost
    const subBinding = host.getSubagentSeatBinding(sessionId)
    if (subBinding !== undefined) {
      return { seatId: subBinding.seatId, ...(subBinding.matterId !== undefined ? { matterId: subBinding.matterId } : {}) }
    }
    const matter = host.getMatterBySessionId(sessionId)
    const manifest = host.getManifest()
    if (matter !== undefined) {
      const primaryId = resolvePrimarySeat(manifest)?.id
      return { ...(primaryId !== undefined ? { seatId: primaryId } : {}), matterId: matter.matterId }
    }
    const live = this.ctx.get('agents')?.get(SessionId(sessionId))
    if (live !== undefined) {
      if (host.classifySessionRole(live) !== 'ephemeral') {
        return { seatId: host.resolveEffectiveSeat(live).id }
      }
      return {}
    }
    const matchedSeat = manifest.seats.find(s => s.currentSessionId === sessionId || (s.retiredSessionIds ?? []).includes(sessionId))
    return matchedSeat !== undefined ? { seatId: matchedSeat.id } : {}
  }

  private commitObservedDeliverableDirs(sessionId: string, dirs: readonly string[], toolName: string): void {
    if (toolName === 'verify_deliverable') return
    const known = this.sessionDeliverableDirs.get(sessionId) ?? []
    const next = [...known]
    for (const dir of dirs) if (!next.includes(dir)) next.push(dir)
    if (next.length !== known.length) {
      this.sessionDeliverableDirs.set(sessionId, next.slice(-8))
      this.stampDeliverableDirs(sessionId, next)
    }
    const host = this.ctx.cabinetHost
    const { seatId, matterId } = this.resolveProvenanceSeatAndMatter(sessionId)
    for (const dir of dirs) {
      try {
        recordHostDeliverableProvenance(host.dataDir, host.deskDir, dir, {
          ...(seatId !== undefined ? { seatId } : {}),
          sessionId,
          ...(matterId !== undefined ? { matterId } : {}),
          role: 'author',
        })
      } catch (err) {
        this.log.warn(`deliverable provenance record failed dir=${dir}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  private stampDeliverableDirs(sessionId: string, dirs: readonly string[]): void {
    this.stampDispatchDeliverableDir(sessionId, dirs)
    const matter = this.ctx.cabinetHost.getMatterBySessionId(sessionId)
    if (matter === undefined || !isActiveMatter(matter)) return
    this.safeMutateMatter('stampDeliverableDirs', matter.matterId, (latest) => {
      if (!isActiveMatter(latest)) return undefined
      const merged = this.ownedDeliverableDirs(latest.matterId, [...latest.deliverableDirs, ...dirs])
      const changed = merged.length !== latest.deliverableDirs.length || merged.some((dir, i) => dir !== latest.deliverableDirs[i])
      if (!changed) return undefined
      return { ...latest, deliverableDirs: merged, updatedAt: nowIso() }
    })
  }

  observedDeliverableDirs(sessionId: string | undefined): readonly string[] {
    return sessionId === undefined ? [] : (this.sessionDeliverableDirs.get(sessionId) ?? [])
  }

  private newestDeliverableMtime(dirs: readonly string[]): number | undefined {
    let newest: number | undefined
    for (const dir of dirs) {
      try {
        const opened = openExistingBoundaryOrAbsent(this.ctx.cabinetHost.deskDir, 'desk directory')
        if (opened.kind !== 'ok') continue
        const rel = asRelativePath(dir)
        if (rel.kind !== 'ok') continue
        const listed = opened.value.listEntries(rel.value)
        if (listed.kind !== 'ok') continue
        for (const entry of listed.value) {
          if (entry.name.startsWith('.') || entry.kind !== 'file') continue
          if (newest === undefined || entry.mtimeMs > newest) newest = entry.mtimeMs
        }
      } catch { continue }
    }
    return newest
  }

  private inspectDeliverables(dirs: readonly string[]): {
    readonly state: DeliverableContractState | undefined
    readonly texts: readonly string[]
    readonly primary?: string
  } {
    const deskDir = this.ctx.cabinetHost.deskDir
    const texts: string[] = []
    let primary: string | undefined
    for (const dir of dirs) {
      const bundle = readDeliverableBundle(deskDir, dir)
      if (!bundle.ok) continue
      const readmeClosed = bundle.readmeContent !== undefined && isDeliverableClosedOrVoid(bundle.readmeContent)
      const primaryClosed = isDeliverableClosedOrVoid(bundle.primaryContent)
      if (readmeClosed || primaryClosed) {
        texts.push(readmeClosed ? bundle.readmeContent : bundle.primaryContent)
        continue
      }
      if (bundle.readmeContent !== undefined) texts.push(bundle.readmeContent)
      if (bundle.primaryContent !== bundle.readmeContent) {
        texts.push(bundle.primaryContent)
        if (primary === undefined) primary = bundle.primaryContent
      }
    }
    return {
      state: texts.length === 0 ? undefined : classifyDeliverableTexts(texts),
      texts,
      ...(primary !== undefined ? { primary } : {}),
    }
  }

  async answerMatterPendingItems(input: {
    readonly matterId: string
    readonly itemId?: string
    readonly answer?: string
  }): Promise<MatterRecord> {
    if (this.pendingAnswerInFlight.has(input.matterId)) {
      throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} pending-item answer is already in flight.`)
    }
    this.pendingAnswerInFlight.add(input.matterId)
    try {
      const host = this.ctx.cabinetHost
      return await host.writeQueue.run('matters:all', async () => {
        const matter = this.resolveMatterWithDiskFallback(input.matterId)
        if (matter === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${input.matterId}`)
        if (!isActiveMatter(matter)) {
          throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} is archived and cannot answer pending items.`)
        }
        const items = matter.pendingItems ?? []
        const target = input.itemId !== undefined ? items.find(item => item.id === input.itemId) : undefined
        if (input.itemId !== undefined && target === undefined) {
          throw new CabinetDomainError('NOT_FOUND', 404, `Pending item not found: ${input.itemId}`)
        }
        if (items.length === 0) {
          throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} has no pending items to answer.`)
        }
        const resolved = await this.ctx.sessionController.resolveAgent(SessionId(matter.sessionId))
        if ('error' in resolved) {
          throw new CabinetDomainError('NOT_FOUND', 404, `Matter session unavailable: ${matter.sessionId}`)
        }
        const answer = input.answer?.trim() ?? ''
        const now = nowIso()
        const answerState: {
          prevSnapshot?: MatterRecord
          didClearAll: boolean
          committedTarget?: MatterPendingItem
          committedItems: readonly MatterPendingItem[]
        } = { didClearAll: false, committedItems: [] }
        const committed = this.mutateMatter(input.matterId, (cur) => {
          if (!isActiveMatter(cur)) {
            throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} was archived while resolving its session.`)
          }
          const curItems = cur.pendingItems ?? []
          const curTarget = input.itemId !== undefined ? curItems.find(item => item.id === input.itemId) : undefined
          if (input.itemId !== undefined && curTarget === undefined) {
            throw new CabinetDomainError('NOT_FOUND', 404, `Pending item not found: ${input.itemId}`)
          }
          if (curItems.length === 0) {
            throw new CabinetDomainError('CONFLICT', 409, `Matter ${input.matterId} has no pending items to answer.`)
          }
          answerState.prevSnapshot = cur
          if (curTarget !== undefined) answerState.committedTarget = curTarget
          answerState.committedItems = curItems
          const curRemaining = curTarget !== undefined ? curItems.filter(item => item.id !== input.itemId) : []
          answerState.didClearAll = curRemaining.length === 0
          return {
            ...cur,
            updatedAt: now,
            pendingAnsweredAt: now,
            pendingItems: curRemaining,
            pendingQuestion: curRemaining.length > 0 || this.hasActiveQuestion(matter.sessionId),
            status: curRemaining.length === 0 && (cur.status === 'pending_confirm' || cur.status === 'turned')
              ? 'active'
              : cur.status,
          }
        })
        if (committed === undefined || answerState.prevSnapshot === undefined) {
          throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${input.matterId}`)
        }
        const heading = answerState.committedTarget !== undefined
          ? `[专事待决项回复] ${answerState.committedTarget.label}`
          : '[专事待决项回复] 我确认下列待决项按你的建议默认方案全部推进，不需要再逐项等我拍板：'
        const lines = answerState.committedTarget !== undefined
          ? [heading, answer !== '' ? answer : '按你的建议默认方案处理，继续推进。']
          : [heading, ...answerState.committedItems.map((item, index) => `${String(index + 1)}. ${item.label}`)]
        const wasInPendingSids = this.pendingMatterTurnSids.has(matter.sessionId)
        if (answerState.didClearAll) {
          this.pendingMatterTurnSids.add(matter.sessionId)
        }
        const rollbackSnapshot = answerState.prevSnapshot
        try {
          resolved.agent.followup(createUserMessage({
            content: [{ type: 'text', text: lines.join('\n') }],
            source: { kind: 'user' },
          }))
        } catch (err) {
          this.safeMutateMatter('answerMatterPendingItems:rollback', input.matterId, (cur) => {
            if (!isActiveMatter(cur)) return undefined
            const { pendingAnsweredAt: _pa, pendingItems: _pi, pendingQuestion: _pq, ...curBase } = cur
            return {
              ...curBase,
              updatedAt: rollbackSnapshot.updatedAt,
              status: rollbackSnapshot.status,
              ...(rollbackSnapshot.pendingAnsweredAt !== undefined ? { pendingAnsweredAt: rollbackSnapshot.pendingAnsweredAt } : {}),
              ...(rollbackSnapshot.pendingItems !== undefined ? { pendingItems: rollbackSnapshot.pendingItems } : {}),
              ...(rollbackSnapshot.pendingQuestion !== undefined ? { pendingQuestion: rollbackSnapshot.pendingQuestion } : {}),
            }
          })
          if (!wasInPendingSids && answerState.didClearAll) {
            this.pendingMatterTurnSids.delete(matter.sessionId)
          }
          throw err
        }
        return committed
      })
    } finally {
      this.pendingAnswerInFlight.delete(input.matterId)
    }
  }

  private hasActiveQuestion(sessionId: string): boolean {
    if (this.hasPendingQuestionInteraction(sessionId)) return true
    const proj = getOptionalCtxService(this.ctx, 'sessionProjections')
    const live = this.ctx.agents.list().find(a => String(a.id) === sessionId)
    if (live?.session === undefined) return false
    return hasActiveProjectionQuestion(proj, live.session)
  }

  private matterSummaryCandidate(
    current: MatterRecord,
    reply: string | undefined,
    hasDeliverables: boolean,
    conclusion?: string,
  ): string | undefined {
    const existing = current.summary
    if (conclusion !== undefined) return conclusion
    if (reply === undefined) return existing
    let candidate: string | undefined
    if (hasDeliverables) {
      const line = reply.split(/\r?\n/u).find(l => /deliverables\//u.test(l))
      if (line !== undefined) candidate = summarizeMatterReply(line)
    }
    if (candidate === undefined) candidate = summarizeMatterReply(reply)
    if (candidate === undefined) return existing
    if (existing !== undefined && !isSubstantiveSummary(candidate)) return existing
    return candidate
  }

  private mergeDeliverableDirs(base: readonly string[], extra: readonly string[]): readonly string[] {
    const out = [...base]
    for (const dir of extra) if (dir !== '' && !out.includes(dir)) out.push(dir)
    return out
  }

  private proseDeliverableDirs(reply: string): readonly string[] {
    return [...reply.matchAll(/(deliverables\/[a-zA-Z0-9._-]+)/gu)].map(match => match[1] ?? '').filter(Boolean).slice(0, 4)
  }

  private resolveMatterPendingItems(
    current: MatterRecord,
    deliverableDirs: readonly string[],
    inspected: { readonly texts: readonly string[] } | undefined,
    reply: string | undefined,
    clearAll: boolean,
  ): readonly MatterPendingItem[] {
    if (clearAll) return []
    const newestDeliverableAt = this.newestDeliverableMtime(deliverableDirs)
    const answeredStamp = current.pendingAnsweredAt
    const answeredSinceDelivery = answeredStamp !== undefined
      && newestDeliverableAt !== undefined
      && Date.parse(answeredStamp) >= newestDeliverableAt
    const deliverableTexts = answeredSinceDelivery ? [] : (inspected?.texts ?? [])
    return mergePendingItems(current.pendingItems, extractPendingItems([...deliverableTexts, reply]), false, {
      replaceDeliverables: !answeredSinceDelivery && inspected !== undefined,
    })
  }

  syncMatterFromDispatch(record: DispatchRecord, reply?: string): void {
    if (record.matterId === undefined) return
    this.safeMutateMatter('syncMatterFromDispatch', record.matterId, (current) => {
      if (!isActiveMatter(current)) return undefined
      const linkedDispatchIds = current.linkedDispatchIds.includes(record.dispatchId)
        ? current.linkedDispatchIds
        : [...current.linkedDispatchIds, record.dispatchId]
      const deliverableDirs = this.ownedDeliverableDirs(current.matterId, this.mergeDeliverableDirs(current.deliverableDirs, [
        ...(record.deliverableDir !== undefined ? [record.deliverableDir] : []),
        ...this.observedDeliverableDirs(record.childSessionId),
        ...this.observedDeliverableDirs(record.toSessionId),
      ]))
      const hasDeliverables = this.hasLiveDeliverables(current, deliverableDirs)
      const inspected = hasDeliverables ? this.inspectDeliverables(deliverableDirs) : undefined
      const effectiveState = inspected?.state ?? (!hasDeliverables ? current.deliverableState : undefined)
      const fallback: MatterStatus = record.status === 'done'
        ? resolveDeliveredStatus(hasDeliverables, effectiveState, current.status)
        : record.status === 'waiting_approval'
          ? 'waiting_approval'
          : record.status === 'error'
            ? resolveDeliveredStatus(hasDeliverables, effectiveState, current.status === 'active' ? 'turned' : current.status)
            : 'active'
      const status = this.computeMatterStatus(current.matterId, fallback)
      const conclusion = inspected?.primary !== undefined ? summarizeDeliverableConclusion(inspected.primary) : undefined
      const summary = this.matterSummaryCandidate(current, reply, hasDeliverables, conclusion)
      const pendingItems = this.resolveMatterPendingItems(
        current,
        deliverableDirs,
        inspected,
        reply,
        inspected?.state === 'confirmed' || status === 'delivered',
      )
      return {
        ...current,
        status,
        updatedAt: nowIso(),
        linkedDispatchIds,
        deliverableDirs,
        ...(inspected?.state !== undefined ? { deliverableState: inspected.state } : {}),
        pendingItems,
        ...(pendingItems.length > 0 ? { pendingQuestion: true } : {}),
        ...(summary !== undefined ? { summary } : {}),
      }
    })
  }

  handleMatterTurnEnd(sessionId: string): void {
    const initial = this.ctx.cabinetHost.getMatterBySessionId(sessionId)
    if (initial === undefined || !isActiveMatter(initial)) return
    const reply = this.latestMatterReply.get(sessionId)
    this.safeMutateMatter('handleMatterTurnEnd', initial.matterId, (current) => {
      if (!isActiveMatter(current)) return undefined
      const deliverableDirs = this.ownedDeliverableDirs(current.matterId, this.mergeDeliverableDirs(current.deliverableDirs, [
        ...this.observedDeliverableDirs(sessionId),
        ...(reply !== undefined ? this.proseDeliverableDirs(reply) : []),
      ]))
      const hasDeliverables = this.hasLiveDeliverables(current, deliverableDirs)
      const inspected = hasDeliverables ? this.inspectDeliverables(deliverableDirs) : undefined
      const status = this.computeMatterStatus(
        current.matterId,
        resolveDeliveredStatus(
          hasDeliverables,
          inspected?.state ?? (!hasDeliverables ? current.deliverableState : undefined),
          current.status,
        ),
      )
      const conclusion = inspected?.primary !== undefined ? summarizeDeliverableConclusion(inspected.primary) : undefined
      const summary = this.matterSummaryCandidate(current, reply, hasDeliverables, conclusion)
      const pendingItems = this.resolveMatterPendingItems(
        current,
        deliverableDirs,
        inspected,
        reply,
        status === 'delivered',
      )
      const hasQuestion = this.hasActiveQuestion(sessionId)
      return {
        ...current,
        status,
        updatedAt: nowIso(),
        deliverableDirs,
        ...(inspected?.state !== undefined ? { deliverableState: inspected.state } : {}),
        pendingItems,
        pendingQuestion: pendingItems.length > 0 || hasQuestion,
        ...(summary !== undefined ? { summary } : {}),
      }
    })
  }

  reconcileActiveMatters(options?: { readonly strict?: boolean }): number {
    const host = this.ctx.cabinetHost
    const loaded = loadMatters(host.dataDir)
    if (loaded.kind === 'absent') return 0
    if (loaded.kind !== 'ok') {
      const msg = `matters.json is ${loaded.kind}: ${describeFailure(loaded) ?? loaded.kind}`
      this.log.error(`matter reconcile failed: ${msg}`)
      if (options?.strict === true) {
        throw new CabinetDomainError('CONFLICT', 409, msg, 'matters_corrupt')
      }
      return 0
    }
    if (options?.strict === true) {
      host.replaceMattersProjection(loaded.value)
    }
    const baseMatters = loaded.value
    const archivedSessionIds = new Set((this.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
    const activeIds = baseMatters.filter(isActiveMatter).map(m => m.matterId)
    let changed = 0
    for (const matterId of activeIds) {
      try {
        const updated = this.mutateMatter(matterId, (current) => {
          if (!isActiveMatter(current)) return undefined
          if (archivedSessionIds.has(current.sessionId)) {
            return { ...current, archivedFromStatus: current.status, status: 'archived', updatedAt: nowIso() }
          }
          const dispatchDirs = this.getDispatches()
            .filter(rec => rec.matterId === current.matterId && rec.deliverableDir !== undefined)
            .map(rec => rec.deliverableDir)
            .filter((dir): dir is string => typeof dir === 'string' && dir !== '')
          const deliverableDirs = this.ownedDeliverableDirs(current.matterId, this.mergeDeliverableDirs(current.deliverableDirs, [
            ...dispatchDirs,
            ...this.observedDeliverableDirs(current.sessionId),
          ]))
          const hasDeliverables = this.hasLiveDeliverables(current, deliverableDirs)
          const inspected = hasDeliverables ? this.inspectDeliverables(deliverableDirs) : undefined
          const turnInFlight = current.status === 'active'
            && (this.pendingMatterTurnSids.has(current.sessionId) || this.isAgentBusy(current.sessionId).busy)
          const effectiveState = inspected?.state ?? (!hasDeliverables ? current.deliverableState : undefined)
          const rawDerived = resolveDeliveredStatus(hasDeliverables, effectiveState, current.status)
          const newestDeliverableAt = hasDeliverables ? this.newestDeliverableMtime(deliverableDirs) : undefined
          const answeredSinceDelivery = current.pendingAnsweredAt !== undefined
            && newestDeliverableAt !== undefined
            && Date.parse(current.pendingAnsweredAt) >= newestDeliverableAt
          const hasQuestion = this.hasActiveQuestion(current.sessionId)
          const preAnswerDraftSuppressed = rawDerived === 'pending_confirm'
            && answeredSinceDelivery
            && (current.pendingItems ?? []).length === 0
            && !hasQuestion
          const derived = preAnswerDraftSuppressed
            ? (current.status === 'pending_confirm' ? 'turned' : current.status)
            : rawDerived
          const status = this.computeMatterStatus(
            current.matterId,
            (turnInFlight && derived !== 'pending_confirm')
              || (!hasDeliverables && (current.status === 'active' || current.status === 'pending_confirm'))
              ? current.status
              : derived,
          )
          const conclusion = inspected?.primary !== undefined ? summarizeDeliverableConclusion(inspected.primary) : undefined
          const summary = this.matterSummaryCandidate(current, undefined, hasDeliverables, conclusion)
          const contractConfirmed = inspected?.state === 'confirmed' || status === 'delivered'
          const pendingItems = !hasDeliverables && !contractConfirmed
            ? (current.pendingItems ?? []).filter(item => item.source !== 'deliverable' && isActionablePendingLine(item.label))
            : this.resolveMatterPendingItems(current, deliverableDirs, inspected, undefined, contractConfirmed)
          const { deliverableState: _previousState, summary: _previousSummary, ...base } = current
          const repairedSummary = conclusion === undefined && /^>\s*/u.test(current.summary ?? '') ? undefined : summary
          const next: MatterRecord = {
            ...base,
            status,
            deliverableDirs,
            ...(inspected?.state !== undefined ? { deliverableState: inspected.state } : {}),
            pendingItems,
            pendingQuestion: (contractConfirmed ? false : current.pendingQuestion === true) || pendingItems.length > 0 || hasQuestion,
            ...(repairedSummary !== undefined ? { summary: repairedSummary } : {}),
          }
          if (sameMatterState(current, next)) return undefined
          return { ...next, updatedAt: nowIso() }
        })
        if (updated !== undefined) {
          if (updated.status === 'archived') this.interruptOpenDispatchesForMatter(matterId)
          changed += 1
        }
      } catch (err) {
        if (err instanceof CabinetDomainError && err.errorCode === 'matters_corrupt') {
          this.log.error(`matter reconcile aborted: ${err.message}`)
          if (options?.strict === true) throw err
          break
        }
        this.log.warn(`matter reconcile failed id=${matterId}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    return changed
  }

  private touchMatterLastReply(sessionId: string): void {
    const initial = this.ctx.cabinetHost.getMatterBySessionId(sessionId)
    if (initial === undefined || !isActiveMatter(initial)) return
    const now = nowIso()
    this.safeMutateMatter('touchMatterLastReply', initial.matterId, (current) => {
      if (!isActiveMatter(current) || current.lastReplyAt === now) return undefined
      return { ...current, lastReplyAt: now, updatedAt: now }
    })
  }

  markMatterPendingQuestion(sessionId: string): void {
    const initial = this.ctx.cabinetHost.getMatterBySessionId(sessionId)
    if (initial === undefined || !isActiveMatter(initial)) return
    this.safeMutateMatter('markMatterPendingQuestion', initial.matterId, (current) => {
      if (!isActiveMatter(current) || current.pendingQuestion === true) return undefined
      return { ...current, status: 'turned', updatedAt: nowIso(), pendingQuestion: true }
    })
  }

  clearMatterPendingQuestion(sessionId: string): void {
    const initial = this.ctx.cabinetHost.getMatterBySessionId(sessionId)
    // Round-2 BUG-719: never write an archived matter — the updatedAt bump would silently reopen
    // the 30-day auto-continuation window (mirror of markMatterPendingQuestion's archived guard).
    if (initial === undefined || !isActiveMatter(initial) || initial.pendingQuestion !== true) return
    this.safeMutateMatter('clearMatterPendingQuestion', initial.matterId, (current) => {
      if (!isActiveMatter(current) || current.pendingQuestion !== true) return undefined
      return { ...current, updatedAt: nowIso(), pendingQuestion: false }
    })
  }

  private applyMatterContextAndOriginTaint(
    targetSid: string,
    originSessionId: string,
    contextFiles: readonly string[] | undefined,
    prefix: string,
  ): void {
    const host = this.ctx.cabinetHost
    const originTaint = host.effectiveSessionTaint(originSessionId)
    if (originTaint.confidentialRead) {
      host.taint.markConfidential(targetSid, `${prefix}-origin:${originSessionId}`)
    }
    if (originTaint.untrustedInput) {
      host.taint.markUntrusted(targetSid, `${prefix}-origin:${originSessionId}`)
    }
    if (contextFiles && contextFiles.length > 0) {
      const originSeat = (() => {
        const live = this.ctx.agents.list().find(a => String(a.id) === originSessionId)
        return live !== undefined ? host.resolveEffectiveSeat(live) : resolvePrimarySeat(host.getManifest())
      })()
      for (const relOrAbs of contextFiles) {
        const canonical = resolveCanonicalSync(relOrAbs, host.deskDir)
        if (host.isConfidentialReadTarget(canonical, host.deskDir, originSeat?.id)) {
          host.taint.markConfidential(targetSid, `${prefix}-context:${relOrAbs}`)
        }
      }
    }
  }

  async openMatter(input: OpenMatterInput): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    const cleanTitle = input.title.trim().slice(0, 60)
    const cleanBrief = input.brief.trim()
    if (cleanTitle === '') throw new Error('Matter title is required.')
    if (cleanBrief === '') throw new Error('Matter brief is required.')
    if (input.matterId !== undefined && input.matterId.trim() !== '' && input.asNew === true) {
      throw new CabinetDomainError('CONFLICT', 409, 'matterId and asNew cannot be combined; continue the existing matter or open a new one.')
    }

    const normalizedTitle = normalizeMatterTitle(cleanTitle)
    return this.ctx.cabinetHost.writeQueue.run('matters:all', () =>
      this.runOpenMatter(input, cleanTitle, cleanBrief, normalizedTitle),
    )
  }

  /**
   * Pure gate used by the model-facing `cabinet_open_matter` tool before it calls `openMatter`.
   * Direct callers (the principal's `POST /api/cabinet.matter create` and host tests) never gate.
   */
  wouldGateOpenMatter(input: {
    readonly title: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly originSessionId: string
  }): OpenMatterGateDecision {
    if (input.matterId !== undefined && input.matterId.trim() !== '') return { needsChoice: false, candidates: [] }
    if (input.asNew === true) return { needsChoice: false, candidates: [] }
    const host = this.ctx.cabinetHost
    const normalizedTitle = normalizeMatterTitle(input.title)
    if (host.getMatters().some(m => isActiveMatter(m) && normalizeMatterTitle(m.title) === normalizedTitle)) {
      return { needsChoice: false, candidates: [] }
    }
    const candidates = this.comparableMatters(input.originSessionId)
    return { needsChoice: candidates.length > 0, candidates }
  }

  private comparableMatters(originSessionId: string): readonly OpenMatterCandidate[] {
    const siblings = this.turnSiblings.get(originSessionId)
    const now = Date.now()
    return this.ctx.cabinetHost.getMatters()
      .filter(matter => isMatterWithinContinuationWindow(matter, now))
      .filter(matter => siblings === undefined || !siblings.has(matter.matterId))
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, OPEN_MATTER_CANDIDATE_LIMIT)
      .map(matter => ({
        matterId: matter.matterId,
        title: matter.title,
        status: matter.status,
        updatedAt: matter.updatedAt,
        archived: !isActiveMatter(matter),
      }))
  }

  private async runOpenMatter(
    input: OpenMatterInput,
    cleanTitle: string,
    cleanBrief: string,
    normKey: string,
  ): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    const host = this.ctx.cabinetHost
    if (input.matterId !== undefined && input.matterId.trim() !== '') {
      return this.continueMatter(input, input.matterId.trim(), cleanTitle, cleanBrief)
    }
    const diskCheck = loadMatters(host.dataDir)
    let diskMatters: readonly MatterRecord[]
    switch (diskCheck.kind) {
      case 'ok':
        diskMatters = diskCheck.value
        break
      case 'absent':
        diskMatters = []
        break
      case 'corrupt':
      case 'escaped':
      case 'unreadable':
        throw new CabinetDomainError(
          'CONFLICT',
          409,
          `matters.json is ${diskCheck.kind}: ${describeFailure(diskCheck) ?? diskCheck.kind}`,
          'matters_corrupt',
        )
    }
    const existing = diskMatters.find(m => isActiveMatter(m) && normalizeMatterTitle(m.title) === normKey)
    if (existing !== undefined) {
      return this.forwardMatterUpdate(existing, input, cleanBrief)
    }
    // Round-2 BUG-740: MAX_MATTERS is a real ceiling. trimMatterRecords never drops active
    // records, so new active matters are refused once the cap is reached (archive one first).
    const activeCount = diskMatters.filter(isActiveMatter).length
    if (activeCount >= MAX_MATTERS) {
      throw new CabinetDomainError('CONFLICT', 409, `未归档事项已达上限 ${String(MAX_MATTERS)} 件；请先归档已交卷事项后再新建。`)
    }

    const primary = resolvePrimarySeat(host.getManifest())
    let initialSeatSpec: SeatSpec | undefined
    if (input.initialSeat !== undefined && input.initialSeat.trim() !== '') {
      const targetId = input.initialSeat.trim()
      const candidate = host.getSeatById(targetId)
      if (candidate !== undefined && candidate.disabled !== true && primary?.canConsult.includes(candidate.id)) {
        initialSeatSpec = candidate
      }
    }

    if (input.signal?.aborted) {
      throw new Error('openMatter aborted before execution.')
    }
    const ensuredDesk = ensureWorkspaceDirectory(host.deskDir)
    if (ensuredDesk.kind !== 'ok') {
      throw new Error(describeFailure(ensuredDesk) ?? 'cannot prepare the desk directory')
    }
    ensureDeskBoundaryMarker(host.deskDir)
    const ws = await this.ctx.workspaceRegistry.create(host.deskDir, '私人幕僚台')
    if (input.signal?.aborted) {
      throw new Error('openMatter aborted after workspace creation.')
    }
    const created = await this.ctx.sessionController.create({
      workspaceId: ws.id,
      agentPreset: 'cabinet-general',
    })
    if (input.signal?.aborted) {
      await this.ctx.workspaceRegistry.archiveSession(created.sessionId, { stopActivity: true }).catch(() => {})
      throw new Error('openMatter aborted after session creation.')
    }
    const matterSid = String(created.sessionId)
    let record: MatterRecord
    try {
      await this.ctx.sessionController.rename({
        sessionId: created.sessionId,
        title: cleanTitle,
      })
      const now = nowIso()
      const matterId = `mtr-${randomUUID().slice(0, 10)}`
      const initialSummary = summarizeMatterReply(cleanBrief)
      record = {
        matterId,
        title: cleanTitle,
        ...(initialSummary !== undefined ? { summary: initialSummary } : {}),
        originSessionId: input.originSessionId,
        sessionId: matterSid,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        linkedDispatchIds: [],
        deliverableDirs: [],
      }
      this.updateMatters((list) => {
        if (list.some(m => isActiveMatter(m) && normalizeMatterTitle(m.title) === normKey)) {
          throw new CabinetDomainError('CONFLICT', 409, `Matter title "${cleanTitle}" already exists.`, 'matters_conflict')
        }
        if (list.filter(isActiveMatter).length >= MAX_MATTERS) {
          throw new CabinetDomainError('CONFLICT', 409, `未归档事项已达上限 ${String(MAX_MATTERS)} 件；请先归档已交卷事项后再新建。`)
        }
        return upsertMatter(list, record)
      })
      if (input.fromTool === true) {
        const siblings = this.turnSiblings.get(input.originSessionId) ?? new Set<string>()
        siblings.add(matterId)
        this.turnSiblings.set(input.originSessionId, siblings)
      }
      this.syncDispatchTools()
    } catch (err) {
      await this.ctx.workspaceRegistry.archiveSession(created.sessionId, { stopActivity: true }).catch(() => {})
      throw err
    }

    this.applyMatterContextAndOriginTaint(matterSid, input.originSessionId, input.contextFiles, 'matter')

    const rollbackOpenMatter = async (stage: string): Promise<void> => {
      try {
        this.updateMatters(list => (
          list.some(m => m.matterId === record.matterId)
            ? list.filter(m => m.matterId !== record.matterId)
            : undefined
        ))
      } catch (rbErr) {
        this.log.error(`${stage} matter rollback failed (${record.matterId}): ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`)
      }
      if (input.fromTool === true) {
        this.turnSiblings.get(input.originSessionId)?.delete(record.matterId)
      }
      this.syncDispatchTools()
      await this.ctx.workspaceRegistry.archiveSession(created.sessionId, { stopActivity: true }).catch((archErr: unknown) => {
        this.log.warn(`${stage} archive failed (${matterSid}): ${archErr instanceof Error ? archErr.message : String(archErr)}`)
      })
    }

    const resolved = await this.ctx.sessionController.resolveAgent(created.sessionId)
    if (input.signal?.aborted) {
      await rollbackOpenMatter('openMatter aborted before handoff')
      throw new Error('openMatter aborted before handoff.')
    }
    if ('error' in resolved) {
      await rollbackOpenMatter('openMatter orphan')
      throw new Error(`openMatter created session ${matterSid} but resolveAgent failed: ${resolved.error.message}`)
    }
    const filesBlock = input.contextFiles && input.contextFiles.length > 0
      ? `\n相关文件：\n${input.contextFiles.map(f => `- ${f}`).join('\n')}`
      : ''
    const delegateLine = initialSeatSpec !== undefined
      ? `\n\n请立即调用 \`cabinet_ask\`（保持默认异步 \`wait: false\`，切勿设 \`wait: true\`）将「${(input.initialTaskTitle ?? '').trim() || cleanTitle}」委派给 ${initialSeatSpec.displayName}（seat id: \`${initialSeatSpec.id}\`）在隔离后台执行；派单后只需简短确认已启动，专席完成后系统会自动唤醒本专事窗口并回传结果，届时再给出清晰汇总。不要反问主人，直接启动。`
      : '\n\n请围绕以上独立事项直接推进，需要公网调研或离线财务算账时调用 `cabinet_ask`（默认异步）派发对应专席。'
    const handoffText = `【独立专事 · ${cleanTitle}】\n\n事项简报：\n${cleanBrief}${filesBlock}${delegateLine}`
    const hadPendingTurnSid = this.pendingMatterTurnSids.has(matterSid)
    this.pendingMatterTurnSids.add(matterSid)
    try {
      resolved.agent.followup(createUserMessage({
        content: [{ type: 'text', text: handoffText }],
        source: { kind: 'user' },
      }))
    } catch (err) {
      if (!hadPendingTurnSid) this.pendingMatterTurnSids.delete(matterSid)
      await rollbackOpenMatter('openMatter followup rollback')
      throw err
    }

    this.log.info(`opened matter=${record.matterId} session=${matterSid} title="${cleanTitle}" initialSeat=${initialSeatSpec?.id ?? 'none'}`)
    return { matter: record }
  }

  /** Continue an existing Matter; a recent archive is reopened first, an old one is refused. */
  private async continueMatter(
    input: OpenMatterInput,
    matterId: string,
    cleanTitle: string,
    cleanBrief: string,
  ): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    const host = this.ctx.cabinetHost
    const found = this.resolveMatterWithDiskFallback(matterId)
    if (found === undefined) {
      const titles = host.getMatters()
        .filter(isActiveMatter)
        .slice(0, 5)
        .map(m => `「${m.title}」`)
        .join('、')
      throw new CabinetDomainError('NOT_FOUND', 404, `未找到事项 ${matterId}${titles === '' ? '' : `；现有事项：${titles}`}`)
    }
    let current = found
    if (!isActiveMatter(current)) {
      if (!isMatterWithinContinuationWindow(current)) {
        throw new CabinetDomainError('CONFLICT', 409, `事项「${current.title}」已归档超过 30 天，请主人从左栏「已归档」手动恢复后再续接。`)
      }
      // Caller already holds `'matters:all'` via `openMatter`; call the locked helper directly.
      current = await this.reopenMatterLocked(matterId)
    }
    const renameTo = cleanTitle !== '' && normalizeMatterTitle(cleanTitle) !== normalizeMatterTitle(current.title)
      ? cleanTitle
      : undefined
    return this.forwardMatterUpdate(current, input, cleanBrief, renameTo)
  }

  /** Shared continuation path: inherit taint, optionally rename to the accepted title, forward the brief, refresh the record. */
  private async forwardMatterUpdate(
    target: MatterRecord,
    input: OpenMatterInput,
    cleanBrief: string,
    renameTo?: string,
  ): Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }> {
    const host = this.ctx.cabinetHost
    const resolved = await this.ctx.sessionController.resolveAgent(SessionId(target.sessionId))
    if ('error' in resolved) {
      throw new CabinetDomainError('CONFLICT', 409, `Existing matter session unavailable (${target.sessionId}): ${resolved.error.message}`)
    }
    let nextTitle = target.title
    if (renameTo !== undefined) {
      try {
        const renamed = await this.ctx.sessionController.rename({
          sessionId: SessionId(target.sessionId),
          title: renameTo,
        })
        nextTitle = renamed.title
      } catch (err) {
        this.log.warn(`rename failed for matter=${target.matterId}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    this.applyMatterContextAndOriginTaint(target.sessionId, input.originSessionId, input.contextFiles, 'matter-followup')
    const filesBlock = input.contextFiles && input.contextFiles.length > 0
      ? `\n相关文件：\n${input.contextFiles.map(f => `- ${f}`).join('\n')}`
      : ''
    this.pendingMatterTurnSids.add(target.sessionId)
    this.latestMatterReply.delete(target.sessionId)
    const primaryLabel = resolvePrimarySeat(host.getManifest())?.displayName ?? '私人主理人'
    resolved.agent.followup(createUserMessage({
      content: [{ type: 'text', text: `【从${primaryLabel}转来的补充要求】\n${cleanBrief}${filesBlock}` }],
      source: { kind: 'user' },
    }))
    const updated = this.mutateMatter(target.matterId, (latestExisting) => {
      if (!isActiveMatter(latestExisting)) return undefined
      const nextSummary = summarizeMatterReply(cleanBrief) ?? latestExisting.summary
      return {
        ...latestExisting,
        title: nextTitle,
        status: latestExisting.status === 'delivered' ? 'active' : latestExisting.status,
        ...(nextSummary !== undefined ? { summary: nextSummary } : {}),
        updatedAt: nowIso(),
      }
    }) ?? host.getMatterById(target.matterId) ?? target
    this.log.info(`forwarded lobby follow-up to existing matter=${updated.matterId} session=${updated.sessionId} title="${updated.title}"`)
    return { matter: updated, reused: true }
  }

  async closeAndArchiveMatter(
    matterId: string,
    opts?: { readonly skipWorkspaceArchive?: boolean; readonly requireWorkspaceArchived?: boolean },
  ): Promise<MatterRecord> {
    const host = this.ctx.cabinetHost
    const current = this.resolveMatterWithDiskFallback(matterId)
    if (current === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${matterId}`)
    // Round-2 BUG-728: re-archiving an already archived matter is a no-op. Writing updatedAt here
    // would extend the 30-day auto-continuation window (isMatterWithinContinuationWindow reads it).
    if (!isActiveMatter(current)) return current

    // Run consolidation BEFORE acquiring `'matters:all'` because consolidation holds `'brain:all'`.
    if (this.brainHooks !== undefined) {
      const live = this.ctx.agents.list().find(a => String(a.id) === current.sessionId)
      const primary = resolvePrimarySeat(host.getManifest())
      if (live !== undefined && primary !== undefined) {
        await this.brainHooks.consolidateSessionNow(live, primary, RELOCATE_CONSOLIDATE_TIMEOUT_MS).catch((err: unknown) => {
          this.log.warn(`consolidateSessionNow failed while archiving matter=${matterId}: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    }

    const { record: archived, didArchive } = await host.writeQueue.run('matters:all', async () => {
      const committed = this.mutateMatter(matterId, (latest) => {
        // BUG-752: re-check inside `'matters:all'` after the consolidation await — a concurrent close
        // may have archived it while this call was suspended; committing again would bump updatedAt.
        if (!isActiveMatter(latest)) return undefined
        // BUG-1110: a native unarchive that arrived while consolidation was awaiting must win.
        if (opts?.requireWorkspaceArchived === true) {
          const archivedNow = new Set((this.ctx.get('workspaceRegistry')?.archivedSessionIds ?? []).map(String))
          if (!archivedNow.has(latest.sessionId)) return undefined
        }
        return {
          ...latest,
          archivedFromStatus: latest.status,
          status: 'archived',
          updatedAt: nowIso(),
        }
      })
      const didArchiveInner = committed !== undefined
      const latestRecord = committed ?? host.getMatterById(matterId) ?? current
      if (didArchiveInner) {
        this.interruptOpenDispatchesForMatter(matterId)
        if (opts?.skipWorkspaceArchive !== true) {
          const sid = SessionId(latestRecord.sessionId)
          await this.ctx.workspaceRegistry.archiveSession(sid, { stopActivity: true }).catch((err: unknown) => {
            this.log.warn(`archiveSession failed for matter ${matterId}: ${err instanceof Error ? err.message : String(err)}`)
          })
        }
      }
      return { record: latestRecord, didArchive: didArchiveInner }
    })
    if (didArchive) {
      void this.ctx.get('cabinetGrowth')?.onMatterClosed(archived).catch((err: unknown) => {
        this.log.warn(`sleep synthesis failed on matter archive ${matterId}: ${err instanceof Error ? err.message : String(err)}`)
      })
    }
    return archived
  }

  async reopenMatter(matterId: string, opts?: { readonly skipWorkspaceUnarchive?: boolean }): Promise<MatterRecord> {
    return this.ctx.cabinetHost.writeQueue.run('matters:all', () => this.reopenMatterLocked(matterId, opts))
  }

  private async reopenMatterLocked(matterId: string, opts?: { readonly skipWorkspaceUnarchive?: boolean }): Promise<MatterRecord> {
    const host = this.ctx.cabinetHost
    const current = this.resolveMatterWithDiskFallback(matterId)
    if (current === undefined) throw new CabinetDomainError('NOT_FOUND', 404, `Matter not found: ${matterId}`)
    if (isActiveMatter(current)) return current
    if (opts?.skipWorkspaceUnarchive !== true && typeof this.ctx.get('workspaceRegistry')?.unarchiveSession === 'function') {
      // BUG-1104: never swallow the native unarchive failure — committing a non-archived matter
      // while the workspace still lists the session archived makes the next state GET re-archive it.
      await this.ctx.workspaceRegistry.unarchiveSession(SessionId(current.sessionId))
    }
    const committed = this.mutateMatter(matterId, (latest) => {
      if (isActiveMatter(latest)) return undefined
      const { archivedFromStatus, ...rest } = latest
      const deskDirs = this.ownedDeliverableDirs(latest.matterId, latest.deliverableDirs)
      const hasDeliverables = this.hasLiveDeliverables(latest, deskDirs)
      const inspected = hasDeliverables ? this.inspectDeliverables(deskDirs) : undefined
      const baseStatus: MatterStatus = (latest.pendingItems?.length ?? 0) > 0 || latest.pendingQuestion === true
        ? 'pending_confirm'
        : hasDeliverables
          ? resolveDeliveredStatus(hasDeliverables, inspected?.state, 'turned')
          : (archivedFromStatus === 'delivered' || latest.deliverableState === 'confirmed')
            ? 'delivered'
            : 'turned'
      return {
        ...rest,
        status: this.computeMatterStatus(latest.matterId, baseStatus),
        updatedAt: nowIso(),
      }
    })
    const result = committed ?? host.getMatterById(matterId) ?? current
    this.prevArchivedSids.delete(result.sessionId)
    return result
  }

  /**
   * Pure, side-effect-free barrier that resolves once the serialized archive-domain queue and all
   * in-flight background topic consolidations have settled.
   */
  async waitForArchiveIdle(): Promise<void> {
    const host = this.ctx.cabinetHost
    for (let pass = 0; pass < 20; pass += 1) {
      await host.writeQueue.drain('matters:')
      const pending = [...this.pendingArchiveConsolidations]
      if (pending.length === 0) return
      await Promise.allSettled(pending)
    }
  }

  /**
   * Best-effort background memory consolidation when a live, non-blank `primary-topic` session
   * is archived (triggered via DSH 0.3.0 native `workspace/session-archived`).
   */
  consolidateArchivedTopic(sessionId: string): Promise<void> {
    const brainHooks = this.brainHooks
    if (brainHooks === undefined) return Promise.resolve()
    const run = async (): Promise<void> => {
      let live = this.ctx.agents.list().find(a => String(a.id) === sessionId)
      if (live === undefined) {
        // Round-2 BUG-727: after a restart a persisted topic has no live agent. Resolve it through
        // the controller (the archive gate still blocks model steps) so cold topics consolidate too.
        const resolved = await this.ctx.sessionController.resolveAgent(SessionId(sessionId))
        if ('error' in resolved) return
        live = resolved.agent
      }
      if (live.session.header.origin === 'subagent') return
      if (this.ctx.cabinetHost.classifySessionRole(live) !== 'primary-topic') return
      const primary = resolvePrimarySeat(this.ctx.cabinetHost.getManifest())
      if (primary === undefined) return
      // `consolidateSessionNow` extracts direct human `source.kind === 'user'` turns synchronously
      // and returns immediately without calling the LLM on blank or rolled-back orphan sessions.
      await brainHooks.consolidateSessionNow(live, primary, RELOCATE_CONSOLIDATE_TIMEOUT_MS)
    }
    const task = run()
      .catch((err: unknown) => {
        this.log.warn(`consolidateSessionNow failed while archiving topic=${sessionId}: ${err instanceof Error ? err.message : String(err)}`)
      })
      .finally(() => {
        this.pendingArchiveConsolidations.delete(task)
      })
    this.pendingArchiveConsolidations.add(task)
    this.ctx.cabinetHost.trackDiskWrite(task)
    return task
  }
}
