---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-296：`classifyDeliverableText` 不识粗体状态键 `**状态**：已定稿`，`draft` 缺词界误命中 `overdraft` 且 `draft (preview)` 错判为 `review`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（交付合同分类器被粗体 Markdown 语法破坏显式声明匹配，且正文含 `Business Review`、`overdraft` 即降级已定稿报告）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/roster/deliverable-contract.ts`））｜状态：排查中

## 现象与现场证据

1. [deliverable-contract.ts](../../../packages/cabinet-core/src/roster/deliverable-contract.ts#L20-L42) `STATE_LINE_RE` 未允许关键词后面闭合 `**`/`*`（如 `- **状态**：已定稿`）。
2. 第 22 行 `REVIEW_RE` 末尾 `draft` 缺少词边界，命中 `overdraft`/`drafting`；且第 25 行 `/review/iu` 无词界使 `状态：draft (preview)` 返回 `'review'`。

## 根因（读码确认）

- 状态行正则与关键字词界不完备。

## 复现

1. 调用 `classifyDeliverableText('- **状态**：已定稿\n\n## Q3 Business Review\nOK.')` -> 返回 `'review'` 而非 `'confirmed'`。
2. 调用 `classifyDeliverableText('# Bank Overdraft Report')` -> 返回 `'draft'`。

## 修复方案（候选，未选定）

- **方案 A**：在 `STATE_LINE_RE` 关键词前后兼容闭合 `[*_]`；为 `draft` 补充 `(?<![\p{L}])draft(?![\p{L}])` 并把第 25 行内层判断复用词界化 `review`；将 `review` 与业务词 `Business/Quarterly/Peer Review` 区分（如限定状态词上下文或显式标记优先）。
- **方案 B**：对显式行只允许匹配已知合同值集合（代价：保留全文回落时仍需修词界）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
