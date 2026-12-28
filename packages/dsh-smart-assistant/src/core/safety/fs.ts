/**
 * Bounded filesystem owner: every read and write under a confined root goes through this class.
 *
 * Three invariants:
 * 1. The boundary is resolved via `realpathSync`, not string-matched; symlinks are refused.
 * 2. Every write is atomic (`atomicWriteFile` unique sibling temp + fsync + rename).
 * 3. Every failure is a typed {@link ReadResult} value, never an uncaught exception.
 *
 * @module src/core/safety/fs
 */

import { createHash } from 'node:crypto'
import {
  appendFileSync, closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync,
  rmdirSync, rmSync, statSync, watch, type FSWatcher,
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { atomicWriteFile, atomicWriteFileSync, quarantineCorruptFile } from './atomic-write.ts'
import {
  ABSENT,
  describeFailure,
  escaped,
  ok,
  unreadable,
  type CorruptResult,
  type EscapedResult,
  type ReadResult,
  type UnreadableResult,
} from './result.ts'
import { parseJson, parseYamlDocument, isUnknownArray, type ShapeGuard } from './parse.ts'
import { asRelativePath, type RelativePath } from './paths.ts'

/** A directory watcher handle returned by {@link SafeBoundaryFs.watchDirectory}. */
export type BoundaryWatcher = FSWatcher

/** Options for one bounded filesystem instance. */
export interface BoundaryOptions {
  /** Absolute path of the root directory. */
  readonly root: string
  /** Human-readable name of the boundary for refusal messages. */
  readonly label: string
}

/** Metadata for a regular, non-symlink file inside a boundary root. */
export interface BoundedFileStat {
  readonly size: number
  readonly mtimeMs: number
  readonly birthtimeMs: number
  readonly mode: number
}

/** Non-following classification of one directory entry. */
export type BoundaryEntryKind = 'file' | 'directory' | 'symlink' | 'other'

/** One direct child of a bounded directory, described via lstat (symlinks are never followed). */
export interface BoundaryDirEntry {
  readonly name: string
  readonly kind: BoundaryEntryKind
  readonly size: number
  readonly mtimeMs: number
  readonly birthtimeMs: number
  readonly mode: number
}

/** Options for {@link SafeBoundaryFs.walkFiles}. */
export interface BoundaryWalkOptions {
  readonly maxDepth?: number
  readonly sortEntries?: boolean
  readonly shouldStop?: () => boolean
  readonly skipHidden?: boolean
  readonly onFile: (path: RelativePath, name: string, stat: BoundedFileStat) => void
}

/** A bounded filesystem root. Construct with {@link SafeBoundaryFs.open}. */
export class SafeBoundaryFs {
  private readonly rootReal: string
  private readonly label: string

  private constructor(rootReal: string, label: string) {
    this.rootReal = rootReal
    this.label = label
  }

  /** Open an existing directory as a resolved bounded root. */
  static open(options: BoundaryOptions): ReadResult<SafeBoundaryFs> {
    if (!isAbsolute(options.root)) return unreadable(`the ${options.label} root must be an absolute path, got ${options.root}`)
    try {
      if (!statSync(options.root).isDirectory()) return unreadable(`the ${options.label} root is not a directory: ${options.root}`)
      return ok(new SafeBoundaryFs(realpathSync(options.root), options.label))
    } catch (error) {
      return unreadable(`the ${options.label} root cannot be resolved: ${reasonOf(error)}`)
    }
  }

  /** The canonical resolved root path. */
  get root(): string {
    return this.rootReal
  }

  /** Verify a path inside the root is a non-symlink regular file and return its canonical absolute path. */
  resolveRegularFile(path: RelativePath): ReadResult<string> {
    const inside = this.resolveInside(path)
    if (inside.kind !== 'ok') return inside
    const target = inside.value
    let info
    try {
      info = lstatSync(target, { throwIfNoEntry: false })
    } catch (error) {
      return unreadable(reasonOf(error))
    }
    if (info === undefined) return ABSENT
    if (info.isSymbolicLink()) return this.escapedBy(path, 'the final path segment is a symbolic link')
    if (!info.isFile()) return unreadable(`${path} is not a regular file`)
    return ok(target)
  }

  /** Stat a regular file inside the root; symlinks and non-files are typed failures, never followed. */
  statRegularFile(path: RelativePath): ReadResult<BoundedFileStat> {
    const resolved = this.resolveRegularFile(path)
    if (resolved.kind !== 'ok') return resolved
    try {
      const info = lstatSync(resolved.value)
      if (info.isSymbolicLink()) return this.escapedBy(path, 'the final path segment is a symbolic link')
      if (!info.isFile()) return unreadable(`${path} is not a regular file`)
      return ok({ size: info.size, mtimeMs: info.mtimeMs, birthtimeMs: info.birthtimeMs, mode: info.mode & 0o777 })
    } catch (error) {
      return unreadable(`cannot stat ${path}: ${reasonOf(error)}`)
    }
  }

  /**
   * List direct children of a directory (the boundary root when `path` is omitted) with non-following
   * type and metadata. The order is the filesystem's; callers sort when order matters.
   */
  listEntries(path?: RelativePath): ReadResult<readonly BoundaryDirEntry[]> {
    if (path === undefined) return this.listEntriesAt(this.rootReal, '.')
    const target = this.statEntryNoFollow(path, 'the directory is a symbolic link')
    if (target.kind !== 'ok') return target
    if (target.value === undefined) return ABSENT
    try {
      const info = lstatSync(target.value)
      if (info.isSymbolicLink()) return this.escapedBy(path, 'the directory is a symbolic link')
      if (!info.isDirectory()) return unreadable(`${path} is not a directory`)
    } catch (error) {
      return unreadable(`cannot stat ${path}: ${reasonOf(error)}`)
    }
    return this.listEntriesAt(target.value, path)
  }

  private listEntriesAt(absDir: string, label: string): ReadResult<readonly BoundaryDirEntry[]> {
    let dirents
    try {
      dirents = readdirSync(absDir, { withFileTypes: true })
    } catch (error) {
      return unreadable(`cannot list ${label}: ${reasonOf(error)}`)
    }
    const out: BoundaryDirEntry[] = []
    for (const dirent of dirents) {
      let info: ReturnType<typeof lstatSync>
      try {
        info = lstatSync(join(absDir, dirent.name))
      } catch (error) {
        return unreadable(`cannot stat ${label === '.' ? dirent.name : `${label}/${dirent.name}`}: ${reasonOf(error)}`)
      }
      out.push({
        name: dirent.name,
        kind: info.isSymbolicLink() ? 'symlink' : info.isDirectory() ? 'directory' : info.isFile() ? 'file' : 'other',
        size: info.size,
        mtimeMs: info.mtimeMs,
        birthtimeMs: info.birthtimeMs,
        mode: info.mode & 0o777,
      })
    }
    return ok(out)
  }

  /** Depth-first walk of regular files below the boundary root; symlinks are skipped, never followed. */
  walkFiles(options: BoundaryWalkOptions): void {
    const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY
    const walk = (rel: RelativePath | undefined, depth: number): void => {
      if (depth > maxDepth || options.shouldStop?.() === true) return
      const listed = rel === undefined ? this.listEntries() : this.listEntries(rel)
      if (listed.kind !== 'ok') return
      const entries = options.sortEntries === true
        ? [...listed.value].sort((a, b) => a.name.localeCompare(b.name))
        : listed.value
      for (const entry of entries) {
        if (options.shouldStop?.() === true) return
        if (options.skipHidden === true && entry.name.startsWith('.')) continue
        if (entry.kind !== 'file' && entry.kind !== 'directory') continue
        const child = asRelativePath(rel === undefined ? entry.name : `${rel}/${entry.name}`)
        if (child.kind !== 'ok') continue
        if (entry.kind === 'directory') {
          walk(child.value, depth + 1)
        } else {
          options.onFile(child.value, entry.name, {
            size: entry.size,
            mtimeMs: entry.mtimeMs,
            birthtimeMs: entry.birthtimeMs,
            mode: entry.mode,
          })
        }
      }
    }
    walk(undefined, 0)
  }

  /** Non-following stat of one entry inside the root; a final symlink is reported, never followed. */
  statEntry(path: RelativePath): ReadResult<BoundaryDirEntry> {
    const slash = path.lastIndexOf('/')
    const name = slash === -1 ? path : path.slice(slash + 1)
    let parentAbs = this.rootReal
    if (slash !== -1) {
      const parentRel = asRelativePath(path.slice(0, slash))
      if (parentRel.kind !== 'ok') return parentRel
      const parent = this.resolveInside(parentRel.value)
      if (parent.kind !== 'ok') return parent
      parentAbs = parent.value
    }
    let info: ReturnType<typeof lstatSync>
    try {
      info = lstatSync(join(parentAbs, name), { throwIfNoEntry: false })
    } catch (error) {
      return unreadable(`cannot stat ${path}: ${reasonOf(error)}`)
    }
    if (info === undefined) return ABSENT
    return ok({
      name,
      kind: info.isSymbolicLink() ? 'symlink' : info.isDirectory() ? 'directory' : info.isFile() ? 'file' : 'other',
      size: info.size,
      mtimeMs: info.mtimeMs,
      birthtimeMs: info.birthtimeMs,
      mode: info.mode & 0o777,
    })
  }

  /**
   * Resolve a relative path inside the root without following any symlink segment. Unlike
   * {@link resolveRegularFile}, missing tail segments are allowed because callers may create them.
   */
  resolveContainedPath(path: RelativePath): ReadResult<string> {
    let walked = this.rootReal
    for (const segment of path.split('/')) {
      walked = join(walked, segment)
      let info: ReturnType<typeof lstatSync>
      try {
        info = lstatSync(walked, { throwIfNoEntry: false })
      } catch (error) {
        return unreadable(`cannot inspect ${path}: ${reasonOf(error)}`)
      }
      if (info === undefined) break
      if (info.isSymbolicLink()) return this.escapedBy(path, 'a path segment is a symbolic link')
    }
    return ok(join(this.rootReal, path))
  }

  /** Read a regular file's raw bytes; `maxBytes` refuses files that are larger or grow past the cap. */
  readBytes(path: RelativePath, options?: { readonly maxBytes?: number }): ReadResult<Buffer> {
    const resolved = this.resolveRegularFile(path)
    if (resolved.kind !== 'ok') return resolved
    const maxBytes = options?.maxBytes
    try {
      if (maxBytes !== undefined && lstatSync(resolved.value).size > maxBytes) {
        return unreadable(`${path} exceeds the ${String(maxBytes)} byte read limit`)
      }
      const chunks: Buffer[] = []
      const fd = openSync(resolved.value, 'r')
      let total = 0
      try {
        const buffer = Buffer.allocUnsafe(64 * 1024)
        for (;;) {
          const size = readSync(fd, buffer, 0, buffer.length, null)
          if (size === 0) break
          total += size
          if (maxBytes !== undefined && total > maxBytes) {
            return unreadable(`${path} grew beyond the ${String(maxBytes)} byte read limit`)
          }
          chunks.push(Buffer.from(buffer.subarray(0, size)))
        }
      } finally {
        closeSync(fd)
      }
      return ok(Buffer.concat(chunks, total))
    } catch (error) {
      return unreadable(reasonOf(error))
    }
  }

  /** Read a UTF-8 regular file asynchronously (optional AbortSignal for caller cancellation). */
  async readTextAsync(path: RelativePath, options?: { readonly signal?: AbortSignal }): Promise<ReadResult<string>> {
    const resolved = this.resolveRegularFile(path)
    if (resolved.kind !== 'ok') return resolved
    try {
      return ok(await readFile(resolved.value, { encoding: 'utf8', signal: options?.signal }))
    } catch (error) {
      return unreadable(reasonOf(error))
    }
  }

  /** Read a UTF-8 regular file inside the root. */
  readText(path: RelativePath): ReadResult<string> {
    const resolved = this.resolveRegularFile(path)
    if (resolved.kind !== 'ok') return resolved
    try {
      return ok(readFileSync(resolved.value, 'utf8'))
    } catch (error) {
      return unreadable(reasonOf(error))
    }
  }

  /** Read and parse a JSON file. */
  readJson<T>(path: RelativePath, guard: ShapeGuard<T>): ReadResult<T> {
    const text = this.readText(path)
    if (text.kind !== 'ok') return text
    return parseJson(text.value, guard)
  }

  /** Read and parse a single-document YAML file. */
  readYaml<T>(path: RelativePath, guard: ShapeGuard<T>): ReadResult<T> {
    const text = this.readText(path)
    if (text.kind !== 'ok') return text
    return parseYamlDocument(text.value, guard)
  }

  private prepareWriteTarget(path: RelativePath): ReadResult<string> {
    const segments = path.split('/')
    const parentSegments = segments.slice(0, -1)
    let current = this.rootReal
    for (const segment of parentSegments) {
      current = join(current, segment)
      let stat
      try {
        stat = lstatSync(current, { throwIfNoEntry: false })
      } catch (error) {
        return unreadable(`cannot inspect ${relative(this.rootReal, current) || '.'}: ${reasonOf(error)}`)
      }
      if (stat !== undefined) {
        if (stat.isSymbolicLink()) return this.escapedBy(path, 'a parent segment is a symbolic link')
        if (!stat.isDirectory()) return unreadable(`${relative(this.rootReal, current) || '.'} is not a directory`)
        const verified = this.containedDirectory(current)
        if (verified.kind !== 'ok') return verified
        current = verified.value
      } else {
        try {
          mkdirSync(current, { mode: 0o755 })
        } catch (error) {
          return unreadable(`cannot create ${relative(this.rootReal, current) || '.'}: ${reasonOf(error)}`)
        }
        const verified = this.containedDirectory(current)
        if (verified.kind !== 'ok') return verified
        current = verified.value
      }
    }
    const target = join(current, basename(path))
    let existing
    try {
      existing = lstatSync(target, { throwIfNoEntry: false })
    } catch (error) {
      return unreadable(reasonOf(error))
    }
    if (existing?.isSymbolicLink()) return this.escapedBy(path, 'the target is a symbolic link')
    if (existing !== undefined && !existing.isFile()) return unreadable(`${path} is not a regular file`)
    return ok(target)
  }

  /** Write a text file atomically, verifying every ancestor stays inside the root before mkdir. */
  async writeText(path: RelativePath, text: string): Promise<ReadResult<void>> {
    const target = this.prepareWriteTarget(path)
    if (target.kind !== 'ok') return target
    try {
      await atomicWriteFile(target.value, text)
      return ok(undefined)
    } catch (error) {
      return unreadable(`cannot write ${path}: ${reasonOf(error)}`)
    }
  }

  /** Synchronously write a text file atomically inside the verified boundary. */
  writeTextSync(path: RelativePath, text: string): ReadResult<void> {
    const target = this.prepareWriteTarget(path)
    if (target.kind !== 'ok') return target
    try {
      atomicWriteFileSync(target.value, text)
      return ok(undefined)
    } catch (error) {
      return unreadable(`cannot write ${path}: ${reasonOf(error)}`)
    }
  }

  /** Synchronously write raw bytes atomically inside the verified boundary, optionally preserving a mode. */
  writeBytesSync(path: RelativePath, bytes: Uint8Array, options?: { readonly mode?: number }): ReadResult<void> {
    const target = this.prepareWriteTarget(path)
    if (target.kind !== 'ok') return target
    try {
      if (options?.mode !== undefined) atomicWriteFileSync(target.value, bytes, options.mode)
      else atomicWriteFileSync(target.value, bytes)
      return ok(undefined)
    } catch (error) {
      return unreadable(`cannot write ${path}: ${reasonOf(error)}`)
    }
  }

  /**
   * Create an empty file exclusively (`O_EXCL`) inside the boundary. Returns `ok(true)` when this
   * call created it, `ok(false)` when it already existed (the old `wx` + EEXIST-ignore contract).
   */
  createExclusive(path: RelativePath, mode = 0o600): ReadResult<boolean> {
    const target = this.prepareWriteTarget(path)
    if (target.kind !== 'ok') return target
    try {
      const fd = openSync(target.value, 'wx', mode)
      closeSync(fd)
      return ok(true)
    } catch (error) {
      if (codeOf(error) === 'EEXIST') return ok(false)
      return unreadable(`cannot create ${path}: ${reasonOf(error)}`)
    }
  }

  /** Synchronously append UTF-8 text to a regular file inside the verified boundary. */
  appendTextSync(path: RelativePath, text: string): ReadResult<void> {
    const target = this.prepareWriteTarget(path)
    if (target.kind !== 'ok') return target
    try {
      appendFileSync(target.value, text, 'utf8')
      return ok(undefined)
    } catch (error) {
      return unreadable(`cannot append ${path}: ${reasonOf(error)}`)
    }
  }

  private statEntryNoFollow(path: RelativePath, symlinkReason: string): ReadResult<string | undefined> {
    const inside = this.resolveInside(path)
    if (inside.kind !== 'ok') return inside
    let info: ReturnType<typeof lstatSync>
    try {
      info = lstatSync(inside.value, { throwIfNoEntry: false })
    } catch (error) {
      return unreadable(`cannot stat ${path}: ${reasonOf(error)}`)
    }
    if (info === undefined) return ok(undefined)
    if (info.isSymbolicLink()) return this.escapedBy(path, symlinkReason)
    return ok(inside.value)
  }

  /** Remove a regular file inside the root. */
  remove(path: RelativePath): ReadResult<void> {
    const target = this.statEntryNoFollow(path, 'the target is a symbolic link')
    if (target.kind !== 'ok') return target
    if (target.value === undefined) return ABSENT
    try {
      rmSync(target.value, { force: true })
      return ok(undefined)
    } catch (error) {
      return unreadable(`cannot remove ${path}: ${reasonOf(error)}`)
    }
  }

  /** Remove a directory inside the root only if it exists, is not a symlink, and is atomically empty. */
  removeEmptyDir(path: RelativePath): ReadResult<boolean> {
    const target = this.statEntryNoFollow(path, 'the directory is a symbolic link')
    if (target.kind !== 'ok') return target
    if (target.value === undefined) return ok(false)
    try {
      const info = lstatSync(target.value, { throwIfNoEntry: false })
      if (info === undefined) return ok(false)
      if (info.isSymbolicLink()) return this.escapedBy(path, 'the directory is a symbolic link')
      if (!info.isDirectory()) return unreadable(`${path} is not a directory`)
      rmdirSync(target.value)
      return ok(true)
    } catch (error) {
      const code = codeOf(error)
      if (code === 'ENOENT' || code === 'ENOTEMPTY' || code === 'EEXIST') return ok(false)
      return unreadable(`cannot remove empty directory ${path}: ${reasonOf(error)}`)
    }
  }

  /** Remove a non-symlink directory tree contained inside the root. */
  removeTree(path: RelativePath): ReadResult<void> {
    const target = this.statEntryNoFollow(path, 'the directory is a symbolic link')
    if (target.kind !== 'ok') return target
    if (target.value === undefined) return ABSENT
    try {
      rmSync(target.value, { recursive: true, force: true })
      return ok(undefined)
    } catch (error) {
      return unreadable(`cannot remove directory tree ${path}: ${reasonOf(error)}`)
    }
  }

  /** List entries of a directory inside the root, sorted. */
  list(path: RelativePath): ReadResult<string[]> {
    const target = this.statEntryNoFollow(path, 'the directory is a symbolic link')
    if (target.kind !== 'ok') return target
    if (target.value === undefined) return ABSENT
    if (!lstatSync(target.value).isDirectory()) return unreadable(`${path} is not a directory`)
    try {
      return ok(readdirSync(target.value).sort())
    } catch (error) {
      return unreadable(`cannot list ${path}: ${reasonOf(error)}`)
    }
  }

  /** Watch one directory inside the boundary with the owner-only `fs.watch` primitive. */
  watchDirectory(
    path: RelativePath,
    listener: (eventType: string, filename: string | null) => void,
  ): ReadResult<BoundaryWatcher> {
    const target = this.statEntryNoFollow(path, 'the watched directory is a symbolic link')
    if (target.kind !== 'ok') return target
    if (target.value === undefined) return ABSENT
    try {
      if (!lstatSync(target.value).isDirectory()) return unreadable(`${path} is not a directory`)
      return ok(watch(target.value, listener))
    } catch (error) {
      return unreadable(`cannot watch ${path}: ${reasonOf(error)}`)
    }
  }

  private resolveInside(path: RelativePath): ReadResult<string> {
    const target = join(this.rootReal, path)
    // BUG-694: refuse a symlinked parent segment below the root as well as a symlinked leaf.
    // resolveInside canonicalized only `dirname(target)`, so a parent symlink whose target stays
    // inside the root was silently followed by reads/lists while writeText already refused it.
    let walked = this.rootReal
    for (const segment of path.split('/')) {
      if (segment === '' || segment === '.') continue
      walked = join(walked, segment)
      let stat: ReturnType<typeof lstatSync>
      try {
        stat = lstatSync(walked, { throwIfNoEntry: false })
      } catch (error) {
        return unreadable(`cannot stat ${path}: ${reasonOf(error)}`)
      }
      if (stat === undefined) break
      if (stat.isSymbolicLink()) {
        return this.escapedBy(path, walked === target ? 'the final path segment is a symbolic link' : 'a parent segment is a symbolic link')
      }
    }
    const parent = this.containedDirectory(dirname(target))
    if (parent.kind !== 'ok') return parent
    return ok(join(parent.value, target.slice(resolve(dirname(target)).length + 1)))
  }

  private containedDirectory(absolute: string): ReadResult<string> {
    let real: string
    try {
      real = realpathSync(absolute)
    } catch (error) {
      return codeOf(error) === 'ENOENT' ? ABSENT : unreadable(reasonOf(error))
    }
    if (real !== this.rootReal && !real.startsWith(this.rootReal + sep)) return escaped(this.label, relative(this.rootReal, absolute) || '.')
    return ok(real)
  }

  private escapedBy(path: RelativePath, why: string): ReadResult<never> {
    return escaped(`${this.label} (${why})`, path)
  }
}

/** Ensure a directory exists at an absolute path and return its canonical real path. */
export function ensureWorkspaceDirectory(absPath: string, mode = 0o755): ReadResult<string> {
  if (!isAbsolute(absPath)) return unreadable(`workspace directory must be an absolute path, got ${absPath}`)
  try {
    mkdirSync(absPath, { recursive: true, mode })
    return ok(realpathSync(absPath))
  } catch (error) {
    return unreadable(`cannot prepare workspace directory ${absPath}: ${reasonOf(error)}`)
  }
}

function codeOf(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error ? String((error as { code: unknown }).code) : undefined
}

function reasonOf(error: unknown): string {
  const code = codeOf(error)
  const message = error instanceof Error ? error.message : String(error)
  return code === undefined ? message : `${code}: ${message}`
}

/**
 * Open an existing boundary root, returning `ABSENT` when the root directory does not exist yet
 * (so fresh homes can initialize cleanly without failing closed as `unreadable`).
 */
export function openExistingBoundaryOrAbsent(root: string, label: string): ReadResult<SafeBoundaryFs> {
  const absRoot = resolve(root)
  let info: ReturnType<typeof lstatSync>
  try {
    info = lstatSync(absRoot, { throwIfNoEntry: false })
  } catch (error) {
    return unreadable(`cannot inspect ${label} root: ${reasonOf(error)}`)
  }
  if (info === undefined) return ABSENT
  return SafeBoundaryFs.open({ root: absRoot, label })
}

/**
 * Open an existing directory as a boundary root, refusing a symlinked root path (`escaped`).
 * Use when the caller's contract is "this root itself must not be a symlink"; missing → `ABSENT`.
 */
export function openRealDirectoryBoundary(root: string, label: string): ReadResult<SafeBoundaryFs> {
  const absRoot = resolve(root)
  let info: ReturnType<typeof lstatSync>
  try {
    info = lstatSync(absRoot, { throwIfNoEntry: false })
  } catch (error) {
    return unreadable(`cannot inspect ${label}: ${reasonOf(error)}`)
  }
  if (info === undefined) return ABSENT
  if (info.isSymbolicLink()) return escaped(`${label} (root directory is a symbolic link)`, absRoot)
  if (!info.isDirectory()) return unreadable(`${label} is not a directory: ${absRoot}`)
  return SafeBoundaryFs.open({ root: absRoot, label })
}

/**
 * Open the immediate parent directory of a file path as a `SafeBoundaryFs`, refusing a symlinked
 * parent directory (`<cabinetHome>/shared -> outside`) as `escaped`.
 */
export function openFileParentBoundary(
  filePath: string,
  label: string,
  options?: { readonly createParent?: boolean },
): ReadResult<{ readonly boundary: SafeBoundaryFs; readonly rel: RelativePath }> {
  const absPath = resolve(filePath)
  const absParent = dirname(absPath)
  const rel = asRelativePath(basename(absPath))
  if (rel.kind !== 'ok') return rel
  let info: ReturnType<typeof lstatSync>
  try {
    info = lstatSync(absParent, { throwIfNoEntry: false })
  } catch (error) {
    return unreadable(`cannot inspect ${label}: ${reasonOf(error)}`)
  }
  if (info !== undefined) {
    if (info.isSymbolicLink()) return escaped(`${label} (parent directory is a symbolic link)`, absParent)
    if (!info.isDirectory()) return unreadable(`${label} is not a directory: ${absParent}`)
  } else {
    if (options?.createParent !== true) return ABSENT
    const ensured = ensureWorkspaceDirectory(absParent)
    if (ensured.kind !== 'ok') return ensured
  }
  const opened = SafeBoundaryFs.open({ root: absParent, label })
  if (opened.kind !== 'ok') return opened
  return ok({ boundary: opened.value, rel: rel.value })
}

/**
 * Non-following stat of an absolute path, resolved through its parent directory boundary.
 * Missing parent → `ABSENT`; symlinked parent → `escaped`; non-directory parent → `unreadable`.
 */
export function statBoundaryPath(absPath: string, label: string): ReadResult<BoundaryDirEntry> {
  const opened = openFileParentBoundary(absPath, label)
  if (opened.kind !== 'ok') return opened
  return opened.value.boundary.statEntry(opened.value.rel)
}

/**
 * Non-following metadata for an absolute path, using only `lstat` on the final segment (ancestors
 * are resolved by the OS, like the old `lstatSync` probe). Read-only decision helper.
 */
export function statAbsolutePathNoFollow(absPath: string, label: string): ReadResult<BoundaryDirEntry> {
  let info: ReturnType<typeof lstatSync>
  try {
    info = lstatSync(absPath, { throwIfNoEntry: false })
  } catch (error) {
    return unreadable(`cannot inspect ${label}: ${reasonOf(error)}`)
  }
  if (info === undefined) return ABSENT
  return ok({
    name: basename(absPath),
    kind: info.isSymbolicLink() ? 'symlink' : info.isDirectory() ? 'directory' : info.isFile() ? 'file' : 'other',
    size: info.size,
    mtimeMs: info.mtimeMs,
    birthtimeMs: info.birthtimeMs,
    mode: info.mode & 0o777,
  })
}

/**
 * Synchronously write a UTF-8 file under `dataDir/relPath` through `SafeBoundaryFs`, throwing on
 * symlink escapes or unreadable boundaries instead of bypassing containment with raw atomic writes.
 */
export function writeBoundedTextOrThrow(
  dataDir: string,
  relPath: string,
  content: string,
  label = 'cabinet data directory',
): void {
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') {
    throw new Error(`refusing to write ${relPath}: ${describeFailure(ensured) ?? ensured.kind}`)
  }
  const opened = SafeBoundaryFs.open({ root: ensured.value, label })
  if (opened.kind !== 'ok') {
    throw new Error(`refusing to write ${relPath}: ${describeFailure(opened) ?? opened.kind}`)
  }
  const rel = asRelativePath(relPath)
  if (rel.kind !== 'ok') {
    throw new Error(`refusing to write ${relPath}: ${describeFailure(rel) ?? rel.kind}`)
  }
  const written = opened.value.writeTextSync(rel.value, content)
  if (written.kind !== 'ok') {
    throw new Error(`refusing to write ${relPath}: ${describeFailure(written) ?? written.kind}`)
  }
}

