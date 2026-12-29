/**
 * Curated public barrel of `src/core/brain`: seeding, topic recall, memory guard, commitments,
 * conflicts, consolidation, proposals, and snapshots.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/brain
 */
export {
  loadCommitments,
  parseCommitmentsMarkdown,
  recordCommitment,
  renderCommitmentsMarkdown,
  sanitizeCommitmentText,
  saveCommitments,
  transitionCommitment,
  updateCommitmentsMarkdown,
} from './commitments.ts'
export {
  applyConflictClaim,
  enqueueConflict,
  loadConflicts,
  resolveConflict,
  saveConflicts,
} from './conflicts.ts'
export {
  buildReflectionPrompt,
  parseAndApplyConsolidation,
} from './consolidate.ts'
export {
  checkMemoryCap,
  checkMemoryToolMutationSync,
} from './memory-guard.ts'
export {
  applyMemoryBullet,
  composeMemoryBullet,
  createMemoryProposal,
  findConflictingLine,
  findProposalForLine,
  findReplacementTargetLine,
  loadMemoryProposals,
  normalizeMemoryBullet,
  revertMemoryBullet,
  sanitizeProvenance,
  saveMemoryProposals,
  supersedePriorOptionalMemoryProposals,
  validateProvenanceSafety,
} from './proposals.ts'
export {
  extractLexicalSnippet,
  queryHasCjk,
  readAdvisorTopics,
  scoreLexicalText,
} from './recall.ts'
export {
  bootstrapCabinetHome,
  ensureDeskBoundaryMarker,
} from './seed.ts'
export {
  buildFrozenPromptSnapshot,
  DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE,
  PEER_ROUTING_CUE_MAX_CHARS,
} from './snapshot.ts'
export {
  DEEP_THINKING_TURN_GUIDANCE,
  formatMatterHandoffPrompt,
  formatTurnDelegateGuidance,
} from './snapshot-defaults.ts'
export type {
  CabinetSessionRole,
} from './snapshot.ts'
