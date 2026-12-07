/**
 * Test-only preload: every Vitest worker file gets its own empty sealed DSH_HOME
 * under `<repo>/runtime/tmp/vitest/`, strips ambient proxy env vars so local
 * Clash/squid setups never hijack localhost fixtures, and blocks accidental
 * production `https://api.deepseek.com/models` listing calls outside `tests/live/`.
 *
 * Overrides `DSH_HOME` unconditionally so no suite can accidentally read the
 * developer's default `~/.dsh` or persistent `runtime/harness-home`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEST_HOME_ENV } from './home.ts'

export const PROXY_ENV_VARS = Object.freeze([
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'no_proxy',
  'NODE_USE_ENV_PROXY',
])

export const OFFICIAL_MODEL_LISTING_URL = 'https://api.deepseek.com/models'

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Strip ambient proxy variables from `env` unless explicitly opted in.
 */
export function clearAmbientProxyEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.ASSISTANT_TEST_KEEP_PROXY === '1') return []
  const cleared: string[] = []
  for (const name of PROXY_ENV_VARS) {
    if (env[name] === undefined) continue
    cleared.push(name)
    Reflect.deleteProperty(env, name)
  }
  return cleared
}

/**
 * Guard non-live Vitest suites from reaching the official DeepSeek `/models` listing
 * endpoint (adapted from `vendor/dsh/scripts/test-official-listing-guard.ts`).
 */
export function installOfficialListingGuard(
  targetGlobal: { fetch?: typeof fetch } = globalThis,
  options: { readonly isLiveRun?: () => boolean } = {},
): () => void {
  const originalFetch = targetGlobal.fetch
  if (typeof originalFetch !== 'function') return () => {}
  const isLive = options.isLiveRun ?? (() => {
    if (process.env.ASSISTANT_LIVE_TEST === '1') return true
    const maybeExpect: unknown = Reflect.get(targetGlobal, 'expect')
    const getState = isRecord(maybeExpect) && typeof maybeExpect.getState === 'function' ? maybeExpect.getState : undefined
    const state: unknown = getState?.()
    const testPath = isRecord(state) && typeof state.testPath === 'string' ? state.testPath : ''
    return /[\\/]tests[\\/]live[\\/]/.test(testPath)
  })
  const guardedFetch: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input
    if (url === OFFICIAL_MODEL_LISTING_URL && !isLive()) {
      return Promise.reject(
        new TypeError(`unit suites must not reach ${OFFICIAL_MODEL_LISTING_URL}; answer it with a fetch stub`),
      )
    }
    return originalFetch.call(targetGlobal, input, init)
  }
  targetGlobal.fetch = guardedFetch
  return () => {
    if (targetGlobal.fetch === guardedFetch) targetGlobal.fetch = originalFetch
  }
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const tmpRoot = path.join(repoRoot, 'runtime', 'tmp', 'vitest')
const workerBase = process.env.ASSISTANT_VITEST_RUN_DIR || tmpRoot
fs.mkdirSync(workerBase, { recursive: true })

clearAmbientProxyEnv(process.env)
installOfficialListingGuard(globalThis)

const home = fs.mkdtempSync(path.join(workerBase, 'assistant-test-home-'))
process.env.DSH_HOME = home
process.env[TEST_HOME_ENV] = home
process.env.ASSISTANT_INHERIT_CREDENTIALS = '0'

process.on('exit', () => {
  try {
    fs.rmSync(home, { recursive: true, force: true })
  } catch {
    /* a leaked temp dir under runtime/tmp/ is reclaimed by pnpm sweep */
  }
})
