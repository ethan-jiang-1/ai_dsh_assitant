---
status: 修复就绪
severity: P2
opened: 2026-11-29
---

# BUG-093：Ambient Dock 长文本同现 + 右栏分栏挤扁原生统计条，且隐藏多项 Inbox/记忆提案待办计数

> 严重级别：P2（次要）｜发现：2026-11-29｜状态：修复就绪 ｜ 审查：—（出口前填）｜ 去向：—（出口前填）

## 症状

当 `dispatches`（长标题分派）、`inboxArrivals`（长无空格文件名）与 `memoryProposals` 同时出现在主对话输入区下方且右侧栏（`SourceLinkedReader`）同时展开时（实机 CDP 证据：[v2-dock-all3-with-reader.png](../../runtime/tmp/v4-v3-elastic-ux/shots/v2-dock-all3-with-reader.png)）：
1. `.dsha-dock-pill` 内部文本拒绝单行省略号截断，撑开折成 3 行高卡片（近 `110px`），把同区右侧/左侧的 DSH 原生 `activity` / `usage` 统计胶囊挤压成只剩图标的小圆圈（文字全部被压没）。
2. 当存在多个待处理 Inbox 新文件（测试中为 2 个）或多条 `pending` 记忆提案（测试中为 3 条）时，Dock 只显示其中 1 条且无 `+N` / `(总数)` 提示，用户无法知道队列里还压着其他待办。

## 根因（已确认）

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L12) 的 `.dsha-dock-pill` 只设了 `max-width:100%`，内部的 `span`（位于 [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L31-L39)）缺少 `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: ...`，导致长标题/长文件名横向撑满整个 dock。
- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L27-L39) 仅展示 `arrivals[0]` 与单条 `topProp`，完全未展示 `arrivals.length > 1` 或 `pend.length > 1` 的剩余数量徽标。

## 复现

1. 在活跃主理人会话下同时拥有长标题 `dispatches`、2 个以上 `inbox/` 长文件名文件及 2 条以上 `pending` 记忆提案。
2. 打开右侧栏 `SourceLinkedReader`，观察输入区下方 Dock 高度与左侧原生 `activity`/`usage` 统计胶囊被挤成纯图标圆点。

## 修复关联

- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L27-L43)
- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L12)
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 为 `.dsha-dock-pill` 文本区补充单行省略号与合理最大宽度（`min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 auto` 及合理上限），保证展开右侧栏时不会挤毁原生统计胶囊。
2. 当 `arrivals.length > 1` 或待确认提案 `pend.length > 1` 时，在胶囊中展示清晰的计数提示（如 `(+1)` 或 `1/3`）。
3. 补齐客户端单测与 `pnpm check` 全绿，实机分栏 CDP 截图确认紧凑可控、统计标签不被挤没。
