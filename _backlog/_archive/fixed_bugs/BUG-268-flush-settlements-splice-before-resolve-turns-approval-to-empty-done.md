---
status: 已修
severity: P0
opened: 2026-12-04
---

# BUG-268：`flushSettlements` 在 `await resolveAgent` 前先 `splice` 队头，并发审批放行时错发空正文「已完成」回调而幕僚仍在运行

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P0（异步唤醒主会话期间若等待中的审批/回答完成，队头已从 `pendingSettlements` 移除导致状态变 `'running'` 却命中「已完成」分支）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1178-L1243) 第 1181 行先执行 `const rawBatch = rawQueue.splice(0, rawQueue.length)`，随后在第 1211 行 `await this.ctx.sessionController.resolveAgent(...)`。
2. `resolveAgent` 等待期间若用户批准执行，第 1035–1047 行 `retargetQueuedSettlement` 扫描 `this.pendingSettlements`（已被抽空），找不到该批记录，致 `entry.decisionOutcome` 保持 `undefined` 且 `entry.reply === ''`。
3. 第 1211 行返回后，`live.status === 'running'` 但 `decisionOutcome === undefined`，第 1222–1236 行直接落入最终分支返回 `[id] 某席已完成「...」:\n`（空正文），而底层子代理实际还在运行中。

## 根因（读码确认）

- `flushSettlements` 过早销毁队列引用并缺少按 `fromSessionId` 串行化，使 `retargetQueuedSettlement` 与分支判别出现竞态窗口。

## 复现

1. 主会话处于冷态需异步 `resolveAgent` 时，触发 `cabinet_ask` 并使其进入 `waiting_approval`（调用 `enqueueSettlement(updated, '', true)`）。
2. 在 `resolveAgent` 返回前触发 `approval/decided`，观察注入主会话的 `[CABINET_DISPATCH_RESULT]` 文案为「已完成」且正文为空，而 `dispatches.json` 中该条仍为 `running`。

## 修复方案（候选，未选定）

- **方案 A**：在 `flushSettlements` 内对 `fromSessionId` 加异步串行锁，仅在 `resolveAgent` 完成后再读/出队或保留在途 `inFlight` 映射供 `retargetQueuedSettlement` 同步修订，且分支显式拒绝将 `status === 'running'` 且无 `decisionOutcome` 的记录格式化为「已完成」（代价：需维护按会话微队列锁）。
- **方案 B**：将等待审批/恢复续跑的通知与最终结算完全分轨为两套事件队列，不再复用同一批数组拼接（代价：改动合并窗口策略）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
