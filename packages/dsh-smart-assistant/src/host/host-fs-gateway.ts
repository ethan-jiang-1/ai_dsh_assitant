/**
 * Single capability-scoped host filesystem & trust-receipt gateway (Slice 2 structural defense):
 * - Centralizes fenced deliverable target resolution, relative-to-cwd symlink-segment rejection,
 *   and regular-file checks so host tools (`verify-tool.ts`, `cabinet-routes.ts`) never re-implement
 *   ad-hoc `lstatSync`/`readFileSync` paths (prevents BUG-139/369/373 recurrence).
 * - Centralizes host-owned quarantine draft appends so `brain-hooks.ts` never calls raw
 *   `appendFileSync` directly.
 * - Persists host-verified arithmetic receipts in `<cabinetHome>/shared/verification-receipts.json`
 *   (physically outside `<deskDir>`, unreachable by seat writes) keyed by bundle dir + SHA-256 of
 *   the verified document body, so a seat can never forge or survive post-edit tampering of a
 *   `host-recomputed` green badge (prevents BUG-135/367 recurrence).
 *
 * @module dsh-smart-assistant/host/host-fs-gateway
 */
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { SafeBoundaryFs, asRelativePath, atomicWriteFileSync, describeFailure, ensureWorkspaceDirectory } from '../core/safety/index.ts'
import { normalizeSafeRelativeSubpath, slugifyIngestSource } from '../core/knowledge/index.ts'
import { findSupersededKnowledgeFile } from '../core/growth/index.ts'
import { findSymlinkBelowRoot, isInsideDir, resolveCanonicalSync } from '../core/ifc/index.ts'
import { checkSourceFreshness } from '../core/verify/index.ts'

export interface FencedDeliverableReadInput {
  readonly filePath: string
  readonly cwd: string
  readonly workspace?: string
  readonly deskDir: string
  readonly authorizedDirs: readonly { readonly path: string }[]
}

export type FencedDeliverableReadResult =
  | {
    readonly ok: true
    readonly targetFile: string
    readonly resolvedTarget: string
    readonly baseWorkspace: string
    readonly markdown: string
  }
  | {
    readonly ok: false
    readonly filePath: string
    readonly summary: string
    readonly issue: string
  }

/**
 * Resolve and read a deliverable file (or bundle directory's `README.md`) strictly inside
 * `deskDir` or explicit `authorizedDirs`, rejecting symlinks on the target OR any intermediate
 * segment resolved against session `cwd` (never `process.cwd()`).
 */
export function resolveAndReadFencedDeliverableTarget(input: FencedDeliverableReadInput): FencedDeliverableReadResult {
  const { filePath, cwd, workspace, deskDir, authorizedDirs } = input
  const canonicalFile = resolveCanonicalSync(filePath, cwd)
  const baseWorkspace = resolveCanonicalSync(workspace ?? cwd, cwd)
  const deskCanonical = resolveCanonicalSync(deskDir, cwd)
  const authRoots = authorizedDirs.map(d => resolveCanonicalSync(d.path, cwd))

  if (!isInsideDir(baseWorkspace, deskCanonical) && !authRoots.some(r => isInsideDir(baseWorkspace, r))) {
    return {
      ok: false,
      filePath: canonicalFile,
      summary: 'Workspace outside allowed desk/authorized roots',
      issue: `Refusing verify_deliverable workspace outside desk/authorized dirs: ${baseWorkspace}`,
    }
  }

  const lexicalInput = isAbsolute(filePath) ? resolve(filePath) : resolve(cwd, filePath)
  // B2-P2-2: keep the raw spelling for the symlink walk — `resolve()` would fold `<symlink>/..`
  // lexically and erase the segment before `findSymlinkBelowRoot` ever lstat()s it.
  const rawLexicalInput = isAbsolute(filePath) ? filePath : `${cwd}${sep}${filePath}`
  const lexicalRoots = [
    resolve(cwd),
    resolve(deskDir),
    ...(workspace !== undefined ? [resolve(cwd, workspace)] : []),
    ...authorizedDirs.map(d => resolve(cwd, d.path)),
  ]
  const findSymlinkSegment = (lexicalPath: string): string | undefined => {
    if (lstatSync(lexicalPath, { throwIfNoEntry: false })?.isSymbolicLink() === true) return lexicalPath
    for (const root of lexicalRoots) {
      // Compare against the canonical root too: a caller spelling that uses the host alias
      // (macOS `/var` vs `/private/var`) otherwise skipped the segment walk (BUG-694).
      const found = findSymlinkBelowRoot(resolveCanonicalSync(root, cwd), lexicalPath, cwd)
      if (found !== undefined) return found
    }
    return undefined
  }

  const inputSymlink = findSymlinkSegment(rawLexicalInput)
  if (inputSymlink !== undefined) {
    return {
      ok: false,
      filePath: canonicalFile,
      summary: 'Symlinked deliverable target refused',
      issue: `Refusing symlinked deliverable file: ${inputSymlink}`,
    }
  }

  const requestedDir = lstatSync(lexicalInput, { throwIfNoEntry: false })?.isDirectory() === true
  const rawLexicalTarget = requestedDir ? `${rawLexicalInput}${sep}README.md` : rawLexicalInput
  const targetSymlink = findSymlinkSegment(rawLexicalTarget)
  if (targetSymlink !== undefined) {
    return {
      ok: false,
      filePath: canonicalFile,
      summary: 'Symlinked deliverable target refused',
      issue: `Refusing symlinked deliverable file: ${targetSymlink}`,
    }
  }

  const targetFile = requestedDir ? join(canonicalFile, 'README.md') : canonicalFile
  const resolvedTarget = resolveCanonicalSync(targetFile, cwd)
  const allowedVerifyRoot = isInsideDir(resolvedTarget, baseWorkspace)
    || isInsideDir(resolvedTarget, deskCanonical)
    || authRoots.some(r => isInsideDir(resolvedTarget, r))
  if (!allowedVerifyRoot) {
    return {
      ok: false,
      filePath: resolvedTarget,
      summary: 'Deliverable target outside workspace fence',
      issue: `Refusing deliverable target outside workspace/desk: ${targetFile}`,
    }
  }

  if (!existsSync(resolvedTarget)) {
    return {
      ok: false,
      filePath: resolvedTarget,
      summary: 'Deliverable file not found',
      issue: `Missing file: ${resolvedTarget}`,
    }
  }

  let targetIsFile = false
  try {
    const st = lstatSync(resolvedTarget)
    targetIsFile = !st.isSymbolicLink() && st.isFile()
  } catch {
    targetIsFile = false
  }
  if (!targetIsFile) {
    return {
      ok: false,
      filePath: resolvedTarget,
      summary: 'Target directory has no README.md',
      issue: `Directory "${resolvedTarget}" has no README.md; create README.md or pass a specific .md file path.`,
    }
  }

  return {
    ok: true,
    targetFile,
    resolvedTarget,
    baseWorkspace,
    markdown: readFileSync(resolvedTarget, 'utf8'),
  }
}

/** Check that `relPath` resolves strictly inside `dirCanonical` and is a regular non-symlink file. */
export function isSafeRegularFileInDir(dirCanonical: string, relPath: string): boolean {
  if (typeof relPath !== 'string' || relPath.trim() === '' || isAbsolute(relPath)) return false
  const lexical = resolve(dirCanonical, relPath)
  if (!isInsideDir(lexical, dirCanonical)) return false
  try {
    const lexStat = lstatSync(lexical)
    if (lexStat.isSymbolicLink() || !lexStat.isFile()) return false
  } catch {
    return false
  }
  const resolved = resolveCanonicalSync(relPath, dirCanonical)
  if (!isInsideDir(resolved, dirCanonical)) return false
  try {
    const st = lstatSync(resolved)
    return !st.isSymbolicLink() && st.isFile()
  } catch {
    return false
  }
}

