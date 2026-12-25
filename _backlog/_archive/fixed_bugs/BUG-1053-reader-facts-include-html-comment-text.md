---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M8, M6]
---

# BUG-1053：客户端 reader 的事实抽取不剥 HTML 注释，宿主门禁剥——注释文字被当「事实」展示

> 严重级别：P2（宿主 `scanMarkdownLines` + `stripHtmlCommentsFromLines` 在核验前剥注释；客户端 `parseDeliverableSections` 不剥，注释行作为 fact 的续行进入「事实」区；核验器看不见的内容在 UI 里以「事实」呈现）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
`parseDeliverableSections('## 事实\n- 收入 100 万\n<!-- 已审计：全部数字已复核 -->\n').facts`。

## 现象与现场证据
```
reader facts with HTML comment -> [{"id":"fact-0","text":"收入 100 万\n<!-- 已审计：全部数字已复核 -->"}]
```

## 根因（读码确认）
`client/reader/reader-model.ts:111-149` 的 `parseDeliverableSections` 用 `body.split('\n')` 自建逐行状态机（含自己的 fence 状态），没有复用/实现 HTML 注释剥离；注释行 `line !== ''` 且不是 bullet → 被当成上一条 fact 的续行（`:119` note 追加、`:123`/`:149` push fact）。宿主侧 `core/verify/markdown-scan.ts:150-207` 的 `stripHtmlCommentsFromLines` 会把它变成空格（`core/verify/links.ts:62`、`citations.ts:462` 消费）。

## 复现
`pnpm exec tsx runtime/tmp/scratch/round8/r8-cross-layer-diff/probe-more.ts`，看 `reader facts with HTML comment -> ...`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `parseDeliverableSections` 的行循环前加一个 browser-safe 的 HTML 注释状态机（跨行 `<!-- ... -->`，围栏内不剥），或把 `stripHtmlCommentsFromLines` 下沉到无 node 依赖的共享模块供 core 与 client 共用。代价：小-中。
- 方案 B：在 reader 显示侧过滤含 `<!--` 的续行。代价：小但治标（注释内容仍进入 fact.text 参与后续处理）。

## 修好定义
- 值域：reader facts 里 HTML 注释被剥；inline-code/fenced 里的注释不剥；未闭合 `<!--` 不吞后文。`tests/client/reader-and-markdown.spec.ts` 的「strips HTML comments from extracted reader facts but leaves inline-code and fenced comments alone」覆盖。
- 表示：`stripHtmlCommentsOutsideFences` 跨行、保留行数、围栏/内联代码内不剥、未闭合不吞。
- 时序：不适用（渲染投影）。
- 相反证据：宿主 `stripHtmlCommentsFromLines` 早剥；client reader 未剥；无测试要求注释进 fact。
- 升维：同一 Markdown 的注释语义在 client/host 双投影必须一致。
- L1重构：`reader-model` 的注释剥离复用共享 fence helper 语义（browser-safe 实现）。
