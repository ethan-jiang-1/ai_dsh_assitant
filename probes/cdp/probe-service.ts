/**
 * Self-hosted service orchestration for browser probes: stop stale services, spawn the
 * real DSH web service against an isolated probe home, wait for its URL, and tear it down on exit.
 *
 * Why spawn the vendor CLI bin directly (not the `tools/dev/dsh.ts` launcher): the launcher
 * is a parameter pass-through, so SIGTERM through it can kill only the launcher and orphan
 * the real service still holding locks on the probe home. Hard rule 1 allows tooling to set
 * DSH_HOME explicitly to a scratch home under `runtime/tmp/`.
 *
 * Stale pid files only survive a crash (normal exits remove theirs), so stopping every
 * registered probe service before spawning keeps a shared probe home clean.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { buildNodeCompileCacheEnv } from '../../tools/dev/compile-cache.ts'
import { chooseLaunchMode } from '../../tools/dev/launch-mode.ts'
import { readVendorStamp } from '../../tools/dev/vendor-stamp.ts'
import { sleep } from './probe-utils.ts'

export interface StartProbeServiceOptions {
  readonly repoRoot: string
  readonly home: string
  readonly pidName: string
  readonly patch?: string
  readonly extraEnv?: Readonly<Record<string, string>>
}

export interface StartedProbeService {
  readonly service: ChildProcess
  readonly url: string
  readonly pidFile: string
  readonly logPath: string
}

export interface RegisterProbeTeardownOptions {
  readonly service: ChildProcess
  readonly pidFile: string
  readonly getBrowser: () => { close?: () => void } | undefined
  readonly keepService?: boolean
}

/** Default pid files registered in a probe home — pass extra names via `stopStaleProbeServices`. */
export const PROBE_SERVICE_PID_FILES = ['.cabinet-probe-service.pid']

/**
 * Check whether `pid` is a positive live DSH/tsx probe service process (never kill pid<=0 or recycled pids).
 */
function isOwnedProbePid(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
  } catch (err) {
    if (!(typeof err === 'object' && err !== null && 'code' in err && err.code === 'EPERM')) return false
  }
  try {
    const command = execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return /(?:bin\.[jt]s|\btsx\b|dsh(?:\.m?[jt]s)?)/u.test(command)
  } catch {
    return false
  }
}

/**
 * SIGTERM every registered stale probe service on a home and clear its pid file.
 */
export function stopStaleProbeServices(home: string, extraPidFiles: readonly string[] = []): void {
  for (const pidName of new Set([...PROBE_SERVICE_PID_FILES, ...extraPidFiles])) {
    const pidFile = join(home, pidName)
    if (existsSync(pidFile)) {
      const raw = readFileSync(pidFile, 'utf8').trim()
      const stale = raw === '' ? Number.NaN : Number(raw)
      if (isOwnedProbePid(stale)) {
        try { process.kill(stale, 'SIGTERM') } catch { /* already gone */ }
      }
      rmSync(pidFile, { force: true })
    }
  }
}

/**
 * Count session directories under a home's `sessions/` tree — the single-session guard's
 * server-side verdict. A fresh home has no `sessions/` at all: zero is the correct answer,
 * not an error.
 */
