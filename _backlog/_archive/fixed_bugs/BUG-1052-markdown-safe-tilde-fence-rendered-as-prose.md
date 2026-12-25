---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M6, M8]
---

# BUG-1052：客户端 `MarkdownSafe` 只认三反引号围栏，`~~~` / 4+ 围栏内的代码被当正文渲染

> 严重级别：P2（宿主 `scanMarkdownLines` 与客户端 `reader-model`（BUG-1004 后）都认 `~`，`MarkdownSafe` 的块扫描 `trimmed.startsWith('```')` 只认三反引号；`~~~` 围栏里的 `# 标题` 会变成 `<h3>`、表格变真表格、路径/链接变可点 citation）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff + r8-client-projection）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
读码 + 机械复算：`'~~~markdown'.trim().startsWith('```') === false`；同内容在 `core/verify/markdown-scan.ts:38` 的 `FENCE_RE` 下是围栏，且 `client/reader/reader-model.ts:46-47` 的 `FENCE_OPEN_RE/FENCE_CLOSE_RE` 也认 `~`。用 vitest 同款环境渲染 `MarkdownSafe` 也可复现。

## 现象与现场证据
```
$ node -e "console.log('~~~markdown'.trim().startsWith('\`\`\`'))"
false
```
（`client/contract/markdown-safe.tsx:106` 的分支条件 `if (trimmed.startsWith('```'))` 对 `~~~markdown` 为 false → 该行落入后续 `#`/`>`/列表/段落分支。）

## 根因（读码确认）
`client/contract/markdown-safe.tsx:106-110` 的围栏分支是三反引号硬编码（开、闭都 `startsWith('```')`），没有长度/字符比较，也不认 `~`；`:22` 的 `stripUnsafeHtml` 的 split 正则同样只匹配三反引号。BUG-1004 只修了 `reader-model.ts` 的 `parseDeliverableSections`，未同步到 `MarkdownSafe`。

## 复现
给 `MarkdownSafe` 喂 `'~~~markdown\n# Heading in tilde fence\n- bullet\n~~~\n'`；按 `:106` 的分支判断（或用 vitest 渲染），会得到 `<h3>`/`<li>` 而非 `<pre>`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把 `reader-model.ts` 的 `FENCE_OPEN_RE/FENCE_CLOSE_RE` 与变量长度比较逻辑抽到 client 共享模块，`MarkdownSafe` 的块循环改为状态机。代价：小-中。
- 方案 B：最小改动：`MarkdownSafe` 的 `trimmed.startsWith('```')` 改成 `/^[ ]{0,3}(`{3,}|~{3,})/u` 并记录开围栏字符/长度，关闭时比较。代价：小。
- `stripUnsafeHtml` 的 split 也需同步（否则 `~~~` 围栏内 `<...>` 被剥）。代价：小。

## 修好定义
- 值域：`~~~`、`~~~~`、4+ 反引号围栏内 `# Heading` 不渲染为标题、`<div>` 不被 strip；短内层不关闭长外层；`# after` 正常标题。`tests/client/reader-and-markdown.spec.ts` 的「renders tilde and long fences as code blocks instead of live markdown」「keeps angle brackets inside tilde and long fences when stripping unsafe HTML」覆盖。
- 表示：新增 `client/contract/markdown-fence.ts` 共享 `openMarkdownFence`/`closesMarkdownFence`；`MarkdownSafe` 与 `reader-model` 共用；`stripUnsafeHtml` 改字符扫描保护围栏/内联代码。
- 时序：不适用（渲染）。
- 相反证据：BUG-1004 只修 `reader-model`；`MarkdownSafe` 仍只认三反引号；无测试要求 tilde 围栏当正文。
- 升维：client 三个扫描器必须共享同一 fence 语义。
- L1重构：`markdown-fence.ts` 作为 client fence 单一来源，`MarkdownSafe`/`stripUnsafeHtml`/`reader-model` 共用。
