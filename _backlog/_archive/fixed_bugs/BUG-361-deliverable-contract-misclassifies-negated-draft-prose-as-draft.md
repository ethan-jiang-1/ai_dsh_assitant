---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-361：`classifyDeliverableText` 对已定稿文档里的否定或历史「非 draft」字样误判为 `'draft'`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`deliverable-contract.ts` 的 `classifyDeliverableText` 按词面匹配 `draft` / `草稿` 关键词且权重压倒 `confirmed` / `已定稿`。只要正式定稿文档中出现了「非 draft 草稿，正式 confirmed」「本文档已从 draft 阶段升级为定稿」之类的说明文字，函数就会把整个交付判定为 `'draft'`，致使 `reconcileActiveMatters` 将专事永远锁死在「待你确认（`pending_confirm`）」状态无法转为「已交付（`delivered`）」。

## 复现线索

1. 源码位置：[deliverable-contract.ts](../../../packages/cabinet-core/src/roster/deliverable-contract.ts#L34-L55) `classifyDeliverableText`。
2. `tsx` 直接实测：
   - `classifyDeliverableText('# 交付\n\n- 版本状态：已定稿（非 draft 草稿，正式 confirmed）')` → 返回 `'draft'`（`[CORE8B] contractAndDirs.dcNeg`）。

## 修复方案（候选，未选定）

- 仅从文档头部的状态声明元数据字段（如 `> 状态：...` / frontmatter `status:`）识别契约状态，不扫描正文散落的历史或否定描述词。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