/** Append untrusted reflection drafts into an advisor's quarantine log under `<cabinetHome>/advisors/<seatId>/`. */
export function appendQuarantineDrafts(
  dataDir: string,
  seatId: string,
  lines: readonly string[],
  onError?: (err: unknown, draftPath: string) => void,
): boolean {
  if (lines.length === 0) return false
  if (seatId.includes('/') || seatId.includes('\\') || seatId === '' || seatId === '.' || seatId === '..') return false
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') return false
  const opened = SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return false
  const advisorsRel = asRelativePath('advisors')
  const seatDirRel = asRelativePath(`advisors/${seatId}`)
  const draftRel = asRelativePath(`advisors/${seatId}/pending-drafts.md`)
  if (advisorsRel.kind !== 'ok' || seatDirRel.kind !== 'ok' || draftRel.kind !== 'ok') return false
  const advisorsCheck = opened.value.list(advisorsRel.value)
  if (advisorsCheck.kind !== 'ok' && advisorsCheck.kind !== 'absent') return false
  const seatDirCheck = opened.value.list(seatDirRel.value)
  if (seatDirCheck.kind !== 'ok' && seatDirCheck.kind !== 'absent') return false
  const fileCheck = opened.value.resolveRegularFile(draftRel.value)
  if (fileCheck.kind !== 'ok' && fileCheck.kind !== 'absent') return false

  const draftPath = join(opened.value.root, 'advisors', seatId, 'pending-drafts.md')
  try {
    mkdirSync(dirname(draftPath), { recursive: true })
    const st = lstatSync(draftPath, { throwIfNoEntry: false })
    if (st !== undefined && (st.isSymbolicLink() || !st.isFile())) return false
    if (st !== undefined && statSync(draftPath).size > 256 * 1024) {
      const tail = readFileSync(draftPath, 'utf8').slice(-128 * 1024)
      writeFileSync(draftPath, tail, 'utf8')
    }
    appendFileSync(draftPath, `${lines.join('\n')}\n`, 'utf8')
    return true
  } catch (err: unknown) {
    // Fail closed without throwing on unwritable/read-only quarantine draft logs, while surfacing diagnostics.
    onError?.(err, draftPath)
    return false
  }
}

// --- Host-owned verification receipt ledger (physically outside `<deskDir>`) ---

export interface HostVerificationRow {
  readonly label: string
  readonly value: string
  readonly ok: true
}

/** One referenced source file's content fingerprint captured when the host receipt was signed. */
export interface HostVerificationSourceFingerprint {
  readonly path: string
  readonly sha256: string
  /** Workspace the relative `path` was resolved against when the receipt was signed (authorizedDirs support). */
  readonly workspaceRoot?: string
}

export interface HostVerificationReceipt {
  readonly dir: string
  readonly fileName?: string
  readonly contentSha256: string
  readonly verifiedAt: string
  readonly seatId: string
  readonly header: string
  readonly rows: readonly HostVerificationRow[]
  /** Sources the delivered claims depend on; any later change invalidates the receipt. */
  readonly sourceFingerprints?: readonly HostVerificationSourceFingerprint[]
}

export interface HostDeliverableProvenance {
  readonly dir: string
  readonly creatorSeatId?: string
  readonly contributorSeatIds: readonly string[]
  readonly verifierSeatIds: readonly string[]
  readonly sourceSessionIds: readonly string[]
  readonly matterIds: readonly string[]
  readonly updatedAt: string
}

const RECEIPTS_MAX_ENTRIES = 200
const PROVENANCE_MAX_ENTRIES = 512
const PROVENANCE_ARRAY_CAPS = {
  contributors: 32,
  verifiers: 16,
  sessions: 16,
  matters: 16,
} as const

function receiptsLedgerPath(dataDir: string): string {
  return join(dataDir, 'shared', 'verification-receipts.json')
}

function provenanceLedgerPath(dataDir: string): string {
  return join(dataDir, 'shared', 'deliverable-provenance.json')
}

let verificationReceiptsEpoch = 0
let deliverableProvenanceEpoch = 0

function ledgerSignature(path: string, epoch: number): string {
  try {
    const st = statSync(path)
    return `${String(epoch)}:${String(st.mtimeMs)}:${String(st.size)}`
  } catch {
    return `${String(epoch)}:missing`
  }
}

/**
 * Return a cheap cache-invalidation signature combining the in-process receipt write epoch with
 * `<cabinetHome>/shared/verification-receipts.json` `mtimeMs` and byte size (BUG-647).
 * @param dataDir - Cabinet home directory (`<cabinetHome>`).
 * @returns Opaque monotonic signature string for deliverable listing cache checks.
 */
export function getVerificationReceiptsSignature(dataDir: string): string {
  return ledgerSignature(receiptsLedgerPath(dataDir), verificationReceiptsEpoch)
}

/**
 * Return a cache-invalidation signature for the referenced source files of every host receipt in
 * `dir`. Editing/deleting such a source must break the deliverable-list cache so the stale receipt
 * is re-evaluated (otherwise a previously cached `verified: true` would linger).
 */
export function getVerificationReceiptSourceSignature(dataDir: string, deskDir: string, dir: string): string {
  const loaded = loadReceiptsMap(dataDir)
  // fail-open-ok: cache signature only; trust still fails closed | owner: cabinet-host | approver: arch | expires: 2027-06-30
  if (loaded.kind !== 'ok') return ''
  const entries = collectHostReceipts(loaded.map, dir)
  if (entries.length === 0) return ''
  const deskRoot = resolveCanonicalSync(deskDir, '/')
  const parts: string[] = []
  for (const { entry } of entries) {
    for (const fp of entry.sourceFingerprints ?? []) {
      const fpRoot = fp.workspaceRoot === undefined ? deskRoot : resolveCanonicalSync(fp.workspaceRoot, '/')
      const abs = resolveCanonicalSync(fp.path, fpRoot)
      if (!isInsideDir(abs, fpRoot)) {
        parts.push(`${fp.path}:outside`)
        continue
      }
      try {
        const st = statSync(abs)
        parts.push(`${fp.path}:${String(st.mtimeMs)}:${String(st.size)}`)
      } catch {
        parts.push(`${fp.path}:missing`)
      }
    }
  }
  return parts.join('|')
}

/**
 * Return a cheap cache-invalidation signature for `<cabinetHome>/shared/deliverable-provenance.json`.
 * @param dataDir - Cabinet home directory (`<cabinetHome>`).
 * @returns Opaque monotonic signature string for deliverable listing cache checks.
 */
export function getDeliverableProvenanceSignature(dataDir: string): string {
  return ledgerSignature(provenanceLedgerPath(dataDir), deliverableProvenanceEpoch)
}

export function normalizeReceiptDir(dir: string): string {
  return dir.trim().replaceAll('\\', '/').replace(/\/+/gu, '/').replace(/^(?:\.\/)+/u, '').replace(/\/+$/u, '')
}

function isHostVerificationSourceFingerprint(value: unknown): value is HostVerificationSourceFingerprint {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.path === 'string' && r.path.trim() !== ''
    && typeof r.sha256 === 'string' && r.sha256.trim() !== ''
    && (r.workspaceRoot === undefined || (typeof r.workspaceRoot === 'string' && r.workspaceRoot.trim() !== ''))
}

function hostReceiptTupleKey(relDir: string, fileName: string): string {
  return `\u0000receipt-v2:${JSON.stringify([relDir, fileName])}`
}

