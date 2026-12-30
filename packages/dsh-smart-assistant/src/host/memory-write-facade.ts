/**
 * Unified host write facade (`MemoryWriteFacade`) owning all durable memory mutations under
 * `host.writeQueue.run('brain:all', ...)`, with boot crash recovery, pre-write snapshots,
 * 3-branch hash recovery, line-level arbitrary-order Undo, `needs_attention` dual terminal exits,
 * and corrupt state index rebuild.
 *
 * @module dsh-smart-assistant/host/memory-write-facade
 */
import { randomUUID } from 'node:crypto'
import { describeFailure, readValueOrUndefined } from '../core/safety/index.ts'
import { checkMemoryCap, loadConflicts, loadMemoryProposals, resolveConflict, saveConflicts, saveMemoryProposals } from '../core/brain/index.ts'
import { addDreamSuppression, appendDreamJournal, applyInverseLinePatch, applyMemoryOperation, computeLinePatch, listDreamRuns, listMemoryApplies, loadDreamRun, loadDreamStaging, loadDreamState, loadMemoryApply, pruneDreamRetention, quarantineCorruptDreamState, readDreamSnapshot, rebuildDreamStateFromDisk, saveDreamRun, saveDreamState, saveMemoryApply, sha256TextHex, writeDreamSnapshot } from '../core/dream/index.ts'
import type { DreamNeedsAttentionView, DreamStateIndex, MemoryApplyRecord, MemoryLinePatch, MemoryProposalOperation, MemoryWriteSourceKind } from '../core/types.ts'
import { openBrainBoundary, readBrainFile, seatIdFromBrainKey, writeBrainFile } from './routes/shared.ts'
import { cabinetLogger } from './observability.ts'
import type { CabinetHostService } from './service.ts'

/** Input parameters for a tracked memory write through {@link MemoryWriteFacade}. */
export interface ApplyMemoryWriteInput {
  readonly canonicalKey: string
  readonly sourceKind: MemoryWriteSourceKind
  readonly operation: MemoryProposalOperation
  readonly bullet?: string
  readonly targetLines?: readonly string[]
  readonly replaces?: string
  readonly untrustedContext?: boolean
  readonly expectedSha256?: string
  readonly summary?: string
  readonly proposalId?: string
  readonly conflictId?: string
  readonly dreamRunId?: string
  readonly opKey?: string
  readonly precomputedNextText?: string
  readonly lockHeld?: boolean
}

/** Structured outcome of a tracked memory write operation. */
export type ApplyMemoryWriteResult =
  | {
    readonly ok: true
    readonly changed: boolean
    readonly sha256: string
    readonly text: string
    readonly record?: MemoryApplyRecord
    readonly normalizedBullet?: string
    readonly replacedLine?: string
  }
  | {
    readonly ok: false
    readonly status: 403 | 409 | 422 | 500
    readonly errorCode?: 'file_modified' | 'cap_exceeded' | 'target_missing'
    readonly currentSha256?: string
    readonly error: string
  }

/** Outcome of a line-level inverse-patch Undo attempt. */
export type UndoMemoryApplyResult =
  | {
    readonly ok: true
    readonly record: MemoryApplyRecord
    readonly sha256: string
    readonly text: string
  }
  | {
    readonly ok: false
    readonly status: 403 | 404 | 409 | 422 | 500
    readonly errorCode?: 'needs_attention'
    readonly record?: MemoryApplyRecord
    readonly beforeText?: string
    readonly currentText?: string
    readonly error: string
  }

/** Outcome of resolving a `needs_attention` apply record to a terminal state. */
export type ResolveAttentionResult =
  | { readonly ok: true; readonly record: MemoryApplyRecord; readonly sha256?: string; readonly text?: string }
  | { readonly ok: false; readonly status: 403 | 404 | 409 | 422 | 500; readonly error: string }

