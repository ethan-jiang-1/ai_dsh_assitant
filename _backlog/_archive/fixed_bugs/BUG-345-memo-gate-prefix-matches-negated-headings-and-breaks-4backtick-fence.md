---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-345：`checkDecisionMemo` 前缀匹配将否定章节误判为达标，且 4 反引号代码块提前闭合导致示例 TODO 误报

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `sectionsOfHeading` 采用 `part === alias || part.startsWith(alias)` 前缀匹配，像 `## 事实核查完全失败`、`## 假设不可用`、`## 选项已过期`、`## 建议不要采纳任何方案`、`## 未决为零` 这类否定或无关章节会被全部判定为命中了 5 大必需节（`sectionsFound` 5/5 通过）。
2. `checkDecisionMemo` 与 `links.ts` 一样按 `^(?:```|~~~)` 简单切换 `inFence`，遇到 4 反引号教学块内嵌 3 反引号代码块时，内层闭合会导致代码块里的 `- [TODO] fence example` 误触占位符拒绝。
3. 第 128 行按 `'\n'` 切行而非 `/\r?\n/`，CRLF 文本行尾残留 `\r`。

## 复现线索

1. 源码位置：[memo-gate.ts](../../../packages/cabinet-core/src/verify/memo-gate.ts#L84-L173)。
2. `tsx` 直接实测 `checkDecisionMemo`：
   - `[CORE4] memoGate: {"kind":"ok","value":{"sectionsFound":["Facts","Assumptions","Options","Recommendation","Open questions"],"headings":["备忘录","事实核查完全失败","假设不可用","选项已过期","建议不要采纳任何方案","未决为零"],"placeholders":[{"line":14,"text":"- [TODO] fence example","match":"TODO"}],"backfills":[]}}`

## 修复方案（候选，未选定）

- 用精确别名词表或显式后缀边界代替宽泛的 `startsWith(alias)`，避免否定语义标题伪造结构完整性。
- 统一复用支持变长围栏（``>=开围栏长度``）与 CRLF 的 Markdown 行扫描器。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
