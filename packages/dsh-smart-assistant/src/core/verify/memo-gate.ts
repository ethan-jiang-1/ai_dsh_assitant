/**
 * The decision-memo gate: catches blurred facts/assumptions and standing placeholders
 * (TBD, TODO, "to be filled", bare `X%`, or bracketed fill markers).
 *
 * BUG-117: this gate is the only structural door in a Chinese-first product, so it must judge
 * structure, not the author's language — five sections are matched through bilingual aliases
 * (事实/假设/备选方案/建议/未决问题 plus their English equivalents) with numbering, punctuation
 * and compound-heading variants. Placeholders are graded: a bare `TBD`/`待补` is still a violation,
 * while a backfill that says what is missing and who fills it is allowed and reported separately.
 *
 * @module src/core/verify/memo-gate
 */
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import {
  MEMO_SECTIONS,
  MEMO_SECTION_ALIASES,
  classifyVerifyHeading,
  type MemoSection,
} from './headings.ts'
import { scanMarkdownLines } from './markdown-scan.ts'

export { MEMO_SECTIONS, MEMO_SECTION_ALIASES, type MemoSection }

/** One refused placeholder found in the text. */
export interface Placeholder {
  readonly line: number
  readonly text: string
  readonly match: string
}

/** One allowed backfill: something is missing, and the memo says what and who fills it (BUG-117). */
export interface Backfill extends Placeholder {
  readonly detail: string
}

/** The gate's verdict. */
export interface MemoVerdict {
  readonly sectionsFound: readonly string[]
  /** Every heading the gate recognised, so a failure can show what it actually saw. */
  readonly headings: readonly string[]
  readonly placeholders: readonly Placeholder[]
  readonly backfills: readonly Backfill[]
}

const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /\bTBD\b/iu,
  /\bTODO\b/iu,
  /to be (?:filled|decided|determined)/iu,
  /\bX+%/u,
  /\[\s*(?:fill|insert|your answer)/iu,
  /待补|待定|待填/u,
]

/** Markers that make a backfill actionable rather than a bare placeholder. */
const BACKFILL_EVIDENCE_RE = /[：:]/u
const BACKFILL_ACTORS_RE = /缺|需|由|谁|影响|阻塞|待财务|待销售|待法务|待研发|blocked|owner|needs?/iu

/** The human-facing name of a section: canonical id first, Chinese alias for the principal. */
export function memoSectionLabel(section: MemoSection): string {
  const aliases = MEMO_SECTION_ALIASES[section]
  const chinese = aliases.find(alias => /[\u4e00-\u9fff]/u.test(alias))
  const canonical = aliases[0] ?? section
  return chinese === undefined ? canonical : `${canonical}（${chinese}）`
}

/**
 * Explain a missing section in one line: the accepted aliases plus the headings actually seen, so a
 * seat stops guessing whether the door wants「## Facts」or「## 事实」.
 */
export function missingMemoSectionMessage(section: MemoSection, headings: readonly string[]): string {
  const accepted = MEMO_SECTION_ALIASES[section].join(' / ')
  const seen = headings.length === 0 ? 'none' : headings.slice(0, 6).join(' | ')
  return `missing or empty memo section: ${memoSectionLabel(section)} — 接受这些标题：${accepted}；本次识别到的标题：${seen}`
}

/** Split a placeholder hit into a refused bare marker vs an actionable backfill. */
function classifyPlaceholder(line: string, match: string): Backfill | undefined {
  const index = line.indexOf(match)
  if (index < 0) return undefined
  const remainder = line.slice(index + match.length).trim()
  const words = remainder.replace(/[，。；;,.!?！？\s]+$/u, '').length
  if (remainder === '' || words < 6) return undefined
  // BUG-803: a bare colon is not evidence that the gap is actionable. Require BOTH the detail
  // evidence (what is missing) and an actor/impact marker (who fills it) before calling it a backfill.
  if (!BACKFILL_EVIDENCE_RE.test(remainder) || !BACKFILL_ACTORS_RE.test(remainder)) return undefined
  return { line: 0, text: line.trim(), match, detail: remainder.slice(0, 120) }
}

