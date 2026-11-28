/**
 * The decision-memo gate: catches blurred facts/assumptions and standing placeholders
 * (TBD, TODO, "to be filled", bare `X%`, or bracketed fill markers).
 *
 * @module cabinet-core/verify/memo-gate
 */
import { corrupt, ok, type ReadResult } from '../safety/result.ts'

/** The headings a decision memo must carry. */
export const MEMO_SECTIONS = ['Facts', 'Assumptions', 'Options', 'Recommendation', 'Open questions'] as const

/** One placeholder found in the text. */
export interface Placeholder {
  readonly line: number
  readonly text: string
  readonly match: string
}

/** The gate's verdict. */
export interface MemoVerdict {
  readonly sectionsFound: readonly string[]
  readonly placeholders: readonly Placeholder[]
}

const PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /\bTBD\b/iu,
  /\bTODO\b/iu,
  /to be (?:filled|decided|determined)/iu,
  /\bX+%/u,
  /\[\s*(?:fill|insert|your answer)/iu,
  /\u5f85\u8865|\u5f85\u5b9a|\u5f85\u586b/u,
]

/** Check one decision memo's markdown text. */
export function checkDecisionMemo(text: string): ReadResult<MemoVerdict> {
  if (text.trim() === '') return corrupt('the memo is empty')
  const lines = text.split('\n')
  const sectionsFound = MEMO_SECTIONS.filter(section => {
    const headingRe = new RegExp(`^#{1,3}\\s+(?:\\d+\\.\\s+)?${section}:?\\s*$`, 'iu')
    const start = lines.findIndex(line => headingRe.test(line.trim()))
    if (start === -1) return false
    for (let index = start + 1; index < lines.length; index += 1) {
      const candidate = (lines[index] ?? '').trim()
      if (/^#{1,3}\s+/u.test(candidate)) break
      if (candidate !== '') return true
    }
    return false
  })
  const placeholders: Placeholder[] = []
  lines.forEach((line, index) => {
    for (const pattern of PLACEHOLDER_PATTERNS) {
      const match = pattern.exec(line)
      if (match !== null) {
        placeholders.push({ line: index + 1, text: line.trim(), match: match[0] })
        break
      }
    }
  })
  return ok({ sectionsFound, placeholders })
}
