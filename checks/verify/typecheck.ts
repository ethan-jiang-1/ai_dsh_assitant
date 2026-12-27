#!/usr/bin/env node
/**
 * Bounded concurrent read-only `--noEmit` TypeScript runner (`pnpm typecheck`).
 *
 * Why this exists: `pnpm typecheck` checks five independent tsconfig graphs (`core`, `host`,
 * `client`, `test`, `scripts`). Running them serially pays the sum of all five compiler startups
 * (~18s locally, ~22s on CI), while an unbounded `Promise.all` spawns 5 heavy `tsc` processes at
 * once on a shared host. A bounded worker pool (default `max(1, min(2, floor(cores/2)))`, overridden
 * by `ASSISTANT_TYPECHECK_WORKERS` / `ASSISTANT_TOOL_WORKERS`) plus lowered scheduling priority keeps
 * every check identical (`--noEmit`, zero writes to `lib/`) while yielding CPU/memory to the host.
 *
 * Usage: node checks/verify/typecheck.ts <tsconfig1> [<tsconfig2> ...]
 * Exit 0 = every tsconfig compiled cleanly; 1 = at least one failed; 2 = invalid CLI usage.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyNodeCompileCacheEnv } from '../../tools/dev/compile-cache.ts'
import { lowerProcessPriority, typecheckWorkerBudget } from '../test/cpu-budget.ts'

export interface TypecheckProjectResult {
  readonly project: string
  readonly ok: boolean
  readonly status: number | null
  readonly output: string
  readonly durationMs: number
}

const DEFAULT_REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const DEFAULT_TSC_BIN = join(DEFAULT_REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc')

/** Build `tsc --noEmit` invocation args for one project config. */
export function buildTscArgs(project: string, tscBin = DEFAULT_TSC_BIN): string[] {
  return [tscBin, '--noEmit', '-p', project, '--pretty', 'false']
}

const BUILT_DTS_OUTPUTS = [
  'packages/dsh-smart-assistant/lib/index.d.ts',
  'packages/dsh-smart-assistant/lib/roster.d.ts',
] as const

/**
 * Return an actionable clean-clone hint when built declaration outputs required by `checks/eval`
 * have not been emitted by `pnpm build` yet.
 */
export function missingBuiltDtsHint(
  repoRoot = DEFAULT_REPO_ROOT,
  pathExists: (path: string) => boolean = existsSync,
): string | undefined {
  const missing = BUILT_DTS_OUTPUTS.filter(rel => !pathExists(join(repoRoot, rel)))
  if (missing.length === 0) return undefined
  return `typecheck: missing built declaration outputs (${missing.join(', ')}) required by checks/eval — run \`pnpm build\` once on a clean clone, then retry.`
}

/**
 * Return an actionable clean-clone hint when `tsconfig.scripts.json` fails because `checks/eval`
 * imports built declaration outputs that have not been emitted by `pnpm build` yet.
 */
export function missingBuiltLibHint(
  failedProjects: readonly TypecheckProjectResult[],
  repoRoot = DEFAULT_REPO_ROOT,
  pathExists: (path: string) => boolean = existsSync,
): string | undefined {
  const touchedScripts = failedProjects.some(result => result.project.endsWith('tsconfig.scripts.json'))
  if (!touchedScripts) return undefined
  return missingBuiltDtsHint(repoRoot, pathExists)
}

/**
 * Check all `projects` with a bounded worker pool and fail closed when `projects` is empty or any project fails.
 * Results always preserve the caller's declaration order regardless of completion order.
 */
export async function runTypecheckProjects(
  projects: readonly string[],
  runOne: (project: string) => Promise<TypecheckProjectResult>,
  options: { readonly concurrency?: number } = {},
): Promise<{ readonly ok: boolean; readonly results: readonly TypecheckProjectResult[] }> {
  if (projects.length === 0) {
    return { ok: false, results: [] }
  }
  const rawLimit = options.concurrency ?? typecheckWorkerBudget()
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(projects.length, Math.floor(rawLimit)))
    : 1
  const results = new Array<TypecheckProjectResult>(projects.length)
  let nextIndex = 0
  const worker = async (): Promise<void> => {
    while (nextIndex < projects.length) {
      const index = nextIndex
      nextIndex += 1
      const project = projects[index]
      if (project === undefined) return
      results[index] = await runOne(project)
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
  return {
    ok: results.every(result => result.ok),
    results,
  }
}

function spawnProject(project: string, repoRoot: string, tscBin: string): Promise<TypecheckProjectResult> {
  const started = Date.now()
  return new Promise((resolveResult) => {
    const child = spawn(process.execPath, buildTscArgs(project, tscBin), {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { output += chunk })
    child.stderr.on('data', (chunk: string) => { output += chunk })
    child.once('error', (error) => {
      resolveResult({
        project,
        ok: false,
        status: null,
        output: `${output}${error.message}\n`,
        durationMs: Date.now() - started,
      })
    })
    child.once('close', (code) => {
      resolveResult({
        project,
        ok: code === 0,
        status: code,
        output,
        durationMs: Date.now() - started,
      })
    })
  })
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const flags = args.filter(arg => arg.startsWith('--'))
  const projects = args.filter(arg => !arg.startsWith('--'))
  if (flags.length > 0 || projects.length === 0) {
    console.error('usage: node checks/verify/typecheck.ts <tsconfig1> [<tsconfig2> ...]')
    process.exit(2)
  }

  if (!existsSync(DEFAULT_TSC_BIN)) {
    console.error('typecheck: node_modules/typescript/bin/tsc not found (run pnpm install)')
    process.exit(1)
  }

  const missingLib = missingBuiltDtsHint()
  if (missingLib !== undefined) {
    console.error(missingLib)
    process.exit(1)
  }

  lowerProcessPriority()
  applyNodeCompileCacheEnv(process.env)
  const concurrency = typecheckWorkerBudget()
  const started = Date.now()
  const summary = await runTypecheckProjects(
    projects,
    project => spawnProject(project, DEFAULT_REPO_ROOT, DEFAULT_TSC_BIN),
    { concurrency },
  )
  const wallMs = Date.now() - started

  for (const result of summary.results) {
    const label = result.ok ? 'ok  ' : 'FAIL'
    const seconds = (result.durationMs / 1000).toFixed(2)
    console.log(`  ${label} ${result.project} (${seconds}s)`)
  }

  const failed = summary.results.filter(result => !result.ok)
  if (failed.length > 0) {
    for (const result of failed) {
      console.error(`\n── ${result.project} (exit ${String(result.status)}) ──`)
      const trimmed = result.output.trim()
      if (trimmed !== '') console.error(trimmed)
    }
    console.error(`\ntypecheck: ${failed.length} of ${summary.results.length} project(s) failed in ${(wallMs / 1000).toFixed(2)}s (concurrency=${concurrency})`)
    const libHint = missingBuiltLibHint(failed)
    if (libHint !== undefined) console.error(libHint)
    process.exit(1)
  }

  console.log(`typecheck: ${summary.results.length} project(s) passed in ${(wallMs / 1000).toFixed(2)}s (concurrency=${concurrency})`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
