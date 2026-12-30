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
      const results = [];
      for (const code of payloads) {
        results.push(await runOfflineCalc(code, [${JSON.stringify(dir)}], ${JSON.stringify(dir)}, { timeoutMs: 250 }));
      }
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

  it('terminates runaway heap allocations via Worker resourceLimits (ERR_WORKER_OUT_OF_MEMORY) without crashing host', () => {
    const dir = workspace()
    const coreEntry = resolve(process.cwd(), 'packages/dsh-smart-assistant/src/core/index.ts')
    const script = `
      import { runOfflineCalc } from ${JSON.stringify(coreEntry)};
      const res = await runOfflineCalc(
        "const chunks = []; while (true) chunks.push('x'.repeat(1024 * 1024));",
        [${JSON.stringify(dir)}],
        ${JSON.stringify(dir)},
        { timeoutMs: 8_000 },
      );
      console.log(JSON.stringify(res));
    `
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      {
        encoding: 'utf8',
        timeout: 15_000,
        env: { ...process.env, NODE_OPTIONS: '' },
      },
    )
    expect(run.status, `stderr=${run.stderr} stdout=${run.stdout}`).toBe(0)
    const res = JSON.parse(run.stdout.trim()) as { ok: boolean; error?: string }
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/memory|heap|out of memory/i)
  })

  it('still terminates runaway heap allocations when inherited NODE_OPTIONS --max-old-space-size overrides Worker resourceLimits', () => {
    const dir = workspace()
    const coreEntry = resolve(process.cwd(), 'packages/dsh-smart-assistant/src/core/index.ts')
    const script = `
      import { runOfflineCalc } from ${JSON.stringify(coreEntry)};
      const start = Date.now();
      const res = await runOfflineCalc(
        "const chunks = []; while (true) chunks.push('x'.repeat(1024 * 1024));",
        [${JSON.stringify(dir)}],
        ${JSON.stringify(dir)},
        { timeoutMs: 8_000 },
      );
      console.log(JSON.stringify({ ...res, elapsedMs: Date.now() - start }));
    `
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      {
        encoding: 'utf8',
        timeout: 15_000,
        env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192' },
      },
    )
    expect(run.status, `stderr=${run.stderr} stdout=${run.stdout}`).toBe(0)
    const res = JSON.parse(run.stdout.trim()) as { ok: boolean; error?: string; elapsedMs: number }
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/memory|heap|out of memory/i)
    expect(res.elapsedMs).toBeLessThan(7_000)
  })
})
