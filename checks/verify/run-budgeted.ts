#!/usr/bin/env node
/**
 * Budgeted wrapper for heavy CLI static analyzers (`oxlint`, `jscpd`) on shared hosts.
 *
 * Caps thread/worker pools via `toolThreadBudget()`, defaults `GOMAXPROCS` (for `tsgolint`) and
 * `RAYON_NUM_THREADS`, and lowers OS scheduling priority so `pnpm lint` / `pnpm dup` yield CPU to
 * interactive hosts without sacrificing any diagnostic coverage.
 *
 * Usage: node checks/verify/run-budgeted.ts <oxlint|jscpd> [args...]
 */
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBudgetedToolEnv, lowerProcessPriority, toolThreadBudget } from '../test/cpu-budget.ts'

export type BudgetedToolName = 'oxlint' | 'jscpd'

const DEFAULT_REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))

function isBudgetedToolName(tool: string): tool is BudgetedToolName {
  return tool === 'oxlint' || tool === 'jscpd'
}

export interface BudgetedToolInvocation {
  readonly tool: BudgetedToolName
  readonly bin: string
  readonly args: readonly string[]
  readonly env: NodeJS.ProcessEnv
  readonly threads: number
}

/**
 * Build a budgeted CLI invocation for an allowlisted analyzer (`oxlint` or `jscpd`).
 * Preserves any explicit `--threads` / `--workers` flag provided by the caller.
 */
export function buildBudgetedToolInvocation(
  tool: string,
  extraArgs: readonly string[],
  options: {
    readonly repoRoot?: string
    readonly env?: NodeJS.ProcessEnv
    readonly parallelism?: number
  } = {},
): BudgetedToolInvocation {
  if (!isBudgetedToolName(tool)) {
    throw new Error(`run-budgeted: unsupported tool "${tool}" (allowed: oxlint, jscpd)`)
  }
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT
  const env = options.env ?? process.env
  const threads = toolThreadBudget(env, options.parallelism)
  const rawArgs = extraArgs[0] === '--' ? extraArgs.slice(1) : [...extraArgs]
  const args = [...rawArgs]
  if (tool === 'oxlint') {
    const hasThreads = args.some(arg => arg === '--threads' || arg.startsWith('--threads='))
    if (!hasThreads) args.unshift(`--threads=${threads}`)
  } else {
    const hasWorkers = args.some(arg => arg === '--workers' || arg.startsWith('--workers='))
    if (!hasWorkers) args.unshift('--workers', String(threads))
  }
  return {
    tool,
    bin: join(repoRoot, 'node_modules', '.bin', tool),
    args,
    env: buildBudgetedToolEnv(env, threads),
    threads,
  }
}

function main(): void {
  const [tool, ...extraArgs] = process.argv.slice(2)
  if (!tool || tool === '--help' || tool === '-h' || !isBudgetedToolName(tool)) {
    console.error('usage: node checks/verify/run-budgeted.ts <oxlint|jscpd> [args...]')
    process.exit(2)
  }
  lowerProcessPriority()
  const inv = buildBudgetedToolInvocation(tool, extraArgs)
  const result = spawnSync(inv.bin, [...inv.args], {
    cwd: DEFAULT_REPO_ROOT,
    stdio: 'inherit',
    env: inv.env,
    shell: process.platform === 'win32',
  })
  if (result.error) {
    console.error(`run-budgeted: failed to launch ${inv.tool}: ${result.error.message}`)
    process.exit(1)
  }
  process.exit(result.status ?? 1)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
