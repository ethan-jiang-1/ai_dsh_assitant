/**
 * First-class declarative knowledge collections & refined Lite-IFC path classification (P3a).
 *
 * Clearly separates dynamic subjective Memory (`MEMORY.md`, <= 200 lines) from objective read-only
 * Knowledge Collections (`shared/knowledge/`, `advisors/<id>/knowledge/`, or mounted directories),
 * each stamped with `classification` (`public | internal | confidential`) and `trust`
 * (`curated | external-untrusted`).
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/knowledge/catalog
 */
import { homedir } from 'node:os'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  SafeBoundaryFs,
  openExistingBoundaryOrAbsent,
  type BoundedFileStat,
  type BoundaryDirEntry,
} from '../safety/fs.ts'
import { asRelativePath, expandTildePath, type RelativePath } from '../safety/paths.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import {
  assertAllowedExternalRoot,
  isInsideDir,
  resolveCanonicalSync,
  type ExternalRootBoundaries,
} from '../ifc/paths.ts'
import {
  KNOWLEDGE_CLASSIFICATIONS,
  KNOWLEDGE_TRUST_LEVELS,
  type AuthorizedDir,
  type CabinetPresetId,
  type ClearanceLevel,
  type KnowledgeClassification,
  type KnowledgeCollectionSpec,
  type KnowledgeScope,
  type KnowledgeTrust,
  type SeatSpec,
} from '../roster/types.ts'
import type { ResolvedKnowledgeCollection } from '../types.ts'

export type { ResolvedKnowledgeCollection } from '../types.ts'

export const KNOWLEDGE_INDEX_FILE = 'index.yaml'
export const KNOWLEDGE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/u

const COLLECTION_KEYS = new Set([
  '$schema',
  'id',
  'title',
  'description',
  'scope',
  'path',
  'classification',
  'trust',
  'readOnly',
])

const SCOPES = new Set<KnowledgeScope>(['shared', 'seat', 'mount'])
const CLASSIFICATIONS = new Set<KnowledgeClassification>(KNOWLEDGE_CLASSIFICATIONS)
const TRUSTS = new Set<KnowledgeTrust>(KNOWLEDGE_TRUST_LEVELS)

const READABLE_DOC_EXTS = new Set([
  '.md', '.markdown', '.txt', '.csv', '.tsv', '.json', '.jsonl', '.yml', '.yaml',
  '.docx', '.xlsx', '.pptx', '.pdf', '.html', '.htm', '.xml',
])

const CASE_FOLDING_PLATFORMS = new Set<NodeJS.Platform>(['darwin', 'win32'])

export interface KnowledgePathMatch {
  readonly matched: boolean
  readonly collection?: ResolvedKnowledgeCollection
  readonly classification?: KnowledgeClassification
  readonly trust?: KnowledgeTrust
  readonly readOnly?: boolean
}

