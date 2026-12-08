/**
 * Negative control for the SAMPLING layer — the part `v2-gates.test.ts` cannot reach.
 *
 * That file feeds the gate cores and proves they judge correctly. But what each gate is *shown*
 * is decided in `checks/verify/run.ts`, and a sampler that looks at too little makes a correct
 * core silently pass. Three P2 defects in a row lived exactly there: gate 11 skipped untracked
 * files (BUG-120), gate 10 skipped everything but `.mjs` (BUG-121), gate 14 compared text instead
 * of resolved paths (BUG-119).
 *
 * So this test runs the real probe harness end to end: each probe injects one defect that lives
 * only inside a specific gate's sampling range and asserts the gate turns red for it.
 * A sampler regression turns this file red instead of turning a defect green.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

describe('gate entry points', () => {
  it('every gate module refuses standalone execution instead of exiting 0', () => {
    // BUG-118: a module that prints nothing and exits 0 is indistinguishable from "the gate
    // passed". Each gate must therefore fail loudly when it is not run through the real entry.
    const modules = readdirSync(join(repoRoot, 'checks/gates')).filter(name => name.endsWith('.ts'))
    expect(modules.length).toBeGreaterThan(0)
    for (const name of modules) {
      const result = spawnSync(process.execPath, [join('checks/gates', name)], { cwd: repoRoot, encoding: 'utf8' })
      expect(result.status, `${name} exited ${result.status}; it must refuse standalone execution`).toBe(2)
    }
  }, 60_000)
})

describe('gate sampling layer', () => {
  it('every probe in the table matches its declared expectation', () => {
    let stdout = ''
    let status = 0
    try {
      stdout = execFileSync(process.execPath, ['tools/maintenance/probe-gates.ts'], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: 'pipe',
      })
    } catch (error) {
      // The probe tool exits 1 when a defect that MUST be caught is not, or when a pinned
      // "known miss" starts being caught. Both are real findings, so surface the table.
      const err = error as { readonly stdout?: string; readonly stderr?: string; readonly status?: number }
      stdout = `${err.stdout ?? ''}${err.stderr ?? ''}`
      status = err.status ?? 1
    }
    expect(status, `probe:gates failed\n${stdout}`).toBe(0)
    expect(stdout).toContain('符合预期')
    // This asserts the probe table's correctness, not its speed: one real defect probe per gate, each
    // cloning the repo and running the fast gate entry. Measured wall time on an arm64 laptop is ~100s
    // idle, 190–310s when the full suite's forks compete, and >465s on a host under load average 50.
    // The ceiling is therefore a hang guard with ~6x headroom over the nominal cost, not a performance
    // budget; a genuinely stuck probe still fails here. Re-measure before changing the probe count.
  }, 600_000)
})
