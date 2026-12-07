/**
 * Barrel of the 16 V2 mechanical gate cores (every exported function is enforced as invoked by
 * `gateWiringProblems` in `checks/verify/run.mjs`).
 */
export {
  corePurityAndSeatHardcodingProblems,
  dshCrossVersionGuardrailProblems,
  functionPluginExportShapeProblems,
  sidebarPreservationProblems,
  presetIsolationProblems,
  protocolConstantSyncProblems,
  clientAntiPatternProblems,
  privateMockRegressionProblems,
  hostFsGatewayProblems,
  topLevelAwaitProblems,
  pluginEntryExtraExportProblems,
  unknownCastRatchetProblems,
  clientDomainGraphProblems,
} from '../gates/architecture-boundary.mjs'
export {
  pinProblems,
  tagVersionProblems,
  dependencyPoseProblems,
} from '../gates/vendor-release.mjs'
export {
  packageBuildFreshnessProblems,
  clientScriptSafetyProblems,
  clientBudgetNotice,
} from '../gates/build-freshness.mjs'
export {
  importResolutionProblems,
  runtimeTsconfigProblems,
  gateWiringProblems,
  languageDisciplineProblems,
  exportJsdocProblems,
} from '../gates/resolution.mjs'
export {
  compositionHygieneProblems,
  blueprintPackIntegrityProblems,
  clientSlotTargetProblems,
  clientStyleTokenProblems,
} from '../gates/composition.mjs'
export {
  dshHomeInheritanceProblems,
  scratchPathProblems,
  machineLocalPathProblems,
} from '../gates/safety-isolation.mjs'
export {
  commitSafetyProblems,
  trackedContentProblems,
} from '../gates/commit-safety.mjs'
export {
  selfContainmentProblems,
  builtEsmExportProblems,
  publishedClosureProblems,
  nodeNextTypesProblems,
} from '../gates/self-containment.mjs'
export {
  docsLinksAndPathsProblems,
  docsBacklogLinkProblems,
  backlogConsistencyProblems,
  skillsHomeProblems,
} from '../gates/docs-collab.mjs'
export {
  noteTreeProblems,
  noteFormatProblems,
  noteBodyProblems,
  noteOwnerProblems,
  adrDiscoveryGuardProblems,
  liveNotePointerProblems,
  noteArchiveProblems,
} from '../gates/notes.mjs'
