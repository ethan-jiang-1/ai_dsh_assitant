---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-273：`subagents.startActivation` 失败未回滚 `matter.specialistChildren[to]` 与 `subagentSeatBindings`，致专事后续向该席派单永久失效

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（预激活先写了专事子代理映射，一旦触及并发上限或取消失败，残留的幽灵 ID 会把后续所有派单误导进无效 `sendMessage`）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2585-L2595) 在 `await subagents.startActivation(...)`（第 2626 行）**之前**写入 `host.bindSubagentSeat` 并把 `[to]: childSid` 提交进 `matters.json`。
2. 第 2794–2808 行的 `catch (err)` 仅删内存派单映射，从未清理 `subagentSeatBindings` 与 `matter.specialistChildren[to]`。

## 根因（读码确认）

- 跨 `await startActivation` 的两步提交缺少失败补偿事务，导致无效子会话 ID 持久化落盘。

## 复现

1. 在专事首次对 `finance` 调用 `cabinet_ask` 并触发 `ACTIVATION_LIMIT_REACHED` 或 `AbortError`。
2. 再对该专事调用 `cabinet_ask(to='finance', wait: true)`，它会读出失败的 `childSid` 走 `sendMessage` 续聊进而持续报错。

## 修复方案（候选，未选定）

- **方案 A**：把 `bindSubagentSeat` 与 `specialistChildren[to]` 写入推迟到 `startActivation` 成功之后，或在 `catch` 块里仅当当前值仍等于本次 `childSid` 时回滚清理。
- **方案 B**：续聊阶段一旦发现 `childSid` 不可恢复（且无历史转录）时自动清除悬空键后走新建（代价：不能消除 `matters.json` 中短暂残留的坏数据）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
