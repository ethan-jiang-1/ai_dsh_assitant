/** Shared observable client store over authenticated document-relative `/api/cabinet.*` routes. */
import type { CabinetManifest, DeliverableBundleView, DeliverableFileView, DispatchRecord, GrowthProposalRecord, GrowthTelemetryStore, IfcAuditEntry, KnowledgeSearchHit, MatterRecord,
  MemoryConflict, MemoryProposalRecord, ResolvedKnowledgeCollection, RoutineSpec, SeatSpec } from 'cabinet-core'
import { reactSurface } from './chrome/runtime'

export interface CabinetScheduleSummary { id: string; title: string; scheduledAt?: string; kind?: string; sessionId?: string; scopeTitle?: string; targetKind?: 'session' | 'new' }
export interface CabinetDeliverableSummary { dir: string;
  title: string;
  files: readonly string[];
  updatedAt: string;
  verified?: boolean;
  verificationTrust?: 'host-recomputed' | 'seat-declared';
  factCount?: number;
  authorSeatId?: string;
  authorLabel?: string }
export interface CabinetVerificationPayload { header?: string; rows: readonly { label: string; value: string; ok?: boolean }[]; trust?: 'host-recomputed' | 'seat-declared'; trustReason?: string }
export interface DeskRelocateFeedback { state: 'relocating' | 'done';
  deskDir: string;
  warnings?: readonly string[];
  warningCodes?: readonly string[];
  migratedFiles?: number;
  skippedConflicts?: number;
  at: number }
export interface InboxArrivalSummary { id: string; fileName: string; relativePath: string; sizeBytes: number; detectedAt: string; status: string }
export interface SessionTurnIntentView { depthMode: 'quick' | 'deep'; explicitDepth?: boolean; delegateSeatId?: string }
export interface CabinetStateSnapshot {
  ready: boolean; loading: boolean; error?: string | undefined; dataDir: string; deskDir: string; primarySeatId?: string
  manifest: CabinetManifest; conflicts: readonly MemoryConflict[]; auditTail: readonly IfcAuditEntry[]
  deliverables: readonly CabinetDeliverableSummary[]
  schedulesBySeat: Readonly<Record<string, readonly CabinetScheduleSummary[]>>
  knowledgeBySeat?: Readonly<Record<string, readonly ResolvedKnowledgeCollection[]>>
  seatBlankById?: Readonly<Record<string, boolean>>
  primaryTopicSessionIds?: readonly string[]
  matters?: readonly MatterRecord[]
  turnIntentBySession?: Readonly<Record<string, SessionTurnIntentView>>
  activeDispatches?: readonly DispatchRecord[]; recentDispatches?: readonly DispatchRecord[]
  memoryProposals?: readonly MemoryProposalRecord[]; memoryProposalHistory?: readonly MemoryProposalRecord[]
  growthProposals?: readonly GrowthProposalRecord[]; growthTelemetry?: GrowthTelemetryStore
  inboxArrivals?: readonly InboxArrivalSummary[]; routines?: readonly RoutineSpec[]
  relocate?: DeskRelocateFeedback | undefined; relocatedAt?: number | undefined; rotatingSeatId?: string | undefined
}
const EMPTY_STATE: CabinetStateSnapshot = { ready: false, loading: false, dataDir: '', deskDir: '', manifest: { schemaVersion: 1, revision: 0, seats: [] }, conflicts: [], auditTail: [],
  deliverables: [], schedulesBySeat: {}, primaryTopicSessionIds: [], matters: [], turnIntentBySession: {}, activeDispatches: [], recentDispatches: [], memoryProposals: [],
  memoryProposalHistory: [], growthProposals: [], inboxArrivals: [], routines: [] }
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>
const jsonInit = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export class CabinetApiError extends Error {
  constructor(message: string, readonly status: number, readonly errorCode?: string) { super(message); this.name = 'CabinetApiError' }
}

