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
import { parseArgs } from 'node:util'
import {
  buildDiagnosisReport,
  DiagnosisInputError,
  exportSessionAsMarkdown,
  formatDiagnosisText,
  resolveSessionLogFile,
} from './diagnose-core.mjs'
import {
  formatLiveProbeText,
  scanRepoDevState,
} from '../../tools/dev/dev-probe-core.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const defaultDevHome = join(repoRoot, 'runtime', 'harness-home')

const USAGE = [
  'Usage:',
  '  pnpm diagnose [--cabinet|--tree] [--session <id>] [--home <dir>] [--json]',
  '  pnpm diagnose --markdown [--file <path> | --session <id>] [--home <dir>]',
  '  pnpm diagnose --live [--home <dir>] [--profile <name>] [--json] [--no-fetch]',
].join('\n')

function parseCliArgs(argv) {
  const cleaned = argv.filter(arg => arg !== '--')
  const { values } = parseArgs({
    args: cleaned,
    allowPositionals: false,
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      cabinet: { type: 'boolean', default: false },
      tree: { type: 'boolean', default: false },
      live: { type: 'boolean', default: false },
      markdown: { type: 'boolean', default: false },
      'no-fetch': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      home: { type: 'string' },
      profile: { type: 'string' },
      session: { type: 'string' },
      file: { type: 'string' },
    },
  })
  return {
    cabinet: Boolean(values.cabinet || values.tree),
    live: Boolean(values.live),
    markdown: Boolean(values.markdown),
    fetchLive: !values['no-fetch'],
    json: Boolean(values.json),
    help: Boolean(values.help),
    home: values.home ? resolve(values.home) : (process.env.ASSISTANT_DSH_HOME ? resolve(process.env.ASSISTANT_DSH_HOME) : defaultDevHome),
    profile: values.profile ?? (process.env.ASSISTANT_DEV_PROFILE || 'dev'),
    session: values.session,
    file: values.file,
  }
}

let opts
try {
  opts = parseCliArgs(process.argv.slice(2))
} catch (error) {
  console.error(`diagnose: ${error instanceof Error ? error.message : String(error)}\n${USAGE}`)
  process.exit(2)
}
if (opts.help) {
  console.log(USAGE)
  process.exit(0)
}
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
if (opts.markdown) {
  try {
    const targetFile = resolveSessionLogFile({ home: opts.home, session: opts.session, file: opts.file })
    process.stdout.write(exportSessionAsMarkdown(targetFile))
    process.exit(0)
  } catch (error) {
    if (!(error instanceof DiagnosisInputError)) throw error
    console.error(`diagnose: ${error.message}`)
    process.exit(2)
  }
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
