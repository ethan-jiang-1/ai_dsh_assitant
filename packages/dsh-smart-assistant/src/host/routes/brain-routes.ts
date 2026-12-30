/**
 * File-brain, memory conflict, memory proposal, pin-memory, and commitments ledger routes
 * (`/api/cabinet.file`, `/api/cabinet.conflict`, `/api/cabinet.memory-proposal`,
 * `/api/cabinet.pin-memory`, `/api/cabinet.commitments`).
 *
 * @module dsh-smart-assistant/host/routes/brain-routes
 */
import { createHash, randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { describeFailure, readValueOrAbsent } from '../../core/safety/index.ts'
import { applyConflictClaim, applyMemoryBullet, checkMemoryCap, createMemoryProposal, enqueueConflict, findConflictingLine, findProposalForLine, findReplacementTargetLine, loadConflicts, loadMemoryProposals, normalizeMemoryBullet, parseCommitmentsMarkdown, resolveConflict, revertMemoryBullet, sanitizeCommitmentText, saveConflicts, saveMemoryProposals, updateCommitmentsMarkdown } from '../../core/brain/index.ts'
import { addDreamSuppression, loadDreamSuppressions } from '../../core/dream/index.ts'
import { scanMarkdownLines } from '../../core/verify/index.ts'
import type { MemoryApplyRecord, MemoryConflict, MemoryProposalRecord } from '../../core/types.ts'
import type {
  CommitmentsRouteSuccessResponse,
  ConflictRouteSuccessResponse,
  FileGetSuccessResponse,
  FilePostSuccessResponse,
  MemoryItemSuccessResponse,
  MemoryProposalRouteSuccessResponse,
  PinMemoryRouteSuccessResponse,
} from '../../shared/cabinet-routes-contract.ts'
import type { MemoryWriteFacade } from '../memory-write-facade.ts'
import type { CabinetHostService } from '../service.ts'
import {
  BRAIN_NON_MEMORY_MAX_BYTES,
  openBrainBoundary,
  readBrainFile,
  readIdAndActionBody,
  readJsonBody,
  resolveEditableBrainKey,
  routeErr,
  seatIdFromBrainKey,
  selectMemoryProposalView,
  typedJsonRes,
  writeBrainFile,
} from './shared.ts'
import { checkOptionalFields } from './request-schema.ts'

function fileSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

function parseExpectedSha256(raw: unknown):
  | { readonly ok: true; readonly value: string | undefined }
  | { readonly ok: false; readonly response: Response } {
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return {
      ok: false,
      response: routeErr('expectedSha256 must be a non-empty string when provided.', 400, 'invalid_expected_sha256'),
    }
  }
  return { ok: true, value: raw.trim() }
}

export async function handleFile(host: CabinetHostService, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const rawKey = new URL(request.url).searchParams.get('key') ?? ''
    const canonicalKey = resolveEditableBrainKey(host, rawKey)
    if (canonicalKey === undefined) return routeErr(`File key not allowed: ${rawKey}`, 403, 'invalid_file_key')
    const read = readBrainFile(openBrainBoundary(host, false), canonicalKey)
    if (read.kind === 'refused') return routeErr(read.error, read.status)
    const content = read.kind === 'absent' ? '' : read.content
    return typedJsonRes<FileGetSuccessResponse>({ ok: true, key: canonicalKey, content, sha256: fileSha256(content) })
  }
  const body = await readJsonBody(request)
  if (body === undefined) {
    return routeErr('key and content strings are required.', 400, 'missing_required')
  }
  const fileShapeErr = checkOptionalFields(body, { strings: ['key', 'content'] })
  if (fileShapeErr !== undefined) return fileShapeErr
  if (typeof body.key !== 'string' || typeof body.content !== 'string') {
    return routeErr('key and content strings are required.', 400, 'missing_required')
  }
  const canonicalKey = resolveEditableBrainKey(host, body.key)
  if (canonicalKey === undefined) return routeErr(`File key not allowed: ${body.key}`, 403, 'invalid_file_key')
  const parsedSha = parseExpectedSha256(body.expectedSha256)
  if (!parsedSha.ok) return parsedSha.response
  const expectedSha256 = parsedSha.value
  const content = body.content
  if ((canonicalKey === 'USER.md' || canonicalKey === 'shared/commitments.md' || canonicalKey.endsWith('/SOUL.md')) && content.trim() === '') {
    return routeErr(`${canonicalKey} cannot be empty.`, 400, 'empty_file')
  }
  if (canonicalKey === 'shared/commitments.md' && parseCommitmentsMarkdown(content).length === 0 && !content.includes('（当前无记录）')) {
    return routeErr('shared/commitments.md must keep valid structured commitment lines or the empty ledger marker.', 400, 'invalid_commitments')
  }
  return host.writeQueue.run('brain:all', async () => {
    const boundary = openBrainBoundary(host, true)
    if (boundary.kind !== 'ok') {
      return routeErr(
        describeFailure(boundary) ?? 'cabinet data directory unavailable.',
        boundary.kind === 'escaped' ? 403 : 500,
        'storage_unavailable',
      )
    }
    const current = readBrainFile(boundary, canonicalKey)
    if (current.kind === 'refused') return routeErr(current.error, current.status)
    const currentText = current.kind === 'absent' ? '' : current.content
    if (expectedSha256 !== undefined && fileSha256(currentText) !== expectedSha256) {
      return routeErr(`${canonicalKey} changed on disk while editing; reload before saving.`, 409, 'file_modified')
    }
    if (canonicalKey === 'USER.md' || canonicalKey.endsWith('MEMORY.md')) {
      const denied = checkMemoryCap(currentText, content, canonicalKey)
      if (denied !== undefined) return routeErr(denied, 422, 'cap_exceeded')
    } else if (Buffer.byteLength(content, 'utf8') > BRAIN_NON_MEMORY_MAX_BYTES) {
      return routeErr(`${canonicalKey} exceeds 128 KB size cap.`, 422, 'file_too_large')
    }
    const written = await writeBrainFile(boundary, canonicalKey, content)
    if (!written.ok) return routeErr(written.error, written.status)
    if (canonicalKey === 'USER.md' || canonicalKey.endsWith('MEMORY.md')) {
      const seatScope = seatIdFromBrainKey(canonicalKey)
      host.recordMemoryChange(`Updated ${canonicalKey}`, seatScope !== undefined ? { seatId: seatScope } : undefined)
    } else if (canonicalKey.endsWith('/SOUL.md')) {
      const seatScope = seatIdFromBrainKey(canonicalKey)
      host.refreshSeatSnapshot(seatScope, `Updated ${canonicalKey} — apply revised advisor charter on subsequent turns`)
    }
    return typedJsonRes<FilePostSuccessResponse>({ ok: true, key: canonicalKey, sha256: fileSha256(content) })
  })
}

