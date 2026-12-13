/**
 * Negative-control tests for `checks/release/vendor-artifacts.ts` (an environment precondition, not a
 * V2 gate): a vendored tree is only usable when every entry its manifests declare actually landed.
 *
 * Fixture shapes mirror real accidents:
 *  - a subpath export (`./flock`) whose `lib/` never got built;
 *  - a platform `node-api` binary (`flock`) missing while sibling `static-musl` (`landlock-run`)
 *    is ignored to match `--host-addon-only`;
 *  - missing `.d.ts` (`types`), multi-condition exports (`schemastery`), `apps/web` `dist/`,
 *    and missing `node_modules/.modules.yaml`.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'

import {
  ENVIRONMENT_GAP_NOTICE,
  expandWorkspacePattern,
  expectedArtifacts,
  hostLibc,
  matchesHost,
  scanVendorArtifacts,
  workspacePatterns,
  type ManifestShape,
  type PrebuildSpec,
} from '../../checks/release/vendor-artifacts.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const realVendorRoot = join(repoRoot, 'vendor', 'dsh')

const HOST = { platform: 'linux', arch: 'x64', libc: 'glibc' } as const

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Build a throwaway vendored root with `.modules.yaml` present unless omitted; returns its path. */
function fixtureRoot(workspace: readonly string[], options: { readonly withDeps?: boolean } = {}): string {
  const root = mkTmpDir('scratch/vendor-artifacts-fixture', 'tree-')
  roots.push(root)
  writeFileSync(join(root, 'pnpm-workspace.yaml'), `packages:\n${workspace.map(p => `  - ${p}\n`).join('')}`)
  if (options.withDeps !== false) {
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, 'node_modules', '.modules.yaml'), 'hoistedDependencies: {}\n')
  }
  return root
}

function writePackage(root: string, dir: string, manifest: unknown, files: readonly string[] = []): void {
  mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, dir, 'package.json'), JSON.stringify(manifest, null, 2))
  for (const file of files) {
    mkdirSync(join(root, dir, file, '..'), { recursive: true })
    writeFileSync(join(root, dir, file), '// fixture\n')
  }
}

describe('vendor-artifacts: workspace reading', () => {
  it('reads the packages list and expands wildcards into package dirs', () => {
    expect(workspacePatterns('packages:\n  - vendor/*\n  - packages/*/*\n  - native/system\n')).toEqual([
      'vendor/*', 'packages/*/*', 'native/system',
    ])
    expect(workspacePatterns('not: a workspace\n')).toEqual([])

    const root = fixtureRoot(['packages/*/*'])
    writePackage(root, 'packages/core/tools', { name: '@x/tools', main: 'lib/index.js' })
    writePackage(root, 'packages/core/other', { name: '@x/other' })
    mkdirSync(join(root, 'packages', 'core', 'not-a-package'), { recursive: true })

    expect(expandWorkspacePattern(root, 'packages/*/*')).toEqual(['packages/core/other', 'packages/core/tools'])
  })
})

