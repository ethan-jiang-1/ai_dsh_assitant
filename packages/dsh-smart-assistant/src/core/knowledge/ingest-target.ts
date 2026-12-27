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
import { createHash } from 'node:crypto'
import { join, relative, resolve } from 'node:path'
import { resolveCanonicalSync } from '../ifc/paths.ts'
import { openExistingBoundaryOrAbsent } from '../safety/fs.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { describeFailure } from '../safety/result.ts'
import type { CabinetPresetId, KnowledgeTrust } from '../roster/types.ts'
import {
  KNOWLEDGE_ID_RE,
  KNOWLEDGE_INDEX_FILE,
  hasUnknownKnowledgeEnum,
  parseKnowledgeIndexCollections,
} from './catalog.ts'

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

function readIndexCollections(
  dataDir: string,
  indexRel: RelativePath,
  indexDir: string,
): {
  readonly id?: string
  readonly entries: readonly CollectionsEntry[]
  readonly invalidShape?: boolean
} | undefined {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return undefined
  if (opened.kind !== 'ok') {
    throw new Error(`cannot inspect knowledge index.yaml: ${describeFailure(opened) ?? opened.kind}`)
  }
  const yaml = opened.value.readYaml<unknown>(indexRel, (v): v is unknown => v !== undefined)
  if (yaml.kind === 'absent') return undefined
  // Existing fail-closed behaviour: a symlinked, unreadable, or unparseable index is never
  // mistaken for "no index" (which would let ingest seed a permissive fresh index).
  if (yaml.kind !== 'ok') return { entries: [], invalidShape: true }
  const parsed = yaml.value
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { entries: [], invalidShape: true }
  }
  const doc = parsed as Record<string, unknown>
  // BUG-852: same fail-closed shape rule as discovery — a present-but-non-array `collections`
  // key is an unparseable declaration, never "no collections" (single-layout fallback).
  if (Object.hasOwn(doc, 'collections') && !Array.isArray(doc.collections)) {
    return { entries: [], invalidShape: true }
  }
  // BUG-786 + BUG-852 sibling parity: invalid enum values are present-but-unparseable too —
  // the ingest seam must refuse (not fall through to the permissive single-layout branch).
  if (hasUnknownKnowledgeEnum(doc)) return { entries: [], invalidShape: true }
  if (Array.isArray(doc.collections) && doc.collections.some(item => hasUnknownKnowledgeEnum(item))) {
    return { entries: [], invalidShape: true }
  }
  const id = typeof doc.id === 'string' && KNOWLEDGE_ID_RE.test(doc.id.trim()) ? doc.id.trim() : undefined
  // BUG-790 / BUG-957: discovery and ingest-target share the exact same parser and fail closed on
  // any malformed sibling entry.
  const parsedCols = parseKnowledgeIndexCollections(doc, indexDir)
  if (Array.isArray(doc.collections) && (parsedCols.invalidCount > 0 || parsedCols.entries.length === 0)) {
    return { entries: [], invalidShape: true }
  }
  const entries: CollectionsEntry[] = parsedCols.entries.map(entry => ({
    id: entry.id,
    path: entry.path,
  }))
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
  const rootRel = shared ? 'shared/knowledge' : `advisors/${input.scope}/knowledge`
  const root = resolve(input.dataDir, rootRel)
  const fallbackId = input.defaultCollectionId ?? (shared ? 'shared-knowledge' : `${input.scope}-knowledge`)
  const indexPath = join(root, KNOWLEDGE_INDEX_FILE)
  const indexRel = asRelativePath(`${rootRel}/${KNOWLEDGE_INDEX_FILE}`)
  if (indexRel.kind !== 'ok') {
    return { ok: false, error: `Invalid knowledge scope "${input.scope}": ${indexRel.reason}` }
  }
  const doc = readIndexCollections(input.dataDir, indexRel.value, root)
  const requested = input.collectionId?.trim() ?? ''
  if (doc?.invalidShape === true) {
    return {
      ok: false,
      error: `${shared ? 'shared/knowledge' : `advisors/${input.scope}/knowledge`} index.yaml is unparseable `
        + '(malformed `collections` shape or unknown classification/trust enum); refusing to ingest into an unparseable index until it is repaired.',
    }
  }

  if (doc === undefined || doc.entries.length === 0) {
    // BUG-790: an index with only invalid `collections[]` entries falls back to the single-layout
    // collection, but an explicitly requested id that no valid entry declares is a refusal — never
    // a silent "ok" pointing at a collection discovery will never create.
    const singleId = doc?.id ?? fallbackId
    if (requested !== '' && requested !== singleId) {
      return {
        ok: false,
        error: `Unknown collection id "${requested}" for ${shared ? 'shared' : `seat "${input.scope}"`} knowledge.`,
        candidates: [],
      }
    }
    return {
      ok: true,
      target: { dir: root, collectionId: singleId, indexPath, layout: 'single', entryPath: '.' },
    }
  }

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

