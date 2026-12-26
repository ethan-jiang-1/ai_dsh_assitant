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
import Module, { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, vi } from 'vitest'
import { swapDshHomeEnv } from '../../tools/dev/dsh-home-env.ts'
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

/**
 * Whether a fetch URL targets the official `/models` listing endpoint (BUG-866). Compares the
 * parsed hostname+pathname so query / trailing-slash / scheme spellings of the same endpoint
 * are all caught.
 * @param url - Fetch input URL string.
 * @returns True when the URL is the official models listing endpoint.
 */
export function isOfficialModelListingUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase().replace(/\.$/u, '')
    let pathname = parsed.pathname
    try { pathname = decodeURIComponent(pathname) } catch { /* literal percent path */ }
    return host === 'api.deepseek.com' && (pathname === '/models' || pathname === '/models/')
  } catch {
    return false
  }
}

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
    if (isOfficialModelListingUrl(url) && !isLive()) {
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

/**
 * Console output that describes a *defect*, not a caveat, and must therefore fail the test.
 *
 * React reports list-key collisions, prop-shape mistakes and render-phase order violations through
 * `console.error` and then renders anyway, so a suite can be 100% green while every render of a
 * panel emits "each child in a list should have a unique key". That is exactly how 25 key warnings
 * survived a whole campaign behind 589 passing tests. Making this class fatal is cheaper than
 * remembering to grep test logs.
 *
 * The list is deliberately narrow. Benign neighbours that also arrive via `console.error` — KaTeX
 * refusing quirks mode under happy-dom, unwrapped `act(...)` updates, and the malformed-markdown
 * fixture that asserts graceful degradation — are excluded, because a guard that fires on noise is
 * a guard people learn to bypass.
 */
export const DEFECT_CONSOLE_PATTERNS: readonly RegExp[] = [
  /unique "key" prop/,
  /Encountered two children with the same key/,
  /React does not recognize the `?[A-Za-z_$][\w$]*`? prop/,
  /Invalid prop/,
  /Failed prop type/,
  /Cannot update a component .* while rendering a different component/,
]

let defectHits: string[] = []
const guardedTargets = new WeakSet<object>()

/** Reset the per-test buffer (called automatically before every test). */
export function resetDefectConsoleHits(): void {
  defectHits = []
}

/** Drain the messages captured since the last reset. */
export function takeDefectConsoleHits(): readonly string[] {
  const hits = defectHits
  defectHits = []
  return hits
}

/**
 * Route `console.error` through the defect patterns while still printing everything.
 * @returns An uninstaller; repeated installs are harmless.
 */
export function installDefectConsoleGuard(target: Pick<Console, 'error'> = console): () => void {
  // Per-target, so a test can install it on its own stub while the real console stays guarded.
  if (guardedTargets.has(target)) return () => {}
  guardedTargets.add(target)
  const originalError = target.error.bind(target)
  target.error = (...args: unknown[]): void => {
    const text = args.map(arg => (typeof arg === 'string' ? arg : safeText(arg))).join(' ')
    if (DEFECT_CONSOLE_PATTERNS.some(pattern => pattern.test(text))) defectHits.push(text.slice(0, 400))
    originalError(...args)
  }
  return () => {
    target.error = originalError
    guardedTargets.delete(target)
  }
}

function safeText(value: unknown): string {
  try {
    return String(value)
  } catch {
    return '<unstringifiable>'
  }
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * One React per test process.
 *
 * A clean Linux install hoists a second React into `vendor/dsh/node_modules`. Vite aliases only
 * cover ESM imports; externalized CJS (`use-sync-external-store`, `react-dom`) resolves `react`
 * with Node's resolver, so vendored sources and the renderer end up on different copies and the
 * hooks dispatcher is null (`Cannot read properties of null (reading 'useRef')` — CI only, because
 * a warm macOS checkout happens to have no vendored copy).
 *
 * Redirect bare `react` / `react-dom` requires to the repo-root copy. Targets are resolved once,
 * BEFORE the resolver is patched — resolving inside the patched resolver would recurse.
 */
function installSingleReactResolver(root: string): () => void {
  const requireFromRoot = createRequire(path.join(root, 'package.json'))
  const targets = new Map<string, string>()
  for (const request of [
    'react', 'react/jsx-runtime', 'react/jsx-dev-runtime',
    'react-dom', 'react-dom/client', 'react-dom/server', 'react-dom/test-utils',
  ]) {
    try {
      targets.set(request, requireFromRoot.resolve(request))
    } catch { /* not installed in this workspace */ }
  }
  if (targets.size === 0) return () => {}
  type ResolveFilename = (request: string, ...rest: unknown[]) => string
  const original = Reflect.get(Module, '_resolveFilename') as ResolveFilename
  Reflect.set(Module, '_resolveFilename', (request: string, ...rest: unknown[]): string => {
    const target = targets.get(request)
    if (target !== undefined) return target
    return original.call(Module, request, ...rest)
  })
  return () => { Reflect.set(Module, '_resolveFilename', original) }
}

installSingleReactResolver(repoRoot)

const tmpRoot = path.join(repoRoot, 'runtime', 'tmp', 'vitest')
const workerBase = process.env.ASSISTANT_VITEST_RUN_DIR || tmpRoot
fs.mkdirSync(workerBase, { recursive: true })

clearAmbientProxyEnv(process.env)
installOfficialListingGuard(globalThis)
installDefectConsoleGuard()

beforeEach(() => {
  resetDefectConsoleHits()
})

afterEach(() => {
  vi.useRealTimers()
  const hits = takeDefectConsoleHits()
  if (hits.length === 0) return
  throw new Error(
    `defect-shaped console output during this test (${String(hits.length)}) — React reports these and then `
    + `renders anyway, so nothing else would have caught it:\n${hits.map(h => `  · ${h}`).join('\n')}`,
  )
})

const home = fs.mkdtempSync(path.join(workerBase, 'assistant-test-home-'))
swapDshHomeEnv(home)
process.env[TEST_HOME_ENV] = home
process.env.ASSISTANT_INHERIT_CREDENTIALS = '0'

process.on('exit', () => {
  try {
    fs.rmSync(home, { recursive: true, force: true })
  } catch {
    /* a leaked temp dir under runtime/tmp/ is reclaimed by pnpm sweep */
  }
})
