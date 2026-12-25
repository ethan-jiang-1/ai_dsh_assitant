---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M4, M9]
---

# BUG-1032：停用例程时底层 `schedule.edit(delete)` 失败被吞——`toggleRoutine` 返回成功并丢掉 `scheduleId`，原生定时例程继续触发

> 严重级别：P1（主人明确点「停用」后得到 `{ok:true, routine:{enabled:false}}`，但 native schedule 仍 active 并继续按点唤醒专席；调用方无错误可报，磁盘也丢了定位它的 `scheduleId`）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
用真实 `ScheduleService` 建例程，注入 `schedule.edit({action:'delete'})` 返回错误，再 `toggleRoutine(id,false)` 看返回与 `schedule.list`。

## 现象与现场证据
`TMPDIR=$PWD/runtime/tmp/scratch/round8/r8-host-runtime pnpm exec tsx --tsconfig tsconfig.test.json runtime/tmp/scratch/round8/r8-host-runtime/probe-routine-delete-failure.ts` 输出：

```
created A scheduleId = schedule-0d6078b4-...
schedules before toggle = schedule-0d6078b4-...|[Routine] 探针例程A|active
toggle(off) result enabled = false scheduleId = undefined error = undefined
schedules after toggle = schedule-0d6078b4-...|[Routine] 探针例程A|active
persisted routine = {"id":"rtn-probe-a",...,"enabled":false}
A: disabled but native schedule still live = true
```

## 根因（读码确认）
`host/routine-coordinator.ts:308-325` 的 `tryDeleteSchedule` 把 `deleteScheduleById` 抛错/返回 `{deleted:false}` 都转成 `false`，不设置 `syncErrors`，调用点（:438-446）也不看返回值。disabled 分支随后 `const {scheduleId:_drop,...rest}=r; next.push(rest); dirty=true`，最终 `saveRoutines` 落盘一条 `enabled:false` 且没有 `scheduleId` 的例程。`toggleRoutine` 的失败回滚判定是 `if (enabled && (errors.has(id) || ...))` —— 只有「启用」才检查错误；停用永远不报错（:529-545）。之后每次 sync 仍会尝试按标题 legacy 匹配再删，但只要后端持续失败就永远静默。

## 复现
1. `roster.createRoutine({...trigger:'schedule', enabled:true})` → 得到 scheduleId。
2. `ctx.schedule.edit` 对 `action==='delete'` 返回 `{code:'E_PROBE_DELETE_FAILED'}`（真实后端瞬时失败等价）。
3. `await roster.toggleRoutine(id, false)` → 不抛错，返回 `enabled:false, scheduleId:undefined`。
4. `await listLiveSchedules(ctx.schedule)` → 该 `[Routine]` 行仍 `active`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`toggleRoutine` 在 `enabled=false` 时也检查删除结果；删除失败则回滚 `enabled:true` 并保留 `scheduleId`，返回 422/409（与启用路径对称）。代价：小；需要把 `tryDeleteSchedule` 的失败信息收集进 `syncErrors`。
- 方案 B：删除失败时不丢弃 `scheduleId`（保留 `enabled:false` + 原 scheduleId 以便重试），并在下一次 sync 里显式把失败暴露到 state（`syncErrors`）。代价：中；UI 需展示该错误。
- 方案 C：把 native schedule 的 active 状态当权威，disable 时用 `edit({action:'update', patch:{active:false}})` 先暂停再删除（可逆、即使删失败也已停）。代价：多一步 IO，但语义最稳。

## 修好定义
- 值域：`schedule.edit(delete)` 失败时 `toggleRoutine(id,false)` 抛 422 并回滚 `enabled/scheduleId`；重试成功后可停用；返回体不再 `enabled:false` 却 `scheduleId:undefined`。`routine schedule reconciliation invariants > rolls back a disable when the native schedule delete fails, then succeeds on retry` 覆盖。
- 表示：`tryDeleteSchedule` 失败进入 `syncErrors`；disabled 分支删失败保留原 routine（含 scheduleId）并 claim 行；`toggleRoutine` 停用路径也检查错误。
- 时序：删除失败→回滚→重试成功的生命周期不再丢 scheduleId 或静默成功。
- 相反证据：旧实现只有启用路径检查 errors；无测试要求停用失败要报成功。
- 升维：删除失败必须成为可见错误并回滚，不能吞。
- L1重构：`routine-coordinator` 停用/启用共用 `syncErrors` + 回滚判定，删除失败保留 scheduleId。
