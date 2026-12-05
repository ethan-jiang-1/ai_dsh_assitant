/**
 * Gate 5 & Gate 6 (dependency/tag halves): pinned `vendor/dsh` submodule, semver-only tag check
 * (exempting `archive/*`), and `@deepseek-ai/*` peer + `--noEmit` typecheck pose.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { pinnedTagFrom } from '../../tools/maintenance/sync-bookkeeping.mjs'
import { guardDirectExecution, read } from './shared.mjs'

/**
 * Run a git read command against `cwd` and return trimmed stdout or `undefined` on failure.
 * @param {string[]} args
 * @param {string} cwd
 * @returns {string | undefined}
 */
function tryGit(args, cwd) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

/**
 * Gate 5a helper: `vendor/dsh` is strictly read-only — neither tracked changes nor untracked
 * files may exist inside the submodule working tree (`prepare.sh` outputs are gitignored).
 * @param {string} porcelainOutput - raw stdout from `git -C vendor/dsh status --porcelain`
 * @returns {string[]}
 */
export function vendorStatusProblems(porcelainOutput) {
  const problems = []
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
 * @param {string} repoRoot
 * @returns {string[]}
 */
export function pinProblems(repoRoot) {
  const problems = []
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

  const status = tryGit(['status', '--porcelain'], vendorDsh) ?? ''
  problems.push(...vendorStatusProblems(status))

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
 * @param {{ tags: Array<{ name: string, version: string | undefined }> }} inputs
 * @returns {string[]}
 */
export function tagVersionProblems({ tags }) {
  return tags.flatMap(({ name, version }) => {
    if (name.startsWith('archive/') || !/^\d+\.\d+\.\d+/.test(name)) return []
    return name === version
      ? []
      : [`tag ${name} points at package version ${version ?? 'nothing'} — a release tag must equal its package version`]
  })
}

/**
 * Gate 6a: Harness packages stay in `peerDependencies`, `cabinet-core` is never a runtime dependency,
 * `typecheck` uses `--noEmit`, root `typecheck` includes `cabinet-core`, and `engines` + pin ledger agree.
 * @param {{ packageJsonPath: string, upstreamPath: string, rootPackageJsonPath?: string, verificationPath?: string }} input
 * @returns {string[]}
 */
export function dependencyPoseProblems({
  packageJsonPath,
  upstreamPath,
  rootPackageJsonPath,
  verificationPath = join(dirname(packageJsonPath), 'release-verification.json'),
}) {
  const problems = []
  const pkg = JSON.parse(read(packageJsonPath))
  for (const field of ['dependencies', 'optionalDependencies']) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (name.startsWith('@deepseek-ai/')) {
        problems.push(`${field}.${name} — harness packages stay in peerDependencies`)
      }
      if (name === 'cabinet-core') {
        problems.push(`${field}.cabinet-core — private cabinet-core must be inlined via tsdown, never in ${field}`)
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
    problems.push('packages/dsh-smart-assistant must declare a `prepublishOnly` guard rejecting unresolved `workspace:` specifiers across dependencies/peerDependencies/optionalDependencies')
  }
  if (rootPackageJsonPath !== undefined && existsSync(rootPackageJsonPath)) {
    const rootPkg = JSON.parse(read(rootPackageJsonPath))
    if (typeof rootPkg.scripts?.typecheck !== 'string' || !rootPkg.scripts.typecheck.includes('cabinet-core')) {
      problems.push('root package.json typecheck script must include `cabinet-core`')
    }
  }
  for (const engine of ['dsh', 'node', 'pnpm']) {
    if (typeof pkg.engines?.[engine] !== 'string' || pkg.engines[engine].trim() === '') {
      problems.push(`engines.${engine} is missing`)
    }
  }
  const tag = pinnedTagFrom(read(upstreamPath))
  const pinned = tag === undefined ? undefined : tag.replace(/^dsh-v/, '')
  const releases = existsSync(verificationPath)
    ? Object.keys(JSON.parse(read(verificationPath)).dshReleases ?? {})
    : []
  if (releases.length === 0) {
    problems.push('release-verification.json records no verified DSH release')
  } else if (pinned !== undefined && !releases.includes(pinned)) {
    problems.push(`release-verification.json (${releases.join(', ')}) does not name pinned upstream tag ${pinned}`)
  }
  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
