---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-281：插件卸载/HMR 时未清理 `waitForSessionTurn` 90s 定时器与 `flushSettlements` 微任务，重载后仍在旧实例运行

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（停用或 HMR 热重载后遗留的 90 秒定时器与在途异步恢复回调继续读写磁盘并向会话投递消息）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L378-L388) `ctx.effect` 清理仅清理 `coalesceTimers`，未跟踪销毁标志 `disposed`，也未登记第 2713 / 3009 行建立的 90s `setTimeout`。
2. 第 1164 行 `queueMicrotask(() => flushSettlements)` 与第 1211 行 `await resolveAgent` 均未在回调恢复前检查插件是否已销毁。

## 根因（读码确认）

- 缺少统一的生命周期中止 `AbortController` / `disposed` 守卫与定时句柄登记表。

## 复现

1. 发起 `cabinet_ask(wait: true)` 进入 90s 等待或触发 `enqueueSettlement(..., true)`，随即热重载 `cabinet-roster`。
2. 旧实例的定时器或微任务仍在随后触发并写 `dispatches.json`。

## 修复方案（候选，未选定）

- **方案 A**：在 `CabinetRosterService` 维护 `disposed` 与活跃 `waitTimers` 集合（及中止器），`ctx.effect` 清理时全部 `clearTimeout`、置位 `disposed` 并在异步 `await` 后第一时间早退。
- **方案 B**：全部定时器改为挂 `ctx.effect` 自动释放的受管定时器工具函数（代价：实现同 A）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
