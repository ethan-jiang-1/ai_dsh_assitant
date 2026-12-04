---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-293：`documentPrintsNumber` 对无单位整数漏防后随 `,\d` 千分位分组，导致 `"12,345"` 命中 `12` 并获授 `host-recomputed` 绿标

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（正文仅提及 `12,345` 元，席位在校验表申报虚假 `value: 12` 仍通过回溯校验并得「机械复核」背书）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/verify/verification-trust.ts`））｜状态：排查中

## 现象与现场证据

1. [verification-trust.ts](../../../packages/cabinet-core/src/verify/verification-trust.ts#L80-L92) 非单位整数变体的 `suffix` 为 `(?![\d]|\.\d*(?:[1-9]|\.\d))`，仅拦截后接数字与小数，未禁止后接逗号千分位 `,[0-9]`。

## 根因（读码确认）

- 前向测试只验证了尾段不误匹配（如 `17,500` 不匹配 `7500`），未防止前缀数字段误匹配（如 `17,500` 匹配 `17`）。

## 复现

1. 执行 `documentPrintsNumber('金额：12,345 元', 12)` 或 `documentPrintsNumber('营收 1,234,567.89 元', 1)`。
2. 两者均返回 `true`。

## 修复方案（候选，未选定）

- **方案 A**：在无单位变体的 `suffix` 负向前瞻中补充禁止 `,[0-9]`（如 `(?![\d,]|\.\d*(?:[1-9]|\.\d))` 或精准 `,(?=\d{3}(?!\d))`）。
- **方案 B**：先将正文千分位分组归一后再进行整词数值边界匹配（代价：需同时兼顾 CSV/表格内 `1,2` 等多逗号写法）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
