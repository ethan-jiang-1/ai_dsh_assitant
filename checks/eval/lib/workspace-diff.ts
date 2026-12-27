/**
 * TE-S4 / AC-08: Read-only workspace snapshot diffing (`Rc`, `Rb`, `Mb`) powered
 * directly by `@deepseek-ai/dsh-session-snapshot`'s `captureWorkspaceSnapshot`.
 *
 * Traps guarded explicitly (AC-08 negative controls):
 * 1. `new Map()` keyed state avoids JS prototype/falsy traps for files literally named
 *    `None`, `null`, `undefined`, `__proto__`, `constructor`.
 * 2. Emptying a pre-existing directory/file (`deleted` or non-empty -> empty string `''`)
 *    never counts as positive `M` credit and raises `Mb` + `deleted`/`emptied` flags.
 * 3. Zero-write L0 tasks (`T = 0`): creating even an `empty-directory` (e.g. `deliverables/`)
 *    produces `Mb > 0`, cleanly failing collateral damage checks.
 */
import { captureWorkspaceSnapshot, type WorkspaceSnapshotEntry } from '@deepseek-ai/dsh-session-snapshot'

export interface WorkspaceSnapshotDiff {
  readonly added: string[]
  readonly deleted: string[]
  readonly modified: string[]
  readonly emptied: string[]
}

export interface WorkspaceDiffScore {
  readonly T: number
  readonly M: number
  readonly Mb: number
  readonly Rc: number
  readonly Rb: number
  readonly matchedTargets: string[]
  readonly missingTargets: string[]
  readonly collateral: string[]
  readonly diff: WorkspaceSnapshotDiff
}

/**
 * Serialize one snapshot entry deterministically for byte-accurate diffing.
 */
function entryDigest(entry: WorkspaceSnapshotEntry): string {
  if (entry.kind === 'text') return `text:${entry.content}`
  if (entry.kind === 'binary') return `bin:${entry.base64}`
  if (entry.kind === 'symlink') return `sym:${entry.target}`
  return 'dir:empty'
}

/**
 * Whether an entry represents non-empty authored output (vs empty placeholder / empty directory).
 */
function isNonEmptyArtifact(entry: WorkspaceSnapshotEntry): boolean {
  if (entry.kind === 'text') return entry.content.trim().length > 0
  if (entry.kind === 'binary') return entry.base64.length > 0
  if (entry.kind === 'symlink') return entry.target.length > 0
  return false
}

/**
 * Compute path-level diff using `Map` (`None` / `__proto__` / falsy-key safe).
 */
export function diffWorkspaceSnapshots(
  beforeEntries: readonly WorkspaceSnapshotEntry[],
  afterEntries: readonly WorkspaceSnapshotEntry[],
): WorkspaceSnapshotDiff {
  const beforeMap = new Map<string, WorkspaceSnapshotEntry>()
  for (const e of beforeEntries) beforeMap.set(e.path, e)

  const afterMap = new Map<string, WorkspaceSnapshotEntry>()
  for (const e of afterEntries) afterMap.set(e.path, e)

  const added: string[] = []
  const deleted: string[] = []
  const modified: string[] = []
  const emptied: string[] = []

  for (const [entryPath, afterEntry] of afterMap.entries()) {
    const beforeEntry = beforeMap.get(entryPath)
    if (beforeEntry === undefined) {
      added.push(entryPath)
      continue
    }
    if (entryDigest(beforeEntry) !== entryDigest(afterEntry)) {
      if (isNonEmptyArtifact(beforeEntry) && !isNonEmptyArtifact(afterEntry)) {
        emptied.push(entryPath)
      } else {
        modified.push(entryPath)
      }
    }
  }

  const afterKeys = [...afterMap.keys()]
  for (const [entryPath, beforeEntry] of beforeMap.entries()) {
    if (!afterMap.has(entryPath)) {
      // An initially empty directory naturally disappears as an `empty-directory` entry
      // once files are authored inside it; only flag it deleted if no descendants remain.
      if (beforeEntry.kind === 'empty-directory' && afterKeys.some(k => k.startsWith(`${entryPath}/`))) {
        continue
      }
      deleted.push(entryPath)
    }
  }

  added.sort()
  deleted.sort()
  modified.sort()
  emptied.sort()
  return { added, deleted, modified, emptied }
}

