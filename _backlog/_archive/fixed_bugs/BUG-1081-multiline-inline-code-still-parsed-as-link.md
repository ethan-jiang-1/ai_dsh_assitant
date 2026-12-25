---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M6, M5]
---

# BUG-1081：行内代码跨行时仍被当链接——合法文档被 `checkRelativeLinks` 误报断链

> 严重级别：P2（CommonMark 允许 code span 跨行；`stripInlineCode` 按行调用，跨行代码示例里的 `[fake](...)` 会被 `checkRelativeLinks` 误报为断链）｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
CommonMark 代码跨度可以包含换行；把链接示例放进跨行反引号内对拍。

## 现象与现场证据
```
$ pnpm exec tsx runtime/tmp/scratch/round8/r8-verify-roster/probe-batch.mts
multiline code span: {"problems":[{"line":1,"label":"fake","target":"missing.md","reason":"missing"}]}
```
输入：`` '`[fake](missing.md)\n`\n' ``。CommonMark 中反引号 code span 跨行时换行被当作空格，整段不是链接；但这里报 missing。

## 根因（读码确认）
`core/verify/markdown-scan.ts:69-123` 的 `findInlineCodeSpanEnd(line, start)` 的 `line` 是单行；`stripInlineCode` 逐行调用；`checkRelativeLinks` 也是逐行 `extractMarkdownLinks(scanLine, linkDefs)`。所以第一行的未闭合反引号不会与下一行配对，`[fake]` 留在扫描文本中。调用点 `markdown-scan.ts:114-117` 与 `links.ts:63`。

## 复现
1. 写一行 `` `[fake](missing.md) `` 换行再写一个 `` ` ``。
2. 调 `checkRelativeLinks` → 报 line 1 missing。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在扫描器层做跨行 inline code 状态（记录未闭合的反引号 run 长度，直到下一个同长度 run），输出被代码跨度覆盖的行/区间；`checkRelativeLinks`/`citationsFromRecord` 对覆盖区间跳过。代价：中等，需与围栏/注释状态合并。
- 方案 B：在 `checkRelativeLinks` 先把整篇文档的跨行 code span 掩码掉（保留行号），再逐行提取链接。代价：只修 links；citations 仍漏，建议共享 helper。
- 方案 C：仅在行尾未闭合反引号时，把该行之后直到匹配 run 的行当代码跳过。代价：小。

## 修好定义
- 值域：跨行反引号 code span 里的 `[fake](missing.md)` 不再报 missing；同一行关闭后的真链接仍解析。`tests/core/markdown-scan-invariants.spec.ts` 的「ignores a link example whose backtick span closes on a later line」「still parses a real link ...」覆盖。
- 表示：`maskMultilineInlineCodeSpans` 按段落配对跨行 code span 并掩为空格（保留行号/偏移）；单行 code span 仍由 `stripInlineCode` 处理。
- 时序：不适用（静态扫描）。
- 相反证据：BUG-987 只处理单行 inline code；旧测试只给单行样例。
- 升维：跨行 code span 是块内状态，需要与 fence/comment 同一扫描器。
- L1重构：`maskMultilineInlineCodeSpans` 并入 `markdown-scan` 的块状态机，links/citations 共用。
