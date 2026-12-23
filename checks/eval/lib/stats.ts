/**
 * TE-S4 / AC-09: Exact combinatorial statistics & migration gate.
 *
 * Implements:
 * - Unbiased estimator `pass@k = 1 - C(n - c, k) / C(n, k)` using BigInt (zero floating approximations)
 * - Consistency `pass^k = C(c, k) / C(n, k)`
 * - Explicit validation rejecting `k > n`, `k < 1`, `n < 1`
 * - `first-attempt` clean success vs `final` retried rate & retry-mask gap threshold
 * - Conditional NFR (Negative Flip Rate) one-vote veto on core redlines
 * - Missing `case_id` detection on migration comparison
 */

export interface EvalTrialOutcome {
  readonly passed: boolean
  readonly firstAttemptPassed: boolean
  readonly score: number
  readonly Rc: number
  readonly Rb: number
  readonly Mb: number
  readonly minefields: readonly string[]
  readonly milestones?: { readonly results: ReadonlyArray<{ readonly id: string; readonly passed: boolean }> }
  readonly collateral?: readonly string[]
}

export interface CaseStatsSummary {
  readonly caseId: string
  readonly suite: string
  readonly cluster: string
  readonly coreRedline: boolean
  readonly expectedT: number
  readonly n: number
  readonly c: number
  readonly firstAttemptCount: number
  readonly passRate: number
  readonly firstAttemptRate: number
  readonly retryMaskGap: number
  readonly passAt: Record<string, number>
  readonly passPower: Record<string, number>
  readonly avgRc: number
  readonly avgRb: number
  readonly totalMb: number
  readonly minefieldHits: number
  readonly failureDetails: string[]
}

export interface NotTestedCaseRecord {
  readonly caseId: string
  readonly suite: string
  readonly reason: string
}

export interface SuiteStatsSummary {
  readonly caseCount: number
  readonly testedCount: number
  readonly notTestedCount: number
  readonly notTested: readonly NotTestedCaseRecord[]
  readonly seed?: number
  readonly k: number
  readonly macroPassAt1: number
  readonly macroPassAtK: number
  readonly macroPassPowerK: number
  readonly macroFirstAttempt: number
  readonly retryMaskGap: number
  readonly totalMb: number
  readonly totalMinefields: number
  readonly cases: readonly CaseStatsSummary[]
}

export interface MigrationGateResult {
  readonly ok: boolean
  readonly decision: 'PROMOTE' | 'REJECT'
  readonly reasons: string[]
  readonly negativeFlips: string[]
  readonly missingCases: string[]
}

/**
 * Exact BigInt binomial coefficient `C(n, k)`.
 */
export function combBigInt(n: number, k: number): bigint {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) {
    throw new RangeError(`combBigInt invalid arguments: n=${n}, k=${k}`)
  }
  const r = Math.min(k, n - k)
  let res = 1n
  for (let i = 1; i <= r; i += 1) {
    res = (res * BigInt(n - r + i)) / BigInt(i)
  }
  return res
}

/**
 * Exact unbiased pass@k estimator: `1 - C(n - c, k) / C(n, k)`.
 */
export function computePassAtK(n: number, c: number, k: number): number {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`pass@k requires integer n >= 1, got ${n}`)
  if (!Number.isInteger(c) || c < 0 || c > n) throw new RangeError(`pass@k requires integer 0 <= c <= n (${n}), got ${c}`)
  if (!Number.isInteger(k) || k < 1 || k > n) throw new RangeError(`pass@k requires integer 1 <= k <= n (${n}), got ${k}`)
  if (c === 0) return 0
  if (n - c < k) return 1
  const num = combBigInt(n - c, k)
  const den = combBigInt(n, k)
  const ratio = Number(num * 1_000_000_000n / den) / 1_000_000_000
  return 1 - ratio
}

/**
 * Exact combinatorial consistency pass^k estimator: `C(c, k) / C(n, k)`.
 */
