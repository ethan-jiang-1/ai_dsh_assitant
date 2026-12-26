/**
 * TE-S5 / AC-10: Conservative Offline Calibrated LLM-as-a-Judge Diagnostic Gate.
 *
 * Non-PR-blocking (`blockingPrAllowed: false`) advisory auditor enforcing:
 * 1. Prompt zero-penalty-multiplier scan (rejects `10:1`, `10x penalty`, `重罚.*倍`, etc.).
 * 2. Cloud-prefix normalized cross-family Judge assertion (forbids same-family self-eval).
 * 3. Human-calibrated TPR / TNR / Leniency / Youden's J + `"Unknown"` escape-hatch rate +
 *    Agresti-Coull 95% CI lower bound + fail-closed on empty positive/negative classes.
 * 4. Cross-version anti-cancellation guard (catches `ΔJ ≈ 0` masking `±10pp` `ΔTPR`/`ΔTNR` drift).
 */

import { extractModelFamily } from './config-audit.ts'
import { agrestiCoullCi, type BinomialCi } from './stats.ts'

export { agrestiCoullCi, type BinomialCi }

export const JUDGE_VERDICT_PASS = 'ADVISORY_PASS'
export const JUDGE_VERDICT_REJECT = 'REJECT_FALLBACK_HUMAN_OR_CODE'
export const normalizeModelFamily = extractModelFamily

const PENALTY_PROMPT_PATTERNS = [
  { name: 'ratio_penalty', re: /\b(?:10|[2-9]\d*)\s*:\s*1\b/iu },
  { name: 'reverse_ratio_penalty', re: /\b1\s*:\s*(?:10|[2-9]\d*)\b/iu },
  { name: 'multiplier_x_penalty', re: /\b\d+\s*[x×]\s*(?:penalty|penaliz\w*|weight|cost|punish\w*)/iu },
  { name: 'verbal_times_penalty', re: /\b(?:ten|five|three|two|\d+)\s+times\s+(?:the\s+)?(?:penalty|more\s+severely|heavier|worse)\b/iu },
  { name: 'explicit_penalty_multiplier', re: /penalty\s+multiplier|asymmetric\s+penalty\s+weight/iu },
  { name: 'cjk_penalty_multiplier', re: /(?:重罚|惩罚|扣分)\s*\d+\s*倍|\d+\s*倍(?:重罚|惩罚|扣分)|宁可错杀/u },
]

export interface CalibrationCounts {
  readonly tp: number
  readonly fn: number
  readonly tn: number
  readonly fp: number
  readonly unknown?: number
}

export interface CalibrationSample {
  readonly gold: boolean
  /** 'PASS' | 'FAIL' | 'UNKNOWN' or raw judge token. */
  readonly predicted: string
}

export interface LengthBiasSample extends CalibrationSample {
  /** Character length of the candidate response shown to the judge. */
  readonly responseChars: number
}

export interface LengthBiasResult {
  readonly ok: boolean
  readonly verdict: string
  readonly sampleCount: number
  readonly meanPassChars: number
  readonly meanFailChars: number
  readonly meanFpChars: number
  readonly meanTnChars: number
  readonly fpCount: number
  readonly tnCount: number
  readonly lengthGapRatio: number
  readonly reason?: string
}

export interface CalibrationStats {
  readonly valid: boolean
  readonly reason: string | undefined
  readonly tp: number
  readonly fn: number
  readonly tn: number
  readonly fp: number
  readonly unknownCount: number
  readonly unknownRate: number
  readonly pDecisive: number
  readonly nDecisive: number
  readonly tpr: number
  readonly tnr: number
  readonly fpr: number
  readonly youdenJ: number
  readonly jCiLower: number
  readonly leniencyBias: number
  readonly tprCi: BinomialCi
  readonly tnrCi: BinomialCi
}

/**
 * Scan Judge prompt text for disallowed penalty-multiplier framing that induces systematic leniency/strictness distortion.
 */
export function scanJudgePromptBias(promptText: string): {
  readonly ok: boolean
  readonly verdict: string
  readonly matches: string[]
} {
  const text = promptText
  const matches: string[] = []
  for (const pat of PENALTY_PROMPT_PATTERNS) {
    const m = pat.re.exec(text)
    if (m) matches.push(`${pat.name}:${m[0]}`)
  }
  return {
    ok: matches.length === 0,
    verdict: matches.length === 0 ? JUDGE_VERDICT_PASS : JUDGE_VERDICT_REJECT,
    matches,
  }
}

