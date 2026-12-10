/**
 * Pure deliverable review criteria decoupled from any specific runtime or seat taxonomy.
 *
 * @module cabinet-core/verify/criteria
 */

/** A deterministic deliverable quality gate identifier. */
export type VerificationGateId =
  | 'citations-resolvable'
  | 'facts-and-placeholders'
  | 'arithmetic-verified'

/** Pure review standard associating a deliverable discipline with its deterministic gate. */
export interface ReviewCriterion {
  readonly id: string
  readonly title: string
  readonly gate: VerificationGateId
  readonly guidelines: string
}
