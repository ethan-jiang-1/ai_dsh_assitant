---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-276：`routines.ts` 按 JS `0..6` 校验 `weekdays` 与 DSH ISO `1..7` 冲突致周日静默丢失，且删改部分定时例程遗留孤儿日程

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`weekdays: [7]` 被 `parseSchedule` 静默过滤、`[0]` 令 `schedule.create` 报错；修改 `trigger` 或只删部分例程时不清理旧 `[Routine]` 日程；区别于 `BUG-247` 空文件边界与 `BUG-352` 非法时间格式校验）｜发现：2026-12-04（源码深度审计（`routines.ts`、`roster-bridge.ts` + 上游 `schedule/src/domain.ts`））｜状态：排查中

## 现象与现场证据

1. [routines.ts](../../../packages/cabinet-core/src/roster/routines.ts#L67) 仅放行 `n >= 0 && n <= 6`；而上游 [domain.ts](../../../vendor/dsh/packages/schedule/schedule/src/domain.ts#L593) 规定周规则必须为 ISO `1..7`（7 为周日），传入 `0` 直接抛 `ScheduleInputError`。
2. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1427) 对 `trigger !== 'schedule'` 直接 `continue`，既不撤销其旧 `scheduleId`，也不清理 `routines.json` 中被删项残留的 `[Routine] ...` 日程。

## 根因（读码确认）

- 星期标准未随上游统一为 ISO `1..7`；`runSyncRoutineSchedules` 未与 `schedSvc.list()` 中的 `[Routine] ` 前缀现有任务做差集剪枝。

## 复现

1. 在 `routines.json` 配 `weekdays: [7]`（周日例程）：被过滤为空不建日程；配 `[0]`：`schedule.create` 报 `invalid_rule`。
2. 把某已启用 `schedule` 例程改 `trigger: 'manual'`（保留另一条例程）：原定时任务在 `ctx.schedule` 继续按点触发。

## 修复方案（候选，未选定）

- **方案 A**：统一 `parseSchedule` 按 ISO `1..7`（可将输入 `0` 显式归一或提示迁移）；在 `runSyncRoutineSchedules` 中拉取全量 `[Routine] ` 日程，删去任何未出现在活跃启用 `schedule` 例程中的孤儿任务。
- **方案 B**：在 `toRoutineSchedulePayload` 把 `0` 映射为 `7` 同时扩宽 `parseSchedule` 接受 `1..7`（代价：需在文档中声明以 ISO `1..7` 为准）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
