/**
 * Pure review criterion for decision memos: facts separated from assumptions, zero placeholders.
 *
 * @module cabinet-core/verify/decision-memo
 */
import type { ReviewCriterion } from './criteria.ts'

export const DECISION_MEMO_CRITERION_ID = 'decision-memo'
export const DECISION_MEMO_GATE = 'facts-and-placeholders' as const

export const DECISION_MEMO_CRITERION: ReviewCriterion = {
  id: DECISION_MEMO_CRITERION_ID,
  title: 'Decision memo',
  gate: DECISION_MEMO_GATE,
  guidelines: [
    'Structure: Facts, Assumptions, Options, Recommendation, Open questions. Keep the first two apart — a reader who cannot tell them apart cannot trust either.',
    '- Facts: what you verified, each with its source.',
    '- Assumptions: what you had to take as given, and what would change if it were false.',
    '- Options: at least two, with the cost and the risk of each.',
    '- Recommendation: one option, and the reason it beats the others.',
    'Do not leave placeholders: no TBD, TODO, "to be filled", X%, or bracketed notes to yourself. If a number is missing, state what it would take to get it and mark the option as blocked.',
    'Before reporting ready: name every file produced and ensure every number traces to a cited source or reproducible calculation.',
  ].join('\n'),
}
