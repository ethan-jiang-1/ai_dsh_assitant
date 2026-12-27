/**
 * Shared helpers for `checks/release/` smoke, parity, and compatibility matrix scripts.
 * Centralizes isolated sandbox creation, CLI argument parsing, process runners, tarball packing,
 * detached Web server URL polling/teardown, and uniform pass/fail exit reporting.
 */
import { execFileSync, spawn, spawnSync, type ChildProcess, type ExecFileSyncOptionsWithStringEncoding, type SpawnSyncOptionsWithStringEncoding, type SpawnSyncReturns } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveInheritedCompileCache } from '../../tools/dev/compile-cache.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

export interface PackageManifestJson {
  readonly name?: string
  readonly version?: string
  readonly dependencies?: Record<string, string>
  readonly peerDependencies?: Record<string, string>
  readonly engines?: Record<string, string>
  readonly dsh?: {
    readonly bundle?: { readonly patch?: unknown }
    readonly profile?: { readonly bundles?: readonly string[] }
  }
  readonly private?: boolean
}

export interface SmokeCliContext {
  readonly repoRoot: string
  readonly packageDir: string
  readonly packageName: string
  readonly version: string
  readonly argv: readonly string[]
  readonly keep: boolean
  readonly dshArgument: string | undefined
  readonly tarballArgument: string | undefined
  readonly option: (flag: string) => string | undefined
}

export function parseSmokeCliArgs(importMetaUrl: string, argv: readonly string[] = process.argv.slice(2)): SmokeCliContext {
  const repoRoot = resolve(dirname(fileURLToPath(importMetaUrl)), '..', '..')
  const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
  const manifest = readJsonFile(join(packageDir, 'package.json')) as PackageManifestJson
  const option = (flag: string): string | undefined => {
    const index = argv.indexOf(flag)
    return index === -1 ? undefined : argv[index + 1]
  }
  return {
    repoRoot,
    packageDir,
    packageName: manifest.name ?? 'dsh-smart-assistant',
    version: manifest.version ?? '0.0.0',
    argv,
    keep: argv.includes('--keep'),
    dshArgument: option('--dsh'),
    tarballArgument: option('--tarball'),
    option,
  }
}

export function readJsonFile(filePath: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
  return parsed
}

export interface SmokeReporter {
  readonly failures: string[]
  readonly blocked: string[]
  step(message: string): void
  ok(message: string): void
  fail(message: string): void
  finalize(keepDir: string | undefined, keep: boolean): never
}

export function createSmokeReporter(label: string): SmokeReporter {
  const failures: string[] = []
  const blocked: string[] = []
  return {
    failures,
    blocked,
    step(message: string): void {
      console.log(`\n▸ ${message}`)
    },
    ok(message: string): void {
      console.log(`  ok   ${message}`)
    },
    fail(message: string): void {
      failures.push(message)
      console.log(`  FAIL ${message}`)
    },
    finalize(keepDir: string | undefined, keep: boolean): never {
      if (keepDir !== undefined) {
        if (keep || failures.length > 0) console.log(`\nkept ${keepDir}`)
        else rmSync(keepDir, { recursive: true, force: true })
      }
      console.log('')
      if (failures.length > 0) {
        console.log(`${label}: ${failures.length} failure(s)`)
        process.exit(1)
      }
      if (blocked.length > 0) {
        console.log(`${label}: BLOCKED — ${blocked.join('; ')}`)
        process.exit(2)
      }
      console.log(`${label}: passed`)
      process.exit(0)
    },
  }
}

const DEFAULT_SMOKE_MAX_BUFFER = 32 * 1024 * 1024

export function runExec(
  command: string,
  args: readonly string[],
  options: Omit<ExecFileSyncOptionsWithStringEncoding, 'encoding'> = {},
): string {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: DEFAULT_SMOKE_MAX_BUFFER,
    ...options,
  })
}

export function runSpawn(
  command: string,
  args: readonly string[],
  options: Omit<SpawnSyncOptionsWithStringEncoding, 'encoding'> = {},
): SpawnSyncReturns<string> {
  return spawnSync(command, args, { encoding: 'utf8', maxBuffer: DEFAULT_SMOKE_MAX_BUFFER, ...options })
}

