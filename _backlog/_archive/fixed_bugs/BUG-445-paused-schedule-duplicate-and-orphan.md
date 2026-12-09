---
status: 已修
severity: P1
opened: 2026-12-06
---

# BUG-445：DSH 0.2.2 `paused` 定时日程被 `routine-coordinator` 与 `seat-lifecycle` 遗漏，导致重复创建与孤儿残留

> 严重级别：P1（功能正确性与持久化一致性：在原生「自动化任务」暂停例程后产生重复日程并永久残留孤儿任务）｜发现：2026-12-06（DSH 0.2.2 迁移后探索性测试）｜状态：已修（2026-12-06，方案 A 已落地）｜审查：agent — 机械全绿 + 语义自审通过｜去向：none

## 现象与现场证据

- 在 DSH `0.2.2-rc.5` 下，`ScheduleService` 引入一等暂停态 `status: 'paused'`（经原生「自动化任务」UI 暂停或 `schedule.edit({ id, action: 'update', patch: { active: false } })` 触发）。
- 使用真实 `createRealCabinetHarness({ mountRoster: true })` 复现：暂停 `[Routine] 晨报测试` 后再次 `syncRoutineSchedules()` 会新建第 2 条重复 active 日程，关停例程后原 `paused` 任务成为永久孤儿；`seat-lifecycle.ts` 轮转/搬家亦遗漏 `paused` 任务。

## 根因（读码确认）

- [routine-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) L140 原调用 `listAllSchedules(schedSvc, true)`，仅拉取 `active: true`，对 `paused` 行不可见。
- [seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) L416 / L578 原调用 `listSchedulesForSession(..., true)`，轮转与搬家同样漏迁 `paused` 任务。

## 复现

1. 在「流程规则」开启定时例程并在原生「自动化任务」暂停它。
2. 触发 `syncRoutineSchedules()`，原逻辑重复建出第 2 条 active 日程；再关停例程，原 `paused` 行残留不删。
3. 在席位存在 `paused` 日程时执行 `rotateSeat`，原逻辑把 `paused` 行遗留在已归档旧会话。

## 修复方案（已落地 · 方案 A）

- 在 [schedule-helpers.ts](../../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts) 新增 `listLiveSchedules` / `listLiveSchedulesForSession`（过滤 `status !== 'ended'`，覆盖 `active` + `paused`）与 `setScheduleActive`。
- [routine-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) 改扫非 `ended` 任务：命中已暂停的匹配 `[Routine]` 行时通过 `setScheduleActive(..., true)` 原地恢复（保留 `ScheduleId` 与历史），关停/孤儿清扫同步删除 `paused` 行。
- [seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) 轮转与搬家改用 `listLiveSchedulesForSession`，原子原地迁移 `active` + `paused` 任务。

## 修好定义与验证证据

- [skill-and-form-schema-parity.spec.ts](../../../tests/host/skill-and-form-schema-parity.spec.ts) 新增 `BUG-445` 回归用例（先红 `expected 2 to be 1` → 修复后转绿）：实证暂停后重同步原地恢复同 ID 零重复、关停后总数为 0 零孤儿、轮转后 `paused` 任务无损迁至新会话。
- `pnpm check`（65/65 套件 508/508 用例 + 17/17 门禁）全绿。