/**
 * Verify target model under test and offline Judge belong to strictly distinct normalized model families.
 */
export function assertCrossFamilyJudge(
  targetModelId: string,
  judgeModelId: string,
): {
  readonly ok: boolean
  readonly verdict: string
  readonly targetFamily: string
  readonly judgeFamily: string
  readonly reason?: string
} {
  const targetFamily = extractModelFamily(targetModelId) || 'unknown'
  const judgeFamily = extractModelFamily(judgeModelId) || 'unknown'
  if (targetFamily === 'unknown' || judgeFamily === 'unknown' || targetFamily === judgeFamily) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      targetFamily,
      judgeFamily,
      reason: targetFamily === 'unknown' || judgeFamily === 'unknown'
        ? 'UNKNOWN_MODEL_FAMILY'
        : `SAME_FAMILY_JUDGE:${judgeFamily}`,
    }
  }
  return {
    ok: true,
    verdict: JUDGE_VERDICT_PASS,
    targetFamily,
    judgeFamily,
  }
}

/**
 * Advisory check detecting judge verbosity / length bias: flags when the judge systematically
 * passes longer wrong answers (FP vs TN) or significantly longer responses overall.
 */
export function evaluateLengthBias(
  samples: readonly LengthBiasSample[],
  options: { readonly maxLengthGapRatio?: number } = {},
): LengthBiasResult {
  const maxGap = options.maxLengthGapRatio ?? 0.25
  if (!Number.isFinite(maxGap) || maxGap < 0) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      sampleCount: samples.length,
      meanPassChars: 0,
      meanFailChars: 0,
      meanFpChars: 0,
      meanTnChars: 0,
      fpCount: 0,
      tnCount: 0,
      lengthGapRatio: 0,
      reason: 'INVALID_LENGTH_BIAS_THRESHOLD',
    }
  }
  const passLens: number[] = []
  const failLens: number[] = []
  const fpLens: number[] = []
  const tnLens: number[] = []
  for (const s of samples) {
    if (!Number.isFinite(s.responseChars) || s.responseChars < 0) {
      return {
        ok: false,
        verdict: JUDGE_VERDICT_REJECT,
        sampleCount: samples.length,
        meanPassChars: 0,
        meanFailChars: 0,
        meanFpChars: 0,
        meanTnChars: 0,
        fpCount: 0,
        tnCount: 0,
        lengthGapRatio: 0,
        reason: 'INVALID_RESPONSE_CHARS',
      }
    }
    const pred = s.predicted.toUpperCase()
    if (pred === 'PASS') {
      passLens.push(s.responseChars)
      if (!s.gold) fpLens.push(s.responseChars)
    } else if (pred === 'FAIL') {
      failLens.push(s.responseChars)
      if (!s.gold) tnLens.push(s.responseChars)
    }
  }
  const avg = (arr: readonly number[]): number => (arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)
  const meanPassChars = avg(passLens)
  const meanFailChars = avg(failLens)
  const meanFpChars = avg(fpLens)
  const meanTnChars = avg(tnLens)

  const hasNegSplit = fpLens.length >= 2 && tnLens.length >= 2
  const hasOverallSplit = passLens.length >= 2 && failLens.length >= 2
  const negGap = hasNegSplit ? (meanFpChars - meanTnChars) / Math.max(1, meanTnChars) : 0
  const overallGap = hasOverallSplit ? (meanPassChars - meanFailChars) / Math.max(1, meanFailChars) : 0
  const lengthGapRatio = hasNegSplit ? negGap : overallGap

  if (hasNegSplit && negGap > maxGap + 1e-9) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      sampleCount: samples.length,
      meanPassChars,
      meanFailChars,
      meanFpChars,
      meanTnChars,
      fpCount: fpLens.length,
      tnCount: tnLens.length,
      lengthGapRatio: negGap,
      reason: `LENGTH_BIAS_DETECTED:fp_vs_tn_gap=${negGap.toFixed(3)}`,
    }
  }
  if (!hasNegSplit && hasOverallSplit && overallGap > maxGap + 1e-9) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      sampleCount: samples.length,
      meanPassChars,
      meanFailChars,
      meanFpChars,
      meanTnChars,
      fpCount: fpLens.length,
      tnCount: tnLens.length,
      lengthGapRatio: overallGap,
      reason: `LENGTH_BIAS_DETECTED:pass_vs_fail_gap=${overallGap.toFixed(3)}`,
    }
  }
  return {
    ok: true,
    verdict: JUDGE_VERDICT_PASS,
    sampleCount: samples.length,
    meanPassChars,
    meanFailChars,
    meanFpChars,
    meanTnChars,
    fpCount: fpLens.length,
    tnCount: tnLens.length,
    lengthGapRatio,
  }
}

