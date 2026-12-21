---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-837：routines.json 损坏（非法 JSON / 非数组）→ getRoutines() 静默返回 [] → syncRoutineSchedules 删光所有原生 `[Routine]` schedule

> 严重级别：P2（`loadRoutines` 能区分 corrupt，但唯一宿主消费点 getRoutines() 把 kind !== 'ok' 静默降级成 []；随后 sync 的孤儿清理把 `[Routine]` 前缀 schedule 全 delete）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

畸形输入：写坏 routines.json → getRoutines() → syncRoutineSchedules。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-corrupt-routines-prune.ts
```

## 现象与现场证据

```
corrupt-json: getRoutines().length=0
corrupt-json: calls=["edit:delete:sch-1"] remainingRows=0
not-an-array: getRoutines().length=0
not-an-array: calls=["edit:delete:sch-1"] remainingRows=0
```

- `host/routine-coordinator.ts:97-100` 的 getRoutines 吞掉 corrupt；`loadRoutines`（`core/roster/routines.ts:138-153`）有 corrupt 分支。
- 对照 `tests/host/observability.spec.ts:329-340`：conflicts/matters 损坏显示 CORRUPT；无 routines 损坏测试。

## 根因（读码确认）

- corrupt 与 ok:[] 在 getRoutines 层被合并成同一表示；sync 的 claimed 集为空 → 把 `[Routine]` schedule 全删。

## 复现

1. `probe-corrupt-routines-prune.ts` → corrupt-json 分支 calls=["edit:delete:sch-1"]、remainingRows=0。
2. 手工：把 `<cabinetHome>/shared/routines.json` 改成 `{ bad`，重启（reconcileSeats 调 syncRoutineSchedules）→ 原生 schedule 全消失。

## 修复方案（候选，未选定）

- 方案 A：getRoutines 遇 corrupt 时保留上次内存快照/抛错，或 syncRoutineSchedules 在 loadRoutines 非 ok 时跳过 prune 并记 syncError（代价：暴露 ReadResult 给 host）。
- 方案 B：corrupt 时返回可识别错误，诊断/路由显示 CORRUPT 并拒绝 sync（代价：调用方改返回类型）。
- 方案 C：prune 只删本轮确实见到的 orphan，或给 row 写 routineId 标记再按标记核销（代价：迁移旧 row，可顺带解决 BUG-834）。
