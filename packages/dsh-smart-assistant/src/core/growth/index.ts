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
  composeSkillMarkdown,
  createGrowthProposalId,
  findSupersededKnowledgeFile,
  isSafeSkillTargetScope,
  lintSkillProposal,
  loadGrowthProposals,
  MAX_LEARNED_SKILL_LINES,
  MAX_SKILL_DESCRIPTION_CHARS,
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
  analyzeActivePruning,
  analyzeAntiPatternPatches,
  analyzeCrossMatterEscalation,
  detectCrossSeatAlignmentIssues,
  exportDesensitizedSkillsBundle,
  extractKnowledgeGapCandidates,
  runSleepSynthesis,
} from './sleep.ts'
export type {
  KnowledgeGapCandidate,
  SleepCorrectionSample,
  SleepExistingSkill,
} from './sleep.ts'
export {
  loadGrowthTelemetry,
  readGrowthTelemetry,
  recordGrowthHit,
  recordGrowthNegativeFeedback,
  recordKnowledgeGap,
  toggleGoldenDeliverable,
} from './telemetry.ts'
