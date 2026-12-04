---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-269：`flushSettlements` 未判别 `live.status === 'error'`，失败或超限中断的子代理派单均向主理人汇报为「已完成」

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`settleAsyncDispatch` 已把失败派单标为 `error`，但 `flushSettlements` 仅判断 `waiting_approval` 与 `running`，其余一律格式化成「已完成」）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1078-L1110) 将 `stopReason !== 'completed'` 或激活报错标为 `status: 'error'` 后调用 `this.enqueueSettlement(updated, reply, false, targetSeat?.preset)`。
2. 第 1219–1242 行 `flushSettlements` 对所有非 `waiting_approval` 且非 `decisionOutcome + running` 的记录一律拼出 `[id] ...已完成「title」` 与摘要 `后台幕僚完成 N 项任务`。

## 根因（读码确认）

- 结算格式器遗漏 `live.status === 'error'` 分支与 `live.reason` 原因展示。

## 复现

1. 发起 `cabinet_ask(..., wait: false)` 并令子代理因 API 错误/中止/`max-tokens` 结束。
2. 检查主理人收到的 `[CABINET_DISPATCH_RESULT]` 通知：消息头与摘要均称「已完成」，易诱导主理人将失败当成功交付。

## 修复方案（候选，未选定）

- **方案 A**：在 `flushSettlements` 明确区分 `live.status === 'error'`，渲染「执行失败/异常中断（原因：...）」并在批次摘要里单独计数成功与失败（代价：需同步检查依赖该文案的提示词或测试）。
- **方案 B**：在 `enqueueSettlement` 时即携带显式 `kind: 'done' | 'error' | 'waiting' | 'resumed'` 枚举避免再次从 `live.status` 反推（代价：略微增加队列元素字段）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
