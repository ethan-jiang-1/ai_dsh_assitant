/**
 * Derived local full-text knowledge index (`kb_search` pure core, P3b / V6 Slice 1 / BUG-443).
 *
 * Mirrors `@deepseek-ai/dsh-session-query-sqlite` (`openAt: 'first-search'`):
 * - Lazily imports Node 24 built-in `node:sqlite` (`DatabaseSync`) on first search — zero external
 *   npm dependencies, zero startup cost when unused.
 * - Uses `PRAGMA application_id` (`0x4341424B` = 'CABK') and `PRAGMA user_version` (`5`) to protect
 *   unrelated databases and auto-rebuild on schema upgrade or corruption.
 * - Extracts full logical lines via `extractDocumentLines` (no 1,000-line / 64 KB preview clamp),
 *   detects unextractable PDFs honestly (`extractable: false`), builds deterministic 0-token L1
 *   section chunks with breadcrumb `sectionPath`, and feeds TF-preserving `tokenizeLexicalStream`
 *   tokens into SQLite FTS5 `unicode61` (with an equivalent TF-weighted pure-JS fallback).
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/knowledge/index-engine
 */
import { createHash } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { tokenizeLexical, tokenizeLexicalStream } from '../brain/recall.ts'
import { isInsideDir } from '../ifc/paths.ts'
import {
  SafeBoundaryFs,
  ensureWorkspaceDirectory,
  openFileParentBoundary,
  statAbsolutePathNoFollow,
} from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { describeFailure } from '../safety/result.ts'
import { extractDocumentLines, type DocumentLinesResult } from '../verify/document-reader.ts'
import { fileTrustForCollection, walkKnowledgeDirectoryTree, type ResolvedKnowledgeCollection } from './catalog.ts'
import type { KnowledgeSearchHit } from '../types.ts'

export type { KnowledgeSearchHit } from '../types.ts'

/** SQLite application id ('CABK') identifying disposable Cabinet KB derived caches. */
export const CABINET_KB_SQLITE_APPLICATION_ID = 0x4341424B
export const CABINET_KB_SQLITE_SCHEMA_VERSION = 5

const MAX_HASH_BYTES = 16 * 1024 * 1024

function hashFileBoundedSync(filePath: string): string | undefined {
  try {
    const opened = openFileParentBoundary(filePath, 'knowledge index source')
    // fail-open-ok: read-only hash; unusable source yields no hash | owner: cabinet-core | approver: arch | expires: 2027-06-30
    if (opened.kind !== 'ok') return undefined
    const st = opened.value.boundary.statRegularFile(opened.value.rel)
    // fail-open-ok: read-only hash; non-regular/large source yields no hash | owner: cabinet-core | approver: arch | expires: 2027-06-30
    if (st.kind !== 'ok' || st.value.size > MAX_HASH_BYTES) return undefined
    const bytes = opened.value.boundary.readBytes(opened.value.rel, { maxBytes: MAX_HASH_BYTES })
    // fail-open-ok: read-only hash; unreadable source bytes yield no hash | owner: cabinet-core | approver: arch | expires: 2027-06-30
    if (bytes.kind !== 'ok') return undefined
    return createHash('sha256').update(bytes.value).digest('hex')
  } catch {
    return undefined
  }
}

function isSqliteCorruptionError(err: unknown): boolean {
  const errcode = err instanceof Error && 'errcode' in err ? (err as { errcode?: unknown }).errcode : undefined
  // node:sqlite exposes numeric errcode: 11 = SQLITE_CORRUPT, 26 = SQLITE_NOTADB (5 = SQLITE_BUSY).
  if (errcode === 11 || errcode === 26) return true
  if (errcode === 5 || errcode === 6) return false
  const codeText = typeof errcode === 'string' ? errcode : ''
  const msg = err instanceof Error ? err.message : String(err)
  return /SQLITE_CORRUPT|SQLITE_NOTADB|database disk image is malformed|file is not a database/iu.test(`${codeText} ${msg}`)
}

/** Raised when the configured kb-index path is a database this package must not touch (BUG-702). */
class ForeignKnowledgeIndexError extends Error {}

const CASE_FOLDING_PLATFORMS = new Set<NodeJS.Platform>(['darwin', 'win32'])

