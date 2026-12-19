import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { headlessOverlayRefusal } from '../../packages/dsh-smart-assistant/src/host/headless-guard.ts'

function headlessContext(): Context {
  const ctx = new Context()
  ctx.provide('headlessStartup' as never, { task: 'probe', sessionId: undefined, json: false })
  return ctx
}

const GOOD_PERSONA = "You are the principal's long-lived personal advisor operating inside their desktop cabinet."

function goodLoaderEntries() {
  return [
    { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
    { options: { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: true } },
  ]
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

  it('allows a headless context with a cabinet registry default and the shipped overlay evidence', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, { entries: goodLoaderEntries })
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
  })

  it('BUG-695: refuses fail-closed when the loader service is missing', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('BUG-695: refuses fail-closed when the loader has no system-prompt row', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, { entries: () => [{ options: { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: true } }] })
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('refuses when the root system prompt still lacks the shipped overlay persona', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, {
      entries: () => [{ options: { id: 'system-prompt', config: { personaPrefix: 'You are a coding agent powered by the model.' } } }],
    })
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('refuses when an overlay-managed coding row is still active', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
        { options: { id: 'tool-bash' } },
      ],
    })
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('BUG-695: detects an active coding plugin by package name behind a renamed row id', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
        { options: { id: 'my-shell', name: '@deepseek-ai/dsh-tool-bash' } },
      ],
    })
    expect(headlessOverlayRefusal(ctx)).toContain('headless.patch.yml')
  })

  it('allows a headless context whose persona and coding rows match the overlay', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, { entries: goodLoaderEntries })
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
  })

  it('is inert on non-headless contexts', () => {
    const ctx = new Context()
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
    ctx.provide('agentPresets' as never, { defaultId: 'standard' })
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
  })
})
