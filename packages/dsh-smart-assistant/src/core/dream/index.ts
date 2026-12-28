/**
 * Curated public barrel of `src/core/dream`: DREAM state schema, retention policy, deterministic
 * clean/line-patch, and reconciliation planner.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/dream
 */
export {
  applyInverseLinePatch,
  applyMemoryOperation,
  computeDeterministicLosslessClean,
  computeLinePatch,
  isKnownSeedPlaceholderLine,
} from './clean-and-patch.ts'
export {
  buildDreamReconciliationPrompt,
  computeDreamOpKey,
  validateDreamModelOutput,
} from './plan.ts'
export {
  computeDreamSourceFingerprint,
  computeMemoryPromptBudget,
  evaluateDreamDue,
} from './policy.ts'
export {
  addDreamSuppression,
  appendDreamJournal,
  deleteDreamStaging,
  DREAM_MAX_OPTIONAL_GROWTH,
  listDreamRuns,
  listMemoryApplies,
  loadDreamRun,
  loadDreamStaging,
  loadDreamState,
  loadDreamSuppressions,
  loadMemoryApply,
  pruneDreamRetention,
  quarantineCorruptDreamState,
  readDreamJournal,
  readDreamSnapshot,
  rebuildDreamStateFromDisk,
  saveDreamRun,
  saveDreamStaging,
  saveDreamState,
  saveDreamSuppressions,
  saveMemoryApply,
  sha256TextHex,
  SHARED_DREAM_PRESSURE_CHARS,
  SHARED_PROMPT_BUDGET_CHARS,
  USER_DREAM_PRESSURE_CHARS,
  USER_PROMPT_BUDGET_CHARS,
  writeDreamSnapshot,
} from './schema.ts'
export type {
  DreamStagingPlan,
  StagedDreamAutoClean,
} from './schema.ts'
