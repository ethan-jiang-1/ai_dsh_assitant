/**
 * Single-responsibility background memory consolidation engine (`BrainConsolidator`)
 * plus bounded file-brain read/write helpers shared with `tools/memory-tools.ts`.
 *
 * @module dsh-smart-assistant/host/brain-consolidation
 */
import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SafeBoundaryFs, asRelativePath, describeFailure, ensureWorkspaceDirectory, openExistingBoundaryOrAbsent, readValueOrAbsent } from '../core/safety/index.ts'
import { buildReflectionPrompt, createMemoryProposal, enqueueConflict, loadConflicts, loadMemoryProposals, normalizeMemoryBullet, parseAndApplyConsolidation, saveConflicts, saveMemoryProposals } from '../core/brain/index.ts'
import { appendIfcAuditEntry } from '../core/ifc/index.ts'
import type { ReadResult } from '../core/safety/index.ts'
import type { SeatSpec } from '../core/types.ts'
import { appendQuarantineDrafts } from './host-fs-gateway.ts'
import { consolidateSessionMemory } from './memory-llm-seams.ts'
import { recordCabinetTrace, type SubsystemLogger } from './observability.ts'
import { CabinetDomainError } from './roster-shared.ts'
import type { CabinetHostService } from './service.ts'

/** Outcome summary returned by {@link BrainConsolidator.consolidateNow}. */
export interface ConsolidationRunResult {
  readonly validJson: boolean
  readonly degraded: boolean
  readonly appliedCount: number
  readonly conflictCount: number
  readonly pendingDraftsCount: number
}

const IDLE_DEBOUNCE_MS = 45_000
const MIN_EVENTS_FOR_REFLECTION = 4

const EMPTY_CONSOLIDATION: ConsolidationRunResult = {
  validJson: false,
  degraded: true,
  appliedCount: 0,
  conflictCount: 0,
  pendingDraftsCount: 0,
}

/**
 * Read a cabinet-brain relative path through `SafeBoundaryFs`.
 * @param dataDir - Cabinet data root directory.
 * @param relPath - Relative file path inside `dataDir`.
 * @returns Five-state `ReadResult` carrying UTF-8 content or failure kind.
 */
export function readBoundedBrainFile(dataDir: string, relPath: string): ReadResult<string> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return rel
  return opened.value.readText(rel.value)
}

/**
 * Atomically write a cabinet-brain relative path through `SafeBoundaryFs`.
 * @param dataDir - Cabinet data root directory.
 * @param relPath - Relative file path inside `dataDir`.
 * @param content - UTF-8 file contents to write.
 * @returns Five-state `ReadResult` confirming the write or reporting failure.
 */
export async function writeBoundedBrainFile(dataDir: string, relPath: string, content: string): Promise<ReadResult<void>> {
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') return ensured
  const opened = SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return rel
  return opened.value.writeText(rel.value, content)
}

/**
 * Extract ONLY direct human user utterances (`source.kind === 'user'`) for background reflection.
 * Excludes assistant extrapolations, cross-seat relays, and external notices to prevent self-poisoning.
 */
async function extractTranscriptExcerpt(agent: Agent): Promise<string> {
  const session = agent.session
  // Read this session's own surface events through the async public reader (never raw disk JSONL).
  const own = typeof session.readEvents === 'function' ? await session.readEvents(session.inheritedEventCount) : []
  const lines: string[] = []
  for (const ev of own.slice(-60)) {
    if (ev.type !== 'user/message') continue
    const sourceKind = (ev.data as { readonly source?: { readonly kind?: unknown } }).source?.kind
    // BUG-699: fail CLOSED — only a direct human utterance (`source.kind === 'user'`) may seed
    // background consolidation; a missing/unknown source kind is not implicitly the principal.
    if (sourceKind !== 'user') continue
    const text = ev.data.content
      .map(b => (b.type === 'text' ? b.text : `[${b.type}]`))
      .join(' ')
      .trim()
    if (text !== '') lines.push(`USER: ${text.slice(0, 600)}`)
  }
  return lines.join('\n')
}

/** Dependencies injected into {@link BrainConsolidator}. */
export interface BrainConsolidatorDeps {
  readonly ctx: Context
  readonly host: CabinetHostService
  readonly log: SubsystemLogger
  readonly isActive: () => boolean
}

/**
 * Manages idle-debounced and rotation-triggered background memory consolidation for active sessions.
 */
