/**
 * Gate 5 & Gate 6 (dependency/tag halves): pinned `vendor/dsh` submodule, semver-only tag check
 * (exempting `archive/*`), and `@deepseek-ai/*` peer + `--noEmit` typecheck pose.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pinnedTagFrom } from '../../tools/maintenance/sync-bookkeeping.ts'
import { guardDirectExecution, read } from './shared.ts'

const pkgRequire = createRequire(new URL('../../packages/dsh-smart-assistant/package.json', import.meta.url))

interface SemverApi {
  valid(v: string): string | null
  validRange(range: string): string | null
  satisfies(version: string, range: string, opts?: { includePrerelease?: boolean }): boolean
  minVersion(range: string): { version: string } | null
  lt(a: { version: string } | string, b: { version: string } | string): boolean
}

const semver = pkgRequire('semver') as SemverApi

interface PackageJsonShape {
  readonly version?: string
  readonly dependencies?: Record<string, unknown>
  readonly optionalDependencies?: Record<string, unknown>
  readonly peerDependencies?: Record<string, unknown>
  readonly scripts?: Record<string, unknown>
  readonly engines?: Record<string, unknown>
}

interface ReleaseVerificationShape {
  readonly dshReleases?: Record<string, unknown>
}

function tryGit(args: readonly string[], cwd: string): string | undefined {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

/**
 * Gate 5a helper: `vendor/dsh` is strictly read-only — neither tracked changes nor untracked
 * files may exist inside the submodule working tree (`prepare.sh` outputs are gitignored).
 */
export function vendorStatusProblems(porcelainOutput: string): string[] {
  const problems: string[] = []
  for (const rawLine of porcelainOutput.split('\n')) {
    const line = rawLine.trimEnd()
    if (line.trim() === '') continue
    if (line.startsWith('??')) {
      problems.push(`vendor/dsh is read-only and has untracked file(s): ${line.trim()}`)
    } else {
      problems.push(`vendor/dsh is read-only and has modified/staged changes: ${line.trim()}`)
    }
  }
  return problems
}

/**
 * Gate 5a: `vendor/dsh` submodule pin matches `vendor/UPSTREAM.md` and is strictly read-only.
 */
export function pinProblems(repoRoot: string): string[] {
  const problems: string[] = []
  const vendorDsh = join(repoRoot, 'vendor', 'dsh')
  if (!existsSync(join(vendorDsh, 'packages', 'core', 'tools', 'src', 'index.ts'))) {
    return ['vendor/dsh is not checked out — run `git submodule update --init`']
  }
  const gitmodules = existsSync(join(repoRoot, '.gitmodules')) ? read(join(repoRoot, '.gitmodules')) : ''
  if (!gitmodules.includes('vendor/dsh')) problems.push('.gitmodules does not declare vendor/dsh')
  const upstream = existsSync(join(repoRoot, 'vendor', 'UPSTREAM.md')) ? read(join(repoRoot, 'vendor', 'UPSTREAM.md')) : ''
  const tag = pinnedTagFrom(upstream)
  const sha = /`([0-9a-f]{40})`/.exec(upstream)?.[1]
  if (tag === undefined) problems.push('vendor/UPSTREAM.md does not record the pinned tag')
  if (sha === undefined) problems.push('vendor/UPSTREAM.md does not record the exact SHA')

  const status = tryGit(['status', '--porcelain'], vendorDsh)
  if (status === undefined) {
    problems.push('could not read vendor/dsh git status --porcelain — refusing to treat working tree as clean')
  } else {
    problems.push(...vendorStatusProblems(status))
  }

  const head = tryGit(['rev-parse', 'HEAD'], vendorDsh)
  if (head === undefined) problems.push('could not read the submodule HEAD')
  const branch = tryGit(['symbolic-ref', '-q', '--short', 'HEAD'], vendorDsh)
  if (branch !== undefined && branch.length > 0) {
    problems.push(`vendor/dsh must stay detached at the pinned tag, not on branch "${branch}"`)
  }
  if (tag !== undefined) {
    const described = tryGit(['describe', '--tags', '--exact-match'], vendorDsh)
    if (described === undefined) problems.push(`vendor/dsh HEAD is not at an exact release tag matching ${tag}`)
    else if (described !== tag) problems.push(`vendor/dsh is at ${described}, UPSTREAM.md records ${tag}`)
  }
  if (sha !== undefined && head !== undefined && sha !== head) {
    problems.push(`vendor/dsh is checked out at ${head.slice(0, 12)}, UPSTREAM.md records ${sha.slice(0, 12)}`)
  }
  return problems
}

