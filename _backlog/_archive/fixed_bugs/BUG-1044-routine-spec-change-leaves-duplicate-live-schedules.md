---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M7, M9]
---

# BUG-1044：例程规格变更「建新删旧」时删旧失败——新旧两条 `[Routine]` 日程同时 active，例程被触发两次

> 严重级别：P1（BUG-994 的「先建后删」修法在删旧失败时留下两条同名 active 日程，每次到点发两条 reminder → 两次专席唤醒/重复工作；错误只在 `syncRoutineSchedules()` 返回值里，`reconcileSeats` 等调用方丢弃）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
同 BUG-1032 的失败注入，改为改 `routines.json` 的 schedule 规格后 `syncRoutineSchedules()`，看 `schedule.list` 行数。

## 现象与现场证据
```
B syncErrors = [["rtn-probe-a","Failed to delete replaced schedule schedule-0d6078b4-..."]]
schedules after spec change = schedule-0d6078b4-...|[Routine] 探针例程A|active, schedule-501d7dbd-...|[Routine] 探针例程A|active
persisted scheduleId = schedule-501d7dbd-...
B: duplicate live routine schedules = 2
```

## 根因（读码确认）
`host/routine-coordinator.ts:398-414`：BUG-994 的修法把顺序改成「先 create 新 schedule，再 delete 旧」；删旧失败时旧行仍是 active，新行也已 active；只把错误记入 `failedOldDeletes` → `:460-474` 的 prune 循环再删一次仍失败 → `syncErrors.set(routineId, ...)`。`dirty=true` 照常 `saveRoutines` 写新 scheduleId。`syncRoutineSchedules` 的返回值只在 `toggleRoutine`/`createRoutine` 被读，`reconcileSeats` 等路径只 log，错误很快消失。两条 active 日程都会触发。

## 复现
1. 先创建 enabled schedule 例程（BUG-1032 的 A 段），恢复 `schedule.edit`。
2. 直接改 `routines.json` 的 `schedule`（daily 09:00 → 10:00，等价于 UI 未来保存改动）。
3. 注入 delete 失败 → `await roster.syncRoutineSchedules()`。
4. `ctx.schedule.list` 里出现 2 条同名 `[Routine]` active 行。

## 修复方案（候选，未选定）
- 方案 A（推荐）：删旧失败时不落盘新 `scheduleId`（或把 routine 标成 `syncError` 并在 UI 显式可见），并在后续 sync 用 `scheduleId` 精确清理旧行。代价：小；需保证新旧二选一。
- 方案 B：删旧前先 `edit({action:'update', patch:{active:false}})` 暂停旧行（可逆），再 create + delete；失败至少不会双触发。代价：多一步 IO。
- 方案 C：把 `syncErrors` 持久化进 state（类似 `schedulesError` 的 UI 投影），不只靠返回值。代价：新增投影字段。

## 修好定义
- 值域：替换日程（daily 09:00→10:00）时删旧失败 → 只有 1 条 active（旧行 paused），不再双 active；第二次 sync 仍 1 条 active；恢复后旧行清掉只剩新行。`routine schedule reconciliation invariants > never leaves two active routine schedules when replacing an old schedule and delete fails` 覆盖。
- 表示：先 `setScheduleActive(old,false)` 再 delete；暂停失败回滚删除新行；`failedOldDeletes`/`syncErrors` 记账。
- 时序：替换中删旧失败不会双触发；暂停失败时回滚新行。
- 相反证据：BUG-994 的「先建后删」只防丢旧，未覆盖删旧失败的双 active；无测试要求双 active。
- 升维：替换日程必须按「暂停旧→建新→删旧」可逆顺序，失败可回滚。
- L1重构：`routine-coordinator` 替换路径统一 setActive(false)+delete 的失败回滚状态机。
