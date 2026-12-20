---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-737：仅标题命中的 fallback 把「最后一条 user/assistant 消息」当 snippet，seq 指向无关消息

> 严重级别：P2（matter 标题命中但正文无匹配时，`chosenDoc = bestDoc ?? fallbackDoc` 取的是循环里最后一条 user/assistant 消息，snippet 与 query 无关、seq 也指错）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：排查中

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
