/**
 * Shared-host CPU budget and scheduling priority yielding helpers (pure Node 24, zero deps).
 *
 * Multiple DSH repositories, the live dev Web host, editors, and browsers share one machine.
 * Uncapped defaults (Vitest `availableParallelism() - 1`, 5-way `tsc`, 10-thread `oxlint`/`tsgolint`,
 * and `jscpd --workers auto`) starve interactive processes and trigger flaky suite timeouts.
 * Keeping every budget in one erasable-TS module guarantees `vitest.config.ts`, `checks/test/run.ts`,
 * `checks/verify/typecheck.ts`, `checks/verify/run-budgeted.ts`, `checks/verify/run.ts`,
 * `checks/eval/run.ts`, `tools/maintenance/probe-gates.ts`, and CDP probes share one source of truth.
 */
import os from 'node:os'
import { applyNodeCompileCacheEnv } from '../../tools/dev/compile-cache.ts'

/** Empirical ceiling: 3+ Vitest forks flaked assembled web boot on a loaded 10-core host; 2 passed 953/953. */
export const MAX_VITEST_WORKERS = 2

/** Ceiling for parallel `tsc --noEmit` graphs (memory + CPU headroom on shared hosts). */
export const MAX_TYPECHECK_WORKERS = 2

/** Ceiling for thread/worker pools in `oxlint`, `tsgolint` (`GOMAXPROCS`), `jscpd`, and Rayon tools (`tsdown`). */
export const MAX_TOOL_THREADS = 4

/** Default lowered priority (`nice=10` on POSIX, `BELOW_NORMAL_PRIORITY_CLASS` on Windows). */
export const DEFAULT_PRIORITY_TARGET = os.constants.priority.PRIORITY_BELOW_NORMAL

const DISABLED_PRIORITY_VALUES = new Set(['0', 'false', 'off', 'no'])

function parsePositiveInt(raw: string | undefined): number | undefined {
  const trimmed = raw?.trim()
  if (trimmed === undefined || !/^[1-9]\d*$/u.test(trimmed)) return undefined
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : undefined
}

function cappedHalfCores(ceiling: number, parallelism: number): number {
  const cores = Number.isFinite(parallelism) ? Math.max(1, Math.floor(parallelism)) : 1
  return Math.max(1, Math.min(ceiling, Math.floor(cores / 2)))
}

/**
 * Resolve the Vitest worker pool cap.
 * Precedence: `ASSISTANT_TEST_WORKERS` -> `VITEST_MAX_WORKERS` -> `max(1, min(2, floor(cores / 2)))`.
 */
export function vitestWorkerBudget(
  env: NodeJS.ProcessEnv = process.env,
  parallelism: number = os.availableParallelism(),
): number {
  return (
    parsePositiveInt(env.ASSISTANT_TEST_WORKERS)
    ?? parsePositiveInt(env.VITEST_MAX_WORKERS)
    ?? cappedHalfCores(MAX_VITEST_WORKERS, parallelism)
  )
}

/**
 * Resolve the `checks/verify/typecheck.ts` concurrent `tsc` process cap.
 * Precedence: `ASSISTANT_TYPECHECK_WORKERS` -> `ASSISTANT_TOOL_WORKERS` -> `max(1, min(2, floor(cores / 2)))`.
 */
export function typecheckWorkerBudget(
  env: NodeJS.ProcessEnv = process.env,
  parallelism: number = os.availableParallelism(),
): number {
  return (
    parsePositiveInt(env.ASSISTANT_TYPECHECK_WORKERS)
    ?? parsePositiveInt(env.ASSISTANT_TOOL_WORKERS)
    ?? cappedHalfCores(MAX_TYPECHECK_WORKERS, parallelism)
  )
}

/**
 * Resolve the thread/worker cap for heavy CLI checks (`oxlint`, `tsgolint`, `jscpd`, `tsdown`).
 * Precedence: `ASSISTANT_TOOL_WORKERS` -> `max(1, min(4, floor(cores / 2)))`.
 */
export function toolThreadBudget(
  env: NodeJS.ProcessEnv = process.env,
  parallelism: number = os.availableParallelism(),
): number {
  return parsePositiveInt(env.ASSISTANT_TOOL_WORKERS) ?? cappedHalfCores(MAX_TOOL_THREADS, parallelism)
}

/**
 * Mutate `env` in place to default `GOMAXPROCS` and `RAYON_NUM_THREADS` when unset or blank.
 */
export function applyBudgetedToolEnv(
  env: NodeJS.ProcessEnv = process.env,
  threads: number = toolThreadBudget(env),
): void {
  if (!env.GOMAXPROCS?.trim()) env.GOMAXPROCS = String(threads)
  if (!env.RAYON_NUM_THREADS?.trim()) env.RAYON_NUM_THREADS = String(threads)
  applyNodeCompileCacheEnv(env)
}

/**
 * Return a shallow copy of `env` with `GOMAXPROCS` and `RAYON_NUM_THREADS` defaulted when unset or blank.
 */
export function buildBudgetedToolEnv(
  env: NodeJS.ProcessEnv = process.env,
  threads: number = toolThreadBudget(env),
): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env }
  applyBudgetedToolEnv(next, threads)
  return next
}

export interface PriorityOps {
  readonly getPriority?: () => number
  readonly setPriority?: (priority: number) => void
}

export interface PriorityYieldResult {
  readonly applied: boolean
  readonly effective: number | undefined
  readonly target: number | undefined
  readonly reason: 'lowered' | 'already-yielded' | 'disabled' | 'unsupported'
}

/**
 * Resolve the target OS scheduling priority from `ASSISTANT_TEST_NICE`.
 * Returns `undefined` when explicitly opted out (`0`/`false`/`off`/`no`);
 * accepts explicit integers `1..19`; falls back to `DEFAULT_PRIORITY_TARGET` (10) otherwise.
 */
export function resolvePriorityTarget(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const raw = env.ASSISTANT_TEST_NICE?.trim().toLowerCase()
  if (raw === undefined || raw === '') return DEFAULT_PRIORITY_TARGET
  if (DISABLED_PRIORITY_VALUES.has(raw)) return undefined
  if (/^\d+$/u.test(raw)) {
    const parsed = Number(raw)
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 19) return parsed
  }
  return DEFAULT_PRIORITY_TARGET
}

/**
 * Idempotently lower the current process priority (inherited by spawned children on POSIX) so
 * tests and checks yield CPU to interactive hosts without stacking nice values on nested runs.
 */
export function lowerProcessPriority(
  env: NodeJS.ProcessEnv = process.env,
  ops: PriorityOps = {},
): PriorityYieldResult {
  const target = resolvePriorityTarget(env)
  if (target === undefined) {
    return { applied: false, effective: undefined, target: undefined, reason: 'disabled' }
  }
  const getPrio = ops.getPriority ?? (() => os.getPriority(0))
  const setPrio = ops.setPriority ?? ((priority: number) => {
    os.setPriority(0, priority)
  })
  try {
    const current = getPrio()
    if (current >= target) {
      return { applied: false, effective: current, target, reason: 'already-yielded' }
    }
    setPrio(target)
    return { applied: true, effective: target, target, reason: 'lowered' }
  } catch {
    return { applied: false, effective: undefined, target, reason: 'unsupported' }
  }
}
