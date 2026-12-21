---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-816：`trimDispatchRecords` 在 open 记录 >50 时上限完全失效（60 条 interrupted 原样保留）

> 严重级别：P2（dispatches.json 无上限增长；interrupted 只有用户手动 dismiss 才消失；trim 的 maxRecords 承诺失效，terminal 记录被全挤掉）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

边界值：60 条 interrupted（及 60 interrupted + 5 done）调 `trimDispatchRecords(…, 50)`。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-dispatch-trim.ts
```

## 现象与现场证据

```
input=60 interrupted, trim(…,50) => 60
mixed 65 (60 interrupted + 5 done), trim(…,50) => 60 done kept = 0
maxRecords honored? false
```

- `core/roster/dispatches.ts:59-78`：`terminalKeepBudget = max(0, maxRecords - openCount)`，循环里所有 open 无条件 push；openCount=60>50 时 budget=0，60 条全留、terminal 全丢。
- `host/dispatch-coordinator.ts:214-216` 的 getActiveDispatches 也把 interrupted 计入；每次重启 queued/running/waiting_approval → interrupted。
- 相反证据：没有 trimDispatchRecords 超限用例。

## 根因（读码确认）

- open（含 interrupted）不参与裁剪，且 openCount 超上限时 terminalKeepBudget 归零；没有对 open 的硬顶（matters 侧有 openMatter 硬顶，dispatch 没有）。

## 复现

1. 造 60 条 `status:'interrupted'` 的 DispatchRecord → `trimDispatchRecords(list)` 返回 60。
2. 再加 5 条 done → `trimDispatchRecords(…,50)` 返回 60（done 全丢）。
3. 运行时 persistDispatches 写盘 → 重启 loadDispatchRecords 60 条 → 继续涨。

## 修复方案（候选，未选定）

- 方案 A：对 open 也设上限，按 queuedAt/finishedAt 保留最近 N 条（interrupted 先裁）（代价：可能裁掉在途记录，需 running/waiting 优先）。
- 方案 B：把 interrupted 视为 terminal 参与裁剪（代价：用户可能看不到被裁的告警）。
- 方案 C：给 interrupted 设 TTL/自动 dismiss 或单独上限（代价：新状态策略）。
