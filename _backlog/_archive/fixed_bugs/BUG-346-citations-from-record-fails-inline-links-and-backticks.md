---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-346：`citationsFromRecord` 无法提取带前置说明的行内引用与反引号定位符

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

在 `## 证据` / `## 事实与依据` 小节下，若条目把说明写在前面、引用写在后方（例如 `- 收入 100 万（见 inbox/q4.csv:L2-L5）` 或 `- **成本**：见 [成本表](inbox/cost.csv:L3)`），`citationsFromRecord` 的正则只在行首找 `[label](target)` 并在分隔符后直接把整句中文文字（`"**成本**：见 [成本表](inbox/cost.csv:L3)"`）当成 `target` 返回，随后被 `checkCitations` 当作本地文件名判为 `missing-local-file`（另参见 [BUG-298](BUG-298-citations-from-record-rejects-zh-colon-numbered-lists-and-code-fences.md) 的代码块栅栏与中文冒号/编号列表问题）。

## 复现线索

1. 源码位置：[citations.ts](../../../packages/cabinet-core/src/verify/citations.ts#L209-L244)。
2. `tsx` 直接实测 `citationsFromRecord`：
   
```json
[{"target":"收入 100 万（见 `inbox/q4.csv:L2-L5`）","claim":"收入 100 万（见 `inbox/q4.csv:L2-L5`）"},{"target":"**成本**：见 [成本表](inbox/cost.csv:L3)","claim":"**成本**：见 [成本表](inbox/cost.csv:L3)"}]
```

## 修复方案（候选，未选定）

- 在列表条目任意位置抽取 Markdown 链接 `[...](...)`、反引号本地定位符及 URL，而非假设引用必然位于行首。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