function expandMountPath(raw: string, userHome?: string): string {
  return expandTildePath(raw, userHome ?? homedir())
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Normalize a collection-relative path: strip `.` segments and duplicate/trailing separators.
 * Returns `undefined` for empty, absolute, drive-letter or `..`-escaping spellings. `.`/`./`
 * normalize to the collection root (`'.'`) — BUG-792: `./market` is the same path as `market`.
 */
export function normalizeSafeRelativeSubpath(raw: string): string | undefined {
  const norm = raw.trim().replaceAll('\\', '/')
  if (norm === '' || norm.startsWith('/') || /^[a-zA-Z]:/u.test(norm)) return undefined
  const parts: string[] = []
  for (const part of norm.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') return undefined
    parts.push(part)
  }
  return parts.length === 0 ? '.' : parts.join('/')
}

export function isSafeRelativeSubpath(raw: string): boolean {
  return normalizeSafeRelativeSubpath(raw) !== undefined
}

/** True when a `classification`/`trust` field is present with a value outside the enum (BUG-786). */
export function hasUnknownKnowledgeEnum(value: unknown): boolean {
  if (!isPlainRecord(value)) return false
  return (value.classification !== undefined && !CLASSIFICATIONS.has(value.classification as KnowledgeClassification))
    || (value.trust !== undefined && !TRUSTS.has(value.trust as KnowledgeTrust))
}

export interface KnowledgeIndexCollectionEntry {
  readonly id: string
  readonly title: string
  /** Normalized collection-root-relative path (`'.'` for the root itself). */
  readonly path: string
  readonly record: Record<string, unknown>
}

export interface ParsedKnowledgeIndexCollections {
  readonly entries: readonly KnowledgeIndexCollectionEntry[]
  readonly invalidCount: number
}

/**
 * Single parser for `index.yaml` `collections[]` entries, shared by discovery and ingest-target
 * (BUG-790 / BUG-957): both paths must agree on which declarations are real collections and count
 * malformed sibling entries so callers fail closed instead of dropping `excludedRoots`.
 */
export function parseKnowledgeIndexCollections(
  doc: Record<string, unknown>,
  rootDir: string,
): ParsedKnowledgeIndexCollections {
  if (!Array.isArray(doc.collections)) return { entries: [], invalidCount: 0 }
  const out: KnowledgeIndexCollectionEntry[] = []
  let invalidCount = 0
  const canonicalRoot = resolveCanonicalSync(rootDir, rootDir)
  for (const item of doc.collections) {
    if (!isPlainRecord(item)) {
      invalidCount += 1
      continue
    }
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const title = typeof item.title === 'string' ? item.title.trim() : ''
    if (!KNOWLEDGE_ID_RE.test(id) || title === '') {
      invalidCount += 1
      continue
    }
    const rawPath = typeof item.path === 'string' && item.path.trim() !== '' ? item.path.trim() : '.'
    const path = normalizeSafeRelativeSubpath(rawPath)
    if (path === undefined) {
      invalidCount += 1
      continue
    }
    const colAbs = path === '.' ? rootDir : resolve(rootDir, path)
    if (!isInsideDir(resolveCanonicalSync(colAbs, rootDir), canonicalRoot)) {
      invalidCount += 1
      continue
    }
    out.push({ id, title, path, record: item })
  }
  return { entries: out, invalidCount }
}

/**
 * BUG-783: `isForbiddenAuthorizedDir` only refuses candidates that COVER `<dataDir>/advisors`
 * (BUG-678). A `scope: mount` root that sits INSIDE `advisors/<other>/knowledge` was therefore
 * admitted — an external seat could mount another seat's confidential knowledge and get its hits
 * labelled `public`. The `advisors/` tree is a private-seat boundary (security contract §1.2), so
 * a mount root may neither equal nor descend into it. Checked at validation and at resolution.
 */
function advisorsTreeMountRefusal(candidate: string, dataDir: string | undefined): string | undefined {
  if (dataDir === undefined) return undefined
  const advisorsRoot = resolve(dataDir, 'advisors')
  const canonicalAdvisors = resolveCanonicalSync(advisorsRoot, dataDir)
  const lexical = resolve(candidate)
  const canonical = resolveCanonicalSync(candidate, candidate)
  const caseFold = process.platform === 'darwin' || process.platform === 'win32'
  const fold = (value: string): string => (caseFold ? value.toLowerCase() : value)
  if (isInsideDir(fold(lexical), fold(advisorsRoot)) || isInsideDir(fold(canonical), fold(canonicalAdvisors))) {
    return `cabinet advisors directory "${advisorsRoot}" is a private seat tree and cannot be mounted as a knowledge collection`
  }
  return undefined
}

/** Validate a single declarative `KnowledgeCollectionSpec` with physical clearance enforcement. */
export function validateKnowledgeCollection(
  raw: unknown,
  preset: CabinetPresetId,
  clearance: ClearanceLevel,
  label: string,
  boundaries?: ExternalRootBoundaries,
): ReadResult<KnowledgeCollectionSpec> {
  if (!isPlainRecord(raw)) return corrupt(`${label} must be a mapping`)
  const extra = Object.keys(raw).filter(k => !COLLECTION_KEYS.has(k))
  if (extra.length > 0) return corrupt(`${label} has unknown key(s): ${extra.join(', ')}`)

  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!KNOWLEDGE_ID_RE.test(id)) return corrupt(`${label}.id "${id}" must match ${KNOWLEDGE_ID_RE.source}`)

  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (title === '' || title.length > 80) return corrupt(`${label}.title must be a non-empty string (<= 80 chars)`)

  let description: string | undefined
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string' || raw.description.trim().length > 240) {
      return corrupt(`${label}.description must be a string (<= 240 chars)`)
    }
    const clean = raw.description.trim()
    if (clean !== '') description = clean
  }

  const scope = raw.scope as KnowledgeScope
  if (!SCOPES.has(scope)) return corrupt(`${label}.scope must be "shared", "seat", or "mount"`)

  const rawPath = typeof raw.path === 'string' ? raw.path.trim() : ''
  if (rawPath === '') return corrupt(`${label}.path must be a non-empty path`)
  if (scope === 'mount') {
    const expanded = expandMountPath(rawPath, boundaries?.userHome)
    if (!isAbsolute(expanded)) return corrupt(`${label}.path must be an absolute (or ~/...) path for scope "mount"`)
    // BUG-652: a mount root is externally supplied data, so it must clear the same host boundaries
    // that `authorizedDirs` clears, plus credential paths and operating-system roots.
    const refusal = assertAllowedExternalRoot(expanded, boundaries)
    if (refusal !== undefined) {
      return corrupt(
        `${label}.path "${rawPath}" cannot be mounted as a knowledge collection: ${refusal}. `
        + 'Mount a dedicated data directory instead (e.g. /Volumes/Team-Handbook), '
        + 'or grant access through seat `authorizedDirs` with an explicit `mode`/`classification`.',
      )
    }
    const advisorsRefusal = advisorsTreeMountRefusal(expanded, boundaries?.dataDir)
    if (advisorsRefusal !== undefined) {
      return corrupt(
        `${label}.path "${rawPath}" cannot be mounted as a knowledge collection: ${advisorsRefusal}. `
        + 'Mount a dedicated data directory outside <dataDir>/advisors instead, '
        + 'or use `scope: seat` for this seat\'s own knowledge.',
      )
    }
  } else if (normalizeSafeRelativeSubpath(rawPath) === undefined) {
    return corrupt(`${label}.path "${rawPath}" must be a safe relative path under <cabinetHome>`)
  }

  const classification = raw.classification as KnowledgeClassification
  if (!CLASSIFICATIONS.has(classification)) {
    return corrupt(`${label}.classification must be "public", "internal", or "confidential"`)
  }
  if ((preset === 'cabinet-external' || clearance === 'internal') && classification === 'confidential') {
    return corrupt(`${label}: ${preset} (${clearance}) cannot bind confidential knowledge collection "${id}"`)
  }

  const trust = (raw.trust === undefined ? 'curated' : raw.trust) as KnowledgeTrust
  if (!TRUSTS.has(trust)) {
    return corrupt(`${label}.trust must be "curated" or "external-untrusted"`)
  }

  if (raw.readOnly !== undefined && raw.readOnly !== true) {
    return corrupt(`${label}.readOnly must be true when specified`)
  }

  return ok({
    id,
    title,
    ...(description !== undefined ? { description } : {}),
    scope,
    path: scope === 'mount'
      ? expandMountPath(rawPath, boundaries?.userHome)
      : (normalizeSafeRelativeSubpath(rawPath) ?? rawPath.replaceAll('\\', '/')),
    classification,
    trust,
    readOnly: true,
  })
}

