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
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { isInsideDir, resolveCanonicalSync } from '../core/index.ts'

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
    .sort((a, b) => b[1].verifiedAt.localeCompare(a[1].verifiedAt))
    .slice(0, RECEIPTS_MAX_ENTRIES)
  const bounded = Object.fromEntries(entries)

  const path = receiptsLedgerPath(dataDir)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(bounded, null, 2)}\n`, 'utf8')
  renameSync(tmp, path)
  verificationReceiptsEpoch += 1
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

export interface IngestKnowledgeFileInput {
  readonly sourceCanonicalPath: string
  readonly targetDir: string
  readonly fileName: string
  readonly supersedeFileName?: string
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
}

/**
 * Copy a verified regular file into a cabinet knowledge directory via host-fs-gateway (Gate 2),
 * optionally archiving a superseded older version into `.archive/` (dot-prefixed so FTS5 skips it)
 * and seeding `index.yaml` when absent.
 */
export function ingestFileIntoKnowledgeDir(input: IngestKnowledgeFileInput): IngestKnowledgeFileResult {
  const safeBase = input.fileName.replace(/[/\\:\0]/gu, '_').replace(/^\.+/u, '').trim()
  if (safeBase === '' || safeBase === 'index.yaml') {
    throw new Error(`Invalid knowledge target filename: "${input.fileName}"`)
  }
  const srcStat = lstatSync(input.sourceCanonicalPath)
  if (srcStat.isSymbolicLink() || !srcStat.isFile()) {
    throw new Error(`Refusing non-regular source file: ${input.sourceCanonicalPath}`)
  }

  mkdirSync(input.targetDir, { recursive: true })
  let archivedAbsPath: string | undefined
  if (input.supersedeFileName !== undefined && input.supersedeFileName !== '') {
    const oldAbs = join(input.targetDir, input.supersedeFileName)
    if (existsSync(oldAbs)) {
      const archiveDir = join(input.targetDir, '.archive')
      mkdirSync(archiveDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
      archivedAbsPath = join(archiveDir, `${stamp}-${input.supersedeFileName}`)
      renameSync(oldAbs, archivedAbsPath)
    }
  }

  const uniqueSuffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
  const targetAbsPath = join(input.targetDir, safeBase)
  const tmpPath = `${targetAbsPath}.${uniqueSuffix}.tmp`
  try {
    copyFileSync(input.sourceCanonicalPath, tmpPath)
    renameSync(tmpPath, targetAbsPath)
  } catch (err) {
    try { rmSync(tmpPath, { force: true }) } catch { /* ignore cleanup */ }
    throw err
  }

  const meta = input.indexMeta
  if (meta !== undefined) {
    const indexPath = join(input.targetDir, 'index.yaml')
    if (!existsSync(indexPath)) {
      const yaml = [
        `id: ${meta.id}`,
        `title: ${JSON.stringify(meta.title)}`,
        `description: ${JSON.stringify(meta.description)}`,
        `classification: ${meta.classification}`,
        `trust: ${meta.trust}`,
        '',
      ].join('\n')
      const idxTmp = `${indexPath}.${uniqueSuffix}.tmp`
      try {
        writeFileSync(idxTmp, yaml, 'utf8')
        renameSync(idxTmp, indexPath)
      } catch (err) {
        try { rmSync(idxTmp, { force: true }) } catch { /* ignore cleanup */ }
        throw err
      }
    } else {
      // Never silently downgrade a collection's classification OR launder external-untrusted back to curated (BUG-645).
      const classRank: Record<string, number> = { public: 0, internal: 1, confidential: 2 }
      const trustRank: Record<string, number> = { curated: 0, 'external-untrusted': 1 }
      const current = readFileSync(indexPath, 'utf8')
      let nextYaml: string | undefined
      const ratchetEntry = (entry: Record<string, unknown>): boolean => {
        let entryChanged = false
        const curCls = typeof entry.classification === 'string' ? entry.classification : 'internal'
        if ((classRank[meta.classification] ?? 0) > (classRank[curCls] ?? 1)) {
          entry.classification = meta.classification
          entryChanged = true
        }
        const curTrust = typeof entry.trust === 'string' ? entry.trust : 'curated'
        if ((trustRank[meta.trust] ?? 0) > (trustRank[curTrust] ?? 0)) {
          entry.trust = meta.trust
          entryChanged = true
        }
        return entryChanged
      }
      try {
        const parsed: unknown = parseYaml(current)
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const doc = parsed as Record<string, unknown>
          let changed = false
          if (Array.isArray(doc.collections)) {
            for (const item of doc.collections) {
              if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
              const itemRec = item as Record<string, unknown>
              const itemPath = typeof itemRec.path === 'string' ? itemRec.path.trim() : '.'
              if (itemPath === '.' || itemPath === './') {
                if (ratchetEntry(itemRec)) changed = true
              }
            }
          } else {
            changed = ratchetEntry(doc)
          }
          if (changed) nextYaml = stringifyYaml(doc, { lineWidth: 0 })
        }
      } catch {
        let fallbackNext = current
        let changed = false
        const currentClass = /^classification:\s*(public|internal|confidential)\s*$/mu.exec(fallbackNext)?.[1] ?? 'internal'
        if ((classRank[meta.classification] ?? 0) > (classRank[currentClass] ?? 1)) {
          const classRe = /^classification:\s*(?:public|internal|confidential)\s*$/mu
          fallbackNext = classRe.test(fallbackNext)
            ? fallbackNext.replace(classRe, `classification: ${meta.classification}`)
            : `${fallbackNext.trimEnd()}\nclassification: ${meta.classification}\n`
          changed = true
        }
        const currentTrust = /^trust:\s*(curated|external-untrusted)\s*$/mu.exec(fallbackNext)?.[1] ?? 'curated'
        if ((trustRank[meta.trust] ?? 0) > (trustRank[currentTrust] ?? 0)) {
          const trustRe = /^trust:\s*(?:curated|external-untrusted)\s*$/mu
          fallbackNext = trustRe.test(fallbackNext)
            ? fallbackNext.replace(trustRe, `trust: ${meta.trust}`)
            : `${fallbackNext.trimEnd()}\ntrust: ${meta.trust}\n`
          changed = true
        }
        if (changed) nextYaml = fallbackNext
      }
      if (nextYaml !== undefined) {
        const idxTmp = `${indexPath}.${uniqueSuffix}.tmp`
        try { writeFileSync(idxTmp, nextYaml, 'utf8'); renameSync(idxTmp, indexPath) }
        catch (err) { try { rmSync(idxTmp, { force: true }) } catch { /* ignore cleanup */ }; throw err }
      }
    }
  }

  return {
    targetAbsPath,
    ...(archivedAbsPath !== undefined ? { archivedAbsPath } : {}),
  }
}
