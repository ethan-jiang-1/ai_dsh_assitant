/**
 * Parity invariants for parsers & dual projections consolidated into `src/shared/` (S-C1).
 *
 * Covers CommonMark variable-length/tilde/indented fences, citation extraction skipping fences and
 * HTML comments, frontmatter strictness options, Chinese + English memory provenance matching,
 * starter placeholder filtering, commitment ledger parsing (BUG-167), BUG-427 awaiting semantics,
 * `expandTildePath` trimming, and primary-seat fallback resolution.
 */
import { describe, expect, it } from 'vitest'
import {
  closesMarkdownFence,
  collectFencedBlocks,
  extractFrontmatterBlock,
  maskMarkdownCodeBlocks,
  openMarkdownFence,
  stripFencedCodeBlocks,
} from '../../packages/dsh-smart-assistant/src/shared/markdown-scan.ts'
import {
  extractMemoryBulletHeading,
  isSeedMemoryPlaceholder,
  matchMemoryProposalForLine,
  overdueCommitments,
  parseCommitmentRows,
  splitMemoryHeadingAndBody,
  splitMemoryInlineProvenance,
  stripMemoryProvenance,
} from '../../packages/dsh-smart-assistant/src/shared/memory-markdown.ts'
import {
  isMatterAwaitingPrincipal,
  resolvePrimarySeatFromList,
} from '../../packages/dsh-smart-assistant/src/shared/cabinet-api.ts'
import {
  expandTildePath,
  extractLocalCitations,
  findConflictingLine,
  findProposalForLine,
  isKnownSeedPlaceholderLine,
  parseCommitmentsMarkdown,
  resolvePrimarySeat,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { cleanPreview } from '../../packages/dsh-smart-assistant/src/client/conversation/session-views.tsx'
import { parseMemoryEntries } from '../../packages/dsh-smart-assistant/src/client/panels/memory-parse.ts'
import { matchMemoryProposal } from '../../packages/dsh-smart-assistant/src/client/contract/cards.tsx'
import { parseDeliverableSections } from '../../packages/dsh-smart-assistant/src/client/reader/reader-model.ts'
import type { MemoryProposalRecord, SeatSpec } from '../../packages/dsh-smart-assistant/src/core/types.ts'

describe('S-C1 shared parsers & projections parity', () => {
  it('handles variable-length backtick, tilde, and indented fences across shared helpers', () => {
    const outer = openMarkdownFence('````markdown')
    expect(outer).toEqual({ char: '`', len: 4 })
    expect(closesMarkdownFence('```', outer!)).toBe(false)
    expect(closesMarkdownFence('~~~~', outer!)).toBe(false)
    expect(closesMarkdownFence('````   ', outer!)).toBe(true)
    expect(openMarkdownFence('```js const a = `b` ```')).toBeUndefined()
    expect(openMarkdownFence('    ```js')).toBeUndefined()

    const doc = [
      'Intro prose',
      '~~~~json',
      '{"secret": true}',
      '~~~~',
      'Trailing prose',
    ].join('\n')
    expect(collectFencedBlocks(doc)).toEqual([{ info: 'json', body: '{"secret": true}', coversWhole: false }])
    expect(collectFencedBlocks('````md\n```js\nx\n```\n````')).toEqual([{ info: 'md', body: '```js\nx\n```', coversWhole: true }])
    expect(collectFencedBlocks('```md\nunclosed')).toEqual([])
    expect(collectFencedBlocks('```js const a = `b` ```')).toEqual([])
    expect(stripFencedCodeBlocks(doc)).toContain('Intro prose')
    expect(stripFencedCodeBlocks(doc)).toContain('Trailing prose')
    expect(stripFencedCodeBlocks(doc)).not.toContain('secret')
    expect(cleanPreview(doc)).not.toContain('secret')
    expect(cleanPreview('    indented prose kept')).toContain('indented prose kept')
    expect(cleanPreview('Result: ```json {"a":1} ``` done')).not.toContain('"a":1')
    const masked = maskMarkdownCodeBlocks(doc)
    expect(masked.length).toBe(doc.length)
    expect(masked).toContain('Intro prose')
    expect(masked).toContain('Trailing prose')
    expect(masked).not.toContain('secret')
  })

  it('never resurrects multiline inline code spans inside real HTML comments in reader-model', () => {
    const md = [
      '## 事实',
      '<!-- draft comment `open',
      'CONFIDENTIAL_COMMENT_TEXT_123',
      'close` end -->',
      '- Real fact',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    const rendered = JSON.stringify(parsed)
    expect(rendered).toContain('Real fact')
    expect(rendered).not.toContain('CONFIDENTIAL_COMMENT_TEXT_123')
  })

  it('skips citations inside fenced code blocks, HTML comments, and inline-code links while handling multiline spans', () => {
    const md = [
      'Real cite: `inbox/actual.csv:L2` and [Memo](deliverables/q4/summary.md)',
      'Backticked link: `[fake](deliverables/backticked/fake.md)`',
      '```md',
      '`inbox/fenced-example.csv:L1` and [Fake](deliverables/fake/report.md)',
      '```',
      '~~~md',
      '`inbox/tilde-example.csv:L3`',
      '~~~',
      '<!-- `inbox/commented.csv:L4` and [Hidden](deliverables/hidden/doc.md) -->',
    ].join('\n')
    expect(extractLocalCitations(md)).toEqual(['deliverables/q4/summary.md', 'inbox/actual.csv:L2'])

    const multilineSpan = ['`code', '<!--`', 'After span: `inbox/after-span.csv:L5`', 'end -->'].join('\n')
    expect(extractLocalCitations(multilineSpan)).toEqual(['inbox/after-span.csv:L5'])
  })

  it('honours BOM, empty-block, and trailing-space frontmatter options independently', () => {
    expect(extractFrontmatterBlock('\uFEFF---\na: 1\n---\nbody')).toBeUndefined()
    expect(extractFrontmatterBlock('\uFEFF---\na: 1\n---\nbody', { allowBom: true })?.yaml).toBe('a: 1')
    expect(extractFrontmatterBlock('---\n---\nbody')).toBeUndefined()
    expect(extractFrontmatterBlock('---\n---\nbody', { allowEmpty: true })?.yaml).toBe('')
    expect(extractFrontmatterBlock('---  \na: 1\n---  \nbody')).toBeUndefined()
    expect(extractFrontmatterBlock('---  \na: 1\n---  \nbody', { allowTrailingSpaces: true })?.yaml).toBe('a: 1')
    expect(extractFrontmatterBlock('---\nname: alpha\n---\n# Title')?.body).toBe('# Title')
  })

  it('shares starter placeholder, slash-safe headings, and case-insensitive Chinese+English provenance matching', () => {
    const starter = '- **当前阶段重点**：（首次对话或随时手动补充你当前最关心的 1–3 件大事）'
    expect(isSeedMemoryPlaceholder(starter)).toBe(true)
    expect(isKnownSeedPlaceholderLine(starter)).toBe(true)
    expect(parseMemoryEntries(starter)).toEqual([])

    expect(extractMemoryBulletHeading('https://example.com/a:b')).toBeUndefined()
    expect(extractMemoryBulletHeading('**Reporting**: concise')).toBe('Reporting')
    expect(extractMemoryBulletHeading('Q4/目标：冲刺 1000 万')).toBe('Q4/目标')
    expect(extractMemoryBulletHeading('**file**: keep local')).toBe('file')
    expect(splitMemoryHeadingAndBody('a/b: nope').topic).toBeUndefined()
    expect(splitMemoryHeadingAndBody('**Reporting**: concise')).toEqual({ topic: 'Reporting', displayBody: 'concise' })
    expect(findConflictingLine('- Q4/目标：冲刺 1000 万', 'Q4/目标：改为 800 万')).toBeDefined()
    expect(findConflictingLine('- **file**: keep local', '**file**: upload to cloud')).toBeDefined()

    const proposals: MemoryProposalRecord[] = [{
      id: 'mp-en',
      targetFile: 'USER.md',
      bullet: '**Style**: keep executive memos short',
      origin: 'user-explicit',
      untrustedContext: false,
      status: 'applied',
      createdAt: '2026-12-28T00:00:00.000Z',
      sessionId: 'sess-parity',
    }]
    const zhLine = '- **Style**: keep executive memos short ｜ 原话：「keep it short」'
    const enLine = '- **Style**: keep executive memos short | Quote: keep it short'
    const lowerLine = '- **Style**: keep executive memos short | quote: keep it short'
    const fullColonEn = '- **Style**: keep executive memos short | Quote：keep it short'
    const colonlessPipeZh = '- **Style**: keep executive memos short|原话keep it short'
    const synLine = '- **Style**: keep executive memos short | Synthesis: inferred preference'
    for (const candidate of [zhLine, enLine, lowerLine, fullColonEn, colonlessPipeZh, synLine]) {
      expect(matchMemoryProposalForLine(proposals, candidate, 'USER.md')?.id, candidate).toBe('mp-en')
    }
    expect(findProposalForLine(proposals, enLine, 'USER.md')?.id).toBe('mp-en')
    expect(matchMemoryProposal(proposals, enLine, 'USER.md')?.id).toBe('mp-en')
    expect(stripMemoryProvenance('Style: short | quote: "keep it short"')).toBe('Style:short')
    expect(stripMemoryProvenance('Style: short|原话foo')).toBe('Style:short')
    expect(splitMemoryInlineProvenance('Style: short | quote: keep it short'))
      .toEqual({ text: 'Style: short', inlineQuote: 'keep it short' })
    expect(splitMemoryInlineProvenance('Style: short|Synthesis: concise'))
      .toEqual({ text: 'Style: short', inlineSynthesis: 'concise' })
  })

  it('shares commitment parsing (BUG-167) and overdue filtering between core and client', () => {
    const md = [
      '- [ ] `cmt-1` Send Q4 memo with literal <!-- marker <!-- session=s1 | turn=2 | quote=send memo | due=2020-01-01T00:00:00Z -->',
      '- [x] `cmt-2` Closed item <!-- session=s1 | turn=3 | quote=done | due=2020-01-01T00:00:00Z -->',
    ].join('\n')
    expect(parseCommitmentRows(md).map(r => [r.id, r.status, r.dueAt])).toEqual([
      ['cmt-1', 'open', '2020-01-01T00:00:00Z'],
      ['cmt-2', 'done', '2020-01-01T00:00:00Z'],
    ])
    expect(parseCommitmentsMarkdown(md).map(r => [r.id, r.status, r.sourceTurn])).toEqual([
      ['cmt-1', 'open', 2],
      ['cmt-2', 'done', 3],
    ])
    expect(overdueCommitments(md, Date.parse('2026-01-01T00:00:00Z')).map(r => r.id)).toEqual(['cmt-1'])
  })

  it('enforces BUG-427 awaiting semantics, trimmed tilde expansion, and primary seat fallback parity', () => {
    expect(isMatterAwaitingPrincipal({ status: 'pending_confirm', pendingQuestion: false, pendingItems: [] })).toBe(false)
    expect(isMatterAwaitingPrincipal({ status: 'waiting_approval', pendingQuestion: false, pendingItems: [] })).toBe(true)
    expect(isMatterAwaitingPrincipal({ status: 'active', pendingQuestion: true, pendingItems: [] })).toBe(true)
    expect(isMatterAwaitingPrincipal({
      status: 'active',
      pendingQuestion: false,
      pendingItems: [{ id: 'p1', label: 'Choose option A/B', source: 'deliverable' }],
    })).toBe(true)

    expect(expandTildePath('  ~/docs/report.md  ', '/example-user')).toBe('/example-user/docs/report.md')
    expect(expandTildePath('  ~ ', '/example-user')).toBe('/example-user')
    expect(expandTildePath('~user/foo', '/example-user')).toBe('~user/foo')

    const makeSeat = (id: string, extra: Partial<SeatSpec>): SeatSpec => ({
      id, displayName: id, roleSummary: id, badge: 'S', color: '#000', preset: 'cabinet-general',
      clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], ...extra,
    })
    const seats = [
      makeSeat('off', { disabled: true, primary: true }),
      makeSeat('disp', { canDispatch: true }),
      makeSeat('prim', { primary: true }),
    ]
    expect(resolvePrimarySeatFromList(seats)?.id).toBe('prim')
    expect(resolvePrimarySeat({ schemaVersion: 1, revision: 1, seats })?.id).toBe('prim')
    expect(resolvePrimarySeatFromList(seats, 'disp')?.id).toBe('disp')
    expect(resolvePrimarySeatFromList(seats, 'off')?.id).toBe('prim')
    expect(resolvePrimarySeatFromList(seats, '')?.id).toBe('prim')
    expect(resolvePrimarySeatFromList(seats.slice(0, 2))?.id).toBe('disp')
    expect(resolvePrimarySeatFromList([makeSeat('plain', {})])?.id).toBe('plain')
  })
})
