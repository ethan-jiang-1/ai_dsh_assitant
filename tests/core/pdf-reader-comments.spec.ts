/**
 * PDF `%` comments are lexical trivia. Brackets/parentheses inside them must not consume or
 * unbalance a later real text operator in the same BT block.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { extractDocumentText } from 'cabinet-core'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('PDF text scanner comments', () => {
  it('keeps real operators after bracket, unmatched-parenthesis, CR-only, and operand-separating comments', () => {
    const root = mkdtempSync(join(tmpdir(), 'pdf-reader-comments-'))
    roots.push(root)
    const path = join(root, 'comments.pdf')
    writeFileSync(
      path,
      '%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT\n'
      + '% [\n(LOST_ONE) Tj\n% ]\n'
      + '(KEPT_TWO) Tj\n'
      + '% (draft comment\n'
      + '(KEPT_THREE) Tj\n'
      + 'ET\nendstream\nendobj\n%%EOF\n',
      'latin1',
    )

    const res = extractDocumentText(path)
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.content).toContain('LOST_ONE')
      expect(res.content).toContain('KEPT_TWO')
      expect(res.content).toContain('KEPT_THREE')
    }

    // PDF EOL is CR, LF, or CRLF. A comment at CR must not hide the rest of the BT block.
    const crPath = join(root, 'comments-cr.pdf')
    writeFileSync(
      crPath,
      '%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT\r% [\r(LOST_CR) Tj\r(KEPT_CR) Tj\rET\nendstream\nendobj\n%%EOF\n',
      'latin1',
    )
    const crRes = extractDocumentText(crPath)
    expect(crRes.ok).toBe(true)
    if (crRes.ok) {
      expect(crRes.content).toContain('LOST_CR')
      expect(crRes.content).toContain('KEPT_CR')
    }

    // Comments are token-separating whitespace between an operand and its operator, and inside
    // a TJ array a comment's `]` must not end the array.
    const operatorPath = join(root, 'comments-operators.pdf')
    writeFileSync(
      operatorPath,
      '%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT\n'
      + '(FIRST_ONE) % operator comment\nTj\n'
      + '[(ARRAY_ONE) -200 % ] not an array close\n(ARRAY_TWO)] TJ\n'
      + 'ET\nendstream\nendobj\n%%EOF\n',
      'latin1',
    )
    const operatorRes = extractDocumentText(operatorPath)
    expect(operatorRes.ok).toBe(true)
    if (operatorRes.ok) {
      expect(operatorRes.content).toContain('FIRST_ONE')
      expect(operatorRes.content).toContain('ARRAY_ONE')
      expect(operatorRes.content).toContain('ARRAY_TWO')
    }
  })
})