export async function handleConflict(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) {
    return routeErr('id and resolution are required.', 400, 'missing_required')
  }
  const conflictShapeErr = checkOptionalFields(body, {
    strings: ['id', 'resolution'],
    booleans: ['confirmUntrusted', 'confirmConfidential'],
  })
  if (conflictShapeErr !== undefined) return conflictShapeErr
  if (typeof body.id !== 'string' || body.id.trim() === '') {
    return routeErr('id and resolution are required.', 400, 'missing_required')
  }
  const conflictId = body.id.trim()
  const resolution = body.resolution
  if (resolution !== 'keep_existing' && resolution !== 'accept_proposed') {
    return routeErr('resolution must be keep_existing or accept_proposed.', 400, 'invalid_action')
  }
  const facade: MemoryWriteFacade | undefined = ctx.get('cabinetMemoryWrites')
  if (facade !== undefined) await facade.whenReady()

  return host.writeQueue.run('brain:all', async () => {
    const loaded = loadConflicts(host.dataDir)
    if (loaded.kind !== 'ok') return routeErr('conflicts.json unreadable.', 500, 'storage_corrupt')
    const target = loaded.value.find(c => c.id === conflictId)
    if (target === undefined) return routeErr(`Conflict not found: ${conflictId}`, 404, 'conflict_not_found')
    // BUG-147: resolution is a one-shot state transition. Re-accepting a resolved conflict used to
    // append the same claim again while reporting success.
    if (target.status !== 'pending') {
      return routeErr(`Conflict ${target.id} is already resolved (${target.status}).`, 409, 'conflict_resolved')
    }
    let writtenFileKey: string | undefined
    let applyRecord: MemoryApplyRecord | undefined
    if (resolution === 'accept_proposed') {
      // BUG-169: accepting an externally-sourced claim overwrites the principal's standing rule;
      // the server must not take any client's word for it without the explicit acknowledgement flag.
      if (target.untrusted && body.confirmUntrusted !== true) {
        return routeErr('This conflict came from an untrusted external source; resend with confirmUntrusted: true after the principal acknowledged it.', 409, 'confirm_untrusted_required')
      }
      if (target.confidential === true && body.confirmConfidential !== true) {
        return routeErr('This conflict carries confidential context; resend with confirmConfidential: true after the principal acknowledged it.', 409, 'confirm_confidential_required')
      }
      const targetDoc = openEditableBrainTarget(host, target.targetFile)
      if (!targetDoc.ok) return targetDoc.response
      const { canonicalKey, boundary, currentText } = targetDoc
      const applied = applyConflictClaim({
        currentText,
        existingClaim: target.existingClaim,
        proposedClaim: target.proposedClaim,
        fileLabel: canonicalKey,
        untrustedContext: target.untrusted,
      })
      // A cap or guard refusal is a hard 422 with conflicts.json untouched: the principal never sees a
      //「已采纳」mark over a write that never happened.
      if (!applied.ok) return routeErr(applied.error, 422)
      if (applied.changed) {
        if (facade !== undefined) {
          const res = await facade.applyOperation({
            canonicalKey,
            sourceKind: 'conflict_resolve',
            operation: 'append',
            precomputedNextText: applied.nextText,
            conflictId,
            summary: `${canonicalKey}: ${applied.normalizedClaim}`,
            lockHeld: true,
          })
          if (!res.ok) return routeErr(res.error, res.status)
          applyRecord = res.record
        } else {
          const written = await writeBrainFile(boundary, canonicalKey, applied.nextText)
          if (!written.ok) return routeErr(written.error, written.status)
          const seatScope = seatIdFromBrainKey(canonicalKey)
          host.recordMemoryChange(`${canonicalKey}: ${applied.normalizedClaim}`, seatScope !== undefined ? { seatId: seatScope } : undefined)
        }
      }
      writtenFileKey = canonicalKey
    }
    const updated = resolveConflict(loaded.value, conflictId, resolution)
    saveConflicts(host.dataDir, updated)
    return typedJsonRes<ConflictRouteSuccessResponse>({
      ok: true,
      conflicts: updated,
      ...(writtenFileKey !== undefined ? { writtenFileKey } : {}),
      ...(applyRecord !== undefined ? { applyRecord } : {}),
      ...(facade !== undefined ? { recentMemoryApplies: facade.listRecentApplies(30) } : {}),
    })
  })
}

