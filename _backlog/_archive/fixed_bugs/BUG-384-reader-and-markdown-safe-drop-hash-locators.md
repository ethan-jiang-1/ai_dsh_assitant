---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-384：`SourceLinkedReader` 与 `MarkdownSafe` 丢弃/剥离 `cabinet-core` 已支持的 `#L` / `#p` / `#page=` / `#section=` 引文定位符

> 严重级别：P1（右栏溯源阅读器无法高亮定位且同目录 `#L`/`#p` 链接无法点击）｜发现：2026-12-05（Charter 4 源码审计 + `vitest` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L7-L13)、[`reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L51-L54)
  - [`packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts`](../../../packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts#L25)
  - [`packages/cabinet-core/src/verify/citations.ts`](../../../packages/cabinet-core/src/verify/citations.ts#L72-L110)
  - [`packages/cabinet-core/src/verify/reader.ts`](../../../packages/cabinet-core/src/verify/reader.ts#L243-L287)
- 跑过：`pnpm exec vitest run --config runtime/tmp/scratch/charter-4/vitest.config.ts runtime/tmp/scratch/charter-4/repro.spec.ts`
- 看到输出：
  - `parseCitationLocator` 与 `readCitedSource` 能正常解析 `sources/q3.csv#L3-L4` 返回 `highlightLines: [3, 4]`；
  - 但客户端 `parseDeliverableSections` 把 `sources/q3.csv#L3-L4` 截断为 `'sources/q3.csv'`、把 `inbox/report.pdf#p3` 截断为 `'inbox/report.pdf'`（丢失高亮并在正文残余 `(#p3)`），对同级引用 `memo.md#L2-L3` 返回 `citation: undefined`；
  - `MarkdownSafe` 把 `` `inbox/report.pdf#page=3` `` 与 `` `data/budget.xlsx#Summary` `` 渲染为死 `<code>` 标签而非可点击引用按钮。

## 根因（读码确认）
`cabinet-core` 与 `/api/cabinet.source` 完整支持 `#L<start>-L<end>`、`#p<n>`、`#page=<n>`、`#section=<name>` 与 `#<heading/sheet>` 定位符，但客户端两处正则各自滞后：
1. `reader-model.ts:7-8` 的 `CITATION_PATH_RE` 与 `CITATION_LINE_RE` 仅匹配 `:L\d+(?:-L?\d+)?`，不认 `#` 片段，导致路径后的 `#L3-L4`、`#p3` 被截去，且同级无斜杠文件名 `memo.md#L2-L3` 完全匹配失败。
2. `markdown-safe.ts:25` 的 `LOCAL_RE` 仅放行 `:L`、`#L` 与 `#p`，忽略 `#page=<n>`、`#section=<name>` 与 `#<sheet/heading>`。

## 复现
1. 在交付包正文引用 `sources/q3.csv#L3-L4`、`inbox/report.pdf#p3`、`inbox/report.pdf#page=3`、`data/budget.xlsx#Summary` 或 `memo.md#L2-L3`。
2. 调用 `parseDeliverableSections` 与 `MarkdownSafe`（或在 Web UI 打开右栏溯源阅读器）。
3. 观察引文片段被剥离、高亮定位丢失，或直接退化为不可点击文本。

## 修复方案（候选，未选定）
- 方案 A：统一更新 `reader-model.ts` 与 `markdown-safe.ts` 的定位符正则以完整对齐 `parseCitationLocator`（同时拒绝 `..` 与前导 `/`），并允许同级 `#` 定位符。（代价：纯前端修复、零后端协议变更；需补全句末标点与括号截断测试。）
- 方案 B：由 `/api/cabinet.deliverable` 直接复用 `cabinet-core` 返回结构化已解析 `facts`/citations，再与 `MarkdownSafe` 共享同源导出正则。（代价：彻底消除前后端双份正则漂移，但需微调接口响应结构。）

## 修好定义

- reader-model 与 MarkdownSafe 完整支持 #L/#p/#page=/#section= 等引文定位符而不将其截断或降格。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 4）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
