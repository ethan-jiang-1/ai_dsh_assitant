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
  _dist: 'release export output (install manual tracked, tarballs ignored)',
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

/**
 * Gate 11d: the tracked release manual must describe the tracked package.
 *
 * `pnpm export-dist` writes `_dist/安装手册.md` with the commit and tree state the tarball was built
 * from. That record is the only link between a shipped tarball and its source, so it deserves a
 * mechanical invariant — but *not* the one `checks/release/dist-freshness.ts` deliberately refuses:
 * commit identity alone is not freshness, because committing a file does not change its bytes. What
 * does matter:
 *
 * - a **dirty** build tree is not reproducible from the recorded commit, so the *committed* manual
 *   may never say `dirty` (a local scratch export can — it just must not be the tracked one);
 * - the recorded commit must be an **ancestor** of HEAD (a rewritten history leaves a sha nothing
 *   can be rebuilt from);
 * - nothing under `packages/dsh-smart-assistant/` may have changed since it. The whole directory,
 *   not just `src/`: `presets/`, `packs/`, `patches/`, `schema/` and `README.md` all end up inside
 *   the tarball, so any of them moving makes the recorded sha256 a lie.
 *
 * Docs-, gate- and test-only commits never touch that directory, so the manual's own policy line
 * ("docs-only commits do not count") survives verbatim. The caller supplies the git facts; the core
 * only judges them, and the diff it passes in is already scoped to that directory.
 */
export const RELEASE_MANUAL_PATH = '_dist/安装手册.md'

/** The commit a release manual records, or `undefined` when the row is missing or malformed. */
export function recordedReleaseCommit(manualText: string): string | undefined {
  return /^\|\s*源码 commit\s*\|\s*`([0-9a-f]{7,40})`\s*\|/m.exec(manualText)?.[1]
}

/**
 * Judge a release manual's provenance against the current head.
 * @param input.manualText - the tracked manual, or `undefined` when the repo carries none
 * @param input.isAncestor - whether a commit is an ancestor of HEAD
 * @param input.changedSince - tracked paths under `packages/dsh-smart-assistant/` changed since a commit
 */
export function releaseManualProvenanceProblems(input: {
  // `exactOptionalPropertyTypes` is on in this repo: an explicit `undefined` needs the union, not `?`.
  manualText: string | undefined
  headSha: string
  isAncestor: (sha: string) => boolean
  changedSince: (sha: string) => readonly string[]
}): string[] {
  const { manualText, headSha, isAncestor, changedSince } = input
  if (manualText === undefined) return []
  const where = RELEASE_MANUAL_PATH
  const problems: string[] = []
  const sha = recordedReleaseCommit(manualText)
  if (sha === undefined) {
    problems.push(`${where}: missing the \`源码 commit\` row (a 7–40 char lowercase hex sha) — regenerate with \`pnpm export-dist\` so the manual names the build it describes.`)
    return problems
  }
  if (/^\|\s*构建工作树\s*\|\s*dirty/m.test(manualText)) {
    problems.push(`${where}: records \`构建工作树: dirty\` — a dirty build cannot be reproduced from the recorded commit. Re-run \`pnpm export-dist\` on a clean tree before committing this file.`)
  }
  if (!isAncestor(sha)) {
    problems.push(`${where}: recorded commit ${sha.slice(0, 12)} is not an ancestor of HEAD ${headSha.slice(0, 12)} — the tarball it describes cannot be rebuilt from this history. Regenerate with \`pnpm export-dist\`.`)
    return problems
  }
  const changed = changedSince(sha)
  if (changed.length > 0) {
    const shown = changed.slice(0, 3).join(', ')
    const more = changed.length > 3 ? `, +${changed.length - 3} more` : ''
    problems.push(`${where}: \`packages/dsh-smart-assistant/\` changed since the recorded build (${changed.length} file(s): ${shown}${more}) — run \`pnpm export-dist\` on a clean tree so the manual, the sha256 and the tarball describe HEAD.`)
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