function openEditableBrainTarget(
  host: CabinetHostService,
  rawTargetFile: string,
):
  | {
    readonly ok: true
    readonly canonicalKey: string
    readonly boundary: ReturnType<typeof openBrainBoundary>
    readonly currentText: string
  }
  | { readonly ok: false; readonly response: Response } {
  // BUG-291: unknown/deleted targetFile must be rejected with 403, never degraded to shared/MEMORY.md.
  const canonicalKey = resolveEditableBrainKey(host, rawTargetFile)
  if (canonicalKey === undefined) {
    return { ok: false, response: routeErr(`Target file not allowed: ${rawTargetFile}`, 403, 'invalid_file_key') }
  }
  const boundary = openBrainBoundary(host, true)
  if (boundary.kind !== 'ok') {
    return {
      ok: false,
      response: routeErr(
        describeFailure(boundary) ?? 'cabinet data directory unavailable.',
        boundary.kind === 'escaped' ? 403 : 500,
        'storage_unavailable',
      ),
    }
  }
  const read = readBrainFile(boundary, canonicalKey)
  if (read.kind === 'refused') {
    return { ok: false, response: routeErr(read.error, read.status) }
  }
  return { ok: true, canonicalKey, boundary, currentText: read.kind === 'absent' ? '' : read.content }
}

type AppliedProposalLedger =
  | { readonly ok: true; readonly linkedApply: MemoryApplyRecord | undefined }
  | { readonly ok: false; readonly response: Response }

/** Shared applied-proposal guard for forget/revert: both require a committed linked apply when the facade exists. */
function appliedProposalLedger(
  facade: MemoryWriteFacade | undefined,
  target: MemoryProposalRecord,
  missingMessage: string,
): AppliedProposalLedger {
  if (target.status !== 'applied') {
    return { ok: false, response: routeErr(`Proposal ${target.id} is not applied (${target.status}).`, 409) }
  }
  const linkedApply = facade?.findCommittedApplyForProposal(target.id)
  if (facade !== undefined && linkedApply === undefined) {
    return {
      ok: false,
      response: routeErr(
        `Proposal ${target.id} has no committed apply record; refusing to delete memory without ${missingMessage}.`,
        409,
      ),
    }
  }
  return { ok: true, linkedApply }
}

