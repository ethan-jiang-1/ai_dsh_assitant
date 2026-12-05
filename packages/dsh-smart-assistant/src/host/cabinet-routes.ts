/**
 * Authenticated Host HTTP routes (`/api/cabinet.*`) inside DSH Connection's auth fence.
 *
 * Mounted exclusively from Web-only `cabinet-roster` (when `ctx.connection` is active), so
 * Headless (`dev-task`) stays unaffected and every browser request rides DSH's own cookie/origin
 * trust boundary. Zero hardcoded showcase seat IDs; strict allowlists on file edits and readers.
 *
 * @module dsh-smart-assistant/host/cabinet-routes
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  DELIVERABLES_ROOT,
  SEAT_ID_RE,
  SafeBoundaryFs,
  applyConflictClaim,
  applyMemoryBullet,
  asRelativePath,
  assessSeatVerification,
  atomicWriteFileSync,
  checkArithmetic,
  checkMemoryCap,
  cloneSeatSafe,
  describeFailure,
  enqueueConflict,
  expandHomePrefix,
  findConflictingLine,
  isBinaryDocumentExtension,
  isForbiddenAuthorizedDir,
  isInsideDir,
  loadConflicts,
  loadMemoryProposals,
  normalizeMemoryBullet,
  parseCitationLocator,
  parseCommitmentsMarkdown,
  readCitedSource,
  readDeliverableBundle,
  readDeliverableFile,
  readIfcAuditEntries,
  resolveCanonicalSync,
  resolveConflict,
  resolvePrimarySeat,
  revertMemoryBullet,
  sanitizeCommitmentText,
  saveConflicts,
  saveMemoryProposals,
  updateCommitmentsMarkdown,
  validateCabinetManifest,
  validateDeskDir,
  RevisionConflictError,
  type AuthorizedDir,
  type CabinetPresetId,
  type Figure,
  type FigureTotal,
  type ClearanceLevel,
  type DeclaredNumber,
  type MemoryProposalRecord,
  type SeatSpec,
  type VerificationTrust,
} from 'cabinet-core'
import { isSafeRegularFileInDir, readMatchingHostVerificationReceipt } from './host-fs-gateway.ts'
import { CabinetDomainError, type CabinetRosterService } from './roster-bridge.ts'
import { cabinetLogger } from './observability.ts'
import type { CabinetHostService } from './service.ts'

const NO_STORE = { 'cache-control': 'no-store' }
const PRESETS = new Set<CabinetPresetId>(['cabinet-general', 'cabinet-external', 'cabinet-sealed'])
const CLEARANCES = new Set<ClearanceLevel>(['internal', 'confidential'])

function jsonRes(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE })
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await request.json()
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch {
    return undefined
  }
}

function parseAuthorizedDirs(
  raw: unknown,
  boundaries: { readonly userHome: string; readonly dshHome: string; readonly dataDir: string },
): readonly AuthorizedDir[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: AuthorizedDir[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
    const rec = item as Record<string, unknown>
    if (typeof rec.path !== 'string' || rec.path.trim() === '') return undefined
    if (rec.mode !== 'read' && rec.mode !== 'read-write') return undefined
    const expanded = expandHomePrefix(rec.path.trim(), boundaries.userHome)
    // BUG-163 & BUG-360: reject relative paths and sensitive/cabinet-root directories.
    if (!isAbsolute(expanded)) return undefined
    const resolvedPath = resolve(expanded)
    if (isForbiddenAuthorizedDir(resolvedPath, boundaries) !== undefined) return undefined
    out.push({ path: resolvedPath, mode: rec.mode })
  }
  return out
}

function countFactBullets(markdown: string): number {
  let inFacts = false
  let count = 0
  for (const raw of markdown.split('\n')) {
    const line = raw.trim()
    if (/^#{1,4}\s+/u.test(line)) {
      const h = line.replace(/^#{1,4}\s+/u, '').toLowerCase()
      inFacts = h.includes('事实') || h.includes('fact')
      continue
    }
    if (inFacts && /^(?:[-*+]|\d+\.)\s+/u.test(line)) count += 1
  }
  return count
}

function listDeliverableBundles(
  dataDir: string,
  deskDir: string,
  seats: readonly SeatSpec[],
  ctx?: Context,
): readonly {
  readonly dir: string; readonly title: string; readonly files: readonly string[]; readonly updatedAt: string
  readonly verified: boolean; readonly verificationTrust?: VerificationTrust; readonly factCount: number; readonly authorSeatId?: string; readonly authorLabel?: string
}[] {
  const root = join(deskDir, DELIVERABLES_ROOT)
  if (!existsSync(root)) return []
  const items: {
    readonly dir: string; readonly title: string; readonly files: readonly string[]; readonly updatedAt: string
    readonly verified: boolean; readonly verificationTrust?: VerificationTrust; readonly factCount: number; readonly authorSeatId?: string; readonly authorLabel?: string; readonly mtimeMs: number
  }[] = []
  try {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const dirRel = `${DELIVERABLES_ROOT}/${entry.name}`
      const bundle = readDeliverableBundle(deskDir, dirRel)
      if (!bundle.ok) continue
      const full = join(root, entry.name)
      const st = statSync(full)
      const heading = /^#\s+(.+)$/mu.exec(bundle.primaryContent)?.[1]?.trim()
      const verify = parseDeliverableVerification(dataDir, deskDir, dirRel, bundle.files, bundle.primaryContent || bundle.readmeContent || '', bundle.readmeContent)
      const matchedById = verify?.authorSeatId ? seats.find(s => s.id === verify.authorSeatId) : undefined
      const matchedByLabel = verify?.authorLabel ? seats.find(s => s.displayName === verify.authorLabel) : undefined
      const authorSeatId = matchedById?.id ?? matchedByLabel?.id ?? verify?.authorSeatId
      const authorLabel = verify?.authorLabel ?? matchedById?.displayName
      items.push({
        dir: dirRel,
        title: heading ?? entry.name,
        files: bundle.files,
        updatedAt: st.mtime.toISOString(),
        verified: verify?.trust === 'host-recomputed',
        ...(verify !== undefined ? { verificationTrust: verify.trust } : {}),
        factCount: countFactBullets(bundle.primaryContent || bundle.readmeContent || ''),
        ...(authorSeatId ? { authorSeatId } : {}),
        ...(authorLabel ? { authorLabel } : {}),
        mtimeMs: st.mtimeMs,
      })
    }
  } catch (err) {
    cabinetLogger(ctx, 'routes').warn(`failed to list deliverables under ${root}: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
  return items.sort((a, b) => b.mtimeMs - a.mtimeMs).map(({ mtimeMs: _m, ...rest }) => rest)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const BRAIN_NON_MEMORY_MAX_BYTES = 128 * 1024

function sliceBadge(raw: string, maxGraphemes = 4): string {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  if (typeof Intl.Segmenter === 'function') {
    const segs: string[] = []
    for (const s of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)) {
      segs.push(s.segment)
      if (segs.length >= maxGraphemes) break
    }
    return segs.join('')
  }
  return Array.from(trimmed).slice(0, maxGraphemes).join('')
}

function seatIdFromBrainKey(canonicalKey: string): string | undefined {
  return /^advisors\/([^/]+)\//u.exec(canonicalKey)?.[1]
}

/**
 * BUG-146: resolve one allowlisted brain key to its canonical spelling. The SAME canonical key
 * drives the memory cap, the incremental memory revision and every response echo, so a
 * `"shared/MEMORY.md "` variant can never write the real file while bypassing the ceiling.
 */
function resolveEditableBrainKey(host: CabinetHostService, key: string): string | undefined {
  const canonicalKey = key.trim()
  if (canonicalKey === 'USER.md' || canonicalKey === 'shared/MEMORY.md' || canonicalKey === 'shared/commitments.md') {
    return canonicalKey
  }
  const match = /^advisors\/([^/]+)\/(SOUL|MEMORY)\.md$/u.exec(canonicalKey)
  if (match === null) return undefined
  const seatId = match[1]!
  if (!SEAT_ID_RE.test(seatId) || host.getSeatById(seatId) === undefined) return undefined
  return canonicalKey
}

type BrainFileRead =
  | { readonly kind: 'ok'; readonly content: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'refused'; readonly status: 403 | 500; readonly error: string }

function openBrainBoundary(host: CabinetHostService, createRoot: boolean): SafeBoundaryFs | undefined {
  if (!existsSync(host.dataDir)) {
    if (!createRoot) return undefined
    try {
      mkdirSync(host.dataDir, { recursive: true })
    } catch {
      return undefined
    }
  }
  const opened = SafeBoundaryFs.open({ root: host.dataDir, label: 'cabinet data directory' })
  return opened.kind === 'ok' ? opened.value : undefined
}

/** Read through `SafeBoundaryFs`: a symlinked brain file (or symlinked parent) is a 403, never a leak. */
function readBrainFile(boundary: SafeBoundaryFs | undefined, canonicalKey: string): BrainFileRead {
  if (boundary === undefined) return { kind: 'absent' }
  const rel = asRelativePath(canonicalKey)
  if (rel.kind !== 'ok') return { kind: 'refused', status: 403, error: rel.reason }
  const read = boundary.readText(rel.value)
  if (read.kind === 'ok') return { kind: 'ok', content: read.value }
  if (read.kind === 'absent') return { kind: 'absent' }
  if (read.kind === 'escaped') {
    return { kind: 'refused', status: 403, error: describeFailure(read) ?? 'path escapes the cabinet data directory' }
  }
  return { kind: 'refused', status: 500, error: describeFailure(read) ?? 'cannot read brain file' }
}

async function writeBrainFile(
  boundary: SafeBoundaryFs | undefined,
  canonicalKey: string,
  content: string,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly status: 403 | 500; readonly error: string }> {
  if (boundary === undefined) return { ok: false, status: 500, error: 'cabinet data directory unavailable.' }
  const rel = asRelativePath(canonicalKey)
  if (rel.kind !== 'ok') return { ok: false, status: 403, error: rel.reason }
  const written = await boundary.writeText(rel.value, content)
  if (written.kind === 'ok') return { ok: true }
  return {
    ok: false,
    status: written.kind === 'escaped' ? 403 : 500,
    error: describeFailure(written) ?? 'cannot write brain file',
  }
}

const RECEIPT_TTL_MS = 10 * 60_000

const MEMORY_HISTORY_LIMIT = 40

/** BUG-112: recent memory provenance of every status, never TTL-truncated. */
function selectMemoryProposalHistory(dataDir: string): readonly MemoryProposalRecord[] {
  const loaded = loadMemoryProposals(dataDir)
  if (loaded.kind !== 'ok') return []
  return loaded.value.slice(-MEMORY_HISTORY_LIMIT)
}