/** Validate an array of `KnowledgeCollectionSpec` declarations on a seat or pack. */
export function validateSeatKnowledge(
  raw: unknown,
  preset: CabinetPresetId,
  clearance: ClearanceLevel,
  label: string,
  boundaries?: ExternalRootBoundaries,
  options?: {
    /**
     * Whether `scope: mount` declarations are admissible here. Pack blueprints pass `false`
     * (BUG-652): a third-party blueprint must not be able to point a seat at host directories;
     * only the principal's own `cabinet.yaml` may declare a mount, and only past the root fences.
     */
    readonly allowMount?: boolean
  },
): ReadResult<readonly KnowledgeCollectionSpec[] | undefined> {
  if (raw === undefined) return ok(undefined)
  if (!Array.isArray(raw)) return corrupt(`${label}.knowledge must be an array`)
  const out: KnowledgeCollectionSpec[] = []
  const seen = new Set<string>()
  for (let i = 0; i < raw.length; i += 1) {
    const res = validateKnowledgeCollection(raw[i], preset, clearance, `${label}.knowledge[${i}]`, boundaries)
    if (res.kind !== 'ok') return res
    if (seen.has(res.value.id)) {
      return corrupt(`${label}.knowledge has duplicate collection id "${res.value.id}"`)
    }
    if (res.value.scope === 'mount' && options?.allowMount === false) {
      return corrupt(
        `${label}.knowledge "${res.value.id}" must not use scope "mount": \
blueprint packs cannot bind host directories. \
Declare the mount in <cabinetHome>/cabinet.yaml (principal-owned) instead.`,
      )
    }
    seen.add(res.value.id)
    out.push(res.value)
  }
  return ok(out)
}

/** Walk readable non-hidden, non-symlink files inside `rootDir`, skipping `KNOWLEDGE_INDEX_FILE`. */
export function walkKnowledgeDirectoryTree(
  rootDir: string,
  opts: {
    readonly maxDepth?: number
    readonly sortEntries?: boolean
    readonly shouldStop?: () => boolean
    readonly onFile: (fullPath: string, name: string, st: BoundedFileStat) => void
  },
): void {
  // BUG-855: no silent default depth cap — a knowledge collection's whole tree is searchable.
  const opened = SafeBoundaryFs.open({ root: resolve(rootDir), label: 'knowledge collection root' })
  if (opened.kind !== 'ok') return
  opened.value.walkFiles({
    ...(opts.maxDepth !== undefined ? { maxDepth: opts.maxDepth } : {}),
    ...(opts.sortEntries !== undefined ? { sortEntries: opts.sortEntries } : {}),
    ...(opts.shouldStop !== undefined ? { shouldStop: opts.shouldStop } : {}),
    skipHidden: true,
    onFile: (relPath, name, stat) => {
      if (name === KNOWLEDGE_INDEX_FILE) return
      opts.onFile(join(rootDir, relPath), name, stat)
    },
  })
}

/** Count readable non-index document files under `rootDir` (bounded walk, skips symlinks). */
export function countKnowledgeDocuments(rootDir: string, maxWalk = 400): number {
  let count = 0
  let visited = 0
  walkKnowledgeDirectoryTree(rootDir, {
    shouldStop: () => visited >= maxWalk,
    onFile: (_full, name) => {
      visited += 1
      if (READABLE_DOC_EXTS.has(extname(name).toLowerCase())) count += 1
    },
  })
  return count
}

