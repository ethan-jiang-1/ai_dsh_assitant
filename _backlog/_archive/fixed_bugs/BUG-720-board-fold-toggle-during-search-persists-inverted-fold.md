---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-720：搜索自动展开时点折叠开关是 no-op 却翻转并持久化 fold，清空搜索后不恢复原折叠态

> 严重级别：P1（违反合同「联合搜索自动展开并在清空后恢复原折叠态」：搜索中点一下折叠头，视觉无反应，却把 fold 写反，清空搜索后列表仍展开）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 4/4 绿 · 既有 board suite 30/30 绿 · typecheck/lint 绿 ｜ 去向：none

## 抓法

合同定向探索 + happy-dom 组件探针：预置 `localStorage` 三视角折叠（false），打开搜索使其自动展开，点「手头的事」折叠头，再清空搜索，检查 DOM 与 localStorage。

## 现象与现场证据

- 读码 `src/client/board/action-board.tsx:194-200`：`toggleFold` 无条件 `setFolds(prev => ({...prev, [key]: !prev[key]}))` 并 `writeBoardFolds(next)`；:311 `mattersOpen = searching ? (activeMatterCount > 0) : folds.matters` —— searching 期间强制展开，fold 状态被无视。
- 实跑 `runtime/tmp/scratch/round2/client-board/fold-search.spec.tsx`：
  ```
  after toggle during search: body present = true aria-expanded = true
  stored folds after toggle = {"matters":true,"topics":false,"roles":false}
  after clear: body present = true
  ```
  → 搜索中点折叠头无视觉变化，但持久化 fold 已从 false 翻成 true；清空搜索后不再恢复折叠。
- 初始折叠态（localStorage `{"matters":false,…}`）时 `#dsha-board-matters-body` 为 null；清空后却变为非 null。

## 根因（读码确认）

- 折叠头的 `aria-expanded`/`onClick` 与 `mattersOpen`（searching 覆盖）不是同一事实源：按钮仍可点、会写盘，但搜索分支忽略 fold。
- 没有「搜索前 fold 快照」，也没有在 searching 时禁写/禁点。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round2/client-board/vitest.scratch.config.ts fold-search`
2. 或手工：折叠 Matters → 搜索 "Budget"（自动展开）→ 点「手头的事」折叠头（无变化）→ 清空搜索 → Matters 仍展开（localStorage 已变 true）。

## 修复方案（候选，未选定）

- 方案 A：`searching` 时禁用折叠头（`aria-disabled`/不绑定 onClick），不写盘（代价：搜索时不能折叠）。
- 方案 B：搜索时 toggle 不落盘、只改内存 fold；清空搜索恢复搜索前快照（代价：需保存 pre-search snapshot）。
- 方案 C：把 `aria-expanded` 与 toggle 结果统一到同一个 derived state（搜索期间以 searching 为准，toggle 变成 no-op）（代价：交互语义要重述）。

## 修好定义

- 值域：预置 folds false → 搜索（自动展开）→ 点折叠头（no-op、不写盘）→ 清空恢复折叠；无搜索时 toggle 仍正常写盘（`tests/client/round2-r6-board-projection.spec.ts` 的 `it('BUG-720 …')`）。
- 表示：不适用。
- 时序：搜索前 fold=false → 清空后仍 false（原折叠态）；搜索中 toggle 不改持久化。
- 相反证据：既有折叠持久化断言（`action-board-and-native-ux.spec.ts`）仍绿。

## 修复落地（2026-12-21）

- 变更：`action-board.tsx` 的 `toggleFold` 在 `searching` 时直接 return（不再翻转/写盘持久化 fold）；`q/searching` 声明前移到 toggleFold 之前。
- 回归：`tests/client/round2-r6-board-projection.spec.ts` → `it('BUG-720 toggling a fold during search is a no-op and clearing search restores the original fold state')`。
