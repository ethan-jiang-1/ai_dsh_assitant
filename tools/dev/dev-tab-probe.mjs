#!/usr/bin/env node
/**
 * Standalone generic CLI for live dev-tab incident & lock-contention inspection (`pnpm dev:probe`).
 *
 * Dual-home iron rule (Gate 9):
 * - Defaults strictly to `<repo>/runtime/harness-home` (or `ASSISTANT_DSH_HOME` / `--home <dir>`).
 * - Never inherits ambient `DSH_HOME` or `~/.dsh`.
 *
 * Usage:
 *   node tools/dev/dev-tab-probe.mjs [--repo <dir>] [--home <dir>] [--profile <name>] [--json] [--no-fetch]
 */
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatLiveProbeText, scanRepoDevState } from './dev-probe-core.mjs'

const defaultRepoRoot = fileURLToPath(new URL('../..', import.meta.url))

function parseArgs(argv) {
  let repoRoot = defaultRepoRoot
  let home = process.env.ASSISTANT_DSH_HOME ? resolve(process.env.ASSISTANT_DSH_HOME) : ''
  let profile = process.env.ASSISTANT_DEV_PROFILE || 'dev'
  let json = false
  let fetchLive = true
  let limit = 12

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--repo' && argv[i + 1]) repoRoot = resolve(argv[++i])
    else if (arg === '--home' && argv[i + 1]) home = resolve(argv[++i])
    else if (arg === '--profile' && argv[i + 1]) profile = argv[++i]
    else if (arg === '--limit' && argv[i + 1]) {
      const n = Number.parseInt(argv[++i], 10)
      if (Number.isInteger(n) && n > 0) limit = n
    }
    else if (arg === '--json') json = true
    else if (arg === '--no-fetch') fetchLive = false
  }
  if (home === '') home = join(repoRoot, 'runtime', 'harness-home')
  return { repoRoot, home, profile, json, fetchLive, limit }
}

const opts = parseArgs(process.argv.slice(2))
const report = await scanRepoDevState(opts)

if (opts.json) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(formatLiveProbeText(report))
}