function sourceContextDigest(segments: readonly string[], tail: string, query: string): string {
  // A URL's query is part of its identity (e.g. a present.open action URL identifies the bundle
  // through sessionId/seq), so it participates in the digest while plain path spellings ignore it.
  const context = [...segments, tail].join('/').toLowerCase() + (query === '' ? '' : `?${query}`)
  return createHash('sha256').update(context, 'utf8').digest('hex').slice(0, 6)
}

/**
 * BUG-854: express a filesystem-like source coordinate relative to the cabinet desk root so
 * absolute/relative spellings of the same deliverable agree while the FULL path after the desk
 * (not just its last two directories) participates in the digest. Returns undefined when the
 * coordinate is outside the anchor root (e.g. an authorizedDirs source).
 */
function anchoredSourcePath(pathPart: string, anchorRoot: string): string | undefined {
  // The source coordinate is canonicalized (resolveCanonicalSync) while the desk root is only
  // lexically resolved; on macOS `/var` → `/private/var` they differ. Canonicalize both sides
  // before the containment/relative check so the same file still gets one slug.
  const canonicalAnchor = resolveCanonicalSync(anchorRoot, anchorRoot)
  const absolute = pathPart.startsWith('/') || /^[a-zA-Z]:/u.test(pathPart)
    ? pathPart
    : resolve(canonicalAnchor, pathPart)
  const canonicalAbsolute = resolveCanonicalSync(absolute, canonicalAnchor)
  const rel = relative(canonicalAnchor, canonicalAbsolute)
  if (rel === '' || rel.startsWith('..') || rel.startsWith('/')) return undefined
  return rel.replaceAll('\\', '/')
}

/**
 * Normalize a source coordinate (deliverable directory, inbox file, URL) into a filename slug.
 * @param sourceRef - Source coordinate string.
 * @param fallback - Leaf fallback when the coordinate has no path tail.
 * @param anchorRoot - Optional cabinet desk root used to normalize a filesystem source path and
 *   hash its full desk-relative path (BUG-854). Without it the historical last-two-segment window
 *   is kept for absolute/relative spelling parity (BUG-784).
 */
export function slugifyIngestSource(sourceRef: string | undefined, fallback = '', anchorRoot?: string): string {
  const raw = (sourceRef ?? '').trim()
  const hashless = raw.split('#')[0] ?? ''
  const queryAt = hashless.indexOf('?')
  const pathPart = (queryAt === -1 ? hashless : hashless.slice(0, queryAt)).replaceAll('\\', '/')
  const query = queryAt === -1 ? '' : hashless.slice(queryAt + 1)
  const segments = pathPart.split('/').filter(Boolean)
  let tail = segments.pop() ?? ''
  if (tail === '') {
    return fallback
      .replace(/\.[a-z0-9]{1,8}$/iu, '')
      .replace(/[^a-z0-9\u4e00-\u9fff-]+/giu, '-')
      .replace(/^-+|-+$/gu, '')
      .toLowerCase()
      .slice(0, 48)
  }
  // BUG-689 + BUG-784: EVERY conventional leaf name (not only README.md) carries its source
  // directory context; two bundles both shipping report.md must not share one source slug.
  // The trailing-context hash is spelling-insensitive (absolute/relative paths agree) yet still
  // separates two sources whose immediate parent directory happens to share a name.
  const parent = segments[segments.length - 1] ?? ''
  const readable = (parent === '' ? tail : `${parent}-${tail}`)
    .replace(/\.[a-z0-9]{1,8}$/iu, '')
    .replace(/[^a-z0-9\u4e00-\u9fff-]+/giu, '-')
    .replace(/^-+|-+$/gu, '')
    .toLowerCase()
  // BUG-854: with a desk anchor hash the full desk-relative path (deep deliverable trees no
  // longer collide on their last two directory names). Without an anchor keep the historical
  // last-two-segment window so absolute/relative spellings still agree (BUG-784).
  let contextSegments = segments.slice(-2)
  if (anchorRoot !== undefined) {
    const anchored = anchoredSourcePath(pathPart, anchorRoot)
    if (anchored === undefined) {
      contextSegments = segments
    } else {
      const anchoredSegments = anchored.split('/').filter(Boolean)
      const anchoredTail = anchoredSegments.pop()
      if (anchoredTail !== undefined && anchoredTail !== '') {
        tail = anchoredTail
        contextSegments = anchoredSegments
      }
    }
  }
  const digest = sourceContextDigest(contextSegments, tail, query)
  const prefix = readable.slice(0, 48 - 7).replace(/-+$/u, '')
  return prefix === '' ? digest : `${prefix}-${digest}`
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