function replayLinePatchForward(currentText: string, patch: MemoryLinePatch): string {
  const lines = currentText.replace(/\r?\n$/u, '') === '' ? [] : currentText.replace(/\r?\n$/u, '').split(/\r?\n/u)
  const dropSet = new Set<number>()
  let anchorIdx = lines.length

  if (patch.removedLines.length > 0) {
    const used = new Set<number>()
    for (const rem of patch.removedLines) {
      const idx = lines.findIndex((line, i) => !used.has(i) && (line === rem || line.trim() === rem.trim()))
      if (idx !== -1) {
        used.add(idx)
        dropSet.add(idx)
        if (idx < anchorIdx) anchorIdx = idx
      }
    }
  }

  const remainingSet = new Set(lines.filter((_, i) => !dropSet.has(i)).map(l => l.trim()))
  const toInsert = patch.insertedLines.filter(l => l.trim() === '' || !remainingSet.has(l.trim()))

  const nextLines: string[] = []
  let inserted = false
  for (let i = 0; i < lines.length; i += 1) {
    if (i === anchorIdx && !inserted) {
      nextLines.push(...toInsert)
      inserted = true
    }
    if (!dropSet.has(i)) {
      const line = lines[i]
      if (line !== undefined) nextLines.push(line)
    }
  }
  if (!inserted) nextLines.push(...toInsert)

  const joined = nextLines.join('\n').replace(/\n+$/u, '')
  return joined === '' ? '' : `${joined}\n`
}

/**
 * Unified host write facade serializing all memory mutations, crash recovery, and line-level Undo
 * under `'brain:all'`.
 */
export class MemoryWriteFacade {
  private readonly host: CabinetHostService
  private readonly readyPromise: Promise<void>
  private indexCorrupt = false
  private indexCorruptReason: string | undefined

  constructor(host: CabinetHostService) {
    this.host = host
    // Schedule boot crash recovery synchronously as the very first slot in `brain:all`.
    const bootWork = this.host.writeQueue.run('brain:all', () => { this.recoverOnBootInternal() })
    this.readyPromise = bootWork.then(() => undefined, () => undefined)
    this.host.trackDiskWrite(this.readyPromise)
  }

  /** Wait until boot crash recovery has settled. */
  whenReady(): Promise<void> {
    return this.readyPromise
  }

  /**
   * Return current corrupt-index flag for UI & trigger gating.
   * @returns Corruption status and optional failure detail.
   */
  getIndexCorruption(): { readonly corrupt: boolean; readonly reason?: string } {
    return {
      corrupt: this.indexCorrupt,
      ...(this.indexCorruptReason !== undefined ? { reason: this.indexCorruptReason } : {}),
    }
  }

  /**
   * Mark `state.json` index corrupt when discovered mid-flight.
   * @param reason - Human-readable corruption description.
   */
  markIndexCorrupt(reason: string): void {
    this.indexCorrupt = true
    this.indexCorruptReason = reason
  }

  /**
   * Run an async callback inside `brain:all` lock after boot recovery has settled.
   * @param fn - Critical-section callback executed under `'brain:all'`.
   * @returns Result resolved from `fn`.
   */
  async runLocked<T>(fn: () => Promise<T> | T): Promise<T> {
    await this.readyPromise
    return this.host.writeQueue.run('brain:all', fn)
  }

  /**
   * Return recent apply records (newest first, up to `limit`).
   * @param limit - Maximum number of records to return.
   * @returns Newest-first `MemoryApplyRecord` slice.
   */
  /**
   * Return the complete persisted apply history without recent-window truncation (`BUG-912`).
   * @returns All persisted `MemoryApplyRecord` entries newest-first.
   */
  listAllApplies(): readonly MemoryApplyRecord[] {
    return listMemoryApplies(this.host.dataDir)
  }

  /**
   * Return the most recent persisted apply records for UI display slices.
   * @param limit - Maximum number of records to return (default 30).
   * @returns Up to `limit` newest `MemoryApplyRecord` entries.
   */
  listRecentApplies(limit = 30): readonly MemoryApplyRecord[] {
    return listMemoryApplies(this.host.dataDir).slice(0, Math.max(1, limit))
  }

  /**
   * Find the newest committed apply record linked to a memory proposal across the full apply
   * history (BUG-832: proposal revert must not be limited to the most recent 100 records).
   * @param proposalId - Memory proposal identifier.
   * @returns The matching committed record, or `undefined`.
   */
  findCommittedApplyForProposal(proposalId: string): MemoryApplyRecord | undefined {
    return listMemoryApplies(this.host.dataDir).find(r => r.proposalId === proposalId && r.status === 'committed')
  }

  /**
   * Return all unresolved `needs_attention` records paired with snapshot and disk contents.
   * @returns Array of `DreamNeedsAttentionView` entries for recovery UI.
   */
  getNeedsAttentionViews(): readonly DreamNeedsAttentionView[] {
    const boundary = openBrainBoundary(this.host, false)
    const attentionRecords = listMemoryApplies(this.host.dataDir).filter(r => r.status === 'needs_attention')
    return attentionRecords.map((record) => {
      const snap = readDreamSnapshot(this.host.dataDir, record.beforeSnapshot)
      const disk = readBrainFile(boundary, record.targetFile)
      const beforeText = readValueOrUndefined(snap)
      // fail-open-ok: read-only recovery view; disk errors do not overwrite | owner: cabinet-host | approver: arch | expires: 2027-06-30
      const currentText = disk.kind === 'ok' ? disk.content : undefined
      return {
        record,
        ...(beforeText !== undefined ? { beforeText } : {}),
        ...(currentText !== undefined ? { currentText } : {}),
      }
    })
  }

