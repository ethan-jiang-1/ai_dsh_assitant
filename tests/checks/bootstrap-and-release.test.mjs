/**
 * Pure unit tests for V2 `bootstrap.mjs` legacy/V2 preset cleanup and `checks/release/*` judges.
 */
import { describe, expect, it } from 'vitest'
import {
  OWNED_PRESET_IDS,
  RETIRED_PRESET_IDS,
  recordedPid,
  stripLegacyPatchBlock,
  stripPresetSelection,
} from '../../packages/dsh-smart-assistant/bootstrap.mjs'
import { handoffProblems } from '../../checks/release/handoff-core.mjs'
import { manualProfileCreateProblems, manifestShapeProblems } from '../../checks/release/publish-shape.mjs'

describe('bootstrap.mjs V1->V2 preset selection cleanup', () => {
  it('strips retired V1 selectedDefault: assistant during upgrade while keeping V2 cabinet selections', () => {
    const v1Patch = [
      '- id: agent-preset-registry',
      '  config:',
      '    default: assistant',
      '    selectedDefault: assistant',
      '',
    ].join('\n')
    const upgraded = stripPresetSelection(v1Patch, { presetIds: RETIRED_PRESET_IDS })
    expect(upgraded.action).toBe('removed')
    expect(upgraded.text).not.toContain('assistant')

    const v2Patch = [
      '- id: agent-preset-registry',
      '  config:',
      '    selectedDefault: cabinet-sealed',
      '',
    ].join('\n')
    expect(stripPresetSelection(v2Patch, { presetIds: RETIRED_PRESET_IDS }).action).toBe('none')
    const uninstalled = stripPresetSelection(v2Patch, { presetIds: OWNED_PRESET_IDS })
    expect(uninstalled.action).toBe('removed')
    expect(uninstalled.text).not.toContain('cabinet-sealed')
  })

  it('removes exact pre-0.2.0 legacy marker block and refuses edited marker blocks', () => {
    const exact = '# Written by dsh-smart-assistant bootstrap.mjs\n- id: agent-preset-registry\n  config:\n    default: assistant\n'
    expect(stripLegacyPatchBlock(exact).action).toBe('removed')
    expect(stripLegacyPatchBlock('# Written by dsh-smart-assistant bootstrap.mjs\n- id: edited\n').action).toBe('edited')
  })
})

describe('checks/release pure judges', () => {
  it('flags cabinet runtime data, secrets, private manifests, and booting profile create commands', () => {
    expect(handoffProblems({
      entries: ['cabinet/shared/MEMORY.md', '.env.local'],
      files: [{ path: 'a.txt', text: 'token sk-1234567890abcdef1234' }],
    }).length).toBeGreaterThanOrEqual(3)

    expect(manifestShapeProblems({ private: true }).length).toBeGreaterThan(0)
    expect(manualProfileCreateProblems('dsh --profile assistant --from-default-profile web\n')).toHaveLength(1)
    expect(manualProfileCreateProblems('dsh --profile assistant --from-default-profile web --dump-config\n')).toHaveLength(0)
  })
})

describe('BUG-173 recorded pid parsing', () => {
  it('never turns an empty or malformed pid file into pid 0', () => {
    expect(recordedPid('')).toBeUndefined()
    expect(recordedPid('   \n')).toBeUndefined()
    expect(recordedPid('0')).toBeUndefined()
    expect(recordedPid('-7')).toBeUndefined()
    expect(recordedPid('abc')).toBeUndefined()
    expect(recordedPid('1234')).toBe(1234)
  })
})
