---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-076：左栏出现重复「高管幕僚台」工作区，且交付物未联动作者席位与归属徽章

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check` 与无头 Chrome CDP 实机走查（`fix-09` / `fix-10`）｜去向：none（既定契约对齐）
> 可关闭：是

## 症状

1. 实机走查 `01-day0-landing.png` / `13-chat-blank-seat.png` 显示：左栏「工作区」列表并排存在两个同名 `高管幕僚台` 条目，且历史工作区中的旧会话仍保留在侧栏造成混淆。
2. 实机走查 `18-deliverables-populated.png` / `19-reader-summary.png` 显示：「交付物」卡片仅展示标题和文件路径，缺少「已机械复核」状态、作者与更新时间；点「切回会话并在右栏溯源阅读」永远跳转到第一个启用席位，也不向 `SourceLinkedReader` 传递 `authorLabel`。

## 根因（已确认）

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L127) 与 `rotateSeat()`（#L183）直接调用 `workspaceRegistry.create(dir, '高管幕僚台')`；当发生工作台搬家（`relocateDeskDir`）或重建工作台后，旧 `高管幕僚台` 工作区的会话虽已归档，但旧工作区注册项仍留在 `workspaceRegistry` 中。
2. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L71-L100) 的 `listDeliverableBundles` 未解析同目录 `verify.json` 的核验状态与作者信息；[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L185-L188) 硬取 `enabledSeats[0]?.currentSessionId` 且未传 `authorLabel`。

## 复现

1. 执行一次工作台搬家或使 `storages/workspace.json` 中存在两个不同路径的 `高管幕僚台`（其中旧工作区会话均已归档）→ 左栏持续显示两个 `高管幕僚台`。
2. 在工作台 `deliverables/q4-review/` 放置带 `verify.json` 的交付包并点击「切回会话并在右栏溯源阅读」→ 切到首席位而非作者席位，右栏头无作者归属徽章。

## 修复关联

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts`
- `packages/dsh-smart-assistant/src/host/cabinet-routes.ts`
- `packages/dsh-smart-assistant/src/client/api.ts`
- `packages/dsh-smart-assistant/src/client/cabinet-panel.ts`
- `tests/host/cabinet-host-and-roster.spec.ts`
- `tests/host/cabinet-routes.spec.ts`
- `tests/client/cabinet-ui-slots.spec.ts`

## 修好定义

1. `reconcileSeats` 与 `relocateDeskDir` 在完成绑定/搬家后，自动清理「标题为 `高管幕僚台`、非当前 `deskDir` 且内部不存在未归档活跃会话」的重复旧工作区注册项（保留有未归档用户会话的工作区）。
2. `/api/cabinet.state` 的 `deliverables` 摘要返回 `verified`、`factCount`、可选 `authorSeatId` / `authorLabel`；客户端卡片展示复核标签、作者/时间/事实摘要，点击「溯源阅读」优先切回匹配作者席位的会话并向 `SourceLinkedReader` 透传 `authorLabel`。
3. 宿主、路由、客户端单测与实机 CDP 走查全绿。

## 验收证据

- 单测：[tests/host/cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)（Case 6 重复工作区清理与活跃保留）、[tests/host/cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)、[tests/client/cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)（`advisor-beta` → `sess-beta` 与 `authorLabel: 数据幕僚`）；
- 实机 CDP 截图：`fix-09-deliv-cards.png` 与 `fix-10-handoff-hero-reader.png`（精准回跳 `财 财务与数据官` 并渲染 `财务与数据官起草` 徽章）。
