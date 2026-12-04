---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-277：`rotateSeat` 缺席位忙碌校验并吞 `WorkspaceActiveSessionError`，轮转/搬家均漏重同步 `scheduleId` 且迟到派单仍唤醒已归档旧主会话

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（活跃席位轮转时旧会话归档静默失败成双开，所有例程 `scheduleId` 轮转/搬家后失效，主席在途异步回调醒向已轮转旧会话）｜发现：2026-12-04（源码深度审计（`roster-bridge.ts`、`rotation.ts` + `workspace/src/index.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1748-L1844) `rotateSeat` 无 `isSeatBusy` 检查且第 1814 行 `archiveSession` 未传 `stopActivity: true`，遇活跃轮次抛 `WorkspaceActiveSessionError` 后被 [rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts#L255) `.catch(() => {})` 吞掉，留下未归档旧会话。
2. `rotateSeat`（1839 行）与 `runRelocateDeskDir`（1960 行）均未重调 `syncRoutineSchedules()`，导致迁移后 `routines.json` 的 `scheduleId` 全成死 ID。
3. `flushSettlements`（1183–1184 行）仅拦截已归档专事，不拦截被 `rotateSeat`/`relocateDeskDir` 归档的旧主会话。

## 根因（读码确认）

- 搬家与轮转两条流水线未共享繁忙守卫与例程日程同步收尾；回调派发只防专事归档而漏防会话归档。

## 复现

1. 主理人在途流式回复中调用 `POST /api/cabinet.seat` `{ action: 'rotate', seatId: 'chief' }`，旧会话未被归档持续并存。
2. 启用定时例程后执行轮转，查看 `routines.json` 内 `scheduleId` 仍指已被删旧日程。

## 修复方案（候选，未选定）

- **方案 A**：在 `rotateSeat` 前置 `isSeatBusy` 拒绝或等稳，轮转与搬家成功提交后统一调用 `syncRoutineSchedules()`；`flushSettlements` 若目标主会话已归档或不再绑定且有现役主会话时跳过旧唤醒（或提示/转接）。
- **方案 B**：允许 `rotateSeat` 带可选 `force: true` 时显式传 `stopActivity: true` 中断旧会话并记录审计（代价：用户未确认前可能丢末轮流式输出）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
