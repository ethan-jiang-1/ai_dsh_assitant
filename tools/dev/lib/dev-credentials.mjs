/**
 * Single source of truth for resolving and staging DSH-native DeepSeek credentials across every
 * live test (`tests/live/`) and behavioral eval (`checks/eval/`) lane.
 *
 * Design:
 * - Reuses DSH's own `@deepseek-ai/dsh-credentials-local` parser (`parseCredentialsDocument`) —
 *   zero shadow regex parser.
 * - Supports BOTH official DSH authentication modes stored in `<devHome>/.credentials.yaml`:
 *     1. `deepseek-official`: `refs.DEEPSEEK_API_KEY`
 *     2. `deepseek-account`: `records['deepseek-account-platform/default']` (OAuth grant)
 * - Strictly honors the Dual-Home Iron Rule (Gate 9): resolves from `ASSISTANT_DSH_HOME` or
 *   `<repo>/runtime/harness-home`, NEVER silently falling back to the daily `~/.dsh`.
 * - Stages a minimal `0600` ephemeral `.credentials.yaml` inside each isolated test/trial home
 *   (`stageIsolatedCredentials`) so DSH's real `LocalCredentialProvider` authenticates natively
 *   without ever mutating `runtime/harness-home/.credentials.yaml` or leaking unrelated records.
 * - Never prints, logs, or returns raw secret values inside diagnostics.
 *
 * Precedence:
 *   1. Explicit `DEEPSEEK_API_KEY` env var (CI `.github/workflows/e2e.yml` or one-off shell override)
 *   2. DSH native `<devHome>/.credentials.yaml` (`refs.DEEPSEEK_API_KEY` / `deepseek-account` grant)
 *   3. Legacy `<repo>/.env.local` fallback
 *
 * @module tools/dev/lib/dev-credentials
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'yaml'
import {
  CREDENTIALS_FILENAME,
  DOCUMENT_VERSION,
  parseCredentialsDocument,
  renderFlatLayoutMigration,
} from '@deepseek-ai/dsh-credentials-local'

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const DEEPSEEK_API_KEY_REF = 'DEEPSEEK_API_KEY'
const DEEPSEEK_ACCOUNT_RECORD_KEY = 'deepseek-account-platform/default'
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash'

/**
 * @typedef {'deepseek-official' | 'deepseek-account'} DeepSeekProviderId
 */

/**
 * @typedef {{
 *   readonly kind: 'grant',
 *   readonly payload: unknown,
 * }} DeepSeekAccountGrantRecord
 */

/**
 * @typedef {{
 *   readonly provider: DeepSeekProviderId,
 *   readonly defaultModel: string,
 *   readonly source: 'dsh-credentials-file' | 'dsh-account-grant' | 'env' | 'dotenv-local',
 *   readonly sourcePath?: string,
 *   readonly baseURL?: string,
 *   readonly apiKey?: string,
 *   readonly accountGrantRecord?: DeepSeekAccountGrantRecord,
 * }} ResolvedDshLiveCredentials
 */

/**
 * @typedef {{
 *   readonly provider?: DeepSeekProviderId,
 *   readonly model?: string,
 *   readonly baseURL?: string,
 * }} DevProfileModelDefaults
 */

/** The default dev home's credential file (the daily `~/.dsh` is never read implicitly). */
export const DEV_CREDENTIALS_PATH = join(DEFAULT_REPO_ROOT, 'runtime', 'harness-home', CREDENTIALS_FILENAME)

/**
 * Resolve the isolated dev DSH home for credential lookup (`ASSISTANT_DSH_HOME` or `runtime/harness-home`).
 * Never inspects ambient `DSH_HOME` or `~/.dsh`.
 * @param {{ repoRoot?: string, env?: NodeJS.ProcessEnv }} [options]
 * @returns {string}
 */
export function resolveDevDshHome(options = {}) {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT
  const env = options.env ?? process.env
  const override = typeof env.ASSISTANT_DSH_HOME === 'string' ? env.ASSISTANT_DSH_HOME.trim() : ''
  return override !== '' ? resolve(override) : join(repoRoot, 'runtime', 'harness-home')
}

/**
 * Parse a DSH `.credentials.yaml` body via `@deepseek-ai/dsh-credentials-local` (`parseCredentialsDocument`),
 * transparently upgrading recognized pre-release flat documents in-memory only.
 * @param {string} text
 * @param {string} [filename]
 */
function parseDshCredentialsText(text, filename = CREDENTIALS_FILENAME) {
  const migrated = renderFlatLayoutMigration(text)
  return parseCredentialsDocument(migrated ?? text, filename)
}

/**
 * Read `DEEPSEEK_API_KEY` out of a DSH `.credentials.yaml` body using DSH's native parser.
 * @param {string} text
 * @param {string} [filename]
 * @returns {string | undefined}
 */
