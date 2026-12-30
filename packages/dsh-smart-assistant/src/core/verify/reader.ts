/**
 * Safe read-only deliverable bundle reader over {@link SafeBoundaryFs}.
 *
 * Powers the Source-Linked Reader without exposing raw filesystem paths or allowing directory
 * traversal / symlink escapes outside the bound workspace.
 *
 * @module src/core/verify/reader
 */
import { extname } from 'node:path'
import { scanMarkdownLines, stripHtmlCommentsFromLines, stripInlineCodeMarkdownLinks } from '../../shared/markdown-scan.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { citationPathCandidates, parseCitationLocator, resolveCitationCandidate } from './citations.ts'
import { extractDocumentLines, extractDocumentText, formatDocumentLineWindow, isBinaryDocumentExtension } from './document-reader.ts'
import type { DeliverableBundleView, DeliverableFileView } from '../types.ts'

export type { DeliverableBundleView, DeliverableFileView } from '../types.ts'

const OPAQUE_BINARY_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.zip', '.gz', '.tar', '.7z', '.bin', '.exe'])

function isOpaqueOrStructuredBinary(fileName: string): boolean {
  const ext = extname(fileName).toLowerCase()
  return isBinaryDocumentExtension(ext) || OPAQUE_BINARY_EXTENSIONS.has(ext)
}

/** Standard deliverables directory under a desk or project workspace. */
export const DELIVERABLES_ROOT = 'deliverables'

/** Standard bundle manifest filename. */
export const README_NAME = 'README.md'

const MAX_READ_CHARS = 262_144

/** Safe refusal envelope when a path is invalid, missing, or attempts boundary escape. */
export interface DeliverableReadError {
  readonly ok: false
  readonly reason: string
  readonly errorCode?: 'not_found' | 'escaped' | 'invalid' | 'unreadable'
}

function validateBundleDir(dir: string): { readonly ok: true; readonly normalized: string } | DeliverableReadError {
  const trimmed = dir.trim().replace(/\/+$/u, '')
  const rel = asRelativePath(trimmed)
  if (rel.kind !== 'ok') return { ok: false, reason: `invalid bundle directory: ${rel.reason}`, errorCode: 'invalid' }
  if (!rel.value.startsWith(`${DELIVERABLES_ROOT}/`) || rel.value === DELIVERABLES_ROOT) {
    return { ok: false, reason: `bundle directory must live under "${DELIVERABLES_ROOT}/"`, errorCode: 'invalid' }
  }
  return { ok: true, normalized: rel.value }
}

function truncateText(text: string): { readonly content: string; readonly truncated: boolean } {
  if (text.length <= MAX_READ_CHARS) return { content: text, truncated: false }
  let end = MAX_READ_CHARS
  // BUG-1051: never slice through the middle of a UTF-16 surrogate pair (lone high surrogate).
  const lastUnit = text.charCodeAt(end - 1)
  if (lastUnit >= 0xd800 && lastUnit <= 0xdbff) end -= 1
  return { content: `${text.slice(0, end)}\n\n[truncated at ${String(MAX_READ_CHARS)} chars]`, truncated: true }
}

/** Extract candidate workspace-relative file citations from markdown prose (skipping code fences and HTML comments). */
export function extractLocalCitations(markdown: string): string[] {
  const prose = stripHtmlCommentsFromLines(scanMarkdownLines(markdown), { skipMultilineInlineCode: true })
    .map(stripInlineCodeMarkdownLinks)
    .join('\n')
  const found = new Set<string>()
  const backticks = prose.matchAll(/`([\p{L}\p{N}_./-]+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?)?)`/gu)
  for (const match of backticks) {
    const candidate = match[1]
    if (candidate !== undefined && !candidate.startsWith('/') && !candidate.includes('..') && candidate.includes('/')) {
      found.add(candidate)
    }
  }
  const links = prose.matchAll(/\]\(([\p{L}\p{N}_./-]+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?)?)\)/gu)
  for (const match of links) {
    const candidate = match[1]
    if (candidate !== undefined && !candidate.startsWith('/') && !candidate.includes('..')) {
      found.add(candidate)
    }
  }
  return [...found].sort()
}

