/** Shared observable client store over authenticated document-relative `/api/cabinet.*` routes. */
import type { CabinetManifest, DeliverableBundleView, DeliverableFileView, DispatchRecord, IfcAuditEntry, MatterRecord, MemoryConflict, MemoryProposalRecord, ResolvedKnowledgeCollection, RoutineSpec, SeatSpec } from 'cabinet-core'
import { reactSurface } from './chrome/runtime'

export interface CabinetScheduleSummary { readonly id: string; readonly title: string; readonly scheduledAt?: string; readonly kind?: string }
export interface CabinetDeliverableSummary { readonly dir: string; readonly title: string; readonly files: readonly string[]; readonly updatedAt: string; readonly verified?: boolean; /** BUG-116: `seat-declared` means the host could not re-derive the seat's verification record. */ readonly verificationTrust?: 'host-recomputed' | 'seat-declared'; readonly factCount?: number; readonly authorSeatId?: string; readonly authorLabel?: string }
export interface CabinetVerificationPayload { readonly header?: string; readonly rows: readonly { readonly label: string; readonly value: string; readonly ok?: boolean }[]; readonly trust?: 'host-recomputed' | 'seat-declared'; readonly trustReason?: string }
export interface DeskRelocateFeedback { readonly state: 'relocating' | 'done'; readonly deskDir: string; readonly warnings?: readonly string[]; readonly warningCodes?: readonly string[]; readonly migratedFiles?: number; readonly skippedConflicts?: number; readonly at: number }
export interface InboxArrivalSummary { readonly id: string; readonly fileName: string; readonly relativePath: string; readonly sizeBytes: number; readonly detectedAt: string; readonly status: string }
export interface SessionTurnIntentView { readonly depthMode: 'quick' | 'deep'; readonly explicitDepth?: boolean; readonly delegateSeatId?: string }
export interface CabinetStateSnapshot {
  readonly ready: boolean; readonly loading: boolean; readonly error?: string | undefined; readonly dataDir: string; readonly deskDir: string; readonly primarySeatId?: string
  readonly manifest: CabinetManifest; readonly conflicts: readonly MemoryConflict[]; readonly auditTail: readonly IfcAuditEntry[]
  readonly deliverables: readonly CabinetDeliverableSummary[]; readonly schedulesBySeat: Readonly<Record<string, readonly CabinetScheduleSummary[]>>; readonly knowledgeBySeat?: Readonly<Record<string, readonly ResolvedKnowledgeCollection[]>>
  readonly seatBlankById?: Readonly<Record<string, boolean>>; readonly primaryTopicSessionIds?: readonly string[]; readonly matters?: readonly MatterRecord[]; readonly turnIntentBySession?: Readonly<Record<string, SessionTurnIntentView>>; readonly activeDispatches?: readonly DispatchRecord[]; readonly recentDispatches?: readonly DispatchRecord[]; readonly memoryProposals?: readonly MemoryProposalRecord[]; readonly memoryProposalHistory?: readonly MemoryProposalRecord[]; readonly inboxArrivals?: readonly InboxArrivalSummary[]; readonly routines?: readonly RoutineSpec[]
  readonly relocate?: DeskRelocateFeedback | undefined; readonly relocatedAt?: number | undefined; readonly rotatingSeatId?: string | undefined
}
const EMPTY_STATE: CabinetStateSnapshot = { ready: false, loading: false, dataDir: '', deskDir: '', manifest: { schemaVersion: 1, revision: 0, seats: [] }, conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, primaryTopicSessionIds: [], matters: [], turnIntentBySession: {}, activeDispatches: [], recentDispatches: [], memoryProposals: [], memoryProposalHistory: [], inboxArrivals: [], routines: [] }
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export class CabinetApiError extends Error {
  constructor(message: string, readonly status: number, readonly errorCode?: string) {
    super(message)
    this.name = 'CabinetApiError'
  }
}

