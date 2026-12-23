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
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { atomicWriteFileSync, findSupersededKnowledgeFile, findSymlinkBelowRoot, isInsideDir, normalizeSafeRelativeSubpath, resolveCanonicalSync, slugifyIngestSource } from '../core/index.ts'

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

  const inputSymlink = findSymlinkSegment(lexicalInput)
  if (inputSymlink !== undefined) {
    return {
      ok: false,
      filePath: canonicalFile,
      summary: 'Symlinked deliverable target refused',
      issue: `Refusing symlinked deliverable file: ${inputSymlink}`,
    }
  }

  const requestedDir = lstatSync(lexicalInput, { throwIfNoEntry: false })?.isDirectory() === true
  const lexicalTarget = requestedDir ? join(lexicalInput, 'README.md') : lexicalInput
  const targetSymlink = findSymlinkSegment(lexicalTarget)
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
export function appendQuarantineDrafts(dataDir: string, seatId: string, lines: readonly string[]): void {
  if (lines.length === 0) return
  const draftPath = join(dataDir, 'advisors', seatId, 'pending-drafts.md')
  mkdirSync(dirname(draftPath), { recursive: true })
  try {
    if (statSync(draftPath).size > 256 * 1024) {
      const tail = readFileSync(draftPath, 'utf8').slice(-128 * 1024)
      writeFileSync(draftPath, tail, 'utf8')
    }
  } catch { /* missing file */ }
  appendFileSync(draftPath, `${lines.join('\n')}\n`, 'utf8')
}

// --- Host-owned verification receipt ledger (physically outside `<deskDir>`) ---

export interface HostVerificationRow {
  readonly label: string
  readonly value: string
  readonly ok: true
}

export interface HostVerificationReceipt {
  readonly dir: string
  readonly fileName?: string
  readonly contentSha256: string
  readonly verifiedAt: string
  readonly seatId: string
  readonly header: string
  readonly rows: readonly HostVerificationRow[]
}

const RECEIPTS_MAX_ENTRIES = 200

function receiptsLedgerPath(dataDir: string): string {
  return join(dataDir, 'shared', 'verification-receipts.json')
}

let verificationReceiptsEpoch = 0

/**
 * Return a cheap cache-invalidation signature combining the in-process receipt write epoch with
 * `<cabinetHome>/shared/verification-receipts.json` `mtimeMs` and byte size (BUG-647).
 * @param dataDir - Cabinet home directory (`<cabinetHome>`).
 * @returns Opaque monotonic signature string for deliverable listing cache checks.
 */
export function getVerificationReceiptsSignature(dataDir: string): string {
  const path = receiptsLedgerPath(dataDir)
  try {
    const st = statSync(path)
    return `${String(verificationReceiptsEpoch)}:${String(st.mtimeMs)}:${String(st.size)}`
  } catch {
    return `${String(verificationReceiptsEpoch)}:missing`
  }
}

