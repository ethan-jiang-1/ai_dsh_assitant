/** Shared observable client store over authenticated document-relative `/api/cabinet.*` routes. */
import type {
  DeliverableBundleView,
  DeliverableFileView,
  DispatchRecord,
  DreamDetailsView,
  GrowthProposalView,
  GrowthTelemetryStore,
  KnowledgeSearchHit,
  MatterRecord,
  MemoryApplyRecord,
  MemoryAttentionLevel,
  MemoryBudgetReport,
  MemoryConflict,
  MemoryProposalRecord,
  RoutineSpec,
  SeatSpec,
} from '../../core/types.ts'
import type {
  CabinetDeliverableAttribution,
  CabinetDeliverableSummary,
  CabinetStateWireShape,
  SessionTurnIntentView,
} from '../../shared/cabinet-api.ts'
import { isReliableMatterDispatchDir } from '../../shared/cabinet-api.ts'
export {
  isReliableMatterDispatchDir,
  projectConflictsState,
  projectGrowthProposalsState,
  projectMattersState,
  projectMemoryProposalsState,
  projectSchedulesState,
  type AsyncResourceState,
  type CabinetDeliverableAttribution,
  type CabinetDeliverableSummary,
  type CabinetScheduleSummary,
  type CabinetStateWireShape,
  type InboxArrivalSummary,
  type SessionTurnIntentView,
} from '../../shared/cabinet-api.ts'
import { useSyncExternalStore } from 'react'
export interface CabinetVerificationPayload {
  header?: string
  rows: readonly { label: string; value: string; ok?: boolean }[]
  trust?: 'host-recomputed' | 'seat-declared'
  trustReason?: string
}
export interface DeskRelocateFeedback {
  state: 'relocating' | 'done'
  deskDir: string
  warnings?: readonly string[]
  warningCodes?: readonly string[]
  migratedFiles?: number
  skippedConflicts?: number
  at: number
}
export type MemoryHubTabTarget = 'remembered' | 'playbooks' | 'dream' | 'raw'
export interface MemoryHubFocusRequest { seatId?: string | undefined; tab?: MemoryHubTabTarget | undefined; nonce: number }
export interface CabinetStateSnapshot extends CabinetStateWireShape {
  ready: boolean
  loading: boolean
  error?: string | undefined
  memoryFocus?: MemoryHubFocusRequest | undefined
  relocate?: DeskRelocateFeedback | undefined
  relocatedAt?: number | undefined
  rotatingSeatId?: string | undefined
}

/**
 * Mutually-exclusive store lifecycle phase projected from {@link CabinetStateSnapshot} so UI
 * surfaces never reason over contradictory `{ ready, loading, error }` boolean combinations.
 */
export type CabinetLifecyclePhase =
  | { readonly phase: 'idle' }
  | { readonly phase: 'booting' }
  | { readonly phase: 'boot_error'; readonly error: string }
  | { readonly phase: 'ready'; readonly refreshing: boolean; readonly error?: string }

export function projectCabinetLifecycle(
  state: Pick<CabinetStateSnapshot, 'ready' | 'loading' | 'error'>,
): CabinetLifecyclePhase {
  if (state.ready) {
    return {
      phase: 'ready',
      refreshing: state.loading,
      ...(state.error != null ? { error: state.error } : {}),
    }
  }
  if (state.error != null) return { phase: 'boot_error', error: state.error }
  if (state.loading) return { phase: 'booting' }
  return { phase: 'idle' }
}
const EMPTY_STATE: CabinetStateSnapshot = {
  ready: false,
  loading: false,
  dataDir: '',
  deskDir: '',
  manifest: { schemaVersion: 1, revision: 0, seats: [] },
  conflicts: [],
  conflictsError: false,
  auditTail: [],
  deliverables: [],
  schedulesBySeat: {},
  schedulesError: false,
  primaryTopicSessionIds: [],
  matters: [],
  mattersError: false,
  turnIntentBySession: {},
  activeDispatches: [],
  recentDispatches: [],
  memoryProposals: [],
  memoryProposalHistory: [],
  growthProposals: [],
  inboxArrivals: [],
  routines: [],
}
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>
const jsonInit = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export class CabinetApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errorCode?: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'CabinetApiError'
  }
}

