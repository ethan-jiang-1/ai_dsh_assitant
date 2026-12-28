/**
 * Salvaged client primitives tests: `stripUnsafeHtml`, `MarkdownSafe`, `reader-model`,
 * `SourceLinkedReader`, `i18n`, and `installThemeVars`.
 */
import * as React from 'react'
import { describe, expect, it } from 'vitest'
import { bindLocaleSource, currentProductLang, fmtErr, resolveProductLang, tr } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { installThemeVars } from '../../packages/dsh-smart-assistant/src/client/contract/theme'
import { MarkdownSafe, stripUnsafeHtml } from '../../packages/dsh-smart-assistant/src/client/contract/markdown-safe'
import { maskMultilineInlineCodeSpans, scanMarkdownFenceLines } from '../../packages/dsh-smart-assistant/src/client/contract/markdown-fence'
import { maskMultilineInlineCodeSpans as hostMaskMultilineInlineCodeSpans, scanMarkdownLines } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { parseMemoryItems, updateMemoryLine } from '../../packages/dsh-smart-assistant/src/client/contract/cards'
import {
  buildReaderViewProps,
  buildSourceLines,
  buildVerifyRows,
  parseCsvDraftTable,
  parseDeliverableSections,
} from '../../packages/dsh-smart-assistant/src/client/reader/reader-model'
import { SourceLinkedReader } from '../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader'