/** Receipt ledger key: one entry per verified file so sibling files never overwrite each other. */
function hostReceiptKey(relDir: string, fileName: string): string {
  // Keep the familiar `dir::file` key when it is unambiguous. A colon in either component makes
  // that spelling ambiguous with a different (dir, file) pair; those rows use a NUL-prefixed
  // tuple key. Filesystem paths cannot contain NUL, so it cannot collide with a legacy path key.
  if (!relDir.includes(':') && !fileName.includes(':')) return `${relDir}::${fileName}`
  return hostReceiptTupleKey(relDir, fileName)
}

interface CollectedReceipt {
  readonly key: string
  readonly entry: HostVerificationReceipt
}

function collectHostReceipts(
  map: Readonly<Record<string, HostVerificationReceipt>>,
  dir: string,
): readonly CollectedReceipt[] {
  const normalized = normalizeReceiptDir(dir)
  if (normalized === '' || FORBIDDEN_RECEIPT_KEYS.has(normalized)) return []
  const out: CollectedReceipt[] = []
  for (const [key, entry] of Object.entries(map)) {
    // New composite keys carry `dir === relDir`; legacy rows are keyed by `relDir` alone.
    if (entry.dir === normalized || key === normalized) {
      out.push({ key, entry })
    }
  }
  return out.sort((a, b) => b.entry.verifiedAt.localeCompare(a.entry.verifiedAt))
}

function receiptMatchesActiveFile(entry: HostVerificationReceipt, activeFileName: string | undefined): boolean {
  if (activeFileName === undefined) return true
  // Legacy dir-only receipts predate per-file attribution. They remain readable for the bundle's
  // README (the original primary file) but must not lend their green badge to an arbitrary sibling.
  if (entry.fileName === undefined) return normalizeReceiptDir(activeFileName) === 'README.md'
  return normalizeReceiptDir(entry.fileName) === normalizeReceiptDir(activeFileName)
}

function hasSourceDrift(entry: HostVerificationReceipt, sourceWorkspace: string | undefined): boolean {
  const fingerprints = entry.sourceFingerprints ?? []
  if (fingerprints.length === 0) return false
  for (const fp of fingerprints) {
    const root = fp.workspaceRoot ?? sourceWorkspace
    // A receipt with source fingerprints but no resolvable workspace anchor cannot be proven fresh.
    if (root === undefined) return true
    const verdict = checkSourceFreshness(root, [{ path: fp.path, mtimeMs: 0, sha256: fp.sha256 }])
    if (verdict.staleCount > 0) return true
  }
  return false
}

export interface HostVerificationReceiptInspection {
  readonly receipt?: HostVerificationReceipt
  /** True when a historical receipt exists for the file/dir but the body or a referenced source drifted. */
  readonly stale: boolean
  readonly staleReason?: string
  readonly historicalMeta?: { readonly seatId: string; readonly verifiedAt: string; readonly fileName?: string }
}

const RECEIPT_STALE_BODY_REASON = '正文已变动，原宿主核验回执已失效'
const RECEIPT_STALE_SOURCE_REASON = '底层引用数据源已变动'

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

type SharedJsonMapLoadResult<T> =
  | { readonly kind: 'absent' }
  | { readonly kind: 'ok'; readonly map: Record<string, T> }
  | { readonly kind: 'corrupt'; readonly reason: string }

const FORBIDDEN_RECEIPT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isNonEmptyStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim() !== '')
}

function isHostVerificationRow(value: unknown): value is HostVerificationRow {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.label === 'string' && typeof r.value === 'string' && r.ok === true
}

function isHostVerificationReceipt(value: unknown): value is HostVerificationReceipt {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.dir === 'string' && r.dir.trim() !== ''
    && (r.fileName === undefined || typeof r.fileName === 'string')
    && typeof r.contentSha256 === 'string' && r.contentSha256.trim() !== ''
    && typeof r.verifiedAt === 'string' && r.verifiedAt.trim() !== ''
    && typeof r.seatId === 'string'
    && typeof r.header === 'string'
    && Array.isArray(r.rows) && r.rows.every(isHostVerificationRow)
    && (r.sourceFingerprints === undefined
      || (Array.isArray(r.sourceFingerprints) && r.sourceFingerprints.every(isHostVerificationSourceFingerprint)))
}

function isHostDeliverableProvenance(value: unknown, key?: string): value is HostDeliverableProvenance {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.dir === 'string' && r.dir.trim() !== ''
    && (key === undefined || r.dir === key)
    && (r.creatorSeatId === undefined || (typeof r.creatorSeatId === 'string' && r.creatorSeatId.trim() !== ''))
    && isNonEmptyStringArray(r.contributorSeatIds)
    && isNonEmptyStringArray(r.verifierSeatIds)
    && isNonEmptyStringArray(r.sourceSessionIds)
    && isNonEmptyStringArray(r.matterIds)
    && typeof r.updatedAt === 'string' && r.updatedAt.trim() !== ''
}

