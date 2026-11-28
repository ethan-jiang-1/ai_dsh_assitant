/**
 * The citations gate (enhanced for B15): a claim that names evidence must name evidence that exists.
 *
 * Refuses missing local paths, paths escaping the workspace boundary, malformed URLs, unsupported
 * URI schemes (`file:`), and out-of-range `:L<start>-L<end>` line anchors. Supports `#p<N>`,
 * `#page=<N>`, `#section=<name>`, and `:L<start>[-L<end>]` locators on local citations.
 *
 * @module cabinet-core/verify/citations
 */
import { isAbsolute, join, relative } from 'node:path'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'

/** One citation declared in a deliverable. */
export interface Citation {
  /** Either a workspace-relative path (optionally with `:L10-L20`, `#p3`, `#page=3`, `#section=...`) or an absolute HTTP(S) URL. */
  readonly target: string
  /** What the citation supports. */
  readonly claim: string
}

/** Parsed locator anchor stripped from a local file citation. */
export interface ParsedCitationLocator {
  readonly filePath: string
  readonly startLine?: number
  readonly endLine?: number
  readonly page?: number
  readonly section?: string
}

/** Why a citation was rejected. */
export interface CitationProblem {
  readonly citation: Citation
  readonly reason: 'missing-local-file' | 'outside-workspace' | 'malformed-url' | 'unsupported-scheme' | 'line-out-of-range'
}

/** The gate's verdict. */
export interface CitationVerdict {
  readonly checked: number
  readonly problems: readonly CitationProblem[]
}

const URL_PATTERN = /^https?:\/\/[^\s]+$/iu

function cleanTarget(raw: string): string {
  return raw.trim().replace(/^(?:`|\*\*|__)(.+?)(?:`|\*\*|__)$/u, '$1').trim()
}

/** Strip optional `:L<start>[-L<end>]` or `#p<N>` / `#page=<N>` / `#section=<name>` locator from a local path. */
export function parseCitationLocator(rawTarget: string): ParsedCitationLocator {
  let pathPart = rawTarget.trim()
  let startLine: number | undefined
  let endLine: number | undefined
  let page: number | undefined
  let section: string | undefined

  const hashIdx = pathPart.indexOf('#')
  if (hashIdx >= 0) {
    const fragment = pathPart.slice(hashIdx + 1)
    pathPart = pathPart.slice(0, hashIdx)
    const pageMatch = /^(?:p|page=)(\d+)$/iu.exec(fragment)
    if (pageMatch !== null) {
      page = Number(pageMatch[1])
    } else if (/^section=/iu.test(fragment)) {
      section = fragment.slice('section='.length).trim()
    } else if (/^L(\d+)(?:-L?(\d+))?$/iu.test(fragment)) {
      const m = /^L(\d+)(?:-L?(\d+))?$/iu.exec(fragment)!
      startLine = Number(m[1])
      endLine = m[2] !== undefined ? Number(m[2]) : startLine
    } else if (fragment.trim() !== '') {
      section = fragment.trim()
    }
  }

  const lineMatch = /:L(\d+)(?:-L?(\d+))?$/iu.exec(pathPart)
  if (lineMatch !== null) {
    startLine = Number(lineMatch[1])
    endLine = lineMatch[2] !== undefined ? Number(lineMatch[2]) : startLine
    pathPart = pathPart.slice(0, lineMatch.index)
  }

  return {
    filePath: pathPart,
    ...(startLine !== undefined ? { startLine } : {}),
    ...(endLine !== undefined ? { endLine } : {}),
    ...(page !== undefined ? { page } : {}),
    ...(section !== undefined ? { section } : {}),
  }
}

/** Check every citation against `workspace`. */
export function checkCitations(workspace: string, citations: readonly Citation[]): ReadResult<CitationVerdict> {
  if (!isAbsolute(workspace)) return corrupt('the workspace path must be absolute')
  const opened = SafeBoundaryFs.open({ root: workspace, label: 'the project workspace' })
  if (opened.kind !== 'ok') return opened
  const fs = opened.value
  const problems: CitationProblem[] = []
  for (const citation of citations) {
    const target = citation.target.trim()
    if (/^https?:/iu.test(target)) {
      if (!URL_PATTERN.test(target)) problems.push({ citation, reason: 'malformed-url' })
      continue
    }
    const locator = parseCitationLocator(target)
    if (/^[a-z][a-z0-9+.-]*:/iu.test(locator.filePath)) {
      problems.push({ citation, reason: 'unsupported-scheme' })
      continue
    }
    const absolute = isAbsolute(locator.filePath) ? locator.filePath : join(workspace, locator.filePath)
    const rel = relative(workspace, absolute)
    if (rel.startsWith('..')) {
      problems.push({ citation, reason: 'outside-workspace' })
      continue
    }
    const branded = asRelativePath(rel.split('\\').join('/'))
    if (branded.kind !== 'ok') {
      problems.push({ citation, reason: 'outside-workspace' })
      continue
    }
    const read = fs.readText(branded.value)
    if (read.kind === 'absent') {
      problems.push({ citation, reason: 'missing-local-file' })
      continue
    }
    if (read.kind === 'escaped') {
      problems.push({ citation, reason: 'outside-workspace' })
      continue
    }
    if (read.kind === 'ok' && locator.startLine !== undefined) {
      const lineCount = read.value.split('\n').length
      const end = locator.endLine ?? locator.startLine
      if (locator.startLine < 1 || end < locator.startLine || end > lineCount) {
        problems.push({ citation, reason: 'line-out-of-range' })
      }
    }
  }
  return ok({ checked: citations.length, problems })
}

/** Read the citations a deliverable bundle's README declares under its `Evidence` heading. */
export function citationsFromRecord(record: string): readonly Citation[] {
  const lines = record.split('\n')
  const headingIndex = lines.findIndex(line => /^#{1,3}\s+Evidence\s*$/iu.test(line))
  if (headingIndex === -1) return []
  const citations: Citation[] = []
  for (let index = headingIndex + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (/^#{1,3}\s+/u.test(line)) break
    const bullet = /^\s*[-*]\s+(.+)$/u.exec(line)
    if (bullet === null) continue
    const body = bullet[1]?.trim() ?? ''
    if (body === '') continue
    const link = /^\[([^\]]+)\]\(([^)]+)\)(.*)$/u.exec(body)
    let rawTarget: string
    let claim: string
    if (link !== null) {
      rawTarget = link[2] ?? ''
      claim = (link[1] ?? rawTarget).trim()
    } else {
      const dashParts = body.split(/\s+[—–-]\s+/u)
      if (dashParts.length > 1) {
        rawTarget = dashParts[0] ?? body
        claim = dashParts.slice(1).join(' — ').trim()
      } else {
        const colonMatch = /^((?:`[^`]+`|\*\*[^*]+\*\*|https?:\/\/[^\s:]+|[^\s:]+(?::L\d+(?:-L?\d+)?)?)):\s+(.+)$/iu.exec(body)
        rawTarget = colonMatch !== null ? (colonMatch[1] ?? body) : body
        claim = colonMatch !== null ? (colonMatch[2] ?? rawTarget).trim() : rawTarget
      }
    }
    const target = cleanTarget(rawTarget)
    if (target === '') continue
    citations.push({ target, claim: claim === '' ? target : claim })
  }
  return citations
}