async function readJsonPayload<T>(res: Response): Promise<T & { ok?: boolean; error?: string; errorCode?: string }> {
  const raw = await res.text(); try { return JSON.parse(raw) as T & { ok?: boolean; error?: string; errorCode?: string } } catch { throw new CabinetApiError(`HTTP ${String(res.status)}`, res.status) }
}
async function callJson<T>(fetchFn: FetchLike, url: string, body?: unknown): Promise<T> {
  const res = await fetchFn(url, body === undefined ? { method: 'GET' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await readJsonPayload<T>(res); if (!res.ok || data.ok === false) throw new CabinetApiError(data.error ?? `HTTP ${String(res.status)}`, res.status, data.errorCode); return data
}

export class CabinetClientStore {
  private snapshot: CabinetStateSnapshot = EMPTY_STATE
  private readonly listeners = new Set<() => void>()
  private readonly probedSids = new Map<string, number>()
  private mutationEpoch = 0
  private activeMutations = 0
  private droppedRefresh = false
  private refreshSeq = 0
  constructor(private readonly fetchFn: FetchLike = (input, init) => fetch(input, init)) {}
  readonly getSnapshot = (): CabinetStateSnapshot => this.snapshot
  readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  probeUnknownSession(sessionId: string | undefined): void {
    if (!sessionId || !this.snapshot.ready) return
    if (findSeatBySession(this.snapshot, sessionId) !== undefined || findMatterBySession(this.snapshot, sessionId) !== undefined || this.snapshot.primaryTopicSessionIds?.includes(sessionId)) return
    const now = Date.now(); if (now - (this.probedSids.get(sessionId) ?? 0) < 3_000) return
    this.probedSids.set(sessionId, now); void this.refresh(true)
  }
  private publish(next: CabinetStateSnapshot): void { this.snapshot = next; for (const fn of [...this.listeners]) fn() }
  setError(error?: string): void { this.publish({ ...this.snapshot, error }) }
  clearRelocateFeedback(): void { if (this.snapshot.relocate !== undefined || this.snapshot.relocatedAt !== undefined) this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined }) }
  private async trackMutation<T>(fn: () => Promise<T>): Promise<T> {
    this.mutationEpoch += 1; this.activeMutations += 1
    try { return await fn() } finally {
      this.mutationEpoch += 1; this.activeMutations -= 1
      if (this.activeMutations === 0 && this.droppedRefresh) { this.droppedRefresh = false; void this.refresh(true) }
    }
  }
  private applyOrRefresh(key: 'memoryProposals' | 'routines' | 'matters', val: unknown): Promise<void> { if (val === undefined) return this.refresh(true); this.publish({ ...this.snapshot, [key]: val }); return Promise.resolve() }
  async refresh(silent = false): Promise<void> {
    const seq = ++this.refreshSeq, epoch = this.mutationEpoch; this.droppedRefresh = false
    if (!silent) this.publish({ ...this.snapshot, loading: true, error: undefined })
    try {
      const data = await callJson<Omit<CabinetStateSnapshot, 'ready' | 'loading' | 'error'>>(this.fetchFn, 'api/cabinet.state')
      if (seq !== this.refreshSeq) return
      if (epoch !== this.mutationEpoch) {
        if (this.snapshot.loading) this.publish({ ...this.snapshot, loading: false })
        if (this.activeMutations > 0) this.droppedRefresh = true
        else queueMicrotask(() => { if (seq === this.refreshSeq) void this.refresh(true) })
        return
      }
      const { relocate, relocatedAt, rotatingSeatId } = this.snapshot
      this.publish({ ready: true, loading: false, ...data, ...(relocate ? { relocate } : {}), ...(relocatedAt !== undefined ? { relocatedAt } : {}), ...(rotatingSeatId ? { rotatingSeatId } : {}) })
    } catch (err) {
      if (seq !== this.refreshSeq) return
      if (!silent && epoch === this.mutationEpoch) this.publish({ ...this.snapshot, loading: false, error: err instanceof Error ? err.message : String(err) })
      else if (this.snapshot.loading) this.publish({ ...this.snapshot, loading: false })
    }
  }
  async mutateSeat(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const rotId = payload.action === 'rotate' && typeof payload.seatId === 'string' ? payload.seatId : undefined
    if (rotId) this.publish({ ...this.snapshot, rotatingSeatId: rotId, error: undefined })
    return this.trackMutation(async () => { const res = await callJson<Record<string, unknown>>(this.fetchFn, 'api/cabinet.seat', payload); await this.refresh(); return res }).finally(() => {
      if (rotId && this.snapshot.rotatingSeatId === rotId) this.publish({ ...this.snapshot, rotatingSeatId: undefined })
    })
  }
  deskOp(payload: { readonly action: 'validate' | 'relocate'; readonly deskDir: string }): Promise<{ readonly ok: boolean; readonly error?: string; readonly errorCode?: string; readonly forbiddenReason?: string; readonly warnings?: readonly string[]; readonly warningCodes?: readonly string[]; readonly deskDir?: string; readonly migration?: { readonly migratedFiles: number; readonly skippedConflicts: number } }> {
    const isReloc = payload.action === 'relocate'
    if (isReloc) this.publish({ ...this.snapshot, relocate: { state: 'relocating', deskDir: payload.deskDir, at: Date.now() }, relocatedAt: undefined })
    return this.trackMutation(async () => {
      const res = await this.fetchFn('api/cabinet.desk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      const data = await readJsonPayload<{ ok: boolean; error?: string; errorCode?: string; forbiddenReason?: string; warnings?: readonly string[]; warningCodes?: readonly string[]; deskDir?: string; migration?: { migratedFiles: number; skippedConflicts: number } }>(res)
      if (!res.ok && data.ok !== false) throw new CabinetApiError(data.error ?? `HTTP ${String(res.status)}`, res.status, data.errorCode)
      if (isReloc) {
        if (data.ok) { const at = Date.now(); this.publish({ ...this.snapshot, relocate: { state: 'done', deskDir: data.deskDir ?? payload.deskDir, ...(data.warnings ? { warnings: data.warnings } : {}), ...(data.warningCodes ? { warningCodes: data.warningCodes } : {}), ...(data.migration ? { migratedFiles: data.migration.migratedFiles, skippedConflicts: data.migration.skippedConflicts } : {}), at }, relocatedAt: at }); await this.refresh() }
        else { this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined }) }
      }
      return data
    }).catch(err => { if (isReloc) this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined }); throw err })
  }
  openSeatDirect(seatId: string): Promise<string> { return this.trackMutation(async () => { const res = await callJson<{ readonly sessionId: string }>(this.fetchFn, 'api/cabinet.seat-direct', { seatId }); await this.refresh(true); return res.sessionId }) }
  resolveMemoryProposal(id: string, action: 'confirm' | 'revert' | 'dismiss'): Promise<{ readonly conflictQueued?: boolean }> { return this.trackMutation(async () => { const res = await callJson<{ readonly conflictQueued?: boolean }>(this.fetchFn, 'api/cabinet.memory-proposal', { id, action }); await this.refresh(true); return res }) }
  /** BUG-114: 延期 / 作废 / 改口径 on an overdue commitment. */
  commitmentsOp(payload: { readonly action: 'postpone' | 'cancel' | 'edit'; readonly id: string; readonly days?: number; readonly text?: string }): Promise<void> { return this.trackMutation(async () => { await callJson(this.fetchFn, 'api/cabinet.commitments', payload); await this.refresh(true) }) }
  inboxOp(id: string, action: 'dismiss' | 'dispatch', prompt?: string): Promise<{ readonly sessionId?: string }> { return this.trackMutation(async () => { const res = await callJson<{ readonly sessionId?: string }>(this.fetchFn, 'api/cabinet.inbox', { id, action, ...(prompt ? { prompt } : {}) }); await this.refresh(true); return res }) }
  dismissDispatch(dispatchId: string): Promise<void> { return this.trackMutation(async () => { await callJson(this.fetchFn, 'api/cabinet.dispatch', { dispatchId, action: 'dismiss' }); await this.refresh(true) }) }
  pinMemory(sessionId: string, messageId?: string, text?: string): Promise<MemoryProposalRecord> { return this.trackMutation(async () => { const res = await callJson<{ readonly proposal: MemoryProposalRecord; readonly memoryProposals?: readonly MemoryProposalRecord[] }>(this.fetchFn, 'api/cabinet.pin-memory', { sessionId, ...(messageId ? { messageId } : {}), ...(text ? { text } : {}) }); await this.applyOrRefresh('memoryProposals', res.memoryProposals); return res.proposal }) }
  toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec> { return this.trackMutation(async () => { const res = await callJson<{ readonly routine: RoutineSpec; readonly routines?: readonly RoutineSpec[] }>(this.fetchFn, 'api/cabinet.routine', { action: 'toggle', id, enabled }); await this.applyOrRefresh('routines', res.routines); return res.routine }) }
  runRoutine(id: string): Promise<{ readonly routine: RoutineSpec; readonly sessionId?: string; readonly seatId: string; readonly skipped?: boolean; readonly notice?: string }> { return this.trackMutation(async () => { const res = await callJson<{ readonly routine: RoutineSpec; readonly sessionId?: string; readonly seatId: string; readonly skipped?: boolean; readonly notice?: string; readonly routines?: readonly RoutineSpec[] }>(this.fetchFn, 'api/cabinet.routine', { action: 'run', id }); await this.applyOrRefresh('routines', res.routines); return res }) }
  createRoutine(routine: Record<string, unknown>): Promise<RoutineSpec> { return this.trackMutation(async () => { const res = await callJson<{ readonly routine: RoutineSpec; readonly routines?: readonly RoutineSpec[] }>(this.fetchFn, 'api/cabinet.routine', { action: 'create', routine }); await this.applyOrRefresh('routines', res.routines); return res.routine }) }
  deleteRoutine(id: string): Promise<void> { return this.trackMutation(async () => { const res = await callJson<{ readonly routines?: readonly RoutineSpec[] }>(this.fetchFn, 'api/cabinet.routine', { action: 'delete', id }); await this.applyOrRefresh('routines', res.routines) }) }
  createMatter(payload: { readonly title: string; readonly brief: string; readonly initialSeat?: string }): Promise<MatterRecord> { return this.trackMutation(async () => { const res = await callJson<{ readonly matter: MatterRecord; readonly matters?: readonly MatterRecord[] }>(this.fetchFn, 'api/cabinet.matter', { action: 'create', ...payload }); await this.applyOrRefresh('matters', res.matters); return res.matter }) }
  private matterOp(action: 'close-and-archive' | 'reopen', matterId: string): Promise<MatterRecord> { return this.trackMutation(async () => { const res = await callJson<{ readonly matter: MatterRecord; readonly matters?: readonly MatterRecord[] }>(this.fetchFn, 'api/cabinet.matter', { action, matterId }); await this.applyOrRefresh('matters', res.matters); return res.matter }) }
  closeMatter(matterId: string): Promise<MatterRecord> { return this.matterOp('close-and-archive', matterId) }
  reopenMatter(matterId: string): Promise<MatterRecord> { return this.matterOp('reopen', matterId) }
  /** BUG-110: answer a matter's pending decisions from the Lobby (whole list when `itemId` is omitted). */
  answerMatterPendingItems(payload: { readonly matterId: string; readonly itemId?: string; readonly answer?: string }): Promise<MatterRecord> { return this.trackMutation(async () => { const res = await callJson<{ readonly matter: MatterRecord; readonly matters?: readonly MatterRecord[] }>(this.fetchFn, 'api/cabinet.matter', { action: 'answer-pending', ...payload }); await this.applyOrRefresh('matters', res.matters); return res.matter }) }
  /** BUG-097: viewing a matter thread clears its unread badge. */
  markMatterSeen(matterId: string): Promise<void> { return this.trackMutation(async () => { const res = await callJson<{ readonly matter: MatterRecord; readonly matters?: readonly MatterRecord[] }>(this.fetchFn, 'api/cabinet.matter', { action: 'seen', matterId }); if (res.matters !== undefined) this.publish({ ...this.snapshot, matters: res.matters }) }) }
  setTurnIntent(sessionId: string, patch: { readonly depthMode?: 'quick' | 'deep'; readonly delegateSeatId?: string | null }): Promise<SessionTurnIntentView> {
    const prevMap = this.snapshot.turnIntentBySession ?? {}, hadPrev = Object.prototype.hasOwnProperty.call(prevMap, sessionId), prev = prevMap[sessionId] ?? { depthMode: 'quick' as const }
    const optimistic: SessionTurnIntentView = { depthMode: patch.depthMode ?? prev.depthMode, ...(patch.delegateSeatId === null ? {} : patch.delegateSeatId !== undefined ? { delegateSeatId: patch.delegateSeatId } : (prev.delegateSeatId ? { delegateSeatId: prev.delegateSeatId } : {})) }
    this.publish({ ...this.snapshot, turnIntentBySession: { ...prevMap, [sessionId]: optimistic } })
    return this.trackMutation(async () => {
      try {
        const res = await callJson<{ readonly intent: SessionTurnIntentView; readonly turnIntentBySession?: Readonly<Record<string, SessionTurnIntentView>> }>(this.fetchFn, 'api/cabinet.turn-intent', { sessionId, ...patch })
        this.publish({ ...this.snapshot, turnIntentBySession: res.turnIntentBySession ?? { ...(this.snapshot.turnIntentBySession ?? {}), [sessionId]: res.intent } })
        return res.intent
      } catch (err) {
        const rolled = { ...(this.snapshot.turnIntentBySession ?? {}) }; if (hadPrev) rolled[sessionId] = prev; else delete rolled[sessionId]
        this.publish({ ...this.snapshot, turnIntentBySession: rolled }); throw err
      }
    })
  }
  readFile(key: string): Promise<{ readonly key: string; readonly content: string; readonly sha256?: string }> { return callJson(this.fetchFn, `api/cabinet.file?${new URLSearchParams({ key })}`) }
  saveFile(key: string, content: string, expectedSha256?: string): Promise<void> { return this.trackMutation(async () => { await callJson(this.fetchFn, 'api/cabinet.file', { key, content, ...(expectedSha256 !== undefined ? { expectedSha256 } : {}) }); await this.refresh(true) }) }
  resolveConflict(id: string, resolution: 'keep_existing' | 'accept_proposed', confirmUntrusted = false): Promise<{ readonly writtenFileKey?: string }> { return this.trackMutation(async () => { const res = await callJson<{ readonly writtenFileKey?: string }>(this.fetchFn, 'api/cabinet.conflict', { id, resolution, ...(confirmUntrusted ? { confirmUntrusted: true } : {}) }); await this.refresh(); return res }) }
  readDeliverable(dir: string, file?: string): Promise<{ readonly bundle: DeliverableBundleView; readonly scriptFile?: string; readonly scriptContent?: string; readonly verification?: CabinetVerificationPayload }> { return callJson(this.fetchFn, `api/cabinet.deliverable?${new URLSearchParams({ dir, ...(file ? { file } : {}) })}`) }
  readSource(target: string, dir?: string): Promise<DeliverableFileView> { return callJson(this.fetchFn, `api/cabinet.source?${new URLSearchParams({ target, ...(dir ? { dir } : {}) })}`) }
}
export const isDispatchRunning = (d: Pick<DispatchRecord, 'status'>): boolean => d.status === 'queued' || d.status === 'running'
export const isDispatchAlert = (d: Pick<DispatchRecord, 'status'>): boolean => d.status === 'waiting_approval' || d.status === 'interrupted'
export function mergeDispatches(state: CabinetStateSnapshot): readonly DispatchRecord[] {
  const out: DispatchRecord[] = [], seen = new Set<string>()
  for (const d of [...(state.activeDispatches ?? []), ...(state.recentDispatches ?? [])]) {
    if (!seen.has(d.dispatchId)) { seen.add(d.dispatchId); out.push(d) }
  }
  return out
}
export const isSeatRunning = (state: CabinetStateSnapshot, seatId: string): boolean => (state.activeDispatches ?? []).some(d => d.toSeatId === seatId && isDispatchRunning(d))
export const countAlertDispatches = (state: CabinetStateSnapshot): number => (state.activeDispatches ?? []).filter(isDispatchAlert).length

