import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { headlessOverlayRefusal } from '../../packages/dsh-smart-assistant/src/host/headless-guard.ts'

function headlessContext(): Context {
  const ctx = new Context()
  ctx.provide('headlessStartup' as never, { task: 'probe', sessionId: undefined, json: false })
  return ctx
}

describe('headless overlay fail-closed guard', () => {
  it('refuses a headless context with no cabinet preset registry', () => {
    const ctx = headlessContext()
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('refuses a headless context whose registry default is not a cabinet preset', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'standard' })
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('allows a headless context with a cabinet registry default', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
  })

  it('is inert on non-headless contexts', () => {
    const ctx = new Context()
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
    ctx.provide('agentPresets' as never, { defaultId: 'standard' })
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
  })
})
