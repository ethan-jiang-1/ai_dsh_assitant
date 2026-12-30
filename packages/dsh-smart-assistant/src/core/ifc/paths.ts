/**
 * Synchronous canonical path resolution & tool argument path extraction for Lite-IFC hard guards.
 *
 * Uses `realpathSync.native` walking up to the deepest existing ancestor so symlinks pointing
 * outside allowed roots are ALWAYS caught synchronously before tool execution or approval prompts.
 *
 * @module src/core/ifc/paths
 */
import { lstatSync, readlinkSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'

function splitPathSegments(rest: string): string[] {
  const pattern = sep === '\\' ? /[/\\]+/u : /\/+/u
  return rest.split(pattern)
}

function walkPhysical(
  inputPath: string,
  baseDir: string,
  symlinkDepth = 0,
): { readonly base: string; readonly missing: readonly string[] } {
  let current: string
  let missing: string[]
  let rest: string

  if (isAbsolute(inputPath)) {
    const rootPart = parse(inputPath).root
    try {
      current = realpathSync.native(rootPart)
    } catch {
      current = rootPart
    }
    missing = []
    rest = inputPath.slice(rootPart.length)
  } else {
    const absBase = isAbsolute(baseDir) ? baseDir : resolve(baseDir)
    const baseWalk = walkPhysical(absBase, '/', symlinkDepth)
    current = baseWalk.base
    missing = [...baseWalk.missing]
    rest = inputPath
  }

  for (const seg of splitPathSegments(rest)) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (missing.length > 0) {
        missing.pop()
      } else {
        const parent = dirname(current)
        try {
          current = realpathSync.native(parent)
        } catch {
          current = parent
        }
      }
      continue
    }
    if (missing.length > 0) {
      missing.push(seg)
      continue
    }
    const candidate = join(current, seg)
    try {
      current = realpathSync.native(candidate)
    } catch {
      if (symlinkDepth < 40) {
        let linkInfo
        try {
          linkInfo = lstatSync(candidate, { throwIfNoEntry: false })
        } catch {
          linkInfo = undefined
        }
        if (linkInfo?.isSymbolicLink()) {
          try {
            const target = readlinkSync(candidate)
            const resolvedLink = walkPhysical(target, current, symlinkDepth + 1)
            current = resolvedLink.base
            missing = [...resolvedLink.missing]
            continue
          } catch {
            // Unreadable symlink falls through to missing segment handling.
          }
        }
      }
      missing.push(seg)
    }
  }

  return { base: current, missing }
}

/**
 * Resolve `inputPath` (relative to `baseDir` if not absolute) to a canonical filesystem path
 * synchronously. Walks segment-by-segment from left to right and resolves symlinks via
 * `realpathSync.native` (and `readlinkSync` for dangling symlinks) BEFORE folding `..`,
 * matching POSIX kernel traversal so `<symlink>/../<secret>` can never collapse lexically.
 */
export function resolveCanonicalSync(inputPath: string, baseDir: string): string {
  const { base, missing } = walkPhysical(inputPath, baseDir)
  return missing.length === 0 ? base : join(base, ...missing)
}

/**
 * Expand a leading `~` / `~/` against the host user home. Mirrors the upstream
 * `@deepseek-ai/dsh-fs-local` `expandHomePrefix` seam so guard fences, taint tracking and
 * `WriteApprover` judge the physical path the fs tool will actually touch (BUG-671).
 *
 * @param inputPath - Caller-supplied path (trimmed internally by canonical `core/safety/paths.ts`).
 * @param userHome - Host user home directory.
 * @returns The path with a leading `~` expanded, or the original string.
 */
export { expandTildePath } from '../safety/paths.ts'

/**
 * Return the first symlink segment strictly below `rootCanonical` that a caller path traverses.
 *
 * Handles host path aliases (e.g. macOS `/var` -> `/private/var`) by walking either the lexical
 * spelling that starts with the canonical root or the suffix after a prefix whose canonical form
 * equals the root. Without the alias handling `relative(root, path)` starts with `..` and the
 * segment walk was skipped (BUG-694).
 *
 * @param rootCanonical - Canonical (realpath) allowed root.
 * @param candidatePath - Caller-supplied target (relative to `cwd` or absolute).
 * @param cwd - Session working directory for resolving relative candidates.
 * @returns The symlink path segment, or undefined when no segment below the root is a symlink.
 */