function selectActiveMemoryProposals(dataDir: string): readonly MemoryProposalRecord[] {
  const loaded = loadMemoryProposals(dataDir)
  if (loaded.kind !== 'ok') return []
  const now = Date.now()
  return loaded.value
    .filter((p) => {
      if (p.status === 'pending') return true
      if (p.status === 'applied') {
        const ts = Date.parse(p.createdAt)
        return Number.isFinite(ts) && now - ts <= RECEIPT_TTL_MS
      }
      return false
    })
    .slice(-6)
}

async function handleGetState(ctx: Context, host: CabinetHostService, roster: CabinetRosterService): Promise<Response> {
  const manifest = host.getManifest()
  const loadedConflicts = loadConflicts(host.dataDir)
  const conflicts = loadedConflicts.kind === 'ok' ? loadedConflicts.value : []
  const auditTail = readIfcAuditEntries(host.dataDir, 40)
  const deliverables = listDeliverableBundles(host.dataDir, host.deskDir, manifest.seats, ctx)
  roster.scanInboxNow()
  // BUG-125: reads re-validate active matters against what the deliverables actually declare, so an
  // upgraded home stops showing「✓ 已交付」over a README that still says draft / for review.
  roster.reconcileActiveMatters()
  const primarySeatId = resolvePrimarySeat(manifest)?.id
  const activeDispatches = roster.getActiveDispatches()
  const recentDispatches = roster.getDispatches().slice(-10).reverse()
  const memoryProposals = selectActiveMemoryProposals(host.dataDir)
  // BUG-112: provenance survives the transient receipt — the panel reads the full recent history,
  // so「为什么记这个」still answers hours later instead of expiring after 10 minutes.
  const memoryProposalHistory = selectMemoryProposalHistory(host.dataDir)
  const inboxArrivals = roster.getInboxArrivals()

  const schedulesBySeat: Record<string, readonly { readonly id: string; readonly title: string; readonly scheduledAt?: string; readonly kind?: string }[]> = {}
  const schedSvc = ctx.get('schedule')
  if (schedSvc !== undefined) {
    for (const seat of manifest.seats) {
      if (seat.currentSessionId === undefined) continue
      try {
        const list = await schedSvc.list({ sessionId: SessionId(seat.currentSessionId) })
        schedulesBySeat[seat.id] = list
          .slice(0, 4)
          .map(r => ({
            id: String(r.id),
            title: r.title,
            ...(typeof r.scheduledAt === 'string' ? { scheduledAt: r.scheduledAt } : {}),
            ...(typeof r.kind === 'string' ? { kind: r.kind } : {}),
          }))
      } catch (err) {
        cabinetLogger(ctx, 'routes').warn(`schedule.list failed for seat=${seat.id} session=${seat.currentSessionId}: ${err instanceof Error ? err.message : String(err)}`)
        schedulesBySeat[seat.id] = []
      }
    }
  }

  const seatBlankById: Record<string, boolean> = {}
  const primaryTopicSessionIds: string[] = []
  const matters = host.getMatters()
  const matterSessionIds = new Set(matters.map(m => m.sessionId))
  const boundSessionIds = new Set(manifest.seats.map(s => s.currentSessionId).filter((id): id is string => id !== undefined))
  const canonicalDesk = resolveCanonicalSync(host.deskDir, host.deskDir)
  const blankBySid = new Map<string, boolean>()
  const sc = ctx.get('sessionController')
  if (sc !== undefined && typeof sc.list === 'function') {
    try {
      const res = await sc.list({}, new AbortController().signal)
      const items = Array.isArray(res) ? res : (Array.isArray(res?.items) ? res.items : [])
      for (const s of items) blankBySid.set(String(s.sessionId), s.blank === true)
      for (const item of items) {
        const sid = String(item.sessionId)
        if (boundSessionIds.has(sid) || matterSessionIds.has(sid)) continue
        const rec = item as { readonly cwd?: unknown; readonly agentPreset?: unknown; readonly origin?: unknown; readonly blank?: unknown }
        if (rec.origin === 'subagent' || rec.blank === true) continue
        if (typeof rec.cwd === 'string' && resolveCanonicalSync(rec.cwd, host.deskDir) === canonicalDesk) {
          const p = typeof rec.agentPreset === 'string' ? rec.agentPreset : 'cabinet-general'
          if (p === 'cabinet-general') primaryTopicSessionIds.push(sid)
        }
      }
      for (const seat of manifest.seats) {
        if (seat.currentSessionId === undefined) {
          seatBlankById[seat.id] = true
        } else if (blankBySid.has(seat.currentSessionId)) {
          seatBlankById[seat.id] = blankBySid.get(seat.currentSessionId) === true
        }
      }
    } catch (err) {
      cabinetLogger(ctx, 'routes').warn(`sessionController.list failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  const agentsSvc = ctx.get('agents')
  if (agentsSvc !== undefined && typeof agentsSvc.list === 'function') {
    for (const agent of agentsSvc.list()) {
      const sid = String(agent.id)
      if (boundSessionIds.has(sid) || matterSessionIds.has(sid) || primaryTopicSessionIds.includes(sid)) continue
      if (agent.session?.header?.origin === 'subagent') continue
      if (blankBySid.get(sid) === true) continue
      const own = typeof agent.session?.ownEvents === 'function' ? agent.session.ownEvents() : []
      if (own.length > 0 && !own.some(e => (e as { type?: string }).type === 'turn/start' || (e as { type?: string }).type === 'user/message')) continue
      if (host.classifySessionRole(agent) === 'primary-topic') primaryTopicSessionIds.push(sid)
    }
  }

  const wsReg = ctx.get('workspaceRegistry') as { readonly archivedSessionIds?: readonly unknown[] } | undefined
  const archivedSessionSet = new Set((wsReg?.archivedSessionIds ?? []).map(String))
  const clientManifest = archivedSessionSet.size === 0 ? manifest : {
    ...manifest,
    seats: manifest.seats.map((seat) => {
      if (seat.currentSessionId !== undefined && archivedSessionSet.has(seat.currentSessionId)) {
        seatBlankById[seat.id] = true
        const { currentSessionId: _archived, ...rest } = seat
        return rest
      }
      return seat
    }),
  }

  const reconcileError = roster.getReconcileError()
  return jsonRes({
    ok: true,
    dataDir: host.dataDir,
    deskDir: host.deskDir,
    ...(primarySeatId !== undefined ? { primarySeatId } : {}),
    manifest: clientManifest,
    conflicts,
    auditTail,
    deliverables,
    schedulesBySeat,
    seatBlankById,
    primaryTopicSessionIds,
    matters,
    turnIntentBySession: host.getAllTurnIntents(),
    activeDispatches,
    recentDispatches,
    memoryProposals,
    memoryProposalHistory,
    inboxArrivals,
    routines: roster.getRoutines(),
    ...(reconcileError !== undefined ? { reconcileError } : {}),
  })
}

/**
 * BUG-148: refuse a seat mutation before it touches disk. `saveCabinetManifest` already validates,
 * but it runs AFTER `advisors/<id>/{SOUL,MEMORY}.md` were written — an invalid color or an
 * `(cabinet-external, confidential)` tier used to leave an orphan advisor directory behind.
 */
function seatCandidateRejection(candidate: unknown): string | undefined {
  const validated = validateCabinetManifest(candidate)
  if (validated.kind === 'ok') return undefined
  return `refusing to write invalid cabinet.yaml: ${validated.kind === 'corrupt' ? validated.reason : validated.kind}`
}

interface SeatArtifactSnapshot {
  readonly advisorDir: string
  readonly dirExisted: boolean
  readonly files: readonly { readonly path: string; readonly previous: string | undefined }[]
}

/** Stage `<cabinetHome>/advisors/<id>/*`, remembering prior bytes so a failed commit can undo it. */
function writeSeatArtifacts(advisorDir: string, files: Readonly<Record<string, string>>): SeatArtifactSnapshot {
  const dirExisted = existsSync(advisorDir)
  mkdirSync(advisorDir, { recursive: true })
  const snapshots: Array<{ path: string; previous: string | undefined }> = []
  for (const [name, content] of Object.entries(files)) {
    const path = join(advisorDir, name)
    const previous = existsSync(path) ? readFileSync(path, 'utf8') : undefined
    atomicWriteFileSync(path, content)
    snapshots.push({ path, previous })
  }
  return { advisorDir, dirExisted, files: snapshots }
}

function rollbackSeatArtifacts(ctx: Context, seatId: string, snapshot: SeatArtifactSnapshot): void {
  try {
    for (const file of snapshot.files) {
      if (file.previous === undefined) rmSync(file.path, { force: true })
      else atomicWriteFileSync(file.path, file.previous)
    }
    if (!snapshot.dirExisted) rmSync(snapshot.advisorDir, { recursive: true, force: true })
  } catch (err) {
    cabinetLogger(ctx, 'routes').error(`seat artifact rollback failed for seat=${seatId}: ${errorMessage(err)}`)
  }
}

/**
 * BUG-142: restore the WHOLE previous seat spec (preset, clearance, canDispatch, primary, persona,
 * authorized dirs) after a failed preset rotation. Restoring `preset` alone could either re-create
 * the forbidden `(cabinet-external, confidential)` pair (rollback throws, escalation becomes
 * permanent) or silently strip the principal's `primary` / dispatch authority.
 *
 * Optimistic-lock retries re-read the latest manifest so a concurrent unrelated commit is never
 * clobbered; a session rebound by another path is kept rather than resurrecting an archived one.
 */
async function restoreSeatSpec(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
  seatId: string,
  existing: SeatSpec,
): Promise<boolean> {
  const { primary: existingPrimary, ...existingRest } = existing
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = host.getManifest()
    const index = current.seats.findIndex(seat => seat.id === seatId)
    if (index === -1) {
      cabinetLogger(ctx, 'routes').error(`preset rollback failed for seat=${seatId}: seat disappeared from cabinet.yaml`)
      return false
    }
    const latest = current.seats[index]!
    const otherPrimary = current.seats.some(seat => seat.id !== seatId && seat.disabled !== true && seat.primary === true)
    let restored: SeatSpec = otherPrimary && existingPrimary === true ? { ...existingRest } : { ...existing }
    const latestSessionId = latest.currentSessionId
    if (latestSessionId !== undefined && latestSessionId !== existing.currentSessionId) {
      // BUG-381: rotation already committed a new session created under `latest.preset`/`latest.clearance`;
      // rolling metadata back to `existing` would bind old security tier onto the new session.
      cabinetLogger(ctx, 'routes').error(
        `preset rollback refused for seat=${seatId}: currentSessionId changed (${existing.currentSessionId ?? 'none'} -> ${latestSessionId}); keeping preset=${latest.preset}`,
      )
      return false
    }
    const nextSeats = current.seats.map((seat, i) => (i === index ? restored : seat))
    try {
      host.commitManifest({ ...current, seats: nextSeats }, current.revision)
      roster.syncDispatchTools()
      return true
    } catch (err) {
      if (err instanceof RevisionConflictError && attempt + 1 < 4) continue
      cabinetLogger(ctx, 'routes').error(
        `preset rollback failed for seat=${seatId} rev=${current.revision}: ${errorMessage(err)}`,
      )
      return false
    }
  }
  cabinetLogger(ctx, 'routes').error(`preset rollback failed for seat=${seatId}: optimistic-lock retries exhausted`)
  return false
}

async function handlePostSeat(ctx: Context, host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, error: 'Invalid JSON body.' }, 400)
  const action = body.action
  const manifest = host.getManifest()

  try {
    if (action === 'rotate') {
      const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
      if (seatId === '') return jsonRes({ ok: false, error: 'seatId is required.' }, 400)
      const outcome = await roster.rotateSeat(seatId)
      return jsonRes({ ok: true, outcome, manifest: host.getManifest() })
    }

    if (action === 'clone') {
      const sourceId = typeof body.sourceSeatId === 'string' ? body.sourceSeatId.trim() : ''
      const newId = typeof body.id === 'string' ? body.id.trim() : ''
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
      const source = host.getSeatById(sourceId)
      if (source === undefined) return jsonRes({ ok: false, error: `Unknown source seat: ${sourceId}` }, 404)
      if (!SEAT_ID_RE.test(newId) || manifest.seats.some(s => s.id === newId)) {
        return jsonRes({ ok: false, error: `Invalid or duplicate seat id: ${newId}` }, 400)
      }
      if (displayName === '') return jsonRes({ ok: false, error: 'displayName is required.' }, 400)
      const cloned = cloneSeatSafe(source, {
        id: newId,
        displayName,
        ...(typeof body.roleSummary === 'string' && body.roleSummary.trim() !== '' ? { roleSummary: body.roleSummary.trim() } : {}),
        ...(typeof body.badge === 'string' && body.badge.trim() !== '' ? { badge: sliceBadge(body.badge) } : {}),
        ...(typeof body.color === 'string' && body.color.trim() !== '' ? { color: body.color.trim() } : {}),
      })
      const candidate = { ...manifest, seats: [...manifest.seats, cloned] }
      const rejection = seatCandidateRejection(candidate)
      if (rejection !== undefined) return jsonRes({ ok: false, error: rejection }, 400)
      const advisorDir = join(host.dataDir, 'advisors', cloned.id)
      const staged: Record<string, string> = {}
      const srcSoul = join(host.dataDir, 'advisors', source.id, 'SOUL.md')
      if (existsSync(srcSoul) && !existsSync(join(advisorDir, 'SOUL.md'))) {
        staged['SOUL.md'] = readFileSync(srcSoul, 'utf8')
      }
      if (!existsSync(join(advisorDir, 'MEMORY.md'))) {
        staged['MEMORY.md'] = `# ${cloned.displayName} — Memory\n`
      }
      let snapshot: SeatArtifactSnapshot
      try {
        snapshot = writeSeatArtifacts(advisorDir, staged)
      } catch (err) {
        return jsonRes({ ok: false, error: errorMessage(err) }, 500)
      }
      try {
        host.commitManifest(candidate, manifest.revision)
      } catch (err) {
        rollbackSeatArtifacts(ctx, cloned.id, snapshot)
        if (err instanceof RevisionConflictError) throw err
        return jsonRes({ ok: false, error: errorMessage(err) }, 500)
      }
      await roster.reconcileSeats()
      return jsonRes({ ok: true, seat: host.getSeatById(cloned.id), manifest: host.getManifest() })
    }

    if (action === 'create') {
      const id = typeof body.id === 'string' ? body.id.trim() : ''
      const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
      const roleSummary = typeof body.roleSummary === 'string' ? body.roleSummary.trim() : ''
      const preset = body.preset as CabinetPresetId
      const clearance = body.clearance as ClearanceLevel
      if (!SEAT_ID_RE.test(id) || manifest.seats.some(s => s.id === id)) {
        return jsonRes({ ok: false, error: `Invalid or duplicate seat id: ${id}` }, 400)
      }
      if (displayName === '' || !PRESETS.has(preset) || !CLEARANCES.has(clearance)) {
        return jsonRes({ ok: false, error: 'displayName, valid preset, and valid clearance are required.' }, 400)
      }
      const authorizedDirs = body.authorizedDirs === undefined
        ? []
        : parseAuthorizedDirs(body.authorizedDirs, { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir })
      if (authorizedDirs === undefined) return jsonRes({ ok: false, error: 'Invalid authorizedDirs.' }, 400)
      const nextSeat: SeatSpec = {
        id,
        displayName,
        roleSummary: roleSummary || `${displayName} (${preset})`,
        preset,
        clearance,
        canDispatch: body.canDispatch === true,
        canConsult: Array.isArray(body.canConsult) ? body.canConsult.filter((v): v is string => typeof v === 'string') : [],
        authorizedDirs,
        skills: Array.isArray(body.skills) ? body.skills.filter((v): v is string => typeof v === 'string') : [],
        badge: typeof body.badge === 'string' && body.badge.trim() !== '' ? sliceBadge(body.badge) : sliceBadge(displayName, 1),
        color: typeof body.color === 'string' && body.color.trim() !== '' ? body.color.trim() : '#0f766e',
      }
      const candidate = { ...manifest, seats: [...manifest.seats, nextSeat] }
      const rejection = seatCandidateRejection(candidate)
      if (rejection !== undefined) return jsonRes({ ok: false, error: rejection }, 400)
      const advisorDir = join(host.dataDir, 'advisors', id)
      let snapshot: SeatArtifactSnapshot
      try {
        snapshot = writeSeatArtifacts(advisorDir, {
          'SOUL.md': `# ${displayName}\n\n${nextSeat.roleSummary}\n`,
          'MEMORY.md': `# ${displayName} — Memory\n`,
        })
      } catch (err) {
        return jsonRes({ ok: false, error: errorMessage(err) }, 500)
      }
      try {
        host.commitManifest(candidate, manifest.revision)
      } catch (err) {
        rollbackSeatArtifacts(ctx, id, snapshot)
        if (err instanceof RevisionConflictError) throw err
        return jsonRes({ ok: false, error: errorMessage(err) }, 500)
      }
      await roster.reconcileSeats()
      roster.syncDispatchTools()
      return jsonRes({ ok: true, seat: host.getSeatById(id), manifest: host.getManifest() })
    }

    if (action === 'update' || action === 'toggle-disabled') {
      const seatId = typeof body.seatId === 'string' ? body.seatId.trim() : ''
      const existing = host.getSeatById(seatId)
      if (existing === undefined) return jsonRes({ ok: false, error: `Unknown seat: ${seatId}` }, 404)
      let updated: SeatSpec = existing
      if (action === 'toggle-disabled') {
        if (existing.primary === true && existing.disabled !== true) {
          return jsonRes({ ok: false, error: '主入口席位不可停用。' }, 409)
        }
        updated = { ...existing, disabled: existing.disabled !== true }
      } else {
        const nextPreset = body.preset === undefined ? existing.preset : (body.preset as CabinetPresetId)
        const nextClearance = body.clearance === undefined ? existing.clearance : (body.clearance as ClearanceLevel)
        if (!PRESETS.has(nextPreset) || !CLEARANCES.has(nextClearance)) {
          return jsonRes({ ok: false, error: 'Invalid preset or clearance.' }, 400)
        }
        const nextCanDispatch = typeof body.canDispatch === 'boolean' ? body.canDispatch : existing.canDispatch
        if (existing.primary === true && (nextPreset !== 'cabinet-general' || nextCanDispatch === false)) {
          return jsonRes({ ok: false, error: '主入口席位须保持综合协调档并保留跨席调度权限。' }, 409)
        }
        const nextDirs = body.authorizedDirs === undefined
          ? existing.authorizedDirs
          : parseAuthorizedDirs(body.authorizedDirs, { userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir })
        if (nextDirs === undefined) return jsonRes({ ok: false, error: 'Invalid authorizedDirs.' }, 400)
        const { primary: existingPrimary, ...existingWithoutPrimary } = existing
        let nextBadge = existing.badge
        if ('badge' in body) {
          if (typeof body.badge !== 'string' || body.badge.trim() === '') {
            return jsonRes({ ok: false, error: 'badge must be a non-empty string.' }, 400)
          }
          nextBadge = sliceBadge(body.badge)
        }
        updated = {
          ...existingWithoutPrimary,
          ...(nextPreset === 'cabinet-general' && existingPrimary === true ? { primary: true } : {}),
          displayName: typeof body.displayName === 'string' && body.displayName.trim() !== '' ? body.displayName.trim() : existing.displayName,
          roleSummary: typeof body.roleSummary === 'string' ? body.roleSummary.trim() : existing.roleSummary,
          preset: nextPreset,
          clearance: nextClearance,
          canDispatch: nextCanDispatch,
          canConsult: Array.isArray(body.canConsult) ? body.canConsult.filter((v): v is string => typeof v === 'string') : existing.canConsult,
          authorizedDirs: nextDirs,
          ...(Array.isArray(body.skills) ? { skills: body.skills.filter((v): v is string => typeof v === 'string') } : {}),
          badge: nextBadge,
          color: typeof body.color === 'string' && body.color.trim() !== '' ? body.color.trim() : existing.color,
        }
      }
      const presetChanged = updated.preset !== existing.preset
      const securityChanged = updated.clearance !== existing.clearance || JSON.stringify(updated.authorizedDirs) !== JSON.stringify(existing.authorizedDirs)
      if ((presetChanged || securityChanged) && updated.disabled !== true && existing.currentSessionId !== undefined) {
        const busy = roster.isSeatBusy(seatId)
        if (busy.busy) {
          return jsonRes({ ok: false, error: `席位「${existing.displayName}」正在执行任务或等待审批，请完成后再修改能力档位或安全边界。` }, 409)
        }
      }
      let archivedDisabledSid: string | undefined
      if (presetChanged && updated.disabled === true && updated.currentSessionId !== undefined) {
        archivedDisabledSid = updated.currentSessionId
        const { currentSessionId: _dropped, ...withoutSid } = updated
        updated = withoutSid
      }
      const nextSeats = manifest.seats.map(s => (s.id === seatId ? updated : s))
      const rejection = seatCandidateRejection({ ...manifest, seats: nextSeats })
      if (rejection !== undefined) return jsonRes({ ok: false, error: rejection }, 400)
      host.commitManifest({ ...manifest, seats: nextSeats }, manifest.revision)
      if (archivedDisabledSid !== undefined) {
        const registry = ctx.get('workspaceRegistry')
        if (typeof registry?.archiveSession === 'function') {
          await registry.archiveSession(SessionId(archivedDisabledSid), { stopActivity: true }).catch((err: unknown) => {
            cabinetLogger(ctx, 'routes').warn(`archiveSession failed for disabled seat=${seatId} session=${archivedDisabledSid}: ${errorMessage(err)}`)
          })
        }
        await roster.syncRoutineSchedules().catch((err: unknown) => {
          cabinetLogger(ctx, 'routes').warn(`syncRoutineSchedules failed after seat=${seatId} preset change: ${errorMessage(err)}`)
        })
      }
      let presetSync: { readonly rotated: boolean; readonly outcome?: unknown } | undefined
      if (presetChanged && updated.disabled !== true && updated.currentSessionId !== undefined) {
        try {
          presetSync = await roster.syncSeatPresetOrRotate(seatId)
        } catch (err) {
          // BUG-142: a preset-only rollback can re-create the forbidden external+confidential pair
          // (the rollback then throws and the escalation becomes permanent), or silently strip the
          // principal's primary/canDispatch authority. Restore the WHOLE previous seat snapshot.
          const restored = await restoreSeatSpec(ctx, host, roster, seatId, existing)
          if (!restored) {
            cabinetLogger(ctx, 'routes').error(
              `seat=${seatId} may still advertise a preset that diverges from its bound session; manual review required`,
            )
          }
          throw err
        }
      }
      if (updated.displayName !== existing.displayName && !presetSync?.rotated && updated.currentSessionId !== undefined) {
        const sc = ctx.get('sessionController')
        if (sc !== undefined) {
          await sc.rename({ sessionId: SessionId(updated.currentSessionId), title: updated.displayName }).catch((err: unknown) => {
            cabinetLogger(ctx, 'routes').warn(`sessionController.rename failed for seat=${seatId} session=${updated.currentSessionId}: ${err instanceof Error ? err.message : String(err)}`)
          })
        }
      }
      if (updated.disabled !== true && updated.currentSessionId === undefined) {
        await roster.reconcileSeats()
      }
      if (updated.disabled !== existing.disabled) {
        await roster.syncRoutineSchedules().catch((err: unknown) => {
          cabinetLogger(ctx, 'routes').warn(`syncRoutineSchedules failed after seat=${seatId} disabled change: ${errorMessage(err)}`)
        })
      }
      roster.syncDispatchTools()
      return jsonRes({
        ok: true,
        seat: host.getSeatById(seatId),
        manifest: host.getManifest(),
        ...(presetSync?.rotated ? { rotated: true, outcome: presetSync.outcome } : {}),
      })
    }

    return jsonRes({ ok: false, error: `Unsupported seat action: ${String(action)}` }, 400)
  } catch (error) {
    if (error instanceof RevisionConflictError) {
      return jsonRes({ ok: false, error: error.message }, 409)
    }
    if (error instanceof CabinetDomainError) {
      return jsonRes({ ok: false, error: error.message }, error.status)
    }
    return jsonRes({ ok: false, error: errorMessage(error) }, 409)
  }
}

async function handlePostDesk(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, error: 'Invalid JSON body.' }, 400)
  const target = typeof body.deskDir === 'string' ? body.deskDir.trim() : ''
  if (target === '') return jsonRes({ ok: false, error: 'deskDir is required.' }, 400)
  const validation = validateDeskDir(target, {
    dshHome: host.dshHome,
    userHome: host.userHome,
    packageDir: host.packageDir,
    // BUG-161: without the live `<cabinetHome>` a custom data root stayed unprotected, so the
    // confidential vault could be adopted as the desk and read through `/api/cabinet.source`.
    dataDir: host.dataDir,
  })
  if (body.action === 'validate') {
    return jsonRes(validation)
  }
  if (body.action === 'relocate') {
    if (!validation.ok) return jsonRes({ ok: false, error: validation.error ?? 'Invalid desk directory.', errorCode: validation.errorCode, ...(validation.forbiddenReason !== undefined ? { forbiddenReason: validation.forbiddenReason } : {}), warnings: validation.warnings }, 422)
    try {
      const outcomes = await roster.relocateDeskDir(validation.canonicalPath ?? target)
      const migration = roster.getLastDeskMigration()
      return jsonRes({ ok: true, deskDir: host.deskDir, warnings: validation.warnings, warningCodes: validation.warningCodes, ...(migration !== undefined ? { migration } : {}), outcomes, manifest: host.getManifest() })
    } catch (error) {
      return jsonRes({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
    }
  }
  return jsonRes({ ok: false, error: `Unsupported desk action: ${String(body.action)}` }, 400)
}

function fileSha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

async function handleFile(host: CabinetHostService, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const rawKey = new URL(request.url).searchParams.get('key') ?? ''
    const canonicalKey = resolveEditableBrainKey(host, rawKey)
    if (canonicalKey === undefined) return jsonRes({ ok: false, error: `File key not allowed: ${rawKey}` }, 403)
    const read = readBrainFile(openBrainBoundary(host, false), canonicalKey)
    if (read.kind === 'refused') return jsonRes({ ok: false, error: read.error }, read.status)
    const content = read.kind === 'ok' ? read.content : ''
    return jsonRes({ ok: true, key: canonicalKey, content, sha256: fileSha256(content) })
  }
  const body = await readJsonBody(request)
  if (body === undefined || typeof body.key !== 'string' || typeof body.content !== 'string') {
    return jsonRes({ ok: false, error: 'key and content strings are required.' }, 400)
  }
  const canonicalKey = resolveEditableBrainKey(host, body.key)
  if (canonicalKey === undefined) return jsonRes({ ok: false, error: `File key not allowed: ${body.key}` }, 403)
  const expectedSha256 = typeof body.expectedSha256 === 'string' && body.expectedSha256.trim() !== '' ? body.expectedSha256.trim() : undefined
  const content = body.content
  if ((canonicalKey === 'USER.md' || canonicalKey === 'shared/commitments.md' || canonicalKey.endsWith('/SOUL.md')) && content.trim() === '') {
    return jsonRes({ ok: false, error: `${canonicalKey} cannot be empty.` }, 400)
  }
  if (canonicalKey === 'shared/commitments.md' && parseCommitmentsMarkdown(content).length === 0 && !content.includes('（当前无记录）')) {
    return jsonRes({ ok: false, error: 'shared/commitments.md must keep valid structured commitment lines or the empty ledger marker.' }, 400)
  }
  return host.withBrainWriteLock('brain:all', async () => {
    const boundary = openBrainBoundary(host, true)
    if (boundary === undefined) return jsonRes({ ok: false, error: 'cabinet data directory unavailable.' }, 500)
    const current = readBrainFile(boundary, canonicalKey)
    if (current.kind === 'refused') return jsonRes({ ok: false, error: current.error }, current.status)
    const currentText = current.kind === 'ok' ? current.content : ''
    if (expectedSha256 !== undefined && fileSha256(currentText) !== expectedSha256) {
      return jsonRes({ ok: false, errorCode: 'file_modified', error: `${canonicalKey} changed on disk while editing; reload before saving.` }, 409)
    }
    if (canonicalKey === 'USER.md' || canonicalKey.endsWith('MEMORY.md')) {
      const denied = checkMemoryCap(currentText, content, canonicalKey)
      if (denied !== undefined) return jsonRes({ ok: false, error: denied }, 422)
    } else if (Buffer.byteLength(content, 'utf8') > BRAIN_NON_MEMORY_MAX_BYTES) {
      return jsonRes({ ok: false, error: `${canonicalKey} exceeds 128 KB size cap.` }, 422)
    }
    const written = await writeBrainFile(boundary, canonicalKey, content)
    if (!written.ok) return jsonRes({ ok: false, error: written.error }, written.status)
    if (canonicalKey === 'USER.md' || canonicalKey.endsWith('MEMORY.md')) {
      const seatScope = seatIdFromBrainKey(canonicalKey)
      host.recordMemoryChange(`Updated ${canonicalKey}`, seatScope !== undefined ? { seatId: seatScope } : undefined)
    }
    return jsonRes({ ok: true, key: canonicalKey, sha256: fileSha256(content) })
  })
}

