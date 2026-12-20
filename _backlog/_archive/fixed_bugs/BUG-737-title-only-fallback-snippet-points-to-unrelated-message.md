---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-737：仅标题命中的 fallback 把「最后一条 user/assistant 消息」当 snippet，seq 指向无关消息

> 严重级别：P2（matter 标题命中但正文无匹配时，`chosenDoc = bestDoc ?? fallbackDoc` 取的是循环里最后一条 user/assistant 消息，snippet 与 query 无关、seq 也指错）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 7/7 绿 · 相关 recall/snapshot suite 61/61 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `lexicalFallbackSessionSearch` 的 `fallbackDoc` 赋值与 `chosenDoc` 选择；在零 FTS 命中、matter 标题匹配的探针里看返回的 snippet/seq。

## 现象与现场证据

- 读码 `src/host/verify-tool.ts:244-268`：循环里 `if (doc.type === 'assistant/message' || doc.type === 'user/message') fallbackDoc = doc`；`const chosenDoc = bestDoc ?? fallbackDoc`；`seq: chosenDoc !== undefined ? chosenDoc.seq : 0`。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-fallback-gaps.ts` 的 `[latin] zero-fts-hit`：
  ```
  - session=sess-matter-latin (preset=cabinet-general, seq=1) [matter | title="Acquisition Playbook" | status=active | matterId=mtr-latin-1]:
    本季经营复盘与渠道梳理。
  ```
  snippet 不含「Acquisition」，seq=1 指向的是最后一条无关消息（matter 标题命中本应是 `seq:0` / title-only 标记）。

## 根因（读码确认）

- 标题-only 命中（`titleScore>0`、`bestDocScore=0`）也走 `chosenDoc = fallbackDoc`；fallbackDoc 的语义只是「给个 excerpt」，但没标 title-only。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-fallback-gaps.ts`（`zero-fts-hit` 段）
2. 或：matter 标题 "Acquisition Playbook"、文档只有「本季经营复盘…」→ query 'Acquisition' → snippet 是后者。

## 修复方案（候选，未选定）

- 方案 A：标题-only 时 snippet=标题、seq=0 并标 `match=title`（代价：输出格式变）。
- 方案 B：不设 fallbackDoc（snippet 为空）（代价：可读性下降）。
- 方案 C：把 fallbackDoc 换成「最近一条 user 消息」并标注无关（代价：仍误导）。

## 修好定义

- 值域：仅标题命中 / 内容命中 / 无命中（`tests/host/round2-r4-recall-fallback.spec.ts` 的 `it('BUG-737 …')`）。
- 表示：不适用。
- 时序：不适用。
- 相反证据：既有 session_recall 元数据富化测试仍绿（内容命中时 snippet 仍来自 bestDoc）。

## 修复落地（2026-12-21）

- 变更：`verify-tool.ts` 删除 `fallbackDoc` 兜底：bestDoc 为空时 snippet=knownTitle、seq=0（标题-only 命中不再借无关消息）。
- 回归：`tests/host/round2-r4-recall-fallback.spec.ts` → `it('BUG-737 a title-only hit reports the title as its snippet with seq 0 (no unrelated message)')`。
