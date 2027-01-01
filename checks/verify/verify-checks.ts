/**
 * Barrel of the 16 V2 mechanical gate cores (every exported function is enforced as invoked by
 * `gateWiringProblems` in `checks/verify/run.ts`).
 */
export {
  corePurityAndSeatHardcodingProblems,
  coreBarrelAccessProblems,
  dshCrossVersionGuardrailProblems,
  functionPluginExportShapeProblems,
  sidebarPreservationProblems,
  presetIsolationProblems,
  protocolConstantSyncProblems,
  clientAntiPatternProblems,
  privateMockRegressionProblems,
  hostFsGatewayProblems,
  rawFsImportRatchetProblems,
  failOpenCollapseRatchetProblems,
  topLevelAwaitProblems,
  pluginEntryExtraExportProblems,
  unknownCastRatchetProblems,
  asNeverCastRatchetProblems,
  deprecatedSuppressionProblems,
  clientDomainGraphProblems,
  contractMirrorProblems,
  CONTRACT_MIRROR_UPSTREAM,
} from '../gates/architecture-boundary.ts'
export { failOpenExemptionAllowlistProblems } from '../gates/fail-open-allowlist.ts'
export {
  pinProblems,
  tagVersionProblems,
  dependencyPoseProblems,
} from '../gates/vendor-release.ts'
export {
  packageBuildFreshnessProblems,
  clientScriptSafetyProblems,
} from '../gates/build-freshness.ts'
export {
  importResolutionProblems,
  runtimeTsconfigProblems,
  nodeRuntimeProblems,
  gateWiringProblems,
  languageDisciplineProblems,
  exportJsdocProblems,
} from '../gates/resolution.ts'
export {
  compositionHygieneProblems,
  blueprintPackIntegrityProblems,
  clientSlotTargetProblems,
  clientStyleTokenProblems,
  powerUserOverlaySafetyProblems,
  customizationAtlasFreshnessProblems,
} from '../gates/composition.ts'
export {
  dshHomeInheritanceProblems,
  scratchPathProblems,
  machineLocalPathProblems,
} from '../gates/safety-isolation.ts'
export {
  commitSafetyProblems,
  trackedContentProblems,
  rootLayoutProblems,
} from '../gates/commit-safety.ts'
export {
  selfContainmentProblems,
  builtEsmExportProblems,
  publishedClosureProblems,
  nodeNextTypesProblems,
} from '../gates/self-containment.ts'
export {
  docsLinksAndPathsProblems,
  docsBacklogLinkProblems,
  backlogConsistencyProblems,
  skillsHomeProblems,
} from '../gates/docs-collab.ts'
export {
  noteTreeProblems,
  noteFormatProblems,
  noteBodyProblems,
  noteOwnerProblems,
  adrDiscoveryGuardProblems,
  liveNotePointerProblems,
  noteArchiveProblems,
} from '../gates/notes.ts'
