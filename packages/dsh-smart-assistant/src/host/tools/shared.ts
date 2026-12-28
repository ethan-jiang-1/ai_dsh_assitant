/**
 * Shared abort, search-rendering, and Lite-IFC taint helpers consumed by multiple
 * `host/tools/*` registrations.
 *
 * @module dsh-smart-assistant/host/tools/shared
 */
import type { CabinetHostService } from '../service.ts'

/** Read `signal.aborted` through a call so control-flow narrowing never hides post-`await` aborts. */
export function isSignalAborted(signal: AbortSignal): boolean {
  return signal.aborted
}

export function racePromiseWithAbort<T>(promise: Promise<T>, signal: AbortSignal, label: string): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => {})
    return Promise.reject(new Error(`${label} aborted`))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      void promise.catch(() => {})
      reject(new Error(`${label} aborted`))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(err instanceof Error ? err : new Error(String(err)))
      },
    )
  })
}

export const COMMON_SEARCH_OUTPUT_PROPS = {
  ok: { type: 'boolean' as const, required: true as const },
  hitCount: { type: 'integer' as const, required: true as const },
  text: { type: 'string' as const, required: true as const },
} as const

export function renderSearchText(_args: unknown, value: { readonly text: string }): [{ type: 'text'; text: string }] {
  return [{ type: 'text', text: value.text }]
}

export function propagateSelfAndAncestorsTaint(
  host: CabinetHostService,
  sid: string,
  kind: 'confidential' | 'untrusted',
  selfReason: string,
  ancestorReason: string,
): void {
  if (kind === 'confidential') host.taint.markConfidential(sid, selfReason)
  else host.taint.markUntrusted(sid, selfReason)
  if (host.getSubagentSeatBinding(sid) === undefined) {
    for (const ancestor of host.parentChainOf(sid)) {
      if (kind === 'confidential') host.taint.markConfidential(ancestor, ancestorReason)
      else host.taint.markUntrusted(ancestor, ancestorReason)
    }
  }
}
