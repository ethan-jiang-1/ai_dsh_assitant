---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-272：`cabinet_ask(wait: true)` 根会话回落超 90s 展开后丢失回调；且对 `never` 子代理误因 `approval/asked` 提前退出、`ask_user_question` 双倍唤醒

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（无 `subagents` 回落路径未记入 `dispatches`/`asyncDispatchIds` 导致展开即断联；`waitForSessionTurn` 逻辑未与 `never` 策略对齐）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2924-L2928) 根会话 `wait: true` 未将 `dispatchId` 写入 `this.dispatches`、`activeDispatchBySession` 或 `asyncDispatchIds`，一旦超过 90s 或用户切换，后续 `handleAsyncTurnEnd`（第 1113 行）直接跳过，父会话永远等不到结果。
2. 第 2726–2738 行与 3047–3062 行在 `isSubagentChild === true`（且无审批策略 `never`，25ms 内自动拒绝继续跑）时仍因 `approval/asked` 中断 `wait: true` 并返回 `awaiting_principal_in_advisor_session`，而第 938–952 行立即拒绝升级。
3. 第 2696–2698 行在 `ask_user_question` 展开 `wait: true` 时紧接着调用 `handleAsyncWaitingApproval`，向当前刚同步收到返回值的主轮额外塞入一条重复唤醒。

## 根因（读码确认）

- 同步转异步兜底、子代理无审批通道模型与事件回传三条边界未在同一张真值表里对齐。

## 复现

1. 在无 `ctx.subagents` 环境运行 `cabinet_ask(..., wait: true)` 使其超过 90s 退回：子会话结束后发起会话收不到任何 `[CABINET_DISPATCH_RESULT]`。
2. 在有 `ctx.subagents` 时 `cabinet_ask(..., wait: true)` 触发一次被拒写入：同步调用提前失败返回而子代理并未真在等审批。

## 修复方案（候选，未选定）

- **方案 A**：为根会话 `wait: true` 先落盘 `DispatchRecord` 并在展开时转入 `asyncDispatchIds`；对 `isNeverApprovalDispatch` 子代理在 `waitForSessionTurn` 内忽略 `approval/asked`；`ask_user_question` 同步退回时仅记录 `waiting_approval` 而不重复派发即时回调。
- **方案 B**：废弃根会话同步 `wait: true` 回落路径，要求非子代理固定走异步回调（代价：弱化无子代理环境同步调用体验）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
