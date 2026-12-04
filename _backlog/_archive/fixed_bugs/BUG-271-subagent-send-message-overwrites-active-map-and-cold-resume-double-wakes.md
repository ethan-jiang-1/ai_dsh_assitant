---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-271：`cabinet_ask` `subagents.sendMessage` 续聊覆盖 `activeDispatchBySession` 致并发死锁，且 `coldResume` 缺 `delivery: 'caller'` 双重唤醒父专事

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（对同专事已存在子代理连续派单时 `activeDispatchBySession` 单键覆盖漏结算，休眠子代理冷恢复后 DSH 原生与插件各唤醒父会话一次）｜发现：2026-12-04（源码深度审计（`roster-bridge.ts` + 上游 `vendor/dsh/.../subagent/src/manager.ts` 契约对照））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2533) 直接覆盖 `this.activeDispatchBySession.set(existingChildId, dispatchId)`，而上游 [manager.ts](../../../vendor/dsh/packages/subagent/subagent/src/manager.ts#L570-L573) 对同 `childSessionId` 的 `sendMessage` 采用 `delivery: 'steer'` 注入运行中轮次（只会产生 1 个 `turn/end`）。并发两个 `cabinet_ask` 时前一个派单永久卡死 `'running'`（`wait: true` 还会因第 3021 行 `hasOtherOpenDispatch` 互相屏蔽 `turn/end` 直到 90 秒超时）。
2. 当旧子代理已结束销毁（`finishDisposal`），下一轮 `sendMessage` 走 [manager.ts](../../../vendor/dsh/packages/subagent/subagent/src/manager.ts#L1363-L1377) 的 `coldResume` 调用 `materialize` 时未设 `delivery: 'caller'`（第 934 行默认 `delivery: 'parent'`），导致结算时上游 [notifySettlement](../../../vendor/dsh/packages/subagent/subagent/src/manager.ts#L1187) 与插件 `handleAsyncTurnEnd` 双重唤醒父专事。

## 根因（读码确认）

- 把「多会话并发 1:1 激活」的映射假设直接套用于支持 `steer` 与 `coldResume` 的单子代理续聊通道。

## 复现

1. 在专事中向 `finance` 派单并等其结束销毁，再发第 2 次 `cabinet_ask(to='finance')`：父专事同时收到 DSH 原生子代理回传消息与 `[CABINET_DISPATCH_RESULT]`。
2. 在同一微任务内向已有子代理的 `finance` 连续发两次 `cabinet_ask(wait: false)`：第 1 条永久停在 `running`。

## 修复方案（候选，未选定）

- **方案 A**：续聊时先校验该 `existingChildId` 是否有在途派单（按队列/互斥或共用同批次结算）；并在冷恢复或子代理已终态时优先通过传入 `delivery: 'caller'` 参数或显式 `spawn` / 识别原生结算避免双唤醒。
- **方案 B**：续聊仅在子代理仍在活跃运行外且未销毁时走 `sendMessage` 队列串行化，已销毁或并行任务直接新启子代理会话（代价：同专事并行多子代理不再共享单历史）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
