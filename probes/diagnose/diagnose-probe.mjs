#!/usr/bin/env node
/**
 * Read-only offline diagnosis & multi-seat incident reconstruction CLI (`pnpm diagnose`).
 *
 * Dual-home iron rule (Gate 9):
 * - Defaults strictly to `<repo>/runtime/harness-home` (NEVER inherits ambient `DSH_HOME` or `~/.dsh`).
 * - Pass explicit `--home <dir>` (or `ASSISTANT_DSH_HOME`) to inspect another isolated home or an
 *   unpacked `/export` archive.
 *
 * All home reading lives in `diagnose-core.mjs` (`buildDiagnosisReport`) so the tolerant
 * `cabinet.yaml` parser, dirty `matters.json` filtering and `.zstd` shadow fallback are testable
 * without spawning this CLI (BUG-164).
 *
 * Usage:
 *   pnpm diagnose [--cabinet] [--session <id>] [--home <dir>] [--json]
 *   pnpm diagnose --live [--home <dir>] [--profile <name>] [--json] [--no-fetch]
 */
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildDiagnosisReport,
  DiagnosisInputError,
  formatDiagnosisText,
} from './diagnose-core.mjs'
import {
  formatLiveProbeText,
  scanRepoDevState,
} from '../../tools/dev/dev-probe-core.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const defaultDevHome = join(repoRoot, 'runtime', 'harness-home')

function parseCliArgs(argv) {
  /** @type {{ cabinet: boolean, live: boolean, fetchLive: boolean, json: boolean, home: string, profile: string, session: string | undefined }} */
  const opts = {
    cabinet: false,
    live: false,
    fetchLive: true,
    json: false,
    home: process.env.ASSISTANT_DSH_HOME ? resolve(process.env.ASSISTANT_DSH_HOME) : defaultDevHome,
    profile: process.env.ASSISTANT_DEV_PROFILE || 'dev',
    session: undefined,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--cabinet' || arg === '--tree') {
      opts.cabinet = true
    } else if (arg === '--live') {
      opts.live = true
    } else if (arg === '--no-fetch') {
      opts.fetchLive = false
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg === '--home' && argv[i + 1]) {
      opts.home = resolve(argv[++i])
    } else if (arg === '--profile' && argv[i + 1]) {
      opts.profile = argv[++i]
    } else if (arg === '--session' && argv[i + 1]) {
      opts.session = argv[++i]
    }
  }
  return opts
}

const opts = parseCliArgs(process.argv.slice(2))
if (opts.live) {
  const report = await scanRepoDevState({
    repoRoot,
    home: opts.home,
    profile: opts.profile,
    fetchLive: opts.fetchLive,
  })
  console.log(opts.json ? JSON.stringify(report, null, 2) : formatLiveProbeText(report))
  process.exit(0)
}
let report
try {
  report = buildDiagnosisReport({ home: opts.home, cabinet: opts.cabinet, session: opts.session })
} catch (error) {
  if (!(error instanceof DiagnosisInputError)) throw error
  console.error(`diagnose: ${error.message}`)
  process.exit(2)
}

if (opts.json) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(formatDiagnosisText(report))
}
