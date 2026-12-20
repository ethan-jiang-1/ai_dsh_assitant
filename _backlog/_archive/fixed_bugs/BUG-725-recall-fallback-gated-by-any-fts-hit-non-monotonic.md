---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-725：fallback 门控 `queryHasCjk || hits.length === 0`：一条无关 FTS 命中就压掉拉丁查询的 fallback（召回非单调）

> 严重级别：P1（同一查询在 FTS 少一条命中时反而召回更多：一条无关命中会把本可命中的 matter 标题/内容挡掉；「双通道无损召回」合同不成立）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 7/7 绿 · 相关 recall/snapshot suite 61/61 绿 ｜ 去向：none

## 抓法

合同定向探索（蜕变/单调性）：同一份数据同一拉丁 query，只改变 FTS 是否返回一条无关命中，比较 session_recall 的 hitCount 与 matter 命中。

## 现象与现场证据

- 读码 `src/host/verify-tool.ts:588-593`：`if (hits.length < maxLimit && query.trim() !== '' && (queryHasCjk(query) || hits.length === 0) && !isSignalAborted(exec.signal))` → 拉丁查询只要 FTS 有任意 ≥1 条命中（哪怕无关），fallback 整个不跑。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-fallback-gaps.ts`：
  ```
  [latin] one-fts-hit: hitCount=1 matterHit=false text="- session=decoy-fts (preset=cabinet-general, seq=1) [topic]:\n  Acquisition decoy snippet"
  [latin] zero-fts-hit: hitCount=1 matterHit=true text="- session=sess-matter-latin (preset=cabinet-general, seq=1) [matter | title=\"Acquisition Playbook\" | status=active | matterId=mtr-latin-1]:\n  本季经营复盘与渠道梳理。"
  ```
  → 有 1 条无关 FTS 命中时，matter「Acquisition Playbook」反而搜不到；0 条命中时能搜到。
- 说明 fallback 里还包含 matter 标题匹配通道（`matterTitleMatches`），该通道对拉丁查询同样有效，却被门控挡掉。

## 根因（读码确认）

- 门控假设「拉丁查询 FTS 已够」，但 FTS 只索引消息内容，不含 matter 标题（matter.title）；`matterTitleMatches` 是 v0.5.0 新富化能力，只有 fallback 能发现。
- 门控以 `hits.length===0` 作为唯一「该补召回」信号，不是以「结果数不足 maxLimit」为准。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-fallback-gaps.ts`（`[latin]` 两段）。
2. 或最小化：stub searchSessions 返回 1 条无关命中；listSessions/filterEvents 含 matter「Acquisition Playbook」；query 'Acquisition' → matter 不出现。

## 修复方案（候选，未选定）

- 方案 A：`hits.length < maxLimit` 即跑 fallback（去掉 queryHasCjk/0 命中门）（代价：拉丁查询成本上升，可配候选窗）。
- 方案 B：把「matter 标题匹配」拆成独立恒跑补充通道（代价：多一次标题扫描）。
- 方案 C：FTS 索引进 matter 标题（代价：改 upstream 索引，vendor 只读不可行 → 本仓只能做 A/B）。

## 修好定义

- 值域：拉丁查询 0 / ≥1 条无关 FTS 命中；CJK 仍走 content scan；hits==maxLimit 不触发 fallback（`tests/host/round2-r4-recall-fallback.spec.ts` 的 `it('BUG-725 …')`）。
- 表示：不适用。
- 时序：不适用。
- 相反证据：既有 CJK fallback 断言不变；`contentScan = queryHasCjk(query) || hits.length === 0` 只决定是否扫内容，标题通道恒跑。

## 修复落地（2026-12-21）

- 变更：`verify-tool.ts` 去掉 `queryHasCjk || hits.length===0` 门；`hits < maxLimit` 即跑 fallback，新增 `contentScan` 标志（拉丁且有 FTS 命中只跑便宜的标题通道，CJK 或 0 命中才扫内容）。
- 回归：`tests/host/round2-r4-recall-fallback.spec.ts` → `it('BUG-725 a single unrelated FTS hit no longer suppresses the title channel for Latin queries')`。
