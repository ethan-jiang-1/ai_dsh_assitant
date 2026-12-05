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

export const DEFAULT_DEEPSEEK_MODEL: string
export const DEV_CREDENTIALS_PATH: string

export function resolveDevDshHome(options?: {
  repoRoot?: string
  env?: NodeJS.ProcessEnv
}): string

export function deepseekKeyFrom(text: string, filename?: string): string | undefined

export function readDevProfileModelDefaults(input: {
  devHome: string
  profile?: string
}): DevProfileModelDefaults

export function resolveDshLiveCredentials(options?: {
  repoRoot?: string
  env?: NodeJS.ProcessEnv
  devHome?: string
  credentialsPath?: string
  envLocalPath?: string
  profile?: string
}): ResolvedDshLiveCredentials | undefined

export function stageIsolatedCredentials(
  targetDshHome: string,
  creds: ResolvedDshLiveCredentials,
): string

export function describeCredentialSource(creds: ResolvedDshLiveCredentials): string

export function credentialEnv(options?: {
  env?: NodeJS.ProcessEnv
  path?: string
  exists?: (path: string) => boolean
  read?: (path: string) => string
}): { DEEPSEEK_API_KEY?: string }

export function deepseekKey(options?: {
  env?: NodeJS.ProcessEnv
  path?: string
  exists?: (path: string) => boolean
  read?: (path: string) => string
}): string | undefined
