---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-816：`trimDispatchRecords` 在 open 记录 >50 时上限完全失效（60 条 interrupted 原样保留）

> 严重级别：P2（dispatches.json 无上限增长；interrupted 只有用户手动 dismiss 才消失；trim 的 maxRecords 承诺失效，terminal 记录被全挤掉）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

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

## 修好定义

- **值域**：60 条 interrupted / running / waiting_approval / queued 各自 `trimDispatchRecords(…, 50)` → 50；`maxRecords` 0 → `[]`、1 → 1；60 interrupted + 5 done → 50 且 5 条 done 仍保留（terminal 重新有预算）。→ `tests/core/round4-r6-roster-dispatches.spec.ts` 的 `BUG-816 值域: trimDispatchRecords honours maxRecords when open records exceed the cap`。
- **表示**：在途（queued/running/waiting_approval）优先于 interrupted/terminal，但一切状态都受硬顶约束；旧 BUG-295「1 条 active + 60 条 terminal 保留 active」仍成立。→ 同文件 `BUG-816 表示: in-flight records outrank interrupted/terminal rows under the cap`。
- **时序**：60 条 interrupted 经 `saveDispatchRecords` → 盘上 50 条 → `loadDispatchRecords` 50 条（重启不再继续涨）。→ 同文件 `BUG-816 时序: save → load round-trip of 60 interrupted records stays at the cap`。
- **相反证据**：`tests/core/roster-and-rotation.spec.ts` 的 `BUG-295, BUG-300, BUG-359: preserves active dispatches/matters on trim…` 继续绿（active dispatch 在 60 条 terminal 后仍存活）；`tests/host/matter-rehydrate.spec.ts`、`coordinator-failure-matrix.spec.ts` 等 dispatch 消费方 suite 绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/dispatches.ts` 的 `trimDispatchRecords` 改为「在途（queued/running/waiting_approval）按索引保留、超过 maxRecords 时只留最新 maxRecords 条在途；剩余预算从最新到最旧依次给其它状态（interrupted/done/error 一起按新近度竞争）」，任何状态都不再突破 maxRecords；`maxRecords <= 0` 返回 `[]`。
- 回归：`tests/core/round4-r6-roster-dispatches.spec.ts` 的 3 个 `BUG-816 …` it（修前全红 → 修后绿）。修前 5 文件 24 红 / 7 绿（`runtime/tmp/scratch/round4/roster/r6-prefix-red.txt`），修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
