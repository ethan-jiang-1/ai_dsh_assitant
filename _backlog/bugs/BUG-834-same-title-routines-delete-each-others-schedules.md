---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-834：同名例行事务在下一次 sync 会互相删除对方的原生 schedule，两个都已启用却只剩一个/全被删

> 严重级别：P1（UI 可正常创建两条同名 routine；下次 syncRoutineSchedules 会按 title 命中并删除 schedule，routines.json 却仍 enabled:true + 旧 scheduleId，定时任务静默停摆）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
