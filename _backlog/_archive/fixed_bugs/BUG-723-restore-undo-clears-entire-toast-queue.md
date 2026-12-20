---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-723：点一个 Undo 的 restore 调无参 clearCabinetToast()，清空整个队列，吞掉另一个待撤销 Toast

> 严重级别：P1（合同「5.5s 可撤销 Toast」：连续归档两件后点第一个 Undo，会把第二个的 Undo Toast 一起清掉，第二次撤销机会消失）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 34/34 绿（3 文件）· typecheck/lint 绿 ｜ 去向：none

## 抓法

合同定向探索 + happy-dom toast 探针：连续归档两件（Toast 队列两条），点第一条 Undo，检查队列里第二条是否还在。

## 现象与现场证据

- 读码 `src/client/contract/cards.tsx:378-394` 的 `restoreArchivedMatter` 与 :397-415 的 `restoreArchivedTopic` 开头都 `clearCabinetToast()`（无参 = 清空整个 `toastQueue`，`primitives.tsx:727-729`）；`src/client/board/action-board.tsx:329` 的 `unarchiveAndOpen` 同样无参调用。
- 实跑 `runtime/tmp/scratch/round2/client-board/toast-queue.spec.tsx`：
  ```
  visible before click = "Archived \"One\"Undo"
  visible after undo One = "Reopened \"One\""
  queue has Two? = false
  ```
- 合同（`docs/contracts/product.md` P1）：「`已交卷` ≥2 件时提供 `全部归档`（并行执行、部分失败安全的 `撤销全部`）」与「行内悬停快捷归档与 5.5s 可撤销 Toast」——两次独立归档的 Undo 应各自可用。

## 根因（读码确认）

- `clearCabinetToast()` 的无参形态清空全部队列；restore/unarchive 的开头用它来「清掉过期撤销 Toast」，但实际把队列里其他待撤销条目一起清掉。
- `showCabinetToast` 的队列上限是 4 条；native Toast 只显示队首。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round2/client-board/vitest.scratch.config.ts toast-queue`
2. 或手工：连续归档 Two、One 两件（每条都有 Undo）→ 点第一条的 Undo → 第二条 Toast 消失。

## 修复方案（候选，未选定）

- 方案 A：restore/unarchive 不调无参 clear；只在确有「过期撤销 Toast」时按 seq 精准清（代价：需要拿到对应 seq）。
- 方案 B：`clearCabinetToast(seq?)` 之外提供 `clearCabinetToastByText(prefix)` 精准清除（代价：多一个 API）。
- 方案 C：把 Undo 绑定到具体 seq，点击时只清自己那条（代价：Toast action 回调需要带 seq）。

## 修好定义

- 值域：两条 Undo Toast 队列（两次归档）/ 单条（`tests/client/round2-r5-archive-undo.spec.ts` 的 `it('BUG-723 …')`）。
- 表示：不适用。
- 时序：点第一条 Undo 后自身 toast 清除，另一条仍在（不再被无参 `clearCabinetToast()` 清空）。
- 相反证据：既有 toast 行为（action 点击由 overlay 只清自身 seq）保留。

## 修复落地（2026-12-21）

- 变更：`cards.tsx` 的 restoreArchivedMatter / restoreArchivedTopic 与 `action-board.tsx` 的 unarchiveAndOpen 删除无参 `clearCabinetToast()`（不再清空整个 toast 队列）。
- 回归：`tests/client/round2-r5-archive-undo.spec.ts` → `it('BUG-723 undoing one archive keeps another queued Undo toast')`。
