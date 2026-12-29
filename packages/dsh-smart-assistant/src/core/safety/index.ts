/**
 * Curated public barrel of `src/core/safety`: result algebra, branded paths, safe parsing, atomic writes, and boundary FS/CAS.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/safety
 */
export {
  atomicWriteFileSync,
} from './atomic-write.ts'
export {
  ensureWorkspaceDirectory,
  openExistingBoundaryOrAbsent,
  openFileParentBoundary,
  openRealDirectoryBoundary,
  readJsonArrayWithHash,
  SafeBoundaryFs,
  statBoundaryPath,
  writeJsonCas,
} from './fs.ts'
export type {
  BoundaryWatcher,
} from './fs.ts'
export {
  isRecord,
  isUnknownArray,
} from './parse.ts'
export {
  asRelativePath,
  expandTildePath,
} from './paths.ts'
export {
  describeFailure,
  readValueOrAbsent,
  readValueOrUndefined,
} from './result.ts'
export type {
  ReadResult,
} from './result.ts'
