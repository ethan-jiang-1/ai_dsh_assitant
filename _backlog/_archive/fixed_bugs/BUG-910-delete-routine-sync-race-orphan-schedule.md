---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-910：deleteRoutine 未与 runSyncRoutineSchedules 串行化，竞态留下永不消失的孤儿原生 ctx.schedule 任务

> 严重级别：P1（并发竞态 / 孤儿日程）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/routine-coordinator.ts:568-578` 对比 `:295-455`。

## 现象与现场证据
- 源码 `routine-coordinator.ts:568-578`（`deleteRoutine`）未等待或串行化 `this.routineSyncInFlight`，亦未在删后触发 trailing sync。
- 若 `runSyncRoutineSchedules` 正 `await listLiveSchedules / ensureSeatSession / deleteScheduleById`，它会继续为刚被删除的例程执行 `createScheduleForSession`，合并后 `routines.json` 无此条记录，但原生 `ctx.schedule` 留下幽灵任务持续触发。

## 根因（读码确认）
- `deleteRoutine` 与 `runSyncRoutineSchedules` 缺少互斥锁/尾随重对账。

## 复现
1. 在 `runSyncRoutineSchedules` 停留在 `await` 期间调用 `deleteRoutine(id)`。
2. 同步完成后检查 `routines.json` 已无 `id`，但 `ctx.schedule.list()` 仍存在新建日程。

## 修复方案（候选，未选定）
- 方案 A：让 `deleteRoutine` 纳入同一 `routineSyncInFlight` 串行队列并在删后检查对账（代价：删除等待在途同步完成，延迟略增）。
- 方案 B：为 `syncRoutineSchedules` 加 `generation` 编号并在 `createScheduleForSession` 前后复核该例程仍存在于 `routines.json`，不在则立即删回（代价：略多一次异步读取）。

## 修好定义
- 值域：`tests/host/coordinator-failure-matrix.spec.ts` `S6`（损坏拒写）+ 串行 sentinel 守卫（S6 复核验证并发 sync 必等 sentinel 完成后重对账）。
- 表示：删除落盘在同步槽内先行完成。
- 时序：同上。
- 相反证据：既有 `RoutineCoordinator` 失败回滚与 single-flight 用例全绿。
