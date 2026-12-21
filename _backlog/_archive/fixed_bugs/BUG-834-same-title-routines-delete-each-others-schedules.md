---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-834：同名例行事务在下一次 sync 会互相删除对方的原生 schedule，两个都已启用却只剩一个/全被删

> 严重级别：P1（UI 可正常创建两条同名 routine；下次 syncRoutineSchedules 会按 title 命中并删除 schedule，routines.json 却仍 enabled:true + 旧 scheduleId，定时任务静默停摆）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

## 抓法

读码 + fake/real ScheduleService 探针：创建两条同名不同 id 的 routine，连续 syncRoutineSchedules。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-routine-duplicate-title.ts
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-routine-duplicate-title-real.ts
```

## 现象与现场证据

```
sync#1 calls=["create:sch-1:...","create:sch-2:..."]
sync#2 calls=["delete:sch-2","delete:sch-1"] rows=[]
sync#3 calls=["create:sch-3...","create:sch-4..."]
sync#4 calls=["delete:sch-4","delete:sch-3"] rows=[]
```

- `host/routine-coordinator.ts:225,230-238,280-297` 的 matched/清理都以 `row.title === \`[Routine] ${r.title}\`` 为等值键；`createRoutine` 只查 id 冲突（`:384-387`），title 可重复。
- `client/panels/routines-panel.tsx:106-107` 只 autoSlug 唯一 id。
- 相反证据：`tests/host/cabinet-routes.spec.ts:1649-1657`（BUG-380 按 title 清理的既有期望）必须保留语义。

## 根因（读码确认）

- 把「同标题」当「同 routine」；existingBySession 的 row 快照删后仍被 claimed → routines.json 指向已删 schedule。

## 复现

1. `probe-routine-duplicate-title.ts` → sync#2 两条 schedule 全删，rows=[]，routines.json 的 scheduleId 原样保留。
2. real harness：两次 createRoutine 同名 → 只剩 1 条 schedule，再 sync 换成另一条并抖动。
3. UI 建两条同名启用 routine → 等 reconcileSeats/syncRoutineSchedules → schedule 只剩 1 或 0。

## 修复方案（候选，未选定）

- 方案 A：认领/清理只用 scheduleId 精确匹配，title 仅作无其他认领时的 legacy 兜底（代价：改三处判定并补负例）。
- 方案 B：createRoutine/parseRoutineSpec 强制 title 唯一 + schedule title 加 routine id 后缀（代价：迁移 + 不能同名）。
- 方案 C：每轮 sync 先全局归属 routineId→rowId 再按 title 唯一认领（代价：逻辑大但最稳）。

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：两条同名但 id 不同、均 enabled 的 schedule routine（同席与跨席）；同名一条 enabled 一条 disabled；routine 无 scheduleId 而原生 schedule 仍存在（legacy 迁移）。`it('BUG-834 same-title routines keep their own native schedules across repeated syncs')` 覆盖双启用、disabled 兄弟与 legacy 唯一标题认领；空 title 不在值域（`parseRoutineSpec` 已拒）。
- **表示**：routine 身份只认 `scheduleId`（精确 `row.id`）；`row.title === \`[Routine] ${title}\`` 仅在「全表没有第二个同名 routine 且该 routine 无 scheduleId」时作 legacy 兜底。同测试断言第二轮 sync 后两个 schedule 原样保留、scheduleId 不被改写。
- **时序**：sync#1 创建两条 → sync#2 不再互删、不抖动；之后 toggle 其中一条 disabled 只删自己那条 schedule。同测试连跑多次 sync 断言行数稳定。
- **相反证据**：`tests/host/cabinet-routes.spec.ts` 的 `BUG-379/380/381: normalizes HH:mm and rolls back failed toggleRoutine, syncs schedules on toggle-disabled, and avoids split-brain on Step-6 archive error`（disabled 席位必须清掉其 routine schedule）；`tests/host/matter-reconcile-and-routine-rmw.spec.ts` 的 `creates one native schedule under concurrent syncs and keeps a single scheduleId`；`tests/host/coordinator-failure-matrix.spec.ts` 的 `RoutineCoordinator: toggleRoutine rolls back on ctx.schedule.create failure and syncRoutineSchedules is single-flight`。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — schedule 认领/清理改以 `scheduleId` 为身份（`idMatch`）；`row.title` 只在「无 `scheduleId` 且全表同名唯一」时作 legacy 兜底（`hasUniqueTitle`）；`deletedRowIds` 阻止已删 row 从快照被再次认领，`claimedRowIdsBySession` 阻止同一 row 被两条 routine 双认领。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-834 same-title routines keep their own native schedules across repeated syncs`。修前红：`expected [ { …(12) } ] to have a length of 2 but got 1`（`runtime/tmp/scratch/round4/r8/pre-fix-red-clean.log`）；修后绿：R8 3 文件 12/12，`Tests 12 passed (12)`（`runtime/tmp/scratch/round4/r8/post-fix-green2.log`）。
- **相邻 suite**：`cabinet-routes` + `cabinet-host-and-roster` + `matter-reconcile-and-routine-rmw` + `coordinator-failure-matrix` 55/55；`inbox-watcher` + `observability` + `round1-s3-taint` + `cabinet-service-contracts` 22/22；`cabinet-routes-real-http` + `skill-and-form-schema-parity` + `cabinet-host-hmr-safety` + `cabinet-bootstrap-order` 13/13；`packages/dsh-smart-assistant/tsconfig.host.json` typecheck ok。
