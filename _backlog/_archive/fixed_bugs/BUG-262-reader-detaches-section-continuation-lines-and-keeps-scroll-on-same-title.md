---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-262：`parseDeliverableSections` 剥离节内非列表续行段落，且 `SourceLinkedReader` 切换同标题交付不重置滚动与页签

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `parseDeliverableSections` 在扫描 `## 事实与依据`、`## 假设`、`## 建议` 时只收集列表项与特定引用行，遇到紧跟在要点后面的普通说明段落或续行文本时，会将其剥离原章节并沉底拼接进文末的 `extraMarkdown`（甚至无节标题上下文），导致重要补充解释从对应事实旁消失、跑到底部。
2. `V4SourceLinkedReader` 类型未携带唯一路径键（如 `dir`），且 `SourceLinkedReader` 组件内部仅以 `[reader.title]` 作为 `useEffect` 依赖来重置 `pane`（切回 `'summary'`）与 `bodyRef.current.scrollTop = 0`。虽然 `CabinetReaderTab` 当前靠外层传 `key: target.dir` 强制重挂载绕开了该问题，但任何未外加 `key` 的直接渲染或同标题刷新场景仍会保留上一份文档的 `scrollTop` 与页签。

## 复现线索

1. 源码位置：
   - [reader-model.ts](../../../packages/dsh-smart-assistant/src/client/home/reader-model.ts#L22-L47) `parseDeliverableSections`。
   - [source-linked-reader.ts](../../../packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts#L14) `useEffect(..., [reader.title])`。
2. `tsx` 实测 `parseDeliverableSections`（`## 事实与依据` 下 `- 事实1` 紧跟非列表段 `补充说明段落：...`）：
   - `[UI-CORE] parseDeliverableSections: {"facts":[{"id":"fact-0","text":"事实1：华南区主营收 500 万元。","citation":"inbox/a.csv:L2"}],"assumptions":[],"recommendations":[],"extraMarkdown":"补充说明段落：这一段紧跟在上面那条事实后面，没有列表前缀。"}`

## 修复方案（候选，未选定）

- 在 `parseDeliverableSections` 中为结构化章节保留非列表续行段落（挂到紧邻要点说明或保留在当前节内渲染）。
- 将 `SourceLinkedReader` 的 `useEffect` 依赖从 `[reader.title]` 改为包含交付目录/会话唯一标识 `[reader.dir, reader.title]`（在 `ReaderTarget` / props 传入 `dir`）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