export async function handleMemoryProposal(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  const parsed = await readIdAndActionBody(
    request,
    ['confirm', 'revert', 'dismiss', 'forget'] as const,
    'action must be confirm, revert, dismiss, or forget.',
  )
  if (!parsed.ok) return parsed.response
  const { id: proposalId, action, body } = parsed
  const propShapeErr = checkOptionalFields(body, { booleans: ['confirmUntrusted', 'confirmConfidential'] })
  if (propShapeErr !== undefined) return propShapeErr
  const facade: MemoryWriteFacade | undefined = ctx.get('cabinetMemoryWrites')
  if (facade !== undefined) await facade.whenReady()

  return host.writeQueue.run('brain:all', async () => {
    const loaded = loadMemoryProposals(host.dataDir)
    if (loaded.kind !== 'ok') return routeErr('memory-proposals.json unreadable.', 500, 'storage_corrupt')
    const idx = loaded.value.findIndex(p => p.id === proposalId)
    const target = idx !== -1 ? loaded.value[idx] : undefined
    if (target === undefined) return routeErr(`Memory proposal not found: ${proposalId}`, 404, 'proposal_not_found')

    const canonicalKey = resolveEditableBrainKey(host, target.targetFile)
    if (canonicalKey === undefined) {
      return routeErr(`Target file not allowed: ${target.targetFile}`, 403, 'invalid_file_key')
    }
    let updated: MemoryProposalRecord = target
    const seatScope = seatIdFromBrainKey(canonicalKey)
    const changeScope = seatScope !== undefined ? { seatId: seatScope } : undefined
    let applyRecord: MemoryApplyRecord | undefined

    if (action === 'confirm') {
      if (target.status !== 'pending') {
        return routeErr(`Proposal ${target.id} is not pending (${target.status}).`, 409, 'proposal_not_pending')
      }
      if (target.untrustedContext && body.confirmUntrusted !== true) {
        return routeErr('This proposal came from an untrusted external source; confirm it explicitly first.', 409, 'confirm_untrusted_required')
      }
      if (target.confidentialContext === true && body.confirmConfidential !== true) {
        return routeErr('This proposal came from a confidential context; confirm it explicitly first.', 409, 'confirm_confidential_required')
      }
      const targetDoc = openEditableBrainTarget(host, canonicalKey)
      if (!targetDoc.ok) return targetDoc.response
      const { boundary, currentText: current } = targetDoc
      const opKind = target.operation ?? 'append'

      if (opKind === 'append') {
        // BUG-421 / BUG-646: confirming an untrusted/pinned proposal must still stop at existing conflicts
        // (including explicit `replaces` targets) inside the write lock instead of silently overwriting.
        const conflicting = target.replaces === undefined
          ? findConflictingLine(current, target.bullet)
          : (target.untrustedContext ? findReplacementTargetLine(current, target.bullet, target.replaces) : undefined)
        if (conflicting !== undefined) {
          const loadedConflicts = loadConflicts(host.dataDir)
          if (loadedConflicts.kind !== 'ok' && loadedConflicts.kind !== 'absent') {
            return routeErr(`conflicts.json is ${loadedConflicts.kind}; refusing to overwrite.`, 409)
          }
          // Pre-check suppressions readability before saving conflicts (S5 #10: zero partial writes).
          if (target.opKey !== undefined) {
            const supCheck = loadDreamSuppressions(host.dataDir)
            if (supCheck.kind !== 'ok' && supCheck.kind !== 'absent') {
              return routeErr(`suppressions.json is ${supCheck.kind}; refusing to overwrite.`, 409)
            }
          }
          const conflictList = readValueOrAbsent(loadedConflicts, [])
          const queued = enqueueConflict(conflictList, {
            targetFile: canonicalKey,
            existingClaim: conflicting,
            proposedClaim: target.bullet,
            sourceSessionId: target.sessionId,
            untrusted: target.untrustedContext,
            ...(target.confidentialContext === true ? { confidential: true } : {}),
          })
          saveConflicts(host.dataDir, queued)
          // BUG-831: the conflict branch also dismisses the proposal, so it must record the DREAM
          // suppression like the plain dismiss branch — otherwise the next DREAM run re-publishes
          // the same optional proposal.
          if (target.opKey !== undefined) addDreamSuppression(host.dataDir, target.opKey, 'dismissed')
          updated = { ...target, status: 'dismissed' }
          saveMemoryProposals(host.dataDir, loaded.value.map((p, i) => (i === idx ? updated : p)))
          const propView = selectMemoryProposalView(host.dataDir)
          const queuedConflict = queued[queued.length - 1]
          return typedJsonRes<MemoryProposalRouteSuccessResponse>({
            ok: true,
            conflictQueued: true,
            proposal: updated,
            ...(queuedConflict !== undefined ? { conflict: queuedConflict } : {}),
            memoryProposals: propView.memoryProposals,
            memoryProposalsError: propView.memoryProposalsError,
          })
        }
      }

      if (facade !== undefined) {
        const applied = await facade.applyOperation({
          canonicalKey,
          sourceKind: target.dreamRunId !== undefined ? 'dream_apply' : 'manual_edit',
          operation: opKind,
          bullet: target.bullet,
          ...(target.targetLines !== undefined ? { targetLines: target.targetLines } : {}),
          ...(target.replaces !== undefined ? { replaces: target.replaces } : {}),
          untrustedContext: target.untrustedContext,
          proposalId: target.id,
          ...(target.dreamRunId !== undefined ? { dreamRunId: target.dreamRunId } : {}),
          ...(target.opKey !== undefined ? { opKey: target.opKey } : {}),
          summary: `${canonicalKey}: ${target.bullet}`,
          lockHeld: true,
        })
        if (!applied.ok) return routeErr(applied.error, applied.status)
        if (!applied.changed || applied.record === undefined) {
          // BUG-908: noop (bullet already existed) must never be marked `applied` without an apply record.
          updated = { ...target, status: 'dismissed' }
        } else {
          applyRecord = applied.record
          updated = {
            ...target,
            bullet: applied.normalizedBullet ?? target.bullet,
            status: 'applied',
            ...(applied.replacedLine !== undefined ? { previousLine: applied.replacedLine } : {}),
          }
        }
      } else {
        const applied = applyMemoryBullet(current, target.bullet, canonicalKey, {
          ...(target.replaces !== undefined ? { replaces: target.replaces } : {}),
          untrustedContext: target.untrustedContext,
        })
        if (!applied.ok) return routeErr(applied.error, 422)
        if (applied.alreadyPresent) {
          updated = { ...target, bullet: applied.normalizedBullet, status: 'dismissed' }
        } else {
          const written = await writeBrainFile(boundary, canonicalKey, applied.nextText)
          if (!written.ok) return routeErr(written.error, written.status)
          host.recordMemoryChange(`${canonicalKey}: ${applied.normalizedBullet}`, changeScope)
          updated = {
            ...target,
            bullet: applied.normalizedBullet,
            status: 'applied',
            ...(applied.replacedLine !== undefined ? { previousLine: applied.replacedLine } : {}),
          }
        }
      }
    } else if (action === 'forget') {
      const ledger = appliedProposalLedger(facade, target, 'a ledger')
      if (!ledger.ok) return ledger.response
      const linkedApply = ledger.linkedApply
      const boundary = openBrainBoundary(host, true)
      if (boundary.kind !== 'ok') {
        return routeErr('memory storage unavailable.', boundary.kind === 'escaped' ? 403 : 500)
      }
      const read = readBrainFile(boundary, canonicalKey)
      if (read.kind === 'refused') return routeErr(read.error, read.status)
      const current = read.kind === 'absent' ? '' : read.content
      const reverted = revertMemoryBullet(current, target.bullet)
      if (!reverted.removed) {
        return routeErr(`Proposal ${target.id} is no longer present in ${canonicalKey}; nothing to forget.`, 409)
      }
      const written = await writeBrainFile(boundary, canonicalKey, reverted.nextText)
      if (!written.ok) return routeErr(written.error, written.status)
      if (facade !== undefined && linkedApply !== undefined && !facade.retireCommittedApplyLocked(linkedApply.opId)) {
        return routeErr(`Apply record ${linkedApply.opId} is no longer committed.`, 409)
      }
      host.recordMemoryChange(`Forgot from ${canonicalKey}: ${target.bullet}`, changeScope)
      updated = { ...target, status: 'reverted' }
    } else if (action === 'revert') {
      const ledger = appliedProposalLedger(facade, target, 'a snapshot')
      if (!ledger.ok) return ledger.response
      // BUG-832: search the whole apply history by proposal id; a recent-100 window silently
      // skipped the linked record after enough unrelated memory writes and left it committed.
      const linkedApply = ledger.linkedApply
      if (facade !== undefined && linkedApply !== undefined) {
        const undoRes = await facade.undoApply(linkedApply.opId, { lockHeld: true })
        if (!undoRes.ok) {
          return routeErr(undoRes.error, undoRes.status, undoRes.errorCode, {
            ...(undoRes.record !== undefined ? { record: undoRes.record } : {}),
          })
        }
        applyRecord = undoRes.record
        updated = { ...target, status: 'reverted' }
      } else {
        const boundary = openBrainBoundary(host, false)
        const read = readBrainFile(boundary, canonicalKey)
        if (read.kind === 'refused') return routeErr(read.error, read.status)
        const current = read.kind === 'absent' ? '' : read.content
        const reverted = revertMemoryBullet(current, target.bullet, target.previousLine)
        // BUG-167: claiming「已撤回」without touching the file is a lie; if the bullet is no longer on
        // disk, say so instead of marking the proposal reverted.
        if (!reverted.removed) {
          return routeErr(`Proposal ${target.id} is no longer present in ${canonicalKey}; nothing to revert.`, 409)
        }
        const writeBoundary = boundary.kind === 'ok' ? boundary : openBrainBoundary(host, true)
        const written = await writeBrainFile(writeBoundary, canonicalKey, reverted.nextText)
        if (!written.ok) return routeErr(written.error, written.status)
        host.recordMemoryChange(`Reverted from ${canonicalKey}: ${target.bullet}`, changeScope)
        updated = { ...target, status: 'reverted' }
      }
    } else {
      // BUG-147: an applied proposal may only be reverted. Dismissing it would drop the 1-click
      // undo (`revert` rejects non-applied records) while leaving the bullet on disk forever.
      if (target.status !== 'pending') {
        return routeErr(`Proposal ${target.id} is not pending (${target.status}).`, 409)
      }
      if (target.opKey !== undefined) {
        const supCheck = loadDreamSuppressions(host.dataDir)
        if (supCheck.kind !== 'ok' && supCheck.kind !== 'absent') {
          return routeErr(`suppressions.json is ${supCheck.kind}; refusing to dismiss proposal.`, 409)
        }
        addDreamSuppression(host.dataDir, target.opKey, 'dismissed')
      }
      updated = { ...target, status: 'dismissed' }
    }

    const nextList = loaded.value.map((p, i) => (i === idx ? updated : p))
    saveMemoryProposals(host.dataDir, nextList)
    return typedJsonRes<MemoryProposalRouteSuccessResponse>({
      ok: true,
      proposal: updated,
      ...(applyRecord !== undefined ? { applyRecord } : {}),
      ...selectMemoryProposalView(host.dataDir),
      ...(facade !== undefined ? { recentMemoryApplies: facade.listRecentApplies(30) } : {}),
    })
  })
}

