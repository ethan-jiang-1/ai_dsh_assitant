---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-841：重启后 `lastStatus: 'running'` 的 routine 永不收敛（dispatch 有 interrupted 兜底，routine 没有）

> 严重级别：P2（routine-coordinator.ts:501-503 唯一写 running 的地方；重启后 getRoutines 原样返回 running，UI 永远「执行中」；dispatch 有 markInterruptedDispatchesOnBoot，routine 没有）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
