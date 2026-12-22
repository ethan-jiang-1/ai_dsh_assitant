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
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'yaml'
import {
  CREDENTIALS_FILENAME,
  DOCUMENT_VERSION,
  parseCredentialsDocument,
  renderFlatLayoutMigration,
  type CredentialsDocument,
} from '@deepseek-ai/dsh-credentials-local'

const DEFAULT_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const DEEPSEEK_API_KEY_REF = 'DEEPSEEK_API_KEY'
const DEEPSEEK_ACCOUNT_RECORD_KEY = 'deepseek-account-platform/default'
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash'

export type DeepSeekProviderId = 'deepseek-official' | 'deepseek-account'

export interface DeepSeekAccountGrantRecord {
  readonly kind: 'grant'
  readonly payload: unknown
}

export interface ResolvedDshLiveCredentials {
  readonly provider: DeepSeekProviderId
  readonly defaultModel: string
  readonly source: 'dsh-credentials-file' | 'dsh-account-grant' | 'env' | 'dotenv-local'
  readonly sourcePath?: string
  readonly baseURL?: string
  readonly apiKey?: string
  readonly accountGrantRecord?: DeepSeekAccountGrantRecord
}

export interface DevProfileModelDefaults {
  readonly provider?: DeepSeekProviderId
  readonly model?: string
  readonly baseURL?: string
}

/** The default dev home's credential file (the daily `~/.dsh` is never read implicitly). */
export const DEV_CREDENTIALS_PATH = join(DEFAULT_REPO_ROOT, 'runtime', 'harness-home', CREDENTIALS_FILENAME)

/**
 * Resolve the isolated dev DSH home for credential lookup (`ASSISTANT_DSH_HOME` or `runtime/harness-home`).
 * Never inspects ambient `DSH_HOME` or `~/.dsh`.
 */
export function resolveDevDshHome(options: {
  readonly repoRoot?: string
  readonly env?: NodeJS.ProcessEnv
} = {}): string {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT
  const env = options.env ?? process.env
  const override = typeof env.ASSISTANT_DSH_HOME === 'string' ? env.ASSISTANT_DSH_HOME.trim() : ''
  return override !== '' ? resolve(override) : join(repoRoot, 'runtime', 'harness-home')
}

/**
 * Parse a DSH `.credentials.yaml` body via `@deepseek-ai/dsh-credentials-local` (`parseCredentialsDocument`),
 * transparently upgrading recognized pre-release flat documents in-memory only.
 */
function parseDshCredentialsText(text: string, filename = CREDENTIALS_FILENAME): CredentialsDocument {
  const migrated = renderFlatLayoutMigration(text)
  return parseCredentialsDocument(migrated ?? text, filename)
}

/**
 * Read `DEEPSEEK_API_KEY` out of a DSH `.credentials.yaml` body using DSH's native parser.
 */
