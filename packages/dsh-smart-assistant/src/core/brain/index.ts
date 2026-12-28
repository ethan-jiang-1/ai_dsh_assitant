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
  UNTRUSTED_MAX_IMPORTANCE,
} from './consolidate.ts'
export {
  checkMemoryCap,
  checkMemoryToolMutationSync,
  MEMORY_MAX_BYTES,
  MEMORY_MAX_LINES,
  memoryCapacityWarning,
} from './memory-guard.ts'
export {
  applyMemoryBullet,
  composeMemoryBullet,
  createMemoryProposal,
  findConflictingLine,
  findProposalForLine,
  findReplacementTargetLine,
  hasUntrustedUrl,
  loadMemoryProposals,
  normalizeMemoryBullet,
  revertMemoryBullet,
  sanitizeProvenance,
  saveMemoryProposals,
  supersedePriorOptionalMemoryProposals,
  validateMemoryTextSafety,
  validateProvenanceSafety,
} from './proposals.ts'
export {
  extractLexicalSnippet,
  queryHasCjk,
  readAdvisorTopics,
  recallTopics,
  renderTopicRecall,
  scoreLexicalText,
  tokenizeLexical,
  tokenizeLexicalStream,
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
export type {
  CabinetSessionRole,
} from './snapshot.ts'