export interface AsyncSpawnResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
  readonly error?: Error
}

/** Run a child without blocking; used for concurrent lock probes. */
export function runAsync(
  command: string,
  args: readonly string[],
  options: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv } = {},
): Promise<AsyncSpawnResult> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout += chunk })
    child.stderr.on('data', (chunk: string) => { stderr += chunk })
    child.on('error', (error) =>{  resolvePromise({ status: null, stdout, stderr, error }) })
    child.on('close', (status) =>{  resolvePromise({ status, stdout, stderr }) })
  })
}

export function commandOutput(result: { readonly stdout?: string | null; readonly stderr?: string | null }): string {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

export function resolvePinnedDshCommand(
  repoRoot: string,
  dshOverride: string | undefined,
  { preferBuilt = false }: { readonly preferBuilt?: boolean } = {},
): { readonly command: string; readonly prefix: readonly string[] } {
  if (dshOverride !== undefined) return { command: dshOverride, prefix: [] }
  if (preferBuilt) {
    const builtBin = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'lib', 'bin.js')
    if (existsSync(builtBin)) {
      return { command: process.execPath, prefix: [builtBin] }
    }
  }
  const srcBin = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'src', 'bin.ts')
  if (!existsSync(srcBin)) {
    console.error(`vendor/dsh is not checked out (${srcBin} missing) — run \`git submodule update --init\``)
    process.exit(2)
  }
  return { command: process.execPath, prefix: ['--import', 'tsx/esm', srcBin] }
}

export interface IsolatedSmokeSandbox {
  readonly root: string
  readonly home: string
  readonly dshHome: string
  readonly agents: string
  readonly workspace: string
  readonly tmp: string
  readonly env: NodeJS.ProcessEnv
}

export function createIsolatedSmokeSandbox(purpose: string, prefix = 'run-'): IsolatedSmokeSandbox {
  const root = mkTmpDir(purpose, prefix)
  const home = join(root, 'home')
  const dshHome = join(root, 'dsh-home')
  const agents = join(root, 'agents')
  const workspace = join(root, 'workspace')
  const tmp = join(root, 'tmp')
  mkdirSync(home, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  mkdirSync(tmp, { recursive: true })
  const compileCache = resolveInheritedCompileCache(process.env)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    DSH_HOME: dshHome,
    DSH_AGENTS_HOME: agents,
    TMPDIR: tmp,
    // Corepack's pnpm cache is a tool cache, not user data. Point it at the caller's cache so a
    // clean HOME does not need the registry on every install smoke.
    COREPACK_HOME: process.env.COREPACK_HOME ?? join(homedir(), '.cache', 'node', 'corepack'),
    ...(compileCache !== undefined ? { NODE_COMPILE_CACHE: compileCache } : {}),
  }
  return { root, home, dshHome, agents, workspace, tmp, env }
}

export function packPluginTarball(packageDir: string, destinationDir: string): string {
  const packed = runExec('pnpm', ['pack', '--pack-destination', destinationDir], { cwd: packageDir })
    .trim()
    .split('\n')
    .filter(Boolean)
    .pop()
  if (packed === undefined) throw new Error('pnpm pack printed no tarball path')
  return isAbsolute(packed) ? packed : join(destinationDir, packed)
}

export async function waitForTokenUrl(logPath: string, timeoutMs: number, pollMs: number): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const text = existsSync(logPath) ? readFileSync(logPath, 'utf8') : ''
    const url = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(text)?.[0]
    if (url !== undefined) return url
    await new Promise(done => setTimeout(done, pollMs))
  }
  return undefined
}

export async function stopDetachedServer(server: ChildProcess | undefined, settleMs = 500): Promise<void> {
  if (server?.pid === undefined) return
  try { process.kill(-server.pid, 'SIGTERM') } catch { /* already gone */ }
  await new Promise(done => setTimeout(done, settleMs))
  try { process.kill(-server.pid, 'SIGKILL') } catch { /* already gone */ }
}
