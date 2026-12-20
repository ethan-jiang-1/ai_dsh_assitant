---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-719：clearMatterPendingQuestion 不守 archived，重置 updatedAt，把 >30 天归档事项的续接窗口重新打开

> 严重级别：P1（30 天自动续接边界被绕过：40 天前归档的事项被 `clearMatterPendingQuestion` 刷新 updatedAt 后，`isMatterWithinContinuationWindow` 再次为真，`cabinet_open_matter` 可自动续接）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

合同定向探索：对照 `matter-coordinator.ts` 里 `markMatterPendingQuestion` 等带 `status === 'archived'` 早退的兄弟函数，发现 `clearMatterPendingQuestion` 缺同一守卫；用真 harness 造 40 天前归档 + `pendingQuestion:true` 的 matter，调用后观察 updatedAt 与窗口判定。

## 现象与现场证据

- 读码 `src/host/matter-coordinator.ts:710-729`：`markMatterPendingQuestion` 有 `if (current === undefined || current.status === 'archived') return`（:710-711），而紧邻的 `clearMatterPendingQuestion`（:724-729）只有 `current === undefined || current.pendingQuestion !== true` 的判断 → 对 archived matter 也会 `host.commitMatter({ ...current, updatedAt: nowIso(), pendingQuestion: false })`。
- 调用点 `src/host/roster-bridge.ts:188`（`user-question-reply`）与 `:249`（`tool/result`）——归档事项的未决问题被回答/迟到 tool/result 都会走到。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-cost-and-window.ts`：
  ```
  [window] before updatedAt= 2026-11-10T22:30:25.671Z
  [window] after updatedAt= 2026-12-20T22:30:25.676Z pendingQuestion= false status= archived
  [window] now within 30d? true
  ```
  → 40 天前归档的 matter 经 clear 后 `isMatterWithinContinuationWindow` 从 false 变 true。
- 对照：`isMatterWithinContinuationWindow` 只看 `updatedAt`（`src/core/roster/matters.ts:33-41`），无独立 `archivedAt`。

## 根因（读码确认）

- `clearMatterPendingQuestion` 缺 archived 早退；归档路径也不清 `pendingQuestion`（`closeAndArchiveMatter` 未清），所以「archived + pendingQuestion:true」是可达状态。
- 续接窗口以 `updatedAt` 为唯一时间源，任何对 archived matter 的写都可能续期（另见 BUG-728）。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-cost-and-window.ts`（`[window]` 段）。
2. 或最小化：commitMatter({status:'archived', updatedAt: 40 天前, pendingQuestion:true}) → `clearMatterPendingQuestion(sessionId)` → 观察 updatedAt=now、`isMatterWithinContinuationWindow`=true。

## 修复方案（候选，未选定）

- 方案 A：`clearMatterPendingQuestion` 加 `current.status === 'archived'` 早退（与 mark 对称）（代价：归档事项的 pendingQuestion 会一直留着，需顺带在 close 时清）。
- 方案 B：归档时清 `pendingQuestion`/`pendingItems`，并让窗口用独立 `archivedAt` 字段而不是 updatedAt（代价：数据结构迁移）。
- 方案 C：所有对 archived matter 的 updatedAt 写统一走 helper，强制保留 archivedAt（代价：需要全量盘点写点）。

## 修好定义

- 值域：`status === 'archived'` 且 `pendingQuestion` true/false；非 archived → 原行为不变（`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-719 …')`）。
- 表示：不适用（无别名；以 `status === 'archived'` 为唯一判据，与 `markMatterPendingQuestion` 对称）。
- 时序：归档后收到 question-reply / 迟到 tool-result 不再改 updatedAt，`isMatterWithinContinuationWindow` 保持 false；unarchive 后 clear 仍工作。
- 相反证据：`markMatterPendingQuestion` 已有 archived 早退（同源合同）；既有 pendingQuestion 清除测试（非 archived）保留。

## 修复落地（2026-12-21）

- 变更：`matter-coordinator.ts` 的 `clearMatterPendingQuestion` 加 `current.status === 'archived'` 早退（与 mark 对称）。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-719 clearMatterPendingQuestion leaves archived matter updatedAt untouched')`（修前探针见本卡「抓法」的 pre-fix 输出）。