async function readJsonPayload<T>(res: Response): Promise<T & { ok?: boolean; error?: string; errorCode?: string }> {
  const raw = await res.text()
  try {
    return JSON.parse(raw) as T & { ok?: boolean; error?: string; errorCode?: string }
  } catch {
    throw new CabinetApiError(`HTTP ${res.status}`, res.status)
  }
}
const API = 'api/cabinet.'
async function callJson<T>(fetchFn: FetchLike, path: string, body?: unknown): Promise<T> {
  const res = await fetchFn(API + path, body == null ? { method: 'GET' } : jsonInit(body))
  const data = await readJsonPayload<T>(res)
  if (!res.ok || data.ok === false) {
    throw new CabinetApiError(data.error ?? `HTTP ${res.status}`, res.status, data.errorCode, data)
  }
  return data
}

export interface MemoryItemMutationResult {
  key?: string
  changed?: boolean
  content?: string
  sha256?: string
  record?: MemoryApplyRecord
  memoryProposals?: readonly MemoryProposalRecord[]
  memoryProposalHistory?: readonly MemoryProposalRecord[]
  memoryProposalsError?: boolean
  recentMemoryApplies?: readonly MemoryApplyRecord[]
  conflicts?: readonly MemoryConflict[]
  memoryBudget?: MemoryBudgetReport
}

export type DreamActionPayload =
  | { action: 'run'; force?: boolean; reason?: string }
  | { action: 'cancel' }
  | { action: 'dismiss-run'; runId: string }
  | { action: 'revert-run'; runId: string }
  | { action: 'resolve-attention'; opId: string; resolution: 'resolved_keep_current' | 'resolved_reapplied' | 'resolved_force_reverted' }
  | { action: 'rebuild-index' }

type DeskOpResult = { ok: boolean
  error?: string
  errorCode?: string
  forbiddenReason?: string
  noop?: boolean
  message?: string
  warnings?: readonly string[]
  warningCodes?: readonly string[]
  deskDir?: string
  migration?: { migratedFiles: number
    skippedConflicts: number } }