/**
 * Gate 5b: Release tag alignment — checks ONLY semver release tags (`/^\d+\.\d+\.\d+/`),
 * explicitly exempting `archive/*` historical epoch tags.
 */
export function tagVersionProblems(inputs: { tags: readonly { name: string; version: string | undefined }[] }): string[] {
  return inputs.tags.flatMap(({ name, version }) => {
    if (name.startsWith('archive/') || !/^\d+\.\d+\.\d+/.test(name)) return []
    return name === version
      ? []
      : [`tag ${name} points at package version ${version ?? 'nothing'} — a release tag must equal its package version`]
  })
}

/**
 * Gate 6a: Harness packages stay in `peerDependencies`, `typecheck` uses `--noEmit`, root `typecheck`
 * runs the core standalone program (`tsconfig.core.json`), and `engines` + pin ledger agree with
 * `vendor/dsh` compatibility rules (`plugin-engines-dsh` + Node 24 floor + root/package version parity).
 *
 * Single-package merge: the `cabinet-core` dependency ban and dual-package version-lockstep clauses are
 * retired — core has no separate manifest, and the merged manifest legitimately carries `@deepseek-ai/*`
 * peer deps for the host. Core purity is guarded by Gate 1's import scan instead.
 */
export function dependencyPoseProblems(input: {
  packageJsonPath: string
  upstreamPath: string
  rootPackageJsonPath?: string
  vendorPackageJsonPath?: string
  verificationPath?: string
  experimentalPackages?: readonly string[]
}): string[] {
  const {
    packageJsonPath,
    upstreamPath,
    rootPackageJsonPath,
    vendorPackageJsonPath,
    verificationPath = join(dirname(packageJsonPath), 'release-verification.json'),
    experimentalPackages,
  } = input
  const problems: string[] = []
  const pkg = JSON.parse(read(packageJsonPath)) as PackageJsonShape
  const experimentalSet = new Set(experimentalPackages ?? [])
  for (const field of ['dependencies', 'optionalDependencies'] as const) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (name.startsWith('@deepseek-ai/')) {
        problems.push(`${field}.${name} — harness packages stay in peerDependencies`)
      }
    }
  }
  if (experimentalSet.size > 0) {
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies'] as const) {
      for (const name of Object.keys(pkg[field] ?? {})) {
        if (experimentalSet.has(name)) {
          problems.push(`${field}.${name} — experimental DSH packages must never enter the published package manifest`)
        }
      }
    }
  }
  if (typeof pkg.scripts?.typecheck !== 'string' || !pkg.scripts.typecheck.includes('--noEmit')) {
    problems.push('packages/dsh-smart-assistant typecheck script must use `--noEmit` so it never overwrites lib/')
  }
  if (typeof pkg.scripts?.prepack !== 'string' || pkg.scripts.prepack.trim() === '') {
    problems.push('packages/dsh-smart-assistant must declare a `prepack` guard so packing never ships missing lib/ artifacts')
  }
  if (
    typeof pkg.scripts?.prepublishOnly !== 'string'
    || !pkg.scripts.prepublishOnly.includes('workspace:')
    || !pkg.scripts.prepublishOnly.includes('optionalDependencies')
  ) {
    problems.push(
      'packages/dsh-smart-assistant must declare a `prepublishOnly` guard rejecting unresolved `workspace:` specifiers across dependencies/peerDependencies/optionalDependencies',
    )
  }
  let rootPkg: PackageJsonShape | undefined
  if (rootPackageJsonPath !== undefined && existsSync(rootPackageJsonPath)) {
    rootPkg = JSON.parse(read(rootPackageJsonPath)) as PackageJsonShape
    if (typeof rootPkg.scripts?.typecheck !== 'string' || !rootPkg.scripts.typecheck.includes('tsconfig.core.json')) {
      problems.push('root package.json typecheck script must run the core standalone program (tsconfig.core.json)')
    }
    if (typeof pkg.version === 'string' && typeof rootPkg.version === 'string' && rootPkg.version !== pkg.version) {
      problems.push(`root package.json version (${rootPkg.version}) does not match packages/dsh-smart-assistant (${pkg.version})`)
    }
  }
  for (const engine of ['dsh', 'node', 'pnpm'] as const) {
    const val = pkg.engines?.[engine]
    if (typeof val !== 'string' || val.trim() === '') {
      problems.push(`engines.${engine} is missing`)
    }
  }
  const tag = pinnedTagFrom(read(upstreamPath))
  const pinned = tag === undefined ? undefined : tag.replace(/^dsh-v/, '')
  const dshRange = typeof pkg.engines?.dsh === 'string' ? pkg.engines.dsh.trim() : ''
  if (dshRange !== '') {
    if (dshRange.startsWith('workspace:')) {
      problems.push(`engines.dsh (${dshRange}) must not use workspace: protocol — DSH refuses workspace: in engines.dsh`)
    } else if (semver.validRange(dshRange) === null) {
      problems.push(`engines.dsh (${dshRange}) is not a valid SemVer range`)
    } else if (pinned !== undefined && semver.valid(pinned) !== null && !semver.satisfies(pinned, dshRange, { includePrerelease: true })) {
      problems.push(`engines.dsh (${dshRange}) does not satisfy pinned vendor/dsh version ${pinned}`)
    }
  }
  if (vendorPackageJsonPath !== undefined && existsSync(vendorPackageJsonPath)) {
    const vendorPkg = JSON.parse(read(vendorPackageJsonPath)) as PackageJsonShape
    const vendorNodeRange = typeof vendorPkg.engines?.node === 'string' ? vendorPkg.engines.node.trim() : ''
    const vendorMinNode = vendorNodeRange !== '' ? semver.minVersion(vendorNodeRange) : null
    if (vendorMinNode !== null) {
      const checkNodeFloor = (label: string, range: unknown): void => {
        if (typeof range !== 'string' || range.trim() === '') {
          problems.push(`${label} engines.node is missing (vendor/dsh requires ${vendorMinNode ? vendorNodeRange : ''})`)
          return
        }
        const minNode = semver.minVersion(range)
        if (minNode === null) {
          problems.push(`${label} engines.node (${range}) is not a valid SemVer range`)
        } else if (semver.lt(minNode, vendorMinNode)) {
          problems.push(`${label} engines.node (${range}) allows Node ${minNode.version}, below vendor/dsh minimum ${vendorMinNode.version}`)
        }
      }
      checkNodeFloor('packages/dsh-smart-assistant', pkg.engines?.node)
      if (rootPkg !== undefined) checkNodeFloor('root package.json', rootPkg.engines?.node)
    }
  }
  const parsedVerification = existsSync(verificationPath)
    ? JSON.parse(read(verificationPath)) as ReleaseVerificationShape
    : undefined
  const releases = Object.keys(parsedVerification?.dshReleases ?? {})
  if (releases.length === 0) {
    problems.push('release-verification.json records no verified DSH release')
  } else if (pinned !== undefined && !releases.includes(pinned)) {
    problems.push(`release-verification.json (${releases.join(', ')}) does not name pinned upstream tag ${pinned}`)
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