export function deepseekKeyFrom(text, filename = CREDENTIALS_FILENAME) {
  try {
    const doc = parseDshCredentialsText(text, filename)
    const value = doc.refs.get(DEEPSEEK_API_KEY_REF)?.trim()
    return value && value.length > 0 ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Read the dev profile's `agent-default-model` / `llm-deepseek` rows (if present) so live runs
 * follow the provider and model the user configured in DSH instead of guessing.
 * @param {{ devHome: string, profile?: string }} input
 * @returns {DevProfileModelDefaults}
 */
export function readDevProfileModelDefaults({ devHome, profile = 'dev' }) {
  const patchPath = join(devHome, 'profiles', profile, 'cordis.patch.yml')
  if (!existsSync(patchPath)) return {}
  try {
    const raw = readFileSync(patchPath, 'utf8')
    const parsed = yaml.parse(raw)
    if (!Array.isArray(parsed)) return {}
    /** @type {DeepSeekProviderId | undefined} */
    let provider
    /** @type {string | undefined} */
    let model
    /** @type {string | undefined} */
    let baseURL
    for (const row of parsed) {
      if (!row || typeof row !== 'object') continue
      const entry = /** @type {Record<string, unknown>} */ (row)
      const cfg = (entry.config && typeof entry.config === 'object')
        ? /** @type {Record<string, unknown>} */ (entry.config)
        : undefined
      if (!cfg) continue
      if (entry.id === 'agent-default-model') {
        if (cfg.provider === 'deepseek-official' || cfg.provider === 'deepseek-account') {
          provider = cfg.provider
        }
        if (typeof cfg.model === 'string' && cfg.model.trim() !== '') {
          model = cfg.model.trim()
        }
      } else if (entry.id === 'llm-deepseek' && typeof cfg.baseURL === 'string' && cfg.baseURL.trim() !== '') {
        baseURL = cfg.baseURL.trim()
      }
    }
    return {
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      ...(baseURL ? { baseURL } : {}),
    }
  } catch {
    return {}
  }
}

/**
 * Parse `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` from a legacy `.env.local` file.
 * @param {string} text
 * @returns {{ apiKey?: string, baseURL?: string }}
 */
function parseDotEnvLocal(text) {
  let apiKey = ''
  let baseURL = ''
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const k = trimmed.slice(0, eq).trim()
    const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/gu, '')
    if (k === 'DEEPSEEK_API_KEY' && v !== '') apiKey = v
    if (k === 'DEEPSEEK_BASE_URL' && v !== '') baseURL = v
  }
  return {
    ...(apiKey !== '' ? { apiKey } : {}),
    ...(baseURL !== '' ? { baseURL } : {}),
  }
}

/**
 * Resolve DSH-native DeepSeek credentials for live tests and live behavioral evals.
 *
 * @param {{
 *   repoRoot?: string,
 *   env?: NodeJS.ProcessEnv,
 *   devHome?: string,
 *   credentialsPath?: string,
 *   envLocalPath?: string,
 *   profile?: string,
 * }} [options]
 * @returns {ResolvedDshLiveCredentials | undefined}
 */
export function resolveDshLiveCredentials(options = {}) {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT
  const env = options.env ?? process.env
  const devHome = options.devHome ?? resolveDevDshHome({ repoRoot, env })
  const credPath = options.credentialsPath ?? join(devHome, CREDENTIALS_FILENAME)
  const envLocalPath = options.envLocalPath ?? join(repoRoot, '.env.local')
  const profileDefaults = readDevProfileModelDefaults({ devHome, profile: options.profile ?? 'dev' })
  const envBaseUrl = typeof env.DEEPSEEK_BASE_URL === 'string' && env.DEEPSEEK_BASE_URL.trim() !== ''
    ? env.DEEPSEEK_BASE_URL.trim()
    : undefined
  const baseURL = envBaseUrl ?? profileDefaults.baseURL
  const defaultModel = profileDefaults.model ?? DEFAULT_DEEPSEEK_MODEL

  // 1. Explicit env var (CI `.github/workflows/e2e.yml` or explicit shell override)
  const envApiKey = typeof env.DEEPSEEK_API_KEY === 'string' ? env.DEEPSEEK_API_KEY.trim() : ''
  if (envApiKey !== '') {
    return {
      provider: 'deepseek-official',
      defaultModel,
      source: 'env',
      apiKey: envApiKey,
      ...(baseURL ? { baseURL } : {}),
    }
  }

  // 2. DSH native `.credentials.yaml` store (API key ref and/or DeepSeek Account OAuth grant)
  if (existsSync(credPath)) {
    const raw = readFileSync(credPath, 'utf8')
    const doc = parseDshCredentialsText(raw, credPath)
    const storedApiKey = doc.refs.get(DEEPSEEK_API_KEY_REF)?.trim() ?? ''
    const storedGrant = doc.records.get(DEEPSEEK_ACCOUNT_RECORD_KEY)
    const accountGrantRecord = storedGrant?.kind === 'grant'
      ? /** @type {DeepSeekAccountGrantRecord} */ ({ kind: 'grant', payload: storedGrant.payload })
      : undefined

    const preferAccount = profileDefaults.provider === 'deepseek-account'
    if (preferAccount && accountGrantRecord !== undefined) {
      return {
        provider: 'deepseek-account',
        defaultModel,
        source: 'dsh-account-grant',
        sourcePath: credPath,
        accountGrantRecord,
        ...(baseURL ? { baseURL } : {}),
      }
    }
    if (storedApiKey !== '') {
      return {
        provider: 'deepseek-official',
        defaultModel,
        source: 'dsh-credentials-file',
        sourcePath: credPath,
        apiKey: storedApiKey,
        ...(baseURL ? { baseURL } : {}),
      }
    }
    if (accountGrantRecord !== undefined) {
      return {
        provider: 'deepseek-account',
        defaultModel,
        source: 'dsh-account-grant',
        sourcePath: credPath,
        accountGrantRecord,
        ...(baseURL ? { baseURL } : {}),
      }
    }
  }

  // 3. Legacy `.env.local` fallback
  if (existsSync(envLocalPath)) {
    const parsed = parseDotEnvLocal(readFileSync(envLocalPath, 'utf8'))
    if (parsed.apiKey) {
      const effectiveBaseUrl = baseURL ?? parsed.baseURL
      return {
        provider: 'deepseek-official',
        defaultModel,
        source: 'dotenv-local',
        sourcePath: envLocalPath,
        apiKey: parsed.apiKey,
        ...(effectiveBaseUrl ? { baseURL: effectiveBaseUrl } : {}),
      }
    }
  }

  return undefined
}