export function findSymlinkBelowRoot(
  rootCanonical: string,
  candidatePath: string,
  cwd: string,
): string | undefined {
  // Walk the RAW spelling segment by segment: `path.resolve()` folds `<symlink>/..` lexically and
  // erases the symlink segment before any lstat sees it (B2-P2-2), so the `..` is applied only after
  // the segment it follows has been judged. Both the caller spelling and the canonical target are
  // walked, matching the host-alias handling (`/var` vs `/private/var`, BUG-694).
  const walk = (rawPath: string): string | undefined => {
    const { root } = parse(rawPath)
    const segments = splitPathSegments(rawPath.slice(root.length)).filter(s => s !== '' && s !== '.')
    let cur = root
    let belowRoot = resolveCanonicalSync(cur, root) === rootCanonical
    for (const segment of segments) {
      if (segment === '..') {
        cur = dirname(cur)
        belowRoot = resolveCanonicalSync(cur, root) === rootCanonical
        continue
      }
      const next = join(cur, segment)
      if (belowRoot && lstatSync(next, { throwIfNoEntry: false })?.isSymbolicLink() === true) return next
      cur = next
      if (!belowRoot) belowRoot = resolveCanonicalSync(cur, root) === rootCanonical
    }
    return undefined
  }
  const rawCandidate = isAbsolute(candidatePath) ? candidatePath : `${cwd}${sep}${candidatePath}`
  return walk(rawCandidate) ?? walk(resolveCanonicalSync(candidatePath, cwd))
}

/** True when `canonicalTarget` equals or resides strictly inside `canonicalRoot`. */
export function isInsideDir(canonicalTarget: string, canonicalRoot: string): boolean {
  const root = canonicalRoot.endsWith(sep) && canonicalRoot.length > 1
    ? canonicalRoot.slice(0, -1)
    : canonicalRoot
  return canonicalTarget === root || canonicalTarget.startsWith(`${root}${sep}`)
}

/** Credential-bearing entries directly under the user home that no seat may read or mount. */
export const SENSITIVE_USER_ENTRIES: ReadonlyArray<{ readonly rel: string; readonly label: string }> = [
  { rel: '.ssh', label: '~/.ssh credentials directory' },
  { rel: '.aws', label: '~/.aws credentials directory' },
  { rel: '.gnupg', label: '~/.gnupg credentials directory' },
  { rel: '.netrc', label: '~/.netrc credentials file' },
  { rel: '.npmrc', label: '~/.npmrc token file' },
  { rel: '.pypirc', label: '~/.pypirc token file' },
  { rel: join('.config', 'gh'), label: '~/.config/gh GitHub CLI token directory' },
  { rel: join('.docker', 'config.json'), label: '~/.docker/config.json registry credentials' },
]

/**
 * Credential names that make ANY path containing them a credential path, whatever the user home is.
 * Used where a knowledge-collection whitelist would otherwise open a path by containment alone
 * (BUG-652: a mount root `fake-home` made `fake-home/.ssh/notes.txt` readable).
 */
export const CREDENTIAL_PATH_SEGMENTS: readonly string[] = [
  '.ssh', '.aws', '.gnupg', '.netrc', '.npmrc', '.pypirc',
]

/**
 * Name the credential segment a path traverses, if any.
 * @param canonicalPath - Path to inspect (case-folded comparison on case-insensitive volumes).
 * @returns The offending segment, or `undefined` for ordinary paths.
 */
export function credentialSegmentOf(canonicalPath: string): string | undefined {
  const folded = normalizeForCompare(canonicalPath)
  for (const segment of folded.split(/[/\\]/u)) {
    if (segment !== '' && CREDENTIAL_PATH_SEGMENTS.includes(segment)) return segment
  }
  return undefined
}

/** Absolute roots of the host operating system; no external data directory may root here (BUG-652). */
const RESERVED_SYSTEM_ROOTS: readonly string[] = [
  '/etc', '/private/etc', '/usr', '/bin', '/sbin', '/lib', '/System', '/Library',
  '/dev', '/proc', '/sys', '/boot', '/root',
]

/** Absolute boundaries an external data root is validated against. */
export interface ExternalRootBoundaries {
  readonly userHome?: string
  readonly dshHome?: string
  readonly dataDir?: string
  readonly packageDir?: string
}