async function handleConflict(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined || typeof body.id !== 'string' || body.id.trim() === '') {
    return jsonRes({ ok: false, error: 'id and resolution are required.' }, 400)
  }
  const conflictId = body.id.trim()
  const resolution = body.resolution
  if (resolution !== 'keep_existing' && resolution !== 'accept_proposed') {
    return jsonRes({ ok: false, error: 'resolution must be keep_existing or accept_proposed.' }, 400)
  }
  return host.withBrainWriteLock('brain:all', async () => {
    const loaded = loadConflicts(host.dataDir)
    if (loaded.kind !== 'ok') return jsonRes({ ok: false, error: 'conflicts.json unreadable.' }, 500)
    const target = loaded.value.find(c => c.id === conflictId)
    if (target === undefined) return jsonRes({ ok: false, error: `Conflict not found: ${conflictId}` }, 404)
    // BUG-147: resolution is a one-shot state transition. Re-accepting a resolved conflict used to
    // append the same claim again while reporting success.
    if (target.status !== 'pending') {
      return jsonRes({ ok: false, error: `Conflict ${target.id} is already resolved (${target.status}).` }, 409)
    }
    let writtenFileKey: string | undefined
    if (resolution === 'accept_proposed') {
      // BUG-169: accepting an externally-sourced claim overwrites the principal's standing rule;
      // the server must not take any client's word for it without the explicit acknowledgement flag.
      if (target.untrusted === true && body.confirmUntrusted !== true) {
        return jsonRes({ ok: false, error: 'This conflict came from an untrusted external source; resend with confirmUntrusted: true after the principal acknowledged it.' }, 409)
      }
      // BUG-291: unknown/deleted targetFile must be rejected with 403, never degraded to shared/MEMORY.md.
      const canonicalKey = resolveEditableBrainKey(host, target.targetFile)
      if (canonicalKey === undefined) {
        return jsonRes({ ok: false, error: `Target file not allowed: ${target.targetFile}` }, 403)
      }
      const boundary = openBrainBoundary(host, true)
      if (boundary === undefined) return jsonRes({ ok: false, error: 'cabinet data directory unavailable.' }, 500)
      const read = readBrainFile(boundary, canonicalKey)
      if (read.kind === 'refused') return jsonRes({ ok: false, error: read.error }, read.status)
      const applied = applyConflictClaim({
        currentText: read.kind === 'ok' ? read.content : '',
        existingClaim: target.existingClaim,
        proposedClaim: target.proposedClaim,
        fileLabel: canonicalKey,
        untrustedContext: target.untrusted,
      })
      // A cap or guard refusal is a hard 422 with conflicts.json untouched: the principal never sees a
      //「已采纳」mark over a write that never happened.
      if (!applied.ok) return jsonRes({ ok: false, error: applied.error }, 422)
      if (applied.changed) {
        const written = await writeBrainFile(boundary, canonicalKey, applied.nextText)
        if (!written.ok) return jsonRes({ ok: false, error: written.error }, written.status)
        const seatScope = seatIdFromBrainKey(canonicalKey)
        host.recordMemoryChange(`${canonicalKey}: ${applied.normalizedClaim}`, seatScope !== undefined ? { seatId: seatScope } : undefined)
      }
      writtenFileKey = canonicalKey
    }
    const updated = resolveConflict(loaded.value, conflictId, resolution)
    saveConflicts(host.dataDir, updated)
    return jsonRes({ ok: true, conflicts: updated, ...(writtenFileKey !== undefined ? { writtenFileKey } : {}) })
  })
}