export class BrainConsolidator {
  private readonly ctx: Context
  private readonly host: CabinetHostService
  private readonly log: SubsystemLogger
  private readonly isActive: () => boolean
  private readonly idleTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly lastReflectedCount = new Map<string, number>()
  private readonly consolidatingSids = new Set<string>()

  constructor(deps: BrainConsolidatorDeps) {
    this.ctx = deps.ctx
    this.host = deps.host
    this.log = deps.log
    this.isActive = deps.isActive
  }

  /** Cancel any pending idle consolidation timer for `sessionId`. */
  private clearIdleTimer(sessionId: string): void {
    const timer = this.idleTimers.get(sessionId)
    if (timer !== undefined) {
      clearTimeout(timer)
      this.idleTimers.delete(sessionId)
    }
  }

  /**
   * Schedule or cancel idle-debounced reflection on `agent/status` transitions.
   * @param agent - Agent transitioning status.
   * @param status - New agent runtime status.
   */
  scheduleOnStatus(agent: Agent, status: string): void {
    const sid = String(agent.id)
    this.clearIdleTimer(sid)
    if (status !== 'idle') return
    if (!this.isActive()) return
    if (agent.session.header.origin === 'subagent') return

    const evCount = typeof agent.session.seq === 'number' ? agent.session.seq : 0
    const prevCount = this.lastReflectedCount.get(sid) ?? 0
    if (evCount - prevCount < MIN_EVENTS_FOR_REFLECTION) return

    const timer = setTimeout(() => {
      this.idleTimers.delete(sid)
      if (!this.isActive()) return
      if (agent.status !== 'idle') return
      // The watermark advances inside consolidateNow after a successful persist.
      void this.consolidateNow(agent).catch((err: unknown) => {
        this.log.warn(`background memory consolidation failed (session=${sid}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }, IDLE_DEBOUNCE_MS)
    if (typeof timer.unref === 'function') timer.unref()
    this.idleTimers.set(sid, timer)
  }

  /**
   * Run active-state-only tool-less memory consolidation immediately for `agent`.
   * @param agent - Target agent session.
   * @param explicitSeat - Optional seat override (used before 6-step rotation archives a session).
   * @param timeoutMs - LLM call timeout in milliseconds.
   * @returns Structured {@link ConsolidationRunResult}.
   */
  async consolidateNow(agent: Agent, explicitSeat?: SeatSpec, timeoutMs = 30_000): Promise<ConsolidationRunResult> {
    // Hard gate: never initiate new LLM calls if fiber is unloading or disposed!
    if (!this.isActive()) return EMPTY_CONSOLIDATION
    if (agent.session.header.origin === 'subagent') return EMPTY_CONSOLIDATION

    const llm = this.ctx.get('llm')
    const activeModel = agent.model.current()
    const provider = activeModel?.provider ?? agent.options.provider
    const model = activeModel?.model ?? agent.options.model
    if (llm === undefined || provider === undefined || model === undefined) return EMPTY_CONSOLIDATION

    const sid = String(agent.id)
    if (this.consolidatingSids.has(sid)) return EMPTY_CONSOLIDATION
    if (explicitSeat === undefined && this.host.classifySessionRole(agent) === 'ephemeral') return EMPTY_CONSOLIDATION
    this.clearIdleTimer(sid)
    this.consolidatingSids.add(sid)
    try {
      // Capture the log end before reading the snapshot: an append during the read must not
      // advance the watermark past events the transcript never saw.
      const seq = typeof agent.session.seq === 'number' ? agent.session.seq : 0
      const transcript = await extractTranscriptExcerpt(agent)
      if (transcript.trim() === '') return EMPTY_CONSOLIDATION

      // BUG-729/731: dedupe by session seq, not by a concurrent-run flag alone. The
      // watermark only advances after a successful persist so a failed/timed-out call can retry.
      if (this.lastReflectedCount.get(sid) === seq) return EMPTY_CONSOLIDATION

      const seat = explicitSeat ?? this.host.resolveEffectiveSeat(agent)
      const memoryRel = `advisors/${seat.id}/MEMORY.md`
      const memoryRead = readBoundedBrainFile(this.host.dataDir, memoryRel)
      if (memoryRead.kind !== 'ok' && memoryRead.kind !== 'absent') {
        this.log.warn(
          `background memory consolidation aborted before LLM (${memoryRel} is ${memoryRead.kind}: ${describeFailure(memoryRead) ?? 'unreadable'})`,
        )
        return EMPTY_CONSOLIDATION
      }
      const userRead = readBoundedBrainFile(this.host.dataDir, 'USER.md')
      if (userRead.kind !== 'ok' && userRead.kind !== 'absent') {
        this.log.warn(
          `background memory consolidation aborted before LLM (USER.md is ${userRead.kind}: ${describeFailure(userRead) ?? 'unreadable'})`,
        )
        return EMPTY_CONSOLIDATION
      }
      const currentMemory = memoryRead.kind === 'absent' ? '' : memoryRead.value
      const currentUser = userRead.kind === 'absent' ? '' : userRead.value
      const taint = this.host.effectiveSessionTaint(sid)

      const prompt = buildReflectionPrompt({
        seatDisplayName: seat.displayName,
        currentMemory,
        currentUser,
        transcriptExcerpt: transcript,
        untrustedInput: taint.untrustedInput,
      })

      let rawOutput = ''
      try {
        rawOutput = await consolidateSessionMemory({
          llm,
          route: { provider, model, maxTokens: 1024 },
          prompt,
          timeoutMs,
        })
      } catch (err) {
        this.log.warn(
          `background memory consolidation failed (seat=${seat.id}, session=${sid}): ${err instanceof Error ? err.message : String(err)}`,
        )
        return EMPTY_CONSOLIDATION
      }

      if (rawOutput.trim() === '') return EMPTY_CONSOLIDATION

      let applied: ReturnType<typeof parseAndApplyConsolidation> = {
        nextMemory: currentMemory,
        appliedCount: 0,
        skippedCount: 0,
        validJson: false,
        degraded: true,
        newConflicts: [],
        pendingDrafts: [],
      }

      // Re-read and merge inside shared brain write lock to close TOCTOU overwrite race (BUG-258).
      const persistWork = this.host.writeQueue.run('brain:all', async () => {
        const freshRead = readBoundedBrainFile(this.host.dataDir, memoryRel)
        if (freshRead.kind !== 'ok' && freshRead.kind !== 'absent') {
          throw new CabinetDomainError(
            'CONFLICT',
            409,
            `${memoryRel} is ${freshRead.kind}; refusing background consolidation overwrite (${describeFailure(freshRead) ?? 'unreadable'}).`,
          )
        }
        const freshMemory = freshRead.kind === 'absent' ? '' : freshRead.value
        applied = parseAndApplyConsolidation({
          rawOutput,
          currentMemory: freshMemory,
          untrustedInput: taint.untrustedInput,
          targetFile: memoryRel,
          sessionId: sid,
        })
        if (applied.appliedCount > 0 && applied.nextMemory !== freshMemory) {
          const facade = this.ctx.get('cabinetMemoryWrites')
          if (facade !== undefined) {
            // Background consolidation goes through the write facade so it gets a pre-edit snapshot
            // and a line-level Undo record instead of an untracked whole-file write.
            const tracked = await facade.applyOperation({
              canonicalKey: memoryRel,
              sourceKind: 'manual_edit',
              operation: 'append',
              precomputedNextText: applied.nextMemory,
              summary: `${memoryRel}: consolidated ${applied.appliedCount} item(s)`,
              lockHeld: true,
            })
            if (!tracked.ok) {
              throw new CabinetDomainError(
                'CONFLICT',
                tracked.status === 422 ? 422 : 409,
                `refusing background consolidation write to ${memoryRel}: ${tracked.error}`,
              )
            }
          } else {
            const written = await writeBoundedBrainFile(this.host.dataDir, memoryRel, applied.nextMemory)
            if (written.kind !== 'ok') {
              throw new CabinetDomainError(
                'CONFLICT',
                409,
                `refusing background consolidation write to ${memoryRel}: ${describeFailure(written) ?? written.kind}`,
              )
            }
          }
          if (facade === undefined) {
            this.host.recordMemoryChange(`${memoryRel}: consolidated ${applied.appliedCount} item(s)`, { seatId: seat.id })
          }
        }
        if (applied.newConflicts.length > 0) {
          const loaded = loadConflicts(this.host.dataDir)
          if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
            this.log.warn(`conflicts.json is ${loaded.kind}; skipping background consolidation conflict write`)
          } else {
            let queue = readValueOrAbsent(loaded, [])
            for (const c of applied.newConflicts) {
              queue = enqueueConflict(queue, c)
              appendIfcAuditEntry(this.host.dataDir, {
                timestamp: new Date().toISOString(),
                kind: 'memory-conflict',
                seatId: seat.id,
                sessionId: sid,
                toolName: 'memory_consolidate',
                outcome: 'frozen',
                detail: `Frozen conflict on ${c.targetFile}: "${c.existingClaim.slice(0, 80)}" vs "${c.proposedClaim.slice(0, 80)}"`,
              })
            }
            saveConflicts(this.host.dataDir, queue)
          }
        }
        if (applied.pendingDrafts.length > 0) {
          const lines = applied.pendingDrafts.map(d =>
            `- [${new Date().toISOString()}] (${d.op}, importance<=${d.importance}, untrusted-quarantine) ${d.text}`,
          )
          const quarantineErrors: string[] = []
          const wroteDraft = appendQuarantineDrafts(this.host.dataDir, seat.id, lines, (err, draftPath) => {
            const msg = err instanceof Error ? err.message : String(err)
            quarantineErrors.push(msg)
            this.log.warn(`quarantine draft append failed for ${draftPath}: ${msg}`)
          })
          if (!wroteDraft && quarantineErrors.length === 0) {
            this.log.warn(`quarantine draft append refused for seat=${seat.id} (boundary check failed or path not writable)`)
          }

          // Surface safe user-originated untrusted append/rewrite candidates for shared brain files
          // (`USER.md` / `shared/MEMORY.md`) as 1-click pending proposals instead of burying them.
          // Never invert a `delete` op or leak seat-private `advisors/<seat>/MEMORY.md` drafts into
          // `shared/MEMORY.md` (BUG-194).
          const loadedProps = loadMemoryProposals(this.host.dataDir)
          if (loadedProps.kind !== 'ok' && loadedProps.kind !== 'absent') {
            // Fail loud instead of silently skipping the pending-draft surfacing: a corrupt
            // ledger must not look like a successful consolidation with zero new proposals.
            throw new CabinetDomainError(
              'CONFLICT',
              409,
              `memory-proposals.json is ${loadedProps.kind}; refusing background consolidation so pending drafts are not silently dropped.`,
            )
          }
          const nextProps = [...readValueOrAbsent(loadedProps, [])]
          let addedProposal = false
          for (const d of applied.pendingDrafts) {
            if (d.op === 'delete') continue
            if (d.targetFile !== 'USER.md' && d.targetFile !== 'shared/MEMORY.md') continue
            const norm = normalizeMemoryBullet(d.text, { untrustedContext: true })
            if (!norm.ok) continue
            if (nextProps.some(p => p.status === 'pending' && p.targetFile === d.targetFile && p.bullet === norm.bullet)) continue
            nextProps.push(createMemoryProposal({
              targetFile: d.targetFile,
              bullet: norm.bullet,
              origin: 'reflection',
              untrustedContext: true,
              status: 'pending',
              sessionId: sid,
            }))
            addedProposal = true
          }
          if (addedProposal) saveMemoryProposals(this.host.dataDir, nextProps)
        }
        if (this.isActive() && (applied.appliedCount > 0 || applied.newConflicts.length > 0)) {
          recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
            op: applied.newConflicts.length > 0 ? 'conflict' : 'consolidate',
            targetFile: memoryRel,
            rev: this.host.getMemoryRevision(),
            count: applied.appliedCount + applied.newConflicts.length,
          }, { logger: this.log })
        }
      })
      this.host.trackDiskWrite(persistWork)
      await persistWork
      // BUG-765: only a valid-JSON consolidation advances the watermark; a garbage/degraded
      // output must remain retryable (BUG-731's own definition: valid JSON before advancing).
      if (applied.validJson) this.lastReflectedCount.set(sid, seq)
      return {
        validJson: applied.validJson,
        degraded: applied.degraded,
        appliedCount: applied.appliedCount,
        conflictCount: applied.newConflicts.length,
        pendingDraftsCount: applied.pendingDrafts.length,
      }
    } finally {
      this.consolidatingSids.delete(sid)
    }
  }

  /**
   * Release timers for a disposed agent without initiating new LLM calls.
   * @param sessionId - Disposed session identifier.
   */
  clearSession(sessionId: string): void {
    this.clearIdleTimer(sessionId)
  }

  /** Cancel all pending timers and clear in-flight tracking on plugin teardown. */
  dispose(): void {
    for (const timer of this.idleTimers.values()) clearTimeout(timer)
    this.idleTimers.clear()
    this.consolidatingSids.clear()
  }
}