export class CabinetClientStore {
  private snapshot: CabinetStateSnapshot = EMPTY_STATE
  private readonly listeners = new Set<() => void>()
  private readonly probedSids = new Map<string, number>()
  private readonly turnIntentQueues = new Map<string, Promise<unknown>>()
  private mutationEpoch = 0; private activeMutations = 0; private droppedRefresh = false; private refreshSeq = 0
  private focusSeq = 0
  constructor(private readonly fetchFn: FetchLike = (input, init) => fetch(input, init)) {}
  readonly getSnapshot = (): CabinetStateSnapshot => this.snapshot
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  requestMemoryFocus(target: { seatId?: string; tab?: MemoryHubTabTarget }): void {
    this.publish({
      ...this.snapshot,
      memoryFocus: { ...target, nonce: ++this.focusSeq },
    })
  }
  consumeMemoryFocus(): void {
    if (this.snapshot.memoryFocus != null) {
      this.publish({ ...this.snapshot, memoryFocus: undefined })
    }
  }
  probeUnknownSession(sessionId: string | undefined): void {
    if (!sessionId || !this.snapshot.ready) return
    if (
      findSeatBySession(this.snapshot, sessionId) != null
      || findMatterBySession(this.snapshot, sessionId) != null
      || this.snapshot.primaryTopicSessionIds?.includes(sessionId)
    ) return
    const now = Date.now(); if (now - (this.probedSids.get(sessionId) ?? 0) < 3_000) return
    this.probedSids.set(sessionId, now); void this.refresh(true)
  }
  private publish(next: CabinetStateSnapshot): void { this.snapshot = next; for (const fn of [...this.listeners]) fn() }
  setError(error?: string): void { this.publish({ ...this.snapshot, error }) }
  clearRelocateFeedback(): void {
    if (this.snapshot.relocate != null || this.snapshot.relocatedAt != null) {
      this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined })
    }
  }
  private async trackMutation<T>(fn: () => Promise<T>): Promise<T> {
    this.mutationEpoch += 1; this.activeMutations += 1
    try { return await fn() } finally {
      this.mutationEpoch += 1; this.activeMutations -= 1
      if (this.activeMutations === 0 && this.droppedRefresh) { this.droppedRefresh = false; void this.refresh(true) }
    }
  }
  private applyOrRefresh(
    key: 'memoryProposals' | 'routines' | 'matters',
    val: unknown,
    res?: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    if (val == null) return this.refresh(true)
    const errPatch = key === 'memoryProposals' && typeof res?.memoryProposalsError === 'boolean'
      ? { memoryProposalsError: res.memoryProposalsError }
      : {}
    this.publish({ ...this.snapshot, [key]: val, ...errPatch })
    return Promise.resolve()
  }
  private postRef<T>(url: string, body: unknown, silent = true): Promise<T> {
    return this.postMut(url, body, () => this.refresh(silent))
  }
  private postApply<T extends Record<string, unknown>>(
    url: string,
    body: unknown,
    key: 'memoryProposals' | 'routines' | 'matters',
  ): Promise<T> {
    return this.postMut(url, body, res => this.applyOrRefresh(key, res[key], res))
  }
  private postMut<T>(url: string, body: unknown, sync: (res: T) => Promise<void>): Promise<T> {
    return this.trackMutation(async () => { const res = await callJson<T>(this.fetchFn, url, body); await sync(res); return res })
  }
  async refresh(silent = false): Promise<void> {
    const seq = ++this.refreshSeq, epoch = this.mutationEpoch; this.droppedRefresh = false
    if (!silent) this.publish({ ...this.snapshot, loading: true, error: undefined })
    try {
      const data = await callJson<Omit<CabinetStateSnapshot, 'ready' | 'loading' | 'error'>>(this.fetchFn, 'state')
      if (seq !== this.refreshSeq) return
      if (epoch !== this.mutationEpoch) {
        if (this.snapshot.loading) this.publish({ ...this.snapshot, loading: false })
        if (this.activeMutations > 0) this.droppedRefresh = true
        else queueMicrotask(() => { if (seq === this.refreshSeq) void this.refresh(true) })
        return
      }
      const { relocate, relocatedAt, rotatingSeatId, memoryFocus } = this.snapshot
      this.publish({
        ready: true,
        loading: false,
        ...data,
        ...(relocate ? { relocate } : {}),
        ...(relocatedAt != null ? { relocatedAt } : {}),
        ...(rotatingSeatId ? { rotatingSeatId } : {}),
        ...(memoryFocus ? { memoryFocus } : {}),
      })
    } catch (err) {
      if (seq !== this.refreshSeq) return
      if (!silent && epoch === this.mutationEpoch) {
        this.publish({ ...this.snapshot, loading: false, error: err instanceof Error ? err.message : String(err) })
      } else if (this.snapshot.loading) {
        this.publish({ ...this.snapshot, loading: false })
      }
    }
  }
  async mutateSeat(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const rotId = payload.action === 'rotate' && typeof payload.seatId === 'string' ? payload.seatId : undefined
    if (rotId) this.publish({ ...this.snapshot, rotatingSeatId: rotId, error: undefined })
    return this.postRef<Record<string, unknown>>('seat', payload, false).finally(() => {
      if (rotId && this.snapshot.rotatingSeatId === rotId) this.publish({ ...this.snapshot, rotatingSeatId: undefined })
    })
  }
  deskOp(payload: { action: 'validate' | 'relocate'; deskDir: string }): Promise<DeskOpResult> {
    const isReloc = payload.action === 'relocate'
    if (isReloc) this.publish({ ...this.snapshot, relocate: { state: 'relocating', deskDir: payload.deskDir, at: Date.now() }, relocatedAt: undefined })
    return this.trackMutation(async () => {
      const res = await this.fetchFn('api/cabinet.desk', jsonInit(payload))
      const data = await readJsonPayload<DeskOpResult>(res)
      if (!res.ok &&  data.ok) throw new CabinetApiError(data.error ?? `HTTP ${res.status}`, res.status, data.errorCode)
      if (isReloc) {
        if (data.ok && data.noop === true) {
          // Host canonicalized the path to the current desk: a successful no-op, not a relocation.
          this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined })
        } else if (data.ok) {
          const at = Date.now()
          this.publish({
            ...this.snapshot,
            relocate: {
              state: 'done',
              deskDir: data.deskDir ?? payload.deskDir,
              ...(data.warnings ? { warnings: data.warnings } : {}),
              ...(data.warningCodes ? { warningCodes: data.warningCodes } : {}),
              ...(data.migration
                ? { migratedFiles: data.migration.migratedFiles, skippedConflicts: data.migration.skippedConflicts }
                : {}),
              at,
            },
            relocatedAt: at,
          })
          await this.refresh()
        }
        else this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined })
      }
      return data
    }).catch((err: unknown) => { if (isReloc) this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined }); throw err })
  }
  openSeatDirect(seatId: string): Promise<string> { return this.postRef<{ sessionId: string }>('seat-direct', { seatId }).then(r => r.sessionId) }
  resolveMemoryProposal(
    id: string,
    action: 'confirm' | 'revert' | 'dismiss' | 'forget',
    confirmUntrusted = false,
    confirmConfidential = false,
  ): Promise<{ conflictQueued?: boolean }> {
    return this.postRef('memory-proposal', {
      id,
      action,
      ...(confirmUntrusted ? { confirmUntrusted: true } : {}),
      ...(confirmConfidential ? { confirmConfidential: true } : {}),
    })
  }
  commitmentsOp(payload: { action: 'postpone' | 'cancel' | 'edit'; id: string; days?: number; text?: string }): Promise<void> { return this.postRef('commitments', payload).then(() => undefined) }
  inboxOp(id: string, action: 'dismiss' | 'dispatch', prompt?: string): Promise<{ sessionId?: string; seatId?: string }> { return this.postRef('inbox', { id, action, ...(prompt ? { prompt } : {}) }) }
  dismissDispatch(dispatchId: string): Promise<void> { return this.postRef('dispatch', { dispatchId, action: 'dismiss' }).then(() => undefined) }
  pinMemory(sessionId: string, messageId?: string, text?: string): Promise<MemoryProposalRecord> {
    return this.postApply<{ proposal: MemoryProposalRecord }>('pin-memory', { sessionId, ...(messageId ? { messageId } : {}), ...(text ? { text } : {}) }, 'memoryProposals').then(r => r.proposal)
  }
  private routineOp<T extends Record<string, unknown>>(action: string, body: Record<string, unknown>): Promise<T> { return this.postApply<T>('routine', { action, ...body }, 'routines') }
  toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec> { return this.routineOp<{ routine: RoutineSpec }>('toggle', { id, enabled }).then(r => r.routine) }
  runRoutine(id: string): Promise<{ routine: RoutineSpec; sessionId?: string; seatId: string; skipped?: boolean; notice?: string }> { return this.routineOp('run', { id }) }
  createRoutine(routine: Record<string, unknown>): Promise<RoutineSpec> { return this.routineOp<{ routine: RoutineSpec }>('create', { routine }).then(r => r.routine) }
  deleteRoutine(id: string): Promise<void> { return this.routineOp('delete', { id }).then(() => undefined) }
  /**
   * Merge server matter records by `updatedAt` (BUG-751/766): a full-list response can be taken
   * at an unknown commit order, and client request seq is NOT commit order. A per-matter
   * `updatedAt` comparison is order-independent — a stale response can never overwrite a newer
   * record, and a late-arriving fresher response is still applied.
   *
   * BUG-774: `seen` only advances `lastSeenAt` and deliberately keeps `updatedAt` (BUG-185), so an
   * equal `updatedAt` still carries a fresher read marker. Merge that monotonic field alone —
   * never any other field from an equal-version record, and never roll `lastSeenAt` backwards.
   */
  private mergeMatters(incoming: readonly MatterRecord[]): void {
    const byId = new Map((this.snapshot.matters ?? []).map(m => [m.matterId, m] as const))
    for (const m of incoming) {
      const prev = byId.get(m.matterId)
      if (prev === undefined || m.updatedAt > prev.updatedAt) { byId.set(m.matterId, m); continue }
      if (m.updatedAt === prev.updatedAt && m.lastSeenAt != null
        && (prev.lastSeenAt == null || m.lastSeenAt > prev.lastSeenAt)) {
        byId.set(m.matterId, { ...prev, lastSeenAt: m.lastSeenAt })
      }
    }
    this.publish({ ...this.snapshot, matters: [...byId.values()] })
  }
  private matterOp(action: string, body: Record<string, unknown>): Promise<MatterRecord> {
    return this.postMut<{ matter: MatterRecord; matters?: readonly MatterRecord[] }>(
      'matter', { action, ...body },
      (res) => {
        if (res.matters != null) this.mergeMatters(res.matters)
        // Preserve BUG-399's catch-up refresh when a response carries no matters snapshot.
        else return this.refresh(true)
        return Promise.resolve()
      },
    ).then(r => r.matter)
  }
  createMatter(payload: { title: string; brief: string; initialSeat?: string }): Promise<MatterRecord> { return this.matterOp('create', payload) }
  closeMatter(matterId: string): Promise<MatterRecord> { return this.matterOp('close-and-archive', { matterId }) }
  reopenMatter(matterId: string): Promise<MatterRecord> { return this.matterOp('reopen', { matterId }) }
  answerMatterPendingItems(payload: { matterId: string; itemId?: string; answer?: string }): Promise<MatterRecord> { return this.matterOp('answer-pending', payload) }
  markMatterSeen(matterId: string): Promise<void> {
    return this.trackMutation(async () => {
      const res = await callJson<{ matter?: MatterRecord; matters?: readonly MatterRecord[] }>(this.fetchFn, 'matter', { action: 'seen', matterId })
      // BUG-766: merge by updatedAt — a late `seen` snapshot can no longer clobber a newer archive.
      if (res.matters != null) this.mergeMatters(res.matters)
      else if (res.matter != null) this.mergeMatters([res.matter])
    })
  }
  setTurnIntent(sessionId: string, patch: { depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null }): Promise<SessionTurnIntentView> {
    const execute = (): Promise<SessionTurnIntentView> => {
      const prevMap = this.snapshot.turnIntentBySession ?? {}
      const hadPrev = Object.prototype.hasOwnProperty.call(prevMap, sessionId)
      const prev = prevMap[sessionId] ?? { depthMode: 'quick' as const }
      const optimistic: SessionTurnIntentView = {
        depthMode: patch.depthMode ?? prev.depthMode,
        ...(patch.delegateSeatId === null
          ? {}
          : patch.delegateSeatId !== undefined
            ? { delegateSeatId: patch.delegateSeatId }
            : (prev.delegateSeatId ? { delegateSeatId: prev.delegateSeatId } : {})),
      }
      this.publish({ ...this.snapshot, turnIntentBySession: { ...prevMap, [sessionId]: optimistic } })
      return this.trackMutation(async () => {
        try {
          const res = await callJson<{
            intent: SessionTurnIntentView
            turnIntentBySession?: Readonly<Record<string, SessionTurnIntentView>>
          }>(
            this.fetchFn,
            'turn-intent',
            { sessionId, ...patch },
          )
          this.publish({
            ...this.snapshot,
            turnIntentBySession: { ...(this.snapshot.turnIntentBySession ?? {}), [sessionId]: res.intent },
          })
          return res.intent
        } catch (err) {
          const { [sessionId]: _drop, ...rest } = this.snapshot.turnIntentBySession ?? {}
          const rolled = hadPrev ? { ...rest, [sessionId]: prev } : rest
          this.publish({ ...this.snapshot, turnIntentBySession: rolled })
          throw err
        }
      })
    }
    const prevQueue = this.turnIntentQueues.get(sessionId)
    const run = prevQueue == null ? execute() : prevQueue.catch(() => undefined).then(execute)
    this.turnIntentQueues.set(sessionId, run)
    void run.finally(() => {
      if (this.turnIntentQueues.get(sessionId) === run) this.turnIntentQueues.delete(sessionId)
    }).catch(() => undefined)
    return run
  }
  readFile(key: string): Promise<{ key: string; content: string; sha256?: string }> { return callJson(this.fetchFn, `file?${new URLSearchParams({ key })}`) }
  saveFile(key: string, content: string, expectedSha256?: string): Promise<{ key?: string; sha256?: string }> {
    return this.postRef<{ key?: string; sha256?: string }>('file', { key, content, ...(expectedSha256 != null ? { expectedSha256 } : {}) })
  }
  resolveConflict(id: string, resolution: 'keep_existing' | 'accept_proposed', confirmUntrusted = false): Promise<{ writtenFileKey?: string }> {
    return this.postRef('conflict', { id, resolution, ...(confirmUntrusted ? { confirmUntrusted: true } : {}) }, false)
  }
  memoryItem(payload:
    | { action: 'add'; targetFile: string; bullet: string; replaces?: string; expectedSha256?: string }
    | { action: 'edit'; targetFile: string; targetLine: string; bullet: string; expectedSha256?: string }
    | { action: 'delete'; targetFile: string; targetLine: string; expectedSha256?: string }
    | { action: 'undo'; opId: string }): Promise<MemoryItemMutationResult> {
    return this.trackMutation(async () => {
      const res = await callJson<MemoryItemMutationResult>(this.fetchFn, 'memory-item', payload)
      this.publish({
        ...this.snapshot,
        ...(res.memoryProposals != null ? { memoryProposals: res.memoryProposals } : {}),
        ...(res.memoryProposalHistory != null ? { memoryProposalHistory: res.memoryProposalHistory } : {}),
        ...(typeof res.memoryProposalsError === 'boolean' ? { memoryProposalsError: res.memoryProposalsError } : {}),
        ...(res.recentMemoryApplies != null ? { recentMemoryApplies: res.recentMemoryApplies } : {}),
        ...(res.conflicts != null ? { conflicts: res.conflicts } : {}),
        ...(res.memoryBudget != null ? { memoryBudget: res.memoryBudget } : {}),
      })
      void this.refresh(true)
      return res
    })
  }
  getDreamDetails(): Promise<DreamDetailsView> {
    return callJson<DreamDetailsView & { ok: true }>(this.fetchFn, 'dream')
  }
  postDreamAction(payload: DreamActionPayload): Promise<Record<string, unknown>> {
    return this.postRef<Record<string, unknown>>('dream', payload, true)
  }
  readDeliverable(
    dir: string,
    file?: string,
  ): Promise<{
    bundle: DeliverableBundleView
    attribution?: CabinetDeliverableAttribution
    scriptFile?: string
    scriptContent?: string
    verification?: CabinetVerificationPayload
  }> {
    return callJson(this.fetchFn, `deliverable?${new URLSearchParams({ dir, ...(file ? { file } : {}) })}`)
  }
  readSource(target: string, dir?: string): Promise<DeliverableFileView> { return callJson(this.fetchFn, `source?${new URLSearchParams({ target, ...(dir ? { dir } : {}) })}`) }
  growthOp<T = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T> {
    return this.trackMutation(async () => {
      const res = await callJson<T & { growthProposals?: readonly GrowthProposalView[]; growthProposalsError?: boolean; growthTelemetry?: GrowthTelemetryStore }>(this.fetchFn, 'growth', payload)
      if (res.growthProposals != null || typeof res.growthProposalsError === 'boolean') {
        this.publish({
          ...this.snapshot,
          ...(res.growthProposals != null ? { growthProposals: res.growthProposals } : {}),
          ...(typeof res.growthProposalsError === 'boolean' ? { growthProposalsError: res.growthProposalsError } : {}),
          ...(res.growthTelemetry ? { growthTelemetry: res.growthTelemetry } : {}),
        })
      }
      const a = payload.action
      if (a !== 'kb-search' && a !== 'list-skills' && a !== 'export-skills' && a !== 'feedback') await this.refresh(true)
      return res
    })
  }
  searchKnowledge(query: string, seatId?: string): Promise<{ backend: string; indexedFiles: number; hits: readonly KnowledgeSearchHit[] }> {
    return callJson(this.fetchFn, 'growth', { action: 'kb-search', query, ...(seatId ? { seatId } : {}) })
  }
}
export const isDispatchRunning = (d: Pick<DispatchRecord, 'status'>): boolean => d.status === 'queued' || d.status === 'running'
export const isDispatchAlert = (d: Pick<DispatchRecord, 'status'>): boolean => d.status === 'waiting_approval' || d.status === 'interrupted'
export const isDispatchActive = (d: Pick<DispatchRecord, 'status'>): boolean => isDispatchRunning(d) || isDispatchAlert(d)
export const activeDispatchesForMatter = (
  state: CabinetStateSnapshot,
  matter: Pick<MatterRecord, 'matterId' | 'sessionId'>,
): readonly DispatchRecord[] =>
  (state.activeDispatches ?? []).filter(
    d => isDispatchActive(d) && (d.matterId === matter.matterId || d.fromSessionId === matter.sessionId),
  )
