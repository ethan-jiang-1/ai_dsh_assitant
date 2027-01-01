/**
 * Direct React runtime & optional host service registry helpers for `dsh-smart-assistant/client`.
 * @module dsh-smart-assistant/client/contract/runtime
 */
import { useEffect, useState } from 'react'
import type { ClientContext } from './contracts'

const optSvc = new WeakMap<object, Map<string, { readonly token: symbol; readonly svc: unknown }[]>>()
const optSub = new WeakMap<object, Set<() => void>>()

/**
 * Resolve the root context of a client context. Cordis 4.2 (DSH 0.3.0) exposes it only as
 * `ctx[Context.root]` (`Symbol.for('cordis.root')`); reading `ctx.root` on a child context throws
 * `cannot get property "root" without inject`. Structural test mocks may still pass a plain `root`.
 */
const CORDIS_ROOT = Symbol.for('cordis.root')
type RootLike = { readonly [CORDIS_ROOT]?: unknown; readonly root?: unknown }
function rootOf(ctx: RootLike): object | undefined {
  const viaSymbol = ctx[CORDIS_ROOT]
  if (viaSymbol != null && typeof viaSymbol === 'object') return viaSymbol
  const viaField = ctx.root
  return viaField != null && typeof viaField === 'object' ? viaField : undefined
}

export function provideOptionalService(ctx: RootLike, name: string, svc: unknown): () => void {
  const token = Symbol(name)
  const root = rootOf(ctx)
  if (root === undefined) return () => {}
  const map = optSvc.get(root) ?? new Map<string, { readonly token: symbol; readonly svc: unknown }[]>()
  optSvc.set(root, map)
  const stack = map.get(name) ?? []
  stack.push({ token, svc })
  map.set(name, stack)
  optSub.get(root)?.forEach((fn) => { fn() })
  return () => {
    const cur = optSvc.get(root)?.get(name)
    const idx = cur?.findIndex(e => e.token === token) ?? -1
    if (cur == null || idx < 0) return
    const wasTop = idx === cur.length - 1
    cur.splice(idx, 1)
    if (!cur.length) optSvc.get(root)?.delete(name)
    if (wasTop) optSub.get(root)?.forEach((fn) => { fn() })
  }
}
export interface OptionalServiceMap {
  readonly sessions: ClientContext['sessions']
  readonly remote: ClientContext['remote']
  readonly 'remote:userQuestions': NonNullable<ClientContext['remote']>['userQuestions']
}

export function readOptionalService<K extends keyof OptionalServiceMap>(
  ctx: RootLike & { readonly get?: (n: string) => unknown },
  name: K,
): OptionalServiceMap[K] | undefined
export function readOptionalService(
  ctx: RootLike & { readonly get?: (n: string) => unknown },
  name: string,
): unknown
export function readOptionalService(
  ctx: RootLike & { readonly get?: (n: string) => unknown },
  name: string,
): unknown {
  const root = rootOf(ctx)
  const stack = root !== undefined ? optSvc.get(root)?.get(name) : undefined
  const cached = stack != null && stack.length > 0 ? stack[stack.length - 1]?.svc : undefined
  if (cached != null) return cached
  try {
    const viaGet = ctx.get?.(name)
    if (viaGet != null) return viaGet
  } catch { /* uninjected Cordis service */ }
  if (name.includes('.') || name.includes(':')) return undefined
  try { return Reflect.get(ctx, name) } catch { return undefined }
}
export function subscribeOptionalServices(ctx: RootLike, fn: () => void): () => void {
  const root = rootOf(ctx)
  if (root === undefined) return () => {}
  const set = optSub.get(root) ?? new Set<() => void>(); optSub.set(root, set); set.add(fn); return () => { set.delete(fn) }
}
export function mountedSid(ctx: ClientContext): string | undefined {
  return ctx.sidebarRight?.mounted?.getSnapshot()
}
export function useMountedSessionId(ctx: ClientContext): string | undefined {
  const m = ctx.sidebarRight?.mounted
  const [sid, setSid] = useState<string | undefined>(() => m?.getSnapshot())
  useEffect(() => { setSid(m?.getSnapshot()); return m?.subscribe?.(() => { setSid(m.getSnapshot()) }) }, [m])
  return sid
}
