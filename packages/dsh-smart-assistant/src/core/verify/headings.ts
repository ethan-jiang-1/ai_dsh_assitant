/**
 * Unified heading ownership & classification shared by the decision-memo gate and the citations
 * gate (`BUG-1121`).
 *
 * Pure module (zero `node:*`, zero `@deepseek-ai/*`): both gates normalize and classify headings
 * through {@link classifyVerifyHeading}. Compound Facts+Evidence headings such as `事实与依据` are
 * removed from {@link MEMO_SECTION_ALIASES} so `missingMemoSectionMessage` never steers authors
 * into a dual-owner heading, while legacy `## 事实与依据` stays backwards-compatible in both gates
 * (matched as `Facts` via `事实` + `与`, and audited strictly by `citations.ts`).
 *
 * @module src/core/verify/headings
 */

/** The canonical section ids a decision memo must carry (stable keys, never rendered raw). */
export const MEMO_SECTIONS = [
  'Facts',
  'Assumptions',
  'Options',
  'Recommendation',
  'Open questions',
] as const

/** One canonical memo section id. */
export type MemoSection = (typeof MEMO_SECTIONS)[number]

/**
 * Accepted headings per memo section. The first alias is the display form used in messages; every
 * alias is compared case-insensitively and may carry numbering (`1.` / `一、`) and a trailing colon.
 * Compound Facts+Evidence spellings (`事实与依据`) are intentionally omitted here so every
 * advertised memo alias is disjoint from evidence headings.
 */
export const MEMO_SECTION_ALIASES: Readonly<Record<MemoSection, readonly string[]>> = {
  Facts: ['Facts', '事实', '已知事实', '现状'],
  Assumptions: ['Assumptions', '假设', '前提', '前提假设', '假设与前提'],
  Options: ['Options', '备选方案', '备选', '可选方案', '方案选项', '选项'],
  Recommendation: ['Recommendation', '建议', '推荐', '推荐方案', '结论与建议', '结论'],
  'Open questions': ['Open questions', '未决问题', '待决问题', '开放问题', '待确认事项', '未决'],
}

/** Unified heading classification consumed by both `memo-gate.ts` and `citations.ts`. */
export interface VerifyHeadingClassification {
  /** Normalized bare heading title (no hashes, numbering, emphasis, or trailing colon). */
  readonly title: string
  /** Canonical memo sections matched by this heading (empty when negated or non-memo). */
  readonly memoSections: readonly MemoSection[]
  /** True when this heading (H1–H4) opens a strict evidence list. */
  readonly isEvidence: boolean
}

const EVIDENCE_HEADINGS_EXACT: readonly string[] = ['evidence']
const EVIDENCE_HEADINGS_PREFIX: readonly string[] = ['依据', '证据', '引用', '参考']
const NEGATED_HEADING_RE = new RegExp(
  '(?:不可用|不成立|失败|已过期|不要|不采纳|无需|为零|为空|作废|否定|并非|不是|\\bno\\b|\\bnot\\b|\\binvalid\\b|\\bfailed\\b|\\bexpired\\b|\\bnone\\b)',
  'iu',
)
const MEMO_COMPOUND_SPLIT_RE = /\s*(?:&|＆|、|,|，|\/|和|与|\band\b)\s*/u
const EVIDENCE_COMPOUND_SPLIT_RE = /\s*(?:&|＆|、|\/|和|与|(?<!不涉)(?<!未涉)及|,|，|\band\b)\s*/u

function unwrapHeadingOuter(text: string): string {
  return text
    .replace(/^[*_`\s]+|[*_`\s]+$/gu, '')
    .replace(/[：:]\s*$/u, '')
    .replace(/^[*_`\s]+|[*_`\s]+$/gu, '')
    .trim()
}

/**
 * Normalize one markdown heading line to its bare title: trim leading whitespace, strip hashes,
 * unwrap outer emphasis/code markers and trailing colons around Arabic and Chinese numbering
 * (handles `  ## 证据`, `## **1. 证据**：`, `## 1. **一、证据**：`, `## **证据：**`, and `## `).
 */
export function normalizeVerifyHeading(raw: string): string {
  const withoutHashes = raw.trimStart().replace(/^#{1,6}(?:\s+|$)/u, '').trim()
  const afterArabic = unwrapHeadingOuter(withoutHashes).replace(/^\d+\s*[.)、]\s*/u, '')
  const afterChinese = unwrapHeadingOuter(afterArabic).replace(/^[一二三四五六七八九十]+\s*[、.)]\s*/u, '')
  return unwrapHeadingOuter(afterChinese)
}

function aliasMatchesPart(part: string, alias: string): boolean {
  if (part === alias) return true
  if (!part.startsWith(alias)) return false
  const rest = part.slice(alias.length)
  return /^(?:[\s（(：:、—–-]|清单|列表|汇总|对比|说明|s\b)/iu.test(rest)
}

/**
 * Classify one markdown heading line for both the decision-memo gate and the citations gate.
 *
 * Negation (`NEGATED_HEADING_RE`) applies ONLY to `memoSections`, never to `isEvidence`, so a
 * negated evidence heading cannot bypass citation checking. Memo splitting excludes `及`
 * (`未涉及假设` / `涉及事实` never pass); evidence splitting uses `(?<!不涉)(?<!未涉)及` so
 * `证据及来源` and `涉及证据*` match (preserving original evidence coverage) while `不涉及证据`
 * and `未涉及证据` do not.
 */
export function classifyVerifyHeading(line: string): VerifyHeadingClassification {
  const trimmedLine = line.trim()
  const headingMatch = /^(#{1,6})\s+/u.exec(trimmedLine)
  const level = headingMatch !== null ? (headingMatch[1] ?? '#').length : 0
  const title = normalizeVerifyHeading(trimmedLine)
  const lower = title.toLowerCase()
  if (lower === '') {
    return { title: '', memoSections: [], isEvidence: false }
  }

  const memoParts = lower.split(MEMO_COMPOUND_SPLIT_RE).filter(part => part !== '')
  const memoHits = new Set<MemoSection>()
  if (!NEGATED_HEADING_RE.test(lower)) {
    for (const section of MEMO_SECTIONS) {
      const aliases = MEMO_SECTION_ALIASES[section].map(alias => alias.toLowerCase())
      if (memoParts.some(part => !NEGATED_HEADING_RE.test(part) && aliases.some(alias => aliasMatchesPart(part, alias)))) {
        memoHits.add(section)
      }
    }
    if (memoHits.size === 0) {
      for (const section of MEMO_SECTIONS) {
        const aliases = MEMO_SECTION_ALIASES[section].map(alias => alias.toLowerCase())
        if (aliases.some(alias => aliasMatchesPart(lower, alias))) memoHits.add(section)
      }
    }
  }

  const evidenceParts = lower.split(EVIDENCE_COMPOUND_SPLIT_RE).filter(part => part !== '')
  const isEvidence = headingMatch !== null
    && level <= 4
    && evidenceParts.some(part => EVIDENCE_HEADINGS_EXACT.includes(part)
      || EVIDENCE_HEADINGS_PREFIX.some(prefix => part.startsWith(prefix)))

  return { title, memoSections: [...memoHits], isEvidence }
}