function isEditableMemoryOnlyKey(canonicalKey: string): boolean {
  return canonicalKey === 'USER.md'
    || canonicalKey === 'shared/MEMORY.md'
    || /^advisors\/[^/]+\/MEMORY\.md$/u.test(canonicalKey)
}

export async function handleMemoryItem(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) {
    return routeErr('action is required.', 400)
  }
  const itemShapeErr = checkOptionalFields(body, {
    strings: ['action', 'opId', 'targetFile', 'bullet', 'targetLine', 'replaces'],
  })
  if (itemShapeErr !== undefined) return itemShapeErr
  if (typeof body.action !== 'string') {
    return routeErr('action is required.', 400)
  }

  const facade = ctx.get('cabinetMemoryWrites')
  if (facade === undefined) return routeErr('Memory write facade unavailable.', 503)
  await facade.whenReady()

  if (body.action === 'undo') {
    const opId = typeof body.opId === 'string' ? body.opId.trim() : ''
    if (opId === '') return routeErr('opId is required for undo.', 400)
    // Fail closed BEFORE the durable undo when the conflict ledger is corrupt/unreadable.
    const preConflicts = loadConflicts(host.dataDir)
    if (preConflicts.kind !== 'ok' && preConflicts.kind !== 'absent') {
      return routeErr(
        `conflicts.json is ${preConflicts.kind}; refusing to undo memory until the ledger is readable.`,
        409,
        'storage_corrupt',
      )
    }
    const undone = await facade.undoApply(opId)
    if (!undone.ok) {
      return routeErr(undone.error, undone.status, undone.errorCode, {
        ...(undone.record !== undefined ? { record: undone.record } : {}),
        ...(undone.beforeText !== undefined ? { beforeText: undone.beforeText } : {}),
        ...(undone.currentText !== undefined ? { currentText: undone.currentText } : {}),
      })
    }
    // Undo may flip a linked conflict back to `pending`; read the ledger only after it commits so
    // the response reflects fresh state instead of the pre-undo snapshot.
    const conflictsRes = loadConflicts(host.dataDir)
    if (conflictsRes.kind !== 'ok' && conflictsRes.kind !== 'absent') {
      return routeErr(
        `conflicts.json became ${conflictsRes.kind} during undo; the memory undo itself was applied.`,
        500,
        'storage_corrupt',
      )
    }
    const conflicts = readValueOrAbsent(conflictsRes, [])
    return typedJsonRes<MemoryItemSuccessResponse>({
      ok: true,
      key: undone.record.targetFile,
      content: undone.text,
      sha256: undone.sha256,
      record: undone.record,
      ...selectMemoryProposalView(host.dataDir),
      recentMemoryApplies: facade.listRecentApplies(30),
      conflicts,
    })
  }

  const rawTarget = typeof body.targetFile === 'string' ? body.targetFile : ''
  const canonicalKey = resolveEditableBrainKey(host, rawTarget)
  if (canonicalKey === undefined || !isEditableMemoryOnlyKey(canonicalKey)) {
    return routeErr(`Memory target file not allowed: ${rawTarget}`, 403)
  }

  const parsedSha = parseExpectedSha256(body.expectedSha256)
  if (!parsedSha.ok) return parsedSha.response
  const expectedSha256 = parsedSha.value

  const itemAction = body.action
  if (itemAction !== 'add' && itemAction !== 'edit' && itemAction !== 'delete') {
    return routeErr(`Unsupported memory-item action: ${itemAction}`, 400)
  }

  const bullet = typeof body.bullet === 'string' ? body.bullet : ''
  const targetLine = typeof body.targetLine === 'string' ? body.targetLine.trim() : ''
  const replaces = typeof body.replaces === 'string' && body.replaces.trim() !== '' ? body.replaces.trim() : undefined

  if ((itemAction === 'add' || itemAction === 'edit') && bullet.trim() === '') {
    return routeErr('bullet is required.', 400)
  }
  if ((itemAction === 'edit' || itemAction === 'delete') && targetLine === '') {
    return routeErr('targetLine is required.', 400)
  }

  return facade.runLocked(async () => {
    const operation = itemAction === 'add'
      ? 'append'
      : (itemAction === 'edit' ? 'rewrite' : 'delete')

    if (itemAction === 'add' && replaces === undefined && isEditableMemoryOnlyKey(canonicalKey)) {
      const read = readBrainFile(openBrainBoundary(host, false), canonicalKey)
      if (read.kind === 'refused') return routeErr(read.error, read.status)
      const currentText = read.kind === 'absent' ? '' : read.content
      const conflicting = findConflictingLine(currentText, bullet)
      if (conflicting !== undefined) {
        return routeErr(
          `An existing entry with the same label differs: "${conflicting}"`,
          409,
          'same_heading_conflict',
          { existingClaim: conflicting },
        )
      }
    }

    // Pre-check memory-proposals.json BEFORE mutating disk (`BUG-907`: zero partial writes).
    if (canonicalKey === 'USER.md' || canonicalKey === 'shared/MEMORY.md') {
      const preProps = loadMemoryProposals(host.dataDir)
      if (preProps.kind !== 'ok' && preProps.kind !== 'absent') {
        return routeErr(`memory-proposals.json is ${preProps.kind}; refusing to overwrite.`, 409)
      }
    }
    // T8.1: accepted conflicts can back an edited line with no MemoryProposalRecord; read the
    // conflict ledger before mutating so a corrupt ledger cannot be silently skipped (taint laundering).
    let editConflicts: readonly MemoryConflict[] | undefined
    if (itemAction === 'edit') {
      const loadedConflicts = loadConflicts(host.dataDir)
      if (loadedConflicts.kind !== 'ok') {
        return routeErr(`conflicts.json is ${loadedConflicts.kind}; refusing to edit memory without taint provenance.`, 409, 'storage_corrupt')
      }
      editConflicts = loadedConflicts.value
    }
    const applied = await facade.applyOperation({
      canonicalKey,
      sourceKind: 'manual_edit',
      operation,
      ...(operation !== 'delete' ? { bullet } : {}),
      ...(targetLine !== '' ? { targetLines: [targetLine] } : {}),
      ...(replaces !== undefined ? { replaces } : {}),
      ...(expectedSha256 !== undefined ? { expectedSha256 } : {}),
      summary: `${canonicalKey}: ${itemAction} memory item`,
      lockHeld: true,
    })

    if (!applied.ok) {
      return routeErr(applied.error, applied.status, applied.errorCode, {
        ...(applied.currentSha256 !== undefined ? { currentSha256: applied.currentSha256 } : {}),
      })
    }

    if (applied.changed && applied.record !== undefined && (canonicalKey === 'USER.md' || canonicalKey === 'shared/MEMORY.md')) {
      const nowIso = new Date().toISOString()
      const loadedProps = loadMemoryProposals(host.dataDir)
      if (loadedProps.kind !== 'ok' && loadedProps.kind !== 'absent') {
        return routeErr(`memory-proposals.json is ${loadedProps.kind}; refusing to overwrite.`, 409)
      }
      const props = [...readValueOrAbsent(loadedProps, [])]
      if ((itemAction === 'add' || itemAction === 'edit') && applied.normalizedBullet !== undefined) {
        const prior = itemAction === 'edit' ? findProposalForLine(props, targetLine, canonicalKey) : undefined
        // T8.1: accepted conflicts / remember_preference conflicts produce an applied line without a
        // MemoryProposalRecord. Fall back to the accepted conflict record so editing that line cannot
        // launder its untrusted/confidential taint into DREAM/Sleep input.
        let conflictPrior: { readonly untrusted: boolean; readonly confidential?: boolean; readonly sourceSessionId?: string } | undefined
        if (itemAction === 'edit' && prior === undefined && editConflicts !== undefined) {
          const bodyOf = (raw: string): string => raw.trim().replace(/^[-*•]\s+/u, '').trim()
          const targetBody = bodyOf(targetLine)
          conflictPrior = [...editConflicts].reverse().find(c =>
            c.status === 'accept_proposed'
            && c.targetFile === canonicalKey
            && (bodyOf(c.proposedClaim) === targetBody || bodyOf(c.existingClaim) === targetBody))
        }
        const priorUntrusted = prior?.untrustedContext === true || conflictPrior?.untrusted === true
        const priorConfidential = prior?.confidentialContext === true || conflictPrior?.confidential === true
        const record = createMemoryProposal({
          targetFile: canonicalKey,
          bullet: applied.normalizedBullet,
          origin: 'user-explicit',
          untrustedContext: priorUntrusted,
          ...(priorConfidential ? { confidentialContext: true } : {}),
          status: 'applied',
          sessionId: prior?.sessionId ?? conflictPrior?.sourceSessionId ?? 'manual',
          sourceKind: 'manual_edit',
          editedAt: nowIso,
          nowIso,
          ...(prior?.sourceQuote !== undefined ? { sourceQuote: prior.sourceQuote } : {}),
          ...(prior?.synthesis !== undefined ? { synthesis: prior.synthesis } : {}),
          ...(prior?.scope !== undefined ? { scope: prior.scope } : {}),
          ...(prior?.reviewTrigger !== undefined ? { reviewTrigger: prior.reviewTrigger } : {}),
          ...(itemAction === 'edit' ? { previousLine: targetLine } : {}),
        })
        saveMemoryProposals(host.dataDir, [...props, record])
        facade.attachProposalIdLocked(applied.record.opId, record.id)
      }
    }

    return typedJsonRes<MemoryItemSuccessResponse>({
      ok: true,
      key: canonicalKey,
      changed: applied.changed,
      content: applied.text,
      sha256: applied.sha256,
      ...(applied.record !== undefined ? { record: applied.record } : {}),
      ...selectMemoryProposalView(host.dataDir),
      recentMemoryApplies: facade.listRecentApplies(30),
    })
  })
}

