/**
 * Curated public barrel of `src/core/growth`: growth proposals, lifecycle actions, sleep synthesis, and telemetry.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/growth
 */
export {
  allowedGrowthActions,
  applyFailureModePatch,
  applyRuleProposalOnDisk,
  applySkillProposalOnDisk,
  createGrowthProposalId,
  findSupersededKnowledgeFile,
  isSafeSkillTargetScope,
  lintSkillProposal,
  loadGrowthProposals,
  pruneLearnedSkillOnDisk,
  resolveContainedSkillFilePath,
  resolveSkillProposalRelPath,
  revertRuleProposalOnDisk,
  revertSkillProposalOnDisk,
  saveGrowthProposals,
  selectActiveGrowthProposals,
  slugifySkillName,
  supersedePriorOptionalGrowthProposals,
  toGrowthProposalViews,
} from './proposals.ts'
export {
  exportDesensitizedSkillsBundle,
  extractKnowledgeGapCandidates,
  runSleepSynthesis,
} from './sleep.ts'
export type {
  KnowledgeGapCandidate,
  SleepCorrectionSample,
} from './sleep.ts'
export {
  loadGrowthTelemetry,
  recordGrowthHit,
  recordGrowthNegativeFeedback,
  recordKnowledgeGap,
  toggleGoldenDeliverable,
} from './telemetry.ts'
