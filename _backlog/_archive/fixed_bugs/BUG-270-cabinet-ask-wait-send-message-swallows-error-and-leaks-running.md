---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-270：`cabinet_ask(wait: true)` 在 `sendMessage` 续聊与 `spawn` 激活拒绝分支吞错且永久泄漏 `'running'` 派单记录

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`waitForSessionTurn` 把 `trigger()` 异常吞为 `{ status: 'error' }` 使续聊 `catch` 重建兜底彻底失效，且 `running` 状态永不清零）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2532-L2579) 在调用 `waitForSessionTurn(..., () => subagents.sendMessage(...), true)` 前登记 `status: 'running'` 并写入 `activeDispatchBySession`。
2. 第 3100–3109 行 `waitForSessionTurn` 捕获 `trigger()` 抛错并直接 `resolve({ status: 'error', ... })`，导致第 2562–2570 行直接 `return syncOutcome`，既不进 `catch` 触发新建子代理兜底，也未清理 `this.dispatches` 与 `activeDispatchBySession`。
3. 新建 `spawn` 同步分支第 2753–2792 行中，未退回异步且 `subRes.stopReason !== 'completed'` 仍按 `status: 'done'` 记账，而 `activation.result` reject 时同样残留 `'running'` 记录。

## 根因（读码确认）

- `waitForSessionTurn` 把启动前同步/异步抛错与运行期事件混在同一返回值模型里，且同步 `wait: true` 缺少统一收尾结算。

## 复现

1. 对已有 `specialistChildren[to]` 的专事删除其子代理会话后调用 `cabinet_ask({ to, brief, wait: true })`。
2. `subagents.sendMessage` 抛错被吞为 `{ status: 'error' }`，不触发新建子代理且 `getActiveDispatches()` 永久残留该 `'running'` 条目。

## 修复方案（候选，未选定）

- **方案 A**：区分 `trigger` 阶段抛错（向外 rethrow 让续聊 `catch` 清理并触发重建兜底）与运行态错误（统一调用 `settleSyncDispatch` 清理 `activeDispatchBySession` 并更新状态为 `error`）。
- **方案 B**：将 `sendMessage` 异常兜底与激活结果错误处理收敛进共享结算 helper（代价：需补 `wait: true` 失败与重建回归测试）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