export function deepseekKeyFrom(text: string, filename = CREDENTIALS_FILENAME): string | undefined {
  try {
    const doc = parseDshCredentialsText(text, filename)
    const value = doc.refs.get(DEEPSEEK_API_KEY_REF)?.trim()
    return value !== undefined && value.length > 0 ? value : undefined
  } catch {
    return undefined
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Read the dev profile's `agent-default-model` / `llm-deepseek` rows (if present) so live runs
 * follow the provider and model the user configured in DSH instead of guessing.
 */
export function readDevProfileModelDefaults({
  devHome,
  profile = 'dev',
}: {
  readonly devHome: string
  readonly profile?: string
}): DevProfileModelDefaults {
  const patchPath = join(devHome, 'profiles', profile, 'cordis.patch.yml')
  if (!existsSync(patchPath)) return {}
  try {
    const raw = readFileSync(patchPath, 'utf8')
    const parsed: unknown = yaml.parse(raw)
    if (!Array.isArray(parsed)) return {}
    let provider: DeepSeekProviderId | undefined
    let model: string | undefined
    let baseURL: string | undefined
    for (const row of parsed) {
      if (!isRecord(row)) continue
      const cfg = isRecord(row.config) ? row.config : undefined
      if (!cfg) continue
      if (row.id === 'agent-default-model') {
        if (cfg.provider === 'deepseek-official' || cfg.provider === 'deepseek-account') {
          provider = cfg.provider
        }
        if (typeof cfg.model === 'string' && cfg.model.trim() !== '') {
          model = cfg.model.trim()
        }
      } else if (row.id === 'llm-deepseek' && typeof cfg.baseURL === 'string' && cfg.baseURL.trim() !== '') {
        baseURL = cfg.baseURL.trim()
      }
    }
    return {
      ...(provider !== undefined ? { provider } : {}),
      ...(model !== undefined ? { model } : {}),
      ...(baseURL !== undefined ? { baseURL } : {}),
    }
  } catch {
    return {}
  }
}

/**
 * Parse `DEEPSEEK_API_KEY` / `DEEPSEEK_BASE_URL` from a legacy `.env.local` file.
 */
function parseDotEnvLocal(text: string): { readonly apiKey?: string; readonly baseURL?: string } {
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
 */
export function resolveDshLiveCredentials(options: {
  readonly repoRoot?: string
  readonly env?: NodeJS.ProcessEnv
  readonly devHome?: string
  readonly credentialsPath?: string
  readonly envLocalPath?: string
  readonly profile?: string
} = {}): ResolvedDshLiveCredentials | undefined {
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
      ...(baseURL !== undefined ? { baseURL } : {}),
    }
  }

  // 2. DSH native `.credentials.yaml` store (API key ref and/or DeepSeek Account OAuth grant)
  if (existsSync(credPath)) {
    const raw = readFileSync(credPath, 'utf8')
    const doc = parseDshCredentialsText(raw, credPath)
    const storedApiKey = doc.refs.get(DEEPSEEK_API_KEY_REF)?.trim() ?? ''
    const storedGrant = doc.records.get(DEEPSEEK_ACCOUNT_RECORD_KEY)
    const accountGrantRecord: DeepSeekAccountGrantRecord | undefined = storedGrant?.kind === 'grant'
      ? { kind: 'grant', payload: storedGrant.payload }
      : undefined

    const preferAccount = profileDefaults.provider === 'deepseek-account'
    if (preferAccount && accountGrantRecord !== undefined) {
      return {
        provider: 'deepseek-account',
        defaultModel,
        source: 'dsh-account-grant',
        sourcePath: credPath,
        accountGrantRecord,
        ...(baseURL !== undefined ? { baseURL } : {}),
      }
    }
    if (storedApiKey !== '') {
      return {
        provider: 'deepseek-official',
        defaultModel,
        source: 'dsh-credentials-file',
        sourcePath: credPath,
        apiKey: storedApiKey,
        ...(baseURL !== undefined ? { baseURL } : {}),
      }
    }
    if (accountGrantRecord !== undefined) {
      return {
        provider: 'deepseek-account',
        defaultModel,
        source: 'dsh-account-grant',
        sourcePath: credPath,
        accountGrantRecord,
        ...(baseURL !== undefined ? { baseURL } : {}),
      }
    }
  }

  // 3. Legacy `.env.local` fallback
  if (existsSync(envLocalPath)) {
    const parsed = parseDotEnvLocal(readFileSync(envLocalPath, 'utf8'))
    if (parsed.apiKey !== undefined) {
      const effectiveBaseUrl = baseURL ?? parsed.baseURL
      return {
        provider: 'deepseek-official',
        defaultModel,
        source: 'dotenv-local',
        sourcePath: envLocalPath,
        apiKey: parsed.apiKey,
        ...(effectiveBaseUrl !== undefined ? { baseURL: effectiveBaseUrl } : {}),
      }
    }
  }

  return undefined
}

/**
 * Write a minimal, owner-only (`0600`) DSH `version: 1` `.credentials.yaml` inside an isolated
 * test or eval `DSH_HOME` so `@deepseek-ai/dsh-credentials-local` authenticates natively without
 * ever writing back to `runtime/harness-home/.credentials.yaml` or carrying unrelated secrets.
 */
export function stageIsolatedCredentials(targetDshHome: string, creds: ResolvedDshLiveCredentials): string {
  // Normalize so a trailing slash cannot bypass POSIX `lstatSync(...).isSymbolicLink()`.
  const normalizedHome = resolve(targetDshHome)
  mkdirSync(normalizedHome, { recursive: true, mode: 0o700 })
  if (lstatSync(normalizedHome).isSymbolicLink()) {
    throw new Error(`stageIsolatedCredentials: refusing to stage into symlinked directory "${normalizedHome}"`)
  }
  const targetPath = join(normalizedHome, CREDENTIALS_FILENAME)
  let existingIsSymlink = false
  try { existingIsSymlink = lstatSync(targetPath).isSymbolicLink() } catch { /* absent */ }
  if (existingIsSymlink) {
    throw new Error(`stageIsolatedCredentials: refusing to overwrite symlink "${targetPath}"`)
  }
  const doc: Record<string, unknown> = { version: DOCUMENT_VERSION }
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
  // BUG-949: atomic exclusive temp file + rename so we never follow or chmod a symlink target.
  const tmpPath = `${targetPath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    if (process.platform !== 'win32') {
      chmodSync(tmpPath, 0o600)
    }
    renameSync(tmpPath, targetPath)
  } finally {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true })
  }
  return targetPath
}

/**
 * Format a concise, secret-free diagnostic summary of resolved credentials for logs/reports.
 */
export function describeCredentialSource(creds: ResolvedDshLiveCredentials): string {
  return `provider=${creds.provider} model=${creds.defaultModel} source=${creds.source}`
}

export interface CredentialLookupOptions {
  readonly env?: NodeJS.ProcessEnv
  readonly path?: string
  readonly exists?: (path: string) => boolean
  readonly read?: (path: string) => string
}

/**
 * The env patch a child process needs, or `{}` when the caller already exported the key.
 * Retained for backward compatibility with callers that only consume `DEEPSEEK_API_KEY`.
 */
export function credentialEnv({
  env = process.env,
  path = DEV_CREDENTIALS_PATH,
  exists = existsSync,
  read = file => readFileSync(file, 'utf8'),
}: CredentialLookupOptions = {}): { readonly DEEPSEEK_API_KEY?: string } {
  if (typeof env.DEEPSEEK_API_KEY === 'string' && env.DEEPSEEK_API_KEY !== '') return {}
  if (!exists(path)) return {}
  const key = deepseekKeyFrom(read(path), path)
  return key === undefined ? {} : { DEEPSEEK_API_KEY: key }
}

/**
 * The resolved API key (env first, then the dev home), or undefined. Callers must not log it.
 */
export function deepseekKey(options: CredentialLookupOptions = {}): string | undefined {
  const env = options.env ?? process.env
  const fromEnv = typeof env.DEEPSEEK_API_KEY === 'string' ? env.DEEPSEEK_API_KEY.trim() : ''
  if (fromEnv !== '') return fromEnv
  const found = Object.values(credentialEnv(options))[0]
  return typeof found === 'string' ? found : undefined
}
