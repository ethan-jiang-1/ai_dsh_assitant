---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-352：`routines.ts` 放行非法 `daily.time`（`"25:99"`）、越界 `weekday: 8` 与纯空白 `cron`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`loadRoutines`（验证磁盘 `routines.json`）与 `toRoutineSchedulePayload`（转换 DSH `schedule` 创建参数）仅判断字段是否非空，完全不校验时间格式、星期上界与 cron 语法：每日时间 `"25:99"`/`"99:99"`、越界星期 `8`（`0` 与 JS/ISO 冲突另见 `BUG-276 / BUG-334`），以及纯空白 cron `"   "` 均被 `loadRoutines` 视为 `kind: 'ok'` 并原样传给 `ctx.schedule`。

## 复现线索

1. 源码位置：[routines.ts](../../../packages/cabinet-core/src/roster/routines.ts#L94-L170)。
2. `tsx` 直接实测 `loadRoutines` 与 `toRoutineSchedulePayload`：
   - `[CORE7] schedules: {"rBadTime":{"title":"[Routine] d","prompt":"p","daily":{"time":"25:99","time_zone":"Asia/Shanghai"}},"rBadWeek":{"title":"[Routine] w","prompt":"p","weekly":{"time":"09:00","weekdays":[0,8],"time_zone":"Asia/Shanghai"}},"rBlankCron":{"title":"[Routine] c","prompt":"p","cron":{"expression":"   ","time_zone":"Asia/Shanghai"}}}`
   - `[CORE7] loadBadRoutine: {"kind":"ok",...,"time":"99:99"}`

## 修复方案（候选，未选定）

- 在 `loadRoutines` 与 `toRoutineSchedulePayload` 强制校验 `HH:MM`（`00-23:00-59`）、`weekdays`（`1..7` 整数非空）与非空 5 段 cron 表达式。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