function safeExtractDocumentLines(absolutePath: string): DocumentLinesResult {
  try {
    return extractDocumentLines(absolutePath)
  } catch (err) {
    return {
      ok: false,
      path: absolutePath,
      format: 'unsupported',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

function collectionRootHash(rootPath: string): string {
  return createHash('sha256').update(rootPath, 'utf8').digest('hex').slice(0, 12)
}

const INDEXABLE_EXTS = new Set([
  '.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.jsonl', '.yml', '.yaml',
  '.docx', '.xlsx', '.pptx', '.pdf', '.html', '.htm', '.xml',
])

const TARGET_CHUNK_LINES = 42
const TARGET_CHUNK_CHARS = 2_400
const UNEXTRACTABLE_PDF_SENTINEL = '[PDF contains no extractable plain text'

export interface KnowledgeTocEntry {
  readonly title: string
  readonly level: number
  readonly lineStart: number
  readonly lineEnd: number
}

export interface KnowledgeDocumentChunk {
  readonly chunkIndex: number
  readonly sectionPath: string
  readonly lineStart: number
  readonly lineEnd: number
  readonly text: string
}

export interface KnowledgeDocumentReadability {
  readonly ok: boolean
  readonly extractable: boolean
  readonly format: string
  readonly lineCount: number
  readonly chunkCount: number
  readonly toc: readonly KnowledgeTocEntry[]
  readonly warning?: string
}

export interface KnowledgeSearchRequest {
  readonly query: string
  readonly collections: readonly ResolvedKnowledgeCollection[]
  readonly collectionId?: string
  readonly limit?: number
  readonly maxSnippetChars?: number
  readonly signal?: AbortSignal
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
  const files: DiscoveredFile[] = []
  const caseFold = process.platform === 'darwin' || process.platform === 'win32'
  const fold = (value: string): string => (caseFold ? value.toLowerCase() : value)
  walkKnowledgeDirectoryTree(collection.rootPath, {
    sortEntries: true,
    onFile: (full, name, st) => {
      if (collection.excludedRoots !== undefined
        && collection.excludedRoots.some(root => isInsideDir(fold(full), fold(root)))) return
      if (!INDEXABLE_EXTS.has(extname(name).toLowerCase())) return
      files.push({
        collection,
        absolutePath: full,
        relativePath: relative(collection.rootPath, full).replaceAll('\\', '/'),
        mtimeMs: Math.floor(st.mtimeMs),
        size: st.size,
      })
    },
  })
  return files
}

function isUnextractablePdfLines(format: string, lines: readonly string[]): boolean {
  if (format !== 'pdf') return false
  if (lines.length === 0) return true
  return lines.length === 1 && (lines[0] ?? '').startsWith(UNEXTRACTABLE_PDF_SENTINEL)
}

function detectHeading(line: string, format: string): { readonly level: number; readonly title: string } | undefined {
  const trimmed = line.trim()
  if (trimmed === '') return undefined
  const md = /^(#{1,4})\s+(.+?)\s*#*$/u.exec(trimmed)
  if (md !== null) {
    return { level: (md[1] ?? '#').length, title: (md[2] ?? '').slice(0, 100) }
  }
  if (format === 'xlsx') {
    const sheet = /^(?:---\s*)?(?:Sheet|工作表)\s*[:：]?\s*(.+?)(?:\s*---)?$/iu.exec(trimmed)
    if (sheet !== null) {
      return { level: 1, title: `Sheet: ${(sheet[1] ?? '').trim().slice(0, 80)}` }
    }
  }
  if (format === 'pptx') {
    const slide = /^---\s*(Slide\s+\d+[^\n]*?)\s*---$/iu.exec(trimmed)
    if (slide !== null) {
      return { level: 1, title: (slide[1] ?? '').trim().slice(0, 80) }
    }
  }
  if (format === 'docx' || format === 'text') {
    const cnSec = /^(?:第[一二三四五六七八九十百0-9]+[章节条部分]|（?[一二三四五六七八九十]+）[、.．])\s*(.{1,60})$/u.exec(trimmed)
    if (cnSec !== null && trimmed.length <= 72) {
      return { level: 2, title: trimmed.slice(0, 80) }
    }
  }
  return undefined
}

/**
 * Deterministically split extracted document lines into bounded section-anchored chunks and a
 * compact 0-token L1 Table of Contents (PageIndex-style structural navigation).
 */
export function chunkDocumentLines(
  lines: readonly string[],
  format: string,
): { readonly chunks: readonly KnowledgeDocumentChunk[]; readonly toc: readonly KnowledgeTocEntry[] } {
  if (lines.length === 0) return { chunks: [], toc: [] }

  const toc: KnowledgeTocEntry[] = []
  const chunks: KnowledgeDocumentChunk[] = []
  const headingStack: Array<{ level: number; title: string }> = []
  const currentBreadcrumb = (): string =>
    headingStack.length > 0 ? headingStack.map(h => h.title).join(' > ') : ''

  let bufLines: string[] = []
  let bufChars = 0
  let bufStartLine = 1
  let bufSection = ''

  const flush = (endLine: number): void => {
    if (bufLines.length === 0) return
    const text = bufLines.join('\n').trim()
    if (text !== '') {
      chunks.push({
        chunkIndex: chunks.length,
        sectionPath: bufSection,
        lineStart: bufStartLine,
        lineEnd: Math.max(bufStartLine, endLine),
        text,
      })
    }
    bufLines = []
    bufChars = 0
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1
    const rawLine = lines[i] ?? ''
    const heading = detectHeading(rawLine, format)

    if (heading !== undefined) {
      flush(lineNo - 1)
      while (headingStack.length > 0 && (headingStack[headingStack.length - 1]?.level ?? 0) >= heading.level) {
        headingStack.pop()
      }
      headingStack.push(heading)
      const prevToc = toc[toc.length - 1]
      if (prevToc !== undefined) {
        toc[toc.length - 1] = { ...prevToc, lineEnd: Math.max(prevToc.lineStart, lineNo - 1) }
      }
      if (toc.length < 80) {
        toc.push({ title: heading.title, level: heading.level, lineStart: lineNo, lineEnd: lines.length })
      }
      bufStartLine = lineNo
      bufSection = currentBreadcrumb()
    } else if (bufLines.length === 0) {
      bufStartLine = lineNo
      bufSection = currentBreadcrumb()
    }

    const numbered = `L${lineNo}: ${rawLine}`
    if (
      bufLines.length > 0
      && (bufLines.length >= TARGET_CHUNK_LINES || bufChars + numbered.length + 1 > TARGET_CHUNK_CHARS)
    ) {
      flush(lineNo - 1)
      bufStartLine = lineNo
      bufSection = currentBreadcrumb()
    }
    bufLines.push(numbered)
    bufChars += numbered.length + 1
  }
  flush(lines.length)

  return { chunks, toc }
}

/**
 * Inspect a local document's text extractability, chunk count, and 0-token L1 section ToC.
 * Used both by `CabinetKnowledgeIndex` and conversational `ingest_knowledge` readability checks.
 */
export function inspectKnowledgeDocumentReadability(absolutePath: string): KnowledgeDocumentReadability {
  const extracted = safeExtractDocumentLines(absolutePath)
  if (!extracted.ok) {
    return {
      ok: false,
      extractable: false,
      format: extracted.format,
      lineCount: 0,
      chunkCount: 0,
      toc: [],
      warning: extracted.error,
    }
  }
  if (isUnextractablePdfLines(extracted.format, extracted.lines)) {
    return {
      ok: true,
      extractable: false,
      format: extracted.format,
      lineCount: 0,
      chunkCount: 0,
      toc: [],
      warning: '该 PDF 未检测到可提取文本流（可能为扫描图片、加密或特殊 CID 中文字体），无法建立全文索引；建议转为 Markdown/DOCX 后再入库。',
    }
  }
  const nonEmpty = extracted.lines.some(l => l.trim() !== '')
  if (!nonEmpty) {
    return {
      ok: true,
      extractable: false,
      format: extracted.format,
      lineCount: 0,
      chunkCount: 0,
      toc: [],
      warning: '文档正文为空，无法建立有效知识索引。',
    }
  }
  const { chunks, toc } = chunkDocumentLines(extracted.lines, extracted.format)
  return {
    ok: true,
    extractable: chunks.length > 0,
    format: extracted.format,
    lineCount: extracted.lines.length,
    chunkCount: chunks.length,
    toc,
    ...(extracted.budgetExceeded
      ? { warning: '文档体积触发 20 MB 解压安全上限，已索引前段完整内容。' }
      : {}),
  }
}

const INDEX_CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/gu

/**
 * BUG-857: the query side emits a single-char token for a one-character CJK run, while the
 * indexing stream only stored 2-grams. Add CJK unigrams to the index stream so `税` can match
 * `增值税` (both FTS5 and the pure-JS fallback consume this same stream).
 */
function knowledgeIndexTokens(text: string): readonly string[] {
  const tokens = [...tokenizeLexicalStream(text)]
  for (const match of text.matchAll(INDEX_CJK_RUN_RE)) {
    for (const ch of match[0]) tokens.push(ch)
  }
  return tokens
}

/** Build TF-preserving space-separated CJK 2-gram + unigram + ASCII token stream for FTS5 indexing (BUG-443/857). */
function toFtsTokens(text: string): string {
  return knowledgeIndexTokens(text).join(' ')
}

const MAX_FTS_QUERY_TERMS = 24
const CJK_TERM_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u

/**
 * BUG-794: the 24-term FTS budget is allocated across scripts (alternating Latin and CJK terms)
 * instead of taking `tokenizeLexical`'s Latin-first order — otherwise any query with >=24 Latin
 * words silently dropped every Chinese 2-gram.
 */
function selectFtsQueryTerms(query: string): readonly string[] {
  const terms = tokenizeLexical(query)
  if (terms.length <= MAX_FTS_QUERY_TERMS) return terms
  const latin = terms.filter(t => !CJK_TERM_RE.test(t))
  const cjk = terms.filter(t => CJK_TERM_RE.test(t))
  const out: string[] = []
  let li = 0
  let ci = 0
  while (out.length < MAX_FTS_QUERY_TERMS && (li < latin.length || ci < cjk.length)) {
    const nextLatin = latin[li]
    if (nextLatin !== undefined) {
      out.push(nextLatin)
      li += 1
    }
    if (out.length >= MAX_FTS_QUERY_TERMS) break
    const nextCjk = cjk[ci]
    if (nextCjk !== undefined) {
      out.push(nextCjk)
      ci += 1
    }
  }
  return out
}

/** Build safe FTS5 MATCH query from unique user query terms (OR over quoted tokens). */
function buildFtsMatchQuery(query: string): string {
  const terms = selectFtsQueryTerms(query)
  if (terms.length === 0) return ''
  return terms.map(t => `"${t.replaceAll('"', '')}"`).join(' OR ')
}

/** Find the best matching line window in extracted `L<n>: ...` chunk text for precise citations. */
function locateBestSnippet(
  numberedContent: string,
  terms: readonly string[],
  maxSnippetChars: number,
  fallbackLineStart: number,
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
    return m !== null ? Number.parseInt(m[1] ?? '', 10) : fallback
  }
  const lineStart = parseLineNum(slice[0], fallbackLineStart + start)
  const lineEnd = parseLineNum(slice[slice.length - 1], fallbackLineStart + end)
  const rawSnippet = slice.join('\n').trim()
  const chars = Array.from(rawSnippet)
  const snippet = chars.length > maxSnippetChars
    ? `${chars.slice(0, maxSnippetChars).join('')}...`
    : rawSnippet
  return { lineStart, lineEnd, snippet }
}

function createOwnerOnlyFile(filePath: string): void {
  const opened = openFileParentBoundary(filePath, 'knowledge index')
  if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? `cannot open knowledge index directory for ${filePath}`)
  const created = opened.value.boundary.createExclusive(opened.value.rel, 0o600)
  if (created.kind !== 'ok') throw new Error(describeFailure(created) ?? `cannot create knowledge index ${filePath}`)
}

function removeDbFiles(dbPath: string): void {
  if (dbPath === ':memory:') return
  const resolvedDb = resolve(dbPath)
  const opened = SafeBoundaryFs.open({ root: dirname(resolvedDb), label: 'knowledge index directory' })
  if (opened.kind !== 'ok') return
  const base = basename(resolvedDb)
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const rel = asRelativePath(`${base}${suffix}`)
    if (rel.kind === 'ok') opened.value.remove(rel.value)
  }
}

/**
 * Lazy-open disposable derived knowledge index backed by Node's built-in `node:sqlite` FTS5
 * (gracefully falling back to TF-weighted in-memory lexical scoring if `node:sqlite` is absent).
 */
export class CabinetKnowledgeIndex {
  readonly dbPath: string
  private db: DatabaseSync | undefined
  private sqliteUnavailable = false
  /** Single-flight lazy-open promise (BUG-789): concurrent first searches share one connection. */
  private opening: Promise<DatabaseSync | undefined> | undefined
  /** Bumped by close(); an in-flight open that sees a newer generation discards its connection. */
  private generation = 0

  constructor(dbPath: string) {
    this.dbPath = dbPath === ':memory:' ? ':memory:' : resolve(dbPath)
  }

  private async openDb(): Promise<DatabaseSync | undefined> {
    if (this.db !== undefined) return this.db
    if (this.sqliteUnavailable) return undefined
    if (this.opening !== undefined) return this.opening
    const generation = this.generation
    const opening = this.openDbInner(generation)
    this.opening = opening
    try {
      return await opening
    } finally {
      if (this.opening === opening) this.opening = undefined
    }
  }

  private async openDbInner(generation: number): Promise<DatabaseSync | undefined> {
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
        const ensured = ensureWorkspaceDirectory(dirname(this.dbPath), 0o700)
        if (ensured.kind !== 'ok') throw new Error(describeFailure(ensured) ?? `cannot prepare knowledge index directory for ${this.dbPath}`)
        createOwnerOnlyFile(join(ensured.value, basename(this.dbPath)))
      }
      const db = new DatabaseSyncCtor(this.dbPath)
      try {
        if (this.dbPath !== ':memory:') {
          // Set busy_timeout FIRST so initial PRAGMA/sqlite_master reads wait instead of throwing SQLITE_BUSY.
          db.exec('PRAGMA busy_timeout = 5000')
        }
        const appRow = db.prepare('PRAGMA application_id').get() as { application_id?: number } | undefined
        const verRow = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined
        const appId = appRow?.application_id ?? 0
        const ver = verRow?.user_version ?? 0
        const tables = (db.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*'",
        ).all() as Array<{ name: string }>).map(r => r.name)

        if (appId !== 0 && appId !== CABINET_KB_SQLITE_APPLICATION_ID) {
          throw new ForeignKnowledgeIndexError(`kb-index database at "${this.dbPath}" belongs to another application`)
        }
        if (appId === 0 && tables.length > 0) {
          throw new ForeignKnowledgeIndexError(`kb-index database at "${this.dbPath}" contains unrecognized tables`)
        }
        if (appId === CABINET_KB_SQLITE_APPLICATION_ID && ver !== CABINET_KB_SQLITE_SCHEMA_VERSION) {
          db.exec('DROP TABLE IF EXISTS kb_docs_fts')
          db.exec('DROP TABLE IF EXISTS kb_chunks_fts')
          db.exec('DROP TABLE IF EXISTS kb_chunks')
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
            root_path TEXT NOT NULL,
            rel_path TEXT NOT NULL,
            abs_path TEXT NOT NULL,
            format TEXT NOT NULL,
            mtime_ms INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            content_hash TEXT NOT NULL,
            extractable INTEGER NOT NULL,
            toc_json TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS kb_chunks (
            chunk_key TEXT PRIMARY KEY,
            doc_key TEXT NOT NULL,
            collection_id TEXT NOT NULL,
            root_path TEXT NOT NULL,
            rel_path TEXT NOT NULL,
            abs_path TEXT NOT NULL,
            format TEXT NOT NULL,
            section_path TEXT NOT NULL,
            line_start INTEGER NOT NULL,
            line_end INTEGER NOT NULL,
            chunk_text TEXT NOT NULL
          );
          CREATE VIRTUAL TABLE IF NOT EXISTS kb_chunks_fts USING fts5(
            chunk_key UNINDEXED,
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

    const adopt = (db: DatabaseSync): DatabaseSync | undefined => {
      // BUG-789: a close() that lands while the async import/init was in flight bumps the
      // generation; never resurrect that connection into `this.db` (close it instead).
      if (this.generation !== generation) {
        try { db.close() } catch { /* already closed */ }
        return undefined
      }
      this.db = db
      return db
    }

    try {
      return adopt(tryInit())
    } catch (error) {
      // BUG-702: the built-in "delete and rebuild" recovery must never run for a foreign database —
      // the ownership refusal has to surface instead of wiping the unrecognized file.
      if (error instanceof ForeignKnowledgeIndexError) {
        this.sqliteUnavailable = true
        return undefined
      }
      if (this.dbPath !== ':memory:' && isSqliteCorruptionError(error)) {
        removeDbFiles(this.dbPath)
        try {
          return adopt(tryInit())
        } catch {
          this.sqliteUnavailable = true
          return undefined
        }
      }
      this.sqliteUnavailable = true
      return undefined
    }
  }

  /** Sync discovered files for the target collections into SQLite (scoped by collection_id + root_path). */
  private syncFiles(
    db: DatabaseSync,
    files: readonly DiscoveredFile[],
    targetCollections: readonly ResolvedKnowledgeCollection[],
  ): void {
    const existingStmt = db.prepare('SELECT doc_key, abs_path, mtime_ms, size_bytes, content_hash FROM kb_docs WHERE collection_id = ? AND root_path = ?')
    const deleteDocStmt = db.prepare('DELETE FROM kb_docs WHERE doc_key = ?')
    const deleteChunksStmt = db.prepare('DELETE FROM kb_chunks WHERE doc_key = ?')
    const deleteFtsStmt = db.prepare('DELETE FROM kb_chunks_fts WHERE doc_key = ?')
    const upsertDocStmt = db.prepare(`
      INSERT OR REPLACE INTO kb_docs (doc_key, collection_id, root_path, rel_path, abs_path, format, mtime_ms, size_bytes, content_hash, extractable, toc_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertChunkStmt = db.prepare(`
      INSERT OR REPLACE INTO kb_chunks (chunk_key, doc_key, collection_id, root_path, rel_path, abs_path, format, section_path, line_start, line_end, chunk_text)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertFtsStmt = db.prepare('INSERT INTO kb_chunks_fts (chunk_key, doc_key, collection_id, tokens) VALUES (?, ?, ?, ?)')

    const existing = new Map<string, { absPath: string; mtimeMs: number; size: number; contentHash: string }>()
    const seenScope = new Set<string>()
    for (const col of targetCollections) {
      const scopeKey = `${col.id}\0${col.rootPath}`
      if (seenScope.has(scopeKey)) continue
      seenScope.add(scopeKey)
      const rows = existingStmt.all(col.id, col.rootPath) as Array<{
        doc_key: string
        abs_path: string
        mtime_ms: number
        size_bytes: number
        content_hash: string
      }>
      for (const r of rows) {
        existing.set(r.doc_key, { absPath: r.abs_path, mtimeMs: r.mtime_ms, size: r.size_bytes, contentHash: r.content_hash })
      }
    }

    const currentKeys = new Set<string>()
    const txState = { active: false }
    const ensureTx = (): void => {
      if (!txState.active) {
        db.exec('BEGIN IMMEDIATE')
        txState.active = true
      }
    }
    try {
      for (const file of files) {
        const docKey = `${file.collection.id}:${collectionRootHash(file.collection.rootPath)}:${file.relativePath}`
        currentKeys.add(docKey)
        const prev = existing.get(docKey)
        // BUG-788: mtime/size are not content proof (same-length rewrites with a restored mtime never
        // re-indexed). Compare the bounded streaming content hash so an externally rewritten document
        // self-heals without loading arbitrarily large files into memory (BUG-921).
        const contentHash = hashFileBoundedSync(file.absolutePath) ?? ''
        if (
          prev !== undefined
          && contentHash !== ''
          && prev.absPath === file.absolutePath
          && prev.contentHash === contentHash
        ) {
          continue
        }
        const extracted = safeExtractDocumentLines(file.absolutePath)
        ensureTx()
        deleteChunksStmt.run(docKey)
        deleteFtsStmt.run(docKey)

        if (!extracted.ok || isUnextractablePdfLines(extracted.format, extracted.lines)) {
          upsertDocStmt.run(
            docKey,
            file.collection.id,
            file.collection.rootPath,
            file.relativePath,
            file.absolutePath,
            extracted.format,
            file.mtimeMs,
            file.size,
            contentHash,
            0,
            '[]',
          )
          continue
        }

        const { chunks, toc } = chunkDocumentLines(extracted.lines, extracted.format)
        for (const chunk of chunks) {
          const chunkKey = `${docKey}#${chunk.chunkIndex}`
          const tokens = toFtsTokens(`${file.relativePath} ${file.collection.title} ${chunk.sectionPath} ${chunk.text}`)
          insertChunkStmt.run(
            chunkKey,
            docKey,
            file.collection.id,
            file.collection.rootPath,
            file.relativePath,
            file.absolutePath,
            extracted.format,
            chunk.sectionPath,
            chunk.lineStart,
            chunk.lineEnd,
            chunk.text,
          )
          insertFtsStmt.run(chunkKey, docKey, file.collection.id, tokens)
        }
        // Commit kb_docs content_hash only after every chunk & FTS row is written inside the tx (BUG-976).
        upsertDocStmt.run(
          docKey,
          file.collection.id,
          file.collection.rootPath,
          file.relativePath,
          file.absolutePath,
          extracted.format,
          file.mtimeMs,
          file.size,
          contentHash,
          chunks.length > 0 ? 1 : 0,
          JSON.stringify(toc),
        )
      }

      for (const staleKey of existing.keys()) {
        if (!currentKeys.has(staleKey)) {
          ensureTx()
          deleteDocStmt.run(staleKey)
          deleteChunksStmt.run(staleKey)
          deleteFtsStmt.run(staleKey)
        }
      }
      if (txState.active) {
        db.exec('COMMIT')
        txState.active = false
      }
    } catch (err) {
      if (txState.active) {
        try { db.exec('ROLLBACK') } catch { /* ignore rollback errors */ }
      }
      throw err
    }
  }

  /** Search permitted knowledge collections and return section/line-anchored hits with IFC metadata. */
  async search(request: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    if (request.signal?.aborted) {
      throw new Error('kb_search aborted')
    }
    const query = request.query.trim()
    const limit = Math.min(Math.max(request.limit ?? 8, 1), 20)
    const maxSnippetChars = Math.min(Math.max(request.maxSnippetChars ?? 360, 80), 1_200)
    const collectionId = request.collectionId?.trim() ?? ''
    const targetCollections = collectionId !== ''
      ? request.collections.filter(c => c.id === collectionId)
      : request.collections

    if (query === '' || targetCollections.length === 0) {
      return { backend: this.sqliteUnavailable ? 'lexical-fallback' : 'sqlite-fts5', indexedFiles: 0, hits: [] }
    }

    const terms = tokenizeLexical(query)
    if (terms.length === 0) {
      return { backend: this.sqliteUnavailable ? 'lexical-fallback' : 'sqlite-fts5', indexedFiles: 0, hits: [] }
    }

    const collectionByScope = new Map(targetCollections.map(c => [`${c.id}\0${c.rootPath}`, c]))
    const scopedCols = [...collectionByScope.values()]
    const files: DiscoveredFile[] = []
    for (const col of scopedCols) {
      files.push(...collectFilesForCollection(col))
    }
    if (files.length === 0) {
      // BUG-976: when scoped collections become empty, still purge stale rows if the DB already
      // exists or is open — without eagerly creating a brand-new DB for never-indexed workspaces.
      if (this.db !== undefined || (this.dbPath !== ':memory:' && statAbsolutePathNoFollow(this.dbPath, 'knowledge index').kind === 'ok')) {
        const existingDb = await this.openDb()
        if (existingDb !== undefined) {
          try {
            this.syncFiles(existingDb, [], scopedCols)
          } catch (err) {
            if (isSqliteCorruptionError(err)) {
              this.close()
              removeDbFiles(this.dbPath)
            } else {
              throw err
            }
          }
        }
      }
      return { backend: this.sqliteUnavailable ? 'lexical-fallback' : 'sqlite-fts5', indexedFiles: 0, hits: [] }
    }

    const db = await this.openDb()
    if (db !== undefined) {
      try {
        this.syncFiles(db, files, scopedCols)
        const ftsQuery = buildFtsMatchQuery(query)
        const scopeClauses = scopedCols.map(() => '(c.collection_id = ? AND c.root_path = ?)').join(' OR ')
        const scopeParams = scopedCols.flatMap(c => [c.id, c.rootPath])
        const rows = db.prepare(`
          SELECT c.collection_id, c.root_path, c.rel_path, c.abs_path, c.format, c.section_path, c.line_start, c.chunk_text, bm25(kb_chunks_fts) AS rank_score
          FROM kb_chunks_fts
          JOIN kb_chunks c ON c.chunk_key = kb_chunks_fts.chunk_key
          WHERE kb_chunks_fts MATCH ? AND (${scopeClauses})
          ORDER BY rank_score ASC
          LIMIT ?
        `).all(ftsQuery, ...scopeParams, limit) as Array<{
          collection_id: string
          root_path: string
          rel_path: string
          abs_path: string
          format: string
          section_path: string
          line_start: number
          chunk_text: string
          rank_score: number
        }>

        const caseFold = CASE_FOLDING_PLATFORMS.has(process.platform)
        const fold = (v: string): string => (caseFold ? v.toLowerCase() : v)
        const hits: KnowledgeSearchHit[] = []
        for (const row of rows) {
          const col = collectionByScope.get(`${row.collection_id}\0${row.root_path}`)
          if (col === undefined) continue
          if (!isInsideDir(fold(row.abs_path), fold(col.rootPath))) continue
          const loc = locateBestSnippet(row.chunk_text, terms, maxSnippetChars, row.line_start)
          hits.push({
            collectionId: col.id,
            collectionTitle: col.title,
            relativePath: row.rel_path,
            absolutePath: row.abs_path,
            format: row.format,
            ...(row.section_path !== '' ? { sectionPath: row.section_path } : {}),
            lineStart: loc.lineStart,
            lineEnd: loc.lineEnd,
            snippet: loc.snippet,
            score: Number.isFinite(row.rank_score) ? Number(Math.abs(row.rank_score).toFixed(4)) : 1,
            classification: col.classification,
            trust: fileTrustForCollection(col, row.abs_path),
          })
        }
        return { backend: 'sqlite-fts5', indexedFiles: files.length, hits }
      } catch (err) {
        // BUG-921: only unlink the WAL database on actual corruption — never delete a live DB on
        // transient SQLITE_BUSY / lock contention or I/O errors.
        if (isSqliteCorruptionError(err)) {
          this.close()
          removeDbFiles(this.dbPath)
        }
      }
    }

    // Pure-JS TF-weighted lexical fallback (mirrors chunkDocumentLines + tokenizeLexicalStream)
    const termSet = new Set(terms)
    const fallbackHits: KnowledgeSearchHit[] = []
    for (const file of files) {
      if (request.signal?.aborted) {
        throw new Error('kb_search aborted')
      }
      const extracted = safeExtractDocumentLines(file.absolutePath)
      if (!extracted.ok || isUnextractablePdfLines(extracted.format, extracted.lines)) continue
      const { chunks } = chunkDocumentLines(extracted.lines, extracted.format)
      for (const chunk of chunks) {
        const stream = knowledgeIndexTokens(`${file.relativePath} ${file.collection.title} ${chunk.sectionPath} ${chunk.text}`)
        let tfMatches = 0
        const matchedUnique = new Set<string>()
        for (const tok of stream) {
          if (termSet.has(tok)) {
            tfMatches += 1
            matchedUnique.add(tok)
          }
        }
        if (tfMatches <= 0) continue
        // Combine unique coverage + log-scaled TF with mild length normalization (BM25-like).
        const normLen = Math.max(1, stream.length / 80)
        const score = Number(((matchedUnique.size * 2 + Math.log1p(tfMatches)) / Math.sqrt(normLen)).toFixed(4))
        const loc = locateBestSnippet(chunk.text, terms, maxSnippetChars, chunk.lineStart)
        fallbackHits.push({
          collectionId: file.collection.id,
          collectionTitle: file.collection.title,
          relativePath: file.relativePath,
          absolutePath: file.absolutePath,
          format: extracted.format,
          ...(chunk.sectionPath !== '' ? { sectionPath: chunk.sectionPath } : {}),
          lineStart: loc.lineStart,
          lineEnd: loc.lineEnd,
          snippet: loc.snippet,
          score,
          classification: file.collection.classification,
          trust: fileTrustForCollection(file.collection, file.absolutePath),
        })
      }
    }
    fallbackHits.sort((a, b) => b.score - a.score || a.relativePath.localeCompare(b.relativePath) || a.lineStart - b.lineStart)
    return { backend: 'lexical-fallback', indexedFiles: files.length, hits: fallbackHits.slice(0, limit) }
  }

  /** Delete the derived SQLite cache on disk so the next search rebuilds cleanly. */
  rebuild(): void {
    this.close()
    removeDbFiles(this.dbPath)
  }

  /** Close the lazy SQLite handle (called on plugin fiber dispose). */
  close(): void {
    this.generation += 1
    this.opening = undefined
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
