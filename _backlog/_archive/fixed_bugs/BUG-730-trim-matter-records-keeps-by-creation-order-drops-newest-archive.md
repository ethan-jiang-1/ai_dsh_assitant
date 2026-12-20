---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-730：trimMatterRecords 按数组（创建）顺序而不是 updatedAt 保留 → 刚归档的旧事项被裁掉、40 天前归档的还留着

> 严重级别：P1（数据丢失：>1000 时「最近刚归档」的事项（created 最早、index 0）被裁掉，而更旧归档还留着；用户会看到刚归档的事项从「已归档」消失）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 3/3 绿 · 相关 core/host suite 44/44 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `trimMatterRecords`（倒序数 archivedBudget，按数组位置保留）与 `upsertMatter`（原位替换 → 数组顺序=创建序），构造「index 0 刚归档(updatedAt now)、其余 40 天前归档」的 1001 条列表实跑。

## 现象与现场证据

- 读码 `src/core/roster/matters.ts:147-164`：`for (let i = matters.length - 1; i >= 0; i--) { … }` 按数组位置保留；`upsertMatter` 用 `map` 原位替换（:173-177）→ 重开/重归档不会移到末尾；v0.5.0 把 MAX_MATTERS 200→1000 并在 `commitMatter` 也 trim（`service.ts:535`）。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe5-trim.log`：
  ```
  A: kept freshly-archived index0? false len 1000
  A: kept 40d-old index1? true
  A: dropped ids [ 'mtr-0000' ]
  C: reloaded len 1000 fresh kept? false
  ```
- 归档列表 UI 按 updatedAt 倒序（`action-board.tsx` 的 combinedArchived），所以用户会看到「最新归档」凭空消失。

## 根因（读码确认）

- 裁剪以数组下标（≈创建顺序）当新旧顺序；归档/恢复不改变数组位置。
- 没有按 updatedAt 排序后再裁，也没有独立 archivedAt。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe5-trim.ts`
2. 或最小化：1001 条 archived，把 index 0 的 updatedAt 设为 now、其余为 40 天前 → `trimMatterRecords(list)` → `mtr-0000` 不在结果里，`mtr-0001` 在。

## 修复方案（候选，未选定）

- 方案 A：按 `updatedAt` 排序后再裁（保留最新 updatedAt 的 1000 条）（代价：每次 trim O(n log n)）。
- 方案 B：archive/reopen 时把记录 move 到数组末尾（代价：需改 upsertMatter 的语义）。
- 方案 C：加 `archivedAt` 排序键，只对 archived 排序裁剪（代价：数据结构变更）。

## 修好定义

- 值域：updatedAt 有效 / 相同 / 非法（Date.parse NaN→按 0 最旧）/ 缺失；`matters.length <= maxMatters` 原样返回（`tests/core/round2-r2-matter-trim-window.spec.ts` 的 `it('BUG-730 …')`）。
- 表示：不适用（时间戳按 Date.parse 数值同判）。
- 时序：重开 + 重归档让旧 index 的 updatedAt 变最新 → 被保留；输出保持原数组相对顺序；`saveMatters`/`loadMatters` 往返同判。
- 相反证据：现有 `tests/core/roster-and-rotation.spec.ts:1252-1271` 只断言长度 1000（仍绿）；`trimMatterRecords` 的 active 永不裁语义保留。

## 修复落地（2026-12-21）

- 变更：`core/roster/matters.ts` 的 `trimMatterRecords` 改为按 `updatedAt` 数值降序挑 archived（并列时较新 index 优先），再按原数组相对顺序过滤；active 永不裁。
- 回归：`tests/core/round2-r2-matter-trim-window.spec.ts` → `it('BUG-730 trimMatterRecords keeps the newest archived by updatedAt, not by creation order')`（修前探针见本卡「抓法」）。
