/**
 * Curated public barrel of `src/core/safety`: result algebra, branded paths, safe parsing, atomic writes, and boundary FS/CAS.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/safety
 */
export {
  atomicWriteFile,
  atomicWriteFileSync,
} from './atomic-write.ts'
export {
  assertLedgerWritableOrQuarantine,
  ensureWorkspaceDirectory,
  openExistingBoundaryOrAbsent,
  openFileParentBoundary,
  openRealDirectoryBoundary,
  readJsonArrayLedger,
  readJsonArrayWithHash,
  SafeBoundaryFs,
  statAbsolutePathNoFollow,
  statBoundaryPath,
  writeJsonCas,
} from './fs.ts'
export type {
  BoundaryWatcher,
} from './fs.ts'
export {
  extractFirstFencedJsonObject,
  isRecord,
  isUnknownArray,
  parseFencedJson,
  parseJson,
  parseYamlDocument,
} from './parse.ts'
export {
  asRelativePath,
  expandTildePath,
  underRoot,
} from './paths.ts'
export type {
  HomeRootPath,
  RelativePath,
  WorkspaceRootPath,
} from './paths.ts'
export {
  ABSENT,
  assertNever,
  corrupt,
  describeFailure,
  escaped,
  isOk,
  ok,
  readValueOrAbsent,
  readValueOrUndefined,
  unreadable,
} from './result.ts'
export type {
  ReadResult,
} from './result.ts'