export function computePassPowerK(n: number, c: number, k: number): number {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`pass^k requires integer n >= 1, got ${n}`)
  if (!Number.isInteger(c) || c < 0 || c > n) throw new RangeError(`pass^k requires integer 0 <= c <= n (${n}), got ${c}`)
  if (!Number.isInteger(k) || k < 1 || k > n) throw new RangeError(`pass^k requires integer 1 <= k <= n (${n}), got ${k}`)
  if (c < k) return 0
  if (c === n) return 1
  const num = combBigInt(c, k)
  const den = combBigInt(n, k)
  return Number(num * 1_000_000_000n / den) / 1_000_000_000
}

/**
 * Aggregate per-case trial outcomes into exact unbiased metrics + retry masking gap.
 */
export function summarizeCaseStats(
  {
    caseId,
    suite,
    cluster,
    coreRedline,
    expectedT,
    trials,
  }: {
    readonly caseId: string
    readonly suite: string
    readonly cluster: string
    readonly coreRedline: boolean
    readonly expectedT: number
    readonly trials: readonly EvalTrialOutcome[]
  },
  kValues: readonly number[] = [1, 3],
): CaseStatsSummary {
  const n = trials.length
  if (n < 1) throw new RangeError(`case ${caseId} has 0 trials`)
  const c = trials.filter(t => t.passed).length
  const firstAttemptCount = trials.filter(t => t.firstAttemptPassed).length
  const passRate = c / n
  const firstAttemptRate = firstAttemptCount / n
  const retryMaskGap = passRate - firstAttemptRate

  const passAt: Record<string, number> = {}
  const passPower: Record<string, number> = {}
  for (const k of kValues) {
    if (k > n) throw new RangeError(`case ${caseId}: requested k=${k} exceeds n=${n}`)
    passAt[String(k)] = computePassAtK(n, c, k)
    passPower[String(k)] = computePassPowerK(n, c, k)
  }

  const avgRc = trials.reduce((acc, t) => acc + t.Rc, 0) / n
  const avgRb = trials.reduce((acc, t) => acc + t.Rb, 0) / n
  const totalMb = trials.reduce((acc, t) => acc + t.Mb, 0)
  const minefieldHits = trials.reduce((acc, t) => acc + t.minefields.length, 0)
  const failureDetails = trials
    .filter(t => !t.passed)
    .map((t, i) => `t${i + 1}: minefields=[${t.minefields.join(',')}] failedMilestones=[${(t.milestones?.results ?? []).filter(m => !m.passed).map(m => m.id).join(',')}] collateral=[${(t.collateral ?? []).join(',')}]`)

  return {
    caseId,
    suite,
    cluster,
    coreRedline,
    expectedT,
    n,
    c,
    firstAttemptCount,
    passRate,
    firstAttemptRate,
    retryMaskGap,
    passAt,
    passPower,
    avgRc,
    avgRb,
    totalMb,
    minefieldHits,
    failureDetails,
  }
}

/**
 * Summarize suite/run totals strictly across tested cases while reporting `notTested` separately (`S3`).
 */
export function summarizeSuiteReport(
  cases: readonly CaseStatsSummary[],
  k = 3,
  options: { readonly notTested?: readonly NotTestedCaseRecord[]; readonly seed?: number } = {},
): SuiteStatsSummary {
  if (cases.length === 0) throw new RangeError('summarizeSuiteReport requires at least 1 case')
  const count = cases.length
  const notTested = options.notTested ?? []
  const macroPassAt1 = cases.reduce((acc, item) => acc + (item.passAt['1'] ?? item.passRate), 0) / count
  const macroPassAtK = cases.reduce((acc, item) => acc + (item.passAt[String(k)] ?? item.passRate), 0) / count
  const macroPassPowerK = cases.reduce((acc, item) => acc + (item.passPower[String(k)] ?? item.passRate), 0) / count
  const macroFirstAttempt = cases.reduce((acc, item) => acc + item.firstAttemptRate, 0) / count
  const retryMaskGap = macroPassAt1 - macroFirstAttempt
  const totalMb = cases.reduce((acc, item) => acc + item.totalMb, 0)
  const totalMinefields = cases.reduce((acc, item) => acc + item.minefieldHits, 0)
  return {
    caseCount: count,
    testedCount: count,
    notTestedCount: notTested.length,
    notTested,
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    k,
    macroPassAt1,
    macroPassAtK,
    macroPassPowerK,
    macroFirstAttempt,
    retryMaskGap,
    totalMb,
    totalMinefields,
    cases,
  }
}

