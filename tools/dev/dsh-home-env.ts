/**
 * Process-local, explicitly isolated DSH_HOME scope.
 *
 * This is the one boundary owner allowed to swap `process.env.DSH_HOME` for test/eval
 * trials. It never derives a default from the ambient value: callers pass an already
 *-created isolated home (`runtime/tmp/` or a trial's `trialHome`).
 */
import { join } from 'node:path'

export function swapDshHomeEnv(home: string): () => void {
  const previous = {
    DSH_HOME: process.env.DSH_HOME,
    DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME,
  }
  process.env.DSH_HOME = home
  process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
  return () => {
    if (previous.DSH_HOME === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous.DSH_HOME
    if (previous.DSH_AGENTS_HOME === undefined) delete process.env.DSH_AGENTS_HOME
    else process.env.DSH_AGENTS_HOME = previous.DSH_AGENTS_HOME
  }
}