interface PinAssistantEntry {
  readonly ids: readonly string[]
  readonly text: string
}

function extractTextFromBlocks(content: readonly { readonly type?: string; readonly text?: string }[]): string {
  return content.map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(' ').trim()
}

async function readAssistantMessagesForPin(
  ctx: Context,
  sessionId: string,
  messageId: string,
): Promise<readonly PinAssistantEntry[]> {
  const live = ctx.get('agents')?.list().find(a => String(a.id) === sessionId)
  if (live !== undefined && typeof live.session.deriveMessages === 'function') {
    const derivedEntries: PinAssistantEntry[] = []
    for (const msg of live.session.deriveMessages()) {
      if (msg.role !== 'assistant') continue
      const text = extractTextFromBlocks(msg.content)
      if (text !== '') derivedEntries.push({ ids: [String(msg.id)], text })
    }
    if (messageId === '' || derivedEntries.some(entry => entry.ids.includes(messageId))) {
      return derivedEntries
    }
    if (ctx.get('sessionQuery') === undefined) return derivedEntries
  }
  const sq = ctx.get('sessionQuery')
  if (sq !== undefined && typeof sq.observeSession === 'function') {
    try {
      const obs = await sq.observeSession(SessionId(sessionId), { projectionMode: 'none' })
      try {
        const entries: PinAssistantEntry[] = []
        for (const ev of await obs.data.readEvents()) {
          const rec = ev as {
            readonly type?: string
            readonly id?: unknown
            readonly seq?: unknown
            readonly data?: {
              readonly id?: unknown
              readonly messageId?: unknown
              readonly message?: {
                readonly id?: unknown
                readonly content?: readonly { readonly type?: string; readonly text?: string }[]
              }
            }
          }
          if (rec.type !== 'assistant/message') continue
          const text = extractTextFromBlocks(rec.data?.message?.content ?? [])
          if (text === '') continue
          const candidateIds = [
            rec.id,
            rec.data?.id,
            rec.data?.messageId,
            rec.data?.message?.id,
            rec.seq,
          ].filter(v => v !== undefined).map(String)
          entries.push({ ids: candidateIds, text })
        }
        return entries
      } finally {
        obs[Symbol.dispose]()
      }
    } catch {
      return []
    }
  }
  return []
}

