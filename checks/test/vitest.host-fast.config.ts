import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { defineConfig } from 'vitest/config'
import { vitestWorkerBudget } from './cpu-budget.ts'
import { cabinetCoreAliases, ensureVitestTempRoot, packageDependencyAliases, sharedTestEnv } from './vitest-fast-shared.ts'

/**
 * Fast single-file Vitest config for `pnpm tdd` host/DSH-client specs.
 *
 * Unlike the root `vitest.config.ts` (which transforms every `@deepseek-ai/*` package from
 * `vendor/dsh/.../src/`), this config resolves `@deepseek-ai/*` packages to their prebuilt
 * `lib/*.js` outputs produced by `bash tools/dev/prepare.sh`, falling back to `src/` only when a
 * package has no built JS entry. Full `pnpm test` / `pnpm check` continue to run the root config.
 */
const repositoryRoot = new URL('../../', import.meta.url)
const temporaryRoot = ensureVitestTempRoot(repositoryRoot)

interface AliasEntry {
  readonly specifier: string
  readonly entry: string
  readonly exact?: boolean
}

function readJsonWithoutComments(url: URL): Record<string, unknown> {
  const text = readFileSync(url, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('//'))
    .join('\n')
  return JSON.parse(text) as Record<string, unknown>
}

function tsxPaths(): Record<string, unknown> {
  const parsed = readJsonWithoutComments(new URL('tsconfig.tsx.json', repositoryRoot))
  const compilerOptions = parsed.compilerOptions as { paths?: Record<string, unknown> } | undefined
  return compilerOptions?.paths ?? {}
}

function pickJsExport(target: unknown): string | undefined {
  if (typeof target === 'string') return target.endsWith('.d.ts') ? undefined : target
  if (target === null || typeof target !== 'object' || Array.isArray(target)) return undefined
  const rec = target as Record<string, unknown>
  for (const key of ['node', 'import', 'default']) {
    const picked = pickJsExport(rec[key])
    if (picked !== undefined) return picked
  }
  return undefined
}

