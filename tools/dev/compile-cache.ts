/**
 * Project-level Node module compile cache helper (pure Node 24 erasable TS, zero deps).
 *
 * Without an explicit `NODE_COMPILE_CACHE`, tools that call `module.enableCompileCache()` (pnpm,
 * tsc) fall back to `os.tmpdir()/node-compile-cache`. Because this repo redirects `TMPDIR` into
 * `runtime/tmp/`, those caches fragment inside the scratch tree and get wiped by `pnpm sweep`,
 * while plain `node`/`tsx`/`dsh`/Vitest workers miss caching altogether.
 *
 * Policy (never creates directories — Node opens/writes best-effort so confined sandboxes degrade
 * silently to normal compilation without crashing or triggering approvals):
 *   1. Respect `NODE_DISABLE_COMPILE_CACHE` (non-empty and not `'0'`).
 *   2. Never overwrite an already-defined `NODE_COMPILE_CACHE` (including CI's runner temp path
 *      and an explicit empty-string `""` opt-out).
 *   3. Otherwise resolve `XDG_CACHE_HOME/node-compile-cache` or `HOME/.cache/node-compile-cache`.
 *      Never call `os.homedir()` so synthetic test envs without HOME stay clean.
 */
import { join } from 'node:path'

/** Subdirectory name used beneath `XDG_CACHE_HOME`, `$HOME/.cache`, or CI `runner.temp`. */
export const NODE_COMPILE_CACHE_DIRNAME = 'node-compile-cache'

function isCompileCacheDisabled(env: NodeJS.ProcessEnv): boolean {
  const raw = env.NODE_DISABLE_COMPILE_CACHE?.trim()
  return raw !== undefined && raw !== '' && raw !== '0'
}

/**
 * Compute the default project-level compile cache path from `env`, or `undefined` when disabled
 * or when neither `XDG_CACHE_HOME` nor `HOME`/`USERPROFILE` is set.
 */
export function defaultNodeCompileCacheDir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (isCompileCacheDisabled(env)) return undefined
  const xdg = env.XDG_CACHE_HOME?.trim()
  if (xdg !== undefined && xdg !== '') return join(xdg, NODE_COMPILE_CACHE_DIRNAME)
  const home = env.HOME?.trim() || env.USERPROFILE?.trim()
  if (home !== undefined && home !== '') return join(home, '.cache', NODE_COMPILE_CACHE_DIRNAME)
  return undefined
}

/**
 * Resolve the `NODE_COMPILE_CACHE` value to forward into a scrubbed/sandboxed child environment,
 * preserving explicit overrides (including `""` opt-out) and honoring `NODE_DISABLE_COMPILE_CACHE`.
 */
export function resolveInheritedCompileCache(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (isCompileCacheDisabled(env)) return undefined
  if (env.NODE_COMPILE_CACHE !== undefined) return env.NODE_COMPILE_CACHE
  return defaultNodeCompileCacheDir(env)
}

/**
 * Mutate `env` in place to default `NODE_COMPILE_CACHE` when unset. Never overwrites a defined
 * value (including `""`) and never creates the directory on disk.
 */
export function applyNodeCompileCacheEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.NODE_COMPILE_CACHE !== undefined) {
    return env.NODE_COMPILE_CACHE === '' ? undefined : env.NODE_COMPILE_CACHE
  }
  const resolved = defaultNodeCompileCacheDir(env)
  if (resolved !== undefined) env.NODE_COMPILE_CACHE = resolved
  return resolved
}

/**
 * Return a shallow copy of `env` with `NODE_COMPILE_CACHE` defaulted when unset.
 */
export function buildNodeCompileCacheEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env }
  applyNodeCompileCacheEnv(next)
  return next
}
