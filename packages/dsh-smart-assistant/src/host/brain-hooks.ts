/**
 * Host-level file-brain hooks (`installBrainHooks`):
 * - Declares v4 `MessageSourceMap` entries intersecting `& ContextFormed` (Gate 2).
 * - Registers `ctx.systemPrompt.section` with per-session frozen Hot Memory snapshot (B8 Prompt
 *   Cache preservation) and skips subagents (`origin === 'subagent'`, B6).
 * - V3 Live Memory:
 *     1. Controlled `remember_preference` tool on the declarative `primary` seat: clean turns apply
 *        atomically to `USER.md` / `shared/MEMORY.md` with 1-click revert receipt; untrusted turns
 *        queue a `pending` proposal for 1-click UI confirmation (never silent overwrite, never lost
 *        in invisible drafts; prompt-injection patterns hard-rejected).
 *     2. B8-safe incremental delta injection via `agent/pre-step` (`系统通知` inject, <= 400
 *        chars) whenever `memoryRev` advances, without mutating the frozen system prompt prefix.
 *     3. Active-state-only tool-less background consolidation restricted to direct human
 *        `user/message` (`source.kind === 'user'`) utterances so external/assistant text never
 *        poisons memory; untrusted reflection candidates surface as pending proposals.
 *
 * @module dsh-smart-assistant/host/brain-hooks
 */
import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createSystemMessage, createUserMessage, type ContextFormed } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  appendIfcAuditEntry,
  applyMemoryBullet,
  applyMemoryOperation,
  asRelativePath,
  buildFrozenPromptSnapshot,
  buildReflectionPrompt,
  composeMemoryBullet,
  describeFailure,
  readValueOrAbsent,
  ensureWorkspaceDirectory,
  sanitizeProvenance,
  createMemoryProposal,
  DISPATCH_RESULT_SOURCE_KIND,
  findConflictingLine,
  findReplacementTargetLine,
  enqueueConflict,
  isKnownSeedPlaceholderLine,
  loadConflicts,
  loadMemoryProposals,
  MEMORY_NOTICE_SOURCE_KIND,
  normalizeMemoryBullet,
  openExistingBoundaryOrAbsent,
  SafeBoundaryFs,
  type ReadResult,
  parseAndApplyConsolidation,
  resolvePrimarySeat,
  saveConflicts,
  saveMemoryProposals,
  validateProvenanceSafety,
  type MemoryProposalOrigin,
  type MemoryProposalTarget,
  type SeatSpec,
} from '../core/index.ts'
import { appendQuarantineDrafts } from './host-fs-gateway.ts'
import { cabinetLogger, recordCabinetTrace } from './observability.ts'
import { CabinetDomainError } from './roster-shared.ts'
import type { CabinetHostService } from './service.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** Budget or memory consolidation notice attached to a turn. */
    [MEMORY_NOTICE_SOURCE_KIND]: { readonly kind: typeof MEMORY_NOTICE_SOURCE_KIND } & ContextFormed
    /** Single-hop cross-seat consultation envelope delivered via `cabinet_ask`. */
    'cabinet-consult': {
      readonly kind: 'cabinet-consult'
      readonly dispatchId: string
      readonly fromSeatId: string
    } & ContextFormed
    /** Coalesced async dispatch completion or approval notice delivered back to the primary seat. */
    [DISPATCH_RESULT_SOURCE_KIND]: {
      readonly kind: typeof DISPATCH_RESULT_SOURCE_KIND
      readonly dispatchIds: readonly string[]
    } & ContextFormed
  }
}

export interface ConsolidationRunResult {
  readonly validJson: boolean
  readonly degraded: boolean
  readonly appliedCount: number
  readonly conflictCount: number
  readonly pendingDraftsCount: number
}

/** Host-managed handle for long-term memory consolidation and brain-tool synchronization. */
export interface BrainHooksHandle {
  /** Explicitly consolidate a session's recent transcript before 6-step rotation archives it. */
  consolidateSessionNow: (agent: Agent, seat?: SeatSpec, timeoutMs?: number) => Promise<ConsolidationRunResult>
  /** Reconcile `remember_preference` tool and pre-step delta hook across live root agents. */
  syncBrainTools?: () => void
}

const IDLE_DEBOUNCE_MS = 45_000
const MIN_EVENTS_FOR_REFLECTION = 4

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

function readBoundedBrainFile(dataDir: string, relPath: string): ReadResult<string> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return rel
  return opened.value.readText(rel.value)
}

async function writeBoundedBrainFile(dataDir: string, relPath: string, content: string): Promise<ReadResult<void>> {
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') return ensured
  const opened = SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') return rel
  return opened.value.writeText(rel.value, content)
}

