/**
 * Filesystem boundary owner modules allowed to import `node:fs` / `node:fs/promises` directly.
 *
 * Shared by Gate 2 (`checks/gates/architecture-boundary.ts`) and
 * `tools/maintenance/commit-evidence.ts` without pulling `typescript` into the pre-push CLI.
 *
 * Paths are relative to `packages/dsh-smart-assistant/src/`, POSIX separators.
 */
import { guardDirectExecution } from './shared.ts'

export const FS_BOUNDARY_OWNERS: readonly string[] = [
  'core/safety/fs.ts',
  'core/safety/atomic-write.ts',
  'core/ifc/paths.ts',
  'core/ifc/audit.ts',
  'host/host-fs-gateway.ts',
  'host/observability.ts',
]

guardDirectExecution(import.meta.url)
