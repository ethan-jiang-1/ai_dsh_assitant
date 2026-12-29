import { defineConfig } from 'vitest/config'
import { vitestWorkerBudget } from './cpu-budget.ts'
import { cabinetCoreAliases, ensureVitestTempRoot, packageDependencyAliases, sharedTestEnv } from './vitest-fast-shared.ts'

/**
 * Lightweight Vitest config for zero-DSH pure core specs invoked via `pnpm tdd`.
 * Skips scanning `vendor/dsh/` and `tsconfig.tsx.json` so targeted red-green loops stay fast.
 */
const repositoryRoot = new URL('../../', import.meta.url)
const temporaryRoot = ensureVitestTempRoot(repositoryRoot)

export default defineConfig({
  test: {
    include: ['tests/core/**/*.spec.ts'],
    exclude: ['**/node_modules/**', '**/vendor/**', 'tests/fixtures/**', 'tests/helpers/**'],
    pool: 'threads',
    isolate: true,
    fileParallelism: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    maxWorkers: vitestWorkerBudget(),
    execArgv: process.allowedNodeEnvironmentFlags.has('--webstorage') ? ['--no-webstorage'] : [],
    testTimeout: 30_000,
    env: sharedTestEnv(temporaryRoot),
  },
  resolve: {
    alias: [
      ...cabinetCoreAliases(repositoryRoot),
      ...packageDependencyAliases(repositoryRoot, ['yaml', 'semver']),
    ],
  },
})
