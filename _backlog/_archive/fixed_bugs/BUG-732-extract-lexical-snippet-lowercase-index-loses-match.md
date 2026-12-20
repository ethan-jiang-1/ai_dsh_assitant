---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-732：extractLexicalSnippet 用 toLowerCase() 的下标切原串：大小写展开字符（İ）让片段完全丢掉命中

> 严重级别：P1（`session_recall` CJK fallback 的 snippet 会与命中完全无关：原串含 U+0130 等小写展开字符时 `lower.indexOf` 的下标被拿去 `compact.slice`，窗口整体偏移并切掉关键词）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 7/7 绿 · 相关 recall/snapshot suite 61/61 绿 ｜ 去向：none

## 抓法

合同定向探索 + PBT 邻格（Unicode 表示）：`extractLexicalSnippet` 用 `const lower = compact.toLowerCase(); const idx = lower.indexOf(candidate); Array.from(compact.slice(0, idx))` 计算码点位置；构造含 150 个 `İ`（小写变 2 个码点）的文本实跑。

## 现象与现场证据

- 读码 `src/core/brain/recall.ts:108-130`：`lower.indexOf(candidate)` 的 `matchIdx` 直接用于 `compact.slice(0, matchIdx)` 求 `matchCp`；`toLowerCase()` 可改变长度（U+0130 → `i` + U+0307）。
- 实跑 `runtime/tmp/scratch/round2/session-recall/repro-core.ts`：
  ```
  len text 821 lower len 971
  snippet includes match? false
  snippet: "…后续说明后续说明…"
  ```
  → 240 字窗口落在无关尾部，命中「冷链关税」不在片段内。
- 我的最小复现（`runtime/tmp/scratch/probe-snippet2.ts`）：`'İ'.repeat(100) + 'x'.repeat(300) + '供应链' + 'y'.repeat(300)`、maxChars 240 → `snippet len 242 contains false`。

## 根因（读码确认）

- 在大小写变换后的字符串上取索引，再对原串切片；长度变化即错位。
- 无越界/找不到时的回退；无 U+0130 邻格测试。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/session-recall/repro-core.ts`（第 1 段）
2. 或：`extractLexicalSnippet('İ'.repeat(100)+'x'.repeat(300)+'供应链'+'y'.repeat(300), '供应链', 240)` → 返回值不含「供应链」。

## 修复方案（候选，未选定）

- 方案 A：在原文上用带 `iu` 的正则/逐码点小写化建 offset 映射找位置（代价：实现稍复杂）。
- 方案 B：找不到/越界回退到原文窗口（代价：可能仍不含关键词）。
- 方案 C：改为对 lower 做切片再按码点映射回原文（代价：需处理 expansion 的映射表）。

## 修好定义

- 值域：文本含 U+0130 等小写展开字符 / 普通 ASCII / 无命中 / maxChars 边界（`tests/core/round2-r4-recall-lexical.spec.ts` 的 `it('BUG-732 …')`）。
- 表示：按码点小写并维护 lower→原码点映射；snippet 仍 ≤ maxChars+2 个省略号码点。
- 时序：不适用。
- 相反证据：既有 `tests/core/brain-and-verify.spec.ts` 的 snippet 断言仍绿。

## 修复落地（2026-12-21）

- 变更：`core/brain/recall.ts` 的 `extractLexicalSnippet` 改为逐码点小写并维护 lower→原码点映射，不再把 toLowerCase 下标直接切原串。
- 回归：`tests/core/round2-r4-recall-lexical.spec.ts` → `it('BUG-732 extractLexicalSnippet maps lowercased matches back to original code points')`。
