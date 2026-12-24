/**
 * Contract tests for `pnpm ready` (`tools/dev/ready.ts`): first-run clone gaps fail loud
 * and name the next command, without touching `~/.dsh`.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { builtLibProblems, cloneReadyProblems } from '../../tools/dev/ready.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const tempRoots: string[] = []

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('tools/dev/ready.ts: first-run clone readiness', () => {
  it('names every missing built lib artifact and stays silent when they exist', () => {
    expect(builtLibProblems('/repo', () => false)).toEqual([
      'missing built artifact packages/dsh-smart-assistant/lib/index.js — run `pnpm build`',
      'missing built artifact packages/dsh-smart-assistant/lib/index.d.ts — run `pnpm build`',
      'missing built artifact packages/dsh-smart-assistant/lib/roster.js — run `pnpm build`',
      'missing built artifact packages/dsh-smart-assistant/lib/roster.d.ts — run `pnpm build`',
      'missing built artifact packages/dsh-smart-assistant/lib/client/index.js — run `pnpm build`',
    ])
    expect(builtLibProblems('/repo', () => true)).toEqual([])
  })

  it('fails closed when vendor/dsh is not checked out', () => {
    const root = mkTmpDir('scratch/repo-ready-test', 'repo-')
    tempRoots.push(root)
    mkdirSync(join(root, 'vendor'), { recursive: true })
    const problems = cloneReadyProblems(root, { platform: 'linux', arch: 'x64', libc: 'glibc' }, () => true)
    expect(problems.some(problem => problem.includes('vendor/dsh is not checked out'))).toBe(true)
  })

  it('the live tree is ready, and the CLI exits 0 without naming ~/.dsh', () => {
    expect(cloneReadyProblems(repoRoot)).toEqual([])
    const output = execFileSync(process.execPath, [join(repoRoot, 'tools', 'dev', 'ready.ts')], {
      encoding: 'utf8',
      cwd: repoRoot,
    })
    expect(output).toContain('ready: vendor artifacts and packages/dsh-smart-assistant/lib/ are present')
    expect(output).not.toContain('.dsh')
  })

  it('negative control: a fixture missing lib/client/index.js is reported', () => {
    const root = mkTmpDir('scratch/repo-ready-lib', 'repo-')
    tempRoots.push(root)
    mkdirSync(join(root, 'packages/dsh-smart-assistant/lib/client'), { recursive: true })
    writeFileSync(join(root, 'packages/dsh-smart-assistant/lib/index.js'), '')
    writeFileSync(join(root, 'packages/dsh-smart-assistant/lib/index.d.ts'), '')
    writeFileSync(join(root, 'packages/dsh-smart-assistant/lib/roster.js'), '')
    writeFileSync(join(root, 'packages/dsh-smart-assistant/lib/roster.d.ts'), '')
    expect(builtLibProblems(root)).toEqual([
      'missing built artifact packages/dsh-smart-assistant/lib/client/index.js — run `pnpm build`',
    ])
  })
})
