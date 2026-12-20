---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-739：isMatterWithinContinuationWindow 不拒未来 updatedAt（负年龄永远在窗内）

> 严重级别：P2（`nowMs - updatedMs <= WINDOW` 没有下界：updatedAt 在未来（时钟回拨/手改/写坏）时差值为负，恒判「30 天内可续接」）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 3/3 绿 · 相关 core/host suite 44/44 绿 ｜ 去向：none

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

## 修好定义

- 值域：future（+1ms/+10d/+1y）/ 恰好 30d / 30d+1ms / 非法日期 / active（`tests/core/round2-r2-matter-trim-window.spec.ts` 的 `it('BUG-739 …')`）。
- 表示：不适用。
- 时序：未来 updatedAt 不再被当作「刚刚归档」→ false；恰好 30d 仍 true、30d+1ms false（现有断言保留）。
- 相反证据：`tests/core/roster-and-rotation.spec.ts:1273-1279` 的 ±1ms 与非法日期断言不变。

## 修复落地（2026-12-21）

- 变更：`core/roster/matters.ts` 的 `isMatterWithinContinuationWindow` 加下界 `nowMs >= updatedMs`（future updatedAt 不再算「刚归档」）。
- 回归：`tests/core/round2-r2-matter-trim-window.spec.ts` → `it('BUG-739 isMatterWithinContinuationWindow rejects future updatedAt')`（修前探针见本卡「抓法」）。