export const findSeatBySession = (state: CabinetStateSnapshot, sessionId: string): SeatSpec | undefined => state.manifest.seats.find(s => s.currentSessionId === sessionId)
export const findMatterBySession = (state: CabinetStateSnapshot, sessionId?: string): MatterRecord | undefined => sessionId === undefined ? undefined : (state.matters ?? []).find(m => m.sessionId === sessionId)
export const findMatterById = (state: CabinetStateSnapshot, matterId?: string): MatterRecord | undefined => matterId === undefined ? undefined : (state.matters ?? []).find(m => m.matterId === matterId)
export const isMatterSession = (state: CabinetStateSnapshot, sessionId?: string): boolean => findMatterBySession(state, sessionId) !== undefined
export const isMatterUnread = (m: MatterRecord): boolean => m.status !== 'archived' && m.lastReplyAt !== undefined && (m.lastSeenAt === undefined || m.lastReplyAt > m.lastSeenAt)
export const isPrimaryTopicSession = (state: CabinetStateSnapshot, sessionId?: string): boolean => sessionId !== undefined && findSeatBySession(state, sessionId) === undefined && findMatterBySession(state, sessionId) === undefined && (state.primaryTopicSessionIds?.includes(sessionId) ?? false)
export const isPrimarySurfaceSession = (state: CabinetStateSnapshot, sessionId: string | undefined): boolean => {
  if (sessionId === undefined) return false
  const primary = findPrimarySeat(state)
  if (primary === undefined) return false
  const seat = findSeatBySession(state, sessionId)
  return (seat !== undefined && seat.id === primary.id) || isMatterSession(state, sessionId) || isPrimaryTopicSession(state, sessionId)
}
export const findPrimarySeat = (state: CabinetStateSnapshot): SeatSpec | undefined => {
  const en = state.manifest.seats.filter(s => s.disabled !== true)
  return (state.primarySeatId ? en.find(s => s.id === state.primarySeatId) : undefined) ?? en.find(s => s.primary === true) ?? en.find(s => s.canDispatch) ?? en[0]
}
export function useCabinetState(store: CabinetClientStore): CabinetStateSnapshot {
  const { useEffect, useState } = reactSurface()
  const [snap, setSnap] = useState<CabinetStateSnapshot>(store.getSnapshot)
  useEffect(() => { setSnap(store.getSnapshot()); return store.subscribe(() => setSnap(store.getSnapshot())) }, [store])
  return snap
}
