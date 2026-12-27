#!/usr/bin/env node
/**
 * `pre-push` entry point for {@link commitEvidenceProblems}.
 *
 * Reads commit SHAs on stdin (the hook pipes `git rev-list` over the pushed ranges) and reports
 * every commit whose evidence is missing. Kept separate from the pure checker so the negative
 * controls can drive the rules without a git repository.
 *
 * Exit: 0 = compliant; 1 = at least one commit lacks required evidence.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RATCHET_BASELINE_PATHS } from '../../checks/gates/ratchet-growth.ts'
import {
  COMMIT_EVIDENCE_BASELINE_SHA,
  EVAL_SUITE_PATH,
  commitEvidenceProblems,
  type CommitEvidence,
  type EvalSuiteChange,
  type RatchetBaselineChange,
} from './commit-evidence.ts'

const SEPARATOR = '\u001f'

function git(args: readonly string[]): string {
  return execFileSync('git', [...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function readGitBlob(spec: string): string | undefined {
  const shown = spawnSync('git', ['show', spec], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (shown.status === 0 && typeof shown.stdout === 'string') return shown.stdout
  const exists = spawnSync('git', ['cat-file', '-e', spec], { stdio: 'ignore' })
  if (exists.status === 0) {
    throw new Error(`git object ${spec} exists but git show failed (exit ${String(shown.status)})`)
  }
  return undefined
}

function readCommit(sha: string): CommitEvidence {
  const meta = git(['show', '-s', `--format=%s${SEPARATOR}%B`, sha])
  const [subject = '', ...rest] = meta.split(SEPARATOR)
  // --first-parent makes a merge commit diff against its first parent. Without it `git show
  // --name-only` prints the combined diff, which is empty for a clean merge (BUG-1018).
  // --no-renames ensures `git mv <baseline> <other>` still reports the original baseline path.
  const files = git(['show', '--first-parent', '--no-renames', '--name-only', '--pretty=format:', sha])
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
  const evalSuiteChange: EvalSuiteChange | undefined = files.includes(EVAL_SUITE_PATH)
    ? {
      beforeText: readGitBlob(`${sha}^1:${EVAL_SUITE_PATH}`),
      afterText: readGitBlob(`${sha}:${EVAL_SUITE_PATH}`),
    }
    : undefined
  const baselinePaths: readonly string[] = RATCHET_BASELINE_PATHS
  const touchedBaselines = files.filter(p => baselinePaths.includes(p))
  const ratchetChanges: RatchetBaselineChange[] = touchedBaselines.map(path => ({
    path,
    beforeText: readGitBlob(`${sha}^1:${path}`),
    afterText: readGitBlob(`${sha}:${path}`),
  }))
  return {
    sha,
    subject: subject.trim(),
    files,
    body: rest.join(SEPARATOR),
    ...(evalSuiteChange !== undefined ? { evalSuiteChange } : {}),
    ...(ratchetChanges.length > 0 ? { ratchetChanges } : {}),
  }
}

function loadGrandfatheredShas(): Set<string> {
  const result = spawnSync('git', ['rev-list', COMMIT_EVIDENCE_BASELINE_SHA], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (result.status !== 0 || typeof result.stdout !== 'string') {
    // Unknown baseline (e.g. a synthetic/temp repo) is not a licence to skip checks.
    return new Set()
  }
  return new Set(result.stdout.split('\n').map(line => line.trim()).filter(Boolean))
}

function main(): number {
  const shas = process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : readFileSync(0, 'utf8').split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '')
  if (shas.length === 0) return 0

  const grandfathered = loadGrandfatheredShas()
  const problems = shas.filter(sha => !grandfathered.has(sha)).flatMap((sha) => {
    try {
      return commitEvidenceProblems(readCommit(sha))
    } catch (error) {
      return [{
        sha,
        subject: '',
        message: `cannot read commit: ${error instanceof Error ? error.message : String(error)}`,
      }]
    }
  })

  for (const problem of problems) {
    console.error(`[pre-push] ${problem.sha.slice(0, 8)} ${problem.subject}`)
    console.error(`           ${problem.message}`)
  }
  if (problems.length > 0) {
    console.error('')
    console.error('[pre-push] Add the trailers to the commit message and amend, or run the review first.')
    console.error('[pre-push] CABINET_SKIP_PRE_PUSH_HOOK=1 bypasses the whole hook; the bypass is visible in shell history.')
  }
  return problems.length > 0 ? 1 : 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main())
}
