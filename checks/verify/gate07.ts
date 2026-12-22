/**
 * Gate 07 composition (BUG-863): `--fast` skips ONLY the slow dual-end scratch rebuild comparison;
 * the cheap Gate 7b static client safety checks always run.
 */
import { join } from 'node:path'
import { clientScriptSafetyProblems, packageBuildFreshnessProblems } from '../gates/build-freshness.ts'

/**
 * Run Gate 07 for one package directory.
 * @param input - Package directory, scratch directory for the rebuild, and the fast flag.
 * @returns Problem strings (empty = green).
 */
export function gate07Problems(input: {
  readonly packageDir: string
  readonly scratchDir: string
  readonly fast: boolean
}): string[] {
  return [
    ...(input.fast
      ? []
      : packageBuildFreshnessProblems({
        packageDir: input.packageDir,
        scratchDir: input.scratchDir,
        label: 'packages/dsh-smart-assistant',
      })),
    ...clientScriptSafetyProblems({
      clientDir: join(input.packageDir, 'src', 'client'),
      bundlePath: join(input.packageDir, 'lib', 'client', 'index.js'),
    }),
  ]
}
