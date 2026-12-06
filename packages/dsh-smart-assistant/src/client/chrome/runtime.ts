/**
 * Module-table `require` bridge handed to the classic-script client factory.
 * @module dsh-smart-assistant/client/runtime
 */
import type { ClientRequire } from './contracts'

const bound: { require?: ClientRequire } = {}

export function bindClientRequire(require: ClientRequire): void {
  bound.require = require
}

export function clientRequire<T = unknown>(specifier: string): T {
  if (bound.require === undefined) throw new Error('client factory not materialized — no module-table require is bound')
  return bound.require(specifier) as T
}

export function reactSurface(): typeof import('react') {
  return clientRequire<typeof import('react')>('react')
}

export const createElement: typeof import('react')['createElement'] = ((
  ...args: Parameters<typeof import('react')['createElement']>
): ReturnType<typeof import('react')['createElement']> => reactSurface().createElement(...args)) as typeof import('react')['createElement']
export type El = ReturnType<typeof createElement>

const optSvc = new WeakMap<object, Map<string, { readonly token: symbol; readonly svc: unknown }[]>>(), optSub = new WeakMap<object, Set<() => void>>()
export function provideOptionalService(ctx: { readonly root: object }, name: string, svc: unknown): () => void {
  const token = Symbol(name), map = optSvc.get(ctx.root) ?? new Map<string, { readonly token: symbol; readonly svc: unknown }[]>(); optSvc.set(ctx.root, map)
  const stack = map.get(name) ?? []; stack.push({ token, svc }); map.set(name, stack); optSub.get(ctx.root)?.forEach(fn => fn())
  return () => {
    const cur = optSvc.get(ctx.root)?.get(name); const idx = cur?.findIndex(e => e.token === token) ?? -1
    if (cur === undefined || idx < 0) return
    const wasTop = idx === cur.length - 1; cur.splice(idx, 1)
    if (cur.length === 0) optSvc.get(ctx.root)?.delete(name)
    if (wasTop) optSub.get(ctx.root)?.forEach(fn => fn())
  }
}
export function readOptionalService<T>(ctx: { readonly root?: object; readonly get?: (n: string) => unknown }, name: string): T | undefined {
  const stack = ctx.root !== undefined ? optSvc.get(ctx.root)?.get(name) : undefined
  const cached = stack !== undefined && stack.length > 0 ? stack[stack.length - 1]!.svc : undefined
  if (cached !== undefined) return cached as T
  try {
    const viaGet = ctx.get?.(name)
    if (viaGet !== undefined) return viaGet as T
  } catch { /* uninjected Cordis service */ }
  if (name.includes('.')) return undefined
  try { return (ctx as Readonly<Record<string, unknown>>)[name] as T | undefined } catch { return undefined }
}
export function subscribeOptionalServices(ctx: { readonly root?: object }, fn: () => void): () => void {
  if (ctx.root === undefined) return () => {}
  const set = optSub.get(ctx.root) ?? new Set<() => void>(); optSub.set(ctx.root, set); set.add(fn); return () => { set.delete(fn) }
}
