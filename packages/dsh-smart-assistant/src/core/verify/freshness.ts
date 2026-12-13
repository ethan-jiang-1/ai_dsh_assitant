/**
 * Dirty source-file tracking for deliverable verification (B15).
 *
 * Captures `{ path, mtimeMs, sha256 }` fingerprints when an analysis cites source files, and later
 * verifies whether any underlying evidence file was modified or deleted ("依据已过期").
 *
 * @module src/core/verify/freshness
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isInsideDir, resolveCanonicalSync } from '../ifc/paths.ts'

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
    if (abs === undefined || !existsSync(abs)) continue
    try {
      const st = statSync(abs)
      if (!st.isFile()) continue
      const sha256 = createHash('sha256').update(readFileSync(abs)).digest('hex')
      out.push({ path: p, mtimeMs: Math.trunc(st.mtimeMs), sha256 })
    } catch {
      // Unreadable or vanished mid-scan: skip snapshotting safely.
    }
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
    if (abs === undefined || !existsSync(abs)) {
      entries.push({ path: snap.path, status: 'missing' })
      staleCount += 1
      continue
    }
    try {
      const st = statSync(abs)
      if (!st.isFile()) {
        entries.push({ path: snap.path, status: 'missing' })
        staleCount += 1
        continue
      }
      const currentSha256 = createHash('sha256').update(readFileSync(abs)).digest('hex')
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