function openBundleDirectory(
  workspace: string,
  dir: string,
):
  | { readonly ok: true; readonly fs: SafeBoundaryFs; readonly normalizedDir: string; readonly entries: readonly string[] }
  | DeliverableReadError {
  const valid = validateBundleDir(dir)
  if (!valid.ok) return valid
  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return { ok: false, reason: `workspace unreadable (${opened.kind})`, errorCode: 'unreadable' }
  const fs = opened.value
  const relDir = asRelativePath(valid.normalized)
  if (relDir.kind !== 'ok') return { ok: false, reason: relDir.reason, errorCode: 'invalid' }
  const listed = fs.list(relDir.value)
  if (listed.kind !== 'ok') {
    const detail = 'reason' in listed ? listed.reason : listed.kind
    return {
      ok: false,
      reason: `bundle unavailable: ${detail}`,
      errorCode: listed.kind === 'absent' ? 'not_found' : listed.kind === 'escaped' ? 'escaped' : 'unreadable',
    }
  }
  return { ok: true, fs, normalizedDir: valid.normalized, entries: listed.value }
}

/**
 * Inspect and read a deliverable bundle inside `workspace`.
 * Refuses any path outside `<workspace>/deliverables/` and excludes symlinks.
 */
export function readDeliverableBundle(
  workspace: string,
  dir: string,
  requestedFile?: string,
): DeliverableBundleView | DeliverableReadError {
  const opened = openBundleDirectory(workspace, dir)
  if (!opened.ok) return opened
  const { fs, normalizedDir, entries } = opened

  const files: string[] = []
  const resolvedFiles = new Map<string, string>()
  for (const entry of entries) {
    const child = asRelativePath(`${normalizedDir}/${entry}`)
    if (child.kind !== 'ok') continue
    const probe = fs.resolveRegularFile(child.value)
    if (probe.kind === 'ok') {
      files.push(entry)
      resolvedFiles.set(entry, probe.value)
    }
  }

  const readmePath = asRelativePath(`${normalizedDir}/${README_NAME}`)
  if (readmePath.kind !== 'ok') {
    return { ok: false, reason: `invalid bundle README path: ${readmePath.reason}`, errorCode: 'invalid' }
  }
  let readmeContent: string | undefined
  let primaryTruncated = false
  const readmeRead = fs.readText(readmePath.value)
  if (readmeRead.kind !== 'ok' && readmeRead.kind !== 'absent') {
    const detail = 'reason' in readmeRead ? readmeRead.reason : readmeRead.kind
    return {
      ok: false,
      reason: `bundle README.md is ${readmeRead.kind}: ${detail}`,
      errorCode: readmeRead.kind === 'escaped' ? 'escaped' : 'unreadable',
    }
  }
  if (readmeRead.kind === 'ok') {
    const bounded = truncateText(readmeRead.value)
    readmeContent = bounded.content
    primaryTruncated = bounded.truncated
  }

  const preferred = requestedFile !== undefined && files.includes(requestedFile) ? requestedFile : undefined
  const primaryFile = preferred
    ?? files.find(name => name !== README_NAME && name.toLowerCase().endsWith('.md'))
    ?? (files.includes(README_NAME) ? README_NAME : files.find(name => !isOpaqueOrStructuredBinary(name)) ?? files[0])
    ?? README_NAME

  let primaryContent = readmeContent ?? ''
  if (primaryFile !== README_NAME && files.includes(primaryFile)) {
    const ext = extname(primaryFile).toLowerCase()
    if (isBinaryDocumentExtension(ext)) {
      const abs = resolvedFiles.get(primaryFile)
      const extracted = abs ? extractDocumentText(abs, { maxLines: 200, maxChars: 24_000 }) : undefined
      if (extracted?.ok && extracted.content !== '') {
        const bounded = truncateText(extracted.content)
        primaryContent = bounded.content
        primaryTruncated = extracted.truncated || bounded.truncated
      } else {
        primaryContent = `[Binary document: ${primaryFile}]`
        primaryTruncated = false
      }
    } else if (OPAQUE_BINARY_EXTENSIONS.has(ext)) {
      primaryContent = `[Binary file: ${primaryFile}]`
      primaryTruncated = false
    } else {
      const p = asRelativePath(`${normalizedDir}/${primaryFile}`)
      if (p.kind === 'ok') {
        const r = fs.readText(p.value)
        if (r.kind === 'ok') {
          const bounded = truncateText(r.value)
          primaryContent = bounded.content
          primaryTruncated = bounded.truncated
        }
      }
    }
  }

  const citations = extractLocalCitations(`${readmeContent ?? ''}\n${primaryContent}`)
  return {
    ok: true,
    dir: normalizedDir,
    files,
    primaryFile,
    primaryContent,
    truncated: primaryTruncated,
    ...(readmeContent === undefined ? {} : { readmeContent }),
    citations,
  }
}

