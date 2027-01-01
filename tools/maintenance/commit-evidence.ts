/**
 * Commit-shape evidence checks for the `pre-push` hook.
 *
 * Two disciplines live here, both of which the seven rounds showed were being skipped silently:
 *
 * 1. **High-risk surfaces need a fresh-context adversarial review.** `.agents/skills/
 *    commit-adversarial-review/SKILL.md` names the surfaces, and `docs/testing.md` §五.3 makes the
 *    review mandatory before committing them — but nothing in `checks/`, `tests/`, `tools/` or
 *    `.github/` referenced the skill, so it was pure prose.
 * 2. **A commit that changes behaviour and re-aligns an existing test must say which contract
 *    clause wins.** `033b4ae` and `69fc494` each re-aligned old assertions in the same commit as
 *    the behaviour change; without a stated basis there is no way to tell a contract win from a
 *    weakened oracle.
 *
 * Neither check can prove the work happened — a trailer is writable by anyone. What they do is
 * make skipping it a deliberate, greppable act instead of an invisible default, which is the whole
 * gap: today the review is skipped by simply not thinking about it.
 */

import { FS_BOUNDARY_OWNERS } from '../../checks/gates/boundary-owners.ts'
import { RATCHET_BASELINE_PATHS, ratchetBaselineGrowthProblems } from '../../checks/gates/ratchet-growth.ts'

/**
 * Grandfather boundary for historical commits, pinned by content-addressed commit id rather
 * than an author date. `commit-evidence-cli` skips only ancestors of this commit; descendants
 * and unrelated history are still checked. Bump this only when an adoption decision is made.
 */
export const COMMIT_EVIDENCE_BASELINE_SHA = 'cdb344b7e95d16260f843f646896b7b17955ac79'

/**
 * The high-risk surfaces `commit-adversarial-review` requires a review for.
 */
export interface HighRiskSurface {
  readonly id: string
  readonly match: (p: string) => boolean
}

const ROSTER_STATE_FILES =
  /^packages\/dsh-smart-assistant\/src\/core\/roster\/(?:matters|dispatches|rotation|pack|capabilities|routines|portability|store)\.ts$/u

const HOST_CORE_SURFACE_NAMES = [
  'service', 'host-extension-registry', 'session-prompt-state', 'roster-bridge',
  'ifc-hooks', 'brain-hooks', 'brain-consolidation', 'serial-queue',
  'memory-llm-seams', 'verify-tool', 'seat-lifecycle', 'seat-effort-controller',
  'tool-policy-hooks', 'memory-write-facade',
] as const
const HOST_CORE_SURFACE_FILES = new RegExp(
  `^packages/dsh-smart-assistant/src/host/(?:${HOST_CORE_SURFACE_NAMES.join('|')})\\.ts$`,
  'u',
)