interface DeliverableVerifyRow {
  readonly label: string
  readonly value: string
  readonly ok?: boolean
}

function parseDeliverableVerification(
  dataDir: string,
  deskDir: string,
  dir: string,
  files: readonly string[],
  documentText: string,
  readmeContent?: string,
): {
  readonly header?: string
  readonly rows: readonly DeliverableVerifyRow[]
  readonly authorSeatId?: string
  readonly authorLabel?: string
  /** BUG-116: only `host-recomputed` may be presented as「已机械复核」. */
  readonly trust: VerificationTrust
  readonly trustReason?: string
} | undefined {
  const verifyFile = files.find(f => /^verif(?:y|ication)\.json$/iu.test(f))
  const candidates = readmeContent !== undefined && readmeContent !== documentText ? [documentText, readmeContent] : [documentText]
  const hostReceipt = readMatchingHostVerificationReceipt(dataDir, dir, candidates, (fileName) => {
    const f = readDeliverableFile(deskDir, dir, fileName)
    return f.ok ? f.content : undefined
  })
  // BUG-409: an intact cryptographic host receipt outranks self-declared verification.json metadata.
  if (hostReceipt !== undefined) {
    let authorSeatId: string | undefined
    let authorLabel: string | undefined
    if (verifyFile !== undefined) {
      const metaRaw = readDeliverableFile(deskDir, dir, verifyFile)
      if (metaRaw.ok) {
        try {
          const parsedMeta = JSON.parse(metaRaw.content) as Record<string, unknown> | null
          if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
            if (typeof parsedMeta.authorSeatId === 'string' && parsedMeta.authorSeatId.trim() !== '') authorSeatId = parsedMeta.authorSeatId.trim()
            else if (typeof parsedMeta.seatId === 'string' && parsedMeta.seatId.trim() !== '') authorSeatId = parsedMeta.seatId.trim()
            if (typeof parsedMeta.authorLabel === 'string' && parsedMeta.authorLabel.trim() !== '') authorLabel = parsedMeta.authorLabel.trim()
            else if (typeof parsedMeta.author === 'string' && parsedMeta.author.trim() !== '') authorLabel = parsedMeta.author.trim()
          }
        } catch { /* metadata optional when host receipt is intact */ }
      }
    }
    return {
      header: hostReceipt.header,
      rows: hostReceipt.rows,
      authorSeatId: authorSeatId ?? hostReceipt.seatId,
      ...(authorLabel === undefined ? {} : { authorLabel }),
      trust: 'host-recomputed',
    }
  }
  if (verifyFile === undefined) return undefined
  const bundleDir = resolveCanonicalSync(join(deskDir, dir), '/')
  if (!isSafeRegularFileInDir(bundleDir, verifyFile)) {
    return {
      rows: [],
      trust: 'seat-declared',
      trustReason: `${verifyFile} 为软链或非普通文件，拒绝机械核验（已降级为席位自报）`,
    }
  }
  const raw = readDeliverableFile(deskDir, dir, verifyFile)
  if (!raw.ok) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.content)
  } catch {
    return {
      rows: [],
      trust: 'seat-declared',
      trustReason: `${verifyFile} JSON 损坏或被截断，无法机械核验（已降级为席位自报）`,
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      rows: [],
      trust: 'seat-declared',
      trustReason: `${verifyFile} 结构非法（非 JSON 对象），已降级为席位自报`,
    }
  }
  const rec = parsed as Record<string, unknown>
  if (rec.checks !== undefined && !Array.isArray(rec.checks)) {
    return {
      rows: [],
      trust: 'seat-declared',
      trustReason: `${verifyFile} checks 字段格式非法，已降级为席位自报`,
    }
  }
  const header = typeof rec.summary === 'string' && rec.summary.trim() !== '' ? rec.summary.trim() : undefined
  const authorSeatId = typeof rec.authorSeatId === 'string' && rec.authorSeatId.trim() !== ''
    ? rec.authorSeatId.trim()
    : (typeof rec.seatId === 'string' && rec.seatId.trim() !== '' ? rec.seatId.trim() : undefined)
  const authorLabel = typeof rec.authorLabel === 'string' && rec.authorLabel.trim() !== ''
    ? rec.authorLabel.trim()
    : (typeof rec.author === 'string' && rec.author.trim() !== '' ? rec.author.trim() : undefined)
  const internalRows: Array<{ readonly label: string; readonly value: string; readonly source: 'check' | 'figure' | 'total' }> = []
  const malformedProblems: string[] = []
  let hasFailedCheck = false
  if (Array.isArray(rec.checks)) {
    for (const item of rec.checks) {
      if (item === null || typeof item !== 'object') {
        malformedProblems.push(`${verifyFile} checks 包含非法条目，已降级为席位自报`)
        continue
      }
      const c = item as Record<string, unknown>
      const lbl = typeof c.label === 'string' ? c.label : (typeof c.claim === 'string' ? c.claim : (typeof c.id === 'string' ? c.id : undefined))
      const rawVal = c.value ?? c.result
      const valStr = typeof rawVal === 'string' || typeof rawVal === 'number' || typeof rawVal === 'boolean'
        ? String(rawVal)
        : (Array.isArray(rawVal) ? rawVal.join(', ') : undefined)
      const okFlag = typeof c.ok === 'boolean' ? c.ok : (typeof c.pass === 'boolean' ? c.pass : undefined)
      if (okFlag === false) hasFailedCheck = true
      if (lbl !== undefined && valStr !== undefined) {
        internalRows.push({ label: lbl, value: valStr, source: 'check' })
      }
    }
  }
  const arith = (rec.arithmetic !== null && typeof rec.arithmetic === 'object' ? rec.arithmetic : rec) as Record<string, unknown>
  const figures: Figure[] = []
  const totals: FigureTotal[] = []
  if (arith.totals !== undefined && !Array.isArray(arith.totals)) {
    malformedProblems.push(`${verifyFile} totals 字段格式非法，已降级为席位自报`)
  } else if (Array.isArray(arith.totals)) {
    for (const t of arith.totals) {
      if (t === null || typeof t !== 'object') {
        malformedProblems.push(`${verifyFile} totals 包含非法条目，已降级为席位自报`)
        continue
      }
      const label = (t as { label?: unknown }).label, value = (t as { value?: unknown }).value
      if (typeof label !== 'string' || label.trim() === '' || typeof value !== 'number' || !Number.isFinite(value)) {
        malformedProblems.push(`${verifyFile} totals 包含非数字或空标签条目，已降级为席位自报`)
        continue
      }
      const over = Array.isArray((t as { over?: unknown }).over) ? ((t as { over: unknown[] }).over).filter((x): x is string => typeof x === 'string') : []
      const script = typeof (t as { script?: unknown }).script === 'string' ? (t as { script: string }).script : ''
      totals.push({ label, value, over, script })
    }
  }
  if (arith.figures !== undefined && !Array.isArray(arith.figures)) {
    malformedProblems.push(`${verifyFile} figures 字段格式非法，已降级为席位自报`)
  } else if (Array.isArray(arith.figures)) {
    for (const f of arith.figures) {
      if (f === null || typeof f !== 'object') {
        malformedProblems.push(`${verifyFile} figures 包含非法条目，已降级为席位自报`)
        continue
      }
      const label = (f as { label?: unknown }).label, value = (f as { value?: unknown }).value
      if (typeof label !== 'string' || label.trim() === '' || typeof value !== 'number' || !Number.isFinite(value)) {
        malformedProblems.push(`${verifyFile} figures 包含非数字或空标签条目，已降级为席位自报`)
        continue
      }
      const script = typeof (f as { script?: unknown }).script === 'string' ? (f as { script: string }).script : ''
      figures.push({ label, value, script })
    }
  }
  // BUG-135: a `verification.json` is a CLAIM. Recompute its arithmetic here, inside the bundle
  // directory, instead of trusting the seat's self-reported ticks.
  const arithmetic = figures.length > 0 || totals.length > 0
    ? checkArithmetic(figures, totals, {
        scriptExists: scriptPath => isSafeRegularFileInDir(bundleDir, scriptPath),
      })
    : undefined
  const totalDeclaredArithmetic = figures.length + totals.length
  const arithmeticProblems = arithmetic === undefined
    ? []
    : arithmetic.kind === 'ok'
      ? [
          ...arithmetic.value.problems.map(problem => `算术复核未通过「${problem.label}」（${problem.reason}）：${problem.detail}`),
          ...(totalDeclaredArithmetic > 0 && arithmetic.value.recomputed < totalDeclaredArithmetic && arithmetic.value.problems.length === 0
            ? ['核验包含未在宿主执行的外包脚本（仅校验存在性，未机械复算），降级为「席位自报」']
            : []),
        ]
      : [arithmetic.kind === 'corrupt' ? `算术复核无法执行：${arithmetic.reason}` : `算术复核结论：${arithmetic.kind}`]
  for (const entry of totals) internalRows.push({ label: entry.label, value: entry.value.toLocaleString('en-US'), source: 'total' })
  for (const entry of figures) internalRows.push({ label: entry.label, value: entry.value.toLocaleString('en-US'), source: 'figure' })
  if (internalRows.length === 0 && malformedProblems.length === 0) return undefined
  // BUG-116/135/367: the host re-derives what it can; seat-written `checks[]` never earn `ok: true`
  // even when sharing a label with a verified figure, `rec.summary` never overrides host header, and
  // failed checks or malformed arithmetic entries downgrade the bundle to「席位自报」.
  const declared: DeclaredNumber[] = [
    ...figures.map(entry => ({ label: entry.label, value: entry.value, kind: 'figure' as const })),
    ...totals.map(entry => ({ label: entry.label, value: entry.value, kind: 'total' as const })),
  ]
  const declaredTotalProblems = [
    ...malformedProblems,
    ...(hasFailedCheck ? [`${verifyFile} checks 包含未通过项，已降级为席位自报`] : []),
    ...arithmeticProblems,
  ]
  const assessment = assessSeatVerification({ documentText, declared, declaredTotalProblems })
  const verifiedLabels = new Set(assessment.verified)
  const honouredRows: DeliverableVerifyRow[] = assessment.trust === 'host-recomputed'
    ? internalRows.map(row => (row.source !== 'check' && verifiedLabels.has(row.label) ? { label: row.label, value: row.value, ok: true } : { label: row.label, value: row.value }))
    : internalRows.map(row => ({ label: row.label, value: row.value }))
  const derivedHeader = assessment.trust === 'host-recomputed'
    ? `${String(assessment.verified.length)}/${String(totalDeclaredArithmetic)} 算术核验通过`
    : header
  return {
    ...(derivedHeader === undefined ? {} : { header: derivedHeader }),
    rows: honouredRows,
    ...(authorSeatId === undefined ? {} : { authorSeatId }),
    ...(authorLabel === undefined ? {} : { authorLabel }),
    trust: assessment.trust,
    ...(assessment.downgradeReason === undefined ? {} : { trustReason: assessment.downgradeReason }),
  }
}

