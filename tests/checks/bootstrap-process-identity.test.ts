/**
 * Domain invariant for the bootstrap lifecycle (BUG-1027): `--stop` and the start-time
 * "already recorded" check must only trust a live pid when the process is provably the instance
 * this home launched (per-launch environment token, or its bootstrap-log file handle). A recycled
 * PID that belongs to an unrelated process is stale, never a signal target.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  INSTANCE_TOKEN_ENV,
  environmentCarriesInstanceToken,
  parseBootstrapState,
} from '../../packages/dsh-smart-assistant/bootstrap.mjs'
import { mkTmpDir, repoRoot } from '../../tools/dev/tmp.ts'

const BOOTSTRAP = join(repoRoot, 'packages/dsh-smart-assistant/bootstrap.mjs')
const TOKEN = '0123456789abcdef0123456789abcdef'

interface FakeInstance {
  readonly child: ChildProcess
  readonly pid: number
  readonly exited: Promise<void>
}

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn()
})

function spawnNode(env: NodeJS.ProcessEnv, logFile?: string): FakeInstance {
  const fd = logFile === undefined ? undefined : openSync(logFile, 'a')
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    detached: true,
    stdio: fd === undefined ? 'ignore' : ['ignore', fd, fd],
    env: { ...process.env, ...env },
  })
  if (fd !== undefined) closeSync(fd)
  if (child.pid === undefined) throw new Error('failed to spawn fake instance')
  const pid = child.pid
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => { resolve() })
  })
  child.unref()
  cleanup.push(async () => {
    if (processAlive(pid)) {
      try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
    }
    await exited
  })
  return { child, pid, exited }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function runBootstrap(args: readonly string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BOOTSTRAP, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += String(chunk) })
    child.stderr.on('data', (chunk) => { stderr += String(chunk) })
    child.on('error', reject)
    child.on('close', (code) => { resolve({ code, stdout, stderr }) })
  })
}

function writeHome(home: string, pid: number, state: Record<string, unknown> | undefined): void {
  writeFileSync(join(home, 'bootstrap.pid'), `${pid}\n`, 'utf8')
  if (state !== undefined) writeFileSync(join(home, 'bootstrap.json'), `${JSON.stringify(state)}\n`, 'utf8')
}

describe('bootstrap process-identity safety', () => {
  it('parses only complete pid+token records and matches the exact environment token', () => {
    expect(parseBootstrapState('null')).toBeUndefined()
    expect(parseBootstrapState('[]')).toBeUndefined()
    expect(parseBootstrapState('{"pid":5}')).toBeUndefined()
    expect(parseBootstrapState('{"pid":5,"instanceToken":""}')).toBeUndefined()
    expect(parseBootstrapState('{"pid":0,"instanceToken":"abc"}')).toBeUndefined()
    expect(parseBootstrapState('{"pid":5,"instanceToken":"abc"}')).toEqual({ pid: 5, instanceToken: 'abc' })

    const environ = `PATH=/usr/bin\0${INSTANCE_TOKEN_ENV}=${TOKEN}\0HOME=/tmp\0`
    expect(environmentCarriesInstanceToken(environ, TOKEN)).toBe(true)
    expect(environmentCarriesInstanceToken(environ, 'another-token')).toBe(false)
    expect(environmentCarriesInstanceToken(`OTHER=${TOKEN}`, TOKEN)).toBe(false)
    expect(environmentCarriesInstanceToken(environ, '')).toBe(false)
  })

  it('refuses to signal a live unrelated pid recorded only in a legacy bootstrap.pid', async () => {
    const home = mkTmpDir('vitest/bootstrap-identity', 'legacy-')
    try {
      const unrelated = spawnNode({})
      writeHome(home, unrelated.pid, undefined)

      const result = await runBootstrap(['--stop', '--home', home])
      expect(result.code).toBe(0)
      expect(`${result.stdout}${result.stderr}`).toMatch(/not the recorded instance|not signalling/u)
      expect(processAlive(unrelated.pid)).toBe(true)
      expect(existsSync(join(home, 'bootstrap.pid'))).toBe(false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('refuses to signal a live pid whose bootstrap.json token does not match', async () => {
    const home = mkTmpDir('vitest/bootstrap-identity', 'mismatch-')
    try {
      const unrelated = spawnNode({})
      writeHome(home, unrelated.pid, { pid: unrelated.pid, instanceToken: TOKEN })

      const result = await runBootstrap(['--stop', '--home', home])
      expect(result.code).toBe(0)
      expect(`${result.stdout}${result.stderr}`).toMatch(/not the recorded instance|not signalling/u)
      expect(processAlive(unrelated.pid)).toBe(true)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('stops the recorded instance when its launch token and bootstrap-log handle prove identity', async () => {
    const home = mkTmpDir('vitest/bootstrap-identity', 'match-')
    try {
      mkdirSync(join(home, 'logs'), { recursive: true })
      const logFile = join(home, 'logs', 'bootstrap.log')
      writeFileSync(logFile, '', 'utf8')
      const instance = spawnNode({ [INSTANCE_TOKEN_ENV]: TOKEN }, logFile)
      writeHome(home, instance.pid, { pid: instance.pid, instanceToken: TOKEN })

      const result = await runBootstrap(['--stop', '--home', home])
      expect(result.code).toBe(0)
      expect(result.stdout).toContain(`stopped process group ${instance.pid}`)
      await instance.exited
      expect(processAlive(instance.pid)).toBe(false)
      expect(existsSync(join(home, 'bootstrap.pid'))).toBe(false)
      expect(existsSync(join(home, 'bootstrap.json'))).toBe(false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('--force is the explicit escape hatch that still signals the recorded pid', async () => {
    const home = mkTmpDir('vitest/bootstrap-identity', 'force-')
    try {
      const unrelated = spawnNode({})
      writeHome(home, unrelated.pid, undefined)

      const result = await runBootstrap(['--stop', '--force', '--home', home])
      expect(result.code).toBe(0)
      expect(result.stdout).toContain('--force skips instance identity verification')
      await unrelated.exited
      expect(processAlive(unrelated.pid)).toBe(false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