function normalizeForCompare(value: string): string {
  const resolved = resolve(value)
  return process.platform === 'darwin' || process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** Canonicalize an absolute path without assuming it (or any ancestor) already exists. */
function canonicalForBoundary(value: string): string {
  const abs = resolve(value)
  return resolveCanonicalSync(abs, parse(abs).root)
}

/** Match a canonical path against a reserved operating-system tree (equal or any descendant). */
export function reservedSystemRootOf(canonicalPath: string): string | undefined {
  const normalized = normalizeForCompare(canonicalPath)
  for (const root of RESERVED_SYSTEM_ROOTS) {
    const normalizedRoot = normalizeForCompare(root)
    if (normalized === normalizedRoot || normalized.startsWith(`${normalizedRoot}/`) || normalized.startsWith(`${normalizedRoot}\\`)) {
      return root
    }
  }
  return undefined
}

/**
 * Reject high-sensitivity system or cabinet directories as `authorizedDirs` / mount roots (BUG-360, BUG-652).
 * @param resolvedPath - Absolute root to inspect (symlinks already resolved by the caller where possible).
 * @param boundaries - Host identities a root may never equal or cover.
 * @returns A human-readable refusal reason, or `undefined` when the root is admissible.
 */
export function isForbiddenAuthorizedDir(
  resolvedPath: string,
  boundaries?: ExternalRootBoundaries,
): string | undefined {
  // B2-P1-2: judge the REAL path. The boundaries themselves may be spelled through a host alias
  // (`/var` vs `/private/var`) or a symlinked `DSH_HOME`, so both sides are canonicalized before
  // the cover/containment comparisons; otherwise the same root passed twice under two spellings
  // is "outside" on one side and admitted.
  const clean = canonicalForBoundary(resolvedPath)
  const { root } = parse(clean)
  if (clean === root) return `filesystem root "${clean}" cannot be added to authorizedDirs`
  const reservedRoot = reservedSystemRootOf(clean)
  if (reservedRoot !== undefined) {
    return `operating-system root "${reservedRoot}" (or a descendant) cannot be added to authorizedDirs`
  }
  const userHome = boundaries?.userHome === undefined ? undefined : canonicalForBoundary(boundaries.userHome)
  const dshHome = boundaries?.dshHome === undefined ? undefined : canonicalForBoundary(boundaries.dshHome)
  const dataDir = boundaries?.dataDir === undefined ? undefined : canonicalForBoundary(boundaries.dataDir)
  const cleanNorm = normalizeForCompare(clean)
  const covers = (candidate: string, protectedDir: string): boolean => {
    const c = normalizeForCompare(candidate)
    const p = normalizeForCompare(protectedDir)
    return c === p || p.startsWith(`${c}/`) || p.startsWith(`${c}\\`)
  }
  const insideOrEqual = (candidate: string, protectedDir: string): boolean => {
    const c = normalizeForCompare(candidate)
    const p = normalizeForCompare(protectedDir)
    return c === p || c.startsWith(`${p}/`) || c.startsWith(`${p}\\`)
  }
  if (userHome !== undefined && covers(cleanNorm, userHome)) {
    return `userHome or its ancestor "${clean}" cannot be added to authorizedDirs`
  }
  if (dshHome !== undefined) {
    if (covers(cleanNorm, dshHome)) return `dshHome or its ancestor "${clean}" cannot be added to authorizedDirs`
    const sessionsDir = canonicalForBoundary(join(dshHome, 'sessions'))
    if (insideOrEqual(cleanNorm, sessionsDir) || covers(cleanNorm, sessionsDir)) {
      return `DSH sessions directory "${clean}" cannot be added to authorizedDirs`
    }
    // BUG-666: `<dshHome>/sessions` was the only sub-tree named here, so a knowledge mount (or an
    // authorized dir) on `<dshHome>/attachments` or `<dshHome>/agents` was ADMITTED — and a seat then
    // read another session's pasted file through the collection whitelist. Nothing under the DSH home
    // is principal data: the cabinet data directory is the single exception.
    const insideCabinetData = dataDir !== undefined && insideOrEqual(cleanNorm, dataDir)
    if (insideOrEqual(cleanNorm, dshHome) && !insideCabinetData) {
      return `"${clean}" is inside <dshHome> but outside the cabinet data directory; host runtime state cannot be a data root`
    }
  }
  if (dataDir !== undefined) {
    if (covers(cleanNorm, dataDir)) return `cabinet dataDir "${clean}" cannot be added to authorizedDirs`
    const confidentialVault = canonicalForBoundary(join(dataDir, 'shared', 'confidential'))
    if (insideOrEqual(cleanNorm, confidentialVault) || covers(cleanNorm, confidentialVault)) {
      return `confidential vault "${clean}" cannot be added to authorizedDirs`
    }
    const dreamDir = canonicalForBoundary(join(dataDir, 'shared', 'dream'))
    if (insideOrEqual(cleanNorm, dreamDir) || covers(cleanNorm, dreamDir)) {
      return `DREAM control-plane directory "${clean}" cannot be added to authorizedDirs`
    }
    // BUG-678 + BUG-895: reject both containing AND nested paths inside protected cabinet trees
    // (`advisors/`, `audit/`). Note: `shared/knowledge/` mount aliases remain permitted per BUG-782/783
    // and are read-only fenced by `isReservedKnowledgeDir` plus monotonic floor merging.
    const auditDir = canonicalForBoundary(join(dataDir, 'audit'))
    if (insideOrEqual(cleanNorm, auditDir) || covers(cleanNorm, auditDir)) {
      return `cabinet audit log directory "${clean}" cannot be added to authorizedDirs`
    }
    const advisorsDir = canonicalForBoundary(join(dataDir, 'advisors'))
    if (insideOrEqual(cleanNorm, advisorsDir) || covers(cleanNorm, advisorsDir)) {
      return `cabinet advisors directory "${clean}" cannot be added to authorizedDirs`
    }
  }
  return undefined
}

/**
 * Validate an external read-only data root (a `knowledge` collection with `scope: mount`, or an
 * `authorizedDirs` candidate) against every host boundary in one place.
 *
 * Closes BUG-652: the mount branch of `validateKnowledgeCollection` only checked "expands to an
 * absolute path", so `~`, `<userHome>`, `~/.ssh`, `<dshHome>` and `/etc` were all admissible roots,
 * and `kb_search` (collection-driven, no per-path fence) then read host files directly.
 *
 * @param candidate - Absolute (or `~`-expanded) root declared by a seat or pack.
 * @param boundaries - Host identities the root may never cover or reside in.
 * @returns A human-readable refusal reason, or `undefined` when the root is admissible.
 */
export function assertAllowedExternalRoot(
  candidate: string,
  boundaries?: ExternalRootBoundaries,
): string | undefined {
  if (!isAbsolute(candidate)) return `path "${candidate}" must be absolute`
  const clean = resolve(candidate)
  // Callers that cannot supply a home still get the credential fence: default it to the real one so
  // a `~/.ssh` mount is never admissible, whatever the caller knew.
  const scoped: ExternalRootBoundaries = boundaries?.userHome !== undefined
    ? boundaries
    : { ...boundaries, userHome: homedir() }
  const forbidden = isForbiddenAuthorizedDir(clean, scoped)
  if (forbidden !== undefined) return forbidden
  const canonical = resolveCanonicalSync(clean, clean)
  if (scoped.userHome !== undefined) {
    const userHomeCanonical = canonicalForBoundary(scoped.userHome)
    const normalized = normalizeForCompare(canonical)
    for (const entry of SENSITIVE_USER_ENTRIES) {
      const sensitive = canonicalForBoundary(join(userHomeCanonical, entry.rel))
      const normalizedSensitive = normalizeForCompare(sensitive)
      if (normalized === normalizedSensitive || normalized.startsWith(`${normalizedSensitive}/`)) {
        return `credential path ${entry.label} cannot be mounted as a data root`
      }
    }
  }
  // Credential directories are refused by NAME as well, so an unknown user home (a test fixture, a
  // mounted volume, another account) cannot smuggle `/.ssh` in as a data root.
  const credentialSegment = credentialSegmentOf(canonical)
  if (credentialSegment !== undefined) {
    return `credential directory "${credentialSegment}" cannot be mounted as a data root`
  }
  const reservedRoot = reservedSystemRootOf(canonical)
  if (reservedRoot !== undefined) {
    return `operating-system root "${reservedRoot}" (or a descendant) cannot be mounted as a data root`
  }
  const link = lstatSync(clean, { throwIfNoEntry: false })
  if (link?.isSymbolicLink()) return `symbolic link "${clean}" cannot be mounted as a data root`
  if (link !== undefined && !link.isDirectory()) return `path "${clean}" is not a directory`
  // A symlinked ANCESTOR can still land the root inside a protected tree; re-check the real path.
  if (canonical !== clean) {
    const canonicalForbidden = isForbiddenAuthorizedDir(canonical, scoped)
    if (canonicalForbidden !== undefined) return canonicalForbidden
    const canonicalReservedRoot = reservedSystemRootOf(canonical)
    if (canonicalReservedRoot !== undefined) {
      return `operating-system root "${canonicalReservedRoot}" (or a descendant) cannot be mounted as a data root`
    }
    if (scoped.userHome !== undefined) {
      const userHomeCanonical = canonicalForBoundary(scoped.userHome)
      const normalizedCanonical = normalizeForCompare(canonical)
      for (const entry of SENSITIVE_USER_ENTRIES) {
        const sensitive = canonicalForBoundary(join(userHomeCanonical, entry.rel))
        const normalizedSensitive = normalizeForCompare(sensitive)
        if (normalizedCanonical === normalizedSensitive
          || normalizedCanonical.startsWith(`${normalizedSensitive}/`)) {
          return `credential path ${entry.label} cannot be mounted as a data root`
        }
      }
    }
    if (statSync(canonical, { throwIfNoEntry: false }) === undefined) {
      return `path "${clean}" cannot be resolved to an existing directory`
    }
  }
  return undefined
}

const SINGLE_PATH_KEYS = [
  'file_path',
  'filePath',
  'path',
  'dir',
  'directory',
  'cwd',
  'cd',
  'target',
  'source',
  'sourcePath',
  'destination',
  'deliverable_dir',
  'deliverableDir',
  'workspace',
] as const

const ARRAY_PATH_KEYS = ['paths', 'files', 'file_paths', 'filePaths', 'contextFiles', 'attachments'] as const
/** `[container, field]` pairs whose field names a path (BUG-139: `present`/`cabinet_calc` shapes). */
const NESTED_PATH_KEYS: ReadonlyArray<readonly [string, string]> = [['figures', 'script'], ['totals', 'script'], ['checks', 'script'], ['source_fingerprints', 'path']] as const

const PATH_DEFAULTING_TOOLS = new Set([
  'read',
  'read_image',
  'write',
  'edit',
  'glob',
  'grep',
  'present',
  'read_document',
  'verify_deliverable',
  'cabinet_calc',
])

const APPLY_PATCH_BEGIN = '*** Begin Patch'
const APPLY_PATCH_END = '*** End Patch'
/** Path-bearing patch headers mirrored from DSH's fs-patch parser (BUG-824). */
const APPLY_PATCH_PATH_PREFIXES = ['*** Add File: ', '*** Delete File: ', '*** Update File: ', '*** Move to: '] as const
const APPLY_PATCH_HEREDOC_OPENERS: ReadonlySet<string> = new Set(['<<EOF', "<<'EOF'", '<<"EOF"'])

/** Result of scanning an `apply_patch` input for every target path it can touch. */
export interface ApplyPatchPathScan {
  /** Paths named by every Add/Update/Delete/Move header, in source order. */
  readonly paths: readonly string[]
  /** Set when the patch text cannot be safely scanned — callers must fail closed. */
  readonly malformed?: string
}

/**
 * Scan the free-form `apply_patch` `input` text for every path it names (BUG-824).
 *
 * `apply_patch` carries all of its targets inside the `input` string rather than a JSON path key,
 * so the key-based extractor saw nothing and the whole path-fence loop was skipped. This mirrors
 * the header grammar of DSH's fs-patch parser (`*** Add/Update/Delete File:`, `*** Move to:` and
 * the optional `<<EOF` heredoc wrapper) closely enough that any header the real parser recognises
 * is fenced here too. A patch whose boundaries are missing is reported `malformed` so the guard
 * can fail closed instead of silently letting an unparseable payload through.
 *
 * @param input - Raw `apply_patch` `input` argument.
 * @returns Scanned target paths and an optional malformed reason.
 */
export function isSensitiveEnvBasename(foldedBase: string): boolean {
  if (foldedBase === '.env.example' || foldedBase === '.env.sample' || foldedBase === '.env.template') return false
  return foldedBase === '.env' || foldedBase.startsWith('.env.') || foldedBase.endsWith('.env')
}

export function scanApplyPatchPaths(input: unknown): ApplyPatchPathScan {
  if (typeof input !== 'string' || input.trim() === '') {
    return { paths: [], malformed: 'apply_patch 的 input 必须是非空的补丁文本' }
  }
  let lines = input.trim().split(/\r?\n/u)
  const first = lines[0] ?? ''
  const last = lines[lines.length - 1] ?? ''
  if (lines.length >= 4 && APPLY_PATCH_HEREDOC_OPENERS.has(first) && last.endsWith('EOF')) {
    lines = lines.slice(1, -1)
  }
  if (lines.length < 2
    || (lines[0] ?? '').trim() !== APPLY_PATCH_BEGIN
    || (lines[lines.length - 1] ?? '').trim() !== APPLY_PATCH_END) {
    return { paths: [], malformed: '补丁文本必须以 *** Begin Patch 开始、以 *** End Patch 结束' }
  }
  const paths: string[] = []
  for (let i = 1; i < lines.length - 1; i += 1) {
    const line = (lines[i] ?? '').trimStart()
    for (const prefix of APPLY_PATCH_PATH_PREFIXES) {
      if (!line.startsWith(prefix)) continue
      const path = line.slice(prefix.length).trim()
      if (path === '') return { paths, malformed: `补丁头 "${prefix.trim()}" 缺少目标路径` }
      paths.push(path)
      break
    }
  }
  return { paths }
}

/**
 * Extract all path-like arguments from a tool call.
 * When a path-bearing tool omits its path argument (e.g. `grep({ pattern: 'secret' })` or
 * `glob({ pattern: '*' })`), defaults to `[sessionCwd]` so omitted paths can never slip past fences.
 */
export function extractToolPathArgs(
  toolName: string,
  args: Record<string, unknown>,
  sessionCwd: string,
): readonly string[] {
  const found: string[] = []
  for (const key of SINGLE_PATH_KEYS) {
    const val = args[key]
    if (typeof val === 'string' && val.trim() !== '') {
      found.push(val.trim())
    }
  }
  for (const key of ARRAY_PATH_KEYS) {
    const val = args[key]
    if (!Array.isArray(val)) continue
    for (const item of val) {
      if (typeof item === 'string' && item.trim() !== '') { found.push(item.trim()); continue }
      // `present` passes `{ path, description }` objects; a string-only reader was blind to them
      // (BUG-139), so the hard guard never saw the real target.
      if (item !== null && typeof item === 'object') {
        for (const nested of ['path', 'file_path', 'filePath', 'dir', 'directory'] as const) {
          const value = (item as Record<string, unknown>)[nested]
          if (typeof value === 'string' && value.trim() !== '') { found.push(value.trim()); break }
        }
      }
    }
  }
  for (const [key, inner] of NESTED_PATH_KEYS) {
    const val = args[key]
    if (!Array.isArray(val)) continue
    for (const item of val) {
      if (item === null || typeof item !== 'object') continue
      const value = (item as Record<string, unknown>)[inner]
      if (typeof value === 'string' && value.trim() !== '') found.push(value.trim())
    }
  }
  if (found.length === 0 && PATH_DEFAULTING_TOOLS.has(toolName)) {
    found.push(sessionCwd)
  }
  // BUG-824: `apply_patch` hides its targets in the free-form `input` patch text. Mirror the
  // patch headers into the same fence-target list as `edit { file_path }`.
  if (toolName === 'apply_patch') {
    for (const path of scanApplyPatchPaths(args.input).paths) {
      if (!found.includes(path)) found.push(path)
    }
  }
  return found
}

/**
 * POSIX-style absolute path. Deliberately includes double-slash spellings: Node fs collapses
 * `//x` to `/x` on POSIX, so excluding them let unkeyed MCP path arguments skip every fence
 * (BUG-672).
 */
const ABSOLUTE_POSIX_RE = /^\//u
/** Windows drive-rooted path (`C:\x` / `C:/x`). */
const ABSOLUTE_WIN_RE = /^[A-Za-z]:[\\/]/u
/** Home-rooted path (`~`, `~/x`, `~\x`). */
const TILDE_PREFIX_RE = /^~($|[\\/])/u

/**
 * True when a bare string is unambiguously a filesystem location rather than a business value.
 *
 * Used only on the **unkeyed** axis (BUG-663): an MCP server decides its own argument names, so the
 * server side must not depend on knowing them. The predicate is intentionally narrow — absolute
 * paths, home-rooted paths, explicit `./` and `..` traversals — so ordinary payloads such as a deal
 * id (`D-99`), a scheme (`crm://deals/1`) or a relative API route (`graphql`) stay business data.
 *
 * @param value - Candidate argument value.
 * @returns True when the value should be fenced as a local filesystem path.
 */
const CABINET_RELATIVE_PATH_PREFIX_RE = new RegExp(
  '(?:^|[\\\\/])(?:shared[\\\\/](?:confidential|dream|knowledge)(?:[\\\\/]|$)'
  + '|shared[\\\\/]commitments\\.md$'
  + '|shared[\\\\/].+\\.json$'
  + '|(?:advisors|audit|confidential|dream|sessions|skills)[\\\\/])',
  'iu',
)
const CABINET_RELATIVE_CONTROL_FILE_RE = new RegExp(
  '(?:^|[\\\\/])(?:cabinet\\.yaml|pack\\.yaml|seat\\.yaml|tool-policies\\.yaml|\\.pack-lock\\.json'
  + '|\\.credentials[^\\\\/]*|dispatches\\.json|session-taint\\.json|conflicts\\.json'
  + '|matters\\.json|routines\\.json|growth-proposals\\.json|growth-telemetry\\.json'
  + '|user\\.md|memory\\.md|soul\\.md)$',
  'iu',
)

export function looksLikeLocalPath(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return false
  if (ABSOLUTE_POSIX_RE.test(trimmed) || ABSOLUTE_WIN_RE.test(trimmed)) return true
  if (TILDE_PREFIX_RE.test(trimmed)) return true
  if (trimmed.startsWith('./') || trimmed.startsWith('.\\')) return true
  const segments = trimmed.split(/[\\/]+/u)
  if (segments.some(segment => segment === '..')) return true
  // BUG-893: bare relative sensitive paths (`.env`, `.ssh/id_rsa`, `shared/confidential/x`, `cabinet.yaml`,
  // `confidential/board.txt`, `chief/seat.yaml`) must also be fenced when passed via an unkeyed MCP parameter name.
  if (segments.some(segment => CREDENTIAL_PATH_SEGMENTS.includes(segment.toLowerCase()))) return true
  const leaf = (segments[segments.length - 1] ?? '').toLowerCase()
  if (isSensitiveEnvBasename(leaf)) return true
  // BUG-1075: `shared//commitments.md` and `shared/./commitments.md` resolve to the same file as
  // `shared/commitments.md`. Normalize separator runs and `.` segments before the cabinet regexes
  // so a spelling variant cannot skip the relative-path fence.
  const normalized = normalizeRelativePathSpelling(trimmed)
  if (CABINET_RELATIVE_PATH_PREFIX_RE.test(normalized) || CABINET_RELATIVE_CONTROL_FILE_RE.test(normalized)) return true
  return false
}

/** Collapse separator runs and `/./` segments for relative-path shape matching (BUG-1075). */
function normalizeRelativePathSpelling(value: string): string {
  return value
    .replace(/[\\/]+/gu, '/')
    .replace(/(?:\/\.)+(?=\/|$)/gu, '')
}

/**
 * Collect path-looking argument VALUES from an MCP tool call, whatever their key is named
 * (BUG-663).
 *
 * `mcp__<server>__<action>` schemas belong to a companion plugin, so the guard cannot know the
 * parameter names it must fence. Key-based extraction therefore fails open the moment a server
 * uses `target_file` / `filename` / `file` / `dir_path` / `items[].path` instead of `path`: with no
 * extracted path, every path fence (5a credentials, 5a-2 control plane, 5b upload, 5c external
 * read, 5d write) is skipped entirely. This value-driven pass restores the invariant "an
 * unclassifiable argument is treated as a path", the same fail-closed rule BUG-655 applied to the
 * write-verb axis.
 *
 * @param args - Raw tool arguments.
 * @returns Trimmed candidate values, de-duplicated, in first-seen order.
 */
export function extractUnkeyedPathCandidates(args: Record<string, unknown>): readonly string[] {
  return scanUnkeyedPathCandidates(args).values
}

/** Node budget for argument-value walks: exhausted → truncated (callers fail closed). */
export const ARG_WALK_NODE_BUDGET = 20_000

export interface ArgValueScan {
  readonly values: readonly string[]
  readonly truncated: boolean
}

/**
 * Value-driven unkeyed-path scan (BUG-663) with a node budget instead of a recursion depth cap
 * (BUG-743): an argument value nested deeper than 4 levels used to be skipped silently, so the
 * same `~/.ssh/id_rsa` passed shallow (DENIED) and deep (ALLOWED). A truncated walk is reported
 * to the caller so the guard can refuse instead of silently missing the value.
 */
export function scanUnkeyedPathCandidates(
  args: Record<string, unknown>,
  nodeBudget = ARG_WALK_NODE_BUDGET,
): ArgValueScan {
  const out: string[] = []
  const seen = new Set<string>()
  const queue: unknown[] = [args]
  let visited = 0
  let truncated = false
  for (let i = 0; i < queue.length; i += 1) {
    visited += 1
    if (visited > nodeBudget) { truncated = true; break }
    const node = queue[i]
    if (typeof node === 'string') {
      const trimmed = node.trim()
      if (trimmed !== '' && !seen.has(trimmed) && looksLikeLocalPath(trimmed)) {
        seen.add(trimmed)
        out.push(trimmed)
      }
      continue
    }
    if (Array.isArray(node)) {
      for (const item of node) queue.push(item)
      continue
    }
    if (node !== null && typeof node === 'object') {
      // BUG-1025: a map keyed by path (`{ files: { '<secret>': 'preview' } }`) names a file just as
      // much as a value does. Enqueue BOTH so a keyed map cannot bypass the path fences.
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        queue.push(key)
        queue.push(value)
      }
    }
  }
  return { values: out, truncated }
}