export interface MatterDispatchAttention {
  readonly dispatches: readonly DispatchRecord[]
  readonly runningDispatch: DispatchRecord | undefined
  readonly alertDispatch: DispatchRecord | undefined
  readonly hasRunning: boolean
  readonly hasAlert: boolean
  readonly signalKey: string
}
export function getMatterDispatchAttention(
  state: CabinetStateSnapshot,
  matter: Pick<MatterRecord, 'matterId' | 'sessionId'>,
): MatterDispatchAttention {
  const dispatches = activeDispatchesForMatter(state, matter)
  const runningDispatch = dispatches.find(isDispatchRunning)
  const alertDispatch = dispatches.find(isDispatchAlert)
  const signalKey = dispatches.map(d => `${d.dispatchId}:${d.status}`).sort().join(',')
  return {
    dispatches,
    runningDispatch,
    alertDispatch,
    hasRunning: runningDispatch !== undefined,
    hasAlert: alertDispatch !== undefined,
    signalKey,
  }
}
export const isDecisionProposal = (p: { readonly attention?: MemoryAttentionLevel | undefined }): boolean =>
  (p.attention ?? 'decision') === 'decision'
export const pendingOf = <T extends { status?: string }>(xs?: readonly T[]): readonly T[] => (xs ?? []).filter(x => x.status === 'pending')
export function mergeDispatches(state: CabinetStateSnapshot): readonly DispatchRecord[] {
  const out: DispatchRecord[] = [], seen = new Set<string>()
  for (const d of [...(state.activeDispatches ?? []), ...(state.recentDispatches ?? [])]) {
    if (!seen.has(d.dispatchId)) {
      seen.add(d.dispatchId)
      out.push(d)
    }
  }
  return out
}
export const isSeatRunning = (state: CabinetStateSnapshot, seatId: string): boolean =>
  (state.activeDispatches ?? []).some(d => d.toSeatId === seatId && isDispatchRunning(d))