async function readJsonPayload<T>(res: Response): Promise<T & { ok?: boolean; error?: string; errorCode?: string }> {
  const raw = await res.text(); try { return JSON.parse(raw) as T & { ok?: boolean; error?: string; errorCode?: string } } catch { throw new CabinetApiError(`HTTP ${String(res.status)}`, res.status) }
}
async function callJson<T>(fetchFn: FetchLike, url: string, body?: unknown): Promise<T> {
  const res = await fetchFn(url, body === undefined ? { method: 'GET' } : jsonInit(body))
  const data = await readJsonPayload<T>(res); if (!res.ok || data.ok === false) throw new CabinetApiError(data.error ?? `HTTP ${String(res.status)}`, res.status, data.errorCode); return data
}

type DeskOpResult = { ok: boolean;
  error?: string;
  errorCode?: string;
  forbiddenReason?: string;
  warnings?: readonly string[];
  warningCodes?: readonly string[];
  deskDir?: string;
  migration?: { migratedFiles: number;
    skippedConflicts: number } }

export class CabinetClientStore {
  private snapshot: CabinetStateSnapshot = EMPTY_STATE
  private readonly listeners = new Set<() => void>()
  private readonly probedSids = new Map<string, number>()
  private mutationEpoch = 0; private activeMutations = 0; private droppedRefresh = false; private refreshSeq = 0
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
  private applyOrRefresh(key: 'memoryProposals' | 'routines' | 'matters', val: unknown): Promise<void> {
    if (val === undefined) return this.refresh(true); this.publish({ ...this.snapshot, [key]: val }); return Promise.resolve()
  }
  private postRef<T>(url: string, body: unknown, silent = true): Promise<T> {
    return this.trackMutation(async () => { const res = await callJson<T>(this.fetchFn, url, body); await this.refresh(silent); return res })
  }
  private postApply<T extends Record<string, unknown>>(url: string, body: unknown, key: 'memoryProposals' | 'routines' | 'matters'): Promise<T> {
    return this.trackMutation(async () => { const res = await callJson<T>(this.fetchFn, url, body); await this.applyOrRefresh(key, res[key]); return res })
  }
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
    return this.postRef<Record<string, unknown>>('api/cabinet.seat', payload, false).finally(() => {
      if (rotId && this.snapshot.rotatingSeatId === rotId) this.publish({ ...this.snapshot, rotatingSeatId: undefined })
    })
  }
  deskOp(payload: { action: 'validate' | 'relocate'; deskDir: string }): Promise<DeskOpResult> {
    const isReloc = payload.action === 'relocate'
    if (isReloc) this.publish({ ...this.snapshot, relocate: { state: 'relocating', deskDir: payload.deskDir, at: Date.now() }, relocatedAt: undefined })
    return this.trackMutation(async () => {
      const res = await this.fetchFn('api/cabinet.desk', jsonInit(payload))
      const data = await readJsonPayload<DeskOpResult>(res)
      if (!res.ok && data.ok !== false) throw new CabinetApiError(data.error ?? `HTTP ${String(res.status)}`, res.status, data.errorCode)
      if (isReloc) {
        if (data.ok) { const at = Date.now();
          this.publish({ ...this.snapshot,
            relocate: { state: 'done', deskDir: data.deskDir ?? payload.deskDir, ...(data.warnings ? { warnings: data.warnings } : {}),
              ...(data.warningCodes ? { warningCodes: data.warningCodes } : {}),
                ...(data.migration ? { migratedFiles: data.migration.migratedFiles, skippedConflicts: data.migration.skippedConflicts } : {}), at }, relocatedAt: at });
          await this.refresh() }
        else this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined })
      }
      return data
    }).catch(err => { if (isReloc) this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined }); throw err })
  }
  openSeatDirect(seatId: string): Promise<string> { return this.postRef<{ sessionId: string }>('api/cabinet.seat-direct', { seatId }).then(r => r.sessionId) }
  resolveMemoryProposal(id: string, action: 'confirm' | 'revert' | 'dismiss'): Promise<{ conflictQueued?: boolean }> { return this.postRef('api/cabinet.memory-proposal', { id, action }) }
  commitmentsOp(payload: { action: 'postpone' | 'cancel' | 'edit'; id: string; days?: number; text?: string }): Promise<void> { return this.postRef('api/cabinet.commitments', payload).then(() => undefined) }
  inboxOp(id: string, action: 'dismiss' | 'dispatch', prompt?: string): Promise<{ sessionId?: string }> { return this.postRef('api/cabinet.inbox', { id, action, ...(prompt ? { prompt } : {}) }) }
  dismissDispatch(dispatchId: string): Promise<void> { return this.postRef('api/cabinet.dispatch', { dispatchId, action: 'dismiss' }).then(() => undefined) }
  pinMemory(sessionId: string, messageId?: string,
    text?: string): Promise<MemoryProposalRecord> { return this.postApply<{ proposal: MemoryProposalRecord }>('api/cabinet.pin-memory',
      { sessionId, ...(messageId ? { messageId } : {}), ...(text ? { text } : {}) }, 'memoryProposals').then(r => r.proposal) }
  toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec> { return this.postApply<{ routine: RoutineSpec }>('api/cabinet.routine', { action: 'toggle', id, enabled }, 'routines').then(r => r.routine) }
  runRoutine(id: string): Promise<{ routine: RoutineSpec;
    sessionId?: string;
    seatId: string;
    skipped?: boolean;
    notice?: string }> { return this.postApply('api/cabinet.routine', { action: 'run', id }, 'routines') }
  createRoutine(routine: Record<string, unknown>): Promise<RoutineSpec> { return this.postApply<{ routine: RoutineSpec }>('api/cabinet.routine', { action: 'create', routine }, 'routines').then(r => r.routine) }
  deleteRoutine(id: string): Promise<void> { return this.postApply('api/cabinet.routine', { action: 'delete', id }, 'routines').then(() => undefined) }
  createMatter(payload: { title: string; brief: string; initialSeat?: string }): Promise<MatterRecord> { return this.postApply<{ matter: MatterRecord }>('api/cabinet.matter',
    { action: 'create', ...payload }, 'matters').then(r => r.matter) }
  closeMatter(matterId: string): Promise<MatterRecord> { return this.postApply<{ matter: MatterRecord }>('api/cabinet.matter', { action: 'close-and-archive', matterId }, 'matters').then(r => r.matter) }
  reopenMatter(matterId: string): Promise<MatterRecord> { return this.postApply<{ matter: MatterRecord }>('api/cabinet.matter', { action: 'reopen', matterId }, 'matters').then(r => r.matter) }
  answerMatterPendingItems(payload: { matterId: string; itemId?: string; answer?: string }): Promise<MatterRecord> { return this.postApply<{ matter: MatterRecord }>('api/cabinet.matter',
    { action: 'answer-pending', ...payload }, 'matters').then(r => r.matter) }
  markMatterSeen(matterId: string): Promise<void> {
    return this.trackMutation(async () => {
      const res = await callJson<{ matters?: readonly MatterRecord[] }>(this.fetchFn, 'api/cabinet.matter', { action: 'seen', matterId })
      if (res.matters !== undefined) this.publish({ ...this.snapshot, matters: res.matters })
    })
  }
  setTurnIntent(sessionId: string, patch: { depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null }): Promise<SessionTurnIntentView> {
    const prevMap = this.snapshot.turnIntentBySession ?? {}, hadPrev = Object.prototype.hasOwnProperty.call(prevMap, sessionId), prev = prevMap[sessionId] ?? { depthMode: 'quick' as const }
    const optimistic: SessionTurnIntentView = { depthMode: patch.depthMode ?? prev.depthMode,
      ...(patch.delegateSeatId === null ? {} : patch.delegateSeatId !== undefined ? { delegateSeatId: patch.delegateSeatId }
        : (prev.delegateSeatId ? { delegateSeatId: prev.delegateSeatId } : {})) }
    this.publish({ ...this.snapshot, turnIntentBySession: { ...prevMap, [sessionId]: optimistic } })
    return this.trackMutation(async () => {
      try {
        const res = await callJson<{ intent: SessionTurnIntentView; turnIntentBySession?: Readonly<Record<string, SessionTurnIntentView>> }>(this.fetchFn, 'api/cabinet.turn-intent', { sessionId, ...patch })
        this.publish({ ...this.snapshot, turnIntentBySession: res.turnIntentBySession ?? { ...(this.snapshot.turnIntentBySession ?? {}), [sessionId]: res.intent } })
        return res.intent
      } catch (err) {
        const rolled = { ...(this.snapshot.turnIntentBySession ?? {}) }; if (hadPrev) rolled[sessionId] = prev; else delete rolled[sessionId]
        this.publish({ ...this.snapshot, turnIntentBySession: rolled }); throw err
      }
    })
  }
  readFile(key: string): Promise<{ key: string; content: string; sha256?: string }> { return callJson(this.fetchFn, `api/cabinet.file?${new URLSearchParams({ key })}`) }
  saveFile(key: string, content: string,
    expectedSha256?: string): Promise<void> { return this.postRef('api/cabinet.file', { key, content, ...(expectedSha256 !== undefined ? { expectedSha256 } : {}) }).then(() => undefined) }
  resolveConflict(id: string, resolution: 'keep_existing' | 'accept_proposed',
    confirmUntrusted = false): Promise<{ writtenFileKey?: string }> { return this.postRef('api/cabinet.conflict', { id, resolution, ...(confirmUntrusted ? { confirmUntrusted: true } : {}) },
      false) }
  readDeliverable(dir: string, file?: string): Promise<{ bundle: DeliverableBundleView;
    scriptFile?: string;
    scriptContent?: string;
    verification?: CabinetVerificationPayload }> { return callJson(this.fetchFn, `api/cabinet.deliverable?${new URLSearchParams({ dir, ...(file ? { file } : {}) })}`) }
  readSource(target: string, dir?: string): Promise<DeliverableFileView> { return callJson(this.fetchFn, `api/cabinet.source?${new URLSearchParams({ target, ...(dir ? { dir } : {}) })}`) }
  growthOp<T = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T> {
    return this.trackMutation(async () => {
      const res = await callJson<T & { growthProposals?: readonly GrowthProposalRecord[]; growthTelemetry?: GrowthTelemetryStore }>(this.fetchFn, 'api/cabinet.growth', payload)
      if (res.growthProposals !== undefined) this.publish({ ...this.snapshot, growthProposals: res.growthProposals, ...(res.growthTelemetry ? { growthTelemetry: res.growthTelemetry } : {}) })
      const a = payload.action
      if (a !== 'kb-search' && a !== 'list-skills' && a !== 'export-skills' && a !== 'feedback') await this.refresh(true)
      return res
    })
  }
  searchKnowledge(query: string, seatId?: string): Promise<{ backend: string; indexedFiles: number; hits: readonly KnowledgeSearchHit[] }> {
    return callJson(this.fetchFn, 'api/cabinet.growth', { action: 'kb-search', query, ...(seatId ? { seatId } : {}) })
  }
}
export const isDispatchRunning = (d: Pick<DispatchRecord, 'status'>): boolean => d.status === 'queued' || d.status === 'running'
export const isDispatchAlert = (d: Pick<DispatchRecord, 'status'>): boolean => d.status === 'waiting_approval' || d.status === 'interrupted'
export function mergeDispatches(state: CabinetStateSnapshot): readonly DispatchRecord[] {
  const out: DispatchRecord[] = [], seen = new Set<string>()
  for (const d of [...(state.activeDispatches ?? []), ...(state.recentDispatches ?? [])]) { if (!seen.has(d.dispatchId)) { seen.add(d.dispatchId); out.push(d) } }
  return out
}
export const isSeatRunning = (state: CabinetStateSnapshot, seatId: string): boolean => (state.activeDispatches ?? []).some(d => d.toSeatId === seatId && isDispatchRunning(d))
export const countAlertDispatches = (state: CabinetStateSnapshot): number => (state.activeDispatches ?? []).filter(isDispatchAlert).length
export const findSeatBySession = (state: CabinetStateSnapshot, sessionId: string): SeatSpec | undefined => state.manifest.seats.find(s => s.currentSessionId === sessionId)
export const findMatterBySession = (state: CabinetStateSnapshot, sessionId?: string): MatterRecord | undefined => sessionId === undefined ? undefined : (state.matters ?? []).find(m => m.sessionId === sessionId)
export const findMatterById = (state: CabinetStateSnapshot, matterId?: string): MatterRecord | undefined => matterId === undefined ? undefined : (state.matters ?? []).find(m => m.matterId === matterId)
export const isMatterSession = (state: CabinetStateSnapshot, sessionId?: string): boolean => findMatterBySession(state, sessionId) !== undefined
export const isMatterUnread = (m: MatterRecord): boolean => m.status !== 'archived' && m.lastReplyAt !== undefined && (m.lastSeenAt === undefined || m.lastReplyAt > m.lastSeenAt)
export const isPrimaryTopicSession = (state: CabinetStateSnapshot, sessionId?: string): boolean => sessionId !== undefined && findSeatBySession(state, sessionId) === undefined
  && findMatterBySession(state, sessionId) === undefined && (state.primaryTopicSessionIds?.includes(sessionId) ?? false)
