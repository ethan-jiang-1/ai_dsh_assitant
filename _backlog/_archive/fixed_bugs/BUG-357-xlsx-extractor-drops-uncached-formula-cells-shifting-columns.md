---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-357：`extractXlsxLines` 跳过无缓存 `<v>` 值的公式单元格导致后续列整体左移错位

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`extractXlsxLines` 在遍历工作表每行 `<c ...>` 单元格时，对不含 `<v>` 缓存计算结果与 `<is>` 内联文本的公式单元格（如 `<c r="B1"><f>10+20</f></c>`）直接跳过不输出任何占位元素，最终用 `\t` 拼接剩余有值单元格。这会使公式右侧所有列向左整体平移，导致数值与表头列错配。

## 复现线索

1. 源码位置：[document-reader.ts](../../../packages/cabinet-core/src/verify/document-reader.ts#L289-L316) `extractXlsxLines`。
2. `tsx` 实测构造 `A1="HelloWorld"`、`B1=<f>10+20</f>`（无 `<v>`）、`C1="InlineVal"` 的工作表：
   - `[CORE6] xlsxFormulaAndRich: {"ok":true,...,"content":"L1: [Sheet 1]\nL2: HelloWorld\tInlineVal"}`（`C1` 被挤到了第 2 列 `B` 位置）。

## 修复方案（候选，未选定）

- 读取 `<c r="...">` 的单元格列坐标（或为无缓存 `<v>` 的公式单元格发射空串 / `[formula: ...]` 占位），保证与表头列索引严格对齐。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
