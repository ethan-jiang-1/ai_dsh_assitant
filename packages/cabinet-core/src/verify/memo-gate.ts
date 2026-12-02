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
 * @module cabinet-core/verify/memo-gate
 */
import { corrupt, ok, type ReadResult } from '../safety/result.ts'

/** The canonical section ids a decision memo must carry (stable keys, never rendered raw). */
export const MEMO_SECTIONS = ['Facts', 'Assumptions', 'Options', 'Recommendation', 'Open questions'] as const

/** One canonical memo section id. */
export type MemoSection = (typeof MEMO_SECTIONS)[number]

/**
 * Accepted headings per section. The first alias is the display form used in messages; every alias
 * is compared case-insensitively and may carry numbering (`1.` / `一、`) and a trailing colon.
 */
export const MEMO_SECTION_ALIASES: Readonly<Record<MemoSection, readonly string[]>> = {
  Facts: ['Facts', '事实', '事实与依据', '已知事实', '现状'],
  Assumptions: ['Assumptions', '假设', '前提', '前提假设', '假设与前提'],
  Options: ['Options', '备选方案', '备选', '可选方案', '方案选项', '选项'],
  Recommendation: ['Recommendation', '建议', '推荐', '推荐方案', '结论与建议', '结论'],
  'Open questions': ['Open questions', '未决问题', '待决问题', '开放问题', '待确认事项', '未决'],
}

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

/** Strip markdown markers, numbering (`1.` / `一、`) and a trailing colon from a heading. */
function normalizeHeading(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/u, '')
    .replace(/^\d+\s*[.)、]\s*/u, '')
    .replace(/^[一二三四五六七八九十]+\s*[、.)]\s*/u, '')
    .replace(/^[*_`\s]+|[*_`\s]+$/gu, '')
    .replace(/[：:]\s*$/u, '')
    .trim()
}

/** Every canonical section one heading line stands for (compound headings count for each part). */
function sectionsOfHeading(heading: string): readonly MemoSection[] {
  const normalized = normalizeHeading(heading).toLowerCase()
  if (normalized === '') return []
  const parts = normalized.split(/\s*(?:&|＆|、|\/|和|与)\s*/u).filter(part => part !== '')
  const hits = new Set<MemoSection>()
  for (const section of MEMO_SECTIONS) {
    const aliases = MEMO_SECTION_ALIASES[section].map(alias => alias.toLowerCase())
    if (parts.some(part => aliases.some(alias => part === alias || part.startsWith(alias)))) hits.add(section)
  }
  if (hits.size === 0) {
    for (const section of MEMO_SECTIONS) {
      const aliases = MEMO_SECTION_ALIASES[section].map(alias => alias.toLowerCase())
      if (aliases.some(alias => normalized === alias || normalized.startsWith(`${alias} `))) hits.add(section)
    }
  }
  return [...hits]
}

/** The human-facing name of a section: canonical id first, Chinese alias for the principal. */
export function memoSectionLabel(section: MemoSection): string {
  const aliases = MEMO_SECTION_ALIASES[section]
  const chinese = aliases.find(alias => /[\u4e00-\u9fff]/u.test(alias))
  return chinese === undefined ? aliases[0]! : `${aliases[0]!}（${chinese}）`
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
  if (!BACKFILL_EVIDENCE_RE.test(remainder) && !BACKFILL_ACTORS_RE.test(remainder)) return undefined
  return { line: 0, text: line.trim(), match, detail: remainder.slice(0, 120) }
}

/** Check one decision memo's markdown text. */
export function checkDecisionMemo(text: string): ReadResult<MemoVerdict> {
  if (text.trim() === '') return corrupt('the memo is empty')
  const lines = text.split('\n')
  // Fenced code holds examples, not memo structure (BUG-140).
  const fenced: boolean[] = []
  let inFence = false
  lines.forEach((line, index) => {
    if (/^(?:```|~~~)/u.test(line.trim())) { fenced[index] = true; inFence = !inFence; return }
    fenced[index] = inFence
  })
  const headingLines: Array<{ readonly index: number; readonly level: number; readonly raw: string; readonly sections: readonly MemoSection[] }> = []
  lines.forEach((line, index) => {
    if (fenced[index] === true) return
    const match = /^(#{1,6})\s+/u.exec(line.trim())
    if (match === null) return
    headingLines.push({ index, level: match[1]!.length, raw: normalizeHeading(line.trim()), sections: sectionsOfHeading(line.trim()) })
  })

  const sectionsFound = MEMO_SECTIONS.filter((section) => {
    // Every alias hit counts, not just the first; the H1 document title is never a section, and a
    // deeper subheading inside a section is content, not the end of it (BUG-140).
    for (const heading of headingLines) {
      if (heading.level === 1 || !heading.sections.includes(section)) continue
      for (let index = heading.index + 1; index < lines.length; index += 1) {
        if (fenced[index] === true) continue
        const candidate = (lines[index] ?? '').trim()
        const next = /^(#{1,6})\s+/u.exec(candidate)
        if (next !== null && next[1]!.length <= heading.level) break
        if (candidate !== '' && next === null) return true
      }
    }
    return false
  })

  const placeholders: Placeholder[] = []
  const backfills: Backfill[] = []
  lines.forEach((line, index) => {
    if (fenced[index] === true) return
    for (const pattern of PLACEHOLDER_PATTERNS) {
      const match = pattern.exec(line)
      if (match === null) continue
      const backfill = classifyPlaceholder(line, match[0])
      if (backfill !== undefined) backfills.push({ ...backfill, line: index + 1 })
      else placeholders.push({ line: index + 1, text: line.trim(), match: match[0] })
      break
    }
  })
  return ok({ sectionsFound, headings: headingLines.map(entry => entry.raw), placeholders, backfills })
}