function loadSharedJsonMap<T>(
  path: string,
  label: string,
  validate: (value: unknown, key: string) => value is T,
): SharedJsonMapLoadResult<T> {
  let parentStat: ReturnType<typeof lstatSync>
  try {
    parentStat = lstatSync(dirname(path), { throwIfNoEntry: false })
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
  if (parentStat?.isSymbolicLink() === true) {
    return { kind: 'corrupt', reason: `${label} parent directory is a symbolic link` }
  }
  let fileStat: ReturnType<typeof lstatSync>
  try {
    fileStat = lstatSync(path, { throwIfNoEntry: false })
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
  if (fileStat === undefined) return { kind: 'absent' }
  if (fileStat.isSymbolicLink()) {
    return { kind: 'corrupt', reason: `${label} is a symbolic link` }
  }
  if (!fileStat.isFile()) {
    return { kind: 'corrupt', reason: `${label} is not a regular file` }
  }
  let rawText: string
  try {
    rawText = readFileSync(path, 'utf8')
  } catch (err) {
    const code = err instanceof Error && 'code' in err ? String((err as { code?: unknown }).code) : undefined
    if (code === 'ENOENT') return { kind: 'absent' }
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
  try {
    const raw: unknown = JSON.parse(rawText)
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { kind: 'corrupt', reason: `${label} must be a JSON object` }
    }
    const rawRecord = raw as Record<string, unknown>
    const validated: Record<string, T> = Object.create(null) as Record<string, T>
    for (const key of Object.getOwnPropertyNames(rawRecord)) {
      if (FORBIDDEN_RECEIPT_KEYS.has(key)) {
        return { kind: 'corrupt', reason: `${label} contains forbidden key "${key}"` }
      }
      const entry = rawRecord[key]
      if (!validate(entry, key)) {
        return { kind: 'corrupt', reason: `${label}["${key}"] has invalid entry shape` }
      }
      validated[key] = entry
    }
    return { kind: 'ok', map: validated }
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
}

function loadReceiptsMap(dataDir: string): SharedJsonMapLoadResult<HostVerificationReceipt> {
  return loadSharedJsonMap(receiptsLedgerPath(dataDir), 'verification-receipts.json', isHostVerificationReceipt)
}

function loadProvenanceMap(dataDir: string): SharedJsonMapLoadResult<HostDeliverableProvenance> {
  return loadSharedJsonMap(provenanceLedgerPath(dataDir), 'deliverable-provenance.json', isHostDeliverableProvenance)
}

function normalizeDeliverableBundleKey(deskDir: string, targetPathOrDir: string): string | undefined {
  const deskCanonical = resolveCanonicalSync(deskDir, '/')
  const raw = targetPathOrDir.trim().replaceAll('\\', '/')
  if (raw === '') return undefined
  const rawSegments = raw.split('/').filter(segment => segment !== '')
  if (rawSegments.some(segment => segment === '..' || /[*?[\]{}]/u.test(segment))) return undefined
  const candidateAbs = isAbsolute(raw) ? raw : resolve(deskCanonical, raw)
  const targetCanonical = resolveCanonicalSync(candidateAbs, deskCanonical)
  if (!isInsideDir(targetCanonical, deskCanonical)) return undefined
  const rel = normalizeReceiptDir(relative(deskCanonical, targetCanonical))
  if (rel === '' || rel.startsWith('..')) return undefined
  const segments = rel.split('/').filter(segment => segment !== '')
  if (segments.some(segment => segment === '..' || /[*?[\]{}]/u.test(segment))) return undefined
  if (segments[0] !== 'deliverables' || segments.length < 2) return undefined
  const slug = segments[1]
  if (slug === undefined || slug === '.' || slug === '..' || slug.length > 160 || FORBIDDEN_RECEIPT_KEYS.has(slug)) {
    return undefined
  }
  const key = `deliverables/${slug}`
  return FORBIDDEN_RECEIPT_KEYS.has(key) ? undefined : key
}

function appendUniqueBounded(prev: readonly string[], item: string | undefined, cap: number): readonly string[] {
  const clean = item?.trim() ?? ''
  if (clean === '' || prev.includes(clean)) return prev
  const next = [...prev, clean]
  return next.length > cap ? next.slice(next.length - cap) : next
}

/**
 * Persist host-owned deliverable authorship/collaboration provenance in
 * `<cabinetHome>/shared/deliverable-provenance.json` (protected by `core/ifc/guard.ts` `shared/*.json`).
 * Decoupled from SHA-256 verification receipts so qualitative drafts, post-verify edits, 1v1 chats,
 * topics, and multi-seat co-authoring survive dispatch eviction without fabricating green trust badges.
 */
export function recordHostDeliverableProvenance(
  dataDir: string,
  deskDir: string,
  targetPathOrDir: string,
  input: {
    readonly seatId?: string
    readonly sessionId?: string
    readonly matterId?: string
    readonly role: 'author' | 'verifier'
  },
): HostDeliverableProvenance | undefined {
  const relDir = normalizeDeliverableBundleKey(deskDir, targetPathOrDir)
  if (relDir === undefined) return undefined
  const seatId = input.seatId?.trim() || undefined
  const sessionId = input.sessionId?.trim() || undefined
  const matterId = input.matterId?.trim() || undefined
  if (seatId === undefined && sessionId === undefined && matterId === undefined) return undefined

  const loaded = loadProvenanceMap(dataDir)
  if (loaded.kind === 'corrupt') {
    throw new Error(
      `deliverable-provenance.json is corrupt (${loaded.reason}); refusing to overwrite historical provenance until repaired.`,
    )
  }
  const ledger = Object.create(null) as Record<string, HostDeliverableProvenance>
  if (loaded.kind === 'ok') Object.assign(ledger, loaded.map)
  const existing = ledger[relDir]
  const creatorSeatId = existing?.creatorSeatId ?? (input.role === 'author' ? seatId : undefined)
  const contributorSeatIds = appendUniqueBounded(existing?.contributorSeatIds ?? [], seatId, PROVENANCE_ARRAY_CAPS.contributors)
  const verifierSeatIds = input.role === 'verifier'
    ? appendUniqueBounded(existing?.verifierSeatIds ?? [], seatId, PROVENANCE_ARRAY_CAPS.verifiers)
    : (existing?.verifierSeatIds ?? [])
  const sourceSessionIds = appendUniqueBounded(existing?.sourceSessionIds ?? [], sessionId, PROVENANCE_ARRAY_CAPS.sessions)
  const matterIds = appendUniqueBounded(existing?.matterIds ?? [], matterId, PROVENANCE_ARRAY_CAPS.matters)
  const unchanged = existing !== undefined
    && existing.creatorSeatId === creatorSeatId
    && existing.contributorSeatIds === contributorSeatIds
    && existing.verifierSeatIds === verifierSeatIds
    && existing.sourceSessionIds === sourceSessionIds
    && existing.matterIds === matterIds
  if (unchanged) return existing

  const next: HostDeliverableProvenance = {
    dir: relDir,
    ...(creatorSeatId !== undefined ? { creatorSeatId } : {}),
    contributorSeatIds,
    verifierSeatIds,
    sourceSessionIds,
    matterIds,
    updatedAt: new Date().toISOString(),
  }
  ledger[relDir] = next
  const bounded = Object.fromEntries(
    Object.entries(ledger)
      .sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt))
      .slice(0, PROVENANCE_MAX_ENTRIES),
  )
  atomicWriteFileSync(provenanceLedgerPath(dataDir), `${JSON.stringify(bounded, null, 2)}\n`)
  deliverableProvenanceEpoch += 1
  return next
}

/** Whether the deliverable provenance ledger exists but is corrupt/unreadable (ingest must fail closed). */
export function isDeliverableProvenanceLedgerUnreadable(dataDir: string): boolean {
  const loaded = loadProvenanceMap(dataDir)
  return loaded.kind !== 'ok' && loaded.kind !== 'absent'
}

/** Read host-owned deliverable provenance metadata for `dir` (read-only projection). */
export function readHostDeliverableProvenance(dataDir: string, dir: string): HostDeliverableProvenance | undefined {
  const key = normalizeReceiptDir(dir)
  if (key === '' || FORBIDDEN_RECEIPT_KEYS.has(key)) return undefined
  const loaded = loadProvenanceMap(dataDir)
  // fail-open-ok: read-only provenance; writes reject corrupt | owner: cabinet-host | approver: arch | expires: 2027-06-30
  if (loaded.kind !== 'ok') return undefined
  return loaded.map[key]
}

/**
 * Read ONLY attribution metadata (`seatId`, `verifiedAt`, `fileName`) from a historical receipt,
 * even when body SHA-256 no longer matches. NEVER grants `verified: true` or `host-recomputed`.
 * With `activeFileName`, only a receipt recorded for that file (or a legacy bundle-level one) matches.
 */
export function readHostVerificationReceiptMeta(
  dataDir: string,
  dir: string,
  activeFileName?: string,
): { readonly seatId: string; readonly verifiedAt: string; readonly fileName?: string } | undefined {
  const key = normalizeReceiptDir(dir)
  if (key === '' || FORBIDDEN_RECEIPT_KEYS.has(key)) return undefined
  const loaded = loadReceiptsMap(dataDir)
  // fail-open-ok: read-only attribution meta; never grants trust | owner: cabinet-host | approver: arch | expires: 2027-06-30
  if (loaded.kind !== 'ok') return undefined
  const entry = collectHostReceipts(loaded.map, key)
    .filter(item => receiptMatchesActiveFile(item.entry, activeFileName))[0]?.entry
  if (entry === undefined) return undefined
  return {
    seatId: entry.seatId,
    verifiedAt: entry.verifiedAt,
    ...(entry.fileName !== undefined ? { fileName: entry.fileName } : {}),
  }
}

/**
 * Persist a host-owned verification receipt in `<cabinetHome>/shared/verification-receipts.json`
 * (outside `<deskDir>`, unreachable by seat writes). Keyed by escaped `<relDir>::<fileName>` so
 * sibling files in one bundle never overwrite each other (legacy `relDir` keyed rows still read).
 * Any subsequent edit to the deliverable text or a referenced source changes the recorded hash
 * and automatically invalidates the receipt.
 */
export function recordHostVerificationReceipt(
  dataDir: string,
  deskDir: string,
  resolvedTargetFile: string,
  input: {
    readonly documentText: string
    readonly seatId: string
    readonly rows: readonly HostVerificationRow[]
    readonly header: string
    readonly sourceFingerprints?: readonly HostVerificationSourceFingerprint[]
  },
): string | undefined {
  const deskCanonical = resolveCanonicalSync(deskDir, '/')
  const targetDirCanonical = dirname(resolvedTargetFile)
  if (!isInsideDir(targetDirCanonical, deskCanonical)) return undefined
  const relDir = normalizeReceiptDir(relative(deskCanonical, targetDirCanonical))
  if (relDir === '' || relDir.startsWith('..') || FORBIDDEN_RECEIPT_KEYS.has(relDir)) return undefined

  const fileName = normalizeReceiptDir(relative(targetDirCanonical, resolvedTargetFile))
  const hasFileName = fileName !== '' && !fileName.startsWith('..')
  if (hasFileName && FORBIDDEN_RECEIPT_KEYS.has(fileName)) return undefined
  const loaded = loadReceiptsMap(dataDir)
  if (loaded.kind === 'corrupt') {
    throw new Error(
      `verification-receipts.json is corrupt (${loaded.reason}); refusing to overwrite historical receipts until repaired.`,
    )
  }
  const ledger = Object.create(null) as Record<string, HostVerificationReceipt>
  if (loaded.kind === 'ok') Object.assign(ledger, loaded.map)
  const contentSha256 = sha256Text(input.documentText)
  const sourceFingerprints = (input.sourceFingerprints ?? [])
    .filter(fp => fp.path.trim() !== '' && fp.sha256.trim() !== '')
    .slice(0, 64)
    .map(fp => ({
      path: fp.path,
      sha256: fp.sha256,
      ...(fp.workspaceRoot !== undefined ? { workspaceRoot: fp.workspaceRoot } : {}),
    }))
  const entry: HostVerificationReceipt = {
    dir: relDir,
    ...(hasFileName ? { fileName } : {}),
    contentSha256,
    verifiedAt: new Date().toISOString(),
    seatId: input.seatId,
    header: input.header,
    rows: input.rows,
    ...(sourceFingerprints.length > 0 ? { sourceFingerprints } : {}),
  }
  // Migrate a legacy bundle-level row recorded for this same file instead of leaving a
  // second stale-format duplicate behind.
  const nextLedger = Object.create(null) as Record<string, HostVerificationReceipt>
  for (const [key, existing] of Object.entries(ledger)) {
    // Retire an old composite row for this exact file even if the old raw `::` key remains in
    // an upgraded ledger (collision-safe keys encode colons, so the key string has changed).
    if (hasFileName && existing.dir === relDir && existing.fileName === fileName) continue
    if (hasFileName && key === relDir) {
      const legacyFileName = existing.fileName
      if (legacyFileName === undefined || normalizeReceiptDir(legacyFileName) === fileName) continue
    }
    nextLedger[key] = existing
  }
  let entryKey = hasFileName ? hostReceiptKey(relDir, fileName) : relDir
  if (hasFileName) {
    const occupant = nextLedger[entryKey]
    if (occupant !== undefined && (occupant.dir !== relDir || occupant.fileName !== fileName)) {
      // A legacy dir-only row can itself be named like a composite key (`deliverables/a::b.md`).
      // Never overwrite it: fall back to the NUL-prefixed tuple key.
      entryKey = hostReceiptTupleKey(relDir, fileName)
    }
  }
  nextLedger[entryKey] = entry
  const entries = Object.entries(nextLedger)
    .sort((a, b) => b[1].verifiedAt.localeCompare(a[1].verifiedAt))
    .slice(0, RECEIPTS_MAX_ENTRIES)
  const bounded = Object.fromEntries(entries)

  const path = receiptsLedgerPath(dataDir)
  atomicWriteFileSync(path, `${JSON.stringify(bounded, null, 2)}\n`)
  verificationReceiptsEpoch += 1
  return contentSha256
}

/**
 * Inspect host-owned receipts for `dir` (and optionally `activeFileName`) without granting trust.
 * Distinguishes a fresh receipt, a stale receipt (body changed or referenced source drifted) and
 * the absence of any historical receipt so callers can fail closed with an explicit reason.
 * `sourceWorkspace` anchors relative `sourceFingerprints`; pass it whenever source drift matters.
 */
export function inspectHostVerificationReceipt(
  dataDir: string,
  dir: string,
  currentDocumentTexts: string | readonly string[],
  readVerifiedFile?: (fileName: string) => string | undefined,
  activeFileName?: string,
  sourceWorkspace?: string,
): HostVerificationReceiptInspection {
  const key = normalizeReceiptDir(dir)
  if (key === '' || FORBIDDEN_RECEIPT_KEYS.has(key)) return { stale: false }
  const loaded = loadReceiptsMap(dataDir)
  // fail-open-ok: verification trust is fail-closed when undefined | owner: cabinet-host | approver: arch | expires: 2027-06-30
  if (loaded.kind !== 'ok') return { stale: false }
  const candidates = collectHostReceipts(loaded.map, key)
    .filter(item => receiptMatchesActiveFile(item.entry, activeFileName))
  const first = candidates[0]?.entry
  if (first === undefined) return { stale: false }
  const historicalMeta = {
    seatId: first.seatId,
    verifiedAt: first.verifiedAt,
    ...(first.fileName !== undefined ? { fileName: first.fileName } : {}),
  }
  const texts = typeof currentDocumentTexts === 'string' ? [currentDocumentTexts] : currentDocumentTexts
  let sawSourceDrift = false
  for (const { entry } of candidates) {
    if (!Array.isArray(entry.rows) || entry.rows.length === 0) continue
    let matched = false
    if (entry.fileName !== undefined && readVerifiedFile !== undefined) {
      const exactText = readVerifiedFile(entry.fileName)
      if (exactText !== undefined) matched = entry.contentSha256 === sha256Text(exactText)
    }
    if (!matched) matched = texts.some(text => entry.contentSha256 === sha256Text(text))
    if (!matched) continue
    if (hasSourceDrift(entry, sourceWorkspace)) {
      sawSourceDrift = true
      continue
    }
    return { receipt: entry, stale: false, historicalMeta }
  }
  // A matching body whose referenced source drifted is still a receipt; report the source reason
  // rather than falsely blaming body tampering.
  if (sawSourceDrift) return { stale: true, staleReason: RECEIPT_STALE_SOURCE_REASON, historicalMeta }
  return { stale: true, staleReason: RECEIPT_STALE_BODY_REASON, historicalMeta }
}

/**
 * Read a host-owned receipt for `dir` ONLY when its SHA-256 matches the verified file's current
 * text byte-for-byte and every recorded source fingerprint is still fresh.
 */
export function readMatchingHostVerificationReceipt(
  dataDir: string,
  dir: string,
  currentDocumentTexts: string | readonly string[],
  readVerifiedFile?: (fileName: string) => string | undefined,
  activeFileName?: string,
  sourceWorkspace?: string,
): HostVerificationReceipt | undefined {
  return inspectHostVerificationReceipt(
    dataDir,
    dir,
    currentDocumentTexts,
    readVerifiedFile,
    activeFileName,
    sourceWorkspace,
  ).receipt
}

export interface IngestKnowledgeFileInput {
  readonly sourceCanonicalPath: string
  /** Absolute directory the document lands in (already resolved by `resolveKnowledgeIngestTarget`). */
  readonly targetDir: string
  /** Directory that owns `index.yaml` (the collection CONTAINER; defaults to `targetDir`). */
  readonly indexDir?: string
  /** Collection entry id that owns the document inside a `collections:` form index. */
  readonly indexEntryId?: string
  readonly fileName: string
  /**
   * Source coordinate the document came from (deliverable URL, inbox path). Encoded into the final
   * filename so two different sources that share a conventional name (`README.md`) never collide
   * (BUG-658) while the SAME source re-ingested still supersedes its own earlier version.
   */
  readonly sourceRef?: string
  /** Filesystem-ish coordinate used for filename disambiguation (deliverable dir, inbox path). */
  readonly sourceCoordinate?: string
  /**
   * Cabinet desk root for normalizing a filesystem source coordinate to its desk-relative path
   * (BUG-854: the full path after the desk participates in the source digest).
   */
  readonly sourceAnchor?: string
  /**
   * Treat an UNRECORDED sibling with the same normalized stem (`budget-policy-v1.md` for
   * `budget-policy-v2.md`) as an older version and archive it. Recorded siblings are never treated
   * this way, so two different sources that share a name cannot clobber each other (BUG-658).
   */
  readonly supersedeStemSibling?: boolean
  readonly indexMeta?: {
    readonly id: string
    readonly title: string
    readonly description: string
    readonly classification: 'public' | 'internal' | 'confidential'
    readonly trust: 'curated' | 'external-untrusted'
  }
}

export interface IngestKnowledgeFileResult {
  readonly targetAbsPath: string
  readonly archivedAbsPath?: string
  /** True when byte-identical content already existed (idempotent re-ingest, nothing written). */
  readonly deduped?: boolean
  /** Collection-relative POSIX path of the document that was superseded, when any. */
  readonly supersededRelPath?: string
}

/**
 * Copy a verified regular file into a cabinet knowledge directory via host-fs-gateway (Gate 2),
 * optionally archiving a superseded older version into `.archive/` (dot-prefixed so FTS5 skips it)
 * and seeding `index.yaml` when absent.
 */
/** Parsed owning `index.yaml`, or absent / corrupt (BUG-742: never conflate the two). */
type IndexDocumentRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'ok'; readonly doc: Record<string, unknown> }
  | { readonly kind: 'corrupt' }

