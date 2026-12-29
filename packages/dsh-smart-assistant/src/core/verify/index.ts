/**
 * Curated public barrel of `src/core/verify`: deliverable reader, arithmetic/memo/citation/link gates,
 * freshness, document extraction, and criteria.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/verify
 */
export {
  arithmeticClean,
  checkArithmetic,
  classifyScript,
} from './arithmetic-gate.ts'
export {
  checkCitations,
  citationsFromRecord,
  parseCitationLocator,
  resolveCitationWorkspacePath,
  resolveCitationWorkspacePaths,
} from './citations.ts'
export {
  DATA_OPS_CRITERION,
} from './data-workspace-ops.ts'
export {
  DECISION_MEMO_CRITERION,
} from './decision-memo.ts'
export {
  extractDocumentLines,
  extractDocumentText,
  formatDocumentLineWindow,
  inflateWithinBudget,
  isBinaryDocumentExtension,
} from './document-reader.ts'
export {
  checkSourceFreshness,
  snapshotSourceFiles,
} from './freshness.ts'
export type {
  SourceFingerprint,
} from './freshness.ts'
export {
  classifyVerifyHeading,
  MEMO_SECTION_ALIASES,
} from './headings.ts'
export type {
  VerifyHeadingClassification,
} from './headings.ts'
export {
  checkRelativeLinks,
  checkSequenceContinuity,
} from './links.ts'
export {
  extractMarkdownLinks,
  maskMultilineInlineCodeSpans,
  scanMarkdownLines,
} from './markdown-scan.ts'
export {
  checkDecisionMemo,
  MEMO_SECTIONS,
  missingMemoSectionMessage,
} from './memo-gate.ts'
export {
  DELIVERABLES_ROOT,
  extractLocalCitations,
  inspectDeliverableDrafts,
  readCitedSource,
  readDeliverableBundle,
  readDeliverableFile,
  readDeliverableFileExact,
} from './reader.ts'
export {
  RESEARCH_SYNTHESIS_CRITERION,
} from './research-synthesis.ts'
export {
  assessSeatVerification,
  crossCheckDeclaredNumbers,
  documentPrintsNumber,
  extractDocumentNumbers,
  formatVerifiedNumber,
  numbersMatchWithinTolerance,
} from './verification-trust.ts'
export type {
  DeclaredNumber,
  VerificationTrust,
} from './verification-trust.ts'
export type {
  DeliverableVerificationContext,
  DeliverableVerificationOutcome,
  DeliverableVerifier,
} from './verifier.ts'
