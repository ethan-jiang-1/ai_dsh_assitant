---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-472：右栏「溯源阅读」将 Markdown 分隔线 `---` 与 Frontmatter 误解析为可点击「事实」按钮，导致死点击与脏正文

> 严重级别：P1（核心溯源阅读器展示与交互损坏：打开含 `---` 分隔线或 YAML Frontmatter 的真实交付物时，首条「事实（点击查看原文出处）」竟渲染出字面量 `---\n...` 作为可点击按钮，且因无引用路径点击后毫无反应）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `PROBE-5-READER` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-deep-charters.mjs` `PROBE-5-READER`）打开工作台真实交付物 `00-结论摘要与改动对照.md`：
  - `afterFactClick`: `factText: "---\n主人的直觉对一半——钱要早想，但不能早说。\n理由三条，按重要性排序："`, `srcLabel: null`, `srcCodeSample: ""`。
  - 界面在「事实（点击查看原文出处）」下把原始 `---` 分隔线与后续正文粘成一条带手型指针的可点击按钮，点下去完全无任何反馈。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts) `parseDeliverableSections` 第 33–54 行：
  - 未剥离文档顶部的 YAML Frontmatter 块（`---\n...\n---`），也未跳过 Markdown 水平分隔线（`/^(?:-{3,}|\*{3,}|_{3,})$/u`）；
  - 当分隔线落在 `facts` / `assumptions` / `recommendations` 章节内时，第 46 行把它当成非列表正文直接推进 `facts` 数组并吞并后续段落。
- [`packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 第 46–49 行将无 `citation` 的事实仍渲染成手型可点击 `<button>`，造成死点击错觉。

## 复现

1. 打开包含 `## 结论摘要` 下带 `---` 分隔线的交付物（如 `00-结论摘要与改动对照.md`）至右栏「溯源阅读」。
2. 观察「事实（点击查看原文出处）」首条以字面 `---` 开头，点击无任何响应。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/home/reader-model.ts`](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts) `parseDeliverableSections` 中：
  1. 跳过文首 YAML Frontmatter 块；
  2. 跳过章节内的 Markdown 水平分隔线（`/^(?:-{3,}|\*{3,}|_{3,})$/u`），避免拼进 `facts`/`assumptions`/`recommendations`；
- 在 [`packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts) 中：仅对有 `citation` 的事实渲染可点击 `<button>`，无引用的纯结论条目渲染为非交互只读 `<div>`（保留阅读清晰度，消除死点击）。

## 修好定义

1. 打开 `00-结论摘要与改动对照.md` 或含 Frontmatter/`---` 的交付物，零字面 `---` 混入事实列表。
2. 无引用路径的事实不再表现为无效可点击按钮；带引用的事实点击仍正常切至证据页签并高亮原文行。
3. 单元回归（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/reader-and-markdown.spec.ts`](../../../tests/client/reader-and-markdown.spec.ts)：新增 `BUG-472` 回归，验证 `parseDeliverableSections` 剥离前导 YAML frontmatter 与 `---`/`***`/`___` 分隔线，`SourceLinkedReader` 将无引用事实渲染为非交互 `<div>` 并在全无引用时隐藏「点击查看原文出处」文案。
- 实机 Chrome CDP 复测：`BUG-472+471-reader -> { ok: true, factCount: 3, deadBtns: 0, hrFacts: 0 }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
