---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-978：`brain/snapshot.ts` 的 `clampSection` 按 UTF-16 码元截断，向冻结系统提示注入孤立高代理对

> 严重级别：P1（违背 BUG-167/BUG-881 代理对安全不变量，可能破坏下游 JSON/LLM tokenizer 编码）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Brain/Snapshot）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（42c9d3c4）检出 6 项问题并已全部原地修绿（76/76 + 10/10）｜去向：none

## 抓法
边界探针：在 `SOUL.md` 3,500 字符截断点精确放置 4 字节 emoji `😀`。

## 现象与现场证据
- 输入 `"a".repeat(3475) + "😀" + "b".repeat(50)` 给 `buildFrozenPromptSnapshot` 后：`snapshot lone high surrogates: 1`（`0xD83D` 孤立高代理）。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/brain/snapshot.ts:77-80` 使用 `text.slice(0, Math.max(0, limit - 24))`（UTF-16 码元截断），未检查截断末尾是否落入高代理区间 `0xD800–0xDBFF`。

## 复现
1. 将 `advisors/chief/SOUL.md` 设为 `"a".repeat(3475) + "😀" + "b".repeat(50)`。
2. 调用 `buildFrozenPromptSnapshot`（`maxChars: 14000`）。
3. 检查输出 UTF-16 码元，可见 1 个孤立高代理。

## 修复方案（候选，未选定）
- 方案 A（推荐）：若截断点前一码元处于 `0xD800–0xDBFF` 则回退 1 码元（O(1) 且与 `dream/policy.ts` UTF-16 预算一致）。（代价：极小改动，零性能损失。）
- 方案 B：复用 `Array.from` 码点切片或 `Intl.Segmenter` 字形簇切片。（代价：同时避免切断 ZWJ 序列，开销略高。）
## 修好定义
- 值域：截断点恰落 `0xD800-0xDBFF` 高代理时回退 1 码元（`tests/core/brain-and-verify.spec.ts` BUG-978）。
- 表示：4 字节 emoji 跨 `SOUL.md` 3,500 字符上限时不产生孤立高代理。
- 时序：不适用（纯函数切片）。
- 相反证据：对齐 BUG-167 / BUG-881 代理对安全不变量。
