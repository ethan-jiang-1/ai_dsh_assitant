---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-208：`waitForSessionTurn` 旧根会话回退路径未用 `sawTurnStart` 门控 `approval/asked` 与 `ask_user_question`，会误劫持先发 FIFO 轮次的中断

> 严重级别：P2（并发同步委派串轮误中止）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2844-L2898) 的 `waitForSessionTurn` 在兼容根会话直连路径（`cabinet-consult` 等回退）下，仅对 `turn/end` 检查了 `&& sawTurnStart`（第 `2883` 行），而对 `approval/asked`（第 `2850` 行）和 `isPendingQuestionCall`（第 `2866` 行）未检查 `sawTurnStart`。当目标专席正在执行一个先发的 FIFO 排队轮次（如 `cabinet-consult`）时，后发的 `cabinet_ask(wait: true)` 若收到先发轮次的 `approval/asked` 事件会提前误中止并返回 `awaiting_principal_in_advisor_session`。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch3.ts`（`TEST D2`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch3.ts
```

实际输出：

```text
=== TEST D2: cabinet_ask(wait:true) in root-session mode while Task 1 cabinet-consult is running ===
After Task 1 turn/end (Task 1 started before Task 2): STILL_WAITING
Task 2 (wait:true) after Task 1 approval/asked: {
  status: 'awaiting_principal_in_advisor_session',
  to: 'finance',
  dispatchId: 'dsp-fa3fb6ee-51b',
  title: 'Task 2',
  sessionId: 'sess-2',
  reason: 'approval_asked:write',
  ...
}
```

Task 1 的 `turn/end` 被 `sawTurnStart` 正确过滤，但 Task 1 的 `approval/asked` 直接打断了尚未开始轮次的 Task 2。

## 根因（读码确认）

[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2850-L2883)：第 `2883` 行写了 `if (event.type === 'turn/end' && sawTurnStart)`，而第 `2850` 行 `if (event.type === 'approval/asked')` 与第 `2866` 行 `if (isPendingQuestionCall(event))` 均遗漏了 `&& sawTurnStart` 前置守卫。

## 复现

1. 在没有独立子代理激活路径的根会话回退模式下，目标席位先开始一个 `cabinet-consult` 轮次（Task 1）。
2. 随后发起 `cabinet_ask({ to: seat.id, wait: true, ... })`（Task 2），此时 Task 2 处于 FIFO 排队等待 `turn/start`。
3. 让 Task 1 触发 `approval/asked` 或 `ask_user_question` 事件，观察 Task 2 在自身 `turn/start` 到来前即提前报错返回。

## 修复方案（候选，未选定）

- **方案 A（为 `approval/asked` 与 `isPendingQuestionCall` 补齐 `sawTurnStart` 守卫）**：
  - 在 `waitForSessionTurn` 中对 `approval/asked` 和 `isPendingQuestionCall` 均要求 `if (!sawTurnStart) return`（与 `turn/end` 及 `assistant/message` 语义统一）。
  - **代价**：2 行改动，无副作用。
- **方案 B（按轮次 ID 或 `dispatchId` 关联事件，而不仅靠布尔 `sawTurnStart`）**：
  - **代价**：需要上游事件统一透传轮次标识，且单会话同一时刻仅运行一个活跃轮次时方案 A 已足够。

## 修好定义

1. 同一目标根会话先后存在 FIFO 排队派单时，后发轮次绝不误消费先发轮次的 `approval/asked`、`ask_user_question`、`assistant/message` 或 `turn/end`；
2. 单发同步桩测试与正常阻塞等待保持完全兼容。

## 验收证据

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts): 增加 `hasOtherOpenDispatch(targetSid, dispatchId)` 仅在确有同会话在途早期派单时要求见己方 `turn/start`。
- [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts): 新增 BUG-208 同席 FIFO 并发审批不串轮验证。
