---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-736：limit=20 时自会话过滤后最多 19 条（`Math.min(maxLimit+1, 20)` 吃掉补偿位）

> 严重级别：P2（`session_recall limit` 说明为 1..20，但 limit=20 时因请求 `min(21,20)=20` 再滤掉自己，最多只剩 19 条）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 7/7 绿 · 相关 recall/snapshot suite 61/61 绿 ｜ 去向：none

## 抓法

值域/边界探针：对 `limit` 取 5/19/20 实跑 session_recall（stub searchSessions 记录入参 limit 并返回 20 条含自己），看 hitCount。

## 现象与现场证据

- 读码 `src/host/verify-tool.ts:579-584`：`maxLimit = Math.min(Math.max(limit ?? 5, 1), 20)`；`engine.searchSessions({query, limit: Math.min(maxLimit + 1, 20)})`；`hits = page.items.filter(id !== sid).slice(0, maxLimit)`。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-limit.ts`：
  ```
  limit=5 -> searchSessions limit=6 hitCount=5 selfReturned=false
  limit=19 -> searchSessions limit=20 hitCount=19 selfReturned=false
  limit=20 -> searchSessions limit=20 hitCount=19 selfReturned=false
  ```
  上游 sqlite `maxLimit` 默认 100（`session-query-sqlite/src/index.ts:81`），本可请求 21。

## 根因（读码确认）

- `+1` 补偿位被 `Math.min(..., 20)` 的硬上限夹掉；limit=20 时无余量补足。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-limit.ts`
2. 或最小化：searchSessions 返回 20 条（含调用者自己）→ `session_recall({limit:20})` → hitCount 19。

## 修复方案（候选，未选定）

- 方案 A：请求 `maxLimit+1`（≤21）再过滤后 slice（代价：上游若限制 20 需确认，实测 maxLimit 默认 100）。
- 方案 B：用 nextCursor 翻页补足。
- 方案 C：sessionFilters 按 id 排除 sid（代价：需 sessionQuery 支持）。

## 修好定义

- 值域：limit 1 / 5 / 19 / 20 → 上游 `searchSessions` 收到 `limit+1`（≤21），自过滤后能满额（`tests/host/round2-r4-recall-fallback.spec.ts` 的 `it('BUG-736 …')`）。
- 表示：不适用。
- 时序：不适用。
- 相反证据：既有 `limit` 语义（maxLimit = min(max(limit,1),20)）保留。

## 修复落地（2026-12-21）

- 变更：`verify-tool.ts` 的 `searchSessions` 请求改为 `limit: maxLimit + 1`（≤21），自过滤后仍能满额。
- 回归：`tests/host/round2-r4-recall-fallback.spec.ts` → `it('BUG-736 limit=20 returns 20 hits after self-filtering (asks upstream for 21)')`。
