/**
 * BUG-176 (`e2e` lane, child-process proof): verifies that a host process protected by an
 * `installFailLoud`-style `process.on('unhandledRejection', () => process.exit(1))` guard
 * survives `cabinet_calc` calls that produce unhandled Promise rejections and still returns
 * deterministic `ok: false` results.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const dirs: string[] = []
function workspace(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const dir = mkdtempSync(join(tmpRoot, 'calc-bug176-e2e-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('host process with fail-loud unhandledRejection guard survives cabinet_calc rejections (BUG-176)', () => {
  it('survives unhandled rejections and infinite-getter rejection payloads with exit code 0', () => {
    const dir = workspace()
    const coreEntry = resolve(process.cwd(), 'packages/dsh-smart-assistant/src/core/index.ts')
    const script = `
      import { runOfflineCalc } from ${JSON.stringify(coreEntry)};
      process.on('unhandledRejection', (err) => {
        console.error('HOST_UNHANDLED_REJECTION:', err);
        process.exit(1);
      });
      process.on('uncaughtException', (err) => {
        console.error('HOST_UNCAUGHT_EXCEPTION:', err);
        process.exit(1);
      });
      const payloads = [
        'Promise.reject(1); return 1',
        '(async () => { throw 1 })()',
        "return (async () => { throw new Error('async boom') })()",
        "Promise.resolve().then(() => Promise.reject('late')); return 1",
        'Promise.reject({ get message() { while (true) {} } }); return 1',
      ];
      const results = payloads.map((code) => runOfflineCalc(code, [${JSON.stringify(dir)}], ${JSON.stringify(dir)}, { timeoutMs: 250 }));
      setTimeout(() => {
        console.log(JSON.stringify({ survived: true, results }));
      }, 40);
    `
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      { encoding: 'utf8', timeout: 15_000 },
    )
    expect(run.status, `stderr=${run.stderr} stdout=${run.stdout}`).toBe(0)
    const parsed = JSON.parse(run.stdout.trim()) as {
      survived: boolean
      results: Array<{ ok: boolean; error?: string }>
    }
    expect(parsed.survived).toBe(true)
    for (const res of parsed.results) {
      expect(res.ok).toBe(false)
      expect(res.error).toBeTruthy()
    }
  })
})
