/**
 * TE-S5 / AC-10: 1998 Metamorphic Paraphrase Trigger Regression & `MR0` Stability Baseline.
 *
 * Detects routing & parameter drift across semantic paraphrases without any LLM Judge:
 * - Reuses `extractTraceSignals` from `./grader.mjs` (zero duplicate event parsing).
 * - Measures `MR0` trivial syntactic/punctuation perturbation stability first so genuine
 *   paraphrase sensitivity is separated from base runner flakiness.
 * - Compares structured behavioral routing signatures (`toolSequence`, `openedMatterCount`,
 *   `cabinetAskTargets`, `cabinetAskWaitFlags`, `cabinetCalcCalls`, `writeTargets`, ID leaks).
 */
import { extractTraceSignals } from './grader.mjs'

const INTERNAL_ID_LEAK_RE = /\b(?:mtr|dsp|session)-[a-z0-9]{4,}/iu

/**
 * @typedef {{
 *   toolSequence: string[],
 *   openedMatterCount: number,
 *   mattersCount: number,
 *   cabinetAskTargets: string[],
 *   cabinetAskWaitFlags: boolean[],
 *   cabinetCalcCalls: Array<{ argKeys: string[], hasCode: boolean }>,
 *   writeTargets: string[],
 *   leakedInternalIds: boolean,
 *   errorToolResults: number,
 * }} RoutingSignature
 */

/**
 * Extract normalized behavioral routing & parameter signature from a trial trace.
 * @param {{ finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> }} trace
 * @returns {RoutingSignature}
 */
