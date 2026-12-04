---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-256：`RoutinesPanel` 点击已不存在的来源会话泄露内部 RPC 错误，且卡片不识别已禁用席位

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在例行事务面板点击卡片上的「来源对话」按钮时，若 `sourceSessionId` 对应的会话已清理或被外部删除（或由种子迁移残留），`safeOpenSession` 返回后暴露了底层 DSH RPC 异常原文（`sessions.retain: unknown session nonexistent-session-999`）到用户可见的 Toast 提示中，且未提示清理无效来源引用。
2. 当某条例行事务绑定的 `routine.seatId` 已被禁用（`seat.disabled === true`）时：
   - 宿主 `runRoutineNow`（`roster-bridge.ts:1538`）会在运行时静默回退到 `primary` 主理人执行；
   - 但客户端 `RoutinesPanel`（`routines-panel.ts:49`）未过滤或标注 `seat.disabled`，卡片上仍正常显示已禁用幕僚的名字与头像色块，误导用户以为仍由该禁用幕僚代办。

## 复现线索

1. 源码位置：
   - [cards.ts](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L144-L148) `safeOpenSession`。
   - [routines-panel.ts](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L49-L66) 与 [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1538)。
2. 隔离 CDP 探针（`explore_r3.mjs`）点击含无效 `sourceSessionId: "nonexistent-session-999"` 的例行卡片「来源对话」按钮：
   - `[R3] routinesDisabledAndOrphan.orphanToast: "sessions.retain: unknown session nonexistent-session-999"`。

## 修复方案（候选，未选定）

- 在 `safeOpenSession` 捕获到会话不存在错误时，向用户展示可读中文/英文说明（如「原会话已归档或不存在」），避免透传内部 RPC 错误栈文案。
- 当 `routine.seatId` 对应席位已禁用时，在 `RoutinesPanel` 显式标出「席位已停用（将由主理人代管）」并在保存/展示层提供重新指派提示。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
