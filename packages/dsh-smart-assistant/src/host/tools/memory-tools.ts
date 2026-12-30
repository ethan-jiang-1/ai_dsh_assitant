/**
 * Model-facing memory tools (`remember_preference`, `revise_memory`) bound to the primary advisor seat.
 *
 * Extracted verbatim from `brain-hooks.ts` so hook wiring stays concise while prompt text,
 * validation, conflict freezing, and taint protections remain unchanged.
 *
 * @module dsh-smart-assistant/host/tools/memory-tools
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { describeFailure, readValueOrAbsent } from '../../core/safety/index.ts'
import { applyMemoryBullet, composeMemoryBullet, createMemoryProposal, enqueueConflict, findConflictingLine, findReplacementTargetLine, loadConflicts, loadMemoryProposals, normalizeMemoryBullet, sanitizeProvenance, saveConflicts, saveMemoryProposals, validateProvenanceSafety } from '../../core/brain/index.ts'
import { applyMemoryOperation, isKnownSeedPlaceholderLine } from '../../core/dream/index.ts'
import type { MemoryProposalOrigin, MemoryProposalTarget } from '../../core/types.ts'
import { readBoundedBrainFile, writeBoundedBrainFile } from '../brain-consolidation.ts'
import { recordCabinetTrace, type SubsystemLogger } from '../observability.ts'
import type { CabinetHostService } from '../service.ts'

/** Dependencies injected into {@link bindMemoryTools}. */
export interface MemoryToolsDeps {
  readonly ctx: Context
  readonly host: CabinetHostService
  readonly log: SubsystemLogger
  readonly agent: Agent
}

function registerReviseToolForAgent(deps: MemoryToolsDeps, sid: string): () => void {
  const { ctx, host, log, agent } = deps
  return agent.ctx.tools.register(defineTool({
    name: 'revise_memory',
    description: [
      'Edit or delete a single existing durable memory bullet in USER.md or shared/MEMORY.md via MemoryWriteFacade ',
      'with full undo history. Use this when the principal asks to change or forget an existing memory. ',
      'When query matches multiple bullets, returns status "ambiguous" with candidates ',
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

      return host.writeQueue.run('brain:all', async () => {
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

/**
 * Register `remember_preference` and `revise_memory` on `agent.ctx.tools`.
 * @param deps - Host service, logger, Cordis context, and target agent.
 * @returns Disposer unregistering both tools.
 */
export function bindMemoryTools(deps: MemoryToolsDeps): () => void {
  const { ctx, host, log, agent } = deps
  const sid = String(agent.id)

  const disposeRemember = agent.ctx.tools.register(defineTool({
    name: 'remember_preference',
    description: 'ALWAYS use this tool instead of fs edit/write when saving or updating standing preferences or durable facts in USER.md or shared/MEMORY.md (direct fs edit/write on those files is blocked to avoid workspace sandbox escalation). When the principal explicitly changes or forgets an existing memory, call `revise_memory` instead (or pass `replaces` here to supersede the same heading). Provenance must stay honest: pass `sourceQuote` with the principal\'s VERBATIM words when they exist, and put anything YOU generalised into `synthesis` — a memory with no verbatim quote is recorded as assistant synthesis, never as an explicit user statement. An existing bullet with the same heading is never silently overwritten: the tool freezes a conflict for the principal to choose. Supports clean in-place supersede via optional `replaces`. In clean sessions it applies immediately; in web-tainted sessions it queues a 1-click confirmation banner above the composer.',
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
      return host.writeQueue.run('brain:all', async () => {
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
            ...(taint.confidentialRead ? { confidential: true } : {}),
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
  const disposeRevise = registerReviseToolForAgent(deps, sid)
  return () => {
    disposeRemember()
    disposeRevise()
  }
}