export const countAlertDispatches = (state: CabinetStateSnapshot): number => (state.activeDispatches ?? []).filter(isDispatchAlert).length
export const findSeatBySession = (state: CabinetStateSnapshot, sessionId: string): SeatSpec | undefined =>
  state.manifest.seats.find(s => s.currentSessionId === sessionId || (s.retiredSessionIds ?? []).includes(sessionId))
export const findMatterBySession = (state: CabinetStateSnapshot, sessionId?: string): MatterRecord | undefined =>
  sessionId == null ? undefined : (state.matters ?? []).find(m => m.sessionId === sessionId)
export const findMatterById = (state: CabinetStateSnapshot, matterId?: string): MatterRecord | undefined =>
  matterId == null ? undefined : (state.matters ?? []).find(m => m.matterId === matterId)
export const isMatterSession = (state: CabinetStateSnapshot, sessionId?: string): boolean => findMatterBySession(state, sessionId) != null
export const isMatterUnread = (m: MatterRecord): boolean => m.status !== 'archived' && m.lastReplyAt != null && (m.lastSeenAt == null || m.lastReplyAt > m.lastSeenAt)
export const isPrimaryTopicSession = (state: CabinetStateSnapshot, sessionId?: string): boolean =>
  sessionId != null
  && findSeatBySession(state, sessionId) == null
  && findMatterBySession(state, sessionId) == null
  && (state.primaryTopicSessionIds?.includes(sessionId) ?? false)
