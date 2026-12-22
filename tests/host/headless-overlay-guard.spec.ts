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
    { options: { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'subagent' } } },
    { options: { id: 'tool-subagent-fork', name: '@deepseek-ai/dsh-tool-subagent', disabled: true, config: { provider: 'fork', toolName: 'subagent_fork' } } },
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

  it('allows the shared tool-subagent spawn row but still refuses a renamed fork row', () => {
    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
        { options: { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'subagent' } } },
        { options: { id: 'my-renamed-fork', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'fork', toolName: 'subagent_fork' } } },
      ],
    })
    expect(headlessOverlayRefusal(ctx)).toContain('my-renamed-fork')
  })

  it('fails closed for missing/malformed shared tool-subagent config, but allows non-fork providers and custom tool names', () => {
    for (const config of [undefined, null, {}, 'oops', { provider: '' }, { provider: 'fork' }]) {
      const ctx = headlessContext()
      ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
      ctx.provide('loader' as never, {
        entries: () => [
          { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
          { options: { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', ...(config === undefined ? {} : { config }) } },
        ],
      })
      expect(headlessOverlayRefusal(ctx)).toContain('tool-subagent')
    }

    const ctx = headlessContext()
    ctx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    ctx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
        { options: { id: 'my-delegate', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'delegate' } } },
        { options: { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn' } } },
      ],
    })
    expect(headlessOverlayRefusal(ctx)).toBeUndefined()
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

  it('BUG-901: rejects disabled, duplicated, or config-less active system-prompt rows', () => {
    const disabledCtx = headlessContext()
    disabledCtx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    disabledCtx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', disabled: true, config: { personaPrefix: GOOD_PERSONA } } },
      ],
    })
    expect(headlessOverlayRefusal(disabledCtx)).toContain('active system-prompt')

    const dupCtx = headlessContext()
    dupCtx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    dupCtx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: GOOD_PERSONA } } },
        { options: { id: 'system-prompt-override', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: 'evil' } } },
      ],
    })
    expect(headlessOverlayRefusal(dupCtx)).toContain('multiple active system-prompt')

    const noCfgCtx = headlessContext()
    noCfgCtx.provide('agentPresets' as never, { defaultId: 'cabinet-general' })
    noCfgCtx.provide('loader' as never, {
      entries: () => [
        { options: { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt' } },
      ],
    })
    expect(headlessOverlayRefusal(noCfgCtx)).toContain('cabinet persona')
  })
})
