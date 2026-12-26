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

/** Commits on or after this date must carry the trailers. History before it is grandfathered. */
export const EVIDENCE_WATERMARK_DATE = '2026-12-24'

/**
 * From this date, a high-risk or gate-self-scan change must also state the class-level premise.
 * The mistake registry already has classes far beyond their breaker threshold; the close-time
 * check alone lets unfiled local-patch commits bypass it. This pre-push record makes that skip
 * visible before the change leaves the workstation.
 */
export const CLASS_PREMISE_WATERMARK_DATE = '2026-12-28'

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
  'service', 'roster-bridge', 'ifc-hooks', 'brain-hooks',
  'verify-tool', 'seat-lifecycle', 'tool-policy-hooks', 'memory-write-facade',
] as const
const HOST_CORE_SURFACE_FILES = new RegExp(
  `^packages/dsh-smart-assistant/src/host/(?:${HOST_CORE_SURFACE_NAMES.join('|')})\\.ts$`,
  'u',
)

export const HIGH_RISK_SURFACE_RULES: readonly HighRiskSurface[] = [
  { id: 'core-ifc', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/ifc/') },
  { id: 'core-knowledge', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/knowledge/') },
  { id: 'core-verify', match: p => p.startsWith('packages/dsh-smart-assistant/src/core/verify/') },
  {
    id: 'core-roster-state',
    match: p => ROSTER_STATE_FILES.test(p),
  },
  { id: 'host-routes', match: p => p.startsWith('packages/dsh-smart-assistant/src/host/routes/') },
  { id: 'host-coordinators', match: p => /^packages\/dsh-smart-assistant\/src\/host\/[\w-]+-coordinator\.ts$/u.test(p) },
  { id: 'host-core-surfaces', match: p => HOST_CORE_SURFACE_FILES.test(p) },
  { id: 'host-fs-gateway', match: p => p === 'packages/dsh-smart-assistant/src/host/host-fs-gateway.ts' },
  { id: 'client-cross-surface', match: p => p === 'packages/dsh-smart-assistant/src/client/contract/api.ts' },
]

export interface CommitEvidence {
  readonly sha: string
  readonly subject: string
  /** `YYYY-MM-DD` author date. */
  readonly date: string
  readonly files: readonly string[]
  readonly body: string
}

export interface EvidenceProblem {
  readonly sha: string
  readonly subject: string
  readonly message: string
}

const REVIEW_TRAILER = /^Adversarial-Review:\s*\S.*$/mu
const CONTRACT_TRAILER = /^Contract:\s*\S.*$/mu
const CARD_TRAILER = /^Card:\s*\S.*$/mu
const CLASS_PREMISE_TRAILER = /^Class-Premise:\s*M\d+\s+\S.*$/mu
const GATE_SELF_SCAN_RE = new RegExp(
  '^(?:checks/(?:gates|verify)/[^/]+\\.(?:ts|json)|tests/checks/(?:v2-gates|commit-evidence)\\.test\\.ts|'
  + 'tools/maintenance/(?:probe-gates|commit-evidence|commit-evidence-cli|gen-.*-baseline|ratchet-baseline)\\.ts)$',
  'u',
)
const TRACKED_CODE_FILE_RE = /^(?:packages\/dsh-smart-assistant\/src|checks|tools|probes)\/.*\.tsx?$/u
const BACKLOG_CARD_FILE_RE = /^_backlog\/(?:issues|bugs|_archive)\/.+\.md$/u

/** True when the commit is new enough for the trailers to be required. */
export function requiresEvidence(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/u.test(date) && date >= EVIDENCE_WATERMARK_DATE
}

/** True when the class-premise trailer applies. */
export function requiresClassPremise(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/u.test(date) && date >= CLASS_PREMISE_WATERMARK_DATE
}

/**
 * The problems for one commit, or an empty list when it is compliant or grandfathered.
 *
 * Pure over its input so the negative controls can drive it without a git repository.
 */
export function commitEvidenceProblems(commit: CommitEvidence): EvidenceProblem[] {
  if (!requiresEvidence(commit.date)) return []
  const problems: EvidenceProblem[] = []
  const touchedHighRisk = HIGH_RISK_SURFACE_RULES.filter(rule => commit.files.some(rule.match))

  if (touchedHighRisk.length > 0 && !REVIEW_TRAILER.test(commit.body)) {
    problems.push({
      sha: commit.sha,
      subject: commit.subject,
      message:
        `touches high-risk surface(s) ${touchedHighRisk.map(rule => rule.id).join(', ')} without an `
        + '`Adversarial-Review: <decision changed / defects caught or risks dropped>` trailer — '
        + 'run .agents/skills/commit-adversarial-review before pushing (docs/testing.md §五.3)',
    })
  }

  const touchedGateSelfScan = commit.files.some(p => GATE_SELF_SCAN_RE.test(p))
  if (
    requiresClassPremise(commit.date)
    && (touchedHighRisk.length > 0 || touchedGateSelfScan)
    && !CLASS_PREMISE_TRAILER.test(commit.body)
  ) {
    problems.push({
      sha: commit.sha,
      subject: commit.subject,
      message:
        'changes a high-risk surface or gate self-scanner without a `Class-Premise: M<n> — <falsified premise; L1 restructure>` trailer — '
        + 'the mistake-class breaker is already over threshold (tools/maintenance/mistake-classes.ts); a local-patch commit must say why not L1',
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
