---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-837：routines.json 损坏（非法 JSON / 非数组）→ getRoutines() 静默返回 [] → syncRoutineSchedules 删光所有原生 `[Routine]` schedule

> 严重级别：P2（`loadRoutines` 能区分 corrupt，但唯一宿主消费点 getRoutines() 把 kind !== 'ok' 静默降级成 []；随后 sync 的孤儿清理把 `[Routine]` 前缀 schedule 全 delete）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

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

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：routines.json 为非法 JSON、非数组、合法空数组、合法数组含单条无效条目。`it('BUG-837 corrupt routines.json never prunes native routine schedules')` 覆盖非法 JSON 与非数组（同步前后 schedule 数不变、scheduleId 不变）；单条无效仍按 ok 语义处理（不动 schedule）。
- **表示**：`loadRoutines` 的 `corrupt` 不再被 `getRoutines()` 的 `[]` 吞掉后喂给 prune；sync 直接读 `loadRoutines` 结果，非 ok 就跳过整轮 schedule 变更（并让 diagnostics status 显示 routines CORRUPT）。同测试断言 corrupt 后 native schedule 存活、diagnostics 显示 CORRUPT，恢复后按 scheduleId 认领原 schedule。
- **时序**：损坏 → 启动 reconcile/sync → 不删；修复文件后下一轮 sync 按 scheduleId 认领原 schedule 不重建。同测试断言恢复后 scheduleId 不变。
- **相反证据**：`tests/host/observability.spec.ts` 的 `registers /cabinet-diagnostics via optional commands injection, reports live state & disk fallback logs, and stays non-pending without commands`（BUG-318 corrupt ledger 显示 CORRUPT）；`tests/host/coordinator-failure-matrix.spec.ts` 的 `RoutineCoordinator: fails loud on schedule list error ...`（list 失败不得误删/重复）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — `runSyncRoutineSchedules` 直接读 `loadRoutines` 的 `ReadResult`；`kind !== 'ok'` 时告警并提前返回，整轮 schedule 变更（prune/create）都不执行；`packages/dsh-smart-assistant/src/host/diagnostics-command.ts` — status 增 `routines: <n> | CORRUPT (...)` 行。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-837 corrupt routines.json never prunes native routine schedules`。修前红：`corrupt={ broken json: expected false to be true`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
