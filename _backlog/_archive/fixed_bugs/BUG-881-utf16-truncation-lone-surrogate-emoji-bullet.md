---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-881：记忆提案溯源按 UTF-16 code unit 截断：`sourceQuote` 留存孤立代理项，111 个 emoji 的 bullet 被 220 上限拒绝

> 严重级别：P2（溯源字段截断到半个 emoji（lone surrogate）写入持久账本；按 code point 只有 111 字的 emoji bullet 被 220-UTF-16-unit 上限拒绝）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s8-memory-boundaries.spec.ts 23/23 绿（修前 13 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 边界探针：对 `createMemoryProposal` 喂「218 个 a + 😀 + b」的 sourceQuote 看截断尾；对 `normalizeMemoryBullet` 喂 111×😀 看是否超限。

```
node_modules/.bin/tsx runtime/tmp/scratch/round5/leftovers/probe-core-boundaries.ts
```

## 现象与现场证据

```
C5-lone-surrogate {"sourceQuoteTail":"\"aa\\ud83d…\"","hasLoneSurrogate":true,"length":220}
C5-emoji-bullet-111codepoints {"ok":false,"error":"Memory bullet exceeds 220 characters."}
```

- 源码：`packages/dsh-smart-assistant/src/core/brain/proposals.ts:186` 的 `trimmed.slice(0, max - 1)` 按 UTF-16 unit 切；`:268-269` 的 `quote.slice(0, 60)` / `synthesis.slice(0, 70)`、`:277` 同型；`:82` 的 `cleaned.length > 220` 用 UTF-16 unit 计数。
- 相反证据：`core/brain/recall.ts:201-202` 的既有决定「Code points, not UTF-16 units: never split an emoji or surrogate pair (BUG-167)」；`docs/contracts/data-model.md:12` 的溯源字段（`sourceQuote` / `synthesis`）要求可用的原文。

## 根因（读码确认）

长度与截断全用 JS string 的 UTF-16 code unit 语义，emoji 这类代理对会被从中间切开或双倍计数。

## 复现

1. `createMemoryProposal({... sourceQuote: 'a'.repeat(218) + '😀' + 'b' ...})`。
2. 读 `proposal.sourceQuote`：220 units，末尾是 lone high surrogate（`JSON.stringify` 为 `\ud83d…`）。
3. `normalizeMemoryBullet('😀'.repeat(111))` → `{ok:false, error:'Memory bullet exceeds 220 characters.'}`（其实只有 111 个字符）。

## 修复方案（候选，未选定）

- 方案 A：加一个 `sliceCodePoints(text, max)`（`Array.from` 或 Intl.Segmenter），`:186/:268/:269/:277` 与 `:82` 的计数都用它。代价：emoji-heavy bullet 会被放行（合理），少量性能。
- 方案 B：把 `truncateCodePoints` 工具从 `brain/proposals.ts` 导出并统一复用。代价：跨文件小重构。
- 方案 C：至少把长度校验改成 code point 并守所有 slice。代价：漏一个 slice 仍是半修。

## 修好定义

- 值域：`normalizeMemoryBullet('😀'.repeat(111))` → ok（code point 111 ≤ 220，不再按 UTF-16 双倍计）。`it('BUG-881 值域: 111 个 emoji bullet 被接受')`
- 表示：`sourceQuote` 截断按 code point，220 个字符的 emoji 边界不产生 lone surrogate。`it('BUG-881 表示: sourceQuote 截断不切代理对')`
- 时序：`composeMemoryBullet` / `sanitizeProvenance` 的截断也不切代理对（同型 slice 全改 code point）。`it('BUG-881 时序: compose 截断无孤立代理')`
- 相反证据：`core/brain/recall.ts:201-202` 的 BUG-167「Code points, not UTF-16 units」。
