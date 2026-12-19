/**
 * The single seam that decides WHERE an ingested knowledge document lands and HOW trustworthy it is
 * (BUG-657/658/660/661).
 *
 * Before this module each caller re-derived those two answers: the growth coordinator joined
 * `<scope>/knowledge` and trusted the declared file name; `ingestFileIntoKnowledgeDir` wrote to that
 * literal path; the trust level came only from the calling session's taint. Four defects fell out of
 * that:
 *
 * - 661 — a `collections:`-form `index.yaml` means the collection root itself is NOT a collection, so
 *   writing at the root produced a file no collection walks: `kb_search` never found it and the trust
 *   ratchet never saw it (silent no-op with a dirty file on disk).
 * - 658 — two different deliverables are conventionally both `README.md`, so the second ingest
 *   archived and overwrote the first.
 * - 660 — trust was a collection-level flag, so one external note demoted the whole curated handbook.
 * - 657 — trust ignored WHO produced the document, so a `cabinet-external` deliverable entered the
 *   shared library as `curated`.
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/knowledge/ingest-target
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { parseYamlDocument } from '../safety/parse.ts'
import type { CabinetPresetId, KnowledgeTrust } from '../roster/types.ts'
import { KNOWLEDGE_INDEX_FILE, isSafeRelativeSubpath } from './catalog.ts'

/** Where an ingested document physically lands and which `index.yaml` entry owns it. */
export interface KnowledgeIngestTarget {
  /** Absolute directory the document must be written into. */
  readonly dir: string
  /** Collection id that will next see this file (used for messaging and the trust registry). */
  readonly collectionId: string
  /** Absolute path of the `index.yaml` that owns the collection metadata. */
  readonly indexPath: string
  /** `single` = one implicit collection at the root; `collection` = a `collections[]` entry. */
  readonly layout: 'single' | 'collection'
  /** Collection-root-relative directory the file lands in (`.` for the root itself). */
  readonly entryPath: string
}

/** Outcome of resolving an ingest target. */
export type ResolveKnowledgeIngestTargetResult =
  | { readonly ok: true; readonly target: KnowledgeIngestTarget }
  | { readonly ok: false; readonly error: string; readonly candidates?: readonly string[] }

interface CollectionsEntry {
  readonly id: string
  readonly path: string
}

function readIndexCollections(indexPath: string): { readonly id?: string; readonly entries: readonly CollectionsEntry[] } | undefined {
  if (!existsSync(indexPath)) return undefined
  let parsed: unknown
  try {
    const res = parseYamlDocument<unknown>(readFileSync(indexPath, 'utf8'), (v): v is unknown => v !== undefined)
    if (res.kind !== 'ok') return undefined
    parsed = res.value
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const doc = parsed as Record<string, unknown>
  const id = typeof doc.id === 'string' && doc.id.trim() !== '' ? doc.id.trim() : undefined
  const entries: CollectionsEntry[] = []
  if (Array.isArray(doc.collections)) {
    for (const item of doc.collections) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
      const rec = item as Record<string, unknown>
      const entryId = typeof rec.id === 'string' ? rec.id.trim() : ''
      const rawPath = typeof rec.path === 'string' && rec.path.trim() !== '' ? rec.path.trim() : '.'
      if (entryId === '') continue
      if (rawPath !== '.' && !isSafeRelativeSubpath(rawPath)) continue
      entries.push({ id: entryId, path: rawPath })
    }
  }
  return { ...(id !== undefined ? { id } : {}), entries }
}

/**
 * Resolve which collection an ingest lands in, honouring the target directory's `index.yaml` shape.
 *
 * @param input - Cabinet data dir, target scope (`'shared'` or a seat id), optional explicit
 *   collection id (from the UI/HTTP body), and the default collection id to use when the directory
 *   has no `index.yaml` yet.
 * @returns The resolved directory + owning collection, or a refusal with the selectable ids.
 */