function resolveBuiltFile(packageDirUrl: URL, exportTarget: unknown, fallbackMain?: unknown): string | undefined {
  const candidates = [pickJsExport(exportTarget), typeof fallbackMain === 'string' ? fallbackMain : undefined]
  for (const rel of candidates) {
    if (rel === undefined || rel === '' || rel.includes('*')) continue
    const clean = rel.replace(/^\.\//, '')
    const full = new URL(clean, packageDirUrl)
    if (existsSync(full)) return fileURLToPath(full)
  }
  return undefined
}

function srcEntryOf(directoryPath: string): string {
  const index = join(directoryPath, 'index.ts')
  return existsSync(index) ? index : directoryPath
}

function packageDirFromTarget(target: string): URL {
  const normalized = target.replace(/\/+$/u, '')
  const resolved = fileURLToPath(new URL(normalized, repositoryRoot))
  return pathToFileURL(`${dirname(resolved)}/`)
}

function runtimeAliases(paths: Record<string, unknown>): AliasEntry[] {
  const entries: AliasEntry[] = []
  for (const [specifier, targets] of Object.entries(paths)) {
    const target = Array.isArray(targets) ? targets[0] : undefined
    if (typeof target !== 'string' || specifier.includes('*') || target.includes('*')) continue
    if (specifier === '@deepseek-ai/dsh-client-store') continue
    const srcUrl = new URL(target.replace(/\/+$/u, ''), repositoryRoot)
    if (!existsSync(srcUrl)) continue
    const packageDirUrl = packageDirFromTarget(target)
    const manifestUrl = new URL('package.json', packageDirUrl)
    let built: string | undefined
    if (existsSync(manifestUrl)) {
      const pkg = JSON.parse(readFileSync(manifestUrl, 'utf8')) as { exports?: unknown; main?: unknown }
      const dotExport = typeof pkg.exports === 'string'
        ? pkg.exports
        : (pkg.exports !== null && typeof pkg.exports === 'object' ? (pkg.exports as Record<string, unknown>)['.'] : undefined)
      built = resolveBuiltFile(packageDirUrl, dotExport, pkg.main)
    }
    entries.push({ specifier, entry: built ?? srcEntryOf(fileURLToPath(srcUrl)) })
  }
  return entries
}

function nestedVendorAliases(): AliasEntry[] {
  const vendorRoot = new URL('vendor/dsh/vendor/', repositoryRoot)
  if (!existsSync(vendorRoot)) return []
  const entries: AliasEntry[] = []
  for (const directory of readdirSync(vendorRoot)) {
    const manifestUrl = new URL(`${directory}/package.json`, vendorRoot)
    const sourceUrl = new URL(`${directory}/src/`, vendorRoot)
    if (!existsSync(manifestUrl) || !existsSync(sourceUrl)) continue
    const pkg = JSON.parse(readFileSync(manifestUrl, 'utf8')) as { name?: unknown; exports?: unknown; main?: unknown }
    if (typeof pkg.name !== 'string' || pkg.name.length === 0) continue
    const packageDirUrl = new URL(`${directory}/`, vendorRoot)
    const dotExport = typeof pkg.exports === 'string'
      ? pkg.exports
      : (pkg.exports !== null && typeof pkg.exports === 'object' ? (pkg.exports as Record<string, unknown>)['.'] : undefined)
    const built = resolveBuiltFile(packageDirUrl, dotExport, pkg.main)
    entries.push({ specifier: pkg.name, entry: built ?? srcEntryOf(fileURLToPath(sourceUrl)) })
  }
  return entries
}

function subpathAliases(paths: Record<string, unknown>): AliasEntry[] {
  const entries: AliasEntry[] = []
  for (const [specifier, targets] of Object.entries(paths)) {
    const target = Array.isArray(targets) ? targets[0] : undefined
    if (typeof target !== 'string' || specifier.includes('*') || target.includes('*')) continue
    const packageDirUrl = packageDirFromTarget(target)
    const manifestUrl = new URL('package.json', packageDirUrl)
    if (!existsSync(manifestUrl)) continue
    const pkg = JSON.parse(readFileSync(manifestUrl, 'utf8')) as { exports?: Record<string, unknown> }
    for (const [sub, subTarget] of Object.entries(pkg.exports ?? {})) {
      if (sub === '.' || sub === './package.json') continue
      if (sub === './src/*') {
        const srcDir = new URL('src', packageDirUrl)
        if (existsSync(srcDir)) entries.push({ specifier: `${specifier}/src`, entry: fileURLToPath(srcDir) })
        continue
      }
      if (sub.includes('*')) continue
      const subName = sub.replace(/^\.\//, '')
      const built = resolveBuiltFile(packageDirUrl, subTarget)
      if (built !== undefined) {
        entries.push({ specifier: `${specifier}/${subName}`, entry: built, exact: true })
        continue
      }
      const candidates = [`src/${subName}.ts`, `src/${subName}.tsx`, `src/${subName}/index.ts`, `src/${subName}/index.tsx`]
      const hit = candidates.map(c => new URL(c, packageDirUrl)).find(url => existsSync(url))
      if (hit !== undefined) entries.push({ specifier: `${specifier}/${subName}`, entry: fileURLToPath(hit), exact: true })
    }
  }
  return entries
}

const hostDepAliases: AliasEntry[] = packageDependencyAliases(
  repositoryRoot,
  ['react-dom', 'react', 'yaml', 'semver', '@testing-library/react'],
).map(entry => ({ specifier: String(entry.find), entry: entry.replacement }))

const coreAliases: AliasEntry[] = cabinetCoreAliases(repositoryRoot).map(entry => ({
  specifier: entry.find instanceof RegExp ? entry.find.source.slice(1, -1).replace(/\\\//g, '/') : entry.find,
  entry: entry.replacement,
  exact: true,
}))

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const paths = tsxPaths()

export default defineConfig({
  test: {
    include: [
      'tests/**/*.spec.{ts,tsx}',
      'tests/**/*.e2e.ts',
      'tests/**/*.entry.ts',
      'tests/**/*.test.ts',
    ],
    exclude: [
      '**/node_modules/**',
      '**/vendor/**',
      'tests/fixtures/**',
      'tests/helpers/**',
    ],
    setupFiles: [fileURLToPath(new URL('./preload.ts', import.meta.url))],
    pool: 'forks',
    isolate: true,
    fileParallelism: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    maxWorkers: vitestWorkerBudget(),
    execArgv: process.allowedNodeEnvironmentFlags.has('--webstorage') ? ['--no-webstorage'] : [],
    testTimeout: 60_000,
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
      { specifier: 'react', entry: fileURLToPath(new URL('node_modules/react', repositoryRoot)), exact: true },
      { specifier: 'react/jsx-runtime', entry: fileURLToPath(new URL('node_modules/react/jsx-runtime', repositoryRoot)), exact: true },
      { specifier: 'react/jsx-dev-runtime', entry: fileURLToPath(new URL('node_modules/react/jsx-dev-runtime', repositoryRoot)), exact: true },
      ...coreAliases,
      ...subpathAliases(paths),
      ...runtimeAliases(paths),
      ...nestedVendorAliases(),
      ...hostDepAliases,
    ]
      .sort((left, right) => right.specifier.length - left.specifier.length)
      .map(entry => (entry.exact === true
        ? { find: entry.specifier, replacement: entry.entry }
        : { find: new RegExp(`^${escape(entry.specifier)}(?=/|$)`), replacement: entry.entry })),
  },
})
