---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-739：isMatterWithinContinuationWindow 不拒未来 updatedAt（负年龄永远在窗内）

> 严重级别：P2（`nowMs - updatedMs <= WINDOW` 没有下界：updatedAt 在未来（时钟回拨/手改/写坏）时差值为负，恒判「30 天内可续接」）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：排查中

## 抓法

值域探针：给 `isMatterWithinContinuationWindow` 传 `updatedAt = now + 10d / +365d`，观察返回值；同函数对非法日期是 fail-closed 的。

## 现象与现场证据

- 读码 `src/core/roster/matters.ts:33-41`：`const updatedMs = Date.parse(matter.updatedAt); return Number.isFinite(updatedMs) && nowMs - updatedMs <= MATTER_ARCHIVE_WINDOW_MS`。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-core.ts` 第 4 段：`future 10d: true`；`runtime/tmp/scratch/round2/archive-host/probe5-trim.log`：`D: future-dated archived considered within window? true`。
- 现有测试 `tests/core/roster-and-rotation.spec.ts:1273-1279` 只覆盖 ±1ms 与非法日期，无未来时间。

## 根因（读码确认）

- 只有上界没有下界；未来时间被当作「刚刚归档」。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-core.ts`（第 4 段）
2. 或：`isMatterWithinContinuationWindow({status:'archived', updatedAt: new Date(Date.now()+86400000).toISOString()}, Date.now()) === true`。

## 修复方案（候选，未选定）

- 方案 A：加 `nowMs >= updatedMs`（或 clamp 到 window）。
- 方案 B：改为 `Math.abs(nowMs - updatedMs) <= WINDOW`（代价：语义略变）。
- 方案 C：读取时把未来 updatedAt 归一为 now 并 warn。