function readIndexDocument(indexPath: string): IndexDocumentRead {
  const parentStat = lstatSync(dirname(indexPath), { throwIfNoEntry: false })
  if (parentStat?.isSymbolicLink() === true) return { kind: 'corrupt' }
  const st = lstatSync(indexPath, { throwIfNoEntry: false })
  if (st === undefined) return { kind: 'absent' }
  if (st.isSymbolicLink() || !st.isFile()) return { kind: 'corrupt' }
  try {
    const parsed: unknown = parseYaml(readFileSync(indexPath, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { kind: 'corrupt' }
    return { kind: 'ok', doc: parsed as Record<string, unknown> }
  } catch {
    return { kind: 'corrupt' }
  }
}

/** Read a `{ <index-rel-path>: <slug> }` registry out of an `index.yaml` document. */
function readStringMap(raw: unknown): Record<string, string> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value
  }
  return out
}

const RESERVED_KNOWLEDGE_FILENAMES = new Set([
  'index.yaml', 'index.yml', 'cabinet.yaml', 'pack.yaml', 'seat.yaml', 'tool-policies.yaml', '.pack-lock.json',
])

export function ingestFileIntoKnowledgeDir(input: IngestKnowledgeFileInput): IngestKnowledgeFileResult {
  const srcStat = lstatSync(input.sourceCanonicalPath)
  if (srcStat.isSymbolicLink() || !srcStat.isFile()) {
    throw new Error(`Refusing non-regular source file: ${input.sourceCanonicalPath}`)
  }
  const trimmedName = input.fileName.replace(/[/\\:\0]/gu, '_').trim().replace(/[. ]+$/u, '')
  if (trimmedName === '' || RESERVED_KNOWLEDGE_FILENAMES.has(trimmedName.toLowerCase())) {
    throw new Error(`Invalid knowledge target filename: "${input.fileName}"`)
  }
  const sanitized = trimmedName.replace(/^\.+/u, '').trim()
  if (sanitized === '' || RESERVED_KNOWLEDGE_FILENAMES.has(sanitized.toLowerCase())) {
    throw new Error(`Invalid knowledge target filename: "${input.fileName}"`)
  }

  const indexDir = input.indexDir ?? input.targetDir
  const indexPath = join(indexDir, 'index.yaml')
  const sourceBytes = readFileSync(input.sourceCanonicalPath)
  const sourceHash = createHash('sha256').update(sourceBytes).digest('hex')
  const sourceSlug = slugifyIngestSource(
    input.sourceCoordinate ?? input.sourceRef ?? input.sourceCanonicalPath,
    basename(input.sourceCanonicalPath),
    input.sourceAnchor,
  )

  // Read the owning index ONCE: it carries both the per-file trust registry and the source registry.
  const indexRead = readIndexDocument(indexPath)
  let indexDoc: Extract<typeof indexRead, { kind: 'ok' }> | undefined
  if (indexRead.kind === 'ok') indexDoc = indexRead
  else if (indexRead.kind !== 'absent') {
    // BUG-742: a present-but-unparseable index.yaml is fail-closed (confidential + external-untrusted
    // when discovered). Never treat it as "absent" and overwrite it with a fresh permissive index.
    throw new Error(`Knowledge index.yaml is ${indexRead.kind} (${indexPath}); refusing to ingest until the index is repaired.`)
  }

  // F3 / BUG-968: resolve & validate matching multi-collection entries BEFORE creating dirs,
  // archiving superseded files, or writing/renaming targetAbsPath onto disk.
  interface CollectionMatch {
    readonly itemRec: Record<string, unknown>
    readonly itemId: string
    readonly root: string
    readonly canonicalRoot: string
  }
  let matchedCollections: CollectionMatch[] | undefined
  if (indexDoc !== undefined && input.indexMeta !== undefined && Array.isArray(indexDoc.doc.collections)) {
    const candidates: CollectionMatch[] = []
    for (const item of indexDoc.doc.collections) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
      const itemRec = item as Record<string, unknown>
      const itemId = typeof itemRec.id === 'string' ? itemRec.id.trim() : ''
      // BUG-853: discovery normalizes backslash / dot-segment spellings via
      // normalizeSafeRelativeSubpath; the trust-root computation must use the same value or a
      // `market\docs` collection records an escaped `../market/docs/...` untrustedFiles path
      // that discovery then drops.
      const rawItemPath = typeof itemRec.path === 'string' && itemRec.path.trim() !== '' ? itemRec.path.trim() : '.'
      const itemPath = normalizeSafeRelativeSubpath(rawItemPath)
      if (itemPath === undefined) continue
      const root = itemPath === '.' ? indexDir : resolve(indexDir, itemPath)
      candidates.push({ itemRec, itemId, root, canonicalRoot: resolveCanonicalSync(root, indexDir) })
    }
    const wantedEntryId = input.indexEntryId ?? ''
    const idMatches = wantedEntryId !== ''
      ? candidates.filter(c => c.itemId === wantedEntryId)
      : []
    matchedCollections = idMatches
    if (matchedCollections.length === 0) {
      // BUG-968: fall back to the deepest canonical collection containing `targetDir`; refuse
      // fail-closed when neither ID nor canonical path matches any declared collection entry.
      const targetCanonical = resolveCanonicalSync(input.targetDir, indexDir)
      const containing = candidates.filter(c => isInsideDir(targetCanonical, c.canonicalRoot))
      if (containing.length > 0) {
        const maxLen = Math.max(...containing.map(c => c.canonicalRoot.length))
        matchedCollections = containing.filter(c => c.canonicalRoot.length === maxLen)
      }
    }
    if (matchedCollections.length === 0) {
      throw new Error(
        `No matching collection found in ${indexPath} for indexEntryId="${wantedEntryId}" targetDir="${input.targetDir}"; refusing to ingest without ratcheting classification.`,
      )
    }
  }

  mkdirSync(input.targetDir, { recursive: true })
  const relOf = (abs: string): string => relative(indexDir, abs).replaceAll('\\', '/')
  const fileSources = readStringMap(indexDoc?.doc.fileSources)
  const ext = extname(sanitized)
  const stem = ext === '' ? sanitized : sanitized.slice(0, sanitized.length - ext.length)
  const baseRel = relOf(join(input.targetDir, sanitized))

  // BUG-658: never let a second source overwrite a first one just because both are called README.md.
  // A name is reused ONLY for the same document (identical bytes) or the SAME source's newer version.
  let finalRel = baseRel
  let deduped = false
  const baseAbs = join(input.targetDir, sanitized)
  if (existsSync(baseAbs)) {
    const existingHash = createHash('sha256').update(readFileSync(baseAbs)).digest('hex')
    const recordedSlug = fileSources[baseRel]
    if (existingHash === sourceHash) {
      deduped = true
      finalRel = baseRel
    } else if (recordedSlug !== undefined && recordedSlug === sourceSlug) {
      finalRel = baseRel
    } else {
      const qualifier = sourceSlug === '' || sourceSlug === stem.toLowerCase()
        ? sourceHash.slice(0, 6)
        : sourceSlug
      let candidate = `${stem}-${qualifier}${ext}`
      let ordinal = 2
      while (existsSync(join(input.targetDir, candidate))) {
        const candidateRel = relOf(join(input.targetDir, candidate))
        const hash = createHash('sha256').update(readFileSync(join(input.targetDir, candidate))).digest('hex')
        if (hash === sourceHash) {
          deduped = true
          break
        }
        if (fileSources[candidateRel] === sourceSlug) break
        candidate = `${stem}-${qualifier}-${String(ordinal)}${ext}`
        ordinal += 1
      }
      // BUG-689: `candidate` is a leaf name; the index-relative path keeps the collection
      // subdirectory (multi-collection `path: market`) so a collision does not escape to the root.
      finalRel = relOf(join(input.targetDir, candidate))
    }
  }

  // A hand-seeded older version (file on disk, no source record) is still an older version: archive
  // it so the new document supersedes rather than coexists. Recorded siblings are skipped — that is
  // exactly the "two different sources happened to share README.md" case.
  let stemSibling: string | undefined
  if (!deduped && finalRel === baseRel && !existsSync(join(input.targetDir, sanitized)) && input.supersedeStemSibling === true) {
    stemSibling = findSupersededKnowledgeFile(input.targetDir, sanitized)
  }

  const targetAbsPath = resolve(indexDir, finalRel)
  let archivedAbsPath: string | undefined
  let supersededRelPath: string | undefined
  if (stemSibling !== undefined && fileSources[relOf(join(input.targetDir, stemSibling))] === undefined) {
    const archiveDir = join(input.targetDir, '.archive')
    mkdirSync(archiveDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    archivedAbsPath = join(archiveDir, `${stamp}-${stemSibling}`)
    renameSync(join(input.targetDir, stemSibling), archivedAbsPath)
    supersededRelPath = stemSibling
  }
  if (!deduped && existsSync(targetAbsPath)) {
    const existingHash = createHash('sha256').update(readFileSync(targetAbsPath)).digest('hex')
    if (existingHash === sourceHash) {
      deduped = true
    } else {
      const archiveDir = join(input.targetDir, '.archive')
      mkdirSync(archiveDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
      archivedAbsPath = join(archiveDir, `${stamp}-${basename(targetAbsPath)}`)
      renameSync(targetAbsPath, archivedAbsPath)
      supersededRelPath = finalRel
    }
  }

  if (!deduped) {
    atomicWriteFileSync(targetAbsPath, sourceBytes)
  }

  const meta = input.indexMeta
  if (meta !== undefined) {
    const writeIndex = (yamlText: string): void => {
      atomicWriteFileSync(indexPath, yamlText)
    }
    if (indexDoc === undefined) {
      // BUG-688: never hand-concatenate YAML — a file name like "{q4-secret.md" produced an
      // unparseable index and silently downgraded confidentiality/trust on the next discovery.
      const newDoc: Record<string, unknown> = {
        id: meta.id,
        title: meta.title,
        description: meta.description,
        classification: meta.classification,
        trust: meta.trust,
      }
      if (meta.trust === 'external-untrusted') newDoc.untrustedFiles = [finalRel]
      if (sourceSlug !== '') newDoc.fileSources = { [finalRel]: sourceSlug }
      writeIndex(stringifyYaml(newDoc, { lineWidth: 0 }))
    } else {
      // Never silently downgrade a collection's classification (BUG-645). Trust is registered PER
      // DOCUMENT instead of ratcheted onto the collection (BUG-660): one external note must not
      // demote a curated handbook that happens to share the directory.
      const classRank: Record<string, number> = { public: 0, internal: 1, confidential: 2 }
      const doc = indexDoc.doc
      let changed = false
      const ratchetClassification = (entry: Record<string, unknown>): void => {
        const curCls = typeof entry.classification === 'string' ? entry.classification : 'internal'
        if ((classRank[meta.classification] ?? 0) > (classRank[curCls] ?? 1)) {
          entry.classification = meta.classification
          changed = true
        }
      }
      if (matchedCollections !== undefined) {
        // F4 / BUG-968: update EVERY matching entry (including duplicate canonical roots).
        for (const entry of matchedCollections) {
          ratchetClassification(entry.itemRec)
          if (meta.trust === 'external-untrusted') {
            // BUG-676: multi-collection indexes read `untrustedFiles` from the owning entry, relative
            // to that entry's collection root (not the index root).
            const ownerRelative = relative(entry.root, targetAbsPath).replaceAll('\\', '/')
            const existing = Array.isArray(entry.itemRec.untrustedFiles)
              ? entry.itemRec.untrustedFiles.filter((v): v is string => typeof v === 'string')
              : []
            if (!existing.includes(ownerRelative)) {
              entry.itemRec.untrustedFiles = [...existing, ownerRelative]
              changed = true
            }
          }
        }
      } else {
        ratchetClassification(doc)
        if (meta.trust === 'external-untrusted') {
          const ownerRelative = relative(indexDir, targetAbsPath).replaceAll('\\', '/')
          const existing = Array.isArray(doc.untrustedFiles)
            ? doc.untrustedFiles.filter((v): v is string => typeof v === 'string')
            : []
          if (!existing.includes(ownerRelative)) {
            doc.untrustedFiles = [...existing, ownerRelative]
            changed = true
          }
        }
      }
      // BUG-793: a byte-identical dedupe is NOT an ownership transfer. Writing fileSources here let
      // a second source steal the first source's registry entry, so the first source's next version
      // landed in a qualified duplicate instead of superseding its own file. A deduped file with
      // NO recorded owner may still record its first owner (e.g. a hand-seeded document).
      const recordedOwner = fileSources[finalRel]
      if (sourceSlug !== '' && recordedOwner !== sourceSlug && (!deduped || recordedOwner === undefined)) {
        doc.fileSources = { ...fileSources, [finalRel]: sourceSlug }
        changed = true
      }
      if (changed) writeIndex(stringifyYaml(doc, { lineWidth: 0 }))
    }
  }

  return {
    targetAbsPath,
    ...(archivedAbsPath !== undefined ? { archivedAbsPath } : {}),
    ...(supersededRelPath !== undefined ? { supersededRelPath } : {}),
    ...(deduped ? { deduped: true } : {}),
  }
}

export interface SeatArtifactSnapshot {
  readonly seatId: string
  readonly dirExisted: boolean
  readonly files: readonly { readonly relPath: string; readonly previous: string | undefined }[]
}

/** Stage `<cabinetHome>/advisors/<seatId>/*` inside SafeBoundaryFs, keeping prior bytes for rollback. */
export function stageSeatArtifacts(
  dataDir: string,
  seatId: string,
  files: Readonly<Record<string, string>>,
): SeatArtifactSnapshot {
  const advisorsParentRel = asRelativePath('advisors')
  const advisorRel = asRelativePath(`advisors/${seatId}`)
  if (advisorsParentRel.kind !== 'ok') throw new Error(advisorsParentRel.reason)
  if (advisorRel.kind !== 'ok') throw new Error(advisorRel.reason)
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? 'cabinet data directory unavailable')

  // Verify `advisors` and `advisors/<seatId>` are never symlinks or escapes before touching disk.
  const parentCheck = opened.value.list(advisorsParentRel.value)
  if (parentCheck.kind !== 'ok' && parentCheck.kind !== 'absent') {
    throw new Error(describeFailure(parentCheck) ?? 'advisors directory is not safely contained')
  }
  const listed = opened.value.list(advisorRel.value)
  if (listed.kind !== 'ok' && listed.kind !== 'absent') {
    throw new Error(describeFailure(listed) ?? `advisors/${seatId} is not safely contained`)
  }
  const dirExisted = listed.kind === 'ok'

  // Pre-validate every target entry before writing a single byte so partial failures are avoided.
  const planned: Array<{ readonly relPath: string; readonly content: string; readonly previous: string | undefined }> = []
  for (const [name, content] of Object.entries(files)) {
    const fileRel = asRelativePath(`advisors/${seatId}/${name}`)
    if (fileRel.kind !== 'ok') throw new Error(fileRel.reason)
    const prevRead = opened.value.readText(fileRel.value)
    if (prevRead.kind !== 'ok' && prevRead.kind !== 'absent') {
      throw new Error(describeFailure(prevRead) ?? `cannot inspect existing advisor file ${fileRel.value}`)
    }
    planned.push({ relPath: fileRel.value, content, previous: prevRead.kind === 'absent' ? undefined : prevRead.value })
  }

  const advisorDir = join(opened.value.root, advisorRel.value)
  const snapshots: Array<{ relPath: string; previous: string | undefined }> = []
  try {
    mkdirSync(advisorDir, { recursive: true })
    for (const entry of planned) {
      atomicWriteFileSync(join(opened.value.root, entry.relPath), entry.content)
      snapshots.push({ relPath: entry.relPath, previous: entry.previous })
    }
  } catch (err) {
    try {
      rollbackSeatArtifactsOnDisk(dataDir, { seatId, dirExisted, files: snapshots })
    } catch {
      // Preserve primary staging error
    }
    throw err
  }
  return { seatId, dirExisted, files: snapshots }
}