export function installBrainHooks(ctx: Context, host: CabinetHostService): BrainHooksHandle {
  const log = cabinetLogger(ctx, 'brain')
  const idleTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const lastReflectedCount = new Map<string, number>()
  const consolidatingSids = new Set<string>()
  const rememberDisposers = new Map<string, () => void>()
  const preStepDisposers = new Map<string, () => void>()
  let active = true
  const isActive = (): boolean => active && ctx.fiber.uid !== null

  const clearIdleTimer = (sessionId: string): void => {
    const timer = idleTimers.get(sessionId)
    if (timer !== undefined) {
      clearTimeout(timer)
      idleTimers.delete(sessionId)
    }
  }

  const bindPreStepDelta = (agent: Agent): void => {
    const sid = String(agent.id)
    if (preStepDisposers.has(sid)) return
    // BUG-444: allow V5 pre-bound specialist subagents (`cabinet_ask`) to receive subsequent B8 deltas,
    // while keeping anonymous/plain subagents out of delta injection.
    // Stage 2 Ring-2 circuit breaker still guards ALL live agents including unbound subagents (S2).
    const isSubagent = agent.session.header.origin === 'subagent'
    const allowDeltaInjection = !isSubagent || host.getSubagentSeatBinding(sid) !== undefined
    if (typeof agent.ctx.on !== 'function') return
    if (isSubagent && allowDeltaInjection) {
      // Seed baseline rev on first bind so Turn 1 never duplicates deltas already baked into the fresh frozen snapshot.
      host.initSessionMemoryRev(sid)
    }

    const dispose = agent.ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      if (decision.kind !== 'enter' || payload.signal.aborted) return decision
      // Skip empty step proposals (turn closes without opening a step) so one-shot intent isn't lost.
      if (decision.messages.length === 0 && (payload.step === 1 || payload.messages.length > 0)) return decision

      const breakerPre = host.circuitBreaker.evaluatePreStep(sid, payload.step, payload.turn)
      if (breakerPre.action === 'stage2-reject') {
        recordCabinetTrace(agent.session, 'plugin:cabinet/circuit-breaker', {
          stage: 'stage2_reject',
          code: breakerPre.code,
          step: breakerPre.step,
          reason: breakerPre.reason.slice(0, 200),
        }, { logger: log })
        log.warn(`circuit-breaker stage2_reject session=${sid} step=${breakerPre.step} code=${breakerPre.code}: ${breakerPre.reason}`)
        return { kind: 'reject' }
      }

      if (!allowDeltaInjection) return decision
      const extra: ReturnType<typeof createUserMessage>[] = []
      const seat = host.resolveEffectiveSeat(agent)
      const delta = host.consumeMemoryDeltaForSession(sid, seat.id)
      if (delta !== undefined) {
        recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
          op: 'delta_inject',
          rev: host.getMemoryRevision(),
          chars: delta.length,
        }, { logger: log })
        extra.push(createUserMessage({
          content: [{ type: 'text', text: delta }],
          source: {
            kind: MEMORY_NOTICE_SOURCE_KIND,
            form: 'notice',
            summary: '长期记忆更新同步',
          },
        }))
      }
      // BUG-392 / BUG-418: `agent/pre-step` fires BEFORE the loop commits `payload.messages` to
      // the session event log. Gate turn guidance strictly on `pendingHuman.length > 0` so Step 2+ and
      // background callbacks never steal one-shot `delegateSeatId`, key dedup by pending message id,
      // and roll back if the step aborts before committing `user/message`.
      const pendingHuman = payload.messages.filter(m => m.source.kind === 'user')
      if (pendingHuman.length > 0) {
        const msgIds = pendingHuman
          .map((m) => {
            const id = (m as { readonly id?: unknown }).id
            return typeof id === 'string' ? id : ''
          })
          .filter(Boolean)
        const derived = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
        const ownUserCount = derived.filter(m => m.role === 'user' && m.source.kind === 'user').length
        const turnKey = msgIds.length > 0
          ? `user-msg:${msgIds.join(',')}`
          : `user-turn:${String(ownUserCount + pendingHuman.length)}`
        const guidance = host.consumeTurnGuidance(sid, turnKey, {
          signal: payload.signal,
          isCommitted: () => {
            if (msgIds.length === 0) return false
            const current = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
            return current.some(m => m.role === 'user' && msgIds.includes(String(m.id)))
          },
        })
        if (guidance !== undefined) {
          extra.push(createUserMessage({
            content: [{ type: 'text', text: guidance }],
            source: {
              kind: MEMORY_NOTICE_SOURCE_KIND,
              form: 'notice',
              summary: '本轮思考深度与幕僚协作偏好',
            },
          }))
        }
      }
      if (extra.length === 0) return decision
      return { ...decision, messages: [...decision.messages, ...extra] }
    })
    preStepDisposers.set(sid, dispose)
  }

  const bindRememberTool = (agent: Agent): void => {
    const sid = String(agent.id)
    if (rememberDisposers.has(sid)) return
    if (agent.session.header.origin === 'subagent') return
    if (typeof agent.ctx.tools.register !== 'function') return

    const seat = host.resolveEffectiveSeat(agent)
    const primarySeat = resolvePrimarySeat(host.getManifest())
    if (seat.disabled === true || primarySeat === undefined || seat.id !== primarySeat.id) return

    const dispose = agent.ctx.tools.register(defineTool({
      name: 'remember_preference',
      description: 'ALWAYS use this tool instead of fs edit/write when saving or updating standing preferences or durable facts in USER.md or shared/MEMORY.md (direct fs edit/write on those files is blocked to avoid workspace sandbox escalation). Provenance must stay honest: pass `sourceQuote` with the principal\'s VERBATIM words when they exist, and put anything YOU generalised into `synthesis` — a memory with no verbatim quote is recorded as assistant synthesis, never as an explicit user statement. An existing bullet with the same heading is never silently overwritten: the tool freezes a conflict for the principal to choose. Supports clean in-place supersede via optional `replaces`. In clean sessions it applies immediately; in web-tainted sessions it queues a 1-click confirmation banner above the composer.',
      parameters: {
        bullet: { type: 'string', required: true, description: 'Concise single-line preference or standing fact (<= 220 chars). To supersede an existing bold-labeled bullet cleanly, start with the same label (e.g. `**沟通偏好**：...`) or pass `replaces`.' },
        targetFile: { type: 'string', description: 'Either "USER.md" (default, principal habits/preferences) or "shared/MEMORY.md" (standing facts/policies).' },
        replaces: { type: 'string', description: 'Optional heading or phrase from an existing bullet line to replace in-place instead of appending a duplicate.' },
        sourceQuote: { type: 'string', description: 'The principal\'s verbatim words this memory rests on (copy the actual sentence; never paraphrase). Omit when the principal never said it directly.' },
        synthesis: { type: 'string', description: 'Anything you inferred beyond the verbatim quote — scope, rules, trade-offs you added. Required when the rule is your generalisation.' },
        scope: { type: 'string', description: 'Where this rule applies, e.g. 研发团队预算 or 对外沟通.' },
        confidence: { type: 'number', description: 'Confidence 0–1 that this is a durable standing rule rather than a one-off mood.' },
        reviewTrigger: { type: 'string', description: 'When this should be re-examined (e.g. 下季度预算复核时). Required for assumption-like memories.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', required: true },
            proposalId: { type: 'string' },
            opId: { type: 'string' },
            targetFile: { type: 'string' },
            bullet: { type: 'string' },
            replaced: { type: 'boolean' },
            reason: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.status === 'applied'
            ? `[remember_preference ${value.replaced === true ? 'updated' : 'applied'} | ${value.targetFile}] ${value.bullet}`
            : value.status === 'already_present'
              ? `[remember_preference already_present | ${value.targetFile}] ${value.bullet}`
              : value.status === 'pending_confirmation'
                ? `[remember_preference pending_confirmation | ${value.targetFile}] ${value.bullet} — ${value.reason ?? ''}`
                : value.status === 'conflict_queued'
                  ? `[remember_preference conflict_queued | ${value.targetFile}] ${value.bullet} — ${value.reason ?? ''}`
                  : `[remember_preference rejected] ${value.reason ?? 'Invalid memory bullet.'}`,
        }],
      },
      execute: async ({ bullet, targetFile, replaces, sourceQuote, synthesis, scope, confidence, reviewTrigger }) => {
        if (targetFile !== undefined && targetFile !== 'USER.md' && targetFile !== 'shared/MEMORY.md') {
          return {
            status: 'rejected',
            targetFile: 'USER.md',
            bullet: typeof bullet === 'string' ? bullet : '',
            reason: 'targetFile must be "USER.md" or "shared/MEMORY.md".',
          }
        }
        const target: MemoryProposalTarget = targetFile === 'shared/MEMORY.md' ? 'shared/MEMORY.md' : 'USER.md'
        const quote = typeof sourceQuote === 'string' ? sourceQuote.trim() : ''
        const derived = typeof synthesis === 'string' ? synthesis.trim() : ''
        // BUG-112: only verbatim principal words may claim `user-explicit`; anything generalised
        // by the assistant is recorded as synthesis and cannot masquerade as the principal's words.
        const origin: MemoryProposalOrigin = quote !== '' && derived === '' ? 'user-explicit' : 'model-synthesis'
        const composed = composeMemoryBullet({
          bullet,
          ...(quote !== '' ? { sourceQuote: quote } : {}),
          ...(derived !== '' ? { synthesis: derived } : {}),
        })
        const rawProvenance = {
          ...(quote !== '' ? { sourceQuote: quote } : {}),
          ...(derived !== '' ? { synthesis: derived } : {}),
          ...(typeof scope === 'string' ? { scope } : {}),
          ...(typeof reviewTrigger === 'string' ? { reviewTrigger } : {}),
        }
        const replaceHint = typeof replaces === 'string' && replaces.trim() !== '' ? replaces.trim() : undefined

        // BUG-375: serialize read-modify-write under `brain:all` and validate provenance against
        // prompt-injection / untrusted URLs before persisting.
        return host.withBrainWriteLock('brain:all', async () => {
          const taint = host.effectiveSessionTaint(sid)
          const norm = normalizeMemoryBullet(composed, { untrustedContext: taint.untrustedInput })
          const rejectReason = !norm.ok
            ? norm.error
            : validateProvenanceSafety(rawProvenance, { untrustedContext: taint.untrustedInput })
          if (!norm.ok || rejectReason !== undefined) {
            const reason = rejectReason ?? 'Invalid memory bullet.'
            recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
              op: 'reject',
              targetFile: target,
              reason: reason.slice(0, 160),
            }, { logger: log })
            log.warn(`remember_preference rejected target=${target}: ${reason}`)
            return { status: 'rejected', targetFile: target, reason }
          }

          const loaded = loadMemoryProposals(host.dataDir)
          // BUG-907: never treat a corrupt/unreadable/escaped proposals ledger as empty before writing.
          if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
            return {
              status: 'rejected' as const,
              targetFile: target,
              reason: `memory-proposals.json is ${loaded.kind}; refusing to overwrite`,
            }
          }
          const existingList = [...readValueOrAbsent(loaded, [])]

          // BUG-158/375: provenance reaches disk only through the bounded safety-checked sanitizer.
          const provenance = {
            ...sanitizeProvenance(rawProvenance, { untrustedContext: taint.untrustedInput }),
            ...(typeof confidence === 'number' && Number.isFinite(confidence) ? { confidence } : {}),
          }

          const currentRead = readBoundedBrainFile(host.dataDir, target)
          if (currentRead.kind !== 'ok' && currentRead.kind !== 'absent') {
            return {
              status: 'rejected' as const,
              targetFile: target,
              reason: describeFailure(currentRead) ?? `${target} is ${currentRead.kind}; refusing to overwrite`,
            }
          }
          const currentText = currentRead.kind === 'absent' ? '' : currentRead.value
          // BUG-112 / BUG-421 / BUG-646: check same-heading conflict BEFORE untrusted queuing so web-tainted
          // proposals or pins can never silently overwrite a standing rule via 1-click confirmation (even with `replaces`).
          const conflicting = replaceHint === undefined
            ? findConflictingLine(currentText, norm.bullet)
            : (taint.untrustedInput ? findReplacementTargetLine(currentText, norm.bullet, replaceHint) : undefined)
          if (conflicting !== undefined) {
            const loadedConflicts = loadConflicts(host.dataDir)
            if (loadedConflicts.kind !== 'ok' && loadedConflicts.kind !== 'absent') {
              return {
                status: 'rejected' as const,
                targetFile: target,
                reason: `conflicts.json is ${loadedConflicts.kind}; refusing to overwrite`,
              }
            }
            const conflictList = readValueOrAbsent(loadedConflicts, [])
            const queued = enqueueConflict(conflictList, {
              targetFile: target,
              existingClaim: conflicting,
              proposedClaim: norm.bullet,
              sourceSessionId: sid,
              untrusted: taint.untrustedInput,
            })
            saveConflicts(host.dataDir, queued)
            const conflictId = queued[queued.length - 1]?.id
            recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
              op: 'conflict',
              targetFile: target,
              reason: taint.untrustedInput ? 'untrusted_same_heading_conflict' : 'same_heading_conflict',
            }, { logger: log })
            return {
              status: 'conflict_queued',
              targetFile: target,
              bullet: norm.bullet,
              ...(conflictId !== undefined ? { proposalId: conflictId } : {}),
              reason: 'An existing standing rule with the same label differs; frozen for your decision in the memory panel instead of overwriting it.',
            }
          }

          const queuePendingConfirmation = (
            kind: 'untrusted_context' | 'confidential_context',
            message: string,
          ) => {
            const proposal = createMemoryProposal({
              targetFile: target,
              bullet: norm.bullet,
              origin,
              // BUG-956 parity: preserve BOTH taint flags on dual-taint sessions so confirming
              // with only confirmUntrusted cannot bypass confirm_confidential_required.
              untrustedContext: taint.untrustedInput,
              ...(taint.confidentialRead ? { confidentialContext: true } : {}),
              attention: 'decision',
              status: 'pending',
              sessionId: sid,
              sourceKind: 'user_chat',
              ...provenance,
              ...(replaceHint !== undefined ? { replaces: replaceHint } : {}),
            })
            saveMemoryProposals(host.dataDir, [...existingList, proposal])
            recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
              op: 'pending',
              targetFile: target,
              reason: kind,
            }, { logger: log })
            return {
              status: 'pending_confirmation',
              proposalId: proposal.id,
              targetFile: target,
              bullet: norm.bullet,
              reason: message,
            }
          }
          if (taint.untrustedInput) {
            return queuePendingConfirmation(
              'untrusted_context',
              'This session has read external web content; queued as a 1-click confirmation banner above the composer.',
            )
          }
          // BUG-680: confidentialRead sessions must not auto-write a shared memory (and then
          // broadcast a seat-less delta to cabinet-external). Queue a principal confirmation.
          if (taint.confidentialRead) {
            return queuePendingConfirmation(
              'confidential_context',
              'This session has read confidential material; queued for principal confirmation before writing a shared memory.',
            )
          }
          const facade = ctx.get('cabinetMemoryWrites')
          const rejectRemember = (reason: string) => {
            recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
              op: 'reject',
              targetFile: target,
              reason: reason.slice(0, 160),
            }, { logger: log })
            log.warn(`remember_preference apply rejected target=${target}: ${reason}`)
            return { status: 'rejected' as const, targetFile: target, reason }
          }
          let normalizedBullet = norm.bullet
          let replacedLine: string | undefined
          let applyOpId: string | undefined

          if (facade !== undefined) {
            const applied = await facade.applyOperation({
              canonicalKey: target,
              sourceKind: 'manual_edit',
              operation: 'append',
              bullet: norm.bullet,
              ...(replaceHint !== undefined ? { replaces: replaceHint } : {}),
              untrustedContext: false,
              summary: `${target}: ${norm.bullet}`,
              lockHeld: true,
            })
            if (!applied.ok) return rejectRemember(applied.error)
            if (!applied.changed || applied.record === undefined) {
              // BUG-908: do not record a bogus `applied` proposal when the line already existed.
              return {
                status: 'already_present' as const,
                targetFile: target,
                bullet: applied.normalizedBullet ?? norm.bullet,
                replaced: false,
              }
            }
            normalizedBullet = applied.normalizedBullet ?? norm.bullet
            replacedLine = applied.replacedLine
            applyOpId = applied.record.opId
          } else {
            const applied = applyMemoryBullet(currentText, norm.bullet, target, {
              ...(replaceHint !== undefined ? { replaces: replaceHint } : {}),
            })
            if (!applied.ok) return rejectRemember(applied.error)
            if (applied.alreadyPresent) {
              // BUG-908: do not record a bogus `applied` proposal when the line already existed.
              return {
                status: 'already_present',
                targetFile: target,
                bullet: applied.normalizedBullet,
                replaced: false,
              }
            }
            const written = await writeBoundedBrainFile(host.dataDir, target, applied.nextText)
            if (written.kind !== 'ok') {
              return rejectRemember(describeFailure(written) ?? `failed to write ${target}`)
            }
            host.recordMemoryChange(`${target}: ${applied.normalizedBullet}`)
            normalizedBullet = applied.normalizedBullet
            replacedLine = applied.replacedLine
          }

          const proposal = createMemoryProposal({
            targetFile: target,
            bullet: normalizedBullet,
            origin,
            untrustedContext: false,
            attention: 'decision',
            status: 'applied',
            sessionId: sid,
            sourceKind: 'user_chat',
            ...provenance,
            ...(replaceHint !== undefined ? { replaces: replaceHint } : {}),
            ...(replacedLine !== undefined ? { previousLine: replacedLine } : {}),
          })
          saveMemoryProposals(host.dataDir, [...existingList, proposal])
          if (facade !== undefined && applyOpId !== undefined) {
            facade.attachProposalIdLocked(applyOpId, proposal.id)
          }
          recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
            op: replacedLine !== undefined ? 'supersede' : 'apply',
            targetFile: target,
            rev: host.getMemoryRevision(),
          }, { logger: log })
          return {
            status: 'applied',
            proposalId: proposal.id,
            ...(applyOpId !== undefined ? { opId: applyOpId } : {}),
            targetFile: target,
            bullet: normalizedBullet,
            replaced: replacedLine !== undefined,
          }
        })
      },
    }))
    const disposeRevise = registerReviseToolForAgent(agent, sid)
    rememberDisposers.set(sid, () => {
      dispose()
      disposeRevise()
    })
  }

  function registerReviseToolForAgent(agent: Agent, sid: string): () => void {
    return agent.ctx.tools.register(defineTool({
      name: 'revise_memory',
      description: [
        'Edit or delete a single existing durable memory bullet in USER.md or shared/MEMORY.md via MemoryWriteFacade ',
        'with full undo history. When query matches multiple bullets, returns status "ambiguous" with candidates ',
        'without editing disk so you can ask the principal to confirm which one.',
      ].join(''),
      parameters: {
        action: {
          type: 'string',
          required: true,
          description: 'Either "edit" (replace one matched bullet) or "delete" (remove one matched bullet).',
        },
        query: {
          type: 'string',
          required: true,
          description: 'Keyword or phrase identifying the existing bullet line to edit or delete.',
        },
        newBullet: {
          type: 'string',
          description: 'Required when action is "edit": replacement single-line bullet text (<= 220 chars).',
        },
        targetFile: {
          type: 'string',
          description: 'Either "USER.md" (default, personal preferences) or "shared/MEMORY.md" (shared rules/facts).',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string', required: true },
            opId: { type: 'string' },
            proposalId: { type: 'string' },
            targetFile: { type: 'string' },
            previousLine: { type: 'string' },
            bullet: { type: 'string' },
            candidates: { type: 'array', items: { type: 'string' } },
            reason: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.status === 'applied'
            ? `[revise_memory applied | ${value.targetFile}] ${value.bullet ?? value.previousLine ?? ''}`
            : value.status === 'ambiguous'
              ? `[revise_memory ambiguous | ${value.targetFile}] ${(value.candidates ?? []).join(' ; ')}`
              : `[revise_memory ${value.status}] ${value.reason ?? ''}`,
        }],
      },
      execute: async ({ action, query, newBullet, targetFile }) => {
        if (targetFile !== undefined && targetFile !== 'USER.md' && targetFile !== 'shared/MEMORY.md') {
          return {
            status: 'rejected',
            targetFile: 'USER.md',
            reason: 'targetFile must be "USER.md" or "shared/MEMORY.md".',
          }
        }
        const target: MemoryProposalTarget = targetFile === 'shared/MEMORY.md' ? 'shared/MEMORY.md' : 'USER.md'
        const act = action === 'delete' ? 'delete' : action === 'edit' ? 'edit' : undefined
        const needle = typeof query === 'string' ? query.trim() : ''
        if (act === undefined) {
          return { status: 'rejected', targetFile: target, reason: 'action must be "edit" or "delete".' }
        }
        if (needle === '') {
          return { status: 'rejected', targetFile: target, reason: 'query is required.' }
        }

        return host.withBrainWriteLock('brain:all', async () => {
          const taint = host.effectiveSessionTaint(sid)
          if (taint.untrustedInput) {
            return {
              status: 'rejected',
              targetFile: target,
              reason: 'Untrusted session cannot revise or delete standing memories; ask the principal to update it in the Memory panel.',
            }
          }
          // BUG-680: same unresolved-leak hazard as remember_preference for confidentialRead.
          if (taint.confidentialRead) {
            return {
              status: 'rejected',
              targetFile: target,
              reason: 'Confidential-tainted session cannot revise or delete standing memories; ask the principal to update it in the Memory panel.',
            }
          }

          let cleanNewBullet: string | undefined
          if (act === 'edit') {
            const norm = normalizeMemoryBullet(typeof newBullet === 'string' ? newBullet : '', { untrustedContext: false })
            if (!norm.ok) return { status: 'rejected', targetFile: target, reason: norm.error }
            cleanNewBullet = norm.bullet
          }

          const currentRead = readBoundedBrainFile(host.dataDir, target)
          if (currentRead.kind !== 'ok' && currentRead.kind !== 'absent') {
            return {
              status: 'rejected',
              targetFile: target,
              reason: describeFailure(currentRead) ?? `${target} is ${currentRead.kind}; refusing to revise`,
            }
          }
          const currentText = currentRead.kind === 'absent' ? '' : currentRead.value
          const candidates = currentText
            .split(/\r?\n/u)
            .map(l => l.trim())
            .filter(l => /^\s*[-*•]\s+/u.test(l) && !isKnownSeedPlaceholderLine(l) && l.toLowerCase().includes(needle.toLowerCase()))

          if (candidates.length === 0) {
            return { status: 'not_found', targetFile: target, reason: `No memory bullet matching "${needle}" in ${target}.` }
          }
          if (candidates.length > 1) {
            return {
              status: 'ambiguous',
              targetFile: target,
              candidates,
              reason: `Multiple bullets match "${needle}"; ask the principal which one to update or delete.`,
            }
          }

          const matchedLine = candidates[0]
          if (matchedLine === undefined) {
            return { status: 'not_found', targetFile: target, reason: 'No matching bullet found.' }
          }

          const facade = ctx.get('cabinetMemoryWrites')
          let opId: string | undefined
          let normalized = cleanNewBullet
          let proposalId: string | undefined
          if (act === 'edit') {
            const loaded = loadMemoryProposals(host.dataDir)
            if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
              return { status: 'rejected', targetFile: target, reason: `memory-proposals.json is ${loaded.kind}; refusing to overwrite` }
            }
          }
          if (facade !== undefined) {
            const applied = await facade.applyOperation({
              canonicalKey: target,
              sourceKind: 'manual_edit',
              operation: act === 'edit' ? 'rewrite' : 'delete',
              targetLines: [matchedLine],
              ...(cleanNewBullet !== undefined ? { bullet: cleanNewBullet } : {}),
              untrustedContext: false,
              summary: `${target}: revise ${act}`,
              lockHeld: true,
            })
            if (!applied.ok) return { status: 'rejected', targetFile: target, reason: applied.error }
            if (!applied.changed || applied.record === undefined) {
              const noopBullet = applied.normalizedBullet ?? cleanNewBullet
              return {
                status: 'already_present',
                targetFile: target,
                ...(noopBullet !== undefined ? { bullet: noopBullet } : {}),
              }
            }
            opId = applied.record.opId
            normalized = applied.normalizedBullet ?? cleanNewBullet
          } else {
            const res = applyMemoryOperation(currentText, {
              operation: act === 'edit' ? 'rewrite' : 'delete',
              targetLines: [matchedLine],
              ...(cleanNewBullet !== undefined ? { bullet: cleanNewBullet } : {}),
            }, target)
            if (!res.ok) return { status: 'rejected', targetFile: target, reason: res.error }
            const written = await writeBoundedBrainFile(host.dataDir, target, res.nextText)
            if (written.kind !== 'ok') {
              return { status: 'rejected', targetFile: target, reason: describeFailure(written) ?? `failed to write ${target}` }
            }
            host.recordMemoryChange(`${target}: revise ${act}`)
            normalized = res.normalizedBullet ?? cleanNewBullet
          }

          if (act === 'edit' && normalized !== undefined) {
            const nowIso = new Date().toISOString()
            const loaded = loadMemoryProposals(host.dataDir)
            if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
              return { status: 'rejected', targetFile: target, reason: `memory-proposals.json is ${loaded.kind}; refusing to overwrite` }
            }
            const existingList = [...readValueOrAbsent(loaded, [])]
            const proposal = createMemoryProposal({
              targetFile: target,
              bullet: normalized,
              // BUG-1022: `newBullet` is authored by the model through this tool, not a verbatim
              // principal quote, so it must not claim `user-explicit` (and pass the cross-matter
              // sleep escalation gate). Record the rewritten rule as model synthesis instead.
              origin: 'model-synthesis',
              untrustedContext: false,
              attention: 'decision',
              status: 'applied',
              sessionId: sid,
              sourceKind: 'manual_edit',
              synthesis: normalized,
              editedAt: nowIso,
              nowIso,
              previousLine: matchedLine,
            })
            saveMemoryProposals(host.dataDir, [...existingList, proposal])
            proposalId = proposal.id
            if (facade !== undefined && opId !== undefined) {
              facade.attachProposalIdLocked(opId, proposal.id)
            }
          }

          recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
            op: `revise-${act}`,
            targetFile: target,
            rev: host.getMemoryRevision(),
          }, { logger: log })
          return {
            status: 'applied',
            ...(opId !== undefined ? { opId } : {}),
            ...(proposalId !== undefined ? { proposalId } : {}),
            targetFile: target,
            previousLine: matchedLine,
            ...(normalized !== undefined ? { bullet: normalized } : {}),
          }
        })
      },
    }))
  }

  const syncBrainTools = (): void => {
    const primaryId = resolvePrimarySeat(host.getManifest())?.id
    for (const agent of ctx.agents.list()) {
      const sid = String(agent.id)
      if (agent.session.header.origin === 'subagent') continue
      bindPreStepDelta(agent)
      const seat = host.resolveEffectiveSeat(agent)
      const shouldHave = primaryId !== undefined && seat.id === primaryId && seat.disabled !== true
      if (!shouldHave) {
        rememberDisposers.get(sid)?.()
        rememberDisposers.delete(sid)
      } else if (!rememberDisposers.has(sid)) {
        bindRememberTool(agent)
      }
    }
  }

  syncBrainTools()
  ctx.on('agent/created', ({ agent }) => {
    if (!isActive()) return
    bindPreStepDelta(agent)
    bindRememberTool(agent)
  })

  // 1. Prompt-cache-friendly frozen Hot Memory system prompt section (B6 + B8)
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'cabinet:brain',
    order: 150,
    interpolate: false,
    text: (assembleCtx) => {
      const agent = assembleCtx.agent
      if (agent === undefined) return ''
      const sid = String(agent.id)
      // B6: Generic model-spawned subagents skip advisor persona & long-term memory injection,
      // while V5 Host-bound specialist subagents (`cabinet_ask`) MUST receive their bound seat's
      // SOUL.md / MEMORY.md / USER.md so they act identically to that specialist seat.
      if (agent.session.header.origin === 'subagent' && host.getSubagentSeatBinding(sid) === undefined) {
        return ''
      }
      const seat = host.resolveEffectiveSeat(agent)
      const sessionRole = host.classifySessionRole(agent)
      const { lobbyTriageGuidance } = host.getPackOrganization()
      return host.getOrFreezeSnapshot(sid, seat.id, () =>
        buildFrozenPromptSnapshot({
          dataDir: host.dataDir,
          deskDir: host.deskDir,
          seat,
          sessionRole,
          peers: host.getManifest().seats,
          knowledgeCollections: host.resolveSeatKnowledge(seat, false),
          ...(lobbyTriageGuidance !== undefined ? { lobbyTriageGuidance } : {}),
        }),
      )
    },
  }), 'cabinet-host.systemPromptSection')

  const EMPTY_CONSOLIDATION: ConsolidationRunResult = {
    validJson: false,
    degraded: true,
    appliedCount: 0,
    conflictCount: 0,
    pendingDraftsCount: 0,
  }

  // 1b. Refresh frozen Hot Memory snapshot cleanly when native compaction summarizes prior context
  const offCompaction = ctx.on('session/event', (session, event) => {
    const eventType: string = event.type
    if (!isActive() || eventType !== 'compaction/summary') return
    const sid = String(session.id)
    host.invalidateSessionPromptSnapshot(sid)
    recordCabinetTrace(session, 'plugin:cabinet/memory', {
      op: 'snapshot_refresh',
      rev: host.getMemoryRevision(),
      reason: 'compaction/summary',
    }, { defer: true, logger: log })
  })

  // 2. Active-state-only tool-less memory consolidation (P2-1 + B6 + B7 + B10)
  const consolidateSessionNow = async (agent: Agent, explicitSeat?: SeatSpec, timeoutMs = 30_000): Promise<ConsolidationRunResult> => {
    // Hard gate: never initiate new LLM calls if fiber is unloading or disposed!
    if (!isActive()) return EMPTY_CONSOLIDATION
    if (agent.session.header.origin === 'subagent') return EMPTY_CONSOLIDATION

    const llm = ctx.get('llm')
    const activeModel = agent.model.current()
    const provider = activeModel?.provider ?? agent.options.provider
    const model = activeModel?.model ?? agent.options.model
    if (llm === undefined || provider === undefined || model === undefined) return EMPTY_CONSOLIDATION

    const sid = String(agent.id)
    if (consolidatingSids.has(sid)) return EMPTY_CONSOLIDATION
    if (explicitSeat === undefined && host.classifySessionRole(agent) === 'ephemeral') return EMPTY_CONSOLIDATION
    clearIdleTimer(sid)
    consolidatingSids.add(sid)
    try {
      // Capture the log end before reading the snapshot: an append during the read must not
      // advance the watermark past events the transcript never saw.
      const seq = typeof agent.session.seq === 'number' ? agent.session.seq : 0
      const transcript = await extractTranscriptExcerpt(agent)
      if (transcript.trim() === '') return EMPTY_CONSOLIDATION

      // Round-2 BUG-729/731: dedupe by session seq, not by a concurrent-run flag alone. The
      // watermark only advances after a successful persist so a failed/timed-out call can retry.
      if (lastReflectedCount.get(sid) === seq) return EMPTY_CONSOLIDATION

      const seat = explicitSeat ?? host.resolveEffectiveSeat(agent)
      const memoryRel = `advisors/${seat.id}/MEMORY.md`
      const memoryRead = readBoundedBrainFile(host.dataDir, memoryRel)
      if (memoryRead.kind !== 'ok' && memoryRead.kind !== 'absent') {
        log.warn(
          `background memory consolidation aborted before LLM (${memoryRel} is ${memoryRead.kind}: ${describeFailure(memoryRead) ?? 'unreadable'})`,
        )
        return EMPTY_CONSOLIDATION
      }
      const userRead = readBoundedBrainFile(host.dataDir, 'USER.md')
      if (userRead.kind !== 'ok' && userRead.kind !== 'absent') {
        log.warn(
          `background memory consolidation aborted before LLM (USER.md is ${userRead.kind}: ${describeFailure(userRead) ?? 'unreadable'})`,
        )
        return EMPTY_CONSOLIDATION
      }
      const currentMemory = memoryRead.kind === 'absent' ? '' : memoryRead.value
      const currentUser = userRead.kind === 'absent' ? '' : userRead.value
      const taint = host.effectiveSessionTaint(sid)

      const prompt = buildReflectionPrompt({
        seatDisplayName: seat.displayName,
        currentMemory,
        currentUser,
        transcriptExcerpt: transcript,
        untrustedInput: taint.untrustedInput,
      })

      const controller = new AbortController()
      const timer = setTimeout(() => { controller.abort() }, timeoutMs)
      let rawOutput = ''
      try {
        const prepared = await llm.prepareCall({ provider, model, maxTokens: 1024 }, controller.signal)
        const stream = prepared.stream({
          ...prepared.config,
          signal: controller.signal,
          messages: [
            createSystemMessage('You are a strict JSON memory consolidator. Never call tools.'),
            createUserMessage({
              content: [{ type: 'text', text: prompt }],
              source: { kind: MEMORY_NOTICE_SOURCE_KIND, form: 'notice', summary: '后台记忆巩固输入' },
            }),
          ],
        })
        for await (const chunk of stream) {
          if (chunk.type === 'text-delta') rawOutput += chunk.text
        }
      } catch (err) {
        log.warn(
          `background memory consolidation failed (seat=${seat.id}, session=${sid}): ${err instanceof Error ? err.message : String(err)}`,
        )
        return EMPTY_CONSOLIDATION
      } finally {
        clearTimeout(timer)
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
      const persistWork = host.withBrainWriteLock('brain:all', async () => {
        const freshRead = readBoundedBrainFile(host.dataDir, memoryRel)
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
          const written = await writeBoundedBrainFile(host.dataDir, memoryRel, applied.nextMemory)
          if (written.kind !== 'ok') {
            throw new CabinetDomainError(
              'CONFLICT',
              409,
              `refusing background consolidation write to ${memoryRel}: ${describeFailure(written) ?? written.kind}`,
            )
          }
          host.recordMemoryChange(`${memoryRel}: consolidated ${applied.appliedCount} item(s)`, { seatId: seat.id })
        }
        if (applied.newConflicts.length > 0) {
          const loaded = loadConflicts(host.dataDir)
          if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
            log.warn(`conflicts.json is ${loaded.kind}; skipping background consolidation conflict write`)
          } else {
            let queue = readValueOrAbsent(loaded, [])
            for (const c of applied.newConflicts) {
              queue = enqueueConflict(queue, c)
              appendIfcAuditEntry(host.dataDir, {
                timestamp: new Date().toISOString(),
                kind: 'memory-conflict',
                seatId: seat.id,
                sessionId: sid,
                toolName: 'memory_consolidate',
                outcome: 'frozen',
                detail: `Frozen conflict on ${c.targetFile}: "${c.existingClaim.slice(0, 80)}" vs "${c.proposedClaim.slice(0, 80)}"`,
              })
            }
            saveConflicts(host.dataDir, queue)
          }
        }
        if (applied.pendingDrafts.length > 0) {
          const lines = applied.pendingDrafts.map(d =>
            `- [${new Date().toISOString()}] (${d.op}, importance<=${d.importance}, untrusted-quarantine) ${d.text}`,
          )
          const quarantineErrors: string[] = []
          const wroteDraft = appendQuarantineDrafts(host.dataDir, seat.id, lines, (err, draftPath) => {
            const msg = err instanceof Error ? err.message : String(err)
            quarantineErrors.push(msg)
            log.warn(`quarantine draft append failed for ${draftPath}: ${msg}`)
          })
          if (!wroteDraft && quarantineErrors.length === 0) {
            log.warn(`quarantine draft append refused for seat=${seat.id} (boundary check failed or path not writable)`)
          }

          // Surface safe user-originated untrusted append/rewrite candidates for shared brain files
          // (`USER.md` / `shared/MEMORY.md`) as 1-click pending proposals instead of burying them.
          // Never invert a `delete` op or leak seat-private `advisors/<seat>/MEMORY.md` drafts into
          // `shared/MEMORY.md` (BUG-194).
          const loadedProps = loadMemoryProposals(host.dataDir)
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
          if (addedProposal) saveMemoryProposals(host.dataDir, nextProps)
        }
        if (isActive() && (applied.appliedCount > 0 || applied.newConflicts.length > 0)) {
          recordCabinetTrace(agent.session, 'plugin:cabinet/memory', {
            op: applied.newConflicts.length > 0 ? 'conflict' : 'consolidate',
            targetFile: memoryRel,
            rev: host.getMemoryRevision(),
            count: applied.appliedCount + applied.newConflicts.length,
          }, { logger: log })
        }
      })
      host.trackDiskWrite(persistWork)
      await persistWork
      // BUG-765: only a valid-JSON consolidation advances the watermark; a garbage/degraded
      // output must remain retryable (BUG-731's own definition: valid JSON before advancing).
      if (applied.validJson) lastReflectedCount.set(sid, seq)
      return {
        validJson: applied.validJson,
        degraded: applied.degraded,
        appliedCount: applied.appliedCount,
        conflictCount: applied.newConflicts.length,
        pendingDraftsCount: applied.pendingDrafts.length,
      }
    } finally {
      consolidatingSids.delete(sid)
    }
  }

  // Trigger #2: idle debounce timer after a turn settles (ONLY while plugin fiber is active)
  ctx.on('agent/status', ({ agent, status }) => {
    const sid = String(agent.id)
    clearIdleTimer(sid)
    if (status !== 'idle') return
    if (!isActive()) return
    if (agent.session.header.origin === 'subagent') return

    const evCount = typeof agent.session.seq === 'number' ? agent.session.seq : 0
    const prevCount = lastReflectedCount.get(sid) ?? 0
    if (evCount - prevCount < MIN_EVENTS_FOR_REFLECTION) return

    const timer = setTimeout(() => {
      idleTimers.delete(sid)
      if (!isActive()) return
      if (agent.status !== 'idle') return
      // The watermark advances inside consolidateSessionNow after a successful persist.
      void consolidateSessionNow(agent).catch((err: unknown) => {
        log.warn(`background memory consolidation failed (session=${sid}): ${err instanceof Error ? err.message : String(err)}`)
      })
    }, IDLE_DEBOUNCE_MS)
    if (typeof timer.unref === 'function') timer.unref()
    idleTimers.set(sid, timer)
  })

  // On agent disposal: ONLY cancel timers and release snapshot cache — NEVER initiate new LLM calls!
  ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    clearIdleTimer(sid)
    rememberDisposers.delete(sid)
    preStepDisposers.delete(sid)
    host.clearSessionSnapshot(sid)
  })

  ctx.effect(() => () => {
    active = false
    offCompaction()
    for (const timer of idleTimers.values()) clearTimeout(timer)
    idleTimers.clear()
    consolidatingSids.clear()
    for (const dispose of rememberDisposers.values()) dispose()
    rememberDisposers.clear()
    for (const dispose of preStepDisposers.values()) dispose()
    preStepDisposers.clear()
  }, 'cabinet-host.brainTimers')

  return { consolidateSessionNow, syncBrainTools }
}