function handleDeliverable(host: CabinetHostService, request: Request): Response {
  const sp = new URL(request.url).searchParams
  const dir = sp.get('dir') ?? ''
  const reqFile = sp.get('file')?.trim() || undefined
  const bundle = readDeliverableBundle(host.deskDir, dir, reqFile)
  if (!bundle.ok) return jsonRes(bundle, 404)
  const scriptFile = bundle.files.find(f => /\.(?:mjs|js|ts|py|sh)$/iu.test(f))
  const scriptView = scriptFile === undefined ? undefined : readDeliverableFile(host.deskDir, dir, scriptFile)
  const verification = parseDeliverableVerification(host.dataDir, host.deskDir, dir, bundle.files, bundle.primaryContent || bundle.readmeContent || '', bundle.readmeContent)
  return jsonRes({
    ok: true,
    bundle,
    ...(scriptView !== undefined && scriptView.ok ? { scriptFile, scriptContent: scriptView.content } : {}),
    ...(verification !== undefined
      ? {
        verification: {
          ...(verification.header ? { header: verification.header } : {}),
          rows: verification.rows,
          trust: verification.trust,
          ...(verification.trustReason !== undefined ? { trustReason: verification.trustReason } : {}),
        },
      }
      : {}),
  })
}

function handleSource(host: CabinetHostService, request: Request): Response {
  const q = new URL(request.url).searchParams
  const target = q.get('target') ?? ''
  const dir = q.get('dir') ?? ''
  const cited = readCitedSource(host.deskDir, target)
  if (cited.ok) return jsonRes(cited)
  if (dir !== '') {
    // Preserve `:L<start>-L<end>` / `#L` / `#p` / `#section` locator for bundle-local citations
    const scopedTarget = `${dir.replace(/\/+$/u, '')}/${target.replace(/^\/+/u, '')}`
    const scopedCited = readCitedSource(host.deskDir, scopedTarget)
    if (scopedCited.ok) return jsonRes(scopedCited)
    const bare = parseCitationLocator(target).filePath
    if (bare !== '' && !isBinaryDocumentExtension(extname(bare))) {
      const fallback = readDeliverableFile(host.deskDir, dir, bare)
      if (fallback.ok) return jsonRes(fallback)
    }
  }
  const status = cited.errorCode === 'escaped' ? 403 : cited.errorCode === 'invalid' ? 400 : cited.errorCode === 'unreadable' ? 422 : 404
  return jsonRes(cited, status)
}

