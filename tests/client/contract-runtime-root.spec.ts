import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  provideOptionalService,
  readOptionalService,
  subscribeOptionalServices,
} from '../../packages/dsh-smart-assistant/src/client/contract/runtime.ts'

const CORDIS_ROOT = Symbol.for('cordis.root')

describe('client optional-service bridge under Cordis 4.2', () => {
  it('exposes the root through Context.root while the removed root property is absent', () => {
    const root = new Context()
    const child = root.extend()
    expect(Reflect.get(child, 'root')).toBeUndefined()
    expect(Reflect.get(child, Context.root)).toBe(root)
  })

  it('resolves optional services through the root symbol without reading ctx.root', () => {
    const root = {}
    const ctx = {
      [CORDIS_ROOT]: root,
      get root(): never { throw new Error('cannot get property "root" without inject') },
      get: () => undefined,
    }
    const changes = vi.fn()
    const unsubscribe = subscribeOptionalServices(ctx, changes)
    const svc = { id: 'fake-sessions' }
    const dispose = provideOptionalService(ctx, 'sessions', svc)

    expect(readOptionalService(ctx, 'sessions')).toBe(svc)
    expect(changes).toHaveBeenCalledTimes(1)

    dispose()
    expect(readOptionalService(ctx, 'sessions')).toBeUndefined()
    expect(changes).toHaveBeenCalledTimes(2)
    unsubscribe()
  })

  it('still accepts structural mocks carrying a plain root field', () => {
    const ctx = { root: {}, get: () => undefined }
    const dispose = provideOptionalService(ctx, 'remote', { id: 'fake-remote' })
    expect(readOptionalService(ctx, 'remote')).toEqual({ id: 'fake-remote' })
    dispose()
  })
})
