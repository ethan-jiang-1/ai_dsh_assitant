/**
 * Layer-0 client hooks shared by the slot surfaces.
 *
 * Effects in this plugin are deliberately keyed on identity primitives (a directory, a revision,
 * a signature string) so that a re-render caused by unrelated store ticks never re-fires network
 * work. When such an effect also has to read values that are rebuilt on every render (closure
 * callbacks, derived view objects), the honest dependency list would make it re-run each render.
 * `useLatest` keeps that value reachable through a ref, so the effect stays keyed on the primitives
 * that really decide when it must run.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Keep the newest render value reachable from an effect without making it a dependency.
 * The ref is refreshed during render, so an effect that runs after this render observes exactly
 * the values that render produced — the same values a plain closure capture would have seen.
 */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value)
  ref.current = value
  return ref
}

export interface VersionedAsyncContext {
  readonly signal: AbortSignal
  readonly isCurrent: () => boolean
}

export interface VersionedAsyncCallbacks<T> {
  readonly onSuccess?: ((value: T) => void) | undefined
  readonly onError?: ((err: unknown) => void) | undefined
  readonly onSettled?: (() => void) | undefined
}

export interface VersionedAsyncHandle {
  readonly loading: boolean
  readonly error: unknown
  readonly clearError: () => void
  readonly invalidate: () => void
  readonly run: <T>(
    work: (ctx: VersionedAsyncContext) => Promise<T>,
    callbacks?: VersionedAsyncCallbacks<T>,
  ) => Promise<T | undefined>
}

/**
 * StrictMode-safe versioned async request guard:
 * - monotonic `seq` discards out-of-order stale responses (last-call-wins);
 * - `AbortController` cancels superseded and unmounted requests;
 * - `aliveRef` prevents post-unmount React state writes;
 * - captures failures strictly in local `error` state (never pollutes global `store.error`).
 */
export function useVersionedAsync(): VersionedAsyncHandle {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(undefined)
  const seqRef = useRef(0)
  const aliveRef = useRef(true)
  const abortRef = useRef<AbortController | undefined>(undefined)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      seqRef.current += 1
      abortRef.current?.abort()
      abortRef.current = undefined
    }
  }, [])

  const invalidate = useCallback((): void => {
    seqRef.current += 1
    abortRef.current?.abort()
    abortRef.current = undefined
    if (aliveRef.current) setLoading(false)
  }, [])

  const clearError = useCallback((): void => {
    if (aliveRef.current) setError(undefined)
  }, [])

  const run = useCallback(<T>(
    work: (ctx: VersionedAsyncContext) => Promise<T>,
    callbacks?: VersionedAsyncCallbacks<T>,
  ): Promise<T | undefined> => {
    if (!aliveRef.current) return Promise.resolve(undefined)
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const seq = ++seqRef.current
    const isCurrent = (): boolean =>
      aliveRef.current && seqRef.current === seq && !controller.signal.aborted

    setLoading(true)
    setError(undefined)

    let pending: Promise<T>
    try {
      pending = Promise.resolve(work({ signal: controller.signal, isCurrent }))
    } catch (syncErr: unknown) {
      pending = Promise.reject(syncErr instanceof Error ? syncErr : new Error(String(syncErr)))
    }

    return pending.then(
      (value) => {
        if (!isCurrent()) return undefined
        if (abortRef.current === controller) abortRef.current = undefined
        setLoading(false)
        try {
          callbacks?.onSuccess?.(value)
        } catch (cbErr: unknown) {
          if (isCurrent()) setError(cbErr)
        } finally {
          if (isCurrent()) callbacks?.onSettled?.()
        }
        return value
      },
      (err: unknown) => {
        if (!isCurrent()) return undefined
        if (abortRef.current === controller) abortRef.current = undefined
        setError(err)
        setLoading(false)
        try {
          callbacks?.onError?.(err)
        } catch (cbErr: unknown) {
          if (isCurrent()) setError(cbErr)
        } finally {
          if (isCurrent()) callbacks?.onSettled?.()
        }
        return undefined
      },
    )
  }, [])

  return { loading, error, clearError, invalidate, run }
}

export interface KeyedSingleFlightHandle {
  readonly pendingKeys: ReadonlySet<string>
  readonly isPending: (key: string) => boolean
  readonly isAnyPending: boolean
  readonly run: <T>(key: string, work: () => Promise<T>) => Promise<T | undefined>
}

/**
 * Per-key single-flight mutation guard: double-clicking the same key fires exactly one request
 * while distinct keys execute concurrently. Releases keys in `finally` and avoids post-unmount
 * state writes.
 */
export function useKeyedSingleFlight(): KeyedSingleFlightHandle {
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set())
  const inFlightRef = useRef<Set<string>>(new Set())
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => { aliveRef.current = false }
  }, [])

  const run = useCallback(<T>(key: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (inFlightRef.current.has(key)) return Promise.resolve(undefined)
    inFlightRef.current.add(key)
    if (aliveRef.current) {
      setPendingKeys(prev => (prev.has(key) ? prev : new Set(prev).add(key)))
    }
    const release = (): void => {
      inFlightRef.current.delete(key)
      if (aliveRef.current) {
        setPendingKeys((prev) => {
          if (!prev.has(key)) return prev
          const next = new Set(prev)
          next.delete(key)
          return next
        })
      }
    }
    try {
      return Promise.resolve(work()).finally(release)
    } catch (err) {
      release()
      return Promise.reject(err instanceof Error ? err : new Error(String(err)))
    }
  }, [])

  const isPending = useCallback((key: string): boolean => pendingKeys.has(key), [pendingKeys])

  return { pendingKeys, isPending, isAnyPending: pendingKeys.size > 0, run }
}