export const isPrimarySurfaceSession = (state: CabinetStateSnapshot, sessionId: string | undefined): boolean => {
  if (sessionId === undefined) return false
  const primary = findPrimarySeat(state); if (primary === undefined) return false
  const seat = findSeatBySession(state, sessionId)
  return (seat !== undefined && seat.id === primary.id) || isMatterSession(state, sessionId) || isPrimaryTopicSession(state, sessionId)
}
export const findPrimarySeat = (state: CabinetStateSnapshot): SeatSpec | undefined => {
  const en = state.manifest.seats.filter(s => s.disabled !== true)
  return (state.primarySeatId ? en.find(s => s.id === state.primarySeatId) : undefined) ?? en.find(s => s.primary === true) ?? en.find(s => s.canDispatch) ?? en[0]
}
export function scopeSessionContext(state: CabinetStateSnapshot, activeSid: string | undefined) {
  const primary = findPrimarySeat(state), currentMatter = findMatterBySession(state, activeSid), seat = activeSid ? findSeatBySession(state, activeSid) : undefined
  const isLobbyMain = primary?.currentSessionId !== undefined && activeSid === primary.currentSessionId
  const specialistSeat = !isLobbyMain && seat !== undefined && seat.id !== primary?.id ? seat : undefined
  const isTopic = !isLobbyMain && currentMatter === undefined && specialistSeat === undefined && isPrimaryTopicSession(state, activeSid)
  const isEphemeral = !isLobbyMain && currentMatter === undefined && specialistSeat === undefined && !isTopic
  const allDsp = mergeDispatches(state)
  const dispatches = currentMatter !== undefined ? allDsp.filter(d => d.matterId === currentMatter.matterId || d.fromSessionId === currentMatter.sessionId) : specialistSeat !== undefined
    ? allDsp.filter(d => d.toSeatId === specialistSeat.id || d.fromSessionId === activeSid) : isTopic ? allDsp.filter(d => d.fromSessionId === activeSid) : allDsp
  const scopedDelivSet = new Set([...(currentMatter?.deliverableDirs ?? []), ...dispatches.map(d => d.deliverableDir).filter((x): x is string => Boolean(x))])
  return { primary, currentMatter, seat, isLobbyMain, specialistSeat, isTopic, isEphemeral, dispatches, scopedDelivSet }
}
export function useCabinetState(store: CabinetClientStore): CabinetStateSnapshot {
  const { useEffect, useState } = reactSurface(), [snap, setSnap] = useState<CabinetStateSnapshot>(store.getSnapshot)
  useEffect(() => { setSnap(store.getSnapshot()); return store.subscribe(() => setSnap(store.getSnapshot())) }, [store])
  return snap
}