  /**
   * Apply one tracked memory mutation through `MemoryWriteFacade`.
   * @param input - Operation, target key, and optional optimistic SHA-256 check.
   * @returns Applied result with SHA-256, updated text, and `MemoryApplyRecord`.
   */
  async applyOperation(input: ApplyMemoryWriteInput): Promise<ApplyMemoryWriteResult> {
    if (input.lockHeld === true) {
      return this.applyOperationLocked(input)
    }
    await this.readyPromise
    return this.host.writeQueue.run('brain:all', () => this.applyOperationLocked(input))
  }

  /**
   * Undo one committed `MemoryApplyRecord` using its line-level inverse patch (`linePatch`).
   * @param opId - Identifier of the `MemoryApplyRecord` to revert.
   * @param opts - Optional lock-reentrancy flag when caller already holds `'brain:all'`.
   * @returns Undo outcome, escalating to `needs_attention` on external target-line drift.
   */
  async undoApply(opId: string, opts?: { readonly lockHeld?: boolean }): Promise<UndoMemoryApplyResult> {
    if (opts?.lockHeld === true) {
      return this.undoApplyLocked(opId)
    }
    await this.readyPromise
    return this.host.writeQueue.run('brain:all', () => this.undoApplyLocked(opId))
  }

  /**
   * Resolve a `needs_attention` record to one of the two terminal states.
   * @param opId - Identifier of the `needs_attention` apply record.
   * @param resolution - Chosen terminal resolution (`resolved_keep_current`, `resolved_reapplied`, or `resolved_force_reverted`).
   * @returns Updated apply record and disk state when reapplied.
   */
  async resolveNeedsAttention(
    opId: string,
    resolution: 'resolved_keep_current' | 'resolved_reapplied' | 'resolved_force_reverted',
  ): Promise<ResolveAttentionResult> {
    await this.readyPromise
    return this.host.writeQueue.run('brain:all', () => this.resolveNeedsAttentionLocked(opId, resolution))
  }

  /**
   * Rebuild `shared/dream/state.json` purely from authoritative `runs/` and `applies/` files.
   * @returns Reconstructed `DreamStateIndex`.
   */
  async rebuildStateIndex(): Promise<{ readonly ok: true; readonly state: DreamStateIndex }> {
    await this.readyPromise
    return this.host.writeQueue.run('brain:all', () => {
      const state = rebuildDreamStateFromDisk(this.host.dataDir)
      this.indexCorrupt = false
      this.indexCorruptReason = undefined
      return { ok: true as const, state }
    })
  }

  /**
   * Attach a created `proposalId` to an already-committed `MemoryApplyRecord` (inside `brain:all`).
   * @param opId - Committed apply record identifier.
   * @param proposalId - Linked `MemoryProposalRecord` identifier.
   */
  attachProposalIdLocked(opId: string, proposalId: string): void {
    const loaded = loadMemoryApply(this.host.dataDir, opId)
    if (loaded.kind !== 'ok') return
    saveMemoryApply(this.host.dataDir, { ...loaded.value, proposalId })
  }

  /**
   * Retire a committed apply record after the principal explicitly forgot its line.
   * The caller has already deleted the target line while holding `brain:all`; this only closes
   * the ledger (reverted + linked proposal + DREAM suppression) without restoring a snapshot.
   * @param opId - Committed apply record identifier.
   * @returns True when a committed record was retired.
   */
  retireCommittedApplyLocked(opId: string): boolean {
    const loaded = loadMemoryApply(this.host.dataDir, opId)
    if (loaded.kind !== 'ok' || loaded.value.status !== 'committed') return false
    const nowIso = new Date().toISOString()
    saveMemoryApply(this.host.dataDir, { ...loaded.value, status: 'reverted', updatedAt: nowIso })
    this.revertLinkedMemoryRecords(loaded.value, nowIso)
    return true
  }