/**
 * Code points a URL parser or browser handler ignores but a naive prefix test does not (SSOT
 * shared by `paths.ts`, `ssrf.ts`, `guard.ts`, and `ifc-hooks.ts`).
 */
export const URL_INVISIBLE_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\u2060\uFEFF]/gu

/**
 * True when a bare argument value is a protocol-relative URL that WHATWG resolves to a host.
 *
 * BUG-960's hand-written authority regex only accepted dotted ASCII hosts, one `@`, and `[/?#]`
 * after the host — so IDN / fullwidth / percent-encoded / underscore hosts, empty userinfo and
 * backslash variants fell through to "not a URL" and skipped SSRF entirely (BUG-1024). Parsing the
 * value the same way the URL consumer will is the only faithful test; the trailing-host rules
 * (single-label hosts, `.local`, loopback, private IPs) stay in `checkWebUrlSsrfSync`.
 */
export function isProtocolRelativeUrl(value: string): boolean {
  const cleaned = value.replace(URL_INVISIBLE_CHARS_RE, '').trim()
  if (!cleaned.startsWith('//')) return false
  try {
    return new URL(`https:${cleaned}`).hostname !== ''
  } catch {
    return false
  }
}

const URL_KEYS = new Set([
  'url', 'uri', 'href', 'startUrl', 'targetUrl', 'target', 'pageUrl', 'link', 'src', 'address', 'endpoint', 'navigationUrl',
])
const EMBEDDED_SCHEME_RE = new RegExp(
  '^(?:file|view-source|javascript|data|vbscript|about|https?|wss?|s?ftp|ftps|gophers?|dict|ldaps?):',
  'iu',
)

