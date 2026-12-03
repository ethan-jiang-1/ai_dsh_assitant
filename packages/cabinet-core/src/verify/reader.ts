/**
 * Safe read-only deliverable bundle reader over {@link SafeBoundaryFs}.
 *
 * Powers the Source-Linked Reader without exposing raw filesystem paths or allowing directory
 * traversal / symlink escapes outside the bound workspace.
 *
 * @module cabinet-core/verify/reader
 */
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'

/** Standard deliverables directory under a desk or project workspace. */
export const DELIVERABLES_ROOT = 'deliverables'

/** Standard bundle manifest filename. */
export const README_NAME = 'README.md'

const MAX_READ_CHARS = 262_144

/** Read-only summary of a prepared deliverable bundle under `<workspace>/deliverables/<folder>`. */
export interface DeliverableBundleView {
  readonly ok: true
  readonly dir: string
  readonly files: readonly string[]
  readonly primaryFile: string
  readonly primaryContent: string
  readonly readmeContent?: string
  readonly citations: readonly string[]
}

/** Read-only single file content inside a bundle or cited workspace source. */
export interface DeliverableFileView {
  readonly ok: true
  readonly path: string
  readonly content: string
  readonly truncated: boolean
  readonly highlightLines?: readonly [number, number]
}

/** Safe refusal envelope when a path is invalid, missing, or attempts boundary escape. */
export interface DeliverableReadError {
  readonly ok: false
  readonly reason: string
  readonly errorCode?: 'not_found' | 'escaped' | 'invalid' | 'unreadable'
}

function validateBundleDir(dir: string): { readonly ok: true; readonly normalized: string } | DeliverableReadError {
  const trimmed = dir.trim().replace(/\/+$/u, '')
  const rel = asRelativePath(trimmed)
  if (rel.kind !== 'ok') return { ok: false, reason: `invalid bundle directory: ${rel.reason}` }
  if (!rel.value.startsWith(`${DELIVERABLES_ROOT}/`) || rel.value === DELIVERABLES_ROOT) {
    return { ok: false, reason: `bundle directory must live under "${DELIVERABLES_ROOT}/"` }
  }
  return { ok: true, normalized: rel.value }
}

function truncateText(text: string): { readonly content: string; readonly truncated: boolean } {
  if (text.length <= MAX_READ_CHARS) return { content: text, truncated: false }
  return { content: `${text.slice(0, MAX_READ_CHARS)}\n\n[truncated at ${String(MAX_READ_CHARS)} chars]`, truncated: true }
}

/** Extract candidate workspace-relative file citations from markdown backticks and links. */
export function extractLocalCitations(markdown: string): string[] {
  const found = new Set<string>()
  const backticks = markdown.matchAll(/`([\p{L}\p{N}_./-]+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?)?)`/gu)
  for (const match of backticks) {
    const candidate = match[1]
    if (candidate !== undefined && !candidate.startsWith('/') && !candidate.includes('..') && candidate.includes('/')) {
      found.add(candidate)
    }
  }
  const links = markdown.matchAll(/\]\(([\p{L}\p{N}_./-]+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?)?)\)/gu)
  for (const match of links) {
    const candidate = match[1]
    if (candidate !== undefined && !candidate.startsWith('/') && !candidate.includes('..')) {
      found.add(candidate)
    }
  }
  return [...found].sort()
}

/**
 * Inspect and read a deliverable bundle inside `workspace`.
 * Refuses any path outside `<workspace>/deliverables/` and excludes symlinks.
 */
export function readDeliverableBundle(
  workspace: string,
  dir: string,
): DeliverableBundleView | DeliverableReadError {
  const valid = validateBundleDir(dir)
  if (!valid.ok) return valid
  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return { ok: false, reason: `workspace unreadable (${opened.kind})` }
  const fs = opened.value
  const relDir = asRelativePath(valid.normalized)
  if (relDir.kind !== 'ok') return { ok: false, reason: relDir.reason }

  const listed = fs.list(relDir.value)
  if (listed.kind !== 'ok') {
    const detail = 'reason' in listed ? listed.reason : listed.kind
    return { ok: false, reason: `bundle unavailable: ${detail}` }
  }

  const files: string[] = []
  for (const entry of listed.value) {
    const child = asRelativePath(`${valid.normalized}/${entry}`)
    if (child.kind !== 'ok') continue
    const probe = fs.readText(child.value)
    if (probe.kind === 'ok') files.push(entry)
  }

  const readmePath = asRelativePath(`${valid.normalized}/${README_NAME}`)
  const readmeRead = readmePath.kind === 'ok' ? fs.readText(readmePath.value) : undefined
  const readmeContent = readmeRead?.kind === 'ok' ? truncateText(readmeRead.value).content : undefined

  const primaryFile = files.find(name => name !== README_NAME && name.toLowerCase().endsWith('.md'))
    ?? (files.includes(README_NAME) ? README_NAME : files[0])
    ?? README_NAME

  let primaryContent = readmeContent ?? ''
  if (primaryFile !== README_NAME) {
    const p = asRelativePath(`${valid.normalized}/${primaryFile}`)
    if (p.kind === 'ok') {
      const r = fs.readText(p.value)
      if (r.kind === 'ok') primaryContent = truncateText(r.value).content
    }
  }

  const citations = extractLocalCitations(`${readmeContent ?? ''}\n${primaryContent}`)
  return {
    ok: true,
    dir: valid.normalized,
    files,
    primaryFile,
    primaryContent,
    ...(readmeContent === undefined ? {} : { readmeContent }),
    citations,
  }
}

