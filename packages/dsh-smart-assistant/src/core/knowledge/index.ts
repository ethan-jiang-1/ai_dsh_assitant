/**
 * Curated public barrel of `src/core/knowledge`: collection catalog, FTS5/lexical search index, and ingest target classification.
 *
 * Explicit curated exports only (zero wildcard re-exports).
 *
 * @module src/core/knowledge
 */
export {
  discoverKnowledgeDirectory,
  fileTrustForCollection,
  matchKnowledgeCollectionPath,
  normalizeSafeRelativeSubpath,
  resolveSeatKnowledgeCollections,
  validateKnowledgeCollection,
  validateSeatKnowledge,
  walkKnowledgeDirectoryTree,
} from './catalog.ts'
export {
  CabinetKnowledgeIndex,
  chunkDocumentLines,
  inspectKnowledgeDocumentReadability,
} from './index-engine.ts'
export {
  classifyIngestSourceKind,
  deriveIngestTrust,
  resolveKnowledgeIngestTarget,
  slugifyIngestSource,
} from './ingest-target.ts'