/**
 * Write a minimal, owner-only (`0600`) DSH `version: 1` `.credentials.yaml` inside an isolated
 * test or eval `DSH_HOME` so `@deepseek-ai/dsh-credentials-local` authenticates natively without
 * ever writing back to `runtime/harness-home/.credentials.yaml` or carrying unrelated secrets.
 *
 * @param {string} targetDshHome
 * @param {ResolvedDshLiveCredentials} creds
 * @returns {string} Absolute path to the staged `.credentials.yaml`.
 */
export function stageIsolatedCredentials(targetDshHome, creds) {
  mkdirSync(targetDshHome, { recursive: true, mode: 0o700 })
  const targetPath = join(targetDshHome, CREDENTIALS_FILENAME)
  /** @type {Record<string, unknown>} */
  const doc = { version: DOCUMENT_VERSION }
  if (creds.provider === 'deepseek-account' && creds.accountGrantRecord !== undefined) {
    doc.records = {
      [DEEPSEEK_ACCOUNT_RECORD_KEY]: {
        kind: 'grant',
        payload: creds.accountGrantRecord.payload,
      },
    }
  } else if (creds.apiKey !== undefined && creds.apiKey !== '') {
    doc.refs = {
      [DEEPSEEK_API_KEY_REF]: creds.apiKey,
    }
  } else {
    throw new Error(`stageIsolatedCredentials: missing credential payload for provider "${creds.provider}"`)
  }
  const serialized = yaml.stringify(doc)
  writeFileSync(targetPath, serialized, { encoding: 'utf8', mode: 0o600 })
  if (process.platform !== 'win32') {
    chmodSync(targetPath, 0o600)
  }
  return targetPath
}

/**
 * Format a concise, secret-free diagnostic summary of resolved credentials for logs/reports.
 * @param {ResolvedDshLiveCredentials} creds
 * @returns {string}
 */
export function describeCredentialSource(creds) {
  return `provider=${creds.provider} model=${creds.defaultModel} source=${creds.source}`
}

/**
 * The env patch a child process needs, or `{}` when the caller already exported the key.
 * Retained for backward compatibility with callers that only consume `DEEPSEEK_API_KEY`.
 * @param {{ env?: NodeJS.ProcessEnv, path?: string, exists?: (path: string) => boolean, read?: (path: string) => string }} [options]
 * @returns {{ DEEPSEEK_API_KEY?: string }}
 */
export function credentialEnv({ env = process.env, path = DEV_CREDENTIALS_PATH, exists = existsSync, read = file => readFileSync(file, 'utf8') } = {}) {
  if (typeof env.DEEPSEEK_API_KEY === 'string' && env.DEEPSEEK_API_KEY !== '') return {}
  if (!exists(path)) return {}
  const key = deepseekKeyFrom(read(path), path)
  return key === undefined ? {} : { DEEPSEEK_API_KEY: key }
}

/**
 * The resolved API key (env first, then the dev home), or undefined. Callers must not log it.
 * @param {{ env?: NodeJS.ProcessEnv, path?: string, exists?: (path: string) => boolean, read?: (path: string) => string }} [options]
 * @returns {string | undefined}
 */
export function deepseekKey(options = {}) {
  const env = options.env ?? process.env
  const fromEnv = typeof env.DEEPSEEK_API_KEY === 'string' ? env.DEEPSEEK_API_KEY.trim() : ''
  if (fromEnv !== '') return fromEnv
  return Object.values(credentialEnv(options))[0]
}
