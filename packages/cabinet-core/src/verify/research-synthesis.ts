/**
 * Pure review criterion for evidence-backed synthesis over local files and web sources.
 *
 * @module cabinet-core/verify/research-synthesis
 */
import type { ReviewCriterion } from './criteria.ts'

export const RESEARCH_SYNTHESIS_CRITERION_ID = 'research-synthesis'
export const RESEARCH_SYNTHESIS_GATE = 'citations-resolvable' as const

export const RESEARCH_SYNTHESIS_CRITERION: ReviewCriterion = {
  id: RESEARCH_SYNTHESIS_CRITERION_ID,
  title: 'Research and synthesis',
  gate: RESEARCH_SYNTHESIS_GATE,
  guidelines: [
    'Work from evidence, not from memory.',
    '- List the questions the delivery must answer and the material available for each.',
    '- Read local material first; prefer primary sources over secondary summaries.',
    '- Every factual claim carries a citation: a workspace-relative path or an opened URL.',
    '- Separate what sources state from what you infer; keep disagreements visible with dates.',
    '- When material does not answer a question, write "not found" and what was searched.',
    '- Include a README.md with Questions and assumptions, Evidence, Outputs, and Open items and status.',
  ].join('\n'),
}