export const isPrimarySurfaceSession = (state: CabinetStateSnapshot, sessionId: string | undefined): boolean => {
  if (sessionId == null) return false
  const primary = findPrimarySeat(state); if (primary == null) return false
  const seat = findSeatBySession(state, sessionId)
  return (seat != null && seat.id === primary.id) || isMatterSession(state, sessionId) || isPrimaryTopicSession(state, sessionId)
}
export const findPrimarySeat = (state: CabinetStateSnapshot): SeatSpec | undefined => {
  const en = state.manifest.seats.filter(s => s.disabled !== true)
  return (state.primarySeatId ? en.find(s => s.id === state.primarySeatId) : undefined)
    ?? en.find(s => s.primary === true) ?? en.find(s => s.canDispatch) ?? en[0]
}
export const isReliableDispatchDeliverable = (
  state: Pick<CabinetStateSnapshot, 'matters'>,
  dispatch: Pick<DispatchRecord, 'deliverableDir' | 'matterId'>,
): boolean => {
  const matter = dispatch.matterId == null ? undefined : findMatterById(state as CabinetStateSnapshot, dispatch.matterId)
  return isReliableMatterDispatchDir(dispatch.deliverableDir, dispatch, matter)
}
export const findEnabledInboxRoutine = (state: Pick<CabinetStateSnapshot, 'routines'>): RoutineSpec | undefined =>
  (state.routines ?? []).find(r => r.enabled && r.trigger === 'desk-inbox')
