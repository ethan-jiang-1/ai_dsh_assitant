/**
 * Shared helpers, response wrappers, and SafeBoundaryFs accessors for `/api/cabinet.*` routes.
 *
 * @module dsh-smart-assistant/host/routes/shared
 */
import { resolve } from 'node:path'
import { SafeBoundaryFs, asRelativePath, describeFailure, ensureWorkspaceDirectory, openExistingBoundaryOrAbsent } from '../../core/safety/index.ts'
import { SEAT_ID_RE } from '../../core/roster/index.ts'
import { loadMemoryProposals } from '../../core/brain/index.ts'
import type { ReadResult } from '../../core/safety/index.ts'
import type { MemoryProposalRecord } from '../../core/types.ts'
import type { CabinetRouteErrorCode, CabinetRouteErrorResponse } from '../../shared/cabinet-routes-contract.ts'
import { CabinetDomainError } from '../roster-bridge.ts'
import type { CabinetHostService } from '../service.ts'
import { checkOptionalFields } from './request-schema.ts'

export const NO_STORE = { 'cache-control': 'no-store' }
export const BRAIN_NON_MEMORY_MAX_BYTES = 128 * 1024
const RECEIPT_TTL_MS = 10 * 60_000
const MEMORY_HISTORY_LIMIT = 40

export function jsonRes(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE })
}

/**
 * Serialize a contract-checked JSON response against `src/shared/cabinet-routes-contract.ts`.
 * The `__contract` brand anchors `T` so `no-unnecessary-type-parameters` keeps strict call-site checks.
 */
export function typedJsonRes<T>(body: T, status = 200): Response & { readonly __contract?: T } {
  return Response.json(body, { status, headers: NO_STORE })
}

export function routeErr(
  error: string,
  status: number,
  errorCode?: CabinetRouteErrorCode,
  extra?: Omit<CabinetRouteErrorResponse, 'ok' | 'error' | 'errorCode'>,
): Response {
  const payload: CabinetRouteErrorResponse = {
    ok: false,
    ...(errorCode !== undefined ? { errorCode } : {}),
    ...(extra ?? {}),
    error,
  }
  return typedJsonRes<CabinetRouteErrorResponse>(payload, status)
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error !== null && typeof error === 'object') {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string') return message
  }
  return String(error)
}

/**
 * `instanceof` fails across a source/built-bundle boundary (the real Web-plane tests load the
 * shipped bundle while routes are imported from source, and HMR can duplicate the class).
 * Accept the complete public error shape as well as the live class.
 */
export function isCabinetDomainError(error: unknown): error is CabinetDomainError {
  if (error instanceof CabinetDomainError) return true
  if (error === null || typeof error !== 'object') return false
  const rec = error as { name?: unknown; code?: unknown; status?: unknown; message?: unknown }
  return rec.name === 'CabinetDomainError'
    && (rec.code === 'NOT_FOUND' || rec.code === 'CONFLICT' || rec.code === 'INVALID' || rec.code === 'INTERNAL')
    && typeof rec.status === 'number'
    && typeof rec.message === 'string'
}

export function isRevisionConflictError(
  error: unknown,
): error is Error & { readonly expected: number; readonly actual: number } {
  if (error === null || typeof error !== 'object') return false
  const rec = error as { name?: unknown; message?: unknown; expected?: unknown; actual?: unknown }
  return rec.name === 'RevisionConflictError'
    && typeof rec.message === 'string'
    && typeof rec.expected === 'number'
    && typeof rec.actual === 'number'
}

function defaultDomainErrorCode(code: CabinetDomainError['code']): CabinetRouteErrorCode | undefined {
  switch (code) {
    case 'NOT_FOUND': return 'not_found'
    case 'CONFLICT': return 'conflict'
    case 'INVALID': return 'invalid'
    case 'INTERNAL': return undefined
  }
}