async function handleMemoryProposal(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined || typeof body.id !== 'string' || body.id.trim() === '') {
    return jsonRes({ ok: false, error: 'id and action are required.' }, 400)
  }
  const action = body.action
  if (action !== 'confirm' && action !== 'revert' && action !== 'dismiss') {
    return jsonRes({ ok: false, error: 'action must be confirm, revert, or dismiss.' }, 400)
  }
  return host.withBrainWriteLock('brain:all', async () => {
    const loaded = loadMemoryProposals(host.dataDir)
    if (loaded.kind !== 'ok') return jsonRes({ ok: false, error: 'memory-proposals.json unreadable.' }, 500)
    const idx = loaded.value.findIndex(p => p.id === body.id)
    if (idx === -1) return jsonRes({ ok: false, error: `Memory proposal not found: ${body.id}` }, 404)

    const target = loaded.value[idx]!
    const canonicalKey = resolveEditableBrainKey(host, target.targetFile)
    if (canonicalKey === undefined) {
      return jsonRes({ ok: false, error: `Target file not allowed: ${target.targetFile}` }, 403)
    }
    let updated: MemoryProposalRecord = target
    const seatScope = seatIdFromBrainKey(canonicalKey)
    const changeScope = seatScope !== undefined ? { seatId: seatScope } : undefined

    if (action === 'confirm') {
      if (target.status !== 'pending') {
        return jsonRes({ ok: false, error: `Proposal ${target.id} is not pending (${target.status}).` }, 409)
      }
      const boundary = openBrainBoundary(host, true)
      if (boundary === undefined) return jsonRes({ ok: false, error: 'cabinet data directory unavailable.' }, 500)
      const read = readBrainFile(boundary, canonicalKey)
      if (read.kind === 'refused') return jsonRes({ ok: false, error: read.error }, read.status)
      const current = read.kind === 'ok' ? read.content : ''
      // BUG-421: confirming an untrusted/pinned proposal must still stop at same-heading conflicts
      // inside the write lock instead of silently overwriting a standing rule without Diff + risk ack.
      if (target.replaces === undefined) {
        const conflicting = findConflictingLine(current, target.bullet)
        if (conflicting !== undefined) {
          const loadedConflicts = loadConflicts(host.dataDir)
          const conflictList = loadedConflicts.kind === 'ok' ? loadedConflicts.value : []
          const queued = enqueueConflict(conflictList, {
            targetFile: canonicalKey,
            existingClaim: conflicting,
            proposedClaim: target.bullet,
            sourceSessionId: target.sessionId,
            untrusted: target.untrustedContext,
          })
          saveConflicts(host.dataDir, queued)
          updated = { ...target, status: 'dismissed' }
          saveMemoryProposals(host.dataDir, loaded.value.map((p, i) => (i === idx ? updated : p)))
          return jsonRes({
            ok: true,
            conflictQueued: true,
            proposal: updated,
            conflict: queued[queued.length - 1],
            memoryProposals: selectActiveMemoryProposals(host.dataDir),
          })
        }
      }
      const applied = applyMemoryBullet(current, target.bullet, canonicalKey, {
        ...(target.replaces !== undefined ? { replaces: target.replaces } : {}),
        untrustedContext: target.untrustedContext,
      })
      if (!applied.ok) return jsonRes({ ok: false, error: applied.error }, 422)
      if (!applied.alreadyPresent) {
        const written = await writeBrainFile(boundary, canonicalKey, applied.nextText)
        if (!written.ok) return jsonRes({ ok: false, error: written.error }, written.status)
        host.recordMemoryChange(`${canonicalKey}: ${applied.normalizedBullet}`, changeScope)
      }
      updated = {
        ...target,
        bullet: applied.normalizedBullet,
        status: 'applied',
        ...(applied.replacedLine !== undefined ? { previousLine: applied.replacedLine } : {}),
      }
    } else if (action === 'revert') {
      if (target.status !== 'applied') {
        return jsonRes({ ok: false, error: `Proposal ${target.id} is not applied (${target.status}).` }, 409)
      }
      const boundary = openBrainBoundary(host, false)
      const read = readBrainFile(boundary, canonicalKey)
      if (read.kind === 'refused') return jsonRes({ ok: false, error: read.error }, read.status)
      const current = read.kind === 'ok' ? read.content : ''
      const reverted = revertMemoryBullet(current, target.bullet, target.previousLine)
      // BUG-167: claiming「已撤回」without touching the file is a lie; if the bullet is no longer on
      // disk, say so instead of marking the proposal reverted.
      if (!reverted.removed) {
        return jsonRes({ ok: false, error: `Proposal ${target.id} is no longer present in ${canonicalKey}; nothing to revert.` }, 409)
      }
      const writeBoundary = boundary ?? openBrainBoundary(host, true)
      const written = await writeBrainFile(writeBoundary, canonicalKey, reverted.nextText)
      if (!written.ok) return jsonRes({ ok: false, error: written.error }, written.status)
      host.recordMemoryChange(`Reverted from ${canonicalKey}: ${target.bullet}`, changeScope)
      updated = { ...target, status: 'reverted' }
    } else {
      // BUG-147: an applied proposal may only be reverted. Dismissing it would drop the 1-click
      // undo (`revert` rejects non-applied records) while leaving the bullet on disk forever.
      if (target.status !== 'pending') {
        return jsonRes({ ok: false, error: `Proposal ${target.id} is not pending (${target.status}).` }, 409)
      }
      updated = { ...target, status: 'dismissed' }
    }

    const nextList = loaded.value.map((p, i) => (i === idx ? updated : p))
    saveMemoryProposals(host.dataDir, nextList)
    return jsonRes({ ok: true, proposal: updated, memoryProposals: selectActiveMemoryProposals(host.dataDir) })
  })
}