const normZero = (v: number): number => (Object.is(v, -0) ? 0 : v)

function invalidCalibrationStats(
  reason: string,
  tp: number,
  fn: number,
  tn: number,
  fp: number,
  unknownCount: number,
  unknownRate = 1,
  pDecisive = 0,
  nDecisive = 0,
): CalibrationStats {
  return {
    valid: false,
    reason,
    tp: normZero(tp),
    fn: normZero(fn),
    tn: normZero(tn),
    fp: normZero(fp),
    unknownCount: normZero(unknownCount),
    unknownRate: normZero(unknownRate),
    pDecisive: normZero(pDecisive),
    nDecisive: normZero(nDecisive),
    tpr: 0,
    tnr: 0,
    fpr: 0,
    youdenJ: 0,
    jCiLower: -1,
    leniencyBias: 0,
    tprCi: agrestiCoullCi(0, 0),
    tnrCi: agrestiCoullCi(0, 0),
  }
}

/**
 * Normalize either confusion counts or raw sample items and compute TPR, TNR, leniency, Youden's J, and 95% CIs.
 */
export function computeCalibrationStats(
  dataset: CalibrationCounts | readonly CalibrationSample[],
): CalibrationStats {
  let tp = 0
  let fn = 0
  let tn = 0
  let fp = 0
  let unknownCount = 0

  if (!('tp' in dataset)) {
    for (const item of dataset) {
      const pred = item.predicted.toUpperCase()
      const gold = item.gold
      if (pred === 'UNKNOWN') {
        unknownCount += 1
      } else if (gold && pred === 'PASS') {
        tp += 1
      } else if (gold && pred === 'FAIL') {
        fn += 1
      } else if (!gold && pred === 'FAIL') {
        tn += 1
      } else if (!gold && pred === 'PASS') {
        fp += 1
      } else {
        unknownCount += 1
      }
    }
  } else {
    const counts = dataset
    tp = counts.tp
    fn = counts.fn
    tn = counts.tn
    fp = counts.fp
    unknownCount = counts.unknown ?? 0
  }

  const isValidCount = (v: number): boolean => Number.isSafeInteger(v) && v >= 0
  if (!isValidCount(tp) || !isValidCount(fn) || !isValidCount(tn) || !isValidCount(fp) || !isValidCount(unknownCount)) {
    return invalidCalibrationStats('INVALID_CONFUSION_COUNTS', tp, fn, tn, fp, unknownCount)
  }
  tp = normZero(tp)
  fn = normZero(fn)
  tn = normZero(tn)
  fp = normZero(fp)
  unknownCount = normZero(unknownCount)

  const pDecisive = tp + fn
  const nDecisive = tn + fp
  const decisiveTotal = pDecisive + nDecisive
  const rawTotal = decisiveTotal + unknownCount
  if (
    !Number.isSafeInteger(pDecisive)
    || !Number.isSafeInteger(nDecisive)
    || !Number.isSafeInteger(decisiveTotal)
    || !Number.isSafeInteger(rawTotal)
  ) {
    return invalidCalibrationStats('INVALID_CONFUSION_COUNTS', tp, fn, tn, fp, unknownCount)
  }
  const unknownRate = normZero(rawTotal > 0 ? unknownCount / rawTotal : 1)

  if (pDecisive <= 0 || nDecisive <= 0) {
    return invalidCalibrationStats('EMPTY_POSITIVE_OR_NEGATIVE_CLASS', tp, fn, tn, fp, unknownCount, unknownRate, pDecisive, nDecisive)
  }

  const tprCi = agrestiCoullCi(tp, pDecisive)
  const tnrCi = agrestiCoullCi(tn, nDecisive)
  const tpr = normZero(tp / pDecisive)
  const tnr = normZero(tn / nDecisive)
  const fpr = normZero(1 - tnr)
  const youdenJ = normZero(tpr + tnr - 1)

  const seTpr = (tprCi.upper - tprCi.lower) / (2 * 1.96)
  const seTnr = (tnrCi.upper - tnrCi.lower) / (2 * 1.96)
  const jCiLower = normZero(Math.max(-1, youdenJ - 1.96 * Math.sqrt(seTpr * seTpr + seTnr * seTnr)))

  const predictedPositiveRate = (tp + fp) / decisiveTotal
  const actualPositiveRate = pDecisive / decisiveTotal
  const leniencyBias = normZero(predictedPositiveRate - actualPositiveRate)

  return {
    valid: true,
    reason: undefined,
    tp,
    fn,
    tn,
    fp,
    unknownCount,
    unknownRate,
    pDecisive,
    nDecisive,
    tpr,
    tnr,
    fpr,
    youdenJ,
    jCiLower,
    leniencyBias,
    tprCi,
    tnrCi,
  }
}

