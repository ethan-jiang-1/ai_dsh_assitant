#!/usr/bin/env node
/**
 * Fast targeted single-file / filter TDD entry (`pnpm tdd <filter>...`).
 *
 * Runs under bare Node 24 erasable TS (zero `tsx`, zero top-level `typescript` import,
 * zero `pnpm build`, zero whole-repo AST/git preflight) while keeping anti-false-green
 * guards on matched suites and sealing `DSH_HOME` under `runtime/tmp/vitest/`.
 * Single pure zero-DSH `tests/core/**` specs route to `core-fast`, single pure zero-DSH
 * `tests/client/**` specs route to `client-fast`, and single `tests/{host,client}/**` specs
 * route to `host-fast` (prebuilt `vendor/dsh` `lib/` outputs) when fresh stamps are present.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { applyNodeCompileCacheEnv } from '../../tools/dev/compile-cache.ts'
import { tmpDir } from '../../tools/dev/tmp.ts'
import { currentVendorIdentity, isStampCurrent, readVendorStamp } from '../../tools/dev/vendor-stamp.ts'
import { builtPackageStalenessProblems } from './built-artifacts.ts'
import { buildBudgetedToolEnv, lowerProcessPriority, toolThreadBudget, vitestWorkerBudget } from './cpu-budget.ts'
import { consumeCommonTestArg, evaluateVitestReport, reapStaleVitestHomes } from './report-eval.ts'
import { regexDirectiveProblems, stripNonCode } from './scan-code.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VITEST_BIN = path.join(ROOT, 'node_modules', '.bin', 'vitest')
const CORE_CONFIG = path.join(ROOT, 'checks', 'test', 'vitest.core.config.ts')
const CLIENT_CONFIG = path.join(ROOT, 'checks', 'test', 'vitest.client.config.ts')
const HOST_FAST_CONFIG = path.join(ROOT, 'checks', 'test', 'vitest.host-fast.config.ts')
const FULL_CONFIG = path.join(ROOT, 'vitest.config.ts')

const SUFFIXES = ['.live.e2e.ts', '.spec.tsx', '.spec.ts', '.e2e.ts', '.test.ts'] as const
const CORE_DISALLOWED_RE = /@deepseek-ai\/|src\/host\/|src\/client\/|\.\.\/(?:host|client|helpers|fixtures)\/|@vitest-environment/u
const CLIENT_FAST_DISALLOWED_RE = /@deepseek-ai\/|lib\/client\/|src\/host\/|\.\.\/(?:host|composition)\//u

interface ParsedArgs {
  quiet: boolean
  fromSource: boolean
  root: string | undefined
  filters: string[]
  help: boolean
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const out: ParsedArgs = { quiet: false, fromSource: false, root: undefined, filters: [], help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg === '--quiet' || arg === '-q') out.quiet = true
    else if (arg === '--from-source') out.fromSource = true
    else if (arg === '--root') {
      const dir = argv[i + 1]
      if (!dir || dir.startsWith('--')) throw new Error('--root needs a directory')
      out.root = path.resolve(dir)
      i += 1
    } else if (consumeCommonTestArg(argv, i, out) === 'break') {
      break
    }
  }
  return out
}

function usage(): void {
  process.stdout.write('usage: pnpm tdd [--quiet|-q] [--from-source] [--root <dir>] <file-or-filter>...\n')
}

function walkSuites(workspaceRoot: string): string[] {
  const testsRoot = path.join(workspaceRoot, 'tests')
  if (!fs.existsSync(testsRoot)) return []
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (dir === testsRoot && (entry.name === 'fixtures' || entry.name === 'helpers')) continue
        walk(full)
      } else if (SUFFIXES.some(s => entry.name.endsWith(s))) {
        out.push(path.relative(workspaceRoot, full).split(path.sep).join('/'))
      }
    }
  }
  walk(testsRoot)
  return out.sort()
}

function normalizeFilter(workspaceRoot: string, raw: string): string {
  const maybeRel = path.isAbsolute(raw) ? path.relative(workspaceRoot, raw) : raw
  return maybeRel.replaceAll('\\', '/').replace(/^(?:\.\/)+/u, '').replace(/\/+$/u, '')
}

function canUseCoreFastConfig(targets: readonly string[], contents: readonly string[]): boolean {
  // Single-file only so tests never share one thread-pool `DSH_HOME`, env, or console state.
  return targets.length === 1
    && targets.every(rel => rel.startsWith('tests/core/') && rel.endsWith('.spec.ts'))
    && contents.every(text => !CORE_DISALLOWED_RE.test(text))
}

function canUseClientFastConfig(targets: readonly string[], contents: readonly string[]): boolean {
  return targets.length === 1
    && targets.every(rel => rel.startsWith('tests/client/') && (rel.endsWith('.spec.ts') || rel.endsWith('.spec.tsx')))
    && contents.every(text => !CLIENT_FAST_DISALLOWED_RE.test(text))
}

function probeHostFastAvailability(workspaceRoot: string): { readonly ok: true } | { readonly ok: false; readonly warn: boolean } {
  const vendorDir = path.join(workspaceRoot, 'vendor', 'dsh')
  if (!fs.existsSync(vendorDir)) return { ok: false, warn: false }
  const requiredLibs = [
    path.join(vendorDir, 'packages', 'core', 'agent', 'lib', 'index.js'),
    path.join(vendorDir, 'packages', 'core', 'session', 'lib', 'index.js'),
    path.join(vendorDir, 'packages', 'core', 'tools', 'lib', 'index.js'),
    path.join(vendorDir, 'packages', 'client', 'ui-primitives', 'lib', 'client.js'),
  ]
  if (requiredLibs.some(p => !fs.existsSync(p))) {
    return { ok: false, warn: true }
  }
  const identity = currentVendorIdentity(workspaceRoot)
  if (identity === undefined) return { ok: false, warn: true }
  if (!isStampCurrent(readVendorStamp(workspaceRoot), identity)) return { ok: false, warn: true }
  return { ok: true }
}

function resolveTddRoute(
  workspaceRoot: string,
  targets: readonly string[],
  contents: readonly string[],
  fromSource: boolean,
): { readonly modeLabel: 'core-fast' | 'client-fast' | 'host-fast' | 'full'; readonly configPath: string } {
  if (canUseCoreFastConfig(targets, contents)) {
    return { modeLabel: 'core-fast', configPath: CORE_CONFIG }
  }
  if (canUseClientFastConfig(targets, contents)) {
    return { modeLabel: 'client-fast', configPath: CLIENT_CONFIG }
  }
  const singleHostOrClient = targets.length === 1
    && (targets[0]!.startsWith('tests/host/') || targets[0]!.startsWith('tests/client/'))
  if (!fromSource && singleHostOrClient) {
    const probe = probeHostFastAvailability(workspaceRoot)
    if (probe.ok) return { modeLabel: 'host-fast', configPath: HOST_FAST_CONFIG }
    if (probe.warn) {
      process.stderr.write('tdd: vendor built libs missing/stale; falling back to full (run bash tools/dev/prepare.sh for host-fast)\n')
    }
  }
  return { modeLabel: 'full', configPath: FULL_CONFIG }
}

async function main(): Promise<void> {
  let opts: ParsedArgs
  try {
    opts = parseArgs(process.argv.slice(2))
  } catch (err) {
    process.stderr.write(`tdd: ${err instanceof Error ? err.message : String(err)}\n`)
    usage()
    process.exitCode = 2
    return
  }
  if (opts.help) {
    usage()
    return
  }
  if (opts.filters.length === 0) {
    process.stderr.write('tdd: at least one file or filter is required (use `pnpm test` for full runs)\n')
    usage()
    process.exitCode = 2
    return
  }

  const workspaceRoot = opts.root ?? ROOT
  const normalized = opts.filters.map(item => normalizeFilter(workspaceRoot, item))
  const targets = walkSuites(workspaceRoot).filter(rel =>
    normalized.some(f => rel === f || rel.startsWith(`${f}/`) || rel.includes(f)),
  )
  if (targets.length === 0) {
    process.stderr.write(`tdd: filter matched 0 suites: ${opts.filters.join(', ')}\n`)
    process.exitCode = 2
    return
  }

  const contents = targets.map(rel => fs.readFileSync(path.join(workspaceRoot, rel), 'utf8'))
  const directiveProblems: string[] = []
  let lazyTestDirectiveProblems: ((rel: string, text: string) => string[]) | undefined
  for (let i = 0; i < targets.length; i += 1) {
    const rel = targets[i] ?? ''
    const text = contents[i] ?? ''
    const code = stripNonCode(text)
    if (/\bretr(?:y|ies)\b/u.test(code)) {
      lazyTestDirectiveProblems ??= (await import('./lanes.ts')).testDirectiveProblems
      directiveProblems.push(...lazyTestDirectiveProblems(rel, text))
    } else {
      directiveProblems.push(...regexDirectiveProblems(rel, text))
    }
  }
  if (directiveProblems.length > 0) {
    process.stderr.write(`tdd: forbidden test directives found:\n${directiveProblems.map(p => `  ${p}`).join('\n')}\n`)
    process.exitCode = 2
    return
  }

  const builtProblems = builtPackageStalenessProblems(workspaceRoot, targets)
  if (builtProblems.length > 0) {
    process.stderr.write(`tdd: ${builtProblems.join('\n')}\n`)
    process.exitCode = 2
    return
  }

  const { modeLabel, configPath } = resolveTddRoute(workspaceRoot, targets, contents, opts.fromSource)
  const maxWorkers = targets.length === 1 ? 1 : vitestWorkerBudget()
  if (targets.length > 1) lowerProcessPriority()
  const vitestTmpRoot = tmpDir('vitest')
  const tempHome = fs.mkdtempSync(path.join(vitestTmpRoot, 'tdd-home-'))
  const reportPath = path.join(tempHome, 'vitest-report.json')
  const childEnv: NodeJS.ProcessEnv = {
    ...buildBudgetedToolEnv(process.env, toolThreadBudget()),
    DSH_HOME: tempHome,
    ASSISTANT_VITEST_RUN_DIR: tempHome,
    TMPDIR: vitestTmpRoot,
    TMP: vitestTmpRoot,
    TEMP: vitestTmpRoot,
  }
  applyNodeCompileCacheEnv(childEnv)
  Reflect.deleteProperty(childEnv, 'VITEST_MAX_WORKERS')

  const started = Date.now()
  let status = 1
  let report: unknown = null
  let capturedStdout = ''
  let capturedStderr = ''
  try {
    const res = spawnSync(
      VITEST_BIN,
      [
        'run',
        '--root',
        workspaceRoot,
        '--config',
        configPath,
        `--maxWorkers=${maxWorkers}`,
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${reportPath}`,
        ...targets,
      ],
      {
        cwd: workspaceRoot,
        encoding: 'utf8',
        stdio: opts.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
        env: childEnv,
      },
    )
    status = res.status ?? 1
    if (opts.quiet) {
      capturedStdout = res.stdout ?? ''
      capturedStderr = res.stderr ?? ''
    }
    if (fs.existsSync(reportPath)) {
      try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) } catch { report = null }
    }
  } finally {
    fs.rmSync(tempHome, { recursive: true, force: true })
    reapStaleVitestHomes(vitestTmpRoot)
  }

  const wall = (Date.now() - started) / 1000
  const skipAllowedFiles = new Set(targets.filter(rel => rel.startsWith('tests/live/')))
  const evalRes = evaluateVitestReport(report, targets, workspaceRoot, { skipAllowedFiles })
  if (status === 0 && evalRes.ok) {
    process.stdout.write(`✓ tdd (${modeLabel}): ${evalRes.passed} passed across ${targets.length} file(s) in ${wall.toFixed(2)}s\n`)
    if (evalRes.skipped > 0 && targets.some(rel => rel.startsWith('tests/live/'))) {
      process.stdout.write(`SKIP ${evalRes.skipped} suite(s)/case(s) in live lane (no model evidence collected)\n`)
    }
    return
  }
  if (opts.quiet) {
    if (capturedStdout) process.stdout.write(capturedStdout)
    if (capturedStderr) process.stderr.write(capturedStderr)
  }
  for (const problem of evalRes.problems) process.stderr.write(`tdd: ${problem}\n`)
  process.exitCode = status !== 0 ? status : 1
}

await main()
