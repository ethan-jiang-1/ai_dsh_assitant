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
import { expandTildePath, isInsideDir, resolveCanonicalSync } from './paths.ts'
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
}

const FS_SANDBOX_REASON_RE = /(?:outside|sandbox|workspace|write|edit|path)/iu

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
    if (input.reason.includes('Lite-IFC') || input.reason.includes('budget')) return false

    // Condition 5: canonical path MUST fall strictly inside deskDir or an explicit `read-write` authorized dir
    const expandedTarget = input.userHome !== undefined
      ? expandTildePath(tracked.targetPath, input.userHome)
      : tracked.targetPath
    const canonicalTarget = resolveCanonicalSync(expandedTarget, tracked.sessionCwd)
    const allowedRoots = [
      resolveCanonicalSync(input.deskDir, tracked.sessionCwd),
      ...input.authorizedDirs
        .filter(d => d.mode === 'read-write')
        .map(d => resolveCanonicalSync(d.path, tracked.sessionCwd)),
    ]
    return allowedRoots.some(root => isInsideDir(canonicalTarget, root))
  }
}