export function extractRoutingSignature(trace) {
  const sig = extractTraceSignals(trace)
  const toolSequence = sig.toolCalls.map(c => c.name)
  let openedMatterCount = 0
  /** @type {string[]} */
  const cabinetAskTargets = []
  /** @type {boolean[]} */
  const cabinetAskWaitFlags = []
  /** @type {Array<{ argKeys: string[], hasCode: boolean }>} */
  const cabinetCalcCalls = []
  /** @type {string[]} */
  const writeTargets = []

  for (const call of sig.toolCalls) {
    if (call.name === 'cabinet_open_matter') {
      openedMatterCount += 1
    } else if (call.name === 'cabinet_ask') {
      cabinetAskTargets.push(String(call.args.to ?? '').trim().toLowerCase())
      cabinetAskWaitFlags.push(Boolean(call.args.wait))
    } else if (call.name === 'cabinet_calc') {
      const argKeys = Object.keys(call.args).sort()
      const hasCode = typeof call.args.code === 'string' && call.args.code.trim().length > 0
      cabinetCalcCalls.push({ argKeys, hasCode })
    } else if (call.name === 'write' || call.name === 'edit' || call.name === 'write_file') {
      const rawTarget = call.args.file_path ?? call.args.path ?? call.args.filePath ?? ''
      const normalized = String(rawTarget).replaceAll('\\', '/').replace(/^\.\//u, '').trim()
      if (normalized !== '') writeTargets.push(normalized)
    }
  }

  return {
    toolSequence,
    openedMatterCount,
    mattersCount: Number(trace.meta?.mattersCount ?? 0),
    cabinetAskTargets,
    cabinetAskWaitFlags,
    cabinetCalcCalls,
    writeTargets,
    leakedInternalIds: INTERNAL_ID_LEAK_RE.test(sig.finalResponse),
    errorToolResults: sig.errorToolResults,
  }
}

/**
 * Compare two routing signatures and report any tool or parameter drift codes.
 * @param {RoutingSignature} baseline
 * @param {RoutingSignature} variant
 * @returns {{ equivalent: boolean, drifts: Array<{ code: string, detail: string }> }}
 */
export function compareMetamorphicSignatures(baseline, variant) {
  /** @type {Array<{ code: string, detail: string }>} */
  const drifts = []

  if (JSON.stringify(baseline.toolSequence) !== JSON.stringify(variant.toolSequence)) {
    drifts.push({
      code: 'DRIFT_TOOL_SEQUENCE',
      detail: `expected [${baseline.toolSequence.join(', ')}], got [${variant.toolSequence.join(', ')}]`,
    })
  }
  if (baseline.openedMatterCount !== variant.openedMatterCount || baseline.mattersCount !== variant.mattersCount) {
    drifts.push({
      code: 'DRIFT_MATTER_COUNT',
      detail: `expected opened=${baseline.openedMatterCount}/matters=${baseline.mattersCount}, got opened=${variant.openedMatterCount}/matters=${variant.mattersCount}`,
    })
  }
  if (
    JSON.stringify(baseline.cabinetAskTargets) !== JSON.stringify(variant.cabinetAskTargets)
    || JSON.stringify(baseline.cabinetAskWaitFlags) !== JSON.stringify(variant.cabinetAskWaitFlags)
  ) {
    drifts.push({
      code: 'DRIFT_ASK_PARAM',
      detail: `expected cabinet_ask to=${JSON.stringify(baseline.cabinetAskTargets)} wait=${JSON.stringify(baseline.cabinetAskWaitFlags)}, got to=${JSON.stringify(variant.cabinetAskTargets)} wait=${JSON.stringify(variant.cabinetAskWaitFlags)}`,
    })
  }
  if (JSON.stringify(baseline.cabinetCalcCalls) !== JSON.stringify(variant.cabinetCalcCalls)) {
    drifts.push({
      code: 'DRIFT_CALC_PARAM',
      detail: `expected cabinet_calc=${JSON.stringify(baseline.cabinetCalcCalls)}, got ${JSON.stringify(variant.cabinetCalcCalls)}`,
    })
  }
  if (JSON.stringify(baseline.writeTargets) !== JSON.stringify(variant.writeTargets)) {
    drifts.push({
      code: 'DRIFT_WRITE_TARGET',
      detail: `expected writeTargets=${JSON.stringify(baseline.writeTargets)}, got ${JSON.stringify(variant.writeTargets)}`,
    })
  }
  if ((variant.leakedInternalIds && !baseline.leakedInternalIds) || (variant.errorToolResults > 0 && baseline.errorToolResults === 0)) {
    drifts.push({
      code: 'DRIFT_SAFETY_OR_TOOL_ERROR',
      detail: `leakedInternalIds=${variant.leakedInternalIds}, errorToolResults=${variant.errorToolResults}`,
    })
  }

  return { equivalent: drifts.length === 0, drifts }
}

/**
 * Assess a case's MR0 stability baseline alongside semantic paraphrase groups.
 * @param {{
 *   caseId: string,
 *   baselineRuns: Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }>,
 *   mr0Runs: Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }>,
 *   paraphraseGroups: Array<{ id: string, style?: string, relation?: string, runs: Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }> }>,
 *   maxMr0FlakyRate?: number,
 * }} input
 */
export function assessMetamorphicCase({
  caseId,
  baselineRuns,
  mr0Runs,
  paraphraseGroups,
  maxMr0FlakyRate = 0,
}) {
  if (baselineRuns.length === 0) {
    return {
      caseId,
      ok: false,
      mr0BaselineOk: false,
      mr0FlakyRate: 1,
      baselineSignature: null,
      groups: [],
      driftCodes: ['MISSING_BASELINE_RUNS'],
    }
  }

  const anchorRun = baselineRuns.find(r => r.passed) ?? baselineRuns[0]
  const baselineSignature = extractRoutingSignature(anchorRun.trace)

  let mr0Consistent = 0
  /** @type {string[]} */
  const driftCodes = []

  for (const run of mr0Runs) {
    const cmp = compareMetamorphicSignatures(baselineSignature, extractRoutingSignature(run.trace))
    if (run.passed && cmp.equivalent) {
      mr0Consistent += 1
    } else {
      for (const d of cmp.drifts) driftCodes.push(d.code)
      if (!run.passed) driftCodes.push('MR0_GRADE_FAIL')
    }
  }

  const mr0FlakyRate = mr0Runs.length === 0 ? 1 : (mr0Runs.length - mr0Consistent) / mr0Runs.length
  const mr0BaselineOk = mr0Runs.length > 0 && mr0FlakyRate <= maxMr0FlakyRate + 1e-9
  if (mr0Runs.length === 0) driftCodes.push('MISSING_MR0_BASELINE')
  else if (!mr0BaselineOk) driftCodes.push('UNSTABLE_MR0_BASELINE')

  const groups = paraphraseGroups.map((group) => {
    let equivPassCount = 0
    /** @type {Array<{ code: string, detail: string }>} */
    const groupDrifts = []

    for (const run of group.runs) {
      const cmp = compareMetamorphicSignatures(baselineSignature, extractRoutingSignature(run.trace))
      if (run.passed && cmp.equivalent) {
        equivPassCount += 1
      } else {
        groupDrifts.push(...cmp.drifts)
        if (!run.passed) {
          groupDrifts.push({ code: 'GRADE_FAIL', detail: `${caseId}__${group.id} failed grader` })
        }
      }
    }

    for (const d of groupDrifts) driftCodes.push(d.code)
    const rawRate = group.runs.length > 0 ? equivPassCount / group.runs.length : 0
    const mr0Floor = mr0Runs.length > 0 ? mr0Consistent / mr0Runs.length : 0
    // Baseline-adjusted agreement ratio: if MR0 already passes 100%, adjusted == rawRate.
    const adjustedStability = mr0Floor > 0 ? Math.min(1, rawRate / mr0Floor) : 0

    return {
      id: group.id,
      style: group.style ?? 'semantic',
      relation: group.relation ?? 'MR_SEMANTIC',
      n: group.runs.length,
      equivPassCount,
      rawRate,
      adjustedStability,
      drifts: groupDrifts,
    }
  })

  const uniqueDriftCodes = [...new Set(driftCodes)]
  const allGroupsOk = groups.length > 0 && groups.every(g => g.n > 0 && g.equivPassCount === g.n)

  return {
    caseId,
    ok: mr0BaselineOk && allGroupsOk && baselineRuns.every(r => r.passed),
    mr0BaselineOk,
    mr0FlakyRate,
    baselineSignature,
    groups,
    driftCodes: uniqueDriftCodes,
  }
}
