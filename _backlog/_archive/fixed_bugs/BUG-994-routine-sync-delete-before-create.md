---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-994：`runSyncRoutineSchedules()` 在创建新日程前先删除旧日程（失败时还重复删除两次并留悬垂 `scheduleId`）

> 严重级别：P1（例程更新遇后端瞬时失败时，原有正常运行的定时例程永久丢失）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Routine）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（9f82a5fa）检出 5 项问题并已全部原地修绿（oxlint 零警告 + 5 文件 54/54）｜去向：none

## 抓法
审计 `routine-coordinator.ts:388-407,438-446` 替换顺序 + 实跑 `PROBE8_ROUTINE_DELETE_BEFORE_CREATE`。

## 现象与现场证据
- 探针输出：`{"deletedIds":["sched-old","sched-old"],"syncError":"schedule backend temporarily unavailable","persistedScheduleId":"sched-old"}`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/routine-coordinator.ts:389` 先删 `matched`，395 行才调 `createScheduleForSession`；失败后既丢旧日程又保留悬垂 `scheduleId`，且 443 行孤儿清理循环未判 `!deletedRowIds.has(rid)` 导致二次删除。

## 复现
1. 为启用例程 `r1` 绑定正常日程 `sched-old`。
2. 修改 `r1.prompt` 使 `routineScheduleMatchesSpec` 为 `false`。
3. 触发 `syncRoutineSchedules()` 并让 `schedule.create()` 抛错 → 旧日程被删两次、新日程不存在且 `r1.scheduleId` 悬垂。

## 修复方案（候选，未选定）
- 方案 A（推荐）：先调 `createScheduleForSession`，成功后再删 `matched`，并在 443 行补 `&& !deletedRowIds.has(rid)`。（代价：极短重叠窗即可消除故障断流。）
- 方案 B：同会话同类型时调 `schedSvc.edit({ action: 'update', patch })` 原地更新。（代价：零删除且保留历史，需确认上游 patch 字段。）

## 修好定义
- 值域：`runSyncRoutineSchedules()` 先创建新日程成功后再删除旧日程，创建失败时保留旧日程不留悬垂 `scheduleId` 且不重复删两次（`tests/host/round4-r8-routine-coordinator.spec.ts` BUG-994）。
- 表示：create-then-delete 原子替换语义。
- 时序：仅在新日程 `scheduleId` 已拿到后清理旧 ID。
- 相反证据：既有 `round4-r8-routine-coordinator.spec.ts` 全绿。
