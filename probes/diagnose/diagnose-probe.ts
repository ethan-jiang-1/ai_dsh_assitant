#!/usr/bin/env node
/**
 * Read-only offline diagnosis & multi-seat incident reconstruction CLI (`pnpm diagnose`).
 *
 * Dual-home iron rule (Gate 9):
 * - Defaults strictly to `<repo>/runtime/harness-home` (NEVER inherits ambient `DSH_HOME` or `~/.dsh`).
 * - Pass explicit `--home <dir>` (or `ASSISTANT_DSH_HOME`) to inspect another isolated home or an
 *   unpacked `/export` archive.
 *
 * All home reading lives in `diagnose-core.ts` (`buildDiagnosisReport`) so the tolerant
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
} from './diagnose-core.ts'
import {
  formatLiveProbeText,
  scanRepoDevState,
} from '../../tools/dev/dev-probe-core.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const defaultDevHome = join(repoRoot, 'runtime', 'harness-home')

const USAGE = [
  'Usage:',
  '  pnpm diagnose [--cabinet|--tree] [--session <id>] [--home <dir>] [--json]',
  '  pnpm diagnose --markdown [--file <path> | --session <id>] [--home <dir>]',
  '  pnpm diagnose --live [--home <dir>] [--profile <name>] [--json] [--no-fetch]',
].join('\n')

interface DiagnoseCliOptions {
  readonly cabinet: boolean
  readonly live: boolean
  readonly markdown: boolean
  readonly fetchLive: boolean
  readonly json: boolean
  readonly help: boolean
  readonly home: string
  readonly profile: string
  readonly session: string | undefined
  readonly file: string | undefined
}

function parseCliArgs(argv: readonly string[]): DiagnoseCliOptions {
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
    cabinet: values.cabinet || values.tree,
    live: values.live,
    markdown: values.markdown,
    fetchLive: !values['no-fetch'],
    json: values.json,
    help: values.help,
    home: values.home ? resolve(values.home) : (process.env.ASSISTANT_DSH_HOME ? resolve(process.env.ASSISTANT_DSH_HOME) : defaultDevHome),
    profile: values.profile ?? (process.env.ASSISTANT_DEV_PROFILE || 'dev'),
    session: values.session,
    file: values.file,
  }
}

let opts: DiagnoseCliOptions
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
    const targetFile = resolveSessionLogFile({
      home: opts.home,
      ...(opts.session !== undefined ? { session: opts.session } : {}),
      ...(opts.file !== undefined ? { file: opts.file } : {}),
    })
    process.stdout.write(exportSessionAsMarkdown(targetFile))
    process.exit(0)
  } catch (error) {
    if (!(error instanceof DiagnosisInputError)) throw error
    console.error(`diagnose: ${error.message}`)
    process.exit(2)
  }
}
try {
  const report = buildDiagnosisReport({
    home: opts.home,
    cabinet: opts.cabinet,
    ...(opts.session !== undefined ? { session: opts.session } : {}),
  })
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(formatDiagnosisText(report))
  }
} catch (error) {
  if (!(error instanceof DiagnosisInputError)) throw error
  console.error(`diagnose: ${error.message}`)
  process.exit(2)
}