async function handleInbox(ctx: Context, host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined || typeof body.id !== 'string' || body.id.trim() === '') {
    return jsonRes({ ok: false, error: 'id and action are required.' }, 400)
  }
  const action = body.action
  if (action !== 'dismiss' && action !== 'dispatch') {
    return jsonRes({ ok: false, error: 'action must be dismiss or dispatch.' }, 400)
  }
  roster.scanInboxNow()
  const arrival = roster.findInboxArrival(body.id.trim())
  if (arrival === undefined) {
    // Reject obvious path traversal attempts with 403
    if (body.id.includes('..') || body.id.startsWith('/')) {
      return jsonRes({ ok: false, error: 'Inbox path outside workspace boundary.' }, 403)
    }
    return jsonRes({ ok: false, error: `Inbox file not found: ${body.id}` }, 404)
  }

  const inboxRoot = resolveCanonicalSync(join(host.deskDir, 'inbox'), host.deskDir)
  const fileCanonical = resolveCanonicalSync(join(host.deskDir, arrival.relativePath), host.deskDir)
  if (!isInsideDir(fileCanonical, inboxRoot)) {
    return jsonRes({ ok: false, error: 'Inbox file escapes <deskDir>/inbox boundary.' }, 403)
  }

  if (action === 'dismiss') {
    roster.dismissInboxArrival(arrival.id)
    return jsonRes({ ok: true, inboxArrivals: roster.getInboxArrivals() })
  }

  const customPrompt = typeof body.prompt === 'string' && body.prompt.trim() !== '' ? body.prompt.trim() : undefined
  const inboxRoutine = roster.findEnabledInboxRoutine()
  if (inboxRoutine !== undefined) {
    const triggerCtx = [
      `收件箱刚刚落入新文件 \`${arrival.relativePath}\`。`,
      ...(customPrompt !== undefined ? [`附带说明：${customPrompt}`] : []),
    ].join('\n')
    try {
      const ran = await roster.runRoutineNow(inboxRoutine.id, triggerCtx, {
        kind: 'desk-inbox',
        files: [arrival.relativePath],
      })
      roster.markInboxArrivalDispatched(arrival.id)
      return jsonRes({
        ok: true,
        sessionId: ran.sessionId,
        seatId: ran.seatId,
        routine: ran.routine,
        relativePath: arrival.relativePath,
        inboxArrivals: roster.getInboxArrivals(),
      })
    } catch (err) {
      return jsonRes({ ok: false, error: errorMessage(err) }, err instanceof CabinetDomainError ? err.status : 500)
    }
  }

  const primary = resolvePrimarySeat(host.getManifest())
  if (primary === undefined) {
    return jsonRes({ ok: false, error: 'No enabled primary seat available to handle inbox arrival.' }, 409)
  }
  const primarySid = await roster.ensureSeatSession(primary.id)
  const sc = ctx.get('sessionController')
  if (sc === undefined) {
    return jsonRes({ ok: false, error: 'sessionController unavailable.' }, 503)
  }
  const resolved = await sc.resolveAgent(SessionId(primarySid))
  if ('error' in resolved) {
    return jsonRes({ ok: false, error: `Could not wake primary session: ${String((resolved.error as { message?: string }).message ?? resolved.error)}` }, 500)
  }

  const promptText = customPrompt
    ?? `收件箱刚刚落入新文件 \`${arrival.relativePath}\`，请立即查看并根据文件内容安排最合适的处理（若涉及财务数据或表格核算，请交断网财务专席离线核验并生成正式交付物）。`

  resolved.agent.followup(createUserMessage({
    content: [{ type: 'text', text: promptText }],
    source: { kind: 'user' },
  }))
  roster.markInboxArrivalDispatched(arrival.id)
  return jsonRes({
    ok: true,
    sessionId: primarySid,
    seatId: primary.id,
    relativePath: arrival.relativePath,
    inboxArrivals: roster.getInboxArrivals(),
  })
}

async function handleSeatDirect(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  const seatId = typeof body?.seatId === 'string' ? body.seatId.trim() : ''
  if (seatId === '') return jsonRes({ ok: false, error: 'seatId is required.' }, 400)
  const seat = host.getSeatById(seatId)
  if (seat === undefined || seat.disabled === true) {
    return jsonRes({ ok: false, error: `Unknown or disabled seat: ${seatId}` }, 404)
  }
  try {
    const sessionId = await roster.ensureSeatSession(seatId)
    return jsonRes({ ok: true, seatId, sessionId, manifest: host.getManifest() })
  } catch (err) {
    return jsonRes({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500)
  }
}

async function handleDispatch(roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  const dispatchId = typeof body?.dispatchId === 'string' ? body.dispatchId.trim() : ''
  if (dispatchId === '' || body?.action !== 'dismiss') {
    return jsonRes({ ok: false, error: 'dispatchId and action="dismiss" are required.' }, 400)
  }
  const dismissed = roster.dismissDispatch(dispatchId)
  if (!dismissed) return jsonRes({ ok: false, error: `Dispatch not found: ${dispatchId}` }, 404)
  return jsonRes({ ok: true, activeDispatches: roster.getActiveDispatches() })
}

/**
 * Mount all `/api/cabinet.*` routes inside Connection's authentication boundary.
 */
async function handleTurnIntent(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
  if (sessionId === '') return jsonRes({ ok: false, error: 'sessionId is required.' }, 400)
  let depthMode: 'quick' | 'deep' | undefined
  if (body?.depthMode !== undefined) {
    if (body.depthMode !== 'quick' && body.depthMode !== 'deep') {
      return jsonRes({ ok: false, error: 'depthMode must be "quick" or "deep".' }, 400)
    }
    depthMode = body.depthMode
  }
  let delegateSeatId: string | null | undefined
  if (body?.delegateSeatId === null || body?.delegateSeatId === '') {
    delegateSeatId = null
  } else if (typeof body?.delegateSeatId === 'string') {
    const target = host.getSeatById(body.delegateSeatId.trim())
    if (target === undefined || target.disabled === true) {
      return jsonRes({ ok: false, error: `Unknown or disabled seat: ${body.delegateSeatId}` }, 404)
    }
    // BUG-353: forbid specialist 1v1 / non-dispatching sessions, self-delegation, and out-of-scope targets.
    const manifest = host.getManifest()
    const sessionSeat = manifest.seats.find(s => s.currentSessionId === sessionId)
    const primary = resolvePrimarySeat(manifest)
    const authoritySeat = sessionSeat ?? primary
    if (sessionSeat !== undefined && !sessionSeat.canDispatch) {
      return jsonRes({ ok: false, error: `当前席位「${sessionSeat.displayName}」无跨席派单权限。` }, 403)
    }
    if (authoritySeat !== undefined) {
      if (!authoritySeat.canDispatch) {
        return jsonRes({ ok: false, error: `当前席位「${authoritySeat.displayName}」无跨席派单权限。` }, 403)
      }
      if (target.id === authoritySeat.id) {
        return jsonRes({ ok: false, error: `不可将「${target.displayName}」指派给自己。` }, 400)
      }
      if (!authoritySeat.canConsult.includes(target.id)) {
        return jsonRes({ ok: false, error: `目标席位「${target.displayName}」不在「${authoritySeat.displayName}」的可咨询名单内。` }, 403)
      }
    }
    delegateSeatId = target.id
  }
  const intent = host.setTurnIntent(sessionId, {
    ...(depthMode !== undefined ? { depthMode } : {}),
    ...(delegateSeatId !== undefined ? { delegateSeatId } : {}),
  })
  return jsonRes({ ok: true, sessionId, intent, turnIntentBySession: host.getAllTurnIntents() })
}

async function readSessionEventsForPin(ctx: Context, sessionId: string): Promise<readonly unknown[]> {
  const live = ctx.get('agents')?.list?.().find(a => String(a.id) === sessionId)
  if (live !== undefined) {
    if (typeof live.session?.snapshotEvents === 'function') return live.session.snapshotEvents()
    if (typeof live.session?.ownEvents === 'function') return live.session.ownEvents()
  }
  const sq = ctx.get('sessionQuery')
  if (sq !== undefined && typeof sq.observeSession === 'function') {
    try {
      const obs = await sq.observeSession(SessionId(sessionId), { projectionMode: 'none' })
      try { return [...obs.events] } finally { obs[Symbol.dispose]() }
    } catch {
      return []
    }
  }
  return []
}

async function handlePinMemory(ctx: Context, host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : ''
  const messageId = typeof body?.messageId === 'string' ? body.messageId.trim() : ''
  const explicitText = typeof body?.text === 'string' ? body.text.trim() : ''
  const targetFile = body?.targetFile === 'shared/MEMORY.md' ? 'shared/MEMORY.md' : 'USER.md'
  if (sessionId === '') return jsonRes({ ok: false, error: 'sessionId is required.' }, 400)

  let rawText = explicitText
  if (rawText === '') {
    const events = await readSessionEventsForPin(ctx, sessionId)
    const assistantTexts: Array<{ readonly id: string; readonly text: string }> = []
    for (const ev of events) {
      const rec = ev as { readonly type?: string; readonly id?: unknown; readonly seq?: unknown; readonly data?: { readonly id?: unknown; readonly messageId?: unknown; readonly message?: { readonly id?: unknown; readonly content?: readonly { readonly type?: string; readonly text?: string }[] } } }
      if (rec.type !== 'assistant/message') continue
      const content = rec.data?.message?.content ?? []
      const text = content.map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(' ').trim()
      if (text === '') continue
      const candidateIds = [rec.id, rec.data?.id, rec.data?.messageId, rec.data?.message?.id, rec.seq].filter(v => v !== undefined).map(String)
      assistantTexts.push({ id: candidateIds.join('|'), text })
    }
    if (messageId !== '') {
      const matched = assistantTexts.find(item => item.id.split('|').includes(messageId))
      if (matched === undefined) {
        return jsonRes({ ok: false, errorCode: 'message_not_found', error: `Assistant message not found: ${messageId}` }, 404)
      }
      rawText = matched.text
    } else {
      rawText = assistantTexts.at(-1)?.text ?? ''
    }
  }

  const untrustedContext = host.taint.effective(sessionId, host.parentChainOf(sessionId)).untrustedInput
  // BUG-422: preserve `[label](url)` link text as `label` and strip untrusted bare URLs before normalization.
  const withoutLinks = rawText
    .replace(/```[\s\S]*?```/gu, ' ')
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
      ? jsonRes({ ok: false, errorCode: 'empty_extract', error: 'Reply contained only code blocks or restricted URLs.' }, 422)
      : jsonRes({ ok: false, error: 'No assistant reply text found to pin.' }, 404)
  }

  const truncated = Array.from(cleaned).length > 180 ? `${Array.from(cleaned).slice(0, 179).join('')}…` : cleaned
  const norm = normalizeMemoryBullet(truncated, { untrustedContext })
  if (!norm.ok) return jsonRes({ ok: false, errorCode: 'rejected_content', error: norm.error }, 422)

  return host.withBrainWriteLock('brain:all', async () => {
    const loaded = loadMemoryProposals(host.dataDir)
    const existing = loaded.kind === 'ok' ? loaded.value : []
    const proposal: MemoryProposalRecord = {
      id: `pin-${randomUUID().slice(0, 8)}`,
      targetFile,
      bullet: norm.bullet,
      origin: explicitText !== '' ? 'user-explicit' : 'model-synthesis',
      untrustedContext,
      status: 'pending',
      createdAt: new Date().toISOString(),
      sessionId,
    }
    saveMemoryProposals(host.dataDir, [...existing, proposal])
    return jsonRes({ ok: true, proposal, memoryProposals: selectActiveMemoryProposals(host.dataDir) })
  })
}

