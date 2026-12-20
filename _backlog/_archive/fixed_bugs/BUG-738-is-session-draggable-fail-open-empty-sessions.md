---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-738：sessionsById 为空（useSessions 列表 pending）时 isSessionDraggable fail-open，缺失/空白会话也可拖

> 严重级别：P2（`hasSummaries = Object.keys(sessionsById).length > 0` 之前一律放行：列表还没 hydrate 时缺失或 blank 的 sessionId 也会 `draggable=true`，可拖出无效行）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 4/4 绿 · 既有 board suite 30/30 绿 · typecheck/lint 绿 ｜ 去向：none

## 抓法

合同定向探索：对照 DSH 原生 `Rows.tsx:557` 的 `draggable = !row.blank && !row.archived`，检查 `isSessionDraggable` 的空列表分支；用 `{byId:{}}` 实跑。

## 现象与现场证据

- 读码 `src/client/contract/role-projection.ts:276-290`：`const hasSummaries = Object.keys(sessionsById).length > 0; if (hasSummaries && sessionsById[sessionId] == null) return false; if (sessionsById[sessionId]?.blank === true) return false; return true`。
- 实跑 `runtime/tmp/scratch/round2/client-board/role-projection-probes.spec.ts`（前三条）：
  ```
  empty byId, missing sid => true
  empty byId, blank sid => true
  loaded byId, missing sid => false
  ```
- 调用点：`action-board.tsx` 的 row / topic / role 都传同一个 sessionsById；列表 pending 时整板可拖。

## 根因（读码确认）

- 把「没有 summaries」当作「无法判断，放行」；没有读 useSessions 的 phase（SessionListState.phase）。
- blank 判定用 `sessionsById[sessionId]?.blank === true`，缺 summary 时 undefined ≠ true。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round2/client-board/vitest.scratch.config.ts role-projection-probes`
2. 或：`isSessionDraggable('missing', undefined, null, new Set(), {}) === true`；传 `{byId:{}}` 同样 true。

## 修复方案（候选，未选定）

- 方案 A：无 summary 一律 false（fail-closed）。
- 方案 B：读 SessionListState.phase，pending 时全禁拖（代价：要传 phase 进 isSessionDraggable）。
- 方案 C：在调用点先检查 phase 再传 sessionsById（代价：散在 3 处）。

## 修好定义

- 值域：sessionsById 为空 `{}` / 有表但缺该 sid / blank / 正常（`tests/client/round2-r6-board-projection.spec.ts` 的 `it('BUG-738 …')`）。
- 表示：不适用。
- 时序：不适用。
- 相反证据：既有 draggable 门控测试（wait/topic/finance true，run/research false）仍绿。

## 修复落地（2026-12-21）

- 变更：`role-projection.ts` 的 `isSessionDraggable` 改为 fail-closed：无 summary（列表 pending/空）即 false。
- 回归：`tests/client/round2-r6-board-projection.spec.ts` → `it('BUG-738 isSessionDraggable fails closed when the session list has no summary')`。