/**
 * Fail-closed JSON-array ledger reader shared by `matters.ts` and `routines.ts`:
 * delegates to `SafeBoundaryFs` so symlinked parent directories and leaves are both rejected
 * (`escaped`), unreadable IO errors return `unreadable`, and non-array/invalid JSON returns
 * `corrupt` (BUG-969).
 */
export function readJsonArrayLedger(
  dataDir: string,
  relativePath: string,
  label: string,
): ReadResult<readonly unknown[]> {
  const rel = asRelativePath(relativePath)
  if (rel.kind !== 'ok') return rel
  const boundary = openExistingBoundaryOrAbsent(dataDir, 'cabinet home')
  if (boundary.kind === 'absent') return ok([])
  if (boundary.kind !== 'ok') return boundary
  const result = boundary.value.readJson(rel.value, isUnknownArray)
  if (result.kind === 'absent') return ok([])
  if (result.kind === 'corrupt') {
    return { kind: 'corrupt', reason: `${label}: ${result.reason}` }
  }
  return result
}

/**
 * Single authoritative pre-write guard shared by all persisted JSON ledger savers:
 * - Refuses to overwrite (`throws`) when the existing path is `escaped` (symlink) or `unreadable`.
 * - Quarantines genuinely `corrupt` files so raw bytes are never silently lost before atomic rewrite.
 * - Allows `ok` and `absent` states to proceed cleanly.
 */
