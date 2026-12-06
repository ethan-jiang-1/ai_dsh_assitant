---
status: 排查中
severity: P1
opened: 2026-12-06
---

# BUG-445：DSH 0.2.2 `paused` 定时日程被 `routine-coordinator` 与 `seat-lifecycle` 遗漏，导致重复创建与孤儿残留

> 严重级别：P1（功能正确性与持久化一致性：在原生「自动化任务」暂停例程后产生重复日程并永久残留孤儿任务）｜发现：2026-12-06（DSH 0.2.2 迁移后探索性测试）｜状态：排查中

## 现象与现场证据

- 在 DSH `0.2.2-rc.5` 下，`ScheduleService` 引入一等暂停态 `status: 'paused'`（经原生「自动化任务」UI 暂停或 `schedule.edit({ id, action: 'update', patch: { active: false } })` 触发）。
- 使用真实 `createRealCabinetHarness({ mountRoster: true })`（真实 `ScheduleService` + `CabinetRosterService`）运行探针实测观察到完整复现输出：
  - 启用 `rtn-pause-test`（`[Routine] 晨报测试`）并同步后：`PROBE_A_INITIAL: 1 schedule-7a561e5b-cbe9-4222-a637-de91c490e4f6`（`status: 'active'`）；
  - 通过原生接口暂停该任务后：`PROBE_A_AFTER_PAUSE` 含 1 条 `{ id: 'schedule-7a561e5b-...', status: 'paused', title: '[Routine] 晨报测试' }`；
  - 再次执行 `roster.syncRoutineSchedules()`（如重启或切换其他例程）后：`PROBE_A_AFTER_RESYNC: 2`——宿主**新建了第 2 条重复的 `active` 日程**（`schedule-026449f5-...`），与原 `paused` 任务并存；
  - 在「流程规则」将 `rtn-pause-test` 关停（`toggleRoutine('rtn-pause-test', false)`）后：`PROBE_A_AFTER_DISABLE: 1`——仅删除了新建的 `active` 行，原 `paused` 任务成为**无法再被「流程规则」清理的永久孤儿**。
- 同源读码确认 [seat-lifecycle.ts](../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) L416（`rotateSeat`）与 L578（`runRelocateDeskDir`）同样仅传入 `active = true` 拉取日程，导致席位轮转或工作台搬家时，该席位下用户暂停的日程会被遗留在已归档旧会话上而未随席位迁移。

## 根因（读码确认）

- [routine-coordinator.ts](../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) L140 调用 `listAllSchedules(schedSvc, true)`，仅拉取 `status === 'active'` 的任务；当原有 `[Routine]` 任务在原生 UI 被置为 `paused` 时，对账层完全看不见该行，既无法复用/恢复它，也在关停或孤儿清扫（L251–281）时漏删它。
- [seat-lifecycle.ts](../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) L416 与 L578 调用 `listSchedulesForSession(schedSvc, sessionId, true)`，在轮转与搬家场景同样遗漏 `status === 'paused'` 的挂靠日程。

## 复现

1. 在 `feat/upgrade-dsh-0.2.2` 上挂载真实 `ScheduleService` 与 `CabinetRosterService`（或启动 WebUI），在「流程规则」开启任意定时例程（如 `morning-brief`）。
2. 在原生「自动化任务」面板暂停该 `[Routine] ...` 任务（或调用 `ctx.schedule.edit({ id, action: 'update', patch: { active: false } })`）。
3. 触发一次 `syncRoutineSchedules()`（例如重启或切换另一条例程），观察「自动化任务」出现两条同标题任务（1 条 `active` + 1 条 `paused`）；再在「流程规则」关闭该例程，观察原 `paused` 行仍永久滞留。

## 修复方案（候选，未选定）

- 方案 A（推荐）：`routine-coordinator.ts` 改为调用 `listAllSchedules(schedSvc)`（不传 `active: true`，过滤 `status !== 'ended'`），对匹配到的 `paused` `[Routine]` 行按需以 `edit({ action: 'update', patch: { active: true } })` 复用或清理，杜绝重复与孤儿；`seat-lifecycle.ts` 轮转/搬家同样迁移 `status === 'active' || status === 'paused'` 的任务（代价：需在 `rotation.ts` / `schedule-helpers.ts` 显式区分 `ended` 历史记录不参与迁移，并补 `paused` 回归单测）。
- 方案 B：在 `routine-coordinator.ts` 保持「`routines.json` 为单一权威」，同步时扫描全部非 `ended` 的 `[Routine] ` 行并直接删除所有 `paused` 副本再重建 active 行（代价：若用户有意在原生「自动化任务」临时暂停某例程，下次同步会被静默删除重建而非保留原 `ScheduleId` 与历史记录）。
