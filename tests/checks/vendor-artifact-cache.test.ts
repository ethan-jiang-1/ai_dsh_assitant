/**
 * The vendored build-artifact cache is a contract about what a restored tree may claim to be.
 *
 * Why this file exists (BUG-619): `tools/dev/prepare.sh` rebuilds every vendored artifact from
 * scratch on each CI run (~4m43s of a ~11min run). The artifacts are a pure function of the pinned
 * `vendor/dsh` tree, so CI caches them under the pin across both `ci.yml` and `e2e.yml`.
 *
 * That optimization is only safe while:
 *  - `setup-node`'s pnpm store cache hashes BOTH `pnpm-lock.yaml` and `vendor/dsh/pnpm-lock.yaml`;
 *  - the artifact cache key names every input that changes the bytes (pin SHA, vendor lockfile,
 *    OS, arch, Node);
 *  - there is no `restore-keys` (a partial hit restores a tree built from another pin);
 *  - `path:` includes `vendor/dsh/vendor/<pkg>/lib` AND `runtime/state/vendor-artifacts.stamp.json`;
 *  - `prepare.sh` still runs after restore, and the unconditional assertion runs before anything
 *    consumes the tree.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { scanVendorArtifacts } from '../../checks/release/vendor-artifacts.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

export interface WorkflowStep {
  readonly name?: string
  readonly uses?: string
  readonly run?: string
  readonly if?: string
  readonly with?: Record<string, unknown>
}

interface WorkflowDoc {
  readonly jobs?: Record<string, { readonly steps?: readonly WorkflowStep[] }>
}

function workflowSteps(file: string): readonly WorkflowStep[] {
  const doc = parseYaml(readFileSync(join(repoRoot, '.github', 'workflows', file), 'utf8')) as WorkflowDoc
  return Object.values(doc.jobs ?? {}).flatMap(job => job.steps ?? [])
}

const REQUIRED_CACHE_PATHS = [
  'vendor/dsh/vendor/*/lib',
  'vendor/dsh/vendor/im/*/lib',
  'vendor/dsh/packages/*/*/lib',
  'vendor/dsh/apps/*/lib',
  'vendor/dsh/apps/web/dist',
  'vendor/dsh/native/system/packages/*/lib',
  'vendor/dsh/native/system/packages/*/bin',
  'runtime/state/vendor-artifacts.stamp.json',
] as const

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .split('*')
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]+')
  return new RegExp(`^${escaped}(?:/|$)`)
}

/**
 * Derived guard for the hand-maintained list above: every build-generated artifact the pinned
 * vendor workspace declares (`lib/` outputs, `prebuild` native binaries, and `web-dist` output)
 * must be covered by a restored cache path. Checked-in exports (`cordis.patch.yml`, `locale/*.json`,
 * `bin.js`) come from git checkout, not the artifact cache.
 */
function cacheCoverageProblems(pathText: string): string[] {
  const patterns = pathText
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(globToRegExp)
  const scan = scanVendorArtifacts(
    join(repoRoot, 'vendor', 'dsh'),
    { platform: 'linux', arch: 'x64', libc: 'glibc' },
    { stage: 'all' },
  )
  const uncovered = new Set<string>()
  for (const artifact of scan.expected) {
    const isBuildArtifact = artifact.path.startsWith('lib/')
      || artifact.kind === 'prebuild'
      || artifact.kind === 'web-dist'
    if (!isBuildArtifact) continue
    const rel = `${artifact.packageDir}/${artifact.path}`
    const full = `vendor/dsh/${rel}`
    if (!patterns.some(pattern => pattern.test(full))) uncovered.add(rel)
  }
  return [...uncovered].sort().map(rel => `cache path does not cover ${rel}`)
}

/** `actions/setup-node` pnpm store cache must track both root and vendored lockfiles. */
export function setupNodeCacheProblems(label: string, steps: readonly WorkflowStep[]): string[] {
  const setup = steps.find(step => step.uses?.startsWith('actions/setup-node') === true)
  if (setup === undefined) return [`${label}: missing actions/setup-node step`]
  const depPath = setup.with?.['cache-dependency-path']
  const text = typeof depPath === 'string' ? depPath : ''
  const problems: string[] = []
  for (const required of ['pnpm-lock.yaml', 'vendor/dsh/pnpm-lock.yaml']) {
    if (!text.includes(required)) {
      problems.push(`${label}: setup-node cache-dependency-path must include ${required}`)
    }
  }
  return problems
}

