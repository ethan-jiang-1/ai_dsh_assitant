/**
 * Derived local full-text knowledge index (`kb_search` pure core, P3b).
 *
 * Mirrors `@deepseek-ai/dsh-session-query-sqlite` (`openAt: 'first-search'`):
 * - Lazily imports Node 22 built-in `node:sqlite` (`DatabaseSync`) on first search — zero external
 *   npm dependencies, zero startup cost when unused.
 * - Uses `PRAGMA application_id` (`0x4341424B` = 'CABK') and `PRAGMA user_version` to protect
 *   unrelated databases and self-heal (delete & rebuild) if the derived cache is ever corrupted.
 * - Combines existing `extractDocumentText` (MD/TXT/CSV/JSON/YAML/DOCX/XLSX/PPTX/PDF) with
 *   `tokenizeLexical` (CJK 2-gram + ASCII words) so Chinese & English queries recall reliably
 *   through SQLite FTS5 `unicode61`, with a pure-JS lexical fallback if `node:sqlite` is absent.
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module cabinet-core/knowledge/index-engine
 */
import { existsSync, lstatSync, mkdirSync, openSync, closeSync, readdirSync, rmSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { tokenizeLexical } from '../brain/recall.ts'
import { extractDocumentText } from '../verify/document-reader.ts'
import { KNOWLEDGE_INDEX_FILE, type ResolvedKnowledgeCollection } from './catalog.ts'
import type { KnowledgeClassification, KnowledgeTrust } from '../roster/types.ts'

/** SQLite application id ('CABK') identifying disposable Cabinet KB derived caches. */
export const CABINET_KB_SQLITE_APPLICATION_ID = 0x4341424B
export const CABINET_KB_SQLITE_SCHEMA_VERSION = 1

const INDEXABLE_EXTS = new Set([
  '.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.jsonl', '.yml', '.yaml',
  '.docx', '.xlsx', '.pptx', '.pdf', '.html', '.htm', '.xml',
])

const MAX_FILES_PER_COLLECTION = 300
const MAX_LINES_PER_FILE = 1_500
const MAX_CHARS_PER_FILE = 120_000

export interface KnowledgeSearchHit {
  readonly collectionId: string
  readonly collectionTitle: string
  readonly relativePath: string
  readonly absolutePath: string
  readonly format: string
  readonly lineStart: number
  readonly lineEnd: number
  readonly snippet: string
  readonly score: number
  readonly classification: KnowledgeClassification
  readonly trust: KnowledgeTrust
}

export interface KnowledgeSearchRequest {
  readonly query: string
  readonly collections: readonly ResolvedKnowledgeCollection[]
  readonly collectionId?: string
  readonly limit?: number
  readonly maxSnippetChars?: number
}

export interface KnowledgeSearchResponse {
  readonly backend: 'sqlite-fts5' | 'lexical-fallback'
  readonly indexedFiles: number
  readonly hits: readonly KnowledgeSearchHit[]
}

interface DiscoveredFile {
  readonly collection: ResolvedKnowledgeCollection
  readonly absolutePath: string
  readonly relativePath: string
  readonly mtimeMs: number
  readonly size: number
}

function collectFilesForCollection(collection: ResolvedKnowledgeCollection): readonly DiscoveredFile[] {
  if (!existsSync(collection.rootPath)) return []
  const files: DiscoveredFile[] = []
  const walk = (dir: string, depth: number): void => {
    if (depth > 6 || files.length >= MAX_FILES_PER_COLLECTION) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return
    }
    for (const entry of entries) {
      if (files.length >= MAX_FILES_PER_COLLECTION) return
      if (entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      const st = lstatSync(full, { throwIfNoEntry: false })
      if (st === undefined || st.isSymbolicLink()) continue
      if (st.isDirectory()) {
        walk(full, depth + 1)
      } else if (st.isFile()) {
        if (entry.name === KNOWLEDGE_INDEX_FILE) continue
        if (!INDEXABLE_EXTS.has(extname(entry.name).toLowerCase())) continue
        files.push({
          collection,
          absolutePath: full,
          relativePath: relative(collection.rootPath, full).replaceAll('\\', '/'),
          mtimeMs: Math.floor(st.mtimeMs),
          size: st.size,
        })
      }
    }
  }
  walk(collection.rootPath, 0)
  return files
}

/** Build space-separated CJK 2-gram + ASCII token stream for FTS5 indexing/matching. */
function toFtsTokens(text: string): string {
  return tokenizeLexical(text).join(' ')
}

/** Build safe FTS5 MATCH query from user query terms (OR over quoted tokens). */
function buildFtsMatchQuery(query: string): string {
  const terms = tokenizeLexical(query).slice(0, 24)
  if (terms.length === 0) return ''
  return terms.map(t => `"${t.replaceAll('"', '')}"`).join(' OR ')
}

/** Find the best matching line window in extracted `L<n>: ...` text for precise citations. */
function locateBestSnippet(
  numberedContent: string,
  terms: readonly string[],
  maxSnippetChars: number,
): { readonly lineStart: number; readonly lineEnd: number; readonly snippet: string } {
  const lines = numberedContent.split(/\r?\n/)
  let bestIdx = 0
  let bestScore = -1
  for (let i = 0; i < lines.length; i += 1) {
    const lower = (lines[i] ?? '').toLowerCase()
    let score = 0
    for (const t of terms) {
      if (lower.includes(t)) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  const start = Math.max(0, bestIdx - 1)
  const end = Math.min(lines.length - 1, bestIdx + 2)
  const slice = lines.slice(start, end + 1)
  const parseLineNum = (line: string | undefined, fallback: number): number => {
    const m = /^L(\d+):/u.exec(line ?? '')
    return m !== null ? Number.parseInt(m[1]!, 10) : fallback
  }
  const lineStart = parseLineNum(slice[0], start + 1)
  const lineEnd = parseLineNum(slice[slice.length - 1], end + 1)
  const rawSnippet = slice.join('\n').trim()
  const chars = [...rawSnippet]
  const snippet = chars.length > maxSnippetChars
    ? `${chars.slice(0, maxSnippetChars).join('')}...`
    : rawSnippet
  return { lineStart, lineEnd, snippet }
}

function createOwnerOnlyFile(filePath: string): void {
  try {
    const fd = openSync(filePath, 'wx', 0o600)
    closeSync(fd)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
  }
}

function removeDbFiles(dbPath: string): void {
  if (dbPath === ':memory:') return
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      rmSync(`${dbPath}${suffix}`, { force: true })
    } catch {
      // Best-effort cleanup before rebuild
    }
  }
}

/**
 * Lazy-open disposable derived knowledge index backed by Node's built-in `node:sqlite` FTS5
 * (gracefully falling back to in-memory lexical scoring if `node:sqlite` is unavailable).
 */
export class CabinetKnowledgeIndex {
  readonly dbPath: string
  private db: DatabaseSync | undefined
  private sqliteUnavailable = false

  constructor(dbPath: string) {
    this.dbPath = dbPath === ':memory:' ? ':memory:' : resolve(dbPath)
  }

  private async openDb(): Promise<DatabaseSync | undefined> {
    if (this.db !== undefined) return this.db
    if (this.sqliteUnavailable) return undefined
    let DatabaseSyncCtor: typeof DatabaseSync
    try {
      const mod = await import('node:sqlite')
      DatabaseSyncCtor = mod.DatabaseSync
    } catch {
      this.sqliteUnavailable = true
      return undefined
    }

    const tryInit = (): DatabaseSync => {
      if (this.dbPath !== ':memory:') {
        mkdirSync(dirname(this.dbPath), { recursive: true, mode: 0o700 })
        createOwnerOnlyFile(this.dbPath)
      }
      const db = new DatabaseSyncCtor(this.dbPath)
      try {
        const appRow = db.prepare('PRAGMA application_id').get() as { application_id?: number } | undefined
        const verRow = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined
        const appId = appRow?.application_id ?? 0
        const ver = verRow?.user_version ?? 0
        const tables = (db.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*'",
        ).all() as Array<{ name: string }>).map(r => r.name)

        if (appId !== 0 && appId !== CABINET_KB_SQLITE_APPLICATION_ID) {
          throw new Error(`kb-index database at "${this.dbPath}" belongs to another application`)
        }
        if (appId === 0 && tables.length > 0) {
          throw new Error(`kb-index database at "${this.dbPath}" contains unrecognized tables`)
        }
        if (appId === CABINET_KB_SQLITE_APPLICATION_ID && ver !== CABINET_KB_SQLITE_SCHEMA_VERSION) {
          db.exec('DROP TABLE IF EXISTS kb_docs_fts')
          db.exec('DROP TABLE IF EXISTS kb_docs')
        }

        if (this.dbPath !== ':memory:') {
          db.exec('PRAGMA journal_mode = WAL')
        }
        db.exec(`PRAGMA application_id = ${CABINET_KB_SQLITE_APPLICATION_ID}`)
        db.exec(`PRAGMA user_version = ${CABINET_KB_SQLITE_SCHEMA_VERSION}`)
        db.exec(`
          CREATE TABLE IF NOT EXISTS kb_docs (
            doc_key TEXT PRIMARY KEY,
            collection_id TEXT NOT NULL,
            rel_path TEXT NOT NULL,
            abs_path TEXT NOT NULL,
            format TEXT NOT NULL,
            mtime_ms INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            numbered_text TEXT NOT NULL
          );
          CREATE VIRTUAL TABLE IF NOT EXISTS kb_docs_fts USING fts5(
            doc_key UNINDEXED,
            collection_id UNINDEXED,
            tokens,
            tokenize = 'unicode61'
          );
        `)
        return db
      } catch (err) {
        db.close()
        throw err
      }
    }

    try {
      this.db = tryInit()
      return this.db
    } catch {
      // Self-heal corrupted derived cache by deleting and rebuilding once
      if (this.dbPath !== ':memory:') {
        removeDbFiles(this.dbPath)
        try {
          this.db = tryInit()
          return this.db
        } catch {
          this.sqliteUnavailable = true
          return undefined
        }
      }
      this.sqliteUnavailable = true
      return undefined
    }
  }

  /** Sync discovered files for the target collections into SQLite (incremental by mtime/size). */
  private syncFiles(db: DatabaseSync, files: readonly DiscoveredFile[], collectionIds: ReadonlySet<string>): void {
    const existingStmt = db.prepare('SELECT doc_key, mtime_ms, size_bytes FROM kb_docs WHERE collection_id = ?')
    const deleteDocStmt = db.prepare('DELETE FROM kb_docs WHERE doc_key = ?')
    const deleteFtsStmt = db.prepare('DELETE FROM kb_docs_fts WHERE doc_key = ?')
    const upsertDocStmt = db.prepare(`
      INSERT OR REPLACE INTO kb_docs (doc_key, collection_id, rel_path, abs_path, format, mtime_ms, size_bytes, numbered_text)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertFtsStmt = db.prepare('INSERT INTO kb_docs_fts (doc_key, collection_id, tokens) VALUES (?, ?, ?)')

    const existing = new Map<string, { mtimeMs: number; size: number }>()
    for (const colId of collectionIds) {
      const rows = existingStmt.all(colId) as Array<{ doc_key: string; mtime_ms: number; size_bytes: number }>
      for (const r of rows) existing.set(r.doc_key, { mtimeMs: r.mtime_ms, size: r.size_bytes })
    }

    const currentKeys = new Set<string>()
    for (const file of files) {
      const key = `${file.collection.id}:${file.relativePath}`
      currentKeys.add(key)
      const prev = existing.get(key)
      if (prev !== undefined && prev.mtimeMs === file.mtimeMs && prev.size === file.size) {
        continue
      }
      const extracted = extractDocumentText(file.absolutePath, {
        startLine: 1,
        maxLines: MAX_LINES_PER_FILE,
        maxChars: MAX_CHARS_PER_FILE,
      })
      if (!extracted.ok || extracted.content.trim() === '') continue
      const tokens = toFtsTokens(`${file.relativePath} ${file.collection.title} ${extracted.content}`)
      deleteFtsStmt.run(key)
      upsertDocStmt.run(
        key,
        file.collection.id,
        file.relativePath,
        file.absolutePath,
        extracted.format,
        file.mtimeMs,
        file.size,
        extracted.content,
      )
      insertFtsStmt.run(key, file.collection.id, tokens)
    }

    // Prune deleted files within scanned collections
    for (const staleKey of existing.keys()) {
      if (!currentKeys.has(staleKey)) {
        deleteDocStmt.run(staleKey)
        deleteFtsStmt.run(staleKey)
      }
    }
  }

  /** Search permitted knowledge collections and return line/page-anchored hits with IFC metadata. */
  async search(request: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    const query = request.query.trim()
    const limit = Math.min(Math.max(request.limit ?? 8, 1), 20)
    const maxSnippetChars = Math.min(Math.max(request.maxSnippetChars ?? 360, 80), 1_200)
    const targetCollections = request.collectionId !== undefined && request.collectionId.trim() !== ''
      ? request.collections.filter(c => c.id === request.collectionId!.trim())
      : request.collections

    if (query === '' || targetCollections.length === 0) {
      return { backend: this.sqliteUnavailable ? 'lexical-fallback' : 'sqlite-fts5', indexedFiles: 0, hits: [] }
    }

    const terms = tokenizeLexical(query)
    if (terms.length === 0) {
      return { backend: this.sqliteUnavailable ? 'lexical-fallback' : 'sqlite-fts5', indexedFiles: 0, hits: [] }
    }

    const collectionById = new Map(targetCollections.map(c => [c.id, c]))
    const files: DiscoveredFile[] = []
    for (const col of targetCollections) {
      files.push(...collectFilesForCollection(col))
    }
    if (files.length === 0) {
      return { backend: this.sqliteUnavailable ? 'lexical-fallback' : 'sqlite-fts5', indexedFiles: 0, hits: [] }
    }

    const db = await this.openDb()
    if (db !== undefined) {
      try {
        this.syncFiles(db, files, new Set(collectionById.keys()))
        const ftsQuery = buildFtsMatchQuery(query)
        const placeholders = [...collectionById.keys()].map(() => '?').join(', ')
        const rows = db.prepare(`
          SELECT d.collection_id, d.rel_path, d.abs_path, d.format, d.numbered_text, bm25(kb_docs_fts) AS rank_score
          FROM kb_docs_fts
          JOIN kb_docs d ON d.doc_key = kb_docs_fts.doc_key
          WHERE kb_docs_fts MATCH ? AND d.collection_id IN (${placeholders})
          ORDER BY rank_score ASC
          LIMIT ?
        `).all(ftsQuery, ...collectionById.keys(), limit) as Array<{
          collection_id: string
          rel_path: string
          abs_path: string
          format: string
          numbered_text: string
          rank_score: number
        }>

        const hits: KnowledgeSearchHit[] = []
        for (const row of rows) {
          const col = collectionById.get(row.collection_id)
          if (col === undefined) continue
          const loc = locateBestSnippet(row.numbered_text, terms, maxSnippetChars)
          hits.push({
            collectionId: col.id,
            collectionTitle: col.title,
            relativePath: row.rel_path,
            absolutePath: row.abs_path,
            format: row.format,
            lineStart: loc.lineStart,
            lineEnd: loc.lineEnd,
            snippet: loc.snippet,
            score: Number.isFinite(row.rank_score) ? Number(Math.abs(row.rank_score).toFixed(4)) : 1,
            classification: col.classification,
            trust: col.trust,
          })
        }
        return { backend: 'sqlite-fts5', indexedFiles: files.length, hits }
      } catch {
        // Corrupted mid-query: close, reset, and fall back to lexical scan for this call
        this.close()
        removeDbFiles(this.dbPath)
      }
    }

    // Pure-JS lexical fallback (same CJK 2-gram tokenizer + extractDocumentText)
    const fallbackHits: KnowledgeSearchHit[] = []
    for (const file of files) {
      const extracted = extractDocumentText(file.absolutePath, {
        startLine: 1,
        maxLines: MAX_LINES_PER_FILE,
        maxChars: MAX_CHARS_PER_FILE,
      })
      if (!extracted.ok || extracted.content.trim() === '') continue
      const haystack = `${file.relativePath} ${extracted.content}`.toLowerCase()
      let score = 0
      for (const term of terms) {
        if (haystack.includes(term)) score += 1
      }
      if (score <= 0) continue
      const loc = locateBestSnippet(extracted.content, terms, maxSnippetChars)
      fallbackHits.push({
        collectionId: file.collection.id,
        collectionTitle: file.collection.title,
        relativePath: file.relativePath,
        absolutePath: file.absolutePath,
        format: extracted.format,
        lineStart: loc.lineStart,
        lineEnd: loc.lineEnd,
        snippet: loc.snippet,
        score,
        classification: file.collection.classification,
        trust: file.collection.trust,
      })
    }
    fallbackHits.sort((a, b) => b.score - a.score || a.relativePath.localeCompare(b.relativePath))
    return { backend: 'lexical-fallback', indexedFiles: files.length, hits: fallbackHits.slice(0, limit) }
  }

  /** Delete the derived SQLite cache on disk so the next search rebuilds cleanly. */
  rebuild(): void {
    this.close()
    removeDbFiles(this.dbPath)
  }

  /** Close the lazy SQLite handle (called on plugin fiber dispose). */
  close(): void {
    if (this.db !== undefined) {
      try {
        this.db.close()
      } catch {
        // ignore close errors during teardown
      }
      this.db = undefined
    }
  }
}
