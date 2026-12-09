/**
 * Gate core about what a commit must and must not carry: development residue (dev home, sessions,
 * installed modules, built lib) and credentials stay ignored, while the files the repo depends on
 * stay tracked. The runner supplies the lists and the ignore predicate (a `git check-ignore` call,
 * which is I/O); the core only judges the answers.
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

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