/** The single `actions/cache` block that restores vendored build artifacts. */
export function vendorCacheProblems(label: string, steps: readonly WorkflowStep[]): string[] {
  const problems: string[] = []
  const caches = steps.filter(step => step.uses?.startsWith('actions/cache') === true)
  const cache = caches[0]
  if (caches.length !== 1 || cache === undefined) {
    return [`${label}: expected exactly one actions/cache block for the vendored build artifacts, found ${caches.length}`]
  }

  const key = cache.with?.key
  if (typeof key !== 'string' || key === '') {
    problems.push(`${label}: the vendored artifact cache declares no key`)
  } else {
    for (const input of ['steps.vendor.outputs.sha', 'vendor/dsh/pnpm-lock.yaml', 'runner.os', 'runner.arch', 'node24']) {
      if (!key.includes(input)) {
        problems.push(
          `${label}: the vendored artifact cache key must include ${input} — `
          + 'a missing input restores a tree built from a different environment',
        )
      }
    }
  }

  if (cache.with?.['restore-keys'] !== undefined) {
    problems.push(`${label}: the vendored artifact cache must not declare restore-keys — a partial hit restores artifacts from another pin`)
  }

  const paths = cache.with?.path
  const pathText = typeof paths === 'string' ? paths : ''
  for (const required of REQUIRED_CACHE_PATHS) {
    if (!pathText.includes(required)) {
      problems.push(`${label}: the vendored artifact cache path must cover ${required}`)
    }
  }
  return problems
}

/** Ordering and conditionality of the environment steps around the consumer floor. */
export function environmentStepProblems(
  label: string,
  steps: readonly WorkflowStep[],
  consumerMarker: string,
): string[] {
  const problems: string[] = []
  const indexOf = (predicate: (step: WorkflowStep) => boolean): number => steps.findIndex(predicate)

  const cacheIndex = indexOf(step => step.uses?.startsWith('actions/cache') === true)
  const prepareIndex = indexOf(step => step.run?.includes('tools/dev/prepare.sh') === true)
  const assertIndex = indexOf(step => step.run?.includes('vendor-artifacts') === true)
  const consumerIndex = indexOf(step => step.run?.includes(consumerMarker) === true)

  if (prepareIndex < 0) problems.push(`${label}: \`tools/dev/prepare.sh\` must still run — cache never replaces idempotent build`)
  if (assertIndex < 0) problems.push(`${label}: the vendored artifact assertion step is missing`)
  if (consumerIndex < 0) problems.push(`${label}: the consumer step (\`${consumerMarker}\`) is missing`)

  if (cacheIndex >= 0 && prepareIndex >= 0 && prepareIndex < cacheIndex) {
    problems.push(`${label}: prepare.sh must run after the cache restore, or every run rebuilds what the cache just restored`)
  }
  if (prepareIndex >= 0 && assertIndex >= 0 && assertIndex < prepareIndex) {
    problems.push(`${label}: the assertion must run after prepare.sh — it judges the tree the floor will consume`)
  }
  if (assertIndex >= 0 && consumerIndex >= 0 && consumerIndex < assertIndex) {
    problems.push(`${label}: the assertion must run before \`${consumerMarker}\` consumes the vendored tree`)
  }

  const assertion = steps[assertIndex]
  if (assertion !== undefined && assertion.if !== undefined) {
    problems.push(`${label}: the vendored artifact assertion must be unconditional — cache hits are exactly when gaps hide`)
  }
  return problems
}