  private recoverOnBootInternal(): void {
    const dataDir = this.host.dataDir
    const nowIso = new Date().toISOString()

    // 1. Validate state index strictly; quarantine on corruption without touching memory files.
    const loadedState = loadDreamState(dataDir)
    if (loadedState.kind === 'corrupt' || loadedState.kind === 'escaped' || loadedState.kind === 'unreadable') {
      const detail = describeFailure(loadedState) ?? loadedState.kind
      if (loadedState.kind === 'corrupt') quarantineCorruptDreamState(dataDir)
      this.indexCorrupt = true
      this.indexCorruptReason = detail
      appendDreamJournal(dataDir, {
        timestamp: nowIso,
        kind: 'index_corrupt',
        detail: loadedState.kind === 'corrupt'
          ? `Quarantined corrupt shared/dream/state.json during boot recovery: ${detail}`
          : `Refused to quarantine ${loadedState.kind} shared/dream/state.json during boot recovery: ${detail}`,
      })
    }

    // 2. Three-branch hash recovery for any unfinalized `intent` apply records.
    const boundary = openBrainBoundary(this.host, false)
    for (const rec of listMemoryApplies(dataDir)) {
      if (rec.status !== 'intent') continue
      const read = readBrainFile(boundary, rec.targetFile)
      if (read.kind === 'refused') {
        saveMemoryApply(dataDir, {
          ...rec,
          status: 'needs_attention',
          updatedAt: nowIso,
          lastError: read.error,
        })
        appendDreamJournal(dataDir, {
          timestamp: nowIso,
          kind: 'apply_recovered_needs_attention',
          opId: rec.opId,
          targetFile: rec.targetFile,
          detail: `Unable to read ${rec.targetFile} during boot recovery: ${read.error}`,
        })
        continue
      }
      const currentText = read.kind === 'absent' ? '' : read.content
      const currentHash = sha256TextHex(currentText)
      if (currentHash === rec.beforeHash) {
        saveMemoryApply(dataDir, {
          ...rec,
          status: 'reverted',
          updatedAt: nowIso,
          lastError: 'Aborted before disk write during crash recovery.',
        })
        appendDreamJournal(dataDir, {
          timestamp: nowIso,
          kind: 'apply_recovered_aborted',
          opId: rec.opId,
          targetFile: rec.targetFile,
          detail: `Crash recovery verified ${rec.targetFile} untouched (beforeHash matched); marked aborted/reverted.`,
        })
      } else if (currentHash === rec.afterHash) {
        saveMemoryApply(dataDir, {
          ...rec,
          status: 'committed',
          updatedAt: nowIso,
        })
        this.finalizeLinkedRecordsOnRecoveredCommit(rec)
        appendDreamJournal(dataDir, {
          timestamp: nowIso,
          kind: 'apply_recovered_committed',
          opId: rec.opId,
          targetFile: rec.targetFile,
          detail: `Crash recovery verified ${rec.targetFile} matched afterHash; finalized committed apply.`,
        })
      } else {
        saveMemoryApply(dataDir, {
          ...rec,
          status: 'needs_attention',
          updatedAt: nowIso,
          lastError: 'Target file modified externally during crash window.',
        })
        appendDreamJournal(dataDir, {
          timestamp: nowIso,
          kind: 'apply_recovered_needs_attention',
          opId: rec.opId,
          targetFile: rec.targetFile,
          detail: `Crash recovery found ${rec.targetFile} matched neither beforeHash nor afterHash; escalated to needs_attention.`,
        })
      }
    }

    // 2b. Finish linked ledger state for records that reached `committed` right before a crash but
    // never updated their proposal/conflict (symmetric with the intent branch above; idempotent).
    for (const rec of listMemoryApplies(dataDir)) {
      if (rec.status !== 'committed') continue
      if (rec.proposalId === undefined && rec.conflictId === undefined) continue
      if (this.finalizeLinkedRecordsOnRecoveredCommit(rec)) {
        appendDreamJournal(dataDir, {
          timestamp: nowIso,
          kind: 'apply_recovered_linked_records',
          opId: rec.opId,
          targetFile: rec.targetFile,
          detail: `Boot recovery finalized pending linked proposal/conflict for committed apply ${rec.opId}.`,
        })
      }
    }

    // 3. Mark any running DREAM runs from a prior process as interrupted (preserving staging checkpoints).
    for (const run of listDreamRuns(dataDir)) {
      if (run.status !== 'running') continue
      const staging = loadDreamStaging(dataDir, run.runId)
      const hasStaging = staging.kind === 'ok'
      saveDreamRun(dataDir, {
        ...run,
        status: 'interrupted',
        stage: hasStaging ? 'publish' : run.stage,
        checkpoint: hasStaging ? 'staging_ready' : (run.checkpoint ?? 'interrupted_on_boot'),
        updatedAt: nowIso,
      })
      appendDreamJournal(dataDir, {
        timestamp: nowIso,
        kind: 'run_recovered_interrupted',
        runId: run.runId,
        detail: hasStaging
          ? 'Boot recovery preserved staging plan for resume without re-running model.'
          : 'Boot recovery marked unfinished run as interrupted.',
      })
    }

    // 4. Retention pruning & clear stale activeRunId if index is healthy.
    pruneDreamRetention(dataDir, nowIso)
    if (!this.indexCorrupt && loadedState.kind === 'ok' && loadedState.value.activeRunId !== undefined) {
      const activeRun = loadDreamRun(dataDir, loadedState.value.activeRunId)
      if (activeRun.kind !== 'ok' || activeRun.value.status !== 'running') {
        const { activeRunId: _drop, ...rest } = loadedState.value
        saveDreamState(dataDir, { ...rest, updatedAt: nowIso })
      }
    }
  }