export async function handlePinMemory(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) {
    return routeErr('sessionId is required.', 400)
  }
  const pinShapeErr = checkOptionalFields(body, {
    strings: ['sessionId', 'messageId', 'text', 'targetFile'],
  })
  if (pinShapeErr !== undefined) return pinShapeErr
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : ''
  const explicitText = typeof body.text === 'string' ? body.text.trim() : ''
  if (body.targetFile !== undefined && body.targetFile !== 'USER.md' && body.targetFile !== 'shared/MEMORY.md') {
    return routeErr('targetFile must be "USER.md" or "shared/MEMORY.md".', 400, 'invalid_target_file')
  }
  const targetFile = body.targetFile === 'shared/MEMORY.md' ? 'shared/MEMORY.md' : 'USER.md'
  if (sessionId === '') return routeErr('sessionId is required.', 400)

  let rawText = explicitText
  if (rawText === '') {
    const assistantTexts = await readAssistantMessagesForPin(ctx, sessionId, messageId)
    if (messageId !== '') {
      const matched = assistantTexts.find(item => item.ids.includes(messageId))
      if (matched === undefined) {
        return routeErr(`Assistant message not found: ${messageId}`, 404, 'message_not_found')
      }
      rawText = matched.text
    } else {
      rawText = assistantTexts.at(-1)?.text ?? ''
    }
  }

  const sessionTaint = host.effectiveSessionTaint(sessionId)
  // BUG-903 + BUG-993: propagate origin flags from taint OR the source session's physical preset
  // (`cabinet-external` -> untrustedContext, `cabinet-sealed` -> confidentialContext) so cold or
  // untracked sessions never launder external URLs or feed confidential memories to an external LLM.
  const liveAgentPreset = ctx.agents.list().find(a => String(a.id) === sessionId)?.session.header.agentPreset
  const boundSeatId = host.getSubagentSeatBinding(sessionId)?.seatId
  const boundSeatPreset = (
    boundSeatId !== undefined
      ? host.getSeatById(boundSeatId)
      : host.getManifest().seats.find(s => s.currentSessionId === sessionId || s.retiredSessionIds?.includes(sessionId))
  )?.preset
  const untrustedContext = sessionTaint.untrustedInput
    || liveAgentPreset === 'cabinet-external'
    || boundSeatPreset === 'cabinet-external'
  const confidentialContext = sessionTaint.confidentialRead
    || liveAgentPreset === 'cabinet-sealed'
    || boundSeatPreset === 'cabinet-sealed'
  // BUG-1050: strip fenced code through the shared CommonMark line scanner so tilde fences and
  // variable-length (4+) backtick fences are honoured instead of a triple-backtick regex.
  const unfenced = scanMarkdownLines(rawText)
    .filter(entry => !entry.inFence)
    .map(entry => entry.raw)
    .join('\n')
  // BUG-422: preserve `[label](url)` link text as `label` and strip untrusted bare URLs before normalization.
  const withoutLinks = unfenced
    .replace(/\[([^\]]*)\]\([^)]*\)?/gu, '$1')
  const sanitized = untrustedContext
    ? withoutLinks.replace(/(?:https?:\/\/|www\.)\S+/giu, ' ')
    : withoutLinks
  const cleaned = sanitized
    .replace(/[#>*`_]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  if (cleaned === '') {
    return rawText.trim() !== ''
      ? routeErr('Reply contained only code blocks or restricted URLs.', 422, 'empty_extract')
      : routeErr('No assistant reply text found to pin.', 404)
  }

  const truncated = Array.from(cleaned).length > 180 ? `${Array.from(cleaned).slice(0, 179).join('')}…` : cleaned
  const norm = normalizeMemoryBullet(truncated, { untrustedContext })
  if (!norm.ok) return routeErr(norm.error, 422, 'rejected_content')

  return host.writeQueue.run('brain:all', () => {
    const loaded = loadMemoryProposals(host.dataDir)
    if (loaded.kind !== 'ok' && loaded.kind !== 'absent') {
      return routeErr(`memory-proposals.json is ${loaded.kind}; refusing to overwrite.`, 409)
    }
    const existing = readValueOrAbsent(loaded, [])
    const proposal: MemoryProposalRecord = {
      id: `pin-${randomUUID().slice(0, 8)}`,
      targetFile,
      bullet: norm.bullet,
      origin: explicitText !== '' ? 'user-explicit' : 'model-synthesis',
      untrustedContext,
      ...(confidentialContext ? { confidentialContext: true } : {}),
      status: 'pending',
      createdAt: new Date().toISOString(),
      sessionId,
      sourceKind: 'pin',
    }
    saveMemoryProposals(host.dataDir, [...existing, proposal])
    const propView = selectMemoryProposalView(host.dataDir)
    return typedJsonRes<PinMemoryRouteSuccessResponse>({
      ok: true,
      proposal,
      memoryProposals: propView.memoryProposals,
      memoryProposalsError: propView.memoryProposalsError,
    })
  })
}

