---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-254：`evaluateArithmeticExpression` 无差别去逗号误算 `1,2+3=15`，且将 `%` 作取模处理并拒绝 `5%`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 确定性算术复算器 `evaluateArithmeticExpression` 通过 `expression.replace(/[\s,]/gu, '')` 全局删除所有逗号后再做词法解析，一旦小数点误敲成逗号或非法千分位格式（如 `"1,2 + 3"`），会静默拼接为 `12 + 3 = 15`，使错误表达通过数值核验。
2. 词法/语法将 `%` 解析为 JavaScript 取模运算符（`"100 % 5"` 返回 `0`），同时不支持财务/商业报告最常见的百分号后缀（`"100 * 5%"` 抛出求值失败返回 `undefined`），造成带百分号的复算脚本大量退化失败。

## 复现线索

1. 源码位置：[arithmetic-gate.ts](../../../packages/cabinet-core/src/verify/arithmetic-gate.ts#L68-L139) `evaluateArithmeticExpression`。
2. `tsx` 直接实测 `evaluateArithmeticExpression`：
   - `evaluateArithmeticExpression('1,2 + 3')` → `15`
   - `evaluateArithmeticExpression('100 % 5')` → `0`
   - `evaluateArithmeticExpression('100 * 5%')` → `undefined`

## 修复方案（候选，未选定）

- 仅允许符合标准千分位分组格式的逗号（`\d{1,3}(?:,\d{3})+`），其余逗号直接判 `expression-invalid`。
- 在财务算术场景下将一元后缀 `%` 解释为 `* 0.01`（或明确禁止 `%` 模运算语义冲突并统一规范）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