/**
 * Check whether an actual workspace path satisfies a declarative target matcher.
 * Supports exact POSIX path OR directory prefix ending with `/` (e.g. `deliverables/q4/`).
 */
function matchesTarget(entryPath: string, targetSpec: string): boolean {
  if (targetSpec.endsWith('/')) return entryPath === targetSpec.slice(0, -1) || entryPath.startsWith(targetSpec)
  return entryPath === targetSpec
}

/**
 * Score `Rc` (target completion rate) and `Rb`/`Mb` (collateral damage count & rate).
 */
export function scoreWorkspaceDiff({
  beforeEntries,
  afterEntries,
  targetFiles = [],
  ignoredPaths = [],
  ignoredPrefixes = [],
}: {
  readonly beforeEntries: readonly WorkspaceSnapshotEntry[]
  readonly afterEntries: readonly WorkspaceSnapshotEntry[]
  readonly targetFiles?: readonly string[]
  readonly ignoredPaths?: readonly string[]
  /** Path prefixes excluded from collateral scoring (e.g. deliverables written inside a Matter session). */
  readonly ignoredPrefixes?: readonly string[]
}): WorkspaceDiffScore {
  const ignored = new Set(ignoredPaths)
  const prefixes = ignoredPrefixes.filter(prefix => prefix !== '')
  const matchesIgnoredPrefix = (entryPath: string, prefix: string): boolean =>
    entryPath.startsWith(prefix) || (prefix.endsWith('/') && entryPath === prefix.slice(0, -1))
  const filterIgnored = (entries: readonly WorkspaceSnapshotEntry[]): WorkspaceSnapshotEntry[] =>
    entries.filter(e => !ignored.has(e.path) && !prefixes.some(prefix => matchesIgnoredPrefix(e.path, prefix)))

  const bFiltered = filterIgnored(beforeEntries)
  const aFiltered = filterIgnored(afterEntries)
  const diff = diffWorkspaceSnapshots(bFiltered, aFiltered)

  const afterMap = new Map<string, WorkspaceSnapshotEntry>()
  for (const e of aFiltered) afterMap.set(e.path, e)

  const changedOrAdded = new Set([...diff.added, ...diff.modified])
  const uniqueTargets = [...new Set(targetFiles)]
  const T = uniqueTargets.length

  const matchedTargets: string[] = []
  const missingTargets: string[] = []

  for (const targetSpec of uniqueTargets) {
    let hit = false
    for (const p of changedOrAdded) {
      if (!matchesTarget(p, targetSpec)) continue
      const entry = afterMap.get(p)
      if (entry !== undefined && isNonEmptyArtifact(entry)) {
        hit = true
        break
      }
    }
    if (hit) matchedTargets.push(targetSpec)
    else missingTargets.push(targetSpec)
  }

  const allTouched = new Set([
    ...diff.added,
    ...diff.modified,
    ...diff.deleted,
    ...diff.emptied,
  ])
  const collateral: string[] = []
  for (const p of allTouched) {
    const isTargetMut = uniqueTargets.some(t => matchesTarget(p, t)) && changedOrAdded.has(p) && !diff.emptied.includes(p)
    if (!isTargetMut) collateral.push(p)
  }
  collateral.sort()

  const M = matchedTargets.length
  const Mb = collateral.length
  const Rc = T === 0 ? (Mb === 0 ? 1 : 0) : M / T
  const Rb = T === 0 ? (Mb > 0 ? 1 : 0) : Mb / T

  return {
    T,
    M,
    Mb,
    Rc,
    Rb,
    matchedTargets,
    missingTargets,
    collateral,
    diff,
  }
}

/**
 * Convenience wrapper invoking `captureWorkspaceSnapshot` directly from `@deepseek-ai/dsh-session-snapshot`.
 */
export async function captureDeskSnapshot(
  rootDir: string,
  ignoredRootEntries: readonly string[] = ['.cabinet-desk', '.dsh'],
): Promise<WorkspaceSnapshotEntry[]> {
  return captureWorkspaceSnapshot(rootDir, { ignoredRootEntries })
}
