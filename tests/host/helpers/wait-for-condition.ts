/**
 * Bounded condition wait for real-loop tests. Prefer this over a blind sleep or retry:
 * the predicate observes the state the assertion will use and the loop stops as soon as it is
 * ready (or fails on the caller's normal assertion at the deadline).
 */
export async function waitForCondition(
  predicate: () => boolean | Promise<boolean>,
  options: { readonly timeoutMs: number; readonly intervalMs?: number; readonly maxAttempts?: number },
): Promise<boolean> {
  const deadline = Date.now() + options.timeoutMs
  const intervalMs = options.intervalMs ?? 25
  const maxAttempts = options.maxAttempts ?? Number.POSITIVE_INFINITY
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (await predicate()) return true
    if (Date.now() >= deadline) return false
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
  return false
}