export function countSessions(home: string): number {
  const root = join(home, 'sessions')
  if (!existsSync(root)) return 0
  let count = 0
  for (const workspace of readdirSync(root, { withFileTypes: true })) {
    if (!workspace.isDirectory()) continue
    for (const entry of readdirSync(join(root, workspace.name), { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith('session-')) count += 1
    }
  }
  return count
}

function resolveVendorCliSpawnArgs(repoRoot: string, cliArgs: readonly string[]): string[] {
  const builtBin = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'lib', 'bin.js')
  const vendorBin = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'src', 'bin.ts')
  const upstreamPath = join(repoRoot, 'vendor', 'UPSTREAM.md')
  const built = existsSync(builtBin)
  const builtMtime = built ? statSync(builtBin).mtimeMs : undefined
  const recordMtime = existsSync(upstreamPath) ? statSync(upstreamPath).mtimeMs : undefined
  const recordedSha = existsSync(upstreamPath) ? readFileSync(upstreamPath, 'utf8') : undefined
  let headSha: string | undefined
  try {
    headSha = execFileSync('git', ['-C', join(repoRoot, 'vendor', 'dsh'), 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    headSha = undefined
  }
  const decision = chooseLaunchMode({
    fromSource: process.env.ASSISTANT_DSH_FROM_SOURCE === '1',
    built,
    builtMtime,
    recordMtime,
    recordedSha,
    headSha,
    stampSha: readVendorStamp(repoRoot)?.vendorSha,
  })
  if (decision.mode === 'built') {
    return [builtBin, ...cliArgs]
  }
  const tsxEntry = import.meta.resolve('tsx/esm')
  return ['--import', tsxEntry, vendorBin, ...cliArgs]
}

/**
 * Spawn the real web service against a probe home and wait for its URL line.
 */
export async function startProbeService({
  repoRoot,
  home,
  pidName,
  patch,
  extraEnv = {},
}: StartProbeServiceOptions): Promise<StartedProbeService> {
  const spawnArgs = resolveVendorCliSpawnArgs(repoRoot, [
    '--profile', 'dev',
    ...(patch !== undefined ? ['--patch', patch] : []),
    '--port', '0',
    '--no-open',
  ])
  const service = spawn(process.execPath, spawnArgs, {
    cwd: repoRoot,
    env: buildNodeCompileCacheEnv({
      ...process.env,
      DSH_HOME: home,
      DSH_AGENTS_HOME: join(home, 'agents-home'),
      DSH_TELEMETRY_DISABLED: '1',
      TSX_TSCONFIG_PATH: join(repoRoot, 'tsconfig.tsx.json'),
      ...extraEnv,
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const pidFile = join(home, pidName)
  if (service.pid !== undefined) writeFileSync(pidFile, String(service.pid))
  // Sibling of the home, so a failed boot's log survives the scene cleanup (the home does not).
  const logPath = join(dirname(home), `${basename(home)}-service.log`)
  let url: string | undefined
  let stdoutBuf = ''
  let bootHead = ''
  let bootTail = ''
  service.stdout.on('data', (chunk) => {
    stdoutBuf += String(chunk)
    const lines = stdoutBuf.split('\n')
    stdoutBuf = lines.pop() ?? ''
    for (const line of lines) {
      const match = /dsh web: (http:\/\/\S+)/.exec(line)
      if (match?.[1] !== undefined) url = match[1]
    }
    if (url === undefined) {
      const partialMatch = /dsh web: (http:\/\/\S+)/.exec(stdoutBuf)
      if (partialMatch?.[1] !== undefined && stdoutBuf.includes('?token=')) url = partialMatch[1]
    }
  })
  service.stderr.on('data', (chunk) => {
    const text = String(chunk)
    try { appendFileSync(logPath, text) } catch { /* the home was removed underneath us */ }
    if (bootHead.length < 4000) bootHead += text
    bootTail = (bootTail + text).slice(-4000)
  })
  // Stop waiting as soon as the child exits: a compose/YAML failure should surface in seconds,
  // not after the full URL budget.
  for (let i = 0; i < 120 && url === undefined && service.exitCode === null; i++) await sleep(500)
  if (url === undefined) {
    service.kill('SIGTERM')
    // Keep the first error (usually the compose/YAML cause) and the last stack, not only the tail.
    const head = bootHead.length >= 4000 ? `${bootHead.slice(0, 4000)}\n…\n` : bootHead
    throw new Error(`service never printed its URL (log: ${logPath}; stderr: ${head}${bootTail})`)
  }
  return { service, url, pidFile, logPath }
}

/**
 * Register the probe teardown (pid file, browser, service kill) on exit/SIGINT/SIGTERM.
 * The browser is passed as a GETTER on purpose: both probes register teardown before they
 * launch the browser, so an object snapshot would forever see `undefined`.
 */
export function registerProbeTeardown({ service, pidFile, getBrowser, keepService }: RegisterProbeTeardownOptions): () => void {
  const teardown = (): void => {
    rmSync(pidFile, { force: true })
    getBrowser()?.close?.()
    if (!keepService) service.kill('SIGTERM')
  }
  process.on('exit', teardown)
  process.on('SIGINT', () => { teardown(); process.exit(130) })
  process.on('SIGTERM', () => { teardown(); process.exit(143) })
  return teardown
}
