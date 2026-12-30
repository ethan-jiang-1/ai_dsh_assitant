/** Shared observable client store over authenticated document-relative `/api/cabinet.*` routes. */
import type {
  DeliverableFileView,
  DispatchRecord,
  GrowthProposalView,
  GrowthTelemetryStore,
  MatterRecord,
  MemoryAttentionLevel,
  MemoryProposalRecord,
  RoutineSpec,
  SeatSpec,
} from '../../core/types.ts'
import type {
  CabinetDeliverableSummary,
  CabinetStateWireShape,
  SessionTurnIntentView,
} from '../../shared/cabinet-api.ts'
import type {
  CabinetRouteErrorCode,
  CommitmentsRouteRequest,
  ConflictRouteSuccessResponse,
  DeliverableGetSuccessResponse,
  DeskRouteRequest,
  DeskRouteResponse,
  DeskRouteResponseByAction,
  DreamGetSuccessResponse,
  DreamPostRequest,
  DreamPostResponseByAction,
  FileGetSuccessResponse,
  FilePostSuccessResponse,
  GrowthRouteRequest,
  GrowthRouteSuccessByAction,
  InboxRouteSuccessByAction,
  MatterRouteRequest,
  MatterRouteSuccessByAction,
  MemoryItemMutationResult,
  MemoryItemRequest,
  MemoryProposalRouteSuccessResponse,
  PinMemoryRouteSuccessResponse,
  RoutineCreateInputWire,
  RoutineRouteRequest,
  RoutineRouteSuccessByAction,
  SeatDirectSuccessResponse,
  SeatRouteRequest,
  SeatRouteSuccessByAction,
  TurnIntentRouteSuccessResponse,
} from '../../shared/cabinet-routes-contract.ts'
import { isReliableMatterDispatchDir, resolvePrimarySeatFromList } from '../../shared/cabinet-api.ts'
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
export {
  CABINET_ROUTE_PATHS,
  type CabinetRouteErrorCode,
  type CabinetRouteErrorResponse,
  type CabinetRoutePath,
  type CabinetRoutesContract,
  type DeliverableVerificationWire,
  type DeliverableVerificationWire as CabinetVerificationPayload,
  type DreamPostRequest as DreamActionPayload,
  type GrowthEditsWire,
  type GrowthRouteRequest,
  type GrowthRouteSuccessByAction,
  type ListedCabinetSkillWire,
  type MemoryItemMutationResult,
  type MemoryItemRequest,
  type RoutineCreateInputWire,
  type SeatRouteRequest,
  type SeatRouteSuccessByAction,
} from '../../shared/cabinet-routes-contract.ts'
import { useSyncExternalStore } from 'react'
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