function normalizeReceiptDir(dir: string): string {
  return dir.replaceAll('\\', '/').replace(/^\.\/+/u, '').replace(/\/+$/u, '')
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

type ReceiptsLoadResult =
  | { readonly kind: 'absent' }
  | { readonly kind: 'ok'; readonly map: Record<string, HostVerificationReceipt> }
  | { readonly kind: 'corrupt'; readonly reason: string }

function loadReceiptsMap(dataDir: string): ReceiptsLoadResult {
  const path = receiptsLedgerPath(dataDir)
  let parentStat: ReturnType<typeof lstatSync>
  try {
    parentStat = lstatSync(dirname(path), { throwIfNoEntry: false })
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
  if (parentStat?.isSymbolicLink() === true) {
    return { kind: 'corrupt', reason: 'verification-receipts.json parent directory is a symbolic link' }
  }
  let fileStat: ReturnType<typeof lstatSync>
  try {
    fileStat = lstatSync(path, { throwIfNoEntry: false })
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
  if (fileStat === undefined) return { kind: 'absent' }
  if (fileStat.isSymbolicLink()) {
    return { kind: 'corrupt', reason: 'verification-receipts.json is a symbolic link' }
  }
  if (!fileStat.isFile()) {
    return { kind: 'corrupt', reason: 'verification-receipts.json is not a regular file' }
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
    const raw = JSON.parse(rawText) as unknown
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { kind: 'corrupt', reason: 'verification-receipts.json must be a JSON object' }
    }
    return { kind: 'ok', map: raw as Record<string, HostVerificationReceipt> }
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Persist a host-owned verification receipt in `<cabinetHome>/shared/verification-receipts.json`
 * (outside `<deskDir>`, unreachable by seat writes). Any subsequent edit to the deliverable text
 * changes `contentSha256` and automatically invalidates the receipt.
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
  },
): void {
  const deskCanonical = resolveCanonicalSync(deskDir, '/')
  const targetDirCanonical = dirname(resolvedTargetFile)
  if (!isInsideDir(targetDirCanonical, deskCanonical)) return
  const relDir = normalizeReceiptDir(relative(deskCanonical, targetDirCanonical))
  if (relDir === '' || relDir.startsWith('..')) return

  const fileName = normalizeReceiptDir(relative(targetDirCanonical, resolvedTargetFile))
  const loaded = loadReceiptsMap(dataDir)
  if (loaded.kind === 'corrupt') {
    throw new Error(
      `verification-receipts.json is corrupt (${loaded.reason}); refusing to overwrite historical receipts until repaired.`,
    )
  }
  const ledger: Record<string, HostVerificationReceipt> = loaded.kind === 'ok' ? { ...loaded.map } : {}
  ledger[relDir] = {
    dir: relDir,
    ...(fileName !== '' && !fileName.startsWith('..') ? { fileName } : {}),
    contentSha256: sha256Text(input.documentText),
    verifiedAt: new Date().toISOString(),
    seatId: input.seatId,
    header: input.header,
    rows: input.rows,
  }
  const entries = Object.entries(ledger)
    .sort((a, b) => b[1].verifiedAt.localeCompare(a[1].verifiedAt))
    .slice(0, RECEIPTS_MAX_ENTRIES)
  const bounded = Object.fromEntries(entries)

  const path = receiptsLedgerPath(dataDir)
  atomicWriteFileSync(path, `${JSON.stringify(bounded, null, 2)}\n`)
  verificationReceiptsEpoch += 1
}

/** Read a host-owned receipt for `dir` ONLY when its SHA-256 matches the verified file's current text byte-for-byte. */
export function readMatchingHostVerificationReceipt(
  dataDir: string,
  dir: string,
  currentDocumentTexts: string | readonly string[],
  readVerifiedFile?: (fileName: string) => string | undefined,
  activeFileName?: string,
): HostVerificationReceipt | undefined {
  const key = normalizeReceiptDir(dir)
  if (key === '') return undefined
  const loaded = loadReceiptsMap(dataDir)
  if (loaded.kind !== 'ok') return undefined
  const entry = loaded.map[key]
  if (entry === undefined || !Array.isArray(entry.rows) || entry.rows.length === 0) return undefined
  // BUG-909: never stamp a receipt recorded for README.md onto a different file (e.g. appendix-draft.md)
  // in the same deliverable directory.
  if (entry.fileName !== undefined && activeFileName !== undefined) {
    const normEntry = entry.fileName.replaceAll('\\', '/').replace(/^\.\/+/, '')
    const normActive = activeFileName.replaceAll('\\', '/').replace(/^\.\/+/, '')
    if (normEntry !== normActive) return undefined
  }
  if (entry.fileName !== undefined && readVerifiedFile !== undefined) {
    const exactText = readVerifiedFile(entry.fileName)
    if (exactText !== undefined) {
      return entry.contentSha256 === sha256Text(exactText) ? entry : undefined
    }
  }
  const candidates = typeof currentDocumentTexts === 'string' ? [currentDocumentTexts] : currentDocumentTexts
  return candidates.some(text => entry.contentSha256 === sha256Text(text)) ? entry : undefined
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
  const sourceHash = createHash('sha256').update(readFileSync(input.sourceCanonicalPath)).digest('hex')
  const sourceSlug = slugifyIngestSource(
    input.sourceCoordinate ?? input.sourceRef ?? input.sourceCanonicalPath,
    basename(input.sourceCanonicalPath),
    input.sourceAnchor,
  )

  // Read the owning index ONCE: it carries both the per-file trust registry and the source registry.
  const indexRead = readIndexDocument(indexPath)
  if (indexRead.kind === 'corrupt') {
    // BUG-742: a present-but-unparseable index.yaml is fail-closed (confidential + external-untrusted
    // when discovered). Never treat it as "absent" and overwrite it with a fresh permissive index.
    throw new Error(`Knowledge index.yaml is corrupt (${indexPath}); refusing to ingest until the index is repaired.`)
  }
  const indexDoc = indexRead.kind === 'ok' ? indexRead : undefined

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
    const uniqueSuffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
    const tmpPath = `${targetAbsPath}.${uniqueSuffix}.tmp`
    try {
      copyFileSync(input.sourceCanonicalPath, tmpPath)
      renameSync(tmpPath, targetAbsPath)
    } catch (err) {
      try { rmSync(tmpPath, { force: true }) } catch { /* ignore cleanup */ }
      throw err
    }
  }

  const meta = input.indexMeta
  if (meta !== undefined) {
    const uniqueSuffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
    const writeIndex = (yamlText: string): void => {
      const idxTmp = `${indexPath}.${uniqueSuffix}.tmp`
      try { writeFileSync(idxTmp, yamlText, 'utf8'); renameSync(idxTmp, indexPath) }
      catch (err) { try { rmSync(idxTmp, { force: true }) } catch { /* ignore cleanup */ }; throw err }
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