/** Roll back staged advisor files via SafeBoundaryFs without following symlinks outside `<cabinetHome>`. */
export function rollbackSeatArtifactsOnDisk(dataDir: string, snapshot: SeatArtifactSnapshot): void {
  const opened = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? 'cabinet data directory unavailable')
  for (const file of snapshot.files) {
    const rel = asRelativePath(file.relPath)
    if (rel.kind !== 'ok') continue
    if (file.previous === undefined) {
      opened.value.remove(rel.value)
    } else {
      const checked = opened.value.resolveRegularFile(rel.value)
      if (checked.kind !== 'ok' && checked.kind !== 'absent') {
        throw new Error(describeFailure(checked) ?? `refusing unsafe rollback write to ${file.relPath}`)
      }
      atomicWriteFileSync(join(opened.value.root, rel.value), file.previous)
    }
  }
  if (!snapshot.dirExisted) {
    const advisorRel = asRelativePath(`advisors/${snapshot.seatId}`)
    if (advisorRel.kind === 'ok') opened.value.removeTree(advisorRel.value)
  }
}

function relativeToBoundaryRoot(logicalRoot: string, realRoot: string, absPath: string): string {
  const resolved = resolve(absPath)
  const fromReal = relative(realRoot, resolved).replaceAll('\\', '/')
  if (fromReal !== '' && !fromReal.startsWith('..') && !isAbsolute(fromReal)) return fromReal
  return relative(resolve(logicalRoot), resolved).replaceAll('\\', '/')
}

