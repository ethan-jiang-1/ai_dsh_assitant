---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-247：`runSyncRoutineSchedules` 不清理空列表残留日程、不更新已改时间的日程，且无视 `routine.seatId` 全挂主理人

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. **清空 `routines.json` 后孤儿日程永不删除**：用户清空 `shared/routines.json` 后，`runSyncRoutineSchedules` 第 1420 行看到 `if (routines.length === 0) return` 直接返回，未清理 `ctx.schedule` 中已投影的 `[Routine] ...` 定时任务。
2. **修改定时规则后旧日程继续按老时间触发**：当已启用的 `schedule` 例程修改了 `time`、`weekdays`、`expression` 或 `prompt` 但标题未变时，`runSyncRoutineSchedules` 在 `matched !== undefined` 分支仅核对 `scheduleId`，从不更新或重建底层 `ctx.schedule` 记录。
3. **无视 `routine.seatId` 声明**：即使例程如默认模板 [routines.json](../../../packages/dsh-smart-assistant/seeds/default-showcase/shared/routines.json#L29-L43) 的 `weekly-intel-digest` 明确指定 `"seatId": "research"`（`cabinet-external`），`runSyncRoutineSchedules` 第 1411–1422 行一律只向 `primary.currentSessionId` 建日程；到期由主理人而非声明席位直接触发，且定时命中不会同步更新 `routines.json` 的 `lastRunAt` / `lastTrigger`。
4. **`runRoutineNow` 提前伪报 `lastStatus: 'ok'`**：调用 `resolved.agent.followup(...)` 后尚未等待执行即在第 1584 行写死 `lastStatus: 'ok'`。

## 复现线索

1. 源码位置：[roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1408-L1484) `runSyncRoutineSchedules` 与 [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1560-L1589) `runRoutineNow`。
2. 种子与契约对照：[routines.json](../../../packages/dsh-smart-assistant/seeds/default-showcase/shared/routines.json#L29-L43) 中 `weekly-intel-digest` 指定 `seatId: "research"`。

## 修复方案（候选，未选定）

- `routines.length === 0` 时仍需拉取现有 `[Routine] ` 前缀的 DSH 日程并清理孤儿项；对属性/cron 发生变更的 `matched` 项删除重建。
- 明确定时触发与目标席位的归属策略（或经安全中转同步 `lastRunAt`/`lastTrigger`），避免界面显示归属专席而实际由主席跑、且卡片状态永不更新。
- `runRoutineNow` 在投递后记为 `'running'` 并随实际完成/出错再落 `'ok'` / `'error'`。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
