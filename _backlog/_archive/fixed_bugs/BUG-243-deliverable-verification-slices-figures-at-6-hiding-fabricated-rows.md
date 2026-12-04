---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-243：`parseDeliverableVerification` 硬截断 `figures.slice(0, 6)`，第 7 项起伪造数字与关联汇总全失真

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 当交付目录的 `verification.json` 声明超过 6 个 `arithmetic.figures`（例如 8 项 `F1`–`F8`）时，`parseDeliverableVerification` 只读取前 6 项，第 7 项及之后的数字被静默丢弃：
   - 若 `F7` 为正文中不存在的伪造数字（如 `9999999`），不会进入 `crossCheckDeclaredNumbers` 与算术检查，也不在溯源阅读器表格中展示；
   - 若 `totals` 中包含引用 `F7` 的合计项，则因 `F7` 被截掉而误报 `unknown-member`。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L842-L850) 第 843 行写死 `for (const f of arith.figures.slice(0, 6))`。
2. 隔离 CDP 探针实测输出（`explore_r2.mjs` 构造含 `F1..F8` 与引用 `F7_FABRICATED` 的 `TOTAL_WITH_F7`）：
   - `[R2] verifyTests.aVer`: `rows` 仅返回 `TOTAL_WITH_F7` 与 `F1`..`F6` 共 7 行，`F7_FABRICATED` 与 `F8_UNIT_BYPASS` 完全消失。

## 修复方案（候选，未选定）

- 用全量 `arith.figures` 跑完 `checkArithmetic` 与 `assessSeatVerification`（可仅对 UI 展示行按需分页或设合理较高上限），绝不在校验阶段截断输入数组。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
