/**
 * Pure unit tests for V2 `bootstrap.mjs` legacy/V2 preset cleanup and `checks/release/*` judges.
 */
import { describe, expect, it } from 'vitest'
import {
  OWNED_PRESET_IDS,
  RETIRED_PRESET_IDS,
  checkNodeFloor,
  hasWorkspaceProtocol,
  inspectProfileManifest,
  recordedPid,
  stripLegacyPatchBlock,
  stripPresetSelection,
} from '../../packages/dsh-smart-assistant/bootstrap.mjs'
import { isPluginSubcommand, resolveSessionCwd } from '../../tools/dev/launch-mode.ts'
import { handoffProblems } from '../../checks/release/handoff-core.ts'
import { manualBootstrapUnpackProblems, manualProfileCreateProblems, manifestShapeProblems } from '../../checks/release/publish-shape.ts'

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

  it('detects workspace: protocol ranges before packing a directory with npm vs pnpm', () => {
    expect(hasWorkspaceProtocol({ peerDependencies: { '@deepseek-ai/cordis': 'workspace:^' } })).toBe(true)
    expect(hasWorkspaceProtocol({ dependencies: { yaml: '^2.8.1', 'cabinet-core': 'workspace:*' } })).toBe(true)
    expect(hasWorkspaceProtocol({ peerDependencies: { '@deepseek-ai/cordis': '^0.2.1-rc.5' }, dependencies: { yaml: '^2.8.1' } })).toBe(false)
    expect(hasWorkspaceProtocol(null)).toBe(false)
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
    expect(manifestShapeProblems({
      dsh: { bundle: { patch: './cordis.patch.yml' } },
      engines: { dsh: 'workspace:^', node: '>=24.9.0' },
      icon: './icon.svg',
      description: 'desc',
    }).some(p => p.includes('workspace:'))).toBe(true)
    expect(manifestShapeProblems({
      dsh: { bundle: { patch: ['./patches/cabinet-core.patch.yml', './patches/executive-shell.patch.yml'] } },
      engines: { dsh: '>=0.2.2-rc.5 <0.3.0-0', node: '>=24.9.0' },
      icon: './icon.svg',
      description: 'desc',
    })).toEqual([])
    expect(manifestShapeProblems({
      dsh: { bundle: { patch: [] } },
      engines: { dsh: '>=0.2.2-rc.5 <0.3.0-0', node: '>=24.9.0' },
      icon: './icon.svg',
      description: 'desc',
    }).some(p => p.includes('non-empty'))).toBe(true)
    expect(manifestShapeProblems({
      dsh: { bundle: { patch: ['  '] } },
      engines: { dsh: '>=0.2.2-rc.5 <0.3.0-0', node: '>=24.9.0' },
      icon: './icon.svg',
      description: 'desc',
    }).some(p => p.includes('non-empty'))).toBe(true)
    expect(manifestShapeProblems({
      dsh: { bundle: { patch: './cordis.patch.yml' } },
      engines: { dsh: '>=0.2.2-rc.5 <0.3.0-0' },
      icon: './icon.svg',
      description: 'desc',
    }).some(p => p.includes('engines.node'))).toBe(true)
    expect(manualProfileCreateProblems('dsh --profile assistant --from-default-profile web\n')).toHaveLength(1)
    expect(manualProfileCreateProblems('dsh --profile assistant --from-default-profile web --dump-config\n')).toHaveLength(0)
    expect(manualBootstrapUnpackProblems('node bootstrap.mjs --package ./package --product\n')).toHaveLength(1)
    expect(manualBootstrapUnpackProblems('node bootstrap.mjs --package ./package --product\ntar -xzf pkg-0.3.0.tgz\n')).toHaveLength(1)
    expect(manualBootstrapUnpackProblems('tar -xzf pkg-0.3.0.tgz\nnode bootstrap.mjs --package ./package --product\n')).toHaveLength(0)

    expect(checkNodeFloor('22.19.0').ok).toBe(false)
    expect(checkNodeFloor('24.8.9').ok).toBe(false)
    expect(checkNodeFloor('24.9.0').ok).toBe(true)
    expect(checkNodeFloor('24.23.0').ok).toBe(true)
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

describe('BUG-205 & BUG-207 launcher guards', () => {
  it('BUG-207: treats JSON primitives like null or [] as corrupt profile manifests instead of throwing TypeError', () => {
    expect(inspectProfileManifest('null').status).toBe('corrupt')
    expect(inspectProfileManifest('[]').status).toBe('corrupt')
    expect(inspectProfileManifest('123').status).toBe('corrupt')
    expect(inspectProfileManifest('{bad json').status).toBe('corrupt')
    expect(inspectProfileManifest(JSON.stringify({ dependencies: { 'dsh-smart-assistant': 'file:/missing.tgz' } }), () => false).status).toBe('missing-tarball')
    expect(inspectProfileManifest(JSON.stringify({ dependencies: { other: '1.0.0' } })).status).toBe('foreign')
    expect(inspectProfileManifest(JSON.stringify({ dsh: { profile: { bundles: ['dsh-smart-assistant'] } } })).status).toBe('owned')
  })

  it('BUG-205: skips dev overlay --patch injection for `dsh plugin ...` subcommands', () => {
    expect(isPluginSubcommand(['plugin', 'list'])).toBe(true)
    expect(isPluginSubcommand(['--profile', 'dev-task', 'plugin', 'status'])).toBe(true)
    expect(isPluginSubcommand(['--profile', 'plugin', '--port', '0'])).toBe(false)
    expect(isPluginSubcommand(['--profile', 'dev-task', '--dump-config'])).toBe(false)
    expect(isPluginSubcommand(['--profile', 'dev-task', 'chat', 'plugin'])).toBe(false)
  })

  it('isolates default sessionCwd to <DSH_HOME>/cabinet/desk for non-plugin runs while preserving repoRoot for plugin subcommands', () => {
    const base = { dshHome: '/tmp/harness-home', repoRoot: '/tmp/repo' }
    expect(resolveSessionCwd({ ...base, forwardedArgs: ['--profile', 'dev-task', 'ping'] })).toBe('/tmp/harness-home/cabinet/desk')
    expect(resolveSessionCwd({ ...base, forwardedArgs: ['--profile', 'dev', '--port', '0'] })).toBe('/tmp/harness-home/cabinet/desk')
    expect(resolveSessionCwd({ ...base, forwardedArgs: ['plugin', '--profile', 'dev', 'add', 'packages/dsh-smart-assistant'] })).toBe('/tmp/repo')
    expect(resolveSessionCwd({ ...base, explicitCwd: '/tmp/custom-desk', forwardedArgs: ['--profile', 'dev-task', 'ping'] })).toBe('/tmp/custom-desk')
  })
})
