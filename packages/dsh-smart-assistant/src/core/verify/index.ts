/**
 * Curated public barrel of `src/core/verify`: deliverable reader, arithmetic/memo/citation/link gates,
 * freshness, document extraction, and criteria.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/verify
 */
export {
  checkArithmetic,
  classifyScript,
} from './arithmetic-gate.ts'
export {
  checkCitations,
  citationsFromRecord,
  parseCitationLocator,
  resolveCitationWorkspacePaths,
} from './citations.ts'
export {
  extractDocumentLines,
  extractDocumentText,
  formatDocumentLineWindow,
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
  checkRelativeLinks,
  checkSequenceContinuity,
} from './links.ts'
export {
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
  readCitedSource,
  readDeliverableBundle,
  readDeliverableFile,
  readDeliverableFileExact,
} from './reader.ts'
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