interface DiscoverDirDefaults {
  readonly defaultId: string
  readonly defaultTitle: string
  readonly defaultDescription: string
  readonly scope: 'shared' | 'seat'
  readonly relDir: string
  readonly defaultClassification: KnowledgeClassification
  readonly defaultTrust: KnowledgeTrust
}

/**
 * Open `<dataDir>/<relDir>` as a bounded directory. Returns undefined when the directory is missing,
 * symlinked, unreadable, or not a directory (the pre-boundary `existsSync`/`lstat` contract).
 */
function openKnowledgeDirectoryBoundary(
  dataDir: string,
  relDir: string,
): { readonly fs: SafeBoundaryFs; readonly rel: RelativePath; readonly entries: readonly BoundaryDirEntry[] } | undefined {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // fail-open-ok: read-only discovery; pre-boundary existsSync/lstat contract | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return undefined
  const rel = asRelativePath(relDir)
  // fail-open-ok: read-only discovery; pre-boundary existsSync/lstat contract | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (rel.kind !== 'ok') return undefined
  const listed = opened.value.listEntries(rel.value)
  // fail-open-ok: read-only discovery; pre-boundary existsSync/lstat contract | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (listed.kind !== 'ok') return undefined
  return { fs: opened.value, rel: rel.value, entries: listed.value }
}

