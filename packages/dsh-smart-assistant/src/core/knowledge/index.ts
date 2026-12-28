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
  isSafeRelativeSubpath,
  matchKnowledgeCollectionPath,
  normalizeSafeRelativeSubpath,
  renderKnowledgeCatalog,
  resolveSeatKnowledgeCollections,
  validateKnowledgeCollection,
  validateSeatKnowledge,
  walkKnowledgeDirectoryTree,
} from './catalog.ts'
export {
  CABINET_KB_SQLITE_APPLICATION_ID,
  CABINET_KB_SQLITE_SCHEMA_VERSION,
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
