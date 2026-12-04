---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-379：`toggleRoutine` 与 `runSyncRoutineSchedules` 吞掉真实 `ctx.schedule.create` 失败（含 `HH:mm` 格式不兼容），虚假返回 HTTP 200 `ok: true`

> 严重级别：P1（日程实际创建数为 0 却向前端返回 HTTP 200 成功并持久标为 `enabled: true`）｜发现：2026-12-05（Charter 2 源码审计 + `ScheduleService` 真实复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/cabinet-core/src/roster/routines.ts`](../../../packages/cabinet-core/src/roster/routines.ts#L62)、[`routines.ts`](../../../packages/cabinet-core/src/roster/routines.ts#L179-L199)
  - [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1655-L1671)、[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1730-L1740)
  - [`vendor/dsh/packages/schedule/schedule/src/domain.ts`](../../../vendor/dsh/packages/schedule/schedule/src/domain.ts#L521-L529)
- 跑过：`node runtime/tmp/scratch/charter-2/repro.mjs`（`repro3`，挂载真实上游 `ScheduleService` + `StorageDomain`）
- 看到输出：
  - 对 `schedule: { kind: 'daily', time: '08:30', timeZone: 'Asia/Shanghai' }` 调用 `POST /api/cabinet.routine`（`action: 'toggle'`）：
    返回 `status: 200, body.ok: true, routine.enabled: true`（无 `scheduleId`）；
    同时 `Real ctx.schedule.list count: 0`。

## 根因（读码确认）
1. `routines.ts:62` 的 `VALID_TIME_RE` 允许两段式 `HH:mm`（如 `"08:30"`），`toRoutineSchedulePayload()`（第 185、193 行）将其原样透传给 `ctx.schedule.create(...)`；而上游 `ScheduleService`（`domain.ts:521-529` `localClockTime`）强制要求 `HH:mm:ss`（可选小数位），遇到 `"08:30"` 直接抛出 `ScheduleInputError('invalid_rule')`。
2. `runSyncRoutineSchedules()`（`roster-bridge.ts:1665-1668`）捕获 `schedSvc.create` 异常后仅记 warn 日志，直接把未带 `scheduleId` 的 routine 放行；`toggleRoutine()`（第 1736–1738 行）同样 `.catch()` 吞掉同步异常，致使路由层对外返回 HTTP 200 `{ ok: true, enabled: true }`，而后台零定时任务生效（典型的 UI/接口成功假绿、后台未落单）。

## 复现
1. 创建或切换启用一条 `daily` / `weekly` 且 `time` 为 `"08:30"`（`HH:mm`）的例程（或任何触发 `schedSvc.create` 校验失败的例程）。
2. 调用 `POST /api/cabinet.routine` `{ action: 'toggle', id, enabled: true }`。
3. 观察接口返回 HTTP 200 `ok: true` 且前端显示「已开启」，但查询 `ctx.schedule.list(...)` 实为 0 条。

## 修复方案（候选，未选定）
- 方案 A：在 `toRoutineSchedulePayload()` 与 `parseSchedule()` 将 `HH:mm` 规范化补全为 `HH:mm:00`（符合上游 `localClockTime` 要求），并让 `toggleRoutine` 感知 `schedSvc.create` 失败时回滚 `enabled: false` 并向路由返回明确非 200 错误。（代价：同时解决 `HH:mm` 兼容与假绿吞错；需按 routine 记录单条同步错误，避免一条失败拖垮其他例程同步。）
- 方案 B：在 `routines.ts` 严格要求 `HH:mm:ss` 格式并在 `toggle` 后若 `enabled && !scheduleId` 直接回滚报错。（代价：改动更小，但会拒收已有 `HH:mm` 存量 `routines.json` 数据。）

## 修好定义

- 日常/每周例程时间统一规范为 HH:mm:ss，且 toggleRoutine 显式检查 syncRoutineSchedules 失败并回滚 enabled 返回 422。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 3）
- 关联验证套件：[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