describe('vendor-artifacts: declared entries', () => {
  it('collects main, types, bin, multi-condition exports, web dist and host node-api prebuilds with deduplication', () => {
    const manifest: ManifestShape = {
      name: '@x/entry',
      main: './lib/index.js',
      types: './lib/types/index.d.ts',
      bin: { dsh: './lib/bin.js' },
      exports: {
        '.': { types: './lib/types/index.d.ts', default: './lib/index.js' },
        './flock': { types: './lib/flock.d.ts', import: './lib/flock.mjs', require: './lib/flock.cjs' },
        './lib/*': './lib/*',
        './src/*': './src/*',
        './package.json': './package.json',
      },
    }
    const prebuild: PrebuildSpec = {
      platform: 'linux-x64',
      binaries: [
        { tool: 'landlock-run', kind: 'static-musl', path: 'bin/landlock-run' },
        { tool: 'flock', kind: 'node-api', libc: 'glibc', path: 'bin/glibc/system.node' },
        { tool: 'flock', kind: 'node-api', libc: 'musl', path: 'bin/musl/system.node' },
      ],
    }

    const expected = expectedArtifacts('packages/entry', manifest, prebuild, HOST)
    const labels = expected.map(entry => `${entry.kind}:${entry.specifier}->${entry.path}`)

    expect(labels).toEqual([
      'main:main->lib/index.js',
      'types:types->lib/types/index.d.ts',
      'bin:dsh->lib/bin.js',
      'exports:./flock#types->lib/flock.d.ts',
      'exports:./flock#import->lib/flock.mjs',
      'exports:./flock#require->lib/flock.cjs',
      'prebuild:flock@glibc->bin/glibc/system.node',
    ])
    // Wildcard exports, `./package.json`, `./src…`, static-musl binaries, and the sibling libc are out of scope.
    expect(labels.some(label => label.includes('*'))).toBe(false)
    expect(labels.some(label => label.includes('package.json'))).toBe(false)
    expect(labels.some(label => label.includes('landlock-run'))).toBe(false)
    expect(labels.some(label => label.includes('musl'))).toBe(false)
  })

  it('requires nothing from a package built for another host and adds dist/index.html for apps/web', () => {
    expect(matchesHost({ os: ['darwin'], cpu: ['arm64'] }, 'linux', 'x64')).toBe(false)
    expect(matchesHost({ os: ['linux'], cpu: ['x64'] }, 'linux', 'x64')).toBe(true)
    expect(matchesHost({}, 'linux', 'x64')).toBe(true)

    const darwin: ManifestShape = { name: '@x/darwin', os: ['darwin'], cpu: ['arm64'], main: 'bin/system.node' }
    expect(expectedArtifacts('packages/darwin-arm64', darwin, undefined, HOST)).toEqual([])

    const web = expectedArtifacts('apps/web', { name: '@deepseek-ai/dsh-web-frontend' }, undefined, HOST)
    expect(web.map(entry => `${entry.kind}:${entry.path}`)).toEqual(['web-dist:dist/index.html'])
  })
})

