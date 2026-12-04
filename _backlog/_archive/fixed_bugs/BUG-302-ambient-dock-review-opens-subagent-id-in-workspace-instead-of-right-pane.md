---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-302：`AmbientDock` 的「去确认 / Review」按钮把子代理 `childSessionId` 当工作区根会话打开而非右栏 `subagentchat` 分屏

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（V5 子代理派单进入 `waiting_approval` 时，底部浮条点击「去确认」错误调 `uiWorkspace.openSession`，而非 `openSpecialistTarget`）｜发现：2026-12-04（源码深度审计（`ambient-dock.ts`、`matter-cards.ts`、`session-views.ts` 对照））｜状态：排查中

## 现象与现场证据

1. [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L65) 写为 `dBtn(tr('去确认', 'Review', lang), () => ctx.uiWorkspace?.openSession(focusDsp.toSessionId!))`。
2. 同仓 V5 升级后的 [matter-cards.ts](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L71-L79) 与 [session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L139) 均已改用 `openSpecialistTarget(ctx, dispatch)`（子代理调 `sidebarRight.openResource("dsh-resource://subagentchat/session/...")`）。

## 根因（读码确认）

- V5 迁往原生子代理后遗漏同步 `ambient-dock.ts` 中的跳转逻辑。

## 复现

1. 让 `executionMode: 'subagent'` 的 `cabinet_ask` 暂停在待确认态，观察 `dsha-dock-dispatches` 出现「去确认 / Review」。
2. 点击后触发未知根会话失败（未打开右侧分屏查看子代理提问）。

## 修复方案（候选，未选定）

- **方案 A**：复用 `openSpecialistTarget(ctx, focusDsp)`（注意 Gate 7b 保持导出或放共享模块 `chrome/cards.ts` 零增行）。
- **方案 B**：对 `executionMode === 'subagent'` 在 `openSpecialistTarget` 不可用时再降级跳转所属专事/主会话（代价：同 A）。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