/** Best-effort fenced rollback of a newly staged knowledge file and its archived predecessor. */
export function rollbackIngestedKnowledgeFile(input: {
  readonly targetDir: string
  readonly writtenAbsPath?: string
  readonly archivedAbsPath?: string
  readonly supersededFileName?: string
}): void {
  const opened = SafeBoundaryFs.open({ root: input.targetDir, label: 'knowledge target directory' })
  if (opened.kind !== 'ok') return
  const rootReal = opened.value.root
  if (input.writtenAbsPath !== undefined) {
    const relWritten = relativeToBoundaryRoot(input.targetDir, rootReal, input.writtenAbsPath)
    const branded = asRelativePath(relWritten)
    if (branded.kind === 'ok') opened.value.remove(branded.value)
  }
  if (input.archivedAbsPath !== undefined && input.supersededFileName !== undefined) {
    const relArchived = relativeToBoundaryRoot(input.targetDir, rootReal, input.archivedAbsPath)
    const archivedBranded = asRelativePath(relArchived)
    const restoreBranded = asRelativePath(basename(input.supersededFileName))
    if (archivedBranded.kind === 'ok' && restoreBranded.kind === 'ok') {
      const src = opened.value.resolveRegularFile(archivedBranded.value)
      const dst = opened.value.resolveRegularFile(restoreBranded.value)
      if (src.kind === 'ok' && dst.kind === 'absent') {
        try {
          renameSync(src.value, join(rootReal, restoreBranded.value))
        } catch {
          // Best-effort restoration before rethrowing primary persistence error
        }
      }
    }
  }
}