describe('vendor-artifacts: scanning a tree', () => {
  it('passes on the real vendored tree using host libc narrowing and asserts a non-empty corpus', () => {
    const result = scanVendorArtifacts(realVendorRoot, {
      platform: process.platform,
      arch: process.arch,
      libc: hostLibc(process.platform),
    })
    expect(result.problems).toEqual([])
    expect(result.expected.length).toBeGreaterThan(1000)
  })

  it('names missing subpath exports, .d.ts types, web dist, and workspace deps', () => {
    const root = fixtureRoot(['packages/*', 'apps/*'], { withDeps: false })
    writePackage(root, 'packages/entry', {
      name: '@deepseek-ai/node-addon-system',
      types: './lib/index.d.ts',
      exports: {
        './landlock-run': { types: './lib/index.d.ts', default: './lib/index.js' },
        './flock': { types: './lib/flock.d.ts', default: './lib/flock.js' },
      },
    }, ['lib/index.js', 'lib/index.d.ts', 'lib/flock.d.ts'])
    writePackage(root, 'packages/schemastery', {
      name: '@deepseek-ai/schemastery',
      exports: { '.': { types: './lib/types/index.d.ts', import: './lib/index.mjs', require: './lib/index.cjs' } },
    }, ['lib/types/index.d.ts', 'lib/index.mjs'])
    writePackage(root, 'apps/web', { name: '@deepseek-ai/dsh-web-frontend' })

    const result = scanVendorArtifacts(root, HOST)
    const joined = result.problems.join('\n')
    expect(result.problems).toHaveLength(4)
    expect(joined).toContain('[deps] vendor/dsh')
    expect(joined).toContain('[exports] @deepseek-ai/node-addon-system')
    expect(joined).toContain('lib/flock.js')
    expect(joined).toContain('[exports] @deepseek-ai/schemastery')
    expect(joined).toContain('lib/index.cjs')
    expect(joined).toContain('[web-dist] @deepseek-ai/dsh-web-frontend')
    expect(ENVIRONMENT_GAP_NOTICE).toContain('ENVIRONMENT gap, not a code regression')
  })

  it('requires host node-api binary on Linux while ignoring static-musl and sibling libc binaries', () => {
    const root = fixtureRoot(['native/system/packages/*'])
    writePackage(root, 'native/system/packages/linux-x64', { name: '@x/linux-x64', os: ['linux'], cpu: ['x64'] })
    writeFileSync(
      join(root, 'native', 'system', 'packages', 'linux-x64', 'prebuilds.json'),
      JSON.stringify({
        platform: 'linux-x64',
        binaries: [
          { tool: 'landlock-run', kind: 'static-musl', path: 'bin/landlock-run' },
          { tool: 'flock', kind: 'node-api', libc: 'glibc', path: 'bin/glibc/system.node' },
          { tool: 'flock', kind: 'node-api', libc: 'musl', path: 'bin/musl/system.node' },
        ],
      }),
    )

    const missing = scanVendorArtifacts(root, HOST)
    expect(missing.problems).toHaveLength(1)
    expect(missing.problems[0]).toContain('[prebuild] @x/linux-x64')
    expect(missing.problems[0]).toContain('bin/glibc/system.node')

    // Supplying ONLY the host glibc node-api binary passes even without static-musl or musl.
    mkdirSync(join(root, 'native', 'system', 'packages', 'linux-x64', 'bin', 'glibc'), { recursive: true })
    writeFileSync(join(root, 'native', 'system', 'packages', 'linux-x64', 'bin', 'glibc', 'system.node'), 'elf\n')
    expect(scanVendorArtifacts(root, HOST).problems).toEqual([])
  })

  it('scopes checks cleanly by stage (deps / native / lib / web) and fails closed on empty/absent trees', () => {
    const root = fixtureRoot(['packages/*', 'apps/*'])
    writePackage(root, 'packages/ok', { name: '@x/ok', main: 'lib/index.js', types: 'lib/index.d.ts' }, ['lib/index.js', 'lib/index.d.ts'])
    writePackage(root, 'apps/web', { name: '@deepseek-ai/dsh-web-frontend' })

    expect(scanVendorArtifacts(root, HOST, { stage: 'deps' }).problems).toEqual([])
    expect(scanVendorArtifacts(root, HOST, { stage: 'lib' }).problems).toEqual([])
    expect(scanVendorArtifacts(root, HOST, { stage: 'web' }).problems).toHaveLength(1)

    const empty = fixtureRoot(['packages/*'])
    expect(scanVendorArtifacts(empty, HOST, { stage: 'lib' }).problems[0]).toContain('scanned 0 declared vendored entries')

    const absent = scanVendorArtifacts(join(empty, 'nope'), HOST)
    expect(absent.problems[0]).toContain('is not checked out')
  })
})

describe('vendor-artifacts: CI wiring', () => {
  interface WorkflowStep {
    readonly name?: string
    readonly run?: string
    readonly if?: string
  }

  interface WorkflowDoc {
    readonly jobs?: Record<string, { readonly steps?: readonly WorkflowStep[] }>
  }

  it('asserts the artifacts unconditionally before the consumer runs in both ci.yml and e2e.yml', () => {
    for (const [file, consumerMarker] of [
      ['ci.yml', 'pnpm check:ci'],
      ['e2e.yml', 'pnpm build'],
    ] as const) {
      const doc = parseYaml(readFileSync(join(repoRoot, '.github', 'workflows', file), 'utf8')) as WorkflowDoc
      const steps = Object.values(doc.jobs ?? {}).flatMap(job => job.steps ?? [])
      const assertIndex = steps.findIndex(step => step.run?.includes('vendor-artifacts') === true)
      const consumerIndex = steps.findIndex(step => step.run?.includes(consumerMarker) === true)

      expect(assertIndex, `${file} must assert vendor-artifacts`).toBeGreaterThanOrEqual(0)
      expect(consumerIndex, `${file} must run consumer ${consumerMarker}`).toBeGreaterThan(assertIndex)
      expect(steps[assertIndex]?.if).toBeUndefined()
    }
  })
})