export const HIGH_RISK_SURFACE_RULES: readonly HighRiskSurface[] = [
  { id: 'core-ifc', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/ifc/') },
  { id: 'core-safety', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/safety/') },
  { id: 'core-knowledge', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/knowledge/') },
  { id: 'core-verify', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/verify/') },
  { id: 'core-brain-dream-growth', match: p => /^packages\/dsh-smart-assistant\/src\/core\/(?:brain|dream|growth)\//u.test(p) },
  {
    id: 'core-roster-state',
    match: p => ROSTER_STATE_FILES.test(p),
  },
  { id: 'host-routes', match: p => p.startsWith('packages/dsh-smart-assistant/src/host/routes/') },
  { id: 'host-coordinators', match: p => /^packages\/dsh-smart-assistant\/src\/host\/[\w-]+-coordinator\.ts$/u.test(p) },
  { id: 'host-core-surfaces', match: p => HOST_CORE_SURFACE_FILES.test(p) },
  { id: 'host-tools', match: p => p.startsWith('packages/dsh-smart-assistant/src/host/tools/') },
  {
    id: 'host-entries-and-guards',
    match: p =>
      /^packages\/dsh-smart-assistant\/src\/(?:index|roster)\.ts$/u.test(p)
      || /^packages\/dsh-smart-assistant\/src\/host\/(?:headless-guard|skill-provider|inbox-watcher|dispatch-settlement)\.ts$/u.test(p),
  },
  {
    id: 'fs-boundary-owners',
    match: (p) => {
      const prefix = 'packages/dsh-smart-assistant/src/'
      return p.startsWith(prefix) && FS_BOUNDARY_OWNERS.includes(p.slice(prefix.length))
    },
  },
  { id: 'host-fs-gateway', match: p => p === 'packages/dsh-smart-assistant/src/host/host-fs-gateway.ts' },
  {
    id: 'bundle-security-patches',
    match: p => p === 'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml'
      || p === 'packages/dsh-smart-assistant/headless.patch.yml',
  },
  { id: 'client-cross-surface', match: p => p === 'packages/dsh-smart-assistant/src/client/contract/api.ts' },
]

/** Raw before/after blobs of a monotonic ratchet baseline supplied by the CLI. */
export interface RatchetBaselineChange {
  readonly path: string
  readonly beforeText: string | undefined
  readonly afterText: string | undefined
}

export interface CommitEvidence {
  readonly sha: string
  readonly subject: string
  readonly files: readonly string[]
  readonly body: string
  readonly ratchetChanges?: readonly RatchetBaselineChange[]
}

export interface EvidenceProblem {
  readonly sha: string
  readonly subject: string
  readonly message: string
}

/** Fields needed for commit-message shape checks (trailers/card), without ratchet blobs. */
export interface CommitShapeEvidence {
  readonly sha: string
  readonly subject: string
  readonly files: readonly string[]
  readonly body: string
}

const REVIEW_TRAILER = /^Adversarial-Review:[ \t]*\S.*$/mu
const CONTRACT_TRAILER = /^Contract:[ \t]*\S.*$/mu
const CARD_TRAILER = /^Card:[ \t]*\S.*$/mu
const TRACKED_CODE_FILE_RE = /^(?:packages\/dsh-smart-assistant\/src|checks|tools|probes)\/.*\.tsx?$/u
const BACKLOG_CARD_FILE_RE = /^_backlog\/(?:issues|bugs|_archive)\/.+\.md$/u

/**
 * Enforce monotonic ratchet baselines for every commit in the pushed range, independent of
 * trailers. Fails closed when a modified baseline's before/after blobs were not supplied.
 */
export function ratchetBaselineGrowthInCommitProblems(commit: CommitEvidence): EvidenceProblem[] {
  const baselinePaths: readonly string[] = RATCHET_BASELINE_PATHS
  const touched = commit.files.filter(p => baselinePaths.includes(p))
  if (touched.length === 0) return []
  const byPath = new Map((commit.ratchetChanges ?? []).map(change => [change.path, change]))
  const problems: EvidenceProblem[] = []
  for (const path of touched) {
    const change = byPath.get(path)
    if (change === undefined) {
      problems.push({
        sha: commit.sha,
        subject: commit.subject,
        message: `${path}: modified ratchet baseline without before/after blobs — cannot verify monotonicity`,
      })
      continue
    }
    for (const message of ratchetBaselineGrowthProblems(change.path, change.beforeText, change.afterText)) {
      problems.push({ sha: commit.sha, subject: commit.subject, message })
    }
  }
  return problems
}

/**
 * The problems for one commit's message shape (trailers and backlog-card linkage), or an empty
 * list when compliant. Shared by the pre-push checker and the earlier `commit-msg` hook.
 *
 * Pure over its input so the negative controls can drive it without a git repository.
 */
export function commitShapeEvidenceProblems(commit: CommitShapeEvidence): EvidenceProblem[] {
  const problems: EvidenceProblem[] = []
  const touchedHighRisk = HIGH_RISK_SURFACE_RULES.filter(rule => commit.files.some(rule.match))

  if (touchedHighRisk.length > 0 && !REVIEW_TRAILER.test(commit.body)) {
    problems.push({
      sha: commit.sha,
      subject: commit.subject,
      message:
        `touches high-risk surface(s) ${touchedHighRisk.map(rule => rule.id).join(', ')} without an `
        + '`Adversarial-Review: <decision changed / defects caught or risks dropped>` trailer — '
        + 'run .agents/skills/commit-adversarial-review before committing (docs/testing.md §五.3)',
    })
  }

  const touchedSource = commit.files.some(p => p.startsWith('packages/dsh-smart-assistant/src/'))
  const touchedTests = commit.files.some(p => p.startsWith('tests/'))
  if (touchedSource && touchedTests && !CONTRACT_TRAILER.test(commit.body)) {
    problems.push({
      sha: commit.sha,
      subject: commit.subject,
      message:
        'changes both `packages/dsh-smart-assistant/src/` and `tests/` without a `Contract: <clause that wins>` trailer — '
        + 'when a behaviour change re-aligns an existing assertion, name the contract that makes the new expectation correct',
    })
  }

  // Hard Rule 6: multi-file code changes (>= 3 .ts/.tsx files) must link to an active issue/bug card
  // either by updating the card in the same commit or via a `Card: _backlog/...` trailer.
  const touchedCodeFiles = commit.files.filter(p => TRACKED_CODE_FILE_RE.test(p))
  const touchedBacklogCard = commit.files.some(p => BACKLOG_CARD_FILE_RE.test(p))
  if (touchedCodeFiles.length >= 3 && !touchedBacklogCard && !CARD_TRAILER.test(commit.body)) {
    problems.push({
      sha: commit.sha,
      subject: commit.subject,
      message:
        `modifies ${touchedCodeFiles.length} code files without updating a card under _backlog/{issues,bugs}/ or naming a `
        + '`Card: _backlog/issues/<card>.md` trailer (AGENTS.md Hard Rule 6)',
    })
  }
  return problems
}

/**
 * The problems for one commit, or an empty list when it is compliant.
 *
 * Pure over its input so the negative controls can drive it without a git repository.
 */
export function commitEvidenceProblems(commit: CommitEvidence): EvidenceProblem[] {
  return [...ratchetBaselineGrowthInCommitProblems(commit), ...commitShapeEvidenceProblems(commit)]
}
