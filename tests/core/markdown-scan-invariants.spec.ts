/**
 * Markdown block/inline scan invariants shared by the relative-link, memo and citation gates.
 * Round-8 domain suite: HTML comments (BUG-1019), multiline reference definitions (BUG-1020),
 * CommonMark inline-link tokenization (BUG-1028), fenced `#section=` anchors (BUG-1043),
 * multiline code spans (BUG-1081) and block containers / indented code (BUG-1082).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkCitations, checkDecisionMemo, checkRelativeLinks, citationsFromRecord } from 'cabinet-core'
import {
  extractMarkdownLinks,
  scanMarkdownLines,
} from '../../packages/dsh-smart-assistant/src/core/verify/markdown-scan.ts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'md-scan-invariants-'))
  dirs.push(dir)
  return dir
}

describe('markdown scan: HTML comments do not open code fences', () => {
  it('keeps the comment-contained fence marker out of fence state and keeps following links live', () => {
    const text = '<!--\n```\n-->\n[broken](missing.md)\n'
    expect(scanMarkdownLines(text).slice(0, 4).map(entry => entry.inFence)).toEqual([false, false, false, false])

    const dir = tempDir()
    expect(checkRelativeLinks(text, dir).problems).toEqual([
      { line: 4, label: 'broken', target: 'missing.md', reason: 'missing' },
    ])

    const memo = [
      '## 事实',
      'ok',
      '<!--',
      '```',
      '-->',
      'TBD',
      '## 假设',
      'x',
      '## 备选方案',
      'x',
      '## 建议',
      'x',
      '## 未决问题',
      'x',
    ].join('\n')
    const verdict = checkDecisionMemo(memo)
    expect(verdict.kind).toBe('ok')
    if (verdict.kind === 'ok') {
      expect(verdict.value.sectionsFound).toEqual([
        'Facts',
        'Assumptions',
        'Options',
        'Recommendation',
        'Open questions',
      ])
      expect(verdict.value.placeholders.map(placeholder => placeholder.match)).toEqual(['TBD'])
    }
  })

  it('does not let an inline-code `<!--` swallow a real comment or the following link', () => {
    const dir = tempDir()
    const text = [
      'Inline `<!--` then <!-- hidden [nope](hidden.md) --> [real](missing.md)',
      '<!-- unclosed comment marker',
      '[after-unclosed](after.md)',
    ].join('\n')
    expect(checkRelativeLinks(text, dir).problems.map(problem => problem.target)).toEqual([
      'missing.md',
      'after.md',
    ])
  })
})

describe('markdown scan: multiline CommonMark link reference definitions', () => {
  it('reads a destination or title that begins on the following line', () => {
    const dir = tempDir()
    expect(checkRelativeLinks('[text][ref]\n\n[ref]:\n  missing.md\n', dir).problems).toEqual([
      { line: 1, label: 'text', target: 'missing.md', reason: 'missing' },
    ])
    expect(checkRelativeLinks('[text][ref]\n\n[ref]: missing.md\n  "Title (v)"\n', dir).problems.map(p => p.target))
      .toEqual(['missing.md'])
    expect(checkRelativeLinks('[text][ref]\n\n[ref]:\n  missing.md\n  "Title"\n', dir).problems.map(p => p.target))
      .toEqual(['missing.md'])
    // A plain following line is not swallowed as a title.
    expect(checkRelativeLinks('[text][ref]\n\n[ref]: missing.md\nnext paragraph\n', dir).problems.map(p => p.target))
      .toEqual(['missing.md'])
  })

  it('resolves a blockquote reference definition and skips the whole definition from link extraction', () => {
    const dir = tempDir()
    expect(checkRelativeLinks('[text][ref]\n\n> [ref]: missing.md\n', dir).problems).toEqual([
      { line: 1, label: 'text', target: 'missing.md', reason: 'missing' },
    ])
    expect(citationsFromRecord('## 证据\n- [text][ref]\n\n> [ref]: missing.md\n')).toEqual([
      { target: 'missing.md', claim: 'text' },
    ])
  })
})

describe('markdown scan: CommonMark inline link tokenization', () => {
  it('handles nested labels, nested images, balanced destinations, quoted titles and escapes', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'exists.md'), '# exists\n', 'utf8')
    writeFileSync(join(dir, 'doc(1).md'), '# paren\n', 'utf8')

    expect(checkRelativeLinks('[见 [附录 A]](missing.md)\n', dir).problems).toEqual([
      { line: 1, label: '见 [附录 A]', target: 'missing.md', reason: 'missing' },
    ])
    expect(checkRelativeLinks('[![alt](exists.md)](missing.md)\n', dir).problems).toEqual([
      { line: 1, label: '![alt](exists.md)', target: 'missing.md', reason: 'missing' },
    ])
    expect(checkRelativeLinks('[a [b]](missing.md)\n', dir).problems.map(p => p.target)).toEqual(['missing.md'])
    expect(checkRelativeLinks('[x](doc(1).md)\n', dir).problems).toEqual([])
    expect(checkRelativeLinks('[x](exists.md "t (v)")\n', dir).problems).toEqual([])
    // A quoted title may contain unbalanced parentheses (the quote is an opaque title region).
    expect(checkRelativeLinks('[x](exists.md "t ) v")\n', dir).problems).toEqual([])
    expect(checkRelativeLinks('\\[x\\](missing.md)\n', dir).problems).toEqual([])

    // The tokenizer keeps raw offsets (citationsFromRecord slices the surrounding text with them).
    const links = extractMarkdownLinks('[x](exists.md "t (v)") tail', new Map())
    expect(links).toEqual([
      { label: 'x', target: 'exists.md', rawStart: 0, rawEnd: 22, kind: 'inline' },
    ])
  })
})

describe('markdown scan: fenced #section= anchors are not real headings', () => {
  it('rejects a section anchor that only exists inside a code fence while accepting a real heading', () => {
    const ws = tempDir()
    writeFileSync(join(ws, 'a.md'), '# Report\n\n```text\n## Secret Appendix\n```\n\nProse only.\n', 'utf8')
    const fenced = checkCitations(ws, [{ target: 'a.md#section=Secret Appendix', claim: 'x' }])
    expect(fenced.kind).toBe('ok')
    if (fenced.kind === 'ok') {
      expect(fenced.value.problems.map(problem => problem.reason)).toEqual(['section-not-found'])
    }

    writeFileSync(join(ws, 'b.md'), '# Report\n\n## Real Section\n\nProse.\n', 'utf8')
    const real = checkCitations(ws, [{ target: 'b.md#section=Real Section', claim: 'x' }])
    expect(real.kind).toBe('ok')
    if (real.kind === 'ok') expect(real.value.problems).toEqual([])

    writeFileSync(join(ws, 'c.md'), '# Report\n\n    ## Indented Code Heading\n\nProse.\n', 'utf8')
    const indented = checkCitations(ws, [{ target: 'c.md#section=Indented Code Heading', claim: 'x' }])
    expect(indented.kind).toBe('ok')
    if (indented.kind === 'ok') {
      expect(indented.value.problems.map(problem => problem.reason)).toEqual(['section-not-found'])
    }
  })
})

describe('markdown scan: multiline inline code spans are code, not links', () => {
  it('ignores a link example whose backtick span closes on a later line', () => {
    const dir = tempDir()
    expect(checkRelativeLinks('`[fake](missing.md)\n`\n', dir).problems).toEqual([])
    expect(citationsFromRecord('## 证据\n- `[fake](missing.md)\n`\n')).toEqual([])
  })

  it('still parses a real link after the closing backtick on the same line', () => {
    const dir = tempDir()
    expect(checkRelativeLinks('`[fake](missing.md)\n` [real](missing.md)\n', dir).problems).toEqual([
      { line: 2, label: 'real', target: 'missing.md', reason: 'missing' },
    ])
  })
})

describe('markdown scan: blockquote/list fences and four-space indented code', () => {
  it('treats blockquote and list-item fences as code', () => {
    const dir = tempDir()
    expect(checkRelativeLinks('> ```\n> [q](missing.md)\n> ```\n', dir).problems).toEqual([])
    expect(checkRelativeLinks('- item\n\n    ```\n    [x](missing.md)\n    ```\n', dir).problems).toEqual([])
    // A list item can start with a fence on the marker line itself.
    expect(checkRelativeLinks('- ```\n  [x](missing.md)\n  ```\n', dir).problems).toEqual([])
    expect(checkRelativeLinks('1. ```\n   [x](missing.md)\n   ```\n', dir).problems).toEqual([])
  })

  it('treats a four-space indented line as an indented code block, not a link', () => {
    const dir = tempDir()
    expect(checkRelativeLinks('    [x](missing.md)\n', dir).problems).toEqual([])
    // An indented line that continues a paragraph is not an indented code block.
    expect(checkRelativeLinks('paragraph\n    [x](missing.md)\n', dir).problems.map(p => p.target))
      .toEqual(['missing.md'])
  })

  it('honours 1-3 space indentation before list markers that open a fence', () => {
    const dir = tempDir()
    for (const [marker, indent] of [
      ['-', 1], ['-', 2], ['-', 3],
      ['1.', 1], ['1.', 2], ['1.', 3],
    ] as const) {
      const lead = ' '.repeat(indent)
      const bodyIndent = ' '.repeat(indent + marker.length + 1)
      const text = `${lead}${marker} \`\`\`\n${bodyIndent}[x](missing.md)\n${bodyIndent}\`\`\`\n`
      expect(checkRelativeLinks(text, dir).problems, text).toEqual([])
      expect(scanMarkdownLines(text).map(entry => entry.inFence), text).toEqual([true, true, true, false])
      expect(checkRelativeLinks(`${text}after [real](missing.md)\n`, dir).problems.map(p => p.target), text)
        .toEqual(['missing.md'])
    }
  })

  it('resets paragraph state after HTML blocks and thematic breaks', () => {
    const dir = tempDir()
    for (const text of [
      '<!-- x -->\n    [x](missing.md)\n',
      '---\n    [x](missing.md)\n',
      'Title\n===\n    [x](missing.md)\n',
      '[ref]: missing.md\n    [x](missing.md)\n',
      '<div>\n</div>\n    [x](missing.md)\n',
    ]) {
      expect(checkRelativeLinks(text, dir).problems, text).toEqual([])
    }
    // The boundary itself does not disable link checking for the following paragraph.
    expect(checkRelativeLinks('<!-- x -->\n[x](missing.md)\n', dir).problems.map(p => p.target))
      .toEqual(['missing.md'])
  })

  it('scans long documents without copying a suffix array for every line', () => {
    const lines = (count: number): string => Array.from(
      { length: count },
      (_, index) => (index % 500 === 0 ? '<!-- note -->' : 'plain text line without markup'),
    ).join('\n')
    const small = lines(10_000)
    const large = lines(60_000)
    scanMarkdownLines(small)
    scanMarkdownLines(large)
    const elapsed = (input: string): number => {
      const start = performance.now()
      scanMarkdownLines(input)
      return performance.now() - start
    }
    const smallMs = Math.min(elapsed(small), elapsed(small), elapsed(small))
    const largeMs = Math.min(elapsed(large), elapsed(large), elapsed(large))
    expect(largeMs).toBeLessThan(Math.max(1000, smallMs * 20))
  })
})
