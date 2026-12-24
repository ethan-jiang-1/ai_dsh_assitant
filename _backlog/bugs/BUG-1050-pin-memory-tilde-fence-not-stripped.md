---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M6, M5]
---

# BUG-1050：`pin-memory` 的代码块剥离只认三反引号，`~~~` / 4+ 围栏内容仍被钉进记忆

> 严重级别：P2（`handlePinMemory` 生成记忆提案前用 `/```[\s\S]*?```/gu` 剥代码块；`~~~` 围栏（以及 4+ 反引号外层只被剥内层）不会命中，只含 `~~~` 代码块的回复不会被判 `empty_extract`，代码内容被钉选）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff）｜状态：排查中

## 抓法
对同一字符串分别用该 regex 与 `scanMarkdownLines` 判定。

## 现象与现场证据
```
tilde fence after pin-memory strip unchanged: true
```
（输入 `'说明\n~~~json\n{"a":1}\n~~~\n结束'`，`replace(/```[\s\S]*?```/gu, ' ')` 后与原文相同；`scanMarkdownLines` 会把这 5 行中的 3 行标 `inFence`。）

## 根因（读码确认）
`host/routes/brain-routes.ts:699` 仍用旧的三反引号正则，而不是共享的围栏扫描器；4+ 反引号围栏里含 3 反引号时，正则还会先命中内层围栏、把外层内容留下。与 `scanMarkdownLines` 语义不一致。

## 复现
`pnpm exec tsx runtime/tmp/scratch/round8/r8-cross-layer-diff/probe-projection-more.ts`（最后一行）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：用 `scanMarkdownLines` 取 `inFence` 行后删掉，再继续现有的链接/URL 清洗。代价：小（引一个已导出的 core helper）。
- 方案 B：在 core 提供 `stripFencedCode(markdown)` 共享 helper（支持 `~`/变量长度），pin-memory、`session-views.tsx:45` 的预览、`MarkdownSafe` 共用。代价：小-中。