async function handleRoutine(roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  const action = body?.action
  if (id === '' || (action !== 'toggle' && action !== 'run')) {
    return jsonRes({ ok: false, error: 'id and action ("toggle" | "run") are required.' }, 400)
  }
  if (action === 'toggle') {
    if (typeof body?.enabled !== 'boolean') {
      return jsonRes({ ok: false, error: 'enabled (boolean) is required for toggle.' }, 400)
    }
    try {
      const updated = await roster.toggleRoutine(id, body.enabled)
      if (updated === undefined) return jsonRes({ ok: false, error: `Routine not found: ${id}` }, 404)
      return jsonRes({ ok: true, routine: updated, routines: roster.getRoutines() })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return jsonRes({ ok: false, error: msg, routines: roster.getRoutines() }, err instanceof CabinetDomainError ? err.status : 500)
    }
  }
  try {
    // BUG-114: an inbox routine with nothing to chew on answers with a reason instead of a fanfare.
    const res = await roster.runRoutineNow(id)
    return jsonRes({
      ok: true,
      routine: res.routine,
      ...(res.sessionId !== undefined ? { sessionId: res.sessionId } : {}),
      seatId: res.seatId,
      ...(res.skipped === true ? { skipped: true } : {}),
      ...(res.notice !== undefined ? { notice: res.notice } : {}),
      routines: roster.getRoutines(),
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return jsonRes({ ok: false, error: msg }, err instanceof CabinetDomainError ? err.status : 500)
  }
}

/**
 * BUG-114: due-review loop for the commitments ledger — postpone, cancel (soft delete), or restate.
 * Overdue promises never vanish silently; the principal always picks one of the three.
 */
async function handleCommitments(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, error: 'Invalid JSON body.' }, 400)
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  const action = body.action
  if (id === '' || (action !== 'postpone' && action !== 'cancel' && action !== 'edit')) {
    return jsonRes({ ok: false, error: 'id and one of postpone/cancel/edit are required.' }, 400)
  }
  let postponeDays = 1
  if (action === 'postpone' && body.days !== undefined) {
    if (typeof body.days !== 'number' || !Number.isSafeInteger(body.days) || body.days < 1 || body.days > 365) {
      return jsonRes({ ok: false, error: 'days must be an integer between 1 and 365.' }, 400)
    }
    postponeDays = body.days
  }
  const cleanEditText = action === 'edit' && typeof body.text === 'string'
    ? sanitizeCommitmentText(body.text, 200)
    : ''
  if (action === 'edit' && cleanEditText === '') {
    return jsonRes({ ok: false, error: 'Commitment text cannot be empty.' }, 400)
  }
  return host.withBrainWriteLock('brain:all', async () => {
    const boundary = openBrainBoundary(host, false)
    const read = readBrainFile(boundary, 'shared/commitments.md')
    if (read.kind === 'refused') return jsonRes({ ok: false, error: read.error }, read.status)
    const current = read.kind === 'ok' ? read.content : ''
    const entries = parseCommitmentsMarkdown(current)
    const target = entries.find(entry => entry.id === id)
    if (target === undefined) return jsonRes({ ok: false, error: `Commitment not found: ${id}` }, 404)
    const now = new Date()
    const nowIso = now.toISOString()
    const next = entries.map(entry => {
      if (entry.id !== id) return entry
      if (action === 'cancel') return { ...entry, status: 'cancelled' as const, updatedAt: nowIso }
      if (action === 'postpone') {
        const base = entry.dueAt !== undefined && Number.isFinite(Date.parse(entry.dueAt)) ? Date.parse(entry.dueAt) : now.getTime()
        const nextDue = new Date(Math.max(base, now.getTime()) + postponeDays * 86_400_000).toISOString()
        return { ...entry, dueAt: nextDue, updatedAt: nowIso }
      }
      return { ...entry, text: cleanEditText, updatedAt: nowIso }
    })
    const writeBoundary = boundary ?? openBrainBoundary(host, true)
    const written = await writeBrainFile(writeBoundary, 'shared/commitments.md', updateCommitmentsMarkdown(current, next))
    if (!written.ok) return jsonRes({ ok: false, error: written.error }, written.status)
    host.recordMemoryChange(`commitments.md: ${action} ${id}`)
    return jsonRes({ ok: true, commitments: next })
  })
}

async function handleMatter(host: CabinetHostService, roster: CabinetRosterService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined) return jsonRes({ ok: false, error: 'Invalid JSON body.' }, 400)
  const action = body.action
  try {
    if (action === 'create') {
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      const brief = typeof body.brief === 'string' ? body.brief.trim() : ''
      const originSessionId = typeof body.originSessionId === 'string' && body.originSessionId.trim() !== ''
        ? body.originSessionId.trim()
        : (resolvePrimarySeat(host.getManifest())?.currentSessionId ?? 'lobby')
      const initialSeat = typeof body.initialSeat === 'string' && body.initialSeat.trim() !== '' ? body.initialSeat.trim() : undefined
      const initialTaskTitle = typeof body.initialTaskTitle === 'string' && body.initialTaskTitle.trim() !== '' ? body.initialTaskTitle.trim() : undefined
      if (title === '' || brief === '') return jsonRes({ ok: false, error: 'title and brief are required.' }, 400)
      const { matter } = await roster.openMatter({
        title,
        brief,
        originSessionId,
        ...(initialSeat !== undefined ? { initialSeat } : {}),
        ...(initialTaskTitle !== undefined ? { initialTaskTitle } : {}),
      })
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'close-and-archive') {
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, error: 'matterId is required.' }, 400)
      const matter = await roster.closeAndArchiveMatter(matterId)
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'reopen') {
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, error: 'matterId is required.' }, 400)
      const matter = await roster.reopenMatter(matterId)
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'seen') {
      // BUG-097: viewing a matter thread clears its unread badge (`lastSeenAt`).
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, error: 'matterId is required.' }, 400)
      const current = host.getMatterById(matterId)
      if (current === undefined) return jsonRes({ ok: false, error: `Matter not found: ${matterId}` }, 404)
      const now = new Date().toISOString()
      // BUG-185: viewing a matter thread only advances `lastSeenAt` — never overwrite `updatedAt`,
      // which would masquerade as an answer timestamp in `reconcileActiveMatters`.
      const matter = host.commitMatter({ ...current, lastSeenAt: now })
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    if (action === 'answer-pending') {
      // BUG-110: resolve one pending decision (or acknowledge the whole list on recommended defaults)
      // straight from the Lobby; the answer is delivered as a real user turn in the matter thread.
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, error: 'matterId is required.' }, 400)
      const itemId = typeof body.itemId === 'string' && body.itemId.trim() !== '' ? body.itemId.trim() : undefined
      const answer = typeof body.answer === 'string' && body.answer.trim() !== '' ? body.answer.trim() : undefined
      const matter = await roster.answerMatterPendingItems({
        matterId,
        ...(itemId !== undefined ? { itemId } : {}),
        ...(answer !== undefined ? { answer } : {}),
      })
      return jsonRes({ ok: true, matter, matters: host.getMatters() })
    }
    return jsonRes({ ok: false, error: `Unsupported matter action: ${String(action)}` }, 400)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return jsonRes({ ok: false, error: msg }, err instanceof CabinetDomainError ? err.status : 500)
  }
}

export function registerCabinetRoutes(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
): void {
  const fetchReg = ctx.connection.fetch
  const routes = [
    { path: '/api/cabinet.state', methods: ['GET'] as const, handler: () => handleGetState(ctx, host, roster) },
    { path: '/api/cabinet.seat', methods: ['POST'] as const, handler: (req: Request) => handlePostSeat(ctx, host, roster, req) },
    { path: '/api/cabinet.seat-direct', methods: ['POST'] as const, handler: (req: Request) => handleSeatDirect(host, roster, req) },
    { path: '/api/cabinet.desk', methods: ['POST'] as const, handler: (req: Request) => handlePostDesk(host, roster, req) },
    { path: '/api/cabinet.file', methods: ['GET', 'POST'] as const, handler: (req: Request) => handleFile(host, req) },
    { path: '/api/cabinet.conflict', methods: ['POST'] as const, handler: (req: Request) => handleConflict(host, req) },
    { path: '/api/cabinet.memory-proposal', methods: ['POST'] as const, handler: (req: Request) => handleMemoryProposal(host, req) },
    { path: '/api/cabinet.inbox', methods: ['POST'] as const, handler: (req: Request) => handleInbox(ctx, host, roster, req) },
    { path: '/api/cabinet.dispatch', methods: ['POST'] as const, handler: (req: Request) => handleDispatch(roster, req) },
    { path: '/api/cabinet.turn-intent', methods: ['POST'] as const, handler: (req: Request) => handleTurnIntent(host, req) },
    { path: '/api/cabinet.pin-memory', methods: ['POST'] as const, handler: (req: Request) => handlePinMemory(ctx, host, req) },
    { path: '/api/cabinet.routine', methods: ['POST'] as const, handler: (req: Request) => handleRoutine(roster, req) },
    { path: '/api/cabinet.matter', methods: ['POST'] as const, handler: (req: Request) => handleMatter(host, roster, req) },
    { path: '/api/cabinet.commitments', methods: ['POST'] as const, handler: (req: Request) => handleCommitments(host, req) },
    { path: '/api/cabinet.deliverable', methods: ['GET'] as const, handler: (req: Request) => Promise.resolve(handleDeliverable(host, req)) },
    { path: '/api/cabinet.source', methods: ['GET'] as const, handler: (req: Request) => Promise.resolve(handleSource(host, req)) },
  ]
  ctx.effect(() => {
    const disposers = routes.map(route => fetchReg.register({
      path: route.path,
      methods: [...route.methods],
      requestBody: 'buffered',
      fetch: route.handler,
    }))
    return () => {
      for (const dispose of disposers) void dispose()
    }
  }, 'cabinet-roster.httpRoutes')
}