/** Guard CI `NODE_COMPILE_CACHE` redirection: runner temp, before first pnpm call, never persisted. */
export function compileCacheWorkflowProblems(label: string, steps: readonly WorkflowStep[]): string[] {
  const problems: string[] = []
  const expectedLine = 'NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache'
  const redirectIndex = steps.findIndex(step => (
    typeof step.run === 'string'
    && step.run.includes(expectedLine)
    && step.run.includes('$GITHUB_ENV')
  ))
  if (redirectIndex < 0) {
    problems.push(`${label}: must redirect NODE_COMPILE_CACHE to \${{ runner.temp }}/node-compile-cache via $GITHUB_ENV`)
  } else {
    const checkoutIndex = steps.findIndex(step => step.uses?.startsWith('actions/checkout') === true)
    const pnpmSetupIndex = steps.findIndex(step => step.uses?.startsWith('pnpm/action-setup') === true)
    const nodeSetupIndex = steps.findIndex(step => step.uses?.startsWith('actions/setup-node') === true)
    if (checkoutIndex >= 0 && redirectIndex < checkoutIndex) {
      problems.push(`${label}: NODE_COMPILE_CACHE redirect must run after actions/checkout`)
    }
    if (pnpmSetupIndex >= 0 && redirectIndex >= pnpmSetupIndex) {
      problems.push(`${label}: NODE_COMPILE_CACHE redirect must run before pnpm/action-setup invokes pnpm`)
    }
    if (nodeSetupIndex >= 0 && redirectIndex >= nodeSetupIndex) {
      problems.push(`${label}: NODE_COMPILE_CACHE redirect must run before actions/setup-node`)
    }
  }

  for (const step of steps) {
    if (typeof step.run === 'string') {
      for (const match of step.run.matchAll(/NODE_COMPILE_CACHE=([^\s"'`;|&>]+)/gu)) {
        const target = match[1] ?? ''
        if (target.includes('/tmp')) {
          problems.push(`${label}: NODE_COMPILE_CACHE must not point at /tmp (found ${target})`)
        } else if (!target.startsWith('${{') && !target.startsWith('$') && !target.startsWith('/') && !target.startsWith('~')) {
          problems.push(`${label}: NODE_COMPILE_CACHE must not point at a workspace-relative path (found ${target})`)
        }
      }
    }
    if (step.uses?.startsWith('actions/cache') === true) {
      const cachePath = typeof step.with?.path === 'string' ? step.with.path : ''
      if (cachePath.includes('node-compile-cache')) {
        problems.push(`${label}: must not persist node-compile-cache via actions/cache`)
      }
    }
  }
  return problems
}

describe('CI vendored build-artifact cache', () => {
  it('keys the artifact cache and pnpm store cache on every input across both ci.yml and e2e.yml', () => {
    for (const file of ['ci.yml', 'e2e.yml'] as const) {
      const steps = workflowSteps(file)
      expect(setupNodeCacheProblems(file, steps)).toEqual([])
      expect(vendorCacheProblems(file, steps)).toEqual([])
    }
  })

  it('redirects NODE_COMPILE_CACHE to runner.temp before pnpm setup without actions/cache persistence', () => {
    for (const file of ['ci.yml', 'e2e.yml'] as const) {
      expect(compileCacheWorkflowProblems(file, workflowSteps(file))).toEqual([])
    }
  })

  it('keeps prepare + the unconditional assertion between the restore and the consumer in both workflows', () => {
    expect(environmentStepProblems('ci.yml', workflowSteps('ci.yml'), 'pnpm check:ci')).toEqual([])
    expect(environmentStepProblems('e2e.yml', workflowSteps('e2e.yml'), 'pnpm build')).toEqual([])
  })

  it('derives lib coverage from the pinned vendor workspace, not only from the hand list', () => {
    for (const file of ['ci.yml', 'e2e.yml'] as const) {
      const cache = workflowSteps(file).find(step => step.uses?.startsWith('actions/cache') === true)
      expect(cacheCoverageProblems(typeof cache?.with?.path === 'string' ? cache.with.path : '')).toEqual([])
    }
    const withoutNestedVendorIm = [
      'vendor/dsh/vendor/*/lib',
      'vendor/dsh/packages/*/*/lib',
      'vendor/dsh/apps/*/lib',
      'vendor/dsh/apps/web/dist',
      'vendor/dsh/native/system/packages/*/lib',
      'vendor/dsh/native/system/packages/*/bin',
    ].join('\n')
    expect(cacheCoverageProblems(withoutNestedVendorIm).join('\n')).toContain('vendor/im/core/lib')

    const withoutWebDist = [
      'vendor/dsh/vendor/*/lib',
      'vendor/dsh/vendor/im/*/lib',
      'vendor/dsh/packages/*/*/lib',
      'vendor/dsh/apps/*/lib',
      'vendor/dsh/native/system/packages/*/lib',
      'vendor/dsh/native/system/packages/*/bin',
    ].join('\n')
    expect(cacheCoverageProblems(withoutWebDist).join('\n')).toContain('apps/web/dist/index.html')

    const withoutNativeBin = [
      'vendor/dsh/vendor/*/lib',
      'vendor/dsh/vendor/im/*/lib',
      'vendor/dsh/packages/*/*/lib',
      'vendor/dsh/apps/*/lib',
      'vendor/dsh/apps/web/dist',
      'vendor/dsh/native/system/packages/*/lib',
    ].join('\n')
    expect(cacheCoverageProblems(withoutNativeBin).join('\n')).toContain('native/system/packages/')
  })

  it('negative control: missing pin, restore-keys, missing vendor/*/lib, missing stamp, or missing lockfile in setup-node are reported', () => {
    const badSetup: WorkflowStep[] = [{
      uses: 'actions/setup-node@v4',
      with: { 'node-version': '24', cache: 'pnpm', 'cache-dependency-path': 'pnpm-lock.yaml' },
    }]
    expect(setupNodeCacheProblems('ci.yml', badSetup).join('\n')).toContain('vendor/dsh/pnpm-lock.yaml')

    const steps: WorkflowStep[] = [{
      name: 'Restore the vendored build artifacts',
      uses: 'actions/cache@v4',
      with: {
        path: 'vendor/dsh/packages/*/*/lib\nvendor/dsh/apps/*/lib\nvendor/dsh/apps/web/dist\nvendor/dsh/native/system/packages/*/lib\nvendor/dsh/native/system/packages/*/bin',
        key: 'vendor-build-v1-${{ runner.os }}-${{ runner.arch }}-node24',
        'restore-keys': 'vendor-build-v1-',
      },
    }]

    const problems = vendorCacheProblems('ci.yml', steps).join('\n')
    expect(problems).toContain('must include steps.vendor.outputs.sha')
    expect(problems).toContain('must include vendor/dsh/pnpm-lock.yaml')
    expect(problems).toContain('must not declare restore-keys')
    expect(problems).toContain('vendor/dsh/vendor/*/lib')
    expect(problems).toContain('runtime/state/vendor-artifacts.stamp.json')
  })

  it('negative control: dropping a cached path or adding a second cache block is reported', () => {
    const missingPath: WorkflowStep[] = [{
      uses: 'actions/cache@v4',
      with: {
        path: 'vendor/dsh/packages/*/*/lib',
        key: "vendor-build-v1-${{ steps.vendor.outputs.sha }}-${{ hashFiles('vendor/dsh/pnpm-lock.yaml') }}-${{ runner.os }}-${{ runner.arch }}-node24",
      },
    }]
    expect(vendorCacheProblems('ci.yml', missingPath).join('\n')).toContain('must cover vendor/dsh/apps/web/dist')
    expect(vendorCacheProblems('ci.yml', []).join('\n')).toContain('expected exactly one actions/cache block')
  })

  it('negative control: a conditional assertion, or prepare before the restore, is reported', () => {
    const base = (overrides: Partial<WorkflowStep>[]): WorkflowStep[] => [
      { uses: 'actions/cache@v4' },
      { run: 'bash tools/dev/prepare.sh' },
      { run: 'node checks/release/vendor-artifacts.ts', ...overrides[0] },
      { run: 'pnpm check:ci' },
    ]

    expect(environmentStepProblems('ci.yml', base([{ if: "steps.cache.outputs.cache-hit != 'true'" }]), 'pnpm check:ci').join('\n'))
      .toContain('must be unconditional')
    expect(environmentStepProblems('ci.yml', base([{}]), 'pnpm check:ci').filter(problem => problem.includes('must run before')))
      .toEqual([])

    const reordered: WorkflowStep[] = [
      { run: 'bash tools/dev/prepare.sh' },
      { uses: 'actions/cache@v4' },
      { run: 'node checks/release/vendor-artifacts.ts' },
      { run: 'pnpm check:ci' },
    ]
    expect(environmentStepProblems('ci.yml', reordered, 'pnpm check:ci').join('\n')).toContain('must run after the cache restore')
  })

  it('negative control: missing, late, /tmp, relative, or cached NODE_COMPILE_CACHE is reported', () => {
    expect(compileCacheWorkflowProblems('ci.yml', [
      { uses: 'actions/checkout@v4' },
      { uses: 'pnpm/action-setup@v4' },
    ]).join('\n')).toContain('must redirect NODE_COMPILE_CACHE')

    expect(compileCacheWorkflowProblems('ci.yml', [
      { uses: 'actions/checkout@v4' },
      { uses: 'pnpm/action-setup@v4' },
      { run: 'echo "NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache" >> "$GITHUB_ENV"' },
    ]).join('\n')).toContain('must run before pnpm/action-setup')

    expect(compileCacheWorkflowProblems('ci.yml', [
      { uses: 'actions/checkout@v4' },
      { run: 'echo "NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache" >> "$GITHUB_ENV"' },
      { uses: 'pnpm/action-setup@v4' },
      { run: 'NODE_COMPILE_CACHE=/tmp/cache node -v' },
      { run: 'NODE_COMPILE_CACHE=runtime/cache node -v' },
      { uses: 'actions/cache@v4', with: { path: '${{ runner.temp }}/node-compile-cache' } },
    ]).join('\n')).toMatch(/must not point at \/tmp[\s\S]*workspace-relative path[\s\S]*must not persist node-compile-cache/)
  })
})