/** Discover knowledge collection(s) declared via `index.yaml` or implicit docs inside a directory. */
export function discoverKnowledgeDirectory(
  dataDir: string,
  defaults: DiscoverDirDefaults,
): readonly ResolvedKnowledgeCollection[] {
  const absDir = resolve(dataDir, defaults.relDir)
  const directory = openKnowledgeDirectoryBoundary(dataDir, defaults.relDir)
  if (directory === undefined) return []
  const fs = directory.fs
  const indexRel = asRelativePath(`${defaults.relDir}/${KNOWLEDGE_INDEX_FILE}`)
  if (indexRel.kind !== 'ok') throw new Error(indexRel.reason)

  const canonicalDir = resolveCanonicalSync(absDir, dataDir)
  const defaultCollection = (
    classification: KnowledgeClassification,
    trust: KnowledgeTrust,
    docCount: number,
  ): readonly ResolvedKnowledgeCollection[] => [{
    id: defaults.defaultId,
    title: defaults.defaultTitle,
    description: defaults.defaultDescription,
    scope: defaults.scope,
    untrustedFiles: [],
    path: defaults.relDir,
    rootPath: canonicalDir,
    classification,
    trust,
    readOnly: true,
    docCount,
    source: 'discovered',
  }]
  const indexSt = fs.resolveRegularFile(indexRel.value)
  if (indexSt.kind !== 'absent') {
    const lockedDown = (): readonly ResolvedKnowledgeCollection[] => {
      // BUG-688: a present-but-unreadable index.yaml must never fall back to permissive defaults
      // (internal / curated). Lock the directory down until the owner repairs the index.
      const docCount = countKnowledgeDocuments(absDir)
      return docCount === 0 ? [] : defaultCollection('confidential', 'external-untrusted', docCount)
    }
    // BUG-957: symlinked or non-regular index.yaml fails closed instead of hijacking metadata.
    if (indexSt.kind !== 'ok') return lockedDown()
    const parsed = fs.readYaml<unknown>(indexRel.value, (v): v is unknown => v !== undefined)
    if (parsed.kind !== 'ok' || !isPlainRecord(parsed.value)) return lockedDown()
    const raw = parsed.value
    // BUG-852: a present-but-wrong-shape `collections` key is a present-but-unparseable
    // declaration, not "no collections". Lock the whole index down (same as BUG-786) instead
    // of falling through to the permissive single-collection internal/curated defaults.
    if (Object.hasOwn(raw, 'collections') && !Array.isArray(raw.collections)) return lockedDown()
    if (hasUnknownKnowledgeEnum(raw)) return lockedDown()
    if (Array.isArray(raw.collections)) {
      // BUG-786: a present-but-invalid enum is an unparseable declaration — lock the whole index
      // down rather than silently falling back to the permissive internal/curated defaults.
      if (raw.collections.some(item => hasUnknownKnowledgeEnum(item))) return lockedDown()
      const parsedCols = parseKnowledgeIndexCollections(raw, absDir)
      // BUG-957: dropping malformed sibling entries would erase `excludedRoots` from a parent
      // `path: '.'` collection and expose confidential subtrees as public.
      if (parsedCols.invalidCount > 0) return lockedDown()
      const topCls = CLASSIFICATIONS.has(raw.classification as KnowledgeClassification)
        ? (raw.classification as KnowledgeClassification)
        : undefined
      const topTrust = TRUSTS.has(raw.trust as KnowledgeTrust)
        ? (raw.trust as KnowledgeTrust)
        : undefined
      const clsRank: Record<KnowledgeClassification, number> = { public: 0, internal: 1, confidential: 2 }
      const out: ResolvedKnowledgeCollection[] = []
      for (const entry of parsedCols.entries) {
        const item = entry.record
        const id = entry.id
        const title = entry.title
        const subPath = entry.path
        const colAbs = subPath === '.' ? absDir : resolve(absDir, subPath)
        const itemCls = CLASSIFICATIONS.has(item.classification as KnowledgeClassification)
          ? (item.classification as KnowledgeClassification)
          : defaults.defaultClassification
        const cls: KnowledgeClassification = topCls !== undefined && clsRank[topCls] > clsRank[itemCls]
          ? topCls
          : itemCls
        const itemTrust = TRUSTS.has(item.trust as KnowledgeTrust)
          ? (item.trust as KnowledgeTrust)
          : defaults.defaultTrust
        const trust: KnowledgeTrust = topTrust === 'external-untrusted' ? 'external-untrusted' : itemTrust
        const relDisplay = relative(resolve(dataDir), colAbs).replaceAll('\\', '/') || defaults.relDir
        out.push({
          id,
          title,
          description: typeof item.description === 'string' ? item.description.trim() : '',
          scope: defaults.scope,
          path: relDisplay,
          rootPath: resolveCanonicalSync(colAbs, dataDir),
          classification: cls,
          trust,
          // BUG-676: per-entry untrustedFiles are relative to that entry's collection root;
          // a legacy top-level list was written by the old ingest and stays a union, never a drop.
          untrustedFiles: [
            ...new Set([
              ...resolveUntrustedFiles(colAbs, item.untrustedFiles),
              ...resolveUntrustedFiles(absDir, raw.untrustedFiles),
            ]),
          ],
          readOnly: true,
          docCount: countKnowledgeDocuments(colAbs),
          source: 'discovered',
        })
      }
      if (out.length > 0) {
        // BUG-856 follow-up: two entries with the same normalized root must not weaken each
        // other's metadata. Merge equal-root classification/trust/untrustedFiles to the
        // strictest declaration before computing nested exclusions (a public alias must not
        // mask a confidential sibling).
        const byRoot = new Map<string, ResolvedKnowledgeCollection[]>()
        for (const col of out) byRoot.set(col.rootPath, [...(byRoot.get(col.rootPath) ?? []), col])
        const mergedOut = out.map((col) => {
          const group = byRoot.get(col.rootPath) ?? [col]
          if (group.length < 2) return col
          const strictest: KnowledgeClassification = group.some(c => c.classification === 'confidential')
            ? 'confidential'
            : group.some(c => c.classification === 'internal') ? 'internal' : 'public'
          const anyUntrusted = group.some(c => c.trust === 'external-untrusted')
          return {
            ...col,
            classification: strictest,
            trust: anyUntrusted ? ('external-untrusted' as const) : col.trust,
            untrustedFiles: [...new Set(group.flatMap(c => c.untrustedFiles))],
          }
        })
        // BUG-677: a parent collection (e.g. path ".") must not enumerate nested collections.
        return mergedOut.map((col) => {
          const excludedRoots = mergedOut
            .filter(other => other !== col && other.rootPath !== col.rootPath && isInsideDir(other.rootPath, col.rootPath))
            .map(other => other.rootPath)
          return excludedRoots.length > 0 ? { ...col, excludedRoots } : col
        })
      }
      return lockedDown()
    }
    if (hasUnknownKnowledgeEnum(raw)) return lockedDown()
    // Single-collection index.yaml (`{ id, title, description, classification, trust }`)
    const id = typeof raw.id === 'string' && KNOWLEDGE_ID_RE.test(raw.id.trim())
      ? raw.id.trim()
      : defaults.defaultId
    const title = typeof raw.title === 'string' && raw.title.trim() !== ''
      ? raw.title.trim()
      : defaults.defaultTitle
    const description = typeof raw.description === 'string' && raw.description.trim() !== ''
      ? raw.description.trim()
      : defaults.defaultDescription
    const cls = CLASSIFICATIONS.has(raw.classification as KnowledgeClassification)
      ? (raw.classification as KnowledgeClassification)
      : defaults.defaultClassification
    const trust = TRUSTS.has(raw.trust as KnowledgeTrust)
      ? (raw.trust as KnowledgeTrust)
      : defaults.defaultTrust
    return [{
      id,
      title,
      description,
      scope: defaults.scope,
      path: defaults.relDir,
      rootPath: canonicalDir,
      classification: cls,
      trust,
      untrustedFiles: resolveUntrustedFiles(absDir, raw.untrustedFiles),
      readOnly: true,
      docCount: countKnowledgeDocuments(absDir),
      source: 'discovered',
    }]
  }

  const docCount = countKnowledgeDocuments(absDir)
  if (docCount === 0) return []
  return defaultCollection(defaults.defaultClassification, defaults.defaultTrust, docCount)
}

function isPermittedForSeat(seat: SeatSpec, classification: KnowledgeClassification): boolean {
  if (seat.preset === 'cabinet-external' || seat.clearance === 'internal') {
    return classification !== 'confidential'
  }
  return true
}