export function resolveKnowledgeIngestTarget(input: {
  readonly dataDir: string
  /** `'shared'` for the cabinet-wide library, otherwise a seat id. */
  readonly scope: string
  readonly collectionId?: string
  readonly defaultCollectionId?: string
}): ResolveKnowledgeIngestTargetResult {
  const shared = input.scope === 'shared'
  const root = shared
    ? resolve(input.dataDir, 'shared', 'knowledge')
    : resolve(input.dataDir, 'advisors', input.scope, 'knowledge')
  const fallbackId = input.defaultCollectionId ?? (shared ? 'shared-knowledge' : `${input.scope}-knowledge`)
  const indexPath = join(root, KNOWLEDGE_INDEX_FILE)
  const doc = readIndexCollections(indexPath)

  if (doc === undefined || doc.entries.length === 0) {
    return {
      ok: true,
      target: { dir: root, collectionId: doc?.id ?? fallbackId, indexPath, layout: 'single', entryPath: '.' },
    }
  }

  const requested = input.collectionId?.trim() ?? ''
  if (requested !== '') {
    const exact = doc.entries.find(entry => entry.id === requested)
    if (exact === undefined) {
      return {
        ok: false,
        error: `Unknown collection id "${requested}" for ${shared ? 'shared' : `seat "${input.scope}"`} knowledge.`,
        candidates: doc.entries.map(entry => entry.id),
      }
    }
    return {
      ok: true,
      target: {
        dir: exact.path === '.' ? root : resolve(root, exact.path),
        collectionId: exact.id,
        indexPath,
        layout: 'collection',
        entryPath: exact.path,
      },
    }
  }

  const rootEntry = doc.entries.find(entry => entry.path === '.')
  if (rootEntry !== undefined) {
    return {
      ok: true,
      target: {
        dir: root,
        collectionId: rootEntry.id,
        indexPath,
        layout: 'collection',
        entryPath: '.',
      },
    }
  }
  const only = doc.entries.length === 1 ? doc.entries[0] : undefined
  if (only !== undefined) {
    return {
      ok: true,
      target: {
        dir: resolve(root, only.path),
        collectionId: only.id,
        indexPath,
        layout: 'collection',
        entryPath: only.path,
      },
    }
  }
  // BUG-661: several sub-collections and none at the root — writing here would be an orphan.
  return {
    ok: false,
    error: `${shared ? 'shared/knowledge' : `advisors/${input.scope}/knowledge`} is a multi-collection container `
      + 'with no collection at its root; choose the target collection explicitly.',
    candidates: doc.entries.map(entry => entry.id),
  }
}

/**
 * Classify where an ingested document came from, using the RESOLVED coordinate (BUG-665).
 *
 * The inbox is a real directory under the clean desk; a delivered bundle lives under `deliverables/`.
 * Deciding this from a substring of the caller-supplied spelling made `deliverables/inbox/report.md`
 * read as an inbox drop, which sent it down the wrong trust branch.
 *
 * @param deskDir - Canonical clean-desk root.
 * @param resolvedTarget - Canonical path of the document being ingested.
 * @returns `'inbox'` for a drop directly under `<desk>/inbox/`, otherwise `'deliverable'`.
 */
export function classifyIngestSourceKind(deskDir: string, resolvedTarget: string): 'inbox' | 'deliverable' {
  const rel = relative(deskDir, resolvedTarget).replaceAll('\\', '/')
  return rel === 'inbox' || rel.startsWith('inbox/') ? 'inbox' : 'deliverable'
}

/** Normalize a source coordinate (deliverable directory, inbox file, URL) into a filename slug. */
export function slugifyIngestSource(sourceRef: string | undefined, fallback = ''): string {
  const raw = (sourceRef ?? '').trim()
  const segments = raw === ''
    ? []
    : (raw.split(/[?#]/u)[0] ?? '').split(/[/\\]/u).filter(Boolean)
  const tail = segments.pop() ?? ''
  const stemLower = tail.replace(/\.[a-z0-9]{1,8}$/iu, '').toLowerCase()
  // BUG-689: every deliverable bundle has a README.md. Using just the leaf name made all of them
  // share one slug; carry the parent directory when the leaf is the conventional README.
  const base = tail === ''
    ? fallback
    : (stemLower === 'readme' && segments.length > 0
      ? `${segments[segments.length - 1] ?? ''}-${tail}`
      : tail)
  return base
    .replace(/\.[a-z0-9]{1,8}$/iu, '')
    .replace(/[^a-z0-9\u4e00-\u9fff-]+/giu, '-')
    .replace(/^-+|-+$/gu, '')
    .toLowerCase()
    .slice(0, 48)
}

/**
 * Derive the trust level an ingested document must carry, monotonically (BUG-645 + 657 + 665).
 *
 * A caller may RAISE trust but never lower it: the result is `external-untrusted` whenever the
 * originating session is tainted, whenever the author seat lives on the external tier (its session is
 * web-capable by construction, so its output cannot be vouched for), or whenever the caller asked for
 * it. The author-tier rule is deliberately independent of `sourceKind`: a `cabinet-external` seat can
 * reach the public web in every session, so routing the same bytes through `inbox/` or an attachment
 * instead of a delivered bundle cannot make them vouched-for. Scoping the rule to `deliverable` left
 * exactly that laundering path open.
 *
 * @param input - Requested trust, session taint, author preset and ingest source kind.
 * @returns The effective `KnowledgeTrust`.
 */
export function deriveIngestTrust(input: {
  readonly requested?: KnowledgeTrust
  readonly sessionUntrusted: boolean
  readonly authorPreset?: CabinetPresetId
  readonly sourceKind?: 'attachment' | 'inbox' | 'deliverable'
}): KnowledgeTrust {
  if (input.requested === 'external-untrusted') return 'external-untrusted'
  if (input.sessionUntrusted) return 'external-untrusted'
  if (input.authorPreset === 'cabinet-external') return 'external-untrusted'
  return 'curated'
}