export function assertLedgerWritableOrQuarantine(
  loaded: ReadResult<unknown>,
  absPath: string,
  relLabel: string,
): void {
  if (loaded.kind === 'escaped' || loaded.kind === 'unreadable') {
    throw new Error(`refusing to overwrite ${loaded.kind} ${relLabel}`)
  }
  if (loaded.kind === 'corrupt') {
    quarantineCorruptFile(absPath)
  }
}

/** Parsed JSON-array ledger paired with the raw byte SHA-256 used for CAS writes. */
export interface HashedJsonArray {
  readonly items: readonly unknown[]
  /** SHA-256 hex of raw file bytes; `null` when file is absent. */
  readonly sha256: string | null
}

/** Outcome of {@link writeJsonCas}. */
export type JsonCasWriteResult =
  | { readonly kind: 'ok'; readonly sha256: string }
  | { readonly kind: 'conflict'; readonly actualSha256: string | null }
  | CorruptResult
  | EscapedResult
  | UnreadableResult

/** Options for {@link writeJsonCas}. */
export interface WriteJsonCasOptions {
  /** Expected SHA-256 hex from read (`null` asserts file was absent). */
  readonly expectedSha256: string | null
  /** Human-readable boundary label for refusal messages. */
  readonly label: string
  /** Optional POSIX mode preserved on atomic replace. */
  readonly mode?: number
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Read a JSON-array ledger through a non-symlink boundary root and return its raw byte SHA-256 for CAS.
 */
export function readJsonArrayWithHash(
  dataDir: string,
  relativePath: string,
  label: string,
): ReadResult<HashedJsonArray> {
  const rel = asRelativePath(relativePath)
  if (rel.kind !== 'ok') return rel
  const boundary = openRealDirectoryBoundary(dataDir, label)
  if (boundary.kind === 'absent') return ok({ items: [], sha256: null })
  if (boundary.kind !== 'ok') return boundary
  const bytes = boundary.value.readBytes(rel.value)
  if (bytes.kind === 'absent') return ok({ items: [], sha256: null })
  if (bytes.kind !== 'ok') return bytes
  const parsed = parseJson(bytes.value.toString('utf8'), isUnknownArray)
  if (parsed.kind === 'corrupt') {
    return { kind: 'corrupt', reason: `${label}: ${parsed.reason}` }
  }
  if (parsed.kind !== 'ok') return parsed
  return ok({ items: parsed.value, sha256: sha256Hex(bytes.value) })
}

/**
 * Atomic symlink-safe write guarded by expected SHA-256.
 * Rejects symlinked `dataDir` roots and path segments (`escaped`), refuses to overwrite
 * existing non-array/invalid JSON even when given its hash (`corrupt`, never quarantined),
 * and returns typed `unreadable` on non-JSON-serializable values.
 */
export function writeJsonCas(
  dataDir: string,
  relativePath: string,
  value: unknown,
  options: WriteJsonCasOptions,
): JsonCasWriteResult {
  const rel = asRelativePath(relativePath)
  if (rel.kind !== 'ok') return rel
  let serialized: unknown
  try {
    serialized = JSON.stringify(value, null, 2)
  } catch (error) {
    return { kind: 'unreadable', reason: `${options.label}: cannot serialize JSON (${reasonOf(error)})` }
  }
  if (typeof serialized !== 'string') {
    return { kind: 'unreadable', reason: `${options.label}: value is not JSON-serializable` }
  }

  const absRoot = resolve(dataDir)
  let opened = openRealDirectoryBoundary(absRoot, options.label)
  if (opened.kind === 'absent') {
    if (options.expectedSha256 !== null) return { kind: 'conflict', actualSha256: null }
    const ensured = ensureWorkspaceDirectory(absRoot)
    if (ensured.kind !== 'ok') {
      return { kind: 'unreadable', reason: describeFailure(ensured) ?? ensured.kind }
    }
    opened = openRealDirectoryBoundary(ensured.value, options.label)
  }
  if (opened.kind === 'escaped') return opened
  if (opened.kind !== 'ok') return { kind: 'unreadable', reason: describeFailure(opened) ?? opened.kind }

  const current = opened.value.readBytes(rel.value)
  let actualSha256: string | null
  switch (current.kind) {
    case 'ok': {
      const existing = parseJson(current.value.toString('utf8'), isUnknownArray)
      if (existing.kind === 'corrupt') {
        return { kind: 'corrupt', reason: `${options.label}: ${existing.reason}` }
      }
      if (existing.kind !== 'ok') {
        return { kind: 'unreadable', reason: describeFailure(existing) ?? existing.kind }
      }
      actualSha256 = sha256Hex(current.value)
      break
    }
    case 'absent':
      actualSha256 = null
      break
    case 'escaped':
    case 'unreadable':
      return current
    case 'corrupt':
      return current
  }
  if (actualSha256 !== options.expectedSha256) {
    return { kind: 'conflict', actualSha256 }
  }

  const payload = Buffer.from(`${serialized}\n`, 'utf8')
  const nextSha256 = sha256Hex(payload)
  const written = opened.value.writeBytesSync(
    rel.value,
    payload,
    options.mode !== undefined ? { mode: options.mode } : undefined,
  )
  if (written.kind === 'escaped') return written
  if (written.kind !== 'ok') return { kind: 'unreadable', reason: describeFailure(written) ?? written.kind }
  return { kind: 'ok', sha256: nextSha256 }
}
