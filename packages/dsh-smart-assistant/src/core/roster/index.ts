/**
 * Curated public barrel of `src/core/roster`: manifest schema, seats, capabilities, packs, routines, dispatches, matters, and rotation.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/roster
 */
export {
  effectiveCapabilityRotationSignature,
  effectiveToolSetForSeat,
  parseSkillFrontmatterMeta,
  resolveEffectiveCapabilities,
  resolveSkillMetadataFile,
  resolveSupportedReasoningEffort,
  restrictableNativeToolsForPreset,
  scanSkillDirectoryEntries,
  SKILL_NAME_RE,
  UNIVERSAL_BASELINE_SKILLS,
  validateSeatCapabilities,
  validateSeatSkillsAgainstCatalog,
} from './capabilities.ts'
export type {
  SkillRootKind,
} from './capabilities.ts'
export {
  classifyDeliverableText,
  classifyDeliverableTexts,
  collectDeliverableDirsForToolCall,
  isDeliverableClosedOrVoid,
  toDeskDeliverableDir,
} from './deliverable-contract.ts'
export {
  appendDispatchStep,
  CABINET_DISPATCHES_FILE,
  loadDispatchRecords,
  markInterruptedDispatchesOnBoot,
  parseDispatchRecordsArray,
  saveDispatchRecords,
  trimDispatchRecords,
} from './dispatches.ts'
export {
  applyDispatchMilestone,
  applyVerificationOutcomeToDispatch,
  cleanupDispatchTrackingInKernel,
  commitSettlementFlushOutcome,
  computeMatterStatusFromDispatches,
  createDispatchKernelState,
  planDismissDispatch,
  planInterruptOpenDispatchesForMatter,
  planSettlementFlushPreCheck,
  rehydrateDispatchKernelState,
  settleDispatchInKernel,
  TERMINAL_DISPATCH_STATUSES,
  transitionDispatchApprovalDecided,
  transitionDispatchResumeAfterInteraction,
  transitionDispatchWaitingApproval,
} from './dispatch-state-kernel.ts'
export type {
  DispatchKernelState,
  PendingSettlementEntry,
} from './dispatch-state-kernel.ts'
export {
  validateRecommendedIntegrations,
} from './integrations.ts'
export {
  applyAnswerPendingRollback,
  applyRollbackSpecialistChild,
  computeArchiveMatterTransition,
  computeMatterReconcileTransition,
  computeMatterSyncFromDispatch,
  computeMatterTurnEnd,
  computeReopenMatterTransition,
  normalizeMatterTitleKey,
  planAnswerMatterPendingItems,
  planOpenMatterGate,
  planWorkspaceArchiveSync,
} from './matter-state-kernel.ts'
export {
  doesSeatUpdateRequireBlankSession,
  parseAuthorizedDirsInput,
  planCloneSeatTransaction,
  planCreateSeatTransaction,
  planNewSeatManifestRollback,
  planRestoreSeatSpec,
  planToggleSeatDisabledTransaction,
  planUpdateSeatTransaction,
  validateCloneSeatInput,
} from './seat-state-kernel.ts'
export type {
  CloneSeatPlanInput,
  CreateSeatPlanInput,
  PlannedNewSeatTransaction,
  SeatKernelFailure,
  UpdateSeatPlanInput,
} from './seat-state-kernel.ts'
export {
  extractPendingItems,
  findMatterById,
  findMatterBySessionId,
  findSeatBindingInMatters,
  isActiveMatter,
  isMatterWithinContinuationWindow,
  isSubstantiveSummary,
  loadMatters,
  MATTERS_RELATIVE_PATH,
  MAX_MATTERS,
  mergePendingItems,
  parseMattersArray,
  resolveDeliveredStatus,
  saveMatters,
  summarizeDeliverableConclusion,
  summarizeMatterReply,
  trimMatterRecords,
  upsertMatter,
} from './matters.ts'
export {
  classifyBlueprintPackPath,
  compilePackDirectory,
  extractPresetPersonaPrefix,
  formatCabinetInspection,
  inspectCabinetWorkspace,
  loadEffectiveCabinetManifest,
  loadHomePackManifest,
  PACK_LOCK_FILE,
  PACK_MANIFEST_FILE,
  parseAndValidatePackManifest,
  parseAndValidateSeatYaml,
  resolveBlueprintPackLocation,
  SEAT_MANIFEST_FILE,
  serializeSeatYaml,
  writeSeatYaml,
} from './pack.ts'
export type {
  PackOrganizationSpec,
} from './pack.ts'
export {
  executeDeskRelocation,
  executeSeatRotation,
  toScheduleCreatePayload,
} from './rotation.ts'
export type {
  RotationPorts,
  ScheduleRecordInput,
  SeatRotationOutcome,
} from './rotation.ts'
export {
  findRoutineByQuery,
  loadRoutines,
  parseRoutineSpec,
  routineScheduleMatchesSpec,
  saveRoutines,
  toRoutineSchedulePayload,
} from './routines.ts'
export {
  DISPATCH_RESULT_SOURCE_KIND,
  MEMORY_NOTICE_SOURCE_KIND,
  TURN_INITIATING_SOURCE_KINDS,
} from './sources.ts'
export {
  cloneSeatSafe,
  loadCabinetManifest,
  resolvePrimarySeat,
  RevisionConflictError,
  saveCabinetManifest,
  SEAT_ID_RE,
  validateCabinetManifest,
  validateDeskDir,
  validateSeatEntry,
} from './store.ts'
export {
  CABINET_PRESET_IDS,
  CLEARANCE_LEVELS,
  isCabinetPreset,
} from './types.ts'
export type {
  AuthorizedDir,
  CabinetManifest,
  CabinetPresetId,
  ClearanceLevel,
  KnowledgeClassification,
  KnowledgeCollectionSpec,
  KnowledgeTrust,
  RecommendedIntegrationSpec,
  SeatCapabilitiesSpec,
  SeatReasoningEffort,
  SeatRoutingContract,
  SeatSpec,
} from './types.ts'