export interface ResolveSeatKnowledgeOptions {
  readonly dataDir: string
  readonly seat: SeatSpec
  /**
   * Host identities every explicit mount root must clear (BUG-652). Omitted boundaries still reject
   * credential paths and operating-system roots; supplying them additionally rejects `~`/`<dshHome>`.
   */
  readonly boundaries?: ExternalRootBoundaries
  /** Optional shared collections from `pack.yaml`. */
  readonly sharedKnowledge?: readonly KnowledgeCollectionSpec[]
  /**
   * Optional `scope: 'mount'` declarations from OTHER seats in the manifest (BUG-887):
   * included solely as monotonic floor & nested `excludedRoots` inputs, never exposed to `seat`.
   */
  readonly otherSeatsKnowledge?: readonly KnowledgeCollectionSpec[]
  /**
   * Optional `authorizedDirs` declarations from OTHER seats in the manifest (B2-P2-3): confidential
   * entries (including an omitted classification, which defaults to confidential) contribute only
   * as monotonic floor and `excludedRoots` inputs, never exposed to `seat`.
   */
  readonly otherSeatsAuthorizedDirs?: readonly AuthorizedDir[]
  /** When true, also includes writable `advisors/<seatId>/topics/` as `${seat.id}-topics` for unified `kb_search`. */
  readonly includeTopics?: boolean
}

const CLASSIFICATION_RANK: Readonly<Record<KnowledgeClassification, number>> = {
  public: 0,
  internal: 1,
  confidential: 2,
}

function stricterClassification(a: KnowledgeClassification, b: KnowledgeClassification): KnowledgeClassification {
  return CLASSIFICATION_RANK[b] > CLASSIFICATION_RANK[a] ? b : a
}

/**
 * Resolve every knowledge collection a seat is permitted to access, enforcing physical clearance
 * ceilings (`cabinet-external` / `internal` NEVER receive `confidential` collections).
 */