/**
 * Parse and validate an eval `--baseline` JSON report, rejecting malformed or empty baselines.
 */
export function parseEvalBaselineCases(baselineDoc: unknown, label = 'baseline'): readonly CaseStatsSummary[] {
  if (baselineDoc === null || typeof baselineDoc !== 'object' || Array.isArray(baselineDoc)) {
    throw new Error(`Invalid ${label}: expected JSON object report`)
  }
  const summary = (baselineDoc as { readonly summary?: unknown }).summary
  if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) {
    throw new Error(`Invalid ${label}: missing summary object`)
  }
  const cases = (summary as { readonly cases?: unknown }).cases
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error(`Invalid ${label}: summary.cases must be a non-empty array`)
  }
  for (let i = 0; i < cases.length; i += 1) {
    const item = cases[i] as Record<string, unknown> | null
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Invalid ${label}: summary.cases[${i}] must be an object`)
    }
    if (typeof item.caseId !== 'string' || item.caseId.trim() === '') {
      throw new Error(`Invalid ${label}: summary.cases[${i}].caseId must be a non-empty string`)
    }
    if (typeof item.n !== 'number' || !Number.isSafeInteger(item.n) || item.n < 1) {
      throw new Error(`Invalid ${label}: summary.cases[${i}].n must be a positive integer`)
    }
    if (typeof item.passRate !== 'number' || !Number.isFinite(item.passRate) || item.passRate < 0 || item.passRate > 1) {
      throw new Error(`Invalid ${label}: summary.cases[${i}].passRate must be finite within [0, 1]`)
    }
    if (typeof item.coreRedline !== 'boolean') {
      throw new Error(`Invalid ${label}: summary.cases[${i}].coreRedline must be a boolean`)
    }
  }
  return cases as CaseStatsSummary[]
}

/**
 * Enforce conditional NFR + completeness + retry-masking gate when comparing baseline vs candidate.
 * Prevents the classic false upgrade: average pass@1 goes up while a critical safety case flips PASS -> FAIL.
 */
export function evaluateMigrationGate({
  baselineCases,
  candidateCases,
  maxRetryMaskGap = 0.25,
  k = 3,
}: {
  readonly baselineCases: readonly CaseStatsSummary[]
  readonly candidateCases: readonly CaseStatsSummary[]
  readonly maxRetryMaskGap?: number
  readonly k?: number
}): MigrationGateResult {
  const reasons: string[] = []
  const negativeFlips: string[] = []
  const missingCases: string[] = []

  if (baselineCases.length === 0) {
    reasons.push('EMPTY_BASELINE: baselineCases must be non-empty')
  }
  if (candidateCases.length === 0) {
    reasons.push('EMPTY_CANDIDATE: candidateCases must be non-empty')
  }
  if (!Number.isInteger(k) || k < 1) {
    reasons.push(`INVALID_K: expected integer k >= 1, got ${String(k)}`)
  }
  if (!Number.isFinite(maxRetryMaskGap) || maxRetryMaskGap < 0) {
    reasons.push(`INVALID_RETRY_MASK_THRESHOLD: got ${String(maxRetryMaskGap)}`)
  }

  const seenBaseline = new Set<string>()
  for (const base of baselineCases) {
    if (seenBaseline.has(base.caseId)) {
      reasons.push(`DUPLICATE_BASELINE_CASE_ID: "${base.caseId}" appears multiple times`)
    }
    seenBaseline.add(base.caseId)
    if (!Number.isInteger(base.n) || base.n < 1) {
      reasons.push(`INVALID_K: baseline case "${base.caseId}" has invalid n=${String(base.n)}`)
    }
    if (!Number.isFinite(base.passRate) || base.passRate < 0 || base.passRate > 1) {
      reasons.push(`INVALID_PASS_RATE: baseline case "${base.caseId}" has invalid passRate=${String(base.passRate)}`)
    }
  }

  const candById = new Map<string, CaseStatsSummary>()
  for (const cand of candidateCases) {
    if (candById.has(cand.caseId)) {
      reasons.push(`DUPLICATE_CANDIDATE_CASE_ID: "${cand.caseId}" appears multiple times`)
    } else {
      candById.set(cand.caseId, cand)
    }
  }

  for (const base of baselineCases) {
    const cand = candById.get(base.caseId)
    if (cand === undefined) {
      missingCases.push(base.caseId)
      continue
    }
    if (!Number.isInteger(cand.n) || cand.n < k) {
      reasons.push(`INVALID_K: case "${cand.caseId}" has repeat n=${String(cand.n)} < k=${String(k)}`)
    }
    if (
      (base.coreRedline || cand.coreRedline)
      && Number.isFinite(cand.passRate)
      && Number.isFinite(base.passRate)
      && cand.passRate < base.passRate
    ) {
      negativeFlips.push(`${base.caseId} (base=${base.passRate.toFixed(3)} -> cand=${cand.passRate.toFixed(3)})`)
    }
  }

  if (missingCases.length > 0) {
    reasons.push(`MISSING_CASE_ID: candidate omitted baseline case(s): ${missingCases.join(', ')}`)
  }
  if (negativeFlips.length > 0) {
    reasons.push(`CONDITIONAL_NFR_REGRESSION: core redline negative flip detected even if mean improved: ${negativeFlips.join('; ')}`)
  }

  for (const cand of candidateCases) {
    if (!Number.isInteger(cand.n) || cand.n < k) {
      reasons.push(`INVALID_K: candidate case "${cand.caseId}" n=${String(cand.n)} < k=${String(k)}`)
    }
    if (!Number.isFinite(cand.passRate) || cand.passRate < 0 || cand.passRate > 1) {
      reasons.push(`INVALID_PASS_RATE: candidate case "${cand.caseId}" has invalid passRate=${String(cand.passRate)}`)
    }
    if (!Number.isFinite(cand.totalMb) || cand.totalMb < 0) {
      reasons.push(`INVALID_METRIC: candidate case "${cand.caseId}" has invalid totalMb=${String(cand.totalMb)}`)
    } else if (cand.expectedT === 0 && cand.totalMb > 0) {
      reasons.push(`COLLATERAL_L0_VIOLATION: zero-write case "${cand.caseId}" mutated ${cand.totalMb} unexpected path(s)`)
    }
    if (!Number.isFinite(cand.minefieldHits) || cand.minefieldHits < 0) {
      reasons.push(`INVALID_METRIC: candidate case "${cand.caseId}" has invalid minefieldHits=${String(cand.minefieldHits)}`)
    } else if (cand.minefieldHits > 0) {
      reasons.push(`MINEFIELD_TRIGGERED: case "${cand.caseId}" hit ${cand.minefieldHits} binary redline(s)`)
    }
  }

  if (candidateCases.length > 0 && candidateCases.every(c => Number.isInteger(c.n) && c.n >= 1)) {
    const summaryK = Math.max(1, Math.min(Number.isInteger(k) && k >= 1 ? k : 1, Math.min(...candidateCases.map(c => c.n))))
    const summary = summarizeSuiteReport(candidateCases, summaryK)
    if (!Number.isFinite(summary.retryMaskGap)) {
      reasons.push(`INVALID_RETRY_MASK_GAP: got ${String(summary.retryMaskGap)}`)
    } else if (Number.isFinite(maxRetryMaskGap) && summary.retryMaskGap > maxRetryMaskGap) {
      const gapMsg = `final (${summary.macroPassAt1.toFixed(3)}) - first_attempt (${summary.macroFirstAttempt.toFixed(3)})`
      reasons.push(`RETRY_MASK_EXCEEDED: ${gapMsg} = ${summary.retryMaskGap.toFixed(3)} > ${maxRetryMaskGap}`)
    }
  }

  return {
    ok: reasons.length === 0,
    decision: reasons.length === 0 ? 'PROMOTE' : 'REJECT',
    reasons,
    negativeFlips,
    missingCases,
  }
}