/** Read a single regular file inside a deliverable bundle, rejecting traversal and symlink escape. */
export function readDeliverableFile(
  workspace: string,
  dir: string,
  file: string,
): DeliverableFileView | DeliverableReadError {
  const valid = validateBundleDir(dir)
  if (!valid.ok) return valid
  const relFile = asRelativePath(file.trim())
  if (relFile.kind !== 'ok') return { ok: false, reason: `invalid artifact path: ${relFile.reason}` }
  const full = asRelativePath(`${valid.normalized}/${relFile.value}`)
  if (full.kind !== 'ok') return { ok: false, reason: full.reason }

  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return { ok: false, reason: `workspace unreadable (${opened.kind})` }
  const read = opened.value.readText(full.value)
  if (read.kind !== 'ok') {
    const detail = 'reason' in read ? read.reason : read.kind
    return { ok: false, reason: `artifact refused (${read.kind}): ${detail}` }
  }
  const bounded = truncateText(read.value)
  return { ok: true, path: full.value, content: bounded.content, truncated: bounded.truncated }
}

function parseCitedTarget(rawTarget: string): {
  readonly ok: true
  readonly file: string
  readonly highlightLines?: readonly [number, number]
} | DeliverableReadError {
  const trimmed = rawTarget.trim()
  const match = /^(.*?):L(\d+)(?:-L?(\d+))?$/u.exec(trimmed)
  if (match === null) return { ok: true, file: trimmed }
  const start = Number(match[2])
  const end = Number(match[3] ?? match[2])
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
    return { ok: false, reason: `invalid line range in citation "${trimmed}"` }
  }
  return { ok: true, file: match[1]!.trim(), highlightLines: [start, end] }
}

/**
 * Read a local workspace file cited inside a deliverable bundle, strictly bounded to `workspace`.
 * Supports optional `:L14-L16` or `:L42` line-range suffixes for source-linked highlighting.
 */
export function readCitedSource(
  workspace: string,
  target: string,
): DeliverableFileView | DeliverableReadError {
  const parsed = parseCitedTarget(target)
  if (!parsed.ok) return parsed
  const rel = asRelativePath(parsed.file)
  if (rel.kind !== 'ok') return { ok: false, errorCode: 'invalid', reason: `invalid citation path: ${rel.reason}` }
  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return { ok: false, errorCode: 'unreadable', reason: `workspace unreadable (${opened.kind})` }
  const read = opened.value.readText(rel.value)
  if (read.kind !== 'ok') {
    const detail = 'reason' in read ? read.reason : read.kind
    const errorCode = read.kind === 'absent' ? 'not_found' : read.kind === 'escaped' ? 'escaped' : 'unreadable'
    return { ok: false, errorCode, reason: `cited source refused (${read.kind}): ${detail}` }
  }
  const bounded = truncateText(read.value)
  return {
    ok: true,
    path: rel.value,
    content: bounded.content,
    truncated: bounded.truncated,
    ...(parsed.highlightLines === undefined ? {} : { highlightLines: parsed.highlightLines }),
  }
}

/** Safely scan regular non-symlink draft files under a bundle directory. */
export function inspectDeliverableDrafts(
  workspace: string,
  dir: string,
): { readonly ok: true; readonly files: readonly string[]; readonly draftFile?: string; readonly draftContent?: string } | DeliverableReadError {
  const valid = validateBundleDir(dir)
  if (!valid.ok) return valid
  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return { ok: false, reason: `workspace unreadable (${opened.kind})` }
  const fs = opened.value
  const relDir = asRelativePath(valid.normalized)
  if (relDir.kind !== 'ok') return { ok: false, reason: relDir.reason }
  const listed = fs.list(relDir.value)
  if (listed.kind !== 'ok') {
    const detail = 'reason' in listed ? listed.reason : listed.kind
    return { ok: false, reason: `bundle unavailable: ${detail}` }
  }
  const regularFiles: string[] = []
  let draftFile: string | undefined
  let draftContent: string | undefined
  for (const entry of listed.value) {
    const child = asRelativePath(`${valid.normalized}/${entry}`)
    if (child.kind !== 'ok') continue
    const probe = fs.readText(child.value)
    if (probe.kind !== 'ok') continue
    regularFiles.push(entry)
    if (entry !== README_NAME && draftFile === undefined) {
      draftFile = entry
      draftContent = truncateText(probe.value).content
    }
  }
  return {
    ok: true,
    files: regularFiles,
    ...(draftFile === undefined ? {} : { draftFile }),
    ...(draftContent === undefined ? {} : { draftContent }),
  }
}
