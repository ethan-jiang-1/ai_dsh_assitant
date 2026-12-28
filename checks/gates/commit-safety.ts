/**
 * Gate core about what a commit must and must not carry: development residue (dev home, sessions,
 * installed modules, built lib) and credentials stay ignored, while the files the repo depends on
 * stay tracked, and the set of root directories a commit may create stays closed. The runner
 * supplies the lists and the ignore predicate (a `git check-ignore` call, which is I/O); the core
 * only judges the answers.
 */
import { guardDirectExecution } from './shared.ts'

/**
 * Judge the two lists against one ignore predicate.
 */
export function commitSafetyProblems(inputs: {
  mustIgnore: readonly string[]
  mustTrack: readonly string[]
  isIgnored: (path: string) => boolean
}): string[] {
  const { mustIgnore, mustTrack, isIgnored } = inputs
  const problems: string[] = []
  for (const filePath of mustIgnore) if (!isIgnored(filePath)) problems.push(`${filePath} must be ignored but is not`)
  for (const filePath of mustTrack) if (isIgnored(filePath)) problems.push(`${filePath} must be tracked but is ignored`)
  return problems
}

const RESIDUE_PATH = new RegExp(
  '^(?:packages/[^/]+/(?:lib|dist)/|node_modules/|\\.pnpm-store/|\\.tmp/|runtime/|'
  + 'coverage/|dev/harness-home/|dev/trial-home[^/]*/|\\.desk/|\\.pi/)'
  + '|(?:^|/)\\.DS_Store$|\\.tsbuildinfo$',
)

/**
 * Judge the tracked list against the residue shape and the size ceiling: a file that only exists
 * after a build or a run, or one big enough to be a dump, is not content the repo owns. The
 * allowlist is for pinned evidence whose size is the point (it needs a reason at the call site).
 */
export function trackedContentProblems(inputs: {
  files: readonly { path: string; size: number }[]
  limitBytes?: number
  allow?: readonly string[]
}): string[] {
  const { files, limitBytes = 1024 * 1024, allow = [] } = inputs
  const allowed = new Set(allow)
  const problems: string[] = []
  for (const { path: filePath, size } of files) {
    if (allowed.has(filePath)) continue
    if (RESIDUE_PATH.test(filePath)) {
      problems.push(`${filePath} is build or runtime residue — keep it ignored and recreate it with the documented command`)
      continue
    }
    if (size > limitBytes) {
      problems.push(`${filePath} is ${size} bytes, above the ${limitBytes}-byte ceiling — large blobs need a deliberate allowlist entry`)
    }
  }
  return problems
}

/**
 * Data/config files are parsed or compared on someone else's machine, so a host-absolute path in
 * one breaks portability. Recorded session corpora are the documented exception: they keep what
 * the recorder saw, and their consumers derive assistant turns rather than compare request text.
 */
export function trackedDataPaths(tracked: readonly string[]): string[] {
  return tracked.filter(filePath =>
    /\.(?:json|jsonl|ya?ml)$/.test(filePath)
    && !/^(?:dev|tests)\/fixtures\/.+\/session\.[^/]+\.jsonl$/.test(filePath))
}

/** Every root directory a commit may create, with the owner surface it belongs to. */
export const ROOT_DIRECTORY_OWNERS: Readonly<Record<string, string>> = {
  '.agents': 'development skills',
  '.github': 'CI workflows',
  assets: 'public README brand banners and sanitized product screenshots',
  _backlog: 'issue, bug, research and method ledgers plus the trigger index',
  _dist: 'release export output directory (README tracked, all export-dist artifacts ignored)',
  checks: 'mechanical gates, test runner, eval and release verification',
  docs: 'current contracts, guides, reference and the docs route map',
  notes: 'Agent Notes: durable decision rationale and negative knowledge',
  packages: 'the zero-DSH core plus the published DSH package',
  probes: 'browser preflight and CDP evidence',
  tests: 'the repo-wide Vitest root',
  tools: 'dev startup, path generation, maintenance and release scripts',
  vendor: 'pinned external source (vendor/dsh is a read-only submodule)',
}

/**
 * Gate 11c: judge the root directories a commit would create against the closed set.
 *
 * The root layout is a settled decision, not a scratch pad: a new top-level directory changes
 * where every later reader looks, so it is agreed with the human maintainer *before* it enters
 * git, and the agreement's mechanical half is the allowlist entry above. `paths` come from
 * `git ls-files --cached --others --exclude-standard`, so gitignored roots (`runtime/`,
 * `node_modules/`, `/deliverables/`) and root files never reach this judgment — only what a
 * commit would actually carry. A registered directory that lost its last committed file is
 * reported too, keeping the set from rotting into a graveyard.
 */
export function rootLayoutProblems(inputs: {
  paths: readonly string[]
  owners?: Readonly<Record<string, string>>
}): string[] {
  const { paths, owners = ROOT_DIRECTORY_OWNERS } = inputs
  const present = new Set<string>()
  for (const path of paths) {
    const slash = path.indexOf('/')
    if (slash > 0) present.add(path.slice(0, slash))
  }
  const where = 'checks/gates/commit-safety.ts'
  const problems: string[] = []
  for (const name of [...present].sort()) {
    // `Object.hasOwn`, not a truthiness lookup: `constructor` and friends are not owners.
    if (Object.hasOwn(owners, name)) continue
    problems.push(
      `${name}/ is a new root directory — the repo root is a closed set. New top-level directories must be agreed with the human maintainer first, then registered with their owner in ROOT_DIRECTORY_OWNERS (${where}); work that belongs to an existing root goes there instead.`,
    )
  }
  for (const name of Object.keys(owners).sort()) {
    if (present.has(name)) continue
    problems.push(`${name}/ is registered in ROOT_DIRECTORY_OWNERS but no committed path lives there — drop its entry (${where}) in the same change that retires the directory.`)
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
