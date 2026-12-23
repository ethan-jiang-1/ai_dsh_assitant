/**
 * Five-condition multi-root `WriteApprover` state machine (B12).
 *
 * Automatically returns `'allowed-once'` for `write` / `edit` calls targeting an explicitly
 * authorized `read-write` external business directory (or clean `deskDir`) ONLY when ALL FIVE
 * conditions hold simultaneously:
 *   1. `callId` matches a live in-flight execution registered in `'tools/execute'`;
 *   2. `agentId` matches the tracked execution's agent;
 *   3. `toolName` is strictly `'write'` or `'edit'` (`bash` / `pwsh` NEVER auto-approved!);
 *   4. Approval `reason` carries an expected outside-workspace filesystem escalation prefix;
 *   5. Canonical target path (`realpathSync.native`) falls strictly inside an explicit `read-write` root.
 *
 * @module src/core/ifc/write-approver
 */
import type { AuthorizedDir } from '../roster/types.ts'
import { matchAuthorizedDir, matchesCredentialPath, type CanonicalAuthorizedDir } from './guard.ts'
import {
  credentialSegmentOf,
  expandTildePath,
  isForbiddenAuthorizedDir,
  isInsideDir,
  resolveCanonicalSync,
} from './paths.ts'
import { WRITE_TOOLS } from './tool-catalog.ts'

export interface TrackedWriteCall {
  readonly callId: string
  readonly agentId: string
  readonly toolName: 'write' | 'edit'
  readonly targetPath: string
  readonly sessionCwd: string
}

export interface AutoApproveCheckInput {
  readonly callId: string | undefined
  readonly agentId: string
  readonly toolName: string
  readonly reason: string | undefined
  readonly deskDir: string
  readonly authorizedDirs: readonly AuthorizedDir[]
  /** Host user home used to expand a leading `~` before the containment check (BUG-671). */
  readonly userHome?: string
  /** Optional host DSH home used to reject forbidden authorized roots and `.credentials*` (BUG-967). */
  readonly dshHome?: string
  /** Optional cabinet data directory used to reject forbidden authorized roots (BUG-967). */
  readonly dataDir?: string
  /** Optional override for case-folded path comparisons (defaults to `darwin`/`win32`). */
  readonly caseInsensitiveFs?: boolean
}

const CASE_FOLDING_PLATFORMS = new Set<NodeJS.Platform>(['darwin', 'win32'])
const FS_SANDBOX_REASON_RE = /(?:outside|sandbox|workspace|write|edit|path)/iu
const DISALLOWED_APPROVE_REASON_RE = /(?:lite-ifc|confidential|taint|budget|credential|control)/iu

export class WriteApproverState {
  private readonly activeCalls = new Map<string, TrackedWriteCall>()

  /** Register a `write` or `edit` execution while it is inside `'tools/execute'`. */
  trackStart(call: {
    readonly callId: string
    readonly agentId: string
    readonly toolName: string
    readonly args: Record<string, unknown>
    readonly sessionCwd: string
  }): void {
    if (!WRITE_TOOLS.has(call.toolName)) return
    const targetPath = typeof call.args.file_path === 'string'
      ? call.args.file_path
      : (typeof call.args.path === 'string' ? call.args.path : undefined)
    if (targetPath === undefined || targetPath.trim() === '') return
    this.activeCalls.set(call.callId, {
      callId: call.callId,
      agentId: call.agentId,
      toolName: call.toolName as 'write' | 'edit',
      targetPath: targetPath.trim(),
      sessionCwd: call.sessionCwd,
    })
  }

  /** Clear tracking when `'tools/execute'` settles (success or failure). */
  trackEnd(callId: string): void {
    this.activeCalls.delete(callId)
  }

  /**
   * Evaluate the 5 strict conditions for multi-root write auto-approval.
   * Returns `true` ONLY when all 5 conditions pass; otherwise caller MUST delegate via `next()`.
   */
  shouldAutoApprove(input: AutoApproveCheckInput): boolean {
    // Condition 1: callId must match an active tracked execution
    if (input.callId === undefined) return false
    const tracked = this.activeCalls.get(input.callId)
    if (tracked === undefined) return false

    // Condition 2: agentId must match
    if (tracked.agentId !== input.agentId) return false

    // Condition 3: toolName MUST strictly be write or edit (bash NEVER auto-approved!)
    if (!WRITE_TOOLS.has(input.toolName) || tracked.toolName !== input.toolName) return false

    // Condition 4: reason must match expected fs-sandbox write escalation framing (not arbitrary/IFC asks)
    if (input.reason === undefined || !FS_SANDBOX_REASON_RE.test(input.reason)) return false
    if (DISALLOWED_APPROVE_REASON_RE.test(input.reason)) return false

    // Condition 5: canonical path MUST fall strictly inside deskDir or an explicit `read-write` authorized dir,
    // honoring longest-prefix `read` precedence (BUG-168, BUG-967), forbidden roots, and credential segments.
    const caseFold = input.caseInsensitiveFs ?? CASE_FOLDING_PLATFORMS.has(process.platform)
    const fold = (value: string): string => (caseFold ? value.toLowerCase() : value)
    const inside = (target: string, root: string): boolean => isInsideDir(fold(target), fold(root))
    const expandedTarget = input.userHome !== undefined
      ? expandTildePath(tracked.targetPath, input.userHome)
      : tracked.targetPath
    const canonicalTarget = resolveCanonicalSync(expandedTarget, tracked.sessionCwd)
    const userHomeCanonical = input.userHome !== undefined ? resolveCanonicalSync(input.userHome, tracked.sessionCwd) : undefined
    const dshHomeCanonical = input.dshHome !== undefined ? resolveCanonicalSync(input.dshHome, tracked.sessionCwd) : undefined
    const dataDirCanonical = input.dataDir !== undefined ? resolveCanonicalSync(input.dataDir, tracked.sessionCwd) : undefined
    if (matchesCredentialPath(canonicalTarget, dshHomeCanonical, userHomeCanonical, fold, inside) !== undefined) return false
    if (credentialSegmentOf(canonicalTarget) !== undefined) return false
    const boundaries = {
      ...(userHomeCanonical !== undefined ? { userHome: userHomeCanonical } : {}),
      ...(dshHomeCanonical !== undefined ? { dshHome: dshHomeCanonical } : {}),
      ...(dataDirCanonical !== undefined ? { dataDir: dataDirCanonical } : {}),
    }
    const authorizedCanonical: readonly CanonicalAuthorizedDir[] = input.authorizedDirs
      .map(d => ({
        canonical: resolveCanonicalSync(d.path, tracked.sessionCwd),
        mode: d.mode,
        raw: d.path,
      }))
      .filter(entry => isForbiddenAuthorizedDir(entry.canonical, boundaries) === undefined)
    const matchedAuth = matchAuthorizedDir(authorizedCanonical, canonicalTarget, fold, inside)
    if (matchedAuth?.mode === 'read') return false
    const deskCanonical = resolveCanonicalSync(input.deskDir, tracked.sessionCwd)
    if (inside(canonicalTarget, deskCanonical)) return true
    return matchedAuth?.mode === 'read-write'
  }
}