/** Check one decision memo's markdown text. */
export function checkDecisionMemo(text: string): ReadResult<MemoVerdict> {
  if (text.trim() === '') return corrupt('the memo is empty')
  // Variable-length fenced code holds examples, not memo structure (BUG-140, BUG-345).
  const scanned = scanMarkdownLines(text)
  const headingLines: Array<{
    readonly index: number
    readonly level: number
    readonly raw: string
    readonly sections: readonly MemoSection[]
  }> = []
  scanned.forEach((entry, index) => {
    if (entry.inFence) return
    const match = /^(#{1,6})\s+/u.exec(entry.trimmed)
    if (match === null) return
    const classified = classifyVerifyHeading(entry.trimmed)
    headingLines.push({
      index,
      level: (match[1] ?? '#').length,
      raw: classified.title,
      sections: classified.memoSections,
    })
  })

  const sectionsFound = MEMO_SECTIONS.filter((section) => {
    // Every alias hit counts, not just the first; the H1 document title is never a section, and a
    // deeper subheading inside a section is content, not the end of it (BUG-140).
    for (const heading of headingLines) {
      if (heading.level === 1 || !heading.sections.includes(section)) continue
      for (let index = heading.index + 1; index < scanned.length; index += 1) {
        const row = scanned[index]
        if (row === undefined || row.inFence) continue
        const candidate = row.trimmed
        const next = /^(#{1,6})\s+/u.exec(candidate)
        if (next !== null && (next[1] ?? '#').length <= heading.level) break
        if (candidate !== '' && next === null) return true
      }
    }
    return false
  })

  const placeholders: Placeholder[] = []
  const backfills: Backfill[] = []
  scanned.forEach((entry) => {
    if (entry.inFence) return
    // BUG-923: collect EVERY placeholder hit sorted by offset, and evaluate each clause independently
    // (bounded by the next `;`/`；` or next placeholder start) so a trailing compliant `TBD:` can never
    // mask an earlier bare `X%`, and a compliant `TBD:` citing a `TODO` list in its reason stays valid.
    const hits: Array<{ readonly start: number; readonly end: number; readonly text: string }> = []
    for (const pattern of PLACEHOLDER_PATTERNS) {
      const globalFlags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
      const globalRe = new RegExp(pattern.source, globalFlags)
      for (const match of entry.raw.matchAll(globalRe)) {
        const start = match.index
        const text = match[0]
        const end = start + text.length
        if (hits.some(h => start < h.end && end > h.start)) continue
        hits.push({ start, end, text })
      }
    }
    hits.sort((a, b) => a.start - b.start)
    let skipUntil = -1
    for (let i = 0; i < hits.length; i += 1) {
      const hit = hits[i]
      if (hit === undefined || hit.start < skipUntil) continue
      const semiRel = entry.raw.slice(hit.end).search(/[;；]/u)
      const clauseEnd = semiRel >= 0 ? hit.end + semiRel : entry.raw.length
      const nextHit = hits[i + 1]
      const candidateEnd = nextHit !== undefined && nextHit.start < clauseEnd ? nextHit.start : clauseEnd
      const clauseText = entry.raw.slice(hit.start, clauseEnd)
      const hasLeadingColon = entry.raw.slice(hit.end, hit.end + 2).includes(':')
        || entry.raw.slice(hit.end, hit.end + 2).includes('：')
      // If a marker itself opens a colon-delimited backfill in the same clause (no intervening `;`/`；`),
      // accept it and consume embedded markers inside that clause's reason (e.g. `TBD: 缺总额，由财务补（详见 TODO 清单）`).
      if (hasLeadingColon) {
        const fullClauseBackfill = classifyPlaceholder(clauseText, hit.text)
        if (fullClauseBackfill !== undefined) {
          backfills.push({ ...fullClauseBackfill, line: entry.lineNumber })
          skipUntil = clauseEnd
          continue
        }
      }
      // Otherwise classify strictly before the next placeholder (so `X% 利润率 TBD: ...` still fails X%).
      const strictBackfill = classifyPlaceholder(entry.raw.slice(hit.start, candidateEnd), hit.text)
      if (strictBackfill !== undefined) {
        backfills.push({ ...strictBackfill, line: entry.lineNumber })
        continue
      }
      placeholders.push({ line: entry.lineNumber, text: entry.trimmed, match: hit.text })
    }
  })
  return ok({ sectionsFound, headings: headingLines.map(entry => entry.raw), placeholders, backfills })
}