export function routeErrorResponse(error: unknown, fallbackStatus = 500): Response {
  return routeErrorResponseWithExtra(error, fallbackStatus)
}

/**
 * Same as {@link routeErrorResponse} but preserves domain `errorCode` alongside route-specific
 * extras (e.g. routine list snapshots) instead of dropping it at the call site.
 */
export function routeErrorResponseWithExtra(
  error: unknown,
  fallbackStatus = 500,
  extra?: Omit<CabinetRouteErrorResponse, 'ok' | 'error' | 'errorCode'>,
): Response {
  const domain = isCabinetDomainError(error)
  const status = domain ? error.status : fallbackStatus
  // BUG-758: map the domain code to the structured errorCode the client dictionary knows.
  const errorCode = domain
    ? (error.errorCode ?? defaultDomainErrorCode(error.code))
    : undefined
  return routeErr(errorMessage(error), status, errorCode, extra)
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await request.json()
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch {
    return undefined
  }
}

export async function readIdAndActionBody<T extends string>(
  request: Request,
  allowed: readonly T[],
  invalidActionMsg: string,
): Promise<
  | { readonly ok: true; readonly body: Record<string, unknown>; readonly id: string; readonly action: T }
  | { readonly ok: false; readonly response: Response }
> {
  const body = await readJsonBody(request)
  if (body === undefined) {
    return { ok: false, response: routeErr('id and action are required.', 400) }
  }
  const shapeErr = checkOptionalFields(body, { strings: ['id', 'action'] })
  if (shapeErr !== undefined) return { ok: false, response: shapeErr }
  if (typeof body.id !== 'string' || body.id.trim() === '') {
    return { ok: false, response: routeErr('id and action are required.', 400) }
  }
  const action = body.action
  if (typeof action !== 'string' || !allowed.includes(action as T)) {
    return { ok: false, response: routeErr(invalidActionMsg, 400) }
  }
  return { ok: true, body, id: body.id.trim(), action: action as T }
}

export function seatIdFromBrainKey(canonicalKey: string): string | undefined {
  return /^advisors\/([^/]+)\//u.exec(canonicalKey)?.[1]
}

/**
 * BUG-146: resolve one allowlisted brain key to its canonical spelling. The SAME canonical key
 * drives the memory cap, the incremental memory revision and every response echo, so a
 * `"shared/MEMORY.md "` variant can never write the real file while bypassing the ceiling.
 */
export function resolveEditableBrainKey(host: CabinetHostService, key: string): string | undefined {
  const canonicalKey = key.trim()
  if (canonicalKey === 'USER.md' || canonicalKey === 'shared/MEMORY.md' || canonicalKey === 'shared/commitments.md') {
    return canonicalKey
  }
  const match = /^advisors\/([^/]+)\/(SOUL|MEMORY)\.md$/u.exec(canonicalKey)
  const seatId = match?.[1]
  if (seatId === undefined) return undefined
  if (!SEAT_ID_RE.test(seatId) || host.getSeatById(seatId) === undefined) return undefined
  return canonicalKey
}

export type BrainFileRead =
  | { readonly kind: 'ok'; readonly content: string }
  | { readonly kind: 'absent' }
  | { readonly kind: 'refused'; readonly status: 403 | 500; readonly error: string }

export function openBrainBoundary(host: CabinetHostService, createRoot: boolean): ReadResult<SafeBoundaryFs> {
  if (!createRoot) {
    return openExistingBoundaryOrAbsent(host.dataDir, 'cabinet data directory')
  }
  const ensured = ensureWorkspaceDirectory(resolve(host.dataDir))
  if (ensured.kind !== 'ok') return ensured
  return SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
}

