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
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isInsideDir, resolveCanonicalSync } from 'cabinet-core'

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
      if (lexicalPath !== root && !lexicalPath.startsWith(`${root}${sep}`)) continue
      let cur = root
      for (const seg of relative(root, lexicalPath).split(sep)) {
        if (seg === '' || seg === '.') continue
        cur = join(cur, seg)
        if (lstatSync(cur, { throwIfNoEntry: false })?.isSymbolicLink() === true) return cur
      }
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

function normalizeReceiptDir(dir: string): string {
  return dir.replaceAll('\\', '/').replace(/^\.\/+/u, '').replace(/\/+$/u, '')
}

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function loadReceiptsMap(dataDir: string): Record<string, HostVerificationReceipt> {
  const path = receiptsLedgerPath(dataDir)
  if (!existsSync(path)) return {}
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return raw as Record<string, HostVerificationReceipt>
  } catch {
    return {}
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
  const ledger = loadReceiptsMap(dataDir)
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
    .sort((a, b) => (b[1].verifiedAt ?? '').localeCompare(a[1].verifiedAt ?? ''))
    .slice(0, RECEIPTS_MAX_ENTRIES)
  const bounded = Object.fromEntries(entries)

  const path = receiptsLedgerPath(dataDir)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(bounded, null, 2)}\n`, 'utf8')
  renameSync(tmp, path)
}

/** Read a host-owned receipt for `dir` ONLY when its SHA-256 matches the verified file's current text byte-for-byte. */
export function readMatchingHostVerificationReceipt(
  dataDir: string,
  dir: string,
  currentDocumentTexts: string | readonly string[],
  readVerifiedFile?: (fileName: string) => string | undefined,
): HostVerificationReceipt | undefined {
  const key = normalizeReceiptDir(dir)
  if (key === '') return undefined
  const ledger = loadReceiptsMap(dataDir)
  const entry = ledger[key]
  if (entry === undefined || !Array.isArray(entry.rows) || entry.rows.length === 0) return undefined
  if (entry.fileName !== undefined && readVerifiedFile !== undefined) {
    const exactText = readVerifiedFile(entry.fileName)
    if (exactText !== undefined) {
      return entry.contentSha256 === sha256Text(exactText) ? entry : undefined
    }
  }
  const candidates = typeof currentDocumentTexts === 'string' ? [currentDocumentTexts] : currentDocumentTexts
  return candidates.some(text => entry.contentSha256 === sha256Text(text)) ? entry : undefined
}