/**
 * BUG-114: due-review loop for the commitments ledger — postpone, cancel (soft delete), or restate.
 * Overdue promises never vanish silently; the principal always picks one of the three.
 */
export async function handleCommitments(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return routeErr('Invalid JSON body.', 400)
  const commitShapeErr = checkOptionalFields(body, { strings: ['id', 'action', 'text'], numbers: ['days'] })
  if (commitShapeErr !== undefined) return commitShapeErr
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  const action = body.action
  if (id === '' || (action !== 'postpone' && action !== 'cancel' && action !== 'edit')) {
    return routeErr('id and one of postpone/cancel/edit are required.', 400)
  }
  let postponeDays = 1
  if (action === 'postpone' && body.days !== undefined) {
    if (typeof body.days !== 'number' || !Number.isSafeInteger(body.days) || body.days < 1 || body.days > 365) {
      return routeErr('days must be an integer between 1 and 365.', 400)
    }
    postponeDays = body.days
  }
  const cleanEditText = action === 'edit' && typeof body.text === 'string'
    ? sanitizeCommitmentText(body.text, 200)
    : ''
  if (action === 'edit' && cleanEditText === '') {
    return routeErr('Commitment text cannot be empty.', 400)
  }
  return host.writeQueue.run('brain:all', async () => {
    const boundary = openBrainBoundary(host, false)
    const read = readBrainFile(boundary, 'shared/commitments.md')
    if (read.kind === 'refused') return routeErr(read.error, read.status)
    const current = read.kind === 'absent' ? '' : read.content
    const entries = parseCommitmentsMarkdown(current)
    const target = entries.find(entry => entry.id === id)
    if (target === undefined) return routeErr(`Commitment not found: ${id}`, 404)
    const now = new Date()
    const nowIso = now.toISOString()
    const next = entries.map((entry) => {
      if (entry.id !== id) return entry
      if (action === 'cancel') return { ...entry, status: 'cancelled' as const, updatedAt: nowIso }
      if (action === 'postpone') {
        const base = entry.dueAt !== undefined && Number.isFinite(Date.parse(entry.dueAt)) ? Date.parse(entry.dueAt) : now.getTime()
        const nextDue = new Date(Math.max(base, now.getTime()) + postponeDays * 86_400_000).toISOString()
        return { ...entry, dueAt: nextDue, updatedAt: nowIso }
      }
      return { ...entry, text: cleanEditText, updatedAt: nowIso }
    })
    const writeBoundary = boundary.kind === 'ok' ? boundary : openBrainBoundary(host, true)
    const written = await writeBrainFile(writeBoundary, 'shared/commitments.md', updateCommitmentsMarkdown(current, next))
    if (!written.ok) return routeErr(written.error, written.status)
    host.recordMemoryChange(`commitments.md: ${action} ${id}`)
    return typedJsonRes<CommitmentsRouteSuccessResponse>({ ok: true, commitments: next })
  })
}
