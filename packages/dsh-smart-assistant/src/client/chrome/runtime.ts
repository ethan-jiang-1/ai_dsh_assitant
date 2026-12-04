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

const optSvc = new WeakMap<object, Map<string, unknown>>(), optSub = new WeakMap<object, Set<() => void>>()
export function provideOptionalService(ctx: { readonly root: object }, name: string, svc: unknown): void {
  const map = optSvc.get(ctx.root) ?? new Map<string, unknown>(); optSvc.set(ctx.root, map); map.set(name, svc); optSub.get(ctx.root)?.forEach(fn => fn())
}
export const readOptionalService = <T>(ctx: { readonly root?: object; readonly get?: (n: string) => unknown }, name: string): T | undefined =>
  (ctx.get?.(name) ?? (ctx as Readonly<Record<string, unknown>>)[name] ?? (ctx.root !== undefined ? optSvc.get(ctx.root)?.get(name) : undefined)) as T | undefined
export function subscribeOptionalServices(ctx: { readonly root?: object }, fn: () => void): () => void {
  if (ctx.root === undefined) return () => {}
  const set = optSub.get(ctx.root) ?? new Set<() => void>(); optSub.set(ctx.root, set); set.add(fn); return () => { set.delete(fn) }
}
