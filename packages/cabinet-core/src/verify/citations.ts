/**
 * The citations gate (enhanced for B15): a claim that names evidence must name evidence that exists.
 *
 * Refuses missing local paths, paths escaping the workspace boundary, paths that exist but are not a
 * readable regular FILE (a directory is not evidence — BUG-166), malformed URLs, unsupported URI
 * schemes (`file:`), and out-of-range `:L<start>-L<end>` line anchors. Supports `#p<N>`, `#page=<N>`,
 * `#section=<name>`, and `:L<start>[-L<end>]` locators on local citations.
 *
 * The evidence list itself is read from a heading, and that heading may be Chinese-first
 * (`## 事实与依据` / `## 证据` / `## 引用` …) exactly like the memo gate's bilingual sections: a gate
 * that only understood English `## Evidence` reported「citations=0 verified」on every Chinese
 * deliverable (BUG-166).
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
  /**
   * `unreadable-local-file` means the path exists inside the workspace but is not a readable regular
   * file — a directory, a device, or a permission error. It is deliberately distinct from
   * `missing-local-file` so a cited directory is refused as "not evidence", not reported as absent.
   */
  readonly reason:
    | 'missing-local-file'
    | 'unreadable-local-file'
    | 'outside-workspace'
    | 'malformed-url'
    | 'unsupported-scheme'
    | 'line-out-of-range'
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
    // BUG-166: `SafeBoundaryFs.readText` answers `unreadable` for a directory (`X is not a regular
    // file`) and for a file this process may not read. Evidence must be a readable FILE, so never
    // fall through here: the old code dropped this branch and silently accepted `subdir` as evidence.
    if (read.kind !== 'ok') {
      problems.push({ citation, reason: 'unreadable-local-file' })
      continue
    }
    if (locator.startLine !== undefined) {
      const lineCount = read.value.split('\n').length
      const end = locator.endLine ?? locator.startLine
      if (locator.startLine < 1 || end < locator.startLine || end > lineCount) {
        problems.push({ citation, reason: 'line-out-of-range' })
      }
    }
  }
  return ok({ checked: citations.length, problems })
}

/**
 * Evidence-list headings (BUG-166), Chinese-first plus the English one this gate always accepted.
 *
 * English matches EXACTLY, so `## Evidence-based approach` stays prose and `## Evidence` keeps
 * behaving exactly as before. Chinese matches as a prefix, because a Chinese deliverable writes
 * `证据` / `证据清单` / `引用来源` / `参考资料` for the same structural section. `事实` alone is a
 * *facts* section; only its compound form (`事实与依据`) opens an evidence list.
 */
const EVIDENCE_HEADINGS_EXACT: readonly string[] = ['evidence']
const EVIDENCE_HEADINGS_PREFIX: readonly string[] = ['依据', '证据', '引用', '参考']

/**
 * Normalise one heading to its bare title: markdown hashes, emphasis, numbering (`1.` / `一、`) and a
 * trailing colon are formatting, not meaning — the same structural judgement `memo-gate.ts` makes for
 * memo sections (BUG-117), applied here to the evidence heading.
 */
function headingTitle(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/u, '')
    .replace(/^\d+\s*[.)、]\s*/u, '')
    .replace(/^[一二三四五六七八九十]+\s*[、.)]\s*/u, '')
    .replace(/[：:]\s*$/u, '')
    .replace(/^[*_`\s]+|[*_`\s]+$/gu, '')
    .trim()
}

/** Does this line open an evidence list (`## Evidence`, `## 事实与依据`, `### 2. 证据：` …)? */
function isEvidenceHeading(line: string): boolean {
  if (!/^#{1,3}\s+/u.test(line)) return false
  const title = headingTitle(line).toLowerCase()
  if (title === '') return false
  // Compound headings count: `事实与依据`, `证据、附录`, `Evidence & Sources`.
  const parts = title.split(/\s*(?:&|＆|、|\/|和|与|及)\s*/u).filter(part => part !== '')
  return parts.some(part => EVIDENCE_HEADINGS_EXACT.includes(part)
    || EVIDENCE_HEADINGS_PREFIX.some(prefix => part.startsWith(prefix)))
}

/**
 * Read the citations a deliverable declares under its evidence heading(s).
 *
 * Every evidence section is read, not only the first one: with several accepted aliases a document
 * can legitimately carry more than one, and a second `## 证据` must not become a place to park
 * unchecked citations. A section ends at the next level 1–3 heading.
 */
export function citationsFromRecord(record: string): readonly Citation[] {
  const citations: Citation[] = []
  let inEvidenceSection = false
  for (const line of record.split('\n')) {
    if (/^#{1,3}\s+/u.test(line)) {
      inEvidenceSection = isEvidenceHeading(line)
      continue
    }
    if (!inEvidenceSection) continue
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