function readDeliverableFileContent(
  workspace: string,
  dir: string,
  file: string,
): { readonly ok: true; readonly path: string; readonly content: string } | DeliverableReadError {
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
  return { ok: true, path: full.value, content: read.value }
}

/** Read a single regular file inside a deliverable bundle, rejecting traversal and symlink escape. */
export function readDeliverableFile(
  workspace: string,
  dir: string,
  file: string,
): DeliverableFileView | DeliverableReadError {
  const full = readDeliverableFileContent(workspace, dir, file)
  if (!full.ok) return full
  const bounded = truncateText(full.content)
  return { ok: true, path: full.path, content: bounded.content, truncated: bounded.truncated }
}

/**
 * Read one regular file inside a deliverable bundle WITHOUT the 262,144-char preview cap.
 * Host-side integrity checks only (receipt SHA-256 matching / full-text number assessment);
 * UI and model previews must keep using {@link readDeliverableFile}.
 */
export function readDeliverableFileExact(
  workspace: string,
  dir: string,
  file: string,
): DeliverableFileView | DeliverableReadError {
  const full = readDeliverableFileContent(workspace, dir, file)
  if (!full.ok) return full
  return { ok: true, path: full.path, content: full.content, truncated: false }
}

function parseCitedTarget(rawTarget: string): {
  readonly ok: true
  readonly file: string
  readonly highlightLines?: readonly [number, number]
  readonly page?: number
  readonly section?: string
} | DeliverableReadError {
  const trimmed = rawTarget.trim()
  const rawRangeMatch = /(?::|#)[Ll](\d+)(?:-[Ll]?(\d+))?$/u.exec(trimmed)
  if (rawRangeMatch !== null) {
    const start = Number(rawRangeMatch[1])
    const end = Number(rawRangeMatch[2] ?? rawRangeMatch[1])
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
      return { ok: false, errorCode: 'invalid', reason: `invalid line range in citation "${trimmed}"` }
    }
  }
  const locator = parseCitationLocator(trimmed)
  const highlightLines: readonly [number, number] | undefined = locator.startLine !== undefined
    ? [locator.startLine, locator.endLine ?? locator.startLine]
    : undefined
  if (highlightLines !== undefined && (highlightLines[0] < 1 || highlightLines[1] < highlightLines[0])) {
    return { ok: false, errorCode: 'invalid', reason: `invalid line range in citation "${trimmed}"` }
  }
  return {
    ok: true,
    file: locator.filePath.trim(),
    ...(highlightLines !== undefined ? { highlightLines } : {}),
    ...(locator.page !== undefined ? { page: locator.page } : {}),
    ...(locator.section !== undefined ? { section: locator.section } : {}),
  }
}