async function readJsonPayload<T>(
  res: Response,
): Promise<T & { ok?: boolean; error?: string; reason?: string; errorCode?: CabinetRouteErrorCode }> {
  const raw = await res.text()
  try {
    return JSON.parse(raw) as T & { ok?: boolean; error?: string; reason?: string; errorCode?: CabinetRouteErrorCode }
  } catch {
    throw new CabinetApiError(`HTTP ${res.status}`, res.status)
  }
}
const API = 'api/cabinet.'
async function callJson<T>(fetchFn: FetchLike, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = body == null
    ? (signal !== undefined ? { method: 'GET', signal } : { method: 'GET' })
    : (signal !== undefined ? { ...jsonInit(body), signal } : jsonInit(body))
  const res = await fetchFn(API + path, init)
  const data = await readJsonPayload<T>(res)
  if (!res.ok || data.ok === false) {
    // Deliverable/source refusals carry the human diagnostic in `reason`; keep it as the message
    // (details already retain the full payload) so the reader can show why a bundle was refused.
    throw new CabinetApiError(data.error ?? data.reason ?? `HTTP ${res.status}`, res.status, data.errorCode, data)
  }
  return data
}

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
    memoryProposalsError?: boolean,
  ): Promise<void> {
    if (val == null) return this.refresh(true)
    const errPatch = key === 'memoryProposals' && typeof memoryProposalsError === 'boolean'
      ? { memoryProposalsError }
      : {}
    this.publish({ ...this.snapshot, [key]: val, ...errPatch })
    return Promise.resolve()
  }
  private postRef<T>(url: string, body: unknown, silent = true): Promise<T> {
    return this.postMut(url, body, () => this.refresh(silent))
  }
  private postApply<T>(
    url: string,
    body: unknown,
    sync: (res: T) => Promise<void>,
  ): Promise<T> {
    return this.postMut(url, body, sync)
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
  async mutateSeat<T extends SeatRouteRequest>(payload: T): Promise<SeatRouteSuccessByAction[T['action']]> {
    const rotId = payload.action === 'rotate' ? payload.seatId : undefined
    if (rotId) this.publish({ ...this.snapshot, rotatingSeatId: rotId, error: undefined })
    return this.postRef<SeatRouteSuccessByAction[T['action']]>('seat', payload, false).finally(() => {
      if (rotId && this.snapshot.rotatingSeatId === rotId) this.publish({ ...this.snapshot, rotatingSeatId: undefined })
    })
  }
  deskOp<T extends DeskRouteRequest>(payload: T, signal?: AbortSignal): Promise<DeskRouteResponseByAction[T['action']]> {
    const isReloc = payload.action === 'relocate'
    if (isReloc) this.publish({ ...this.snapshot, relocate: { state: 'relocating', deskDir: payload.deskDir, at: Date.now() }, relocatedAt: undefined })
    return this.trackMutation(async () => {
      const init: RequestInit = signal !== undefined ? { ...jsonInit(payload), signal } : jsonInit(payload)
      const res = await this.fetchFn('api/cabinet.desk', init)
      const data = await readJsonPayload<DeskRouteResponseByAction[T['action']]>(res)
      const wire: DeskRouteResponse = data
      if (!res.ok && wire.ok) throw new CabinetApiError(data.error ?? `HTTP ${res.status}`, res.status, data.errorCode)
      if (isReloc) {
        if (wire.ok && 'noop' in wire && wire.noop === true) {
          // Host canonicalized the path to the current desk: a successful no-op, not a relocation.
          this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined })
        } else if (wire.ok) {
          const at = Date.now()
          const warnings = 'warnings' in wire ? wire.warnings : undefined
          const warningCodes = 'warningCodes' in wire ? wire.warningCodes : undefined
          const migration = 'migration' in wire ? wire.migration : undefined
          const deskDir = 'deskDir' in wire ? wire.deskDir : payload.deskDir
          this.publish({
            ...this.snapshot,
            relocate: {
              state: 'done',
              deskDir,
              ...(warnings ? { warnings } : {}),
              ...(warningCodes ? { warningCodes } : {}),
              ...(migration
                ? { migratedFiles: migration.migratedFiles, skippedConflicts: migration.skippedConflicts }
                : {}),
              at,
            },
            relocatedAt: at,
          })
          await this.refresh()
        } else this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined })
      }
      return data
    }).catch((err: unknown) => { if (isReloc) this.publish({ ...this.snapshot, relocate: undefined, relocatedAt: undefined }); throw err })
  }
  openSeatDirect(seatId: string): Promise<string> {
    return this.postRef<SeatDirectSuccessResponse>('seat-direct', { seatId }).then(r => r.sessionId)
  }
  resolveMemoryProposal(
    id: string,
    action: 'confirm' | 'revert' | 'dismiss' | 'forget',
    confirmUntrusted = false,
    confirmConfidential = false,
  ): Promise<MemoryProposalRouteSuccessResponse> {
    return this.postRef<MemoryProposalRouteSuccessResponse>('memory-proposal', {
      id,
      action,
      ...(confirmUntrusted ? { confirmUntrusted: true } : {}),
      ...(confirmConfidential ? { confirmConfidential: true } : {}),
    })
  }
  commitmentsOp(payload: CommitmentsRouteRequest): Promise<void> {
    return this.postRef('commitments', payload).then(() => undefined)
  }
  inboxOp<TAction extends 'dismiss' | 'dispatch'>(
    id: string,
    action: TAction,
    prompt?: string,
  ): Promise<InboxRouteSuccessByAction[TAction]> {
    return this.postRef<InboxRouteSuccessByAction[TAction]>('inbox', { id, action, ...(prompt ? { prompt } : {}) })
  }
  dismissDispatch(dispatchId: string): Promise<void> {
    return this.postRef('dispatch', { dispatchId, action: 'dismiss' }).then(() => undefined)
  }
  pinMemory(sessionId: string, messageId?: string, text?: string): Promise<MemoryProposalRecord> {
    return this.postApply<PinMemoryRouteSuccessResponse>(
      'pin-memory',
      { sessionId, ...(messageId ? { messageId } : {}), ...(text ? { text } : {}) },
      res => this.applyOrRefresh('memoryProposals', res.memoryProposals, res.memoryProposalsError),
    ).then(r => r.proposal)
  }
  private routineOp<T extends RoutineRouteRequest>(payload: T): Promise<RoutineRouteSuccessByAction[T['action']]> {
    return this.postApply<RoutineRouteSuccessByAction[T['action']]>(
      'routine',
      payload,
      res => this.applyOrRefresh('routines', res.routines),
    )
  }
  toggleRoutine(id: string, enabled: boolean): Promise<RoutineSpec> {
    return this.routineOp({ action: 'toggle', id, enabled }).then(r => r.routine)
  }
  runRoutine(id: string): Promise<RoutineRouteSuccessByAction['run']> {
    return this.routineOp({ action: 'run', id })
  }
  createRoutine(routine: RoutineCreateInputWire): Promise<RoutineSpec> {
    return this.routineOp({ action: 'create', routine }).then(r => r.routine)
  }
  updateRoutine(id: string, routine: Partial<Omit<RoutineCreateInputWire, 'id'>>): Promise<RoutineSpec> {
    return this.routineOp({ action: 'update', id, routine }).then(r => r.routine)
  }
  deleteRoutine(id: string): Promise<void> {
    return this.routineOp({ action: 'delete', id }).then(() => undefined)
  }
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
  private matterOp(payload: MatterRouteRequest): Promise<MatterRecord> {
    return this.postMut<
      Pick<MatterRouteSuccessByAction['create'], 'matter'>
      & Partial<Pick<MatterRouteSuccessByAction['create'], 'matters'>>
    >(
      'matter',
      payload,
      (res) => {
        if (res.matters != null) this.mergeMatters(res.matters)
        // Preserve BUG-399's catch-up refresh when a response carries no matters snapshot.
        else return this.refresh(true)
        return Promise.resolve()
      },
    ).then(r => r.matter)
  }
  createMatter(payload: { title: string; brief: string; initialSeat?: string }): Promise<MatterRecord> {
    return this.matterOp({ action: 'create', ...payload })
  }
  closeMatter(matterId: string): Promise<MatterRecord> {
    return this.matterOp({ action: 'close-and-archive', matterId })
  }
  reopenMatter(matterId: string): Promise<MatterRecord> {
    return this.matterOp({ action: 'reopen', matterId })
  }
  answerMatterPendingItems(payload: {
    matterId: string
    itemId?: string
    answer?: string
    answers?: Readonly<Record<string, string>>
  }): Promise<MatterRecord> {
    return this.matterOp({ action: 'answer-pending', ...payload })
  }
  markMatterSeen(matterId: string): Promise<void> {
    return this.trackMutation(async () => {
      const res = await callJson<Partial<MatterRouteSuccessByAction['seen']>>(this.fetchFn, 'matter', { action: 'seen', matterId })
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
          const res = await callJson<TurnIntentRouteSuccessResponse>(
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
  readFile(key: string, signal?: AbortSignal): Promise<FileGetSuccessResponse> {
    return callJson<FileGetSuccessResponse>(this.fetchFn, `file?${new URLSearchParams({ key })}`, undefined, signal)
  }
  saveFile(key: string, content: string, expectedSha256?: string): Promise<FilePostSuccessResponse> {
    return this.postRef<FilePostSuccessResponse>('file', { key, content, ...(expectedSha256 != null ? { expectedSha256 } : {}) })
  }
  resolveConflict(
    id: string,
    resolution: 'keep_existing' | 'accept_proposed',
    confirmUntrusted = false,
  ): Promise<ConflictRouteSuccessResponse> {
    return this.postRef<ConflictRouteSuccessResponse>('conflict', { id, resolution, ...(confirmUntrusted ? { confirmUntrusted: true } : {}) }, false)
  }
  memoryItem(payload: MemoryItemRequest): Promise<MemoryItemMutationResult> {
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
      // Await inside `trackMutation`: a fire-and-forget refresh captures the pre-commit epoch and
      // is dropped + retried after the mutation ends, forcing two state requests for every call.
      await this.refresh(true)
      return res
    })
  }
  getDreamDetails(signal?: AbortSignal): Promise<DreamGetSuccessResponse> {
    return callJson<DreamGetSuccessResponse>(this.fetchFn, 'dream', undefined, signal)
  }
  postDreamAction<T extends DreamPostRequest>(payload: T): Promise<DreamPostResponseByAction[T['action']]> {
    return this.postRef<DreamPostResponseByAction[T['action']]>('dream', payload, true)
  }
  readDeliverable(dir: string, file?: string, signal?: AbortSignal): Promise<DeliverableGetSuccessResponse> {
    return callJson<DeliverableGetSuccessResponse>(
      this.fetchFn,
      `deliverable?${new URLSearchParams({ dir, ...(file ? { file } : {}) })}`,
      undefined,
      signal,
    )
  }
  readSource(target: string, dir?: string, signal?: AbortSignal): Promise<DeliverableFileView> {
    return callJson<DeliverableFileView>(
      this.fetchFn,
      `source?${new URLSearchParams({ target, ...(dir ? { dir } : {}) })}`,
      undefined,
      signal,
    )
  }
  growthOp<T extends GrowthRouteRequest>(
    payload: T,
    opts?: { readonly signal?: AbortSignal },
  ): Promise<GrowthRouteSuccessByAction[T['action']]> {
    return this.trackMutation(async () => {
      const res = await callJson<
        GrowthRouteSuccessByAction[T['action']] & {
          readonly growthProposals?: readonly GrowthProposalView[]
          readonly growthProposalsError?: boolean
          readonly growthTelemetry?: GrowthTelemetryStore
        }
      >(this.fetchFn, 'growth', payload, opts?.signal)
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
  searchKnowledge(
    query: string,
    seatId?: string,
    signal?: AbortSignal,
  ): Promise<GrowthRouteSuccessByAction['kb-search']> {
    return callJson<GrowthRouteSuccessByAction['kb-search']>(
      this.fetchFn,
      'growth',
      { action: 'kb-search', query, ...(seatId ? { seatId } : {}) },
      signal,
    )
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
export const findPrimarySeat = (state: CabinetStateSnapshot): SeatSpec | undefined =>
  resolvePrimarySeatFromList(state.manifest.seats, state.primarySeatId)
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
