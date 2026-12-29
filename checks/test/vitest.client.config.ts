import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { vitestWorkerBudget } from './cpu-budget.ts'
import { cabinetCoreAliases, ensureVitestTempRoot, packageDependencyAliases, sharedTestEnv } from './vitest-fast-shared.ts'

/**
 * Lightweight Vitest config for zero-DSH pure client specs invoked via `pnpm tdd`.
 * Skips scanning `vendor/dsh/` and `tsconfig.tsx.json` while keeping `happy-dom`,
 * `preload.ts` (React defect console guard + sealed `DSH_HOME`), CSS modules, and single React.
 */
const repositoryRoot = new URL('../../', import.meta.url)
const temporaryRoot = ensureVitestTempRoot(repositoryRoot)

export default defineConfig({
  test: {
    include: ['tests/client/**/*.spec.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/vendor/**', 'tests/fixtures/**', 'tests/helpers/**'],
    environment: 'happy-dom',
    setupFiles: [fileURLToPath(new URL('./preload.ts', import.meta.url))],
    pool: 'threads',
    isolate: true,
    fileParallelism: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    maxWorkers: vitestWorkerBudget(),
    execArgv: process.allowedNodeEnvironmentFlags.has('--webstorage') ? ['--no-webstorage'] : [],
    testTimeout: 30_000,
    css: {
      include: [/\.module\.css$/, /theme-surface\.css/],
      modules: {
        classNameStrategy: 'non-scoped',
      },
    },
    env: sharedTestEnv(temporaryRoot),
  },
  resolve: {
    alias: [
      { find: 'react', replacement: fileURLToPath(new URL('node_modules/react', repositoryRoot)) },
      { find: 'react/jsx-runtime', replacement: fileURLToPath(new URL('node_modules/react/jsx-runtime', repositoryRoot)) },
      { find: 'react/jsx-dev-runtime', replacement: fileURLToPath(new URL('node_modules/react/jsx-dev-runtime', repositoryRoot)) },
      ...cabinetCoreAliases(repositoryRoot),
      { find: '@deepseek-ai/dsh-client-ui-primitives/client', replacement: fileURLToPath(new URL('vendor/dsh/packages/client/ui-primitives/src/client/index.ts', repositoryRoot)) },
      { find: '@deepseek-ai/dsh-client-ui-primitives', replacement: fileURLToPath(new URL('vendor/dsh/packages/client/ui-primitives/src', repositoryRoot)) },
      { find: '@deepseek-ai/dsh-util-code-language', replacement: fileURLToPath(new URL('vendor/dsh/packages/util/code-language/src/index.ts', repositoryRoot)) },
      { find: '@deepseek-ai/dsh-util-workspace-path', replacement: fileURLToPath(new URL('vendor/dsh/packages/util/workspace-path/src/index.ts', repositoryRoot)) },
      { find: '@deepseek-ai/dsh-util-file-drag', replacement: fileURLToPath(new URL('vendor/dsh/packages/util/file-drag/src/index.ts', repositoryRoot)) },
      ...packageDependencyAliases(repositoryRoot, ['react-dom', 'yaml', 'semver', '@testing-library/react']),
    ],
  },
})