/** Result of extracting values for declarative ToolPolicy `pathArgs` keys (shared by guard & taint). */
export interface DeclaredPathArgsScan {
  readonly values: readonly string[]
  readonly error?: string
}

/**
 * Extract trimmed local path strings for every declared ToolPolicy `pathArgs` key/dot-path.
 * Shared between `guard.ts` and `host/ifc-hooks.ts` (`markPathReadTaint`) so guard fences and
 * read-taint propagation never diverge on custom MCP argument names:
 * - Always `.trim()`s extracted strings (blocks leading-space bypass of `isAbsolute`/`~`/`..`).
 * - Traverses arrays of objects along intermediate dot-path segments (e.g. `items.path`) under a
 *   bounded node budget.
 * - Fails closed (`error` set) when an intermediate segment is a non-object primitive, a leaf holds
 *   a non-string/non-array value, or the node budget is exhausted.
 */
export function extractDeclaredPathArgs(
  args: Record<string, unknown>,
  declaredKeys: readonly string[] | undefined,
  nodeBudget = ARG_WALK_NODE_BUDGET,
): DeclaredPathArgsScan {
  if (declaredKeys === undefined || declaredKeys.length === 0) return { values: [] }
  const out: string[] = []
  const seen = new Set<string>()
  let visited = 0

  const pushTrimmed = (raw: string): void => {
    const trimmed = raw.trim()
    if (trimmed !== '' && !seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }

  const walk = (
    current: unknown,
    segments: readonly string[],
    idx: number,
    fullKey: string,
  ): string | undefined => {
    visited += 1
    if (visited > nodeBudget) {
      return `声明的路径参数 "${fullKey}" 嵌套节点超出预算，无法完成路径围栏检查（fail-closed）`
    }
    if (current === null || current === undefined) return undefined
    if (idx === segments.length) {
      if (typeof current === 'string') {
        pushTrimmed(current)
        return undefined
      }
      if (Array.isArray(current)) {
        for (const elem of current) {
          if (typeof elem === 'string') {
            pushTrimmed(elem)
          } else if (elem !== null && elem !== undefined) {
            return `声明的路径参数 "${fullKey}" 含非字符串元素，无法完成路径围栏检查（fail-closed）`
          }
        }
        return undefined
      }
      return `声明的路径参数 "${fullKey}" 不是字符串或字符串数组，无法完成路径围栏检查（fail-closed）`
    }
    if (Array.isArray(current)) {
      for (const elem of current) {
        const err = walk(elem, segments, idx, fullKey)
        if (err !== undefined) return err
      }
      return undefined
    }
    if (typeof current !== 'object') {
      return `声明的路径参数 "${fullKey}" 中间段为非对象标量，无法完成路径围栏检查（fail-closed）`
    }
    const rec = current as Record<string, unknown>
    const seg = segments[idx]
    if (seg === undefined || !Object.prototype.hasOwnProperty.call(rec, seg)) return undefined
    return walk(rec[seg], segments, idx + 1, fullKey)
  }

  for (const declaredKey of declaredKeys) {
    const err = walk(args, declaredKey.split('.'), 0, declaredKey)
    if (err !== undefined) return { values: out, error: err }
  }
  return { values: out }
}

/** Extract URL-like arguments (direct keys plus nested URL-schemed strings, BUG-351). */
export function extractUrlArgs(args: Record<string, unknown>): readonly string[] {
  return scanUrlArgs(args).values
}

/**
 * URL-like argument scan with a node budget instead of a depth cap (BUG-744): a URL nested
 * deeper than 5 levels used to be skipped silently (bypassing SSRF / confidentialRead outbound
 * checks). `truncated` lets the guard fail closed when the budget is exhausted.
 */
export function scanUrlArgs(
  args: Record<string, unknown>,
  nodeBudget = ARG_WALK_NODE_BUDGET,
): ArgValueScan {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (value: string): void => {
    const trimmed = value.trim()
    if (trimmed !== '' && !seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  const queue: Array<{ readonly node: unknown; readonly inUrlKey: boolean }> = [{ node: args, inUrlKey: false }]
  let visited = 0
  let truncated = false
  for (let i = 0; i < queue.length; i += 1) {
    visited += 1
    if (visited > nodeBudget) { truncated = true; break }
    const entry = queue[i]
    if (entry === undefined) continue
    const { node, inUrlKey } = entry
    if (node === null || node === undefined) continue
    if (typeof node === 'string') {
      const normalized = node.replace(URL_INVISIBLE_CHARS_RE, '').trim()
      if (inUrlKey || EMBEDDED_SCHEME_RE.test(normalized) || isProtocolRelativeUrl(normalized)) {
        push(node)
      }
      continue
    }
    if (Array.isArray(node)) {
      for (const item of node) queue.push({ node: item, inUrlKey })
      continue
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        // BUG-1025: a URL used as a map key (`{ urls: { 'https://127.0.0.1/': 'desc' } }`) must be
        // scanned like the same URL in a value position.
        queue.push({ node: k, inUrlKey })
        queue.push({ node: v, inUrlKey: URL_KEYS.has(k) })
      }
    }
  }
  return { values: out, truncated }
}