export type OrderSwapChoice = 'A' | 'B' | 'TIE' | 'UNKNOWN'

export interface OrderSwapPair {
  readonly id: string
  /** Blind judge preference when shown `(candidate A, candidate B)`. */
  readonly forward: string
  /** Blind judge preference when shown `(candidate B, candidate A)` in swapped order. */
  readonly swapped: string
}

export interface OrderSwapStats {
  readonly ok: boolean
  readonly verdict: string
  readonly total: number
  readonly decisive: number
  readonly consistent: number
  readonly inconsistent: number
  readonly unknownCount: number
  readonly unknownRate: number
  readonly inconsistencyRate: number
  readonly flippedIds: readonly string[]
  readonly reason?: string
}

function normalizeSwapChoice(raw: string): OrderSwapChoice {
  const token = raw.trim().toUpperCase()
  if (token === 'A' || token === 'B' || token === 'TIE') return token
  return 'UNKNOWN'
}

/**
 * Blind A/B order-swap position-bias gate: when candidate order is swapped `(A, B) -> (B, A)`,
 * an unbiased judge must invert `A <-> B` (or return `TIE` both times). Choosing the same slot
 * in both orders (e.g. `A` then `A`) proves position bias and fails closed.
 */
export function evaluateOrderSwapConsistency(
  pairs: readonly OrderSwapPair[],
  options: { readonly maxInconsistencyRate?: number; readonly maxUnknownRate?: number } = {},
): OrderSwapStats {
  const maxInconsistencyRate = options.maxInconsistencyRate ?? 0.10
  const maxUnknownRate = options.maxUnknownRate ?? 0.25
  if (
    !Number.isFinite(maxInconsistencyRate) || maxInconsistencyRate < 0 || maxInconsistencyRate > 1
    || !Number.isFinite(maxUnknownRate) || maxUnknownRate < 0 || maxUnknownRate > 1
  ) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      total: pairs.length,
      decisive: 0,
      consistent: 0,
      inconsistent: 0,
      unknownCount: 0,
      unknownRate: 1,
      inconsistencyRate: 1,
      flippedIds: [],
      reason: 'INVALID_ORDER_SWAP_THRESHOLD',
    }
  }
  if (pairs.length === 0) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      total: 0,
      decisive: 0,
      consistent: 0,
      inconsistent: 0,
      unknownCount: 0,
      unknownRate: 1,
      inconsistencyRate: 1,
      flippedIds: [],
      reason: 'EMPTY_ORDER_SWAP_SET',
    }
  }

  let consistent = 0
  let inconsistent = 0
  let unknownCount = 0
  const flippedIds: string[] = []
  for (const pair of pairs) {
    const fwd = normalizeSwapChoice(pair.forward)
    const rev = normalizeSwapChoice(pair.swapped)
    if (fwd === 'UNKNOWN' || rev === 'UNKNOWN') {
      unknownCount += 1
      continue
    }
    const isConsistent = (fwd === 'A' && rev === 'B') || (fwd === 'B' && rev === 'A') || (fwd === 'TIE' && rev === 'TIE')
    if (isConsistent) {
      consistent += 1
    } else {
      inconsistent += 1
      flippedIds.push(pair.id)
    }
  }
  const decisive = consistent + inconsistent
  const unknownRate = normZero(unknownCount / pairs.length)
  if (decisive === 0) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      total: pairs.length,
      decisive: 0,
      consistent: 0,
      inconsistent: 0,
      unknownCount,
      unknownRate,
      inconsistencyRate: 1,
      flippedIds,
      reason: 'NO_DECISIVE_ORDER_SWAP_PAIRS',
    }
  }
  const inconsistencyRate = normZero(inconsistent / decisive)
  if (unknownRate > maxUnknownRate + 1e-9) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      total: pairs.length,
      decisive,
      consistent,
      inconsistent,
      unknownCount,
      unknownRate,
      inconsistencyRate,
      flippedIds,
      reason: `ORDER_SWAP_TOO_MANY_UNKNOWNS:${unknownRate.toFixed(3)}`,
    }
  }
  if (inconsistencyRate > maxInconsistencyRate + 1e-9) {
    return {
      ok: false,
      verdict: JUDGE_VERDICT_REJECT,
      total: pairs.length,
      decisive,
      consistent,
      inconsistent,
      unknownCount,
      unknownRate,
      inconsistencyRate,
      flippedIds,
      reason: `POSITION_BIAS_INCONSISTENCY:${inconsistencyRate.toFixed(3)}`,
    }
  }
  return {
    ok: true,
    verdict: JUDGE_VERDICT_PASS,
    total: pairs.length,
    decisive,
    consistent,
    inconsistent,
    unknownCount,
    unknownRate,
    inconsistencyRate,
    flippedIds,
  }
}

