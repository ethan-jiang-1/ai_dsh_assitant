import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { registryPath } from '../../tools/dev/instance.mjs'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'

const repoRoot = join(fileURLToPath(new URL('../..', import.meta.url)))

describe('BUG-266 tools/dev/instance.mjs CLI PID guards', () => {
  it('refuses --print-pid and --verify-pid for non-dsh or non-positive PIDs', () => {
    const fakeHome = mkTmpDir('vitest/instance-cli-test', 'home-')
    try {
      const regFile = registryPath(repoRoot, 'dev', fakeHome)
      mkdirSync(join(regFile, '..'), { recursive: true })
      writeFileSync(
        regFile,
        JSON.stringify({ profile: 'dev', home: fakeHome, url: 'http://127.0.0.1:1234/?token=x', pid: process.pid, startedAt: Date.now() }),
        'utf8',
      )

      const printRes = spawnSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'instance.mjs'), '--print-pid', repoRoot, 'dev'], {
        env: { ...process.env, ASSISTANT_DSH_HOME: fakeHome },
        encoding: 'utf8',
      })
      expect(printRes.status).not.toBe(0)
      expect(printRes.stdout.trim()).toBe('')

      const verifySelf = spawnSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'instance.mjs'), '--verify-pid', String(process.pid)], {
        encoding: 'utf8',
      })
      expect(verifySelf.status).not.toBe(0)

      const verifyZero = spawnSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'instance.mjs'), '--verify-pid', '0'], {
        encoding: 'utf8',
      })
      expect(verifyZero.status).not.toBe(0)
    } finally {
      rmSync(fakeHome, { recursive: true, force: true })
    }
  })
})
