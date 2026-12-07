/**
 * Module-table `require` bridge handed to the classic-script client factory.
 * @module dsh-smart-assistant/client/runtime
 */
import type { ClientContext, ClientRequire } from './contracts'

const bound: { require?: ClientRequire } = {}

export function bindClientRequire(require: ClientRequire): void {
  bound.require = require
}

export function clientRequire(specifier: string): unknown {
  if (bound.require == null) throw new Error('client factory not materialized — no module-table require is bound')
  return bound.require(specifier)
}

export function reactSurface(): typeof import('react') {
  return clientRequire('react') as typeof import('react')
}

export const createElement: typeof import('react')['createElement'] = ((
  ...args: Parameters<typeof import('react')['createElement']>
): ReturnType<typeof import('react')['createElement']> => reactSurface().createElement(...args)) as typeof import('react')['createElement']
export type El = ReturnType<typeof createElement>

const optSvc = new WeakMap<object, Map<string, { readonly token: symbol; readonly svc: unknown }[]>>()
const optSub = new WeakMap<object, Set<() => void>>()
export function provideOptionalService(ctx: { readonly root: object }, name: string, svc: unknown): () => void {
  const token = Symbol(name)
  const map = optSvc.get(ctx.root) ?? new Map<string, { readonly token: symbol; readonly svc: unknown }[]>()
  optSvc.set(ctx.root, map)
  const stack = map.get(name) ?? []
  stack.push({ token, svc })
  map.set(name, stack)
  optSub.get(ctx.root)?.forEach((fn) => { fn() })
  return () => {
    const cur = optSvc.get(ctx.root)?.get(name)
    const idx = cur?.findIndex(e => e.token === token) ?? -1
    if (cur == null || idx < 0) return
    const wasTop = idx === cur.length - 1
    cur.splice(idx, 1)
    if (!cur.length) optSvc.get(ctx.root)?.delete(name)
    if (wasTop) optSub.get(ctx.root)?.forEach((fn) => { fn() })
  }
}
export interface OptionalServiceMap {
  readonly sessions: ClientContext['sessions']
  readonly remote: ClientContext['remote']
  readonly 'remote.userQuestions': NonNullable<ClientContext['remote']>['userQuestions']
}

export function readOptionalService<K extends keyof OptionalServiceMap>(
  ctx: { readonly root?: object; readonly get?: (n: string) => unknown },
  name: K,
): OptionalServiceMap[K] | undefined
export function readOptionalService(
  ctx: { readonly root?: object; readonly get?: (n: string) => unknown },
  name: string,
): unknown
export function readOptionalService(
  ctx: { readonly root?: object; readonly get?: (n: string) => unknown },
  name: string,
): unknown {
  const stack = ctx.root != null ? optSvc.get(ctx.root)?.get(name) : undefined
  const cached = stack != null && stack.length > 0 ? stack[stack.length - 1]?.svc : undefined
  if (cached != null) return cached
  try {
    const viaGet = ctx.get?.(name)
    if (viaGet != null) return viaGet
  } catch { /* uninjected Cordis service */ }
  if (name.includes('.')) return undefined
  try { return (ctx as Readonly<Record<string, unknown>>)[name] } catch { return undefined }
}
export function subscribeOptionalServices(ctx: { readonly root?: object }, fn: () => void): () => void {
  if (ctx.root == null) return () => {}
  const set = optSub.get(ctx.root) ?? new Set<() => void>(); optSub.set(ctx.root, set); set.add(fn); return () => { set.delete(fn) }
}
export function mountedSid(ctx: ClientContext): string | undefined {
  return ctx.sidebarRight?.mounted?.getSnapshot()
}
export function useMountedSessionId(ctx: ClientContext): string | undefined {
  const { useEffect, useState } = reactSurface(), m = ctx.sidebarRight?.mounted
  const [sid, setSid] = useState<string | undefined>(() => m?.getSnapshot())
  useEffect(() => { setSid(m?.getSnapshot()); return m?.subscribe?.(() => { setSid(m.getSnapshot()) }) }, [m])
  return sid
}