function locateHighlightLine(content: string, page?: number, section?: string): readonly [number, number] | undefined {
  const lines = content.split(/\r?\n/u)
  if (page !== undefined) {
    const idx = lines.findIndex(line => line.includes(`[Page ${page}]`) || line.includes(`[Sheet ${page}]`))
    if (idx >= 0) return [idx + 1, idx + 1]
  }
  if (section !== undefined && section.trim() !== '') {
    let decoded = section.trim()
    try { decoded = decodeURIComponent(decoded) } catch { /* literal */ }
    const normTarget = decoded.toLowerCase().replace(/^#/, '').trim()
    const idx = lines.findIndex(line => line.toLowerCase().includes(normTarget))
    if (idx >= 0) return [idx + 1, idx + 1]
  }
  return undefined
}

function resolveFirstCitationCandidate(
  fs: SafeBoundaryFs,
  relativeCandidates: readonly RelativePath[],
): { readonly ok: true; readonly rel: RelativePath; readonly resolved: { readonly kind: 'ok'; readonly value: string } } | { readonly ok: false; readonly failure?: DeliverableReadError } {
  let failure: DeliverableReadError | undefined
  for (const candidate of relativeCandidates) {
    const result = fs.resolveRegularFile(candidate)
    if (result.kind === 'ok') return { ok: true, rel: candidate, resolved: result }
    const detail = 'reason' in result ? result.reason : result.kind
    const errorCode: NonNullable<DeliverableReadError['errorCode']> = result.kind === 'absent'
      ? 'not_found'
      : result.kind === 'escaped' ? 'escaped' : 'unreadable'
    const next = { ok: false as const, errorCode, reason: `cited source refused (${result.kind}): ${detail}` }
    if (failure === undefined || (failure.errorCode === 'not_found' && errorCode !== 'not_found')) failure = next
  }
  return failure !== undefined ? { ok: false, failure } : { ok: false }
}

/**
 * Read a local workspace file cited inside a deliverable bundle, strictly bounded to `workspace`.
 * Supports `:L14-L16`, `#L14-L16`, `#p<N>`, and `#section=<name>` locators, and extracts readable
 * preview text for structured binary documents (`.xlsx`, `.docx`, `.pptx`, `.pdf`).
 */
export function readCitedSource(
  workspace: string,
  target: string,
): DeliverableFileView | DeliverableReadError {
  const parsed = parseCitedTarget(target)
  if (!parsed.ok) return parsed
  // BUG-797 / BUG-804: try the literal spelling first and the URL-decoded spelling second. A
  // literal `%` filename stays readable while `%20` still decodes; existence decides.
  const relativeCandidates: RelativePath[] = []
  let invalidReason: string | undefined
  for (const candidate of citationPathCandidates(parsed.file)) {
    const resolvedPath = resolveCitationCandidate(workspace, candidate)
    if (resolvedPath !== undefined) {
      relativeCandidates.push(resolvedPath)
      continue
    }
    const rel = asRelativePath(candidate)
    if (rel.kind !== 'ok') invalidReason ??= rel.reason
  }
  if (relativeCandidates.length === 0) {
    return { ok: false, errorCode: 'invalid', reason: `invalid citation path: ${invalidReason ?? parsed.file}` }
  }
  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return { ok: false, errorCode: 'unreadable', reason: `workspace unreadable (${opened.kind})` }
  const fs = opened.value
  const matched = resolveFirstCitationCandidate(fs, relativeCandidates)
  if (!matched.ok) {
    if (invalidReason !== undefined) return { ok: false, errorCode: 'invalid', reason: `invalid citation path: ${invalidReason}` }
    return matched.failure ?? { ok: false, errorCode: 'invalid', reason: `invalid citation path: ${parsed.file}` }
  }
  const rel = matched.rel
  const resolved = matched.resolved
  const ext = extname(rel).toLowerCase()
  let rawText: string
  let extractedTruncated = false
  let startLine = 1
  let binaryHighlight: readonly [number, number] | undefined
  if (isBinaryDocumentExtension(ext)) {
    const extracted = extractDocumentLines(resolved.value)
    if (!extracted.ok) {
      return { ok: false, errorCode: 'unreadable', reason: extracted.error }
    }
    if (extracted.lines.length === 0) {
      rawText = `[Empty ${extracted.format.toUpperCase()} document: ${rel}]`
      extractedTruncated = extracted.budgetExceeded || (extracted.omittedCells ?? 0) > 0
    } else {
      binaryHighlight = parsed.highlightLines ?? locateHighlightLine(extracted.lines.join('\n'), parsed.page, parsed.section)
      if (binaryHighlight !== undefined && binaryHighlight[0] > 400) {
        startLine = Math.max(1, binaryHighlight[0] - 50)
      }
      const win = formatDocumentLineWindow(extracted.lines, {
        startLine,
        maxLines: 500,
        maxChars: 64_000,
        budgetExceeded: extracted.budgetExceeded,
        ...(extracted.omittedCells !== undefined ? { omittedCells: extracted.omittedCells } : {}),
      })
      rawText = win.content
      extractedTruncated = win.truncated
    }
  } else if (OPAQUE_BINARY_EXTENSIONS.has(ext)) {
    return { ok: false, errorCode: 'unreadable', reason: `binary file "${rel}" cannot be previewed as text` }
  } else {
    const read = fs.readText(rel)
    if (read.kind !== 'ok') {
      const detail = 'reason' in read ? read.reason : read.kind
      const errorCode = read.kind === 'absent' ? 'not_found' : read.kind === 'escaped' ? 'escaped' : 'unreadable'
      return { ok: false, errorCode, reason: `cited source refused (${read.kind}): ${detail}` }
    }
    rawText = read.value
  }
  // B4-P1-3 P2: a plain-text source longer than the preview cap is windowed around the cited
  // line so `:L6000` highlights instead of silently pointing past the truncated first 262 KB.
  if (!isBinaryDocumentExtension(ext) && !OPAQUE_BINARY_EXTENSIONS.has(ext)
    && parsed.highlightLines !== undefined && rawText.length > MAX_READ_CHARS) {
    const allLines = rawText.split(/\r?\n/u)
    const targetLine = parsed.highlightLines[0]
    if (targetLine >= 1 && targetLine <= allLines.length) {
      const start = Math.max(1, targetLine - 40)
      const chosen: string[] = []
      let chars = 0
      for (let i = start - 1; i < allLines.length; i += 1) {
        const line = allLines[i] ?? ''
        if (chars + line.length + 1 > MAX_READ_CHARS) {
          if (chosen.length === 0) chosen.push(line.slice(0, MAX_READ_CHARS))
          break
        }
        chosen.push(line)
        chars += line.length + 1
      }
      rawText = chosen.join('\n')
      startLine = start
      extractedTruncated = true
    }
  }
  const bounded = truncateText(rawText)
  const highlightLines = binaryHighlight ?? parsed.highlightLines ?? locateHighlightLine(bounded.content, parsed.page, parsed.section)
  return {
    ok: true,
    path: rel,
    content: bounded.content,
    truncated: extractedTruncated || bounded.truncated,
    ...(startLine > 1 ? { startLine } : {}),
    ...(highlightLines === undefined ? {} : { highlightLines }),
  }
}

/** Safely scan regular non-symlink draft files under a bundle directory. */
export function inspectDeliverableDrafts(
  workspace: string,
  dir: string,
): {
  readonly ok: true
  readonly files: readonly string[]
  readonly draftFile?: string
  readonly draftContent?: string
} | DeliverableReadError {
  const opened = openBundleDirectory(workspace, dir)
  if (!opened.ok) return opened
  const { fs, normalizedDir, entries } = opened
  const regularFiles: string[] = []
  let draftFile: string | undefined
  let draftContent: string | undefined
  for (const entry of entries) {
    const child = asRelativePath(`${normalizedDir}/${entry}`)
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
