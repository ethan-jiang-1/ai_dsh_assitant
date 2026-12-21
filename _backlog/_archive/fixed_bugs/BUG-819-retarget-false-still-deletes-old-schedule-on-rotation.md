---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-819：`retargetSchedule` 返回 `retargeted:false` 时仍删除旧日程 → 日程静默丢失

> 严重级别：P2（6 步轮转承诺「无损迁移日程」，但 retargetSchedule 失败时 migrateSessionSchedules 不补建也不报错，step 5 随后把旧日程删掉，新会话无该日程）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

## 抓法

时序轴：fake ports 让 retargetSchedule 返回 `{retargeted:false}`，走 executeSeatRotation。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-retarget-false.ts
```

## 现象与现场证据

```
migratedScheduleCount = 0 created = 0 deleted = ["sch-1"] newSchedulesKept = 0
outcome old->new sess-old -> sess-new
```

- `core/roster/rotation.ts:171-181`：只有 `res.retargeted === true` 才记录，false 时静默 continue（不 fallback createSchedule，也不抛错）；`:348-359` 的 step 5 以 retargetedSet 判，未重定向的旧日程照样 deleteSchedule。
- `host/schedule-helpers.ts:119-130` 的 retargetScheduleToSession 在 schedSvc.edit 返回错误码时就是 `{retargeted:false}`。
- 相反证据：`tests/core/roster-and-rotation.spec.ts:377-433` 只覆盖 retarget=true 与 commit 失败回滚；合同 data-model §三承诺「无损迁移活跃根会话与定时日程」。

## 根因（读码确认）

- retargeted=false 与「日程不存在」不可区分，且被静默 continue；step5 仍按「未重定向=已删」删旧。

## 复现

1. 调 `executeSeatRotation(ports, {manifest: seat(currentSessionId:'sess-old'), seatId, targetDeskDir:'/desk'})`。
2. ports.listSchedules 返回一条 daily；retargetSchedule 返回 `{retargeted:false}`。
3. 观察 migratedScheduleCount=0、createSchedule 未被调、deleteSchedule 收到 sch-1；新会话无日程。
4. 对照：retarget 返回 true → migrated=1、不删。

## 修复方案（候选，未选定）

- 方案 A：retargeted=false 时 fallback 到 toScheduleCreatePayload + createSchedule 并计数（代价：若失败是「日程已不存在」会重建，需 list 复核）。
- 方案 B：retargeted=false 视为错误抛出 → executeSeatRotation 回滚/失败，保留旧日程（代价：坏日程可能卡住轮转）。
- 方案 C：不删未重定向的旧日程（只删已重定向的旧副本）（代价：旧会话残留日程）。

## 修好定义

- **值域**：`retargetSchedule` 返回 `{retargeted:false}` → 回退 `createSchedule(newSessionId, toScheduleCreatePayload(...))` 并计 `migratedScheduleCount=1`；旧日程仅在新副本创建之后才删除。→ `tests/core/round4-r6-roster-rotation.spec.ts` 的 `BUG-819 值域: retargetSchedule:false falls back to createSchedule and keeps the schedule`。
- **时序**：回退建出副本后 manifest commit 失败 → 回滚只删新副本（`sess-new`/`sch-new`），旧日程从未被删，旧会话不被归档。→ 同文件 `BUG-819 时序: a failed manifest commit rolls the fallback copy back and keeps the old schedule`。
- **表示**：`retargeted:true` 仍走原地重定向路径，不创建重复日程、不删旧日程。→ 同文件 `BUG-819 表示: a successful retarget still uses the in-place path without creating a duplicate`。
- **相反证据**：`tests/core/roster-and-rotation.spec.ts` 的 retarget=true 与 commit 失败回滚用例继续绿（原地重定向语义未变）；`executeDeskRelocation` 共用 `migrateSessionSchedules`，同样获得回退。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/rotation.ts` 的 `migrateSessionSchedules`：`retargeted:true` 才 `continue`；`false` 时不再静默 continue，而是落到非 retarget 路径（`toScheduleCreatePayload` + `createSchedule`，计入 `createdNewScheduleIds` / `migratedScheduleCount`），使 step 5 的旧日程删除不会把日程删丢；创建失败会抛出并触发既有回滚。
- 回归：`tests/core/round4-r6-roster-rotation.spec.ts` 的 2 个 `BUG-819` 红测转绿 + 1 个表示用例本来就绿。修前 5 文件 24 红 / 7 绿，修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