/** Read through `SafeBoundaryFs`: a symlinked brain file (or symlinked parent) is a 403, never a leak. */
export function readBrainFile(boundary: ReadResult<SafeBoundaryFs>, canonicalKey: string): BrainFileRead {
  if (boundary.kind === 'absent') return { kind: 'absent' }
  if (boundary.kind === 'escaped') {
    return { kind: 'refused', status: 403, error: describeFailure(boundary) ?? 'cabinet data directory escapes boundary' }
  }
  if (boundary.kind !== 'ok') {
    return { kind: 'refused', status: 500, error: describeFailure(boundary) ?? 'cabinet data directory unavailable.' }
  }
  const rel = asRelativePath(canonicalKey)
  if (rel.kind !== 'ok') return { kind: 'refused', status: 403, error: rel.reason }
  const read = boundary.value.readText(rel.value)
  if (read.kind === 'ok') return { kind: 'ok', content: read.value }
  if (read.kind === 'absent') return { kind: 'absent' }
  if (read.kind === 'escaped') {
    return { kind: 'refused', status: 403, error: describeFailure(read) ?? 'path escapes the cabinet data directory' }
  }
  return { kind: 'refused', status: 500, error: describeFailure(read) ?? 'cannot read brain file' }
}

export async function writeBrainFile(
  boundary: ReadResult<SafeBoundaryFs>,
  canonicalKey: string,
  content: string,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly status: 403 | 500; readonly error: string }> {
  if (boundary.kind !== 'ok') {
    return {
      ok: false,
      status: boundary.kind === 'escaped' ? 403 : 500,
      error: describeFailure(boundary) ?? 'cabinet data directory unavailable.',
    }
  }
  const rel = asRelativePath(canonicalKey)
  if (rel.kind !== 'ok') return { ok: false, status: 403, error: rel.reason }
  const written = await boundary.value.writeText(rel.value, content)
  if (written.kind === 'ok') return { ok: true }
  return {
    ok: false,
    status: written.kind === 'escaped' ? 403 : 500,
    error: describeFailure(written) ?? 'cannot write brain file',
  }
}

function projectMemoryProposalHistory(records: readonly MemoryProposalRecord[]): readonly MemoryProposalRecord[] {
  const tailIndices = new Set<number>()
  const start = Math.max(0, records.length - MEMORY_HISTORY_LIMIT)
  for (let i = start; i < records.length; i += 1) tailIndices.add(i)
  return records.filter((p, i) => p.status === 'applied' || tailIndices.has(i))
}

function projectActiveMemoryProposals(records: readonly MemoryProposalRecord[]): readonly MemoryProposalRecord[] {
  const now = Date.now()
  const primaryItems: MemoryProposalRecord[] = []
  const optionalItems: MemoryProposalRecord[] = []
  for (const p of records) {
    if (p.status === 'pending') {
      if (p.attention === 'optional') optionalItems.push(p)
      else primaryItems.push(p)
      continue
    }
    if (p.status === 'applied') {
      const ts = Date.parse(p.createdAt)
      if (Number.isFinite(ts) && now - ts <= RECEIPT_TTL_MS) primaryItems.push(p)
    }
  }
  return [...primaryItems, ...optionalItems.slice(-6)]
}

export interface MemoryProposalView {
  readonly memoryProposals: readonly MemoryProposalRecord[]
  readonly memoryProposalHistory: readonly MemoryProposalRecord[]
  readonly memoryProposalsError: boolean
}

/**
 * Single-read fail-observable selector for active & historical memory proposals.
 * Never hides a corrupt/unreadable ledger behind an unflagged empty list: callers always receive
 * `memoryProposalsError: true` alongside empty arrays so the UI surfaces an explicit error banner.
 */
export function selectMemoryProposalView(dataDir: string): MemoryProposalView {
  const loaded = loadMemoryProposals(dataDir)
  if (loaded.kind !== 'ok') {
    return {
      memoryProposals: [],
      memoryProposalHistory: [],
      memoryProposalsError: true,
    }
  }
  return {
    memoryProposals: projectActiveMemoryProposals(loaded.value),
    memoryProposalHistory: projectMemoryProposalHistory(loaded.value),
    memoryProposalsError: false,
  }
}