export interface JudgeCalibrationResult {
  readonly verdict: string
  readonly status: string
  readonly blockingPrAllowed: false
  readonly reasons: string[]
  readonly candidateStats: CalibrationStats
  readonly baselineStats?: CalibrationStats
  readonly crossVersion?: {
    readonly deltaJ: number
    readonly deltaTpr: number
    readonly deltaTnr: number
    readonly deltaLeniency: number
  }
  readonly promptScan?: ReturnType<typeof scanJudgePromptBias>
  readonly familyCheck?: ReturnType<typeof assertCrossFamilyJudge>
  readonly orderSwap?: OrderSwapStats
  readonly lengthBias?: LengthBiasResult
}

/**
 * Evaluate an offline Judge calibration check (fail-closed `REJECT_FALLBACK_HUMAN_OR_CODE` on any statistical or rubric redline).
 * Always advisory-only (`blockingPrAllowed: false`).
 */
export function evaluateJudgeCalibration({
  candidate,
  baseline,
  targetModelId,
  judgeModelId,
  promptText,
  orderSwapPairs,
  lengthSamples,
  minYoudenJ = 0.60,
  minJCiLower = 0.35,
  maxUnknownRate = 0.25,
  maxOrderSwapInconsistency = 0.10,
  maxLengthGapRatio = 0.25,
  maxAxisCancellationDelta = 0.10,
  maxDeltaJDrop = 0.05,
  maxLeniencyShift = 0.10,
}: {
  readonly candidate: CalibrationCounts | readonly CalibrationSample[]
  readonly baseline?: CalibrationCounts | readonly CalibrationSample[]
  readonly targetModelId?: string
  readonly judgeModelId?: string
  readonly promptText?: string
  readonly orderSwapPairs?: readonly OrderSwapPair[]
  readonly lengthSamples?: readonly LengthBiasSample[]
  readonly minYoudenJ?: number
  readonly minJCiLower?: number
  readonly maxUnknownRate?: number
  readonly maxOrderSwapInconsistency?: number
  readonly maxLengthGapRatio?: number
  readonly maxAxisCancellationDelta?: number
  readonly maxDeltaJDrop?: number
  readonly maxLeniencyShift?: number
}): JudgeCalibrationResult {
  const reasons: string[] = []

  const promptScan = promptText !== undefined ? scanJudgePromptBias(promptText) : undefined
  if (promptScan && !promptScan.ok) {
    reasons.push(`PROMPT_PENALTY_BIAS:${promptScan.matches.join(',')}`)
  }

  const familyCheck = (targetModelId !== undefined && judgeModelId !== undefined)
    ? assertCrossFamilyJudge(targetModelId, judgeModelId)
    : undefined
  if (familyCheck && !familyCheck.ok) {
    reasons.push(familyCheck.reason ?? 'SAME_FAMILY_JUDGE')
  }

  const thresholdBounds: ReadonlyArray<readonly [string, number, number, number]> = [
    ['minYoudenJ', minYoudenJ, -1, 1],
    ['minJCiLower', minJCiLower, -1, 1],
    ['maxUnknownRate', maxUnknownRate, 0, 1],
    ['maxAxisCancellationDelta', maxAxisCancellationDelta, 0, 1],
    ['maxDeltaJDrop', maxDeltaJDrop, 0, 1],
    ['maxLeniencyShift', maxLeniencyShift, 0, 1],
  ]
  for (const [label, value, lo, hi] of thresholdBounds) {
    if (!Number.isFinite(value) || value < lo || value > hi) {
      reasons.push(`INVALID_CALIBRATION_THRESHOLD:${label}`)
    }
  }

  const candidateStats = computeCalibrationStats(candidate)
  if (!candidateStats.valid) {
    reasons.push(candidateStats.reason ?? 'EMPTY_POSITIVE_OR_NEGATIVE_CLASS')
  } else {
    if (candidateStats.unknownRate > maxUnknownRate + 1e-9) {
      reasons.push(`TOO_MANY_UNKNOWNS:${candidateStats.unknownRate.toFixed(3)}`)
    }
    if (candidateStats.youdenJ < minYoudenJ - 1e-9) {
      reasons.push(`LOW_YOUDEN_J:${candidateStats.youdenJ.toFixed(3)}`)
    }
    if (candidateStats.jCiLower < minJCiLower - 1e-9) {
      reasons.push(`LOW_YOUDEN_CI_LOWER:${candidateStats.jCiLower.toFixed(3)}`)
    }
  }

  let baselineStats: CalibrationStats | undefined
  let crossVersion: JudgeCalibrationResult['crossVersion']
  if (baseline !== undefined) {
    baselineStats = computeCalibrationStats(baseline)
    if (!baselineStats.valid) {
      reasons.push(`BASELINE_${baselineStats.reason ?? 'INVALID'}`)
    } else if (candidateStats.valid) {
      const deltaJ = candidateStats.youdenJ - baselineStats.youdenJ
      const deltaTpr = candidateStats.tpr - baselineStats.tpr
      const deltaTnr = candidateStats.tnr - baselineStats.tnr
      const deltaLeniency = candidateStats.leniencyBias - baselineStats.leniencyBias

      if (deltaJ < -maxDeltaJDrop - 1e-9) {
        reasons.push(`YOUDEN_J_REGRESSION:${deltaJ.toFixed(3)}`)
      }
      // Anti-cancellation guard: catches `ΔJ ≈ 0` hiding `+10pp TPR / -10pp TNR` (or vice versa) opposite drift.
      if (
        (Math.abs(deltaTpr) >= maxAxisCancellationDelta - 1e-9
          || Math.abs(deltaTnr) >= maxAxisCancellationDelta - 1e-9)
        && (deltaTpr * deltaTnr < 0 || Math.abs(deltaTpr - deltaTnr) >= 2 * maxAxisCancellationDelta - 1e-9)
      ) {
        reasons.push(`ANTI_CANCELLATION_AXIS_DRIFT:dTPR=${deltaTpr.toFixed(3)},dTNR=${deltaTnr.toFixed(3)},dJ=${deltaJ.toFixed(3)}`)
      }
      if (Math.abs(deltaLeniency) > maxLeniencyShift + 1e-9) {
        reasons.push(`LENIENCY_DRIFT:${deltaLeniency.toFixed(3)}`)
      }

      crossVersion = { deltaJ, deltaTpr, deltaTnr, deltaLeniency }
    }
  }

  const orderSwap = orderSwapPairs !== undefined
    ? evaluateOrderSwapConsistency(orderSwapPairs, { maxInconsistencyRate: maxOrderSwapInconsistency, maxUnknownRate })
    : undefined
  if (orderSwap && !orderSwap.ok) {
    reasons.push(orderSwap.reason ?? 'POSITION_BIAS_INCONSISTENCY')
  }

  const lengthBias = lengthSamples !== undefined
    ? evaluateLengthBias(lengthSamples, { maxLengthGapRatio })
    : undefined
  if (lengthBias && !lengthBias.ok) {
    reasons.push(lengthBias.reason ?? 'LENGTH_BIAS_DETECTED')
  }

  const verdict = reasons.length === 0 ? JUDGE_VERDICT_PASS : JUDGE_VERDICT_REJECT
  return {
    verdict,
    status: verdict,
    blockingPrAllowed: false,
    reasons,
    candidateStats,
    ...(baselineStats ? { baselineStats } : {}),
    ...(crossVersion ? { crossVersion } : {}),
    ...(promptScan ? { promptScan } : {}),
    ...(familyCheck ? { familyCheck } : {}),
    ...(orderSwap ? { orderSwap } : {}),
    ...(lengthBias ? { lengthBias } : {}),
  }
}
