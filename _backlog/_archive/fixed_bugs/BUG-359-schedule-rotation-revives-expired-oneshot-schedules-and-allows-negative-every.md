---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-359：`toScheduleCreatePayload` 将已过期或损坏的一次性日程重新钳回「5 秒后立刻执行」，且放行负数 `everySeconds`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

在席位轮转（「开启新篇章」）或迁徙干净工作台路径期间，`toScheduleCreatePayload` 调用 `clampOneShotIso(record.scheduledAt, nowMs)` 处理一次性日程（`at`/`after`）：哪怕历史日程是早已触发过期的过去时间（例如 `"2020-01-01T00:00:00Z"`）甚至是不可解析的坏日期（`"not-a-date"`），都会被钳制到 `now + 5 秒` 并作为全新有效日程重新写入 DSH 调度器，在轮转/迁移完成的 5 秒后突然再次唤醒席位重复执行旧任务；同时 `every` 周期类型直接透传负数 `everySeconds`（如 `-10`）。

## 复现线索

1. 源码位置：[rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts#L57-L85) `toScheduleCreatePayload`。
2. `tsx` 直接实测 `toScheduleCreatePayload`（`nowMs = Date.parse('2026-12-04T00:00:00Z')`）：
   - `[CORE9] rotSched: {"pAtPast":{"title":"Past","prompt":"run","at":"2026-12-04T00:00:05.000Z"},"pAtBad":{"title":"Bad","prompt":"run","at":"2026-12-04T00:00:05.000Z"},"pEvery":{"title":"Ev","prompt":"run","every_seconds":-10}}`

## 修复方案（候选，未选定）

- 迁移与轮转时跳过所有已过期（`at <= now`）或无法解析的一次性日程，不得把过期提醒顺延 5 秒复活；并对 `every_seconds` 校验正整数范围。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
