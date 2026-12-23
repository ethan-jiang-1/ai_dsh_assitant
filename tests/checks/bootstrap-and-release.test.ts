/**
 * Pure unit tests for V2 `bootstrap.mjs` legacy/V2 preset cleanup and `checks/release/*` judges.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  OWNED_PRESET_IDS,
  RETIRED_PRESET_IDS,
  buildWindowsSpawnSpec,
  checkNodeFloor,
  hasWorkspaceProtocol,
  inspectProfileManifest,
  recordedPid,
  satisfiesNodeRange,
  stripLegacyPatchBlock,
  stripPresetSelection,
} from '../../packages/dsh-smart-assistant/bootstrap.mjs'
import { mkTmpDir, repoRoot } from '../../tools/dev/tmp.ts'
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
    expect(checkNodeFloor('24.22.2').ok).toBe(false)
    expect(checkNodeFloor('24.22.3').ok).toBe(true)
    expect(checkNodeFloor('24.23.0').ok).toBe(true)
    expect(checkNodeFloor('25.0.0').ok).toBe(false)
    expect(checkNodeFloor('26.13.0').ok).toBe(false)
    expect(checkNodeFloor('26.13.1').ok).toBe(true)
    expect(satisfiesNodeRange('24.22.2', '^24.22.3 || >=26.13.1')).toBe(false)
    expect(satisfiesNodeRange('24.22.3-rc.1', '^24.22.3 || >=26.13.1')).toBe(false)
    expect(satisfiesNodeRange('1.0.0', '>=24.22.3 || ')).toBe(false)
    expect(satisfiesNodeRange('24.22.3foo', '^24.22.3')).toBe(false)
    expect(satisfiesNodeRange('25.4.0', '^24.22.3 || >=26.13.1')).toBe(false)
    expect(satisfiesNodeRange('26.13.1', '^24.22.3 || >=26.13.1')).toBe(true)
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

describe('S8 toolchain/installer hardening (BUG-947/950/951)', () => {
  it('BUG-947: handoff-scan inspects JS bundles >512 KB and NUL-padded text files, catching embedded secrets', () => {
    const dir = mkTmpDir('vitest/handoff-scan', 'big-')
    try {
      const payload = `${'x'.repeat(650 * 1024)}\n\0\nconst k = "sk-1234567890abcdef1234"\n`
      writeFileSync(join(dir, 'large-bundle.js'), payload, 'utf8')
      const res = spawnSync(process.execPath, [join(repoRoot, 'checks/release/handoff-scan.ts'), dir], { encoding: 'utf8' })
      expect(res.status).toBe(1)
      expect(`${res.stdout}\n${res.stderr}`).toContain('live secret')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('BUG-950: bootstrap --cleanup-legacy rejects path traversal, reserved profiles, and symlinked patches', () => {
    const root = mkTmpDir('vitest/bootstrap-legacy', 'trav-')
    try {
      const victimDir = join(root, 'victim')
      const homeDir = join(root, 'bhome')
      mkdirSync(victimDir, { recursive: true })
      mkdirSync(join(homeDir, 'profiles', 'assistant'), { recursive: true })
      writeFileSync(join(victimDir, 'cordis.patch.yml'), '# victim\n[]\n', 'utf8')
      const bootstrapPath = join(repoRoot, 'packages/dsh-smart-assistant/bootstrap.mjs')

      const trav = spawnSync(process.execPath, [bootstrapPath, '--cleanup-legacy', '--home', homeDir, '--profile', '../../victim'], { encoding: 'utf8' })
      expect(trav.status).toBe(2)
      expect(trav.stderr).toContain('invalid profile name')

      const reserved = spawnSync(process.execPath, [bootstrapPath, '--cleanup-legacy', '--home', homeDir, '--profile', 'web'], { encoding: 'utf8' })
      expect(reserved.status).toBe(2)
      expect(reserved.stderr).toContain('refusing shipped profile')

      const linkPath = join(homeDir, 'profiles', 'assistant', 'cordis.patch.yml')
      symlinkSync(join(victimDir, 'cordis.patch.yml'), linkPath)
      const symRes = spawnSync(process.execPath, [bootstrapPath, '--cleanup-legacy', '--home', homeDir, '--profile', 'assistant'], { encoding: 'utf8' })
      expect(symRes.status).toBe(2)
      expect(symRes.stderr).toContain('symlinked profile patch')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('BUG-951: buildWindowsSpawnSpec bypasses shell for JS entries and rejects cmd.exe metacharacters on shims', () => {
    const jsSpec = buildWindowsSpawnSpec('C:\\tools\\dsh\\cli.js', ['--home', 'C:\\dir & %TEMP%'], 'C:\\node.exe')
    expect(jsSpec.shell).toBe(false)
    expect(jsSpec.command).toBe('C:\\node.exe')
    expect(jsSpec.args[0]).toBe('C:\\tools\\dsh\\cli.js')

    expect(() => buildWindowsSpawnSpec('dsh.cmd', ['--home', 'C:\\x & calc.exe'])).toThrow(/metacharacters/u)
    expect(() => buildWindowsSpawnSpec('dsh.cmd', ['--home', '%COMSPEC%'])).toThrow(/metacharacters/u)
    expect(() => buildWindowsSpawnSpec('dsh.cmd', ['--home', 'C:\\x"y'])).toThrow(/metacharacters/u)
    expect(() => buildWindowsSpawnSpec('dsh&evil.cmd', ['--version'])).toThrow(/unsafe Windows command/u)

    const safeCmd = buildWindowsSpawnSpec('dsh.cmd', ['--profile', 'assistant'])
    expect(safeCmd.shell).toBe(true)
    expect(safeCmd.args).toEqual(['"--profile"', '"assistant"'])

    const trailingSlash = buildWindowsSpawnSpec('dsh.cmd', ['--home', 'C:\\dir\\'])
    expect(trailingSlash.args).toEqual(['"--home"', '"C:\\dir\\\\"'])
  })

  it('BUG-1006: handoff-scan inspects entries outside tarball package/ root and fails on sidecar secrets', () => {
    const root = mkTmpDir('vitest/handoff-scan', 'sidecar-')
    try {
      mkdirSync(join(root, 'package'), { recursive: true })
      mkdirSync(join(root, 'evil-sidecar'), { recursive: true })
      writeFileSync(join(root, 'package', 'index.js'), 'export const ok = true\n', 'utf8')
      writeFileSync(join(root, 'evil-sidecar', '.env'), 'OPENAI_API_KEY=sk-1234567890abcdef1234\n', 'utf8')
      const tgz = join(root, 'test.tgz')
      const packed = spawnSync('tar', ['-czf', tgz, '-C', root, 'package', 'evil-sidecar'], { encoding: 'utf8' })
      expect(packed.status).toBe(0)

      const res = spawnSync(process.execPath, [join(repoRoot, 'checks/release/handoff-scan.ts'), tgz], { encoding: 'utf8' })
      expect(res.status).toBe(1)
      const output = `${res.stdout}\n${res.stderr}`
      expect(output).toContain('evil-sidecar')
      expect(output).toContain('outside tarball package/ root')
      expect(output).toContain('aborted before extraction')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('BUG-1006: handoff-scan aborts before extraction and handoff-core rejects traversal/leading /', () => {
    const root = mkTmpDir('vitest/handoff-scan', 'trav-')
    try {
      mkdirSync(join(root, 'package'), { recursive: true })
      writeFileSync(join(root, 'package', 'index.js'), 'export const ok = true\n', 'utf8')
      writeFileSync(join(root, 'evil.txt'), 'secret payload\n', 'utf8')
      const tgz = join(root, 'evil.tgz')
      const packed = spawnSync('tar', ['-czf', tgz, '-C', root, 'package', 'evil.txt'], { encoding: 'utf8' })
      expect(packed.status).toBe(0)

      const res = spawnSync(process.execPath, [join(repoRoot, 'checks/release/handoff-scan.ts'), tgz], { encoding: 'utf8' })
      expect(res.status).toBe(1)
      const output = `${res.stdout}\n${res.stderr}`
      expect(output).toContain('evil.txt')
      expect(output).toContain('aborted before extraction')
      expect(output).toContain('0 entries, 0 text file(s) inspected')

      const pathErrs = handoffProblems({
        entries: ['/etc/passwd', 'a/../b.txt'],
        files: [],
      })
      expect(pathErrs.some(p => p.includes('/etc/passwd') && p.includes('escapes'))).toBe(true)
      expect(pathErrs.some(p => p.includes('a/../b.txt') && p.includes('escapes'))).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('BUG-1007: handoffProblems catches uppercase/mixed-case credential, env, and key filenames', () => {
    const problems = handoffProblems({
      entries: ['.ENV', 'server.PEM', 'tls.KEY', '.CREDENTIALS.YAML', 'Cabinet/shared/MEMORY.md'],
      files: [],
    })
    expect(problems.some(p => p.includes('.ENV') && p.includes('credentials/env file'))).toBe(true)
    expect(problems.some(p => p.includes('server.PEM') && p.includes('key/certificate file'))).toBe(true)
    expect(problems.some(p => p.includes('tls.KEY') && p.includes('key/certificate file'))).toBe(true)
    expect(problems.some(p => p.includes('.CREDENTIALS.YAML') && p.includes('credentials/env file'))).toBe(true)
    expect(problems.some(p => p.includes('Cabinet/shared/MEMORY.md') && p.includes('runtime/user data'))).toBe(true)
  })
})