export interface SpecialistScopedDeliverable {
  readonly item: CabinetDeliverableSummary
  readonly relation: 'direct' | 'collab'
  readonly archived: boolean
  readonly matterTitle?: string
}
/**
 * Stratify deliverables visible in a specialist seat's right-sidebar / progress view into:
 * active direct/collab items on top, and archived-only matter outputs tucked into a collapsible bucket.
 */
export function scopeSpecialistDeliverables(
  state: CabinetStateSnapshot,
  specialistSeat: Pick<SeatSpec, 'id'>,
  activeSid?: string,
): { readonly active: readonly SpecialistScopedDeliverable[]; readonly archived: readonly SpecialistScopedDeliverable[] } {
  const seatId = specialistSeat.id
  const allDispatches = mergeDispatches(state)
  const reliableSeatDispatchDirs = new Set(
    allDispatches
      .filter(d => d.toSeatId === seatId && d.status !== 'error' && isReliableDispatchDeliverable(state, d))
      .map(d => d.deliverableDir)
      .filter((x): x is string => Boolean(x)),
  )
  const matters = state.matters ?? []
  const mattersById = new Map(matters.map(m => [m.matterId, m]))
  const engagedMatterIds = new Set<string>()
  for (const m of matters) {
    if (
      m.specialistChildren?.[seatId] != null
      || allDispatches.some(d => d.toSeatId === seatId && d.status !== 'error' && (d.matterId === m.matterId || d.fromSessionId === m.sessionId))
    ) {
      engagedMatterIds.add(m.matterId)
    }
  }
  const active: SpecialistScopedDeliverable[] = []
  const archived: SpecialistScopedDeliverable[] = []
  for (const item of state.deliverables) {
    const isDirect = item.authorSeatId === seatId
      || item.contributorSeatIds?.includes(seatId) === true
      || item.verifierSeatId === seatId
      || reliableSeatDispatchDirs.has(item.dir)
      || (activeSid != null && item.sourceSessionIds?.includes(activeSid) === true)
    const linkedMatters: MatterRecord[] = []
    const seenMatterIds = new Set<string>()
    for (const m of matters) {
      if (m.deliverableDirs.includes(item.dir) && !seenMatterIds.has(m.matterId)) {
        seenMatterIds.add(m.matterId)
        linkedMatters.push(m)
      }
    }
    for (const mid of item.matterIds ?? []) {
      const m = mattersById.get(mid)
      if (m != null && !seenMatterIds.has(m.matterId)) {
        seenMatterIds.add(m.matterId)
        linkedMatters.push(m)
      }
    }
    const isCollab = linkedMatters.some(m => engagedMatterIds.has(m.matterId))
    if (!isDirect && !isCollab) continue
    const hasActiveLink = linkedMatters.some(m => m.status !== 'archived')
      || (activeSid != null && item.sourceSessionIds?.includes(activeSid) === true)
    const isArchived = linkedMatters.length > 0 && !hasActiveLink
    const matterTitle = linkedMatters.find(m => m.status !== 'archived')?.title ?? linkedMatters[0]?.title
    const entry: SpecialistScopedDeliverable = {
      item,
      relation: isDirect ? 'direct' : 'collab',
      archived: isArchived,
      ...(matterTitle !== undefined ? { matterTitle } : {}),
    }
    if (isArchived) archived.push(entry)
    else active.push(entry)
  }
  const rank = (a: SpecialistScopedDeliverable, b: SpecialistScopedDeliverable): number =>
    (a.relation === b.relation ? 0 : a.relation === 'direct' ? -1 : 1)
    || b.item.updatedAt.localeCompare(a.item.updatedAt)
  return { active: active.sort(rank), archived: archived.sort(rank) }
}
export function scopeSessionContext(state: CabinetStateSnapshot, activeSid: string | undefined) {
  const primary = findPrimarySeat(state), currentMatter = findMatterBySession(state, activeSid)
  const seat = activeSid ? findSeatBySession(state, activeSid) : undefined
  const isLobbyMain = primary?.currentSessionId != null && activeSid === primary.currentSessionId
  const specialistSeat = !isLobbyMain && seat != null && seat.id !== primary?.id ? seat : undefined
  const isTopic = !isLobbyMain && currentMatter == null && specialistSeat == null && isPrimaryTopicSession(state, activeSid)
  // A seat-owned session (including the primary's retired chapter) is never an ephemeral chat.
  const isEphemeral = !isLobbyMain && currentMatter == null && seat == null && !isTopic
  const allDsp = mergeDispatches(state)
  const dispatches = currentMatter != null
    ? allDsp.filter(d => d.matterId === currentMatter.matterId || d.fromSessionId === currentMatter.sessionId)
    : specialistSeat != null
      ? allDsp.filter(d => d.toSeatId === specialistSeat.id || d.fromSessionId === activeSid)
      : isTopic ? allDsp.filter(d => d.fromSessionId === activeSid) : allDsp
  const scopedDelivSet = new Set([
    ...(currentMatter?.deliverableDirs ?? []),
    ...dispatches
      .filter(d => isReliableDispatchDeliverable(state, d))
      .map(d => d.deliverableDir)
      .filter((x): x is string => Boolean(x)),
  ])
  return { primary, currentMatter, seat, isLobbyMain, specialistSeat, isTopic, isEphemeral, dispatches, scopedDelivSet }
}
export function scopeDeliverablesForSession(
  state: CabinetStateSnapshot,
  activeSid: string | undefined,
  excludeDirs?: ReadonlySet<string>,
): readonly CabinetDeliverableSummary[] {
  const { currentMatter, specialistSeat, isTopic, isEphemeral, scopedDelivSet } = scopeSessionContext(state, activeSid)
  if (isEphemeral && activeSid != null) return []
  if (currentMatter != null) return state.deliverables.filter(i => scopedDelivSet.has(i.dir))
  if (isTopic) {
    return state.deliverables.filter(
      i => scopedDelivSet.has(i.dir) || (activeSid != null && i.sourceSessionIds?.includes(activeSid) === true),
    )
  }
  if (specialistSeat != null) {
    const scoped = scopeSpecialistDeliverables(state, specialistSeat, activeSid)
    return [...scoped.active, ...scoped.archived].map(e => e.item)
  }
  return excludeDirs == null ? state.deliverables : state.deliverables.filter(i => !excludeDirs.has(i.dir))
}
export function useCabinetState(store: CabinetClientStore): CabinetStateSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}
export function useCabinetSignal(store: CabinetClientStore, derive: (state: CabinetStateSnapshot) => string): string {
  const read = (): string => derive(store.getSnapshot())
  return useSyncExternalStore(store.subscribe, read, read)
}
