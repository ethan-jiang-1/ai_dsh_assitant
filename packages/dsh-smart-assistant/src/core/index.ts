/**
 * Public barrel of `src/core`: zero-DSH-dependency pure domain kernel.
 *
 * Modules:
 * - `safety/`: SafeBoundaryFs, branded paths, atomic writes, 5-state ReadResult
 * - `roster/`: Declarative seats, cabinet.yaml schema/optimistic lock, safe clone, 6-step rotation
 * - `knowledge/`: First-class knowledge collection catalog (L0 summaries) and lazy node:sqlite FTS5 / JS fallback search index
 * - `brain/`: Idempotent seeding, CJK 2-gram recall, 200-line write+edit guard, commitments, conflicts,
 *   consolidation, frozen prompt snapshot
 * - `ifc/`: Pure sync checkHardGuardSync, taint & cross-seat Lite-IFC, 5-condition WriteApprover, turn write budget, audit, offline calc
 * - `verify/`: Safe deliverable reader, arithmetic/memo/citations gates, source freshness, read-only document extractor
 *
 * @module src/core
 */
export type * from './types.ts'

export * from './safety/result.ts'
export * from './safety/paths.ts'
export * from './safety/parse.ts'
export * from './safety/atomic-write.ts'
export * from './safety/fs.ts'

export * from './roster/types.ts'
export * from './roster/integrations.ts'
export * from './roster/sources.ts'
export * from './roster/store.ts'
export * from './roster/capabilities.ts'
export * from './roster/pack.ts'
export * from './roster/scaffold.ts'
export * from './roster/portability.ts'
export * from './roster/rotation.ts'
export * from './roster/dispatches.ts'
export * from './roster/routines.ts'
export * from './roster/matters.ts'
export * from './roster/deliverable-contract.ts'

export * from './knowledge/catalog.ts'
export * from './knowledge/index-engine.ts'
export * from './knowledge/ingest-target.ts'

export * from './growth/proposals.ts'
export * from './growth/telemetry.ts'
export * from './growth/sleep.ts'

export * from './brain/seed.ts'
export * from './brain/recall.ts'
export * from './brain/memory-guard.ts'
export * from './brain/commitments.ts'
export * from './brain/conflicts.ts'
export * from './brain/consolidate.ts'
export * from './brain/proposals.ts'
export * from './brain/snapshot.ts'

export * from './dream/schema.ts'
export * from './dream/policy.ts'
export * from './dream/clean-and-patch.ts'
export * from './dream/plan.ts'

export * from './ifc/paths.ts'
export * from './ifc/ssrf.ts'
export * from './ifc/tool-catalog.ts'
export * from './ifc/tool-policy.ts'
export * from './ifc/tool-policy-store.ts'
export * from './ifc/guard.ts'
export * from './ifc/taint.ts'
export * from './ifc/write-approver.ts'
export * from './ifc/budget.ts'
export * from './ifc/audit.ts'
export * from './ifc/calc.ts'
export * from './ifc/circuit-breaker.ts'

export * from './verify/criteria.ts'
export * from './verify/verifier.ts'
export * from './verify/reader.ts'
export * from './verify/links.ts'
export * from './verify/arithmetic-gate.ts'
export * from './verify/verification-trust.ts'
export * from './verify/citations.ts'
export * from './verify/memo-gate.ts'
export * from './verify/decision-memo.ts'
export * from './verify/research-synthesis.ts'
export * from './verify/data-workspace-ops.ts'
export * from './verify/freshness.ts'
export * from './verify/document-reader.ts'
export * from './verify/markdown-scan.ts'
