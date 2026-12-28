/**
 * Public barrel of `src/core`: zero-DSH-dependency pure domain kernel.
 *
 * Runtime `src/` imports the curated domain barrels directly (`safety/`, `roster/`, `knowledge/`,
 * `growth/`, `brain/`, `dream/`, `ifc/`, `verify/`, `types.ts`). `cli.ts` is CLI-only (not imported
 * by runtime `src/`); this aggregator is kept as the test-compatibility surface and re-exports
 * only those curated domain barrels.
 *
 * Modules:
 * - `safety/`: SafeBoundaryFs, branded paths, atomic writes, 5-state ReadResult
 * - `roster/`: Declarative seats, cabinet.yaml schema/optimistic lock, safe clone, 6-step rotation
 * - `knowledge/`: Knowledge collection catalog and lazy node:sqlite FTS5 / JS fallback search index
 * - `growth/`: Growth proposals, sleep synthesis, telemetry
 * - `brain/`: Idempotent seeding, CJK 2-gram recall, write+edit guard, commitments, conflicts,
 *   consolidation, frozen prompt snapshot
 * - `dream/`: DREAM state schema, policy, deterministic clean/line-patch, and planner
 * - `ifc/`: Pure sync checkHardGuardSync, taint & cross-seat Lite-IFC, WriteApprover, tool policy, audit, calc
 * - `verify/`: Safe deliverable reader, arithmetic/memo/citations gates, source freshness, document extractor
 * - `cli.ts`: CLI-only portability, scaffolding, and prompt-preview helpers
 *
 * @module src/core
 */
export type * from './types.ts'

export * from './safety/index.ts'
export * from './roster/index.ts'
export * from './knowledge/index.ts'
export * from './growth/index.ts'
export * from './brain/index.ts'
export * from './dream/index.ts'
export * from './ifc/index.ts'
export * from './verify/index.ts'
export * from './cli.ts'