  /**
   * Restore linked proposal/conflict state and record a suppression after this apply record has
   * been undone or force-reverted (shared by the normal undo and needs_attention exit paths).
   */
  private revertLinkedMemoryRecords(rec: MemoryApplyRecord, nowIso: string): void {
    if (rec.proposalId !== undefined) {
      const loadedProps = loadMemoryProposals(this.host.dataDir)
      if (loadedProps.kind === 'ok' && loadedProps.value.some(p => p.id === rec.proposalId && p.status === 'applied')) {
        const nextProps = loadedProps.value.map(p => (p.id === rec.proposalId && p.status === 'applied'
          ? { ...p, status: 'reverted' as const }
          : p))
        saveMemoryProposals(this.host.dataDir, nextProps)
      }
    }

    if (rec.conflictId !== undefined) {
      const loadedConflicts = loadConflicts(this.host.dataDir)
      if (loadedConflicts.kind === 'ok' && loadedConflicts.value.some(c => c.id === rec.conflictId && c.status === 'accept_proposed')) {
        const nextConflicts = loadedConflicts.value.map((c) => {
          if (c.id === rec.conflictId && c.status === 'accept_proposed') {
            const { resolvedAt: _drop, ...rest } = c
            return { ...rest, status: 'pending' as const }
          }
          return c
        })
        saveConflicts(this.host.dataDir, nextConflicts)
      }
    }

    if (rec.opKey !== undefined && (rec.sourceKind === 'dream_apply' || rec.sourceKind === 'auto_clean')) {
      try {
        addDreamSuppression(this.host.dataDir, rec.opKey, 'reverted', nowIso)
      } catch (err) {
        cabinetLogger(undefined, 'dream').warn(
          `failed to record dream suppression after revert of ${rec.opId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }

  }

  private finalizeLinkedRecordsOnRecoveredCommit(rec: MemoryApplyRecord): boolean {
    const dataDir = this.host.dataDir
    let changed = false
    if (rec.proposalId !== undefined) {
      const loadedProps = loadMemoryProposals(dataDir)
      if (loadedProps.kind === 'ok' && loadedProps.value.some(p => p.id === rec.proposalId && p.status === 'pending')) {
        const nextProps = loadedProps.value.map(p => (p.id === rec.proposalId && p.status === 'pending'
          ? { ...p, status: 'applied' as const }
          : p))
        saveMemoryProposals(dataDir, nextProps)
        changed = true
      }
    }
    if (rec.conflictId !== undefined) {
      const loadedConflicts = loadConflicts(dataDir)
      if (loadedConflicts.kind === 'ok') {
        const target = loadedConflicts.value.find(c => c.id === rec.conflictId)
        if (target?.status === 'pending') {
          saveConflicts(dataDir, resolveConflict(loadedConflicts.value, rec.conflictId, 'accept_proposed'))
          changed = true
        }
      }
    }
    return changed
  }

  private async applyOperationLocked(input: ApplyMemoryWriteInput): Promise<ApplyMemoryWriteResult> {
    const boundary = openBrainBoundary(this.host, true)
    if (boundary.kind !== 'ok') {
      return {
        ok: false,
        status: boundary.kind === 'escaped' ? 403 : 500,
        error: describeFailure(boundary) ?? 'cabinet data directory unavailable.',
      }
    }
    const read = readBrainFile(boundary, input.canonicalKey)
    if (read.kind === 'refused') {
      return { ok: false, status: read.status, error: read.error }
    }
    const currentText = read.kind === 'absent' ? '' : read.content
    const currentSha = sha256TextHex(currentText)
    if (input.expectedSha256 !== undefined && input.expectedSha256 !== currentSha) {
      return {
        ok: false,
        status: 409,
        errorCode: 'file_modified',
        currentSha256: currentSha,
        error: `${input.canonicalKey} changed on disk; reload before saving.`,
      }
    }

    let nextText = currentText
    let normalizedBullet: string | undefined
    let replacedLine: string | undefined

    if (input.precomputedNextText !== undefined) {
      const capErr = checkMemoryCap(currentText, input.precomputedNextText, input.canonicalKey)
      if (capErr !== undefined) {
        return { ok: false, status: 422, errorCode: 'cap_exceeded', error: capErr }
      }
      nextText = input.precomputedNextText
    } else {
      const opRes = applyMemoryOperation(currentText, {
        operation: input.operation,
        ...(input.bullet !== undefined ? { bullet: input.bullet } : {}),
        ...(input.targetLines !== undefined ? { targetLines: input.targetLines } : {}),
        ...(input.replaces !== undefined ? { replaces: input.replaces } : {}),
        ...(input.untrustedContext !== undefined ? { untrustedContext: input.untrustedContext } : {}),
      }, input.canonicalKey)
      if (!opRes.ok) {
        const isMissing = opRes.error.includes('no longer present')
        return {
          ok: false,
          status: isMissing ? 409 : 422,
          ...(isMissing ? { errorCode: 'target_missing' as const } : {}),
          error: opRes.error,
        }
      }
      nextText = opRes.nextText
      normalizedBullet = opRes.normalizedBullet
      replacedLine = opRes.replacedLine
      if (!opRes.changed) {
        return {
          ok: true,
          changed: false,
          sha256: currentSha,
          text: currentText,
          ...(normalizedBullet !== undefined ? { normalizedBullet } : {}),
          ...(replacedLine !== undefined ? { replacedLine } : {}),
        }
      }
    }

    if (nextText === currentText) {
      return {
        ok: true,
        changed: false,
        sha256: currentSha,
        text: currentText,
        ...(normalizedBullet !== undefined ? { normalizedBullet } : {}),
        ...(replacedLine !== undefined ? { replacedLine } : {}),
      }
    }

    const nowIso = new Date().toISOString()
    const snap = writeDreamSnapshot(this.host.dataDir, currentText)
    const afterHash = sha256TextHex(nextText)
    const linePatch = computeLinePatch(currentText, nextText)
    const opId = `op-${randomUUID().slice(0, 12)}`
    const intentRecord: MemoryApplyRecord = {
      version: 1,
      opId,
      ...(input.proposalId !== undefined ? { proposalId: input.proposalId } : {}),
      ...(input.conflictId !== undefined ? { conflictId: input.conflictId } : {}),
      ...(input.dreamRunId !== undefined ? { dreamRunId: input.dreamRunId } : {}),
      ...(input.opKey !== undefined ? { opKey: input.opKey } : {}),
      sourceKind: input.sourceKind,
      targetFile: input.canonicalKey,
      status: 'intent',
      beforeHash: currentSha,
      afterHash,
      beforeSnapshot: snap.relPath,
      linePatch,
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    saveMemoryApply(this.host.dataDir, intentRecord)

    const written = await writeBrainFile(boundary, input.canonicalKey, nextText)
    if (!written.ok) {
      saveMemoryApply(this.host.dataDir, {
        ...intentRecord,
        status: 'reverted',
        updatedAt: new Date().toISOString(),
        lastError: written.error,
      })
      return { ok: false, status: written.status, error: written.error }
    }

    const committed: MemoryApplyRecord = {
      ...intentRecord,
      status: 'committed',
      updatedAt: new Date().toISOString(),
    }
    saveMemoryApply(this.host.dataDir, committed)
    appendDreamJournal(this.host.dataDir, {
      timestamp: committed.updatedAt,
      kind: input.sourceKind,
      opId,
      ...(input.dreamRunId !== undefined ? { runId: input.dreamRunId } : {}),
      targetFile: input.canonicalKey,
      detail: input.summary ?? `Applied ${input.operation} on ${input.canonicalKey}`,
    })

    const seatScope = seatIdFromBrainKey(input.canonicalKey)
    this.host.recordMemoryChange(
      input.summary ?? `${input.canonicalKey}: ${normalizedBullet ?? input.operation}`,
      seatScope !== undefined ? { seatId: seatScope } : undefined,
    )

    return {
      ok: true,
      changed: true,
      sha256: afterHash,
      text: nextText,
      record: committed,
      ...(normalizedBullet !== undefined ? { normalizedBullet } : {}),
      ...(replacedLine !== undefined ? { replacedLine } : {}),
    }
  }

  private loadRecordAndBoundary(opId: string, expectedStatus: MemoryApplyRecord['status']):
    | {
      readonly ok: true
      readonly record: MemoryApplyRecord
      readonly boundary: NonNullable<ReturnType<typeof openBrainBoundary>>
      readonly currentText: string
    }
    | { readonly ok: false; readonly status: 403 | 404 | 409 | 500; readonly error: string } {
    const loaded = loadMemoryApply(this.host.dataDir, opId)
    if (loaded.kind === 'absent') {
      return { ok: false, status: 404, error: `Apply record not found: ${opId}` }
    }
    if (loaded.kind !== 'ok') {
      return { ok: false, status: 500, error: describeFailure(loaded) ?? 'Cannot read apply record.' }
    }
    const rec = loaded.value
    if (rec.status !== expectedStatus) {
      return { ok: false, status: 409, error: `Apply ${rec.opId} cannot transition from status "${rec.status}".` }
    }
    const boundary = openBrainBoundary(this.host, true)
    if (boundary.kind !== 'ok') {
      return {
        ok: false,
        status: boundary.kind === 'escaped' ? 403 : 500,
        error: describeFailure(boundary) ?? 'cabinet data directory unavailable.',
      }
    }
    const read = readBrainFile(boundary, rec.targetFile)
    if (read.kind === 'refused') {
      return { ok: false, status: read.status, error: read.error }
    }
    return {
      ok: true,
      record: rec,
      boundary,
      currentText: read.kind === 'absent' ? '' : read.content,
    }
  }

  private async undoApplyLocked(opId: string): Promise<UndoMemoryApplyResult> {
    const pre = this.loadRecordAndBoundary(opId, 'committed')
    if (!pre.ok) return pre
    const { record: rec, boundary, currentText } = pre
    const inverse = applyInverseLinePatch(currentText, rec.linePatch, rec.targetFile)
    const nowIso = new Date().toISOString()

    if (!inverse.ok) {
      if (inverse.reason === 'target_line_modified') {
        const escalated: MemoryApplyRecord = {
          ...rec,
          status: 'needs_attention',
          updatedAt: nowIso,
          lastError: inverse.error,
        }
        // Resolve the optional recovery snapshot before either durable write; a corrupt snapshot
        // must not turn a successfully recorded needs_attention state into a failed response.
        const snap = readDreamSnapshot(this.host.dataDir, rec.beforeSnapshot)
        const beforeText = readValueOrUndefined(snap)
        saveMemoryApply(this.host.dataDir, escalated)
        appendDreamJournal(this.host.dataDir, {
          timestamp: nowIso,
          kind: 'undo_needs_attention',
          opId: rec.opId,
          targetFile: rec.targetFile,
          detail: inverse.error,
        })
        return {
          ok: false,
          status: 409,
          errorCode: 'needs_attention',
          record: escalated,
          ...(beforeText !== undefined ? { beforeText } : {}),
          currentText,
          error: inverse.error,
        }
      }
      return { ok: false, status: inverse.reason === 'cap_exceeded' ? 422 : 409, error: inverse.error }
    }

    writeDreamSnapshot(this.host.dataDir, currentText)
    const written = await writeBrainFile(boundary, rec.targetFile, inverse.nextText)
    if (!written.ok) {
      return { ok: false, status: written.status, error: written.error }
    }

    const updated: MemoryApplyRecord = {
      ...rec,
      status: 'reverted',
      updatedAt: nowIso,
    }
    saveMemoryApply(this.host.dataDir, updated)

    this.revertLinkedMemoryRecords(rec, nowIso)

    appendDreamJournal(this.host.dataDir, {
      timestamp: nowIso,
      kind: 'undo_committed',
      opId: rec.opId,
      targetFile: rec.targetFile,
      detail: `Reverted ${rec.opId} on ${rec.targetFile}`,
    })
    const undoSeatScope = seatIdFromBrainKey(rec.targetFile)
    this.host.recordMemoryChange(
      `Reverted ${rec.targetFile}: ${rec.summary ?? rec.opId}`,
      undoSeatScope !== undefined ? { seatId: undoSeatScope } : undefined,
    )

    return {
      ok: true,
      record: updated,
      sha256: sha256TextHex(inverse.nextText),
      text: inverse.nextText,
    }
  }

  private async resolveNeedsAttentionLocked(
    opId: string,
    resolution: 'resolved_keep_current' | 'resolved_reapplied' | 'resolved_force_reverted',
  ): Promise<ResolveAttentionResult> {
    const pre = this.loadRecordAndBoundary(opId, 'needs_attention')
    if (!pre.ok) return pre
    const { record: rec, boundary, currentText } = pre

    const nowIso = new Date().toISOString()
    if (resolution === 'resolved_keep_current') {
      const updated: MemoryApplyRecord = {
        ...rec,
        status: 'resolved_keep_current',
        updatedAt: nowIso,
      }
      saveMemoryApply(this.host.dataDir, updated)
      appendDreamJournal(this.host.dataDir, {
        timestamp: nowIso,
        kind: 'needs_attention_keep_current',
        opId: rec.opId,
        targetFile: rec.targetFile,
        detail: `Principal resolved ${rec.opId} by keeping current disk content.`,
      })
      return { ok: true, record: updated }
    }

    if (resolution === 'resolved_force_reverted') {
      // BUG-696: the recovery tab's 「强制回滚到修改前」 must restore the PRE-EDIT snapshot, not
      // replay the intended change forward (`resolved_reapplied`).
      const snap = readDreamSnapshot(this.host.dataDir, rec.beforeSnapshot)
      if (snap.kind !== 'ok') {
        return { ok: false, status: 500, error: `Cannot read pre-edit snapshot "${rec.beforeSnapshot}" for ${rec.opId}.` }
      }
      const nextText = snap.value
      const capErr = checkMemoryCap(currentText, nextText, rec.targetFile)
      if (capErr !== undefined) return { ok: false, status: 422, error: capErr }
      writeDreamSnapshot(this.host.dataDir, currentText)
      const written = await writeBrainFile(boundary, rec.targetFile, nextText)
      if (!written.ok) return { ok: false, status: written.status, error: written.error }

      const nextHash = sha256TextHex(nextText)
      const updated: MemoryApplyRecord = {
        ...rec,
        status: 'resolved_force_reverted',
        afterHash: nextHash,
        updatedAt: nowIso,
      }
      saveMemoryApply(this.host.dataDir, updated)
      this.revertLinkedMemoryRecords(rec, nowIso)

      appendDreamJournal(this.host.dataDir, {
        timestamp: nowIso,
        kind: 'needs_attention_force_reverted',
        opId: rec.opId,
        targetFile: rec.targetFile,
        detail: `Principal resolved ${rec.opId} by force-reverting to the pre-edit snapshot.`,
      })
      const revertSeatScope = seatIdFromBrainKey(rec.targetFile)
      this.host.recordMemoryChange(
        `Force-reverted ${rec.targetFile}: ${rec.summary ?? rec.opId}`,
        revertSeatScope !== undefined ? { seatId: revertSeatScope } : undefined,
      )
      return { ok: true, record: updated, sha256: nextHash, text: nextText }
    }

    const nextText = replayLinePatchForward(currentText, rec.linePatch)
    const capErr = checkMemoryCap(currentText, nextText, rec.targetFile)
    if (capErr !== undefined) {
      return { ok: false, status: 422, error: capErr }
    }

    writeDreamSnapshot(this.host.dataDir, currentText)
    const written = await writeBrainFile(boundary, rec.targetFile, nextText)
    if (!written.ok) {
      return { ok: false, status: written.status, error: written.error }
    }

    const nextHash = sha256TextHex(nextText)
    const updated: MemoryApplyRecord = {
      ...rec,
      status: 'resolved_reapplied',
      afterHash: nextHash,
      updatedAt: nowIso,
    }
    saveMemoryApply(this.host.dataDir, updated)
    this.finalizeLinkedRecordsOnRecoveredCommit(updated)
    appendDreamJournal(this.host.dataDir, {
      timestamp: nowIso,
      kind: 'needs_attention_reapplied',
      opId: rec.opId,
      targetFile: rec.targetFile,
      detail: `Principal resolved ${rec.opId} by reapplying intended memory change.`,
    })
    const reapplySeatScope = seatIdFromBrainKey(rec.targetFile)
    this.host.recordMemoryChange(
      `Reapplied ${rec.targetFile}: ${rec.summary ?? rec.opId}`,
      reapplySeatScope !== undefined ? { seatId: reapplySeatScope } : undefined,
    )

    return { ok: true, record: updated, sha256: nextHash, text: nextText }
  }
}
