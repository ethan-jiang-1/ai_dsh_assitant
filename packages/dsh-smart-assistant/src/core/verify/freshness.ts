/**
 * Dirty source-file tracking for deliverable verification (B15).
 *
 * Captures `{ path, mtimeMs, sha256 }` fingerprints when an analysis cites source files, and later
 * verifies whether any underlying evidence file was modified or deleted ("依据已过期").
 *
 * @module src/core/verify/freshness
 */
import { createHash } from 'node:crypto'
import { isInsideDir, resolveCanonicalSync } from '../ifc/paths.ts'
import { openFileParentBoundary, statBoundaryPath } from '../safety/fs.ts'
import { describeFailure } from '../safety/result.ts'

const MAX_FRESHNESS_HASH_BYTES = 16 * 1024 * 1024

function sha256FileBounded(
  absPath: string,
): { readonly ok: true; readonly hash: string } | { readonly ok: false; readonly reason: string } {
  try {
    const opened = openFileParentBoundary(absPath, 'freshness source file')
    if (opened.kind !== 'ok') return { ok: false, reason: describeFailure(opened) ?? opened.kind }
    const st = opened.value.boundary.statRegularFile(opened.value.rel)
    if (st.kind !== 'ok') return { ok: false, reason: describeFailure(st) ?? st.kind }
    if (st.value.size > MAX_FRESHNESS_HASH_BYTES) {
      return { ok: false, reason: `file exceeds ${String(MAX_FRESHNESS_HASH_BYTES)} byte hash limit` }
    }
    const bytes = opened.value.boundary.readBytes(opened.value.rel, { maxBytes: MAX_FRESHNESS_HASH_BYTES })
    if (bytes.kind !== 'ok') return { ok: false, reason: describeFailure(bytes) ?? bytes.kind }
    return { ok: true, hash: createHash('sha256').update(bytes.value).digest('hex') }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

/** File fingerprint recorded at analysis time for deliverable source freshness verification. */
export interface SourceFingerprint {
  /** Workspace-relative or absolute path of the cited evidence file. */
  readonly path: string
  /** Last modified timestamp in milliseconds captured when read. */
  readonly mtimeMs: number
  /** Hex-encoded SHA-256 digest of the file contents captured when read. */
  readonly sha256: string
}

export interface SourceFreshnessEntry {
  readonly path: string
  readonly status: 'fresh' | 'modified' | 'missing' | 'unreadable'
  readonly currentSha256?: string
  readonly reason?: string
}

export interface SourceFreshnessVerdict {
  readonly checked: number
  readonly staleCount: number
  readonly entries: readonly SourceFreshnessEntry[]
}

/**
 * Resolve one cited source path, refusing anything that leaves the workspace (BUG-139: absolute
 * paths and `../` escapes let a deliverable fingerprint arbitrary host files).
 */
function resolveTarget(workspace: string, filePath: string): string | undefined {
  const root = resolveCanonicalSync(workspace, '/')
  const resolved = resolveCanonicalSync(filePath, root)
  return isInsideDir(resolved, root) ? resolved : undefined
}

/** Snapshot mtime + SHA-256 of existing source files for later freshness checks. */
export function snapshotSourceFiles(workspace: string, paths: readonly string[]): readonly SourceFingerprint[] {
  const out: SourceFingerprint[] = []
  for (const p of paths) {
    const abs = resolveTarget(workspace, p)
    if (abs === undefined) continue
    const st = statBoundaryPath(abs, 'freshness source file')
    if (st.kind !== 'ok' || st.value.kind !== 'file') continue
    const hashed = sha256FileBounded(abs)
    if (!hashed.ok) continue
    out.push({ path: p, mtimeMs: Math.trunc(st.value.mtimeMs), sha256: hashed.hash })
  }
  return out
}

/** Compare current source files on disk against previously recorded fingerprints. */
export function checkSourceFreshness(
  workspace: string,
  snapshots: readonly SourceFingerprint[],
): SourceFreshnessVerdict {
  const entries: SourceFreshnessEntry[] = []
  let staleCount = 0
  for (const snap of snapshots) {
    const abs = resolveTarget(workspace, snap.path)
    if (abs === undefined) {
      entries.push({ path: snap.path, status: 'missing' })
      staleCount += 1
      continue
    }
    const st = statBoundaryPath(abs, 'freshness source file')
    if (st.kind !== 'ok' || st.value.kind !== 'file') {
      entries.push({ path: snap.path, status: 'missing' })
      staleCount += 1
      continue
    }
    try {
      const hashed = sha256FileBounded(abs)
      if (!hashed.ok) {
        entries.push({ path: snap.path, status: 'unreadable', reason: hashed.reason })
        staleCount += 1
        continue
      }
      const currentSha256 = hashed.hash
      if (currentSha256 !== snap.sha256) {
        entries.push({ path: snap.path, status: 'modified', currentSha256 })
        staleCount += 1
      } else {
        entries.push({ path: snap.path, status: 'fresh', currentSha256 })
      }
    } catch (error) {
      entries.push({
        path: snap.path,
        status: 'unreadable',
        reason: error instanceof Error ? error.message : String(error),
      })
      staleCount += 1
    }
  }
  return { checked: snapshots.length, staleCount, entries }
}
