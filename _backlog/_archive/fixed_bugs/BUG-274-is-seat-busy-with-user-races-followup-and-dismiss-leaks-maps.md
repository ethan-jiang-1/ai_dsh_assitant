---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-274：`isSeatBusyWithUser` 同微任务连发 FIFO `cabinet_ask` 误拒 `busy_with_user`；`dismissDispatch` 遗漏清理三张内部派单映射

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`activeTurnSource` 晚于 `followup()` 同步切换的 `'running'` 态导致连发阻塞；`dismissDispatch` 清理不完整致 `activeDispatchBySession` 悬空）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1987-L2009) 第 1995 行在 `live.status === 'running' && activeTurnSource.get(...) !== 'cabinet-consult'` 时返回忙碌，但 `targetAgent.followup(...)`（第 2913 行）同步把 `live.status` 置为 `'running'`，而第 254 行在异步 `pre-step` `user/message` 到来前 `activeTurnSource` 仍是 `undefined`。
2. 第 419–428 行 `dismissDispatch` 仅删 `dispatches`、`asyncDispatchIds`、`latestReplyByDispatch`、`waitingNoticeSent`，漏删 `subagentActivationDispatchIds`、`activeDispatchBySession` 与 `pendingSettlements`。

## 根因（读码确认）

- `activeTurnSource` 由事件滞后驱动而非派发前同步置位；`dismissDispatch` 未收口全部派单状态集合。

## 复现

1. 在根会话回落模式下同一步连发两次 `cabinet_ask(to='finance', wait: false)`，第二次被拒 `busy_with_user`。
2. 对在途派单调用 `dismissDispatch`，`activeDispatchBySession` 仍指向已删除 ID。

## 修复方案（候选，未选定）

- **方案 A**：在 `followup` 投递前（且原会话空闲）先登记预期 `cabinet-consult` 来源并在拒绝/异常时回滚；抽出 `cleanupDispatchTracking(dispatchId)` 供 `dismissDispatch` 与结算路径共用清理全部 7 张映射。
- **方案 B**：将 `activeTurnSource` 判定改为结合 `activeDispatchBySession` 共同判断（代价：仍需修复 `dismissDispatch` 映射泄漏）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