export function resolveSeatKnowledgeCollections(
  options: ResolveSeatKnowledgeOptions,
): readonly ResolvedKnowledgeCollection[] {
  const {
    dataDir,
    seat,
    sharedKnowledge,
    otherSeatsKnowledge,
    otherSeatsAuthorizedDirs,
    includeTopics = false,
    boundaries,
  } = options
  const byId = new Map<string, ResolvedKnowledgeCollection>()
  // Every discovered / pack / seat / other-seat collection participates in the order-independent
  // monotonic floor and `excludedRoots` pass at the single exit (BUG-782, BUG-846, BUG-887, BUG-888).
  const floorCollections: ResolvedKnowledgeCollection[] = []
  const registerEntry = (col: ResolvedKnowledgeCollection): void => {
    floorCollections.push(col)
    const existing = byId.get(col.id)
    if (existing?.source === 'pack' && col.source === 'seat') return
    byId.set(col.id, col)
  }

  // 1. Discovered `shared/knowledge/`
  for (const col of discoverKnowledgeDirectory(dataDir, {
    defaultId: 'shared-knowledge',
    defaultTitle: '共享知识库',
    defaultDescription: '跨幕僚共享的口径、规范与参考资料。',
    scope: 'shared',
    relDir: 'shared/knowledge',
    defaultClassification: 'internal',
    defaultTrust: 'curated',
  })) {
    registerEntry(col)
  }

  // BUG-652: validation is the UX gate; this is the enforcement gate. Historic `cabinet.yaml`,
  // concurrently edited files and pack-level declarations never pass through `validateSeatKnowledge`,
  // so a forbidden mount root is dropped here even if it was declared earlier.
  const toExplicitCollection = (
    spec: KnowledgeCollectionSpec,
    source: 'pack' | 'seat',
  ): ResolvedKnowledgeCollection | undefined => {
    const abs = spec.scope === 'mount' ? expandMountPath(spec.path, boundaries?.userHome) : resolve(dataDir, spec.path)
    if (spec.scope === 'mount' && assertAllowedExternalRoot(abs, boundaries) !== undefined) return undefined
    // BUG-783: the runtime half of the advisors-tree mount fence (validation half is above).
    if (spec.scope === 'mount' && advisorsTreeMountRefusal(abs, dataDir) !== undefined) return undefined
    const canonicalAbs = resolveCanonicalSync(abs, dataDir)
    // BUG-678: only a mount may point outside the host's own knowledge roots. An explicit
    // `shared`/`seat` spec must stay inside its proper root (e.g. `shared/confidential` is
    // not a shared knowledge collection).
    if (spec.scope === 'shared') {
      const sharedKnowledgeRoot = resolveCanonicalSync(join(dataDir, 'shared', 'knowledge'), dataDir)
      if (!isInsideDir(canonicalAbs, sharedKnowledgeRoot)) return undefined
    } else if (spec.scope === 'seat') {
      const seatKnowledgeRoot = resolveCanonicalSync(join(dataDir, 'advisors', seat.id, 'knowledge'), dataDir)
      if (!isInsideDir(canonicalAbs, seatKnowledgeRoot)) return undefined
    }
    return {
      id: spec.id,
      title: spec.title,
      description: spec.description ?? '',
      scope: spec.scope,
      path: spec.path,
      rootPath: canonicalAbs,
      classification: spec.classification,
      trust: spec.trust,
      untrustedFiles: [],
      readOnly: true,
      docCount: countKnowledgeDocuments(abs),
      source,
    }
  }

  // 2. Explicit pack-level shared collections (if any)
  for (const spec of sharedKnowledge ?? []) {
    const col = toExplicitCollection(spec, 'pack')
    if (col !== undefined) registerEntry(col)
  }

  // 3. Discovered seat-private `advisors/<seatId>/knowledge/`
  const seatKnowledgeRel = `advisors/${seat.id}/knowledge`
  for (const col of discoverKnowledgeDirectory(dataDir, {
    defaultId: `${seat.id}-knowledge`,
    defaultTitle: `${seat.displayName}专属知识库`,
    defaultDescription: `${seat.displayName}的领域准则与参考文档。`,
    scope: 'seat',
    relDir: seatKnowledgeRel,
    defaultClassification: seat.clearance === 'confidential' ? 'confidential' : 'internal',
    defaultTrust: 'curated',
  })) {
    registerEntry(col)
  }

  // 4. Explicit `seat.knowledge` declarations (may override metadata or mount external read-only dirs)
  for (const spec of seat.knowledge ?? []) {
    const col = toExplicitCollection(spec, 'seat')
    if (col !== undefined) registerEntry(col)
  }

  // 4b. Other seats' `mount` / `shared` declarations contribute ONLY to floor/exclusion calculation.
  for (const spec of otherSeatsKnowledge ?? []) {
    if (spec.scope !== 'mount' && spec.scope !== 'shared') continue
    const col = toExplicitCollection(spec, 'seat')
    if (col !== undefined) floorCollections.push(col)
  }

  // 4c. Other seats' confidential `authorizedDirs` (B2-P2-3): a seat that greps/skips a shared
  // parent must see them as an exclusion, and a same-root declaration must inherit their floor.
  for (const dir of otherSeatsAuthorizedDirs ?? []) {
    if (dir.classification !== undefined && dir.classification !== 'confidential') continue
    floorCollections.push({
      id: `sibling-authorized-${String(floorCollections.length)}`,
      title: '',
      description: '',
      scope: 'seat',
      path: dir.path,
      rootPath: resolveCanonicalSync(expandMountPath(dir.path, boundaries?.userHome), dataDir),
      classification: 'confidential',
      trust: dir.trust ?? 'curated',
      untrustedFiles: [],
      readOnly: true,
      docCount: 0,
      source: 'seat',
    })
  }

  // 5. Optional seat-private `advisors/<seatId>/topics/` folded into unified `kb_search`.
  // BUG-652: `discoverKnowledgeDirectory` refuses a symlinked root; this branch did not, so
  // `advisors/<A>/topics -> advisors/<B>/topics` served B's private notes under A's clearance.
  if (includeTopics) {
    const topicsRel = `advisors/${seat.id}/topics`
    const topicsAbs = resolve(dataDir, topicsRel)
    const topicsDirectory = openKnowledgeDirectoryBoundary(dataDir, topicsRel)
    if (topicsDirectory !== undefined) {
      const docCount = countKnowledgeDocuments(topicsAbs)
      if (docCount > 0) {
        registerEntry({
          id: `${seat.id}-topics`,
          title: `${seat.displayName}主题档案`,
          description: '席位长期主题笔记（topics/*.md）。',
          scope: 'seat',
          path: topicsRel,
          rootPath: resolveCanonicalSync(topicsAbs, dataDir),
          classification: seat.clearance === 'confidential' ? 'confidential' : 'internal',
          trust: 'curated',
          untrustedFiles: [],
          readOnly: false,
          docCount,
          source: 'topics',
        })
      }
    }
  }

  // Single order-independent exit pass (BUG-782 / BUG-846 / BUG-887 / BUG-888):
  // - Inherit classification, trust, and untrustedFiles from ALL same-root or ancestor collections
  //   across discovered, pack, sibling seat, and other-seat mounts.
  // - Filter by seat clearance AFTER raising floors (so a public entry sharing a confidential root
  //   or nested inside one can never reach an external/internal seat).
  // - Recompute `excludedRoots` from ALL resolved roots (including clearance-filtered & other-seat mounts).
  const allRoots = [...new Set(floorCollections.map(c => c.rootPath))]
  const result: ResolvedKnowledgeCollection[] = []
  for (const col of byId.values()) {
    const covering = floorCollections.filter(
      other => other.rootPath === col.rootPath || isInsideDir(col.rootPath, other.rootPath),
    )
    const mergedClassification = covering.reduce<KnowledgeClassification>(
      (acc, other) => stricterClassification(acc, other.classification),
      col.classification,
    )
    if (!isPermittedForSeat(seat, mergedClassification)) continue
    const mergedTrust: KnowledgeTrust = covering.some(other => other.trust === 'external-untrusted')
      ? 'external-untrusted'
      : col.trust
    const mergedUntrustedFiles = [...new Set(covering.flatMap(other => other.untrustedFiles))]
    const excluded = new Set<string>(col.excludedRoots ?? [])
    for (const root of allRoots) {
      if (root !== col.rootPath && isInsideDir(root, col.rootPath)) excluded.add(root)
    }
    result.push({
      ...col,
      classification: mergedClassification,
      trust: mergedTrust,
      untrustedFiles: mergedUntrustedFiles,
      ...(excluded.size === 0 ? {} : { excludedRoots: [...excluded].sort() }),
    })
  }
  return result
}

