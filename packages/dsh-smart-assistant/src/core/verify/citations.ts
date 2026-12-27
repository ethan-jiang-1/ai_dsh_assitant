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
 * @module src/core/verify/citations
 */
import { extname, isAbsolute, join, relative } from 'node:path'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import { SafeBoundaryFs, statBoundaryPath } from '../safety/fs.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { extractDocumentLines, isBinaryDocumentExtension } from './document-reader.ts'
import {
  collectMarkdownLinkDefinitions,
  extractMarkdownLinks,
  isLinkDefinitionLine,
  maskMultilineInlineCodeSpans,
  scanMarkdownLines,
  stripHtmlCommentsFromLines,
  stripInlineCode,
  stripInlineCodeMarkdownLinks,
} from './markdown-scan.ts'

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
    | 'page-out-of-range'
    | 'section-not-found'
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
    const fragLineMatch = /^L(\d+)(?:-L?(\d+))?$/iu.exec(fragment)
    if (pageMatch !== null) {
      page = Number(pageMatch[1])
    } else if (/^section=/iu.test(fragment)) {
      section = fragment.slice('section='.length).trim()
    } else if (fragLineMatch !== null) {
      startLine = Number(fragLineMatch[1])
      endLine = fragLineMatch[2] !== undefined ? Number(fragLineMatch[2]) : startLine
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

function safeDecodeFragment(raw: string): string {
  try { return decodeURIComponent(raw) } catch { return raw }
}

/**
 * BUG-797 / BUG-804: a local citation path may be URL-encoded (`sources/Q3%20Budget.csv`) or
 * contain a literal `%` (`100% 进展.md`). Try the literal spelling first and the decoded spelling
 * second (an invalid escape stays literal); existence decides, so both gates share one rule.
 */
export function citationPathCandidates(filePath: string): readonly string[] {
  const trimmed = filePath.trim()
  if (!trimmed.includes('%')) return [trimmed]
  try {
    const decoded = decodeURIComponent(trimmed)
    return decoded === trimmed ? [trimmed] : [trimmed, decoded]
  } catch {
    return [trimmed]
  }
}

/**
 * Resolve one citation path candidate to a workspace-relative branded path (BUG-851).
 * Shared by `checkCitations` and `readCitedSource` so both accept the same path spellings:
 * `./a.md`, `sub/../a.md`, `sub//inner.md`, workspace-absolute and backslash spellings.
 *
 * @param workspace - Absolute workspace root.
 * @param candidate - A candidate from {@link citationPathCandidates}.
 * @returns The relative branded path, or undefined when outside/invalid.
 */
export function resolveCitationCandidate(workspace: string, candidate: string): RelativePath | undefined {
  const absolute = isAbsolute(candidate) ? candidate : join(workspace, candidate)
  const rel = relative(workspace, absolute)
  // Only an actual parent-directory escape (`..` or `../…`), not a legal file name like `..hidden.md`.
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\')) return undefined
  const relativePath = asRelativePath(rel.split('\\').join('/'))
  // Contract: this is a pure path validator, not a filesystem read; an invalid candidate is
  // legitimately "not a citation", never a corrupt ledger that may be overwritten with empty data.
  if ('value' in relativePath) return relativePath.value
  return undefined
}

/**
 * Resolve a citation's raw file path to an absolute workspace path using the same spelling
 * candidates as {@link checkCitations} / `readCitedSource` (BUG-851 SSOT for verify-tool's
 * hard-guard and confidential-taint path consumers).
 *
 * @param workspace - Absolute workspace root.
 * @param filePath - Raw citation file path.
 * @returns Absolute path, or undefined when no candidate stays inside the workspace.
 */
/**
 * Return EVERY syntactically valid workspace path candidate for a citation spelling (`BUG-914`
 * ParseGap closure: guard & taint checks must cover all candidates `checkCitations` may probe,
 * not just the first `existsSync`-matching directory).
 *
 * @param workspace - Absolute workspace root.
 * @param filePath - Raw citation file path.
 * @returns Deduplicated candidate absolute paths inside the workspace.
 */
export function resolveCitationWorkspacePaths(workspace: string, filePath: string): readonly string[] {
  const valid = new Set<string>()
  for (const candidate of citationPathCandidates(filePath)) {
    const resolved = resolveCitationCandidate(workspace, candidate)
    if (resolved !== undefined) valid.add(join(workspace, resolved))
  }
  return [...valid]
}

export function resolveCitationWorkspacePath(workspace: string, filePath: string): string | undefined {
  const valid = resolveCitationWorkspacePaths(workspace, filePath)
  // Prefer a candidate that actually exists (BUG-797/804: `%20` decodes to a real file; a literal
  // `%` filename also stays readable). Fall back to the first syntactically valid candidate.
  return valid.find(path => statBoundaryPath(path, 'citation candidate').kind === 'ok') ?? valid[0]
}

function normalizeSectionToken(raw: string): string {
  return safeDecodeFragment(raw)
    .replace(/^#/, '')
    .replace(/^#{1,6}\s+/u, '')
    .replace(/[*_`~]/gu, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/gu, ' ')
}

function documentHasSection(
  lines: readonly string[],
  section: string,
  inFence?: readonly boolean[],
): boolean {
  const target = normalizeSectionToken(section)
  if (target === '') return false
  const targetSlug = target.replace(/\s+/gu, '-')
  for (let index = 0; index < lines.length; index += 1) {
    if (inFence?.[index] === true) continue
    const raw = lines[index] ?? ''
    const trimmed = raw.replace(/^L\d+:\s*/u, '').trim()
    if (trimmed === '') continue
    const headingMatch = /^#{1,6}\s+(.+)$/u.exec(trimmed)
    const candidateText = headingMatch ? (headingMatch[1] ?? trimmed) : trimmed
    const norm = normalizeSectionToken(candidateText)
    if (norm === target || norm.replace(/\s+/gu, '-') === targetSlug) return true
    if (headingMatch && norm.includes(target)) return true
  }
  return false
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
    let branded: RelativePath | undefined
    let resolvedFile: string | undefined
    let sawOutside = false
    let sawUnreadable = false
    for (const candidate of citationPathCandidates(locator.filePath)) {
      const relativePath = resolveCitationCandidate(workspace, candidate)
      if (relativePath === undefined) {
        sawOutside = true
        continue
      }
      const fileRes = fs.resolveRegularFile(relativePath)
      if (fileRes.kind === 'absent') continue
      if (fileRes.kind === 'escaped') {
        sawOutside = true
        continue
      }
      if (fileRes.kind !== 'ok') {
        sawUnreadable = true
        continue
      }
      branded = relativePath
      resolvedFile = fileRes.value
      break
    }
    if (branded === undefined || resolvedFile === undefined) {
      problems.push({
        citation,
        reason: sawOutside ? 'outside-workspace' : sawUnreadable ? 'unreadable-local-file' : 'missing-local-file',
      })
      continue
    }

    const ext = extname(resolvedFile).toLowerCase()
    let lines: string[] = []
    let totalLines = 0
    let sectionLines: readonly string[] | undefined
    let sectionInFence: readonly boolean[] | undefined
    if (isBinaryDocumentExtension(ext)) {
      const extracted = extractDocumentLines(resolvedFile)
      if (!extracted.ok) {
        problems.push({ citation, reason: 'unreadable-local-file' })
        continue
      }
      lines = [...extracted.lines]
      totalLines = lines.length
    } else {
      const read = fs.readText(branded)
      if (read.kind !== 'ok') {
        problems.push({ citation, reason: 'unreadable-local-file' })
        continue
      }
      lines = read.value.split(/\r?\n/u)
      totalLines = lines.length
      const scanned = scanMarkdownLines(read.value)
      sectionLines = maskMultilineInlineCodeSpans(stripHtmlCommentsFromLines(scanned))
      sectionInFence = scanned.map(entry => entry.inFence)
    }

    if (locator.startLine !== undefined) {
      const end = locator.endLine ?? locator.startLine
      if (locator.startLine < 1 || end < locator.startLine || end > totalLines) {
        problems.push({ citation, reason: 'line-out-of-range' })
        continue
      }
    }
    if (locator.page !== undefined) {
      const pageMarker = `[Page ${locator.page}]`
      const sheetMarker = `[Sheet ${locator.page}]`
      const hasPage = locator.page >= 1 && lines.some(line => line.includes(pageMarker) || line.includes(sheetMarker))
      if (!hasPage) {
        problems.push({ citation, reason: 'page-out-of-range' })
        continue
      }
    }
    if (locator.section !== undefined && !documentHasSection(sectionLines ?? lines, locator.section, sectionInFence)) {
      problems.push({ citation, reason: 'section-not-found' })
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
  if (!/^#{1,4}\s+/u.test(line)) return false
  const title = headingTitle(line).toLowerCase()
  if (title === '') return false
  // Compound headings count: `事实与依据`, `证据、附录`, `Evidence & Sources`.
  // BUG-847: English `and` and commas are the same compound-heading spelling as `&` (BUG-802).
  const parts = title.split(/\s*(?:&|＆|、|\/|和|与|及|,|，|\band\b)\s*/u).filter(part => part !== '')
  return parts.some(part => EVIDENCE_HEADINGS_EXACT.includes(part)
    || EVIDENCE_HEADINGS_PREFIX.some(prefix => part.startsWith(prefix)))
}

const KNOWN_CITATION_EXT = '(?:md|txt|csv|tsv|json|ya?ml|pdf|docx?|xlsx?|pptx?|sql|xml|html?|env)'
const TABLE_CELL_FILE_RE = new RegExp(
  '(?:https?://[^\\s|]+'
  + '|(?<![a-z0-9_])(?:[a-z0-9_.%\\u4e00-\\u9fa5-]+/[a-z0-9_.%\\u4e00-\\u9fa5/-]*\\.[a-z0-9]{1,8}'
  + '|[a-z0-9_.%\\u4e00-\\u9fa5-]+\\.' + KNOWN_CITATION_EXT + ')'
  + '(?::L\\d+(?:-L?\\d+)?|#[^\\s|]+)?)',
  'giu',
)

function extractMarkdownLinkCitations(
  cleanLine: string,
  linkDefs: ReadonlyMap<string, string>,
): readonly Citation[] {
  const out: Citation[] = []
  for (const link of extractMarkdownLinks(cleanLine, linkDefs)) {
    const target = cleanTarget(link.target)
    if (target === '') continue
    const claim = link.label.trim()
    out.push({ target, claim: claim === '' ? target : claim })
  }
  return out
}

function extractCitationsFromText(
  text: string,
  linkDefs: ReadonlyMap<string, string>,
  fallbackAsBody: boolean,
): readonly Citation[] {
  const out: Citation[] = []
  const links = extractMarkdownLinks(text, linkDefs)
  if (links.length > 0) {
    // BUG-922 / BUG-987: extract EVERY inline or reference markdown link on a line AND any
    // trailing plain file ref outside links (after stripping inline code so code examples are ignored).
    let stripped = ''
    let cursor = 0
    for (const link of links) {
      stripped += `${text.slice(cursor, link.rawStart)} `
      cursor = link.rawEnd
      const target = cleanTarget(link.target)
      if (target === '') continue
      const claim = link.label.trim()
      out.push({ target, claim: claim === '' ? target : claim })
    }
    stripped += text.slice(cursor)
    const strippedSafe = stripInlineCodeMarkdownLinks(stripped)
    for (const m of strippedSafe.matchAll(TABLE_CELL_FILE_RE)) {
      const target = cleanTarget(m[0])
      if (target !== '') out.push({ target, claim: target })
    }
    return out
  }
  if (!fallbackAsBody) return out
  let rawTarget: string | undefined
  let claim = text
  const dashLead = new RegExp(
    [
      '^((?:`[^`]+`|\\*\\*[^*]+\\*\\*|https?://\\S+',
      '|[\\p{L}\\p{N}_./-]+\\.[A-Za-z0-9]{1,8}(?:(?::L\\d+(?:-L?\\d+)?|#[^\\s]+))?',
      '|[\\p{L}\\p{N}_./-]+))\\s+[—–-]\\s+(.+)$',
    ].join(''),
    'u',
  ).exec(text)
  if (dashLead !== null) {
    rawTarget = dashLead[1] ?? text
    claim = (dashLead[2] ?? rawTarget).trim()
  } else {
    const colonMatch = new RegExp(
      [
        '^((?:`[^`]+`|\\*\\*[^*]+\\*\\*|https?://[^\\s:]+',
        '|(?:[\\p{L}\\p{N}_./-]+/[\\p{L}\\p{N}_./-]+|[\\p{L}\\p{N}_./-]+\\.[A-Za-z0-9]{1,8})',
        '(?:(?::L\\d+(?:-L?\\d+)?|#[^\\s:：]+))?))\\s*[:：]\\s*(.+)$',
      ].join(''),
      'iu',
    ).exec(text)
    if (colonMatch !== null) {
      rawTarget = colonMatch[1] ?? text
      claim = (colonMatch[2] ?? rawTarget).trim()
    } else {
      const backtickTarget = new RegExp(
        '`((?:https?://[^`\\s]+|[\\p{L}\\p{N}_./-]+\\.[A-Za-z0-9]{1,8}(?:(?::L\\d+(?:-L?\\d+)?|#[^\\s`]+))?))`',
        'u',
      ).exec(text)
      if (backtickTarget !== null) {
        rawTarget = backtickTarget[1] ?? text
      } else {
        const urlTarget = /(https?:\/\/[^\s)）\]>]+)/iu.exec(stripInlineCode(text))
        if (urlTarget !== null) {
          rawTarget = urlTarget[1] ?? text
        } else {
          // BUG-987: if inline code contained a link example (matched or dangling unmatched backtick)
          // and no real path/URL matched above, do not emit the prose as a citation.
          const withoutCode = stripInlineCode(text).trim()
          if (withoutCode !== text.trim() || text.includes('`')) return out
          rawTarget = text
        }
      }
    }
  }
  const target = cleanTarget(rawTarget)
  if (target !== '') out.push({ target, claim: claim === '' ? target : claim })
  return out
}

/**
 * Read the citations a deliverable declares under its evidence heading(s).
 *
 * Every evidence section is read, not only the first one: with several accepted aliases a document
 * can legitimately carry more than one, and a second `## 证据` must not become a place to park
 * unchecked citations. Supports H1–H4 evidence headings, multiple inline/reference markdown links
 * per bullet or prose paragraph, and Markdown table rows inside evidence sections (`BUG-922`, `BUG-987`).
 */
export function citationsFromRecord(record: string): readonly Citation[] {
  const citations: Citation[] = []
  const scanned = scanMarkdownLines(record)
  const uncommented = stripHtmlCommentsFromLines(scanned)
  const { definitions: linkDefs, consumedLineIndices } = collectMarkdownLinkDefinitions(scanned, uncommented)
  const visibleLines = maskMultilineInlineCodeSpans(uncommented)
  let inEvidenceSection = false
  let evidenceLevel = 0
  let inTableAfterHeader = false
  for (let i = 0; i < scanned.length; i += 1) {
    const entry = scanned[i]
    if (entry === undefined || entry.inFence) continue
    if (consumedLineIndices.has(i)) continue
    const cleanLine = visibleLines[i] ?? ''
    const cleanTrimmed = cleanLine.trim()
    const headingMatch = /^(#{1,5})\s+/u.exec(cleanTrimmed)
    if (headingMatch !== null) {
      const level = (headingMatch[1] ?? '#').length
      inTableAfterHeader = false
      if (level <= 4 && isEvidenceHeading(cleanTrimmed)) {
        inEvidenceSection = true
        evidenceLevel = level
      } else if (level <= evidenceLevel) {
        inEvidenceSection = false
        evidenceLevel = 0
      }
      continue
    }
    if (!inEvidenceSection) continue
    if (cleanTrimmed === '') {
      inTableAfterHeader = false
      continue
    }
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/u.exec(cleanLine)
    if (bullet !== null) {
      inTableAfterHeader = false
      const body = bullet[1]?.trim() ?? ''
      if (body === '') continue
      citations.push(...extractCitationsFromText(body, linkDefs, true))
      continue
    }
    if (cleanTrimmed.startsWith('|') && cleanTrimmed.includes('|', 1)) {
      const cells = cleanTrimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
      if (cells.length >= 2 && cells.every(c => /^:?-{2,}:?$/u.test(c))) {
        inTableAfterHeader = true
        continue
      }
      if (!inTableAfterHeader) continue
      const rowClaim = cells[0] ?? ''
      for (const cell of cells) {
        const cellLinks = extractCitationsFromText(cell, linkDefs, false)
        if (cellLinks.length > 0) {
          citations.push(...cellLinks)
        } else {
          for (const m of stripInlineCodeMarkdownLinks(cell).matchAll(TABLE_CELL_FILE_RE)) {
            const target = cleanTarget(m[0])
            if (target !== '') citations.push({ target, claim: rowClaim === '' ? target : rowClaim })
          }
        }
      }
      continue
    }
    inTableAfterHeader = false
    if (isLinkDefinitionLine(cleanLine)) continue
    // BUG-987: extract inline and reference markdown links inside evidence-section prose paragraphs.
    citations.push(...extractMarkdownLinkCitations(cleanLine, linkDefs))
  }
  return citations
}
