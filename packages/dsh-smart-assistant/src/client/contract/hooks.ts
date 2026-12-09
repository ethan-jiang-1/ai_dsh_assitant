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
import { useRef } from 'react'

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
