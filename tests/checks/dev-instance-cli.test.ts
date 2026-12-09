import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { registryPath } from '../../tools/dev/instance.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)))

describe('BUG-266 tools/dev/instance.ts CLI PID guards', () => {
  it('refuses --print-pid and --verify-pid for non-dsh or non-positive PIDs', () => {
    const fakeHome = mkTmpDir('vitest/instance-cli-test', 'home-')
    const regFile = registryPath(repoRoot, 'dev', fakeHome)
    try {
      mkdirSync(join(regFile, '..'), { recursive: true })
      writeFileSync(
        regFile,
        JSON.stringify({ profile: 'dev', home: fakeHome, url: 'http://127.0.0.1:1234/?token=x', pid: process.pid, startedAt: Date.now() }),
        'utf8',
      )

      const printRes = spawnSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'instance.ts'), '--print-pid', repoRoot, 'dev'], {
        env: { ...process.env, ASSISTANT_DSH_HOME: fakeHome },
        encoding: 'utf8',
      })
      expect(printRes.status).not.toBe(0)
      expect(printRes.stdout.trim()).toBe('')

      const verifySelf = spawnSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'instance.ts'), '--verify-pid', String(process.pid)], {
        encoding: 'utf8',
      })
      expect(verifySelf.status).not.toBe(0)

      const verifyZero = spawnSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'instance.ts'), '--verify-pid', '0'], {
        encoding: 'utf8',
      })
      expect(verifyZero.status).not.toBe(0)

      const recordRes = spawnSync(
        process.execPath,
        [join(repoRoot, 'tools', 'dev', 'instance.ts'), '--record', repoRoot, 'dev', 'http://127.0.0.1:43210/?token=testtok', String(process.pid)],
        { env: { ...process.env, ASSISTANT_DSH_HOME: fakeHome }, encoding: 'utf8' },
      )
      expect(recordRes.status).toBe(0)
      const recorded = JSON.parse(readFileSync(regFile, 'utf8')) as {
        readonly port: number
        readonly pluginName: string
        readonly repoRoot: string
      }
      expect(recorded.port).toBe(43210)
      expect(recorded.pluginName).toBe('dsh-smart-assistant')
      expect(recorded.repoRoot).toBe(repoRoot)
    } finally {
      rmSync(regFile, { force: true })
      rmSync(fakeHome, { recursive: true, force: true })
    }
  })

  it('--stop-home-holders leaves non-DSH processes holding files under home untouched (BUG-266)', async () => {
    const fakeHome = mkTmpDir('vitest/instance-cli-test', 'holders-')
    const markerFile = join(fakeHome, 'marker.lock')
    writeFileSync(markerFile, '', 'utf8')
    const nonDshChild = spawn(process.execPath, [
      '-e',
      `const fs = require('node:fs'); fs.openSync(${JSON.stringify(markerFile)}, 'r+'); console.log('OPEN'); setInterval(() => {}, 10000);`,
    ], { stdio: ['ignore', 'pipe', 'ignore'] })
    await new Promise<void>((resolve, reject) => {
      nonDshChild.stdout.once('data', () => { resolve() })
      nonDshChild.once('error', reject)
      setTimeout(() => { reject(new Error('non-dsh holder timed out')) }, 4000)
    })

    const childPid = nonDshChild.pid
    if (childPid === undefined) throw new Error('missing child PID')

    try {
      const res = spawnSync(
        process.execPath,
        [join(repoRoot, 'tools', 'dev', 'instance.ts'), '--stop-home-holders', repoRoot],
        { env: { ...process.env, ASSISTANT_DSH_HOME: fakeHome }, encoding: 'utf8' },
      )
      expect(res.status).toBe(0)
      expect(() => process.kill(childPid, 0)).not.toThrow()
    } finally {
      nonDshChild.kill('SIGKILL')
      rmSync(fakeHome, { recursive: true, force: true })
    }
  })
})
