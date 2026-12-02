/**
 * Authenticated Host HTTP routes (`/api/cabinet.*`) inside DSH Connection's auth fence.
 *
 * Mounted exclusively from Web-only `cabinet-roster` (when `ctx.connection` is active), so
 * Headless (`dev-task`) stays unaffected and every browser request rides DSH's own cookie/origin
 * trust boundary. Zero hardcoded showcase seat IDs; strict allowlists on file edits and readers.
 *
 * @module dsh-smart-assistant/host/cabinet-routes
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-schedule'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  DELIVERABLES_ROOT,
  SEAT_ID_RE,
  applyMemoryBullet,
  assessSeatVerification,
  atomicWriteFileSync,
  checkArithmetic,
  checkMemoryCap,
  cloneSeatSafe,
  expandHomePrefix,
  isInsideDir,
  loadConflicts,
  loadMemoryProposals,
  parseCommitmentsMarkdown,
  renderCommitmentsMarkdown,
  readCitedSource,
  readDeliverableBundle,
  readDeliverableFile,
  readIfcAuditEntries,
  resolveCanonicalSync,
  resolveConflict,
  resolvePrimarySeat,
  revertMemoryBullet,
  saveConflicts,
  saveMemoryProposals,
  validateDeskDir,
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

function parseAuthorizedDirs(raw: unknown, userHome: string): readonly AuthorizedDir[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: AuthorizedDir[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
    const rec = item as Record<string, unknown>
    if (typeof rec.path !== 'string' || rec.path.trim() === '') return undefined
    if (rec.mode !== 'read' && rec.mode !== 'read-write') return undefined
    out.push({ path: resolve(expandHomePrefix(rec.path, userHome)), mode: rec.mode })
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
      const verify = parseDeliverableVerification(deskDir, dirRel, bundle.files, bundle.primaryContent || bundle.readmeContent || '')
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

function resolveEditableBrainPath(host: CabinetHostService, key: string): string | undefined {
  const trimmed = key.trim()
  if (trimmed === 'USER.md' || trimmed === 'shared/MEMORY.md' || trimmed === 'shared/commitments.md') {
    return join(host.dataDir, trimmed)
  }
  const match = /^advisors\/([^/]+)\/(SOUL|MEMORY)\.md$/u.exec(trimmed)
  if (match === null) return undefined
  const seatId = match[1]!
  if (!SEAT_ID_RE.test(seatId) || host.getSeatById(seatId) === undefined) return undefined
  return join(host.dataDir, 'advisors', seatId, `${match[2]!}.md`)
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
  const deliverables = listDeliverableBundles(host.deskDir, manifest.seats, ctx)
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
  const sc = ctx.get('sessionController')
  if (sc !== undefined && typeof sc.list === 'function') {
    try {
      const res = await sc.list({}, new AbortController().signal)
      const items = Array.isArray(res) ? res : (Array.isArray(res?.items) ? res.items : [])
      const blankBySid = new Map<string, boolean>(items.map(s => [String(s.sessionId), s.blank === true]))
      for (const item of items) {
        const sid = String(item.sessionId)
        if (boundSessionIds.has(sid) || matterSessionIds.has(sid)) continue
        const rec = item as { readonly cwd?: unknown; readonly agentPreset?: unknown; readonly origin?: unknown }
        if (rec.origin === 'subagent') continue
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
      if (host.classifySessionRole(agent) === 'primary-topic') primaryTopicSessionIds.push(sid)
    }
  }

  const reconcileError = roster.getReconcileError()
  return jsonRes({
    ok: true,
    dataDir: host.dataDir,
    deskDir: host.deskDir,
    ...(primarySeatId !== undefined ? { primarySeatId } : {}),
    manifest,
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
        ...(typeof body.badge === 'string' && body.badge.trim() !== '' ? { badge: body.badge.trim().slice(0, 4) } : {}),
        ...(typeof body.color === 'string' && body.color.trim() !== '' ? { color: body.color.trim() } : {}),
      })
      const advisorDir = join(host.dataDir, 'advisors', cloned.id)
      mkdirSync(advisorDir, { recursive: true })
      const srcSoul = join(host.dataDir, 'advisors', source.id, 'SOUL.md')
      if (existsSync(srcSoul) && !existsSync(join(advisorDir, 'SOUL.md'))) {
        atomicWriteFileSync(join(advisorDir, 'SOUL.md'), readFileSync(srcSoul, 'utf8'))
      }
      if (!existsSync(join(advisorDir, 'MEMORY.md'))) {
        atomicWriteFileSync(join(advisorDir, 'MEMORY.md'), `# ${cloned.displayName} — Memory\n`)
      }
      host.commitManifest({ ...manifest, seats: [...manifest.seats, cloned] }, manifest.revision)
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
      const authorizedDirs = body.authorizedDirs === undefined ? [] : parseAuthorizedDirs(body.authorizedDirs, host.userHome)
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
        badge: typeof body.badge === 'string' && body.badge.trim() !== '' ? body.badge.trim().slice(0, 4) : displayName.slice(0, 1),
        color: typeof body.color === 'string' && body.color.trim() !== '' ? body.color.trim() : '#0f766e',
      }
      const advisorDir = join(host.dataDir, 'advisors', id)
      mkdirSync(advisorDir, { recursive: true })
      atomicWriteFileSync(join(advisorDir, 'SOUL.md'), `# ${displayName}\n\n${nextSeat.roleSummary}\n`)
      atomicWriteFileSync(join(advisorDir, 'MEMORY.md'), `# ${displayName} — Memory\n`)
      host.commitManifest({ ...manifest, seats: [...manifest.seats, nextSeat] }, manifest.revision)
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
        updated = { ...existing, disabled: existing.disabled !== true }
      } else {
        const nextPreset = body.preset === undefined ? existing.preset : (body.preset as CabinetPresetId)
        const nextClearance = body.clearance === undefined ? existing.clearance : (body.clearance as ClearanceLevel)
        if (!PRESETS.has(nextPreset) || !CLEARANCES.has(nextClearance)) {
          return jsonRes({ ok: false, error: 'Invalid preset or clearance.' }, 400)
        }
        const nextDirs = body.authorizedDirs === undefined ? existing.authorizedDirs : parseAuthorizedDirs(body.authorizedDirs, host.userHome)
        if (nextDirs === undefined) return jsonRes({ ok: false, error: 'Invalid authorizedDirs.' }, 400)
        const { primary: existingPrimary, ...existingWithoutPrimary } = existing
        updated = {
          ...existingWithoutPrimary,
          ...(nextPreset === 'cabinet-general' && existingPrimary === true ? { primary: true } : {}),
          displayName: typeof body.displayName === 'string' && body.displayName.trim() !== '' ? body.displayName.trim() : existing.displayName,
          roleSummary: typeof body.roleSummary === 'string' ? body.roleSummary.trim() : existing.roleSummary,
          preset: nextPreset,
          clearance: nextClearance,
          canDispatch: typeof body.canDispatch === 'boolean' ? body.canDispatch : existing.canDispatch,
          canConsult: Array.isArray(body.canConsult) ? body.canConsult.filter((v): v is string => typeof v === 'string') : existing.canConsult,
          authorizedDirs: nextDirs,
          badge: typeof body.badge === 'string' && body.badge.trim() !== '' ? body.badge.trim().slice(0, 4) : existing.badge,
          color: typeof body.color === 'string' && body.color.trim() !== '' ? body.color.trim() : existing.color,
        }
      }
      const presetChanged = updated.preset !== existing.preset
      if (presetChanged && updated.disabled !== true && existing.currentSessionId !== undefined) {
        const busy = roster.isSeatBusy(seatId)
        if (busy.busy) {
          return jsonRes({ ok: false, error: `席位「${existing.displayName}」正在执行任务或等待审批，请完成后再切换能力档位。` }, 409)
        }
      }
      if (presetChanged && updated.disabled === true && updated.currentSessionId !== undefined) {
        const { currentSessionId: _dropped, ...withoutSid } = updated
        updated = withoutSid
      }
      const nextSeats = manifest.seats.map(s => (s.id === seatId ? updated : s))
      host.commitManifest({ ...manifest, seats: nextSeats }, manifest.revision)
      let presetSync: { readonly rotated: boolean; readonly outcome?: unknown } | undefined
      if (presetChanged && updated.disabled !== true && updated.currentSessionId !== undefined) {
        try {
          presetSync = await roster.syncSeatPresetOrRotate(seatId)
        } catch (err) {
          // Roll back preset so manifest never advertises a tier that diverges from the bound session
          const cur = host.getManifest()
          const rolledBack = cur.seats.map(s => (s.id === seatId ? { ...s, preset: existing.preset } : s))
          try {
            host.commitManifest({ ...cur, seats: rolledBack }, cur.revision)
          } catch (rollbackErr) {
            cabinetLogger(ctx, 'routes').error(
              `preset rollback failed for seat=${seatId} rev=${cur.revision}: ${rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)}`,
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
    return jsonRes({ ok: false, error: error instanceof Error ? error.message : String(error) }, 409)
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
  })
  if (body.action === 'validate') {
    return jsonRes(validation)
  }
  if (body.action === 'relocate') {
    if (!validation.ok) return jsonRes({ ok: false, error: validation.error ?? 'Invalid desk directory.', errorCode: validation.errorCode, warnings: validation.warnings }, 422)
    try {
      const outcomes = await roster.relocateDeskDir(validation.canonicalPath ?? target)
      return jsonRes({ ok: true, deskDir: host.deskDir, warnings: validation.warnings, warningCodes: validation.warningCodes, outcomes, manifest: host.getManifest() })
    } catch (error) {
      return jsonRes({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
    }
  }
  return jsonRes({ ok: false, error: `Unsupported desk action: ${String(body.action)}` }, 400)
}

async function handleFile(host: CabinetHostService, request: Request): Promise<Response> {
  if (request.method === 'GET') {
    const key = new URL(request.url).searchParams.get('key') ?? ''
    const resolvedPath = resolveEditableBrainPath(host, key)
    if (resolvedPath === undefined) return jsonRes({ ok: false, error: `File key not allowed: ${key}` }, 403)
    const content = existsSync(resolvedPath) ? readFileSync(resolvedPath, 'utf8') : ''
    return jsonRes({ ok: true, key, content })
  }
  const body = await readJsonBody(request)
  if (body === undefined || typeof body.key !== 'string' || typeof body.content !== 'string') {
    return jsonRes({ ok: false, error: 'key and content strings are required.' }, 400)
  }
  const resolvedPath = resolveEditableBrainPath(host, body.key)
  if (resolvedPath === undefined) return jsonRes({ ok: false, error: `File key not allowed: ${body.key}` }, 403)
  if (body.key.endsWith('MEMORY.md')) {
    const current = existsSync(resolvedPath) ? readFileSync(resolvedPath, 'utf8') : ''
    const denied = checkMemoryCap(current, body.content, body.key)
    if (denied !== undefined) return jsonRes({ ok: false, error: denied }, 422)
  }
  mkdirSync(dirname(resolvedPath), { recursive: true })
  atomicWriteFileSync(resolvedPath, body.content)
  if (body.key === 'USER.md' || body.key.endsWith('MEMORY.md')) {
    host.recordMemoryChange(`Updated ${body.key}`)
  }
  return jsonRes({ ok: true, key: body.key })
}

async function handleConflict(host: CabinetHostService, request: Request): Promise<Response> {
  const body = await readJsonBody(request)
  if (body === undefined || typeof body.id !== 'string') {
    return jsonRes({ ok: false, error: 'id and resolution are required.' }, 400)
  }
  const resolution = body.resolution
  if (resolution !== 'keep_existing' && resolution !== 'accept_proposed') {
    return jsonRes({ ok: false, error: 'resolution must be keep_existing or accept_proposed.' }, 400)
  }
  const loaded = loadConflicts(host.dataDir)
  if (loaded.kind !== 'ok') return jsonRes({ ok: false, error: 'conflicts.json unreadable.' }, 500)
  const target = loaded.value.find(c => c.id === body.id)
  if (target === undefined) return jsonRes({ ok: false, error: `Conflict not found: ${body.id}` }, 404)
  let writtenFileKey: string | undefined
  if (resolution === 'accept_proposed') {
    const resolvedPath = resolveEditableBrainPath(host, target.targetFile)
    writtenFileKey = resolvedPath !== undefined ? target.targetFile.trim() : 'shared/MEMORY.md'
    const targetPath = resolvedPath ?? join(host.dataDir, 'shared', 'MEMORY.md')
    const current = existsSync(targetPath) ? readFileSync(targetPath, 'utf8') : ''
    const next = `${current.trimEnd()}\n- ${target.proposedClaim}\n`
    if (checkMemoryCap(current, next, target.targetFile) === undefined) {
      mkdirSync(dirname(targetPath), { recursive: true })
      atomicWriteFileSync(targetPath, next)
      host.recordMemoryChange(`${writtenFileKey}: ${target.proposedClaim}`)
    }
  }
  const updated = resolveConflict(loaded.value, body.id, resolution)
  saveConflicts(host.dataDir, updated)
  return jsonRes({ ok: true, conflicts: updated, ...(writtenFileKey !== undefined ? { writtenFileKey } : {}) })
}

interface DeliverableVerifyRow {
  readonly label: string
  readonly value: string
  readonly ok?: boolean
}

function parseDeliverableVerification(
  deskDir: string,
  dir: string,
  files: readonly string[],
  documentText: string,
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
  if (verifyFile === undefined) return undefined
  const raw = readDeliverableFile(deskDir, dir, verifyFile)
  if (!raw.ok) return undefined
  let parsed: unknown
  try { parsed = JSON.parse(raw.content) } catch { return undefined }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const rec = parsed as Record<string, unknown>
  const header = typeof rec.summary === 'string' && rec.summary.trim() !== '' ? rec.summary.trim() : undefined
  const authorSeatId = typeof rec.authorSeatId === 'string' && rec.authorSeatId.trim() !== ''
    ? rec.authorSeatId.trim()
    : (typeof rec.seatId === 'string' && rec.seatId.trim() !== '' ? rec.seatId.trim() : undefined)
  const authorLabel = typeof rec.authorLabel === 'string' && rec.authorLabel.trim() !== ''
    ? rec.authorLabel.trim()
    : (typeof rec.author === 'string' && rec.author.trim() !== '' ? rec.author.trim() : undefined)
  const rows: DeliverableVerifyRow[] = []
  let passCount = 0
  if (Array.isArray(rec.checks)) {
    for (const item of rec.checks) {
      if (item === null || typeof item !== 'object') continue
      const c = item as Record<string, unknown>
      const lbl = typeof c.label === 'string' ? c.label : (typeof c.claim === 'string' ? c.claim : (typeof c.id === 'string' ? c.id : undefined))
      const rawVal = c.value ?? c.result
      const valStr = typeof rawVal === 'string' || typeof rawVal === 'number' || typeof rawVal === 'boolean'
        ? String(rawVal)
        : (Array.isArray(rawVal) ? rawVal.join(', ') : undefined)
      const okFlag = typeof c.ok === 'boolean' ? c.ok : (typeof c.pass === 'boolean' ? c.pass : undefined)
      if (lbl !== undefined && valStr !== undefined) {
        if (okFlag === true) passCount += 1
        rows.push({ label: lbl, value: valStr, ...(okFlag !== undefined ? { ok: okFlag } : {}) })
      }
    }
  }
  const derivedHeader = header ?? (rows.length > 0 && passCount > 0 ? `${String(passCount)}/${String(rows.length)} 机械核验通过` : undefined)
  const arith = (rec.arithmetic !== null && typeof rec.arithmetic === 'object' ? rec.arithmetic : rec) as Record<string, unknown>
  const figures: Figure[] = []
  const totals: FigureTotal[] = []
  if (Array.isArray(arith.totals)) {
    for (const t of arith.totals) {
      if (t === null || typeof t !== 'object') continue
      const label = (t as { label?: unknown }).label, value = (t as { value?: unknown }).value
      if (typeof label !== 'string' || typeof value !== 'number') continue
      const over = Array.isArray((t as { over?: unknown }).over) ? ((t as { over: unknown[] }).over).filter((x): x is string => typeof x === 'string') : []
      const script = typeof (t as { script?: unknown }).script === 'string' ? (t as { script: string }).script : ''
      totals.push({ label, value, over, script })
    }
  }
  if (Array.isArray(arith.figures)) {
    for (const f of arith.figures.slice(0, 6)) {
      if (f === null || typeof f !== 'object') continue
      const label = (f as { label?: unknown }).label, value = (f as { value?: unknown }).value
      if (typeof label !== 'string' || typeof value !== 'number') continue
      const script = typeof (f as { script?: unknown }).script === 'string' ? (f as { script: string }).script : ''
      figures.push({ label, value, script })
    }
  }
  // BUG-135: a `verification.json` is a CLAIM. Recompute its arithmetic here, inside the bundle
  // directory, instead of trusting the seat's self-reported ticks.
  const bundleDir = resolve(deskDir, dir)
  const arithmetic = figures.length > 0
    ? checkArithmetic(figures, totals, {
        scriptExists: (scriptPath) => {
          if (typeof scriptPath !== 'string' || isAbsolute(scriptPath)) return false
          const resolved = resolve(bundleDir, scriptPath)
          if (!isInsideDir(resolved, bundleDir)) return false
          try { return statSync(resolved).isFile() } catch { return false }
        },
      })
    : undefined
  const arithmeticProblems = arithmetic === undefined
    ? []
    : arithmetic.kind === 'ok'
      ? arithmetic.value.problems.map(problem => `算术复核未通过「${problem.label}」（${problem.reason}）：${problem.detail}`)
      : [arithmetic.kind === 'corrupt' ? `算术复核无法执行：${arithmetic.reason}` : `算术复核结论：${arithmetic.kind}`]
  const badLabels = new Set(arithmetic?.kind === 'ok' ? arithmetic.value.problems.map(problem => problem.label) : figures.concat(totals).map(entry => entry.label))
  for (const entry of totals) rows.push({ label: entry.label, value: entry.value.toLocaleString('en-US'), ...(badLabels.has(entry.label) ? {} : { ok: true }) })
  for (const entry of figures) rows.push({ label: entry.label, value: entry.value.toLocaleString('en-US') })
  if (rows.length === 0) return undefined
  // BUG-116/135: the host re-derives what it can; anything it cannot tie back to the text (or
  // recompute) downgrades the whole record to「席位自报」and drops every tick the seat wrote for itself.
  const declared: DeclaredNumber[] = [
    ...figures.map(entry => ({ label: entry.label, value: entry.value, kind: 'figure' as const })),
    ...totals.map(entry => ({ label: entry.label, value: entry.value, kind: 'total' as const })),
  ]
  const assessment = assessSeatVerification({ documentText, declared, declaredTotalProblems: arithmeticProblems })
  const verifiedLabels = new Set(assessment.verified)
  const honouredRows = assessment.trust === 'host-recomputed'
    ? rows.map(row => (verifiedLabels.has(row.label) ? { ...row, ok: true } : { label: row.label, value: row.value }))
    : rows.map(row => ({ label: row.label, value: row.value }))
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
  const dir = new URL(request.url).searchParams.get('dir') ?? ''
  const bundle = readDeliverableBundle(host.deskDir, dir)
  if (!bundle.ok) return jsonRes(bundle, 404)
  const scriptFile = bundle.files.find(f => /\.(?:mjs|js|ts|py|sh)$/iu.test(f))
  const scriptView = scriptFile === undefined ? undefined : readDeliverableFile(host.deskDir, dir, scriptFile)
  const verification = parseDeliverableVerification(host.deskDir, dir, bundle.files, bundle.primaryContent || bundle.readmeContent || '')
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
    // Preserve `:L<start>-L<end>` highlight range for bundle-local citations (e.g. `q4-revenue.csv:L2-L4`)
    const scopedTarget = `${dir.replace(/\/+$/u, '')}/${target.replace(/^\/+/u, '')}`
    const scopedCited = readCitedSource(host.deskDir, scopedTarget)
    if (scopedCited.ok) return jsonRes(scopedCited)
    const bare = target.replace(/:L\d+(?:-L?\d+)?$/u, '')
    const fallback = readDeliverableFile(host.deskDir, dir, bare)
    if (fallback.ok) return jsonRes(fallback)
  }
  return jsonRes(cited, 404)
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
  const loaded = loadMemoryProposals(host.dataDir)
  if (loaded.kind !== 'ok') return jsonRes({ ok: false, error: 'memory-proposals.json unreadable.' }, 500)
  const idx = loaded.value.findIndex(p => p.id === body.id)
  if (idx === -1) return jsonRes({ ok: false, error: `Memory proposal not found: ${body.id}` }, 404)

  const target = loaded.value[idx]!
  const targetPath = join(host.dataDir, target.targetFile)
  let updated: MemoryProposalRecord = target

  if (action === 'confirm') {
    if (target.status !== 'pending') {
      return jsonRes({ ok: false, error: `Proposal ${target.id} is not pending (${target.status}).` }, 409)
    }
    const current = existsSync(targetPath) ? readFileSync(targetPath, 'utf8') : ''
    const applied = applyMemoryBullet(current, target.bullet, target.targetFile, {
      ...(target.replaces !== undefined ? { replaces: target.replaces } : {}),
    })
    if (!applied.ok) return jsonRes({ ok: false, error: applied.error }, 422)
    if (!applied.alreadyPresent) {
      mkdirSync(dirname(targetPath), { recursive: true })
      atomicWriteFileSync(targetPath, applied.nextText)
      host.recordMemoryChange(`${target.targetFile}: ${applied.normalizedBullet}`)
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
    const current = existsSync(targetPath) ? readFileSync(targetPath, 'utf8') : ''
    const reverted = revertMemoryBullet(current, target.bullet, target.previousLine)
    if (reverted.removed) {
      atomicWriteFileSync(targetPath, reverted.nextText)
      host.recordMemoryChange(`Reverted from ${target.targetFile}: ${target.bullet}`)
    }
    updated = { ...target, status: 'reverted' }
  } else {
    updated = { ...target, status: 'dismissed' }
  }

  const nextList = loaded.value.map((p, i) => (i === idx ? updated : p))
  saveMemoryProposals(host.dataDir, nextList)
  return jsonRes({ ok: true, proposal: updated, memoryProposals: selectActiveMemoryProposals(host.dataDir) })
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

  const inboxRoutine = roster.findEnabledInboxRoutine()
  const customPrompt = typeof body.prompt === 'string' && body.prompt.trim() !== ''
    ? body.prompt.trim()
    : inboxRoutine !== undefined
      ? `[Routine: ${inboxRoutine.title}] 收件箱刚刚落入新文件 \`${arrival.relativePath}\`。${inboxRoutine.prompt}`
      : `收件箱刚刚落入新文件 \`${arrival.relativePath}\`，请立即查看并根据文件内容安排最合适的处理（若涉及财务数据或表格核算，请交断网财务专席离线核验并生成正式交付物）。`

  resolved.agent.followup(createUserMessage({
    content: [{ type: 'text', text: customPrompt }],
    source: { kind: 'user' },
  }))
  roster.markInboxArrivalDispatched(arrival.id)
  return jsonRes({
    ok: true,
    sessionId: primarySid,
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
    delegateSeatId = target.id
  }
  const intent = host.setTurnIntent(sessionId, {
    ...(depthMode !== undefined ? { depthMode } : {}),
    ...(delegateSeatId !== undefined ? { delegateSeatId } : {}),
  })
  return jsonRes({ ok: true, sessionId, intent, turnIntentBySession: host.getAllTurnIntents() })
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
    const agent = ctx.get('agents')?.list?.().find(a => String(a.id) === sessionId)
    const own = typeof agent?.session?.ownEvents === 'function' ? agent.session.ownEvents() : []
    const assistantTexts: Array<{ readonly id: string; readonly text: string }> = []
    for (const ev of own) {
      const rec = ev as { readonly type?: string; readonly id?: unknown; readonly seq?: unknown; readonly data?: { readonly id?: unknown; readonly messageId?: unknown; readonly message?: { readonly id?: unknown; readonly content?: readonly { readonly type?: string; readonly text?: string }[] } } }
      if (rec.type !== 'assistant/message') continue
      const content = rec.data?.message?.content ?? []
      const text = content.map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(' ').trim()
      if (text === '') continue
      const candidateIds = [rec.id, rec.data?.id, rec.data?.messageId, rec.data?.message?.id, rec.seq].filter(v => v !== undefined).map(String)
      assistantTexts.push({ id: candidateIds.join('|'), text })
    }
    const matched = messageId !== '' ? assistantTexts.find(item => item.id.split('|').includes(messageId)) : undefined
    rawText = (matched ?? assistantTexts.at(-1))?.text ?? ''
  }

  const cleaned = rawText
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/[#>*`_]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  if (cleaned === '') return jsonRes({ ok: false, error: 'No assistant reply text found to pin.' }, 404)

  const bullet = cleaned.length > 180 ? `${Array.from(cleaned).slice(0, 179).join('')}…` : cleaned
  const loaded = loadMemoryProposals(host.dataDir)
  const existing = loaded.kind === 'ok' ? loaded.value : []
  const proposal: MemoryProposalRecord = {
    id: `pin-${randomUUID().slice(0, 8)}`,
    targetFile,
    bullet,
    origin: 'user-explicit',
    untrustedContext: host.taint.effective(sessionId).untrustedInput,
    status: 'pending',
    createdAt: new Date().toISOString(),
    sessionId,
  }
  saveMemoryProposals(host.dataDir, [...existing, proposal])
  return jsonRes({ ok: true, proposal, memoryProposals: selectActiveMemoryProposals(host.dataDir) })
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
    const updated = await roster.toggleRoutine(id, body.enabled)
    if (updated === undefined) return jsonRes({ ok: false, error: `Routine not found: ${id}` }, 404)
    return jsonRes({ ok: true, routine: updated, routines: roster.getRoutines() })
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
  const path = join(host.dataDir, 'shared', 'commitments.md')
  const current = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const entries = parseCommitmentsMarkdown(current)
  const target = entries.find(entry => entry.id === id)
  if (target === undefined) return jsonRes({ ok: false, error: `Commitment not found: ${id}` }, 404)
  const now = new Date()
  const nowIso = now.toISOString()
  const next = entries.map(entry => {
    if (entry.id !== id) return entry
    if (action === 'cancel') return { ...entry, status: 'cancelled' as const, updatedAt: nowIso }
    if (action === 'postpone') {
      const days = typeof body.days === 'number' && Number.isFinite(body.days) ? Math.min(365, Math.max(1, Math.round(body.days))) : 1
      const base = entry.dueAt !== undefined && Number.isFinite(Date.parse(entry.dueAt)) ? Date.parse(entry.dueAt) : now.getTime()
      const nextDue = new Date(Math.max(base, now.getTime()) + days * 86_400_000).toISOString()
      return { ...entry, dueAt: nextDue, updatedAt: nowIso }
    }
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (text === '') return entry
    return { ...entry, text: text.slice(0, 200), updatedAt: nowIso }
  })
  atomicWriteFileSync(path, renderCommitmentsMarkdown(next))
  host.recordMemoryChange(`commitments.md: ${action} ${id}`)
  return jsonRes({ ok: true, commitments: next })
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
    if (action === 'seen') {
      // BUG-097: viewing a matter thread clears its unread badge (`lastSeenAt`).
      const matterId = typeof body.matterId === 'string' ? body.matterId.trim() : ''
      if (matterId === '') return jsonRes({ ok: false, error: 'matterId is required.' }, 400)
      const current = host.getMatterById(matterId)
      if (current === undefined) return jsonRes({ ok: false, error: `Matter not found: ${matterId}` }, 404)
      const now = new Date().toISOString()
      const matter = host.commitMatter({ ...current, lastSeenAt: now, updatedAt: now })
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
