/**
 * Pure review criterion for numeric and tabular deliverables: every figure backed by a replayable
 * calculation and reconciled totals.
 *
 * @module cabinet-core/verify/data-workspace-ops
 */
import type { ReviewCriterion } from './criteria.ts'

export const DATA_OPS_CRITERION_ID = 'data-workspace-ops'
export const DATA_OPS_GATE = 'arithmetic-verified' as const

export const DATA_OPS_CRITERION: ReviewCriterion = {
  id: DATA_OPS_CRITERION_ID,
  title: 'Data and table operations',
  gate: DATA_OPS_GATE,
  guidelines: [
    'Do not calculate operational numbers in your head.',
    '- Back every figure with a reproducible calculation or shipped script reading the source input.',
    '- Record for each figure: the calculation/script, the input file, and the output line.',
    '- Check column sums and reconciliations explicitly; report count and sum.',
    '- If an input is missing or two inputs disagree, stop and report the discrepancy.',
    '- Preserve source precision; never round silently or invent decimal places.',
  ].join('\n'),
}
