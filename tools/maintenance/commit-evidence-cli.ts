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
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { commitEvidenceProblems, type CommitEvidence } from './commit-evidence.ts'

const SEPARATOR = '\u001f'

function git(args: readonly string[]): string {
  return execFileSync('git', [...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function readCommit(sha: string): CommitEvidence {
  const meta = git(['show', '-s', `--format=%s${SEPARATOR}%ad${SEPARATOR}%B`, '--date=short', sha])
  const [subject = '', date = '', ...rest] = meta.split(SEPARATOR)
  // --first-parent makes a merge commit diff against its first parent. Without it `git show
  // --name-only` prints the combined diff, which is empty for a clean merge (BUG-1018).
  const files = git(['show', '--first-parent', '--name-only', '--pretty=format:', sha])
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
  return { sha, subject: subject.trim(), date: date.trim(), files, body: rest.join(SEPARATOR) }
}

function main(): number {
  const shas = process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : readFileSync(0, 'utf8').split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '')
  if (shas.length === 0) return 0

  const problems = shas.flatMap((sha) => {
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