/**
 * Copy regular files from an old desk directory into a new desk directory without following symlinks
 * or recursing into a nested target (BUG-713).
 */
export function migrateDeskContents(
  oldDeskDir: string,
  newDeskDir: string,
): { readonly migratedFiles: number; readonly skippedConflicts: number } {
  const sourceRoot = resolveCanonicalSync(oldDeskDir, oldDeskDir)
  const targetRoot = resolveCanonicalSync(newDeskDir, newDeskDir)
  if (sourceRoot === targetRoot || !existsSync(sourceRoot)) return { migratedFiles: 0, skippedConflicts: 0 }
  let migratedFiles = 0
  let skippedConflicts = 0
  const fold = (value: string): string =>
    process.platform === 'darwin' || process.platform === 'win32' ? value.toLowerCase() : value
  const targetInsideSource = isInsideDir(fold(targetRoot), fold(sourceRoot))
  const walk = (rel: string): void => {
    const src = join(sourceRoot, rel)
    const dst = join(targetRoot, rel)
    if (targetInsideSource && isInsideDir(fold(src), fold(targetRoot))) return
    let stat: ReturnType<typeof lstatSync>
    try { stat = lstatSync(src) } catch { skippedConflicts += 1; return }
    if (stat.isSymbolicLink()) { skippedConflicts += 1; return }
    // BUG-1038: the destination tree may pre-date the move and contain symlinks. `mkdirSync` and
    // `copyFileSync` follow them, so a pre-existing `newDesk/deliverables -> outside` link would
    // write confidential deliverables outside the desk. lstat (not existsSync) the destination
    // before every write: any existing symlink/non-directory destination is a skipped conflict.
    const dstStat = lstatSync(dst, { throwIfNoEntry: false })
    if (stat.isDirectory()) {
      if (dstStat !== undefined && (dstStat.isSymbolicLink() || !dstStat.isDirectory())) {
        skippedConflicts += 1
        return
      }
      let entries: string[]
      try { entries = readdirSync(src) } catch { skippedConflicts += 1; return }
      mkdirSync(dst, { recursive: true })
      for (const name of entries) walk(rel === '' ? name : join(rel, name))
      return
    }
    if (!stat.isFile()) { skippedConflicts += 1; return }
    if (dstStat !== undefined) { skippedConflicts += 1; return }
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
    migratedFiles += 1
  }
  for (const name of readdirSync(sourceRoot)) {
    if (name === '.cabinet-desk') continue
    walk(name)
  }
  return { migratedFiles, skippedConflicts }
}
