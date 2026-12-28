/**
 * Per-key FIFO async serializer with automatic in-flight teardown tracking.
 *
 * Keeps a rejection on one task from poisoning later callers queued on the same key,
 * auto-prunes idle keys when their tail settles, and lets teardown drain all tracked
 * (or prefix-matched) tasks including follow-ups enqueued mid-drain.
 *
 * @module dsh-smart-assistant/host/serial-queue
 */

/** Per-key FIFO async serializer with automatic in-flight teardown tracking. */
export class KeyedSerialQueue {
  private readonly tails = new Map<string, Promise<void>>()
  private readonly inFlight = new Map<Promise<void>, string>()

  /**
   * Enqueue `fn` behind prior tasks on `key`; a prior rejection never poisons later callers.
   * @param key - Serialization bucket key (e.g. `'brain:all'`, `'matters:all'`).
   * @param fn - Critical-section callback returning a value or promise.
   * @returns Promise settled with `fn`'s result or rejection.
   */
  run<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve()
    const result = prev.then(() => fn())
    const settled = result.then(() => undefined, () => undefined)
    this.tails.set(key, settled)
    this.inFlight.set(settled, key)
    void settled.finally(() => {
      this.inFlight.delete(settled)
      if (this.tails.get(key) === settled) {
        this.tails.delete(key)
      }
    })
    return result
  }

  /** Active + queued task count across all keys. */
  get pendingCount(): number {
    return this.inFlight.size
  }

  /**
   * Drain tracked tasks (optionally matching `keyPrefix`) plus follow-ups enqueued mid-drain.
   * @param keyPrefix - Optional key prefix filter (drains all keys when omitted).
   * @param maxPasses - Maximum drain iterations before returning (default `20`).
   */
  async drain(keyPrefix?: string, maxPasses = 20): Promise<void> {
    for (let pass = 0; pass < maxPasses; pass += 1) {
      const pending: Promise<void>[] = []
      for (const [task, key] of this.inFlight) {
        if (keyPrefix === undefined || key.startsWith(keyPrefix)) {
          pending.push(task)
        }
      }
      if (pending.length === 0) return
      await Promise.allSettled(pending)
    }
  }
}
