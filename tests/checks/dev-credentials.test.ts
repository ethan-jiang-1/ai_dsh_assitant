/**
 * Unit tests for DSH-native credential resolution and isolated `0600` staging
 * (`tools/dev/lib/dev-credentials.ts` over `@deepseek-ai/dsh-credentials-local`).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseCredentialsDocument } from '@deepseek-ai/dsh-credentials-local'
import {
  DEFAULT_DEEPSEEK_MODEL,
  describeCredentialSource,
  resolveDevDshHome,
  resolveDshLiveCredentials,
  stageIsolatedCredentials,
} from '../../tools/dev/lib/dev-credentials.ts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('DSH-native live credential resolution (tools/dev/lib/dev-credentials.ts)', () => {
  it('resolves DEEPSEEK_API_KEY from DSH version-1 .credentials.yaml and stages a minimal 0600 copy without unrelated secrets', () => {
    const root = makeTempDir('dsh-cred-api-')
    const devHome = join(root, 'runtime', 'harness-home')
    mkdirSync(join(devHome, 'profiles', 'dev'), { recursive: true })
    const credPath = join(devHome, '.credentials.yaml')
    const rawCreds = [
      'version: 1',
      'refs:',
      '  DEEPSEEK_API_KEY: sk-dsh-native-secret-123',
      '  OPENAI_API_KEY: sk-unrelated-should-not-leak',
      'records:',
      '  client-connection/browser-session:',
      '    kind: grant',
      '    payload:',
      '      token: browser-session-secret',
      '',
    ].join('\n')
    writeFileSync(credPath, rawCreds, { encoding: 'utf8', mode: 0o600 })
    writeFileSync(
      join(devHome, 'profiles', 'dev', 'cordis.patch.yml'),
      '- id: agent-default-model\n  config:\n    provider: deepseek-official\n    model: deepseek-v4-pro\n',
      'utf8',
    )

    const resolved = resolveDshLiveCredentials({ repoRoot: root, env: {} })
    expect(resolved).toBeDefined()
    if (!resolved) throw new Error('expected resolved credentials')
    expect(resolved.provider).toBe('deepseek-official')
    expect(resolved.source).toBe('dsh-credentials-file')
    expect(resolved.defaultModel).toBe('deepseek-v4-pro')
    expect(resolved.apiKey).toBe('sk-dsh-native-secret-123')

    const summary = describeCredentialSource(resolved)
    expect(summary).toContain('provider=deepseek-official')
    expect(summary).toContain('model=deepseek-v4-pro')
    expect(summary).not.toContain('sk-dsh-native-secret-123')

    const isolatedHome = join(root, 'isolated-trial')
    const stagedPath = stageIsolatedCredentials(isolatedHome, resolved)
    expect(existsSync(stagedPath)).toBe(true)
    if (process.platform !== 'win32') {
      expect(statSync(stagedPath).mode & 0o777).toBe(0o600)
    }
    const parsed = parseCredentialsDocument(readFileSync(stagedPath, 'utf8'), stagedPath)
    expect(parsed.refs.get('DEEPSEEK_API_KEY')).toBe('sk-dsh-native-secret-123')
    expect(parsed.refs.has('OPENAI_API_KEY')).toBe(false)
    expect(parsed.records.size).toBe(0)
    // Source dev credentials file stays untouched byte-for-byte.
    expect(readFileSync(credPath, 'utf8')).toBe(rawCreds)
  })

  it('resolves and stages deepseek-account OAuth grants when no API key is configured', () => {
    const root = makeTempDir('dsh-cred-acct-')
    const devHome = join(root, 'runtime', 'harness-home')
    mkdirSync(devHome, { recursive: true })
    const credPath = join(devHome, '.credentials.yaml')
    writeFileSync(
      credPath,
      [
        'version: 1',
        'records:',
        '  deepseek-account-platform/default:',
        '    kind: grant',
        '    payload:',
        '      version: 1',
        '      token: dsh-account-grant-xyz',
        '      issuer: https://platform.deepseek.com',
        '',
      ].join('\n'),
      { encoding: 'utf8', mode: 0o600 },
    )

    const resolved = resolveDshLiveCredentials({ repoRoot: root, env: {} })
    expect(resolved).toBeDefined()
    if (!resolved) throw new Error('expected resolved account credentials')
    expect(resolved.provider).toBe('deepseek-account')
    expect(resolved.source).toBe('dsh-account-grant')
    expect(resolved.defaultModel).toBe(DEFAULT_DEEPSEEK_MODEL)
    expect(describeCredentialSource(resolved)).not.toContain('dsh-account-grant-xyz')

    const isolatedHome = join(root, 'isolated-acct')
    const stagedPath = stageIsolatedCredentials(isolatedHome, resolved)
    const parsed = parseCredentialsDocument(readFileSync(stagedPath, 'utf8'), stagedPath)
    expect(parsed.refs.size).toBe(0)
    const stagedRecord = parsed.records.get('deepseek-account-platform/default')
    expect(stagedRecord).toEqual({
      kind: 'grant',
      payload: {
        version: 1,
        token: 'dsh-account-grant-xyz',
        issuer: 'https://platform.deepseek.com',
      },
    })
  })

  it('honors profile provider preference when both API key and account grant exist, and respects env > DSH store > .env.local precedence', () => {
    const root = makeTempDir('dsh-cred-prec-')
    const devHome = join(root, 'runtime', 'harness-home')
    mkdirSync(join(devHome, 'profiles', 'dev'), { recursive: true })
    writeFileSync(
      join(devHome, '.credentials.yaml'),
      [
        'version: 1',
        'refs:',
        '  DEEPSEEK_API_KEY: sk-from-store',
        'records:',
        '  deepseek-account-platform/default:',
        '    kind: grant',
        '    payload:',
        '      version: 1',
        '      token: acct-token',
        '      issuer: https://platform.deepseek.com',
        '',
      ].join('\n'),
      { encoding: 'utf8', mode: 0o600 },
    )
    writeFileSync(
      join(devHome, 'profiles', 'dev', 'cordis.patch.yml'),
      '- id: agent-default-model\n  config:\n    provider: deepseek-account\n    model: deepseek-flash\n',
      'utf8',
    )
    writeFileSync(join(root, '.env.local'), 'DEEPSEEK_API_KEY=sk-from-dotenv\n', 'utf8')

    // Profile preference selects deepseek-account over refs when env is absent.
    const fromProfile = resolveDshLiveCredentials({ repoRoot: root, env: {} })
    expect(fromProfile?.provider).toBe('deepseek-account')
    expect(fromProfile?.source).toBe('dsh-account-grant')

    // Explicit env override (e.g. CI) takes top precedence.
    const fromEnv = resolveDshLiveCredentials({
      repoRoot: root,
      env: { DEEPSEEK_API_KEY: 'sk-from-ci-env' },
    })
    expect(fromEnv?.provider).toBe('deepseek-official')
    expect(fromEnv?.source).toBe('env')
    expect(fromEnv?.apiKey).toBe('sk-from-ci-env')

    // Removing DSH credentials falls back to legacy .env.local.
    rmSync(join(devHome, '.credentials.yaml'))
    const fromDotEnv = resolveDshLiveCredentials({ repoRoot: root, env: {} })
    expect(fromDotEnv?.provider).toBe('deepseek-official')
    expect(fromDotEnv?.source).toBe('dotenv-local')
    expect(fromDotEnv?.apiKey).toBe('sk-from-dotenv')
  })

  it('obeys dual-home iron rule: uses ASSISTANT_DSH_HOME or runtime/harness-home and ignores ambient DSH_HOME', () => {
    const root = makeTempDir('dsh-cred-home-')
    const customHome = join(root, 'custom-dev-home')
    expect(resolveDevDshHome({ repoRoot: root, env: { DSH_HOME: '/some/ambient/daily/.dsh' } }))
      .toBe(join(root, 'runtime', 'harness-home'))
    expect(resolveDevDshHome({ repoRoot: root, env: { ASSISTANT_DSH_HOME: customHome, DSH_HOME: '/ignored' } }))
      .toBe(customHome)
  })

  it('BUG-949: stageIsolatedCredentials refuses symlink target without mutating target contents or mode', () => {
    const root = makeTempDir('dsh-cred-sym-')
    const targetHome = join(root, 'target-home')
    mkdirSync(targetHome, { recursive: true })
    const outsideFile = join(root, 'outside.txt')
    writeFileSync(outsideFile, 'KEEP_INTACT\n', { encoding: 'utf8', mode: 0o644 })
    symlinkSync(outsideFile, join(targetHome, '.credentials.yaml'))

    expect(() => stageIsolatedCredentials(targetHome, {
      provider: 'deepseek-official',
      defaultModel: DEFAULT_DEEPSEEK_MODEL,
      source: 'env',
      apiKey: 'sk-should-not-leak-to-symlink',
    })).toThrow(/symlink/u)
    expect(readFileSync(outsideFile, 'utf8')).toBe('KEEP_INTACT\n')
    if (process.platform !== 'win32') {
      expect(statSync(outsideFile).mode & 0o777).toBe(0o644)
    }

    // Trailing slash on a symlinked targetDshHome must still be rejected.
    const realDir = join(root, 'real-dir')
    const symHome = join(root, 'sym-home')
    mkdirSync(realDir, { recursive: true })
    symlinkSync(realDir, symHome)
    expect(() => stageIsolatedCredentials(`${symHome}/`, {
      provider: 'deepseek-official',
      defaultModel: DEFAULT_DEEPSEEK_MODEL,
      source: 'env',
      apiKey: 'sk-should-not-stage-into-symlink-dir',
    })).toThrow(/symlink/u)
  })
})
