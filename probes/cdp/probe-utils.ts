/**
 * The small helpers every browser probe re-declared: CLI argument parsing and sleep.
 *
 * Shared CLI helpers across browser probes: argument parsing and sleep.
 * The functions take `args` explicitly instead of closing over it so each probe
 * owns how it slices argv.
 */

/**
 * Read a `--name value` option from an argv slice.
 */
export function option(args: readonly string[], name: string, fallback?: string): string | undefined {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && at + 1 < args.length ? args[at + 1] : fallback
}

/**
 * Read a boolean flag from an argv slice.
 */
export function flag(args: readonly string[], name: string): boolean {
  return args.includes(`--${name}`)
}

/** Resolves after `ms` milliseconds. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

/**
 * Poll `predicate` until it returns a truthy value or `timeoutMs` elapses.
 * Returns the first truthy result (or the final falsy value on timeout).
 */
export async function waitForCondition<T>(
  predicate: () => T | Promise<T>,
  options: { readonly timeoutMs?: number; readonly intervalMs?: number } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 4_000
  const intervalMs = options.intervalMs ?? 50
  const deadline = Date.now() + timeoutMs
  let last = await predicate()
  while (!last && Date.now() < deadline) {
    await sleep(Math.min(intervalMs, Math.max(10, deadline - Date.now())))
    last = await predicate()
  }
  return last
}

/** Narrow an unknown value to a plain object record. */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return undefined
}

/** Filter an array-like unknown value down to plain object records. */
export function asRecordList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object' && !Array.isArray(item))
}

/** Convert scalar unknown values (or fallback) cleanly to string without `[object Object]`. */
export function asScalarText(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return fallback
}
