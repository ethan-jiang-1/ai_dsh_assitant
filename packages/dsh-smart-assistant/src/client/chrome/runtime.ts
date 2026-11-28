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