/**
 * Resolve the `untrustedFiles` registry of one `index.yaml` into canonical absolute paths (BUG-660).
 * Entries are collection-root-relative POSIX paths; unparseable or escaping entries are dropped.
 * @param collectionRoot - Absolute collection root the entries are relative to.
 * @param raw - Raw `untrustedFiles` value from the YAML document.
 * @returns Canonical absolute paths of individually untrusted documents.
 */
export function resolveUntrustedFiles(collectionRoot: string, raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const rel = normalizeSafeRelativeSubpath(item)
    if (rel === undefined || rel === '.') continue
    out.push(resolveCanonicalSync(resolve(collectionRoot, rel), collectionRoot))
  }
  return out
}

/**
 * Effective trust of ONE document inside a collection: the collection's own level, raised to
 * `external-untrusted` when the document is individually registered (BUG-660).
 * @param collection - Resolved collection the document belongs to.
 * @param canonicalPath - Canonical absolute path of the document.
 * @returns Trust level to attach to this document.
 */
export function fileTrustForCollection(
  collection: ResolvedKnowledgeCollection,
  canonicalPath: string,
  caseInsensitiveFs?: boolean,
): KnowledgeTrust {
  if (collection.trust === 'external-untrusted') return 'external-untrusted'
  const caseFold = caseInsensitiveFs ?? CASE_FOLDING_PLATFORMS.has(process.platform)
  const fold = (value: string): string => (caseFold ? value.toLowerCase() : value)
  const target = fold(resolveCanonicalSync(canonicalPath, collection.rootPath))
  for (const file of collection.untrustedFiles) {
    if (target === fold(file) || target === fold(resolveCanonicalSync(file, collection.rootPath))) {
      return 'external-untrusted'
    }
  }
  return collection.trust
}

/** Match a canonical file path against resolved knowledge collections (longest root prefix wins). */
export function matchKnowledgeCollectionPath(
  canonicalPath: string,
  collections: readonly ResolvedKnowledgeCollection[],
  caseInsensitiveFs?: boolean,
): KnowledgePathMatch {
  const caseFold = caseInsensitiveFs ?? CASE_FOLDING_PLATFORMS.has(process.platform)
  const fold = (v: string): string => (caseFold ? v.toLowerCase() : v)
  const target = fold(canonicalPath)
  let best: ResolvedKnowledgeCollection | undefined
  for (const col of collections) {
    const root = fold(col.rootPath)
    if (!isInsideDir(target, root)) continue
    if (col.excludedRoots !== undefined && col.excludedRoots.some(excluded => isInsideDir(target, fold(excluded)))) continue
    if (best === undefined || col.rootPath.length > best.rootPath.length) {
      best = col
    }
  }
  if (best === undefined) return { matched: false }
  return {
    matched: true,
    collection: best,
    classification: best.classification,
    trust: fileTrustForCollection(best, canonicalPath),
    readOnly: best.readOnly,
  }
}

/**
 * Render a compact L0 Knowledge Catalog for the frozen system prompt snapshot (B8 cache-safe).
 * Excludes `topics` (already covered by lexical topic recall) and enforces a strict char cap.
 */
export function renderKnowledgeCatalog(
  collections: readonly ResolvedKnowledgeCollection[],
  maxChars = 750,
): string {
  const visible = collections.filter(c => c.source !== 'topics' && c.docCount > 0)
  if (visible.length === 0) return ''
  const clsShort = (c: KnowledgeClassification): string =>
    c === 'confidential' ? 'conf' : (c === 'internal' ? 'int' : 'pub')
  const trustShort = (t: KnowledgeTrust): string =>
    t === 'external-untrusted' ? 'untrusted' : 'curated'

  const lines: string[] = []
  let used = 0
  for (const col of visible) {
    const desc = col.description !== '' ? `: ${Array.from(col.description).slice(0, 32).join('')}` : ''
    const line = `  - \`${col.id}\` (${col.title}|${clsShort(col.classification)}|${trustShort(col.trust)}|${col.path})${desc}`
    if (used + line.length + 1 > maxChars) break
    lines.push(line)
    used += line.length + 1
  }
  return lines.join('\n')
}
