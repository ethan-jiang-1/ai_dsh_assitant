/**
 * Curated CLI-only barrel of `src/core`: prompt preview, seat portability, pack upgrade planning, and scaffolding.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/cli
 */
export {
  buildPromptPreviewReport,
  formatPromptPreviewReport,
} from './roster/pack.ts'
export {
  exportSeatPackage,
  formatPackUpgradePlan,
  importSeatPackage,
  planPackUpgrade,
} from './roster/portability.ts'
export {
  scaffoldPackDirectory,
  scaffoldSeatFiles,
} from './roster/scaffold.ts'