describe('salvaged client primitives', () => {
  it('neutralizes obfuscated HTML/script XSS payloads in stripUnsafeHtml', () => {
    const clean = stripUnsafeHtml('<scr<script>ipt>alert(1)</script><img src=x onerror=alert(2)>Safe **bold**')
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('<img')
    expect(clean).not.toMatch(/onerror\s*=/i)
    expect(clean).toContain('Safe **bold**')
  })

  it('keeps maths, emails, placeholders and `on…=` words that are not tags', () => {
    const prose = '当 a < b 且 b > c 时，邮件 a<b@corp.com>，占位符 <你的名字>，one = 1 online = true'
    const clean = stripUnsafeHtml(prose)
    expect(clean).toContain('a < b')
    expect(clean).toContain('a<b@corp.com>')
    expect(clean).toContain('<你的名字>')
    expect(clean).toContain('one = 1')
    expect(clean).toContain('online = true')
  })

  it('parses structured deliverable markdown, highlights source lines, and projects seat-agnostic reader props', () => {
    const md = [
      '## 事实',
      '- **Q3 净营收** 1,300 万 (`sources/q3.csv:L14-L16`)',
      '- **中文底稿营收** 3,420 万 (`inbox/Q3-AI标的财务明细.csv:L2-L3`)',
      '## 假设',
      '- Q4 渠道费率维持不变',
      '## 建议',
      '- 优先推进方案 A',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    expect(parsed.facts).toHaveLength(2)
    expect(parsed.facts[0]?.citation).toBe('sources/q3.csv:L14-L16')
    expect(parsed.facts[0]?.text).not.toContain('**')
    expect(parsed.facts[1]?.citation).toBe('inbox/Q3-AI标的财务明细.csv:L2-L3')
    expect(parsed.facts[1]?.text).not.toContain('**')
    expect(parsed.assumptions).toEqual(['Q4 渠道费率维持不变'])
    expect(parsed.recommendations).toEqual(['优先推进方案 A'])

    const lines = buildSourceLines({
      ok: true,
      path: 'sources/q3.csv',
      content: 'line1\nline2\nline3\n',
      truncated: false,
      highlightLines: [2, 3],
    })
    expect(lines.map(l => l.highlight === true)).toEqual([false, true, true])

    const csv = parseCsvDraftTable('a,b\n1,2\n3,4\n')
    expect(csv?.headers).toEqual(['a', 'b'])
    expect(csv?.rows).toHaveLength(2)

    const props = buildReaderViewProps(
      {
        target: {
          title: 'Q3 经营复核',
          dir: 'deliverables/2026-11-28-q3',
          authorLabel: '财务顾问',
          arithmetic: {
            figures: [{ label: 'gross', value: 1420, script: 'calc.py' }],
            totals: [{ label: 'net', over: ['gross'], value: 1300, script: 'calc.py' }],
          },
        },
        bundle: {
          ok: true,
          dir: 'deliverables/2026-11-28-q3',
          files: ['README.md', 'memo.md'],
          primaryFile: 'memo.md',
          primaryContent: md,
          citations: ['sources/q3.csv'],
        },
        scriptLines: [{ text: 'sum = 1300', highlight: true }],
        sourceLines: lines,
      },
      { onSelectFact: () => {} },
    )
    expect(props.attributionBadge).toContain('财务顾问')
    const verifiedCoAuthor = buildReaderViewProps({
      target: { title: '联合核验', dir: 'deliverables/2026-12-28-co', authorLabel: '调研与情报官', verifierLabels: ['私人主理人'] },
      verificationTrust: 'host-recomputed',
      verificationRows: [{ label: '合计', value: '100', ok: true }],
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(verifiedCoAuthor.attributionBadge).toBe('调研与情报官起草 · 私人主理人复核 ✓')
    const editedAfterVerify = buildReaderViewProps({
      target: { title: '联合核验', dir: 'deliverables/2026-12-28-co', authorLabel: '调研与情报官', verifierLabels: ['私人主理人'] },
      receiptStale: true,
      verificationRows: [],
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(editedAfterVerify.attributionBadge).toContain('正文已变')
    expect(editedAfterVerify.attributionBadge).not.toContain('✓')
    const omittedStaleFlag = buildReaderViewProps({
      target: { title: '未标陈旧', dir: 'deliverables/2026-12-28-omit', authorLabel: '调研与情报官', verifierLabels: ['私人主理人'] },
      verificationRows: [],
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(omittedStaleFlag.attributionBadge).toBe('调研与情报官起草')
    const selfVerifiedStale = buildReaderViewProps({
      target: { title: '自核已改', dir: 'deliverables/2026-12-28-self', authorLabel: '私人主理人', verifierLabels: ['私人主理人'] },
      receiptStale: true,
      verificationRows: [],
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(selfVerifiedStale.attributionBadge).toBe('私人主理人起草 · 曾由私人主理人复核（正文已变）')
    const qualitativeNotStale = buildReaderViewProps({
      target: { title: '定性报告', dir: 'deliverables/2026-12-28-qual', authorLabel: '调研与情报官', verifierLabels: ['私人主理人'] },
      receiptStale: false,
      verificationRows: [],
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(qualitativeNotStale.attributionBadge).toBe('调研与情报官起草')
    expect(props.verificationRows[0]?.label).toBe('net')
    // BUG-116: nothing host-checked here — the fallback rows carry no green tick.
    expect(buildVerifyRows({
      title: 't', dir: 'd',
      arithmetic: { figures: [{ label: 'g', value: 1300, script: '1000+300' }], totals: [] },
    }).every(row => row.ok === undefined)).toBe(true)
    // BUG-116: a seat-declared record travels with its reason, so the reader can say「席位自报」.
    const seatDeclared = buildReaderViewProps({
      target: { title: 'Q3 经营复核', dir: 'deliverables/2026-11-28-q3' },
      verificationRows: [{ label: '营收合计', value: '¥9,999 万' }],
      verificationTrust: 'seat-declared',
      verificationTrustReason: '「营收合计」= 9999 在交付正文里找不到，宿主无法复算',
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(seatDeclared.verificationTrust).toBe('seat-declared')
    expect(seatDeclared.verificationTrustReason).toContain('找不到')
    expect(typeof MarkdownSafe({ content: '# Heading\n\nBody' })).toBe('object')
    expect(typeof SourceLinkedReader).toBe('function')
  })

  it('resolves zh/en localization reactively across all 8 DSH 0.2.2 locales and exposes semantic theme vars (BUG-455)', () => {
    expect(resolveProductLang('en-US')).toBe('en')
    expect(resolveProductLang('zh-CN')).toBe('zh')
    expect(resolveProductLang('zh-Hant')).toBe('zh')
    expect(resolveProductLang(undefined)).toBe('zh')
    expect(resolveProductLang('')).toBe('zh')
    for (const loc of ['en', 'de', 'ja', 'fr', 'es', 'ru', 'pt', 'de-DE', 'ja-JP', 'pt-BR']) {
      expect(resolveProductLang(loc), `non-zh locale ${loc} must fall back to en`).toBe('en')
    }
    expect(tr('中文', 'English', 'en')).toBe('English')
    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'en-US' }),
    })
    expect(currentProductLang()).toBe('en')
    unbind()
    expect(currentProductLang()).toBe('zh')
    // Headless no-DOM call is a safe no-op
    expect(() =>{  installThemeVars({ effect: () => {} }) }).not.toThrow()
  })

  it('ignores emails and dotted software names instead of misreading them as file citations', () => {
    const md = [
      '## 事实',
      '- 联系 cfo@example.com 核对 Node.js 与 next.js 运行环境及 example.org 域名',
      '- **真实引用** 收入 500 万 (`sources/q3.csv:L14`)',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    expect(parsed.facts[0]?.citation).toBeUndefined()
    expect(parsed.facts[0]?.text).toContain('cfo@example.com')
    expect(parsed.facts[0]?.text).toContain('Node.js')
    expect(parsed.facts[0]?.text).toContain('next.js')
    expect(parsed.facts[1]?.citation).toBe('sources/q3.csv:L14')
  })

  it('cleans Chinese citation parens, parses conclusion headings, and renders safe HTTPS links without javascript:', () => {
    const md = [
      '## 核心结论',
      '- **净营收增长** 18%（见 `sources/q3.csv:L14`）',
      '- 参考 [财报附注](inbox/q3-notes.md:L5) 与 [官网公告](https://example.com/report)',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    expect(parsed.facts).toHaveLength(2)
    expect(parsed.facts[0]?.citation).toBe('sources/q3.csv:L14')
    expect(parsed.facts[0]?.text).not.toMatch(/[（(]\s*见\s*[）)]/u)
    expect(parsed.facts[0]?.text).toBe('净营收增长 18%')
    expect(parsed.facts[1]?.citation).toBe('inbox/q3-notes.md:L5')
    expect(parsed.facts[1]?.text).toContain('财报附注')
    expect(parsed.facts[1]?.text).toContain('https://example.com/report')

    const mixedProps = buildReaderViewProps({
      target: { title: 'Mix', dir: 'deliverables/mix' },
      bundle: { ok: true, dir: 'deliverables/mix', files: ['README.md'], primaryFile: 'README.md', primaryContent: `${md}\n\n## 边界与校验脚本\n\`\`\`ts\nconst one = 1\nconst online = true\n\`\`\``, citations: [] },
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(mixedProps.facts).toHaveLength(2)
    expect(mixedProps.fallbackMarkdown).toContain('const one = 1')
    expect(mixedProps.fallbackMarkdown).toContain('const online = true')

    const safeEl = MarkdownSafe({ content: '见 [公告](https://example.com/ok) 与 [危险](javascript:alert(1))' })
    const serialized = JSON.stringify(safeEl)
    expect(serialized).toContain('https://example.com/ok')
    expect(serialized).not.toContain('javascript:')
  })

  it(', BUG-306, BUG-356: keeps section continuation lines, avoids duplicate fallback recommendations, preserves code angles & clickable sibling/hash links', () => {
    const md = [
      '## 事实与依据',
      '- 事实1：华南区主营收 500 万元（`inbox/a.csv:L2`）。',
      '补充说明段落：这一段紧跟在上面那条事实后面，没有列表前缀。',
      '## 建议',
      '- 优先推进华南区复核',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    expect(parsed.facts[0]?.text).toContain('补充说明段落：这一段紧跟在上面那条事实后面')
    expect(parsed.extraMarkdown ?? '').not.toContain('补充说明段落')

    const noFactsProps = buildReaderViewProps({
      target: { title: 'OnlyRecs', dir: 'deliverables/only-recs' },
      bundle: { ok: true, dir: 'deliverables/only-recs', files: ['README.md'], primaryFile: 'README.md', primaryContent: '## 核心结论\n总体稳健。\n\n## 建议\n- 推进方案 A', citations: [] },
      scriptLines: [], sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(noFactsProps.dir).toBe('deliverables/only-recs')
    expect(noFactsProps.recommendations).toEqual(['推进方案 A'])
    expect(noFactsProps.fallbackMarkdown ?? '').not.toContain('推进方案 A')

    const preserved = stripUnsafeHtml('用 `deliverables/<slug>/` 与 ```ts\nconst x: Array<string> = []\n```\n及 <b>ignored</b>')
    expect(preserved).toContain('deliverables/<slug>/')
    expect(preserved).toContain('Array<string>')
    expect(preserved).not.toContain('<b>')

    const opened: string[] = []
    const el = MarkdownSafe({
      content: '参考 [附表](01-summary.md#L12) 与 `report.pdf#p2`',
      onOpenCitation: target => opened.push(target),
    })
    const json = JSON.stringify(el)
    expect(json).toContain('data-dsha-md-cite')
    expect(json).toContain('附表')
    expect(json).toContain('report.pdf#p2')

    // BUG-384: extended #locators (#L2-L3, #p3, #page=2, #section=...) in both extractCitation and MarkdownSafe
    const extMd = [
      '## 事实与依据',
      '- 行段引述见 `memo.md#L2-L3`',
      '- 页码引述见 `report.pdf#p3`',
      '- Excel 页引述见 `budget.xlsx#page=2`',
      '- 章节引述见 [汇总](notes.md#section=Summary)',
    ].join('\n')
    const extParsed = parseDeliverableSections(extMd)
    expect(extParsed.facts.map(f => f.citation)).toEqual(['memo.md#L2-L3', 'report.pdf#p3', 'budget.xlsx#page=2', 'notes.md#section=Summary'])
    const mdExtJson = JSON.stringify(MarkdownSafe({
      content: '检查 `memo.md#L2-L3`、`budget.xlsx#page=2` 与 [摘要](notes.md#section=Summary) 以及 `foo.py # comment`',
      onOpenCitation: target => opened.push(target),
    }))
    expect(mdExtJson).toContain('memo.md#L2-L3')
    expect(mdExtJson).toContain('budget.xlsx#page=2')
    expect(mdExtJson).toContain('摘要')
    expect(mdExtJson).toContain('data-dsha-md-code')

    // BUG-412 + BUG-413: spaces/%20/parens citations, deduplicated L<n>: prefix
    const spacedMd = [
      '## 事实与依据',
      '- 预算来源 `inbox/Q3 Budget (终版).csv:L2`',
      '- 链接形式 [查看预算](inbox/Q3%20Budget%20(v2).csv:L5)',
    ].join('\n')
    const spacedParsed = parseDeliverableSections(spacedMd)
    expect(spacedParsed.facts.map(f => f.citation)).toEqual(['inbox/Q3 Budget (终版).csv:L2', 'inbox/Q3%20Budget%20(v2).csv:L5'])
    const mdSpaced = JSON.stringify(MarkdownSafe({
      content: '查看 [预算表](inbox/Q3%20Budget%20(v2).csv:L5) 与 `inbox/合同(终版).csv:L1`',
      onOpenCitation: target => opened.push(target),
    }))
    expect(mdSpaced).toContain('data-dsha-md-cite')
    expect(mdSpaced).not.toContain('"查看预算表"')

    const officeLines = buildSourceLines({
      ok: true, path: 'inbox/budget.xlsx',
      content: 'L1: [Sheet1]\nL2: Revenue\nL3: 100', truncated: false, highlightLines: [2, 2],
    })
    expect(officeLines.map(l => l.text)).toEqual(['[Sheet1]', 'Revenue', '100'])
    expect(officeLines[1]?.highlight).toBe(true)
  })

  it('strips YAML frontmatter and Markdown horizontal rules in parseDeliverableSections and renders citation-less facts as non-interactive divs', async () => {
    const md = [
      '---',
      'title: Q3 摘要',
      'status: final',
      '---',
      '## 核心结论',
      '---',
      '- 无出处的一条总结事实',
      '***',
      '- 带出处的事实 (`sources/q3.csv:L4`)',
      '___',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    expect(parsed.facts).toHaveLength(2)
    expect(parsed.facts.map(f => f.text)).toEqual(['无出处的一条总结事实', '带出处的事实'])
    expect(parsed.facts.some(f => f.text.includes('---') || f.text.includes('***') || f.text.includes('___'))).toBe(false)

    const { renderToStaticMarkup } = await import('react-dom/server')
    const html = renderToStaticMarkup(React.createElement(SourceLinkedReader, {
      reader: {
        title: 'Test',
        facts: [
          { id: 'fact-0', text: '无出处事实', active: true },
          { id: 'fact-1', text: '有出处事实', citation: 'sources/q3.csv:L4', active: false },
        ],
        assumptions: [],
        recommendations: [],
        verificationRows: [],
        scriptLines: [],
        sourceLines: [],
        onSelectFact: () => {},
      },
      wide: true,
    }))
    expect(html).toContain('<div ')
    expect(html).toContain('data-testid="dsha-reader-fact-fact-0"')
    expect(html).toContain('<button type="button" ')
    expect(html).toContain('data-testid="dsha-reader-fact-fact-1"')

    // Citation-less facts-only document omits the misleading "(click to inspect source)" label
    const htmlNoCites = renderToStaticMarkup(React.createElement(SourceLinkedReader, {
      reader: {
        title: 'NoCites',
        facts: [{ id: 'fact-0', text: '纯结论', active: true }],
        assumptions: [],
        recommendations: [],
        verificationRows: [],
        scriptLines: [],
        sourceLines: [],
        onSelectFact: () => {},
      },
      wide: true,
    }))
    expect(htmlNoCites).not.toContain('点击查看原文出处')
    expect(htmlNoCites).toContain('>事实</div>')
  })
})


describe('exploratory TS/0.2.2 regression helpers', () => {
  it('only bullet lines become editable memory items', () => {
    const raw = '---\ntitle: 画像\n---\n\n1. 编号列表\n- **称呼**：Asia/Shanghai\n• 圆点\n'
    expect(parseMemoryItems(raw).map(i => i.text)).toEqual(['**称呼**：Asia/Shanghai', '圆点'])
  })

  it('deleting the last bullet leaves a valid empty marker', () => {
    expect(updateMemoryLine('- 喜欢咖啡\n', 0, '')).toBe('（当前无记录）\n')
  })

  it('frontmatter lines never receive destructive edit buttons', () => {
    const raw = '---\ntitle: 画像\n---\n- 保留\n'
    expect(parseMemoryItems(raw).every(i => !i.text.startsWith('title:'))).toBe(true)
  })

  it('maps known host errors to Chinese', () => {
    expect(fmtErr(new Error('USER.md changed on disk while editing; reload before saving.'), 'zh')).toContain('重新载入')
    expect(fmtErr(new Error('Invalid or duplicate seat id: chief'), 'zh')).toContain('chief')
    expect(fmtErr(new Error('Commitment text cannot be empty.'), 'zh')).toBe('承诺内容不能为空。')
    expect(fmtErr(new Error('USER.md cannot be empty.'), 'zh')).toContain('记忆文件不能为空')
  })

  it('passes a truncated-source flag through the reader view props', () => {
    const view = buildReaderViewProps({
      target: { title: 't', dir: 'd' },
      bundle: undefined,
      sourceLines: [{ lineNo: 1, text: 'x' }],
      sourceTitle: 'f.pdf',
      sourceTruncated: true,
      scriptLines: [],
    }, { onSelectFact: () => {} })
    expect(view.sourceTruncated).toBe(true)
  })

  it('surfaces bundle.truncated as a content-truncated banner in the reader view', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const truncated = buildReaderViewProps({
      target: { title: 't', dir: 'd' },
      bundle: {
        ok: true,
        dir: 'd',
        files: ['README.md'],
        primaryFile: 'README.md',
        primaryContent: '## 事实\n- 已截断的内容\n',
        truncated: true,
        citations: [],
      },
      scriptLines: [],
      sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(truncated.contentTruncated).toBe(true)
    const html = renderToStaticMarkup(React.createElement(SourceLinkedReader, { reader: truncated, wide: true }))
    expect(html).toContain('内容已截断')
    expect(html).toContain('dsha-reader-content-truncated')

    const complete = buildReaderViewProps({
      target: { title: 't', dir: 'd' },
      bundle: {
        ok: true,
        dir: 'd',
        files: ['README.md'],
        primaryFile: 'README.md',
        primaryContent: '## 事实\n- 完整内容\n',
        citations: [],
      },
      scriptLines: [],
      sourceLines: [],
    }, { onSelectFact: () => {} })
    expect(complete.contentTruncated).toBeUndefined()
  })

  it('rejects unsafe URL schemes as local citations and ignores tilde and nested 4-backtick fences', () => {
    const md = [
      '## 事实',
      '- Margin is 20% [evil](javascript:alert(1))',
      '- Payload [bad](data:text/html,hi.csv:L1)',
      '- Nested js [evil2](javascript:alert(\'x.md:L1\'))',
      '- Script [vb](vbscript:msgbox(1))',
      '- Local uri [f](file:///etc/passwd)',
      '- Proto rel [p](//evil.example/a.csv)',
      '- Custom scheme [w](foo:bar.md:L1)',
      '- Real ref [note](notes.md:L12)',
      '- Path ref [csv](sources/q3.csv:L14-L16)',
      '~~~markdown',
      '## Assumptions',
      '- NOT AN ASSUMPTION',
      '~~~',
      '````markdown',
      '```',
      '## Assumptions',
      '- NOT AN ASSUMPTION EITHER',
      '```',
      '````',
    ].join('\n')
    const parsed = parseDeliverableSections(md)
    expect(parsed.facts.slice(0, 7).every(f => f.citation === undefined)).toBe(true)
    expect(parsed.facts[7]?.citation).toBe('notes.md:L12')
    expect(parsed.facts[8]?.citation).toBe('sources/q3.csv:L14-L16')
    expect(parsed.assumptions).toEqual([])
    expect(parsed.extraMarkdown).toContain('NOT AN ASSUMPTION')
    expect(parsed.extraMarkdown).toContain('NOT AN ASSUMPTION EITHER')
  })
})

describe('reader markdown projection parity', () => {
  it('renders tilde and long fences as code blocks instead of live markdown', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const tilde = renderToStaticMarkup(React.createElement(MarkdownSafe, {
      content: '~~~markdown\n# NOT A HEADING\n- not a bullet\n<div>x</div>\n~~~\n',
    }))
    expect(tilde).toContain('<pre')
    expect(tilde).not.toContain('<h3')
    expect(tilde).not.toContain('<li')
    expect(tilde).toContain('&lt;div&gt;x&lt;/div&gt;')

    const long = renderToStaticMarkup(React.createElement(MarkdownSafe, {
      content: '````\n```js\n# NOT A HEADING\n```\n````\n',
    }))
    expect(long).toContain('<pre')
    expect(long).not.toContain('<h3')

    const nestedTilde = renderToStaticMarkup(React.createElement(MarkdownSafe, {
      content: '~~~~\n~~~\n# still code\n~~~~\n# after\n',
    }))
    expect(nestedTilde).toContain('<h3')
    expect(nestedTilde).toContain('after')
    expect(nestedTilde).toContain('still code')
  })

  it('renders 4-space indented code and list-indented fences as code, never as headings or lists', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const indentedFence = renderToStaticMarkup(React.createElement(MarkdownSafe, {
      content: '    ```\n    # NOT A HEADING\n    ```\n',
    }))
    expect(indentedFence).toContain('<pre')
    expect(indentedFence).not.toContain('<h3')
    expect(indentedFence).toContain('# NOT A HEADING')

    const inList = renderToStaticMarkup(React.createElement(MarkdownSafe, {
      content: '- item\n\n    ```\n    # NOT A HEADING\n    ```\n',
    }))
    expect(inList).toContain('<pre')
    expect(inList).not.toContain('<h3')

    const indentedCode = renderToStaticMarkup(React.createElement(MarkdownSafe, {
      content: '    const x = "<div>"\n    # still code\n',
    }))
    expect(indentedCode).toContain('<pre')
    expect(indentedCode).not.toContain('<h3')
    expect(indentedCode).toContain('&lt;div&gt;')
  })

  it('closes a fence only on a whole fence line, not on an inline backtick run inside code', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const input = '```\ncode ``` <div>kept?</div>\n```\n'
    expect(stripUnsafeHtml(input)).toBe(input)
    const html = renderToStaticMarkup(React.createElement(MarkdownSafe, { content: input }))
    expect(html).toContain('&lt;div&gt;kept?&lt;/div&gt;')

    const closed = stripUnsafeHtml('```\ncode ``` <div>kept?</div>\n```\n<b>drop</b>')
    expect(closed).toContain('<div>kept?</div>')
    expect(closed).not.toContain('<b>')
  })

  it('keeps angle brackets inside tilde and long fences when stripping unsafe HTML', () => {
    expect(stripUnsafeHtml('~~~\n<div>code</div>\n~~~\n')).toBe('~~~\n<div>code</div>\n~~~\n')
    expect(stripUnsafeHtml('````\n```\n<Map<string, number>>\n```\n````\n')).toContain('<Map<string, number>>')
    expect(stripUnsafeHtml('~~~\n<b>kept</b>\n~~~\n<b>dropped</b>')).toBe('~~~\n<b>kept</b>\n~~~\ndropped')
  })

  it('aligns blockquote/list fences and multiline inline code with the host markdown scanner', () => {
    const blockquoteFence = '## 事实\n- 真事实\n\n> ```\n> <!-- KEEP-IN-CODE -->\n> ```\n'
    const parsedBq = parseDeliverableSections(blockquoteFence)
    expect(parsedBq.facts.map(f => f.text)).toEqual(['真事实'])
    expect(parsedBq.extraMarkdown ?? '').toContain('<!-- KEEP-IN-CODE -->')

    const listFence = '## 事实\n- 真事实\n\n- ```\n  <!-- KEEP-IN-LIST -->\n  ```\n'
    const parsedList = parseDeliverableSections(listFence)
    expect(parsedList.facts.map(f => f.text)).toEqual(['真事实'])
    expect(parsedList.extraMarkdown ?? '').toContain('<!-- KEEP-IN-LIST -->')

    // Parity: the client and host both re-export one shared fence state machine.
    expect(scanMarkdownFenceLines).toBe(scanMarkdownLines)
    for (const md of [
      blockquoteFence,
      listFence,
      '    indented code\n    # not a heading\n',
    ]) {
      expect(scanMarkdownFenceLines(md).map(l => l.inFence), md).toEqual(scanMarkdownLines(md).map(l => l.inFence))
    }
    for (const [md, expected] of [
      ['<!-- x -->\n    [x](missing.md)\n', [false, true, false]],
      ['---\n    [x](missing.md)\n', [false, true, false]],
      ['Title\n===\n    [x](missing.md)\n', [false, false, true, false]],
      ['[ref]: missing.md\n    [x](missing.md)\n', [false, true, false]],
      ['<div>\n</div>\n    [x](missing.md)\n', [false, false, true, false]],
      ['<!--\n```\n--> \nnot code\n', [false, false, false, false, false]],
    ] as ReadonlyArray<readonly [string, readonly boolean[]]>) {
      expect(scanMarkdownFenceLines(md).map(l => l.inFence), md).toEqual(expected)
    }

    // A multi-line inline code span protects its `<!--` from comment stripping.
    const multilineCode = '## 事实\n- 例子 `<!--\n  hidden\n  -->` 结束\n'
    const parsedCode = parseDeliverableSections(multilineCode)
    expect(parsedCode.facts[0]?.text).toContain('<!--')
    expect(parsedCode.facts[0]?.text).toContain('hidden')
    expect(maskMultilineInlineCodeSpans(multilineCode.split('\n')))
      .toEqual(hostMaskMultilineInlineCodeSpans(multilineCode.split('\n')))
  })

  it('strips HTML comments from extracted reader facts but leaves inline-code and fenced comments alone', () => {
    const plain = parseDeliverableSections('## 事实\n- 收入 100 万\n<!-- 已审计：全部数字已复核 -->\n')
    expect(plain.facts.map(f => f.text)).toEqual(['收入 100 万'])
    expect(plain.facts[0]?.text).not.toContain('已审计')

    const multiline = parseDeliverableSections(['## 事实', '- 利润 50 万 <!--', '内部草稿 999 万', '-->'].join('\n'))
    expect(multiline.facts[0]?.text).toBe('利润 50 万')
    expect(multiline.facts[0]?.text).not.toContain('999')

    const inline = parseDeliverableSections([
      '## 事实',
      '- 保留 `<!-- literal -->` 字样',
      '- 真正的事实 <!-- hidden -->',
    ].join('\n'))
    expect(inline.facts[0]?.text).toContain('<!-- literal -->')
    expect(inline.facts[1]?.text).toBe('真正的事实')

    const fenced = parseDeliverableSections(['## 事实', '- 真事实', '~~~', '<!-- not a comment -->', '~~~'].join('\n'))
    expect(fenced.facts.map(f => f.text)).toEqual(['真事实'])
    expect(fenced.extraMarkdown ?? '').toContain('<!-- not a comment -->')
  })
})
