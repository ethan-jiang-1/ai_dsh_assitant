import { existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { vitestWorkerBudget } from './cpu-budget.ts'

/**
 * Lightweight Vitest config for zero-DSH pure core specs invoked via `pnpm tdd`.
 * Skips scanning `vendor/dsh/` and `tsconfig.tsx.json` so targeted red-green loops finish in <2s.
 */
const repositoryRoot = new URL('../../', import.meta.url)
const temporaryRoot = fileURLToPath(new URL('runtime/tmp/vitest', repositoryRoot))
mkdirSync(temporaryRoot, { recursive: true })

function dependencyAliases(): Array<{ readonly find: string; readonly replacement: string }> {
  const pkgModules = new URL('packages/dsh-smart-assistant/node_modules/', repositoryRoot)
  const rootModules = new URL('node_modules/', repositoryRoot)
  const out: Array<{ readonly find: string; readonly replacement: string }> = []
  for (const name of ['yaml', 'semver']) {
    const pkgTarget = fileURLToPath(new URL(name, pkgModules))
    const rootTarget = fileURLToPath(new URL(name, rootModules))
    const target = existsSync(pkgTarget) ? pkgTarget : (existsSync(rootTarget) ? rootTarget : undefined)
    if (target !== undefined) out.push({ find: name, replacement: target })
  }
  return out
}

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
    env: {
      TZ: 'Asia/Shanghai',
      TMPDIR: temporaryRoot,
      TMP: temporaryRoot,
      TEMP: temporaryRoot,
    },
  },
  resolve: {
    alias: [
      { find: /^cabinet-core$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/types$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/types.ts', repositoryRoot)) },
      { find: /^cabinet-core\/safety$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/safety/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/roster$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/roster/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/knowledge$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/knowledge/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/growth$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/growth/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/brain$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/brain/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/dream$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/dream/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/ifc$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/ifc/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/verify$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/verify/index.ts', repositoryRoot)) },
      { find: /^cabinet-core\/cli$/, replacement: fileURLToPath(new URL('packages/dsh-smart-assistant/src/core/cli.ts', repositoryRoot)) },
      ...dependencyAliases(),
    ],
  },
})
