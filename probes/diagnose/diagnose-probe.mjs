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
 */
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildDiagnosisReport,
  DiagnosisInputError,
  formatDiagnosisText,
} from './diagnose-core.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const defaultDevHome = join(repoRoot, 'runtime', 'harness-home')

function parseCliArgs(argv) {
  /** @type {{ cabinet: boolean, json: boolean, home: string, session: string | undefined }} */
  const opts = {
    cabinet: false,
    json: false,
    home: process.env.ASSISTANT_DSH_HOME ? resolve(process.env.ASSISTANT_DSH_HOME) : defaultDevHome,
    session: undefined,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--cabinet' || arg === '--tree') {
      opts.cabinet = true
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg === '--home' && argv[i + 1]) {
      opts.home = resolve(argv[++i])
    } else if (arg === '--session' && argv[i + 1]) {
      opts.session = argv[++i]
    }
  }
  return opts
}

const opts = parseCliArgs(process.argv.slice(2))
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
