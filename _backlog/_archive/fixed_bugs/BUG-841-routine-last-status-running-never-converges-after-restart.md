---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-841：重启后 `lastStatus: 'running'` 的 routine 永不收敛（dispatch 有 interrupted 兜底，routine 没有）

> 严重级别：P2（routine-coordinator.ts:501-503 唯一写 running 的地方；重启后 getRoutines 原样返回 running，UI 永远「执行中」；dispatch 有 markInterruptedDispatchesOnBoot，routine 没有）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

## 抓法

时序：在 routines.json 放一条 lastStatus:'running'，重启 reconcileSeats + syncRoutineSchedules 后读回。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-stale-running-routine.ts
```

## 现象与现场证据

```
before boot reconcile: ... "lastStatus":"running"
after reconcileSeats+syncRoutineSchedules: lastStatus= "running"
```

- `host/routine-coordinator.ts:501-503`（唯一写 running）；`:97-100`（getRoutines 原样返回）；`core/roster/routines.ts:138-153`（loadRoutines 不回收 running）。
- 对照 `core/roster/dispatches.ts:89-108` 的 boot interrupted 回收（注释「so stale spinners never hang forever」）。
- 相反证据：`tests/host/cabinet-routes.spec.ts:747-750` 只断言同进程 running 持续到 turn/end；无 routine 重启测试。

## 根因（读码确认）

- routine 状态机没有启动时的 stale-running 回收；lastStatus 只是声明式记录。

## 复现

1. `probe-stale-running-routine.ts` → reconcile 后仍 running。
2. 手工：手动试跑中途重启进程 → 卡片永远「执行中」，再试跑才覆盖。

## 修复方案（候选，未选定）

- 方案 A：启动 reconcile 时把 lastStatus==='running' 改 interrupted/error，并写 summary（与 dispatch 对齐）（代价：小）。
- 方案 B：用运行态 PID/lease 判断 running 是否仍活（代价：新状态）。

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：lastStatus running / ok / error / 缺失；重启遗留 running；同进程 active run 的 running。`it('BUG-841 stale running routine converges on sync while an in-process run stays running')` 覆盖遗留 running 收敛为 error 与同进程 running 保持。
- **表示**：`lastStatus` 仍是 `ok|running|error` 三态（不新增类型）；遗留 running 写 `lastStatus: 'error'` + summary「（服务重启中断）」。同测试断言。
- **时序**：boot reconcile → syncRoutineSchedules 时把没有本进程 pending/current run 的 running 判中断；同进程 `runRoutineNow` 写 running 后（pending/current 有值）sync 不误杀。同测试。
- **相反证据**：`tests/host/cabinet-routes.spec.ts` 的 `... BUG-257: running status persists until turn/end settles the routine run`；`tests/host/coordinator-failure-matrix.spec.ts` 的 `... persists running before followup`。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — 新增 `recoverStaleRunningRoutines`（在 `runSyncRoutineSchedules` 读入 routines 后调用）：把 `lastStatus === 'running'` 且不在本进程 `pendingRoutineRunsBySession` / `currentRoutineRunsBySession` 的 routine 置 `error` 并写 summary `…（服务重启中断）`；本进程进行中的 run 不受影响。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-841 stale running routine converges on sync while an in-process run stays running`。修前红：`expected 'running' to be 'error'`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
