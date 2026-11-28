---
status: 已修
severity: P2
opened: 2026-11-29
---

# BUG-093：Ambient Dock 长文本同现 + 右栏分栏挤扁原生统计条，且隐藏多项 Inbox/记忆提案待办计数

> 严重级别：P2（次要）｜发现：2026-11-29｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（85 tests / 17 gates）与实机无头 Chrome CDP 分栏截图验收（3 枚胶囊均单行 `24px`、`ovX: 0`，原生统计条 `191px` / `179px` 完整可读）｜去向：none（薄 UI 布局与计数补齐）
> 可关闭：是

## 症状

当 `dispatches`（长标题分派）、`inboxArrivals`（长无空格文件名）与 `memoryProposals` 同时出现在主对话输入区下方且右侧栏（`SourceLinkedReader`）同时展开时：
1. `.dsha-dock-pill` 内部文本拒绝单行省略号截断，撑开折成 3 行高卡片（近 `110px`），把同区原生 `activity` / `usage` 统计胶囊挤压成只剩图标的小圆圈（文字全部被压没）。
2. 当存在多个待处理 Inbox 新文件（测试中为 2 个）或多条 `pending` 记忆提案（测试中为 3 条）时，Dock 只显示其中 1 条且无 `+N` / `(总数)` 提示，用户无法知道队列里还压着其他待办。

## 根因（已确认）

- 上游 DSH 的 `[data-composer-dock]` 为不换行 `display: flex`，其子元素 `[data-composer-stat]` 设了 `min-width: 0` 且默认可收缩；当 `.dsha-dock-bar` 宽于剩余空间时直接把原生统计条挤扁。
- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 的 `.dsha-dock-pill` 此前只设了 `max-width:100%`，内部文本 `span`（位于 [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts)）缺少 `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;` 与合理宽度上限。
- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 此前仅展示 `arrivals[0]` 与单条 `topProp`，未展示多条目剩余数量徽标。

## 复现

1. 在活跃主理人会话下同时拥有长标题 `dispatches`、2 个以上 `inbox/` 长文件名文件及 2 条以上 `pending` 记忆提案。
2. 打开右侧栏 `SourceLinkedReader`，观察输入区下方 Dock 高度与左侧原生 `activity`/`usage` 统计胶囊被挤成纯图标圆点。

## 修复关联

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)（增加 `[data-composer-dock]:has(.dsha-dock-bar){flex-wrap:wrap;row-gap:6px;}`、`[data-composer-dock]:has(.dsha-dock-bar)>[data-composer-stat]{flex-shrink:0;}`、`.dsha-dock-pill` 限宽 `max-width:min(360px,100%)`、`.dsha-dock-txt` 单行省略号与 `.dsha-dock-cnt` 不收缩计数样式）
- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts)（为全部胶囊文本加 `.dsha-dock-txt` 与完整 `title`，多条队列时分别展示 `(+N)` / `1/N` 计数徽标）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 为 `.dsha-dock-pill` 文本区补充单行省略号与合理最大宽度（`min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 auto` 及合理上限），保证展开右侧栏时不会挤毁原生统计胶囊。
2. 当 `arrivals.length > 1` 或待确认提案 `pend.length > 1` 时，在胶囊中展示清晰的计数提示（如 `(+1)` 或 `1/3`）。
3. 补齐客户端单测与 `pnpm check` 全绿，实机分栏 CDP 截图确认紧凑可控、统计标签不被挤没。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 断言 CSS 换行保护/单行省略规则，并验证多条目下正确渲染 `(+1)`、`1/3`、`(+1)` 计数与完整 `title`；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-090-093-cdp/report.json` 与截图 `dock-with-reader-1500.png`）：展开右侧 `SourceLinkedReader` 分栏时 `bug093Pass: true`，3 枚胶囊高度均为 `24px`、`maxPillOverflowX: 0`、`docOverflowX: 0`，原生统计条 `activity`（`191px`, label `155px`）与 `usage`（`179px`, label `143px`）完整展示，计数 `inboxCount: "(+1)"`、`memoryCount: "1/3"`、`dispatchesCount: "(+1)"`；
- 全量门禁 `pnpm check` 全绿（15 测试文件 / 85 用例通过，17/17 门禁通过）。
