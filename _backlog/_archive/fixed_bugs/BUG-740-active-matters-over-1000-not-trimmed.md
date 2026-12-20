---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-740：activeCount > 1000 时 trimMatterRecords 完全无上限（archivedBudget=0，active 全留）

> 严重级别：P2（`MAX_MATTERS` 声称 1000 上限，但 active 记录不受限：`archivedBudget = Math.max(0, max - activeCount)` 后 active 分支无条件 kept，1005 条 active 仍 1005 条）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 3/3 绿 · 相关 core/host suite 44/44 绿 ｜ 去向：none

## 抓法

值域探针：构造 1005 条 status='active' 的 matter，调 `trimMatterRecords` 看长度。

## 现象与现场证据

- 读码 `src/core/roster/matters.ts:147-164`：`const activeCount = matters.filter(m => m.status !== 'archived').length; let archivedBudget = Math.max(0, maxMatters - activeCount);` 之后 `if (m.status !== 'archived') { kept.push(m) }` 无条件。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe5-trim.log`：`B: active-only 1005 input -> len 1005 >1000? true`。
- 现有测试 `tests/core/roster-and-rotation.spec.ts:1252-1271` 只用 1005 条 archived 验证长度 1000。

## 根因（读码确认）

- 裁剪只对 archived 设预算，active 永不裁；没有「active 超限」的处理分支或显式文档。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe5-trim.ts`（B 段）
2. 或：`trimMatterRecords(Array.from({length:1005}, mk active)).length === 1005`。

## 修复方案（候选，未选定）

- 方案 A：active 也设上限（拒绝新建 / 最旧 active 转归档并提示）。
- 方案 B：显式文档化「MAX 仅归档预算」，并在超限时 warn。
- 方案 C：把上限改为只约束存储总量，超出时拒绝新建并回 409。

## 修好定义

- 值域：active 999 / 1000 / 1001 → `openMatter` 在 1000 时 409（不新建 session/workspace）；同标题复用（continue）与 archived 续接不受限（`tests/host/round2-r2-open-matter-cap.spec.ts` 的 `it('BUG-740 …')`）。
- 表示：不适用。
- 时序：归档一件后可再开；并发 openMatter 不越过上限（lock 内检查）。
- 相反证据：`trimMatterRecords` 对 active 永不裁（不丢在办数据）保留；`MAX_MATTERS` 单源导出。

## 修复落地（2026-12-21）

- 变更：`core/roster/matters.ts` 导出 `MAX_MATTERS`；`matter-coordinator.ts` 的 `runOpenMatter` 在新建分支前检查 activeCount >= MAX_MATTERS → `CabinetDomainError(409)`（同标题复用 / archived 续接不受限）。
- 回归：`tests/host/round2-r2-open-matter-cap.spec.ts` → `it('BUG-740 openMatter refuses a new active matter beyond MAX_MATTERS')`（修前探针见本卡「抓法」）。
